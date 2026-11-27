import { describe, it, expect } from "vitest";
import {
  montarIndice,
  identificar,
  classificarVariantes,
  duplicadosNaPlanilha,
  similaridadeNome,
  LIMIAR_PARECIDO,
  MAX_PARECIDOS,
  type ItemCadastro,
} from "@/lib/import/identificar";

const FA = "forn-a";
const FB = "forn-b";

const cadProduto: ItemCadastro[] = [
  {
    id: "A",
    rotulo: "Vestido Suelen",
    ref: "VG10000001",
    refFornecedor: "RF-77",
    skus: ["VG10000001-PRETO-P", "VG10000001-PRETO-M"],
    nome: "Vestido Suelen",
    variantes: [{ codigoVariante: "V01", corId: "preto", corApelidoId: null }],
  },
  { id: "B", rotulo: "Saia Mary", nome: "Saia Mary", ref: "SM10000002", skus: ["SM10000002-AZUL-P"] },
  { id: "C", rotulo: "Calça Lia", nome: "Calça Lia", ref: "CL10000003", refsAlternativas: ["auto-3"] },
];

describe("identificar — estados", () => {
  const ix = montarIndice(cadProduto);

  it("novo: nenhum identificador casa", () => {
    const r = identificar({ nome: "Blusa Nova", ref: "ZZ1", skus: ["X-1"] }, ix, { fuzzy: true });
    expect(r).toMatchObject({ estado: "novo", candidatos: [], parecidos: [] });
  });

  it("existe por nome (maiúsc/acento/espaços não importam)", () => {
    const r = identificar({ nome: "  CALCA   lia " }, ix, { fuzzy: false });
    expect(r.estado).toBe("existe");
    expect(r.candidatos).toEqual([{ id: "C", porQuais: ["nome"] }]);
  });

  it("existe por REF (aparada, sem distinção de caixa)", () => {
    const r = identificar({ ref: " sm10000002 " }, ix, { fuzzy: false });
    expect(r.candidatos).toEqual([{ id: "B", porQuais: ["ref"] }]);
  });

  it("REF alternativa (ref_auto) também casa como ref", () => {
    const r = identificar({ ref: "AUTO-3" }, ix, { fuzzy: false });
    expect(r.candidatos).toEqual([{ id: "C", porQuais: ["ref"] }]);
  });

  it("existe por Ref. fornecedor", () => {
    const r = identificar({ refFornecedor: "rf-77" }, ix, { fuzzy: false });
    expect(r.candidatos).toEqual([{ id: "A", porQuais: ["ref_fornecedor"] }]);
  });

  it("existe por SKU (item do cadastro com vários SKUs)", () => {
    const r = identificar({ skus: ["vg10000001-preto-m"] }, ix, { fuzzy: false });
    expect(r.candidatos).toEqual([{ id: "A", porQuais: ["sku"] }]);
  });

  it("existe por código da variante", () => {
    const r = identificar({ variantes: [{ codigoVariante: " v01 " }] }, ix, { fuzzy: false });
    expect(r.candidatos).toEqual([{ id: "A", porQuais: ["codigo_variante"] }]);
  });

  it("MESMO cadastro por SKU e por nome = existe com porQuais [nome, sku]", () => {
    const r = identificar({ nome: "Vestido Suelen", skus: ["VG10000001-PRETO-P"] }, ix, { fuzzy: true });
    expect(r.estado).toBe("existe");
    expect(r.candidatos).toEqual([{ id: "A", porQuais: ["nome", "sku"] }]);
  });

  it("porQuais segue a ordem canônica independente da ordem dos campos", () => {
    const r = identificar(
      { variantes: [{ codigoVariante: "V01" }], skus: ["VG10000001-PRETO-P"], refFornecedor: "RF-77", ref: "VG10000001", nome: "Vestido Suelen" },
      ix,
      { fuzzy: false },
    );
    expect(r.candidatos[0].porQuais).toEqual(["nome", "ref", "ref_fornecedor", "sku", "codigo_variante"]);
  });

  it("SKU→A e nome→B = conflito com 2 candidatos", () => {
    const r = identificar({ nome: "Saia Mary", skus: ["VG10000001-PRETO-P"] }, ix, { fuzzy: true });
    expect(r.estado).toBe("conflito");
    expect(r.candidatos.map((c) => c.id).sort()).toEqual(["A", "B"]);
    expect(r.candidatos.find((c) => c.id === "B")!.porQuais).toEqual(["nome"]);
    expect(r.candidatos.find((c) => c.id === "A")!.porQuais).toEqual(["sku"]);
    expect(r.parecidos).toEqual([]);
  });

  it("dois cadastros com o mesmo nome (sem UNIQUE) = conflito", () => {
    const ix2 = montarIndice([
      { id: "1", rotulo: "X", nome: "Linho" },
      { id: "2", rotulo: "X", nome: "linho" },
    ]);
    expect(identificar({ nome: "LINHO" }, ix2, { fuzzy: false }).estado).toBe("conflito");
  });

  it("identificador vazio ou só espaços nunca casa", () => {
    const ix2 = montarIndice([{ id: "1", rotulo: "Sem nada", nome: "", ref: "", skus: ["", "  "], codigo: " " }]);
    const r = identificar(
      { nome: "", ref: "   ", codigo: "", refFornecedor: " ", skus: ["", "   "], variantes: [{ codigoVariante: "  " }] },
      ix2,
      { fuzzy: true },
    );
    expect(r.estado).toBe("novo");
  });

  it("identificador vazio na planilha não casa com cadastro que tem valor", () => {
    expect(identificar({ ref: "", skus: [" "] }, montarIndice(cadProduto), { fuzzy: true }).estado).toBe("novo");
  });
});

