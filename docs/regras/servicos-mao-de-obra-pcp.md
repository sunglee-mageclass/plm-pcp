# PCP: Serviços, Oficina, Etapas PL e mão de obra

> Leia ao mexer em: `/pcp/*`, `producao_terceirizados`, `modelo_servico_mo`, peça de foto, Ficha Técnica impressa.

- **pcp / expedicao** (ex-`producao`): cad, terceirizados=**Serviços** (abas pré/pós-costura por `categorias_terceirizado.etapa`;
  **quantidade por tamanho×variante** opt-in — flag `producao_terceirizados.detalhado` + `grade_detalhe` jsonb,
  ver [[project_terceirizados_grade_detalhe]]),
  **R6 (05/out), PCP › Serviços:** Aviamentos/Tecidos enviados saíram da tela (dados ficam; o Salvar devolve o valor lido; a OS impressa
  mantém); Observações do produto saíram desta tela.
  oficina, cq (abas **Pré/Pós** dentro do item — ver invariante 6), direcionamento, lancamentos.
  (A tela **"Consumo por OC" foi REMOVIDA** jul/2026 na Fase C do Plan. Tecido — ver [[project_plan_tecido]];
  os **alertas de CQ de tecido** seguem vivos em `entrada-saida.alertas-tecido`, não eram parte dessa tela.
  RPC `consumo_por_oc` ainda no banco até a rodada 2 destrutiva.) **Acabamento aposentado** (virou serviço pós-costura) — o
  código morto foi REMOVIDO (jul/2026, commits `2bdfcf2` front + `600cf54` banco): rotas
  `producao.acabamento.*`, permissão `producao_acabamento`, ramo `oficina_posicao`, tabela
  `producao_acabamento` (0 linhas), RPC `salvar_acabamento` e coluna `tenant_config.oficina_posicao`.
  **Mantidos de propósito** (não são resíduo): o literal `WHEN 'producao_acabamento'` em `fn_audit` (rótulo
  de linhas históricas do audit_log) e as colunas `modelos.categoria_secundaria_id` / `categorias_produto.sla_oficina`
  / `tenant_config.etapas_acabamento` (têm dado ou leitor vivo). Se um laudo/doc antigo cita "Acabamento", é
  histórico. Editor de Impressão REMOVIDO (Ficha de Corte usa sempre o cabeçalho padrão `FichaHeader`)

