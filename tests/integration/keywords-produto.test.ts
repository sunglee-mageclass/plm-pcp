// Keywords por produto (SEO), Task 1 (BANCO — ESCRITA): modelos.keywords (NULL = herda o padrao da loja, tenant_config.keywords),
// gravada pelo Salvar do card (salvar_card_planejamento, _header) e pela Visao Geral (exportar_salvar_produtos, campos), e coberta
// pela trava da Integracao (fn_integracao_trava_modelos). A LEITURA (retrato/Export) e a Task 2 — nao esta aqui.
// Roda SO na copia local (txn revertida). Pre-requisito: a migration 20261217100000 aplicada na copia (psql -v ON_ERROR_STOP=1 -f).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
import { modeloInterno, T } from "./integracao-helpers";
import { aplicarArquivo } from "./mig-txn";
import { voltaEquipeLeituraSePreciso } from "./keywords-leitura-helpers";

const MIG = "supabase/migrations/20261217100000_keywords_produto_escrita.sql";
const DOWN = "supabase/rollback/20261217100000_keywords_produto_escrita_down.sql";
const DOWN_DROP = "supabase/rollback/20261217100000_keywords_produto_escrita_down_drop.sql";

// Cronograma & Pilotos (Task 2, 20261203110000) fica POR CIMA desta migration: a RPC viva tem 11 args (+ `_colaboradores`).
// SIG_CARD10 = a de 10 args, que so existe depois de desfazer a Task 2 (LIFO) — usada nos testes de ida/volta desta migration.
const SIG_CARD10 = "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)";
const DOWN_EQUIPE_RPC = "supabase/rollback/20261203110000_colaboradores_rpc_down.sql";
const SIG = {
  card: "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)",
  exportar: "public.exportar_salvar_produtos(jsonb)",
  trava: "public.fn_integracao_trava_modelos()",
} as const;
// md5 (8 primeiros) do texto vivo ANTES (20261216180000 / 20261007130000+) e DEPOIS desta migration
const ANTES = { card: "5e076ef3", exportar: "72a6945a", trava: "6e98c10d" };
// DEPOIS = estado vivo da copia (keywords + Task 2 da equipe: card de 11 args d3df4b2f); DEPOIS_KW = so a keywords (card de 10 args bcbfdaf9).
const DEPOIS = { card: "d3df4b2f", exportar: "3b898271", trava: "fe1a71ca" };
const DEPOIS_KW = { ...DEPOIS, card: "bcbfdaf9" };

