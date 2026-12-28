// Correção 2 do Deploy E: a decisão PURA de criar o cadastro do card comprado ANTES do Salvar (Preço exigido e vazio, sem cadastro) e o aceite do `rev` relido depois da criação.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  dadosDoCadastro, decidirCadastroAntesDoSalvar, faltaPreco, revDepoisDeCriarCadastro, textoCadastroCriadoAgora, TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO,
} from "@/components/planejamento/planejamento-detail/cadastro-antes-do-preco";

const base = {
  origem: "importado", origemSalva: "importado", exigidos: ["preco_venda_preenchido", "ncm_preenchido"], condSalva: { preco_venda_preenchido: false } as Record<string, boolean>,
  gravaGrade: false, grupoId: "g1", categoriaId: "c1", nome: "Camisa", paOn: true, piOn: true, podeEditarPlanejamento: true,
};

describe("decidirCadastroAntesDoSalvar", () => {
  it("Importado com Preço exigido e vazio, grupo e Categoria no rascunho: cria", () => {
    expect(decidirCadastroAntesDoSalvar(base)).toEqual({ acao: "criar", familia: "importado", grupoId: "g1", categoriaId: "c1" });
  });
  it("Produto Acabado (revenda): cria com a família 'acabado' e só precisa do módulo do Produto Acabado", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, origem: "revenda", origemSalva: "revenda", piOn: false })).toEqual({ acao: "criar", familia: "acabado", grupoId: "g1", categoriaId: "c1" });
  });
  it("sem grupo ou sem Categoria no rascunho: só pede a Categoria", () => {
    expect(decidirCadastroAntesDoSalvar({ ...base, categoriaId: null })).toEqual({ acao: "pedir_categoria", familia: "importado" });
    expect(decidirCadastroAntesDoSalvar({ ...base, grupoId: null })).toEqual({ acao: "pedir_categoria", familia: "importado" });
    expect(decidirCadastroAntesDoSalvar({ ...base, grupoId: undefined, categoriaId: undefined })).toEqual({ acao: "pedir_categoria", familia: "importado" });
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

describe("revDepoisDeCriarCadastro (SÓ o incremento esperado para o caso)", () => {
  it("card que JÁ tinha REF: a criação não mexe no card — só o rev IGUAL ao congelado passa", () => {
    expect(revDepoisDeCriarCadastro(1, 1, true)).toBe(1);
    expect(revDepoisDeCriarCadastro(7, 7, true)).toBe(7);
  });
  it("card SEM REF: a criação copia a REF do produto para o card (+1) — só o congelado + 1 passa", () => {
    expect(revDepoisDeCriarCadastro(1, 2, false)).toBe(2);
    expect(revDepoisDeCriarCadastro(7, 8, false)).toBe(8);
  });
  it("OUTRA PESSOA grava no meio: o +1 dela NÃO passa por o incremento da criação (card com REF: +1 ≠ +0; card sem REF: +2 ≠ +1) — vira P0409", () => {
    expect(revDepoisDeCriarCadastro(1, 2, true)).toBeNull(); // só a gravação alheia (+1) num card que já tinha REF
    expect(revDepoisDeCriarCadastro(1, 3, true)).toBeNull();
    expect(revDepoisDeCriarCadastro(1, 3, false)).toBeNull(); // a alheia (+1) + a da criação (+1)
    expect(revDepoisDeCriarCadastro(1, 4, false)).toBeNull();
  });
  it("o rev não pode ficar atrás nem faltar o incremento esperado", () => {
    expect(revDepoisDeCriarCadastro(5, 4, true)).toBeNull();
    expect(revDepoisDeCriarCadastro(5, 4, false)).toBeNull();
    expect(revDepoisDeCriarCadastro(5, 5, false)).toBeNull(); // card sem REF e o rev não subiu: algo estranho, não segue
  });
  it("sem `rev` congelado ou sem leitura: não aceita", () => {
    expect(revDepoisDeCriarCadastro(null, 2, false)).toBeNull();
    expect(revDepoisDeCriarCadastro(1, null, true)).toBeNull();
  });
});

describe("textos e dados", () => {
  it("a dica de Categoria diz o que fazer", () => {
    expect(TEXTO_ESCOLHA_CATEGORIA_PARA_PRECO).toBe("Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar.");
  });
  it("o cadastro criado agora: com o Preço faltando manda digitá-lo; sem ele manda conferir o que falta", () => {
    expect(textoCadastroCriadoAgora("Produto Acabado", true)).toBe("O cadastro do Produto Acabado foi criado. Agora digite o Preço e salve de novo.");
    expect(textoCadastroCriadoAgora("Produto Importado", false)).toBe("O cadastro do Produto Importado foi criado. Confira o que falta e salve de novo.");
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
    expect(codigo).toContain('(eCad as any).etapaFalha = "cadastro"');
    expect(codigo).toContain('e?.etapaFalha === "cadastro"');
    expect(codigo).toContain("if (!refDigitada) delete payload.ref;");
    expect(codigo).toContain("revDepoisDeCriarCadastro(revCongelado, revAgora, criouCadastroAntes.cardTinhaRef)");
    expect(codigo).toContain("compradoTemCadastro(decisao.familia, modeloId)");
  });
});
