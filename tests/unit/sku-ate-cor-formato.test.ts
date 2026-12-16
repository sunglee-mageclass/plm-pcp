// Integração pai por cor (T1) — o lado TS do anti-drift do "SKU do PAI": `formatoAteCor` (o formato do SKU sem a parte `tamanho`) e `resolverSku`
// com ele. O SQL (`public._sku_config_sem_tamanho`) roda os MESMOS casos em tests/integration/sku-sem-tamanho-antidrift.test.ts.
// Aqui o TS JÁ obedece a regra (é o espelho do Exportar nível "Até cor"): o teste só fixa o que o SQL novo tem de bater.
import { describe, expect, it } from "vitest";
import { formatoAteCor } from "../../src/lib/import/fotos-cor/catalogo";
import { normalizarSkuConfig, resolverSku } from "../../src/lib/sku-montar";
import { CASOS_SKU_PAI, CASOS_SKU_SEM_TAMANHO } from "../fixtures/sku-ate-cor-casos";

const cfgTs = (raw: unknown) => {
  const n = normalizarSkuConfig(raw);
  if (!n.ok || n.valor === null) throw new Error(`cfg da fixture fora do formato canônico do TS: ${JSON.stringify(raw)}`);
  return n.valor;
};

describe("formatoAteCor — o formato do SKU sem a parte tamanho (espelho do Exportar nível 2)", () => {
  it.each(CASOS_SKU_SEM_TAMANHO.filter((c) => !c.soSql))("$nome", (c) => {
    // `esperado` CRU (Ruling A3): as chaves de separador do tamanho ficam inertes, como no SQL; a `cfg` da fixture já é canônica
    expect(formatoAteCor(cfgTs(c.cfg))).toEqual(c.esperado);
  });

  it("toda cfg da fixture que o TS roda é canônica (o normalizador não muda nada): a comparação é entre o MESMO objeto", () => {
    for (const c of CASOS_SKU_SEM_TAMANHO.filter((x) => !x.soSql)) {
      expect(cfgTs(c.cfg)).toEqual(c.cfg);
    }
  });
});

describe("SKU do pai = resolverSku com o formato sem tamanho (tamanhoKey vazio)", () => {
  it.each(CASOS_SKU_PAI.filter((c) => !c.soSql))("$nome", (c) => {
    const r = resolverSku({
      cfg: formatoAteCor(cfgTs(c.cfg)),
      ref: c.ref,
      cor: c.cor,
      apelido: c.apelido,
      tamanhoKey: "",
      tipo: c.tipo,
      tamanhosSku: null,
    });
    expect(r.sku).toBe(c.esperadoSku);
  });
});
