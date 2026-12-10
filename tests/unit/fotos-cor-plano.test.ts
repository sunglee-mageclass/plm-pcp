import { describe, it, expect } from "vitest";
import { chaveVariante } from "@/lib/armario/variante-chave";
import { indexarCatalogo, casarNomeArquivo } from "@/lib/import/fotos-cor/casar";
import { LIMITES, modelosCasados, montarPlano } from "@/lib/import/fotos-cor/plano";
import {
  TEXTO_ABA_FOTOS_POR_COR,
  TEXTO_BLOQUEIO,
  TEXTO_CONFERINDO_CATALOGO,
  TEXTO_CONFERIR_DE_NOVO,
  TEXTO_ERRO_LEITURA,
  TEXTO_IMPORTAR,
  TEXTO_INTRO,
  TEXTO_LENDO_CATALOGO,
  TEXTO_LIMITE_LOTE,
  TEXTO_NENHUMA_FOTO,
  TEXTO_RECOMECAR,
  TEXTO_SELECIONAR_FOTOS,
  TEXTO_TAMANHO_NO_MEIO,
  TEXTO_TENTAR_DE_NOVO,
  TEXTO_USAR_OUTRA_FOTO,
  plural,
  textoConferindoCores,
  textoDesmarcadaDe,
  textoExemplo,
  textoFicamDeFora,
  textoImportarArquivo,
  textoLinhaCatalogo,
  textoMotivo,
  textoRefCorSku,
  textoResumoPrevia,
  textoUsarOutraFotoPara,
  textoVaoReceberFoto,
} from "@/lib/import/fotos-cor/textos";
import type {
  ArquivoEntrada,
  ItemCatalogo,
  Motivo,
  VarianteServidor,
} from "@/lib/import/fotos-cor/tipos";
import { CATALOGO, I1, I2, I3, I4A, I4B, I6, TAMANHOS_AVE } from "../fixtures/fotos-cor-casos";

// Plano puro do Importar fotos por cor: o que vai ser gravado (casadas) × o que fica de fora (com motivo), e os
// textos desses motivos. Sem rede, sem tela. O catálogo é o da fixture do matcher (Tarefa 1); o estado das cores
// (o que o servidor devolve em `modelo_variante_fotos_listar`) é montado à mão.

// Os 3 caracteres que mais se perdem na digitação, dados por código: o texto de `textos.ts` é conferido contra eles.
const TRACO = String.fromCharCode(0x2014); // — (travessão)
const PONTO = String.fromCharCode(0x00b7); // · (ponto médio)
const SETA = String.fromCharCode(0x203a); // › (aspa angular simples)

const MIB = 1024 * 1024;

/** Rótulo da cor como o `FotoPorCorSecao` mostra: "COR - APELIDO". */
const C_AZUL_INDIGO = "AZUL - INDIGO";

function arq(id: string, nome: string, extra: Partial<ArquivoEntrada> = {}): ArquivoEntrada {
  const ext = nome.includes(".") ? nome.slice(nome.lastIndexOf(".") + 1).toLowerCase() : "";
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return { id, nome, bytes: 1000, mime, ...extra };
}

function variante(p: Partial<VarianteServidor>): VarianteServidor {
  return {
    variante_tecido_id: null,
    produto_variante_id: null,
    cor_id: null,
    cor_apelido_id: null,
    cor_nome: null,
    cor_apelido_nome: null,
    ordem: null,
    foto_path: null,
    ...p,
  };
}

// As 3 cores do VESTIDO SUELEN no servidor (interno: ponteiro em variante_tecido_id).
const V_AZUL_INDIGO = variante({
  variante_tecido_id: "vt-azul-indigo",
  cor_id: "cor-azul",
  cor_apelido_id: "apelido-indigo",
  cor_nome: "AZUL",
  cor_apelido_nome: "INDIGO",
  ordem: 1,
});
const V_AZUL = variante({
  variante_tecido_id: "vt-azul",
  cor_id: "cor-azul",
  cor_apelido_id: null,
  cor_nome: "AZUL",
  ordem: 2,
});
const V_PRETO_213 = variante({
  variante_tecido_id: "vt-preto-213",
  cor_id: "cor-preto",
  cor_apelido_id: "apelido-213",
  cor_nome: "PRETO",
  cor_apelido_nome: "213",
  ordem: 3,
});
const CHAVE_PRETO_213 = "modelo-suelen|vt-preto-213||cor-preto|apelido-213";

const comFoto = (v: VarianteServidor): VarianteServidor => ({
  ...v,
  foto_path: "t/variante-fotos/m/x.jpg",
});

function estadoLivre(): Map<string, VarianteServidor[]> {
  return new Map([
    ["modelo-suelen", [V_AZUL_INDIGO, V_AZUL, V_PRETO_213]],
    [
      "modelo-macacao",
      [
        variante({
          variante_tecido_id: "vt-vermelho",
          cor_id: "cor-vermelho",
          cor_apelido_id: "apelido-099",
          ordem: 1,
        }),
      ],
    ],
  ]);
}

const INDICE = indexarCatalogo(CATALOGO, TAMANHOS_AVE);
const plano = (
  arquivos: ArquivoEntrada[],
  estado = estadoLivre(),
  escolhas?: Parameters<typeof montarPlano>[3],
) => montarPlano(arquivos, INDICE, estado, escolhas);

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

function permutacoes<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) =>
    permutacoes([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]),
  );
}

const motivosDeFora = (p: ReturnType<typeof plano>) =>
  p.deFora.map((d) => ({ id: d.arquivoId, codigo: d.motivo.codigo }));

describe("LIMITES", () => {
  it("500 fotos, 20 MB cada, só JPG/PNG/WEBP", () => {
    expect(LIMITES).toEqual({
      maxArquivos: 500,
      maxBytes: 20 * 1024 * 1024,
      extensoes: ["jpg", "jpeg", "png", "webp"],
    });
  });
});

