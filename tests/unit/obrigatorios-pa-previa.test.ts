/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II, correção) — a COLA da prévia do Salvar do Produto Acabado: o `_dados` do lote, o que o card exige (`exigidosDoProduto`, comum ao Importado),
 * as unidades que o Salvar muda (o portão) e a prévia. O mapa da tela só decide SE há algo exigido; a conta decisiva usa a condição e a posição lidas AGORA (provado em render: obrigatorios-pa-sheet.test.ts).
 * Puro (sem render): a conta de verdade (`previaProduto`) é provada em obrigatorios-produto.test.ts; aqui, que o Sheet a alimenta com os mesmos dados que manda ao RPC.
 */
import { describe, expect, it } from "vitest";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";
import type { ProdutoDraft } from "@/components/produto-acabado/shared";
import { dadosDoLotePA, previaDoProdutoPA, unidadesDoSalvarPA } from "@/components/produto-acabado/obrigatorios-pa";
import { exigidosDoProduto, portaoDaPrevia, type ConfigObrigProduto } from "@/lib/obrigatorios/leitura-fresca-card";

const FLUXO = ["a", "b", "c", "d", "e"];
const kanban = () => lerKanbanAutoConfig({
  kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {},
});
/** A loja exige estas condições na coluna "c" do fluxo do comprado (o Acabado é comprado/revenda). */
const cfgObrig = (...conds: string[]) => lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: Object.fromEntries(conds.map((c) => [c, "c"])) } }, conds);

const draft = (over: Partial<ProdutoDraft> = {}): ProdutoDraft => ({
  id: "p1", rev: 1, nome: "Blusa", ref: "REF1", grupo_id: "g1", categoria_id: "c1",
  subcategoria1_id: null, subcategoria2_id: null, colecao_id: "col1", subcolecao: null, semana: null,
  empresa_id: null, representante_id: null, ref_fornecedor: "", composicao: "",
  grade_proporcao: {}, qtd_total: 10, valor_unitario: 0, desconto_pct: 0, insumos_total: 0,
  markup_atacado: null, markup_varejo: null, preco_atacado_fixo: null, preco_varejo_fixo: null,
  foto_url: null, modelo_id: "m1", mix_id: null, variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }],
  tamanho_tipo: "letra", tamanho_tipo_base: "letra", modeloSkusCount: 0,
  modeloPrecoVenda: null, modeloPrecoAtacado: null, modeloLinhaId: null, linhaId: null, linhaIdBase: null, statusProduto: null, statusProdutoBase: null,
  espelhoFoto: null, oc: null,
  modeloStatusDev: "c", modeloStatusPlan: null, modeloOrdemEnviada: true, modeloOrigem: "revenda", modeloLancado: false,
  ...over,
});

const configPA = (exige: string[], over: Partial<ConfigObrigProduto> = {}): ConfigObrigProduto => ({ pronto: true, erro: false, cfg: cfgObrig(...exige), kanbanCfg: kanban(), kanbanCfgPronta: true, ...over });
/** O que o card do produto exige AGORA com a `cond` dada (`null` = a condição não chegou). */
const exigidos = (p: ProdutoDraft, exige: string[], cond: Record<string, boolean> | null, over: Partial<ConfigObrigProduto> = {}) => exigidosDoProduto(configPA(exige, over), p, cond);

/** A mesma montagem do Sheet: o portão (algo exigido + unidade mudada) e a conta decisiva sobre o `_dados` que vai ao RPC. `[]` também quando não decide. */
const prever = (p: ProdutoDraft, servidor: ProdutoDraft | undefined, exige: string[], cond: Record<string, boolean> | null, over: Partial<ConfigObrigProduto> = {}) => {
  if (!servidor || !p.modelo_id) return [];
  const ex = exigidos(p, exige, cond, over);
  if (!ex || ex.length === 0) return [];
  const { dados, preco } = dadosDoLotePA(p, servidor);
  return previaDoProdutoPA({ p, servidor, dados, preco, exigidos: ex, cond: cond ?? {} });
};

describe("exigidosDoProduto com o produto do Acabado — o card como o kanban o vê", () => {
  it("o card do produto na coluna 'c' com o Fornecedor exigido a partir dela: exige o Fornecedor", () => {
    expect(exigidos(draft(), ["fornecedor_definido"], { fornecedor_definido: false })).toEqual(["fornecedor_definido"]);
  });
  it("m5 da Task 7: o status do Planejamento entra SEMPRE (Reprovado no Planejamento tira o card da posição: nada exigido)", () => {
    expect(exigidos(draft({ modeloStatusPlan: "reprovado" }), ["fornecedor_definido"], { fornecedor_definido: false })).toEqual([]);
  });
  it("produto SEM card (sem modelo_id) ou sem origem do card: não decide (null)", () => {
    expect(exigidos(draft({ modelo_id: null }), ["fornecedor_definido"], {})).toBeNull();
    expect(exigidos(draft({ modeloOrigem: null }), ["fornecedor_definido"], {})).toBeNull();
  });
  it("sem a condição DESTE card (card fora do mapa, ou a leitura ainda não chegou): não decide, nunca `?? {}`", () => {
    expect(exigidos(draft(), ["fornecedor_definido"], null)).toBeNull();
  });
  it("config da loja não pronta, com erro de leitura, ou a config do kanban ainda não lida: não decide", () => {
    expect(exigidos(draft(), ["fornecedor_definido"], {}, { pronto: false })).toBeNull();
    expect(exigidos(draft(), ["fornecedor_definido"], {}, { erro: true })).toBeNull();
    expect(exigidos(draft(), ["fornecedor_definido"], {}, { kanbanCfgPronta: false })).toBeNull();
  });
});

