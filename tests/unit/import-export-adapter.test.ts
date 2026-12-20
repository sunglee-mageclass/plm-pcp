// Importar — Fase B, Task 1: adaptador Export → RawRow[] do descritor de PRODUTO. As fixtures imitam a saída REAL do Exportar
// (`montarMatriz` sobre linhas no formato da RPC `exportar_produtos`: nível "Até cor" = linha-pai + 1 linha por cor, REF só no pai).
import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { agregar } from "@/lib/import/aggregate";
import {
  ROTULO_SKU_DA_COR, COLUNAS_EXPORT_SO_LEITURA, MAPA_EXPORT, CHAVES_SHOOTING_IMPORT, shootingImportDaLinha, montarShootingPorCor, chaveCorShooting, adaptarExportProduto, adaptarExportProdutoDetalhado,
  ehColunaGradeExport, soLeituraDaLinha,
} from "@/lib/import/export-adapter";
import type { AbasMatriz } from "@/lib/import/formato";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import type { LookupMaps } from "@/lib/import/types";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { montarMatriz } from "@/lib/integracao/export";
import { rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";

const ROT = rotulosDoTipo("produto");

type L = Record<string, unknown>;
// campos pedidos na tela (a ordem do arquivo)
const CAMPOS = [
  "nome", "ref_sku", "origem", "preco_venda", "preco_atacado", "preco_anterior", "preco_custo", "cor_base", "cor_apelido",
  "grupo", "categoria", "subcategoria1", "subcategoria2", "categoria_tecido", "colecao", "subcolecao", "linha",
  "ncm", "peso", "comprimento", "titulo", "keywords", "status_kanban", "status_cq", "shooting_status",
];

/** Produto como o `_exportar_produtos_core` o entrega no nível 2: o PAI (sem cor, REF) + 1 linha por cor (campos repetidos, REF/SKU = SKU da cor). */
function produtoNivel2(pai: L, cores: Array<{ cor: string; apelido?: string; sku: string; extra?: L }>): L[] {
  return [
    pai,
    ...cores.map((c) => ({ ...pai, ref_sku: c.sku, cor_base: c.cor, cor_apelido: c.apelido ?? null, ...(c.extra ?? {}) })),
  ];
}

const CAMISA: L = {
  nome: "Camisa Social", ref_sku: "PRVE00000012", origem: "revenda", preco_venda: 199.9, preco_atacado: 120, preco_anterior: 249.9,
  preco_custo: 60, cor_base: null, cor_apelido: null, grupo: "Roupas", categoria: "Camisa", subcategoria1: "Manga Longa", subcategoria2: null,
  categoria_tecido: "Malha", colecao: "Verão 27", subcolecao: "Praia", linha: "Básica", ncm: "6109.10.00", peso: 0.3, comprimento: 30,
  titulo: "Camisa Social | Loja", keywords: "camisa, social", status_kanban: "Aprovado", status_cq: "Confirmado", shooting_status: null,
};
const BOLSA: L = {
  nome: "Bolsa Mini", ref_sku: "PRIM00000044", origem: "importado", preco_venda: 89, cor_base: null, grupo: "Acessórios", categoria: "Bolsa",
  categoria_tecido: "Metal", colecao: "Verão 27", ncm: "4202.22.00", keywords: null, status_kanban: "Planejamento",
};
const VESTIDO: L = { nome: "Vestido Interno", ref_sku: "VEOP00000001", origem: "interno", grupo: "Roupas", categoria: "Vestido" };

const linhasNivel2: L[] = [
  ...produtoNivel2(CAMISA, [
    { cor: "Azul", apelido: "Azul Bebê", sku: "PRVE00000012-AZB", extra: { shooting_status: "Sim" } },
    { cor: "Branco", sku: "PRVE00000012-BR" },
  ]),
  ...produtoNivel2(VESTIDO, [{ cor: "Preto", sku: "VEOP00000001-PR" }, { cor: "Rosa", sku: "VEOP00000001-RS" }]),
  ...produtoNivel2(BOLSA, [{ cor: "Preto", sku: "PRIM00000044-PR" }]),
];
const ateCor = (linhas: L[] = linhasNivel2, campos = CAMPOS) => montarMatriz(linhas, campos, ROT);

/** Nível 1 ("SKU"): 1 linha por produto, sem cor. */
const nivel1 = (campos = CAMPOS) => montarMatriz([CAMISA, VESTIDO, BOLSA], campos, ROT);

describe("adaptarExportProduto — aba 'Até cor'", () => {
  const f: AbasMatriz = { "Até cor": ateCor() };
  const linhas = adaptarExportProduto(f);

  it("1 RawRow por cor (interno descartado): Camisa×2, Bolsa×1", () => {
    expect(linhas.map((l) => `${l.nome}|${l.cor_base}|${l.cor_apelido}`)).toEqual([
      "Camisa Social|Azul|Azul Bebê", "Camisa Social|Branco|", "Bolsa Mini|Preto|",
    ]);
  });
  it("Origem → tipo (revenda/importado); interno descartado e contado", () => {
    expect(linhas.map((l) => l.tipo)).toEqual(["revenda", "revenda", "importado"]);
    const r = adaptarExportProdutoDetalhado(f);
    expect(r.ignoradosInternos).toBe(1);
    expect(r.avisos.join(" ")).toMatch(/1 produto interno ignorado/);
    expect(r.aba).toBe("Até cor");
  });
  it("a REF vem da linha-PAI (não do SKU da cor) e vale p/ todas as cores do produto", () => {
    expect(linhas.map((l) => l.ref)).toEqual(["PRVE00000012", "PRVE00000012", "PRIM00000044"]);
    for (const l of linhas) expect(l).not.toHaveProperty("sku"); // a coluna `sku` do descritor (identificação) não é preenchida com o SKU da cor
  });
  it("o SKU da linha de cor vai para só-leitura ('SKU da cor')", () => {
    expect(soLeituraDaLinha(linhas[0])[ROTULO_SKU_DA_COR]).toBe("PRVE00000012-AZB");
    expect(soLeituraDaLinha(linhas[1])[ROTULO_SKU_DA_COR]).toBe("PRVE00000012-BR");
  });
  it("rótulos → chaves do descritor (taxonomia, coleção, linha, NCM, keywords)", () => {
    const c = linhas[0];
    expect(c).toMatchObject({
      nome: "Camisa Social", grupo: "Roupas", categoria: "Camisa", subcategoria1: "Manga Longa", subcategoria2: "",
      categoria_tecido: "Malha", colecao: "Verão 27", subcolecao: "Praia", linha: "Básica", ncm: "6109.10.00", keywords: "camisa, social",
    });
  });
  it("Categoria do Tecido Principal de grupo ACESSÓRIO vira Material do aviamento", () => {
    const b = linhas[2];
    expect(b.material_aviamento).toBe("Metal");
    expect(b.categoria_tecido).toBe("");
  });
  it("grava: preços, dimensões, título e descrição viram colunas do descritor; custo/fluxo seguem só-leitura (por rótulo); shooting NÃO (Fase C)", () => {
    expect(linhas[0]).toMatchObject({
      preco_varejo: "199.9", preco_atacado: "120", preco_anterior: "249.9", modelo_peso_kg: "0.3", comprimento_cm: "30",
      titulo_pagina: "Camisa Social | Loja",
    });
    const ro = soLeituraDaLinha(linhas[0]);
    expect(ro).toMatchObject({ "Preço de custo": "60", "Etapa (kanban)": "Aprovado", "Status CQ": "Confirmado" });
    expect(ro).not.toHaveProperty("Shooting"); // Fase C: consumido por cor (`_shootingImport`), não só-leitura
    // o que grava não duplica em só-leitura
    for (const r of ["Preço de venda", "Preço de atacado", "Preço anterior", "Peso", "Comprimento", "Título para a página", "Nome", "Grupo"]) expect(ro).not.toHaveProperty(r);
    // o "Peso" do Export (peso do produto) NÃO pode cair no `peso` do descritor (peso da cor na grade)
    expect(linhas[0]).not.toHaveProperty("peso");
    expect(linhas[0]).not.toHaveProperty("preco_venda");
  });
  it("Grade (texto) fica vazia/ausente; __linha = linha da planilha da cor", () => {
    for (const l of linhas) expect(l.grade ?? "").toBe("");
    expect(linhas[0].__linha).toBe(3); // 1 cabeçalho, 2 pai da Camisa, 3 1ª cor
    expect(linhas[2].__linha).toBe(9); // 1 cabeçalho; Camisa 2-4 (pai+2 cores); Vestido 5-7; Bolsa: pai 8, cor 9
  });
  it("sem 'SKU' na planilha também funciona (só 'Até cor')", () => {
    expect(adaptarExportProduto({ "Até cor": ateCor() })).toHaveLength(3);
  });
});

describe("adaptarExportProduto — grade (gplan__/greal__) não vira 'Grade'", () => {
  it("colunas dinâmicas de grade (chave crua e rótulo da prévia) vão para só-leitura, nunca para `grade`", () => {
    const campos = [...CAMPOS.slice(0, 3), "cor_base", "grupo", "categoria", "gplan__40|M", "greal__40|M"];
    const rot = new Map(ROT);
    const m = montarMatriz(
      [{ nome: "X", ref_sku: "R1", origem: "revenda", grupo: "Roupas", categoria: "Camisa" },
       { nome: "X", ref_sku: "R1-AZ", origem: "revenda", cor_base: "Azul", grupo: "Roupas", categoria: "Camisa", "gplan__40|M": 5, "greal__40|M": 4 }],
      campos, rot,
    );
    const [l] = adaptarExportProduto({ "Até cor": m });
    expect(l.grade ?? "").toBe("");
    // montarMatriz (56º Configurar guiado) formata gplan__/greal__ para o rótulo legível ("M (plan)"/"M (real)").
    expect(soLeituraDaLinha(l)).toMatchObject({ "M (plan)": "5", "M (real)": "4" });
    expect(ehColunaGradeExport("gplan__40|M")).toBe(true);
    expect(ehColunaGradeExport("M (real)")).toBe(true);
    expect(ehColunaGradeExport("Peso")).toBe(false);
  });
});

describe("adaptarExportProduto — aba 'SKU' (nível 1: 1 linha por produto)", () => {
  const f: AbasMatriz = { SKU: nivel1() };
  const linhas = adaptarExportProduto(f);
  it("1 RawRow por produto (sem cor), interno descartado, REF = 'REF / SKU'", () => {
    expect(linhas.map((l) => `${l.tipo}|${l.nome}|${l.ref}|${l.cor_base ?? ""}`)).toEqual([
      "revenda|Camisa Social|PRVE00000012|", "importado|Bolsa Mini|PRIM00000044|",
    ]);
    expect(adaptarExportProdutoDetalhado(f).aba).toBe("SKU");
  });
  it("Grade vazia; preço mapeado; custo em só-leitura", () => {
    expect(linhas[0].grade ?? "").toBe("");
    expect(linhas[0].preco_varejo).toBe("199.9");
    expect(soLeituraDaLinha(linhas[0])["Preço de custo"]).toBe("60");
  });
  it("se vier cor×tamanho na aba (cor repetida por tamanho), deduplica por cor base + apelido", () => {
    const campos = ["nome", "ref_sku", "origem", "cor_base", "cor_apelido", "tamanho", "grupo", "categoria"];
    const base = { nome: "Saia", origem: "revenda", grupo: "Roupas", categoria: "Saia" };
    const m = montarMatriz([
      { ...base, ref_sku: "PRVE9" },
      { ...base, ref_sku: "PRVE9-AZ-P", cor_base: "Azul", cor_apelido: "Céu", tamanho: "P" },
      { ...base, ref_sku: "PRVE9-AZ-M", cor_base: "Azul", cor_apelido: "Céu", tamanho: "M" },
      { ...base, ref_sku: "PRVE9-AZ-G", cor_base: "azul", cor_apelido: "céu", tamanho: "G" },
      { ...base, ref_sku: "PRVE9-RS-P", cor_base: "Rosa", tamanho: "P" },
    ], campos, ROT);
    const ls = adaptarExportProduto({ SKU: m });
    expect(ls.map((l) => `${l.cor_base}|${l.cor_apelido}`)).toEqual(["Azul|Céu", "Rosa|"]);
    expect(ls.every((l) => l.ref === "PRVE9" && l.grade === undefined)).toBe(true);
  });
});

describe("adaptarExportProduto — bordas", () => {
  it("planilha que não é Export → []", () => {
    expect(adaptarExportProduto({ Produto: [["Tipo", "Nome"], ["revenda", "X"]] })).toEqual([]);
    expect(adaptarExportProduto({})).toEqual([]);
  });
  it("produto sem REF (REF ainda não revelada) → ref vazia + aviso, não quebra", () => {
    const m = montarMatriz([{ nome: "Sem Ref", ref_sku: null, origem: "revenda", grupo: "Roupas", categoria: "Camisa" }], ["nome", "ref_sku", "origem", "grupo", "categoria"], ROT);
    const r = adaptarExportProdutoDetalhado({ SKU: m });
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0].ref).toBe("");
    expect(r.avisos.join(" ")).toMatch(/1 produto sem REF/);
  });
  it("Export com 'REF / SKU' mas SEM 'Origem' → aviso e `tipo` ausente", () => {
    const m = montarMatriz([{ nome: "X", ref_sku: "R1", grupo: "Roupas", categoria: "Camisa", preco_venda: 10 }], ["nome", "ref_sku", "grupo", "categoria", "preco_venda"], ROT);
    const r = adaptarExportProdutoDetalhado({ "Até cor": m });
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0].tipo).toBeUndefined();
    expect(r.avisos.join(" ")).toMatch(/coluna "Origem"/);
  });
  it("cor que aparece ANTES da linha-pai (arquivo reordenado) gruda no produto de mesmo nome/origem", () => {
    const [pai, c1, c2] = produtoNivel2(CAMISA, [{ cor: "Azul", sku: "S1" }, { cor: "Branco", sku: "S2" }]);
    const m = montarMatriz([c1, pai, c2], CAMPOS, ROT);
    const ls = adaptarExportProduto({ "Até cor": m });
    expect(ls.map((l) => `${l.ref}|${l.cor_base}`)).toEqual(["PRVE00000012|Azul", "PRVE00000012|Branco"]);
  });
  it("cor sem linha-pai em lugar nenhum → produto nasce da cor, REF vazia + aviso", () => {
    const [, c1] = produtoNivel2(CAMISA, [{ cor: "Azul", sku: "S1" }]);
    const r = adaptarExportProdutoDetalhado({ "Até cor": montarMatriz([c1], CAMPOS, ROT) });
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0].ref).toBe("");
    expect(r.avisos.join(" ")).toMatch(/sem a linha do produto/);
  });
  it("2 produtos de MESMO nome (REF diferente), cada um com sua cor, ficam separados", () => {
    const A = { ...CAMISA, ref_sku: "REF-A" };
    const B = { ...CAMISA, ref_sku: "REF-B" };
    const m = montarMatriz([...produtoNivel2(A, [{ cor: "Azul", sku: "A1" }]), ...produtoNivel2(B, [{ cor: "Rosa", sku: "B1" }])], CAMPOS, ROT);
    const ls = adaptarExportProduto({ "Até cor": m });
    expect(ls.map((l) => `${l.ref}|${l.cor_base}`)).toEqual(["REF-A|Azul", "REF-B|Rosa"]);
  });
  it("'Até cor' SEM a coluna Cor base: junta as linhas repetidas do mesmo produto (vale a 1ª = pai) e avisa", () => {
    const campos = ["nome", "ref_sku", "origem", "grupo", "categoria"];
    const m = montarMatriz(produtoNivel2(CAMISA, [{ cor: "Azul", sku: "S1" }, { cor: "Branco", sku: "S2" }]), campos, ROT);
    const r = adaptarExportProdutoDetalhado({ "Até cor": m });
    expect(r.linhas).toHaveLength(1);
    expect(r.linhas[0].ref).toBe("PRVE00000012");
    expect(r.avisos.join(" ")).toMatch(/juntada/);
  });
  it("desfaz o apóstrofo de escape de fórmula do Export e apara espaços", () => {
    const m = montarMatriz([{ nome: "=Camisa", ref_sku: " R1 ", origem: "revenda", grupo: "Roupas", categoria: "Camisa" }], ["nome", "ref_sku", "origem", "grupo", "categoria"], ROT);
    expect(m[1][0]).toBe("'=Camisa"); // o Export escapa
    const [l] = adaptarExportProduto({ SKU: m });
    expect(l.nome).toBe("=Camisa");
    expect(l.ref).toBe("R1");
  });
  it("linha totalmente em branco e linha '(exemplo)' são puladas; cabeçalho desconhecido vira aviso", () => {
    const m = montarMatriz([{ nome: "(exemplo) X", ref_sku: "R0", origem: "revenda" }, { nome: "Real", ref_sku: "R1", origem: "revenda" }], ["nome", "ref_sku", "origem"], ROT);
    const m2 = [[...m[0], "Coluna Esquisita"], ...m.slice(1).map((l) => [...l, "z"]), ["", "", "", ""]];
    const r = adaptarExportProdutoDetalhado({ SKU: m2 });
    expect(r.linhas.map((l) => l.nome)).toEqual(["Real"]);
    expect(r.colunasDesconhecidas).toEqual(["Coluna Esquisita"]);
  });
  it("funciona com o workbook do SheetJS (em memória), como o lerWorkbook entrega", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ateCor()), "Até cor");
    expect(adaptarExportProduto(wb).map((l) => l.cor_base)).toEqual(["Azul", "Branco", "Preto"]);
  });
});

