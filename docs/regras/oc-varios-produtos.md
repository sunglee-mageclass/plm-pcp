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
adicionar / desvincular só em OC de 1 produto e ainda encomendada: item recebido não se desliga, ver "Item recebido" abaixo). Os escritores ANTIGOS (`salvar_oc_*`, `receber_oc_*`) recusam `versao_antiga:` /
`oc_produto_por_item:` (aba velha não grava calado). **Recusas P0001 em ASCII, traduzidas em `mensagemR13` (`erro-mensagem.ts`;
`useColabRegistro` NÃO muda — a raiz do canal continua `ocs_p_acabado`/`ocs_importado`):** `versao_antiga`, `oc_sem_produtos`,
`item_recebido_nao_sai`, `oc_recebida_nao_adiciona`, `fornecedor_diferente`, `moeda_diferente`, `pedido_recusado: <produto>: <motivos>`,
`oc_varios_produtos`, `oc_produto_por_item` e `nao_encontrado: item` (P0002). **Front:** o **pedido em lote** é o assistente
**`PedidoOcLoteWizard`** (`src/components/shared`; lógica pura em `src/lib/pedido-oc-lote.ts`: elegibilidade ⇄ `_oc_produto_motivos`,
agrupamento por fornecedor [PA: empresa+representante; PI: + moeda], sigla ⇄ `_oc_lote_sigla`, herança do cabeçalho; fixtures
`tests/fixtures/oc-lote-casos.ts`) — aberto pelo rodapé "Fazer pedido" (todos os produtos da subcoleção SEM OC) ou pela barra de
selecionados, e pelo atalho do card; **o `PedidoEmLoteDialog` (e `pedido-em-lote.ts`) foi REMOVIDO**. O canvas/card lê o item do produto
num embed só (`oc_item:ocs_*_itens(…, oc:ocs_*(…, itens:ocs_*_itens(count)))`, `src/lib/oc-produto-vinculo.ts`): chip "Na OC … (com N
produtos)", "divide a OC com N", identidade travada enquanto estiver na OC; desvincular só em OC de 1 produto e item ainda encomendado. A tela da OC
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

## A OC manda na grade do produto e do card (Deploy E, parte d, "E2"; em construção — migration `20261231999740`; detalhe das classes em `produto-acabado-importado.md`)

`salvar_oc_p_acabado_itens`/`salvar_oc_importado_itens`, por item COM produto e NÃO recebido (a OC é o dono `oc`):
1. **Proporção:** cada cor da pedida é conferida contra a `grade_proporcao` do item (`grade_fora_proporcao`; a tela marca a cor com "Usar sugestão"; o campo "Total" de cada cor refaz a pedida pela proporção; o Salvar fica bloqueado com "Verifique a proporção."). Item recebido não confere.
2. **Cores (E-d2 = A, a OC manda nas cores):** cor acrescentada cria a variante do produto (SKU pelo caminho normal); cor trocada troca a cor da variante; cor tirada tira a variante e a linha do card. Casamento por `ordem` do item = `ordem` da variante. Produto INTEGRÁVEL ou integrado (trava da Integração): o conjunto de cores do item não pode mudar — cor acrescentada, trocada ou tirada recusa o Salvar com `integracao_travado: variantes` (42501, antes do custo fechado). Produto LACRADO (regra D11 de `lacrado.md`): o Salvar da OC é recusado só quando muda a pedida ou a `qtd_total` do item (`lacrado_pedido_travado`); trocar só a cor mantendo as quantidades passa NO BANCO (fato da D11), mas a tela da OC NÃO oferece essa troca: no item de produto lacrado ainda não recebido ela trava cor, apelido, peso, quantidade por cor, proporção e "Adicionar variante" (faixa "Pedido travado: produto lacrado por Fulano. Para mudar o pedido, reabra o lacrado."), e com a OC já diferente do card ao lacrar até a troca só da cor é recusada com `lacrado_grade_travada` (o espelho tentaria gravar a pedida no card). Item já recebido: a cor é livre na tela, mas o espelho pula (`pulou: recebido`). O aviso "O card está lacrado: a grade da OC só chega ao produto…" NÃO sai no Salvar da OC: só ao REABRIR O CUSTO com o card lacrado (`pulou: lacrado`). Item com `grupo_id` NULL usa o grupo do produto; item sem nenhuma cor é pulado antes das checagens (T4-c1/c2).
3. **Copia para o produto:** `grade_proporcao` do item, cor/apelido das variantes, `qtd` por cor = Σ pedida da cor, `qtd_total` = Σ. **Peso: a OC NUNCA muda o de variante existente**; cor nova nasce com o peso do item (ou 0) e a Auditoria registra "Pesos" (T4-c4b). Validação de uuid e de limite falha fechada (`grade_linhas_invalidas`) ANTES de gravar, em todo item do payload (T4-m1).
4. **Espelha no card** (e na cópia planejada da Explosão, `explosao-cad-loss.md`). Ordem de travas: card → produto → item da OC.
5. **Custo fechado (E-d3, decisão do dono):** a OC segue editável, mas os passos 2–4 NÃO acontecem: produto e card ficam travados como estão; as telas mostram `TEXTO_OC_DIFERE_CUSTO_FECHADO` ("O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card. Ela passa a valer quando o custo for reaberto.").
6. **Reabrir o custo (confirmado pelo dono, 26/dez):** a OC passa a valer na hora (produto e card recebem a grade da OC, com registro na Auditoria). **Reabrir o custo NUNCA falha por causa da grade da OC (T4-c5):** card Lacrado → pula (`pulou: 'lacrado'`; o lacre manda na grade); outras recusas do espelho (fora da proporção legado, grupo diferente, cor travada pela Integração, `loja_diferente`) rodam num sub-bloco `BEGIN…EXCEPTION` que desfaz SÓ o espelho; o retorno traz `{grade_oc: {aplicou: false, motivo: <código>}}` e a Auditoria registra o aviso com autor. A tela mostra o aviso só quando há `motivo`; com `pulou: 'lacrado'` o texto é "O card está lacrado: a grade da OC só chega ao produto quando o Lacrado for reaberto." (T12-a). Reabrir o custo SEM OC não muda (T4-p3). O retorno de `salvar_oc_*_itens` segue `uuid`: a tela deduz o custo fechado pelo estado (M-5).
7. **Os outros caminhos:** "Fazer pedido" e "Adicionar produto" nascem iguais ao produto (nada muda). Vincular OC avulsa antiga: a OC passa a mandar; fora da proporção o vínculo é recusado com "Verifique a proporção."; senão aplica 2 e 3. "Tirar da OC": o produto volta a `livre` e mantém a grade que tinha. Receber não muda (é a hora em que nasce a grade real).

