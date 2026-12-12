// Manual × Status "Em desenvolvimento"/"Aprovado" + Lacrado + seção Modelista (modelistas + Molde) + filtros (dez/2026, Task 4 da frente
// status-lacrado-modelista-molde). Mapa de impacto: o texto do Manual descreve o que a tela e o servidor FAZEM de verdade — Planejamento
// (info/desenvolvimento/modelista/filtros), Desenvolvimento (filtros), Exportar (3 colunas do grupo Fluxo) e Relatório (eixo "Etapa (Planejamento)").
// Padrão de `manual-lancamentos.test.ts`. Desenho: docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md.
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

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
  });

  it("o verbete 'status' não fala mais em 'Planejado' e não confunde com a coluna do quadro", () => {
    const t = JSON.stringify(verbete("criacao_planejamento", "info", "status")!.ajuda);
    expect(t).not.toMatch(/Planejado/);
    expect(t).toMatch(/Etapa do kanban|coluna do quadro/);
  });

  it("o verbete 'lacrado' existe, logo depois do 'status': Sim/Não, nasce Não, sinal para o PCP, não trava nada, filtro e Exportar", () => {
    const info = secao("criacao_planejamento", "info")!;
    const chaves = info.campos!.map((c) => c.campo);
    expect(chaves.indexOf("lacrado")).toBe(chaves.indexOf("status") + 1);
    const v = info.campos![chaves.indexOf("lacrado")];
    expect(v.rotulo).toBe("Lacrado");
    const t = JSON.stringify(v.ajuda);
    expect(t).toMatch(/Sim ou Não/);
    expect(t).toMatch(/nasce Não/);
    expect(t).toMatch(/PCP/);
    expect(t).toMatch(/não trava nada/);
    expect(t).toMatch(/filtro/);
    expect(t).toMatch(/borda em volta do card lacrado fica toda verde[^.]*faixa grossa à esquerda e fina nos outros lados/); // card lacrado na lista do Planejamento e no quadro do Desenvolvimento
    expect(t).toMatch(/Exportar/);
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
  });

  it("Desenvolvimento: o filtro se chama 'Status (Planejamento)' (o 'Status' da tela é a coluna do quadro) e cita Lacrado e Molde", () => {
    const v = verbete("criacao_desenvolvimento", "quadro", "filtros")!;
    expect(v).toBeTruthy();
    const t = JSON.stringify(v.ajuda);
    expect(t).toMatch(/Status \(Planejamento\)/);
    expect(t).toMatch(/coluna do quadro/);
    expect(t).toMatch(/Lacrado/);
    expect(t).toMatch(/Molde/);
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
    expect(c).toMatch(/Sim ou Não|Sim\/Não/);
    expect(c).toMatch(/só leitura/);
    expect(c).toMatch(/linha de cada cor|linhas de cor/);
  });

  it("Relatório: o eixo 'Etapa (Planejamento)' mostra Em planejamento / Em desenvolvimento / Aprovado / Reprovado", () => {
    const t = txt("dashboard_relatorios");
    expect(t).toMatch(/Etapa \(Planejamento\)/);
    for (const nome of ["Em planejamento", "Em desenvolvimento", "Aprovado", "Reprovado"]) expect(t, nome).toContain(nome);
  });
});
