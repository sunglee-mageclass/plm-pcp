// Hierarquia de foto — T4: Produto Acabado / Importado (card, Sheet, picker) e as OCs deles (+ o bucket errado da OC de Produto Importado).
// Regra (`src/lib/foto-principal.ts`): a `foto_url` do PRÓPRIO produto vence; sem ela (vazia ou LEGADA em oc-tecido) cai na hierarquia do card espelho
// (modelo > croqui > desenho técnico > referência). O espelho (`espelhoFoto`) é SÓ LEITURA: fora do `chaveDirty` e fora do payload de salvar.
// Este arquivo = puros + asserções de fonte (o render mora em `foto-hierarquia-produto-oc-render.test.ts`).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fontesDeProduto } from "@/lib/foto-principal";
import { chaveDirty as chavePA, montarDadosProduto, type ProdutoDraft } from "@/components/produto-acabado/shared";
import { chaveDirty as chavePI, montarPayload, emptyDraft } from "@/components/produto-importado/shared";
import { itemDeRow as itemPa, itemDoProduto as itemDoProdutoPa } from "@/components/oc-p-acabado/itens";
import { itemDeRow as itemImp } from "@/components/oc-p-importado/itens";

const ler = (p: string) => readFileSync(p, "utf8");
/**
 * O embed `produto:<tabela>_id(ref, foto_url, …, modelo:modelo_id(<as 4 colunas de foto>, …` — com o `modelo` DENTRO dos parênteses do produto.
 * O miolo `(?:[^()]|\([^()]*\))*` anda por caracteres soltos e por UM nível de parênteses fechado (o `variantes:…(…)` da grade do produto); um `)` solto, que fecharia o embed do produto,
 * não passa — então um `modelo:modelo_id(` já FORA do produto (`produto:…(ref, foto_url), modelo:modelo_id(…`) não casa.
 */
const embedProdutoComModelo = (idDoProduto: string) =>
  new RegExp(`produto:${idDoProduto}\\(ref, foto_url, (?:[^()]|\\([^()]*\\))*modelo:modelo_id\\(fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia,`);
const LEGADO_PA = "11111111-2222-3333-4444-555555555555/produto-acabado/1700000000-foto.jpg";
const LEGADO_PI = "11111111-2222-3333-4444-555555555555/produto-importado/1700000000-foto.jpg";

function draftPA(over: Partial<ProdutoDraft> = {}): ProdutoDraft {
  return {
    id: "p1", rev: 1, nome: "Blusa", ref: "REF1", grupo_id: "g1", categoria_id: "c1",
    subcategoria1_id: null, subcategoria2_id: null, colecao_id: "col1", subcolecao: null, semana: null,
    empresa_id: null, representante_id: null, ref_fornecedor: "", composicao: "",
    grade_proporcao: {}, qtd_total: 0, valor_unitario: 0, desconto_pct: 0, insumos_total: 0,
    markup_atacado: null, markup_varejo: null, preco_atacado_fixo: null, preco_varejo_fixo: null,
    foto_url: null, modelo_id: "m1", mix_id: null, variantes: [],
    tamanho_tipo: "letra", tamanho_tipo_base: "letra", modeloSkusCount: 0,
    modeloPrecoVenda: null, modeloPrecoAtacado: null, modeloLinhaId: null,
    espelhoFoto: null, oc: null,
    ...over,
  } as ProdutoDraft;
}

describe("PA — a foto do produto = fontesDeProduto(foto_url, espelhoFoto) (card, thumb da distribuição)", () => {
  it("foto_url null + espelho só com croqui = o croqui; com foto_url própria = a própria", () => {
    const d = draftPA({ espelhoFoto: { croqui_url: "c.jpg" } });
    expect(fontesDeProduto(d.foto_url, d.espelhoFoto)).toBe("c.jpg");
    const p = draftPA({ foto_url: "propria.jpg", espelhoFoto: { croqui_url: "c.jpg", fotos_modelo: ["m.jpg"] } });
    expect(fontesDeProduto(p.foto_url, p.espelhoFoto)).toBe("propria.jpg");
  });
  it("ordem do espelho: modelo > croqui > desenho técnico > referência (a ordem antiga do card, desenho antes de croqui, acabou)", () => {
    const e = { fotos_modelo: [], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] };
    const d = draftPA({ espelhoFoto: e });
    expect(fontesDeProduto(d.foto_url, d.espelhoFoto)).toBe("c.jpg");
    expect(fontesDeProduto(null, { ...e, croqui_url: null })).toBe("d.jpg");
    expect(fontesDeProduto(null, { ...e, croqui_url: null, desenho_tecnico_url: "" })).toBe("r.jpg");
  });
  it("[RF-4] sem espelho e sem foto_url (ou só espaços) = null (placeholder)", () => {
    expect(fontesDeProduto(draftPA().foto_url, draftPA().espelhoFoto)).toBeNull();
    expect(fontesDeProduto("  ", draftPA({ espelhoFoto: null }).espelhoFoto)).toBeNull();
  });
  it("foto_url LEGADA (bucket oc-tecido) = ausente: cai no espelho; sem espelho = null", () => {
    expect(fontesDeProduto(LEGADO_PA, { croqui_url: "c.jpg" })).toBe("c.jpg");
    expect(fontesDeProduto(LEGADO_PA, null)).toBeNull();
  });
});

