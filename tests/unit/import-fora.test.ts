// Planilha dos itens que ficaram de fora (Importar duplicatas, Task 6): quem entra, com qual motivo, valores editados na
// análise, cabeçalho = o do modelo + "Motivo", e a IDA E VOLTA pelo `parseAba` (a planilha gerada reimporta as mesmas entidades).
import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { normalizeCat } from "@/lib/fornecedor-categoria";
import { agregar } from "@/lib/import/aggregate";
import { importar } from "@/lib/import/engine";
import { montarPlanilhaFora, nomeArquivoFora, MOTIVO_MODULO_DESLIGADO, type AbaFora } from "@/lib/import/fora";
import { parseAba } from "@/lib/import/parse";
import { gerarTemplateWorkbook, gerarWorkbookDeAbas, headerCell } from "@/lib/import/template";
import { DESCRIPTORS } from "@/lib/import/registry";
import { tecidoDescriptor } from "@/lib/import/entities/tecido.descriptor";
import { aviamentoDescriptor } from "@/lib/import/entities/aviamento.descriptor";
import { insumoDescriptor } from "@/lib/import/entities/insumo.descriptor";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { modeloDescriptor } from "@/lib/import/entities/modelo.descriptor";
import type { OpcoesLookup } from "@/lib/import/lookup";
import type { EntidadeAgregada, EntityImportDescriptor, ImportReportItem, LookupMaps, RawRow } from "@/lib/import/types";
import { fakeSbTabelas, type ChamadaRpc } from "./import-fake-sb";

// --- fixtures: opcoes (dropdowns) e maps (nome→id) a partir de uma especificação compacta -------------------------------
type Spec = Record<string, [id: string, nome: string, corBaseId?: string][]>;

function montar(desc: EntityImportDescriptor, spec: Spec): { opcoes: OpcoesLookup; maps: LookupMaps } {
  const opcoes: OpcoesLookup = {};
  const maps: LookupMaps = {};
  for (const l of desc.lookups) {
    const itens = spec[l.id] ?? [];
    opcoes[l.id] = itens.map(([id, nome, corBaseId]) => ({ id, nome, corBaseId }));
    if (l.tenantConfigCol) {
      maps[l.id] = new Map(itens.length ? [["valor", itens[0][1]]] : []);
    } else if (l.gradeTamanhos) {
      const m = new Map<string, string>();
      for (const [chave] of itens) {
        m.set(normalizeCat(chave), chave);
        const [num, sigla] = chave.split("|");
        if (num) m.set(normalizeCat(num), chave);
        if (sigla) m.set(normalizeCat(sigla), chave);
      }
      maps[l.id] = m;
    } else if (l.apelidoDeCorBase) {
      maps[l.id] = new Map(itens.map(([id, nome, base]) => [`${base}::${normalizeCat(nome)}`, id]));
    } else if (l.semUnique) {
      const m = new Map<string, string[]>();
      for (const [id, nome] of itens) m.set(normalizeCat(nome), [...(m.get(normalizeCat(nome)) ?? []), id]);
      maps[l.id] = m;
    } else {
      maps[l.id] = new Map(itens.map(([id, nome]) => [normalizeCat(nome), id]));
    }
  }
  return { opcoes, maps };
}

const SPEC_COMUM: Spec = {
  cores: [["cor-azul", "Azul"], ["cor-verm", "Vermelho"], ["cor-verde", "Verde"]],
  apelidos: [["ap-petroleo", "Petróleo", "cor-azul"], ["ap-marinho", "Marinho", "cor-azul"]],
  categorias: [["cat-malha", "Malha"], ["cat-chiffon", "Chiffon"]],
  fornecedores: [["emp-suzy", "Tecidos Suzy"], ["emp-royal", "Royal Malhas"]],
  representantes: [["rep-ana", "Ana"]],
};

const row = (n: number, o: Record<string, string>) => ({ __linha: n, ...o }) as RawRow;
const item = (e: EntidadeAgregada, o: Partial<ImportReportItem> & Pick<ImportReportItem, "status">, tipo = "tecido"): ImportReportItem =>
  ({ chave: e.chave, tipo, nome: String(e.cabecalho.nome ?? e.chave), ...o }) as ImportReportItem;

