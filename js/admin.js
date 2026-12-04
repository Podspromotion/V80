/*
 * Painel das credenciais Pix: login com 2FA, credencial ativa, troca e histórico.
 * Tudo que vem do banco entra na página como texto (textContent), nunca como HTML.
 */
import { getClient } from "./supa.js";
import { validateCredencial, MSG } from "./credencial.js";
import { buildBrCode, maskChave } from "./pix.js";
import { qrSvg } from "./qr.js";

const $ = (id) => document.getElementById(id);
const SCREENS = ["boot", "no-config", "login", "mfa-enroll", "mfa-verify", "not-admin", "painel"];
const MAX_PNG = 1024 * 1024;

const RPC_MSG = {
  nao_autorizado: "Esta conta não pode trocar a credencial.",
  sem_2fa: "Confirme o código do autenticador de novo.",
  chave_invalida: MSG.chave,
  titular_invalido: "Titular inválido: até 25 letras, números e espaços.",
  cidade_invalida: "Cidade inválida: até 15 letras, números e espaços.",
  banco_invalido: MSG.banco,
  copia_cola_invalido: MSG.formato,
  chave_diferente: MSG.chave_diferente,
  png_invalido: "O PNG não foi salvo. Envie de novo.",
};

const sb = getClient();
let factorId = null;
let pngFile = null;
let pngPayload = null;
let pending = null; // valores revisados, prontos para ativar
let activeKey = "";

function show(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  $("logout").hidden = !sb || !["mfa-enroll", "mfa-verify", "not-admin", "painel"].includes(id);
}

function msg(form, text) {
  form.querySelector("[data-msg]").textContent = text || "";
}

// ---------------------------------------------------------------- acesso

async function route() {
  const { data: session } = await sb.auth.getSession();
  if (!session.session) return show("login");

  const { data: aal, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) return show("login");

  if (aal.currentLevel !== "aal2") {
    const { data: f } = await sb.auth.mfa.listFactors();
    const verified = (f && f.totp) || [];
    if (verified.length) {
      factorId = verified[0].id;
      return show("mfa-verify");
    }
    return startEnroll();
  }

  const { data: isAdmin } = await sb.rpc("is_admin");
  if (!isAdmin) return show("not-admin");
  show("painel");
  await loadPanel();
}

async function startEnroll() {
  // Um cadastro anterior não confirmado bloqueia o novo: remove antes.
  const { data: f } = await sb.auth.mfa.listFactors();
  for (const factor of (f && f.all) || []) {
    if (factor.status !== "verified") await sb.auth.mfa.unenroll({ factorId: factor.id });
  }
  const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Painel Pix" });
  if (error) {
    show("mfa-enroll");
    return msg($("mfa-enroll"), "Não foi possível iniciar o 2FA. Recarregue a página.");
  }
  factorId = data.id;
  $("enroll-qr").src = data.totp.qr_code;
  $("enroll-secret").textContent = data.totp.secret;
  show("mfa-enroll");
}

async function verifyCode(form) {
  const code = form.code.value.trim();
  msg(form, "");
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return msg(form, "Código incorreto ou expirado. Tente o próximo código do app.");
  form.reset();
  await route();
}

$("login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  msg(form, "");
  const { error } = await sb.auth.signInWithPassword({
    email: form.email.value.trim(),
    password: form.password.value,
  });
  form.password.value = "";
  if (error) return msg(form, "E-mail ou senha incorretos.");
  await route();
});

$("mfa-enroll").addEventListener("submit", (e) => {
  e.preventDefault();
  verifyCode(e.currentTarget);
});

$("mfa-verify").addEventListener("submit", (e) => {
  e.preventDefault();
  verifyCode(e.currentTarget);
});

$("logout").addEventListener("click", async () => {
  await sb.auth.signOut();
  show("login");
});

// ---------------------------------------------------------------- painel

const fmtDate = (iso) =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

function hoursSince(iso) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 3600000);
}

async function loadPanel() {
  const [ativo, hist] = await Promise.all([
    sb.from("pix_ativo").select("chave, titular, cidade, atualizada_em").maybeSingle(),
    sb.from("pix_historico_lista").select("*").limit(50),
  ]);
  const rows = hist.data || [];
  renderActive(ativo.data, rows);
  renderHistory(rows);
}

function renderActive(a, rows) {
  $("none").hidden = !!a;
  $("active").hidden = !a;
  $("stale").hidden = true;
  if (!a) return;
  activeKey = a.chave;
  $("active-qr").innerHTML = qrSvg(buildBrCode({ chave: a.chave, titular: a.titular, cidade: a.cidade, valor: null, txid: null }));
  $("active-key").textContent = maskChave(a.chave);
  $("show-key").textContent = "Mostrar";
  $("active-titular").textContent = a.titular;
  $("active-cidade").textContent = a.cidade;
  const last = rows.find((r) => r.acao === "ativada");
  $("active-banco").textContent = last ? last.banco : "—";
  const h = hoursSince(a.atualizada_em);
  $("active-when").textContent = fmtDate(a.atualizada_em) + " (há " + (h < 1 ? "menos de 1 hora" : h + (h === 1 ? " hora" : " horas")) + ")";
  $("stale").hidden = h < 24;
}