describe("adaptarExportProduto — shooting por COR (Fase C; o arquivo NÃO traz a ordem, a chave é cor base + apelido)", () => {
  const CAMPOS_SH = ["nome", "ref_sku", "origem", "cor_base", "cor_apelido", "grupo", "categoria", "shooting_status", "shooting_data"];
  const PAI: L = { nome: "Camisa Social", ref_sku: "PRVE00000012", origem: "revenda", grupo: "Roupas", categoria: "Camisa" };
  const sh = (cores: Array<{ cor: string; apelido?: string; sku: string; extra?: L }>, campos = CAMPOS_SH) =>
    adaptarExportProduto({ "Até cor": montarMatriz(produtoNivel2(PAI, cores), campos, ROT) });

  it("2 cores: Azul/Azul Bebê Sim + 05/12/2026 → {foto:true,data:ISO}; Branco Não sem data → {foto:false,data:null}, chaveado pela COR", () => {
    const linhas = sh([
      { cor: "Azul", apelido: "Azul Bebê", sku: "S-AZ", extra: { shooting_status: "Sim", shooting_data: "05/12/2026" } },
      { cor: "Branco", sku: "S-BR", extra: { shooting_status: "Não", shooting_data: null } },
    ]);
    expect(linhas).toHaveLength(2);
    const esperado = {
      "azul::azul bebe": { rotulo: "Azul (Azul Bebê)", foto: true, data: "2026-12-05" },
      "branco::": { rotulo: "Branco", foto: false, data: null },
    };
    expect(shootingImportDaLinha(linhas[0])).toEqual(esperado);
    expect(shootingImportDaLinha(linhas[1])).toEqual(esperado); // o MESMO mapa em todas as linhas do produto
    expect(linhas[0]._shootingImport).toBe(linhas[1]._shootingImport);
    expect(chaveCorShooting("Azul", "Azul Bebê")).toBe("azul::azul bebe");
    expect(Object.keys(shootingImportDaLinha(linhas[0]))).toEqual(["azul::azul bebe", "branco::"]);
  });
  it("a chave ignora acento/caixa/espaço nas pontas (a mesma normalização da deduplicação de cor)", () => {
    expect(chaveCorShooting("  AZUL ", " azul bebê")).toBe(chaveCorShooting("Azul", "Azul Bebe"));
    expect(chaveCorShooting("Azul", undefined)).toBe("azul::");
    expect(chaveCorShooting("Azul", "")).toBe(chaveCorShooting("Azul", null));
  });
  it("data ISO (como o Export emite) vale; dd/mm sem zero à esquerda também; lixo → null (R4)", () => {
    const linhas = sh([
      { cor: "Azul", sku: "S-AZ", extra: { shooting_status: "Sim", shooting_data: "2026-12-05" } },
      { cor: "Branco", sku: "S-BR", extra: { shooting_status: "Sim", shooting_data: "5/1/2027" } },
      { cor: "Preto", sku: "S-PR", extra: { shooting_status: "sim", shooting_data: "amanhã" } },
    ]);
    const m = shootingImportDaLinha(linhas[0]);
    expect(m["azul::"]).toMatchObject({ foto: true, data: "2026-12-05" });
    expect(m["branco::"]).toMatchObject({ foto: true, data: "2027-01-05" });
    expect(m["preto::"]).toMatchObject({ foto: true, data: null });
  });
  it("R3: só a coluna 'Data de shooting' (sem 'Shooting') → a cor traz SÓ `data` (a chave `foto` NÃO existe: não mexe na foto do banco)", () => {
    const linhas = sh([{ cor: "Azul", sku: "S-AZ", extra: { shooting_data: "2026-12-05" } }], ["nome", "ref_sku", "origem", "cor_base", "shooting_data"]);
    const item = shootingImportDaLinha(linhas[0])["azul::"];
    expect(item).toEqual({ rotulo: "Azul", data: "2026-12-05" });
    expect(item).not.toHaveProperty("foto");
  });
  it("R3: só a coluna 'Shooting' (sem 'Data de shooting') → a cor traz SÓ `foto` (a chave `data` NÃO existe: não limpa a data do banco)", () => {
    const linhas = sh([{ cor: "Azul", sku: "S-AZ", extra: { shooting_status: "Sim" } }], ["nome", "ref_sku", "origem", "cor_base", "shooting_status"]);
    const item = shootingImportDaLinha(linhas[0])["azul::"];
    expect(item).toEqual({ rotulo: "Azul", foto: true });
    expect(item).not.toHaveProperty("data");
  });
  it("planilha SEM as colunas de shooting → sem `_shootingImport`", () => {
    const linhas = sh([{ cor: "Azul", sku: "S-AZ" }], ["nome", "ref_sku", "origem", "cor_base"]);
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).not.toHaveProperty("_shootingImport");
    expect(shootingImportDaLinha(linhas[0])).toEqual({});
  });
  it("produto SEM cor (nível SKU) → sem `_shootingImport` (não há cor a casar)", () => {
    const linhas = adaptarExportProduto({ SKU: montarMatriz([{ ...PAI, shooting_status: "Sim" }], ["nome", "ref_sku", "origem", "grupo", "categoria", "shooting_status"], ROT) });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).not.toHaveProperty("_shootingImport");
  });
  it("'Shooting'/'Data de shooting' não vão para `campos`, nem só-leitura, nem 'colunas desconhecidas'", () => {
    const m = montarMatriz(produtoNivel2(PAI, [{ cor: "Azul", sku: "S-AZ", extra: { shooting_status: "Sim", shooting_data: "2026-12-05" } }]), CAMPOS_SH, ROT);
    const r = adaptarExportProdutoDetalhado({ "Até cor": m });
    expect(r.colunasDesconhecidas).toEqual([]);
    const l = r.linhas[0];
    expect(soLeituraDaLinha(l)).not.toHaveProperty("Shooting");
    expect(soLeituraDaLinha(l)).not.toHaveProperty("Data de shooting");
    for (const k of ["shooting_status", "shooting_data"]) expect(l).not.toHaveProperty(k);
  });
  it("cor × tamanho (mesma cor repetida): 1 linha por cor, 1 entrada no mapa; produtos diferentes têm mapas independentes", () => {
    const outro: L = { nome: "Bolsa Mini", ref_sku: "PRIM00000044", origem: "importado", grupo: "Acessórios", categoria: "Bolsa" };
    const linhasX = [
      ...produtoNivel2(PAI, [
        { cor: "Azul", sku: "S-AZ-P", extra: { shooting_status: "Sim", shooting_data: "2026-12-05" } },
        { cor: "Azul", sku: "S-AZ-M", extra: { shooting_status: "Sim", shooting_data: "2026-12-05" } },
      ]),
      ...produtoNivel2(outro, [{ cor: "Preto", sku: "B-PR", extra: { shooting_status: "Não" } }]),
    ];
    const linhas = adaptarExportProduto({ "Até cor": montarMatriz(linhasX, CAMPOS_SH, ROT) });
    expect(linhas.map((l) => l.nome)).toEqual(["Camisa Social", "Bolsa Mini"]);
    expect(shootingImportDaLinha(linhas[0])).toEqual({ "azul::": { rotulo: "Azul", foto: true, data: "2026-12-05" } });
    expect(shootingImportDaLinha(linhas[1])).toEqual({ "preto::": { rotulo: "Preto", foto: false, data: null } });
  });
  it("montarShootingPorCor: Sim/S/true → true; Não/vazio → false; cor repetida vale a 1ª; sem cor base fica fora; flags de presença (R3)", () => {
    const tudo = { foto: true, data: true };
    expect(montarShootingPorCor([
      { corBase: "A", shooting: "Sim" }, { corBase: "B", shooting: "S" }, { corBase: "C", shooting: "Não" }, { corBase: "D" },
      { corBase: "a", shooting: "Não" }, { corBase: "", shooting: "Sim" }, { shooting: "Sim" },
    ], tudo)).toEqual({
      "a::": { rotulo: "A", foto: true, data: null }, "b::": { rotulo: "B", foto: true, data: null },
      "c::": { rotulo: "C", foto: false, data: null }, "d::": { rotulo: "D", foto: false, data: null },
    });
    expect(montarShootingPorCor([], tudo)).toEqual({});
    // sem a coluna "Shooting": a foto NÃO entra, mesmo com texto na célula
    expect(montarShootingPorCor([{ corBase: "A", shooting: "Sim", data: "2026-12-05" }], { foto: false, data: true })).toEqual({ "a::": { rotulo: "A", data: "2026-12-05" } });
    expect(montarShootingPorCor([{ corBase: "A", shooting: "Sim", data: "2026-12-05" }], { foto: true, data: false })).toEqual({ "a::": { rotulo: "A", foto: true } });
  });
});

