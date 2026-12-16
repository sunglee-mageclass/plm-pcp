// E1 — delta da sobra (§13), D4 (TELA): a CONTA NOVA em TS (a sobra pela proporção NÃO é repartida) + o estado da cor com as 5 mensagens + os textos + o resultado do diálogo.
// Espelho de `_e1_pesos_reduzidos` / `_e1_destrinchar` / `_e1_destrinchar_mr` / `_e1_sobra` / `_e1_sobra_aceita` (supabase/migrations/20261231175000_e1_sobra_regra.sql).
// As DUAS fixtures rodam também no SQL: CASOS_SOBRA (tests/integration/e1-sobra-regra.test.ts, conta nova) e CASOS_GRADE_UNICA (e1-grade-regra.test.ts, o maior resto
// = `_e1_destrinchar_mr`): TS = SQL caso a caso. Mexeu na regra = mexe nos dois lados E nas fixtures.
import { describe, it, expect } from "vitest";
import {
  destrincharGrade,
  destrincharMaiorResto,
  distribuiTotal,
  foraDaProporcao,
  pesosReduzidos,
  sobraAceita,
  sobraDaProporcao,
  somaGrade,
} from "@/lib/grade-proporcao";
import {
  TEXTOS_SOBRA,
  estadoDaGrade,
  gradeDoItem,
  proporcaoTexto,
  resultadoDoDialogo,
  sobraDoItem,
  textoEstado,
  type EntradaEstadoGrade,
  type ItemSobra,
} from "@/lib/grade-sobra";
import { CASOS_SOBRA } from "../fixtures/grade-sobra-casos";
import { CASOS_GRADE_UNICA, GRADE_6, GRADE_ARK } from "../fixtures/grade-unica-casos";

const P1233 = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const g6 = (a: number, b: number, c: number, d: number, e = 0, f = 0) => ({ "34|PPP": a, "36|PP": b, "38|P": c, "40|M": d, "42|G": e, "44|GG": f });

describe("destrincharGrade / sobraDaProporcao — a conta NOVA (fixture = a mesma do SQL)", () => {
  it.each(CASOS_SOBRA)("$nome", (caso) => {
    expect(destrincharGrade(caso.total, caso.proporcoes, caso.tamanhos, caso.tipo)).toEqual(caso.esperado);
    expect(sobraDaProporcao(caso.total, caso.proporcoes, caso.tamanhos, caso.tipo)).toBe(caso.sobra);
  });

  it.each(CASOS_SOBRA.filter((c) => c.total > 0 && c.tamanhos.length > 0))("invariante: Σ tamanhos + sobra = total — $nome", (caso) => {
    const r = destrincharGrade(caso.total, caso.proporcoes, caso.tamanhos, caso.tipo);
    expect(somaGrade(r) + sobraDaProporcao(caso.total, caso.proporcoes, caso.tamanhos, caso.tipo)).toBe(caso.total);
    // traz TODOS os tamanhos da loja (peso 0 com 0), na ordem da grade
    expect(Object.keys(r)).toEqual([...new Set(caso.tamanhos)]);
  });

  it("o exemplo do dono: 74 em 1-2-3-3 = 8/16/24/24 (72), sobram 2; 81 em 2-4-6-6 = 9/18/27/27 sem sobra (o mdc)", () => {
    expect(destrincharGrade(74, P1233, GRADE_6, "letra")).toEqual(g6(8, 16, 24, 24));
    expect(sobraDaProporcao(74, P1233, GRADE_6, "letra")).toBe(2);
    expect(destrincharGrade(81, g6(2, 4, 6, 6), GRADE_6, "letra")).toEqual(g6(9, 18, 27, 27));
    expect(sobraDaProporcao(81, g6(2, 4, 6, 6), GRADE_6, "letra")).toBe(0);
  });

  it("argumentos nulos não quebram (total nulo/NaN = {}, grade nula = {}, proporção nula = regra do Tamanho em, sobra 0)", () => {
    expect(destrincharGrade(null as unknown as number, null, GRADE_6, "letra")).toEqual({});
    expect(destrincharGrade(NaN, null, GRADE_6, "letra")).toEqual({});
    expect(destrincharGrade(10, null, null as unknown as string[], "letra")).toEqual({});
    expect(destrincharGrade(7, undefined, GRADE_ARK, null)).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 1, P: 1, M: 1, G: 2, GG: 2 });
    expect(sobraDaProporcao(NaN, P1233, GRADE_6, "letra")).toBe(0);
    expect(sobraDaProporcao(74, null, GRADE_6, "letra")).toBe(0);
    expect(sobraDaProporcao(74, P1233, [], "letra")).toBe(0);
  });
});

