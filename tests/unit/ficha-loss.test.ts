// @vitest-environment happy-dom
// loss-geral T4 — as fichas impressas (Ficha Técnica e Ficha de Corte) mostram a "Quantidade Planejada" de aviamento e insumo COM perda.
//   - A perda mora no BOM do card (`modelo_aviamentos.loss_percent`/`modelo_etiquetas.loss_percent`); o CAD guarda a BASE (consumo × peças, sem perda).
//     A ficha lê a perda numa query própria (`ft-bom-loss`, sempre ligada) e multiplica a planejada pelo fator do par (item + cor/variante).
//   - O "a enviar" (`quantidade_separar` do aviamento, `quantidade_enviar`/`enviar_por_tamanho` do insumo) NÃO muda: é o que a pessoa conferiu (RF-3).
//     T16: o que ninguém conferiu (NULL, chave ausente, tudo antes da Explosão) sai em BRANCO — nunca a planejada nem 0; 0 conferido sai "0,00".
//   - Par sem linha no BOM = fator 1 (como a ficha de antes); BOM que não carregou = a ficha não imprime (RF-2, ver print-ficha-comprado.test.ts).
//   - Parte pura (as 3 contas) + a ficha de verdade em happy-dom, pelos 3 caminhos de dado: CAD enviado, sem CAD (BOM salvo) e comprado.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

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
import { fmtNum } from "@/lib/format";
import { aEnviarInsumoPorTamanho, fatorPorPar, planejadaAviamento, planejadaInsumo } from "@/lib/loss-qtd";

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Parte pura
// ---------------------------------------------------------------------------------------------------------------------------------------------
describe("loss-geral T4 — planejadaInsumo", () => {
  it("ramo 'Geral': consumo 1 × 104 peças × fator 1,05 = 109,2", () => {
    expect(planejadaInsumo(1, 104, 1.05)).toBeCloseTo(109.2, 9);
  });
  it("fator 1, ausente ou inválido dá a conta de antes, BIT A BIT (consumo × peças)", () => {
    for (const [c, p] of [[0.0149, 70], [1.58, 104], [3, 40], [0.1, 3]] as const) {
      expect(planejadaInsumo(c, p, 1)).toBe(c * p);
      expect(planejadaInsumo(c, p, undefined)).toBe(c * p);
      expect(planejadaInsumo(c, p, null)).toBe(c * p);
      expect(planejadaInsumo(c, p, Number.NaN)).toBe(c * p);
    }
  });
  it("entrada vazia vale 0 (não NaN)", () => {
    expect(planejadaInsumo(null, 10, 1.05)).toBe(0);
    expect(planejadaInsumo(2, undefined, 1.05)).toBe(0);
  });
  it("o fator do par repetido deixa o TOTAL exato: Σ (consumo_i × peças × fator) = peças × Σ consumo_i × (1 + perda_i)", () => {
    const bom = [{ consumo: 2, loss_percent: 5 }, { consumo: 98, loss_percent: 0 }];
    const f = fatorPorPar(bom);
    const soma = bom.reduce((s, l) => s + planejadaInsumo(l.consumo, 70, f), 0);
    expect(soma).toBeCloseTo(70 * (2 * 1.05 + 98), 9);
  });
});

describe("loss-geral T4/T16 — aEnviarInsumoPorTamanho", () => {
  it("valor gravado vale, inclusive 0", () => {
    expect(aEnviarInsumoPorTamanho(15)).toBe(15);
    expect(aEnviarInsumoPorTamanho(0)).toBe(0);
  });
  it("sem chave gravada (ou null) é VAZIO: nunca a planejada, nunca 0", () => {
    expect(aEnviarInsumoPorTamanho(undefined)).toBeNull();
    expect(aEnviarInsumoPorTamanho(null)).toBeNull();
  });
});

