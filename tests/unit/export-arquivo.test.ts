import { describe, it, expect, vi, beforeEach } from "vitest";
import * as XLSX from "xlsx";
import { montarMatriz, baixarExport } from "@/lib/integracao/export";
import { rotulosDoTipo, keysValidasDoTipo, catalogoDoTipo } from "@/lib/exportar/campos-por-tipo";
import { estilosVermelho } from "@/lib/exportar/obrigatorios";
import {
  aplicarEstilos, COR_FALTA_OBRIGATORIO, COR_VARIANTE_COM_MESES, type EstiloAplicado, type EstilosExport,
} from "@/lib/integracao/export-estilo";

// `XLSX.writeFile` dispararia o download no navegador: captura (workbook, nome) e deixa o resto do xlsx real (o arquivo é lido de volta no teste).
const writeFile = vi.hoisted(() => vi.fn());
// `baixarExport` grava com o fork `xlsx-js-style` (CJS: o namespace só tem `default` = module.exports, então o mock lê `.default`); o `xlsx` oficial
// fica real (é ele que LÊ o arquivo de volta nos testes).
vi.mock("xlsx-js-style", async (orig) => {
  const m = (await orig()) as { default?: Record<string, unknown> };
  const real = m.default ?? (m as Record<string, unknown>);
  return { default: { ...real, writeFile } };
});

// O produto passa o SEU mapa de rótulos (catálogo do produto) — prova de que a saída segue igual.
const ROT = rotulosDoTipo("produto");

describe("montarMatriz", () => {
  it("cabeçalho = rótulos dos campos; 1 linha por item, na ordem dos campos", () => {
    const linhas = [{ nome: "Blusa", ref_sku: "OPVL1" }, { nome: "Saia", ref_sku: "OPSL2" }];
    const m = montarMatriz(linhas, ["nome", "ref_sku"], ROT);
    expect(m[0]).toEqual(["Nome", "REF / SKU"]); // rótulos do catálogo
    expect(m[1]).toEqual(["Blusa", "OPVL1"]);
    expect(m[2]).toEqual(["Saia", "OPSL2"]);
  });
  it("valor ausente vira string vazia", () => {
    const m = montarMatriz([{ nome: "X" }], ["nome", "ref_sku"], ROT);
    expect(m[1]).toEqual(["X", ""]);
  });
  it("mantém a ordem de `campos`, não a das chaves do objeto", () => {
    const m = montarMatriz([{ nome: "A", ref_sku: "B" }], ["ref_sku", "nome"], ROT);
    expect(m[0]).toEqual(["REF / SKU", "Nome"]);
    expect(m[1]).toEqual(["B", "A"]);
  });
  it("key fora do catálogo usa a própria key como rótulo; null vira vazio; número segue número", () => {
    const m = montarMatriz([{ zzz: null, preco_venda: 12.5 }], ["zzz", "preco_venda"], ROT);
    expect(m[0]).toEqual(["zzz", "Preço de venda"]);
    expect(m[1]).toEqual(["", 12.5]); // número do servidor vai como NÚMERO (célula numérica no arquivo)
  });
  it("coluna dinâmica de grade ganha cabeçalho legível (lado do tamanho + plan/real), igual ao da prévia", () => {
    const m = montarMatriz([{ "gplan__40|M": 5, "greal__40|M": 4 }], ["gplan__40|M", "greal__40|M"], ROT);
    expect(m[0]).toEqual(["M (plan)", "M (real)"]);
    expect(m[1]).toEqual([5, 4]);
  });
});

describe("montarMatriz — CSV/formula injection no CABEÇALHO", () => {
  it("rótulo que começa com = + - @ ganha apóstrofo (o cabeçalho também carrega dado da loja: o lado letra do tamanho da grade)", () => {
    const m = montarMatriz([{}], ["a", "gplan__40|=EVIL", "greal__40|-X", "b"], new Map([["a", "=HYPERLINK(\"http://x\")"], ["b", "Normal"]]));
    expect(m[0]).toEqual(["'=HYPERLINK(\"http://x\")", "'=EVIL (plan)", "'-X (real)", "Normal"]);
  });
  it("rótulo normal (inclusive 'Serviço — valor (R$)') NÃO é alterado", () => {
    const m = montarMatriz([{}], ["servico_valor", "nome"], ROT);
    expect(m[0]).toEqual(["Serviço — valor (R$)", "Nome"]);
  });
});

describe("montarMatriz — CSV/formula injection", () => {
  it("célula começando com = + - @ ganha apóstrofo (vira texto no Excel)", () => {
    const linhas = [
      { nome: "=HYPERLINK(\"http://x\")" },
      { nome: "+1" },
      { nome: "-2" },
      { nome: "@cmd" },
      { nome: "Blusa normal" },
    ];
    const m = montarMatriz(linhas, ["nome"], ROT);
    expect(m[1][0]).toBe("'=HYPERLINK(\"http://x\")");
    expect(m[2][0]).toBe("'+1");
    expect(m[3][0]).toBe("'-2");
    expect(m[4][0]).toBe("'@cmd");
    expect(m[5][0]).toBe("Blusa normal"); // valor normal NÃO é alterado
  });
});

