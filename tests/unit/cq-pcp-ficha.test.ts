// Tarefa 14 do Deploy F (CQ do PCP) — o ESTADO do Sheet "Medidas da Peça" (`src/lib/cq-pcp-ficha.ts`, puro: sem React, sem Supabase).
// O Sheet guarda cada célula como TEXTO (a pessoa pode digitar "abc" ou "38,5"); aqui se confere a ida e a volta entre o texto e as linhas da RPC,
// a assinatura que diz "tem alteração não salva" e o que o cabeçalho (grade real por cor) lê da linha crua do modelo.
import { describe, it, expect } from "vitest";
import {
  assinaturaDaFicha,
  chaveDaCelula,
  cmParaTexto,
  colunasDaGradeReal,
  deEdit,
  estadoInicial,
  gradeRealPorCor,
  paraEdit,
  rotuloDaColuna,
  textoNaSaida,
} from "@/lib/cq-pcp-ficha";
import { colunasDoSheet, parseCm, type CqPcpLinha, type CqPcpRegistro } from "@/lib/cq-pcp";

const linha = (chave: string, rotulo: string, medidas: { tam: string; cm: number }[] = [], manual = false): CqPcpLinha => ({ chave, rotulo, manual, medidas });
const registro = (linhas: CqPcpLinha[], over: Partial<CqPcpRegistro> = {}): CqPcpRegistro => ({
  id: "r1", modelo_id: "m1", status: "pendente", linhas, rev: 2, confirmado_em: null, confirmado_por_nome: null, reaberto_em: null, reaberto_por_nome: null, ...over,
});
const COLUNAS = ["34|PPP", "36|PP", "38|P", "40|M"];

describe("cmParaTexto: número guardado → o que aparece na célula (vírgula, sem zero sobrando)", () => {
  it("vírgula decimal; inteiro sem casas; 0 é medida e aparece", () => {
    expect(cmParaTexto(38.5)).toBe("38,5");
    expect(cmParaTexto(90)).toBe("90");
    expect(cmParaTexto(0)).toBe("0");
    expect(cmParaTexto(12.05)).toBe("12,05");
  });
  // Ajuste da prévia (dono, 29/dez): "por padrão exibir , para decimais e . para milhares".
  it("ponto de milhar: 1234.5 → '1.234,5'; 9999 → '9.999'; 1000 → '1.000'; 999 e 999,5 sem ponto", () => {
    expect(cmParaTexto(1234.5)).toBe("1.234,5");
    expect(cmParaTexto(9999)).toBe("9.999");
    expect(cmParaTexto(1000)).toBe("1.000");
    expect(cmParaTexto(9999.99)).toBe("9.999,99");
    expect(cmParaTexto(999)).toBe("999");
    expect(cmParaTexto(999.5)).toBe("999,5");
  });
  it("o texto que a ficha mostra volta ao MESMO número pelo parseCm (ida e volta, sem ambiguidade com o milhar)", () => {
    for (const cm of [0, 0.05, 0.5, 12, 38.5, 92, 999, 999.99, 1000, 1234.5, 1234.56, 5000, 9999]) {
      expect(parseCm(cmParaTexto(cm))).toBe(cm);
    }
  });
  it("textoNaSaida: valor válido → o texto no padrão da ficha; vazio e inválido ficam como foram digitados", () => {
    expect(textoNaSaida("92.5")).toBe("92,5");
    expect(textoNaSaida("92,50")).toBe("92,5");
    expect(textoNaSaida(" 1234.5 ")).toBe("1.234,5");
    expect(textoNaSaida("1.234")).toBe("1.234");
    expect(textoNaSaida("1234")).toBe("1.234");
    expect(textoNaSaida("92")).toBe("92");
    expect(textoNaSaida("0,0")).toBe("0");
    expect(textoNaSaida("")).toBe("");
    expect(textoNaSaida("abc")).toBe("abc");
    expect(textoNaSaida("1.234.5")).toBe("1.234.5");
    expect(textoNaSaida("12,345")).toBe("12,345");
    expect(textoNaSaida("10000")).toBe("10000");
  });
});

