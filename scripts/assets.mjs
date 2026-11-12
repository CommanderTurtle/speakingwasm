import { readFile, writeFile, mkdir, rename, stat } from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import { createHash } from "node:crypto";
import path from "node:path";
export const root = path.resolve(import.meta.dir, "..");
export async function lockAssets() {
  try {
    return JSON.parse(
      await readFile(path.join(root, "assets.lock.json"), "utf8"),
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const specs = JSON.parse(
      await readFile(path.join(root, "models.json"), "utf8"),
    ),
    lock = {};
  for (const [name, spec] of Object.entries(specs)) {
    const response = await fetch(
      `https://huggingface.co/api/models/${spec.repo}/revision/${spec.revision}?blobs=true`,
    );
    if (!response.ok) throw Error(`${name}: ${response.status}`);
    const info = await response.json();
    lock[name] = {};
    for (const file of info.siblings.filter(
      (f) =>
        spec.files.includes(f.rfilename) ||
        spec.prefixes?.some((p) => f.rfilename.startsWith(p)),
    )) {
      const url = `https://huggingface.co/${spec.repo}/resolve/${spec.revision}/${file.rfilename}`;
      let sha256 = file.lfs?.sha256;
      if (!sha256) {
        const r = await fetch(url);
        if (!r.ok) throw Error(url);
        sha256 = createHash("sha256")
          .update(new Uint8Array(await r.arrayBuffer()))
          .digest("hex");
      }
      lock[name][file.rfilename] = { url, sha256, size: file.size };
    }
    for (const f of spec.files)
      if (!lock[name][f]) throw Error(`Missing pinned asset: ${name}/${f}`);
  }
  await writeFile(
    path.join(root, "assets.lock.json"),
    JSON.stringify(lock, null, 2) + "\n",
  );
  return lock;
}
export async function fetchAsset(file, descriptor) {
  try {
    if ((await stat(file)).size === descriptor.size) {
      const hash = createHash("sha256");
      for await (const part of createReadStream(file)) hash.update(part);
      if (hash.digest("hex") === descriptor.sha256) return;
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  console.log(`Fetching ${path.relative(root, file)}`);
  const response = await fetch(descriptor.url);
  if (!response.ok) throw Error(`HTTP ${response.status}: ${descriptor.url}`);
  await mkdir(path.dirname(file), { recursive: true });
  const hash = createHash("sha256");
  await pipeline(
    Readable.fromWeb(response.body),
    new Transform({
      transform(chunk, _, next) {
        hash.update(chunk);
        next(null, chunk);
      },
    }),
    createWriteStream(file + ".part"),
  );
  if (hash.digest("hex") !== descriptor.sha256)
    throw Error(`Checksum mismatch: ${file}`);
  await rename(file + ".part", file);
}
