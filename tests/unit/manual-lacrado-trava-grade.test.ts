// Manual × Lacrado que TRAVA a grade (dez/2026, Task 9 da frente "Lacrado vira botão Fechar/Reabrir e trava a grade"). O texto do Manual descreve o que as telas
// FAZEM de verdade (conferido no código das telas): Plan. Tecido, Produto Acabado, Produto Importado, as 2 OCs do comprado, o Armário, o Exportar e o Relatório.
// O verbete do botão (`lacrado`, Planejamento › Informações Gerais) e os filtros estão em `manual-status-lacrado-molde.test.ts`.
// Desenho: docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md. Quem lê o Manual é a equipe da loja (estilo, PCP, compras): português simples, sem termo de programação.
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { ROTULO_PERMISSAO_LACRADO, textoGradeLacrada, textoPedidoLacrado } from "@/lib/lacrado";

const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));
const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string) => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return JSON.stringify(v!.ajuda);
};

const PLAN = "criacao_planejamento";
const PT = "criacao_plan_tecido";
const PA = "criacao_produto_acabado";
const PI = "criacao_produto_importado";
const OC_PA = "entrada_oc_p_acabado";
const OC_PI = "entrada_oc_p_importado";

/** Nada de termo de programação nos verbetes novos (a equipe da loja não os conhece). */
const JARGAO = /gatilho|trigger|RPC|migration|jsonb|deploy|banco de dados|booleano|payload|query|\bAPI\b/i;
/** A faixa e o aviso de pedido são os MESMOS textos da tela (vêm de `@/lib/lacrado`): o Manual não se afasta deles. */
const FAIXA_GRADE = textoGradeLacrada({ porNome: "Fulano" });
const FAIXA_PEDIDO = textoPedidoLacrado({ porNome: "Fulano" });

describe("Manual — Plan. Tecido × Produto lacrado", () => {
  it("existe o verbete 'lacrado' (fim de 'como-usar'): só a grade trava, o resto do card fica livre, com a faixa da tela", () => {
    const campos = secao(PT, "como-usar")!.campos!.map((c) => c.campo);
    expect(campos).toContain("lacrado");
    const t = ajuda(PT, "como-usar", "lacrado");
    expect(t).toMatch(/só a grade dele trava/);
    expect(t).toContain(FAIXA_GRADE);
    expect(t).toMatch(/consumo/);
    expect(t).toMatch(/% loss/);
    expect(t).toMatch(/Distribuir por loja/);
    expect(t).toMatch(/só para leitura/);
    expect(t).toMatch(/pç de cada cor/);
    expect(t).toMatch(/proporção/);
    expect(t).toMatch(/uma cor sem peças que vem antes de uma cor com peças[^.]*a grade lacrada mudaria de posição/);
    expect(t).not.toMatch(JARGAO);
  });

  it("'lacrado': 'Limpar slot' de card lacrado fica em cinza; Salvar o plano com outros cards funciona; Replicar gera card aberto; lacre que chega durante a edição", () => {
    const t = ajuda(PT, "como-usar", "lacrado");
    expect(t).toMatch(/Limpar slot/);
    expect(t).toMatch(/reabra o lacrado antes/);
    expect(t).toMatch(/Salvar o plano com outros cards funciona/);
    expect(t).toMatch(/Replicar um card lacrado gera um card novo aberto/);
    expect(t).toMatch(/Se outra pessoa lacrar o produto enquanto você edita/);
    expect(t).toMatch(/o resto do que você digitou continua/);
  });

  it("os passos já existentes apontam o caso do lacrado (distribuir por loja só leitura; salvar), sem dizer 'quadro' no Salvar (guarda antiga)", () => {
    expect(ajuda(PT, "como-usar", "distribuir-passos")).toMatch(/lacrado[^"]*só para leitura|só para leitura[^"]*lacrado/);
    const salvar = ajuda(PT, "como-usar", "salvar-passos");
    expect(salvar).toMatch(/lacrado/);
    expect(salvar).toMatch(/só a grade dele fica travada/);
    expect(salvar).not.toMatch(/quadro/);
    expect(ajuda(PT, "como-usar", "replicar-passos")).toMatch(/nasce aberto/);
  });
});

