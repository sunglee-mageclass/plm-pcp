// @vitest-environment happy-dom
// E2 (grade PA/PI ↔ card em mão dupla, Deploy E parte d) — Task 9: o Sheet do card COMPRADO mostra quem manda na grade.
//   oc    → grade só leitura + "Ajuste pela OC nº X."            real → só leitura + bloco "Planejada × Real"
//   livre → cada cor ganha o campo "Total" (refaz a linha pela proporção) + "Usar sugestão" na linha fora da proporção
//   erro/carregando → só leitura, nunca tratado como livre.  Salvar com cor fora da proporção não chama a RPC.
// Sem JSX (arquivo .ts): `createElement`.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./_fix_hidratacao/fake-supabase")).FAKE.supabase }));

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { aguardar, digitar, clicar, botaoPorTexto } from "./_fix_hidratacao/dom-helpers";
import { useGradeComprado } from "@/components/planejamento/planejamento-detail/useGradeComprado";
import { GradeRevendaSecao } from "@/components/planejamento/planejamento-detail/RevendaSetores";
import {
  conferirProporcaoParaSalvar, coresMudadas, donoEfetivo, ocDifereDoCard, TEXTO_NAO_CARREGOU_GRADE, TEXTO_ORIGEM_COM_OC,
} from "@/components/planejamento/planejamento-detail/grade-comprado-ui";
import {
  TEXTO_GRADE_REAL_EXISTE, TEXTO_OC_DIFERE_CUSTO_FECHADO, TEXTO_SEM_PROPORCAO, TEXTO_VERIFIQUE_PROPORCAO, textoAvisoGradePelaOc,
} from "@/lib/grade-comprado";
import type { OcProdutoInfo } from "@/lib/oc-produto-vinculo";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const P = "36|PP", M = "40|M", G = "42|G";
const PROP = { [P]: 1, [M]: 2, [G]: 1 };
const oc = (extra: Partial<OcProdutoInfo> = {}): OcProdutoInfo => ({
  id: "oc1", numero: "BELDIV-00123", status: "encomendado", ocStatus: "encomendado", nProdutos: 1, qtd_total: 8, valor_unitario_real: 0,
  grade_detalhe: {}, valor_unitario: 0, desconto_pct: 0, ...extra,
});
const cqNada = { carregando: false, erro: false, confirmado: false };

describe("donoEfetivo — OC + Controle de Qualidade + erro de leitura", () => {
  const base = { aplicavel: true, carregandoProduto: false, erroProduto: false, oc: null as OcProdutoInfo | null, custoFechado: false, cq: cqNada };
  it("sem OC e sem CQ confirmado: livre", () => expect(donoEfetivo(base).estado).toBe("livre"));
  it("OC encomendada: oc, com o número", () => {
    const d = donoEfetivo({ ...base, oc: oc() });
    expect(d.estado).toBe("oc");
    expect(d.ocNumero).toBe("BELDIV-00123");
  });
  it("item recebido: real", () => expect(donoEfetivo({ ...base, oc: oc({ status: "recebido" }) }).estado).toBe("real"));
  it("CQ confirmado SEM item recebido também é real (o servidor diz real nesse caso)", () => {
    expect(donoEfetivo({ ...base, cq: { ...cqNada, confirmado: true } }).estado).toBe("real");
    expect(donoEfetivo({ ...base, oc: oc(), cq: { ...cqNada, confirmado: true } }).estado).toBe("real");
  });
  it("leitura com erro NUNCA vira livre (produto/OC ou CQ)", () => {
    expect(donoEfetivo({ ...base, erroProduto: true }).estado).toBe("erro");
    expect(donoEfetivo({ ...base, cq: { ...cqNada, erro: true } }).estado).toBe("erro");
  });
  it("ainda carregando: carregando (só leitura), nunca livre", () => {
    expect(donoEfetivo({ ...base, carregandoProduto: true }).estado).toBe("carregando");
    expect(donoEfetivo({ ...base, cq: { ...cqNada, carregando: true } }).estado).toBe("carregando");
  });
  it("não se aplica (card interno / módulo desligado): livre, sem mexer em nada", () => {
    expect(donoEfetivo({ ...base, aplicavel: false, erroProduto: true }).estado).toBe("livre");
  });
  it("custo fechado só passa adiante", () => expect(donoEfetivo({ ...base, oc: oc(), custoFechado: true }).custoFechado).toBe(true));
});

