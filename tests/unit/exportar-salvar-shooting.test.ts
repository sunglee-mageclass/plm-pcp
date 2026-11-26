import { describe, it, expect, vi, beforeEach } from "vitest";

const eq = vi.fn();
const inFn = vi.fn();
const update = vi.fn((_v: unknown) => ({ eq: (...a: unknown[]) => eq(...a) }));
const select = vi.fn((_c: string) => ({ in: (...a: unknown[]) => inFn(...a) }));
const from = vi.fn((_t: string) => ({ update: (v: unknown) => update(v), select: (c: string) => select(c) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => from(t) } }));

import {
  PREFIXO_SHOOTING,
  ehChaveShootingSuja,
  lerChaveShooting,
  agruparTogglesShooting,
  aplicarTogglesShooting,
  salvarShooting,
} from "@/lib/exportar/salvar-shooting";
import { separarSujas, somarResultados } from "@/lib/exportar/salvar-grades";
import { montarItens } from "@/lib/exportar/salvar-produtos";
import { PREFIXO_SHOOTING_SUJA, chaveShootingSuja } from "@/components/exportar/PreviaTabela";

beforeEach(() => {
  eq.mockReset();
  inFn.mockReset();
  select.mockClear();
  update.mockClear();
  from.mockClear();
});

describe("chave do status de shooting", () => {
  it("anti-drift: o prefixo da lib é o mesmo que a tabela usa para montar a chave", () => {
    expect(PREFIXO_SHOOTING).toBe(PREFIXO_SHOOTING_SUJA);
    expect(ehChaveShootingSuja(chaveShootingSuja("cqA", 2))).toBe(true);
    expect(lerChaveShooting(chaveShootingSuja("cq-uuid-1", 12))).toEqual({ cqId: "cq-uuid-1", ordem: "12" });
  });
  it("escalares e grade não são shooting; malformada → null", () => {
    expect(ehChaveShootingSuja("data_shooting")).toBe(false);
    expect(ehChaveShootingSuja("gplan__1__40|M")).toBe(false);
    expect(lerChaveShooting("shooting__semordem")).toBeNull();
    expect(lerChaveShooting("shooting__cqA__x")).toBeNull();
    expect(lerChaveShooting("nome")).toBeNull();
  });
});

const tg = (cq: string, modelo: string, pares: [string, boolean][]) => ({ cq_id: cq, modelo_id: modelo, toggles: new Map(pares) });

describe("agruparTogglesShooting (só agrupa; NÃO monta estado)", () => {
  it("1 item por CQ tocado, toggles por ordem normalizada; chave não-shooting e valor não booleano ignorados", () => {
    const r = agruparTogglesShooting(
      new Map<string, Record<string, unknown>>([
        ["m1", { shooting__cqA__2: true, shooting__cqA__01: false, data_shooting: "2026-12-25" }],
        ["m2", { shooting__cqB__1: "Sim" }],
        ["m3", { shooting__cqC__3: true }],
      ]),
    );
    expect(r.map((x) => x.cq_id)).toEqual(["cqA", "cqC"]);
    expect(r[0]).toEqual({ cq_id: "cqA", modelo_id: "m1", toggles: new Map([["2", true], ["1", false]]) });
  });
  it("sem toggles de shooting → lista vazia", () => {
    expect(agruparTogglesShooting(new Map([["m1", { nome: "X" }]]))).toEqual([]);
  });
});

describe("aplicarTogglesShooting (por cima do estado do SERVIDOR)", () => {
  it("CASO DO BUG: variante 2 marcada no servidor mas fora da prévia (grade zerada) é PRESERVADA ao ligar a v1", () => {
    expect(aplicarTogglesShooting({ "2": true }, new Map([["1", true]]))).toEqual({ "1": true, "2": true });
  });
  it("toggle false remove a ordem; só as true no resultado", () => {
    expect(aplicarTogglesShooting({ "1": true, "2": true }, new Map([["1", false]]))).toEqual({ "2": true });
    expect(aplicarTogglesShooting({ "1": true }, new Map([["1", false]]))).toEqual({});
    expect(aplicarTogglesShooting({}, new Map([["3", false]]))).toEqual({});
  });
  it("variante não tocada de outro estado é preservada; resultado ordenado numericamente", () => {
    const r = aplicarTogglesShooting({ "10": true, "1": true }, new Map([["3", true]]));
    expect(Object.keys(r)).toEqual(["1", "3", "10"]);
    expect(Object.values(r).every((v) => v === true)).toBe(true);
  });
  it("não muta o estado do servidor recebido", () => {
    const base = { "2": true } as Record<string, true>;
    aplicarTogglesShooting(base, new Map([["1", true], ["2", false]]));
    expect(base).toEqual({ "2": true });
  });
});

