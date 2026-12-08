/**
 * Reforma do Direcionamento — T6 (banco): SEED das regras da Ave Rara + parâmetros da leitura
 * (supabase/migrations/20261224140000_direcionamento_seed_averara.sql + inverso em supabase/rollback/).
 *
 * Tudo em BEGIN…ROLLBACK (withTx) e SÓ na cópia local. A migration é aplicada ANTES, FORA da txn, por
 * `psql -v ON_ERROR_STOP=1 -f` (nunca `\i` dentro de txn de teste — o COMMIT do arquivo vazaria). Para exercitar a LÓGICA do seed dentro
 * da txn (idempotência, lojas ausentes), o teste extrai o bloco `DO $seed$ … $seed$;` do arquivo e o executa como texto (sem o
 * BEGIN/COMMIT do arquivo). O "tenant" é a Loja Teste RENOMEADA para "Ave Rara" dentro da txn (a Ave Rara real é renomeada para o lado):
 * o teste não depende dos dados reais da Ave Rara na cópia.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Client } from "pg";
import { hasDb, withTx, um, comoUsuario, ehBancoLocal, TENANT_TESTE } from "./db";
import { normalizarRegras, normalizarLeitura } from "../../src/lib/direcionamento/tipos";

const T = TENANT_TESTE;
const RAIZ = resolve(__dirname, "../..");
const ler = (rel: string) => readFileSync(resolve(RAIZ, rel), "utf8");
const SEED_SQL = ler("supabase/migrations/20261224140000_direcionamento_seed_averara.sql");
const DOWN_SQL = ler("supabase/rollback/20261224140000_direcionamento_seed_averara_down.sql");
const bloco = (sql: string, tag: string) => {
  const m = sql.match(new RegExp(`DO \\$${tag}\\$[\\s\\S]*?\\$${tag}\\$;`));
  if (!m) throw new Error(`bloco DO $${tag}$ não encontrado`);
  return m[0];
};
const SEED = bloco(SEED_SQL, "seed");
const DOWN = bloco(DOWN_SQL, "down");

const LEITURA = { margem: 3, limiar: 0.08, opcao4x: true };

async function linha(c: Client): Promise<{ regras: any[]; leitura: any }> {
  const r = await um<{ regras: any[]; leitura: any }>(
    c,
    "SELECT direcionamento_regras AS regras, direcionamento_leitura AS leitura FROM public.tenant_config WHERE tenant_id = $1",
    [T],
  );
  return r;
}
async function idLoja(c: Client, nome: string): Promise<string> {
  return (await um<{ id: string }>(c, "SELECT id FROM public.lojas_direcionamento WHERE tenant_id = $1 AND nome = $2", [T, nome])).id;
}

/**
 * Monta o cenário: a Ave Rara real vai para o lado; a Loja Teste vira "Ave Rara" com as 5 lojas nomeadas
 * (nomes reais da Ave Rara: "Loja Moema", "Loja Morumbi", "Loja Belo Horizonte" = a "Diamond" do spec, decisão do dono).
 */
async function cenario(c: Client, opt: { bh?: boolean } = {}): Promise<Record<string, string>> {
  await c.query("UPDATE public.tenants SET nome = nome || ' (lado)' WHERE lower(btrim(nome)) = 'ave rara'");
  await c.query("UPDATE public.tenants SET nome = 'Ave Rara' WHERE id = $1", [T]);
  // a Loja Teste tem 'A', 'E-commerce', 'Loja Física' → renomeia 2 e cria o resto
  await c.query("UPDATE public.lojas_direcionamento SET nome = 'Atacado' WHERE tenant_id = $1 AND nome = 'A'", [T]);
  await c.query("UPDATE public.lojas_direcionamento SET nome = 'Loja Moema' WHERE tenant_id = $1 AND nome = 'Loja Física'", [T]);
  await c.query("INSERT INTO public.lojas_direcionamento (tenant_id, nome) VALUES ($1, 'Loja Morumbi')", [T]);
  if (opt.bh !== false) await c.query("INSERT INTO public.lojas_direcionamento (tenant_id, nome) VALUES ($1, 'Loja Belo Horizonte')", [T]);
  await c.query("UPDATE public.tenant_config SET direcionamento_regras = '[]'::jsonb, direcionamento_leitura = '{}'::jsonb WHERE tenant_id = $1", [T]);
  return {
    ecom: await idLoja(c, "E-commerce"),
    moema: await idLoja(c, "Loja Moema"),
    morumbi: await idLoja(c, "Loja Morumbi"),
    atacado: await idLoja(c, "Atacado"),
    ...(opt.bh !== false ? { bh: await idLoja(c, "Loja Belo Horizonte") } : {}),
  };
}

