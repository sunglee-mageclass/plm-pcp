// Prova pontual (bug da prévia 04/dez): com custo FECHADO, o Salvar do Sheet (salvar_card_planejamento com _mo)
// grava a M.O.? Deve dar 42501 custo_fechado. Roda sobre a cópia JÁ no estado "topo" (frente aplicada) — NÃO
// reaplica migrations. Tudo em txn revertida (withTx). Semeia COMO USUÁRIO (tenant ativo); fecha o custo via semJwt.
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, ehBancoLocal, withTx, comoUsuario, semJwt, um, TENANT_TESTE, USER_TESTE } from "./db";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;

async function frenteAplicada(c: Client): Promise<boolean> {
  const r = await um<{ n: number }>(c, `SELECT count(*)::int n FROM information_schema.columns WHERE table_name='modelos' AND column_name='custo_fechado_em'`);
  return r.n === 1;
}

// Semeia um card interno com 1 linha de M.O., COMO USUÁRIO (tenant ativo — o gatilho de rollup da M.O. exige tenant).
async function seedCardComMO(c: Client): Promise<{ mid: string; cat: string | null; rev: number }> {
  await comoUsuario(c, USER_TESTE);
  await c.query(`INSERT INTO public.user_permissions (user_id,tenant_id,pagina,pode_ver,pode_editar)
    VALUES ($1,$2,'criacao_planejamento',true,true),($1,$2,'criacao_planejamento:custos',true,true),($1,$2,'criacao_desenvolvimento',true,true)
    ON CONFLICT (user_id,pagina) DO UPDATE SET pode_ver=true,pode_editar=true`, [USER_TESTE, T]);
  const mid = (await um<{ id: string }>(c, `INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1,'MO teste prova','interno') RETURNING id`, [T])).id;
  const cat = (await um<{ id: string } | undefined>(c, `SELECT id FROM public.categorias_terceirizado WHERE tenant_id=$1 LIMIT 1`, [T]))?.id ?? null;
  await c.query(`INSERT INTO public.modelo_servico_mo (modelo_id, categoria_terceirizado_id, valor, aprovado) VALUES ($1,$2,10,null)`, [mid, cat]);
  const rev = (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id=$1`, [mid])).rev;
  return { mid, cat, rev };
}

describe.skipIf(!RODA)("fechamento — Salvar do Sheet (salvar_card_planejamento) + M.O. com custo fechado (bug prévia 04/dez)", () => {
  it("salvar_card_planejamento com _mo em card de CUSTO FECHADO = 42501 custo_fechado (servidor barra)", async () => {
    await withTx(async (c) => {
      if (!(await frenteAplicada(c))) { console.warn("[pulado] frente não aplicada na cópia"); return; }
      const { mid, cat } = await seedCardComMO(c);
      // fecha o custo COMO SISTEMA (semJwt: UPDATE não dispara gatilho de tenant)
      await semJwt(c, async () => {
        await c.query(`UPDATE public.modelos SET custo_fechado_em=now(), custo_fechado_por_nome='Teste' WHERE id=$1`, [mid]);
      });
      await comoUsuario(c, USER_TESTE);
      const rev = (await um<{ rev: number }>(c, `SELECT rev FROM public.modelos WHERE id=$1`, [mid])).rev;
      const mo = JSON.stringify([{ categoria_terceirizado_id: cat, valor: 99, aprovado: null }]);
      let code = "", msg = "";
      try {
        await c.query(`SELECT public.salvar_card_planejamento($1::uuid, NULL, $2::int, NULL, NULL, NULL, $3::jsonb, NULL, NULL, NULL)`, [mid, rev, mo]);
      } catch (e) {
        code = String((e as { code?: string }).code ?? "");
        msg = String((e as Error).message ?? "");
      }
      expect({ code, msg }).toEqual({ code: "42501", msg: "custo_fechado" });
    });
  });

  it("MESMO caminho com custo ABERTO: salvar_card_planejamento com _mo grava (controle negativo)", async () => {
    await withTx(async (c) => {
      if (!(await frenteAplicada(c))) return;
      const { mid, cat, rev } = await seedCardComMO(c); // custo ABERTO
      const mo = JSON.stringify([{ categoria_terceirizado_id: cat, valor: 99, aprovado: null }]);
      await c.query(`SELECT public.salvar_card_planejamento($1::uuid, NULL, $2::int, NULL, NULL, NULL, $3::jsonb, NULL, NULL, NULL)`, [mid, rev, mo]);
      const v = (await um<{ valor: number }>(c, `SELECT valor FROM public.modelo_servico_mo WHERE modelo_id=$1 LIMIT 1`, [mid])).valor;
      expect(Number(v)).toBe(99);
    });
  });
});
