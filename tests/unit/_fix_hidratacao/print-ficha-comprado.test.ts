// @vitest-environment happy-dom
// Ficha Técnica do produto COMPRADO (revenda/importado) — o CAD "BARE" do comprado não tem cad_tecidos (rótulo caía em "Variante N")
// nem cad_aviamentos/cad_etiquetas (sem Insumos/Aviamentos até o recebimento da OC). Agora `useFichaData`:
//   - a quantidade que vem do BOM é a PLANEJADA; "Qtd a Enviar" sai em BRANCO (decisão do dono 11/12: quem decide o que sai é a Explosão; 18/dez, T16: vazio ≠ 0);
//   - rotula a grade como CQ/Direcionamento ("1 - COR - APELIDO", do produto espelho);
//   - cai no BOM (modelo_etiquetas/modelo_aviamentos) SÓ quando a lista do CAD vem vazia (nunca soma);
//   - P-57: `isReady`/erro cobrem as leituras novas E as do CAD (aviamentos/insumos/observações): nada imprime com leitura pendente,
//     falha => aviso com "Tentar de novo" e a impressão NUNCA sai sozinha quando a leitura se recupera.
// Interno: comportamento de antes (nenhuma leitura nova).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  return { supabase: FAKE.supabase };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { montar, esperar, aguardar } from "./dom-helpers";
import { PrintFicha } from "@/components/producao/PrintFicha";
import { FichaTecnica } from "@/components/producao/FichaTecnica";
import { fmtNum } from "@/lib/format";

let desmontar: (() => Promise<void>) | null = null;
const imprimir = vi.fn();
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const texto = () => document.body.textContent ?? "";
const erroComRetry = () => toastMock.error.mock.calls.find((c) => c[1]?.action?.label === "Tentar de novo");
// "Leu o BOM" = leu os ITENS do BOM. A leitura da PERDA (`ft-bom-loss`, loss-geral T4: SEMPRE ligada, a ficha do CAD também usa) é à parte (`leuPerda`).
const leuPerda = (tabela: string) => FAKE.chamadas.some((c) => c.tabela === tabela && c.op === "select" && (c.colunas ?? "").includes("loss_percent"));
const leu = (tabela: string) => FAKE.chamadas.some((c) => c.tabela === tabela && c.op === "select" && !(c.colunas ?? "").includes("loss_percent"));

// grade do modelo: 3 variantes; total geral 70; tamanho 40|M = 20 + 10 + 10 = 40
const GRADES = [
  { modelo_id: "m1", variante_numero: 1, grades: { "38|P": 10, "40|M": 20, "42|G": 5 }, grade_total: 35 },
  { modelo_id: "m1", variante_numero: 2, grades: { "38|P": 5, "40|M": 10, "42|G": 5 }, grade_total: 20 },
  { modelo_id: "m1", variante_numero: 3, grades: { "38|P": 0, "40|M": 10, "42|G": 5 }, grade_total: 15 },
];

function semear(origem: "interno" | "revenda" | "importado") {
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "CAMISETA", ref: "TPSM0051", tenant_id: "t1", origem }];
  FAKE.linhas.modelo_grades = GRADES.map((g) => ({ ...g }));
  FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }];
}
// BOM do produto comprado (o embed vem pronto: o FAKE não resolve relações)
function semearBomComprado() {
  FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 2, numero: 1, etiquetas: { nome: "KIT ESSENTIALS", tamanho: null }, cor: null }];
  FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", numero: 1, consumo: 0.1, aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: { cor: { nome: "BRANCO" }, apelido: null } }];
}
const VARIANTES = [
  { ordem: 1, cor: { nome: "OFF WHITE" }, apelido: { nome: "OFF WHITE" } },
  { ordem: 2, cor: { nome: "PRETO" }, apelido: null },
  { ordem: 3, cor: { nome: "AZUL" }, apelido: { nome: "MARINHO" } },
];
function semearProdutoRevenda() {
  FAKE.linhas.produtos_acabados = [{ id: "pa1", modelo_id: "m1", variantes: VARIANTES.map((v) => ({ ...v })) }];
}
function semearCadInterno() {
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
  FAKE.linhas.cad_etiquetas = [{ id: "ce1", cad_id: "c1", etiqueta_id: "e1", cor_id: null, consumo: 3, quantidade_planejada: 9, quantidade_enviar: 9, enviar_por_tamanho: {}, etiquetas: { nome: "ETIQUETA CAD", tamanho: null }, cor: null }];
  FAKE.linhas.cad_aviamentos = [{ id: "ca1", cad_id: "c1", numero: 1, aviamento_id: "av9", consumo: 1, quantidade_enviar: 70, quantidade_separar: 70, aviamentos: { codigo_nome: "BOTAO CAD", preco: 1 }, variante: null }];
}