function tecidoEnts(): { ents: EntidadeAgregada[]; opcoes: OpcoesLookup; maps: LookupMaps } {
  const { opcoes, maps } = montar(tecidoDescriptor, SPEC_COMUM);
  const linhas = [
    row(2, { nome: "Malha Fiore", unidade: "metro", ncm: "6006.32.00", fornecedor: "Tecidos Suzy", categorias: "Malha, Chiffon", composicao: "95% algodão", preco: "28,00", cor_base: "Azul", cor_apelido: "Petróleo", preco_variante: "30,5" }),
    row(3, { nome: "Malha Fiore", cor_base: "Vermelho", preco_variante: "29" }),
    row(4, { nome: "Malha Fiore", cor_base: "Verde" }),
    row(5, { nome: "Crepe Seda", fornecedor: "Fornecedor Inexistente", cor_base: "Azul" }),
    row(6, { nome: "Linho Rústico", cor_base: "Verde" }),
  ];
  const ag = agregar(tecidoDescriptor, linhas, maps);
  return { ents: ag.entidades as EntidadeAgregada[], opcoes, maps };
}

function base(ents: EntidadeAgregada[], opcoes: OpcoesLookup, resultado: ImportReportItem[], desc: EntityImportDescriptor = tecidoDescriptor) {
  return { porTipo: [{ tipo: desc.entidade, descritor: desc, entidades: ents, opcoes, resultado }], tiposIgnorados: [] };
}

const abaDe = (abas: AbaFora[], nome: string) => abas.find((a) => a.nome === nome)!;
const colIdx = (desc: EntityImportDescriptor, key: string) => desc.colunas.findIndex((c) => c.key === key);

