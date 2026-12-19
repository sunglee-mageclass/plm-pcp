/**
 * Auditoria global (Deploy B, Task 2) — a REGRA ÚNICA DE VERBO em casos: a fixture que o banco (`_audit_verbo`, `_audit_critica`) e o site (Task 7: `src/lib/auditoria/verbos.ts`)
 * leem para não se afastarem (anti-drift TS ⇄ SQL). DADOS PUROS: sem import de banco nem de `src`, para a Task 7 poder importar daqui.
 *
 * Contrato (desenho §4.2 + plano D5/D6; migration `20261231610000_auditoria_base`, regra escrita na função `_audit_verbo`):
 *   • `op` = o vocabulário da coluna `acao` do `audit_log`: `criar` | `editar` | `excluir`; mais `salvar` (registro de SEÇÃO, 1 por Salvar). As regras de campo só valem em `editar`:
 *     a ficha do excluído traz `status: {de: 'recebido', para: null}` e NÃO pode virar "desmarcou". Op desconhecida = `null`.
 *   • `dados` = o de→para que o `fn_audit` grava no UPDATE: `{campo: {de, para}}` (booleano como JSON boolean; data/hora como texto ISO; vazio = null).
 *   • Precedência quando mudam VÁRIOS campos de uma vez (a primeira regra que casar ganha): fechamentos (custo, preço varejo, preço atacado, lacrado) → lançamento → envio à Explosão →
 *     mudança de etapa. As CRÍTICAS vêm primeiro de propósito: `_audit_critica(tabela, verbo)` só enxerga o verbo, e um fechamento junto com uma mudança de etapa não pode perder a crítica.
 *   • Sem regra que case = `criou` / `editou` / `excluiu`.
 *   • `critica` = o que `_audit_critica(tabela, verbo)` devolve. Críticas (D5): `estoque_tecido_baixas`, `users`, `user_roles`, `user_permissions`, `papeis`, `papel_permissoes` (qualquer verbo);
 *     `parcelas`/`parcelas_servico` quando paga ou desfaz o pagamento; `modelos` quando fecha/reabre custo, preço varejo, preço atacado ou lacrado.
 */

export type OpAudit = "criar" | "editar" | "excluir" | "salvar";
export type DeAte = { de: unknown; para: unknown };
export type DadosAudit = Record<string, DeAte>;

export interface CasoVerbo {
  /** nome curto do caso (aparece no título do teste) */
  id: string;
  tabela: string;
  op: OpAudit | string;
  dados: DadosAudit | unknown[] | null;
  /** verbo esperado; `null` = a função devolve NULL (op desconhecida) */
  verbo: string | null;
  /** o que `_audit_critica(tabela, verbo)` deve devolver */
  critica: boolean;
}

/** O vocabulário FECHADO de verbos (chaves ASCII, minúsculas). A Task 7 mapeia cada um para o texto da tela. */
export const VERBOS = [
  "criou", "editou", "excluiu", "salvou",
  "enviou_explosao", "voltou_desenvolvimento", "enviou_pcp", "reverteu_corte",
  "lancou", "desfez_lancamento",
  "fechou_custo", "reabriu_custo", "fechou_preco_varejo", "reabriu_preco_varejo", "fechou_preco_atacado", "reabriu_preco_atacado", "fechou_lacrado", "reabriu_lacrado",
  "mudou_etapa", "aprovou", "reprovou", "recebeu", "cancelou", "desmarcou_recebimento", "pagou", "desfez_pagamento",
  "confirmou_cq", "desmarcou_cq", "confirmou_direcionamento", "confirmou_otb", "verificou", "baixou_os",
  "alterou_baixa", "refez_baixa",
  "exportou",
] as const;
/** Verbos gravados direto por uma RPC, NÃO derivados pelo gatilho: não têm caso em `CASOS_VERBO` (o `_audit_verbo` nunca os devolve). `alterou_baixa` e `refez_baixa`: 700000 (baixa ao salvar a Explosão); `exportou`: 650000 (`auditoria_registrar_exportacao`, o Excel da Auditoria). */
export const VERBOS_SO_POR_ACAO: readonly string[] = ["alterou_baixa", "refez_baixa", "exportou"];
export type VerboAudit = (typeof VERBOS)[number];