describe("checagem do arquivo (roda antes do casamento)", () => {
  it("HEIC vira formato_nao_suportado com a extensão em maiúsculas", () => {
    const p = plano([arq("1", "x.heic", { mime: "image/heic" })]);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora).toEqual([
      {
        arquivoId: "1",
        nome: "x.heic",
        motivo: { codigo: "formato_nao_suportado", extensao: "HEIC" },
      },
    ]);
  });

  it("HEIC sem mime (o navegador nem sempre informa) também é recusado", () => {
    const p = plano([arq("1", "IMG_0001.HEIC", { mime: "" })]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "formato_nao_suportado", extensao: "HEIC" });
  });

  it("um HEIC com nome de SKU NÃO casa: a checagem do arquivo vem antes do casamento", () => {
    const p = plano([arq("1", "OPVL1497PT213.heic", { mime: "image/heic" })]);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora[0].motivo.codigo).toBe("formato_nao_suportado");
    expect(
      modelosCasados([arq("1", "OPVL1497PT213.heic", { mime: "image/heic" })], INDICE),
    ).toEqual([]);
  });

  it("GIF e SVG também são recusados como formato", () => {
    const p = plano([
      arq("1", "a.gif", { mime: "image/gif" }),
      arq("2", "b.svg", { mime: "image/svg+xml" }),
    ]);
    expect(p.deFora.map((d) => d.motivo)).toEqual([
      { codigo: "formato_nao_suportado", extensao: "GIF" },
      { codigo: "formato_nao_suportado", extensao: "SVG" },
    ]);
  });

  it("extensão aceita, mas o mime diz HEIC: recusa pelo formato real", () => {
    const p = plano([arq("1", "OPVL1497PT213.jpg", { mime: "image/heic" })]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "formato_nao_suportado", extensao: "HEIC" });
  });

  it("25 MB vira grande_demais com mb 25", () => {
    const p = plano([arq("1", "OPVL1497PT213.jpg", { bytes: 25 * MIB })]);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "grande_demais", mb: 25 });
  });

  it("exatamente 20 MB passa; 1 byte a mais é recusado e o mb arredonda para cima (nunca '20 MB' acima de 20)", () => {
    expect(plano([arq("1", "OPVL1497PT213.jpg", { bytes: 20 * MIB })]).aGravar).toHaveLength(1);
    const p = plano([arq("1", "OPVL1497PT213.jpg", { bytes: 20 * MIB + 1 })]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "grande_demais", mb: 21 });
  });

  it("application/pdf vira nao_imagem", () => {
    const p = plano([arq("1", "ficha.pdf", { mime: "application/pdf" })]);
    expect(p.deFora).toEqual([
      { arquivoId: "1", nome: "ficha.pdf", motivo: { codigo: "nao_imagem" } },
    ]);
  });

  it("sem mime e sem extensão de imagem (ex.: Thumbs.db, nome sem extensão) vira nao_imagem", () => {
    const p = plano([arq("1", "Thumbs.db", { mime: "" }), arq("2", "OPVL1497PT213", { mime: "" })]);
    expect(p.deFora.map((d) => d.motivo.codigo)).toEqual(["nao_imagem", "nao_imagem"]);
  });

  it("nome sem extensão, mas com mime de imagem aceito, segue para o casamento", () => {
    const p = plano([arq("1", "OPVL1497PT213", { mime: "image/jpeg" })]);
    expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["1"]);
  });

  it("precedência: nao_imagem, depois formato_nao_suportado, depois grande_demais", () => {
    const p = plano([
      arq("1", "a.pdf", { mime: "application/pdf", bytes: 30 * MIB }),
      arq("2", "b.heic", { mime: "image/heic", bytes: 30 * MIB }),
      arq("3", "c.jpg", { bytes: 30 * MIB }),
    ]);
    // deFora sai ordenado por código: formato_nao_suportado < grande_demais < nao_imagem
    expect(motivosDeFora(p)).toEqual([
      { id: "2", codigo: "formato_nao_suportado" },
      { id: "3", codigo: "grande_demais" },
      { id: "1", codigo: "nao_imagem" },
    ]);
  });

  it("arquivo de 0 bytes vira nao_imagem (nunca chega a aGravar), mesmo com nome de SKU e mime de imagem", () => {
    const vazio = arq("1", "OPVL1497PT213.jpg", { bytes: 0 });
    const p = plano([vazio]);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora).toEqual([
      { arquivoId: "1", nome: "OPVL1497PT213.jpg", motivo: { codigo: "nao_imagem" } },
    ]);
    expect(textoMotivo(p.deFora[0].motivo)).toBe("Não é uma imagem.");
    // Não casa: o produto dele nem entra na leitura do servidor.
    expect(modelosCasados([vazio], INDICE)).toEqual([]);
  });

  it("o File que o navegador entrega no lugar de uma PASTA (0 bytes, type vazio) é nao_imagem e nunca chega a aGravar, mesmo com nome de SKU", () => {
    // Sem a API de entradas, uma pasta solta chega em `dt.files` assim (ver fotos-cor-soltar.test.ts); `arquivosDoDrop` a devolve como veio.
    const comoEntrada = (id: string, f: File) => arq(id, f.name, { bytes: f.size, mime: f.type }); // a mesma tradução File → entrada que a tela faz
    const pastaSemPonto = new File([], "OPVL1497PT213"); // pasta com nome de SKU
    const pastaComPonto = new File([], "OPVL1497PT213.jpg"); // pasta cujo nome termina como imagem: só o 0 bytes a segura
    expect(pastaSemPonto.size).toBe(0);
    expect(pastaSemPonto.type).toBe("");

    const entradas = [comoEntrada("1", pastaSemPonto), comoEntrada("2", pastaComPonto)];
    const p = plano(entradas);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora).toEqual([
      { arquivoId: "1", nome: "OPVL1497PT213", motivo: { codigo: "nao_imagem" } },
      { arquivoId: "2", nome: "OPVL1497PT213.jpg", motivo: { codigo: "nao_imagem" } },
    ]);
    // Não casa: o produto dele nem entra na leitura do servidor.
    expect(modelosCasados(entradas, INDICE)).toEqual([]);
  });

  it("0 bytes vale antes dos outros motivos (um .heic vazio é nao_imagem, não formato) e 1 byte já passa", () => {
    const p = plano([
      arq("1", "x.heic", { mime: "image/heic", bytes: 0 }),
      arq("2", "b.jpg", { mime: "application/pdf", bytes: 0 }),
      arq("3", "OPVL1497PT213.jpg", { bytes: -1 }),
    ]);
    expect(p.aGravar).toEqual([]);
    expect(motivosDeFora(p)).toEqual([
      { id: "2", codigo: "nao_imagem" },
      { id: "3", codigo: "nao_imagem" },
      { id: "1", codigo: "nao_imagem" },
    ]);
    expect(plano([arq("1", "OPVL1497PT213.jpg", { bytes: 1 })]).aGravar).toHaveLength(1);
  });
});

