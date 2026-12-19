// @vitest-environment happy-dom
// E1 · delta da SOBRA (16/dez, desenho §13.4) — D7: quem lê 72 (tamanhos) e quem lê 74 (total digitado). Cor com sobra CONFIRMADA: total digitado 74, tamanhos 8/16/24/24 = 72.
//   · FICHAS de corte/produção (CAD): leem os TAMANHOS — o total da cor, o total geral e o insumo/aviamento "Geral" (consumo × total) saem de 72, a mesma conta que o
//     `salvar_cad_completo`/`_enviar_modelo_para_cad_core` gravam em `cad_grades` (a ficha de antes da Explosão = a de depois);
//   · CQ: a referência "Grade planejada no CAD" mostra o total dos tamanhos;
//   · CUSTO (espelho TS do `_custo_calcular`): o rateio do insumo vinculado a UM tamanho usa o total do CARD no denominador (24 ÷ 74), nunca os tamanhos (24 ÷ 72);
//   · o contrato do veredito (sobra-72x74.md) fica ancorado nas fontes: cada leitor do lado 74 segue lendo `grade_total` e cada leitor do lado 72 lê tamanhos/`cad_grades`.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./_fix_hidratacao/fake-supabase");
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
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { montar, aguardar } from "./_fix_hidratacao/dom-helpers";
import { FichaTecnica } from "@/components/producao/FichaTecnica";
import { CadFichaCorte } from "@/components/producao/cad/CadFichaCorte";
import { fmtNum } from "@/lib/format";
import { fatorCustoInsumo, gradeMapa, gradeTotal } from "@/lib/insumo-tamanho";
import { somaGravada } from "@/lib/grade-proporcao";
import { recomputarEtiquetaComGrade } from "@/components/planejamento/planejamento-detail/ficha/ficha-cad";
import type { EtiquetaInfo, GradeRow, ModeloEtiquetaRow } from "@/components/desenvolvimento/modelo-detail/types";

// O exemplo do dono: 74 na proporção 1-2-3-3 = 8/16/24/24 (72), sobram 2 — confirmado, o card guarda grade_total 74.
const TAMS = ["36|PP", "38|P", "40|M", "42|G"] as const;
const CELULAS: Record<string, number> = { "36|PP": 8, "38|P": 16, "40|M": 24, "42|G": 24 };
const LINHA_CARD = { modelo_id: "m1", variante_numero: 1, grades: { ...CELULAS }, grade_total: 74 };

let desmontar: (() => Promise<void>) | null = null;
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const provider = (el: any) => createElement(QueryClientProvider, { client: novoQc() }, el);
const texto = () => document.body.textContent ?? "";
const celulasDe = (tr: Element) => Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim());
// a linha MAIS INTERNA que traz o texto (a Ficha de Corte é uma tabela de 2 metades com as tabelas dentro: o `tr` externo também "contém" tudo).
const linhaCom = (t: string) => Array.from(document.querySelectorAll("tr")).find((tr) => !tr.querySelector("tr") && (tr.textContent ?? "").includes(t));
/** A linha de dados da tabela "Grade": a tabela (a mais interna) cujo cabeçalho traz "Variante" E "Total" (a do Tecido também tem "Variante", mas não "Total"). */
const linhaDaGrade = () => {
  for (const th of Array.from(document.querySelectorAll("th")).filter((x) => (x.textContent ?? "").trim() === "Total")) {
    const t = th.closest("table");
    const ths = Array.from(t?.querySelectorAll(":scope > thead th") ?? []).map((x) => (x.textContent ?? "").trim());
    if (t && ths.includes("Variante")) return t.querySelector(":scope > tbody > tr");
  }
  return null;
};

