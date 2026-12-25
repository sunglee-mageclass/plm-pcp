/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II, correção) — a leitura FRESCA do card no Salvar do Acabado e do Importado (`@/lib/obrigatorios/leitura-fresca-card`).
 * Puro (cliente falso): UMA ida para o lote, falha = não decide, o que o card exige com a posição lida agora, e a ordem da conta (portão → leitura → conta).
 */
import { describe, expect, it, vi } from "vitest";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";
import {
  COLUNAS_POSICAO_FRESCA, criarLeitorFresco, exigidosDoProduto, lerFrescoDosCards, portaoDaPrevia, previaComLeituraFresca,
  type CardFresco, type ClienteFresco, type ConfigObrigProduto,
} from "@/lib/obrigatorios/leitura-fresca-card";

const FLUXO = ["a", "b", "c", "d", "e"];
const config = (colunas: Record<string, string>, over: Partial<ConfigObrigProduto> = {}): ConfigObrigProduto => ({
  pronto: true, erro: false, cfg: lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: colunas } }, Object.keys(colunas)),
  kanbanCfg: lerKanbanAutoConfig({ kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {} }),
  kanbanCfgPronta: true, ...over,
});
const card = (over: Record<string, unknown> = {}) => ({ modelo_id: "m1", modeloOrigem: "revenda", modeloStatusDev: "c", modeloStatusPlan: null, modeloOrdemEnviada: true, modeloLancado: false, ...over });
const POS = { origem: "revenda", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false };

/** Um cliente falso: `modelos` e as condições vêm de tabelas na mão do teste; anota as idas. */
function cliente(o: { conds?: Record<string, Record<string, boolean>>; modelos?: Record<string, unknown>[]; erroRpc?: boolean; erroSelect?: boolean; rpcLanca?: boolean } = {}) {
  const idas = { rpc: [] as Record<string, unknown>[], select: [] as { colunas: string; ids: readonly string[]; tenant: string }[] };
  const c: ClienteFresco = {
    rpc: async (_nome, args) => {
      idas.rpc.push(args);
      if (o.rpcLanca) throw new Error("rede");
      return o.erroRpc ? { data: null, error: { code: "57014" } } : { data: o.conds ?? {}, error: null };
    },
    from: () => ({ select: (colunas) => ({ in: (_c, ids) => ({ eq: async (_t, tenant) => { idas.select.push({ colunas, ids, tenant }); return o.erroSelect ? { data: null, error: { code: "57014" } } : { data: o.modelos ?? [], error: null }; } }) }) }),
  };
  return { c, idas };
}
const linha = (id: string, over: Record<string, unknown> = {}) => ({ id, status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, origem: "revenda", lancado: false, ...over });

