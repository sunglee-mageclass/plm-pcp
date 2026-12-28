// Correção 2 do Deploy E: a decisão PURA de criar o cadastro do card comprado ANTES do Salvar (Preço exigido e vazio, sem cadastro) e o aceite do `rev` relido depois da criação.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  conferirCardDepoisDeCriarCadastro, dadosDoCadastro, decidirCadastroAntesDoSalvar, faltaPreco, marcarEtapa, textoCadastroCriadoAgora, textoEscolhaCategoria, textoNadaSalvoPedirCategoria, textoPedirCategoria, TEXTO_CATEGORIA_SEM_GRUPO,
  TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO,
  TEXTO_ESCOLHA_CATEGORIA_SEM_PERMISSAO_PRECO, TEXTO_FALHA_CONFERIR_CADASTRO,
} from "@/components/planejamento/planejamento-detail/cadastro-antes-do-preco";

const base = {
  origem: "importado", origemSalva: "importado", exigidos: ["preco_venda_preenchido", "ncm_preenchido"], condSalva: { preco_venda_preenchido: false } as Record<string, boolean>,
  gravaGrade: false, grupoId: "g1", categoriaId: "c1", categoriaConhecida: true, nome: "Camisa", paOn: true, piOn: true, podeEditarPlanejamento: true,
};

describe("decidirCadastroAntesDoSalvar", () => {
  it("Importado com Preço exigido e vazio, grupo e Categoria no rascunho: cria", () => {
    expect(decidirCadastroAntesDoSalvar(base)).toEqual({ acao: "criar", familia: "importado", grupoId: "g1", categoriaId: "c1" });
  });
  it("Produto Acabado (revenda): cria com a família 'acabado' e só precisa do módulo do Produto Acabado", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, origem: "revenda", origemSalva: "revenda", piOn: false })).toEqual({ acao: "criar", familia: "acabado", grupoId: "g1", categoriaId: "c1" });
  });
  it("sem Categoria no rascunho: só pede a Categoria (motivo sem_categoria)", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, categoriaId: null, grupoId: null })).toEqual({ acao: "pedir_categoria", familia: "importado", motivo: "sem_categoria" });
    expect(decidirCadastroAntesDoSalvar({ ...base, categoriaId: undefined, grupoId: undefined, categoriaConhecida: false })).toEqual({ acao: "pedir_categoria", familia: "importado", motivo: "sem_categoria" });
    expect(decidirCadastroAntesDoSalvar({ ...base, origem: "revenda", origemSalva: "revenda", categoriaId: null, grupoId: null, piOn: false })).toEqual({ acao: "pedir_categoria", familia: "acabado", motivo: "sem_categoria" });
  });
  it("rodada 2 (item 2): Categoria ESCOLHIDA que não tem Grupo: o motivo é sem_grupo (a dica não manda 'escolher a Categoria')", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, grupoId: null })).toEqual({ acao: "pedir_categoria", familia: "importado", motivo: "sem_grupo" });
    expect(decidirCadastroAntesDoSalvar({ ...base, grupoId: undefined })).toEqual({ acao: "pedir_categoria", familia: "importado", motivo: "sem_grupo" });
    expect(decidirCadastroAntesDoSalvar({ ...base, origem: "revenda", origemSalva: "revenda", piOn: false, grupoId: "" })).toEqual({ acao: "pedir_categoria", familia: "acabado", motivo: "sem_grupo" });
  });
  it("Categoria escolhida mas ainda não achada na lista (carregando): não decide — não dá para saber se tem Grupo", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, grupoId: undefined, categoriaConhecida: false }).acao).toBe("nao");
  });
  it("atacado exigido e vazio também conta", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, exigidos: ["preco_atacado_preenchido"], condSalva: {} }).acao).toBe("criar");
  });
  it("Preço já cumprido no card salvo, ou nenhum preço exigido: não muda nada (o Salvar segue na ordem de sempre)", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, condSalva: { preco_venda_preenchido: true } }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, exigidos: ["ncm_preenchido"] }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, exigidos: [] }).acao).toBe("nao");
  });
  it("a prévia não sabe o que o card exige (config/condições ainda carregando): não decide", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, exigidos: null }).acao).toBe("nao");
  });
  it("card interno, ou origem que muda neste Salvar (a salva é outra): não", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, origem: "interno", origemSalva: "interno" }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, origemSalva: "interno" }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, origemSalva: null }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, origemSalva: undefined }).acao).toBe("nao");
  });
  it("sem permissão de editar o Planejamento ou com módulo desligado: não", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, podeEditarPlanejamento: false }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, piOn: false }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, paOn: false }).acao).toBe("nao"); // o Importado confere o Acabado: sem o módulo, indeterminado
    expect(decidirCadastroAntesDoSalvar({ ...base, origem: "revenda", origemSalva: "revenda", paOn: false }).acao).toBe("nao");
  });
  it("o Salvar grava a grade do comprado: o cadastro fica para DEPOIS do núcleo, como sempre", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, gravaGrade: true }).acao).toBe("nao");
  });
  it("Importado sem nome: não (a auto-criação de depois também exige o nome)", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, nome: "  " }).acao).toBe("nao");
    expect(decidirCadastroAntesDoSalvar({ ...base, nome: null }).acao).toBe("nao");
  });
});

