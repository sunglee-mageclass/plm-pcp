// Manual × E2 "grade do Produto Acabado/Importado ↔ card em mão dupla" (Deploy E parte d, 27/dez/2026, Task 13). O texto do Manual descreve o que as telas e o banco FAZEM:
//  · sem OC, a grade do produto e a do card andam juntas a cada Salvar (sem botão); o "Aplicar ao modelo" saiu e NÃO é citado em nenhum lugar do Manual;
//  · com OC encomendada, a OC manda (quantidade, cores, proporção); produto e card só leem, com "Ajuste pela OC nº X.";
//  · cor fora da proporção barra o Salvar com "Verifique a proporção." (Sheet, Lista, Exportar e OC);
//  · produto recebido (ou CQ confirmado): a planejada não muda mais e a tela mostra "Planejada × Real";
//  · custo fechado: a OC segue editável, mas a grade não chega ao produto nem ao card; reabrir o custo nunca é barrado pela grade;
//  · lacrado: o espelho herda a trava; a grade da OC só chega quando o Lacrado é reaberto (o aviso “O card está lacrado: …” é do REABRIR O CUSTO, nunca do Salvar da OC);
//  · Explosão: a planejada acompanha, a enviada só muda no Salvar confirmado; a Integração muda valores, não formato.
//  · rótulos de tela só os que a tela TEM: a coluna da grade é “Total” (campo editável em cada cor; não existe “Total por cor”); na OC a cor sem nome é “1 · —” (“Cor N” só no Exportar, na janela da Explosão e nas mensagens de recusa do card e da Lista);
//  · OC com produto lacrado: a tela trava a pedida, o total, as cores e a proporção do item não recebido, e o Salvar é RECUSADO (não pula) se a pedida ou o total mudarem; o Manual NÃO oferece “trocar só a cor” (a tela não deixa); integrável/integrado recusa cor acrescentada, trocada ou tirada.
// Os textos de aviso são os MESMOS das telas: vêm de `@/lib/grade-comprado` e `@/lib/fechamento` (o Manual não se afasta deles).
// Molde: `manual-e1-grade.test.ts` / `manual-lacrado-trava-grade.test.ts`. Quem lê o Manual é a equipe da loja: português simples, sem termo de programação.
import { describe, it, expect } from "vitest";
import { conteudoDaTela, CONTEUDO_TELAS } from "@/lib/manual/tipos-conteudo";
import {
  TEXTO_VERIFIQUE_PROPORCAO,
  TEXTO_GRADE_REAL_EXISTE,
  TEXTO_OC_DIFERE_CUSTO_FECHADO,
  TEXTO_SEM_PROPORCAO,
  TEXTO_EXPLOSAO_DIFERE_CARD,
  textoAvisoGradePelaOc,
} from "@/lib/grade-comprado";
import { TEXTO_GRADE_OC_CARD_LACRADO } from "@/lib/fechamento";
import { textoPedidoLacrado } from "@/lib/lacrado";

const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string) => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return JSON.stringify(v!.ajuda);
};
const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));

const PLAN = "criacao_planejamento";
const PA = "criacao_produto_acabado";
const PI = "criacao_produto_importado";
const OC_PA = "entrada_oc_p_acabado";
const OC_PI = "entrada_oc_p_importado";
const EXPLOSAO = "producao_explosao";
const EXPORTAR = "exportar_dados";

