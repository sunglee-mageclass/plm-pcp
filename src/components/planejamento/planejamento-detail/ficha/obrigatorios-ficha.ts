/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a, Task 9) — a PRÉVIA do Salvar do Sheet e as faltas dos envios (Explosão/PCP). PURO: zero React, zero Supabase.
 *
 * ⚠️ É uma PRÉVIA, não a regra: quem decide é SEMPRE o banco (`_obrig_antes`/`_obrig_depois`, migrations 995000+). A prévia só poupa a ida ao servidor e o rascunho
 * continua intacto. Por isso ela NUNCA pode ser mais apertada que o banco (recusar o que o banco aceitaria fere a regra global das prévias): na dúvida, deixa passar.
 *  • "Mesma conta do banco" (texto vivo de `_avaliar_condicoes_kanban_core`, relido na Task 9): modelista/piloteiro contam a linha da equipe pelo TIPO, mesmo sem colaborador;
 *    `tecido_com_variante` só conta linha de `tipo = 'tecido'` com variante; `aviamento_definido` exige `aviamento_id`; `grade_preenchida` = soma de `grade_total` > 0;
 *    `servico_mo_preenchido` = ao menos uma linha de M.O. com valor > 0; `insumo_definido` = ao menos uma linha de insumo (com o insumo escolhido).
 *  • Condição que o cliente NÃO sabe calcular (`COND_INDETERMINADAS`): se uma unidade dela mudou neste Salvar, vale como CUMPRIDA (otimista) e o banco decide.
 *  • Decisão por unidade: a condição só é recalculada pelo rascunho quando uma unidade dela MUDOU neste Salvar; senão vale o valor salvo (`condSalva`).
 *
 * Fonte das regras: `src/lib/obrigatorios/` (catálogo, régua, veredito). Testes: tests/unit/obrigatorios-ficha.test.ts e envio-explosao-obrigatorios.test.ts.
 */
import { montarAviamentosPayload, montarTecidosPayload, type EstadoBom } from "./ficha-calc";
import type { AviamentoRow, GradeRow, ModeloEtiquetaRow, TecidoBlock } from "@/components/desenvolvimento/modelo-detail/types";
import type { Draft } from "@/components/planejamento/modelo-shared";
import { normalizarDraftSalvo } from "@/components/planejamento/planejamento-detail/helpers";
import { normalizarColaboradores, type LinhaColaborador } from "@/lib/equipe/colaboradores";
import { entradaParaDerivacao, type KanbanAutoConfig } from "@/lib/kanban-auto";
import { moLinhasEqual, type MoLinha } from "@/lib/mao-obra";
import { OBRIG_CALCULADAS_NO_SERVIDOR, OBRIG_DERIVADAS, OBRIG_ROTULO, OBRIG_UNIDADES, condicoesDaUnidade } from "@/lib/obrigatorios/catalogo";
import { faltasDoErro, rotulosDasFaltas } from "@/lib/obrigatorios/erro";
import { exigidosNaPosicao, faltasDoEnvio, fluxoDaOrigem, veredito, type ObrigConfig } from "@/lib/obrigatorios/regra";
import { posicaoEnvioParaObrig, posicaoParaObrig, type ModeloObrig } from "@/lib/obrigatorios/saida-kanban";

export type EntradaPrevisao = {
  /** `exigidosNaPosicao` com `posicaoParaObrig` do card SALVO (nos botões de envio: `posicaoEnvioParaObrig`). */
  exigidos: string[];
  /** `avaliar_condicoes_kanban` do card (o estado SALVO). */
  condSalva: Record<string, boolean>;
  /** O cabeçalho que o Salvar vai mandar (ou, na prévia ao vivo do aviso, o rascunho). */
  header: Record<string, unknown>;
  /** O cabeçalho carregado do servidor (a base do merge). */
  base: Record<string, unknown>;
  /** O que este Salvar REGRAVA E mudou (um bloco regravado igual ao do servidor não conta como mudança). */
  blocos: { tecidos?: boolean; aviamentos?: boolean; insumos?: boolean; grade?: boolean; colaboradores?: boolean; mo?: boolean };
  /** Contagens do rascunho (o que o banco enxergaria depois da gravação). */
  rascunho: { aviamentos: number; insumos: number; tecidosComCor: number; gradeTotal: number; modelistas: number; piloteiros: number; moComValor: number };
  /** Card comprado (revenda/importado): o preço é derivado no servidor — o cabeçalho nunca o grava. */
  comprado: boolean;
  /**
   * Deploy E, Task 9B: o Salvar do card comprado leva o preço no `_preco` de `salvar_card_comprado_com_preco` (preço e card na MESMA transação, o preço gravado ANTES de o núcleo julgar). Cada canal que
   * vai no `_preco` (varejo = `preco_venda`, atacado = `preco_atacado`) conta como CUMPRIDO — o valor final é derivado no servidor (markup, fixo), o cliente não o calcula; na dúvida a prévia deixa passar.
   * NÃO vira unidade mudada: o núcleo fotografa o "antes" depois do preço, então um Salvar só de preço continua passando. Sem isto (ausente/false) o preço do cabeçalho do comprado nunca cumpre nada.
   */
  precoNoSalvar?: { venda: boolean; atacado: boolean };
  /**
   * O BOM grava neste Salvar e NÃO dá para saber quais blocos mudaram (sem referência, ou referência ilegível): as condições das tabelas ficariam com o valor SALVO e a prévia poderia recusar o que o banco
   * aceita (ex.: o 1º aviamento + outra mudança). Com `incerto` a prévia NÃO decide: `preverSalvar` devolve `[]` e o banco julga.
   */
  incerto?: boolean;
};