describe("Manual — Produto Acabado e Produto Importado × Produto lacrado", () => {
  it("Produto Acabado: proporção, quantidade total e quantidade por cor em cinza; a grade do produto e a do card andam juntas; 'Fazer pedido' segue quando o pedido sai igual à grade lacrada", () => {
    const t = ajuda(PA, "variantes-grade", "lacrado");
    expect(t).toMatch(/a proporção, a quantidade total e a quantidade de cada cor ficam em cinza/);
    expect(t).toMatch(/Redistribuir por peso/);
    expect(t).toMatch(/nem tirada/);
    expect(t).toMatch(/a grade do produto e a do card andam juntas a cada Salvar, a trava vale para as duas/);
    expect(t).toMatch(/Distribuir por loja/);
    expect(t).toContain(FAIXA_GRADE);
    expect(t).toMatch(/O botão “Fazer pedido” continua funcionando quando o pedido sai igual à grade lacrada/);
    expect(t).toMatch(/pede para reabrir/);
    expect(t).not.toMatch(JARGAO);
  });

  it("Produto Importado: o mesmo, com o peso de cada cor também em cinza", () => {
    const t = ajuda(PI, "variantes-grade", "lacrado");
    expect(t).toMatch(/a proporção, a quantidade total, a quantidade e o peso de cada cor ficam em cinza/);
    expect(t).toMatch(/Redistribuir por peso/);
    expect(t).toMatch(/nem tirada/);
    expect(t).toMatch(/Distribuir por loja/);
    expect(t).toContain(FAIXA_GRADE);
    expect(t).toMatch(/O botão “Fazer pedido” continua funcionando quando o pedido sai igual à grade lacrada/);
    expect(t).not.toMatch(JARGAO);
  });

  it("os dois verbetes mandam o leitor para a OC (onde o pedido também trava)", () => {
    expect(ajuda(PA, "variantes-grade", "lacrado")).toMatch(/OC de Produto Acabado/);
    expect(ajuda(PI, "variantes-grade", "lacrado")).toMatch(/OC de Produto Importado/);
  });
});

describe("Manual — OC de Produto Acabado e OC de Produto Importado × Produto lacrado", () => {
  for (const [pageKey, nome] of [[OC_PA, "Acabado"], [OC_PI, "Importado"]] as const) {
    it(`OC de Produto ${nome}: o texto fala do lacrado e manda reabrir; o pedido do produto em cinza; os outros produtos e o recebimento seguem livres`, () => {
      const geral = txt(pageKey);
      expect(geral).toMatch(/lacrado/);
      expect(geral).toMatch(/reabra/);
      const t = ajuda(pageKey, "como-usar", "lacrado");
      expect(t).toMatch(/Produto lacrado:/);
      expect(t).toMatch(/[Aa] grade pedida, a quantidade total, a proporção e as cores desse produto aparecem em cinza, com o nome de quem lacrou/);
      expect(t).toContain(FAIXA_PEDIDO); // o aviso que a tela mostra no item travado
      expect(t).toMatch(/a quantidade de cada cor/);
      expect(t).toMatch(/o peso/);
      expect(t).toContain("“Redistribuir por peso” e “Adicionar variante” ficam em cinza, e o botão de tirar uma variante some.");
      expect(t).not.toMatch(/botão de tirar uma variante também/);
      expect(t).toMatch(/Enquanto o produto só está encomendado/);
      expect(t).toMatch(/Depois de recebido nesta OC, a grade pedida e a quantidade total continuam travadas, mas a cor, o apelido, o peso, a quantidade de cada cor e a proporção ficam livres/); // a tela só trava a pedida e a quantidade no item já recebido
      expect(t).toMatch(/Os outros produtos da mesma OC continuam editáveis/);
      expect(t).toMatch(/“Tirar da OC” e o “Excluir” da OC ficam bloqueados enquanto ele estiver lacrado/);
      expect(t).toMatch(/reabra o lacrado/);
      expect(t).toMatch(/O recebimento funciona normalmente/);
      expect(t).toMatch(/continuam livres os valores, o desconto, a nota/);
      expect(t).toMatch(/Com mais de um produto na OC, o caminho é o “Tirar da OC”/);
      expect(t).not.toMatch(JARGAO);
    });

    it(`OC de Produto ${nome}: pedido novo com produto lacrado sai igual à grade lacrada; se outra pessoa lacrar durante a edição, só o pedido volta ao salvo`, () => {
      const t = ajuda(pageKey, "como-usar", "lacrado");
      expect(t).toMatch(/Fazer pedido/);
      expect(t).toMatch(/Adicionar produto/);
      expect(t).toMatch(/desde que o pedido saia igual à grade lacrada/);
      expect(t).toMatch(/pede para reabrir e acertar/);
      expect(t).toMatch(/Se outra pessoa lacrar o produto enquanto você edita a OC/);
      expect(t).toMatch(/só o pedido dele volta ao valor salvo/);
      expect(t).toMatch(/o resto do que você digitou continua/);
    });
  }

  it("OC de Produto Acabado: 'Desvincular OC' do produto também fica em cinza (é tirar o produto do pedido)", () => {
    expect(ajuda(OC_PA, "como-usar", "lacrado")).toMatch(/Quando a OC tem um produto só, o botão “Desvincular OC”/);
  });
});

