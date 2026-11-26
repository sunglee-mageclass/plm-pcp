import { describe, it, expect, vi, beforeEach } from "vitest";

const eq = vi.fn();
const update = vi.fn((_v: unknown) => ({ eq: (...a: unknown[]) => eq(...a) }));
const from = vi.fn((_t: string) => ({ update: (v: unknown) => update(v) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => from(t) } }));

import {
  PREFIXO_SHOOTING,
  ehChaveShootingSuja,
  lerChaveShooting,
  montarUpdatesShooting,
  salvarShooting,
} from "@/lib/exportar/salvar-shooting";
import { separarSujas, somarResultados } from "@/lib/exportar/salvar-grades";
import { montarItens } from "@/lib/exportar/salvar-produtos";
import { PREFIXO_SHOOTING_SUJA, chaveShootingSuja } from "@/components/exportar/PreviaTabela";

beforeEach(() => {
  eq.mockReset();
  update.mockClear();
  from.mockClear();
});

// linha de COR da prévia (nível 2) com identidade reservada + status de shooting da variante
const cor = (modelo: string, cq: string | null, ordem: number, status: "Sim" | "Não") => ({
  _modelo_id: modelo,
  _cq_id: cq,
  _variante_ordem: ordem,
  shooting_status: status,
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

describe("montarUpdatesShooting (estado COMPLETO por CQ)", () => {
  const linhas = [cor("m1", "cqA", 1, "Sim"), cor("m1", "cqA", 2, "Não")];

  it("liga v2 e PRESERVA v1 (já Sim)", () => {
    const ups = montarUpdatesShooting(new Map([["m1", { shooting__cqA__2: true }]]), linhas);
    expect(ups).toEqual([{ cq_id: "cqA", modelo_id: "m1", fotografado_variantes: { "1": true, "2": true } }]);
  });
  it("toggle false REMOVE a ordem; as 'Não' nunca entram no jsonb", () => {
    const ups = montarUpdatesShooting(new Map([["m1", { shooting__cqA__1: false }]]), linhas);
    expect(ups).toEqual([{ cq_id: "cqA", modelo_id: "m1", fotografado_variantes: {} }]);
  });
  it("variante não tocada de OUTRO estado é preservada (3 variantes, toca só a 3)", () => {
    const ls = [cor("m1", "cqA", 1, "Sim"), cor("m1", "cqA", 2, "Não"), cor("m1", "cqA", 3, "Não")];
    const ups = montarUpdatesShooting(new Map([["m1", { shooting__cqA__3: true }]]), ls);
    expect(ups[0].fotografado_variantes).toEqual({ "1": true, "3": true });
  });
  it("um item por CQ tocado; CQ de outro produto/não tocado fica fora", () => {
    const ls = [...linhas, cor("m2", "cqB", 1, "Não"), cor("m3", "cqC", 1, "Sim")];
    const ups = montarUpdatesShooting(
      new Map([
        ["m1", { shooting__cqA__2: true }],
        ["m2", { shooting__cqB__1: true }],
      ]),
      ls,
    );
    expect(ups.map((u) => u.cq_id).sort()).toEqual(["cqA", "cqB"]);
    expect(ups.find((u) => u.cq_id === "cqB")).toEqual({ cq_id: "cqB", modelo_id: "m2", fotografado_variantes: { "1": true } });
  });
  it("fail-safe: CQ sem linhas de cor, ou variante tocada fora das linhas → não gera update (não manda parcial)", () => {
    expect(montarUpdatesShooting(new Map([["m9", { shooting__cqZ__1: true }]]), linhas)).toEqual([]);
    expect(montarUpdatesShooting(new Map([["m1", { shooting__cqA__9: true }]]), linhas)).toEqual([]);
  });
  it("ignora valor não booleano e chave não-shooting", () => {
    expect(montarUpdatesShooting(new Map([["m1", { shooting__cqA__2: "Sim", data_shooting: "2026-12-25" }]]), linhas)).toEqual([]);
  });
});

describe("salvarShooting", () => {
  it("UPDATE direto em controle_qualidade: .update({fotografado_variantes}).eq('id', cq)", async () => {
    eq.mockResolvedValue({ error: null });
    const r = await salvarShooting([{ cq_id: "cqA", modelo_id: "m1", fotografado_variantes: { "1": true, "2": true } }]);
    expect(from).toHaveBeenCalledWith("controle_qualidade");
    expect(update).toHaveBeenCalledWith({ fotografado_variantes: { "1": true, "2": true } });
    expect(eq).toHaveBeenCalledWith("id", "cqA");
    expect(r.salvos).toBe(1);
    expect(r.erro).toBe(0);
    expect([...r.cqSalvos]).toEqual(["cqA"]);
    expect(r.porLinha.get("m1")?.status).toBe("salvo");
  });
  it("lista vazia não chama o banco", async () => {
    const r = await salvarShooting([]);
    expect(from).not.toHaveBeenCalled();
    expect(r.salvos).toBe(0);
  });
  it("erro de um CQ não derruba o outro; só o salvo entra em cqSalvos", async () => {
    eq.mockResolvedValueOnce({ error: { message: "boom" } }).mockResolvedValueOnce({ error: null });
    const r = await salvarShooting([
      { cq_id: "cqA", modelo_id: "m1", fotografado_variantes: { "1": true } },
      { cq_id: "cqB", modelo_id: "m2", fotografado_variantes: {} },
    ]);
    expect(r.erro).toBe(1);
    expect(r.salvos).toBe(1);
    expect([...r.cqSalvos]).toEqual(["cqB"]);
    expect(r.porLinha.get("m1")?.status).toBe("erro");
  });
  it("exceção lançada (rede) vira erro daquele produto", async () => {
    eq.mockRejectedValueOnce(new Error("rede"));
    const r = await salvarShooting([{ cq_id: "cqA", modelo_id: "m1", fotografado_variantes: {} }]);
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