/** As condições que o cliente NÃO sabe calcular: o banco as deriva (fornecedor do Tecido 1, grade × cores do Tecido 1, tecidos planejados) ou, no card comprado, as grava por outro passo (preço). */
export const COND_INDETERMINADAS: readonly string[] = [
  "fornecedor_definido", "grade_todas_variantes", "tecido_planejado", "preco_venda_preenchido", "preco_atacado_preenchido",
  // as 4 da Integração (999600): o servidor as calcula (SKU, custo previsto, cadastro da cor); a tela nunca decide por elas num rascunho
  ...OBRIG_CALCULADAS_NO_SERVIDOR,
];
const INDET_SO_COMPRADO: ReadonlySet<string> = new Set(["preco_venda_preenchido", "preco_atacado_preenchido"]);
const PRECO_DERIVADO_NO_COMPRADO: ReadonlySet<string> = new Set(["preco_venda", "preco_atacado"]);

// ── a comparação "por diferença normalizada" ─────────────────────────────────────────────────────────────────────────────────────────
/** Valor canônico para comparar: null/undefined/''/só-espaço/lista vazia/objeto vazio = null; texto aparado; objeto com as chaves em ordem. */
function canon(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") {
    const t = v.trim();
    return t === "" ? null : t;
  }
  if (Array.isArray(v)) return v.length === 0 ? null : v.map(canon);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const ks = Object.keys(o).sort();
    return ks.length === 0 ? null : Object.fromEntries(ks.map((k) => [k, canon(o[k])]));
  }
  return v;
}
const igual = (a: unknown, b: unknown): boolean => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/**
 * Do cabeçalho do Salvar, SÓ as chaves cujo valor (normalizado) difere do da base. A base passa pelas MESMAS regras do payload (`normalizarDraftSalvo`: texto aparado, medidas
 * nas casas da coluna, `0`/vazio) — um valor legado que o Salvar só canoniza (NCM antigo, medida de 3 casas, `tecidos_planejados` em outro texto) não é "mudança".
 */
export function headerSoMudancas(header: Record<string, unknown>, base: Record<string, unknown>): Record<string, unknown> {
  const cb = normalizarDraftSalvo((base ?? {}) as unknown as Draft, true) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(header ?? {})) if (!igual(header[k], cb[k])) out[k] = header[k];
  return out;
}

const TAB: Record<keyof EntradaPrevisao["blocos"], string> = {
  tecidos: "tab:modelo_tecidos", aviamentos: "tab:modelo_aviamentos", insumos: "tab:modelo_etiquetas",
  grade: "tab:modelo_grades", colaboradores: "tab:modelo_colaboradores", mo: "tab:modelo_servico_mo",
};

/** As unidades de dado que ESTE Salvar muda: `col:<coluna>` pelas chaves do cabeçalho que diferem da base (preço do card comprado fica de fora) + `tab:*` dos blocos. */
export function unidadesDoSalvar(e: EntradaPrevisao): string[] {
  const out = new Set<string>();
  for (const k of Object.keys(headerSoMudancas(e.header, e.base))) {
    if (e.comprado && PRECO_DERIVADO_NO_COMPRADO.has(k)) continue;
    // O banco só fotografa as colunas que o catálogo conhece (`_obrig_retrato` lê `_obrig_unidades()`): uma chave do cabeçalho fora dele (campo do rascunho que não é coluna, ou
    // coluna sem papel nos obrigatórios) NÃO é "mudança" para ele — contá-la aqui deixaria a prévia mais apertada que o banco.
    if (Object.prototype.hasOwnProperty.call(OBRIG_UNIDADES, `col:${k}`)) out.add(`col:${k}`);
  }
  for (const b of Object.keys(TAB) as (keyof typeof TAB)[]) if (e.blocos[b]) out.add(TAB[b]);
  return [...out];
}

