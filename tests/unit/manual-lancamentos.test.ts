// Manual × Lançamento configurável (Cadastro › Atributos › Lançamentos): o card novo existe no Manual e nenhum texto antigo
// ("semana de 1 a 5", "só o número") ficou ERRADO. Mapa de impacto da revisão final (I2). Desenho:
// docs/superpowers/specs/2026-12-11-lancamentos-atributo-design.md.
import { describe, it, expect } from "vitest";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const txt = (pageKey: string) => JSON.stringify(conteudoDaTela(pageKey));

describe("Manual — Lançamento configurável", () => {
  it("Cadastro › Atributos › Geral tem o verbete 'Lançamento' (número fixo + nome editável, remover só sem uso, ocorrências, última, permissão)", () => {
    const geral = conteudoDaTela("cadastro_atributos").find((s) => s.id === "geral")!;
    expect(geral.titulo).toMatch(/Lançamento/);
    const campo = geral.campos!.find((c) => c.campo === "lancamentos")!;
    expect(campo.rotulo).toBe("Lançamento");
    const t = JSON.stringify(campo.ajuda);
    expect(t).toMatch(/número interno fixo/);
    expect(t).toMatch(/nome/);
    expect(t).toMatch(/não pode ficar vazio nem repetido/);
    expect(t).toMatch(/sem regravar nenhum produto/);
    expect(t).toMatch(/próximo número/);
    expect(t).toMatch(/em uso \(N ocorrências\)/);
    expect(t).toMatch(/o último da lista não pode ser removido/);
    expect(t).toMatch(/permissão “Lançamento”/);
    expect(t).toMatch(/nome vale antes do número/); // aviso âmbar do nome-número (M5)
  });

  it("Exportar: 'Lançamento' sai com o NOME (o texto antigo 'só o número, de 1 a 5' sumiu)", () => {
    const t = txt("exportar_dados");
    expect(t).toMatch(/“Lançamento” sai com o NOME configurado em Cadastro › Atributos › Lançamentos/);
    expect(t).not.toMatch(/só o número/);
    expect(t).not.toMatch(/número da semana de lançamento/);
  });

  it("Planejamento: o campo é 'Coleção · Subcoleção · Linha · Lançamento · Mês de Planejamento · Ano' (dentro de Informações Gerais) e diz de onde vem a lista", () => {
    const t = txt("criacao_planejamento");
    expect(t).toMatch(/Coleção · Subcoleção · Linha · Lançamento · Mês de Planejamento · Ano/);
    expect(t).not.toMatch(/Coleção · Subcoleção · Semana/);
    expect(t).toMatch(/Cadastro › Atributos › Lançamentos/);
  });

  it("OTB: lançamentos com o nome configurado, o nome segue a POSIÇÃO; nada de 'semanas 1 a 5' solto", () => {
    const t = txt("otb");
    expect(t).toMatch(/nome configurado em Cadastro › Atributos › Lançamentos/);
    expect(t).toMatch(/o nome segue a POSIÇÃO/);
    expect(t).not.toMatch(/\(1 a 5\)/);
    expect(t).not.toMatch(/nos lançamentos 1 a 5/);
    expect(t).not.toMatch(/nas semanas 1 a 5/);
  });

  it("Importar: a coluna 'Semana' da aba Modelo aceita nome ou número; desconhecido = erro da linha", () => {
    const t = txt("importar");
    expect(t).toMatch(/coluna “Semana” é o Lançamento/);
    expect(t).toMatch(/NOME ou o NÚMERO/);
    expect(t).toMatch(/erro da linha/);
    expect(t).toMatch(/menor número/); // 2 nomes iguais depois de normalizar (M4)
  });

  it("Dashboard: Leadtime fala em lançamento (com o nome) e o Relatório usa o eixo 'Lançamento'", () => {
    expect(txt("dashboard_leadtime")).toMatch(/coleção, subcoleção, lançamento/);
    expect(txt("dashboard_leadtime")).not.toMatch(/coleção, subcoleção, semana/);
    const rel = txt("dashboard_relatorios");
    expect(rel).toMatch(/mês, ano, lançamento/);
    expect(rel).toMatch(/eixo “Lançamento” mostra o NOME/);
    expect(rel).not.toMatch(/\(mês, semana…\)/);
  });
});
