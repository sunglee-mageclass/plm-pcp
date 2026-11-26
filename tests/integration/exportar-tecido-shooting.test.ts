// Exportar dados - Tecido/Shooting, Task 1 (BANCO): coluna modelos.data_shooting + data_shooting na lista fechada de
// exportar_salvar_produtos (ramo de DATA proprio; vazio limpa; data invalida = erro do ITEM, relato parcial).
// Roda SO na copia local (txn revertida; a migration e aplicada fora do teste com psql -f).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
import { modeloInterno, revenda, importado, T } from "./integracao-helpers";

describe.skipIf(!ehBancoLocal())("exportar_salvar_produtos — data_shooting (escrita)", () => {
  const SALVAR = "select public.exportar_salvar_produtos($1::jsonb) as j";
  type Item = { modelo_id: string; status: string; rev_novo?: number; motivo?: string };

  async function rev(c: Client, id: string): Promise<number> {
    return (await um<{ rev: number }>(c, "select rev from public.modelos where id = $1", [id])).rev;
  }
  async function salva(c: Client, itens: unknown[]): Promise<Item[]> {
    return (await um<{ j: Item[] }>(c, SALVAR, [JSON.stringify(itens)])).j;
  }
  async function dataShooting(c: Client, id: string): Promise<string | null> {
    return (await um<{ d: string | null }>(c, "select data_shooting::text as d from public.modelos where id = $1", [id])).d;
  }
  async function tenta(c: Client, itens: unknown): Promise<string> {
    await c.query("SAVEPOINT tenta_shooting");
    try {
      await c.query(SALVAR, [JSON.stringify(itens)]);
      await c.query("RELEASE SAVEPOINT tenta_shooting");
      return "ok";
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT tenta_shooting");
      return `${e.code} ${e.message}`;
    }
  }

  it("a coluna modelos.data_shooting existe (tipo date), sem default e SEM grant por coluna proprio (a edicao vai pela RPC)", async () => {
    await withTx(async (c) => {
      const col = await um<{ t: string; def: string | null; nul: string }>(c,
        `select data_type as t, column_default as def, is_nullable as nul from information_schema.columns
          where table_schema='public' and table_name='modelos' and column_name='data_shooting'`);
      expect(col.t).toBe("date");
      expect(col.def).toBeNull();
      expect(col.nul).toBe("YES");
      // nenhum GRANT por coluna foi dado (attacl nulo): vale so o grant de tabela de sempre, mordido pelo gatilho de pagina de modelos
      const g = await um<{ acl: string | null }>(c,
        "select attacl::text as acl from pg_attribute where attrelid = 'public.modelos'::regclass and attname = 'data_shooting'");
      expect(g.acl).toBeNull();
    });
  });

  it("grava data_shooting valida, avanca o rev e devolve rev_novo", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot A" });
      const r0 = await rev(c, a.id);
      expect(await dataShooting(c, a.id)).toBeNull();
      const r = await salva(c, [{ modelo_id: a.id, rev: r0, campos: { data_shooting: "2026-12-25" } }]);
      expect(r).toHaveLength(1);
      expect(r[0]).toMatchObject({ modelo_id: a.id, status: "salvo" });
      expect(await dataShooting(c, a.id)).toBe("2026-12-25");
      expect(r[0].rev_novo).toBe(await rev(c, a.id));
      expect(r[0].rev_novo).toBeGreaterThan(r0);
    });
  });

  it("data_shooting junto de outro campo grava os dois", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot B" });
      const r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { ncm: "61091000", data_shooting: "2027-01-02" } }]);
      expect(r[0].status).toBe("salvo");
      const d = await um<{ ncm: string }>(c, "select ncm from public.modelos where id = $1", [a.id]);
      expect(d.ncm).toBe("61091000");
      expect(await dataShooting(c, a.id)).toBe("2027-01-02");
    });
  });

  it("vazio (\"\", so espaco, null) limpa a data", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      for (const vazio of ["", "   ", null]) {
        const a = await modeloInterno(c, { nome: `ZZ Shoot limpa ${String(vazio)}` });
        const s1 = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { data_shooting: "2026-12-25" } }]);
        expect(s1[0].status).toBe("salvo");
        expect(await dataShooting(c, a.id)).toBe("2026-12-25");
        const s2 = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { data_shooting: vazio } }]);
        expect(s2[0].status).toBe("salvo");
        expect(await dataShooting(c, a.id)).toBeNull();
      }
    });
  });

  it("data invalida (32/13/2026) = erro do item (data_invalida), NAO grava; o outro item do payload salva (relato parcial)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const ruim = await modeloInterno(c, { nome: "ZZ Shoot ruim" });
      const bom = await modeloInterno(c, { nome: "ZZ Shoot bom" });
      // o "ruim" ja tem uma data: a recusa tem de PRESERVAR o valor anterior
      const pre = await salva(c, [{ modelo_id: ruim.id, rev: await rev(c, ruim.id), campos: { data_shooting: "2026-11-01" } }]);
      expect(pre[0].status).toBe("salvo");
      const rRuim = await rev(c, ruim.id);
      const r = await salva(c, [
        { modelo_id: ruim.id, rev: rRuim, campos: { data_shooting: "32/13/2026", ncm: "99999999" } },
        { modelo_id: bom.id, rev: await rev(c, bom.id), campos: { data_shooting: "2026-12-25" } },
      ]);
      const iRuim = r.find((x) => x.modelo_id === ruim.id)!;
      const iBom = r.find((x) => x.modelo_id === bom.id)!;
      expect(iRuim.status).toBe("erro");
      expect(iRuim.motivo).toBe("data_invalida");
      expect(iRuim).not.toHaveProperty("rev_novo");
      expect(iBom.status).toBe("salvo");
      // o item ruim nao gravou NADA (nem a data, nem o ncm do mesmo item; rev intacto)
      expect(await dataShooting(c, ruim.id)).toBe("2026-11-01");
      const d = await um<{ ncm: string | null }>(c, "select ncm from public.modelos where id = $1", [ruim.id]);
      expect(d.ncm).not.toBe("99999999");
      expect(await rev(c, ruim.id)).toBe(rRuim);
      // o bom gravou
      expect(await dataShooting(c, bom.id)).toBe("2026-12-25");
    });
  });

  it("outras formas invalidas: dia inexistente, texto, numero e objeto viram data_invalida (nunca erro cru/5xx)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      for (const ruim of ["2026-02-30", "amanha", "2026-13-01", 20261225, { a: 1 }, true]) {
        const a = await modeloInterno(c, { nome: `ZZ Shoot inv ${JSON.stringify(ruim)}` });
        const r0 = await rev(c, a.id);
        const r = await salva(c, [{ modelo_id: a.id, rev: r0, campos: { data_shooting: ruim } }]);
        expect(r[0].status, JSON.stringify(ruim)).toBe("erro");
        expect(r[0].motivo, JSON.stringify(ruim)).toBe("data_invalida");
        expect(await dataShooting(c, a.id)).toBeNull();
        expect(await rev(c, a.id)).toBe(r0);
      }
    });
  });

  it("regressao: salvar SEM data_shooting nao mexe no valor atual", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot regressao" });
      const s1 = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { data_shooting: "2026-12-25" } }]);
      expect(s1[0].status).toBe("salvo");
      const s2 = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { ncm: "42022100", nome: "ZZ Shoot regressao 2" } }]);
      expect(s2[0].status).toBe("salvo");
      expect(await dataShooting(c, a.id)).toBe("2026-12-25");
      const d = await um<{ ncm: string; nome: string }>(c, "select ncm, nome from public.modelos where id = $1", [a.id]);
      expect(d.ncm).toBe("42022100");
      expect(d.nome).toBe("ZZ Shoot regressao 2");
    });
  });

  it("rev velho com data_shooting = conflito (nao grava); campo desconhecido continua recusando a chamada inteira", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ Shoot conflito" });
      const r0 = await rev(c, a.id);
      const r = await salva(c, [{ modelo_id: a.id, rev: r0 - 1, campos: { data_shooting: "2026-12-25" } }]);
      expect(r[0].status).toBe("conflito");
      expect(await dataShooting(c, a.id)).toBeNull();
      expect(await tenta(c, [{ modelo_id: a.id, rev: r0, campos: { data_shooting: "2026-12-25", data_shootingx: "x" } }]))
        .toMatch(/^P0001 exportar_campo_desconhecido/);
      expect(await dataShooting(c, a.id)).toBeNull();
    });
  });
});


