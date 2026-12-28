# OTB e Plan. Tecido

> Leia ao mexer em: `/otb`, `/criacao/plan-tecido`, coleções, Poder de Venda, Distribuir por loja, EST.

- **otb** (opt-in): orçamento de coleção antes do Planejamento (`otb.index.tsx`). Coleção é
  entidade dona (`colecoes`/`colecao_semanas`/`modelos.colecao_id`). Hierarquia **coleção → subcoleções
  (`colecao_subcolecoes`) → semanas×qtd** (`colecao_semanas.subcolecao_id`, NULL = modo simples sem
  subcoleção). O card (`ColecaoSheet`) tem Nome de Coleção + blocos de subcoleção (nome + Semanas 1–5 c/ qtd).
  Cada semana pode ter **distribuição por categoria** (`colecao_semana_categorias`, chave por coleção/subcoleção/
  semana/categoria; soma fecha com a qtd da semana — validado na UI e no diálogo "Categorias da semana", botão ao
  lado da qtd). **Confirmar (`otb_confirmar`) só marca `colecoes.status='confirmada'` — NÃO cria nem apaga cards.**
  O plano (qtds nas semanas/categorias) é um **alvo fixo**: após confirmado, o usuário cria/edita/exclui cards
  livremente no Planejamento sem que o OTB se ajuste automaticamente. **O sync bidirecional
  (`fn_otb_sync_semana`/`trg_otb_sync_semana`) e a trava GUC `app.otb_reconciling` foram REMOVIDOS** — o trigger
  não existe mais no banco. RPC `otb_importar_colecoes`. Distribuição por categoria pode ser **parcial**
  (Σcat ≤ total; o **resto** vira cards sem categoria); o `ColecaoSheet` tem um bloco **"Não classificados"**
  (cards sem semana/subcoleção) com **Atribuir** direto → RPC `otb_atribuir_card`.
  **Realizado = contagem viva de cards** via RPC `otb_orcamento` (queryKey `["otb-orcamento"]`): retorna shape
  `{colecoes, subcolecoes, niveis3}` com `{total, realizado, over}` por bucket (coleção/subcoleção/linha-ou-categoria).
  **Divergência**: `realizado > total` no nível da **coleção** → linha vermelha na lista + `sidebar_badges.otb_divergencia`
  (bolinha vermelha no ícone OTB na sidebar); sub-níveis estourados aparecem em âmbar. O hook `useOrcamento()` e o
  componente `OrcamentoTag` (em `src/components/otb/orcamento.tsx`) consomem essa RPC. Para que os contadores se
  mantenham em dia, as mutations de criar/editar/excluir `modelos` no Planejamento invalidam `["otb-orcamento"]`
  em seu `onSuccess`. `modelos.subcolecao` (texto): no Planejamento/
  Desenvolvimento vira **dropdown das subcoleções da coleção** quando OTB ligado (senão texto livre). Preenchimento
  em massa no Planejamento (`BulkEditDialog`). O Planejamento abre **sempre com 5 colunas** (`useGridCols(...,5,true)`
  — não persiste); card mostra coleção→subcoleção→semana→mês/ano.
  **2º fluxo — Por Poder de Venda** (top-down, jul/2026; escolhido num seletor de TIPO no "+ Nova Coleção"):
  `colecoes.tipo ∈ {orcamento,poder_venda}`. **É POR LINHA — SEM categoria/subcategoria** (reestruturado jul/2026,
  `2f25249`). Herda um **"Padrão do mix"** (`mix_padroes`/`mix_padrao_linhas`, VÁRIOS por loja; markup lido do cadastro
  `linhas`, nunca copiado) via `salvar_mix_padrao`. Por linha no padrão: **`num_modelos`** (a **% é DERIVADA** = nº÷Σ das
  normais; NÃO existe mais coluna `pct`), **`a_parte`** (linha "à parte" = 100% sozinha, ex.: Acessórios; as demais somam
  100%), `prof_cor`, `cores`, faixa `preco_min`/`preco_max`. (`mix_padrao_categorias` foi DROPADA.) **Cada linha só 1×
  no padrão** (dropdown esconde as usadas + `salvar_mix_padrao` barra duplicata). Itens em `colecao_pv_itens` (1 por
  **subcoleção×linha**, com prof/cor+cores+preço+**`a_parte`**+`qtd_semanas` jsonb; SEM `categoria_id`/`subcategoria1_id`);
  RPC `salvar_colecao_pv`. Árvore **Subcoleção ▸ Linha × Semana 1–5** (1 mês dos atributos + semanas), tudo EDITÁVEL em
  cima do padrão; **o `num_modelos` do padrão é DISTRIBUÍDO** ÷ nº de subcoleções e repartido nas semanas de cada uma
  (`splitEven`; recalcula ao add/remover subcoleção e trocar semanas); **"à parte" é editável POR LINHA na coleção**
  (`colecao_pv_itens.a_parte`); poder de venda = Σ(preço médio × prof×cor × qtd) POR LINHA; "mix % real vs meta" respeita
  o à-parte. **Data de lançamento é POR SEMANA** (`colecao_subcolecoes.datas_semanas` jsonb {semana:data}; semanas do
  CALENDÁRIO seg–dom derivadas do mês/ano via `date-fns`, editáveis; **bidirecional**: dá pra definir a DATA e o sistema
  retorna a semana (`semanaDaData`); **subcoleção nova nasce SEM semanas** selecionadas; `data_lancamento` single vira fallback). **Confirmar
  = `otb_confirmar_pv`**: bucket=(**subcoleção×linha×semana**), target=SOMA das qtd/semana, mesma reconciliação de cards
  em branco/órfãos (sem trava GUC — removida); cada card nasce com linha/subcoleção/semana + **a data da SUA semana**
  (datas_semanas->>semana), **preço E categoria em branco** (categoria vira decisão do Planejamento).
  Trigger `enforce_pv_itens_tenant` NÃO referencia mais cat/sub. Padrão do mix e editor PV abrem como Sheet
  dentro do `otb.index` (`PadraoMixSheet`/`ColecaoPVSheet`; as rotas `/otb-beta*` foram removidas em jul/2026).
  **Simulador de Uso de OC (`SimulacaoSheet`) — REMOVIDO da UI (jul/2026, Fase C do Plan. Tecido).**
  A capacidade migrou p/ **Plan. Tecido** (`/criacao/plan-tecido`, ver [[project_plan_tecido]] na memória): o Resumo
  já mostra necessidade × estoque × a receber × **coberto por OC** × falta. Removidos: `SimulacaoSheet.tsx`,
  `src/lib/simulacao.ts` (+teste), botão Simular no `otb.index`. **DEFERIDO — rodada 2 destrutiva** (ainda no banco):
  DROP das tabelas `otb_simulacoes/_unidades/_variantes/_linhas/_modelos` e RPCs `salvar/excluir/aplicar_simulacao`.
  ⚠️ `cores` do PV continua editável DIRETO no editor PV (`ColecaoPVSheet`) — a remoção do simulador não quebra isso.
  Front acessa tabelas/RPCs novas com `as any` (types.ts pendente de regen — precisa `supabase login`).

