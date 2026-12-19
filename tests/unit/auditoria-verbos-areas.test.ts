import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROTULO_VERBO_BAIXA } from "@/lib/explosao-baixa";
import {
  OPCOES_VERBO_FILTRO,
  ROTULO_VERBO,
  ROTULO_VERBO_DESCONHECIDO,
  VERBOS,
  VERBOS_BANCO,
  VERBOS_DA_BAIXA,
  VERBOS_NO_FILTRO,
  ehVerboConhecido,
  rotuloVerbo,
  tomDoVerbo,
} from "@/lib/auditoria/verbos";
import { AREAS, OPCOES_AREA, ROTULO_AREA, ROTULO_AREA_DESCONHECIDA, ehAreaConhecida, rotuloArea } from "@/lib/auditoria/areas";
import { VERBOS as VERBOS_FIXTURE, VERBOS_SO_POR_ACAO, VERBO_ROTULO as ROTULO_FIXTURE } from "../fixtures/audit-verbo-casos";
import { AREAS as AREAS_FIXTURE, AREAS_POR_TABELA } from "../fixtures/audit-campos-sensiveis";

const SQL_LEITURA = readFileSync("supabase/migrations/20261231650000_auditoria_leitura.sql", "utf8");

/** Os literais de uma lista `ARRAY['a', 'b', …]` que vem logo depois de `marcador` no texto. */
function listaDepois(texto: string, marcador: string): string[] {
  const i = texto.indexOf(marcador);
  expect(i, `marcador não achado: ${marcador}`).toBeGreaterThan(-1);
  const m = /ARRAY\[([^\]]*)\]/.exec(texto.slice(i));
  expect(m, `lista ARRAY[...] não achada depois de: ${marcador}`).not.toBeNull();
  return [...m![1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
}

describe("verbos da Auditoria", () => {
  it("o site conhece os 32 verbos do banco + os 2 da baixa de estoque + exportou (35)", () => {
    expect(VERBOS_BANCO).toHaveLength(32);
    expect(VERBOS_DA_BAIXA).toEqual(["alterou_baixa", "refez_baixa"]);
    expect(VERBOS).toHaveLength(35);
    expect(new Set(VERBOS).size).toBe(35);
    expect(VERBOS[VERBOS.length - 1]).toBe("exportou");
    expect(ROTULO_VERBO.exportou).toBe("Exportou");
    expect(rotuloVerbo("exportou")).toBe("Exportou");
    expect(ehVerboConhecido("exportou")).toBe(true);
    expect(tomDoVerbo("exportou")).toBe("info");
  });

  it("anti-drift: os 35 do site incluem EXATAMENTE os da fixture do banco (mesma ordem); o único que pode estar só no TS até o merge do §12 é `exportou`", () => {
    const soNoTs = VERBOS.filter((v) => !(VERBOS_FIXTURE as readonly string[]).includes(v));
    expect(soNoTs.every((v) => v === "exportou"), `só no TS: ${soNoTs.join(",")}`).toBe(true);
    expect(VERBOS.filter((v) => (VERBOS_FIXTURE as readonly string[]).includes(v))).toEqual([...VERBOS_FIXTURE]);
    expect([...VERBOS_DA_BAIXA]).toEqual([...VERBOS_SO_POR_ACAO].filter((v) => v !== "exportou"));
  });

  it("anti-drift: os 2 da baixa são as chaves de ROTULO_VERBO_BAIXA (o texto vem de lá, não é repetido)", () => {
    expect([...VERBOS_DA_BAIXA].sort()).toEqual(Object.keys(ROTULO_VERBO_BAIXA).sort());
    for (const v of VERBOS_DA_BAIXA) expect(ROTULO_VERBO[v]).toBe(ROTULO_VERBO_BAIXA[v]);
  });

  it("cada verbo do banco tem o mesmo texto da fixture do desenho", () => {
    for (const v of VERBOS_FIXTURE) expect(ROTULO_VERBO[v], v).toBe(ROTULO_FIXTURE[v]);
  });

  it("todo verbo tem texto próprio, sem sobra e sem repetição", () => {
    expect(Object.keys(ROTULO_VERBO).sort()).toEqual([...VERBOS].sort());
    const textos = Object.values(ROTULO_VERBO);
    expect(new Set(textos).size).toBe(textos.length);
    for (const t of textos) expect(t.trim()).not.toBe("");
  });

  it("rotuloVerbo: verbo conhecido dá o texto; desconhecido, vazio ou nulo dá o texto neutro (nunca some)", () => {
    expect(rotuloVerbo("enviou_pcp")).toBe("Enviou para PCP");
    expect(rotuloVerbo("refez_baixa")).toBe("Refez a baixa de estoque");
    expect(ROTULO_VERBO_DESCONHECIDO).toBe("Outra ação");
    expect(rotuloVerbo("verbo_novo_do_futuro")).toBe(ROTULO_VERBO_DESCONHECIDO);
    expect(rotuloVerbo("")).toBe(ROTULO_VERBO_DESCONHECIDO);
    expect(rotuloVerbo(null)).toBe(ROTULO_VERBO_DESCONHECIDO);
    expect(rotuloVerbo(undefined)).toBe(ROTULO_VERBO_DESCONHECIDO);
    // chave herdada de Object não pode virar "texto"
    expect(rotuloVerbo("toString")).toBe(ROTULO_VERBO_DESCONHECIDO);
    expect(rotuloVerbo("__proto__")).toBe(ROTULO_VERBO_DESCONHECIDO);
  });

  it("ehVerboConhecido", () => {
    expect(ehVerboConhecido("pagou")).toBe(true);
    expect(ehVerboConhecido("alterou_baixa")).toBe(true);
    expect(ehVerboConhecido("nao_existe")).toBe(false);
    expect(ehVerboConhecido(null)).toBe(false);
    expect(ehVerboConhecido(42)).toBe(false);
  });

  it("tomDoVerbo: sempre devolve um tom válido, também para verbo desconhecido", () => {
    const tons = new Set(["success", "warning", "danger", "info", "neutral"]);
    for (const v of [...VERBOS, "desconhecido", null, undefined]) expect(tons.has(tomDoVerbo(v as string)), String(v)).toBe(true);
    expect(tomDoVerbo("excluiu")).toBe("danger");
    expect(tomDoVerbo("pagou")).toBe("success");
    expect(tomDoVerbo("desfez_pagamento")).toBe("warning");
    expect(tomDoVerbo("desconhecido")).toBe("neutral");
  });

  it("anti-drift TS ⇄ SQL: as opções do filtro incluem toda a lista que a 650000 VIGENTE aceita; o único extra no TS até o merge do §12 é `exportou`", () => {
    const sql = listaDepois(SQL_LEITURA, "x <> ALL (ARRAY['criou'");
    expect(sql.length).toBeGreaterThanOrEqual(34);
    for (const v of sql) expect((VERBOS_NO_FILTRO as readonly string[]).includes(v), `o SQL aceita "${v}" e o TS não`).toBe(true);
    const soNoTs = VERBOS_NO_FILTRO.filter((v) => !sql.includes(v));
    expect(soNoTs.every((v) => v === "exportou"), `só no TS: ${soNoTs.join(",")}`).toBe(true);
    expect(VERBOS_NO_FILTRO.filter((v) => sql.includes(v))).toEqual(sql);
    expect(OPCOES_VERBO_FILTRO.map((o) => o.value)).toEqual([...VERBOS_NO_FILTRO]);
    for (const o of OPCOES_VERBO_FILTRO) expect(o.label).toBe(rotuloVerbo(o.value));
  });

  it("I-4: o filtro de ação oferece alterou_baixa e refez_baixa e a lista é DERIVADA de VERBOS (uma lista só)", () => {
    const sql = listaDepois(SQL_LEITURA, "x <> ALL (ARRAY['criou'");
    for (const v of VERBOS_DA_BAIXA) {
      expect(sql).toContain(v);
      expect(VERBOS_NO_FILTRO as readonly string[]).toContain(v);
    }
    expect(VERBOS_NO_FILTRO).toBe(VERBOS);
  });
});

describe("áreas da Auditoria", () => {
  it("anti-drift: as 13 áreas do site são as da fixture e as da lista de áreas aceitas pela 650000", () => {
    expect([...AREAS]).toEqual([...AREAS_FIXTURE]);
    const sql = listaDepois(SQL_LEITURA, "x <> ALL (ARRAY['planejamento'");
    expect([...AREAS]).toEqual(sql);
  });

  it("anti-drift: toda área que a função _auditoria_area devolve existe no site", () => {
    const corpo = SQL_LEITURA.slice(SQL_LEITURA.indexOf("FUNCTION public._auditoria_area"));
    const fim = corpo.indexOf("$function$;");
    const retornos = [...corpo.slice(0, fim).matchAll(/RETURN '([a-z_]+)'/g)].map((m) => m[1]);
    expect(retornos.length).toBeGreaterThan(5);
    for (const r of new Set(retornos)) expect(ehAreaConhecida(r), r).toBe(true);
    // e toda área da fixture que alguma tabela usa também sai da função
    for (const a of new Set(Object.values(AREAS_POR_TABELA))) expect((AREAS as readonly string[]).includes(a)).toBe(true);
  });

  it("cada área tem texto próprio em português simples", () => {
    expect(Object.keys(ROTULO_AREA).sort()).toEqual([...AREAS].sort());
    expect(rotuloArea("planejamento")).toBe("Planejamento e Desenvolvimento");
    expect(rotuloArea("explosao")).toBe("Explosão");
    expect(rotuloArea("pcp_servicos")).toBe("PCP e Serviços");
    expect(rotuloArea("cq_expedicao")).toBe("CQ e Expedição");
    expect(rotuloArea("usuarios")).toBe("Usuários e permissões");
    expect(rotuloArea("outros")).toBe("Outros");
    const textos = Object.values(ROTULO_AREA);
    expect(new Set(textos).size).toBe(textos.length);
  });

  it("área desconhecida, vazia ou nula vira o texto neutro (nunca some da lista)", () => {
    expect(ROTULO_AREA_DESCONHECIDA).toBe("Outros");
    expect(rotuloArea("area_nova")).toBe("Outros");
    expect(rotuloArea("")).toBe("Outros");
    expect(rotuloArea(null)).toBe("Outros");
    expect(rotuloArea(undefined)).toBe("Outros");
    expect(rotuloArea("constructor")).toBe("Outros");
  });

  it("OPCOES_AREA: as 13, na ordem, com o texto da tela", () => {
    expect(OPCOES_AREA.map((o) => o.value)).toEqual([...AREAS]);
    for (const o of OPCOES_AREA) expect(o.label).toBe(rotuloArea(o.value));
  });
});
