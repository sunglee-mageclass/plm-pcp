import { describe, it, expect } from "vitest";
import { agruparPorGrupo, GRUPO_PADRAO } from "@/components/exportar/agrupar-campos";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { CAMPOS_TECIDO, CAMPOS_AVIAMENTO, CAMPOS_INSUMO } from "@/lib/exportar/campos-por-tipo";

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

describe("catálogo do produto agrupado", () => {
  const nao_variantes = CAMPOS_EXPORT.filter((x) => !x.soVariante);
  const grupos = agruparPorGrupo(nao_variantes);
  it("grupos na ordem pedida, cada campo comum em UM grupo só", () => {
    expect(grupos.map((g) => g.grupo)).toEqual([
      "Identidade", "Preço", "Taxonomia", "Dimensões e SEO",
      "Serviços (resumo)", "Serviços (1 linha por serviço)", "Fluxo", "Custo", "Shooting", "Grade",
    ]);
    const keys = grupos.flatMap((g) => g.campos.map((k) => k.key));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(52); // +shooting_status (grupo "Shooting") +versao (grupo "Identidade", não-variante) +preco_conjunto (grupo "Preço") +lancamento (grupo "Fluxo")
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
  it("campos de variante não têm grupo (ficam no bloco de variante)", () => {
    expect(CAMPOS_EXPORT.filter((x) => x.soVariante).every((x) => x.grupo === undefined)).toBe(true);
    // shooting_status: soVariante=false (vai p/ o grupo "Shooting" no seletor, junto da data; o _core preenche só no nível cor)
    expect(CAMPOS_EXPORT.find((x) => x.key === "shooting_status")?.grupo).toBe("Shooting");
  });
});

describe("outros tipos ficam num grid só", () => {
  it.each([["tecido", CAMPOS_TECIDO], ["aviamento", CAMPOS_AVIAMENTO], ["insumo", CAMPOS_INSUMO]] as const)("%s: 1 grupo 'Colunas'", (_n, cat) => {
    const r = agruparPorGrupo(cat.filter((x) => !x.soVariante));
    expect(r).toHaveLength(1);
    expect(r[0].grupo).toBe("Colunas");
  });
});