describe("Manual — Planejamento: Excluir, Importar dados · Armário · Exportar · Relatório × Produto lacrado", () => {
  it("'excluir': produto fechado não se exclui (card, Excluir em lote da lista e Limpar slot do Plan. Tecido); reabre-se antes", () => {
    const t = ajuda(PLAN, "acoes", "excluir");
    expect(t).toMatch(/lacrado/);
    expect(t).toMatch(/Excluir em lote/);
    expect(t).toMatch(/Limpar slot/);
    expect(t).toMatch(/“Excluir produto” do menu “Mais ações” também fica em cinza, mesmo sem Ordem de Compra/); // o produto comprado, na tela dele (510000, item D)
    expect(t).toMatch(/reabra o lacrado antes/);
    expect(t).not.toMatch(JARGAO);
  });

  it("'menu_mais': Importar dados não copia a grade nem o artigo e as cores do tecido num produto lacrado (aparece 'travado: produto lacrado')", () => {
    const t = ajuda(PLAN, "acoes", "menu_mais");
    expect(t).toMatch(/Importar dados/);
    expect(t).toMatch(/travado: produto lacrado/);
  });

  it("Armário: o filtro 'Planejamento' segue o Status que o produto tem guardado e não tem a opção 'Lacrado'", () => {
    const t = ajuda("criacao_armario", "montagem", "variantes");
    expect(t).toMatch(/filtro “Planejamento”/);
    expect(t).toMatch(/Status que o produto tem guardado/);
    expect(t).toMatch(/não tem a opção “Lacrado”/);
    expect(t).toMatch(/no Status que tinha antes de ser fechado/);
    expect(t).toMatch(/ou Reprovado se o Status foi mudado para Reprovado/);
  });

  it("Exportar: o produto de revenda fechado não muda a grade planejada pelo Exportar (o Salvar recusa e manda reabrir o lacrado), sem falar da coluna", () => {
    const t = ajuda("exportar_dados", "colunas", "colunas_status_lacrado_molde");
    expect(t).toMatch(/grade planejada de um produto lacrado também não muda pelo Exportar/);
    expect(t).toMatch(/reabrir o lacrado/);
    expect(t).not.toMatch(/coluna “Lacrado” marcada/); // a condição da coluna marcada NÃO é descrita (o revisor ainda avalia)
  });

  it("nenhuma tela do Manual diz mais que o lacrado 'não trava nada'", () => {
    for (const k of [PLAN, PT, PA, PI, OC_PA, OC_PI, "criacao_desenvolvimento", "exportar_dados", "dashboard_relatorios"]) {
      expect(txt(k), k).not.toMatch(/não trava nada/);
    }
  });
});

describe("Manual — Lacrado: sem travessão (—) no texto dos verbetes do Lacrado", () => {
  // Frases curtas, com dois-pontos, vírgula ou parênteses (pedido da revisão da Task 9).
  const campo = (pageKey: string, id: string) => conteudoDaTela(pageKey).flatMap((s) => s.campos ?? []).find((c) => c.campo === id);
  const VERBETES: Array<[string, string]> = [
    [PLAN, "lacrado"], [PLAN, "status"], [PT, "lacrado"], [PA, "lacrado"], [PI, "lacrado"], [OC_PA, "lacrado"], [OC_PI, "lacrado"],
    ["criacao_armario", "variantes"], ["criacao_desenvolvimento", "filtros"],
  ];
  for (const [pageKey, id] of VERBETES) {
    it(`${pageKey} › ${id}: nenhum travessão`, () => {
      const v = campo(pageKey, id);
      expect(v, `${pageKey} › ${id}`).toBeTruthy();
      expect(JSON.stringify(v!.ajuda)).not.toMatch(/—/);
    });
  }

  it("a permissão do botão usa o nome da tela, “Fechar/reabrir lacrado”", () => {
    expect(ROTULO_PERMISSAO_LACRADO).toBe("Fechar/reabrir lacrado");
  });
});