describe("o portão da prévia (unidadesDoSalvarPA)", () => {
  it("nada mudou no lote: nenhuma unidade — o veredito passa sem olhar a condição, então nenhuma leitura a fazer", () => {
    const p = draft();
    const { dados, preco } = dadosDoLotePA(p, draft());
    const un = unidadesDoSalvarPA({ p, servidor: draft(), dados, preco });
    expect(un).toEqual([]);
    expect(portaoDaPrevia(["fornecedor_definido"], un)).toBe(false);
  });
  it("mudar a composição acende a unidade e o portão abre (com algo exigido)", () => {
    const p = draft({ composicao: "algodão" });
    const { dados, preco } = dadosDoLotePA(p, draft());
    const un = unidadesDoSalvarPA({ p, servidor: draft(), dados, preco });
    expect(un).toContain("pa:composicao");
    expect(portaoDaPrevia(["fornecedor_definido"], un)).toBe(true);
    expect(portaoDaPrevia([], un)).toBe(false);
  });
});

describe("dadosDoLotePA — o `_dados` do lote é UM objeto só (RPC e prévia)", () => {
  it("é o `montarDadosProduto` + os markups do lote", () => {
    const { dados, plano } = dadosDoLotePA(draft({ composicao: "algodão", markup_varejo: 2.2 }), draft());
    expect(dados).toMatchObject({ composicao: "algodão", markup_varejo: 2.2, nome: "Blusa" });
    expect(plano).toBeNull();
  });
  it("troca markup→preço fixo (Task 10A): o `_dados` manda o markup do canal NULO (o preço grava antes, no `_preco`); nenhuma chave de preço fixo no `_dados`", () => {
    const servidor = draft({ markup_varejo: 2 });
    const { dados, plano, preco } = dadosDoLotePA(draft({ markup_varejo: null, preco_varejo_fixo: 99 }), servidor);
    expect(dados.markup_varejo).toBeNull();
    expect(dados).not.toHaveProperty("preco_varejo_fixo");
    expect(plano).toEqual({ tocarAtacado: false, precoAtacado: null, tocarVarejo: true, precoVarejo: 99 });
    expect(preco).toEqual({ tocar_varejo: true, preco_varejo_fixo: 99 });
  });
  it("sem preço a gravar: `preco` é null (o Salvar segue em `salvar_produto_acabado`)", () => {
    expect(dadosDoLotePA(draft({ composicao: "x" }), draft()).preco).toBeNull();
  });
});

