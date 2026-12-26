/**
 * CORVO (Fase 1) — para onde o corvo leva o usuário em cada condição do catálogo (desenho §5.4; plano T1).
 *
 * PURO (zero React, zero Supabase). Tabela condição → alvo conferida na T0 (`t0-baseline.md`, seção (c); 37/37 chaves do catálogo):
 *   • `campo`  — um campo da seção do Sheet (marcado no DOM com `data-corvo-alvo="<alvo>"`; fallback = o `data-secao` da seção);
 *   • `secao`  — a seção inteira (BOM, Peça Teste, CAD…; vai ao `data-secao`);
 *   • `botao`  — um botão do Sheet (`data-corvo-alvo`): os 2 do rodapé (`enviar_ordem`/`enviar_explosao`) não têm seção;
 *   • `outra_tela` — a condição é cumprida em OUTRA tela (Explosão, Serviços, Expedição, Direcionamento): a rota leva o id do MODELO
 *     (a Explosão é só a LISTA — D8: a rota não tem `$modeloId`);
 *   • `texto`  — sem alvo navegável (chave desconhecida: o corvo só diz o que falta).
 * `secao` = o INVERSO de `CONDICOES_SECAO_SHEET` ∪ `CONDICOES_SECAO_BOM` (`selos-secoes.ts`/`selos-bom.ts`); o teste anti-drift
 * (`tests/unit/corvo-alvos.test.ts`) quebra se uma condição nova ficar sem alvo ou se um mapa de seção mudar sem este.
 * As pseudo-chaves de pendência (`__sheet_plan`/`__sheet_dev`/`__sheet_compartilhado`) NÃO têm alvo próprio: o alvo das pendências
 * do Enviar à Explosão vem da `PendenciaEnvio.secao`/do botão (T2).
 */
import type { SecaoSheetKey } from "@/components/planejamento/planejamento-detail/ficha/selos-secoes";

export type AlvoCorvo =
  | { tipo: "campo" | "secao" | "botao"; secao: SecaoSheetKey | null; alvo: string }
  | { tipo: "outra_tela"; tela: string; rota: (modeloId: string) => string }
  | { tipo: "texto" };

type AlvoNoSheet = Extract<AlvoCorvo, { alvo: string }>;

function noSheet(tipo: AlvoNoSheet["tipo"], secao: SecaoSheetKey | null, chaves: readonly string[]): [string, AlvoCorvo][] {
  return chaves.map((k) => [k, { tipo, secao, alvo: k }]);
}

function outraTela(tela: string, rota: (modeloId: string) => string, chaves: readonly string[]): [string, AlvoCorvo][] {
  return chaves.map((k) => [k, { tipo: "outra_tela", tela, rota }]);
}