describe("regras puras da tela", () => {
  it("coresMudadas: só a cor cuja linha mudou neste Salvar (como o servidor)", () => {
    expect(coresMudadas({ 0: { [P]: 1, [M]: 2, [G]: 1 }, 1: { [P]: 5 } }, { 0: { [P]: 1, [M]: 2, [G]: 1 }, 1: { [P]: 6 } })).toEqual([1]);
    expect(coresMudadas({ 0: { [P]: 1 } }, { 0: { [P]: 1, [M]: 0 } })).toEqual([]); // zero não é mudança
    expect(coresMudadas({ 0: { [P]: 1 } }, {})).toEqual([0]); // linha que sumiu
  });
  it("conferirProporcaoParaSalvar: cor fora da proporção devolve 'Verifique a proporção.' com o NOME da cor", () => {
    const msg = conferirProporcaoParaSalvar({
      acessorio: false, proporcao: PROP, base: { 0: { [P]: 1, [M]: 2, [G]: 1 } }, atual: { 0: { [P]: 3, [M]: 1 } }, nomeDaCor: () => "Azul Marinho",
    });
    expect(msg).toContain(TEXTO_VERIFIQUE_PROPORCAO);
    expect(msg).toContain("Azul Marinho");
  });
  it("na proporção: nada a avisar; cor que não mudou não entra (dado antigo fora da proporção não trava o Salvar)", () => {
    const antiga = { 0: { [P]: 3, [M]: 1 } };
    expect(conferirProporcaoParaSalvar({ acessorio: false, proporcao: PROP, base: antiga, atual: antiga, nomeDaCor: () => "X" })).toBeNull();
    expect(conferirProporcaoParaSalvar({ acessorio: false, proporcao: PROP, base: {}, atual: { 0: { [P]: 2, [M]: 4, [G]: 2 } }, nomeDaCor: () => "X" })).toBeNull();
  });
  it("produto sem proporção positiva: TEXTO_SEM_PROPORCAO; Acessórios (UN) segue livre", () => {
    expect(conferirProporcaoParaSalvar({ acessorio: false, proporcao: { [P]: 0 }, base: {}, atual: { 0: { [P]: 2 } }, nomeDaCor: () => "X" })).toBe(TEXTO_SEM_PROPORCAO);
    expect(conferirProporcaoParaSalvar({ acessorio: true, proporcao: {}, base: {}, atual: { 0: { UN: 7 } }, nomeDaCor: () => "X" })).toBeNull();
  });
  it("ocDifereDoCard: a pedida da OC contra a linha do card (custo fechado não deixa a OC chegar)", () => {
    const o = oc({ grade_detalhe: { "0": { [P]: { pedida: 2, recebida: 0, defeito: 0 }, [M]: { pedida: 4, recebida: 0, defeito: 0 } } } });
    expect(ocDifereDoCard(o, { 0: { [P]: 2, [M]: 4 } })).toBe(false);
    expect(ocDifereDoCard(o, { 0: { [P]: 1, [M]: 2 } })).toBe(true);
    expect(ocDifereDoCard(null, { 0: { [P]: 1 } })).toBe(false);
  });
  it("textos: nada de jargão", () => {
    expect(TEXTO_NAO_CARREGOU_GRADE).toContain("Não foi possível carregar");
    expect(TEXTO_ORIGEM_COM_OC).toBe("Este card já tem OC ou grade recebida: a origem não pode mais ser trocada.");
  });
});

// ── o hook: lê o item da OC pelo embed e devolve o dono ────────────────────────────────────────────────────────────────
function montarHook(opts: { origem?: "revenda" | "importado"; custoFechado?: boolean; cq?: typeof cqNada } = {}) {
  const revRef = { current: 5 as number | null };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = { atual: null as ReturnType<typeof useGradeComprado> | null };
  const aoEditar = vi.fn();
  function Harness() {
    ref.atual = useGradeComprado({
      modeloId: "m1", isEdit: true, origem: opts.origem ?? "revenda", moduloOn: true, grupos: [], tenantIdAtivo: "t1", revRef, aoEditar,
      custoFechado: opts.custoFechado ?? false, cq: opts.cq ?? cqNada,
    });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness))); });
  return { ref, aoEditar, desmontar: () => { act(() => { root.unmount(); }); container.remove(); } };
}

