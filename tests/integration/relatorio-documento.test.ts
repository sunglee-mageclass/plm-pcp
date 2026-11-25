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
