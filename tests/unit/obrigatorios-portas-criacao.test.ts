// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis (Deploy E, Task 9, turno 3, item B) — as PORTAS DE CRIAÇÃO no Dialog "Novo Modelo" (o hook REAL do Salvar com `isEdit: false`, servidor falso):
//   • `criacao_chama_portas_logo_apos_insert`: depois do INSERT de `modelos` só vêm as portas (tecidos, insumos, equipe, M.O.), NENHUMA outra chamada ao servidor no meio, e a leitura do % Loss
//     padrão acontece ANTES do INSERT (o marcador de criação do banco vale só 10 minutos e para quem criou);
//   • a M.O. do card novo vai por `salvar_modelo_servico_mo_inicial` e a grade da revenda por `salvar_grade_revenda_inicial` (nunca mais as RPCs irmãs, que conferem);
//   • `porta_fora_da_janela_mostra_aviso`: a porta que recusa por obrigatório (janela vencida) mostra os campos no aviso, e o caminho é abrir o card e salvar pelo Sheet.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  log: [] as { nome: string; args?: any }[],
  erroPorPorta: {} as Record<string, { code?: string; message: string }>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true }) }));
vi.mock("@/integrations/supabase/client", () => {
  const rpc = (nome: string, args: any) => {
    h.log.push({ nome, args });
    const erro = h.erroPorPorta[nome];
    return Promise.resolve({ data: null, error: erro ?? null });
  };
  const from = (tabela: string) => {
    let inseriu = false;
    const q: any = {
      insert: (payload: any) => { inseriu = true; h.log.push({ nome: `INSERT ${tabela}`, args: payload }); return q; },
      select: () => q, eq: () => q,
      maybeSingle: () => { h.log.push({ nome: `from:${tabela}` }); return Promise.resolve({ data: null, error: null }); },
      single: () => {
        if (!inseriu) h.log.push({ nome: `from:${tabela}` });
        return Promise.resolve({ data: inseriu ? { id: "novo-1" } : { rev: 1, grades: [] }, error: null });
      },
    };
    return q;
  };
  return { supabase: { rpc, from } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { usePlanejamentoSave } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { lerLossPadraoAntesDoInsert } from "@/lib/insumos-iniciais";

const BOM: any = {
  estado: { blocks: [], aviamentos: [], grades: [], etiquetas: [] }, snapshot: "{}", snapshotBase: "{}", gravar: false, sujoNaCaptura: false,
  flags: { grade: false, consumo: false, aviamentos: false }, gradesPayload: null, cad: { gravar: false, payload: null }, gradeExterna: null, gradeConflito: false,
};
const PORTAS = ["salvar_modelo_bom", "salvar_insumos_iniciais", "salvar_colaboradores_iniciais", "salvar_modelo_servico_mo_inicial", "salvar_grade_revenda_inicial"];
const IRMAS_QUE_CONFEREM = ["salvar_modelo_servico_mo", "salvar_grade_revenda", "salvar_card_planejamento"];

let save: any;
let qc: QueryClient;
let onCreated: ReturnType<typeof vi.fn>;
let rascunho: Draft;
let opcoes: { isRevenda?: boolean; gradeRevendaDirty?: boolean } = {};
let lossGarantir: ReturnType<typeof vi.fn>;
const MO_NOVA = [{ id: null, categoria_terceirizado_id: "cat-1", valor: 12, aprovado: null }];
const INSUMO = { id: null, etiqueta_id: "et-1", cor_id: null, consumo: 1.5, loss_percent: 5, custo_previsto: 0 };

function Sonda() {
  const ficha: any = {
    podeGravarColunasDev: true, podeVerCustos: true,
    conflitoBomRef: { current: false }, verificandoBomRef: { current: false }, colecoesTouchadasRef: { current: false },
    setConflitoBom: vi.fn(), marcarSaveEmVoo: vi.fn(), bomMudouNoServidor: async () => false,
    capturar: () => BOM, cadGravado: vi.fn(), aposSalvar: () => ({ bomMudouEmVoo: false, edicoesPerdidas: false }), bomGravado: vi.fn(), invalidarBom: vi.fn(),
    bomPendenteDeGravar: () => false, etapas: {}, bomBaseline: () => null,
  };
  const r = usePlanejamentoSave({
    modeloId: null, isEdit: false, isRevenda: !!opcoes.isRevenda, paOn: false, piOn: false, podeEditarPreco: false, podeVerCustos: true, podeEditarMO: true,
    podeEditarDev: true, podeEditarPlanejamento: true, refEditavel: false, categorias: [],
    draft: rascunho, setDraft: vi.fn(), draftLiveRef: { current: rascunho }, touchedRef: { current: new Set() }, baseRef: { current: { draft: rascunho } },
    revRef: { current: null }, retryRef: { current: false }, savingRef: { current: false }, conflitosRef: { current: [] }, setConflitos: vi.fn(),
    setUltimoMerge: vi.fn(), setEnviada: vi.fn(), setLancado: vi.fn(),
    moLinhasRef: { current: MO_NOVA }, moBaseRef: { current: [] }, setMoLinhasBase: vi.fn(),
    gradeRevenda: {}, setGradeRevenda: vi.fn(), gradeRevendaDirty: !!opcoes.gradeRevendaDirty, gradeRevendaBaseRef: { current: "{}" }, gradeRevendaRevRef: { current: null },
    buildLinhasGradeRevenda: () => [{ variante_numero: 1, grades: { P: 2 }, grade_total: 2 }], gradeCompradoPeloBom: false, qc, onSaved: vi.fn(async () => {}), onCreated,
    ficha, resetDraftBaseline: vi.fn(),
    insumosIniciaisRef: { current: [INSUMO] },
    lossPadraoRef: { current: { valor: 5, garantir: lossGarantir, vistos: [5] } },
    lossSementeRef: { current: { pronto: false, valor: undefined } },
    obrigRef: { current: null },
  } as any);
  save = r.save;
  return null;
}

async function montar(d: Partial<Draft>, o: typeof opcoes = {}) {
  h.log.length = 0;
  opcoes = o;
  onCreated = vi.fn();
  lossGarantir = vi.fn(async () => { h.log.push({ nome: "LER loss padrao" }); return 5; });
  rascunho = {
    ...emptyDraft(), nome: "Vestido", origem: "interno", tecidos_planejados: ["art-1"],
    colaboradores: [{ id: "c-1", tipo: "modelista", colaborador_id: "col-1", data: null, ordem: 0 }] as any, ...d,
  };
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { createRoot(document.createElement("div")).render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda))); });
}
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const salvar = async () => { let erro: unknown = null; await act(async () => { await save.mutateAsync(undefined).catch((e: unknown) => { erro = e; }); }); await assentar(); return erro; };
const nomes = () => h.log.map((c) => c.nome);
const chamadas = (nome: string) => h.log.filter((c) => c.nome === nome);

