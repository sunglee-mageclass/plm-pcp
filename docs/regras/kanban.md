# Kanban e Reprovado

> Leia ao mexer em: condições, etapas, kanban automático, fila, predicado único de Reprovado.

**Motor de regras do kanban (transição de status no Desenvolvimento):** requisitos de ENTRADA
por status (todos em E). SSOT do catálogo de condições = `src/lib/kanban-condicoes.ts` (config
e enforcement leem daí; NÃO duplicar em doc). Avaliação por modelo na RPC `avaliar_condicoes_kanban`;
config guarda `tenant_config.kanban_requisitos[status_key]` (coluna PRÓPRIA — `status_kanban` só
guarda as colunas do board, `requisitos` NÃO é campo aninhado nele, apesar do nome sugerir).
**Ao adicionar condição/módulo:** catálogo TS + branch na RPC — o **teste anti-drift** (Vitest,
`tests/integration/kanban-condicoes.test.ts`) falha se as chaves não casarem. Enforcement no
Select de status E no arraste (colunas inválidas esmaecidas). Atualizar este bloco + a memória a
cada mudança (papel do `docs-keeper`). ⚠️ A condição `servico_aprovado` (key histórica,
label **"Aprovação de custo"**, módulo **Planejamento**) foi REPONTADA (jul/2026) p/
`coalesce(modelos.custo_terceirizados_aprovado,false)` — null/false não liberam; key MANTIDA
(requisitos já configurados + anti-drift seguem). **Sem mudança de chave em ago/2026**: o flag
virou boolean DERIVADO de `modelo_servico_mo` por trigger (invariantes #8/#12), mas a condição
continua lendo a MESMA coluna/key — catálogo, RPC e anti-drift inalterados. Condição `grade_todas_variantes` (Desenvolvimento):
toda variante do Tecido 1 tem `modelo_grades.grade_total > 0` (mais estrita que `grade_preenchida`).
**Auditoria + 2 condições novas (ago/2026, `20260812140000_kanban_cq_liberado_grade_cortada.sql`):**
revisadas TODAS as ~33 condições do catálogo contra o schema vivo — nenhuma lê coluna/tabela morta,
nenhuma remoção necessária (nenhum tenant tinha key obsoleta em `kanban_requisitos` de qualquer forma).
Adicionadas: **`cq_liberado`** (módulo CQ) — espelha o gate único `_cq_liberado`/`cqLiberado()`
(`src/lib/cq-status.ts`, já usado por Direcionamento/Lançar/Lançamentos): Pré confirmado E (só se
há serviço pós-costura ATIVO) Pós confirmado; reusa o helper SQL `_cq_liberado(uuid)` já existente
(20260718300000) — preferir esta a `cq_pos_confirmado` sozinha, que nunca libera modelo sem
pós-costura (`status_pos` fica 'pendente' pra sempre nesse caso, então bloquearia esses modelos
pra sempre se configurada como requisito isolado). **`grade_cortada_lancada`** (módulo Serviços) —
bloco-fonte de confecção (PL/Oficina, `detalhado`+`ativo`, resolvido por `_resolver_fonte_confeccao`,
feature Grade Cortada) tem `cortada > 0` em alguma célula do `grade_detalhe`; opt-in — só faz
sentido pra loja que usa a quantidade detalhada por tamanho×variante, modelo sem bloco-fonte nunca
satisfaz (mesma classe do `anexo_croqui`). **Variantes de gatilho de "Aprovação de custo" (Fase 3B,
set/2026, `20260906140000_kanban_mo_variantes_gatilho.sql`):** além de `servico_aprovado` (toda MO
aprovada; relabel "— aprovada"), 2 keys NOVAS lendo direto `modelo_servico_mo`: **`servico_mo_decidido`**
(nenhuma linha pendente — reprovada JÁ conta como decidida; vacuosamente true sem linha, paridade c/
`servico_aprovado`) e **`servico_mo_preenchido`** (≥1 linha com `valor>0`; false sem linha). Todas
módulo Planejamento/seção s5. Catálogo (37 chaves)+RPC+anti-drift atualizados. O tipo `Condicao`
ganhou campo `aviso?` (armadilha em âmbar no RequisitosStatusDialog) + descrições PT em todas.
**2 chaves novas (set/2026, `20260909120000`) — Catálogo agora 39:** **`enviado_para_pcp`**
(módulo `cad`, = `cad.enviado_corte`, "saiu da Explosão"; revenda satisfaz ao Enviar para PCP) e
**`separar_enviar_preenchido`** (módulo `cad`; metragem tecido OU qtd a separar aviamento OU qtd a
enviar etiqueta `cad_etiquetas.quantidade_enviar` > 0). Ver [[project_revenda_explosao_servicos]].
Candidatas descartadas: preço de venda já existe como
`preco_venda_preenchido`; "produto acabado vinculado" (revenda) não faz sentido — a revenda segue
fluxo/requisitos PRÓPRIOS (`revenda_kanban_*`). ⚠️ A antiga nota "`origem='revenda'` nunca seta
`ordem_criacao_enviada=true` (0 linhas)" CAIU: a L4 (out/2026) achou 53 revendas COM ordem enviada na Ave
Rara (54 na cópia), e o funil do Dashboard usa `ordem_criacao_enviada` para QUALQUER origem (ruling L4 1). **`cad_confirmado` APOSENTADA → `cad_preenchido` (ago/2026,
`20260812150000_kanban_cad_preenchido.sql`):** 1ª rodada só trocou o LABEL de `cad_confirmado`
("CAD confirmado (enviado ao corte)" → "CAD — enviado ao corte"); o dono then decidiu que a
SEMÂNTICA em si estava errada — o marco correto não é "enviado ao corte" (isso é Serviços/CQ
downstream), é a **seção "4. CAD" do card de Desenvolvimento** (`ModeloDetailPanel`, accordion
`s-cad`, `CadTecidosSection.tsx`) estar PREENCHIDA. Semântica nova = **key nova**: `cad_confirmado`
removida do catálogo E da RPC (nenhum tenant tinha configurado — sem migração de config), key
**`cad_preenchido`** entra no lugar (label "CAD (Desenvolvimento) preenchido"). **Predicado
ajustado da proposta inicial após investigação** (autorizado explicitamente pelo dono): a proposta
era checar `cad_grades.grades_planejadas` não-vazia, mas `enviar_modelo_para_cad`
(`_enviar_modelo_para_cad_core`) copia a grade do BOM pra `cad_grades` NO MESMO INSTANTE que seta
`enviado_cad=true` — checar isso ficaria redundante com a condição `enviado_cad` já existente. Os
ÚNICOS campos que aquela RPC deixa ZERADOS até entrada manual (na tela PCP > CAD) são
`cad_tecidos.tamanho_folha` e `cad_tecido_variantes.quantidade_folhas`/`metragem_planejada` —
exatamente os 3 campos editáveis do `CadTecidosSection.tsx` ("Tamanho da folha", "Qtd Folhas",
"Metr. Planejada"). Predicado final: `EXISTS` variante do CAD do modelo com **tamanho_folha OU
quantidade_folhas OU metragem_planejada > 0**. Testado transacionalmente: CAD sem folhas → false;
CAD com ≥1 folha/metragem → true; sem CAD → false. **Rótulos revisados contra as telas atuais**
(ago/2026): `enviado_cad` → "Enviado à Explosão" (bate com filtro/tooltip do kanban),
`servico_finalizado` → "Serviços finalizados" (bate com o badge "Finalizado" de PCP > Serviços),
`cq_confirmado`/`cq_pos_confirmado` → batem com os botões "Confirmar Recebimento" (antes "Confirmar Controle de Qualidade", renomeado no Deploy F)/
"Confirmar CQ Pós" e as abas "Pré (costura)"/"Pós (acabamento)" — sem mudança. `direcionamento_feito`
(key mantida) teve o label trocado p/ **"Direcionamento — separado"**, alinhado ao badge "Separado"/
toast "Direcionamento confirmado — Separado" de `expedicao.direcionamento.$modeloId.tsx`.

**Condição de módulo desligado = "não se aplica" (Modularidade, P-254 A; T3 `20261103120000` + F4):** a condição que depende de
módulo que a LOJA não tem vale `true` — o card segue, não trava por algo que a loja não faz. Mapa M5 (10 chaves, `Condicao.requer`
no catálogo TS ≡ `_kanban_cond_modulos()` no SQL ≡ anti-drift): as 4 da Explosão exigem Criação + E&S; as 6 da Produção exigem
Produção; `lancado` fica fora. **A regra mora no AVALIADOR SQL ÚNICO** (`_avaliar_condicoes_kanban_core` faz `|| _kanban_cond_na(tenant)`,
que usa `_tenant_modulo_ligado` — sem JWT e sem atalho de super admin) **e no espelho TS `condicoesForaDoModulo(modules)`**
(`src/lib/kanban-condicoes.ts`, só `false` explícito desliga, igual ao SQL); NENHUMA outra função recalcula condição — a derivação
(`statusDerivado`), o arraste (`destinoDrop`), `faltandoPara`, o selo "Faltam X dados" e a cascata leem o mapa que a RPC devolve, e
por isso não mudaram. Tela: o diálogo de requisitos da Config da Loja esmaece/trava a condição fora do módulo (selo "não se aplica
(módulo X desligado)"; a já gravada continua gravada e volta a valer ao religar; não dá para abrir exceção para o que não se
aplica). ⚠️ **A REF revelada por um avanço "não se aplica" NÃO reverte quando o módulo é religado** (a posição derivada volta, a REF
não — coerente com "REF revelada não volta"); `salvar_loja` re-enfileira o recálculo SÓ quando `modules` muda de verdade
(1º Salvar só do nome pode re-enfileirar por diferença crua — inofensivo). No 1º recálculo pós-deploy e a cada mudança de módulos
podem andar cards e revelar REFs: o Passo 0 do kit lista antes.

**Kanban AUTOMÁTICO (F1/F2, set/2026, `supabase/migrations/2026093*_kanban_auto_*`):** chave
POR LOJA `tenant_config.kanban_automatico` (default `false`) — a **ÚNICA** porta de escrita é a
RPC `kanban_definir_automatico(_ligar)` (retorna `{ligado,mudou,lote_id,snapshot,cards_movidos}`);
qualquer outro UPDATE de `tenant_config` que tente mudar essa coluna é barrado pelo gatilho
**BEFORE INSERT/UPDATE `trg_kanban_chave_protegida`/`fn_kanban_chave_protegida`**, que só deixa
passar com a GUC de transação `app.kanban_chave='rpc'` (setada pela própria RPC). Com a chave
LIGADA, **coluna do board COM requisito configurado em `kanban_requisitos[status_key]` =
AUTOMÁTICA; SEM requisito (lista vazia) = MANUAL** — `Reprovado` é **SEMPRE manual**, mesmo com
requisito configurado nela (ignorado na cascata). **Derivação = caminha as colunas automáticas do
fluxo, na ordem, e PARA na 1ª que falha** (`_kanban_derivar_puro` no SQL, espelho puro
`statusDerivado` em `src/lib/kanban-auto.ts` — mesmas fixtures dos dois lados, anti-drift em
`tests/integration/kanban-auto.test.ts`); "fixado" = o card está numa coluna MANUAL diferente da
entrada do fluxo (parado de propósito numa etapa manual, não por falta de requisito). O recálculo
NÃO é síncrono: qualquer UPDATE nas ~26 colunas de `modelos` (ou tabelas-filhas do BOM/CAD que
alimentam condições) que possa mudar a derivação enfileira o modelo em
**`kanban_recalculo_fila`**, e um **CONSTRAINT TRIGGER `trg_kanban_processar_fila` `DEFERRABLE
INITIALLY DEFERRED`** processa a fila só no **COMMIT** da transação (`fn_kanban_processar_fila` →
`_kanban_aplicar(...,'auto',...)`; erro no recálculo vira só `WARNING`, nunca derruba o COMMIT que
o disparou). Movimentos manuais (arraste, "Mover para…") vão por `kanban_mover(_modelo_id,_para)`
(chave desligada → `P0001`); a prévia "N cards vão mudar" (+ REFs reveladas) é
`kanban_previa_recalculo(_cfg)`, sem gravar. **Histórico** (`modelo_kanban_historico`) ganhou
`origem` (`manual|auto|config|restauracao`) e `lote_id`; escritas `'auto'` dentro de **10 s** da
anterior (mesmo modelo) **colapsam** — um recuo/avanço transitório dentro da janela não deixa
rastro (D13/D14 do plano F1). **Com a chave ligada, o recuo automático NUNCA acende `#Erro`**
(decisão do dono, 23/set) — ele só devolve o card à coluna a que pertence; `#Erro` LEGADO
pré-existente não é apagado pelo motor (só por ação manual, como hoje). **Gates por POSIÇÃO** (REF
automática — invariante #11 — e Enviar à Explosão/`enviar_modelo_para_cad`) usam, com a chave
ligada, a posição **DERIVADA** (`alvo`), não o status gravado — `statusParaGate` em
`kanban-auto.ts` / `_kanban_status_gate` no SQL (G-inicial #6, decisão 10). **EXCEÇÃO: Reprovado (Dev OU
Planejamento) NÃO tem posição** — o gate é NULL e nada passa (REF não revela, Explosão não libera), com a chave
LIGADA OU DESLIGADA (P-190 A + L3 round 2; ver "Achados MÉDIOS + LEVES"). Desligar restaura via
`kanban_previa_restauracao`/`kanban_restaurar` (lê `kanban_snapshot`, guardado ao ligar/mudar
config); ambas as tabelas novas (`kanban_snapshot`, `kanban_recalculo_fila`) são
RLS-ligada-sem-policy + `REVOKE ALL` de PUBLIC/anon/authenticated — só RPC `SECURITY DEFINER` lê.
Revenda/comprado usa fluxo e requisitos PRÓPRIOS (`revenda_kanban_colunas`/
`revenda_kanban_requisitos`, sem exceções). **REGRA (P-234 = D5 B, Reforço de segurança, 03/out): com a chave
DESLIGADA (modo manual) quem decide a coluna é a PESSOA** — os requisitos de entrada valem só na tela (Select/arraste);
`fn_kanban_status_guard` sai cedo de propósito e o servidor NÃO exige requisito no modo manual (não é furo; quem quer a
regra no servidor liga a chave). **Exceção desde o Deploy E (D9): o teto dos campos obrigatórios vale também com a chave desligada, no banco** (o gatilho da gravação direta recusa `obrigatorios_faltando_mover`; ver a seção "Campos obrigatórios" no fim deste arquivo). ⚠️ **ARMADILHA:** com a chave ligada e
`revenda_kanban_requisitos` **vazio**, TODA coluna do fluxo da revenda vira manual (sem requisito
configurado nela) — a derivação nunca avança além da entrada, então REF/Enviar à Explosão nunca
liberam por derivação, nem "Mover para…" ajuda (o motor ainda governa o gate por posição).
**Configurar os requisitos da revenda ANTES de ligar a chave numa loja que usa Produto
Acabado/Importado.** (Release 9, kanban #9: o dialog de ligar o Kanban automático e o do Salvar avisam em âmbar quando
`produto_acabado` está ligado e `revenda_kanban_requisitos` está vazio; atalho rola até `#fluxo-revenda-card`.)

**Filtro "Etapa do kanban" no Planejamento (release 4/API, `09fa206c`):** multi-select junto
dos demais filtros (`useFilterState`); opções = colunas do board da loja na ordem + "Lançado";
usa a MESMA função pura `etapaDoModelo`/`etapaFiltroId` (`src/lib/kanban-auto-ui.ts`) que já
alimenta o selo `EtapaKanbanBadge` no card — filtro e selo nunca divergem, inclusive
revenda/importado (fluxo próprio de `etapaDoModelo`).

- **Reprovado = UM predicado** (Achados MÉDIOS + LEVES, out/2026; P-213 A): Dev OU Planejamento, `ehReprovadoStatus` em `src/lib/reprovado.ts` (`ehReprovado` de
  `plan-tecido/calc.ts` delega a ele; não reimplementar; os gates por posição — `statusParaGate`, Enviar à Explosão, par do gate no
  Dev — usam `ehReprovadoNoGate`, do MESMO arquivo, com `trim` ≡ `_kanban_norm`). **SQL canônico:**
  `lower(coalesce(status_desenvolvimento,''))='reprovado' OR lower(coalesce(status_planejamento,''))='reprovado'` (OTB, dashboards,
  estoque, Plan. Tecido). Grafias que as funções ANTIGAS ainda usam (Modularidade T4: o CHECK `lower(btrim)` nas 2 colunas e o helper
  `_modelo_eh_reprovado` tornam as 4 grafias EQUIVALENTES pelo dado — ver "Modularidade (out/2026)"): kanban/gates/REF = `_kanban_norm` (lower+btrim); Integração compara o lado do Planejamento case-sensitive
  (`coalesce(status_planejamento,'')='reprovado'` em `_integracao_base`/`_integracao_ler`/`integracao_marcar`/`integracao_previa`/
  `integracao_listar`). SQL NOVO usa `_modelo_eh_reprovado(sd, sp)` SÓ em função SECURITY DEFINER (EXECUTE revogado: de função INVOKER/policy dá 42501 — use o predicado minúsculo inline) (ou `_kanban_norm` se for gate por posição). Efeitos: sai da necessidade de tecido do Plan. Tecido e da Demanda
  (P-198), EXCETO o já enviado ao corte, que continua contando tecido; sai do Poder de venda e das Pendências (P-212) mesmo
  cortado; sai do Realizado, custo e contagem da OTB (P-209); sai da reserva de estoque (tecido e aviamento); no Dashboard vira o
  balde "Reprovados" e sai do Comercial (P-215); NUNCA revela a REF nem passa o gate da Explosão, com a chave do kanban
  automático ligada ou desligada (P-190 A + L3).

- **Kanban/REF/SKU (L3; Achados MÉDIOS + LEVES, out/2026):** DELETE da fila dentro do bloco protegido. Siglas só letras; formato da REF exige "numero". Réplica de
  SKU só dentro da mesma família. P-210 A: exceções ocultas. P-211 A: prévia + revelar no salvar da Config. Salvar a etapa da
  REF junto com o kanban é RECUSADO. Card que SAI de Reprovado no Planejamento só revela a REF na PRÓXIMA mudança
  relevante do card: `fn_modelo_ref_auto` (BEFORE UPDATE) consulta `_kanban_status_gate`, que lê a linha GRAVADA (ainda
  reprovada) — nada revela "sozinho" na hora (aceito na re-review L3, preocupação 2).

- **Condição `data_lancamento_real_preenchida` (Deploy C Item 4; `20261231840000_modelos_data_lancamento_real`):** mantida `data_lancamento_preenchida` (rótulo `"Data de Lançamento (planejada) preenchida"`) para compatibilidade com regras existentes e adicionada `data_lancamento_real_preenchida` (`"Data de Lançamento Real preenchida"`) em `CONDICOES`, `_avaliar_condicoes_kanban_core`, `_corvo_mapa_permissao`, Corvo (`alvos.ts`/`permissao.ts`/`useCorvo.ts`) e gatilho `trg_kanban_fila_upd_dlr` em `public.modelos` (`AFTER UPDATE OF data_lancamento_real`).

- **Todos os campos do Sheet + `"não se aplica"` para comprados PA/PI (Deploy D Item 3; `20261231910000_requisitos_kanban_todos_campos_pa_pi`):** catálogo `CONDICOES` ampliado de 38 para **61 chaves** (+23 campos do Sheet: `subcolecao_preenchida`, `lancamento_semana_preenchido`, `mes_definido`, `ano_definido`, `ncm_preenchido`, `titulo_pagina_preenchido`, `keywords_preenchidas`, `descricao_produto_preenchida`, `peso_preenchido`, `dimensoes_preenchidas`, `lacrado_fechado`, `fornecedor_definido`, `ref_preenchida`, `skus_gerados`, `preco_atacado_preenchido`, `preco_anterior_preenchido`, `custo_fechado`, `preco_varejo_fechado`, `preco_atacado_fechado`, `molde_preenchido`, `insumo_definido`, `fotos_referencia_anexadas`, `shooting_feito`). Em `src/lib/kanban-condicoes.ts`, `REVENDA_COND_NA` (7 chaves: `tecido_planejado`, `tecido_com_variante`, `grade_todas_variantes`, `cad_preenchido`, `enviado_cad`, `grade_cortada_lancada`, `molde_preenchido`) é espelho 1:1 de `public._kanban_cond_na_comprado()` (IMMUTABLE, `SECURITY DEFINER`, EXECUTE revogado): em `_avaliar_condicoes_kanban_core`, quando `coalesce(m.origem, 'interno') IN ('revenda', 'importado')`, todas as chaves de `_kanban_cond_na_comprado()` retornam `true` ("não se aplica" = cumprido automaticamente, mesmo padrão de `_kanban_cond_na(tenant)` para módulos desligados), e `RequisitosStatusDialog` exibe o selo `"não se aplica"` (esmaecido, não togglável). Gatilhos de fila: `trg_kanban_fila_upd_campos_d` em `modelos` + `trg_kanban_fila_{ins,upd,del}` em `modelo_skus`, `modelo_etiquetas`, `produtos_acabados` e `produtos_importados`. Corvo (`alvos.ts`, `permissao.ts`, `_corvo_mapa_permissao`, `data-corvo-alvo` no Sheet) e selos (`selos-secoes.ts`, `selos-bom.ts`) cobrem 61/61 chaves com anti-drift. Volta: `_down` (só catálogo, sem trava) + `_down_drop` (horário calmo).

- **Requisito "Ajustes resolvidos" (`ajustes_prova_resolvidos`; pós-F, 29/dez/2026; `20261231999940_kanban_ajustes_prova_resolvidos`; EM CONSTRUÇÃO, não está no ar):** o catálogo passa a **62 chaves**. Passa quando o card NÃO tem fio de topo (`parent_id` nulo) com `resolvido = false` em `modelo_prova_comentarios`: `not exists (select 1 from public.modelo_prova_comentarios pc where pc.modelo_id = m.id and pc.parent_id is null and not pc.resolvido)`, no bloco Desenvolvimento de `_avaliar_condicoes_kanban_core` (18 chaves; o comentário diz "27 chaves (54 args)"). É o mesmo predicado do contador da seção (`useProvaAbertosCount`). Card sem nenhum comentário passa; resposta aberta sob fio resolvido NÃO conta (só o fio de topo se resolve: `prova_resolver` recusa resposta com "Fio não encontrado"). Reabrir o fio volta a reprovar. Catálogo: `modulo: "desenvolvimento"`, `secao: "prova"`, sem `requer`; fora de `REVENDA_COND_NA` e de `_obrig_catalogo`.
  - **Comprado (revenda/importado) NÃO é "não se aplica":** com fio aberto a condição é `false`, como no interno. A seção "Ajustes na Prova" vem desligada por padrão no Fluxo de Revenda (`REVENDA_CAMPOS_DEFAULT_OFF` tem `prova`): com ajuste em aberto no comprado, a loja precisa mostrar a seção lá para resolver (o aviso do catálogo e o Manual dizem isso).
  - **Gatilhos de fila (a tabela só tinha `trg_colab_bump`, que não enfileira):** `trg_kanban_fila_ins/_upd/_del` em `modelo_prova_comentarios`, por STATEMENT, com tabelas de transição `novas`/`antigas`, chamando `fn_kanban_fila_por_modelo()`. Comentar, resolver, reabrir e excluir reavaliam o card no COMMIT (só com o kanban automático ligado e o card com a Ordem enviada e não lançado, como as outras condições). A ida NUNCA apaga gatilho: cria só se não existir e recusa um de mesmo nome com outra forma; o `DROP TRIGGER` fica só no `_down_drop`.
  - **Auditoria:** a mesma migration liga o gatilho padrão `audit_modelo_prova_comentarios` (`fn_audit`, por linha) na tabela: comentar, resolver/reabrir e excluir (inclusive o fio aberto) deixam autor e hora no `audit_log` (`auditoria.md`).
  - **Corvo:** `alvos.ts` leva à SEÇÃO `prova` (`noSheet("secao", "prova", …)`; sem marca de campo, o fio é uma lista); `permissao.ts` = `qualquer(DEV)` e a linha no mapa SQL `('ajustes_prova_resolvidos', '', 'qualquer', 'criacao_desenvolvimento')`: quem resolve é quem edita o Desenvolvimento (`prova_resolver` exige a página e o módulo Criação). `CONDICOES_SECAO_SHEET.prova` só alimenta o alvo do corvo: a seção segue com UM selo (o contador `SeloProvaBadge` no Sheet; o acordeão do Dev tem o dele e não chama `reqBadge("prova")`).
  - **Tela:** comentar, resolver e excluir em `ModeloAjustesProvaSection` também invalidam `modelo-condicoes-kanban`, `plan-ficha-condicoes`, `plan-kanban-cond`, `desenv-condicoes`, `modelos-desenvolvimento` e `modelos-planejamento` (o card pode andar ou voltar). "Resolver" funciona com a seção liberada pelo "Editar" num card já enviado à Explosão: a RPC não olha o envio e o `fieldset` só trava com `devBloqueado`.
  - **O que NÃO fecha (conhecido):** (a) o AUTOR do fio aberto pode excluí-lo (`prova_excluir`) e o requisito passa sem "Resolver" (a exclusão agora deixa autor e hora na Auditoria, ver abaixo); (b) fio importado (`user_id` nulo) só sai por "Resolver"; (c) no modo manual o servidor não exige requisito (P-234): vale só na tela; (d) resolvido o fio, o card anda (REF revelada, envio feito) e reabrir não desfaz isso ("REF revelada não volta"); (e) quem ligar o requisito com o kanban automático verá os cards com ajuste aberto recuarem (a prévia do recálculo mostra antes).
  - **Volta e ordem (LIFO com a 999600):** a 999940 fica POR CIMA da 999600 no avaliador e no mapa. Com ela viva, o `_down` da 999600 e o da 910000 RECUSAM, e a ida da 999600 também. Soltar e religar o freio dos obrigatórios depois dela exige o `999940_down` antes e reaplicar a 999940 no fim. **O `999940_down` RECUSA enquanto alguma loja exigir a chave** em qualquer dos 4 lugares (`kanban_requisitos`, `revenda_kanban_requisitos`, `kanban_requisitos_excecoes` e `explosao_requisitos`; sem ela no mapa a coluna que a exige travaria todo card da loja e o "Enviar à Explosão" seria recusado): o Passo 0 da volta conta as lojas que usam a chave; com alguma, **ANTES de voltar o site** tire o requisito no site NOVO (Config da Loja) ou deixe a 999940 viva (o site 71º funciona com ela). **Depois de voltar o site não dá mais para tirar:** o editor do 71º não mostra a chave e a preserva ao salvar. O override `app.confirmo_volta_ajustes_prova` **nunca serve para uma volta comum**: é só do roteiro do freio dos obrigatórios (religar o freio e reaplicar a 999940 logo em seguida: `psql -c "SET app.confirmo_volta_ajustes_prova='sim'" -f …_down.sql`, SET de sessão, no mesmo `psql` do `-f`; `deploys-e-volta.md` › "Pós-F"). Detalhe de md5, ida e volta: `deploys-e-volta.md` › "Pós-F".

## Campos obrigatórios e o teto da coluna (Deploy E, no ar desde o 70º (28/dez); D9, R6, R8; detalhe em `campos-obrigatorios.md`)

- "Obrigatório a partir da coluna X" vira, sozinho, requisito para SAIR dela: o card não avança com obrigatório vazio da coluna atual ou das anteriores. Não entra em `kanban_requisitos` (coluna com requisito vira automática; os dois mecanismos ficam separados). **Teto** = 1ª coluna do fluxo com exigido vazio; **limite** = a mais adiantada entre o teto e a coluna atual. Voltar e Reprovado são livres; card já adiante não recua; sair do Reprovado vai até o teto (decidido só por `_obrig_destino_ok`).
- **Motor** (`_kanban_derivar_lote`, que também alimenta a prévia, o gate de status e a fila): teto silencioso, só baixa o alvo, nunca erro. **R6:** limite em coluna MANUAL → o card para na última coluna automática antes dela (sem nenhuma, fica onde está), sem ficar fixado, e volta a andar sozinho ao preencher o campo; quem quiser arrasta o card até a coluna manual (e dali ele não sai com o campo vazio). Card preso à mão na coluna exigida não é solto enquanto faltar o campo.
- **Arraste e "Mover para…"** com a chave LIGADA: `kanban_mover` devolve `acao = 'bloquear_obrigatorio'` com os campos que faltam (o "soltar" vai só até o limite). Com a chave DESLIGADA o `UPDATE` direto de `status_desenvolvimento` é recusado pelo gatilho (`obrigatorios_faltando_mover`): exceção à regra P-234 do modo manual. Na tela, "Mover para…" mostra a coluna desligada com "Preencha antes: …"; o arraste bloqueado é reconferido com o card lido na hora (`src/lib/obrigatorios/quadro-fresco.ts`) e, se a leitura falha, o servidor decide; o quadro do Desenvolvimento se atualiza ao vivo (`desenv-condicoes` no Realtime de `modelos`). O espelho TS da conta (`saida.ts`, `saida-kanban.ts`) é preso a `posicao_cliente_igual_banco`.
- **Restaurar o kanban** (desligar a chave): `kanban_restaurar` e a prévia `kanban_previa_restauracao` usam a mesma conta (`_kanban_restaurar_destinos`): cada card volta até a coluna do retrato, nunca além do limite; a prévia mostra "fica em <coluna> — falta: <campos>".
- **R8:** o card que GANHA posição (Ordem de Criação liga; sai do Reprovado) ou TROCA a origem (interno ↔ comprado) é julgado como entrada, só pelo teto (`fn_obrig_ganha_posicao`, no COMMIT). Desfazer o lançamento não é julgado. Leitores do gate (REF automática, Regerar REF, Integração, Enviar à Explosão) herdam o teto.
- Diferente dos requisitos do kanban (condição para ENTRAR numa coluna, por loja e por coluna) e dos obrigatórios da Integração (outra tabela e outra tela).
