/**
 * NCM so com 8 numeros (T1, banco): gatilho trg_ncm_digitos (20261229100000) + limpeza unica com backup (110000) + exemplo da API (120000)
 * + Replicar do Plan. Tecido copia o NCM so se valido (130000).
 * Plano docs/superpowers/plans/2026-12-11-ncm-digitos-cq-expedicao.md (Task 1). Txn revertida, SO na copia local (as migrations sao
 * aplicadas DENTRO da txn pelo harness `aplicarArquivo`: sem BEGIN/COMMIT, nunca \i).
 *
 * ORDEM DAS FIXTURES: o legado (NCM com ponto/curto) e semeado ANTES de aplicar a 100000 - depois dela qualquer INSERT/UPDATE de NCM ja
 * sai normalizado/recusado. Quando e preciso gravar valor "sujo" com o gatilho vivo, usa-se a porta de sistema `app.ncm_sistema='on'`.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { withTx, um, ehBancoLocal, comoUsuario, TENANT_TESTE as T } from "./db";
import { aplicarArquivo, aplicarSql } from "./mig-txn";
import { aplicaNcm, ncmExemploVivo, ncmReplicarVivo, voltaNcmExemploSePreciso, voltaNcmReplicarSePreciso, NCM_EXEMPLO_DEPOIS_OU_SUCESSOR } from "./ncm-helpers";
import { voltaPaiCorSePreciso } from "./paicor-helpers";
import { voltaE1SePreciso } from "./e1-helpers";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MIG1 = "supabase/migrations/20261229100000_ncm_oito_digitos.sql";
const DOWN1 = "supabase/rollback/20261229100000_ncm_oito_digitos_down.sql";
const DROP1 = "supabase/rollback/20261229100000_ncm_oito_digitos_down_drop.sql";
const MIG2 = "supabase/migrations/20261229110000_ncm_oito_digitos_limpeza.sql";
const DOWN2 = "supabase/rollback/20261229110000_ncm_oito_digitos_limpeza_down.sql";
const MIG3 = "supabase/migrations/20261229120000_ncm_exemplo_api.sql";
const DOWN3 = "supabase/rollback/20261229120000_ncm_exemplo_api_down.sql";
const MIG4 = "supabase/migrations/20261229130000_ncm_replicar_so_valido.sql";
const DOWN4 = "supabase/rollback/20261229130000_ncm_replicar_so_valido_down.sql";

const FN = "public.fn_ncm_oito_digitos()";
const EXEMPLO = "public._integracao_exemplo(text[],integer)";
// md5(pg_get_functiondef) de _integracao_exemplo: ANTES = o publicado pela 20261220100000 (tecav); DEPOIS = com 'ncm','61091000'
const EXEMPLO_ANTES = "cc50096bc74e356b18d901315ffbf288";
const EXEMPLO_DEPOIS = "31cfcae703023ea37125fec08a712280";
// pino antigo aceita o SUCESSOR (Integracao pai por cor, 20261231310000, parte do EXEMPLO_DEPOIS): `NCM_EXEMPLO_DEPOIS_OU_SUCESSOR` = [EXEMPLO_DEPOIS, <novo>]
const ACL_EXEMPLO = "{postgres=X/postgres,service_role=X/postgres}";
// _replicar_cards_plan_tecido_core: ANTES = o publicado pela 20261018100000 (preco/titulo por versao); DEPOIS = NCM copiado so se fechar 8 numeros
const REPLICAR = "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)";
const REPLICAR_ANTES = "2f2669cf7136c15038950ac1c1161637";
const REPLICAR_DEPOIS = "243e4d913b2908d95159b509c88b6f84";
const REPLICAR_NCM_ANTES = "NULL, o.ncm, NULL, o.tamanho_tipo";
const REPLICAR_NCM_DEPOIS = "NULL, CASE WHEN regexp_replace(o.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$' THEN regexp_replace(o.ncm, '[^0-9]', '', 'g') END, NULL, o.tamanho_tipo";
const TABELAS = ["modelos", "artigos", "aviamentos"] as const;
type Tab = (typeof TABELAS)[number];

// com NCM_TXN=1 (gancho de db.ts) as 3 migrations ja estao aplicadas na txn: ESTE arquivo testa as proprias migrations, entao nao roda nesse modo
const D = describe.skipIf(!ehBancoLocal() || process.env.NCM_TXN === "1");

/** 1a linha de erro "CODE mensagem" ou "PASSOU" (savepoint: a txn do teste segue usavel). */
async function falha(c: Client, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("SAVEPOINT nf");
  try {
    await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT nf");
    return "PASSOU";
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT nf");
    return `${e.code} ${e.message}`;
  }
}

let seq = 0;
async function semeia(c: Client, tab: Tab, nomeBase: string, ncm: string | null): Promise<string> {
  const nome = `${nomeBase} #${++seq}`; // nome unico (aviamento/artigo tem nome unico por loja)
  if (tab === "modelos") {
    return (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem, ncm) VALUES ($1, $2, 'interno', $3) RETURNING id`, [T, nome, ncm])).id;
  }
  if (tab === "artigos") {
    return (await um<{ id: string }>(c, `INSERT INTO public.artigos (tenant_id, nome, ncm) VALUES ($1, $2, $3) RETURNING id`, [T, nome, ncm])).id;
  }
  return (await um<{ id: string }>(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome, ncm) VALUES ($1, $2, $3) RETURNING id`, [T, nome, ncm])).id;
}
const ncmDe = async (c: Client, tab: Tab, id: string): Promise<string | null> =>
  (await um<{ ncm: string | null }>(c, `SELECT ncm FROM public.${tab} WHERE id = $1`, [id])).ncm;
const nomeCol = (tab: Tab): string => (tab === "aviamentos" ? "codigo_nome" : "nome");
const revDe = async (c: Client, id: string): Promise<number> => (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id = $1`, [id])).rev;

async function travar(c: Client, modeloId: string, estado: "integravel" | "integrado" | "nao_integravel", campos: string[]): Promise<void> {
  await c.query(`INSERT INTO public.integracao_produtos (tenant_id, modelo_id, estado, campos) VALUES ($1, $2, $3, $4::text[])`, [T, modeloId, estado, campos]);
}

/** Restaura o lock_timeout do teste (as migrations fazem SET LOCAL lock_timeout 1500ms, que vale ate o fim da txn). */
const relaxa = (c: Client) => c.query("SET LOCAL lock_timeout = '3s'");

type Trava = { rel: string; modo: string };
async function travasDoMeuPid(c: Client): Promise<Map<string, { oid: string; rel: string; mode: string }>> {
  const r = await c.query(
    `SELECT l.relation::oid::text AS oid, l.relation::regclass::text AS rel, l.mode FROM pg_locks l WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'`,
  );
  return new Map(r.rows.map((x: any) => [`${x.oid}|${x.mode}`, x]));
}
/**
 * Travas NOVAS (por DIFERENCA, receita R6) de `fn`, so as que bloqueiam escrita ou mais. Objetos CRIADOS pela propria chamada (tabela nova e o
 * toast dela: ninguem os ve ate o COMMIT) nao contam - so travas em relacoes que JA existiam antes.
 */
