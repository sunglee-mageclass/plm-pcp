// Importar Dados — duplicatas (Task 4): colunas novas, índice do cadastro (código/REF/SKU), decisão padrão por estado,
// payload das RPCs (alvo / criar novo / vazio não vai) e resultado POR ENTIDADE do engine.
import { describe, it, expect, vi } from "vitest";
import * as XLSX from "xlsx";
import { agregar } from "@/lib/import/aggregate";
import { importar } from "@/lib/import/engine";
import { gerarTemplateWorkbook } from "@/lib/import/template";
import { parseAba } from "@/lib/import/parse";
import { DESCRIPTORS } from "@/lib/import/registry";
import { aplicarDecisao, cabecalhoParaRpc, decisaoParaEnvio, MOTIVO_NAO_IMPORTAR } from "@/lib/import/decisao";
import { tecidoDescriptor } from "@/lib/import/entities/tecido.descriptor";
import { aviamentoDescriptor } from "@/lib/import/entities/aviamento.descriptor";
import { insumoDescriptor } from "@/lib/import/entities/insumo.descriptor";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import { modeloDescriptor } from "@/lib/import/entities/modelo.descriptor";
import type { EntidadeAgregada, EntityImportDescriptor, LookupMaps, RawRow } from "@/lib/import/types";
import { fakeSbTabelas, type ChamadaRpc } from "./import-fake-sb";

vi.mock("@/lib/storage-tenant", () => ({ uploadToBucket: vi.fn(async () => "x/y.jpg") }));

const row = (n: number, over: Partial<Record<string, string>> = {}): RawRow => ({ __linha: n, nome: "", ...over }) as RawRow;

const grade = new Map<string, string>();
for (const k of ["38|P", "40|M", "42|G"]) {
  const [n, s] = k.split("|");
  grade.set(k.toLowerCase(), k);
  grade.set(n, k);
  grade.set(s.toLowerCase(), k);
}
const maps: LookupMaps = {
  cores: new Map([["azul", "cor-azul"], ["preto", "cor-preto"]]),
  apelidos: new Map(),
  categorias: new Map([["camisa", "cat-camisa"], ["ziper", "cat-ziper"]]),
  subcategorias: new Map(), materiais: new Map(), intervalos: new Map(),
  grupos: new Map([["roupas", "grp-roupas"]]),
  sub1: new Map(), sub2: new Map(), colecoes: new Map(), linhas: new Map(), meses: new Map(), anos: new Map(),
  categorias_tecido: new Map(), materiais_aviamento: new Map(), tipos: new Map(),
  fornecedores: new Map([["silva", ["emp-silva"]]]),
  representantes: new Map(),
  tamanhos: grade,
  keywords_padrao: new Map([["valor", "moda, estilo"]]),
};

async function analisar(d: EntityImportDescriptor, linhas: RawRow[], tabelas: Record<string, unknown[]>, extra: Parameters<typeof fakeSbTabelas>[1] = {}) {
  const ag = agregar(d, linhas, maps);
  await d.analisarBanco!(fakeSbTabelas(tabelas, extra), ag.entidades);
  return ag.entidades;
}