/** Nada de termo de programação nos verbetes novos (a equipe da loja não os conhece). */
const JARGAO = /gatilho|trigger|RPC|migration|jsonb|deploy|banco de dados|booleano|payload|query|\bAPI\b|mirror|rollback|\bmd5\b/i;
/** O aviso de OC é o da tela: "Ajuste pela OC nº X." */
const AVISO_OC = textoAvisoGradePelaOc("BELDIV-00123");
/** A faixa que a OC mostra no item de produto lacrado (e a recusa do Salvar): é a da tela, não um texto à parte. */
const PEDIDO_LACRADO = textoPedidoLacrado({ porNome: "Fulano" });
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** O aviso “O card está lacrado: …” só sai ao REABRIR O CUSTO com o card lacrado: toda ocorrência dele no texto tem de vir logo depois de “reabrir o custo … com o card ainda lacrado”. */
function avisoCardLacradoSoNoReabrirCusto(t: string) {
  const ocorrencias = t.split(TEXTO_GRADE_OC_CARD_LACRADO).length - 1;
  const noReabrirCusto = (t.match(new RegExp("reabrir o custo[^“”]*com o card ainda lacrado[^“”]*“" + esc(TEXTO_GRADE_OC_CARD_LACRADO), "g")) ?? []).length;
  expect(ocorrencias, "o aviso do card lacrado tem de aparecer").toBeGreaterThan(0);
  expect(noReabrirCusto, "toda ocorrência do aviso do card lacrado vem depois de “reabrir o custo … com o card ainda lacrado”").toBe(ocorrencias);
}
/** O que a TELA da OC faz com o produto lacrado: trava, e o Salvar é recusado (não “pula”); nunca “trocar só a cor passa”. */
function lacradoNaOcTravaERecusa(t: string) {
  expect(t).toMatch(/a tela da OC trava a grade pedida, a quantidade total, as cores e a proporção do item/);
  expect(t).toContain(PEDIDO_LACRADO);
  expect(t).toMatch(/o Salvar é recusado com esse (mesmo )?aviso/);
  expect(t).toMatch(/nada é gravado/);
  expect(t).not.toMatch(/trocar só a cor/i);
  expect(t).not.toMatch(/só é recusado quando muda/);
  expect(t).not.toMatch(/a grade da OC não chega ao produto nem ao card: “/);
  // T13 M-2: a volta do "pulo" por reescrita (sem os dois-pontos e as aspas) também falha — só junto da palavra "lacrad…" (o custo FECHADO diz isso de verdade, noutra frase)
  expect(t).not.toMatch(/lacrad[^.]{0,80}não chega ao produto nem ao card/i);
  expect(t).not.toMatch(/Card lacrado: “O card está lacrado/);
}

describe("Manual × E2 — o 'Aplicar ao modelo' saiu e não é citado", () => {
  it("nenhuma tela do Manual cita o 'Aplicar ao modelo' nem a opção que 'reaplica' a grade ao card", () => {
    const tudo = JSON.stringify(CONTEUDO_TELAS);
    expect(tudo).not.toMatch(/Aplicar ao modelo/i);
    expect(tudo).not.toMatch(/reaplica a quantidade e as cores ao card/);
  });
  it("o verbete do lacrado do Produto Acabado não promete mais a opção do menu ⋯ e diz que a grade do card também vale", () => {
    const t = ajuda(PA, "variantes-grade", "lacrado");
    expect(t).not.toMatch(/reaplica/);
    expect(t).toMatch(/a grade do produto e a do card andam juntas/);
  });
});

