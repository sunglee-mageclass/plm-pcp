import { describe, it, expect } from "vitest";
import {
  STATUS_PLANEJAMENTO,
  TEXTO_GATE_ORDEM,
  rotuloStatusPlanejamento,
  statusAoEnviarOrdem,
  statusLiberaOrdem,
  statusPlanejamentoEfetivo,
} from "@/lib/status-planejamento";

describe("status-planejamento (fonte única dos 4 status)", () => {
  it("lista: valores e rótulos na ordem do desenho (planejado = Em desenvolvimento; aprovado novo)", () => {
    expect(STATUS_PLANEJAMENTO.map((s) => s.value)).toEqual(["em_planejamento", "planejado", "aprovado", "reprovado"]);
    expect(STATUS_PLANEJAMENTO.map((s) => s.label)).toEqual(["Em planejamento", "Em desenvolvimento", "Aprovado", "Reprovado"]);
  });

  it("efetivo: vazio, NULL e só espaços = em_planejamento; senão o valor aparado", () => {
    expect(statusPlanejamentoEfetivo(null)).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo(undefined)).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo("")).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo("   ")).toBe("em_planejamento");
    expect(statusPlanejamentoEfetivo(" planejado ")).toBe("planejado");
  });

  it("rótulo: pelo efetivo; valor desconhecido = initcap com _ → espaço (espelho do SQL)", () => {
    expect(rotuloStatusPlanejamento(null)).toBe("Em planejamento");
    expect(rotuloStatusPlanejamento("  ")).toBe("Em planejamento");
    expect(rotuloStatusPlanejamento("planejado")).toBe("Em desenvolvimento");
    expect(rotuloStatusPlanejamento("aprovado")).toBe("Aprovado");
    expect(rotuloStatusPlanejamento("reprovado")).toBe("Reprovado");
    expect(rotuloStatusPlanejamento("em_revisao")).toBe("Em Revisao");
  });

  it("libera a Ordem só com planejado ou aprovado", () => {
    expect(statusLiberaOrdem("aprovado")).toBe(true);
    expect(statusLiberaOrdem("planejado")).toBe(true);
    expect(statusLiberaOrdem("em_planejamento")).toBe(false);
    expect(statusLiberaOrdem(null)).toBe(false);
    expect(statusLiberaOrdem("reprovado")).toBe(false);
  });

  it("Enviar a Ordem: aprovado fica aprovado (não rebaixa); qualquer outro vira planejado", () => {
    expect(statusAoEnviarOrdem("aprovado")).toBe("aprovado");
    expect(statusAoEnviarOrdem("planejado")).toBe("planejado");
    expect(statusAoEnviarOrdem("em_planejamento")).toBe("planejado");
    expect(statusAoEnviarOrdem(null)).toBe("planejado");
  });

  it("texto do gate cita os 2 rótulos que liberam", () => {
    expect(TEXTO_GATE_ORDEM).toBe('Defina o Status como "Em desenvolvimento" ou "Aprovado".');
  });
});
