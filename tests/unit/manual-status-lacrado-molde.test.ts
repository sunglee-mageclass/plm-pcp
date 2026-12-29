// Manual × Status "Em desenvolvimento"/"Aprovado" + Lacrado + seção Modelista (modelistas + Molde) + filtros (dez/2026, Task 4 da frente
// status-lacrado-modelista-molde). Mapa de impacto: o texto do Manual descreve o que a tela e o servidor FAZEM de verdade — Planejamento
// (info/desenvolvimento/modelista/filtros), Desenvolvimento (filtros), Exportar (3 colunas do grupo Fluxo) e Relatório (eixo "Etapa (Planejamento)").
// Padrão de `manual-lancamentos.test.ts`. Desenho: docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md.
// Dez/2026 (frente "Lacrado vira botão Fechar/Reabrir e trava a grade", Task 9): o verbete 'lacrado' deixou de dizer "não trava nada" — agora é o botão que trava
// a grade planejada; o Status ganha a 5ª situação "Lacrado" (só pelo botão) e os filtros, o Exportar e o Relatório a mostram. As telas do comprado, do Plan. Tecido e das
// OCs estão em `manual-lacrado-trava-grade.test.ts`. Desenho: docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md.
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { ROTULO_PERMISSAO_LACRADO, textoGradeLacrada } from "@/lib/lacrado";

const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));
const secao = (pageKey: string, id: string) => conteudoDaTela(pageKey).find((s) => s.id === id);
const verbete = (pageKey: string, secaoId: string, campo: string) => secao(pageKey, secaoId)?.campos?.find((c) => c.campo === campo);