describe("Manual × E2 — Produto Acabado e Produto Importado (Variantes e grade)", () => {
  for (const [tela, nome] of [[PA, "Produto Acabado"], [PI, "Produto Importado"]] as const) {
    it(`${nome}: os 4 verbetes novos existem e sem jargão`, () => {
      const campos = secao(tela, "variantes-grade")!.campos!.map((c) => c.campo);
      for (const c of ["grade_mao_dupla", "grade_proporcao_confere", "grade_com_oc", "grade_real"]) expect(campos, c).toContain(c);
      for (const c of ["grade_mao_dupla", "grade_proporcao_confere", "grade_com_oc", "grade_real"]) expect(ajuda(tela, "variantes-grade", c)).not.toMatch(JARGAO);
    });
    it(`${nome}: mão dupla sem botão; zerar a cor apaga a Programada dela; cor nova só se cria no produto; peso não muda; sem proporção recusa`, () => {
      const t = ajuda(tela, "variantes-grade", "grade_mao_dupla");
      expect(t).toMatch(/a grade do produto e a do card andam juntas/);
      expect(t).toMatch(/sem botão/);
      expect(t).toMatch(/ou as duas valem, ou nenhuma/);
      expect(t).toMatch(/Programada/);
      expect(t).toMatch(/quantidade 0/);
      expect(t).toMatch(/cores se criam no produto/);
      expect(t).toMatch(/O peso da cor não muda/);
      expect(t).toMatch(/Redistribuir por peso/);
      expect(t).toContain(TEXTO_SEM_PROPORCAO);
      expect(t).toMatch(/um produto só|no máximo um produto/);
    });
    it(`${nome}: 'Verifique a proporção' — a cor é marcada com a linha certa; cor na proporção com outra quantidade passa; Acessórios sempre passa`, () => {
      const t = ajuda(tela, "variantes-grade", "grade_proporcao_confere");
      expect(t).toContain(TEXTO_VERIFIQUE_PROPORCAO);
      expect(t).toMatch(/Sheet/);
      expect(t).toMatch(/Lista/);
      expect(t).toMatch(/Exportar dados/);
      expect(t).toMatch(/OC/);
      expect(t).toMatch(/é aceita/);
      expect(t).toMatch(/Acessórios/);
      expect(t).toMatch(/a coluna “Total” da grade do produto comprado é um campo em cada cor/);
    });
    it(`${nome}: com OC, a OC manda — 'Ajuste pela OC nº X.', cores, peso, custo fechado, reabrir, lacrado, tirar da OC`, () => {
      const t = ajuda(tela, "variantes-grade", "grade_com_oc");
      expect(t).toContain(AVISO_OC.replace("BELDIV-00123", "X"));
      expect(t).toMatch(/só para leitura/);
      expect(t).toMatch(/cor acrescentada na OC/);
      expect(t).toMatch(/peso de uma cor que já existe/);
      expect(t).toContain(TEXTO_OC_DIFERE_CUSTO_FECHADO);
      expect(t).toMatch(/reabrir o custo/);
      expect(t).toMatch(/nunca é barrado/);
      lacradoNaOcTravaERecusa(t);
      avisoCardLacradoSoNoReabrirCusto(t);
      expect(t).toMatch(/Tirar da OC/);
      expect(t).toMatch(/cada item manda só na grade do próprio produto/);
      // lacrado: a tela da OC trava a pedida/total/cores/proporção do item não recebido e o Salvar é recusado se a pedida ou o total mudarem; integrável/integrado recusa mudar as cores
      expect(t).toMatch(/Produto lacrado: a tela da OC trava a grade pedida, a quantidade total, as cores e a proporção do item ainda não recebido, e o Salvar é recusado se a pedida ou o total mudarem/);
      expect(t).toMatch(/Produto integrável ou integrado não aceita cor acrescentada, trocada ou tirada pela OC/);
      expect(t).not.toMatch(/integrado ou lacrado recusa/);
      // a edição desfeita quando a OC chega vale na tela do produto, na Lista e no Sheet do card; no Exportar a célula volta ao valor salvo quando o Salvar é recusado
      expect(t).toMatch(/na tela do produto, na Lista ou no Sheet do card/);
      expect(t).not.toMatch(/ou no Exportar dados\), a sua edição/);
      expect(t).toMatch(/No Exportar dados a prévia não fica sabendo da OC na hora/);
    });
    it(`${nome}: recebido ou CQ confirmado — a planejada não muda mais e a tela mostra 'Planejada × Real' (Real só do CAD)`, () => {
      const t = ajuda(tela, "variantes-grade", "grade_real");
      expect(t).toContain(TEXTO_GRADE_REAL_EXISTE);
      expect(t).toMatch(/Planejada × Real/);
      expect(t).toMatch(/Controle de Qualidade/);
      expect(t).toMatch(/A grade real ainda não foi lançada/);
    });
  }
  it("Importado: a soma das cores tem de bater com a quantidade total", () => {
    expect(ajuda(PI, "variantes-grade", "grade_proporcao_confere")).toMatch(/soma das cores/);
  });
  it("Produto Acabado e Importado dizem que 'Fazer pedido' e 'Adicionar produto' nascem iguais ao produto (nada muda)", () => {
    expect(ajuda(PA, "variantes-grade", "grade_com_oc")).toMatch(/“Fazer pedido” e “Adicionar produto”/);
  });
});

