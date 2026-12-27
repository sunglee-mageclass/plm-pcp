// @vitest-environment happy-dom
// Deploy E parte (c), correção 1, achado I-1 — o produto (acabado/importado) criado A PARTIR do card nasce com a REF que o card JÁ tem
// (espelho 1:1, invariante 13): o botão "Criar produto acabado" (`useRevendaPlanejamento`) e a criação automática do Salvar (`usePlanejamentoSave`).
// Leitura da REF com erro (ou card que não vem) PARA e AVISA: nunca cria o produto com `ref` vazia (ele ganharia outro número).
// Card sem REF ainda (leitura boa, vazia) segue como sempre: o produto gera a dele. O lado do banco (card.ref = produto.ref, 1 número gasto)
// é provado em tests/integration/card-nasce-desenvolvimento.test.ts; aqui se prova o que a TELA manda.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  log: [] as { nome: string; args?: any }[],
  /** o que a leitura `modelos.select("ref")` devolve: um card com REF, sem REF, sem linha (null) ou com erro */
  leituraRef: { data: { ref: "TOB10000097" }, error: null } as { data: unknown; error: unknown },
  produtoImportado: false,
  produtoAcabado: false,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true }) }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const rpc = (nome: string, args: any) => {
    h.log.push({ nome, args: JSON.parse(JSON.stringify(args ?? null)) });
    if (nome === "salvar_card_planejamento" || nome === "salvar_card_comprado_com_preco") return Promise.resolve({ data: { modelo_id: "m1", rev: 4, revisao_marcada: {} }, error: null });
    // Deploy E (b), T7: o produto nasce JÁ LIGADO ao card pela RPC única (`_familia` pa|pi); o UPDATE de `modelo_id` da tela acabou.
    if (nome === "criar_produto_no_card") return Promise.resolve({ data: args._familia === "pi" ? "pi-novo" : "pa-novo", error: null });
    if (nome === "avaliar_condicoes_kanban") return Promise.resolve({ data: {}, error: null });
    return Promise.resolve({ data: null, error: null });
  };
  const from = (tabela: string) => {
    h.log.push({ nome: `from:${tabela}` });
    const q: any = {
      select: () => q, eq: () => q,
      in: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
      maybeSingle: () => {
        if (tabela === "modelos") return Promise.resolve(h.leituraRef);
        return Promise.resolve({ data: tabela === "produtos_importados" && h.produtoImportado ? { id: "pi1" } : tabela === "produtos_acabados" && h.produtoAcabado ? { id: "p1" } : null, error: null });
      },
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      single: () => Promise.resolve({ data: { rev: 3, grades: [], preco_venda: null, preco_atacado: null }, error: null }),
    };
    return q;
  };
  return { supabase: { rpc, from } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { usePlanejamentoSave } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { useRevendaPlanejamento } from "@/components/planejamento/planejamento-detail/useRevendaPlanejamento";
import { ErroLeituraRefCard, MSG_LEITURA_REF_CARD, lerRefDoCard } from "@/components/planejamento/planejamento-detail/ref-do-card";

const CATS = [{ id: "cat1", grupo_id: "g1" }];
const BOM: any = {
  estado: { blocks: [], aviamentos: [], grades: [], etiquetas: [] }, snapshot: "{}", snapshotBase: "{}", gravar: false, sujoNaCaptura: false,
  flags: { grade: false, consumo: false, aviamentos: false }, gradesPayload: null, cad: { gravar: false, payload: null }, gradeExterna: null, gradeConflito: false,
};

let save: any;
let botao: any;
let qc: QueryClient;
const liveRef = { current: null as unknown as Draft };
const baseRef = { current: { draft: null as unknown as Draft } };
const refs = { rev: { current: 3 as number | null }, retry: { current: false } };

/** Sonda do Salvar do card (o hook real, o servidor falso) com a auto-criação do produto ligada. */
function SondaSalvar({ origem, rascunho }: { origem: "importado" | "revenda"; rascunho: Draft }) {
  const ficha: any = {
    podeGravarColunasDev: true, podeVerCustos: true,
    conflitoBomRef: { current: false }, verificandoBomRef: { current: false }, colecoesTouchadasRef: { current: false },
    setConflitoBom: vi.fn(), marcarSaveEmVoo: vi.fn(), bomMudouNoServidor: async () => false,
    capturar: () => BOM, cadGravado: vi.fn(), aposSalvar: () => ({ bomMudouEmVoo: false, edicoesPerdidas: false }), bomGravado: vi.fn(), invalidarBom: vi.fn(),
    bomPendenteDeGravar: () => false, etapas: {},
  };
  const r = usePlanejamentoSave({
    modeloId: "m1", isEdit: true, isRevenda: origem === "revenda", paOn: true, piOn: true, podeEditarPreco: true, podeEditarPrecoAtacado: true,
    podeVerCustos: true, podeEditarMO: true, podeEditarDev: true, podeEditarPlanejamento: true, refEditavel: false, categorias: CATS,
    draft: rascunho, setDraft: vi.fn(), draftLiveRef: liveRef, touchedRef: { current: new Set(["observacoes_gerais"]) }, baseRef,
    revRef: refs.rev, retryRef: refs.retry, savingRef: { current: false }, conflitosRef: { current: [] }, setConflitos: vi.fn(),
    setUltimoMerge: vi.fn(), setEnviada: vi.fn(), setLancado: vi.fn(),
    moLinhasRef: { current: [] }, moBaseRef: { current: [] }, setMoLinhasBase: vi.fn(),
    gradeRevenda: {}, setGradeRevenda: vi.fn(), gradeRevendaDirty: false, gradeRevendaBaseRef: { current: "{}" }, gradeRevendaRevRef: { current: null },
    buildLinhasGradeRevenda: () => [], gradeCompradoPeloBom: false, qc, onSaved: vi.fn(async () => {}), ficha, resetDraftBaseline: vi.fn(),
    obrigRef: { current: null }, revendaSaveRef: { current: null },
  } as any);
  save = r.save;
  return null;
}

/** Sonda do botão "Criar produto acabado" (o hook real, o servidor falso). */
function SondaBotao({ rascunho }: { rascunho: Draft }) {
  const r = useRevendaPlanejamento({
    modeloId: "m1", isEdit: true, isRevenda: true, paOn: true, draft: rascunho, baseRevendaMarkup: 0, categorias: CATS as any,
    qc, navigate: vi.fn() as any, contexto: "planejamento" as any, onClose: vi.fn(),
  });
  botao = r.criarProdutoAcabado;
  return null;
}

const rascunhoDe = (origem: "importado" | "revenda"): Draft => ({ ...emptyDraft(), nome: "Blusa Compra", origem, categoria_principal_id: "cat1", observacoes_gerais: "x" });

async function montarSalvar(origem: "importado" | "revenda") {
  h.log.length = 0;
  h.produtoImportado = false;
  h.produtoAcabado = false;
  refs.rev.current = 3; refs.retry.current = false;
  const base = { ...rascunhoDe(origem), observacoes_gerais: "" } as Draft;
  const rascunho = rascunhoDe(origem);
  baseRef.current = { draft: base };
  liveRef.current = rascunho;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(["modelo", "m1"], { id: "m1", rev: 3, nome: "Blusa Compra", origem, tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [], custos_adicionais: [], proporcoes: {}, enviado_cad: false });
  await act(async () => { createRoot(document.createElement("div")).render(createElement(QueryClientProvider, { client: qc }, createElement(SondaSalvar, { origem, rascunho }))); });
}
async function montarBotao() {
  h.log.length = 0;
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { createRoot(document.createElement("div")).render(createElement(QueryClientProvider, { client: qc }, createElement(SondaBotao, { rascunho: rascunhoDe("revenda") }))); });
}
const chamadas = (nome: string) => h.log.filter((c) => c.nome === nome);
/** as criações de produto (`criar_produto_no_card`) de uma família: `pa` = Produto Acabado, `pi` = Produto Importado */
const criacoes = (familia: "pa" | "pi") => chamadas("criar_produto_no_card").filter((c) => c.args._familia === familia);
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const salvar = async () => { let erro: unknown = null; await act(async () => { await save.mutateAsync(undefined).catch((e: unknown) => { erro = e; }); }); await assentar(); return erro; };
const clicar = async () => { let erro: unknown = null; await act(async () => { await botao.mutateAsync(undefined).catch((e: unknown) => { erro = e; }); }); await assentar(); return erro; };

