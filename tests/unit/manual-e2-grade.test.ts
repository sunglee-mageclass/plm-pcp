// Manual × E2 "grade do Produto Acabado/Importado ↔ card em mão dupla" (Deploy E parte d, 27/dez/2026, Task 13). O texto do Manual descreve o que as telas e o banco FAZEM:
//  · sem OC, a grade do produto e a do card andam juntas a cada Salvar (sem botão); o "Aplicar ao modelo" saiu e NÃO é citado em nenhum lugar do Manual;
//  · com OC encomendada, a OC manda (quantidade, cores, proporção); produto e card só leem, com "Ajuste pela OC nº X.";
//  · cor fora da proporção barra o Salvar com "Verifique a proporção." (Sheet, Lista, Exportar e OC);
//  · produto recebido (ou CQ confirmado): a planejada não muda mais e a tela mostra "Planejada × Real";
//  · custo fechado: a OC segue editável, mas a grade não chega ao produto nem ao card; reabrir o custo nunca é barrado pela grade;
//  · lacrado: o espelho herda a trava; a grade da OC só chega quando o Lacrado é reaberto;
//  · Explosão: a planejada acompanha, a enviada só muda no Salvar confirmado; a Integração muda valores, não formato.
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
      expect(t).toContain(TEXTO_GRADE_OC_CARD_LACRADO);
      expect(t).toMatch(/Tirar da OC/);
      expect(t).toMatch(/cada item manda só na grade do próprio produto/);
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
    expect(t).not.toMatch(JARGAO);
  });
  it("o verbete do lacrado explica que reabrir leva a grade da OC ao produto e ao card, e a frase da tela para o card lacrado com OC", () => {
    const t = ajuda(PLAN, "info", "lacrado");
    expect(t).toContain(TEXTO_GRADE_OC_CARD_LACRADO);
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
      expect(t).toMatch(/Total por cor/);
      expect(t).toMatch(/cor acrescentada/);
      expect(t).toContain(TEXTO_OC_DIFERE_CUSTO_FECHADO);
      expect(t).toMatch(/reabrir o custo/);
      expect(t).toMatch(/nunca é barrado/);
      expect(t).toContain("Item sem produto: preencha a grade cor a cor.");
      expect(t).toMatch(/Cor 1/);
      expect(t).toContain(TEXTO_SEM_PROPORCAO);
      expect(t).toMatch(/recebido/);
      expect(t).toMatch(/nunca muda o peso/);
      expect(t).not.toMatch(JARGAO);
    });
    it(`${nome}: o verbete do lacrado diz que o card lacrado só recebe a grade da OC quando o Lacrado é reaberto`, () => {
      const t = ajuda(tela, "como-usar", "lacrado");
      expect(t).toContain(TEXTO_GRADE_OC_CARD_LACRADO);
      expect(t).toMatch(/ao reabrir o lacrado, a grade da OC passa ao produto e ao card/i);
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
    expect(t).toMatch(/Enviada para PCP/);
    expect(t).toMatch(/confirmação/);
    expect(t).toMatch(/Cancelar/);
    expect(t).toMatch(/relê a grade do card/);
    expect(t).not.toMatch(JARGAO);
  });
  it("Exportar dados: a grade recusada por OC ou por recebimento volta ao valor salvo; fora da proporção também é recusada", () => {
    const t = txt(EXPORTAR);
    expect(t).toMatch(/volta ao valor salvo/);
    expect(t).toContain(TEXTO_VERIFIQUE_PROPORCAO);
    expect(t).toMatch(/numa OC/);
  });
});
