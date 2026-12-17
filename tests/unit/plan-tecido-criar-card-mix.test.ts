// [Debugger O-6 · Deploy A] A vaga reservada numa FAMÍLIA (mix) perdia a família ao virar card por "Criar cards" / "Novo card": o servidor só herda `modelos.mix_id` quando o `_slots[i].mix_id` VEM no payload
// (`_plan_tecido_criar_card_core` lê `_slot->>'mix_id'`, decisão 9) e a tela nunca o mandava — pré-existente ao Deploy A (o 61º já montava o payload sem `mix_id`). O payload sai agora de UM lugar,
// `slotParaCriarCard`, usado pelos dois pontos da tela.
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { slotParaCriarCard, materiaisDoSlot } from "@/lib/plan-tecido/salvar-cards";
import type { PtSlot } from "@/lib/plan-tecido/types";

const MIX = "11111111-2222-4333-8444-555555555555";
const vaga = (extra: Partial<PtSlot> = {}): PtSlot => ({
  id: "s1", modelo_id: null, nome: "Vestido A", ref: "VE1", linha_id: "l1", categoria_id: "c1", preco_venda: 199, custo_simulado: { x: 1 }, referencia_paths: ["r.jpg"],
  tamanho_tipo: "numero", mix_id: MIX, materiais: [], ...extra,
});

describe("slotParaCriarCard — o payload do `plan_tecido_criar_cards`", () => {
  it("a vaga numa família manda o `mix_id` dela (o card nasce na mesma família); sem família = null", () => {
    expect(slotParaCriarCard(vaga(), "sub1", { materiais: [] }).mix_id).toBe(MIX);
    expect(slotParaCriarCard(vaga({ mix_id: null }), "sub1", { materiais: [] }).mix_id).toBeNull();
    expect(slotParaCriarCard(vaga({ mix_id: undefined }), "sub1", { materiais: [] }).mix_id).toBeNull();
  });

  it("o resto do payload do 'Criar cards' em lote segue igual ao de antes (nome/ref/linha/categoria/preço/simulado/referências/tamanho + materiais)", () => {
    const mats = materiaisDoSlot(vaga(), false);
    expect(slotParaCriarCard(vaga(), "sub1", { materiais: mats })).toEqual({
      nome: "Vestido A", ref: "VE1", slot_id: "s1", linha_id: "l1", categoria_id: "c1", subcolecao_id: "sub1", mix_id: MIX, preco_venda: 199,
      custo_terceirizados_previsto: 0, custo_simulado: { x: 1 }, referencia_paths: ["r.jpg"], materiais: mats, tamanho_tipo: "numero",
    });
  });

  it("'Criar vaga vazia' (vazio): nome/ref/categoria/preço nulos, sem materiais nem referências, mas a LINHA, o 'Tamanho em' e a FAMÍLIA da vaga vão", () => {
    expect(slotParaCriarCard(vaga(), "sub1", { materiais: [], vazio: true })).toEqual({
      nome: null, ref: null, slot_id: "s1", linha_id: "l1", categoria_id: null, subcolecao_id: "sub1", mix_id: MIX, preco_venda: null,
      custo_terceirizados_previsto: 0, custo_simulado: {}, referencia_paths: [], materiais: [], tamanho_tipo: "numero",
    });
  });

  it("fiação: os DOIS pontos da tela montam o `_slots` por `slotParaCriarCard` (nenhum literal sem `mix_id` sobrou)", () => {
    const f = readFileSync(process.cwd() + "/src/components/plan-tecido/PlanTecidoSheet.tsx", "utf8");
    expect(f).toContain("const _slots = itens.map(({ slot, subcolecaoId }) => slotParaCriarCard(slot, subcolecaoId, { materiais: materiaisDoSlot(slot, distribOn, sobraDoCriar) }));");
    expect(f).toContain("const _slots = [slotParaCriarCard(slot, subcolecaoId, { materiais: [], vazio: true })];");
    // todo `plan_tecido_criar_cards` da tela é alimentado por esse helper (2 chamadas, 2 `_slots` do helper)
    expect(f.split('supabase.rpc("plan_tecido_criar_cards"').length - 1).toBe(2);
    expect(f.split("slotParaCriarCard(").length - 1).toBe(2);
  });
});
