/**
 * FONTE ÚNICA DE VERDADE (SSOT) do catálogo de condições do motor de regras do kanban
 * (transição de status no Desenvolvimento).
 *
 * Cada condição é uma checagem BOOLEANA sobre o "projeto inteiro" de um modelo
 * (modelo + CAD + CQ + Serviços). A loja escolhe, por status, quais condições são
 * REQUISITO DE ENTRADA (todas em E/AND). Config guarda as chaves em
 * `tenant_config.kanban_requisitos[status_key]` (coluna PRÓPRIA, separada de
 * `tenant_config.status_kanban` — que só guarda as colunas do board; não é campo aninhado nele).
 *
 * ── COMO ADICIONAR UMA CONDIÇÃO (ou módulo) ──────────────────────────────────
 * 1) Acrescente aqui (key única + label + módulo).
 * 2) Compute a chave na RPC `avaliar_condicoes_kanban` (um branch por chave).
 * 3) O teste anti-drift (kanban-condicoes) FALHA se a RPC não devolver exatamente
 *    as chaves deste catálogo — ele é a rede de segurança contra esquecer o passo 2.
 * Mantenha CLAUDE.md e a memória do projeto em dia ao mexer aqui.
 */

import type { ModuleKey } from "@/hooks/useTenantModules";

export type CondicaoModulo = "planejamento" | "desenvolvimento" | "cad" | "explosao" | "servicos" | "cq" | "direcionamento";

// Seção do Sheet de detalhe (Desenvolvimento) a que a condição pertence — usada para os SELOS
// de completude por seção (que refletem os requisitos configurados pela loja). Bate com o
// `value`/`data-acc` do accordion em ModeloDetailPanel. Condições sem `secao` só valem no kanban.
export type CondicaoSecao = "s1" | "prova" | "s2" | "s-cad" | "s3" | "s3e" | "s4" | "s5" | "s6";

export type Condicao = {
  key: string;
  label: string;
  modulo: CondicaoModulo;
  /** Seção do Sheet a que pertence (p/ o selo de completude). Ausente = só-kanban. */
  secao?: CondicaoSecao;
  /** Dica do que a RPC checa (só documentação; a lógica real mora na RPC). */
  descricao?: string;
  /** ARMADILHA: aviso âmbar exibido na config quando a condição TRAVA em certos cenários (ex.:
   *  requer estrutura opt-in que nem todo modelo tem). Ajuda o admin a não exigir algo que
   *  travaria o card pra sempre. Só apresentação — não afeta a avaliação. */
  aviso?: string;
  /** Módulos da LOJA (`tenant_config.modules`) que a condição exige — TODOS. Com algum desligado a condição "não se aplica"
   *  e conta como SATISFEITA (Modularidade P-254 A): o servidor já devolve `true` no mapa de `avaliar_condicoes_kanban`
   *  (`_avaliar_condicoes_kanban_core` + `_kanban_cond_na`). ESPELHO de `_kanban_cond_modulos()` no SQL — anti-drift em
   *  `tests/integration/mod-3-kanban-colecao.test.ts`. Ausente = vale sempre (ex.: `lancado`, P-252 A). */
  requer?: ModuleKey[];
};

export const MODULOS: { key: CondicaoModulo; label: string }[] = [
  { key: "planejamento", label: "Planejamento" },
  { key: "desenvolvimento", label: "Desenvolvimento" },
  { key: "cad", label: "CAD" },
  { key: "explosao", label: "Explosão" },
  { key: "servicos", label: "Serviços" },
  { key: "cq", label: "Controle de Qualidade" },
  { key: "direcionamento", label: "Direcionamento" },
];