// ── as condições decididas pelo rascunho (a mesma conta do banco) ────────────────────────────────────────────────────────────────────
const txt = (v: unknown): boolean => typeof v === "string" && v.trim() !== "";
const pos = (v: unknown): boolean => Number(v) > 0;
const temId = (v: unknown): boolean => v !== null && v !== undefined && v !== "";
const temItens = (v: unknown): boolean => Array.isArray(v) && v.length > 0;
const naoVazioCru = (v: unknown): boolean => typeof v === "string" && v !== ""; // `coalesce(col,'') <> ''` (sem aparar)

type Cabecalho = Record<string, unknown>;
/** Condições de COLUNA de `modelos`: calculadas do cabeçalho que ficará gravado. */
const DECIDE_COL: Record<string, (m: Cabecalho) => boolean> = {
  categoria_definida: (m) => temId(m.categoria_principal_id),
  subcategoria1_definida: (m) => temId(m.subcategoria1_id),
  subcategoria2_definida: (m) => temId(m.subcategoria2_id),
  estilista_definido: (m) => temId(m.estilista_id),
  linha_definida: (m) => temId(m.linha_id),
  colecao_preenchida: (m) => txt(m.colecao) || temId(m.colecao_id),
  subcolecao_preenchida: (m) => txt(m.subcolecao),
  lancamento_semana_preenchido: (m) => txt(m.semana),
  mes_definido: (m) => temId(m.mes_id),
  ano_definido: (m) => temId(m.ano_id),
  ncm_preenchido: (m) => txt(m.ncm),
  titulo_pagina_preenchido: (m) => txt(m.titulo_pagina),
  keywords_preenchidas: (m) => txt(m.keywords),
  descricao_produto_preenchida: (m) => txt(m.descricao_produto),
  peso_preenchido: (m) => pos(m.peso_kg),
  dimensoes_preenchidas: (m) => pos(m.comprimento_cm) && pos(m.largura_cm) && pos(m.altura_cm),
  preco_venda_preenchido: (m) => pos(m.preco_venda),
  preco_atacado_preenchido: (m) => pos(m.preco_atacado),
  preco_anterior_preenchido: (m) => pos(m.preco_anterior),
  data_lancamento_preenchida: (m) => temId(m.data_lancamento),
  data_lancamento_real_preenchida: (m) => temId(m.data_lancamento_real),
  molde_preenchido: (m) => txt(m.molde),
  data_desenho_tecnico: (m) => temId(m.data_desenho_tecnico),
  data_aprovacao: (m) => temId(m.data_aprovacao),
  anexo_croqui: (m) => naoVazioCru(m.croqui_url),
  desenho_tecnico_anexado: (m) => naoVazioCru(m.desenho_tecnico_url),
  anexo_modelo: (m) => temItens(m.fotos_modelo),
  fotos_referencia_anexadas: (m) => temItens(m.fotos_referencia),
  ficha_medida_anexada: (m) => naoVazioCru(m.ficha_medida_url),
};
/** Condições de TABELA FILHA: a unidade `tab:*` que as decide e a conta pelas contagens do rascunho. */
const DECIDE_TAB: Record<string, { tab: string; fn: (r: EntradaPrevisao["rascunho"]) => boolean }> = {
  aviamento_definido: { tab: TAB.aviamentos, fn: (r) => r.aviamentos > 0 },
  insumo_definido: { tab: TAB.insumos, fn: (r) => r.insumos > 0 },
  tecido_com_variante: { tab: TAB.tecidos, fn: (r) => r.tecidosComCor > 0 },
  grade_preenchida: { tab: TAB.grade, fn: (r) => r.gradeTotal > 0 },
  modelista_definido: { tab: TAB.colaboradores, fn: (r) => r.modelistas > 0 },
  piloteiro_definido: { tab: TAB.colaboradores, fn: (r) => r.piloteiros > 0 },
  servico_mo_preenchido: { tab: TAB.mo, fn: (r) => r.moComValor > 0 },
};

/** As condições DEPOIS do Salvar + quais delas o RASCUNHO recalculou (unidade tocada) — as indeterminadas não entram em `recalculadas`: o cliente não as decide. */
function calcularCondicoes(e: EntradaPrevisao): { depois: Record<string, boolean>; recalculadas: string[] } {
  const un = unidadesDoSalvar(e);
  const tocada = (c: string): boolean => un.some((u) => condicoesDaUnidade(u).includes(c));
  const depois: Record<string, boolean> = { ...e.condSalva };
  const recalculadas: string[] = [];
  const merged: Cabecalho = { ...e.base, ...e.header };
  for (const [c, fn] of Object.entries(DECIDE_COL)) {
    if (e.comprado && INDET_SO_COMPRADO.has(c)) continue;
    if (tocada(c)) {
      depois[c] = fn(merged);
      recalculadas.push(c);
    }
  }
  for (const [c, d] of Object.entries(DECIDE_TAB)) {
    if (un.includes(d.tab)) {
      depois[c] = d.fn(e.rascunho);
      recalculadas.push(c);
    }
  }
  for (const c of COND_INDETERMINADAS) {
    if (INDET_SO_COMPRADO.has(c) && !e.comprado) continue;
    if (tocada(c)) depois[c] = true;
  }
  // Preço do comprado que vai no `_preco` (gravado antes do núcleo julgar): o canal conta como cumprido, sem ser "mudança de dado" (ver `precoNoSalvar`).
  if (e.comprado && e.precoNoSalvar?.venda) depois.preco_venda_preenchido = true;
  if (e.comprado && e.precoNoSalvar?.atacado) depois.preco_atacado_preenchido = true;
  return { depois, recalculadas };
}

