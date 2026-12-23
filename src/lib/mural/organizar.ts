/**
 * Mural em Estilo & Engenharia — função PURA (sem React, sem Supabase) que transforma cards + estrutura da coleção em
 * faixas › painéis › blocos › grupos (novidades/repetições) › filas. Desenho: `docs/superpowers/specs/2026-12-21-mural-estilo-engenharia-design.md` § 5.2.
 *
 * Regras de decisão que o desenho deixou em aberto (fixadas aqui e nos testes):
 *  - Card → subcoleção: pelo NOME (`modelos.subcolecao` × `colecao_subcolecoes.nome`, com `trim`, texto exato: renomear a subcoleção regrava o texto em todos os
 *    cards — D12 do plano), só dentro da MESMA coleção. Vaga → pela ID.
 *  - Painéis da faixa: cadastradas (por `ordem`) › não cadastradas (nome do card, alfabético) › "Sem subcoleção" (só se tiver peça, vaga,
 *    lançamento solto: D20, ou foto de referência subida sem subcoleção: `colecoesComFotoSolta`, D25).
 *  - Blocos: normais (o número em ordem natural) › `fora_da_lista` › `sem_lancamento`. "Fora da lista" só existe onde HÁ uma lista de lançamentos:
 *    · subcoleção CADASTRADA: a lista é `semanas[]` e ela MANDA, mesmo vazia (`semanas: []` ⇒ todo lançamento com peça/vaga sai como `fora_da_lista`;
 *      é dado inconsistente de verdade: a subcoleção não tem lançamento nenhum e a peça aponta para um);
 *    · painel Sem subcoleção: a lista é `semanasSoltas`, mas só se NÃO vazia (vazia = não há lista, igual ao painel não cadastrado).
 *    Painel não cadastrado, ou Sem subcoleção sem lista, não tem de onde "sair": todo lançamento que aparece é `normal` (senão a loja só em texto
 *    ficaria toda marcada com aviso).
 *  - Filas de um grupo: uma por tecido (alfabética pelo nome) › Acabado › Importado › Sem tecido. A ORIGEM manda: comprado nunca vai para fila de
 *    tecido, mesmo que o dado traga Tecido 1.
 *  - Nada some: coleção de card/vaga que não veio em `colecoes` ganha faixa própria (texto → o rótulo; id desconhecido → "Coleção sem nome"), sem
 *    cadastro e sem data (vai para o fim, na ordem cronológica das faixas abaixo). Quem monta a entrada (filtro de coleção) é quem decide o que entra.
 *  - Não altera a entrada (ela pode ser dado de cache do TanStack Query): toda ordenação é feita em cópia.
 *  - Faixas em ORDEM CRONOLÓGICA (todas: as da entrada e as derivadas). Chave de cada faixa = texto "AAAA-MM": (a) a MENOR data de lançamento entre
 *    os blocos de todos os painéis (as mesmas datas que alimentam `mesDoPainel`); (b) sem nenhuma data, o ano e mês do CADASTRO da coleção
 *    (`anoMesCadastro`; só ano, sem mês = "AAAA-00"); (c) sem nada, vai para o fim. Chave crescente; empate e as do fim: nome (`cmp`), depois chave.
 *
 * Datas = texto `AAAA-MM-DD`; nunca `new Date()` (fuso). Ordenação: `Intl.Collator("pt-BR", { numeric: true })` (o mesmo de `localeCompare("pt-BR", { numeric: true })`,
 * criado uma vez só).
 */
import { colecaoDoMural, dataDoLancamentoPorId } from "@/lib/data-do-lancamento";
import { nomeLancamento, numeroEmTexto } from "@/lib/lancamentos-opcoes";
import type {
  BlocoMural, EntradaMural, FaixaMural, FilaMural, GrupoMural, MuralCard, MuralColecao, MuralSubcolecao, MuralVaga, PainelMural,
} from "./tipos";

const collator = new Intl.Collator("pt-BR", { numeric: true });
const cmp = (a: string, b: string): number => collator.compare(a, b);

const MESES = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"] as const;
const ANO_MES = /^(\d{4})-(\d{2})(?:-|$|T)/;

const NOME_SEM_SUBCOLECAO = "Sem subcoleção";
export const NOME_SEM_LANCAMENTO = "Sem lançamento";
const NOME_SEM_TECIDO = "Sem tecido";
const NOME_TECIDO_SEM_NOME = "Tecido sem nome";
const NOME_COLECAO_SEM_NOME = "Coleção sem nome";