// ---------------------------------------------------------------------------
// quem entra e com qual motivo
// ---------------------------------------------------------------------------
describe("montarPlanilhaFora — quem entra", () => {
  it("pulado (Não importar) entra com TODAS as linhas e o motivo do relatório", () => {
    const { ents, opcoes } = tecidoEnts();
    const [fiore] = ents;
    const r = montarPlanilhaFora(base(ents, opcoes, [item(fiore, { status: "pulado", motivo: "Você marcou Não importar" })]));
    expect(r.total).toBe(1);
    const aba = abaDe(r.abas, "Tecido");
    expect(aba.linhas).toHaveLength(3); // 3 cores
    for (const l of aba.linhas) expect(l[l.length - 1]).toBe("Você marcou Não importar");
    expect(aba.linhas.map((l) => l[colIdx(tecidoDescriptor, "cor_base")])).toEqual(["Azul", "Vermelho", "Verde"]);
  });

  it("pulado por pendência usa o motivo do relatório; sem motivo cai em 'Não importado'", () => {
    const { ents, opcoes } = tecidoEnts();
    const r = montarPlanilhaFora(base(ents, opcoes, [
      item(ents[0], { status: "pulado", motivo: "Pendência não resolvida: nome igual a um item cadastrado" }),
      item(ents[1], { status: "pulado" }),
    ]));
    expect(r.total).toBe(2);
    const motivos = abaDe(r.abas, "Tecido").linhas.map((l) => l[l.length - 1]);
    expect(motivos).toEqual([
      "Pendência não resolvida: nome igual a um item cadastrado",
      "Pendência não resolvida: nome igual a um item cadastrado",
      "Pendência não resolvida: nome igual a um item cadastrado",
      "Não importado",
    ]);
  });

  it("erro (recusado pelo servidor) entra como 'Recusado pelo sistema: <mensagem>'", () => {
    const { ents, opcoes } = tecidoEnts();
    const r = montarPlanilhaFora(base(ents, opcoes, [item(ents[1], { status: "erro", motivo: "Produto travado pela Integração" })]));
    expect(r.total).toBe(1);
    expect(abaDe(r.abas, "Tecido").linhas[0].at(-1)).toBe("Recusado pelo sistema: Produto travado pela Integração");
  });

  it("gravado em parte: entram SÓ as cores recusadas, cada uma com o seu motivo", () => {
    const { ents, opcoes } = tecidoEnts();
    const [fiore] = ents;
    const r = montarPlanilhaFora(base(ents, opcoes, [
      item(fiore, { status: "complementado", variantesRecusadas: [{ indiceLinha: 1, motivo: "Cor travada" }, { indiceLinha: 2, motivo: "Código repetido" }] }),
    ]));
    expect(r.total).toBe(1);
    const aba = abaDe(r.abas, "Tecido");
    expect(aba.linhas.map((l) => [l[colIdx(tecidoDescriptor, "cor_base")], l.at(-1)])).toEqual([
      ["Vermelho", "Recusado pelo sistema: Cor travada"],
      ["Verde", "Recusado pelo sistema: Código repetido"],
    ]);
  });

  it("criado / complementado / so_foto / inalterado NÃO entram (total 0, nenhuma aba)", () => {
    const { ents, opcoes } = tecidoEnts();
    const r = montarPlanilhaFora(base(ents, opcoes, [
      item(ents[0], { status: "criado" }), item(ents[1], { status: "complementado" }),
      item(ents[2], { status: "so_foto" }), item(ents[3] ?? ents[0], { status: "inalterado" }),
    ].slice(0, 3)));
    expect(r.total).toBe(0);
    expect(r.abas).toEqual([]);
    expect(montarPlanilhaFora(base(ents, opcoes, [item(ents[0], { status: "inalterado" })])).total).toBe(0);
  });

  it("entidade sem resultado do motor não entra", () => {
    const { ents, opcoes } = tecidoEnts();
    expect(montarPlanilhaFora(base(ents, opcoes, [])).total).toBe(0);
  });

  it("tipo ignorado por módulo desligado: todas as linhas da aba, 'Módulo desligado na loja'; total = itens distintos", () => {
    const linhas = [
      row(2, { nome: "Zíper A", cor_base: "Preto" }), row(3, { nome: "Zíper A", cor_base: "Branco" }), row(4, { nome: "Botão B" }),
    ];
    const r = montarPlanilhaFora({ porTipo: [], tiposIgnorados: [{ descritor: aviamentoDescriptor, linhas }] });
    expect(r.total).toBe(2);
    const aba = abaDe(r.abas, "Aviamento");
    expect(aba.linhas).toHaveLength(3);
    expect(aba.linhas.every((l) => l.at(-1) === MOTIVO_MODULO_DESLIGADO)).toBe(true);
    expect(aba.linhas[0][colIdx(aviamentoDescriptor, "nome")]).toBe("Zíper A");
  });

  it("soma entidades de fora de todos os tipos", () => {
    const { ents, opcoes } = tecidoEnts();
    const r = montarPlanilhaFora({
      ...base(ents, opcoes, [item(ents[0], { status: "pulado", motivo: "x" })]),
      tiposIgnorados: [{ descritor: aviamentoDescriptor, linhas: [row(2, { nome: "Zíper A" })] }],
    });
    expect(r.total).toBe(2);
    expect(r.abas.map((a) => a.nome)).toEqual(["Tecido", "Aviamento"]);
  });
});