describe.skipIf(!ehBancoLocal())("keywords por produto — escrita (Task 1)", () => {
  const SALVAR = "select public.exportar_salvar_produtos($1::jsonb) as j";
  const SALVAR_CARD = "select public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, null, null, null, null, null, null, null) as r";
  type Item = { modelo_id: string; status: string; rev_novo?: number; motivo?: string };

  async function md5s(c: Client, card10 = false): Promise<{ card: string; exportar: string; trava: string }> {
    const o: Record<string, string> = {};
    for (const [k, sig0] of Object.entries(SIG)) {
      const sig = k === "card" && card10 ? SIG_CARD10 : sig0;
      o[k] = (await um<{ m: string }>(c, `select left(md5(pg_get_functiondef('${sig}'::regprocedure)), 8) as m`)).m;
    }
    return o as any;
  }
  /** Desfaz a Task 2 da equipe (RPC de 11 args -> 10 args) DENTRO da txn do teste (a keywords e a camada de baixo). */
  async function desfazEquipeRpc(c: Client): Promise<void> {
    const r = await um<{ tem: boolean }>(c, `select to_regprocedure('${SIG.card}') is not null as tem`);
    if (r.tem) await aplicarArquivo(c, DOWN_EQUIPE_RPC);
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
      expect(await md5s(c)).toEqual(DEPOIS); // estado da copia = ida aplicada (+ Task 2 da equipe por cima)
      await desfazEquipeRpc(c); // LIFO: a Task 2 sai antes; dai em diante o card volta a ser o de 10 args
      expect(await md5s(c, true)).toEqual(DEPOIS_KW);
      const a = await modeloInterno(c, { nome: "ZZ KW rt" });
      await c.query("update public.modelos set keywords = 'fica' where id = $1", [a.id]);

      // ida de novo por cima (guarda aceita o marcador): no-op de texto
      await aplicarArquivo(c, MIG);
      expect(await md5s(c, true)).toEqual(DEPOIS_KW);

      // _down: texto de antes; a coluna e o dado FICAM
      await aplicarArquivo(c, DOWN);
      expect(await md5s(c, true)).toEqual(ANTES);
      expect(await kw(c, a.id)).toBe("fica");
      // _down de novo (ja de antes) = no-op
      await aplicarArquivo(c, DOWN);
      expect(await md5s(c, true)).toEqual(ANTES);
      // sem a ida a lista fechada do card recusa keywords
      expect(await tenta(c, SALVAR_CARD, [a.id, JSON.stringify({ keywords: "k" }), null])).toMatch(/^P0001 header_campo_invalido: keywords/);

      // ida de novo
      await aplicarArquivo(c, MIG);
      expect(await md5s(c, true)).toEqual(DEPOIS_KW);
      await c.query(SALVAR_CARD, [a.id, JSON.stringify({ keywords: "k2" }), null]);
      expect(await kw(c, a.id)).toBe("k2");
    });
  });

  it("(g) guardas: funcao com texto desconhecido = P0001 e nada muda; _down_drop exige a GUC E o _down aplicado", async () => {
    await withTx(async (c) => {
      await desfazEquipeRpc(c); // LIFO: a Task 2 sai antes (a guarda da ida/volta desta migration olha o card de 10 args)
      await voltaEquipeLeituraSePreciso(c); // LIFO: a Equipe dinamica T4 (leitura da filha, por cima do core das keywords) sai antes
      // texto desconhecido (sem marcador, md5 diferente) em exportar_salvar_produtos => ida e _down recusam
      await c.query("savepoint g1");
      await c.query(
        `create or replace function public.exportar_salvar_produtos(_itens jsonb) returns jsonb language sql as $f$ select '[]'::jsonb $f$`);
      await expect(aplicarArquivo(c, MIG)).rejects.toThrow(/keywords_produto: exportar_salvar_produtos divergente/);
      await expect(aplicarArquivo(c, DOWN)).rejects.toThrow(/keywords_produto_down: exportar_salvar_produtos divergente/);
      await c.query("rollback to savepoint g1");
      expect(await md5s(c, true)).toEqual(DEPOIS_KW);

      // _down_drop sem a GUC
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/confirme com SET app\.confirmo_apagar_keywords_produto/);
      // com a GUC mas com a LEITURA da M2 ainda aplicada => recusa (LIFO) e a coluna continua
      await c.query("select set_config('app.confirmo_apagar_keywords_produto', 'sim', true)");
      const colunaExiste = async () => (await c.query(
        `select 1 from information_schema.columns where table_schema='public' and table_name='modelos' and column_name='keywords'`)).rowCount;
      await c.query("savepoint g2");
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/kw_down_drop: desfaca antes a leitura \(20261217110000_down\)/);
      await c.query("rollback to savepoint g2");
      expect(await colunaExiste()).toBe(1);
      // leitura desfeita, mas a escrita (M1) ainda com o texto de DEPOIS => recusa
      await aplicarArquivo(c, "supabase/rollback/20261217110000_keywords_produto_leitura_down.sql");
      await c.query("savepoint g3");
      await expect(aplicarArquivo(c, DOWN_DROP)).rejects.toThrow(/ainda nao voltou ao texto de antes/);
      await c.query("rollback to savepoint g3");
      expect(await colunaExiste()).toBe(1);
      // com a GUC e os 2 _down aplicados => dropa a coluna (dentro da txn do teste, revertida)
      await aplicarArquivo(c, DOWN);
      await aplicarArquivo(c, DOWN_DROP);
      const r = await c.query(
        `select 1 from information_schema.columns where table_schema='public' and table_name='modelos' and column_name='keywords'`);
      expect(r.rowCount).toBe(0);
    });
  });
});

