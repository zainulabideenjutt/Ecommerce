/**
 * vinext hands route handlers its own Request subclass. Node refuses `new Request(thatOne, …)` with
 * "Cannot read private member #state", which Hono's body limit and Better Auth both do, so every
 * request is rebuilt as a standard Request before Hono sees it. The body stays a stream.
 */
export function plainRequest(request: Request): Request {
  const { method, headers } = request;
  // A DELETE without a body still arrives with an empty stream; only these headers announce a real one.
  const hasBody = method !== "GET" && method !== "HEAD" && (headers.has("transfer-encoding") || Number(headers.get("content-length") ?? 0) > 0);
  return new Request(request.url, {
    method,
    headers: new Headers(headers),
    signal: request.signal,
    ...(hasBody ? { body: request.body, duplex: "half" } : {}),
  } as RequestInit);
}
