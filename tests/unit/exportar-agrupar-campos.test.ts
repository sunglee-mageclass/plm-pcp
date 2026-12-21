import { describe, it, expect } from "vitest";
import { agruparPorGrupo, GRUPO_PADRAO } from "@/components/exportar/agrupar-campos";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { CAMPOS_TECIDO, CAMPOS_AVIAMENTO, CAMPOS_INSUMO } from "@/lib/exportar/campos-por-tipo";
import { camposVisiveis } from "@/lib/exportar/visibilidade";

const c = (key: string, grupo?: string) => ({ key, rotulo: key, soVariante: false, ...(grupo ? { grupo } : {}) });

describe("agruparPorGrupo", () => {
  it("agrupa na ordem de 1ª aparição do grupo e preserva a ordem dos campos", () => {
    const r = agruparPorGrupo([c("a", "X"), c("b", "Y"), c("c", "X"), c("d", "Z")]);
    expect(r.map((g) => g.grupo)).toEqual(["X", "Y", "Z"]);
    expect(r[0].campos.map((k) => k.key)).toEqual(["a", "c"]);
    expect(r[1].campos.map((k) => k.key)).toEqual(["b"]);
  });
  it("campo sem grupo cai em 'Colunas'", () => {
    const r = agruparPorGrupo([c("a"), c("b")]);
    expect(r).toHaveLength(1);
    expect(r[0].grupo).toBe(GRUPO_PADRAO);
    expect(GRUPO_PADRAO).toBe("Colunas");
    expect(r[0].campos.map((k) => k.key)).toEqual(["a", "b"]);
  });
  it("não perde nenhum campo", () => {
    const entrada = [c("a", "X"), c("b"), c("c", "Y"), c("d", "X"), c("e")];
    const r = agruparPorGrupo(entrada);
    expect(r.flatMap((g) => g.campos.map((k) => k.key)).sort()).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("lista vazia → nenhum grupo", () => {
    expect(agruparPorGrupo([])).toEqual([]);
  });
});

describe("catálogo do produto agrupado (como a tela agrupa: só as colunas VISÍVEIS, sem bloco à parte de variante)", () => {
  const visiveis = camposVisiveis(CAMPOS_EXPORT, [], ["1", "2"]); // sem nível marcado = a união dos níveis do driver
  const grupos = agruparPorGrupo(visiveis);
  it("grupos na ordem do catálogo (o grupo 'Cor' vem depois de Preço), cada campo visível em UM grupo só", () => {
    expect(grupos.map((g) => g.grupo)).toEqual([
      "Identidade", "Preço", "Cor", "Taxonomia", "Dimensões e SEO",
      "Serviços (resumo)", "Serviços (1 linha por serviço)", "Fluxo", "Custo", "Shooting", "Grade", "Movimentações",
    ]);
    const keys = grupos.flatMap((g) => g.campos.map((k) => k.key));
    expect(new Set(keys).size).toBe(keys.length);
    // 69 do catálogo - tamanho (só nível 3) - preco_conjunto (recurso desligado) - 7 mov_* (só nível 4) = 60
    expect(keys).toHaveLength(60);
  });
  it("campos-chave nos grupos certos (servicos_total no resumo)", () => {
    const de = (k: string) => grupos.find((g) => g.campos.some((x) => x.key === k))?.grupo;
    expect(de("servicos_total")).toBe("Serviços (resumo)");
    expect(de("servico_valor")).toBe("Serviços (1 linha por serviço)");
    expect(de("custo_real")).toBe("Custo");
    expect(de("data_lancamento")).toBe("Fluxo");
    expect(de("lancamento")).toBe("Fluxo");
    expect(de("ncm")).toBe("Dimensões e SEO");
  });
  it("Cor base, Cor apelido e Tonalidade moram no grupo 'Cor' (o bloco 'Campos de variante' saiu); toda coluna visível do produto tem grupo", () => {
    for (const k of ["cor_base", "cor_apelido", "tonalidade"]) expect(CAMPOS_EXPORT.find((x) => x.key === k)?.grupo).toBe("Cor");
    expect(grupos.find((g) => g.grupo === "Cor")?.campos.map((c) => c.key)).toEqual(["cor_base", "cor_apelido", "tonalidade"]);
    expect(visiveis.every((x) => x.grupo !== undefined)).toBe(true); // nenhum campo cai no grupo "Colunas" no produto
    // 'tamanho' (nunca visível) é o único sem grupo
    expect(CAMPOS_EXPORT.filter((x) => x.grupo === undefined).map((x) => x.key)).toEqual(["tamanho"]);
    // shooting_status: soVariante=false (vai p/ o grupo "Shooting" no seletor, junto da data; o _core preenche só no nível cor)
    expect(CAMPOS_EXPORT.find((x) => x.key === "shooting_status")?.grupo).toBe("Shooting");
  });
  it("um nível só: grupo sem coluna visível não existe (nível SKU não tem Cor/Shooting; nível Cor não tem os serviços por linha)", () => {
    const nomes = (niveis: string[]) => agruparPorGrupo(camposVisiveis(CAMPOS_EXPORT, niveis, ["1", "2"])).map((g) => g.grupo);
    expect(nomes(["1"])).not.toContain("Cor");
    expect(nomes(["1"])).not.toContain("Shooting");
    expect(nomes(["1"])).toContain("Serviços (1 linha por serviço)");
    expect(nomes(["2"])).toContain("Cor");
    expect(nomes(["2"])).toContain("Shooting");
    expect(nomes(["2"])).not.toContain("Serviços (1 linha por serviço)");
  });
});

describe("tecido: seções Cadastro / OC / Estoque / CQ / Compras (as 12 colunas de OC/estoque/CQ/compras ganharam grupo; o Nº do pedido, a 13ª, entra em Compras)", () => {
  it("2 níveis: 5 grupos na ordem do catálogo; Cadastro = as 16 de antes + Tipo + Tonalidade (com as 4 de variante, etiqueta 'só variante'); OC tem 2 (o Pedido é oculto), Estoque e CQ têm 3 colunas e Compras 9 (com o Nº do pedido e as 5 da Entrada da OC)", () => {
    const r = agruparPorGrupo(camposVisiveis(CAMPOS_TECIDO, ["1", "2"], ["1", "2"]));
    expect(r.map((g) => g.grupo)).toEqual(["Cadastro", "OC", "Estoque", "CQ", "Compras"]);
    expect(r.map((g) => g.campos.length)).toEqual([18, 2, 3, 3, 9]);
    expect(r.flatMap((g) => g.campos.map((k) => k.key))).toEqual(CAMPOS_TECIDO.filter((x) => !x.oculto).map((k) => k.key)); // nada visível se perde, mesma ordem
  });
  it("só o nível 1: continuam os 5 grupos; só o Cadastro perde as colunas de variante (as 12 novas valem nos 2 níveis)", () => {
    const so1 = agruparPorGrupo(camposVisiveis(CAMPOS_TECIDO, ["1"], ["1", "2"]));
    expect(so1.map((g) => g.grupo)).toEqual(["Cadastro", "OC", "Estoque", "CQ", "Compras"]);
    expect(so1.map((g) => g.campos.length)).toEqual([14, 2, 3, 3, 9]);
    expect(so1.flatMap((g) => g.campos.map((k) => k.key))).toEqual(CAMPOS_TECIDO.filter((x) => !x.soVariante && !x.oculto).map((k) => k.key));
  });
});

describe("outros tipos ficam num grid só", () => {
  it.each([["aviamento", CAMPOS_AVIAMENTO], ["insumo", CAMPOS_INSUMO]] as const)("%s: 1 grupo 'Colunas' (as de variante entram no mesmo grid, com a etiqueta 'só variante')", (_n, cat) => {
    const r = agruparPorGrupo(camposVisiveis(cat, ["1", "2"], ["1", "2"]));
    expect(r).toHaveLength(1);
    expect(r[0].grupo).toBe("Colunas");
    expect(r[0].campos.map((k) => k.key)).toEqual(cat.map((k) => k.key));
    // só o nível 1: continua 1 grupo, sem as colunas de variante
    const so1 = agruparPorGrupo(camposVisiveis(cat, ["1"], ["1", "2"]));
    expect(so1).toHaveLength(1);
    expect(so1[0].campos.map((k) => k.key)).toEqual(cat.filter((x) => !x.soVariante).map((k) => k.key));
  });
});
