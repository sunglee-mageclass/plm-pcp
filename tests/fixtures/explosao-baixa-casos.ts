// Casos COMPARTILHADOS de "salvar a Explosão de um produto JÁ ENVIADO muda a baixa de estoque?" (Deploy B, frente "salvar a Explosão enviada refaz a baixa";
// plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md, D1–D5; desenho .../specs/2026-12-18-baixa-salvar-explosao-enviada-design.md §4.1 e §4.4).
//   tests/unit/explosao-baixa.test.ts             → `mudancaDeEstoque` (TS, src/lib/explosao-baixa.ts)
//   tests/integration/bxe-*.test.ts (Task 1)       → `salvar_explosao` (SQL, migration 700000) contra os MESMOS casos
// Mudou a regra? Mude TS, SQL e AQUI. DADOS PUROS: só números, null e chaves de texto; sem import, sem tipo de React.
//
// ── Forma de cada caso ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
//   antes      = o que está GRAVADO no CAD do produto enviado, por bloco. As chaves ("v1", "a1", "e1") são símbolos: o teste de banco troca cada uma pelo id real
//                (v = cad_tecido_variantes.id; a = o PAR aviamento × variante do CAD; e = cad_etiquetas.id). Chave única só dentro do bloco.
//     tecido      { chave, metragem, folhas }  metragem = cad_tecido_variantes.metragem_enviada (NULL possível na coluna); folhas = quantidade_folhas
//     aviamentos  { chave, linhas }            linhas = `quantidade_separar` de CADA linha do CAD do par (molde de explosao-conferencia-casos.ts); null = vazio
//     insumos     { chave, enviar, porTamanho } enviar = cad_etiquetas.quantidade_enviar (null = vazio); porTamanho = cad_etiquetas.enviar_por_tamanho {tamanho: qtd}
//                                              (a coluna é jsonb NOT NULL DEFAULT '{}': aqui `null` e `{}` são a MESMA coisa = sem mapa)
//   rascunho   = o PAYLOAD que a tela manda no Salvar (`_variantes`, `_aviamentos`, `_etiquetas`), chave → valor. Chave AUSENTE = a linha nem vai no payload.
//     tecido      chave → { metragem, folhas }   `metragem: null` = a tela não informou → o banco CONSERVA o gravado (COALESCE do `_salvar_explosao_metragem_core`)
//     aviamentos  chave → número | null          `null` = VAZIO (a linha fica vazia: `fmt: 2`); o valor vai inteiro para a 1ª linha do par e as outras viram 0
//     insumos     chave → número | null          idem
//     insumosPorTamanho  (opcional) chave do insumo → { tamanho: número } | null     o `enviar_por_tamanho` que o Salvar mandaria no item de `_etiquetas`. Chave AUSENTE (ou a
//                  propriedade nem existe) = o mapa nem vai → o banco CONSERVA o gravado. `null` ou `{}` = LIMPA o mapa. Com mapa, ele vira o novo mapa INTEIRO (não é remendo).
//                  O item de insumo da tela leva SEMPRE o total (`{id, quantidade_enviar, fmt: 2}`; `null` = vazio): o mapa de uma linha do CAD nunca vai sem a chave em `insumos`
//                  (o gravador pula o item sem `quantidade_enviar`, e o teste do unit confere isso). Só a linha que nem existe no CAD pode ir sem o total (é ignorada).
//   muda       = o veredito: o Salvar muda a baixa de estoque? (o banco decide; a tela só antecipa a pergunta)
//   mudam      = QUAIS chaves mudam, por bloco, na ordem do `antes`
//   tamanhos   = (opcional) por insumo, QUAIS tamanhos do mapa mudam (tamanho a mais, a menos ou com outro valor). Só aparece nos casos em que o mapa muda.
//   esvazia    = chaves (aviamentos e insumos) que passam de número (inclusive 0) para VAZIO; é "muda" e o banco RECUSA (ver abaixo)
//   confirmaPassa = com `_enviar = true` o banco aceita? (D5: `_explosao_exige_conferencia` — nenhuma linha de aviamento/insumo pode ficar vazia DEPOIS do Salvar; insumo com
//                   `porTamanho` preenchido (no gravado ou no payload) não conta como vazio; grupo de aviamento é vazio só se TODAS as linhas são null).
//                   Vale para QUALQUER Salvar com `_enviar = true`, mude estoque ou não, e também para a linha que JÁ estava vazia e que ninguém tocou (ver os 2 últimos casos): então
//                   `confirmaPassa: false` com `esvazia: []` é possível. A tela usa `semConferenciaDepois` (src/lib/explosao-baixa.ts) para saber isso antes de pedir a confirmação.
//
// ── O que o banco deve fazer com cada caso, em produto JÁ enviado ─────────────────────────────────────────────────────────────────────────────────
//   muda = false  → `_enviar = false` aceita e grava, SEM refazer a baixa e SEM registro de baixa (RF-1).
//   muda = true   → `_enviar = false` é RECUSADO (P0001 `explosao_muda_baixa`; nos casos de `esvazia` o 64º diria `explosao_esvaziar_enviado` — qualquer um dos dois P0001 vale)
//                   e nada fica gravado (RF-2). `_enviar = true` refaz a baixa e registra (RF-7), se `confirmaPassa`; senão P0001 `explosao_sem_conferencia` e a txn volta.
//
// ── A regra (a mesma no TS e no SQL) ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
//   1. "Mudou" = GRAVADO antes × GRAVADO depois, no mesmo Salvar (D3). Folhas não contam.
//   2. VAZIO ≠ 0: a comparação é `IS DISTINCT FROM`, nunca COALESCE(…, 0). null → 0 muda; 0 → null muda (e é recusado); null → null não muda.
//   3. Precisão = a das colunas, numeric(10,2): o valor do payload é arredondado a 2 casas, meio para CIMA (como o ROUND/cast do Postgres), PELO TEXTO decimal. Diferença
//      menor que meio centavo (ou ponto flutuante: 0,1 + 0,2 × 0,3) NÃO é mudança; 1,005 vira 1,01.
//   4. Aviamento é do GRUPO (par aviamento × variante): compara a SOMA das linhas, não linha a linha (o par repetido [10, 0] e [5, 5] valem 10 nos dois; grupo todo null = vazio).
//   5. Linha gravada que não vai no payload, ou chave do payload sem linha gravada: não muda (os 3 cores só fazem UPDATE das linhas que casam).
//   6. Aviamento e insumo: número negativo vira 0 (GREATEST(x, 0)) antes de comparar. Metragem não é limitada.
//   7. Insumo com "por tamanho" (decisão do dono, D3 "a enviar por linha de insumo E por tamanho"): o estoque lê o MAPA, então muda se o total mudou OU o mapa mudou — tamanho a mais,
//      a menos ou com outro valor; mapa vazio ↔ preenchido. Os dois são comparados à parte (um não esconde o outro). Mapa: mesma precisão do total (centavos, meio para cima), tamanho
//      AUSENTE ≠ tamanho 0, e a ORDEM das chaves não importa. O mapa só vale se vier no payload (`insumosPorTamanho`); sem ele, conserva. Com o total mudando e o mapa preenchido, o
//      pedido de confirmação sai à toa quando só o total mexeu (conservador), mas nunca deixa o estoque mudar calado.
//   8. "Vazio" do insumo = total NULL E mapa vazio (a mesma regra do portão `_explosao_exige_conferencia`): total número → NULL com o mapa preenchido NÃO esvazia; mapa preenchido → vazio
//      com o total NULL esvazia. "Mapa vazio" = SEM NENHUMA chave (o portão compara com '{}'): `{"P": null}` já é conferência para o portão. Esta fixture NÃO tem mapa com valor nulo (o tipo é
//      Record<string, number>; nenhuma tela grava o mapa hoje); a Task 1 normaliza (tira o que não é número) ou recusa o item antes de comparar.

