// % Loss padrão da loja (loss-geral T8) — regras PURAS do campo da Config da Loja (`tenant_config.loss_padrao numeric(5,2)`, NULL = sem padrão).
// VAZIO ≠ 0: `null` = loja sem padrão (a linha nova nasce com 0, como antes); `0` = padrão zero explícito. Nunca converta vazio em 0 (`?? 0`,
// `Number("")`, `|| 0`) nem 0 em "sem padrão". A faixa (0 a 100) e as 2 casas são as do servidor: `salvar_config_loja` recusa o resto com P0001,
// então o campo da tela já nunca deixa chegar lá (corta/trava ao digitar). Quem LÊ o padrão para as linhas novas é a Task 9 (`useLossPadrao`).

/** Teto do % (o CHECK do banco e a RPC aceitam 0 a 100). */
export const LOSS_PADRAO_MAX = 100;
/** Casas decimais (numeric(5,2)). */
export const LOSS_PADRAO_CASAS = 2;

/**
 * O que a pessoa digitou → `{ texto, valor }`: `texto` é o que o campo passa a mostrar (só dígitos e UM separador, no máximo 2 casas, trava em 100);
 * `valor` é o que vai ao rascunho — `null` (campo vazio ou só o separador) ou o número. Vírgula e ponto valem; sinal de menos, letras e espaços são
 * descartados; a partir do 2º separador o resto é ignorado. Acima de 100 vira 100.
 */
export function lossPadraoDeTexto(entrada: string): { texto: string; valor: number | null } {
  let sep: string | null = null;
  let inteira = "";
  let casas = "";
  for (const ch of entrada) {
    if (ch >= "0" && ch <= "9") {
      if (sep === null) inteira += ch;
      else casas += ch;
    } else if (ch === "," || ch === ".") {
      if (sep !== null) break; // 2º separador: o resto não vale
      sep = ch;
    }
    // qualquer outro caractere (letra, "-", espaço): descartado
  }
  casas = casas.slice(0, LOSS_PADRAO_CASAS);
  const texto = inteira + (sep ?? "") + casas;
  if (inteira === "" && casas === "") return { texto, valor: null };
  const valor = Number(`${inteira || "0"}.${casas || "0"}`);
  if (valor > LOSS_PADRAO_MAX) return { texto: String(LOSS_PADRAO_MAX), valor: LOSS_PADRAO_MAX };
  return { texto, valor };
}

/** Valor → texto do campo em repouso (vírgula decimal). `null`/`undefined` = campo vazio; `0` = "0". */
export function textoDoLossPadrao(v: number | null | undefined): string {
  return typeof v === "number" && Number.isFinite(v) ? String(v).replace(".", ",") : "";
}

/** Valor → frase curta ("sem padrão" | "5%" | "5,5%"). */
export function descricaoLossPadrao(v: number | null | undefined): string {
  return typeof v === "number" && Number.isFinite(v) ? `${textoDoLossPadrao(v)}%` : "sem padrão";
}

/** Coluna crua do servidor (`tenant_config.loss_padrao`) → valor da tela. Ausente/vazio/inválido = `null` (NUNCA 0). O `numeric` pode chegar como texto. */
export function lossPadraoDoServidor(x: unknown): number | null {
  if (typeof x !== "number" && typeof x !== "string") return null;
  if (x === "") return null;
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) ? n : null;
}