describe("pesosReduzidos — espelho de _e1_pesos_reduzidos (w' = w / mdc; null = a conta nova não se aplica)", () => {
  it("reduz pelo mdc de TODOS os pesos > 0 e traz todo tamanho da loja (peso 0 também)", () => {
    expect(pesosReduzidos(P1233, GRADE_6, "letra")).toEqual(P1233);
    expect(pesosReduzidos(g6(2, 4, 6, 6), GRADE_6, "letra")).toEqual(P1233);
    expect(pesosReduzidos(g6(3, 6, 9, 9), GRADE_6, "letra")).toEqual(P1233);
    expect(pesosReduzidos(g6(2, 3, 0, 0), GRADE_6, "letra")).toEqual(g6(2, 3, 0, 0)); // mdc 1
    expect(pesosReduzidos({ "34|PPP": 0, "36|PP": 4 }, GRADE_6, "letra")).toEqual(g6(0, 1, 0, 0)); // 4/4
  });
  it("lê o peso pela MESMA regra de chave do banco (cheia → só-letra → só-número); negativo vale 0", () => {
    expect(pesosReduzidos({ PPP: 1, PP: 2, P: 3, M: 3 }, GRADE_6, "letra")).toEqual(P1233);
    expect(pesosReduzidos({ "34": 1, "36": 2, "38": 3, "40": 3 }, GRADE_6, "numero")).toEqual(P1233);
    expect(pesosReduzidos({ "34|PPP": -3, "36|PP": 2 }, GRADE_6, "letra")).toEqual(g6(0, 1, 0, 0));
  });
  it("NULL: sem proporção, proporção só de zeros, peso fracionário, grade vazia ou inválida", () => {
    expect(pesosReduzidos(null, GRADE_6, "letra")).toBeNull();
    expect(pesosReduzidos({}, GRADE_6, "letra")).toBeNull();
    expect(pesosReduzidos(g6(0, 0, 0, 0), GRADE_6, "letra")).toBeNull();
    expect(pesosReduzidos({ "99|XX": 5 }, GRADE_6, "letra")).toBeNull(); // chave fora da grade não conta
    expect(pesosReduzidos({ "34|PPP": 0.5, "36|PP": 1 }, GRADE_6, "letra")).toBeNull();
    expect(pesosReduzidos(P1233, [], "letra")).toBeNull();
    expect(pesosReduzidos(P1233, null as unknown as string[], "letra")).toBeNull();
  });
  it("tamanho repetido na lista conta 1 vez", () => {
    expect(pesosReduzidos({ P: 2, M: 4 }, ["P", "M", "P"], "letra")).toEqual({ P: 1, M: 2 });
  });
});

describe("destrincharMaiorResto — o corpo de ANTES da sobra (fixture = a do maior resto, a mesma do _e1_destrinchar_mr)", () => {
  it.each(CASOS_GRADE_UNICA)("$nome", (caso) => {
    const r = destrincharMaiorResto(caso.total, caso.proporcoes, caso.tamanhos, caso.tipo);
    expect(r).toEqual(caso.esperado);
    if (caso.total > 0 && caso.tamanhos.length > 0) expect(somaGrade(r)).toBe(caso.total); // fecha com o total, sempre
  });
  it("74 em 1-2-3-3 pelo maior resto = 8/16/25/25 (o resto vai às duas maiores frações): é a conta da distribuição por loja e da correção A", () => {
    expect(destrincharMaiorResto(74, P1233, GRADE_6, "letra")).toEqual(g6(8, 16, 25, 25));
  });
});

