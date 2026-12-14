// Exportar dados › Tecido POR MÊS (e por pedido) — o lado do ARQUIVO. Funções PURAS (sem React/Supabase), plugadas no `baixarExport` pelo driver do tecido.
//
// O banco (`_exportar_tecidos_core`, migrations 20261231110000 e 20261231111000) é quem monta as linhas de mês e de pedido e marca TODA linha, no modo por
// mês, com a meta `_linha` (artigo | variante | mes | pedido) e `_tipo` (Tecido | Forro | Entretela | Sem uso nas fichas). Aqui o front só decide o que o
// ARQUIVO faz com elas (a prévia é paginada por artigo: totais parciais enganariam, então ela não os mostra):
//   - SUBTOTAL por Tipo (só quando há 2+ Tipos) e TOTAL GERAL (sempre), em linhas novas;
//   - os totais somam SÓ as linhas de variante (nível 2) ou de artigo (nível 1) — NUNCA as de mês nem as de pedido (inclusive "Sem data" e "Ajuste de rolo",
//     que são `_linha = 'mes'`) e nunca a linha-pai do nível 2 (o total do artigo, que duplicaria as variantes);
//   - a variante que tem linha de mês logo abaixo é PINTADA; as linhas de total saem em NEGRITO; mês, pedido e pai ficam sem estilo.
// Os estilos só existem em Excel (.xlsx); com 1 aba o arquivo continua CSV — sem cor, mas com as mesmas linhas de mês e de total.
import { COR_VARIANTE_COM_MESES, type EstiloAplicado, type EstilosExport } from "@/lib/integracao/export-estilo";

type Linha = Record<string, unknown>;

/** As colunas de QUANTIDADE EM METROS: as únicas que o total soma (rendimento, largura, preço, nº de OCs, datas e códigos nunca somam). */
export const COLUNAS_SOMAVEIS_TECIDO = [
  "oc_recebido_m", "oc_a_receber_m", "est_fisico_m", "est_previsto_m", "est_reservado_m", "cq_ok_m", "cq_pendente_m", "cq_alerta_m", "oc_cancelado_m",
] as const;

/** Rótulo da última linha do arquivo (vai na coluna Nome). */
export const ROTULO_TOTAL_GERAL = "Total geral";
/** Rótulo do subtotal de um Tipo (vai na coluna Nome): "Total Forro". */
export const rotuloSubtotal = (tipo: string): string => `Total ${tipo}`;

const marcou = (colunas: readonly string[], chave: string) => colunas.includes(chave);
const marcouMedida = (colunas: readonly string[]) => marcou(colunas, "oc_recebido_m") || marcou(colunas, "oc_a_receber_m");

/**
 * MODO POR MÊS — espelho EXATO do gatilho `v_mes` do servidor: nível 2 marcado + Mês + Ano + (Recebido e/ou A receber). Só nele o servidor devolve as linhas de
 * mês, ordena por Tipo e põe a meta `_linha`/`_tipo`; só nele o arquivo ganha totais e cor. (Pedido NÃO é gatilho: ele nem aparece mais na tela.)
 */
export function modoPorMes(colunas: readonly string[], niveis: readonly string[]): boolean {
  return niveis.includes("2") && marcou(colunas, "mes") && marcou(colunas, "ano") && marcouMedida(colunas);
}

/** MODO POR PEDIDO — espelho do gatilho `v_ped` do servidor: nível 2 + Nº do pedido + (Recebido e/ou A receber). Mês e Ano são indiferentes. */
export function modoPorPedido(colunas: readonly string[], niveis: readonly string[]): boolean {
  return niveis.includes("2") && marcou(colunas, "oc_numero_pedido") && marcouMedida(colunas);
}

