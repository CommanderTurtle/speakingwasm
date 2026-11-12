import { mkdir, cp, copyFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { lockAssets, fetchAsset, root } from "./assets.mjs";
const dist = path.join(root, "dist");
await mkdir(dist, { recursive: true });
const lock = await lockAssets();
await cp(path.join(root, "demo"), dist, { recursive: true });
await cp(path.join(root, "src"), path.join(dist, "speech"), {
  recursive: true,
});
await writeFile(
  path.join(dist, "speech", "assets.lock.json"),
  JSON.stringify(lock),
);
for (const name of [
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
  "ort.wasm.min.mjs",
]) {
  await copyFile(
    path.join(root, "node_modules/onnxruntime-web/dist", name),
    path.join(dist, "speech", name),
  );
}
for (const name of ["espeak-ng.js", "espeak-ng.data"])
  await copyFile(
    path.join(root, "node_modules/@echogarden/espeak-ng-emscripten", name),
    path.join(dist, "speech", name),
  );
await copyFile(
  path.join(root, "node_modules/parakeet.js/src/mel.js"),
  path.join(dist, "speech", "mel.js"),
);
for (const [file, descriptor] of Object.entries(lock.cactus))
  await fetchAsset(path.join(dist, "speech", path.basename(file)), descriptor);
const result = await Bun.build({
  entrypoints: [
    path.join(root, "src/media.js"),
    path.join(root, "src/fallback-media.js"),
  ],
  outdir: path.join(dist, "speech"),
  target: "browser",
  minify: true,
});
if (!result.success)
  throw new AggregateError(result.logs, "Media build failed");
await cp(
  path.join(root, "node_modules/@ffmpeg/ffmpeg/dist/esm"),
  path.join(dist, "speech/ffmpeg"),
  { recursive: true },
);
for (const name of ["ffmpeg-core.js", "ffmpeg-core.wasm"])
  await copyFile(
    path.join(root, "node_modules/@ffmpeg/core/dist/esm", name),
    path.join(dist, "speech/ffmpeg", name),
  );
try {
  await cp(path.join(root, "models"), path.join(dist, "speech/models"), {
    recursive: true,
  });
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
await mkdir(path.join(dist, "credits"), { recursive: true });
for (const name of ["README.md"])
  await copyFile(path.join(root, name), path.join(dist, name));
await cp(path.join(root, "credits"), path.join(dist, "credits"), {
  recursive: true,
});
console.log("Built dist/ · lazy speech modules and pinned model catalog");