/**
 * As condições DEPOIS do Salvar: `condSalva` sobreposta (1) pelas que o rascunho decide, quando uma unidade delas mudou, e (2) pelas indeterminadas tocadas (cumpridas, otimista).
 * Card comprado: o preço nunca vem do cabeçalho (derivado no servidor); as de preço são indeterminadas.
 */
export function condicoesDepois(e: EntradaPrevisao): Record<string, boolean> {
  return calcularCondicoes(e).depois;
}

/** As condições que o RASCUNHO decide neste momento (uma unidade delas difere do card salvo). O que não está aqui vale o que o card salvo diz — e esse valor pode estar velho. */
export function condicoesRecalculadas(e: EntradaPrevisao): string[] {
  return calcularCondicoes(e).recalculadas;
}

/** A prévia do Salvar: os campos exigidos que ficariam vazios e RECUSAM a gravação (na ordem do catálogo). `[]` = pode salvar. */
export function preverSalvar(e: EntradaPrevisao): string[] {
  if (e.incerto) return [];
  return veredito(e.exigidos, condicoesDepois(e), unidadesDoSalvar(e), true);
}

/** Os exigidos que o rascunho AINDA deixa vazios (o aviso fixo do Sheet), sem olhar o que este Salvar mudou: o que falta preencher para a etapa. */
export function faltamNoRascunho(e: EntradaPrevisao): string[] {
  const depois = condicoesDepois(e);
  // REF / SKU e Preço de custo (as 2 derivadas) não impedem o Salvar e o sistema as calcula DEPOIS dele: o rascunho nunca as lista (quem as cobra é o banco, ao sair da coluna e no envio)
  return e.exigidos.filter((k) => depois[k] !== true && !OBRIG_DERIVADAS.includes(k));
}

// ── o que o rascunho tem ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** As contagens do rascunho com a conta do banco. `estado` null (ficha não carregada) = zeros (e nenhum bloco muda). */
export function contagensDoRascunho(i: {
  estado: Pick<EstadoBom, "blocks" | "aviamentos" | "etiquetas" | "grades"> | null;
  colaboradores: readonly LinhaColaborador[] | null | undefined;
  moLinhas: readonly { valor?: number | null }[] | null | undefined;
  /** Card comprado: a grade cor × tamanho vem do rascunho da grade do comprado, não do BOM. */
  gradeCompradoTotal?: number | null;
}): EntradaPrevisao["rascunho"] {
  const e = i.estado;
  const colab = normalizarColaboradores(i.colaboradores);
  return {
    aviamentos: (e?.aviamentos ?? []).filter((a) => !!a.aviamento_id).length,
    insumos: (e?.etiquetas ?? []).filter((x) => !!x.etiqueta_id).length,
    tecidosComCor: (e?.blocks ?? []).filter((b) => b.tipo === "tecido" && !!b.artigo_id && (b.variantes ?? []).some((v) => !!v)).length,
    gradeTotal: i.gradeCompradoTotal ?? (e?.grades ?? []).reduce((s, g) => s + (Number(g.grade_total) || 0), 0),
    modelistas: colab.filter((l) => l.tipo === "modelista").length,
    piloteiros: colab.filter((l) => l.tipo === "piloteiro").length,
    moComValor: (i.moLinhas ?? []).filter((l) => Number(l.valor ?? 0) > 0).length,
  };
}

// ── o BOM como o banco o fotografa (I-1) ─────────────────────────────────────────────────────────────────────────────────────────────
// O banco só considera "mudou" o que `_obrig_retrato` fotografa, e ele fotografa o que o Salvar GRAVA — não o rascunho inteiro. Comparar o JSON todo deixaria a prévia mais apertada que o banco (recusaria o que ele aceita):
//  • tecidos: numero, tipo, artigo, consumo, loss e as variantes (ordem, variante, multiplicador, complementa) — NÃO as OCs alocadas (`oc_links`); só a linha com artigo (o payload filtra a vaga vazia);
//  • aviamentos: numero, aviamento, variante, consumo, loss — só a linha com o aviamento escolhido (a linha em branco do "+ Aviamento" não vai ao banco);
//  • insumos: numero, insumo, cor, consumo, loss — só a linha com o insumo escolhido (`montarEtiquetasPayload` filtra igual);
//  • grade: variante, total e as células ≠ 0 — a linha toda zerada é o mesmo que linha ausente.
// Consumo tem 4 casas e loss 2 (colunas `numeric`): mais casas viram o mesmo valor ao gravar. Os montadores do payload do Salvar são os MESMOS que o `salvar_card_planejamento` recebe (ficha-calc).
const casas = (v: unknown, n: number): number => {
  const f = 10 ** n;
  return Math.round((Number(v) || 0) * f) / f;
};
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