describe("Manual × E2 — Planejamento (card comprado)", () => {
  it("verbete 'grade_comprado' em 'bom': Sheet, Lista e Exportar; Salvar em lote 'REF – Nome'; Origem; um produto por card; produto sem card", () => {
    const t = ajuda(PLAN, "bom", "grade_comprado");
    expect(t).toMatch(/Produto Acabado e Importado/);
    expect(t).toContain(TEXTO_VERIFIQUE_PROPORCAO);
    expect(t).toContain(AVISO_OC.replace("BELDIV-00123", "X"));
    expect(t).toMatch(/Planejada × Real/);
    expect(t).toMatch(/REF – Nome/);
    expect(t).toMatch(/Origem/);
    expect(t).toMatch(/dois passos/);
    expect(t).toMatch(/no máximo um produto/);
    expect(t).toContain("O card foi salvo, mas o produto não foi criado.");
    expect(t).toMatch(/sem card/);
    expect(t).toMatch(/desfeita/);
    expect(t).toMatch(/a coluna “Total” de cada cor é um campo/);
    expect(t).toContain("A linha desta cor não segue a proporção do produto.");
    expect(t).toMatch(/Usar sugestão/);
    // produto criado JÁ LIGADO ao card numa operação só (Deploy E, parte b): recusou, nada é criado; não existe mais a exclusão sozinha do produto recém-criado
    expect(t).toMatch(/criado já ligado ao card, numa operação só/);
    expect(t).toMatch(/nada é criado e a tela mostra o motivo da recusa/);
    expect(t).toMatch(/Não sobra produto solto sem card/);
    expect(t).not.toMatch(/exclui sozinha/);
    expect(t).not.toMatch(JARGAO);
  });
  it("o verbete do lacrado explica que reabrir leva a grade da OC ao produto e ao card, e que o aviso do card lacrado é o de reabrir o CUSTO (não o do Salvar da OC)", () => {
    const t = ajuda(PLAN, "info", "lacrado");
    avisoCardLacradoSoNoReabrirCusto(t);
    expect(t).toMatch(/o pedido da OC não muda enquanto o card está lacrado/);
    expect(t).not.toMatch(/Produto comprado numa OC: “O card está lacrado/);
    expect(t).toMatch(/ao reabrir o lacrado, a grade da OC passa ao produto e ao card/i);
  });
});

