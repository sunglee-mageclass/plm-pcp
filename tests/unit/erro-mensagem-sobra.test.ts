// E1 delta da sobra (D4) — o texto PT do erro que o servidor devolve quando a sobra pela proporção chega SEM confirmação (migration 20261231176000, ASCII, P0001):
//   `sobra_nao_confirmada: vN total T sobra S`                    — cor do card (Sheet do Planejamento / Plan. Tecido, vaga COM card)
//   `sobra_nao_confirmada: vaga <slot_id> vN total T sobra S`     — vaga SEM card do Plan. Tecido
// O diálogo de confirmação vem ANTES do Salvar, então este erro é a rede de segurança (aba velha, corrida): nada foi gravado. O CHAMADOR resolve `vN` → nome da cor (como o `grade_nao_fecha`).
import { describe, it, expect } from "vitest";
import {
  PREFIXO_SOBRA_NAO_CONFIRMADA,
  RE_SOBRA_NAO_CONFIRMADA,
  mensagemBackend,
  mensagemErro,
  parseSobraNaoConfirmada,
  textoErroSalvarCard,
  textoSobraNaoConfirmada,
} from "@/lib/erro-mensagem";

const SLOT = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";

describe("parseSobraNaoConfirmada — o formato ASCII do banco", () => {
  it("card: vN total T sobra S (sem vaga)", () => {
    expect(parseSobraNaoConfirmada("sobra_nao_confirmada: v1 total 74 sobra 2")).toEqual({ vaga: null, cor: 1, total: 74, sobra: 2 });
    expect(parseSobraNaoConfirmada("  sobra_nao_confirmada: v12 total 1000 sobra 8 ")).toEqual({ vaga: null, cor: 12, total: 1000, sobra: 8 });
  });
  it("vaga sem card: o slot_id (uuid) vem antes do vN", () => {
    expect(parseSobraNaoConfirmada(`sobra_nao_confirmada: vaga ${SLOT} v3 total 74 sobra 2`)).toEqual({ vaga: SLOT, cor: 3, total: 74, sobra: 2 });
  });
  it("outro texto = null (inclusive o grade_nao_fecha, que tem formato próprio)", () => {
    expect(parseSobraNaoConfirmada("grade_nao_fecha: v1 total 74 soma 73")).toBeNull();
    expect(parseSobraNaoConfirmada("sobra_nao_confirmada")).toBeNull();
    expect(parseSobraNaoConfirmada("sobra_nao_confirmada: v1 total x sobra 2")).toBeNull();
    expect(parseSobraNaoConfirmada("")).toBeNull();
  });
  it("a RegExp exportada tem o contrato do plano (grupo 1 = vaga opcional, 2 = cor, 3 = total, 4 = sobra)", () => {
    const m = RE_SOBRA_NAO_CONFIRMADA.exec(`sobra_nao_confirmada: vaga ${SLOT} v3 total 74 sobra 2`);
    expect(m?.slice(1)).toEqual([SLOT, "3", "74", "2"]);
    expect(PREFIXO_SOBRA_NAO_CONFIRMADA).toBe("sobra_nao_confirmada:");
  });
});

describe("textoSobraNaoConfirmada — a frase do plano", () => {
  // Ruling 78 (a): o plural é calculado (1 peça que sobra / N peças que sobram), não "peça(s)".
  it("'A cor {cor} tem {S} peças que sobram pela proporção e precisa ser confirmada antes de salvar.' (S = 1: '1 peça que sobra')", () => {
    expect(textoSobraNaoConfirmada("Azul", 2)).toBe("A cor Azul tem 2 peças que sobram pela proporção e precisa ser confirmada antes de salvar.");
    expect(textoSobraNaoConfirmada("Azul", 1)).toBe("A cor Azul tem 1 peça que sobra pela proporção e precisa ser confirmada antes de salvar.");
    expect(textoSobraNaoConfirmada("Azul", 7)).toBe("A cor Azul tem 7 peças que sobram pela proporção e precisa ser confirmada antes de salvar.");
    expect(textoSobraNaoConfirmada("Azul", 1)).not.toContain("peça(s)");
  });
});

describe("mensagemBackend / mensagemErro / textoErroSalvarCard — traduzem o erro", () => {
  it("mensagemBackend sem o nome da cor: usa o número ('A cor 1 tem …'); só vale P0001 com o formato do banco", () => {
    expect(mensagemBackend("P0001", "sobra_nao_confirmada: v1 total 74 sobra 2")).toBe("A cor 1 tem 2 peças que sobram pela proporção e precisa ser confirmada antes de salvar.");
    expect(mensagemBackend("P0001", `sobra_nao_confirmada: vaga ${SLOT} v3 total 74 sobra 5`)).toBe("A cor 3 tem 5 peças que sobram pela proporção e precisa ser confirmada antes de salvar.");
    expect(mensagemBackend("42501", "sobra_nao_confirmada: v1 total 74 sobra 2")).toBeNull();
    expect(mensagemBackend("P0001", "sobra_nao_confirmada: lixo")).toBeNull();
  });
  it("mensagemErro (o caminho da tela) devolve o mesmo texto", () => {
    expect(mensagemErro({ code: "P0001", message: "sobra_nao_confirmada: v2 total 83 sobra 2" }, "fb")).toBe(
      "A cor 2 tem 2 peças que sobram pela proporção e precisa ser confirmada antes de salvar.",
    );
  });
  it("textoErroSalvarCard (Planejamento): o vN é o NÚMERO da cor do Tecido 1 do card → o NOME da cor; sem nome cai no número", () => {
    const nomes: Record<number, string> = { 1: "Azul", 2: " " };
    const nomeDaCor = (n: number) => nomes[n];
    expect(textoErroSalvarCard({ code: "P0001", message: "sobra_nao_confirmada: v1 total 74 sobra 2" }, nomeDaCor)).toBe(
      "A cor Azul tem 2 peças que sobram pela proporção e precisa ser confirmada antes de salvar.",
    );
    expect(textoErroSalvarCard({ code: "P0001", message: "sobra_nao_confirmada: v2 total 74 sobra 2" }, nomeDaCor)).toBe(
      "A cor 2 tem 2 peças que sobram pela proporção e precisa ser confirmada antes de salvar.",
    );
    expect(textoErroSalvarCard({ code: "P0001", message: "sobra_nao_confirmada: v9 total 74 sobra 2" }, nomeDaCor)).toContain("A cor 9 tem");
  });
  it("o grade_nao_fecha segue com o texto de sempre", () => {
    expect(textoErroSalvarCard({ code: "P0001", message: "grade_nao_fecha: v1 total 91 soma 90" }, () => "Azul")).toBe("A grade de Azul não fecha: total 91, tamanhos somam 90");
  });
});
