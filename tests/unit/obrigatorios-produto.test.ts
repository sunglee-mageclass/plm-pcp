/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II) — a prévia do Salvar do Produto Acabado / Importado e a M.O. dos cartões. Puro: nenhum teste toca o banco.
 * A regra de ouro da prévia: NUNCA mais apertada que o banco (na dúvida devolve `[]`).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { mensagemErro } from "@/lib/erro-mensagem";
import {
  ehProdutoFaltamObrigatorios, faltasDaRecusaDoProduto, textoFalhaSalvarAntesDoPedido, linhasDoAvisoProduto, previaProduto, ProdutoFaltamObrigatoriosError, separarFaltas, textoMoRecusada,
  textoProdutoBloqueado, unidadesDoProduto, variantesMudaram, type TipoProduto,
} from "@/lib/obrigatorios/previa-produto";

const prev = (
  tipo: TipoProduto, exigidos: string[], cond: Record<string, boolean>, rascunho: Record<string, unknown>, base: Record<string, unknown>, variantes = false,
) => previaProduto({ tipo, exigidos, cond, rascunho, base, variantesMudaram: variantes });

const erroBanco = (message: string, code = "P0001") => ({ code, message });

describe("previaProduto — Produto Acabado", () => {
  it("fornecedor_preenchido_passa: o Salvar preenche o Fornecedor exigido (mesmo com outra mudança junto)", () => {
    expect(prev("pa", ["fornecedor_definido"], { fornecedor_definido: false }, { empresa_id: "e1", composicao: "novo" }, { empresa_id: null, composicao: "velho" })).toEqual([]);
  });

  it("composicao_com_fornecedor_vazio_recusa: mudar a composição com o Fornecedor exigido vazio recusa e diz o campo", () => {
    expect(prev("pa", ["fornecedor_definido"], { fornecedor_definido: false }, { empresa_id: null, composicao: "novo" }, { empresa_id: null, composicao: "velho" })).toEqual(["fornecedor_definido"]);
  });

  it("pa_categoria_preenchida_passa: categoria nova (com o grupo que acompanha) cumpre a Categoria exigida", () => {
    expect(prev("pa", ["categoria_definida"], { categoria_definida: false }, { grupo_id: "g1", categoria_id: "c1" }, { grupo_id: null, categoria_id: null })).toEqual([]);
  });

  it("pa_grupo_sozinho_e_outra_mudanca: mudar só o grupo (sem a categoria) não cumpre nada", () => {
    expect(prev("pa", ["categoria_definida"], { categoria_definida: false }, { grupo_id: "g2", categoria_id: null }, { grupo_id: "g1", categoria_id: null })).toEqual(["categoria_definida"]);
  });

  it("pa_categoria_apagada_recusa: esvaziar a Categoria já cumprida volta a faltar (o card recebe o vazio)", () => {
    expect(prev("pa", ["categoria_definida"], { categoria_definida: true }, { grupo_id: "g1", categoria_id: null }, { grupo_id: "g1", categoria_id: "c1" })).toEqual(["categoria_definida"]);
  });

  it("pa_subcategoria_preenche_e_linha_preenche", () => {
    expect(prev("pa", ["subcategoria1_definida", "linha_definida"], { subcategoria1_definida: false, linha_definida: false }, { subcategoria1_id: "s1", linha_id: "l1" }, { subcategoria1_id: null })).toEqual([]);
  });

  it("colecao_no_produto_e_outra_mudanca_recusa: Coleção/Subcoleção não são preenchidas pelo Salvar do produto", () => {
    expect(prev("pa", ["colecao_preenchida"], { colecao_preenchida: false }, { colecao_id: "c2" }, { colecao_id: "c1" })).toEqual(["colecao_preenchida"]);
    expect(prev("pa", ["subcolecao_preenchida"], { subcolecao_preenchida: false }, { subcolecao: "Verão" }, { subcolecao: "Inverno" })).toEqual(["subcolecao_preenchida"]);
  });

  it("pa_markup_preenche_preco_passa: Preço para venda exigido vazio e só o markup muda → pode enviar (o servidor recalcula o preço)", () => {
    expect(prev("pa", ["preco_venda_preenchido"], { preco_venda_preenchido: false }, { markup_varejo: 2.2 }, { markup_varejo: null })).toEqual([]);
    expect(prev("pa", ["preco_atacado_preenchido"], { preco_atacado_preenchido: false }, { markup_atacado: 1.8, composicao: "x" }, { markup_atacado: null, composicao: "y" })).toEqual([]);
  });

  it("pa_preco_fixo_no_lote_nao_cumpre (provisório até a 10A): o preço fixo grava DEPOIS do lote; digitar preço + mudar outra coisa recusa", () => {
    // o `_dados` do lote do Acabado NÃO leva `preco_*_fixo`: a chave nem aparece no rascunho
    expect(prev("pa", ["preco_venda_preenchido"], { preco_venda_preenchido: false }, { composicao: "novo" }, { composicao: "velho", preco_varejo_fixo: null })).toEqual(["preco_venda_preenchido"]);
    // e digitar só o preço não muda nada no lote: pode enviar
    expect(prev("pa", ["preco_venda_preenchido"], { preco_venda_preenchido: false }, { composicao: "velho" }, { composicao: "velho" })).toEqual([]);
  });

  it("produto_sem_card_passa: sem exigido (produto sem card ou fora do kanban) nunca recusa", () => {
    expect(prev("pa", [], {}, { composicao: "novo", categoria_id: null }, { composicao: "velho", categoria_id: "c1" }, true)).toEqual([]);
  });

  it("nada_mudou_passa: o produto exatamente igual ao do servidor não recusa (mesmo com exigido vazio)", () => {
    expect(prev("pa", ["fornecedor_definido"], { fornecedor_definido: false }, { empresa_id: null, composicao: " " }, { empresa_id: null, composicao: null })).toEqual([]);
  });

  it("vazio_e_zero_normalizados_como_o_banco: '', 0 e {} são o mesmo que ausente", () => {
    expect(unidadesDoProduto("pa", { desconto_pct: 0, composicao: "  ", grade_proporcao: {}, nome: "Camisa" }, { desconto_pct: null, composicao: null, grade_proporcao: null, nome: "Camisa" }, false)).toEqual([]);
  });

  it("chave_ausente_nao_muda: `linha_id`/`tamanho_tipo` fora do `_dados` não contam", () => {
    expect(unidadesDoProduto("pa", { nome: "Camisa" }, { nome: "Camisa", linha_id: "l1", tamanho_tipo: "letra" }, false)).toEqual([]);
    expect(unidadesDoProduto("pa", { tamanho_tipo: "numero" }, { tamanho_tipo: "letra" }, false)).toEqual(["pa:tamanho_tipo"]);
  });

  it("so_as_chaves_do_catalogo: qtd_total, ref e status não são fotografados pelo banco", () => {
    expect(unidadesDoProduto("pa", { qtd_total: 10, ref: "R2", status: "pendente", redistribuir: "false" }, { qtd_total: 5, ref: "R1", status: null }, false)).toEqual([]);
  });

  it("foto_apagada_vale_a_cond_salva: apagar a foto do produto NÃO apaga a do card (mão única)", () => {
    expect(prev("pa", ["anexo_modelo"], { anexo_modelo: true }, { foto_url: null }, { foto_url: "a.jpg" })).toEqual([]);
    expect(prev("pa", ["anexo_modelo"], { anexo_modelo: false }, { foto_url: null, composicao: "x" }, { foto_url: "a.jpg", composicao: "y" })).toEqual(["anexo_modelo"]);
    expect(prev("pa", ["anexo_modelo"], { anexo_modelo: false }, { foto_url: "b.jpg", composicao: "x" }, { foto_url: null, composicao: "y" })).toEqual([]);
  });

  it("variantes_mudadas_sao_outra_mudanca: mudar só as quantidades com um exigido vazio recusa", () => {
    expect(prev("pa", ["fornecedor_definido"], { fornecedor_definido: false }, { empresa_id: null }, { empresa_id: null }, true)).toEqual(["fornecedor_definido"]);
  });

  it("recusa_lista_todos_os_vazios_na_ordem_do_catalogo", () => {
    expect(prev("pa", ["fornecedor_definido", "ncm_preenchido", "categoria_definida"], { categoria_definida: false, ncm_preenchido: false, fornecedor_definido: false }, { composicao: "x" }, { composicao: "y" }))
      .toEqual(["categoria_definida", "ncm_preenchido", "fornecedor_definido"]);
  });

  it("pa_regra3_corrige_o_exigido_cumprido: trocar a Categoria por outra (cumprida) com outro exigido vazio passa", () => {
    expect(prev("pa", ["categoria_definida", "ncm_preenchido"], { categoria_definida: true, ncm_preenchido: false }, { grupo_id: "g1", categoria_id: "c2" }, { grupo_id: "g1", categoria_id: "c1" })).toEqual([]);
  });
});

