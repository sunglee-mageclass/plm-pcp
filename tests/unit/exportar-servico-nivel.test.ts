import { describe, it, expect } from "vitest";
import {
  CHAVES_SERVICO, CHAVES_SERVICO_RESUMO, servicoPrecisaNivel1, niveisComSkuPai, misturaResumoEServico,
} from "@/components/exportar/servico-nivel";

describe("servicoPrecisaNivel1", () => {
  it("true quando há campo de serviço e o nível 1 não está marcado", () => {
    expect(servicoPrecisaNivel1(["ref", "servico_nome"], ["2"])).toBe(true);
    expect(servicoPrecisaNivel1(["servico_status"], ["2", "3"])).toBe(true);
  });
  it("false quando o nível 1 está marcado", () => {
    expect(servicoPrecisaNivel1(["ref", "servico_valor"], ["1", "2"])).toBe(false);
    expect(servicoPrecisaNivel1(["servico_fornecedor"], ["1"])).toBe(false);
  });
  it("false sem campo de serviço", () => {
    expect(servicoPrecisaNivel1(["ref", "nome"], ["2"])).toBe(false);
    expect(servicoPrecisaNivel1([], [])).toBe(false);
  });
  it("cada uma das 4 chaves de serviço dispara o aviso", () => {
    expect(CHAVES_SERVICO).toHaveLength(4);
    for (const k of CHAVES_SERVICO) expect(servicoPrecisaNivel1([k], ["3"])).toBe(true);
  });
});

describe("niveisComSkuPai", () => {
  it("adiciona o 1 preservando a ordem do driver e os já marcados", () => {
    expect(niveisComSkuPai(["3", "2"], ["1", "2", "3"])).toEqual(["1", "2", "3"]);
    expect(niveisComSkuPai(["3"], ["1", "2", "3"])).toEqual(["1", "3"]);
    expect(niveisComSkuPai(["2"], ["1", "2", "3"])).toEqual(["1", "2"]);
  });
  it("é idempotente quando o 1 já está marcado", () => {
    expect(niveisComSkuPai(["1", "3"], ["1", "2", "3"])).toEqual(["1", "3"]);
    const uma = niveisComSkuPai(["2"], ["1", "2", "3"]);
    expect(niveisComSkuPai(uma, ["1", "2", "3"])).toEqual(uma);
  });
});

describe("misturaResumoEServico", () => {
  it("true quando tem ao menos uma coluna-resumo e uma por-serviço", () => {
    expect(misturaResumoEServico(["nome", "servicos_total", "servico_nome"])).toBe(true);
    expect(misturaResumoEServico(["servico_status_geral", "servico_valor"])).toBe(true);
  });
  it("false quando só há uma das famílias", () => {
    expect(misturaResumoEServico(["servicos", "servicos_status"])).toBe(false);
    expect(misturaResumoEServico(["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"])).toBe(false);
  });
  it("false sem nenhuma coluna de serviço", () => {
    expect(misturaResumoEServico(["nome", "ref_sku"])).toBe(false);
    expect(misturaResumoEServico([])).toBe(false);
  });
  it("as duas famílias são disjuntas (9 chaves distintas)", () => {
    expect(new Set([...CHAVES_SERVICO, ...CHAVES_SERVICO_RESUMO]).size).toBe(9);
  });
});