describe("PA — espelhoFoto é SÓ LEITURA: fora do chaveDirty e fora do payload de salvar", () => {
  const COM = draftPA({ espelhoFoto: { fotos_modelo: ["m.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] } });
  const SEM = draftPA({ espelhoFoto: null });
  it("chaveDirty não muda (a foto do espelho mudar por outra pessoa NÃO acende 'não salvo')", () => {
    expect(JSON.stringify(chavePA(COM))).toBe(JSON.stringify(chavePA(SEM)));
    expect(Object.keys(chavePA(COM))).not.toContain("espelhoFoto");
  });
  it("montarDadosProduto não leva o espelho (nenhuma coluna de foto do modelo viaja no _dados)", () => {
    const dados = montarDadosProduto(COM);
    expect(Object.keys(dados)).not.toContain("espelhoFoto");
    expect(JSON.stringify(dados)).not.toMatch(/croqui|desenho_tecnico|fotos_referencia|fotos_modelo/);
  });
});

describe("PI — espelhoFoto é SÓ LEITURA: fora do chaveDirty e fora do payload de salvar", () => {
  const base = { ...emptyDraft("col1", null), id: "i1", modelo_id: "m1", nome: "Vestido" };
  const COM = { ...base, espelhoFoto: { fotos_modelo: ["m.jpg"], croqui_url: "c.jpg", desenho_tecnico_url: "d.jpg", fotos_referencia: ["r.jpg"] } };
  it("emptyDraft nasce sem espelho (null)", () => {
    expect(emptyDraft("col1", null).espelhoFoto).toBeNull();
  });
  it("chaveDirty não muda e o payload não leva o espelho", () => {
    expect(JSON.stringify(chavePI(COM))).toBe(JSON.stringify(chavePI(base)));
    expect(Object.keys(chavePI(COM))).not.toContain("espelhoFoto");
    expect(JSON.stringify(montarPayload(COM))).not.toMatch(/espelhoFoto|croqui|desenho_tecnico|fotos_referencia|fotos_modelo/);
  });
  it("foto do card: foto_url própria vence; null/legada (produto-importado/) cai no espelho; sem espelho = null [RF-4]", () => {
    expect(fontesDeProduto("propria.jpg", COM.espelhoFoto)).toBe("propria.jpg");
    expect(fontesDeProduto(null, { croqui_url: "c.jpg" })).toBe("c.jpg");
    expect(fontesDeProduto(LEGADO_PI, { croqui_url: "c.jpg" })).toBe("c.jpg");
    expect(fontesDeProduto(null, null)).toBeNull();
  });
});

describe("OC de PA — fotoPath do item = fontesDeProduto(produto.foto_url, produto.modelo) [RF-4]", () => {
  const row = (produto: unknown) => ({ id: "i1", ordem: 1, produto_acabado_id: "p1", nome_produto: "Blusa", produto });
  it("sem foto_url e com croqui no modelo: o croqui (antes só olhava fotos_modelo[0] e mostrava placeholder)", () => {
    expect(itemPa(row({ ref: "R", foto_url: null, modelo: { croqui_url: "croqui.jpg" } })).fotoPath).toBe("croqui.jpg");
  });
  it("foto_url própria vence a do modelo", () => {
    expect(itemPa(row({ ref: "R", foto_url: "propria.jpg", modelo: { fotos_modelo: ["m.jpg"] } })).fotoPath).toBe("propria.jpg");
  });
  it("só fotos_modelo (o caso que já funcionava) continua igual", () => {
    expect(itemPa(row({ ref: "R", modelo: { fotos_modelo: ["a.jpg"] } })).fotoPath).toBe("a.jpg");
  });
  it("foto_url legada (produto-acabado/) cai no modelo; sem nada = null; sem produto vinculado (avulso) = null", () => {
    expect(itemPa(row({ ref: "R", foto_url: LEGADO_PA, modelo: { desenho_tecnico_url: "d.jpg" } })).fotoPath).toBe("d.jpg");
    expect(itemPa(row({ ref: "R", foto_url: null, modelo: null })).fotoPath).toBeNull();
    expect(itemPa(row({ ref: "R", foto_url: "  ", modelo: {} })).fotoPath).toBeNull();
    expect(itemPa({ id: "i2", ordem: 2, nome_produto: "Avulso" }).fotoPath).toBeNull();
  });
  it("o item PENDENTE do picker leva o fotoPath do produto escolhido (já resolvido pela hierarquia)", () => {
    const p = { id: "p1", nome: "Blusa", ref: "R", grupo_id: null, categoria_id: null, subcategoria1_id: null, subcategoria2_id: null, empresa_id: null, representante_id: null, ref_fornecedor: null, composicao: null, grade_proporcao: {}, qtd_total: 1, valor_unitario: 1, desconto_pct: 0, variantes: [], fotoPath: "croqui.jpg" };
    expect(itemDoProdutoPa(p as any).fotoPath).toBe("croqui.jpg");
  });
});

describe("OC de PI — fotoPath do item = fontesDeProduto(produto.foto_url, produto.modelo) [RF-4, F10]", () => {
  const row = (produto: unknown) => ({ id: "i1", ordem: 1, produto_importado_id: "p1", nome_produto: "Vestido", produto });
  it("sem foto_url e com croqui no modelo: o croqui", () => {
    expect(itemImp(row({ ref: "R", foto_url: null, modelo: { croqui_url: "croqui.jpg" } })).fotoPath).toBe("croqui.jpg");
  });
  it("foto_url própria (bucket modelos) vence; só ela, sem modelo, também vale", () => {
    expect(itemImp(row({ ref: "R", foto_url: "a.jpg", modelo: { fotos_modelo: ["m.jpg"] } })).fotoPath).toBe("a.jpg");
    expect(itemImp(row({ ref: "R", foto_url: "a.jpg" })).fotoPath).toBe("a.jpg");
  });
  it("foto_url legada (produto-importado/, oc-tecido) cai no modelo; sem modelo = null (placeholder, não uma URL que não assina)", () => {
    expect(itemImp(row({ ref: "R", foto_url: LEGADO_PI, modelo: { fotos_referencia: ["r.jpg"] } })).fotoPath).toBe("r.jpg");
    expect(itemImp(row({ ref: "R", foto_url: LEGADO_PI, modelo: null })).fotoPath).toBeNull();
    expect(itemImp(row({ ref: "R", foto_url: null })).fotoPath).toBeNull();
  });
});

describe("Fonte — o que não dá para renderizar: embeds com as 4 colunas, mapeamento do espelho, anti-regressão", () => {
  it("PA Sheet: embed do modelo traz fotos_referencia e o draft leva espelhoFoto = espelhoFotoDoModelo(row.modelo) (sem modeloThumbFontes)", () => {
    const s = ler("src/components/produto-acabado/ProdutoAcabadoSheet.tsx");
    expect(s).toMatch(/modelo:modelo_id\([^)]*fotos_modelo[^)]*croqui_url[^)]*fotos_referencia/s);
    expect(s).toMatch(/espelhoFoto: espelhoFotoDoModelo\(row\.modelo\)/);
    expect(s).not.toContain("modeloThumbFontes");
    // anexar a foto muda `modelos.fotos_modelo` (gatilho de sincronia): o espelho muda no refetch e NÃO é "outra pessoa mudou" (aviso de colab) — mesma casa do espelho do kanban
    expect(s).toMatch(/const CAMPOS_ESPELHO_SO_LEITURA[^;]*"espelhoFoto"/s);
  });
  it("PI Sheet: embed do modelo ganha as 4 colunas e o draft leva espelhoFoto; o espelho NÃO está no conjunto do kanban nem no diff (chaveDirty)", () => {
    const s = ler("src/components/produto-importado/ProdutoImportadoSheet.tsx");
    for (const col of ["fotos_modelo", "croqui_url", "desenho_tecnico_url", "fotos_referencia"]) {
      expect(s, col).toMatch(new RegExp(`"modelo:modelo_id\\([^"]*${col}`));
    }
    expect(s).toMatch(/espelhoFoto: espelhoFotoDoModelo\(r\.modelo\)/);
    expect(s).toMatch(/const CAMPOS_ESPELHO_SO_LEITURA[^;]*"espelhoFoto"/s); // fora do aviso de colab: anexar a foto muda o espelho pelo gatilho de sincronia
  });
  it("PA card: thumb da distribuição e imagem do cabeçalho pela hierarquia; a trava da Integração nos botões de anexar/remover NÃO mudou", () => {
    const s = ler("src/components/produto-acabado/ProdutoCard.tsx");
    expect(s).toMatch(/fontesDeProduto\(produto\.foto_url, produto\.espelhoFoto\)/);
    expect(s).not.toContain("modeloThumbFontes");
    expect(s).toContain('travaIntegracao.has("fotos_modelo")');
    expect((s.match(/travaIntegracao\.has\("fotos_modelo"\)/g) ?? []).length).toBe(3); // Trocar, Remover, Anexar
  });
  it("PI card: thumb da distribuição e imagem do cabeçalho pela hierarquia; a trava da Integração nos botões NÃO mudou", () => {
    const s = ler("src/components/produto-importado/ProdutoImportadoCard.tsx");
    expect(s).toMatch(/fontesDeProduto\(draft\.foto_url, draft\.espelhoFoto\)/);
    expect(s).not.toMatch(/thumbPath: draft\.foto_url \?\? null/);
    expect((s.match(/travaIntegracao\.has\("fotos_modelo"\)/g) ?? []).length).toBe(3);
  });
  it("OC de PA: os 2 embeds (tela da OC e picker) pedem foto_url + as 4 colunas do modelo", () => {
    const q = ler("src/components/oc-p-acabado/queries.ts");
    const pk = ler("src/components/oc-p-acabado/ProdutoAcabadoPicker.tsx");
    for (const s of [q, pk]) {
      expect(s).toMatch(/foto_url/);
      for (const col of ["fotos_modelo", "croqui_url", "desenho_tecnico_url", "fotos_referencia"]) expect(s, col).toContain(col);
    }
    // E2 (Task 12): entre a `foto_url` e o `modelo` o embed passou a trazer a grade do produto (qtd_total, proporção, cores); o que este teste mede segue igual: `ref, foto_url` primeiro e o `modelo` com as 4 colunas de foto, DENTRO do embed do produto.
    expect(q).toMatch(embedProdutoComModelo("produto_acabado_id"));
    // o ponteiro do cabeçalho continua fora (r13-sem-ponteiro-cabecalho): nenhum embed a partir do produto para a OC
    expect(q + pk).not.toMatch(/ocs:ocs_p_acabado\(/);
  });
  it("OC de PI: embed da tela da OC traz foto_url + as 4 colunas do modelo; o picker também (e lê o produto + o modelo)", () => {
    const q = ler("src/components/oc-p-importado/queries.ts");
    const pk = ler("src/components/oc-p-importado/ProdutoImportadoPicker.tsx");
    expect(q).toMatch(embedProdutoComModelo("produto_importado_id"));
    for (const s of [q, pk]) for (const col of ["fotos_modelo", "croqui_url", "desenho_tecnico_url", "fotos_referencia"]) expect(s, col).toContain(col);
    expect(pk).toMatch(/modelo:modelo_id\(/);
    expect(q + pk).not.toMatch(/ocs:ocs_importado\(/);
  });
  it("as 4 Thumb das OCs/pickers leem o bucket modelos (sem sobrar `oc-tecido` nas fotos de produto) e nenhuma escolhe foto à mão", () => {
    for (const f of [
      "src/components/oc-p-acabado/OcPaDialog.tsx", "src/components/oc-p-acabado/ProdutoAcabadoPicker.tsx",
      "src/components/oc-p-importado/OcImpDialog.tsx", "src/components/oc-p-importado/ProdutoImportadoPicker.tsx",
    ]) {
      const s = ler(f);
      expect(s, f).not.toContain('"oc-tecido"');
      expect(s, f).not.toMatch(/fotos_modelo\?\.\[0\]|\.foto_url \?\? null/);
    }
  });
});