async function travasPesadasNovas(c: Client, fn: () => Promise<void>): Promise<Trava[]> {
  const antes = await travasDoMeuPid(c);
  const oidsAntes = new Set((await c.query(`SELECT oid::text AS oid FROM pg_class`)).rows.map((x: any) => x.oid as string));
  await fn();
  const depois = await travasDoMeuPid(c);
  const pesadas = new Set(["ShareLock", "ShareRowExclusiveLock", "ExclusiveLock", "AccessExclusiveLock"]);
  return [...depois.entries()]
    .filter(([k, v]) => !antes.has(k) && oidsAntes.has(v.oid))
    .map(([, v]) => ({ rel: v.rel, modo: v.mode }))
    .filter((t) => pesadas.has(t.modo))
    .sort((a, b) => (a.rel + a.modo).localeCompare(b.rel + b.modo));
}
const schemaDe = (rel: string): string => (rel.includes(".") ? rel.split(".")[0] : "public");

D("NCM so 8 numeros (T1): gatilho trg_ncm_digitos", () => {
  it("(a) '6104.43.00' vira '61044300' em INSERT e UPDATE nas 3 tabelas (e formatos sujos: espacos, virgula, traco, prefixo)", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      for (const tab of TABELAS) {
        const ins = await semeia(c, tab, `ZZ ncm ins ${tab}`, "6104.43.00");
        expect(await ncmDe(c, tab, ins), `${tab} INSERT`).toBe("61044300");
        const upd = await semeia(c, tab, `ZZ ncm upd ${tab}`, null);
        await c.query(`UPDATE public.${tab} SET ncm = '6104.43.00' WHERE id = $1`, [upd]);
        expect(await ncmDe(c, tab, upd), `${tab} UPDATE`).toBe("61044300");
        for (const [sujo, limpo] of [[" 6104 4300 ", "61044300"], ["NCM: 6109,10-00 ", "61091000"], ["61091000", "61091000"]]) {
          await c.query(`UPDATE public.${tab} SET ncm = $2 WHERE id = $1`, [upd, sujo]);
          expect(await ncmDe(c, tab, upd), `${tab} "${sujo}"`).toBe(limpo);
        }
      }
    });
  });

  it("(b) 7 numeros, 9 numeros e 'abc' -> P0001 'ncm_invalido:' e o NCM anterior fica intacto; INSERT tambem e recusado", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      for (const tab of TABELAS) {
        const id = await semeia(c, tab, `ZZ ncm rec ${tab}`, "61044300");
        for (const ruim of ["6104430", "123456789", "abc", "6104.43"]) {
          const r = await falha(c, `UPDATE public.${tab} SET ncm = $2 WHERE id = $1`, [id, ruim]);
          expect(r, `${tab} UPDATE ${ruim}`).toMatch(/^P0001 ncm_invalido: /);
          expect(await ncmDe(c, tab, id)).toBe("61044300");
        }
        const col = nomeCol(tab);
        const ins = await falha(c, `INSERT INTO public.${tab} (tenant_id, ${col}, ncm) VALUES ($1, 'ZZ ncm ins ruim', 'abc')`, [T]);
        expect(ins, `${tab} INSERT abc`).toMatch(/^P0001 ncm_invalido: /);
      }
    });
  });

  it("(b2) a mensagem do erro e SO ASCII (PostgREST: P0001 vira 400, mas padrao da casa) e o UPDATE vira tudo-ou-nada (nome nao grava junto)", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      const id = await semeia(c, "modelos", "ZZ ncm tudo", "61044300");
      const nomeAntes = (await um<{ nome: string }>(c, `SELECT nome FROM public.modelos WHERE id = $1`, [id])).nome;
      const r = await falha(c, `UPDATE public.modelos SET nome = 'ZZ ncm tudo OUTRO', ncm = '1234567' WHERE id = $1`, [id]);
      expect(r).toBe("P0001 ncm_invalido: precisa ter 8 numeros");
      // eslint-disable-next-line no-control-regex
      expect(/^[\x00-\x7f]*$/.test(r)).toBe(true);
      expect((await um<{ nome: string }>(c, `SELECT nome FROM public.modelos WHERE id = $1`, [id])).nome).toBe(nomeAntes);
    });
  });

  it("(c) vazio e so espaco viram NULL (INSERT e UPDATE); NULL continua NULL; zero NUNCA vira vazio", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      for (const tab of TABELAS) {
        for (const v of ["", "  ", "\t", " "]) {
          const i = await semeia(c, tab, `ZZ ncm vazio ins ${tab}`, v);
          expect(await ncmDe(c, tab, i), `${tab} INSERT ${JSON.stringify(v)}`).toBeNull();
          const u = await semeia(c, tab, `ZZ ncm vazio upd ${tab}`, "61044300");
          await c.query(`UPDATE public.${tab} SET ncm = $2 WHERE id = $1`, [u, v]);
          expect(await ncmDe(c, tab, u), `${tab} UPDATE ${JSON.stringify(v)}`).toBeNull();
        }
        const n = await semeia(c, tab, `ZZ ncm null ${tab}`, null);
        expect(await ncmDe(c, tab, n)).toBeNull();
        await c.query(`UPDATE public.${tab} SET ncm = NULL WHERE id = $1`, [n]);
        expect(await ncmDe(c, tab, n)).toBeNull();
        const z = await semeia(c, tab, `ZZ ncm zeros ${tab}`, "00.00.00.00");
        expect(await ncmDe(c, tab, z)).toBe("00000000"); // "00" de item que nao e mercadoria: 8 zeros continuam validos
      }
    });
  });

  it("(d) valor ANTIGO invalido ('111111'): UPDATE de outra coluna passa e o NCM fica; ncm no SET igual ao antigo passa; mudar exige 8; limpar (NULL) passa", async () => {
    await withTx(async (c) => {
      const ids: Record<string, string> = {};
      for (const tab of TABELAS) ids[tab] = await semeia(c, tab, `ZZ ncm antigo ${tab}`, "111111"); // legado: ANTES do gatilho
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      for (const tab of TABELAS) {
        const id = ids[tab];
        const col = nomeCol(tab);
        expect(await falha(c, `UPDATE public.${tab} SET ${col} = ${col} || ' x' WHERE id = $1`, [id]), `${tab} outra coluna`).toBe("PASSOU");
        expect(await ncmDe(c, tab, id)).toBe("111111");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = ncm WHERE id = $1`, [id]), `${tab} ncm = ncm`).toBe("PASSOU");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '111111', ${col} = ${col} || 'y' WHERE id = $1`, [id]), `${tab} mesmo valor no SET`).toBe("PASSOU");
        expect(await ncmDe(c, tab, id)).toBe("111111");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '1111112' WHERE id = $1`, [id]), `${tab} mudar p/ 7`).toMatch(/^P0001 ncm_invalido: /);
        expect(await ncmDe(c, tab, id)).toBe("111111");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '11111111' WHERE id = $1`, [id]), `${tab} mudar p/ 8`).toBe("PASSOU");
        expect(await ncmDe(c, tab, id)).toBe("11111111");
      }
      // limpar um antigo invalido e permitido
      const lim = await semeia(c, "modelos", "ZZ ncm limpa", null);
      await c.query(`SELECT set_config('app.ncm_sistema', 'on', true)`);
      await c.query(`UPDATE public.modelos SET ncm = '5806200' WHERE id = $1`, [lim]);
      await c.query(`SELECT set_config('app.ncm_sistema', '', true)`);
      expect(await falha(c, `UPDATE public.modelos SET ncm = NULL WHERE id = $1`, [lim])).toBe("PASSOU");
      expect(await ncmDe(c, "modelos", lim)).toBeNull();
    });
  });

  it("(d2) INSERT com NCM invalido e SEMPRE recusado (nao ha 'antigo'): Duplicar de card com NCM curto falha com ncm_invalido (front, Task 2); o Replicar do banco e tratado pela 130000 (bloco abaixo)", async () => {
    await withTx(async (c) => {
      const origem = await semeia(c, "modelos", "ZZ ncm origem curto", "111111");
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      const r = await falha(c, `INSERT INTO public.modelos (tenant_id, nome, origem, ncm) SELECT tenant_id, nome || ' copia', origem, ncm FROM public.modelos WHERE id = $1`, [origem]);
      expect(r).toMatch(/^P0001 ncm_invalido: /);
    });
  });

  it("(e) Integravel/Integrado com 'ncm' nos campos e NCM antigo com ponto: editar outro campo passa (inclusive com ncm repetido no SET e o MESMO numero em outra grafia); mudar o NUMERO -> integracao_travado: ncm", async () => {
    await withTx(async (c) => {
      const m = await semeia(c, "modelos", "ZZ ncm travado", "6104.4300"); // legado
      await travar(c, m, "integravel", ["nome", "ncm"]);
      const m2 = await semeia(c, "modelos", "ZZ ncm travado integrado", "6104.43.00");
      await travar(c, m2, "integrado", ["ncm"]);
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      for (const id of [m, m2]) {
        const antigo = await ncmDe(c, "modelos", id);
        expect(await falha(c, `UPDATE public.modelos SET titulo_pagina = 'ZZ titulo' WHERE id = $1`, [id])).toBe("PASSOU");
        expect(await falha(c, `UPDATE public.modelos SET titulo_pagina = 'ZZ titulo 2', ncm = ncm WHERE id = $1`, [id])).toBe("PASSOU");
        expect(await falha(c, `UPDATE public.modelos SET titulo_pagina = 'ZZ titulo 3', ncm = $2 WHERE id = $1`, [id, antigo])).toBe("PASSOU");
        expect(await ncmDe(c, "modelos", id), "o gatilho nao reescreve o que nao mudou").toBe(antigo);
        expect(await falha(c, `UPDATE public.modelos SET ncm = '99999999' WHERE id = $1`, [id])).toBe("42501 integracao_travado: ncm");
        expect(await falha(c, `UPDATE public.modelos SET ncm = '61044301' WHERE id = $1`, [id]), "outro numero: trava").toBe("42501 integracao_travado: ncm");
        // I1: MESMO numero em outra grafia = o NCM nao mudou (o retrato ja entregue ao ERP tem aquele valor): passa, o gatilho GUARDA o antigo
        for (const grafia of ["61044300", "6104.43.00", " 6104 4300 ", "NCM 6104-43-00"]) {
          expect(await falha(c, `UPDATE public.modelos SET ncm = $2 WHERE id = $1`, [id, grafia]), `mesmo numero ${JSON.stringify(grafia)}`).toBe("PASSOU");
          expect(await ncmDe(c, "modelos", id), `fica o antigo apos ${JSON.stringify(grafia)}`).toBe(antigo);
        }
        expect(await ncmDe(c, "modelos", id)).toBe(antigo);
      }
    });
  });

  it("(e2) 'mesmo numero em outra grafia' fora da Integracao: legado pontuado/curto fica como esta; numero diferente vira o novo; sem numero NUNCA e 'igual' (abc -> xyz recusa)", async () => {
    await withTx(async (c) => {
      const ids: Record<string, { p: string; curto: string; abc: string; limpo: string }> = {};
      for (const tab of TABELAS) {
        ids[tab] = {
          p: await semeia(c, tab, `ZZ ncm e2 pont ${tab}`, "6104.4300"),
          curto: await semeia(c, tab, `ZZ ncm e2 curto ${tab}`, "111111"),
          abc: await semeia(c, tab, `ZZ ncm e2 abc ${tab}`, "abc"),
          limpo: await semeia(c, tab, `ZZ ncm e2 limpo ${tab}`, "61044300"),
        };
      }
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      for (const tab of TABELAS) {
        const { p, curto, abc, limpo } = ids[tab];
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '61044300' WHERE id = $1`, [p]), `${tab} pontuado, mesmo numero`).toBe("PASSOU");
        expect(await ncmDe(c, tab, p), `${tab} fica pontuado`).toBe("6104.4300");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '61044301' WHERE id = $1`, [p]), `${tab} outro numero`).toBe("PASSOU");
        expect(await ncmDe(c, tab, p)).toBe("61044301");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '11.11.11' WHERE id = $1`, [curto]), `${tab} curto, mesmo numero`).toBe("PASSOU");
        expect(await ncmDe(c, tab, curto)).toBe("111111");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '1111112' WHERE id = $1`, [curto]), `${tab} curto -> 7`).toMatch(/^P0001 ncm_invalido: /);
        expect(await falha(c, `UPDATE public.${tab} SET ncm = 'xyz' WHERE id = $1`, [abc]), `${tab} abc -> xyz (sem numero nunca e "igual")`).toMatch(/^P0001 ncm_invalido: /);
        expect(await falha(c, `UPDATE public.${tab} SET ncm = 'abc ' WHERE id = $1`, [abc]), `${tab} abc -> 'abc '`).toMatch(/^P0001 ncm_invalido: /);
        expect(await ncmDe(c, tab, abc)).toBe("abc");
        expect(await falha(c, `UPDATE public.${tab} SET ncm = '6104.43.00' WHERE id = $1`, [limpo]), `${tab} limpo, outra grafia`).toBe("PASSOU");
        expect(await ncmDe(c, tab, limpo), `${tab} limpo continua 8 numeros`).toBe("61044300");
      }
    });
  });

  it("(b3) o erro identifica o registro (DETAIL '<tabela> <id>', ASCII): UPDATE e INSERT, nas 3 tabelas", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      for (const tab of TABELAS) {
        const id = await semeia(c, tab, `ZZ ncm detail ${tab}`, "61044300");
        await c.query("SAVEPOINT d1");
        try {
          await c.query(`UPDATE public.${tab} SET ncm = '1234567' WHERE id = $1`, [id]);
          throw new Error("devia recusar");
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT d1");
          expect(e.code).toBe("P0001");
          expect(e.message).toBe("ncm_invalido: precisa ter 8 numeros");
          expect(e.detail, `${tab} UPDATE`).toBe(`${tab} ${id}`);
          // eslint-disable-next-line no-control-regex
          expect(/^[\x00-\x7f]*$/.test(e.detail)).toBe(true);
        }
        await c.query("SAVEPOINT d2");
        try {
          const col = nomeCol(tab);
          await c.query(`INSERT INTO public.${tab} (tenant_id, ${col}, ncm) VALUES ($1, 'ZZ ncm detail ins', 'abc')`, [T]);
          throw new Error("devia recusar");
        } catch (e: any) {
          await c.query("ROLLBACK TO SAVEPOINT d2");
          expect(e.code).toBe("P0001");
          expect(e.detail, `${tab} INSERT`).toMatch(new RegExp(`^${tab} [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`));
        }
      }
    });
  });

  it("(f) ACL: fn_ncm_oito_digitos e INVOKER, search_path=public e sem EXECUTE para PUBLIC/anon/authenticated (REVOKE dos 3)", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      for (const papel of ["authenticated", "anon"]) {
        expect((await um<{ ok: boolean }>(c, `SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`, [papel, FN])).ok, papel).toBe(false);
      }
      const f = await um<{ acl: string | null; secdef: boolean; cfg: string[] | null; ret: string }>(
        c, `SELECT proacl::text AS acl, prosecdef AS secdef, proconfig AS cfg, prorettype::regtype::text AS ret FROM pg_proc WHERE oid = $1::regprocedure`, [FN]);
      expect(f.secdef).toBe(false);
      expect(f.ret).toBe("trigger");
      expect(f.cfg).toEqual(["search_path=public"]);
      expect(f.acl ?? "").not.toMatch(/(^|[{,])=/); // sem entrada de PUBLIC
      expect(f.acl ?? "").not.toMatch(/anon=|authenticated=/);
      // o gatilho continua disparando para o papel authenticated (EXECUTE so e conferido no CREATE TRIGGER)
      await comoUsuario(c);
      await relaxa(c);
      await c.query("SET LOCAL ROLE authenticated");
      try {
        const a = (await um<{ ncm: string }>(c, `INSERT INTO public.artigos (tenant_id, nome, ncm) VALUES ($1, 'ZZ ncm authenticated', '6104.43.00') RETURNING ncm`, [T])).ncm;
        expect(a).toBe("61044300");
        expect(await falha(c, `INSERT INTO public.aviamentos (tenant_id, codigo_nome, ncm) VALUES ($1, 'ZZ ncm authenticated', 'abc')`, [T])).toMatch(/^P0001 ncm_invalido: /);
      } finally {
        await c.query("RESET ROLE");
      }
    });
  });

  it("(g) 3 gatilhos BEFORE INSERT OR UPDATE OF ncm (tgtype 23, so a coluna ncm); em modelos disparam ANTES de trg_zz_integracao_trava", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      for (const tab of TABELAS) {
        const t = await um<{ n: number; def: string; ok: boolean }>(c,
          `SELECT count(*)::int AS n, max(pg_get_triggerdef(t.oid)) AS def,
                  bool_and(t.tgtype = 23 AND t.tgenabled = 'O' AND t.tgattr::text = (SELECT a.attnum::text FROM pg_attribute a WHERE a.attrelid = t.tgrelid AND a.attname = 'ncm')
                           AND t.tgfoid = $2::regprocedure) AS ok
             FROM pg_trigger t WHERE t.tgrelid = $1::regclass AND t.tgname = 'trg_ncm_digitos' AND NOT t.tgisinternal`,
          [`public.${tab}`, FN]);
        expect(t.n, tab).toBe(1);
        expect(t.ok, `${tab}: ${t.def}`).toBe(true);
      }
      const ordem = (await c.query(
        `SELECT t.tgname FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND NOT t.tgisinternal AND (t.tgtype & 2) = 2 AND (t.tgtype & 16) = 16
          ORDER BY t.tgname`)).rows.map((r: any) => r.tgname as string);
      expect(ordem.indexOf("trg_ncm_digitos")).toBeGreaterThan(-1);
      expect(ordem.indexOf("trg_ncm_digitos")).toBeLessThan(ordem.indexOf("trg_zz_integracao_trava"));
    });
  });

  it("(h) COMMENT ON COLUMN das 3 colunas; idempotente (2a aplicacao nao muda nada); reaplicar depois do _down devolve a funcao real", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      for (const tab of TABELAS) {
        const cm = (await um<{ d: string }>(c, `SELECT col_description($1::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = $1::regclass AND attname = 'ncm')) AS d`, [`public.${tab}`])).d;
        expect(cm, tab).toBe("NCM: so 8 numeros (gatilho trg_ncm_digitos)");
      }
      const m1 = (await um<{ m: string }>(c, `SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = $1::regprocedure`, [FN])).m;
      await aplicarArquivo(c, MIG1);
      expect((await um<{ m: string }>(c, `SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = $1::regprocedure`, [FN])).m).toBe(m1);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'trg_ncm_digitos' AND NOT tgisinternal`)).n).toBe(3);
      await aplicarArquivo(c, DOWN1);
      expect((await um<{ m: string }>(c, `SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = $1::regprocedure`, [FN])).m).not.toBe(m1);
      await aplicarArquivo(c, MIG1);
      expect((await um<{ m: string }>(c, `SELECT md5(prosrc) AS m FROM pg_proc WHERE oid = $1::regprocedure`, [FN])).m).toBe(m1);
    });
  });

  it("(i) _down NEUTRO: a funcao vira passa-direto (nada valida, nada normaliza), gatilhos e comentarios ficam; 2a aplicacao e no-op; recusa funcao desconhecida", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await aplicarArquivo(c, DOWN1);
      await relaxa(c);
      const src = (await um<{ s: string }>(c, `SELECT prosrc AS s FROM pg_proc WHERE oid = $1::regprocedure`, [FN])).s;
      expect(src).toMatch(/RETURN NEW/);
      expect(src).not.toMatch(/ncm_invalido/);
      const id = await semeia(c, "modelos", "ZZ ncm neutro", "6104.43.00");
      expect(await ncmDe(c, "modelos", id), "neutro: nao normaliza").toBe("6104.43.00");
      expect(await falha(c, `UPDATE public.modelos SET ncm = 'abc' WHERE id = $1`, [id])).toBe("PASSOU");
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'trg_ncm_digitos' AND NOT tgisinternal`)).n).toBe(3);
      await aplicarArquivo(c, DOWN1); // idempotente
      // funcao que nao e nem a da ida nem a neutra: o _down RECUSA (outra frente mexeu)
      await c.query(`CREATE OR REPLACE FUNCTION public.fn_ncm_oito_digitos() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $f$ BEGIN RETURN NEW; END -- outro $f$`);
      await expect(aplicarArquivo(c, DOWN1)).rejects.toThrow(/ncm_oito_digitos_down/);
    });
  });

  it("(j) _down_drop: RECUSA enquanto a funcao nao esta neutra; depois do _down dropa os 3 gatilhos + a funcao e devolve os comentarios de antes; reaplicar a ida volta tudo", async () => {
    await withTx(async (c) => {
      const comentarioAntes = (await um<{ d: string | null }>(c,
        `SELECT col_description('public.modelos'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.modelos'::regclass AND attname = 'ncm')) AS d`)).d;
      await aplicarArquivo(c, MIG1);
      const drop = (): Promise<void> => aplicarSql(c, `BEGIN;\n${readFileSync(ROOT + DROP1, "utf8")}\nCOMMIT;`, DROP1);
      await expect(drop()).rejects.toThrow(/ncm_oito_digitos_down_drop/);
      await aplicarArquivo(c, DOWN1);
      await relaxa(c);
      await drop();
      await relaxa(c);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'trg_ncm_digitos' AND NOT tgisinternal`)).n).toBe(0);
      expect((await um<{ f: string | null }>(c, `SELECT to_regprocedure('${FN}')::text AS f`)).f).toBeNull();
      expect((await um<{ d: string | null }>(c,
        `SELECT col_description('public.modelos'::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.modelos'::regclass AND attname = 'ncm')) AS d`)).d).toBe(comentarioAntes);
      for (const tab of ["artigos", "aviamentos"]) {
        expect((await um<{ d: string | null }>(c,
          `SELECT col_description($1::regclass, (SELECT attnum FROM pg_attribute WHERE attrelid = $1::regclass AND attname = 'ncm')) AS d`, [`public.${tab}`])).d, tab).toBeNull();
      }
      await drop(); // idempotente
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM pg_trigger WHERE tgname = 'trg_ncm_digitos' AND NOT tgisinternal`)).n).toBe(3);
    });
  });

  it("(k) porta de sistema app.ncm_sistema='on' (so os _down): liga por transacao, nao vaza e o valor de antes e restaurado", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      const id = await semeia(c, "modelos", "ZZ ncm porta", "61044300");
      expect((await um<{ v: string | null }>(c, `SELECT current_setting('app.ncm_sistema', true) AS v`)).v ?? "").not.toBe("on");
      await c.query(`SELECT set_config('app.ncm_sistema', 'on', true)`);
      await c.query(`UPDATE public.modelos SET ncm = '6104.43.00' WHERE id = $1`, [id]);
      expect(await ncmDe(c, "modelos", id), "com a porta ligada o gatilho deixa passar").toBe("6104.43.00");
      await c.query(`SELECT set_config('app.ncm_sistema', '', true)`);
      expect(await falha(c, `UPDATE public.modelos SET ncm = 'abc' WHERE id = $1`, [id])).toMatch(/^P0001 ncm_invalido: /);
    });
  });

  it("(l) TRAVAS (pg_locks por DIFERENCA): a ida pega so ShareRowExclusive nas 3 tabelas - nada AccessExclusive, nada em auth/storage/realtime; sem DROP TRIGGER na ida", async () => {
    await withTx(async (c) => {
      const novas = await travasPesadasNovas(c, () => aplicarArquivo(c, MIG1));
      const ruins = novas.filter((t) => t.modo === "AccessExclusiveLock" || ["auth", "storage", "realtime"].includes(schemaDe(t.rel)));
      expect(ruins, JSON.stringify(novas)).toEqual([]);
      expect(novas.map((t) => `${t.rel}|${t.modo}`)).toEqual(["artigos|ShareRowExclusiveLock", "aviamentos|ShareRowExclusiveLock", "modelos|ShareRowExclusiveLock"]);
    });
  });

  it("(m) a ida RECUSA gatilho homonimo divergente (nao faz DROP): manda rodar o _down_drop", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await c.query(`ALTER TABLE public.artigos DISABLE TRIGGER trg_ncm_digitos`);
      await relaxa(c);
      await expect(aplicarArquivo(c, MIG1)).rejects.toThrow(/divergente/);
    });
  });
});

D("NCM so 8 numeros (T1): limpeza unica 110000", () => {
  /** Semeia o legado e devolve os ids. TUDO antes da 100000. */
  async function legado(c: Client) {
    const mA = await semeia(c, "modelos", "ZZ limp A", "6104.4300");
    const art = await semeia(c, "artigos", "ZZ limp artigo", "5212.15.00");
    const avi = await semeia(c, "aviamentos", "ZZ limp aviamento", "9606.22.00");
    const mT = await semeia(c, "modelos", "ZZ limp travado", "6104.43.00");
    await travar(c, mT, "integravel", ["ncm"]);
    const mC = await semeia(c, "modelos", "ZZ limp curto", "5806200");
    const mI = await semeia(c, "modelos", "ZZ limp integrado sem ncm nos campos", "6109.10.00");
    await travar(c, mI, "integrado", ["nome", "titulo"]);
    const mN = await semeia(c, "modelos", "ZZ limp nao integravel com ncm nos campos", "6109.90.00");
    await travar(c, mN, "nao_integravel", ["ncm"]);
    const mS = await semeia(c, "modelos", "ZZ limp curto sem ponto", "111111");
    const artRuim = await semeia(c, "artigos", "ZZ limp artigo abc", "abc");
    const mOk = await semeia(c, "modelos", "ZZ limp ja ok", "61044300");
    const mV = await semeia(c, "modelos", "ZZ limp vazio", ""); // '' e so espaco: nao sao "nao fecha 8" (M3): contam em vazios=
    const artV = await semeia(c, "artigos", "ZZ limp vazio", "   ");
    return { mA, art, avi, mT, mC, mI, mN, mS, artRuim, mOk, mV, artV };
  }
  /** Contagens esperadas, calculadas por SQL independente do da migration (estado ANTES da 110000). */
  async function esperado(c: Client) {
    const r: Record<string, { limpos: number; travados: number; nao_fecha_8: number; vazios: number }> = {};
    for (const tab of TABELAS) {
      const travadoSql =
        tab === "modelos"
          ? `EXISTS (SELECT 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = x.id AND ip.estado IN ('integravel','integrado') AND 'ncm' = ANY(ip.campos))`
          : "false";
      const row = await um<{ limpos: number; travados: number; nao: number; vazios: number }>(c,
        `SELECT count(*) FILTER (WHERE x.ncm ~ '[^0-9]' AND regexp_replace(x.ncm,'[^0-9]','','g') ~ '^[0-9]{8}$' AND NOT ${travadoSql})::int AS limpos,
                count(*) FILTER (WHERE x.ncm ~ '[^0-9]' AND regexp_replace(x.ncm,'[^0-9]','','g') ~ '^[0-9]{8}$' AND ${travadoSql})::int AS travados,
                count(*) FILTER (WHERE x.ncm IS NOT NULL AND x.ncm !~ '^[0-9]{8}$' AND regexp_replace(x.ncm,'[^0-9]','','g') !~ '^[0-9]{8}$'
                                   AND x.ncm !~ '^[[:space:]\\u00a0]*$')::int AS nao,
                count(*) FILTER (WHERE x.ncm IS NOT NULL AND x.ncm ~ '^[[:space:]\\u00a0]*$')::int AS vazios
           FROM public.${tab} x`);
      r[tab] = { limpos: row.limpos, travados: row.travados, nao_fecha_8: row.nao, vazios: row.vazios };
    }
    return r;
  }
  const notas = (c: Client): string[] => {
    const out: string[] = [];
    c.on("notice", (m) => out.push(m.message));
    return out;
  };

  it("(a) limpa so o que fecha 8: 3 normais viram 8 numeros COM linha no backup; travado e curto ficam iguais; sem linha de backup para eles", async () => {
    await withTx(async (c) => {
      const L = await legado(c);
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      const antes = (await um<{ j: any }>(c, `SELECT to_jsonb(m) - 'ncm' - 'rev' - 'updated_at' AS j FROM public.modelos m WHERE id = $1`, [L.mA])).j;
      const exp = await esperado(c);
      const notices = notas(c);
      await aplicarArquivo(c, MIG2);
      await relaxa(c);

      expect(await ncmDe(c, "modelos", L.mA)).toBe("61044300");
      expect(await ncmDe(c, "artigos", L.art)).toBe("52121500");
      expect(await ncmDe(c, "aviamentos", L.avi)).toBe("96062200");
      expect(await ncmDe(c, "modelos", L.mI), "integrado SEM ncm nos campos nao e travado").toBe("61091000");
      expect(await ncmDe(c, "modelos", L.mN), "nao_integravel com ncm nos campos nao e travado").toBe("61099000");
      expect(await ncmDe(c, "modelos", L.mT), "travado fica").toBe("6104.43.00");
      expect(await ncmDe(c, "modelos", L.mC), "curto fica").toBe("5806200");
      expect(await ncmDe(c, "modelos", L.mS), "curto sem ponto fica").toBe("111111");
      expect(await ncmDe(c, "artigos", L.artRuim), "sem numero nenhum fica").toBe("abc");
      expect(await ncmDe(c, "modelos", L.mOk)).toBe("61044300");

      const bk = (id: string) => c.query(`SELECT tabela, registro_id, tenant_id, antes, depois, em FROM public._bkp_ncm_digitos WHERE registro_id = $1`, [id]).then((r) => r.rows);
      expect(await bk(L.mA)).toEqual([expect.objectContaining({ tabela: "modelos", tenant_id: T, antes: "6104.4300", depois: "61044300" })]);
      expect(await bk(L.art)).toEqual([expect.objectContaining({ tabela: "artigos", tenant_id: T, antes: "5212.15.00", depois: "52121500" })]);
      expect(await bk(L.avi)).toEqual([expect.objectContaining({ tabela: "aviamentos", tenant_id: T, antes: "9606.22.00", depois: "96062200" })]);
      for (const id of [L.mT, L.mC, L.mS, L.artRuim, L.mOk]) expect(await bk(id), id).toEqual([]);
      const totalBk = (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_ncm_digitos`)).n;
      expect(totalBk).toBe(exp.modelos.limpos + exp.artigos.limpos + exp.aviamentos.limpos);

      // so o NCM (e o rev, que o gatilho de colaboracao sobe) muda
      const depois = (await um<{ j: any }>(c, `SELECT to_jsonb(m) - 'ncm' - 'rev' - 'updated_at' AS j FROM public.modelos m WHERE id = $1`, [L.mA])).j;
      expect(depois).toEqual(antes);

      // NOTICE por tabela e por motivo (travado x nao fecha 8)
      for (const tab of TABELAS) {
        const e = exp[tab];
        const esperadoMsg = `ncm_limpeza: ${tab} limpos=${e.limpos} travados=${e.travados} nao_fecha_8=${e.nao_fecha_8} vazios=${e.vazios}`;
        expect(notices.some((n) => n.includes(esperadoMsg)), `${esperadoMsg}\n${notices.join("\n")}`).toBe(true);
      }
      expect(exp.modelos.travados).toBeGreaterThanOrEqual(1);
      expect(exp.modelos.nao_fecha_8).toBeGreaterThanOrEqual(2);
      // M3: '' e so espaco nao entram em nao_fecha_8 (so em vazios) e a limpeza NAO os mexe
      expect(exp.modelos.vazios).toBeGreaterThanOrEqual(1);
      expect(exp.artigos.vazios).toBeGreaterThanOrEqual(1);
      expect(await ncmDe(c, "modelos", L.mV)).toBe("");
      expect(await ncmDe(c, "artigos", L.artV)).toBe("   ");
      // I1: a limpeza ligou a porta de sistema (senao o gatilho guardaria o valor pontuado) e RESTAUROU o valor de antes
      expect((await um<{ v: string | null }>(c, `SELECT current_setting('app.ncm_sistema', true) AS v`)).v ?? "").not.toBe("on");
    });
  });

  it("(b) idempotente: a 2a aplicacao tem 0 mudancas (backup igual, rev igual, NOTICE limpos=0)", async () => {
    await withTx(async (c) => {
      const L = await legado(c);
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      await aplicarArquivo(c, MIG2);
      await relaxa(c);
      const bk1 = (await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_ncm_digitos`)).n;
      const rev1 = await revDe(c, L.mA);
      const notices = notas(c);
      await aplicarArquivo(c, MIG2);
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_ncm_digitos`)).n).toBe(bk1);
      expect(await revDe(c, L.mA)).toBe(rev1);
      for (const tab of TABELAS) expect(notices.some((n) => n.includes(`ncm_limpeza: ${tab} limpos=0 `)), notices.join("\n")).toBe(true);
    });
  });

  it("(c) _down devolve SO quem ainda esta igual ao 'depois' (mesmo com o gatilho VIVO e nao neutro); relata o que pulou; quem virou travado depois nao derruba o arquivo", async () => {
    await withTx(async (c) => {
      const L = await legado(c);
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      await aplicarArquivo(c, MIG2);
      await relaxa(c);
      await c.query(`UPDATE public.artigos SET ncm = '12345678' WHERE id = $1`, [L.art]); // a pessoa editou depois da limpeza
      await travar(c, L.mA, "integrado", ["ncm"]); // virou travado depois da limpeza
      const notices = notas(c);
      await aplicarArquivo(c, DOWN2);
      await relaxa(c);
      expect(await ncmDe(c, "aviamentos", L.avi)).toBe("9606.22.00");
      expect(await ncmDe(c, "modelos", L.mI)).toBe("6109.10.00");
      expect(await ncmDe(c, "modelos", L.mN)).toBe("6109.90.00");
      expect(await ncmDe(c, "artigos", L.art), "editado depois: nao volta").toBe("12345678");
      expect(await ncmDe(c, "modelos", L.mA), "travado agora: nao volta").toBe("61044300");
      expect(await ncmDe(c, "modelos", L.mT)).toBe("6104.43.00");
      expect(notices.some((n) => /ncm_limpeza_down: .*travado/.test(n)), notices.join("\n")).toBe(true);
      // o backup FICA
      expect((await um<{ n: number }>(c, `SELECT count(*)::int AS n FROM public._bkp_ncm_digitos`)).n).toBeGreaterThanOrEqual(4);
      // a porta de sistema foi restaurada (nao vaza para o resto da txn)
      expect((await um<{ v: string | null }>(c, `SELECT current_setting('app.ncm_sistema', true) AS v`)).v ?? "").not.toBe("on");
      // 2a aplicacao do _down: nada a devolver
      await aplicarArquivo(c, DOWN2);
      // e a ida de novo limpa de novo (ciclo ida -> volta -> ida)
      await relaxa(c);
      await aplicarArquivo(c, MIG2);
      expect(await ncmDe(c, "aviamentos", L.avi)).toBe("96062200");
    });
  });

  it("(d) tabela de backup: RLS ligada sem policy e REVOKE ALL (PUBLIC, anon, authenticated); colunas do contrato", async () => {
    await withTx(async (c) => {
      await aplicarArquivo(c, MIG1);
      await aplicarArquivo(c, MIG2);
      const t = await um<{ rls: boolean; pol: number; acl: string | null }>(c,
        `SELECT c.relrowsecurity AS rls, (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS pol, c.relacl::text AS acl
           FROM pg_class c WHERE c.oid = 'public._bkp_ncm_digitos'::regclass`);
      expect(t.rls).toBe(true);
      expect(t.pol).toBe(0);
      expect(t.acl ?? "").not.toMatch(/(^|[{,])=/);
      expect(t.acl ?? "").not.toMatch(/anon=|authenticated=/);
      for (const papel of ["anon", "authenticated"]) {
        for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
          expect((await um<{ ok: boolean }>(c, `SELECT has_table_privilege($1, 'public._bkp_ncm_digitos', $2) AS ok`, [papel, p])).ok, `${papel} ${p}`).toBe(false);
        }
      }
      const cols = (await c.query(
        `SELECT column_name, data_type, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '_bkp_ncm_digitos' ORDER BY ordinal_position`)).rows;
      expect(cols.map((x: any) => `${x.column_name}:${x.data_type}`)).toEqual([
        "tabela:text", "registro_id:uuid", "tenant_id:uuid", "antes:text", "depois:text", "em:timestamp with time zone",
      ]);
      expect(cols[5].column_default).toMatch(/now\(\)/);
    });
  });

  it("(e) a ida RECUSA sem a 100000 (a funcao do gatilho precisa existir)", async () => {
    await withTx(async (c) => {
      await expect(aplicarArquivo(c, MIG2)).rejects.toThrow(/aplique a 20261229100000/);
    });
  });

  it("(f) TRAVAS (pg_locks por DIFERENCA): a limpeza so grava linhas e cria a tabela de backup - nenhuma trava de tabela pesada, nada em auth/storage/realtime", async () => {
    await withTx(async (c) => {
      await legado(c);
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      const novas = await travasPesadasNovas(c, () => aplicarArquivo(c, MIG2));
      expect(novas, JSON.stringify(novas)).toEqual([]);
    });
  });
});

