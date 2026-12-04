/*
 * Validação do formulário "Nova credencial" do painel. Função pura.
 * O servidor (trocar_pix) valida de novo; isto é o retorno imediato.
 */
import { isChaveAleatoria, normalizeText, assertChave, PixError } from "./pix.js";

export const MSG = {
  crc: "O código Pix está corrompido (CRC não confere).",
  formato: "Isto não é um código Pix.",
  nao_pix: "Isto não é um código Pix.",
  sem_chave: "Este é um Pix dinâmico, sem chave. Use o Pix estático da chave aleatória.",
  chave_diferente: "A chave dentro do código não é a chave digitada.",
  chave: "Chave aleatória inválida. Ela tem o formato 123e4567-e89b-12d3-a456-426614174000.",
  titular: "Informe o nome do titular da conta.",
  cidade: "Informe a cidade do titular.",
  banco: "Informe o banco (2 a 60 caracteres).",
};

const clean = (v) => (v == null ? "" : String(v).trim());

export function validateCredencial({ chave, titular, cidade, banco, copiaCola, pngPayload }) {
  const errors = [];
  const values = {
    chave: clean(chave).toLowerCase(),
    titular: normalizeText(titular, 25),
    cidade: normalizeText(cidade, 15),
    banco: clean(banco),
    copiaCola: clean(copiaCola) || null,
    pngPayload: clean(pngPayload) || null,
  };

  const chaveOk = isChaveAleatoria(values.chave);
  if (!chaveOk) errors.push({ campo: "chave", msg: MSG.chave });
  if (!values.titular) errors.push({ campo: "titular", msg: MSG.titular });
  if (!values.cidade) errors.push({ campo: "cidade", msg: MSG.cidade });
  if (values.banco.length < 2 || values.banco.length > 60) errors.push({ campo: "banco", msg: MSG.banco });

  // Só dá para conferir o código contra uma chave bem formada.
  if (chaveOk) {
    for (const [campo, code] of [["copiaCola", values.copiaCola], ["png", values.pngPayload]]) {
      if (!code) continue;
      try {
        assertChave(code, values.chave);
      } catch (e) {
        if (!(e instanceof PixError)) throw e;
        errors.push({ campo, msg: MSG[e.code] || MSG.formato });
      }
    }
  }

  return { ok: errors.length === 0, errors, values };
}
