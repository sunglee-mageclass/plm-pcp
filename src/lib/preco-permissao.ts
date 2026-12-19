// Permissão PRÓPRIA do preço de venda (varejo) e do preço de atacado — INDEPENDENTE de custos.
// VER (Leitor) = só na tela (leitura não trancada no banco, D1 A). EDITAR (Editor) = trancado no banco (fn_modelo_preco_venda_gate).
// ⚠️ ORTOGONALIDADE TOTAL: estes helpers leem SÓ as chaves de preço (via canView/canEdit). Não consultam nenhuma regra
// de custo: exibir preço depende SÓ das chaves de preço; exibir custo continua dependendo SÓ das chaves de custo.
// Nenhum ponto condiciona preço a custo nem custo a preço. (O teste anti-drift lê este arquivo e recusa menções a custos.)
// ADMIN/TENANT_ADMIN NÃO FURAM estas 2 chaves (ehPaginaSemBypassAdmin em useAuth; no banco _pode_editar_preco): só o super admin passa direto,
// os demais precisam da permissão concedida pelo super admin (mesma regra da Integração e do Exportar dados).

import { CHAVE_FECHAR_LACRADO } from "@/lib/lacrado";

// UMA chave por preço: Leitor (pode_ver) = VER, Editor (pode_edit) = EDITAR (o Editor inclui ver). Não há chave `ver_*` separada.
/** Preço de venda (varejo): canView = VER (só tela); canEdit = EDITAR (tranca no banco). */
export const CHAVE_EDITAR_PRECO_VAREJO = "criacao_planejamento:preco_venda" as const;
/** Preço de atacado: canView = VER (só tela); canEdit = EDITAR (tranca no banco, ramo novo do gatilho). */
export const CHAVE_EDITAR_PRECO_ATACADO = "criacao_planejamento:preco_atacado" as const;

export function podeVerPrecoVarejo(canView: (k: string) => boolean): boolean {
  return canView(CHAVE_EDITAR_PRECO_VAREJO);
}
export function podeVerPrecoAtacado(canView: (k: string) => boolean): boolean {
  return canView(CHAVE_EDITAR_PRECO_ATACADO);
}
export function podeEditarPrecoVarejo(canEdit: (k: string) => boolean): boolean {
  return canEdit(CHAVE_EDITAR_PRECO_VAREJO);
}
export function podeEditarPrecoAtacado(canEdit: (k: string) => boolean): boolean {
  return canEdit(CHAVE_EDITAR_PRECO_ATACADO);
}

/** As 2 chaves de preço (varejo, atacado). */
export const CHAVES_PRECO: readonly string[] = [CHAVE_EDITAR_PRECO_VAREJO, CHAVE_EDITAR_PRECO_ATACADO];

/** Fechamento de custo/preço (dez/2026, Task 4): quem pode FECHAR/REABRIR o custo e o preço do card. Mesmo regime das chaves de preço — admin NÃO fura
 *  (`ehPaginaSemBypassAdmin` em useAuth; no banco `_pode_editar_preco`) e a delegação é "não dá o que não tem" (`_exige_delegacao_preco` cobre as 2). */
export const CHAVE_FECHAR_CUSTO = "criacao_planejamento:fechar_custo" as const;
export const CHAVE_FECHAR_PRECO = "criacao_planejamento:fechar_preco" as const;
/** Lacrado (dez/2026): a 3ª chave de fechamento — `criacao_planejamento:fechar_lacrado`, "Fechar/reabrir lacrado" (a mesma para fechar e reabrir; chave em `@/lib/lacrado`).
 *  Mesmo regime das outras duas: admin NÃO fura, só quem tem EDITAR dela concede. */
export const CHAVES_FECHAMENTO: readonly string[] = [CHAVE_FECHAR_CUSTO, CHAVE_FECHAR_PRECO, CHAVE_FECHAR_LACRADO];
export const ehChaveFechamento = (chave: string): boolean => CHAVES_FECHAMENTO.includes(chave);

/** Chave que o ADMIN não fura e cuja concessão é condicional a ter EDITAR dela: as 2 de preço E as 2 de fechamento (o editor trata as 4 igual). */
export const ehChavePreco = (chave: string): boolean => CHAVES_PRECO.includes(chave) || CHAVES_FECHAMENTO.includes(chave);

export function podeFecharCusto(canEdit: (k: string) => boolean): boolean {
  return canEdit(CHAVE_FECHAR_CUSTO);
}
export function podeFecharPreco(canEdit: (k: string) => boolean): boolean {
  return canEdit(CHAVE_FECHAR_PRECO);
}
/** Quem pode fechar/reabrir o lacrado do card (super admin passa; admin da loja precisa da chave). O servidor confere de novo. */
export function podeFecharLacrado(canEdit: (k: string) => boolean): boolean {
  return canEdit(CHAVE_FECHAR_LACRADO);
}

/** Aviso âmbar da célula travada no editor: preço (texto de sempre) × fechamento (a chave não é "um preço"). */
export function textoDelegacaoTravada(chave: string): string {
  return ehChaveFechamento(chave)
    ? "Só quem tem EDITAR desta permissão (ou o super admin) pode concedê-la, Leitor ou Editor."
    : "Só quem tem EDITAR deste preço (ou o super admin) pode concedê-lo, Leitor ou Editor.";
}

/**
 * Editor de permissões (PermissoesModal/PapelEditor) — DELEGAÇÃO CONDICIONAL ("não dá o que não tem"): TER EDITAR da chave de preço é o que habilita
 * conceder. Quem edita o preço (canEdit da chave) concede Leitor E Editor dela; quem tem SÓ Leitor (ou nada) fica com AS DUAS colunas da linha de preço
 * DESABILITADAS. Super admin passa sempre (canEdit já devolve true). UX apenas: a trava real é do banco (_exige_delegacao_preco → 42501
 * `preco_sem_delegacao`). Chave que não é de preço nunca trava aqui.
 */
export function precoTravadoNoEditor(chave: string, canEdit: (k: string) => boolean): boolean {
  if (!ehChavePreco(chave)) return false;
  return !canEdit(chave);
}

/** Texto PT da recusa 42501 `preco_sem_delegacao: <chave>` (set_user_permissions/salvar_papel): o admin tentou conceder/retirar preço que ele não tem. */
export const TEXTO_PRECO_SEM_DELEGACAO =
  "Você não tem a permissão de preço que tentou conceder ou retirar. Só quem a tem (ou o super admin) pode concedê-la.";
/** `msg` de erro do banco → texto PT quando for a recusa de delegação do preço; senão null. */
export function mensagemPrecoSemDelegacao(msg: string): string | null {
  return msg.startsWith("preco_sem_delegacao:") ? TEXTO_PRECO_SEM_DELEGACAO : null;
}