beforeEach(() => {
  FAKE.reset();
  imprimir.mockClear();
  (window as any).print = imprimir;
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const ficha = (qc: QueryClient) => createElement(QueryClientProvider, { client: qc }, createElement(FichaTecnica, { modeloId: "m1" }));
const imprimirEl = (qc: QueryClient, token: number) =>
  createElement(QueryClientProvider, { client: qc }, createElement(PrintFicha, { modeloId: "m1", kind: "tecnica", token }));

describe("FichaTecnica — produto REVENDA com BOM e sem cad_etiquetas/cad_aviamentos", () => {
  it("grade rotulada '1 - COR - APELIDO' (igual a CQ/Direcionamento), nunca 'Variante N'", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("1 - OFF WHITE - OFF WHITE"), "rótulo do produto na grade", 4000);
    expect(texto()).toContain("2 - PRETO");
    expect(texto()).not.toContain("2 - PRETO - ");
    expect(texto()).toContain("3 - AZUL - MARINHO");
    expect(texto()).not.toContain("Variante 1");
    expect(texto()).not.toContain("Variante 2");
  });

  it("sai a seção Insumos (do BOM) com a quantidade pela grade do modelo (consumo × grade total, sem vínculo)", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("KIT ESSENTIALS"), "insumo do BOM", 4000);
    expect(texto()).toContain("Insumos");
    expect(texto()).toContain("Geral");
    // Planejada = consumo × total geral (2 × 70 = 140); a Enviar em BRANCO (é decisão da Explosão, não do BOM)
    const ins = Array.from(document.querySelectorAll("tr")).find((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS"))!;
    const tds = Array.from(ins.querySelectorAll("td")).map((td) => td.textContent);
    expect(tds).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(140), ""]);
  });

  it("sai o aviamento do BOM (consumo × grade total na planejada; a enviar em BRANCO)", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("LASTEX"), "aviamento do BOM", 4000);
    const av = Array.from(document.querySelectorAll("tr")).find((tr) => (tr.textContent ?? "").includes("LASTEX"))!;
    const tds = Array.from(av.querySelectorAll("td")).map((td) => td.textContent);
    expect(tds).toEqual(["LASTEX", fmtNum(0.1), fmtNum(7), ""]);
  });

  it("insumo vinculado a 1 tamanho: UMA linha com consumo × peças do tamanho (40|M = 40 → 80)", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda();
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: "40|M", variantes_etiqueta: [] }];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("KIT ESSENTIALS"), "insumo vinculado", 4000);
    const ins = Array.from(document.querySelectorAll("tr")).filter((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS"));
    expect(ins).toHaveLength(1);
    expect(Array.from(ins[0].querySelectorAll("td")).map((td) => td.textContent)).toEqual(["KIT ESSENTIALS", "—", "M · 40", fmtNum(80), ""]);
  });

  it("importado: mesma coisa, lendo produtos_importados", async () => {
    semear("importado"); semearBomComprado();
    FAKE.linhas.produtos_importados = [{ id: "pi1", modelo_id: "m1", variantes: VARIANTES.map((v) => ({ ...v })) }];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("1 - OFF WHITE - OFF WHITE"), "rótulo do importado", 4000);
    expect(texto()).toContain("KIT ESSENTIALS");
    expect(leu("produtos_importados")).toBe(true);
    expect(leu("produtos_acabados")).toBe(false);
  });

  it("CAD COM insumos/aviamentos (pós-recebimento): imprime SÓ o CAD, o BOM não é somado", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda(); semearCadInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("ETIQUETA CAD") && texto().includes("BOTAO CAD"), "linhas do CAD", 4000);
    expect(texto()).not.toContain("KIT ESSENTIALS");
    expect(texto()).not.toContain("LASTEX");
    // o rótulo da grade segue vindo do produto (o CAD de comprado não tem Tecido 1)
    expect(texto()).toContain("1 - OFF WHITE - OFF WHITE");
  });

  it("só uma lista vazia no CAD cai no BOM (aviamentos do CAD presentes, insumos vazios => insumos do BOM)", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda(); semearCadInterno();
    FAKE.linhas.cad_etiquetas = [];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("KIT ESSENTIALS") && texto().includes("BOTAO CAD"), "insumo do BOM + aviamento do CAD", 4000);
    expect(texto()).not.toContain("LASTEX");
  });
});

