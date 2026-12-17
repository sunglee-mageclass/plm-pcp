import type { Distribuicao } from "@/lib/distribuicao-produto";

// variante_tecido_id null = cor PLANEJADA (base+apelido) sem variante real ainda (tecido s/ fornecedor)
// variante_artigo_id: artigo REAL da variante (= variantes_tecido.artigo_id), devolvido pela árvore
// (set/2026). Usado só para RECONSTRUIR os substitutos (`PtMaterial.artigo_ids_extra`) ao carregar —
// se ≠ artigo principal do material, aquele artigo vira badge de substituto. Display-only; não é
// gravado (viaja no jsonb da árvore, o servidor não lê esta chave no save).
export type PtVariante = { id?: string; variante_tecido_id: string | null; variante_artigo_id?: string | null; cor_id?: string | null; cor_apelido_id?: string | null; label?: string; cor_nome?: string | null; ordem: number; multiplicador: number;
  grades: Record<string, number>; grade_total: number;
  // Distribuição por produto (spec 2026-09-25, R1/R2): `distribuicao` SÓ no Tecido 1 ({loja_id: {base, grades, manuais}});
  // `atende` SÓ fora do Tecido 1 (NULL = automático pela cor base; array de chaves de cor do T1 = escolhido à mão).
  distribuicao?: Distribuicao; atende?: string[] | null;
  // F1 A2 (dono 06/nov): `oculta` = a cor está OCULTA SÓ neste card (flag POR SLOT em plan_tecido_variantes.oculta; round-trip
  // no save/árvore). Não aparece na lista do card nem entra na união do grupo; "+ adicionar cor" a re-lista. Oculta ⇒ peças zeradas.
  // ausente = false.
  oculta?: boolean;
  // E1 delta da SOBRA (§13.2/§13.7): as 4 colunas de MARCA que o SERVIDOR grava (`plan_tecido_variantes`/`modelo_grades`; vêm da árvore e, no card, do `modelo_grades`):
  // `sobra_confirmada_por/_em` = quem/quando confirmou a sobra pela proporção desta cor; `grade_total_por/_em` = quem/quando colocou o TOTAL. SÓ de TELA: nunca vão ao banco (o servidor
  // as grava por `auth.uid()`; o Salvar as tira do payload — `semMarcasDeSobra`). A marca só vale enquanto total/tamanhos/proporção forem os da BASE lida (`estadoDaCorPt`).
  sobra_confirmada_por?: string | null; sobra_confirmada_em?: string | null; grade_total_por?: string | null; grade_total_em?: string | null;
  // LOSS do tecido (17/dez): metragem ENVIADA à Explosão desta cor quando o card da vaga JÁ foi cortado (`cad_tecido_variantes.metragem_enviada`); NULL/ausente = card não cortado
  // (a necessidade é a do plano, com perda). Inclusive 0 = cor sem linha na Explosão de card cortado (conta 0 — o servidor também). SÓ de tela, como `consumo_cad`: o `_cards` do Salvar (`VarianteSalvar`,
  // objeto explícito) não a leva; o `_arvore` leva a chave no jsonb e o servidor a ignora (lê só as colunas conhecidas, como já faz com `consumo_cad`/`variante_artigo_id`). Quem preenche é o
  // Sheet (`modelosReaisDe`, T5) e a conta é `metrosDaVariante` (calc.ts).
  metragem_enviada?: number | null };
