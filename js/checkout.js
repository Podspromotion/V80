/*
 * Checkout por Pix: lê o pedido da sessão, cria o "retrato" do pagamento
 * (número, total, código Pix) e o mantém enquanto o pedido for o mesmo.
 * Funções puras; quem chama passa o storage (sessionStorage na página).
 */
import { buildBrCode, newOrderId } from "./pix.js";

export const ORDER_KEY = "ig-pedido";
export const SNAP_KEY = "ig-pix";
export const ENTREGA_KEY = "ig-entrega";

function get(storage, key) {
  try {
    return storage ? storage.getItem(key) : null;
  } catch (e) {
    return null;
  }
}

function set(storage, key, value) {
  try {
    if (storage) storage.setItem(key, value);
  } catch (e) {
    /* aba privada ou armazenamento bloqueado: segue sem guardar */
  }
}

function remove(storage, key) {
  try {
    if (storage) storage.removeItem(key);
  } catch (e) {
    /* idem */
  }
}

// Pedido válido ou null. As unidades são somadas aqui, nunca lidas do pedido.
// `n` marca cada clique em Comprar: outro n = pedido novo, mesmo com os mesmos itens.
function parseOrder(json, flavors) {
  let raw;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return null;
  }
  if (!raw || !Array.isArray(raw.items) || raw.items.length === 0) return null;
  const items = [];
  for (const it of raw.items) {
    if (!it || flavors.indexOf(it.flavor) === -1) return null;
    if (!Number.isInteger(it.units) || it.units < 1 || it.units > 99) return null;
    items.push({ flavor: it.flavor, units: it.units });
  }
  const order = { items, units: items.reduce((a, i) => a + i.units, 0) };
  if (typeof raw.n === "string" && /^[A-Za-z0-9]{1,32}$/.test(raw.n)) order.n = raw.n;
  return order;
}

export function readOrder(storage, flavors) {
  return parseOrder(get(storage, ORDER_KEY), flavors);
}

// Sem sessionStorage, produto.html manda o pedido em pagamento.html#p=<json>.
export function orderFromHash(hash, flavors) {
  const m = /^#p=(.+)$/.exec(hash || "");
  if (!m) return null;
  try {
    return parseOrder(decodeURIComponent(m[1]), flavors);
  } catch (e) {
    return null;
  }
}

export function createSnapshot(order, pix, priceFn, now, randomBytes) {
  const id = newOrderId(randomBytes);
  const total = priceFn(order.units).total;
  return {
    id,
    items: order.items.map((i) => ({ flavor: i.flavor, units: i.units })),
    units: order.units,
    total,
    code: buildBrCode({ chave: pix.chave, titular: pix.titular, cidade: pix.cidade, valor: total, txid: id }),
    chave: pix.chave,
    titular: pix.titular,
    criadoEm: now,
    n: order.n || null,
  };
}

const sameItems = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function loadSnapshot(storage, order) {
  let snap;
  try {
    snap = JSON.parse(get(storage, SNAP_KEY));
  } catch (e) {
    return null;
  }
  if (!snap || !order || !sameItems(snap.items, order.items)) return null;
  if ((snap.n || null) !== (order.n || null)) return null;
  return snap;
}

export function saveSnapshot(storage, snap) {
  set(storage, SNAP_KEY, JSON.stringify(snap));
}

export function clearCheckout(storage) {
  remove(storage, ORDER_KEY);
  remove(storage, SNAP_KEY);
  remove(storage, ENTREGA_KEY);
}

// ---------------------------------------------------------------- entrega
// Só fica na aba do cliente e na mensagem do WhatsApp: o site não guarda.

export const ENTREGA_MSG = {
  nome: "Informe o nome completo (2 a 80 caracteres).",
  endereco: "Informe o endereço completo (10 a 300 caracteres).",
  telefone: "Telefone inválido: use números, espaços e +.",
};

const oneLine = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

// Mantém as quebras de linha do cliente; tira espaços sobrando e linhas vazias.
const multiLine = (s) =>
  String(s == null ? "" : s)
    .split(/\r?\n/)
    .map(oneLine)
    .filter(Boolean)
    .join("\n");

export function validateEntrega(input) {
  const v = {
    nome: oneLine(input && input.nome),
    endereco: multiLine(input && input.endereco),
    telefone: oneLine(input && input.telefone),
  };
  const errors = [];
  if (v.nome.length < 2 || v.nome.length > 80) errors.push({ campo: "nome", msg: ENTREGA_MSG.nome });
  if (v.endereco.length < 10 || v.endereco.length > 300) errors.push({ campo: "endereco", msg: ENTREGA_MSG.endereco });
  if (v.telefone && !/^\+?[0-9 ().-]{6,20}$/.test(v.telefone)) errors.push({ campo: "telefone", msg: ENTREGA_MSG.telefone });
  return { ok: errors.length === 0, errors, values: v };
}

export function readEntrega(storage) {
  let raw;
  try {
    raw = JSON.parse(get(storage, ENTREGA_KEY));
  } catch (e) {
    return null;
  }
  if (!raw) return null;
  const r = validateEntrega(raw);
  return r.ok ? r.values : null;
}

export function saveEntrega(storage, values) {
  set(storage, ENTREGA_KEY, JSON.stringify(values));
}

const brl = (n) => n.toFixed(2).replace(".", ",");

export function whatsappUrl(numero, snap, entrega) {
  const lines = ["Olá! Paguei o pedido " + snap.id + " por Pix."];
  for (const i of snap.items) lines.push(i.units + "x " + i.flavor);
  lines.push("Total: R$ " + brl(snap.total));
  if (entrega) {
    lines.push("", "Entrega:", entrega.nome, entrega.endereco);
    if (entrega.telefone) lines.push("Tel.: " + entrega.telefone);
    lines.push("");
  }
  lines.push("Segue o comprovante.");
  return "https://wa.me/" + String(numero).replace(/\D/g, "") + "?text=" + encodeURIComponent(lines.join("\n"));
}
