// Shooting por cor, Task 4 (BANCO): a data ESCALAR da Fase 1/2 (modelos.data_shooting) foi DESFEITA pela migration 20261216180000
// (aplicada fora do teste com psql -f): a coluna foi dropada e 'data_shooting' saiu da lista fechada de exportar_salvar_produtos e do
// c_header_ok de salvar_card_planejamento. A data do shooting agora e POR COR (controle_qualidade.shooting_variantes, ver shooting-por-cor.test.ts).
// Roda SO na copia local (txn revertida).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
import { modeloInterno, revenda, importado, T } from "./integracao-helpers";

describe.skipIf(!ehBancoLocal())("data_shooting escalar DESFEITA (Task 4): coluna dropada e recusada nas 2 RPCs de salvar", () => {
  const SALVAR = "select public.exportar_salvar_produtos($1::jsonb) as j";
  const SALVAR_CARD = `select public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, null, null, null, null, null, null, null) as r`;
  type Item = { modelo_id: string; status: string; rev_novo?: number; motivo?: string };

  async function rev(c: Client, id: string): Promise<number> {
    return (await um<{ rev: number }>(c, "select rev from public.modelos where id = $1", [id])).rev;
  }
  async function salva(c: Client, itens: unknown[]): Promise<Item[]> {
    return (await um<{ j: Item[] }>(c, SALVAR, [JSON.stringify(itens)])).j;
  }
  /** Roda `sql` num SAVEPOINT; devolve "ok" ou "<sqlstate> <mensagem>" (a txn do teste segue viva). */
  async function tenta(c: Client, sql: string, params: unknown[]): Promise<string> {
    await c.query("SAVEPOINT tenta_shooting");
    try {
      await c.query(sql, params);
      await c.query("RELEASE SAVEPOINT tenta_shooting");
      return "ok";
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT tenta_shooting");
      return `${e.code} ${e.message}`;
    }
  }

  it("a coluna modelos.data_shooting NAO existe mais", async () => {
    await withTx(async (c) => {
      const r = await c.query(
        `select 1 from information_schema.columns where table_schema='public' and table_name='modelos' and column_name='data_shooting'`);
      expect(r.rowCount).toBe(0);
    });
  });

  it("nenhuma funcao de public cita mais data_shooting (as 2 RPCs de salvar foram trocadas antes do DROP)", async () => {
    await withTx(async (c) => {
      const r = await c.query(
        `select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.prokind = 'f' and p.prosrc ilike '%data_shooting%'`);
      expect(r.rows).toEqual([]);
    });
  });

  it("exportar_salvar_produtos: data_shooting em campos = chamada inteira recusada (exportar_campo_desconhecido), NADA grava", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot recusa" });
      const r0 = await rev(c, a.id);
      expect(await tenta(c, SALVAR, [JSON.stringify([{ modelo_id: a.id, rev: r0, campos: { data_shooting: "2026-12-05" } }])]))
        .toMatch(/^P0001 exportar_campo_desconhecido/);
      // junto de campo valido: a chamada INTEIRA e recusada (o ncm tambem nao grava)
      expect(await tenta(c, SALVAR, [JSON.stringify([{ modelo_id: a.id, rev: r0, campos: { ncm: "61091000", data_shooting: "2026-12-05" } }])]))
        .toMatch(/^P0001 exportar_campo_desconhecido/);
      const d = await um<{ ncm: string | null }>(c, "select ncm from public.modelos where id = $1", [a.id]);
      expect(d.ncm).not.toBe("61091000");
      expect(await rev(c, a.id)).toBe(r0);
    });
  });

  it("regressao: exportar_salvar_produtos segue gravando os campos validos (rev avanca, relato salvo)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot regressao" });
      const r0 = await rev(c, a.id);
      const r = await salva(c, [{ modelo_id: a.id, rev: r0, campos: { ncm: "42022100", nome: "ZZ Shoot regressao 2" } }]);
      expect(r[0]).toMatchObject({ modelo_id: a.id, status: "salvo" });
      expect(r[0].rev_novo).toBeGreaterThan(r0);
      const d = await um<{ ncm: string; nome: string }>(c, "select ncm, nome from public.modelos where id = $1", [a.id]);
      expect(d.ncm).toBe("42022100");
      expect(d.nome).toBe("ZZ Shoot regressao 2");
    });
  });

  it("rev velho continua = conflito (nao grava) e campo desconhecido qualquer continua recusando a chamada inteira", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot conflito" });
      const r0 = await rev(c, a.id);
      const r = await salva(c, [{ modelo_id: a.id, rev: r0 - 1, campos: { ncm: "42022100" } }]);
      expect(r[0].status).toBe("conflito");
      expect(await tenta(c, SALVAR, [JSON.stringify([{ modelo_id: a.id, rev: r0, campos: { ncm: "42022100", xyz_nao_existe: "x" } }])]))
        .toMatch(/^P0001 exportar_campo_desconhecido/);
    });
  });

  it("salvar_card_planejamento: data_shooting no _header = header_campo_invalido (lista fechada), nada grava", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot card" });
      const r0 = await rev(c, a.id);
      expect(await tenta(c, SALVAR_CARD, [a.id, JSON.stringify({ data_shooting: "2026-12-05" }), r0]))
        .toMatch(/^P0001 header_campo_invalido: data_shooting/);
      // header sem a chave segue valido (a RPC viva continua salvando o cabecalho)
      expect(await tenta(c, SALVAR_CARD, [a.id, JSON.stringify({ nome: "ZZ Shoot card 2" }), r0])).toBe("ok");
      const d = await um<{ nome: string }>(c, "select nome from public.modelos where id = $1", [a.id]);
      expect(d.nome).toBe("ZZ Shoot card 2");
    });
  });
});


