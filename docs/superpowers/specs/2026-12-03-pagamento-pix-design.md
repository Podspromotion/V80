# Pagamento por Pix com credenciais trocadas pelo painel

Data: 2026-12-03. Estado: aprovado em conversa, aguardando revisão desta especificação.

## Objetivo

O comprador termina o pedido em `produto.html` e paga por Pix (BRL) pelo app do banco. O vendedor troca a credencial Pix (chave aleatória, e opcionalmente o QR em PNG e o copia-e-cola dele) num painel com login, uma vez por dia e à mão, sem deploy. A confirmação do pagamento é manual: o comprador manda o comprovante pelo WhatsApp com o número do pedido.

## Decisões já tomadas

- Só Pix em BRL na primeira versão. Nada de cripto, cartão ou API de banco.
- Backend no Supabase (Postgres, Auth com 2FA, Storage). O site público continua no GitHub Pages.
- O site não guarda pedido nem dado do comprador. O pedido vive na sessão do navegador e na mensagem de WhatsApp.
- Abordagem A: o checkout gera o código Pix (BR Code) no navegador, a partir da chave ativa, com o valor exato e o número do pedido. O PNG e o copia-e-cola enviados no painel servem para conferir a chave e ficam no histórico; o comprador nunca vê um código sem valor.
- Ainda não se sabe se as chaves serão da mesma conta ou de contas diferentes do vendedor: cada credencial registra banco e titular, para a conferência funcionar nos dois casos.

## Fora do escopo

- Confirmação automática de pagamento, webhooks ou API Pix de banco (Pix Cobrança).
- Coleta de endereço, nome ou contato do comprador.
- Troca automática da credencial (a troca é manual, pelo painel).
- Qualquer mudança no que já funciona em `index.html`, `produto.html` (além do `startCheckout`), CSS e animações.

## Arquitetura

```
GitHub Pages (público)                         Supabase
  produto.html ── startCheckout ─┐
                                 v
  pagamento.html + js/pagamento.js ── lê ──>  view pix_ativo (anon: select)
        └ js/pix.js (gera BR Code + QR)
  admin.html + js/admin.js ── login+2FA ──>   Auth (aal2)
        ├ js/pix.js (lê e confere PNG/copia-e-cola)
        ├ envia PNG ───────────────────────>  Storage: bucket privado pix-qr
        └ rpc trocar_pix ──────────────────>  função security definer (transação única)
                                               ├ pix_credenciais
                                               └ pix_historico (só inclusão)
```

### Arquivos no site

| Arquivo | Papel |
| --- | --- |
| `js/produto.js` | Única mudança no que existe: define `window.startCheckout(pedido)`, que guarda o pedido no `sessionStorage` e abre `pagamento.html`. |
| `pagamento.html`, `js/pagamento.js` | Página do Pix. |
| `admin.html`, `js/admin.js` | Painel. Sem link no site, `<meta name="robots" content="noindex">`. |
| `js/pix.js` | Funções puras: montar BR Code, ler BR Code (TLV), CRC16-CCITT, validar chave aleatória, normalizar nome/cidade. Sem DOM; roda no navegador e no Node. |
| `js/config.js` | URL do projeto Supabase, chave `anon` (pública por desenho), número de WhatsApp do vendedor (placeholder até ser informado). |
| `supabase/migrations/0001_pix.sql` | Tabelas, visão, função, políticas e bucket. Sem segredo. |
| `tests/pix.test.mjs` | Testes de `js/pix.js` com `node --test`. |
| `tests/db/*.sql` + script | Testes de permissão contra o Supabase local. |

Bibliotecas por CDN, versão fixa, como o GSAP já é: `@supabase/supabase-js`, um gerador de QR (`qrcode-generator`) e `jsQR` (lê o PNG enviado no painel). Nenhum segredo entra no repositório (ele é público); a chave `service_role` não é usada.

### Dados (Supabase)

- `admins (user_id uuid primary key references auth.users)`: criado à mão no painel do Supabase. Não existe cadastro aberto.
- `pix_credenciais`:
  - `id bigint identity`, `chave uuid not null`, `titular text not null` (até 25 caracteres), `cidade text not null` (até 15), `banco text not null`;
  - `copia_cola_enviado text null`, `png_path text null`;
  - `ativa boolean not null default false`, `criada_em timestamptz default now()`, `criada_por uuid`.
  - Índice único parcial `on (ativa) where ativa` garante no máximo uma ativa.
- `pix_historico`: `id`, `credencial_id`, `acao` (`ativada` | `desativada`), `feito_em`, `feito_por`, `antes jsonb`, `depois jsonb`. Sem política de update/delete para ninguém; `revoke update, delete` também para `authenticated`.
- `pix_ativo` (view, `security_barrier`): `chave`, `titular`, `cidade`, `atualizada_em` da credencial ativa. É a única coisa com `select` para `anon`. As tabelas não têm `select` para `anon`.
- `trocar_pix(chave, titular, cidade, banco, copia_cola, png_path)`, `security definer`, `search_path` fixo:
  1. recusa se `auth.uid()` não está em `admins` ou se o JWT não é `aal2` (2FA);
  2. valida chave (UUID), limites de titular/cidade, banco não vazio;
  3. se veio `copia_cola`: confere CRC16, GUI `br.gov.bcb.pix` e que a chave dentro dele é a informada;
  4. `pg_advisory_xact_lock` contra trocas simultâneas;
  5. desativa a ativa, insere a nova como ativa, grava as duas linhas de histórico. Tudo na mesma transação.
