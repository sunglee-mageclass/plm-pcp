/**
 * Anti-drift catálogo TS (src/lib/integracao/campos.ts) × SQL VIVO da Integração: layout (na ordem), rótulos,
 * `_integracao_padrao()` = CAMPOS_PADRAO e `_integracao_opcionais()` = CAMPOS_OPCIONAIS.
 * ⚠️ A FONTE do corpo SQL é a migration MAIS RECENTE que redefiniu essas 4 funções: a frente tecido/aviamento
 * (`20261220100000_integracao_tecav.sql`, T1) acrescentou subcategoria_tecido (layout nº 22) e aviamentos (nº 23) por cima
 * da I3b (`20261030110000`, que tinha 21). Quando uma frente nova redefinir de novo _integracao_layout/_padrao/_opcionais/
 * _rotulos, apontar esta constante para a migration dela. O teste de banco (txn revertida) prova o MESMO no texto vivo.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as campos from "@/lib/integracao/campos";

const SQL = readFileSync("supabase/migrations/20261220100000_integracao_tecav.sql", "utf8");

/** Corpo (entre AS $function$ e $function$) da função `nome` — a ÚLTIMA definição no arquivo (a vigente). */
function corpo(nome: string): string {
  const cria = `CREATE OR REPLACE FUNCTION public.${nome}(`;
  const i = SQL.indexOf(cria);
  expect(i, nome).toBeGreaterThan(-1);
  expect(SQL.indexOf(cria, i + 1), `${nome} 2×`).toBe(-1);
  const a = SQL.indexOf("AS $function$", i) + "AS $function$".length;
  return SQL.slice(a, SQL.indexOf("$function$", a));
}
const chaves = (txt: string): string[] => [...txt.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
const semComentarios = (txt: string): string => txt.replace(/--[^\n]*/g, "");

const LAYOUT_SQL = chaves(semComentarios(corpo("_integracao_layout")).match(/ARRAY\[([\s\S]*?)\]::text\[\]/)![1]);
const ROTULOS_SQL: Record<string, string> = Object.fromEntries(
  [...semComentarios(corpo("_integracao_rotulos")).matchAll(/'([a-z_]+)', '([^']+)'/g)].map((m) => [m[1], m[2]]),
);
/** _integracao_padrao() = concatenação de fatias [i:j] (1-based, inclusivas) do layout. */
const PADRAO_SQL: string[] = [...semComentarios(corpo("_integracao_padrao")).matchAll(/\[(\d+):(\d+)\]/g)]
  .flatMap((m) => LAYOUT_SQL.slice(Number(m[1]) - 1, Number(m[2])));
const OPCIONAIS_SQL = chaves(semComentarios(corpo("_integracao_opcionais")).match(/ARRAY\[([\s\S]*?)\]::text\[\]/)![1]);

describe("integracao/campos × SQL vivo (anti-drift; fonte = tecav 20261220100000)", () => {
  it("SQL vivo: 23 chaves; 19–23 = colecao, categoria_tecido, linha, subcategoria_tecido, aviamentos; padrão = 1–17 + 19–22; opcionais = os 5", () => {
    expect(LAYOUT_SQL).toHaveLength(23);
    expect(LAYOUT_SQL.slice(17)).toEqual(["foto", "colecao", "categoria_tecido", "linha", "subcategoria_tecido", "aviamentos"]);
    // _integracao_padrao() = layout[1:17] || layout[19:22] — inclui subcategoria_tecido (22, MARCADA), NÃO inclui foto (18)
    // nem aviamentos (23, DESMARCADO).
    expect(PADRAO_SQL).toEqual([...LAYOUT_SQL.slice(0, 17), "colecao", "categoria_tecido", "linha", "subcategoria_tecido"]);
    expect(OPCIONAIS_SQL).toEqual(["colecao", "categoria_tecido", "linha", "subcategoria_tecido", "aviamentos"]);
    expect(ROTULOS_SQL).toMatchObject({
      colecao: "Coleção", categoria_tecido: "Categoria do Tecido Principal", linha: "Linha",
      subcategoria_tecido: "Subcategoria do Tecido Principal", aviamentos: "Aviamentos (categoria/subcategoria)",
    });
    expect(Object.keys(ROTULOS_SQL).sort()).toEqual([...LAYOUT_SQL].sort());
  });
  it("LAYOUT_KEYS (TS) = _integracao_layout() (vivo), na MESMA ordem", () => {
    expect(campos.LAYOUT_KEYS).toEqual(LAYOUT_SQL);
  });
  it("rótulos (TS) = _integracao_rotulos() (vivo)", () => {
    for (const c of campos.CAMPOS) expect(c.rotulo, c.key).toBe(ROTULOS_SQL[c.key]);
  });
  it("CAMPOS_PADRAO (TS) = _integracao_padrao(); CAMPOS_OPCIONAIS (TS) = _integracao_opcionais()", () => {
    const m = campos as unknown as { CAMPOS_PADRAO: string[]; CAMPOS_OPCIONAIS?: string[] };
    expect(m.CAMPOS_PADRAO).toEqual(PADRAO_SQL);
    expect(m.CAMPOS_OPCIONAIS).toEqual(OPCIONAIS_SQL);
  });
});