function renderHistory(rows) {
  $("hist-empty").hidden = rows.length > 0;
  $("hist").hidden = rows.length === 0;
  const tbody = $("hist").querySelector("tbody");
  tbody.replaceChildren(
    ...rows.map((r) => {
      const tr = document.createElement("tr");
      for (const v of [fmtDate(r.feito_em), r.acao, r.banco, r.titular, r.chave_mascarada, r.feito_por_email || "—"]) {
        const td = document.createElement("td");
        td.textContent = v;
        tr.appendChild(td);
      }
      return tr;
    })
  );
}

$("show-key").addEventListener("click", () => {
  const masked = $("show-key").textContent === "Mostrar";
  $("active-key").textContent = masked ? activeKey : maskChave(activeKey);
  $("show-key").textContent = masked ? "Esconder" : "Mostrar";
});

// ---------------------------------------------------------------- nova credencial

const nova = $("nova");

function clearErrors() {
  nova.querySelectorAll("[data-err]").forEach((el) => (el.textContent = ""));
  msg(nova, "");
}

function fieldError(campo, text) {
  const el = nova.querySelector('[data-err="' + campo + '"]');
  if (el) el.textContent = text;
  else msg(nova, text);
}

function readQrFromPng(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const r = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      r ? resolve(r.data) : reject(new Error("sem_qr"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("imagem"));
    };
    img.src = url;
  });
}

nova.png.addEventListener("change", async () => {
  pngFile = null;
  pngPayload = null;
  pending = null;
  $("review").hidden = true;
  fieldError("png", "");
  const file = nova.png.files[0];
  if (!file) return;
  if (file.type !== "image/png") return fieldError("png", "Envie um arquivo PNG.");
  if (file.size > MAX_PNG) return fieldError("png", "O PNG passa de 1 MB.");
  try {
    pngPayload = await readQrFromPng(file);
    pngFile = file;
  } catch (e) {
    fieldError("png", "Não encontrei um QR code nesta imagem.");
  }
});

nova.addEventListener("input", (e) => {
  if (e.target.name !== "png") {
    pending = null;
    $("review").hidden = true;
  }
});

nova.addEventListener("submit", (e) => {
  e.preventDefault();
  clearErrors();
  if (nova.png.files[0] && !pngPayload) return fieldError("png", "Não encontrei um QR code nesta imagem.");

  const r = validateCredencial({
    chave: nova.chave.value,
    titular: nova.titular.value,
    cidade: nova.cidade.value,
    banco: nova.banco.value,
    copiaCola: nova.copiaCola.value,
    pngPayload,
  });
  if (!r.ok) {
    r.errors.forEach((err) => fieldError(err.campo, err.msg));
    return;
  }

  pending = r.values;
  const v = r.values;
  $("review-qr").innerHTML = qrSvg(buildBrCode({ chave: v.chave, titular: v.titular, cidade: v.cidade, valor: null, txid: null }));
  const list = $("review-list");
  list.replaceChildren();
  for (const [k, val] of [
    ["Chave", v.chave],
    ["Titular", v.titular],
    ["Cidade", v.cidade],
    ["Banco", v.banco],
    ["PNG", pngFile ? pngFile.name + " (conferido)" : "não enviado"],
    ["Copia e Cola", v.copiaCola ? "conferido" : "não enviado"],
  ]) {
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = val;
    list.append(dt, dd);
  }
  $("review").hidden = false;
  $("activate").focus();
});

$("cancel").addEventListener("click", () => {
  pending = null;
  $("review").hidden = true;
  nova.chave.focus();
});

$("activate").addEventListener("click", async () => {
  if (!pending) return;
  const btn = $("activate");
  btn.disabled = true;
  msg(nova, "");
  let path = null;
  try {
    if (pngFile) {
      path = crypto.randomUUID() + ".png";
      const up = await sb.storage.from("pix-qr").upload(path, pngFile, { contentType: "image/png" });
      if (up.error) {
        path = null;
        throw new Error("png_invalido");
      }
    }
    const { error } = await sb.rpc("trocar_pix", {
      p_chave: pending.chave,
      p_titular: pending.titular,
      p_cidade: pending.cidade,
      p_banco: pending.banco,
      p_copia_cola: pending.copiaCola,
      p_png_path: path,
    });
    if (error) throw new Error(error.message);
  } catch (e) {
    if (path) await sb.storage.from("pix-qr").remove([path]);
    btn.disabled = false;
    const code = String(e.message || "");
    if (code === "sem_2fa") return route();
    return msg(nova, RPC_MSG[code] || "Não foi possível trocar agora. Tente de novo.");
  }

  btn.disabled = false;
  pending = null;
  pngFile = null;
  pngPayload = null;
  nova.reset();
  $("review").hidden = true;
  msg(nova, "");
  await loadPanel();
  $("active-title").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
});

// ---------------------------------------------------------------- início

if (!sb) {
  show("no-config");
} else {
  sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") show("login");
  });
  route().catch(() => show("login"));
}