describe("Manual — Planejamento › Informações Gerais: Status e Lacrado", () => {
  it("o verbete 'status' lista as 4 opções e diz que 'Em desenvolvimento' e 'Aprovado' liberam o 'Enviar Ordem de Criação'", () => {
    const v = verbete("criacao_planejamento", "info", "status")!;
    expect(v).toBeTruthy();
    const t = JSON.stringify(v.ajuda);
    for (const nome of ["Em planejamento", "Em desenvolvimento", "Aprovado", "Reprovado"]) expect(t, nome).toContain(nome);
    expect(t).toMatch(/Enviar Ordem de Criação/);
    expect(t).toMatch(/“Em desenvolvimento” e “Aprovado” liberam/);
    expect(t).toMatch(/Aprovado[^"]*continua Aprovado/); // o Enviar não rebaixa
    // 5ª situação: "Lacrado" não está na lista, só aparece pelo botão do campo Lacrado
    expect(t).toMatch(/quinta situação, “Lacrado”/);
    expect(t).toMatch(/não está na lista/);
    expect(t).toMatch(/botão/);
  });

  it("o verbete 'status' não fala mais em 'Planejado' e não confunde com a coluna do quadro", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "info", "status")!.ajuda);
    expect(t).not.toMatch(/Planejado/);
    expect(t).toMatch(/Etapa do kanban|coluna do quadro/);
  });

  it("o verbete 'lacrado' existe, logo depois do 'status': botão Fechar/Reabrir, quem pode, o que trava (a grade) e o que fica livre (a grade real), o pedido do comprado, filtro e Exportar", () => {
    const info = secao("criacao_planejamento", "info")!;
    const chaves = info.campos!.map((c) => c.campo);
    expect(chaves.indexOf("lacrado")).toBe(chaves.indexOf("status") + 1);
    const v = info.campos![chaves.indexOf("lacrado")];
    expect(v.rotulo).toBe("Lacrado");
    const t = JSON.stringify(v.ajuda);
    // Task 9: o que o teste passa a exigir no verbete
    for (const f of ["Fechar", "Reabrir", "trava a grade", "grade real", ROTULO_PERMISSAO_LACRADO, "pedido"]) expect(t, f).toContain(f);
    expect(t).not.toMatch(/não trava nada/);
    // o que continua valendo do verbete antigo
    expect(t).toMatch(/PCP/);
    expect(t).toMatch(/nasce aberto/);
    expect(t).toMatch(/Sim ou Não/);
    expect(t).toMatch(/filtro/);
    expect(t).toMatch(/borda em volta do card lacrado fica toda verde[^.]*faixa grossa à esquerda e fina nos outros lados/); // card lacrado na lista do Planejamento e no quadro do Desenvolvimento
    expect(t).toMatch(/Exportar/);
  });

  it("'lacrado': o botão (pergunta antes, mostra quem fechou e quando), a permissão própria, o que apaga o botão e a 5ª situação do Status", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "info", "lacrado")!.ajuda);
    expect(t).toMatch(/Fechar e Reabrir perguntam antes/);
    expect(t).toMatch(/Fechado por Fulano, dd\/mm hh:mm/);
    expect(t).toMatch(/só mostra “Fechado”|mostra só “Fechado”/); // lacrado antigo, sem nome
    expect(t).toContain(`permissão “${ROTULO_PERMISSAO_LACRADO}”`);
    expect(t).toMatch(/o super admin e quem tem a permissão/); // o super admin sempre pode
    expect(t).toMatch(/a cada pessoa ou a um papel/); // o editor de permissões também dá a chave a um papel
    expect(t).toMatch(/administrador da loja também precisa/);
    expect(t).toMatch(/Salve antes|salve antes/);
    expect(t).toMatch(/Produto reprovado não pode ser fechado|produto reprovado não pode ser fechado/);
    expect(t).toMatch(/Status passa a mostrar “Lacrado”/);
    expect(t).toMatch(/Enviar Ordem de Criação/);
    expect(t).toMatch(/Reprovado/);
    expect(t).toMatch(/Reabrir devolve|volta quando você reabre/);
    expect(t).toMatch(/custo fechado/);
    expect(t).toMatch(/independentes/);
  });

  it("'lacrado': o que trava (grade planejada: cores, tamanhos, total, proporção, Tecido 1) e o que fica livre (grade real e o resto do card)", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "info", "lacrado")!.ajuda);
    expect(t).toMatch(/trava a grade planejada/);
    expect(t).toMatch(/proporção/);
    expect(t).toMatch(/Tecido 1/);
    expect(t).toContain(textoGradeLacrada({ porNome: "Fulano" })); // a mesma frase da faixa da tela
    expect(t).toMatch(/visão “Lista” do Planejamento/);
    expect(t).not.toMatch(/lista tipo Excel/);
    expect(t).toMatch(/uma cor sem peças que vem antes de uma cor com peças: a grade lacrada mudaria de posição/);
    expect(t).toMatch(/as cores e a OC do tecido/);
    expect(t).toMatch(/Importar dados/);
    expect(t).toMatch(/Fica livre: a grade real/);
    expect(t).toMatch(/como a Expedição/); // a tela antiga de CQ virou "Expedição" (o texto corrido a chama assim)
    expect(t).toMatch(/recebimento/);
  });

  it("'lacrado': o produto comprado trava o pedido da OC (grade pedida e quantidade total), mas o recebimento e os valores seguem livres", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "info", "lacrado")!.ajuda);
    expect(t).toMatch(/No produto comprado \(Produto Acabado e Importado\), o lacrado trava também o pedido/);
    expect(t).toMatch(/a grade pedida e a quantidade total desse produto não mudam mais/);
    expect(t).toMatch(/não sai da OC e a OC não pode ser excluída/);
    expect(t).toMatch(/reabra o lacrado, mude e feche de novo/);
    expect(t).toMatch(/Receber o produto[^.]*continuam livres/);
    expect(t).toMatch(/desde que o pedido saia igual à grade lacrada/);
    expect(t).toMatch(/pede para reabrir e acertar/);
  });

  it("'lacrado': produto fechado não se exclui (card, lista, Excluir em lote e “Limpar slot” do Plan. Tecido) e, se outra pessoa fechar durante a edição, só o que o lacrado trava volta ao salvo", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "info", "lacrado")!.ajuda);
    expect(t).toMatch(/Produto fechado não pode ser excluído/);
    expect(t).toMatch(/Excluir em lote/);
    expect(t).toMatch(/Limpar slot/);
    // o produto COMPRADO (Acabado/Importado) também: o “Excluir produto” do menu “Mais ações” da tela dele fica em cinza, mesmo sem OC (510000, item D)
    expect(t).toMatch(/Produto Acabado e Importado\) vale o mesmo na tela do próprio produto, mesmo sem Ordem de Compra/);
    expect(t).toMatch(/“Excluir produto” do menu “Mais ações” fica em cinza/);
    expect(t).toMatch(/Reabra o lacrado antes/);
    expect(t).toMatch(/Se outra pessoa fechar o produto enquanto você edita/);
    expect(t).toMatch(/o resto do que você digitou continua na tela/);
  });

  it("'lacrado': o texto é para a equipe da loja — sem termo de programação", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "info", "lacrado")!.ajuda);
    expect(t).not.toMatch(/gatilho|trigger|RPC|migration|jsonb|deploy|banco de dados|booleano|payload|query/i);
  });
});

