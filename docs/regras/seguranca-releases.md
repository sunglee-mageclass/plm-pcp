# Reforço de segurança S1–S6 (detalhe por release)

> Leia ao mexer em: o que cada release trancou, inversos e ordem de volta; leia junto de `seguranca.md`.

- **Volta do deploy combinado S2..S6 — ordem ÚNICA (LIFO pela aplicação):** `20261101250000_down` (S6) → `240000_down` (S5) →
  `230000_down` → `220000_down` (S4) → `210000_down` → `200000_down` → `190000_down` (S3d) → `180000_down` → `170000_down` →
  `160000_down` (S3c) → `150000_down` → `140000_down` → `130000_down` (S3b) → `120000_down` → `110000_down` → `100000_down` (S3a)
  → `20261031220000_down` → `210000_down` → `200000_down` (S2); os `_down_drop` (DROP de gatilho/helper → prendem auth/storage)
  são opcionais, DEPOIS, em horário calmo. **Só parte da ordem é imposta pelo banco:** recusam fora de ordem (P0001) o
  `100000_down` da S3a (com a S6), os inversos da S4 (230000/220000), o `200000_down` da S3d (com a S4 ativa ou a S5) e os de grants
  da S3c/S3b/S3a/S2 (170000/140000/110000/`20261031200000`) com a S5 no banco, o `20261031220000_down` (com a S3a) e os `_down_drop`
  (função não neutra; o do helper também enquanto alguém chama `_seg_exige_pagina`). **NÃO recusam** (a guarda confere só os
  próprios objetos): os que neutralizam gatilhos de página (`210000_down`, `180000_down`, `150000_down`, `120000_down`), os que
  devolvem funções (`190000_down`, `160000_down`, `130000_down`) e o `20261031210000_down` da S2 — fora de ordem o ÚNICO efeito é
  AFROUXAR o portão (ex.: `210000_down` com S4/S5 vivas tira a página de `modelos`), sem mudar dado nem md5 de ninguém; reaplicar
  a ida restaura. Repetir no roteiro: **volte a S3d ANTES da volta de emergência da Integração** (`20261007140000_down`) e
  **55P03 ou 40P01 = rodar o arquivo de novo**. Os inversos da L9 (`20261029100000_down`) e da Nota (`20261002100000_down`)
  recusam enquanto a S6 estiver no banco.