beforeEach(() => {
  h.erroPorPorta = {};
  for (const f of [toast.error, toast.success, toast.warning, toast.info]) vi.mocked(f).mockClear();
});

describe("criação do card pelo Dialog: as portas logo depois do INSERT", () => {
  it("criacao_chama_portas_logo_apos_insert: a leitura do % Loss vem ANTES do INSERT; depois dele só as portas, na ordem, sem nenhuma outra chamada no meio", async () => {
    await montar({});
    expect(await salvar()).toBeNull();
    const n = nomes();
    const iInsert = n.indexOf("INSERT modelos");
    expect(iInsert).toBeGreaterThanOrEqual(0);
    expect(lossGarantir).toHaveBeenCalledTimes(1);
    expect(n.indexOf("LER loss padrao")).toBeLessThan(iInsert);
    const depois = n.slice(iInsert + 1);
    const ultimaPorta = Math.max(...PORTAS.map((p) => depois.lastIndexOf(p)));
    expect(depois.slice(0, ultimaPorta + 1)).toEqual([
      "salvar_modelo_bom", "salvar_insumos_iniciais", "salvar_colaboradores_iniciais", "salvar_modelo_servico_mo_inicial",
    ]);
    // o tecido nasce com o % Loss que foi lido antes do INSERT
    expect(chamadas("salvar_modelo_bom")[0].args._tecidos[0].loss_percent).toBe(5);
    expect(onCreated).toHaveBeenCalledWith("novo-1");
  });

  it("a M.O. do card novo vai por salvar_modelo_servico_mo_inicial (mesmos argumentos), nunca pela irmã que confere", async () => {
    await montar({});
    await salvar();
    const mo = chamadas("salvar_modelo_servico_mo_inicial");
    expect(mo).toHaveLength(1);
    expect(mo[0].args).toEqual({ _modelo_id: "novo-1", _linhas: [{ id: null, categoria_terceirizado_id: "cat-1", valor: 12, observacoes: null, empresa_id: null }] });
    for (const irma of IRMAS_QUE_CONFEREM) expect(chamadas(irma)).toEqual([]);
  });

  it("a grade da revenda do card novo (ramo hoje inalcançável) vai por salvar_grade_revenda_inicial com _rev_base null", async () => {
    await montar({ origem: "revenda" }, { isRevenda: true, gradeRevendaDirty: true });
    await salvar();
    const g = chamadas("salvar_grade_revenda_inicial");
    expect(g).toHaveLength(1);
    expect(g[0].args).toEqual({ _modelo_id: "novo-1", _grades: [{ variante_numero: 1, grades: { P: 2 }, grade_total: 2 }], _rev_base: null });
    expect(chamadas("salvar_grade_revenda")).toEqual([]);
    // card comprado não tem BOM manufaturado: não lê o % Loss à toa
    expect(lossGarantir).not.toHaveBeenCalled();
    expect(chamadas("salvar_modelo_bom")).toEqual([]);
  });

  it("sem tecido no card novo não lê o % Loss padrão à toa", async () => {
    await montar({ tecidos_planejados: [] });
    await salvar();
    expect(lossGarantir).not.toHaveBeenCalled();
    expect(chamadas("salvar_modelo_bom")).toEqual([]);
  });
});