/** Texto aparado; vazio/nulo → null. */
const txt = (v: string | null | undefined): string | null => {
  const t = typeof v === "string" ? v.trim() : "";
  return t || null;
};
/** Leitura de `Record` só por chave própria (semana é texto livre: nunca `constructor`/`toString`). */
const proprio = <T>(r: Record<string, T> | null | undefined, k: string): T | undefined =>
  r && Object.prototype.hasOwnProperty.call(r, k) ? r[k] : undefined;

// ───────────────────────────── funções públicas pequenas ─────────────────────────────

/** "AAAA-MM" de uma data `AAAA-MM-DD…` (mês de 01 a 12); data vazia, torta ou de mês inválido → null. Texto puro, nunca `Date`. */
function anoMesDaData(d: string | null | undefined): string | null {
  const m = ANO_MES.exec((d ?? "").trim());
  const mes = m ? Number(m[2]) : 0;
  return m && mes >= 1 && mes <= 12 ? `${m[1]}-${m[2]}` : null;
}

/**
 * O mês do painel a partir das datas dos lançamentos, SEMPRE com o ano. Ordem pela DATA (ano-mês), não pelo número do mês.
 *  - todos os meses no MESMO ano → o ano UMA vez, no fim: "FEVEREIRO 2027", "FEVEREIRO & MARÇO 2027", "JANEIRO, FEVEREIRO & MARÇO 2027";
 *  - anos DIFERENTES → cada mês com o seu ano: "DEZEMBRO 2026 & JANEIRO 2027", "NOVEMBRO 2026, DEZEMBRO 2026 & JANEIRO 2027" (o mesmo mês em dois
 *    anos aparece duas vezes: "DEZEMBRO 2026 & DEZEMBRO 2027").
 * Sem data válida → null.
 */
export function mesDoPainel(datasIso: (string | null)[]): string | null {
  const anoMes = [...new Set(datasIso.map(anoMesDaData).filter((k): k is string => k !== null))].sort();
  if (anoMes.length === 0) return null;
  const nomeDe = (k: string): string => MESES[Number(k.slice(5)) - 1];
  const mesmoAno = new Set(anoMes.map((k) => k.slice(0, 4))).size === 1;
  const nomes = anoMes.map((k) => (mesmoAno ? nomeDe(k) : `${nomeDe(k)} ${k.slice(0, 4)}`));
  const texto = nomes.length === 1 ? nomes[0] : `${nomes.slice(0, -1).join(", ")} & ${nomes[nomes.length - 1]}`;
  return mesmoAno ? `${texto} ${anoMes[0].slice(0, 4)}` : texto;
}

/**
 * A data do lançamento `semana` que a LEGENDA do bloco mostra: a MESMA conta da aprovação da troca (`_mural_data_lancamento`, via `@/lib/data-do-lancamento`), senão o
 * cabeçalho do bloco diria uma data e o card aprovado ficaria com outra. A regra depende do TIPO da coleção, por isso ela é obrigatória:
 *  • Poder de Venda: sem subcoleção não há data; com ela vale a data DO lançamento (`datas[semana]`) e, ausente ou ilegível, a data padrão da subcoleção;
 *  • Orçamento: a linha do lançamento na subcoleção ou, sem ela, a linha SEM subcoleção (`datasSoltas`) — nunca a data padrão da subcoleção;
 *  • coleção sem tipo conhecido (só em texto), sem lançamento ou sem data → null.
 */
export function dataDoLancamento(sub: MuralSubcolecao | null, semana: string | null, colecao: MuralColecao | null | undefined): string | null {
  return dataDoLancamentoPorId(colecaoDoMural(colecao, sub ? [sub] : []), sub?.id ?? null, semana);
}

/** Chave estável do painel: "sub:<uuid>" | "faixa:<colecaoChave>" (Sem subcoleção) | "solta:<colecaoChave>:<nome>" (subcoleção só em texto). */
export function chavePainel(colecaoChave: string, subcolecaoId: string | null, nomeSolto?: string | null): string {
  if (subcolecaoId) return `sub:${subcolecaoId}`;
  const nome = txt(nomeSolto);
  return nome ? `solta:${colecaoChave}:${nome}` : `faixa:${colecaoChave}`;
}

