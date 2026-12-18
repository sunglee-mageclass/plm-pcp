/**
 * FIXTURES do corvo (Fase 1, T1) — destinos possíveis de um card (`destinosDoCorvo`).
 * Reusa o board/requisitos de `kanban-auto-casos.ts` (anti-drift: o corvo lê a MESMA conta do quadro):
 *   entrada · a{x} · b{y} · stand_by · c{z} · reprovado · d{w}   (stand_by/reprovado = manuais; entrada = piso sem requisito, que NUNCA é "mover à mão").
 * Cada `esperado` foi conferido contra `destinoDrop`/`faltandoPara` (chave ligada) e `podeEntrarHoje` (desligada) — ver
 * os comentários de cada caso. Usado por `tests/unit/corvo-destinos.test.ts` (e reaproveitável pelas T2/T5).
 */
import type { AcaoDrop, KanbanAutoConfig, ModeloKanban } from "@/lib/kanban-auto";
import { REQS_A } from "./kanban-auto-casos";

export type CasoDestinos = {
  nome: string;
  cfg: Partial<KanbanAutoConfig>;
  cond: Record<string, boolean>;
  status: string | null;
  /** `kanban_transicoes` (Fase 2 liga o fio; a Fase 1 passa `{}`). */
  transicoes?: Record<string, string[]>;
  /** Padrão: "revenda" quando `cfg.revenda_kanban_colunas` tem itens, senão interno (null). */
  origem?: string | null;
  esperado: { seguir: { key: string; faltando: string[]; acao: AcaoDrop }[]; manuais: string[] };
};

/** Board do exemplo com rótulos (as keys são as de `FLUXO_A`). */
export const BOARD_CORVO: { key: string; label: string }[] = [
  { key: "entrada", label: "Entrada" },
  { key: "a", label: "Etapa A" },
  { key: "b", label: "Etapa B" },
  { key: "stand_by", label: "Stand By" },
  { key: "c", label: "Etapa C" },
  { key: "reprovado", label: "Reprovado" },
  { key: "d", label: "Etapa D" },
];

/** Config da loja do exemplo: chave LIGADA, board `BOARD_CORVO`, requisitos `REQS_A`; `over` sobrescreve. */
export function cfgCorvo(over: Partial<KanbanAutoConfig> = {}): KanbanAutoConfig {
  return {
    kanban_automatico: true,
    status_kanban: BOARD_CORVO,
    kanban_requisitos: REQS_A,
    kanban_requisitos_excecoes: {},
    revenda_kanban_colunas: [],
    revenda_kanban_requisitos: {},
    ...over,
  };
}

/** O modelo (Ordem de Criação enviada, não lançado) de um caso. */
export function modeloDoCaso(c: Pick<CasoDestinos, "cfg" | "status" | "origem">): ModeloKanban {
  const comprado = (c.cfg.revenda_kanban_colunas?.length ?? 0) > 0;
  return {
    origem: c.origem !== undefined ? c.origem : comprado ? "revenda" : null,
    status_desenvolvimento: c.status,
    ordem_criacao_enviada: true,
    lancado: false,
  };
}

const s = (key: string, faltando: string[], acao: AcaoDrop) => ({ key, faltando, acao });

// Chave DESLIGADA: `podeEntrarHoje` devolve as `Condicao` do CATÁLOGO (`requisitosOk` descarta chave que não está em `CONDICAO_BY_KEY`),
// então os casos "desligada" usam 4 condições REAIS no lugar de x/y/z/w (a chave ligada não consulta o catálogo e segue com x/y/z/w).
const X = "categoria_definida";
const Y = "estilista_definido";
const Z = "colecao_preenchida";
const W = "data_aprovacao";
const REQS_REAIS: Record<string, string[]> = { a: [X], b: [Y], c: [Z], d: [W] };

