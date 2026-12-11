// NCM só com 8 números (dono, 11/12/2026: "deixe a pessoa possa preencher apenas 8 dígitos; sem poder inserir letra, caracteres
// especiais e pontuações"). FONTE ÚNICA do front — todo campo de NCM (Sheet do Planejamento, grades, cadastros, Integração,
// Exportar, Importar) filtra, valida e avisa por aqui. O gatilho do banco (`trg_ncm_digitos`, `modelos`/`artigos`/`aviamentos`)
// repete a regra por trás: tira o que não é número e recusa `P0001 ncm_invalido:` quando o NCM MUDA e não fecha 8.
//
// REGRA DE OURO: o filtro vale SÓ para o que a pessoa DIGITA ou COLA. Um valor que veio do servidor (ex.: "6104.4300", antigo, de
// produto Integrável/Integrado com o NCM travado) NUNCA é reescrito ao carregar, ao exibir nem ao salvar — mexer nele dispararia a
// trava `integracao_travado: ncm`. Por isso a validação é por MUDANÇA (`ncmMudouInvalido`): o valor antigo que não fecha 8 não
// bloqueia salvar OUTRO campo do mesmo item.

/** Texto da tela (e tradução do `ncm_invalido:` do servidor) — o mesmo em toda parte. */
export const MSG_NCM_INVALIDO = "O NCM precisa ter exatamente 8 números (sem ponto, letra ou outro caractere).";
export const PLACEHOLDER_NCM = "8 números, ex.: 61091000";

/** NCM no formato 4+2+2 números, separador opcional (ponto, traço ou espaço) entre os grupos e SEM número colado antes ou depois. Sem lookbehind
 *  (`(?:^|\D)` no lugar): Safari < 16.4 recusa a regex inteira e derrubaria o módulo. */
const PADRAO_NCM = /(?:^|\D)(\d{4})[.\-\s]?(\d{2})[.\-\s]?(\d{2})(?!\d)/;

/**
 * O que a pessoa digita/cola → só números, no máximo 8. Vazio/nulo ⇒ "".
 *  - Até 8 números no texto: fica só com os números ("NCM: 6204.43.00" → "62044300"; "6104.4300" → "61044300").
 *  - MAIS de 8 números (colou um texto com outros números junto): procura nele o NCM no formato 4+2+2 (ver `PADRAO_NCM`; o 1º que casar) e cola só
 *    esses 8 ("lote 12 - NCM 6104.43.00" → "61044300"; "Ref 123456789 NCM 5806.20.00" → "58062000"); sem o padrão isolado, ficam os 8
 *    PRIMEIROS números ("610443009999" → "61044300"). Sem aviso e sem recusar a colagem (pedido do dono).
 *  - Digitar continua igual: o campo só tem dígitos, então o 9º número não é aceito.
 * Só para digitar/colar — o Importar usa `lerNcmBruto` (estrito: não adivinha, a linha vira erro).
 */
export function filtrarNcm(s: string | null | undefined): string {
  const t = s ?? "";
  const numeros = t.replace(/\D/g, "");
  if (numeros.length <= 8) return numeros;
  const m = PADRAO_NCM.exec(t);
  return m ? m[1] + m[2] + m[3] : numeros.slice(0, 8);
}

/** Vazio (ou só espaço) é válido — o NCM é opcional; preenchido precisa ter EXATAMENTE 8 números. */
export function ncmValido(s: string | null | undefined): boolean {
  const t = s ?? "";
  return t.trim() === "" || /^\d{8}$/.test(t);
}

/**
 * O MESMO NCM? Igual como texto (`null`/""/só espaço = o mesmo vazio) OU o mesmo NÚMERO em outra grafia ("6104.4300" × "61044300") — a régua do
 * servidor (`trg_ncm_digitos`): UPDATE com o mesmo número em outra grafia é "não mudou" (mantém o valor gravado, não dispara a trava da Integração).
 */
function mesmoNcm(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  if (x === y) return true;
  const dx = x.replace(/\D/g, "");
  return dx !== "" && dx === y.replace(/\D/g, "");
}

/** `true` só se o NCM MUDOU em relação ao carregado (comparando por NÚMEROS) E o novo não é válido. `null` e "" contam como o mesmo vazio. */
export function ncmMudouInvalido(novo: string | null | undefined, antigo: string | null | undefined): boolean {
  return !mesmoNcm(novo, antigo) && !ncmValido(novo);
}

/**
 * NCM de TEXTO BRUTO que a pessoa NÃO digitou no campo — célula de planilha importada, NCM do card de origem do Duplicar: mesma régua do
 * gatilho do banco (tira o que não é número; precisa sobrar EXATAMENTE 8). Vazio ⇒ `{ok, ncm:null}`; "6109.10.00" ⇒ `{ok, ncm:"61091000"}`;
 * o resto ⇒ `{ok:false}`. NÃO corta em 8 (diferente de `filtrarNcm`, que é para digitar/colar): "6109100012" não pode ser encurtado em
 * silêncio, e texto sem número nenhum ("abc") não vira vazio — nunca apaga/troca o NCM calado.
 */
export type NcmBruto = { ok: true; ncm: string | null } | { ok: false; bruto: string };
export function lerNcmBruto(s: string | null | undefined): NcmBruto {
  const bruto = (s ?? "").trim();
  if (bruto === "") return { ok: true, ncm: null };
  const numeros = bruto.replace(/\D/g, "");
  return /^\d{8}$/.test(numeros) ? { ok: true, ncm: numeros } : { ok: false, bruto };
}

/**
 * Importar Dados: lê o NCM de uma linha da planilha. Devolve o NCM a guardar no cabeçalho (os 8 números NORMALIZADOS; vazio = null; texto que
 * não fecha 8 mantém o texto como veio, para a tela mostrar o que a planilha trazia) e, se for o caso, o erro da linha (`MSG_NCM_INVALIDO`).
 * Vale também no `revalidar` (a célula editada na análise já vem filtrada pelo campo). NUNCA apaga o NCM existente: linha com erro não vai ao servidor.
 */
export function ncmDaPlanilha(s: unknown): { ncm: string | null; erro: string | null } {
  const bruto = s == null ? "" : String(s);
  const r = lerNcmBruto(bruto);
  return r.ok ? { ncm: r.ncm, erro: null } : { ncm: r.bruto, erro: MSG_NCM_INVALIDO };
}

/**
 * NCM do card de ORIGEM no Duplicar (o INSERT do servidor confere SEMPRE, ao contrário do UPDATE). NÃO bloqueia o Duplicar (ruling I3 b): copia só o
 * NCM NORMALIZADO quando ele fecha 8 números ("6104.4300" → "61044300"; vazio → null); se a origem não fecha 8 (ex.: "111111" antigo), o card novo
 * nasce SEM NCM e `aviso` diz isso (a tela mostra após duplicar) — o servidor também não copia NCM inválido no Replicar.
 */
export function ncmParaDuplicar(origem: string | null | undefined): { ncm: string | null; aviso: string | null } {
  const r = lerNcmBruto(origem);
  if (r.ok) return { ncm: r.ncm, aviso: null };
  return { ncm: null, aviso: `O NCM do card de origem (${r.bruto}) não tem 8 números e não foi copiado. Preencha o NCM no card novo.` };
}
