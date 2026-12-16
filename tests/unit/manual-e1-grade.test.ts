// Manual × E1 "grade única do card" (dez/2026, Task 11 da frente E1). Mapa de impacto: o texto do Manual descreve o que as telas e o banco FAZEM
// de verdade — Planejamento (Ficha de materiais › Grade: total = soma, "fora da proporção", "não fecha", cor nova), Plan. Tecido (Salvar único,
// cor não usada, card travado, grade refeita pela proporção, distribuição por loja refeita, forro "atende a", Replicar), Produto Acabado/Importado e
// OC de Produto Acabado (conta do "maior resto") e Direcionamento (divisão por % entre lojas). Padrão de `manual-status-lacrado-molde.test.ts`.
// Desenho: docs/superpowers/specs/2026-12-15-e1-grade-unica-design.md (§5, §8).
import { describe, it, expect } from "vitest";
import { conteudoDaTela, CONTEUDO_TELAS } from "@/lib/manual/tipos-conteudo";

const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));
const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string) => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return JSON.stringify(v!.ajuda);
};
const introDe = (pageKey: string, secaoId: string) => JSON.stringify(secao(pageKey, secaoId)?.intro ?? []);

describe("Manual — Planejamento › Ficha de materiais: grade única (total = soma dos tamanhos, maior resto)", () => {
  it("'grade': o total é a soma dos tamanhos e a conta do maior resto (74 em 1-2-3-3-0-0 = 8/16/25/25/0/0), a mesma em todas as telas", () => {
    const t = ajuda("criacao_planejamento", "bom", "grade");
    expect(t).toMatch(/o total é a soma dos tamanhos/);
    expect(t).toMatch(/maior resto/);
    expect(t).toMatch(/maior fração/);
    expect(t).toMatch(/empate[^"]*primeiro tamanho|primeiro tamanho[^"]*empate/); // desempate
    expect(t).toMatch(/74 peças/);
    expect(t).toMatch(/8 \/ 16 \/ 25 \/ 25 \/ 0 \/ 0/);
    // a mesma conta no Planejamento, Plan. Tecido, CAD, produto de revenda/importado e Direcionamento
    for (const tela of ["Plan. Tecido", "CAD", "Produto Acabado", "Produto Importado", "Direcionamento"]) expect(t, tela).toContain(tela);
  });

  it("'grade_avisos': âmbar 'fora da proporção' (pode salvar, total = soma) e vermelho 'não fecha' (total ≠ soma)", () => {
    const t = ajuda("criacao_planejamento", "bom", "grade_avisos");
    expect(t).toMatch(/fora da proporção/);
    expect(t).toMatch(/âmbar/);
    expect(t).toMatch(/pode salvar/);
    expect(t).toMatch(/10 \/ 20 \/ 30 \/ 31/);
    expect(t).toMatch(/total 91/);
    expect(t).toMatch(/não fecha/);
    expect(t).toMatch(/vermelho/);
    expect(t).toMatch(/total da cor é diferente da soma dos tamanhos/);
    expect(t).toMatch(/refeitos pela proporção/); // o Plan. Tecido muda o pç de uma cor fora da proporção
    expect(t).toMatch(/distribuída por loja[^"]*célula[^"]*à mão/); // na cor distribuída só acende com célula corrigida à mão
  });

  it("'grade_cor_nova': cor sem linha abre vazia (não copia), cor acrescentada acompanha a 1ª até você editar, cores depois de um buraco aparecem", () => {
    const t = ajuda("criacao_planejamento", "bom", "grade_cor_nova");
    expect(t).toMatch(/abre vazia/);
    expect(t).toMatch(/não copia/);
    expect(t).toMatch(/acrescenta[^"]*acompanha a grade da 1ª cor/);
    expect(t).toMatch(/enquanto você não editar/);
    expect(t).toMatch(/para de acompanhar/);
    expect(t).toMatch(/todas as cores do Tecido 1 aparecem na grade, mesmo que a numeração pule um número/i);
  });

  it("'grade_por_fase': a Programada nunca some e a 1ª grade com peças depois da Ordem de Criação guarda a meta", () => {
    const t = ajuda("criacao_planejamento", "bom", "grade_por_fase");
    expect(t).toMatch(/Programada/);
    expect(t).toMatch(/nunca some/);
    expect(t).toMatch(/primeira grade com peças/);
    expect(t).toMatch(/Ordem de Criação/);
  });
});

describe("Manual — Plan. Tecido: Salvar único, cards só leitura e avisos de grade refeita", () => {
  it("'salvar-passos': Salvar grava o plano e os cards juntos (tudo ou nada); card lançado / na Explosão / custo fechado é só leitura e o Salvar passa por ele", () => {
    const t = ajuda("criacao_plan_tecido", "como-usar", "salvar-passos");
    expect(t).toMatch(/Salvar grava o plano e os cards juntos/);
    expect(t).toMatch(/tudo ou nada/);
    expect(t).toMatch(/só leitura/i);
    expect(t).toMatch(/custo fechado/);
    expect(t).toMatch(/lançado/);
    expect(t).toMatch(/Explosão/);
    expect(t).toMatch(/aviso neutro/);
    expect(t).toMatch(/Tirar todas as cores do card\?/);
  });

  it("'salvar-passos': o aviso depois de salvar diz 'refeita pela proporção' e 'distribuição refeita'", () => {
    const t = ajuda("criacao_plan_tecido", "como-usar", "salvar-passos");
    expect(t).toMatch(/refeita pela proporção/);
    expect(t).toMatch(/era 10\/20\/30\/31, agora 10\/20\/30\/30/);
    expect(t).toMatch(/Distribuição por loja refeita/);
    expect(t).toMatch(/distribuição refeita/);
  });

  it("'grade-cor': pç ou proporção mudando refaz os tamanhos; 0 peças = cor não usada (fica na vaga, esmaecida, editável, não vai ao card); Tecido 1 = nº 1 da ficha", () => {
    const t = ajuda("criacao_plan_tecido", "como-usar", "grade-cor");
    expect(t).toMatch(/refaz os tamanhos pela proporção/);
    expect(t).toMatch(/o total da cor é sempre a soma dos tamanhos/);
    expect(t).toMatch(/maior resto/);
    expect(t).toMatch(/fora da proporção/);
    expect(t).toMatch(/0 peças/);
    expect(t).toMatch(/não usada/);
    expect(t).toMatch(/esmaecida/);
    expect(t).toMatch(/não vai para o card/);
    expect(t).toMatch(/Tecido 1 é o tecido de número 1 da ficha/);
  });

  it("Modo Plano: a cor 'do grupo' que vira cor do card nasce limpa (só o pç, tamanhos pela proporção, sem distribuição nem 'atende a' do vizinho)", () => {
    const t = ajuda("criacao_plan_tecido", "modo-plano", "cor_do_grupo");
    expect(t).toMatch(/do grupo/);
    expect(t).toMatch(/nasce limpa/);
    expect(t).toMatch(/só o pç que você digitou/);
    expect(t).toMatch(/não leva os tamanhos, a distribuição nem o “atende a” do card vizinho/);
  });
});

describe("Manual — Plan. Tecido: Distribuir por loja, forro 'atende a' e Replicar", () => {
  it("Distribuir por loja: total/tamanhos mudando refaz a distribuição mantendo a parte de cada loja; digitar a Base cancela; card travado abre só leitura", () => {
    const t = ajuda("criacao_plan_tecido", "distribuir", "distribuir_refeita");
    expect(t).toMatch(/distribuição refeita/);
    expect(t).toMatch(/mantendo a parte de cada loja/);
    expect(t).toMatch(/60 \/ 40/);
    expect(t).toMatch(/72 \/ 48/);
    expect(t).toMatch(/Base/);
    expect(t).toMatch(/digitar a Base/);
    const leitura = ajuda("criacao_plan_tecido", "distribuir", "distribuir");
    expect(leitura).toMatch(/só leitura/i);
    expect(leitura).toMatch(/lançado/);
    expect(leitura).toMatch(/Explosão/);
    expect(leitura).toMatch(/custo fechado/);
  });

  it("Forro/Tecido 2: pç = soma das cores atendidas; se a cor atendida saiu do card a lista vira manual e não se liga sozinha a uma cor nova da mesma cor base", () => {
    const t = ajuda("criacao_plan_tecido", "distribuir", "atende_a");
    expect(t).toMatch(/Atende a/);
    expect(t).toMatch(/soma das cores do Tecido 1 que ela atende/);
    expect(t).toMatch(/saiu do card/);
    expect(t).toMatch(/a lista dele vira manual/);
    expect(t).toMatch(/à mão/);
    expect(t).toMatch(/não se liga sozinho a uma cor nova da mesma cor base/);
  });

  it("Replicar: cor com 0 pç ('não usada') não vai para o novo card", () => {
    const t = introDe("criacao_plan_tecido", "replicar");
    expect(t).toMatch(/0 pç/);
    expect(t).toMatch(/não usada/);
    expect(t).toMatch(/não vão para o novo card/);
    const passos = ajuda("criacao_plan_tecido", "como-usar", "replicar-passos");
    expect(passos).toMatch(/0 pç/);
  });
});

describe("Manual — Produto Acabado/Importado, OC de Produto Acabado e Direcionamento: a mesma conta do maior resto", () => {
  it("Produto Acabado e Produto Importado: 'Proporção da grade' reparte pelo maior resto, empate no primeiro tamanho", () => {
    for (const tela of ["criacao_produto_acabado", "criacao_produto_importado"]) {
      const t = ajuda(tela, "variantes-grade", "grade_proporcao");
      expect(t, tela).toMatch(/maior resto/);
      expect(t, tela).toMatch(/primeiro tamanho/);
    }
  });

  it("OC de Produto Acabado: a grade pedida 'Redistribuir por peso' usa o maior resto", () => {
    const t = ajuda("entrada_oc_p_acabado", "produtos", "grade_variantes");
    expect(t).toMatch(/Redistribuir por peso/);
    expect(t).toMatch(/maior resto/);
  });

  it("Direcionamento: repartir por % entre lojas — a sobra vai para a maior fração e o empate para a loja de maior prioridade (70/20/10 com 8 peças = 6/1/1)", () => {
    const t = ajuda("producao_direcionamento", "distribuir-ref", "regras_percentual");
    expect(t).toMatch(/Repartir por % entre lojas/);
    expect(t).toMatch(/maior resto/);
    expect(t).toMatch(/maior prioridade/);
    expect(t).toMatch(/70 \/ 20 \/ 10/);
    expect(t).toMatch(/8 peças/);
    expect(t).toMatch(/6 \/ 1 \/ 1/);
  });
});

describe("Manual — o que saiu da tela não é citado", () => {
  it("o Plan. Tecido não cita 'Aplicar ao modelo' nem 'salve para gravar' (o Salvar único faz tudo)", () => {
    const t = txt("criacao_plan_tecido");
    expect(t).not.toMatch(/Aplicar ao modelo/i);
    expect(t).not.toMatch(/salve para gravar/i);
  });

  it("nenhuma tela do Manual cita 'Aplicar ao modelo' nem 'salve para gravar'", () => {
    const tudo = JSON.stringify(CONTEUDO_TELAS);
    expect(tudo).not.toMatch(/Aplicar ao modelo/i);
    expect(tudo).not.toMatch(/salve para gravar/i);
  });

  it("o Manual novo não fala da correção dos dados, de gatilho nem de deploy", () => {
    const e1 = [
      ajuda("criacao_planejamento", "bom", "grade"),
      ajuda("criacao_planejamento", "bom", "grade_avisos"),
      ajuda("criacao_planejamento", "bom", "grade_cor_nova"),
      ajuda("criacao_plan_tecido", "como-usar", "salvar-passos"),
      ajuda("criacao_plan_tecido", "como-usar", "grade-cor"),
      ajuda("criacao_plan_tecido", "distribuir", "distribuir_refeita"),
      ajuda("criacao_plan_tecido", "distribuir", "atende_a"),
      ajuda("producao_direcionamento", "distribuir-ref", "regras_percentual"),
    ].join(" ");
    expect(e1).not.toMatch(/correção única|correção dos dados|gatilho|trigger|deploy|migration|backup/i);
  });
});