8. **Serviços no financeiro** — serviços terceirizados externos viram contas a pagar
   (`parcelas_servico` + RPC `servicos_financeiro`); oficina entra após CQ confirmado.
   **Parcela PAGA guarda o valor pago** (contas certas A2, `20261019210000`): `parcelas_servico.valor_pago` é gravado SÓ
   pelo gatilho `trg_servico_parcela_valor_pago` (ao virar paga — inclusive INSERT já paga — congela o valor de antes;
   ao desfazer, NULL; o que o cliente mandar é ignorado; GUC `app.servico_valor_pago_correcao='on'` só na correção
   única). Fonte única do valor = `_servico_parcelas_valores(pt)` (EXECUTE revogado dos 3): paga = `valor_pago`; as não
   pagas em 1..n_eff dividem (líquido − pago), a última leva o arredondamento; legado pago sem `valor_pago` = fórmula
   antiga. Parcela paga aparece SEMPRE na lista (mesmo de bloco inativo/interno). Saldo novo com TODAS pagas não vira
   parcela "complemento" (RA1 → MÉDIA). Pagar parcela fora da faixa 1..n_eff (tela velha depois de o prazo encurtar) =
   P0001 `parcela_fora_do_prazo` (recarregar) — nunca grava 0,00 pago; parcela de outra loja no bloco = P0001.
   **Vencimento ajustado À MÃO também em serviços** (release 9, achados médios R10 fin #6, P-165 A estendida;
   `20261020110000_servico_vencimento_manual.sql`): `parcelas_servico.vencimento_manual boolean NOT NULL DEFAULT false`,
   mantida SÓ pelo gatilho `trg_servico_parcela_vencimento_manual` (BEFORE INSERT/UPDATE; desde a S2 do Reforço de segurança o
   `authenticated` só tem UPDATE em `data_vencimento/status/data_pagamento/comprovante_url`, igual a `parcelas` — o gatilho
   segue ignorando o que vier nas outras): **pessoa muda data de parcela NÃO paga → `true`**; pessoa
   apaga a data (NULL) → `false` e o sistema repõe a calculada; **INSERT nasce sempre `false`**. ⚠️ **Toda função do
   servidor que faz UPDATE em `parcelas_servico` TEM de ligar `app.parcelas_servico_sistema='on'` e RESTAURAR o valor
   anterior** — senão a parcela vira "à mão" calada (teste anti-drift `tests/integration/servicos-vencimento-manual.test.ts`,
   espelho de `parcelas-vencimento-manual.test.ts`). O loop de `servicos_financeiro` só move parcela **não paga, não manual
   e com data ≠ calculada** (liga/restaura a GUC) e **nunca grava NULL**. RPC
   `parcela_servico_voltar_vencimento_automatico(_id)` (DEFINER; `user_can_edit('financeiro_servicos')`; recusa paga;
   REVOKE de PUBLIC/anon; P0001 `parcela_paga:`/`parcela_nao_encontrada:`/`servico_nao_encontrado:`/`servico_sem_data_base:`,
   42501) limpa a marca e recalcula. Front (Financeiro › Serviços): selo **"ajustado à mão"** + botão **"Voltar ao
   automático"**. **P-191 A: SEM correção única** — nenhuma parcela é marcada manual; as 4 da Loja Teste
   (`0b040678`, `53865b07`, `9a77fc69`, `c575f73d`) só andam na 1ª leitura real de `servicos_financeiro`. Total de serviços
   no Financeiro separa **Pago** e **A pagar** (R9 fin #7).
   **MO por serviço (ago/2026):** o antigo flag único virou **agregado DERIVADO**.
   `modelo_servico_mo` guarda 1 linha por **instância de serviço** (`categoria_terceirizado_id`;
   `NULL` = "Geral (legado)", do backfill) com `valor` + `aprovado` (`null`=pendente/true/false)
   + `motivo_reprovacao`; **multi-instância (set/2026, `20260916300000`)**: o mesmo tipo pode repetir
   (sem UNIQUE no banco) — **EXCETO na UI** o tipo com `exige_peca_teste=true`, que entra **1x por
   produto** (freio SÓ de tela, nov/2026, `categoriasParaAdicionar` em `src/lib/mao-obra.ts`; sem trava
   no banco — a reforma futura da peça teste pode querer 2 linhas); editor por-serviço no **card do
   Planejamento** (`MaoObraEditor`/`MaoObraCardMini`; dropdown de adicionar só lista serviços
   `categorias_terceirizado.ativo=true` — toggle soft-hide, Cadastro > Serviços; o tipo de peça teste
   já presente some do dropdown, os demais seguem repetindo; linhas históricas em categoria
   desativada persistem). `modelos.custo_terceirizados_aprovado` **não é mais escrito pela UI**:
   trigger `fn_modelo_mo_flag_derivada` (BEFORE INSERT/UPDATE em `modelos`) re-deriva em TODA
   escrita via `_mo_liberada(modelo_id)` = `NOT EXISTS(linha com aprovado IS DISTINCT FROM true)`
   — **sem linha nenhuma = liberada**; trigger `fn_modelo_servico_mo_rollup` (AFTER em
   `modelo_servico_mo`, guard `IS DISTINCT FROM` p/ não bumpar `modelos.rev` à toa) repinta o
   modelo a cada mudança de linha. A coluna virou **boolean efetivo** (a pendência mora nas
   linhas, não mais nela). `lancar_modelo`/kanban seguem lendo o flag
   `COALESCE(custo_terceirizados_aprovado,false)` — nenhum consumidor downstream mudou.
   **Lançar exige CQ liberado (só quando a loja tem o módulo Produção — P-252 A; sem ele, só M.O. aprovada + data) E mão de obra
   aprovada**; botão-foguete do card lança/cancela
   com data. `custo_unitario_modelos.mao_obra_previsto` = **Σ `modelo_servico_mo.valor`** (era
   `custo_terceirizados_previsto`, agora INERTE). O card separa **materiais (= total − mão de
   obra)** da mão de obra, trocando previsto→real quando pronto/lançado; PCP mostra card
   "MO Aprovada (planejada)" = `modelo_mo_resumo().total_aprovado` (Σ só linhas `aprovado=true`).
   **Markup/Preço seguem no custo TOTAL** — não mexer em `preco.ts`. Ver invariante #12
   (permissão por linha) e memória `project_mo_por_servico`.
   **M.O. com FORNECEDOR + blocos de Serviços que NASCEM dela (R4, out/2026; `20261103180000` + `181000`):** a linha da M.O. =
   tipo de serviço + fornecedor. `modelo_servico_mo.empresa_id` (FK `empresas` NO ACTION: fornecedor em uso não se exclui — a tela
   traduz o 23503; NULL = sem fornecedor; só empresa `tipo='servico'` da MESMA loja, senão P0001 `Fornecedor de serviço inválido`;
   TODAS as empresas de serviço, não só PL/da categoria) é editado SÓ no Sheet do Planejamento (`MaoObraEditor`, select "Fornecedor";
   cards PA/PI e Plan. Tecido não mexem). `salvar_modelo_servico_mo`: **chave `empresa_id` AUSENTE = MANTÉM** (site antigo/PA/PI não
   apaga), `null`/`''` apaga; a tela só manda a chave em linha NOVA ou quando mudou vs a base (`moLinhaParaPayload`,
   `src/lib/mao-obra.ts`); **trocar o fornecedor de linha já decidida volta a pendente** (mesma regra do valor/serviço, inv. 12;
   `moLinhaVaiReabrir` avisa em âmbar). `modelo_mo_resumo` devolve `empresa_id`/`empresa_nome`. **Blocos nascem no Enviar à
   Explosão:** `_enviar_modelo_para_cad_core` chama `_servicos_da_mo_criar(modelo, cad)` ANTES do UPDATE de `modelos.enviado_cad`
   (os 2 caminhos, CAD novo e CAD já existente). Cria 1 bloco por linha de M.O. SÓ se o CAD não tem NENHUM bloco em
   `producao_terceirizados` (ativo OU inativo — apagou tudo e reenviou = renascem), a loja tem o módulo Produção (`_tenant_modulo_ligado`) e
   o CQ Pré do CAD não está confirmado; categoria ativa da MESMA loja (a linha "Geral (legado)", sem categoria, não vira bloco). Bloco
   nasce externo ("PL"), sem representante, 1 parcela, `mo_linha_id` = a linha (read-only p/ o cliente: fora do `blocoParaPayload`),
   fornecedor só se `tipo='servico'` da loja, preço = valor da M.O. **APROVADA**; M.O. não aprovada = bloco SEM preço + selo "M.O. não
   aprovada" no PCP (derivado na tela, sem coluna); `created_at = now() + n µs` na ordem da M.O. (a leitura dos blocos no PCP ordena
   por `created_at, id`). O preço entra na aprovação: `_aprovar_servico_mo_core` chama `_servico_mo_preencher_preco(linha)` — só bloco
   ativo, externo e com preço NULL **ou 0**; NUNCA sobrescreve preço > 0 (reabrir/reaprovar não altera); reprovar não mexe. Já há
   blocos = nada é criado nem apagado. Apagar a linha de M.O. = `mo_linha_id` vira NULL (o bloco fica; sobe o `rev` dele → PCP aberto
   leva P0409 no próximo Salvar). **ORDEM ÚNICA DE TRAVAS (anti-deadlock; provada com 2 conexões nos testes
   `urgb-r4-servicos-da-mo`): advisory do CARD (`hashtext('cad:modelo_id:'||modelo_id)`) → advisory do CAD (`hashtext(cad_id)`, a MESMA
   do `salvar_terceirizados`) → linha do `cad` → linhas de M.O. (`FOR KEY SHARE`) → blocos → `modelos`.** Seguem-na
   `_enviar_modelo_para_cad_core` (card→CAD no caminho "CAD já existia"), `_aprovar_servico_mo_core` (card→CAD),
   `_salvar_modelo_servico_mo_core` (card) e `excluir_cad` (card→CAD, e RELÊ o CAD `FOR UPDATE` depois das chaves); o
   `salvar_terceirizados` só pega a do CAD. ⚠️ **Função NOVA que mexa em blocos/M.O./`modelos` do mesmo card segue essa ordem.**
   **A `aplicar_simulacao_modelo` (Deploy F, 999930) segue a ordem única:** advisory do card (`cad:modelo_id:…`) → advisory do CAD (`hashtext(c.id::text)`) → `_exp_trava_exigir` → `_aplicar_sim_no_modelo_core` (que grava tecido, grade e vínculo de OC); o gatilho de `modelo_etiquetas` (só gravação direta de `authenticated`/`anon`) NÃO pega trava de propósito (`cq-e-direcionamento.md` › resíduo da escrita direta de etiqueta).
   **O `salvar_cq` (Deploy F, 999930) entra na mesma ordem:** advisory do CAD (a MESMA do `salvar_terceirizados`) → linha do CQ (`FOR UPDATE`) → `_salvar_cq_core` (os blocos) → linha do card (`FOR SHARE OF m`, só DEPOIS dos blocos, até o fim da transação) → leituras da conferência E3. A linha do card depois dos blocos mantém a ordem "blocos → `modelos`" (sem impasse com excluir uma linha de M.O. — `_salvar_modelo_servico_mo_core`: DELETE → FK `SET NULL` nos blocos → rollup em `modelos`, sem a chave do CAD — e com `receber_oc_*` de revenda) e é o que enfileira o Confirmar com a troca de origem e com o Devolver ao Desenvolvimento. O residual antigo "`_salvar_cq_core` não pega a chave do CAD" DEIXOU de existir: a chave é pega pelo wrapper `salvar_cq`, não pelo `_core` (chamar o `_core` sozinho continua sem a chave). Provado com 2 conexões e COMMIT nos dois lados em `tests/integration/exp-trava-corrida.test.ts` (inclui Confirmar × aprovar M.O. × Salvar do PCP no mesmo CAD, 12 rodadas, nenhum `40P01`).
   Efeitos para avisar: o aprovar passa a ESPERAR (ms) envio/Salvar do PCP abertos no mesmo card/CAD; Replicar do Plan. Tecido NÃO copia o
   fornecedor (nasce vazio); mesmo par (serviço, fornecedor) repetido é permitido (2 blocos).
   **Peça de foto — previsão de entrega + alerta de atraso (R5, out/2026; `20261103185000`):** coluna nova
   `producao_terceirizados.peca_foto_previsao date` (bloco PL com "Peça de foto", só `isServicoPL` + módulo `etapas_pl`).
   `peca_foto_data` passa a ser a data REAL entregue (rótulos "Previsão de entrega (peça de foto)" e "Data entregue (peça de foto)";
   datas antigas ficam). `salvar_terceirizados` ganha a única EXCEÇÃO ao "estado completo": **chave `peca_foto_previsao` AUSENTE =
   MANTÉM** (aba/site antigo não apaga; `''`/`null` zera; a tela SEMPRE manda a chave — `blocoParaPayload`; bloco que vira INTERNO manda
   null, como `peca_foto`/`peca_foto_data`); entra no merge 3-vias do PCP e na edição rápida das Etapas (`montarPayloadEdicaoRapida`).
   **Alerta de atraso** (`src/lib/servico-atraso.ts`, puro, fuso da loja; `ServicoAtrasoBadge`, estilo do `oc-prazo-badge`): serviço
   (QUALQUER bloco ativo, inclusive interno) = `data_prevista` passou e sem `data_entregue`; peça de foto = previsão passou e sem a data
   entregue da peça. Atrasado a partir do DIA SEGUINTE à previsão ("Atrasado N dias"); no próprio dia âmbar "Vence hoje"; sem "Faltam N
   dias". Aparece no cabeçalho de cada bloco do Sheet do PCP, no badge do PIOR atraso da lista de PCP › Serviços (o ícone de câmera passa
   a significar `peca_foto` marcada) e no card do quadro Etapas PL (`prazos`; `atrasoServico`/`atrasoPecaFoto` aceitam card sem `prazos`).

