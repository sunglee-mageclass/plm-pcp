import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import {
  ehChaveGradeSuja,
  montarItensGrade,
  salvarGrades,
  separarSujas,
  somarResultados,
} from "@/lib/exportar/salvar-grades";
import { montarItens } from "@/lib/exportar/salvar-produtos";

beforeEach(() => rpc.mockReset());

describe("grade — montar payload", () => {
  it("agrupa gplan__<variante>__<tam> tocados por modelo+variante", () => {
    const sujas = new Map([["m1", { "gplan__1__40|M": "5", "gplan__1__42|G": "3" }]]);
    const itens = montarItensGrade(sujas, new Map([["m1", { rev: 7 }]]));
    expect(itens).toEqual([
      { modelo_id: "m1", rev: 7, grades: [{ variante_numero: 1, grades: { "40|M": 5, "42|G": 3 } }] },
    ]);
  });
  it("duas variantes do mesmo modelo viram 2 entradas em grades", () => {
    const sujas = new Map([["m1", { "gplan__1__40|M": "5", "gplan__2__40|M": "4" }]]);
    const itens = montarItensGrade(sujas, new Map([["m1", { rev: 7 }]]));
    expect(itens[0].grades).toEqual([
      { variante_numero: 1, grades: { "40|M": 5 } },
      { variante_numero: 2, grades: { "40|M": 4 } },
    ]);
  });
  it("tamanho com | é preservado e a variante vem do 1º segmento", () => {
    const itens = montarItensGrade(new Map([["m1", { "gplan__2__38|P": 9 }]]), new Map([["m1", { rev: 1 }]]));
    expect(itens[0].grades).toEqual([{ variante_numero: 2, grades: { "38|P": 9 } }]);
  });
  it("vazio/null → 0 (zera o tamanho); vírgula e fração viram inteiro", () => {
    const itens = montarItensGrade(
      new Map([["m1", { "gplan__1__40|M": "", "gplan__1__42|G": null, "gplan__1__44|GG": "2,7" }]]),
      new Map([["m1", { rev: 1 }]]),
    );
    expect(itens[0].grades[0].grades).toEqual({ "40|M": 0, "42|G": 0, "44|GG": 2 });
  });
  it("modelo sem chave de grade não entra; chave malformada é pulada; sem rev → null", () => {
    const sujas = new Map<string, Record<string, unknown>>([
      ["a", { nome: "X" }],
      ["b", { "gplan__x__40|M": "1", "gplan__1": "1", "gplan____40|M": "1" }],
      ["c", { "gplan__3__40|M": "1" }],
    ]);
    const itens = montarItensGrade(sujas, new Map());
    expect(itens).toEqual([{ modelo_id: "c", rev: null, grades: [{ variante_numero: 3, grades: { "40|M": 1 } }] }]);
  });
});

describe("ehChaveGradeSuja", () => {
  it("só gplan__ é grade escrita", () => {
    expect(ehChaveGradeSuja("gplan__1__40|M")).toBe(true);
    expect(ehChaveGradeSuja("nome")).toBe(false);
    expect(ehChaveGradeSuja("greal__40|M")).toBe(false);
  });
  it("greal nunca entra no payload da grade", () => {
    expect(montarItensGrade(new Map([["m1", { "greal__1__40|M": "5" }]]), new Map([["m1", { rev: 1 }]]))).toEqual([]);
  });
});

describe("escalar × grade separados", () => {
  it("separarSujas não muta e cada canal só recebe as suas chaves", () => {
    const sujas = new Map<string, Record<string, unknown>>([["m1", { nome: "X", "gplan__1__40|M": "5" }]]);
    const { escalar, grade } = separarSujas(sujas);
    expect(escalar.get("m1")).toEqual({ nome: "X" });
    expect(grade.get("m1")).toEqual({ "gplan__1__40|M": "5" });
    expect(sujas.get("m1")).toEqual({ nome: "X", "gplan__1__40|M": "5" });
    expect(montarItens(escalar, new Map([["m1", { rev: 2 }]]))[0].campos).toEqual({ nome: "X" });
    expect(montarItensGrade(grade, new Map([["m1", { rev: 2 }]]))[0].grades[0].grades).toEqual({ "40|M": 5 });
  });
  it("modelo só com grade não aparece no escalar (e vice-versa)", () => {
    const { escalar, grade } = separarSujas(
      new Map<string, Record<string, unknown>>([["a", { "gplan__1__40|M": 1 }], ["b", { nome: "Y" }]]),
    );
    expect([...escalar.keys()]).toEqual(["b"]);
    expect([...grade.keys()]).toEqual(["a"]);
  });
});

describe("salvarGrades", () => {
  it("conta por status e indexa por modelo_id", async () => {
    rpc.mockResolvedValue({
      data: [
        { modelo_id: "m1", status: "salvo", rev_novo: 8 },
        { modelo_id: "m2", status: "conflito" },
      ],
      error: null,
    });
    const itens = [
      { modelo_id: "m1", rev: 7, grades: [{ variante_numero: 1, grades: { "40|M": 5 } }] },
      { modelo_id: "m2", rev: 3, grades: [{ variante_numero: 1, grades: { "40|M": 1 } }] },
    ];
    const r = await salvarGrades(itens);
    expect(rpc).toHaveBeenCalledWith("exportar_salvar_grades", { _itens: itens });
    expect(r.salvos).toBe(1);
    expect(r.conflito).toBe(1);
    expect(r.erro).toBe(0);
    expect(r.porLinha.get("m1")).toMatchObject({ status: "salvo", rev_novo: 8 });
  });
  it("lista vazia não chama a RPC", async () => {
    const r = await salvarGrades([]);
    expect(rpc).not.toHaveBeenCalled();
    expect(r).toMatchObject({ salvos: 0, conflito: 0, erro: 0 });
  });
  it("RPC que falha vira erro nos itens", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    const r = await salvarGrades([{ modelo_id: "m1", rev: 1, grades: [] }]);
    expect(r.erro).toBe(1);
    expect(r.porLinha.get("m1")?.status).toBe("erro");
  });
  it("item sem resposta do servidor conta como erro", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const r = await salvarGrades([{ modelo_id: "m1", rev: 1, grades: [] }]);
    expect(r).toMatchObject({ salvos: 0, erro: 1 });
  });
});

describe("somarResultados", () => {
  const mk = (o: Record<string, string>) => {
    const porLinha = new Map(Object.entries(o).map(([k, status]) => [k, { status }]));
    const n = (s: string) => [...porLinha.values()].filter((x) => x.status === s).length;
    return { salvos: n("salvo"), conflito: n("conflito"), erro: n("erro"), porLinha };
  };
  it("canais disjuntos somam", () => {
    const r = somarResultados(mk({ a: "salvo" }), mk({ b: "conflito", c: "erro" }));
    expect(r).toMatchObject({ salvos: 1, conflito: 1, erro: 1 });
  });
  it("mesmo produto nos 2 canais conta 1, pior status vence", () => {
    const r = somarResultados(mk({ a: "salvo" }), mk({ a: "conflito" }));
    expect(r).toMatchObject({ salvos: 0, conflito: 1, erro: 0 });
  });
});
