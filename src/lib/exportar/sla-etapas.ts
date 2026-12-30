// Exportar dados › nível 5 "SLA por etapa" — a MONTAGEM pura (pos-f, Task 5). Sem React, sem Supabase.
//
// A conta toda é a do Dashboard › Leadtime (`@/lib/leadtime-sla`, que aqui só é CONSUMIDO): `resolverColunasEtapasSla` escolhe as etapas medidas de cada origem e
// `calcularLinhasSla` calcula dias, SLA aplicável (a Subcategoria 1 na etapa `slaServico`), desvio e os totais. Este arquivo só junta o que o Dashboard já faz, uma sub-aba
// por origem (Interno / Acabado / Importado), numa planilha só: 1 linha por PRODUTO do nível 1 do arquivo + as colunas por etapa (`sla__<etapa>__dias|ideal|desvio`).
//
// Os 3 campos "mestres" (`sla_etapa_dias|ideal|desvio`) não viram coluna: cada um se expande em uma coluna por etapa. Os 4 totais viram coluna comum.
// Desvio total = `Total nas etapas com prazo − SLA total`: o `Total (dias)` conta também a etapa sem SLA (ex.: Compra), por isso ele sozinho não fecha com o desvio.
//
// COLUNAS FIXAS POR ARQUIVO (Ruling T5-2, resolvido na Task 6): por padrão as colunas por etapa saem dos itens dos produtos DESTA chamada. Chamada por página da prévia ou por lote do
// Baixar daria um conjunto de colunas diferente em cada uma. Por isso `montarNivelSla` aceita `itensParaColunas`: quem chama passa os itens da LOJA inteira (o que a RPC devolve) e as
// colunas ficam as mesmas em toda página e no arquivo (como o Dashboard, que resolve as colunas sobre todos os itens do filtro); as LINHAS continuam só dos produtos da chamada.
// Custo aceito: pode aparecer coluna sem nenhum valor (etapa que só outro produto da loja mediu).
import type { CampoExport } from "@/lib/integracao/campos-export";
import {
  calcularLinhasSla,
  resolverColunasEtapasSla,
  type EtapaSlaColuna,
  type EtapaSlaConfig,
  type ItemLeadtimeRaw,
  type LinhaProdutoSla,
} from "@/lib/leadtime-sla";

type Linha = Record<string, unknown>;
type Origem = "interno" | "revenda" | "importado";

/** O número do nível no arquivo (1 = SKU/pai, 2 = cor, 3 = tamanho, 4 = Movimentações, 5 = SLA por etapa). */
export const NIVEL_SLA = "5";

const GRUPO_SLA = "SLA por etapa";
const campoSla = (key: string, rotulo: string): CampoExport => ({ key, rotulo, soVariante: false, grupo: GRUPO_SLA, niveis: [NIVEL_SLA] });

/** Os 7 campos do nível 5, na ordem das colunas. Os 3 primeiros são mestres (viram uma coluna por etapa); os 4 últimos são os totais do produto. */
export const CAMPOS_SLA_ETAPA: readonly CampoExport[] = [
  campoSla("sla_etapa_dias", "Dias em cada etapa"),
  campoSla("sla_etapa_ideal", "SLA ideal de cada etapa"),
  campoSla("sla_etapa_desvio", "Desvio de cada etapa"),
  campoSla("sla_total_dias", "Total (dias) — todas as etapas"),
  campoSla("sla_total_dias_com_prazo", "Total nas etapas com prazo (dias)"),
  campoSla("sla_total_ideal", "SLA total (dias)"),
  campoSla("sla_total_desvio", "Desvio total (dias)"),
];

export type ParteSla = "dias" | "ideal" | "desvio";

/** Ordem fixa das partes numa etapa (lado a lado), o mestre que liga cada uma, o que ela lê da célula do Dashboard e o final do rótulo. */
const PARTES: readonly { parte: ParteSla; mestre: string; celula: "dias" | "sla" | "desvio"; rotulo: string }[] = [
  { parte: "dias", mestre: "sla_etapa_dias", celula: "dias", rotulo: "dias" },
  { parte: "ideal", mestre: "sla_etapa_ideal", celula: "sla", rotulo: "SLA ideal" },
  { parte: "desvio", mestre: "sla_etapa_desvio", celula: "desvio", rotulo: "desvio" },
];