beforeEach(() => { FAKE.reset(); });
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("fichas de corte/produção (CAD) leem os TAMANHOS — §13.4", () => {
  function semearCardComSobra() {
    FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
    FAKE.linhas.modelos = [{ id: "m1", nome: "CAMISETA", ref: "TPSM0051", tenant_id: "t1", origem: "interno" }]; // sem linha em `cad`: a ficha sai do card salvo
    FAKE.linhas.modelo_grades = [{ ...LINHA_CARD }];
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }];
    FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 2, numero: 1, etiquetas: { nome: "KIT ESSENTIALS", tamanho: null }, cor: null }];
    FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", numero: 1, consumo: 0.1, aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: null }];
  }

  it("Ficha Técnica de um card 74 / 8-16-24-24: o total da cor é 72 (as células somam 72, 74 não aparece na linha da grade)", async () => {
    semearCardComSobra();
    const m = await montar(provider(createElement(FichaTecnica, { modeloId: "m1" })));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaDaGrade() && !!linhaCom("LASTEX") && !!linhaCom("KIT ESSENTIALS"), "grade, aviamento e insumo da ficha", 4000);
    const c = celulasDe(linhaDaGrade()!);
    expect(c.slice(1, -1).filter((v) => v !== "0").sort()).toEqual(["16", "24", "24", "8"]); // as 4 células de tamanho
    expect(c[c.length - 1]).toBe("72"); // o total da cor = Σ tamanhos
    expect(c).not.toContain("74");
  });

  it("a ficha do card usa 72 no aviamento e no insumo 'Geral' (consumo × total): 0,1 × 72 = 7,2 e 2 × 72 = 144 — não 7,4 / 148", async () => {
    semearCardComSobra();
    const m = await montar(provider(createElement(FichaTecnica, { modeloId: "m1" })));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("LASTEX") && !!linhaCom("KIT ESSENTIALS"), "aviamento e insumo da ficha", 4000);
    expect(celulasDe(linhaCom("LASTEX")!)).toEqual(["LASTEX", fmtNum(0.1), fmtNum(7.2), ""]); // a enviar: em branco (card sem CAD; T16)
    expect(celulasDe(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(144), ""]);
  });

  it("insumo vinculado a UM tamanho continua pelas peças do tamanho (40|M = 24 → 48): o tamanho não depende da sobra", async () => {
    semearCardComSobra();
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: "40|M", variantes_etiqueta: [] }];
    const m = await montar(provider(createElement(FichaTecnica, { modeloId: "m1" })));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo vinculado", 4000);
    expect(celulasDe(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "M · 40", fmtNum(48), ""]);
  });

  it("Ficha de Corte entregue com a grade do CAD (`cad_grades` de antes da sobra: total 74, células 72, `gradeTotalGeral` 74): a linha da grade e o 'Geral' saem 72 — a ficha é autossuficiente", async () => {
    const grades = [{ variante_numero: 1, grades: { ...CELULAS }, grade_total: 74 }];
    const etiquetas = [{
      etiqueta_id: "e1", etiqueta_nome: "KIT", cor_id: null, cor_nome: null, tamanho: null, consumo: 2, quantidade_planejada: 0, quantidade_enviar: 0, enviarPorTamanho: {}, semTamanho: true, tamanhoVinculado: null,
    }];
    // `gradeTotalGeral: 74` = o que a Explosão entrega de um CAD criado antes da sobra (Σ `grade_total_planejada` = 74, células 72): a ficha NÃO o usa.
    const m = await montar(provider(createElement(CadFichaCorte, {
      modelo: { id: "m1", nome: "CAMISETA", ref: "TPSM0051" }, tecidos: [], grades, tamanhosAll: [...TAMS], aviamentos: [], etiquetas, gradeTotalGeral: 74,
    })));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaDaGrade() && !!linhaCom("KIT"), "ficha de corte", 4000);
    const c = celulasDe(linhaDaGrade()!);
    expect(c).toEqual(["Variante 1", "8", "16", "24", "24", "72"]);
    expect(celulasDe(linhaCom("KIT")!)).toEqual(["KIT", "—", "Geral", fmtNum(144), fmtNum(0)]);
    expect(texto()).not.toContain("74");
  });

  it("card SEM sobra: total = soma, a ficha não muda (70 = 20 + 20 + 15 + 15)", async () => {
    const grades = [{ variante_numero: 1, grades: { "36|PP": 20, "38|P": 20, "40|M": 15, "42|G": 15 }, grade_total: 70 }];
    const m = await montar(provider(createElement(CadFichaCorte, { modelo: { id: "m1", nome: "X", ref: "R" }, tecidos: [], grades, tamanhosAll: [...TAMS], aviamentos: [] })));
    desmontar = m.desmontar;
    await aguardar(() => !!linhaDaGrade(), "ficha de corte", 4000);
    expect(celulasDe(linhaDaGrade()!)).toEqual(["Variante 1", "20", "20", "15", "15", "70"]);
  });
});

describe("a regra do total da ficha é a soma gravada dos tamanhos (a mesma de `montarCadPayload`)", () => {
  it("somaGravada(8/16/24/24) = 72; célula vazia/negativa/lixo = 0; sem grade = 0", () => {
    expect(somaGravada(CELULAS)).toBe(72);
    expect(somaGravada({ "36|PP": 8, "38|P": -3, "40|M": "x" as unknown as number })).toBe(8);
    expect(somaGravada({})).toBe(0);
    expect(somaGravada(null)).toBe(0);
  });
});

