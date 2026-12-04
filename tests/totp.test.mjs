import { test } from "node:test";
import assert from "node:assert/strict";
import { totp } from "./helpers/totp.mjs";

// RFC 6238, apêndice B: segredo ASCII "12345678901234567890" em base32, SHA-1, 6 dígitos (8 no RFC → últimos 6).
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

test("vetor do RFC em t=59", () => assert.equal(totp(SECRET, 59 * 1000), "287082"));
test("vetor do RFC em t=1111111109", () => assert.equal(totp(SECRET, 1111111109 * 1000), "081804"));
test("aceita base32 com espaços e minúsculas", () =>
  assert.equal(totp(SECRET.toLowerCase().replace(/(.{4})/g, "$1 "), 59 * 1000), "287082"));
