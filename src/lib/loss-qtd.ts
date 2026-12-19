// Conta ÚNICA da quantidade COM PERDA de aviamento e insumo (Explosão e fichas impressas).
// Espelho SQL: `public._plan_tecido_metros_variante(consumo, loss, pecas, 1)` — a mesma conta do tecido, que não arredonda.
// Anti-drift: tests/fixtures/loss-qtd-casos.ts (TS em tests/unit/loss-qtd.test.ts, SQL em tests/integration/loss-geral.test.ts).
//
// Regra do dono (18/dez): a "Qtd necessária" = consumo × peças × (1 + perda/100). O "a separar/a enviar" é digitado à mão e é o que dá baixa:
// esta conta NUNCA o preenche nem o muda. As colunas gravadas do CAD (`cad_aviamentos.quantidade_enviar`, `cad_etiquetas.quantidade_planejada`)
// continuam a BASE sem perda; a perda entra só na LEITURA (tela e ficha). Nas fichas impressas o "a enviar" sem conferência sai em BRANCO (T16).
import { clampLoss, metrosVariante } from "@/lib/plan-tecido/calc";

/** consumo × peças × (1 + perda/100), sem arredondar. Entrada vazia/inválida vale 0 (como o `coalesce` do SQL). */
export const qtdComLoss = (consumo: number | null | undefined, pecas: number | null | undefined, loss: number | null | undefined): number =>
  metrosVariante(Number(consumo) || 0, Number(loss) || 0, Number(pecas) || 0, 1);

/** 1 + perda/100 (perda vazia = 0 → fator 1). */
export const fatorLoss = (loss: number | null | undefined): number => 1 + (Number(loss) || 0) / 100;

/**
 * Fator do par (o mesmo item + a mesma cor/variante) quando o BOM repete o par com perdas diferentes:
 * Σ consumo × (1 + perda/100) ÷ Σ consumo — o total do par fica EXATO. Σ consumo = 0 vale 1 + a maior perda/100; sem linha vale 1.
 * A linha do CAD desse par multiplica a SUA base (consumo × peças) por este fator.
 */
export function fatorPorPar(linhas: readonly { consumo?: unknown; loss_percent?: unknown }[]): number {
  if (linhas.length === 0) return 1;
  const soma = linhas.reduce((s, l) => s + (Number(l.consumo) || 0), 0);
  if (soma <= 0) return fatorLoss(Math.max(...linhas.map((l) => Number(l.loss_percent) || 0)));
  return linhas.reduce((s, l) => s + (Number(l.consumo) || 0) * fatorLoss(Number(l.loss_percent) || 0), 0) / soma;
}

/** Mapa chave do par → fator. `chave(l)` decide o par (insumo: etiqueta|cor; aviamento: aviamento|variante); `null` = linha sem par (fica de fora). */
export function mapaFatorPorPar<T extends { consumo?: unknown; loss_percent?: unknown }>(
  bom: readonly T[],
  chave: (l: T) => string | null,
): Map<string, number> {
  const grupos = new Map<string, T[]>();
  for (const l of bom) {
    const k = chave(l);
    if (k == null) continue;
    const g = grupos.get(k);
    if (g) g.push(l);
    else grupos.set(k, [l]);
  }
  return new Map([...grupos].map(([k, ls]) => [k, fatorPorPar(ls)] as const));
}

/** Chave do par do INSUMO no BOM e no CAD: etiqueta + cor (cor vazia = ""). `null` = linha sem insumo (fica de fora do mapa). */
export const chaveParInsumo = (etiquetaId: string | null | undefined, corId: string | null | undefined): string | null =>
  etiquetaId ? `${etiquetaId}|${corId ?? ""}` : null;

/** Chave do par do AVIAMENTO no BOM e no CAD: aviamento + variante (variante vazia = ""). `null` = linha sem aviamento. */
export const chaveParAviamento = (aviamentoId: string | null | undefined, varianteId: string | null | undefined): string | null =>
  aviamentoId ? `${aviamentoId}|${varianteId ?? ""}` : null;

/**
 * "Qtd Planejada" do INSUMO na ficha impressa: consumo × peças × fator do par (perda). Fator 1 (ou ausente) dá a conta de antes, bit a bit.
 * `pecas` = grade total (ramo "Geral"), peças do tamanho (ramo por tamanho) ou peças do tamanho vinculado.
 */
export const planejadaInsumo = (consumo: number | null | undefined, pecas: number | null | undefined, fator: number | null | undefined): number =>
  (Number(consumo) || 0) * (Number(pecas) || 0) * (fator == null || !Number.isFinite(Number(fator)) ? 1 : Number(fator));

/**
 * "Qtd a Enviar" do insumo por tamanho na ficha: o valor GRAVADO (inclusive 0 = conferido) ou, sem chave gravada, VAZIO (`null`; a ficha imprime em
 * branco com `fmtOuVazio`). Nunca cai na planejada (com ou sem perda) nem em 0: o "a enviar" é o que a pessoa conferiu na Explosão (loss-geral T16).
 */
export const aEnviarInsumoPorTamanho = (gravado: number | null | undefined): number | null => gravado ?? null;

/**
 * "Quantidade Planejada" do AVIAMENTO na ficha: a coluna gravada do CAD (BASE: consumo × grade, sem perda) × fator do par.
 * O "a enviar" (`quantidade_separar`) não passa por aqui — é do que a pessoa conferiu.
 */
export const planejadaAviamento = (gravada: number | null | undefined, fator: number | null | undefined): number =>
  (Number(gravada) || 0) * (fator == null || !Number.isFinite(Number(fator)) ? 1 : Number(fator));

/** Perda com que uma linha NOVA nasce: o padrão da loja (0..100, 2 casas) ou 0 quando a loja não tem padrão. */
export const lossInicial = (padrao: unknown): number => clampLoss(Number(padrao));
