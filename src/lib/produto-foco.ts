import type { ItemLupa } from "@/components/shared/LupaProduto";
import { produtoPassaFiltroStatus } from "@/lib/kanban-card-selo";

/**
 * Foco de produto em Produto Acabado e Produto Importado (lupa dentro do Sheet + `?focoProduto=` da lista) — a parte PURA.
 *
 * A lupa LOCALIZA e DESTACA; ela nunca filtra a tela. Escolher um resultado = trocar a subcoleção (pelo caminho guardado),
 * soltar SÓ o filtro de exibição que esconderia o card (avisando qual), abrir a seção e o card, rolar até ele e destacá-lo.
 * O estado e os efeitos moram nos Sheets; aqui ficam as decisões que se testam sem tela.
 */

/** O anel do card em foco — a MESMA do Plan. Tecido (`ModoPlanoView`). */
export const CLASSE_ANEL_FOCO = "ring-2 ring-orange-500 ring-offset-2";
/** Por quanto tempo o anel fica (depois some sozinho). */
export const DURACAO_FOCO_MS = 10_000;

/**
 * Linha de cards do canvas (PA e PI). `-mx-1 -mt-1 px-1 pt-1` (+ `scroll-px-1`) dá 4 px de folga para o anel do foco (ring 2 px +
 * offset 2 px) não ser cortado pelo `overflow-x-auto`; a margem negativa devolve o que o padding tirou (o layout fica igual) e o
 * `scroll-px-1` mantém o snap do celular alinhado com o card.
 */
export const CLASSE_LINHA_CARDS =
  "flex items-start gap-3 overflow-x-auto -mx-1 -mt-1 px-1 pt-1 pb-2 scroll-px-1 max-md:snap-x max-md:snap-mandatory";

/** Anel âmbar do card com conflito de edição pendente (colab). */
const CLASSE_ANEL_CONFLITO = "rounded-lg ring-2 ring-amber-400 dark:ring-amber-600";

/**
 * Classes do WRAPPER do card no canvas (`#produto-card-<id>`; PA e PI). `scroll-mt-3` fica sempre (margem da rolagem do foco). O anel do
 * FOCO (laranja, 10 s) manda sobre o de conflito (âmbar): durante o foco o card em conflito mostra o laranja e depois volta ao âmbar.
 */
export function classeWrapperCard({ foco, conflito }: { foco: boolean; conflito: boolean }): string {
  const base = "scroll-mt-3 w-[420px] max-md:w-[90vw] shrink-0 max-md:snap-start";
  if (foco) return `${base} rounded-lg ${CLASSE_ANEL_FOCO}`;
  if (conflito) return `${base} ${CLASSE_ANEL_CONFLITO}`;
  return base;
}

/** Set sem a chave (Set NOVO); chave ausente devolve o MESMO Set — para `setState` não re-renderizar à toa. */
export function semItem<T>(s: ReadonlySet<T>, k: T): Set<T> {
  if (!s.has(k)) return s as Set<T>;
  const n = new Set(s);
  n.delete(k);
  return n;
}

/** Set com a chave (Set NOVO); chave presente devolve o MESMO Set. */
export function comItem<T>(s: ReadonlySet<T>, k: T): Set<T> {
  return s.has(k) ? (s as Set<T>) : new Set(s).add(k);
}

/** O que a lupa precisa saber de um rascunho (PA e PI têm estes campos; o `id` do PI pode ser nulo num rascunho local). */
export type DraftFoco = {
  id?: string | null;
  nome?: string | null;
  ref?: string | null;
  subcolecao?: string | null;
  statusProduto?: string | null;
  modelo_id?: string | null;
  modeloStatusDev?: string | null;
  modeloStatusPlan?: string | null;
};

/**
 * Itens da lupa de dentro do Sheet (zero consulta nova — tudo vem dos rascunhos já carregados da coleção).
 * `reprovadosCard` = `modelo_id` dos produtos COM card cujo card está reprovado (`reprovadosCardDosDrafts`): com card vale o
 * status do MODELO; sem card vale o `statusProduto` do próprio produto — a mesma regra do filtro Status do canvas.
 * Rascunho sem `id` fica de fora (não há âncora `#produto-card-<id>` para focar).
 */
export function itensLupaDosDrafts(drafts: readonly DraftFoco[], reprovadosCard: ReadonlySet<string>): ItemLupa[] {
  const out: ItemLupa[] = [];
  for (const d of drafts) {
    if (!d.id) continue;
    out.push({
      id: d.id,
      nome: d.nome ?? null,
      ref: d.ref ?? null,
      sub: d.subcolecao || null,
      reprovado: d.modelo_id ? reprovadosCard.has(d.modelo_id) : d.statusProduto === "reprovado",
    });
  }
  return out;
}

/** `modelo_id` dos produtos COM card cujo status do modelo (Dev ou Planejamento) é reprovado — fonte única: `produtoPassaFiltroStatus`. */
export function reprovadosCardDosDrafts(drafts: readonly DraftFoco[]): Set<string> {
  const out = new Set<string>();
  for (const d of drafts) {
    if (d.modelo_id && !produtoPassaFiltroStatus(d, "sem_reprovado")) out.add(d.modelo_id);
  }
  return out;
}

export type FiltroSolto = "status";

/**
 * Quais filtros de EXIBIÇÃO do canvas esconderiam este produto agora. Hoje só o Status ("Todos menos reprovado"); só esse é solto
 * ao escolher o resultado. `reprovado` (opcional) = o chamador já sabe se o produto está reprovado; sem ele vale a MESMA regra do
 * canvas (`produtoPassaFiltroStatus`: com card o status do modelo, sem card o `statusProduto`).
 */
export function filtrosQueEscondemProduto(
  p: DraftFoco,
  f: { filtroStatus: "todos" | "sem_reprovado"; reprovado?: boolean },
): FiltroSolto[] {
  if (f.filtroStatus !== "sem_reprovado") return [];
  const reprovado = f.reprovado ?? !produtoPassaFiltroStatus(p, "sem_reprovado");
  return reprovado ? ["status"] : [];
}

/** Aviso (toast) de quais filtros foram soltos para mostrar o card. Lista vazia → "" (nada a avisar). */
export function textoFiltroSolto(soltos: readonly FiltroSolto[]): string {
  return soltos.includes("status") ? "Filtro de Status solto para mostrar o card" : "";
}

/** Rola até o card `#produto-card-<id>` (wrapper do card no Sheet). Devolve se achou o elemento. */
export function rolarAteCard(id: string): boolean {
  const el = document.getElementById(`produto-card-${id}`);
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  return true;
}

/**
 * A subcoleção do produto como o Sheet a guarda (`{ id, nome }`): o canvas filtra por NOME; o uuid só alimenta a URL (`?sub=`).
 * Sem subcoleção = "Sem subcoleção" (`{ id: null, nome: null }`). Nome fora da lista (sub apagada): mantém o nome, id nulo.
 */
export function resolverSubDoProduto(
  subs: readonly { id: string; nome: string }[],
  subcolecao: string | null | undefined,
): { id: string | null; nome: string | null } {
  if (!subcolecao) return { id: null, nome: null };
  return { id: subs.find((s) => s.nome === subcolecao)?.id ?? null, nome: subcolecao };
}