const produto = (extra: Record<string, unknown> = {}) => ({
  id: "p1", modelo_id: "m1", colecao_id: null, grupo_id: null, grade_proporcao: PROP,
  variantes: [{ ordem: 0, cor: { nome: "Azul" }, apelido: null }, { ordem: 1, cor: { nome: "Preto" }, apelido: null }],
  oc_item: [] as unknown[], ...extra,
});
const itemOc = (status: string) => ({ id: "it1", status, qtd_total: 8, grade_detalhe: {}, oc: { id: "oc1", numero: "BELDIV-00123", status, itens: [{ count: 1 }] } });

describe("useGradeComprado — dono da grade", () => {
  beforeEach(() => {
    FAKE.reset();
    FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: [P, M, G] }];
    FAKE.linhas.modelo_grades = [];
    FAKE.linhas.produtos_acabados = [produto()];
    FAKE.linhas.produtos_importados = [produto()];
  });

  it("sem item de OC: livre", async () => {
    const { ref, desmontar } = montarHook();
    await aguardar(() => ref.atual!.gradeSeeded && ref.atual!.dono.estado === "livre", "dono livre");
    desmontar();
  });
  it("item encomendado no embed: oc, com o número da OC", async () => {
    FAKE.linhas.produtos_acabados = [produto({ oc_item: [itemOc("encomendado")] })];
    const { ref, desmontar } = montarHook();
    await aguardar(() => ref.atual!.dono.estado === "oc", "dono oc");
    expect(ref.atual!.dono.ocNumero).toBe("BELDIV-00123");
    desmontar();
  });
  it("item recebido: real. No importado vale o embed do importado", async () => {
    FAKE.linhas.produtos_importados = [produto({ oc_item: [itemOc("recebido")] })];
    const { ref, desmontar } = montarHook({ origem: "importado" });
    await aguardar(() => ref.atual!.dono.estado === "real", "dono real");
    desmontar();
  });
  it("CQ confirmado (sem item recebido): real", async () => {
    const { ref, desmontar } = montarHook({ cq: { ...cqNada, confirmado: true } });
    await aguardar(() => ref.atual!.dono.estado === "real", "dono real pelo CQ");
    desmontar();
  });
  it("a leitura do produto falhou: erro (nunca livre)", async () => {
    FAKE.falhar("produtos_acabados", 1);
    const { ref, desmontar } = montarHook();
    await aguardar(() => ref.atual!.dono.estado === "erro", "dono erro");
    desmontar();
  });
  it("CQ ainda carregando: carregando", async () => {
    const { ref, desmontar } = montarHook({ cq: { ...cqNada, carregando: true } });
    await aguardar(() => ref.atual!.gradeSeeded, "semeada");
    expect(ref.atual!.dono.estado).toBe("carregando");
    desmontar();
  });
  it("Total da cor refaz a linha pela proporção (maior resto) e marca a ficha (aoEditar)", async () => {
    const { ref, aoEditar, desmontar } = montarHook();
    await aguardar(() => ref.atual!.gradeSeeded && !!ref.atual!.produto, "pronto");
    act(() => { ref.atual!.setTotalLinhaRevenda(0, 8); });
    expect(ref.atual!.gradeRevenda[0]).toEqual({ [P]: 2, [M]: 4, [G]: 2 });
    expect(ref.atual!.totalLinhaRevenda(0)).toBe(8);
    expect(aoEditar).toHaveBeenCalled();
    act(() => { ref.atual!.setTotalLinhaRevenda(0, 0); });
    expect(ref.atual!.totalLinhaRevenda(0)).toBe(0);
    desmontar();
  });
  it("produto sem peso na proporção: semProporcao", async () => {
    FAKE.linhas.produtos_acabados = [produto({ grade_proporcao: { [P]: 0 } })];
    const { ref, desmontar } = montarHook();
    await aguardar(() => !!ref.atual!.produto, "produto");
    expect(ref.atual!.semProporcao).toBe(true);
    desmontar();
  });
});