export const CONDICOES: Condicao[] = [
  // ── Planejamento ──────────────────────────────────────────────
  { key: "categoria_definida", label: "Categoria definida", modulo: "planejamento", secao: "s1", descricao: "Tem Categoria escolhida." },
  { key: "subcategoria1_definida", label: "Subcategoria 1 definida", modulo: "planejamento", secao: "s1", descricao: "Tem Subcategoria 1 escolhida." },
  { key: "subcategoria2_definida", label: "Subcategoria 2 definida", modulo: "planejamento", secao: "s1", descricao: "Tem Subcategoria 2 escolhida.", aviso: "Nem toda categoria usa a Subcategoria 2 — exigir aqui trava as que só usam a 1." },
  { key: "estilista_definido", label: "Estilista definido", modulo: "planejamento", secao: "s1", descricao: "Tem Estilista escolhido." },
  { key: "linha_definida", label: "Linha definida", modulo: "planejamento", secao: "s1", descricao: "Tem Linha escolhida (é a Linha que define o markup)." },
  { key: "colecao_preenchida", label: "Coleção preenchida", modulo: "planejamento", secao: "s1", descricao: "Tem Coleção (escolhida no OTB ou digitada)." },
  { key: "subcolecao_preenchida", label: "Subcoleção preenchida", modulo: "planejamento", secao: "s1", descricao: "Tem Subcoleção preenchida." },
  { key: "lancamento_semana_preenchido", label: "Lançamento preenchido", modulo: "planejamento", secao: "s1", descricao: "Tem Lançamento escolhido." },
  { key: "mes_definido", label: "Mês definido", modulo: "planejamento", secao: "s1", descricao: "Tem Mês de Planejamento escolhido." },
  { key: "ano_definido", label: "Ano definido", modulo: "planejamento", secao: "s1", descricao: "Tem Ano escolhido." },
  { key: "ncm_preenchido", label: "NCM preenchido", modulo: "planejamento", secao: "s1", descricao: "Tem NCM do produto preenchido." },
  { key: "titulo_pagina_preenchido", label: "Título para a página preenchido", modulo: "planejamento", secao: "s1", descricao: "Verifica se há valor próprio preenchido no campo Título para a página (valor automático ou herdado não conta)." },
  { key: "keywords_preenchidas", label: "Keywords (SEO) preenchidas", modulo: "planejamento", secao: "s1", descricao: "Verifica se há Keywords (SEO) próprias preenchidas no produto (padrão herdado da loja não conta)." },
  { key: "descricao_produto_preenchida", label: "Descrição do produto preenchida", modulo: "planejamento", secao: "s1", descricao: "Tem Descrição do produto preenchida." },
  { key: "peso_preenchido", label: "Peso preenchido", modulo: "planejamento", secao: "s1", descricao: "Tem Peso (kg) maior que zero." },
  { key: "dimensoes_preenchidas", label: "Dimensões preenchidas (C × L × A)", modulo: "planejamento", secao: "s1", descricao: "Tem Comprimento, Largura e Altura (cm) maiores que zero." },
  { key: "lacrado_fechado", label: "Produto fechado (Lacrado)", modulo: "planejamento", secao: "s1", descricao: "O produto está fechado (Lacrado)." },
  { key: "fornecedor_definido", label: "Fornecedor definido", modulo: "planejamento", descricao: "Tem fornecedor vinculado (no Tecido 1 para produto interno, ou no cadastro do Produto Acabado/Importado para comprados)." },
  { key: "ref_preenchida", label: "REF preenchida", modulo: "planejamento", descricao: "Tem REF preenchida." },
  { key: "skus_gerados", label: "SKUs gerados (≥ 1)", modulo: "planejamento", descricao: "Tem ao menos um SKU gerado no produto." },
  { key: "tecido_planejado", label: "Tecido planejado (≥ 1)", modulo: "planejamento", descricao: "Tem ao menos 1 tecido no Tecido Planejado.", aviso: "Produto Acabado e Importado não têm tecido — conta como não se aplica." },
  { key: "ordem_criacao_enviada", label: "Ordem de Criação enviada", modulo: "planejamento", descricao: "A Ordem de Criação foi enviada (o modelo passou para o Desenvolvimento)." },
  { key: "preco_venda_preenchido", label: "Preço para venda preenchido", modulo: "planejamento", descricao: "Tem Preço para venda maior que zero." },
  { key: "preco_atacado_preenchido", label: "Preço de atacado preenchido", modulo: "planejamento", secao: "s5", descricao: "Tem Preço de atacado maior que zero." },
  { key: "preco_anterior_preenchido", label: "Preço anterior preenchido", modulo: "planejamento", secao: "s5", descricao: "Verifica se há Preço anterior próprio preenchido maior que zero (valor automático ou herdado não conta)." },
  { key: "custo_fechado", label: "Custo fechado", modulo: "planejamento", secao: "s5", descricao: "O custo do produto foi fechado em Preço e Custos." },
  { key: "preco_varejo_fechado", label: "Preço varejo fechado", modulo: "planejamento", secao: "s5", descricao: "O preço de varejo foi fechado em Preço e Custos." },
  { key: "preco_atacado_fechado", label: "Preço atacado fechado", modulo: "planejamento", secao: "s5", descricao: "O preço de atacado foi fechado em Preço e Custos." },
  { key: "data_lancamento_preenchida", label: "Data de Lançamento (planejada) preenchida", modulo: "planejamento", descricao: "Tem Data de Lançamento (planejada) preenchida." },
  { key: "data_lancamento_real_preenchida", label: "Data de Lançamento Real preenchida", modulo: "planejamento", descricao: "Tem Data de Lançamento Real preenchida." },
  { key: "lancado", label: "Lançado", modulo: "planejamento", descricao: "O modelo foi lançado (botão-foguete no Planejamento).", aviso: "Lançar move o card para a coluna final 'Lançado' — não use como requisito de entrada de outra coluna." },
  // A key `servico_aprovado` (histórica) É a APROVAÇÃO DE CUSTO/mão de obra, feita no card
  // do Planejamento (modelos.custo_terceirizados_aprovado). Módulo Planejamento; key mantida.
  // Aparece na §8 Custos do Sheet (badge de mão de obra). Ver as variantes servico_mo_* abaixo.
  { key: "servico_aprovado", label: "Aprovação de custo — aprovada", modulo: "planejamento", secao: "s5", descricao: "Toda a mão de obra foi aprovada (nenhuma pendente ou reprovada).", aviso: "Modelo sem mão de obra conta como liberado. Revenda não tem MO — sempre satisfaz." },
  { key: "servico_mo_decidido", label: "Aprovação de custo — decidida", modulo: "planejamento", secao: "s5", descricao: "Toda a mão de obra foi decidida — nenhuma pendente.", aviso: "Uma linha reprovada já conta como decidida (diferente de 'aprovada')." },
  { key: "servico_mo_preenchido", label: "Aprovação de custo — valor preenchido", modulo: "planejamento", secao: "s5", descricao: "Tem ao menos uma mão de obra com valor lançado.", aviso: "Só verifica se há valor — não garante que foi aprovada." },
  // R9 (P-310 A + P-319 A): Peça Teste — sem `secao` (o selo do Sheet vem de CONDICOES_SECAO_SHEET), sem `requer` (vale em
  // qualquer loja; não exige módulo) e FORA de REVENDA_COND_NA (Ruling 13: comprado sem serviço que exige = cumprido). Espelho
  // TS da RPC: `pecaTesteAprovadaModelo` em src/lib/peca-teste.ts (anti-drift SQL × TS em tests/integration/urgc-r9-kanban.test.ts).
  { key: "peca_teste_aprovada", label: "Peça teste aprovada", modulo: "planejamento", descricao: "Todo serviço da mão de obra cujo tipo exige peça teste tem a M.O. aprovada E a peça teste aprovada.", aviso: "Modelo sem serviço que exige peça teste conta como cumprido." },

  // ── Desenvolvimento ───────────────────────────────────────────
  { key: "modelista_definido", label: "Modelista definido", modulo: "desenvolvimento", secao: "s1", descricao: "Tem Modelista escolhido." },
  { key: "molde_preenchido", label: "Molde preenchido", modulo: "desenvolvimento", secao: "s1", descricao: "Tem Molde preenchido na seção Modelista.", aviso: "Produto Acabado e Importado não têm Molde — conta como não se aplica." },
  { key: "piloteiro_definido", label: "Piloteiro definido (≥ 1)", modulo: "desenvolvimento", secao: "s1", descricao: "Tem ao menos um Piloteiro escolhido." },
  { key: "data_desenho_tecnico", label: "Data do Desenho Técnico preenchida", modulo: "desenvolvimento", secao: "s1", descricao: "Tem Data do Desenho Técnico preenchida." },
  { key: "data_aprovacao", label: "Data de Aprovação preenchida", modulo: "desenvolvimento", secao: "s1", descricao: "Tem Data de Aprovação preenchida." },
  { key: "grade_preenchida", label: "Grade preenchida", modulo: "desenvolvimento", secao: "s4", descricao: "A grade tem quantidade (soma das peças maior que zero)." },
  { key: "grade_todas_variantes", label: "Grade preenchida (todas as variantes)", modulo: "desenvolvimento", secao: "s4", descricao: "Todas as cores do tecido principal têm grade preenchida.", aviso: "Conta só as cores do tecido principal — mais exigente que 'Grade preenchida'." },
  { key: "tecido_com_variante", label: "Tecido com variante (≥ 1)", modulo: "desenvolvimento", secao: "s2", descricao: "Tem ao menos um tecido com uma cor escolhida." },
  { key: "aviamento_definido", label: "Aviamento definido (≥ 1)", modulo: "desenvolvimento", secao: "s3", descricao: "Tem ao menos um aviamento no modelo." },
  { key: "insumo_definido", label: "Insumo definido (≥ 1)", modulo: "desenvolvimento", secao: "s3e", descricao: "Tem ao menos um insumo definido no modelo." },
  // Anexos (§9 do Sheet) — sub-seleções: a loja escolhe QUAIS anexos são exigidos.
  { key: "anexo_croqui", label: "Anexo: Croqui", modulo: "desenvolvimento", secao: "s6", descricao: "Tem o Croqui anexado." },
  { key: "desenho_tecnico_anexado", label: "Anexo: Desenho Técnico", modulo: "desenvolvimento", secao: "s6", descricao: "Tem o Desenho Técnico anexado." },
  { key: "anexo_modelo", label: "Anexo: Foto do Modelo", modulo: "desenvolvimento", secao: "s6", descricao: "Tem ao menos uma Foto do Modelo anexada." },
  { key: "fotos_referencia_anexadas", label: "Anexo: Fotos de referência", modulo: "desenvolvimento", secao: "s6", descricao: "Tem ao menos uma Foto de Referência anexada." },
  { key: "ficha_medida_anexada", label: "Anexo: Ficha de Medida", modulo: "desenvolvimento", secao: "s6", descricao: "Tem a Ficha de Medida anexada." },
  { key: "shooting_feito", label: "Shooting realizado (≥ 1 cor)", modulo: "desenvolvimento", secao: "s6", descricao: "Tem ao menos uma cor marcada como foto feita no Shooting por cor." },
  { key: "enviado_cad", label: "Enviado à Explosão", modulo: "desenvolvimento", descricao: "O modelo foi enviado à Explosão.", aviso: "Produto Acabado e Importado não usam este envio — conta como não se aplica.", requer: ["criacao", "entrada_saida"] },
  // Pós-F (29/dez/2026): ajuste da prova em aberto (fio de comentário sem resolver em "Ajustes na Prova") segura o card. Sem `requer`: a seção mora no
  // Desenvolvimento e vale também para comprado (NÃO está em REVENDA_COND_NA); o SQL é o mesmo predicado do contador da seção (`useProvaAbertosCount`).
  { key: "ajustes_prova_resolvidos", label: "Ajustes resolvidos", modulo: "desenvolvimento", secao: "prova", descricao: "Não há ajuste da prova em aberto. Card sem nenhum comentário também passa.", aviso: "Card com ajuste em aberto fica parado (com o kanban automático, volta) até alguém marcar “Resolver” em Ajustes na Prova. Em card já enviado à Explosão, use “Editar” para liberar a seção. Em produto comprado, a seção pode estar escondida pelo Fluxo de Revenda: com ajuste em aberto, mostre a seção lá para resolver." },

  // ── CAD ───────────────────────────────────────────────────────
  // `cad_confirmado` (semântica "enviado ao corte") foi APOSENTADA (ago/2026, decisão do dono):
  // o marco correto é a seção "4. CAD" do card de Desenvolvimento (accordion `s-cad`,
  // CadTecidosSection) estar PREENCHIDA — não o envio ao corte (isso é responsabilidade de
  // Serviços/CQ downstream). Semântica nova = KEY NOVA (não reaproveitar `cad_confirmado`).
  // Predicado (ver comentário da migration `20260812150000` p/ a investigação completa): a
  // grade planejada É copiada do BOM pro `cad_grades` no MESMO instante que `enviado_cad` vira
  // true (ficaria redundante com aquela condição); os únicos campos que `enviar_modelo_para_cad`
  // deixa ZERADOS até entrada manual são `cad_tecidos.tamanho_folha` e
  // `cad_tecido_variantes.quantidade_folhas`/`metragem_planejada` — exatamente os campos que
  // `CadTecidosSection.tsx` deixa editar. `cad_preenchido` = ≥1 desses > 0.
  { key: "cad_preenchido", label: "CAD (Desenvolvimento) preenchido", modulo: "cad", descricao: "A seção CAD do card tem folhas ou metragem planejada preenchidas.", requer: ["criacao", "entrada_saida"] },

  // ── Explosão ──────────────────────────────────────────────────
  // As duas condições abaixo são a SAÍDA da Explosão (não do CAD) — por isso vivem no módulo
  // próprio "Explosão" no dialog de requisitos: pô-las sob "CAD" engana quem configura.
  // "Saiu da Explosão" (set/2026): o botão "Enviar para PCP" da Explosão setou `cad.enviado_corte`.
  // É o marco DEPOIS de "Enviado à Explosão" (enviado_cad) — o modelo saiu da Explosão rumo aos
  // Serviços. Revenda SATISFAZ ao clicar Enviar para PCP (por isso NÃO entra em REVENDA_COND_NA).
  { key: "enviado_para_pcp", label: "Enviado para PCP", modulo: "explosao", descricao: "O CAD foi enviado ao corte/PCP (saiu da Explosão).", aviso: "Revenda satisfaz ao clicar Enviar para PCP na Explosão.", requer: ["criacao", "entrada_saida"] },
  // Metragem/qtd a separar preenchida na Explosão: tecido (metragem_enviada), aviamento
  // (quantidade_separar) OU etiqueta/insumo (cad_etiquetas.quantidade_enviar). ≥1 > 0.
  { key: "separar_enviar_preenchido", label: "Separar/Enviar preenchido", modulo: "explosao", descricao: "Há metragem (tecido), qtd a separar (aviamento) ou qtd a enviar (etiqueta) preenchida na Explosão.", requer: ["criacao", "entrada_saida"] },

  // ── Serviços ──────────────────────────────────────────────────
  { key: "servico_finalizado", label: "Serviços finalizados", modulo: "servicos", descricao: "Todos os serviços foram finalizados (entregues, com quantidade recebida ou defeito).", aviso: "Modelo sem serviço nunca satisfaz — use só depois do envio ao corte/Serviços.", requer: ["producao"] },
  // Grade Cortada (ago/2026): bloco-fonte de confecção (PL/Oficina, destrinchado) reportou
  // CORTADA > 0 em alguma célula do grade_detalhe. Opt-in: só faz sentido pra loja que usa a
  // quantidade detalhada por tamanho×variante — modelo sem bloco-fonte nunca satisfaz.
  { key: "grade_cortada_lancada", label: "Grade Cortada lançada", modulo: "servicos", descricao: "A confecção lançou quantidade cortada na grade.", aviso: "Só para quem usa quantidade detalhada por tamanho×cor — modelo sem grade detalhada nunca satisfaz.", requer: ["producao"] },

  // ── Controle de Qualidade ─────────────────────────────────────
  { key: "cq_confirmado", label: "CQ (Pré) confirmado", modulo: "cq", descricao: "O CQ Pré (até a costura) foi confirmado.", requer: ["producao"] },
  { key: "cq_pos_confirmado", label: "CQ Pós confirmado", modulo: "cq", descricao: "O CQ Pós (acabamento) foi confirmado.", aviso: "Modelo sem pós-costura nunca confirma o Pós — prefira 'CQ liberado (Pré + Pós)'.", requer: ["producao"] },
  // Espelha o gate único `cqLiberado()` (src/lib/cq-status.ts) já usado por Direcionamento/
  // Lançar/Lançamentos: Pré confirmado E (só se há serviço pós-costura ATIVO) Pós confirmado.
  // Preferir esta condição a `cq_pos_confirmado` sozinha — aquela nunca libera modelo sem
  // pós-costura (status_pos fica 'pendente' pra sempre nesse caso).
  { key: "cq_liberado", label: "CQ liberado (Pré + Pós)", modulo: "cq", descricao: "CQ Pré confirmado e, se houver acabamento, o Pós também. É o CQ seguro — não trava quem não tem acabamento.", requer: ["producao"] },

  // ── Direcionamento ────────────────────────────────────────────
  // Label alinhado ao badge "Separado"/toast "Direcionamento confirmado — Separado" da tela
  // (expedicao.direcionamento.$modeloId.tsx) — key `direcionamento_feito` MANTIDA, só rótulo.
  { key: "direcionamento_feito", label: "Direcionamento — separado", modulo: "direcionamento", descricao: "O Direcionamento foi confirmado — a peça foi separada por loja.", requer: ["producao"] },
];

