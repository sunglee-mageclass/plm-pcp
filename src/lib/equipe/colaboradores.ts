/**
 * Equipe do card (Cronograma & Pilotos dinâmico): lista de N linhas `tipo → colaborador → data` (tabela filha
 * `modelo_colaboradores`). Funções PURAS do editor (Sheet do Planejamento) e do Salvar.
 *
 * Decisões do dono (spec 2026-12-02):
 *  • Quantidade ilimitada, de qualquer tipo (inclusive 2+ modelistas) — sem UNIQUE.
 *  • A DATA só existe em linha de piloteiro (`temData`); modelista/estilista/tipo custom entram só com a pessoa.
 *  • Numeração DENSA por tipo, pela ordem atual da lista ("Piloteiro 1", "Piloteiro 2"…): é EXIBIÇÃO, não slot —
 *    remover do meio renumera 1..N.
 */

/** Linha da equipe no rascunho (Draft). `id` = o da linha no servidor, ou um id temporário (linha nova ainda não salva). */
export type LinhaColaborador = {
  id: string;
  tipo: string;
  colaborador_id: string | null;
  /** `yyyy-mm-dd` ou null (só piloteiro tem data). */
  data: string | null;
  ordem: number;
};

/** Os 3 tipos fixos da loja (os custom vêm de `tipos_colaborador`). */
export const TIPOS_COLABORADOR_FIXOS = ["estilista", "modelista", "piloteiro"] as const;

/**
 * Seção "Modelista" (dez/2026): os modelistas moram em seção PRÓPRIA do Sheet, mas CONTINUAM sendo linhas desta mesma lista (`modelo_colaboradores`,
 * `tipo = 'modelista'`) — a seção e o bloco Equipe são só duas VISÕES por tipo da mesma `draft.colaboradores` (nada migra; o requisito de kanban
 * "Modelista definido" e a contagem por tipo não mudam).
 */
export const TIPO_MODELISTA = "modelista";

/** A linha é de modelista (tipo aparado = `modelista`, como o servidor guarda). */
export const ehLinhaModelista = (l: Pick<LinhaColaborador, "tipo">): boolean => (l.tipo ?? "").trim() === TIPO_MODELISTA;

/** Só a linha de piloteiro tem data (decisão 7 do dono). */
export const temData = (tipo: string | null | undefined): boolean => (tipo ?? "").trim() === "piloteiro";

const capitalizar = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * Numeração DENSA por tipo, na ordem em que as linhas estão: `id → "Piloteiro 1"`, `"Piloteiro 2"`…
 * Linha sem tipo não entra no mapa. `rotuloDoTipo` (opcional) troca o nome exibido (ex.: rótulo customizado da loja);
 * padrão = o tipo com a 1ª letra maiúscula.
 */
export function numeroPorTipo(
  linhas: readonly Pick<LinhaColaborador, "id" | "tipo">[],
  rotuloDoTipo: (tipo: string) => string = capitalizar,
): Record<string, string> {
  const contagem = new Map<string, number>();
  const out: Record<string, string> = {};
  for (const l of linhas) {
    const tipo = (l.tipo ?? "").trim();
    if (!tipo) continue;
    const n = (contagem.get(tipo) ?? 0) + 1;
    contagem.set(tipo, n);
    out[l.id] = `${rotuloDoTipo(tipo)} ${n}`;
  }
  return out;
}

/**
 * A lista COMO O SERVIDOR A GUARDA: sem a linha sem tipo (totalmente vazia — o servidor recusa `tipo_vazio`), tipo aparado, pessoa
 * vazia = null, data só em piloteiro (vazia = null) e `ordem` = índice na lista. Os ids ficam (identidade da linha no rascunho).
 * É a base do merge colaborativo após o PRÓPRIO Salvar e a fonte do payload.
 */
export function normalizarColaboradores(linhas: readonly LinhaColaborador[] | null | undefined): LinhaColaborador[] {
  const out: LinhaColaborador[] = [];
  for (const l of linhas ?? []) {
    const tipo = (l.tipo ?? "").trim();
    if (!tipo) continue;
    out.push({
      id: l.id,
      tipo,
      colaborador_id: l.colaborador_id || null,
      data: temData(tipo) ? (l.data || null) : null,
      ordem: out.length,
    });
  }
  return out;
}