- **S1 "Fechar portas sem travar nada" (só catálogo; migrations `20261031100000..150000`, inversos `_down` em
  `supabase/rollback/`, gerador `.superpowers/sdd/2026-10-03-reforco-seguranca/mig/gerar.mjs`):**
  - **N1:** o próprio usuário NÃO muda o próprio `papel_id`/`ativo`/`email`/`id` (`prevent_users_self_role_change` → 42501
    `usuario_proprio:`), salvo super admin/admin da loja; o papel muda só pela RPC `definir_papel_usuario`; `nome` segue livre.
  - **MOD-1:** só o super admin muda `tenant_config.modules` (ver "Modularização").
  - **M2:** `modelos.enviado_cad` só muda com a GUC **`app.explosao_sistema='on'`**, ligada e RESTAURADA por
    `_enviar_modelo_para_cad_core`, `excluir_cad` e `voltar_modelo_desenvolvimento` — **toda função NOVA que gravar
    `enviado_cad` tem de fazer o mesmo** (senão 42501 `explosao_protegida:`); Ordem de Criação true→false com o card na
    Explosão = P0001 `ordem_com_explosao:`; `_salvar_cad_completo_core` não CRIA CAD sem a Ordem (P0001 `cad_sem_ordem:`).
  - **S5:** `modelos.preco_anterior` exige a seção `criacao_planejamento:preco_venda` (42501 `preco_anterior_sem_permissao:`);
    escrita feita de DENTRO de outro gatilho (`pg_trigger_depth() > 1`, ex.: congelar ao excluir versão) passa. ⚠️ Por isso
    **gatilho NOVO que copie valor vindo do cliente para `preco_anterior` FURA a S5** (roda com `pg_trigger_depth() > 1`) — ele
    mesmo tem de conferir `user_can_edit('criacao_planejamento:preco_venda')`.
  - **B1b:** `preco_venda` de comprado (revenda/importado) só muda com a GUC **`app.preco_comprado_sistema='on'`** (ligada e
    RESTAURADA por `_pa_recomputar_precos_modelo`/`_imp_recomputar_precos_modelo`) — PATCH direto = 42501 `preco_comprado_derivado:`.
  - As regras novas da guarda de `modelos` (`fn_modelo_preco_venda_gate`) e do MOD-1 NÃO mordem sem JWT (migration/psql) nem
    `service_role` (manutenção). A regra antiga do preço de venda interno segue igual.
  - **C5:** `cq_set_oficina_desconto_multa` exige módulo Produção + `user_can_edit('producao_cq')`. **DIR-1:**
    `confirmar_direcionamento` (as DUAS sobrecargas — 3 args da tela e a antiga de 2 args, que segue com EXECUTE p/ authenticated
    por causa de aba antiga) confere login + loja do CAD ANTES do `_cq_liberado` (fim do oráculo; P0001 `cad_nao_encontrado:`).
  - **OPT-1:** `etapas_pl` é opt-in também no servidor (`tenant_module_enabled`). **PI-r:** `_sync_foto_modelo_do_produto` só
    toca o card da mesma loja. ANON-1/ANON-2/PRIV-2: ver invariante 9.
  - Front: canais de presença do canvas com a loja no nome (`colab-canvas:planejamento:<tenant>`, `colab-canvas:linhas:<tenant>`
    — presença/broadcast NÃO passam por RLS: canal de página SEMPRE leva a loja); Usuários da Loja filtra pela loja ativa
    (queryKey com a loja); prefixos novos traduzidos em `mensagemSegS1` (`erro-mensagem.ts`).
  - Ensaio da suíte inteira com a S1 aplicada sem tocar a cópia: `S1_TXN=1` (gancho em `tests/integration/db.ts`, como o
    `I3_TXN`). Volta **LIFO**: `150000_down` → … → `100000_down`, ANTES dos inversos da L3 (`20261027100000_down` exige
    `_enviar_modelo_para_cad_core` 14179bce), da L8 (`20261028200000_down` exige `_pa_recomputar_precos_modelo` 3f0c4d88; a IDA
    da L8 também confere `_imp_recomputar_precos_modelo` bbda77c4 como dependência), da R14 (`20261024200000_down` exige
    `_imp_recomputar_precos_modelo` bbda77c4) e da distribuição (`20261006100000_down` exige `tenant_module_enabled` 843163cc).
- **S2 "Dinheiro e estoque" (migrations `20261031200000..220000`, inversos `_down` + `20261031210000_..._down_drop` separado,
  gerador `.superpowers/sdd/2026-10-03-reforco-seguranca/mig/gerar-s2.mjs`):**
  - **fin #11 / EST-1 / AVI-1 (grants):** o cliente (`authenticated`/`anon`) NÃO tem mais INSERT/UPDATE/DELETE/TRUNCATE em
    `estoque_tecido_baixas` (ledger — invariante 4), `ocs_aviamento_itens` e `ocs_etiqueta_itens` (OC grava pelas RPCs); em
    `parcelas` perdeu INSERT/DELETE/TRUNCATE (o UPDATE já era só nas 4 colunas); em `parcelas_servico` ficou SÓ UPDATE em
    `data_vencimento/status/data_pagamento/comprovante_url` (igual a `parcelas`). SELECT segue. Toda escrita do servidor nessas
    tabelas é DEFINER (owner postgres) e CASCADE de FK roda como o dono — nada depende do grant do cliente. ⚠️ **Tabela nova
    de dinheiro/ledger: nasce com `arwd` para authenticated pelo default ACL — dê o REVOKE na mesma migration.**
    (`ocs_tecido_itens` e as colunas derivadas do cabeçalho das OCs ficaram para a S3a — ver abaixo.)
  - **FIN-ABA (P-232 = D3 A):** parcela de OC — gatilho NOVO `trg_parcela_permissao` (BEFORE UPDATE, `fn_parcela_permissao`)
    exige `user_can_edit('financeiro_parcelas')` OU `('financeiro_calendario')`; parcela de serviço — `fn_servico_parcela_valor_pago`
    exige no UPDATE `user_can_edit('financeiro_servicos')`. Caminho do SISTEMA = as GUCs de sempre (`app.parcelas_sistema`,
    `app.parcelas_servico_sistema`, a correção `app.servico_valor_pago_correcao`) ou sem JWT/`service_role`. ⚠️ Por isso
    **função do servidor que fizer UPDATE em `parcelas`/`parcelas_servico` SEM ligar a GUC passa a falhar 42501 para quem não
    tem a aba** (além de virar "à mão") — os testes anti-drift já exigem a GUC. O INSERT do servidor (`servicos_financeiro` na
    LEITURA de qualquer aba) não é conferido. Nada muda para quem já tem a aba (a tela usa a mesma regra).
  - **C6:** `servicos_financeiro` com o módulo `financeiro` desligado devolve `[]` sem gravar; `recalcular_parcelas` exige o
    módulo (42501 `modulo_financeiro_desligado:`). `_aplicar_resolucao_alerta_tecido_core`/`_receber_reposicao_troca_core`
    chamam o `_recalcular_parcelas_core` direto (loja só-estoque segue resolvendo alerta de tecido).
  - Mensagens PT em `mensagemSegS2` (`erro-mensagem.ts`). Ensaio da suíte inteira: `S2_TXN=1` (gancho em `db.ts`);
    `voltaS1SePreciso` volta a S2 antes. Testes `tests/integration/seg-s2.test.ts` (rodam como o PAPEL `authenticated`/`anon`
    com `SET LOCAL ROLE` — o resto da suíte roda como postgres e não enxerga grant de tabela).
  - Volta **LIFO**: `220000_down` → `210000_down` (NEUTRALIZA `fn_parcela_permissao`; o gatilho fica inerte) → `200000_down`
    (GRANT de volta); `210000_down_drop` separado e opcional (DROP TRIGGER → prende auth/storage: horário calmo). A S2 desfaz
    ANTES da S1 e ANTES dos inversos da release 9 (`20261020100000_down` exige `_aplicar_resolucao_alerta_tecido_core` e16c604d /
    `_receber_reposicao_troca_core` 95fa0b06) e da R16 (`20261026100000_down` exige `servicos_financeiro` a06f4cc3 e
    `fn_servico_parcela_valor_pago` de9914b3).