/** Condições que alimentam o selo de uma seção do Sheet (mapa secao → condições). */
export const CONDICOES_POR_SECAO = CONDICOES.reduce((acc, c) => {
  if (c.secao) (acc[c.secao] ??= []).push(c);
  return acc;
}, {} as Record<string, Condicao[]>);

export const CONDICAO_KEYS = CONDICOES.map((c) => c.key);
export const CONDICAO_BY_KEY = new Map(CONDICOES.map((c) => [c.key, c]));

/** Requisitos satisfeitos? (todos em E). `satisfeitas` = mapa {key: bool} da RPC. */
export function requisitosOk(requisitos: string[] | undefined, satisfeitas: Record<string, boolean>): {
  ok: boolean;
  faltando: Condicao[];
} {
  const reqs = requisitos ?? [];
  const faltando = reqs.filter((k) => !satisfeitas[k]).map((k) => CONDICAO_BY_KEY.get(k)).filter(Boolean) as Condicao[];
  return { ok: faltando.length === 0, faltando };
}

/**
 * CASCATA de requisitos (set/2026) — para ENTRAR numa etapa, o card precisa cumprir os
 * requisitos de todas as etapas ANTERIORES (na ordem do board) + os próprios da etapa. Assim
 * o card não pula da etapa 1 pra 5 sem passar por 2/3/4.
 *
 * `requisitosEfetivos(statusKey, ordemColunas, requisitosPorStatus, excecoesPorStatus?)` =
 * UNIÃO (dedup) dos requisitos PRÓPRIOS de todas as colunas da posição 0 até a de `statusKey`
 * (inclusive), MENOS as exceções configuradas na etapa `statusKey` (herdados que o admin
 * desligou ali, com alerta). `statusKey` fora de `ordemColunas` → só o próprio (fallback seguro).
 *
 * A config guarda por etapa APENAS os requisitos próprios (incremental) — a herança é computada
 * aqui, então reordenar colunas recalcula sozinho e não há duplicação de dados.
 */
