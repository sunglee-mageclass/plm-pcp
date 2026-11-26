// Exportar dados / Visão Geral — tamanhos como COLUNAS de quantidade (Task 1, LEITURA): os 2 mestres `grade_qtd_planejada`/`grade_qtd_real`
// expandem em `gplan__<tam>`/`greal__<tam>` na linha de COR (nível 2). Roda SÓ na cópia local (txn revertida).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
import { modeloInterno, revenda, T } from "./integracao-helpers";

// tamanhos_grade da Loja Teste (na ORDEM da loja)
const TAMS = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
let seq = 0;

async function prod(c: Client, tipo: "interno" | "revenda", grade: Record<string, number> | null) {
  const col = `ZZ-GRADE-${Date.now().toString(36)}${seq++}`;
  const nome = `ZZ Grade ${tipo} ${col}`;
  const f = tipo === "interno" ? await modeloInterno(c, { nome }) : await revenda(c, { nome });
  await c.query(`UPDATE public.modelos SET colecao = $2 WHERE id = $1`, [f.id, col]);
  if (grade) {
    await c.query(`UPDATE public.modelo_grades SET grades = $2::jsonb WHERE modelo_id = $1 AND variante_numero = 1`, [f.id, JSON.stringify(grade)]);
  }
  return { ...f, col, nome };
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

  it("(d) mestre SEM nível cor (só 1, ou 1 e 3): nenhuma coluna de grade, mestre não vira coluna", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12 });
      for (const niveis of [["1"], ["1", "3"], ["3"]]) {
        const j = await exporta(c, p.col, ["nome", "tamanho", "grade_qtd_planejada", "grade_qtd_real"], niveis);
        expect(j.colunas).toEqual(["nome", "tamanho"]);
        for (const nv of niveis) {
          for (const l of j.niveis[nv]) {
            expect(Object.keys(l).some((k) => k.startsWith("gplan__") || k.startsWith("greal__") || k.startsWith("grade_qtd"))).toBe(false);
          }
        }
      }
    });
  });

  it("níveis 1 e 3 junto do 2: só a linha de COR recebe a grade", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno", { "40|M": 12 });
      const j = await exporta(c, p.col, ["nome", "tamanho", "grade_qtd_planejada"], ["1", "2", "3"]);
      expect(j.colunas).toEqual(["nome", "tamanho", ...TAMS.map((t) => `gplan__${t}`)]);
      for (const nv of ["1", "3"]) {
        for (const l of j.niveis[nv]) expect(Object.keys(l).some((k) => k.startsWith("gplan__"))).toBe(false);
      }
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
        `select has_function_privilege('anon','public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)','EXECUTE') as a,
                has_function_privilege('authenticated','public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)','EXECUTE') as u`);
      expect(r.a).toBe(false);
      expect(r.u).toBe(false);
    });
  });
});