/** Os 4 totais: a chave da coluna e o campo de `LinhaProdutoSla` de onde vem. */
const TOTAIS: readonly { key: string; campo: "totalDias" | "totalDiasComSla" | "totalSla" | "totalDesvio" }[] = [
  { key: "sla_total_dias", campo: "totalDias" },
  { key: "sla_total_dias_com_prazo", campo: "totalDiasComSla" },
  { key: "sla_total_ideal", campo: "totalSla" },
  { key: "sla_total_desvio", campo: "totalDesvio" },
];

/** Os 4 totais, na ordem do catálogo (as chaves que viram coluna comum; os 3 primeiros campos do catálogo são os mestres, que expandem por etapa). */
export const CHAVES_TOTAIS_SLA: readonly string[] = TOTAIS.map((t) => t.key);

const ORIGENS: readonly Origem[] = ["interno", "revenda", "importado"];
const PREFIXO_DINAMICA = "sla__";
const CHAVES_DO_CATALOGO: ReadonlySet<string> = new Set(CAMPOS_SLA_ETAPA.map((c) => c.key));

/**
 * A chave da coluna de uma etapa. A etapa pode ter `:` (ex. `kanban:prova`); a preferência de largura da prévia separa pelo ÚLTIMO `:` (`PreviaTabela.tsx`),
 * e o final aqui nunca tem `:`, então a chave não quebra.
 */
export function chaveSlaDinamica(etapa: string, parte: ParteSla): string {
  return `${PREFIXO_DINAMICA}${etapa}__${parte}`;
}

/** É uma coluna por etapa (`sla__…`, com DOIS sublinhados — as 7 do catálogo começam com `sla_`). */
export function ehColunaSlaDinamica(k: string): boolean {
  return k.startsWith(PREFIXO_DINAMICA);
}

/** É do nível 5: uma das 7 do catálogo ou uma coluna por etapa. */
export function ehChaveSla(k: string): boolean {
  return CHAVES_DO_CATALOGO.has(k) || ehColunaSlaDinamica(k);
}

export type DadosSlaEtapas = { etapas: EtapaSlaConfig[]; kanbanOrder: unknown; itens: ItemLeadtimeRaw[]; slaServico: string | null };

const ehObjeto = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === "object";

/**
 * Lê a resposta do servidor (`{ etapas, kanbanOrder, itens, slaServico }`). Sem a lista de `itens` ou a de `etapas` = `null` (a tela mostra erro). Lista VAZIA é válida:
 * loja sem nenhum item medido não é erro. Elemento que não é objeto é descartado; `slaServico` que não é texto (ou é vazio) vira `null`.
 */
export function lerDadosSlaEtapas(data: unknown): DadosSlaEtapas | null {
  if (!ehObjeto(data) || Array.isArray(data)) return null;
  const { etapas, itens, kanbanOrder, slaServico } = data;
  if (!Array.isArray(etapas) || !Array.isArray(itens)) return null;
  return {
    etapas: etapas.filter(ehObjeto) as unknown as EtapaSlaConfig[],
    kanbanOrder,
    itens: itens.filter(ehObjeto) as unknown as ItemLeadtimeRaw[],
    slaServico: typeof slaServico === "string" && slaServico !== "" ? slaServico : null,
  };
}

/**
 * As colunas da aba: as do interno; a `compra` (que só os comprados têm) entra antes da 1ª coluna que não é Planejamento nem kanban (ou no fim, se não houver);
 * depois, as dos comprados (revenda, depois importado) que ainda faltarem, na ordem em que vieram.
 */
