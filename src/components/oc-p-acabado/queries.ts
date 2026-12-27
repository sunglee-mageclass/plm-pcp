// [urg R13 T7] Leituras da OC de Produto Acabado COM itens, compartilhadas pelo Sheet (edição) e pelo ícone de imprimir da lista.
import { supabase } from "@/integrations/supabase/client";
import { itensDeRows, type ItemOcPa } from "./itens";
import { DEFAULT_TAMANHOS } from "./shared";

/** Cabeçalho + itens, com o REF e a foto do produto vinculado de cada item (embed por FK): a `foto_url` do produto + as 4 colunas de foto do card espelho (hierarquia de foto, `fontesDeProduto`) + o lacre do card (`lacrado`, `lacrado_por_nome`: trava a pedida do item) + o custo fechado do card (`custo_fechado_em`) e o produto (total, proporção, cores com peso e quantidade: E2, avisos da OC). */
export const SELECT_OC =
  "*, itens:ocs_p_acabado_itens(*, produto:produto_acabado_id(ref, foto_url, qtd_total, grade_proporcao, variantes:produto_acabado_variantes(ordem, cor_id, cor_apelido_id, peso, qtd), modelo:modelo_id(fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia, lacrado, lacrado_por_nome, custo_fechado_em)))";

export type DadosOc = { oc: any; itens: ItemOcPa[] };

/** A OC + os itens na ordem da OC; `null` = não existe (ou outra loja). Erro de leitura LANÇA (nunca vira "OC vazia"). */
export async function lerOcComItens(ocId: string): Promise<DadosOc | null> {
  const { data, error } = await supabase.from("ocs_p_acabado" as any).select(SELECT_OC).eq("id", ocId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { itens, ...oc } = data as any;
  return { oc, itens: itensDeRows(itens) };
}

/** Colunas de tamanho da loja (`tenant_config.tamanhos_grade`); sem config cai na grade padrão. */
export async function buscarTamanhosLoja(): Promise<string[]> {
  const { data } = await supabase.rpc("get_user_tenant_id" as any);
  if (!data) return DEFAULT_TAMANHOS;
  const { data: cfg } = await supabase.from("tenant_config").select("tamanhos_grade").eq("tenant_id", data as string).maybeSingle();
  const raw = (cfg as any)?.tamanhos_grade;
  return Array.isArray(raw) && raw.length > 0 ? raw.map(String) : DEFAULT_TAMANHOS;
}