- **S3a "Dinheiro, OCs e estoque de OC" (permissão de PÁGINA no servidor, P-231 = D2 A; migrations `20261101100000..120000`,
  inversos `_down` + `_down_drop` separados (120000: DROP dos gatilhos; 100000: DROP do helper), gerador
  `.superpowers/sdd/2026-10-03-reforco-seguranca/mig/gerar-s3a.mjs`, desenho `s3-desenho.md`):**
  - **Helper `_seg_exige_pagina(VARIADIC text[])`** (DEFINER; EXECUTE só authenticated/service_role): passa quem EDITA pelo menos
    uma das páginas (`user_can_edit` — admins furam), senão 42501 `sem_permissao_pagina: <chave>|<chave>` (ASCII; a tela traduz
    em `mensagemSegS3` com o rótulo "Módulo › Página" do `permissions-catalog`). Sem JWT NÃO passa: **o servidor chama o `_core`,
    nunca o wrapper** (inv. 9). Cruzamento entre telas = OU, nunca bloqueio.
  - **34 wrappers** ganharam o portão logo depois da checagem de login/módulo: `recalcular_parcelas` (`financeiro_parcelas` OU
    `financeiro_calendario`); OC Tecido/Aviamento/Insumo/P. Acabado/P. Importado (salvar/excluir/receber/desmarcar/rolos do
    recebimento/vincular — `entrada_oc_*`; a OC de P. Acabado/Importado também pelo card do produto, `criacao_produto_*`);
    Alertas (resolver, reposição, cancelar/reabrir/trocar rolo: `entrada_alertas_tecido` OU `entrada_oc_tecido`); rolos e
    "- Metragem" (`entrada_oc_tecido`); `proximo_codigo_rolo` (OC Tecido OU Alertas — roda também por dentro do gerar/trocar
    rolo); OS do modo só-estoque pela página do `_tipo` (`entrada_os_*`). ⚠️ A sobrecarga de 3 args de `salvar_oc_etiqueta` é
    inalcançável por chamada (ambígua com a de 4 args, que tem DEFAULT) — portão conferido pelo texto.
  - **Escrita DIRETA da tela** nas OCs: grant por coluna + gatilho `trg_aaa_seg_pagina` (BEFORE I/U/D, função **SECURITY
    INVOKER** que só morde `current_user` authenticated/anon — RPC DEFINER, CASCADE de FK, migration e `service_role` passam; SEM
    GUC nova). `ocs_tecido`: UPDATE só em `nfs`, `recebimento_responsavel_id/_nome`, `rolo_codigo`, `numero_pedido`, `rolo_rua`,
    `rolo_prateleira` (página OC Tecido; só o endereço do rolo: OC Tecido OU `cadastro_tecidos`; `numero_pedido`/`rolo_codigo`
    direto SÓ em rolo — OC comum = 42501 `oc_numero_so_pela_rpc:`, muda pelo `salvar_oc_tecido`). `ocs_tecido_itens`: UPDATE só em
    `cq_ok/cq_observacao/cq_alerta_status/cancelado` (OC Tecido OU Alertas). `ocs_aviamento`: UPDATE `nfs` + DELETE (OC
    Aviamento). `ocs_etiqueta`: UPDATE `data_nota_entrada` + DELETE (OC Insumo). **N8:** `valor_real_total`/`status`/a Nota de
    tecido e aviamento só pelas RPCs. `ocs_p_acabado`, `ocs_importado`, `ocs_importado_etapas` e as 4 `ordens_saida_*`: o cliente
    só lê. anon sem escrita nas 11. ⚠️ **Coluna NOVA que a tela grave direto nessas tabelas precisa de `GRANT UPDATE (col)`**
    (senão 42501 "permission denied for column").
  - **Alertas de Tecido (P-245 A):** os botões que gravam (Estilo OK, observação, troca, cancelar/reabrir rolo ou variante,
    receber reposição/desfazer troca) exigem EDITAR Alertas OU OC Tecido no servidor E **SOMEM da tela** para quem só vê
    (`AlertaCard`/`podeEditarAlertas`/`PAGINAS_EDITAR_ALERTAS` em `CqTecido.tsx` = o MESMO OU do servidor, anti-drift em
    `tests/unit/alertas-tecido-somente-leitura.test.ts`); a observação vira texto. A rota usa `RequirePermission
    editarCom={PAGINAS_EDITAR_ALERTAS}` (prop nova: páginas que também dão edição, sem abrir a tela) e a lista aplica
    `ReadOnlyScope` pelo mesmo OU. Aba antiga que ainda clicar recebe a mensagem PT do servidor.
  - Ensaio: `S3A_TXN=1` (gancho em `db.ts`); `voltaS3aSePreciso` (LIFO) roda dentro de `aplicaS2`/`voltaS2`/`voltaS2SePreciso`.
    Testes `tests/integration/seg-s3a.test.ts` (como o PAPEL authenticated com JWT de usuário comum). Volta **LIFO**: `120000_down`
    (neutraliza as 4 funções de gatilho) → `110000_down` (GRANT de volta) → `100000_down` (34 textos de antes; o helper fica
    inerte) → `_down_drop`s opcionais (horário calmo), ANTES da S2 (`20261031220000_down` exige `recalcular_parcelas` aa6df472),
    de `20261002100000_down` (`salvar_oc_etiqueta` 4 args) e de `20261025150000_down` (`baixar_os`).
