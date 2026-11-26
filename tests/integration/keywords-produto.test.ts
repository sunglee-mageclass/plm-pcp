// Keywords por produto (SEO), Task 1 (BANCO — ESCRITA): modelos.keywords (NULL = herda o padrao da loja, tenant_config.keywords),
// gravada pelo Salvar do card (salvar_card_planejamento, _header) e pela Visao Geral (exportar_salvar_produtos, campos), e coberta
// pela trava da Integracao (fn_integracao_trava_modelos). A LEITURA (retrato/Export) e a Task 2 — nao esta aqui.
// Roda SO na copia local (txn revertida). Pre-requisito: a migration 20261217100000 aplicada na copia (psql -v ON_ERROR_STOP=1 -f).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
import { modeloInterno, T } from "./integracao-helpers";
import { aplicarArquivo } from "./mig-txn";

const MIG = "supabase/migrations/20261217100000_keywords_produto_escrita.sql";
const DOWN = "supabase/rollback/20261217100000_keywords_produto_escrita_down.sql";
const DOWN_DROP = "supabase/rollback/20261217100000_keywords_produto_escrita_down_drop.sql";

const SIG = {
  card: "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)",
  exportar: "public.exportar_salvar_produtos(jsonb)",
  trava: "public.fn_integracao_trava_modelos()",
} as const;
// md5 (8 primeiros) do texto vivo ANTES (20261216180000 / 20261007130000+) e DEPOIS desta migration
const ANTES = { card: "5e076ef3", exportar: "72a6945a", trava: "6e98c10d" };
const DEPOIS = { card: "bcbfdaf9", exportar: "3b898271", trava: "fe1a71ca" };

