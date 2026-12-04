/*
 * QR code em SVG (texto do Pix → marcação SVG). Usado no checkout e no painel.
 */
import qrcode from "https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.mjs";

export function qrSvg(text, title) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 16, title: title || "QR code Pix" });
}