// ── a seção "Grade" na tela ────────────────────────────────────────────────────────────────────────────────────────────
async function montarSecao(gc: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(GradeRevendaSecao as any, { gc, numero: 9 }))); });
  await clicar(container.querySelector<HTMLElement>('[data-secao="grade_revenda"] button, [data-secao="grade_revenda"] [role="button"]')!);
  return { container, desmontar: () => { act(() => root.unmount()); container.remove(); } };
}
const gcBase = (extra: Record<string, unknown> = {}) => {
  const grade: Record<number, Record<string, number>> = { 0: { [P]: 1, [M]: 2, [G]: 1 }, 1: { [P]: 3, [M]: 1 } };
  const soma = (o: number) => Object.values(grade[o] ?? {}).reduce((s, v) => s + v, 0);
  return {
    origem: "revenda", produto: { id: "p1", grade_proporcao: PROP }, produtoLoading: false, produtoError: false,
    gradeRevenda: grade, tamanhosRevenda: [P, M, G],
    variantesRevenda: [{ ordem: 0, cor: { nome: "Azul" }, apelido: null }, { ordem: 1, cor: { nome: "Preto" }, apelido: null }],
    setCelulaGradeRevenda: vi.fn(), totalLinhaRevenda: soma, totalColunaRevenda: () => 4, totalGeralRevenda: 8,
    setLinhaGradeRevenda: vi.fn(), setTotalLinhaRevenda: vi.fn(),
    acessorio: false, proporcao: PROP, semProporcao: false,
    dono: { estado: "livre", ocNumero: null, custoFechado: false }, oc: null, ocDifere: false,
    ...extra,
  };
};
const travado = (el: Element) => (el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null;

describe("GradeRevendaSecao — dono da grade", () => {
  let fim: (() => void) | null = null;
  beforeEach(() => { fim?.(); fim = null; document.body.innerHTML = ""; });

  it("livre: cada cor tem o campo Total; digitar refaz a linha; a cor fora da proporção mostra a linha sugerida e 'Usar sugestão'", async () => {
    const gc = gcBase();
    const m = await montarSecao(gc); fim = m.desmontar;
    const total = m.container.querySelector<HTMLInputElement>('[data-colab-path="grade-revenda-total:0"]');
    expect(total, "campo Total da 1ª cor").not.toBeNull();
    await digitar(total!, "12");
    expect(gc.setTotalLinhaRevenda).toHaveBeenCalledWith(0, 12);
    // Preto (3 PP + 1 M = 4 peças) não segue 1:2:1 → sugestão 1 PP · 2 M · 1 G
    expect(m.container.textContent).toContain("não segue a proporção");
    const usar = botaoPorTexto("Usar sugestão");
    expect(usar, "botão Usar sugestão").not.toBeNull();
    await clicar(usar!);
    expect(gc.setLinhaGradeRevenda).toHaveBeenCalledWith(1, { [P]: 1, [M]: 2, [G]: 1 });
    expect(m.container.querySelectorAll("button").length).toBeGreaterThan(0);
  });
  it("oc: só leitura + 'Ajuste pela OC nº X.'; o handler não grava mesmo com a digitação forçada", async () => {
    const gc = gcBase({ dono: { estado: "oc", ocNumero: "BELDIV-00123", custoFechado: false } });
    const m = await montarSecao(gc); fim = m.desmontar;
    expect(m.container.textContent).toContain(textoAvisoGradePelaOc("BELDIV-00123"));
    const celula = m.container.querySelector<HTMLInputElement>('[data-colab-path="grade-revenda:0:36|PP"]')!;
    expect(travado(celula)).toBe(true);
    await digitar(celula, "9");
    expect(gc.setCelulaGradeRevenda).not.toHaveBeenCalled();
    expect(m.container.querySelector('[data-colab-path="grade-revenda-total:0"]')).toBeNull();
    expect(botaoPorTexto("Usar sugestão")).toBeNull();
  });
  it("oc com custo fechado e a OC diferente da grade: mostra TEXTO_OC_DIFERE_CUSTO_FECHADO", async () => {
    const m = await montarSecao(gcBase({ dono: { estado: "oc", ocNumero: "X1", custoFechado: true }, ocDifere: true })); fim = m.desmontar;
    expect(m.container.textContent).toContain(TEXTO_OC_DIFERE_CUSTO_FECHADO);
  });
  it("real: só leitura + aviso + bloco 'Planejada × Real'", async () => {
    const o = oc({ status: "recebido", grade_detalhe: { "0": { [P]: { pedida: 1, recebida: 1, defeito: 0 } } } });
    const m = await montarSecao(gcBase({ dono: { estado: "real", ocNumero: "BELDIV-00123", custoFechado: false }, oc: o })); fim = m.desmontar;
    expect(m.container.textContent).toContain(TEXTO_GRADE_REAL_EXISTE);
    expect(m.container.textContent).toContain("Planejada × Real");
    expect(travado(m.container.querySelector('[data-colab-path="grade-revenda:0:36|PP"]')!)).toBe(true);
  });
  it("real em só ALGUMAS cores: a cor sem real lançada no CAD mostra “—” (nunca “0”) e a cor com real mostra o número", async () => {
    const o = oc({ status: "recebido", grade_detalhe: {} });
    const gradeReal = { 0: { [P]: 1, [M]: 2, [G]: 1 } };            // só a cor 0 (Azul) tem real no CAD; a cor 1 (Preto) ainda não
    const m = await montarSecao(gcBase({ dono: { estado: "real", ocNumero: "BELDIV-00123", custoFechado: false }, oc: o, gradeReal })); fim = m.desmontar;
    const bloco = m.container.querySelector('[data-testid="bloco-planejada-real"]')!;
    const linhas = Array.from(bloco.querySelectorAll("tbody tr")).map((tr) => (tr.textContent ?? "").replace(/\s+/g, " "));
    expect(linhas[0]).toContain("Azul");
    expect(linhas[0]).toContain("1 / 1");
    expect(linhas[0]).toContain("4 / 4");
    expect(linhas[1]).toContain("Preto");
    expect(linhas[1]).toContain("3 / —");
    expect(linhas[1]).toContain("4 / —");                           // o total da cor também
    expect(linhas[1]).not.toMatch(/\/ 0/);
    expect(bloco.textContent).toContain("“—” = grade real ainda não lançada nesta cor.");
    expect(bloco.textContent).not.toContain("A grade real ainda não foi lançada.");
  });
  it("erro de leitura: 'Não foi possível carregar', sem grade editável", async () => {
    const m = await montarSecao(gcBase({ dono: { estado: "erro", ocNumero: null, custoFechado: false } })); fim = m.desmontar;
    expect(m.container.textContent).toContain(TEXTO_NAO_CARREGOU_GRADE);
    expect(m.container.querySelector('[data-colab-path="grade-revenda:0:36|PP"]') === null
      || travado(m.container.querySelector('[data-colab-path="grade-revenda:0:36|PP"]')!)).toBe(true);
  });
  it("produto sem proporção: TEXTO_SEM_PROPORCAO", async () => {
    const m = await montarSecao(gcBase({ semProporcao: true })); fim = m.desmontar;
    expect(m.container.textContent).toContain(TEXTO_SEM_PROPORCAO);
  });
});

// ── o Salvar: a conferência da proporção vem ANTES de qualquer chamada ao servidor ────────────────────────────────────────────
describe("Salvar com cor fora da proporção — nada vai ao servidor", () => {
  const save = readFileSync("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
  const detalhe = readFileSync("src/components/planejamento/PlanejamentoDetail.tsx", "utf8");
  it("o `mutationFn` lê a conferência e lança o aviso ANTES da leitura da grade do servidor e de qualquer RPC (o único `await` anterior é o ramo 'só Peça Teste', que não grava a grade)", () => {
    const guarda = save.indexOf("conferirGradeRef?.current?.()");
    expect(guarda).toBeGreaterThan(0);
    expect(save.indexOf("throw erroValidacao(gradeForaProporcao)")).toBeGreaterThan(guarda);
    expect(guarda).toBeLessThan(save.indexOf("await lerGradeServidorComprado("));
    const entre = save.slice(save.indexOf("const d = draftParaSalvar(draftLiveRef.current, draft);"), guarda);
    expect(entre).not.toMatch(/\bawait\s/); // nada assíncrono entre o rascunho congelado e a conferência
  });
  it("o Sheet entrega a conferência (só com a grade editada e a grade livre) e a Origem trava com OC/real", () => {
    expect(detalhe).toContain("conferirGradeRef,");
    expect(detalhe).toContain('gradeComprado.dono.estado !== "livre") return null');
    expect(detalhe).toContain("TEXTO_ORIGEM_COM_OC");
  });
});