// ───────────────────────────── 1. colunas novas ─────────────────────────────
describe("colunas novas no template (com exemplo e hint) e ida-e-volta template → parseAba", () => {
  const wb = gerarTemplateWorkbook(DESCRIPTORS);
  const headers = (aba: string) => (XLSX.utils.sheet_to_json<string[]>(wb.Sheets[aba], { header: 1 })[0] ?? []).map(String);
  const instr = XLSX.utils.sheet_to_json<string[]>(wb.Sheets["Instruções"], { header: 1 }).map((r) => String(r[0] ?? ""));

  it("Aviamento tem 'Código' (opcional, com hint e exemplo)", () => {
    expect(headers("Aviamento")).toContain("Código");
    const c = aviamentoDescriptor.colunas.find((x) => x.key === "codigo")!;
    expect(c.required).toBeFalsy();
    expect(c.hint).toMatch(/só para achar um aviamento já cadastrado/);
    expect(c.exemplo).toBeTruthy();
    expect(instr.some((l) => l.includes("Código (opcional)") && l.includes("código automático"))).toBe(true);
  });

  it.each([["Produto", produtoDescriptor], ["Modelo", modeloDescriptor]] as const)("%s tem REF, SKU e Keywords opcionais", (aba, desc) => {
    const hs = headers(aba);
    for (const h of ["REF", "SKU", "Keywords"]) expect(hs).toContain(h);
    for (const k of ["ref", "sku", "keywords"]) expect(desc.colunas.find((c) => c.key === k)?.required).toBeFalsy();
    expect(desc.colunas.find((c) => c.key === "ref")!.hint).toMatch(/não altera a REF/);
    expect(desc.colunas.find((c) => c.key === "sku")!.hint).toMatch(/não altera o SKU/);
  });

  it("Keywords fica perto do NCM (Produto) e no fim (Modelo)", () => {
    const keys = produtoDescriptor.colunas.map((c) => c.key);
    expect(Math.abs(keys.indexOf("keywords") - keys.indexOf("ncm"))).toBeLessThanOrEqual(1);
    const mk = modeloDescriptor.colunas.map((c) => c.key);
    expect(mk[mk.length - 1]).toBe("keywords");
  });

  it("ida-e-volta: o parser lê as colunas novas do mesmo header que o template escreve", () => {
    for (const [aba, desc, cols] of [
      ["Produto", produtoDescriptor, ["tipo", "nome", "ref", "sku", "keywords"]],
      ["Modelo", modeloDescriptor, ["nome", "ref", "sku", "keywords"]],
      ["Aviamento", aviamentoDescriptor, ["nome", "codigo"]],
    ] as const) {
      const hs = headers(aba);
      const linha = hs.map(() => "");
      for (const k of cols) linha[hs.findIndex((h) => h.startsWith(desc.colunas.find((c) => c.key === k)!.header))] = `v-${k}`;
      const ws = XLSX.utils.aoa_to_sheet([hs, linha]);
      const w2 = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(w2, ws, aba);
      const r = parseAba(w2, aba, desc.colunas, "nome").linhas[0];
      for (const k of cols) expect(r[k]).toBe(`v-${k}`);
    }
  });
});