**Distribuição por produto (set/2026, migration `20261006100000`, deploy 26/set):** dialog
**"Distribuir por loja"** no card do Plan. Tecido (`DistribuirPorLojaDialog.tsx`) substitui a
antiga tela `/distribuicao` — grava em `plan_tecido_variantes.distribuicao` (SÓ Tecido 1) por
cor×loja×tamanho; célula calculada = `round(proporção×Base)`, corrigível à mão (vira "manual" até
"↺ voltar ao calculado"); tamanhos mostrados = a grade filtrada pelo lado de `tamanho_tipo`. O
total por cor preenche a quantidade de peças do card; resumo por modelo também aparece no
Direcionamento. Card já **Enviado à Explosão** abre o dialog **SÓ LEITURA**. **A página antiga
`/distribuicao` foi APAGADA do código** (F5b, P-111 A: rota, `src/components/distribuicao/`,
`src/lib/distribuicao.ts` e testes removidos; URL antiga cai no 404) — as tabelas/RPCs antigas
(`distribuicao_tabelas` + `distribuicao_resumo`/`salvar_distribuicao_tabela`/
`excluir_distribuicao_tabela` + `direcionamento_resumo_subcolecao` morta) foram DROPADAS na
parte 2 (`20261010100000_distribuicao_antiga_drop.sql`, produção 29/set 11h07, P-125 A; guarda
`app.confirmo_apagar_distribuicao_antiga='sim'` + recontagem sob LOCK vs backup; inverso recria estrutura
e funções; dados no backup `savepoints/pre-dist-parte2/`) — ver `feedback_aposentar_ocultar_primeiro`. Detalhe: `mapeamento-campos-calculos.md`
§17.5–§17.6.