/** Chave estável do bloco "Sem lançamento" de um painel (a do bloco que `organizarMural` monta). A troca de lançamento (`destinosDeTroca`) e o quadro usam a MESMA: soltar a peça no painel, fora dos blocos, é soltá-la aí. */
export function chaveSemLancamento(painelChave: string): string {
  return `${painelChave}:sem-lancamento`;
}

// ───────────────────────────── montagem ─────────────────────────────

type Itens = { cards: MuralCard[]; vagas: MuralVaga[] };
const vazio = (): Itens => ({ cards: [], vagas: [] });

/** Um painel ainda sem blocos: quem pertence a ele, a lista de lançamentos (se houver) e de onde vêm as datas. */
type PainelAcc = {
  chave: string; subcolecaoId: string | null; nome: string; tipo: PainelMural["tipo"];
  lista: readonly string[] | null; dataDe: (semana: string) => string | null; itens: Itens;
};

const ehRepeticao = (c: MuralCard): boolean => Number.isFinite(c.versao) && c.versao >= 2;

/** REF crescente (ordem natural), sem REF por último; empate → nome → id. */
function porRefEntaoNome(a: MuralCard, b: MuralCard): number {
  const ra = txt(a.ref), rb = txt(b.ref);
  if (ra && !rb) return -1;
  if (!ra && rb) return 1;
  if (ra && rb) {
    const r = cmp(ra, rb);
    if (r !== 0) return r;
  }
  return cmp(a.nome, b.nome) || cmp(a.id, b.id);
}

const ORDEM_TIPO_FILA: Record<FilaMural["tipo"], number> = { tecido: 0, acabado: 1, importado: 2, sem_tecido: 3 };