describe("tipo de arquivo fecha por padrão (mime esquisito nunca chega a aGravar)", () => {
  // Nome = SKU exato: se a checagem do arquivo deixasse passar, o arquivo casaria e iria para aGravar.
  const SKU = "OPVL1497PT213";
  const SEM_FORMATO_VAZIO = /Formato\s+não aceito/; // "Formato  não aceito": o rótulo do formato veio vazio

  it.each([
    ["image/ com .jpg", "image/", `${SKU}.jpg`],
    ["image/ com .exe", "image/", `${SKU}.exe`],
    ["image/ sem extensão", "image/", SKU],
    ["image/;q=1 (só parâmetro)", "image/;q=1", `${SKU}.jpg`],
    ["image/;q=1 sem extensão", "image/;q=1", SKU],
    ["só parâmetro, sem tipo", ";charset=x", `${SKU}.jpg`],
    ["image/+ (subtipo só o sinal)", "image/+", `${SKU}.jpg`],
  ])("%s → nao_imagem, fora de aGravar", (_rotulo, mime, nome) => {
    const p = plano([arq("1", nome, { mime })]);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora).toEqual([{ arquivoId: "1", nome, motivo: { codigo: "nao_imagem" } }]);
    expect(modelosCasados([arq("1", nome, { mime })], INDICE)).toEqual([]);
  });

  it.each([
    ["image/+xml (subtipo só com sufixo)", "image/+xml", `${SKU}.jpg`, "XML"],
    ["image/+xml sem extensão", "image/+xml", SKU, "XML"],
    ["image/png+zip (o sufixo não pode virar png)", "image/png+zip", `${SKU}.png`, "PNG+ZIP"],
    ["image/png+zip sem extensão", "image/png+zip", SKU, "PNG+ZIP"],
    ["image/jpeg+xml", "image/jpeg+xml", `${SKU}.jpg`, "JPEG+XML"],
    ["image/svg+xml", "image/svg+xml", `${SKU}.svg`, "SVG"],
    ["image/pjpeg", "image/pjpeg", `${SKU}.jpg`, "PJPEG"],
    ["image/heic", "image/heic", SKU, "HEIC"],
  ])("%s → formato_nao_suportado (%#), fora de aGravar", (_rotulo, mime, nome, rotulo) => {
    const p = plano([arq("1", nome, { mime })]);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora).toHaveLength(1);
    expect(p.deFora[0].motivo).toEqual({ codigo: "formato_nao_suportado", extensao: rotulo });
    expect(textoMotivo(p.deFora[0].motivo)).toBe(
      `Formato ${rotulo} não aceito ${TRACO} envie JPG, PNG ou WEBP (foto HEIC do iPhone: exporte como JPG).`,
    );
  });

  it("nenhum desses mimes gera texto de formato com rótulo vazio ('Formato  não aceito')", () => {
    const mimes = [
      "image/",
      "image/;q=1",
      "image/+xml",
      "image/+",
      "image/png+zip",
      ";x",
      "image/ ",
      "image/;",
    ];
    for (const mime of mimes) {
      const p = plano([arq("1", `${SKU}.jpg`, { mime })]);
      expect(p.aGravar).toEqual([]);
      for (const d of p.deFora) expect(textoMotivo(d.motivo)).not.toMatch(SEM_FORMATO_VAZIO);
    }
  });

  it.each([
    ["image/webp sem extensão", "image/webp", SKU],
    ["IMAGE/JPEG em maiúsculas", "IMAGE/JPEG", `${SKU}.jpg`],
    ["image/jpeg; charset=x (parâmetro é descartado)", "image/jpeg; charset=x", `${SKU}.jpg`],
    ["image/png com espaços em volta", "  image/png  ", `${SKU}.png`],
    ["image/jpg (grafia comum, não padrão)", "image/jpg", `${SKU}.jpeg`],
    ["extensão desconhecida com mime aceito (.jfif)", "image/jpeg", `${SKU}.jfif`],
    // Aceito por desenho (ruling): a checagem não lê bytes; a barreira é a assinatura (JPEG/PNG/WEBP) conferida em gravar.ts.
    [".pdf com mime forjado image/png passa", "image/png", `${SKU}.pdf`],
    [".exe com mime forjado image/jpeg passa", "image/jpeg", `${SKU}.exe`],
  ])("%s → segue para o casamento", (_rotulo, mime, nome) => {
    const p = plano([arq("1", nome, { mime })]);
    expect(p.deFora).toEqual([]);
    expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["1"]);
  });

  it("sem mime (ou mime só com espaços) vale a extensão: .JPG passa, .heic e .pdf não", () => {
    for (const mime of ["", "   "]) {
      expect(plano([arq("1", `${SKU}.JPG`, { mime })]).aGravar).toHaveLength(1);
      expect(plano([arq("1", `${SKU}.heic`, { mime })]).deFora[0].motivo).toEqual({
        codigo: "formato_nao_suportado",
        extensao: "HEIC",
      });
      expect(plano([arq("1", `${SKU}.pdf`, { mime })]).deFora[0].motivo).toEqual({
        codigo: "nao_imagem",
      });
    }
  });

  it("extensão de imagem fora da lista com mime aceito (.heic + image/jpeg) segue recusada", () => {
    const p = plano([arq("1", `${SKU}.heic`, { mime: "image/jpeg" })]);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "formato_nao_suportado", extensao: "HEIC" });
  });
});