describe("conferirCardDepoisDeCriarCadastro (REF do card = REF do produto E o incremento EXATO do caso)", () => {
  const ok = { refCard: "ITI10001727", refProduto: "ITI10001727" };
  it("card que JÁ tinha REF: a criação não mexe no card — só o rev IGUAL ao congelado passa", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 1, cardTinhaRef: true, ...ok })).toBe(1);
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 7, revRelido: 7, cardTinhaRef: true, ...ok })).toBe(7);
  });
  it("card SEM REF: a criação copia a REF do produto para o card (+1) — só o congelado + 1 passa", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 2, cardTinhaRef: false, ...ok })).toBe(2);
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 7, revRelido: 8, cardTinhaRef: false, ...ok })).toBe(8);
  });
  it("OUTRA PESSOA grava no meio: o +1 dela NÃO passa por o incremento da criação (card com REF: +1 ≠ +0; card sem REF: +2 ≠ +1) — vira P0409", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 2, cardTinhaRef: true, ...ok })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 3, cardTinhaRef: true, ...ok })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 3, cardTinhaRef: false, ...ok })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 4, cardTinhaRef: false, ...ok })).toBeNull();
  });
  it("I-1: outra pessoa grava a REF do card entre a leitura e a criação — o rev parece o esperado (+1) mas a REF do card ≠ a do produto: NÃO passa", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 2, cardTinhaRef: false, refCard: "REF-DA-OUTRA", refProduto: "ITI10001727" })).toBeNull();
  });
  it("a REF não foi copiada para o card (travada pela Integração, `enviado_cad`): card sem REF ≠ produto — NÃO passa, mesmo com o rev 'certo'", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 2, cardTinhaRef: false, refCard: null, refProduto: "ITI10001727" })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 2, cardTinhaRef: false, refCard: "  ", refProduto: "ITI10001727" })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 2, cardTinhaRef: false, refCard: "ITI10001727", refProduto: null })).toBeNull();
  });
  it("a comparação da REF ignora espaços nas pontas", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: 2, cardTinhaRef: false, refCard: " ITI1 ", refProduto: "ITI1" })).toBe(2);
  });
  it("o rev não pode ficar atrás nem faltar o incremento esperado", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 5, revRelido: 4, cardTinhaRef: true, ...ok })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 5, revRelido: 4, cardTinhaRef: false, ...ok })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 5, revRelido: 5, cardTinhaRef: false, ...ok })).toBeNull();
  });
  it("sem `rev` congelado ou sem leitura: não aceita", () => {
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: null, revRelido: 2, cardTinhaRef: false, ...ok })).toBeNull();
    expect(conferirCardDepoisDeCriarCadastro({ revCongelado: 1, revRelido: null, cardTinhaRef: true, ...ok })).toBeNull();
  });
});

