// Ficha Técnica / Ficha de Corte do produto COMPRADO (revenda/importado) — regras puras de `src/lib/ficha-comprado.ts`:
// (1) rótulo da variante igual ao de CQ/Direcionamento ("1 - COR - APELIDO") quando o CAD não traz o Tecido 1;
// (2) insumos/aviamentos do BOM só quando a lista do CAD vem vazia (NUNCA somados) e só p/ comprado;
// (3) quantidades do fallback (insumo = round(consumo × peças, 2) com o vínculo de tamanho; aviamento = round(consumo × total, 4)) — a PLANEJADA;
//     "Qtd a Enviar" é decisão da Explosão: linha que vem do BOM sai com ela em 0 (decisão do dono 11/12), a do CAD segue o valor gravado;
// (4) prontidão/erro das leituras (P-57: "vazio" nunca é decidido a partir de query que falhou).
import { describe, it, expect } from "vitest";
import {
  labelsVariantesCompradas,
  labelsDaFicha,
  listaDaFicha,
  linhasEtiquetaDoBom,
  linhasAviamentoDoBom,
  tamanhosComPecas,
  zerosPorTamanho,
  estadoLeituras,
  VARIANTES_COMPRADO_POR_ORIGEM,
} from "@/lib/ficha-comprado";
import { linhaInsumoExplosao } from "@/lib/insumo-tamanho";

// 40|M = 16 + 8 = 24; total geral 96 (60 + 36) — a mesma grade de explosao-insumo-tamanho.test.ts.
const grades = [
  { grades: { "40|M": 16, "38|P": 20, "36|PP": 24 }, grade_total: 60 },
  { grades: { "40|M": 8, "38|P": 12, "36|PP": 16 }, grade_total: 36 },
];

describe("labelsVariantesCompradas (rótulo igual ao de CQ/Direcionamento)", () => {
  it("'ordem - cor - apelido' (sem deduplicar: OFF WHITE - OFF WHITE)", () => {
    const m = labelsVariantesCompradas([
      { ordem: 1, cor: { nome: "OFF WHITE" }, apelido: { nome: "OFF WHITE" } },
      { ordem: 2, cor: { nome: "PRETO" }, apelido: { nome: "NOIR" } },
    ]);
    expect(m).toEqual({ 1: "1 - OFF WHITE - OFF WHITE", 2: "2 - PRETO - NOIR" });
  });

  it("sem apelido: 'ordem - cor'; sem cor e sem apelido: só a ordem (como varLabel da ficha)", () => {
    const m = labelsVariantesCompradas([
      { ordem: 1, cor: { nome: "AZUL" }, apelido: null },
      { ordem: 2, cor: null, apelido: { nome: "SÓ APELIDO" } },
      { ordem: 3, cor: null, apelido: null },
      { ordem: 4, cor: { nome: " " }, apelido: { nome: "" } },
    ]);
    expect(m).toEqual({ 1: "1 - AZUL", 2: "2 - SÓ APELIDO", 3: "3", 4: "4" });
  });

  it("ordem nula é ignorada; ordem como texto vira número; vazio/indefinido = {}", () => {
    expect(labelsVariantesCompradas([{ ordem: null, cor: { nome: "X" } }])).toEqual({});
    expect(labelsVariantesCompradas([{ ordem: "3" as unknown as number, cor: { nome: "X" } }])).toEqual({ 3: "3 - X" });
    expect(labelsVariantesCompradas([])).toEqual({});
    expect(labelsVariantesCompradas(undefined)).toEqual({});
    expect(labelsVariantesCompradas(null)).toEqual({});
  });
});

describe("labelsDaFicha (Tecido 1 do CAD primeiro; comprado cai no produto; interno INALTERADO)", () => {
  const t1 = { 1: "1 - COR DO TECIDO" };
  const prod = { 1: "1 - OFF WHITE - OFF WHITE" };

  it("com rótulos do Tecido 1: sempre eles (comprado ou não)", () => {
    expect(labelsDaFicha(t1, prod, true)).toBe(t1);
    expect(labelsDaFicha(t1, prod, false)).toBe(t1);
  });
  it("sem Tecido 1 + comprado: os do produto", () => {
    expect(labelsDaFicha({}, prod, true)).toBe(prod);
  });
  it("sem Tecido 1 + interno: continua vazio (a ficha cai em 'Variante N', como hoje)", () => {
    expect(labelsDaFicha({}, prod, false)).toEqual({});
  });
});