describe("MAPA_EXPORT — anti-drift", () => {
  it("cobre TODO rótulo de CAMPOS_EXPORT (coluna nova no Export exige decisão aqui) + aliases legados documentados", () => {
    const ALIASES_LEGADOS = ["Data de lançamento"];
    const rotulos = [...CAMPOS_EXPORT.map((c) => c.rotulo), ...ALIASES_LEGADOS].sort();
    expect(Object.keys(MAPA_EXPORT).sort()).toEqual(rotulos);
  });
  it("toda chave não-nula existe em produtoDescriptor.colunas", () => {
    const keys = new Set(produtoDescriptor.colunas.map((c) => c.key));
    for (const [rotulo, k] of Object.entries(MAPA_EXPORT)) if (k !== null && !CHAVES_SHOOTING_IMPORT.includes(k)) expect(keys.has(k), `${rotulo} → ${k}`).toBe(true);
  });
  it("mapeamentos principais", () => {
    expect(MAPA_EXPORT).toMatchObject({
      "Nome": "nome", "REF / SKU": "ref", "Origem": "tipo", "Grupo": "grupo", "Categoria": "categoria", "Subcategoria 1": "subcategoria1",
      "Subcategoria 2": "subcategoria2", "Coleção": "colecao", "Subcoleção": "subcolecao", "Linha": "linha", "NCM": "ncm", "Keywords": "keywords",
      "Categoria do Tecido Principal": "categoria_tecido", "Cor base": "cor_base", "Cor apelido": "cor_apelido",
      "Peso": "modelo_peso_kg", "Preço de venda": "preco_varejo", "Preço de atacado": "preco_atacado", "Preço anterior": "preco_anterior",
      "Comprimento": "comprimento_cm", "Largura": "largura_cm", "Altura": "altura_cm", "Título para a página": "titulo_pagina", "Descrição": "descricao_produto",
      "Preço de custo": null, "Etapa (kanban)": null, "Serviços": null, "Custo previsto (peça)": null,
    });
  });
  it("COLUNAS_EXPORT_SO_LEITURA = exatamente os rótulos mapeados a null", () => {
    expect([...COLUNAS_EXPORT_SO_LEITURA].sort()).toEqual(Object.entries(MAPA_EXPORT).filter(([, v]) => v === null).map(([k]) => k).sort());
    expect(COLUNAS_EXPORT_SO_LEITURA).not.toContain("Shooting");
    expect(COLUNAS_EXPORT_SO_LEITURA).not.toContain("Data de shooting");
    expect(COLUNAS_EXPORT_SO_LEITURA).not.toContain("Nome");
  });
});

