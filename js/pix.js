/*
 * Pix (BR Code estático, padrão EMV do Banco Central): montar, ler e conferir.
 * Funções puras, sem página: rodam no navegador e no Node (testes).
 */

const GUI = "br.gov.bcb.pix";
const ORDER_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // sem 0/O, 1/I/L
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TXID = /^[A-Za-z0-9]{1,25}$/;

export class PixError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = "PixError";
    this.code = code;
  }
}

// CRC16-CCITT-FALSE (polinômio 0x1021, início 0xFFFF) sobre os bytes UTF-8.
export function crc16(s) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(s)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function isChaveAleatoria(s) {
  return typeof s === "string" && UUID.test(s);
}

// ASCII sem acento, só letras, números e espaço; espaços colapsados; cortado em `max`.
export function normalizeText(s, max) {
  return String(s == null ? "" : s)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

function tlv(id, value) {
  return id + String(value.length).padStart(2, "0") + value;
}

export function buildBrCode({ chave, titular, cidade, valor, txid }) {
  if (!isChaveAleatoria(chave)) throw new PixError("entrada", "chave aleatória inválida");
  const nome = normalizeText(titular, 25);
  const local = normalizeText(cidade, 15);
  if (!nome) throw new PixError("entrada", "titular vazio");
  if (!local) throw new PixError("entrada", "cidade vazia");
  if (txid != null && !TXID.test(txid)) throw new PixError("entrada", "identificador inválido");
  if (valor != null && !(typeof valor === "number" && valor > 0 && valor <= 999999.99)) {
    throw new PixError("entrada", "valor inválido");
  }

  let code =
    tlv("00", "01") +
    tlv("26", tlv("00", GUI) + tlv("01", chave)) +
    tlv("52", "0000") +
    tlv("53", "986") +
    (valor != null ? tlv("54", valor.toFixed(2)) : "") +
    tlv("58", "BR") +
    tlv("59", nome) +
    tlv("60", local) +
    tlv("62", tlv("05", txid == null ? "***" : txid)) +
    "6304";
  return code + crc16(code);
}

// Lê uma sequência TLV inteira; null se estiver quebrada.
function readTlv(s) {
  const out = {};
  let i = 0;
  while (i < s.length) {
    if (i + 4 > s.length) return null;
    const id = s.slice(i, i + 2);
    const len = Number(s.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || !/^\d{2}$/.test(s.slice(i + 2, i + 4))) return null;
    if (i + 4 + len > s.length) return null;
    out[id] = s.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

export function parseBrCode(code) {
  const s = String(code == null ? "" : code).trim();
  if (!s.startsWith("000201") || !/6304[0-9A-Fa-f]{4}$/.test(s)) throw new PixError("formato");
  const top = readTlv(s);
  if (!top || top["63"] == null) throw new PixError("formato");
  if (crc16(s.slice(0, -4)) !== s.slice(-4).toUpperCase()) throw new PixError("crc");

  const acc = top["26"] != null ? readTlv(top["26"]) : null;
  if (!acc || String(acc["00"] || "").toLowerCase() !== GUI) throw new PixError("nao_pix");
  if (!acc["01"]) throw new PixError("sem_chave");

  const extra = top["62"] != null ? readTlv(top["62"]) : null;
  const txid = extra && extra["05"] && extra["05"] !== "***" ? extra["05"] : null;
  return {
    chave: acc["01"],
    titular: top["59"] || "",
    cidade: top["60"] || "",
    valor: top["54"] != null ? Number(top["54"]) : null,
    txid,
  };
}

export function assertChave(code, chave) {
  const parsed = parseBrCode(code);
  if (parsed.chave.toLowerCase() !== String(chave).trim().toLowerCase()) throw new PixError("chave_diferente");
  return parsed;
}

function defaultRandomBytes(n) {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

export function newOrderId(randomBytes = defaultRandomBytes) {
  const bytes = randomBytes(6);
  let id = "V80";
  for (let i = 0; i < 6; i++) id += ORDER_ALPHABET[bytes[i] % ORDER_ALPHABET.length];
  return id;
}

export function maskChave(chave) {
  const s = String(chave);
  return s.slice(0, 8) + "…" + s.slice(-4);
}
