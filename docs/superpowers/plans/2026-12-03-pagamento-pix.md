# Pagamento por Pix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O comprador paga o pedido por Pix com valor exato e número do pedido, e o vendedor troca a credencial Pix num painel com 2FA, sem deploy.

**Architecture:** Site estático no GitHub Pages (sem build). Lógica pura em módulos ES (`js/pix.js`, `js/credencial.js`, `js/checkout.js`) testados com `node --test`; páginas `pagamento.html` e `admin.html` só cuidam do DOM. Supabase guarda credenciais, histórico e PNGs; a escrita passa só pela função `trocar_pix` (admin + `aal2`, transação única).

**Tech Stack:** HTML/CSS/JS sem bundler; Node 24 (`node:test`) para testes; Supabase (Postgres 15+, Auth MFA TOTP, Storage), Supabase CLI via `npx supabase` com Docker; pgTAP (`supabase test db`); CDN jsDelivr: `@supabase/supabase-js@2.120.0` (`+esm`), `qrcode-generator@2.0.4`, `jsqr@1.4.0`.

**Spec:** `docs/superpowers/specs/2026-12-03-pagamento-pix-design.md`

## Global Constraints

- Repositório público: nenhum segredo, host privado ou dado de cliente em código, comentário ou commit. A chave `service_role` nunca entra no repo nem no navegador.
- Só Pix em BRL. Nada de cripto, cartão, API de banco ou confirmação automática.
- O site não guarda pedido nem dado do comprador (nem no Supabase, nem em log).
- Não mudar o que já funciona: em `index.html`, CSS existente e animações nada muda; em `produto.html`/`js/produto.js` só entra o `startCheckout`.
- Textos para o usuário em português do Brasil. Nada de urgência falsa, estoque inventado ou alegação de saúde.
- BR Code: GUI `br.gov.bcb.pix`, moeda `986`, país `BR`, MCC `0000`, titular até 25 caracteres, cidade até 15, `txid` 1–25 alfanuméricos, valor com 2 casas e ponto (`144.00`), CRC16-CCITT-FALSE (poli `0x1021`, início `0xFFFF`) em 4 hex maiúsculos.
- Número do pedido: `V80` + 6 caracteres de `23456789ABCDEFGHJKMNPQRSTUVWXYZ`; é também o `txid`.
- Nunca mostrar ao comprador uma chave antiga ou fixa no código: sem credencial ativa → "Pagamento indisponível no momento".
- Versões de CDN fixas como acima; scripts locais servidos por `python serve.py` (http://127.0.0.1:5500).
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nenhum `git push` até a Task 9 (cada push publica no Pages).

## Review Focus

1. Titular ou cidade com acento, `ç`, ou maior que o limite (ex.: "José da Silva Comércio de Eletrônicos", "São José dos Campos") → normalizados para ASCII e cortados, código continua válido (teste na Task 1).
2. Chave colada com espaços ou maiúsculas, copia-e-cola com quebra de linha no fim → aparados e aceitos (teste na Task 2).
3. Copia-e-cola de Pix dinâmico (campo 26 com URL `25`, sem chave `01`) ou QR do PNG que não é Pix → recusado com motivo claro, não aceito em silêncio (testes nas Tasks 1 e 2).
4. Pedido na sessão adulterado ou velho (unidades 0, negativas, 500, sabor desconhecido, JSON quebrado) → volta para `produto.html` ou é limitado; total sempre recalculado (teste na Task 3).
5. `sessionStorage` ou `navigator.clipboard` indisponíveis (aba privada, http) → checkout ainda mostra o Pix e o Copiar cai para seleção do texto (testes nas Tasks 3 e 6).

---

### Task 1: `js/pix.js` — montar, ler e conferir BR Code

**Files:**
- Create: `package.json`
- Create: `js/pix.js`
- Test: `tests/pix.test.mjs`

**Interfaces:**
- Consumes: nada.
- Produces (ES module, sem DOM, roda no navegador e no Node):
  - `class PixError extends Error { code: 'crc'|'formato'|'nao_pix'|'sem_chave'|'chave_diferente'|'entrada' }`
  - `crc16(s: string): string` — 4 hex maiúsculos.
  - `isChaveAleatoria(s: string): boolean` — UUID 8-4-4-4-12 hex, maiúsculas ou minúsculas.
  - `normalizeText(s: string, max: number): string` — tira acentos (NFD), mantém `[A-Za-z0-9 ]`, colapsa espaços, apara, corta em `max`.
  - `buildBrCode({chave, titular, cidade, valor, txid}): string` — `valor` número > 0 e ≤ 999999.99 ou `null` (sem campo 54); `txid` `null` vira `***`. Lança `PixError('entrada')` para chave inválida, titular/cidade vazios após normalizar, `txid` fora de `/^[A-Za-z0-9]{1,25}$/`.
  - `parseBrCode(code: string): {chave, titular, cidade, valor: number|null, txid: string|null}` — apara espaços e quebras de linha antes. `txid` `***` vira `null`.
  - `assertChave(code: string, chave: string): object` — `parseBrCode` + compara chave sem diferenciar maiúsculas; lança `chave_diferente`.
  - `newOrderId(randomBytes?: (n:number)=>Uint8Array): string` — padrão `crypto.getRandomValues`.
  - `maskChave(chave: string): string` — `"123e4567…0000"` (8 primeiros + `…` + 4 últimos).

- [ ] **Step 1: Criar `package.json`**

`{"private": true, "type": "module", "scripts": {"test": "node --test tests/"}}` — só para o Node tratar `js/*.js` como módulos; o navegador ignora.

- [ ] **Step 2: Escrever os testes que falham**

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../js/pix.js";

const EX = "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D"; // exemplo do manual do Banco Central
const K = "123e4567-e12b-12d1-a456-426655440000";

test("crc16 vetor padrão", () => assert.equal(P.crc16("123456789"), "29B1"));
test("crc16 do exemplo do Banco Central", () => assert.equal(P.crc16(EX.slice(0, -4)), "1D3D"));
test("parse do exemplo", () => assert.deepEqual(P.parseBrCode(EX), { chave: K, titular: "Fulano de Tal", cidade: "BRASILIA", valor: null, txid: null }));
test("build reproduz o exemplo", () => assert.equal(P.buildBrCode({ chave: K, titular: "Fulano de Tal", cidade: "BRASILIA", valor: null, txid: null }), EX));
test("ida e volta com valor e txid", () => {
  const c = P.buildBrCode({ chave: K, titular: "Loja", cidade: "Milano", valor: 144, txid: "V807KQ2MD" });
  assert.match(c, /5406144\.00/);
  assert.deepEqual(P.parseBrCode(c), { chave: K, titular: "Loja", cidade: "Milano", valor: 144, txid: "V807KQ2MD" });
});
test("acentos e limites", () => {
  const c = P.buildBrCode({ chave: K, titular: "José da Silva Comércio de Eletrônicos", cidade: "São José dos Campos", valor: 264, txid: "V80ABCDEF" });
  const p = P.parseBrCode(c);
  assert.equal(p.titular, "Jose da Silva Comercio de");
  assert.equal(p.cidade, "Sao Jose dos Ca");
});
test("aparar quebra de linha", () => assert.equal(P.parseBrCode(EX + "\r\n").chave, K));
test("crc errado", () => assert.throws(() => P.parseBrCode(EX.slice(0, -4) + "0000"), { code: "crc" }));
test("não é Pix", () => assert.throws(() => P.parseBrCode("https://example.com"), { code: "formato" }));
test("GUI diferente", () => { /* troque br.gov.bcb.pix por br.gov.bcb.xxx e recalcule o CRC */ assert.throws(() => P.parseBrCode(withCrc(EX.slice(0, -4).replace("br.gov.bcb.pix", "br.gov.bcb.xxx"))), { code: "nao_pix" }); });
test("Pix dinâmico sem chave", () => { const dyn = "00020126580014br.gov.bcb.pix2536pix.example.com/qr/v2/abcdefghijklmn5204000053039865802BR5904Loja6006Milano62070503***6304"; assert.throws(() => P.parseBrCode(withCrc(dyn)), { code: "sem_chave" }); });
test("chave diferente", () => assert.throws(() => P.assertChave(EX, "00000000-0000-0000-0000-000000000000"), { code: "chave_diferente" }));
test("chave aleatória", () => { assert.ok(P.isChaveAleatoria(K.toUpperCase())); assert.ok(!P.isChaveAleatoria("+5511999999999")); });
test("entrada inválida", () => {
  assert.throws(() => P.buildBrCode({ chave: "x", titular: "A", cidade: "B", valor: 1, txid: null }), { code: "entrada" });
  assert.throws(() => P.buildBrCode({ chave: K, titular: "A", cidade: "B", valor: 1, txid: "V80-1" }), { code: "entrada" });
  assert.throws(() => P.buildBrCode({ chave: K, titular: "!!!", cidade: "B", valor: 1, txid: null }), { code: "entrada" });
});
test("número do pedido", () => {
  const id = P.newOrderId(() => new Uint8Array([0, 1, 2, 3, 4, 5]));
  assert.equal(id, "V80234567");
  assert.match(P.newOrderId(), /^V80[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
});
test("máscara", () => assert.equal(P.maskChave(K), "123e4567…0000"));
```

`withCrc(s)` é um helper do arquivo de teste: `s + "6304"` já incluso no texto passado → devolve `s + P.crc16(s)`. (Os textos `dyn` e o do GUI acima já terminam em `6304`.) Índice do alfabeto em `newOrderId` = `byte % 31`.

- [ ] **Step 3: Rodar e ver falhar**

Run: `node --test tests/` (em `C:\Users\User\landing-ignite-v80`)
Expected: FAIL, `Cannot find module ... js/pix.js`.

- [ ] **Step 4: Implementar `js/pix.js`**

Montagem TLV: `id` 2 dígitos + tamanho 2 dígitos + valor; ordem dos campos `00 26 52 53 54? 58 59 60 62 63`. CRC calculado sobre o texto até `6304` inclusive. Leitura: percorre TLV no nível de cima e dentro de `26` e `62`; `formato` se não começar com `000201`, TLV quebrado ou sem `6304` no fim; checa CRC antes do resto; `nao_pix` se `26/00` não for `br.gov.bcb.pix` (sem diferenciar maiúsculas); `sem_chave` se não houver `26/01`. CRC sobre bytes UTF-8 (`TextEncoder`).

- [ ] **Step 5: Rodar e ver passar**

Run: `node --test tests/`
Expected: todos os testes `pass`, 0 `fail`.

- [ ] **Step 6: Commit**

```bash
git add package.json js/pix.js tests/pix.test.mjs
git commit -m "Pix: montar, ler e conferir BR Code"
```

---

### Task 2: `js/credencial.js` — validação do formulário do painel

**Files:**
- Create: `js/credencial.js`
- Test: `tests/credencial.test.mjs`

**Interfaces:**
- Consumes: `isChaveAleatoria`, `normalizeText`, `assertChave`, `PixError` de `js/pix.js`.
- Produces:
  - `validateCredencial({chave, titular, cidade, banco, copiaCola, pngPayload}): {ok: boolean, errors: {campo: string, msg: string}[], values: {chave, titular, cidade, banco, copiaCola: string|null, pngPayload: string|null}}`
    - todos os campos aparados; `chave` em minúsculas; `titular`/`cidade` normalizados (25/15); `banco` 2–60 caracteres.
    - `copiaCola`/`pngPayload` vazios viram `null`; quando presentes, passam por `assertChave` com a chave digitada.
  - `MSG` (objeto exportado) com as mensagens por `PixError.code`:
    - `crc`: "O código Pix está corrompido (CRC não confere)."
    - `formato`: "Isto não é um código Pix."
    - `nao_pix`: "Isto não é um código Pix."
    - `sem_chave`: "Este é um Pix dinâmico, sem chave. Use o Pix estático da chave aleatória."
    - `chave_diferente`: "A chave dentro do código não é a chave digitada."

- [ ] **Step 1: Escrever os testes que falham**

Casos, cada um um `test`:
- válido completo (usando `EX`/`K` da Task 1 com `titular: "  Fulano de Tal "`, `banco: "Nubank"`, `copiaCola: EX + "\n"`) → `ok: true`, `values.chave === K`, `values.copiaCola === EX`;
- chave `" " + K.toUpperCase() + " "` → `ok: true`, `values.chave === K`;
- chave `"abc"` → erro `{campo: "chave"}`;
- banco `""` → erro `{campo: "banco"}`;
- titular `"!!!"` → erro `{campo: "titular"}`;
- `copiaCola` com outra chave → erro `{campo: "copiaCola", msg: MSG.chave_diferente}`;
- `pngPayload: "https://example.com"` (QR que não é Pix) → erro `{campo: "png", msg: MSG.formato}`;
- PNG e copia-e-cola ausentes → `ok: true` com ambos `null`.

- [ ] **Step 2: Rodar e ver falhar** — Run: `node --test tests/` → FAIL no import de `credencial.js`.
- [ ] **Step 3: Implementar `validateCredencial` e `MSG` em `js/credencial.js`**
- [ ] **Step 4: Rodar e ver passar** — Run: `node --test tests/` → 0 `fail`.
- [ ] **Step 5: Commit** — `git add js/credencial.js tests/credencial.test.mjs` · `git commit -m "Pix: validação da credencial do painel"`

---

### Task 3: `js/checkout.js` — retrato do pagamento e link do WhatsApp

**Files:**
- Create: `js/checkout.js`
- Test: `tests/checkout.test.mjs`

**Interfaces:**
- Consumes: `buildBrCode`, `newOrderId` de `js/pix.js`.
- Produces:
  - `ORDER_KEY = "ig-pedido"`, `SNAP_KEY = "ig-pix"`.
  - `readOrder(storage: Storage|null, flavors: string[]): {items: {flavor: string, units: number}[], units: number} | null` — `null` se faltar, JSON quebrado, sabor fora de `flavors`, unidades não inteiras ou < 1 em algum item, total de unidades < 1 ou > 99 por sabor.
  - `createSnapshot(order, pix: {chave, titular, cidade}, priceFn: (units)=>{total:number}, now: number, randomBytes?): {id, items, units, total, code, chave, titular, criadoEm}` — `total` vem de `priceFn(order.units)`, nunca do pedido guardado.
  - `loadSnapshot(storage: Storage|null, order): snapshot|null` — devolve o retrato só se os `items` forem iguais aos do pedido atual (senão `null`, e um novo retrato é criado).
  - `saveSnapshot(storage: Storage|null, snap): void` — engole erro de `storage` (aba privada).
  - `clearCheckout(storage: Storage|null): void` — apaga as duas chaves.
  - `whatsappUrl(numero: string, snap): string` — `https://wa.me/<só dígitos>?text=<encodeURIComponent(msg)>`; `msg` exatamente:

```
Olá! Paguei o pedido {id} por Pix.
{n}x {sabor}   (uma linha por item)
Total: R$ {total com vírgula, ex. 144,00}
Segue o comprovante.
```

- [ ] **Step 1: Escrever os testes que falham**

Use um `Storage` falso (`Map` com `getItem/setItem/removeItem`) e um que lança em toda chamada. Casos:
- `readOrder` válido com 2 sabores → itens e `units: 3`;
- `readOrder` com `units: 0`, `-1`, `1.5`, `500` num sabor, sabor `"Cola"`, JSON `"{"`, storage `null` → `null` (um `test` por caso);
- `createSnapshot` com `priceFn = u => ({ total: u === 3 ? 264 : 0 })` → `total === 264`, `code` contém `5406264.00` e `05` + `09` + `id`, `id` casa com `/^V80[...]{6}$/`;
- `createSnapshot` ignora um `total: 1` presente no pedido;
- `loadSnapshot` devolve o mesmo retrato depois de `saveSnapshot`; devolve `null` se o pedido mudou de itens;
- `saveSnapshot`/`loadSnapshot`/`clearCheckout` com storage que lança → não lançam (`loadSnapshot` → `null`);
- `whatsappUrl("+39 333 123 4567", snap)` começa com `https://wa.me/393331234567?text=` e o texto decodificado é igual à mensagem acima para `id "V807KQ2MD"`, itens `[{flavor:"Watermelon Ice",units:2},{flavor:"Mint Ice",units:1}]`, `total 264` → `Total: R$ 264,00`.

- [ ] **Step 2: Rodar e ver falhar** — `node --test tests/` → FAIL no import.
- [ ] **Step 3: Implementar `js/checkout.js`**
- [ ] **Step 4: Rodar e ver passar** — `node --test tests/` → 0 `fail`.
- [ ] **Step 5: Commit** — `git add js/checkout.js tests/checkout.test.mjs` · `git commit -m "Pix: retrato do pagamento e mensagem do WhatsApp"`

---

### Task 4: Supabase — esquema, função de troca e testes de permissão

**Files:**
- Create: `supabase/config.toml` (via `npx supabase init`, sem segredos; manter só o necessário)
- Create: `supabase/migrations/20261203000000_pix.sql`
- Test: `supabase/tests/pix_test.sql` (pgTAP)
- Modify: `.gitignore` (acrescentar `supabase/.temp/`, `supabase/.branches/`, `node_modules/`)

**Interfaces:**
- Produces (contrato com as Tasks 5–7):
  - `public.pix_ativo` (view): `chave uuid, titular text, cidade text, atualizada_em timestamptz`. `select` para `anon` e `authenticated`.
  - `public.trocar_pix(p_chave uuid, p_titular text, p_cidade text, p_banco text, p_copia_cola text default null, p_png_path text default null) returns bigint` (id da nova credencial). Erros com `raise exception using errcode = 'P0001'` e mensagem igual ao motivo: `nao_autorizado`, `sem_2fa`, `chave_invalida`, `titular_invalido`, `cidade_invalida`, `banco_invalido`, `copia_cola_invalido`, `chave_diferente`.
  - `public.pix_historico_lista` (view para admin, via `is_admin()` na política): `feito_em, feito_por_email, acao, banco, titular, chave_mascarada`, mais recentes primeiro.
  - `public.is_admin() returns boolean` — `security definer`; verdadeiro só se `auth.uid()` está em `admins` **e** `auth.jwt()->>'aal' = 'aal2'`.
  - Bucket `pix-qr` privado, `file_size_limit 1048576`, `allowed_mime_types {image/png}`; políticas em `storage.objects` de `insert`, `select`, `delete` só com `bucket_id = 'pix-qr' and is_admin()`.

- [ ] **Step 1: `npx supabase init` e `npx supabase start`**

Run: `npx supabase@latest init` e depois `npx supabase start` (Docker ligado; a primeira vez baixa as imagens).
Expected: `API URL: http://127.0.0.1:54321` e uma `anon key` impressa (chave local de demonstração, pública).

- [ ] **Step 2: Escrever os testes pgTAP que falham (`supabase/tests/pix_test.sql`)**

Prepare em `begin; ... rollback;` dois usuários em `auth.users` (admin `…a1`, comum `…b2`) e o admin em `admins`. Simule papéis com `set local role anon|authenticated` e `set local request.jwt.claims = '{"sub":"…","aal":"aal1|aal2","role":"authenticated"}'`. Asserções:
1. `anon`: `select * from pix_ativo` funciona; `select` em `pix_credenciais`/`pix_historico` → `throws_ok` (sem permissão); `insert` em `pix_credenciais` → `throws_ok`; `select trocar_pix(...)` → `throws_ok`.
2. comum `aal2`: `trocar_pix` → `throws_ok(..., 'nao_autorizado')`.
3. admin `aal1`: `trocar_pix` → `throws_ok(..., 'sem_2fa')`.
4. admin `aal2`: duas trocas seguidas → `pix_ativo` mostra a segunda; `count(*) where ativa` = 1; `pix_historico` tem 3 linhas (`ativada`, `desativada`, `ativada`) na ordem.
5. admin `aal2`: `p_copia_cola` = exemplo do Banco Central (Task 1) com `p_chave` diferente → `chave_diferente`; com CRC trocado → `copia_cola_invalido`; com a chave certa → passa e grava o texto.
6. admin `aal2`: `p_titular` com 26 caracteres → `titular_invalido`; `p_cidade` com 16 → `cidade_invalida`; `p_banco` `''` → `banco_invalido`.
7. admin `aal2`: `update pix_historico ...` e `delete from pix_historico` → `throws_ok`.

- [ ] **Step 3: Rodar e ver falhar** — Run: `npx supabase test db` → FAIL (relações não existem).

- [ ] **Step 4: Escrever a migração**

Tabelas e índice como na spec (seção Dados). RLS ligado em `admins`, `pix_credenciais`, `pix_historico`, sem política para `anon`; `revoke all` de `anon`/`authenticated` nas tabelas; `revoke update, delete on pix_historico from authenticated, service_role`. `pix_ativo` criada pelo dono (`postgres`) com `security_barrier`, `grant select` a `anon, authenticated`. Funções com `security definer set search_path = public, pg_temp`; `grant execute on function trocar_pix to authenticated` (e `revoke` de `public`/`anon`).

Para a conferência do copia-e-cola dentro de `trocar_pix`, escreva `public.pix_crc16(text) returns text` (`immutable`, mesmo algoritmo da Task 1, sobre `convert_to(t, 'UTF8')`) e `public.pix_chave_de(code text) returns text` (lê TLV de topo até o `26`, e dentro dele o `01`). `copia_cola_invalido` quando: não começa com `000201`, não termina com `6304` + 4 hex, CRC não confere, ou não contém `br.gov.bcb.pix`. `chave_diferente` quando `lower(pix_chave_de(...)) <> p_chave::text`.

Ordem dentro de `trocar_pix`: autorização (`nao_autorizado` / `sem_2fa`) → validações → `perform pg_advisory_xact_lock(hashtext('trocar_pix'))` → `update ... set ativa = false where ativa returning` (histórico `desativada` com `antes`) → `insert` nova ativa → histórico `ativada` com `depois` → `return id`.

- [ ] **Step 5: Aplicar e rodar os testes**

Run: `npx supabase db reset` e `npx supabase test db`
Expected: `All tests successful`.

- [ ] **Step 6: Commit** — `git add supabase .gitignore` · `git commit -m "Supabase: credenciais Pix, troca atômica e histórico"`

---

### Task 5: `js/config.js` e `js/supa.js` — acesso ao Supabase

**Files:**
- Create: `js/config.js`
- Create: `js/supa.js`

**Interfaces:**
- Produces:
  - `config.js`: `export const SUPABASE_URL`, `export const SUPABASE_ANON_KEY`, `export const WHATSAPP` (string só com dígitos ou `""`). Em `localhost`/`127.0.0.1` usa `http://127.0.0.1:54321` e a anon key local da Task 4; fora disso, os valores de produção (vazios até a Task 9). `WHATSAPP` vazio até o usuário informar.
  - `supa.js`:
    - `getClient(): SupabaseClient | null` — `null` se `SUPABASE_URL` vazio; cria uma vez com `persistSession: true` (o painel precisa).
    - `fetchActivePix({timeoutMs = 8000} = {}): Promise<{chave, titular, cidade, atualizadaEm} | null>` — `null` em: config vazia, erro de rede, tempo esgotado (`AbortController` via `.abortSignal()`), visão vazia, ou `window.__SIM_SEM_PIX === true` em localhost.
  - Import do cliente: `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm`.

- [ ] **Step 1: Escrever os dois arquivos**
- [ ] **Step 2: Conferir no navegador** — com `python serve.py` e o Supabase local rodando, no console de `http://127.0.0.1:5500/produto.html`: `(await import('./js/supa.js')).fetchActivePix()` → `null` (ainda não há credencial). Depois `npx supabase db reset` + um `insert` manual de credencial ativa via `psql` local → mesmo comando devolve o objeto.
- [ ] **Step 3: Commit** — `git add js/config.js js/supa.js` · `git commit -m "Pix: leitura da credencial ativa"`

---

### Task 6: Página de pagamento + `startCheckout`

**Files:**
- Create: `pagamento.html`
- Create: `js/pagamento.js`
- Create: `css/pagamento.css` (CSS novo isolado; reaproveita variáveis e classes `.btn`, `.top`, `.gate` de `css/style.css`)
- Modify: `js/produto.js` (definir `window.startCheckout` antes do listener de `#checkout`, ~linha 149)
- Modify: `serve.py` (patch `sem-pix`: `window.__SIM_SEM_PIX=true;`)

**Interfaces:**
- Consumes: `readOrder`, `loadSnapshot`, `createSnapshot`, `saveSnapshot`, `clearCheckout`, `whatsappUrl`, `ORDER_KEY` (Task 3); `fetchActivePix` (Task 5); `WHATSAPP` (Task 5); `IG.price` de `js/site.js`; `qrcode-generator@2.0.4` (`qrcode(0, 'M')`, `addData`, `make`, `createSvgTag`).
- Produces: `window.startCheckout(pedido)` em `produto.js`: grava `{items, units}` em `sessionStorage[ORDER_KEY]` (o literal `"ig-pedido"`, já que `produto.js` não é módulo) dentro de `try`, depois `location.href = "pagamento.html"`.

Lista de sabores para `readOrder`: os 7 nomes exatamente como em `produto.html` (`.row .name`).

- [ ] **Step 1: `startCheckout` em `js/produto.js`** — se o `sessionStorage` falhar, ainda navega (a página de pagamento mostra a volta ao produto).
- [ ] **Step 2: `pagamento.html`** — mesmo `<head>` de `produto.html` (script de `gate-open`/`rm`, fontes, `css/style.css`) + `css/pagamento.css`; mesmo cabeçalho fixo (`IGNITE V80` + link "Voltar" para `produto.html` no lugar de "Comprar"); mesmo bloqueio de idade; scripts `js/site.js` e `<script type="module" src="js/pagamento.js">`. Regiões: `#pay-loading`, `#pay-ready` (itens, total, QR, copia-e-cola, chave, titular, instruções, WhatsApp, "Fazer outro pedido"), `#pay-off` ("Pagamento indisponível no momento." + WhatsApp), todas `hidden` até o JS decidir.
- [ ] **Step 3: `js/pagamento.js`** — fluxo: `readOrder` → `null` → `location.replace("produto.html")`. `loadSnapshot` → se existe, mostra (sem rede). Senão `fetchActivePix` → `null` → `#pay-off`; senão `createSnapshot(order, pix, IG.price, Date.now())`, `saveSnapshot`, mostra. Copiar: `navigator.clipboard.writeText`; se indisponível ou rejeitar, seleciona o texto do campo e troca o rótulo para "Selecione e copie". Rótulo "Copiado" por 2 s. Sem `WHATSAPP` configurado, o botão some e aparece "Envie o comprovante com o número do pedido ao vendedor." "Fazer outro pedido" → `clearCheckout` + `produto.html`. Instruções (texto fixo):
  1. Abra o app do seu banco e entre em Pix.
  2. Escolha "Ler QR code" ou "Pix Copia e Cola".
  3. Confira o valor (R$ {total}) e o nome {titular}.
  4. Pague e envie o comprovante com o número do pedido {id}.
- [ ] **Step 4: Conferir no navegador** (Supabase local com credencial ativa da Task 5):
  - desktop 1440×900 e celular 375×812: escolher 2 Watermelon + 1 Mint em `produto.html` → Comprar → total `R$ 264,00` com `?agora=2026-12-08T12:00` e `R$ 360,00` sem;
  - decodificar o QR na página (`jsQR` sobre um `canvas` do SVG, pelo console) e passar por `parseBrCode` → `valor 264`, `txid` = número mostrado, chave = ativa;
  - recarregar → mesmo número de pedido;
  - `?simular=sem-pix` com sessão limpa → `#pay-off`;
  - abrir `pagamento.html` sem pedido → volta a `produto.html`;
  - `sessionStorage.setItem("ig-pedido", '{"items":[{"flavor":"Cola","units":1}],"units":1}')` → volta a `produto.html`;
  - Copiar com `navigator.clipboard` apagado (`delete navigator.clipboard` no console antes de clicar) → texto selecionado e "Selecione e copie";
  - `?simular=rm` → sem animação de entrada;
  - prints salvos em `prints/v3/`.
- [ ] **Step 5: Rodar os testes** — `node --test tests/` → 0 `fail` (nada quebrou).
- [ ] **Step 6: Commit** — `git add pagamento.html js/pagamento.js css/pagamento.css js/produto.js serve.py` · `git commit -m "Página de pagamento por Pix"`

---

### Task 7: Painel `admin.html`

**Files:**
- Create: `admin.html`
- Create: `js/admin.js`
- Create: `css/admin.css`
- Create: `tests/helpers/totp.mjs` (só para teste local: `totp(secretBase32: string, now?: number): string`, RFC 6238, SHA-1, 30 s, 6 dígitos, com `node:crypto`)

**Interfaces:**
- Consumes: `getClient` (Task 5); `validateCredencial`, `MSG` (Task 2); `buildBrCode`, `maskChave` (Task 1); `jsqr@1.4.0` (`jsQR(data, w, h)`); `qrcode-generator@2.0.4`; contrato da Task 4 (`pix_ativo`, `trocar_pix`, `pix_historico_lista`, bucket `pix-qr`).

- [ ] **Step 1: `admin.html`** — `<meta name="robots" content="noindex, nofollow">`, sem bloqueio de idade, sem link a partir do site. Telas (só uma visível por vez): `#login` (e-mail, senha), `#mfa-enroll` (QR do TOTP + campo de código), `#mfa-verify` (campo de código), `#painel` (credencial ativa, nova credencial, histórico, Sair).
- [ ] **Step 2: Autenticação em `js/admin.js`** — `signInWithPassword` → `mfa.getAuthenticatorAssuranceLevel()`: sem fator → `mfa.enroll({factorType: 'totp'})` e `#mfa-enroll`; com fator e `currentLevel !== 'aal2'` → `#mfa-verify` (`mfa.challengeAndVerify`); `aal2` → `#painel`. `onAuthStateChange` `SIGNED_OUT` → `#login`. Erros de login genéricos ("E-mail ou senha incorretos.").
- [ ] **Step 3: Credencial ativa e histórico** — lê `pix_ativo` e `pix_historico_lista` (limite 50). Prévia do QR = `buildBrCode` sem valor. "há X horas"; mais de 24 h → aviso "Troca do dia pendente". Chave mostrada com `maskChave` e botão "Mostrar".
- [ ] **Step 4: Nova credencial** — PNG: `FileReader` → `Image` → `canvas` → `jsQR`; sem QR legível → erro "Não encontrei um QR code nesta imagem."; arquivo > 1 MB ou não PNG → recusa antes de ler. `validateCredencial` mostra erros por campo. "Revisar" mostra a prévia; "Ativar":
  1. se há PNG, `storage.from('pix-qr').upload(crypto.randomUUID() + '.png', file, {contentType: 'image/png'})`;
  2. `rpc('trocar_pix', {...})`;
  3. se o `rpc` falhar e houve upload, `storage.remove([path])`;
  4. mensagem de erro do `rpc` traduzida pelos códigos da Task 4 (`sem_2fa` → "Confirme o código do autenticador de novo." e volta a `#mfa-verify`);
  5. sucesso → recarrega ativa e histórico.
- [ ] **Step 5: Conferir no navegador (local)**
  - criar o admin local com a `service_role` **local** pela API de admin do Supabase local, inserir em `admins` por SQL;
  - login → cadastro do 2FA (código gerado com `tests/helpers/totp.mjs` a partir do segredo mostrado) → painel;
  - trocar a credencial com PNG válido (gere o PNG com `qrcode-generator` a partir do exemplo do Banco Central) → aparece como ativa e no histórico;
  - PNG com QR de outra chave → recusado com `MSG.chave_diferente`;
  - imagem sem QR → recusada;
  - sessão `aal1` (login sem confirmar o código) não vê o painel.
- [ ] **Step 6: Commit** — `git add admin.html js/admin.js css/admin.css tests/helpers/totp.mjs` · `git commit -m "Painel de credenciais Pix"`

---

### Task 8: Verificação ponta a ponta (local)

**Files:** nenhum novo (corrigir o que falhar na task dona do código).

- [ ] **Step 1: Troca sem deploy** — painel troca a credencial; numa aba nova, `pagamento.html` com pedido novo mostra a chave nova (decodificar o QR).
- [ ] **Step 2: Pagamento iniciado preservado** — abrir o checkout (chave A), trocar para B no painel, recarregar o checkout → continua A, mesmo número de pedido.
- [ ] **Step 3: Preço preservado** — checkout aberto com `?agora=2026-12-15T23:58`, mudar para `?agora=2026-12-16T00:01` e recarregar → mesmo total da promoção.
- [ ] **Step 4: Regressão** — `index.html` e `produto.html` desktop e celular como nos prints `prints/v2/`; `?simular=rm` e `?simular=sem-webgl` sem erro no console.
- [ ] **Step 5: Todos os testes** — `node --test tests/` → 0 `fail`; `npx supabase test db` → `All tests successful`.
- [ ] **Step 6: Mandar ao usuário os prints de `prints/v3/`** (checkout desktop/celular, indisponível, painel ativo, histórico).

---

### Task 9: Produção

**Files:**
- Modify: `js/config.js` (URL e anon key de produção, `WHATSAPP`)

Depende do usuário (spec, "O que depende do usuário"): projeto Supabase criado por ele, usuário admin criado por ele, número de WhatsApp informado.

- [ ] **Step 1: Pedir ao usuário** a URL do projeto, a chave `anon` (pública) e o WhatsApp. Nunca pedir a senha do admin nem a `service_role`.
- [ ] **Step 2: Migração em produção** — o usuário roda `npx supabase link --project-ref <ref>` e `npx supabase db push` (ou cola o SQL no SQL Editor), depois insere o `user_id` dele em `admins`. Conferir com ele, no SQL Editor: `select count(*) from admins` = 1.
- [ ] **Step 3: Preencher `js/config.js`**, `node --test tests/` → 0 `fail`, commit `"Pix: configuração de produção"`.
- [ ] **Step 4: `git push origin main`** e esperar o run "pages build and deployment" ficar `success` (`gh run list -R joaolucaspachecotavares-glitch/v80 -L1`, `gh run watch <id> --exit-status`).
- [ ] **Step 5: Conferir o site no ar** — o usuário cadastra a primeira credencial real no `admin.html` publicado (o 2FA é dele); então `pagamento.html` com um pedido mostra o Pix com valor certo (decodificar o QR), e sem credencial mostrava "Pagamento indisponível no momento".
