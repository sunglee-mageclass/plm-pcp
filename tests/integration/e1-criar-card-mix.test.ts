// [Debugger O-6 · Deploy A] "Criar cards"/"Criar vaga vazia" do Plan. Tecido: a vaga reservada numa FAMÍLIA (colecao_mixes) vira card NA MESMA família. O servidor herda `modelos.mix_id` do `_slot->>'mix_id'` do payload
// (`_plan_tecido_criar_card_core`, decisão 9); o payload sai da tela por `slotParaCriarCard` (o MESMO helper dos 2 pontos da tela). Aqui o helper alimenta o core de verdade: a vaga com família → o card nasce nela e a
// família passa a ter o card. SÓ na cópia local, em txn revertida (withTx); não aplica migration nenhuma (a 176000 já está viva na cópia).
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, withTx, um, semJwt, TENANT_TESTE } from "./db";
import { slotParaCriarCard } from "@/lib/plan-tecido/salvar-cards";
import type { PtSlot } from "@/lib/plan-tecido/types";

const RODA = hasDb && ehBancoLocal();
const T = TENANT_TESTE;

describe.skipIf(!RODA)("O-6 — o card criado a partir da vaga nasce na família (mix) que a vaga reservou", () => {
  it("o payload da tela (`slotParaCriarCard`) leva o `mix_id` da vaga: o card nasce com `modelos.mix_id` = o da vaga, nos dois pontos (lote e vaga vazia), e a vaga fica ligada ao card", async () => {
    await withTx(async (c) => {
      await semJwt(c, async () => {
        const id = async (sql: string, p: unknown[]) => (await um<{ id: string }>(c, sql, p)).id;
        const col = await id(`INSERT INTO public.colecoes (tenant_id, nome) VALUES ($1, 'ITEST-O6 col') RETURNING id`, [T]);
        const plan = await id(`INSERT INTO public.plan_tecido (tenant_id, colecao_id) VALUES ($1, $2) RETURNING id`, [T, col]);
        const sub = await id(`INSERT INTO public.plan_tecido_subcolecoes (tenant_id, plan_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, plan]);
        const lin = await id(`INSERT INTO public.plan_tecido_linhas (tenant_id, sub_id, ordem) VALUES ($1, $2, 1) RETURNING id`, [T, sub]);
        const mix = await id(`INSERT INTO public.colecao_mixes (tenant_id, colecao_id, nome) VALUES ($1, $2, 'ITEST-O6 familia') RETURNING id`, [T, col]);
        const s1 = await id(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, mix_id) VALUES ($1, $2, 0, 'Vaga na familia', $3) RETURNING id`, [T, lin, mix]);
        const s2 = await id(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome, mix_id) VALUES ($1, $2, 1, 'Vaga vazia na familia', $3) RETURNING id`, [T, lin, mix]);
        const s3 = await id(`INSERT INTO public.plan_tecido_slots (tenant_id, linha_ref_id, slot_index, nome) VALUES ($1, $2, 2, 'Vaga sem familia') RETURNING id`, [T, lin]);
        const vaga = (idv: string, nome: string, mix_id: string | null): PtSlot => ({ id: idv, modelo_id: null, nome, mix_id, materiais: [] });

        // "Criar cards" em lote (1 vaga na família + 1 sem família) — o payload é exatamente o que a tela monta
        const lote = [slotParaCriarCard(vaga(s1, "Vaga na familia", mix), null, { materiais: [] }), slotParaCriarCard(vaga(s3, "Vaga sem familia", null), null, { materiais: [] })];
        const r = (await um<{ r: { slot_id: string; modelo_id: string }[] }>(c, "SELECT public._plan_tecido_criar_cards_core($1, $2, $3::jsonb) AS r", [T, col, JSON.stringify(lote)])).r;
        const card = (slot: string) => r.find((x) => x.slot_id === slot)!.modelo_id;
        const mixDe = async (m: string) => (await um<{ m: string | null }>(c, "SELECT mix_id AS m FROM public.modelos WHERE id = $1", [m])).m;
        expect(await mixDe(card(s1))).toBe(mix);
        expect(await mixDe(card(s3))).toBeNull(); // a vaga sem família continua sem família

        // "Criar vaga vazia" (o 2º ponto da tela)
        const vazio = (await um<{ r: { slot_id: string; modelo_id: string }[] }>(c, "SELECT public._plan_tecido_criar_cards_core($1, $2, $3::jsonb) AS r", [T, col, JSON.stringify([slotParaCriarCard(vaga(s2, "Vaga vazia na familia", mix), null, { materiais: [], vazio: true })])])).r;
        expect(await mixDe(vazio[0].modelo_id)).toBe(mix);

        // a família passou a ter os 2 cards e as vagas ficam ligadas a eles
        expect((await um<{ n: number }>(c, "SELECT count(*)::int AS n FROM public.modelos WHERE mix_id = $1", [mix])).n).toBe(2);
        const lig = await um<{ a: string | null; b: string | null }>(c, "SELECT (SELECT modelo_id FROM public.plan_tecido_slots WHERE id = $1) AS a, (SELECT modelo_id FROM public.plan_tecido_slots WHERE id = $2) AS b", [s1, s2]);
        expect(lig).toEqual({ a: card(s1), b: vazio[0].modelo_id });
      });
    });
  });
});
