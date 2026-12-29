import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { moduloGuiaGeral } from "@/lib/manual/estrutura";

const src = readFileSync("src/lib/manual/conteudo/colaboracao.ts", "utf8");
const secoes = conteudoDaTela("manual");
const texto = JSON.stringify(secoes);

describe("Manual: seção de colaboração em tempo real", () => {
  it("existe no agregador, ancorada no pageKey `manual`, com os títulos dos 4 pontos", () => {
    expect(secoes.map((s) => s.id)).toEqual([
      "equipe-atualiza-sozinha",
      "equipe-quem-esta-editando",
      "equipe-setas-ao-vivo",
      "equipe-mesmo-lugar",
    ]);
  });
  it("explica as setas ao vivo", () => {
    // só a seção nova: o `—` existe de propósito na frase do aviso de conflito (“Alguém salvou agora — N campo(s)…”), que é a frase da tela
    const t = JSON.stringify(secoes.find((s) => s.id === "equipe-setas-ao-vivo"));
    expect(t).toMatch(/seta/);
    expect(t).toMatch(/mesmo card|mesmo registro/);
    expect(t).toMatch(/some/);
    expect(t).toMatch(/celular/);
    expect(t).toMatch(/sua (própria )?loja/);
    expect(t).toMatch(/está num campo/);
    expect(t).toMatch(/duas telas estiverem iguais/);
    expect(t).not.toMatch(/—/);
  });
  it("as setas: onde aparecem, o que mostram e o que não fazem", () => {
    const t = JSON.stringify(secoes.find((s) => s.id === "equipe-setas-ao-vivo"));
    // as 7 telas, pelo nome que quem usa conhece (a 7ª é a ficha "Medidas da Peça" do CQ do PCP, Deploy F)
    for (const tela of [/Planejamento/, /Desenvolvimento/, /Plan\. Tecido/, /Explosão/, /de Tecido/, /Produto Acabado/, /Produto Importado/, /CQ do PCP/, /Medidas da Peça/]) expect(t).toMatch(tela);
    expect(t).toMatch(/onde está o mouse/);
    expect(t).toMatch(/não o que ela digita|não mostra o que ela digita/);
    expect(t).toMatch(/5 segundos/);
    expect(t).toMatch(/só lê/);
    expect(t).toMatch(/rola a tela sem mexer o mouse/);
    expect(t).toMatch(/Auditoria/);
    expect(t).toMatch(/não muda nada/);
    // fora de campo, sobre barra parada ou tabela que rola de lado a seta some; nas linhas de custo ela também depende de as telas estarem iguais
    expect(t).toMatch(/barra que fica parada/);
    expect(t).toMatch(/tabela que rola de lado/);
    expect(t).toMatch(/linhas de custo/);
    // sem termo de programação nem número de milissegundo (mesma lista dos outros testes do Manual)
    expect(t).not.toMatch(/gatilho|trigger|RPC|migration|jsonb|deploy|banco de dados|payload|query|\bAPI\b|rollback|\bmd5\b|\bms\b|milissegundo|realtime|canal|\.tsx?\b/i);
  });
  it("a seção das setas diz 'Sete telas mostram a seta', cita a mesma ficha do CQ do PCP na regra de quem se vê e não deixa o número velho de 6 telas", () => {
    const sec = secoes.find((s) => s.id === "equipe-setas-ao-vivo")!;
    const t = JSON.stringify(sec);
    expect(t).toMatch(/Sete telas mostram a seta/);
    expect(t).toMatch(/mesma ficha do CQ do PCP/);
    // sem número solto de "6 telas" que ficou velho
    expect(t).not.toMatch(/\b(6|seis) telas\b/i);
  });
  it("seção aberta só de um lado: a seta volta quando a pessoa entra num campo que também aparece na tela de quem vê (não em qualquer campo)", () => {
    const t = JSON.stringify(secoes.find((s) => s.id === "equipe-setas-ao-vivo"));
    expect(t).toMatch(/campo que também aparece na sua tela/);
    expect(t).not.toMatch(/entrar num campo de novo/);
  });
  it("partes da tela em que a seta só aparece com as telas iguais, e card ou OC nova sem seta", () => {
    const t = JSON.stringify(secoes.find((s) => s.id === "equipe-setas-ao-vivo"));
    expect(t).toMatch(/Em algumas partes da tela/);
    expect(t).toMatch(/linhas de uma tabela/);
    expect(t).toMatch(/card ou numa OC nova, que ainda não foi salva, não aparece seta/);
  });
  it("explica a atualização automática (sem recarregar / F5)", () => {
    expect(texto).toMatch(/sozinha/);
    expect(texto).toMatch(/F5/);
  });
  it("explica o anel/cor/quem está editando", () => {
    expect(texto).toMatch(/também está nesta tela/);
    expect(texto).toMatch(/anel colorido ao redor do campo/);
    expect(texto).toMatch(/cor própria/);
    expect(texto).toMatch(/em qual campo/);
  });
  it("explica o aviso de conflito (manter o meu / usar o novo / nada apagado em silêncio)", () => {
    expect(texto).toMatch(/Alguém salvou agora/);
    expect(texto).toMatch(/em conflito/);
    expect(texto).toMatch(/manter meu/);
    expect(texto).toMatch(/usar o novo/);
    expect(texto).toMatch(/Salvar fica travado/);
    expect(texto).toMatch(/Nada é apagado em silêncio/);
  });
  it("não promete co-edição ao vivo (Onda 3 futura)", () => {
    expect(texto).not.toMatch(/enquanto (ela )?digita[^.]*você (vê|acompanha)/i);
    expect(texto).toMatch(/Você não vê o que ela está digitando/);
  });
  it("o Guia geral só aparece quando há conteúdo e é universal (sem pageKey de permissão)", () => {
    expect(moduloGuiaGeral(false)).toBeNull();
    const g = moduloGuiaGeral(true)!;
    expect(g.telas[0].pageKey).toBe("manual");
    expect(src).toMatch(/manual: TRABALHAR_EM_EQUIPE/);
  });
});