describe("casamento com a cor do produto", () => {
  it("cor livre: vai para aGravar com o ponteiro da variante vindo do estado", () => {
    const p = plano([arq("1", "OPVL1497PT213.jpg")]);
    expect(p.deFora).toEqual([]);
    expect(p.aGravar).toHaveLength(1);
    const l = p.aGravar[0];
    expect(l.arquivoId).toBe("1");
    expect(l.nome).toBe("OPVL1497PT213.jpg");
    expect(l.item).toBe(I3);
    expect(l.alvo).toEqual({
      modeloId: "modelo-suelen",
      varianteTecidoId: "vt-preto-213",
      produtoVarianteId: null,
      corId: "cor-preto",
      corApelidoId: "apelido-213",
    });
    expect(l.alternativas).toEqual([]);
  });

  it("chaveAlvo é a chaveVariante do alvo (modelo | variante_tecido | produto_variante | cor | apelido)", () => {
    const l = plano([arq("1", "OPVL1497PT213.jpg")]).aGravar[0];
    expect(l.chaveAlvo).toBe(CHAVE_PRETO_213); // a forma da chave, literal
    expect(l.chaveAlvo).toBe(
      chaveVariante({
        modelo_id: "modelo-suelen",
        variante_tecido_id: "vt-preto-213",
        produto_variante_id: null,
        cor_id: "cor-preto",
        cor_apelido_id: "apelido-213",
      }),
    );
  });

  it("produto comprado: o ponteiro é produto_variante_id e a chave sai com a variante_tecido vazia", () => {
    const rev = item("ACBO0200PR001", {
      modeloId: "modelo-rev",
      origem: "revenda",
      corId: "cor-preto",
      corApelidoId: null,
    });
    const indice = indexarCatalogo([rev], null);
    const estado = new Map([
      [
        "modelo-rev",
        [
          variante({
            produto_variante_id: "pv-1",
            cor_id: "cor-preto",
            cor_apelido_id: null,
            ordem: 1,
          }),
        ],
      ],
    ]);
    const p = montarPlano([arq("1", "ACBO0200PR001.jpg")], indice, estado);
    expect(p.aGravar).toHaveLength(1);
    expect(p.aGravar[0].alvo).toEqual({
      modeloId: "modelo-rev",
      varianteTecidoId: null,
      produtoVarianteId: "pv-1",
      corId: "cor-preto",
      corApelidoId: null,
    });
    expect(p.aGravar[0].chaveAlvo).toBe("modelo-rev||pv-1|cor-preto|");
  });

  it("a cor casa por cor_id E cor_apelido_id: AZUL e AZUL/INDIGO são cores diferentes do mesmo produto", () => {
    const p = plano([arq("1", "OPVL1497AZ042.jpg"), arq("2", "OPVL1497AZ.jpg")]);
    const porId = Object.fromEntries(p.aGravar.map((l) => [l.arquivoId, l.alvo.varianteTecidoId]));
    expect(porId).toEqual({ "1": "vt-azul-indigo", "2": "vt-azul" });
  });

  it("a cor já tem foto: ja_tinha_foto (e não entra em aGravar)", () => {
    const estado = estadoLivre();
    estado.set("modelo-suelen", [V_AZUL_INDIGO, V_AZUL, comFoto(V_PRETO_213)]);
    const p = plano([arq("1", "OPVL1497PT213.jpg"), arq("2", "OPVL1497AZ.jpg")], estado);
    expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["2"]);
    expect(p.deFora).toEqual([
      { arquivoId: "1", nome: "OPVL1497PT213.jpg", motivo: { codigo: "ja_tinha_foto", item: I3 } },
    ]);
  });

  it("foto_path vazio ou só espaços conta como sem foto", () => {
    const estado = estadoLivre();
    estado.set("modelo-suelen", [V_AZUL_INDIGO, V_AZUL, { ...V_PRETO_213, foto_path: "  " }]);
    expect(plano([arq("1", "OPVL1497PT213.jpg")], estado).aGravar).toHaveLength(1);
  });

  it("a cor não está no produto: cor_nao_encontrada", () => {
    const estado = estadoLivre();
    estado.set("modelo-suelen", [V_AZUL_INDIGO, V_AZUL]);
    const p = plano([arq("1", "OPVL1497PT213.jpg")], estado);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "cor_nao_encontrada", item: I3 });
  });

  it("produto SEM entrada no estado nunca vai para aGravar (cor_nao_encontrada): leitura que não veio não vira 'sem foto'", () => {
    const p = plano([arq("1", "OPVL1497PT213.jpg")], new Map());
    expect(p.aGravar).toEqual([]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "cor_nao_encontrada", item: I3 });
  });

  it("2 variantes com a mesma cor: cor_repetida_no_produto, mesmo que uma delas já tenha foto", () => {
    const estado = estadoLivre();
    const outra = { ...V_PRETO_213, variante_tecido_id: "vt-preto-213-b" };
    estado.set("modelo-suelen", [V_AZUL_INDIGO, comFoto(V_PRETO_213), outra]);
    const p = plano([arq("1", "OPVL1497PT213.jpg")], estado);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "cor_repetida_no_produto", item: I3 });
  });

  it("idempotência: com todas as cores já com foto, nada vai para aGravar e todas são ja_tinha_foto", () => {
    const estado = new Map<string, VarianteServidor[]>();
    for (const [k, vs] of estadoLivre()) estado.set(k, vs.map(comFoto));
    const p = plano(
      [
        arq("1", "OPVL1497PT213.jpg"),
        arq("2", "OPVL1497AZ042-P.jpg"),
        arq("3", "OPVL1497AZ.jpg"),
        arq("4", "OPVM0595VM099.jpg"),
        arq("5", "OPVM0595VM099 (1).jpg"), // 2 fotos da mesma cor que já tem foto: as duas ficam de fora
      ],
      estado,
    );
    expect(p.aGravar).toHaveLength(0);
    expect(p.deFora).toHaveLength(5);
    expect(p.deFora.every((d) => d.motivo.codigo === "ja_tinha_foto")).toBe(true);
  });
});

describe("o que o matcher devolve nunca vira aGravar", () => {
  it("sem SKU, SKU repetido e reprovado vão para deFora com o que o matcher achou", () => {
    const p = plano([
      arq("1", "IMG_4521.jpg"),
      arq("2", "ACBO0171BG118.jpg"),
      arq("3", "OPVC1614OW001.jpg"),
    ]);
    expect(p.aGravar).toEqual([]);
    const m = Object.fromEntries(p.deFora.map((d) => [d.arquivoId, d.motivo]));
    expect(m["1"]).toEqual({ codigo: "sem_sku" });
    expect(m["2"]).toEqual({ codigo: "sku_repetido", itens: [I4A, I4B] });
    expect(m["3"]).toEqual({ codigo: "reprovado", item: I6 });
  });

  it("ambíguo: a lista de candidatos traz os ativos e os reprovados (R7)", () => {
    const ativo = item("REF9-AZ");
    const reprovado = item("REF9-AZ-1", { reprovado: true });
    const indice = indexarCatalogo([ativo, reprovado], null);
    const estado = new Map([
      [ativo.modeloId, [variante({ variante_tecido_id: "v", cor_id: ativo.corId, ordem: 1 })]],
    ]);
    const p = montarPlano([arq("1", "REF9-AZ-1.jpg")], indice, estado);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora[0].motivo).toEqual({ codigo: "ambiguo", candidatos: [reprovado, ativo] });
    expect(casarNomeArquivo("REF9-AZ-1.jpg", indice).tipo).toBe("ambiguo");
  });

  it("um ativo e um reprovado com o mesmo SKU: vence o ativo, que casa normalmente (R9)", () => {
    const ativo = item("REF8AZ");
    const velho = item("REF8AZ", { reprovado: true, modeloId: "modelo-velho" });
    const indice = indexarCatalogo([velho, ativo], null);
    const estado = new Map([
      [ativo.modeloId, [variante({ variante_tecido_id: "v", cor_id: ativo.corId, ordem: 1 })]],
    ]);
    const p = montarPlano([arq("1", "REF8AZ.jpg")], indice, estado);
    expect(p.aGravar.map((l) => l.item)).toEqual([ativo]);
  });
});