describe("Manual — Planejamento › Desenvolvimento e a seção nova 'Modelista'", () => {
  it("a seção 'desenvolvimento' perdeu o verbete 'modelista'; o texto da equipe fala em 'piloteiro ou outro tipo'", () => {
    const dev = secao("criacao_planejamento", "desenvolvimento")!;
    expect(dev.campos!.map((c) => c.campo)).not.toContain("modelista");
    const t = JSON.stringify(dev);
    expect(t).toMatch(/piloteiro ou outro tipo/);
    expect(t).toMatch(/Modelista/); // só para mandar o leitor à seção própria
    expect(t).toMatch(/seção “Modelista”/);
  });

  it("existe a seção 'modelista' (título fixo 'Modelista'), entre 'desenvolvimento' e 'codigos', com os verbetes 'modelistas' e 'molde'", () => {
    const ids = conteudoDaTela("criacao_planejamento").map((s) => s.id);
    expect(ids.indexOf("modelista")).toBeGreaterThan(-1);
    expect(ids.indexOf("modelista")).toBe(ids.indexOf("desenvolvimento") + 1);
    expect(ids.indexOf("codigos")).toBe(ids.indexOf("modelista") + 1);
    const s = secao("criacao_planejamento", "modelista")!;
    expect(s.titulo).toBe("Modelista");
    expect(s.campos!.map((c) => c.campo)).toEqual(["modelistas", "molde"]);
  });

  it("'modelistas': 2 ou mais permitidos, mesma trava da Equipe, mesmos nomes de pessoas da Equipe, revenda segue a visibilidade da Equipe", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "modelista", "modelistas")!.ajuda);
    expect(t).toMatch(/2 ou mais|duas ou mais|mais de um/);
    expect(t).toMatch(/mesma trava da Equipe/);
    expect(t).toMatch(/Enviar à Explosão/);
    expect(t).toMatch(/revenda/i);
    expect(t).toMatch(/Equipe/);
  });

  it("'molde': texto livre, vazio = sem molde, Duplicar copia, Replicar nasce vazio", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "modelista", "molde")!.ajuda);
    expect(t).toMatch(/texto livre/);
    expect(t).toMatch(/em branco|vazio/);
    expect(t).toMatch(/Duplicar copia/);
    expect(t).toMatch(/Replicar[^"]*nasce vazio|nasce vazio[^"]*Replicar/);
  });
});

describe("Manual — filtros Status / Lacrado / Molde nas telas Planejamento e Desenvolvimento", () => {
  it("Planejamento: o verbete de filtros cita Status, Lacrado e Molde (e o produto sem status conta como Em planejamento)", () => {
    const v = verbete("criacao_planejamento", "como-usar", "filtros")!;
    expect(v).toBeTruthy();
    const t = JSON.stringify(v.ajuda);
    expect(t).toMatch(/Status/);
    expect(t).toMatch(/Lacrado/);
    expect(t).toMatch(/Molde/);
    expect(t).toMatch(/sem status conta como “Em planejamento”/);
    // Lacrado é a 5ª opção; o produto fechado aparece só em "Lacrado" (ou "Reprovado")
    expect(t).toMatch(/Em planejamento, Em desenvolvimento, Aprovado, Lacrado ou Reprovado/);
    expect(t).toMatch(/aparece só em “Lacrado”/);
    expect(t).toMatch(/“Reprovado”/);
    expect(t).toMatch(/filtro lembrado estava em “Aprovado”[^.]*deixam de aparecer/);
  });

  it("Desenvolvimento: o filtro se chama 'Status (Planejamento)' (o 'Status' da tela é a coluna do quadro) e cita Lacrado e Molde", () => {
    const v = verbete("criacao_desenvolvimento", "quadro", "filtros")!;
    expect(v).toBeTruthy();
    const t = JSON.stringify(v.ajuda);
    expect(t).toMatch(/Status \(Planejamento\)/);
    expect(t).toMatch(/coluna do quadro/);
    expect(t).toMatch(/Lacrado/);
    expect(t).toMatch(/Molde/);
    // as 5 opções do filtro e a regra do produto fechado (a mesma da lista do Planejamento)
    expect(t).toMatch(/Em planejamento, Em desenvolvimento, Aprovado, Lacrado ou Reprovado/);
    expect(t).toMatch(/aparece só em “Lacrado”/);
    expect(t).toMatch(/filtro lembrado estava em “Aprovado”[^.]*deixam de aparecer/);
  });
});

describe("Manual — Exportar e Relatório", () => {
  it("Exportar: Status (nomes da tela), Lacrado (Sim/Não) e Molde — grupo Fluxo, só leitura, repetidas na linha de cor", () => {
    const t = txt("exportar_dados");
    expect(t).toMatch(/Lacrado/);
    expect(t).toMatch(/Molde/);
    const colunas = verbete("exportar_dados", "colunas", "colunas_status_lacrado_molde")!;
    expect(colunas).toBeTruthy();
    const c = JSON.stringify(colunas.ajuda);
    expect(c).toMatch(/grupo “Fluxo”/);
    expect(c).toMatch(/Em planejamento/);
    expect(c).toMatch(/Em planejamento, Em desenvolvimento, Aprovado, Lacrado ou Reprovado/); // Status com a 5ª situação
    expect(c).toMatch(/Sim ou Não|Sim\/Não/);
    expect(c).toMatch(/só leitura/);
    expect(c).toMatch(/linha de cada cor|linhas de cor/);
  });

  it("Relatório: o eixo 'Etapa (Planejamento)' mostra Em planejamento / Em desenvolvimento / Aprovado / Reprovado", () => {
    const t = txt("dashboard_relatorios");
    expect(t).toMatch(/Etapa \(Planejamento\)/);
    for (const nome of ["Em planejamento", "Em desenvolvimento", "Aprovado", "Lacrado", "Reprovado"]) expect(t, nome).toContain(nome);
    // o produto fechado sai de "Em desenvolvimento"/"Aprovado" e vai para "Lacrado" (Reprovado vence)
    expect(t).toMatch(/produto lacrado[^.]*deixa de contar em “Em desenvolvimento” e “Aprovado”[^.]*vai para “Lacrado”/);
  });
});
