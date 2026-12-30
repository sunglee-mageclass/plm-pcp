// Exportar dados por tipo — helpers puros do contrato do driver (estado do filtro por tipo, nome-base do arquivo, tipo salvo).
import { describe, it, expect } from "vitest";
import { SENTINELA_TODOS, valorFiltroValido, nomeBaseArquivo, tipoValido, TIPOS_EXPORT } from "@/components/exportar/drivers/tipos";
import { NOME_ABA_PRODUTO, NIVEIS_PRODUTO, driverProduto } from "@/components/exportar/drivers/produto";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";

describe("estado do filtro por tipo", () => {
  it("vazio = nada escolhido (prévia nao consulta)", () => {
    expect(valorFiltroValido([], [{ id: "a" }])).toBe(null);
  });
  it("sentinela __todos__ vale sempre (todos)", () => {
    expect(SENTINELA_TODOS).toBe("__todos__");
    expect(valorFiltroValido([SENTINELA_TODOS], [])).toBe(SENTINELA_TODOS);
  });
  it("id so vale se ainda existe na lista carregada", () => {
    expect(valorFiltroValido(["a"], [{ id: "a" }, { id: "b" }])).toBe("a");
    expect(valorFiltroValido(["x"], [{ id: "a" }])).toBe(null); // id sumiu
  });
  it("nome-base do arquivo por tipo segue o padrão E6 (<tipo>-AAAAMMDD-HHMM no fuso da loja)", () => {
    // 2026-12-21T01:15:00Z = 2026-12-20 22:15 em America/Sao_Paulo
    const agora = new Date("2026-12-21T01:15:00Z");
    expect(nomeBaseArquivo("tecido", { categoria: "Malha" }, agora, "America/Sao_Paulo")).toBe("tecidos-20261220-2215");
    expect(nomeBaseArquivo("tecido", { categoria: SENTINELA_TODOS }, agora, "America/Sao_Paulo")).toBe("tecidos-20261220-2215");
    expect(nomeBaseArquivo("tecido", { categoria: null }, agora, "America/Sao_Paulo")).toBe("tecidos-20261220-2215");
    expect(nomeBaseArquivo("aviamento", { categoria: "Botoes", material: "Metal" }, agora, "America/Sao_Paulo")).toBe("aviamentos-20261220-2215");
    expect(nomeBaseArquivo("aviamento", { categoria: SENTINELA_TODOS, material: SENTINELA_TODOS }, agora, "America/Sao_Paulo")).toBe("aviamentos-20261220-2215");
    expect(nomeBaseArquivo("insumo", { tipo: "Etiqueta" }, agora, "America/Sao_Paulo")).toBe("insumos-20261220-2215");
    expect(nomeBaseArquivo("insumo", { tipo: SENTINELA_TODOS }, agora, "America/Sao_Paulo")).toBe("insumos-20261220-2215");
  });
  it("nome-base do PRODUTO segue o padrão E6 (produtos-AAAAMMDD-HHMM)", () => {
    const agora = new Date("2026-12-21T01:15:00Z");
    expect(nomeBaseArquivo("produto", { colecao: "Verão", subcolecao: "R1" }, agora, "America/Sao_Paulo")).toBe("produtos-20261220-2215");
    expect(nomeBaseArquivo("produto", { colecao: "Verão", subcolecao: null }, agora, "America/Sao_Paulo")).toBe("produtos-20261220-2215");
    expect(nomeBaseArquivo("produto", { colecao: null, subcolecao: null }, agora, "UTC")).toBe("produtos-20261221-0115");
  });
});

describe("tipo salvo", () => {
  it("vazio ou desconhecido = produto; valores válidos passam", () => {
    expect(tipoValido([])).toBe("produto");
    expect(tipoValido(["xyz"])).toBe("produto");
    for (const t of TIPOS_EXPORT) expect(tipoValido([t.valor])).toBe(t.valor);
    expect(TIPOS_EXPORT.map((t) => t.valor)).toEqual(["produto", "tecido", "aviamento", "insumo"]);
  });
});

describe("driver produto (contrato)", () => {
  it("4 níveis (SKU, Até cor, 4. Movimentações, 5. SLA por etapa), abas do Excel e catálogo de sempre + o grupo SLA por etapa; prefs na tela histórica 'integracao'", () => {
    expect(driverProduto.tipo).toBe("produto");
    expect(driverProduto.catalogo).toBe(catalogoDoTipo("produto"));
    // o catálogo da tela começa pelos campos de sempre, na mesma ordem (o servidor só conhece estes); o SLA por etapa vem depois e é montado no front
    expect(driverProduto.catalogo.slice(0, CAMPOS_EXPORT.length)).toEqual(CAMPOS_EXPORT);
    expect(driverProduto.catalogo.length).toBe(CAMPOS_EXPORT.length + 7);
    expect(driverProduto.niveis).toBe(NIVEIS_PRODUTO);
    expect(NIVEIS_PRODUTO.map((n) => n.valor)).toEqual(["1", "2", "4", "5"]);
    expect(NOME_ABA_PRODUTO).toEqual({ "1": "SKU", "2": "Até cor", "4": "Movimentações", "5": "SLA por etapa" });
    expect(driverProduto.nomeAba).toBe(NOME_ABA_PRODUTO);
    expect(driverProduto.prefScreen).toBe("integracao");
  });
});