/** Aviso da PRÉVIA do tecido por mês: os totais (e a cor) só existem no arquivo. */
export const AVISO_PREVIA_TECIDO_MES = "Os subtotais por Tipo e o Total geral aparecem só no arquivo baixado (a prévia é paginada por tecido).";
/** Modo por mês com SÓ o nível “Até variante”: sem a aba do outro nível o arquivo sai em CSV, e cor/negrito só existem no Excel. */
export const AVISO_MES_SO_EXCEL = "Cor e negrito só existem no Excel: com um nível só o arquivo sai em CSV, sem cor.";
/** Modo por mês com os 2 níveis: a prévia mostra o MENOR nível (“Cabeçalho”), que não tem as linhas de mês — elas estão em “Até variante”. */
export const AVISO_MES_PREVIA_CABECALHO = "A prévia mostra o nível “Cabeçalho”; as linhas de mês estão no nível “Até variante”.";
/** Nº do pedido marcado e a prévia mostrando um nível em que ele NÃO tem valor (só o Cabeçalho marcado, ou o Cabeçalho como menor nível). */
export const AVISO_PEDIDO_SO_NIVEL_2 = "O Nº do pedido aparece só no nível “Até variante”.";
/** Nº do pedido marcado com o nível “Até variante”, mas sem Recebido nem A receber: a coluna sairia vazia. */
export const AVISO_PEDIDO_SEM_MEDIDA = "O Nº do pedido só aparece com Recebido e/ou A receber marcados.";

/**
 * Aviso(s) da prévia do tecido (puro; o driver o pluga em `avisoPrevia`). Vários podem valer juntos e saem em um texto só, na ordem abaixo:
 * - MODO POR MÊS: sempre que os totais só existem no arquivo; mais (a) só “Até variante” → cor e negrito só no Excel (1 nível = CSV, sem cor) OU (b) os 2 níveis
 *   → a prévia mostra o “Cabeçalho” (o menor nível marcado), que não tem as linhas de mês.
 * - Nº DO PEDIDO marcado: fora do modo por pedido, por que a coluna sairia vazia; DENTRO dele, com o “Cabeçalho” marcado (c) a prévia mostra o menor nível — e
 *   nele a coluna é sempre vazia.
 */
export function avisoPreviaTecido(colunas: readonly string[], niveis: readonly string[]): string | null {
  const partes: string[] = [];
  if (modoPorMes(colunas, niveis)) {
    partes.push(AVISO_PREVIA_TECIDO_MES);
    partes.push(niveis.includes("1") ? AVISO_MES_PREVIA_CABECALHO : AVISO_MES_SO_EXCEL);
  }
  if (marcou(colunas, "oc_numero_pedido")) {
    if (!modoPorPedido(colunas, niveis)) partes.push(niveis.includes("2") ? AVISO_PEDIDO_SEM_MEDIDA : AVISO_PEDIDO_SO_NIVEL_2);
    else if (niveis.includes("1")) partes.push(AVISO_PEDIDO_SO_NIVEL_2);
  }
  return partes.length > 0 ? partes.join(" ") : null;
}

/** `-0` vira `0`; 2 casas (o servidor já manda no máximo 2): a soma de decimais em ponto flutuante não pode vazar `0.30000000000000004` para a planilha. */
const arredondar = (n: number): number => Math.round(n * 100) / 100 || 0;

type Soma = Map<string, number>;
function somar(soma: Soma, l: Linha): void {
  for (const k of COLUNAS_SOMAVEIS_TECIDO) {
    const v = l[k];
    if (typeof v === "number" && Number.isFinite(v)) soma.set(k, (soma.get(k) ?? 0) + v);
  }
}

/** Linha de total: `nome` = rótulo; as colunas somáveis presentes levam a soma (null se nenhuma linha trouxe número); todas as outras ficam null. */
function linhaDeTotal(meta: "subtotal" | "total", rotulo: string, colunas: readonly string[], soma: Soma, tipo: string | null): Linha {
  const l: Linha = {};
  for (const c of colunas) l[c] = null;
  l.nome = rotulo;
  for (const k of COLUNAS_SOMAVEIS_TECIDO) {
    if (colunas.includes(k)) l[k] = soma.has(k) ? arredondar(soma.get(k)!) : null;
  }
  l._linha = meta;
  if (tipo !== null) l._tipo = tipo;
  return l;
}

/**
 * Acrescenta as linhas de total a uma aba do modo por mês (as linhas vêm do servidor já ORDENADAS por Tipo, e as de mês/pedido carregam o `_tipo` da
 * variante, então cada Tipo é um trecho contínuo): o subtotal de um Tipo entra logo depois da última linha dele e o Total geral no fim.
 * - Soma só `_linha === "variante"` (nível 2) ou `"artigo"` (nível 1). Nunca mês, pedido, "Sem data", "Ajuste de rolo" nem a linha-pai do nível 2.
 * - Subtotais só quando há 2+ Tipos entre as linhas somadas; com 1 Tipo só o Total geral (que sempre existe, desde que haja linhas).
 * - Só as colunas somáveis que estão em `colunas` recebem número; `nome` leva o rótulo e o resto fica null. Não muta a entrada.
 * - Nenhuma linha com a meta `_linha` (texto): banco velho, ou o espelho TS do gatilho divergiu do SQL — não há como saber o que é variante/artigo, então as
 *   linhas voltam como vieram, SEM total (um "Total geral" todo em branco enganaria). Devolve uma cópia.
 */