describe("integra com o pipeline do descritor de PRODUTO (agregar + resolve)", () => {
  const maps: LookupMaps = {
    cores: new Map([["azul", "cor-azul"], ["branco", "cor-branco"], ["preto", "cor-preto"]]),
    apelidos: new Map([["cor-azul::azul bebe", "ap-azb"]]),
    categorias: new Map([["camisa", "cat-camisa"], ["bolsa", "cat-bolsa"]]),
    grupos: new Map([["roupas", "grp-roupas"], ["acessorios", "grp-acess"]]),
    sub1: new Map([["manga longa", "s1-ml"]]), sub2: new Map(), colecoes: new Map([["verao 27", "col-v27"]]), linhas: new Map([["basica", "lin-b"]]),
    categorias_tecido: new Map([["malha", "ct-malha"]]), materiais_aviamento: new Map([["metal", "mat-metal"]]),
    fornecedores: new Map(), representantes: new Map(), tamanhos: new Map(), keywords_padrao: new Map(),
  };
  const linhas = adaptarExportProduto({ "Até cor": ateCor() });
  const ag = agregar(produtoDescriptor, linhas, maps);

  it("2 entidades (revenda 'Camisa Social' com 2 cores; importado 'Bolsa Mini' com 1), sem aviso de cabeçalho divergente", () => {
    expect(ag.totalEntidades).toBe(2);
    const [camisa, bolsa] = ag.entidades;
    expect(camisa.chave).toBe("revenda::camisa social");
    expect(camisa.variantes).toHaveLength(2);
    expect(camisa.variantes[0]).toMatchObject({ cor_id: "cor-azul", cor_apelido_id: "ap-azb" });
    expect(camisa.problemas.filter((p) => /cabeçalho diferentes/.test(p.mensagem))).toHaveLength(0);
    expect(camisa.problemas.filter((p) => p.nivel === "erro")).toEqual([]);
    expect(camisa.cabecalho).toMatchObject({
      tipo: "revenda", grupo_id: "grp-roupas", categoria_id: "cat-camisa", subcategoria1_id: "s1-ml", colecao_id: "col-v27", linha_id: "lin-b",
      ncm: "61091000", keywords: "camisa, social", categoria_tecido_id: "ct-malha", subcolecao: "Praia",
    });
    expect(bolsa.chave).toBe("importado::bolsa mini");
    expect(bolsa.cabecalho).toMatchObject({ material_aviamento_id: "mat-metal", categoria_tecido_id: null });
    expect(bolsa.problemas.filter((p) => p.nivel === "erro")).toEqual([]);
  });
  it("a linha original (com a REF e o só-leitura) fica em entidade.linhas p/ a comparação (Task 3)", () => {
    const camisa = ag.entidades[0];
    expect(camisa.linhas).toHaveLength(2);
    expect(camisa.linhas![0].ref).toBe("PRVE00000012");
    expect(soLeituraDaLinha(camisa.linhas![0])["Etapa (kanban)"]).toBe("Aprovado");
  });
});
