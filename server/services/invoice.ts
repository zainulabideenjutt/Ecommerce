import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { t } from "@/i18n";
import { formatDateTime } from "@/shared/format";
import { formatPKR } from "@/shared/money";
import type { OrderDetail } from "@/shared/orders";
import { formatPkMobile } from "@/shared/phone";

// FR-T.2, D10: printable invoice with a per-line GST breakdown. pdf-lib is pure JS (no fs).

// Standard fonts only encode WinAnsi; swap anything else for a safe character.
const safe = (s: string) =>
  s
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 40;

export async function renderInvoicePdf(order: OrderDetail, storeName: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${storeName} invoice ${order.orderNumber}`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const grey = rgb(0.4, 0.4, 0.4);

  let page: PDFPage = pdf.addPage(A4);
  let y = A4[1] - MARGIN;
  const text = (s: string, x: number, opts: { f?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const f = opts.f ?? font;
    const size = opts.size ?? 10;
    const str = safe(s);
    const dx = opts.right ? f.widthOfTextAtSize(str, size) : 0;
    page.drawText(str, { x: x - dx, y, size, font: f, color: opts.color ?? rgb(0, 0, 0) });
  };
  const fit = (s: string, width: number, size = 10) => {
    const str = safe(s);
    if (font.widthOfTextAtSize(str, size) <= width) return str;
    let cut = str;
    while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > width) cut = cut.slice(0, -1);
    return `${cut}...`;
  };
  const newline = (h = 14) => {
    y -= h;
    if (y < MARGIN + 20) {
      page = pdf.addPage(A4);
      y = A4[1] - MARGIN;
    }
  };

  const right = A4[0] - MARGIN;
  text(storeName, MARGIN, { f: bold, size: 18 });
  text(t("orders.server.invoice.title"), right, { f: bold, size: 18, right: true });
  newline(22);
  text(`Order #${order.orderNumber}`, right, { right: true });
  text(`Date: ${formatDateTime(order.createdAt)}`, MARGIN);
  newline();
  text(`Payment: ${order.paymentMethodLabel}`, MARGIN);
  text(`Status: ${order.statusLabel}`, right, { right: true, color: grey });
  newline(24);

  text("Bill to", MARGIN, { f: bold });
  newline();
  for (const line of [
    order.customerName,
    formatPkMobile(order.phone),
    ...(order.alternatePhone ? [`Alt: ${formatPkMobile(order.alternatePhone)}`] : []),
    ...(order.email ? [order.email] : []),
    order.addressLine,
    ...(order.area ? [order.area] : []),
    ...(order.landmark ? [`Near ${order.landmark}`] : []),
    `${order.cityName}, ${order.province}`,
  ]) {
    text(fit(line, right - MARGIN), MARGIN);
    newline();
  }
  newline(10);

  // Columns: item | qty | unit price | GST % | GST | total
  // Right edges, spaced for amounts up to "Rs. 99,999.99" (~65pt at 10pt Helvetica) without overlap.
  const cols = { qty: 280, unit: 345, pct: 395, gst: 475, total: right };
  const header = () => {
    text("Item", MARGIN, { f: bold });
    text("Qty", cols.qty, { f: bold, right: true });
    text("Unit price", cols.unit, { f: bold, right: true });
    text("GST %", cols.pct, { f: bold, right: true });
    text("GST", cols.gst, { f: bold, right: true });
    text("Total", cols.total, { f: bold, right: true });
    newline(6);
    page.drawLine({ start: { x: MARGIN, y }, end: { x: right, y }, thickness: 0.5, color: grey });
    newline(12);
  };
  header();
  for (const item of order.items) {
    text(fit(item.productName, cols.qty - MARGIN - 30), MARGIN);
    text(String(item.quantity), cols.qty, { right: true });
    text(formatPKR(item.unitPrice), cols.unit, { right: true });
    text(`${item.gstPercent}%`, cols.pct, { right: true });
    text(formatPKR(item.lineTax), cols.gst, { right: true });
    text(formatPKR(item.lineTotal), cols.total, { right: true });
    newline(12);
    const sub = [item.variantLabel, item.sku && `SKU ${item.sku}`].filter(Boolean).join("  ");
    if (sub) {
      text(fit(sub, cols.qty - MARGIN - 30, 8), MARGIN, { size: 8, color: grey });
      newline(14);
    } else newline(4);
  }
  page.drawLine({ start: { x: MARGIN, y: y + 6 }, end: { x: right, y: y + 6 }, thickness: 0.5, color: grey });
  newline(10);

  const totals: [string, string, boolean?][] = [
    ["Subtotal", formatPKR(order.subtotal)],
    ...(order.discountTotal > 0 ? [["Discount", `-${formatPKR(order.discountTotal)}`] as [string, string]] : []),
    ["Delivery", order.deliveryFee === 0 ? "Free" : formatPKR(order.deliveryFee)],
    [order.pricesIncludeTax ? "GST (included)" : "GST", formatPKR(order.taxTotal)],
    ["Total", formatPKR(order.grandTotal), true],
  ];
  for (const [label, value, strong] of totals) {
    text(label, cols.pct, { f: strong ? bold : font, right: true });
    text(value, cols.total, { f: strong ? bold : font, right: true });
    newline();
  }
  if (order.pricesIncludeTax) {
    newline(6);
    text(t("orders.server.invoice.pricesIncludeTax"), MARGIN, { color: grey, size: 9 });
    newline();
  }
  return pdf.save();
}