beforeEach(() => {
  for (const f of [toast.error, toast.success, toast.warning, toast.info]) vi.mocked(f).mockClear();
  h.leituraRef = { data: { ref: "TOB10000097" }, error: null };
});

describe("lerRefDoCard — nunca decide 'vazio' a partir de um erro", () => {
  it("devolve a REF aparada; REF vazia/nula (leitura boa) vira undefined", async () => {
    h.leituraRef = { data: { ref: "  TOB10000097 " }, error: null };
    expect(await lerRefDoCard("m1")).toBe("TOB10000097");
    h.leituraRef = { data: { ref: null }, error: null };
    expect(await lerRefDoCard("m1")).toBeUndefined();
    h.leituraRef = { data: { ref: "   " }, error: null };
    expect(await lerRefDoCard("m1")).toBeUndefined();
  });

  it("erro de leitura ou card que não vem LANÇA ErroLeituraRefCard (code P0001, texto em PT)", async () => {
    h.leituraRef = { data: null, error: { message: "boom" } };
    await expect(lerRefDoCard("m1")).rejects.toBeInstanceOf(ErroLeituraRefCard);
    h.leituraRef = { data: null, error: null };
    const e: any = await lerRefDoCard("m1").catch((x) => x);
    expect(e).toBeInstanceOf(ErroLeituraRefCard);
    expect(e.code).toBe("P0001");
    expect(e.message).toBe(MSG_LEITURA_REF_CARD);
  });
});

