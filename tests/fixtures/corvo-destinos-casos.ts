/**
 * FIXTURES do corvo (Fase 1, T1) — destinos possíveis de um card (`destinosDoCorvo`).
 * Reusa o board/requisitos de `kanban-auto-casos.ts` (anti-drift: o corvo lê a MESMA conta do quadro):
 *   entrada · a{x} · b{y} · stand_by · c{z} · reprovado · d{w}   (stand_by/reprovado = manuais; entrada = piso sem requisito, que NUNCA é "mover à mão").
 * Cada `esperado` foi conferido contra `destinoDrop`/`faltandoPara` (chave ligada) e `podeEntrarHoje` (desligada) — ver
 * os comentários de cada caso. Usado por `tests/unit/corvo-destinos.test.ts` (e reaproveitável pelas T2/T5).
 */
import type { AcaoDrop, KanbanAutoConfig, ModeloKanban } from "@/lib/kanban-auto";
import { normalizarTransicoes } from "@/lib/corvo/transicoes";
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
    // destinoDrop: entrada/a/b ⇒ `soltar` com status `b` (devolve o card ao alvo b; faltando []), c ⇒ falta z, d ⇒ falta z,w, reprovado ⇒ fixar.
    // [I-2] soltar sobre `a` ou sobre `b` pousa nas DUAS em `b` ⇒ UM destino só, a coluna de pouso `b` (★ e texto valem para ela): o corvo
    // não oferece "Etapa A", que não é onde o card vai parar. A `entrada` (soltar → b) some junto e nunca é "mover à mão" (decisão 18/dez).
    nome: "3. [RF-1][I-2] ligada, card fixado em stand_by: soltar em a e em b pousam em b ⇒ UM destino b{} (★), c{z}, d{z,w}",
    cfg: {}, cond: { x: true, y: true }, status: "stand_by",
    esperado: {
      seguir: [s("b", [], "soltar"), s("c", ["z"], "bloquear_faltando"), s("d", ["z", "w"], "bloquear_faltando")],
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
    // [RF-1] Fase 2 (corvo-transicoes): a loja marcou só uma coluna que depois foi renomeada/removida (`zzz`). O valor entra no corvo PELA
    // `normalizarTransicoes` (como `transicoesDoModelo` faz): a lista 100% órfã some = "sem configuração" = a regra padrão. É o mesmo card
    // do caso 2 (card em a, x cumprido) e o resultado é o MESMO dele. Sem a normalização o corvo ficaria sem destino algum (teste dedicado).
    nome: "6c. [RF-1] transicoes {a:[zzz]} (100% órfã) normalizada: vira 'sem configuração' e cai na regra padrão (igual ao caso 2)",
    cfg: {}, cond: { x: true }, status: "a", transicoes: normalizarTransicoes({ a: ["zzz"] }, BOARD_CORVO.map((c) => c.key)),
    esperado: {
      seguir: [s("b", ["y"], "bloquear_faltando"), s("c", ["y", "z"], "bloquear_faltando"), s("d", ["y", "z", "w"], "bloquear_faltando")],
      manuais: ["stand_by", "reprovado"],
    },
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
  {
    // [I-1b] card numa automática DEPOIS de uma manual (stand_by está ATRÁS de c): as manuais valem "onde quer que estejam" (§5.1).
    nome: "8. ligada, x/y/z cumpridos, card em c: stand_by (atrás) e reprovado seguem como manuais; seguir d{w}",
    cfg: {}, cond: { x: true, y: true, z: true }, status: "c",
    esperado: { seguir: [s("d", ["w"], "bloquear_faltando")], manuais: ["stand_by", "reprovado"] },
  },
  {
    // [I-1b] card na ÚLTIMA automática: nada à frente que exija requisito; só as manuais (e ★ não existe).
    nome: "8b. ligada, tudo cumprido, card em d: seguir vazio (sem ★), manuais stand_by/reprovado",
    cfg: {}, cond: { x: true, y: true, z: true, w: true }, status: "d",
    esperado: { seguir: [], manuais: ["stand_by", "reprovado"] },
  },
  {
    // [I-1a] ordenação/★ REAL (chave desligada): a exceção de `d` tira x,y,z da cascata dele ⇒ d{W} falta 1, menos que b{X,Y} e c{X,Y,Z}.
    // Ordem esperada: menos falta primeiro, empate na ordem do fluxo — a{X}★, d{W}, b{X,Y}, c{X,Y,Z} (sem o sort sairia a, b, c, d).
    nome: "9. desligada com exceção em d: seguir ordenado por quanto falta — a{x}★, d{w}, b{x,y}, c{x,y,z}",
    cfg: { kanban_automatico: false, kanban_requisitos: REQS_REAIS, kanban_requisitos_excecoes: { d: [X, Y, Z] } }, cond: {}, status: "entrada",
    esperado: {
      seguir: [s("a", [X], "bloquear_faltando"), s("d", [W], "bloquear_faltando"), s("b", [X, Y], "bloquear_faltando"), s("c", [X, Y, Z], "bloquear_faltando")],
      manuais: ["stand_by", "reprovado"],
    },
  },
  {
    // [I-1a+c] COMPRADO com a chave DESLIGADA: fluxo = board ∩ [entrada,b,c,d] e requisitos PRÓPRIOS da revenda, SEM cascata (b{X,Y}, c{Z}, d{W});
    // o interno (REQS_REAIS) daria c{X,Y,Z} e d{X,Y,Z,W} — `origem` tem de chegar ao `podeEntrarHoje`. ★ em c (falta 1), não em b (falta 2).
    nome: "10. comprado, chave desligada: requisitos próprios da revenda, ★ em c{z}, depois d{w}, b{x,y}; a/stand_by/reprovado fora do fluxo",
    cfg: { kanban_automatico: false, kanban_requisitos: REQS_REAIS, revenda_kanban_colunas: ["entrada", "b", "c", "d"], revenda_kanban_requisitos: { b: [X, Y], c: [Z], d: [W] } },
    cond: {}, status: "entrada",
    esperado: {
      seguir: [s("c", [Z], "bloquear_faltando"), s("d", [W], "bloquear_faltando"), s("b", [X, Y], "bloquear_faltando")],
      manuais: [],
    },
  },
  {
    // [I-2] `transicoes` NÃO lista a coluna de pouso (b): soltar sobre `a` pousaria em b, fora da config ⇒ o destino `a` some (oferecer `a`
    // mentiria; oferecer `b` furaria a config). Só `c` fica.
    nome: "11. [I-2] card fixado em stand_by, transicoes {stand_by:[a,c]}: a pousaria em b (fora da lista) ⇒ some; seguir c{z}",
    cfg: {}, cond: { x: true, y: true }, status: "stand_by", transicoes: { stand_by: ["a", "c"] },
    esperado: { seguir: [s("c", ["z"], "bloquear_faltando")], manuais: [] },
  },
  {
    // [I-2] com `b` permitido, soltar sobre `a` e sobre `b` voltam a ser UM destino (b), ★ nele.
    nome: "11b. [I-2] card fixado em stand_by, transicoes {stand_by:[a,b,c]}: a e b pousam em b ⇒ um destino b{}★; c{z}",
    cfg: {}, cond: { x: true, y: true }, status: "stand_by", transicoes: { stand_by: ["a", "b", "c"] },
    esperado: { seguir: [s("b", [], "soltar"), s("c", ["z"], "bloquear_faltando")], manuais: [] },
  },
];

