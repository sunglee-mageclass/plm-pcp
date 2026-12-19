// Manual × perda na quantidade necessária + "a separar/a enviar" que nasce vazio + % Loss padrão da loja (frente Loss, Task 12). O texto do Manual descreve o que as telas e
// o servidor FAZEM de verdade — conferido no código e nas migrations 400000 a 450000, não no desenho:
//  · Explosão (aviamento e insumo): "Qtd necessária" = consumo × peças × (1 + perda); "A separar/enviar" chega VAZIO; vazio = ninguém conferiu, 0 = "conferi e não vai";
//    "Usar planejada" (por linha e "em tudo") copia a necessária COM a perda, em 2 casas; o envio para o PCP não sai com linha vazia (a tela diz quais faltam); o Salvar aceita vazio;
//    o estoque baixa SÓ o que foi informado; cada mudança vai para a Auditoria;
//  · mudar o produto depois de chegar à Explosão: a grade NÃO esvazia o número conferido; aviamento/insumo/cor novo chega vazio; o que saiu some (e vai à Auditoria);
//    produto devolvido ao Desenvolvimento e reenviado chega vazio de novo (se ainda não foi ao PCP);
//  · fichas impressas: "Quantidade Planejada" com a perda; "a enviar" que ninguém conferiu sai em branco, 0 sai 0,00, só o total conferido é repartido entre os tamanhos;
//  · Estoque de Aviamento: o Reservado conta a perda (como o tecido); a baixa é só o informado;
//  · % Loss padrão (Config da Loja): só LINHAS NOVAS; nada que já existe muda; "Aplicar tecido" mantém o % de quem já tinha material; Duplicar/Importar dados/Replicar copiam a origem.
// Padrão de `manual-foto-hierarquia.test.ts` (ajudantes por seção, guarda de jargão, parágrafo curto). Desenho: docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md (§8, §12.9).
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);
const ajuda = (pageKey: string, secaoId: string, campo: string): string => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  return JSON.stringify(v!.ajuda);
};
/** Os itens do 1º bloco "lista" ou "passos" de um verbete, na ordem da tela. */
const itensDe = (pageKey: string, secaoId: string, campo: string, tipo: "lista" | "passos"): string[] => {
  const v = verbete(pageKey, secaoId, campo);
  expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
  const b = v!.ajuda.find((x) => x.tipo === tipo) as { itens: string[] } | undefined;
  expect(b, `${campo}: bloco ${tipo}`).toBeTruthy();
  return b!.itens;
};
const pagina = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));

const EXP = "producao_explosao";
const AVI = "entrada_oc_aviamento";
const PL = "criacao_planejamento";
const PT = "criacao_plan_tecido";
const INS = "cadastro_etiquetas";

// Os verbetes que esta frente escreve ou reescreve (a guarda de jargão e de frase curta vale para TODOS).
const VERBETES: Array<[string, string, string]> = [
  [EXP, "como-usar", "enviar-corte"],
  [EXP, "como-usar", "conferencia"],
  [EXP, "como-usar", "usar_planejada"],
  [EXP, "como-usar", "mudou_depois"],
  [EXP, "como-usar", "revenda"],
  [EXP, "separar-enviar", "metragem"],
  [EXP, "separar-enviar", "aviamentos_separar"],
  [EXP, "separar-enviar", "insumos_enviar"],
  [EXP, "separar-enviar", "ficha_impressa"],
  [AVI, "estoque", "fisico"],
  [AVI, "estoque", "reservado"],
  [AVI, "estoque", "previsto"],
  [PL, "bom", "aviamentos"],
  [PL, "bom", "insumos"],
  [PL, "bom", "loss_padrao"],
  [PL, "bom", "grade_quem_le"],
  [PL, "acoes", "enviar_explosao"],
  [PT, "modo-plano", "perda"],
  [INS, "como-usar", "vincular_tamanho"],
  [INS, "tamanhos", "vincular_tamanho"],
];