- **S3b "Produção, Expedição e Explosão" (mesmo mecanismo da S3a, por cima dela; migrations `20261101130000..150000`, inversos
  `_down` + `_down_drop` separado (150000: DROP dos 3 gatilhos), gerador `.../mig/gerar-s3b.mjs`):**
  - **17 RPCs** com o portão: Explosão (`baixar_estoque_tecido_corte`, `salvar_explosao_metragem/_aviamento_separar/
    _etiqueta_enviar`, `voltar_modelo_desenvolvimento` — a única INVOKER, grava `modelos` com a GUC `app.explosao_sistema` da S1; no 64º as 2 `salvar_explosao_*` de aviamento/etiqueta PERDEM o EXECUTE de `authenticated`: "Deploy 64º")
    = `producao_explosao`; `reverter_corte_tecido` = PCP Serviços OU Explosão; `salvar_terceirizados` = `producao_terceirizados` OU
    `producao_etapas` (portão logo depois do login, antes da loja do CAD); CQ Pré/Pós (salvar/desmarcar/voltar ao serviço) =
    `producao_cq`; `salvar_direcionamento`/`confirmar_direcionamento` (2 sobrecargas cada; confirmar: logo depois do login, antes
    do `_cq_liberado`) = `producao_direcionamento`. `lancar_modelo` NÃO entrou (S3d). ⚠️ As sobrecargas de 2 args de
    salvar/confirmar_direcionamento já davam 42725 (`_salvar_direcionamento_core` ambígua) ANTES da S3b — a tela usa as de 3.
  - **Verificar #Erro (P-245 A):** `marcar_etapa_verificada` virou plpgsql: exige módulo Criação OU Produção e EDITAR a página da
    etapa (`kanban` = Desenvolvimento OU Planejamento; `terceirizados`/`cq`/`direcionamento`/`lancamentos`/`oficina` = a página
    do setor; outra etapa = qualquer uma das 7). O botão "Marcar verificado" SOME para quem só vê (`VerificarRevisaoBanner` +
    `podeVerificarEtapa`/`PAGINAS_POR_ETAPA` em `RevisaoErro.tsx` = o mesmo mapa do servidor; anti-drift em
    `tests/unit/verificar-revisao-somente-leitura.test.ts`); o aviso do #Erro continua.
  - **Escrita direta:** `cad` só UPDATE em `direcionamento_status/_confirmado_at` (Direcionamento), `sem_acabamento` (PCP
    Serviços), `observacoes_molde` (Oficina OU PCP Serviços) — gatilho por COLUNA; `controle_qualidade` só UPDATE em
    `fotografado_variantes` (Lançamentos); `producao_oficina` INSERT/UPDATE com a página Oficina, sem DELETE; `cq_variantes`,
    `cq_pos_variantes`, `direcionamento_controle`, `lancamentos`, `producao_terceirizados`: o cliente só lê. anon sem escrita
    nas 8. ⚠️ Coluna NOVA que a tela grave direto em `cad`/`controle_qualidade` precisa de `GRANT UPDATE (col)`.
  - Ensaio: `S3B_TXN=1` (aplica a S3a antes se faltar); `voltaS3bSePreciso` (LIFO) roda dentro de `voltaS3a*` e de
    `aplicaS1`/`voltaS1`. Volta **LIFO**: `150000_down` → `140000_down` → `130000_down` (sem validar corpo: a volta do
    `marcar_etapa_verificada` sql não trava `modelos`) → `_down_drop` opcional, ANTES da S3a e da S1 (`20261031130000_down` /
    `20261031120000_down` guardam `confirmar_direcionamento`/`voltar_modelo_desenvolvimento`) e de `20261023100000_down`
    (`salvar_terceirizados`).
