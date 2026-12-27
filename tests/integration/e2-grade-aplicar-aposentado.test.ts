/**
 * E2 (grade do Produto Acabado/Importado <-> card em mao dupla, Deploy E parte d) - Tarefa 5: o "Aplicar ao modelo" do Produto Acabado e APOSENTADO no banco (`20261231999750_e2_aplicar_aposentado.sql`).
 * Antes, `aplicar_produto_ao_modelo` APAGAVA e refazia a grade do card a partir do produto, sem olhar pedido (OC) nem Explosao. Agora o espelho e automatico (999720, 999730 e 999740)
 * e o nucleo so recusa: P0001 'aplicar_ao_modelo_aposentado' para qualquer usuario (super admin inclusive). O wrapper NAO muda: os portoes de hoje (modulo ligado, permissao de pagina, login) vem antes.
 * Tudo na transacao do teste (BEGIN...ROLLBACK, copia local); o teste aplica a cadeia dentro da txn (idempotente), nunca depende de a 750 estar persistida.
 */
import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { hasDb, withTx, ehBancoLocal, comoUsuario, USER_TESTE } from "./db";
import { T, aplicaE2, aplicarAoModeloAposentado, criaGrupo, criaOc, criaProduto, jwt, md5Fn, tenta, MD5_750_ANTES, MD5_750_DEPOIS, type CardProduto } from "./e2-grade-helpers";

const RODA = hasDb && ehBancoLocal();
const CORE = "public._aplicar_produto_ao_modelo_core(uuid)";
const WRAPPER = "public.aplicar_produto_ao_modelo(uuid)";
const DEPOIS = MD5_750_DEPOIS[CORE];
const APOSENTADO = /aplicar_ao_modelo_aposentado/;

const ida = async (c: Client) => {
  await aplicaE2(c, "999720", "ida");
  await aplicaE2(c, "999730", "ida");
  await aplicaE2(c, "999740", "ida");
  await aplicaE2(c, "999750", "ida");
};

/** modulo do Produto Acabado ligado na Loja Teste + 1 usuario COMUM (so edita a pagina do Produto Acabado) + 1 usuario sem permissao nenhuma */
async function palco(c: Client): Promise<{ comum: string; semPerm: string }> {
  await jwt(c, null);
  await c.query(
    `INSERT INTO public.tenant_config (tenant_id, modules) VALUES ($1, '{"criacao":true,"otb":true,"produto_acabado":true}'::jsonb)
     ON CONFLICT (tenant_id) DO UPDATE SET modules = tenant_config.modules || '{"criacao":true,"otb":true,"produto_acabado":true}'::jsonb`,
    [T],
  );
  const mk = async (nome: string, pagina: string | null): Promise<string> => {
    const u = randomUUID();
    await c.query("INSERT INTO auth.users (id, email) VALUES ($1, $2)", [u, `${u}@e2g.teste`]);
    await c.query("INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, $4, 'user')", [u, T, `${u}@e2g.teste`, nome]);
    if (pagina) await c.query("INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, $3, true, true)", [u, T, pagina]);
    return u;
  };
  return { comum: await mk("E2G aplicar comum", "criacao_produto_acabado"), semPerm: await mk("E2G aplicar sem perm", null) };
}

/** Card com a grade de HOJE (1 cor: P 5 / M 5, Programada igual) e o produto com OUTRAS cores (60 e 40): o "Aplicar ao modelo" antigo trocaria a grade do card pela do produto. Escrita direta (sem JWT). */
async function cardComGrade(c: Client, fam: "pa" | "pi" = "pa"): Promise<CardProduto> {
  await jwt(c, null);
  const p = await criaProduto(c, { fam, grupo: await criaGrupo(c), proporcao: { P: 1, M: 1 }, qtds: [60, 40] });
  await c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total, grades_programada) VALUES ($1, 0, $2::jsonb, 10, $2::jsonb)", [p.card, JSON.stringify({ P: 5, M: 5 })]);
  return p;
}

/** a foto do que a antiga rotina mexia (+ a Auditoria da loja) */
async function foto(c: Client, p: CardProduto): Promise<string> {
  const g = (await c.query("SELECT variante_numero, grades, grade_total, grades_programada FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY variante_numero", [p.card])).rows;
  const m = (await c.query("SELECT rev, lacrado, custo_fechado_em FROM public.modelos WHERE id = $1", [p.card])).rows;
  const v = (await c.query(`SELECT ordem, qtd FROM public.${p.fam === "pa" ? "produto_acabado_variantes" : "produto_importado_variantes"} WHERE ${p.fam === "pa" ? "produto_acabado_id" : "produto_importado_id"} = $1 ORDER BY ordem`, [p.produto])).rows;
  const a = (await c.query("SELECT count(*)::int AS n FROM public.audit_log WHERE tenant_id = $1", [T])).rows[0].n;
  return JSON.stringify({ g, m, v, a });
}