describe("sobraAceita — espelho de _e1_sobra_aceita (a forma que a trava deixa passar COM confirmação)", () => {
  it("tamanhos = conta nova e 0 < total − Σ < S: aceita", () => {
    expect(sobraAceita(g6(8, 16, 24, 24), 74, P1233, GRADE_6, "letra")).toBe(true);
    expect(sobraAceita(g6(0, 0, 0, 0), 5, P1233, GRADE_6, "letra")).toBe(true); // total menor que S: tudo 0, sobram 5
    expect(sobraAceita({ "34|PPP": 8, "36|PP": 16, "38|P": 24, "40|M": 24 }, 74, P1233, GRADE_6, "letra")).toBe(true); // tamanho ausente = 0
    expect(sobraAceita({ "34|PPP": "8", "36|PP": 16.2, "38|P": 24, "40|M": "24", "42|G": null } as unknown as Record<string, number>, 74, P1233, GRADE_6, "letra")).toBe(true);
  });
  it("NÃO aceita: conta antiga (8/16/25/25), total = soma, grade à mão, total <= 0, sem proporção inteira", () => {
    expect(sobraAceita(g6(8, 16, 25, 25), 74, P1233, GRADE_6, "letra")).toBe(false); // Σ = total: é o "não se encaixa", não a sobra confirmável
    expect(sobraAceita(g6(8, 16, 24, 24), 72, P1233, GRADE_6, "letra")).toBe(false); // sem sobra
    expect(sobraAceita(g6(10, 10, 10, 10), 74, P1233, GRADE_6, "letra")).toBe(false);
    expect(sobraAceita(g6(8, 16, 24, 24), 0, P1233, GRADE_6, "letra")).toBe(false);
    expect(sobraAceita(g6(8, 16, 24, 24), -3, P1233, GRADE_6, "letra")).toBe(false);
    expect(sobraAceita(g6(2, 2, 2, 2, 1, 1), 10, null, GRADE_6, "letra")).toBe(false); // sem proporção: a divisão por igual não tem sobra
    expect(sobraAceita({ "34|PPP": 0.5 } as Record<string, number>, 10, { "34|PPP": 0.5, "36|PP": 1 }, GRADE_6, "letra")).toBe(false); // peso fracionário
    expect(sobraAceita(null, 74, P1233, GRADE_6, "letra")).toBe(false);
    expect(sobraAceita([1, 2] as unknown as Record<string, number>, 74, P1233, GRADE_6, "letra")).toBe(false); // gravado que não é objeto = nada gravado
  });
  it("proporção trocada depois: a mesma grade deixa de ser aceita", () => {
    expect(sobraAceita(g6(8, 16, 24, 24), 74, g6(1, 1, 1, 1), GRADE_6, "letra")).toBe(false);
  });
});

describe("foraDaProporcao — mesmo corpo, agora sobre a conta nova", () => {
  it("8/16/25/25 em 74 (a conta antiga) passa a ser 'fora'; 8/16/24/24 em 74 é 'dentro' da conta nova", () => {
    expect(foraDaProporcao(g6(8, 16, 25, 25), 74, P1233, GRADE_6, "letra")).toBe(true);
    expect(foraDaProporcao(g6(8, 16, 24, 24), 74, P1233, GRADE_6, "letra")).toBe(false);
  });
});

