/**
 * Mural — as FOTOS DE REFERÊNCIA de um painel (Task 12B; desenho § 5.4). Tudo PURO (sem React, sem Supabase): a junção das duas fontes, a ordem e o RASCUNHO da janela.
 *
 * Duas fontes: as fotos dos CARDS do painel (`fotos_referencia`; só se esconde, nunca se apaga: o card segue com ela) e as SUBIDAS no Mural (`mural_referencias`; só se exclui, nunca se esconde).
 * O arranjo (`mural_referencias_arranjo`: UMA linha por painel, `ordem` + `escondidas` + `rev`) só dá a POSIÇÃO e o "escondida": a foto que não existe mais (saiu do card) é ignorada, sem erro.
 *
 * A JANELA trabalha num rascunho (`RascunhoReferencias`): arrastar, esconder, marcar exclusão e escolher arquivos só mexem nele; quem grava é `mural_salvar_referencias` (`useMuralAcoes().salvarReferencias`).
 * No rascunho a foto é uma CHAVE de texto: o caminho do arquivo, ou `nova:<n>` para a foto escolhida que ainda não subiu (o caminho dela só existe depois do upload: `montarSalvar` troca a chave pelo caminho).
 */
import type { MuralArranjoReferencias, MuralReferencia } from "./tipos";

/** A foto de um card (`referenciasDoPainel`): o caminho e a REF do 1º card que a tem. */
export type FotoDoCard = { path: string; ref: string | null };

/** Uma foto de um painel, de onde vier: `origem` "card" (`id` nulo) ou "mural" (`id` = a linha de `mural_referencias`; `enviadoPorNome` = quem subiu). */
export type FotoReferencia = { path: string; origem: "card" | "mural"; id: string | null; ref: string | null; enviadoPorNome: string | null };

/** A chave do painel no mapa de referências do quadro: a coleção e a subcoleção (vazia = o painel "Sem subcoleção"). */
export const chaveEscopoReferencias = (colecaoId: string, subcolecaoId: string | null): string => `${colecaoId}:${subcolecaoId ?? ""}`;

/** O servidor aceita no máximo 50 fotos novas por Salvar (`mural_referencias_limite`); a janela corta aqui antes de perguntar. */
export const MAX_FOTOS_NOVAS_POR_SALVAR = 50;

/** O que o quadro sabe de UM painel de coleção cadastrada: as fotos subidas dele e o arranjo (nulo = ninguém arrumou ainda). */
export type EscopoReferencias = { doMural: MuralReferencia[]; arranjo: MuralArranjoReferencias | null };

/** O mesmo mapa vazio sempre (o contexto do quadro depende da referência). */
export const SEM_ESCOPOS_REFERENCIAS: ReadonlyMap<string, EscopoReferencias> = new Map();

/**
 * Agrupa as fotos subidas e os arranjos por painel (`chaveEscopoReferencias`): uma passada só, para o quadro montar o mapa UMA vez por leitura (o zoom e o arrasto não o refazem). Arranjo repetido no mesmo escopo
 * (não deveria existir: o servidor segura) fica o de maior `rev`.
 */
export function escoposDeReferencias(referencias: readonly MuralReferencia[], arranjos: readonly MuralArranjoReferencias[]): ReadonlyMap<string, EscopoReferencias> {
  if (referencias.length === 0 && arranjos.length === 0) return SEM_ESCOPOS_REFERENCIAS;
  const mapa = new Map<string, EscopoReferencias>();
  const escopo = (colecaoId: string, subcolecaoId: string | null): EscopoReferencias => {
    const k = chaveEscopoReferencias(colecaoId, subcolecaoId);
    let e = mapa.get(k);
    if (!e) { e = { doMural: [], arranjo: null }; mapa.set(k, e); }
    return e;
  };
  for (const r of referencias) escopo(r.colecaoId, r.subcolecaoId).doMural.push(r);
  for (const a of arranjos) {
    const e = escopo(a.colecaoId, a.subcolecaoId);
    if (!e.arranjo || a.rev > e.arranjo.rev) e.arranjo = a;
  }
  return mapa;
}

const aparar = (v: string | null | undefined): string => (typeof v === "string" ? v.trim() : "");

