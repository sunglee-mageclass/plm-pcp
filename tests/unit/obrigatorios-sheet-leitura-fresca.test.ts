/**
 * Campos obrigatórios em 2 níveis (Deploy E, revisão final, N6 e C) — as duas peças PURAS do Salvar do Sheet do card:
 *  • `precoEsvaziaCanal` (comum ao Produto Acabado e ao card comprado do Planejamento): o `_preco` que esvazia um canal faz a prévia NÃO decidir;
 *  • `previaDoCardComLeituraFresca`: antes de RECUSAR, relê o card (condições + posição, 1 ida, pela loja) e refaz a conta; leitura que falha = não decide.
 * O hook rodando (servidor falso) está em `obrigatorios-salvar-hook.test.ts`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ContextoObrig } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { previaDoCardComLeituraFresca, type ClienteFresco } from "@/lib/obrigatorios/leitura-fresca-card";
import { precoEsvaziaCanal } from "@/lib/obrigatorios/preco-esvazia";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";

describe("precoEsvaziaCanal (a função comum aos dois Sheets)", () => {
  it("aceita o `PrecoComprado` do card do Planejamento (tocar_* boolean) e o `PrecoPA`", () => {
    expect(precoEsvaziaCanal(null)).toBe(false);
    expect(precoEsvaziaCanal({ markup_varejo: 2 })).toBe(false);
    expect(precoEsvaziaCanal({ tocar_varejo: false, preco_varejo_fixo: null })).toBe(false);
    expect(precoEsvaziaCanal({ tocar_varejo: true, preco_varejo_fixo: 150 })).toBe(false);
    expect(precoEsvaziaCanal({ tocar_varejo: true, preco_varejo_fixo: null })).toBe(true);
    expect(precoEsvaziaCanal({ tocar_atacado: true, preco_atacado_fixo: 80, tocar_varejo: true })).toBe(true);
  });
  it("o Sheet do card sai da prévia (exigidos = null) quando o Salvar esvazia o preço, antes de qualquer conta", () => {
    const src = readFileSync("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts", "utf8");
    expect(src).toMatch(/const exigidosObrig = precoEsvaziaCanal\(montagemPreco\.preco\) \? null : exigidosDoCard\(ctxObrig\);/);
  });
});

const FLUXO = ["a", "b", "c", "d", "e"];
const kanbanCfg = lerKanbanAutoConfig({ kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {} });
const cfg = lerObrigConfig({ obrig_colunas: { proprio: { ncm_preenchido: "c" }, comprado: {} } }, ["ncm_preenchido"]);
const ctx = (o: Partial<ContextoObrig> = {}): ContextoObrig => ({
  pronto: true, erro: false, cfg, kanbanCfg, cond: { ncm_preenchido: false }, condProntas: true, tenantId: "t1",
  modelo: { origem: "interno", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false }, ...o,
});
const linha = (over: Record<string, unknown> = {}) => ({ id: "m1", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, origem: "interno", lancado: false, ...over });
function cliente(o: { conds?: unknown; modelos?: unknown[]; erro?: boolean } = {}) {
  const idas = { rpc: [] as Record<string, unknown>[], select: 0, tenant: [] as string[] };
  const c: ClienteFresco = {
    rpc: async (_n, args) => { idas.rpc.push(args); return o.erro ? { data: null, error: { code: "57014" } } : { data: o.conds ?? { m1: { ncm_preenchido: false } }, error: null }; },
    from: () => ({ select: () => ({ in: () => ({ eq: async (_c2, tenant) => { idas.select++; idas.tenant.push(tenant); return { data: o.modelos ?? [linha()], error: null }; } }) }) }),
  };
  return { c, idas };
}
// a conta do Salvar: faltam os exigidos cuja condição está falsa
const conta = (exigidos: string[], cond: Record<string, boolean>) => exigidos.filter((k) => cond[k] !== true);

describe("previaDoCardComLeituraFresca (o Sheet do card, antes de recusar)", () => {
  it("o card relido ainda exige e falta → devolve as faltas, UMA ida (condições de [id] + 1 SELECT pela loja)", async () => {
    const { c, idas } = cliente();
    const r = await previaDoCardComLeituraFresca({ cliente: c, ctx: ctx(), modeloId: "m1", conta });
    expect(r?.faltam).toEqual(["ncm_preenchido"]);
    expect(r?.exigidos).toEqual(["ncm_preenchido"]);
    expect(idas.rpc).toEqual([{ _ids: ["m1"] }]);
    expect(idas.select).toBe(1);
    expect(idas.tenant).toEqual(["t1"]);
  });
  it("a condição relida está cumprida (cache velho) → null (não recusa)", async () => {
    const { c } = cliente({ conds: { m1: { ncm_preenchido: true } } });
    expect(await previaDoCardComLeituraFresca({ cliente: c, ctx: ctx(), modeloId: "m1", conta })).toBeNull();
  });
  it("a posição relida está antes da coluna exigida → nada exigido agora → null", async () => {
    const { c } = cliente({ modelos: [linha({ status_desenvolvimento: "b" })] });
    expect(await previaDoCardComLeituraFresca({ cliente: c, ctx: ctx(), modeloId: "m1", conta })).toBeNull();
  });
  it("a posição relida vem do card, não do contexto: o contexto diz 'antes da coluna' e o card relido está nela → recusa", async () => {
    const { c } = cliente();
    const velho = ctx({ modelo: { origem: "interno", status_desenvolvimento: "b", status_planejamento: null, ordem_criacao_enviada: true, lancado: false } });
    expect((await previaDoCardComLeituraFresca({ cliente: c, ctx: velho, modeloId: "m1", conta }))?.faltam).toEqual(["ncm_preenchido"]);
  });
  it("leitura que falha, card fora da resposta ou contexto sem loja → null (não decide, o banco julga); sem `tenantId` nem faz a ida", async () => {
    expect(await previaDoCardComLeituraFresca({ cliente: cliente({ erro: true }).c, ctx: ctx(), modeloId: "m1", conta })).toBeNull();
    expect(await previaDoCardComLeituraFresca({ cliente: cliente({ modelos: [] }).c, ctx: ctx(), modeloId: "m1", conta })).toBeNull();
    const semLoja = cliente();
    expect(await previaDoCardComLeituraFresca({ cliente: semLoja.c, ctx: ctx({ tenantId: null }), modeloId: "m1", conta })).toBeNull();
    expect(semLoja.idas.rpc).toEqual([]);
    expect(semLoja.idas.select).toBe(0);
  });
  it("config ainda carregando ou com erro no contexto → null mesmo com o card relido exigindo (a releitura não passa por cima da regra 12)", async () => {
    expect(await previaDoCardComLeituraFresca({ cliente: cliente().c, ctx: ctx({ pronto: false }), modeloId: "m1", conta })).toBeNull();
    expect(await previaDoCardComLeituraFresca({ cliente: cliente().c, ctx: ctx({ erro: true }), modeloId: "m1", conta })).toBeNull();
  });
});