describe("FichaTecnica — produto INTERNO: nada muda (com CAD); sem CAD lê o BOM salvo (Parte 2)", () => {
  it("sem CAD (antes da Explosão): grade em 'Variante N' (sem Tecido 1 no BOM), NUNCA o produto espelho de comprado; insumos/aviamentos vêm do BOM salvo", async () => {
    semear("interno"); semearBomComprado(); semearProdutoRevenda();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("KIT ESSENTIALS") && texto().includes("LASTEX"), "BOM salvo do interno", 4000);
    expect(texto()).toContain("Variante 1");
    expect(texto()).not.toContain("OFF WHITE");
    // o produto espelho é coisa de COMPRADO: interno nunca o lê
    for (const t of ["produtos_acabados", "produtos_importados"]) expect(leu(t), t).toBe(false);
    // antes da Explosão = a leitura do BOM (Parte 2); a regra completa está em print-ficha-antes-explosao.test.ts
    for (const t of ["modelo_etiquetas", "modelo_aviamentos"]) expect(leu(t), t).toBe(true);
  });

  it("com CAD: imprime o CAD (insumos/aviamentos de sempre) e não lê o BOM", async () => {
    semear("interno"); semearBomComprado(); semearCadInterno();
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await aguardar(() => texto().includes("ETIQUETA CAD") && texto().includes("BOTAO CAD"), "linhas do CAD", 4000);
    expect(texto()).not.toContain("KIT ESSENTIALS");
    for (const t of ["produtos_acabados", "produtos_importados", "modelo_etiquetas", "modelo_aviamentos"]) expect(leu(t), t).toBe(false);
    // a PERDA do BOM é lida sempre (loss-geral T4), à parte dos itens do BOM
    for (const t of ["modelo_etiquetas", "modelo_aviamentos"]) expect(leuPerda(t), t).toBe(true);
  });

  it("interno com lista do CAD vazia continua vazia (o BOM NÃO é fallback do interno)", async () => {
    semear("interno"); semearBomComprado(); semearCadInterno();
    FAKE.linhas.cad_etiquetas = []; FAKE.linhas.cad_aviamentos = [];
    const m = await montar(ficha(novoQc()));
    desmontar = m.desmontar;
    await esperar(600);
    expect(texto()).toContain("Variante 1");
    expect(texto()).not.toContain("KIT ESSENTIALS");
    expect(texto()).not.toContain("LASTEX");
  });
});

