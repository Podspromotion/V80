/*
 * Acesso ao Supabase: cliente único e leitura da credencial Pix ativa.
 */
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_ANON_KEY, IS_LOCAL } from "./config.js";

let client = null;

export function getClient() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return client;
}

// Credencial ativa ou null (sem configuração, sem rede, tempo esgotado ou nenhuma ativa).
export async function fetchActivePix({ timeoutMs = 8000 } = {}) {
  if (IS_LOCAL && window.__SIM_SEM_PIX === true) return null; // ?simular=sem-pix (serve.py)
  const c = getClient();
  if (!c) return null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const { data, error } = await c
      .from("pix_ativo")
      .select("chave, titular, cidade, atualizada_em")
      .abortSignal(ac.signal)
      .maybeSingle();
    if (error || !data) return null;
    return { chave: data.chave, titular: data.titular, cidade: data.cidade, atualizadaEm: data.atualizada_em };
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
