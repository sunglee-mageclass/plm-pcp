// @vitest-environment happy-dom
// Deploy E, Task 9B (turno 2, a costura de tela) — o Salvar do Sheet do card COMPRADO RODANDO (o hook real, o servidor falso): o preço vai NA MESMA transação do núcleo.
// Com preço a gravar a chamada é `salvar_card_comprado_com_preco` (12 argumentos: os 11 do núcleo + `_preco`) NO LUGAR de `salvar_card_planejamento`; as 3 RPCs de preço de antes (`salvar_precos_fixo_*`, `salvar_markups_*`)
// NÃO são mais chamadas pelo Salvar do card existente. Sem preço a gravar: o núcleo, como sempre. A regra de cada recusa é do banco (tests/integration/obrig-preco-comprado.test.ts); aqui se prova o que a TELA manda.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  log: [] as { nome: string; args?: any }[],
  /** respostas roteirizadas por nome de RPC (a próxima chamada consome uma; vazia = sucesso) */
  respostas: {} as Record<string, ({ code?: string; message: string; sobeRev?: boolean } | null)[]>,
  revServidor: 3,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true }) }));
vi.mock("@/integrations/supabase/client", () => {
  const rpc = (nome: string, args: any) => {
    h.log.push({ nome, args: JSON.parse(JSON.stringify(args ?? null)) });
    const fila = h.respostas[nome];
    const r = fila && fila.length > 0 ? fila.shift()! : null;
    if (r) {
      if (r.sobeRev) h.revServidor += 1; // outra pessoa salvou no meio: o card do servidor tem um rev novo
      return Promise.resolve({ data: null, error: { code: r.code, message: r.message } });
    }
    if (nome === "salvar_card_planejamento" || nome === "salvar_card_comprado_com_preco") return Promise.resolve({ data: { modelo_id: "m1", rev: h.revServidor + 1, revisao_marcada: {} }, error: null });
    return Promise.resolve({ data: null, error: null });
  };
  const from = (tabela: string) => {
    h.log.push({ nome: `from:${tabela}` });
    const q: any = {
      select: () => q, eq: () => q,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      single: () => Promise.resolve({ data: { rev: h.revServidor, grades: [], preco_venda: 150, preco_atacado: null }, error: null }),
    };
    return q;
  };
  return { supabase: { rpc, from } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { usePlanejamentoSave, montarPrecoComprado } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { FaltamObrigatoriosError, type ContextoObrig } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";

const FLUXO = ["a", "b", "c", "d", "e"];
const kanbanCfg = lerKanbanAutoConfig({ kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {} } as any);
const cfgPreco = lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: { preco_venda_preenchido: "c" } } }, ["preco_venda_preenchido"]);
const ctxPreco = (origem: string): ContextoObrig => ({
  pronto: true, erro: false, cfg: cfgPreco, kanbanCfg, cond: { preco_venda_preenchido: false }, condProntas: true,
  modelo: { origem, status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false },
});

const BOM: any = {
  estado: { blocks: [], aviamentos: [], grades: [], etiquetas: [] }, snapshot: "{}", snapshotBase: "{}", gravar: false, sujoNaCaptura: false,
  flags: { grade: false, consumo: false, aviamentos: false }, gradesPayload: null, cad: { gravar: false, payload: null }, gradeExterna: null, gradeConflito: false,
};

type Cfg = { origem: "importado" | "revenda"; podeEditarPreco: boolean; podeEditarPrecoAtacado: boolean; obrig: ContextoObrig | null; revenda: any; isEdit: boolean };
const padrao = (): Cfg => ({ origem: "importado", podeEditarPreco: true, podeEditarPrecoAtacado: true, obrig: null, revenda: null, isEdit: true });
let cfg: Cfg = padrao();
let save: any;
let recusa: string[] | null;
let rascunho: Draft;
let base: Draft;
let qc: QueryClient;
const baseRef = { current: { draft: null as unknown as Draft } };
const refs = { rev: { current: 3 as number | null }, retry: { current: false } };
const touched = { current: new Set<string>() };