describe("identificar — fornecedor (tecido/aviamento)", () => {
  const cad: ItemCadastro[] = [
    { id: "T1", rotulo: "Malha Canelada (Forn A)", nome: "Malha Canelada", fornecedorId: FA },
    { id: "T2", rotulo: "Malha Sem Forn", nome: "Malha Lisa", fornecedorId: null },
    { id: "AV1", rotulo: "Zíper", nome: "Zíper 20cm", fornecedorId: FA, codigo: "ZIP-0001" },
  ];
  const ix = montarIndice(cad);

  it("nome igual + MESMO fornecedor = existe", () => {
    const r = identificar({ nome: "malha canelada", fornecedorId: FA }, ix, { fuzzy: true });
    expect(r.estado).toBe("existe");
    expect(r.candidatos).toEqual([{ id: "T1", porQuais: ["nome"] }]);
  });

  it("nome igual + OUTRO fornecedor = parecido (com fuzzy)", () => {
    const r = identificar({ nome: "Malha Canelada", fornecedorId: FB }, ix, { fuzzy: true });
    expect(r.estado).toBe("parecido");
    expect(r.parecidos).toEqual(["T1"]);
    expect(r.candidatos).toEqual([]);
  });

  it("nome igual + outro fornecedor sem fuzzy = novo", () => {
    expect(identificar({ nome: "Malha Canelada", fornecedorId: FB }, ix, { fuzzy: false }).estado).toBe("novo");
  });

  it("null (sem fornecedor) é um valor: só casa com cadastro sem fornecedor", () => {
    expect(identificar({ nome: "Malha Lisa", fornecedorId: null }, ix, { fuzzy: false }).estado).toBe("existe");
    expect(identificar({ nome: "Malha Lisa", fornecedorId: FA }, ix, { fuzzy: true }).estado).toBe("parecido");
    expect(identificar({ nome: "Malha Canelada", fornecedorId: null }, ix, { fuzzy: true }).estado).toBe("parecido");
  });

  it("fornecedorId undefined = a entidade não tem fornecedor: nome casa sozinho", () => {
    expect(identificar({ nome: "Malha Canelada" }, ix, { fuzzy: false }).estado).toBe("existe");
  });

  it("código do aviamento casa mesmo com fornecedor diferente", () => {
    const r = identificar({ nome: "Outro nome", fornecedorId: FB, codigo: "zip-0001" }, ix, { fuzzy: false });
    expect(r.estado).toBe("existe");
    expect(r.candidatos).toEqual([{ id: "AV1", porQuais: ["codigo"] }]);
  });

  it("código casa um item e nome+fornecedor casa outro = conflito", () => {
    const r = identificar({ nome: "Malha Canelada", fornecedorId: FA, codigo: "ZIP-0001" }, ix, { fuzzy: false });
    expect(r.estado).toBe("conflito");
    expect(r.candidatos.map((c) => c.id).sort()).toEqual(["AV1", "T1"]);
  });
});

