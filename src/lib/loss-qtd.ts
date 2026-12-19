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
 * "Qtd a Enviar" de TODOS os tamanhos de um insumo por tamanho (NÃO vinculado) na ficha impressa; devolve um valor por tamanho, na ordem de
 * `tamanhos` (`{tamanho, pecas}` = peças do tamanho na grade; só os que a ficha imprime). `null` = branco.
 *  1. chave gravada no tamanho (`gravado[t]` com número, inclusive 0) → o gravado;
 *  2. sem nenhuma chave e `total` (o `quantidade_enviar` conferido) NULL → branco em todos;
 *  3. sem nenhuma chave e `total` conferido → REPARTE o total na proporção da planejada BASE do tamanho (consumo × peças, sem perda):
 *     total 0 → 0 em todos; total = Σ base (tolerância de 0,01) → exatamente a base de cada tamanho (os números da ficha de antes da T16);
 *     Σ base 0 com total > 0 → o total na 1ª linha e branco nas outras; senão base × total ÷ Σ base;
 *  4. fora do caso "total = Σ base" (regra 3, 1ª parte), a soma das linhas IMPRESSAS (2 casas) fecha com o total: o que sobra/falta de centavo vai
 *     para o tamanho de MAIOR base (empate: o primeiro) — nunca deixando linha negativa. DENTRO desse caso (o mais comum) a base volta SEM
 *     arredondar, para manter os números de antes: a soma impressa pode diferir do total impresso em alguns centavos (até ~4 com 14 tamanhos);
 *     não prometa "fecha exato" em aviso nem no Manual;
 *  5. chaves PARCIAIS (algum tamanho com chave, outros sem): o que não tem chave fica em branco, não reparte (não inventa número ao lado de um digitado).
 * Por quê (decisão do coordenador, 18/dez): na cópia 0 de 2.315 linhas têm chave em `enviar_por_tamanho`; sem a regra 3 a ficha por tamanho sairia
 * em branco SEMPRE, mesmo conferida. A tela da Explosão só tem o total — a ficha mostra como esse total se reparte.
 */
export function enviarInsumoPorTamanhoFicha(
  consumo: number | null | undefined,
  total: number | null | undefined,
  gravado: Record<string, number | null | undefined> | null | undefined,
  tamanhos: readonly { tamanho: string; pecas: number }[],
): (number | null)[] {
  const mapa = gravado ?? {};
  const temChave = Object.values(mapa).some((v) => v != null);
  if (temChave) return tamanhos.map((t) => aEnviarInsumoPorTamanho(mapa[t.tamanho]));
  if (total == null || !Number.isFinite(Number(total))) return tamanhos.map(() => null);
  const tot = Number(total);
  // negativo não existe (o campo não aceita); trata como 0
  if (tot <= 0) return tamanhos.map(() => 0);
  const base = tamanhos.map((t) => (Number(consumo) || 0) * (Number(t.pecas) || 0));
  const somaBase = base.reduce((s, b) => s + b, 0);
  if (somaBase <= 0) return tamanhos.map((_, i) => (i === 0 ? tot : null));
  if (Math.abs(tot - somaBase) <= 0.01 + 1e-9) return base;
  // reparte em CENTAVOS inteiros; o ajuste de fechamento vai para a maior base (empate: o 1º), sem passar de 0
  const centavos = base.map((b) => Math.round((b * tot * 100) / somaBase));
  let falta = Math.round(tot * 100) - centavos.reduce((s, c) => s + c, 0);
  const ordem = base.map((_, i) => i).sort((a, b) => base[b] - base[a] || a - b);
  for (const i of ordem) {
    if (falta === 0) break;
    const ajuste = falta > 0 ? falta : -Math.min(-falta, centavos[i]);
    centavos[i] += ajuste;
    falta -= ajuste;
  }
  return centavos.map((c) => c / 100);
}

/**
 * "Quantidade Planejada" do AVIAMENTO na ficha: a coluna gravada do CAD (BASE: consumo × grade, sem perda) × fator do par.
 * O "a enviar" (`quantidade_separar`) não passa por aqui — é do que a pessoa conferiu.
 */
export const planejadaAviamento = (gravada: number | null | undefined, fator: number | null | undefined): number =>
  (Number(gravada) || 0) * (fator == null || !Number.isFinite(Number(fator)) ? 1 : Number(fator));

/** Perda com que uma linha NOVA nasce: o padrão da loja (0..100, 2 casas) ou 0 quando a loja não tem padrão. */
export const lossInicial = (padrao: unknown): number => clampLoss(Number(padrao));
