# Segurança e permissões

> Leia ao mexer em: RLS, RPC DEFINER, `_core`, EXECUTE, storage, permissão por página/seção, qualquer migration nova.

2. **Storage por tenant** — todos os buckets via `(storage.foldername(name))[1] =
   get_user_tenant_id()`; uploads via `tenantPrefix()`.

9. **Segurança / RPC** — padrão **wrapper + `_core`**: o wrapper checa
   `user_can_view(_pagina)` (dashboards) ou `tenant_module_enabled(_module)` (módulos
   desligáveis) e o `_core` tem EXECUTE revogado. **RPC de ESCRITA em área sensível (Reforço S3, P-231 = D2 A):** o wrapper
   chama `_seg_exige_pagina(<páginas do OU>)` logo depois da checagem de login/módulo e ANTES de qualquer busca (sem oráculo:
   id inexistente e sem permissão dão o MESMO 42501 `sem_permissao_pagina:`); cruzamento entre telas = OU, nunca bloqueio.
   **O servidor chama o `_core`, NUNCA o wrapper** (sem JWT o portão recusa) — função nova que reusa uma RPC por dentro chama o
   `_core` dela. **Exceção (Deploy E): RPC INVOKER que só repassa a outra RPC sob o JWT do usuário chama o wrapper, não o `_core`; ex.: `enviar_explosao_pcp`.** Alcance da D2 A: ver "Reforço de segurança › Alcance". ⚠️ **Revogue dos TRÊS: `REVOKE EXECUTE ON FUNCTION
   public._xxx_core(...) FROM PUBLIC, anon, authenticated;`**. O default ACL do Postgres concede EXECUTE a
   **PUBLIC** (`proacl = {=X/…}`), e `anon`/`authenticated` **HERDAM de PUBLIC** — revogar só de
   anon/authenticated é INÓCUO (o PUBLIC continua). Confira sempre com
   `has_function_privilege('anon'|'authenticated','_xxx_core(args)','EXECUTE') = false`. Pior quando o `_core`
   recebe o tenant/id por **parâmetro** e não valida o chamador (fura módulo E multi-tenant). Regressão real:
   `_estoque_aviamento_core` do M2 revogou só anon/authenticated, PUBLIC ficou → IDOR de leitura cross-tenant
   por anon (corrigido em `20260708170000`; era o CQ Pós de novo, agora documentado certo). Loja inativa = suspensão real
   (sentinela nil → RLS bloqueia + RPCs dão RAISE). `reset_loja`/`excluir_loja` são
   super_admin-only; `_wipe_tenant_core` usa `session_replication_role=replica` (FKs p/
   `tenants` são NO ACTION); super_admins nunca são apagados.
   **Reforço de segurança S1 (out/2026, `20261031130000`/`20261031140000`):** as 52 RPCs DEFINER que o `anon` executava
   perderam o EXECUTE de PUBLIC/anon (authenticated/service_role mantêm o grant explícito) e as funções de GATILHO DEFINER
   perderam o de PUBLIC/anon/authenticated (gatilho segue disparando — EXECUTE só é conferido no CREATE TRIGGER). Os 4
   auxiliares de RLS (`tenant_module_enabled`, `user_can_edit`, `user_can_view`, `meu_tenant_ativo`) perdem PUBLIC/anon na S5
   (`20261101240000`; authenticated/service_role seguem): helper novo usado em policy lida pelo anon precisa de GRANT explícito.
   **Default ACL mudou (PRIV-2):** objeto NOVO criado pelo `postgres` em `public` nasce SEM anon (tabela/sequência/função),
   `authenticated` sem TRUNCATE/REFERENCES/TRIGGER e FUNÇÃO NOVA SEM EXECUTE para PUBLIC (authenticated e service_role seguem
   com X pela entrada de `public`). Consequências: RPC nova já nasce sem anon (o REVOKE dos 3 do `_core` continua obrigatório —
   authenticated ainda ganha X); pós-condição de migration que compare `proacl` de função NOVA não vê mais `=X/` nem `anon=X/`;
   helper novo usado em policy lida pelo anon (hoje só `system_settings`) precisa de `GRANT EXECUTE … TO anon` explícito.
   ⚠️ O `ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` é GLOBAL (vale para TODOS os
   schemas): função/extensão nova criada pelo `postgres` FORA de `public` também nasce sem EXECUTE para PUBLIC (dê o GRANT
   explícito se precisar).
   Anti-drift: `tests/integration/seg-s1.test.ts` (nenhuma DEFINER executável pelo anon além dos 4 auxiliares de RLS) e, desde a
   S5, `tests/integration/seg-s5.test.ts` (nem os 4: o anon não executa NENHUMA função de `public` nem tem privilégio de tabela
   além de SELECT em `system_settings`; authenticated sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN).

