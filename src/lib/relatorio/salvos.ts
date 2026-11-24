// Relatórios salvos (Task 11): tipos do que as RPCs devolvem + tradução dos erros ASCII delas para PT-BR.
// RPCs: relatorios_listar / relatorio_salvar / relatorio_abrir / relatorio_excluir / relatorio_compartilhar (migration 20261125110000).
import { mensagemErro } from "@/lib/erro-mensagem";
import type { ConfigRelatorio } from "@/lib/relatorio/config";

export type RelatorioSalvo = {
  id: string;
  nome: string;
  descricao: string | null;
  config: ConfigRelatorio;
  compartilhado: boolean;
  aberto_em: string;
};

export type ListaRelatorios = { apagados: number; meus: RelatorioSalvo[]; da_loja: RelatorioSalvo[] };

/** O que o construtor guarda do relatório aberto (para "Salvar" = atualizar o MESMO relatório e para o título na impressão). */
export type RelatorioAberto = {
  /** Ausente em "pronto de fábrica" (só-leitura: salvar cria uma cópia). */
  id?: string;
  nome: string;
  descricao?: string | null;
  compartilhado?: boolean;
  /** Só o dono atualiza o próprio; de outra pessoa ou de fábrica, "Salvar" cria um novo. */
  dono: boolean;
};

export const QK_RELATORIOS = "relatorios-salvos";

/** Erros ASCII das RPCs de salvos → PT-BR; o resto passa por `mensagemErro`. */
export function textoErroSalvos(e: unknown, fallback: string): string {
  const msg = String((e as { message?: string } | null)?.message ?? "");
  if (msg.startsWith("relatorio_nome_invalido")) return "Informe um nome de até 80 caracteres.";
  if (msg.startsWith("relatorio_descricao_invalida")) return "A descrição pode ter no máximo 500 caracteres.";
  if (msg.startsWith("relatorio_config_invalida")) return "Alguma opção deste relatório é inválida. Revise eixos, medidas e filtros.";
  if (msg.startsWith("relatorios_limite")) return "Você atingiu o limite de 50 relatórios salvos. Exclua algum e tente de novo.";
  if (msg.startsWith("relatorio_nao_encontrado")) return "Este relatório não existe mais (talvez tenha sido excluído ou deixado privado).";
  if (msg.startsWith("relatorio_sem_permissao") || msg.startsWith("sem_permissao_pagina")) return "Você não tem permissão para esta ação.";
  return mensagemErro(e, fallback);
}
