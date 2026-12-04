import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../js/checkout.js";
import { parseBrCode } from "../js/pix.js";

const FLAVORS = ["Watermelon Ice", "Mint Ice"];
const K = "123e4567-e12b-12d1-a456-426655440000";
const PIX = { chave: K, titular: "Fulano de Tal", cidade: "Milano" };
const ORDER = { items: [{ flavor: "Watermelon Ice", units: 2 }, { flavor: "Mint Ice", units: 1 }], units: 3 };
const price = (u) => ({ total: u === 3 ? 264 : 0 });

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}
const brokenStorage = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); },
  removeItem() { throw new Error("blocked"); },
};
const withOrder = (value) => {
  const s = memStorage();
  s.setItem(C.ORDER_KEY, typeof value === "string" ? value : JSON.stringify(value));
  return s;
};

test("chaves de sessão", () => {
  assert.equal(C.ORDER_KEY, "ig-pedido");
  assert.equal(C.SNAP_KEY, "ig-pix");
});

test("readOrder válido soma as unidades", () =>
  assert.deepEqual(C.readOrder(withOrder({ items: ORDER.items, units: 999 }), FLAVORS), ORDER));

for (const [name, value] of [
  ["unidades 0", { items: [{ flavor: "Mint Ice", units: 0 }] }],
  ["unidades negativas", { items: [{ flavor: "Mint Ice", units: -1 }] }],
  ["unidades fracionadas", { items: [{ flavor: "Mint Ice", units: 1.5 }] }],
  ["500 de um sabor", { items: [{ flavor: "Mint Ice", units: 500 }] }],
  ["sabor desconhecido", { items: [{ flavor: "Cola", units: 1 }] }],
  ["sem itens", { items: [] }],
  ["itens não é lista", { items: "x" }],
  ["JSON quebrado", "{"],
]) {
  test("readOrder recusa: " + name, () => assert.equal(C.readOrder(withOrder(value), FLAVORS), null));
}

test("readOrder sem storage", () => assert.equal(C.readOrder(null, FLAVORS), null));

test("readOrder com storage bloqueado", () => assert.equal(C.readOrder(brokenStorage, FLAVORS), null));

test("createSnapshot recalcula o total e monta o Pix", () => {
  const snap = C.createSnapshot({ ...ORDER, total: 1 }, PIX, price, 1700000000000);
  assert.equal(snap.total, 264);
  assert.match(snap.id, /^V80[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
  assert.match(snap.code, /5406264\.00/);
  assert.ok(snap.code.includes("0509" + snap.id));
  assert.deepEqual(parseBrCode(snap.code), { chave: K, titular: "Fulano de Tal", cidade: "Milano", valor: 264, txid: snap.id });
  assert.equal(snap.chave, K);
  assert.equal(snap.titular, "Fulano de Tal");
  assert.equal(snap.criadoEm, 1700000000000);
  assert.deepEqual(snap.items, ORDER.items);
});

test("retrato salvo volta igual para o mesmo pedido", () => {
  const s = memStorage();
  const snap = C.createSnapshot(ORDER, PIX, price, 1);
  C.saveSnapshot(s, snap);
  assert.deepEqual(C.loadSnapshot(s, ORDER), snap);
});

test("retrato de outro pedido é ignorado", () => {
  const s = memStorage();
  C.saveSnapshot(s, C.createSnapshot(ORDER, PIX, price, 1));
  assert.equal(C.loadSnapshot(s, { items: [{ flavor: "Mint Ice", units: 1 }], units: 1 }), null);
});

test("storage bloqueado não quebra nada", () => {
  const snap = C.createSnapshot(ORDER, PIX, price, 1);
  assert.doesNotThrow(() => C.saveSnapshot(brokenStorage, snap));
  assert.equal(C.loadSnapshot(brokenStorage, ORDER), null);
  assert.doesNotThrow(() => C.clearCheckout(brokenStorage));
  assert.doesNotThrow(() => C.saveSnapshot(null, snap));
});

test("clearCheckout apaga pedido e retrato", () => {
  const s = withOrder(ORDER);
  C.saveSnapshot(s, C.createSnapshot(ORDER, PIX, price, 1));
  C.clearCheckout(s);
  assert.equal(s.getItem(C.ORDER_KEY), null);
  assert.equal(s.getItem(C.SNAP_KEY), null);
});

test("whatsappUrl com a mensagem do pedido", () => {
  const snap = { id: "V807KQ2MD", items: ORDER.items, units: 3, total: 264 };
  const url = C.whatsappUrl("+39 333 123 4567", snap);
  const prefix = "https://wa.me/393331234567?text=";
  assert.ok(url.startsWith(prefix));
  assert.equal(
    decodeURIComponent(url.slice(prefix.length)),
    "Olá! Paguei o pedido V807KQ2MD por Pix.\n2x Watermelon Ice\n1x Mint Ice\nTotal: R$ 264,00\nSegue o comprovante."
  );
});

// Revisão final: um novo "Comprar" com os mesmos itens é um pedido novo.
test("loadSnapshot não reaproveita o retrato de outro Comprar (n diferente)", () => {
  const s = withOrder({ items: ORDER.items, n: "a1" });
  const snap = C.createSnapshot(C.readOrder(s, FLAVORS), PIX, price, 1);
  C.saveSnapshot(s, snap);
  assert.deepEqual(C.loadSnapshot(s, C.readOrder(s, FLAVORS)), snap, "recarregar mantém");
  s.setItem(C.ORDER_KEY, JSON.stringify({ items: ORDER.items, n: "b2" }));
  assert.equal(C.loadSnapshot(s, C.readOrder(s, FLAVORS)), null, "novo Comprar gera outro");
});

test("readOrder ignora n inválido", () =>
  assert.deepEqual(C.readOrder(withOrder({ items: ORDER.items, n: "<x>" }), FLAVORS), ORDER));

// Revisão final: sem sessionStorage o pedido viaja no hash da URL.
test("orderFromHash lê o pedido do hash", () => {
  const h = "#p=" + encodeURIComponent(JSON.stringify({ items: ORDER.items, n: "c3" }));
  assert.deepEqual(C.orderFromHash(h, FLAVORS), { ...ORDER, n: "c3" });
});

for (const h of ["", "#", "#p=", "#p=%7Bquebrado", "#p=" + encodeURIComponent(JSON.stringify({ items: [{ flavor: "X", units: 1 }] })), "#q=1"]) {
  test("orderFromHash recusa " + JSON.stringify(h), () => assert.equal(C.orderFromHash(h, FLAVORS), null));
}