export function comTotaisTecido(linhas: readonly Linha[], colunas: readonly string[], nivel: string): Linha[] {
  if (linhas.length === 0) return [];
  if (!linhas.some((l) => typeof l._linha === "string")) return [...linhas];
  const alvo = nivel === "1" ? "artigo" : "variante";
  const tipoDe = (l: Linha): string | null => (typeof l._tipo === "string" && l._tipo !== "" ? l._tipo : null);
  const tipos = new Set<string>();
  for (const l of linhas) {
    const t = tipoDe(l);
    if (l._linha === alvo && t !== null) tipos.add(t);
  }
  const comSubtotal = tipos.size >= 2;

  const saida: Linha[] = [];
  const geral: Soma = new Map();
  let grupo: Soma = new Map();
  let somadasNoGrupo = 0;
  let tipoAtual: string | null = null;
  const fecharGrupo = () => {
    // Um Tipo sem nenhuma linha somada (só o pai, sem variantes) não ganha subtotal vazio.
    if (comSubtotal && tipoAtual !== null && somadasNoGrupo > 0) saida.push(linhaDeTotal("subtotal", rotuloSubtotal(tipoAtual), colunas, grupo, tipoAtual));
  };
  linhas.forEach((l, i) => {
    const t = tipoDe(l);
    if (i > 0 && t !== tipoAtual) { fecharGrupo(); grupo = new Map(); somadasNoGrupo = 0; }
    tipoAtual = t;
    saida.push(l);
    if (l._linha === alvo) { somar(grupo, l); somar(geral, l); somadasNoGrupo++; }
  });
  fecharGrupo();
  saida.push(linhaDeTotal("total", ROTULO_TOTAL_GERAL, colunas, geral, null));
  return saida;
}

/** As chaves de dado das linhas (sem a meta `_…`): a lista de colunas quando o chamador não a informa. */
function chavesDasLinhas(linhas: readonly Linha[]): string[] {
  const ks = new Set<string>();
  for (const l of linhas) for (const k of Object.keys(l)) if (!k.startsWith("_")) ks.add(k);
  return [...ks];
}

/**
 * A porta de estilos do `baixarExport` para o tecido por mês.
 * - `linhasDaAba` = `comTotaisTecido` (as linhas de total são linhas NOVAS da aba). `colunas` = as colunas do export (o driver passa as marcadas); sem elas, as
 *   deduz das próprias linhas.
 * - `estilos` roda sobre as linhas FINAIS (as de `linhasDaAba`): a variante cuja linha SEGUINTE é de mês é pintada em todas as colunas da aba (as linhas
 *   "Sem data" e "Ajuste de rolo" também são `_linha = 'mes'`: a variante que só tem elas também é pintada; elas mesmas nunca recebem estilo); subtotal e
 *   total ficam em negrito, também em todas as colunas. Mês, pedido e a linha-pai do nível 2 ficam sem estilo.
 */
export function estilosTecidoPorMes(colunas?: readonly string[]): EstilosExport {
  return {
    linhasDaAba: (nivel, linhas) => comTotaisTecido(linhas, colunas ?? chavesDasLinhas(linhas), nivel),
    estilos: (_nivel, linhas, colunasDaAba) => {
      const aplicados: EstiloAplicado[] = [];
      linhas.forEach((l, i) => {
        if (l._linha === "variante" && linhas[i + 1]?._linha === "mes") {
          for (const coluna of colunasDaAba) aplicados.push({ linha: i, coluna, estilo: { fill: COR_VARIANTE_COM_MESES } });
        } else if (l._linha === "subtotal" || l._linha === "total") {
          for (const coluna of colunasDaAba) aplicados.push({ linha: i, coluna, estilo: { bold: true } });
        }
      });
      return aplicados;
    },
  };
}