describe("distribuiTotal — a régua da tela agora é a conta nova (a sobra não é repartida)", () => {
  it("distribuiTotal(74, GRADE_6, 1-2-3-3-0-0) = 8/16/24/24/0/0 (Σ 72; o total digitado fica com quem chama)", () => {
    const g = distribuiTotal(74, GRADE_6, P1233);
    expect(g).toEqual(g6(8, 16, 24, 24));
    expect(somaGrade(g)).toBe(72);
  });
  it("com proporção = destrincharGrade (a conta é uma só); traz TODAS as chaves de `tamanhos`, na ordem dela", () => {
    const prop = g6(1, 2, 3, 3, 2, 1);
    for (const total of [1, 5, 7, 74, 104, 1000]) {
      const r = distribuiTotal(total, GRADE_6, prop);
      expect(r).toEqual(destrincharGrade(total, prop, GRADE_6, null));
      expect(Object.keys(r)).toEqual(GRADE_6);
      expect(somaGrade(r) + sobraDaProporcao(total, prop, GRADE_6, null)).toBe(total);
    }
  });
  it("peso fracionário cai no maior resto (Σ === total), como a conta do banco", () => {
    const g = distribuiTotal(10, ["PPP", "PP", "P"], { PPP: 0.5, PP: 1, P: 1.5 });
    expect(g).toEqual({ PPP: 2, PP: 3, P: 5 });
  });
  it("sem proporção com visiveis: igual a hoje (divisão por igual no maior resto, só nos visíveis)", () => {
    const LETRA = ["PP", "P", "M", "G", "GG"];
    expect(distribuiTotal(11, GRADE_ARK, {}, LETRA)).toEqual({ "36": 0, "38": 0, "40": 0, "42": 0, "44": 0, PP: 2, P: 2, M: 2, G: 3, GG: 2 });
    expect(distribuiTotal(7, ["PP", "P", "M"], null)).toEqual({ PP: 2, P: 2, M: 3 });
    expect(somaGrade(distribuiTotal(137, GRADE_6, {}))).toBe(137); // sem proporção também fecha
  });
  it("total <= 0 zera todas as células; nenhum tamanho = {}", () => {
    expect(distribuiTotal(0, ["PP", "M"], { PP: 1 })).toEqual({ PP: 0, M: 0 });
    expect(distribuiTotal(-4, ["PP", "M"], null)).toEqual({ PP: 0, M: 0 });
    expect(distribuiTotal(10, [], { PP: 1 })).toEqual({});
  });
});

