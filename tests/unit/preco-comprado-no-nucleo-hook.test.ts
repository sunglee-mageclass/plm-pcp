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
  /** o cadastro do produto comprado existe? (o passo de auto-criação o liga ao vincular, como o banco de verdade) */
  produtoImportado: false,
  produtoAcabado: false,
  /** a RELEITURA do card antes de a prévia recusar (revisão final, C): por padrão o MESMO que a tela já tem (cache em dia) */
  fresco: { conds: {} as Record<string, unknown>, modelos: [] as Record<string, unknown>[] },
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
    if (nome === "avaliar_condicoes_kanban") return Promise.resolve({ data: h.fresco.conds, error: null });
    if (nome === "salvar_card_planejamento" || nome === "salvar_card_comprado_com_preco") return Promise.resolve({ data: { modelo_id: "m1", rev: h.revServidor + 1, revisao_marcada: {} }, error: null });
    // Deploy E (b), T7: o produto nasce JÁ LIGADO ao card pela RPC única; daí em diante o produto existe (o passo do preço o acha).
    if (nome === "criar_produto_no_card") { if (args?._familia === "pi") h.produtoImportado = true; return Promise.resolve({ data: args?._familia === "pi" ? "pi-novo" : "pa-novo", error: null }); }
    return Promise.resolve({ data: null, error: null });
  };
  const from = (tabela: string) => {
    h.log.push({ nome: `from:${tabela}` });
    const q: any = {
      select: () => q, eq: () => q,
      in: () => ({ eq: () => Promise.resolve({ data: h.fresco.modelos, error: null }) }), // a releitura do card (`lerFrescoDosCards`)
      // `modelos`: a leitura da REF do card (`lerRefDoCard`, correção 1 do Deploy E c — leitura que não vem PARA a criação do produto): o card existe e ainda não tem REF
      maybeSingle: () => Promise.resolve({ data: tabela === "modelos" ? { ref: null } : tabela === "produtos_importados" && h.produtoImportado ? { id: "pi1" } : tabela === "produtos_acabados" && h.produtoAcabado ? { id: "p1" } : null, error: null }),
      // a tela NÃO liga mais produto por UPDATE de `modelo_id` (a RPC `criar_produto_no_card` cria e liga): qualquer UPDATE aqui é erro do teste
      update: () => { throw new Error("a tela não deve fazer UPDATE direto de produto (criar_produto_no_card liga o produto ao card)"); },
      single: () => Promise.resolve({ data: { rev: h.revServidor, grades: [], preco_venda: 150, preco_atacado: null }, error: null }),
    };
    return q;
  };
  return { supabase: { rpc, from } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { usePlanejamentoSave, montarPrecoComprado, gravarPrecoSeparado, ehRecusaCardSemProdutoComprado, precoNoSalvarDe } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { FaltamObrigatoriosError, entradaDoSalvar, faltamAoVivoNoCard, preverSalvar, type ContextoObrig } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";

const FLUXO = ["a", "b", "c", "d", "e"];
const kanbanCfg = lerKanbanAutoConfig({ kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {} } as any);
const cfgPreco = lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: { preco_venda_preenchido: "c" } } }, ["preco_venda_preenchido"]);
const ctxPreco = (origem: string): ContextoObrig => ({
  pronto: true, erro: false, cfg: cfgPreco, kanbanCfg, cond: { preco_venda_preenchido: false }, condProntas: true, tenantId: "t1",
  modelo: { origem, status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false },
});

const BOM: any = {
  estado: { blocks: [], aviamentos: [], grades: [], etiquetas: [] }, snapshot: "{}", snapshotBase: "{}", gravar: false, sujoNaCaptura: false,
  flags: { grade: false, consumo: false, aviamentos: false }, gradesPayload: null, cad: { gravar: false, payload: null }, gradeExterna: null, gradeConflito: false,
};