/** Texto de referência de cada verbo (do desenho §4.2). A Task 7 pode reutilizar; a regra do banco só conhece a CHAVE. */
export const VERBO_ROTULO: Record<VerboAudit, string> = {
  criou: "Criou", editou: "Editou", excluiu: "Excluiu", salvou: "Salvou",
  enviou_explosao: "Enviou à Explosão", voltou_desenvolvimento: "Voltou ao Desenvolvimento", enviou_pcp: "Enviou para PCP", reverteu_corte: "Reverteu o corte",
  lancou: "Lançou", desfez_lancamento: "Desfez o lançamento",
  fechou_custo: "Fechou o custo", reabriu_custo: "Reabriu o custo", fechou_preco_varejo: "Fechou o preço de varejo", reabriu_preco_varejo: "Reabriu o preço de varejo",
  fechou_preco_atacado: "Fechou o preço de atacado", reabriu_preco_atacado: "Reabriu o preço de atacado", fechou_lacrado: "Fechou o lacrado", reabriu_lacrado: "Reabriu o lacrado",
  mudou_etapa: "Mudou a etapa", aprovou: "Aprovou", reprovou: "Reprovou", recebeu: "Recebeu", cancelou: "Cancelou", desmarcou_recebimento: "Desmarcou o recebimento",
  pagou: "Pagou", desfez_pagamento: "Desfez o pagamento", confirmou_cq: "Confirmou o CQ", desmarcou_cq: "Desmarcou o CQ",
  confirmou_direcionamento: "Confirmou o Direcionamento", confirmou_otb: "Confirmou o OTB", verificou: "Verificou", baixou_os: "Baixou a OS",
  alterou_baixa: "Alterou a baixa de estoque", refez_baixa: "Refez a baixa de estoque",
  exportou: "Exportou",
};

/** Tabelas em que QUALQUER verbo é crítico (D5): sem registro, a ação não acontece. */
export const TABELAS_CRITICAS_SEMPRE = ["estoque_tecido_baixas", "users", "user_roles", "user_permissions", "papeis", "papel_permissoes"] as const;

const TS1 = "2026-12-18T10:00:00+00:00";
const TS2 = "2026-12-19T11:30:00+00:00";
const d = (de: unknown, para: unknown): DeAte => ({ de, para });
const caso = (id: string, tabela: string, op: string, dados: CasoVerbo["dados"], verbo: string | null, critica = false): CasoVerbo => ({ id, tabela, op, dados, verbo, critica });

