// @vitest-environment happy-dom
// loss-geral T16 (desenho §12.7) — fichas impressas: o "a enviar / a separar" que NINGUÉM conferiu sai em BRANCO (para preencher à mão);
// 0 conferido sai "0,00"; número sai o número. Nunca a planejada, nunca um 0 que ninguém digitou. As 2 fichas, pelos 4 caminhos de dado:
//   - CAD enviado: o que está gravado (NULL = branco; 0 = "0,00"; 164,32 = "164,32"), aviamento, insumo "Geral", insumo por tamanho
//     (chave gravada = o gravado, inclusive 0; chaves parciais = o sem chave fica branco; SEM nenhuma chave = o total conferido repartido
//     pela planejada base — `enviarInsumoPorTamanhoFicha`) e insumo vinculado a 1 tamanho;
//   - grupo de aviamento (mesmo aviamento × variante em 2 linhas do CAD): a regra do servidor — linha vazia dentro de grupo JÁ conferido vale 0;
//   - antes da Explosão: sem CAD (BOM), comprado e interno com CAD ainda não enviado — tudo em branco, mesmo com número gravado no CAD;
//   - a "Quantidade Planejada" (com a perda do T4) fica como estava.
// Render em happy-dom (sem servidor): Ficha Técnica e Ficha de Corte montadas de verdade sobre o Supabase falso.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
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
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { montar, aguardar } from "./_fix_hidratacao/dom-helpers";
import { FichaTecnica } from "@/components/producao/FichaTecnica";
import { FichaCorteDoc } from "@/components/producao/cad/CadFichaCorte";
import { fmtNum } from "@/lib/format";

let desmontar: (() => Promise<void>) | null = null;
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
// só as linhas de baixo da árvore: a Ficha de Corte é uma tabela de página com as tabelas de verdade dentro (o `tr` de fora também "contém" o texto)
const linhasTr = () => Array.from(document.querySelectorAll("tr")).filter((tr) => !tr.querySelector("tr"));
const celulas = (tr: Element) => Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim());
const linhaCom = (t: string) => linhasTr().find((tr) => (tr.textContent ?? "").includes(t));
/** A última célula da linha = "a enviar". */
const aEnviar = (t: string) => celulas(linhaCom(t)!).at(-1);
/** [Qtd Planejada, Qtd a Enviar] */
const ultimas2 = (t: string) => celulas(linhaCom(t)!).slice(-2);

const FICHAS = [
  ["Ficha Técnica", (id: string) => createElement(FichaTecnica, { modeloId: id })],
  ["Ficha de Corte", (id: string) => createElement(FichaCorteDoc, { modeloId: id })],
] as const;

// grade: 38|P = 15, 40|M = 40, 42|G = 15 (total 70)
const GRADES = [
  { modelo_id: "m1", variante_numero: 1, grades: { "38|P": 10, "40|M": 20, "42|G": 5 }, grade_total: 35 },
  { modelo_id: "m1", variante_numero: 2, grades: { "38|P": 5, "40|M": 10, "42|G": 5 }, grade_total: 20 },
  { modelo_id: "m1", variante_numero: 3, grades: { "38|P": 0, "40|M": 10, "42|G": 5 }, grade_total: 15 },
];
function semear(origem: "interno" | "revenda" = "interno", enviadoCad: boolean | undefined = true) {
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "CAMISETA", ref: "TPSM0051", tenant_id: "t1", origem, ...(enviadoCad === undefined ? {} : { enviado_cad: enviadoCad }) }];
  FAKE.linhas.modelo_grades = GRADES.map((g) => ({ ...g }));
  FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }];
}
const linhaAvi = (id: string, nome: string, over: Record<string, unknown>) => ({
  id, cad_id: "c1", numero: 1, aviamento_id: `av-${id}`, variante_aviamento_id: null, consumo: 1, quantidade_enviar: 70,
  aviamentos: { codigo_nome: nome, preco: 1 }, variante: null, ...over,
});
const linhaEti = (id: string, etiquetaId: string, nome: string, over: Record<string, unknown>) => ({
  id, cad_id: "c1", etiqueta_id: etiquetaId, cor_id: null, consumo: 3, quantidade_planejada: 210, quantidade_enviar: null,
  enviar_por_tamanho: {}, etiquetas: { nome, tamanho: null }, cor: null, ...over,
});
const semearCad = (avi: Record<string, unknown>[], eti: Record<string, unknown>[]) => {
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
  FAKE.linhas.cad_aviamentos = avi;
  FAKE.linhas.cad_etiquetas = eti;
};

