/**
 * Merge colaborativo POR LINHA da equipe do card (Cronograma & Pilotos dinâmico, Task 6). PURO: sem React/supabase.
 *
 * Mesmo desenho das outras telas de lista (OC Tecido/Aviamento/Insumo, PCP Serviços): `mergeLinhas({ removidasIds })` (3-vias por id) +
 * conflito de LINHA `linha:<id>` + "manter meu / usar o novo". A diferença da equipe: o servidor RECRIA as linhas (`modelo_colaboradores`:
 * DELETE + reinsert no `_core`, ids novos) sempre que um Salvar muda a equipe — então os ids do `fresh` NÃO batem com os da base/rascunho.
 * Por isso o `fresh` passa SEMPRE por `alinharIdsEquipe` ANTES do `mergeLinhas`: ele roda o `reconciliarIdsEquipe` da Task 5 (mesmo
 * conteúdo na mesma posição herda o id da base) e completa o que ele não pega (inserção/remoção no meio, edição no lugar). O id é só
 * identidade de CLIENTE; o servidor nunca o usa.
 *
 * Regras do resultado (iguais às das outras telas): linha que SÓ eu mexi = fica a minha; os dois mexeram com valores diferentes =
 * conflito (fica a minha no rascunho); linha que removi e o servidor não mexeu = segue removida; removi e o servidor mudou = conflito
 * (`meu: null`); linha nova minha (id temporário) nunca conflita; linha nova do servidor entra no fim. A `ordem` fica FORA da comparação
 * (é a posição: remover do meio reindexa as de baixo sem "tocá-las").
 */
import { igual, mergeDraft, mergeLinhas, type Conflito, type MergeResult } from "@/lib/colab/merge";
import { ehLinhaModelista, reconciliarIdsEquipe, reindexarColaboradores, type LinhaColaborador } from "./colaboradores";

/** O que identifica o CONTEÚDO de uma linha (sem id e sem `ordem`). */
const conteudo = (l: Pick<LinhaColaborador, "tipo" | "colaborador_id" | "data">) => ({
  tipo: l.tipo, colaborador_id: l.colaborador_id ?? null, data: l.data ?? null,
});
const mesmoConteudo = (a: LinhaColaborador, b: LinhaColaborador) => igual(conteudo(a), conteudo(b));

/**
 * Alinha os ids da lista que veio do servidor (`doServidor`) aos da base (a última lista vista do servidor), para o merge por id enxergar
 * as MESMAS linhas depois do DELETE + reinsert. Passos: (1) `reconciliarIdsEquipe` (a Task 5: mesmo conteúdo na mesma posição); (2) as que
 * ainda não casaram entram por CONTEÚDO, em ordem (cobre inserção/remoção no meio por outra pessoa); (3) o que sobrou ENTRE duas
 * âncoras casa por posição — é uma edição no lugar (a linha mudou de conteúdo mas é a mesma). O resto é linha nova do servidor (id dela)
 * ou linha que o servidor removeu (some da lista alinhada). Puro; não muda a ordem nem o conteúdo, só o `id`.
 */
export function alinharIdsEquipe(
  doServidor: readonly LinhaColaborador[],
  base: readonly LinhaColaborador[] | null | undefined,
): LinhaColaborador[] {
  const pre = reconciliarIdsEquipe(doServidor, base);
  if (!base || base.length === 0 || pre.length === 0) return pre;
  const idxBase = new Map(base.map((b, j) => [b.id, j]));
  const par: (number | null)[] = pre.map((l) => (idxBase.has(l.id) ? (idxBase.get(l.id) as number) : null));
  const usada = new Set<number>(par.filter((j): j is number => j != null));

  // (2) por conteúdo, em ordem, sem cruzar a próxima âncora (mantém o casamento monotônico).
  const proxima = new Array<number>(pre.length);
  let lim = base.length;
  for (let i = pre.length - 1; i >= 0; i--) { proxima[i] = lim; if (par[i] != null) lim = par[i] as number; }
  let cursor = 0;
  for (let i = 0; i < pre.length; i++) {
    if (par[i] != null) { cursor = Math.max(cursor, (par[i] as number) + 1); continue; }
    for (let j = cursor; j < proxima[i]; j++) {
      if (!usada.has(j) && mesmoConteudo(base[j], pre[i])) { par[i] = j; usada.add(j); cursor = j + 1; break; }
    }
  }

  // (3) edição no lugar: as sobras entre duas âncoras casam por posição.
  let prev = -1;
  let i = 0;
  while (i < pre.length) {
    if (par[i] != null) { prev = par[i] as number; i++; continue; }
    let fim = i;
    while (fim < pre.length && par[fim] == null) fim++;
    const proxJ = fim < pre.length ? (par[fim] as number) : base.length;
    const livres: number[] = [];
    for (let j = prev + 1; j < proxJ; j++) if (!usada.has(j)) livres.push(j);
    for (let k = 0; k < Math.min(livres.length, fim - i); k++) { par[i + k] = livres[k]; usada.add(livres[k]); }
    i = fim;
  }

  return pre.map((l, k) => (par[k] != null && base[par[k] as number].id !== l.id ? { ...l, id: base[par[k] as number].id } : l));
}

