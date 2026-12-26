import { fluxoDoModelo, type KanbanAutoConfig } from "./kanban-auto";

export const COLUNAS_NASCE_DEV = ["nasce_dev_pp", "nasce_dev_pa", "nasce_dev_pi"] as const;
export type ColunaNasceDev = (typeof COLUNAS_NASCE_DEV)[number];

/** `tenant_config.nasce_dev_*`: só `true` liga; ausente, nulo ou outro tipo = desligado (`false`, padrão do banco). */
export function normalizarNasceDev(v: unknown): boolean {
  return v === true;
}

/**
 * Resolve a 1ª coluna ativa (não `reprovado`) em que o card recém-criado vai entrar quando a opção do tipo está ligada.
 * Espelha o cálculo de `fn_modelo_nasce_desenvolvimento()` no banco (`_kanban_fluxo` filtrando `reprovado`).
 */
export function primeiraColunaNasceDev(
  origem: "interno" | "revenda" | "importado",
  cfg: KanbanAutoConfig,
): { key: string; label: string } | null {
  const cols = fluxoDoModelo(origem, cfg).filter(
    (c) => c.key.trim() !== "" && c.key.trim().toLowerCase() !== "reprovado",
  );
  if (cols.length === 0) return null;
  return { key: cols[0].key, label: cols[0].label };
}