// ---------------------------------------------------------------------------
// cabeçalhos e valores
// ---------------------------------------------------------------------------
describe("montarPlanilhaFora — cabeçalho e valores", () => {
  it("cabeçalhos = os do modelo (mesma ordem, com * e opções) + 'Motivo' no fim, p/ TODOS os tipos", () => {
    const wb = gerarTemplateWorkbook(DESCRIPTORS);
    for (const d of DESCRIPTORS) {
      const modelo = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[d.sheetName], { header: 1 })[0];
      expect(d.colunas.map(headerCell)).toEqual(modelo); // o template não mudou: mesma fonte de cabeçalho
      const r = montarPlanilhaFora({ porTipo: [], tiposIgnorados: [{ descritor: d, linhas: [row(2, { nome: "X" })] }] });
      expect(r.abas[0].cabecalhos).toEqual([...modelo, "Motivo"]);
    }
  });

  it("valores vêm da análise: lookup volta como NOME (não id), número em pt-BR, categorias por vírgula", () => {
    const { ents, opcoes } = tecidoEnts();
    const r = montarPlanilhaFora(base(ents, opcoes, [item(ents[0], { status: "pulado", motivo: "m" })]));
    const l = abaDe(r.abas, "Tecido").linhas[0];
    const c = (k: string) => l[colIdx(tecidoDescriptor, k)];
    expect(c("nome")).toBe("Malha Fiore");
    expect(c("fornecedor")).toBe("Tecidos Suzy");
    expect(c("categorias")).toBe("Malha, Chiffon");
    expect(c("preco")).toBe("28,00");
    expect(c("preco_variante")).toBe("30,50"); // coluna de dinheiro: 2 casas
    expect(c("cor_base")).toBe("Azul");
    expect(c("cor_apelido")).toBe("Petróleo");
  });

  it("edição inline aparece: fornecedor, categorias, preço, unidade, cor e apelido da variante", () => {
    const { ents, opcoes } = tecidoEnts();
    const [fiore] = ents;
    const editada: EntidadeAgregada = {
      ...fiore,
      cabecalho: { ...fiore.cabecalho, empresa_id: "emp-royal", preco: 31.9, unidade_medida: "kg", ncm: null },
      categoriaIds: ["cat-chiffon"],
      variantes: fiore.variantes.map((v, i) => (i === 0 ? { ...v, cor_id: "cor-verm", cor_apelido_id: null, preco: 12 } : v)),
    };
    const r = montarPlanilhaFora(base([editada], opcoes, [item(editada, { status: "pulado", motivo: "m" })]));
    const l = abaDe(r.abas, "Tecido").linhas[0];
    const c = (k: string) => l[colIdx(tecidoDescriptor, k)];
    expect(c("fornecedor")).toBe("Royal Malhas");
    expect(c("categorias")).toBe("Chiffon");
    expect(c("preco")).toBe("31,90");
    expect(c("unidade")).toBe("kg");
    expect(c("ncm")).toBe(""); // a pessoa limpou
    expect(c("cor_base")).toBe("Vermelho");
    expect(c("cor_apelido")).toBe("");
    expect(c("preco_variante")).toBe("12,00");
    // o cabeçalho editado se repete nas demais cores
    expect(abaDe(r.abas, "Tecido").linhas[2][colIdx(tecidoDescriptor, "fornecedor")]).toBe("Royal Malhas");
  });

  it("texto que não casou com o cadastro é mantido como a pessoa digitou; lookup limpo na análise sai vazio", () => {
    const { ents, opcoes } = tecidoEnts();
    const crepe = ents.find((e) => e.cabecalho.nome === "Crepe Seda")!;
    const r1 = montarPlanilhaFora(base([crepe], opcoes, [item(crepe, { status: "pulado", motivo: "m" })]));
    expect(abaDe(r1.abas, "Tecido").linhas[0][colIdx(tecidoDescriptor, "fornecedor")]).toBe("Fornecedor Inexistente");
    const [fiore] = ents;
    const limpo = { ...fiore, cabecalho: { ...fiore.cabecalho, empresa_id: null } }; // tinha "Tecidos Suzy" e a pessoa limpou
    const r2 = montarPlanilhaFora(base([limpo], opcoes, [item(limpo, { status: "pulado", motivo: "m" })]));
    expect(abaDe(r2.abas, "Tecido").linhas[0][colIdx(tecidoDescriptor, "fornecedor")]).toBe("");
  });

  it("toda coluna editável da grade de cada descritor tem coluna no modelo (nenhuma edição se perde)", () => {
    for (const d of DESCRIPTORS) {
      const chaves = new Set(d.colunas.map((c) => c.key));
      for (const g of d.gridColunas ?? []) {
        if (g.readonly) continue;
        expect(chaves.has(g.colKey ?? g.digitadoKey ?? g.campoId), `${d.entidade} › ${g.rotulo}`).toBe(true);
      }
    }
  });

  it("nome do arquivo: importacao-nao-importados-AAAAMMDD-HHMM.xlsx no fuso da loja", () => {
    // 12:05 UTC = 09:05 em America/Sao_Paulo (UTC-3)
    expect(nomeArquivoFora(new Date("2026-11-27T12:05:00Z"), "America/Sao_Paulo")).toBe("importacao-nao-importados-20261127-0905.xlsx");
  });
});