describe("listaDaFicha (CAD ganha; BOM só se a lista do CAD é vazia e a origem é comprada; nunca soma)", () => {
  const cad = [{ id: "cad1" }];
  const bom = [{ id: "bom1" }, { id: "bom2" }];

  it("CAD não vazio => só o CAD, comprado ou não (BOM ignorado)", () => {
    expect(listaDaFicha(cad, bom, true)).toEqual(cad);
    expect(listaDaFicha(cad, bom, false)).toEqual(cad);
  });
  it("CAD vazio + comprado => BOM", () => {
    expect(listaDaFicha([], bom, true)).toEqual(bom);
  });
  it("CAD vazio + interno => vazio (o fallback é SÓ p/ comprado)", () => {
    expect(listaDaFicha([], bom, false)).toEqual([]);
  });
  it("CAD vazio + comprado + BOM vazio => vazio", () => {
    expect(listaDaFicha([], [], true)).toEqual([]);
  });
});

describe("linhasEtiquetaDoBom (insumo: planejada = round(consumo × peças do insumo, 2); Qtd a Enviar = 0, é decisão da Explosão)", () => {
  const bom = (over: Record<string, unknown> = {}) => ({ id: "me1", etiqueta_id: "e1", cor_id: null, consumo: 2, ...over });

  it("sem vínculo: consumo × grade total", () => {
    const [l] = linhasEtiquetaDoBom([bom()], grades, { e1: null });
    expect(l.quantidade_planejada).toBe(192);
    expect(l.quantidade_enviar).toBe(0);
  });

  it("vinculado a 1 tamanho presente na grade: consumo × peças DAQUELE tamanho", () => {
    const [l] = linhasEtiquetaDoBom([bom()], grades, { e1: "40|M" });
    expect(l.quantidade_planejada).toBe(48);
    expect(l.quantidade_enviar).toBe(0);
  });

  it("vinculado a tamanho fora da grade: 0 (como o helper existente)", () => {
    const [l] = linhasEtiquetaDoBom([bom()], grades, { e1: "46|XG" });
    expect(l.quantidade_planejada).toBe(0);
    expect(l.quantidade_enviar).toBe(0);
  });

  it("grade vazia: 0 com ou sem vínculo", () => {
    expect(linhasEtiquetaDoBom([bom()], [], { e1: null })[0].quantidade_planejada).toBe(0);
    expect(linhasEtiquetaDoBom([bom()], [], { e1: "40|M" })[0].quantidade_planejada).toBe(0);
  });

  it("mesma conta do helper da Explosão (linhaInsumoExplosao) em todos os casos acima", () => {
    for (const mapa of [{ e1: null }, { e1: "40|M" }, { e1: "46|XG" }, {}]) {
      for (const g of [grades, []]) {
        const via = linhasEtiquetaDoBom([bom()], g, mapa)[0].quantidade_planejada;
        const ref = linhaInsumoExplosao({ etiqueta_id: "e1", consumo: 2 }, mapa, g, 1).quantidade; // fator 1 = a base sem perda (a ficha do BOM guarda a base)
        expect(via).toBe(ref);
      }
    }
  });

  it("arredonda a 2 casas (sem perda/loss_percent: invariante 15, como _receber_item_oc_p_acabado_core)", () => {
    const [l] = linhasEtiquetaDoBom([bom({ consumo: 0.3333, loss_percent: 50 })], [{ grades: { "40|M": 10 }, grade_total: 100 }], { e1: null });
    expect(l.quantidade_planejada).toBe(33.33); // 0,3333 × 100 = 33,33 (loss_percent NÃO entra)
    const [m] = linhasEtiquetaDoBom([bom({ consumo: 0.125 })], [{ grades: {}, grade_total: 1 }], { e1: null });
    expect(m.quantidade_planejada).toBe(0.13); // 0,125 -> 2 casas
  });

  // Parte 2 — INTERNO antes da Explosão: a regra que o servidor grava é a do `montarCadPayload` (ficha-cad.ts, `salvar_cad_completo`):
  // `round4(consumo × pecasDoInsumo(tamanhoEfetivo))` — 4 casas (o comprado, do `_receber_item_oc_p_acabado_core`, é 2).
  it("casas=4 (interno, como o montarCadPayload): 0,0149 × 70 = 1,043 (com 2 casas viraria 1,04)", () => {
    const g = [{ grades: { "40|M": 30 }, grade_total: 70 }];
    const [d2] = linhasEtiquetaDoBom([bom({ consumo: 0.0149 })], g, { e1: null });
    const [d4] = linhasEtiquetaDoBom([bom({ consumo: 0.0149 })], g, { e1: null }, 4);
    expect(d2.quantidade_planejada).toBe(1.04);
    expect(d4.quantidade_planejada).toBe(1.043);
    expect(d4.quantidade_enviar).toBe(0);
  });

  it("casas=4 com vínculo de tamanho: consumo × peças do tamanho, 4 casas (mesma conta de pecasDoInsumo)", () => {
    const [l] = linhasEtiquetaDoBom([bom({ consumo: 0.0149 })], grades, { e1: "40|M" }, 4);
    expect(l.quantidade_planejada).toBe(0.3576); // 0,0149 × 24
  });

  it("casas omitido = 2 (o comprado continua como antes)", () => {
    const g = [{ grades: {}, grade_total: 70 }];
    expect(linhasEtiquetaDoBom([bom({ consumo: 0.0149 })], g, { e1: null })[0].quantidade_planejada).toBe(1.04);
  });

  it("mapa de vínculos ainda não carregado (undefined): conta como sem vínculo (a ficha só imprime com o mapa pronto)", () => {
    expect(linhasEtiquetaDoBom([bom()], grades, undefined)[0].quantidade_planejada).toBe(192);
  });

  it("chave que só existe no protótipo não vira vínculo", () => {
    expect(linhasEtiquetaDoBom([bom({ etiqueta_id: "constructor" })], grades, {})[0].quantidade_planejada).toBe(192);
  });

  it("devolve a linha no MESMO formato de cad_etiquetas (preserva embeds/ids)", () => {
    const linha = bom({ etiquetas: { nome: "KIT", tamanho: null }, cor: { nome: "BRANCO" } });
    const [l] = linhasEtiquetaDoBom([linha], grades, { e1: null });
    expect(l).toMatchObject({ id: "me1", etiqueta_id: "e1", consumo: 2, etiquetas: { nome: "KIT" }, cor: { nome: "BRANCO" } });
  });

  // Decisão do dono (11/12): "se não foi enviado à Explosão, como que a qtd a enviar fica no mesmo número do planejado? deveria vir como 0".
  it("Qtd a Enviar = 0 SEMPRE (com ou sem vínculo, qualquer casas): quem decide o que sai é a Explosão", () => {
    for (const mapa of [{ e1: null }, { e1: "40|M" }, { e1: "46|XG" }, undefined]) {
      for (const casas of [2, 4] as const) {
        const [l] = linhasEtiquetaDoBom([bom()], grades, mapa, casas);
        expect(l.quantidade_enviar, `${JSON.stringify(mapa)}/${casas}`).toBe(0);
      }
    }
  });

  it("enviar_por_tamanho = 0 em CADA tamanho da grade: a explosão por tamanho da ficha NÃO cai de volta na planejada ('?? planej')", () => {
    const [l] = linhasEtiquetaDoBom([bom()], grades, { e1: null });
    expect(l.enviar_por_tamanho).toEqual({ "40|M": 0, "38|P": 0, "36|PP": 0 });
    expect(Object.values(l.enviar_por_tamanho).every((v) => v === 0)).toBe(true);
    // sem grade: nada a explodir
    expect(linhasEtiquetaDoBom([bom()], [], { e1: null })[0].enviar_por_tamanho).toEqual({});
    // um objeto por linha (não compartilhado)
    const dois = linhasEtiquetaDoBom([bom(), bom({ id: "me2" })], grades, { e1: null });
    expect(dois[0].enviar_por_tamanho).not.toBe(dois[1].enviar_por_tamanho);
  });

  // Revisão da Parte 2, achado D: a ficha explode o insumo pelos tamanhos de `gradeTams` (célula com `Number(v) > 0`) e lê `enviarPorTamanho[t] ?? planej`.
  // Um tamanho que `gradeMapa` (regex de número canônico) descarta mas `gradeTams` aceita ("1e1", " 7 ") ficava SEM o zero e voltava à planejada.
  describe("zerosPorTamanho usa o MESMO critério de tamanhos da explosão da ficha (gradeTams)", () => {
    const esquisita = [
      { grades: { M: "1e1", G: " 7 ", P: 0, PP: "abc", GG: null, XG: 3 } as Record<string, unknown>, grade_total: 20 },
      { grades: { M: 5, EXG: "0" } as Record<string, unknown>, grade_total: 5 },
    ];

    it("tamanhosComPecas = chaves com Number(célula) > 0 em ALGUMA variante, sem repetir, em ordem — a conta do gradeTams de antes", () => {
      const gradeTamsDeAntes = Array.from(new Set(esquisita.flatMap((g) => Object.keys(g.grades ?? {}).filter((t) => (Number((g.grades as any)[t]) || 0) > 0)))).sort();
      expect(tamanhosComPecas(esquisita)).toEqual(gradeTamsDeAntes);
      expect(tamanhosComPecas(esquisita)).toEqual(["G", "M", "XG"]);
      expect(tamanhosComPecas([])).toEqual([]);
      expect(tamanhosComPecas([{ grades: null }, { grades: {} }])).toEqual([]);
    });

    it("zerosPorTamanho tem EXATAMENTE as chaves de tamanhosComPecas (célula não canônica ganha o zero; célula 0/texto/null não vira chave)", () => {
      expect(zerosPorTamanho(esquisita)).toEqual({ G: 0, M: 0, XG: 0 });
      expect(Object.keys(zerosPorTamanho(esquisita))).toEqual(tamanhosComPecas(esquisita));
      expect(zerosPorTamanho([])).toEqual({});
    });

    it("grade canônica: o resultado de antes (todo tamanho com peça)", () => {
      expect(zerosPorTamanho(grades)).toEqual({ "36|PP": 0, "38|P": 0, "40|M": 0 });
    });

    it("a linha do BOM leva esses zeros no enviar_por_tamanho (a explosão por tamanho da ficha não cai na planejada)", () => {
      const [l] = linhasEtiquetaDoBom([bom()], esquisita, { e1: null });
      expect(l.enviar_por_tamanho).toEqual({ G: 0, M: 0, XG: 0 });
    });
  });

  it("não muta a linha de entrada", () => {
    const linha = bom();
    linhasEtiquetaDoBom([linha], grades, { e1: null });
    expect(linha).toEqual({ id: "me1", etiqueta_id: "e1", cor_id: null, consumo: 2 });
  });
});

