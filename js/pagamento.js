/*
 * Página de pagamento: lê o pedido da sessão, gera (uma vez) o Pix com valor
 * exato e número do pedido, e mantém esse retrato se a página recarregar.
 */
import {
  readOrder,
  orderFromHash,
  loadSnapshot,
  createSnapshot,
  saveSnapshot,
  clearCheckout,
  whatsappUrl,
  validateEntrega,
  readEntrega,
  saveEntrega,
} from "./checkout.js";
import { WHATSAPP } from "./config.js";

// supa.js e qr.js puxam bibliotecas da CDN: carregadas aqui dentro, com prazo,
// para a página nunca ficar presa em "Preparando" se a CDN falhar.
const LOAD_MS = 10000;
let qrSvg = null;
let fetchActivePix = null;

function loadModules() {
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), LOAD_MS));
  return Promise.race([Promise.all([import("./supa.js"), import("./qr.js")]), timeout]).then(([supa, qr]) => {
    fetchActivePix = supa.fetchActivePix;
    qrSvg = qr.qrSvg;
  });
}

const FLAVORS = [
  "Watermelon Ice",
  "Strawberry Ice",
  "Banana Ice",
  "Strawberry Kiwi",
  "Passion Fruit Sour Kiwi",
  "Strawberry Mango",
  "Mint Ice",
];

const $ = (id) => document.getElementById(id);

let storage = null;
try {
  storage = window.sessionStorage;
} catch (e) {
  storage = null;
}

const brl = (n) => "R$ " + n.toFixed(2).replace(".", ",");

function showOnly(id) {
  for (const s of ["pay-loading", "pay-off", "pay-form", "pay-ready"]) $(s).hidden = s !== id;
}

const reduced = () =>
  document.documentElement.classList.contains("rm") || matchMedia("(prefers-reduced-motion: reduce)").matches;

// Estado da página: pedido, Pix ativo, retrato do pagamento e dados de entrega.
let order = null;
let pix = null;
let snap = null;
let entrega = null;

function setWhatsapp(href) {
  document.querySelectorAll("[data-wa]").forEach((a) => {
    a.hidden = !WHATSAPP;
    if (WHATSAPP) a.href = href;
  });
  $("pay-no-wa").hidden = !!WHATSAPP;
}

function render() {
  $("pay-id").textContent = snap.id;
  $("pay-items").replaceChildren(
    ...snap.items.map((i) => {
      const li = document.createElement("li");
      li.textContent = i.units + "× " + i.flavor;
      return li;
    })
  );
  $("pay-total").textContent = brl(snap.total);
  $("pay-titular").textContent = snap.titular;
  $("pay-qr").innerHTML = qrSvg(snap.code, "QR code do Pix de " + brl(snap.total));
  $("pay-code").value = snap.code;
  $("pay-key").value = snap.chave;
  $("step-total").textContent = brl(snap.total);
  $("step-titular").textContent = snap.titular;
  $("step-id").textContent = snap.id;
  $("pay-ship").textContent =
    entrega.nome + "\n" + entrega.endereco + (entrega.telefone ? "\nTel.: " + entrega.telefone : "");
  setWhatsapp(WHATSAPP ? whatsappUrl(WHATSAPP, snap, entrega) : "");
  showOnly("pay-ready");
}

// ---------------------------------------------------------------- dados de entrega

const form = $("pay-form");
const CAMPOS = ["nome", "endereco", "telefone"];

function showForm(focus) {
  if (entrega) for (const c of CAMPOS) form[c].value = entrega[c];
  showOnly("pay-form");
  if (focus) form.nome.focus();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  for (const c of CAMPOS) {
    form.querySelector('[data-err="' + c + '"]').textContent = "";
    form[c].removeAttribute("aria-invalid");
  }
  const r = validateEntrega({ nome: form.nome.value, endereco: form.endereco.value, telefone: form.telefone.value });
  if (!r.ok) {
    for (const err of r.errors) {
      form.querySelector('[data-err="' + err.campo + '"]').textContent = err.msg;
      form[err.campo].setAttribute("aria-invalid", "true");
    }
    form[r.errors[0].campo].focus();
    return;
  }
  entrega = r.values;
  saveEntrega(storage, entrega);

  if (!snap) {
    try {
      snap = createSnapshot(order, pix, window.IGNITE.price, Date.now());
    } catch (err) {
      // Credencial ativa que não monta um Pix válido: melhor indisponível do que um código errado.
      showOff();
      return;
    }
    saveSnapshot(storage, snap);
  }
  render();
  $("content").querySelector(".pay").scrollIntoView({ behavior: reduced() ? "auto" : "smooth", block: "start" });
});

$("pay-edit").addEventListener("click", () => showForm(true));

// Copiar: área de transferência quando dá; senão seleciona o texto para o comprador copiar.
async function copy(button) {
  const input = $(button.dataset.copy);
  const label = button.dataset.label || (button.dataset.label = button.textContent);
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(input.value);
      ok = true;
    }
  } catch (e) {
    ok = false;
  }
  if (!ok) {
    input.focus();
    input.select();
    input.setSelectionRange(0, input.value.length);
  }
  button.textContent = ok ? "Copiado" : "Selecione e copie";
  clearTimeout(button._t);
  button._t = setTimeout(() => (button.textContent = label), 2000);
}

// Toda falha cai aqui: "indisponível" sempre com o caminho para falar com o vendedor.
function showOff() {
  setWhatsapp(WHATSAPP ? "https://wa.me/" + WHATSAPP.replace(/\D/g, "") : "");
  showOnly("pay-off");
}

async function start() {
  // Sem sessionStorage, produto.html manda o pedido no hash (#p=...).
  order = readOrder(storage, FLAVORS) || orderFromHash(location.hash, FLAVORS);
  if (!order) {
    location.replace("produto.html");
    return;
  }

  try {
    await loadModules();
  } catch (e) {
    showOff();
    return;
  }

  // Pagamento já aberto nesta aba: mantém o mesmo retrato (chave e preço).
  snap = loadSnapshot(storage, order);
  entrega = readEntrega(storage);
  if (!snap) {
    // Confere o Pix antes do formulário: ninguém preenche o endereço à toa.
    pix = await fetchActivePix();
    if (!pix) {
      showOff();
      return;
    }
  }

  if (snap && entrega) render();
  else showForm(false);
}

document.querySelectorAll("button.copy").forEach((b) => b.addEventListener("click", () => copy(b)));

$("pay-new").addEventListener("click", () => {
  clearCheckout(storage);
  location.href = "produto.html";
});

start();
