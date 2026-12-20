// Leituras em LOTE do cadastro da loja para a identificação de duplicatas da Importação (nada de N+1).
// O PostgREST corta a resposta em 1.000 linhas: toda leitura passa por `buscarTodas` (blocos de 1.000, ordem estável).
// Falha de leitura LANÇA — identificar contra um cadastro incompleto deixaria passar duplicata calada.
import type { SupabaseClient } from "@supabase/supabase-js";
import { buscarTodas } from "@/lib/buscar-todas";
import { mapaVersaoAnterior, type LinhaVersaoAnteriorRpc, type VersaoAnteriorInfo } from "@/lib/versao-anterior";
import type { ShootingPorOrdem } from "./types";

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

/** Lê as linhas de `tabela` cujo `id` está em `ids`, em blocos (`.in` — URL curta). Falha LANÇA. Sem ids = sem consulta. */
export async function lerPorIds<T>(
  sb: SupabaseClient,
  tabela: string,
  colunas: string,
  ids: Iterable<string>,
  tamanhoBloco = 100,
): Promise<T[]> {
  const lista = [...new Set(ids)].filter(Boolean);
  const out: T[] = [];
  for (let i = 0; i < lista.length; i += tamanhoBloco) {
    const { data, error } = await sb.from(tabela).select(colunas).in("id", lista.slice(i, i + tamanhoBloco));
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
  }
  return out;
}

type CadComCq = { id: string; modelo_id: string; created_at: string | null; controle_qualidade?: { id: string; created_at: string | null; shooting_variantes: unknown }[] | null };

/** `shooting_variantes` cru (jsonb `{"<ordem>": {foto, data}}`) → `{ordem: {foto, data}}`; entrada lixo vira `{}`; ordem não numérica sai. */
export function normalizarShootingVariantes(raw: unknown): ShootingPorOrdem {
  const out: ShootingPorOrdem = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(k) || !v || typeof v !== "object") continue;
    const o = v as { foto?: unknown; data?: unknown };
    const data = typeof o.data === "string" && /^\d{4}-\d{2}-\d{2}/.test(o.data) ? o.data.slice(0, 10) : null;
    out[Number(k)] = { foto: o.foto === true, data };
  }
  return out;
}

const maisRecente = (a: string | null | undefined, b: string | null | undefined): number => (b ?? "").localeCompare(a ?? ""); // desc; nulo por último

/**
 * `controle_qualidade.shooting_variantes` ATUAL de cada card, em LOTE (1 consulta de `cad` com o CQ embutido por bloco de 100 cards — nada de
 * N+1). Mesmo critério do Export e do `shooting_definir`: o CQ mais recente do CAD mais recente (cad.created_at desc, id desc, depois
 * cq.created_at desc, id desc) que TEM CQ. Card sem CAD/CQ = fora do mapa (quem chama trata como `null` = sem CQ). Falha LANÇA.
 */
export async function lerShootingPorModelo(sb: SupabaseClient, modeloIds: Iterable<string>): Promise<Map<string, ShootingPorOrdem>> {
  const lista = [...new Set(modeloIds)].filter(Boolean);
  const out = new Map<string, ShootingPorOrdem>();
  for (let i = 0; i < lista.length; i += 100) {
    const { data, error } = await sb
      .from("cad")
      .select("id, modelo_id, created_at, controle_qualidade(id, created_at, shooting_variantes)")
      .in("modelo_id", lista.slice(i, i + 100));
    if (error) throw error;
    const pares = ((data ?? []) as unknown as CadComCq[]).flatMap((c) => (c.controle_qualidade ?? []).map((q) => ({ c, q })));
    pares.sort((x, y) => maisRecente(x.c.created_at, y.c.created_at) || y.c.id.localeCompare(x.c.id) || maisRecente(x.q.created_at, y.q.created_at) || y.q.id.localeCompare(x.q.id));
    for (const { c, q } of pares) if (!out.has(c.modelo_id)) out.set(c.modelo_id, normalizarShootingVariantes(q.shooting_variantes));
  }
  return out;
}

/**
 * Versão ANTERIOR de cada card (RPC `modelos_versao_anterior`, ≤500 ids por chamada) — o automático de título/preço anterior.
 * `semRpc` = banco velho (PGRST202): ninguém tem anterior (a regra de antes). Outro erro LANÇA (quem chama degrada p/ "indisponível").
 */
export async function lerVersaoAnterior(
  sb: SupabaseClient,
  ids: Iterable<string>,
): Promise<{ mapa: Map<string, VersaoAnteriorInfo>; semRpc: boolean }> {
  const lista = [...new Set(ids)].filter(Boolean);
  const linhas: LinhaVersaoAnteriorRpc[] = [];
  for (let i = 0; i < lista.length; i += 500) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await sb.rpc("modelos_versao_anterior" as any, { _modelo_ids: lista.slice(i, i + 500) });
    if (error) {
      if ((error as { code?: string }).code === "PGRST202") return { mapa: new Map(), semRpc: true };
      throw error;
    }
    if (Array.isArray(data)) linhas.push(...(data as LinhaVersaoAnteriorRpc[]));
  }
  return { mapa: mapaVersaoAnterior(linhas), semRpc: false };
}
