import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCredencial, MSG } from "../js/credencial.js";
import { crc16 } from "../js/pix.js";

const EX =
  "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D";
const K = "123e4567-e12b-12d1-a456-426655440000";
const OTHER =
  "00020126580014br.gov.bcb.pix013600000000-0000-0000-0000-0000000000005204000053039865802BR5904Loja6006Milano62070503***6304";

const base = { chave: K, titular: "Fulano de Tal", cidade: "Brasilia", banco: "Nubank", copiaCola: "", pngPayload: "" };
const fieldsOf = (r) => r.errors.map((e) => e.campo);

test("válido completo, com espaços e quebra de linha", () => {
  const r = validateCredencial({ ...base, titular: "  Fulano de Tal ", copiaCola: EX + "\n" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.values.chave, K);
  assert.equal(r.values.titular, "Fulano de Tal");
  assert.equal(r.values.copiaCola, EX);
});

test("chave com espaços e maiúsculas", () => {
  const r = validateCredencial({ ...base, chave: " " + K.toUpperCase() + " " });
  assert.equal(r.ok, true);
  assert.equal(r.values.chave, K);
});

test("chave mal formada", () => assert.deepEqual(fieldsOf(validateCredencial({ ...base, chave: "abc" })), ["chave"]));

test("banco vazio", () => assert.deepEqual(fieldsOf(validateCredencial({ ...base, banco: "  " })), ["banco"]));

test("titular sem letras", () => assert.deepEqual(fieldsOf(validateCredencial({ ...base, titular: "!!!" })), ["titular"]));

test("cidade vazia", () => assert.deepEqual(fieldsOf(validateCredencial({ ...base, cidade: "" })), ["cidade"]));

test("copia-e-cola de outra chave", () => {
  const r = validateCredencial({ ...base, copiaCola: OTHER + crc16(OTHER) });
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, [{ campo: "copiaCola", msg: MSG.chave_diferente }]);
});

test("PNG com QR que não é Pix", () => {
  const r = validateCredencial({ ...base, pngPayload: "https://example.com" });
  assert.deepEqual(r.errors, [{ campo: "png", msg: MSG.formato }]);
});

test("copia-e-cola corrompido", () => {
  const r = validateCredencial({ ...base, copiaCola: EX.slice(0, -4) + "0000" });
  assert.deepEqual(r.errors, [{ campo: "copiaCola", msg: MSG.crc }]);
});

test("PNG e copia-e-cola ausentes", () => {
  const r = validateCredencial({ ...base, copiaCola: undefined, pngPayload: null });
  assert.equal(r.ok, true);
  assert.equal(r.values.copiaCola, null);
  assert.equal(r.values.pngPayload, null);
});

test("mensagens em português", () => {
  assert.equal(MSG.chave_diferente, "A chave dentro do código não é a chave digitada.");
  assert.equal(MSG.sem_chave, "Este é um Pix dinâmico, sem chave. Use o Pix estático da chave aleatória.");
});