export type Valor = number | null;
export type TecidoGravado = { chave: string; metragem: Valor; folhas: Valor };
export type AviamentoGravado = { chave: string; linhas: Valor[] };
export type InsumoGravado = { chave: string; enviar: Valor; porTamanho: Record<string, number> | null };
export type Gravado = { tecido: TecidoGravado[]; aviamentos: AviamentoGravado[]; insumos: InsumoGravado[] };
export type Payload = {
  tecido: Record<string, { metragem: Valor; folhas: Valor }>;
  aviamentos: Record<string, Valor>;
  insumos: Record<string, Valor>;
  /** o `enviar_por_tamanho` de cada insumo, se o Salvar o manda (ver o topo) */
  insumosPorTamanho?: Record<string, Record<string, number> | null>;
};
export type CasoBaixa = {
  nome: string;
  antes: Gravado;
  rascunho: Payload;
  muda: boolean;
  mudam: { tecido: string[]; aviamentos: string[]; insumos: string[] };
  /** insumo → tamanhos do mapa que mudam (só quando o mapa muda) */
  tamanhos?: Record<string, string[]>;
  esvazia: string[];
  confirmaPassa: boolean;
  nota?: string;
};

/** O produto padrão (todas as linhas conferidas): 2 cores de tecido, 4 pares de aviamento (par repetido e linha 0 estrutural), 3 insumos (um com "por tamanho"). */
export const ANTES_PADRAO: Gravado = {
  tecido: [
    { chave: "v1", metragem: 100, folhas: 10 },
    { chave: "v2", metragem: 50, folhas: 5 },
  ],
  aviamentos: [
    { chave: "a1", linhas: [20] },
    { chave: "a2", linhas: [10, 0] },
    { chave: "a3", linhas: [0] },
    { chave: "a4", linhas: [5, 5] },
  ],
  insumos: [
    { chave: "e1", enviar: 300, porTamanho: null },
    { chave: "e2", enviar: 0, porTamanho: null },
    { chave: "e3", enviar: 200, porTamanho: { P: 50, M: 100, G: 50 } },
  ],
};