const aplica = (c: Client, produto: string) => tenta(c, () => c.query("SELECT public.aplicar_produto_ao_modelo($1::uuid)", [produto]));

describe.skipIf(!RODA)("e2-grade-aplicar-aposentado (999750) - Aplicar ao modelo aposentado no banco", () => {
  it("usuario comum e super admin: recusa P0001 'aplicar_ao_modelo_aposentado' (ASCII); a grade do card, a Programada, o produto e a Auditoria ficam como estavam", async () => {
    await withTx(async (c) => {
      await ida(c);
      const { comum } = await palco(c);
      const p = await cardComGrade(c);
      await comoUsuario(c); // fixar a loja do super admin na txn ja grava 1 linha de Auditoria (troca de loja): conta-se DEPOIS dela, so o que a recusa faria
      await jwt(c, null);
      const antes = await foto(c, p);
      for (const quem of [comum, USER_TESTE]) {
        if (quem === USER_TESTE) await comoUsuario(c); // super admin: loja ativa fixada na Loja Teste dentro da txn
        else await jwt(c, quem);
        const e = await aplica(c, p.produto);
        expect(e, quem).not.toBeNull();
        expect(e!.code).toBe("P0001");
        expect(e!.message).toBe("aplicar_ao_modelo_aposentado");
        expect(/^[\x00-\x7F]*$/.test(e!.message)).toBe(true);
      }
      expect(await foto(c, p)).toBe(antes);
      // produto que nem existe: a recusa e a mesma (o nucleo nao olha mais o produto)
      await jwt(c, comum);
      expect((await aplica(c, randomUUID()))!.message).toBe("aplicar_ao_modelo_aposentado");
    });
  });

  for (const fam of ["pa", "pi"] as const) {
    for (const status of ["encomendado", "recebido"] as const) {
      it(`[${fam}] card comprado com OC ${status}: nada muda (grade do card, produto, OC, Auditoria)`, async () => {
        await withTx(async (c) => {
          await ida(c);
          const { comum } = await palco(c);
          const p = await cardComGrade(c, fam);
          await criaOc(c, p, status, `E2G-${randomUUID().slice(0, 6)}`);
          const antesOc = JSON.stringify((await c.query(`SELECT status FROM public.${fam === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens"} WHERE ${fam === "pa" ? "produto_acabado_id" : "produto_importado_id"} = $1`, [p.produto])).rows);
          const antes = await foto(c, p);
          await jwt(c, comum);
          // so o Produto Acabado tem o botao; a RPC recusa para qualquer produto (a familia importado nao tem tela, mas a recusa nao depende dela)
          expect((await aplica(c, p.produto))!.message).toBe("aplicar_ao_modelo_aposentado");
          await jwt(c, null);
          expect(await foto(c, p)).toBe(antes);
          expect(JSON.stringify((await c.query(`SELECT status FROM public.${fam === "pa" ? "ocs_p_acabado_itens" : "ocs_importado_itens"} WHERE ${fam === "pa" ? "produto_acabado_id" : "produto_importado_id"} = $1`, [p.produto])).rows)).toBe(antesOc);
        });
      });
    }
  }

  it("o wrapper mantem os portoes de hoje: sem login e sem permissao de pagina recusam com a MESMA mensagem de antes (nunca a de aposentado); a 750 nao muda o wrapper nem a ACL", async () => {
    await withTx(async (c) => {
      await ida(c);
      const { semPerm } = await palco(c);
      const p = await cardComGrade(c);
      const wrapperDepois = await md5Fn(c, WRAPPER);
      const aclDepois = (await c.query("SELECT p.proacl::text AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [CORE])).rows[0].a;
      const portoes = async (): Promise<{ semLogin: string; semPerm: string }> => {
        await jwt(c, null);
        const a = await aplica(c, p.produto);
        await jwt(c, semPerm);
        const b = await aplica(c, p.produto);
        return { semLogin: `${a?.code}|${a?.message}`, semPerm: `${b?.code}|${b?.message}` };
      };
      const com750 = await portoes();
      for (const m of Object.values(com750)) {
        expect(m).not.toMatch(APOSENTADO);
        expect(m).not.toBe("undefined|undefined"); // recusou (nao passou em branco)
      }
      // o mesmo chamado com a 750 desfeita (nucleo antigo): as mesmas recusas
      await aplicaE2(c, "999750", "down");
      expect(await md5Fn(c, CORE)).toBe(MD5_750_ANTES);
      expect(await md5Fn(c, WRAPPER)).toBe(wrapperDepois); // o wrapper e o mesmo nas duas pontas
      expect(await portoes()).toEqual(com750);
      await aplicaE2(c, "999750", "ida");
      expect(await md5Fn(c, CORE)).toBe(DEPOIS);
      expect(await md5Fn(c, WRAPPER)).toBe(wrapperDepois);
      // ACL: o nucleo segue fechado (so postgres e service_role); o wrapper segue com EXECUTE para authenticated
      expect((await c.query("SELECT p.proacl::text AS a FROM pg_proc p WHERE p.oid = to_regprocedure($1)", [CORE])).rows[0].a).toBe(aclDepois);
      expect((await c.query("SELECT has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS e", [CORE])).rows[0].e).toBe(false);
      expect((await c.query("SELECT has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') AS e", [WRAPPER])).rows[0].e).toBe(true);
    });
  });

  it("controle (ver falhar): com a 750 desfeita o MESMO chamado refaz a grade do card a partir do produto; refeita a 750, recusa e a grade fica", async () => {
    await withTx(async (c) => {
      await ida(c);
      await palco(c);
      const p = await cardComGrade(c);
      await aplicaE2(c, "999750", "down"); // nucleo antigo
      expect(await aplicarAoModeloAposentado(c)).toBe(false);
      await comoUsuario(c);
      expect(await aplica(c, p.produto)).toBeNull(); // antes: passava
      await jwt(c, null);
      const refeita = (await c.query("SELECT variante_numero FROM public.modelo_grades WHERE modelo_id = $1 ORDER BY 1", [p.card])).rows.map((r) => r.variante_numero);
      expect(refeita).toEqual([0, 1]); // 2 cores do produto: a grade do card foi apagada e refeita
      await aplicaE2(c, "999750", "ida");
      expect(await aplicarAoModeloAposentado(c)).toBe(true);
      const depois = await foto(c, p);
      await comoUsuario(c);
      expect((await aplica(c, p.produto))!.message).toBe("aplicar_ao_modelo_aposentado");
      await jwt(c, null);
      expect(await foto(c, p)).toBe(depois);
    });
  });

  it("ida e volta: ida 2x igual (idempotente), `_down` devolve o md5 de antes, nao ha `_down_drop`; guardas recusam texto desconhecido (ida e volta) e a base ausente", async () => {
    await withTx(async (c) => {
      await ida(c);
      expect(await md5Fn(c, CORE)).toBe(DEPOIS);
      await aplicaE2(c, "999750", "ida");
      expect(await md5Fn(c, CORE)).toBe(DEPOIS);
      await aplicaE2(c, "999750", "down");
      expect(await md5Fn(c, CORE)).toBe(MD5_750_ANTES);
      await aplicaE2(c, "999750", "down"); // a volta tambem aceita o texto de antes
      expect(await md5Fn(c, CORE)).toBe(MD5_750_ANTES);
      expect(await aplicarAoModeloAposentado(c)).toBe(false);
      // texto desconhecido no nucleo (outra frente mexeu): ida e volta recusam e nada muda
      await c.query(`CREATE OR REPLACE FUNCTION public._aplicar_produto_ao_modelo_core(_produto_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN; END $f$`);
      const outro = await md5Fn(c, CORE);
      expect((await tenta(c, () => aplicaE2(c, "999750", "ida")))?.message).toMatch(/e2g9975_fn/);
      expect((await tenta(c, () => aplicaE2(c, "999750", "down")))?.message).toMatch(/e2g9975_down/);
      expect(await md5Fn(c, CORE)).toBe(outro);
      // a base (999710..999740) tem de estar no texto esperado: sem a 740 desfeita o guarda recusa
      await c.query(`CREATE OR REPLACE FUNCTION public._aplicar_produto_ao_modelo_core(_produto_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$ BEGIN RETURN; END $f$`);
      await c.query(`DROP FUNCTION public._grade_comprado_oc_para_produto(text, uuid, text, boolean)`);
      expect((await tenta(c, () => aplicaE2(c, "999750", "ida")))?.message).toMatch(/e2g9975_dep/);
    });
  });
});