type Cfg = { origem: "importado" | "revenda"; podeEditarPreco: boolean; podeEditarPrecoAtacado: boolean; obrig: ContextoObrig | null; revenda: any; isEdit: boolean; categorias: unknown[] };
const padrao = (): Cfg => ({ origem: "importado", podeEditarPreco: true, podeEditarPrecoAtacado: true, obrig: null, revenda: null, isEdit: true, categorias: [] });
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
    podeVerCustos: true, podeEditarMO: true, podeEditarDev: true, podeEditarPlanejamento: true, refEditavel: false, categorias: cfg.categorias,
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
  h.fresco = cfg.obrig ? { conds: { m1: cfg.obrig.cond }, modelos: [{ id: "m1", ...cfg.obrig.modelo }] } : { conds: {}, modelos: [] };
  for (const k of Object.keys(h.respostas)) delete h.respostas[k];
  h.revServidor = 3;
  h.produtoImportado = false;
  h.produtoAcabado = cfg.origem === "revenda";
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

  // Correção 2 do Deploy E (rodada 2): o PA sem cadastro NUNCA leva preço digitado no Salvar (`revendaCongelada` é nulo: os campos de preço só existem com o cadastro), então a parada "Nada foi salvo. Escolha a Categoria…" (só com
  // `montagemPreco.preco`) é do Importado; no PA a recusa do Preço vem da prévia, com a mesma dica.
  it("revenda SEM cadastro (revendaCongelada nulo): não há preço a gravar, mesmo com preco_venda no rascunho", () => {
    const d = { ...emptyDraft(), origem: "revenda" as const, preco_venda: 150 };
    const e = { savedId: "m1", d, piOn: true, podeEditarPreco: true, podeEditarAtacadoImportado: true, travaFechamento: new Set<string>(), precoBase: { venda: null, atacado: null }, revendaCongelada: null };
    expect(montarPrecoComprado(e).preco).toBeNull();
    expect(montarPrecoComprado(e).canais).toEqual({ venda: false, atacado: false });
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
    h.produtoImportado = true; // o card JÁ tem o cadastro do produto (sem ele o banco recusa a função nova com `card_sem_produto_comprado`: caso da rodada 2, abaixo)
    expect(await salvar()).toBeNull();
    expect(chamadas(NOVA)).toHaveLength(1);
    expect(recusa).toBeNull();
  });

  // Correção 2 do Deploy E (rodada 2, achado do navegador): Importado SEM cadastro e COM preço digitado, mas sem como criar o cadastro. Sem esta parada o servidor recusava `card_sem_produto_comprado` e o caminho de volta
  // mostrava "O card foi salvo, mas o preço NÃO" (enganoso: nada foi gravado, e escolher a Categoria já cria o cadastro). Agora a tela PARA antes de chamar o servidor, com a dica.
  it("rodada2_pi_sem_categoria_com_preco: PARA antes do servidor com 'Nada foi salvo' + 'escolha a Categoria'; nenhuma chamada de gravação, nenhum cadastro criado", async () => {
    await montar({ obrig: ctxPreco("importado") }, { preco_venda: 150, observacoes_gerais: "com preco" });
    const erro: any = await salvar();
    expect(erro).toBeInstanceOf(RecusaEsperadaError);
    expect(erro.message).toBe("Nada foi salvo. Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar.");
    expect(erro.message).not.toMatch(/foi salvo, mas/);
    for (const n of [NOVA, "salvar_card_planejamento", "criar_produto_no_card"]) expect(chamadas(n)).toHaveLength(0);
  });
  it("rodada2_categoria_sem_grupo: Categoria escolhida SEM Grupo — o texto manda ligar a Categoria a um Grupo, não escolher outra", async () => {
    await montar({ obrig: ctxPreco("importado"), categorias: [{ id: "c1", nome: "Categoria M1", grupo_id: null }] }, { preco_venda: 150, observacoes_gerais: "com preco", categoria_principal_id: "c1" });
    const erro: any = await salvar();
    expect(erro).toBeInstanceOf(RecusaEsperadaError);
    expect(erro.message).toBe("Nada foi salvo. A Categoria escolhida não tem Grupo: ligue-a a um Grupo no cadastro de Categorias para o cadastro do produto ser criado.");
    for (const n of [NOVA, "salvar_card_planejamento", "criar_produto_no_card"]) expect(chamadas(n)).toHaveLength(0);
  });
  it("rodada2_pa_sem_cadastro: o PA não tem preço digitado (os campos só existem com o cadastro): a recusa é a da prévia, com a MESMA dica, e nada vai ao servidor", async () => {
    await montar({ origem: "revenda", obrig: ctxPreco("revenda") }, { observacoes_gerais: "so outra coisa" });
    h.produtoAcabado = false; // revenda SEM cadastro
    const erro: any = await salvar();
    expect(erro).toBeInstanceOf(FaltamObrigatoriosError);
    expect(chamadas("salvar_card_planejamento")).toHaveLength(0);
    expect(chamadas(NOVA)).toHaveLength(0);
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


// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Task 9B-fix — CAMINHO DE VOLTA (9B-1): o banco recusou a função do preço por falta do cadastro do produto comprado
// (`card_sem_produto_comprado`, as DUAS formas). A recusa vem antes de qualquer gravação, então a tela refaz pelo jeito de antes da 9B:
// o núcleo sem `_preco` e, DEPOIS da auto-criação do produto, o passo separado do preço — também no card EXISTENTE.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const CATS = [{ id: "cat1", grupo_id: "g1" }];
const SEM_PRODUTO = ["card_sem_produto_comprado: o card nao tem produto comprado ligado", "card_sem_produto_comprado: o card nao e de produto comprado"];
const NUCLEO = "salvar_card_planejamento";
/** as chamadas de gravação, na ordem em que aconteceram (sem as leituras `from:`) */
const gravacoes = () => h.log.map((c) => c.nome).filter((n) => [NOVA, NUCLEO, "criar_produto_no_card", ...ANTIGAS].includes(n));

describe("Salvar do card comprado — caminho de volta quando o banco recusa por falta do cadastro do produto (9B-1)", () => {
  it.each(SEM_PRODUTO)("importado (%s): núcleo SEM _preco → auto-cria o produto → grava o preço pelo passo separado, em edição; sem erro e sem toast", async (msg) => {
    await montar({ categorias: CATS }, { preco_venda: 150, observacoes_gerais: "x" }, { categoria_principal_id: "cat1" });
    h.respostas[NOVA] = [{ code: "P0001", message: msg }];
    expect(await salvar()).toBeNull();
    expect(gravacoes()).toEqual([NOVA, NUCLEO, "criar_produto_no_card", "salvar_precos_fixo_produto_importado"]);
    const [tentativa, volta] = [chamadas(NOVA)[0].args, chamadas(NUCLEO)[0].args];
    expect(tentativa._preco).toEqual({ tocar_varejo: true, preco_varejo_fixo: 150 });
    expect("_preco" in volta).toBe(false);
    expect(volta._rev_base).toBe(tentativa._rev_base);
    expect(volta._header.observacoes_gerais).toBe("x");
    expect(chamadas("salvar_precos_fixo_produto_importado")[0].args).toEqual({ _produto_id: "pi1", _tocar_atacado: false, _preco_atacado_fixo: null, _tocar_varejo: true, _preco_varejo_fixo: 150 });
    expect(toast.error).not.toHaveBeenCalled();
    expect(recusa).toBeNull();
  });

  it.each(SEM_PRODUTO)("revenda (%s): núcleo SEM _preco → as 2 RPCs soltas de antes (markups com os DOIS canais, depois o preço fixo)", async (msg) => {
    await montar(
      { origem: "revenda", revenda: revendaRef({ base: { markup_atacado: 1.5, markup_varejo: 2, preco_atacado: null, preco_venda: null }, rascunho: { markupAtacado: 2, markupVarejo: 2, precoAtacadoFixo: null, precoVarejoFixo: 99.9 } }) },
      { observacoes_gerais: "x" },
    );
    h.respostas[NOVA] = [{ code: "P0001", message: msg }];
    expect(await salvar()).toBeNull();
    expect(gravacoes()).toEqual([NOVA, NUCLEO, "salvar_markups_produto_acabado", "salvar_precos_fixo_produto_acabado"]);
    expect("_preco" in chamadas(NUCLEO)[0].args).toBe(false);
    // o passo solto recebe os dois markups (o do canal intocado NÃO vai null: apagaria o markup dele)
    expect(chamadas("salvar_markups_produto_acabado")[0].args).toEqual({ _produto_id: "p1", _markup_atacado: 2, _markup_varejo: 2 });
    expect(chamadas("salvar_precos_fixo_produto_acabado")[0].args).toEqual({ _produto_id: "p1", _tocar_atacado: false, _preco_atacado_fixo: null, _tocar_varejo: true, _preco_varejo_fixo: 99.9 });
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("o produto continua ausente depois do núcleo (nada o cria): o CARD fica salvo e só o preço falha — a etapa é 'preco', com o aviso próprio", async () => {
    await montar({}, { preco_venda: 150, observacoes_gerais: "x" });
    h.respostas[NOVA] = [{ code: "P0001", message: SEM_PRODUTO[0] }];
    expect(await salvar()).toMatchObject({ etapaFalha: "preco", message: "Crie o cadastro no Produto Importado antes de definir o preço." });
    expect(chamadas(NUCLEO)).toHaveLength(1);
    expect(chamadas("salvar_precos_fixo_produto_importado")).toHaveLength(0);
    expect(String(vi.mocked(toast.error).mock.calls[0]?.[0])).toContain("O card foi salvo, mas o preço NÃO");
  });

  it("decisão: NÃO refaz a prévia — o núcleo do caminho de volta recusa 'preencha: Preço' e o aviso normal das faltas aparece; nenhuma RPC de preço, nenhuma auto-criação", async () => {
    await montar({ categorias: CATS }, { preco_venda: 150, observacoes_gerais: "x" }, { categoria_principal_id: "cat1" });
    h.respostas[NOVA] = [{ code: "P0001", message: SEM_PRODUTO[0] }];
    h.respostas[NUCLEO] = [{ code: "P0001", message: "obrigatorios_faltando: m1=preco_venda_preenchido" }];
    await salvar();
    expect(gravacoes()).toEqual([NOVA, NUCLEO]);
    expect(recusa).toEqual(["preco_venda_preenchido"]);
    expect(vi.mocked(toast.error).mock.calls.map((c) => String(c[0]))[0]).toMatch(/^Para salvar, preencha: /);
  });

  it("a falha do núcleo do caminho de volta é a do NÚCLEO (etapaFalha 'nucleo'): nada foi gravado, mensagem de 'nada foi gravado'", async () => {
    await montar({ categorias: CATS }, { preco_venda: 150, observacoes_gerais: "x" }, { categoria_principal_id: "cat1" });
    h.respostas[NOVA] = [{ code: "P0001", message: SEM_PRODUTO[1] }];
    h.respostas[NUCLEO] = [{ code: "42501", message: "sem_permissao_pagina: criacao_planejamento" }];
    expect(await salvar()).toMatchObject({ etapaFalha: "nucleo" });
    expect(gravacoes()).toEqual([NOVA, NUCLEO]);
    expect(String(vi.mocked(toast.error).mock.calls[0]?.[0])).toContain("nada foi gravado");
  });
});

describe("Salvar do card comprado — outra recusa qualquer NÃO cai no caminho de volta (9B-1)", () => {
  it.each([
    ["preco_invalido", { code: "P0001", message: "preco_invalido: preco_varejo_fixo deve ser numero ou nulo" }],
    ["preco_fechado", { code: "42501", message: "preco_fechado" }],
    ["faltas do banco", { code: "P0001", message: "obrigatorios_faltando: m1=ncm_preenchido" }],
    ["Produto não encontrado", { code: "P0001", message: "Produto não encontrado" }],
    ["sem permissão", { code: "42501", message: "sem_permissao_pagina: criacao_planejamento:preco_venda|criacao_planejamento:preco_atacado" }],
    ["o prefixo vale, não o texto solto", { code: "P0001", message: "recusa nova que cita card_sem_produto_comprado no meio" }],
    ["sem mensagem", { code: "P0001", message: "" }],
  ] as const)("%s: UMA chamada à função do preço, nenhum núcleo à parte, nenhuma RPC de preço solta", async (_nome, resposta) => {
    await montar({ categorias: CATS }, { preco_venda: 150, observacoes_gerais: "x" }, { categoria_principal_id: "cat1" });
    h.respostas[NOVA] = [{ ...resposta }];
    await salvar();
    expect(gravacoes()).toEqual([NOVA]);
  });

  it("sem preço a gravar não há caminho de volta (a recusa do núcleo comum é a do núcleo)", async () => {
    await montar({}, { observacoes_gerais: "x" });
    h.respostas[NUCLEO] = [{ code: "P0001", message: SEM_PRODUTO[0] }];
    await salvar();
    expect(gravacoes()).toEqual([NUCLEO]);
  });

  it("ehRecusaCardSemProdutoComprado casa só o PREFIXO, nas duas formas", () => {
    for (const m of SEM_PRODUTO) expect(ehRecusaCardSemProdutoComprado({ code: "P0001", message: m })).toBe(true);
    expect(ehRecusaCardSemProdutoComprado({ message: "card_sem_produto_comprado" })).toBe(true);
    for (const m of ["", "x card_sem_produto_comprado", "Card_sem_produto_comprado: x", "preco_invalido: card_sem_produto_comprado"]) expect(ehRecusaCardSemProdutoComprado({ message: m })).toBe(false);
    for (const e of [null, undefined, "card_sem_produto_comprado", 42, {}, { message: 7 }]) expect(ehRecusaCardSemProdutoComprado(e)).toBe(false);
  });
});

describe("Salvar do card comprado — revenda: o _preco leva só a chave do canal que MUDOU (9B-4)", () => {
  const BASE = { markup_atacado: 1.5, markup_varejo: 2, preco_atacado: null, preco_venda: null };
  const RASC = { markupAtacado: 1.5, markupVarejo: 2, precoAtacadoFixo: null, precoVarejoFixo: null };
  it("só o atacado mudou: {markup_atacado} — SEM markup_varejo (o banco o completa com o valor da linha)", async () => {
    await montar({ origem: "revenda", revenda: revendaRef({ base: BASE, rascunho: { ...RASC, markupAtacado: 2 } }) }, { observacoes_gerais: "x" });
    expect(await salvar()).toBeNull();
    const p = chamadas(NOVA)[0].args._preco;
    expect(p).toEqual({ markup_atacado: 2 });
    expect("markup_varejo" in p).toBe(false);
  });
  it("só o varejo mudou: {markup_varejo}", async () => {
    await montar({ origem: "revenda", revenda: revendaRef({ base: BASE, rascunho: { ...RASC, markupVarejo: 3 } }) }, { observacoes_gerais: "x" });
    await salvar();
    expect(chamadas(NOVA)[0].args._preco).toEqual({ markup_varejo: 3 });
  });
  it("varejo FECHADO com o rascunho mexido e só o atacado de verdade mudado: só o atacado vai (nada de preco_fechado falso)", async () => {
    await montar(
      { origem: "revenda", revenda: revendaRef({ base: BASE, rascunho: { ...RASC, markupAtacado: 2, markupVarejo: 5 } }) }, { observacoes_gerais: "x" }, {},
      { preco_varejo_fechado_em: "2026-12-20T10:00:00Z", preco_varejo_fechado_por_nome: "Ana" },
    );
    await salvar();
    expect(chamadas(NOVA)[0].args._preco).toEqual({ markup_atacado: 2 });
  });
  it("os dois mudaram: as duas chaves (e a prévia conta os dois canais)", () => {
    const e = { savedId: "m1", d: { ...emptyDraft(), origem: "revenda" as const }, piOn: true, podeEditarPreco: true, podeEditarAtacadoImportado: true, travaFechamento: new Set<string>(), precoBase: { venda: null, atacado: null },
      revendaCongelada: revendaRef({ base: BASE, rascunho: { ...RASC, markupAtacado: 2, markupVarejo: 3 } }) };
    const m = montarPrecoComprado(e);
    expect(m.preco).toEqual({ markup_atacado: 2, markup_varejo: 3 });
    expect(m.canais).toEqual({ venda: true, atacado: true });
    // só um mudou: a prévia conta só esse canal
    const um = montarPrecoComprado({ ...e, revendaCongelada: revendaRef({ base: BASE, rascunho: { ...RASC, markupAtacado: 2 } }) });
    expect(um.canais).toEqual({ venda: false, atacado: true });
  });
  it("`completarMarkups` (o passo separado) devolve os DOIS markups, o do canal intocado com o valor dele — nunca ausente", () => {
    const e = { savedId: "m1", d: { ...emptyDraft(), origem: "revenda" as const }, piOn: true, podeEditarPreco: true, podeEditarAtacadoImportado: true, travaFechamento: new Set<string>(), precoBase: { venda: null, atacado: null },
      revendaCongelada: revendaRef({ base: BASE, rascunho: { ...RASC, markupAtacado: 2 } }) };
    expect(montarPrecoComprado(e, { completarMarkups: true }).preco).toEqual({ markup_atacado: 2, markup_varejo: 2 });
  });
});

describe("gravarPrecoSeparado — o passo separado do preço (card novo e caminho de volta)", () => {
  const entrada = (o: Record<string, unknown>) => ({ savedId: "m1", d: { ...emptyDraft(), origem: "importado" as const, preco_venda: 150 }, piOn: true, podeEditarPreco: true, podeEditarAtacadoImportado: true, travaFechamento: new Set<string>(), precoBase: { venda: null, atacado: null }, revendaCongelada: null, ...o }) as any;
  beforeEach(() => { h.log.length = 0; h.produtoImportado = false; for (const k of Object.keys(h.respostas)) delete h.respostas[k]; });
  it("importado com o cadastro: o gravador fixo com os argumentos certos e o preço REAL relido do servidor", async () => {
    h.produtoImportado = true;
    const r = await gravarPrecoSeparado(entrada({}));
    expect(chamadas("salvar_precos_fixo_produto_importado")[0].args).toEqual({ _produto_id: "pi1", _tocar_atacado: false, _preco_atacado_fixo: null, _tocar_varejo: true, _preco_varejo_fixo: 150 });
    expect(r.precosServidorPosRpc).toEqual({ preco_venda: 150, preco_atacado: null });
  });
  it("importado sem o cadastro: lança com etapaFalha 'preco' e nenhuma RPC", async () => {
    await expect(gravarPrecoSeparado(entrada({}))).rejects.toMatchObject({ etapaFalha: "preco", code: "P0001" });
    expect(antigas()).toEqual([]);
  });
  it("importado: erro do gravador vira etapaFalha 'preco'", async () => {
    h.produtoImportado = true;
    h.respostas.salvar_precos_fixo_produto_importado = [{ code: "42501", message: "preco_fechado" }];
    await expect(gravarPrecoSeparado(entrada({}))).rejects.toMatchObject({ etapaFalha: "preco" });
  });
  it("sem preço a gravar (nada mudou) ou sem id: nada é chamado", async () => {
    expect(await gravarPrecoSeparado(entrada({ d: { ...emptyDraft(), origem: "importado" } }))).toEqual({ precosServidorPosRpc: null });
    expect(await gravarPrecoSeparado(entrada({ savedId: null }))).toEqual({ precosServidorPosRpc: null });
    expect(antigas()).toEqual([]);
  });
  it("revenda: markups com os dois canais, depois o fixo só quando tocou; erro vira etapaFalha 'preco'", async () => {
    const rev = revendaRef({ base: { markup_atacado: 1.5, markup_varejo: 2, preco_atacado: null, preco_venda: null }, rascunho: { markupAtacado: 2, markupVarejo: 2, precoAtacadoFixo: null, precoVarejoFixo: null } });
    const r = await gravarPrecoSeparado(entrada({ d: { ...emptyDraft(), origem: "revenda" }, revendaCongelada: rev }));
    expect(r).toEqual({ precosServidorPosRpc: null });
    expect(antigas().map((c) => c.nome)).toEqual(["salvar_markups_produto_acabado"]);
    expect(antigas()[0].args).toEqual({ _produto_id: "p1", _markup_atacado: 2, _markup_varejo: 2 });
    h.respostas.salvar_markups_produto_acabado = [{ code: "P0001", message: "x" }];
    await expect(gravarPrecoSeparado(entrada({ d: { ...emptyDraft(), origem: "revenda" }, revendaCongelada: rev }))).rejects.toMatchObject({ etapaFalha: "preco" });
  });
});

describe("9B-3 — o aviso ao vivo do card e a prévia do Salvar contam o preço digitado do mesmo jeito", () => {
  const e = { savedId: "m1", d: { ...emptyDraft(), origem: "importado" as const, preco_venda: 150 }, piOn: true, podeEditarPreco: true, podeEditarAtacadoImportado: true, travaFechamento: new Set<string>(), precoBase: { venda: null, atacado: null }, revendaCongelada: null };
  const ctx = ctxPreco("importado");
  const entradaCom = (exigidos: string[], condSalva: Record<string, boolean>, precoNoSalvar: { venda: boolean; atacado: boolean } | null) => entradaDoSalvar({
    exigidos, condSalva, header: { observacoes_gerais: "x" }, base: { observacoes_gerais: "" }, bom: { gravar: false, snapshot: "{}", snapshotBase: "{}", estado: BOM.estado },
    colaboradores: { enviados: null, base: [] }, mo: { enviadas: [], grava: false }, gradeComprado: null, comprado: true, precoNoSalvar,
  });
  it("preço digitado + Preço exigido vazio + outra mudança: o aviso ao vivo e a prévia do Salvar DEIXAM passar (nenhum acende, nenhum recusa)", () => {
    const canais = precoNoSalvarDe(montarPrecoComprado(e));
    expect(canais).toEqual({ venda: true, atacado: false });
    const montar = (exigidos: string[], condSalva: Record<string, boolean>) => entradaCom(exigidos, condSalva, canais);
    expect(faltamAoVivoNoCard(ctx, "salvar", montar)).toEqual([]);
    expect(preverSalvar(montar(["preco_venda_preenchido"], { preco_venda_preenchido: false }))).toEqual([]);
  });
  it("sem o preço digitado os dois ACENDEM igual (o aviso ao vivo não é mais frouxo nem mais apertado que a prévia)", () => {
    const canais = precoNoSalvarDe(montarPrecoComprado({ ...e, d: { ...e.d, preco_venda: null as any } }));
    expect(canais).toBeNull();
    const montar = (exigidos: string[], condSalva: Record<string, boolean>) => entradaCom(exigidos, condSalva, canais);
    expect(faltamAoVivoNoCard(ctx, "salvar", montar)).toEqual(["preco_venda_preenchido"]);
    expect(preverSalvar(montar(["preco_venda_preenchido"], { preco_venda_preenchido: false }))).toEqual(["preco_venda_preenchido"]);
  });
  it("fonte: o Salvar e o aviso ao vivo passam pela MESMA função (`precoNoSalvarDe(montarPrecoComprado(…))`) e o `useMemo` do aviso depende dos 2 canais", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const ler = (rel: string) => fs.readFileSync(path.resolve(__dirname, "../..", rel), "utf8");
    const detail = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    const hook = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
    expect(hook).toContain("precoNoSalvar: precoNoSalvarDe(montagemPreco),");
    expect(detail).toMatch(/precoNoSalvarDe\(montarPrecoComprado\(\{[\s\S]{0,500}precoBase: \{ venda: baseDraft\?\.preco_venda, atacado: baseDraft\?\.preco_atacado \}, revendaCongelada: revendaSaveRef\.current,/);
    expect(detail).toContain("precoNoSalvar: precoVendaAoVivo || precoAtacadoAoVivo ? { venda: precoVendaAoVivo, atacado: precoAtacadoAoVivo } : null,");
    expect(detail).toMatch(/gradeRevendaDirty, precoVendaAoVivo, precoAtacadoAoVivo,\n  \]\);/);
  });
});