// ---------------------------------------------------------------------------------------------------------------------
// Task 2 (LEITURA): `tecido` (nome do Tecido 1), `data_shooting` (escalar ISO) e `shooting_status` (por variante, nivel COR) + `_cq_id`.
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

  it("data_shooting escalar = ISO aaaa-mm-dd (null se vazio)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await prod(c, "interno");
      const b = await prod(c, "interno");
      await c.query(`UPDATE public.modelos SET data_shooting = '2026-12-01' WHERE id = $1`, [a.id]);
      const ja = await exporta(c, a.col, ["nome", "data_shooting"], ["1", "2"]);
      expect(ja.niveis["1"][0].data_shooting).toBe("2026-12-01");
      expect(cores(ja)[0].data_shooting).toBe("2026-12-01"); // repetido na linha filha, como os outros escalares
      const jb = await exporta(c, b.col, ["nome", "data_shooting"], ["1"]);
      expect(jb.niveis["1"][0]).toHaveProperty("data_shooting");
      expect(jb.niveis["1"][0].data_shooting).toBeNull();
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


  it("os 3 campos novos entram no catalogo; campo fora do catalogo continua recusado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p = await prod(c, "interno");
      const j = await exporta(c, p.col, ["tecido", "data_shooting", "shooting_status"], ["2"]);
      expect(j.colunas).toEqual(["tecido", "data_shooting", "shooting_status"]);
      await c.query("SAVEPOINT inv");
      await expect(exporta(c, p.col, ["shooting_x"], ["1"])).rejects.toThrow(/exportar_campo_invalido/);
      await c.query("ROLLBACK TO SAVEPOINT inv");
    });
  });
});
