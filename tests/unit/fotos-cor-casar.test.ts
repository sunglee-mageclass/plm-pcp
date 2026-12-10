import { describe, it, expect } from "vitest";
import {
  EXTENSOES_IMAGEM,
  casarNomeArquivo,
  chaveComparacao,
  indexarCatalogo,
  tirarExtensaoImagem,
  type ResultadoCasamento,
} from "@/lib/import/fotos-cor/casar";
import type { ItemCatalogo } from "@/lib/import/fotos-cor/tipos";
import {
  CASOS,
  CATALOGO,
  CATALOGO_SEM_I1,
  I4A,
  I4B,
  TAMANHOS_AVE,
} from "../fixtures/fotos-cor-casos";

// Matcher puro do Importar fotos por cor (regra B'): o nome do arquivo casa com o SKU até a cor
// quando depois do SKU vem o fim do nome, um separador ou um tamanho da loja.

function resumo(r: ResultadoCasamento): string {
  return r.tipo === "casou" ? `casou:${r.item.skuCor}` : r.tipo;
}

function casar(nome: string, semI1 = false) {
  const indice = indexarCatalogo(semI1 ? CATALOGO_SEM_I1 : CATALOGO, TAMANHOS_AVE);
  return casarNomeArquivo(nome, indice);
}

function item(skuCor: string, extra: Partial<ItemCatalogo> = {}): ItemCatalogo {
  return {
    skuCor,
    modeloId: `modelo-${skuCor}`,
    familiaId: `familia-${skuCor}`,
    versao: 1,
    nome: `PRODUTO ${skuCor}`,
    ref: skuCor,
    origem: "interno",
    corId: `cor-${skuCor}`,
    corApelidoId: null,
    corNome: "COR",
    apelidoNome: null,
    reprovado: false,
    ...extra,
  };
}

describe("fixture dos casos do matcher", () => {
  it("tem os 25 casos do plano, numerados em sequência", () => {
    expect(CASOS.map((c) => c.n)).toEqual(Array.from({ length: CASOS.length }, (_, i) => i + 1));
    expect(CASOS.length).toBeGreaterThanOrEqual(25);
  });

  it("os casos 22 e 23 guardam os caracteres não ASCII (o editor não normalizou para NFC)", () => {
    // O caso 23 tem de ser o "o" + acento combinante (NFD): composto em NFC ele viraria um caso comum.
    const nome23 = CASOS.find((c) => c.n === 23)!.nome;
    expect(nome23).toContain("co" + String.fromCharCode(0x301) + "pia");
    expect(nome23.normalize("NFC")).not.toBe(nome23);
    expect(CASOS.find((c) => c.n === 22)!.nome).toContain("\u00D3");
    expect(CASOS.find((c) => c.n === 23)!.nome).toContain("\u0301");
  });
});

describe("casarNomeArquivo (regra B')", () => {
  it.each(CASOS)("caso $n: $nome → $esperado ($porque)", (caso) => {
    expect(resumo(casar(caso.nome, caso.semI1 === true))).toBe(caso.esperado);
  });

  it("caso 1: SKU exato devolve resto vazio", () => {
    const r = casar("OPVL1497PT213.jpg");
    expect(r.tipo).toBe("casou");
    if (r.tipo === "casou") {
      expect(r.resto).toBe("");
      expect(r.item.modeloId).toBe("modelo-suelen");
    }
  });

  it("caso 11: o resto depois do SKU é o tamanho (M)", () => {
    const r = casar("OPVL1497AZ042M.jpg");
    expect(r.tipo).toBe("casou");
    if (r.tipo === "casou") expect(r.resto).toBe("M");
  });

  it("caso 16: SKU repetido devolve os 2 modelos", () => {
    const r = casar("ACBO0171BG118.jpg");
    expect(r.tipo).toBe("sku_repetido");
    if (r.tipo === "sku_repetido") {
      expect(r.itens.map((i) => i.modeloId).sort()).toEqual([I4A.modeloId, I4B.modeloId].sort());
    }
  });

  it("caso 18: o reprovado vem com o item para a prévia nomeá-lo", () => {
    const r = casar("OPVC1614OW001.jpg");
    expect(r.tipo).toBe("reprovado");
    if (r.tipo === "reprovado") expect(r.item.nome).toBe("CAMISA NINA");
  });

  it("os casos 22 e 23 (com e sem acento composto) dão o mesmo item do caso 1", () => {
    const base = casar("OPVL1497PT213.jpg");
    expect(casar("\u00D3PVL1497PT213.jpg")).toEqual(base);
    expect(casar("OPVL1497PT213 co\u0301pia.jpg")).toEqual({ ...base, resto: "-COPIA" });
  });
});

