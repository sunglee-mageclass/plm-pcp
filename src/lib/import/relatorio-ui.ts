// Texto do RELATÓRIO FINAL da Importação, por entidade (spec §4.5): criado / complementado (com qual item) / não importado
// (motivo) / recusado (motivo traduzido). PURO — a tela (`RelatorioImportacao`) só desenha o que sai daqui.
import type { ImportReportItem } from "./types";

export type NaturezaItem = "gravado" | "foto" | "sem_mudanca" | "nao_importado" | "recusado";

export type LinhaRelatorio = {
  natureza: NaturezaItem;
  /** "criado", "complementado — Malha X (REF …)", "não importado", "recusado"… */
  situacao: string;
  /** motivo (não importado/recusado) — já traduzido. */
  motivo?: string;
  /** variantes que o servidor recusou ("Cor: motivo"). */
  variantesRecusadas: string[];
};

/**
 * `rotuloAlvo(alvoId)` devolve "Rótulo (detalhe)" do item do cadastro usado ao complementar (ou `undefined` se não se
 * sabe); `nomeVariante(i)` o nome da cor/variante `i` da entidade (ou `undefined`).
 */
export function linhaDoRelatorio(
  it: ImportReportItem,
  ajuda: { rotuloAlvo?: (alvoId: string) => string | undefined; nomeVariante?: (indice: number) => string | undefined } = {},
): LinhaRelatorio {
  const alvo = it.alvoId ? ajuda.rotuloAlvo?.(it.alvoId) : undefined;
  const variantesRecusadas = (it.variantesRecusadas ?? []).map(
    (v) => `${ajuda.nomeVariante?.(v.indiceLinha) ?? `Variante ${v.indiceLinha + 1}`}: ${v.motivo}`,
  );
  switch (it.status) {
    case "criado":
      return { natureza: "gravado", situacao: "criado", variantesRecusadas };
    case "complementado":
      return { natureza: "gravado", situacao: alvo ? `complementado — ${alvo}` : "complementado", variantesRecusadas };
    case "so_foto":
      return { natureza: "foto", situacao: alvo ? `foto adicionada — ${alvo}` : "foto adicionada", variantesRecusadas };
    case "inalterado":
      return { natureza: "sem_mudanca", situacao: alvo ? `sem mudança — ${alvo}` : "sem mudança", variantesRecusadas };
    case "pulado":
      return { natureza: "nao_importado", situacao: "não importado", motivo: it.motivo, variantesRecusadas };
    default:
      return { natureza: "recusado", situacao: "recusado", motivo: it.motivo, variantesRecusadas };
  }
}