describe("Manual — Explosão › Como usar: a quantidade necessária conta a perda e o 'a separar/enviar' chega vazio", () => {
  const passos = () => itensDe(EXP, "como-usar", "enviar-corte", "passos").join(" | ");

  it("o passo a passo diz que a 'Qtd necessária' já conta a perda: consumo por peça × peças × (1 + perda)", () => {
    expect(passos()).toMatch(/Qtd necessária/);
    expect(passos()).toMatch(/consumo por peça × peças × \(1 \+ perda\)/);
  });

  it("diz que a coluna 'A separar/enviar' chega vazia, que se digita o que vai sair (ou 'Usar planejada') e que 0 = o item não vai", () => {
    const t = passos();
    expect(t).toMatch(/A separar\/enviar/);
    expect(t).toMatch(/chega vazia/);
    expect(t).toMatch(/Usar planejada/);
    expect(t).toMatch(/digite 0/i);
  });

  it("diz que o envio não sai com linha vazia (a tela mostra quais faltam) e que só o que foi informado baixa o estoque", () => {
    const t = passos();
    expect(t).toMatch(/linha vazia/);
    expect(t).toMatch(/quais são/);
    expect(t).toMatch(/o envio não sai/);
    expect(t).toMatch(/só do que você informou/);
  });

  it("nenhuma frase da Explosão diz mais que a necessidade 'já vem preenchida' / 'ajuste se precisar'", () => {
    const t = pagina(EXP);
    for (const velho of ["já vem calculada", "já vem preenchida", "Ajuste, se precisar", "ajusta o quanto vai de fato sair", "ajustar o que de fato vai sair", "você ajusta a metragem"]) {
      expect(t, velho).not.toContain(velho);
    }
  });

  it("'Vazio, 0 e conferido': vazio = ninguém conferiu, 0 = conferi e não vai; o sistema não preenche sozinho; o Salvar aceita vazio e só o envio exige tudo", () => {
    const a = ajuda(EXP, "como-usar", "conferencia");
    expect(a).toMatch(/Vazio quer dizer que ninguém conferiu/);
    expect(a).toMatch(/0 quer dizer “conferi e não vai”/);
    expect(a).toMatch(/não preenche nada sozinho/);
    expect(a).toMatch(/salvar com linhas vazias/);
    expect(a).toMatch(/Só o envio para o PCP exige tudo informado/);
    expect(a).toMatch(/o botão de enviar não aparece/);
  });

  it("'Vazio, 0 e conferido': só o que foi informado dá baixa (0 baixa 0; vazio não baixa nada) e cada mudança fica na Auditoria com quem e quando", () => {
    const a = ajuda(EXP, "como-usar", "conferencia");
    expect(a).toMatch(/baixa só o que foi informado/);
    expect(a).toMatch(/0 baixa 0/);
    expect(a).toMatch(/Auditoria/);
    expect(a).toMatch(/quem fez e quando/);
  });

  it("'Vazio, 0 e conferido': só o produto que chega à Explosão vem vazio — o que já estava preenchido continua como está", () => {
    const a = ajuda(EXP, "como-usar", "conferencia");
    expect(a).toMatch(/chegam à Explosão vêm vazios/);
    // exceção real do estoque de insumo (revenda/importado saem pelas peças recebidas até o envio ao PCP): a regra "só o informado baixa" não pode ser dita sem ela
    expect(a).toMatch(/insumo de um produto de revenda ou importado sai do estoque pelas peças recebidas, sem contar a perda, até o envio para o PCP/);
    expect(a).toMatch(/já estava preenchido/);
  });

  it("'Usar planejada': existe nos três blocos; em aviamento e insumo copia a Qtd necessária COM a perda, em 2 casas, e o 'em tudo' troca o que já foi digitado; no tecido copia a metragem planejada", () => {
    const a = ajuda(EXP, "como-usar", "usar_planejada");
    expect(a).toMatch(/nos três blocos/);
    expect(a).toMatch(/Usar planejada em tudo/);
    expect(a).toMatch(/Qtd necessária/);
    expect(a).toMatch(/já com a perda/);
    expect(a).toMatch(/2 casas/);
    expect(a).toMatch(/172,536 vira 172,54/);
    expect(a).toMatch(/troca o que já estiver digitado/);
    expect(a).toMatch(/No tecido[^"]*metragem planejada/);
  });

  it("'Usar planejada' só aparece com a tela em edição (botão Editar) e fica desligado enquanto a quantidade necessária ainda não foi calculada", () => {
    const a = ajuda(EXP, "como-usar", "usar_planejada");
    expect(a).toMatch(/em edição/);
    expect(a).toMatch(/Editar/);
    expect(a).toMatch(/ainda não foi calculada/);
    expect(a).toMatch(/desligado/);
    expect(a).not.toMatch(/modo de edição/);
  });

  it("'Usar planejada': um botão por linha em aviamento e insumo, um por tecido no tecido, e o 'em tudo' no alto de cada bloco", () => {
    const a = ajuda(EXP, "como-usar", "usar_planejada");
    expect(a).toMatch(/Em aviamento e insumo há um por linha/);
    expect(a).toMatch(/No tecido há um por tecido/);
    expect(a).toMatch(/no alto do bloco/);
    expect(a).toMatch(/troca só o que é dele/);
  });
});

describe("Manual — Explosão › Mudar o produto depois de ele chegar à Explosão", () => {
  const itens = () => itensDe(EXP, "como-usar", "mudou_depois", "lista");
  const a = () => ajuda(EXP, "como-usar", "mudou_depois");

  it("grade: o número informado NÃO muda sozinho (só a Qtd necessária muda) e a pessoa precisa conferir de novo", () => {
    const g = itens().find((i) => /grade/.test(i));
    expect(g, "item da grade").toBeTruthy();
    expect(g).toMatch(/não muda sozinho/);
    expect(g).toMatch(/Qtd necessária/);
    expect(g).toMatch(/Confira de novo/);
  });

  it("aviamento/insumo novo ou de outra cor: a linha nova chega vazia e precisa ser informada", () => {
    const g = itens().find((i) => /^Aviamento ou insumo novo/.test(i));
    expect(g, "item do material novo").toBeTruthy();
    expect(g).toMatch(/cor/);
    expect(g).toMatch(/chega vazia/);
  });

  it("aviamento/insumo que saiu: a linha some e o que estava informado fica na Auditoria", () => {
    const g = itens().find((i) => /Saiu/.test(i));
    expect(g, "item do material que saiu").toBeTruthy();
    expect(g).toMatch(/some/);
    expect(g).toMatch(/Auditoria/);
  });

  it("produto devolvido ao Desenvolvimento e reenviado: tudo chega vazio outra vez; o que estava informado fica na Auditoria", () => {
    const g = itens().find((i) => /Desenvolvimento/.test(i));
    expect(g, "item do produto devolvido").toBeTruthy();
    expect(g).toMatch(/Devolver ao Desenvolvimento/);
    expect(g).toMatch(/vazio outra vez/);
    expect(g).toMatch(/Auditoria/);
  });

  it("produto que já foi para o PCP e volta ao Desenvolvimento mantém as quantidades que já tinha (nada é esvaziado)", () => {
    expect(a()).toMatch(/já foi enviado para o PCP/);
    expect(a()).toMatch(/mantém as quantidades que já tinha/);
  });

  it("o mesmo aviamento (na mesma cor) ou insumo em mais de uma linha: se o número de linhas muda, elas voltam vazias e o número antigo fica na Auditoria; se já foi cortado, o total vai para a primeira linha", () => {
    const g = itens().find((i) => /mesmo aviamento/.test(i));
    expect(g, "item do mesmo material em mais de uma linha").toBeTruthy();
    expect(g).toMatch(/mais de uma linha/);
    expect(g).toMatch(/na mesma cor/);
    expect(g).toMatch(/voltam vazias/);
    expect(g).toMatch(/Auditoria/);
    expect(g).toMatch(/já foi cortado/);
    expect(g).toMatch(/primeira linha/);
    expect(g).toMatch(/ficam em 0/);
  });

  it("o tecido não muda de regra: a metragem a enviar segue como antes e não entra na regra de linha vazia", () => {
    expect(a()).toMatch(/O tecido não muda de regra/);
    expect(a()).toMatch(/metragem a enviar segue como antes/);
  });
});

describe("Manual — Explosão › revenda, 'Nada a separar' e as fichas impressas", () => {
  it("revenda: a linha de aviamento ou de insumo também precisa ser informada (0 se não vai) — vazio bloqueia o envio como em qualquer produto", () => {
    const a = ajuda(EXP, "como-usar", "revenda");
    expect(a).toMatch(/aviamento ou de insumo/);
    expect(a).toMatch(/0 se não vai/);
    expect(a).toMatch(/Linha vazia bloqueia o envio/);
  });

  it("'Nada a separar' só aparece com tudo conferido e tudo em 0 (linha vazia mostra 'Faltam conferir')", () => {
    const a = ajuda(EXP, "como-usar", "revenda");
    // O diálogo do envio olha ANTES "falta conferir" (T15): linha vazia mostra "Faltam conferir", nunca "Nada a separar". "Nada a separar" = tudo conferido e tudo 0.
    expect(a).toMatch(/nenhuma linha falta conferir/);
    expect(a).toMatch(/todos em 0/);
    expect(a).toMatch(/Nada a separar/);
    expect(a).not.toMatch(/todos vazios/);
    expect(a).toMatch(/linha vazia/);
    expect(a).toMatch(/primeiro/);
  });

  it("os três blocos de referência: a necessidade conta a perda, o 'A separar/enviar' é digitado e só ele baixa", () => {
    const intro = JSON.stringify(secao(EXP, "separar-enviar")?.intro ?? []);
    expect(intro).toMatch(/Qtd necessária/);
    // M-4: a "Qtd necessária" com perda é de aviamento e insumo; o tecido mostra a metragem planejada (do CAD)
    expect(intro).toMatch(/Em aviamento e insumo, o sistema calcula a “Qtd necessária” já com a perda/);
    expect(intro).toMatch(/Metr\. Planejada/);
    expect(intro).not.toMatch(/sempre calculada pelo sistema/);
    expect(intro).toMatch(/O que sai do estoque é o que você informa/);
    const avi = ajuda(EXP, "separar-enviar", "aviamentos_separar");
    expect(avi).toMatch(/consumo por peça × peças × \(1 \+ perda\)/);
    expect(avi).toMatch(/172,54/);
    expect(avi).toMatch(/164,32/);
    expect(avi).toMatch(/Chega vazio/);
    expect(avi).toMatch(/Só o que você informa dá baixa no estoque/);
    const ins = ajuda(EXP, "separar-enviar", "insumos_enviar");
    expect(ins).toMatch(/consumo por peça × peças × \(1 \+ perda\)/);
    expect(ins).toMatch(/vinculado a um tamanho/);
    expect(ins).toMatch(/fora da grade/);
    expect(ins).toMatch(/só ele dá baixa/);
    expect(ins).toMatch(/0 quer dizer “conferi e não vai”/);
    expect(ins).toMatch(/no insumo de revenda ou importado, até o envio para o PCP a saída do estoque é pelas peças recebidas/);
  });

  it("fichas: a 'Quantidade Planejada' conta a perda; o 'a enviar' que ninguém informou sai em branco, o 0 sai 0,00 e antes da Explosão a coluna sai em branco", () => {
    const a = ajuda(EXP, "separar-enviar", "ficha_impressa");
    expect(a).toMatch(/Quantidade Planejada/);
    expect(a).toMatch(/já conta a perda/);
    expect(a).toMatch(/Quantidade a Enviar/);
    expect(a).toMatch(/sai em branco/);
    expect(a).toMatch(/sai 0,00/);
    expect(a).toMatch(/Antes de o produto chegar à Explosão, a coluna sai toda em branco/);
  });

  it("fichas: só o total informado é repartido entre os tamanhos, pelas peças de cada um — sem prometer fechamento de centavo", () => {
    const a = ajuda(EXP, "separar-enviar", "ficha_impressa");
    expect(a).toMatch(/só o total foi informado, a ficha reparte esse total entre os tamanhos/);
    expect(a).toMatch(/peças/);
    expect(a).not.toMatch(/centavo/);
  });
});

describe("Manual — Estoque de Aviamento: o Reservado conta a perda e a baixa é só o que foi informado", () => {
  it("a seção 'estoque' tem Físico Real, Reservado e Previsto", () => {
    const chaves = (secao(AVI, "estoque")?.campos ?? []).map((c) => c.campo);
    expect(chaves).toEqual(["fisico", "reservado", "previsto"]);
  });

  it("Reservado: produtos ainda não enviados ao corte, consumo × peças × (1 + perda), mais as Ordens de Saída abertas; reprovado não reserva", () => {
    const a = ajuda(AVI, "estoque", "reservado");
    expect(a).toMatch(/ainda não enviados ao corte/);
    expect(a).toMatch(/consumo × peças × \(1 \+ perda\)/);
    expect(a).toMatch(/Ordens de Saída abertas/);
    expect(a).toMatch(/“% Loss” do aviamento/);
    expect(a).toMatch(/reprovado não reserva/);
  });

  it("Físico Real: a saída pela Explosão é só a quantidade informada no 'A separar/enviar' quando o produto vai para o PCP; nunca fica negativo", () => {
    const a = ajuda(AVI, "estoque", "fisico");
    expect(a).toMatch(/só a quantidade informada/);
    expect(a).toMatch(/A separar\/enviar/);
    expect(a).toMatch(/enviado para o PCP/);
    expect(a).toMatch(/0 baixa 0/);
    expect(a).toMatch(/Nunca fica negativo/);
  });

  it("Previsto: Físico Real + o que está para chegar − Reservado, e pode ficar negativo", () => {
    const a = ajuda(AVI, "estoque", "previsto");
    expect(a).toMatch(/Físico Real \+ o que está para chegar/);
    expect(a).toMatch(/− Reservado/);
    expect(a).toMatch(/negativo/);
  });

  it("a tela de estoque de aviamento não inventa um 'Reservado' de insumo (insumo não tem)", () => {
    expect(JSON.stringify(secao(AVI, "estoque"))).not.toMatch(/insumo/i);
  });
});

describe("Manual — Planejamento e Insumos: a perda do aviamento e do insumo entra no custo E na quantidade necessária", () => {
  it("Aviamentos: o '% Loss' entra no custo e na 'Qtd necessária' da Explosão e nas fichas; a reserva do estoque também conta", () => {
    const a = ajuda(PL, "bom", "aviamentos");
    expect(a).toMatch(/% Loss/);
    expect(a).toMatch(/custo do produto/);
    expect(a).toMatch(/Qtd necessária/);
    expect(a).toMatch(/\(1 \+ perda\)/);
    expect(a).toMatch(/fichas impressas/);
    expect(a).toMatch(/Estoque de Aviamento/);
  });

  it("Insumos: o '% Loss' entra no custo e na 'Qtd necessária'; o insumo vinculado a um tamanho conta só as peças dele, com a perda", () => {
    const a = ajuda(PL, "bom", "insumos");
    expect(a).toMatch(/% Loss/);
    expect(a).toMatch(/custo do produto/);
    expect(a).toMatch(/Qtd necessária/);
    expect(a).toMatch(/\(1 \+ perda\)/);
    expect(a).toMatch(/só nas peças daquele tamanho/);
  });

  it("Insumos (Cadastro) › vincular a um tamanho: a quantidade é consumo × peças desse tamanho × (1 + perda), nos dois lugares em que a frase aparece", () => {
    const passos = itensDe(INS, "como-usar", "vincular_tamanho", "passos").join(" | ");
    expect(passos).toMatch(/consumo × peças desse tamanho × \(1 \+ perda\)/);
    expect(ajuda(INS, "tamanhos", "vincular_tamanho")).toMatch(/consumo × peças desse tamanho × \(1 \+ perda\)/);
  });

  it("'Onde vale o total e onde valem os tamanhos': a necessidade de aviamento e insumo sai de consumo × soma dos tamanhos × (1 + perda); a frase 74/72 da reserva fica e ganha a perda", () => {
    const itens = itensDe(PL, "bom", "grade_quem_le", "lista");
    expect(itens[1]).toMatch(/a quantidade necessária de aviamento e de insumo sai de consumo × a soma dos tamanhos × \(1 \+ perda\)/);
    // A reserva para no ENVIO PARA O PCP (corte), não no "Enviar à Explosão": depois do envio, o estoque baixa pelo número informado na Explosão.
    expect(itens[2]).toMatch(/reserva de aviamento/);
    expect(itens[2]).toMatch(/\(74\)/);
    expect(itens[2]).toMatch(/\(72\)/);
    expect(itens[2]).toMatch(/até o produto ser enviado para o PCP/);
    expect(itens[2]).toMatch(/conta a perda/);
    expect(itens[2]).toMatch(/Depois do envio a reserva some/);
    expect(itens[2]).not.toMatch(/enviado à Explosão e 72 depois/);
  });
});

describe("Manual — % Loss padrão da loja (Config da Loja): só linhas novas", () => {
  const a = () => ajuda(PL, "bom", "loss_padrao");

  it("o verbete existe, logo depois de 'Insumos', e se chama '% Loss padrão da loja'", () => {
    const chaves = (secao(PL, "bom")?.campos ?? []).map((c) => c.campo);
    expect(chaves.indexOf("loss_padrao")).toBe(chaves.indexOf("insumos") + 1);
    expect(verbete(PL, "bom", "loss_padrao")?.rotulo).toBe("% Loss padrão da loja");
    expect(verbete(PL, "bom", "loss_padrao")?.quando).toMatch(/Config da Loja/);
  });

  it("diz onde se define (Config da Loja, no card “% Loss padrão”, logo acima de “Insumos padrão”, pelo administrador) e que vale para tecido, aviamento e insumo", () => {
    expect(a()).toMatch(/Config da Loja/);
    expect(a()).toMatch(/logo acima de “Insumos padrão”/);
    expect(a()).toMatch(/só aparece nas lojas com a Criação ligada/);
    // não há título "Planejamento" nessa tela da Config da Loja
    expect(a()).not.toMatch(/Config da Loja, em Planejamento/);
    expect(a()).toMatch(/administrador da loja/);
    expect(a()).toMatch(/“% Loss padrão”/);
    expect(a()).toMatch(/tecido, de aviamento e de insumo/);
  });

  it("diz 'só linhas novas', 'o que já existe não muda', vazio = sem padrão (nasce 0) e 0 digitado vale", () => {
    expect(a()).toMatch(/Só linhas novas/);
    expect(a()).toMatch(/O que já existe não muda/);
    expect(a()).toMatch(/Vazio ou 0/);
    expect(a()).toMatch(/nasce com 0/);
  });

  it("não promete mudar o que já existe: nada de 'todos os produtos', 'atualiza' ou 'retroativo'", () => {
    const t = pagina(PL) + pagina(PT);
    expect(a()).not.toMatch(/todos os produtos|atualiza|retroativ|aplica a tudo|passa a valer para o que já existe/i);
    expect(t).not.toMatch(/padr[ãa]o[^.]*(muda|altera|atualiza)[^.]*(produtos|linhas) (que )?j[aá]/i);
  });

  it("lista onde a linha nasce com o padrão (ficha do produto, produto novo, Criar vários cards, Plan. Tecido, importação de planilha)", () => {
    const itens = itensDe(PL, "bom", "loss_padrao", "lista").join(" | ");
    expect(itens).toMatch(/aviamento ou insumo acrescentado/);
    expect(itens).toMatch(/primeiro tecido escolhido num bloco que estava vazio/);
    expect(itens).toMatch(/produto novo/);
    expect(itens).toMatch(/Criar vários cards/);
    expect(itens).toMatch(/Plan\. Tecido/);
    expect(itens).toMatch(/“\+ tecido” e “\+ forro”/);
    expect(itens).toMatch(/card criado pelo Plan\. Tecido ou num produto vindo de importação de planilha/);
    expect(itens).not.toMatch(/o material de um card criado/);
    // M-2: o lote só cria cards sem tecido e aplica os insumos padrão
    expect(itens).toMatch(/insumos padrão dos cards criados em “Criar vários cards”/);
    expect(itens).not.toMatch(/Os cards criados em “Criar vários cards”/);
  });

  it("peça teste: não recebe o padrão e a perda não entra na quantidade de aviamento e de insumo dela; o tecido da peça teste usa o % Loss do produto", () => {
    expect(a()).toMatch(/peça teste também não recebe o padrão/);
    expect(a()).toMatch(/a perda não entra na quantidade de aviamento e de insumo dela/);
    expect(a()).toMatch(/O tecido da peça teste usa o “% Loss” do produto/);
    expect(a()).not.toMatch(/a peça teste não tem perda/);
    expect(a()).toMatch(/“% Loss CAD”/);
  });

  it("'Aplicar tecido' e 'Aplicar forro' mantêm o % de quem já tinha material; o padrão só entra em linha nova", () => {
    expect(a()).toMatch(/“Aplicar tecido” e “Aplicar forro”/);
    expect(a()).toMatch(/mantêm o % Loss que ela tinha/);
    const pt = ajuda(PT, "modo-plano", "perda");
    expect(pt).toMatch(/“Aplicar tecido” e “Aplicar forro” mantêm o % de quem já tinha material/);
    expect(pt).toMatch(/“% Loss padrão” da loja/);
  });

  it("Duplicar, Importar dados e Replicar copiam o % Loss da origem (no Importar dados o do tecido vem junto com o consumo)", () => {
    expect(a()).toMatch(/Copiar não é criar/);
    expect(a()).toMatch(/Duplicar, Importar dados \(menu ⋯\) e Replicar \(Plan\. Tecido\)/);
    expect(a()).toMatch(/levam o % Loss que a linha tinha na origem/);
    expect(a()).toMatch(/vem junto com o consumo/);
    expect(ajuda(PT, "modo-plano", "perda")).toMatch(/Replicar leva o % da origem/);
  });

  it("o Planejamento > Enviar à Explosão avisa que mudar a ficha depois não apaga o que já foi informado na Explosão", () => {
    const e = ajuda(PL, "acoes", "enviar_explosao");
    expect(e).toMatch(/não apaga o que já foi informado na Explosão/);
    expect(e).toMatch(/linhas novas chegam vazias/);
    // M-9: a exceção do mesmo material em mais de uma linha (430000) tem de estar dita junto do "não apaga"
    expect(e).toMatch(/mais de uma linha/);
    expect(e).toMatch(/voltam vazias/);
    expect(e).toMatch(/Auditoria/);
    expect(e).toMatch(/primeira linha/);
  });
});

describe("Manual — estes verbetes não vazam jargão nem datas e usam frases curtas", () => {
  const JARGAO = [
    "BOM", "NULL", "null", "chave", "migration", "deploy", "RPC", "SQL", "md5", "jsonb", "banco", "tabela", "coluna gravada",
    "fmt", "explosao_sem_conferencia", "explosao_versao_antiga", "loss_padrao", "tenant_config", ".tsx", ".ts ", "64º", "dez/", "Task ",
  ];
  // "Os tamanhos (72)…" já tinha ~435 caracteres ANTES desta frente (a conta de aviamento/insumo só ganhou "× (1 + perda)"): é o único texto antigo com folga.
  const LIMITE_ITEM_ANTIGO = 480;
  for (const [pageKey, secaoId, campo] of VERBETES) {
    it(`${pageKey} › ${secaoId} › ${campo}: sem jargão e com parágrafos de até 420 caracteres`, () => {
      const v = verbete(pageKey, secaoId, campo);
      expect(v, `${pageKey} › ${secaoId} › ${campo}`).toBeTruthy();
      const textos: string[] = [];
      for (const b of v!.ajuda) {
        if (b.tipo === "p") textos.push(b.texto);
        else if (b.tipo === "lista" || b.tipo === "passos") textos.push(...b.itens);
      }
      expect(textos.length).toBeGreaterThan(0);
      for (const t of textos) {
        for (const j of JARGAO) expect(t, `jargão "${j}"`).not.toContain(j);
        expect(t.length, t.slice(0, 60)).toBeLessThanOrEqual(campo === "grade_quem_le" ? LIMITE_ITEM_ANTIGO : 420);
      }
    });
  }
});

// Nenhum travessão ("—") nem traço longo ("–") em NENHUM parágrafo dos verbetes desta frente (lista VERBETES): nem no texto novo, nem no antigo que
// fica dentro deles (o único antigo com travessão, em Insumos › vincular_tamanho, foi reescrito junto).
describe("Manual — estes verbetes não usam travessão", () => {
  const textosDe = (pageKey: string, secaoId: string, campo: string): string[] => {
    const v = verbete(pageKey, secaoId, campo);
    const out: string[] = [];
    for (const b of v?.ajuda ?? []) {
      if (b.tipo === "p") out.push(b.texto);
      else if (b.tipo === "lista" || b.tipo === "passos") out.push(...b.itens);
    }
    return out;
  };
  it("nenhum parágrafo dos verbetes tem “—” ou “–”", () => {
    const achados: string[] = [];
    for (const [pageKey, secaoId, campo] of VERBETES) {
      for (const t of textosDe(pageKey, secaoId, campo)) {
        if (!/[—–]/.test(t)) continue;
        achados.push(`${pageKey} › ${secaoId} › ${campo}: ${t.slice(0, 90)}`);
      }
    }
    expect(achados, achados.join("\n")).toEqual([]);
  });
  it("a introdução da seção 'separar-enviar' e os campos rótulo/quando dos verbetes também não têm travessão", () => {
    expect(JSON.stringify(secao(EXP, "separar-enviar")?.intro ?? [])).not.toMatch(/[—–]/);
    for (const [pageKey, secaoId, campo] of VERBETES) {
      const v = verbete(pageKey, secaoId, campo);
      expect(`${v?.rotulo ?? ""} ${v?.quando ?? ""}`, `${campo}: rótulo/quando`).not.toMatch(/[—–]/);
    }
  });
});

// ─── O Manual × as telas: os rótulos que o texto cita ainda existem nos arquivos das telas ───────────────────────────────────────────────
// Os testes acima só leem o texto do Manual. Este bloco procura, nos arquivos das telas, os nomes de botão e de coluna que o Manual cita entre aspas: se alguém
// renomear "Usar planejada" ou "Qtd necessária" na tela, este teste falha e lembra de ajustar o Manual. Os rótulos que só existem na T15 (os botões
// "Usar planejada" de aviamento e insumo) são PULADOS, com aviso, enquanto a T15 não estiver nesta pasta.
const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const T15_NA_PASTA = existsSync(RAIZ + "src/components/producao/explosao/BotoesUsarPlanejada.tsx");
if (!T15_NA_PASTA) {
  console.warn("[manual-loss-geral] A T15 (botões 'Usar planejada' de aviamento e insumo) ainda não está nesta pasta: os testes de rótulo que dependem dela foram PULADOS.");
}

describe("Manual × telas: cada rótulo citado no Manual existe no arquivo da tela", () => {
  const EXPL = "src/components/producao/explosao/";
  // [rótulo como aparece na tela e no Manual, arquivo da tela, só existe na T15?]
  const TELAS: Array<[string, string, boolean]> = [
    ["Qtd necessária", EXPL + "ExplosaoAviamentosSection.tsx", false],
    ["Qtd necessária", EXPL + "ExplosaoInsumosSection.tsx", false],
    ["A separar/enviar", EXPL + "ExplosaoAviamentosSection.tsx", false],
    ["A separar/enviar", EXPL + "ExplosaoInsumosSection.tsx", false],
    ["Metr. Planejada", EXPL + "ExplosaoMetragemSection.tsx", false],
    ["Metr. a Separar/Enviar", EXPL + "ExplosaoMetragemSection.tsx", false],
    ["Usar planejada em tudo", EXPL + "ExplosaoMetragemSection.tsx", false],
    ["Usar planejada em tudo", EXPL + "BotoesUsarPlanejada.tsx", true],
    ["Usar planejada", EXPL + "BotoesUsarPlanejada.tsx", true],
    ["Nada a separar", EXPL + "ExplosaoDetail.tsx", false],
    ["Devolver ao Desenvolvimento", EXPL + "ExplosaoDetail.tsx", false],
    ['aria-label="Editar"', EXPL + "ExplosaoDetail.tsx", false],
    ["Enviar para PCP", EXPL + "ExplosaoDetail.tsx", false],
    ["Quantidade Planejada", "src/components/producao/FichaTecnica.tsx", false],
    ["Quantidade a Enviar", "src/components/producao/FichaTecnica.tsx", false],
    ["Quantidade Planejada", "src/components/producao/cad/CadFichaCorte.tsx", false],
    ["Quantidade a Enviar", "src/components/producao/cad/CadFichaCorte.tsx", false],
    ["Físico Real", "src/components/oc-aviamento/EstoqueAviamentosTab.tsx", false],
    ["Reservado", "src/components/oc-aviamento/EstoqueAviamentosTab.tsx", false],
    ["Previsto", "src/components/oc-aviamento/EstoqueAviamentosTab.tsx", false],
    ["% Loss padrão", "src/components/configuracoes/LossPadraoCard.tsx", false],
    ["Insumos padrão", "src/components/configuracoes/InsumosPadraoCard.tsx", false],
    ["Criar vários cards", "src/routes/_authenticated/criacao.planejamento.tsx", false],
    ["Importar dados", "src/components/planejamento/planejamento-detail/MenuMaisAcoes.tsx", false],
    ["Duplicar", "src/components/planejamento/planejamento-detail/MenuMaisAcoes.tsx", false],
    ["Aplicar tecido", "src/components/plan-tecido/PlanTecidoSheet.tsx", false],
    ["Aplicar forro", "src/components/plan-tecido/PlanTecidoSheet.tsx", false],
    ["+ tecido", "src/components/plan-tecido/ModelCard.tsx", false],
    ["+ forro", "src/components/plan-tecido/ModelCard.tsx", false],
    ["% Loss CAD", "src/components/producao/cad/CadTecidosSection.tsx", false],
  ];

  for (const [rotulo, arquivo, soT15] of TELAS) {
    it.skipIf(soT15 && !T15_NA_PASTA)(`“${rotulo}” está em ${arquivo}`, () => {
      expect(existsSync(RAIZ + arquivo), `o arquivo ${arquivo} existe`).toBe(true);
      expect(readFileSync(RAIZ + arquivo, "utf8")).toContain(rotulo);
    });
  }

  it("o Manual cita cada um desses rótulos (a tabela acima não ficou para trás do texto)", () => {
    const manual = [EXP, AVI, PL, PT, INS].map(pagina).join(" ");
    for (const rotulo of new Set(TELAS.map(([r]) => r.replace(/^aria-label="(.*)"$/, "$1")))) {
      expect(manual, `o Manual cita “${rotulo}”`).toContain(rotulo);
    }
  });
});
