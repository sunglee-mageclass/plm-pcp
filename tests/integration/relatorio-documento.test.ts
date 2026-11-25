// Relatório composto (Task 5) — _relatorio_salvar_core passa a aceitar o ENVELOPE de documento
// {v,titulo,periodo,filtros,blocos[]} no `_config`. Migration 20261125130000_relatorio_documento.sql.
// SÓ na cópia local (Docker 54422), txn revertida (withTx). A migration é aplicada UMA vez, fora da txn de teste.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um, ehBancoLocal, TENANT_TESTE } from "./db";

const LOCAL = ehBancoLocal();
const U_DOC = "5e9a0062-0000-4000-8000-000000000001"; // comum da Loja Teste, com dashboard_relatorios

const bloco = (i: number) => ({
  id: `b${i}`,
  herdaFiltros: true,
  config: {
    v: 1,
    eixos: ["categoria"],
    medidas: ["n_produtos"],
    filtros: {},
    periodo: { base: "mes_ano_card" },
    grafico: { tipo: "barras" },
    opcoes: { subtotais: true },
  },
});

const docValido = (nBlocos = 1): any => ({
  v: 1,
  titulo: "Doc de teste",
  periodo: { base: "mes_ano_card" },
  filtros: {},
  blocos: Array.from({ length: nBlocos }, (_, i) => bloco(i)),
});