export function requisitosEfetivos(
  statusKey: string,
  ordemColunas: string[],
  requisitosPorStatus: Record<string, string[]> | undefined,
  excecoesPorStatus?: Record<string, string[]>,
): string[] {
  const reqs = requisitosPorStatus ?? {};
  const idx = ordemColunas.indexOf(statusKey);
  // Fora da ordem conhecida: só os próprios daquele status (não dá pra herdar sem posição).
  if (idx < 0) return [...new Set(reqs[statusKey] ?? [])];
  const acc = new Set<string>();
  for (let i = 0; i <= idx; i++) {
    for (const k of reqs[ordemColunas[i]] ?? []) acc.add(k);
  }
  // Exceções: herdados que o admin desligou NESTA etapa (nunca removem da etapa de origem —
  // valem só como "ignorar aqui"). Só faz sentido subtrair o que NÃO é próprio desta etapa,
  // mas subtrair direto é seguro: se fosse próprio, o admin o desmarcaria como próprio, não como exceção.
  const exc = excecoesPorStatus?.[statusKey] ?? [];
  const propriosDaEtapa = new Set(reqs[statusKey] ?? []);
  for (const k of exc) if (!propriosDaEtapa.has(k)) acc.delete(k);
  return [...acc];
}

/**
 * Requisitos HERDADOS de uma etapa (os que vêm das etapas anteriores, não os próprios) — usado
 * pela UI de config pra mostrar quais requisitos são herdados (marcados com selo de origem) vs
 * próprios (editáveis). Devolve `{key, origem}` onde `origem` = a 1ª etapa (na ordem) que exige a key.
 */