- **S3c "Ficha técnica, CAD, M.O. e B3" (mesmo mecanismo, por cima da S3a; independe da S3b; migrations `20261101160000..180000`,
  inversos `_down` + `_down_drop` separado (180000: DROP dos 2 gatilhos), gerador `.../mig/gerar-s3c.mjs`):**
  - **M1 (C-13):** `salvar_modelo_bom` = `criacao_desenvolvimento` (BOM INICIAL — modelo sem nenhuma linha em `modelo_tecidos`/
    `modelo_aviamentos`, card novo e Duplicar — também `criacao_planejamento`); `salvar_cad_completo`, `enviar_modelo_para_cad`,
    `excluir_cad` = Desenvolvimento. **C14:** `prova_comentar/_resolver/_excluir` = módulo Criação + Desenvolvimento;
    `marcar_revisao_por_mudanca` e `marcar_revisao_pendente` (virou plpgsql) = módulo Criação + Planejamento OU Desenvolvimento OU
    Plan. Tecido.
  - **M.O. (P-244 = B):** `salvar_modelo_servico_mo` só para quem EDITA o Planejamento E vê custos (`_pode_ver_custos`) → senão
    42501 `mao_obra_sem_permissao:`. Quem só edita o Desenvolvimento ou o card do Produto Acabado/Importado PERDE. Aprovar/reprovar
    segue em `aprovar_servico_mo` (`producao_servico_aprovacao`, inv. 12). Tela: `podeEditarValorMO`/`CHAVES_VER_CUSTOS`
    (`src/lib/mao-obra.ts`, espelho do SQL) → prop `podeEditarValor` do `MaoObraEditor` (Sheet) e do `MaoObraCardMini` (cards
    PA/PI): sem ela o valor vira texto e somem Adicionar/Remover (aprovar fica); o Salvar não manda a M.O.; nos cards PA/PI
    "ver M.O." = ver custos. Anti-drift em `tests/unit/mao-obra-valor-somente-leitura.test.ts`.
  - **Escrita direta:** `modelo_etiquetas` (Desenvolvimento) e `modelo_observacoes` (Desenvolvimento OU PCP Serviços, C-07) com
    gatilho `trg_aaa_seg_pagina` (página só para o cliente) + **B3 em QUALQUER escrita** (cliente e servidor): `modelo_id`/
    `etiqueta_id`/`cor_id` da mesma loja da linha → P0001 `loja_diferente: <coluna>`; perdem só TRUNCATE. As 12 tabelas da ficha
    que a tela só grava por RPC (`modelo_tecidos`, `_tecido_variantes`, `_tecido_oc_links`, `_aviamentos`, `_grades`,
    `_servico_mo`, `_prova_comentarios`, `cad_tecidos`, `_tecido_variantes`, `_grades`, `_aviamentos`, `_etiquetas`): o cliente só
    lê. anon sem escrita nas 14. **B3 nas RPCs:** `set_artigo_categorias` ignora categoria de outra loja;
    `_plan_tecido_arvore_core` só junta modelo da loja do plano. ⚠️ Teste que semeia vínculo de OUTRA loja de propósito usa
    `semeiaLegadoSemB3` (seg-s3c-helpers).
  - Ensaio: `S3C_TXN=1`; `voltaS3cSePreciso` (LIFO) roda dentro de `voltaS3a*` e de `aplicaS1`/`voltaS1`. Volta **LIFO**:
    `180000_down` → `170000_down` → `160000_down` (sem validar corpo) → `_down_drop` opcional, ANTES da S3a e da S1
    (`20261031120000_down` guarda `excluir_cad`) e de `20261014100000_down`/`20261006100000_down` (`_plan_tecido_arvore_core`).
