// Exportar dados — vermelho dos obrigatórios (T5): `celulaVazia` e `celulasEmFalta` (puras) + `estilosVermelho` (a porta de estilo do `baixarExport`).
// O ARQUIVO (a célula realmente pintada no Excel) é de tests/unit/export-arquivo.test.ts; aqui só a decisão de QUAIS células pintar.
import { describe, it, expect } from "vitest";
import {
  CHAVES_INTEGRACAO_SEM_VERMELHO, celulaVazia, celulasEmFalta, estilosVermelho,
} from "@/lib/exportar/obrigatorios";
import { COR_FALTA_OBRIGATORIO } from "@/lib/integracao/export-estilo";

describe("celulaVazia — null / undefined / '' / só espaços; número e '0' são valor", () => {
  it.each([null, undefined, "", "  ", "\t", " \n "])("%j é vazia", (v) => {
    expect(celulaVazia(v)).toBe(true);
  });
  it.each([0, "0", "x", " x ", 12.5, -1, false, true])("%j NÃO é vazia (0 e '0' são valor real)", (v) => {
    expect(celulaVazia(v)).toBe(false);
  });
});

// 3 linhas, uma de cada tipo: nível 1 (SKU, sem `_variante_ordem`), linha-PAI do nível 2 (sem `_variante_ordem`) e linha de COR do nível 2 (com `_variante_ordem`).
const CAMPOS = ["nome", "ncm", "cor_base", "ref_sku", "preco_custo", "descricao"];
const SKU = { _modelo_id: "m1", nome: "Vestido", ncm: null, cor_base: null, ref_sku: "", preco_custo: 10, descricao: null };
const PAI = { nome: "Vestido", ncm: "  ", cor_base: null, ref_sku: null, preco_custo: 0, descricao: "" };
const COR = { _variante_ordem: 1, _cq_id: "c1", nome: "Vestido", ncm: "", cor_base: "", ref_sku: "", preco_custo: 10, descricao: "" };
const LINHAS = [SKU, PAI, COR];
const OBRIGATORIOS = new Set(["nome", "ncm", "cor_base", "ref_sku", "preco_custo"]);

const em = (lista: { linha: number; coluna: string }[], coluna: string) => lista.filter((c) => c.coluna === coluna).map((c) => c.linha);

describe("celulasEmFalta", () => {
  const falta = celulasEmFalta(LINHAS, CAMPOS, OBRIGATORIOS);

  it("coluna comum (ncm) vazia pinta nas 3 linhas (nível 1, linha-pai e linha de cor)", () => {
    expect(em(falta, "ncm")).toEqual([0, 1, 2]);
  });
  it("cor_base vazia pinta SÓ na linha de cor (a linha-pai e o nível 1 vêm sem cor por construção)", () => {
    expect(em(falta, "cor_base")).toEqual([2]);
  });
  it("ref_sku vazio pinta no SKU (nível 1) e na linha-pai, NUNCA na linha de cor (o SKU até a cor é calculado ao vivo)", () => {
    expect(em(falta, "ref_sku")).toEqual([0, 1]);
  });
  it("0 numérico e valor preenchido não pintam (preco_custo 0 do servidor = número, não 'vazio'; 10 é valor)", () => {
    expect(em(falta, "preco_custo")).toEqual([]);
    expect(em(falta, "nome")).toEqual([]);
  });
  it("coluna NÃO obrigatória (descricao) nunca pinta, mesmo vazia em todas as linhas", () => {
    expect(em(falta, "descricao")).toEqual([]);
  });
  it("obrigatória que NÃO está nos campos do arquivo nunca pinta (não há coluna)", () => {
    const r = celulasEmFalta(LINHAS, ["nome", "descricao"], new Set(["ncm", "cor_base"]));
    expect(r).toEqual([]);
  });
  it("obrigatórios vazio = nada a pintar", () => {
    expect(celulasEmFalta(LINHAS, CAMPOS, new Set())).toEqual([]);
  });
  it("sem linhas = []", () => {
    expect(celulasEmFalta([], CAMPOS, OBRIGATORIOS)).toEqual([]);
  });
  it("devolve linha (índice na lista, 0 = 1ª linha de dados) e coluna (a KEY, não o índice), na ordem linha → coluna do arquivo", () => {
    expect(falta).toEqual([
      { linha: 0, coluna: "ncm" }, { linha: 0, coluna: "ref_sku" },
      { linha: 1, coluna: "ncm" }, { linha: 1, coluna: "ref_sku" },
      { linha: 2, coluna: "ncm" }, { linha: 2, coluna: "cor_base" },
    ]);
  });
  it("`_variante_ordem` 0 (1ª variante) ainda é linha de cor; só null/ausente é linha-pai", () => {
    const r = celulasEmFalta([{ _variante_ordem: 0, cor_base: null, ref_sku: null }], ["cor_base", "ref_sku"], new Set(["cor_base", "ref_sku"]));
    expect(r).toEqual([{ linha: 0, coluna: "cor_base" }]);
  });
});

describe("estilosVermelho — a porta `estilos` do baixarExport", () => {
  it("pinta com a constante de falta (RGB sem #) as células de `celulasEmFalta`; não usa `linhasDaAba`", () => {
    const e = estilosVermelho(OBRIGATORIOS);
    expect(e.linhasDaAba).toBeUndefined();
    const aplicados = e.estilos!("2", LINHAS, CAMPOS);
    expect(aplicados).toEqual(celulasEmFalta(LINHAS, CAMPOS, OBRIGATORIOS).map((c) => ({ ...c, estilo: { fill: COR_FALTA_OBRIGATORIO } })));
    expect(aplicados.length).toBeGreaterThan(0);
  });
  it("a constante é um RGB de 6 dígitos hexadecimais, sem '#'", () => {
    expect(COR_FALTA_OBRIGATORIO).toBe("FFC7CE");
  });
});

describe("CHAVES_INTEGRACAO_SEM_VERMELHO", () => {
  it("espelha o v_sem_coluna do banco: foto, aviamentos, cor_apelido, tamanho", () => {
    expect([...CHAVES_INTEGRACAO_SEM_VERMELHO]).toEqual(["foto", "aviamentos", "cor_apelido", "tamanho"]);
  });
});