describe("lerFrescoDosCards — UMA ida para todos os ids", () => {
  it("1 chamada das condições com TODOS os ids + 1 SELECT em modelos (5 colunas + id), filtrado pelos ids e pela loja; devolve condição e posição por card", async () => {
    const { c, idas } = cliente({ conds: { m1: { fornecedor_definido: true }, m2: { fornecedor_definido: false } }, modelos: [linha("m1"), linha("m2", { status_desenvolvimento: "d", lancado: true })] });
    const r = await lerFrescoDosCards(c, "t1", ["m1", "m2", "m1"]);
    expect(idas.rpc).toEqual([{ _ids: ["m1", "m2"] }]);
    expect(idas.select).toEqual([{ colunas: COLUNAS_POSICAO_FRESCA, ids: ["m1", "m2"], tenant: "t1" }]);
    expect(r).toEqual({
      m1: { cond: { fornecedor_definido: true }, posicao: POS },
      m2: { cond: { fornecedor_definido: false }, posicao: { ...POS, status_desenvolvimento: "d", lancado: true } },
    });
    for (const col of ["status_desenvolvimento", "status_planejamento", "ordem_criacao_enviada", "origem", "lancado"]) expect(COLUNAS_POSICAO_FRESCA).toContain(col);
  });
  it("erro de QUALQUER das duas leituras, exceção ou resposta ilegível = null (não decide); nunca `[]`/`{}` no lugar do erro", async () => {
    expect(await lerFrescoDosCards(cliente({ erroRpc: true, modelos: [linha("m1")] }).c, "t1", ["m1"])).toBeNull();
    expect(await lerFrescoDosCards(cliente({ erroSelect: true, conds: { m1: {} } }).c, "t1", ["m1"])).toBeNull();
    expect(await lerFrescoDosCards(cliente({ rpcLanca: true }).c, "t1", ["m1"])).toBeNull();
    expect(await lerFrescoDosCards(cliente({ conds: [] as any, modelos: [linha("m1")] }).c, "t1", ["m1"])).toBeNull();
  });
  it("loja desconhecida = null, sem ir ao servidor; lista vazia = {}, sem ir ao servidor", async () => {
    const { c, idas } = cliente({ conds: { m1: {} }, modelos: [linha("m1")] });
    expect(await lerFrescoDosCards(c, null, ["m1"])).toBeNull();
    expect(await lerFrescoDosCards(c, "t1", [])).toEqual({});
    expect(idas.rpc).toHaveLength(0);
  });
  it("card que não volta em UMA das duas leituras fica de fora (não decide por ele); o outro segue", async () => {
    const { c } = cliente({ conds: { m1: { x: true } }, modelos: [linha("m1"), linha("m2")] }); // m2 sem condição
    expect(Object.keys((await lerFrescoDosCards(c, "t1", ["m1", "m2"]))!)).toEqual(["m1"]);
    const outro = cliente({ conds: { m1: { x: true }, m2: { x: true } }, modelos: [linha("m1")] }); // m2 sem linha em modelos
    expect(Object.keys((await lerFrescoDosCards(outro.c, "t1", ["m1", "m2"]))!)).toEqual(["m1"]);
  });
  it("o SELECT é indexado pelo id da linha (o filtro é da consulta, a conferência é do código): linha de outro card é ignorada", async () => {
    const { c } = cliente({ conds: { m1: {}, intruso: {} }, modelos: [linha("m1"), linha("intruso")] });
    expect(Object.keys((await lerFrescoDosCards(c, "t1", ["m1"]))!)).toEqual(["m1"]);
  });
});

describe("criarLeitorFresco — os pedidos do mesmo instante saem numa ida só", () => {
  it("3 pedidos juntos = 1 chamada com os 3 ids; cada um recebe o SEU card", async () => {
    const { c, idas } = cliente({ conds: { m1: { a: true }, m2: { a: false }, m3: { a: true } }, modelos: [linha("m1"), linha("m2"), linha("m3")] });
    const ler = criarLeitorFresco(c, () => "t1");
    const [r1, r2, r3] = await Promise.all([ler("m1"), ler("m2"), ler("m3")]);
    expect(idas.rpc).toHaveLength(1);
    expect([...(idas.rpc[0]._ids as string[])].sort()).toEqual(["m1", "m2", "m3"]);
    expect([r1?.cond, r2?.cond, r3?.cond]).toEqual([{ a: true }, { a: false }, { a: true }]);
  });
  it("um pedido depois do outro (instantes diferentes) = uma ida para cada, e a loja é lida na hora da ida", async () => {
    const { c, idas } = cliente({ conds: { m1: {} }, modelos: [linha("m1")] });
    let loja: string | null = null;
    const ler = criarLeitorFresco(c, () => loja);
    expect(await ler("m1")).toBeNull(); // sem loja: não decide
    loja = "t9";
    expect(await ler("m1")).not.toBeNull();
    expect(idas.select.map((s) => s.tenant)).toEqual(["t9"]);
  });
  it("leitura que falha: todos os pedidos do instante recebem null (não decide)", async () => {
    const { c } = cliente({ erroRpc: true, modelos: [linha("m1"), linha("m2")] });
    const ler = criarLeitorFresco(c, () => "t1");
    expect(await Promise.all([ler("m1"), ler("m2")])).toEqual([null, null]);
  });
});

