import { handle } from "@hono/vercel";
import { app } from "@/server/app";

// Hono handles everything under /api (hono.dev/docs/getting-started/nextjs).
const handler = handle(app);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
