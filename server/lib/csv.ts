// CSV reading and writing (RFC 4180): comma separated, fields with commas, quotes or line
// breaks are wrapped in double quotes, a quote inside is doubled.

export type Cell = string | number | boolean | null | undefined;

/** Cells starting with these could run as formulas in Excel (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

function escapeCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  // Plain numbers stay numbers; text that looks like a formula gets a leading apostrophe.
  if (typeof value === "string" && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Builds a CSV file. It starts with a UTF-8 byte order mark so Excel shows Urdu names and
 * the rupee sign correctly, and uses CRLF line endings.
 */
export function toCsv(rows: Cell[][]): string {
  return `﻿${rows.map((row) => row.map(escapeCell).join(",")).join("\r\n")}\r\n`;
}

export class CsvError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(message);
    this.name = "CsvError";
  }
}

/**
 * Parses CSV text into rows of strings. Handles quoted fields, doubled quotes, line breaks
 * inside quotes, CRLF/LF endings and a leading byte order mark. Blank lines are dropped.
 * Each row carries the file line it started on, for error messages.
 */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let fieldStarted = false;
  let line = 1;
  let rowLine = 1;

  const endField = () => {
    cells.push(field);
    field = "";
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    if (!(cells.length === 1 && cells[0] === "")) rows.push({ line: rowLine, cells });
    cells = [];
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
    } else if (ch === ",") {
      endField();
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else {
      field += ch;
      fieldStarted = true;
    }
  }
  if (quoted) throw new CsvError("A quoted value is never closed.", rowLine);
  if (field !== "" || cells.length > 0) endRow();
  return rows;
}
