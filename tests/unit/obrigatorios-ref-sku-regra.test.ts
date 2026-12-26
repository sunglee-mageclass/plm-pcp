/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 15: o espelho TS da 999600.
 *  • a coluna da REF em `colunasEfetivas` (fixture `ref_sku`, os MESMOS casos que `tests/integration/obrig-inicio-paridade.test.ts` roda no banco);
 *  • as 2 derivadas (REF / SKU e Preço de custo) fora do veredito do Salvar, e as 4 da Integração "calculadas no servidor" nas prévias (Regra 12);
 *  • o selo "Integração" do catálogo preso aos campos que a Integração exige (`src/lib/integracao/campos.ts`).
 */
import { describe, it, expect } from "vitest";
import { casosRefSku, fluxoDoCaso, linhaDoCaso } from "../fixtures/ref-sku-casos";
import { CAMPOS as CAMPOS_INTEGRACAO } from "@/lib/integracao/campos";
import { OBRIG_CALCULADAS_NO_SERVIDOR, OBRIG_CAMPOS, OBRIG_DERIVADAS, rotuloObrigComOrigem } from "@/lib/obrigatorios/catalogo";
import { linhasObrig } from "@/lib/obrigatorios/config-tela";
import { colunasEfetivas, exigidosNaPosicao, lerObrigConfig, veredito } from "@/lib/obrigatorios/regra";
import { previaProduto } from "@/lib/obrigatorios/previa-produto";
import { previaMassa } from "@/lib/obrigatorios/previa-massa";
import { condicoesDepois, faltamNoRascunho, type EntradaPrevisao } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";

const casos = casosRefSku;

describe("REF / SKU só vale a partir da coluna da REF — `colunasEfetivas` ≡ `_obrig_colunas_efetivas` (999600)", () => {
  it("a fixture tem os casos", () => expect(casos().length).toBeGreaterThanOrEqual(15));
  for (const c of casos()) {
    it(`fixture ref_sku: ${c.nome}`, () => {
      const cfg = lerObrigConfig(linhaDoCaso(c), c.permitidos);
      expect(colunasEfetivas(cfg, c.comprado ? "comprado" : "proprio", fluxoDoCaso(c))).toEqual(c.efetivas);
    });
  }

  it("sem a leitura do quadro (config montada à mão ou linha sem `status_kanban`) REF / SKU é omitido: a tela nunca é mais apertada que o banco", () => {
    const cfg = lerObrigConfig({ obrig_colunas: { proprio: { ref_sku_definidos: "a", ncm_preenchido: "a" }, comprado: {} } }, ["ref_sku_definidos", "ncm_preenchido"]);
    expect(cfg.ref).toBeUndefined();
    expect(colunasEfetivas(cfg, "proprio", ["a", "b", "aprovado"])).toEqual({ ncm_preenchido: "a" });
  });
  it("quadro nulo na linha = o quadro padrão do sistema (como o banco), onde `aprovado` é a última coluna", () => {
    const cfg = lerObrigConfig({ obrig_colunas: { proprio: { ref_sku_definidos: "em_modelagem" }, comprado: {} }, status_kanban: null, ref_exibir_status: null }, ["ref_sku_definidos"]);
    expect(colunasEfetivas(cfg, "proprio", ["em_modelagem", "stand_by", "reprovado", "aprovado"])).toEqual({ ref_sku_definidos: "aprovado" });
  });
  it("`exigidosNaPosicao` usa a coluna da REF: o card antes dela não é cobrado por REF / SKU; na coluna dela, é", () => {
    const c = casos().find((x) => x.nome === "ref_depois_da_coluna_escolhida_vale_a_da_ref")!;
    const cfg = lerObrigConfig(linhaDoCaso(c), c.permitidos);
    expect(exigidosNaPosicao(cfg, "proprio", fluxoDoCaso(c), "b")).toEqual(["ncm_preenchido"]);
    expect(exigidosNaPosicao(cfg, "proprio", fluxoDoCaso(c), "c")).toEqual(["ncm_preenchido", "ref_sku_definidos"]);
  });
});