beforeEach(() => { FAKE.reset(); Object.values(toastMock).forEach((f) => f.mockClear()); });
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe.each(FICHAS)("%s — CAD enviado: o que ninguém conferiu sai em BRANCO", (_nome, ficha) => {
  const abrir = async (esperaPor: string[]) => {
    const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, ficha("m1")));
    desmontar = m.desmontar;
    await aguardar(() => esperaPor.every((t) => !!linhaCom(t)), `linhas ${esperaPor.join(", ")}`, 4000);
  };

  it("aviamento: NULL = branco; 0 = '0,00'; 164,32 = '164,32' — a planejada (com a perda do BOM) fica como estava", async () => {
    semear();
    semearCad([
      linhaAvi("a1", "BOTAO NULO", { quantidade_separar: null }),
      linhaAvi("a2", "BOTAO ZERO", { quantidade_separar: 0 }),
      linhaAvi("a3", "BOTAO NUM", { quantidade_separar: 164.32 }),
    ], []);
    // perda de 5% no BOM do botão "NUM": a planejada sai 70 × 1,05 = 73,5 e o "a enviar" continua 164,32
    FAKE.linhas.modelo_aviamentos = [{ id: "ma3", modelo_id: "m1", numero: 3, aviamento_id: "av-a3", variante_aviamento_id: null, consumo: 1, loss_percent: 5, aviamentos: { codigo_nome: "BOTAO NUM", preco: 1 }, variante: null }];
    await abrir(["BOTAO NULO", "BOTAO ZERO", "BOTAO NUM"]);
    expect(ultimas2("BOTAO NULO")).toEqual([fmtNum(70), ""]);
    expect(ultimas2("BOTAO ZERO")).toEqual([fmtNum(70), "0,00"]);
    expect(ultimas2("BOTAO NUM")).toEqual([fmtNum(73.5), "164,32"]);
  });

  it("aviamento: o MESMO aviamento × variante em 2 linhas do CAD segue a regra do grupo — vazio dentro de grupo conferido vale 0; grupo todo vazio fica branco", async () => {
    semear();
    semearCad([
      // grupo conferido (a 2ª linha tem 5): a linha vazia conta 0
      linhaAvi("g1a", "ELASTICO CONF", { aviamento_id: "av-g1", quantidade_separar: null }),
      linhaAvi("g1b", "ELASTICO CONF", { aviamento_id: "av-g1", quantidade_separar: 5, numero: 2 }),
      // grupo vazio (as 2 linhas NULL)
      linhaAvi("g2a", "ZIPER VAZIO", { aviamento_id: "av-g2", quantidade_separar: null, numero: 3 }),
      linhaAvi("g2b", "ZIPER VAZIO", { aviamento_id: "av-g2", quantidade_separar: null, numero: 4 }),
      // mesmo aviamento, OUTRA variante: grupo à parte (fica branco mesmo com a outra variante conferida)
      linhaAvi("g3a", "FITA", { aviamento_id: "av-g3", variante_aviamento_id: "v1", quantidade_separar: 8, numero: 5 }),
      linhaAvi("g3b", "FITA", { aviamento_id: "av-g3", variante_aviamento_id: "v2", quantidade_separar: null, numero: 6 }),
    ], []);
    await abrir(["ELASTICO CONF", "ZIPER VAZIO", "FITA"]);
    const col = (t: string) => linhasTr().filter((tr) => (tr.textContent ?? "").includes(t)).map((tr) => celulas(tr).at(-1));
    expect(col("ELASTICO CONF")).toEqual(["0,00", "5,00"]);
    expect(col("ZIPER VAZIO")).toEqual(["", ""]);
    expect(col("FITA")).toEqual(["8,00", ""]);
  });

  it("insumo 'Geral' (sem tamanho): NULL = branco; 0 = '0,00'; 9 = '9,00' — a planejada fica", async () => {
    semear();
    FAKE.linhas.etiquetas = ["e1", "e2", "e3"].map((id) => ({ id, tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: null, variantes_etiqueta: [] }));
    semearCad([], [
      linhaEti("i1", "e1", "ETIQUETA NULA", { quantidade_enviar: null }),
      linhaEti("i2", "e2", "ETIQUETA ZERO", { quantidade_enviar: 0 }),
      linhaEti("i3", "e3", "ETIQUETA NUM", { quantidade_enviar: 9 }),
    ]);
    await abrir(["ETIQUETA NULA", "ETIQUETA ZERO", "ETIQUETA NUM"]);
    expect(celulas(linhaCom("ETIQUETA NULA")!)).toEqual(["ETIQUETA NULA", "—", "Geral", fmtNum(210), ""]);
    expect(celulas(linhaCom("ETIQUETA ZERO")!)).toEqual(["ETIQUETA ZERO", "—", "Geral", fmtNum(210), "0,00"]);
    expect(celulas(linhaCom("ETIQUETA NUM")!)).toEqual(["ETIQUETA NUM", "—", "Geral", fmtNum(210), "9,00"]);
  });

  it("insumo por tamanho com chaves PARCIAIS: chave gravada = o gravado (inclusive 0); o tamanho SEM chave = branco (não reparte)", async () => {
    semear();
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "ambos", tamanho_vinculado: null, variantes_etiqueta: [{ tamanho: "38|P" }, { tamanho: "40|M" }, { tamanho: "42|G" }] }];
    semearCad([], [linhaEti("i1", "e1", "KIT TAMANHO", { quantidade_enviar: 9, enviar_por_tamanho: { "38|P": 15, "42|G": 0 } })]);
    await abrir(["KIT TAMANHO"]);
    // linha da tabela de Insumos = 5 células com o tamanho na 3ª (a grade do modelo também cita "P · 38", noutra tabela)
    const linhaTam = (t: string) => linhasTr().find((tr) => { const c = celulas(tr); return c.length === 5 && c[2] === t; });
    await aguardar(() => !!linhaTam("P · 38"), "linhas por tamanho", 4000);
    expect(celulas(linhaTam("P · 38")!).at(-1)).toBe("15,00");
    expect(celulas(linhaTam("M · 40")!).at(-1)).toBe(""); // sem chave
    expect(celulas(linhaTam("G · 42")!).at(-1)).toBe("0,00"); // chave 0 vale 0
  });

  it("insumo vinculado a 1 tamanho: NULL = branco; 0 = '0,00'; 9 = '9,00'", async () => {
    semear();
    FAKE.linhas.etiquetas = ["e1", "e2", "e3"].map((id) => ({ id, tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: "40|M", variantes_etiqueta: [] }));
    semearCad([], [
      linhaEti("i1", "e1", "VINCULO NULO", { quantidade_enviar: null }),
      linhaEti("i2", "e2", "VINCULO ZERO", { quantidade_enviar: 0 }),
      linhaEti("i3", "e3", "VINCULO NUM", { quantidade_enviar: 9 }),
    ]);
    await abrir(["VINCULO NULO", "VINCULO ZERO", "VINCULO NUM"]);
    expect(celulas(linhaCom("VINCULO NULO")!)).toEqual(["VINCULO NULO", "—", "M · 40", fmtNum(120), ""]);
    expect(aEnviar("VINCULO ZERO")).toBe("0,00");
    expect(aEnviar("VINCULO NUM")).toBe("9,00");
  });
});

