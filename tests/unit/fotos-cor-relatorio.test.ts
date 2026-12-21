import { describe, it, expect } from "vitest";
import { montarRelatorioFotos, nomeArquivoRelatorioFotos } from "@/lib/import/fotos-cor/relatorio";
import { TEXTO_NAO_CONFIRMOU_GRAVACAO, textoMotivo } from "@/lib/import/fotos-cor/textos";
import type { ItemCatalogo, Motivo, PlanoFotos, ResultadoFoto } from "@/lib/import/fotos-cor/tipos";

// Relatório do Importar fotos por cor (XLSX): uma aba "Fotos por cor" com uma linha por foto — as que a gravação tentou
// (Gravada / Já tinha foto / Erro) e as que ficaram de fora desde a prévia (Não importada, com o motivo da prévia).

const CABECALHOS = ["Arquivo", "Resultado", "Produto", "REF", "Cor", "SKU até a cor", "Motivo"];

const item = (o: Partial<ItemCatalogo> = {}): ItemCatalogo => ({
  skuCor: "OP1497AZ",
  modeloId: "m1",
  familiaId: "m1",
  versao: 1,
  nome: "Vestido Suelen",
  ref: "OP1497",
  origem: "interno",
  corId: "c-az",
  corApelidoId: null,
  corNome: "Azul",
  apelidoNome: null,
  reprovado: false,
  ...o,
});

const plano = (deFora: PlanoFotos["deFora"] = []): PlanoFotos => ({ aGravar: [], deFora });
const resultado = (
  arquivoId: string,
  nome: string,
  status: ResultadoFoto["status"],
  extra: Partial<ResultadoFoto> = {},
): ResultadoFoto => ({ arquivoId, nome, item: item(), status, ...extra });

