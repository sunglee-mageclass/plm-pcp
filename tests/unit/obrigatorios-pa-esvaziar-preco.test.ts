// CAMPOS OBRIGATÓRIOS (Deploy E, 10A-tela, revisão Opus MENOR M-1) — Salvar do Produto Acabado que ESVAZIA o preço fixo de um canal: a prévia não decide (o banco julga),
// porque perder o preço pode fazer o card voltar de coluna DEPOIS do `_preco` e a prévia lê a posição de antes (regra 12: a prévia nunca recusa o que o banco aceita).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { precoEsvaziaCanal } from "@/components/produto-acabado/obrigatorios-pa";

describe("precoEsvaziaCanal", () => {
  it("sem _preco ou só gravando valor = false", () => {
    expect(precoEsvaziaCanal(null)).toBe(false);
    expect(precoEsvaziaCanal(undefined)).toBe(false);
    expect(precoEsvaziaCanal({ tocar_varejo: true, preco_varejo_fixo: 150 })).toBe(false);
    expect(precoEsvaziaCanal({ tocar_atacado: true, preco_atacado_fixo: 80, tocar_varejo: true, preco_varejo_fixo: 150 })).toBe(false);
  });
  it("algum canal tocado com valor null = true (varejo, atacado, ou um dos dois)", () => {
    expect(precoEsvaziaCanal({ tocar_varejo: true, preco_varejo_fixo: null })).toBe(true);
    expect(precoEsvaziaCanal({ tocar_atacado: true, preco_atacado_fixo: null })).toBe(true);
    expect(precoEsvaziaCanal({ tocar_atacado: true, preco_atacado_fixo: 80, tocar_varejo: true, preco_varejo_fixo: null })).toBe(true);
  });
  it("o Sheet sai da prévia (return null) quando o Salvar esvazia o preço, ANTES de qualquer leitura", () => {
    const src = readFileSync("src/components/produto-acabado/ProdutoAcabadoSheet.tsx", "utf8");
    const i = src.indexOf("const previaDoSalvarPA = (");
    const corpo = src.slice(i, src.indexOf("previaComLeituraFresca(", i));
    expect(corpo).toMatch(/if \(precoEsvaziaCanal\(preco\)\) return null;/);
  });
});