12. **Permissão por SEÇÃO** (camada abaixo de "página"; jul/2026) — `PageDef.sections[]` no
    `permissions-catalog.ts` (as keys entram em `ALL_PAGE_KEYS`; o `PermissoesModal` renderiza
    aninhado sob a página). **Custo/preço**: `custo_unitario_modelos` virou WRAPPER que retorna
    `'{}'::jsonb` (custos → "—" em TODOS os 6 consumidores) quando `NOT _pode_ver_custos()`
    (= `user_can_view` de `criacao_planejamento:custos`/`criacao_desenvolvimento:custos`/
    `producao_terceirizados:precos`/`dashboard_custos`/`dashboard_comercial`; admins furam);
    `_custo_unitario_modelos_core` com EXECUTE revogado. **Aprovar mão de obra (ago/2026, POR
    LINHA):** `trg_enforce_maodeobra_aprovacao`/`enforce_maodeobra_aprovacao` (o guard antigo em
    `modelos`) foram **APOSENTADOS** (dropados na mesma migração que instalou o rollup — senão
    bloqueariam o próprio recompute do flag). A permissão `producao_servico_aprovacao` agora é
    enforçada **por linha** em `modelo_servico_mo`: `trg_enforce_servico_mo_aprovacao`/
    `enforce_servico_mo_aprovacao` (BEFORE INSERT/UPDATE) RAISE 42501 se `aprovado` for
    definido/mudar sem `user_can_edit(...)` — **exceto voltar a PENDENTE** (contas certas 8, P-163 A,
    `20261019110000`): linha já decidida (aprovada OU reprovada) cujo `valor` ou serviço muda volta sozinha a
    `aprovado NULL` + motivo limpo, sem exigir a permissão (voltar a pendente não é escalada). O front avisa em âmbar
    ANTES do Salvar (`moLinhaVaiReabrir`, `@/lib/mao-obra`) no Sheet do Planejamento (`MaoObraEditor`) E nos cards de
    Produto Acabado/Importado (`MaoObraCardMini`), trava Aprovar/Reprovar da linha até salvar e o Lançar conta essa
    linha como pendente ("salve antes"); `trg_enforce_servico_mo_del_aprovacao`/
    `enforce_servico_mo_del_aprovacao` (BEFORE DELETE) RAISE 42501 ao apagar linha
    **não-aprovada** sem a permissão (apagar libera o modelo tanto quanto aprovar — mesmo
    furo, mesmo gate; guarda de cascade: não bloqueia se o `modelos` pai já sumiu, ex. exclusão
    do modelo). `salvar_modelo_servico_mo` NUNCA toca `aprovado` (só `valor`/`observacoes`) —
    aprovar/reprovar é sempre via `aprovar_servico_mo`. O flag do modelo é à prova de
    adulteração por construção: `fn_modelo_mo_flag_derivada` **re-deriva em toda escrita** de
    `modelos`, ignorando qualquer `custo_terceirizados_aprovado` vindo do cliente (substitui a
    garantia do enforce dropado). `modelo_mo_resumo` é gated por `_pode_ver_custos() OR
    user_can_edit('producao_servico_aprovacao')` (espelha a superfície do editor/badge — um
    aprovador sem visão de custo não perde a tela) e **mascara `valor`/`total`/`total_aprovado`**
    (`NULL`) quando não pode ver custos. O front só ESCONDE (`canView`/`canEdit`); o banco
    garante a APROVAÇÃO e o RESUMO mascarado — e a TABELA `modelo_servico_mo` está FECHADA no banco (RLS ligada e ZERO policies; medido na cópia local; produção a confirmar no Passo 0): a API não lê nem grava nela direto, só as RPCs acima, que entregam o `valor` conforme a permissão. As outras colunas de custo/preço, essas sim, seguem legíveis (P-230 = D1 A, ver "Reforço de segurança"). Rollout com backfill não-quebra (concede aos que já viam/aprovavam). Ver
    memória `project_permissao_secoes` e `project_mo_por_servico`.

## Reforço de segurança (out/2026; plano `.superpowers/sdd/2026-10-03-reforco-seguranca/plan.md`, releases S1–S6)