// ───────────────────────── Task 2 — LEITURA (retrato da Integracao + Export) ─────────────────────────
// Pre-requisito: as migrations 20261217100000 (T1) e 20261217110000 (T2) aplicadas na copia.
const MIG2 = "supabase/migrations/20261217110000_keywords_produto_leitura.sql";
const DOWN2 = "supabase/rollback/20261217110000_keywords_produto_leitura_down.sql";
const SIG2 = {
  retrato: "public._integracao_retrato_core(uuid,text[],jsonb)",
  core: "public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)",
} as const;
// md5 (8 primeiros) do texto vivo ANTES (R8 20261103190000 / shooting por cor 20261216170000) e DEPOIS da T2
const ANTES2 = { retrato: "2635e183", core: "b91b4316" };
const DEPOIS2 = { retrato: "3c04a239", core: "cb541805" };

describe.skipIf(!ehBancoLocal())("keywords por produto — leitura (Task 2)", () => {
  type RetratoLinha = { tipo: string; valores: Record<string, string | null> };
  type Retrato = { completo: boolean; faltas: { campo: string }[]; retrato: { linhas: RetratoLinha[] } };

  async function md5s2(c: Client): Promise<{ retrato: string; core: string }> {
    const o: Record<string, string> = {};
    for (const [k, sig] of Object.entries(SIG2)) {
      o[k] = (await um<{ m: string }>(c, `select left(md5(pg_get_functiondef('${sig}'::regprocedure)), 8) as m`)).m;
    }
    return o as any;
  }
  async function loja(c: Client, texto: string | null): Promise<void> {
    await c.query("update public.tenant_config set keywords = $1 where tenant_id = $2", [texto, T]);
  }
  async function proprio(c: Client, id: string, v: string | null): Promise<void> {
    await c.query("update public.modelos set keywords = $1 where id = $2", [v, id]);
  }
  async function retrato(c: Client, id: string): Promise<Retrato> {
    return (await um<{ r: Retrato }>(c,
      `select public._integracao_retrato_core($1, $2::text[], (public._custo_unitario_modelos_core(ARRAY[$1::uuid]) -> $1::text)) as r`,
      [id, ["nome", "keywords", "tamanho"]])).r;
  }
  /** keywords do PRODUTO e de TODAS as sublinhas do retrato. */
  async function kwRetrato(c: Client, id: string): Promise<{ produto: string | null; sublinhas: (string | null)[]; r: Retrato }> {
    const r = await retrato(c, id);
    const [p, ...subs] = r.retrato.linhas;
    expect(p.tipo).toBe("produto");
    return { produto: p.valores.keywords, sublinhas: subs.map((s) => s.valores.keywords), r };
  }
  type Exp = { colunas: string[]; niveis: Record<string, Record<string, any>[]> };
  async function exporta(c: Client, campos: string[], niveis: string[]): Promise<Exp> {
    return (await um<{ j: Exp }>(c,
      "select public.exportar_produtos(null, null, $1::text[], $2::text[], 100, 0) as j", [campos, niveis])).j;
  }
  const linhaDe = (e: Exp, id: string) => {
    const l = e.niveis["1"].find((x) => x._modelo_id === id);
    expect(l, "produto nao veio no export (limite 100?)").toBeTruthy();
    return l!;
  };

  it("(h) retrato: card SEM proprio devolve o padrao da loja (produto E sublinhas); mudar o padrao troca AO VIVO", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await loja(c, "moda feminina, roupas");
      const m = await modeloInterno(c, { nome: "ZZ KW retrato herda" });
      const a = await kwRetrato(c, m.id);
      expect(a.produto).toBe("moda feminina, roupas");
      expect(a.sublinhas.length).toBeGreaterThan(0);
      for (const s of a.sublinhas) expect(s).toBe("moda feminina, roupas");
      expect(a.r.faltas.map((f) => f.campo)).not.toContain("keywords");
      // o padrao da loja muda: o card sem proprio passa a mostrar o NOVO (nada foi copiado para o card)
      await loja(c, "verao, linho");
      const b = await kwRetrato(c, m.id);
      expect(b.produto).toBe("verao, linho");
      for (const s of b.sublinhas) expect(s).toBe("verao, linho");
      expect(await um<{ k: string | null }>(c, "select keywords as k from public.modelos where id = $1", [m.id])).toEqual({ k: null });
    });
  });

  it("(i) retrato: card COM proprio devolve o proprio no produto e nas sublinhas; o padrao da loja nao interfere", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await loja(c, "padrao da loja");
      const m = await modeloInterno(c, { nome: "ZZ KW retrato proprio" });
      await proprio(c, m.id, "  vestido, midi  ");
      const a = await kwRetrato(c, m.id);
      expect(a.produto).toBe("vestido, midi"); // aparado
      for (const s of a.sublinhas) expect(s).toBe("vestido, midi");
      await loja(c, "outro padrao");
      expect((await kwRetrato(c, m.id)).produto).toBe("vestido, midi");
      await loja(c, null);
      expect((await kwRetrato(c, m.id)).produto).toBe("vestido, midi"); // loja sem padrao nao apaga o proprio
    });
  });

  it("(j) retrato: proprio '' ou so espacos HERDA (nunca testar IS NULL direto); proprio e loja vazios = null e vira falta", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await loja(c, "da loja");
      const m = await modeloInterno(c, { nome: "ZZ KW retrato vazio" });
      await proprio(c, m.id, "");
      expect((await kwRetrato(c, m.id)).produto).toBe("da loja");
      await proprio(c, m.id, "     "); // btrim so tira ESPACO ASCII (limite conhecido m3: tab/NBSP nas pontas nao herdam)
      expect((await kwRetrato(c, m.id)).produto).toBe("da loja");
      // loja vazia/so espacos + proprio vazio = null (a falta da Integracao)
      await loja(c, "   ");
      const z = await kwRetrato(c, m.id);
      expect(z.produto).toBeNull();
      for (const s of z.sublinhas) expect(s).toBeNull();
      expect(z.r.faltas.map((f) => f.campo)).toContain("keywords");
      await loja(c, null);
      await proprio(c, m.id, null);
      const n = await kwRetrato(c, m.id);
      expect(n.produto).toBeNull();
      expect(n.r.completo).toBe(false);
      // proprio preenchido + loja vazia = o proprio (nao e falta)
      await proprio(c, m.id, "so do card");
      const o = await kwRetrato(c, m.id);
      expect(o.produto).toBe("so do card");
      expect(o.r.faltas.map((f) => f.campo)).not.toContain("keywords");
    });
  });

  it("(k) Export: keywords e o efetivo POR PRODUTO (proprio senao padrao da loja, AO VIVO); linhas de cor herdam o do produto pai", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await loja(c, "padrao A");
      const herda = await modeloInterno(c, { nome: "ZZ KW exp herda" });
      const com = await modeloInterno(c, { nome: "ZZ KW exp proprio" });
      const vazio = await modeloInterno(c, { nome: "ZZ KW exp vazio" });
      await proprio(c, com.id, "proprio X");
      await proprio(c, vazio.id, "");
      let e = await exporta(c, ["nome", "keywords", "cor_base"], ["1", "2"]);
      expect(linhaDe(e, herda.id).keywords).toBe("padrao A");
      expect(linhaDe(e, com.id).keywords).toBe("proprio X");
      expect(linhaDe(e, vazio.id).keywords).toBe("padrao A"); // '' herda
      // nivel 2 (linhas de cor): o valor de keywords e o efetivo do produto pai
      const cores = e.niveis["2"].filter((l) => l._modelo_id === com.id);
      expect(cores.length).toBeGreaterThan(0);
      for (const l of cores) expect(l.keywords).toBe("proprio X");
      const coresH = e.niveis["2"].filter((l) => l._modelo_id === herda.id);
      for (const l of coresH) expect(l.keywords).toBe("padrao A");
      // o padrao da loja muda: quem herda acompanha, quem tem proprio nao
      await loja(c, "padrao B");
      e = await exporta(c, ["nome", "keywords"], ["1"]);
      expect(linhaDe(e, herda.id).keywords).toBe("padrao B");
      expect(linhaDe(e, vazio.id).keywords).toBe("padrao B");
      expect(linhaDe(e, com.id).keywords).toBe("proprio X");
      // loja vazia: herdeiro = null; proprio segue
      await loja(c, null);
      e = await exporta(c, ["nome", "keywords"], ["1"]);
      expect(linhaDe(e, herda.id).keywords).toBeNull();
      expect(linhaDe(e, vazio.id).keywords).toBeNull();
      expect(linhaDe(e, com.id).keywords).toBe("proprio X");
    });
  });

  it("(l) Export: _keywords_proprio sai SEMPRE no nivel 1 (null = herda; valor = o proprio aparado), mesmo sem keywords em campos, e fora de colunas", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await loja(c, "padrao");
      const herda = await modeloInterno(c, { nome: "ZZ KW prop herda" });
      const com = await modeloInterno(c, { nome: "ZZ KW prop valor" });
      const vazio = await modeloInterno(c, { nome: "ZZ KW prop vazio" });
      await proprio(c, com.id, "  a, b ");
      await proprio(c, vazio.id, "   ");
      // sem `keywords` em campos: a reservada sai igual
      const e = await exporta(c, ["nome"], ["1"]);
      expect(linhaDe(e, herda.id)).toHaveProperty("_keywords_proprio", null);
      expect(linhaDe(e, com.id)._keywords_proprio).toBe("a, b");
      expect(linhaDe(e, vazio.id)._keywords_proprio).toBeNull(); // so espacos = herda
      for (const l of e.niveis["1"]) expect(l).toHaveProperty("_keywords_proprio");
      expect(e.colunas).toEqual(["nome"]);
      expect(e.colunas).not.toContain("_keywords_proprio");
      // com keywords em campos: coluna so "keywords"; a reservada continua fora
      const e2 = await exporta(c, ["nome", "keywords"], ["1"]);
      expect(e2.colunas).toEqual(["nome", "keywords"]);
      expect(linhaDe(e2, com.id)._keywords_proprio).toBe("a, b");
      expect(linhaDe(e2, com.id).keywords).toBe("a, b");
      expect(linhaDe(e2, herda.id)._keywords_proprio).toBeNull();
      expect(linhaDe(e2, herda.id).keywords).toBe("padrao");
      // nivel 3 nao leva as reservadas
      const e3 = await exporta(c, ["nome", "cor_base", "tamanho", "ref_sku"], ["1", "2", "3"]);
      for (const l of e3.niveis["3"]) expect(l).not.toHaveProperty("_keywords_proprio");
    });
  });

  it("(m) round-trip: _down devolve os 2 textos de antes (coluna e dado FICAM); reaplicar a ida volta aos md5 novos; idempotente; ACL intacta", async () => {
    await withTx(async (c) => {
      await voltaEquipeLeituraSePreciso(c); // LIFO: a Equipe dinamica T4 (por cima do core das keywords) sai antes
      await comoUsuario(c, USER_TESTE);
      expect(await md5s2(c)).toEqual(DEPOIS2); // estado da copia = ida aplicada
      const acl = async () => (await c.query(
        `select proname, proacl::text from pg_proc where pronamespace = 'public'::regnamespace
          and proname in ('_integracao_retrato_core','_exportar_produtos_core') order by 1`)).rows;
      const aclAntes = await acl();
      const m = await modeloInterno(c, { nome: "ZZ KW rt2" });
      await proprio(c, m.id, "fica");
      await loja(c, "loja rt");

      await aplicarArquivo(c, MIG2); // ida por cima: no-op de texto
      expect(await md5s2(c)).toEqual(DEPOIS2);

      await aplicarArquivo(c, DOWN2);
      expect(await md5s2(c)).toEqual(ANTES2);
      expect(await acl()).toEqual(aclAntes);
      expect((await um<{ k: string }>(c, "select keywords as k from public.modelos where id = $1", [m.id])).k).toBe("fica");
      // com o texto de antes: o retrato volta a devolver SO o padrao da loja
      expect((await kwRetrato(c, m.id)).produto).toBe("loja rt");
      await aplicarArquivo(c, DOWN2); // _down de novo = no-op
      expect(await md5s2(c)).toEqual(ANTES2);

      await aplicarArquivo(c, MIG2);
      expect(await md5s2(c)).toEqual(DEPOIS2);
      expect(await acl()).toEqual(aclAntes);
      expect((await kwRetrato(c, m.id)).produto).toBe("fica");
    });
  });

  it("(n) guardas: funcao com texto desconhecido = P0001 e nada muda; sem a coluna modelos.keywords a ida recusa", async () => {
    await withTx(async (c) => {
      await voltaEquipeLeituraSePreciso(c); // LIFO: a Equipe dinamica T4 (por cima do core das keywords) sai antes
      await c.query("savepoint n1");
      await c.query(
        `create or replace function public._integracao_retrato_core(_modelo_id uuid, _campos text[], _custo jsonb) returns jsonb language sql as $f$ select null::jsonb $f$`);
      await expect(aplicarArquivo(c, MIG2)).rejects.toThrow(/keywords_produto_leitura: _integracao_retrato_core divergente/);
      await expect(aplicarArquivo(c, DOWN2)).rejects.toThrow(/keywords_produto_leitura_down: _integracao_retrato_core divergente/);
      await c.query("rollback to savepoint n1");
      expect(await md5s2(c)).toEqual(DEPOIS2);

      await c.query("savepoint n2");
      await c.query("alter table public.modelos drop column keywords");
      await expect(aplicarArquivo(c, MIG2)).rejects.toThrow(/modelos\.keywords ausente/);
      await c.query("rollback to savepoint n2");
    });
  });
});