describe("loss-geral T4 — planejadaAviamento", () => {
  it("gravada 164,32 × fator 1,05 = 172,536", () => {
    expect(planejadaAviamento(164.32, 1.05)).toBeCloseTo(172.536, 9);
  });
  it("fator 1/ausente devolve a gravada, bit a bit", () => {
    expect(planejadaAviamento(164.32, 1)).toBe(164.32);
    expect(planejadaAviamento(164.32, undefined)).toBe(164.32);
    expect(planejadaAviamento(null, 1.05)).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// A ficha de verdade
// ---------------------------------------------------------------------------------------------------------------------------------------------
let desmontar: (() => Promise<void>) | null = null;
const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const texto = () => document.body.textContent ?? "";
const linhasTr = () => Array.from(document.querySelectorAll("tr"));
const celulas = (tr: Element) => Array.from(tr.querySelectorAll("td")).map((td) => (td.textContent ?? "").trim());
const linhaCom = (t: string) => linhasTr().find((tr) => (tr.textContent ?? "").includes(t));
const ficha = () => createElement(QueryClientProvider, { client: novoQc() }, createElement(FichaTecnica, { modeloId: "m1" }));
const ultimas2 = (t: string) => celulas(linhaCom(t)!).slice(-2); // [Qtd Planejada, Qtd a Enviar]

// grade: total 70; por tamanho: 38|P = 15, 40|M = 40, 42|G = 15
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
/** Perda no BOM do card (a ficha lê as 4 colunas: item, variante/cor, consumo, perda). */
function semearPerda(avi: { consumo: number; loss: number; variante?: string | null }[], eti: { consumo: number; loss: number; cor?: string | null }[]) {
  FAKE.linhas.modelo_aviamentos = avi.map((a, i) => ({
    id: `ma${i + 1}`, modelo_id: "m1", numero: i + 1, aviamento_id: "av1", variante_aviamento_id: a.variante ?? null, consumo: a.consumo, loss_percent: a.loss,
    aviamentos: { codigo_nome: "BOTAO", preco: 1 }, variante: null,
  }));
  FAKE.linhas.modelo_etiquetas = eti.map((e, i) => ({
    id: `me${i + 1}`, modelo_id: "m1", numero: i + 1, etiqueta_id: "e1", cor_id: e.cor ?? null, consumo: e.consumo, loss_percent: e.loss,
    etiquetas: { nome: "KIT ESSENTIALS", tamanho: null }, cor: null,
  }));
}
/** CAD já criado pelo Salvar do Sheet / enviado: guarda a BASE (consumo × peças, SEM perda). */
function semearCad(opts: { variante?: string | null; enviarPorTamanho?: Record<string, number> } = {}) {
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1" }];
  FAKE.linhas.cad_aviamentos = [{
    id: "ca1", cad_id: "c1", numero: 1, aviamento_id: "av1", variante_aviamento_id: opts.variante ?? null, consumo: 1,
    quantidade_enviar: 70, quantidade_separar: 66, aviamentos: { codigo_nome: "BOTAO", preco: 1 }, variante: null,
  }];
  FAKE.linhas.cad_etiquetas = [{
    id: "ce1", cad_id: "c1", etiqueta_id: "e1", cor_id: null, consumo: 3, quantidade_planejada: 210, quantidade_enviar: 9,
    enviar_por_tamanho: opts.enviarPorTamanho ?? {}, etiquetas: { nome: "KIT ESSENTIALS", tamanho: null }, cor: null,
  }];
}

beforeEach(() => { FAKE.reset(); Object.values(toastMock).forEach((f) => f.mockClear()); });
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("FichaTecnica — CAD enviado: a planejada do CAD (base) sai × fator do par; o 'a enviar' fica como gravado (RF-3)", () => {
  it("aviamento: planejada 70 × 1,05 = 73,5; 'a enviar' (66) intocado", async () => {
    semear(); semearCad(); semearPerda([{ consumo: 1, loss: 5 }], []);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO"), "aviamento", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(73.5), fmtNum(66)]);
  });

  it("aviamento com VARIANTE: o par é aviamento|variante (outra variante do mesmo aviamento no BOM não entra)", async () => {
    semear(); semearCad({ variante: "vv1" });
    // BOM: a variante vv1 tem perda 10 e a vv2 tem perda 50 (não pode contaminar)
    semearPerda([{ consumo: 1, loss: 10, variante: "vv1" }, { consumo: 1, loss: 50, variante: "vv2" }], []);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO"), "aviamento", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(77), fmtNum(66)]); // 70 × 1,10
  });

  it("par repetido no BOM com perdas diferentes: a linha do CAD multiplica pelo fator do par (total exato)", async () => {
    semear(); semearCad(); // CAD: UMA linha (consumo 1, planejada 70 = soma dos dois do BOM, aqui simplificado)
    semearPerda([{ consumo: 0.5, loss: 10 }, { consumo: 0.5, loss: 0 }], []); // fator = (0,5×1,10 + 0,5×1) ÷ 1 = 1,05
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO"), "aviamento", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(73.5), fmtNum(66)]);
  });

  it("aviamento sem linha no BOM para o par: fator 1 (a planejada sai como gravada)", async () => {
    semear(); semearCad(); semearPerda([], []);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO"), "aviamento", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(70), fmtNum(66)]);
  });

  it("perda 0 no BOM dá a ficha de antes, número a número", async () => {
    semear(); semearCad(); semearPerda([{ consumo: 1, loss: 0 }], [{ consumo: 3, loss: 0 }]);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO") && !!linhaCom("KIT ESSENTIALS"), "linhas", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(70), fmtNum(66)]);
    expect(celulas(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(210), fmtNum(9)]);
  });

  it("insumo sem tamanho (ramo 'Geral'): consumo 3 × 70 × 1,05 = 220,5; 'a enviar' (9) intocado", async () => {
    semear(); semearCad(); semearPerda([], [{ consumo: 3, loss: 5 }]);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo", 4000);
    expect(celulas(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(220.5), fmtNum(9)]);
  });

  it("insumo por tamanho: cada tamanho × fator; chave gravada mantém o gravado (inclusive 0); SEM chave o 'a enviar' sai em BRANCO (nem a planejada, nem 0)", async () => {
    semear(); semearCad({ enviarPorTamanho: { "38|P": 15, "42|G": 0 } }); semearPerda([], [{ consumo: 3, loss: 5 }]);
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "ambos", tamanho_vinculado: null, variantes_etiqueta: [{ tamanho: "38|P" }, { tamanho: "40|M" }, { tamanho: "42|G" }] }];
    const m = await montar(ficha()); desmontar = m.desmontar;
    // linha da tabela de Insumos = 5 células com o tamanho na 3ª (a grade do modelo também cita "P · 38", noutra tabela)
    const linhaTam = (t: string) => linhasTr().find((tr) => { const c = celulas(tr); return c.length === 5 && c[2] === t; });
    await aguardar(() => !!linhaTam("P · 38"), "linhas por tamanho", 4000);
    const por = (t: string) => celulas(linhaTam(t)!).slice(-2);
    expect(por("P · 38")).toEqual([fmtNum(3 * 15 * 1.05), fmtNum(15)]); // gravado 15
    expect(por("M · 40")).toEqual([fmtNum(3 * 40 * 1.05), ""]); // sem chave: vazio (antes: a base 120)
    expect(por("G · 42")).toEqual([fmtNum(3 * 15 * 1.05), fmtNum(0)]); // gravado 0 vale 0
  });

  it("insumo vinculado a UM tamanho: consumo × peças do tamanho (40|M = 40) × fator; 'a enviar' = o gravado", async () => {
    semear(); semearCad(); semearPerda([], [{ consumo: 3, loss: 5 }]);
    FAKE.linhas.etiquetas = [{ id: "e1", tenant_id: "t1", formato_tamanho: "nenhum", tamanho_vinculado: "40|M", variantes_etiqueta: [] }];
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo vinculado", 4000);
    const linhas = linhasTr().filter((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS"));
    expect(linhas).toHaveLength(1);
    expect(celulas(linhas[0])).toEqual(["KIT ESSENTIALS", "—", "M · 40", fmtNum(3 * 40 * 1.05), fmtNum(9)]);
  });

  it("insumo: o par é item × COR (outra cor do mesmo insumo no BOM não entra)", async () => {
    semear(); semearCad();
    FAKE.linhas.cad_etiquetas[0].cor_id = "cor1";
    semearPerda([], [{ consumo: 3, loss: 10, cor: "cor1" }, { consumo: 3, loss: 50, cor: "cor2" }]);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("KIT ESSENTIALS"), "insumo", 4000);
    expect(celulas(linhaCom("KIT ESSENTIALS")!).slice(3)).toEqual([fmtNum(3 * 70 * 1.1), fmtNum(9)]);
  });

  it("card ainda NÃO enviado (CAD criado pelo Salvar): 'a enviar' sai em BRANCO (decisão da Explosão; nem 0) e a planejada já sai com perda", async () => {
    semear("interno", false); semearCad(); semearPerda([{ consumo: 1, loss: 5 }], [{ consumo: 3, loss: 5 }]);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO") && !!linhaCom("KIT ESSENTIALS"), "linhas", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(73.5), ""]);
    expect(celulas(linhaCom("KIT ESSENTIALS")!).slice(3)).toEqual([fmtNum(220.5), ""]);
  });
});

describe("FichaTecnica — SEM CAD (antes da Explosão): a lista vem do BOM; a perda entra pela chave do par (aviamento|variante com o id CRU)", () => {
  it("aviamento do BOM com variante: round4(0,1 × 70) = 7 × 1,05 = 7,35; 'a enviar' em BRANCO", async () => {
    semear("interno", undefined);
    semearPerda([{ consumo: 0.1, loss: 5, variante: "vv1" }], [{ consumo: 2, loss: 5 }]);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO") && !!linhaCom("KIT ESSENTIALS"), "BOM salvo", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(7.35), ""]);
    expect(celulas(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(147), ""]);
  });

  it("2 linhas do mesmo par no BOM com perdas diferentes: a SOMA da ficha é o total exato", async () => {
    semear("interno", undefined);
    semearPerda([], [{ consumo: 2, loss: 5 }, { consumo: 98, loss: 0 }]);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => linhasTr().filter((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS")).length === 2, "2 linhas", 4000);
    const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
    const soma = linhasTr().filter((tr) => (tr.textContent ?? "").includes("KIT ESSENTIALS")).reduce((s, tr) => s + num(celulas(tr)[3]), 0);
    // cada linha sai arredondada na tela (2 casas): a soma bate o total exato (70 × 100,1 = 7007) dentro do arredondamento
    expect(Math.abs(soma - 70 * (2 * 1.05 + 98))).toBeLessThan(0.02);
  });

  it("comprado (revenda): insumo do BOM × perda (2 × 70 × 1,05 = 147), aviamento 7 × 1,05; 'a enviar' em BRANCO", async () => {
    semear("revenda");
    FAKE.linhas.produtos_acabados = [{ id: "pa1", modelo_id: "m1", variantes: [{ ordem: 1, cor: { nome: "OFF WHITE" }, apelido: null }] }];
    semearPerda([{ consumo: 0.1, loss: 5, variante: "vv1" }], [{ consumo: 2, loss: 5 }]);
    const m = await montar(ficha()); desmontar = m.desmontar;
    await aguardar(() => !!linhaCom("BOTAO") && !!linhaCom("KIT ESSENTIALS"), "BOM do comprado", 4000);
    expect(ultimas2("BOTAO")).toEqual([fmtNum(7.35), ""]);
    expect(celulas(linhaCom("KIT ESSENTIALS")!)).toEqual(["KIT ESSENTIALS", "—", "Geral", fmtNum(147), ""]);
  });
});

describe("useFichaData — a perda do BOM (anti-regressão por fonte)", () => {
  const fonte = readFileSync("src/components/producao/cad/useFichaData.ts", "utf8");

  it("o BOM de aviamentos lê o id CRU da variante (a chave do par das linhas que vêm do BOM — o embed `variante:` não o traz)", () => {
    const m = fonte.match(/queryKey: \["ft-bom-aviamentos", modeloId\][\s\S]{0,400}?\.select\("([^"]+)"\)/);
    expect(m, "select do ft-bom-aviamentos").not.toBeNull();
    expect(m![1]).toMatch(/\bvariante_aviamento_id\b/);
  });

  it("a query da perda lê as 2 tabelas, lança o erro e entra nas leituras que a ficha espera (sempre ativa)", () => {
    const q = fonte.match(/queryKey: \["ft-bom-loss", modeloId\][\s\S]{0,900}?\n  \}\);/);
    expect(q, "query ft-bom-loss").not.toBeNull();
    expect(q![0]).toMatch(/from\("modelo_aviamentos" as any\)\.select\("aviamento_id, variante_aviamento_id, consumo, loss_percent"\)/);
    expect(q![0]).toMatch(/from\("modelo_etiquetas" as any\)\.select\("etiqueta_id, cor_id, consumo, loss_percent"\)/);
    expect(q![0]).toMatch(/if \(avi\.error\) throw avi\.error/);
    expect(q![0]).toMatch(/if \(eti\.error\) throw eti\.error/);
    expect(fonte).toMatch(/\{ q: qBomLoss, ativa: true \}/);
  });

  it("a planejada do aviamento sai por `planejadaAviamento` e `quantidade_separar` não passa pelo fator nem por `num()` (vazio fica vazio)", () => {
    expect(fonte).toMatch(/quantidade_enviar: planejadaAviamento\(num\(a\.quantidade_enviar\), fator\), quantidade_separar: separar\[i\]/);
    expect(fonte).not.toMatch(/quantidade_separar: num\(/);
    expect(fonte).not.toMatch(/quantidade_enviar: num\(e\.quantidade_enviar\)/);
  });

  it("os 3 ramos do insumo, nas 2 fichas, usam o fator; o 'a enviar' sai por `fmtOuVazio` (sem planejada de reserva)", () => {
    for (const arq of ["src/components/producao/FichaTecnica.tsx", "src/components/producao/cad/CadFichaCorte.tsx"]) {
      const s = readFileSync(arq, "utf8");
      expect(s, arq).toMatch(/linhaImpressaoInsumoVinculado\(e, e\.tamanhoVinculado, (d\.)?grades, e\.fatorLoss \?\? 1\)/);
      expect(s, arq).toMatch(/planejadaInsumo\(e\.consumo, (d\.gradeTotalGeral|totalGeral), e\.fatorLoss\)/);
      expect(s, arq).not.toMatch(/planejBase/);
      expect(s, arq).toMatch(/const planej = planejadaInsumo\(e\.consumo, gradeSumT\(t\), e\.fatorLoss\);/);
      // por tamanho: UMA função pura reparte o total conferido pela base (T16) — gravado vale, sem chave reparte, ninguém conferiu = branco
      expect(s, arq).toMatch(/enviarInsumoPorTamanhoFicha\(e\.consumo, e\.quantidade_enviar, e\.enviarPorTamanho, /);
      expect(s, arq).toMatch(/fmtOuVazio\(enviarTam\[j\]\)/);
      expect(s, arq).toMatch(/fmtOuVazio\(e\.quantidade_enviar\)/);
      expect(s, arq).toMatch(/fmtOuVazio\(v\.enviar\)/);
      expect(s, arq).toMatch(/fmtOuVazio\(a\.quantidade_separar\)/);
    }
  });
});
