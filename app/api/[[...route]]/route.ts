import { handle } from "@hono/vercel";
import { app } from "@/server/app";
import { plainRequest } from "@/server/lib/plain-request";

// Hono handles everything under /api (hono.dev/docs/getting-started/nextjs).
const hono = handle(app);
const handler = (request: Request) => hono(plainRequest(request));

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