describe("exigidosDoProduto — o que o card exige, com a posição lida agora", () => {
  const cfg = config({ fornecedor_definido: "c", ncm_preenchido: "e" });
  it("sem card, sem origem, config ou condições não prontas = null (não decide)", () => {
    expect(exigidosDoProduto(cfg, card({ modelo_id: null }), {})).toBeNull();
    expect(exigidosDoProduto(cfg, card({ modeloOrigem: null }), {})).toBeNull();
    expect(exigidosDoProduto(config({ fornecedor_definido: "c" }, { kanbanCfgPronta: false }), card(), {})).toBeNull();
    expect(exigidosDoProduto(config({ fornecedor_definido: "c" }, { pronto: false }), card(), {})).toBeNull();
    expect(exigidosDoProduto(config({ fornecedor_definido: "c" }, { erro: true }), card(), {})).toBeNull();
    expect(exigidosDoProduto(cfg, card(), null)).toBeNull();
    expect(exigidosDoProduto(cfg, card(), undefined)).toBeNull();
  });
  it("usa a posição do embed quando não vem a fresca (o portão) e a FRESCA quando vem: mudou de coluna = conta a coluna nova", () => {
    expect(exigidosDoProduto(cfg, card({ modeloStatusDev: "c" }), {})).toEqual(["fornecedor_definido"]);
    expect(exigidosDoProduto(cfg, card({ modeloStatusDev: "c" }), {}, { ...POS, status_desenvolvimento: "e" })?.slice().sort()).toEqual(["fornecedor_definido", "ncm_preenchido"]);
    expect(exigidosDoProduto(cfg, card({ modeloStatusDev: "c" }), {}, { ...POS, status_desenvolvimento: "b" })).toEqual([]);
  });
  it("Reprovado no Planejamento (status_planejamento fresco) tira o card da posição: nada exigido", () => {
    expect(exigidosDoProduto(cfg, card(), {}, { ...POS, status_planejamento: "reprovado" })).toEqual([]);
  });
});

describe("portão + conta decisiva", () => {
  it("portaoDaPrevia: só passa com algo exigido pelo mapa E alguma unidade mudada", () => {
    expect(portaoDaPrevia(["fornecedor_definido"], ["pa:composicao"])).toBe(true);
    expect(portaoDaPrevia(["fornecedor_definido"], [])).toBe(false); // nada mudou: o veredito passa sem olhar a condição
    expect(portaoDaPrevia([], ["pa:composicao"])).toBe(false);
    expect(portaoDaPrevia(null, ["pa:composicao"])).toBe(false);
    expect(portaoDaPrevia(undefined, ["pa:composicao"])).toBe(false);
  });
  const fresco: CardFresco = { cond: { fornecedor_definido: false }, posicao: POS };
  it("devolve faltam + exigidos + cond (para o aviso ao vivo se refazer com eles)", async () => {
    const r = await previaComLeituraFresca({ lerFresco: async () => fresco, exigidosCom: () => ["fornecedor_definido"], conta: () => ["fornecedor_definido"] });
    expect(r).toEqual({ faltam: ["fornecedor_definido"], exigidos: ["fornecedor_definido"], cond: { fornecedor_definido: false } });
  });
  it("leitura que falhou = null; nada exigido na posição fresca = null (e a conta nem roda); conta sem faltas = null", async () => {
    const conta = vi.fn(() => ["x"]);
    expect(await previaComLeituraFresca({ lerFresco: async () => null, exigidosCom: () => ["a"], conta })).toBeNull();
    expect(await previaComLeituraFresca({ lerFresco: async () => fresco, exigidosCom: () => null, conta })).toBeNull();
    expect(await previaComLeituraFresca({ lerFresco: async () => fresco, exigidosCom: () => [], conta })).toBeNull();
    expect(conta).not.toHaveBeenCalled();
    expect(await previaComLeituraFresca({ lerFresco: async () => fresco, exigidosCom: () => ["a"], conta: () => [] })).toBeNull();
  });
  it("as `exigidosCom` e a `conta` recebem a condição e a posição frescas", async () => {
    const exigidosCom = vi.fn((f: CardFresco) => (f.posicao.status_desenvolvimento === "e" ? ["fornecedor_definido"] : []));
    const conta = vi.fn((_e: string[], cond: Record<string, boolean>) => (cond.fornecedor_definido ? [] : ["fornecedor_definido"]));
    const r = await previaComLeituraFresca({ lerFresco: async () => ({ cond: { fornecedor_definido: false }, posicao: { ...POS, status_desenvolvimento: "e" } }), exigidosCom, conta });
    expect(r?.faltam).toEqual(["fornecedor_definido"]);
    expect(conta).toHaveBeenCalledWith(["fornecedor_definido"], { fornecedor_definido: false });
  });
});