function Sonda() {
  const ficha: any = {
    podeGravarColunasDev: true, podeVerCustos: true,
    conflitoBomRef: { current: false }, verificandoBomRef: { current: false }, colecoesTouchadasRef: { current: false },
    setConflitoBom: vi.fn(), marcarSaveEmVoo: vi.fn(), bomMudouNoServidor: async () => false,
    capturar: () => BOM, cadGravado: vi.fn(), aposSalvar: () => ({ bomMudouEmVoo: false, edicoesPerdidas: false }), bomGravado: vi.fn(), invalidarBom: vi.fn(),
    bomPendenteDeGravar: () => false, etapas: {},
  };
  const r = usePlanejamentoSave({
    modeloId: "m1", isEdit: cfg.isEdit, isRevenda: cfg.origem === "revenda", paOn: true, piOn: true, podeEditarPreco: cfg.podeEditarPreco, podeEditarPrecoAtacado: cfg.podeEditarPrecoAtacado,
    podeVerCustos: true, podeEditarMO: true, podeEditarDev: true, podeEditarPlanejamento: true, refEditavel: false, categorias: [],
    draft: rascunho, setDraft: vi.fn(), draftLiveRef: liveRef, touchedRef: touched, baseRef,
    revRef: refs.rev, retryRef: refs.retry, savingRef: { current: false }, conflitosRef: { current: [] }, setConflitos: vi.fn(),
    setUltimoMerge: vi.fn(), setEnviada: vi.fn(), setLancado: vi.fn(),
    moLinhasRef: { current: [] }, moBaseRef: { current: [] }, setMoLinhasBase: vi.fn(),
    gradeRevenda: {}, setGradeRevenda: vi.fn(), gradeRevendaDirty: false, gradeRevendaBaseRef: { current: "{}" }, gradeRevendaRevRef: { current: null },
    buildLinhasGradeRevenda: () => [], gradeCompradoPeloBom: false, qc, onSaved: vi.fn(async () => {}), ficha, resetDraftBaseline: vi.fn(),
    obrigRef: { current: cfg.obrig }, revendaSaveRef: { current: cfg.revenda },
  } as any);
  save = r.save;
  recusa = r.recusaObrig;
  return null;
}
const liveRef = { current: null as unknown as Draft };

async function montar(c: Partial<Cfg>, d: Partial<Draft>, baseDe: Partial<Draft> = {}, linhaServidor: Record<string, unknown> = {}) {
  cfg = { ...padrao(), ...c };
  h.log.length = 0;
  for (const k of Object.keys(h.respostas)) delete h.respostas[k];
  h.revServidor = 3;
  refs.rev.current = 3; refs.retry.current = false;
  touched.current = new Set(Object.keys(d));
  base = { ...emptyDraft(), nome: "Vestido", origem: cfg.origem, ...baseDe };
  baseRef.current = { draft: base };
  rascunho = { ...base, ...d };
  liveRef.current = rascunho;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(["modelo", "m1"], { id: "m1", rev: 3, nome: "Vestido", origem: cfg.origem, tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [], custos_adicionais: [], proporcoes: {}, enviado_cad: false, ...linhaServidor });
  await act(async () => { createRoot(document.createElement("div")).render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda))); });
}
const chamadas = (nome: string) => h.log.filter((c) => c.nome === nome);
const NOVA = "salvar_card_comprado_com_preco";
const ANTIGAS = ["salvar_precos_fixo_produto_importado", "salvar_precos_fixo_produto_acabado", "salvar_markups_produto_acabado"];
const antigas = () => h.log.filter((c) => ANTIGAS.includes(c.nome));
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const salvar = async () => { let erro: unknown = null; await act(async () => { await save.mutateAsync(undefined).catch((e: unknown) => { erro = e; }); }); await assentar(); return erro; };
const revendaRef = (o: Record<string, unknown> = {}) => ({
  produtoId: "p1",
  base: { markup_atacado: null, markup_varejo: null, preco_atacado: null, preco_venda: null },
  rascunho: { markupAtacado: null, markupVarejo: null, precoAtacadoFixo: null, precoVarejoFixo: null },
  enviadoAtacado: null, enviadoVarejo: null, ...o,
});