- Storage: bucket privado `pix-qr`, só `image/png`, até 1 MB, nome aleatório (`<uuid>.png`). Inserir e ler: só admin.

## Painel (`admin.html`)

- Login por e-mail e senha (Supabase Auth). 2FA TOTP obrigatório: no primeiro acesso o painel pede o cadastro no app autenticador; sem `aal2` nada além do login aparece.
- **Credencial ativa:** QR de prévia (sem valor), chave, titular, banco, "atualizada em" e "há X horas". Mais de 24 h: aviso "troca do dia pendente".
- **Nova credencial:** chave aleatória, titular, cidade, banco; PNG e copia-e-cola opcionais.
  - O PNG é lido com `jsQR`. O texto lido e o copia-e-cola passam por `pix.js`: código Pix inválido ou chave diferente da digitada é recusado com a razão.
  - Prévia, e só então "Ativar". O PNG sobe primeiro; a troca chama `trocar_pix` com o caminho dele. Se a troca falhar, o PNG órfão é apagado.
- **Histórico:** últimas 50 trocas (data, quem, banco e titular, chave mascarada no meio).
- Sair; sessão expirada volta ao login.

## Checkout (`pagamento.html`)

1. `produto.html` → `startCheckout(pedido)` guarda `{itens, unidades}` no `sessionStorage` e abre `pagamento.html`. Sem pedido na sessão, `pagamento.html` volta para `produto.html`.
2. Na primeira abertura do pedido:
   - lê `pix_ativo` (tempo limite de 8 s);
   - recalcula o total com `IG.price(unidades)` (não confia no total guardado);
   - gera o número do pedido `V80` + 6 caracteres de um alfabeto sem ambíguos (ex.: `V807KQ2MD`), que também é o identificador (`txid`) do BR Code;
   - monta o BR Code com chave, titular, cidade, valor (`144.00`) e `txid`;
   - guarda esse retrato (pedido, total, código, chave, titular, criado em) no `sessionStorage`.
3. Recarregar a página ou a chave trocar depois disso não muda nada: vale o retrato. Isso inclui o preço: se a promoção acabar com a página aberta, fica o valor mostrado, e o vendedor o honra.
4. A página mostra:
   - total e itens;
   - QR;
   - copia-e-cola e chave, cada um com "Copiar" e retorno "Copiado";
   - nome do titular, para o comprador reconhecer no app;
   - instruções: abrir o app do banco → Pix → ler QR ou colar o código → conferir valor e nome → pagar → mandar o comprovante com o número do pedido;
   - botão WhatsApp com a mensagem pronta (número do pedido, itens, total);
   - link "Fazer outro pedido", que limpa o retrato.
5. Sem credencial ativa, Supabase fora do ar ou tempo esgotado: "Pagamento indisponível no momento", com o botão do WhatsApp. Nunca mostra uma chave antiga ou fixa no código.
6. Mesmo cabeçalho fixo, mesmo bloqueio de idade e mesmo visual das outras páginas; movimento reduzido respeitado.

## Segurança

- Leitura pública só da visão `pix_ativo`. Escrita só por `trocar_pix`, com admin + `aal2`.
- Validação da credencial duas vezes: no painel (retorno imediato) e na função (autoridade).
- Histórico só de inclusão; troca atômica com trava.
- Nada de dado do comprador no banco. Nenhum segredo no repositório. A chave `anon` é pública por desenho e só alcança o que as políticas permitem.
- `serve.py` ganha `?simular=sem-pix` (visão vazia) só no servidor local, como as outras simulações.

## Testes

- **`js/pix.js`** (`node --test tests/`):
  - CRC16 contra exemplos publicados no manual do BR Code;
  - montar → ler ida e volta;
  - recusa de CRC errado, GUI que não é Pix, chave diferente, chave aleatória mal formada;
  - limites (nome 25, cidade 15, `txid` 25 alfanuméricos) e formato do valor (`144.00`).
- **Banco** (Supabase local via `npx supabase start`, precisa do Docker):
  - visitante não lê tabelas nem escreve, só a visão;
  - usuário logado que não é admin não troca;
  - admin sem `aal2` não troca;
  - admin com `aal2` troca, e fica uma só ativa;
  - duas trocas seguidas deixam histórico coerente;
  - histórico não aceita update nem delete;
  - copia-e-cola com chave diferente é recusado.
- **Navegador** (`serve.py` + Supabase local):
  - trocar no painel muda o checkout sem deploy;
  - com o checkout aberto, trocar e recarregar mantém o Pix antigo;
  - o QR mostrado é lido de volta e confere valor, chave e `txid`;
  - `?simular=sem-pix` mostra a indisponibilidade;
  - prints de celular e computador;
  - movimento reduzido.

## O que depende do usuário

- Criar a conta e o projeto no Supabase, e o usuário admin com a senha (eu não crio contas nem senhas).
- Rodar a migração no projeto de produção (ou me autorizar a rodar com o acesso que ele der) e inserir o admin em `admins`.
- Informar o número de WhatsApp do vendedor.
- O cliente confirmar que pode vender produtos com nicotina à distância na Itália.