async function prepara(c: Client): Promise<void> {
  await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [U_DOC, `${U_DOC}@teste`]);
  await c.query(
    `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'RD teste', 'user')
     ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
    [U_DOC, TENANT_TESTE, `${U_DOC}@teste`],
  );
  await c.query(
    `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
     VALUES ($1, $2, 'dashboard_relatorios', true, false) ON CONFLICT (user_id, pagina) DO NOTHING`,
    [U_DOC, TENANT_TESTE],
  );
  await comoUsuario(c, U_DOC);
}

const salvar = async (c: Client, nome: string, doc: unknown): Promise<string> =>
  (await um<{ id: string }>(c, "select public.relatorio_salvar($1::uuid,$2,$3,$4::jsonb,$5) as id", [null, nome, null, JSON.stringify(doc), false])).id;

/** Roda a query num SAVEPOINT e devolve a mensagem do erro (ou null se não falhou). */
async function msgErro(c: Client, nome: string, doc: unknown): Promise<string | null> {
  await c.query("SAVEPOINT rd_err");
  try {
    await salvar(c, nome, doc);
    await c.query("RELEASE SAVEPOINT rd_err");
    return null;
  } catch (e: any) {
    await c.query("ROLLBACK TO SAVEPOINT rd_err");
    return String(e.message);
  }
}

describe.skipIf(!hasDb || !LOCAL)("relatorio_salvar aceita envelope de documento (Task 5)", () => {
  it("salva documento de 20 blocos (no limite) e recusa 21", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const id = await salvar(c, "Doc 20", docValido(20));
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      const m = await msgErro(c, "Doc 21", docValido(21));
      expect(m).toMatch(/relatorio_blocos_demais/);
    });
  });

  it("recusa bloco com eixo fora do catálogo (mensagem ASCII)", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const d = docValido(1);
      d.blocos[0].config.eixos = ["NAO_EXISTE"];
      const m = await msgErro(c, "Doc ruim", d);
      expect(m).toMatch(/relatorio_documento_invalido|relatorio_config_invalida/);
      // eslint-disable-next-line no-control-regex
      expect(m).toMatch(/^[\x00-\x7F]*$/);
    });
  });

  it("recusa titulo > 120, titulo vazio, chave desconhecida e ids repetidos", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const longo = docValido(1);
      longo.titulo = "x".repeat(121);
      expect(await msgErro(c, "ignorado", longo)).toMatch(/relatorio_documento_invalido: titulo/);

      const vazio = docValido(1);
      vazio.titulo = "   ";
      expect(await msgErro(c, "ignorado", vazio)).toMatch(/relatorio_documento_invalido: titulo/);

      const chave = docValido(1);
      chave.extra = 1;
      expect(await msgErro(c, "ignorado", chave)).toMatch(/relatorio_documento_invalido: chave_desconhecida/);

      const repetido = docValido(2);
      repetido.blocos[1].id = repetido.blocos[0].id;
      expect(await msgErro(c, "ignorado", repetido)).toMatch(/relatorio_documento_invalido: bloco_id/);

      const vazioBlocos = docValido(1);
      vazioBlocos.blocos = [];
      expect(await msgErro(c, "ignorado", vazioBlocos)).toMatch(/relatorio_documento_invalido: blocos/);
    });
  });

  it("relatorio_abrir devolve o envelope salvo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const id = await salvar(c, "Doc ok", docValido(2));
      const ab = (await um(c, "select public.relatorio_abrir($1) as j", [id])).j;
      expect(Array.isArray(ab.config.blocos)).toBe(true);
      expect(ab.config.blocos).toHaveLength(2);
      expect(ab.config.titulo).toBe("Doc de teste");
    });
  });

  it("caminho antigo (config de 1 bloco, sem blocos) continua válido", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const antigo = docValido(1).blocos[0].config;
      const id = await salvar(c, "Antigo", antigo);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    });
  });
});

// Task 6 - BACKFILL único: salvo antigo (1 config, sem `blocos`) vira documento de 1 bloco; re-rodar é no-op.
describe.skipIf(!hasDb || !LOCAL)("backfill documento (idempotente)", () => {
  const cfgAntiga = {
    v: 1,
    eixos: ["categoria"],
    medidas: ["n_produtos"],
    filtros: {},
    periodo: { base: "mes_ano_card" },
    grafico: { tipo: "barras" },
    opcoes: {},
  };
  const semear = async (c: Client, nome: string, cfg: unknown): Promise<string> =>
    (
      await um<{ id: string }>(
        c,
        `insert into public.relatorios_salvos (tenant_id, user_id, nome, config, compartilhado)
         values ($1, $2, $3, $4::jsonb, false) returning id`,
        [TENANT_TESTE, U_DOC, nome, JSON.stringify(cfg)],
      )
    ).id;
  const config = async (c: Client, id: string): Promise<any> =>
    (await um(c, "select config from public.relatorios_salvos where id = $1", [id])).config;

  it("salvo antigo vira documento de 1 bloco; re-rodar é no-op; backup guarda o antigo", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const id = await semear(c, "Antigo", cfgAntiga);
      const n1 = (await um<{ n: number }>(c, "select public._relatorio_documento_backfill() as n")).n;
      expect(n1).toBeGreaterThanOrEqual(1);
      const cfg = await config(c, id);
      expect(cfg.v).toBe(1);
      expect(cfg.titulo).toBe("Antigo");
      expect(cfg.periodo).toEqual({ base: "mes_ano_card" });
      expect(cfg.filtros).toEqual({});
      expect(cfg.blocos).toHaveLength(1);
      expect(cfg.blocos[0].herdaFiltros).toBe(true);
      expect(typeof cfg.blocos[0].id).toBe("string");
      expect(cfg.blocos[0].config).toEqual(cfgAntiga);
      const bkp = await um(c, "select config_antes from public._bkp_relatorio_documento_backfill where id = $1", [id]);
      expect(bkp.config_antes).toEqual(cfgAntiga);
      // 2ª rodada: no-op (nada mais sem `blocos`)
      const n2 = (await um<{ n: number }>(c, "select public._relatorio_documento_backfill() as n")).n;
      expect(n2).toBe(0);
      expect(await config(c, id)).toEqual(cfg);
      // e o documento convertido é re-salvável pelo core novo (passa na validação do envelope)
      await comoUsuario(c, U_DOC);
      const reid = (
        await um<{ id: string }>(c, "select public.relatorio_salvar($1::uuid,$2,$3,$4::jsonb,$5) as id", [id, "Antigo", null, JSON.stringify(cfg), false])
      ).id;
      expect(reid).toBe(id);
    });
  });

  it("titulo = nome (<=120), fallback 'Relatorio' p/ nome em branco; periodo/filtros herdados", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const cfgFiltro = { ...cfgAntiga, periodo: { base: "mes_ano_card", de: "2026-01", ate: "2026-06" }, filtros: { colecoes: [] } };
      const id = await semear(c, "N".repeat(80), cfgFiltro);
      const idBranco = await semear(c, "   ", cfgAntiga);
      await c.query("select public._relatorio_documento_backfill()");
      const a = await config(c, id);
      expect(a.titulo).toBe("N".repeat(80));
      expect(a.periodo).toEqual(cfgFiltro.periodo);
      expect(a.filtros).toEqual(cfgFiltro.filtros);
      expect((await config(c, idBranco)).titulo).toBe("Relatorio");
    });
  });

  it("linha que já é documento não é tocada nem vai pro backup; ACL fechada p/ authenticated", async () => {
    await withTx(async (c) => {
      await prepara(c);
      const id = await semear(c, "Ja doc", docValido(2));
      await c.query("select public._relatorio_documento_backfill()");
      expect(await config(c, id)).toEqual(docValido(2));
      const b = await um(c, "select count(*)::int n from public._bkp_relatorio_documento_backfill where id = $1", [id]);
      expect(b.n).toBe(0);
      await c.query("SAVEPOINT acl");
      await c.query("SET LOCAL ROLE authenticated");
      let code: string | undefined;
      try {
        await c.query("select public._relatorio_documento_backfill()");
      } catch (e: any) {
        code = e.code;
      }
      await c.query("ROLLBACK TO SAVEPOINT acl");
      expect(code).toBe("42501");
    });
  });
});