// Card JÁ ENVIADO, insumo por tamanho, SEM nenhuma chave em `enviar_por_tamanho` (medido na cópia: 0 de 2.315 linhas têm chave). Regra do
// coordenador: com o total conferido (`quantidade_enviar`) a ficha REPARTE o total pelos tamanhos na proporção da planejada BASE
// (consumo × peças do tamanho, sem perda). Total = Σ base (a semente do envio) → exatamente a base do tamanho: a MESMA ficha de antes da T16.
// Grade do teste: P 15 / M 40 / G 15 peças; consumo 3 → base 45 / 120 / 45 (Σ 210).
describe.each(FICHAS)("%s — insumo por tamanho SEM chaves: reparte o total conferido pela base", (_nome, ficha) => {
  const abrir = async (esperaPor: string[]) => {
    const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, ficha("m1")));
    desmontar = m.desmontar;
    await aguardar(() => esperaPor.every((t) => !!linhaCom(t)), `linhas ${esperaPor.join(", ")}`, 4000);
  };
  const semearKit = (over: Record<string, unknown>) => {
    semear();
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "ambos", tamanho_vinculado: null, variantes_etiqueta: [{ tamanho: "38|P" }, { tamanho: "40|M" }, { tamanho: "42|G" }] }];
    semearCad([], [linhaEti("i1", "e1", "KIT TAMANHO", { enviar_por_tamanho: {}, ...over })]);
  };
  const linhaTam = (t: string) => linhasTr().find((tr) => { const c = celulas(tr); return c.length === 5 && c[2] === t; });
  const colunas = async () => {
    await aguardar(() => !!linhaTam("P · 38") && !!linhaTam("M · 40") && !!linhaTam("G · 42"), "linhas por tamanho", 4000);
    // [planejada, a enviar] de P, M, G
    return ["P · 38", "M · 40", "G · 42"].map((t) => celulas(linhaTam(t)!).slice(-2));
  };

  it("card já enviado com a semente do envio (total = Σ base): a ficha sai IGUAL à de antes da T16 — a base do tamanho (consumo × peças)", async () => {
    semearKit({ quantidade_enviar: 210 });
    await abrir(["KIT TAMANHO"]);
    // antes (099767f2^): `fmt(aEnviarInsumoPorTamanho(undefined, consumo × gradeSumT(t)))` = fmt(3 × peças) — e a planejada sem perda = a mesma conta
    const antes = (pecas: number) => fmtNum(3 * pecas);
    expect(await colunas()).toEqual([[antes(15), antes(15)], [antes(40), antes(40)], [antes(15), antes(15)]]);
  });

  it("total diferente da base: reparte na proporção e a soma impressa fecha com o total", async () => {
    semearKit({ quantidade_enviar: 105 });
    await abrir(["KIT TAMANHO"]);
    const col = await colunas();
    expect(col.map((c) => c[1])).toEqual(["22,50", "60,00", "22,50"]);
    expect(col.map((c) => c[0])).toEqual([fmtNum(45), fmtNum(120), fmtNum(45)]); // a planejada não muda
  });

  it("total que não reparte em centavos exatos: o centavo que sobra vai para o tamanho de maior base", async () => {
    semearKit({ quantidade_enviar: 10 });
    await abrir(["KIT TAMANHO"]);
    expect((await colunas()).map((c) => c[1])).toEqual(["2,14", "5,72", "2,14"]);
  });

  it("total 0 conferido: '0,00' em todos os tamanhos", async () => {
    semearKit({ quantidade_enviar: 0 });
    await abrir(["KIT TAMANHO"]);
    expect((await colunas()).map((c) => c[1])).toEqual(["0,00", "0,00", "0,00"]);
  });

  it("total NULL: branco em todos os tamanhos", async () => {
    semearKit({ quantidade_enviar: null });
    await abrir(["KIT TAMANHO"]);
    expect((await colunas()).map((c) => c[1])).toEqual(["", "", ""]);
  });

  it("chaves parciais + total conferido: o tamanho sem chave fica em branco (não reparte)", async () => {
    semearKit({ quantidade_enviar: 210, enviar_por_tamanho: { "38|P": 15, "42|G": 0 } });
    await abrir(["KIT TAMANHO"]);
    expect((await colunas()).map((c) => c[1])).toEqual(["15,00", "", "0,00"]);
  });
});

