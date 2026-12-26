// Exportar dados / Visão Geral — tamanhos como COLUNAS de quantidade (Task 1, LEITURA): os 2 mestres `grade_qtd_planejada`/`grade_qtd_real`
// expandem em `gplan__<tam>`/`greal__<tam>` na linha de COR (nível 2). Roda SÓ na cópia local (txn revertida).
import { describe, it, expect, vi } from "vitest";

// `montarItensGrade` mora num módulo que importa o client do Supabase (browser); aqui só interessa a montagem pura.
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => Promise.reject(new Error("sem rede nos testes")) } }));
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
import { montarItensGrade } from "@/lib/exportar/salvar-grades";
import { modeloInterno, revenda, importado, comoUsuarioCom, T } from "./integracao-helpers";

// tamanhos_grade da Loja Teste (na ORDEM da loja)
const TAMS = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
let seq = 0;

// E2 mao dupla (spec 6.2/6.4): em produto de REVENDA, salvar a grade pelo card passa a conferir a PROPORCAO DO PRODUTO (`produtos_acabados.grade_proporcao`) e a levar a quantidade para a cor/qtd_total do produto.
// Produto sem proporcao recusa toda grade que MUDA ("grade_fora_proporcao: v1 esperado {}"). A fixture dá ao produto uma proporcao coerente: por padrao, os pesos = a propria grade inicial do card
// (grade de 1 tamanho aceita qualquer total desse tamanho); os testes que trocam de tamanho passam `prop` (ou ajustam `grade_proporcao` do produto, como a pessoa faria na pagina do produto).
async function prod(c: Client, tipo: "interno" | "revenda", grade: Record<string, number> | null, prop?: Record<string, number>) {
  const col = `ZZ-GRADE-${Date.now().toString(36)}${seq++}`;
  const nome = `ZZ Grade ${tipo} ${col}`;
  const f = tipo === "interno" ? await modeloInterno(c, { nome }) : await revenda(c, { nome });
  await c.query(`UPDATE public.modelos SET colecao = $2 WHERE id = $1`, [f.id, col]);
  if (grade) {
    // E1 T6: a trava `grade_nao_fecha` recusa total != soma - a fixture grava os tamanhos JUNTO com o total (= soma), como o Planejamento faz
    const total = Object.values(grade).reduce((a, n) => a + n, 0);
    await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb, grade_total = $3 WHERE modelo_id = $1 AND variante_numero = 1`, [f.id, JSON.stringify(grade), total]);
  }
  if (tipo === "revenda") await propDoProduto(c, f.produtoId!, prop ?? grade ?? {});
  return { ...f, col, nome };
}
/** Proporcao do PRODUTO de revenda (`produtos_acabados.grade_proporcao`): e ela que o servidor usa para aceitar a linha do card (spec 6.2). */
async function propDoProduto(c: Client, produtoId: string, prop: Record<string, number>) {
  await c.query(`UPDATE public.produtos_acabados SET grade_proporcao = $2::jsonb WHERE id = $1`, [produtoId, JSON.stringify(prop)]);
}
async function cadReal(c: Client, modeloId: string, reais: Record<string, number> | null, variante = 1) {
  const cad = await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, modeloId]);
  await c.query(
    `INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais) VALUES ($1, $2, '{}'::jsonb, $3::jsonb)`,
    [cad.id, variante, reais === null ? null : JSON.stringify(reais)]);
  return cad.id;
}
async function exporta(c: Client, col: string, campos: string[], niveis: string[]) {
  return (await um<{ j: any }>(c,
    "select exportar_produtos($1, null, $2::text[], $3::text[], 50, 0) as j", [col, campos, niveis])).j;
}

// o nível 2 traz, por produto, a linha do PAI (sem cor, sem grade) e depois 1 linha por COR; a grade só vai nas de cor
const cores = (j: any): any[] => j.niveis["2"].slice(1);
const cor1 = (j: any): any => cores(j)[0];

describe.skipIf(!ehBancoLocal())("exportar_produtos — grade como colunas (nível cor)", () => {
  it("(a) mestre planejada expande gplan__<tam> na linha de cor com a qtd de modelo_grades; mestre NÃO vira coluna", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12, "42|G": 8 });
      const j = await exporta(c, p.col, ["nome", "cor_base", "grade_qtd_planejada"], ["2"]);
      const linhas = cores(j);
      expect(linhas.length).toBe(1);
      const l = linhas[0];
      expect(l.nome).toBe(p.nome);
      // a linha do PAI (1a do nivel 2) NAO leva grade; so a de cor
      expect(Object.keys(j.niveis["2"][0]).some((k) => k.startsWith("gplan__"))).toBe(false);
      expect(Number(l["gplan__40|M"])).toBe(12);
      expect(Number(l["gplan__42|G"])).toBe(8);
      // tamanho da loja sem quantidade neste produto: chave presente e NULL (vazio honesto, não 0)
      expect(l).toHaveProperty("gplan__38|P");
      expect(l["gplan__38|P"]).toBeNull();
      expect(l["gplan__34|PPP"]).toBeNull();
      // colunas: normais primeiro, depois 1 gplan__ por tamanho da loja NA ORDEM; mestre fora
      expect(j.colunas).toEqual(["nome", "cor_base", ...TAMS.map((t) => `gplan__${t}`)]);
      expect(j.colunas).not.toContain("grade_qtd_planejada");
      expect(l).not.toHaveProperty("grade_qtd_planejada");
      // planejada pedida sozinha: nenhuma chave greal__
      expect(Object.keys(l).some((k) => k.startsWith("greal__"))).toBe(false);
    });
  });

  it("(b) mestre real traz greal__<tam> de cad_grades.grades_reais (CAD do modelo, mesma variante)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12, "42|G": 8 });
      await cadReal(c, p.id, { "40|M": 9, "42|G": 4 });
      const j = await exporta(c, p.col, ["nome", "grade_qtd_real"], ["2"]);
      const l = cor1(j);
      expect(Number(l["greal__40|M"])).toBe(9);
      expect(Number(l["greal__42|G"])).toBe(4);
      expect(l["greal__38|P"]).toBeNull();
      expect(j.colunas).toEqual(["nome", ...TAMS.map((t) => `greal__${t}`)]);
      expect(j.colunas).not.toContain("grade_qtd_real");
      expect(Object.keys(l).some((k) => k.startsWith("gplan__"))).toBe(false);
    });
  });

  it("(b2) os 2 mestres juntos: colunas na ordem tamanho x [plan, real] e valores distintos", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12, "42|G": 8 });
      await cadReal(c, p.id, { "40|M": 9 });
      const j = await exporta(c, p.col, ["nome", "grade_qtd_real", "grade_qtd_planejada"], ["2"]);
      expect(j.colunas).toEqual(["nome", ...TAMS.flatMap((t) => [`gplan__${t}`, `greal__${t}`])]);
      const l = cor1(j);
      expect(Number(l["gplan__40|M"])).toBe(12);
      expect(Number(l["greal__40|M"])).toBe(9);
      expect(l["greal__42|G"]).toBeNull(); // real sem esse tamanho
      expect(Number(l["gplan__42|G"])).toBe(8);
    });
  });

  it("(c) produto SEM CAD / variante sem aquele tamanho: coluna null (não erro, não zero)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12 });
      // sem CAD nenhum: real tudo null
      let j = await exporta(c, p.col, ["nome", "grade_qtd_real"], ["2"]);
      for (const t of TAMS) expect(cor1(j)[`greal__${t}`]).toBeNull();
      // CAD só com a variante 2 (a cor da linha é a variante 1): real continua null
      await cadReal(c, p.id, { "40|M": 77 }, 2);
      j = await exporta(c, p.col, ["nome", "grade_qtd_real"], ["2"]);
      expect(cor1(j)["greal__40|M"]).toBeNull();
      // CAD com grades_reais NULL: null, sem erro
      const q = await prod(c, "interno", { "40|M": 5 });
      await cadReal(c, q.id, null);
      j = await exporta(c, q.col, ["nome", "grade_qtd_real", "grade_qtd_planejada"], ["2"]);
      expect(cor1(j)["greal__40|M"]).toBeNull();
      expect(Number(cor1(j)["gplan__40|M"])).toBe(5);
    });
  });

  it("(c2) revenda: a planejada vem de modelo_grades pela ordem da variante", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "revenda", { "38|P": 3, "40|M": 6 });
      const j = await exporta(c, p.col, ["nome", "grade_qtd_planejada"], ["2"]);
      expect(cores(j).length).toBe(1);
      expect(Number(cor1(j)["gplan__38|P"])).toBe(3);
      expect(Number(cor1(j)["gplan__40|M"])).toBe(6);
    });
  });

  it("(c3) 2 variantes (cores): cada linha de cor leva a grade da PRÓPRIA variante_numero", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      // 2a variante (ordem 2) no Tecido 1, com cor propria e grade propria
      const artigo = (await um<{ id: string }>(c, `SELECT artigo_id AS id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
      const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
      const cor2 = (await um<{ id: string }>(c,
        `INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, $2, 'ZQ') RETURNING id`, [T, `Verde ${p.col}`])).id;
      const vt2 = (await um<{ id: string }>(c,
        `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, nome_variante) VALUES ($1, $2, $3, 'Var2') RETURNING id`, [T, artigo, cor2])).id;
      await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 2)`, [mt, vt2]);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, '{"42|G":21}'::jsonb, 21)`, [p.id]);
      await cadReal(c, p.id, { "40|M": 7 }, 1);
      const j = await exporta(c, p.col, ["nome", "cor_base", "grade_qtd_planejada", "grade_qtd_real"], ["2"]);
      expect(cores(j).length).toBe(2);
      const v1 = cores(j).find((l: any) => Number(l["gplan__40|M"]) === 10);
      const v2 = cores(j).find((l: any) => Number(l["gplan__42|G"]) === 21);
      expect(v1).toBeTruthy();
      expect(v2).toBeTruthy();
      expect(v1["gplan__42|G"]).toBeNull();
      expect(Number(v1["greal__40|M"])).toBe(7);
      expect(v2["gplan__40|M"]).toBeNull();
      expect(v2["greal__40|M"]).toBeNull(); // variante 2 nao tem cad_grades
    });
  });

  it("(c4) linha de COR carrega a identidade reservada (_modelo_id/_rev/_origem/_integracao_estado/_variante_ordem); o pai do nível 2 não; _* fora de colunas", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      const artigo = (await um<{ id: string }>(c, `SELECT artigo_id AS id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
      const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
      const cor2 = (await um<{ id: string }>(c,
        `INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, $2, 'ZQ') RETURNING id`, [T, `Verde ${p.col}`])).id;
      const vt2 = (await um<{ id: string }>(c,
        `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, nome_variante) VALUES ($1, $2, $3, 'Var2') RETURNING id`, [T, artigo, cor2])).id;
      await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 2)`, [mt, vt2]);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, '{"42|G":21}'::jsonb, 21)`, [p.id]);
      const rev = Number((await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [p.id])).rev);
      const j = await exporta(c, p.col, ["nome", "cor_base", "grade_qtd_planejada"], ["1", "2"]);
      const n1 = j.niveis["1"][0];
      const pai = j.niveis["2"][0];
      expect(pai._modelo_id).toBeUndefined(); // o pai do nivel 2 NAO e editavel
      expect(pai._variante_ordem).toBeUndefined();
      expect(cores(j).length).toBe(2);
      expect(cores(j).map((l: any) => l._variante_ordem).sort()).toEqual([1, 2]);
      for (const l of cores(j)) {
        expect(l._modelo_id).toBe(p.id);
        expect(Number(l._rev)).toBe(rev);
        expect(l._origem).toBe("interno");
        expect(l._integracao_estado ?? null).toEqual(n1._integracao_estado ?? null);
        expect(l._modelo_id).toBe(n1._modelo_id);
      }
      // a ordem da variante casa com a grade da propria cor
      expect(Number(cores(j).find((l: any) => l._variante_ordem === 1)["gplan__40|M"])).toBe(10);
      expect(Number(cores(j).find((l: any) => l._variante_ordem === 2)["gplan__42|G"])).toBe(21);
      // chaves reservadas NAO sao coluna
      expect(j.colunas.filter((k: string) => k.startsWith("_"))).toEqual([]);
    });
  });

  it("(d) mestre SÓ no nível 3: nenhuma coluna de grade, mestre não vira coluna (SKU e cor recebem; o nível 3 não)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12 });
      const j = await exporta(c, p.col, ["nome", "tamanho", "grade_qtd_planejada", "grade_qtd_real"], ["3"]);
      expect(j.colunas).toEqual(["nome", "tamanho"]);
      for (const l of j.niveis["3"]) {
        expect(Object.keys(l).some((k) => k.startsWith("gplan__") || k.startsWith("greal__") || k.startsWith("grade_qtd"))).toBe(false);
      }
    });
  });

  it("níveis 1 e 3 junto do 2: o nível 3 NÃO recebe grade; SKU (soma) e COR (por variante) recebem", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12 });
      const j = await exporta(c, p.col, ["nome", "tamanho", "grade_qtd_planejada"], ["1", "2", "3"]);
      expect(j.colunas).toEqual(["nome", "tamanho", ...TAMS.map((t) => `gplan__${t}`)]);
      for (const l of j.niveis["3"]) expect(Object.keys(l).some((k) => k.startsWith("gplan__"))).toBe(false);
      expect(Number(j.niveis["1"][0]["gplan__40|M"])).toBe(12);
      expect(Number(cor1(j)["gplan__40|M"])).toBe(12);
    });
  });

  it("só os mestres em _campos: não dá erro (exportar_campos_vazio não se aplica) e as colunas são só as de grade", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12 });
      const j = await exporta(c, p.col, ["grade_qtd_planejada"], ["2"]);
      expect(j.colunas).toEqual(TAMS.map((t) => `gplan__${t}`));
      expect(Number(cor1(j)["gplan__40|M"])).toBe(12);
    });
  });

  it("o conjunto de colunas é o MESMO em qualquer página (_offset): não depende dos produtos da página", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const q = "select exportar_produtos(null,null,$1::text[],$2::text[],1,$3::int) as j";
      const a = await um<{ j: any }>(c, q, [["nome", "grade_qtd_planejada"], ["2"], 0]);
      const b = await um<{ j: any }>(c, q, [["nome", "grade_qtd_planejada"], ["2"], 3]);
      const fim = await um<{ j: any }>(c, q, [["nome", "grade_qtd_planejada"], ["2"], 100000]);
      expect(a.j.colunas).toEqual(b.j.colunas);
      expect(a.j.colunas).toEqual(fim.j.colunas);
      expect(a.j.colunas.length).toBe(1 + TAMS.length);
    });
  });

  it("mestre inválido continua recusado e ACL do _core segue fechada", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await expect(c.query("select exportar_produtos(null,null,ARRAY['grade_qtd_xx'],ARRAY['2'],1,0)")).rejects.toThrow(/exportar_campo_invalido/);
    });
    await withTx(async (c) => {
      const r = await um<{ a: boolean; u: boolean }>(c,
        `select has_function_privilege('anon','public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)','EXECUTE') as a,
                has_function_privilege('authenticated','public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer,boolean)','EXECUTE') as u`);
      expect(r.a).toBe(false);
      expect(r.u).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Grade TOTAL no SKU (nível 1): gplan__/greal__ = SOMA, entre as cores do produto, da quantidade de cada tamanho. Só leitura (sem _variante_ordem).
// ---------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("exportar_produtos — grade total no SKU (soma das cores)", () => {
  /** 2ª variante (cor) no Tecido 1 do produto interno, com grade planejada própria (mesmo padrão do teste c3). */
  async function segundaCor(c: Client, p: { id: string; col: string }, grade: Record<string, number>) {
    const artigo = (await um<{ id: string }>(c, `SELECT artigo_id AS id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
    const mt = (await um<{ id: string }>(c, `SELECT id FROM public.modelo_tecidos WHERE modelo_id = $1 AND numero = 1`, [p.id])).id;
    const cor2 = (await um<{ id: string }>(c,
      `INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, $2, 'ZQ') RETURNING id`, [T, `Verde ${p.col}`])).id;
    const vt2 = (await um<{ id: string }>(c,
      `INSERT INTO public.variantes_tecido (tenant_id, artigo_id, cor_id, nome_variante) VALUES ($1, $2, $3, 'Var2') RETURNING id`, [T, artigo, cor2])).id;
    await c.query(`INSERT INTO public.modelo_tecido_variantes (modelo_tecido_id, variante_tecido_id, ordem) VALUES ($1, $2, 2)`, [mt, vt2]);
    const total = Object.values(grade).reduce((a, b) => a + b, 0);
    await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, $2::jsonb, $3)`,
      [p.id, JSON.stringify(grade), total]);
  }
  /** 1 CAD com N linhas de cad_grades (uma por variante) — evita 2 CADs empatando em created_at dentro da txn. */
  async function cadRealVarias(c: Client, modeloId: string, porVariante: Record<number, Record<string, number> | null>) {
    const cad = await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, modeloId]);
    for (const [vn, reais] of Object.entries(porVariante)) {
      await c.query(
        `INSERT INTO public.cad_grades (cad_id, variante_numero, grades_planejadas, grades_reais) VALUES ($1, $2, '{}'::jsonb, $3::jsonb)`,
        [cad.id, Number(vn), reais === null ? null : JSON.stringify(reais)]);
    }
  }
  const sku = (j: any): any[] => j.niveis["1"];

  it("(s1) SKU + planejada: 1 linha por produto; gplan__<tam> = SOMA das cores (10 + 30 = 40); colunas trazem gplan__ por tamanho", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      await segundaCor(c, p, { "40|M": 30 });
      const j = await exporta(c, p.col, ["nome", "grade_qtd_planejada"], ["1"]);
      expect(sku(j)).toHaveLength(1); // 1 linha por produto, nao por cor
      const l = sku(j)[0];
      expect(l.nome).toBe(p.nome);
      expect(Number(l["gplan__40|M"])).toBe(40);
      expect(j.colunas).toEqual(["nome", ...TAMS.map((t) => `gplan__${t}`)]);
      expect(j.colunas).not.toContain("grade_qtd_planejada");
      expect(l).not.toHaveProperty("grade_qtd_planejada");
      // planejada pedida sozinha: nenhuma greal__
      expect(Object.keys(l).some((k) => k.startsWith("greal__"))).toBe(false);
    });
  });

  it("(s2) tamanho que só 1 cor tem = o valor dela; tamanho que NENHUMA cor tem = null (não 0)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10, "42|G": 4 });
      await segundaCor(c, p, { "40|M": 30, "44|GG": 7 });
      const l = sku(await exporta(c, p.col, ["nome", "grade_qtd_planejada"], ["1"]))[0];
      expect(Number(l["gplan__40|M"])).toBe(40); // as 2 cores
      expect(Number(l["gplan__42|G"])).toBe(4); // so a cor 1
      expect(Number(l["gplan__44|GG"])).toBe(7); // so a cor 2
      for (const t of ["34|PPP", "36|PP", "38|P"]) {
        expect(l).toHaveProperty(`gplan__${t}`);
        expect(l[`gplan__${t}`]).toBeNull(); // nenhuma cor: vazio honesto, nunca 0
      }
    });
  });

  it("(s3) SKU + real: greal__<tam> = SOMA de cad_grades.grades_reais das variantes do CAD mais recente; sem CAD = tudo null", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      await segundaCor(c, p, { "40|M": 30 });
      // sem CAD: tudo null
      let l = sku(await exporta(c, p.col, ["nome", "grade_qtd_real"], ["1"]))[0];
      for (const t of TAMS) expect(l[`greal__${t}`]).toBeNull();
      await cadRealVarias(c, p.id, { 1: { "40|M": 9, "42|G": 4 }, 2: { "40|M": 1 } });
      const j = await exporta(c, p.col, ["nome", "grade_qtd_real"], ["1"]);
      l = sku(j)[0];
      expect(Number(l["greal__40|M"])).toBe(10); // 9 + 1
      expect(Number(l["greal__42|G"])).toBe(4); // so a variante 1
      expect(l["greal__38|P"]).toBeNull();
      expect(j.colunas).toEqual(["nome", ...TAMS.map((t) => `greal__${t}`)]);
      expect(Object.keys(l).some((k) => k.startsWith("gplan__"))).toBe(false);
    });
  });

  it("(s4) os 2 mestres no SKU: colunas na ordem tamanho x [plan, real], cada uma com a própria soma", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      await segundaCor(c, p, { "40|M": 30 });
      await cadRealVarias(c, p.id, { 1: { "40|M": 9 } }); // variante 2 sem cad_grades
      const j = await exporta(c, p.col, ["nome", "grade_qtd_real", "grade_qtd_planejada"], ["1"]);
      expect(j.colunas).toEqual(["nome", ...TAMS.flatMap((t) => [`gplan__${t}`, `greal__${t}`])]);
      const l = sku(j)[0];
      expect(Number(l["gplan__40|M"])).toBe(40);
      expect(Number(l["greal__40|M"])).toBe(9);
    });
  });

  it("(s5) a linha do SKU NÃO tem _variante_ordem (só leitura por construção) mas segue com _modelo_id/_rev/_origem", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      await segundaCor(c, p, { "40|M": 30 });
      const j = await exporta(c, p.col, ["nome", "grade_qtd_planejada"], ["1", "2"]);
      const l = sku(j)[0];
      expect(l).not.toHaveProperty("_variante_ordem");
      expect(l._modelo_id).toBe(p.id);
      expect(l._origem).toBe("interno");
      expect(Number(l["gplan__40|M"])).toBe(40);
      expect(j.colunas.filter((k: string) => k.startsWith("_"))).toEqual([]);
    });
  });

  it("(s6) regressão: nível COR segue POR VARIANTE (a soma não vaza para o nível 2); SKU e COR no mesmo pedido", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      await segundaCor(c, p, { "40|M": 30, "42|G": 21 });
      await cadRealVarias(c, p.id, { 1: { "40|M": 7 }, 2: { "40|M": 2 } });
      const j = await exporta(c, p.col, ["nome", "cor_base", "grade_qtd_planejada", "grade_qtd_real"], ["1", "2"]);
      expect(Number(sku(j)[0]["gplan__40|M"])).toBe(40);
      expect(Number(sku(j)[0]["gplan__42|G"])).toBe(21);
      expect(Number(sku(j)[0]["greal__40|M"])).toBe(9);
      const cs = cores(j);
      expect(cs).toHaveLength(2);
      const v1 = cs.find((l: any) => l._variante_ordem === 1);
      const v2 = cs.find((l: any) => l._variante_ordem === 2);
      expect(Number(v1["gplan__40|M"])).toBe(10);
      expect(v1["gplan__42|G"]).toBeNull();
      expect(Number(v1["greal__40|M"])).toBe(7);
      expect(Number(v2["gplan__40|M"])).toBe(30);
      expect(Number(v2["gplan__42|G"])).toBe(21);
      expect(Number(v2["greal__40|M"])).toBe(2);
      // o pai do nivel 2 continua sem grade
      expect(Object.keys(j.niveis["2"][0]).some((k) => k.startsWith("gplan__") || k.startsWith("greal__"))).toBe(false);
    });
  });

  it("(s7) produto sem grade nenhuma: todas as colunas do SKU null (não 0); revenda soma pela ordem da variante", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const vazio = await prod(c, "interno", null);
      await c.query(`DELETE FROM public.modelo_grades WHERE modelo_id = $1`, [vazio.id]);
      const l = sku(await exporta(c, vazio.col, ["nome", "grade_qtd_planejada"], ["1"]))[0];
      for (const t of TAMS) expect(l[`gplan__${t}`]).toBeNull();
      const rv = await prod(c, "revenda", { "38|P": 3, "40|M": 6 });
      const lr = sku(await exporta(c, rv.col, ["nome", "grade_qtd_planejada"], ["1"]))[0];
      expect(Number(lr["gplan__38|P"])).toBe(3);
      expect(Number(lr["gplan__40|M"])).toBe(6);
      expect(lr["gplan__42|G"]).toBeNull();
    });
  });

  it("(s8) SKU com 1 linha por serviço: a grade total se repete igual em todas as linhas do produto", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 10 });
      await segundaCor(c, p, { "40|M": 30 });
      for (const nome of [`ZZ Corte ${p.col}`, `ZZ Costura ${p.col}`]) {
        const cat = (await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [T, nome])).id;
        await c.query(
          "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor, aprovado) VALUES ($1, $2, $3, 5, true)",
          [T, p.id, cat]);
      }
      const j = await exporta(c, p.col, ["nome", "servico_nome", "grade_qtd_planejada"], ["1"]);
      expect(sku(j)).toHaveLength(2); // 1 linha por servico
      for (const l of sku(j)) {
        expect(Number(l["gplan__40|M"])).toBe(40);
        expect(l["gplan__42|G"]).toBeNull();
        expect(l).not.toHaveProperty("_variante_ordem");
      }
      expect(j.colunas).toEqual(["nome", "servico_nome", ...TAMS.map((t) => `gplan__${t}`)]);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 2 (ESCRITA): exportar_salvar_grades — grava a PLANEJADA (modelo_grades) de produtos de REVENDA, relato parcial por item.
// ---------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("exportar_salvar_grades", () => {
  const AVE_RARA = "20c84a36-b7a0-4c26-ac59-52cb11e9d979";
  const SALVAR = "select public.exportar_salvar_grades($1::jsonb) as j";
  type Item = { modelo_id: string; status: string; rev_novo?: number; motivo?: string };

  async function rev(c: Client, id: string): Promise<number> {
    return (await um<{ rev: number }>(c, "select rev from public.modelos where id = $1", [id])).rev;
  }
  async function salva(c: Client, itens: unknown[]): Promise<Item[]> {
    return (await um<{ j: Item[] }>(c, SALVAR, [JSON.stringify(itens)])).j;
  }
  const por = (r: Item[], id: string): Item => {
    const x = r.find((i) => i.modelo_id === id);
    if (!x) throw new Error(`sem item ${id} no relato`);
    return x;
  };
  async function gradeDe(c: Client, id: string, vn = 1): Promise<Record<string, number> | null> {
    const r = await c.query(`select grades from public.modelo_grades where modelo_id = $1 and variante_numero = $2`, [id, vn]);
    return r.rows[0] ? (r.rows[0].grades as Record<string, number>) : null;
  }
  async function tenta(c: Client, itens: unknown): Promise<string> {
    await c.query("SAVEPOINT tenta_grades");
    try {
      await c.query(SALVAR, [JSON.stringify(itens)]);
      await c.query("RELEASE SAVEPOINT tenta_grades");
      return "ok";
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT tenta_grades");
      return `${e.code} ${e.message}`;
    }
  }
  const g1 = (grades: Record<string, unknown>, variante_numero = 1) => [{ variante_numero, grades }];

  it("(a) revenda: o RPC e ESTADO COMPLETO - grava so o que veio (apaga o resto); por isso o front manda a grade completa (ver WB1 abaixo)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // o card nasce num SAVEPOINT...RELEASE: o rev da filha sobe 1x por TRANSACAO e so se o card NAO foi escrito pelo topo desta txn (CLAUDE.md T5 (iii))
      await c.query("SAVEPOINT seed_a");
      // E2 (spec 6.2/6.4): a proporcao do produto e so 40|M; a grade antiga do card (38|P/42|G) e legada (fora dela, nao e tocada pelo teste) e a nova (40|M: 5) esta dentro
      const p = await prod(c, "revenda", { "38|P": 3, "42|G": 9 }, { "40|M": 1 });
      await c.query("RELEASE SAVEPOINT seed_a");
      const r0 = await rev(c, p.id);
      const r = await salva(c, [{ modelo_id: p.id, rev: r0, grades: g1({ "40|M": 5 }) }]);
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ modelo_id: p.id, status: "salvo" });
      const d = await rev(c, p.id);
      expect(d).toBeGreaterThan(r0);
      expect(r[0].rev_novo).toBe(d);
      expect(await gradeDe(c, p.id)).toEqual({ "40|M": 5 });
      const tot = await um<{ grade_total: string }>(c, `select grade_total from public.modelo_grades where modelo_id = $1 and variante_numero = 1`, [p.id]);
      expect(Number(tot.grade_total)).toBe(5);
      // a Visao Geral relê o mesmo valor
      const j = await exporta(c, p.col, ["nome", "grade_qtd_planejada"], ["2"]);
      expect(Number(cor1(j)["gplan__40|M"])).toBe(5);
      expect(cor1(j)["gplan__38|P"]).toBeNull();
    });
  });

  it("WB1: editar 1 celula pela cadeia real (leitura -> montarItensGrade -> RPC) preserva TODAS as outras variantes/tamanhos", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await c.query("SAVEPOINT seed_wb1");
      // E2 (spec 6.2/6.4): proporcao do produto 1:5:3 -> a v1 editada (3/15/9 = total 27) fica DENTRO dela; a v2 (30/4) so e conferida quando ela mesma muda (mais abaixo)
      const p = await prod(c, "revenda", { "38|P": 3, "40|M": 6, "42|G": 9 }, { "38|P": 1, "40|M": 5, "42|G": 3 });
      // 2a variante (cor) do produto de revenda, com grade propria
      const cor2 = (await um<{ id: string }>(c,
        `INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, $2, 'ZW') RETURNING id`, [T, `Rosa ${p.col}`])).id;
      await c.query(
        `INSERT INTO public.produto_acabado_variantes (tenant_id, produto_acabado_id, ordem, cor_id, peso, qtd) VALUES ($1, $2, 2, $3, 1, 5)`,
        [T, p.produtoId, cor2]);
      await c.query(`INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, 2, '{"40|M":30,"44|GG":4}'::jsonb, 34)`, [p.id]);
      await c.query("RELEASE SAVEPOINT seed_wb1");

      // leitura real: a Visao Geral (nivel cor) traz 1 linha por variante, com gplan__<tam> e _variante_ordem
      const j = await exporta(c, p.col, ["nome", "grade_qtd_planejada"], ["2"]);
      const linhasCor = cores(j);
      expect(linhasCor.map((l: any) => Number(l._variante_ordem)).sort()).toEqual([1, 2]);

      // a pessoa so editou v1 / 40|M (6 -> 15)
      const r0 = await rev(c, p.id);
      const itens = montarItensGrade(new Map([[p.id, { "gplan__1__40|M": "15" }]]), new Map([[p.id, { rev: r0 }]]), linhasCor);
      expect(itens).toHaveLength(1);
      expect(itens[0].grades.map((g) => g.variante_numero)).toEqual([1, 2]); // as 2 variantes vao no payload

      const r = await salva(c, itens);
      expect(r[0]).toMatchObject({ modelo_id: p.id, status: "salvo" });
      // so a celula editada mudou; o resto (outros tamanhos da v1 e a v2 inteira) INTACTO
      expect(await gradeDe(c, p.id, 1)).toEqual({ "38|P": 3, "40|M": 15, "42|G": 9 });
      expect(await gradeDe(c, p.id, 2)).toEqual({ "40|M": 30, "44|GG": 4 });
      const tot = await um<{ grade_total: string }>(c, `select grade_total from public.modelo_grades where modelo_id = $1 and variante_numero = 1`, [p.id]);
      expect(Number(tot.grade_total)).toBe(27);

      // zerar so UMA celula (R2): o tamanho some, os outros ficam
      // E2: a v2 vira 40|M: 30 (so esse tamanho) - a pessoa ajusta a proporcao do produto para 40|M antes de salvar, senao o servidor recusa 'grade_fora_proporcao' (a v1 nao muda: nao e conferida)
      await propDoProduto(c, p.produtoId!, { "40|M": 1 });
      const j2 = await exporta(c, p.col, ["nome", "grade_qtd_planejada"], ["2"]);
      const it2 = montarItensGrade(new Map([[p.id, { "gplan__2__44|GG": "" }]]), new Map([[p.id, { rev: await rev(c, p.id) }]]), cores(j2));
      expect((await salva(c, it2))[0].status).toBe("salvo");
      expect(await gradeDe(c, p.id, 1)).toEqual({ "38|P": 3, "40|M": 15, "42|G": 9 });
      expect(await gradeDe(c, p.id, 2)).toEqual({ "40|M": 30 });
    });
  });

  it("(b) interno e importado no MESMO payload -> erro grade_so_revenda; o item de revenda salva (relato parcial) e o interno nao muda", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const rv = await prod(c, "revenda", { "40|M": 1 });
      const it = await prod(c, "interno", { "40|M": 7 });
      const im = await importado(c, { nome: "ZZ Importado Grade" });
      const rIt = await rev(c, it.id);
      const rIm = await rev(c, im.id);
      const r = await salva(c, [
        { modelo_id: it.id, rev: rIt, grades: g1({ "40|M": 99 }) },
        { modelo_id: rv.id, rev: await rev(c, rv.id), grades: g1({ "40|M": 5 }) },
        { modelo_id: im.id, rev: rIm, grades: g1({ "40|M": 99 }) },
      ]);
      expect(r).toHaveLength(3);
      expect(por(r, it.id)).toMatchObject({ status: "erro", motivo: "grade_so_revenda" });
      expect(por(r, im.id)).toMatchObject({ status: "erro", motivo: "grade_so_revenda" });
      expect(por(r, rv.id).status).toBe("salvo");
      expect(await gradeDe(c, rv.id)).toEqual({ "40|M": 5 });
      // interno intocado: grade e rev como estavam
      expect(await gradeDe(c, it.id)).toEqual({ "40|M": 7 });
      expect(await rev(c, it.id)).toBe(rIt);
      expect(await rev(c, im.id)).toBe(rIm);
    });
  });

  it("(c) rev divergente -> conflito para ESSE item (nada muda); o outro item salva", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await prod(c, "revenda", { "40|M": 2 });
      const b = await prod(c, "revenda", { "40|M": 3 });
      const ra = await rev(c, a.id);
      const rb = await rev(c, b.id);
      await c.query("update public.modelos set ncm = '11111111' where id = $1", [a.id]); // "outra pessoa" salvou A
      const ra2 = await rev(c, a.id);
      expect(ra2).toBeGreaterThan(ra);
      const r = await salva(c, [
        { modelo_id: a.id, rev: ra, grades: g1({ "40|M": 50 }) },
        { modelo_id: b.id, rev: rb, grades: g1({ "40|M": 60 }) },
      ]);
      expect(por(r, a.id).status).toBe("conflito");
      expect(por(r, a.id).rev_novo).toBeUndefined();
      expect(por(r, b.id).status).toBe("salvo");
      expect(await gradeDe(c, a.id)).toEqual({ "40|M": 2 });
      expect(await rev(c, a.id)).toBe(ra2);
      expect(await gradeDe(c, b.id)).toEqual({ "40|M": 60 });
      // rev ausente tambem e conflito (nunca grava sem base)
      const r2 = await salva(c, [{ modelo_id: b.id, grades: g1({ "40|M": 77 }) }]);
      expect(r2[0].status).toBe("conflito");
      expect(await gradeDe(c, b.id)).toEqual({ "40|M": 60 });
    });
  });

  it("(d) modelo de OUTRA loja ou inexistente -> erro nao_encontrado_nesta_loja (nao vaza, nao grava)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await prod(c, "revenda", { "40|M": 4 });
      const outro = await um<{ id: string; rev: number }>(c,
        "insert into public.modelos (tenant_id, nome, ref, origem) values ($1, 'ZZ Revenda Outra Loja', 'XL00000003', 'revenda') returning id, rev", [AVE_RARA]);
      const r = await salva(c, [
        { modelo_id: outro.id, rev: outro.rev, grades: g1({ "40|M": 8 }) },
        { modelo_id: a.id, rev: await rev(c, a.id), grades: g1({ "40|M": 9 }) },
      ]);
      expect(por(r, outro.id)).toMatchObject({ status: "erro", motivo: "nao_encontrado_nesta_loja" });
      expect(por(r, a.id).status).toBe("salvo");
      expect(await gradeDe(c, outro.id)).toBeNull();
      expect(await rev(c, outro.id)).toBe(outro.rev);
      const r2 = await salva(c, [{ modelo_id: "00000000-0000-4000-8000-000000000001", rev: 1, grades: g1({ "40|M": 1 }) }]);
      expect(r2[0]).toMatchObject({ status: "erro", motivo: "nao_encontrado_nesta_loja" });
    });
  });

  it("(e) 0 / vazio / null / tamanho nao enviado ZERA aquele tamanho; variante so com zeros nao deixa linha", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // E2 (spec 6.2/6.4): proporcao do produto = so 40|M (a linha nova 40|M: 6 esta dentro); a grade antiga de 4 tamanhos e legada
      const p = await prod(c, "revenda", { "40|M": 5, "42|G": 8, "44|GG": 2, "38|P": 4 }, { "40|M": 1 });
      const r = await salva(c, [{ modelo_id: p.id, rev: await rev(c, p.id), grades: g1({ "40|M": 6, "42|G": 0, "44|GG": "", "38|P": null }) }]);
      expect(r[0].status).toBe("salvo");
      const g = await gradeDe(c, p.id);
      expect(g).toEqual({ "40|M": 6 });
      expect(g).not.toHaveProperty("42|G");
      expect(g).not.toHaveProperty("44|GG");
      expect(g).not.toHaveProperty("38|P");
      const tot = await um<{ grade_total: string }>(c, `select grade_total from public.modelo_grades where modelo_id = $1 and variante_numero = 1`, [p.id]);
      expect(Number(tot.grade_total)).toBe(6);
      // tamanho nao enviado (estado completo por save) tambem some
      await propDoProduto(c, p.produtoId!, { "36|PP": 1 }); // E2: a pessoa troca a proporcao do produto para 36|PP; a linha nova (36|PP: 1) fica dentro dela
      await salva(c, [{ modelo_id: p.id, rev: await rev(c, p.id), grades: g1({ "36|PP": 1 }) }]);
      expect(await gradeDe(c, p.id)).toEqual({ "36|PP": 1 });
      // tudo zero: a linha da variante some (o _core so grava variante com algum valor > 0)
      const r3 = await salva(c, [{ modelo_id: p.id, rev: await rev(c, p.id), grades: g1({ "36|PP": 0 }) }]);
      expect(r3[0].status).toBe("salvo");
      expect(await gradeDe(c, p.id)).toBeNull();
    });
  });

  it("(f) enviado ao corte: o _core NAO tem trava para a planejada hoje - o comportamento real e documentado aqui", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "revenda", { "40|M": 5 });
      await c.query(`INSERT INTO public.cad (tenant_id, modelo_id, enviado_corte) VALUES ($1, $2, true)`, [T, p.id]);
      const r = await salva(c, [{ modelo_id: p.id, rev: await rev(c, p.id), grades: g1({ "40|M": 11 }) }]);
      // Hoje salva (nenhum gatilho de modelo_grades olha o corte). Se o servidor ganhar uma trava, este teste vira 'erro' - atualize junto do front.
      expect(r[0].status).toBe("salvo");
      expect(await gradeDe(c, p.id)).toEqual({ "40|M": 11 });
    });
  });

  it("variante_numero que nao e cor do produto -> erro variante_inexistente (nada grava)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "revenda", { "40|M": 5 });
      const r = await salva(c, [{ modelo_id: p.id, rev: await rev(c, p.id), grades: g1({ "40|M": 9 }, 7) }]);
      expect(r[0]).toMatchObject({ status: "erro", motivo: "variante_inexistente" });
      expect(await gradeDe(c, p.id)).toEqual({ "40|M": 5 });
    });
  });

  it("estrutura invalida recusa a chamada inteira (P0001) e nada grava", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "revenda", { "40|M": 5 });
      const rp = await rev(c, p.id);
      const ok = { modelo_id: p.id, rev: rp };
      const casos: unknown[] = [
        [{ ...ok }],
        [{ ...ok, grades: [] }],
        [{ ...ok, grades: "x" }],
        [{ ...ok, grades: g1({ "40|M": -1 }) }],
        [{ ...ok, grades: g1({ "40|M": 1.5 }) }],
        [{ ...ok, grades: g1({ "40|M": "abc" }) }],
        [{ ...ok, grades: [{ variante_numero: 1, grades: { "40|M": 1 } }, { variante_numero: 1, grades: { "42|G": 1 } }] }],
        [{ ...ok, grades: [{ variante_numero: 0, grades: {} }] }],
        [{ ...ok, grades: [{ variante_numero: 1, grades: [] }] }],
        [{ modelo_id: "nao-e-uuid", rev: 1, grades: g1({ "40|M": 1 }) }],
        { a: 1 },
        Array.from({ length: 51 }, (_, i) => ({ modelo_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, rev: 1, grades: g1({ "40|M": 1 }) })),
      ];
      for (const itens of casos) {
        expect(await tenta(c, itens), JSON.stringify(itens).slice(0, 80)).toMatch(/^P0001 /);
      }
      expect(await gradeDe(c, p.id)).toEqual({ "40|M": 5 });
      expect(await rev(c, p.id)).toBe(rp);
    });
  });

  it("lista vazia / null = [] sem erro", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      expect((await um<{ j: unknown }>(c, "select public.exportar_salvar_grades('[]'::jsonb) as j")).j).toEqual([]);
      expect((await um<{ j: unknown }>(c, "select public.exportar_salvar_grades(null) as j")).j).toEqual([]);
    });
  });

  it("portao: so ver a pagina -> 42501 e nada grava; com EDITAR exportar_dados passa", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "revenda", { "40|M": 5 });
      const rp = await rev(c, p.id);
      await comoUsuarioCom(c, "e0000000-0000-4000-8000-0000000000f1", [["exportar_dados", true, false]]);
      expect(await tenta(c, [{ modelo_id: p.id, rev: rp, grades: g1({ "40|M": 9 }) }])).toMatch(/^42501 /);
      await comoUsuarioCom(c, "e0000000-0000-4000-8000-0000000000f2", [["exportar_dados", true, true]]);
      const r = await salva(c, [{ modelo_id: p.id, rev: rp, grades: g1({ "40|M": 9 }) }]);
      expect(r[0].status).toBe("salvo");
      expect(await gradeDe(c, p.id)).toEqual({ "40|M": 9 });
    });
  });

  it("ACL: anon sem EXECUTE, authenticated com; uma unica assinatura", async () => {
    await withTx(async (c) => {
      const s = await um<{ a: boolean; u: boolean; n: number }>(c,
        `select has_function_privilege('anon','public.exportar_salvar_grades(jsonb)','EXECUTE') as a,
                has_function_privilege('authenticated','public.exportar_salvar_grades(jsonb)','EXECUTE') as u,
                (select count(*)::int from pg_proc where proname = 'exportar_salvar_grades') as n`);
      expect(s.a).toBe(false);
      expect(s.u).toBe(true);
      expect(s.n).toBe(1);
    });
  });
});