// ---------------------------------------------------------------------------
// IDA E VOLTA: planilha gerada → parseAba → agregar volta às mesmas entidades; "Motivo" é ignorado
// ---------------------------------------------------------------------------
function idaEVolta(desc: EntityImportDescriptor, ents: EntidadeAgregada[], opcoes: OpcoesLookup, maps: LookupMaps) {
  const resultado = ents.map((e) => item(e, { status: "pulado", motivo: "Você marcou Não importar" }, desc.entidade));
  const r = montarPlanilhaFora(base(ents, opcoes, resultado, desc));
  const wb = gerarWorkbookDeAbas(r.abas);
  // grava e relê o arquivo de verdade (a pessoa baixa, corrige e importa de novo)
  const lido = XLSX.read(XLSX.write(wb, { type: "array", bookType: "xlsx" }), { type: "array" });
  const parsed = parseAba(lido, desc.sheetName, desc.colunas, "nome");
  const volta = agregar(desc, parsed.linhas, maps).entidades as EntidadeAgregada[];
  return { r, parsed, volta };
}

function igual(desc: EntityImportDescriptor, antes: EntidadeAgregada[], volta: EntidadeAgregada[]) {
  expect(volta.map((e) => e.chave)).toEqual(antes.map((e) => e.chave));
  antes.forEach((a, i) => {
    expect(volta[i].cabecalho, `${desc.entidade} › cabeçalho de ${a.chave}`).toEqual(a.cabecalho);
    // `_corNome`/`_apelidoNome` são rótulos auxiliares do TEXTO digitado (a edição inline não os atualiza): comparam-se só os dados.
    const dados = (vs: Record<string, unknown>[]) => vs.map((v) => Object.fromEntries(Object.entries(v).filter(([k]) => k !== "_corNome" && k !== "_apelidoNome")));
    expect(dados(volta[i].variantes), `${desc.entidade} › variantes de ${a.chave}`).toEqual(dados(a.variantes));
    expect(volta[i].categoriaIds ?? [], `${desc.entidade} › categorias de ${a.chave}`).toEqual(a.categoriaIds ?? []);
  });
}