describe("salvarShooting (lê o servidor antes de sobrescrever)", () => {
  it("SELECT em lote por id + toggles por cima do servidor + UPDATE com o jsonb COMPLETO (inclui a variante fora da prévia)", async () => {
    inFn.mockResolvedValue({ data: [{ id: "cqA", fotografado_variantes: { "2": true } }], error: null });
    eq.mockResolvedValue({ error: null });
    const r = await salvarShooting([tg("cqA", "m1", [["1", true]])]);
    expect(from).toHaveBeenCalledWith("controle_qualidade");
    expect(select).toHaveBeenCalledWith("id, fotografado_variantes");
    expect(inFn).toHaveBeenCalledWith("id", ["cqA"]);
    expect(update).toHaveBeenCalledWith({ fotografado_variantes: { "1": true, "2": true } });
    expect(eq).toHaveBeenCalledWith("id", "cqA");
    expect(r.salvos).toBe(1);
    expect(r.erro).toBe(0);
    expect([...r.cqSalvos]).toEqual(["cqA"]);
    expect(r.porLinha.get("m1")?.status).toBe("salvo");
  });
  it("UMA leitura para vários CQs; servidor com jsonb null/inválido vira {}; false remove", async () => {
    inFn.mockResolvedValue({
      data: [
        { id: "cqA", fotografado_variantes: null },
        { id: "cqB", fotografado_variantes: { "1": true, "2": true } },
      ],
      error: null,
    });
    eq.mockResolvedValue({ error: null });
    await salvarShooting([tg("cqA", "m1", [["1", true]]), tg("cqB", "m2", [["1", false]])]);
    expect(select).toHaveBeenCalledTimes(1);
    expect(inFn).toHaveBeenCalledWith("id", ["cqA", "cqB"]);
    expect(update.mock.calls.map((c) => c[0])).toEqual([{ fotografado_variantes: { "1": true } }, { fotografado_variantes: { "2": true } }]);
  });
  it("lista vazia não chama o banco", async () => {
    const r = await salvarShooting([]);
    expect(from).not.toHaveBeenCalled();
    expect(r.salvos).toBe(0);
  });
  it("FAIL-SAFE: leitura do servidor falha → NÃO grava nenhum CQ e conta erro", async () => {
    inFn.mockResolvedValue({ data: null, error: { message: "boom" } });
    const r = await salvarShooting([tg("cqA", "m1", [["1", true]]), tg("cqB", "m2", [["1", true]])]);
    expect(update).not.toHaveBeenCalled();
    expect(r.salvos).toBe(0);
    expect(r.erro).toBe(2);
    expect(r.cqSalvos.size).toBe(0);
    expect(r.porLinha.get("m1")?.status).toBe("erro");
  });
  it("FAIL-SAFE: CQ que não veio na leitura não grava (outro CQ segue); exceção de rede na leitura também", async () => {
    inFn.mockResolvedValueOnce({ data: [{ id: "cqB", fotografado_variantes: {} }], error: null });
    eq.mockResolvedValue({ error: null });
    const r = await salvarShooting([tg("cqA", "m1", [["1", true]]), tg("cqB", "m2", [["1", true]])]);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ fotografado_variantes: { "1": true } });
    expect(r.erro).toBe(1);
    expect(r.salvos).toBe(1);
    expect([...r.cqSalvos]).toEqual(["cqB"]);

    update.mockClear();
    inFn.mockRejectedValueOnce(new Error("rede"));
    const r2 = await salvarShooting([tg("cqA", "m1", [["1", true]])]);
    expect(update).not.toHaveBeenCalled();
    expect(r2.erro).toBe(1);
  });
  it("erro de UPDATE de um CQ não derruba o outro; só o salvo entra em cqSalvos", async () => {
    inFn.mockResolvedValue({
      data: [{ id: "cqA", fotografado_variantes: {} }, { id: "cqB", fotografado_variantes: { "1": true } }],
      error: null,
    });
    eq.mockResolvedValueOnce({ error: { message: "boom" } }).mockResolvedValueOnce({ error: null });
    const r = await salvarShooting([tg("cqA", "m1", [["1", true]]), tg("cqB", "m2", [["1", false]])]);
    expect(r.erro).toBe(1);
    expect(r.salvos).toBe(1);
    expect([...r.cqSalvos]).toEqual(["cqB"]);
    expect(r.porLinha.get("m1")?.status).toBe("erro");
  });
  it("exceção lançada (rede) no UPDATE vira erro daquele produto", async () => {
    inFn.mockResolvedValue({ data: [{ id: "cqA", fotografado_variantes: {} }], error: null });
    eq.mockRejectedValueOnce(new Error("rede"));
    const r = await salvarShooting([tg("cqA", "m1", [["1", true]])]);
    expect(r.erro).toBe(1);
    expect(r.cqSalvos.size).toBe(0);
  });
});