- **Custo/preço é ESCONDIDO na tela, NÃO trancado no banco** (P-230 = D1 A, aceito pelo dono): quem não tem "ver custos"
  não vê custo/preço nas telas (`custo_unitario_modelos`/`modelo_mo_resumo` mascaram), mas as colunas de custo e preço
  (`modelos.custo_peca_previsto`/`preco_venda`, `modelo_tecidos.custo_previsto`, `cad_tecidos.custo_cad`, `artigos.preco`,
  `ocs_tecido_itens.preco`, `aviamentos.preco`…) seguem legíveis pela API para qualquer usuário da loja. Gap DOCUMENTADO, não regressão; trancar por coluna seria frente própria (M3 opção B). **Tamanho medido (cópia local, 27/dez):** 24 tabelas com 50 colunas de custo/preço legíveis por quem não vê custo (só colunas numéricas foram varridas; JSON e texto não), e `parcelas` legível sem a página Financeiro (coberto por D2 A, "Leitura em geral"). Decisão do dono mantida; não reperguntar.
- **Kanban manual = a pessoa decide** (P-234 = D5 B) — ver o bloco "Kanban AUTOMÁTICO".
- **Alcance (P-231 = D2 A): permissão de PÁGINA no servidor SÓ nas áreas sensíveis** — dinheiro/Financeiro (S2), OCs e estoque
  de OC (S3a), Produção/Expedição/Explosão (S3b), ficha técnica/CAD/M.O. (S3c), Planejamento, produtos comprados, Plan. Tecido e
  Importar (S3d). **Fora delas a permissão de página segue SÓ NA TELA (decisão, não furo)** — o servidor confere só login, loja e
  módulo:
  - **Cadastros** (artigos/tecidos, aviamentos, insumos, fornecedores, linhas, atributos, Lojas do Direcionamento, endereçamento —
    inclusive `importar_tecido/aviamento/insumo_linha` — só `importar_modelo_linha`/`importar_produto_linha` ganharam o portão
    `importar`, na S3d); só a correção B3 (`set_artigo_categorias` ignora categoria de outra loja).
  - **OTB — EXCEÇÃO, hoje TRANCADO por página (Backend B5, P-258 A, `20261103148000`):** com o módulo `otb` LIGADO, GRAVAR exige
    **EDITAR a página `otb`** no servidor (quem só VÊ recebe `42501 sem_permissao_pagina: otb`; admin da loja e super passam). O portão é o
    `trg_aaa_seg_modulo` das 12 tabelas do OTB (`fn_seg_modulo_otb`: módulo primeiro, página depois) + as 9 RPCs DEFINER do OTB
    (`otb_salvar_colecao`, `otb_confirmar`, `otb_confirmar_pv`, `otb_desconfirmar`, `otb_excluir_colecao`, `otb_importar_colecoes`,
    `otb_atribuir_card`, `aplicar_simulacao_modelo`, `criar_card_simulacao`). Leitura (SELECT, `otb_orcamento`, `sidebar_badges`) não
    muda; o Plan. Tecido segue salvando sem a página OTB (o bump de `colecoes.plan_rev` é DEFINER). Telas: `otb.index.tsx` desabilita
    "Importar coleções existentes"/"Nova coleção" com `useReadOnly()`; mensagem PT via `mensagemSegS3`. Antes da ida, o Passo 0
    (`bk5-passo0.sql`) lista quem perde a gravação (na cópia: 3 usuários da Ave Rara) — avisar o dono.
  - **Config da Loja e Admin** (admin da loja/super pelas RPCs próprias: `salvar_config_loja`, `set_user_permissions`, papéis,
    `kanban_*`), **Dashboards** (leitura; gate de dado por `user_can_view` nas RPCs `dashboard_*`), e a **Distribuição por loja**
    (sem página própria desde a F5b: o dialog grava pelo Salvar do Plan. Tecido, portão `criacao_plan_tecido`).
  - **Leitura** em geral (SELECT por RLS de loja/módulo) e as colunas de custo (D1 A acima).
  - **Mural — NÃO é só na tela: ESCRITA por página/seção E LEITURA por policy no servidor (992000, NO AR no 69º, 23/dez/2026, Version ID `45dc2f7e`; no 68º os wrappers conferiam `criacao_planejamento`):** os 14 wrappers `mural_*` conferem o Ver
    da página `criacao_mural`, a opção da ação (`criacao_mural:<opção>`, seção `soEdicao`) e, nas 4 áreas que mexem no conteúdo do Planejamento, a BASE (editar Planejamento OU Desenvolvimento); mover e aprovar
    NÃO exigem a BASE. A LEITURA entra por policy: as 6 `<tabela>_sel` das tabelas `mural_*` exigem `user_can_view('criacao_mural')` (admin da loja e super admin passam; quem não vê lê 0 linhas e não recebe nada pelo Realtime).
    Começa fechado, sem backfill. Tabela de chaves, decisões e limites aceitos: `modulos-e-papeis.md` › "Mural: permissão PRÓPRIA". Volta e LIFO: `deploys-e-volta.md`.
  - **Exportar › SLA por etapa (pós-F, `20261231999950`; EM CONSTRUÇÃO, NÃO está no ar):** a RPC `exportar_sla_etapas()` entrega os dados do Leadtime do Dashboard (`{ etapas, kanbanOrder, itens, slaServico }`, pelos MESMOS 2 `_core` dele) com o portão do EXPORTAR (`_exportar_exige`: login, loja ativa e `exportar_dados`), SEM o módulo Dashboard e SEM a permissão `dashboard_leadtime` (decisão Q1 do coordenador, 29/dez: o nível "4" do Exportar já entrega os dias por etapa a quem exporta). Tirar o Leadtime de alguém no Dashboard não tira dele o nível SLA do Exportar; quem tem só o Dashboard não recebe da RPC nova (42501). O `_core` novo (EXECUTE só `service_role`) lê a loja da sessão e não recebe loja nem id. Ida/volta: `deploys-e-volta.md`.
  ⚠️ Frente nova não deve supor "o servidor confere a página" fora desta lista.