**Tela da OC (`OcPaItem`/`OcImpItem`):** aviso "Ajuste pela OC nº X." vem do produto; item sem produto: o campo da coluna "Total" de cada cor fica desligado, com "Item sem produto: preencha a grade cor a cor."; sem proporção no produto: o mesmo campo desligado, com "Defina a proporção no produto antes de preencher a grade."; cada cor é rotulada "<ordem> · <nome>" e a cor sem nome sai "<ordem> · —" ("Cor <posição>" NÃO existe na OC: só no Exportar e na janela da Explosão). Depois de salvar a OC, as consultas do produto e da grade do card são invalidadas.

⚠️ **M-3 (resíduo aceito):** "Adicionar produto" na OC e "Fazer pedido" do MESMO produto ao mesmo tempo podem dar 40P01 raro (as duas pegam produto e item em ordens diferentes); nada grava errado, repetir resolve. Ver `colaboracao-e-carga.md`.

## Item recebido não se desliga nem troca de produto (Deploy E, parte (b) segurança, em construção; migration `20261231999808`; telas nas Tarefas 16 e 18)

- **Regra (dono, "a grade real manda"):** item de OC com `status = 'recebido'` (o status do ITEM, o mesmo critério de `_grade_comprado_dono` e de `item_recebido_nao_sai`) não troca nem zera o produto. Gatilho `trg_aae_item_recebido_produto` (BEFORE UPDATE do produto, em `ocs_p_acabado_itens` e `ocs_importado_itens`; função `fn_seg_item_recebido_produto`): com JWT, `OLD.produto` preenchido e `NEW.produto` diferente com `OLD.status = 'recebido'` recusa com `P0001 item_recebido_produto` (vale para o super admin; sem JWT, kit e reset de loja passam). `NEW` é sempre o retorno do gatilho (não é o molde de DELETE da 999807).
- **O que segue permitido:** Salvar da OC regravando o MESMO produto; ligar um item AVULSO legado já recebido a um produto (NULL → produto, só cria grade real; a partir daí o vínculo é irreversível); item ainda encomendado desliga e troca como sempre (o produto volta a `livre`).
- **Sem gatilho de DELETE:** o item recebido não é apagado porque `authenticated` não tem GRANT de DELETE/UPDATE nas tabelas, o Salvar da OC recusa tirar item recebido (`item_recebido_nao_sai`) e `_excluir_oc_*_core` recusa OC com qualquer item recebido. Um `_core` novo que apague item ou cabeçalho reabre o furo sem aviso: confira esta regra ao criar um.
- **Telas (T16):** `itemDaOcRecebido(oc)` (`src/lib/oc-produto-vinculo.ts`; `oc.status` é o do ITEM, só `"recebido"` conta). Seção "OC vinculada" (`OcVinculadaProduto.tsx`): com o item recebido o "Desvincular OC" fica em cinza, com o motivo no `title` e À VISTA no "i" (`InfoHover`, "Por que não desvincula"): `TEXTO_ITEM_RECEBIDO_PRODUTO` (`erro-mensagem.ts`), que vem ANTES do motivo do lacrado (reabrir o lacrado não adianta); tela com o status velho: o banco recusa, o toast diz a mesma frase e o cache é refeito (decide pelo CÓDIGO `item_recebido_produto`, `ehRecusaItemRecebidoProduto`, nunca pela frase traduzida). Numa OC de vários produtos, o item recebido mostra a mesma frase no lugar de "Abra a OC para tirar o produto." (nenhuma frase manda abrir a OC para tirar um item recebido). No Produto Acabado, o "Limpar card" em cinza e a nota "identidade travada" do cabeçalho dizem a frase do recebido, sem "desvincule" (T18). O "Excluir produto" do Acabado e do Importado, ao ser recusado por OC ou grade real (tela velha), relê a lista (`ehRecusaExcluirProdutoComOcOuGradeReal`). Diálogo "Excluir produto?" do Produto Acabado e do Importado: item recebido mostra `TEXTO_PRODUTO_COM_GRADE_REAL` e não oferece o Excluir (nenhum "desvincule"). Testes: `tests/unit/item-oc-recebido-telas.test.ts`.
- **Limites conhecidos:** o "Excluir card" não sabe o status do item (a leitura `cards_com_oc` devolve só o nº da OC), então a frase do dono ("tire antes o produto da OC") é a mesma para encomendado e recebido; para o recebido, a pessoa chega ao produto e lá o "i" do "Desvincular OC" explica. Os textos dos `_core` com md5 fixado ("Desvincule a OC X antes de excluir/limpar") seguem os mesmos (só aparecem com a tela velha).
