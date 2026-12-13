import { describe, expect, it } from "vitest";
import { plainRequest } from "@/server/lib/plain-request";

/** Like vinext's Request: every property answers, but Node can't copy it with new Request(request). */
function wrapped(url: string, init: RequestInit & { duplex?: "half" } = {}): Request {
  const inner = new Request(url, init);
  return new Proxy(Object.create(Request.prototype) as Request, {
    get: (_t, key) => {
      const value = Reflect.get(inner, key, inner) as unknown;
      return typeof value === "function" ? value.bind(inner) : value;
    },
  });
}

const URL_ = "http://localhost:3000/api/admin/reviews/1?x=1";
const chunked = (text: string) => new Blob([text]).stream();

describe("plainRequest", () => {
  it("makes a request that can be copied, with the same method, address and headers", () => {
    const request = wrapped(URL_, { method: "DELETE", headers: { cookie: "a=b" } });
    // Older Node 22 builds (< 22.24) throw "Cannot read private member #state" on `new Request(proxy)`.
    const plain = plainRequest(request);
    expect(plain).toBeInstanceOf(Request);
    expect(() => new Request(plain, { headers: plain.headers })).not.toThrow();
    expect([plain.method, plain.url, plain.headers.get("cookie"), plain.body]).toEqual(["DELETE", URL_, "a=b", null]);
  });

  it("keeps a body sent with a length or in chunks", async () => {
    const json = JSON.stringify({ status: "approved" });
    const sized = wrapped(URL_, { method: "PATCH", body: json, headers: { "content-length": String(json.length) } });
    expect(await plainRequest(sized).text()).toBe(json);
    const streamed = wrapped(URL_, { method: "POST", body: chunked(json), duplex: "half", headers: { "transfer-encoding": "chunked" } });
    expect(await plainRequest(streamed).text()).toBe(json);
  });
});