export const ALVO_DA_CONDICAO: Record<string, AlvoCorvo> = Object.fromEntries([
  // 1. Informações Gerais (a Coleção/Linha moram dentro da seção 1 desde 11/dez)
  ...noSheet("campo", "info", [
    "categoria_definida", "subcategoria1_definida", "subcategoria2_definida", "estilista_definido", "linha_definida", "colecao_preenchida",
    "subcolecao_preenchida", "lancamento_semana_preenchido", "mes_definido", "ano_definido",
    "ncm_preenchido", "titulo_pagina_preenchido", "keywords_preenchidas", "descricao_produto_preenchida",
    "peso_preenchido", "dimensoes_preenchidas",
  ]),
  ...noSheet("botao", "info", ["lacrado_fechado"]),
  // Desenvolvimento (Equipe/cronograma), Modelista e Códigos
  ...noSheet("campo", "desenvolvimento", ["piloteiro_definido", "data_desenho_tecnico", "data_aprovacao"]),
  ...noSheet("campo", "modelista", ["modelista_definido", "molde_preenchido"]),
  ...noSheet("campo", "codigos", ["ref_preenchida"]),
  ...noSheet("secao", "codigos", ["skus_gerados"]),
  // BOM (seções inteiras)
  ...noSheet("secao", "tecidos", ["tecido_planejado", "tecido_com_variante"]),
  ...noSheet("secao", "aviamentos", ["aviamento_definido"]),
  ...noSheet("secao", "insumos", ["insumo_definido"]),
  ...noSheet("secao", "grade", ["grade_preenchida", "grade_todas_variantes"]), // comprado → `grade_revenda` (alvoDaCondicao)
  ...noSheet("secao", "cad", ["cad_preenchido"]),
  ...noSheet("secao", "peca_teste", ["peca_teste_aprovada"]),
  // Anexos & Shooting
  ...noSheet("campo", "anexos", ["anexo_croqui", "desenho_tecnico_anexado", "anexo_modelo", "fotos_referencia_anexadas", "ficha_medida_anexada", "shooting_feito"]),
  // Preço e Custos (a M.O. e o fechamento moram aqui)
  ...noSheet("campo", "preco", ["preco_venda_preenchido", "preco_atacado_preenchido", "preco_anterior_preenchido", "servico_mo_preenchido"]),
  ...noSheet("botao", "preco", ["custo_fechado", "preco_varejo_fechado", "preco_atacado_fechado", "servico_aprovado", "servico_mo_decidido"]),
  // Lançamento (o botão "Lançar" mora na seção, mas `lancado` está fora dos mapas de selo)
  ...noSheet("campo", "lancamento", ["data_lancamento_preenchida", "data_lancamento_real_preenchida"]),
  ...noSheet("botao", "lancamento", ["lancado"]),
  // Fornecedor: no interno vem do Tecido 1; no comprado, do cadastro do Produto Acabado/Importado (orientação por texto)
  ["fornecedor_definido", { tipo: "texto" }],
  // Botões do rodapé: sem seção; o `alvo` é o nome do botão, não a chave da condição
  ["ordem_criacao_enviada", { tipo: "botao", secao: null, alvo: "enviar_ordem" }],
  ["enviado_cad", { tipo: "botao", secao: null, alvo: "enviar_explosao" }],
  // Outras telas
  ...outraTela("Explosão", () => "/entrada-saida/explosao", ["enviado_para_pcp", "separar_enviar_preenchido"]),
  ...outraTela("Serviços", (id) => `/pcp/servicos/${id}`, ["servico_finalizado", "grade_cortada_lancada"]),
  ...outraTela("Expedição", (id) => `/expedicao/cq/${id}`, ["cq_confirmado", "cq_pos_confirmado", "cq_liberado"]),
  ...outraTela("Direcionamento", (id) => `/expedicao/direcionamento/${id}`, ["direcionamento_feito"]),
]);

/**
 * Os 4 campos da Integração (999600) que a loja pode exigir. NÃO são condições do catálogo do kanban (`ALVO_DA_CONDICAO` é espelho 1:1 dele, com anti-drift): ficam num mapa à parte, só dos obrigatórios.
 * REF / SKU leva à seção Códigos (a REF e o "Regerar SKUs" moram nela) e o Preço de custo à seção Preço e Custos. As cores não têm campo no card (interno = cadastro do tecido; comprado = variantes do produto):
 * `texto`, e o rótulo do item já diz onde preencher (`rotuloObrigComOrigem`).
 */
export const ALVO_DOS_OBRIG_DA_INTEGRACAO: Record<string, AlvoCorvo> = Object.fromEntries([
  ...noSheet("secao", "codigos", ["ref_sku_definidos"]),
  ...noSheet("secao", "preco", ["preco_custo_calculado"]),
  ["cor_base_definida", { tipo: "texto" }],
  ["cor_apelido_definida", { tipo: "texto" }],
]);

/**
 * Alvo de uma condição. Desconhecida → `{ tipo: "texto" }`. Com `comprado` (revenda/importado), a grade do produto vive na
 * seção `grade_revenda` (a do interno é `grade`); só isso muda — as outras condições têm o mesmo alvo nas duas origens.
 */
export function alvoDaCondicao(key: string, opts?: { comprado?: boolean }): AlvoCorvo {
  if (Object.prototype.hasOwnProperty.call(ALVO_DOS_OBRIG_DA_INTEGRACAO, key)) return ALVO_DOS_OBRIG_DA_INTEGRACAO[key];
  if (!Object.prototype.hasOwnProperty.call(ALVO_DA_CONDICAO, key)) return { tipo: "texto" };
  const base = ALVO_DA_CONDICAO[key];
  if (opts?.comprado && base.tipo === "secao" && base.secao === "grade") return { ...base, secao: "grade_revenda" };
  return base;
}