// consumo_cad: MARCADOR de exibição (item 3c) — consumo confirmado no CAD (cad_tecidos.consumo_cad)
// quando venceu; NÃO é gravado no plano (igual aos outros campos só-exibição artigo_nome/unidade…).
// artigo_ids_extra: SUBSTITUTOS do material (set/2026, portado do Desenvolvimento — mesmo tecido de
// fornecedores diferentes / tecidos alternativos "quando o principal acaba"). O `artigo_id` é o
// PRINCIPAL; `artigo_ids_extra` são os artigos alternativos. Como no Dev, é DERIVADO das variantes ao
// carregar (variante cujo `variante_tecido_id` aponta a um artigo ≠ principal) — não é coluna própria;
// sobrevive porque as variantes daquele artigo extra são gravadas normalmente. As variantes do
// material passam a poder pertencer ao principal OU a um substituto (agrupadas por fornecedor na UI).
export type PtMaterial = { id?: string; artigo_id: string | null; artigo_ids_extra?: string[]; artigo_nome?: string | null; unidade_medida?: string | null; rendimento?: number | null; preco_por_metro?: number | null; tipo: "tecido" | "forro"; numero: number; consumo: number; consumo_cad?: number | null; loss_percent: number; ordem: number; variantes: PtVariante[] };
// usar_estoque: flag "Usar estoque existente" APOSENTADO (dono 17/ago/2026) — coluna INERTE, mantida
// só p/ o round-trip do save preservar o valor legado; a UI não expõe mais nem filtra por ela.
// markup_editado: markup PRÓPRIO do modelo (congelado, `modelos.markup_editado`) — sobrepõe o
// markup da LINHA (que no Plan. Tecido vem da COLOCAÇÃO do card, não do modelo; ver engine.ts) na
// formação de preço do slot. Seedado do modelo a cada carga (display-only; NÃO persistido como
// coluna própria — viaja dentro do jsonb da árvore, mas o servidor não lê esta chave).
// referencia_paths: fotos de REFERÊNCIA (anexo, G4/ago2026) do card AINDA SEM modelo (rascunho) —
// dado PRÓPRIO do slot, persistido em `plan_tecido_slots.referencia_paths`. Quando o slot JÁ tem
// modelo_id, a referência mora em `modelos.fotos_referencia` (mesma coluna do Plan. Produto/Dev,
// bucket "modelos") — este campo então é só o que sobrou do rascunho antes de materializar (a RPC
// `_plan_tecido_criar_card_core` migra pra `fotos_referencia` na criação do card).
// tamanho_tipo: "Tamanho em" (Letra/Número) — EDITÁVEL no card (frente Tamanho em, Tarefa 4). Slot COM card: é o
// `modelos.tamanho_tipo` (a árvore devolve o do modelo); o servidor só grava no modelo quando o payload leva
// `tamanho_tipo_tocado: true` (marcado por `marcarTamanhoTocado` só no Salvar — nunca no estado local). Slot SEM card:
// é da vaga (`plan_tecido_slots.tamanho_tipo`, P-119 A) e o card nasce com ele. NULL ⇒ Letra (P-25).
// card_saiu (est #14, L7): marca SÓ DE TELA posta por `limparSlotsOrfaos` quando o card da vaga saiu da coleção (ou foi
// excluído) e a vaga ficou sem card — o servidor ignora a chave. Com materiais, o card mostra o selo âmbar.
// criado_em (D-3, L7): `modelos.created_at` do card (só de tela, vem da semeadura) — desempate da repartição D5 (`ordemD5`).
export type PtSlot = { id?: string; modelo_id: string | null; slot_index?: number; card_saiu?: boolean; criado_em?: string | null; ref?: string | null; nome?: string | null; thumb_path?: string | null; proporcoes?: Record<string, number> | null; custo_simulado?: unknown; custo_terceirizados_previsto?: number | null; custos_adicionais?: { descricao: string; valor: number }[]; preco_venda?: number | null; categoria_id?: string | null; categoria_tecido_id?: string | null; mix_id?: string | null; linha_id?: string | null; markup_editado?: number | null; usar_estoque?: boolean; referencia_paths?: string[]; tamanho_tipo?: "letra" | "numero" | null; status?: "pendente" | "reprovado" | null; materiais: PtMaterial[] };
// status: status da VAGA (sem card); com card = DERIVADO do modelo via ehReprovadoStatus — a coluna da vaga e ignorada (F2 C).
export type PtLinha = { id?: string; linha_id: string | null; categoria_id: string | null; ordem: number; slots: PtSlot[] };
export type PtSub = { id?: string; subcolecao_id: string | null; ordem: number; categorias_tecido?: string[]; linhas: PtLinha[] };
export type PtArvore = { plan_id?: string; colecao_id: string; subcolecoes: PtSub[] };