describe("paraEdit / deEdit: texto da célula ⇄ linhas da RPC", () => {
  it("ida e volta: o que veio do servidor volta igual (na ordem das colunas)", () => {
    const guardado = [linha("busto", "BUSTO", [{ tam: "36|PP", cm: 88.5 }, { tam: "38|P", cm: 92 }]), linha("m-cos", "Cós", [{ tam: "40|M", cm: 0 }], true)];
    const edit = paraEdit(guardado);
    expect(edit[0].celulas[chaveDaCelula("busto", "36|PP")]).toBeUndefined(); // a célula é por TAMANHO dentro da linha
    expect(edit[0].celulas["36|PP"]).toBe("88,5");
    const { linhas, invalidas } = deEdit(edit, COLUNAS);
    expect(invalidas.size).toBe(0);
    expect(linhas).toEqual(guardado);
  });

  it("célula vazia = sem medida (a linha fica, a medida não); espaço em volta é aparado; vírgula e ponto valem", () => {
    const edit = [{ chave: "busto", rotulo: "BUSTO", manual: false, celulas: { "34|PPP": "", "36|PP": "  40,25 ", "38|P": "41.5" } }];
    expect(deEdit(edit, COLUNAS).linhas).toEqual([linha("busto", "BUSTO", [{ tam: "36|PP", cm: 40.25 }, { tam: "38|P", cm: 41.5 }])]);
  });

  it("texto inválido ('abc', '-1', '10000', '1,234') sai da RPC e é marcado como inválido pela chave da linha e do tamanho", () => {
    const edit = [{ chave: "busto", rotulo: "BUSTO", manual: false, celulas: { "34|PPP": "abc", "36|PP": "-1", "38|P": "10000", "40|M": "1,234" } }];
    const { linhas, invalidas } = deEdit(edit, COLUNAS);
    expect(linhas[0].medidas).toEqual([]);
    expect([...invalidas].sort()).toEqual(["busto|34|PPP", "busto|36|PP", "busto|38|P", "busto|40|M"].sort());
  });

  it("a ordem das medidas é a das COLUNAS (estável: um rascunho idêntico não vira outro jsonb); tamanho fora das colunas vai depois", () => {
    const edit = [{ chave: "busto", rotulo: "BUSTO", manual: false, celulas: { "40|M": "4", "xx": "9", "34|PPP": "1" } }];
    expect(deEdit(edit, COLUNAS).linhas[0].medidas.map((m) => m.tam)).toEqual(["34|PPP", "40|M", "xx"]);
  });

  it("não mexe na entrada", () => {
    const edit = paraEdit([linha("busto", "BUSTO", [{ tam: "38|P", cm: 90 }])]);
    const antes = JSON.stringify(edit);
    deEdit(edit, COLUNAS);
    expect(JSON.stringify(edit)).toBe(antes);
  });
});

describe("estadoInicial: o estado do Sheet nasce do registro, com as 5 padrão em peça comum", () => {
  it("sem registro: peça comum = 5 padrão vazias; acessório = nenhuma linha", () => {
    expect(estadoInicial(null, false).map((l) => l.chave)).toEqual(["ombro_a_ombro", "busto", "cintura", "quadril", "comprimento_total"]);
    expect(estadoInicial(null, true)).toEqual([]);
  });

  it("registro antigo sem as 5 padrão: elas entram antes das manuais, e as medidas guardadas continuam", () => {
    const e = estadoInicial(registro([linha("m-cos", "Cós", [{ tam: "38|P", cm: 70 }], true)]), false);
    expect(e.map((l) => l.chave)).toEqual(["ombro_a_ombro", "busto", "cintura", "quadril", "comprimento_total", "m-cos"]);
    expect(e[5].celulas["38|P"]).toBe("70");
  });
});