export const CASOS_DESTINOS: CasoDestinos[] = [
  {
    // atual = entrada (manual) ⇒ todas as outras; nenhuma cumprida ⇒ cada uma falta a cascata até ela (faltandoPara).
    nome: "1. ligada, nada cumprido, card na entrada: seguir a..d (★ em a), manuais stand_by/reprovado",
    cfg: {}, cond: {}, status: "entrada",
    esperado: {
      seguir: [s("a", ["x"], "bloquear_faltando"), s("b", ["x", "y"], "bloquear_faltando"), s("c", ["x", "y", "z"], "bloquear_faltando"), s("d", ["x", "y", "z", "w"], "bloquear_faltando")],
      manuais: ["stand_by", "reprovado"],
    },
  },
  {
    // atual = a (automática): à frente (b, stand_by, c, reprovado, d) + manuais. A `entrada` nunca é "mover à mão" (e o quadro a
    // recusaria: bloquear_ja_cumprida, o card já passou dela) ⇒ fora dos dois grupos.
    nome: "2. ligada, x cumprido, card em a: a some (atual), entrada some (quadro recusa), seguir b{y} c d",
    cfg: {}, cond: { x: true }, status: "a",
    esperado: {
      seguir: [s("b", ["y"], "bloquear_faltando"), s("c", ["y", "z"], "bloquear_faltando"), s("d", ["y", "z", "w"], "bloquear_faltando")],
      manuais: ["stand_by", "reprovado"],
    },
  },
  {
    // [RF-1] card FIXADO em coluna manual (stand_by) com a chave ligada: statusDerivado.fixado=true, alvo=b. Sem `transicoes`,
    // atual manual ⇒ todas as colunas do fluxo menos stand_by (contadas pela posição do card, não pela entrada).
    // destinoDrop: entrada/a/b ⇒ `soltar` (devolve o card ao alvo b; faltando []), c ⇒ falta z, d ⇒ falta z,w, reprovado ⇒ fixar.
    // A `entrada` (soltar) é a única que NÃO aparece: é o piso, não uma saída lateral (decisão do coordenador, 18/dez).
    // `soltar` FICA em "seguir" (a, b) com faltando [] — o corvo diz "pode soltar", nunca "faltam 0". ★ em a (empate: ordem do fluxo).
    nome: "3. [RF-1] ligada, card fixado em stand_by: a/b ficam com soltar e faltando [], c{z}, d{z,w}; entrada fora dos manuais",
    cfg: {}, cond: { x: true, y: true }, status: "stand_by",
    esperado: {
      seguir: [s("a", [], "soltar"), s("b", [], "soltar"), s("c", ["z"], "bloquear_faltando"), s("d", ["z", "w"], "bloquear_faltando")],
      manuais: ["reprovado"],
    },
  },
  {
    // [RF-2] (caso do brief) atual = b: a coluna `a` está ATRÁS e é automática ⇒ nem chega a ser candidata (e o quadro daria
    // bloquear_ja_cumprida). entrada ⇒ bloquear_ja_cumprida ⇒ fora.
    nome: "4. [RF-2] ligada, x e y cumpridos, card em b: nada atrás aparece; seguir c{z}, d{z,w}",
    cfg: {}, cond: { x: true, y: true }, status: "b",
    esperado: {
      seguir: [s("c", ["z"], "bloquear_faltando"), s("d", ["z", "w"], "bloquear_faltando")],
      manuais: ["stand_by", "reprovado"],
    },
  },
  {
    // [RF-2] o filtro de verdade: card ATRASADO em `a` com TUDO cumprido (derivada = d). b e c estão à frente de `a`, mas o
    // quadro as recusa (bloquear_ja_cumprida: idxPara < idxAlvo, card não fixado) ⇒ SAEM; entrada idem. Só d (soltar) fica.
    nome: "4b. [RF-2] ligada, tudo cumprido, card atrasado em a: b/c/entrada (bloquear_ja_cumprida) saem; só d{} soltar",
    cfg: {}, cond: { x: true, y: true, z: true, w: true }, status: "a",
    esperado: { seguir: [s("d", [], "soltar")], manuais: ["stand_by", "reprovado"] },
  },
  {
    // chave DESLIGADA: a conta é o `podeEntrar` de hoje (cascata): b{Y}, stand_by{Y}, c{Y,Z}, reprovado{Y,Z}, d{Y,Z,W}; a entrada (livre) não é listada.
    nome: "5. desligada, 1º requisito cumprido, card em a: seguir b{y} c{y,z} d{y,z,w} via podeEntrarHoje",
    cfg: { kanban_automatico: false, kanban_requisitos: REQS_REAIS }, cond: { [X]: true }, status: "a",
    esperado: {
      seguir: [s("b", [Y], "bloquear_faltando"), s("c", [Y, Z], "bloquear_faltando"), s("d", [Y, Z, W], "bloquear_faltando")],
      manuais: ["stand_by", "reprovado"],
    },
  },
  {
    // desligada + card parado em coluna manual: todas as colunas menos a atual; a/b já cumpridas ⇒ `fixar` com faltando [] (espelho de opcoesMoverHoje).
    nome: "5b. desligada, card em stand_by: a/b liberadas (fixar, faltando []), c{z}, d{z,w}",
    cfg: { kanban_automatico: false, kanban_requisitos: REQS_REAIS }, cond: { [X]: true, [Y]: true }, status: "stand_by",
    esperado: {
      seguir: [s("a", [], "fixar"), s("b", [], "fixar"), s("c", [Z], "bloquear_faltando"), s("d", [Z, W], "bloquear_faltando")],
      manuais: ["reprovado"],
    },
  },
  {
    // `kanban_transicoes[a] = [c, stand_by]` vence a regra padrão: só essas (na ordem do fluxo); stand_by é manual.
    nome: "6. transicoes {a:[c,stand_by]}, card em a: seguir c{y,z}, manuais stand_by",
    cfg: {}, cond: { x: true }, status: "a", transicoes: { a: ["c", "stand_by"] },
    esperado: { seguir: [s("c", ["y", "z"], "bloquear_faltando")], manuais: ["stand_by"] },
  },
  {
    // coluna que não existe no board ("zzz") listada nas transições é ignorada; b fica.
    nome: "6b. transicoes com coluna fora do fluxo: zzz é ignorada",
    cfg: {}, cond: { x: true }, status: "a", transicoes: { a: ["zzz", "b"] },
    esperado: { seguir: [s("b", ["y"], "bloquear_faltando")], manuais: [] },
  },
  {
    // comprado: fluxo = board ∩ revenda_kanban_colunas (entrada, b, d) e requisitos PRÓPRIOS da revenda (b{y}, d{w}); sem exceções.
    nome: "7. comprado com revenda_kanban_colunas [entrada,b,d]: só essas (b{y}, d{y,w})",
    cfg: { revenda_kanban_colunas: ["entrada", "b", "d"], revenda_kanban_requisitos: { b: ["y"], d: ["w"] } }, cond: {}, status: "entrada",
    esperado: { seguir: [s("b", ["y"], "bloquear_faltando"), s("d", ["y", "w"], "bloquear_faltando")], manuais: [] },
  },
  {
    // o status efetivo do card (coluna do board) pode não existir no fluxo reduzido do comprado: não quebra — todas menos a atual.
    nome: "7b. comprado, atual fora do fluxo reduzido (a): lista o fluxo todo menos a entrada (piso)",
    cfg: { revenda_kanban_colunas: ["entrada", "b", "d"], revenda_kanban_requisitos: { b: ["y"], d: ["w"] } }, cond: {}, status: "a",
    esperado: { seguir: [s("b", ["y"], "bloquear_faltando"), s("d", ["y", "w"], "bloquear_faltando")], manuais: [] },
  },
];

