// Leituras em LOTE do cadastro da loja para a identificação de duplicatas da Importação (nada de N+1).
// O PostgREST corta a resposta em 1.000 linhas: toda leitura passa por `buscarTodas` (blocos de 1.000, ordem estável).
// Falha de leitura LANÇA — identificar contra um cadastro incompleto deixaria passar duplicata calada.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buscarTodas } from "@/lib/buscar-todas";

/** Lê TODAS as linhas de `tabela` (colunas `colunas`), paginando por `id`. */
export async function lerTabela<T>(
  sb: SupabaseClient,
  tabela: string,
  colunas: string,
  filtro?: (q: any) => any, // eslint-disable-line @typescript-eslint/no-explicit-any
): Promise<T[]> {
  return buscarTodas<T>((de, ate) => {
    const q = sb.from(tabela).select(colunas);
    return (filtro ? filtro(q) : q).order("id").range(de, ate);
  });
}

/**
 * SKUs dos cards (`modelo_skus.sku`) agrupados por `modelo_id`, só dos modelos pedidos. A tabela é da loja por RLS;
 * lê a tabela inteira em blocos e filtra no cliente (1 consulta por 1.000 SKUs — bem menos que uma por modelo).
 */
export async function lerSkusPorModelo(
  sb: SupabaseClient,
  modeloIds: Iterable<string>,
): Promise<Map<string, string[]>> {
  const quer = new Set(modeloIds);
  const out = new Map<string, string[]>();
  if (quer.size === 0) return out;
  const rows = await lerTabela<{ id: string; modelo_id: string; sku: string }>(sb, "modelo_skus", "id, modelo_id, sku");
  for (const r of rows) {
    if (!quer.has(r.modelo_id) || !r.sku) continue;
    const l = out.get(r.modelo_id);
    if (l) l.push(r.sku);
    else out.set(r.modelo_id, [r.sku]);
  }
  return out;
}