describe("assinaturaDaFicha: 'tem alteração não salva?' compara por VALOR, não por texto nem por ordem de coluna", () => {
  const base = () => estadoInicial(registro([linha("busto", "BUSTO", [{ tam: "38|P", cm: 38.5 }, { tam: "40|M", cm: 40 }])]), false);

  it("igual ao de partida = mesma assinatura (a ficha NÃO abre suja)", () => {
    expect(assinaturaDaFicha(base())).toBe(assinaturaDaFicha(estadoInicial(registro([linha("busto", "BUSTO", [{ tam: "38|P", cm: 38.5 }, { tam: "40|M", cm: 40 }])]), false)));
  });

  it("'38,50' no lugar de 38,5 é o mesmo valor: não suja; apagar e redigitar o mesmo valor também não", () => {
    const e = base();
    e[1].celulas["38|P"] = "38,50";
    expect(assinaturaDaFicha(e)).toBe(assinaturaDaFicha(base()));
  });

  it("mudar um valor, apagar uma célula, texto inválido, adicionar ou renomear linha → assinatura diferente", () => {
    const a = assinaturaDaFicha(base());
    const mudou = base(); mudou[1].celulas["38|P"] = "39"; expect(assinaturaDaFicha(mudou)).not.toBe(a);
    const apagou = base(); apagou[1].celulas["38|P"] = ""; expect(assinaturaDaFicha(apagou)).not.toBe(a);
    const invalido = base(); invalido[1].celulas["38|P"] = "abc"; expect(assinaturaDaFicha(invalido)).not.toBe(a);
    const nova = base(); nova.push({ chave: "m-x", rotulo: "X", manual: true, celulas: {} }); expect(assinaturaDaFicha(nova)).not.toBe(a);
    const renomeou = base(); renomeou.push({ chave: "m-x", rotulo: "X", manual: true, celulas: {} });
    const renomeou2 = base(); renomeou2.push({ chave: "m-x", rotulo: "Y", manual: true, celulas: {} });
    expect(assinaturaDaFicha(renomeou)).not.toBe(assinaturaDaFicha(renomeou2));
  });

  it("adicionar uma linha e remover de volta = a assinatura de partida", () => {
    const e = base();
    e.push({ chave: "m-x", rotulo: "X", manual: true, celulas: {} });
    e.pop();
    expect(assinaturaDaFicha(e)).toBe(assinaturaDaFicha(base()));
  });
});

describe("cabeçalho: a grade real por cor × tamanho (da linha crua do modelo)", () => {
  const cad = {
    cad_grades: [
      { variante_numero: 2, grades_reais: { "38|P": 3, "40|M": 2 }, grade_total_real: 5 },
      { variante_numero: 1, grades_reais: { "38|P": 4 }, grade_total_real: 99 }, // o escalar guardado NÃO manda: a soma do que se vê manda
    ],
    cad_tecidos: [{ tipo: "tecido", numero: 1, cad_tecido_variantes: [
      { ordem: 1, variantes_tecido: { nome_variante: "Linho", cor: { nome: "Azul" }, apelido: { nome: "Claro" } } },
      { ordem: 2, variantes_tecido: { nome_variante: null, cor: { nome: "Rosa" }, apelido: null } },
    ] }],
  };

  it("PP: cor pelo Tecido 1 (ordem = variante_numero), linhas na ordem da cor, total = soma das células, total geral e por tamanho", () => {
    const g = gradeRealPorCor({ origem: "interno", cad, produtos_acabados: null, produtos_importados: null } as any);
    expect(g.linhas.map((l) => l.numero)).toEqual([1, 2]);
    expect(g.linhas[0].rotulo).toBe("1 - Linho - Azul - Claro");
    expect(g.linhas[1].rotulo).toBe("2 - Rosa");
    expect(g.linhas.map((l) => l.total)).toEqual([4, 5]);
    expect(g.total).toBe(9);
    expect(g.porTamanho).toEqual({ "38|P": 7, "40|M": 2 });
  });

  it("PA/PI: cor pelas variantes do produto vinculado; sem nome da cor = 'Cor N' (nunca vazio)", () => {
    const g = gradeRealPorCor({
      origem: "revenda", cad: { cad_grades: [{ variante_numero: 1, grades_reais: { "38|P": 1 }, grade_total_real: 1 }, { variante_numero: 7, grades_reais: { "38|P": 2 }, grade_total_real: 2 }], cad_tecidos: [] },
      produtos_acabados: [{ produto_acabado_variantes: [{ ordem: 1, cor: { nome: "Preto" }, apelido: null }] }], produtos_importados: [],
    } as any);
    expect(g.linhas.map((l) => l.rotulo)).toEqual(["1 - Preto", "Cor 7"]);
  });

  it("variante sem nenhuma peça fica de fora; sem grade real nenhuma = lista vazia e total 0; grades_reais torto não quebra", () => {
    const g = gradeRealPorCor({ origem: "interno", cad: { cad_grades: [{ variante_numero: 1, grades_reais: {}, grade_total_real: 0 }, { variante_numero: 2, grades_reais: null, grade_total_real: null }], cad_tecidos: [] } } as any);
    expect(g.linhas).toEqual([]);
    expect(g.total).toBe(0);
    expect(gradeRealPorCor({ origem: "interno", cad: null } as any).linhas).toEqual([]);
    expect(gradeRealPorCor({ origem: "interno", cad: { cad_grades: [{ variante_numero: 1, grades_reais: { "38|P": "x", "40|M": 2 } }] } } as any).total).toBe(2);
  });

  it("as colunas da grade real: as visíveis do produto MAIS todo tamanho com peça que não está nelas; acessório = UN", () => {
    const g = gradeRealPorCor({ origem: "interno", cad: { cad_grades: [{ variante_numero: 1, grades_reais: { "44|GG": 1, UN: 2 } }] } } as any);
    expect(colunasDaGradeReal(["36|PP", "38|P"], g, false)).toEqual(["36|PP", "38|P", "44|GG", "UN"]);
    expect(colunasDaGradeReal(["36|PP"], g, true)).toEqual(["UN", "44|GG"]);
  });
});

