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

// linha de COR da prévia (nível 2): identidade reservada + 1 coluna gplan__<tam> por tamanho da loja (null = sem quantidade)
const cor = (modelo: string, variante: number, g: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  _modelo_id: modelo,
  _variante_ordem: variante,
  ...Object.fromEntries(Object.entries(g).map(([t, v]) => [`gplan__${t}`, v])),
  ...extra,
});
const REV = new Map([["m1", { rev: 7 }]]);

describe("grade — montar payload (ESTADO COMPLETO por produto tocado)", () => {
  it("BUG WB1: editar 1 célula manda TODAS as variantes e TODOS os tamanhos (só a editada muda)", () => {
    const linhas = [
      { _modelo_id: "m1", nome: "pai (sem variante)" },
      cor("m1", 1, { "38|P": null, "40|M": 10, "42|G": 20 }),
      cor("m1", 2, { "38|P": null, "40|M": 30, "42|G": null }),
    ];
    const itens = montarItensGrade(new Map([["m1", { "gplan__1__40|M": "15" }]]), REV, linhas);
    expect(itens).toEqual([
      {
        modelo_id: "m1",
        rev: 7,
        grades: [
          { variante_numero: 1, grades: { "38|P": 0, "40|M": 15, "42|G": 20 } }, // 42|G PRESERVADO
          { variante_numero: 2, grades: { "38|P": 0, "40|M": 30, "42|G": 0 } }, // variante 2 PRESERVADA
        ],
      },
    ]);
  });
  it("célula editada p/ vazio/0 zera SÓ ela (R2); o resto do produto vai com o valor atual", () => {
    const linhas = [cor("m1", 1, { "40|M": 10, "42|G": 20, "44|GG": 5 })];
    const itens = montarItensGrade(new Map([["m1", { "gplan__1__42|G": "", "gplan__1__44|GG": "0" }]]), REV, linhas);
    expect(itens[0].grades).toEqual([{ variante_numero: 1, grades: { "40|M": 10, "42|G": 0, "44|GG": 0 } }]);
  });
  it("edição em 2 variantes do mesmo produto sobrescreve cada uma na sua; tamanho com | preservado", () => {
    const linhas = [cor("m1", 1, { "40|M": 1 }), cor("m1", 2, { "40|M": 2, "38|P": 9 })];
    const itens = montarItensGrade(new Map([["m1", { "gplan__1__40|M": 5, "gplan__2__38|P": "4" }]]), REV, linhas);
    expect(itens[0].grades).toEqual([
      { variante_numero: 1, grades: { "40|M": 5 } },
      { variante_numero: 2, grades: { "40|M": 2, "38|P": 4 } },
    ]);
  });
  it("só entra produto com grade tocada (os demais produtos da prévia ficam de fora); greal__ nunca vai", () => {
    const linhas = [
      cor("m1", 1, { "40|M": 1 }, { "greal__40|M": 99 }),
      cor("m2", 1, { "40|M": 2 }),
    ];
    const sujas = new Map<string, Record<string, unknown>>([
      ["m1", { "gplan__1__40|M": "3" }],
      ["m2", { nome: "só escalar" }],
    ]);
    const itens = montarItensGrade(sujas, REV, linhas);
    expect(itens.map((i) => i.modelo_id)).toEqual(["m1"]);
    expect(JSON.stringify(itens)).not.toContain("greal");
    expect(itens[0].grades[0].grades).toEqual({ "40|M": 3 });
  });
  it("vírgula e fração viram inteiro; quantidade negativa/inválida vira 0; valores atuais string numérica", () => {
    const linhas = [cor("m1", 1, { "40|M": "12", "42|G": "7.9", "44|GG": null })];
    const itens = montarItensGrade(new Map([["m1", { "gplan__1__40|M": "2,7", "gplan__1__42|G": "-3" }]]), REV, linhas);
    expect(itens[0].grades[0].grades).toEqual({ "40|M": 2, "42|G": 0, "44|GG": 0 });
  });
  it("variante sem nenhuma quantidade vai como {} (não some do payload); sem rev → null", () => {
    const linhas = [cor("m1", 1, { "40|M": 4 }), cor("m1", 2, {})];
    const itens = montarItensGrade(new Map([["m1", { "gplan__1__40|M": "6" }]]), new Map(), linhas);
    expect(itens).toEqual([
      { modelo_id: "m1", rev: null, grades: [{ variante_numero: 1, grades: { "40|M": 6 } }, { variante_numero: 2, grades: {} }] },
    ]);
  });
  it("chave malformada é pulada; produto só com chave malformada não entra", () => {
    const linhas = [cor("m1", 1, { "40|M": 1 }), cor("c", 3, { "40|M": 8 })];
    const sujas = new Map<string, Record<string, unknown>>([
      ["a", { nome: "X" }],
      ["m1", { "gplan__x__40|M": "1", "gplan__1": "1", "gplan____40|M": "1" }],
      ["c", { "gplan__3__40|M": "1" }],
    ]);
    expect(montarItensGrade(sujas, new Map(), linhas)).toEqual([
      { modelo_id: "c", rev: null, grades: [{ variante_numero: 3, grades: { "40|M": 1 } }] },
    ]);
  });
  it("fail-safe: sem as linhas de cor do produto (ou da variante editada) NÃO manda parcial", () => {
    const sujas = new Map([["m1", { "gplan__1__40|M": "5" }]]);
    expect(montarItensGrade(sujas, REV, [])).toEqual([]);
    expect(montarItensGrade(sujas, REV, [cor("m1", 2, { "40|M": 9 })])).toEqual([]); // variante 1 editada, só a 2 é conhecida
    expect(montarItensGrade(sujas, REV, [cor("outro", 1, { "40|M": 9 })])).toEqual([]);
  });
});

describe("ehChaveGradeSuja", () => {
  it("só gplan__ é grade escrita", () => {
    expect(ehChaveGradeSuja("gplan__1__40|M")).toBe(true);
    expect(ehChaveGradeSuja("nome")).toBe(false);
    expect(ehChaveGradeSuja("greal__40|M")).toBe(false);
  });
  it("greal nunca entra no payload da grade", () => {
    expect(montarItensGrade(new Map([["m1", { "greal__1__40|M": "5" }]]), REV, [cor("m1", 1, { "40|M": 1 })])).toEqual([]);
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
    expect(montarItensGrade(grade, new Map([["m1", { rev: 2 }]]), [cor("m1", 1, { "40|M": 1 })])[0].grades[0].grades).toEqual({ "40|M": 5 });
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
  it("Lacrado: o motivo do item (texto cru `lacrado_grade_travada`, sem o DETAIL) vira a frase PT sem nome; outro motivo fica como veio", async () => {
    rpc.mockResolvedValue({
      data: [
        { modelo_id: "m1", status: "salvo", rev_novo: 8 },
        { modelo_id: "m2", status: "erro", motivo: "lacrado_grade_travada" },
        { modelo_id: "m3", status: "erro", motivo: "grade_so_revenda" },
      ],
      error: null,
    });
    const item = (id: string) => ({ modelo_id: id, rev: 1, grades: [{ variante_numero: 1, grades: { "40|M": 5 } }] });
    const r = await salvarGrades([item("m1"), item("m2"), item("m3")]);
    expect(r).toMatchObject({ salvos: 1, erro: 2 });
    expect(r.porLinha.get("m2")).toMatchObject({ status: "erro", motivo: "Grade travada: produto lacrado. Para mudar a grade, reabra o lacrado." });
    expect(r.porLinha.get("m3")).toMatchObject({ status: "erro", motivo: "grade_so_revenda" });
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