describe("estadoDaGrade — a ORDEM: não fecha > sobra > confirmada > não encaixa > fora > ok", () => {
  const BASE: EntradaEstadoGrade = {
    grades: g6(8, 16, 24, 24),
    total: 74,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    distribuida: false,
    celulaManualDist: false,
    marca: null,
    totalPor: null,
  };
  const com = (o: Partial<EntradaEstadoGrade>): EntradaEstadoGrade => ({ ...BASE, ...o });
  const MARCA = { por: "u1", em: "2026-12-16T13:00:00.000Z" };

  it("1) não fecha: total ≠ Σ e NÃO é a sobra aceita (grade à mão, ou Σ maior que o total)", () => {
    expect(estadoDaGrade(com({ grades: g6(10, 10, 10, 10) }))).toEqual({ tipo: "nao_fecha", soma: 40 });
    expect(estadoDaGrade(com({ grades: g6(8, 16, 25, 26) }))).toEqual({ tipo: "nao_fecha", soma: 75 });
    // 82 = 9×9 + 1: a conta de 82 é 9/18/27/27; 8/16/24/24 NÃO é a conta desse total (total digitado sem a grade refeita) → não fecha, nunca "sobra"
    expect(estadoDaGrade(com({ grades: g6(8, 16, 24, 24), total: 82 }))).toEqual({ tipo: "nao_fecha", soma: 72 });
  });
  it("1) a marca que ficou inválida porque a proporção mudou = não fecha (nunca 'confirmada')", () => {
    expect(estadoDaGrade(com({ proporcoes: g6(1, 1, 1, 1), marca: MARCA }))).toEqual({ tipo: "nao_fecha", soma: 72 });
  });
  it("2) sobra: tamanhos = a conta nova, total > Σ e SEM marca válida (editada nesta sessão, ou carregada sem marca)", () => {
    expect(estadoDaGrade(com({}))).toEqual({ tipo: "sobra", sobra: 2 });
    expect(estadoDaGrade(com({ marca: { por: "u1", em: null } }))).toEqual({ tipo: "sobra", sobra: 2 });
    expect(estadoDaGrade(com({ grades: g6(0, 0, 0, 0), total: 5 }))).toEqual({ tipo: "sobra", sobra: 5 }); // total menor que S
    expect(estadoDaGrade(com({ grades: { "36": 40, "38": 40, "40": 20 }, total: 101, proporcoes: { "36": 2, "38": 2, "40": 1 }, tamanhos: GRADE_ARK, tipo: "numero" }))).toEqual({ tipo: "sobra", sobra: 1 });
  });
  it("3) confirmada: a mesma forma COM marca (o chamador passa marca NULL quando a linha difere da base do servidor)", () => {
    expect(estadoDaGrade(com({ marca: MARCA }))).toEqual({ tipo: "confirmada", sobra: 2, por: "u1", em: MARCA.em });
    expect(estadoDaGrade(com({ marca: { por: null, em: MARCA.em } }))).toEqual({ tipo: "confirmada", sobra: 2, por: null, em: MARCA.em });
  });
  it("4) não encaixa: total = Σ e T mod S > 0 (as 95 linhas repartidas); o nome é o de quem colocou o total", () => {
    expect(estadoDaGrade(com({ grades: g6(8, 16, 25, 25), totalPor: "u2" }))).toEqual({ tipo: "nao_encaixa", sobra: 2, por: "u2" });
    expect(estadoDaGrade(com({ grades: g6(8, 16, 25, 25) }))).toEqual({ tipo: "nao_encaixa", sobra: 2, por: null });
    // vence o "fora": grade à mão que fecha com o total mas o total não cabe na proporção
    expect(estadoDaGrade(com({ grades: g6(10, 10, 27, 27) }))).toEqual({ tipo: "nao_encaixa", sobra: 2, por: null });
  });
  it("5) fora da proporção: total = Σ, T mod S = 0 e os tamanhos não são a conta", () => {
    expect(estadoDaGrade(com({ grades: g6(11, 19, 30, 30), total: 90 }))).toEqual({ tipo: "fora" });
  });
  it("6) ok: total = Σ, T mod S = 0 e tamanhos = a conta; total 0 sem nada gravado também", () => {
    expect(estadoDaGrade(com({ grades: g6(10, 20, 30, 30), total: 90 }))).toEqual({ tipo: "ok" });
    expect(estadoDaGrade(com({ grades: {}, total: 0 }))).toEqual({ tipo: "ok" });
  });
  it("cor DISTRIBUÍDA por loja nunca é 'sobra'/'confirmada'/'não encaixa' (Ruling 50): Σ ≠ total = não fecha; Σ = total só acende o âmbar com célula à mão", () => {
    expect(estadoDaGrade(com({ distribuida: true }))).toEqual({ tipo: "nao_fecha", soma: 72 }); // 8/16/24/24 com 74 e marca ausente
    expect(estadoDaGrade(com({ distribuida: true, marca: MARCA }))).toEqual({ tipo: "nao_fecha", soma: 72 });
    expect(estadoDaGrade(com({ distribuida: true, grades: g6(8, 16, 25, 25), totalPor: "u2" }))).toEqual({ tipo: "ok" }); // a soma das lojas fecha o pç (maior resto)
    expect(estadoDaGrade(com({ distribuida: true, grades: g6(8, 16, 25, 25), celulaManualDist: true }))).toEqual({ tipo: "fora" });
  });
  it("sem proporção: só 'não fecha', 'fora' e 'ok' (a divisão por igual não tem sobra)", () => {
    const sem = { proporcoes: {} as Record<string, number> };
    expect(estadoDaGrade(com({ ...sem, grades: g6(2, 2, 2, 2, 1, 1), total: 10 }))).toEqual({ tipo: "ok" });
    expect(estadoDaGrade(com({ ...sem, grades: g6(5, 1, 1, 1, 1, 1), total: 10 }))).toEqual({ tipo: "fora" });
    expect(estadoDaGrade(com({ ...sem, grades: g6(2, 2, 2, 2, 1, 1), total: 11, marca: MARCA }))).toEqual({ tipo: "nao_fecha", soma: 10 });
  });
  it("não muta a entrada e aceita grades nulas", () => {
    const e = com({ grades: null, total: 74 });
    expect(estadoDaGrade(e)).toEqual({ tipo: "nao_fecha", soma: 0 });
  });
});