describe("ramos que a fixture de 25 casos não alcança", () => {
  it("duas chaves candidatas (SKU com separador) dão ambiguo com todos os itens", () => {
    const a = item("REF9-AZ");
    const b = item("REF9-AZ-1");
    const indice = indexarCatalogo([a, b], null);
    const r = casarNomeArquivo("REF9-AZ-1.jpg", indice);
    expect(r.tipo).toBe("ambiguo");
    if (r.tipo === "ambiguo") {
      expect(r.candidatos.map((i) => i.skuCor).sort()).toEqual(["REF9-AZ", "REF9-AZ-1"]);
    }
  });

  it("2 reprovados com o mesmo SKU (1 chave) dão reprovado, com o primeiro como item (R8)", () => {
    const um = indexarCatalogo([item("REP1AZ001", { reprovado: true })], null);
    expect(resumo(casarNomeArquivo("REP1AZ001.jpg", um))).toBe("reprovado");
    const primeiro = item("REP1AZ001", { reprovado: true, modeloId: "reprovado-1" });
    const segundo = item("REP1AZ001", { reprovado: true, modeloId: "reprovado-2" });
    const r = casarNomeArquivo("REP1AZ001.jpg", indexarCatalogo([primeiro, segundo], null));
    expect(r.tipo).toBe("reprovado");
    if (r.tipo === "reprovado") expect(r.item).toBe(primeiro);
  });

  it("o reprovado fica só no mapa dos reprovados e o comprimento da chave dele entra nos comprimentos", () => {
    const indice = indexarCatalogo(CATALOGO, TAMANHOS_AVE);
    expect(indice.comprimentos).toEqual([13, 10]);
    expect(indice.reprovados.has("OPVC1614OW001")).toBe(true);
    expect(indice.ativos.has("OPVC1614OW001")).toBe(false);
    // Comprimento exclusivo do reprovado (9) e do ativo (4): os dois entram, do maior para o menor.
    const separados = indexarCatalogo([item("REP1AZ001", { reprovado: true }), item("ABC1")], null);
    expect(separados.comprimentos).toEqual([9, 4]);
  });

  it("sem tamanhosSku só vale o fim do nome ou o separador", () => {
    const indice = indexarCatalogo(CATALOGO, null);
    expect(indice.tamanhos).toEqual([]);
    expect(resumo(casarNomeArquivo("OPVL1497PT213P.jpg", indice))).toBe("sem_sku");
    expect(resumo(casarNomeArquivo("OPVL1497PT213-P.jpg", indice))).toBe("casou:OPVL1497PT213");
    expect(resumo(casarNomeArquivo("OPVL1497PT213.jpg", indice))).toBe("casou:OPVL1497PT213");
  });

  it("os tamanhos da loja são as chaves e os valores do mapa (sem vazio e sem repetição)", () => {
    const indice = indexarCatalogo(CATALOGO, {
      G: "G",
      PPP: "3P",
      Extra: "",
      " pp ": "pp",
      PP: "PP",
    });
    expect([...indice.tamanhos].sort()).toEqual(["3P", "EXTRA", "G", "PP", "PPP"]);
  });

  it("a chave do catálogo passa pela mesma normalização do nome do arquivo", () => {
    const indice = indexarCatalogo([item("ref 7/az-1")], null);
    expect(indice.ativos.has("REF-7-AZ-1")).toBe(true);
    expect(resumo(casarNomeArquivo("ref_7.az-1.jpg", indice))).toBe("casou:ref 7/az-1");
  });

  it("SKU vazio no catálogo é ignorado (não casa com tudo)", () => {
    const indice = indexarCatalogo([item("  "), item("ABC1")], null);
    expect(indice.comprimentos).toEqual([4]);
    expect(resumo(casarNomeArquivo("IMG_1.jpg", indice))).toBe("sem_sku");
  });

  it("nome vazio ou só espaços é sem_sku", () => {
    expect(resumo(casar(""))).toBe("sem_sku");
    expect(resumo(casar("   .PNG"))).toBe("sem_sku");
  });
});