export function requisitosHerdados(
  statusKey: string,
  ordemColunas: string[],
  requisitosPorStatus: Record<string, string[]> | undefined,
): { key: string; origem: string }[] {
  const reqs = requisitosPorStatus ?? {};
  const idx = ordemColunas.indexOf(statusKey);
  if (idx <= 0) return [];
  const propriosDaEtapa = new Set(reqs[statusKey] ?? []);
  const vistos = new Map<string, string>(); // key → 1ª etapa que a exige
  for (let i = 0; i < idx; i++) {
    for (const k of reqs[ordemColunas[i]] ?? []) if (!vistos.has(k)) vistos.set(k, ordemColunas[i]);
  }
  // Herdado = veio de etapa anterior E não é próprio desta etapa (se for próprio, conta como próprio).
  return [...vistos.entries()].filter(([k]) => !propriosDaEtapa.has(k)).map(([key, origem]) => ({ key, origem }));
}

/**
 * REGRESSÃO automática (Fase 2, set/2026) — dado o status ATUAL do card, a ordem do board, os
 * requisitos por coluna (+ exceções) e o mapa de condições satisfeitas, devolve a coluna-ALVO
 * para onde o card deve VOLTAR se um requisito de etapa anterior deixou de ser cumprido:
 * a PRIMEIRA coluna (na ordem) cujos requisitos EFETIVOS (cascata) incluem alguma condição não
 * satisfeita. Só regride se o card está À FRENTE dessa coluna — senão devolve null (nada a fazer).
 *
 * ⚠️ ESSA lógica é ESPELHADA MANUALMENTE em SQL em `_kanban_regredir_modelo` (migration
 * 20260906120000) — o trigger no banco faz o move real no evento. Este helper é o SSOT
 * testável em TS (`tests/unit/kanban-regressao.test.ts`); o espelho SQL é validado por teste
 * transacional no banco (não roda no Vitest). Ao mudar QUALQUER um dos dois, atualize o outro
 * e re-rode os dois testes — não há trava automática de drift SQL↔TS.
 */