export type ResultadoMergeEquipe = {
  linhas: LinhaColaborador[];
  /** Conflitos de LINHA (`path = linha:<id>`; `meu`/`dele` = a linha, ou null quando removida de um dos lados). */
  conflitos: Conflito[];
  /** Ids de linhas que mudaram por causa da outra pessoa (adotadas, novas ou removidas pelo servidor). */
  atualizadas: string[];
  /** O merge mudou alguma coisa para mostrar (aviso "Alguém salvou agora") — atualizadas ou conflitos. */
  mudou: boolean;
  /** `fresh` com os ids alinhados à base: é o que vira a nova base (menos as linhas em conflito — `baseSemAvancarEmConflito`). */
  freshAlinhado: LinhaColaborador[];
};

export function mesclarEquipe(o: {
  base: readonly LinhaColaborador[] | null | undefined;
  draft: readonly LinhaColaborador[];
  fresh: readonly LinhaColaborador[];
  /** Ids de linhas que EU mexi (editei, adicionei ou removi). */
  touchedIds: ReadonlySet<string>;
}): ResultadoMergeEquipe {
  const base = [...(o.base ?? [])];
  const freshAlinhado = alinharIdsEquipe(o.fresh, base);
  // Linha com id que nem a base nem o servidor conhecem = linha NOVA minha (id temporário): entra sem id no merge (nunca vira "sumiu no servidor").
  const conhecidos = new Set([...base.map((l) => l.id), ...freshAlinhado.map((l) => l.id)]);
  const deProj = new Map<LinhaColaborador, LinhaColaborador>();
  const meu = o.draft.map((l) => {
    if (conhecidos.has(l.id)) return l;
    const p = { ...l, id: "" };
    deProj.set(p, l);
    return p;
  });
  const ml = mergeLinhas<LinhaColaborador>({
    base, draft: meu, fresh: freshAlinhado, touchedIds: o.touchedIds, removidasIds: o.touchedIds, comparavel: conteudo as (l: LinhaColaborador) => unknown,
  });
  const linhas = reindexarColaboradores(ml.linhas.map((l) => deProj.get(l) ?? l));
  const noResultado = new Set(linhas.map((l) => l.id));
  // linha que eu NÃO toquei e o servidor removeu: o merge a descarta em silêncio — conta como "atualizada pelo outro"
  const removidasPeloServidor = o.draft
    .filter((l) => conhecidos.has(l.id) && !o.touchedIds.has(l.id) && !noResultado.has(l.id))
    .map((l) => l.id);
  const atualizadas = [...ml.atualizadas, ...removidasPeloServidor];
  return {
    linhas, conflitos: ml.conflitos, atualizadas, mudou: atualizadas.length > 0 || ml.conflitos.length > 0, freshAlinhado,
  };
}

type ComEquipe = { colaboradores: LinhaColaborador[] };
const semEquipe = <X extends ComEquipe>(x: X): Omit<X, "colaboradores"> => {
  const { colaboradores: _ignorado, ...resto } = x;
  return resto;
};

/**
 * `mergeDraft` (campos do rascunho) + equipe POR LINHA, num resultado só. A lista `colaboradores` sai da comparação por campo (senão ela
 * viraria UM conflito "Equipe" inteiro) e é mesclada por `mesclarEquipe`. `atualizados` ganha `linha:<id>` por linha atualizada pelo outro.
 * `freshAlinhado`: a lista do servidor com os ids alinhados (use na base, junto de `baseSemAvancarEmConflito`).
 */
export function mergeDraftComEquipe<T extends ComEquipe & Record<string, any>>(o: {
  base: T; draft: T; fresh: T; touched: ReadonlySet<string>; touchedIdsEquipe: ReadonlySet<string>;
}): MergeResult<T> & { freshAlinhado: LinhaColaborador[] } {
  const md = mergeDraft({ base: semEquipe(o.base), draft: semEquipe(o.draft), fresh: semEquipe(o.fresh), touched: o.touched });
  const eq = mesclarEquipe({ base: o.base.colaboradores, draft: o.draft.colaboradores, fresh: o.fresh.colaboradores, touchedIds: o.touchedIdsEquipe });
  return {
    valor: { ...md.valor, colaboradores: eq.linhas } as unknown as T,
    conflitos: [...md.conflitos, ...eq.conflitos],
    atualizados: [...md.atualizados, ...eq.atualizadas.map((id) => `linha:${id}`)],
    freshAlinhado: eq.freshAlinhado,
  };
}

/**
 * Ids tocados por UMA mudança do rascunho (prev → next): linha editada, nova ou removida. Mudar só a `ordem` (reindexação por inserir/remover
 * outra linha) NÃO conta. É a fonte do `touchedIds` do merge.
 */