describe("ativos e reprovados na MESMA passada (R7, R8, R9)", () => {
  it("(a) ativo REF-AZ + reprovado REF-AZ-042: o arquivo do reprovado é ambiguo, não foto do ativo", () => {
    const ativo = item("REF-AZ", { versao: 2, modeloId: "v2" });
    const reprovado = item("REF-AZ-042", { versao: 1, modeloId: "v1", reprovado: true });
    const indice = indexarCatalogo([ativo, reprovado], TAMANHOS_AVE);
    for (const nome of ["REF-AZ-042.jpg", "REF-AZ-042-P.jpg"]) {
      const r = casarNomeArquivo(nome, indice);
      expect(r.tipo).toBe("ambiguo");
      // Todos os itens, ativos e reprovados, do SKU mais comprido para o mais curto.
      if (r.tipo === "ambiguo") expect(r.candidatos).toEqual([reprovado, ativo]);
    }
    // O que só o ativo explica segue casando com o ativo.
    expect(resumo(casarNomeArquivo("REF-AZ.jpg", indice))).toBe("casou:REF-AZ");
    expect(resumo(casarNomeArquivo("REF-AZ-P.jpg", indice))).toBe("casou:REF-AZ");
  });

  it("(b) ativo REFAZ + reprovado REFAZ40 (40 é tamanho da loja): REFAZ40.jpg é ambiguo", () => {
    const ativo = item("REFAZ", { modeloId: "ativo" });
    const reprovado = item("REFAZ40", { modeloId: "reprovado", reprovado: true });
    const indice = indexarCatalogo([ativo, reprovado], TAMANHOS_AVE);
    const r = casarNomeArquivo("REFAZ40.jpg", indice);
    expect(r.tipo).toBe("ambiguo");
    if (r.tipo === "ambiguo")
      expect(r.candidatos.map((i) => i.modeloId)).toEqual(["reprovado", "ativo"]);
    expect(resumo(casarNomeArquivo("REFAZ.jpg", indice))).toBe("casou:REFAZ");
    expect(resumo(casarNomeArquivo("REFAZP.jpg", indice))).toBe("casou:REFAZ");
  });

  it("(c) ativo v2 + reprovado v1 com o MESMO SKU: casa com o ativo (R9)", () => {
    const v2 = item("REF7AZ", { versao: 2, modeloId: "v2" });
    const v1 = item("REF7AZ", { versao: 1, modeloId: "v1", reprovado: true });
    // O reprovado vem primeiro de propósito: a ordem de entrada não decide nada.
    const indice = indexarCatalogo([v1, v2], TAMANHOS_AVE);
    for (const nome of ["REF7AZ.jpg", "REF7AZ-P.jpg", "REF7AZM.jpg"]) {
      const r = casarNomeArquivo(nome, indice);
      expect(r.tipo).toBe("casou");
      if (r.tipo === "casou") expect(r.item).toBe(v2);
    }
    const exato = casarNomeArquivo("REF7AZ.jpg", indice);
    if (exato.tipo === "casou") expect(exato.resto).toBe("");
  });

  it("(c') 2 ativos + 1 reprovado no mesmo SKU: sku_repetido só com os ativos (o reprovado não entra)", () => {
    const a = item("REF7AZ", { modeloId: "ativo-a" });
    const b = item("REF7AZ", { modeloId: "ativo-b" });
    const reprovado = item("REF7AZ", { modeloId: "reprovado", reprovado: true });
    const r = casarNomeArquivo("REF7AZ.jpg", indexarCatalogo([reprovado, a, b], TAMANHOS_AVE));
    expect(r.tipo).toBe("sku_repetido");
    if (r.tipo === "sku_repetido")
      expect(r.itens.map((i) => i.modeloId).sort()).toEqual(["ativo-a", "ativo-b"]);
  });

  it("(e) o caso do plano, sem separador: ativo ...AZ + reprovado ...AZ042 e arquivo ...AZ042 continua reprovado", () => {
    const ativo = item("OPVL2001AZ", { modeloId: "ativo" });
    const reprovado = item("OPVL2001AZ042", { modeloId: "reprovado", reprovado: true });
    const indice = indexarCatalogo([ativo, reprovado], TAMANHOS_AVE);
    // 042 não é fronteira válida para o ativo (letra/número colado que não é tamanho): só o reprovado explica o nome.
    for (const nome of ["OPVL2001AZ042.jpg", "OPVL2001AZ042M.jpg"]) {
      const r = casarNomeArquivo(nome, indice);
      expect(r.tipo).toBe("reprovado");
      if (r.tipo === "reprovado") expect(r.item).toBe(reprovado);
    }
    expect(resumo(casarNomeArquivo("OPVL2001AZM.jpg", indice))).toBe("casou:OPVL2001AZ");
  });

  it("(f) simétrico do (a), com separador: reprovado REF-AZ + ativo REF-AZ-042 e arquivo REF-AZ-042 é ambiguo (comportamento seguro)", () => {
    const reprovado = item("REF-AZ", { versao: 1, modeloId: "v1", reprovado: true });
    const ativo = item("REF-AZ-042", { versao: 2, modeloId: "v2" });
    // A ordem de entrada não decide nada: nem reprovado antes do ativo, nem o contrário.
    for (const itens of [
      [reprovado, ativo],
      [ativo, reprovado],
    ]) {
      const indice = indexarCatalogo(itens, TAMANHOS_AVE);
      for (const nome of ["REF-AZ-042.jpg", "REF-AZ-042-P.jpg"]) {
        // O ativo explica o nome inteiro, mas o reprovado REF-AZ também é prefixo dele (o resto "-042" vem depois de um
        // separador): o sistema não escolhe sozinho, e a foto não vai para o ativo nem some em silêncio.
        const r = casarNomeArquivo(nome, indice);
        expect(r.tipo).toBe("ambiguo");
        // Todos os itens, do SKU mais comprido para o mais curto.
        if (r.tipo === "ambiguo") expect(r.candidatos).toEqual([ativo, reprovado]);
      }
      // O que só um dos dois explica segue com ele.
      expect(resumo(casarNomeArquivo("REF-AZ.jpg", indice))).toBe("reprovado");
      expect(resumo(casarNomeArquivo("REF-AZ-P.jpg", indice))).toBe("reprovado");
    }
  });
});

