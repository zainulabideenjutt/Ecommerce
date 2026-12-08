import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CsvError, parseCsv, toCsv } from "@/server/lib/csv";
import { toXlsx } from "@/server/lib/xlsx";

// Phase 18 helpers: CSV for exports/imports (FR-A2.5, FR-A7.1) and the .xlsx writer.

describe("toCsv", () => {
  it("quotes commas, quotes and line breaks, starts with a BOM and uses CRLF", () => {
    const csv = toCsv([
      ["name", "note"],
      ['Fleece, "Pro"', "line 1\nline 2"],
      [1499.5, null],
    ]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toBe('﻿name,note\r\n"Fleece, ""Pro""","line 1\nline 2"\r\n1499.5,\r\n');
  });

  it("neutralises text that Excel would run as a formula, but leaves numbers alone", () => {
    expect(toCsv([["=HYPERLINK(1)", "+92300", "@x", -5]])).toBe("﻿'=HYPERLINK(1),'+92300,'@x,-5\r\n");
  });
});

describe("parseCsv", () => {
  it("reads quoted fields, doubled quotes, CRLF and line breaks inside quotes", () => {
    const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","two\nlines"\r\n1,,3\n');
    expect(rows).toEqual([
      { line: 1, cells: ["a", "b", "c"] },
      { line: 2, cells: ["x, y", 'say "hi"', "two\nlines"] },
      { line: 4, cells: ["1", "", "3"] },
    ]);
  });

  it("skips blank lines, keeps the file line numbers and reads a last line without a newline", () => {
    expect(parseCsv("a\n\n\nb")).toEqual([
      { line: 1, cells: ["a"] },
      { line: 4, cells: ["b"] },
    ]);
  });

  it("round-trips what toCsv writes", () => {
    const data = [
      ["sku", "description_html"],
      ["ZW-1", '<p class="x">Soft, warm</p>\n<p>Two</p>'],
    ];
    expect(parseCsv(toCsv(data)).map((r) => r.cells)).toEqual(data);
  });

  it("rejects a quote that is never closed", () => {
    expect(() => parseCsv('a,"b\nc')).toThrow(CsvError);
  });
});

/** Reads the entries of a zip made by toXlsx (local headers, deflate). */
function unzip(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Record<string, string> = {};
  let pos = 0;
  while (view.getUint32(pos, true) === 0x04034b50) {
    const size = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extra = view.getUint16(pos + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const start = pos + 30 + nameLen + extra;
    out[name] = new TextDecoder().decode(inflateRawSync(bytes.subarray(start, start + size)));
    pos = start + size;
  }
  expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50); // end of central directory
  return out;
}

describe("toXlsx", () => {
  it("writes a valid workbook: numbers as numbers, text escaped, bold header, frozen first row", () => {
    const bytes = toXlsx({
      name: "Sales: by/day",
      rows: [
        ["Date", "Net sales (Rs.)"],
        ["05 Dec 2026", 23250.5],
        ["Karachi & <Lahore>", null],
      ],
      widths: [14, 16],
    });
    const files = unzip(bytes);
    expect(Object.keys(files).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
    ]);
    expect(files["xl/workbook.xml"]).toContain('<sheet name="Sales  by day"');
    const sheet = files["xl/worksheets/sheet1.xml"]!;
    expect(sheet).toContain('<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Date</t></is></c>');
    expect(sheet).toContain('<c r="B2"><v>23250.5</v></c>');
    expect(sheet).toContain("Karachi &amp; &lt;Lahore&gt;");
    expect(sheet).not.toContain('r="B3"'); // empty cells are left out
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<col min="2" max="2" width="16" customWidth="1"/>');
  });

  it("names columns past Z correctly (AA, AB…)", () => {
    const row = Array.from({ length: 28 }, (_, i) => i);
    const sheet = unzip(toXlsx({ name: "Wide", rows: [row] }))["xl/worksheets/sheet1.xml"]!;
    expect(sheet).toContain('<c r="Z1" s="1"><v>25</v></c>');
    expect(sheet).toContain('<c r="AB1" s="1"><v>27</v></c>');
  });
});