describe("identificar — parecido (fuzzy)", () => {
  const ix = montarIndice([
    { id: "P1", rotulo: "Vestido Suelen", nome: "Vestido Suelen" },
    { id: "P2", rotulo: "Saia Mary", nome: "Saia Mary" },
    { id: "P3", rotulo: "Malha 1", nome: "Malha 1" },
  ]);

  it("limiar documentado = 0,85 e no máx. 3 parecidos", () => {
    expect(LIMIAR_PARECIDO).toBe(0.85);
    expect(MAX_PARECIDOS).toBe(3);
  });

  it('"Vestido Suelen" × "Vestido Suelem" = parecido', () => {
    const r = identificar({ nome: "Vestido Suelem" }, ix, { fuzzy: true });
    expect(r.estado).toBe("parecido");
    expect(r.parecidos).toEqual(["P1"]);
  });

  it('"Vestido Suelen" × "Saia Mary" = não parecido', () => {
    expect(similaridadeNome("vestido suelen", "saia mary")).toBeLessThan(LIMIAR_PARECIDO);
    expect(identificar({ nome: "Vestido Suelen Longo Azul" }, ix, { fuzzy: true }).estado).toBe("novo");
  });

  it("fuzzy desligado nunca dá parecido", () => {
    expect(identificar({ nome: "Vestido Suelem" }, ix, { fuzzy: false }).estado).toBe("novo");
  });

  it("não usa o bônus de prefixo do fuzzy.ts ('Vestido' × 'Vestido Suelen')", () => {
    expect(identificar({ nome: "Vestido" }, ix, { fuzzy: true }).estado).toBe("novo");
  });

  it("números diferentes nunca são parecidos ('Malha 1' × 'Malha 2')", () => {
    expect(similaridadeNome("malha 1", "malha 2")).toBe(0);
    expect(identificar({ nome: "Malha 2" }, ix, { fuzzy: true }).estado).toBe("novo");
  });

  it("limiar: 1 letra em 14 passa (0,93); 3 em 14 não (0,79)", () => {
    expect(similaridadeNome("vestido suelen", "vestido suelem")).toBeGreaterThanOrEqual(LIMIAR_PARECIDO);
    expect(similaridadeNome("vestido suelen", "vestido suxxxx")).toBeLessThan(LIMIAR_PARECIDO);
  });

  it("nome idêntico não é parecido: é existe (parecido só sem exato)", () => {
    expect(identificar({ nome: "Saia Mary" }, ix, { fuzzy: true }).estado).toBe("existe");
  });

  it("exato por outro identificador suprime parecido", () => {
    const ix2 = montarIndice([
      { id: "A", rotulo: "A", nome: "Vestido Suelen", ref: "R1" },
      { id: "B", rotulo: "B", nome: "Outro", ref: "R2" },
    ]);
    const r = identificar({ nome: "Vestido Suelem", ref: "R2" }, ix2, { fuzzy: true });
    expect(r.estado).toBe("existe");
    expect(r.parecidos).toEqual([]);
  });

  it("devolve até 3 parecidos, o mais próximo primeiro", () => {
    const ix3 = montarIndice([
      { id: "1", rotulo: "1", nome: "Vestido Suelex" },
      { id: "2", rotulo: "2", nome: "Vestido Suelem" },
      { id: "3", rotulo: "3", nome: "Vestida Suelem" },
      { id: "4", rotulo: "4", nome: "Vestido Sueler" },
      { id: "5", rotulo: "5", nome: "Vestido Suele" },
    ]);
    const r = identificar({ nome: "Vestido Suelen" }, ix3, { fuzzy: true });
    expect(r.estado).toBe("parecido");
    expect(r.parecidos).toHaveLength(3);
    // "Vestido Suele" (1 remoção, 0,93) empata em 1 edição com 1/2/4; o desempate é a ordem do cadastro.
    expect(r.parecidos[0]).toBe("1");
  });
});