- **Ficha Técnica do Sheet = a de PCP › Serviços (58º, só site):** o Sheet imprime pela MESMA rotina do detalhe de Serviços (`PrintFicha` +
  `printWithImages`; anti-drift `tests/unit/ficha-sheet-igual-servicos.test.ts` — documento/rotina de impressão nova pega); produto comprado
  rotula a grade por cor + apelido e traz Insumos/Aviamentos do BOM. **Antes da Explosão:** "⋯ › Ficha Técnica" vale para todo card SALVO
  (sem CAD a ficha sai do BOM salvo; "Qtd a Enviar" = 0 pelo estado `enviado_cad`); com alteração não salva o clique avisa e NÃO imprime;
  a impressão espera a ficha pronta e sem leitura em andamento. Regras puras `src/lib/ficha-antes-explosao.ts` + `useFichaTecnicaDoSheet`.
- **Quem grava em `producao_terceirizados` mexe numa entrada do `_cq_liberado` e tem de rebaixar o CQ do PCP (Deploy F, 71º, em construção, NÃO está no ar; ⚠️ TROCAR NO DIA DO DEPLOY):** serviço NOVO (INSERT) e mudança de `ativo`, `cad_id` ou `categoria_terceirizado_id` (UPDATE) disparam `fn_rebaixa_cq_pcp` (gatilhos `trg_rebaixa_cq_pcp_serv_ins` e `_serv_upd`, migration `999920`): um serviço pós-costura novo fecha o gate e o CQ do PCP confirmado volta a pendente. Caminho novo que escreva essas colunas (RPC, importação, integração) entra nesses gatilhos ou chama a função. **Exceção registrada:** trocar a ETAPA de um tipo de serviço (`categorias_terceirizado.etapa`, "Até costura" → "Pós costura", em Cadastro › Atributos › Categoria do Serviço) NÃO rebaixa; quem troca reabre à mão os CQs afetados. A regra, os 5 gatilhos e o motivo da exceção: `cq-e-direcionamento.md` › "CQ do PCP".
- **Tela dos serviços travados (Deploy F / 71º, Tarefa 3; EM CONSTRUÇÃO, NÃO está no ar; ⚠️ TROCAR NO DIA DO DEPLOY):** `TerceirizadosDetail` (PCP › Serviços e o Sheet de Etapas PL, que abre o mesmo componente) lê a trava do SERVIDOR por `useExpTrava` (`src/hooks/useExpTrava.ts`: origem em `modelos` + status do CQ pelo CAD; `staleTime: 0`, refeita ao voltar o foco e no aviso do canal colab, que ouve também `controle_qualidade`; leitura com erro = NÃO trava, o banco recusa). Na aba Pré, com `expedicaoTrava`: aviso âmbar `AvisoExpTrava` (`TEXTO_EXP_TRAVA` + atalho "Abrir na Expedição" (abre em outra aba, `target="_blank"`, para a edição não salva não se perder) só com `canView("producao_cq")`), e por bloco ATIVO até a costura (`blocoTravado`) ficam desligados categoria (botões de adicionar), "Remover bloco" (de bloco salvo), "destrinchar", as 3 quantidades, as 3 datas, a `GradeEditor` e o "Voltar uma etapa". Livres: preço, desconto, multa, parcelas, fornecedor/colaborador/representante, NF, observação, peça de foto, aba Pós. **O Salvar manda, para o bloco travado, as colunas travadas LIDAS** (`comLidosSeTravado` em `src/lib/servicos-payload.ts`, valores da linha lida do cache `["producao-terc", cad.id]` NO MOMENTO do Salvar, também no retry do P0409): a tela recalcula as 3 quantidades como a soma da grade em bloco `detalhado`, e em bloco antigo (quantidade gravada ≠ soma) isso seria "mudança" e o gatilho recusaria um Salvar que só mexeu num campo livre; a grade nunca vai `null` (a RPC faz `COALESCE(b->'grade_detalhe','{}')`). Edição rápida (`montarPayloadEdicaoRapida`, hoje SEM chamador em `src/`): `travados` faz o mesmo nos blocos que não são o editado. Anti-drift: `tests/unit/exp-trava.test.ts` compara `COLUNAS_TRAVADAS` (conjunto) com o corpo de `fn_exp_trava_servico` na migration. A recusa do banco (`exp_recebimento_confirmado:` / `exp_pre_nao_finalizado:`) vira texto em português em `mensagemErro` (`mensagemExpTrava`).
