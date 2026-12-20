// Tonalidade da Cor apelido (`public.cores_apelido.tonalidade` — Deploy C Item 2).
// Valores no banco: 'claro' | 'medio' | 'escuro' (ou NULL em registros antigos).
// Obrigatória em novos cadastros; registros antigos podem permanecer vazios até serem preenchidos,
// mas quem já tem tonalidade não pode voltar a ficar vazio (garantido pelo gatilho `trg_cores_apelido_tonalidade`).

export type Tonalidade = "claro" | "medio" | "escuro";

export const TONALIDADES: readonly { value: Tonalidade; label: string }[] = [
  { value: "claro", label: "Claro" },
  { value: "medio", label: "Médio" },
  { value: "escuro", label: "Escuro" },
];

export const TONALIDADE_ROTULO: Readonly<Record<Tonalidade, string>> = {
  claro: "Claro",
  medio: "Médio",
  escuro: "Escuro",
};

/** Rótulo exibível para valor do banco (`claro`/`medio`/`escuro`) ou `""` se vazio/desconhecido. */
export function rotuloTonalidade(v: string | null | undefined): string {
  if (!v) return "";
  return Object.prototype.hasOwnProperty.call(TONALIDADE_ROTULO, v)
    ? TONALIDADE_ROTULO[v as Tonalidade]
    : "";
}

/** Rótulo do filtro de Tonalidade nos Relatórios (inclui `__sem__` = "Sem tonalidade"). */
export function rotuloFiltroTonalidade(id: string): string {
  if (id === "__sem__") return "Sem tonalidade";
  return rotuloTonalidade(id) || id;
}

export const PREFIXO_TONALIDADE_OBRIGATORIA = "tonalidade_obrigatoria:";
export const MSG_TONALIDADE_OBRIGATORIA = "Selecione a Tonalidade (Claro, Médio ou Escuro).";
export const MSG_TONALIDADE_NAO_LIMPAR = "A Tonalidade não pode ficar em branco depois de preenchida.";

/** Traduz a recusa ASCII `P0001 tonalidade_obrigatoria: ...` do gatilho para PT-BR. */
export function mensagemTonalidade(code: string, msg: string): string | null {
  if (code !== "P0001" || !msg.startsWith(PREFIXO_TONALIDADE_OBRIGATORIA)) return null;
  if (msg.includes("limpar")) return MSG_TONALIDADE_NAO_LIMPAR;
  return MSG_TONALIDADE_OBRIGATORIA;
}