describe("as colunas da tabela de Medidas = as da Grade Real (decisão do dono 29/dez: um tamanho com peça fora da grade da loja também ganha coluna)", () => {
  const g = gradeRealPorCor({ origem: "interno", cad: { cad_grades: [{ variante_numero: 1, grades_reais: { "36|PP": 1, "46|XGG": 2, "48|XXG": 1 } }] } } as any);
  const grade = ["34|PPP", "36|PP", "38|P"];

  it("mesma lista, mesma ordem: a grade da loja, depois os com peça fora dela; a medida SALVA só em outro tamanho vai ao fim", () => {
    const grandeza = colunasDaGradeReal(grade, g, false);
    expect(grandeza).toEqual(["34|PPP", "36|PP", "38|P", "46|XGG", "48|XXG"]);
    expect(colunasDoSheet(grandeza, [], false)).toEqual(grandeza);
    expect(colunasDoSheet(grandeza, [linha("busto", "BUSTO", [{ tam: "60|EXXXG", cm: 1 }, { tam: "46|XGG", cm: 2 }])], false)).toEqual([...grandeza, "60|EXXXG"]);
  });

  it("só tamanhos da grade: nenhuma coluna a mais", () => {
    const dentro = gradeRealPorCor({ origem: "interno", cad: { cad_grades: [{ variante_numero: 1, grades_reais: { "34|PPP": 1, "38|P": 2 } }] } } as any);
    expect(colunasDoSheet(colunasDaGradeReal(grade, dentro, false), [], false)).toEqual(grade);
  });

  it("deEdit manda a medida do tamanho de fora da grade com a chave cheia (a coluna não descarta nada)", () => {
    const colunas = colunasDoSheet(colunasDaGradeReal(grade, g, false), [], false);
    const r = deEdit([{ chave: "busto", rotulo: "BUSTO", manual: false, celulas: { "46|XGG": "98,5", "36|PP": "90" } }], colunas);
    expect(r.invalidas.size).toBe(0);
    expect(r.linhas[0].medidas).toEqual([{ tam: "36|PP", cm: 90 }, { tam: "46|XGG", cm: 98.5 }]);
  });
});

describe("rotuloDaColuna: o título do tamanho, o mesmo nas duas tabelas", () => {
  it("o lado do 'Tamanho em' do produto, também para o tamanho que a grade da loja não tem mais", () => {
    expect(rotuloDaColuna("46|XGG", "letra")).toBe("XGG");
    expect(rotuloDaColuna("46|XGG", "numero")).toBe("46");
    expect(rotuloDaColuna("UN", "numero")).toBe("UN");
    expect(rotuloDaColuna("50", "letra")).toBe("50"); // solto, sem o outro lado: a própria chave
  });

  it("chave sem lado conhecido nunca mostra o '|' cru (vira '/', como na Auditoria)", () => {
    expect(rotuloDaColuna("|", "letra")).not.toContain("|");
    expect(rotuloDaColuna("46|XGG", "letra")).not.toContain("|");
  });
});
