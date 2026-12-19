/**
 * CORVO (Fase 1) — o que o corvo LEMBRA por usuário (desenho §5; plano T2): silenciar e o destino escolhido por card.
 *
 * PURO (zero React, zero Supabase): só a CODIFICAÇÃO sobre o `string[]` que o `useUserPref("ui", "corvo", …)` (T5) lê e grava —
 * a API de prefs só fala `string[]`, então cada lembrança vira UMA linha de texto.
 *   • `PREF_SILENCIO`  — `["1"]` = silenciado; `[]` = fala.
 *   • `PREF_DESTINOS`  — 1 linha por card: `"<modeloId>|<destino>|<statusEfetivoNaEscolha>"`, no máximo `MAX_DESTINOS_LEMBRADOS`
 *     (as mais recentes ficam no FIM). Status `null` é gravado como vazio.
 * O destino lembrado só vale enquanto o card estiver na MESMA coluna em que a escolha foi feita [RF-4]: se ele andou, a lista de
 * destinos é outra e a escolha antiga já não diz nada. O pref é por usuário E por loja (a RLS de `user_ui_prefs` filtra o tenant — D10).
 */

export const PREF_SILENCIO = { screen: "corvo", key: "silenciado" } as const;
export const PREF_DESTINOS = { screen: "corvo", key: "destinos" } as const;
export const MAX_DESTINOS_LEMBRADOS = 50;

const SEP = "|";

type Entrada = { modeloId: string; destino: string; status: string };

/** Entrada malformada (não tem exatamente 3 partes, ou `modeloId`/`destino` vazio) → null: é ignorada, nunca derruba. */
function ler(linha: string): Entrada | null {
  const p = linha.split(SEP);
  if (p.length !== 3) return null;
  const [modeloId, destino, status] = p;
  if (!modeloId || !destino) return null;
  return { modeloId, destino, status };
}

/**
 * O destino que este usuário escolheu para o card, ou `null`. [RF-4] Devolve `null` se não há entrada, se o status efetivo mudou desde a
 * escolha, ou se o destino já não está em `destinosValidos`. Mais de uma entrada do mesmo card (não deveria): vale a última (a mais recente).
 */
export function lerDestinoLembrado(
  v: string[],
  modeloId: string,
  statusEfetivo: string | null,
  destinosValidos: string[],
): string | null {
  let achada: Entrada | null = null;
  for (const linha of v) {
    const e = ler(linha);
    if (e && e.modeloId === modeloId) achada = e;
  }
  if (!achada) return null;
  if (achada.status !== (statusEfetivo ?? "")) return null;
  return destinosValidos.includes(achada.destino) ? achada.destino : null;
}

/**
 * Nova lista com a escolha do card: remove a entrada anterior dele e (se `destino` não é null) acrescenta a nova NO FIM, cortando para
 * `MAX_DESTINOS_LEMBRADOS` (ficam as mais recentes). `destino` null = só remove. Não muta `v`.
 * Um `|` dentro de `modeloId`/`destino`/`statusEfetivo` quebraria a linha: nesse caso a escolha NÃO é gravada (só a antiga sai) — ids de
 * modelo são uuid e as colunas do quadro são chaves simples, então isso não acontece na prática.
 */
export function gravarDestinoLembrado(
  v: string[],
  modeloId: string,
  destino: string | null,
  statusEfetivo: string | null,
): string[] {
  const outras = v.filter((linha) => ler(linha)?.modeloId !== modeloId);
  if (destino == null) return outras;
  const status = statusEfetivo ?? "";
  if ([modeloId, destino, status].some((x) => x.includes(SEP))) return outras;
  return [...outras, [modeloId, destino, status].join(SEP)].slice(-MAX_DESTINOS_LEMBRADOS);
}
