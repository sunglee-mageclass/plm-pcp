/**
 * A data PLANEJADA que acompanha a troca de Lançamento feita FORA do Mural (Task 21; decisão do dono, 23/dez: "a data deve mudar sozinha").
 * Vale para o Sheet do Planejamento e para o "Definir em massa". Funções PURAS (sem React) + a leitura das tabelas da coleção.
 *
 * É a MESMA regra que o Mural usa na aprovação da troca (`_mural_decidir_troca_core`, 980000):
 *  • lançamento com data na coleção → a data planejada vira essa data;
 *  • lançamento SEM data na coleção → a peça fica com a data que já tinha (e a tela avisa, como o Mural: `sem_data_no_destino`);
 *  • sem lançamento → sem data (a tela do Sheet e do Definir em massa não oferecem "sem lançamento": a regra fica aqui por fidelidade).
 * E a data do lançamento é a de `_mural_data_lancamento(coleção, subcoleção, lançamento)` (940000), espelhada em `dataDoLancamentoPorId`:
 *  • coleção Poder de Venda: sem subcoleção não há data; com ela vale a data do PRÓPRIO lançamento (`datas_semanas`) e, ilegível ou ausente,
 *    a data da subcoleção (`data_lancamento`);
 *  • coleção Orçamento: a data da linha do lançamento na subcoleção ou, sem ela, a da linha sem subcoleção (NUNCA a data da subcoleção);
 *  • coleção só em texto (sem cadastro) ou de outro tipo: sem data.
 * A paridade com o SQL é guardada por `tests/integration/data-do-lancamento-paridade.test.ts` (mesmas fixtures, helper × função do banco).
 * A LEGENDA do bloco do Mural (`src/lib/mural/organizar.ts`, `dataDoLancamento`) usa ESTA mesma conta (rodada 2 da revisão final): ela recebe a estrutura já lida do
 * quadro (`MuralColecao`/`MuralSubcolecao`) e `colecaoDoMural` a põe no formato da regra. Antes a legenda divergia do SQL no Orçamento com subcoleção (caía na data da
 * subcoleção, que o SQL nunca usa, em vez da linha sem subcoleção) e no Poder de Venda sem subcoleção (mostrava a data solta da coleção, que o SQL não olha).
 *
 * Só a tela decide: o Sheet manda o rascunho inteiro no Salvar e o Definir em massa grava direto em `modelos`; nenhum gatilho no banco (ele também
 * dispararia no Importar, no OTB, no Duplicar e no Mural, e não distingue a data digitada à mão depois da troca).
 */