export function idsTocadosEquipe(
  prev: readonly LinhaColaborador[] | null | undefined,
  next: readonly LinhaColaborador[] | null | undefined,
): Set<string> {
  const a = new Map((prev ?? []).map((l) => [l.id, l]));
  const b = new Map((next ?? []).map((l) => [l.id, l]));
  const out = new Set<string>();
  for (const [id, l] of b) { const antes = a.get(id); if (!antes || !mesmoConteudo(antes, l)) out.add(id); }
  for (const id of a.keys()) if (!b.has(id)) out.add(id);
  return out;
}

/**
 * Depois do Salvar: o que FOI ENVIADO deixa de ser "tocado"; segue tocado só o que mudou DEPOIS do envio (tecla digitada/linha mexida em
 * voo): linha viva que difere da enviada (ou que não estava), ou linha enviada que sumiu do rascunho.
 */
export function idsEquipeAposSalvar(o: {
  touchedIds: ReadonlySet<string>;
  live: readonly LinhaColaborador[] | null | undefined;
  enviado: readonly LinhaColaborador[] | null | undefined;
}): Set<string> {
  const live = new Map((o.live ?? []).map((l) => [l.id, l]));
  const env = new Map((o.enviado ?? []).map((l) => [l.id, l]));
  const out = new Set<string>();
  for (const id of o.touchedIds) {
    const v = live.get(id), e = env.get(id);
    if (v && (!e || !mesmoConteudo(v, e))) out.add(id);
    else if (!v && e) out.add(id);
  }
  return out;
}

/**
 * Resolução de UM conflito de linha (`linha:<id>`), pura. `conflito.meu`/`dele` = a linha (ou null = removida daquele lado).
 *  • "usar o novo": a linha do servidor ocupa o lugar da minha (mesma posição); se o servidor a removeu, a minha sai; se EU a removi, a do
 *    servidor volta (no fim). `destocar` = tirar o id de `touchedIds` (o rascunho voltou a bater com o servidor naquela linha).
 *  • "manter meu": o rascunho não muda (a linha segue tocada; se o servidor a removeu, o Salvar a recria).
 * Quem chama avança a base da linha para o servidor (`baseComLinhaResolvida`).
 */
export function resolverConflitoEquipe(o: {
  linhas: readonly LinhaColaborador[]; conflito: Conflito; usarNovo: boolean;
}): { linhas: LinhaColaborador[]; destocar: boolean } {
  if (!o.usarNovo) return { linhas: [...o.linhas], destocar: false };
  const id = o.conflito.path.slice("linha:".length);
  const dele = o.conflito.dele as LinhaColaborador | null;
  const tem = o.linhas.some((l) => l.id === id);
  let linhas: LinhaColaborador[];
  if (!dele) linhas = o.linhas.filter((l) => l.id !== id);
  else if (tem) linhas = o.linhas.map((l) => (l.id === id ? { ...dele } : l));
  else linhas = [...o.linhas, { ...dele }];
  return { linhas: reindexarColaboradores(linhas), destocar: true };
}

const capitalizar = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * "Equipe · Piloteiro 2" — o número é o da lista do rascunho (numeração densa); sem a linha lá (a removi), só o tipo.
 * A linha de MODELISTA mora na seção "Modelista" (não na Equipe): o banner aponta para lá — "Modelista · Modelista 1" (o 2º é o rótulo do tipo
 * da loja + a mesma numeração densa que a seção mostra).
 */
export function rotuloConflitoEquipe(
  c: Conflito, linhasDoRascunho: readonly LinhaColaborador[], rotuloDoTipo: (tipo: string) => string = capitalizar,
): string {
  const id = c.path.slice("linha:".length);
  const secao = (l: Pick<LinhaColaborador, "tipo">) => (ehLinhaModelista(l) ? "Modelista" : "Equipe");
  const contagem = new Map<string, number>();
  for (const l of linhasDoRascunho) {
    const tipo = (l.tipo ?? "").trim();
    if (!tipo) continue;
    const n = (contagem.get(tipo) ?? 0) + 1;
    contagem.set(tipo, n);
    if (l.id === id) return `${secao(l)} · ${rotuloDoTipo(tipo)} ${n}`;
  }
  const l = (c.dele ?? c.meu) as LinhaColaborador | null;
  const tipo = (l?.tipo ?? "").trim();
  return l && tipo ? `${secao(l)} · ${rotuloDoTipo(tipo)}` : "Equipe · linha";
}

/** "Piloteiro · Paula · 09/12/2026" (data só quando há); null = "removida". */
export function resumoLinhaEquipe(
  l: LinhaColaborador | null | undefined, nomeDoColaborador: (id: string | null) => string, rotuloDoTipo: (tipo: string) => string = capitalizar,
): string {
  if (!l) return "removida";
  const partes = [rotuloDoTipo(l.tipo) || "sem tipo"];
  if (l.colaborador_id) partes.push(nomeDoColaborador(l.colaborador_id));
  if (l.data) { const [y, m, d] = l.data.slice(0, 10).split("-"); partes.push(`${d}/${m}/${y}`); }
  return partes.join(" · ");
}
