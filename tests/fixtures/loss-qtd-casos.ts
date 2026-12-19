// Casos COMPARTILHADOS do anti-drift da QUANTIDADE COM PERDA de aviamento e insumo (Explosão e fichas impressas; desenho
// docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md §3):
//   tests/unit/loss-qtd.test.ts              → `qtdComLoss`, `fatorPorPar`, `lossInicial` (TS, src/lib/loss-qtd.ts)
//   tests/integration/loss-geral.test.ts     → `public._plan_tecido_metros_variante(consumo, loss, pecas, 1)` (SQL) contra os MESMOS casos
// A conta é UMA só, a do tecido: consumo × peças × (1 + perda/100), SEM arredondar (a tela formata como sempre; só a semente gravada,
// quando existir, arredonda a 4 casas). Perda vazia (null) vale 0. `esperado` é o valor EXATO (1e-9 nos dois lados).
// Mudou a regra? Mude TS, SQL e AQUI.

export type CasoQtd = {
  nome: string;
  /** consumo por peça (un/pç). */
  consumo: number;
  /** peças (a grade inteira ou só as do tamanho vinculado). */
  pecas: number;
  /** perda (%) do BOM; `null` = vazio = 0. */
  loss: number | null;
  /** consumo × peças × (1 + loss/100). */
  esperado: number;
};

export const CASOS_QTD: CasoQtd[] = [
  { nome: "loss 0 (1,58 × 104 = 164,32)", consumo: 1.58, pecas: 104, loss: 0, esperado: 164.32 },
  // BTCC0541 (cópia, Ave Rara): ELÁSTICO 2CM — a "Qtd necessária" passa de 164,32 para 172,536 (a tela mostra 172,54)
  { nome: "loss 5 (BTCC0541: 1,58 × 104 × 1,05)", consumo: 1.58, pecas: 104, loss: 5, esperado: 172.536 },
  { nome: "loss 5, consumo fracionado (0,44 × 104 × 1,05)", consumo: 0.44, pecas: 104, loss: 5, esperado: 48.048 },
  { nome: "loss 65 (1 × 10 × 1,65)", consumo: 1, pecas: 10, loss: 65, esperado: 16.5 },
  { nome: "loss 100 (dobra: 2 × 3 × 2)", consumo: 2, pecas: 3, loss: 100, esperado: 12 },
  { nome: "consumo 0 → 0", consumo: 0, pecas: 104, loss: 5, esperado: 0 },
  { nome: "peças 0 → 0", consumo: 1.58, pecas: 0, loss: 5, esperado: 0 },
  { nome: "loss null = 0 (1,58 × 104)", consumo: 1.58, pecas: 104, loss: null, esperado: 164.32 },
];

export type CasoPar = {
  nome: string;
  /** Linhas do BOM do MESMO par (item + cor/variante): consumo e perda de cada uma. */
  linhas: { consumo: number; loss: number | null }[];
  /** fator do par = Σ(consumo × (1 + loss/100)) ÷ Σ consumo; Σ consumo = 0 → 1 + maior perda/100; sem linha → 1. */
  fator: number;
};

export const CASOS_PAR: CasoPar[] = [
  { nome: "1 linha @5 → 1,05", linhas: [{ consumo: 1, loss: 5 }], fator: 1.05 },
  { nome: "{1 @5, 1 @0} → 1,025", linhas: [{ consumo: 1, loss: 5 }, { consumo: 1, loss: 0 }], fator: 1.025 },
  // o par repetido da cópia (1 grupo de aviamento): 2,5 @5 + 0,98 @0 → (2,625 + 0,98) / 3,48
  { nome: "{2,5 @5, 0,98 @0} → (2,625 + 0,98) / 3,48", linhas: [{ consumo: 2.5, loss: 5 }, { consumo: 0.98, loss: 0 }], fator: 1.035919540229885 },
  { nome: "{0 @0, 1 @5} → 1,05", linhas: [{ consumo: 0, loss: 0 }, { consumo: 1, loss: 5 }], fator: 1.05 },
  { nome: "Σ consumo 0 com perdas {0, 5} → 1,05 (a maior)", linhas: [{ consumo: 0, loss: 0 }, { consumo: 0, loss: 5 }], fator: 1.05 },
  { nome: "perda vazia (null) vale 0 → 1", linhas: [{ consumo: 2, loss: null }], fator: 1 },
  { nome: "lista vazia → 1", linhas: [], fator: 1 },
];

export type CasoLossInicial = {
  nome: string;
  /** o que a Config da Loja devolve (`tenant_config.loss_padrao`, numeric nulo, ou texto vindo da API). */
  entrada: unknown;
  /** o loss com que a linha NOVA nasce: 0..100 (2 casas) ou 0. */
  esperado: number;
};

export const CASOS_LOSS_INICIAL: CasoLossInicial[] = [
  { nome: "null (loja sem padrão) → 0", entrada: null, esperado: 0 },
  { nome: "undefined (ainda não carregou) → 0", entrada: undefined, esperado: 0 },
  { nome: "5 → 5", entrada: 5, esperado: 5 },
  { nome: "0 → 0", entrada: 0, esperado: 0 },
  { nome: "150 (UPDATE cru) → 100", entrada: 150, esperado: 100 },
  { nome: "−1 (UPDATE cru) → 0", entrada: -1, esperado: 0 },
  { nome: "NaN → 0", entrada: Number.NaN, esperado: 0 },
  { nome: "\"5\" (texto) → 5", entrada: "5", esperado: 5 },
];
