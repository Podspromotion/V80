import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../js/pix.js";

// Exemplo do manual do Banco Central (BR Code estático).
const EX =
  "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D";
const K = "123e4567-e12b-12d1-a456-426655440000";

// Recebe um texto que já termina em "6304" e completa com o CRC dele.
const withCrc = (s) => s + P.crc16(s);

test("crc16 vetor padrão", () => assert.equal(P.crc16("123456789"), "29B1"));

test("crc16 do exemplo do Banco Central", () => assert.equal(P.crc16(EX.slice(0, -4)), "1D3D"));

test("parse do exemplo", () =>
  assert.deepEqual(P.parseBrCode(EX), { chave: K, titular: "Fulano de Tal", cidade: "BRASILIA", valor: null, txid: null }));

test("build reproduz o exemplo", () =>
  assert.equal(P.buildBrCode({ chave: K, titular: "Fulano de Tal", cidade: "BRASILIA", valor: null, txid: null }), EX));

test("ida e volta com valor e txid", () => {
  const c = P.buildBrCode({ chave: K, titular: "Loja", cidade: "Milano", valor: 144, txid: "V807KQ2MD" });
  assert.match(c, /5406144\.00/);
  assert.deepEqual(P.parseBrCode(c), { chave: K, titular: "Loja", cidade: "Milano", valor: 144, txid: "V807KQ2MD" });
});

test("acentos e limites", () => {
  const c = P.buildBrCode({
    chave: K,
    titular: "José da Silva Comércio de Eletrônicos",
    cidade: "São José dos Campos",
    valor: 264,
    txid: "V80ABCDEF",
  });
  const p = P.parseBrCode(c);
  assert.equal(p.titular, "Jose da Silva Comercio de");
  assert.equal(p.cidade, "Sao Jose dos Ca");
});

test("aparar quebra de linha", () => assert.equal(P.parseBrCode(EX + "\r\n").chave, K));

test("crc errado", () => assert.throws(() => P.parseBrCode(EX.slice(0, -4) + "0000"), { code: "crc" }));

test("não é Pix", () => assert.throws(() => P.parseBrCode("https://example.com"), { code: "formato" }));

test("GUI diferente", () =>
  assert.throws(() => P.parseBrCode(withCrc(EX.slice(0, -4).replace("br.gov.bcb.pix", "br.gov.bcb.xxx"))), {
    code: "nao_pix",
  }));

test("Pix dinâmico sem chave", () => {
  const dyn =
    "00020126580014br.gov.bcb.pix2536pix.example.com/qr/v2/abcdefghijklmn5204000053039865802BR5904Loja6006Milano62070503***6304";
  assert.throws(() => P.parseBrCode(withCrc(dyn)), { code: "sem_chave" });
});

test("chave diferente", () =>
  assert.throws(() => P.assertChave(EX, "00000000-0000-0000-0000-000000000000"), { code: "chave_diferente" }));

test("chave igual devolve o código lido", () => assert.equal(P.assertChave(EX, K.toUpperCase()).chave, K));

test("chave aleatória", () => {
  assert.ok(P.isChaveAleatoria(K.toUpperCase()));
  assert.ok(!P.isChaveAleatoria("+5511999999999"));
});

test("entrada inválida", () => {
  assert.throws(() => P.buildBrCode({ chave: "x", titular: "A", cidade: "B", valor: 1, txid: null }), { code: "entrada" });
  assert.throws(() => P.buildBrCode({ chave: K, titular: "A", cidade: "B", valor: 1, txid: "V80-1" }), { code: "entrada" });
  assert.throws(() => P.buildBrCode({ chave: K, titular: "!!!", cidade: "B", valor: 1, txid: null }), { code: "entrada" });
  assert.throws(() => P.buildBrCode({ chave: K, titular: "A", cidade: "B", valor: 0, txid: null }), { code: "entrada" });
});

test("PixError carrega o código", () => {
  try {
    P.parseBrCode("x");
    assert.fail("devia lançar");
  } catch (e) {
    assert.ok(e instanceof P.PixError);
    assert.equal(e.code, "formato");
  }
});

test("número do pedido", () => {
  const id = P.newOrderId(() => new Uint8Array([0, 1, 2, 3, 4, 5]));
  assert.equal(id, "V80234567");
  assert.match(P.newOrderId(), /^V80[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
});

test("máscara", () => assert.equal(P.maskChave(K), "123e4567…0000"));