describe("várias fotos da mesma cor", () => {
  const P = arq("a", "OPVL1497PT213-P.jpg");
  const EXATO = arq("b", "OPVL1497PT213.jpg");
  const COPIA = arq("c", "OPVL1497PT213 (1).jpg");

  it.each(
    permutacoes([P, EXATO, COPIA]).map(
      (ordem) => [ordem.map((a) => a.id).join(""), ordem] as const,
    ),
  )("o vencedor é o nome mais limpo, em qualquer ordem de entrada (%s)", (_rotulo, ordem) => {
    const p = plano([...ordem]);
    expect(p.aGravar).toHaveLength(1);
    const l = p.aGravar[0];
    expect(l.arquivoId).toBe("b");
    expect(l.nome).toBe("OPVL1497PT213.jpg");
    expect(l.chaveAlvo).toBe(CHAVE_PRETO_213);
    // as alternativas seguem a MESMA ordem do ranking: "-P" (resto de 2) antes de " (1)" (resto de 4)
    expect(l.alternativas).toEqual([
      { arquivoId: "a", nome: "OPVL1497PT213-P.jpg" },
      { arquivoId: "c", nome: "OPVL1497PT213 (1).jpg" },
    ]);
    expect(p.deFora).toEqual([
      // deFora: mesmo código, então por nome (o espaço vem antes do hífen)
      {
        arquivoId: "c",
        nome: "OPVL1497PT213 (1).jpg",
        motivo: { codigo: "outra_foto_no_lote", item: I3, vencedor: "OPVL1497PT213.jpg" },
      },
      {
        arquivoId: "a",
        nome: "OPVL1497PT213-P.jpg",
        motivo: { codigo: "outra_foto_no_lote", item: I3, vencedor: "OPVL1497PT213.jpg" },
      },
    ]);
  });

  it("empate no tamanho do resto: o nome em ordem alfabética (M antes de P) decide, mesmo com os ids ao contrário", () => {
    const M = arq("z", "OPVL1497PT213-M.jpg"); // nome menor, id maior
    const Pp = arq("a", "OPVL1497PT213-P.jpg"); // nome maior, id menor
    for (const ordem of permutacoes([M, Pp])) {
      expect(plano(ordem).aGravar.map((l) => l.arquivoId)).toEqual(["z"]);
    }
  });

  it("nomes iguais ignorando caixa: o menor id decide", () => {
    const um = arq("1", "OPVL1497PT213-p.jpg");
    const dois = arq("2", "OPVL1497PT213-P.jpg");
    for (const ordem of permutacoes([um, dois])) {
      const p = plano(ordem);
      expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["1"]);
      expect(p.aGravar[0].alternativas).toEqual([{ arquivoId: "2", nome: "OPVL1497PT213-P.jpg" }]);
    }
  });

  it("escolhido.set(chaveAlvo, id) troca o vencedor; o antigo vira outra_foto_no_lote com o nome do novo", () => {
    const p = plano([P, EXATO, COPIA], estadoLivre(), {
      escolhido: new Map([[CHAVE_PRETO_213, "c"]]),
    });
    expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["c"]);
    expect(p.aGravar[0].alternativas).toEqual([
      { arquivoId: "b", nome: "OPVL1497PT213.jpg" },
      { arquivoId: "a", nome: "OPVL1497PT213-P.jpg" },
    ]);
    const antigo = p.deFora.find((d) => d.arquivoId === "b")!;
    expect(antigo.motivo).toEqual({
      codigo: "outra_foto_no_lote",
      item: I3,
      vencedor: "OPVL1497PT213 (1).jpg",
    });
  });

  it("escolhido com um id que não é desta cor (ou que não existe) é ignorado", () => {
    const outraCor = arq("z", "OPVM0595VM099.jpg");
    for (const id of ["z", "nao-existe"]) {
      const p = plano([P, EXATO, COPIA, outraCor], estadoLivre(), {
        escolhido: new Map([[CHAVE_PRETO_213, id]]),
      });
      expect(p.aGravar.map((l) => l.arquivoId).sort()).toEqual(["b", "z"]);
    }
  });

  it("desmarcar o vencedor: ele vira desmarcada e NENHUM outro arquivo é promovido", () => {
    const p = plano([P, EXATO, COPIA], estadoLivre(), { desmarcados: new Set(["b"]) });
    expect(p.aGravar).toEqual([]);
    const m = Object.fromEntries(p.deFora.map((d) => [d.arquivoId, d.motivo]));
    expect(m["b"]).toEqual({ codigo: "desmarcada", item: I3 });
    expect(m["a"]).toEqual({
      codigo: "outra_foto_no_lote",
      item: I3,
      vencedor: "OPVL1497PT213.jpg",
    });
    expect(m["c"]).toEqual({
      codigo: "outra_foto_no_lote",
      item: I3,
      vencedor: "OPVL1497PT213.jpg",
    });
  });

  it("desmarcar quem perdeu não muda nada: o vencedor segue sendo gravado", () => {
    const p = plano([P, EXATO, COPIA], estadoLivre(), { desmarcados: new Set(["a"]) });
    expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["b"]);
    expect(p.deFora.find((d) => d.arquivoId === "a")!.motivo.codigo).toBe("outra_foto_no_lote");
  });

  it("desmarcar o vencedor automático e escolher outro: o escolhido é gravado", () => {
    const p = plano([P, EXATO, COPIA], estadoLivre(), {
      desmarcados: new Set(["b"]),
      escolhido: new Map([[CHAVE_PRETO_213, "a"]]),
    });
    expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["a"]);
    expect(p.deFora.find((d) => d.arquivoId === "b")!.motivo.codigo).toBe("outra_foto_no_lote");
  });

  it("desmarcar um arquivo que já ficou de fora por outro motivo mantém o motivo original", () => {
    const p = plano([arq("1", "IMG_4521.jpg")], estadoLivre(), { desmarcados: new Set(["1"]) });
    expect(p.deFora).toEqual([
      { arquivoId: "1", nome: "IMG_4521.jpg", motivo: { codigo: "sem_sku" } },
    ]);
  });

  it("3 fotos de uma cor que JÁ tem foto: as 3 são ja_tinha_foto (ninguém é eleito vencedor)", () => {
    const estado = estadoLivre();
    estado.set("modelo-suelen", [V_AZUL_INDIGO, V_AZUL, comFoto(V_PRETO_213)]);
    const p = plano([P, EXATO, COPIA], estado);
    expect(p.aGravar).toEqual([]);
    expect(p.deFora.map((d) => d.motivo.codigo)).toEqual([
      "ja_tinha_foto",
      "ja_tinha_foto",
      "ja_tinha_foto",
    ]);
  });

  it("cores diferentes do mesmo produto não disputam: cada uma tem o seu vencedor", () => {
    const p = plano([
      arq("1", "OPVL1497PT213.jpg"),
      arq("2", "OPVL1497AZ.jpg"),
      arq("3", "OPVL1497AZ042.jpg"),
    ]);
    expect(p.aGravar.map((l) => l.arquivoId)).toEqual(["1", "2", "3"]);
    expect(p.deFora).toEqual([]);
  });
});