describe("porta fora da janela", () => {
  it("porta_fora_da_janela_mostra_aviso: a M.O. recusada por obrigatório mostra os campos no toast e abre o card criado (nunca um 2º INSERT)", async () => {
    await montar({});
    h.erroPorPorta.salvar_modelo_servico_mo_inicial = { code: "P0001", message: "obrigatorios_faltando: novo-1=ncm_preenchido,categoria_definida" };
    await salvar();
    expect(chamadas("INSERT modelos")).toHaveLength(1);
    const textos = vi.mocked(toast.error).mock.calls.map((c) => String(c[0]));
    expect(textos).toHaveLength(1);
    expect(textos[0]).toContain("mão de obra NÃO foi salva");
    expect(textos[0]).toContain("NCM");
    expect(textos[0]).toContain("Categoria");
    expect(textos[0]).toMatch(/abra o card e salve/i);
    expect(onCreated).toHaveBeenCalledWith("novo-1");
  });

  it("recusa que NÃO é de obrigatório segue com o texto de sempre (sem o 'abra o card e salve')", async () => {
    await montar({});
    h.erroPorPorta.salvar_modelo_servico_mo_inicial = { code: "P0001", message: "mo_inicial_ja_existe" };
    await salvar();
    const t = String(vi.mocked(toast.error).mock.calls[0][0]);
    expect(t).toBe("O card foi criado, mas a mão de obra NÃO foi salva — confira e salve de novo.");
  });
});

describe("âncoras de fonte", () => {
  const src = readFileSync("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
  it("o Salvar do card novo não chama mais as RPCs irmãs da M.O. e da grade (só no ramo de card existente, que usa o núcleo)", () => {
    expect(src).not.toMatch(/rpc\("salvar_modelo_servico_mo" as any/);
    expect(src).not.toMatch(/rpc\("salvar_grade_revenda" as any/);
    expect(src).toMatch(/rpc\("salvar_modelo_servico_mo_inicial" as any/);
    expect(src).toMatch(/rpc\("salvar_grade_revenda_inicial" as any/);
  });
});

describe("Criar vários cards: o % Loss padrão é lido ANTES do INSERT em lote", () => {
  it("só lê quando há insumos padrão a aplicar; leitura que lança ou não vem = undefined (o lote omite a chave e o banco aplica o padrão dele)", async () => {
    const lido = vi.fn(async () => 7);
    expect(await lerLossPadraoAntesDoInsert(true, lido)).toBe(7);
    expect(await lerLossPadraoAntesDoInsert(false, lido)).toBeUndefined();
    expect(lido).toHaveBeenCalledTimes(1);
    expect(await lerLossPadraoAntesDoInsert(true, async () => { throw new Error("rede"); })).toBeUndefined();
    expect(await lerLossPadraoAntesDoInsert(true, undefined)).toBeUndefined();
  });
  it("fonte: na mutação do lote, a leitura vem antes do INSERT e os insumos recebem o valor já resolvido", () => {
    const rota = readFileSync("src/routes/_authenticated/criacao.planejamento.tsx", "utf8");
    const iLer = rota.indexOf("await lerLossPadraoAntesDoInsert(");
    const iInsert = rota.indexOf('supabase.from("modelos").insert(payloads)');
    const iAplicar = rota.indexOf("aplicarInsumosPadraoEmLote(ids");
    expect(iLer).toBeGreaterThan(0);
    expect(iLer).toBeLessThan(iInsert);
    expect(iInsert).toBeLessThan(iAplicar);
    expect(rota.slice(iAplicar, iAplicar + 220)).not.toContain("lossEstado.garantir");
  });
});
