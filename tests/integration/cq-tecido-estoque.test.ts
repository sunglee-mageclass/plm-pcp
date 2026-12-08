// CQ do tecido em 3 niveis (OK / Pendente / Alerta) — Task 2: o `_estoque_tecido_core` ganha 3 colunas de bucket em
// METROS (recebido_cq_ok_m / _pendente_m / _alerta_m) e o wrapper `estoque_tecido()` as repassa.
// Anti-drift SQL x TS: os 17 casos da fixture (tests/fixtures/cq-tecido-estado-casos.ts, a MESMA do teste unit da regra
// pura em src/lib/cq-tecido-estado.ts) sao semeados como itens de OC reais e cada bucket tem de bater com o `esperado`.
// Invariante: ok + pendente + alerta = recebido_m por variante (acrescimo PURO: fisico/previsto/recebido_m/baixa/reservado/
// prev_receb_m ficam intactos). Cada teste roda em BEGIN..ROLLBACK (nada grava). Rodar SO na copia local (DATABASE_URL local).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { hasDb, withTx, comoUsuario, um, TENANT_TESTE } from "./db";
import { CASOS_CQ_TECIDO_ESTADO } from "../fixtures/cq-tecido-estado-casos";

type Linha = {
  recebido_m: number; fisico: number; previsto: number; baixa: number; reservado: number; prev_receb_m: number;
  ok: number; pendente: number; alerta: number;
};

async function fixtureArtigo(c: Client, nome: string, unidade: "metro" | "kg" = "metro", rendimento: number | null = null) {
  await comoUsuario(c);
  const art = (await um<{ id: string }>(
    c, `insert into artigos (tenant_id,nome,unidade_medida,rendimento) values ($1,$2,$3,$4) returning id`,
    [TENANT_TESTE, nome, unidade, rendimento])).id;
  const vari = (await um<{ id: string }>(
    c, `insert into variantes_tecido (tenant_id,artigo_id,nome_variante) values ($1,$2,$3) returning id`,
    [TENANT_TESTE, art, nome])).id;
  return { art, vari };
}

async function oc(c: Client, status: "recebido" | "encomendado", numero: string) {
  return (await um<{ id: string }>(
    c, `insert into ocs_tecido (tenant_id,status,numero_pedido,data_pedido,data_entrega) values ($1,$2,$3,current_date,current_date) returning id`,
    [TENANT_TESTE, status, numero])).id;
}

async function item(
  c: Client, ocId: string, art: string, vari: string,
  o: { pedida: number; recebida: number | null; cq_ok?: boolean; alerta?: string; cancelado?: boolean; substitui?: string | null },
) {
  return (await um<{ id: string }>(
    c, `insert into ocs_tecido_itens (oc_tecido_id,artigo_id,variante_tecido_id,quantidade_pedida,quantidade_recebida,
                                      cq_ok,cq_alerta_status,cancelado,substitui_item_id)
        values ($1,$2,$3,$4,$5,$6,$7::cq_alerta_status,$8,$9) returning id`,
    [ocId, art, vari, o.pedida, o.recebida, o.cq_ok ?? false, o.alerta ?? "sem_alerta", o.cancelado ?? false, o.substitui ?? null])).id;
}

async function core(c: Client, vari: string): Promise<Linha> {
  const r = await um<any>(c, `select * from public._estoque_tecido_core($1) where variante_tecido_id=$2`, [TENANT_TESTE, vari]);
  if (!r) throw new Error("variante fora do core");
  return {
    recebido_m: Number(r.recebido_m), fisico: Number(r.fisico), previsto: Number(r.previsto), baixa: Number(r.baixa),
    reservado: Number(r.reservado), prev_receb_m: Number(r.prev_receb_m),
    ok: Number(r.recebido_cq_ok_m), pendente: Number(r.recebido_cq_pendente_m), alerta: Number(r.recebido_cq_alerta_m),
  };
}