- **S3d "Planejamento, produtos, Plan. Tecido e importação" (a última da S3; por cima da S3a, independe da S3b/S3c; migrations
  `20261101190000..210000`, inversos `_down` + `_down_drop` separado (210000: DROP dos 3 gatilhos), gerador `.../mig/gerar-s3d.mjs`):**
  - **39 RPCs** com o portão: `lancar_modelo` = Planejamento OU Lançamentos; `conjunto_*` = módulo Criação + Planejamento;
    `salvar_grade_revenda` = Planejamento OU Dev; `salvar_produto_acabado/_importado` (2 cada) = a página do produto OU o
    Planejamento; preço fixo/markup do comprado = a página do produto OU `criacao_planejamento:preco_venda` (C4: o fixo do acabado
    ganhou o módulo); ações do card PA/PI = a página; `importar_*_linha` = `importar`; RPCs do Plan. Tecido = `criacao_plan_tecido`
    (o desfazer pedido ganhou o módulo `entrada_saida`, C8); `salvar/excluir_colecao_mix` (INVOKER; `excluir` virou plpgsql) =
    Plan. Tecido OU Planejamento OU PA OU PI (o EditarMixDialog mora nas 4 telas). `integracao_salvar` não ganha gate: chama o
    `_core` dos preços fixos (C-20). **B3:** `_salvar_plan_tecido_core` grava `modelo_id` de slot de outra loja como NULL.
  - **`modelos` (gatilho `trg_aaa_seg_pagina`, BEFORE I/U/D):** INSERT/DELETE = Planejamento; UPDATE = Planejamento OU
    Desenvolvimento; UPDATE que muda SÓ o `mix_id` = também Plan. Tecido, Produto Acabado e Produto Importado; a GUC
    `app.explosao_sistema` da S1 passa (voltar ao Dev). Perde só TRUNCATE. ⚠️ Tela NOVA que grave `modelos` direto precisa caber
    nesse OU (senão 42501 `sem_permissao_pagina`) — prefira RPC.
  - **Produtos:** `produtos_acabados/_importados` só UPDATE em `mix_id`/`modelo_id` (página do produto OU Planejamento; TAM-1:
    `tamanho_tipo` só pelas RPCs); as 3 filhas e as 13 `plan_tecido_*`: o cliente só lê (o C2 da S4 fica dispensável p/ escrita).
  - **Tela:** markup e preço fixo do comprado no Sheet (`PrecoRevendaBloco`) travam também sem `podeEditarPrecoComprado`
    (PA OU seção de preço — o OU do servidor).
  - **Trava:** ShareRowExclusive em `modelos` (bloqueia escrita, não leitura) e nos 2 produtos, pegas JUNTAS numa tentativa
    atômica (`LOCK TABLE` produtos antes de `modelos`, até 1500ms — acima do `deadlock_timeout`: cancela autovacuum); falhou ou
    deadlock = solta tudo, 1s, de novo (até 3×). Medido: escrita de usuário espera no máx. ~1,5s; num deadlock quem cai é a
    migration. HORÁRIO CALMO. (S3a/S3b/S3c: `lock_timeout` 1500ms no arquivo do gatilho, sem laço; repetir = rodar o arquivo de novo.)
  - Ensaio: `S3D_TXN=1`; `voltaS3dSePreciso` (LIFO) roda dentro de `voltaS3a*` e de `aplicaS1`/`voltaS1`. Volta **LIFO**:
    `210000_down` → `200000_down` → `190000_down` (sem validar corpo) → `_down_drop` opcional, ANTES da S3a/S1, de
    `20261007140000/150000_down` (`integracao_salvar`) e de `20261014100000_down`/`20261006100000_down` (`_salvar_plan_tecido_core`).
    ⚠️ A volta de EMERGÊNCIA da Integração (`20261007140000_down`) faz `DROP FUNCTION integracao_salvar` SEM guarda de md5: com a
    S3d no banco ela passa, e depois o `190000_down` da S3d recusa (função sumiu) — **volte a S3d ANTES** da volta da Integração.