// ── Task 6 — ponta a ponta: o fluxo inteiro (escrita + leitura + trava) numa txn revertida ────────────────────────────────
describe.skipIf(!ehBancoLocal())("keywords por produto — ponta a ponta (Task 6)", () => {
  const SALVAR_CARD = "select public.salvar_card_planejamento($1::uuid, $2::jsonb, $3::int, null, null, null, null, null, null, null) as r";
  type RetratoLinha = { tipo: string; valores: Record<string, string | null> };
  type Retrato = { completo: boolean; faltas: { campo: string }[]; retrato: { linhas: RetratoLinha[] } };
  type Exp = { colunas: string[]; niveis: Record<string, Record<string, any>[]> };

  async function loja(c: Client, texto: string | null): Promise<void> {
    await c.query("update public.tenant_config set keywords = $1 where tenant_id = $2", [texto, T]);
  }
  async function kwDb(c: Client, id: string): Promise<string | null> {
    return (await um<{ k: string | null }>(c, "select keywords as k from public.modelos where id = $1", [id])).k;
  }
  async function revDe(c: Client, id: string): Promise<number> {
    return (await um<{ rev: number }>(c, "select rev from public.modelos where id = $1", [id])).rev;
  }
  /** keywords do PRODUTO e de TODAS as sublinhas, no retrato da Integração. */
  async function kwRetrato(c: Client, id: string): Promise<{ produto: string | null; sublinhas: (string | null)[] }> {
    const r = (await um<{ r: Retrato }>(c,
      `select public._integracao_retrato_core($1, $2::text[], (public._custo_unitario_modelos_core(ARRAY[$1::uuid]) -> $1::text)) as r`,
      [id, ["nome", "keywords", "tamanho"]])).r;
    const [p, ...subs] = r.retrato.linhas;
    expect(p.tipo).toBe("produto");
    return { produto: p.valores.keywords, sublinhas: subs.map((s) => s.valores.keywords) };
  }
  /** keywords do produto (nivel 1) e das linhas de COR (nivel 2), no Export. */
  async function kwExport(c: Client, id: string): Promise<{ produto: string | null; cores: (string | null)[]; proprio: string | null }> {
    const e = (await um<{ j: Exp }>(c,
      "select public.exportar_produtos(null, null, $1::text[], $2::text[], 100, 0) as j", [["nome", "keywords", "cor_base"], ["1", "2"]])).j;
    const l = e.niveis["1"].find((x) => x._modelo_id === id);
    expect(l, "produto nao veio no export (limite 100?)").toBeTruthy();
    return { produto: l!.keywords, cores: e.niveis["2"].filter((x) => x._modelo_id === id).map((x) => x.keywords), proprio: l!._keywords_proprio };
  }
  async function tenta(c: Client, sql: string, params: unknown[] = []): Promise<string> {
    await c.query("SAVEPOINT tenta_kw6");
    try {
      await c.query(sql, params);
      await c.query("RELEASE SAVEPOINT tenta_kw6");
      return "ok";
    } catch (e: any) {
      await c.query("ROLLBACK TO SAVEPOINT tenta_kw6");
      return `${e.code} ${e.message}`;
    }
  }

  it("fluxo inteiro: herda -> Salvar do card sem keywords continua herdando -> proprio no card -> '' pela Visao Geral volta a herdar -> trocar o padrao muda so o herdado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await loja(c, "padrao A");
      const m = await modeloInterno(c, { nome: "ZZ KW e2e fluxo" });
      const outro = await modeloInterno(c, { nome: "ZZ KW e2e outro" }); // controle: tem proprio e nao pode mudar com o padrao
      await c.query("update public.modelos set keywords = 'proprio do outro' where id = $1", [outro.id]);

      // 1) card sem proprio: retrato (produto + sublinhas) e Export (produto + cores) entregam o da loja
      expect(await kwDb(c, m.id)).toBeNull();
      let r = await kwRetrato(c, m.id);
      expect(r.produto).toBe("padrao A");
      expect(r.sublinhas.length).toBeGreaterThan(0);
      for (const s of r.sublinhas) expect(s).toBe("padrao A");
      let x = await kwExport(c, m.id);
      expect(x.produto).toBe("padrao A");
      expect(x.cores.length).toBeGreaterThan(0);
      for (const k of x.cores) expect(k).toBe("padrao A");
      expect(x.proprio).toBeNull();

      // 2) Salvar do card SEM a chave keywords (como o Sheet com o campo herdado manda null? aqui: outro campo) continua herdando
      await c.query(SALVAR_CARD, [m.id, JSON.stringify({ ncm: "61091000" }), null]);
      expect(await kwDb(c, m.id)).toBeNull();
      expect((await kwRetrato(c, m.id)).produto).toBe("padrao A");
      expect((await kwExport(c, m.id)).produto).toBe("padrao A");
      // ... e mandar keywords:null (o que o Sheet manda com o campo herdado) tambem
      await c.query(SALVAR_CARD, [m.id, JSON.stringify({ keywords: null }), null]);
      expect(await kwDb(c, m.id)).toBeNull();

      // 3) Salvar do card COM keywords proprias: retrato e Export entregam 'kw card' no produto E nas sublinhas/cores
      await c.query(SALVAR_CARD, [m.id, JSON.stringify({ keywords: "kw card" }), null]);
      expect(await kwDb(c, m.id)).toBe("kw card");
      r = await kwRetrato(c, m.id);
      expect(r.produto).toBe("kw card");
      for (const s of r.sublinhas) expect(s).toBe("kw card");
      x = await kwExport(c, m.id);
      expect(x.produto).toBe("kw card");
      for (const k of x.cores) expect(k).toBe("kw card");
      expect(x.proprio).toBe("kw card");

      // 4) o padrao da loja muda: quem tem proprio NAO acompanha
      await loja(c, "padrao B");
      expect((await kwRetrato(c, m.id)).produto).toBe("kw card");
      expect((await kwExport(c, m.id)).produto).toBe("kw card");

      // 5) Visao Geral: '' limpa o proprio e o produto volta a herdar (agora o padrao B)
      const it = await um<{ j: { modelo_id: string; status: string }[] }>(c, "select public.exportar_salvar_produtos($1::jsonb) as j",
        [JSON.stringify([{ modelo_id: m.id, rev: await revDe(c, m.id), campos: { keywords: "" } }])]);
      expect(it.j[0].status).toBe("salvo");
      expect(await kwDb(c, m.id)).toBeNull();
      r = await kwRetrato(c, m.id);
      expect(r.produto).toBe("padrao B");
      for (const s of r.sublinhas) expect(s).toBe("padrao B");
      x = await kwExport(c, m.id);
      expect(x.produto).toBe("padrao B");
      for (const k of x.cores) expect(k).toBe("padrao B");
      expect(x.proprio).toBeNull();

      // 6) trocar o padrao muda SO o herdado: o controle com proprio segue igual
      await loja(c, "padrao C");
      expect((await kwRetrato(c, m.id)).produto).toBe("padrao C");
      expect((await kwExport(c, m.id)).produto).toBe("padrao C");
      expect((await kwRetrato(c, outro.id)).produto).toBe("proprio do outro");
      expect((await kwExport(c, outro.id)).produto).toBe("proprio do outro");
      expect(await kwDb(c, outro.id)).toBe("proprio do outro"); // nada foi copiado para o card
    });
  });

  it("trava: integravel com Keywords marcado -> salvar_card_planejamento com keywords = 42501 integracao_travado: keywords (nada grava); sem a marca passa", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      await loja(c, "padrao");
      const m = await modeloInterno(c, { nome: "ZZ KW e2e trava" });
      await c.query("update public.modelos set keywords = 'a' where id = $1", [m.id]);
      await c.query("delete from public.integracao_produtos where modelo_id = $1", [m.id]);
      await c.query(
        "insert into public.integracao_produtos (tenant_id, modelo_id, estado, campos) values ($1, $2, 'integravel', $3::text[])",
        [T, m.id, ["nome", "keywords"]]);
      expect(await tenta(c, SALVAR_CARD, [m.id, JSON.stringify({ keywords: "novo" }), null])).toMatch(/^42501 integracao_travado: keywords/);
      expect(await tenta(c, SALVAR_CARD, [m.id, JSON.stringify({ keywords: null }), null])).toMatch(/^42501 integracao_travado: keywords/);
      expect(await kwDb(c, m.id)).toBe("a");
      // trocar a loja nao destrava nem muda o proprio travado
      await loja(c, "outro padrao");
      expect((await kwRetrato(c, m.id)).produto).toBe("a");
      // sem 'keywords' em campos a trava some: o mesmo Salvar passa
      await c.query("update public.integracao_produtos set campos = $2::text[] where modelo_id = $1", [m.id, ["nome"]]);
      expect(await tenta(c, SALVAR_CARD, [m.id, JSON.stringify({ keywords: "novo" }), null])).toBe("ok");
      expect(await kwDb(c, m.id)).toBe("novo");
    });
  });
});