describe("ordem do plano", () => {
  it("deFora sai ordenado por código e depois por nome, qualquer que seja a ordem de entrada", () => {
    const lote = [
      arq("1", "ficha.pdf", { mime: "application/pdf" }),
      arq("2", "IMG_9.jpg"),
      arq("3", "IMG_10.jpg"),
      arq("4", "b.heic", { mime: "image/heic" }),
      arq("5", "a.heic", { mime: "image/heic" }),
      arq("6", "OPVC1614OW001.jpg"),
    ];
    const esperado = [
      { id: "5", codigo: "formato_nao_suportado" }, // a.heic
      { id: "4", codigo: "formato_nao_suportado" }, // b.heic
      { id: "1", codigo: "nao_imagem" },
      { id: "6", codigo: "reprovado" },
      { id: "2", codigo: "sem_sku" }, // IMG_9 antes de IMG_10 (comparação numérica)
      { id: "3", codigo: "sem_sku" },
    ];
    for (const ordem of permutacoes(lote.slice(0, 5))) {
      expect(motivosDeFora(plano([...ordem, lote[5]]))).toEqual(esperado);
    }
  });

  it("deFora: nomes iguais ignorando a caixa desempatam pelo id", () => {
    const a = arq("2", "IMG_1.jpg");
    const b = arq("1", "img_1.JPG");
    for (const ordem of permutacoes([a, b])) {
      expect(plano(ordem).deFora.map((d) => d.arquivoId)).toEqual(["1", "2"]);
    }
  });

  it("aGravar mantém a ordem em que cada cor apareceu pela 1ª vez no lote, estável com a troca de vencedor", () => {
    const lote = [
      arq("1", "OPVL1497AZ.jpg"),
      arq("2", "OPVL1497PT213-P.jpg"),
      arq("3", "OPVL1497PT213.jpg"),
      arq("4", "OPVM0595VM099.jpg"),
    ];
    expect(plano(lote).aGravar.map((l) => l.arquivoId)).toEqual(["1", "3", "4"]);
    const trocado = plano(lote, estadoLivre(), { escolhido: new Map([[CHAVE_PRETO_213, "2"]]) });
    expect(trocado.aGravar.map((l) => l.arquivoId)).toEqual(["1", "2", "4"]);
  });
});

describe("modelosCasados", () => {
  it("devolve os ids dos produtos, sem repetir, só de quem casou (e passou na checagem do arquivo)", () => {
    const ids = modelosCasados(
      [
        arq("1", "OPVL1497PT213.jpg"),
        arq("2", "OPVL1497AZ042-P.jpg"), // mesmo produto da 1
        arq("3", "OPVM0595VM099.jpg"),
        arq("4", "IMG_4521.jpg"), // sem SKU
        arq("5", "ACBO0171BG118.jpg"), // SKU repetido
        arq("6", "OPVC1614OW001.jpg"), // reprovado
        arq("7", "OPVM0595VM099.heic", { mime: "image/heic" }), // arquivo recusado
        arq("8", "OPVL1497PT213.pdf", { mime: "application/pdf" }),
      ],
      INDICE,
    );
    expect(ids).toEqual(["modelo-suelen", "modelo-macacao"]);
  });

  it("lote sem nenhum casamento devolve lista vazia", () => {
    expect(modelosCasados([arq("1", "IMG_1.jpg")], INDICE)).toEqual([]);
    expect(modelosCasados([], INDICE)).toEqual([]);
  });
});