// ------------------------------------------------------------------------------------------------------------------------------------------
// baixarExport — o ARQUIVO (Task 4 do Configurar guiado): colunas de grade, colunas por nível, retorno true/false.
// ------------------------------------------------------------------------------------------------------------------------------------------
const NOME_ABA = { "1": "SKU", "2": "Até cor" } as Record<string, string>;
const OPTS = {
  rotulos: rotulosDoTipo("produto"),
  nomeAba: NOME_ABA,
  keysValidas: keysValidasDoTipo("produto"),
  catalogo: catalogoDoTipo("produto"),
};
let escrito: { wb: XLSX.WorkBook; nome: string; opts?: XLSX.WritingOptions } | null;
beforeEach(() => {
  escrito = null;
  writeFile.mockReset();
  writeFile.mockImplementation((wb: XLSX.WorkBook, nome: string, opts?: XLSX.WritingOptions) => { escrito = { wb, nome, opts }; });
});
/** O que foi para a aba: matriz de texto (1ª linha = cabeçalho). */
const aba = (nome: string): string[][] => XLSX.utils.sheet_to_json(escrito!.wb.Sheets[nome], { header: 1, raw: false }) as string[][];
const cabecalho = (nome: string) => aba(nome)[0];

describe("baixarExport — colunas dinâmicas de grade (gplan__/greal__) vão no arquivo", () => {
  const dados = {
    colunas: ["nome", "cor_base", "gplan__40|M", "greal__40|M", "gplan__42|G", "greal__42|G"],
    niveis: {
      "2": [{ nome: "Vestido", cor_base: "Azul", "gplan__40|M": 5, "greal__40|M": 4, "gplan__42|G": 7, "greal__42|G": null }],
    },
  };

  it("nível Cor (CSV): as colunas de grade entram, depois das normais, com cabeçalho legível (o mesmo da prévia)", async () => {
    expect(await baixarExport(dados, ["2"], "exp", OPTS)).toBe(true);
    expect(escrito?.nome).toBe("exp.csv");
    expect(cabecalho("Até cor")).toEqual(["Nome", "Cor base", "M (plan)", "M (real)", "G (plan)", "G (real)"]);
    expect(aba("Até cor")[1]).toEqual(["Vestido", "Azul", "5", "4", "7", ""]);
  });

  it("nível SKU também leva a grade (totais por tamanho); chave fora do catálogo que NÃO é de grade continua descartada", async () => {
    const d = {
      colunas: ["nome", "coluna_fora_do_catalogo", "gplan__40|M"],
      niveis: { "1": [{ nome: "Vestido", coluna_fora_do_catalogo: "x", "gplan__40|M": 12 }] },
    };
    await baixarExport(d, ["1"], "exp", OPTS);
    expect(cabecalho("SKU")).toEqual(["Nome", "M (plan)"]);
    expect(aba("SKU")[1]).toEqual(["Vestido", "12"]);
  });

  it("2 níveis: as duas abas levam as colunas de grade", async () => {
    const d = {
      colunas: ["nome", "gplan__40|M"],
      niveis: { "1": [{ nome: "V", "gplan__40|M": 9 }], "2": [{ nome: "V", "gplan__40|M": 4 }] },
    };
    await baixarExport(d, ["1", "2"], "exp", OPTS);
    expect(escrito?.nome).toBe("exp.xlsx");
    expect(cabecalho("SKU")).toEqual(["Nome", "M (plan)"]);
    expect(cabecalho("Até cor")).toEqual(["Nome", "M (plan)"]);
  });
});

