/*
 * Configuração do pagamento. Tudo aqui é público por desenho:
 * a chave "anon" do Supabase só alcança o que as políticas do banco permitem.
 * Nunca coloque aqui a chave service_role nem senha alguma.
 */
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

// No computador: Supabase local (npx supabase start), com a chave de demonstração padrão dele.
// No site publicado: o projeto de produção (preencher na Task 9).
export const SUPABASE_URL = LOCAL ? "http://127.0.0.1:54321" : "";
export const SUPABASE_ANON_KEY = LOCAL
  ? "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0"
  : "";

// WhatsApp do vendedor, só dígitos com o código do país. Vazio até ser informado.
export const WHATSAPP = "";

export const IS_LOCAL = LOCAL;