describe("3 canais separados", () => {
  const sujas = new Map<string, Record<string, unknown>>([
    ["m1", { nome: "X", data_shooting: "2026-12-25", "gplan__1__40|M": "5", shooting__cqA__2: true }],
    ["m2", { shooting__cqB__1: false }],
  ]);
  it("shooting__* → shooting; gplan__* → grade; resto (inclui data_shooting) → escalar; sem mutar", () => {
    const { escalar, grade, shooting } = separarSujas(sujas);
    expect(escalar.get("m1")).toEqual({ nome: "X", data_shooting: "2026-12-25" });
    expect(grade.get("m1")).toEqual({ "gplan__1__40|M": "5" });
    expect(shooting.get("m1")).toEqual({ shooting__cqA__2: true });
    expect(shooting.get("m2")).toEqual({ shooting__cqB__1: false });
    expect([...escalar.keys()]).toEqual(["m1"]); // m2 só tem shooting: não aparece no escalar
    expect([...grade.keys()]).toEqual(["m1"]);
    expect(sujas.get("m1")).toHaveProperty("shooting__cqA__2");
  });
  it("shooting__* nunca chega ao canal de produtos (a RPC rejeitaria)", () => {
    const { escalar } = separarSujas(sujas);
    for (const it of montarItens(escalar, new Map([["m1", { rev: 3 }]]))) {
      expect(Object.keys(it.campos).some((k) => k.startsWith("shooting__"))).toBe(false);
    }
  });
  it("data_shooting escalar entra no canal escalar (identidade; '' = limpar vai como está)", () => {
    const itens = montarItens(new Map([["m1", { data_shooting: "2026-12-25" }]]), new Map([["m1", { rev: 3 }]]));
    expect(itens).toEqual([{ modelo_id: "m1", rev: 3, campos: { data_shooting: "2026-12-25" } }]);
    expect(montarItens(new Map([["m1", { data_shooting: "" }]]), new Map([["m1", { rev: 3 }]]))[0].campos).toEqual({ data_shooting: "" });
  });
  it("relato somado: produto em 2 canais conta 1 (pior status vence)", () => {
    const a = { salvos: 1, conflito: 0, erro: 0, porLinha: new Map([["m1", { status: "salvo" }]]) };
    const b = { salvos: 1, conflito: 0, erro: 0, porLinha: new Map([["m1", { status: "salvo" }], ["m2", { status: "salvo" }]]) };
    const c = { salvos: 0, conflito: 0, erro: 1, porLinha: new Map([["m2", { status: "erro" }]]) };
    const r = somarResultados(somarResultados(a, b), c);
    expect(r).toMatchObject({ salvos: 1, conflito: 0, erro: 1 });
  });
});