export function colunaRegressaoAlvo(
  statusAtual: string,
  ordemColunas: string[],
  requisitosPorStatus: Record<string, string[]> | undefined,
  satisfeitas: Record<string, boolean>,
  excecoesPorStatus?: Record<string, string[]>,
): string | null {
  const curIdx = ordemColunas.indexOf(statusAtual);
  if (curIdx < 0) return null; // status fora do board conhecido → não mexe
  for (let i = 0; i < ordemColunas.length; i++) {
    const efetivos = requisitosEfetivos(ordemColunas[i], ordemColunas, requisitosPorStatus, excecoesPorStatus);
    const falha = efetivos.some((k) => !satisfeitas[k]);
    if (falha) {
      // primeira coluna que falha = alvo; só regride se o card está à frente dela
      return curIdx > i ? ordemColunas[i] : null;
    }
  }
  return null;
}

/**
 * Fluxo de Revenda / Comprados (PA = revenda e PI = importado) — condições ESTRUTURALMENTE
 * inexistentes para produtos comprados (`origem IN ('revenda', 'importado')`): não passam por
 * tecido, CAD de tecido, grade por variante do Tecido 1, grade cortada de confecção nem Molde.
 *
 * ESPELHO EXATO de `public._kanban_cond_na_comprado()` no SQL (anti-drift em
 * `tests/integration/requisitos-pa-pi.test.ts`):
 * - Na UI (`RequisitosStatusDialog`), ficam esmaecidas com o selo `"não se aplica"` e não togglam.
 * - No servidor (`_avaliar_condicoes_kanban_core`), quando `origem IN ('revenda', 'importado')`,
 *   todas essas chaves retornam `true` ("não se aplica" = cumprido automaticamente, mesmo padrão
 *   de `_kanban_cond_na(tenant)` para módulos desligados).
 */
