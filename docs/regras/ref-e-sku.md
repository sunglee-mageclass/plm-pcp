# REF e SKU

> Leia ao mexer em: `fn_modelo_ref_auto`, Formato do SKU, Tamanho em, botões Regerar.

11. **REF automática do modelo** — ao CHEGAR em Desenvolvimento (`ordem_criacao_enviada=true`) a REF
    é gerada por trigger `fn_modelo_ref_auto` (`BEFORE INSERT/UPDATE`, DEFINER): sigla = Grupo (2
    iniciais; multi-palavra = inicial de cada, "One Piece"→OP) + Categoria (1ª letra) + Subcategoria1
    (2 letras se 1 palavra; inicial de cada palavra se 2+, "Manga Curta"→MC) + nº de 8 dígitos (contador
    ÚNICO por loja de 10000000, `pg_advisory_xact_lock` por tenant). **Piso = "Começar em" da loja** (contas certas 9,
    P-162 A, `20261019120000`): os 3 embrulhos `_modelo_ref_next_num`/`_produto_acabado_ref_next`/
    `_produto_importado_ref_next` passam `_ref_num_inicio(tenant)` a `_ref_next_global` (GREATEST(ultimo+1, piso): só
    sobe; REF já emitida nunca muda). `_ref_num_inicio` é TOLERANTE: só `^[0-9]{1,18}$` vale, qualquer outro valor em
    `ref_config.num_inicio` cai no piso 10000000 (config ruim nunca derruba o salvar/criar PA-PI). Prévia = RPC só
    leitura `ref_proximo_numero(_num_inicio bigint DEFAULT NULL)` (não consome; anon sem EXECUTE). Guardada na **coluna sombra
    `modelos.ref_auto`** enquanto NÃO 'aprovado' (nº fixo na chegada; sigla RE-SINCRONIZA com grupo/cat/
    subcat — a subcategoria só é definida durante o Dev); ao **aprovar** copia `ref_auto → ref` (só se
    `ref` vazio). Assim toda exibição lê `modelos.ref` (vazio até aprovar = "só exibida quando aprovado")
    e o campo segue editável (REF manual, fora do padrão `[A-Za-z]+[0-9]{8}`, nunca é re-sincronizada nem
    sobrescrita). Helpers `_ref_norm`/`_modelo_ref_sigla`/`_modelo_ref_next_num` com EXECUTE revogado (#9).
    **Etapa de revelação CONFIGURÁVEL (ago/2026, `20260817180000`):** a cópia `ref_auto → ref`
    (e a exibição do campo no card) já não é fixa em 'aprovado' — acontece quando o modelo ATINGE a
    etapa `tenant_config.ref_exibir_status` (ou posterior na ordem do board; ausente/órfã ⇒ 'aprovado').
    Mesma régua "a partir da etapa" do Envio à Explosão: SQL `_ref_exibir_gate` (usado pelo trigger) +
    front `refCampoVisivel` (`src/lib/kanban-status.ts`, delega a `podeEnviarExplosao`) que gate a
    exibição; Config da Loja tem o 2º marcador (ícone Tag) por linha no bloco "Status do Kanban".
    TODO o resto da invariante segue: nº fixo, sigla re-sincroniza, REF manual nunca sobrescrita.
    **Release 9 (R9 kanban #8/#19):** REF JÁ gravada (`modelos.ref`, via `refSalva`) aparece sempre no Sheet, mas só é
    EDITÁVEL a partir da etapa configurada; a lista do Planejamento passa ao card só a `ref` oficial, nunca a `ref_auto`.
    Ver memória `project_modelo_ref_auto`.

**SKU automático + SKU em prévia (F3.5a/F3.5b, set/2026, migrations `20261003100000`/
`20261005110000`/`20261006100000`/`20261006120000`, deploy 26/set):** nova seção "4. Códigos" no
Sheet do Planejamento (`CodigosSecao.tsx`) mostra REF + **"Tamanho em"** (Letra/Número —
`modelos.tamanho_tipo`, agora **obrigatório no produto**, DEFAULT `'letra'`; **sem padrão da
loja** — a chave legada `tenant_config.sku_config.tamanho_padrao` é ignorada) + a tabela de SKUs
por variante×tamanho (`modelo_skus`) + botão **Regerar**. **Formato do SKU** configurável em
Config da Loja (`FormatoSkuCard.tsx`): partes `ref`/`cor_base`/`cor_apelido`/`tamanho` na ordem
escolhida + separadores; siglas de cor em `cores`/`cores_apelido`, siglas de tamanho por LADO em
`tenant_config.tamanhos_sku`. Montagem espelhada byte a byte banco↔TS
(`src/lib/sku-montar.ts` ⇄ `public._sku_*`, anti-drift `tests/fixtures/sku-casos.ts`): sem
acento, MAIÚSCULO; falta de sigla (cor base ou tamanho) BLOQUEIA a linha (`faltas`); apelido sem
sigla cai para a cor base (`aviso`, não bloqueia). **SKU em prévia:** "Regerar" não grava direto —
devolve uma prévia só-leitura com assinatura; o Salvar do card manda essa assinatura para
`aplicar_skus_modelo`, que confere se nada mudou (REF/"Tamanho em"/grade/cores) e só então grava,
senão `RAISE P0409 previa_desatualizada` (mensagem ASCII — ver a regra de "RAISE 5xx só ASCII" na
seção de Colaboração). Detalhe: `mapeamento-campos-calculos.md` §17.1–§17.2. ⚠️ **`tenant_config.sku_config`
tem a chave `cor_no_nome` (`'cor_base'|'cor_apelido'`, release 4/API — ver invariante #14) além das
partes/separadores de sempre; `partes: []` (loja "Sem formato") continua significando ausência de
formato — `_skus_plano`/`_skus_matriz_ref_tipo` tratam esse jsonb como **NULL** mesmo com `cor_no_nome`
guardado dentro dele (senão a loja sem formato não teria onde guardar a escolha da cor no nome).
⚠️ **"Tamanho em" editável nos cards (release 5, migration `20261014100000`):** o toggle Letra/
Número deixou de ser exclusivo do Sheet do Planejamento — Plan. Tecido, Produto Acabado e
Produto Importado ganharam o MESMO `TamanhoEmToggle` no card, nas duas direções com o
Planejamento (trocar em qualquer tela reflete nas outras). **Vaga sem card do Plan. Tecido guarda
a escolha** (`plan_tecido_slots.tamanho_tipo`, P-119 A) — o card nasce com ela ao materializar; o
valor do produto é entregue ao card em "Criar card" e depois o campo do produto some (a fonte
passa a ser o card). Toggle **escondido em Acessórios** (grade sempre "UN"). Travado pela
Integração (invariante #14 — a trava sempre cobre `tamanho_tipo`); numa aba desatualizada, a
trava reverte no PRIMEIRO erro (não precisa de um 2º Salvar). Aviso âmbar quando o produto já tem
SKUs gerados (trocar o lado não regenera sozinho). O anel de presença do radio sobe até um
ancestral `role=radiogroup` marcado com `data-colab-path` (`colab-field-path.ts`) — o radio em si
nunca carrega o path.

## Botões Regerar REF (por card) e Regerar todos os SKUs da loja (nov/2026; spec `docs/superpowers/specs/2026-11-16-botoes-regerar-ref-sku-design.md`, plano `docs/superpowers/plans/2026-11-16-botoes-regerar-ref-sku.md`; migrations `20261201100000..120000`, inversos em `supabase/rollback/`)

- **Só FUNÇÕES novas** (nenhum dado/tabela/gatilho; sem trava além do catálogo); o motor de SKU (`_sku_*`, `_skus_*`, `skus_previa`, `aplicar_skus_modelo`) e `fn_modelo_ref_auto` seguem INTOCADOS (a ida confere o md5 deles). A decisão de **pular** mora numa função só, `_regerar_pulo_integracao(modelo)` (`'integracao'` = integrável/integrado em QUALQUER estado — o SKU trava sempre —; `'ja_exportado'` = rastro que sobra após "Desfazer"): a Parte A e a B a usam; nenhuma outra função cita as tabelas da Integração.
- **B — "Regerar REF" por card** (`CodigosSecao`, só interno, só Sheet do Planejamento): `ref_regerar_previa` (só leitura; o cálculo é do BANCO — `_regerar_ref_calcular` espelha o ramo "não revelado" do `fn_modelo_ref_auto` REAPROVEITANDO o número do `ref_auto`; NUNCA consome número; anti-drift em `tests/integration/regerar-ref-card.test.ts`) → estado "REF a gravar" FORA do Draft (`useRegerarRef`; liga o Regerar da prévia de SKUs, então entra no "não salvo") → o Salvar chama a RPC ATÔMICA `regerar_ref_card` (UPDATE `ref`/`ref_auto` + `_aplicar_skus_modelo_core('regerar')` na MESMA transação; `_ref_esperada` velha/assinatura errada = `P0409`, desfaz tudo). REF digitada à mão pede AlertDialog "REF atual → nova" E `_confirma_manual` no servidor (`P0001 ref_manual_confirmar`). Réplicas/irmãos NÃO são tocados (só o aviso `irmaos`). Digitar REF/categoria/sub1 no rascunho cancela a prévia. Servidor: `_seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento')`; a TELA exige também editar o Planejamento (a prévia de SKUs usa `skus_previa`).
- **A — "Regerar todos os SKUs da loja"** (Config da Loja, abaixo do Formato do SKU, admin): `regerar_skus_loja_previa(tenant, apos, limite)` (cursor por `modelos.id`, 25 por página, teto 50) e `regerar_skus_loja_aplicar(tenant, itens)` (máx. 50, sub-bloco `EXCEPTION` por produto, idempotente por página, 1 linha de `audit_log` `acao='regerar_skus_loja'` por página com de/para) — o `statement_timeout` de 8 s não aceita a loja inteira de uma vez: o front (`src/lib/regerar-skus-loja.ts`) recua a página ÷2 (mín. 5) no timeout e permite continuar de onde parou. Só os produtos `muda` são gravados; SKU manual nunca muda; conflito não grava nem derruba. Botão desabilitado com a página suja ou o Formato do SKU em rascunho (`FormatoSkuCard.onDirtyChange`).
- **Volta (LIFO, SITE antes):** `20261201120000_down` → `110000_down` → `100000_down` (só `DROP FUNCTION`, guardados por md5; o `100000_down` recusa enquanto as outras o chamarem). Dados que NÃO voltam sozinhos: REFs/SKUs já regerados (trilha: `audit_log` "Editou Modelo" `ref` de/para; `acao='regerar_skus_loja'` de/para por produto). Banco ANTES do site (site novo + banco velho: os 2 botões dão erro de função inexistente; site velho + banco novo: inofensivo). Entra no DEPLOY ÚNICO junto da reforma da Peça Teste (`20261129*` antes, `20261201*` depois; volta LIFO: Regerar sai antes da Peça Teste).