describe("textoEstado — textos EXATOS e plural", () => {
  const nomes: Record<string, string> = { u1: "Ana Lima", u2: "Bruno" };
  const nomeDe = (id: string | null) => (id ? (nomes[id] ?? null) : null);
  const data = (iso: string) => (iso === "2026-12-16T13:00:00.000Z" ? "16/12/2026" : iso);
  const t = (e: Parameters<typeof textoEstado>[0]) => textoEstado(e, nomeDe, data);

  it("não fecha / fora da proporção: o rótulo de hoje; ok = nada", () => {
    expect(t({ tipo: "nao_fecha", soma: 40 })).toBe("não fecha");
    expect(t({ tipo: "fora" })).toBe("fora da proporção");
    expect(t({ tipo: "ok" })).toBeNull();
  });
  it("sobra: 'Sobram {x} peças pela proporção nesse total' (x = 1: 'Sobra 1 peça …')", () => {
    expect(t({ tipo: "sobra", sobra: 2 })).toBe("Sobram 2 peças pela proporção nesse total");
    expect(t({ tipo: "sobra", sobra: 1 })).toBe("Sobra 1 peça pela proporção nesse total");
    expect(t({ tipo: "sobra", sobra: 17 })).toBe("Sobram 17 peças pela proporção nesse total");
  });
  it("confirmada: 'Confirmado por {nome} em {data} · sobram {x}' (x = 1: 'sobra 1'); sem nome: 'Confirmado em {data} · …'", () => {
    const em = "2026-12-16T13:00:00.000Z";
    expect(t({ tipo: "confirmada", sobra: 2, por: "u1", em })).toBe("Confirmado por Ana Lima em 16/12/2026 · sobram 2");
    expect(t({ tipo: "confirmada", sobra: 1, por: "u1", em })).toBe("Confirmado por Ana Lima em 16/12/2026 · sobra 1");
    expect(t({ tipo: "confirmada", sobra: 3, por: null, em })).toBe("Confirmado em 16/12/2026 · sobram 3");
    expect(t({ tipo: "confirmada", sobra: 1, por: "removido", em })).toBe("Confirmado em 16/12/2026 · sobra 1"); // usuário sem linha = sem nome
  });
  it("não encaixa: '{nome}, esta cor está com total que não se encaixa na proporção, sobrando {x} peças.' (x = 1: 'sobrando 1 peça.'); sem nome: 'Esta cor …'", () => {
    expect(t({ tipo: "nao_encaixa", sobra: 2, por: "u2" })).toBe("Bruno, esta cor está com total que não se encaixa na proporção, sobrando 2 peças.");
    expect(t({ tipo: "nao_encaixa", sobra: 1, por: "u2" })).toBe("Bruno, esta cor está com total que não se encaixa na proporção, sobrando 1 peça.");
    expect(t({ tipo: "nao_encaixa", sobra: 2, por: null })).toBe("Esta cor está com total que não se encaixa na proporção, sobrando 2 peças.");
    expect(t({ tipo: "nao_encaixa", sobra: 1, por: "removido" })).toBe("Esta cor está com total que não se encaixa na proporção, sobrando 1 peça.");
    // nome em branco = sem nome
    expect(textoEstado({ tipo: "nao_encaixa", sobra: 2, por: "u9" }, () => "   ", data)).toBe("Esta cor está com total que não se encaixa na proporção, sobrando 2 peças.");
  });
});

describe("TEXTOS_SOBRA — os textos do diálogo (vão à aprovação do dono na prévia)", () => {
  it("título, descrição, lista vazia e botões", () => {
    expect(TEXTOS_SOBRA.titulo).toBe("Confirmar a sobra pela proporção?");
    expect(TEXTOS_SOBRA.descricao).toBe("O total digitado continua valendo para o tecido e o pedido; a grade fica exatamente na proporção. Confira cada cor:");
    expect(TEXTOS_SOBRA.vazio).toBe("Nenhuma cor com sobra agora.");
    expect(TEXTOS_SOBRA.confirmar).toBe("Confirmar");
    expect(TEXTOS_SOBRA.cancelar).toBe("Cancelar");
  });
  it("os rótulos de cada cor (um lugar só para o dono aprovar)", () => {
    expect([TEXTOS_SOBRA.total, TEXTOS_SOBRA.sku, TEXTOS_SOBRA.cor, TEXTOS_SOBRA.proporcao]).toEqual(["Total", "SKU", "Cor", "Proporção"]);
  });
});

