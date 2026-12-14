// Anti-drift SQL ≡ TS do vermelho dos obrigatórios (Exportar › Produto): a lista de chaves da Integração que NÃO viram coluna obrigatória no Exportar.
//   SQL: `v_sem_coluna` dentro de `_exportar_obrigatorios_core` (migration 20261231100000) — o que o SERVIDOR já tira da lista.
//   TS : `CHAVES_INTEGRACAO_SEM_VERMELHO` (`@/lib/exportar/obrigatorios`) — o que a TELA tira de novo do conjunto que recebe (cinto e suspensório).
// As duas listas têm de ter EXATAMENTE os mesmos itens: se alguém mexer numa e esquecer a outra, este teste falha. Lê só o texto da migration
// (sem banco).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { CHAVES_INTEGRACAO_SEM_VERMELHO } from "@/lib/exportar/obrigatorios";

const MIGRATION = "supabase/migrations/20261231100000_exportar_obrigatorios.sql";

/** Itens do `v_sem_coluna constant text[] := ARRAY['a', 'b', …];` da migration. */
function chavesDoSql(sql: string): string[] {
  const declaracoes = [...sql.matchAll(/v_sem_coluna\s+constant\s+text\[\]\s*:=\s*ARRAY\s*\[([^\]]*)\]/gi)];
  expect(declaracoes, "a migration tem de declarar `v_sem_coluna constant text[] := ARRAY[…]` UMA vez").toHaveLength(1);
  const itens = [...declaracoes[0][1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
  expect(itens.length, "nenhum item lido de v_sem_coluna: a regex não casou com o formato da migration").toBeGreaterThan(0);
  return itens;
}

describe("anti-drift: v_sem_coluna (SQL) ≡ CHAVES_INTEGRACAO_SEM_VERMELHO (TS)", () => {
  const doSql = chavesDoSql(readFileSync(MIGRATION, "utf8"));

  it("os mesmos itens (a ordem não importa)", () => {
    expect([...doSql].sort()).toEqual([...CHAVES_INTEGRACAO_SEM_VERMELHO].sort());
  });

  it("sem item repetido em nenhum dos dois lados", () => {
    expect(new Set(doSql).size).toBe(doSql.length);
    expect(new Set(CHAVES_INTEGRACAO_SEM_VERMELHO).size).toBe(CHAVES_INTEGRACAO_SEM_VERMELHO.length);
  });

  it("o leitor da migration enxerga mesmo uma lista diferente (o teste não passaria 'por sorte')", () => {
    expect(chavesDoSql("v_sem_coluna constant text[] := ARRAY['foto', 'tamanho'];").sort()).toEqual(["foto", "tamanho"]);
    expect(chavesDoSql("v_sem_coluna constant text[] := ARRAY['foto', 'tamanho'];").sort()).not.toEqual([...CHAVES_INTEGRACAO_SEM_VERMELHO].sort());
  });
});