describe("as 2 derivadas (REF / SKU, Preço de custo) não impedem o Salvar (≡ `_obrig_veredito` da 999600)", () => {
  it("as 2 são derivadas e as 4 da Integração são calculadas no servidor", () => {
    expect([...OBRIG_DERIVADAS]).toEqual(["ref_sku_definidos", "preco_custo_calculado"]);
    expect([...OBRIG_CALCULADAS_NO_SERVIDOR]).toEqual(["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"]);
  });
  it("veredito: vazia ou não, a derivada sai; Cor base e Cor apelido seguem contando", () => {
    expect(veredito(["ref_sku_definidos", "preco_custo_calculado"], {}, ["col:ncm"], true)).toEqual([]);
    expect(veredito(["ref_sku_definidos", "preco_custo_calculado", "ncm_preenchido"], {}, ["col:nome"], false)).toEqual(["ncm_preenchido"]);
    expect(veredito(["cor_base_definida", "cor_apelido_definida"], {}, ["col:nome"], true)).toEqual(["cor_base_definida", "cor_apelido_definida"]);
  });
  it("a prévia do Salvar do Produto Acabado ignora as 2 derivadas e conta como cumprida a Cor mexida neste Salvar (o servidor calcula)", () => {
    const base = { tipo: "pa" as const, cond: {}, rascunho: { nome: "x" }, base: { nome: "y" }, variantesMudaram: false };
    expect(previaProduto({ ...base, exigidos: ["ref_sku_definidos", "preco_custo_calculado"] })).toEqual([]);
    // variantes mexidas: a Cor base / apelido são do servidor → cumpridas; o outro exigido (NCM, do card) recusa só porque a unidade mexida não é dele
    expect(previaProduto({ ...base, exigidos: ["cor_base_definida"], variantesMudaram: true })).toEqual([]);
    // Cor apelido, com a `cond` SALVA falsa e as variantes mexidas: só passa porque a prévia a conta como cumprida (sem unidade mexida o veredito já passaria no passo 2, por qualquer motivo)
    const semMudar = { rascunho: { nome: "x" }, base: { nome: "x" } };
    expect(previaProduto({ ...base, ...semMudar, exigidos: ["cor_apelido_definida"], cond: { cor_apelido_definida: false }, variantesMudaram: true })).toEqual([]);
    // controles: o MESMO cenário recusa quando a unidade mexida (as variantes) não é da condição exigida (NCM), e recusa a Cor apelido quando nada a cumpre (variantes mexidas, mas a prévia não a calcula por outra via)
    expect(previaProduto({ ...base, ...semMudar, exigidos: ["ncm_preenchido"], cond: { ncm_preenchido: false }, variantesMudaram: true })).toEqual(["ncm_preenchido"]);
    expect(veredito(["cor_apelido_definida"], { cor_apelido_definida: false }, ["tab:produto_acabado_variantes"], true)).toEqual(["cor_apelido_definida"]);
    // sem unidade mexida vale a `cond` salva (o banco decide): nada a recusar
    expect(previaProduto({ ...base, ...semMudar, exigidos: ["cor_apelido_definida"], cond: { cor_apelido_definida: false }, variantesMudaram: false })).toEqual([]);
  });
  it("a prévia do Editar em massa ignora as 2 derivadas", () => {
    const r = previaMassa({
      cards: [{ id: "1", nome: "A", ref: null, origem: "interno", statusGate: "a", cond: { ref_sku_definidos: false, preco_custo_calculado: false, categoria_definida: true }, atual: { categoria_principal_id: "x" } }],
      patchPorCard: () => ({ categoria_principal_id: "y" }),
      cfg: lerObrigConfig({ obrig_colunas: { inicio: { proprio: "a" } } }, ["ref_sku_definidos", "preco_custo_calculado"]),
      ordem: () => ["a", "b"],
    } as never);
    expect(r).toEqual([]);
  });
  it("o aviso fixo do Sheet (`faltamNoRascunho`) nunca lista as 2 derivadas; a Cor base salva como falsa continua listada", () => {
    const e = { exigidos: ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida"], condSalva: { ref_sku_definidos: false, preco_custo_calculado: false, cor_base_definida: false }, header: {}, base: {}, blocos: { tecidos: false, aviamentos: false, insumos: false, grade: false, colaboradores: false, mo: false }, rascunho: { aviamentos: 0, insumos: 0, tecidosComCor: 0, gradeTotal: 0, modelistas: 0, piloteiros: 0, moComValor: 0 }, comprado: false } as unknown as EntradaPrevisao;
    expect(faltamNoRascunho(e)).toEqual(["cor_base_definida"]);
    // mexeu na grade (unidade de Cor base): o servidor decide; a tela conta como cumprida
    expect(condicoesDepois({ ...e, blocos: { ...e.blocos, grade: true } }).cor_base_definida).toBe(true);
  });
});

describe("selo Integração e rótulos do catálogo", () => {
  /** Campo da Integração (`CAMPOS`, `obrigatorio: true`) → a linha do catálogo dos obrigatórios que o cobre. */
  const EQUIVALENTE: Record<string, string> = {
    ref_sku: "ref_sku_definidos", preco_anterior: "preco_anterior_preenchido", preco_venda: "preco_venda_preenchido", peso: "peso_preenchido", ncm: "ncm_preenchido",
    preco_custo: "preco_custo_calculado", cor_base: "cor_base_definida", tamanho: "grade_preenchida", titulo: "titulo_pagina_preenchido", descricao: "descricao_produto_preenchida",
    keywords: "keywords_preenchidas", metatag: "descricao_produto_preenchida", comprimento: "dimensoes_preenchidas", largura: "dimensoes_preenchidas", altura: "dimensoes_preenchidas",
    foto: "anexo_modelo",
  };
  /** Obrigatórios da Integração SEM linha com selo: o card sempre exige o Nome; a Integração não confere o apelido (a linha existe, sem selo). */
  const SEM_SELO: Record<string, string> = { nome: "o card sempre exige o Nome", cor_apelido: "a Integração não confere o apelido" };

  it("todo campo obrigatório da Integração tem uma linha com selo, ou está na lista dos que não levam", () => {
    const obrigatorios = CAMPOS_INTEGRACAO.filter((c) => c.obrigatorio).map((c) => c.key as string);
    for (const k of obrigatorios) expect(Object.hasOwn(EQUIVALENTE, k) || Object.hasOwn(SEM_SELO, k), `a Integração exige "${k}" e o catálogo não sabe`).toBe(true);
    for (const k of Object.keys(EQUIVALENTE)) expect(obrigatorios, `"${k}" deixou de ser obrigatório na Integração`).toContain(k);
    for (const k of Object.keys(SEM_SELO)) expect(obrigatorios).toContain(k);
  });
  it("o selo está exatamente nas linhas que cobrem um campo da Integração (13 linhas) e a Cor apelido NÃO leva", () => {
    const comSelo = OBRIG_CAMPOS.filter((c) => c.integracao).map((c) => c.key).sort();
    expect(comSelo).toEqual([...new Set(Object.values(EQUIVALENTE))].sort());
    expect(comSelo).toHaveLength(13);
    expect(OBRIG_CAMPOS.find((c) => c.key === "cor_apelido_definida")?.integracao).toBeUndefined();
  });
  it("os avisos curtos das 4 (textos do dono)", () => {
    const aviso = (k: string) => OBRIG_CAMPOS.find((c) => c.key === k)?.aviso;
    expect(aviso("ref_sku_definidos")).toBe("Igual à Integração: REF, SKU de cada cor e tamanho, SKU atualizado e “Tamanho em”. Vale a partir da coluna em que a REF nasce. Card com SKU desatualizado salva, mas não sai da coluna até alguém clicar Regerar e salvar.");
    expect(aviso("preco_custo_calculado")).toBe("Confere o custo previsto. Depois do corte, a Integração usa o custo real. Não impede o Salvar; impede sair da coluna sem custo previsto.");
    expect(aviso("cor_base_definida")).toBe("Vem do cadastro do tecido (produto interno) ou das variantes do produto (comprado).");
    expect(aviso("cor_apelido_definida")).toBe("Vem do cadastro do tecido (produto interno) ou das variantes do produto (comprado). A Integração não exige o apelido.");
  });
  it("o rótulo das cores diz onde preencher conforme a origem; sem a origem, o rótulo de sempre", () => {
    expect(rotuloObrigComOrigem("cor_base_definida", false)).toBe("Cor base (no cadastro do tecido)");
    expect(rotuloObrigComOrigem("cor_apelido_definida", true)).toBe("Cor apelido (nas variantes do produto)");
    expect(rotuloObrigComOrigem("cor_base_definida", null)).toBe("Cor base");
    expect(rotuloObrigComOrigem("ncm_preenchido", true)).toBe("NCM");
    expect(rotuloObrigComOrigem("ref_sku_definidos", false)).toBe("REF / SKU");
  });
});

describe("o grupo dos 4 campos da Integração na Config da Loja (escolha explícita: todos em Planejamento)", () => {
  it("cada um dos 4 está na tabela e cai em Planejamento; os que já existiam seguem o módulo da condição", async () => {
    const { GRUPO_DAS_DA_INTEGRACAO, grupoDoCampo } = await import("@/lib/obrigatorios/config-tela");
    expect(Object.keys(GRUPO_DAS_DA_INTEGRACAO).sort()).toEqual([...OBRIG_CALCULADAS_NO_SERVIDOR].sort());
    for (const k of OBRIG_CALCULADAS_NO_SERVIDOR) expect(grupoDoCampo(k), k).toBe("Planejamento");
    expect(grupoDoCampo("modelista_definido")).toBe("Desenvolvimento");
    expect(grupoDoCampo("ncm_preenchido")).toBe("Planejamento");
  });
});

describe("REF / SKU no nível 2: aviso 'Vale a partir da coluna da REF (X)' quando a coluna escolhida vem antes dela", () => {
  const board = ["a", "b", "c", "d"].map((k) => ({ key: k, label: k.toUpperCase() }));
  const args = (colunas: { proprio: Record<string, string>; comprado: Record<string, string>; inicio?: { proprio?: string; comprado?: string } }, refExibirStatus: string | null = "c") => ({
    permitidos: ["ref_sku_definidos", "ncm_preenchido"], colunas, fluxoProprio: board, fluxoComprado: board,
    refDaLoja: { statusKanban: board.map(({ key, label }) => ({ key, label })), refExibirStatus },
  });
  const linhaRef = (a: ReturnType<typeof args>) => linhasObrig(a).find((l) => l.key === "ref_sku_definidos")!;

  it("coluna PRÓPRIA antes da REF: avisa com o rótulo da coluna da REF, por fluxo", () => {
    const l = linhaRef(args({ proprio: { ref_sku_definidos: "a" }, comprado: {} }));
    expect(l.avisoRef).toEqual({ proprio: "Vale a partir da coluna da REF (C)" });
  });
  it("segue o kanban com o ponto de partida antes da REF: avisa nos dois fluxos", () => {
    const l = linhaRef(args({ proprio: {}, comprado: {}, inicio: { proprio: "b", comprado: "a" } }));
    expect(l.avisoRef).toEqual({ proprio: "Vale a partir da coluna da REF (C)", comprado: "Vale a partir da coluna da REF (C)" });
  });
  it("coluna na REF ou depois dela, sem coluna escolhida, coluna que sumiu ou sem a leitura do quadro: não avisa", () => {
    expect(linhaRef(args({ proprio: { ref_sku_definidos: "c" }, comprado: { ref_sku_definidos: "d" } })).avisoRef).toBeUndefined();
    expect(linhaRef(args({ proprio: {}, comprado: {} })).avisoRef).toBeUndefined();
    expect(linhaRef(args({ proprio: { ref_sku_definidos: "sumiu" }, comprado: {} })).avisoRef).toBeUndefined();
    const { refDaLoja: _ignorado, ...semQuadro } = args({ proprio: { ref_sku_definidos: "a" }, comprado: {} });
    expect(linhaRef(semQuadro as ReturnType<typeof args>).avisoRef).toBeUndefined();
  });
  it("a REF sem etapa configurada nasce em 'aprovado' (como o banco); só a linha do REF / SKU leva o aviso", () => {
    const comAprovado = ["a", "aprovado", "z"].map((k) => ({ key: k, label: k }));
    const l = linhasObrig({
      permitidos: ["ref_sku_definidos", "ncm_preenchido"], colunas: { proprio: { ref_sku_definidos: "a", ncm_preenchido: "a" }, comprado: {} }, fluxoProprio: comAprovado, fluxoComprado: null,
      refDaLoja: { statusKanban: comAprovado, refExibirStatus: null },
    });
    expect(l.find((x) => x.key === "ref_sku_definidos")?.avisoRef).toEqual({ proprio: "Vale a partir da coluna da REF (aprovado)" });
    expect(l.find((x) => x.key === "ncm_preenchido")?.avisoRef).toBeUndefined();
  });
});