export const CASOS_VERBO: CasoVerbo[] = [
  // ── modelos: Explosão, lançamento, etapa ──
  caso("modelos: enviado_cad não→sim", "modelos", "editar", { enviado_cad: d(false, true) }, "enviou_explosao"),
  caso("modelos: enviado_cad sim→não", "modelos", "editar", { enviado_cad: d(true, false) }, "voltou_desenvolvimento"),
  caso("modelos: enviado_cad vazio→sim", "modelos", "editar", { enviado_cad: d(null, true) }, "enviou_explosao"),
  caso("modelos: lancado não→sim", "modelos", "editar", { lancado: d(false, true) }, "lancou"),
  caso("modelos: lancado sim→não", "modelos", "editar", { lancado: d(true, false) }, "desfez_lancamento"),
  caso("modelos: lancado sim→vazio", "modelos", "editar", { lancado: d(true, null) }, "desfez_lancamento"),
  caso("modelos: status_desenvolvimento muda", "modelos", "editar", { status_desenvolvimento: d("cad", "pcp") }, "mudou_etapa"),
  caso("modelos: status_planejamento muda", "modelos", "editar", { status_planejamento: d("em_planejamento", "planejado") }, "mudou_etapa"),
  caso("modelos: status_etapa_pl muda", "modelos", "editar", { status_etapa_pl: d(null, "costura") }, "mudou_etapa"),
  // ── modelos: fechamentos (críticos) ──
  caso("modelos: custo fechado", "modelos", "editar", { custo_fechado_em: d(null, TS1), custo_fechado_por_nome: d(null, "Ana") }, "fechou_custo", true),
  caso("modelos: custo reaberto", "modelos", "editar", { custo_fechado_em: d(TS1, null) }, "reabriu_custo", true),
  caso("modelos: data do fechamento só trocou (não abre nem fecha)", "modelos", "editar", { custo_fechado_em: d(TS1, TS2) }, "editou"),
  caso("modelos: preço de varejo fechado", "modelos", "editar", { preco_varejo_fechado_em: d(null, TS1) }, "fechou_preco_varejo", true),
  caso("modelos: preço de varejo reaberto", "modelos", "editar", { preco_varejo_fechado_em: d(TS1, null) }, "reabriu_preco_varejo", true),
  caso("modelos: preço de atacado fechado", "modelos", "editar", { preco_atacado_fechado_em: d(null, TS1) }, "fechou_preco_atacado", true),
  caso("modelos: preço de atacado reaberto", "modelos", "editar", { preco_atacado_fechado_em: d(TS1, null) }, "reabriu_preco_atacado", true),
  caso("modelos: lacrado não→sim", "modelos", "editar", { lacrado: d(false, true), lacrado_em: d(null, TS1), lacrado_por_nome: d(null, "Ana") }, "fechou_lacrado", true),
  caso("modelos: lacrado vazio→sim", "modelos", "editar", { lacrado: d(null, true) }, "fechou_lacrado", true),
  caso("modelos: lacrado sim→não", "modelos", "editar", { lacrado: d(true, false), lacrado_em: d(TS1, null) }, "reabriu_lacrado", true),
  // ── modelos: precedência (várias mudanças na mesma gravação) ──
  caso("precedência: fechar custo + mudar etapa = fechou (a crítica não se perde)", "modelos", "editar", { status_desenvolvimento: d("cad", "pcp"), custo_fechado_em: d(null, TS1) }, "fechou_custo", true),
  caso("precedência: fechar lacrado + lançar = fechou_lacrado", "modelos", "editar", { lancado: d(false, true), lacrado: d(false, true) }, "fechou_lacrado", true),
  caso("precedência: reabrir preço atacado + fechar custo = fechou_custo (custo antes de preço)", "modelos", "editar", { preco_atacado_fechado_em: d(TS1, null), custo_fechado_em: d(null, TS1) }, "fechou_custo", true),
  caso("precedência: lançar + enviar à Explosão = lancou", "modelos", "editar", { enviado_cad: d(false, true), lancado: d(false, true) }, "lancou"),
  caso("precedência: enviar à Explosão + mudar etapa = enviou_explosao", "modelos", "editar", { status_desenvolvimento: d("cad", "pcp"), enviado_cad: d(false, true) }, "enviou_explosao"),
  caso("modelos: só o nome muda", "modelos", "editar", { nome: d("A", "B") }, "editou"),
  caso("modelos: criar", "modelos", "criar", null, "criou"),
  caso("modelos: excluir (a ficha tem lacrado e custo fechado, e não vira reabriu)", "modelos", "excluir", { lacrado: d(true, null), custo_fechado_em: d(TS1, null), nome: d("A", null) }, "excluiu"),
  // ── cad / CQ / direcionamento ──
  caso("cad: enviado_corte não→sim", "cad", "editar", { enviado_corte: d(false, true) }, "enviou_pcp"),
  caso("cad: enviado_corte sim→não", "cad", "editar", { enviado_corte: d(true, false) }, "reverteu_corte"),
  caso("cad: direcionamento pendente→separado", "cad", "editar", { direcionamento_status: d("pendente", "separado") }, "confirmou_direcionamento"),
  caso("cad: direcionamento separado→pendente (sem regra)", "cad", "editar", { direcionamento_status: d("separado", "pendente") }, "editou"),
  caso("cad: enviar ao corte + direcionamento = enviou_pcp", "cad", "editar", { direcionamento_status: d("pendente", "separado"), enviado_corte: d(false, true) }, "enviou_pcp"),
  caso("cad: campo `lancado` solto não vale fora de modelos", "cad", "editar", { lancado: d(false, true) }, "editou"),
  caso("controle_qualidade: confirmado_at preenche", "controle_qualidade", "editar", { confirmado_at: d(null, TS1) }, "confirmou_cq"),
  caso("controle_qualidade: confirmado_at limpa", "controle_qualidade", "editar", { confirmado_at: d(TS1, null) }, "desmarcou_cq"),
  caso("controle_qualidade: confirmado_pos_at preenche", "controle_qualidade", "editar", { confirmado_pos_at: d(null, TS1) }, "confirmou_cq"),
  caso("controle_qualidade: confirmado_pos_at limpa", "controle_qualidade", "editar", { confirmado_pos_at: d(TS1, null) }, "desmarcou_cq"),
  caso("controle_qualidade: só o status de texto muda (sem regra)", "controle_qualidade", "editar", { status: d("pendente", "confirmado") }, "editou"),
  // ── aprovação de mão de obra / serviço ──
  caso("modelo_servico_mo: aprovado vazio→sim", "modelo_servico_mo", "editar", { aprovado: d(null, true) }, "aprovou"),
  caso("modelo_servico_mo: aprovado vazio→não", "modelo_servico_mo", "editar", { aprovado: d(null, false) }, "reprovou"),
  caso("modelo_servico_mo: aprovado sim→não", "modelo_servico_mo", "editar", { aprovado: d(true, false) }, "reprovou"),
  caso("modelo_servico_mo: aprovado sim→vazio (volta a pendente, sem regra)", "modelo_servico_mo", "editar", { aprovado: d(true, null) }, "editou"),
  caso("producao_terceirizados: aprovado vazio→sim", "producao_terceirizados", "editar", { aprovado: d(null, true) }, "aprovou"),
  caso("producao_terceirizados: aprovado sim→não", "producao_terceirizados", "editar", { aprovado: d(true, false) }, "reprovou"),
  // ── OCs: status do cabeçalho ──
  ...["ocs_tecido", "ocs_aviamento", "ocs_etiqueta", "ocs_p_acabado", "ocs_importado"].flatMap((t) => [
    caso(`${t}: encomendado→recebido`, t, "editar", { status: d("encomendado", "recebido") }, "recebeu"),
    caso(`${t}: encomendado→cancelado`, t, "editar", { status: d("encomendado", "cancelado") }, "cancelou"),
    caso(`${t}: recebido→encomendado (volta)`, t, "editar", { status: d("recebido", "encomendado") }, "desmarcou_recebimento"),
    caso(`${t}: cancelado→encomendado (sem regra)`, t, "editar", { status: d("cancelado", "encomendado") }, "editou"),
    caso(`${t}: recebido→cancelado (cancelou ganha de desmarcou_recebimento)`, t, "editar", { status: d("recebido", "cancelado") }, "cancelou"),
  ]),
  caso("ocs_tecido: excluir com status na ficha NÃO vira desmarcou", "ocs_tecido", "excluir", { status: d("recebido", null), numero_pedido: d("OC-1", null) }, "excluiu"),
  // ── itens de OC (D6): só o item de produto acabado/importado recebe pelo status ──
  caso("ocs_p_acabado_itens: item encomendado→recebido", "ocs_p_acabado_itens", "editar", { status: d("encomendado", "recebido") }, "recebeu"),
  caso("ocs_importado_itens: item encomendado→recebido", "ocs_importado_itens", "editar", { status: d("encomendado", "recebido") }, "recebeu"),
  caso("ocs_p_acabado_itens: item recebido→encomendado (sem regra)", "ocs_p_acabado_itens", "editar", { status: d("recebido", "encomendado") }, "editou"),
  caso("ocs_tecido_itens: quantidade recebida muda (sem regra: é edição antes de receber)", "ocs_tecido_itens", "editar", { quantidade_recebida: d(0, 10) }, "editou"),
  caso("ocs_tecido_itens: criar", "ocs_tecido_itens", "criar", null, "criou"),
  // ── parcelas (críticas só ao pagar / desfazer) ──
  caso("parcelas: a_pagar→pago", "parcelas", "editar", { status: d("a_pagar", "pago") }, "pagou", true),
  caso("parcelas: pago→a_pagar", "parcelas", "editar", { status: d("pago", "a_pagar") }, "desfez_pagamento", true),
  caso("parcelas: só o vencimento muda (comum)", "parcelas", "editar", { data_vencimento: d("2026-12-30", "2027-01-05") }, "editou"),
  caso("parcelas: excluir uma paga (ficha) não é desfazer", "parcelas", "excluir", { status: d("pago", null) }, "excluiu"),
  caso("parcelas_servico: a_pagar→pago", "parcelas_servico", "editar", { status: d("a_pagar", "pago") }, "pagou", true),
  caso("parcelas_servico: pago→a_pagar", "parcelas_servico", "editar", { status: d("pago", "a_pagar") }, "desfez_pagamento", true),
  caso("parcelas_servico: o valor pago muda (comum)", "parcelas_servico", "editar", { valor_pago: d(10, 12) }, "editou"),
  // ── confirmações ──
  caso("colecoes: rascunho→confirmada (OTB)", "colecoes", "editar", { status: d("rascunho", "confirmada") }, "confirmou_otb"),
  caso("colecoes: confirmada→rascunho (sem regra)", "colecoes", "editar", { status: d("confirmada", "rascunho") }, "editou"),
  caso("lancamentos: verificado não→sim", "lancamentos", "editar", { verificado: d(false, true) }, "verificou"),
  caso("lancamentos: verificado sim→não (sem regra)", "lancamentos", "editar", { verificado: d(true, false) }, "editou"),
  caso("ordens_saida_tecido: baixado não→sim", "ordens_saida_tecido", "editar", { baixado: d(false, true) }, "baixou_os"),
  caso("ordens_saida_aviamento: baixado não→sim", "ordens_saida_aviamento", "editar", { baixado: d(false, true) }, "baixou_os"),
  caso("ordens_saida_tecido: baixado sim→não (sem regra)", "ordens_saida_tecido", "editar", { baixado: d(true, false) }, "editou"),
  // ── críticas por tabela (qualquer verbo) ──
  caso("estoque_tecido_baixas: criar", "estoque_tecido_baixas", "criar", null, "criou", true),
  caso("estoque_tecido_baixas: excluir", "estoque_tecido_baixas", "excluir", { quantidade: d(5, null) }, "excluiu", true),
  caso("users: editar", "users", "editar", { nome: d("A", "B") }, "editou", true),
  caso("users: excluir", "users", "excluir", { nome: d("A", null) }, "excluiu", true),
  caso("user_roles: criar", "user_roles", "criar", null, "criou", true),
  caso("user_permissions: criar", "user_permissions", "criar", null, "criou", true),
  caso("user_permissions: editar", "user_permissions", "editar", { pode_editar: d(false, true) }, "editou", true),
  caso("papeis: editar", "papeis", "editar", { nome: d("A", "B") }, "editou", true),
  caso("papel_permissoes: excluir", "papel_permissoes", "excluir", { pagina: d("x", null) }, "excluiu", true),
  // ── sem regra / bordas ──
  caso("artigos: editar nome (comum)", "artigos", "editar", { nome: d("Malha", "Malha 2") }, "editou"),
  caso("artigos: criar", "artigos", "criar", null, "criou"),
  caso("artigos: excluir", "artigos", "excluir", { nome: d("Malha", null) }, "excluiu"),
  caso("qualquer tabela: registro de seção = salvou", "cad", "salvar", { "Tecido 1 · perda (%)": d(5, 8) }, "salvou"),
  caso("seção de modelos com campo de fechamento no de→para continua salvou", "modelos", "salvar", { custo_fechado_em: d(null, TS1) }, "salvou"),
  caso("editar sem dados = editou", "modelos", "editar", null, "editou"),
  caso("editar com dados que não é objeto = editou", "modelos", "editar", [1, 2], "editou"),
  caso("op desconhecida = nulo", "modelos", "xyz", { lancado: d(false, true) }, null),
];