export const REVENDA_COND_NA: string[] = [
  "tecido_planejado",
  "tecido_com_variante",
  "grade_todas_variantes",
  "cad_preenchido",
  "enviado_cad",
  // `servico_finalizado` NÃO entra mais: com o fluxo set/2026 o comprado passa por Serviços
  // (a troca de etiqueta é um bloco `producao_terceirizados`), então PODE satisfazê-la.
  "grade_cortada_lancada",
  "molde_preenchido",
];

/**
 * Condições do catálogo que NÃO SE APLICAM à loja por falta de módulo (Modularidade P-254 A, 8a) — `requer` com algum módulo
 * DESLIGADO. Devolve `chave → módulos que faltam` (só as que têm falta). ESPELHO de `_kanban_cond_na(loja)` no SQL: ali a
 * condição vira `true` no mapa de `avaliar_condicoes_kanban` (derivação, cascata, arraste, "faltando" e prévia leem esse mapa,
 * então NENHUM consumidor do mapa precisa filtrar de novo); aqui o resultado serve só à CONFIG (esmaecer a condição no diálogo de
 * requisitos). Mesma regra do SQL `_tenant_modulo_ligado`: só `false` explícito desliga (chave ausente = padrão, ligado para
 * Criação/Entrada e Saída/Produção). `modules` = o mapa de `useTenantModules()` (nunca o do super admin: não há atalho aqui,
 * como no SQL — M2). Anti-drift: `tests/integration/mod-4-kanban-front.test.ts`.
 */
export function condicoesForaDoModulo(
  modules: Partial<Record<ModuleKey, boolean>> | null | undefined,
): Map<string, ModuleKey[]> {
  const out = new Map<string, ModuleKey[]>();
  for (const c of CONDICOES) {
    const faltam = (c.requer ?? []).filter((m) => modules?.[m] === false);
    if (faltam.length > 0) out.set(c.key, faltam);
  }
  return out;
}