type ProjecaoBom = { tecidos: unknown; aviamentos: unknown; insumos: unknown; grade: unknown };

/** O snapshot do BOM (`snapshotBom`) como o banco o fotografa. `null` = ausente, ilegível ou fora da forma do BOM (não dá para dizer o que mudou). */
function projetarBom(snapshot: string | null | undefined): ProjecaoBom | null {
  if (!snapshot) return null;
  try {
    const e = JSON.parse(snapshot) as Record<string, unknown> | null;
    if (!e || typeof e !== "object" || Array.isArray(e)) return null;
    return {
      tecidos: montarTecidosPayload(lista(e.blocks) as TecidoBlock[]).map((t) => ({
        numero: t.numero, tipo: t.tipo, artigo_id: t.artigo_id, consumo: casas(t.consumo, 4), loss_percent: casas(t.loss_percent, 2),
        // `ordem` = a posição da vaga (1..10), como o banco a guarda; vaga sem variante não vira linha
        variantes: t.variantes.flatMap((v, i) => (v ? [[i + 1, v, t.multiplicadores[i] ?? 1, t.complementas[i] ?? null]] : [])),
      })),
      aviamentos: montarAviamentosPayload(lista(e.aviamentos) as AviamentoRow[]).map((a) => ({
        numero: a.numero, aviamento_id: a.aviamento_id, variante_aviamento_id: a.variante_aviamento_id, consumo: casas(a.consumo, 4), loss_percent: casas(a.loss_percent, 2),
      })),
      insumos: (lista(e.etiquetas) as ModeloEtiquetaRow[]).filter((r) => r.etiqueta_id).map((r, i) => ({
        numero: i + 1, etiqueta_id: r.etiqueta_id, cor_id: r.cor_id || null, consumo: casas(r.consumo, 4), loss_percent: casas(r.loss_percent, 2),
      })),
      grade: (lista(e.grades) as GradeRow[])
        .map((g) => ({
          variante_numero: g.variante_numero, grade_total: Number(g.grade_total) || 0,
          celulas: Object.fromEntries(Object.entries(g.grades && typeof g.grades === "object" ? g.grades : {}).filter(([, q]) => Number(q) !== 0)),
        }))
        .filter((g) => !(g.grade_total === 0 && Object.keys(g.celulas).length === 0))
        .sort((x, y) => Number(x.variante_numero) - Number(y.variante_numero)),
    };
  } catch {
    return null;
  }
}

type BlocosDoBom = { tecidos: boolean; aviamentos: boolean; insumos: boolean; grade: boolean };

/** Compara o BOM do rascunho com a referência: `comparavel` = os dois snapshots são legíveis; `mudados` = o que o BANCO veria mudar (tudo `false` quando não é comparável). */
function compararBom(atual: string | null | undefined, base: string | null | undefined): { comparavel: boolean; mudados: BlocosDoBom } {
  const a = projetarBom(atual);
  const b = projetarBom(base);
  if (!a || !b) return { comparavel: false, mudados: { tecidos: false, aviamentos: false, insumos: false, grade: false } };
  return { comparavel: true, mudados: { tecidos: !igual(a.tecidos, b.tecidos), aviamentos: !igual(a.aviamentos, b.aviamentos), insumos: !igual(a.insumos, b.insumos), grade: !igual(a.grade, b.grade) } };
}

/** Quais blocos do BOM MUDARAM (para o banco) em relação à referência (os 2 snapshots de `snapshotBom`). Sem referência ou texto ilegível = nenhum (a prévia nunca aperta mais que o banco). */
export function blocosDoBomMudados(atual: string | null | undefined, base: string | null | undefined): BlocosDoBom {
  return compararBom(atual, base).mudados;
}

/** Os dois snapshots do BOM existem e são legíveis (dá para dizer QUAIS blocos mudaram)? */
export function bomComparavel(atual: string | null | undefined, base: string | null | undefined): boolean {
  return compararBom(atual, base).comparavel;
}

