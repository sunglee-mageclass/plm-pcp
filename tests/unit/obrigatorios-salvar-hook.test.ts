// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis (Deploy E, Task 9, turno 2, item A) — o Salvar do Sheet RODANDO (o hook real, o servidor falso):
// a prévia recusa sem chamar o servidor, o cabeçalho que vai ao núcleo é só o que mudou quando há exigido vazio, e a recusa do banco vira o MESMO aviso (sem merge/retry nem toast genérico).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  log: [] as { nome: string; args?: any }[],
  respostasNucleo: [] as ({ code?: string; message: string } | null)[],
  // a RELEITURA do card antes de recusar (revisão final, C): o que o servidor falso devolve para `avaliar_condicoes_kanban` e para o SELECT das 5 colunas da posição em `modelos`
  fresco: { conds: {} as Record<string, unknown>, modelos: [] as Record<string, unknown>[], erroRpc: false, erroSelect: false },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true }) }));
vi.mock("@/integrations/supabase/client", () => {
  const rpc = (nome: string, args: any) => {
    h.log.push({ nome, args });
    if (nome === "avaliar_condicoes_kanban") return Promise.resolve(h.fresco.erroRpc ? { data: null, error: { code: "57014", message: "timeout" } } : { data: h.fresco.conds, error: null });
    if (nome === "salvar_card_planejamento" || nome === "salvar_card_comprado_com_preco") {
      const r = h.respostasNucleo.length > 0 ? h.respostasNucleo.shift()! : null;
      return Promise.resolve(r ? { data: null, error: r } : { data: { modelo_id: "m1", rev: 5, revisao_marcada: {} }, error: null });
    }
    return Promise.resolve({ data: null, error: null });
  };
  const from = (tabela: string) => {
    h.log.push({ nome: `from:${tabela}` });
    const q: any = {
      select: () => q,
      // a releitura do card (`lerFrescoDosCards`): `.select(colunas).in("id", ids).eq("tenant_id", loja)` — anotada à parte para o teste do merge continuar vendo só as buscas do conflito
      in: (_c: string, ids: string[]) => ({ eq: (_t: string, tenant: string) => { h.log.push({ nome: "releitura:modelos", args: { ids, tenant } }); return Promise.resolve(h.fresco.erroSelect ? { data: null, error: { code: "57014", message: "timeout" } } : { data: h.fresco.modelos, error: null }); } }),
      eq: () => q, maybeSingle: () => Promise.resolve({ data: null, error: null }), single: () => Promise.resolve({ data: { rev: 3, grades: [] }, error: null }) };
    return q;
  };
  return { supabase: { rpc, from } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { usePlanejamentoSave } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { FaltamObrigatoriosError, type ContextoObrig } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";

const FLUXO = ["a", "b", "c", "d", "e"];
const kanbanCfg = lerKanbanAutoConfig({ kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {} });
const cfgObrig = lerObrigConfig({ obrig_colunas: { proprio: { ncm_preenchido: "c", categoria_definida: "c" }, comprado: {} } }, ["ncm_preenchido", "categoria_definida"]);
const contexto = (o: Partial<ContextoObrig> = {}): ContextoObrig => ({
  pronto: true, erro: false, cfg: cfgObrig, kanbanCfg, cond: { ncm_preenchido: false, categoria_definida: false }, condProntas: true, tenantId: "t1",
  modelo: { origem: "interno", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false }, ...o,
});

const BOM: any = {
  estado: { blocks: [], aviamentos: [], grades: [], etiquetas: [] }, snapshot: "{}", snapshotBase: "{}", gravar: false, sujoNaCaptura: false,
  flags: { grade: false, consumo: false, aviamentos: false }, gradesPayload: null, cad: { gravar: false, payload: null }, gradeExterna: null, gradeConflito: false,
};

let capturarVaiFalhar: unknown = null;
let save: any;
let recusa: string[] | null;
let rascunho: Draft;
let base: Draft;
let ctxDoTeste: ContextoObrig | null;
let podePreco = false;
const baseRef = { current: { draft: null as unknown as Draft } };
const refs = { rev: { current: 3 as number | null }, retry: { current: false } };

function Sonda() {
  const ficha: any = {
    podeGravarColunasDev: true, podeVerCustos: true,
    conflitoBomRef: { current: false }, verificandoBomRef: { current: false }, colecoesTouchadasRef: { current: false },
    setConflitoBom: vi.fn(), marcarSaveEmVoo: vi.fn(), bomMudouNoServidor: async () => false,
    capturar: () => { if (capturarVaiFalhar) throw capturarVaiFalhar; return BOM; }, cadGravado: vi.fn(), aposSalvar: () => ({ bomMudouEmVoo: false, edicoesPerdidas: false }), bomGravado: vi.fn(), invalidarBom: vi.fn(),
    bomPendenteDeGravar: () => false, etapas: {},
  };
  const r = usePlanejamentoSave({
    modeloId: "m1", isEdit: true, isRevenda: false, paOn: true, piOn: true, podeEditarPreco: podePreco, podeVerCustos: true, podeEditarMO: true,
    podeEditarDev: true, podeEditarPlanejamento: true, refEditavel: false, categorias: [],
    draft: rascunho, setDraft: vi.fn(), draftLiveRef: { current: rascunho }, touchedRef: { current: new Set() }, baseRef,
    revRef: refs.rev, retryRef: refs.retry, savingRef: { current: false }, conflitosRef: { current: [] }, setConflitos: vi.fn(),
    setUltimoMerge: vi.fn(), setEnviada: vi.fn(), setLancado: vi.fn(),
    moLinhasRef: { current: [] }, moBaseRef: { current: [] }, setMoLinhasBase: vi.fn(),
    gradeRevenda: {}, setGradeRevenda: vi.fn(), gradeRevendaDirty: false, gradeRevendaBaseRef: { current: "{}" }, gradeRevendaRevRef: { current: null },
    buildLinhasGradeRevenda: () => [], gradeCompradoPeloBom: false, qc, onSaved: vi.fn(async () => {}), ficha, resetDraftBaseline: vi.fn(),
    obrigRef: { current: ctxDoTeste },
  } as any);
  save = r.save;
  recusa = r.recusaObrig;
  return null;
}
let qc: QueryClient;
async function montar(d: Partial<Draft>, ctx: ContextoObrig | null = contexto(), baseDe: Partial<Draft> = {}) {
  h.log.length = 0;
  refs.rev.current = 3; refs.retry.current = false;
  base = { ...emptyDraft(), nome: "Vestido", ...baseDe };
  baseRef.current = { draft: base };
  rascunho = { ...base, ...d };
  ctxDoTeste = ctx;
  // a releitura do card devolve, por padrão, o MESMO que a tela já tem (cache em dia); os testes da releitura mudam `h.fresco` depois do `montar`
  h.fresco = ctx
    ? { conds: { m1: ctx.cond }, modelos: [{ id: "m1", ...ctx.modelo }], erroRpc: false, erroSelect: false }
    : { conds: {}, modelos: [], erroRpc: false, erroSelect: false };
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(["modelo", "m1"], { id: "m1", rev: 4, nome: "Vestido", origem: "interno", tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [], custos_adicionais: [], proporcoes: {}, enviado_cad: false });
  await act(async () => { createRoot(document.createElement("div")).render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda))); });
}
const nucleos = () => h.log.filter((c) => c.nome === "salvar_card_planejamento");
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const salvar = async () => { let erro: unknown = null; await act(async () => { await save.mutateAsync(undefined).catch((e: unknown) => { erro = e; }); }); await assentar(); return erro; };

