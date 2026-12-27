import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { textoCardComOc } from "@/lib/lacrado-excluir";
import { TEXTO_ITEM_RECEBIDO_PRODUTO, TEXTO_OC_CARD_INTERNO, TEXTO_PRODUTO_COM_GRADE_REAL } from "@/lib/erro-mensagem";
import { TEXTO_ITEM_RECEBIDO_NAO_SAI } from "@/lib/oc-multi-itens";

// Manual × revisão de segurança, parte (b) do Deploy E: presença só da própria loja, card com produto em pedido de compra
// não se exclui, produto de card Interno não entra em pedido, produto com grade real não se exclui.
// O texto do Manual é para quem usa a tela: nada de termo de programação (mesma lista dos outros testes do Manual).
const JARGAO = /gatilho|trigger|RPC|migration|jsonb|deploy|banco de dados|booleano|payload|query|\bAPI\b|mirror|rollback|\bmd5\b|oc_card_interno|card_com_oc|loja_diferente/i;

const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string) => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return JSON.stringify(v!.ajuda);
};

describe("Manual × segurança (b) — Colaboração: quem aparece na presença", () => {
  const t = JSON.stringify(secao("manual", "equipe-quem-esta-editando"));
  it("só aparece gente da própria loja, e o nome é o do cadastro", () => {
    expect(t).toContain("Só aparecem pessoas da sua própria loja.");
    expect(t).toMatch(/Quem trabalha em outra loja não vê você, e você não vê essa pessoa/);
    expect(t).toContain("O nome que aparece é o do cadastro da pessoa no sistema.");
    expect(t).toContain("aparece “Alguém”");
    expect(t).not.toMatch(JARGAO);
  });
  it("diz que o administrador do sistema é a única exceção (entra na loja de qualquer pessoa)", () => {
    expect(t).toMatch(/A única exceção é o administrador do sistema, que pode entrar na loja de qualquer pessoa/);
    expect(t).toMatch(/você o vê e ele vê você/);
  });
  it("as 4 seções do Guia geral (a das setas ao vivo entrou entre as de presença e a de conflito)", () => {
    expect(conteudoDaTela("manual").map((s) => s.id)).toEqual(["equipe-atualiza-sozinha", "equipe-quem-esta-editando", "equipe-setas-ao-vivo", "equipe-mesmo-lugar"]);
  });
});

describe("Manual × segurança (b) — Criação: excluir card com produto em pedido de compra", () => {
  const t = ajuda("criacao_planejamento", "acoes", "excluir");
  it("traz a frase da tela (a mesma do botão e do aviso), vale para encomendado e recebido e para o administrador", () => {
    expect(t).toContain(textoCardComOc("X"));
    expect(t).toMatch(/Vale para o pedido encomendado e para o já recebido/);
    expect(t).toMatch(/inclusive o super admin/); // o termo das telas (T18); o texto não mistura "administrador do sistema" para a mesma pessoa
    expect(t).not.toMatch(/administrador do sistema/);
  });
  it("explica como tirar o produto da OC e o que acontece no lote e no Plan. Tecido", () => {
    expect(t).toContain("“Tirar da OC”");
    expect(t).toContain("“Desvincular OC”");
    expect(t).toMatch(/Produto lacrado: reabra o lacrado antes/);
    // Tarefa 16 (999808): o "Desvincular OC" só serve para pedido ainda ENCOMENDADO; produto já recebido não sai da OC (um produto só ou vários) e o card dele não se exclui.
    expect(t).toContain("Para liberar um pedido ainda encomendado, tire o produto da OC");
    expect(t).toContain(`Produto já recebido não sai da OC, nem com um produto só nem numa OC de vários produtos: na tela da OC aparece “${TEXTO_ITEM_RECEBIDO_NAO_SAI}”`);
    expect(t).toContain(`o botão “Desvincular OC” fica em cinza e o “i” ao lado explica “${TEXTO_ITEM_RECEBIDO_PRODUTO}”`);
    // T18 rodada 1: numa OC de vários produtos o card do produto mostra a frase do recebido no lugar de "Abra a OC…"; o "Limpar slot" espera a conferência dos pedidos (cinza + "Tentar de novo").
    expect(t).toContain(`Numa OC de vários produtos o card do produto não tem esse botão: no lugar de “Abra a OC para tirar o produto.” ele mostra essa mesma frase do recebido.`);
    expect(t).toContain("O “Limpar slot” também espera essa conferência: fica em cinza com o mesmo motivo (no “i” ao lado) e, se a conferência falhar, o menu dele mostra o botão “Tentar de novo”.");
    expect(t).toContain("Enquanto ele estiver na OC, o card não pode ser excluído, e não há como liberar.");
    expect(t).not.toContain("Numa OC de vários produtos, o produto já recebido não sai da OC"); // a frase antiga (só "vários") não pode voltar
    expect(t).toMatch(/“Excluir em lote” deixa esses cards de fora e avisa quantos ficaram/);
    expect(t).toMatch(/“Limpar slot” de um card no Plan\. Tecido também fica em cinza/);
    expect(t).toContain("Conferindo os pedidos de compra…");
    expect(t).toContain("Não foi possível conferir os pedidos de compra.");
  });
  it("mantém as frases do Lacrado e da Integração que já estavam no verbete", () => {
    expect(t).toMatch(/Produto lacrado \(fechado\) também não pode ser excluído/);
    expect(t).toMatch(/desfazer a integração antes/);
  });
  it("sem termo de programação", () => {
    expect(t).not.toMatch(JARGAO);
  });
});