/**
 * A M.O. por serviço VAI neste Salvar? Fonte única do Salvar (`usePlanejamentoSave`) e do aviso fixo (`PlanejamentoDetail`): só quem vê custos (`veCustos` = a permissão da página OU a da ficha) e pode mudar
 * o valor, com o custo ainda ABERTO (a M.O. compõe o custo fechado) e os valores diferentes da base. Quem não vê custos tem os valores mascarados e não pode reescrevê-los.
 */
export function moGravaNoSalvar(i: { custoFechado: boolean; podeEditarMO: boolean; veCustos: boolean; enviadas: MoLinha[]; base: MoLinha[] }): boolean {
  return !i.custoFechado && i.podeEditarMO && i.veCustos && !moLinhasEqual(i.enviadas, i.base);
}

/** A equipe (estado completo) mudou em relação à base? Compara a lista normalizada, sem os ids (o servidor recria as linhas). */
export function equipeMudou(atual: readonly LinhaColaborador[] | null | undefined, base: readonly LinhaColaborador[] | null | undefined): boolean {
  const f = (l: readonly LinhaColaborador[] | null | undefined) => JSON.stringify(normalizarColaboradores(l).map(({ tipo, colaborador_id, data, ordem }) => [tipo, colaborador_id, data, ordem]));
  return f(atual) !== f(base);
}

// ── o aviso ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Chave → rótulo do campo na tela (chave que o cliente não conhece = a própria chave; o aviso nunca esconde um campo). */
export const rotuloDaChave = (k: string): string => OBRIG_ROTULO.get(k) ?? k;

// ── os envios à Explosão/PCP ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * As faltas do "Enviar para PCP" e do "Reenviar para PCP" (R1/R4): as mesmas para o produto ainda não enviado e para o já enviado — o botão chama sempre a mesma RPC e o banco é quem sabe.
 * `[]` com o liga/desliga "Exigir também ao enviar" desligado e quando a leitura que a conta precisa (a linha do card, a config do kanban, as condições) não chegou: a tela NÃO bloqueia no escuro.
 */
export function faltasEnvioPcp(cfg: ObrigConfig, exigidos: string[] | null | undefined, cond: Record<string, boolean> | null | undefined): string[] {
  if (!exigidos || !cond) return [];
  return faltasDoEnvio(cfg, exigidos, cond);
}

/** O texto do aviso junto do botão. Sem `campos` devolve só o começo ("Para enviar para PCP, preencha no card do produto"); com os campos, a frase inteira. Não existe texto para o Salvar (R5). */
export function textoAvisoEnvioPcp(modo: "enviar" | "reenviar", campos?: readonly string[]): string {
  const base = modo === "reenviar" ? "Para reenviar para PCP, preencha no card do produto" : "Para enviar para PCP, preencha no card do produto";
  return campos && campos.length > 0 ? `${base}: ${campos.join(", ")}.` : base;
}

// ── a ligação na tela do Sheet (Task 9, turno 2) ─────────────────────────────────────────────────────────────────────────────────────
/** O que a tela sabe do card SALVO e da loja para saber o que ele exige (tudo vem de leituras que podem estar carregando ou ter falhado). */
export type ContextoObrig = {
  /** `useObrigConfig().pronto` e `.erro`: carregando ou com erro `cfg` vem VAZIO, e "nada exigido" não é "a loja não exige nada". */
  pronto: boolean;
  erro: boolean;
  cfg: ObrigConfig;
  kanbanCfg: KanbanAutoConfig;
  /** O card como o kanban o vê (origem e status SALVOS) + o status do Planejamento (Reprovado no Planejamento também tira o card de qualquer posição). */
  modelo: ModeloObrig;
  /** As condições do card (`avaliar_condicoes_kanban`) — o estado SALVO. */
  cond: Record<string, boolean>;
  /** Condições E config da loja carregadas e o card está no kanban (`useFichaKanban.condProntas`). */
  condProntas: boolean;
  /** A loja ativa: a releitura do card antes de RECUSAR (`previaDoCardComLeituraFresca`) filtra por ela. Ausente = a releitura não decide e o banco julga. */
  tenantId?: string | null;
};

/**
 * Os campos que o card SALVO exige na posição de antes (`modo = "salvar"`: `posicaoParaObrig`; `"envio"`: `posicaoEnvioParaObrig`, a mais adiantada entre a posição e o gate).
 * `null` = não dá para decidir aqui (sem contexto, config ou condições ainda não chegaram, ou a leitura falhou): a tela NÃO bloqueia e o banco decide.
 */
export function exigidosDoCard(ctx: ContextoObrig | null | undefined, modo: "salvar" | "envio" = "salvar"): string[] | null {
  if (!ctx || !ctx.pronto || ctx.erro || !ctx.condProntas) return null;
  const fluxo = entradaParaDerivacao(ctx.modelo, ctx.kanbanCfg, ctx.cond).fluxo;
  const pos = modo === "envio" ? posicaoEnvioParaObrig(ctx.modelo, ctx.kanbanCfg, ctx.cfg, ctx.cond) : posicaoParaObrig(ctx.modelo, ctx.kanbanCfg, ctx.cfg, ctx.cond);
  return exigidosNaPosicao(ctx.cfg, fluxoDaOrigem(ctx.modelo.origem), fluxo, pos);
}

