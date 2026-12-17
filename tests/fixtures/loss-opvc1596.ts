// Fixture do OPVC1596 (VESTIDO ANGEL, cópia Ave Rara) para os testes de TELA do LOSS do tecido (T5): uma linha de `modelos` COMO O SELECT DO SHEET a devolve (só o que `modelosReaisDe` lê).
// Card CORTADO (cad.enviado_corte) com 3 cores: 2,5 m/pç, perda 5%, grade 80/96/64 pç → o PLANO com perda daria 630 m; a Explosão ENVIOU 127,8 + 247 + 167 = 541,8 m (e as 3 baixas somam os
// mesmos 541,8). Sem a metragem enviada na tela, o Modo Plano mostraria 630 − 541,8 = 88,2 m "em aberto" fantasma (O1 da revisão da T4).
// Usado por: tests/unit/plan-tecido-engine.test.ts (cadeia pura) e tests/unit/plan-tecido-loss-render.test.ts (Modo Plano / MaterialBlock).

/** [variante_tecido_id, cor, pç da grade, metragem enviada à Explosão] */
export const OPVC1596_CORES = [["v1", "Azul", 80, 127.8], ["v2", "Verde", 96, 247], ["v3", "Preto", 64, 167]] as const;
export const OPVC1596_ENVIADA_TOTAL = 541.8;
export const OPVC1596_PLANO_COM_PERDA_TOTAL = 630; // 2,5 × 1,05 × (80 + 96 + 64)

const linhaBom = (id: string, cor: string, ordem: number) => ({
  variante_tecido_id: id, ordem, multiplicador: 1, complementa_variante_ids: null,
  variante: { artigo_id: "art1", cor_id: `c-${id}`, cor_apelido_id: null, artigo: { nome: "CREPE", unidade_medida: "m", rendimento: null, preco_por_metro: 20 }, nome_variante: null, cor: { nome: cor }, apelido: null },
});

/** O `cad` de um card com a Explosão dada (um bloco `tecido 1`). */
export const cadOpvc = (enviado_corte: boolean, vars: { variante_tecido_id: string | null; metragem_enviada: number | null }[]) =>
  [{ enviado_corte, cad_tecidos: [{ tipo: "tecido", numero: 1, consumo_cad: 0, cad_tecido_variantes: vars }] }];

/** A linha do OPVC1596; `over` troca qualquer coluna (ex.: `cad`). */
export const linhaModeloOpvc1596 = (over: Record<string, unknown> = {}): any => ({
  id: "m-opvc", created_at: "2026-01-01T00:00:00Z", ref: "OPVC1596", nome: "VESTIDO ANGEL", subcolecao: null, linha_id: null, categoria_principal_id: null, proporcoes: null, tamanho_tipo: "letra",
  fotos_modelo: [], fotos_referencia: [],
  modelo_tecidos: [{
    id: "b1", tipo: "tecido", numero: 1, artigo_id: "art1", consumo: 2.5, loss_percent: 5,
    artigo: { nome: "CREPE", unidade_medida: "m", rendimento: null, preco_por_metro: 20, categoria_tecido_id: null },
    modelo_tecido_variantes: OPVC1596_CORES.map(([id, cor], i) => linhaBom(id, cor, i + 1)),
  }],
  modelo_aviamentos: [],
  modelo_grades: OPVC1596_CORES.map(([, , pc], i) => ({ variante_numero: i + 1, grades: {}, grade_total: pc })),
  cad: cadOpvc(true, OPVC1596_CORES.map(([id, , , env]) => ({ variante_tecido_id: id, metragem_enviada: env }))),
  ...over,
});
