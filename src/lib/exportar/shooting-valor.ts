// Valor sujo do shooting POR COR na Visão Geral (PURO, sem Supabase/React — a tabela e o canal de salvar compartilham).
// Chave de `sujas`: `shooting__<cq_id>__<variante_ordem>`; valor: `{foto?, data?}` (só o que a pessoa tocou).

/** Valor sujo de UMA cor: `foto` do toggle Sim/Não, `data` do DateField (`""`/null limpa a data). */
export type ValorShootingSujo = { foto?: boolean; data?: string | null };

/** O valor sujo é um objeto `{foto?: boolean, data?: string|null}` com PELO MENOS um dos dois (boolean puro/lixo = inválido)? */
export function ehValorShooting(v: unknown): v is ValorShootingSujo {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const temFoto = "foto" in o && o.foto !== undefined;
  const temData = "data" in o && o.data !== undefined;
  if (!temFoto && !temData) return false;
  if (temFoto && typeof o.foto !== "boolean") return false;
  if (temData && o.data !== null && typeof o.data !== "string") return false;
  return true;
}