describe.each(FICHAS)("%s — antes da Explosão: tudo em branco (nem a planejada, nem 0)", (_nome, ficha) => {
  const abrir = async (esperaPor: string[]) => {
    const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, ficha("m1")));
    desmontar = m.desmontar;
    await aguardar(() => esperaPor.every((t) => !!linhaCom(t)), `linhas ${esperaPor.join(", ")}`, 4000);
  };
  const semearBom = () => {
    FAKE.linhas.modelo_etiquetas = [{ id: "me1", modelo_id: "m1", etiqueta_id: "e1", cor_id: null, consumo: 2, numero: 1, loss_percent: 0, etiquetas: { nome: "KIT ESSENTIALS", tamanho: null }, cor: null }];
    FAKE.linhas.modelo_aviamentos = [{ id: "ma1", modelo_id: "m1", aviamento_id: "av1", variante_aviamento_id: null, numero: 1, consumo: 0.1, loss_percent: 0, aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: null }];
  };

  it("interno SEM CAD (BOM salvo): aviamento e insumo 'Geral' com a enviar em branco; a planejada sai calculada", async () => {
    semear("interno", undefined);
    semearBom();
    await abrir(["LASTEX", "KIT ESSENTIALS"]);
    expect(ultimas2("LASTEX")).toEqual([fmtNum(7), ""]);
    expect(celulas(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(140), ""]);
  });

  it("interno SEM CAD: insumo que explode pela grade e insumo vinculado também ficam em branco", async () => {
    semear("interno", undefined);
    semearBom();
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "ambos", tamanho_vinculado: null, variantes_etiqueta: [{ tamanho: "40|M" }] }];
    await abrir(["KIT ESSENTIALS"]);
    const trs = linhasTr();
    const i0 = trs.findIndex((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS"));
    expect(trs.slice(i0, i0 + 3).map((tr) => celulas(tr).at(-1))).toEqual(["", "", ""]);
    await desmontar!();
    desmontar = null;
    document.body.innerHTML = "";
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: "40|M", variantes_etiqueta: [] }];
    await abrir(["KIT ESSENTIALS"]);
    expect(celulas(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "M · 40", fmtNum(80), ""]);
  });

  it("comprado (revenda) sem CAD: o BOM sai com a enviar em branco", async () => {
    semear("revenda");
    FAKE.linhas.produtos_acabados = [{ id: "pa1", modelo_id: "m1", variantes: [{ ordem: 1, cor: { nome: "OFF WHITE" }, apelido: null }] }];
    semearBom();
    await abrir(["LASTEX", "KIT ESSENTIALS"]);
    expect(ultimas2("LASTEX")).toEqual([fmtNum(7), ""]);
    expect(aEnviar("KIT ESSENTIALS")).toBe("");
  });

  it("interno COM CAD ainda NÃO enviado: o número gravado no CAD (semente do Sheet) NÃO sai — a enviar em branco; a planejada fica", async () => {
    semear("interno", false);
    semearCad(
      [linhaAvi("a1", "BOTAO CAD", { quantidade_separar: 66 })],
      [linhaEti("i1", "e1", "ETIQUETA CAD", { quantidade_enviar: 9, enviar_por_tamanho: { "40|M": 7 } })],
    );
    await abrir(["BOTAO CAD", "ETIQUETA CAD"]);
    expect(ultimas2("BOTAO CAD")).toEqual([fmtNum(70), ""]);
    expect(celulas(linhaCom("ETIQUETA CAD")!)).toEqual(["ETIQUETA CAD", "—", "Geral", fmtNum(210), ""]);
  });

  it("interno COM CAD já CORTADO (card devolvido ao Desenvolvimento): o 'a enviar' que baixou o estoque continua saindo", async () => {
    semear("interno", false);
    semearCad(
      [linhaAvi("a1", "BOTAO CAD", { quantidade_separar: 66 })],
      [linhaEti("i1", "e1", "ETIQUETA CAD", { quantidade_enviar: 9 })],
    );
    (FAKE.linhas.cad[0] as any).enviado_corte = true;
    await abrir(["BOTAO CAD", "ETIQUETA CAD"]);
    expect(ultimas2("BOTAO CAD")).toEqual([fmtNum(70), fmtNum(66)]);
    expect(aEnviar("ETIQUETA CAD")).toBe("9,00");
  });
});