describe("previaProduto — Produto Importado", () => {
  it("pi_categoria_e_outra_mudanca_recusa: o Salvar do Importado NÃO leva a categoria ao card", () => {
    expect(prev("pi", ["categoria_definida"], { categoria_definida: false }, { grupo_id: "g1", categoria_id: "c1" }, { grupo_id: null, categoria_id: null })).toEqual(["categoria_definida"]);
    expect(prev("pi", ["subcategoria1_definida"], { subcategoria1_definida: false }, { subcategoria1_id: "s1" }, { subcategoria1_id: null })).toEqual(["subcategoria1_definida"]);
  });

  it("pi_fornecedor_linha_foto_preenchem", () => {
    expect(prev("pi", ["fornecedor_definido", "linha_definida", "anexo_modelo"], { fornecedor_definido: false, linha_definida: false, anexo_modelo: false }, { empresa_id: "e1", linha_id: "l1", foto_url: "f.jpg", composicao: "x" }, { empresa_id: null, composicao: "y" })).toEqual([]);
  });

  it("pi_preco_fixo_vai_no_lote: no Importado o preço fixo está no `_dados` e cumpre o preço (o banco decide)", () => {
    expect(prev("pi", ["preco_venda_preenchido"], { preco_venda_preenchido: false }, { preco_varejo_fixo: 99, composicao: "x" }, { preco_varejo_fixo: null, composicao: "y" })).toEqual([]);
    expect(prev("pi", ["preco_atacado_preenchido"], { preco_atacado_preenchido: false }, { markup_atacado: 1.5 }, { markup_atacado: null })).toEqual([]);
  });

  it("pi_outra_mudanca_com_exigido_vazio_recusa", () => {
    expect(prev("pi", ["linha_definida"], { linha_definida: false }, { peso_kg: 2, linha_id: undefined }, { peso_kg: 1, linha_id: null })).toEqual(["linha_definida"]);
  });

  it("pi_dados_do_importado_que_nao_sao_unidade_nao_contam: etapas e ref", () => {
    expect(unidadesDoProduto("pi", { ref: "R2", etapas: [], moeda_compra: "USD" }, { ref: "R1", moeda_compra: "USD" }, false)).toEqual([]);
  });
});

