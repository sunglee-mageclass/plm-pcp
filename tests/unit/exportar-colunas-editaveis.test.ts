import { describe, it, expect } from "vitest";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { CHAVE_ESCRITA_EXPORT, EDITAVEL_BY_KEY, chaveEscritaExport, ehEditavel } from "@/lib/exportar/colunas-editaveis";

const editavel = (k: string) => EDITAVEL_BY_KEY.get(k)!.editavel;

describe("colunas editáveis do Exportar", () => {
  it("todas as chaves do CAMPOS_EXPORT estão classificadas", () => {
    for (const c of CAMPOS_EXPORT) expect(EDITAVEL_BY_KEY.has(c.key), c.key).toBe(true);
  });

  it("campos de produto são editáveis com a entrada certa", () => {
    for (const k of ["nome", "ncm", "titulo", "descricao", "subcolecao", "peso", "comprimento", "largura", "altura"]) {
      expect(editavel(k), k).toBe(true);
      expect(EDITAVEL_BY_KEY.get(k)!.escopo).toBe("produto");
      expect(EDITAVEL_BY_KEY.get(k)!.entrada).toBe("texto");
    }
    for (const k of ["preco_venda", "preco_atacado", "preco_anterior"]) {
      expect(editavel(k), k).toBe(true);
      expect(EDITAVEL_BY_KEY.get(k)!.entrada).toBe("money");
    }
    for (const k of ["categoria", "subcategoria1", "subcategoria2", "colecao", "linha"]) {
      expect(editavel(k), k).toBe(true);
      expect(EDITAVEL_BY_KEY.get(k)!.entrada).toBe("dropdown");
    }
  });

  it("variante e serviço têm escopo próprio e não são editáveis", () => {
    for (const k of ["cor_base", "cor_apelido", "tamanho"]) {
      expect(EDITAVEL_BY_KEY.get(k)!.escopo).toBe("variante");
      expect(editavel(k)).toBe(false);
    }
    for (const k of [
      "servico_nome", "servico_fornecedor", "servico_valor", "servico_status",
      "servicos", "servicos_fornecedores", "servicos_status", "servico_status_geral", "servicos_total",
    ]) {
      expect(EDITAVEL_BY_KEY.get(k)!.escopo, k).toBe("servico");
      expect(editavel(k), k).toBe(false);
    }
  });

  it("derivados não são editáveis (inclui grupo e categoria_tecido)", () => {
    for (const k of [
      "preco_custo", "custo_previsto", "custo_real", "mao_obra_total", "status_kanban", "lancado", "status_cq",
      "direcionamento", "data_desenho_tecnico", "data_piloto", "data_aprovacao", "data_lancamento",
      "categoria_tecido", "grupo", "ref_sku", "origem", "metatag",
    ]) {
      expect(EDITAVEL_BY_KEY.get(k)!.escopo, k).toBe("derivado");
      expect(editavel(k), k).toBe(false);
    }
  });

  it("keywords (por produto): editável (texto, escopo produto) e escrita pela MESMA chave `keywords`", () => {
    expect(EDITAVEL_BY_KEY.get("keywords")).toMatchObject({ escopo: "produto", editavel: true, entrada: "texto" });
    expect(ehEditavel("keywords", "interno", "nao_integravel", false, false)).toBe(true); // sem permissão de preço também
    expect(ehEditavel("keywords", "revenda", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("keywords", "interno", "integravel", true, true)).toBe(false);
    expect(ehEditavel("keywords", "interno", "integrado", true, true)).toBe(false);
    expect(chaveEscritaExport("keywords")).toBe("keywords");
    expect(CHAVE_ESCRITA_EXPORT).not.toHaveProperty("keywords");
  });

  it("chave desconhecida não é editável", () => {
    expect(ehEditavel("nao_existe", "interno", "nao_integravel", true, true)).toBe(false);
  });

  it("preço de venda de comprado (revenda/importado) não é editável; interno é", () => {
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("preco_venda", "revenda", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("preco_venda", "importado", "nao_integravel", true, true)).toBe(false);
    // só o preço de venda é derivado no comprado; o resto continua editável
    expect(ehEditavel("preco_atacado", "revenda", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("nome", "revenda", "nao_integravel", true, true)).toBe(true);
  });

  it("produto integrável/integrado trava os campos", () => {
    expect(ehEditavel("nome", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("nome", "interno", "integravel", true, true)).toBe(false);
    expect(ehEditavel("nome", "interno", "integrado", true, true)).toBe(false);
    expect(ehEditavel("categoria", "interno", "integrado", true, true)).toBe(false);
  });

  it("sem permissão de preço trava só o preço correspondente", () => {
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", false, true)).toBe(false);
    expect(ehEditavel("preco_anterior", "interno", "nao_integravel", false, true)).toBe(false);
    expect(ehEditavel("preco_atacado", "interno", "nao_integravel", false, true)).toBe(true);
    expect(ehEditavel("preco_atacado", "interno", "nao_integravel", true, false)).toBe(false);
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", true, false)).toBe(true);
    expect(ehEditavel("nome", "interno", "nao_integravel", false, false)).toBe(true);
  });
});