const esperadas = (l: Record<string, string>) => [
  { tipo: "minimo", lojas: [l.ecom], params: { min: 8 } },
  { tipo: "proporcao", lojas: [l.moema], params: { qtd: 2 } },
  { tipo: "umportam", lojas: [l.bh, l.morumbi], params: { qtd: 1, soSeTodas: true } },
  { tipo: "cresce", lojas: [l.atacado], params: { teto: 16 }, pausada: true },
];

describe.skipIf(!hasDb || !ehBancoLocal())("seed das regras da Ave Rara (cópia local, txn revertida)", () => {
  it("aplica: 4 regras na ordem certa (shape do tipos.ts) + leitura {3, 0.08, true}; Atacado pausada", async () => {
    await withTx(async (c) => {
      const l = await cenario(c);
      await c.query(SEED);
      const { regras, leitura } = await linha(c);
      expect(regras).toEqual(esperadas(l));
      expect(leitura).toEqual(LEITURA);
    });
  });

  it("as regras gravadas PASSAM na validação do servidor (helper + salvar_config_loja) e o motor as lê (normalizarRegras)", async () => {
    await withTx(async (c) => {
      const l = await cenario(c);
      await c.query(SEED);
      const { regras, leitura } = await linha(c);
      // helpers de validação (só o servidor os chama; aqui o superusuário da txn)
      expect((await um<{ m: string | null }>(c, "SELECT public._dir_regras_motivo($1::jsonb, $2::uuid) AS m", [JSON.stringify(regras), T])).m).toBeNull();
      expect((await um<{ m: string | null }>(c, "SELECT public._dir_leitura_motivo($1::jsonb) AS m", [JSON.stringify(leitura)])).m).toBeNull();
      // round-trip pelo caminho real da tela: zera, salva as MESMAS regras via salvar_config_loja e relê igual
      await c.query("UPDATE public.tenant_config SET direcionamento_regras = '[]'::jsonb, direcionamento_leitura = '{}'::jsonb WHERE tenant_id = $1", [T]);
      await comoUsuario(c);
      const r = await um<{ r: any }>(c, "SELECT public.salvar_config_loja($1::uuid, $2::jsonb, $3::jsonb, NULL) AS r", [
        T,
        JSON.stringify({ direcionamento_regras: regras, direcionamento_leitura: leitura }),
        JSON.stringify({ direcionamento_regras: [], direcionamento_leitura: {} }),
      ]);
      expect(r.r.gravadas).toEqual(["direcionamento_leitura", "direcionamento_regras"]);
      expect((await linha(c)).regras).toEqual(regras);
      // o motor (lib TS) lê as 4 regras sem descartar nenhuma, com a pausada marcada
      const norm = normalizarRegras(regras);
      expect(norm.map((x) => x.tipo)).toEqual(["minimo", "proporcao", "umportam", "cresce"]);
      expect(norm.map((x) => x.lojas)).toEqual(esperadas(l).map((x) => x.lojas));
      expect(norm.map((x) => !!x.pausada)).toEqual([false, false, false, true]);
      expect(normalizarLeitura(leitura)).toEqual(LEITURA);
    });
  });

  it("IDEMPOTENTE: reaplicar com a coluna preenchida é no-op (não duplica); coluna editada nunca é sobrescrita", async () => {
    await withTx(async (c) => {
      const l = await cenario(c);
      await c.query(SEED);
      await c.query(SEED);
      await c.query(SEED);
      expect((await linha(c)).regras).toEqual(esperadas(l)); // 4, não 12
      // a loja editou (como o 1º Salvar do drawer: regras reescritas do zero, ativo→pausada, com ids etc.)
      const editadas = [{ id: "r1", tipo: "minimo", lojas: [l.ecom], params: { min: 10 } }];
      const leituraEditada = { margem: 5, limiar: 0.1, opcao4x: false };
      await c.query("UPDATE public.tenant_config SET direcionamento_regras = $2::jsonb, direcionamento_leitura = $3::jsonb WHERE tenant_id = $1", [
        T,
        JSON.stringify(editadas),
        JSON.stringify(leituraEditada),
      ]);
      await c.query(SEED);
      const depois = await linha(c);
      expect(depois.regras).toEqual(editadas);
      expect(depois.leitura).toEqual(leituraEditada);
    });
  });

  it("colunas independentes: regras vazias + leitura já preenchida grava só as regras (e vice-versa)", async () => {
    await withTx(async (c) => {
      const l = await cenario(c);
      await c.query("UPDATE public.tenant_config SET direcionamento_leitura = '{\"margem\": 1}'::jsonb WHERE tenant_id = $1", [T]);
      await c.query(SEED);
      let s = await linha(c);
      expect(s.leitura).toEqual({ margem: 1 });
      expect(s.regras).toEqual(esperadas(l));
      await c.query("UPDATE public.tenant_config SET direcionamento_regras = '[]'::jsonb, direcionamento_leitura = '{}'::jsonb WHERE tenant_id = $1", [T]);
      await c.query(
        "UPDATE public.tenant_config SET direcionamento_regras = $2::jsonb WHERE tenant_id = $1",
        [T, JSON.stringify([{ tipo: "central", lojas: [] }])],
      );
      await c.query(SEED);
      s = await linha(c);
      expect(s.regras).toEqual([{ tipo: "central", lojas: [] }]);
      expect(s.leitura).toEqual(LEITURA);
    });
  });

  it("loja nomeada ausente: a regra que a cita é PULADA sem erro (sem Belo Horizonte → sem Belo Horizonte+Morumbi; a ordem das demais se mantém)", async () => {
    await withTx(async (c) => {
      const l = await cenario(c, { bh: false });
      await c.query(SEED);
      const { regras, leitura } = await linha(c);
      const e = esperadas({ ...l, bh: "x" });
      expect(regras).toEqual([e[0], e[1], e[3]]);
      expect(leitura).toEqual(LEITURA);
    });
  });

  it("loja nomeada ambígua (2 'Moema' ativas, nenhuma de nome exato) é tratada como ausente; inativa não conta", async () => {
    await withTx(async (c) => {
      const l = await cenario(c);
      await c.query("INSERT INTO public.lojas_direcionamento (tenant_id, nome) VALUES ($1, 'Moema Shopping')", [T]);
      await c.query("INSERT INTO public.lojas_direcionamento (tenant_id, nome, ativo) VALUES ($1, 'Atacado SP', false)", [T]);
      await c.query(SEED);
      const e = esperadas(l);
      expect((await linha(c)).regras).toEqual([e[0], e[2], e[3]]); // Moema ambígua → pulada; Atacado segue (exato)
    });
  });

  it("nome exato vence a palavra solta ('Moema' exata + 'Loja Moema' → a exata)", async () => {
    await withTx(async (c) => {
      const l = await cenario(c);
      const exata = (
        await um<{ id: string }>(c, "INSERT INTO public.lojas_direcionamento (tenant_id, nome) VALUES ($1, 'Moema') RETURNING id", [T])
      ).id;
      await c.query(SEED);
      const e = esperadas(l);
      expect((await linha(c)).regras[1]).toEqual({ ...e[1], lojas: [exata] });
    });
  });

  it("sem a loja principal (E-commerce): nenhuma regra é gravada, mas a leitura entra", async () => {
    await withTx(async (c) => {
      await cenario(c);
      await c.query("UPDATE public.lojas_direcionamento SET nome = 'Outra' WHERE tenant_id = $1 AND nome = 'E-commerce'", [T]);
      await c.query(SEED);
      const { regras, leitura } = await linha(c);
      expect(regras).toEqual([]);
      expect(leitura).toEqual(LEITURA);
    });
  });

  it("sem nenhuma 'Ave Rara' no banco: no-op sem erro; 2 'Ave Rara': recusa (P0001); só mexe na Ave Rara", async () => {
    await withTx(async (c) => {
      await cenario(c);
      const outra = await um<{ r: any }>(
        c,
        "SELECT to_jsonb(tc) - 'id' - 'created_at' AS r FROM public.tenant_config tc WHERE tc.tenant_id = (SELECT id FROM public.tenants WHERE nome LIKE '%(lado)' LIMIT 1)",
      );
      await c.query("UPDATE public.tenants SET nome = 'Outra Loja' WHERE id = $1", [T]);
      await c.query(SEED); // nenhuma Ave Rara ativa na txn (a real está '(lado)') → no-op
      expect((await linha(c)).regras).toEqual([]);
      const aposOutra = await um<{ r: any }>(
        c,
        "SELECT to_jsonb(tc) - 'id' - 'created_at' AS r FROM public.tenant_config tc WHERE tc.tenant_id = (SELECT id FROM public.tenants WHERE nome LIKE '%(lado)' LIMIT 1)",
      );
      expect(aposOutra.r).toEqual(outra.r);
      // 2 com o mesmo nome → recusa
      await c.query("UPDATE public.tenants SET nome = 'Ave Rara' WHERE id = $1 OR nome LIKE '%(lado)'", [T]);
      await c.query("SAVEPOINT s");
      await expect(c.query(SEED)).rejects.toMatchObject({ code: "P0001" });
      await c.query("ROLLBACK TO SAVEPOINT s");
    });
  });

  it("inverso: volta a '[]'/'{}' SÓ se ainda for exatamente o que o seed gravou (editada = não mexe); reaplicar o inverso é no-op", async () => {
    await withTx(async (c) => {
      const l = await cenario(c);
      await c.query(SEED);
      await c.query(DOWN);
      let s = await linha(c);
      expect(s.regras).toEqual([]);
      expect(s.leitura).toEqual({});
      await c.query(DOWN); // 2ª vez: no-op
      expect((await linha(c)).regras).toEqual([]);
      // editada → o inverso não toca
      await c.query(SEED);
      const editadas = [{ tipo: "minimo", lojas: [l.ecom], params: { min: 9 } }];
      await c.query("UPDATE public.tenant_config SET direcionamento_regras = $2::jsonb, direcionamento_leitura = $3::jsonb WHERE tenant_id = $1", [
        T,
        JSON.stringify(editadas),
        JSON.stringify({ margem: 4, limiar: 0.08, opcao4x: true }),
      ]);
      await c.query(DOWN);
      s = await linha(c);
      expect(s.regras).toEqual(editadas);
      expect(s.leitura).toEqual({ margem: 4, limiar: 0.08, opcao4x: true });
    });
  });

  it("o arquivo da migration não usa id/ativo como guarda e só toca tenant_config (sem DDL)", () => {
    const corpo = SEED_SQL.split("\n").filter((x) => !x.trimStart().startsWith("--")).join("\n");
    expect(corpo).not.toMatch(/\b(CREATE|ALTER|DROP)\b/i);
    expect(corpo).not.toMatch(/'ativo'|"ativo"|'id'/);
    expect(corpo).toMatch(/direcionamento_regras = '\[\]'::jsonb/);
  });
});