describe("custo previsto lê o TOTAL do card (74) — o espelho do `_custo_calcular` não muda", () => {
  const info = (p: Partial<EtiquetaInfo> = {}): EtiquetaInfo => ({ id: "e1", nome: "Etq", formato_tamanho: "nenhum", preco: 1, variantes: [], tamanho_vinculado: null, ...p });
  const linha = (consumo = 2): ModeloEtiquetaRow => ({ etiqueta_id: "e1", cor_id: null, consumo, loss_percent: 0, custo_previsto: 0 });
  const gradeCard: GradeRow[] = [{ variante_numero: 1, grades: { ...CELULAS }, grade_total: 74 }];

  it("o fator do insumo vinculado a 40|M é 24 ÷ 74 (denominador = o total digitado), não 24 ÷ 72", () => {
    const f = fatorCustoInsumo("40|M", gradeMapa(gradeCard), gradeTotal(gradeCard));
    expect(f).toBeCloseTo(24 / 74, 10);
    expect(f).not.toBeCloseTo(24 / 72, 4);
  });

  it("pela cola de produção (Sheet): custo da linha = preço 1 × consumo 2 × 24/74 = 0,65 (com 72 daria 0,67)", () => {
    const r = recomputarEtiquetaComGrade(linha(2), { e1: info({ tamanho_vinculado: "40|M" }) }, gradeCard, false);
    expect(r.custo_previsto).toBeCloseTo(0.65, 2);
    expect(Math.abs(r.custo_previsto - 2 * (24 / 72))).toBeGreaterThan(0.01);
  });

  it("sem vínculo o custo é o cheio, com ou sem sobra (fator 1)", () => {
    expect(recomputarEtiquetaComGrade(linha(2), { e1: info() }, gradeCard, false).custo_previsto).toBe(2);
  });
});

describe("âncoras de fonte do veredito 72 × 74 (sobra-72x74.md)", () => {
  const ler = (p: string) => readFileSync(p, "utf8");

  it("o hook da ficha entrega o total da cor como a soma dos tamanhos e o CQ idem na referência (lado 72)", () => {
    const hook = ler("src/components/producao/cad/useFichaData.ts");
    expect(hook).toMatch(/grade_total: somaGravada\(celulas\)/);
    expect(hook).not.toMatch(/grade_total: num\(g\.grade_total\)/);
    const cq = ler("src/routes/_authenticated/expedicao.cq.$modeloId.tsx");
    expect(cq).toMatch(/total: somaGravada\(g\.grades\)/);
    expect(cq).not.toMatch(/total: Number\(g\.grade_total \?\? 0\)/);
    expect(ler("src/components/producao/cad/CadFichaCorte.tsx")).toMatch(/const totalGeral = grades\.reduce\(\(s, g\) => s \+ somaGravada\(g\.grades\), 0\);/); // o total geral nunca vem do chamador
    for (const f of ["src/components/producao/cad/CadFichaCorte.tsx", "src/components/producao/FichaTecnica.tsx"]) {
      const src = ler(f);
      expect(src, f).toMatch(/<td style=\{cell\}>\{somaGravada\(g\.grades\)\}<\/td>/);
      expect(src, f).not.toMatch(/<td style=\{cell\}>\{g\.grade_total\}<\/td>/);
    }
  });

  it("os leitores do lado 74 seguem no `modelo_grades.grade_total` (necessidade de tecido, pedido, kanban, planejado dos dashboards/OTB)", () => {
    const lado74: Array<[string, RegExp]> = [
      // LOSS (T4): a leitura do `grade_total` da necessidade passou a ser a de `metrosDaVariante` (enviada vence; senão a conta com perda) — as 3 funções de necessidade a chamam
      ["src/lib/plan-tecido/calc.ts", /metrosVariante\(mat\.consumo, mat\.loss_percent, v\.grade_total, v\.multiplicador\)/],
      ["src/components/planejamento/planejamento-detail/ficha/ficha-calc.ts", /gradeTotalGeral: e\.grades\.reduce\(\(s, g\) => s \+ \(g\.grade_total \|\| 0\), 0\)/],
      ["src/components/planejamento/planejamento-detail/ficha/envio-explosao.ts", /i\.grades\.reduce\(\(s, g\) => s \+ \(g\.grade_total \|\| 0\), 0\) <= 0/],
      ["src/lib/dashboard-comercial.ts", /num\(r\.grade_total\)/],
      ["src/components/otb/ColecaoSheet.tsx", /Number\(r\.grade_total \?\? 0\)/],
      ["src/routes/_authenticated/otb.index.tsx", /Number\(r\.grade_total \?\? 0\)/],
      ["src/routes/_authenticated/criacao.planejamento.tsx", /Number\(r\.grade_total \?\? 0\)/],
    ];
    for (const [f, re] of lado74) expect(ler(f), f).toMatch(re);
  });

  it("os leitores do lado 72 de CAD seguem em `cad_grades` (Explosão, Oficina, PCP Serviços): o total do corte vem do que a D2 grava", () => {
    expect(ler("src/components/producao/explosao/ExplosaoDetail.tsx")).toMatch(/grade_total: g\.grade_total_planejada \?\? 0/);
    expect(ler("src/routes/_authenticated/pcp.oficina.$modeloId.tsx")).toMatch(/g\.grade_total_real \?\? g\.grade_total_planejada \?\? 0/);
    expect(ler("src/routes/_authenticated/pcp.servicos.$modeloId.tsx")).toMatch(/g\.grade_total_real \?\? g\.grade_total_planejada \?\? 0/);
  });
});