describe("chaveComparacao", () => {
  it("separadores viram hífen, em maiúsculas", () => {
    expect(chaveComparacao("Ref_a.b c/d")).toBe("REF-A-B-C-D");
  });

  it("nunca apaga separador nem junta repetições (a fronteira fica)", () => {
    expect(chaveComparacao("REF (1)")).toBe("REF-(1)");
    expect(chaveComparacao("a  b")).toBe("A--B");
  });

  it("tira acento composto e combinante e apara as pontas", () => {
    expect(chaveComparacao("  Ação\u0301 ")).toBe("ACAO");
    expect(chaveComparacao("co\u0301pia")).toBe("COPIA");
  });
});

describe("tirarExtensaoImagem", () => {
  it("só tira extensão de imagem, sem diferenciar caixa", () => {
    expect(tirarExtensaoImagem("REF.AZ")).toBe("REF.AZ");
    expect(tirarExtensaoImagem("x.JPEG")).toBe("x");
    expect(tirarExtensaoImagem("a.b.PNG")).toBe("a.b");
    expect(tirarExtensaoImagem("lista.pdf")).toBe("lista.pdf");
    expect(tirarExtensaoImagem("semextensao")).toBe("semextensao");
    expect(tirarExtensaoImagem(".jpg")).toBe("");
  });

  it("cobre as extensões do plano (HEIC também: ele é recusado depois do casamento)", () => {
    expect([...EXTENSOES_IMAGEM].sort()).toEqual([
      "avif",
      "bmp",
      "gif",
      "heic",
      "heif",
      "jpeg",
      "jpg",
      "png",
      "tif",
      "tiff",
      "webp",
    ]);
    for (const ext of EXTENSOES_IMAGEM) expect(tirarExtensaoImagem(`foto.${ext}`)).toBe("foto");
  });
});

describe("desempenho", () => {
  it("indexa 5.000 itens e casa 500 nomes em menos de 200 ms", () => {
    const pad = (n: number, w: number) => String(n).padStart(w, "0");
    const itens = Array.from({ length: 5000 }, (_, i) =>
      item(i % 2 === 0 ? `OPVL${pad(i, 4)}AZ` : `OPVL${pad(i, 4)}AZ042`),
    );
    const caudas = ["", "P", "-M", "_final", "40", " (1)"];
    const nomes = Array.from({ length: 500 }, (_, k) => {
      const alvo = itens[k * 10 + (k % 10)];
      return { alvo, nome: `${alvo.skuCor}${caudas[k % caudas.length]}.jpg` };
    });

    const t0 = performance.now();
    const indice = indexarCatalogo(itens, TAMANHOS_AVE);
    const resultados = nomes.map((n) => casarNomeArquivo(n.nome, indice));
    const ms = performance.now() - t0;

    resultados.forEach((r, k) => {
      expect(r.tipo).toBe("casou");
      if (r.tipo === "casou") expect(r.item).toBe(nomes[k].alvo);
    });
    expect(ms).toBeLessThan(200);
  });
});