describe("botão 'Criar produto acabado' — o produto nasce com a REF do card", () => {
  it("card com REF: `_dados.ref` = REF do card; 1 criação e 1 vínculo", async () => {
    await montarBotao();
    expect(await clicar()).toBeNull();
    const c = criacoes("pa");
    expect(c).toHaveLength(1);
    expect(c[0].args._dados.ref).toBe("TOB10000097");
    expect(c[0].args._dados.grupo_id).toBe("g1");
    expect(c[0].args._modelo_id).toBe("m1"); // o produto nasce ligado a ESTE card, na mesma chamada
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("card sem REF ainda (leitura boa, vazia): sem a chave `ref` — o produto gera a dele, como sempre foi", async () => {
    h.leituraRef = { data: { ref: null }, error: null };
    await montarBotao();
    expect(await clicar()).toBeNull();
    const c = criacoes("pa");
    expect(c).toHaveLength(1);
    expect("ref" in c[0].args._dados).toBe(false);
  });

  it("erro na leitura da REF: PARA (não cria o produto) e avisa com o texto em PT", async () => {
    h.leituraRef = { data: null, error: { message: "boom" } };
    await montarBotao();
    expect(await clicar()).toBeInstanceOf(ErroLeituraRefCard);
    expect(criacoes("pa")).toHaveLength(0);
    expect(toast.error).toHaveBeenCalledWith(MSG_LEITURA_REF_CARD);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("criação automática do Salvar — acabado (revenda) e importado", () => {
  it("importado, card com REF: `_dados.ref` = REF do card", async () => {
    await montarSalvar("importado");
    expect(await salvar()).toBeNull();
    const c = criacoes("pi");
    expect(c).toHaveLength(1);
    expect(c[0].args._dados.ref).toBe("TOB10000097");
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("revenda, card com REF: `_dados.ref` = REF do card", async () => {
    await montarSalvar("revenda");
    expect(await salvar()).toBeNull();
    const c = criacoes("pa");
    expect(c).toHaveLength(1);
    expect(c[0].args._dados.ref).toBe("TOB10000097");
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it("importado, erro na leitura: o card SALVA, o produto NÃO é criado e a pessoa é avisada (nunca segue com `ref` vazia)", async () => {
    h.leituraRef = { data: null, error: { message: "boom" } };
    await montarSalvar("importado");
    expect(await salvar()).toBeNull();
    expect(chamadas("salvar_card_planejamento").length + chamadas("salvar_card_comprado_com_preco").length).toBeGreaterThan(0);
    expect(criacoes("pi")).toHaveLength(0);
    expect(toast.warning).toHaveBeenCalledWith(MSG_LEITURA_REF_CARD);
  });

  it("revenda, erro na leitura: o card SALVA, o produto NÃO é criado e a pessoa é avisada", async () => {
    h.leituraRef = { data: null, error: { message: "boom" } };
    await montarSalvar("revenda");
    expect(await salvar()).toBeNull();
    expect(criacoes("pa")).toHaveLength(0);
    expect(toast.warning).toHaveBeenCalledWith(MSG_LEITURA_REF_CARD);
  });

  it("importado, card sem REF ainda (leitura boa, vazia): cria sem a chave `ref`", async () => {
    h.leituraRef = { data: { ref: null }, error: null };
    await montarSalvar("importado");
    expect(await salvar()).toBeNull();
    const c = criacoes("pi");
    expect(c).toHaveLength(1);
    expect("ref" in c[0].args._dados).toBe(false);
  });
});