/** O payload de um Salvar que não muda nada em `ANTES_PADRAO` (a2 e a4 valem 10: a soma do par). */
export const IGUAL_AO_PADRAO: Payload = {
  tecido: { v1: { metragem: 100, folhas: 10 }, v2: { metragem: 50, folhas: 5 } },
  aviamentos: { a1: 20, a2: 10, a3: 0, a4: 10 },
  insumos: { e1: 300, e2: 0, e3: 200 },
};

const SEM_MUDANCA = { tecido: [], aviamentos: [], insumos: [] };
const VAZIO: Gravado = { tecido: [], aviamentos: [], insumos: [] };
const NADA: Payload = { tecido: {}, aviamentos: {}, insumos: {} };

/** `IGUAL_AO_PADRAO` com trocas por bloco (a troca de uma chave substitui só ela; `null` na troca de tecido NÃO apaga a chave — use `semChave`). */
function padrao(troca: { tecido?: Payload["tecido"]; aviamentos?: Payload["aviamentos"]; insumos?: Payload["insumos"]; insumosPorTamanho?: Payload["insumosPorTamanho"] }): Payload {
  return {
    tecido: { ...IGUAL_AO_PADRAO.tecido, ...(troca.tecido ?? {}) },
    aviamentos: { ...IGUAL_AO_PADRAO.aviamentos, ...(troca.aviamentos ?? {}) },
    insumos: { ...IGUAL_AO_PADRAO.insumos, ...(troca.insumos ?? {}) },
    ...(troca.insumosPorTamanho ? { insumosPorTamanho: troca.insumosPorTamanho } : {}),
  };
}