describe("textos e dados", () => {
  it("a dica de Categoria diz o que fazer", () => {
    expect(TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO).toBe("Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar.");
  });
  it("o cadastro criado agora: com o Preço faltando e a permissão de preço manda digitá-lo; sem ele manda conferir o que falta", () => {
    expect(textoCadastroCriadoAgora("Produto Acabado", true, true)).toBe("O cadastro do Produto Acabado foi criado. Agora digite o Preço e salve de novo.");
    expect(textoCadastroCriadoAgora("Produto Importado", false, true)).toBe("O cadastro do Produto Importado foi criado. Confira o que falta e salve de novo.");
  });
  it("M-2: quem NÃO tem a permissão de Preço não recebe 'digite o Preço': o texto diz que o Preço precisa de quem pode editá-lo (a Categoria também)", () => {
    const sem = textoCadastroCriadoAgora("Produto Acabado", true, false);
    expect(sem).toBe("O cadastro do Produto Acabado foi criado. O Preço precisa de quem pode editá-lo.");
    expect(sem).not.toMatch(/digite/i);
    // o que não é Preço continua igual para quem não tem a permissão
    expect(textoCadastroCriadoAgora("Produto Importado", false, false)).toBe("O cadastro do Produto Importado foi criado. Confira o que falta e salve de novo.");
    expect(textoEscolhaCategoria(true)).toBe(TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO);
    expect(textoEscolhaCategoria(false)).toBe(TEXTO_ESCOLHA_CATEGORIA_SEM_PERMISSAO_PRECO);
    expect(TEXTO_ESCOLHA_CATEGORIA_SEM_PERMISSAO_PRECO).not.toMatch(/gravar o preço/i);
  });
  it("rodada 2 (item 2): Categoria sem Grupo — o texto manda ligar a Categoria a um Grupo, e sem a permissão de Preço acrescenta que o Preço é de quem pode editá-lo", () => {
    expect(TEXTO_CATEGORIA_SEM_GRUPO).toBe("A Categoria escolhida não tem Grupo: ligue-a a um Grupo no cadastro de Categorias para o cadastro do produto ser criado.");
    expect(textoPedirCategoria("sem_grupo", true)).toBe(TEXTO_CATEGORIA_SEM_GRUPO);
    expect(textoPedirCategoria("sem_grupo", false)).toBe(`${TEXTO_CATEGORIA_SEM_GRUPO} O Preço precisa de quem pode editá-lo.`);
    expect(textoPedirCategoria("sem_grupo", true)).not.toMatch(/escolha a Categoria/i);
    // sem Categoria nenhuma: o texto de sempre
    expect(textoPedirCategoria("sem_categoria", true)).toBe(TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO);
    expect(textoPedirCategoria("sem_categoria", false)).toBe(textoEscolhaCategoria(false));
  });
  it("rodada 2 (item 1): PI com Preço digitado e sem como criar o cadastro — 'Nada foi salvo.' + a dica; nunca diz que o card foi salvo", () => {
    const t = textoNadaSalvoPedirCategoria("sem_categoria", true);
    expect(t).toBe("Nada foi salvo. Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar.");
    expect(t).not.toMatch(/foi salvo, mas/i);
    expect(textoNadaSalvoPedirCategoria("sem_grupo", true)).toBe(`Nada foi salvo. ${TEXTO_CATEGORIA_SEM_GRUPO}`);
    expect(textoNadaSalvoPedirCategoria("sem_categoria", false)).toBe("Nada foi salvo. Escolha a Categoria: o cadastro do produto é criado no Salvar. O Preço precisa de quem pode editá-lo.");
  });
  it("M-1: o texto da falha de CONFERÊNCIA não diz 'criar'; marcarEtapa marca o erro e devolve o mesmo", () => {
    expect(TEXTO_FALHA_CONFERIR_CADASTRO).toBe("Não foi possível conferir o cadastro do produto — nada foi salvo. Tente de novo.");
    expect(TEXTO_FALHA_CONFERIR_CADASTRO).not.toMatch(/criar/i);
    const e = new Error("rede");
    expect(marcarEtapa(e, "cadastro-leitura")).toBe(e);
    expect((e as any).etapaFalha).toBe("cadastro-leitura");
    expect(marcarEtapa("texto", "cadastro")).toBe("texto"); // não objeto: devolve como veio
  });
  it("faltaPreco olha só os campos de preço", () => {
    expect(faltaPreco(["ncm_preenchido"])).toBe(false);
    expect(faltaPreco(["ncm_preenchido", "preco_atacado_preenchido"])).toBe(true);
  });
  it("dadosDoCadastro: os mesmos campos da auto-criação, `ref` só quando há", () => {
    const d = { nome: "Camisa", categoria_principal_id: "c1", subcategoria1_id: null, subcategoria2_id: "s2", colecao_id: "col", subcolecao: "", semana: "S3" };
    expect(dadosDoCadastro(d, "g1", null)).toEqual({ nome: "Camisa", grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: "s2", colecao_id: "col", subcolecao: null, semana: "S3" });
    expect(dadosDoCadastro(d, "g1", "R-1")).toMatchObject({ ref: "R-1" });
  });
});