export function organizarMural(e: EntradaMural): FaixaMural[] {
  const cards = e.mostrarReprovados ? e.cards : e.cards.filter((c) => !c.reprovado);
  // coleções com foto de referência SUBIDA e sem subcoleção (Task 12B, D25): o painel "Sem subcoleção" delas existe mesmo vazio de peças
  const comFotoSolta = new Set(e.colecoesComFotoSolta ?? []);

  // ── faixas: as da entrada + as que só existem nos cards/vagas (derivadas, sem cadastro); a ordem final (cronológica) é aplicada no fim da função
  const colecoes = new Map<string, MuralColecao>();
  for (const c of e.colecoes) if (!colecoes.has(c.chave)) colecoes.set(c.chave, c);
  const chavePorId = new Map<string, string>();
  for (const c of colecoes.values()) if (c.id) chavePorId.set(c.id, c.chave);

  const derivadas = new Map<string, MuralColecao>();
  const garantirFaixa = (chave: string): void => {
    if (colecoes.has(chave) || derivadas.has(chave)) return;
    const txtColecao = chave.startsWith("txt:");
    derivadas.set(chave, {
      chave, id: chave.startsWith("id:") ? chave.slice(3) : null,
      nome: txtColecao ? txt(chave.slice(4)) ?? NOME_COLECAO_SEM_NOME : NOME_COLECAO_SEM_NOME,
      tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null,
    });
  };

  const cardsPorFaixa = new Map<string, MuralCard[]>();
  for (const c of cards) {
    garantirFaixa(c.colecaoChave);
    const l = cardsPorFaixa.get(c.colecaoChave);
    if (l) l.push(c); else cardsPorFaixa.set(c.colecaoChave, [c]);
  }
  const vagasPorFaixa = new Map<string, MuralVaga[]>();
  for (const v of e.vagas) {
    const chave = chavePorId.get(v.colecaoId) ?? `id:${v.colecaoId}`;
    garantirFaixa(chave);
    const l = vagasPorFaixa.get(chave);
    if (l) l.push(v); else vagasPorFaixa.set(chave, [v]);
  }

  const subsPorColecao = new Map<string, MuralSubcolecao[]>();
  for (const s of e.subcolecoes) {
    const l = subsPorColecao.get(s.colecaoId);
    if (l) l.push(s); else subsPorColecao.set(s.colecaoId, [s]);
  }

  // ── nomes
  const nomeDoTecido = (artigoId: string): string => txt(proprio(e.artigos, artigoId)) ?? NOME_TECIDO_SEM_NOME;

  // ── filas de um grupo (novidades ou repetições) de um bloco
  function montarFilas(prefixo: string, cardsDoGrupo: MuralCard[], vagasDoGrupo: MuralVaga[]): FilaMural[] {
    const mapa = new Map<string, FilaMural>();
    const fila = (tipo: FilaMural["tipo"], artigoId: string | null): FilaMural => {
      const k = tipo === "tecido" ? `tecido:${artigoId}` : tipo;
      let f = mapa.get(k);
      if (!f) {
        const nome = tipo === "tecido" ? nomeDoTecido(artigoId!)
          : tipo === "acabado" ? "Acabado" : tipo === "importado" ? "Importado" : NOME_SEM_TECIDO;
        f = { chave: `${prefixo}:${k}`, tipo, artigoId: tipo === "tecido" ? artigoId : null, nome, cards: [], vagas: [] };
        mapa.set(k, f);
      }
      return f;
    };
    for (const c of cardsDoGrupo) {
      if (c.origem === "revenda") fila("acabado", null).cards.push(c);
      else if (c.origem === "importado") fila("importado", null).cards.push(c);
      else {
        const artigo = txt(c.artigoTecido1);
        (artigo ? fila("tecido", artigo) : fila("sem_tecido", null)).cards.push(c);
      }
    }
    for (const v of vagasDoGrupo) {
      const artigo = txt(v.artigoId);
      (artigo ? fila("tecido", artigo) : fila("sem_tecido", null)).vagas.push(v);
    }
    const filas = [...mapa.values()];
    for (const f of filas) f.cards.sort(porRefEntaoNome);
    return filas.sort((a, b) => ORDEM_TIPO_FILA[a.tipo] - ORDEM_TIPO_FILA[b.tipo] || cmp(a.nome, b.nome) || cmp(a.chave, b.chave));
  }

  function montarBloco(
    acc: PainelAcc, semana: string | null, tipo: BlocoMural["tipo"], itens: Itens,
  ): BlocoMural {
    const chave = semana ? `${acc.chave}:lanc:${semana}` : chaveSemLancamento(acc.chave);
    const grupo = (rep: boolean): GrupoMural => ({
      filas: montarFilas(
        `${chave}:${rep ? "repeticoes" : "novidades"}`,
        itens.cards.filter((c) => ehRepeticao(c) === rep),
        itens.vagas.filter((v) => (v.grupo === "repeticao") === rep),
      ),
    });
    return {
      chave, semana, tipo,
      titulo: semana ? `Lançamento ${nomeLancamento(e.lancamentos, semana)}` : NOME_SEM_LANCAMENTO,
      data: semana ? acc.dataDe(semana) : null,
      novidades: grupo(false), repeticoes: grupo(true),
    };
  }

  function montarPainel(acc: PainelAcc): PainelMural {
    const lista = acc.lista ? [...new Set(acc.lista.map(numeroEmTexto).filter(Boolean))].sort(cmp) : null;
    const naLista = new Set(lista ?? []);

    // peças e vagas por lançamento ("" = sem lançamento)
    const porSemana = new Map<string, Itens>();
    const itensDe = (semana: string): Itens => {
      let i = porSemana.get(semana);
      if (!i) { i = vazio(); porSemana.set(semana, i); }
      return i;
    };
    for (const c of acc.itens.cards) itensDe(numeroEmTexto(c.semana)).cards.push(c);
    for (const v of acc.itens.vagas) itensDe(numeroEmTexto(v.semana)).vagas.push(v);
    const usadas = [...porSemana.keys()].filter(Boolean).sort(cmp);

    const normais = lista ?? usadas;
    const fora = lista ? usadas.filter((s) => !naLista.has(s)) : [];
    const blocos: BlocoMural[] = [
      ...normais.map((s) => montarBloco(acc, s, "normal", porSemana.get(s) ?? vazio())),
      ...fora.map((s) => montarBloco(acc, s, "fora_da_lista", porSemana.get(s) ?? vazio())),
    ];
    const semLancamento = porSemana.get("");
    if (semLancamento) blocos.push(montarBloco(acc, null, "sem_lancamento", semLancamento));

    return {
      chave: acc.chave, subcolecaoId: acc.subcolecaoId, nome: acc.nome, tipo: acc.tipo,
      mes: mesDoPainel(blocos.map((b) => b.data)), blocos,
    };
  }

  function montarFaixa(col: MuralColecao): FaixaMural {
    const subs = col.id ? [...(subsPorColecao.get(col.id) ?? [])].sort((a, b) => a.ordem - b.ordem || cmp(a.nome, b.nome) || cmp(a.id, b.id)) : [];

    const regraDaColecao = colecaoDoMural(col, subs); // a conta da data é a da aprovação (`@/lib/data-do-lancamento`), uma por faixa
    const cadastradas: PainelAcc[] = subs.map((s) => ({
      chave: chavePainel(col.chave, s.id), subcolecaoId: s.id, nome: s.nome, tipo: "cadastrada", lista: s.semanas,
      dataDe: (semana) => dataDoLancamentoPorId(regraDaColecao, s.id, semana), itens: vazio(),
    }));
    const porId = new Map(cadastradas.map((p) => [p.subcolecaoId!, p]));
    const porNome = new Map<string, PainelAcc>();
    cadastradas.forEach((p) => { const n = txt(p.nome); if (n && !porNome.has(n)) porNome.set(n, p); });

    const naoCadastradas = new Map<string, PainelAcc>();
    const semSubcolecao: PainelAcc = {
      chave: chavePainel(col.chave, null), subcolecaoId: null, nome: NOME_SEM_SUBCOLECAO, tipo: "sem_subcolecao",
      lista: col.semanasSoltas.length > 0 ? col.semanasSoltas : null,
      dataDe: (semana) => dataDoLancamentoPorId(regraDaColecao, null, semana), itens: vazio(),
    };

    for (const c of cardsPorFaixa.get(col.chave) ?? []) {
      const nome = txt(c.subcolecao);
      if (!nome) { semSubcolecao.itens.cards.push(c); continue; }
      const cadastrada = porNome.get(nome);
      if (cadastrada) { cadastrada.itens.cards.push(c); continue; }
      let solta = naoCadastradas.get(nome);
      if (!solta) {
        solta = {
          chave: chavePainel(col.chave, null, nome), subcolecaoId: null, nome, tipo: "nao_cadastrada",
          // subcoleção só em texto (sem cadastro): o mesmo que a regra dá a um destino sem id de subcoleção (Orçamento: a linha sem subcoleção; Poder de Venda: sem data)
          lista: null, dataDe: (semana) => dataDoLancamentoPorId(regraDaColecao, null, semana), itens: vazio(),
        };
        naoCadastradas.set(nome, solta);
      }
      solta.itens.cards.push(c);
    }
    for (const v of vagasPorFaixa.get(col.chave) ?? []) {
      const alvo = (v.subcolecaoId ? porId.get(v.subcolecaoId) : undefined) ?? semSubcolecao;   // subcoleção apagada → Sem subcoleção
      alvo.itens.vagas.push(v);
    }

    const accs: PainelAcc[] = [
      ...cadastradas,
      ...[...naoCadastradas.values()].sort((a, b) => cmp(a.nome, b.nome) || cmp(a.chave, b.chave)),
    ];
    if (semSubcolecao.itens.cards.length > 0 || semSubcolecao.itens.vagas.length > 0 || col.semanasSoltas.length > 0 || (col.id !== null && comFotoSolta.has(col.id))) accs.push(semSubcolecao);

    return { chave: col.chave, colecaoId: col.id, nome: col.nome, paineis: accs.map(montarPainel) };
  }

  /** A chave cronológica da faixa: a menor data de lançamento dos blocos; sem data, o ano-mês do cadastro; sem nada, null (fim). */
  function chaveCronologica(col: MuralColecao, faixa: FaixaMural): string | null {
    const datas = faixa.paineis.flatMap((p) => p.blocos.map((b) => anoMesDaData(b.data))).filter((k): k is string => k !== null);
    if (datas.length > 0) return datas.reduce((menor, k) => (k < menor ? k : menor));
    return txt(col.anoMesCadastro);
  }

  const montadas = [...colecoes.values(), ...derivadas.values()].map((col) => {
    const faixa = montarFaixa(col);
    return { faixa, chave: chaveCronologica(col, faixa) };
  });
  montadas.sort((a, b) => {
    if (a.chave !== b.chave) {
      if (a.chave === null) return 1;
      if (b.chave === null) return -1;
      return a.chave < b.chave ? -1 : 1;
    }
    return cmp(a.faixa.nome, b.faixa.nome) || cmp(a.faixa.chave, b.faixa.chave);
  });
  return montadas.map((m) => m.faixa);
}
