/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, revisão final, N6) — UMA função para os DOIS Sheets que gravam o preço junto do Salvar (Produto Acabado: `_preco` de `salvar_produto_acabado_com_preco`;
 * card do Planejamento comprado: `_preco` de `salvar_card_comprado_com_preco`). Puro: zero React, zero Supabase.
 *
 * `true` = este Salvar ESVAZIA o preço fixo de algum canal (`tocar_* = true` com valor `null`). Com o kanban automático, perder o preço pode fazer o card VOLTAR de coluna DEPOIS que o preço grava
 * (o banco fotografa a posição depois do `_preco`), e a posição que a prévia lê é a de antes: ela recusaria o que o banco aceita (regra 12: a prévia nunca recusa o que o banco aceitaria).
 * Então nesse Salvar a prévia NÃO decide e o banco julga.
 */
export type PrecoDoSalvar = {
  tocar_atacado?: boolean;
  preco_atacado_fixo?: number | null;
  tocar_varejo?: boolean;
  preco_varejo_fixo?: number | null;
};

export function precoEsvaziaCanal(preco: PrecoDoSalvar | null | undefined): boolean {
  return !!preco && ((preco.tocar_atacado === true && preco.preco_atacado_fixo == null) || (preco.tocar_varejo === true && preco.preco_varejo_fixo == null));
}