**Plan. Tecido (release 8, contas certas D):** (1) **vaga COM card** mostra custo/markup/preço DO CARD somente leitura + botão
"Abrir no Planejamento" (P-167 A); o preço vem de `precoDoCard` em `src/lib/preco.ts` (= o `piFor` da lista); o Salvar da árvore
manda `preco_venda: null` nas vagas com card; `_replicar_cards_plan_tecido_core` ainda pode copiar um preço de vaga que o próximo
Salvar limpa. (2) **"Situação por OC"** reparte a demanda entre as OCs vinculadas pela mesma ordem do corte — prioridade do
vínculo, depois `quantidade_m` (P-168 A): RPC `plan_tecido_vinculos_detalhe(_colecao_id)` (só leitura, 1 linha por vínculo
card×item de OC; `20261019400000`) + `repartirDemanda` em `src/lib/plan-tecido/calc.ts`; parcelas de variante antes das só-artigo;
Σ por OC = demanda. A RPC antiga `plan_tecido_vinculos_modelo` segue como está; sem a nova, o front cai na ordem do array sem
limite de `quantidade_m`. O bloco "do card" usa os totais do SERVIDOR (`custo_*_total`).

**Plan. Tecido — EST visual do Modo Plano e resumo ao vivo (nov/2026, migration `20261117100000_est_reserva_outras`, md5 novo da prévia
`149ccb37`):** o EST mostrado no Modo Plano = **físico + a-chegar − reserva de OUTRAS coleções** (SÓ exibição: `_plan_tecido_previa_pedido_core`
ganha `reserva_outras_m` em cada linha de `cobertura`; `deficit_m`/`estoque_m`/compra INTOCADOS — anti-drift em `plan-tecido-reserva-outras.test.ts`);
hover com 3 linhas (físico, a chegar, reserva de outras). O resumo lateral recalcula **AO VIVO** sobre o rascunho (necessidade do cliente +
estoque/reserva do servidor) e o **COMPR do resumo = max(0, PLAN − EST) ao vivo** (decisão do dono). Banco ANTES do site (site novo + banco velho =
chave ausente, EST cai no fallback); volta `20261117100000_est_reserva_outras_down.sql` (devolve o corpo F3.1 dd563e57). Pinos de md5 da prévia nos
testes (`plan-tecido-f3-transparencia`, `plan-tecido-reprovado`, `saldo-item-regra-core`) aceitam/pinam o novo.

## Campos obrigatórios: o que fica livre aqui (Deploy E, no ar desde o 70º (28/dez); R7, C12; `campos-obrigatorios.md`)

- O OTB grava SEM a trava: `otb_atribuir_card` (grava `subcolecao` e `semana` do card), `otb_salvar_colecao` e o gatilho `fn_sync_modelo_subcolecao` passam (decisão do dono). O Plan. Tecido (`salvar_plan_tecido_cards`, mix, reprovar) também passa. Produto relacionado/conjunto idem.
