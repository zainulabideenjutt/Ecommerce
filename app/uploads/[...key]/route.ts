import { serveUpload } from "@/server/storage";

// Serves files from UPLOADS_DIR (outside the deploy folder) at /uploads/<key>.
export async function GET(_request: Request, context: { params: Promise<{ key: string[] }> }) {
  const { key } = await context.params;
  return serveUpload(key.join("/"));
}
