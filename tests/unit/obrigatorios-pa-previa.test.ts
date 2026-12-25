/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II, turno 2-PA) — a COLA da prévia do Salvar do Produto Acabado: o `_dados` do lote, o contexto do card e a prévia.
 * Puro (sem render): a conta de verdade (`previaProduto`) é provada em obrigatorios-produto.test.ts; aqui, que o Sheet a alimenta com os mesmos dados que manda ao RPC.
 */
import { describe, expect, it } from "vitest";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { lerObrigConfig } from "@/lib/obrigatorios/regra";
import { exigidosDoCard } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import type { ProdutoDraft } from "@/components/produto-acabado/shared";
import { contextoObrigPA, dadosDoLotePA, previaSalvarPA } from "@/components/produto-acabado/obrigatorios-pa";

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

const entrada = (exige: string[], cond: Record<string, boolean>, over: Partial<Parameters<typeof contextoObrigPA>[1]> = {}) => ({
  pronto: true, erro: false, cfg: cfgObrig(...exige), kanbanCfg: kanban(), condMap: { m1: cond } as Record<string, Record<string, boolean>>, kanbanProntas: true, condFresca: true, ...over,
});
const ctxPA = (p: ProdutoDraft, exige: string[], cond: Record<string, boolean>, over: Partial<Parameters<typeof contextoObrigPA>[1]> = {}) => contextoObrigPA(p, entrada(exige, cond, over));

/** A mesma montagem do Sheet: `dados` = o `_dados` que vai ao RPC; a prévia olha ESSE objeto contra o servidor. */
const prever = (p: ProdutoDraft, servidor: ProdutoDraft | undefined, exige: string[], cond: Record<string, boolean>, over: Partial<Parameters<typeof contextoObrigPA>[1]> = {}) =>
  previaSalvarPA({ p, servidorAtual: servidor, dados: dadosDoLotePA(p, servidor).dados, ctx: ctxPA(p, exige, cond, over) });

describe("contextoObrigPA — o card como o kanban o vê", () => {
  it("monta o contexto com a origem, o status do Dev e o status do Planejamento (m5 da Task 7: sempre passar status_planejamento)", () => {
    const c = ctxPA(draft({ modeloStatusPlan: "reprovado" }), ["fornecedor_definido"], { fornecedor_definido: false })!;
    expect(c.modelo).toMatchObject({ origem: "revenda", status_desenvolvimento: "c", ordem_criacao_enviada: true, lancado: false, status_planejamento: "reprovado" });
    expect(c.cond).toEqual({ fornecedor_definido: false });
    expect(c.condProntas).toBe(true);
  });
  it("produto SEM card (sem modelo_id) não tem contexto: nada a conferir", () => {
    expect(ctxPA(draft({ modelo_id: null }), ["fornecedor_definido"], {})).toBeNull();
  });
  it("sem a condição DESTE card no mapa (card não enviado/lançado, ou o mapa ainda não chegou): condProntas falso, nunca `?? {}`", () => {
    const c = ctxPA(draft(), ["fornecedor_definido"], {}, { condMap: {} })!;
    expect(c.condProntas).toBe(false);
    expect(exigidosDoCard(c)).toBeNull();
  });
  it("o mapa das condições ainda não pronto (ou velho: o card foi salvo depois da leitura) = não decide", () => {
    expect(ctxPA(draft(), ["fornecedor_definido"], { fornecedor_definido: false }, { kanbanProntas: false })!.condProntas).toBe(false);
    expect(ctxPA(draft(), ["fornecedor_definido"], { fornecedor_definido: false }, { condFresca: false })!.condProntas).toBe(false);
  });
});

describe("dadosDoLotePA — o `_dados` do lote é UM objeto só (RPC e prévia)", () => {
  it("é o `montarDadosProduto` + os markups do lote", () => {
    const { dados, plano } = dadosDoLotePA(draft({ composicao: "algodão", markup_varejo: 2.2 }), draft());
    expect(dados).toMatchObject({ composicao: "algodão", markup_varejo: 2.2, nome: "Blusa" });
    expect(plano).toBeNull();
  });
  it("troca markup→preço fixo: o lote manda o markup do SERVIDOR e o preço fixo fica no plano (grava depois)", () => {
    const servidor = draft({ markup_varejo: 2 });
    const { dados, plano } = dadosDoLotePA(draft({ markup_varejo: null, preco_varejo_fixo: 99 }), servidor);
    expect(dados.markup_varejo).toBe(2);
    expect(dados).not.toHaveProperty("preco_varejo_fixo");
    expect(plano).toEqual({ tocarAtacado: false, precoAtacado: null, tocarVarejo: true, precoVarejo: 99 });
  });
});

describe("previaSalvarPA — o que o Sheet do Produto Acabado conferiria antes de enviar", () => {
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
    expect(previaSalvarPA({ p: draft({ modelo_id: null, composicao: "x" }), servidorAtual: draft(), dados: {}, ctx: null })).toEqual([]);
  });
  it("sem a leitura do servidor (sem base) a prévia não decide: o banco julga", () => {
    expect(prever(draft({ composicao: "algodão" }), undefined, ["fornecedor_definido"], cond)).toEqual([]);
  });
  it("sem config pronta, ou com erro de leitura, ou com a condição ainda não lida: não decide (o banco julga)", () => {
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], cond, { pronto: false })).toEqual([]);
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], cond, { erro: true })).toEqual([]);
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], cond, { kanbanProntas: false })).toEqual([]);
    expect(prever(draft({ composicao: "x" }), draft(), ["fornecedor_definido"], cond, { condFresca: false })).toEqual([]);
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
  it("PROVISÓRIO até a 10A: Preço exigido vazio + digitar o preço fixo E mudar outra coisa = recusado (o fixo grava depois do lote)", () => {
    expect(prever(draft({ preco_varejo_fixo: 99, composicao: "x" }), draft(), ["preco_venda_preenchido"], { preco_venda_preenchido: false })).toEqual(["preco_venda_preenchido"]);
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
