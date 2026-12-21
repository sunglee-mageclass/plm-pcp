/**
 * Deploy D Item 0 — Códigos SKU automáticos de 2 caracteres (`empresas`, `cores_apelido`) + unicidade por loja
 * nos 3 cadastros (`empresas`, `cores_apelido`, `cores`) — migration `20261231920000`.
 * Roda SÓ na cópia/clone local em transações revertidas (`withTx`), nunca em produção.
 */
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { ehBancoLocal, hasDb, TENANT_TESTE as T, comoUsuario, semUsuario, um, withTx } from "./db";
import { aplicarArquivo } from "./mig-txn";
import {
  SKU_CODIGO2_TOTAL,
  codigoSku2PorIndice,
  gerarSequenciaCodigoSku2,
  proximoCodigoSku2,
} from "@/lib/codigo-sku-auto";

const RODA = hasDb && ehBancoLocal();

const MIG_92 = "supabase/migrations/20261231920000_codigos_sku_auto_2chars_unicidade.sql";
const DOWN_92 = "supabase/rollback/20261231920000_codigos_sku_auto_2chars_unicidade_down.sql";
const DROP_92 = "supabase/rollback/20261231920000_codigos_sku_auto_2chars_unicidade_down_drop.sql";

async function falha(
  c: Client,
  sql: string,
  params: unknown[] = [],
): Promise<{ code: string; message: string; detail: string }> {
  await c.query("SAVEPOINT cod92_f");
  try {
    await c.query(sql, params);
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT cod92_f");
    const er = e as { code?: string; message?: string; detail?: string };
    return {
      code: String(er.code ?? ""),
      message: String(er.message ?? ""),
      detail: String(er.detail ?? ""),
    };
  }
  await c.query("RELEASE SAVEPOINT cod92_f");
  throw new Error(`esperava erro e passou: ${sql}`);
}

async function tentaArq(c: Client, rel: string): Promise<string> {
  try {
    await aplicarArquivo(c, rel);
    return "PASSOU";
  } catch (e) {
    const er = e as { code?: string; message?: string };
    return `${er.code} ${er.message}`;
  } finally {
    await c.query("SET LOCAL lock_timeout = '3s'");
  }
}

async function garanteAplicada(c: Client): Promise<void> {
  const tem = (await um<{ ok: boolean }>(
    c,
    "SELECT to_regprocedure('public._sku_proximo_codigo2(text[])') IS NOT NULL AS ok",
  )).ok;
  if (!tem) await aplicarArquivo(c, MIG_92);
}