- **S4 "Brechas de módulo" (C1 OTB, C2 Plan. Tecido) — SEM CREATE POLICY (reavaliada sobre a S3; migrations `20261101220000..230000`,
  inversos `_down` + `_down_drop` separado (230000: DROP dos 13 gatilhos), gerador `.../mig/gerar-s4.mjs`):**
  - **C2:** já fechado pela S3d (as 13 `plan_tecido_*` só leitura para o cliente — 12 pela S3d + `plan_tecido_snapshots`, que já
    era — + todas as RPCs de entrada conferem `criacao`); a 220000 RECUSA rodar sem esse estado.
  - **C1:** gatilho `trg_aaa_seg_modulo` (BEFORE I/U/D, INVOKER, só `authenticated`/`anon`; super passa por `tenant_module_enabled`)
    nas 12 tabelas do OTB (`colecoes`, `colecao_subcolecoes/_semanas/_semana_categorias/_pv_itens`, `mix_padroes/_linhas`,
    `otb_simulac*`) = módulo `otb`; em `colecao_mixes` (famílias do Plan. Tecido/Plan. Produto/PA/PI) = módulo `criacao`. Pega
    também as RPCs INVOKER do OTB (`excluir_mix_padrao` não conferia). TRUNCATE sai de `authenticated` e anon perde I/U/D/T nas 13.
    SELECT intacto (Realtime): nenhuma policy nova. ⚠️ Tabela NOVA do OTB precisa do mesmo gatilho.
  - Trava: ShareRowExclusive só nas 13 (pegas juntas, `LOCK TABLE`, até 1500ms, 3 tentativas atômicas); nada em auth/storage.
  - Ensaio: `S4_TXN=1` (aplica a S3d/S3a antes se faltarem); `voltaS4SePreciso` roda dentro de `voltaS3d`. Volta LIFO: `230000_down`
    → `220000_down` → `_down_drop` opcional, ANTES da S3d.

