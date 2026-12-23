// Auditoria × Mural (Task 17): as linhas que o Mural grava (pedido de troca, aparência, fotos de referência) saem legíveis. O "de" e o "para" delas são RETRATOS (um objeto chato),
// não um valor só: a tela mostra um par por chave ("Lançamento: 1 → —") em vez de "De: 3 item(s)". Puro: só `paresDaLinha` e `valLegivel`.
import { describe, expect, it } from "vitest";
import { paresDaLinha } from "@/lib/auditoria/agrupar";
import { TEXTO_VALOR_OCULTO, campoLabel, valLegivel } from "@/lib/audit-legivel";
import type { LinhaAuditoria } from "@/lib/auditoria/leitor";

type Dados = LinhaAuditoria["dados"];
const ctx = { nomes: {} as Record<string, string>, fuso: "America/Sao_Paulo" };
const valor = (v: unknown) => ({ tipo: "valor" as const, valor: v });
const resumo = (dados: Dados) => paresDaLinha({ dados }, ctx).map((p) => `${p.rotulo}: ${p.de ?? "·"} → ${p.para}`);

describe("Auditoria × Mural — pedido de troca de lançamento", () => {
  it("o 'de' e o 'para' viram um par por chave, no lugar do primeiro dos dois, e o resto da linha segue", () => {
    const dados: Dados = {
      de: valor({ Coleção: "SUMMER 27", Subcoleção: "Vestidos", Lançamento: "3" }),
      para: valor({ Coleção: "SUMMER 27", Subcoleção: "Saias", Lançamento: "5" }),
      motivo: valor("Atraso do tecido"),
    };
    expect(resumo(dados)).toEqual([
      "Coleção: SUMMER 27 → SUMMER 27",
      "Subcoleção: Vestidos → Saias",
      "Lançamento: 3 → 5",
      "Motivo: · → Atraso do tecido",
    ]);
  });

  it("'sem lançamento': o banco tira a chave vazia do retrato, e a chave 'Lançamento' continua aparecendo, com '—' do lado que ficou vazio", () => {
    const dados: Dados = {
      de: valor({ Coleção: "SUMMER 27", Subcoleção: "Vestidos", Lançamento: "1" }),
      para: valor({ Coleção: "SUMMER 27", Subcoleção: "Vestidos" }),
      motivo: valor("Sai desta semana"),
    };
    expect(resumo(dados)).toContain("Lançamento: 1 → —");
    // E ao contrário (peça que ganha lançamento): a chave só existe no "para".
    expect(resumo({ de: valor({ Coleção: "A" }), para: valor({ Coleção: "A", Lançamento: "2" }) })).toContain("Lançamento: — → 2");
  });

  it("decisão: quem pediu, quem decidiu, se foi a mesma pessoa (Sim/Não) e o motivo da decisão", () => {
    const dados: Dados = {
      de: valor({ Coleção: "A", Lançamento: "1" }), para: valor({ Coleção: "A", Lançamento: "2" }),
      pedido_por_nome: valor("Maria"), decidido_por_nome: valor("João"), mesma_pessoa: valor(false), motivo_decisao: valor("ok"),
    };
    const t = resumo(dados);
    expect(t).toContain("Pedido por: · → Maria");
    expect(t).toContain("Decidido por: · → João");
    expect(t).toContain("Quem pediu também decidiu: · → Não");
    expect(t).toContain("Motivo da decisão: · → ok");
    expect(valLegivel("mesma_pessoa", true, {})).toBe("Sim");
  });

  it("chave escondida pelo banco dentro do retrato continua escondida (nunca vira '—')", () => {
    const pares = paresDaLinha({ dados: { de: valor({ Coleção: "A", Lançamento: { oculto: true } }), para: valor({ Coleção: "B" }) } }, ctx);
    const lanc = pares.find((p) => p.rotulo === "Lançamento")!;
    expect(lanc.de).toBe(TEXTO_VALOR_OCULTO);
  });
});

describe("Auditoria × Mural — aparência e fotos de referência", () => {
  it("aparência: rótulos em português e 'de' vazio na primeira vez", () => {
    const dados: Dados = {
      alvo: valor("faixa"), colecao_id: valor("c1"),
      de: valor(null),
      para: valor({ cor_fundo: "#1c2742", cor_titulo: "#ffffff", fonte_titulo: "playfair", tamanho_titulo: "G" }),
    };
    const t = resumo(dados);
    expect(t).toContain("Cor de fundo: — → #1c2742");
    expect(t).toContain("Cor do título: — → #ffffff");
    expect(t).toContain("Fonte do título: — → playfair");
    expect(t).toContain("Tamanho do título: — → G");
    expect(t).toContain("Parte do quadro: · → Faixa da coleção");
    expect(t.join("\n")).not.toMatch(/item\(s\)/);
  });

  it("aparência que muda uma chave só mostra os dois lados de cada chave", () => {
    const de = { cor_fundo: "#ffffff", cor_titulo: "#000000", fonte_titulo: "outfit", tamanho_titulo: "M" };
    const t = resumo({ alvo: valor("painel"), de: valor(de), para: valor({ ...de, cor_fundo: "#eeeeee" }) });
    expect(t).toContain("Cor de fundo: #ffffff → #eeeeee");
    expect(t).toContain("Parte do quadro: · → Painel da subcoleção");
  });

  it("fotos de referência: rótulos de cada chave", () => {
    const t = resumo({ colecao_id: valor("c1"), fotos_na_ordem: valor(4), escondeu: valor(["a"]), voltou_a_mostrar: valor([]), adicionou: valor(["b", "c"]), removeu: valor([]) });
    expect(t).toContain("Fotos na ordem: · → 4");
    expect(t).toContain("Escondeu do Mural: · → 1 item(s)");
    expect(t).toContain("Voltou a mostrar: · → —");
    expect(t).toContain("Adicionou: · → 2 item(s)");
    expect(campoLabel("removeu")).toBe("Removeu");
    expect(campoLabel("colecao_id")).toBe("Coleção");
    expect(campoLabel("subcolecao_id")).toBe("Subcoleção");
  });
});

describe("Auditoria — 'de' e 'para' que NÃO são retrato seguem como antes", () => {
  it("texto, lista ou valor escondido: sem desdobrar", () => {
    expect(resumo({ de: valor("a"), para: valor("b") })).toEqual(["De: · → a", "Para: · → b"]);
    expect(resumo({ de: valor(["x"]), para: valor({ Coleção: "A" }) })).toEqual(["De: · → 1 item(s)", "Para: · → 1 item(s)"]);
    const pares = paresDaLinha({ dados: { de: { tipo: "oculto" }, para: valor({ Coleção: "A" }) } }, ctx);
    expect(pares[0].oculto).toBe(true);
  });

  it("retrato vazio dos dois lados: nada a desdobrar, a linha sai como antes", () => {
    expect(resumo({ de: valor({}), para: valor({}) })).toEqual(["De: · → —", "Para: · → —"]);
  });

  it("campo comum (troca de uma coluna) não muda", () => {
    const pares = paresDaLinha({ dados: { nome: { tipo: "troca", de: "A", para: "B" } } }, ctx);
    expect(pares).toEqual([{ campo: "nome", rotulo: "Nome", de: "A", para: "B", oculto: false }]);
  });
});
