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

// Fim de um candidato a NCM: nenhum número colado depois — nem "ponto/traço + número" (seria o começo de OUTRO número pontuado: "6104.43.00" +
// ".12"/"6204.43.00" grudado). Espaço NÃO entra aqui: é a fronteira entre números ("6104.43.00 6204.43.00" → o 1º vale).
// Início: nenhum número colado antes. Tudo SEM lookbehind (`(?:^|\D)` no lugar): Safari < 16.4 recusa a regex inteira e derrubaria o módulo.
const FIM_NCM = "(?![.\\-]?\\d)";
/** (a) candidato COM PONTO: 0000.00.00, 0000.0000 ou 00.00.00.00. Sem flag `g`/`y` (sem estado entre chamadas). */
const NCM_COM_PONTO = new RegExp(`(?:^|\\D)(?:\\d{4}\\.\\d{2}\\.\\d{2}|\\d{4}\\.\\d{4}|\\d{2}\\.\\d{2}\\.\\d{2}\\.\\d{2})${FIM_NCM}`);
/** (b)/(c) 4+2+2 com separador (ponto, traço ou espaço) opcional entre os grupos; separador vazio = 8 números seguidos. Usada com `g` numa cópia LOCAL. */
const NCM_EM_GRUPOS = `(?:^|\\D)(\\d{4})([.\\-\\s]?)(\\d{2})([.\\-\\s]?)(\\d{2})${FIM_NCM}`;

/**
 * O que a pessoa digita/cola → só números, no máximo 8. Vazio/nulo ⇒ "".
 *  - Até 8 números no texto: fica só com os números ("NCM: 6204.43.00" → "62044300"; "6104.4300" → "61044300").
 *  - MAIS de 8 números (colou um texto com outros números junto): procura o NCM por PREFERÊNCIA — (a) candidato SÓ COM PONTO (0000.00.00, 0000.0000 ou
 *    00.00.00.00); (b) 4+2+2 com separador entre os grupos — traço ou espaço, ou ponto misturado ("6104.43-00") — mas nunca "só ponto" (esse é o (a));
 *    (c) 8 números seguidos isolados; (d) os 8 PRIMEIROS números. Em cada nível vale o 1º que casar, sem número colado antes e sem número (nem
 *    ponto/traço + número) colado depois: "VECM10000123 6104.43.00" → "61044300" (o ponto ganha da REF de 8 números); "lote 12 - NCM 6104.43.00" →
 *    "61044300"; "610443009999" → "61044300". Sem aviso e sem recusar a colagem (pedido do dono).
 *  - Digitar continua igual: o campo só tem dígitos, então o 9º número não é aceito.
 * Só para digitar/colar — o Importar usa `lerNcmBruto` (estrito: não adivinha, a linha vira erro). Colar num campo que JÁ tem valor: `aoColarNcm`.
 */
export function filtrarNcm(s: string | null | undefined): string {
  const t = s ?? "";
  const numeros = t.replace(/\D/g, "");
  if (numeros.length <= 8) return numeros;
  const comPonto = NCM_COM_PONTO.exec(t);
  if (comPonto) return comPonto[0].replace(/\D/g, "");
  const re = new RegExp(NCM_EM_GRUPOS, "g");
  let semSeparador: string | null = null;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const ncm = m[1] + m[3] + m[5];
    if (m[2] || m[4]) return ncm; // (b) com traço/espaço entre os grupos
    semSeparador ??= ncm; // (c) 8 seguidos isolados: só vale se não houver (b)
  }
  return semSeparador ?? numeros.slice(0, 8);
}

/** O mínimo que `aoColarNcm` usa do evento de colar (compatível com `React.ClipboardEvent` e com o do DOM). */
export type EventoColarNcm = { clipboardData: { getData: (tipo: string) => string } | null; preventDefault: () => void };

/**
 * Ctrl+V num campo de NCM. O navegador JUNTA o colado ao que já está no campo (cursor no meio/fim): com "6104.4300" no campo, colar "6204.43.00"
 * chegaria ao `onChange` como "43006204" (o filtro não tem como saber que era um NCM novo). Então, se o texto colado (SÓ ele, `clipboardData`) tem um
 * NCM de 8 números (`filtrarNcm` devolve 8), cancela o colar nativo e entrega o NCM INTEIRO a `aplicar`: o campo todo VIRA esse NCM (substitui, não
 * junta). Com menos de 8 números no colado ("43.00" num campo com "6104") não faz nada: o colar normal acontece e o `onChange` filtra.
 * Quebra de linha no fim e aspas de fora (UMA célula copiada do Excel: "6204.43.00\r\n", '"6204.43.00"\r\n') não atrapalham: saem antes de extrair.
 * `ehBlocoDaGrade`: só nas células das grades — o MESMO critério com que a grade decide se o texto é um BLOCO de várias células (`ehBlocoColavel` do
 * `colar-tsv` da grade; vem por parâmetro para não criar import circular: os `colar-tsv` importam `filtrarNcm` daqui). Bloco de verdade (TAB, várias
 * linhas, aspas com quebra dentro) é do colar de várias células da tabela, que não olha `defaultPrevented`: a célula não intercepta (senão aplicaria 2×).
 * Valor simples — inclusive com a quebra final do Excel — a célula intercepta.
 */
export function aoColarNcm(
  e: EventoColarNcm,
  aplicar: (ncm: string) => void,
  o?: { ehBlocoDaGrade?: (texto: string) => boolean },
): void {
  const bruto = e.clipboardData?.getData("text/plain") || e.clipboardData?.getData("text") || "";
  if (o?.ehBlocoDaGrade?.(bruto)) return;
  const texto = bruto.replace(/[\r\n]+$/, "").replace(/^\s*"([\s\S]*)"\s*$/, "$1");
  const ncm = filtrarNcm(texto);
  if (ncm.length < 8) return;
  e.preventDefault();
  aplicar(ncm);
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