/** `criado_em` crescente (texto do banco: compara pelo instante quando os dois entendem; senão, pelo texto), depois o id: a ordem estável das subidas. */
function porCriadoEmEntaoId(a: MuralReferencia, b: MuralReferencia): number {
  const ta = Date.parse(a.criadoEm), tb = Date.parse(b.criadoEm);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
  if (a.criadoEm !== b.criadoEm) return a.criadoEm < b.criadoEm ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * A junção das fontes. O universo é o que EXISTE agora (`doCard` já sem repetido + `doMural`); caminho comparado aparado; o mesmo caminho nas duas fontes aparece uma vez (a do card).
 * `escondidas` = as fotos de CARD cujo caminho está em `arranjo.escondidas` (na ordem dos cards). `visiveis` = o resto: primeiro as que têm posição em `arranjo.ordem` (nessa ordem), depois as sem
 * posição, na ordem de agora (as dos cards, depois as subidas por `criadoEm`). Sem arranjo, tudo é visível na ordem de agora.
 */
export function ordenarReferencias(
  doCard: readonly FotoDoCard[],
  doMural: readonly MuralReferencia[],
  arranjo: { ordem: readonly string[]; escondidas: readonly string[] } | null,
): { visiveis: FotoReferencia[]; escondidas: FotoReferencia[] } {
  const vistos = new Set<string>();
  const universo: FotoReferencia[] = [];
  for (const c of doCard) {
    const path = aparar(c.path);
    if (!path || vistos.has(path)) continue;
    vistos.add(path);
    universo.push({ path, origem: "card", id: null, ref: c.ref, enviadoPorNome: null });
  }
  for (const m of [...doMural].sort(porCriadoEmEntaoId)) {
    const path = aparar(m.path);
    if (!path || vistos.has(path)) continue;
    vistos.add(path);
    universo.push({ path, origem: "mural", id: m.id, ref: null, enviadoPorNome: m.enviadoPorNome });
  }

  const escondidasNoArranjo = new Set((arranjo?.escondidas ?? []).map(aparar));
  const escondidas = universo.filter((f) => f.origem === "card" && escondidasNoArranjo.has(f.path));
  const resto = universo.filter((f) => !(f.origem === "card" && escondidasNoArranjo.has(f.path)));

  const posicao = new Map<string, number>();
  (arranjo?.ordem ?? []).forEach((p, i) => { const k = aparar(p); if (k && !posicao.has(k)) posicao.set(k, i); });
  const comPosicao = resto.filter((f) => posicao.has(f.path)).sort((a, b) => posicao.get(a.path)! - posicao.get(b.path)!);
  const semPosicao = resto.filter((f) => !posicao.has(f.path));
  return { visiveis: [...comPosicao, ...semPosicao], escondidas };
}

/** Tira `de` e o põe no lugar de `para` (o que o arrasto de uma grade ordenável faz). Chave desconhecida, ou a mesma, devolve a mesma lista. */
export function moverReferencia(ordem: readonly string[], de: string, para: string): string[] {
  const i = ordem.indexOf(de), j = ordem.indexOf(para);
  if (i < 0 || j < 0 || i === j) return [...ordem];
  const saida = [...ordem];
  saida.splice(i, 1);
  saida.splice(j, 0, de);
  return saida;
}

/**
 * O rascunho da janela. `ordem` = as chaves das fotos VISÍVEIS, na ordem da grade (o caminho, ou `nova:<n>` da foto ainda não subida); `escondidas` = os caminhos das fotos de card escondidas;
 * `remover` = os ids das subidas marcadas para excluir; `novas` = as chaves `nova:<n>` das fotos escolhidas (todas também estão em `ordem`).
 */
export type RascunhoReferencias = { ordem: string[]; escondidas: string[]; remover: string[]; novas: string[] };

export type AcaoRascunho =
  | { tipo: "mover"; de: string; para: string }
  | { tipo: "esconder" | "mostrar"; path: string }
  | { tipo: "remover" | "desfazerRemover"; foto: FotoReferencia }
  | { tipo: "adicionar"; chaves: string[] }
  | { tipo: "tirarNova"; chave: string };

/** O rascunho de quando a janela abre (ou é refeito do estado do servidor): nada mudou ainda. */
export function rascunhoInicial(visiveis: readonly FotoReferencia[], escondidas: readonly FotoReferencia[]): RascunhoReferencias {
  return { ordem: visiveis.map((f) => f.path), escondidas: escondidas.map((f) => f.path), remover: [], novas: [] };
}

const semEste = (lista: readonly string[], item: string): string[] => lista.filter((x) => x !== item);

/** Aplica UMA ação ao rascunho (puro: devolve outro). Esconder tira da ordem; mostrar e desfazer devolvem a foto ao FIM da ordem; as fotos novas entram no fim. */
export function aplicarNoRascunho(r: RascunhoReferencias, a: AcaoRascunho): RascunhoReferencias {
  switch (a.tipo) {
    case "mover":
      return { ...r, ordem: moverReferencia(r.ordem, a.de, a.para) };
    case "esconder":
      return { ...r, ordem: semEste(r.ordem, a.path), escondidas: r.escondidas.includes(a.path) ? r.escondidas : [...r.escondidas, a.path] };
    case "mostrar":
      return { ...r, escondidas: semEste(r.escondidas, a.path), ordem: r.ordem.includes(a.path) ? r.ordem : [...r.ordem, a.path] };
    case "remover": {
      const id = a.foto.id;
      return { ...r, ordem: semEste(r.ordem, a.foto.path), remover: id === null || r.remover.includes(id) ? r.remover : [...r.remover, id] };
    }
    case "desfazerRemover": {
      const id = a.foto.id;
      return { ...r, remover: id === null ? r.remover : semEste(r.remover, id), ordem: r.ordem.includes(a.foto.path) ? r.ordem : [...r.ordem, a.foto.path] };
    }
    case "adicionar": {
      const novas = a.chaves.filter((k) => !r.novas.includes(k));
      return { ...r, ordem: [...r.ordem, ...novas.filter((k) => !r.ordem.includes(k))], novas: [...r.novas, ...novas] };
    }
    case "tirarNova":
      return { ...r, ordem: semEste(r.ordem, a.chave), novas: semEste(r.novas, a.chave) };
  }
}

const mesmaLista = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const mesmoConjunto = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** O rascunho de agora é diferente do inicial? (a ordem conta; escondidas e remoções são conjuntos; qualquer foto nova é mudança.) */
export function rascunhoMudou(inicial: RascunhoReferencias, atual: RascunhoReferencias): boolean {
  return !mesmaLista(inicial.ordem, atual.ordem)
    || !mesmoConjunto(inicial.escondidas, atual.escondidas)
    || !mesmoConjunto(inicial.remover, atual.remover)
    || !mesmaLista(inicial.novas, atual.novas);
}

/**
 * O que `mural_salvar_referencias` recebe: a ordem com cada `nova:<n>` trocada pelo caminho que subiu (`pathDaNova`), as escondidas, as novas em `adicionar` (na ordem em que foram escolhidas) e os ids a remover.
 * Foto nova sem caminho é erro de quem chama (o upload dela não rodou): lança em vez de mandar a chave como se fosse caminho.
 */
export function montarSalvar(
  r: RascunhoReferencias,
  pathDaNova: Readonly<Record<string, string>>,
): { ordem: string[]; escondidas: string[]; adicionar: string[]; remover: string[] } {
  const caminho = (chave: string): string => {
    if (!r.novas.includes(chave)) return chave;
    const path = pathDaNova[chave];
    if (!path) throw new Error(`Foto nova sem caminho: ${chave}`);
    return path;
  };
  return { ordem: r.ordem.map(caminho), escondidas: [...r.escondidas], adicionar: r.novas.map(caminho), remover: [...r.remover] };
}

/**
 * O `onPointerDown` do arrasto SÓ para o mouse: o dedo (ou a caneta) sobre a foto rola a janela; para arrastar no toque há a alça do canto (`data-mural-ref-toque`, com `touch-none`).
 * `pointerType` vazio (teste, navegador antigo) conta como mouse. Sem tratador, devolve `undefined`.
 */
export function soAMouse<E extends { pointerType?: string }>(aoApertar: ((e: E) => void) | undefined): ((e: E) => void) | undefined {
  return aoApertar && ((e: E) => {
    if (e.pointerType === "touch" || e.pointerType === "pen") return;
    aoApertar(e);
  });
}