describe.skipIf(!hasDb)("CQ do tecido — 3 buckets no _estoque_tecido_core (anti-drift SQL x TS)", () => {
  it("os casos da fixture batem bucket a bucket (e o acrescimo nao mexe no resto)", async () => {
    await withTx(async (c) => {
      for (let i = 0; i < CASOS_CQ_TECIDO_ESTADO.length; i++) {
        const k = CASOS_CQ_TECIDO_ESTADO[i];
        const qtd = 10 + i; // quantidade distinta por caso: contaminacao entre buckets apareceria
        const f = await fixtureArtigo(c, `ITEST-CQE-${i}`);
        const ocId = await oc(c, k.item.recebido ? "recebido" : "encomendado", `ITEST-CQE-${i}`);
        await item(c, ocId, f.art, f.vari, {
          pedida: qtd, recebida: qtd, cq_ok: k.item.cq_ok, alerta: k.item.cq_alerta_status ?? "sem_alerta", cancelado: k.item.cancelado,
        });
        const r = await core(c, f.vari);
        const esperado = { ok: 0, pendente: 0, alerta: 0 };
        if (k.esperado) esperado[k.esperado] = qtd;
        expect({ nome: k.nome, ok: r.ok, pendente: r.pendente, alerta: r.alerta })
          .toEqual({ nome: k.nome, ...esperado });
        // invariante + acrescimo puro
        const recebidoNoCore = k.item.recebido && !k.item.cancelado ? qtd : 0;
        const aChegar = !k.item.recebido && !k.item.cancelado ? qtd : 0;
        expect(r.recebido_m).toBeCloseTo(recebidoNoCore, 6);
        expect(r.ok + r.pendente + r.alerta).toBeCloseTo(r.recebido_m, 6);
        expect(r.fisico).toBeCloseTo(recebidoNoCore, 6);
        expect(r.prev_receb_m).toBeCloseTo(aChegar, 6);
        expect(r.previsto).toBeCloseTo(recebidoNoCore + aChegar, 6);
        expect(r.baixa).toBe(0);
        expect(r.reservado).toBe(0);
      }
    });
  });

  it("varios itens na MESMA variante somam por estado (OC recebida + encomendada + cancelado fora)", async () => {
    await withTx(async (c) => {
      const f = await fixtureArtigo(c, "ITEST-CQE-MIX");
      const recOc = await oc(c, "recebido", "ITEST-CQE-MIX-R");
      const encOc = await oc(c, "encomendado", "ITEST-CQE-MIX-E");
      await item(c, recOc, f.art, f.vari, { pedida: 100, recebida: 100, cq_ok: true });
      await item(c, recOc, f.art, f.vari, { pedida: 50, recebida: 50, cq_ok: true, alerta: "estilo_ok" });
      await item(c, recOc, f.art, f.vari, { pedida: 30, recebida: 30 });                       // pendente
      await item(c, recOc, f.art, f.vari, { pedida: 20, recebida: 20, alerta: "trocado" });   // pendente (resolvido, cq_ok=false)
      await item(c, recOc, f.art, f.vari, { pedida: 7, recebida: 7, alerta: "alertado" });    // alerta
      await item(c, recOc, f.art, f.vari, { pedida: 3, recebida: 3, cq_ok: true, alerta: "troca_pendente" }); // alerta vence cq_ok
      await item(c, recOc, f.art, f.vari, { pedida: 999, recebida: 999, cq_ok: true, cancelado: true });      // fora
      await item(c, encOc, f.art, f.vari, { pedida: 500, recebida: null, cq_ok: true });                       // encomendada: fora dos buckets
      const r = await core(c, f.vari);
      expect(r.ok).toBeCloseTo(150, 6);
      expect(r.pendente).toBeCloseTo(50, 6);
      expect(r.alerta).toBeCloseTo(10, 6);
      expect(r.recebido_m).toBeCloseTo(210, 6);
      expect(r.ok + r.pendente + r.alerta).toBeCloseTo(r.recebido_m, 6);
      expect(r.prev_receb_m).toBeCloseTo(500, 6);
    });
  });

  it("kg converte para metros pelo rendimento (igual ao recebido) e reposicao de troca sem recebida vale 0", async () => {
    await withTx(async (c) => {
      const f = await fixtureArtigo(c, "ITEST-CQE-KG", "kg", 2.5);
      const recOc = await oc(c, "recebido", "ITEST-CQE-KG");
      const orig = await item(c, recOc, f.art, f.vari, { pedida: 10, recebida: 10, cq_ok: true });          // 25 m ok
      await item(c, recOc, f.art, f.vari, { pedida: 4, recebida: null });                                     // sem recebida: usa a pedida 4 kg = 10 m pendente
      await item(c, recOc, f.art, f.vari, { pedida: 8, recebida: null, substitui: orig });                    // reposicao sem recebida = 0
      await item(c, recOc, f.art, f.vari, { pedida: 2, recebida: 2, alerta: "alertado" });                    // 5 m alerta
      const r = await core(c, f.vari);
      expect(r.ok).toBeCloseTo(25, 6);
      expect(r.pendente).toBeCloseTo(10, 6);
      expect(r.alerta).toBeCloseTo(5, 6);
      expect(r.recebido_m).toBeCloseTo(40, 6);
      expect(r.ok + r.pendente + r.alerta).toBeCloseTo(r.recebido_m, 6);
    });
  });

  it("separacao de rolo e transferencia: o bucket da origem e liquido da separacao e a soma continua = recebido_m", async () => {
    await withTx(async (c) => {
      const f = await fixtureArtigo(c, "ITEST-CQE-ROLO");
      const recOc = await oc(c, "recebido", "ITEST-CQE-ROLO");
      const origem = await item(c, recOc, f.art, f.vari, { pedida: 100, recebida: 100, cq_ok: true });
      const antes = await core(c, f.vari);
      expect(antes.ok).toBeCloseTo(100, 6);
      await um(c, `select public._criar_rolo_core('ITEST-CQE-R1',$1::uuid,$2::jsonb,$3::uuid) id`,
        [f.art, JSON.stringify([{ variante_tecido_id: f.vari, metragem: 60 }]), origem]);
      const r = await core(c, f.vari);
      expect(r.recebido_m).toBeCloseTo(100, 6);                  // 40 que ficou na origem + 60 do rolo
      expect(r.ok).toBeCloseTo(40, 6);                           // origem (cq_ok) liquida da separacao
      expect(r.pendente).toBeCloseTo(60, 6);                     // item do rolo nasce sem cq_ok
      expect(r.alerta).toBeCloseTo(0, 6);
      expect(r.ok + r.pendente + r.alerta).toBeCloseTo(r.recebido_m, 6);
      expect(r.baixa).toBe(0);
    });
  });

  it("baixa de ajuste/corte nao mexe nos buckets (so o fisico)", async () => {
    await withTx(async (c) => {
      const f = await fixtureArtigo(c, "ITEST-CQE-BAIXA");
      const recOc = await oc(c, "recebido", "ITEST-CQE-BAIXA");
      const it = await item(c, recOc, f.art, f.vari, { pedida: 100, recebida: 100, cq_ok: true });
      await c.query(`insert into estoque_tecido_baixas (tenant_id,cad_id,oc_tecido_item_id,variante_tecido_id,quantidade,origem)
                     values ($1,null,$2,$3,30,'ajuste')`, [TENANT_TESTE, it, f.vari]);
      const r = await core(c, f.vari);
      expect(r.ok).toBeCloseTo(100, 6);
      expect(r.recebido_m).toBeCloseTo(100, 6);
      expect(r.baixa).toBeCloseTo(30, 6);
      expect(r.fisico).toBeCloseTo(70, 6);
    });
  });

  it("invariante em TODAS as variantes de TODAS as lojas da copia: ok + pendente + alerta = recebido_m", async () => {
    await withTx(async (c) => {
      const { rows } = await c.query(
        `select t.id as tenant_id, e.variante_tecido_id, e.recebido_m, e.recebido_cq_ok_m, e.recebido_cq_pendente_m, e.recebido_cq_alerta_m
           from tenants t cross join lateral public._estoque_tecido_core(t.id) e`);
      expect(rows.length).toBeGreaterThan(0);
      const ruins = rows.filter((r) =>
        Math.abs(Number(r.recebido_cq_ok_m) + Number(r.recebido_cq_pendente_m) + Number(r.recebido_cq_alerta_m) - Number(r.recebido_m)) > 1e-6);
      expect(ruins).toEqual([]);
    });
  });

  it("a RPC estoque_tecido() repassa as 3 colunas e bate com o core", async () => {
    await withTx(async (c) => {
      const f = await fixtureArtigo(c, "ITEST-CQE-RPC");
      const recOc = await oc(c, "recebido", "ITEST-CQE-RPC");
      await item(c, recOc, f.art, f.vari, { pedida: 40, recebida: 40, cq_ok: true });
      await item(c, recOc, f.art, f.vari, { pedida: 15, recebida: 15 });
      await item(c, recOc, f.art, f.vari, { pedida: 5, recebida: 5, alerta: "alertado" });
      const viaCore = await core(c, f.vari);
      const rpc = await um<any>(c, `select * from public.estoque_tecido() where variante_tecido_id=$1`, [f.vari]);
      expect(rpc).toBeTruthy();
      expect(Number(rpc.recebido_cq_ok_m)).toBeCloseTo(40, 6);
      expect(Number(rpc.recebido_cq_pendente_m)).toBeCloseTo(15, 6);
      expect(Number(rpc.recebido_cq_alerta_m)).toBeCloseTo(5, 6);
      expect(Number(rpc.recebido_m)).toBeCloseTo(viaCore.recebido_m, 6);
      expect(Number(rpc.fisico)).toBeCloseTo(viaCore.fisico, 6);
      expect(Number(rpc.previsto)).toBeCloseTo(viaCore.previsto, 6);
    });
  });

  it("ACL: o core segue SEM EXECUTE para PUBLIC/anon/authenticated; a RPC so para authenticated/service_role (inv. 9)", async () => {
    await withTx(async (c) => {
      const q = async (role: string, fn: string) =>
        (await um<{ ok: boolean }>(c, `select has_function_privilege($1, to_regprocedure($2), 'EXECUTE') ok`, [role, fn])).ok;
      const core = "public._estoque_tecido_core(uuid)";
      expect(await q("anon", core)).toBe(false);
      expect(await q("authenticated", core)).toBe(false);
      expect(await q("service_role", core)).toBe(true);
      const pub = await um<{ n: number }>(c, `select count(*)::int n from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                                              where p.oid = to_regprocedure($1) and a.grantee = 0`, [core]);
      expect(pub.n).toBe(0); // grantee 0 = PUBLIC
      expect(await q("anon", "public.estoque_tecido()")).toBe(false);
      expect(await q("authenticated", "public.estoque_tecido()")).toBe(true);
    });
  });
});
