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

// Dados de entrega (campo livre), preenchidos antes do Pix.
const ENTREGA = { nome: "Maria Silva", endereco: "Via Roma 10, interno 3\n20121 Milano (MI)", telefone: "+39 333 123 4567" };

test("chave de sessão da entrega", () => assert.equal(C.ENTREGA_KEY, "ig-entrega"));

test("validateEntrega aceita e limpa os espaços", () => {
  const r = C.validateEntrega({ nome: "  Maria   Silva ", endereco: "  Via Roma 10,   interno 3 \n\n 20121 Milano (MI)  ", telefone: " +39 333 123 4567 " });
  assert.equal(r.ok, true);
  assert.deepEqual(r.values, ENTREGA);
});

test("validateEntrega aceita sem telefone", () => {
  const r = C.validateEntrega({ ...ENTREGA, telefone: "   " });
  assert.equal(r.ok, true);
  assert.equal(r.values.telefone, "");
});

for (const [name, input, campo] of [
  ["nome vazio", { ...ENTREGA, nome: "  " }, "nome"],
  ["nome de 1 letra", { ...ENTREGA, nome: "M" }, "nome"],
  ["nome com 81", { ...ENTREGA, nome: "a".repeat(81) }, "nome"],
  ["endereço vazio", { ...ENTREGA, endereco: "" }, "endereco"],
  ["endereço curto", { ...ENTREGA, endereco: "Via Roma" }, "endereco"],
  ["endereço com 301", { ...ENTREGA, endereco: "a".repeat(301) }, "endereco"],
  ["telefone com letras", { ...ENTREGA, telefone: "ligar depois" }, "telefone"],
  ["campos ausentes", {}, "nome"],
]) {
  test("validateEntrega recusa " + name, () => {
    const r = C.validateEntrega(input);
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => e.campo === campo && e.msg), JSON.stringify(r.errors));
  });
}

test("saveEntrega e readEntrega guardam na aba", () => {
  const s = memStorage();
  C.saveEntrega(s, ENTREGA);
  assert.deepEqual(C.readEntrega(s), ENTREGA);
});

test("readEntrega recusa dado guardado inválido ou quebrado", () => {
  const s = memStorage();
  s.setItem(C.ENTREGA_KEY, JSON.stringify({ nome: "", endereco: "x" }));
  assert.equal(C.readEntrega(s), null);
  s.setItem(C.ENTREGA_KEY, "{quebrado");
  assert.equal(C.readEntrega(s), null);
  assert.equal(C.readEntrega(null), null);
  assert.equal(C.readEntrega(brokenStorage), null);
  assert.doesNotThrow(() => C.saveEntrega(brokenStorage, ENTREGA));
});

test("clearCheckout também apaga a entrega", () => {
  const s = memStorage();
  C.saveEntrega(s, ENTREGA);
  C.clearCheckout(s);
  assert.equal(s.getItem(C.ENTREGA_KEY), null);
});

test("whatsappUrl com a entrega", () => {
  const snap = { id: "V807KQ2MD", items: ORDER.items, units: 3, total: 264 };
  const prefix = "https://wa.me/393331234567?text=";
  const url = C.whatsappUrl("+39 333 123 4567", snap, ENTREGA);
  assert.ok(url.startsWith(prefix));
  assert.equal(
    decodeURIComponent(url.slice(prefix.length)),
    "Olá! Paguei o pedido V807KQ2MD por Pix.\n2x Watermelon Ice\n1x Mint Ice\nTotal: R$ 264,00\n\nEntrega:\nMaria Silva\nVia Roma 10, interno 3\n20121 Milano (MI)\nTel.: +39 333 123 4567\n\nSegue o comprovante."
  );
  const semTel = decodeURIComponent(C.whatsappUrl("39", snap, { ...ENTREGA, telefone: "" }).split("?text=")[1]);
  assert.ok(!semTel.includes("Tel.:"));
});