export const CASOS_BAIXA: CasoBaixa[] = [
  // ── nada ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  { nome: "nada muda: o payload repete o gravado", antes: ANTES_PADRAO, rascunho: IGUAL_AO_PADRAO, muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true },
  { nome: "payload sem nenhuma linha: conserva tudo", antes: ANTES_PADRAO, rascunho: NADA, muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true },

  // ── tecido: metragem enviada ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    nome: "tecido: a metragem de uma cor aumenta (100 → 120)",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 120, folhas: 10 } } }),
    muda: true, mudam: { tecido: ["v1"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: a metragem diminui (100 → 80)",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 80, folhas: 10 } } }),
    muda: true, mudam: { tecido: ["v1"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: a metragem vai a 0 (0 é valor válido)",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 0, folhas: 10 } } }),
    muda: true, mudam: { tecido: ["v1"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: duas cores mudam (a ordem é a do gravado)",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v2: { metragem: 40, folhas: 5 }, v1: { metragem: 120, folhas: 10 } } }),
    muda: true, mudam: { tecido: ["v1", "v2"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: só as folhas mudam (10 → 12): folhas não contam",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 100, folhas: 12 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: metragem e folhas mudam juntas",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 110, folhas: 11 } } }),
    muda: true, mudam: { tecido: ["v1"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: 100 → 100,004 arredonda a 100,00 (a coluna é numeric(10,2)): não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 100.004, folhas: 10 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: 100 → 100,005 arredonda a 100,01 (meio centavo sobe): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 100.005, folhas: 10 } } }),
    muda: true, mudam: { tecido: ["v1"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: 100 → 99,995 arredonda a 100,00: não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 99.995, folhas: 10 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: ponto flutuante (0,1 + 0,2 no payload × 0,3 gravado) não é mudança",
    antes: { ...VAZIO, tecido: [{ chave: "v1", metragem: 0.3, folhas: 1 }] },
    rascunho: { ...NADA, tecido: { v1: { metragem: 0.1 + 0.2, folhas: 1 } } },
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: metragem null no payload = a tela não informou → conserva o gravado",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: null, folhas: 10 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: gravado NULL e payload 0 → vazio ≠ 0, muda",
    antes: { ...VAZIO, tecido: [{ chave: "v3", metragem: null, folhas: 4 }] },
    rascunho: { ...NADA, tecido: { v3: { metragem: 0, folhas: 4 } } },
    muda: true, mudam: { tecido: ["v3"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: true,
    nota: "A tela coage NULL → 0 ao semear (`metragemBlobDeTecidos`): por isso a Task 3 compara com o gravado CRU, não com o blob. Raro: a cópia local tem 0 NULL em 113 variantes de produtos enviados.",
  },
  {
    nome: "tecido: gravado NULL e payload null → conserva, não muda",
    antes: { ...VAZIO, tecido: [{ chave: "v3", metragem: null, folhas: 4 }] },
    rascunho: { ...NADA, tecido: { v3: { metragem: null, folhas: 4 } } },
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "tecido: chave do payload sem linha gravada é ignorada",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v9: { metragem: 500, folhas: 1 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },

  // ── aviamento: "a separar" do par aviamento × variante ─────────────────────────────────────────────────────────────────────────────────────
  {
    nome: "aviamento: a separar aumenta (20 → 25)",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a1: 25 } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a1"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: a separar vai a 0 (20 → 0): 0 é conferido",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a1: 0 } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a1"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: número → VAZIO (20 → vazio): muda e o banco recusa",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a1: null } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a1"], insumos: [] }, esvazia: ["a1"], confirmaPassa: false,
  },
  {
    nome: "aviamento: 0 → VAZIO (o 0 conferido não volta a vazio): muda e o banco recusa",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a3: null } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a3"], insumos: [] }, esvazia: ["a3"], confirmaPassa: false,
    nota: "Decisão do plano (D5): número → vazio é mudança e é recusa do banco; vale também para o 0.",
  },
  {
    nome: "aviamento: VAZIO → 0 (alguém conferiu com 0): vazio ≠ 0, muda",
    antes: { ...VAZIO, aviamentos: [{ chave: "a5", linhas: [null] }] },
    rascunho: { ...NADA, aviamentos: { a5: 0 } },
    muda: true, mudam: { tecido: [], aviamentos: ["a5"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: VAZIO → 5: muda",
    antes: { ...VAZIO, aviamentos: [{ chave: "a5", linhas: [null] }] },
    rascunho: { ...NADA, aviamentos: { a5: 5 } },
    muda: true, mudam: { tecido: [], aviamentos: ["a5"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: VAZIO → vazio: não muda (mas o envio com _enviar = true seria recusado: ela continua sem conferir)",
    antes: { ...VAZIO, aviamentos: [{ chave: "a5", linhas: [null] }] },
    rascunho: { ...NADA, aviamentos: { a5: null } },
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: false,
  },
  {
    nome: "aviamento: linha vazia fora do payload continua vazia: não muda",
    antes: { ...VAZIO, aviamentos: [{ chave: "a5", linhas: [null] }] },
    rascunho: NADA,
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: false,
  },
  {
    nome: "aviamento: par repetido [10, 0] com payload 10: o grupo vale 10, não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a2: 10 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: par repetido [5, 5] com payload 10: o banco regrava [10, 0] mas o grupo vale 10, não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a4: 10 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
    nota: "A comparação do SQL é pela SOMA do grupo (como `_explosao_foto`), nunca linha a linha.",
  },
  {
    nome: "aviamento: par repetido [10, 0] → 12 muda",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a2: 12 } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a2"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: [vazia, 5] com payload 5: vazio dentro de grupo conferido conta 0, não muda",
    antes: { ...VAZIO, aviamentos: [{ chave: "a6", linhas: [null, 5] }] },
    rascunho: { ...NADA, aviamentos: { a6: 5 } },
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: 20 → 20,004 arredonda a 20,00: não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a1: 20.004 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: 20 → 20,005 arredonda a 20,01: muda",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a1: 20.005 } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a1"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: ponto flutuante (0,1 + 0,2 no payload × [0,1; 0,2] gravado = 0,30) não muda",
    antes: { ...VAZIO, aviamentos: [{ chave: "a7", linhas: [0.1, 0.2] }] },
    rascunho: { ...NADA, aviamentos: { a7: 0.1 + 0.2 } },
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: número negativo vira 0 (20 → -3 grava 0): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a1: -3 } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a1"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: número negativo sobre o 0 (0 → -3 grava 0): não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a3: -3 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "aviamento: par do payload sem linha no CAD é ignorado",
    antes: ANTES_PADRAO, rascunho: padrao({ aviamentos: { a9: 7 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },

  // ── insumo: "a enviar" por linha ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    nome: "insumo: a enviar aumenta (300 → 350)",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e1: 350 } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e1"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo: a enviar vai a 0 (300 → 0)",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e1: 0 } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e1"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo: número → VAZIO (300 → vazio): muda e o banco recusa",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e1: null } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e1"] }, esvazia: ["e1"], confirmaPassa: false,
  },
  {
    nome: "insumo: 0 → VAZIO: muda e o banco recusa",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e2: null } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e2"] }, esvazia: ["e2"], confirmaPassa: false,
    nota: "Decisão do plano (D5): número → vazio é mudança e é recusa do banco; vale também para o 0.",
  },
  {
    nome: "insumo: VAZIO → 0: vazio ≠ 0, muda",
    antes: { ...VAZIO, insumos: [{ chave: "e4", enviar: null, porTamanho: null }] },
    rascunho: { ...NADA, insumos: { e4: 0 } },
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e4"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo: VAZIO → 40: muda",
    antes: { ...VAZIO, insumos: [{ chave: "e4", enviar: null, porTamanho: null }] },
    rascunho: { ...NADA, insumos: { e4: 40 } },
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e4"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo: VAZIO → vazio: não muda (o envio com _enviar = true seria recusado)",
    antes: { ...VAZIO, insumos: [{ chave: "e4", enviar: null, porTamanho: null }] },
    rascunho: { ...NADA, insumos: { e4: null } },
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: false,
  },
  {
    nome: "insumo: 300 → 300,004 arredonda a 300,00: não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e1: 300.004 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo: número negativo sobre o 0 (0 → -1 grava 0): não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e2: -1 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo: linha do payload sem linha no CAD é ignorada",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e9: 12 } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo com POR TAMANHO preenchido: o total muda (200 → 250): muda (item 7 do topo)",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e3: 250 } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo com POR TAMANHO preenchido e total vazio → vazio: não muda e conta como conferido",
    antes: { ...VAZIO, insumos: [{ chave: "e5", enviar: null, porTamanho: { P: 10 } }] },
    rascunho: { ...NADA, insumos: { e5: null } },
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "insumo com POR TAMANHO preenchido e total vazio → 0: vazio ≠ 0, muda",
    antes: { ...VAZIO, insumos: [{ chave: "e5", enviar: null, porTamanho: { P: 10 } }] },
    rascunho: { ...NADA, insumos: { e5: 0 } },
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e5"] }, esvazia: [], confirmaPassa: true,
  },

  // ── insumo: o MAPA por tamanho (item 7 do topo; o total fica igual nestes casos, salvo quando o nome diz o contrário) ─────────────────────────────
  {
    nome: "por tamanho: troca entre tamanhos com o MESMO total (P 50/M 100 → P 100/M 50): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 100, M: 50, G: 50 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["P", "M"] }, esvazia: [], confirmaPassa: true,
    nota: "O total do insumo segue 200 e a soma do mapa também: só o estoque de cada tamanho muda.",
  },
  {
    nome: "por tamanho: um tamanho a MAIS (GG 10): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 50, M: 100, G: 50, GG: 10 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["GG"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: um tamanho a MENOS (sai o G): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 50, M: 100 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["G"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: tamanho AUSENTE ≠ tamanho 0 (GG 0 onde não havia GG): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 50, M: 100, G: 50, GG: 0 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["GG"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: um tamanho com outro valor (G 50 → 60): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 50, M: 100, G: 60 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["G"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o mapa NASCE (insumo sem mapa passa a ter P 100, M 200; total igual)",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e1: { P: 100, M: 200 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e1"] }, tamanhos: { e1: ["P", "M"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o mapa é LIMPO (`{}`) e o total fica: muda, não esvazia",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: {} } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["P", "M", "G"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o mapa é LIMPO com `null` e o total fica: igual a `{}`",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: null } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["P", "M", "G"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: só a ORDEM das chaves muda (G, P, M): não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { G: 50, P: 50, M: 100 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o mapa mandado é igual ao gravado: não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 50, M: 100, G: 50 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o mapa nem vai no payload: conserva (não muda)",
    antes: ANTES_PADRAO, rascunho: IGUAL_AO_PADRAO,
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: P 50 → 50,004 arredonda a 50,00: não muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 50.004, M: 100, G: 50 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: P 50 → 50,005 sobe a 50,01 (meio centavo para cima): muda",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e3: { P: 50.005, M: 100, G: 50 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["P"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o total E o mapa mudam juntos: muda (uma linha só do insumo, os dois aparecem)",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e3: 250 }, insumosPorTamanho: { e3: { P: 100, M: 100, G: 50 } } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["P"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o total vira VAZIO mas o mapa fica preenchido: muda, não esvazia (mapa já é conferência)",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e3: null } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: o total vira VAZIO e o mapa é limpo: esvazia (o banco recusa)",
    antes: ANTES_PADRAO, rascunho: padrao({ insumos: { e3: null }, insumosPorTamanho: { e3: {} } }),
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e3"] }, tamanhos: { e3: ["P", "M", "G"] }, esvazia: ["e3"], confirmaPassa: false,
  },
  {
    nome: "por tamanho: total vazio com mapa preenchido, o mapa é limpo: esvazia",
    antes: { ...VAZIO, insumos: [{ chave: "e5", enviar: null, porTamanho: { P: 10 } }] },
    rascunho: { ...NADA, insumos: { e5: null }, insumosPorTamanho: { e5: {} } }, // a tela manda SEMPRE o total (aqui null = vazio) junto do mapa
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e5"] }, tamanhos: { e5: ["P"] }, esvazia: ["e5"], confirmaPassa: false,
  },
  {
    nome: "por tamanho: total vazio e SEM mapa, o mapa nasce: muda e deixa de ser vazio",
    antes: { ...VAZIO, insumos: [{ chave: "e4", enviar: null, porTamanho: null }] },
    rascunho: { ...NADA, insumos: { e4: null }, insumosPorTamanho: { e4: { M: 5 } } }, // idem: o total (null) vai junto do mapa
    muda: true, mudam: { tecido: [], aviamentos: [], insumos: ["e4"] }, tamanhos: { e4: ["M"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "por tamanho: mapa mandado para uma linha que não existe no CAD é ignorado",
    antes: ANTES_PADRAO, rascunho: padrao({ insumosPorTamanho: { e9: { P: 5 } } }),
    muda: false, mudam: SEM_MUDANCA, esvazia: [], confirmaPassa: true,
  },

  // ── vários blocos ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    nome: "tecido, aviamento e insumo mudam juntos",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 120, folhas: 10 } }, aviamentos: { a1: 25 }, insumos: { e1: 350 } }),
    muda: true, mudam: { tecido: ["v1"], aviamentos: ["a1"], insumos: ["e1"] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "só as folhas do tecido mudam e um aviamento muda: só o aviamento conta",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v2: { metragem: 50, folhas: 9 } }, aviamentos: { a2: 11 } }),
    muda: true, mudam: { tecido: [], aviamentos: ["a2"], insumos: [] }, esvazia: [], confirmaPassa: true,
  },
  {
    nome: "a metragem aumenta e um aviamento é esvaziado: muda nos dois, o banco recusa pelo vazio",
    antes: ANTES_PADRAO, rascunho: padrao({ tecido: { v1: { metragem: 120, folhas: 10 } }, aviamentos: { a1: null } }),
    muda: true, mudam: { tecido: ["v1"], aviamentos: ["a1"], insumos: [] }, esvazia: ["a1"], confirmaPassa: false,
  },

  // ── linha que JÁ estava vazia e ninguém tocou + OUTRA linha que muda (rodada 1 da revisão da Task 2, I1) ───────────────────────────────────────
  // O Salvar muda a baixa (a janela abre), mas a linha vazia segue vazia: `_enviar = true` é recusado (`explosao_sem_conferencia`) e `_enviar = false` (muda estoque) também.
  // `esvazia` é [] — ninguém esvaziou nada —, e `confirmaPassa` é false: a tela marca "falta conferir" e não deixa confirmar (`semConferenciaDepois`).
  {
    nome: "aviamento JÁ vazio e intocado (a tela o manda null) + a metragem de uma cor muda: muda, mas o envio é recusado (a linha segue vazia)",
    antes: { ...VAZIO, tecido: [{ chave: "v1", metragem: 100, folhas: 10 }], aviamentos: [{ chave: "a5", linhas: [null] }] },
    rascunho: { ...NADA, tecido: { v1: { metragem: 120, folhas: 10 } }, aviamentos: { a5: null } },
    muda: true, mudam: { tecido: ["v1"], aviamentos: [], insumos: [] }, esvazia: [], confirmaPassa: false,
  },
  {
    nome: "insumo JÁ vazio e intocado (fora do payload) + um aviamento muda (20 → 25): muda, mas o envio é recusado (a linha segue vazia)",
    antes: { ...VAZIO, aviamentos: [{ chave: "a1", linhas: [20] }], insumos: [{ chave: "e4", enviar: null, porTamanho: null }] },
    rascunho: { ...NADA, aviamentos: { a1: 25 } },
    muda: true, mudam: { tecido: [], aviamentos: ["a1"], insumos: [] }, esvazia: [], confirmaPassa: false,
  },
];