describe.skipIf(!ehBancoLocal())("keywords por produto — escrita (Task 1)", () => {
  const SALVAR = "select public.exportar_salvar_produtos($1::jsonb) as j";
  const SALVAR_CARD = "select public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, null, null, null, null, null, null, null) as r";
  type Item = { modelo_id: string; status: string; rev_novo?: number; motivo?: string };

  async function md5s(c: Client): Promise<{ card: string; exportar: string; trava: string }> {
    const o: Record<string, string> = {};
    for (const [k, sig] of Object.entries(SIG)) {
      o[k] = (await um<{ m: string }>(c, `select left(md5(pg_get_functiondef('${sig}'::regprocedure)), 8) as m`)).m;
    }
    return o as any;
  }
  async function kw(c: Client, id: string): Promise<string | null> {
    return (await um<{ k: string | null }>(c, "select keywords as k from public.modelos where id = $1", [id])).k;
  }
  async function rev(c: Client, id: string): Promise<number> {
    return (await um<{ rev: number }>(c, "select rev from public.modelos where id = $1", [id])).rev;
  }
  async function salva(c: Client, itens: unknown[]): Promise<Item[]> {
    return (await um<{ j: Item[] }>(c, SALVAR, [JSON.stringify(itens)])).j;
  }
  /** Roda `sql` num SAVEPOINT; devolve "ok" ou "<sqlstate> <mensagem>" (a txn do teste segue viva). */
  async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<string> {
    await c.query("SAVEPOINT tenta_kw");
    try {
      await c.query(sql, params);
      await c.query("RELEASE SAVEPOINT tenta_kw");
      return "ok";
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT tenta_kw");
      return `${e.code} ${e.message}`;
    }
  }
  async function tornaIntegravel(c: Client, id: string, campos: string[]): Promise<void> {
    await c.query("delete from public.integracao_produtos where modelo_id = $1", [id]);
    await c.query(
      "insert into public.integracao_produtos (tenant_id, modelo_id, estado, campos) values ($1, $2, 'integravel', $3::text[])",
      [T, id, campos]);
  }

  it("(a) a coluna modelos.keywords existe, e text e aceita NULL", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ data_type: string; is_nullable: string; d: string | null }>(c,
        `select data_type, is_nullable, col_description('public.modelos'::regclass, ordinal_position) as d
           from information_schema.columns where table_schema = 'public' and table_name = 'modelos' and column_name = 'keywords'`);
      expect(r.data_type).toBe("text");
      expect(r.is_nullable).toBe("YES");
      expect(r.d).toMatch(/NULL = usa o padrao atual da loja/);
      const a = await modeloInterno(c, { nome: "ZZ KW default" });
      expect(await kw(c, a.id)).toBeNull(); // produto novo nasce herdando (NULL)
    });
  });

  it("(b) salvar_card_planejamento: _header {keywords} grava; {keywords:null} limpa (volta a herdar); chave ausente mantem", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ KW card" });
      await c.query(SALVAR_CARD, [a.id, JSON.stringify({ keywords: "moda, linho" }), null]);
      expect(await kw(c, a.id)).toBe("moda, linho");
      // outro campo sem a chave keywords: mantem
      await c.query(SALVAR_CARD, [a.id, JSON.stringify({ ncm: "61091000" }), null]);
      expect(await kw(c, a.id)).toBe("moda, linho");
      // null limpa
      await c.query(SALVAR_CARD, [a.id, JSON.stringify({ keywords: null }), null]);
      expect(await kw(c, a.id)).toBeNull();
    });
  });

  it("(b2) salvar_card_planejamento continua recusando chave fora da lista (lista fechada intacta)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ KW card fechada" });
      expect(await tenta(c, SALVAR_CARD, [a.id, JSON.stringify({ keywords_x: "a" }), null])).toMatch(/^P0001 header_campo_invalido: keywords_x/);
    });
  });

  it("(c) exportar_salvar_produtos: campos {keywords} grava; '' e so espacos gravam NULL; texto e aparado; chave ausente mantem", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ KW export" });
      let r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { keywords: "  x, y  " } }]);
      expect(r[0]).toMatchObject({ modelo_id: a.id, status: "salvo" });
      expect(await kw(c, a.id)).toBe("x, y");
      // outro campo, sem a chave: mantem
      r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { ncm: "61091000" } }]);
      expect(r[0].status).toBe("salvo");
      expect(await kw(c, a.id)).toBe("x, y");
      // '' = NULL (volta a herdar)
      r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { keywords: "" } }]);
      expect(r[0].status).toBe("salvo");
      expect(await kw(c, a.id)).toBeNull();
      // so espacos = NULL
      await c.query("update public.modelos set keywords = 'z' where id = $1", [a.id]);
      r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { keywords: "   " } }]);
      expect(r[0].status).toBe("salvo");
      expect(await kw(c, a.id)).toBeNull();
      // null explicito = NULL
      await c.query("update public.modelos set keywords = 'z' where id = $1", [a.id]);
      r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { keywords: null } }]);
      expect(r[0].status).toBe("salvo");
      expect(await kw(c, a.id)).toBeNull();
      // nao-texto = recusa do item (validacao P0001), nada grava
      await c.query("update public.modelos set keywords = 'z' where id = $1", [a.id]);
      r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { keywords: 5 } }]);
      expect(r[0]).toMatchObject({ status: "erro" });
      expect(r[0].motivo).toMatch(/Valor de texto invalido/);
      expect(await kw(c, a.id)).toBe("z");
    });
  });

  it("(d) trava da Integracao: produto integravel com 'keywords' marcado recusa mudar modelos.keywords (42501 integracao_travado: keywords)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ KW trava" });
      await c.query("update public.modelos set keywords = 'a' where id = $1", [a.id]);
      await tornaIntegravel(c, a.id, ["nome", "keywords"]);
      // UPDATE cru
      expect(await tenta(c, "update public.modelos set keywords = 'y' where id = $1", [a.id])).toBe("42501 integracao_travado: keywords");
      // limpar (NULL) tambem e mudanca
      expect(await tenta(c, "update public.modelos set keywords = null where id = $1", [a.id])).toBe("42501 integracao_travado: keywords");
      // mesmo valor = sem mudanca = passa (o Sheet do Dev manda tudo a cada save)
      expect(await tenta(c, "update public.modelos set keywords = 'a' where id = $1", [a.id])).toBe("ok");
      expect(await kw(c, a.id)).toBe("a");
      // pelo salvar do card
      expect(await tenta(c, SALVAR_CARD, [a.id, JSON.stringify({ keywords: "novo" }), null])).toMatch(/^42501 integracao_travado: keywords/);
      // pela Visao Geral: relato do item = erro com o motivo
      const r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { keywords: "novo" } }]);
      expect(r[0].status).toBe("erro");
      expect(r[0].motivo).toBe("integracao_travado: keywords");
      expect(await kw(c, a.id)).toBe("a");
      // integrado trava igual
      await c.query("update public.integracao_produtos set estado = 'integrado' where modelo_id = $1", [a.id]);
      expect(await tenta(c, "update public.modelos set keywords = 'y' where id = $1", [a.id])).toBe("42501 integracao_travado: keywords");
    });
  });

  it("(d2) sem 'keywords' em campos o produto integravel aceita mudar keywords; a trava dos outros campos segue", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const a = await modeloInterno(c, { nome: "ZZ KW sem campo" });
      await tornaIntegravel(c, a.id, ["nome"]);
      expect(await tenta(c, "update public.modelos set keywords = 'y' where id = $1", [a.id])).toBe("ok");
      expect(await kw(c, a.id)).toBe("y");
      const r = await salva(c, [{ modelo_id: a.id, rev: await rev(c, a.id), campos: { keywords: "w" } }]);
      expect(r[0].status).toBe("salvo");
      expect(await kw(c, a.id)).toBe("w");
      // nome continua travado
      expect(await tenta(c, "update public.modelos set nome = 'outro' where id = $1", [a.id])).toBe("42501 integracao_travado: nome");
      // produto que nao e integravel/integrado (nao_integravel): livre
      await c.query("update public.integracao_produtos set estado = 'nao_integravel' where modelo_id = $1", [a.id]);
      await c.query("update public.integracao_produtos set campos = array['keywords'] where modelo_id = $1", [a.id]);
      expect(await tenta(c, "update public.modelos set keywords = 'q' where id = $1", [a.id])).toBe("ok");
    });
  });

  it("(e) assinaturas e ACL intactas: authenticated executa as 2 RPCs de salvar, anon nao; trava so postgres/service_role", async () => {
    await withTx(async (c) => {
      const g = async (role: string, sig: string) =>
        (await um<{ x: boolean }>(c, `select has_function_privilege('${role}', '${sig}'::regprocedure, 'EXECUTE') as x`)).x;
      expect(await g("authenticated", SIG.card)).toBe(true);
      expect(await g("anon", SIG.card)).toBe(false);
      expect(await g("authenticated", SIG.exportar)).toBe(true);
      expect(await g("anon", SIG.exportar)).toBe(false);
      expect(await g("authenticated", SIG.trava)).toBe(false);
      expect(await g("anon", SIG.trava)).toBe(false);
      expect(await g("service_role", SIG.trava)).toBe(true);
      // gatilho segue ligado, BEFORE UPDATE em modelos, no modo padrao
      const t = await um<{ n: number }>(c,
        `select count(*)::int as n from pg_trigger where tgname = 'trg_zz_integracao_trava' and tgrelid = 'public.modelos'::regclass and tgenabled = 'O'`);
      expect(t.n).toBe(1);
    });
  });

  it("(f) round-trip: _down devolve os 3 textos de antes (coluna FICA, dado fica); reaplicar a ida volta aos md5 novos; idempotente", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      expect(await md5s(c)).toEqual(DEPOIS); // estado da copia = ida aplicada
      const a = await modeloInterno(c, { nome: "ZZ KW rt" });
      await c.query("update public.modelos set keywords = 'fica' where id = $1", [a.id]);

      // ida de novo por cima (guarda aceita o marcador): no-op de texto
      await aplicarArquivo(c, MIG);
      expect(await md5s(c)).toEqual(DEPOIS);

      // _down: texto de antes; a coluna e o dado FICAM
      await aplicarArquivo(c, DOWN);
      expect(await md5s(c)).toEqual(ANTES);
      expect(await kw(c, a.id)).toBe("fica");
      // _down de novo (ja de antes) = no-op
      await aplicarArquivo(c, DOWN);
      expect(await md5s(c)).toEqual(ANTES);
      // sem a ida a lista fechada do card recusa keywords
      expect(await tenta(c, SALVAR_CARD, [a.id, JSON.stringify({ keywords: "k" }), null])).toMatch(/^P0001 header_campo_invalido: keywords/);

      // ida de novo
      await aplicarArquivo(c, MIG);
      expect(await md5s(c)).toEqual(DEPOIS);
      await c.query(SALVAR_CARD, [a.id, JSON.stringify({ keywords: "k2" }), null]);
      expect(await kw(c, a.id)).toBe("k2");
    });
  });

  it("(g) guardas: funcao com texto desconhecido = P0001 e nada muda; _down_drop exige a GUC E o _down aplicado", async () => {
    await withTx(async (c) => {
      // texto desconhecido (sem marcador, md5 diferente) em exportar_salvar_produtos => ida e _down recusam
      await c.query("savepoint g1");
      await c.query(
        `create or replace function public.exportar_salvar_produtos(_itens jsonb) returns jsonb language sql as $f$ select '[]'::jsonb $f$`);
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/keywords_produto: exportar_salvar_produtos divergente/);
      await expect(aplicarArquivo(c, DOWN)).rejects.toThrow(/keywords_produto_down: exportar_salvar_produtos divergente/);
      await c.query("rollback to savepoint g1");
      expect(await md5s(c)).toEqual(DEPOIS);

      // _down_drop sem a GUC
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/confirme com SET app\.confirmo_apagar_keywords_produto/);
      // com a GUC mas com a ida ainda aplicada (funcoes de DEPOIS) => recusa
      await c.query("select set_config('app.confirmo_apagar_keywords_produto', 'sim', true)");
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/ainda nao voltou ao texto de antes/);
      // com a GUC e o _down aplicado => dropa a coluna (dentro da txn do teste, revertida)
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN_DROP);
      const r = await c.query(
        `select 1 from information_schema.columns where table_schema='public' and table_name='modelos' and column_name='keywords'`);
      expect(r.rowCount).toBe(0);
    });
  });
});