/**
 * Os campos exigidos que o rascunho AINDA deixa vazios, contados AO VIVO (o aviso fixo do Salvar e a lista "Para enviar, falta" do Enviar à Explosão). `modo = "envio"` só conta com o liga/desliga
 * "Exigir também ao enviar" ligado (`[]` sem ele). Conta pelo rascunho e não pela `cond` salva: o Enviar salva ANTES e a lista desabilita o botão, então quem acabou de preencher o campo não pode ficar travado
 * até a leitura nova chegar. `montar` devolve a entrada da prévia (o rascunho contra o card salvo) e `null` quando a base do rascunho ou a ficha ainda não carregaram.
 * `null` = não decide aqui (sem contexto/config/condições, leitura falha, ou `montar` sem base): nenhuma pendência no escuro — o banco decide.
 * No Salvar a conta roda SEMPRE que há algo exigido (apagar um obrigatório já cumprido acende o aviso); só o envio tem o atalho "tudo cumprido no salvo = nada falta".
 */
export function faltamAoVivoNoCard(
  ctx: ContextoObrig | null | undefined,
  modo: "salvar" | "envio",
  montar: (exigidos: string[], condSalva: Record<string, boolean>) => EntradaPrevisao | null,
): string[] | null {
  const exigidos = exigidosDoCard(ctx, modo);
  if (!exigidos || !ctx) return null;
  if (modo === "envio" && !ctx.cfg.exigeEnvio) return [];
  const condSalva = ctx.cond;
  if (exigidos.length === 0) return [];
  // Atalho SÓ do envio ("tudo cumprido no salvo = nada falta"): lá quem apagou um campo cumprido é barrado pelo Salvar que o Enviar faz antes. No Salvar NÃO vale: apagar um obrigatório já cumprido tem de
  // acender o aviso (e manter a recusa do banco na tela) — a conta ao vivo recalcula o que o rascunho tocou e devolve o valor salvo para o resto.
  if (modo === "envio" && !exigidos.some((k) => condSalva[k] !== true)) return [];
  const entrada = montar(exigidos, condSalva);
  if (!entrada) return null;
  const noRascunho = faltamNoRascunho(entrada);
  if (modo !== "envio") return noRascunho;
  // O ENVIO conta REF / SKU e Preço de custo (as 2 derivadas): o banco recusa o envio por elas (`obrigatorios_faltando_envio`) mesmo que não impeçam o Salvar. Não é o veredito do Salvar, é a regra do envio
  // (`faltasDoEnvio`), com a `cond` que veio do SERVIDOR (o rascunho não calcula SKU nem custo previsto; o Enviar salva antes e a leitura nova chega com o resultado). Na ordem dos exigidos.
  const falta = new Set(noRascunho);
  return exigidos.filter((k) => falta.has(k) || (OBRIG_DERIVADAS.includes(k) && condSalva[k] !== true));
}

/**
 * A `EntradaPrevisao` deste Salvar, com o que o `mutationFn` já tem na mão. Só conta como "mudou" o que o Salvar REGRAVA e que difere da referência:
 *  • BOM (tecidos, aviamentos, insumos, grade do card interno): só com `bom.gravar`, e só o sub-bloco cujo JSON difere da referência (sem referência = nenhum);
 *  • equipe: `enviados` é a lista do rascunho quando este Salvar a manda (`podeEditarDev`), `null` quando não manda;
 *  • M.O.: `grava` = o Salvar a manda (valores mudaram e a pessoa pode gravá-los);
 *  • card comprado: o BOM manufaturado não conta; a grade vem do rascunho da grade do comprado (`gradeComprado`, null = não grava).
 */