function unirColunas(porOrigem: Record<Origem, EtapaSlaColuna[]>): EtapaSlaColuna[] {
  const colunas = [...porOrigem.interno];
  const comprados = [...porOrigem.revenda, ...porOrigem.importado];
  const compra = comprados.find((c) => c.etapa === "compra");
  if (compra && !colunas.some((c) => c.etapa === "compra")) {
    const i = colunas.findIndex((c) => c.tipo !== "kanban" && c.etapa !== "planejamento");
    colunas.splice(i < 0 ? colunas.length : i, 0, compra);
  }
  for (const c of comprados) if (!colunas.some((x) => x.etapa === c.etapa)) colunas.push(c);
  return colunas;
}

/**
 * Monta o nível 5: UMA linha por produto do nível 1 (a 1ª de cada `_modelo_id`; a coluna de serviço repete a linha do produto no nível 1), na ordem do nível 1, com as
 * chaves da linha dele + as colunas por etapa dos mestres marcados + os totais marcados. Produto sem item de SLA (card novo) fica na planilha com tudo `null`.
 * `campos` é a lista de chaves marcadas. Devolve também as chaves das colunas por etapa (na ordem: Planejamento, kanban, Compra, Serviços…) e o rótulo de cada uma.
 * `itensParaColunas` (opcional): os itens sobre os quais as COLUNAS são resolvidas (a loja inteira, para colunas fixas por arquivo); sem ele, só os itens dos produtos da chamada.
 */
export function montarNivelSla(
  linhasNivel1: readonly Linha[],
  campos: readonly string[],
  dados: DadosSlaEtapas,
  itensParaColunas?: readonly ItemLeadtimeRaw[],
): { linhas: Linha[]; colunasDinamicas: string[]; rotulos: Record<string, string> } {
  // 1. produtos do nível 1, sem repetir; linha sem `_modelo_id` não é produto.
  const base: Linha[] = [];
  const ids = new Set<string>();
  for (const l of linhasNivel1) {
    const id = l._modelo_id;
    if (id == null || id === "") continue;
    const k = String(id);
    if (ids.has(k)) continue;
    ids.add(k);
    base.push(l);
  }

  // 2. como cada sub-aba do Dashboard: itens da origem → colunas → linhas.
  const itens = dados.itens.filter((i) => ids.has(String(i.modelo_id)));
  const porOrigem = {} as Record<Origem, EtapaSlaColuna[]>;
  const porProduto = new Map<string, LinhaProdutoSla>();
  for (const origem of ORIGENS) {
    const daOrigem = itens.filter((i) => (i.origem ?? "interno") === origem);
    const paraColunas = itensParaColunas ? itensParaColunas.filter((i) => (i.origem ?? "interno") === origem) : daOrigem;
    const colunas = resolverColunasEtapasSla(dados.etapas, paraColunas, { slaServico: dados.slaServico, kanbanOrder: dados.kanbanOrder, origem });
    porOrigem[origem] = colunas;
    for (const l of calcularLinhasSla(daOrigem, colunas)) if (!porProduto.has(l.modeloId)) porProduto.set(l.modeloId, l);
  }

  // 3 e 4. colunas da aba e as chaves por etapa, só das partes cujo mestre está marcado.
  const colunas = unirColunas(porOrigem);
  const partes = PARTES.filter((p) => campos.includes(p.mestre));
  const colunasDinamicas: string[] = [];
  const rotulos: Record<string, string> = {};
  for (const col of colunas) {
    for (const p of partes) {
      const k = chaveSlaDinamica(col.etapa, p.parte);
      colunasDinamicas.push(k);
      rotulos[k] = `${col.label} — ${p.rotulo}`;
    }
  }
  const totais = TOTAIS.filter((t) => campos.includes(t.key));

  // 5. a linha de saída: cópia da do nível 1 + as células do produto. Todo campo marcado existe na linha (`null` quando não há valor).
  const linhas = base.map((l) => {
    const sla = porProduto.get(String(l._modelo_id));
    const saida: Linha = { ...l };
    for (const col of colunas) {
      const celula = sla?.etapas[col.etapa];
      for (const p of partes) saida[chaveSlaDinamica(col.etapa, p.parte)] = celula ? celula[p.celula] : null;
    }
    for (const t of totais) saida[t.key] = sla ? sla[t.campo] : null;
    return saida;
  });

  return { linhas, colunasDinamicas, rotulos };
}
