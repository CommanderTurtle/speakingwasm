import { FFmpeg } from "@ffmpeg/ffmpeg";
// WORKERFS reads slices of the original File. MEMFS holds only a PCM window,
// so an unsupported browser codec does not require copying a whole recording.
export async function* fallbackAudio(file, { signal, seconds = 24 } = {}) {
  const ff = new FFmpeg(),
    base = new URL("./ffmpeg/", import.meta.url),
    abort = () => ff.terminate();
  signal?.throwIfAborted();
  signal?.addEventListener("abort", abort, { once: true });
  try {
    await ff.load(
      {
        classWorkerURL: new URL("worker.js", base).href,
        coreURL: new URL("ffmpeg-core.js", base).href,
        wasmURL: new URL("ffmpeg-core.wasm", base).href,
      },
      { signal },
    );
    await ff.createDir("/input");
    await ff.mount(
      "WORKERFS",
      { blobs: [{ name: "audio", data: file }] },
      "/input",
    );
    let position = 0;
    for (;;) {
      signal?.throwIfAborted();
      const code = await ff.exec(
        [
          "-v",
          "error",
          "-ss",
          String(position),
          "-i",
          "/input/audio",
          "-t",
          String(seconds),
          "-vn",
          "-ac",
          "1",
          "-ar",
          "16000",
          "-f",
          "f32le",
          "/window.pcm",
        ],
        120000,
        { signal },
      );
      if (code !== 0)
        throw Error(
          "Audio decoding failed. The file may be damaged or encrypted.",
        );
      const bytes = await ff.readFile("/window.pcm");
      await ff.deleteFile("/window.pcm");
      if (!bytes.length) break;
      const pcm = new Float32Array(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength / 4,
        ),
        count = pcm.length;
      yield pcm;
      if (count < seconds * 16000) break;
      position += seconds;
    }
  } finally {
    signal?.removeEventListener("abort", abort);
    ff.terminate();
  }
}