describe("variantes", () => {
  const alvo = [
    { codigoVariante: "V01", corId: "preto", corApelidoId: null },
    { codigoVariante: "V02", corId: "azul", corApelidoId: "marinho" },
  ];

  it("existe por cor+apelido", () => {
    expect(classificarVariantes([{ corId: "preto" }, { corId: "azul", corApelidoId: "marinho" }], alvo)).toEqual(["existe", "existe"]);
  });

  it("mesma cor base com apelido diferente = nova", () => {
    expect(classificarVariantes([{ corId: "azul", corApelidoId: "royal" }], alvo)).toEqual(["nova"]);
  });

  it("existe por código da variante (planilha sem cor informada)", () => {
    expect(classificarVariantes([{ codigoVariante: "v02" }], alvo)).toEqual(["existe"]);
  });

  it("conflito: código de uma variante do alvo com OUTRA cor", () => {
    expect(classificarVariantes([{ codigoVariante: "V01", corId: "vermelho" }], alvo)).toEqual(["conflito"]);
  });

  it("conflito: casa a cor de uma e o código de outra", () => {
    expect(classificarVariantes([{ codigoVariante: "V02", corId: "preto" }], alvo)).toEqual(["conflito"]);
  });

  it("existe: cor e código da MESMA variante", () => {
    expect(classificarVariantes([{ codigoVariante: "V01", corId: "preto" }], alvo)).toEqual(["existe"]);
  });

  it("nova: nada casa; código vazio e cor ausente nunca casam", () => {
    expect(classificarVariantes([{ codigoVariante: "V99", corId: "verde" }, { codigoVariante: " " }, {}], alvo)).toEqual([
      "nova",
      "nova",
      "nova",
    ]);
  });

  it("alvo sem variantes = tudo nova; sem variantes na planilha = []", () => {
    expect(classificarVariantes([{ corId: "preto" }], [])).toEqual(["nova"]);
    expect(classificarVariantes(undefined, alvo)).toEqual([]);
  });

  it("identificar: estado existe classifica contra o item casado", () => {
    const ix = montarIndice([{ id: "A", rotulo: "A", nome: "Linho", variantes: alvo }]);
    const r = identificar(
      { nome: "Linho", variantes: [{ corId: "preto" }, { corId: "verde" }, { codigoVariante: "V01", corId: "vermelho" }] },
      ix,
      { fuzzy: true },
    );
    expect(r.estado).toBe("existe");
    expect(r.variantes).toEqual(["existe", "nova", "conflito"]);
  });

  it("identificar: fora do estado existe, variantes = tudo 'nova' (uma por variante)", () => {
    const ix = montarIndice([{ id: "A", rotulo: "A", nome: "Linho", variantes: alvo }]);
    const r = identificar({ nome: "Outro", variantes: [{ corId: "preto" }, { corId: "azul" }] }, ix, { fuzzy: true });
    expect(r.estado).toBe("novo");
    expect(r.variantes).toEqual(["nova", "nova"]);
  });
});