describe("variantesMudaram", () => {
  const v = (ordem: number, qtd: number, extra: Record<string, unknown> = {}) => ({ ordem, cor_id: `cor${ordem}`, cor_apelido_id: null, peso: 1, qtd, ...extra });
  it("iguais (qualquer ordem na lista) = não mudaram", () => {
    expect(variantesMudaram([v(2, 5), v(1, 3)], [v(1, 3), v(2, 5)])).toBe(false);
  });
  it("quantidade, cor ou linha a mais = mudaram", () => {
    expect(variantesMudaram([v(1, 4)], [v(1, 3)])).toBe(true);
    expect(variantesMudaram([v(1, 3), v(2, 1)], [v(1, 3)])).toBe(true);
    expect(variantesMudaram([{ ...v(1, 3), cor_id: "outra" }], [v(1, 3)])).toBe(true);
  });
  it("distribuição ausente no rascunho = o servidor mantém (não é mudança); vazia no servidor = ausente", () => {
    expect(variantesMudaram([v(1, 3)], [v(1, 3, { distribuicao: { loja1: 3 } })])).toBe(false);
    expect(variantesMudaram([v(1, 3, { distribuicao: {} })], [v(1, 3)])).toBe(false);
    expect(variantesMudaram([v(1, 3, { distribuicao: { loja1: 2, loja2: 1 } })], [v(1, 3, { distribuicao: { loja1: 3 } })])).toBe(true);
  });
  it("na dúvida (lista ilegível) não aperta", () => {
    expect(variantesMudaram(undefined, [v(1, 3)])).toBe(false);
    expect(variantesMudaram([v(1, 3)], null)).toBe(false);
  });
});