describe("PrintFicha — P-57: não imprime com leitura pendente; falha => aviso + nunca imprime sozinho", () => {
  // Cada leitura SEGURADA: nada imprime (passado o piso de 400 ms), e ao soltar imprime exatamente 1×.
  const PENDENTES: { nome: string; origem: "interno" | "revenda"; tabela: string }[] = [
    { nome: "produto espelho (variantes)", origem: "revenda", tabela: "produtos_acabados" },
    { nome: "BOM de insumos (comprado, CAD vazio)", origem: "revenda", tabela: "modelo_etiquetas" },
    { nome: "BOM de aviamentos (comprado, CAD vazio)", origem: "revenda", tabela: "modelo_aviamentos" },
    { nome: "aviamentos do CAD", origem: "interno", tabela: "cad_aviamentos" },
    { nome: "insumos do CAD", origem: "interno", tabela: "cad_etiquetas" },
    { nome: "observações", origem: "interno", tabela: "modelo_observacoes" },
  ];
  for (const P of PENDENTES) {
    it(`${P.nome} [${P.tabela}]: segurada => não imprime; solta => imprime 1×`, async () => {
      semear(P.origem);
      if (P.origem === "revenda") { semearBomComprado(); semearProdutoRevenda(); } else { semearCadInterno(); }
      const soltar = FAKE.segurar(P.tabela);
      const m = await montar(imprimirEl(novoQc(), 1));
      desmontar = m.desmontar;
      await esperar(1200); // > piso de 400 ms: o resto estaria pronto
      expect(imprimir).not.toHaveBeenCalled();
      soltar();
      await aguardar(() => imprimir.mock.calls.length >= 1, "impressão depois de soltar a leitura", 6000);
      await esperar(600);
      expect(imprimir).toHaveBeenCalledTimes(1);
    });
  }

  // loss-geral T4: com insumos/aviamentos já no CAD os ITENS do BOM seguem desnecessários, mas a PERDA do BOM (mesmas tabelas, outra query) é lida
  // sempre — o CAD guarda a base sem perda, e a ficha nunca imprime a planejada sem perda como se fosse a certa. Segurada => espera.
  it("comprado com insumos já no CAD: a PERDA do BOM (mesma tabela) é necessária — segurada não imprime; solta imprime 1×", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda(); semearCadInterno();
    const soltarEti = FAKE.segurar("modelo_etiquetas");
    const soltarAvi = FAKE.segurar("modelo_aviamentos");
    const m = await montar(imprimirEl(novoQc(), 1));
    desmontar = m.desmontar;
    await esperar(1200);
    expect(imprimir).not.toHaveBeenCalled();
    soltarEti(); soltarAvi();
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão depois da perda", 6000);
    await esperar(600);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });

  // Falha da 1ª carga: aviso com "Tentar de novo", NÃO imprime; recupera ao tentar de novo, NÃO imprime sozinho; novo clique imprime.
  const FALHAS: { nome: string; origem: "interno" | "revenda"; tabela: string; n: number }[] = [
    { nome: "produto espelho (retry:1 = 2 leituras)", origem: "revenda", tabela: "produtos_acabados", n: 2 },
    // `modelo_etiquetas`/`modelo_aviamentos` são lidas por 2 queries (itens do BOM + PERDA, loss-geral T4), cada uma com 2 tentativas = 4 leituras
    { nome: "BOM de insumos (retry:1 = 4 leituras: itens + perda)", origem: "revenda", tabela: "modelo_etiquetas", n: 4 },
    { nome: "BOM de aviamentos (retry:1 = 4 leituras: itens + perda)", origem: "revenda", tabela: "modelo_aviamentos", n: 4 },
    { nome: "aviamentos do CAD", origem: "interno", tabela: "cad_aviamentos", n: 1 },
    { nome: "insumos do CAD", origem: "interno", tabela: "cad_etiquetas", n: 1 },
    { nome: "observações", origem: "interno", tabela: "modelo_observacoes", n: 1 },
    { nome: "CAD (decide se há CAD)", origem: "interno", tabela: "cad", n: 1 },
    { nome: "modelo (decide a origem)", origem: "interno", tabela: "modelos", n: 1 },
    { nome: "grade do modelo", origem: "interno", tabela: "modelo_grades", n: 1 },
    { nome: "tecidos do CAD", origem: "interno", tabela: "cad_tecidos", n: 1 },
  ];
  for (const F of FALHAS) {
    it(`falha em ${F.nome} [${F.tabela}]: aviso + sem imprimir; recupera sem imprimir sozinho; novo clique imprime`, async () => {
      semear(F.origem);
      if (F.origem === "revenda") { semearBomComprado(); semearProdutoRevenda(); } else { semearCadInterno(); }
      FAKE.falhar(F.tabela, F.n);
      const qc = novoQc();
      const m = await montar(imprimirEl(qc, 1));
      desmontar = m.desmontar;
      await aguardar(() => !!erroComRetry(), "toast de erro com Tentar de novo", 8000);
      expect(imprimir).not.toHaveBeenCalled();

      await act(async () => { erroComRetry()![1].action.onClick(); }); // refaz a leitura que falhou
      await esperar(1200); // > piso de 400 ms do disparo antigo
      expect(imprimir).not.toHaveBeenCalled();

      await act(async () => { m.root.render(imprimirEl(qc, 2)); });
      await aguardar(() => imprimir.mock.calls.length === 1, "impressão no novo clique", 6000);
    });
  }

  // loss-geral T4: os ITENS do BOM só importam quando a lista do CAD vem vazia, mas a PERDA do BOM é lida sempre (RF-2): se ela falha, a ficha NÃO
  // imprime com a planejada sem perda — aviso com "Tentar de novo"; recupera sem imprimir sozinha; novo clique imprime.
  it("com insumos/aviamentos no CAD, a falha da PERDA do BOM trava a impressão (aviso + Tentar de novo); recupera sem imprimir sozinha", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda(); semearCadInterno();
    // 4 leituras por tabela: a query da perda gasta 2 (tentativa + retry); os itens do BOM ligam de relance enquanto o CAD ainda carrega e gastam parte das falhas
    FAKE.falhar("modelo_etiquetas", 4); FAKE.falhar("modelo_aviamentos", 4);
    const qc = novoQc();
    const m = await montar(imprimirEl(qc, 1));
    desmontar = m.desmontar;
    await aguardar(() => !!erroComRetry(), "toast de erro com Tentar de novo", 8000);
    expect(imprimir).not.toHaveBeenCalled();
    await act(async () => { erroComRetry()![1].action.onClick(); });
    await esperar(1200);
    expect(imprimir).not.toHaveBeenCalled();
    await act(async () => { m.root.render(imprimirEl(qc, 2)); });
    await aguardar(() => imprimir.mock.calls.length === 1, "impressão no novo clique", 6000);
  });

  it("1 único window.print (re-render do pai na janela de 'settle' não cancela nem duplica) — comprado", async () => {
    semear("revenda"); semearBomComprado(); semearProdutoRevenda();
    const qc = novoQc();
    const el = (n: number) =>
      createElement(QueryClientProvider, { client: qc }, createElement("div", { "data-n": n }, createElement(PrintFicha, { modeloId: "m1", kind: "tecnica", token: 1 })));
    const m = await montar(el(0));
    desmontar = m.desmontar;
    for (let i = 1; i <= 3; i++) { await act(async () => { m.root.render(el(i)); }); await esperar(40); }
    await aguardar(() => imprimir.mock.calls.length >= 1, "impressão", 6000);
    await esperar(600);
    expect(imprimir).toHaveBeenCalledTimes(1);
  });
});
