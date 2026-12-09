import { describe, it, expect } from "vitest";
import { CHAVES_SERVICO, CHAVES_SERVICO_RESUMO, misturaResumoEServico } from "@/components/exportar/servico-nivel";
import { CAMPO_EXPORT_BY_KEY } from "@/lib/integracao/campos-export";

// O aviso "serviço sem o nível SKU" (`servicoPrecisaNivel1`) e o atalho `niveisComSkuPai` saíram com o Configurar guiado: a coluna de serviço por linha
// fica OCULTA fora do nível SKU (catálogo `niveis: ["1"]`) e nem chega à RPC. Fica o que ainda vale: as 4 chaves e o aviso de mistura.
describe("CHAVES_SERVICO", () => {
  it("são as 4 colunas de serviço por linha, todas só do nível 1 (SKU) no catálogo", () => {
    expect(CHAVES_SERVICO).toHaveLength(4);
    for (const k of CHAVES_SERVICO) expect(CAMPO_EXPORT_BY_KEY.get(k)?.niveis, k).toEqual(["1"]);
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
