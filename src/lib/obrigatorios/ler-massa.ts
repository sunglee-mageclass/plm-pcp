/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 10 parte I) — as LEITURAS do "Editar em massa" (BulkEditDialog): os cards escolhidos, as condições deles e a config do kanban da loja.
 * Fica fora de `previa-massa.ts` (puro) porque fala com o Supabase; o cliente entra por parâmetro (o app passa `supabase as unknown as ClienteMassa`; o teste, um falso).
 * Toda falha de leitura é LANÇADA: o diálogo não grava nada e nunca decide "sem exigência" a partir de uma leitura que falhou.
 */
import { COLUNAS_LEITURA_MASSA, type LinhaMassa } from "./previa-massa";

type Resp<T> = PromiseLike<{ data: T | null; error: unknown }>;
export type ClienteMassa = {
  from: (tabela: string) => {
    select: (colunas: string) => {
      in: (coluna: string, valores: readonly string[]) => Resp<unknown[]>;
      eq: (coluna: string, valor: string) => { maybeSingle: () => Resp<Record<string, unknown>> };
    };
  };
  rpc: (nome: string, args: Record<string, unknown>) => Resp<unknown>;
};

/** Quantos ids por consulta: a lista vai na URL do PostgREST (300 uuids de uma vez estourariam o limite de tamanho). */
const IDS_POR_CONSULTA = 100;

/** As linhas de `modelos` dos ids (em pedaços de 100). `colunas` padrão = as da prévia; a recusa do banco só precisa de nome e REF. */
export async function lerLinhasMassa(cliente: ClienteMassa, ids: readonly string[], colunas: string = COLUNAS_LEITURA_MASSA): Promise<LinhaMassa[]> {
  const out: LinhaMassa[] = [];
  for (let i = 0; i < ids.length; i += IDS_POR_CONSULTA) {
    const { data, error } = await cliente.from("modelos").select(colunas).in("id", ids.slice(i, i + IDS_POR_CONSULTA));
    if (error) throw error;
    out.push(...((data ?? []) as LinhaMassa[]));
  }
  return out;
}

/** As condições de cada card (`avaliar_condicoes_kanban`, UMA chamada para o lote; devolve também o card já lançado). Card que o avaliador não devolve fica de fora do mapa. */
export async function lerCondicoesMassa(cliente: ClienteMassa, ids: readonly string[]): Promise<Record<string, Record<string, boolean>>> {
  const { data, error } = await cliente.rpc("avaliar_condicoes_kanban", { _ids: [...ids] });
  if (error) throw error;
  const bruto = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const out: Record<string, Record<string, boolean>> = {};
  for (const id of ids) {
    const c = bruto[id];
    if (c && typeof c === "object" && !Array.isArray(c)) out[id] = c as Record<string, boolean>;
  }
  return out;
}

/** A linha de `tenant_config` da loja (a config do kanban). Loja sem linha = `null` (os padrões do banco). */
export async function lerConfigKanbanDaLoja(cliente: ClienteMassa, tenantId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await cliente.from("tenant_config").select("*").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw error;
  return data ?? null;
}
