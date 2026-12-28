# Produto Acabado e Importado

> Leia ao mexer em: `/criacao/produto-acabado`, `/criacao/produto-importado`, revenda, espelho card↔produto, Fluxo de Revenda.

13. **Produto Acabado / Revenda (ago/2026)** — segunda "família" de aquisição além de tecido/
    aviamento: compra peça PRONTA de terceiro pra revender (não fabrica). Entidade
    **`produtos_acabados`** (+`produto_acabado_variantes`, por cor) é **espelho 1:1 com
    `modelos`** via trigger `enforce_unique_fk('modelo_id')` (NUNCA `UNIQUE` — regra "O que NÃO
    fazer"); `modelos.origem='revenda'` (coluna pré-existente) marca o card espelho. **REF**:
    gerada na CRIAÇÃO do produto (nº de 8 dígitos por loja, `_ref_num_digitos`, contador único + sigla — trigger `fn_produto_acabado_ref`)
    e **copiada DIRETO pra `modelos.ref`** quando o card é criado (`criar_card_produto_acabado`)
    — passa por FORA do fluxo `ref_auto`→aprovar da invariante 11. Com a opção "Nascer direto no Desenvolvimento" (PA/PI) DESLIGADA, o card nasce com
    `ordem_criacao_enviada=false`, então `fn_modelo_ref_auto` nunca mexe nele. LIGADA (Deploy E parte c, `20261231999700`; `config-da-loja.md`), o card nasce com
    `ordem_criacao_enviada=true` e a REF do comprado JÁ gravada no nascimento (a do produto, ou a que o próprio gatilho `trg_modelo_00_nasce_dev` gera pela regra
    oficial de comprado quando nasce sem espelho prévio), sem gastar número extra; card PA/PI que nasce sem Categoria só ganha a REF quando a Categoria é preenchida
    (aí o `fn_modelo_ref_auto` usa a sigla de interno — anotado, M-4). **Produto criado A PARTIR de um card que já tem REF** (botão "Criar produto acabado" ou criação
    automática do Salvar, acabado e importado): o produto nasce com a REF DO CARD (`lerRefDoCard`, `planejamento-detail/ref-do-card.ts`) — espelho 1:1, um número só; leitura
    da REF com erro (ou card que não vem) PARA e avisa (nunca cria com `ref` vazia); só o card realmente sem REF segue sem `ref` e o produto gera a dele. **Grupo
    Acessórios** (nome normalizado contém `'acessor'`, `_grupo_eh_acessorio`/`ehGrupoAcessorio`
    espelhados banco↔TS) tem regra própria: grade única `"UN"` (sem tamanho), REF no formato
    2G+3CAT (em vez de 2G+1C+2S) e nº de OC terminando em `ACE`. **OC** (`ocs_p_acabado`):
    **OC com VÁRIOS produtos (R13, out/2026 — ver `oc-varios-produtos.md`)**: o produto mora na tabela de ITENS
    `ocs_p_acabado_itens`, NÃO no cabeçalho; 1 OC por produto garantida por gatilho de ITEM (`trg_ocpa_item_produto_unico`); grade, **por
    item**, em **`grade_detalhe` jsonb** `{"<ordem_variante>":{"<tamanho>":{pedida,recebida,defeito}}}` —
    **estado COMPLETO por save** (o cliente manda o objeto inteiro, sem merge no servidor,
    mesmo padrão de `producao_terceirizados.grade_detalhe`); derivados
    (`valor_bruto`/`valor_total_desconto`/`valor_unitario_real`) **re-derivados no servidor**
    a cada save, nunca confiados do cliente; parcelas com `tipo_oc='p_acabado'`
    (trigger `gerar_parcelas_oc_p_acabado`) **netam contra as já pagas** — espelha
    `_recalcular_parcelas_core` (não o `recalcular_parcelas` mais antigo, que divide o total
    cheio; usar o `_core` como referência ao tocar essa família). **Excluir só via RPC com
    guarda** (`excluir_oc_p_acabado` bloqueia OC `recebido`/parcela paga;
    `excluir_produto_acabado` bloqueia produto com OC vinculada — nenhum `.delete()` cru).
    **Receber** (`receber_oc_p_acabado`, atômico; desde a R13 recebe-se POR ITEM, `receber_item_oc_p_acabado`, e o escritor antigo recusa `versao_antiga:`): materializa `cad` **BARE** (sem
    `cad_tecidos` — não é fluxo de tecido) + `cad_grades` (`grades_planejadas`=pedida,
    `grades_reais`=`max(0,recebida−defeito)`) + `controle_qualidade` **pendente** (só cria se
    não existir — nunca sobrescreve CQ já confirmado; reedições posteriores no PCP só
    regravam `grades_reais`, a trigger de rebaixa do Direcionamento age normalmente sobre
    isso). **CQ/Direcionamento**: as duas listas ampliaram o filtro de entrada pra
    `.or("enviado_cad.eq.true,origem.eq.revenda")` (revenda nunca seta `enviado_cad`, senão
    ficaria inalcançável mesmo com OC recebida); rótulo de variante nas duas telas usa
    `produto_acabado_variantes` como fonte (fallback por `origem==='revenda'`, antes do
    fallback genérico "Variante N"). **Insumos**: consumo revenda entra na aba Estoque do OC
    Insumo por **peças recebidas** (`baixa_revenda` nova CTE em `_estoque_etiqueta_core`,
    casada por etiqueta+cor sem tamanho — BOM de revenda não distingue tamanho) **SÓ enquanto o cad-espelho
    ainda não foi "Enviado para PCP"** (contas certas 6, `20261019100000`): desde a Rota A a revenda passa por
    `enviado_corte` e `_receber_oc_p_acabado_core` materializa `cad_etiquetas` — depois do envio vale o "a enviar" da
    Explosão (`baixa_sem`/`baixa_var`), sem baixa em dobro (caminho manufaturado intocado).
    **Preço/custo**: `modelos.preco_atacado` (novo, ao lado do varejo `preco_venda`);
    `_custo_unitario_modelos_core` ganhou ramo revenda (ativo só quando
    `produtos_acabados.modelo_id` existe) — `previsto` = valor unitário real (bruto − desconto)
    + insumos, sempre disponível; `real` fica `NULL` até a OC vinculada ficar `recebido`
    (aí `previsto===real`); caminho não-revenda intacto byte-a-byte (diff-validado). Helper
    **`_split_maior_resto`** (método do maior resto/Hamilton: Σ resultado sempre ≡ total pedido;
    Σpesos≤0 → split IGUALITÁRIO, não zera) tem espelho TS puro `splitMaiorResto`
    (`src/lib/produto-acabado.ts`, junto de `ehGrupoAcessorio`/`cadeiaValores`/
    `previewRefProduto`/`previewNumeroOc` — os `preview*` só a SIGLA, número sequencial sempre
    vem do banco; `norm3` TS espelha `_norm3` SQL byte-a-byte, só a lista fixa de acentos PT-BR
    do `translate()`, não um NFD genérico — acento fora da lista, ex. ä/ö/ü/ñ, é DESCARTADO
    nos dois lados). **Gap FECHADO (`20260811110000_modgate_produto_acabado.sql`, FF2):** as
    TRÊS tabelas (`produtos_acabados`, `produto_acabado_variantes`, `ocs_p_acabado`) TÊM policy
    `modgate_*` **RESTRICTIVE** de `tenant_module_enabled('produto_acabado')` (confirmado na
    cópia local, `pg_policies`) — módulo OFF bloqueia leitura direta via REST/embed, não só a
    escrita dos WRAPPERS (invariante 9). ⚠️ **Assimetria entre as 3**: `produtos_acabados` e
    `produto_acabado_variantes` têm as 4 (`modgate_sel/ins/upd/del`); **`ocs_p_acabado` só tem 3**
    (`modgate_ins/upd/del` — **SEM** `modgate_sel`). O `modgate_sel` de `ocs_p_acabado` (e de
    `ocs_importado`) foi **DROPADO** depois (`20260916140000_fix_rls_ocs_pacabado_importado.sql`,
    lição do merge colaborativo): o Realtime lê como `authenticated` **sem** contexto de tenant,
    então (assim se achava) um RESTRICTIVE de SELECT fazia o canal `postgres_changes` nunca ficar SUBSCRIBED
    (mesmo padrão de `controle_qualidade`/`ocs_tecido`/`ocs_aviamento`/`ocs_etiqueta`/
    `direcionamento_controle`, que também só têm `tenant_select` PERMISSIVE, nunca modgate no
    SELECT). Ou seja: escrita das 3 tabelas SEMPRE gated por módulo; leitura direta gated nas
    2 primeiras, mas NÃO em `ocs_p_acabado` (decisão registrada, não é regressão — uniformiza
    com o resto do sistema). ⚠️ **Revisto em 05/out (frente Backend, Q-R, `qa-report.md`): a explicação do canal NÃO se sustenta** —
    com o `modgate_sel` RESTRICTIVE de `produtos_acabados`/`produto_acabado_variantes` ativo, numa loja SEM `produto_acabado`, o
    `tenant-sync` ficou SUBSCRIBED com 41 tabelas no `phx_join` e entregou os eventos das outras tabelas. As policies ficam; não
    se decide "não pode RESTRICTIVE de SELECT" por este motivo (o `DROP` de `ocs_p_acabado` segue válido, é só uniformização).
    ⚠️ **Fluxo de Revenda CONFIGURÁVEL por loja (ago/2026, `a342618..efdeea0`, review opus SHIP):**
    3 colunas jsonb novas em `tenant_config` (migração `20260826130000`): `revenda_kanban_colunas`
    (keys de colunas por onde a revenda passa; `[]`=todas), `revenda_kanban_requisitos` (mapa
    coluna→condições, próprio da revenda), `revenda_campos` (visibilidade por seção `s1..s6/prova/
    s-cad/s3e` E campo de Info Básicas `modelista_id/piloteiro1-3_id/data_piloto1-3/data_desenho_
    tecnico/data_aprovacao`). **SSOT = `src/lib/revenda-config.ts`** (`revendaCampoVisivel`/
    `revendaColunaPermitida`/`revendaRequisitos`/`lerRevendaConfig`, puro+testado); os 4 pontos de
    leitura (secOrdem+render das seções, campos do `ModeloInfoSection`, gate `cadMissing`, kanban
    `podeEntrar`/`podeEntrarStatus`) consultam ESSE helper, SÓ quando `origem==='revenda'` —
    fluxo interno byte-a-byte intocado (`isRevenda ? novo : <literal de hoje>`). **Default de
    fábrica esconde os 9 campos + `prova/s2/s-cad`** (`REVENDA_CAMPOS_DEFAULT_OFF`), destravando os
    produtos de revenda que antes travavam no gate de Tecido/CAD/Data. UI = card "Fluxo de Revenda"
    em Config da Loja (gated `modules.produto_acabado`), reusa `RequisitosStatusDialog` com prop
    opt-in `condsIndisponiveis=REVENDA_COND_NA` (7 condições impossíveis p/ revenda esmaecidas).
    ⚠️ Coluna fora de `revenda_kanban_colunas` = BLOQUEADA p/ revenda. Fast-follows: cluster
    "Cronograma & Pilotos" vira caixa vazia qd os campos escondidos; `reqBadge` de completude de
    seção ainda usa requisitos INTERNOS (mostra "falta X" cosmético num card de revenda — só
    display, NÃO trava). ⚠️ O `ModeloDetailPanel` lê tenant_config sob key PRÓPRIA
    `["modelo-tenant-config-grade"]` (NÃO a `tenant-config-grade` do `GradeTamanhosCard`, que
    retorna `string[]` — colisão de shape corrigida em `efdeea0`). Ver memória `project_fluxo_revenda_config`.
    **Paridade PA/PI — Linha e Status do produto (nov/2026; migrations `20261118100000` PA, `110000` PI, `120000` gate; plano em
    `.superpowers/sdd/2026-11-10-paridade-pa-pi-linha-status/`):** (1) **Linha é REFLEXIVA** via `modelos.linha_id`: o `_salvar_produto_*_core`
    grava a Linha no card (`UPDATE modelos`, SÓ com card; last-write-wins, sem check de `rev`) e o front só manda `linha_id` quando a pessoa
    MUDOU (`tocadosLinhaStatus`/`produtoDataParaSalvar`, padrão `tamanho_tipo`) — mandar em todo Salvar sobrescreveria troca feita no
    Planejamento; chave ausente = o servidor mantém. (2) **`status`** (`'pendente'|'reprovado'|null`; coluna nova em `produtos_acabados`/
    `produtos_importados`, `statusProduto` no draft) **só vale SEM card** (com card a posição é a do kanban); null conta como Pendente, e o
    filtro de status trata o produto sem card pela coluna. (3) O seletor Pendente/Reprovado só aparece sem card e é **exclusivo com o selo do
    kanban** (com card, o selo da etapa). (4) **"Criar card" recusa reprovado:** gate no servidor em `_criar_card_*_core` (P0001
    `produto_reprovado_sem_card:`, ASCII; PT em `mensagemProdutoReprovadoSemCard`, `erro-mensagem.ts`) — o lote `criar_cards_*` é TUDO-OU-NADA,
    então o **FRONT filtra antes do RPC** (`elegiveisParaCriarCard`/`textoAvisoReprovadosPulados` em `produto-acabado/shared.ts`, usados nos 2
    Sheets): manda só os elegíveis, avisa dos reprovados pulados e, se TODOS forem reprovados, nem chama o RPC; o P0001 é só rede de
    segurança (aba velha). Banco ANTES do site (site novo + banco velho: Linha/status gravam chave que a RPC antiga ignora); volta = downs
    LIFO (gate → PI → PA), aditivas. Testes: `produto-card-linha-status`, `pa-filtro-status-sem-card`, `pa-draft-linha-status`,
    `criar-card-pula-reprovado` (unit) + `pa-linha-status`/`pi-linha-status`/`criar-card-gate-reprovado` (integração, cópia local).
    **Comprado no Sheet do Planejamento (F3.4, set/2026):** grade cor×tamanho do comprado (revenda
    E importado) tem **fonte ÚNICA** = `useGradeComprado` (`planejamento-detail/useGradeComprado.ts`)
    — mora em `modelo_grades` com `variante_numero` = `ordem` da variante do produto espelho
    (`produtos_acabados` na revenda, `produtos_importados` no importado); lê a origem **SALVA**
    (servidor), não o `draft.origem` ainda não gravado. Grava por `salvar_grade_revenda`
    (revenda) ou pelo `salvar_modelo_bom` (importado — a grade dele grava JUNTO com o BOM, não
    por RPC própria); `salvar_produto_importado` cria/atualiza o produto importado a partir do
    Planejamento (auto-criação). **Enviar à Explosão do comprado (D2 = A)** usa a **MESMA** RPC do
    interno, `enviar_modelo_para_cad` — `_enviar_modelo_para_cad_core` não olha `origem`,
    gate de etapa por `_kanban_status_gate` igual. **`_receber_oc_p_acabado_core` REUSA o `cad`
    já existente** (upsert) em vez de criar um novo — se o comprado já foi enviado à Explosão
    antes de a OC ser recebida, o recebimento não duplica `cad`/`cad_grades`. **`origemComprado`
    × `origemSalva`**: são o MESMO conceito (a origem gravada no servidor, `modeloData?.origem`/
    `kanbanCard.modeloKanban.origem` — nunca o `draft.origem` tocado e ainda não salvo) com
    **nomes DIFERENTES em dois blocos do mesmo componente** (`PlanejamentoDetail.tsx`) só para
    não colidir: `origemComprado` no bloco da grade/BOM do comprado, `origemSalva` no bloco
    "Mover para…" do kanban — não são dois conceitos opostos, é o mesmo valor lido 2×.
    ⚠️ **Card só recebe do produto o que MUDOU (P-136 A, release 5, migration `20261016100000`)** —
    `_salvar_produto_acabado_core` copiava nome/categoria/subcategorias pro card espelho
    INCONDICIONALMENTE em toda chamada com `modelo_id` (sem `IS DISTINCT FROM`), então qualquer
    save do produto (mesmo de um campo qualquer) anulava uma edição de Categoria feita nesse
    meio-tempo pelo Sheet do Planejamento. Fix: cada coluna só vai ao card se de fato mudou NESTE
    save (`v_x_final IS DISTINCT FROM v_x_atual`), com `FOR UPDATE` no SELECT do "antes" pra
    fechar a corrida entre o SELECT e o UPDATE na mesma txn. Rollback é LIFO: o inverso de
    `20261016100000` roda ANTES do de `20261014100000` (Tamanho em nos cards). Ver relatório
    `.claude/worktrees/fix-pa-sync/.superpowers/sdd/2026-09-29-pa-sync/report.md`.
    **Categoria do card → produto espelho (P-137 A, release 6, migrations `20261017100000` gatilho + `20261017110000` backfill):**
    o Sheet do Planejamento passa a propagar Categoria/Grupo/Sub1/Sub2 do card ao `produtos_acabados`/`produtos_importados`
    espelho — `trg_modelo_espelho_categoria` (`fn_modelo_espelho_categoria`, DEFINER; complementa o espelho Nome/REF). Regras:
    copia SÓ o que MUDOU no card, coluna a coluna (`IS DISTINCT FROM`); o **grupo acompanha a categoria**; **NULL no card
    NUNCA é copiado** (não apaga valor do produto); **subs que não pertencem à categoria nova são LIMPAS** no produto (fecha o
    achado H1 do G-MIGRATION: sub órfã de outra categoria); mudança só de sub só copia se o produto tem a MESMA categoria;
    categoria sem grupo não copia nada. **Acessórios↔outro grupo em produto COM OC é RECUSADO** (`P0001
    categoria_acessorio_com_pedido:`, ASCII, PA e PI — grade `UN`/REF `ACE` não migram com pedido aberto); pré-checagem no front
    em `src/lib/categoria-card-produto.ts` (`usePlanejamentoSave` + `BulkEditDialog`, mensagem em `erro-mensagem.ts`).
    `_salvar_produto_acabado_core` NÃO foi tocado (P-136 intacta). Backfill único: produtos divergentes hoje são alinhados,
    o estado anterior fica em `_bkp_p137_backfill` (+ helpers DEFINER revogados `_p137_backfill_rodar`/`_desfazer`; divergente
    acessório+pedido é PULADO). Auditoria: o filtro de entidade ganhou Produto Acabado/Importado. **Volta em 2 passos**:
    `_down_neutraliza.sql` (só neutraliza o gatilho — CREATE OR REPLACE da função, NÃO pega trava em tabela nem em
    login/storage: é o freio de emergência) e depois o `_down` completo (LIFO: backfill antes do gatilho; o DROP TRIGGER dele
    pega AccessExclusive em `modelos` E em ~23 tabelas auth/storage/realtime até o COMMIT → horário calmo). Plano/relatórios:
    `.claude/worktrees/p137/.superpowers/sdd/2026-09-30-p137/` (plan.md, report.md, G-MIGRATION.md, review-front.md).
    **Categoria do tecido / Material do aviamento no produto comprado (Release I3a, out/2026, `20261030100000`; P-218 A +
    correção do dono):** `produtos_acabados` e `produtos_importados` ganham `categoria_tecido_id` (FK `categorias_tecido`) e
    `material_aviamento_id` (FK `materiais_aviamento`) — nullable, FK **NO ACTION**, índices parciais `WHERE … IS NOT NULL`, sem
    backfill. **Regra do GRUPO:** o card de grupo Acessórios (`_grupo_eh_acessorio`/`ehGrupoAcessorio`) mostra "Material do
    aviamento"; os demais, "Categoria do tecido" — as 2 colunas existem sempre; quem lê (a Integração, I3b) escolhe pelo grupo
    ATUAL do produto. `_salvar_produto_acabado_core`/`_salvar_produto_importado_core` gravam as 2 SÓ quando a chave vem em
    `_dados` (padrão `tamanho_tipo`; vazio LIMPA; id de outra loja = P0001 PT) e ficam FORA da trava de identidade com OC e da
    trava da Integração (campo informativo, P-219 A; `fn_integracao_trava_espelho` não olha). Gatilho de loja
    `trg_pa_cat_material_tenant`/`trg_pi_cat_material_tenant` (`fn_produto_cat_material_tenant`, BEFORE INSERT OR UPDATE OF as 2,
    EXECUTE revogado dos 3) recusa id de outra loja (P0001). `_replicar_produtos_*_core` COPIA as 2 (ruling); `_limpar_produto_*_core`
    ("Limpar produto") ZERA as 2 (ruling). Checagem de uso do Cadastro › Atributos (`cat_tecido`/`mat_aviamento`) passa a contar os
    2 produtos — excluir categoria/material em uso é bloqueado pela FK. Volta: `_down` devolve os 6 textos e NEUTRALIZA o gatilho
    (colunas e valores ficam); `_down_drop` separado (DROP TRIGGER prende auth/storage — horário calmo; exige o `_down_drop` da
    I3b antes, porque `_integracao_extras` lê as colunas).

- **Distribuir por loja no comprado PA/PI (`20261223100000_dist_pa_pi`, aplicada em hotfix antes do 54º):** `produto_acabado_variantes`/
  `produto_importado_variantes` ganham `distribuicao jsonb` (CHECK objeto; mesma forma do interno), gravada pelos `_salvar_produto_*_core`
  POR VARIANTE (chave ausente no item = PRESERVA o que a variante já tinha); dialog no card PA/PI (`ProdutoCard`/`ProdutoImportadoCard`).
  Volta: `_down` devolve os 2 `_core` (colunas ficam inertes).

- **Requisitos dos comprados PA/PI com TODOS os campos do Sheet + `"não se aplica"` (Deploy D Item 3; `20261231910000`):** o card "Fluxo de Revenda" em Config da Loja vale para ambos os comprados (**Produto Acabado / Revenda** e **Produto Importado**) e lista todas as **61 condições** do catálogo (todos os campos do Sheet). As 7 condições que não existem em PA/PI (`REVENDA_COND_NA` ⇄ `public._kanban_cond_na_comprado()`: `tecido_planejado`, `tecido_com_variante`, `grade_todas_variantes`, `cad_preenchido`, `enviado_cad`, `grade_cortada_lancada`, `molde_preenchido`) aparecem esmaecidas com o selo `"não se aplica"` em `RequisitosStatusDialog` **e** são avaliadas como `true` no servidor (`_avaliar_condicoes_kanban_core`) quando `origem IN ('revenda', 'importado')` — mesmo padrão de `_kanban_cond_na(tenant)` para módulos desligados. `fornecedor_definido` usa `_sku_fornecedor_modelo(m.id)` e funciona para interno, PA e PI (com gatilhos de fila em `produtos_acabados` e `produtos_importados`). Anti-drift em `tests/integration/requisitos-pa-pi.test.ts`.

## Campos obrigatórios no Produto Acabado e no Importado (Deploy E, no ar desde o 70º (28/dez); regras em `campos-obrigatorios.md`)

- O Salvar de cada produto (`salvar_produto_acabado`, `salvar_produto_importado`; uma chamada por produto) é uma porta da trava: o produto recusado fica como "editado" e os outros do lote seguem salvando. A tela confere lendo o card NA HORA (condição + posição; `src/lib/obrigatorios/leitura-fresca-card.ts`) e mostra o aviso com produto e campos acima dos botões; leitura falhou = o servidor decide. A M.O. dos cartões avisa "preencha no card do produto" (`salvar_modelo_servico_mo` sempre confere).
- **Produto Acabado:** preço + produto numa gravação só (`salvar_produto_acabado_com_preco`; tudo ou nada, "Nada foi salvo"); canal de preço FECHADO com preço editado recusa o Salvar inteiro; esvaziar um preço exigido não passa pela prévia (o banco julga). O Importado não precisa: o preço já vai dentro do `_dados`. Banco: preço fixo não nulo em `_preco` com `_dados.markup_<canal>` não nulo no mesmo canal (ou markup de `_preco` diferente do de `_dados`) é recusado com `preco_invalido`; a tela manda o markup NULL nesse caso.
- Só se preenchem pelo Sheet do card: Coleção, Subcoleção e Lançamento (e, no Importado, Categoria e Subcategorias); mexer neles pela tela do produto, com obrigatório vazio, é "outra mudança". A Lista tipo Excel e a grade do comprado (`salvar_grade_revenda`) têm trava dura, sem a regra 3 (R2).

## Grade do PA/PI ↔ card em MÃO DUPLA (Deploy E, parte d, "E2"; no ar desde o 70º (28/dez) — migrations `20261231999710…999760`)

> Spec `docs/superpowers/specs/2026-12-26-grade-pa-pi-mao-dupla-design.md`; plano com o mesmo nome em `docs/superpowers/plans/`; ledger `.superpowers/sdd/2026-12-26-grade-pa-pi-mao-dupla/progress.md` (os rulings T1…T14 citados abaixo moram lá). Ida/volta/Passo 0: `deploys-e-volta.md`.

**Invariante 13, versão E2:** o produto (`produtos_acabados`/`produtos_importados` + variantes: `qtd`, `qtd_total`, `grade_proporcao`) e o card (`modelo_grades`, `variante_numero` = `ordem` da variante) são UMA grade só: mudou de um lado, o outro acompanha NA MESMA transação, sem botão. Só o núcleo de ORIGEM chama o espelho (chamada explícita, nunca gatilho): não há eco nem ping-pong. Produto sem card, ou card sem produto, só tem o próprio lado. O "Aplicar ao modelo" SAIU (a RPC `aplicar_produto_ao_modelo` recusa `aplicar_ao_modelo_aposentado`; o DROP fica para a faxina).

**Quem manda na grade de um produto (`_grade_comprado_dono`; espelho TS `donoDaGrade` em `src/lib/grade-comprado.ts`).** Hierarquia do dono: grade REAL (Expedição/CQ) › OC › produto ↔ card. Quem está abaixo nunca muda quem está acima.

| Estado | Quando | Quem edita a grade PLANEJADA |
|---|---|---|
| `real` | item da OC do produto recebido, OU CQ do card confirmado (mesmo sem OC: a tela só vê isso pela recusa `grade_real_existe`) | ninguém; telas mostram "Planejada × Real" (Real SÓ do CAD, `cad_grades.grades_reais`; sem real lançada: "—" e "A grade real ainda não foi lançada.") |
| `oc` | há item de OC ENCOMENDADO (vale o status do ITEM, não o da OC inteira) | só a OC; produto e card só leem ("Ajuste pela OC nº X.") |
| `livre` | nenhum dos dois | produto e card, em mão dupla |

Ir para a Explosão NÃO é estado (E-d1; ver `explosao-cad-loss.md`). Lacrado (`lacrado.md`) e custo fechado (`custo-preco-markup.md`) valem POR CIMA, com as travas que já existem; a trava é de dado, não de papel (super admin não fura).

**Escritores e classes** (o anti-drift lista todos e se recusa a passar com um escritor novo sem a chamada do espelho; `tests/integration/e2-grade-*.test.ts`):

| Escritor | `livre` | `oc` / `real` |
|---|---|---|
| criar card, Replicar, `importar_produto_linha` | nasce igual ao produto; o complementar NÃO muda `qtd` de variante existente (sem espelho) | idem |
| `_salvar_grade_revenda_core` (Sheet/Lista/Exportar/inicial do PA), `_salvar_modelo_bom_core` (Sheet do PI), `_salvar_cad_completo_core` (CAD; em card comprado NUNCA chama `_poda_variantes_cad`) | confere a proporção + card→produto | recusa `grade_pela_oc: <nº da OC>` / `grade_real_existe` (a real do CAD segue livre, como hoje) |
| `_aplicar_sim_no_modelo_core` | RECUSA card comprado, `sim_so_card_interno` (desvio da spec 6.6: a simulação é de tecido) | idem |
| `_salvar_produto_*_core` | produto→card por `_e1_grade_gravar` (diff, preserva a Programada, herda Lacrado e custo fechado) | recusa mudança de grade (`grade_pela_oc`); o resto do produto salva |
| `salvar_oc_*_itens` | — | OC→produto→card (`oc-varios-produtos.md`) |
| `999755` (gatilhos em PA e PI) | `vinculo_com_oc`: soltar ou trocar `modelo_id` com estado ≠ livre; `card_ja_tem_produto`: um card tem no máximo 1 produto (PA OU PI) | idem |
| gatilho em `modelos` (`trg_aac_e2_origem_oc`) | troca de Origem: `origem_com_oc` (com OC ou real) e `origem_e_grade_juntas` (comprado→interno na MESMA chamada em que a grade muda) | idem |

**Proporção (`_grade_comprado_confere`, espelho TS `linhaNaProporcao`/`refazerLinhaPeloTotal`; paridade em `tests/integration/e2-grade-ts-sql.test.ts`).** Cada cor: a linha tem de ser `_pa_grade_variante(grupo, proporção, Σ linha)`; fora disso P0001 `grade_fora_proporcao: v<ordem> esperado <json>` e a tela diz "Verifique a proporção." (cor marcada + linha certa + "Usar sugestão"). Acessórios `{UN: n}` sempre passa; cor na proporção com outra quantidade é aceita (muda a cor e o total). Produto sem proporção positiva e grade que MUDA = `grade_sem_proporcao` ("Defina a proporção no produto antes de preencher a grade."); salvar sem mudar a grade sempre passa. Entrada malformada falha fechada (`grade_linhas_invalidas`, `grade_total_invalido`); outra loja = 42501 `grade_comprado_sem_posse`. Textos de TODAS as recusas: `mensagemGradeComprado` em `erro-mensagem.ts` (a mensagem do `RAISE` é só ASCII).

**Comportamentos que não são óbvios (registrados no Manual):**
- **Card→produto:** grava `qtd` = Σ da linha e `qtd_total` = Σ das cores, sem mudar peso, cor nem distribuição; cor do card sem variante = `grade_cor_sem_variante` (cor se cria no produto ou na OC; a proporção não muda pelo card). **Cor zerada** (todos os tamanhos 0 ou linha ausente) vale `qtd` 0: a variante FICA no produto e a meta PROGRAMADA daquela cor SOME (o card não guarda linha sem peça; já era assim no card, T2-m1); a Programada das outras cores e a grade real não são tocadas.
- **Peso:** a OC NUNCA muda o peso de variante existente; cor NOVA nasce com o peso do item (ou 0) e a Auditoria registra os "Pesos" em chave de texto (T4-c4b). Com OC ou recebido o peso fica SÓ LEITURA na tela (T11-p). Quem pedir "Redistribuir por peso" refaz as quantidades pelo peso e perde a mudança vinda do card (ação explícita, a tela mostra antes).
- **PI:** o núcleo exige Σ cores = `qtd_total` como o PA; a tela do Importado bloqueia Σ ≠ total (`validarDraft`). Rateio por peso continua só no preenchimento automático. Distribuição por loja: o banco não valida (como hoje); a tela do produto mostra o aviso de "não fecha".
- **Origem:** card com produto em estado ≠ livre NÃO troca de Origem (`origem_com_oc`); trocar Origem e grade juntas pede dois passos (`origem_e_grade_juntas`). A tela desabilita o Select de Origem com OC ou real, com o motivo. Troca de origem EM MASSA (Editar em massa) com OC mostra a mensagem GENÉRICA de recusa, não a da E2 (N2, conhecido).
- **Criação do produto pelo Salvar do card e pelo botão "Criar produto acabado"** (`usePlanejamentoSave.ts`, `useRevendaPlanejamento.ts`, `produto-sem-card.ts`, `criarProdutoNoCard`): UMA chamada, `criar_produto_no_card` (ver "Produto ↔ card só por RPC", no fim). Se o produto não nasce: "O card foi salvo, mas o produto não foi criado." mais o motivo traduzido; `card_ja_tem_produto` sai só com o texto de sempre. NÃO existe mais exclusão compensatória: recusou, nada foi criado. A conferência da outra família roda mesmo com o módulo PI desligado.
- **OC chegando no meio da edição:** o dono muda ao vivo (Lista, Sheets do PA/PI, card): a grade do rascunho é DESCARTADA com aviso (molde do lacre) e o dono é relido depois de `grade_pela_oc`/`grade_real_existe`. O **Exportar** devolve ao valor salvo a célula recusada por OC/recebido, com aviso (T10-x). O **Salvar em lote** da Lista nomeia a linha que falhou como "REF – Nome". Item de OC sem produto: "Item sem produto: preencha a grade cor a cor."; cor sem nome: na grade da OC sai "<ordem> · —"; "Cor <posição na lista do produto, de 1 em diante>" é só do Exportar e da janela de confirmação da Explosão (T12-b/c); na Lista e no card, "Cor <número>" só aparece na mensagem de recusa quando a tela não acha o nome da cor.
- **Auditoria:** evento "Grade" visível a todos (quantidade de grade NÃO é dado de custo), chaves da casa `Grade v<n> <tam>` (+ "Cores" com filtro de loja e "Pesos" em texto); o evento card→produto fica na tabela do PRODUTO (T3-c1); autor = quem salvou, motivo "grade espelhada do produto/do card/da OC nº X" (T2-c4/c6).
- **Ordem de travas (anti-deadlock):** card (advisory → `modelos FOR UPDATE`) → produto → item da OC. Cruzamentos raros dão 40P01/55P03 sem gravar errado (repetir).
- **Rev:** cada lado tem o seu; a troca dá 1 bump no outro. Quem está com o outro lado aberto recebe `P0409` e recarrega.

**Acerto único na ida (`999760`; `_e2_grade_acerto_lista`/`_rodar('sim')`/`_desfazer()`; backup `_bkp_e2_grade_*`; autor "sistema (acerto da ida E2)"):** com OC vale a OC (pedida→produto→card); sem OC vale o produto (→card). Pula e lista: lacrado, custo fechado (`pula_lacrado`, `pula_custo_fechado`), `pula_anomalia` (posse/loja/vínculo duplo PA+PI/item de outra loja), `pula_oc_invalida` (item sem cores, grupo ≠ produto, cor de outra loja), integrado com cor diferente. Vale E-d4: a real PROVISÓRIA acompanha (4 PA hoje); "nunca escreve grades_reais" lê-se "nunca escreve a real CONFIRMADA (recebimento/CQ) nem com CAD enviado" (T7-r1). O desfazer só por ordem do dono e só onde o estado ainda é o "depois".

## Produto ↔ card só por RPC; o que não se exclui (Deploy E, parte (b) segurança, no ar desde o 70º (28/dez); a chave `999890` só liga depois da conferência do dono; `20261231999803`, `999804`, `999807`, `999808`, `999890`)

- **Criar e ligar (999804):** `criar_produto_no_card(_familia 'pa'|'pi', _modelo_id, _dados)` (wrapper: login → módulo da família → página, EXECUTE só `authenticated`) + `_criar_produto_no_card_core` (fechado). O núcleo confere, nesta ordem: card DA LOJA (`P0002 nao_encontrado: modelo`, igual para card inexistente e de outra loja) → trava card antes do produto → origem coerente com a família (`vinculo_origem`) → card sem produto em NENHUMA família (`card_ja_tem_produto`) → cria o produto pelo núcleo de `salvar_produto_*` → liga. Qualquer recusa desfaz TUDO. A Auditoria ganha "criar Produto" e "editar Modelo" (REF copiada ao card) com o autor do JWT. O núcleo NÃO chama `_obrig_antes/_obrig_depois` (paridade com o caminho de antes; os obrigatórios valem na troca de coluna do kanban). A chave `999890` fecha o UPDATE direto de `modelo_id` (ver `seguranca.md`); teste que precisa ligar por UPDATE direto chama `comVinculoDireto` (só casos de gatilho; pino de privilégio nunca).
- **Recusas do vínculo:** `vinculo_origem_interno` (gatilho `trg_aad_vinculo_origem` em PA e PI: produto FORA de `livre`, com OC ou grade real, não liga a card de origem Interno, para todo chamador; o gatilho trava o card com FOR SHARE antes de ler a origem) e `loja_diferente` (card, produto ou cadastro de outra loja; `cadastro-e-importar.md`).
- **`oc_card_interno` (gatilho `trg_aad_oc_card_interno` no ITEM da OC, com JWT):** produto de card de origem Interno não entra em pedido (Fazer pedido, `salvar_oc_*_itens`, `vincular_oc_*`). A troca de origem para Interno com produto LIVRE segue PERMITIDA (regra da E2 e da tela, R-8): a recusa vem quando alguém tenta pedir o produto; voltar a origem libera. Corrida "trocar a origem × Fazer pedido": o gatilho trava o card (FOR SHARE) antes de ler a origem; o resultado é `oc_card_interno`, `origem_com_oc` ou `40P01` raro (nada grava; a tela diz "Outra pessoa salvou ao mesmo tempo. Tente de novo."). Sem JWT (kit, migration) passa. Textos: `erro-mensagem.ts` (`TEXTO_OC_CARD_INTERNO`).
- **Produto com grade real não se exclui (999807; dono, 27/dez):** estado `real` (item de OC recebido OU CQ confirmado, mesmo sem OC) → `excluir_produto_*` recusa com `P0001 produto_com_grade_real`: "Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído." (`TEXTO_PRODUTO_COM_GRADE_REAL`). Vale também para o super admin; sem JWT passa; os `_excluir_produto_*_core` não mudaram (fixados por md5). Item recebido segue vencendo pela recusa de sempre ("Desvincule a OC"). **Resíduo da corrida CQ × excluir produto (M-5):** o gatilho lê o estado sem travar a linha, então confirmar o CQ e excluir o produto AO MESMO TEMPO pode deixar o CQ confirmado e o produto apagado (sem teste de 2 conexões). **Comportamento conhecido (pré-existente):** `excluir_cad` apaga o CQ confirmado junto com o CAD, e o produto volta a poder ser excluído (com autor na Auditoria); estender "a grade real manda" ao CAD é decisão do dono.
- **Item de OC recebido não se desliga do produto (999808; dono, 27/dez):** `trg_aae_item_recebido_produto` (BEFORE UPDATE do produto nos itens da OC do PA e do PI) recusa trocar ou zerar o produto de item com `status = 'recebido'` (`P0001 item_recebido_produto`: "Este item da OC já foi recebido e não pode ser desligado do produto.", `TEXTO_ITEM_RECEBIDO_PRODUTO`). Vale para o super admin; sem JWT passa. Ligar um item avulso legado já recebido a um produto segue permitido e fica irreversível. Sem gatilho de DELETE: protegido pela falta de GRANT e pelos `_core` (detalhe em `oc-varios-produtos.md`). **Telas (T16):** com o item recebido, "Desvincular OC" fica em cinza com o motivo no "i", e o diálogo "Excluir produto?" do PA e do PI mostra `TEXTO_PRODUTO_COM_GRADE_REAL` sem o botão Excluir (`itemDaOcRecebido`, `src/lib/oc-produto-vinculo.ts`). Produto recebido em OC então não tem saída: não sai da OC e não se exclui.
- **Card com produto em OC não se exclui (999803):** `lacrado.md` e `planejamento-sheet.md`. Tecido em OC (`modelo_tecido_oc_links`) fica FORA dessa trava.
- **Manual:** o Planejamento (excluir card, produto criado já ligado) e os verbetes de Produto Acabado e Importado (card Interno, grade real); `tests/unit/manual-seguranca-b.test.ts`.