describe("unidadesDoProduto", () => {
  it("pa_grupo_acompanha_a_categoria: com a categoria mudada o grupo não é outra mudança", () => {
    expect(unidadesDoProduto("pa", { grupo_id: "g2", categoria_id: "c2" }, { grupo_id: "g1", categoria_id: "c1" }, false)).toEqual(["pa:categoria_id"]);
  });
  it("as variantes entram como a tabela do tipo", () => {
    expect(unidadesDoProduto("pa", {}, {}, true)).toEqual(["tab:produto_acabado_variantes"]);
    expect(unidadesDoProduto("pi", {}, {}, true)).toEqual(["tab:produto_importado_variantes"]);
  });
});

describe("aviso e erro do produto bloqueado", () => {
  it("separarFaltas: o que se preenche no produto × o que só se preenche no card", () => {
    expect(separarFaltas("pa", ["categoria_definida", "ncm_preenchido", "fornecedor_definido"])).toEqual({ aqui: ["categoria_definida", "fornecedor_definido"], noCard: ["ncm_preenchido"] });
    expect(separarFaltas("pi", ["categoria_definida", "linha_definida"])).toEqual({ aqui: ["linha_definida"], noCard: ["categoria_definida"] });
  });

  it("linhasDoAvisoProduto: o produto e os campos; o que só se preenche no card diz 'preencha no card do produto'", () => {
    expect(linhasDoAvisoProduto("pa", "Camisa Polo", ["fornecedor_definido", "ncm_preenchido"])).toEqual([
      { titulo: '"Camisa Polo": para salvar, preencha', faltam: ["fornecedor_definido"] },
      { titulo: '"Camisa Polo": para salvar, preencha no card do produto', faltam: ["ncm_preenchido"] },
    ]);
    expect(linhasDoAvisoProduto("pa", "Camisa", [])).toEqual([]);
  });

  it("textoProdutoBloqueado: uma frase com os nomes dos campos", () => {
    expect(textoProdutoBloqueado("pa", "Camisa", ["fornecedor_definido"])).toBe('Para salvar "Camisa", preencha: Fornecedor.');
    expect(textoProdutoBloqueado("pa", "Camisa", ["ncm_preenchido"])).toBe('Para salvar "Camisa", preencha no card do produto: NCM.');
    expect(textoProdutoBloqueado("pa", "Camisa", ["fornecedor_definido", "ncm_preenchido"])).toBe('Para salvar "Camisa", preencha: Fornecedor. Preencha no card do produto: NCM.');
  });

  it("o erro carrega o produto, os campos e a origem", () => {
    const e = new ProdutoFaltamObrigatoriosError("pa", "p1", "Camisa", ["fornecedor_definido"], "previa");
    expect(e.message).toBe('Para salvar "Camisa", preencha: Fornecedor.');
    expect(e).toMatchObject({ faltamObrigatorios: true, produtoId: "p1", origem: "previa", faltam: ["fornecedor_definido"] });
  });

  it("faltasDaRecusaDoProduto: o card do produto; sem ele na lista, todos; só o tipo 'salvar'; só P0001", () => {
    expect(faltasDaRecusaDoProduto(erroBanco("obrigatorios_faltando: m1=ncm_preenchido,linha_definida;m2=ncm_preenchido"), "m1")).toEqual(["ncm_preenchido", "linha_definida"]);
    expect(faltasDaRecusaDoProduto(erroBanco("obrigatorios_faltando: m1=ncm_preenchido;m2=linha_definida"), "m9")).toEqual(["ncm_preenchido", "linha_definida"]);
    expect(faltasDaRecusaDoProduto(erroBanco("obrigatorios_faltando_envio: m1=ncm_preenchido"), "m1")).toBeNull();
    expect(faltasDaRecusaDoProduto(erroBanco("obrigatorios_faltando: m1=ncm_preenchido", "P0409"), "m1")).toBeNull();
    expect(faltasDaRecusaDoProduto(new Error("outra coisa"), "m1")).toBeNull();
  });
});

