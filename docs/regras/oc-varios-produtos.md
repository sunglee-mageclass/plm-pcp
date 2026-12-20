# OC de Produto Acabado/Importado com vários produtos (R13)

> Leia ao mexer em: `oc-p-acabado`, `oc-p-importado`, `ocs_*_itens`, pedido em lote.

**OC com VÁRIOS produtos (R13, out/2026; migration `20261105100000_urg_r13_oc_itens`, plano/relatórios em
`.superpowers/sdd/2026-10-06-r14/`; branch `r13/oc-multi-produto`):** a OC de Produto Acabado (`ocs_p_acabado`) e a de Importado
(`ocs_importado`) passam a ter **cabeçalho + N itens** (`ocs_p_acabado_itens`/`ocs_importado_itens`, 1 linha por produto, `UNIQUE
(oc_id, ordem)`; produto avulso = `produto_*_id` NULL). **O produto NÃO mora mais no cabeçalho**: nome, taxonomia, REF do fornecedor,
composição, variantes, `grade_proporcao`/`grade_detalhe`, valores, desconto, status e o recebimento (data/NF/responsável/devolução/revisão) são
do ITEM; o cabeçalho guarda o que é da OC inteira (nº, fornecedor, datas, prazo, Data da Nota, moeda/cotações/etapas do Importado) e os
**totais derivados = Σ dos itens**. Parcelas continuam saindo do cabeçalho (geradoras intocadas). **1 OC por produto = GATILHO de ITEM**
(`fn_oc_item_produto_unico` + `fn_oc_item_tenant`, com `FOR UPDATE` no produto; nunca `UNIQUE`/FK-única, regra "O que NÃO fazer").
Colunas de produto do cabeçalho ficam **LEGADAS** (`COMMENT … LEGADO R13: nao ler`; o `DROP` vai para a Faxina) e o ponteiro
`produto_acabado_id`/`produto_importado_id` do cabeçalho foi COPIADO para o item único, guardado em `_bkp_r13_oc_vinculo` e ZERADO — um
leitor esquecido devolve "sem OC" em vez de dado errado. **OCs que já existiam viram OC de 1 produto** (valores copiados, não recalculados;
nenhum gatilho de parcela dispara). **Escrita só pelas RPCs** (DEFINER; o cliente só LÊ os itens): `fazer_pedido_p_acabado`/
`fazer_pedido_importado` (1 transação, tudo ou nada; montador único no servidor `_ocpa_item_de_produto`/`_oci_item_de_produto`; nº da
OC por fornecedor: sigla `_oc_lote_sigla` = fornecedor+`ACE`/`G+C`/`DIV`, `_oc_numero_proximo` com advisory lock), `salvar_oc_*_itens`
(estado COMPLETO com diff por `id`; `{produto_*_id, do_produto:true}` = "Adicionar produto"), `receber_item_oc_*` (recebe UM produto: `cad`/
`cad_grades`/`cad_etiquetas`/CQ SÓ daquele modelo; status do cabeçalho derivado; `data_entrega` = máx.), `vincular_oc_*` (a avulsa legada /
adicionar / desvincular só em OC de 1 produto). Os escritores ANTIGOS (`salvar_oc_*`, `receber_oc_*`) recusam `versao_antiga:` /
`oc_produto_por_item:` (aba velha não grava calado). **Recusas P0001 em ASCII, traduzidas em `mensagemR13` (`erro-mensagem.ts`;
`useColabRegistro` NÃO muda — a raiz do canal continua `ocs_p_acabado`/`ocs_importado`):** `versao_antiga`, `oc_sem_produtos`,
`item_recebido_nao_sai`, `oc_recebida_nao_adiciona`, `fornecedor_diferente`, `moeda_diferente`, `pedido_recusado: <produto>: <motivos>`,
`oc_varios_produtos`, `oc_produto_por_item` e `nao_encontrado: item` (P0002). **Front:** o **pedido em lote** é o assistente
**`PedidoOcLoteWizard`** (`src/components/shared`; lógica pura em `src/lib/pedido-oc-lote.ts`: elegibilidade ⇄ `_oc_produto_motivos`,
agrupamento por fornecedor [PA: empresa+representante; PI: + moeda], sigla ⇄ `_oc_lote_sigla`, herança do cabeçalho; fixtures
`tests/fixtures/oc-lote-casos.ts`) — aberto pelo rodapé "Fazer pedido" (todos os produtos da subcoleção SEM OC) ou pela barra de
selecionados, e pelo atalho do card; **o `PedidoEmLoteDialog` (e `pedido-em-lote.ts`) foi REMOVIDO**. O canvas/card lê o item do produto
num embed só (`oc_item:ocs_*_itens(…, oc:ocs_*(…, itens:ocs_*_itens(count)))`, `src/lib/oc-produto-vinculo.ts`): chip "Na OC … (com N
produtos)", "divide a OC com N", identidade travada enquanto estiver na OC; desvincular só em OC de 1 produto. A tela da OC
(`entrada-saida.oc-p-acabado`/`oc-p-importado`; `components/oc-p-acabado/`, `oc-p-importado/`) é lista acordeão de itens
(`OcPaCabecalho` + `OcPaItem`/`OcImpCabecalho` + `OcImpItem`): "X de N produtos recebidos", Adicionar produto (picker filtrado por fornecedor
[+ moeda] e SEM OC, embed `ocs_*_itens(id)`), Tirar da OC (`ConfirmarAcaoDialog`; recebido e o único produto não saem), receber POR
produto; colaboração: cabeçalho `mergeDraft`, itens `mergeLinhas({removidasIds})`, grade por item `mergeGrade` (caminho
`item:{id}:grade:{ordem}:{tam}:{campo}`); regras puras em `src/lib/oc-multi-itens.ts`. **Leitores migrados para os ITENS (T9):** a janela da OC
no Financeiro (`achatarGradeItensOc`: `nome do item · variante · tamanho`), os espelhos do card no `PlanejamentoDetail`
(`ocs:ocs_*_itens(id)`) e a pré-checagem de Acessórios com pedido (`categoria-card-produto.ts`); evento Realtime de `ocs_*` também invalida
`produtos-acabados`/`produtos-importados` (chip). **Anti-drift:** `tests/unit/r13-sem-ponteiro-cabecalho.test.ts` — ZERO embed
`ocs:ocs_p_acabado(`/`ocs:ocs_importado(` a partir do produto e ZERO filtro `produto_*_id` em `from("ocs_p_acabado"|"ocs_importado")`; a
**baseline de exceções está VAZIA** (leitor novo que precise do ponteiro = justificar por escrito na lista branca); lado SQL: nenhuma
função viva lê o ponteiro do cabeçalho fora da lista branca. ⚠️ **Avisos:** (a) o Importado é mostrado na lista/tela em moeda de COMPRA
(M1); o custo landed em BRL por item só aparece na impressão quando o servidor o calculou (`_imp_recalcular_landed_real_oc`, rateado:
Σ(landed × q) dos itens = Σ BRL das etapas, ±0,01); (b) na tela da OC, campos de recebimento do produto editados ANTES de "Marcar este
produto como recebido" **não persistem** (só entram em `receber_item_oc_*`) e voltam ao valor do servidor num refetch — a tela avisa ("Estes
dados são gravados ao marcar este produto como recebido."); (c) "Fazer pedido" do card passa pelo assistente e exige fornecedor + valor
unitário; "Vincular" lista só OCs encomendadas do mesmo fornecedor (e moeda); R$ do assistente/card ocultos sem a permissão de custos;
(d) OC parcialmente recebida continua em Encomendadas. Testes: `tests/unit/r13-*.test.ts` (puros/render) e `tests/integration/urg-r13-*`
(cópia local, txn revertida; gancho `URG_R13_TXN=1`). Ida/volta/Passo 0: ver "Onda 2 › R13" na seção da Camada intermediária.