// ---------------------------------------------------------------------------------------------------------------------
// Task 2 (LEITURA, Fase 1; a data escalar foi DESFEITA pela Task 3 do shooting por cor): `tecido` (nome do Tecido 1) e `shooting_status` (por variante, nivel COR) + `_cq_id`.
// ---------------------------------------------------------------------------------------------------------------------
describe.skipIf(!ehBancoLocal())("exportar_produtos — tecido + shooting (leitura)", () => {
  let seq = 0;
  async function prod(c: Client, tipo: "interno" | "revenda" | "importado") {
    const col = `ZZ-SHOOT-${Date.now().toString(36)}${seq++}`;
    const nome = `ZZ Shoot ${tipo} ${col}`;
    const f = tipo === "interno" ? await modeloInterno(c, { nome }) : tipo === "revenda" ? await revenda(c, { nome }) : await importado(c, { nome });
    await c.query(`UPDATE public.modelos SET colecao = $2 WHERE id = $1`, [f.id, col]);
    return { ...f, col, nome };
  }
  async function exporta(c: Client, col: string, campos: string[], niveis: string[]) {
    return (await um<{ j: any }>(c,
      "select exportar_produtos($1, null, $2::text[], $3::text[], 50, 0) as j", [col, campos, niveis])).j;
  }
  async function cadCq(c: Client, modeloId: string, fv: Record<string, boolean> | null): Promise<string> {
    const cad = await um<{ id: string }>(c, `INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id`, [T, modeloId]);
    return (await um<{ id: string }>(c,
      `INSERT INTO public.controle_qualidade (tenant_id, cad_id, fotografado_variantes) VALUES ($1, $2, $3::jsonb) RETURNING id`,
      [T, cad.id, JSON.stringify(fv ?? {})])).id;
  }
  async function nomeTecido1(c: Client, modeloId: string, novo: string): Promise<void> {
    await c.query(
      `UPDATE public.artigos SET nome = $2 WHERE id = (SELECT artigo_id FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1)`,
      [modeloId, novo]);
  }
  const cores = (j: any): any[] => j.niveis["2"].slice(1); // 1o item do nivel 2 = linha do PAI; depois, 1 por COR

  it("tecido = nome do artigo do Tecido 1 (nivel 1 e repetido nas linhas filhas)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno");
      await nomeTecido1(c, p.id, "Malha Xis ZZ");
      const j = await exporta(c, p.col, ["nome", "tecido"], ["1", "2"]);
      expect(j.colunas).toEqual(["nome", "tecido"]);
      expect(j.niveis["1"]).toHaveLength(1);
      expect(j.niveis["1"][0].tecido).toBe("Malha Xis ZZ");
      expect(cores(j)[0].tecido).toBe("Malha Xis ZZ");
    });
  });

  it("RF1: produto SEM Tecido 1 = tecido null (nao quebra)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno");
      await nomeTecido1(c, p.id, "Malha Sumida ZZ");
      await c.query(`DELETE FROM public.modelo_tecidos WHERE modelo_id = $1 AND tipo = 'tecido' AND numero = 1`, [p.id]);
      const j = await exporta(c, p.col, ["nome", "tecido"], ["1"]);
      expect(j.niveis["1"]).toHaveLength(1);
      expect(j.niveis["1"][0]).toHaveProperty("tecido");
      expect(j.niveis["1"][0].tecido).toBeNull();
    });
  });

  it("revenda e importado = tecido null (sem Tecido 1 interno), mesmo com um modelo_tecidos solto", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      for (const tipo of ["revenda", "importado"] as const) {
        const p = await prod(c, tipo);
        const artigo = (await um<{ id: string }>(c, `SELECT id FROM public.artigos WHERE tenant_id = $1 ORDER BY id LIMIT 1`, [T])).id;
        await c.query(`INSERT INTO public.modelo_tecidos (modelo_id, artigo_id, numero, tipo) VALUES ($1, $2, 1, 'tecido')`, [p.id, artigo]);
        const j = await exporta(c, p.col, ["nome", "tecido"], ["1"]);
        expect(j.niveis["1"], tipo).toHaveLength(1);
        expect(j.niveis["1"][0].tecido, tipo).toBeNull();
      }
    });
  });

  it("data_shooting escalar foi DESFEITO (shooting por cor, Task 3): o campo nao existe mais na leitura (recusado); a data e shooting_data por cor", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await prod(c, "interno");
      await c.query("SAVEPOINT inv_ds");
      await expect(exporta(c, a.col, ["nome", "data_shooting"], ["1"])).rejects.toThrow(/exportar_campo_invalido/);
      await c.query("ROLLBACK TO SAVEPOINT inv_ds");
    });
  });

  it("shooting_status por variante: marcada = Sim; sem marca = Não; _cq_id na linha de cor (fora de colunas)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const sim = await prod(c, "interno");
      const nao = await prod(c, "interno");
      const falso = await prod(c, "interno");
      const cqSim = await cadCq(c, sim.id, { "1": true });
      const cqNao = await cadCq(c, nao.id, {});
      await cadCq(c, falso.id, { "1": false });
      const js = await exporta(c, sim.col, ["nome", "cor_base", "shooting_status"], ["2"]);
      expect(js.colunas).toEqual(["nome", "cor_base", "shooting_status"]);
      expect(js.colunas).not.toContain("_cq_id");
      expect(cores(js)).toHaveLength(1);
      expect(cores(js)[0].shooting_status).toBe("Sim");
      expect(cores(js)[0]._cq_id).toBe(cqSim);
      expect(cores(js)[0]._variante_ordem).toBe(1);
      const jn = await exporta(c, nao.col, ["nome", "cor_base", "shooting_status"], ["2"]);
      expect(cores(jn)[0].shooting_status).toBe("Não");
      expect(cores(jn)[0]._cq_id).toBe(cqNao);
      const jf = await exporta(c, falso.col, ["nome", "cor_base", "shooting_status"], ["2"]);
      expect(cores(jf)[0].shooting_status).toBe("Não"); // so 'true' conta
    });
  });

  it("RF2: produto SEM CQ (nem cad) = Não e _cq_id null; RF3: CQ so com OUTRA variante = Não", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const semCq = await prod(c, "interno");
      const outra = await prod(c, "interno");
      const cqOutra = await cadCq(c, outra.id, { "2": true }); // a variante 1 (a unica do produto) nao tem par
      const j1 = await exporta(c, semCq.col, ["nome", "shooting_status"], ["2"]);
      expect(cores(j1)[0].shooting_status).toBe("Não");
      expect(cores(j1)[0]).toHaveProperty("_cq_id");
      expect(cores(j1)[0]._cq_id).toBeNull();
      const j2 = await exporta(c, outra.col, ["nome", "shooting_status"], ["2"]);
      expect(cores(j2)[0].shooting_status).toBe("Não");
      expect(cores(j2)[0]._cq_id).toBe(cqOutra);
    });
  });

  it("shooting_status so no nivel COR: nivel 1 e 3 nao levam Sim/Não nem _cq_id", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno");
      await cadCq(c, p.id, { "1": true });
      const j = await exporta(c, p.col, ["nome", "shooting_status"], ["1", "3"]);
      expect(j.niveis["1"][0].shooting_status ?? null).toBeNull();
      for (const l of j.niveis["3"]) expect(l.shooting_status ?? null).toBeNull();
      expect(j.niveis["1"][0]).not.toHaveProperty("_cq_id");
    });
  });


  it("os 3 campos do catalogo (tecido, shooting_status, shooting_data); campo fora do catalogo continua recusado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno");
      const j = await exporta(c, p.col, ["tecido", "shooting_status", "shooting_data"], ["2"]);
      expect(j.colunas).toEqual(["tecido", "shooting_status", "shooting_data"]);
      await c.query("SAVEPOINT inv");
      await expect(exporta(c, p.col, ["shooting_x"], ["1"])).rejects.toThrow(/exportar_campo_invalido/);
      await c.query("ROLLBACK TO SAVEPOINT inv");
    });
  });
});