describe("Manual × segurança (b) — Produto Acabado e Importado: card Interno e grade real", () => {
  for (const [nome, tela] of [["Produto Acabado", "criacao_produto_acabado"], ["Produto Importado", "criacao_produto_importado"]] as const) {
    it(`${nome}: o produto de card de origem Interno não entra em pedido (frase da tela) e produto com grade real não se exclui (frase da tela)`, () => {
      const a = ajuda(tela, "variantes-grade", "grade_com_oc");
      expect(a).toContain(TEXTO_OC_CARD_INTERNO);
      expect(a).toMatch(/Mude a Origem do card antes/);
      expect(a).toMatch(/Trocar a Origem do card para Interno com o produto ainda livre continua permitido/);
      expect(a).toContain(TEXTO_PRODUTO_COM_GRADE_REAL);
      expect(a).toMatch(/nem pelo administrador do sistema/);
      expect(a).not.toMatch(JARGAO);
    });
    it(`${nome}: grade real tem 2 casos (OC: desvincular; só CQ: desmarcar a confirmação) e não manda desfazer o recebimento`, () => {
      const a = ajuda(tela, "variantes-grade", "grade_com_oc");
      // Caso 1: produto em OC ainda encomendada → a recusa de sempre, «Desvincule a OC»; já recebida → não se desliga (999808).
      expect(a).toMatch(/Produto em pedido de compra ainda encomendado: é preciso desvincular a OC antes de excluir/);
      // 999808 (Tarefa 15): depois de recebido o item não se desliga mais do produto; o Manual não manda mais desvincular o que já foi recebido.
      expect(a).toContain("depois de recebido, o item não se desliga mais do produto");
      expect(a).toContain(TEXTO_ITEM_RECEBIDO_PRODUTO);
      // Tarefa 16: o botão fica em cinza com o motivo ao lado (não "recusa" depois de clicar) e o diálogo de Excluir do recebido traz a frase da grade real, sem o botão Excluir.
      expect(a).toContain(`o botão “Desvincular OC” fica em cinza, com o “i” ao lado explicando “${TEXTO_ITEM_RECEBIDO_PRODUTO}”`);
      expect(a).not.toMatch(/o botão “Desvincular OC” e a troca do produto no item recusam/);
      expect(a).toContain(`o diálogo de Excluir avisa “${TEXTO_PRODUTO_COM_GRADE_REAL}” e não oferece o botão Excluir`);
      expect(a).not.toMatch(/encomendado ou já recebido: é preciso desvincular/);
      expect(a).not.toMatch(/enquanto estiver ligado a essa OC/);
      expect(a).toContain("“Desvincule a OC X antes de excluir.”");
      expect(a).toContain(`o que já foi recebido não sai: a tela da OC avisa “${TEXTO_ITEM_RECEBIDO_NAO_SAI}”`);
      // Caso 2: CQ confirmado e sem OC → a frase nova e o caminho real da tela do CQ.
      expect(a).toMatch(/Produto com CQ confirmado e sem OC: a tela avisa “Este produto já tem grade real/);
      expect(a).toMatch(/desfaça antes a confirmação do CQ: na tela de Controle de Qualidade \(Expedição\), abra o modelo e use “Desmarcar confirmação”/);
      expect(a).toMatch(/o CQ Pós e o Direcionamento voltam a pendente junto/);
      // Não existe "desfazer o recebimento" para produto de OC: a instrução antiga não pode voltar.
      expect(a).toMatch(/Não existe “desfazer o recebimento” para produto de OC/);
      expect(a).not.toMatch(/é preciso antes desfazer o recebimento/);
      expect(a).not.toMatch(/desfazer o recebimento ou o CQ/);
    });
  }
  it("Produto Acabado: o diálogo de Excluir já avisa da OC encomendada; o Importado só traz a recusa nesse caso (o aviso dele é só o do recebido, acima)", () => {
    expect(ajuda("criacao_produto_acabado", "variantes-grade", "grade_com_oc")).toContain("“Este produto tem a OC X vinculada — desvincule antes…”");
    expect(ajuda("criacao_produto_importado", "variantes-grade", "grade_com_oc")).not.toContain("Este produto tem a OC X vinculada");
  });
});

describe("Manual × segurança (b) — Criação: produto criado já ligado ao card", () => {
  const t = ajuda("criacao_planejamento", "bom", "grade_comprado");
  it("não existe mais a exclusão sozinha do produto recém-criado: recusou, nada é criado", () => {
    expect(t).toContain("O card foi salvo, mas o produto não foi criado.");
    expect(t).toMatch(/criado já ligado ao card, numa operação só/);
    expect(t).toMatch(/nada é criado e a tela mostra o motivo da recusa/);
    expect(t).not.toMatch(/exclui sozinha|a quem pedir a exclusão/);
    expect(t).not.toMatch(JARGAO);
  });
});
