import { Input, ALL_FORMATS, BlobSource, AudioBufferSink } from "mediabunny";
export class Resampler {
  constructor(rate, target = 16000) {
    this.step = rate / target;
    this.position = 0;
    this.base = 0;
    this.tail = new Float32Array();
    const cutoff = Math.min(1, target / rate) * 0.94;
    this.weights = Array.from({ length: 128 }, (_, phase) => {
      const row = new Float32Array(32);
      let sum = 0;
      for (let j = 0; j < 32; j++) {
        const x = j - 15 - phase / 128,
          z = Math.PI * x * cutoff;
        row[j] =
          (Math.abs(z) < 1e-8 ? cutoff : Math.sin(z) / (Math.PI * x)) *
          (0.5 + 0.5 * Math.cos((Math.PI * x) / 16));
        sum += row[j];
      }
      return row.map((value) => value / sum);
    });
  }
  push(data, final = false) {
    const source = new Float32Array(this.tail.length + data.length);
    source.set(this.tail);
    source.set(data, this.tail.length);
    const end = this.base + source.length,
      output = [];
    // Low-pass before decimation; retain filter history across codec/worklet chunks.
    while (this.position < (final ? end : end - 16)) {
      const center = Math.floor(this.position),
        row =
          this.weights[
            Math.min(127, Math.floor((this.position - center) * 128))
          ];
      let sample = 0;
      for (let j = 0; j < 32; j++)
        sample += (source[center - 15 + j - this.base] || 0) * row[j];
      output.push(sample);
      this.position += this.step;
    }
    const drop = Math.min(
      source.length,
      Math.max(0, Math.floor(this.position) - 15 - this.base),
    );
    this.tail = source.slice(drop);
    this.base += drop;
    return Float32Array.from(output);
  }
}
export class AudioSegments {
  constructor(seconds = 24) {
    this.limit = seconds * 16000;
    this.data = new Float32Array(this.limit + 16000);
    this.length = 0;
  }
  push(pcm, final = false) {
    const results = [];
    let offset = 0;
    while (offset < pcm.length) {
      const n = Math.min(pcm.length - offset, this.data.length - this.length);
      this.data.set(pcm.subarray(offset, offset + n), this.length);
      this.length += n;
      offset += n;
      if (this.length >= this.limit) {
        // Prefer the quietest 20 ms boundary in the final two seconds.
        let cut = this.limit,
          best = Infinity;
        for (
          let i = Math.max(320, this.limit - 32000);
          i < this.limit;
          i += 320
        ) {
          let energy = 0;
          for (let j = i - 320; j < i; j++) energy += this.data[j] ** 2;
          if (energy < best) {
            best = energy;
            cut = i;
          }
        }
        results.push(this.data.slice(0, cut));
        this.data.copyWithin(0, cut, this.length);
        this.length -= cut;
      }
    }
    if (final && this.length) {
      results.push(this.data.slice(0, this.length));
      this.length = 0;
    }
    return results;
  }
}
export async function* audioFile(file, { signal, seconds = 24 } = {}) {
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw Error("This file has no audio track.");
    if (!(await track.canDecode())) {
      const { fallbackAudio } = await import("./fallback-media.js");
      yield* fallbackAudio(file, { signal, seconds });
      return;
    }
    const sink = new AudioBufferSink(track),
      segments = new AudioSegments(seconds);
    let resampler;
    for await (const { buffer } of sink.buffers()) {
      signal?.throwIfAborted();
      resampler ||= new Resampler(buffer.sampleRate);
      const mono = new Float32Array(buffer.length);
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < mono.length; i++)
          mono[i] += data[i] / buffer.numberOfChannels;
      }
      for (const pcm of segments.push(resampler.push(mono))) yield pcm;
    }
    for (const pcm of segments.push(
      resampler?.push(new Float32Array(), true) || new Float32Array(),
      true,
    ))
      yield pcm;
  } finally {
    input.dispose();
  }
}