import { numeroEmTexto } from "@/lib/lancamentos-opcoes";
import type { MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

export type SubcolecaoParaData = { id: string; nome: string; datas_semanas: unknown; data_lancamento: string | null };
export type SemanaParaData = { id: string; subcolecao_id: string | null; semana: string | number | null; data: string | null };
/** O que a regra precisa de UMA coleção cadastrada: o tipo, as subcoleções (com as datas) e as linhas de `colecao_semanas`. */
export type ColecaoParaData = { id: string; tipo: string | null; subcolecoes: readonly SubcolecaoParaData[]; semanas: readonly SemanaParaData[] };

/** Data de calendário `AAAA-MM-DD` válida (dia que existe) ou null. Só o formato que a tela grava; o `::date` do banco aceita outros, que aqui contam como ilegíveis. */
function dataIso(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia ? s : null;
}

/** `datas_semanas ->> semana` (jsonb de texto): o valor da chave, aparado; ausente ou vazio → null. */
function dataDoProprioLancamento(datas: unknown, semana: string): string | null {
  if (!datas || typeof datas !== "object" || Array.isArray(datas)) return null;
  const v = (datas as Record<string, unknown>)[semana];
  if (v === null || v === undefined) return null;
  const t = String(v).trim();
  return t === "" ? null : t;
}

/**
 * A coleção do Mural (já lida e resolvida por `montarEntradaMural`) no formato da regra, para a LEGENDA do quadro usar a MESMA conta da aprovação:
 *  • Poder de Venda: `MuralSubcolecao.datas` = `datas_semanas` e `dataPadrao` = `data_lancamento` da subcoleção;
 *  • Orçamento: `MuralSubcolecao.datas` = só as linhas de `colecao_semanas` DA subcoleção e `MuralColecao.datasSoltas` = as linhas SEM subcoleção (cada par
 *    coleção × subcoleção × lançamento tem uma linha só: índice único). Coleção sem tipo conhecido (só em texto) não tem data.
 */
export function colecaoDoMural(
  col: Pick<MuralColecao, "id" | "tipo" | "datasSoltas"> | null | undefined,
  subs: readonly Pick<MuralSubcolecao, "id" | "nome" | "datas" | "dataPadrao">[],
): ColecaoParaData | null {
  if (!col) return null;
  const orcamento = col.tipo === "orcamento";
  const semanas: SemanaParaData[] = [];
  if (orcamento) {
    for (const [semana, data] of Object.entries(col.datasSoltas ?? {})) semanas.push({ id: `solta:${semana}`, subcolecao_id: null, semana, data });
    for (const s of subs) for (const [semana, data] of Object.entries(s.datas ?? {})) semanas.push({ id: `sub:${s.id}:${semana}`, subcolecao_id: s.id, semana, data });
  }
  return {
    id: col.id ?? "", tipo: col.tipo,
    subcolecoes: subs.map((s) => ({ id: s.id, nome: s.nome, datas_semanas: orcamento ? {} : s.datas, data_lancamento: s.dataPadrao })),
    semanas,
  };
}

/** O id da subcoleção pelo NOME dentro da coleção (o card guarda o nome; o nome é único por coleção). Nome vazio ou que não existe → null. */
export function subcolecaoIdPorNome(colecao: ColecaoParaData | null | undefined, nome: string | null | undefined): string | null {
  const n = (nome ?? "").trim();
  if (!n || !colecao) return null;
  return (colecao.subcolecoes.find((s) => s.nome === n) ?? colecao.subcolecoes.find((s) => s.nome.trim() === n))?.id ?? null;
}

/**
 * Espelho de `_mural_data_lancamento(_colecao_id, _subcolecao_id, _semana)`. `colecao` ausente (coleção só em texto) ou lançamento vazio → null.
 * Devolve `AAAA-MM-DD` ou null (sem data).
 */
export function dataDoLancamentoPorId(
  colecao: ColecaoParaData | null | undefined,
  subcolecaoId: string | null | undefined,
  semana: string | number | null | undefined,
): string | null {
  const sem = numeroEmTexto(semana);
  if (!sem || !colecao) return null;
  if (colecao.tipo === "poder_venda") {
    if (!subcolecaoId) return null;
    const sub = colecao.subcolecoes.find((s) => s.id === subcolecaoId);
    if (!sub) return null;
    // a data do próprio lançamento (datas_semanas) vale mais que a data da subcoleção; ilegível cai na da subcoleção
    return dataIso(dataDoProprioLancamento(sub.datas_semanas, sem)) ?? dataIso(sub.data_lancamento);
  }
  if (colecao.tipo === "orcamento") {
    // a linha da própria subcoleção ganha da linha sem subcoleção
    const linhas = colecao.semanas
      .filter((w) => String(w.semana ?? "") === sem && w.data !== null && w.data !== undefined && w.data !== ""
        && (w.subcolecao_id === null || (!!subcolecaoId && w.subcolecao_id === subcolecaoId)))
      .sort((a, b) => Number(a.subcolecao_id === null) - Number(b.subcolecao_id === null) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return linhas.length > 0 ? dataIso(linhas[0].data) : null;
  }
  return null;
}

/** A data do lançamento `semana` na subcoleção de NOME `subcolecaoNome` (o que o card guarda) da coleção. Vazio ou sem cadastro → null. */
export function dataDoLancamento(
  colecao: ColecaoParaData | null | undefined,
  subcolecaoNome: string | null | undefined,
  semana: string | number | null | undefined,
): string | null {
  return dataDoLancamentoPorId(colecao, subcolecaoIdPorNome(colecao, subcolecaoNome), semana);
}

export const AVISO_SEM_DATA_NO_DESTINO = "sem_data_no_destino";
export type DataNaTroca = { data: string | null; aviso: typeof AVISO_SEM_DATA_NO_DESTINO | null };

/**
 * A data planejada que fica depois de trocar o lançamento (a regra do Mural, linha a linha): sem lançamento → sem data; com a data do lançamento
 * novo → ela; lançamento novo sem data → a que a peça já tinha, com o aviso `sem_data_no_destino`.
 */
export function dataNaTroca(o: { semanaNova: string | number | null | undefined; dataDoNovo: string | null; dataAtual: string | null | undefined }): DataNaTroca {
  if (!numeroEmTexto(o.semanaNova)) return { data: null, aviso: null };
  if (o.dataDoNovo) return { data: o.dataDoNovo, aviso: null };
  return { data: o.dataAtual ? o.dataAtual : null, aviso: AVISO_SEM_DATA_NO_DESTINO };
}

// ───────────────────────────── leitura das tabelas ─────────────────────────────
type Resp = PromiseLike<{ data: unknown[] | null; error: unknown }>;
/** O pedaço do cliente do Supabase que a leitura usa (o app passa `supabase as unknown as ClienteDatas`; o teste, um falso). */
export type ClienteDatas = { from: (tabela: string) => { select: (colunas: string) => { in: (coluna: string, valores: readonly string[]) => Resp } } };

const LIMITE_LEITURA = 1000; // o PostgREST corta em 1000 linhas sem avisar: chegar nele = recusar, nunca decidir com a lista cortada
async function ler<T>(p: Resp, o: string): Promise<T[]> {
  const { data, error } = await p;
  if (error) throw error;
  const linhas = (data ?? []) as T[];
  if (linhas.length >= LIMITE_LEITURA) throw new Error(`data_lancamento: a leitura de ${o} chegou ao limite de ${LIMITE_LEITURA} linhas`);
  return linhas;
}

/** Quantas coleções por rodada de consultas: cada rodada fica longe do teto de 1000 linhas do PostgREST (uma coleção tem poucas dezenas de linhas) e a URL curta. */
const COLECOES_POR_RODADA = 10;

/**
 * Lê o tipo, as subcoleções e as linhas de lançamento das coleções (3 consultas por rodada de até 10 coleções). Qualquer erro é LANÇADO: nunca vira
 * "coleção sem data". Uma seleção com muitas coleções é lida em rodadas em vez de recusada; só uma rodada que ainda chega ao teto recusa.
 */
export async function carregarColecoesParaData(cliente: ClienteDatas, colecaoIds: readonly string[]): Promise<Map<string, ColecaoParaData>> {
  const ids = [...new Set(colecaoIds.filter((i) => typeof i === "string" && i !== ""))];
  const mapa = new Map<string, ColecaoParaData>();
  for (let i = 0; i < ids.length; i += COLECOES_POR_RODADA) {
    const rodada = ids.slice(i, i + COLECOES_POR_RODADA);
    const [colecoes, subs, semanas] = await Promise.all([
      ler<{ id: string; tipo: string | null }>(cliente.from("colecoes").select("id, tipo").in("id", rodada), "colecoes"),
      ler<SubcolecaoParaData & { colecao_id: string }>(
        cliente.from("colecao_subcolecoes").select("id, colecao_id, nome, datas_semanas, data_lancamento").in("colecao_id", rodada), "colecao_subcolecoes"),
      ler<SemanaParaData & { colecao_id: string }>(
        cliente.from("colecao_semanas").select("id, colecao_id, subcolecao_id, semana, data").in("colecao_id", rodada), "colecao_semanas"),
    ]);
    for (const c of colecoes) {
      mapa.set(c.id, {
        id: c.id, tipo: c.tipo ?? null,
        subcolecoes: subs.filter((s) => s.colecao_id === c.id),
        semanas: semanas.filter((w) => w.colecao_id === c.id),
      });
    }
  }
  return mapa;
}

// ───────────────────────────── Definir em massa ─────────────────────────────
export type CardParaTroca = { id: string; colecao_id: string | null; subcolecao: string | null; semana: string | null; data_lancamento: string | null };
/**
 * O que o diálogo troca do destino: o lançamento, a coleção e/ou a subcoleção (a efetiva de cada card é a do patch ou a dele; `undefined` = o diálogo não troca).
 * Pelo menos um dos três vem preenchido (como no Sheet, qualquer um dos 3 Selects refaz a data).
 */
export type TrocaEmMassa = { semana?: string; colecao_id?: string; subcolecao?: string };
/** Um UPDATE: `ids` recebem o patch do diálogo; `data_lancamento` só vai junto quando a chave existe (`"data_lancamento" in grupo`). */
export type GrupoDeGravacao = { ids: string[]; data_lancamento?: string | null };
export type PlanoEmMassa = {
  grupos: GrupoDeGravacao[];
  /** Quantos cards terão a data planejada trocada pela data do lançamento novo. */
  acompanharam: number;
  /** Quantos mudaram de lançamento mas o lançamento novo não tem data cadastrada (ficam com a que tinham). */
  semDataNoDestino: number;
};

/**
 * O plano de gravação do "Definir em massa" quando o diálogo troca a Coleção, a Subcoleção e/ou o Lançamento e a pessoa NÃO marcou "Aplicar data de lançamento
 * (planejada)": a data é POR PEÇA e segue o destino INTEIRO dela (a mesma regra do Sheet: qualquer uma das 3 trocas refaz a data), pela coleção, subcoleção e
 * lançamento FINAIS de cada card (o do diálogo, se trocou; senão o do card). Card que JÁ está no destino final (a mesma coleção, a mesma subcoleção e o mesmo
 * lançamento: o "destino igual" do pedido de troca do Mural) não trocou: a data dele não é tocada. Card sem lançamento no destino final (o card não tinha e o
 * diálogo não escolheu um) não tem data a seguir: a data dele não é tocada e não há aviso. Card sem coleção cadastrada (OTB desligado, coleção só em texto)
 * também não. Um grupo (UPDATE) por data; o caso comum é 1 grupo só.
 */
export function planejarDatasEmMassa(o: {
  ids: readonly string[];
  cards: readonly CardParaTroca[];
  troca: TrocaEmMassa;
  colecaoPorId: ReadonlyMap<string, ColecaoParaData>;
}): PlanoEmMassa {
  const porId = new Map(o.cards.map((c) => [c.id, c] as const));
  const semMexerNaData: string[] = [];
  const porData = new Map<string | null, string[]>();
  let semDataNoDestino = 0;
  let acompanharam = 0;
  for (const id of o.ids) {
    const c = porId.get(id);
    if (!c) { semMexerNaData.push(id); continue; }   // sem leitura (o card sumiu)
    const nome = (v: string | null | undefined): string => (v ?? "").trim();
    // o lançamento FINAL: o que o diálogo escolheu ou, se não troca o lançamento, o que o card já tem
    const semFinal = o.troca.semana !== undefined ? numeroEmTexto(o.troca.semana) : numeroEmTexto(c.semana);
    if (!semFinal) { semMexerNaData.push(id); continue; }   // sem lançamento no destino: não há data a seguir (a que está no card, inclusive a digitada à mão, fica)
    const mesmoLugar = numeroEmTexto(c.semana) === semFinal
      && (o.troca.colecao_id === undefined || o.troca.colecao_id === c.colecao_id)
      && (o.troca.subcolecao === undefined || nome(o.troca.subcolecao) === nome(c.subcolecao));
    if (mesmoLugar) { semMexerNaData.push(id); continue; }   // já está nesse destino: nada trocou
    const colecaoId = o.troca.colecao_id ?? c.colecao_id ?? null;
    const colecao = colecaoId ? o.colecaoPorId.get(colecaoId) ?? null : null;
    if (!colecao) { semMexerNaData.push(id); continue; }
    const subNome = o.troca.subcolecao !== undefined ? o.troca.subcolecao : c.subcolecao;
    const r = dataNaTroca({ semanaNova: semFinal, dataDoNovo: dataDoLancamento(colecao, subNome, semFinal), dataAtual: c.data_lancamento });
    if (r.aviso) semDataNoDestino++;
    if (r.data === (c.data_lancamento ? c.data_lancamento : null)) { semMexerNaData.push(id); continue; }  // a data já é essa
    acompanharam++;
    const lista = porData.get(r.data) ?? [];
    lista.push(id);
    porData.set(r.data, lista);
  }
  const grupos: GrupoDeGravacao[] = [];
  if (semMexerNaData.length > 0) grupos.push({ ids: semMexerNaData });
  for (const [data, ids] of [...porData.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))) grupos.push({ ids, data_lancamento: data });
  return { grupos, acompanharam, semDataNoDestino };
}

/** Parte dos grupos já foi gravada e um seguinte falhou: o `UPDATE` de cada grupo é uma gravação própria (não há "tudo ou nada" entre datas diferentes). */
export class GravacaoParcialError extends Error {
  constructor(readonly gravados: number, readonly total: number, readonly causa: unknown) {
    super(`gravacao_parcial: ${gravados} de ${total}`);
    this.name = "GravacaoParcialError";
  }
}

/**
 * Grava o plano, um UPDATE por grupo. O 1º grupo que falha sem nada gravado lança o erro CRU (nada mudou); falha depois de gravar algo lança
 * `GravacaoParcialError` (quantos já foram). Devolve quantos cards foram gravados.
 */
export async function gravarPlano(o: {
  plano: PlanoEmMassa;
  patch: Record<string, unknown>;
  atualizar: (patch: Record<string, unknown>, ids: string[]) => PromiseLike<{ error: unknown }>;
}): Promise<number> {
  const total = o.plano.grupos.reduce((n, g) => n + g.ids.length, 0);
  let gravados = 0;
  for (const g of o.plano.grupos) {
    const patch = "data_lancamento" in g ? { ...o.patch, data_lancamento: g.data_lancamento ?? null } : o.patch;
    const { error } = await o.atualizar(patch, g.ids);
    if (error) throw gravados === 0 ? error : new GravacaoParcialError(gravados, total, error);
    gravados += g.ids.length;
  }
  return gravados;
}

/** Lê os cards do lote (em pedaços: a lista de ids vai na URL). Erro é LANÇADO. */
export async function lerCardsParaTroca(cliente: ClienteDatas, ids: readonly string[]): Promise<CardParaTroca[]> {
  const out: CardParaTroca[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    out.push(...await ler<CardParaTroca>(
      cliente.from("modelos").select("id, colecao_id, subcolecao, semana, data_lancamento").in("id", ids.slice(i, i + 100)), "modelos"));
  }
  return out;
}