describe("M.O. nos cartões do PA/PI", () => {
  it("textoMoRecusada: 'Para salvar nesta etapa, preencha no card do produto: …'", () => {
    expect(textoMoRecusada(erroBanco("obrigatorios_faltando: m1=categoria_definida,ncm_preenchido"))).toBe("Para salvar nesta etapa, preencha no card do produto: Categoria, NCM.");
  });
  it("não é essa recusa → null (o erro segue o texto de sempre)", () => {
    expect(textoMoRecusada(erroBanco("obrigatorios_faltando_envio: m1=ncm_preenchido"))).toBeNull();
    expect(textoMoRecusada(erroBanco("conflito_versao: card", "P0409"))).toBeNull();
    expect(textoMoRecusada(new Error("rede caiu"))).toBeNull();
    expect(textoMoRecusada(null)).toBeNull();
  });
  it("o hook usa o texto e NÃO mexe no rascunho da M.O. na recusa (a base só muda no sucesso)", () => {
    const src = readFileSync("src/hooks/useMaoObraModelo.ts", "utf8");
    expect(src).toContain("textoMoRecusada(e)");
    const onError = src.slice(src.indexOf("onError", src.indexOf("const salvar = useMutation")), src.indexOf("const aprovar = useMutation"));
    expect(onError).not.toMatch(/setLinhas|setLinhasBase/);
  });
});

describe("M-5 — o produto bloqueado é recusa ESPERADA e o toast do assistente não repete o nome", () => {
  const bloqueado = () => new ProdutoFaltamObrigatoriosError("pa", "p1", "Blusa", ["fornecedor_definido"], "previa");

  it("é uma RecusaEsperadaError: `mensagemErro` devolve o texto direto e NÃO registra no console como erro", () => {
    const e = bloqueado();
    expect(e).toBeInstanceOf(RecusaEsperadaError);
    expect(ehProdutoFaltamObrigatorios(e)).toBe(true);
    const espia = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(mensagemErro(e, "Erro ao salvar.")).toBe(e.message);
      expect(espia).not.toHaveBeenCalled();
    } finally {
      espia.mockRestore();
    }
  });

  it("toast do assistente 'Fazer pedido': o texto da recusa sai SEM o nome na frente (ele já traz o nome); outro erro segue 'Nome: texto'", () => {
    const e = bloqueado();
    expect(textoFalhaSalvarAntesDoPedido("Blusa", e, mensagemErro(e))).toBe(e.message);
    expect(e.message.startsWith('Para salvar "Blusa"')).toBe(true);
    expect(textoFalhaSalvarAntesDoPedido("Blusa", new Error("x"), "Falha de rede.")).toBe("Blusa: Falha de rede.");
  });
});
