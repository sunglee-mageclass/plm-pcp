/**
 * Mural — as chaves de permissão PRÓPRIAS (23/dez; plano `docs/superpowers/plans/2026-12-23-mural-permissoes.md`). A página `criacao_mural` (Ver/Editar) e 6 opções
 * `soEdicao` moram no catálogo (`@/lib/permissions-catalog`, módulo `criacao`, logo depois de `criacao_planejamento`). O servidor é a autoridade
 * (cada RPC `mural_*` confere a chave da ação); a tela só mostra ou esconde o controle.
 *
 * Este arquivo só tem as constantes, SEM import: o catálogo escreve as chaves LITERAIS de propósito e o teste `mural-permissoes-catalogo.test.ts` compara
 * os dois lados, então um erro de digitação em qualquer um deles aparece.
 */

/** A página: "Ver" abre o Mural; "Editar" vale só para o Duplicar da vaga de Repetição (as 6 opções abaixo não dependem dele, dependem do Ver). */
export const CHAVE_MURAL = "criacao_mural";
/** Pedir e cancelar a troca de lançamento, "Confirmar" o resultado e arrastar a peça. Não exige editar o Planejamento nem o Desenvolvimento. */
export const CHAVE_MOVER = "criacao_mural:mover_lancamento";
/** Aprovar ou recusar os pedidos de troca. Separada de `CHAVE_MOVER` (quem pede não aprova só por pedir) e também sem exigir o Planejamento. */
export const CHAVE_APROVAR_TROCA = "criacao_mural:aprovar_troca_lancamento";
/** Criar, excluir e transformar vaga em card. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_VAGAS = "criacao_mural:vagas";
/** Colar, mudar e apagar os próprios adesivos. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_ADESIVOS = "criacao_mural:adesivos";
/** Adicionar, tirar e ordenar as fotos de referência. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_REFERENCIAS = "criacao_mural:referencias";
/** Mudar cores e fontes da coleção e da subcoleção. Exige também editar o Planejamento de Produto ou o Desenvolvimento. */
export const CHAVE_APARENCIA = "criacao_mural:aparencia";

/** As 6 opções, na ordem em que o editor de permissões as mostra (sem a página `CHAVE_MURAL`). */
export const CHAVES_OPCOES_MURAL: readonly string[] = [
  CHAVE_MOVER,
  CHAVE_APROVAR_TROCA,
  CHAVE_VAGAS,
  CHAVE_ADESIVOS,
  CHAVE_REFERENCIAS,
  CHAVE_APARENCIA,
];
