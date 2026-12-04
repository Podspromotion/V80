/*
 * Página de pagamento: lê o pedido da sessão, gera (uma vez) o Pix com valor
 * exato e número do pedido, e mantém esse retrato se a página recarregar.
 */
import { readOrder, orderFromHash, loadSnapshot, createSnapshot, saveSnapshot, clearCheckout, whatsappUrl } from "./checkout.js";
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
  for (const s of ["pay-loading", "pay-off", "pay-ready"]) $(s).hidden = s !== id;
}

function setWhatsapp(href) {
  document.querySelectorAll("[data-wa]").forEach((a) => {
    a.hidden = !WHATSAPP;
    if (WHATSAPP) a.href = href;
  });
  $("pay-no-wa").hidden = !!WHATSAPP;
}

function render(snap) {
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
  setWhatsapp(WHATSAPP ? whatsappUrl(WHATSAPP, snap) : "");
  showOnly("pay-ready");
}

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
  const order = readOrder(storage, FLAVORS) || orderFromHash(location.hash, FLAVORS);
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

  const saved = loadSnapshot(storage, order);
  if (saved) {
    render(saved);
    return;
  }

  const pix = await fetchActivePix();
  if (!pix) {
    showOff();
    return;
  }

  let snap;
  try {
    snap = createSnapshot(order, pix, window.IGNITE.price, Date.now());
  } catch (e) {
    // Credencial ativa que não monta um Pix válido: melhor indisponível do que um código errado.
    showOff();
    return;
  }
  saveSnapshot(storage, snap);
  render(snap);
}

document.querySelectorAll("button.copy").forEach((b) => b.addEventListener("click", () => copy(b)));

$("pay-new").addEventListener("click", () => {
  clearCheckout(storage);
  location.href = "produto.html";
});

start();
