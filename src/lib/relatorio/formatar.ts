// Formatação de medidas do Relatório personalizável (pura). O catálogo não guarda unidade, então ela é decidida aqui pela CHAVE.
import { brl, fmtInt, fmtNum, fmtPct } from "@/lib/format";
import type { MedidaKey } from "@/lib/relatorio/catalogo";

type Tipo = "int" | "brl" | "pct" | "razao" | "num";

const TIPO_POR_MEDIDA: Partial<Record<MedidaKey, Tipo>> = {
  n_produtos: "int",
  n_familias: "int",
  pecas_planejadas: "int",
  pecas_reais: "int",
  pecas_direcionadas: "int",
  custo_previsto_medio: "brl",
  custo_real_medio: "brl",
  custo_previsto_total: "brl",
  custo_real_total: "brl",
  desvio_custo: "brl",
  custo_tecido_medio: "brl",
  custo_aviamento_medio: "brl",
  custo_mo_medio: "brl",
  preco_varejo_medio: "brl",
  preco_atacado_medio: "brl",
  preco_sobre_custo: "razao",
  pct_reprovados: "pct",
  pct_lancados: "pct",
};

/** Valor da medida em pt-BR: moeda, inteiro, % (valor já em pontos), razão (×) ou número com 2 casas. `null` → "—". */
export function formatarMedida(key: string, v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "—";
  switch (TIPO_POR_MEDIDA[key as MedidaKey] ?? "num") {
    case "int": return fmtInt(v);
    case "brl": return brl(v);
    case "pct": return fmtPct(v);
    case "razao": return `${fmtNum(v)}×`;
    default: return fmtNum(v);
  }
}

/** Unidade curta p/ o cabeçalho das colunas exportadas (o valor sai CRU; a unidade vai no rótulo). `""` = sem unidade. */
export function unidadeMedida(key: string): string {
  switch (TIPO_POR_MEDIDA[key as MedidaKey]) {
    case "brl": return "R$";
    case "pct": return "%";
    case "razao": return "×";
    default: return "";
  }
}

/** % do pai (fração 0..1) → "12,3%". `null` → "" (a célula não mostra nada). */
export function formatarPctDoPai(f: number | null | undefined): string {
  if (f == null || !Number.isFinite(f)) return "";
  return fmtPct(f * 100);
}
