import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serveUpload } from "@/server/storage";
import { LocalDiskStorage } from "@/server/storage/local-disk";

let root: string;
let storage: LocalDiskStorage;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "store-uploads-"));
  storage = new LocalDiskStorage(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("LocalDiskStorage", () => {
  it("puts, reads, checks and deletes a file", async () => {
    const data = new Uint8Array([1, 2, 3]);
    await storage.put("products/12/a-640.webp", data);
    expect(await storage.exists("products/12/a-640.webp")).toBe(true);
    expect(await storage.get("products/12/a-640.webp")).toEqual(data);
    await storage.delete("products/12/a-640.webp");
    expect(await storage.exists("products/12/a-640.webp")).toBe(false);
    expect(await storage.get("products/12/a-640.webp")).toBeNull();
    await expect(storage.delete("products/12/a-640.webp")).resolves.toBeUndefined();
  });

  it("builds public URLs", () => {
    expect(storage.url("products/12/a-640.webp")).toBe("/uploads/products/12/a-640.webp");
  });

  it.each(["../secret.txt", "a/../../b", "/etc/passwd", "a//b", "./a", "", "a\\b", "a b"])(
    "rejects unsafe key %j",
    async (key) => {
      await expect(storage.put(key, new Uint8Array([1]))).rejects.toThrow(/Invalid storage key/);
      await expect(storage.get(key)).rejects.toThrow(/Invalid storage key/);
    },
  );

  it("cannot read files outside the root", async () => {
    await writeFile(path.join(path.dirname(root), "outside.txt"), "x");
    await expect(storage.get("../outside.txt")).rejects.toThrow();
  });
});

describe("serveUpload", () => {
  it("serves images with long cache headers", async () => {
    await storage.put("p/1.webp", new Uint8Array([9, 9]));
    const res = await serveUpload("p/1.webp", storage);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([9, 9]));
  });

  it("returns 404 for missing files and bad keys", async () => {
    expect((await serveUpload("p/missing.webp", storage)).status).toBe(404);
    expect((await serveUpload("../x", storage)).status).toBe(404);
  });

  it("forces download for unknown file types", async () => {
    await storage.put("p/file.html", new Uint8Array([60]));
    const res = await serveUpload("p/file.html", storage);
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    expect(res.headers.get("content-disposition")).toBe("attachment");
  });
});