/**
 * `_colaboradores` do Salvar: a lista normalizada na ordem atual (a `ordem` gravada = o índice, 0-based). Linha com tipo e sem pessoa vai
 * (a etapa "tem modelista" conta pelo tipo). Estado COMPLETO: o servidor apaga o que não vier. Sem `id` (o servidor recria as linhas).
 */
export function payloadColaboradores(
  linhas: readonly LinhaColaborador[] | null | undefined,
): { tipo: string; colaborador_id: string | null; data: string | null; ordem: number }[] {
  return normalizarColaboradores(linhas).map(({ tipo, colaborador_id, data, ordem }) => ({ tipo, colaborador_id, data, ordem }));
}

/** Reindexa `ordem` = posição (depois de adicionar/remover/reordenar no editor). */
export const reindexarColaboradores = (linhas: readonly LinhaColaborador[]): LinhaColaborador[] =>
  linhas.map((l, i) => (l.ordem === i ? l : { ...l, ordem: i }));

/**
 * O servidor RECRIA as linhas da equipe a cada Salvar que muda algo (ids novos). Sem tratar isso, o refetch após o PRÓPRIO Salvar
 * pareceria "outra pessoa mudou a Equipe" (ids diferentes) e o merge adotaria/avisaria à toa. Aqui: linha `i` do servidor com o MESMO
 * conteúdo da linha `i` da base herda o `id` da base (o id é identidade de cliente do rascunho; o servidor nunca o usa).
 * Conteúdo diferente (outra pessoa mudou) mantém o id do servidor. Puro.
 */
export function reconciliarIdsEquipe(
  doServidor: readonly LinhaColaborador[],
  base: readonly LinhaColaborador[] | null | undefined,
): LinhaColaborador[] {
  return doServidor.map((l, i) => {
    const b = base?.[i];
    return b && b.id !== l.id && b.tipo === l.tipo && (b.colaborador_id ?? null) === (l.colaborador_id ?? null) && (b.data ?? null) === (l.data ?? null)
      ? { ...l, id: b.id }
      : l;
  });
}

type LinhaOrdenavel = {
  id: string;
  tipo: string;
  ordem: number;
  colaborador_id: string | null;
  created_at?: string | null;
};

/** Critério ÚNICO de "1º do tipo": ORDER BY ordem, created_at, id (o mesmo do banco no relatório/export). */
export function compararLinhasEquipe(a: LinhaOrdenavel, b: LinhaOrdenavel): number {
  return (
    a.ordem - b.ordem ||
    String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) ||
    String(a.id).localeCompare(String(b.id))
  );
}

/**
 * O 1º colaborador (linha COM pessoa) do tipo — ignora linha de rascunho sem `colaborador_id`, desempate determinístico
 * (ordem, created_at, id). null se não houver. Contrato igual ao de `primeiroNomeDoTipo` (Ficha) e ao do banco.
 */
export function primeiroDoTipo<L extends LinhaOrdenavel>(linhas: readonly L[] | null | undefined, tipo: string): L | null {
  const cand = (linhas ?? []).filter((l) => l.tipo === tipo && l.colaborador_id != null);
  if (cand.length === 0) return null;
  return [...cand].sort(compararLinhasEquipe)[0];
}

