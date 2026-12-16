// Auditoria legível × campo "Entrada" da OC de Tecido (dez/2026, T7 da frente "OC Tecido: campo Entrada").
// O gatilho `audit_ocs_tecido` → `fn_audit` (intocado) já grava QUEM mudou a Entrada, QUANDO e o {de, para} de cada coluna `entrada*` que mudou;
// aqui só se confere a LEGIBILIDADE na tela de Auditoria (e no Histórico, que usa a mesma fonte): rótulos, o id da coleção oculto e o mês pelo
// nome em português da ordem. Arquivo PRÓPRIO (a E1 edita `audit-legivel.test.ts`). Desenho: docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md §3.9.
import { describe, expect, it } from "vitest";
import { CAMPOS_OCULTOS, CAMPOS_OCULTOS_SO_NA_EXIBICAO, campoLabel, ehCampoOculto, valLegivel } from "@/lib/audit-legivel";
import { MESES_PT } from "@/lib/meses-pt";

describe("Auditoria — rótulos da Entrada da OC de Tecido", () => {
  it("os 5 campos têm rótulo próprio (os 4 com '·' NÃO caem no initcap automático)", () => {
    expect(campoLabel("entrada")).toBe("Entrada");
    expect(campoLabel("entrada_colecao")).toBe("Entrada · Coleção");
    expect(campoLabel("entrada_subcolecao")).toBe("Entrada · Subcoleção");
    expect(campoLabel("entrada_mes")).toBe("Entrada · Mês");
    expect(campoLabel("entrada_ano")).toBe("Entrada · Ano");
  });

  it("o id da coleção fica oculto na exibição (o nome já aparece em 'Entrada · Coleção'); os outros 5 NÃO são ocultos", () => {
    expect(ehCampoOculto("entrada_colecao_id")).toBe(true);
    expect(CAMPOS_OCULTOS_SO_NA_EXIBICAO.has("entrada_colecao_id")).toBe(true);
    for (const k of ["entrada", "entrada_colecao", "entrada_subcolecao", "entrada_mes", "entrada_ano"]) {
      expect(ehCampoOculto(k), k).toBe(false);
    }
  });

  it("o id NÃO entra em CAMPOS_OCULTOS: aquele é o ruído técnico espelhado no v_ruido do SQL historico_modelo (anti-drift do Histórico) e não mudou", () => {
    expect([...CAMPOS_OCULTOS].sort()).toEqual(["ref_auto", "rev", "tenant_id"]);
    expect(CAMPOS_OCULTOS.has("entrada_colecao_id")).toBe(false);
  });

  it("não mexeu nos ocultos de antes", () => {
    for (const k of ["tenant_id", "rev", "ref_auto"]) expect(ehCampoOculto(k), k).toBe(true);
  });
});

describe("Auditoria — valores da Entrada", () => {
  it("o mês (a ORDEM 1..12 gravada) sai pelo nome em português, como número ou como texto", () => {
    expect(valLegivel("entrada_mes", 11, {})).toBe("Novembro");
    expect(valLegivel("entrada_mes", "11", {})).toBe("Novembro");
    expect(valLegivel("entrada_mes", 1, {})).toBe("Janeiro");
    expect(valLegivel("entrada_mes", 12, {})).toBe("Dezembro");
  });

  it("os 12 meses batem com a lista fonte única (MESES_PT)", () => {
    for (let ordem = 1; ordem <= 12; ordem++) expect(valLegivel("entrada_mes", ordem, {}), String(ordem)).toBe(MESES_PT[ordem - 1]);
  });

  it("mês fora de 1..12 ou que não é número mostra o valor como veio (nunca lança, nunca 'undefined')", () => {
    expect(valLegivel("entrada_mes", 13, {})).toBe("13");
    expect(valLegivel("entrada_mes", 0, {})).toBe("0");
    expect(valLegivel("entrada_mes", "abc", {})).toBe("abc");
  });

  it("vazio = '—' (apagar a Entrada aparece como 'de X para —')", () => {
    expect(valLegivel("entrada", "", {})).toBe("—");
    expect(valLegivel("entrada", null, {})).toBe("—");
    expect(valLegivel("entrada_mes", null, {})).toBe("—");
    expect(valLegivel("entrada_ano", "", {})).toBe("—");
  });

  it("texto, coleção, subcoleção e ano saem como foram gravados", () => {
    expect(valLegivel("entrada", "entrada de Novembro, coleção Resort 27, R1", {})).toBe("entrada de Novembro, coleção Resort 27, R1");
    expect(valLegivel("entrada_colecao", "Resort 27", {})).toBe("Resort 27");
    expect(valLegivel("entrada_subcolecao", "R1", {})).toBe("R1");
    expect(valLegivel("entrada_ano", "2027", {})).toBe("2027");
  });

  it("só o campo entrada_mes é convertido: um 'mes' de outra tabela segue como veio", () => {
    expect(valLegivel("mes", 11, {})).toBe("11");
    expect(valLegivel("ordem", 11, {})).toBe("11");
  });
});