describe("textoMotivo", () => {
  // Uma amostra de cada código. O tipo `Record<codigo, Motivo>` faz o tsc falhar se um código novo ficar sem amostra.
  const AMOSTRAS: Record<Motivo["codigo"], Motivo> = {
    nao_imagem: { codigo: "nao_imagem" },
    formato_nao_suportado: { codigo: "formato_nao_suportado", extensao: "HEIC" },
    grande_demais: { codigo: "grande_demais", mb: 25 },
    sem_sku: { codigo: "sem_sku" },
    ambiguo: { codigo: "ambiguo", candidatos: [I1, I2] },
    sku_repetido: { codigo: "sku_repetido", itens: [I4A, I4B] },
    reprovado: { codigo: "reprovado", item: I6 },
    cor_nao_encontrada: { codigo: "cor_nao_encontrada", item: I1 },
    cor_repetida_no_produto: { codigo: "cor_repetida_no_produto", item: I1 },
    ja_tinha_foto: { codigo: "ja_tinha_foto", item: I1 },
    outra_foto_no_lote: { codigo: "outra_foto_no_lote", item: I1, vencedor: "OPVL1497AZ042.jpg" },
    desmarcada: { codigo: "desmarcada", item: I1 },
  };

  it.each(Object.entries(AMOSTRAS))(
    "%s tem texto em português, sem sobra de chave nem de marcador",
    (_codigo, motivo) => {
      const t = textoMotivo(motivo);
      expect(t.length).toBeGreaterThan(10);
      expect(t).not.toMatch(/[{}]|undefined|null|NaN/);
      expect(t.endsWith(".") || t.endsWith(")")).toBe(true);
    },
  );

  it("os códigos de AMOSTRAS são exatamente os 12 do tipo", () => {
    expect(Object.keys(AMOSTRAS).sort()).toEqual([
      "ambiguo",
      "cor_nao_encontrada",
      "cor_repetida_no_produto",
      "desmarcada",
      "formato_nao_suportado",
      "grande_demais",
      "ja_tinha_foto",
      "nao_imagem",
      "outra_foto_no_lote",
      "reprovado",
      "sem_sku",
      "sku_repetido",
    ]);
  });

  it("sem_sku, palavra por palavra", () => {
    expect(textoMotivo(AMOSTRAS.sem_sku)).toBe(
      "Nenhum SKU da loja no começo do nome. O nome precisa começar pelo SKU até a cor do produto.",
    );
  });

  it("ja_tinha_foto, palavra por palavra", () => {
    expect(textoMotivo(AMOSTRAS.ja_tinha_foto)).toBe(
      `VESTIDO SUELEN ${PONTO} ${C_AZUL_INDIGO} já tem foto ${TRACO} a importação não troca foto. Para trocar, use o card (Anexos ${SETA} Foto por cor).`,
    );
  });

  it("sku_repetido com 2 produtos, palavra por palavra (a fixture: mesmo nome e versão nos dois)", () => {
    expect(textoMotivo(AMOSTRAS.sku_repetido)).toBe(
      "O SKU ACBO0171BG118 pertence a 2 produtos: CLUTCH ELARA v1, CLUTCH ELARA v1. Corrija o cadastro para importar.",
    );
  });

  it("sku_repetido com 2 produtos de nome e versão diferentes, e versão ausente sem o 'v'", () => {
    const novo = { ...I4B, nome: "CLUTCH ELARA NOVA", versao: 2 };
    expect(textoMotivo({ codigo: "sku_repetido", itens: [I4A, novo] })).toBe(
      "O SKU ACBO0171BG118 pertence a 2 produtos: CLUTCH ELARA v1, CLUTCH ELARA NOVA v2. Corrija o cadastro para importar.",
    );
    const semVersao = { ...I4B, nome: "BOLSA ELARA", versao: null };
    expect(textoMotivo({ codigo: "sku_repetido", itens: [I4A, semVersao] })).toBe(
      "O SKU ACBO0171BG118 pertence a 2 produtos: CLUTCH ELARA v1, BOLSA ELARA. Corrija o cadastro para importar.",
    );
  });

  it("sku_repetido conta e lista PRODUTOS (modelId distintos), não cores", () => {
    const outraCor = {
      ...I4A,
      corId: "cor-x",
      corApelidoId: null,
      corNome: "X",
      apelidoNome: null,
    };
    const terceiro = { ...I4B, modeloId: "modelo-elara-c", nome: "CLUTCH ELARA C", versao: 3 };
    expect(textoMotivo({ codigo: "sku_repetido", itens: [I4A, outraCor, I4B, terceiro] })).toBe(
      "O SKU ACBO0171BG118 pertence a 3 produtos: CLUTCH ELARA v1, CLUTCH ELARA v1, CLUTCH ELARA C v3. Corrija o cadastro para importar.",
    );
  });

  it("sku_repetido dentro de UM produto (apelido sem sigla): texto próprio, palavra por palavra", () => {
    const outroApelido = { ...I3, corApelidoId: "apelido-x", apelidoNome: "X" };
    expect(textoMotivo({ codigo: "sku_repetido", itens: [I3, outroApelido] })).toBe(
      "O SKU OPVL1497PT213 aparece em mais de uma cor de VESTIDO SUELEN (cor ou apelido sem sigla). Corrija as siglas no cadastro para importar.",
    );
  });

  it("ambiguo lista 'SKU (produto · cor)' separados por vírgula e marca os reprovados", () => {
    expect(textoMotivo(AMOSTRAS.ambiguo)).toBe(
      `Mais de um SKU serve para este nome: OPVL1497AZ042 (VESTIDO SUELEN ${PONTO} ${C_AZUL_INDIGO}), OPVL1497AZ (VESTIDO SUELEN ${PONTO} AZUL). Renomeie deixando só um possível.`,
    );
    expect(textoMotivo({ codigo: "ambiguo", candidatos: [I3, I6] })).toBe(
      `Mais de um SKU serve para este nome: OPVL1497PT213 (VESTIDO SUELEN ${PONTO} PRETO - 213), OPVC1614OW001 (CAMISA NINA ${PONTO} OFF WHITE - 001 ${TRACO} reprovado). Renomeie deixando só um possível.`,
    );
  });

  it("os demais motivos, palavra por palavra", () => {
    expect(textoMotivo(AMOSTRAS.reprovado)).toBe(
      `CAMISA NINA ${PONTO} OFF WHITE - 001 está reprovado ${TRACO} não recebe foto.`,
    );
    expect(textoMotivo(AMOSTRAS.cor_nao_encontrada)).toBe(
      `A cor ${C_AZUL_INDIGO} não está no produto VESTIDO SUELEN (confira o Tecido 1 ou as cores do produto e salve o card).`,
    );
    expect(textoMotivo(AMOSTRAS.cor_repetida_no_produto)).toBe(
      `A cor ${C_AZUL_INDIGO} aparece mais de uma vez no produto VESTIDO SUELEN ${TRACO} envie pelo card (Anexos ${SETA} Foto por cor).`,
    );
    expect(textoMotivo(AMOSTRAS.outra_foto_no_lote)).toBe(
      `Outra foto deste lote vai para VESTIDO SUELEN ${PONTO} ${C_AZUL_INDIGO}: OPVL1497AZ042.jpg.`,
    );
    expect(textoMotivo(AMOSTRAS.desmarcada)).toBe("Você marcou para não importar.");
    expect(textoMotivo(AMOSTRAS.nao_imagem)).toBe("Não é uma imagem.");
    expect(textoMotivo(AMOSTRAS.formato_nao_suportado)).toBe(
      `Formato HEIC não aceito ${TRACO} envie JPG, PNG ou WEBP (foto HEIC do iPhone: exporte como JPG).`,
    );
    expect(textoMotivo(AMOSTRAS.grande_demais)).toBe(
      `Arquivo de 25 MB ${TRACO} o limite é 20 MB por foto.`,
    );
  });

  it("cor sem apelido sai só com o nome da cor, e o tamanho com decimal sai com vírgula", () => {
    expect(textoMotivo({ codigo: "ja_tinha_foto", item: I2 })).toContain(
      `VESTIDO SUELEN ${PONTO} AZUL já tem foto`,
    );
    expect(textoMotivo({ codigo: "grande_demais", mb: 20.5 })).toBe(
      `Arquivo de 20,5 MB ${TRACO} o limite é 20 MB por foto.`,
    );
  });

  it("o motivo de um arquivo que veio do plano tem o texto esperado (ponta a ponta)", () => {
    const p = plano([arq("1", "OPVL1497AZ042.heic", { mime: "image/heic" })]);
    expect(textoMotivo(p.deFora[0].motivo)).toBe(
      `Formato HEIC não aceito ${TRACO} envie JPG, PNG ou WEBP (foto HEIC do iPhone: exporte como JPG).`,
    );
  });
});

