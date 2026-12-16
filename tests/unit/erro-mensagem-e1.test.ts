// E1 T9 — textos PT dos códigos que o banco devolve na grade única (migrations 20261231130000..180000):
//  - P0001 `grade_nao_fecha: vN total T soma S` (ASCII; o trigger e a gravação única; o CHAMADOR resolve a cor pelo vN);
//  - P0001 `renumerar_bloqueado: <tabela>` (cor que sai/muda de lugar num card cujo CAD já foi cortado ou tem CQ/Direcionamento);
//  - P0001 `payload_invalido: …` (id de outra loja no Salvar único);
//  - 23505 do índice `modelo_tecidos_modelo_tipo_numero_uq` (T6: 2 blocos do mesmo tipo/número no card);
//  - P0001 `vaga_ja_tem_card: a vaga ja tem um card` (revisão final: "Criar card" numa vaga que já tem card; ASCII, a tela traduz);
//  - 40P01 residual (Ruling 30): só o Plan. Tecido usa o texto dele.
import { describe, it, expect } from "vitest";
import {
  mensagemBackend, mensagemErro, textoGradeNaoFecha, TEXTO_SALVOU_AO_MESMO_TEMPO, TEXTO_RENUMERAR_BLOQUEADO, TEXTO_RENUMERAR_CAD_ENVIADO, TEXTO_PAYLOAD_INVALIDO, TEXTO_BLOCO_TECIDO_DUPLICADO, TEXTO_VAGA_JA_TEM_CARD,
} from "@/lib/erro-mensagem";

