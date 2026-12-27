// @vitest-environment happy-dom
// E2 (Task 9, correção rodada 1: A-4 e A-3) — o Salvar do Sheet do card COMPRADO RODANDO (o hook real, o servidor falso):
//   · cor fora da proporção (a conferência de `conferirGradeRef` devolve a frase): o servidor NÃO é chamado (nenhuma RPC) e o aviso "Verifique a proporção." sai com o NOME da cor;
//   · controle positivo: a conferência devolve null e o MESMO Salvar chama o núcleo (sem ele, "não chamou" passaria no vazio);
//   · recusa `grade_fora_proporcao` do SERVIDOR (corrida): o aviso traz o NOME da cor do produto, não "Cor <n>" nem a linha esperada do servidor;
//   · recusa `grade_pela_oc` / `grade_real_existe`: a tela relê quem manda na grade (`plan-comprado-produto`, `plan-cq`);
//   · (rodada 2) a criação AUTOMÁTICA do produto falha (`criar_produto_no_card`): o card segue salvo e o aviso diz "O card foi salvo, mas o produto não foi criado." (nada some em silêncio).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  log: [] as { nome: string; args?: any }[],
  respostas: {} as Record<string, ({ code?: string; message: string } | null)[]>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true }) }));
vi.mock("@/integrations/supabase/client", () => {
  const rpc = (nome: string, args: any) => {
    h.log.push({ nome, args: JSON.parse(JSON.stringify(args ?? null)) });
    const fila = h.respostas[nome];
    const r = fila && fila.length > 0 ? fila.shift()! : null;
    if (r) return Promise.resolve({ data: null, error: { code: r.code, message: r.message } });
    if (nome === "avaliar_condicoes_kanban") return Promise.resolve({ data: {}, error: null });
    if (nome === "salvar_card_planejamento" || nome === "salvar_card_comprado_com_preco") return Promise.resolve({ data: { modelo_id: "m1", rev: 4, revisao_marcada: {} }, error: null });
    if (nome === "criar_produto_no_card") return Promise.resolve({ data: "pi-novo", error: null }); // Deploy E (b), T7: devolve o id do produto novo (já ligado ao card)
    return Promise.resolve({ data: null, error: null });
  };
  const from = (tabela: string) => {
    h.log.push({ nome: `from:${tabela}` });
    const q: any = {
      select: () => q, eq: () => q,
      in: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
      maybeSingle: () => Promise.resolve({ data: tabela === "modelos" ? { ref: null } : tabela === "produtos_importados" && !h.semProdutoImportado ? { id: "pi1" } : null, error: null }),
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
import { conferirProporcaoParaSalvar } from "@/components/planejamento/planejamento-detail/grade-comprado-ui";

const BOM: any = {
  estado: { blocks: [], aviamentos: [], grades: [], etiquetas: [] }, snapshot: "{}", snapshotBase: "{}", gravar: false, sujoNaCaptura: false,
  flags: { grade: false, consumo: false, aviamentos: false }, gradesPayload: null, cad: { gravar: false, payload: null }, gradeExterna: null, gradeConflito: false,
};
let save: any;
let qc: QueryClient;
let rascunho: Draft;
let categoriasDaTela: any[] = [];
const liveRef = { current: null as unknown as Draft };
const baseRef = { current: { draft: null as unknown as Draft } };
const refs = { rev: { current: 3 as number | null }, retry: { current: false } };
const touched = { current: new Set<string>() };
/** o que a tela entrega ao Salvar: a conferência da proporção (frase ou null) e o nome da cor do produto pela `ordem` */
const conferir = { current: (): string | null => null };
const nomeCor = { current: (o: number): string => `Cor ${o}` };

function Sonda() {
  const ficha: any = {
    podeGravarColunasDev: true, podeVerCustos: true,
    conflitoBomRef: { current: false }, verificandoBomRef: { current: false }, colecoesTouchadasRef: { current: false },
    setConflitoBom: vi.fn(), marcarSaveEmVoo: vi.fn(), bomMudouNoServidor: async () => false,
    capturar: () => BOM, cadGravado: vi.fn(), aposSalvar: () => ({ bomMudouEmVoo: false, edicoesPerdidas: false }), bomGravado: vi.fn(), invalidarBom: vi.fn(),
    bomPendenteDeGravar: () => false, etapas: {}, nomeDaCor: () => "cor do Tecido 1",
  };
  const r = usePlanejamentoSave({
    modeloId: "m1", isEdit: true, isRevenda: false, paOn: true, piOn: true, podeEditarPreco: true, podeEditarPrecoAtacado: true,
    podeVerCustos: true, podeEditarMO: true, podeEditarDev: true, podeEditarPlanejamento: true, refEditavel: false, categorias: categoriasDaTela,
    draft: rascunho, setDraft: vi.fn(), draftLiveRef: liveRef, touchedRef: touched, baseRef,
    revRef: refs.rev, retryRef: refs.retry, savingRef: { current: false }, conflitosRef: { current: [] }, setConflitos: vi.fn(),
    setUltimoMerge: vi.fn(), setEnviada: vi.fn(), setLancado: vi.fn(),
    moLinhasRef: { current: [] }, moBaseRef: { current: [] }, setMoLinhasBase: vi.fn(),
    gradeRevenda: {}, setGradeRevenda: vi.fn(), gradeRevendaDirty: false, gradeRevendaBaseRef: { current: "{}" }, gradeRevendaRevRef: { current: null },
    buildLinhasGradeRevenda: () => [], gradeCompradoPeloBom: false, qc, onSaved: vi.fn(async () => {}), ficha, resetDraftBaseline: vi.fn(),
    obrigRef: { current: null }, revendaSaveRef: { current: null },
    conferirGradeRef: { current: () => conferir.current() },
    nomeCorCompradoRef: { current: (o: number) => nomeCor.current(o) },
  } as any);
  save = r.save;
  return null;
}

/** `criacaoAutomatica`: o card importado ainda sem Produto Importado, com categoria no catálogo da tela (o produto novo precisa de grupo + categoria) — o Salvar tenta criar o produto. */
async function montar(opcoes: { criacaoAutomatica?: boolean } = {}) {
  h.log.length = 0;
  for (const k of Object.keys(h.respostas)) delete h.respostas[k];
  refs.rev.current = 3; refs.retry.current = false;
  h.semProdutoImportado = !!opcoes.criacaoAutomatica;
  categoriasDaTela = opcoes.criacaoAutomatica ? [{ id: "cat1", grupo_id: "g1" }] : [];
  const base = { ...emptyDraft(), nome: "Vestido", origem: "importado", ...(opcoes.criacaoAutomatica ? { categoria_principal_id: "cat1" } : {}) } as Draft;
  baseRef.current = { draft: base };
  rascunho = { ...base, observacoes_gerais: "mudou" } as Draft;
  liveRef.current = rascunho;
  touched.current = new Set(["observacoes_gerais"]);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(["modelo", "m1"], { id: "m1", rev: 3, nome: "Vestido", origem: "importado", tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [], custos_adicionais: [], proporcoes: {}, enviado_cad: false });
  await act(async () => { createRoot(document.createElement("div")).render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda))); });
}
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const salvar = async () => { let erro: unknown = null; await act(async () => { await save.mutateAsync(undefined).catch((e: unknown) => { erro = e; }); }); await assentar(); return erro; };
const rpcs = () => h.log.filter((c) => !c.nome.startsWith("from:")).map((c) => c.nome);
const textoDoErro = () => String(vi.mocked(toast.error).mock.calls.at(-1)?.[0] ?? "");

beforeEach(() => {
  for (const f of [toast.error, toast.success, toast.warning, toast.info]) vi.mocked(f).mockClear();
  conferir.current = () => null;
  nomeCor.current = (o) => `Cor ${o}`;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("A-4 — Salvar com cor fora da proporção NÃO chama o servidor", () => {
  it("a conferência devolve a frase com o nome da cor: nenhuma RPC sai, o Salvar recusa e o aviso é 'Verifique a proporção.' com a cor", async () => {
    await montar();
    // a frase é a de verdade (a função pura da tela), com a cor 'Rosa' fora da proporção 1:2:1
    conferir.current = () => conferirProporcaoParaSalvar({
      acessorio: false, proporcao: { P: 1, M: 2, G: 1 },
      base: { 0: { P: 1, M: 2, G: 1 } }, atual: { 0: { P: 2, M: 1, G: 1 } }, nomeDaCor: () => "Rosa",
    });
    expect(conferir.current()).toBe("Verifique a proporção. A cor Rosa não segue a proporção do produto.");
    const erro = await salvar();
    expect(erro).not.toBeNull();
    expect(rpcs()).toEqual([]);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(textoDoErro()).toContain("Verifique a proporção. A cor Rosa não segue a proporção do produto.");
  });

  it("controle positivo: com a conferência devolvendo null o MESMO Salvar chama o núcleo (o teste acima não passa no vazio)", async () => {
    await montar();
    conferir.current = () => null;
    expect(await salvar()).toBeNull();
    expect(rpcs()).toContain("salvar_card_planejamento");
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("A-3 — recusa `grade_fora_proporcao` do servidor mostra o NOME da cor", () => {
  it("v1 (ordem 1) → 'A cor Rosa não segue…'; sem 'Cor 1' e sem as chaves do servidor", async () => {
    await montar();
    nomeCor.current = (o) => (o === 1 ? "Rosa" : `Cor ${o}`);
    h.respostas["salvar_card_planejamento"] = [{ code: "P0001", message: 'grade_fora_proporcao: v1 esperado {"38|P": 3, "40|?": 6}' }];
    expect(await salvar()).not.toBeNull();
    const t = textoDoErro();
    expect(t).toContain("Verifique a proporção. A cor Rosa não segue a proporção do produto.");
    expect(t).not.toMatch(/Cor 1|38\|P|40\|\?/);
  });
  it("esperado {} (produto sem proporção) → o texto de 'Defina a proporção'", async () => {
    await montar();
    h.respostas["salvar_card_planejamento"] = [{ code: "P0001", message: "grade_fora_proporcao: v0 esperado {}" }];
    await salvar();
    expect(textoDoErro()).toContain("Defina a proporção no produto antes de preencher a grade.");
  });
});

describe("A-5 — a OC/o recebimento mandam na grade e a tela ainda não sabia", () => {
  it.each(["grade_pela_oc: 123", "grade_real_existe"])("recusa `%s` → a tela relê `plan-comprado-produto` e `plan-cq`", async (msg) => {
    await montar();
    const inv = vi.spyOn(qc, "invalidateQueries");
    h.respostas["salvar_card_planejamento"] = [{ code: "P0001", message: msg }];
    expect(await salvar()).not.toBeNull();
    const chaves = inv.mock.calls.map((c) => JSON.stringify((c[0] as any)?.queryKey));
    expect(chaves).toContain(JSON.stringify(["plan-comprado-produto", "m1"]));
    expect(chaves).toContain(JSON.stringify(["plan-cq", "m1"]));
  });
});

describe("T9 rodada 2 — a criação automática do produto falha: o card segue salvo e a pessoa é avisada", () => {
  const avisos = () => vi.mocked(toast.warning).mock.calls.map((c) => String(c[0]));

  it("`criar_produto_no_card` recusa → o card FOI salvo (núcleo chamado, Salvar sem erro) e o aviso traz o erro em português + 'O card foi salvo, mas o produto não foi criado.'", async () => {
    await montar({ criacaoAutomatica: true });
    h.respostas["criar_produto_no_card"] = [{ code: "42501", message: "permission denied for function criar_produto_no_card" }];
    expect(await salvar()).toBeNull();
    expect(rpcs()).toContain("salvar_card_planejamento");
    expect(rpcs()).toContain("criar_produto_no_card");
    const a = avisos().filter((t) => t.includes("O card foi salvo, mas o produto não foi criado."));
    expect(a).toHaveLength(1);
    expect(a[0]).not.toMatch(/permission denied|criar_produto_no_card/); // o erro vai traduzido, nunca o texto cru do banco
    expect(toast.error).not.toHaveBeenCalled();
  });

  it.each([
    ["card_ja_tem_produto (corrida: outra pessoa ligou um produto antes) → o texto de sempre, sem o prefixo", { code: "P0001", message: "card_ja_tem_produto" }, "Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.", false],
    ["vinculo_origem (a origem do card mudou) → o motivo em português depois de 'O card foi salvo, mas o produto não foi criado.'", { code: "P0001", message: "vinculo_origem" }, "A origem do card não combina com este tipo de produto. Recarregue o card.", true],
    ["o card sumiu (P0002 nao_encontrado: modelo) → o texto próprio de criar produto", { code: "P0002", message: "nao_encontrado: modelo" }, "O card não foi encontrado. Ele pode ter sido excluído por outra pessoa. Recarregue a tela.", true],
    ["módulo desligado (42501, ASCII) → o texto do módulo, não o código cru", { code: "42501", message: "Modulo produto_importado nao habilitado para esta loja" }, null, true],
  ])("recusa da RPC única: %s", async (_n, erro, texto, comPrefixo) => {
    await montar({ criacaoAutomatica: true });
    h.respostas["criar_produto_no_card"] = [erro];
    expect(await salvar()).toBeNull();
    expect(rpcs()).toContain("salvar_card_planejamento"); // o card FOI salvo
    expect(rpcs().filter((n) => n === "criar_produto_no_card")).toHaveLength(1); // uma chamada só: sem tentativa de ligar nem de excluir depois
    expect(rpcs().filter((n) => n.startsWith("excluir"))).toHaveLength(0);
    const a = avisos();
    expect(a).toHaveLength(1);
    if (texto) expect(a[0]).toContain(texto);
    else expect(a[0]).not.toMatch(/Modulo|produto_importado nao/);
    expect(a[0].startsWith("O card foi salvo, mas o produto não foi criado.")).toBe(comPrefixo);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("controle positivo: com `criar_produto_no_card` funcionando, o MESMO Salvar não mostra esse aviso (o teste acima não passa no vazio)", async () => {
    await montar({ criacaoAutomatica: true });
    expect(await salvar()).toBeNull();
    expect(rpcs()).toContain("criar_produto_no_card");
    expect(avisos().filter((t) => t.includes("O card foi salvo, mas o produto não foi criado."))).toHaveLength(0);
  });
});
