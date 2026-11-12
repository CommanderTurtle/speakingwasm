import { lockAssets, fetchAsset, root } from "./assets.mjs";
import path from "node:path";
const lock = await lockAssets();
const names = process.argv.slice(2);
for (const name of names.length
  ? names
  : Object.keys(lock).filter((n) => n !== "cactus")) {
  if (!lock[name]) throw Error(`Unknown model: ${name}`);
  for (const [file, descriptor] of Object.entries(lock[name]))
    await fetchAsset(path.join(root, "models", name, file), descriptor);
}