const novoId = async (c: Client, sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;

describe.skipIf(!RODA)("Deploy D Item 0 — Códigos SKU automáticos 2 chars + unicidade (20261231920000)", () => {
  it("anti-drift SQL ⇄ TS: todos os 1.296 índices, fronteiras das 4 faixas, fora de faixa e _sku_proximo_codigo2", async () => {
    await withTx(async (c) => {
      await garanteAplicada(c);
      await semUsuario(c);

      // Compara TODOS os 1.296 códigos SQL ⇄ TS
      const sqlTodos = (
        await c.query<{ i: number; cod: string | null }>(
          "SELECT i, public._sku_codigo2_por_indice(i) AS cod FROM generate_series(0, 1295) AS i ORDER BY i",
        )
      ).rows;
      const tsTodos = gerarSequenciaCodigoSku2();
      expect(sqlTodos).toHaveLength(SKU_CODIGO2_TOTAL);
      for (let i = 0; i < SKU_CODIGO2_TOTAL; i++) {
        expect(sqlTodos[i].cod, `indice ${i}`).toBe(tsTodos[i]);
        expect(sqlTodos[i].cod, `indice ${i}`).toBe(codigoSku2PorIndice(i));
      }

      // Fronteiras explícitas e fora de faixa
      for (const idx of [-1, 0, 99, 100, 109, 110, 359, 360, 385, 386, 1035, 1036, 1061, 1062, 1295, 1296]) {
        const r = await um<{ cod: string | null }>(c, "SELECT public._sku_codigo2_por_indice($1) AS cod", [idx]);
        expect(r.cod, `fronteira ${idx}`).toBe(codigoSku2PorIndice(idx));
      }
      expect((await um<{ cod: string | null }>(c, "SELECT public._sku_codigo2_por_indice(NULL) AS cod")).cod).toBeNull();

      // _sku_proximo_codigo2: vazio, pulando usados (incl. não normalizados e legado 3 chars), cruzando faixas e esgotado
      const casos: (string | null)[][] = [
        [],
        ["00", "01", "CAN", " a-0 "],
        tsTodos.slice(0, 100),
        tsTodos.slice(0, 360),
        tsTodos.slice(0, 1036),
        tsTodos.slice(0, 1295),
        tsTodos,
      ];
      for (const usados of casos) {
        const r = await um<{ p: string | null }>(c, "SELECT public._sku_proximo_codigo2($1::text[]) AS p", [usados]);
        expect(r.p).toBe(proximoCodigoSku2(usados));
      }
    });
  });

  it("empresas e cores_apelido: auto-geração pulando ocupados, teto 2 chars, legado 3 chars intacto e limpar no UPDATE", async () => {
    await withTx(async (c) => {
      await garanteAplicada(c);
      await comoUsuario(c);

      // --- 1) empresas: ocupa '00' manualmente; próximo auto-gerado pula para '01' e depois '02' ---
      const catF = await um<{ id: string }>(c, "SELECT id FROM public.categorias_fornecedor WHERE tenant_id = $1 LIMIT 1", [T]);
      const eManual = (
        await um<{ id: string }>(
          c,
          "SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[]) AS id",
          [JSON.stringify({ tipo: "material", nome_fantasia: "COD92 Manual 00", sigla_sku: " 0-0 " }), [catF.id]],
        )
      ).id;
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [eManual])).s).toBe("00");

      const eAuto1 = (
        await um<{ id: string }>(
          c,
          "SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[]) AS id",
          [JSON.stringify({ tipo: "material", nome_fantasia: "COD92 Auto 1", sigla_sku: "" }), [catF.id]],
        )
      ).id;
      const catS = await um<{ id: string }>(c, "SELECT id FROM public.categorias_terceirizado WHERE tenant_id = $1 LIMIT 1", [T]);
      const eAuto2 = (
        await um<{ id: string }>(
          c,
          "SELECT public.set_empresa_categorias($1::jsonb, $2::uuid[]) AS id",
          [JSON.stringify({ tipo: "servico", nome_fantasia: "COD92 Auto 2" }), [catS.id]],
        )
      ).id;
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [eAuto1])).s).toBe("01");
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [eAuto2])).s).toBe("02");

      // > 2 chars recusado no INSERT e no UPDATE que altera sigla_sku
      const errTamIns = await falha(
        c,
        "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'COD92 Long', 'ABC')",
        [T],
      );
      expect(errTamIns).toMatchObject({ code: "P0001", detail: "empresas" });
      expect(errTamIns.message).toMatch(/^codigo_sku_tam_max:/);

      const errTamUpd = await falha(c, "UPDATE public.empresas SET sigla_sku = 'XYZ' WHERE id = $1", [eAuto1]);
      expect(errTamUpd).toMatchObject({ code: "P0001", detail: "empresas" });
      expect(errTamUpd.message).toMatch(/^codigo_sku_tam_max:/);

      // UPDATE limpando sigla_sku explicitamente -> NULL (não regenera no UPDATE)
      await c.query("UPDATE public.empresas SET sigla_sku = '   ' WHERE id = $1", [eAuto1]);
      expect((await um<{ s: string | null }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [eAuto1])).s).toBeNull();

      // --- 2) cores_apelido: auto-geração pulando ocupados + legado 3 chars editável ---
      const corId = await novoId(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'COD92 Cor Base') RETURNING id", [T]);
      await c.query(
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'COD92 Ap 00', $2, '00', 'claro')",
        [T, corId],
      );
      const apAuto = await novoId(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, tonalidade) VALUES ($1, 'COD92 Ap Auto', $2, 'medio') RETURNING id",
        [T, corId],
      );
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.cores_apelido WHERE id = $1", [apAuto])).s).toBe("01");

      // > 2 chars recusado em cores_apelido no INSERT
      const errApTam = await falha(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'COD92 Ap Long', $2, 'CAN', 'escuro')",
        [T, corId],
      );
      expect(errApTam).toMatchObject({ code: "P0001", detail: "cores_apelido" });
      expect(errApTam.message).toMatch(/^codigo_sku_tam_max:/);

      // Legado real com 3 chars em cores_apelido (ex.: '054'): editar nome/tonalidade ou reenviar o mesmo '054' NÃO trava!
      await semUsuario(c);
      const leg = await c.query<{ id: string; sigla_sku: string }>(
        "SELECT id, sigla_sku FROM public.cores_apelido WHERE char_length(sigla_sku) > 2 LIMIT 1",
      );
      expect(leg.rows.length, "copia local precisa ter cor_apelido legada com >2 chars").toBeGreaterThan(0);
      const legRow = leg.rows[0];
      await c.query("UPDATE public.cores_apelido SET nome = nome || ' (edit)', tonalidade = 'medio' WHERE id = $1", [legRow.id]);
      await c.query("UPDATE public.cores_apelido SET sigla_sku = $1 WHERE id = $2", [legRow.sigla_sku, legRow.id]);
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.cores_apelido WHERE id = $1", [legRow.id])).s).toBe(legRow.sigla_sku);

      // Mas alterar o legado para OUTRO código de 3 chars falha!
      const errLegNovo3 = await falha(c, "UPDATE public.cores_apelido SET sigla_sku = 'ZZZ' WHERE id = $1", [legRow.id]);
      expect(errLegNovo3).toMatchObject({ code: "P0001", detail: "cores_apelido" });
      expect(errLegNovo3.message).toMatch(/^codigo_sku_tam_max:/);

      // E trocar o legado para 2 chars livre passa!
      await c.query("UPDATE public.cores_apelido SET sigla_sku = '9Z' WHERE id = $1", [legRow.id]);
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.cores_apelido WHERE id = $1", [legRow.id])).s).toBe("9Z");
    });
  });

  it("unicidade por loja nos 3 cadastros (mostrando quem usa) + isolamento multi-tenant + cor base manual", async () => {
    await withTx(async (c) => {
      await garanteAplicada(c);
      await semUsuario(c);

      const T2 = (
        await um<{ id: string }>(
          c,
          "SELECT id FROM public.tenants WHERE id <> $1 AND ativo = true ORDER BY id LIMIT 1",
          [T],
        )
      ).id;

      // 1) empresas: duplicado na mesma loja recusa com nome_fantasia; outra loja permite o mesmo código!
      await c.query(
        "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'Texsul Têxtil', 'A1')",
        [T],
      );
      const errEmpDup = await falha(
        c,
        "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'Outra Emp', 'a-1')",
        [T],
      );
      expect(errEmpDup).toMatchObject({
        code: "P0001",
        message: "codigo_sku_duplicado: A1 | Texsul Têxtil",
        detail: "empresas",
      });
      // Mesma sigla 'A1' na OUTRA loja (T2) -> permitido!
      const empOutraLoja = await novoId(
        c,
        "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'Emp Loja 2', 'A1') RETURNING id",
        [T2],
      );
      expect(empOutraLoja).toBeTruthy();

      // 2) cores_apelido: duplicado na mesma loja recusa com nome; outra loja permite!
      const corT1 = await novoId(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'COD92 Azul T1') RETURNING id", [T]);
      const corT2 = await novoId(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'COD92 Azul T2') RETURNING id", [T2]);
      await c.query(
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'Azul Bebê', $2, 'B2', 'claro')",
        [T, corT1],
      );
      const errApDup = await falha(
        c,
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'Outro Apelido', $2, 'b2', 'claro')",
        [T, corT1],
      );
      expect(errApDup).toMatchObject({
        code: "P0001",
        message: "codigo_sku_duplicado: B2 | Azul Bebê",
        detail: "cores_apelido",
      });
      // Mesma sigla 'B2' na outra loja (T2) -> permitido!
      await c.query(
        "INSERT INTO public.cores_apelido (tenant_id, nome, cor_base_id, sigla_sku, tonalidade) VALUES ($1, 'Ap Loja 2', $2, 'B2', 'claro')",
        [T2, corT2],
      );

      // 3) cores (Cor base): manual (NULL fica NULL, aceita > 2 chars), única por loja, livre em outra loja
      const corSem = await novoId(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'COD92 Sem Sigla') RETURNING id", [T]);
      expect((await um<{ s: string | null }>(c, "SELECT sigla_sku AS s FROM public.cores WHERE id = $1", [corSem])).s).toBeNull();

      await c.query("INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, 'Azul Marinho', 'AZMR')", [T]);
      const errCorDup = await falha(
        c,
        "INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, 'Outro Azul', 'az-mr')",
        [T],
      );
      expect(errCorDup).toMatchObject({
        code: "P0001",
        message: "codigo_sku_duplicado: AZMR | Azul Marinho",
        detail: "cores",
      });
      // UPDATE de cor existente para código duplicado também bloqueia
      const errCorUpdDup = await falha(c, "UPDATE public.cores SET sigla_sku = 'AZMR' WHERE id = $1", [corSem]);
      expect(errCorUpdDup).toMatchObject({
        code: "P0001",
        message: "codigo_sku_duplicado: AZMR | Azul Marinho",
        detail: "cores",
      });
      // Mesma sigla 'AZMR' na outra loja (T2) -> permitido!
      await c.query("INSERT INTO public.cores (tenant_id, nome, sigla_sku) VALUES ($1, 'Azul Loja 2', 'AZMR')", [T2]);
    });
  });

  it("ACLs + ida -> idempotência -> volta LIFO (_down, _down_drop) -> re-ida completa", async () => {
    await withTx(async (c) => {
      await garanteAplicada(c);
      await semUsuario(c);

      // ACLs: todas as 4 funções novas fechadas para anon/authenticated/PUBLIC
      for (const sig of [
        "public._sku_codigo2_por_indice(integer)",
        "public._sku_proximo_codigo2(text[])",
        "public.fn_sigla_sku_auto_2chars()",
        "public.fn_sigla_sku_unica_cor()",
      ]) {
        const acl = await um<{ anon: boolean; auth: boolean; svc: boolean }>(
          c,
          `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS anon,
                  has_function_privilege('authenticated', $1, 'EXECUTE') AS auth,
                  has_function_privilege('service_role', $1, 'EXECUTE') AS svc`,
          [sig],
        );
        expect(acl, sig).toEqual({ anon: false, auth: false, svc: true });
      }

      // Idempotência da ida
      expect(await tentaArq(c, MIG_92)).toBe("PASSOU");

      // Guarda: _down_drop recusa antes do _down
      expect(await tentaArq(c, DROP_92)).toMatch(/^P0001 sku_cod920_dd:/);

      // _down (FREIO sem trava de tabela) + idempotência
      expect(await tentaArq(c, DOWN_92)).toBe("PASSOU");
      expect(await tentaArq(c, DOWN_92)).toBe("PASSOU");

      // Com _down aplicado: INSERT sem sigla volta a ficar NULL e > 2 chars passa (normalizado por fn_sigla_sku_normaliza!)
      const empSem = await novoId(
        c,
        "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia) VALUES ($1, 'material', 'COD92 PosDown Sem') RETURNING id",
        [T],
      );
      expect((await um<{ s: string | null }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [empSem])).s).toBeNull();
      const empLong = await novoId(
        c,
        "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia, sigla_sku) VALUES ($1, 'material', 'COD92 PosDown Long', ' alfa-1 ') RETURNING id",
        [T],
      );
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [empLong])).s).toBe("ALFA1");

      // _down_drop + idempotência
      expect(await tentaArq(c, DROP_92)).toBe("PASSOU");
      expect(await tentaArq(c, DROP_92)).toBe("PASSOU");

      // Re-ida completa do zero
      expect(await tentaArq(c, MIG_92)).toBe("PASSOU");
      const empReida = await novoId(
        c,
        "INSERT INTO public.empresas (tenant_id, tipo, nome_fantasia) VALUES ($1, 'material', 'COD92 ReIda') RETURNING id",
        [T],
      );
      expect((await um<{ s: string }>(c, "SELECT sigla_sku AS s FROM public.empresas WHERE id = $1", [empReida])).s).toBe("00");
    });
  });
});
