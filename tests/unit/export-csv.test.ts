import { describe, it, expect } from "vitest";
import { montarCsv, montarMatriz, montarArquivo } from "@/lib/integracao/export";
import { colunasDaPrevia } from "@/lib/exportar/grade-nivel";
import { ladoTamanho } from "@/lib/tamanho";

const ROT = new Map([["nome", "Nome"], ["ref_sku", "REF / SKU"], ["grade_planejada", "Grade planejada"]]);
const NOME_ABA = { "1": "SKU", "2": "Até cor" };
const KEYS = new Set(["nome", "ref_sku", "grade_planejada"]);

describe("montarCsv", () => {
  it("separador ';', linhas em CRLF e BOM UTF-8 no início", () => {
    const csv = montarCsv([["Nome", "REF"], ["Blusa", "A1"]]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe("Nome;REF\r\nBlusa;A1");
  });
  it("célula com ';' vai entre aspas (vírgula e ponto ficam soltos)", () => {
    expect(montarCsv([["a; b, c.", "x"]]).slice(1)).toBe('"a; b, c.";x');
  });
  it("vírgula sozinha NÃO força aspas (o separador é ';')", () => {
    expect(montarCsv([["a, b", "x"]]).slice(1)).toBe("a, b;x");
  });
  it("aspas internas são duplicadas", () => {
    expect(montarCsv([['diz "oi"']]).slice(1)).toBe('"diz ""oi"""');
  });
  it("quebra de linha (LF/CR) na célula é protegida por aspas", () => {
    expect(montarCsv([["l1\nl2", "m1\rm2"]]).slice(1)).toBe('"l1\nl2";"m1\rm2"');
  });
  it("cabeçalho também é citado quando precisa", () => {
    expect(montarCsv([["A; B", "C"]]).slice(1)).toBe('"A; B";C');
  });
  it("anti-injection preservado: =x vira '=x (montarMatriz) e o quoting vem DEPOIS", () => {
    const m = montarMatriz([{ nome: "=cmd" }, { nome: '=HYPERLINK("u";"v")' }], ["nome"], ROT);
    const linhas = montarCsv(m).slice(1).split("\r\n");
    expect(linhas[1]).toBe("'=cmd");
    expect(linhas[2]).toBe('"\'=HYPERLINK(""u"";""v"")"'); // apóstrofo + aspas duplicadas + citada por causa do ';'
  });
  it("campo 'a; b, c' sai protegido na linha de dados", () => {
    const csv = montarCsv(montarMatriz([{ nome: "a; b, c", ref_sku: "ok" }], ["nome", "ref_sku"], ROT)).slice(1);
    expect(csv).toBe('Nome;REF / SKU\r\n"a; b, c";ok');
  });
});

describe("montarArquivo — arquivo == prévia", () => {
  const dados = {
    // ordem do servidor: escalares + dinâmicas de grade (tamanho × [plan, real])
    colunas: ["nome", "ref_sku", "gplan__40|M", "greal__40|M", "gplan__42|G", "greal__42|G"],
    niveis: {
      "2": [{ nome: "Blusa", ref_sku: "A-AZ", "gplan__40|M": 3, "greal__40|M": 2, "gplan__42|G": 4, "greal__42|G": 0 }],
    },
  };
  const ladoDe = (t: string) => ladoTamanho(t, "letra");

  it("as colunas de grade ENTRAM, com rótulo da prévia (não a chave crua)", () => {
    const a = montarArquivo(dados, ["2"], "exp", {
      rotulos: ROT, nomeAba: NOME_ABA, keysValidas: KEYS, colunasSel: ["nome", "ref_sku"], ladoDe,
    })!;
    expect(a.tipo).toBe("csv");
    expect(a.nome).toBe("exp.csv");
    expect(a.abas[0].matriz[0]).toEqual(["Nome", "REF / SKU", "M (plan)", "M (real)", "G (plan)", "G (real)"]);
    expect(a.abas[0].matriz[1]).toEqual(["Blusa", "A-AZ", "3", "2", "4", "0"]);
    expect(a.csv!.slice(1).split("\r\n")[0]).toBe("Nome;REF / SKU;M (plan);M (real);G (plan);G (real)");
  });

  it("mesmo conjunto e ordem de colunas que a prévia (colunasDaPrevia), com a ordem do usuário diferente da do servidor", () => {
    const colunasSel = ["ref_sku", "nome"]; // usuário reordenou
    const previa = colunasDaPrevia(colunasSel, dados.colunas);
    expect(previa).toEqual(["ref_sku", "nome", "gplan__40|M", "greal__40|M", "gplan__42|G", "greal__42|G"]);
    const a = montarArquivo(dados, ["2"], "exp", {
      rotulos: ROT, nomeAba: NOME_ABA, keysValidas: KEYS, colunasSel, ladoDe,
    })!;
    expect(a.abas[0].matriz[0]).toEqual(["REF / SKU", "Nome", "M (plan)", "M (real)", "G (plan)", "G (real)"]);
    expect(a.abas[0].matriz[0]).toHaveLength(previa.length);
    expect(a.abas[0].matriz[1].slice(0, 2)).toEqual(["A-AZ", "Blusa"]);
  });

  it("escalar marcado que o servidor não devolveu não aparece", () => {
    const a = montarArquivo({ colunas: ["nome"], niveis: { "1": [{ nome: "x" }] } }, ["1"], "exp", {
      rotulos: ROT, nomeAba: NOME_ABA, keysValidas: KEYS, colunasSel: ["nome", "ref_sku"], ladoDe,
    })!;
    expect(a.abas[0].matriz[0]).toEqual(["Nome"]);
  });

  it("sem colunasSel (Armário etc.) vale dados.colunas filtrado pelo catálogo, como antes", () => {
    const a = montarArquivo({ colunas: ["nome", "fora"], niveis: { "1": [{ nome: "x", fora: "y" }] } }, ["1"], "exp", {
      rotulos: ROT, nomeAba: NOME_ABA, keysValidas: KEYS,
    })!;
    expect(a.abas[0].matriz[0]).toEqual(["Nome"]);
  });

  it("2+ níveis seguem .xlsx com 1 aba por nível; nenhum nível = null", () => {
    const d = { colunas: ["nome"], niveis: { "1": [{ nome: "a" }], "2": [{ nome: "b" }] } };
    const o = { rotulos: ROT, nomeAba: NOME_ABA, keysValidas: KEYS };
    const a = montarArquivo(d, ["1", "2"], "exp", o)!;
    expect(a.tipo).toBe("xlsx");
    expect(a.nome).toBe("exp.xlsx");
    expect(a.abas.map((x) => x.nome)).toEqual(["SKU", "Até cor"]);
    expect(montarArquivo(d, ["3"], "exp", o)).toBeNull();
  });
});
