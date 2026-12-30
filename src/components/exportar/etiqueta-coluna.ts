// Etiqueta ao lado do rótulo de cada coluna do "Configurar guiado": diz ONDE a coluna tem valor (puro, sem React).
//
// - Produto: pelo `niveis` do catálogo — só o nível 1 = "só SKU"; só o nível 2 = "só Cor"; só o 4 = "só Movimentações"; só o 5 = "só SLA por etapa"; ausente (ou os dois) = "SKU · Cor".
// - Tecido/aviamento/insumo: o nível 2 é "variante" (não há SKU nem Cor): só as colunas `soVariante` levam "só variante"; as demais, nada.
// O tom vai para o `StatusBadge` (success = SKU, info = Cor, neutral = nos dois/variante).
import type { CampoExport, TipoExport } from "@/lib/exportar/campos-por-tipo";
import type { StatusTone } from "@/components/shared/StatusBadge";

export type EtiquetaColuna = { texto: string; tom: StatusTone };

export const ETIQUETA_SO_SKU: EtiquetaColuna = { texto: "só SKU", tom: "success" };
export const ETIQUETA_SO_COR: EtiquetaColuna = { texto: "só Cor", tom: "info" };
export const ETIQUETA_SO_MOV: EtiquetaColuna = { texto: "só Movimentações", tom: "warning" };
export const ETIQUETA_SO_SLA: EtiquetaColuna = { texto: "só SLA por etapa", tom: "neutral" };
export const ETIQUETA_SKU_E_COR: EtiquetaColuna = { texto: "SKU · Cor", tom: "neutral" };
export const ETIQUETA_SO_VARIANTE: EtiquetaColuna = { texto: "só variante", tom: "info" };

/** A etiqueta da coluna para o tipo, ou `null` quando o tipo não etiqueta aquela coluna (tecido/aviamento/insumo de cabeçalho). */
export function etiquetaDaColuna(campo: CampoExport, tipo: TipoExport): EtiquetaColuna | null {
  if (tipo !== "produto") return campo.soVariante ? ETIQUETA_SO_VARIANTE : null;
  const niveis = campo.niveis;
  if (!niveis || (niveis.includes("1") && niveis.includes("2"))) return ETIQUETA_SKU_E_COR;
  if (niveis.includes("5")) return ETIQUETA_SO_SLA; // antes do "4": cada nível com colunas próprias tem a sua etiqueta
  if (niveis.includes("4")) return ETIQUETA_SO_MOV;
  if (niveis.includes("1")) return ETIQUETA_SO_SKU;
  if (niveis.includes("2")) return ETIQUETA_SO_COR;
  return ETIQUETA_SKU_E_COR; // nível que a tela não oferece (ex. só "3"): a coluna nem aparece; fica o neutro por segurança
}