- **Regra operacional (S5 B3): objeto novo em `public` SÓ por migration (`postgres`).** O default ACL do `supabase_admin` (painel
  do Supabase: Table Editor/SQL do painel como outro papel) ainda dá `anon=arwdDxtm`/EXECUTE a PUBLIC no objeto que ele cria — o
  PRIV-2 da S1 só cobriu o `postgres`. Tabela criada pelo painel nasce aberta para anon (reabre o ANON-3) e faz a pós-condição da
  S5 recusar. Mudar o default ACL do `supabase_admin` é frente própria (exige o papel dono).

## Campos obrigatórios: quem pode chamar o quê (Deploy E, no ar desde o 70º (28/dez); `campos-obrigatorios.md`)

- Toda `_obrig_*` e todo `_core` novo têm `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (invariante 9). **A ÚNICA `_obrig_*` concedida a `authenticated` é `_obrig_conferir_direto`**: o gatilho das gravações diretas é INVOKER (roda como quem gravou) e a chama; sem esse GRANT o gatilho não funcionaria. Por isso ela é a mais defensiva: DEFINER com `search_path = public`, sem login devolve `false` sem olhar nada, só julga card da loja de `get_user_tenant_id()` (qualquer loja, se super admin) e lê a loja da conta de `modelos.tenant_id` no banco, nunca do JSON. O gatilho em si não tem cópia da regra.
- Ninguém passa por cima da trava, nem super admin (C14). A lista de campos que a loja pode exigir só o super admin grava (`obrig_definir_permitidos`; tabela sem policy de escrita). Revogar escrita direta (`modelo_etiquetas`) fica com o dono; o gatilho fecha o furo sem tirar acesso.

## Revisão de segurança, parte (b) (Deploy E, no ar desde o 70º (28/dez); migrations `20261231999800…999890`)

> Ida, volta e o que cada `_down` recusa: `deploys-e-volta.md`. Telas e textos: as áreas citadas em cada item.

- **Admin lendo `audit_log` direto NÃO é furo:** é o mesmo dado que a RPC entrega a ele (o admin já vê custo; a RPC não lhe nega nada). Ver `auditoria.md`.
- **Tabela de backup nasce com RLS e sem grants (999800).** Toda `_bkp_%` de `public` tem RLS ligada, sem policy, e `REVOKE ALL … FROM PUBLIC, anon, authenticated` (a RLS sozinha deixa o TRUNCATE passar). A ida ABORTA (`segb800_bkp_com_grant`) se sobrar grant. Migration que cria tabela de backup já a cria assim. O DROP das `_bkp_*` é da faxina. Anti-drift: `seg-b-rls-todas` (toda tabela de `public` tem RLS). **Passo 0 de todo kit lista tabela de `public` sem RLS** e toda `_bkp_%` com dono e grants.
- **Toda FK de card/produto para cadastro tem checagem de loja (999801).** 6 tabelas no ar (`modelos`, `produtos_acabados`, `produtos_importados`, as 2 de variantes e `categorias_produto`), 40 pares coluna → cadastro, 12 gatilhos (`fn_seg_loja_fk`, `trg_aab_loja_fk_ins/upd`). **Com o Deploy F (71º, em construção; ⚠️ TROCAR NO DIA DO DEPLOY) são 7 tabelas, 41 pares e 14 gatilhos:** a 7ª é `producao_cq_pcp` (`modelo_id` → `modelos`), cujos 2 gatilhos `trg_aab_loja_fk_ins/_upd` a migration `999900` cria (a `999801` não a conhece); a catraca `seg-b-loja-fk-drift.test.ts` confere 7 tabelas, 41 pares genéricos e 47 FKs de coluna única com loja (41 + as 6 de gatilho próprio). Na volta o `_down_drop` da `999900` roda ANTES do da `999801` (`deploys-e-volta.md`). Id de outra loja e id que não existe dão a MESMA recusa (`P0001 loja_diferente: <coluna>`, sem oráculo), para qualquer chamador. As 3 colunas que já tinham gatilho próprio (modelo, categoria do tecido, material do aviamento) seguem com ele. **FK nova de card/produto para cadastro entra no gatilho** (a catraca `seg-b-loja-fk-drift.test.ts` falha senão); a lista congelada `seg-b-loja-fk-pendentes.ts` (230 FKs) é dívida da faxina, não permissão. As 3 funções que LIAM cadastro por id sem filtro de loja (`fn_modelo_markup_congela`, `fn_modelo_ref_auto`, `_ref_montar_sigla`) passaram a filtrar a loja (999802).
- **Vínculo produto ↔ card só por RPC.** Produto novo nasce ligado por `criar_produto_no_card` (999804). A chave `20261231999890` tira de `authenticated` o UPDATE direto de `modelo_id` em `produtos_acabados`/`produtos_importados` (o de `mix_id` fica) e NÃO tem `_down_drop`. O gatilho de vínculo segue como 2ª barreira. **Comentário velho que fica:** o do ramo `produtos_*` de `_obrig_conferir_direto` (996000, DENTRO do corpo da função) ainda diz que `authenticated` tem UPDATE em `mix_id` e `modelo_id`; desde a 999890 é só `mix_id`. Não se corrige: mexer no corpo muda o md5 que outras guardas conferem. Sai na faxina, junto da próxima regeração da função. **A ordem (último passo da ida, primeiro da volta), a recusa do `_down` da S5 e da ida/volta da S3d com a chave viva e o risco da aba antiga do site ficam SÓ em `deploys-e-volta.md`** (bullet da guarda `segb804_chave_viva`; texto único, para não divergir). Detalhe do vínculo: `produto-acabado-importado.md`.
- **`cards_com_oc(uuid[])` (999803)** não tem portão de página nem de módulo: devolve só o nº da OC dos cards DA LOJA de quem chama (login obrigatório: sem login `42501 nao_autenticado`; no máximo 2.000 ids). A trava de excluir card com produto em OC é o gatilho dela: `lacrado.md`.
- **Canais do Realtime só pelo montador de tópico, com presença privada (999805).** Só `src/lib/realtime/topico.ts` monta o nome do canal (`t:<loja>:<canal>`; `t:global:<canal>` só super admin); a PRESENÇA é privada, por policy de `realtime.messages` (formato errado, loja de outra pessoa ou sem login = recusado). Os canais de DADOS ficam PÚBLICOS de propósito (`CANAL_DADOS_PRIVADO = false`: só `postgres_changes`, e a RLS da tabela filtra o evento, EXCETO o DELETE, que chega só com tabela, hora e id: resíduo (2) abaixo). **"Allow public access" do Realtime tem de ficar LIGADO**: desligar derruba o aviso de mudança alheia, sem sinal na tela (P8 não provado). O nome mostrado na presença vem do banco, nunca do payload. Mecânica e provas: `colaboracao-e-carga.md`.
- **Resíduos aceitos (decisão do coordenador; avisar o dono):** (1) dentro da MESMA loja, colega logado mexendo por fora das telas pode aparecer na presença com o nome de outro (só exibição; fechar = presença anunciada pelo banco, frente futura); (2) o evento DELETE do `postgres_changes` não passa pela RLS: outra loja pode receber tabela + hora + id (limitação do Realtime; canal privado não resolve); (3) custo/preço digitado ao vivo chega a colega da MESMA loja sem permissão de custo (coberto por D1 A).
- **O que não se exclui (999803, 999807):** card com produto em pedido de compra e produto com grade real. O super admin também não fura: só passam sem JWT (kit, migration) e o reset e a exclusão de loja (`reset_loja`, `excluir_loja`, só super admin), que apagam com `session_replication_role = replica` e por isso nem disparam o gatilho, de propósito. Regras em `lacrado.md`, `planejamento-sheet.md` e `produto-acabado-importado.md`.