describe("linhasAviamentoDoBom (aviamento: planejada = round(consumo × grade total geral, 4); a enviar/separar = 0, é decisão da Explosão)", () => {
  const bom = (over: Record<string, unknown> = {}) => ({ id: "ma1", numero: 1, aviamento_id: "av1", consumo: 0.1, ...over });

  it("consumo × total geral na coluna 'Quantidade Planejada' (quantidade_enviar); 'Quantidade a Enviar' (quantidade_separar) = 0", () => {
    const [l] = linhasAviamentoDoBom([bom()], 102);
    expect(l.quantidade_enviar).toBe(10.2);
    expect(l.quantidade_separar).toBe(0);
  });

  it("4 casas (não 2): 0,0123 × 10 = 0,123", () => {
    expect(linhasAviamentoDoBom([bom({ consumo: 0.0123 })], 10)[0].quantidade_enviar).toBe(0.123);
    expect(linhasAviamentoDoBom([bom({ consumo: 0.33333 })], 3)[0].quantidade_enviar).toBe(1);
    expect(linhasAviamentoDoBom([bom({ consumo: 0.12345 })], 2)[0].quantidade_enviar).toBe(0.2469);
  });

  it("grade vazia (total 0) = 0; consumo nulo/textual vira número", () => {
    expect(linhasAviamentoDoBom([bom()], 0)[0].quantidade_enviar).toBe(0);
    expect(linhasAviamentoDoBom([bom({ consumo: null })], 50)[0].quantidade_enviar).toBe(0);
    expect(linhasAviamentoDoBom([bom({ consumo: "0.5" })], 50)[0].quantidade_enviar).toBe(25);
  });

  it("preserva id/numero/embeds da linha do BOM; não muta a entrada", () => {
    const linha = bom({ aviamentos: { codigo_nome: "LASTEX", preco: 2 }, variante: { cor: { nome: "BRANCO" }, apelido: { nome: "NEVE" } } });
    const antes = JSON.stringify(linha);
    const [l] = linhasAviamentoDoBom([linha], 100);
    expect(l).toMatchObject({ id: "ma1", numero: 1, aviamento_id: "av1", aviamentos: { codigo_nome: "LASTEX" }, variante: { cor: { nome: "BRANCO" } } });
    expect(JSON.stringify(linha)).toBe(antes);
  });
});