describe("mensagemBackend — grade única (E1)", () => {
  it("grade_nao_fecha: 'A grade de {cor} não fecha: total {t}, tamanhos somam {s}' — sem a cor, 'cor N' (o chamador resolve o nome pelo vN)", () => {
    expect(mensagemBackend("P0001", "grade_nao_fecha: v2 total 74 soma 73")).toBe("A grade de cor 2 não fecha: total 74, tamanhos somam 73");
    expect(mensagemErro({ code: "P0001", message: "grade_nao_fecha: v1 total 10 soma 0" }, "fb")).toBe("A grade de cor 1 não fecha: total 10, tamanhos somam 0");
  });
  it("textoGradeNaoFecha monta o texto com o nome da cor que o chamador resolveu", () => {
    expect(textoGradeNaoFecha("AZUL", 74, 73)).toBe("A grade de AZUL não fecha: total 74, tamanhos somam 73");
  });
  it("grade_nao_fecha só vale para P0001 e só com o formato do banco", () => {
    expect(mensagemBackend("42501", "grade_nao_fecha: v2 total 74 soma 73")).toBeNull();
    expect(mensagemBackend("P0001", "grade_nao_fecha")).toBeNull();
  });
  it("renumerar_bloqueado: a cor já tem CQ/Direcionamento — 'tire-a pelo Planejamento'", () => {
    expect(TEXTO_RENUMERAR_BLOQUEADO).toBe("Esta cor já tem CQ/Direcionamento — tire-a pelo Planejamento");
    for (const tabela of ["cq_variantes", "cq_pos_variantes", "direcionamento", "direcionamento_lojas"]) {
      expect(mensagemBackend("P0001", `renumerar_bloqueado: ${tabela}`)).toBe(TEXTO_RENUMERAR_BLOQUEADO);
    }
    expect(mensagemErro({ code: "P0001", message: "renumerar_bloqueado: direcionamento" }, "fb")).toBe(TEXTO_RENUMERAR_BLOQUEADO);
  });
  it("renumerar_bloqueado: cad_enviado_corte (T9-M7) tem texto PRÓPRIO — o card foi enviado ao corte, não tem CQ/Direcionamento", () => {
    expect(TEXTO_RENUMERAR_CAD_ENVIADO).toBe("Este card já foi enviado ao corte — as cores dele não podem ser tiradas nem trocadas de lugar");
    expect(TEXTO_RENUMERAR_CAD_ENVIADO).not.toMatch(/CQ|Direcionamento/);
    expect(mensagemBackend("P0001", "renumerar_bloqueado: cad_enviado_corte")).toBe(TEXTO_RENUMERAR_CAD_ENVIADO);
    expect(mensagemErro({ code: "P0001", message: "renumerar_bloqueado: cad_enviado_corte" }, "fb")).toBe(TEXTO_RENUMERAR_CAD_ENVIADO);
    // não confunde com outro motivo que só comece parecido, nem com outro código
    expect(mensagemBackend("P0001", "renumerar_bloqueado: cad_enviado_corte_x")).toBe(TEXTO_RENUMERAR_BLOQUEADO);
    expect(mensagemBackend("P0001", "renumerar_bloqueado: cad_diverge")).toBe(TEXTO_RENUMERAR_BLOQUEADO);
    expect(mensagemBackend("42501", "renumerar_bloqueado: cad_enviado_corte")).toBeNull();
  });
  it("payload_invalido (id de outra loja no Salvar): manda recarregar a tela", () => {
    for (const m of ["payload_invalido: artigo de outra loja", "payload_invalido: variante de outra loja", "payload_invalido: variante de outro artigo"]) {
      expect(mensagemBackend("P0001", m)).toBe(TEXTO_PAYLOAD_INVALIDO);
    }
    expect(TEXTO_PAYLOAD_INVALIDO).toBe("Os dados enviados não são válidos para esta loja — recarregue a tela");
  });
  it("vaga_ja_tem_card (Criar card numa vaga que já tem card): 'Esta vaga já tem um card … nada foi criado' — só P0001, só com o prefixo do banco", () => {
    const m = "vaga_ja_tem_card: a vaga ja tem um card";
    expect(mensagemBackend("P0001", m)).toBe(TEXTO_VAGA_JA_TEM_CARD);
    expect(mensagemErro({ code: "P0001", message: m }, "fb")).toBe(TEXTO_VAGA_JA_TEM_CARD);
    expect(TEXTO_VAGA_JA_TEM_CARD).toBe("Esta vaga já tem um card (outra pessoa pode tê-lo criado agora). Recarregue o Plan. Tecido — nada foi criado.");
    expect(mensagemBackend("42501", m)).toBeNull();
    expect(mensagemBackend("P0001", "vaga: outra coisa")).toBeNull();
  });
  it("23505 do índice modelo_tecidos_modelo_tipo_numero_uq: o card já tem esse bloco de tecido", () => {
    const m = 'duplicate key value violates unique constraint "modelo_tecidos_modelo_tipo_numero_uq"';
    expect(mensagemBackend("23505", m)).toBe(TEXTO_BLOCO_TECIDO_DUPLICADO);
    expect(TEXTO_BLOCO_TECIDO_DUPLICADO).toBe("Este card já tem esse bloco de tecido — recarregue a tela");
    expect(mensagemErro({ code: "23505", message: m }, "fb")).toBe(TEXTO_BLOCO_TECIDO_DUPLICADO);
  });
  it("um 23505 qualquer segue com o texto de sempre", () => {
    expect(mensagemBackend("23505", "duplicate key value violates unique constraint \"outro_uq\"")).toBeNull();
    expect(mensagemErro({ code: "23505", message: "duplicate key" }, "fb")).toBe("Já existe um registro com esses dados (valor duplicado).");
  });
  it("P0409 segue com o texto genérico de sempre (o Plan. Tecido refaz o merge sozinho)", () => {
    expect(mensagemErro({ code: "P0409", message: "conflito_versao: plan_tecido" }, "fb")).toMatch(/Outra pessoa salvou/);
  });
  it("40P01 do Plan. Tecido: 'Outra pessoa salvou ao mesmo tempo — tente de novo' (nada se perdeu, o rascunho fica na tela)", () => {
    expect(TEXTO_SALVOU_AO_MESMO_TEMPO).toBe("Outra pessoa salvou ao mesmo tempo — tente de novo. Nada foi perdido: as suas alterações continuam na tela.");
  });
});