// ───────────────────────────── 2. índice do cadastro ─────────────────────────────
describe("índice do cadastro: REF / Ref. fornecedor / SKU / código (leitura em lote)", () => {
  const PA = [{
    id: "pa1", nome: "Vestido Suelen", ref: "PRVE00000012", ref_fornecedor: "FORN-1", modelo_id: "m1",
    empresa_id: "emp-silva", empresas: { nome_fantasia: "Silva" },
    produto_acabado_variantes: [{ cor_id: "cor-azul", cor_apelido_id: null }],
  }];
  const SKUS = [{ id: "s1", modelo_id: "m1", sku: "VESU-AZ-M" }, { id: "s2", modelo_id: "outro", sku: "XXX" }];
  const base = { tipo: "revenda", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul" };

  it("SKU do card casa o produto (nome diferente) — 1 leitura por tabela, sem N+1", async () => {
    const consultas: Record<string, number> = {};
    const linhas = [row(2, { ...base, nome: "Nome Totalmente Outro", sku: "vesu-az-m" }), row(3, { ...base, nome: "Outro Ainda", sku: "nao-existe" })];
    const [a, b] = await analisar(produtoDescriptor, linhas, { produtos_acabados: PA, produtos_importados: [], modelo_skus: SKUS }, { consultas });
    expect(a.identificacao?.estado).toBe("existe");
    expect(a.identificacao?.candidatos[0]).toMatchObject({ id: "pa1", porQuais: ["sku"] });
    expect(a.itensCitados?.[0].rotulo).toBe("Vestido Suelen");
    expect(a.itensCitados?.[0].detalhe).toBe("REF PRVE00000012 · Fornecedor Silva");
    expect(a.decisao).toEqual({ tipo: "complementar", alvoId: "pa1" });
    expect(b.identificacao?.estado).toBe("novo");
    expect(consultas.modelo_skus).toBe(1);
    expect(consultas.produtos_acabados).toBe(1);
  });

  it("REF e Ref. fornecedor casam; o tipo importado NÃO enxerga produto de revenda", async () => {
    const [porRef] = await analisar(produtoDescriptor, [row(2, { ...base, nome: "X1", ref: "prve00000012" })], { produtos_acabados: PA, produtos_importados: [], modelo_skus: [] });
    expect(porRef.identificacao?.candidatos[0].porQuais).toEqual(["ref"]);
    const [porForn] = await analisar(produtoDescriptor, [row(2, { ...base, nome: "X2", ref_fornecedor: "forn-1" })], { produtos_acabados: PA, produtos_importados: [], modelo_skus: [] });
    expect(porForn.identificacao?.candidatos[0].porQuais).toEqual(["ref_fornecedor"]);
    const [imp] = await analisar(produtoDescriptor, [row(2, { ...base, tipo: "importado", nome: "Vestido Suelen", ref: "PRVE00000012" })], { produtos_acabados: PA, produtos_importados: [], modelo_skus: [] });
    expect(imp.identificacao?.estado).toBe("novo");
  });

  it("Modelo: REF, REF auto (sombra) e SKU identificam o card interno", async () => {
    const mods = [{ id: "mod1", nome: "Camisa Alfaiataria", ref: "CAMI00000001", ref_auto: "CAMI00000009", origem: "interno" }];
    const sk = [{ id: "s1", modelo_id: "mod1", sku: "ALF-M" }];
    const ents = await analisar(modeloDescriptor, [
      row(2, { nome: "A", categoria: "Camisa", ref: "CAMI00000001" }),
      row(3, { nome: "B", categoria: "Camisa", ref: "CAMI00000009" }),
      row(4, { nome: "C", categoria: "Camisa", sku: "alf-m" }),
    ], { modelos: mods, modelo_skus: sk });
    expect(ents.map((e) => e.identificacao?.candidatos[0]?.porQuais)).toEqual([["ref"], ["ref"], ["sku"]]);
    expect(ents.every((e) => e.decisao?.tipo === "complementar")).toBe(true);
  });

  it("Aviamento: o Código casa; código inexistente = aviso (item novo ganha código automático)", async () => {
    const avs = [{ id: "av1", codigo_nome: "Zíper Metal", codigo: "ZIP-0001", empresa_id: null, foto_url: "f", empresas: null, variantes_aviamento: [] }];
    const [a, b] = await analisar(aviamentoDescriptor, [row(2, { nome: "Zíper Outro Nome", codigo: "zip-0001" }), row(3, { nome: "Botão", codigo: "BOT-9999" })], { aviamentos: avs });
    expect(a.identificacao?.candidatos[0]).toMatchObject({ id: "av1", porQuais: ["codigo"] });
    expect(a.problemas.some((p) => p.campo === "codigo")).toBe(false);
    expect(b.identificacao?.estado).toBe("novo");
    expect(b.problemas.some((p) => p.nivel === "aviso" && p.campo === "codigo" && /código automático/.test(p.mensagem))).toBe(true);
  });

  it("'N linhas juntadas' = linhas agregadas na entidade", () => {
    const ag = agregar(produtoDescriptor, [
      row(2, { ...base, nome: "Vestido", cor_base: "Azul" }), row(3, { ...base, nome: "Vestido", cor_base: "Preto" }), row(4, { ...base, nome: "Outro" }),
    ], maps);
    expect(ag.entidades.map((e) => e.linhasJuntadas)).toEqual([2, 1]);
    expect(ag.entidades[0].linhas?.map((l) => l.__linha)).toEqual([2, 3]);
  });
});

// ───────────────────────────── 3. decisão padrão ─────────────────────────────
describe("decisão padrão por estado (Rulings R5/R6)", () => {
  const T = (id: string, nome: string, emp: string | null, vars: unknown[] = []) =>
    ({ id, nome, empresa_id: emp, empresas: null, variantes_tecido: vars });

  it("novo → criar · existe → complementar · parecido → criar", async () => {
    const [novo, existe, parecido] = await analisar(tecidoDescriptor, [
      row(2, { nome: "Cetim Real", cor_base: "Azul", fornecedor: "Silva" }),
      row(3, { nome: "Malha Fiore", cor_base: "Azul", fornecedor: "Silva" }),
      row(4, { nome: "Malha Fiorr", cor_base: "Azul", fornecedor: "Silva" }),
    ], { artigos: [T("a1", "Malha Fiore", "emp-silva")] });
    expect(novo.decisao).toEqual({ tipo: "criar" });
    expect(existe.decisao).toEqual({ tipo: "complementar", alvoId: "a1" });
    expect(parecido.identificacao?.estado).toBe("parecido");
    expect(parecido.decisao).toEqual({ tipo: "criar" });
  });

  it("conflito (SKU→A e nome→B) → pendente; escolher 'Usar A' reclassifica as variantes contra A", async () => {
    const PA = [
      { id: "pa1", nome: "Vestido A", ref: null, ref_fornecedor: null, modelo_id: "m1", empresa_id: null, empresas: null,
        produto_acabado_variantes: [{ cor_id: "cor-azul", cor_apelido_id: null }] },
      { id: "pa2", nome: "Vestido B", ref: null, ref_fornecedor: null, modelo_id: "m2", empresa_id: null, empresas: null, produto_acabado_variantes: [] },
    ];
    const [e] = await analisar(produtoDescriptor, [row(2, { tipo: "revenda", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", nome: "Vestido B", sku: "SKU-A" })],
      { produtos_acabados: PA, produtos_importados: [], modelo_skus: [{ id: "s", modelo_id: "m1", sku: "SKU-A" }] });
    expect(e.identificacao?.estado).toBe("conflito");
    expect(e.decisao?.tipo).toBe("pendente");
    expect(e.estado).toBe("conflito_fornecedor"); // compat da tela antiga
    const patch = aplicarDecisao(e, { tipo: "complementar", alvoId: "pa1" });
    expect(patch.decisao).toEqual({ tipo: "complementar", alvoId: "pa1" });
    expect(patch.variantesEstado).toEqual(["existe"]); // Azul já existe em A
    expect(patch.varianteExiste).toEqual([true]);
    expect(patch.estado).toBe("complementar");
  });

  it("R6: casou SÓ pelo código da variante → pendente 'confirme'", async () => {
    const art = { id: "a1", nome: "Malha Fiore", empresa_id: "emp-silva", empresas: null,
      variantes_tecido: [{ cor_id: "cor-preto", cor_apelido_id: null, codigo_variante: "V01", foto_url: null }] };
    const [e] = await analisar(tecidoDescriptor, [row(2, { nome: "Cetim Real", cor_base: "Azul", codigo_variante: "v01", fornecedor: "Silva" })], { artigos: [art] });
    expect(e.identificacao?.candidatos[0].porQuais).toEqual(["codigo_variante"]);
    expect(e.decisao).toEqual({ tipo: "pendente", motivo: "Casou só pelo código da variante — confirme" });
  });

  it("conflito de variante (código de OUTRA cor do item) = pendência da entidade", async () => {
    const art = { id: "a1", nome: "Malha Fiore", empresa_id: "emp-silva", empresas: null,
      variantes_tecido: [{ cor_id: "cor-preto", cor_apelido_id: null, codigo_variante: "V01", foto_url: null }] };
    const [e] = await analisar(tecidoDescriptor, [row(2, { nome: "Malha Fiore", cor_base: "Azul", codigo_variante: "V01", fornecedor: "Silva" })], { artigos: [art] });
    expect(e.identificacao?.estado).toBe("existe");
    expect(e.decisao?.tipo).toBe("pendente");
  });

  it("duplicado na planilha (mesmo SKU/REF em itens diferentes) → os dois ficam pendentes", async () => {
    const [a, b, c] = await analisar(modeloDescriptor, [
      row(2, { nome: "M1", categoria: "Camisa", sku: "SKU-1" }),
      row(3, { nome: "M2", categoria: "Camisa", sku: "sku-1" }),
      row(4, { nome: "M3", categoria: "Camisa" }),
    ], { modelos: [], modelo_skus: [] });
    expect([a.duplicadoNaPlanilha, b.duplicadoNaPlanilha, c.duplicadoNaPlanilha]).toEqual([true, true, false]);
    expect(a.decisao?.tipo).toBe("pendente");
    expect(b.decisao?.tipo).toBe("pendente");
    expect(c.decisao).toEqual({ tipo: "criar" });
  });
});

// ───────────────────────────── 4. envio: alvo / criar novo / vazio ─────────────────────────────
describe("payload das RPCs", () => {
  const T1 = { id: "a1", nome: "Malha Fiore", empresa_id: "emp-silva", empresas: null, variantes_tecido: [] };

  async function enviar(d: EntityImportDescriptor, ent: EntidadeAgregada, decisao?: EntidadeAgregada["decisao"]) {
    const chamadas: ChamadaRpc[] = [];
    await d.rpc(fakeSbTabelas({}, { chamadas }), decisao ? { ...ent, decisao } : ent);
    return chamadas[0];
  }
  const um = (d: EntityImportDescriptor, over: Partial<Record<string, string>>) => agregar(d, [row(2, over)], maps).entidades[0];

  it("TECIDO: complementar → _artigo_alvo_id; criar_novo → _criar_novo:true; criar → só alvo null", async () => {
    const e = um(tecidoDescriptor, { nome: "Malha Fiore", cor_base: "Azul", fornecedor: "Silva" });
    expect((await enviar(tecidoDescriptor, e, { tipo: "complementar", alvoId: "a1" })).args).toMatchObject({ _artigo_alvo_id: "a1" });
    const novo = (await enviar(tecidoDescriptor, e, { tipo: "criar_novo" })).args;
    expect(novo._criar_novo).toBe(true);
    expect(novo._artigo_alvo_id).toBeNull();
    const criar = (await enviar(tecidoDescriptor, e, { tipo: "criar" })).args;
    expect(criar).not.toHaveProperty("_criar_novo");
  });

  it("PRODUTO: _alvo_id só com alvo; _criar_novo só forçado; grupo e categoria sempre", async () => {
    const e = um(produtoDescriptor, { tipo: "revenda", nome: "Camisa", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul" });
    const comp = (await enviar(produtoDescriptor, e, { tipo: "complementar", alvoId: "pa1" })).args;
    expect(comp._alvo_id).toBe("pa1");
    expect(comp).not.toHaveProperty("_criar_novo");
    expect(comp._cabecalho).toMatchObject({ grupo_id: "grp-roupas", categoria_id: "cat-camisa" });
    const novo = (await enviar(produtoDescriptor, e, { tipo: "criar_novo" })).args;
    expect(novo._criar_novo).toBe(true);
    expect(novo).not.toHaveProperty("_alvo_id");
    const criar = (await enviar(produtoDescriptor, e, { tipo: "criar" })).args;
    expect(criar).not.toHaveProperty("_alvo_id");
    expect(criar).not.toHaveProperty("_criar_novo");
  });

  it("MODELO: alvo / criar_novo", async () => {
    const e = um(modeloDescriptor, { nome: "Camisa X", categoria: "Camisa" });
    expect((await enviar(modeloDescriptor, e, { tipo: "complementar", alvoId: "m1" })).args._alvo_id).toBe("m1");
    expect((await enviar(modeloDescriptor, e, { tipo: "criar_novo" })).args._criar_novo).toBe(true);
  });

  it("NCM, 'Tamanho em' e Keywords VAZIOS não vão (nem como null); campos de REF/SKU nunca vão", async () => {
    const e = um(produtoDescriptor, { tipo: "revenda", nome: "Camisa", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", ref: "REF1", sku: "S1" });
    const cab = (await enviar(produtoDescriptor, e, { tipo: "criar" })).args._cabecalho as Record<string, unknown>;
    for (const k of ["ncm", "tamanho_tipo", "keywords", "ref", "sku", "_keywords_padrao"]) expect(cab).not.toHaveProperty(k);
  });

  it("Keywords: diferente do padrão da loja vai (aparada); igual ao padrão (aparado) NÃO vai", async () => {
    const dif = um(produtoDescriptor, { tipo: "revenda", nome: "C1", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", keywords: "  camisa, social " });
    expect(((await enviar(produtoDescriptor, dif, { tipo: "criar" })).args._cabecalho as Record<string, unknown>).keywords).toBe("camisa, social");
    const igual = um(produtoDescriptor, { tipo: "revenda", nome: "C2", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", keywords: " moda, estilo " });
    expect((await enviar(produtoDescriptor, igual, { tipo: "criar" })).args._cabecalho).not.toHaveProperty("keywords");
    const mod = um(modeloDescriptor, { nome: "Camisa X", categoria: "Camisa", keywords: "moda, estilo" });
    expect((await enviar(modeloDescriptor, mod, { tipo: "criar" })).args._cabecalho).not.toHaveProperty("keywords");
    const mod2 = um(modeloDescriptor, { nome: "Camisa Y", categoria: "Camisa", keywords: "alfaiataria" });
    expect(((await enviar(modeloDescriptor, mod2, { tipo: "criar" })).args._cabecalho as Record<string, unknown>).keywords).toBe("alfaiataria");
  });

  it("NCM e 'Tamanho em' preenchidos VÃO", async () => {
    const e = um(produtoDescriptor, { tipo: "revenda", nome: "C3", grupo: "Roupas", categoria: "Camisa", cor_base: "Azul", ncm: "6109.10.00", tamanho_em: "Número" });
    expect((await enviar(produtoDescriptor, e, { tipo: "criar" })).args._cabecalho).toMatchObject({ ncm: "6109.10.00", tamanho_tipo: "numero" });
  });

  it("cabecalhoParaRpc remove baldes '_' e é pura", () => {
    const cab = { nome: "x", _grades: [1], _gradeResumo: "—", ncm: "", keywords: "a", _keywords_padrao: "a" };
    expect(cabecalhoParaRpc(cab)).toEqual({ nome: "x" });
    expect(cab).toHaveProperty("_grades");
  });

  it("AVIAMENTO/INSUMO: nunca mandam _criar_novo; complementar leva o alvo", async () => {
    const av = um(aviamentoDescriptor, { nome: "Zíper", fornecedor: "Silva" });
    const a1 = (await enviar(aviamentoDescriptor, av, { tipo: "complementar", alvoId: "av1" })).args;
    expect(a1._aviamento_alvo_id).toBe("av1");
    expect(a1).not.toHaveProperty("_criar_novo");
    const ins = um(insumoDescriptor, { nome: "Etiqueta A", cor_base: "Azul" });
    const a2 = (await enviar(insumoDescriptor, ins, { tipo: "complementar", alvoId: "e1" })).args;
    expect(a2._etiqueta_alvo_id).toBe("e1");
    expect(a2).not.toHaveProperty("_criar_novo");
    // criar_novo SEM colisão de nome (item achado por outro identificador) segue como criar (sem flag)
    const a3 = (await enviar(aviamentoDescriptor, av, { tipo: "criar_novo" })).args;
    expect(a3).not.toHaveProperty("_criar_novo");
    expect(a3._aviamento_alvo_id).toBeNull();
  });

  it("AVIAMENTO/INSUMO: criar_novo com NOME IGUAL ao do cadastro = pendência 'renomeie' (não envia)", async () => {
    const [av] = await analisar(aviamentoDescriptor, [row(2, { nome: "Zíper Metal", fornecedor: "Silva" })],
      { aviamentos: [{ id: "av1", codigo_nome: "Zíper Metal", codigo: "Z1", empresa_id: "emp-silva", foto_url: null, empresas: null, variantes_aviamento: [] }] });
    const r = decisaoParaEnvio({ ...av, decisao: { tipo: "criar_novo" } }, aviamentoDescriptor);
    expect(r).toEqual({ enviar: false, motivo: expect.stringContaining("Renomeie na planilha para criar outro") });
    // mesmo nome com OUTRO fornecedor não colide no aviamento (a unicidade é nome+fornecedor)
    const [av2] = await analisar(aviamentoDescriptor, [row(2, { nome: "Zíper Metal" })],
      { aviamentos: [{ id: "av1", codigo_nome: "Zíper Metal", codigo: "Z1", empresa_id: "emp-silva", foto_url: null, empresas: null, variantes_aviamento: [] }] });
    expect(decisaoParaEnvio({ ...av2, decisao: { tipo: "criar_novo" } }, aviamentoDescriptor)).toMatchObject({ enviar: true, decisao: { tipo: "criar" } });
    const [ins] = await analisar(insumoDescriptor, [row(2, { nome: "Etiqueta A" })], { etiquetas: [{ id: "e1", nome: "etiqueta a", variantes_etiqueta: [] }] });
    expect(decisaoParaEnvio({ ...ins, decisao: { tipo: "criar_novo" } }, insumoDescriptor)).toMatchObject({ enviar: false });
  });
});

// ───────────────────────────── 5. engine: resultado por entidade ─────────────────────────────
describe("engine: resultado POR ENTIDADE (R2)", () => {
  const mk = (nome: string, decisao?: EntidadeAgregada["decisao"]) => {
    const e = agregar(tecidoDescriptor, [row(2, { nome, cor_base: "Azul" })], maps).entidades[0];
    return decisao ? { ...e, decisao } : e;
  };

  it("'Não importar' NÃO chama a RPC e sai 'pulado' com motivo", async () => {
    const chamadas: ChamadaRpc[] = [];
    const rep = await importar(fakeSbTabelas({}, { chamadas }), tecidoDescriptor, [mk("A", { tipo: "pular" })], new Map());
    expect(chamadas).toHaveLength(0);
    expect(rep.itens[0]).toMatchObject({ chave: "a", tipo: "tecido", nome: "A", status: "pulado", motivo: MOTIVO_NAO_IMPORTAR });
    expect(rep.pulados).toBe(1);
  });

  it("pendência não resolvida NÃO vai ao servidor", async () => {
    const chamadas: ChamadaRpc[] = [];
    const rep = await importar(fakeSbTabelas({}, { chamadas }), tecidoDescriptor, [mk("B", { tipo: "pendente", motivo: "Mais de um cadastro casou" })], new Map());
    expect(chamadas).toHaveLength(0);
    expect(rep.itens[0].status).toBe("pulado");
    expect(rep.itens[0].motivo).toBe("Pendência não resolvida: Mais de um cadastro casou");
  });

  it("criado/complementado/inalterado = gravado; alvoId e tipo no item; complementar leva o alvo da decisão", async () => {
    const respostas: Record<string, string> = { C: "criado", D: "complementado", E: "inalterado" };
    const chamadas: ChamadaRpc[] = [];
    const sb = fakeSbTabelas({}, {
      chamadas,
      respostaRpc: (_fn, args) => ({ data: { acao: respostas[(args._cabecalho as { nome: string }).nome], artigo_id: "id-servidor" } }),
    });
    const rep = await importar(sb, tecidoDescriptor, [mk("C", { tipo: "criar" }), mk("D", { tipo: "complementar", alvoId: "a1" }), mk("E", { tipo: "complementar", alvoId: "a2" })], new Map());
    expect(rep.itens.map((i) => [i.nome, i.status])).toEqual([["C", "criado"], ["D", "complementado"], ["E", "inalterado"]]);
    expect(rep.itens.every((i) => i.tipo === "tecido" && i.alvoId === "id-servidor")).toBe(true);
    expect([rep.criados, rep.complementados, rep.inalterados, rep.pulados, rep.erros]).toEqual([1, 1, 1, 0, 0]);
  });

  it("variantes recusadas pelo servidor chegam em variantesRecusadas", async () => {
    const sb = fakeSbTabelas({}, { respostaRpc: () => ({ data: { acao: "complementado", variantes_recusadas: [{ indice: 1, motivo: "cor repetida" }] } }) });
    const rep = await importar(sb, tecidoDescriptor, [mk("F", { tipo: "criar" })], new Map());
    expect(rep.itens[0].variantesRecusadas).toEqual([{ indiceLinha: 1, motivo: "cor repetida" }]);
  });

  it("erro da RPC vira status 'erro' com o motivo TRADUZIDO", async () => {
    const sb = fakeSbTabelas({}, { respostaRpc: () => ({ error: { code: "42501", message: "integracao_travado: nome" } }) });
    const rep = await importar(sb, tecidoDescriptor, [mk("G", { tipo: "criar" })], new Map());
    expect(rep.itens[0].status).toBe("erro");
    expect(rep.itens[0].motivo).toBeTruthy();
    expect(rep.itens[0].motivo).not.toBe("Erro ao importar.");
    expect(rep.erros).toBe(1);
  });

  it("entidade sem decisão (não passou pela identificação) segue o comportamento de antes (criar)", async () => {
    const chamadas: ChamadaRpc[] = [];
    await importar(fakeSbTabelas({}, { chamadas }), tecidoDescriptor, [mk("H")], new Map());
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].args).toMatchObject({ _artigo_alvo_id: null });
  });

  it("[compat tela antiga] pendência resolvida com 'Sim' complementa o alvo sugerido; 'Não' vira criar_novo", async () => {
    const base = { ...mk("I", { tipo: "pendente", motivo: "x" }), artigoAlvoId: "art-9" };
    expect(decisaoParaEnvio({ ...base, mesmoTecidoConfirmado: true }, tecidoDescriptor)).toEqual({ enviar: true, decisao: { tipo: "complementar", alvoId: "art-9" } });
    expect(decisaoParaEnvio({ ...base, mesmoTecidoConfirmado: false }, tecidoDescriptor)).toEqual({ enviar: true, decisao: { tipo: "criar_novo" } });
    expect(decisaoParaEnvio(base, tecidoDescriptor).enviar).toBe(false);
  });
});

// ───────────────────────────── 6. lookup do padrão da loja ─────────────────────────────
describe("Keywords padrão da loja entra nos lookups", () => {
  it("Produto e Modelo declaram o lookup keywords_padrao (coluna de tenant_config)", () => {
    for (const d of [produtoDescriptor, modeloDescriptor]) {
      expect(d.lookups.find((l) => l.id === "keywords_padrao")).toMatchObject({ table: "tenant_config", tenantConfigCol: "keywords" });
    }
  });
});