D("NCM so 8 numeros (T1): exemplo da API (modo teste) 120000", () => {
  const ncmsDoExemplo = async (c: Client): Promise<unknown[]> => {
    const r = await um<{ ex: any; layout: string[] }>(c, `SELECT ${EXEMPLO.replace("(text[],integer)", "")}(public._integracao_layout(), 1) AS ex, public._integracao_layout() AS layout`);
    const i = r.layout.indexOf("ncm");
    expect(i).toBeGreaterThanOrEqual(0);
    const out: unknown[] = [];
    for (const p of r.ex.produtos) for (const l of p.linhas) out.push(l.valores[i]);
    return out;
  };

  it("(a) ANTES: '6109.10.00'; DEPOIS: '61091000' em todo produto e sublinha do exemplo; so o NCM muda (ACL, SECURITY e search_path intactos)", async () => {
    await withTx(async (c) => {
      const f0 = await um<{ md5: string; acl: string; secdef: boolean; cfg: string[] }>(c,
        `SELECT md5(pg_get_functiondef(oid)) AS md5, proacl::text AS acl, prosecdef AS secdef, proconfig AS cfg FROM pg_proc WHERE oid = $1::regprocedure`, [EXEMPLO]);
      expect(f0.md5, "a copia local tem de ser o publicado pela 20261220100000 (PARE se divergir)").toBe(EXEMPLO_ANTES);
      const antes = await ncmsDoExemplo(c);
      expect(antes.length).toBeGreaterThan(0);
      expect(new Set(antes)).toEqual(new Set(["6109.10.00"]));
      const ex0 = (await um<{ j: string }>(c, `SELECT ${EXEMPLO.replace("(text[],integer)", "")}(public._integracao_layout(), 1)::text AS j`)).j;

      await aplicarArquivo(c, MIG3);
      const f1 = await um<{ md5: string; acl: string; secdef: boolean; cfg: string[] }>(c,
        `SELECT md5(pg_get_functiondef(oid)) AS md5, proacl::text AS acl, prosecdef AS secdef, proconfig AS cfg FROM pg_proc WHERE oid = $1::regprocedure`, [EXEMPLO]);
      expect(NCM_EXEMPLO_DEPOIS_OU_SUCESSOR).toContain(f1.md5);
      expect(f1.acl).toBe(f0.acl);
      expect(f1.acl).toBe(ACL_EXEMPLO);
      expect(f1.secdef).toBe(f0.secdef);
      expect(f1.cfg).toEqual(f0.cfg);
      const depois = await ncmsDoExemplo(c);
      expect(new Set(depois)).toEqual(new Set(["61091000"]));
      expect(depois.length).toBe(antes.length);
      // o resto do exemplo e byte a byte igual (so a string do NCM muda)
      const ex1 = (await um<{ j: string }>(c, `SELECT ${EXEMPLO.replace("(text[],integer)", "")}(public._integracao_layout(), 1)::text AS j`)).j;
      expect(ex1.split("61091000").join("6109.10.00")).toBe(ex0);
    });
  });

  it("(b) idempotente (2a aplicacao = no-op) e _down devolve o texto de ANTES; _down tambem idempotente", async () => {
    await withTx(async (c) => {
      await voltaPaiCorSePreciso(c, "300000"); // LIFO: a 310000 (pai por cor) redefine o exemplo por cima; a guarda da 120000 so aceita ANTES/DEPOIS dela
      await aplicarArquivo(c, MIG3);
      await aplicarArquivo(c, MIG3);
      expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [EXEMPLO])).m).toBe(EXEMPLO_DEPOIS);
      await aplicarArquivo(c, DOWN3);
      expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [EXEMPLO])).m).toBe(EXEMPLO_ANTES);
      await aplicarArquivo(c, DOWN3);
      expect(new Set(await ncmsDoExemplo(c))).toEqual(new Set(["6109.10.00"]));
      await aplicarArquivo(c, MIG3);
      expect(new Set(await ncmsDoExemplo(c))).toEqual(new Set(["61091000"]));
    });
  });

  it("(c) GUARDA md5: funcao viva diferente do ANTES/DEPOIS (producao divergiu) -> a ida RECUSA e nao muda nada; o _down idem", async () => {
    await withTx(async (c) => {
      const def = (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) AS d`, [EXEMPLO])).d;
      await c.query(def.replace("-- P-82 A:", "-- P-82 A (alterado):"));
      const m = (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [EXEMPLO])).m;
      expect(m).not.toBe(EXEMPLO_ANTES);
      await expect(aplicarArquivo(c, MIG3)).rejects.toThrow(/ncm_exemplo_api/);
      expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [EXEMPLO])).m).toBe(m);
      await expect(aplicarArquivo(c, DOWN3)).rejects.toThrow(/ncm_exemplo_api/);
    });
  });

  it("(d) TRAVAS (pg_locks por DIFERENCA): so catalogo (CREATE OR REPLACE de funcao) - nenhuma trava de tabela pesada", async () => {
    await withTx(async (c) => {
      await voltaPaiCorSePreciso(c, "300000"); // LIFO (ver (b))
      expect(await travasPesadasNovas(c, () => aplicarArquivo(c, MIG3))).toEqual([]);
    });
  });
});

D("NCM so 8 numeros (T1): Replicar do Plan. Tecido copia so NCM valido 130000", () => {
  const defDe = async (c: Client): Promise<string> => (await um<{ d: string }>(c, `SELECT pg_get_functiondef($1::regprocedure) AS d`, [REPLICAR])).d;
  const md5De = async (c: Client): Promise<string> => (await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [REPLICAR])).m;
  const novaColecao = async (c: Client): Promise<string> =>
    (await um<{ id: string }>(c, `INSERT INTO public.colecoes (tenant_id, nome, status) VALUES ($1, $2, 'rascunho') RETURNING id`, [T, `ZZ ncm replicar #${++seq}`])).id;
  /** chama o _core direto (DEFINER; a loja vem por parametro) e devolve origem -> copia */
  async function replicar(c: Client, col: string, origens: string[]): Promise<Record<string, string>> {
    const r = await um<{ out: { origem_modelo_id: string; novo_modelo_id: string }[] }>(c,
      `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, $3::uuid[], null::integer) AS out`, [T, col, origens]);
    return Object.fromEntries(r.out.map((x) => [x.origem_modelo_id, x.novo_modelo_id]));
  }
  /** legado semeado ANTES do gatilho (depois dele '6104.4300'/'111111' nem entram): pontuado, ja certo, curto, vazio, NULL */
  async function legados(c: Client) {
    return {
      pontuado: await semeia(c, "modelos", "ZZ rep pontuado", "6104.4300"),
      certo: await semeia(c, "modelos", "ZZ rep certo", "61044300"),
      curto: await semeia(c, "modelos", "ZZ rep curto", "111111"),
      vazio: await semeia(c, "modelos", "ZZ rep vazio", ""),
      nulo: await semeia(c, "modelos", "ZZ rep nulo", null),
    };
  }

  it("(a) com a 130000: '6104.4300' copia '61044300', '61044300' copia igual, '111111'/vazio/NULL copiam NULL - e o lote MISTO nao aborta (o original nunca muda)", async () => {
    await withTx(async (c) => {
      const o = await legados(c);
      await aplicarArquivo(c, MIG1);
      await aplicarArquivo(c, MIG4);
      await relaxa(c);
      await comoUsuario(c); // o core grava plan_tecido/subcolecoes: os gatilhos de loja exigem usuario na txn
      const col = await novaColecao(c);
      const mapa = await replicar(c, col, Object.values(o)); // 1 chamada, os 5 juntos
      expect(Object.keys(mapa).length).toBe(5);
      expect(await ncmDe(c, "modelos", mapa[o.pontuado])).toBe("61044300");
      expect(await ncmDe(c, "modelos", mapa[o.certo])).toBe("61044300");
      expect(await ncmDe(c, "modelos", mapa[o.curto])).toBeNull();
      expect(await ncmDe(c, "modelos", mapa[o.vazio])).toBeNull();
      expect(await ncmDe(c, "modelos", mapa[o.nulo])).toBeNull();
      // o original NAO e tocado pelo Replicar (a limpeza e outra migration)
      expect(await ncmDe(c, "modelos", o.pontuado)).toBe("6104.4300");
      expect(await ncmDe(c, "modelos", o.curto)).toBe("111111");
      expect(await ncmDe(c, "modelos", o.vazio)).toBe("");
    });
  });

  it("(b) CONTROLE: so com o gatilho (sem a 130000) o mesmo lote ABORTA com ncm_invalido por causa do '111111' - e o pontuado e o certo sozinhos passam (o gatilho os normaliza)", async () => {
    await withTx(async (c) => {
      const o = await legados(c);
      await aplicarArquivo(c, MIG1);
      await relaxa(c);
      expect(await md5De(c)).toBe(REPLICAR_ANTES);
      await comoUsuario(c);
      const col = await novaColecao(c);
      expect(await falha(c, `SELECT public._replicar_cards_plan_tecido_core($1::uuid, $2::uuid, null::uuid, $3::uuid[], null::integer)`, [T, col, Object.values(o)]))
        .toMatch(/^P0001 ncm_invalido: /);
      // sem o curto o lote passa: o gatilho normaliza o pontuado na copia
      const mapa = await replicar(c, col, [o.pontuado, o.certo, o.vazio, o.nulo]);
      expect(await ncmDe(c, "modelos", mapa[o.pontuado])).toBe("61044300");
      expect(await ncmDe(c, "modelos", mapa[o.certo])).toBe("61044300");
    });
  });

  it("(c) so o NCM muda no texto: ANTES 2f2669cf -> DEPOIS 243e4d91 (1 troca exata); ACL, SECURITY DEFINER e search_path intactos; o inverso devolve byte a byte o ANTES", async () => {
    await withTx(async (c) => {
      const f0 = await um<{ acl: string; secdef: boolean; cfg: string[] }>(c, `SELECT proacl::text AS acl, prosecdef AS secdef, proconfig AS cfg FROM pg_proc WHERE oid = $1::regprocedure`, [REPLICAR]);
      const d0 = await defDe(c);
      expect(await md5De(c), "a copia local tem de ser o publicado pela 20261018100000 (PARE se divergir)").toBe(REPLICAR_ANTES);
      expect(f0.secdef).toBe(true);
      expect(d0.split(REPLICAR_NCM_ANTES).length - 1).toBe(1);

      await aplicarArquivo(c, MIG4);
      const f1 = await um<{ acl: string; secdef: boolean; cfg: string[] }>(c, `SELECT proacl::text AS acl, prosecdef AS secdef, proconfig AS cfg FROM pg_proc WHERE oid = $1::regprocedure`, [REPLICAR]);
      expect(await md5De(c)).toBe(REPLICAR_DEPOIS);
      expect(f1).toEqual(f0);
      const d1 = await defDe(c);
      expect(d1.split(REPLICAR_NCM_DEPOIS).length - 1).toBe(1);
      expect(d1.replace(REPLICAR_NCM_DEPOIS, REPLICAR_NCM_ANTES)).toBe(d0); // so essa troca

      await aplicarArquivo(c, DOWN4);
      expect(await md5De(c)).toBe(REPLICAR_ANTES);
      expect(await defDe(c)).toBe(d0);
    });
  });

  it("(d) idempotente (2a ida = no-op) e _down idempotente; ida depois do _down volta ao DEPOIS e o Replicar volta a limpar o NCM da copia", async () => {
    await withTx(async (c) => {
      const o = await legados(c);
      await aplicarArquivo(c, MIG1);
      await aplicarArquivo(c, MIG4);
      await aplicarArquivo(c, MIG4);
      expect(await md5De(c)).toBe(REPLICAR_DEPOIS);
      await aplicarArquivo(c, DOWN4);
      await aplicarArquivo(c, DOWN4);
      expect(await md5De(c)).toBe(REPLICAR_ANTES);
      await aplicarArquivo(c, MIG4);
      expect(await md5De(c)).toBe(REPLICAR_DEPOIS);
      await relaxa(c);
      await comoUsuario(c);
      const mapa = await replicar(c, await novaColecao(c), [o.curto]);
      expect(await ncmDe(c, "modelos", mapa[o.curto])).toBeNull();
    });
  });

  it("(e) GUARDA md5: funcao viva diferente do ANTES/DEPOIS (producao divergiu) -> a ida RECUSA e nao muda nada; o _down idem", async () => {
    await withTx(async (c) => {
      const def = await defDe(c);
      // altera so um comentario do corpo (md5 muda, o trecho do NCM continua 1x): a guarda tem de recusar mesmo assim
      expect(def).toContain("-- (0) Guardas de tenant/destino.");
      await c.query(def.replace("-- (0) Guardas de tenant/destino.", "-- (0) Guardas de tenant/destino (alterado)."));
      const m = await md5De(c);
      expect([REPLICAR_ANTES, REPLICAR_DEPOIS]).not.toContain(m);
      await expect(aplicarArquivo(c, MIG4)).rejects.toThrow(/ncm_replicar: .*texto inesperado/);
      expect(await md5De(c)).toBe(m);
      await expect(aplicarArquivo(c, DOWN4)).rejects.toThrow(/ncm_replicar_down: .*texto inesperado/);
      expect(await md5De(c)).toBe(m);
    });
  });

  it("(f) TRAVAS (pg_locks por DIFERENCA): so catalogo (CREATE OR REPLACE de funcao) - nenhuma trava de tabela pesada, na ida e na volta", async () => {
    await withTx(async (c) => {
      await voltaE1SePreciso(c, "130000"); // LIFO: a E1 T2 redefine a funcao por cima do NCM (a guarda da ida aceita so o ANTES/DEPOIS do NCM)
      expect(await travasPesadasNovas(c, () => aplicarArquivo(c, MIG4))).toEqual([]);
      expect(await travasPesadasNovas(c, () => aplicarArquivo(c, DOWN4))).toEqual([]);
    });
  });

  it("(g) harness LIFO (ncm-helpers): aplicaNcm traz as 4 migrations; voltaNcmReplicarSePreciso devolve o ANTES 2f2669cf (e e no-op sem a 130000); voltaNcmExemploSePreciso idem para o cc50096b", async () => {
    await withTx(async (c) => {
      await voltaNcmReplicarSePreciso(c); // sem a 130000 viva: no-op
      await voltaNcmExemploSePreciso(c);
      expect(await md5De(c)).toBe(REPLICAR_ANTES);
      expect(await ncmReplicarVivo(c)).toBe(false);
      await aplicaNcm(c);
      expect(await md5De(c)).toBe(REPLICAR_DEPOIS);
      expect(await ncmReplicarVivo(c)).toBe(true);
      expect(await ncmExemploVivo(c)).toBe(true);
      await aplicaNcm(c); // idempotente (pula o que ja esta vivo)
      await voltaNcmReplicarSePreciso(c);
      expect(await md5De(c)).toBe(REPLICAR_ANTES);
      expect(await ncmReplicarVivo(c)).toBe(false);
      expect(await ncmExemploVivo(c)).toBe(true); // so a 130000 voltou
      await voltaNcmExemploSePreciso(c);
      expect(await ncmExemploVivo(c)).toBe(false);
      expect((await um<{ m: string }>(c, `SELECT md5(pg_get_functiondef($1::regprocedure)) AS m`, [EXEMPLO])).m).toBe(EXEMPLO_ANTES);
    });
  });
});