export function entradaDoSalvar(i: {
  exigidos: string[];
  condSalva: Record<string, boolean>;
  header: Record<string, unknown>;
  base: Record<string, unknown>;
  bom: { gravar: boolean; snapshot: string; snapshotBase?: string | null; estado: EstadoBom };
  colaboradores: { enviados: readonly LinhaColaborador[] | null; base: readonly LinhaColaborador[] | null | undefined };
  mo: { enviadas: readonly { valor?: number | null }[]; grava: boolean };
  gradeComprado: { grava: boolean; total: number } | null;
  comprado: boolean;
  /** Os canais de preço que vão no `_preco` deste Salvar (só o card comprado; ver `EntradaPrevisao.precoNoSalvar`). */
  precoNoSalvar?: { venda: boolean; atacado: boolean } | null;
}): EntradaPrevisao {
  const cmp = i.bom.gravar && !i.comprado ? compararBom(i.bom.snapshot, i.bom.snapshotBase) : null;
  const mud = cmp?.mudados ?? { tecidos: false, aviamentos: false, insumos: false, grade: false };
  return {
    exigidos: i.exigidos,
    condSalva: i.condSalva,
    header: i.header,
    base: i.base,
    blocos: {
      tecidos: mud.tecidos, aviamentos: mud.aviamentos, insumos: mud.insumos,
      grade: i.comprado ? !!i.gradeComprado?.grava : mud.grade,
      colaboradores: i.colaboradores.enviados !== null && equipeMudou(i.colaboradores.enviados, i.colaboradores.base),
      mo: i.mo.grava,
    },
    rascunho: contagensDoRascunho({ estado: i.bom.estado, colaboradores: i.colaboradores.enviados, moLinhas: i.mo.enviadas, gradeCompradoTotal: i.comprado ? (i.gradeComprado?.total ?? 0) : null }),
    comprado: i.comprado,
    ...(i.comprado && i.precoNoSalvar ? { precoNoSalvar: i.precoNoSalvar } : {}),
    incerto: cmp !== null && !cmp.comparavel,
  };
}

/** O texto do aviso/toast da recusa do Salvar: "Para salvar, preencha: Categoria, NCM." */
export function textoParaSalvar(chaves: readonly string[]): string {
  return `Para salvar, preencha: ${rotulosDasFaltas([...chaves]).join(", ")}.`;
}

/** A prévia recusou o Salvar (nada foi ao servidor, o rascunho segue intacto). `faltam` = as chaves dos campos. */
export class FaltamObrigatoriosError extends Error {
  readonly faltam: string[];
  readonly faltamObrigatorios = true;
  constructor(faltam: readonly string[]) {
    super(textoParaSalvar(faltam));
    this.name = "FaltamObrigatoriosError";
    this.faltam = [...faltam];
  }
}

/**
 * O erro do Salvar → as chaves dos campos que faltam, ou null se não é recusa por obrigatório. Vale para a prévia (`FaltamObrigatoriosError`) e para a recusa do banco
 * (`P0001 obrigatorios_faltando: <card>=<chave>,…`, só o tipo "salvar"; os de envio e de mover têm outros caminhos). Do banco, as chaves do PRÓPRIO card; se ele não estiver na lista
 * (o servidor corta em 40 itens), as de todos, na ordem recebida e sem repetir.
 */
export function faltasDoSalvarParaAviso(e: unknown, modeloId: string | null | undefined): string[] | null {
  if (e instanceof FaltamObrigatoriosError) return e.faltam;
  const f = faltasDoErro(e);
  if (!f || f.tipo !== "salvar") return null;
  const dele = modeloId && Object.hasOwn(f.porCard, modeloId) ? f.porCard[modeloId] : null;
  const chaves = dele ?? Object.values(f.porCard).flat();
  return [...new Set(chaves)];
}

/**
 * O que o aviso mostra: a recusa do último Salvar enquanto o rascunho NÃO a resolveu; sem recusa (ou sem mais nada dela a preencher), o aviso fixo da etapa. `fixo = null` = a conta ao vivo não está
 * disponível: a recusa fica como veio.
 * A recusa do BANCO vale sobre a `cond` salva (que pode estar velha): uma chave dela só sai do aviso quando o rascunho ASSUMIU o campo — ele o decidia quando a recusa chegou (`decididasNaRecusa`: a pessoa
 * tinha mexido nele, e agora o preencheu ou o devolveu ao valor salvo) ou o decide agora (`decididasAgora`) — e a conta ao vivo (`fixo`) não o lista mais. Campo que o rascunho nunca decidiu (cache velho, outra
 * conta do banco) fica até o próximo Salvar dar certo. As condições que o cliente NÃO calcula (`COND_INDETERMINADAS`) também ficam: a conta ao vivo as dá por cumpridas, e é onde a prévia passa e o banco recusa.
 */
export function avisoDoSalvar(i: {
  recusa: readonly string[] | null;
  fixo: readonly string[] | null;
  decididasNaRecusa?: readonly string[];
  decididasAgora?: readonly string[];
}): { faltam: string[]; titulo: string | undefined } {
  if (i.recusa && i.recusa.length > 0) {
    const fixo = i.fixo;
    const naRecusa = i.decididasNaRecusa ?? [];
    const agora = i.decididasAgora ?? [];
    const ainda = fixo === null ? [...i.recusa] : i.recusa.filter((k) => COND_INDETERMINADAS.includes(k) || fixo.includes(k) || !(agora.includes(k) || naRecusa.includes(k)));
    if (ainda.length > 0) return { faltam: ainda, titulo: "Para salvar, preencha" };
  }
  return { faltam: i.fixo ? [...i.fixo] : [], titulo: undefined };
}