describe("montarRelatorioFotos", () => {
  it("uma aba 'Fotos por cor' com os cabeçalhos do brief", () => {
    const abas = montarRelatorioFotos(plano(), [resultado("1", "a.jpg", "gravada")]);
    expect(abas).toHaveLength(1);
    expect(abas[0].nome).toBe("Fotos por cor");
    expect(abas[0].cabecalhos).toEqual(CABECALHOS);
    expect(abas[0].linhas.every((l) => l.length === CABECALHOS.length)).toBe(true);
  });

  it("gravada: produto, REF, cor (com apelido) e SKU até a cor; sem motivo", () => {
    const it = item({
      nome: "Vestido Suelen",
      ref: "OP1497",
      skuCor: "OP1497AZIN",
      corNome: "Azul",
      apelidoNome: "Índigo",
    });
    const [aba] = montarRelatorioFotos(plano(), [
      { ...resultado("1", "a.jpg", "gravada"), item: it },
    ]);
    expect(aba.linhas).toEqual([
      ["a.jpg", "Gravada", "Vestido Suelen", "OP1497", "Azul - Índigo", "OP1497AZIN", ""],
    ]);
  });

  it("já tinha foto: usa o texto de motivo 'já tem foto' da prévia (sem texto novo)", () => {
    const r = resultado("1", "a.jpg", "ja_tinha");
    const [aba] = montarRelatorioFotos(plano(), [r]);
    expect(aba.linhas[0][1]).toBe("Já tinha foto");
    expect(aba.linhas[0][6]).toBe(textoMotivo({ codigo: "ja_tinha_foto", item: r.item }));
  });

  it("erro: a mensagem da gravação vai no Motivo", () => {
    const [aba] = montarRelatorioFotos(plano(), [
      resultado("1", "a.jpg", "erro", { mensagem: "A cor não pertence mais a este produto." }),
    ]);
    expect(aba.linhas[0][1]).toBe("Erro");
    expect(aba.linhas[0][6]).toBe("A cor não pertence mais a este produto.");
  });

  it("erro de falha ambígua (R21): o texto 'não foi possível confirmar' vai no Motivo", () => {
    const [aba] = montarRelatorioFotos(plano(), [
      resultado("1", "a.jpg", "erro", { mensagem: TEXTO_NAO_CONFIRMOU_GRAVACAO }),
    ]);
    expect(aba.linhas[0][1]).toBe("Erro");
    expect(aba.linhas[0][6]).toBe(
      "Não foi possível confirmar se a foto foi gravada. Confira a cor no produto antes de tentar de novo.",
    );
  });

  it("erro sem mensagem: Motivo vazio (nunca 'undefined')", () => {
    const [aba] = montarRelatorioFotos(plano(), [resultado("1", "a.jpg", "erro")]);
    expect(aba.linhas[0][6]).toBe("");
  });

  it("os de fora entram como 'Não importada' com o textoMotivo da prévia e o produto quando o motivo o conhece", () => {
    const it = item();
    const reprovado: Motivo = { codigo: "reprovado", item: it };
    const semSku: Motivo = { codigo: "sem_sku" };
    const [aba] = montarRelatorioFotos(
      plano([
        { arquivoId: "9", nome: "IMG_9.jpg", motivo: semSku },
        { arquivoId: "8", nome: "OP1497AZ-x.jpg", motivo: reprovado },
      ]),
      [],
    );
    const porArquivo = new Map(aba.linhas.map((l) => [l[0], l]));
    expect(porArquivo.get("IMG_9.jpg")).toEqual([
      "IMG_9.jpg",
      "Não importada",
      "",
      "",
      "",
      "",
      textoMotivo(semSku),
    ]);
    expect(porArquivo.get("OP1497AZ-x.jpg")).toEqual([
      "OP1497AZ-x.jpg",
      "Não importada",
      "Vestido Suelen",
      "OP1497",
      "Azul",
      "OP1497AZ",
      textoMotivo(reprovado),
    ]);
  });

  it("motivos sem um produto único (ambíguo, SKU repetido) deixam produto/REF/cor/SKU vazios", () => {
    const a = item({ modeloId: "m1" });
    const b = item({ modeloId: "m2", nome: "Outro" });
    const [aba] = montarRelatorioFotos(
      plano([
        { arquivoId: "1", nome: "x.jpg", motivo: { codigo: "ambiguo", candidatos: [a, b] } },
        { arquivoId: "2", nome: "y.jpg", motivo: { codigo: "sku_repetido", itens: [a, b] } },
      ]),
      [],
    );
    for (const l of aba.linhas) expect(l.slice(2, 6)).toEqual(["", "", "", ""]);
  });

  it("ordena por Resultado e depois por Arquivo (números pelo valor, sem diferenciar caixa)", () => {
    const [aba] = montarRelatorioFotos(
      plano([
        { arquivoId: "f2", nome: "IMG_10.jpg", motivo: { codigo: "sem_sku" } },
        { arquivoId: "f1", nome: "IMG_9.jpg", motivo: { codigo: "sem_sku" } },
      ]),
      [
        resultado("r3", "b.jpg", "gravada"),
        resultado("r1", "c.jpg", "erro", { mensagem: "x" }),
        resultado("r2", "A.jpg", "gravada"),
        resultado("r4", "z.jpg", "ja_tinha"),
        resultado("r5", "a2.jpg", "erro", { mensagem: "y" }),
      ],
    );
    expect(aba.linhas.map((l) => [l[1], l[0]])).toEqual([
      ["Erro", "a2.jpg"],
      ["Erro", "c.jpg"],
      ["Gravada", "A.jpg"],
      ["Gravada", "b.jpg"],
      ["Já tinha foto", "z.jpg"],
      ["Não importada", "IMG_9.jpg"],
      ["Não importada", "IMG_10.jpg"],
    ]);
  });

  it("é determinístico: a mesma entrada em outra ordem dá a mesma planilha (empate de nome vai pelo id)", () => {
    const rs = [
      {
        ...resultado("2", "igual.jpg", "gravada"),
        item: item({ skuCor: "OP1497VM", corNome: "Vermelho" }),
      },
      { ...resultado("1", "igual.jpg", "gravada"), item: item({ skuCor: "OP1497AZ" }) },
      resultado("3", "outra.jpg", "erro"),
    ];
    const a = montarRelatorioFotos(plano(), rs);
    const b = montarRelatorioFotos(plano(), [...rs].reverse());
    expect(b).toEqual(a);
    // o empate de nome ("igual.jpg") se desfaz pelo id do arquivo: a linha do id 1 (OP1497AZ) vem antes da do id 2
    expect(a[0].linhas.filter((l) => l[0] === "igual.jpg").map((l) => l[5])).toEqual([
      "OP1497AZ",
      "OP1497VM",
    ]);
  });

  it("não altera as listas recebidas", () => {
    const rs = [resultado("2", "b.jpg", "gravada"), resultado("1", "a.jpg", "erro")];
    const fora: PlanoFotos["deFora"] = [
      { arquivoId: "9", nome: "z.jpg", motivo: { codigo: "sem_sku" } },
    ];
    montarRelatorioFotos(plano(fora), rs);
    expect(rs.map((r) => r.arquivoId)).toEqual(["2", "1"]);
    expect(fora).toHaveLength(1);
  });

  it("sem nada para relatar: a aba existe só com os cabeçalhos", () => {
    const [aba] = montarRelatorioFotos(plano(), []);
    expect(aba.linhas).toEqual([]);
    expect(aba.cabecalhos).toEqual(CABECALHOS);
  });
});

describe("nomeArquivoRelatorioFotos", () => {
  it("importacao-fotos-por-cor-AAAAMMDD-HHMM.xlsx com data e hora no fuso da loja", () => {
    // 17:05 UTC = 14:05 em America/Sao_Paulo (UTC-3)
    expect(nomeArquivoRelatorioFotos(new Date("2026-12-09T17:05:00Z"), "America/Sao_Paulo")).toBe(
      "importacao-fotos-por-cor-20261209-1405.xlsx",
    );
  });

  it("zeros à esquerda em mês, dia, hora e minuto", () => {
    // 10:00 UTC = 07:00 em America/Sao_Paulo (UTC-3)
    expect(nomeArquivoRelatorioFotos(new Date("2026-01-03T10:00:00Z"), "America/Sao_Paulo")).toBe(
      "importacao-fotos-por-cor-20260103-0700.xlsx",
    );
  });

  it("sem argumento usa o agora no fuso padrão", () => {
    expect(nomeArquivoRelatorioFotos()).toMatch(
      /^importacao-fotos-por-cor-\d{8}-\d{4}\.xlsx$/,
    );
  });
});