beforeEach(() => {
  h.respostasNucleo.length = 0;
  podePreco = false;
  for (const f of [toast.error, toast.success, toast.warning, toast.info]) vi.mocked(f).mockClear();
});

describe("o Salvar do Sheet com campos obrigatórios", () => {
  it("so_ncm: só o NCM mudou, Categoria segue vazia → grava, e o cabeçalho leva SÓ o que mudou", async () => {
    await montar({ ncm: "61044300" });
    expect(await salvar()).toBeNull();
    expect(nucleos()).toHaveLength(1);
    expect(nucleos()[0].args._header).toEqual({ ncm: "61044300" });
    expect(toast.error).not.toHaveBeenCalled();
    expect(recusa).toBeNull();
  });

  it("nome_mais_ncm: a prévia recusa — NENHUMA chamada ao núcleo, aviso 'Para salvar, preencha: Categoria.' + toast, rascunho intacto", async () => {
    await montar({ nome: "Vestido novo", ncm: "61044300" });
    const erro = await salvar();
    expect(erro).toBeInstanceOf(FaltamObrigatoriosError);
    expect(nucleos()).toHaveLength(0);
    expect(recusa).toEqual(["categoria_definida"]);
    expect(vi.mocked(toast.error).mock.calls.map((c) => c[0])).toEqual(["Para salvar, preencha: Categoria."]);
    expect(rascunho.nome).toBe("Vestido novo");
    // a recusa não é conflito: nada de busca do card (merge/retry do P0409) nem toast genérico. A ÚNICA ida ao servidor é a releitura do card antes de recusar (revisão final, C): 1 SELECT da posição, filtrado pela loja
    expect(h.log.map((c) => c.nome).filter((n) => n.startsWith("from:") || n === "releitura:modelos")).toEqual(["from:modelos", "releitura:modelos"]);
    expect(h.log.filter((c) => c.nome === "avaliar_condicoes_kanban").map((c) => c.args)).toEqual([{ _ids: ["m1"] }]);
    expect(h.log.find((c) => c.nome === "releitura:modelos")?.args).toEqual({ ids: ["m1"], tenant: "t1" });
  });

  it("corrigir_ncm: o NCM já preenchido (cond salva cumprida) corrigido com Categoria vazia → grava", async () => {
    await montar({ ncm: "61044300" }, contexto({ cond: { ncm_preenchido: true, categoria_definida: false } }));
    expect(await salvar()).toBeNull();
    expect(nucleos()).toHaveLength(1);
  });

  it("card antes da coluna exigida, Reprovado e config carregando/com erro: salvam normalmente com o cabeçalho INTEIRO", async () => {
    for (const ctx of [
      contexto({ modelo: { origem: "interno", status_desenvolvimento: "b", status_planejamento: null, ordem_criacao_enviada: true, lancado: false } }),
      contexto({ modelo: { origem: "interno", status_desenvolvimento: "reprovado", status_planejamento: null, ordem_criacao_enviada: true, lancado: false } }),
      contexto({ pronto: false }),
      contexto({ erro: true }),
      contexto({ condProntas: false }),
      null,
    ]) {
      await montar({ nome: "Vestido novo", ncm: "61044300" }, ctx);
      expect(await salvar()).toBeNull();
      expect(nucleos()).toHaveLength(1);
      expect(nucleos()[0].args._header.nome).toBe("Vestido novo");
    }
  });

  it("exigidos todos cumpridos: o cabeçalho segue inteiro, como sempre", async () => {
    await montar({ nome: "Vestido novo" }, contexto({ cond: { ncm_preenchido: true, categoria_definida: true } }));
    expect(await salvar()).toBeNull();
    expect(nucleos()[0].args._header.nome).toBe("Vestido novo");
  });

  it("recusa do BANCO (P0001 obrigatorios_faltando): mesmo aviso e toast, SEM retry de conflito e SEM o toast genérico 'nada foi gravado'", async () => {
    await montar({ ncm: "61044300" });
    h.respostasNucleo.push({ code: "P0001", message: "obrigatorios_faltando: m1=categoria_definida,subcategoria1_definida" });
    await salvar();
    expect(nucleos()).toHaveLength(1);
    expect(recusa).toEqual(["categoria_definida", "subcategoria1_definida"]);
    expect(vi.mocked(toast.error).mock.calls.map((c) => c[0])).toEqual(["Para salvar, preencha: Categoria, Subcategoria 1."]);
  });

  it("D (revisão final): o banco recusa o Salvar com `obrigatorios_faltando_mover` (o Salvar que troca a origem reposiciona o card) → toast 'Para continuar, preencha: …', nunca 'Para sair desta etapa'; sem aviso fixo de 'salvar'", async () => {
    await montar({ ncm: "61044300" });
    h.respostasNucleo.push({ code: "P0001", message: "obrigatorios_faltando_mover: m1=categoria_definida,subcategoria1_definida" });
    await salvar();
    expect(nucleos()).toHaveLength(1);
    expect(recusa).toBeNull();
    const textos = vi.mocked(toast.error).mock.calls.map((c) => String(c[0]));
    expect(textos).toEqual(["Não foi possível salvar o card — nada foi gravado. Para continuar, preencha: Categoria, Subcategoria 1."]);
    expect(textos.join(" ")).not.toMatch(/sair desta etapa/);
  });

  it("P0001 'obrigatorios_faltando' que NÃO veio do núcleo (passo de fora, sem etapaFalha) não vira 'Para salvar…': segue o caminho comum", async () => {
    await montar({ ncm: "61044300" });
    capturarVaiFalhar = Object.assign(new Error("obrigatorios_faltando: m1=categoria_definida"), { code: "P0001" });
    try { await salvar(); } finally { capturarVaiFalhar = null; }
    expect(recusa).toBeNull();
    expect(vi.mocked(toast.error).mock.calls.map((c) => String(c[0])).some((t) => t.startsWith("Para salvar, preencha"))).toBe(false);
  });

  it("um Salvar que dá certo apaga a recusa anterior", async () => {
    await montar({ nome: "Vestido novo", ncm: "61044300" });
    await salvar();
    expect(recusa).toEqual(["categoria_definida"]);
    rascunho = { ...base, ncm: "61044300" };
    await montar({ ncm: "61044300" });
    h.respostasNucleo.push({ code: "P0001", message: "obrigatorios_faltando: m1=categoria_definida" });
    await salvar();
    expect(recusa).toEqual(["categoria_definida"]);
    await act(async () => { await save.mutateAsync(undefined).catch(() => {}); });
    await assentar();
    expect(recusa).toBeNull();
  });
  // ── I-2 (revisão do item A): esvaziar um obrigatório que já estava cumprido ─────────────────────────────────────────────────────
  it("esvaziar_obrigatorio_cumprido: NCM cumprido no salvo e apagado no rascunho → a prévia RECUSA (0 chamadas ao núcleo), aviso 'Para salvar, preencha: NCM.'", async () => {
    await montar({ ncm: "" }, contexto({ cond: { ncm_preenchido: true, categoria_definida: true } }), { ncm: "61044300" });
    const erro = await salvar();
    expect(erro).toBeInstanceOf(FaltamObrigatoriosError);
    expect(nucleos()).toHaveLength(0);
    expect(recusa).toEqual(["ncm_preenchido"]);
    expect(vi.mocked(toast.error).mock.calls.map((c) => c[0])).toEqual(["Para salvar, preencha: NCM."]);
    expect(rascunho.ncm).toBe("");
  });

  it("recusa do BANCO com a `cond` salva toda verdadeira (a prévia não decide: config ainda carregando): a recusa do banco vira o aviso do mesmo jeito", async () => {
    await montar({ ncm: "" }, contexto({ pronto: false, cond: { ncm_preenchido: true, categoria_definida: true } }), { ncm: "61044300" });
    h.respostasNucleo.push({ code: "P0001", message: "obrigatorios_faltando: m1=ncm_preenchido" });
    await salvar();
    expect(nucleos()).toHaveLength(1);
    expect(recusa).toEqual(["ncm_preenchido"]);
    expect(vi.mocked(toast.error).mock.calls.map((c) => c[0])).toEqual(["Para salvar, preencha: NCM."]);
  });

  it("exigidos cumpridos no salvo e no rascunho depois de uma mudança comum: cabeçalho INTEIRO (a prévia rodou, mas não há exigido vazio depois)", async () => {
    await montar({ nome: "Vestido novo", ncm: "61044300" }, contexto({ cond: { ncm_preenchido: true, categoria_definida: true } }), { ncm: "61044300" });
    expect(await salvar()).toBeNull();
    expect(nucleos()[0].args._header.nome).toBe("Vestido novo");
    expect(nucleos()[0].args._header.ncm).toBe("61044300");
  });

  it("preencheu TODOS os exigidos que faltavam: cabeçalho inteiro (nenhum exigido vazio depois do Salvar)", async () => {
    await montar({ ncm: "61044300", categoria_principal_id: "cat-1" });
    expect(await salvar()).toBeNull();
    expect(nucleos()[0].args._header.nome).toBe("Vestido");
    expect(nucleos()[0].args._header.ncm).toBe("61044300");
  });

  // ── M-4: o que NÃO é recusa de obrigatório segue o caminho de sempre ────────────────────────────────────────────────────────────
  it("P0409 real do núcleo continua no merge/retry (reenvia com a revisão nova) e NÃO vira aviso de obrigatório", async () => {
    await montar({ ncm: "61044300" });
    h.respostasNucleo.push({ code: "P0409", message: "conflito_versao: card" });
    await salvar();
    expect(recusa).toBeNull();
    expect(vi.mocked(toast.error).mock.calls.map((c) => String(c[0])).some((t) => t.startsWith("Para salvar, preencha"))).toBe(false);
    // o caminho do conflito reenviou o núcleo UMA vez com a revisão nova (3 → 4); a recusa de obrigatório nunca reenvia
    expect(nucleos().map((c) => c.args._rev_base)).toEqual([3, 4]);
  });

  it("P0001 'card_reprovado_pcp' do núcleo NÃO vira aviso de obrigatório: segue o toast de sempre, sem recusa na tela", async () => {
    await montar({ ncm: "61044300" });
    h.respostasNucleo.push({ code: "P0001", message: "card_reprovado_pcp: este card foi reprovado pelo PCP" });
    await salvar();
    expect(nucleos()).toHaveLength(1);
    expect(recusa).toBeNull();
    const textos = vi.mocked(toast.error).mock.calls.map((c) => String(c[0]));
    expect(textos).toHaveLength(1);
    expect(textos[0].startsWith("Para salvar, preencha")).toBe(false);
  });

  // ── C (revisão final, regra 12): a prévia relê o card ANTES de recusar ──────────────────────────────────────────────────────────
  it("releitura_confirma: o card relido ainda tem o campo vazio → recusa (1 ida só: condições + posição, pela loja), cache de condições invalidado", async () => {
    await montar({ nome: "Vestido novo", ncm: "61044300" });
    const invalida = vi.spyOn(qc, "invalidateQueries");
    const erro = await salvar();
    expect(erro).toBeInstanceOf(FaltamObrigatoriosError);
    expect(nucleos()).toHaveLength(0);
    expect(h.log.filter((c) => c.nome === "avaliar_condicoes_kanban")).toHaveLength(1);
    expect(h.log.filter((c) => c.nome === "releitura:modelos")).toHaveLength(1);
    expect(invalida.mock.calls.map((c) => c[0]?.queryKey)).toContainEqual(["plan-kanban-cond", "m1"]);
  });

  it("releitura_cache_velho: outra pessoa preencheu a Categoria por um caminho que não grava em `modelos` → o card relido cumpre → NÃO recusa, o núcleo é chamado (o banco julga)", async () => {
    await montar({ nome: "Vestido novo", ncm: "61044300" });
    h.fresco.conds = { m1: { ncm_preenchido: false, categoria_definida: true } };
    expect(await salvar()).toBeNull();
    expect(nucleos()).toHaveLength(1);
    expect(recusa).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("releitura_posicao_velha: o card relido está ANTES da coluna exigida → nada exigido agora → NÃO recusa", async () => {
    await montar({ nome: "Vestido novo", ncm: "61044300" });
    h.fresco.modelos = [{ id: "m1", origem: "interno", status_desenvolvimento: "b", status_planejamento: null, ordem_criacao_enviada: true, lancado: false }];
    expect(await salvar()).toBeNull();
    expect(nucleos()).toHaveLength(1);
    expect(recusa).toBeNull();
  });

  it("releitura_falha: erro na leitura das condições OU da posição, ou o card fora da resposta → a prévia NÃO decide (o núcleo é chamado, o banco julga)", async () => {
    for (const quebra of [
      () => { h.fresco.erroRpc = true; },
      () => { h.fresco.erroSelect = true; },
      () => { h.fresco.modelos = []; },
    ]) {
      await montar({ nome: "Vestido novo", ncm: "61044300" });
      quebra();
      expect(await salvar()).toBeNull();
      expect(nucleos()).toHaveLength(1);
      expect(recusa).toBeNull();
    }
  });

  it("releitura_sem_loja: o contexto sem `tenantId` → a prévia NÃO decide, sem nenhuma ida ao servidor para reler", async () => {
    await montar({ nome: "Vestido novo", ncm: "61044300" }, contexto({ tenantId: null }));
    expect(await salvar()).toBeNull();
    expect(nucleos()).toHaveLength(1);
    expect(h.log.filter((c) => c.nome === "avaliar_condicoes_kanban" || c.nome === "releitura:modelos")).toEqual([]);
  });

  it("sem recusa da tela não há releitura: o Salvar que já passa não faz ida nenhuma a mais", async () => {
    await montar({ ncm: "61044300" });
    expect(await salvar()).toBeNull();
    expect(h.log.filter((c) => c.nome === "avaliar_condicoes_kanban" || c.nome === "releitura:modelos")).toEqual([]);
  });

  // ── N6 (revisão final, regra 12): o Salvar do card COMPRADO que ESVAZIA o preço fixo não passa pela prévia ───────────────────────
  describe("card comprado que esvazia o preço fixo", () => {
    const cfgComprado = lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: { ncm_preenchido: "c" } } }, ["ncm_preenchido"]);
    const ctxComprado = (o: Partial<ContextoObrig> = {}) => contexto({
      cfg: cfgComprado, cond: { ncm_preenchido: false },
      modelo: { origem: "importado", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false }, ...o,
    });
    const nucleosComPreco = () => h.log.filter((c) => c.nome === "salvar_card_comprado_com_preco");

    it("preço apagado + outra mudança, NCM exigido vazio → a prévia NÃO recusa: vai ao banco (`salvar_card_comprado_com_preco`), sem releitura", async () => {
      podePreco = true;
      await montar({ origem: "importado", preco_venda: null, nome: "Bolsa nova" }, ctxComprado(), { origem: "importado", preco_venda: 150 });
      expect(await salvar()).toBeNull();
      expect(nucleosComPreco()).toHaveLength(1);
      expect(nucleosComPreco()[0].args._preco).toEqual({ tocar_varejo: true, preco_varejo_fixo: null });
      expect(recusa).toBeNull();
      expect(h.log.filter((c) => c.nome === "avaliar_condicoes_kanban" || c.nome === "releitura:modelos")).toEqual([]);
    });

    it("contraste: o preço MUDA para outro valor (não esvazia) + outra mudança, NCM vazio → a prévia segue recusando como sempre", async () => {
      podePreco = true;
      await montar({ origem: "importado", preco_venda: 200, nome: "Bolsa nova" }, ctxComprado(), { origem: "importado", preco_venda: 150 });
      const erro = await salvar();
      expect(erro).toBeInstanceOf(FaltamObrigatoriosError);
      expect(nucleosComPreco()).toHaveLength(0);
      expect(recusa).toEqual(["ncm_preenchido"]);
    });
  });
});