describe("Manual × E2 — OC de Produto Acabado e de Produto Importado", () => {
  for (const [tela, nome] of [[OC_PA, "OC de Produto Acabado"], [OC_PI, "OC de Produto Importado"]] as const) {
    it(`${nome}: 'oc_manda_grade' — a OC manda em quantidade e cores; proporção conferida; item sem produto; cor sem nome; custo fechado; reabrir`, () => {
      const t = ajuda(tela, "produtos", "oc_manda_grade");
      expect(t).toMatch(/a OC manda na grade/);
      expect(t).toContain(TEXTO_VERIFIQUE_PROPORCAO);
      expect(t).toMatch(/Usar sugestão/);
      expect(t).toMatch(/O campo “Total” de cada cor refaz a linha da cor pela proporção/);
      expect(t).toMatch(/cor acrescentada/);
      expect(t).toContain(TEXTO_OC_DIFERE_CUSTO_FECHADO);
      expect(t).toMatch(/reabrir o custo/);
      expect(t).toMatch(/nunca é barrado/);
      expect(t).toContain("Item sem produto: preencha a grade cor a cor.");
      // a cor sem nome sai como a tela mostra (“posição · nome”), nunca “Cor 1” (isso é do Exportar e da janela da Explosão)
      expect(t).toMatch(/cor sem nome aparece como “1 · —”/);
      expect(t).not.toMatch(/Cor 1/);
      // lacrado: a tela da OC trava a pedida/total/cores/proporção do item não recebido e o Salvar é recusado se a pedida ou o total mudarem; integrável/integrado recusa mudar as cores
      expect(t).toMatch(/Produto lacrado: a tela da OC trava a grade pedida, a quantidade total, as cores e a proporção do item ainda não recebido, e o Salvar é recusado se a pedida ou o total mudarem/);
      expect(t).not.toMatch(/trocar só a cor/i);
      expect(t).not.toMatch(/só é recusado quando muda/);
      expect(t).toMatch(/Produto integrável ou integrado não aceita cor acrescentada, trocada ou tirada pela OC/);
      expect(t).not.toMatch(/integrado ou lacrado recusa/);
      expect(t).toContain(TEXTO_SEM_PROPORCAO);
      expect(t).toMatch(/recebido/);
      expect(t).toMatch(/nunca muda o peso/);
      expect(t).not.toMatch(JARGAO);
    });
    it(`${nome}: o verbete do lacrado diz que a tela trava o pedido e o Salvar é recusado; o aviso do card lacrado é o de reabrir o custo; a grade da OC só chega ao reabrir o Lacrado`, () => {
      const t = ajuda(tela, "como-usar", "lacrado");
      lacradoNaOcTravaERecusa(t);
      avisoCardLacradoSoNoReabrirCusto(t);
      expect(t).toMatch(/ao reabrir o lacrado, a grade da OC passa ao produto e ao card/i);
      // T13 M-1: o aviso “Pedido travado…” só vive no item NÃO recebido; o recebido não o mostra (a frase não pode sugerir o contrário)
      expect(t).toMatch(/No item já recebido esse aviso não aparece: ficam travadas só a grade pedida e a quantidade total/);
      expect(t).not.toMatch(/o item já recebido mantém travadas só a pedida e o total\), com o aviso/);
    });
    it(`${nome}: a explicação da grade pedida já diz que a proporção é conferida`, () => {
      expect(txt(tela)).toMatch(/a proporção é conferida/);
    });
  }
});

describe("Manual × E2 — Explosão e Exportar dados", () => {
  it("Explosão: a planejada do comprado acompanha o card; a enviada só muda no Salvar confirmado; Cancelar não manda nada", () => {
    const t = ajuda(EXPLOSAO, "separar-enviar", "grade_do_comprado");
    expect(t).toContain(TEXTO_EXPLOSAO_DIFERE_CARD);
    expect(t).toMatch(/grade real provisória/);
    expect(t).toMatch(/Enviado para PCP/);
    expect(t).toMatch(/confirmação/);
    expect(t).toMatch(/Cancelar/);
    expect(t).toMatch(/relê a grade do card/);
    // revisão final (d): a releitura é SEMPRE (também sem diferença na janela) e a janela repete o aviso de que não conferiu
    expect(t).toMatch(/sempre relê a grade do card antes de mandar/);
    expect(t).toContain("Não foi possível conferir a grade do card.");
    expect(t).not.toMatch(JARGAO);
  });
  it("Exportar dados: a grade recusada por OC ou por recebimento volta ao valor salvo; fora da proporção também é recusada", () => {
    const t = txt(EXPORTAR);
    expect(t).toMatch(/volta ao valor salvo/);
    expect(t).toContain(TEXTO_VERIFIQUE_PROPORCAO);
    expect(t).toMatch(/numa OC/);
    // no Exportar a cor sem nome sai “Cor N” (pela posição na lista de cores do produto)
    expect(t).toMatch(/Cor 1/);
  });
});

describe("Manual × E2 — rótulos que a tela não tem não entram no Manual", () => {
  it("nenhum verbete de grade do comprado cita “Total por cor” (a coluna e o campo se chamam “Total”)", () => {
    for (const tela of [PLAN, PA, PI, OC_PA, OC_PI]) expect(txt(tela), tela).not.toMatch(/Total por cor/);
  });
});