describe("ida e volta pelo parseAba", () => {
  it("tecido (com edição inline): mesmas entidades; 'Motivo' vai p/ headersDesconhecidos", () => {
    const { ents, opcoes, maps } = tecidoEnts();
    // edita a Malha Fiore na análise: outro fornecedor, outra categoria, preço, cor da 2ª variante
    const editados = ents.map((e) => e.cabecalho.nome !== "Malha Fiore" ? e : ({
      ...e,
      cabecalho: { ...e.cabecalho, empresa_id: "emp-royal", preco: 40.25 },
      categoriaIds: ["cat-malha"],
      variantes: e.variantes.map((v, i) => (i === 1 ? { ...v, cor_id: "cor-azul", cor_apelido_id: "ap-marinho", preco: 7 } : v)),
    }));
    const { parsed, volta, r } = idaEVolta(tecidoDescriptor, editados, opcoes, maps);
    expect(parsed.headersDesconhecidos).toEqual(["motivo"]);
    expect(r.abas[0].linhas).toHaveLength(editados.reduce((n, e) => n + e.variantes.length, 0));
    igual(tecidoDescriptor, editados, volta);
  });

  it("aviamento: coluna Código (só p/ achar o item) e itens sem cor sobrevivem", () => {
    const { opcoes, maps } = montar(aviamentoDescriptor, {
      ...SPEC_COMUM,
      categorias: [["cat-zip", "Zíper"]], subcategorias: [["sub-m", "Metal"]], materiais: [["mat-aco", "Aço"]], intervalos: [["int-1", "10-20mm"]],
    });
    const ents = agregar(aviamentoDescriptor, [
      row(2, { nome: "Zíper Metal", codigo: "ZIP-0001", categoria: "Zíper", fornecedor: "Tecidos Suzy", preco: "2,50", ncm: "96071100", cor_base: "Azul", cor_apelido: "Petróleo", preco_variante: "3" }),
      row(3, { nome: "Zíper Metal", cor_base: "Verde" }),
      row(4, { nome: "Botão Simples", categoria: "Zíper", observacoes: "sem cor" }),
    ], maps).entidades as EntidadeAgregada[];
    const { parsed, volta, r } = idaEVolta(aviamentoDescriptor, ents, opcoes, maps);
    expect(parsed.headersDesconhecidos).toEqual(["motivo"]);
    expect(r.abas[0].linhas.map((l) => l[colIdx(aviamentoDescriptor, "codigo")])).toEqual(["ZIP-0001", "", ""]);
    igual(aviamentoDescriptor, ents, volta);
  });

  it("insumo (cor × tamanho explode): 1 linha por variante volta às mesmas variantes", () => {
    const { opcoes, maps } = montar(insumoDescriptor, {
      ...SPEC_COMUM, tipos: [["tp-etq", "Etiqueta"]], tamanhos: [["34|PPP", "34 · PPP"], ["36|PP", "36 · PP"], ["38|P", "38 · P"]],
    });
    const ents = agregar(insumoDescriptor, [
      row(2, { nome: "Etiqueta bordada", unidade: "unidade", tipo_insumo: "Etiqueta", fornecedor: "Tecidos Suzy", formato_tamanho: "ambos", cor_base: "Azul", tamanhos: "34,36", preco_variante: "0,50" }),
      row(3, { nome: "Cartão", formato_tamanho: "letra", cor_base: "Verde", tamanhos: "P" }),
    ], maps).entidades as EntidadeAgregada[];
    const { parsed, volta, r } = idaEVolta(insumoDescriptor, ents, opcoes, maps);
    expect(parsed.headersDesconhecidos).toEqual(["motivo"]);
    expect(r.abas[0].linhas).toHaveLength(3);
    expect(r.abas[0].linhas.map((l) => l[colIdx(insumoDescriptor, "tamanhos")])).toEqual(["34|PPP", "36|PP", "P"]);
    igual(insumoDescriptor, ents, volta);
  });

  it("produto: grade, datas e campos que a análise não edita voltam como estavam; 'Tamanho em' editado", () => {
    const { opcoes, maps } = montar(produtoDescriptor, {
      ...SPEC_COMUM,
      grupos: [["g-roupa", "Roupas"]], categorias: [["c-camisa", "Camisa"]], sub1: [["s1-ml", "Manga Longa"]], colecoes: [["col-v", "Verão"]],
      linhas: [["ln-b", "Básica"]], tamanhos: [["34|PPP", "34 · PPP"], ["38|P", "38 · P"], ["40|M", "40 · M"]], keywords_padrao: [["x", "padrao da loja"]],
    });
    const ents = agregar(produtoDescriptor, [
      row(2, { tipo: "revenda", nome: "Camisa Social", ref: "PRVE1", grupo: "Roupas", categoria: "Camisa", subcategoria1: "Manga Longa", linha: "Básica", ncm: "61091000", keywords: "camisa, social", tamanho_em: "Número", colecao: "Verão", fornecedor: "Royal Malhas", grade: "P:1, M:2", qtd_total: "10", cor_base: "Azul", peso: "1", qtd: "6", valor_unitario: "10,5", markup_varejo: "2,2" }),
      row(3, { tipo: "revenda", nome: "Camisa Social", cor_base: "Verde", peso: "2", qtd: "4" }),
      row(4, { tipo: "importado", nome: "Bolsa Importada", grupo: "Roupas", categoria: "Camisa", moeda_compra: "USD", valor_unitario_m1: "5", data_pedido: "01/02/2026", cor_base: "Azul" }),
    ], maps).entidades as EntidadeAgregada[];
    const editados = ents.map((e) => e.cabecalho.nome === "Camisa Social"
      ? { ...e, cabecalho: { ...e.cabecalho, tamanho_tipo: "letra", valor_unitario: 12, empresa_id: "emp-suzy", keywords: null } } : e);
    const { parsed, volta, r } = idaEVolta(produtoDescriptor, editados, opcoes, maps);
    expect(parsed.headersDesconhecidos).toEqual(["motivo"]);
    expect(r.abas[0].linhas[0][colIdx(produtoDescriptor, "tamanho_em")]).toBe("Letra");
    expect(r.abas[0].linhas[0][colIdx(produtoDescriptor, "grade")]).toBe("P:1, M:2"); // coluna fora da grade editável = original
    igual(produtoDescriptor, editados, volta);
  });

  it("modelo (sem variantes): 1 linha por linha original", () => {
    const { opcoes, maps } = montar(modeloDescriptor, {
      categorias: [["c-camisa", "Camisa"]], sub1: [["s1-ml", "Manga Longa"]], colecoes: [["col-v", "Verão"]], linhas: [["ln-b", "Básica"]],
      tamanhos: [["38|P", "38 · P"], ["40|M", "40 · M"]],
    });
    const ents = agregar(modeloDescriptor, [
      row(2, { nome: "Camisa Alfaiataria", ref: "CAMI1", categoria: "Camisa", colecao: "Verão", grade: "P:16, M:16", preco_venda: "199,90", preco_atacado: "99,9" }),
      row(3, { nome: "Saia Midi", categoria: "Camisa" }),
    ], maps).entidades as EntidadeAgregada[];
    const { parsed, volta, r } = idaEVolta(modeloDescriptor, ents, opcoes, maps);
    expect(parsed.headersDesconhecidos).toEqual(["motivo"]);
    expect(r.abas[0].linhas).toHaveLength(2);
    igual(modeloDescriptor, ents, volta);
  });

  it("parcial (só as cores recusadas) também reimporta: volta SÓ aquelas cores", () => {
    const { ents, opcoes, maps } = tecidoEnts();
    const [fiore] = ents;
    const r = montarPlanilhaFora(base(ents, opcoes, [item(fiore, { status: "criado", variantesRecusadas: [{ indiceLinha: 2, motivo: "Cor travada" }] })]));
    const lido = XLSX.read(XLSX.write(gerarWorkbookDeAbas(r.abas), { type: "array", bookType: "xlsx" }), { type: "array" });
    const volta = agregar(tecidoDescriptor, parseAba(lido, "Tecido", tecidoDescriptor.colunas, "nome").linhas, maps).entidades as EntidadeAgregada[];
    expect(volta).toHaveLength(1);
    expect(volta[0].variantes).toEqual([fiore.variantes[2]]); // as mesmas (inclusive os rótulos digitados)
    expect(volta[0].cabecalho).toEqual(fiore.cabecalho);
  });
});

// ---------------------------------------------------------------------------
// P1 (Ruling R7): tudo "Não importar" → o motor processa sem chamar RPC e devolve tudo como pulado (a planilha de fora existe)
// ---------------------------------------------------------------------------
describe("P1 — tudo 'Não importar'", () => {
  it("o motor não chama RPC nenhuma, relata todas como 'pulado' e a planilha de fora traz todas", async () => {
    const { ents, opcoes } = tecidoEnts();
    const todas = ents.map((e) => ({ ...e, decisao: { tipo: "pular" as const } }));
    const chamadas: ChamadaRpc[] = [];
    const rep = await importar(fakeSbTabelas({}, { chamadas }), tecidoDescriptor, todas, new Map());
    expect(chamadas).toHaveLength(0);
    expect(rep.criados + rep.complementados + rep.soFoto + rep.inalterados + rep.erros).toBe(0);
    expect(rep.pulados).toBe(todas.length);
    expect(rep.itens.every((i) => i.status === "pulado" && i.motivo === "Você marcou Não importar")).toBe(true);
    const r = montarPlanilhaFora(base(todas, opcoes, rep.itens));
    expect(r.total).toBe(todas.length);
  });
});