// ── âncoras de fonte: a ORDEM das chamadas no Salvar do Sheet (o que o teste de integração prova no banco, aqui amarrado ao código da tela) ─────────────────────────────────────────────────────────────────────────────
describe("âncoras de fonte — usePlanejamentoSave", () => {
  const fonte = readFileSync(resolve(__dirname, "../../src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts"), "utf8");
  const codigo = fonte.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  it("o cadastro é criado ANTES da prévia dos obrigatórios e do núcleo, e o núcleo (e o caminho de volta) usam o `rev` de DEPOIS da criação", () => {
    const pre = codigo.indexOf("decidirCadastroAntesDoSalvar({");
    const previa = codigo.indexOf("const entradaCom = ");
    const nucleo = codigo.indexOf("retornoNucleo = await salvarCardPlanejamento({");
    expect(pre).toBeGreaterThan(0);
    expect(pre).toBeLessThan(previa);
    expect(previa).toBeLessThan(nucleo);
    expect((codigo.match(/revBase: revBaseSalvar/g) ?? []).length).toBe(2);
    expect(codigo).not.toMatch(/revBase: revCongelado/);
  });
  it("a criação que falha PARA (etapa 'cadastro'), a leitura de conferência lança, e a REF vazia do rascunho não apaga a que o vínculo copiou", () => {
    expect(codigo).toContain('marcarEtapa(eCad, "cadastro")');
    expect(codigo).toContain('e?.etapaFalha === "cadastro"');
    // M-1: a leitura de conferência que falha tem o PRÓPRIO texto (não diz que falhou ao criar)
    expect(codigo).toContain('marcarEtapa(eLer, "cadastro-leitura")');
    expect(codigo).toContain('e?.etapaFalha === "cadastro-leitura"');
    expect(codigo).toContain("TEXTO_FALHA_CONFERIR_CADASTRO");
    // M-2: a dica depende da permissão de preço
    expect(codigo).toContain("const podeDigitarPreco = podeEditarPreco || !!podeEditarPrecoAtacado;");
    // rodada 2: Preço digitado sem como criar o cadastro PARA ANTES do servidor (RecusaEsperadaError com 'Nada foi salvo'), antes de a prévia e o núcleo rodarem
    const para = codigo.indexOf("if (pararSemCategoria) throw new RecusaEsperadaError(pararSemCategoria);");
    expect(para).toBeGreaterThan(codigo.indexOf("decidirCadastroAntesDoSalvar({"));
    expect(para).toBeLessThan(codigo.indexOf("const entradaCom = "));
    expect(codigo).toContain("if (montagemPreco.preco) pararSemCategoria = textoNadaSalvoPedirCategoria(decisao.motivo, podeDigitarPreco);");
    expect(codigo).toContain("categoriaConhecida: !!cat");
    expect(codigo).toContain("if (!refDigitada) delete payload.ref;");
    expect(codigo).toContain("conferirCardDepoisDeCriarCadastro({ revCongelado, revRelido: relido.rev, cardTinhaRef: criouCadastroAntes.cardTinhaRef, refCard: relido.refCard, refProduto: relido.refProduto })");
    expect(codigo).toContain("lerCardEProdutoDepoisDeCriar(decisao.familia, modeloId)");
    expect(codigo).toContain("compradoTemCadastro(decisao.familia, modeloId)");
  });
});
