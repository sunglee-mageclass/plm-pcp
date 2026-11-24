// Regras de tela do construtor do Relatório personalizável (src/lib/relatorio/gates.ts).
import { describe, it, expect } from "vitest";
import { MEDIDA_BY_KEY } from "@/lib/relatorio/catalogo";
import { CONFIG_PADRAO, validarConfig, type ConfigRelatorio } from "@/lib/relatorio/config";
import { motivoMedidaBloqueada, normalizarConfig, temEixoTempo } from "@/lib/relatorio/gates";

const veTudo = () => true;
const veNada = () => false;
const so = (...ks: string[]) => (k: string) => ks.includes(k);

describe("motivoMedidaBloqueada (espelho do gate do motor)", () => {
  it("medida sem gate nunca bloqueia", () => {
    expect(motivoMedidaBloqueada(MEDIDA_BY_KEY.n_produtos, veNada, true)).toBeNull();
  });
  it("custo: qualquer chave de _pode_ver_custos libera", () => {
    expect(motivoMedidaBloqueada(MEDIDA_BY_KEY.custo_real_total, veNada, true)).toMatch(/custo/);
    expect(motivoMedidaBloqueada(MEDIDA_BY_KEY.custo_real_total, so("dashboard_custos"), true)).toBeNull();
  });
  it("preço de venda e de atacado são independentes", () => {
    expect(motivoMedidaBloqueada(MEDIDA_BY_KEY.preco_varejo_medio, so("criacao_planejamento:preco_atacado"), true)).toMatch(/venda/);
    expect(motivoMedidaBloqueada(MEDIDA_BY_KEY.preco_atacado_medio, so("criacao_planejamento:preco_atacado"), true)).toBeNull();
  });
  it("preço ÷ custo exige custo E preço de venda (igual ao motor)", () => {
    const m = MEDIDA_BY_KEY.preco_sobre_custo;
    expect(motivoMedidaBloqueada(m, so("dashboard_custos"), true)).toMatch(/venda/);
    expect(motivoMedidaBloqueada(m, so("criacao_planejamento:preco_venda"), true)).toMatch(/custo/);
    expect(motivoMedidaBloqueada(m, so("dashboard_custos", "criacao_planejamento:preco_venda"), true)).toBeNull();
    expect(motivoMedidaBloqueada(m, veTudo, true)).toBeNull();
  });
  it("% reprovados exige incluir reprovados", () => {
    expect(motivoMedidaBloqueada(MEDIDA_BY_KEY.pct_reprovados, veTudo, false)).toMatch(/reprovados/);
    expect(motivoMedidaBloqueada(MEDIDA_BY_KEY.pct_reprovados, veTudo, true)).toBeNull();
  });
});

describe("normalizarConfig", () => {
  const base = (): ConfigRelatorio => structuredClone(CONFIG_PADRAO);
  it("não muta a entrada nem o CONFIG_PADRAO", () => {
    const c = base();
    c.eixos = ["categoria", "mes"];
    normalizarConfig(c);
    expect(c.opcoes.subtotais).toBe(true);
    expect(CONFIG_PADRAO.eixos).toEqual(["categoria"]);
  });
  it("linha sem eixo de tempo volta para barras", () => {
    const c = base();
    c.grafico = { tipo: "linha" };
    expect(normalizarConfig(c).grafico.tipo).toBe("barras");
    c.eixos = ["mes"];
    expect(normalizarConfig(c).grafico.tipo).toBe("linha");
  });
  it("linha só vale com o 1º eixo de tempo: [categoria, mes] volta p/ barras; [mes, categoria] mantém", () => {
    expect(temEixoTempo(["categoria", "mes"])).toBe(false);
    expect(temEixoTempo(["mes", "categoria"])).toBe(true);
    expect(temEixoTempo([])).toBe(false);
    const c = base();
    c.eixos = ["categoria", "mes"];
    c.grafico = { tipo: "linha" };
    expect(normalizarConfig(c).grafico.tipo).toBe("barras");
    c.eixos = ["mes", "categoria"];
    expect(normalizarConfig(c).grafico.tipo).toBe("linha");
  });
  it("2+ eixos forçam subtotais", () => {
    const c = base();
    c.opcoes = { subtotais: false };
    c.eixos = ["categoria", "colecao"];
    expect(normalizarConfig(c).opcoes.subtotais).toBe(true);
    c.eixos = ["categoria"];
    expect(normalizarConfig(c).opcoes.subtotais).toBe(false);
  });
  it("medida do gráfico/ordenação que saiu das medidas é descartada (e a config valida)", () => {
    const c = base();
    c.medidas = ["pecas_planejadas"];
    c.grafico = { tipo: "barras", medida: "n_produtos" };
    c.opcoes = { ordenar_por: "n_produtos" };
    const n = normalizarConfig(c);
    expect(n.grafico.medida).toBeUndefined();
    expect(n.opcoes.ordenar_por).toBeUndefined();
    expect(validarConfig(n).ok).toBe(true);
  });
  it("período sem datas (chave omitida) valida; string vazia não", () => {
    expect(validarConfig(base()).ok).toBe(true);
    const c = base();
    c.periodo = { base: "mes_ano_card", de: "" };
    expect(validarConfig(c).ok).toBe(false);
  });
});