/** Id temporário de linha nova (nunca coincide com o do servidor; o Salvar não o envia). */
export function novoIdLinhaColaborador(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Opções do Select "Colaborador" de uma linha: os colaboradores do TIPO da linha (+ a pessoa já escolhida no topo, mesmo se o cadastro dela
 * mudou de tipo ou foi removido — senão o Select ficaria em branco). Compartilhada pela Equipe e pela seção Modelista.
 */
export function opcoesColaboradorDoTipo(
  todos: readonly { id: string; nome: string; tipo: string | null }[],
  tipo: string,
  colaboradorIdAtual: string | null | undefined,
): { id: string; nome: string }[] {
  const doTipo = todos.filter((c) => c.tipo === tipo).map((c) => ({ id: c.id, nome: c.nome }));
  if (colaboradorIdAtual && !doTipo.some((o) => o.id === colaboradorIdAtual)) {
    const atual = todos.find((c) => c.id === colaboradorIdAtual);
    doTipo.unshift({ id: colaboradorIdAtual, nome: atual ? atual.nome : "(colaborador removido)" });
  }
  return doTipo;
}

/** Linha do servidor (embed `modelo_colaboradores`) → linha do rascunho. */
export function linhaColaboradorDoServidor(r: Record<string, unknown>): LinhaColaborador {
  return {
    id: String(r.id),
    tipo: typeof r.tipo === "string" ? r.tipo : "",
    colaborador_id: typeof r.colaborador_id === "string" ? r.colaborador_id : null,
    data: r.data ? String(r.data).slice(0, 10) : null,
    ordem: Number.isFinite(Number(r.ordem)) ? Number(r.ordem) : 0,
  };
}

/** Embed do servidor → lista do rascunho, ordenada por `ordem` (desempate created_at, id) e REINDEXADA (ordem = posição; o legado migrado tem buracos). Ausente/inválido = []. */
export function colaboradoresDoServidor(embed: unknown): LinhaColaborador[] {
  if (!Array.isArray(embed)) return [];
  return reindexarColaboradores(
    [...embed]
      .sort((a, b) => compararLinhasEquipe(
        { id: String(a?.id), tipo: "", ordem: Number(a?.ordem) || 0, colaborador_id: null, created_at: a?.created_at },
        { id: String(b?.id), tipo: "", ordem: Number(b?.ordem) || 0, colaborador_id: null, created_at: b?.created_at },
      ))
      .map(linhaColaboradorDoServidor),
  );
}

/** Equipe completa (algum tipo preenchido) — usada nos selos/gates. */
export const equipeTemPessoa = (linhas: readonly LinhaColaborador[] | null | undefined, tipo: string): boolean =>
  (linhas ?? []).some((l) => l.tipo === tipo && !!l.colaborador_id);

/**
 * Visibilidade do BLOCO de equipe (a lista dinâmica) num card COMPRADO (config "Fluxo de Revenda"): UMA chave `"equipe"` (default OFF;
 * interno vê tudo). As 2 datas de marco (Desenho Técnico/Aprovação) NÃO entram aqui — seguem a visibilidade PRÓPRIA delas. Nenhum
 * consumidor repete a lista.
 */
export const CHAVES_VISIBILIDADE_EQUIPE = ["equipe"] as const;
export const equipeVisivel = (campoVisivel: (key: string) => boolean): boolean => CHAVES_VISIBILIDADE_EQUIPE.some((k) => campoVisivel(k));

/**
 * Pilotos "completos": ≥1 piloteiro COM pessoa e TODA linha de piloteiro com data. É o que o selo da seção Desenvolvimento exige da equipe
 * (a modelista saiu para a seção própria — tem selo próprio).
 */
export function pilotosCompletos(linhas: readonly LinhaColaborador[] | null | undefined): boolean {
  const l = linhas ?? [];
  const pilotos = l.filter((x) => x.tipo === "piloteiro");
  return equipeTemPessoa(l, "piloteiro") && pilotos.every((x) => !!x.data);
}

/**
 * Equipe "completa": ≥1 modelista COM pessoa e `pilotosCompletos`. (No fixo de antes: modelista + piloteiro 1 + data do piloto 1.) O selo da
 * seção Desenvolvimento usa só `pilotosCompletos`; esta segue valendo p/ quem quer a equipe inteira.
 */
export function equipeCompleta(linhas: readonly LinhaColaborador[] | null | undefined): boolean {
  return equipeTemPessoa(linhas, TIPO_MODELISTA) && pilotosCompletos(linhas);
}

/** Linhas de piloteiro SEM data (rótulo "Piloteiro N" denso) — pendência do Enviar à Explosão. */
export function pilotosSemData(linhas: readonly LinhaColaborador[] | null | undefined, rotuloDoTipo?: (tipo: string) => string): string[] {
  const l = linhas ?? [];
  const nomes = numeroPorTipo(l, rotuloDoTipo);
  return l.filter((x) => x.tipo === "piloteiro" && !x.data).map((x) => nomes[x.id]);
}

/** Equipe sem nenhuma informação (nenhuma linha com tipo) — selo "vazia" da seção. */
export const equipeVazia = (linhas: readonly LinhaColaborador[] | null | undefined): boolean => normalizarColaboradores(linhas).length === 0;

/**
 * Troca o TIPO de uma linha: a pessoa era do tipo anterior (a lista de colaboradores é filtrada pelo tipo) → limpa; a data só existe em
 * piloteiro (mantém piloteiro → piloteiro; qualquer outro destino zera). Mesmo tipo = a MESMA linha (nada muda).
 */
export function trocarTipoLinha(l: LinhaColaborador, tipo: string): LinhaColaborador {
  if (tipo === l.tipo) return l;
  return { ...l, tipo, colaborador_id: null, data: temData(tipo) && temData(l.tipo) ? l.data : null };
}