- **S5 "Faxina de privilégios" (ANON-3, PRIV-1, auxiliares do ANON-1; só GRANT/REVOKE; migration `20261101240000`, inverso `_down`
  = a lista EXATA do que a ida tirou; gerador `.../mig/gerar-s5.mjs`):**
  - **anon** não tem mais NENHUM privilégio de tabela em `public`, exceto **SELECT em `system_settings`** (identidade da tela de
    login/Home deslogada; a imagem vem do bucket público `system-identity`, fora do `public`). ⚠️ Tela deslogada NOVA que leia outra
    tabela precisa de `GRANT SELECT … TO anon` (e policy de anon) — senão "permission denied".
  - **authenticated** sem TRUNCATE/REFERENCES/TRIGGER/**MAINTAIN** (PG17: VACUUM/ANALYZE/CLUSTER/REINDEX/LOCK) em todas as tabelas
    de `public`; o default ACL do `postgres` em `public` também perde o MAINTAIN de authenticated (tabela nova nasce `arwd`).
  - Os 4 auxiliares de RLS sem EXECUTE de PUBLIC/anon (nenhuma policy que o anon avalia os usa — conferido por teste).
  - Guarda: ACL NORMALIZADA (aclitems em ordem alfabética) = o antes (estado de depois da S3a..S4) ou o depois, nas 116 tabelas, nas
    4 funções e no default ACL; pós-condição pega tabela nova com grant de anon (aí, gere de novo). O `_down` RECONSTRÓI a ACL CRUA de
    antes (REVOKE ALL dos não-donos + GRANT na MESMA ORDEM, tabela e colunas) — um GRANT simples recolocaria o papel no fim e as
    guardas EXATAS da S2..S4 recusariam. Os inversos da S4 (230000/220000) e o dos grants da S3d (200000) RECUSAM com a S5 no banco;
    o 200000_down da S3d também recusa com o gatilho de módulo da S4 ativo (C2).
  - Trava: só catálogo (medido). Ensaio `S5_TXN=1` (traz a cadeia S3a..S4 em ORDEM SEGURA — funções/gatilhos antes dos grants — se
    faltar); `voltaS5SePreciso` roda dentro de TODO `aplica*`/`volta*` da S1..S4 (LIFO). Volta: `240000_down` ANTES de qualquer
    inverso da S4/S3/S2/S1. Os reaplicar de S3d (210000) e S4 (230000) não pegam trava se os gatilhos já existem.

- **S6 "OCs e front, decisões finais" (P-236 = D7 A; migration `20261101250000_seg_s6_oc_status`, inverso `_down`; gerador
  `.../mig/gerar-s6.mjs`; só CREATE OR REPLACE — trava só catálogo, medida):**
  - **O Salvar NUNCA faz uma OC recebida voltar a encomendada — só o "Desmarcar recebimento"** (`desmarcar_recebimento_oc` /
    `desmarcar_recebimento_oc_etiqueta`, que seguem iguais). `_salvar_oc_tecido_core`, `_salvar_oc_aviamento_core` (2) e
    `salvar_oc_etiqueta` (2) travam a linha da OC (`FOR UPDATE`) e recusam recebido → outro status (inclusive payload SEM
    `status`, que vira 'encomendado') com P0001 `oc_recebida_so_desmarcar:` (ASCII; PT em `mensagemSegS3`). recebida → recebida
    (editar a OC recebida) e encomendada → recebida passam; OC NOVA nasce como vier. P. Acabado/Importado não têm o furo (o
    Salvar não grava status; recebem pela RPC própria). ⚠️ Função NOVA que salve OC com `status` do cliente: mesma recusa.
  - **Tela (OC Tecido/Aviamento/Insumo):** o `status` NÃO é campo do rascunho — segue SEMPRE o do servidor (re-semeado no merge
    do refetch e no P0409); na recusa a tela relê a OC (`invalidateQueries` da key da OC). **OC Tecido, retry automático do
    P0409 (fix B1, receita 2419d0f):** o `mutationFn` lê `draftLiveRef`/`itemsLiveRef`/`statusLiveRef` (nunca a closure do
    clique) e o `onError` faz o merge por `mesclarParaRetryP0409` (`src/components/oc-tecido/retry-p0409.ts`) e grava o estado
    mesclado nos refs ANTES do `mutate`; o `onSuccess` re-baseia no ENVIADO. (Plan. Produto já seguia a receita; Aviamento/Insumo
    não têm retry automático.)
  - ⚠️ As sobrecargas de 3 args estão MORTAS: `salvar_oc_etiqueta(3)` e `_salvar_oc_aviamento_core(3)` são ambíguas com as de 4
    args (que têm DEFAULT), e a wrapper `salvar_oc_aviamento(3)` chama o `_core` ambíguo (42725 sempre). Levaram a checagem
    mesmo assim (conferida pelo texto); aposentar = backlog (o DROP vai para a Faxina, item a item — ver "Backend (out/2026)").
  - **B4:** Tabela de Preço do Sheet — os 2 inputs da estimativa (`custo_simulado`) exigem também `podeEditarCustos`; sem ver
    custos, nem R$/m nem o tecido estimado. **MO-0:** Plan. Tecido mostra "—" (não "R$ 0,00") quando a M.O. vem mascarada.
  - Ensaio `S6_TXN=1` (sem a S3a viva traz a cadeia S3a..S5 pela ordem segura do `aplicaS5`); `voltaS6SePreciso` roda dentro do
    `voltaS5SePreciso` (logo, em TODO `aplica*`/`volta*` da S1..S5). Volta **LIFO**: `250000_down` ANTES da S5 e de tudo abaixo —
    em especial ANTES do `100000_down` da S3a (guarda `salvar_oc_etiqueta`), do `20261029100000_down` da L9 e do
    `20261002100000_down` da Nota (guardam `_salvar_oc_aviamento_core`/`_salvar_oc_tecido_core`).