describe("baixarExport — cada aba leva só as colunas que valem para o nível dela", () => {
  const COLUNAS = [
    "nome", "cor_base", "cor_apelido", "shooting_status", "shooting_data",
    "servico_nome", "servico_fornecedor", "servico_valor", "servico_status", "lancamento",
  ];
  const linha = {
    nome: "Vestido", cor_base: "Azul", cor_apelido: "Mar", shooting_status: "Sim", shooting_data: "10/12/2026",
    servico_nome: "Corte", servico_fornecedor: "PL", servico_valor: 10, servico_status: "Pendente", lancamento: "3",
  };
  const dados = { colunas: COLUNAS, niveis: { "1": [linha], "2": [linha] } };

  it("aba SKU sem Cor base/Cor apelido/Shooting/Data de shooting; aba Até cor sem as 4 de Serviço por linha", async () => {
    await baixarExport(dados, ["1", "2"], "exp", OPTS);
    const sku = cabecalho("SKU");
    const cor = cabecalho("Até cor");
    for (const r of ["Cor base", "Cor apelido", "Shooting", "Data de shooting"]) expect(sku, r).not.toContain(r);
    for (const r of ["Serviço", "Serviço — fornecedor", "Serviço — valor (R$)", "Serviço — status"]) expect(cor, r).not.toContain(r);
    // ordem recebida preservada; o que vale nos dois níveis está nos dois
    expect(sku).toEqual(["Nome", "Serviço", "Serviço — fornecedor", "Serviço — valor (R$)", "Serviço — status", "Lançamento"]);
    expect(cor).toEqual(["Nome", "Cor base", "Cor apelido", "Shooting", "Data de shooting", "Lançamento"]);
    // e as células andam junto das colunas (nada deslocado)
    expect(aba("SKU")[1]).toEqual(["Vestido", "Corte", "PL", "10", "Pendente", "3"]);
    expect(aba("Até cor")[1]).toEqual(["Vestido", "Azul", "Mar", "Sim", "10/12/2026", "3"]);
  });

  it("1 nível só (CSV) também filtra pelo nível", async () => {
    await baixarExport(dados, ["2"], "exp", OPTS);
    expect(escrito?.nome).toBe("exp.csv");
    expect(cabecalho("Até cor")).not.toContain("Serviço");
    expect(cabecalho("Até cor")).toContain("Cor base");
  });

  it("sem `catalogo` (Armário e quem não filtra por nível) o arquivo sai como sempre: todas as colunas em todas as abas", async () => {
    const { catalogo: _c, ...semCatalogo } = OPTS;
    await baixarExport(dados, ["1", "2"], "exp", semCatalogo);
    expect(cabecalho("SKU")).toHaveLength(COLUNAS.length);
    expect(cabecalho("Até cor")).toHaveLength(COLUNAS.length);
  });

  it("aba que ficaria SEM nenhuma coluna é pulada (nada de aba vazia); a extensão segue as abas escritas", async () => {
    const so = { colunas: ["cor_base"], niveis: { "1": [{ cor_base: "x" }], "2": [{ cor_base: "Azul" }] } };
    expect(await baixarExport(so, ["1", "2"], "exp", OPTS)).toBe(true);
    expect(escrito?.wb.SheetNames).toEqual(["Até cor"]);
    expect(escrito?.nome).toBe("exp.csv");
  });

  it("nenhum nível ficou com coluna que valha: não gera arquivo e devolve false", async () => {
    const so = { colunas: ["servico_nome"], niveis: { "2": [{ servico_nome: "Corte" }] } };
    expect(await baixarExport(so, ["2"], "exp", OPTS)).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("baixarExport — coluna Lançamento (Review Focus 6)", () => {
  const dados = {
    colunas: ["nome", "cor_base", "lancamento"],
    niveis: {
      "1": [{ nome: "Vestido", lancamento: "3" }],
      "2": [{ nome: "Vestido", cor_base: "Azul", lancamento: "3" }, { nome: "Vestido", cor_base: "Rosa", lancamento: "3" }],
    },
  };

  it("Excel de 2 abas: 'Lançamento' nas duas, com o MESMO valor no SKU e nas linhas de cor", async () => {
    expect(await baixarExport(dados, ["1", "2"], "exp", OPTS)).toBe(true);
    expect(escrito?.nome).toBe("exp.xlsx");
    const iSku = cabecalho("SKU").indexOf("Lançamento");
    const iCor = cabecalho("Até cor").indexOf("Lançamento");
    expect(iSku).toBeGreaterThanOrEqual(0);
    expect(iCor).toBeGreaterThanOrEqual(0);
    expect(aba("SKU")[1][iSku]).toBe("3");
    expect(aba("Até cor").slice(1).map((l) => l[iCor])).toEqual(["3", "3"]);
  });

  it("CSV (nível SKU): 'Lançamento' no cabeçalho e o número na linha; só o número (sem formatação)", async () => {
    await baixarExport(dados, ["1"], "exp", OPTS);
    expect(escrito?.nome).toBe("exp.csv");
    expect(aba("SKU")).toEqual([["Nome", "Lançamento"], ["Vestido", "3"]]);
  });

  it("CSV (nível Até cor): idem, repetido em cada cor", async () => {
    await baixarExport(dados, ["2"], "exp", OPTS);
    expect(aba("Até cor")).toEqual([["Nome", "Cor base", "Lançamento"], ["Vestido", "Azul", "3"], ["Vestido", "Rosa", "3"]]);
  });
});

describe("baixarExport — devolve se realmente gerou arquivo", () => {
  const dados = { colunas: ["nome"], niveis: { "1": [{ nome: "x" }] } };
  it("true quando escreveu", async () => {
    expect(await baixarExport(dados, ["1"], "exp", OPTS)).toBe(true);
    expect(writeFile).toHaveBeenCalledTimes(1);
  });
  it("false (e nada escrito) quando o nível marcado não veio na resposta", async () => {
    expect(await baixarExport(dados, ["2"], "exp", OPTS)).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });
  it("false quando nenhum nível está marcado", async () => {
    expect(await baixarExport(dados, [], "exp", OPTS)).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });
  it("nível que existe mas está vazio (0 itens) segue gerando o arquivo só com o cabeçalho (como antes)", async () => {
    expect(await baixarExport({ colunas: ["nome"], niveis: { "1": [] } }, ["1"], "exp", OPTS)).toBe(true);
    expect(aba("SKU")).toEqual([["Nome"]]);
  });
});

// Review Focus 4 (no ARQUIVO): tecido/aviamento/insumo — a aba do cabeçalho perde SÓ as colunas de variante (que ficam vazias nela); nenhuma coluna de
// cabeçalho some, e a aba da variante leva tudo.
describe.each(["tecido", "aviamento", "insumo"] as const)("baixarExport — %s: filtro por nível só tira as colunas de variante da aba do cabeçalho", (tipo) => {
  const catalogo = catalogoDoTipo(tipo);
  const optsTipo = {
    rotulos: rotulosDoTipo(tipo),
    nomeAba: { "1": "Cabeçalho", "2": "Até variante" } as Record<string, string>,
    keysValidas: keysValidasDoTipo(tipo),
    catalogo,
  };
  const linha = Object.fromEntries(catalogo.map((c) => [c.key, `v-${c.key}`]));
  const dados = { colunas: catalogo.map((c) => c.key), niveis: { "1": [linha], "2": [linha] } };

  it("aba Cabeçalho = as colunas que NÃO são de variante (na ordem do catálogo); aba Até variante = todas", async () => {
    expect(await baixarExport(dados, ["1", "2"], "exp", optsTipo)).toBe(true);
    expect(escrito?.nome).toBe("exp.xlsx");
    expect(cabecalho("Cabeçalho")).toEqual(catalogo.filter((c) => !c.soVariante).map((c) => c.rotulo));
    expect(cabecalho("Até variante")).toEqual(catalogo.map((c) => c.rotulo));
    expect(catalogo.some((c) => c.soVariante)).toBe(true); // o tipo tem coluna de variante (senão o teste não prova nada)
  });

  it("só o nível 1 (CSV): o arquivo traz as colunas de cabeçalho e nenhuma de variante", async () => {
    await baixarExport(dados, ["1"], "exp", optsTipo);
    expect(escrito?.nome).toBe("exp.csv");
    expect(cabecalho("Cabeçalho")).toEqual(catalogo.filter((c) => !c.soVariante).map((c) => c.rotulo));
  });
});


// ------------------------------------------------------------------------------------------------------------------------------------------
// Número do servidor = CÉLULA NUMÉRICA (SheetJS real): o SOMA do Excel enxerga, o Excel PT-BR lê o decimal pela configuração regional (a célula de
// texto "113.09" ficava fora do SOMA e o ponto não era decimal). Texto — inclusive CÓDIGO (NCM, REF/SKU, código da variante, Mês/Ano), que o servidor
// devolve como STRING — segue texto: zero à esquerda nunca se perde.
// ------------------------------------------------------------------------------------------------------------------------------------------
describe("baixarExport — número vira célula numérica; texto (inclusive código) segue texto", () => {
  const COLUNAS = ["nome", "ncm", "ref_sku", "preco_venda", "peso", "versao", "lancamento", "servicos_total", "gplan__40|M", "greal__40|M"];
  const linha = {
    nome: "Vestido", ncm: "01234567", ref_sku: "00123", preco_venda: 113.09, peso: 0, versao: 2, lancamento: "3",
    servicos_total: -5, "gplan__40|M": 7, "greal__40|M": null,
  };
  const dados = { colunas: COLUNAS, niveis: { "1": [linha], "2": [linha] } };
  const celula = (ws: XLSX.WorkSheet, col: number, row: number) => ws[XLSX.utils.encode_cell({ c: col, r: row })] as XLSX.CellObject | undefined;
  const tipos = (ws: XLSX.WorkSheet, row: number) => COLUNAS.map((_, c) => celula(ws, c, row)?.t);

  it("montarMatriz: número finito sai NÚMERO cru (0 e negativo inclusive); texto sai texto; null vazio; cabeçalho sempre texto", () => {
    const m = montarMatriz([linha], COLUNAS, ROT);
    expect(m[1]).toEqual(["Vestido", "01234567", "00123", 113.09, 0, 2, "3", -5, 7, ""]);
    expect(typeof m[1][3]).toBe("number");
    expect(m[0].every((c) => typeof c === "string")).toBe(true);
  });

  it("texto que parece fórmula continua escapado; número negativo não é fórmula", () => {
    const m = montarMatriz([{ nome: "-2", preco_venda: -2 }, { nome: "=1+1", preco_venda: 1e-7 }], ["nome", "preco_venda"], ROT);
    expect(m[1]).toEqual(["'-2", -2]);
    expect(m[2]).toEqual(["'=1+1", 1e-7]);
  });

  it("no .xlsx (SheetJS real): preços/peso/versão/total/grade saem tipo 'n'; NCM, REF, Lançamento e vazio saem 's'; zero à esquerda preservado", async () => {
    expect(await baixarExport(dados, ["1", "2"], "exp", OPTS)).toBe(true);
    const ws = escrito!.wb.Sheets["SKU"];
    expect(tipos(ws, 1)).toEqual(["s", "s", "s", "n", "n", "n", "s", "n", "n", "s"]);
    expect(celula(ws, 1, 1)?.v).toBe("01234567");
    expect(celula(ws, 2, 1)?.v).toBe("00123");
    expect(celula(ws, 3, 1)?.v).toBe(113.09);
    expect(celula(ws, 4, 1)?.v).toBe(0);
    expect(celula(ws, 7, 1)?.v).toBe(-5);
    expect(celula(ws, 6, 1)?.v).toBe("3"); // Lançamento: o servidor o devolve como TEXTO ('1'..'5'); fica texto
    // o cabeçalho é texto
    expect(tipos(ws, 0).every((t) => t === "s")).toBe(true);
    // as duas abas
    expect(tipos(escrito!.wb.Sheets["Até cor"], 1)).toEqual(tipos(ws, 1));
  });

  it("ida e volta pelo arquivo .xlsx de verdade (write + read): os tipos e os valores se mantêm — o SOMA enxerga as colunas numéricas", async () => {
    await baixarExport({ colunas: ["nome", "preco_venda", "ncm"], niveis: { "1": [{ nome: "A", preco_venda: 10.5, ncm: "00112233" }, { nome: "B", preco_venda: 2.25, ncm: "61091000" }] } }, ["1", "2"], "exp", OPTS);
    const buf = XLSX.write(escrito!.wb, { type: "buffer", bookType: "xlsx" });
    const lido = XLSX.read(buf, { type: "buffer" });
    const ws = lido.Sheets["SKU"];
    expect([celula(ws, 1, 1)?.t, celula(ws, 1, 2)?.t]).toEqual(["n", "n"]);
    expect([celula(ws, 2, 1)?.t, celula(ws, 2, 2)?.t]).toEqual(["s", "s"]);
    expect(celula(ws, 2, 1)?.v).toBe("00112233");
    const soma = (XLSX.utils.sheet_to_json(ws, { header: 1 }) as unknown[][]).slice(1).reduce((t, l) => t + (typeof l[1] === "number" ? l[1] : 0), 0);
    expect(soma).toBe(12.75);
  });

  it("CSV (1 nível): o número sai como número ('113.09', '-5', '0'), sem apóstrofo; texto e código intactos", async () => {
    await baixarExport({ colunas: ["nome", "ncm", "preco_venda", "servicos_total", "peso"], niveis: { "1": [linha] } }, ["1"], "exp", OPTS);
    const csv = XLSX.write(escrito!.wb, { type: "string", bookType: "csv" });
    expect(csv.trim().split("\n")).toEqual(["Nome,NCM,Preço de venda,Total serviços (R$),Peso", "Vestido,01234567,113.09,-5,0"]);
  });
});

// CSV com número LONGO: o formato General do SheetJS trunca (123456789.12 → 123456789.1; 9999999999.99 → 1E+10); `rawNumbers: true` grava o número exato,
// como o `String(v)` de antes. O .xlsx não muda (o valor da célula numérica é o mesmo).
describe("baixarExport — CSV com número longo sai exato (rawNumbers); o xlsx não muda", () => {
  const dados = { colunas: ["nome", "preco_venda"], niveis: { "1": [{ nome: "A", preco_venda: 123456789.12 }, { nome: "B", preco_venda: 9999999999.99 }, { nome: "C", preco_venda: -0.05 }] } };
  /** O que o SheetJS escreveria no arquivo, com as MESMAS opções que `baixarExport` passou ao `writeFile`. */
  const comoGravado = (bookType: "csv" | "xlsx") => XLSX.write(escrito!.wb, { ...escrito!.opts, type: bookType === "csv" ? "string" : "base64", bookType });

  it("1 nível (CSV): 123456789.12 e 9999999999.99 saem completos (sem '123456789.1' nem '1E+10')", async () => {
    await baixarExport(dados, ["1"], "exp", OPTS);
    expect(escrito?.nome).toBe("exp.csv");
    const linhas = (comoGravado("csv") as string).trim().split("\n");
    expect(linhas).toEqual(["Nome,Preço de venda", "A,123456789.12", "B,9999999999.99", "C,-0.05"]);
  });

  it("2 níveis (.xlsx): continua célula numérica com o valor exato, e as opções do CSV não mudam o arquivo", async () => {
    await baixarExport({ colunas: dados.colunas, niveis: { "1": dados.niveis["1"], "2": dados.niveis["1"] } }, ["1", "2"], "exp", OPTS);
    expect(escrito?.nome).toBe("exp.xlsx");
    const ws = escrito!.wb.Sheets["SKU"];
    expect(ws["B3"]).toMatchObject({ t: "n", v: 9999999999.99 });
    expect(comoGravado("xlsx")).toBe(XLSX.write(escrito!.wb, { type: "base64", bookType: "xlsx" })); // com e sem as opções: byte a byte igual
  });
});


// ------------------------------------------------------------------------------------------------------------------------------------------
// Ponto de extensão de ESTILO (T5): `estilos`/`linhasDaAba`/`forcarXlsx`. Nenhum estilo é decidido dentro do `baixarExport` por tipo de recurso: ele só
// aplica o que a função de cada recurso devolve (o vermelho dos obrigatórios é o 1º usuário; o tecido por mês pluga depois).
// ------------------------------------------------------------------------------------------------------------------------------------------
/** Estilo gravado na célula (em memória, antes do arquivo): `s` do fork xlsx-js-style. */
const estiloDa = (nomeAba: string, endereco: string) => (escrito!.wb.Sheets[nomeAba][endereco] as { s?: Record<string, any> } | undefined)?.s;
/** Aceita o RGB de 6 dígitos ("FFC7CE") ou o ARGB que o XML devolve ("FFFFC7CE"). */
const ehVermelho = (rgb: unknown) => typeof rgb === "string" && /^(FF)?FFC7CE$/i.test(rgb);

describe("baixarExport — ponto de extensão de estilo: estilos + forcarXlsx", () => {
  const dados = { colunas: ["nome", "ncm"], niveis: { "1": [{ nome: "Vestido", ncm: null }, { nome: "Saia", ncm: "01234567" }] } };

  it("estilosVermelho + forcarXlsx com 1 nível: sai .xlsx (não .csv) e a célula vazia obrigatória ganha o preenchimento (criada mesmo com null)", async () => {
    expect(await baixarExport(dados, ["1"], "exp", { ...OPTS, estilos: estilosVermelho(new Set(["ncm"])), forcarXlsx: true })).toBe(true);
    expect(escrito?.nome).toBe("exp.xlsx");
    expect(escrito?.wb.SheetNames).toEqual(["SKU"]);
    expect(estiloDa("SKU", "B2")?.fill).toEqual({ patternType: "solid", fgColor: { rgb: "FFC7CE" } });
    expect(COR_FALTA_OBRIGATORIO).toBe("FFC7CE");
    expect(escrito!.wb.Sheets["SKU"]["B2"]).toMatchObject({ t: "s", v: "" }); // a célula existe, vazia (texto), com o estilo
  });

  it("cabeçalho (B1), célula preenchida (B3) e coluna que não é obrigatória (A2) NÃO ganham estilo", async () => {
    await baixarExport(dados, ["1"], "exp", { ...OPTS, estilos: estilosVermelho(new Set(["ncm"])), forcarXlsx: true });
    expect(estiloDa("SKU", "B1")).toBeUndefined();
    expect(estiloDa("SKU", "B3")).toBeUndefined();
    expect(estiloDa("SKU", "A2")).toBeUndefined();
    expect(estiloDa("SKU", "A1")).toBeUndefined();
  });

  it("a cor chega ao ARQUIVO: gravado pelo fork e lido de volta com cellStyles, o preenchimento está lá (o estilo volta achatado em s.fgColor.rgb)", async () => {
    await baixarExport(dados, ["1"], "exp", { ...OPTS, estilos: estilosVermelho(new Set(["ncm"])), forcarXlsx: true });
    const atual = await vi.importActual<{ default?: typeof XLSX }>("xlsx-js-style");
    const fork = atual.default ?? (atual as unknown as typeof XLSX);
    const buf = fork.write(escrito!.wb, { type: "buffer", bookType: "xlsx" });
    const lido = XLSX.read(buf, { type: "buffer", cellStyles: true });
    const ws = lido.Sheets["SKU"] as Record<string, { s?: { fgColor?: { rgb?: string } } }>;
    expect(ehVermelho(ws["B2"].s?.fgColor?.rgb)).toBe(true);
    expect(ws["B3"].s?.fgColor).toBeUndefined();
    expect(ws["B1"].s?.fgColor).toBeUndefined();
    expect(ws["A2"].s?.fgColor).toBeUndefined();
  });

  it("2 níveis com estilos: cada aba é pintada pelas SUAS linhas e colunas (a linha de cor pinta cor_base, a pai não; o SKU pinta ref_sku, a cor não)", async () => {
    const d = {
      colunas: ["nome", "cor_base", "ref_sku"],
      niveis: {
        "1": [{ nome: "V", cor_base: null, ref_sku: "" }],
        "2": [{ nome: "V", cor_base: null, ref_sku: "" }, { _variante_ordem: 1, nome: "V", cor_base: "", ref_sku: "" }],
      },
    };
    await baixarExport(d, ["1", "2"], "exp", { ...OPTS, estilos: estilosVermelho(new Set(["cor_base", "ref_sku"])) });
    expect(escrito?.nome).toBe("exp.xlsx");
    // aba SKU (nível 1) não tem a coluna cor_base: colunas = Nome, REF / SKU → só o ref_sku (B2) pinta
    expect(cabecalho("SKU")).toEqual(["Nome", "REF / SKU"]);
    expect(ehVermelho(estiloDa("SKU", "B2")?.fill?.fgColor?.rgb)).toBe(true);
    // aba Até cor: linha-pai (linha 2) pinta ref_sku e não cor_base; linha de cor (linha 3) pinta cor_base e não ref_sku
    expect(cabecalho("Até cor")).toEqual(["Nome", "Cor base", "REF / SKU"]);
    expect([estiloDa("Até cor", "B2"), estiloDa("Até cor", "C2")].map((e) => !!e)).toEqual([false, true]);
    expect([estiloDa("Até cor", "B3"), estiloDa("Até cor", "C3")].map((e) => !!e)).toEqual([true, false]);
  });

  it("`estilos` recebe (nível, linhas da aba, colunas da aba) — as colunas já filtradas por nível — e o resultado de `linhasDaAba`", async () => {
    const chamadas: { nivel: string; linhas: Record<string, unknown>[]; colunas: string[] }[] = [];
    const estilos = (nivel: string, linhas: Record<string, unknown>[], colunas: string[]) => { chamadas.push({ nivel, linhas, colunas }); return []; };
    const d = { colunas: ["nome", "cor_base"], niveis: { "1": [{ nome: "A" }], "2": [{ nome: "A", cor_base: "Azul" }] } };
    await baixarExport(d, ["1", "2"], "exp", { ...OPTS, estilos: { estilos } });
    expect(chamadas.map((c) => [c.nivel, c.colunas])).toEqual([["1", ["nome"]], ["2", ["nome", "cor_base"]]]); // SKU sem Cor base
    expect(chamadas[1].linhas).toEqual([{ nome: "A", cor_base: "Azul" }]);
  });

  it("estilo de NEGRITO (e preenchimento) aplicado pelo recurso: `s.font.bold`/`s.fill`; número e texto mantêm o tipo da célula", async () => {
    const d = { colunas: ["nome", "preco_venda"], niveis: { "1": [{ nome: "A", preco_venda: 10 }, { nome: "B", preco_venda: 20 }] } };
    const estilos: EstilosExport = {
      estilos: () => [
        { linha: 0, coluna: "preco_venda", estilo: { bold: true } },
        { linha: 1, coluna: "nome", estilo: { fill: COR_VARIANTE_COM_MESES, bold: true } },
      ],
    };
    await baixarExport(d, ["1"], "exp", { ...OPTS, estilos, forcarXlsx: true });
    expect(estiloDa("SKU", "B2")).toEqual({ font: { bold: true } }); // só negrito: sem preenchimento
    expect(escrito!.wb.Sheets["SKU"]["B2"]).toMatchObject({ t: "n", v: 10 }); // continua célula numérica
    expect(estiloDa("SKU", "A3")).toEqual({ fill: { patternType: "solid", fgColor: { rgb: COR_VARIANTE_COM_MESES } }, font: { bold: true } });
    expect(escrito!.wb.Sheets["SKU"]["A3"]).toMatchObject({ t: "s", v: "B" });
  });
});

describe("baixarExport — ponto de extensão de estilo: linhasDaAba", () => {
  const dados = { colunas: ["nome"], niveis: { "1": [{ nome: "A" }, { nome: "B" }], "2": [{ nome: "A" }, { nome: "B" }] } };

  it("`linhasDaAba` que acrescenta 1 linha: a aba tem N+1 linhas (e só a aba daquele nível; as outras seguem com as N)", async () => {
    const estilos: EstilosExport = {
      linhasDaAba: (nivel, linhas) => (nivel === "2" ? [...linhas, { nome: "Total" }] : linhas),
    };
    await baixarExport(dados, ["1", "2"], "exp", { ...OPTS, estilos });
    expect(aba("SKU")).toEqual([["Nome"], ["A"], ["B"]]);
    expect(aba("Até cor")).toEqual([["Nome"], ["A"], ["B"], ["Total"]]);
  });

  it("`estilos` enxerga a linha acrescentada (índice = posição na lista final da aba, 0 = 1ª linha de dados)", async () => {
    let vistas = 0;
    const estilos: EstilosExport = {
      linhasDaAba: (_n, linhas) => [...linhas, { nome: "Total" }],
      estilos: (_n, linhas) => { vistas = linhas.length; return [{ linha: linhas.length - 1, coluna: "nome", estilo: { bold: true } }]; },
    };
    await baixarExport(dados, ["1"], "exp", { ...OPTS, estilos, forcarXlsx: true });
    expect(vistas).toBe(3);
    expect(estiloDa("SKU", "A4")).toEqual({ font: { bold: true } }); // cabeçalho + A + B + Total
    expect(estiloDa("SKU", "A3")).toBeUndefined();
  });

  it("1 nível SEM forcarXlsx (tecido por mês: CSV sai sem cor, mas com as linhas): .csv com a linha acrescentada", async () => {
    const estilos: EstilosExport = { linhasDaAba: (_n, linhas) => [...linhas, { nome: "Total" }], estilos: () => [{ linha: 0, coluna: "nome", estilo: { bold: true } }] };
    expect(await baixarExport(dados, ["1"], "exp", { ...OPTS, estilos, forcarXlsx: false })).toBe(true);
    expect(escrito?.nome).toBe("exp.csv");
    expect(aba("SKU")).toEqual([["Nome"], ["A"], ["B"], ["Total"]]);
  });
});

describe("baixarExport — sem `estilos` o arquivo é o de sempre", () => {
  const dados = { colunas: ["nome", "ncm"], niveis: { "1": [{ nome: "Vestido", ncm: null }], "2": [{ nome: "Vestido", ncm: null }] } };
  const semEstilo = () => Object.values(escrito!.wb.Sheets).every((ws) => Object.entries(ws).every(([k, c]) => k.startsWith("!") || !("s" in (c as object))));

  it("1 nível = .csv e nenhuma célula tem estilo", async () => {
    await baixarExport(dados, ["1"], "exp", OPTS);
    expect(escrito?.nome).toBe("exp.csv");
    expect(semEstilo()).toBe(true);
  });
  it("2 níveis = .xlsx e nenhuma célula tem estilo; `estilos: {}` (nenhuma porta) e `forcarXlsx: false` não mudam nada", async () => {
    await baixarExport(dados, ["1", "2"], "exp", OPTS);
    const puro = JSON.stringify(escrito!.wb.Sheets);
    expect(escrito?.nome).toBe("exp.xlsx");
    expect(semEstilo()).toBe(true);
    await baixarExport(dados, ["1", "2"], "exp", { ...OPTS, estilos: {}, forcarXlsx: false });
    expect(JSON.stringify(escrito!.wb.Sheets)).toBe(puro);
  });
  it("`forcarXlsx` sozinho (sem estilos) só troca a extensão", async () => {
    await baixarExport(dados, ["1"], "exp", { ...OPTS, forcarXlsx: true });
    expect(escrito?.nome).toBe("exp.xlsx");
    expect(semEstilo()).toBe(true);
  });
  it("nenhuma aba escrita (nível sem coluna que valha) continua devolvendo false e não escreve, com ou sem estilos", async () => {
    const so = { colunas: ["servico_nome"], niveis: { "2": [{ servico_nome: "Corte" }] } };
    expect(await baixarExport(so, ["2"], "exp", { ...OPTS, estilos: estilosVermelho(new Set(["servico_nome"])), forcarXlsx: true })).toBe(false);
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("aplicarEstilos (puro, sobre a planilha já criada)", () => {
  const ws0 = () => XLSX.utils.aoa_to_sheet([["Nome", "NCM"], ["A", ""], ["B", "1"]]);
  const COLS = ["nome", "ncm"];
  const cel = (ws: XLSX.WorkSheet, a: string) => ws[a] as { t?: string; v?: unknown; s?: Record<string, any> } | undefined;

  it("grava fill sólido e fonte na célula existente, sem mexer em tipo/valor; o cabeçalho (linha -1) e coluna fora da lista são ignorados", () => {
    const ws = ws0();
    aplicarEstilos(ws, [
      { linha: 0, coluna: "ncm", estilo: { fill: "FFC7CE" } },
      { linha: -1, coluna: "ncm", estilo: { fill: "FFC7CE" } },
      { linha: 0, coluna: "nao_existe", estilo: { fill: "FFC7CE" } },
    ], COLS, XLSX.utils);
    expect(cel(ws, "B2")).toMatchObject({ t: "s", v: "", s: { fill: { patternType: "solid", fgColor: { rgb: "FFC7CE" } } } });
    expect(cel(ws, "B1")?.s).toBeUndefined();
    expect(ws["!ref"]).toBe("A1:B3");
  });

  it("cria a célula `{t:'s', v:''}` quando não existe e cresce o !ref para cobri-la", () => {
    const ws: XLSX.WorkSheet = { "!ref": "A1:A2", A1: { t: "s", v: "Nome" }, A2: { t: "s", v: "A" } };
    aplicarEstilos(ws, [{ linha: 3, coluna: "ncm", estilo: { fill: "FFC7CE" } }], COLS, XLSX.utils); // B5 (linha 3 de dados = linha 5 da planilha)
    expect(cel(ws, "B5")).toMatchObject({ t: "s", v: "", s: { fill: { fgColor: { rgb: "FFC7CE" } } } });
    expect(ws["!ref"]).toBe("A1:B5");
  });

  it("dois estilos na mesma célula se combinam (preenchimento + negrito), sem perder um ao aplicar o outro", () => {
    const ws = ws0();
    aplicarEstilos(ws, [
      { linha: 1, coluna: "nome", estilo: { fill: COR_VARIANTE_COM_MESES } },
      { linha: 1, coluna: "nome", estilo: { bold: true } },
    ], COLS, XLSX.utils);
    expect(cel(ws, "A3")?.s).toEqual({ fill: { patternType: "solid", fgColor: { rgb: COR_VARIANTE_COM_MESES } }, font: { bold: true } });
  });

  it("lista vazia não mexe em nada", () => {
    const ws = ws0();
    const antes = JSON.stringify(ws);
    aplicarEstilos(ws, [] as EstiloAplicado[], COLS, XLSX.utils);
    expect(JSON.stringify(ws)).toBe(antes);
  });

  it("as 2 cores do Excel são RGB de 6 dígitos sem '#'", () => {
    expect(COR_FALTA_OBRIGATORIO).toMatch(/^[0-9A-F]{6}$/);
    expect(COR_VARIANTE_COM_MESES).toBe("DDEBF7");
  });
});