describe("estadoLeituras (P-57: pronto só com DADO; erro só na 1ª carga sem dado)", () => {
  const q = (over: Partial<{ data: unknown; isError: boolean }> = {}) => ({ data: undefined as unknown, isError: false, refetch: () => {}, ...over });

  it("todas com dado => pronto, sem erro", () => {
    expect(estadoLeituras([{ q: q({ data: [] }), ativa: true }, { q: q({ data: null }), ativa: true }])).toEqual({ pronto: true, erro: false });
  });
  it("uma ainda carregando => não pronto, sem erro", () => {
    expect(estadoLeituras([{ q: q({ data: [] }), ativa: true }, { q: q(), ativa: true }])).toEqual({ pronto: false, erro: false });
  });
  it("falhou na 1ª carga (isError e sem dado) => não pronto + erro (NUNCA 'vazio')", () => {
    expect(estadoLeituras([{ q: q({ isError: true }), ativa: true }])).toEqual({ pronto: false, erro: true });
  });
  it("uma falhou e outra ainda carrega/tenta de novo => ainda SEM erro (o aviso só sai quando todas terminaram; assim o 'tentar de novo' refaz todas)", () => {
    expect(estadoLeituras([{ q: q({ isError: true }), ativa: true }, { q: q(), ativa: true }])).toEqual({ pronto: false, erro: false });
    expect(estadoLeituras([{ q: q({ isError: true }), ativa: true }, { q: q({ data: [] }), ativa: true }, { q: q({ isError: true }), ativa: true }])).toEqual({ pronto: false, erro: true });
  });
  it("refetch que falha mantendo o último dado => pronto, sem erro", () => {
    expect(estadoLeituras([{ q: q({ isError: true, data: [1] }), ativa: true }])).toEqual({ pronto: true, erro: false });
  });
  it("query inativa (enabled=false) não conta, nem como pendente nem como erro", () => {
    expect(estadoLeituras([{ q: q(), ativa: false }, { q: q({ isError: true }), ativa: false }])).toEqual({ pronto: true, erro: false });
  });
});

describe("tabela do produto espelho por origem (CQ/Direcionamento)", () => {
  it("revenda -> produtos_acabados/produto_acabado_variantes; importado -> produtos_importados/produto_importado_variantes", () => {
    expect(VARIANTES_COMPRADO_POR_ORIGEM.revenda.tabela).toBe("produtos_acabados");
    expect(VARIANTES_COMPRADO_POR_ORIGEM.revenda.select).toContain("produto_acabado_variantes(ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome))");
    expect(VARIANTES_COMPRADO_POR_ORIGEM.importado.tabela).toBe("produtos_importados");
    expect(VARIANTES_COMPRADO_POR_ORIGEM.importado.select).toContain("produto_importado_variantes(ordem, cor:cor_id(nome), apelido:cor_apelido_id(nome))");
  });
});
