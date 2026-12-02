import { describe, expect, it } from "vitest";
import { sanitizeRichText } from "@/server/lib/sanitize";

describe("sanitizeRichText (NFR-7)", () => {
  it("keeps simple formatting", () => {
    const html = "<h2>Fabric</h2><p><strong>Soft</strong> fleece, <em>warm</em>.</p><ul><li>Zip pockets</li></ul>";
    expect(sanitizeRichText(html)).toBe(html);
  });

  it("removes scripts, styles, iframes and event handlers", () => {
    const out = sanitizeRichText(
      '<p onclick="steal()">Hi<script>alert(1)</script></p><style>p{}</style><iframe src="https://x.y"></iframe><img src=x onerror=alert(1)>',
    );
    expect(out).toBe("<p>Hi</p>");
  });

  it("drops javascript: links and adds rel to links", () => {
    expect(sanitizeRichText('<a href="javascript:alert(1)">x</a>')).toBe("<a rel=\"noopener noreferrer\">x</a>");
    expect(sanitizeRichText('<a href="https://zainwear.pk/size" target="_blank">Size chart</a>')).toBe(
      '<a href="https://zainwear.pk/size" target="_blank" rel="noopener noreferrer">Size chart</a>',
    );
  });

  it("drops inline styles and classes", () => {
    expect(sanitizeRichText('<p style="color:red" class="x">Red</p>')).toBe("<p>Red</p>");
  });
});

describe("editor output", () => {
  it("turns the editor's <div> lines into paragraphs", () => {
    expect(sanitizeRichText("Soft fleece<div>Zip pockets</div><div><b>Warm</b></div>")).toBe("Soft fleece<p>Zip pockets</p><p><b>Warm</b></p>");
  });
});