describe("código da variante no nível do item (R5)", () => {
  it("único no cadastro casa o item", () => {
    const ix = montarIndice([
      { id: "A", rotulo: "A", nome: "A", variantes: [{ codigoVariante: "U1" }, { codigoVariante: "U1" }] },
      { id: "B", rotulo: "B", nome: "B", variantes: [{ codigoVariante: "U2" }] },
    ]);
    const r = identificar({ variantes: [{ codigoVariante: "u1" }] }, ix, { fuzzy: false });
    expect(r.estado).toBe("existe");
    expect(r.candidatos).toEqual([{ id: "A", porQuais: ["codigo_variante"] }]);
  });

  it("repetido em 2 itens do cadastro NÃO casa nem gera conflito", () => {
    const ix = montarIndice([
      { id: "A", rotulo: "A", nome: "A", variantes: [{ codigoVariante: "01" }] },
      { id: "B", rotulo: "B", nome: "B", variantes: [{ codigoVariante: "01" }] },
    ]);
    expect(identificar({ variantes: [{ codigoVariante: "01" }] }, ix, { fuzzy: false }).estado).toBe("novo");
  });

  it("repetido no cadastro mas o nome identifica: existe só pelo nome", () => {
    const ix = montarIndice([
      { id: "A", rotulo: "A", nome: "A", variantes: [{ codigoVariante: "01" }] },
      { id: "B", rotulo: "B", nome: "B", variantes: [{ codigoVariante: "01" }] },
    ]);
    const r = identificar({ nome: "A", variantes: [{ codigoVariante: "01" }] }, ix, { fuzzy: false });
    expect(r.candidatos).toEqual([{ id: "A", porQuais: ["nome"] }]);
  });
});

describe("duplicadosNaPlanilha", () => {
  it("SKU repetido em 2 itens", () => {
    const s = duplicadosNaPlanilha([{ skus: ["A-1"] }, { skus: ["B-1"] }, { skus: ["a-1 "] }]);
    expect([...s].sort()).toEqual([0, 2]);
  });

  it("REF repetida", () => {
    expect([...duplicadosNaPlanilha([{ ref: "R1" }, { ref: "r1" }, { ref: "R2" }])].sort()).toEqual([0, 1]);
  });

  it("código repetido", () => {
    expect([...duplicadosNaPlanilha([{ codigo: "ZIP-1" }, { nome: "x" }, { codigo: "zip-1" }])].sort()).toEqual([0, 2]);
  });

  it("código de variante repetido entre itens da planilha NÃO é duplicado (R5)", () => {
    const s = duplicadosNaPlanilha([
      { variantes: [{ codigoVariante: "V1" }] },
      { variantes: [{ codigoVariante: "V2" }, { codigoVariante: "v1" }] },
    ]);
    expect(s.size).toBe(0);
  });

  it("mesmo identificador repetido DENTRO do mesmo item não conta", () => {
    expect(duplicadosNaPlanilha([{ skus: ["A", "a"] }]).size).toBe(0);
  });

  it("vazios não duplicam; tipos diferentes não colidem (SKU 'x' × REF 'x')", () => {
    expect(duplicadosNaPlanilha([{ ref: "", skus: [" "] }, { ref: " ", skus: [""] }]).size).toBe(0);
    expect(duplicadosNaPlanilha([{ skus: ["x"] }, { ref: "x" }]).size).toBe(0);
  });

  it("nome igual e Ref. fornecedor igual NÃO são duplicata (nome vira uma só entidade; ref forn. pode repetir)", () => {
    expect(duplicadosNaPlanilha([{ nome: "A", refFornecedor: "F1" }, { nome: "A", refFornecedor: "F1" }]).size).toBe(0);
  });

  it("sem duplicatas = vazio", () => {
    expect(duplicadosNaPlanilha([{ ref: "A" }, { ref: "B" }]).size).toBe(0);
    expect(duplicadosNaPlanilha([]).size).toBe(0);
  });
});
