import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LocalDiskStorage } from "@/server/storage/local-disk";
import sharpModule from "sharp";


// vinext's type stub hides sharp's types; tests only need create + jpeg/png output.
type Maker = (opts: { create: { width: number; height: number; channels: 3 | 4; background: string } }) => {
  jpeg(): { toBuffer(): Promise<Buffer> };
  png(): { toBuffer(): Promise<Buffer> };
};
const make = sharpModule as unknown as Maker;

export async function photo(width = 1600, height = 2000, format: "jpeg" | "png" = "jpeg"): Promise<Uint8Array> {
  const img = make({ create: { width, height, channels: 3, background: "#336699" } });
  return new Uint8Array(await (format === "png" ? img.png() : img.jpeg()).toBuffer());
}

export function tempStorage() {
  const dir = mkdtempSync(path.join(tmpdir(), "zw-uploads-"));
  return { storage: new LocalDiskStorage(dir), dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