beforeEach(() => {
  for (const f of [toast.error, toast.success, toast.warning, toast.info]) vi.mocked(f).mockClear();
});

describe("Salvar do card comprado — o preço vai na MESMA transação do núcleo", () => {
  it("importado_preco_varejo: preço fixo do varejo mudou → UMA chamada à função nova (os 11 do núcleo + _preco), NENHUMA ao núcleo nem às RPCs de preço de antes", async () => {
    await montar({}, { preco_venda: 150, observacoes_gerais: "x" });
    expect(await salvar()).toBeNull();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(chamadas("salvar_card_planejamento")).toHaveLength(0);
    expect(antigas()).toEqual([]);
    const a = chamadas(NOVA)[0].args;
    expect(Object.keys(a).sort()).toEqual(["_bom", "_cad", "_colaboradores", "_etiquetas", "_flags", "_grade_revenda", "_header", "_mo", "_modelo_id", "_preco", "_rev_base", "_revisao"]);
    expect(a._preco).toEqual({ tocar_varejo: true, preco_varejo_fixo: 150 });
    expect(a._modelo_id).toBe("m1");
    expect(a._rev_base).toBe(3);
    expect(a._header.observacoes_gerais).toBe("x");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("importado_sem_preco_novo: o preço não mudou → o NÚCLEO, como hoje (nada da função nova)", async () => {
    await montar({}, { observacoes_gerais: "so o card" });
    expect(await salvar()).toBeNull();
    expect(chamadas("salvar_card_planejamento")).toHaveLength(1);
    expect(chamadas(NOVA)).toHaveLength(0);
    expect(antigas()).toEqual([]);
  });

  it("esvaziar_o_preco: tocar_* verdadeiro leva o valor junto, `null` EXPLÍCITO (a chave não some do JSON — sem ela o banco esvaziaria por engano)", async () => {
    await montar({}, { preco_venda: null as any, preco_atacado: null as any }, { preco_venda: 120, preco_atacado: 90 });
    expect(await salvar()).toBeNull();
    const bruto = JSON.stringify(chamadas(NOVA)[0].args._preco);
    expect(JSON.parse(bruto)).toEqual({ tocar_atacado: true, preco_atacado_fixo: null, tocar_varejo: true, preco_varejo_fixo: null });
    expect(bruto).toContain('"preco_varejo_fixo":null');
    expect(bruto).toContain('"preco_atacado_fixo":null');
  });

  it("importado_so_atacado: só o canal que mudou vai (e o valor é número, não texto)", async () => {
    await montar({}, { preco_atacado: 80 }, { preco_venda: 120 });
    expect(await salvar()).toBeNull();
    const p = chamadas(NOVA)[0].args._preco;
    expect(p).toEqual({ tocar_atacado: true, preco_atacado_fixo: 80 });
    expect(typeof p.preco_atacado_fixo).toBe("number");
    expect("tocar_varejo" in p).toBe(false);
  });

  it("importado_nunca_leva_markup: nenhuma chave de markup, nem null", async () => {
    await montar({}, { preco_venda: 150, preco_atacado: 80 });
    await salvar();
    expect(Object.keys(chamadas(NOVA)[0].args._preco).filter((k) => k.startsWith("markup"))).toEqual([]);
  });

  it("sem_permissao_de_preco: quem não edita preço salva o card SEM _preco (o núcleo), mesmo com o preço mexido no rascunho", async () => {
    await montar({ podeEditarPreco: false, podeEditarPrecoAtacado: false }, { preco_venda: 150, observacoes_gerais: "x" });
    expect(await salvar()).toBeNull();
    expect(chamadas("salvar_card_planejamento")).toHaveLength(1);
    expect(chamadas(NOVA)).toHaveLength(0);
  });

  it("canal_fechado: o varejo FECHADO nunca vai no _preco (o banco recusaria com 42501 e o card inteiro não salvaria); o atacado aberto vai", async () => {
    await montar({}, { preco_venda: 150, preco_atacado: 80 }, {}, { preco_varejo_fechado_em: "2026-12-20T10:00:00Z", preco_varejo_fechado_por_nome: "Ana" });
    await salvar();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(chamadas(NOVA)[0].args._preco).toEqual({ tocar_atacado: true, preco_atacado_fixo: 80 });
    // e só o varejo fechado mexido: nada de preço a gravar → o núcleo
    await montar({}, { preco_venda: 150, observacoes_gerais: "y" }, {}, { preco_varejo_fechado_em: "2026-12-20T10:00:00Z", preco_varejo_fechado_por_nome: "Ana" });
    await salvar();
    expect(chamadas("salvar_card_planejamento")).toHaveLength(1);
    expect(chamadas(NOVA)).toHaveLength(0);
  });

  it("revenda_markup_e_fixo: os markups dos 2 canais e o preço fixo do varejo vão no MESMO _preco; nenhuma das 2 RPCs soltas de antes", async () => {
    await montar(
      { origem: "revenda", revenda: revendaRef({ rascunho: { markupAtacado: 2, markupVarejo: 3, precoAtacadoFixo: null, precoVarejoFixo: 99.9 } }) },
      { observacoes_gerais: "x" },
    );
    expect(await salvar()).toBeNull();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(chamadas("salvar_card_planejamento")).toHaveLength(0);
    expect(antigas()).toEqual([]);
    expect(chamadas(NOVA)[0].args._preco).toEqual({ markup_atacado: 2, markup_varejo: 3, tocar_varejo: true, preco_varejo_fixo: 99.9 });
  });

  it("revenda_sem_mudanca_de_preco: o núcleo (sem a função nova)", async () => {
    await montar({ origem: "revenda", revenda: revendaRef() }, { observacoes_gerais: "x" });
    expect(await salvar()).toBeNull();
    expect(chamadas("salvar_card_planejamento")).toHaveLength(1);
    expect(chamadas(NOVA)).toHaveLength(0);
  });

  it("montarPrecoComprado é puro: a mesma entrada dá a mesma saída e card interno não tem preço", () => {
    const d = { ...emptyDraft(), origem: "importado" as const, preco_venda: 150 };
    const e = { savedId: "m1", d, piOn: true, podeEditarPreco: true, podeEditarAtacadoImportado: true, travaFechamento: new Set<string>(), precoBase: { venda: null, atacado: null }, revendaCongelada: null };
    expect(montarPrecoComprado(e)).toEqual(montarPrecoComprado(e));
    expect(montarPrecoComprado(e).canais).toEqual({ venda: true, atacado: false });
    expect(montarPrecoComprado({ ...e, d: { ...d, origem: "interno" as const } }).preco).toBeNull();
    expect(montarPrecoComprado({ ...e, piOn: false }).preco).toBeNull();
  });
});

describe("Salvar do card comprado — retry do P0409: reentra e manda tudo de novo, numa transação só, sem gravação dupla", () => {
  it("p0409_depois_sucesso: 2 chamadas à função nova, as duas com o _preco; a 2ª com o _rev_base NOVO; nenhuma ao núcleo nem às RPCs de preço de antes", async () => {
    await montar({}, { preco_venda: 150, observacoes_gerais: "x" });
    // outra pessoa salvou o card no meio: o 1º pedido volta P0409 (nada gravou: a transação é uma só) e o card do servidor tem rev 4
    h.respostas[NOVA] = [{ code: "P0409", message: "conflito_versao: card", sobeRev: true }];
    qc.setQueryData(["modelo", "m1"], { ...(qc.getQueryData(["modelo", "m1"]) as any), rev: 4 });
    // o 1º ciclo termina em P0409 (é quem a tela mostra ao `mutateAsync`); o retry do `onError` reentra sozinho, relê o card e manda tudo de novo
    expect(await salvar()).toMatchObject({ code: "P0409", etapaFalha: "nucleo" });
    for (let i = 0; i < 20 && chamadas(NOVA).length < 2; i++) await assentar();
    const c = chamadas(NOVA);
    expect(c).toHaveLength(2);
    expect(c[0].args._rev_base).toBe(3);
    expect(c[1].args._rev_base).toBe(4);
    expect(c[0].args._preco).toEqual({ tocar_varejo: true, preco_varejo_fixo: 150 });
    expect(c[1].args._preco).toEqual({ tocar_varejo: true, preco_varejo_fixo: 150 });
    expect(chamadas("salvar_card_planejamento")).toHaveLength(0);
    expect(antigas()).toEqual([]);
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("Salvar do card comprado — erros da chamada única (tudo ou nada)", () => {
  it("super_admin_com_outra_loja_ativa: 'Produto não encontrado' da função nova → 'Troque a loja ativa…', nada foi gravado, UMA chamada só (sem retry)", async () => {
    await montar({}, { preco_venda: 150, observacoes_gerais: "x" });
    h.respostas[NOVA] = [{ code: "P0001", message: "Produto não encontrado" }];
    await salvar();
    expect(chamadas(NOVA)).toHaveLength(1);
    const t = vi.mocked(toast.error).mock.calls.map((c) => String(c[0]));
    expect(t).toHaveLength(1);
    expect(t[0]).toContain("Troque a loja ativa para a loja deste card para salvar o preço.");
    expect(t[0]).toContain("nada foi gravado");
  });

  it("40P01 (a função do preço foi a vítima do deadlock): 'Outra pessoa estava salvando este card ao mesmo tempo. Tente de novo.', sem retry automático e sem dizer que o preço ficou de fora", async () => {
    await montar({}, { preco_venda: 150, observacoes_gerais: "x" });
    h.respostas[NOVA] = [{ code: "40P01", message: "deadlock detected" }];
    await salvar();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(vi.mocked(toast.error).mock.calls.map((c) => String(c[0]))).toEqual(["Não foi possível salvar o card — nada foi gravado. Outra pessoa estava salvando este card ao mesmo tempo. Tente de novo."]);
    expect(antigas()).toEqual([]);
  });

  it("canal fechado no banco (42501 preco_fechado) com a tela ainda velha: o card inteiro NÃO salva e o texto é o do fechamento", async () => {
    await montar({}, { preco_venda: 150, observacoes_gerais: "x" });
    h.respostas[NOVA] = [{ code: "42501", message: "preco_fechado" }];
    await salvar();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(String(vi.mocked(toast.error).mock.calls[0]?.[0])).toMatch(/preço está fechado/);
  });
});

describe("Salvar do card comprado — a prévia dos obrigatórios com o preço no _preco", () => {
  it("preco_exigido_junto_passa: Preço exigido vazio + digitar o preço + mudar outra coisa = PASSA e vai pela função nova (o caso que motivou a 9B)", async () => {
    await montar({ obrig: ctxPreco("importado") }, { preco_venda: 150, observacoes_gerais: "com preco" });
    expect(await salvar()).toBeNull();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(recusa).toBeNull();
  });

  it("preco_exigido_sem_o_preco_recusa: sem digitar o preço, mudar outra coisa continua recusado pela prévia (nenhuma chamada)", async () => {
    await montar({ obrig: ctxPreco("importado") }, { observacoes_gerais: "so outra coisa" });
    const erro = await salvar();
    expect(erro).toBeInstanceOf(FaltamObrigatoriosError);
    expect(chamadas(NOVA)).toHaveLength(0);
    expect(chamadas("salvar_card_planejamento")).toHaveLength(0);
    expect(recusa).toEqual(["preco_venda_preenchido"]);
  });

  it("recusa_do_banco_por_outro_obrigatorio: P0001 obrigatorios_faltando da função nova vira o MESMO aviso 'Para salvar…' (a falha da chamada única é a do núcleo) e o preço NÃO ficou salvo", async () => {
    await montar({}, { preco_venda: 150, observacoes_gerais: "x" });
    h.respostas[NOVA] = [{ code: "P0001", message: "obrigatorios_faltando: m1=ncm_preenchido" }];
    await salvar();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(antigas()).toEqual([]);
    expect(recusa).toEqual(["ncm_preenchido"]);
    expect(vi.mocked(toast.error).mock.calls.map((c) => c[0])).toEqual(["Para salvar, preencha: NCM."]);
  });
});