describe("previaDoProdutoPA — o que o Sheet do Produto Acabado conferiria antes de enviar", () => {
  const cond = { fornecedor_definido: false };
  it("mudar a composição com o Fornecedor exigido vazio recusa e diz o campo", () => {
    expect(prever(draft({ composicao: "algodão" }), draft(), ["fornecedor_definido"], cond)).toEqual(["fornecedor_definido"]);
  });
  it("escolher o Fornecedor (mesmo mudando outra coisa junto) passa", () => {
    expect(prever(draft({ empresa_id: "f1", composicao: "algodão" }), draft(), ["fornecedor_definido"], cond)).toEqual([]);
  });
  it("Fornecedor já cumprido no card e a pessoa só muda a composição: passa (vale a condição salva)", () => {
    expect(prever(draft({ empresa_id: "f1", composicao: "algodão" }), draft({ empresa_id: "f1" }), ["fornecedor_definido"], { fornecedor_definido: true })).toEqual([]);
  });
  it("produto sem card (sem modelo_id) nunca é recusado pela prévia", () => {
    expect(prever(draft({ modelo_id: null, composicao: "x" }), draft(), ["fornecedor_definido"], cond)).toEqual([]);
  });
  it("sem a leitura do servidor (sem base) a prévia não decide: o banco julga", () => {
    expect(prever(draft({ composicao: "algodão" }), undefined, ["fornecedor_definido"], cond)).toEqual([]);
  });
  it("sem config pronta, ou com erro de leitura, ou com a condição ainda não lida: não decide (o banco julga)", () => {
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], cond, { pronto: false })).toEqual([]);
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], cond, { erro: true })).toEqual([]);
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], cond, { kanbanCfgPronta: false })).toEqual([]);
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], null)).toEqual([]);
  });
  it("a loja não exige nada nesta posição: nada a conferir", () => {
    expect(prever(draft({ composicao: "x" }), draft(), [], {})).toEqual([]);
  });
  it("nada mudou no lote (só o preço fixo, que grava depois): passa", () => {
    expect(prever(draft({ preco_varejo_fixo: 99 }), draft(), ["preco_venda_preenchido"], { preco_venda_preenchido: false })).toEqual([]);
  });
  it("Preço exigido vazio: só o markup muda e passa; markup + outra mudança passa", () => {
    expect(prever(draft({ markup_varejo: 2.2 }), draft(), ["preco_venda_preenchido"], { preco_venda_preenchido: false })).toEqual([]);
    expect(prever(draft({ markup_varejo: 2.2, composicao: "x" }), draft(), ["preco_venda_preenchido"], { preco_venda_preenchido: false })).toEqual([]);
  });
  it("Task 10A: Preço exigido vazio + digitar o preço fixo E mudar outra coisa = PASSA (o fixo grava ANTES do lote, na mesma transação, e cumpre o canal)", () => {
    expect(prever(draft({ preco_varejo_fixo: 99, composicao: "x" }), draft(), ["preco_venda_preenchido"], { preco_venda_preenchido: false })).toEqual([]);
    expect(prever(draft({ preco_atacado_fixo: 50, composicao: "x" }), draft(), ["preco_atacado_preenchido"], { preco_atacado_preenchido: false })).toEqual([]);
  });
  it("o preço fixo de UM canal só cumpre o canal dele: varejo digitado não cumpre o Preço de atacado exigido", () => {
    expect(prever(draft({ preco_varejo_fixo: 99, composicao: "x" }), draft(), ["preco_atacado_preenchido"], { preco_atacado_preenchido: false })).toEqual(["preco_atacado_preenchido"]);
  });
  it("só o preço fixo muda (o preço não é unidade do lote): com OUTRO campo exigido vazio passa, como no banco (nada de dado do produto mudou)", () => {
    expect(prever(draft({ preco_varejo_fixo: 99 }), draft(), ["fornecedor_definido"], { fornecedor_definido: false })).toEqual([]);
  });
  it("troca markup→fixo do canal (o markup do servidor vira nulo no lote) não é 'outra mudança': com o Fornecedor exigido vazio passa; o gravador do preço já limpou o markup", () => {
    const servidor = draft({ markup_varejo: 2.5 });
    expect(prever(draft({ markup_varejo: null, preco_varejo_fixo: 99 }), servidor, ["fornecedor_definido"], { fornecedor_definido: false })).toEqual([]);
    // com outra mudança de verdade junto, recusa (o banco também)
    expect(prever(draft({ markup_varejo: null, preco_varejo_fixo: 99, composicao: "x" }), servidor, ["fornecedor_definido"], { fornecedor_definido: false })).toEqual(["fornecedor_definido"]);
  });
  it("esvaziar o preço fixo (tocar com null) não aperta: a condição de preço fica como o card a tem (indeterminada), o banco decide", () => {
    const servidor = draft({ preco_varejo_fixo: 99 });
    expect(prever(draft({ preco_varejo_fixo: null, composicao: "x" }), servidor, ["preco_venda_preenchido"], { preco_venda_preenchido: true })).toEqual([]);
  });
  it("a foto: anexar cumpre; apagar a foto do produto não apaga a do card (a condição salva vale)", () => {
    expect(prever(draft({ foto_url: "a/b.jpg", composicao: "x" }), draft(), ["anexo_modelo"], { anexo_modelo: false })).toEqual([]);
    expect(prever(draft({ foto_url: null, composicao: "x" }), draft({ foto_url: "a/b.jpg" }), ["anexo_modelo"], { anexo_modelo: true })).toEqual([]);
  });
  it("Linha: só vai ao `_dados` quando a pessoa mexeu; escolher a linha cumpre", () => {
    expect(prever(draft({ linhaId: "l1", linhaIdBase: null, composicao: "x" }), draft(), ["linha_definida"], { linha_definida: false })).toEqual([]);
    expect(prever(draft({ composicao: "x" }), draft(), ["linha_definida"], { linha_definida: false })).toEqual(["linha_definida"]);
  });
  it("as variantes mudaram (cor nova) contam como outra mudança", () => {
    const novas = [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 5 }, { ordem: 2, cor_id: "rosa", cor_apelido_id: null, peso: 1, qtd: 5 }];
    expect(prever(draft({ variantes: novas }), draft(), ["fornecedor_definido"], cond)).toEqual(["fornecedor_definido"]);
  });
});

describe("o erro do produto bloqueado fora do Salvar em lote ('Fazer pedido', 'Criar card', botão do card)", () => {
  it("o toast desses caminhos (`mensagemErro`) mostra o texto em PT do produto bloqueado, não o genérico", async () => {
    const { mensagemErro } = await import("@/lib/erro-mensagem");
    const { ProdutoFaltamObrigatoriosError } = await import("@/lib/obrigatorios/previa-produto");
    const e = new ProdutoFaltamObrigatoriosError("pa", "p1", "Blusa", ["fornecedor_definido", "ncm_preenchido"], "previa");
    expect(mensagemErro(e, "Erro ao salvar.")).toBe(e.message);
    expect(e.message).toContain("Fornecedor");
  });
});
