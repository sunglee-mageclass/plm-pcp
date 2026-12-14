import type { PtArvore, PtSlot, PtSub } from "@/lib/plan-tecido/types";
import type { ItemLupa } from "@/components/shared/LupaProduto";
import { slotPassaFiltroLinha, slotPassaFiltroStatus } from "@/lib/plan-tecido/calc";

/**
 * Foco do Plan. Tecido (lupa de produto + deep-link `?focoModelo=` da OC) — a parte PURA.
 *
 * A lupa LOCALIZA e DESTACA; ela nunca filtra a tela. Escolher um resultado = trocar a subcoleção (pelo caminho guardado),
 * soltar SÓ o filtro de exibição que esconderia o card (avisando qual), abrir a faixa e destacar o card. O estado e os
 * efeitos moram no `PlanTecidoSheet`; aqui ficam as decisões que se testam sem tela.
 */

/** Chave do alvo do foco — a MESMA que o Modo Plano compara para pintar o anel: o `modelo_id` do card (é o valor do
 *  deep-link `?focoModelo=`) ou, numa vaga sem card, `"vaga:" + id do slot`. Vaga ainda não salva (sem `id`) não tem chave.
 *  ⚠️ NÃO é a `chaveSlot` (índices) do Sheet, que serve a seleção/recolhimento dos cards. */
export function chaveFocoSlot(slot: PtSlot): string | null {
  return slot.modelo_id ?? (slot.id ? `vaga:${slot.id}` : null);
}

/** Item da lupa dentro da coleção aberta: `id` = `chave` (único na lista) + em qual sub da árvore o slot está. */
export type ItemLupaArvore = ItemLupa & { subIndex: number; chave: string };

/**
 * Itens da lupa de dentro do Sheet (zero consulta nova — tudo vem da árvore já carregada). Cards entram com nome e REF;
 * vaga sem card entra só se tiver NOME (casa só por ele, sem REF, selo "Vaga"). Vaga sem `id` (ainda não salva) e vaga sem
 * nome (o Modo Plano nem a mostra: vira o "+") ficam de fora — focar nelas não teria o que mostrar.
 * `reprovados` = modelo_ids reprovados (selo "Reprovado"; a vaga reprovada à mão vem do `status` dela).
 */
export function itensLupaDaArvore(
  arvore: PtArvore,
  reprovados: ReadonlySet<string>,
  nomeSub: (sub: PtSub) => string | null,
): ItemLupaArvore[] {
  const out: ItemLupaArvore[] = [];
  arvore.subcolecoes.forEach((sub, subIndex) => {
    const nomeDaSub = nomeSub(sub) ?? null;
    for (const ln of sub.linhas) {
      for (const slot of ln.slots) {
        const chave = chaveFocoSlot(slot);
        if (!chave) continue;
        if (slot.modelo_id) {
          out.push({
            id: chave, chave, subIndex, nome: slot.nome ?? null, ref: slot.ref ?? null, sub: nomeDaSub,
            reprovado: reprovados.has(slot.modelo_id),
          });
          continue;
        }
        const nome = slot.nome?.trim();
        if (!nome) continue;
        out.push({ id: chave, chave, subIndex, nome, ref: null, sub: nomeDaSub, vaga: true, reprovado: slot.status === "reprovado" });
      }
    }
  });
  return out;
}

export type FiltroSolto = "status" | "linha" | "categoria";
const ORDEM_FILTROS: readonly FiltroSolto[] = ["status", "linha", "categoria"];
/** Os nomes que a pessoa vê no painel de filtros do canvas (`montarFiltrosPlanTecido`). */
const ROTULO_FILTRO: Record<FiltroSolto, string> = { status: "Status", linha: "Linha", categoria: "Categoria de tecido" };

/**
 * Quais filtros de EXIBIÇÃO do canvas esconderiam este card agora (mesmos predicados do Modo Plano: `slotPassaFiltroStatus`,
 * `slotPassaFiltroLinha` e o conjunto de categorias de tecido). Só esses são soltos ao escolher o resultado — os que não
 * escondem ficam como a pessoa deixou. `reprovado` = o card está reprovado (a vaga usa o próprio `status`).
 */
export function filtrosQueEscondem(
  slot: PtSlot,
  f: {
    filtroStatus: "todos" | "sem_reprovado";
    filtroLinhas: ReadonlySet<string | null>;
    catFilters: ReadonlySet<string | null>;
    reprovado: boolean;
  },
): FiltroSolto[] {
  const out: FiltroSolto[] = [];
  if (!slotPassaFiltroStatus(slot, f.reprovado, f.filtroStatus)) out.push("status");
  if (!slotPassaFiltroLinha(slot, f.filtroLinhas)) out.push("linha");
  if (f.catFilters.size > 0 && !f.catFilters.has(slot.categoria_tecido_id ?? null)) out.push("categoria");
  return out;
}

/** Aviso (toast) de quais filtros foram soltos para mostrar o card. Lista vazia → "" (nada a avisar). */
export function textoFiltrosSoltos(soltos: readonly FiltroSolto[]): string {
  const nomes = ORDEM_FILTROS.filter((k) => soltos.includes(k)).map((k) => ROTULO_FILTRO[k]);
  if (nomes.length === 0) return "";
  if (nomes.length === 1) return `Filtro de ${nomes[0]} solto para mostrar o card`;
  const ultimo = nomes[nomes.length - 1];
  return `Filtros de ${nomes.slice(0, -1).join(", ")} e ${ultimo} soltos para mostrar o card`;
}

/** Índice (em `arvore.subcolecoes`) da sub que contém o alvo, ou -1. */
export function subIndexDoSlot(arvore: PtArvore, chave: string): number {
  return arvore.subcolecoes.findIndex((sub) => sub.linhas.some((ln) => ln.slots.some((s) => chaveFocoSlot(s) === chave)));
}

/**
 * Ao focar um card no Modo Plano, só a faixa dele fica aberta: devolve o nome dessa faixa e o conjunto das OUTRAS (a
 * recolher). A faixa do foco NUNCA entra em `outras`, mesmo que outro card divida o nome. `null` = o alvo não está nesta sub.
 * `nomeDaFaixa` = o nome de tecido do slot (mesma regra do agrupamento do Modo Plano).
 */
export function faixasOutras(
  sub: PtSub,
  chave: string,
  nomeDaFaixa: (slot: PtSlot) => string,
): { nomeFoco: string; outras: Set<string> } | null {
  let nomeFoco: string | null = null;
  const outras = new Set<string>();
  for (const ln of sub.linhas) {
    for (const s of ln.slots) {
      const nome = nomeDaFaixa(s);
      if (chaveFocoSlot(s) === chave) nomeFoco = nome;
      else outras.add(nome);
    }
  }
  if (nomeFoco === null) return null;
  outras.delete(nomeFoco);
  return { nomeFoco, outras };
}