describe("proporcaoTexto / gradeDoItem / sobraDoItem / resultadoDoDialogo", () => {
  const item = (chave: string, total: number, extra: Partial<ItemSobra> = {}): ItemSobra => ({
    chave,
    fotoPath: null,
    nome: `Modelo ${chave}`,
    sku: null,
    cor: `Cor ${chave}`,
    proporcoes: P1233,
    tamanhos: GRADE_6,
    tipo: "letra",
    total,
    ...extra,
  });

  it("proporcaoTexto: os pesos > 0 na ordem da grade, como o dono digita ('1-2-3-3'); sem proporção = '—'", () => {
    expect(proporcaoTexto(P1233, GRADE_6)).toBe("1-2-3-3");
    expect(proporcaoTexto(g6(2, 4, 6, 6), GRADE_6)).toBe("2-4-6-6"); // a proporção gravada, não a reduzida
    expect(proporcaoTexto({ PPP: 1, PP: 2, P: 3, M: 3 }, GRADE_6)).toBe("1-2-3-3"); // chave legada
    expect(proporcaoTexto({ "36": 2, "38": 2, "40": 1 }, GRADE_ARK)).toBe("2-2-1");
    expect(proporcaoTexto(null, GRADE_6)).toBe("—");
    expect(proporcaoTexto({}, GRADE_6)).toBe("—");
  });

  it("gradeDoItem / sobraDoItem: a conta nova do item (refaz a grade ali mesmo ao editar o total)", () => {
    expect(gradeDoItem(item("a", 74), 74)).toEqual(g6(8, 16, 24, 24));
    expect(gradeDoItem(item("a", 74), 72)).toEqual(g6(8, 16, 24, 24));
    expect(sobraDoItem(item("a", 74), 74)).toBe(2);
    expect(sobraDoItem(item("a", 74), 72)).toBe(0);
    expect(sobraDoItem(item("a", 74), 75)).toBe(3);
  });

  it("resultadoDoDialogo: sem edição → nenhum total muda e todas as cores seguem confirmadas", () => {
    const itens = [item("a", 74), item("b", 83)];
    expect(resultadoDoDialogo(itens, {})).toEqual({ totais: {}, confirmadas: ["a", "b"] });
    expect(resultadoDoDialogo(itens, { a: 74, b: 83 })).toEqual({ totais: {}, confirmadas: ["a", "b"] }); // igual ao original não é edição
  });
  it("editar 74 → 72 tira a cor da lista e vale o 72; 74 → 75 continua com sobra (3)", () => {
    const itens = [item("a", 74), item("b", 83)];
    expect(resultadoDoDialogo(itens, { a: 72 })).toEqual({ totais: { a: 72 }, confirmadas: ["b"] });
    expect(resultadoDoDialogo(itens, { a: 75 })).toEqual({ totais: { a: 75 }, confirmadas: ["a", "b"] });
    expect(sobraDoItem(itens[0], 75)).toBe(3);
    expect(resultadoDoDialogo(itens, { a: 72, b: 81 })).toEqual({ totais: { a: 72, b: 81 }, confirmadas: [] }); // todas saíram: só os totais editados vão
  });
  it("total editado inválido (vazio, 0, negativo, NaN) é ignorado: vale o original", () => {
    const itens = [item("a", 74)];
    expect(resultadoDoDialogo(itens, { a: 0 })).toEqual({ totais: {}, confirmadas: ["a"] });
    expect(resultadoDoDialogo(itens, { a: -5 })).toEqual({ totais: {}, confirmadas: ["a"] });
    expect(resultadoDoDialogo(itens, { a: NaN })).toEqual({ totais: {}, confirmadas: ["a"] });
  });
  it("lista de itens vazia ou nula: nada a confirmar", () => {
    expect(resultadoDoDialogo([], { a: 5 })).toEqual({ totais: {}, confirmadas: [] });
  });
  it("cada item usa a SUA proporção/grade (vaga Ark em número)", () => {
    const ark = item("v", 101, { proporcoes: { "36": 2, "38": 2, "40": 1 }, tamanhos: GRADE_ARK, tipo: "numero" });
    expect(resultadoDoDialogo([ark], {})).toEqual({ totais: {}, confirmadas: ["v"] }); // 101 = 100 + 1
    expect(resultadoDoDialogo([ark], { v: 100 })).toEqual({ totais: { v: 100 }, confirmadas: [] });
  });
});