describe("textos da tela", () => {
  it("TEXTO_BLOQUEIO tem os 5 motivos, palavra por palavra", () => {
    expect(TEXTO_BLOQUEIO).toEqual({
      sem_formato:
        "A loja ainda não tem Formato do SKU. Configure em Config da Loja " +
        `${SETA} Formato do SKU para importar fotos por cor.`,
      formato_sem_ref: `O Formato do SKU da loja não usa a REF ${TRACO} o SKU até a cor se repete entre produtos e não serve para casar fotos.`,
      formato_sem_cor: `O Formato do SKU da loja não usa a cor ${TRACO} o SKU até a cor seria só a REF e se repetiria entre as cores do produto.`,
      formato_invalido: "O Formato do SKU da loja está inválido. Revise em Config da Loja.",
      catalogo_vazio: "Nenhum produto da loja tem SKU até a cor (faltam REF ou siglas de cor).",
    });
  });

  it("TEXTO_TAMANHO_NO_MEIO e TEXTO_LIMITE_LOTE, palavra por palavra", () => {
    expect(TEXTO_TAMANHO_NO_MEIO).toBe(
      "No formato da loja o tamanho fica no meio do SKU: o nome do arquivo precisa começar pelo SKU até a cor sem o tamanho " +
        `(o mesmo do Exportar dados ${SETA} nível Cor).`,
    );
    expect(TEXTO_LIMITE_LOTE).toBe("Selecione no máximo 500 fotos por vez.");
  });
});

describe("textos da tela do modo (rótulos, resumos, plural)", () => {
  const RETICENCIAS = String.fromCharCode(0x2026); // … (reticências)
  const MULT = String.fromCharCode(0x00d7); // × (sinal de vezes)

  it("os textos do brief, palavra por palavra", () => {
    expect(TEXTO_INTRO).toBe(
      `Selecione as fotos, sem planilha. Cada foto vai para o produto ${MULT} cor cujo SKU até a cor está no COMEÇO do nome do arquivo. ` +
        "Só cores sem foto recebem; nada é gravado antes de Confirmar.",
    );
    expect(TEXTO_ERRO_LEITURA).toBe("Não foi possível conferir o catálogo/as cores.");
    expect(TEXTO_TENTAR_DE_NOVO).toBe("Tentar de novo");
    expect(TEXTO_RECOMECAR).toBe("Recomeçar");
    expect(TEXTO_USAR_OUTRA_FOTO).toBe("Usar outra foto");
    expect(TEXTO_IMPORTAR).toBe("importar");
    expect(TEXTO_NENHUMA_FOTO).toBe("Nenhuma foto vai ser gravada");
    expect(textoConferindoCores(3, 12)).toBe(`Conferindo as cores${RETICENCIAS} 3/12`);
  });

  it("rótulos e avisos de estado", () => {
    expect(TEXTO_ABA_FOTOS_POR_COR).toBe("Fotos por cor");
    expect(TEXTO_SELECIONAR_FOTOS).toBe("Selecionar fotos");
    expect(TEXTO_CONFERIR_DE_NOVO).toBe("Conferir de novo");
    expect(TEXTO_LENDO_CATALOGO).toBe(`Lendo o catálogo da loja${RETICENCIAS}`);
    expect(TEXTO_CONFERINDO_CATALOGO).toBe(`Conferindo o catálogo${RETICENCIAS}`);
    expect(textoExemplo("OPVL1497AZ")).toBe("Ex.: OPVL1497AZ.jpg ou OPVL1497AZ-P.jpg");
  });

  it("plural(n, singular, plural): 1 usa o singular; 0, 2 e os demais, o plural; milhar com ponto (pt-BR)", () => {
    expect(plural(0, "cor", "cores")).toBe("0 cores");
    expect(plural(1, "cor", "cores")).toBe("1 cor");
    expect(plural(2, "cor", "cores")).toBe("2 cores");
    expect(plural(1000, "cor", "cores")).toBe("1.000 cores");
    expect(plural(1234567, "cor", "cores")).toBe("1.234.567 cores");
  });

  it("resumos concordam: 1 vai receber foto / N vão receber foto; 1 fica de fora / M ficam de fora", () => {
    expect(textoVaoReceberFoto(1)).toBe("1 vai receber foto");
    expect(textoVaoReceberFoto(2)).toBe("2 vão receber foto");
    expect(textoVaoReceberFoto(0)).toBe("0 vão receber foto");
    expect(textoFicamDeFora(1)).toBe("1 fica de fora");
    expect(textoFicamDeFora(4)).toBe("4 ficam de fora");
    expect(textoFicamDeFora(0)).toBe("0 ficam de fora");
    expect(textoResumoPrevia(1, 1)).toBe(`1 vai receber ${PONTO} 1 fica de fora`);
    expect(textoResumoPrevia(2, 3)).toBe(`2 vão receber ${PONTO} 3 ficam de fora`);
    expect(textoResumoPrevia(0, 0)).toBe(`0 vão receber ${PONTO} 0 ficam de fora`);
  });

  it("linha do catálogo: cada contagem concorda sozinha (cor × produto)", () => {
    expect(textoLinhaCatalogo({ nCoresComSku: 1, semRef: 1, semSigla: 1 })).toBe(
      `Catálogo: 1 cor com SKU ${PONTO} 1 produto sem REF fora ${PONTO} 1 cor sem sigla fora`,
    );
    expect(textoLinhaCatalogo({ nCoresComSku: 48, semRef: 3, semSigla: 5 })).toBe(
      `Catálogo: 48 cores com SKU ${PONTO} 3 produtos sem REF fora ${PONTO} 5 cores sem sigla fora`,
    );
    expect(textoLinhaCatalogo({ nCoresComSku: 0, semRef: 0, semSigla: 0 })).toBe(
      `Catálogo: 0 cores com SKU ${PONTO} 0 produtos sem REF fora ${PONTO} 0 cores sem sigla fora`,
    );
    expect(textoLinhaCatalogo({ nCoresComSku: 1234, semRef: 0, semSigla: 0 })).toContain(
      "1.234 cores com SKU",
    );
  });

  it("linha de uma cor e complemento do arquivo desmarcado", () => {
    expect(textoRefCorSku(I1)).toBe(`REF OPVL1497 ${PONTO} AZUL - INDIGO ${PONTO} OPVL1497AZ042`);
    expect(textoRefCorSku(I2)).toBe(`REF OPVL1497 ${PONTO} AZUL ${PONTO} OPVL1497AZ`);
    expect(textoDesmarcadaDe(I1)).toBe(
      `${TRACO} VESTIDO SUELEN ${PONTO} AZUL - INDIGO ${PONTO} OPVL1497AZ042`,
    );
  });

  it("nome acessível da caixa e do seletor inclui o NOME do arquivo", () => {
    expect(textoImportarArquivo("IMG_1.jpg")).toBe("importar IMG_1.jpg");
    expect(textoUsarOutraFotoPara("IMG_1.jpg")).toBe("Usar outra foto para IMG_1.jpg");
  });
});
