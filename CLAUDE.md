# CLAUDE.md — sisTrama (exibido como WISH360)

Contexto do projeto para sessões do Claude Code. Leia antes de qualquer tarefa.

## O que é

**sisTrama** (de *sistema* + *trama*) — um PLM + PCP para confecção de moda.
Gerencia o fluxo inteiro: cadastro de materiais → criação/desenvolvimento →
produção → financeiro. Sistema **multi-tenant** (várias lojas isoladas), modelo
**SaaS por loja** (cada loja liga só os módulos que usa).

**Nome técnico interno** = **sisTrama** (o codebase, o domínio
`sistrama.sung-lee.workers.dev`, o prefixo legado de storage). **Nome de EXIBIÇÃO
nas telas** = **WISH360** (rebrand ago/2026): `useSystemIdentity.ts`
`nome_sistema:"WISH360"` (default; cada loja pode sobrescrever a própria
identidade), título do `__root.tsx`, `RelatorioPrint`, `TecelagemAnimacao` — 7
arquivos em `src/`. A identidade por loja mora em `system_settings`
(nome_sistema/subtitulo/logo/favicon). Não trocar "sisTrama" no corpo técnico
deste doc (é o nome do sistema por baixo); só a marca vista pelo usuário é WISH360.

## Stack
          
- **Vite** + **React** + **TypeScript**
- **TanStack Router** (file-based em `src/routes/`) + **TanStack Query**
- **Supabase próprio** (Postgres + RLS + Storage + Auth) — ref `ruinwcuabilumcspeyjk`
  (o app NÃO usa mais nem o banco nem a auth do Lovable; login só e-mail/senha por
  convite — ver regra 2)
- **Tailwind** + **Radix UI** (componentes shadcn em `src/components/ui/`)
- **zod** · **date-fns** · **recharts** · **lucide-react**

Fontes: **Outfit** (display) e **Figtree** (corpo). Paleta oklch no `styles.css`
(navy/azul-aço; vermelho = destructive).

Scripts: `npm run dev` · `npm run build` · `npm run lint` · `npm test` (Vitest:
unit + integração transacional de RPC — ver `tests/README.md`)

## ⚠️ Regras críticas de ambiente

1. **O banco é um Supabase próprio** (ref `ruinwcuabilumcspeyjk`), não mais o
   Lovable Cloud (migração feita em 06/2026). Mudança de schema/RPC/policy: **eu escrevo a
   migration em `supabase/migrations/` + o inverso em `supabase/rollback/`** e testo SÓ na
   **CÓPIA LOCAL** do banco (Docker, `postgresql://postgres:postgres@127.0.0.1:54422/postgres`,
   pasta `PLM + Criação/banco-local/`). `supabase/config.toml` já aponta pro ref **CORRETO**
   (`ruinwcuabilumcspeyjk`, corrigido em 26/06/2026 — antes `wccapbvbbejjzpvlvyuf`). Não há
   projeto `supabase link`ado nem CLI em CI.
   - **`/tmp/dburl.txt` é PROIBIDO** (aponta para PRODUÇÃO; dois incidentes de teste caíram lá —
     o último em 16/dez). Inspeção e **teste transacional revertido** de RPC (`BEGIN; SELECT
     set_config('request.jwt.claims', json_build_object('sub','…')::text, true); …; ROLLBACK;`)
     rodam na cópia local. Ao alterar função existente, **diff-validar**: `pg_get_functiondef`
     antes/depois.
   - **Testes (harness fail-closed, `tests/integration/db.ts`, ver `tests/README.md`):** nunca
     leem `/tmp/dburl.txt`; sem `DATABASE_URL` usam a cópia local; `DATABASE_URL` remota faz os
     testes de integração PULAREM, salvo `ALLOW_REMOTE_DB=1` (decisão SÓ do dono, nunca agente/CI);
     DDL/migration de teste só na cópia (`ehBancoLocal`). Agente que roda vitest fixa
     `DATABASE_URL` local e passa caminhos LITERAIS (`tests/unit/...`) — filtro solto casa
     arquivos de integração.
   - **Produção só pelo KIT DE DEPLOY** (`savepoints/deploy-*/kit/`: Passo 0 só leitura → backup →
     ida do banco → portão do site numa cópia limpa separada → `npx wrangler deploy` na Cloudflare →
     conferências; volta pronta em `volta.sh`). **Banco ANTES do site**; roteiro no painel do dono.
     Desde 16/dez o Claude RODA o kit **só com liberação explícita do dono PARA AQUELE deploy**,
     na hora que ele mandar ou no dia/hora que ele marcar. A URL de produção fica em
     `~/.sistrama/producao-db-url` (fora do projeto, ignorada no git; **nunca no `.env`**, que
     testes/build leem). ⚠️ Os kits até o 61º ainda liam `/tmp/dburl.txt` (`lib-kit.sh`): o kit NOVO
     (`savepoints/deploy-a-2026-12/kit/`, Deploy A) JÁ lê SÓ `$HOME/.sistrama/producao-db-url` (arquivo ausente
     ou com permissão aberta = PARE; recusa `/tmp/dburl.txt`); kit futuro herda o `lib-kit.sh` DELE, nunca o do 61º.
     Erro antes de gravar = parar e explicar; depois de gravar = a VOLTA do kit primeiro, correção só testada
     na cópia e com nova liberação.
   - **Portas:** **5190 = PRÉVIA** (cópia local, `banco-local/app-teste/subir-previa-*-5190.sh`,
     guarda `guarda-copia-local`; fica no ar ao vivo; é o PORTÃO antes do deploy — o dono aprova a
     prévia, só então kit + horário); **5173 = dev do dono, nunca derrubar**; **5199 = Debugger**
     (loja descartável na cópia). Nunca `vite` cru com o `.env` do repo (aponta para produção).
   ⚠️ **Migration DESTRUTIVA** (`DROP COLUMN`/`DELETE`/`DROP TABLE`/consolidação de dados):
   envolva o arquivo em `BEGIN; … COMMIT;` — `psql -f` roda em autocommit por statement, então
   uma falha no meio (ex.: trigger citando a coluna dropada) deixa o schema pela metade e comita a
   perda. Escreva também idempotente (guards `IF EXISTS`/`IF NOT EXISTS`) pra poder reaplicar.

2. **Auth é do próprio Supabase (NÃO mais do Lovable).** Verificado 25/06/2026:
   NÃO existe `src/integrations/lovable/` nem referência a `/~oauth/initiate` no
   código (grep = 0). **Login é SÓ e-mail/senha** (`signInWithPassword`) em
   `src/routes/auth.tsx` — **o acesso é por convite** (super_admin cria os usuários
   em `/admin/usuarios`). Removido em 26/06/2026: o tab "Criar conta" (`signUp`) e o
   **login via Google** (`signInWithOAuth`) — não há mais auto-criação de conta.
   Resíduos do Lovable são só cosméticos: hosting/SEO em `sistrama.lovable.app` e
   telemetria opcional no-op (`lovable-error-reporting.ts`). (Strings/banners herdados
   "Connect Supabase in Lovable Cloud"/"automatically generated" foram limpos em 29/06/2026.)

3. **Um piloto por vez; commit na branch ATIVA.** Cada frente vive numa worktree própria
   (`.claude/worktrees/<frente>`, branch da frente) e os deploys publicam DA worktree — as
   branches nem sempre são mescladas na `main`. Confira a branch (`git rev-parse --abbrev-ref
   HEAD`) antes de commitar/dar push; nunca `push origin main` às cegas. `git push` NÃO publica
   o site (quem publica é o `wrangler deploy` do kit, regra 1). Várias frentes na mesma worktree:
   `git commit --only <arquivos>`, nunca `git stash`.

4. **Antes de cada commit, rode `npm run build`.** ⚠️ `vite build` **não roda tsc** —
   depois de mexer em imports/identificadores, `npx tsc --noEmit 2>&1 | grep TS2304`
   para pegar identificador indefinido (vira ReferenceError em runtime).

## Arquitetura multi-tenant

- Cada usuário pertence a um tenant via `public.users.tenant_id`.
- RLS via helpers SQL: `get_user_tenant_id()` (retorna **UUID sentinela nil** p/ loja
  inativa, NUNCA NULL), `is_super_admin()`, `is_tenant_admin()`, `meu_tenant_ativo()`,
  `has_role()`. Toda tabela de negócio filtra por `tenant_id`.
- Roles: `super_admin` (gestão global de lojas/usuários — quem cria, ativa/inativa,
  **reseta** e **exclui** loja; atribui o admin da loja), `tenant_admin` (admin da loja)
  e permissões por-página em `user_permissions` (canView/canEdit, respeitado na sidebar).
- **Papéis/roles customizados (set/2026, ver [[project_papeis_customizados]]):** presets de
  permissão reutilizáveis POR LOJA. `papeis`+`papel_permissoes` (tenant-scoped) + `users.papel_id`
  (vínculo). **Permissão efetiva = exceção do usuário (`user_permissions`) SENÃO papel SENÃO negado**,
  resolvida AO VIVO por `_perm_efetiva(uuid)` (EXECUTE revogado dos 3, inv. #9). `user_can_view`/
  `user_can_edit` leem dele; o front lê via RPC `minhas_permissoes_efetivas()` (o `useAuth` NÃO faz
  mais `select user_permissions` direto). `set_user_permissions` grava só o DELTA vs o papel (exceção
  negativa = linha `ver=false` explícita; sem papel = grava tudo, retrocompat). RPCs `salvar_papel`/
  `excluir_papel` (guarda: bloqueia papel em uso)/`definir_papel_usuario`, authz via
  `_papel_tenant_autorizado`. Gestão em Gerenciar Usuários (`GerenciarPapeisDialog`+`PapelSelect`);
  editor de papel reusa a grade do `PermissoesModal` (`PapelEditor`). Só role `user` usa papel
  (admins furam). Papéis GLOBAIS ficaram fora de escopo (são por-loja).
- **Modularização**: 11 módulos liga/desliga por loja em `tenant_config.modules` (jsonb), as chaves de `ModuleKey`:
  `cadastro, entrada_saida, criacao, producao, financeiro, dashboard` (default ON) + `otb, distribuicao, produto_acabado,
  produto_importado, etapas_pl` (opt-in, default OFF) (hook `useTenantModules`). **Só o SUPER ADMIN muda `modules`** (Reforço de segurança S1, MOD-1, P-233 = D4 A, `20261031110000`):
  `fn_kanban_chave_protegida` (BEFORE INSERT/UPDATE de `tenant_config`) devolve o valor de antes quando quem grava tem JWT e
  não é super admin (ignorado, SEM erro — o resto da linha grava; INSERT nasce com o padrão da coluna); sem JWT (migration/psql)
  e `service_role` passam. ⚠️ Teste que desliga módulo dentro da txn tem de fazê-lo SEM claims (ou como super admin).
  ⚠️ **`otb` é OPT-IN (default OFF)** — sobrescrito p/ `false` em
  `useTenantModules.DEFAULTS` E `admin/lojas.tsx MODULE_DEFAULTS` (o fallback genérico é
  `?? true`; sem isso, chave ausente ligaria por engano). Loja sem `otb` = Coleção é texto
  livre (como antes); com `otb` = Coleção vira dropdown das `colecoes`. **Modos da loja** em `tenant_config`: `modo_oc_rolo ∈ {oc,rolo,ambos}`,
  `modo_baixa_estoque ∈ {por_oc,automatico}`, `timezone` (`useStoreTimezone`).
  ⚠️ **`produto_acabado` (ago/2026, feature Revenda) também é OPT-IN (default OFF)** — mesmo
  padrão do `otb`: sobrescrito p/ `false` em `useTenantModules.DEFAULTS` E `admin/lojas.tsx
  MODULE_DEFAULTS`. Diferente dos 7 módulos com `ModuleDef` de topo (`cadastro`, `entrada_saida`, `otb`, `criacao`, `producao` = PCP+Expedição, `financeiro`, `dashboard`), **NÃO tem `ModuleDef` de topo** em
  `PAGES_CATALOG` (é `PageDef.gate` dentro de `criacao`/`entrada_saida`, não um módulo próprio),
  mas **o toggle mora em Gerenciar Lojas junto dos outros** (decisão do dono, ago/2026 — reverte
  uma escolha anterior de deixá-lo em Config da Loja): `admin/lojas.tsx` inclui `produto_acabado`
  à mão em `MODULE_TOGGLES` (rótulo "Produto Acabado (Revenda)"), editável só por `super_admin`,
  igual aos demais. Em **Config da Loja** (`admin/configuracoes.tsx`) ele é só **badge
  read-only** (`MODULE_LABELS`), igual aos demais — o `tenant_admin` NÃO liga/desliga mais por
  lá (o card próprio antigo, `ProdutoAcabadoToggleCard`, foi removido). Novo `PageDef.gate?:
  string` em `permissions-catalog.ts` (mesmo conceito do `ModuleDef.gate`, mas por PÁGINA dentro
  de um módulo já ligado) — consumido por `app-sidebar.tsx`/`SectionHub.tsx` além do gate de
  módulo (`!p.gate || isModuleEnabled(p.gate)`).
  As 2 rotas novas **não usavam `ModuleGuard`** (o hook `useTenantModules().isLoading` tinha uma corrida de render
  antes do `tenantId` resolver — caía nos `DEFAULTS`=off e redirecionava por engano numa navegação DIRETA por URL; bug
  pré-existente) e renderizavam um empty-state próprio. **A corrida foi CONSERTADA na Modularidade (Parte 1):**
  `useTenantModules` expõe `pronto` (a loja E a config dela já chegaram; `isLoading = !pronto`), quem decide
  redirecionar ou mostrar "desativado" espera `pronto`, e os empty-states "Ative em Config da Loja" saíram — o aviso
  único é `<ModuloDesligadoAviso>` (via `RequirePermission` + `PageDef.gate`; ver "Modularidade (out/2026)" abaixo e
  invariante 13).
- **Modularidade (out/2026, 15 partes; desenho/plano/relatórios em `.superpowers/sdd/2026-10-04-modularidade/`; migrations
  `20261103100000..131000` + `20261103200000` (T5, `rev` 1×/transação: bloco PRÓPRIO, o ÚLTIMO do kit único — Ruling R1),
  inversos em `supabase/rollback/`):**
  - ⚠️ **Contagem de módulos (3 números, não confundir):** **11** = chaves de `ModuleKey`/`tenant_config.modules` (acima); **7** = os que
    têm `ModuleDef` de topo em `PAGES_CATALOG` (os 6 default ON + `otb`; `pcp`+`expedicao` dividem a flag `producao`); **11** = toggles em
    Gerenciar Lojas (`MODULE_TOGGLES` = os 7 do catálogo + `produto_acabado`, `produto_importado`, `etapas_pl`, `distribuicao` à mão);
    Config da Loja mostra só **9** badges só-leitura (`MODULE_LABELS`: sem `distribuicao` nem `produto_importado`). `importar` e
    `integracao` são `ModuleDef` mas NÃO são módulos contratáveis (fora dos toggles).
  - **Mapa de dependências** `MODULE_DEPS`/`MODULE_ROTULO` (`src/lib/permissions-catalog.ts`, `faltasDeModulo`): fonte ÚNICA, **só em
    código, SEM uso no Gerenciar Lojas** (P-251 C — dar módulo é do super admin, sem aviso nem bloqueio na tela). Quem lê:
    `useRequerModulo`/`ModuloDesligadoAviso`, `RequirePermission` (`PageDef.gate`: Plan. Tecido = `otb`, Explosão = `criacao`),
    o editor de permissões (página de módulo desligado esmaecida, SEM apagar a permissão gravada) e o anti-drift. Perfil por
    `paginaNoPerfil` (P-256 A): OS Tecido/OS Aviamento/Destinos ficam visíveis enquanto a **Criação** estiver desligada (não só
    no modo só-estoque) — OS sem Criação.
  - **Dois helpers, duas regras (T1, `20261103100000`):** `_exige_modulos(VARIADIC text[])` = PORTÃO de módulo das RPCs (segue
    `tenant_module_enabled`: super admin PASSA; `42501 modulo_desligado: a,b`, ASCII, na ordem dos argumentos; a tela traduz em
    `mensagemModularidade`, `erro-mensagem.ts`); `_tenant_modulo_ligado(tenant, modulo)` = REGRA DE NEGÓCIO por loja (lê
    `tenant_config.modules`, sem JWT, **SEM atalho de super admin**; EXECUTE só service_role). Recusar chamada = o 1º; o
    comportamento que depende do módulo DA LOJA (Lançar, "não se aplica" do kanban, Dashboards) = o 2º. 37 wrappers portados:
    Dashboards = `dashboard` (`dashboard_financeiro` também `financeiro`; M7: aba/bloco some sem o módulo-fonte), **Explosão
    (7 RPCs: `baixar_estoque_tecido_corte`, `salvar_explosao_*` (desde o 64º as 2 `_aviamento_separar`/`_etiqueta_enviar` NÃO têm EXECUTE para `authenticated`: "Deploy 64º"), `voltar_modelo_desenvolvimento`, `reverter_corte_tecido`,
    `enviar_modelo_para_cad`) = portão `entrada_saida` na RPC; a Criação vem do `PageDef.gate: criacao` da página** (`excluir_cad`
    NÃO é wrapper portado: não ganhou portão de módulo), Plan. Tecido = `otb` (P-253 A), Revenda/Importado (P9) = `criar_card*` Criação e
    `receber_oc_*` Criação + Produção. Anti-drift `tests/integration/mod-antidrift.test.ts`: toda chave de portão ∈ `ModuleKey`
    (T1 M5), módulos do portão ⊆ {dono} ∪ `MODULE_DEPS[dono].exige` (RPC nova com `_exige_modulos` = acrescentar o dono em
    `DONOS` do teste), lista opt-in IGUAL em `tenant_module_enabled`/`_tenant_modulo_ligado`/`useTenantModules.DEFAULTS`/
    `admin/lojas.tsx MODULE_DEFAULTS` e nenhuma tabela do Realtime com policy RESTRICTIVE de SELECT fora da lista conhecida (M12).
  - **Lançar sem Produção (P-252 A, T2, `20261103110000`):** `lancar_modelo` exige CQ liberado **SÓ quando a loja tem Produção**
    (`_tenant_modulo_ligado(tenant,'producao')`); sem Produção basta M.O. aprovada + data (super admin segue a regra da LOJA).
    Front: `bloqueiosLancar`/`prontoParaLancar({cqExigido})`/`textoLancarExige` (foguete do card sem data fica desabilitado).
  - **Excluir coleção com cards = RECUSADO (P-255 A, T2):** `otb_excluir_colecao` dá P0001 `colecao_com_cards: N` (FOR UPDATE
    na coleção antes de contar; **nunca apaga card**); `ExcluirColecaoDialog` lista os cards e não confirma; FK de coleção
    ligada só por PA/PI vira texto em `erro-mensagem.ts`.
  - **Kanban "não se aplica" (P-254 A, T3 `20261103120000` + F4):** condição de módulo desligado (10 chaves do mapa M5: 4 da
    Explosão → Criação + E&S; 6 da Produção → Produção; `lancado` fora) vale `true` no **avaliador SQL único**
    (`_avaliar_condicoes_kanban_core` via `_kanban_cond_na`) e no **espelho TS `condicoesForaDoModulo`** (`Condicao.requer` em
    `src/lib/kanban-condicoes.ts`); nenhuma tela recalcula condição (todas leem o mapa da RPC). Detalhes no bloco "Motor de regras
    do kanban". `salvar_loja` re-enfileira o kanban SÓ quando `modules` muda de verdade (`IS DISTINCT FROM`; só vale com a chave
    do Kanban automático ligada).
  - **Coleção pelo rótulo (M10/Parte 12):** regra única = nome da coleção do OTB (`colecao_id` → `colecoes.nome`, mesma loja),
    senão o texto `modelos.colecao` com trim; vazio = `null`. SQL `_modelo_colecao_rotulo` (4 `_core` dos Dashboards + filtro) ≡ TS
    `rotuloColecao*`/`comRotuloColecao*` (`src/lib/colecao-rotulo.ts`) ≡ `_integracao_extras->>'colecao'`; `colecao_preenchida`
    vale com `colecao_id`. Toda tela que lê `modelos.colecao` pede o embed `colecoes(nome)` NO MESMO select e passa pelo rótulo
    (anti-drift `tests/unit/colecao-rotulo-antidrift.test.ts`, por literal: selects curtos, `select("*")`, 2º select e filtros
    `.in/.ilike/.or/.not` — lista de exceções VAZIA; quem só escreve a coluna não entra).
    **As OPÇÕES de Coleção/Subcoleção vêm do servidor (Backend F2, `20261103145000`):** RPC `opcoes_colecao_modelos()` → jsonb
    `{colecoes: [...], subcolecoes: [...]}` (distintos, sem vazio; o cliente ordena — `src/lib/opcoes-colecao.ts`
    `buscarOpcoesColecao`), usada por PCP › Etapas e Dashboard › Comercial no lugar do select de TODOS os `modelos` (lista sem teto de
    1.000 linhas; `useEtapasCards` pagina por `buscarTodas`). `STABLE SECURITY DEFINER` + `search_path=public`, loja = `get_user_tenant_id()`,
    **SEM portão de módulo/página** (leitura não ganha gate; devolve só o que o usuário já lê por `select`), anon sem EXECUTE.
    ⚠️ A regra do rótulo agora existe em **3 textos SQL** (`_modelo_colecao_rotulo`, `_integracao_extras`, esta RPC), mais o TS: a ida da
    F2.1 fixa o md5 do helper (`bk_f21_dep:`) e o anti-drift `bk-f2-opcoes-colecao` compara o TEXTO do corpo — mudar a regra =
    regenerar a F2.1 junto. ⚠️ **Banco ANTES do site** (site novo + banco velho = RPC inexistente, opções de Coleção quebram). ⚠️ Limite
    aceito (m3, parked; mesma classe do R8 do Reprovado abaixo): `btrim` do Postgres só tira ESPAÇO ASCII e o `.trim()` do JS tira todo
    whitespace Unicode (tab/quebra de linha/NBSP) — um texto livre `modelos.colecao` com tab/NBSP nas pontas gera a opção `"\tX"` (SQL)
    e o rótulo `"X"` (TS), e a opção escolhida mostra 0 cards (0 linhas assim na cópia; inalcançável pela UI normal). O conserto real
    é alinhar helper + `_integracao_extras` + RPC + TS ao mesmo conjunto de whitespace (mudança de regra, com gerador). F2.3 (tornar o
    helper inlinável) foi MEDIDA e descartada: ganho 0–3%, e função SQL com subconsulta nem é inlinada pelo Postgres.
  - **Reprovado (T4, `20261103130000` + `131000`):** CHECK `lower(btrim(...))` em `modelos.status_desenvolvimento`/`status_planejamento`
    (`ADD … NOT VALID` — AccessExclusive só em `modelos`, ms — e `VALIDATE`, ShareUpdateExclusive em arquivo separado) + helper
    `_modelo_eh_reprovado(sd, sp)`: **SQL NOVO usa o helper — mas SÓ dentro de função SECURITY DEFINER** (o EXECUTE foi revogado de
    PUBLIC/anon/authenticated em `130000`; chamado de função INVOKER, de policy RLS ou de CHECK avaliado como `authenticated` dá
    42501 — nesses casos use o predicado minúsculo inline `lower(btrim(coalesce(status_x,'')))='reprovado'`/`_kanban_norm`); nada
    antigo foi redefinido (as 4 grafias ficam equivalentes pelo DADO). ⚠️ (i) o helper tem `SET search_path` e por isso NÃO é inlinável: em varredura grande de `modelos` por linha, a grafia
    `_kanban_norm` inline é equivalente e mais barata; (ii) o `_down_drop` varre o `prosrc` das funções de `public` INCLUSIVE
    COMENTÁRIOS: não cite `_modelo_eh_reprovado`/`_exige_modulos`/`_tenant_modulo_ligado`/`_seg_exige_pagina` em comentário de
    função que não os chama (trava os `_down_drop` antigos — já aconteceu com a T1 e o `_seg_exige_pagina`); (iii) tab/quebra de
    linha nas pontas passam pelo CHECK (`btrim` só tira espaço) e o TS `ehReprovadoNoGate` faz `.trim()` — divergência
    pré-existente, inalcançável pela UI (R8, parked).
  - **`rev` do card sobe 1× por TRANSAÇÃO (T5, Parte 14, `20261103200000`):** `fn_colab_bump_modelo` (7 filhas) e
    `fn_colab_bump_modelo_via_tecido` (`modelo_tecido_variantes`) só fazem o `update modelos set id = id` se a linha do card AINDA
    não foi escrita por esta transação: pulam quando o `xmin` do card = xid de topo (idioma de `_custo_enfileirar`) OU = `xmin` da
    própria linha da filha (mesma SUBtransação — o processador adiado do custo grava card e BOM num bloco EXCEPTION; era +1+N,
    agora +1). O `salvar_modelo_bom` foi de +1 por linha apagada/inserida (~70 no card de teste) para **+1** — **+2 / 2 eventos** quando o
    Salvar muda o custo (o processador adiado do custo regrava os totais do card no COMMIT com um UPDATE direto em `modelos`, que
    soma 1 como qualquer UPDATE); mudança de preço de catálogo: +1 por card afetado. ⚠️ **O Salvar do Sheet do Planejamento é uma CADEIA de requisições** (cabeçalho
    `.eq("rev")`, `salvar_modelo_bom`, 1 update por insumo já salvo, CAD, `marcar_revisao_*`, M.O.), cada uma uma transação →
    o Salvar inteiro sobe ~N pequeno (ex.: ~8 com 6 insumos; era ~78) e o canal Realtime recebe 1 aviso POR TRANSAÇÃO, não 1 por
    Salvar (juntar tudo numa RPC = backlog). P0409 igual: toda txn que escreve filha de card existente sobe o `rev` ≥ 1.
    Limites aceitos: (i) DELETE de filha dentro de SAVEPOINT/bloco EXCEPTION segue 1 bump por linha (não há linha para comparar) —
    nunca pior que antes; (ii) `xmin` cru de 32 bits: colisão com tupla congelada antiga (~2^-32 por txn) pularia o bump daquela
    txn — o MESMO limite já aceito em `_custo_enfileirar`/`_kanban_enfileirar`; (iii) **teste que cria o card e grava filhas no
    MESMO nível de topo da txn não vê o `rev` subir** (o INSERT já é desta txn) — crie o card num `SAVEPOINT … RELEASE` e grave
    as filhas FORA dele (filhas gravadas dentro do MESMO savepoint do card também não sobem: mesma subtransação), como
    `produto-acabado.test.ts`; (iv) gatilho BEFORE NOVO em `modelos` que derive valor das filhas veria o estado do 1º UPDATE da
    txn — o anti-drift de `tests/integration/mod-5-rev.test.ts` falha (hoje só `fn_modelo_ref_auto` alcança as filhas, e só com
    `v_relevante`). ⚠️ **Toda tabela com `trg_colab_bump` (que chama estas 2 funções) TEM de ter a coluna `id`** — o 2º critério
    lê `select xmin from <tabela> where id = new.id` (sem `id` = 42703 em todo INSERT/UPDATE da filha); a guarda da migration e o
    anti-drift de `mod-5-rev.test.ts` (lista exata de tabelas dos gatilhos, caso "migration") pegam tabela nova.
  - **Decisões declaradas (não são furos):** Financeiro desligado continua anotando parcelas em segundo plano (T3 do desenho);
    leitura NÃO ganha gate de módulo (T4 do desenho, C9 — decisão mantida; a premissa "policy RESTRICTIVE de SELECT derruba o Realtime" foi **desmentida** em 05/out, frente Backend, Q-R: o `tenant-sync` dá SUBSCRIBE com 41 tabelas numa loja sem `produto_acabado` e entrega os eventos; ver inv. 13); Distribuição:
    a escrita não tem gate próprio, o dialog some sem o módulo e o dado gravado fica inerte (T6); o espelho card↔produto grava com
    PA/PI desligado, de propósito, e pode recusar `categoria_acessorio_com_pedido` (D17); a **reserva de estoque** (`_estoque_tecido_core`) continua descontando os
    cards da Criação (reprovados já saem, R15a) mesmo depois de a Criação ser desligada — os cards ficam invisíveis mas ainda
    descontam do estoque (D10, baixo; aceito, só documentado).
  - **Testes:** módulo desligado no servidor se testa com usuário COMUM, **nunca super admin** (ele fura `tenant_module_enabled`), e
    o módulo se desliga na txn SEM claims (MOD-1). ⚠️ `MOD_TXN=1` (ensaio da frente dentro de cada txn) numa cópia que AINDA não
    tem a T4 dá 55P03 FALSO em testes com 2ª conexão em `modelos` (`preco-titulo-versao`, `modelo-descricao-produto`) e lock a mais
    nas medições de `seg-s3d`/`seg-s4` — aplique a T4 na cópia antes (nota em `mod-helpers.ts`).
  - **Volta (LIFO pela aplicação):** SITE → `20261103200000_down` (T5, se foi) → `130000_down` (no-op documentado; `131000` não
    tem inverso) → `120000_down` → `110000_down` → `100000_down`; os `_down_drop` são opcionais, DEPOIS e também LIFO, em horário
    calmo: `130000_down_drop` (DROP CONSTRAINT: AccessExclusive em `modelos`) → `120000_down_drop` → `100000_down_drop` (recusa
    enquanto a 110000/120000 estiverem vivas). **Tudo ANTES** do `20261102100000_down` (Gerar JSON) e da cadeia S6..S2. Inversos
    ANTIGOS que recusam (md5) ou que apagariam os portões se rodados fora de ordem — desfazer esta frente antes: S3b
    `20261101130000_down` (Explosão), S3c `20261101160000_down` (`enviar_modelo_para_cad`), S3d `20261101190000_down`
    (`lancar_modelo`, `criar_card(s)_produto_*`, `plan_tecido_*`, `replicar…`, `salvar_plan_tecido`), S3a `20261101100000_down`/
    `_down_drop` (`receber_oc_*`), S1 `20261031130000_down` e `20261031120000_down`, R12 `20261022100000_down` e L4
    `20261027200000_down` (wrappers/`_core` de Dashboard), R15a `20261025100000_down` (`dashboard_estoque`), F1 do kanban
    `20260930140000_down` e L3 `20261027100000_down` (`_avaliar_condicoes_kanban_core`). **Dados que NÃO voltam sozinhos:** cards
    que o kanban moveu por "não se aplica" (histórico `origem='auto'`) ficam onde estão, **a REF revelada por um avanço "não se
    aplica" NÃO reverte ao religar o módulo**, cards lançados sem CQ seguem lançados; nenhuma coleção/card foi apagado.

## Mapa de rotas (`src/routes/_authenticated/`)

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
- **cadastro**: atributos (categorias tecido/aviamento/material/subcategoria, linhas,
  categorias de serviço fixas Corte/Oficina), colaboradores, servicos, tecidos
  (+variantes), aviamentos. **Fornecedor** (cadastro Tecido/Aviamento + OC Tecido/Aviamento):
  dropdown ÚNICO `FornecedorSelect` (`src/components/shared`) lista **empresa (direto)** E cada
  **representante** dela — grava `(empresa_id, representante_id)`. Filtra empresas por `tipo='material'`
  + categoria de fornecedor casada por **TOKEN flexível** (`src/lib/fornecedor-categoria.ts`:
  normaliza sem acento/minúsculo + substring; `FABRIC_TOKENS` inclui `artigo`) — NÃO casar o nome
  exato da categoria (é texto livre por loja; hard-coded `["Tecido"...]` sumia quando a loja renomeava).
  `artigos`/`aviamentos` têm `representante_id` (FK `representantes`).
  **Insumos › "Vincular a um tamanho" (R1, out/2026, `cadastro.etiquetas.tsx`):** coluna NOVA `etiquetas.tamanho_vinculado` (texto =
  chave EXATA de `tamanhos_grade`, ex. `"40|M"`; NÃO a legada `etiquetas.tamanho`, que continua sem leitor — a ligação dela é a
  correção única 170500, ver "Urgentes R1–R8"). Switch + Select do tamanho. **Regra "sem tamanho" (A2):** o vínculo só vale em insumo
  com formato `nenhum` OU sem nenhuma variante com tamanho (mesma regra da Ficha/`ce_sem`); nos demais é IGNORADO pelos helpers e o Salvar
  do cadastro o limpa; Switch ligado sem tamanho escolhido = recusa na tela. **Fonte única TS ⇄ SQL:** `src/lib/insumo-tamanho.ts`
  (`tamanhoEfetivoInsumo`, `pecasDoInsumo`, `fatorCustoInsumo`, `vinculoDisponivel`, `tamanhoVinculadoParaSalvar`, `mapaTamanhoVinculado`)
  ⇄ helpers `_insumo_tamanho_efetivo`/`_insumo_pecas`/`_insumo_fator_custo`/`_insumo_tamanho_de`/`_grade_mapa_modelo`/`_grade_mapa_cad`
  (`20261103170000`; INVOKER, REVOKE dos 3), anti-drift pela fixture `tests/fixtures/insumo-tamanho-casos.ts` (`CASOS_INSUMO_TAMANHO`,
  31 casos — mexeu na regra, mexe nos dois lados e na fixture). Peças = células da grade DAQUELE tamanho (chave exata; célula 0 conta como
  fora da grade); tamanho fora da grade = 0 + aviso âmbar. Não reimplementar: todo consumidor de insumo chama os helpers (ver inv. 15).
- **Importar Dados — duplicatas + Keywords (nov-dez/2026; `/cadastro/importar`; plano `docs/superpowers/plans/2026-11-27-importar-duplicatas.md`,
  migrations `20261218100000` Produto/Modelo + `20261218110000` Tecido, inversos em `supabase/rollback/`):** a análise passa a IDENTIFICAR o item que
  já existe — `src/lib/import/identificar.ts` (puro): nome por `normNomeImport` ≡ SQL `_import_nome_norm` (`nome-norm.ts`, anti-drift
  `tests/integration/import-nome-norm-antidrift.test.ts`), código, REF (também `ref_auto` do card), SKU, REF do fornecedor e código da variante (este
  SÓ identifica o ITEM quando é único no cadastro; sozinho = decisão padrão PENDENTE); parecido = fuzzy (aviso, nunca decide sozinho; dígitos
  diferentes nunca são parecidos); `duplicadosNaPlanilha` (mesmo SKU/REF/nome em 2 linhas = os dois ficam pendentes). A DECISÃO é por entidade
  (`src/lib/import/decisao.ts`: `criar | complementar{alvoId} | criar_novo | pular | pendente`; padrão: Novo = criar, Já existe = complementar, Conflito/duplicado/só
  código de variante = pendente); **"Não importar" existe em todo item** e o Confirmar só trava por PENDÊNCIA (tudo "Não importar" confirma e gera a
  planilha de fora). **RPCs** `importar_produto_linha`/`importar_modelo_linha` ganharam `_alvo_id`/`_criar_novo` e `importar_tecido_linha` `_criar_novo`
  (todos DEFAULT — chamada antiga segue valendo; **banco ANTES do site**); alvo de outra loja/tipo/inexistente ou alvo+criar_novo = `P0001
  import_alvo_invalido: <produto|modelo|tecido>`. **Aviamento/insumo NÃO criam novo com nome igual** (nome único no banco; a tela pede renomear).
  **Complementar NUNCA troca o nome** do item existente (Produto e Modelo; nome da planilha só vale ao CRIAR) e o **Modelo existente passa a
  COMPLEMENTAR** (antes só dava 'inalterado'; com alvo devolve `complementado` sem escrever se nada mudou — o `rev` não sobe; preço no complementar
  passa pelo gatilho `fn_modelo_preco_venda_gate`, 42501 sem permissão). **Vazio NÃO apaga:** `ncm`/`tamanho_tipo` ("Tamanho em")/`keywords`
  ausentes, `""` ou só espaços MANTÊM o do cadastro (`cabecalhoParaRpc` também tira `keywords` igual ao padrão da loja); `keywords` entra na planilha
  de Produto/Modelo (coluna do template) e a trava da Integração vale (`42501 integracao_travado: keywords|ncm` no complemento que MUDA o campo).
  **Planilha dos itens de fora** (`src/lib/import/fora.ts`, `montarPlanilhaFora`): pulado/erro/variante recusada/módulo desligado entram com a coluna
  "Motivo" (ignorada no reimport) no formato do template, já com as edições da análise; criado/complementado/inalterado não entram. Testes:
  `tests/integration/importar-duplicatas.test.ts` (inclui o ponta a ponta "reimportar a mesma planilha"), `tests/unit/import-*`. ⚠️ Passo 0 do deploy:
  md5 vivos de `importar_produto_linha`/`importar_modelo_linha`/`importar_tecido_linha` = os "ANTES" das migrations (a guarda recusa) e
  `datlocprovider` do banco (o anti-drift do nome foi provado contra o ICU; em libc NBSP/sigma podem diferir — só exibição). **Volta LIFO:**
  SITE → `20261218110000_down` (tecido; ANTES do `20261210110000_down`, sem guarda criaria overload ambíguo) → `20261218100000_down`, ambos ANTES dos
  `_down` das keywords `20261217*`; nenhum dado gravado volta sozinho.
- **Importar Dados — Fotos por cor (dez/2026; aba própria de `/cadastro/importar`, sem planilha; plano `docs/superpowers/plans/2026-12-09-importar-fotos-por-cor.md`, migration
  `20261227100000_modelo_variante_foto_preencher.sql` + `supabase/rollback/20261227100000_modelo_variante_foto_preencher_down.sql`):** modo PRÓPRIO em `src/lib/import/fotos-cor/` + `src/components/importar/fotos-cor/` — **NÃO usa registry, engine nem foto-match** do modo planilha; só aparece p/ quem
  edita `importar` + Criação + Planejamento OU Desenvolvimento (`podeImportarFotosCor`). Catálogo montado NO NAVEGADOR (`catalogo.ts` = `sku-montar.ts` sem `tamanho` + leitura da loja; SKU calculado AO VIVO, nunca o gravado no card), preso ao Exportar
  nível "Até cor" pelo anti-drift `tests/integration/fotos-cor-catalogo-antidrift.test.ts`. **Casamento B'** (`casar.ts`): o nome (sem extensão) COMEÇA pelo SKU até a cor e o resto é fim, separador ou
  tamanho da loja; cauda colada que não é tamanho = "sem SKU"; SKU repetido em 2+ produtos e produto reprovado não recebem. **Grava** foto a foto (`gravar.ts`): `comprimirImagem` + `uploadFile` + RPC
  `modelo_variante_foto_preencher` (SÓ cor vazia → `gravado|ja_tinha`, nunca sobrescreve; a ida confere o md5 `92ac7a0c` do `_modelo_variante_foto_salvar_core`); falha de rede (sem `code`) e resposta 2xx inesperada NÃO apagam o arquivo
  enviado (R21); arquivo que a compressão devolve como veio só sobe com assinatura JPEG/PNG/WEBP (HEIC renomeado não sobe); 0 bytes = "Não é uma imagem". **Arrastar e soltar** (fotos ou PASTA em qualquer ponto da tela): listeners no `window` (`dragenter/over/leave/drop/end`, registrados 1×, fase/`readOnly` lidos por ref), SÓ na fase `vazio` e sem somente leitura — nas outras fases o drop é ignorado mas cancelado (`preventDefault`: o navegador não abre a foto) e arrasto que não é de arquivos nem é tocado; pasta lida recursivamente por `webkitGetAsEntry` em `src/lib/import/fotos-cor/soltar.ts` (`arquivosDoDrop`: captura SÍNCRONA da lista antes do 1º `await`, ignora lixo de sistema, para ao passar de 500) e entra por `receberArquivos`, o MESMO caminho do seletor. Testes: `tests/unit/fotos-cor-*`, `tests/fixtures/fotos-cor-casos.ts`, `tests/integration/modelo-variante-foto-preencher.test.ts`. **Deploy SEPARADO, banco ANTES do site** (2 funções novas, sem
  trava de tabela; site novo + banco velho = o Confirmar falha por função inexistente); volta SITE → o `_down` (só apaga as 2 funções; LIFO: ANTES do `20261206100000_down`, que derruba a tabela). No ar desde o 57º deploy (10/dez).
- **criacao**: **plan-tecido** (Plan. Tecido — planejamento de TECIDO por coleção, acima de Plan. Produto;
  ver [[project_plan_tecido]] e docs/mapeamento §2C (no ar — a antiga branch `feature/plan-tecido-a1` já foi publicada, 49º/50º);
  ganhou o dialog **"Distribuir por loja"** por produto, set/2026 — ver seção "Sheet unificado do
  Planejamento" abaixo e docs/mapeamento §17.5),
  **produto-acabado** (Produto Acabado/Revenda — planejador por coleção→subcoleção, canvas de
  cards com espelho `modelos.origem='revenda'`; página `criacao_produto_acabado`, exige
  módulos `produto_acabado` E `otb`; ver docs/mapeamento §2D e invariante 13; no ar),
  planejamento, desenvolvimento (kanban dinâmico, ficha técnica, observações). **R7 (05/out): o card do kanban do
  Desenvolvimento abre o `PlanejamentoDetail` (`SHEET_DEV_SOMENTE_LEITURA = false`); o `ModeloDetailPanel` só leitura descrito abaixo
  fica oculto (não apagado) até a faxina.**
  No card (`ModeloDetailPanel`), a seção **"2. Ajustes na Prova"** é um FIO DE COMENTÁRIOS
  (tabela `modelo_prova_comentarios`, RPCs `prova_comentar`/`prova_resolver`/`prova_excluir`;
  fio de 2 níveis via `parent_id`, abas Abertos/Resolvidos, excluir só-autor, badge nº abertos).
  A coluna `modelos.ajustes_prova` virou LEGADA (dropar depois). Ver [[project_ajustes_prova_comentarios]].
  O card tem **"Importar dados"** (cabeçalho, só com card editável): copia de outro modelo por áreas/itens
  (obs técnicas manual, obs bloco, tecidos/forros/entretelas granular, aviamentos, insumos, grade, custos
  adicionais). É **staging** — preenche o rascunho (realce amarelo que some ao editar; só o Salvar grava via
  `salvar_modelo_bom`), com AlertDialog de sobrescrita. Regras: **sem OC-links**, **Grade só com Variantes do
  Tecido**, anexos/identidade/Ajustes fora. Exceção: **obs bloco grava na hora** (substitui, idempotente) por o
  `ModeloObservacoes` ser auto-save. `src/components/desenvolvimento/importar/` (`construirCopia` pura + testes).
- **entrada-saida**: oc-tecido, oc-aviamento, rolos, estoque, **oc-p-acabado** (OC Produto
  Acabado/Revenda — abas Encomendadas · Recebidas · Estoque; página `entrada_oc_p_acabado`,
  gate `produto_acabado`; ver docs/mapeamento §2D e invariante 13; no ar)
- ⚠️ **O nível `producao` (PCP) foi DIVIDIDO em 2 níveis (jul/2026, ver [[project_pcp_expedicao]]):**
  **PCP** (`/pcp`, hub com **Serviços + Etapas** [Etapas PL, ago/2026, gate opt-in `etapas_pl` —
  ver invariante de módulos]; rotas `pcp.servicos.*`, `pcp.etapas.tsx`, `pcp.cad.*`, `pcp.oficina.*`)
  + **Expedição & Logística** (`/expedicao`, hub com **Expedição (rótulo da página CQ desde o 59º; chave `producao_cq` e rotas `expedicao.cq.*` iguais) + Direcionamento
  + Lançamentos**; rotas `expedicao.cq.*`, `expedicao.direcionamento.*`, `expedicao.lancamentos.tsx`).
  `/pcp` renderiza `<SectionHub module="pcp" />` (mesmo padrão dos demais hubs de setor — o antigo
  "PCP é o próprio Serviços, nível de página única" ficou obsoleto quando Etapas entrou como 2º card).
  Os DOIS níveis (PCP e Expedição) compartilham a MESMA flag de contratação `producao` (campo
  `ModuleDef.gate` em `permissions-catalog`; keys de PÁGINA seguem `producao_*`; RPCs seguem gate
  `tenant_module_enabled('producao')` — zero mudança no banco); Etapas soma um 2º gate por-página
  (`PageDef.gate: "etapas_pl"`, mesmo mecanismo do `produto_acabado`). As URLs `/producao/*` NÃO
  existem mais. `MODULE_META`/`PAGE_URLS`/ícones em `src/lib/nav.ts` (SSOT) — Serviços e Etapas
  ambos entram em `PAGE_URLS`/`PAGE_ICONS` como cards do hub / sub-itens da sidebar.
  ⚠️ `admin/lojas.tsx MODULE_TOGGLES` (Switches de contratação, super_admin) precisa DEDUPLICAR por
  `m.gate ?? m.module` — sem isso, os 2 `ModuleDef` (pcp/expedicao) viravam 2 switches soltos
  (`modules.pcp`/`modules.expedicao`, chaves que nada lê) e a flag real `modules.producao` nunca
  aparecia pra ligar/desligar (bug latente entre o split de jul/2026 e o fix de ago/2026 — corrigido
  junto com o item do toggle `produto_acabado`).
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
- **financeiro**: calendário + lista + parcelas (a pagar) + serviços terceirizados. **Permissão
  POR ABA (F5c, P-112 A):** Calendário=`financeiro_calendario`, OCs=`financeiro_parcelas`,
  Resumo=`financeiro_resumo`, Serviços=`financeiro_servicos` (key nova; editar a aba Serviços =
  `canEdit("financeiro_servicos")`, as outras seguem `parcelas||calendario`); a página abre com
  qualquer uma; aba padrão = 1ª permitida; `?tab=` só se permitido; atalho do Calendário p/
  Serviços só com a permissão. Calendário/Resumo continuam mostrando/somando serviços (P-114 A).
  Backfill `20261009100000_financeiro_servicos_backfill.sql` roda LOGO DEPOIS do deploy (o front
  antigo apaga a linha nova ao salvar permissões). **Por aba também NO SERVIDOR** (Reforço de segurança S2, P-232 = D3 A,
  `20261031210000`): mudar parcela de OC exige editar `financeiro_parcelas` OU `financeiro_calendario` (gatilho
  `trg_parcela_permissao`) e parcela de serviço exige editar `financeiro_servicos` (`fn_servico_parcela_valor_pago`) — 42501
  `financeiro_sem_permissao:`/`financeiro_servicos_sem_permissao:` (ver seção "Reforço de segurança").
- **dashboard**: 7 abas (coleção, estoque, produção, financeiro, custos, **comercial**,
  **leadtime**). *Comercial* = poder de venda/margem (Planejado vs Realizado, colunas
  agrupadas). *Leadtime* = tempo por etapa vs ideal, em ordem de FLUXO **Planejamento →
  Desenvolvimento (por coluna do kanban, via `modelo_kanban_historico`) → Produção** (marcos +
  Serviços macro OU micro por categoria). Config `tenant_config.leadtime` (`{etapas:[{key,tipo,
  idealDias}], slaServico}`) em `/admin/configuracoes` escolhe quais etapas + ideal (sem config =
  todas default 7d/5d). Cards (médias, RPC `dashboard_leadtime`) + **matriz item × etapas** (RPC
  `dashboard_leadtime_itens`, tracking individual) sob **um filtro global** (coleção/subcol/semana).
  **SLA de Serviços por item**: `subcategorias1_produto.sla_oficina` (rótulo "SLA de Serviços") vira
  o prazo da etapa apontada por `slaServico`; opções = serviços de confecção (`src/lib/servico-
  confeccao.ts`). Hoje são 5 abas por gestor, cada uma com permissão própria
  (`dashboard_desenvolvimento`/`_producao_qualidade`/`_comercial_colecao`/`_custo_financeiro`/
  `_leadtime`); as 6 chaves de DADOS (`dashboard_colecao/estoque/producao/financeiro/custos/
  comercial`) CONTINUAM (gates das RPCs + `_pode_ver_custos`) e no editor de permissões aparecem
  agrupadas como "Dados: …" sob a aba que alimentam (F5c, P-112 A) — não renomear nem apagar.
- **admin**: lojas (criar/editar/reset/excluir), usuarios, usuarios-loja, configuracoes
  (módulos, modos, fuso, card de Integração ERP)

## Convenções de código

- Telas grandes quebram em `src/components/<modulo>/<modulo>-detail/`.
- Helper `artigoLabel()` formata nome de artigo com unidade `[metro]/[kg]`.
- Queries via TanStack Query; **queryKey única por tela** (key compartilhada já causou bug
  no financeiro). Ao ler artigo/variante, **prefira embed do Supabase** a cruzar 2 queries.
- Upload sempre por `tenantPrefix()` (`@/lib/storage-tenant`); leitura por `useSignedUrl`.
  ⚠️ Na **key** do Storage, o nome do arquivo tem que passar por `sanitizeStorageName()`
  (`@/lib/storage-tenant`) — acento/espaço/símbolo dão `Invalid key` (ex.: `Véu - 2060.jpeg`).
- Não usar `localStorage` em lógica de auth/tenant — vem do contexto/Supabase.
- **Loja ativa e módulos NÃO engolem erro (Backend F1, out/2026; Ruling R3 do controlador: reverte DE PROPÓSITO a regra "falha = pronto" da Modularidade F1 — 1ª carga com falha mostra erro + "Tentar de novo", melhor que tratar a loja como sem módulos)** —
  `useActiveTenant()` (`{tenantId, resolvido, erro, tentarDeNovo}`; `useActiveTenantId()` mantém a assinatura) e
  `useTenantModules()` (`pronto`, `erro`, `tentarDeNovo`) fazem `if (error) throw error` no `queryFn`: **falha de REFETCH (foco,
  rede caída) MANTÉM o último valor bom** (a loja e os módulos de antes; nunca `""`/DEFAULTS); **1ª carga com falha** (depois dos
  retries do RQ) = `erro: true`, `pronto: false` e a tela mostra `<LojaErroAviso>` ("Não foi possível carregar a sua loja" +
  "Tentar de novo") em vez de tratar a loja como "sem módulos opcionais"/"Módulo desligado". `pronto` agora exige DADO (sucesso);
  loja SEM linha de config (`data` null, sem erro) segue sendo sucesso = DEFAULTS. `isLoading` continua `= !pronto` (inclusive em
  erro, de propósito: nenhum consumidor decide módulo/perfil sobre DEFAULTS) — quem renderiza checa `erro` ANTES e mostra o aviso
  (`RequirePermission`, `ModuleGuard`, `SectionHub`, `HomeLogado`, Config da Loja); `useRequerModulo` devolve `ok:false` ("Não
  foi possível carregar a loja."); `isFetched` só vale com dado. `useStoreTimezone`/`useTabLabels` também lançam o erro (1ª carga
  com erro cai no padrão, só exibição). ⚠️ Hook/tela NOVO que leia loja/módulos: lance o erro no `queryFn` (nunca `const { data } =
  await …` sem olhar `error` — o RQ grava `""`/`null` como sucesso) e trate `erro` antes de decidir por módulo. O TenantSwitcher
  relê a loja por `recarregarLojaAtiva(qc, userId, loja escolhida)` (se a releitura não trouxer a loja escolhida — erro, pausa
  offline, corrida —, zera a query do usuário para não ficar na loja ANTERIOR e tira `active-tenant-id` da invalidação global).
  As 2 queries de identidade têm `retry: 1` (~1 s até o aviso; o padrão do RQ, 3 retries, deixava ~7 s em branco); `erro` fica
  true durante o "Tentar de novo" e `tentando` liga o botão "Tentando…" (o aviso não some para o branco). `useModoOcRolo` também
  lança o erro (1ª carga com erro = "ambos", padrão permissivo); `useTenantBranding` NÃO (só exibição: cabeçalho impresso).
- **UI de edição — PADRÃO DO SISTEMA** (docs/design/ui-padroes.md §A/§G; NÃO reinventar; §K–§P =
  padrões do redesign ago/2026 — divisão por função/InfoStrip, ações de ciclo na tela + ⋯ no card,
  canvas colapsável, grade/peso/variante·apelido, form padrão OC, rollout tela a tela; **§Q =
  padrões v3 + §R = Gráficos & Dataviz (cartilhas ago/2026)** — toda tela/componente NOVO segue
  §Q/§R via primitivos compartilhados (Button/PageActionBar/DateField/MoneyInput/StatusBadge…; cor
  de gráfico SÓ via `src/lib/chart-colors.ts` → tokens `--chart-*`), nunca valor solto (hex, `hsl()`
  de gráfico, px fora da escala, toFixed manual); teste anti-drift em
  `tests/unit/ui-padroes-antidrift.test.ts` **ATIVO** (ago/2026, onda 3 + Dashboard v2 —
  `ANTIDRIFT_LIGADO=true`; regras a–f, `f` = `hsl()` cru de gráfico; regra de cor respeita a exceção
  de impressão/dado real documentada em §Q3/§R12)):
  - **Guarda de "alterações não salvas"**: todo form com Salvar usa `useUnsavedGuard({dirty,
    onClose?, blockNav?})` + `<UnsavedChangesGuard confirm message>` (só o AlertDialog "Descartar
    alterações?") de `@/components/shared/UnsavedChangesGuard`, e `useDirtySnapshot` (`@/hooks`) p/
    detectar `dirty`. O SELO âmbar é INLINE no header via `<UnsavedIndicator show={dirty}>` (topo-dir).
    ⚠️ `useUnsavedGuard` já faz `enableBeforeUnload` gated (o default do `useBlocker` é `true` e ignora
    o shouldBlockFn — sem gate, o prompt nativo dispara em toda tela). **O "Voltar" do rodapé tem de passar pelo `requestClose` também**
    (Debugger C-032): nas 5 OCs (Tecido/Aviamento/Insumo/Produto Acabado/Importado) o `OcModalShell` entrega o `requestClose` por contexto e o
    Voltar é `<OcVoltarButton onClose={onClose} />` (`src/components/shared/OcModalShell.tsx`) — nunca `onClick={onClose}` direto.
  - **Container**: editar registro existente = **Sheet** (`side=right` ~70vw); criar/novo/config =
    **Dialog**. **Ações** numa barra STICKY no rodapé, TODOS os tamanhos, ordem **Voltar (esq, ArrowLeft)
    · Excluir (destructive) · Salvar (ml-auto)** — nunca no header; página inteira usa
    `<PageActionBar>` (portal, `pb-24` no container). **Header** com `<Breadcrumb>` "Módulo › Tela ›
    Entidade". Modais persistentes que só existem quando abertos: montar `{open && <Modal/>}` p/ nascer limpo.
  - **Informação complementar de campo = `InfoHover`** (`src/components/shared/InfoHover.tsx`,
    set/2026): "i" ao lado do rótulo, mostra no hover (mesmo visual do `CondicaoInfo`) e TAMBÉM abre
    com toque/teclado (`open` controlado; é o único lugar da informação) — nunca texto fixo embaixo do campo. Em uso: motivo da Origem travada e preço/estoque do Tecido
    1..3 no Sheet do Planejamento.
- **Colaboração em tempo real (rev otimista)** — telas com risco de edição simultânea (2+ pessoas
  no mesmo registro) usam o padrão: coluna `rev` na tabela-raiz (bump a cada UPDATE) + save manda
  `_rev_base`; a RPC compara e dá `P0409` se alguém salvou no meio (mensagem PT em `erro-mensagem.ts`).
  ⚠️ **A MENSAGEM de todo `RAISE … USING ERRCODE` que o PostgREST devolve como 5xx (`P0409`, `P0002`…)
  tem de ser SÓ ASCII** (sem acento, "—" ou "…", padrão `conflito_versao: …`/`previa_desatualizada: …`):
  com não-ASCII o PostgREST responde `500 text/plain "Something went wrong"`, o `code` some e o merge
  colaborativo/prévia do SKU não rodam (P-58/P-59, `20261006120000`, produção 26/set). A tela traduz
  pelo `code`. `P0001` (400) e `42501` (403) não são afetados. Ao testar regex no Postgres, fronteira
  de palavra é `\y` (`\b` = backspace). **B3 (Backend, `20261103147000`, P-259):** os 11 `P0002` antigos com texto acentuado viraram
  `nao_encontrado: <oc|produto|modelo|config_loja|lote_kanban>` (ASCII; o código segue `P0002`); `mensagemBackend` traduz por entidade
  (`TEXTOS_NAO_ENCONTRADO`, entidade desconhecida = texto genérico) e deixa passar o texto antigo acentuado (banco sem a B3).
  `useColabRegistro` (`@/hooks`) abre o canal Realtime (`colab:<tela>:<id>`) p/ presença (quem está
  na tela/campo) + reagir a UPDATE alheio; `mergeDraft`/`mergeLinhas` (`@/lib/colab/merge`, puros)
  fazem merge 3-vias (base/draft/fresh) por campo tocado (`touched`), sinalizando conflito só onde
  EU editei e o servidor também mudou (`<ColabBanner>` + destaque âmbar + "manter meu · usar o novo").
  **Adotado em 7 telas**: OC Tecido (piloto, `entrada-saida.oc-tecido.tsx`) · Desenvolvimento ·
  Plan. Produto · Plan. Tecido (merge POR SLOT, `colab-merge-arvore.ts`) · **PCP Serviços + CQ**
  (ago/2026, spec `.superpowers/sdd/2026-08-07-colab-pcp-cq/`) · **Config da Loja** (release 5,
  via RPC `salvar_config_loja` — ver bloco "Fix salvar rápido" acima). PCP+CQ têm um grão mais fino porque
  as 2 telas editam o MESMO dado — o `grade_detalhe` destrinchado do bloco-fonte (Grade Cortada):
  `rev` é POR BLOCO em `producao_terceirizados` (cobre o PCP e o grade_detalhe que o CQ também
  escreve) e por cad em `controle_qualidade`; `salvar_terceirizados` checa `_rev_base` `{bloco_id:
  rev}` bloco a bloco (sem `_core` — gate+trava dentro do mesmo `SECURITY DEFINER`);
  `salvar_cq` checa OS DOIS LADOS via `_rev_base {cq, fonte}` (`cq` sempre presente — omitir pula o
  check e abre janela de lost-update; `fonte` null se o modelo não tem bloco-fonte). O merge da
  grade compartilhada é POR CÉLULA (`mergeGrade`, `@/lib/colab/merge-grade`, mesmo padrão 3-vias
  base/draft/fresh/touched do `mergeDraft` — mas com campos em PT, `{base,meu,fresh,tocadas}`, NÃO a
  mesma assinatura literal —, path `grade:{vid}:{tam}:{campo}`). `useColabRegistro`
  ganhou `filtroColuna` (default `"id"`; PCP/CQ usam `"cad_id"` — N linhas por cad, sem raiz única)
  e `tabelasExtra` (listeners extra no mesmo canal — o CQ também escuta o bloco-fonte, então um save
  do PCP na grade compartilhada dispara re-merge no CQ aberto, cross-tela). Spec/plano original em
  `.superpowers/sdd/2026-08-03-concorrencia-multiusuario/`; não reinventar o merge ao levar novas
  telas.
  **`rev` 1× por TRANSAÇÃO também nas OUTRAS raízes (Backend B2, `20261103141000`, mesmo idioma e mesmos limites da T5):** as 8
  `fn_colab_bump_{cad_direto,cad_via_ctv,artigo_via_variante,cq,oc,oc_avi,oc_etq,plan}` só fazem o `update <raiz> set id = id` se a
  raiz AINDA não foi escrita por esta transação (`xmin` = xid de topo OU = `xmin` da própria filha). Raízes cobertas: **OC Tecido**
  (`ocs_tecido`), **OC Aviamento** (`ocs_aviamento`), **OC Insumo** (`ocs_etiqueta`), **CQ** (`controle_qualidade`), **CAD/Explosão**
  (`cad`), **Plan. Tecido** (`colecoes.plan_rev` E `otb_rev`) e **artigo** (`artigos`, via `variantes_tecido`). Medido: **OC
  Tecido/Aviamento/Insumo e `salvar_cad_completo` sobem +2** (não +1: a RPC grava a raiz DEPOIS das filhas — a 1ª filha soma 1, o
  UPDATE da raiz soma 1; chegar a +1 exigiria mexer nas RPCs); CQ, Explosão, Plan. Tecido e artigo +1. Antes: OC Tecido +9 (8 itens),
  CQ +13, CAD +23, artigo +38 e Plan. Tecido **+273** em `plan_rev` e `otb_rev` (1 por slot regravado) — o Realtime recebe 1 aviso, não N.
  O `otb_rev` sobe junto com o `plan_rev`: o OTB aberto na mesma coleção continua recebendo P0409 por qualquer Salvar do Plan. Tecido
  (como antes), só deixa de receber centenas de eventos. P0409 igual à T5 (toda txn que escreve filha de raiz existente sobe o `rev` ≥ 1;
  provado nas 7 raízes em `bk-2-rev.test.ts`, inclusive "Salvar no topo" e `.eq("rev")` de OC Insumo recebida/artigo). **Limites da T5
  valem aqui, em especial o (iii):** teste que cria a raiz e grava filhas no MESMO nível de topo da txn NÃO vê o `rev` subir — receita:
  crie a raiz num `SAVEPOINT … RELEASE` e grave as filhas FORA dele (filhas no MESMO savepoint da raiz também não sobem); e o DELETE
  de filha em SAVEPOINT/EXCEPTION segue 1 por linha. ⚠️ **Tabela com gatilho que chame `fn_colab_bump_*` TEM de ter `id`** (o 2º critério
  lê `where id = new.id`; sem `id` = 42703 em todo INSERT/UPDATE da filha); o anti-drift de `bk-2-rev` pega, e `fn_colab_bump_%`
  nova = PARE (a lista é exata: estas 8 + `_modelo`/`_modelo_via_tecido` da T5). Nenhuma RPC/tela deriva valor do `rev` intermediário
  (só comparam `_rev_base` no início).
- **Fix "salvar rápido" / hidratação (P-57, set/2026, deploy 26/set)** — investigação de 26/set achou
  que 6 telas (Planejamento, CQ Pré/Pós, Direcionamento, PCP Oficina, PCP Serviços, Config da Loja)
  deixavam o Salvar/Confirmar habilitado ANTES da 1ª carga de dados terminar (várias queries em
  paralelo); salvar nesse instante grava um estado incompleto por cima do que já existia no
  servidor (regressão de dado, pior que um erro visível). Fix: cada tela ganhou um estado
  `hydrated` (true só depois que TODAS as queries relevantes semearam o rascunho local) e os
  botões de Salvar/Confirmar/Desmarcar levaram `|| !hydrated || !tenantId` no `disabled` (o
  `tenantId` cobre a corrida de render do `useActiveTenantId` antes do tenant resolver). Erro de
  carga (`isError`) mostra um **banner "Tentar de novo"** no lugar do formulário em vez de deixar
  a tela parecendo carregada com dado pela metade. Não remover essas travas achando-as
  redundantes — cada uma tem um caso GRAVE documentado no comentário `P-57 A` do arquivo.
  Config da Loja teve 2 fixes extras no mesmo pacote: **merge 3-vias por loja** (`current`/base/
  rascunho — trocar de loja no meio da edição não mistura config de tenants diferentes) e o
  dialog **"Nomenclaturas"** (editor de `tab_labels`/`campos_editaveis`) ganhou `tenantId` na
  própria `queryKey` (`["tenant_config","nomenclaturas_edit",tenantId]`) — sem isso, trocar de
  loja com o dialog aberto podia mostrar/gravar nomenclaturas da loja ERRADA. **Substituído em
  release 5** pela Config da Loja colaborativa (ver bloco abaixo) — o merge 3-vias "current/base/
  rascunho" e o `upsert` da linha inteira saíram; quem grava agora é `salvar_config_loja`
  (compare-and-set por coluna).
- **Carregar sem enganar (Camada C3, out/2026):** a leitura do CAD das telas Direcionamento (`dir-cad`), PCP Oficina (`oficina-cad`) e
  PCP Serviços (`terc-cad`) LANÇA o erro (com `retry: 1`, aviso em ~1s); sucesso sem linha = `null` ("sem CAD" de verdade), `cad === undefined`
  = carregando ("Carregando…" nas 3 telas). Falha = `cadErro` -> aviso "Não foi possível carregar os dados." + "Tentar de novo" ("Tentando…"
  e desabilitado durante o fetch), **sem** texto de "sem CAD" e Salvar travado. `cadErro` = `isError && !hydrated` (Oficina) /
  `isError && !moldeHydrated` (Serviços) / `isError && cad === undefined` (Direcionamento, que não re-hidrata o CAD): um refetch que falha
  DEPOIS de um Salvar (o `onSuccess` zera a hidratação) NÃO re-semeia do `cad` velho do cache — o efeito de hidratação exige `isSuccess &&
  !isFetching` do CAD (senão o próximo Salvar reverteria "Partes do Molde") e a tela mostra o aviso até uma carga NOVA com sucesso. Refetch com
  erro de uma tela já hidratada mantém o último dado (sem aviso). No Direcionamento o corpo mostra "Carregando…" também enquanto a
  grade/lojas não hidratam (nunca "Nenhuma variante com grade real" por falta de dado). Grade/custo do cabeçalho do PCP Serviços
  (`terc-grade-total`, `terc-cad-materiais`) e a grade da ficha da Oficina também lançam: "—" (carregando ou erro) + aviso, nunca "0,00"; o
  botão de imprimir da Oficina fica desabilitado até a grade chegar. Diálogo desconto/multa da Oficina (CQ, sempre montado): `serv`
  `undefined` = carregando / erro com retry, `null` = "Nenhum serviço" de verdade; fechado (inclui o Descartar) o rascunho volta ao salvo,
  e um refetch com o diálogo aberto MESCLA POR CAMPO (o campo que não toquei adota o servidor; o editado fica) — os `MoneyInput` remontam
  por `key` ao adotar valor (o MoneyInput não atualiza o texto em foco). Padrão a repetir: nunca decidir "vazio" a partir de `data ?? []`
  de uma query que pode ter falhado, e nunca re-semear de dado em cache depois de um refetch que falhou. Testes:
  `tests/unit/_fix_hidratacao/camada-c3-*.test.ts`.
- **Config da Loja colaborativa (P-28 A, release 5, migration `20261015100000`)** — a tela deixou
  de fazer `upsert` da linha inteira de `tenant_config` ("último vence": trocar de loja/o outro
  editar zerava o que você tinha acabado de gravar noutra coluna) e passou a chamar
  `salvar_config_loja(_tenant_id, _mudancas jsonb, _base jsonb, _chave_kanban_esperada)` — RPC
  única, SEM DDL na tabela (`tenant_config` fica sem `rev`/gatilho novo; zero risco do incidente
  de 23/set), com **compare-and-set POR COLUNA**: só grava as colunas em `_mudancas`; qualquer
  outra que divergiu de `_base` desde a última leitura vira `RAISE 'conflito_versao: config_loja'
  USING ERRCODE='P0409'` (ASCII) e nada é gravado. Chave do Kanban Automático exige
  `_chave_kanban_esperada` explícito quando a mudança toca colunas do kanban (diverge →
  `chave_kanban_mudou`, P0409). Nomenclaturas grava por RPC própria, com base só dos mapas que
  mudaram. **P-122 A:** conflito no mesmo item BLOQUEIA o Salvar até resolver (igual às outras 7
  telas colaborativas). **P-123 A:** Nomenclaturas entra na mesma frente. **P-124 A:** o anel de
  presença é POR BLOCO (`data-colab-path` em cada card/seção da página, não por controle
  individual). `<ColabPresenceOverlay>` ganhou a opção `abaixoDeModal` (usada pelo 2º overlay
  dentro do dialog Nomenclaturas, que fica acima da página mas abaixo do próprio modal).
  **"Insumos padrão" da loja (R2, out/2026, `20261103174000`):** a página passa a ter **17 colunas** colaborativas (naquela data; até o 63º são 27 e desde o 64º **30**: + `loss_padrao`, `kanban_transicoes`, `revenda_kanban_transicoes`)
  (`COLUNAS_PAGINA` em `src/lib/config-loja-colab.ts`; a 17ª = `insumos_padrao`): coluna NOVA `tenant_config.insumos_padrao jsonb NOT
  NULL DEFAULT '[]'`, entrada na lista branca e no CAS por coluna de `salvar_config_loja` (md5 27fdf9f2; mesmo `P0409
  conflito_versao: config_loja`, DETAIL `insumos_padrao`; anel de presença `cfg:insumos_padrao` por bloco). Forma normalizada ESTÁVEL
  `[{etiqueta_id, cor_id|null, consumo}]` (3 chaves, uuid minúsculo, cor ausente/`""` = null, consumo = número JSON); a RPC RECUSA
  (P0001 PT `Lista de insumos padrão inválida: …`, nada grava) lista > **20** itens, consumo fora de 0..9999 ou com > 4 casas, consumo em
  TEXTO, par (insumo, cor) repetido, insumo/cor de outra loja. ⚠️ `authenticated` tem UPDATE de tabela em `tenant_config` (RLS = admin
  da loja): a coluna também pode ser gravada CRUA pela API fora da validação (como as outras 16) — **todo LEITOR re-filtra** (A12; ver
  "Urgentes R1–R8 › R2"). Card `InsumosPadraoCard` (Config da Loja › Planejamento; só com módulo Criação e fora do só-estoque); linha
  órfã aparece como "Insumo removido"/"Cor removida" e trava o Salvar SÓ se a lista foi tocada.

## Invariantes a preservar (não regredir)

Padrões já corrigidos/estabelecidos. **Antes de afirmar que algo está quebrado, `git pull`
e verifique** — o repo muda rápido.

1. **Parcelas (OC)** — salvar itens ANTES de `status='recebido'` (comentário "CRITICAL"
   em `oc-aviamento.tsx`). `recalcular_parcelas` distribui `total − Σ(pagas)`; é automática
   via trigger p/ **tecido** (`recalc_parcelas_on_valor` em `ocs_tecido` ao mudar
   `valor_real_total`) E **aviamento** (`trg_recalc_parcelas_aviamento` em
   `ocs_aviamento_itens`, só quando a OC já está 'recebido'). **Parcela a pagar (prazo
   30/60/90) ≠ `parcelas_recebimento` (entrega).** Vencimento = `data_nota_entrada` (Data da
   Nota de Entrada, campo NF do fornecedor nas 5 OCs; `src/lib/nota-entrada.ts`) **+ N dias
   CORRIDOS** de cada prazo (`date + integer`, nunca meses); sem a Nota, cai em
   `COALESCE(data_entrega|data_pedido, hoje)` (provisório). `fn_oc_nota_entrada_valida` só
   bloqueia data **FUTURA** — a trava "anterior à data do pedido" foi **revogada pelo dono em
   25/set** (`20261004100000_nota_entrada_sem_trava_pedido.sql`, produção 25/set 13h08).
   **Total da OC de tecido pelo preço da COMPRA** (release 9, fin #4, `20261020100000`):
   `_aplicar_resolucao_alerta_tecido_core` (resolver alerta) e `_receber_reposicao_troca_core` (troca) refazem o total da
   OC com `COALESCE(ocs_tecido_itens.preco, artigos.preco, 0)` (= o `precoItem` do front), NUNCA o preço do catálogo —
   senão o alerta trocava o valor negociado e as parcelas. **Prazo da OC de Produto Acabado** (fin #9, `20261020120000`):
   parseado por `regexp_split_to_table(prazo, '[^0-9]+')` em `gerar_parcelas_oc_p_acabado` E no ramo p_acabado de
   `parcela_voltar_vencimento_automatico`, espelhado no TS `contarParcelasPrazo` (`oc-p-acabado/shared.ts`,
   `split(/[^0-9]+/)`): "30, 60" e "30-60" = 2 parcelas, como nas outras OCs.
   ⚠️ O cliente (`authenticated`) só tem
   UPDATE em `parcelas(data_vencimento,status,data_pagamento,comprovante_url)` — `valor`/
   `numero_parcela` são só-derivados das geradoras (DEFINER, owner=postgres). Vencimento de
   parcela PAGA é bloqueado no front (não muta conta quitada). **Vencimento ajustado À MÃO sobrevive ao recálculo**
   (contas certas A1, P-165 A, migration `20261019200000`): `parcelas.vencimento_manual` (o cliente NÃO ALTERA a coluna
   por UPDATE — permissão por coluna; INSERT/DELETE do cliente em `parcelas` FECHADOS desde a S2 do Reforço de
   Segurança, fin #11; o gatilho `trg_parcela_vencimento_manual` marca quando a PESSOA muda a data de parcela não paga — função do
   servidor que fizer UPDATE em `parcelas` TEM de ligar a GUC `app.parcelas_sistema='on'`, conferido por teste anti-drift
   em `parcelas-vencimento-manual.test.ts`). **Volta (P-171 A, `20261019220000`):** RPC
   `parcela_voltar_vencimento_automatico(_parcela_id)` (DEFINER; só quem edita o Financeiro — `user_can_edit` de
   `financeiro_parcelas`/`financeiro_calendario`; recusa paga) limpa a marca e recalcula a data pela regra da geradora
   da família (Nota + prazo / fallback); botão "Voltar ao cálculo automático" no detalhe da parcela. As regeradoras NÃO foram
   reescritas: `trg_parcela_vencimento_guarda` (BEFORE DELETE) guarda a data em `parcelas_vencimento_guardado` por
   (tipo_oc, OC, nº) e `trg_parcela_vencimento_reaplica` (BEFORE INSERT) devolve a data à parcela de mesmo nº que renasce
   — vale para recálculo, Nota/prazo mudando (a manual FICA) e desmarcar→re-receber (RA2); o valor segue redistribuído.
   Limpeza no COMMIT (gatilho adiado): OC excluída ou OC com parcela aberta sem aquele nº (prazo encurtou) → a data some.
   `servicos_financeiro` (DEFINER
   que sincroniza `parcelas_servico` na leitura) tem EXECUTE revogado de PUBLIC/anon; e
   `parcelas_servico` tem o modgate RESTRICTIVE do módulo `financeiro` (igual `parcelas`).
2. **Storage por tenant** — todos os buckets via `(storage.foldername(name))[1] =
   get_user_tenant_id()`; uploads via `tenantPrefix()`.
3. **Itens de OC** — diff incremental por id (update/insert/delete seletivo); IDs preservados.
4. **Estoque** — físico = recebido − baixa POR ITEM; baixa **sempre** no ledger
   `estoque_tecido_baixas` (nunca subtrair de coluna agregada). Reserva por `grade_total`/
   `variante_numero`. "- Metragem" = baixa de ajuste. **Fonte única = `_estoque_tecido_core`**:
   a tela (`estoque_tecido`), `estoque_tecido_por_artigo`, o dashboard (`dashboard_estoque`,
   `_dashboard_estoque_parado_core`) e `detalhe_estoque_variante` TODOS rolam esse core — nenhum
   re-implementa a conta (senão dá drift). `previsto` NÃO é clampado (pode ficar negativo: reserva
   > físico é sinal legítimo, ex.: cortou mais que comprou); só `fisico` clampa em ≥0.
   **Saldo POR ITEM = a MESMA regra do core** (R11, out/2026, `20261021100000`): `saldo_oc_item_m` (corte/“- Metragem”/criar
   rolo), o `rolo_supply` da prévia do Plan. Tecido e o `entregue_m` da Situação por OC só contam item **não cancelado** de OC
   com `status='recebido'`; recebido = `quantidade_recebida`, senão a **pedida** (0 se é reposição de troca); kg→m; menos as baixas
   DO PRÓPRIO item. OC encomendada = 0 no corte (continua previsão/reserva no `previsto` e no Plan. Tecido, que usa a pedida). Rolo
   separado não conta 2× na prévia quando a OC de origem já credita a coleção. R15a (out/2026) fechou o backlog: picker e
   `ocs_para_rolo` seguem a regra do core (ver "Achados MÉDIOS + LEVES" abaixo).
   ⚠️ **Estoque de AVIAMENTO é POR VARIANTE (cor base + apelido)** (ago/2026, `20260820140000`),
   espelhando o tecido: **fonte única `_estoque_aviamento_core`** reagrupa por
   `aviamento_id × variante_aviamento_id` (recebido/prev ← `ocs_aviamento_itens.variante_aviamento_id`;
   baixa ← `cad_aviamentos`/`ordens_saida_aviamento_itens`; reserva ← `modelo_aviamentos.variante_aviamento_id`
   + OS). A tela (`estoque_aviamento`, agora 1 linha por aviamento×variante), o dashboard
   (`_dashboard_estoque_core`) e a trava de saldo da OS (`baixar_os`) TODOS rolam esse core — os dois
   últimos **SOMAM as variantes por aviamento** (mantêm a granularidade por-aviamento sem re-implementar
   a conta; número idêntico ao anterior, diff-validado). Clamp de `fisico` passou de por-aviamento p/
   **por-variante** (idêntico ao tecido). **Regra de atribuição do LEGADO** (decisão do dono): linha com
   `variante_aviamento_id` NULL é atribuída à ÚNICA variante do aviamento quando ele tem exatamente 1
   (cobre TODO o backfill — cada aviamento com cor virou 1 variante); 0 ou 2+ variantes → bucket
   **"Sem variante"** (variante_id NULL, NÃO some). Σ por aviamento ≡ Σ das variantes (provado
   byte-a-byte, ZERO perda). `_estoque_aviamento_core` segue com EXECUTE revogado dos TRÊS (invariante #9;
   já teve IDOR aqui). ⚠️ **A OS de aviamento é POR VARIANTE** (FF#3 ago/2026, `20260820180000`):
   `salvar_os` grava `ordens_saida_aviamento_itens.variante_aviamento_id`; a trava de saldo do
   `baixar_os` deixou de SOMAR por aviamento e passou a valer POR (aviamento × variante), espelhando
   o bucketing do `_estoque_aviamento_core` (COALESCE variante→variante única do legado; join
   `IS NOT DISTINCT FROM`) — item sem variante recai na variante única (ou bucket "Sem variante" NULL,
   fisico ~0, que barra). `_estoque_aviamento_core` NÃO mudou (já era por variante; até o 63º — no 64º a baixa conta só o número informado e a reserva do modelo conta o loss, 440000: ver "Deploy 64º" › (a)). Idem **PCP
   "aviamentos enviados" é POR VARIANTE** (FF#2, `20260820170000`):
   `producao_terceirizados.aviamentos_enviados` guarda `{aviamento_id, variante_aviamento_id}` (era
   array de `aviamento_id`); `salvar_terceirizados` grava o jsonb OPACO (sem mudança de RPC — era o
   único leitor). Ver memória `project_variantes_aviamento`.
   ⚠️ **`estoque_zerado` foi APOSENTADO** (jul/2026, migração `20260727000000`): a ação de "zerar
   lote" já não existia; o conceito foi removido do banco (4 funções: `_estoque_tecido_core`,
   `detalhe_estoque_variante`, `ocs_disponiveis_variante`, `ocs_para_rolo`) e do front (badge
   "Zerado"). Os lotes que estavam zerados viraram **write-off explícito no ledger** (baixa de
   ajuste = recebido → físico 0), preservando físico/previsto (verificado byte-a-byte). Para
   "encerrar" um lote hoje, dê uma baixa de ajuste (não há mais flag). A coluna
   `ocs_tecido_itens.estoque_zerado` fica como vestígio inerte (sempre false, sem leitor).
   ⚠️ Excluir tecido/cor (Cadastro > Tecidos) é **só via RPC com guarda** `excluir_tecido`/
   `excluir_variante_tecido` (contam uso em OC/estoque/modelo/CAD/ordem e bloqueiam; senão
   apagam e devolvem as fotos p/ limpar storage DEPOIS). `estoque_tecido_baixas.variante_tecido_id`
   é **NO ACTION** de propósito (era CASCADE — apagava o ledger em silêncio); NÃO voltar p/ CASCADE.
   Índice único parcial `(artigo,cor,apelido)` barra variante duplicada; categorias via
   `set_artigo_categorias` (atômico).
   ⚠️ **Histórico (extrato) de movimentação por item (R3, out/2026; `20261103176000`/`177000`/`178000`):** botão "Histórico" por linha
   nas 3 abas do Estoque (Tecido, Aviamento, Insumo) abre um Sheet SÓ LEITURA (`src/components/estoque/ExtratoEstoqueSheet.tsx` +
   `useExtratoEstoque`, queryKey `["estoque-extrato", família, item]`; lib pura `src/lib/estoque-extrato.ts` — `montarExtrato`, fuso da
   loja OBRIGATÓRIO; `ReadOnlyScope value={false}` por dentro para quem só VÊ a página da OC não herdar o fieldset desabilitado).
   **O extrato é DERIVADO — nenhum ledger novo no tecido** e nenhuma conta nova: as RPCs `estoque_extrato_tecido/_aviamento/_insumo`
   (wrapper STABLE DEFINER: login → `_exige_modulos('entrada_saida')` → `user_can_view(<página da aba>)` → `42501 sem_permissao_ver:`;
   `_estoque_extrato_*_core` com EXECUTE revogado dos 3) leem as MESMAS fontes dos cores `_estoque_tecido_core`/`_estoque_aviamento_core`/
   `_estoque_etiqueta_core` (a ida da 177000 confere o md5 dos 3: 9140c253/f6eea936/e7681ebd) e o **saldo final do extrato = físico da
   linha** (reconciliação por construção: linha-base por fonte absorve o que o log não explica; `core_*` repetidos em todas as linhas do
   bucket → `confere`). Tecido: recebimento de OC (kg × rendimento do artigo do ITEM) + ledger `estoque_tecido_baixas` (origem
   `separacao_rolo`/`corte`/`ajuste`; separação de rolo = 2 linhas, soma 0) + OS baixada. **Aviamento/Insumo NÃO têm ledger:** a baixa é
   a Explosão ("a separar/a enviar" do CAD enviado ao corte; desde o 64º a baixa de aviamento conta SÓ o número informado, ver "Deploy 64º" › (a)); mudanças DEPOIS do envio ficam na tabela nova **`estoque_mov_log`**
   (`fn_estoque_mov_log`, 6 gatilhos AFTER STATEMENT com transição em `cad_aviamentos`/`cad_etiquetas`, só CAD `enviado_corte`; troca de
   chave no UPDATE = 2 linhas, sai/entra; RLS sem policy + REVOKE ALL; sem FK; nada retroativo; append-only por convenção). Datas
   antigas: `audit_log` (OC recebida, envio ao PCP, OS baixada) → coluna de data → "sem data" honesto (OC Insumo só tem a data de
   entrega); data só-DIA = meia-noite **NO FUSO DA LOJA** (`(d::timestamp AT TIME ZONE tz)`, NUNCA `d::timestamptz`); "Quem" = só o
   NOME. Saldo negativo: o extrato mostra o calculado e explica que a tela mostra 0 (físico nunca negativo). Fora do extrato: reservado,
   previsto e OC encomendada. Índice `idx_audit_log_registro (registro_id) WHERE registro_id IS NOT NULL` (178000, `CREATE INDEX
   CONCURRENTLY`, arquivo SOZINHO fora de txn). **Mudou a conta de um dos 3 cores → o anti-drift `urg-a3-extrato-reconcilia` falha
   ("regere a 177000 e rode a varredura").** Kit/volta/`_down_drop`: ver "Urgentes R1–R8".
5. **Rolos** — `ocs_tecido.is_rolo` (estoque físico por rolo); RPC `criar_rolo`; separar =
   baixa `separacao_rolo` (reversível); `modo_oc_rolo` filtra o que aparece no Desenvolvimento.
   ⚠️ **Excluir rolo é SÓ via RPC com guarda** `excluir_rolo` (`_rolo_em_uso` = EXISTS baixa no
   item do rolo OU vínculo de Dev → RAISE). O `.delete()` cru em `ocs_tecido` cascateava
   `ocs_tecido_itens → estoque_tecido_baixas` (ON DELETE CASCADE) e apagava o LEDGER em silêncio
   p/ rolo consumido/vinculado (mesma classe do #4). Rolo livre exclui ok (a baixa `separacao_rolo`
   fica no item de ORIGEM e volta pra OC via cascade do `rolo_id`).
6. **CQ** — `salvar_cq`/`desmarcar_cq` fazem status + `cq_variantes` + grade real numa txn.
   `salvar_cad_completo` PRESERVA a grade real quando o CQ do CAD está confirmado. CQ de
   tecido em `ocs_tecido_itens.cq_*` + página Alertas (`cq_alerta_status`: troca/cancelar).
   **Regras do `_salvar_cq_core`/`_desmarcar_cq_core` (jul/2026, `7ab1b1c`):** [C1] NÃO confirma
   com Σ da grade real = 0 (não dá pra "confirmar" sem contar peça); [Σ] `grade_total`
   (`cq_variantes` + `cad_grades` planejada/real) é DERIVADO no servidor da soma do mapa de
   grades — nunca confia no escalar do cliente (alimenta custo real e dashboards); [M2] desmarcar
   o Pré REBAIXA o Pós (`status_pos` confirmado→pendente), que se apoiava naquela grade real.
   **CQ Pré/Pós (Fase 3):** 2 visões DENTRO do item. **Pré** = o de sempre (status, `cq_variantes`,
   grade real → `cad_grades`). **Pós** (acabamento) = `controle_qualidade.status_pos` + tabela
   `cq_pos_variantes` (serviço pós-costura × variante × etapa), RPCs `salvar_cq_pos`/`desmarcar_cq_pos`
   que **NÃO** tocam `cad_grades` (só exibem a grade real do Pré) — wrappers com EXECUTE revogado de
   PUBLIC/anon (só authenticated), igual ao Pré. O Pós **espelha as guardas do Pré** (jul/2026):
   `grade_total` DERIVADO no servidor da soma do mapa `grades` (não confia no escalar do cliente) e
   **não confirma com Σ=0** ([C1]/[Σ]). Gates: Pré abre com pré finalizado; Pós com pós
   finalizado. **Gate downstream ÚNICO `cqLiberado()` (`@/lib/cq-status`)** = Pré confirmado E (se há
   serviço pós-costura ativo) Pós confirmado; consumido por **Direcionamento, "Lançar" (Planejamento) e
   Lançamentos** — não duplicar o predicado. "Sem acabamento" = `cad.sem_acabamento` (Pré finalizado
   vira Finalizado sem pós). **"Lançado" tem fonte ÚNICA = `modelos.lancado`** (setado por "Lançar" no
   Planejamento, gated por `cqLiberado` **só quando a loja tem Produção**, P-252 A). **`lancado` só muda por caminho do
   SERVIDOR (Backend B1, `20261103140000`):** o gatilho `fn_seg_pagina_modelos` (`trg_aaa_seg_pagina`) recusa com `42501
   lancado_protegido: use o botao Lancar do card` (ASCII; o front traduz em `mensagemBackend`) todo `INSERT … lancado = true` e todo
   `UPDATE` que mude `lancado` (inclusive para NULL) vindo de CLIENTE (authenticated/anon, super admin incluso) — a checagem vem ANTES
   do portão de página e do atalho da GUC `app.explosao_sistema`; sem claims (migration/psql) e `service_role` passam. Os escritores
   legítimos são DEFINER (`lancar_modelo`, `fn_rebaixa_lancado_cq`, `_reverter_corte_tecido_core`, `_voltar_cq_para_servico_core`,
   `_replicar_cards_plan_tecido_core`): **função NOVA que grave `lancado` TEM de ser SECURITY DEFINER** — o anti-drift
   `bk-1-lancado.test.ts` pega `UPDATE … SET lancado =`, `SET (…, lancado, …) =`, `INSERT INTO modelos (… lancado …)`, `INSERT` sem lista de
   colunas e função de gatilho de `modelos` que atribui `NEW.lancado`; função INVOKER com `EXECUTE` citando `modelos` vai para revisão manual
   (o gerador aborta). O front nunca escreve `lancado` (o `Draft` não tem a chave; Duplicar manda `data_lancamento: null`).
   ⚠️ **`data_lancamento` NÃO é protegida, de propósito (R5, P-252):** é campo normal do Sheet, preenchido ANTES do Lançar; o cliente ainda
   pode mudá-la direto pela API (se o dono quiser trancar: 1 linha no mesmo gatilho). A tabela `lancamentos` está APOSENTADA (o botão de foto-amostra
   saiu em 18/jun; nada mais a popula) — não reintroduzir dependência dela. Os dashboards derivam "Lançado"
   de `m.lancado`: `_dashboard_producao_core` (etapa da timeline, era `EXISTS(lancamentos)`) E
   `_dashboard_colecao_core` (KPI "Lançados"/"Em Produção", era "CQ Pré confirmado" — unificado jul/2026). Trigger `trg_rebaixa_lancado_cq` em `controle_qualidade`: desmarcar o CQ
   (Pré ou Pós → deixa de estar liberado) rebaixa `modelos.lancado=false` + acende `#Erro` na etapa
   'lancamentos' (espelha o #10 do Direcionamento).
   **Grade Cortada (ago/2026, fonte única):** quando o modelo tem um **bloco-fonte de confecção
   destrinchado** (PL ou Oficina, `detalhado`+`ativo`, resolvido por `_resolver_fonte_confeccao`/
   `tenant_config.confeccao_prioridade` — paridade com `resolverFonteConfeccao` TS), o
   `_salvar_cq_core` grava Recebido/Defeito do CQ no `producao_terceirizados.grade_detalhe` desse
   bloco (chave `variante_tecido_id`, traduzida de/para `variante_numero` via
   `cad_tecido_variantes.ordem`) e DERIVA `cad_grades.grades_reais` = `max(0,recebida−defeito)`
   DELE, na MESMA txn (`_aplicar_reais_do_grade_detalhe`, também chamado por `salvar_terceirizados`
   quando o CQ já está confirmado — editar recebida/defeito no PCP move a Grade Real). **[C1] passa
   a computar dessa fonte (não do `_reais`/escalar do cliente); [Σ] de `cad_grades` idem.
   `cq_variantes.grade_total` CONTINUA vindo do payload do formulário de CQ** (não lê
   `grade_detalhe`) — pode DIVERGIR do `grade_detalhe`/`cad_grades` depois de uma edição feita só
   no PCP (CQ já confirmado). A "Grade (CAD)" no CQ vira **"Grade Cortada"** (lida da CORTADA do
   bloco-fonte, read-only — só editável no PCP/Serviços). Modelo SEM bloco-fonte destrinchado =
   comportamento de hoje (`cq_variantes`/`_reais` intocados). Ver memória
   `project_terceirizados_grade_detalhe`.
7. **1 CAD por modelo** — garantido por TRIGGER `enforce_unique_fk` (NÃO por UNIQUE, ver
   "O que NÃO fazer"). Enviar ao corte (`baixar_estoque_tecido_corte`) é atômico e retorna
   `deficit[]` por variante; o déficit roda por `cad_tecido_variantes.metragem_enviada` (metros de
   tecido), NÃO por `cad_grades`/`grades_planejadas`. `cad_grades.grades_planejadas` segue
   INTOCADA pela Grade Cortada (ago/2026, invariante #6) — a feature só troca a REFERÊNCIA exibida
   no CQ (Grade CAD → Grade Cortada), sem relação com o corte de tecido.
   **Salvar a Explosão de produto JÁ enviado refaz a baixa com confirmação e registro (Deploy B, `20261231700000`; EM CONSTRUÇÃO, NÃO publicado): ver "Deploy B — baixa ao salvar a Explosão", fim da seção de deploys.**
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
   Residual ACEITO: `_salvar_cq_core` não pega a chave do CAD (ciclo só com bloco nascido da M.O., detalhado e ainda sem preço).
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
9. **Segurança / RPC** — padrão **wrapper + `_core`**: o wrapper checa
   `user_can_view(_pagina)` (dashboards) ou `tenant_module_enabled(_module)` (módulos
   desligáveis) e o `_core` tem EXECUTE revogado. **RPC de ESCRITA em área sensível (Reforço S3, P-231 = D2 A):** o wrapper
   chama `_seg_exige_pagina(<páginas do OU>)` logo depois da checagem de login/módulo e ANTES de qualquer busca (sem oráculo:
   id inexistente e sem permissão dão o MESMO 42501 `sem_permissao_pagina:`); cruzamento entre telas = OU, nunca bloqueio.
   **O servidor chama o `_core`, NUNCA o wrapper** (sem JWT o portão recusa) — função nova que reusa uma RPC por dentro chama o
   `_core` dela. Alcance da D2 A: ver "Reforço de segurança › Alcance". ⚠️ **Revogue dos TRÊS: `REVOKE EXECUTE ON FUNCTION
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
10. **Direcionamento MULTI-LOJAS (ago/2026)** — a Grade Real é distribuída em **N linhas
    digitáveis, uma por loja** do cadastro `lojas_direcionamento` (Cadastro > Lojas;
    seed "E-commerce" default + "Loja Física"; default não-excluível; RLS de escrita e
    `excluir_loja_direcionamento` exigem tenant_admin). Linhas em `direcionamento_lojas`
    (cad × loja × variante, UNIQUE triplo); a tabela legada `direcionamento` está
    **INERTE** (backfill feito; nenhum save NOVO cria linha nela — rebaixe/limpezas
    legítimas seguem tocando o legado, não remover esses blocos; não reintroduzir leitor/writer NOVO).
    Validação **no SERVIDOR** (`_salvar_direcionamento_core` v2, payload
    `[{loja_id, variante_numero, grades}]` = **estado COMPLETO** — linha ausente é
    APAGADA (**lista VAZIA com linhas no servidor é RECUSADA sempre**: `estado_vazio_recusado: direcionamento N`, a tela nunca manda
    marca de "apagar tudo" — ver "Camada intermediária"); front monta sempre o estado inteiro): grade real autoritativa de
    `cad_grades.grades_reais`; rascunho livre; **Confirmar = RAISE P0001 em PT se
    Σ por tamanho ≠ real** (mensagem com tamanho+diferença — não trocar o ERRCODE:
    23514 seria engolido pelo erro-mensagem.ts), atômico com `direcionamento_status=
    'separado'` e **exige CQ liberado** (`_cq_liberado`). Linha nova só em loja ATIVA do
    tenant (front espelha: célula de loja inativa sem par histórico fica disabled —
    `paresHistoricos`). Rodapé vivo usa `@/lib/direcionamento-diff` (não reimplementar a
    conta). **Gates downstream olham as DUAS tabelas** (`fn_rebaixa_direcionamento_grade`,
    `modelo_etapas_afetadas`, `marcar_revisao_por_mudanca` — `EXISTS legado OR EXISTS
    novo`; qualquer gate novo por direcionamento deve fazer igual). Trigger de rebaixa:
    grade real mudou + estava 'separado' → 'pendente' + `#Erro` (espelha o M2 do CQ).
    2º lote NÃO entra (a grade real já o desconta). ⚠️ A queryKey `["cad-grades", cad?.id]`
    é **compartilhada** por Direcionamento (sufixo `"reais"`) e Oficina (`"full"`) —
    sufixo por consumidor; o CQ invalida por prefixo E `["direcionamento-lojas", id]`.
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
    garante a APROVAÇÃO e o RESUMO mascarado — mas a COLUNA `modelo_servico_mo.valor` (como as outras colunas de custo/preço)
    segue legível pela API para qualquer usuário da loja: custo é escondido na tela, não trancado (P-230 = D1 A, ver "Reforço de
    segurança"). Rollout com backfill não-quebra (concede aos que já viam/aprovavam). Ver
    memória `project_permissao_secoes` e `project_mo_por_servico`.
13. **Produto Acabado / Revenda (ago/2026)** — segunda "família" de aquisição além de tecido/
    aviamento: compra peça PRONTA de terceiro pra revender (não fabrica). Entidade
    **`produtos_acabados`** (+`produto_acabado_variantes`, por cor) é **espelho 1:1 com
    `modelos`** via trigger `enforce_unique_fk('modelo_id')` (NUNCA `UNIQUE` — regra "O que NÃO
    fazer"); `modelos.origem='revenda'` (coluna pré-existente) marca o card espelho. **REF**:
    gerada na CRIAÇÃO do produto (nº de 8 dígitos por loja, `_ref_num_digitos`, contador único + sigla — trigger `fn_produto_acabado_ref`)
    e **copiada DIRETO pra `modelos.ref`** quando o card é criado (`criar_card_produto_acabado`)
    — passa por FORA do fluxo `ref_auto`→aprovar da invariante 11 (o card nasce com
    `ordem_criacao_enviada=false`, então `fn_modelo_ref_auto` nunca mexe nele). **Grupo
    Acessórios** (nome normalizado contém `'acessor'`, `_grupo_eh_acessorio`/`ehGrupoAcessorio`
    espelhados banco↔TS) tem regra própria: grade única `"UN"` (sem tamanho), REF no formato
    2G+3CAT (em vez de 2G+1C+2S) e nº de OC terminando em `ACE`. **OC** (`ocs_p_acabado`):
    **OC com VÁRIOS produtos (R13, out/2026 — parágrafo "OC com vários produtos" abaixo)**: o produto mora na tabela de ITENS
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
14. **Integração + API por loja (set/2026, spec `docs/superpowers/specs/2026-09-26-tela-integracao-api-design.md`)** — tela
    `/integracao` (permissão `integracao`; `ModuleDef` próprio fora dos interruptores de Gerenciar Lojas; abas Produtos/Log p/
    super admin + quem ELE deu a permissão `integracao` no próprio usuário — admin da loja NÃO passa sozinho, P-107 A; Campos da API/API/Manual SÓ super admin, que também tem o item no Admin Mestre) e a API
    `GET /api/integracao/v1/produtos` (rota de servidor no Worker, `Authorization: Bearer`, `loja=<uuid>` OBRIGATÓRIO — Release
    A2; 2 fases: `_integracao_ler_loja` (→ `_integracao_ler`) → links assinados das fotos → `_integracao_confirmar`; só as
    `_integracao_*` da rota (`_ler_loja`, `_ler`, `_confirmar`, `_limpar`) têm EXECUTE p/ `service_role`; teto
    por IP no binding `ratelimits` `INTEGRACAO_TETO_IP`; página padrão 50 produtos — P-89 A, faixa 1–500, acima de 100 só com
    Workers Paid; a resposta traz `pagina: {limite, maximo}` — ganha `produtos` na Release PC, abaixo). Estados `nao_integravel → integravel` (marcar, com a assinatura
    HMAC do retrato do resumo) `→ integrado` (a API confirmou a entrega) `→ nao_integravel` (voltar SÓ de integrável;
    desfazer SÓ super admin, com motivo). **Trava no BANCO** (`trg_zz_integracao_trava*`, últimos na ordem alfabética; CONSTRAINT
    TRIGGER adiado nas variantes do espelho): produto integrável/integrado não muda os campos marcados + SEMPRE `tamanho_tipo`,
    SKUs, o conjunto de cores do espelho e a exclusão — recusa `42501 integracao_travado: <campo>` (ASCII, traduzida em
    `erro-mensagem.ts`). As telas só ESPELHAM, SÓ nos campos marcados (selo "Integrável/Integrado em dd/mm — travado" +
    disabled — Sheet do Planejamento, card do Plan. Produto, Produto Acabado/Importado, Plan. Tecido; preço: o VAREJO trava,
    o atacado fica livre; o Sheet do Dev NÃO muda, recebe a recusa). Celular: a tela Integração NÃO existe (P-87 — aviso
    "A Integração é usada no computador"; item escondido no menu); os selos das outras telas valem.
    **Mão dupla:** a aba Produtos edita as MESMAS colunas do card (staging + `integracao_salvar` com `rev`/P0409 + merge 3-vias);
    nome/REF sincronizam `modelos ↔ produtos_*` por gatilho (renomear no Sheet um comprado com OC renomeia também na tela
    PA/PI; P-88 A — a REF do espelho só chega ao card ANTES do envio à Explosão). **Preço do importado = preço FIXO**: na tela
    Importado grava no SALVAR (`_salvar_produto_importado_core` aceita `preco_*_fixo`, na transação do `_rev_base`); Sheet,
    card do Plan. Produto e `integracao_salvar` usam `salvar_precos_fixo_produto_importado` (espelho do da revenda); editar o
    markup limpa o fixo. 7 tabelas `integracao_*` com RLS SEM policy + `REVOKE ALL` (só RPC DEFINER lê). `reset_loja` apaga a integração
    da loja (o segredo HMAC é global). Volta de emergência: o antigo `.superpowers/integracao/mig/volta-producao.sh` (APAGA config, chaves,
    acessos, log e espelho; o arquivo NÃO existe mais no repositório — refazer a partir dos `_down` LIFO). ⚠️ **LIFO com o Lançamento configurável (`20261230100000_lancamento_opcoes`, dez/2026):**
    `20261230100000_lancamento_opcoes_down` roda ANTES de `20261007100000_integracao_1_tabelas_down` (a volta de emergência da
    Integração / `volta-producao.sh`) e ANTES dos `_down_drop` da S3a (`20261101100000`) e da Modularidade (`20261103100000`) — detalhe no
    fim desta invariante.
    **Pós-plano (28/set):** qualquer método ≠ GET na API → `405 {"erro":"metodo_invalido"}` + `allow: GET` (HEAD rodaria a
    confirmação); parâmetro desconhecido/repetido → 400; banco no ar em produção desde 28/set 10h12 (backfill J1 = 53 PA da Ave
    Rara, P-103 A). Salvar de tela com campo travado: o campo é OMITIDO do payload (ou vai o valor do servidor), o rascunho volta
    ao valor do servidor e o toast só aparece se a pessoa mexeu (`resolverColunasTravadas` em `usePlanejamentoSave.ts`;
    `resolverTravaAcabado`/`resolverTravaImportado` nos `shared.ts` de Produto Acabado/Importado; textos em
    `src/lib/integracao/trava.ts`); a base do merge usa o valor do
    servidor p/ não dar "outra pessoa mudou" falso.
    **Permissão (delta 7, P-107 A, 28/set, `20261008100000`):** a permissão `integracao` (e `integracao:*`) é dada POR USUÁRIO e
    SÓ pelo super admin (`_integracao_pode` — admin da loja/tenant_admin NÃO passa sozinho); papéis NUNCA a carregam
    (`trg_integracao_perm_papel`); escrita nessas linhas de `user_permissions` sem JWT de super admin (service_role, backfill,
    admin da loja) é no-op SILENCIOSO (`trg_integracao_perm_user`) — um backfill precisa de `request.jwt.claims` de super admin.
    **Release 4 (29/set) — cor no nome das sublinhas + Produtos até 500:** sublinha (variante×tamanho)
    passa a se chamar **nome do produto + COR (por extenso) + tamanho** (ex.: "Vestido Suelen Preto PPP"),
    tanto na Integração quanto na API. **P-126**: a loja escolhe em Config da Loja › Formato do SKU —
    "Cor no nome da sublinha (Integração): Cor base | Apelido" — guardado em
    `tenant_config.sku_config.cor_no_nome` (`'cor_base'|'cor_apelido'`); sem a chave, o padrão é DERIVADO
    das `partes` (`cor_apelido` se `partes` contém `cor_apelido`, senão `cor_base`; sem backfill). Apelido
    sem apelido na variante cai pra cor base; sem cor, fica só nome+tamanho (como hoje). `partes: []`
    (loja "Sem formato") continua guardando a chave e valendo — ver seção SKU automático. Migration
    `20261013100000_integracao_nome_sublinha_cor.sql` (helpers novos IMMUTABLE `_integracao_cor_no_nome`/
    `_integracao_nome_sublinha`; retrato ganha marcador `v=2`, era `v=1`; a migration toma
    `LOCK TABLE integracao_produtos, integracao_linhas IN EXCLUSIVE MODE` pra fechar a corrida com
    `integracao_marcar` durante o reprocesso). **P-127 B**: na aplicação, produtos **integráveis**
    (retrato `v=1`) são REPROCESSADOS — SÓ o nome (a assinatura HMAC é refeita); **integrados** ficam
    intocados. A migration final grava **1 registro de Log "Editar — Sistema" por produto integrável
    reprocessado** — TODOS eles, inclusive os cujo nome de sublinha não mudou (`sublinhas: 0` no
    detalhe do registro); não é condicionado a ter mudado algo. **P-128 A**: trocar a escolha depois
    NÃO reprocessa o que já é
    integrável/integrado (só passa a valer pro que for marcado Integrável a partir de então — pra
    reaplicar num produto já marcado, é Voltar + marcar de novo). **P-129 A**: no reprocessamento, a cor
    vem do RETRATO gravado quando o campo Cor base/Apelido estava marcado (coerente com a coluna de cor
    que a API já entregou); senão vem do cadastro vivo. **P-130 A**: `integracao_listar` ganhou parâmetro
    opcional `_limite int DEFAULT 50` (máx 500 — acima disso, `RAISE P0001` ASCII); Integração › Produtos
    passou a carregar até 500 produtos de uma vez (era paginado a 50), com ordenação clicável em TODA
    coluna da tabela e **Estado em 4 níveis**: vermelho "Faltam dados" / âmbar "Pronto para integrar"
    (= `podeIntegrarAgora`: completo && !moduloBloqueado && !reprovado; renomeados de "Não integrável —
    faltam dados"/"Não integrável — completo" pelo dono em P-133 A, 29/set — cor/lógica de cada nível
    NÃO mudaram) / Integrável / Integrado — com filtro por esses 4 níveis; paginação de verdade só
    entra em cena acima de 500. **Ordem de aplicação (LIFO, como toda migration da Integração): banco
    ANTES do site** — na volta, o inverso desta migration é o PRIMEIRO passo da Integração (LIFO: desfaz a
    mais recente primeiro; o antigo `volta-producao.sh` não existe mais — a ordem vai no kit de cada deploy).
    **Release 6 — Preço anterior e Título por versão (P-146..P-159, `20261018100000` + `20261018110000`):** o
    "Preço anterior" e o "Título" automáticos (`NULL`) do RETRATO passam a vir da **versão anterior** (helper
    `_modelo_automaticos`/`_modelo_versao_anterior`; ver parágrafo do Sheet F3.6). Efeito na Integração: v2+ cuja anterior não
    tem `preco_venda` digitado fica com `preco_anterior` VAZIO e, se o campo está marcado, conta como **falta** ("Faltam dados"
    — P-159 A: "não ter é sinônimo de não integrável"); integrável/integrado mantêm o retrato congelado (o "i" avisa). A troca em
    `_integracao_retrato_core` mantém o marcador `'v',2`. RPC nova só-leitura `integracao_versoes_integradas` (T5, DEFINER +
    `_integracao_exige(false)` + tenant + REVOKE): compara com o RETRATO gravado da maior versão menor já Integrável/Integrada.
    **Integração › Produtos**: linha marcada "vN já integrada" (borda esquerda âmbar + selo), hover com a **comparação de
    variantes** (iguais/novas/saíram) e filtro **local** "Versão" (sobre a lista carregada, até 500; não é estado do servidor).
    Só aviso — não bloqueia. Plano (rulings no fim PREVALECEM) e revisões:
    `.claude/worktrees/preco-anterior/.superpowers/sdd/2026-09-30-preco-anterior/`.
    **Release I3 — campos informativos (out/2026, P-217..P-221; `20261030100000` I3a + `20261030110000` I3b + `20261030120000`
    I3c; plano `.superpowers/sdd/2026-10-02-integracao-3-campos/plan.md`, RULINGS no fim; migrations GERADAS por `mig/gerar.mjs`
    do mesmo diretório — troca de texto exata sobre o `pg_get_functiondef` vivo, guarda md5 antes/depois):** o layout passa a 21
    — 19 Coleção (`colecao`), 20 Categoria do Tecido Principal (`categoria_tecido`), 21 Linha (`linha`), DEPOIS da Foto — e são
    **NÃO obrigatórios** (`_integracao_opcionais()`): vazio NÃO é falta e NÃO travam nada (a trava é por nome de campo e eles não
    têm coluna). **Padrão marcado = 20** (`_integracao_padrao()` = layout[1:17] ‖ layout[19:21]; Foto segue desmarcada):
    DEFAULT de `integracao_config.campos`, `_integracao_cfg` (linha ausente), loja nova e `reset_loja`; `integracao_config_ler`
    devolve `padrao` e `opcionais` (espelho TS `CAMPOS_PADRAO`/`CAMPOS_OPCIONAIS` em `src/lib/integracao/campos.ts`, anti-drift
    `tests/unit/integracao-campos-i3.test.ts`). **Fonte ÚNICA dos valores = `_integracao_extras(modelo)`** (DEFINER, EXECUTE
    revogado dos 3; usada pelo retrato E pelo reprocesso; todo cadastro lido filtrado pela LOJA do modelo — id de outra loja = vazio): Coleção = a MESMA regra do filtro Coleção (`_integracao_base`: nome da
    coleção, senão o texto livre); Linha = nome da linha do card (mesma loja); Categoria do Tecido Principal = interno (inclusive
    Acessórios) → categoria PRINCIPAL do artigo do **Tecido 1** (`modelo_tecidos` tipo 'tecido' numero 1, o mais antigo;
    `artigos.categoria_tecido_id`, vazia = a 1ª por nome de `artigo_categorias_tecido`); revenda/importado → o campo do produto
    (invariante 13): Acessórios = Material do aviamento, senão Categoria do tecido. `_integracao_retrato_core` lê os 3 numa só
    chamada (só se algum marcado), as sublinhas HERDAM do produto e o marcador do retrato vai a **`v=3`** (único leitor de `v` é
    `integracao_listar`, `<> 1`); `integracao_linhas` ganhou as colunas `colecao`/`categoria_tecido`/`linha` (gravadas por
    `integracao_marcar`, lidas por `_integracao_valores`) — integrados ANTES da mudança vêm `null` na API; modo teste =
    "Coleção Exemplo"/"Malha"/"Casual". Mudar coleção/linha/Tecido 1 de um integrável é ACEITO (o "i" `retrato_difere` aponta).
    **I3c = correção única** (P-217 A + P-220 A): toda config ganha os 3 (rev + 1, Log 'campos' "Sistema (campos informativos)") e
    todo INTEGRÁVEL sem eles ganha os 3 valores no retrato (produto + sublinhas; o resto byte a byte igual), assinatura refeita,
    rev + 1, linhas da API e 1 Log 'editar' (`reprocesso: 'campos_informativos'`) por produto; backup `_bkp_i3c_reprocesso` (RLS
    sem policy + REVOKE ALL); INTEGRADOS INTOCADOS; teto 1000 (Passo 0 conta os integráveis); idempotente. **Volta LIFO:** SITE →
    `120000_down` (devolve só quem segue integrável com a assinatura do reprocesso; integrado depois fica e é RELATADO; config volta
    onde a diferença é exatamente a da ida) → `110000_down` (tira as 3 chaves de TODA config, DEFAULT de volta, 8 textos de antes;
    recusa enquanto a I3c estiver aplicada) → `100000_down` (recusa enquanto a I3b estiver) — tudo ANTES dos inversos da L9/L8/R14
    (`20261024200000_down` exige o retrato bfcd6aba; `20261013100000_down` exige `_integracao_exemplo` a7b0687f; o `_down` da L8
    exige os `_salvar_produto_*_core` dela). Os inversos NÃO têm DROP (as 3 auxiliares e as colunas ficam inertes); os
    `_down_drop` são separados e opcionais. ⚠️ Site velho + banco novo: salvar a aba Campos com o site velho APAGA as 3 chaves —
    publicar o site logo depois do banco.
    **Release A2 — resposta em OBJETOS + `loja` obrigatório (out/2026, P-222 B/P-223 A/P-224 B+/P-225 A; `20261030130000`;
    plano `.superpowers/sdd/2026-10-03-api-objetos/plan.md`):** a v1 (MESMO endereço, `versao` segue 1) TROCOU de formato: saem
    `colunas`/`linhas`; a resposta é `{versao, modo, loja{id,nome}, gerado_em, pagina{limite,maximo}, produtos[…],
    proximo_cursor}` e cada produto é UM objeto (vira UM objeto por COR na Release PC, abaixo) `{produto_id, loja_id, loja_nome, integrado_em, <chave>: valor…, variantes[…]}`
    com TODAS as variantes aninhadas no mesmo formato (a variante não tem `variantes`; produto sem variantes ⇒ `[]`). Chaves = as
    chaves FIXAS do layout (`_integracao_layout`, minúsculas sem acento: nome, ref_sku, preco_anterior, preco_venda, peso, ncm,
    preco_custo, cor_base, cor_apelido, tamanho, titulo, descricao, keywords, metatag, comprimento, largura, altura, foto,
    colecao, categoria_tecido, linha); presentes = UNIÃO da página (fora do retrato daquele produto = `null`, inclusive Foto
    `null` × `[]`). Montagem PURA em `src/lib/integracao/api/resposta.ts` (`montarResposta`, usada pela rota, pelo "Ver resposta
    de exemplo" e pelo Manual); a rota (`rota.ts`) falha fechado (500) se um produto não tem EXATAMENTE 1 linha `produto` ou se
    `chaves_colunas` traz chave reservada (`produto_id/loja_id/loja_nome/integrado_em/variantes`/protótipo), fora de
    `[a-z0-9_]` ou repetida. **`loja=<uuid>` obrigatório em toda chamada (normal E teste)**: ausente/vazio/malformado/repetido ⇒
    400 `parametro_invalido` SEM tocar no banco (`parametros.ts`); a fase 1 chama a função NOVA `_integracao_ler_loja(_chave_hash,
    _loja uuid, …)` (DEFINER, search_path=public, EXECUTE SÓ service_role — REVOKE dos 3, inv. 9; `_integracao_ler`
    redefinida pela Release PC — pai por cor, abaixo —, md5 adfa6a2b; na A2 ficou como era, md5 1ac58b34): chave inválida ⇒ delega
    (conta no bloqueio de IP como hoje); chave válida de OUTRA loja ⇒ grava
    em `integracao_acessos` status **`loja_nao_autorizada`** AGREGADO por chave×minuto (`lna:<chave_id>`: NÃO conta no bloqueio de
    IP nem consome o limite por minuto) e a rota responde **403 `{"erro":"loja_nao_autorizada"}`** sem assinar foto nem confirmar;
    senão delega a `_integracao_ler` tal qual. CHECK `integracao_acessos_status_chk` ampliado. Tela: Integração › API › Chaves
    mostra o **Código da loja** (Copiar código + exemplo de chamada) e a Nova chave também o mostra; Acessos recentes rotula
    "Loja não autorizada ×N"; Manual (comandos com `loja=` da loja ativa, tabela de parâmetros/chaves/códigos, FAQ, checklist).
    Banco ANTES do site (site novo + banco velho = 500; site velho + banco novo = ok). **Volta LIFO:** SITE → `130000_down`
    (NEUTRALIZA: a função só delega, sem checar a loja — CREATE OR REPLACE, sem trava) → `130000_down_drop` separado/opcional
    (apaga os registros `loja_nao_autorizada` com `SET app.confirmo_apagar_acessos_loja='sim'`, volta o CHECK, DROP da função) —
    tudo ANTES dos inversos da I3. Testes: `tests/integration/integracao-10-api-loja.test.ts` (txn revertida) +
    `tests/unit/integracao-api.test.ts`/`integracao-resposta.test.ts`.
    **1 linha `produto` por card (Backend B4, `20261103143000`):** índice único parcial `integracao_linhas_produto_unico` ON
    `integracao_linhas (modelo_id) WHERE tipo = 'produto'` (o `UNIQUE (modelo_id, ordem)` antigo não pegava 2 `produto` com `ordem`
    diferente); `23505` citando o índice é traduzido em `mensagemBackend` (rede de segurança — nenhum caminho da tela gera isso hoje).
    A ida recusa sozinha se já houver duplicata (`bk4_integracao_duplicada: N cards …`, nada muda; Passo 0 do kit: `SELECT count(*)
    FROM (SELECT modelo_id FROM integracao_linhas WHERE tipo='produto' GROUP BY 1 HAVING count(*)>1) d` = 0). ⚠️ **Horário calmo:** a ida
    toma `LOCK TABLE … IN SHARE MODE` (ms; `lock_timeout 1500ms` → 55P03 e nada muda) e o `_down_drop` toma AccessExclusive em
    `integracao_linhas` — no pior caso há ~1,5 s de FILA: escritas novas (marcar/voltar/desfazer/confirmar, Gerar JSON) esperam atrás da
    ida e até as LEITURAS esperam atrás do `_down_drop`. `_down` é no-op (o índice fica). ⚠️ Índice homônimo INVÁLIDO (CREATE
    interrompido): a ida só dá NOTICE e cai no `bk4_pos`; saída = `143000_down_drop` (remove o inválido porque a definição bate) e
    reaplicar a ida.
    **Release R8 — título das sublinhas (out/2026, P-301 B/P-302 A/P-303 A; `20261103190000` + `20261103191000`):** o `titulo` da
    sublinha (variante×tamanho), na Integração › Produtos e na API, = título EFETIVO do PAI com a COR inserida antes do ÚLTIMO `" | "`
    (sem `" | "` → cor no fim; sem cor → igual ao pai; sem tamanho). A cor é a MESMA do nome da sublinha (`_integracao_cor_no_nome`:
    cor base | apelido, apelido vazio → cor base). **Calculado, não editável na filha** (a tela só mostra o texto do servidor + o "i" de
    sublinhas). Fonte única `_integracao_titulo_sublinha(titulo, cor_base, apelido, modo)` (SQL IMMUTABLE, sem definer, REVOKE dos 3) ⇄ TS
    `tituloSublinha` (`src/lib/integracao/titulo-sublinha.ts`; fixture `tests/fixtures/titulo-sublinha-casos.ts`, 31 casos; anti-drift
    SQL×TS, fuzz de 4000 casos = 0 diferença). `_integracao_nome_sublinha` NÃO mudou. `_integracao_retrato_core` grava o título no retrato
    (e `integracao_marcar` em `integracao_linhas.titulo`); `_integracao_exemplo` (modo teste) mantém o título do produto
    ("Produto Exemplo N - exemplo") e a sublinha vira "… - exemplo Cor Exemplo". **O marcador do retrato vai a `v=4`** (era 3; o único
    leitor de `v` segue sendo `integracao_listar`): ela compara o título da sublinha **SÓ com retrato v≥4** — integrado v=3 não acende
    aviso falso (a API dele já entregou o herdado). ⚠️ Num integrável v=4, mudar o TÍTULO do produto acende `titulo` E `sublinhas` no
    "i"; mudar a cor da variante acende `sublinhas` mesmo com Cor base/Apelido desmarcados. **Reprocesso (191000, ida automática,
    padrão I3c):** todo INTEGRÁVEL v=2/3 ganha `v=4`, assinatura refeita, `rev+1` e 1 Log 'editar' "Sistema (título das sublinhas)" —
    mesmo sem `titulo` marcado (então `sublinhas: 0`); com `titulo` marcado só o TÍTULO das filhas é refeito (base = título do RETRATO,
    nunca o vivo; cor pela P-129; modo = escolha ATUAL da loja). **INTEGRADOS intocados** (byte a byte). Backup `_bkp_r8_titulo_sublinha`
    (RLS sem policy + REVOKE ALL; FICA depois da volta). Trava: `LOCK TABLE integracao_produtos, integracao_linhas IN EXCLUSIVE MODE`
    (leituras passam; marcar/voltar/desfazer/confirmar/Gerar JSON esperam), `lock_timeout 500ms` (55P03 = nada mudou), teto 1000.
    **A ida RECUSA inteira (P0001, nada muda)** se algum integrável tem retrato v=1/sem v (ou v ∉ {2,3}), variante de sublinha que precisa
    da cor viva e não existe mais no cadastro, ou `integracao_linhas.titulo` ≠ retrato numa linha que ela não reescreve — o **Passo 0
    `supabase/consultas/urg_r8b_passo0.sql`** (1 linha por loja) conta os 3 abortos: **PARE se `total_aborta > 0` ou
    `total_a_reprocessar > 1000`**; anotar os integrados (têm de ser os mesmos depois). Idempotente. **Volta LIFO:** SITE → `191000_down`
    (devolve retrato/assinatura/títulos só de quem SEGUE integrável com a assinatura do reprocesso; integrado/voltado/re-marcado depois FICA
    e é relatado) → `190000_down` (devolve as 3 funções; o helper e os v=4 já gravados ficam) → inversos da A2/I3. ⚠️ A
    volta da Integração (hoje no kit de cada deploy; o `volta-producao.sh` antigo não existe mais) TEM de começar por esses 2 ("viva" = o
    reprocesso ainda tem EFEITO, não "o backup existe"). ⚠️ O `_down` da I3a (`20261030100000_down`) NÃO recusa com a R8 viva (guarda negativa): só a LIFO protege; integrável
    marcado DEPOIS da 190000 (nasce v=4, sem backup) não é revertido por nenhum `_down` (mantém "título + cor" até ser re-marcado).
    Banco ANTES do site (site velho + banco novo = ok).
    **Lançamento configurável (dez/2026; Cadastro › Atributos › Lançamentos) — volta LIFO e inversos ANTIGOS que recusam:** a ida
    (`20261230100000_lancamento_opcoes`) acrescenta 1 INSERT ao `_seed_tenant_defaults` (md5 `68fa8c35` → `eb4068c2`) e cria 2 RPCs de escrita
    que CITAM `_seg_exige_pagina`. Com ela viva: o inverso da Integração 1 (`20261007100000_integracao_1_tabelas_down`) RECUSA (guarda md5 do
    seed: só aceita o ANTES ou o ANTES + o trecho da Integração) e o `_down_drop` da S3a (`20261101100000`, DROP do helper) RECUSA enquanto as
    RPCs o citam; o `_down_drop` da Modularidade T1 (`20261103100000`) só varre `_exige_modulos`/`_tenant_modulo_ligado` e NÃO recusa por causa dela
    (a ordem LIFO é a mesma). Toda recusa é P0001 e nada muda. Ordem: SITE → `20261230100000_lancamento_opcoes_down` (NEUTRO: seed de volta ao
    ANTES, RPCs neutras, `_relatorio_catalogo` de volta ao rótulo "Semana"; a TABELA e os dados FICAM) → os inversos acima; `_down_drop`
    opcional DEPOIS, horário calmo, e a tabela só cai com `SET LOCAL app.confirmo_apagar_lancamento_opcoes = 'sim'`. O roteiro
    `.superpowers/integracao/mig/volta-producao.sh` não existe mais no repositório: o kit de deploy usa
    `savepoints/deploy-lancamento-2026-12-11/kit/` (README, ida, volta, volta-drop, passo0). Harness: gancho `LANC_TXN=1` (`db.ts`) e `voltaLancamentoSePreciso`
    (`tests/integration/lanc-helpers.ts`; chamado antes do inverso 1 em `integracao-helpers.ts`, dos `S3A_DOWN_DROPS` em `voltaS3a(c, true)` e
    dos `_down_drop` da Mod nos testes `mod-1/2/3`). Remover a ÚLTIMA opção da loja é recusado (`lancamento_ultima_opcao`).
    **Status/Lacrado/Molde (dez/2026; `20261230110000_status_lacrado_molde`; desenho `docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md`):**
    o valor gravado `status_planejamento = 'planejado'` NÃO muda — só o NOME na tela ("Em desenvolvimento"); `aprovado` é valor NOVO (escolhido à mão) e vale
    onde `planejado` vale (libera o Enviar Ordem de Criação; conta em Desenvolvimento no comprado sem Ordem). Lista única e ordem: Em planejamento · Em
    desenvolvimento · Aprovado · Reprovado (`src/lib/status-planejamento.ts`, pura; espelho SQL no Exportar e no Relatório, anti-drift em
    `status-lacrado-molde.test.ts`). **A ida** (BEGIN…COMMIT; AccessExclusive curto em `modelos`, metadata-only: HORÁRIO CALMO; 55P03/40P01 = nada mudou, rodar
    de novo): 2 colunas em `modelos` (`lacrado boolean NOT NULL DEFAULT false`, `molde text`, NULL = vazio) + 5 funções por troca de texto exata sobre o texto da
    PRODUÇÃO: `salvar_card_planejamento` (`lacrado`/`molde` entram na lista FECHADA do `_header`; `lacrado` só booleano JSON — senão `P0001 lacrado_invalido:
    esperado true ou false` e nada grava; `molde` aparado nas pontas, vazio = NULL; header sem as chaves NÃO mexe nos valores), `_dashboard_colecao_core`/
    `_dashboard_producao_core` (comprado sem Ordem entra em Desenvolvimento com `COALESCE(status,'') IN ('planejado','aprovado')` — o COALESCE é obrigatório,
    NULL segue no Planejamento), `_exportar_produtos_core` (3 chaves `status_planejamento` com o nome da tela, `lacrado` Sim/Não, `molde`: escalares do produto,
    nível 1 repetido no 2; espelho `campos-export.ts`, só leitura em `colunas-editaveis.ts`) e `_relatorio_dim_sql` (rótulo da dimensão `etapa_planejamento`; a chave
    crua não muda). NÃO mexe: wrapper `exportar_produtos`, `_relatorio_catalogo`, `_seed_tenant_defaults`, `otb_excluir_colecao`. Lacrado (até o 63º) não trava nada — desde o 64º trava a grade planejada, com botão e permissão próprios, e o `lacrado` do `_header` só passa se igual ao gravado (ver "Deploy 64º" › (b)); não é
    requisito de kanban e não vai a Dashboard; Integração/API e Importar não mudam. **md5 ANTES (= produção) → DEPOIS:** `salvar_card_planejamento` ca8207f3 → a0a165eb;
    `_dashboard_colecao_core` e216bde5 → 4811dba2; `_dashboard_producao_core` 2faa3210 → 25c3e6b8; `_exportar_produtos_core` d98c7e58 → 894a1594;
    `_relatorio_dim_sql` 6f090bc8 → aee3188d (a guarda recusa, P0001 `slm_dep:`, se algum vivo não é nem o ANTES nem o DEPOIS); no 64º a 500000 leva esses dois a `7f0f4c48`/`e9b91b8f` e o `20261230110000_down` RECUSA com ela viva (ver "Deploy 64º" › (b)). **Banco ANTES do site**
    (site novo + banco velho = o Salvar do Sheet recusa `header_campo_invalido: lacrado,molde`). **Volta LIFO:** SITE → `20261230110000_down` (NEUTRO: devolve os 5
    textos; as colunas e os valores FICAM; ⚠️ SITE ANTES do `_down` — site novo + banco neutro = TODO Salvar do Sheet recusa) → `20261230100000_down` → …;
    `_down_drop` opcional DEPOIS (DROP COLUMN: AccessExclusive em `modelos`; com `lacrado = true` ou `molde` preenchido exige `SET LOCAL
    app.confirmo_apagar_lacrado_molde = 'sim'`; sem o `_down` antes recusa). **Dados que NÃO voltam sozinhos:** o STATUS `aprovado` já gravado — o `_down` não mexe
    em nenhum card (as colunas `lacrado`/`molde` e os valores também FICAM). Card em `aprovado` continua `aprovado`; no site VELHO ele aparece SEM status (o Select
    antigo só conhece 3 opções) e o gate antigo do Enviar Ordem (`!== "planejado"`) o BLOQUEIA até alguém passá-lo a Planejado (pelo Sheet ou pelo BulkEdit); o
    comprado sem Ordem em `aprovado` volta para o balde Planejamento dos Dashboards; e um filtro "Status = Aprovado" já guardado (`useUserPref`) segue filtrando a
    lista sem a opção visível — limpar o filtro Status salvo. Nada quebra nem se perde (o Salvar do site velho mantém `aprovado`). **Inversos ANTIGOS que recusam (P0001, nada muda) com a ida viva — desfazer esta antes:**
    `20261221120000_fechamento_travas_down` (`salvar_card_planejamento`), `20261103120000_mod_kanban_colecao_down` (os 2 Dashboards), `20261226100000_exportar_lancamento_down`
    e `20261219120000_relatorio_export_colaboradores_down` (`_relatorio_dim_sql`/`_exportar_produtos_core`). Harness: gancho `SLM_TXN=1` (`db.ts`), `tests/integration/slm-helpers.ts`
    (`slmViva` = md5 de `salvar_card_planejamento` no DEPOIS, NÃO "a coluna existe": o `_down` deixa as colunas; `aplicaSlm`, `voltaSlmSePreciso`, `md5SlmSucessor` — pino
    antigo igual a um ANTES aceita o DEPOIS); `voltaSlmSePreciso` roda antes dos inversos acima nos testes que os aplicam. ⚠️ `SLM_TXN=1` segura AccessExclusive em
    `modelos` até o fim da txn: teste com 2ª conexão em `modelos` leva 55P03 só nesse modo (mesma classe do `MOD_TXN`).
    **Release PC — pai por cor (dez/2026; `20261231300000` + `310000` + `320000`; spec `docs/superpowers/specs/2026-12-16-integracao-pai-por-cor-design.md`, plano
    `docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md`):** a API v1 — MESMO endereço, `versao` segue 1 (precedente da A2) — deixa de entregar 1 objeto por
    PRODUTO e passa a entregar **1 objeto por COR** (o pai; pedido do dono em 12/dez, dito em palavras dele na spec, seção "Intenção": o pai é o SKU sem o tamanho, o filho é o SKU
    com o tamanho, e as informações, por mais que se repitam, ficam separadas por variante) com os tamanhos em `variantes`. ⚠️ **MUDA o contrato da API → avisar o ERP.** **Decisões do dono (16/dez, não reabrir):** (1)
    Integrável/Integrado, a trava e a tela Integração › Produtos seguem POR PRODUTO — marca-se o produto uma vez e TODAS as cores saem juntas, cada cor um pai; (2)
    MESMO endereço (a v1 muda de formato no dia do deploy; nada de v2 em paralelo) e a chave existente (`integracao_chaves`) continua valendo; (3) reentrega: o desenho
    assume 0 produto integrável/integrado (cópia = produção pós-61º) — o Passo 0 do kit PARA se `integracao_produtos.estado IN ('integravel','integrado')` ≠ 0 ou
    `integracao_linhas` ≠ 0 (legado com variantes e sem linha `pai` = 500 fail-closed); **P1 = A:** loja sem Formato do SKU (`partes` NULL/`[]`) ou cor sem sigla =
    FALTA `N cor(es) sem SKU até a cor (ex.: <cor>)` (só com `ref_sku` marcado; hoje atinge 1 produto na French e 2 na Delight — avisar o dono no deploy) e o produto
    não fica integrável (produto sem REF já era falta `REF`, sem ramo especial). **SKU do pai = o SKU completo MENOS SÓ o tamanho** (Formato do SKU da loja sem a parte
    `tamanho`; o separador `tamanho|próx` vira `ant|próx`); no futuro o código do fornecedor entra no SKU (posição ainda não fixada pelo dono) e o pai o herda sem mudar esta regra.
    **`300000` (schema):** `integracao_linhas` ganha `variante_key uuid` e `tamanho_key text` (nullable); o CHECK `integracao_linhas_tipo_chk` passa a 3 valores
    (`produto|pai|variante`); índice único parcial `integracao_linhas_pai_unico (modelo_id, variante_key) WHERE tipo = 'pai'` (23505 traduzido em `erro-mensagem.ts`,
    como o B4); helper NOVO `_sku_config_sem_tamanho(jsonb)` (IMMUTABLE STRICT, REVOKE dos 3) ⇄ espelho TS `formatoAteCor` (anti-drift
    `tests/fixtures/sku-ate-cor-casos.ts` × `sku-sem-tamanho-antidrift`/`sku-ate-cor-formato`). **`310000` (retrato):** o marcador vai a **`v=6`** e o retrato grava,
    entre a linha `produto` e as `variante`, 1 linha `tipo = 'pai'` por `variante_key` (ordem: produto · pai A · A×t… · pai B · …) — `nome` = R4 sem tamanho, `ref_sku`
    = SKU até a cor, `titulo` R8, `cor_base`/`cor_apelido`, `tamanho` null e o resto REPETIDO do produto; `foto`/`aviamentos` ficam na linha `produto` e a API os repete
    em cada pai; a filha segue no MESMO formato do pai; o retrato devolve também `pais[]` (`{variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome,
    titulo}`, irmã de `meta`) para a tela; `integracao_marcar` grava as 2 chaves (Log `integrar` = `{campos, sublinhas, pais}`); `_integracao_exemplo` (modo teste)
    ganha o pai "<nome> Cor Exemplo"/`EXPLnnnn-COR` + P/M, com `variante_key = md5('exemplo-pai-N')::uuid` (IMMUTABLE). **`320000` (leitura):** `_integracao_ler` e
    `integracao_gerar_json_ler` devolvem `variante_key`/`tamanho_key` na linha (a MESMA troca de texto nas 2; página, cursor e confirmar continuam POR PRODUTO) e
    `integracao_listar` compara `pai`+`variante` SÓ com retrato GRAVADO `v>=6` (guarda igual à da R8) e devolve `pais` — mudar o Formato do SKU ou a sigla de cor acende
    `sublinhas` no "i" (precedente I3/P-128). **md5 ANTES → DEPOIS das 6 funções:** `_integracao_retrato_core` 6727ce08 → 73cc7ed7 · `integracao_marcar` da016da4 →
    cef15b54 · `_integracao_exemplo` 31cfcae7 → 07f7da73 · `_integracao_ler` 1ac58b34 → adfa6a2b (a 1ª redefinição desde a A2: o pino 1ac58b34 deixa de valer — A2 acima
    e anti-drift `integracao-11-gerar-json`) · `integracao_gerar_json_ler` 5ba46a17 → afd57bd3 · `integracao_listar` 5fd15e4b → de5de4e2 (+ helper 4646501a;
    ACL/atributos iguais aos de antes; `_exportar_produtos_core` 894a1594 NÃO foi tocado). **Site:** `montarResposta` (`resposta.ts`) monta 1 objeto por pai
    (`variantes` = as linhas `variante` do mesmo `variante_key`); **`cor_chave`** = 5ª chave de IDENTIFICAÇÃO (`produto_id, cor_chave, loja_id, loja_nome,
    integrado_em`) = o `variante_key` (uuid estável de cor+apelido), RESERVADA (`CHAVES_RESERVADAS`), em todo item (pai E filha) e SEMPRE presente (`null` SÓ no produto
    SEM variantes: sem linha `pai`, 1 objeto com `cor_chave: null` e `variantes: []`; produto com tamanho e sem cor tem pai com `cor_chave` preenchida — a de
    `_sku_variante_key(NULL,NULL)`); **`pagina.produtos`** = nº de MODELOS da resposta —
    `limite`/`maximo`/cursor/confirmar seguem contando PRODUTOS (D21 "a família nunca se divide"), então `produtos[]` pode ter MAIS itens que `limite`
    (`RespostaLer.pagina` de entrada segue `{limite, maximo}`); ligação no ERP: pai = `produto_id` + `cor_chave`, variante = `produto_id` + `ref_sku`. `validarFormato`
    falha fechado (500) com pai repetido, `variante_key` vazia ou variante sem pai. **A1 (bug do 53º/tecav, corrigido junto):** o banco entrega `aviamentos` POSICIONAL
    e o site o tratava como chave reservada (500 em toda chamada de loja com o campo marcado); `traduzirAviamentos` converte antes de validar (rota, modo teste, Gerar
    JSON e `montarResposta`). Telas: `produtos.ts` (`retratoDe` com 3 tipos), `IntegrarDialog` "Pais por cor N · Sublinhas M", Gerar JSON "N produtos · M pais por cor",
    Log ("1 pai por cor"/"N pais por cor"), aba API ("Linhas (produto + pais + sublinhas)": o número é o `count(*)` de `integracao_linhas`, que inclui a linha do
    produto) e Integração › Produtos com as sublinhas sob 1 cabeçalho por cor (só leitura); o resumo do `IntegrarDialog` também mostrava "[object Object]" na célula de
    aviamentos (mesmo bug do 53º; `LinhaPrevia.aviamentos` + `textoAviamentos`);
    **Manual da API** (identificação por cor, `cor_chave`, `pagina.produtos`, exemplos, FAQ, checklist; o `titulo` do pai leva a cor; `cor_chave: null` só sem variantes) + 1 frase no
    Exportar ("SKU · Até cor") e no Importar fotos por cor. **Impacto cruzado (mapa-impacto):**
    Exportar dados lê só `integracao_produtos.estado` (selo travado) — o nível "Até cor" é a REFERÊNCIA do SKU do pai (mesma regra; o inline do
    `_exportar_produtos_core` e o do `_exportar_armario_core`, "SKU PAI" do Armário, ficam: trocar pelo helper = débito); Importar fotos por cor usa a mesma regra
    (`formatoAteCor` = espelho oficial); Dashboard/OTB/Custo (`_custo_previa_lista`, `_e1_correcao_*`, `fn_modelo_versao_congelar_aplicar`) leem só `integracao_produtos.estado` —
    sem mudança; o Relatório não lê a Integração nem o `sku_config` (conferido no banco: nenhuma função `_relatorio_*` cita `integracao_*` ou `sku_config`; o "achado" do mapa-impacto em
    `relatorio_export_colaboradores` é só o NOME da migration `20261219120000`, que também redefiniu o `_exportar_produtos_core` — Exportar —, e é ele quem lê o `sku_config`); Regerar SKU (`_regerar_pulo_integracao`: `EXISTS integracao_linhas`) pula igual; `_integracao_confirmar`, `integracao_gerar_json_confirmar` e
    `integracao_desfazer` agem por `modelo_id` (a linha `pai` entra junto, sem mudança); a trava é por produto, igual (nenhum gatilho novo) — o SKU do pai depende de
    `sku_config`/`cores.sigla_sku`, NÃO travados; foto por cor (`modelo_variante_fotos`) e peso por cor do comprado NÃO entram (card separado, com trava). **Ida:**
    banco ANTES do site (site novo + banco velho: produto SEM variantes sai pelo fallback do produto sem pai, mas produto COM variantes e sem linha `pai` derruba a resposta INTEIRA da página que o contém (500:
    `validarFormato` falha fechado e lança por página, não só por aquele produto), por isso o banco vai antes e o Passo 0 exige 0 integrável; publicar o site logo depois); a `300000` toma AccessExclusive em
    `integracao_linhas` por ms (HORÁRIO CALMO; `lock_timeout 1500ms`, 55P03 = nada mudou, rodar de novo), `310000`/`320000` só catálogo; o retrato custa mais (T2: ≈ +29%, ≈ +0,7
    ms/produto, medido numa cópia compartilhada e ruidosa; a revisão final, com a cópia quieta, mediu o bloco novo do SKU em ≈ +3% e não viu motivo para otimizar; só
    `listar`/`previa`/`marcar` o chamam). **Volta LIFO:** SITE → `320000_down` → `310000_down` (apaga as linhas `pai` e devolve os 3 textos) →
    `300000_down` (recusa com pai vivo; CHECK volta a 2 valores; colunas/índice/helper FICAM) → `300000_down_drop` opcional (AccessExclusive, horário calmo; com
    `variante_key`/`tamanho_key` gravados exige `SET LOCAL app.confirmo_apagar_pai_cor='sim'`) — só então os inversos da tecav (`20261220110000_down`/`100000_down`,
    cuja guarda exige o retrato 6727ce08). **Guardas LIFO (Ruling P7):** o `310000_down` e o `300000_down_drop` RECUSAM (P0001, ASCII,
    nada muda) enquanto a `320000` estiver viva — `_integracao_ler` no texto dela (md5 adfa6a2b); a ordem certa é `320000_down` → `310000_down` → `300000_down` →
    `300000_down_drop`.
    **Inversos/idas ANTIGOS que recusam (md5) com a `320000` viva:** Gerar JSON `20261102100000` (ida e `_down`), A2 `20261030130000`, tecav `20261220100000`, I3b
    `20261030110000`, r8a `20261103190000` (a ida, o `_down` e o `_down_drop`) e a ida da r8b `20261103191000`; `20261007150000_integracao_6_api_down` apaga `_integracao_ler` SEM
    conferir. Integrável marcado DEPOIS da ida (nasce `v=6`) e voltado pelo `_down` fica com retrato `v=6` sem linhas `pai`: a API velha o entrega como antes; re-marcar
    refaz. Harness: gancho `PAICOR_TXN=1` (`db.ts`, no fim da cadeia), `tests/integration/paicor-helpers.ts` (`aplicaPaiCor`, `voltaPaiCorSePreciso`,
    `md5PaiCorSucessor`) e `integracao-12-pai-cor.test.ts`; ⚠️ o gancho segura AccessExclusive em `integracao_linhas` até o fim da txn (teste de OUTRA frente com 2ª
    conexão nessa tabela leva 55P03 só nesse modo).


**Docs de referência LOCAIS (gitignored, manter atualizados — papel do agente `docs-keeper`):**
`docs/mapeamento-campos-calculos.md` (campos×campos, fórmulas, etapas),
`docs/plano-de-ataque.md` (auditoria das 7 frentes + Fases; rastreia o feito) e
`docs/api-integracao-erp.md` (leitura p/ ERP: o quê + quando o dado é final). Ler/atualizar
ao mexer em consumo/grade/estoque/custo/financeiro/CQ.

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
`cq_confirmado`/`cq_pos_confirmado` → batem com os botões "Confirmar Controle de Qualidade"/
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
regra no servidor liga a chave). ⚠️ **ARMADILHA:** com a chave ligada e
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

15. **Custo previsto derivado no servidor (release 8, contas certas C; plano `.superpowers/sdd/2026-09-30-contas-certas-cd/plan-cd.md`)** —
    `modelos.custo_peca_previsto`, `custo_tecido/forro/entretela/aviamento_total` e o `custo_previsto` das linhas do BOM
    (tecido/aviamento/etiqueta) de `origem='interno'` são calculados NO BANCO (`20261019300000_custo_previsto_servidor.sql`);
    o front (C3) **não manda mais** esses campos — `trg_modelo_custo_derivado` (BEFORE UPDATE em `modelos`, `WHEN` OLD×NEW)
    **reverte** gravação do cliente neles (só passa com a GUC `app.custo_sistema='on'`). **Fila + processador:** os gatilhos de
    ficha/preço (`trg_custo_fila_*`, um por evento, `FOR EACH STATEMENT` com transição; em `modelos` por linha com `WHEN`)
    enfileiram em `custo_recalculo_fila` (RLS sem policy, `REVOKE ALL`); o **CONSTRAINT TRIGGER adiado**
    `trg_custo_processar_fila` roda no COMMIT (`fn_custo_processar_fila`): orçamento de **3 s contados de
    `statement_timestamp()`**, lotes de **25** cards, `SKIP LOCKED` (nunca espera trava), linhas travadas em `ORDER BY id`;
    o que sobra **fica na fila** e o **WARNING (ASCII) nunca aborta o COMMIT do usuário**; o `DELETE … RETURNING` fica DENTRO do
    bloco protegido (R1: nunca perde recálculo; lote falhou → card a card, cada um com sub-bloco EXCEPTION); card que falha
    **5 vezes** (`tentativas`) para de ser tentado sozinho e segue na fila; **rearme** na próxima edição real do card
    (`_custo_enfileirar`: `criado_at = clock_timestamp()`, `tentativas = 0`, só se a linha não foi escrita por ESTA transação
    — `xmin` — ou já falhou; o gatilho adiado escuta INSERT e `UPDATE OF criado_at`). O aplicador
    (`_custo_recalcular_modelos`) liga `app.custo_sistema='on'` e **RESTAURA** o valor anterior ao sair. **Cálculo:**
    `_custo_calcular` espelha `recomputeBlock`/`recomputeAviamento`/`recomputeEtiqueta`/`pecaCom` (TS só alimenta a prévia ao
    vivo do Sheet; o valor que vale é o do servidor); anti-drift com tolerância **0,01** por linha (caso do meio centavo: preço
    1,005 → SQL 1,01, TS 1,00, documentado); `custos_adicionais[].valor` = número, string numérica ou 0 (R-CD6). Consulta de
    preço **SEMPRE filtrada pela loja do modelo** (M3, nunca por id solto). **RC1:** `_precos_tecido_congelado_core(_modelo,
    _tenant)` + wrapper JWT (preço do tecido pela OC vinculada congelada, agora também chamável pelo servidor). **Congelar
    (P-169 A, R-CD1):** mudança de preço de catálogo (`artigos`, `aviamentos`, `etiquetas`, `variantes_etiqueta`,
    `ocs_tecido_itens`) **pula** o modelo cuja `cad.enviado_corte` (EXISTS no 1 CAD por modelo); editar a ficha (linhas do BOM,
    `modelo_tecido_variantes`, `modelo_tecido_oc_links`, `modelo_servico_mo`, `custos_adicionais`/`origem`) recalcula o
    **modelo INTEIRO com os preços de HOJE** — inclusive card já cortado (R3, aviso ao dono); reverter o corte
    (`enviado_corte` true→false) **re-enfileira**. **Autor da auditoria** (`fn_audit`) = quem disparou a transação (quem mudou o
    preço do artigo aparece como autor dos N cards — R-CD5); só a correção única sai como "Sistema". Toda escrita do aplicador
    usa `IS DISTINCT FROM` (obrigatório: UPDATE sem mudança real sobe o `rev` à toa — antes da T5 da Modularidade, 1× por
    linha do BOM; desde ela, 1× por transação). **Revenda/importado NÃO são tocados** (o previsto deles vem dos ramos próprios de
    `_custo_unitario_modelos_core`). Limite consciente (R-C1c): UPDATE do cliente só de `custo_previsto` de uma linha não é
    recalculado até a próxima edição do card. **Correção única (P-166 A):** `20261019310000_custo_previsto_backfill.sql` só
    cria `_custo_backfill_rodar(_aprovado jsonb, _hash text, _n int)` (+ `_custo_previa_lista`/`_custo_lista_hash`/
    `_custo_lista_canonica`) e a tabela de backup `_bkp_custo_previsto` (modelos + linhas do BOM, antes/depois por lote); NÃO
    recalcula sozinha. Só roda com a **lista aprovada pelo dono** (linhas do `passo0-cd-lista-canonica-<ts>.txt`, gerada pelo
    kit SOMENTE-LEITURA do Passo 0-CD a partir de `supabase/consultas/custo_previa_lista.sql`; hash = `hash_lista` do kit),
    em `BEGIN; SET LOCAL app.confirmo_recalculo_custo='sim'; SELECT _custo_backfill_rodar(...); COMMIT;` (R-C2c). Conferência
    R-CD7: hash/`n` errados, id fora da aprovada ou `antes`/`depois` divergente abortam (P0001 ASCII); modelo **enviado ao corte
    depois da aprovação é PULADO e relatado** (R-C2b; os cortados não entram na correção, R-CD2). **Ordem das travas**
    (R-C2a): SHARE nas tabelas de preço/corte PRIMEIRO, depois SHARE ROW EXCLUSIVE em `modelos`/BOM (evita deadlock com o
    gravar de preço); o kit repete em 40P01/55P03, em horário calmo. **Volta (R2):** site primeiro; `300000_down_neutraliza`
    (só `CREATE OR REPLACE`, sem trava) → `300000_down` (`DISABLE TRIGGER` + neutraliza + restaura `precos_tecido_congelado`;
    **sem DROP**) → `300000_down_drop` SEPARADO (DROP TRIGGER prende ~23 tabelas auth/storage/realtime até o COMMIT —
    `supautils.policy_grants`; transação curtíssima, horário calmo); `310000_down` derruba as 4 funções mas **MANTÉM
    `_bkp_custo_previsto` e os valores gravados**; devolver os custos antigos é passo explícito à parte
    (`supabase/rollback/20261019310000_custo_previsto_restaurar.sql`, só com decisão do dono; pode deixar uma linha do BOM
    fora de passo com os totais até a próxima edição — inofensivo, R-C2d).
    **Insumo vinculado a UM tamanho no custo e na baixa (R1, out/2026; `20261103171000`/`172000`/`173000`; regra e helpers no bloco
    Cadastro › Insumos):** TODA conta que antes usava "consumo × grade TOTAL" para insumo passa a usar os helpers da `170000` — insumo
    sem vínculo = idêntico ao de hoje (fator 1; diff-validado byte a byte nas 7 lojas da cópia), vínculo = consumo × peças DAQUELE
    tamanho. (1) **Custo PREVISTO rateado (A3):** `_custo_calcular` usa `consumo × _insumo_fator_custo(...)` = preço × consumo × (1+perda)
    × (peças do tamanho ÷ grade total do modelo); grade vazia ⇒ fator 1 (custo cheio, como hoje, até existir grade); tamanho fora da
    grade ⇒ 0. (2) **Fila:** `fn_custo_fila_preco` enfileira também ao mudar `tamanho_vinculado`/`formato_tamanho` do insumo e o `tamanho`
    de `variantes_etiqueta`; **`fn_custo_fila_grade`** (3 gatilhos AFTER STATEMENT em `modelo_grades`, `trg_custo_fila_grade_ins/upd/del`)
    enfileira o card interno COM insumo vinculado quando a grade muda (só linha que mudou de verdade; ≤1 card por Salvar — o 2º
    enfileiramento da mesma txn não rearma) — ambos chamam `_custo_enfileirar(…, true)`: **o CONGELADO vale (A4): card já enviado ao
    corte NÃO é movido** por mudar vínculo/grade (ficou com o rateio antigo; é o R-CD1). (3) **Custo REAL (A5):** `_custo_unitario_modelos_core`
    (CTE `mat`, soma de `cad_etiquetas`) rateia pela grade do CAD (`_grade_mapa_cad(cad, true)`, real senão planejada por linha; total =
    o MESMO da coluna `grade`); só muda a chave `real` de card cortado com insumo vinculado, e sempre para MENOS ou igual. (4) **Baixa de
    estoque da revenda:** `_estoque_etiqueta_core` (`baixa_revenda`) por peças recebidas do tamanho; `_receber_oc_p_acabado_core`
    materializa `cad_etiquetas` pela mesma regra (sem baixa em dobro depois do "Enviar para PCP"). (5) **Explosão/Fichas/Sheet:**
    `quantidade_planejada`/`quantidade_enviar` do `cad_etiquetas` (`montarCadPayload` + `tamanhoPorEtiquetaDe`), Explosão (chip "Só tam. M",
    aviso âmbar fora da grade, "a enviar" gravado vale — A6) e impressões (UMA linha por insumo vinculado). **Revenda/importado: o
    PREVISTO no TS usa fator 1 (A7 — a grade cor×tamanho do comprado mora em `useGradeComprado`, fora do `useFichaBom`); o servidor
    (baixa/materialização) segue a regra.** ⚠️ **A6 — SEM retroatividade:** `cad_etiquetas.quantidade_enviar` já gravado não muda ao ligar o
    vínculo; o 1º Salvar do Sheet num CAD AINDA NÃO enviado ao PCP regrava `cad_etiquetas` (o "a enviar" manual é refeito — até o 63º; desde o 64º, com a chave da 450000 ligada, o Salvar devolve a conferência por par: ver "Deploy 64º" › (a)); depois de
    "Enviar para PCP" a trava impede. Limites: `_grade_mapa_cad` usa a grade PLANEJADA nas linhas de `cad_grades` com
    `grade_total_real` NULL (CAD de revenda com variante que saiu antes da 2ª OC pode contar células a mais); CAD cortado cujo
    `grade_total_real` ≠ Σ do mapa (legado; 20 de 485 na cópia, todos não cortados) subestima/superestima o `real` do insumo vinculado.
    Em `_custo_calcular` os helpers (`SET search_path`, não inlináveis) rodam por linha de insumo mesmo sem vínculo (medido: < 0,5 s nas 7
    lojas; orçamento do processador 3 s/lote de 25). Anti-drift: fixtures `GRADE_FATOR`/`CASOS_ETIQUETA_FATOR`/`CASO_MODELO_FATOR` em
    `tests/fixtures/custo-bom-casos.ts` (TS `recomputeEtiqueta(r, map, fator)` ⇄ SQL; `custo-bom-antidrift` + `custo-previsto-servidor` (h)).
    O `custo_previsto` ao vivo do Sheet é só prévia (o do servidor vale).

## Sheet unificado do Planejamento (F3, set/2026)

O Sheet do Planejamento de Produto (`src/components/planejamento/PlanejamentoDetail.tsx`, seções
em `src/components/planejamento/planejamento-detail/` + `ficha/`) passou a editar TUDO do
Desenvolvimento: equipe/cronograma, Ajustes na Prova, BOM (tecidos/aviamentos/insumos/grade),
**CAD** (seção nova, reusa `CadTecidosSection` do Dev sem modificar), **Enviar à Explosão**
(`enviar_modelo_para_cad`), **Ficha Técnica** (imprime `PrintFicha` do Dev), **Importar dados**
(staging no rascunho/BOM/CAD — só o Salvar grava; Observações do bloco grava na hora), menu **⋯**
(Duplicar/Importar/Ficha Técnica/Cancelar Ordem) e as seções de revenda/importado. "Ver no
Desenvolvimento" **SAIU** (abria um 2º editor do mesmo BOM por cima do card — o Sheet já tem as
seções do Dev). **O Sheet do Dev (`src/components/desenvolvimento/`, `ModeloDetailPanel.tsx`) fica
INTACTO até a F5** (decisão 8 travada da campanha) — gate reproduzível: `git diff --name-only
savepoint-pre-unificacao-2026-09-22 -- src/components/desenvolvimento/
src/components/producao/cad/CadTecidosSection.tsx` dava vazio até a F5 (a F5a mexeu no Dev só para
o modo leitura — ver abaixo). Com **2 editores do mesmo BOM**
agora possíveis (Sheet do Planejamento e Sheet do Dev, cada um aberto por uma pessoa), a proteção
é a de sempre: `modelos.rev` otimista (P0409 se o outro salvou primeiro) + **conflito de SEÇÃO**
(ex.: `secao:bom` — "manter meu" fecha o aviso, "usar o novo" descarta e recarrega do servidor).
⚠️ **Regra operacional (não é travada pelo código): não editar o mesmo card nas duas telas ao
mesmo tempo** — o canal Realtime do Sheet do Planejamento escuta UPDATE em `modelos`, mas as
edições da Explosão/CAD feitas ali só bumpam o `rev` do `cad` (`trg_colab_rev_cad`), que o Sheet
do Dev aberto em paralelo não escuta; o Dev não recarrega o CAD sozinho. A etapa do kanban
("Mover para…") fica **FORA do Salvar** — muda na hora, direto pela RPC do kanban. Campo novo
`modelos.descricao_produto` (seção 1, migration `20260930180000`) editável nos dois Sheets.

**Sheet do Dev SÓ LEITURA + trava por seção (P-53 → F5a P-104/P-110/P-113, set/2026):**
**R7 (05/out, P-48 A de volta): HOJE `const SHEET_DEV_SOMENTE_LEITURA = false` em `criacao.desenvolvimento.tsx` — o card do kanban do
Desenvolvimento abre o MESMO `PlanejamentoDetail` do Planejamento (único editor do card; montado SÓ com `openId`, senão abriria o Dialog de
"Novo"), com `contexto="desenvolvimento"` (`planejamento-detail/contexto.ts`): o contexto SÓ troca o rótulo do breadcrumb para
"Desenvolvimento" (`rotuloTelaBreadcrumb`; antes saía "Planejamento de Produto" — fix L-1, `452d876d`); `abertoPorCima` e o resto agem
como "planejamento". Fechar/salvar invalida o quadro (`invalidarQuadro`). A trava por seção pelas 2 permissões ("nem ganha nem perde")
vale. O ramo `ModeloDetailPanel somenteLeitura` segue no código ATRÁS da chave, OCULTO (NÃO apagado — faxina depois): o texto abaixo
descreve esse Sheet antigo e só volta a valer se a chave for religada para `true` (teste `tests/unit/dev-sheet-oculto.test.ts` fixa a
chave `false` + os 2 ramos).**
o Sheet antigo do Dev (`ModeloDetailPanel`) VOLTOU a abrir ao clicar no card do kanban do
Desenvolvimento, mas SÓ PARA LEITURA: `criacao.desenvolvimento.tsx` passa
`somenteLeitura` (`const SHEET_DEV_SOMENTE_LEITURA = true`; substitui o antigo
`SHEET_DEV_ATIVO=false` que o escondia). Em modo leitura TODO caminho de escrita do Sheet é
bloqueado na UI E no handler (save/BOM/CAD/MO/etiquetas/Enviar à Explosão/aprovar MO/Importar/
uploads/Ajustes na Prova/Observações) — testes `tests/unit/f5-dev-somente-leitura*.test.ts`
(inclui asserções de fonte que falham se uma guarda for apagada); a seção CAD re-carrega a cada
mudança do servidor (não há rascunho a proteger). Rodapé = SÓ **Voltar · Imprimir · Ir para P.
Produto** (`/criacao/planejamento?modelo=<id>`; some sem `canView("criacao_planejamento")`);
Imprimir = mesma Ficha Técnica, só no computador (P-36 B) e só após Enviar à Explosão (P-113 A).
O arraste/"Mover para…" do QUADRO seguem valendo (são ações do board, não do Sheet). Com
`somenteLeitura=false` o componente é byte a byte o de antes. O Sheet do Planejamento é o ÚNICO
editor de card. Com um só editor, `PlanejamentoDetail.tsx` decide
POR SEÇÃO, pelas DUAS permissões (`criacao_planejamento`/`criacao_desenvolvimento`), o que cada
usuário edita — não herda mais uma permissão só: preço de venda é seção à parte
(`criacao_planejamento:preco_venda`); campos compartilhados (coleção/subcoleção/linha/semana/mês/
ano, croqui/anexos, aviamentos/M.O., grade do comprado) seguem editáveis por QUALQUER um dos dois
papéis, espelhando o que o Dev antigo permitia; ações de ciclo (Lançar, Duplicar, Cancelar Ordem,
Enviar Ordem de Criação, Excluir) são só do Planejamento. A leitura pelas 2 permissões NÃO trava mais o `SheetContent`
inteiro (C-056/C-057, 17/dez) — ver o parágrafo seguinte.

**Somente leitura que NAVEGA (C-056/C-057, 17/dez; `src/components/shared/leitura-navegavel.tsx`):** um `<fieldset disabled>`
desabilita todo `<button>`/`<input>` descendente e um `<fieldset disabled={false}>` aninhado NUNCA reabilita. Quem só VÊ o card
ficava sem abrir as seções, sem Voltar, sem o ⋯ e sem os "Tentar de novo". Regra: (1) o Sheet que decide a leitura POR SEÇÃO usa
`SheetContentNavegavel` — o fieldset do `SheetContent` fica LIVRE (`ReadOnlyScope value={false}` por fora, o valor de verdade por
dentro) e a trava de escrita vive nos fieldsets de DENTRO (cabeçalho, grupos A/B, ações do rodapé `sheet-rodape-acoes`/`-enviar` e a
rede `sheet-peca-teste-leitor` = `sheetSomenteLeitura && !podeEditarPT`); ⚠️ por isso **controle NOVO fora desses fieldsets fica vivo
para o leitor** — a única barreira é a varredura do teste `planejamento-leitor-navega` (falha se o leitor ganhar qualquer controle
habilitado além de Close/Mais ações/Voltar). (2) Controle de NAVEGAÇÃO/RELEITURA que precisa viver dentro de um grupo travado NÃO é
`<button>`: é `BotaoNavegacao`/`BotaoLeitura` (`div|span role="button"`, Enter/Espaço, `pointer-events-auto` para o perfil "só Peça
Teste") — cabeçalho do acordeão (`CabecalhoSecao`), "?" da Ajuda, "i" (`InfoHover`/`CondicaoInfo` viraram `span role="button"` no
APP INTEIRO), os "Tentar de novo" que relêem, "Tentativas anteriores" da Peça Teste; zoom da miniatura (`ImagePreview`
`pointer-events-auto`, app-wide). (3) O ⋯ fica ENTRE os 2 fieldsets do rodapé: o leitor vê só Ficha Técnica e Histórico. **Nunca
converter o que GRAVA** (campo, Salvar, "Mover para…", ação de escrita seguem `<button>`/`<input>` sob a trava). Seletor de teste:
`[role="button"]`, travado = `aria-disabled`. Testes: `tests/unit/_fix_hidratacao/planejamento-leitor-navega.test.ts` (render real,
perfis leitor / só Peça Teste / editor) e `tests/unit/leitura-navegavel.test.ts`.
**Estendido no 64º (Debugger NAV-A1 S3 / NAV-C2 S1; `sheet.tsx`/`dialog.tsx` NÃO mudam — o fieldset do Sheet segue travando tudo):** só para quem só VÊ,
(a) **Explosão** (`ExplosaoDetail`): os 2 "Voltar" (desktop/celular, rótulo `Voltar`) são `BotaoLeitura` e "mais detalhes" é `BotaoNavegacao` (`data-testid="explosao-mais-detalhes"`);
a rota esconde o × do Sheet em toda largura, então o Voltar é a saída; **"Ficha de Corte" fica DESABILITADA de propósito** (`|| somenteLeitura`; o dono ainda decide
imprimir); o "Tentar de novo" do aviso de falha de carga também é `BotaoLeitura` para o leitor (só RELÊ; `desabilitado` enquanto tenta); (b) **as 5 OCs** (Tecido, Aviamento, Insumo,
Produto Acabado e Importado): o Voltar (`OcVoltarButton navegaNaLeitura`, opt-in — as 5 telas passam a prop) é `BotaoLeitura`, e nas OCs de Produto Acabado/Importado o cabeçalho do
produto em `OcItemAcordeao` é `BotaoNavegacao` (o leitor lê o aviso "Pedido travado: produto lacrado por …"); "Imprimir pedido" segue desabilitado. Quem EDITA continua com
`<button>` nativo. Varreduras (falham se o leitor ganhar qualquer controle habilitado além de Close/cabeçalhos/Voltar/"mais detalhes"/"Tentar de novo"): `tests/unit/oc-leitor-navega.test.ts`,
`tests/unit/_fix_hidratacao/oc-tecido-aviamento-insumo-leitor.test.ts`, `tests/unit/_fix_hidratacao/explosao-leitor-navega.test.ts` e `tests/unit/_fix_hidratacao/explosao-tentar-de-novo-leitor.test.ts`.
**Ainda aberto (sheets de Produto Acabado/Importado, correção maior, não feita):** o leitor não consegue sair do Sheet no celular nem abrir uma subcoleção (rodapé "Voltar"/"Subcoleções", breadcrumb, quadros de subcoleção,
"Resumo", cabeçalhos de faixa e as seções "N · …" dentro do card (verificado por render no Importado) são `<button>` dentro do fieldset; o cabeçalho do card de produto já é `div role="button"`). O
popover "Mais ações" do card fica FORA do fieldset (Portal; `ui/popover.tsx` não tem trava) e por isso o PRÓPRIO card o desabilita para o leitor (`useReadOnly()` em `ProdutoCard`/`ProdutoImportadoCard`; texto `TEXTO_SO_LEITURA` de `src/lib/lacrado-excluir.ts`): "Criar card em Planejamento", "Aplicar ao modelo" (só PA), "Limpar card" e "Excluir produto" — `tests/unit/lacrado-comprado-menu-render.test.ts`; o servidor já recusava (`_seg_exige_pagina`).
Teclado igual ao de um `<button>`: Enter ativa no keydown, Espaço no keyup (só se o aperto começou no elemento), tecla segurada não repete.
Dentro de `<p>`/`<h2>`/`span[role=alert]` use a forma inline (`BotaoLeitura como="span"`) — `div` ali é HTML inválido e dá aviso de DOM
nesting. Os atalhos "Para enviar, falta…" do rodapé (`data-testid="para-enviar-falta"` / `-mobile`) também só navegam para a seção.

**Status (4 opções), Lacrado, seção Modelista e Molde (dez/2026; banco `20261230110000_status_lacrado_molde`, ver invariante 14 ›
"Status/Lacrado/Molde"; desenho `docs/superpowers/specs/2026-12-11-status-lacrado-modelista-molde-design.md`):** na seção 1 (L1 =
Status · Lacrado · Estilista · Origem) o **Status** tem 4 opções — Em planejamento · Em desenvolvimento · Aprovado · Reprovado — e o valor
gravado `planejado` NÃO mudou, só o NOME na tela ("Em desenvolvimento"); `aprovado` é escolhido à mão, libera o "Enviar Ordem de Criação"
(`statusLiberaOrdem`) e o Enviar NÃO o rebaixa (`statusAoEnviarOrdem`). **Fonte única `src/lib/status-planejamento.ts` ⇄ os 2 `CASE` do SQL**
(`_exportar_produtos_core` e `_relatorio_dim_sql`; anti-drift em `tests/integration/status-lacrado-molde.test.ts`) — mexer na lista = os dois
lados + o Manual. **Lacrado** (`modelos.lacrado`, Sim/Não, nasce Não, Duplicar nasce Não) mora na MESMA trava do Status (`planBloqueado`:
só quem edita o Planejamento) e não trava nada nem vira requisito do kanban — ATÉ o 63º: desde o 64º o Select vira o botão Fechar/Reabrir com a permissão própria `criacao_planejamento:fechar_lacrado` e o card fechado TRAVA a grade planejada (ver "Deploy 64º" › (b)). A seção **Modelista** (`ModelistaSecao`, id `modelista`, entre
Desenvolvimento e Códigos) edita as linhas `tipo = 'modelista'` da MESMA `draft.colaboradores` da Equipe — nada migra: a Equipe passa a
mostrar os outros tipos e o Select de tipo dela não oferece "modelista" (`ehLinhaModelista`/`pilotosCompletos`, `src/lib/equipe/colaboradores.ts`);
o produto de revenda segue a chave `equipe` do Fluxo de Revenda. **Molde** (`modelos.molde`, texto livre aparado, vazio = NULL) mora na seção
Modelista, na trava do Dev (`devBloqueado`, a mesma da Equipe); Duplicar copia, Replicar nasce vazio. **Filtros** Status/Lacrado/Molde na lista
do Planejamento e no quadro do Desenvolvimento (lá o filtro se chama "Status (Planejamento)", porque o "Status" daquela tela é a coluna do
kanban) pela regra única `src/lib/filtros-status-lacrado-molde.ts` (`passaStatusLacradoMolde`: status pelo valor EFETIVO — NULL = Em
planejamento —, Molde pelo texto aparado, lista vazia = não filtra); o filtro "Modelista" do Desenvolvimento segue lendo a coluna LEGADA
`modelos.modelista_id` (que a equipe dinâmica já não atualiza) — fora desta frente. O select de `modelos-planejamento` ganhou `lacrado, molde`
logo depois de `status_planejamento` (a sequência `subcategoria2_id, status_planejamento, fotos_modelo` segue proibida pelo `produto-grade-toggle`).
**Banco ANTES do site** (site novo + banco velho: o Salvar do Sheet recusa `header_campo_invalido: lacrado,molde` e as 2 telas quebram no select).

**Reorganização do Sheet F3.6 (set/2026, migration `20261005100000`, deploy 26/set):** a seção 1
"Informações Gerais do Produto" (`InfoGeraisSecao.tsx`) ganhou layout novo — L2 Nome do Modelo
(50%) | Versão (25%) | **NCM do Produto** (25%, `modelos.ncm`, sem tabela/sugestão; desde o 59º só 8 números — ver "Deploys 50º–61º") ·
L4 **Título para a página** (`modelos.titulo_pagina`; `NULL` = automático — **v1/órfã**: Nome em "Iniciais
Maiúsculas" + `" | "` + `tenants.nome`, `_titulo_pagina_calculado`/`src/lib/titulo-pagina.ts`; **v2+**: o título EFETIVO da
versão anterior, de forma RECURSIVA, selo "herdado da vN" — P-155 B; digitar igual ao automático (o HERDADO na v2+) mantém
`NULL`) · L6 **Peso (kg)/
Comprimento/Largura/Altura (cm)** (`modelos.peso_kg`/`comprimento_cm`/`largura_cm`/`altura_cm`,
nullable, `MoneyInput` com casas fixas). **Preço anterior** (`modelos.preco_anterior`) entra na
seção Preço. **Keywords (SEO) por produto (nov-dez/2026, frente "keywords por produto";
migrations `20261217100000` escrita + `20261217110000` leitura; plano `docs/superpowers/plans/2026-11-26-keywords-por-produto.md`):**
o PADRÃO da loja segue em `tenant_config.keywords` (Config da Loja e diálogo "Keywords da loja" da Integração); cada produto pode ter as
PRÓPRIAS em `modelos.keywords` — **NULL/'' = herda AO VIVO** (nada é copiado para o card; mudar o padrão muda só quem herda). O efetivo
`coalesce(nullif(btrim(m.keywords),''), nullif(btrim(tc.keywords),''))` é calculado NO SERVIDOR (retrato da Integração, produto E sublinhas,
+ `_exportar_produtos_core`, que também devolve a chave reservada `_keywords_proprio` = o próprio aparado/null; testar herdado SEMPRE com
`nullif(btrim(...),'')`, nunca `IS NULL` — `salvar_card_planejamento` grava '' sem normalizar). Campo compartilhado no Sheet (`KeywordsCampo`
+ `useKeywordsLoja`; seção 1, depois do Título; Planejamento OU Dev edita; **travado até o padrão da loja carregar**, senão digitar "igual ao
padrão" gravaria o padrão como próprio); ↺ volta a herdar. A trava da Integração cobre `keywords` (`ColunaTravavel`: travável por campo
marcado, mas NÃO editável por produto na aba Integração; `42501 integracao_travado: keywords`; o Salvar omite a coluna e usa o valor do
servidor na base do merge). A Visão Geral (Exportar dados) edita o próprio (`exportar_salvar_produtos`, `''` volta a herdar). Duplicar copia
as keywords; Replicar (Plan. Tecido) nasce herdando. Banco ANTES do site. **Volta LIFO:** `20261217110000_down` → `20261217100000_down`
(a COLUNA e o dado FICAM) → `_down_drop` (opcional, só com `app.confirmo_apagar_keywords_produto='sim'`); esses `_down` rodam ANTES dos da R8
(`20261103191000/190000`) e do `20261216170000_down` (shooting por cor). Testes: `tests/integration/keywords-produto.test.ts` (inclui o ponta a
ponta), `tests/unit/{keywords-produto,planejamento-keywords-secao,integracao-trava-tela}`. Os 4 campos de medida + NCM + `tamanho_tipo`
são replicados pelo "Replicar card(s)" do Plan. Tecido; **Título e Preço anterior NÃO** (release 6, P-150 A/P-155 B): a
nova versão nasce com os dois `NULL` (automáticos).
**Preço anterior e Título por versão (release 6, P-146..P-159, migrations `20261018100000` + `20261018110000`):** o
Preço anterior automático (`NULL`) = o `preco_venda` DIGITADO da **versão anterior** (P-146 A; só varejo, P-148 A);
anterior = a maior `versao` MENOR na família `coalesce(modelo_base_id, id)` da mesma loja (P-149 A; empate: `created_at` mais
novo, depois `id`). **Anterior sem `preco_venda` > 0 → campo VAZIO, selo "aguardando preço da vN"** (P-158; NÃO usa o
sugerido nem o próprio preço) e conta como falta na Integração (P-159 A); v1 e órfãs (raiz excluída → `SET NULL`) usam o
PRÓPRIO preço digitado (P-147 A/M4; sem ele, vazio "aguardando preço de venda" — o Sheet não mostra mais o sugerido aqui).
Valor digitado fixa; ↺ volta ao automático; v2+ automáticas seguem a regra nova na hora, digitados ficam (P-151 A).
Fonte única SQL: helpers `_modelo_versao_anterior`/`_modelo_automaticos` + RPC `modelos_versao_anterior`; espelho TS
`src/lib/versao-anterior.ts` (+ `useVersaoAnterior`, fixture anti-drift); retrato de integráveis (`_integracao_retrato_core`,
`'v',2` mantido) e `_replicar_cards_plan_tecido_core` trocados por REPLACE exato guardado por md5. **Congelar ao excluir**
(P-154 A): apagar um modelo grava o valor automático CONGELADO (preço e título) nas versões que dependiam dele e mudariam —
BEFORE DELETE só anota na fila `modelo_versao_congelar_fila`; CONSTRAINT TRIGGER adiado aplica no COMMIT (pula linhas que
sumiram, ex. v1+v2 apagadas juntas); NÃO congela Integrável/Integrado (retrato já guarda; trava #14); **falha fechada**;
sobe o `rev` e audita em nome de quem excluiu. Não há backfill. **Aviso de versões (P-152)** no Replicar/Duplicar:
`VersoesExistentesAviso.tsx` + `src/lib/versoes-familia*.ts` lista a família (1 checkbox por lote, agrupada por família;
Duplicar sem diálogo se não há outras versões; erro na consulta = falha fechada, sem replicar). Integração › Produtos:
"vN já integrada" (invariante 14). Volta LIFO: os inversos de `20261018110000` e `20261018100000` rodam ANTES dos de
`20261014100000`/`20261013100000` (o retrato/replicar de antes é exigido pelas guardas md5); valores congelados por exclusões
depois do deploy ficam gravados. Plano e revisões:
`.claude/worktrees/preco-anterior/.superpowers/sdd/2026-09-30-preco-anterior/`. Detalhe de fórmulas: `mapeamento-campos-
calculos.md` §17.3.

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

**Release 5 — 2 bugs antigos de perda de dado corrigidos (P-135 B/P-136 A, set/2026):**
(1) **Plan. Tecido Salvar não apaga mais slot órfão de bucket.** `mergeArvore`
(`src/lib/plan-tecido/engine.ts`) iterava só pelos buckets do SEED atual — uma categoria/linha/
subcoleção que saiu do mix/split/OTB, mas tinha um slot salvo com dado real (preço, proporções,
materiais…), era descartada em silêncio no próximo Salvar (a RPC faz delete-and-reinsert
completo). Fix: `mesclarSlot`/`slotOrfaoTemDados` preservam esses slots órfãos (com `id` intacto,
sem duplicar modelo vivo); um modelo que MOVEU de bucket mantém seus dados de plano, e a
categoria só segue o bucket novo (seed) quando o modelo de fato moveu — card parado no mesmo
bucket continua com a categoria editável pelo usuário. Regra geral: **"Salvar nunca apaga o que o
usuário não apagou".** Report: `.claude/worktrees/fix-plan-tecido-orfaos/.superpowers/sdd/
2026-09-29-fix-orfaos/report.md`.
(2) **Salvar em lote do Produto Acabado/Importado manda só os produtos EDITADOS**
(`produtosParaSalvar`, filtra pelo mesmo `chaveDirty` que já pintava o selo "não salvo") — antes
reenviava TODOS os produtos carregados na subcoleção a cada clique, e o UPDATE incondicional de
nome/categoria do `_salvar_produto_acabado_core` (ver invariante #13, P-136 A) anulava edições
feitas em paralelo pelo Sheet do Planejamento. A base do baseline pós-P0409/merge agora vem
SEMPRE do SERVIDOR (nunca do resultado do merge nem do rascunho local — senão um campo não
persistido por um P0409 sumia do próximo lote calado). Importado passou a reler a REF do
servidor depois do INSERT (o trigger gera a REF; o cliente mandava `ref:null` e achava que o
produto tinha mudado). O blur do preço fixo do card do Produto Acabado (Preço atacado/varejo)
também foi corrigido — lia o texto MASCARADO do input (vírgula decimal) com `Number()`, que dá
`NaN` pra qualquer valor com centavos, e ou zerava o preço fixo ou não salvava nada. Reports:
`.claude/worktrees/fix-pa-salvar-editados/.superpowers/sdd/2026-09-29-fix-pa-salvar/report.md`.

**Deploy da release 5:** os 3 passos de banco (Tamanho em nos cards, Config da Loja colaborativa,
PA sync card só mudou) vão ANTES do site, num kit único — `savepoints/pre-release5/`.

**Deploy da release 6:** banco ANTES do site (há front novo: pré-checagem P-137, versão anterior, aviso P-152, Integração ›
Produtos), num kit único — `savepoints/pre-release6/` (`kit/ida-release6.sh` e `kit/volta-release6.sh`). Ordem de ida: (1)
P-137 gatilho `20261017100000` → (2) P-137 backfill `20261017110000` → (3) `20261018100000` → (4) `20261018110000`.
Volta LIFO: `20261018110000` → `20261018100000` → backfill P-137 → gatilho P-137; o inverso do P-137 pode ser NEUTRALIZADO
antes (`_down_neutraliza.sql`, sem trava) e o `_down` completo (DROP TRIGGER → trava auth/storage, horário calmo) vem depois;
o kit tem ainda `emergencia-congelar.sh desliga` (DISABLE TRIGGER da fila de congelar, sem trava de login). A volta da release 5 e a de emergência da
Integração ganham um passo prévio (`volta-release6.sh`) — sem ele os inversos de `20261014100000`/`20261013100000` recusam
pelo md5. Site velho + banco novo por alguns minutos é aceitável (só muda o que o Sheet mostra).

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

**Deploy da release 8:** banco ANTES do site (há front novo: C3 para de mandar o custo previsto — com o banco velho nada o
derivaria). Ordem de ida: (1) `20261019300000` (fila + gatilhos; em horário calmo, pega ShareRowExclusive nas 13 tabelas) →
(2) `20261019310000` (só funções + tabela de backup) → (3) **correção única** com a lista aprovada pelo dono (Passo 0-CD
Rodada #2 regerada; o kit roda os passos seguidos porque R-CD7(c) aborta se alguém editar um card no meio) → (4)
`20261019400000` (RPC de leitura do Plan. Tecido). Volta **LIFO pela ordem de APLICAÇÃO**: `400000_down` → (restaurar custos
só se o dono mandar) → `310000_down` → `300000_down_neutraliza` → `300000_down` → `300000_down_drop` (separado, horário
calmo). Os inversos da release 7 continuam valendo depois de reverter a release 8.

**Release 9, front (R9, achados médios):** (1) **Revenda/importado — blur do markup** manda o valor do SERVIDOR/último enviado
para o canal NÃO tocado (`markupCanalIntocado`, substitui `markupVarejoParaBlurAtacado`): nunca apaga o preço fixo do outro
canal (A2). (2) **Importado** — base do markup = (`real` ‖ `previsto`) + M.O. AO VIVO (helper `baseMarkupComMO`, M6); o
`real`/`previsto` do importado NÃO incluem a M.O. (3) **Plan. Tecido, Sobra da OC** = Σ por cor menos a demanda "Sem cor
definida" (`sobraOc`/`demandaSemCor`), o MESMO helper no Resumo e no Drawer por-OC (D-1; desde a leves L7 a visão "oc" da
gaveta, coleção inteira, também abate: `contaOcColecao` sobre o mesmo `detalheOcColecao`, linha "Sem cor definida", total =
Σ `sobraOc` = Resumo). (4) Financeiro › Serviços: totais Pago / A pagar (fin #7).

**Deploy da release 9** (código `9562dacd`; no ar 01/out 13:15, worker `0f3d1d97`; kits `savepoints/pre-release9/` banco e
`pre-deploy-2026-10-02/` site): banco ANTES do site (o site novo lê `vencimento_manual` e chama a RPC nova; o roteiro do site
confere os 3 passos e PARA se faltar). Ordem de ida: `20261020100000` → `20261020110000` (ADD COLUMN pega AccessExclusive por um
instante em `parcelas_servico`: `lock_timeout`, 3 tentativas, horário calmo; CREATE TRIGGER não trava auth/storage) →
`20261020120000`, por `ida-release9.sh` (guarda por md5; PRÉ-VOO exige as 4 parcelas da Loja Teste). **Sem correção única**
(P-191 A: a `20261020110100` NÃO existe) e nenhuma migration muda valor gravado. Volta **LIFO**: **SITE primeiro** (o botão
"Voltar ao automático" usa a RPC que a volta apaga), depois `120000_down` → `110000_down` → `100000_down`
(`volta-release9.sh`), **ANTES dos inversos das releases 7/8**: a volta da release 7 PARA ("estado inesperado") e
`20261002100000_down` recusa (P0001, `gerar_parcelas_oc_p_acabado`) enquanto a release 9 estiver no banco; a volta da 8 é
independente. O `_down` NEUTRALIZA a função do gatilho (CREATE OR REPLACE, sem trava de tabela) — a coluna e o gatilho ficam
(inertes); `110000_down_drop` (DROP TRIGGER, trava auth/storage) é SEPARADO, em horário calmo e opcional. **Freio de
emergência** (`freio-release9.sh`): só troca a função do gatilho pela neutra (sem trava de tabela, qualquer hora; valores e
marcas ficam; nada novo é marcado); a volta completa depois do freio usa `volta-pos-freio-release9.sql` (= o `_down` com a
guarda aceitando a função neutra, md5 `d88bb1ed`). Nenhum valor gravado volta sozinho.

**Deploy da release 10** (só banco, R11; código `ec590d0d`; no ar 01/out 14:46; kit `savepoints/pre-release10/`): uma migration
(`20261021100000_saldo_item_regra_do_core`, 3 CREATE OR REPLACE: `saldo_oc_item_m`, `_plan_tecido_previa_pedido_core`,
`_plan_tecido_situacao_ocs_core`; chamadores intocados) por `ida-release10.sh`, que EXIGE backup completo (pg_dump public+auth via
container, ≤30 min, conferido) antes da ida e da volta. Nenhum valor gravado muda. Sem freio (a volta devolve os 3 textos na
hora). Volta **LIFO**: `20261021100000_down` ANTES dos inversos da release 9 e anteriores (por convenção — nenhum confere estas
funções). Efeito: 8 itens de 5 OCs ainda "encomendadas" com recebida digitada deixam de contar no corte até a loja marcar a OC
como recebida (P-197 A); 2 itens recebidos sem quantidade (Ave Rara) passam a contar a pedida.

## Achados MÉDIOS + LEVES (out/2026, R12–R16 + L1–L9; planos em `.superpowers/sdd/2026-10-01-achados-medios/` e `2026-10-02-leves/`)

- **Reprovado = UM predicado** (P-213 A): Dev OU Planejamento, `ehReprovadoStatus` em `src/lib/reprovado.ts` (`ehReprovado` de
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
- **Estoque (R15a):** o item de origem de um rolo conta recebido − baixas e separar é TRANSFERÊNCIA. O painel "Estoque por OC" =
  core (Σ por OC + sem OC); a reserva se reparte por prioridade de vínculo, o último vínculo leva o resto. Picker e
  `ocs_para_rolo` seguem a regra do core. P-203 A: quando um item de OC passa a contar, o banco completa o "Faltou estoque" dos
  cortes — só o déficit, do mais antigo, com try-lock + SKIP LOCKED + orçamento de 4 s, NUNCA abortando o COMMIT. L6: também
  completa ao trocar o ARTIGO do item da OC ou o RENDIMENTO/unidade do artigo (2 gatilhos adiados `trg_deficit_corte_item_artigo`/
  `trg_deficit_corte_artigo_rend`, até 50 variantes por evento), no estorno de "- Metragem" (`_reverter_ajuste_estoque_core`) e no
  botão admin "Reprocessar faltas" (`reprocessar_faltas_corte`); o REVERTER do corte NÃO completa outros. P-214 B:
  correção única dos déficits existentes no deploy, auditada como "Sistema".
- **Custo e preço:** R16 / P-186 A, custo REAL do modelo interno CORTADO, M.O. POR SERVIÇO: serviço com bloco EXTERNO ativo de
  bruto (preço × qtd enviada) > 0 conta o LANÇADO, somando o LÍQUIDO (bruto − desconto + multa; pode ser 0); serviço sem esse bloco
  (inclusive costura/oficina INTERNA) conta a M.O. PREVISTA; "Geral (legado)" sai só se um lançado sem linha própria a substitui;
  bloco inativo/vazio não conta. Modelo interno NÃO cortado: real = previsto. P-187 A:
  parcela de complemento. P-188 A: insumo por tamanho. L8: insumo somado UMA vez; o preço de revenda/importado segue a BOM de
  insumo; P-207 A: regras de cotação, no produto e na OC de importado, só quando há valor de compra. L9: a OC de aviamento
  guarda o preço, pré-preenchido da cor e depois do preço geral (P-206 A / P-216 A); cor obrigatória com 2+ cores quando a
  linha é editada (P-208 A).
- **Dashboards:** R12: custo = custo do card; a última coluna do kanban NUNCA conta tempo (P-185 A); comprado lançado. L4: funil
  por `ordem_criacao_enviada`; balde "Reprovados".
- **CQ:** R13 [C1] pelo status final; o PCP zerar a grade manda o CQ de volta a pendente + #Erro (P-192 A) e o Direcionamento
  acompanha. L6: Pós [C1]; Voltar CQ limpa; `producao_terceirizados.ativo` NOT NULL. Ordem de trava: CQ → fonte → `cad_grades`.
- **Kanban/REF/SKU (L3):** DELETE da fila dentro do bloco protegido. Siglas só letras; formato da REF exige "numero". Réplica de
  SKU só dentro da mesma família. P-210 A: exceções ocultas. P-211 A: prévia + revelar no salvar da Config. Salvar a etapa da
  REF junto com o kanban é RECUSADO. Card que SAI de Reprovado no Planejamento só revela a REF na PRÓXIMA mudança
  relevante do card: `fn_modelo_ref_auto` (BEFORE UPDATE) consulta `_kanban_status_gate`, que lê a linha GRAVADA (ainda
  reprovada) — nada revela "sozinho" na hora (aceito na re-review L3, preocupação 2).
- **Integração (R14):** SKU desatualizado é falta; sublinhas são comparadas; Voltar/Desfazer recalculam o preço; vincular
  produto traz a REF ao card. P-199: "abrir card" abre o Sheet no lugar.
- **Front (L1/L2/L7):** DateField: ano 1900–2100, estouro rejeitado, `onCommit`. Financeiro pagina além de 1000 linhas; parcela
  paga de OC cancelada permanece. `PlanejamentoDetail` usa o guard `hostGuardaNavegacao`. Plan. Tecido: desempate D5 por
  `created_at`, depois `modelo_id`; a visão "oc" da gaveta usa `sobraOc`.
- **Volta LIFO (só as chaves; desfaz na ordem INVERSA da aplicação):** L9 antes da R16 (`20261026100000_down` exige
  `_recalcular_parcelas_core` 3dcb59e6); L8 antes da R14 (`20261024200000_down` exige `_pa_recomputar_precos_modelo` 3782da3c); L5
  antes da release 8; L3 antes da R14; L4 antes da R12; R16 antes da R12; R15b antes da R11. **R15a × L6:** os downs da L6 vêm
  ANTES do `_down` e do `_down_drop` da R15a, e o `_down` da P-214 (`20261025310000`) entre eles. **Freio de P-203 = `_down` da L6
  (`20261028120000`) e DEPOIS o `_down` da R15a (`20261025300000`)** — este RECUSA (P0001) enquanto
  `fn_completar_deficit_corte_artigo`/`reprocessar_faltas_corte` não estiverem com o texto NEUTRO do `_down` da L6 (md5
  7e4b933c/cc00b41f; a L6 chama o mesmo helper `_completar_deficit_corte_variante` por 3 caminhos — sem isso o freio seria parcial
  e calado). **Inversos ANTIGOS que recusam (md5) enquanto o kit está no banco** — desfazer antes a release do kit indicada: R13
  antes de `20261006120000`; R14 antes de `20261013100000` e `20261018100000`; L3 antes de `20261008100000` (Integração delta 7) e
  `20261013100000`; R16, L8 e L9 antes de `20261002100000`; L8 antes de `20261014100000`, `20261016100000` e `20261017100000`; R16
  antes de `20261019100000`, `20261020110000` e `20261020120000` (a recusa é a proteção; a ordem certa sai da LIFO).
  **Soltar o freio da R15a ou REFAZER a ida depois de uma volta** com a L6 no banco exige ANTES o `_down_drop` da L6 (DROP TRIGGER →
  prende auth/storage até o COMMIT: horário calmo); o kit `savepoints/pre-deploy-combinado-2026-10-03/` faz isso em
  `soltar-freio.sh R15a` e a ida PARA indicando `volta-drops.sh L6`. Com a I3 no banco: o freio da L8 recusa (usar a volta da L8) e
  o da R14 só sai pela volta (I3 → drops da I3 → R14). **I3 e A2 (out/2026)** desfazem PRIMEIRO, nesta ordem: SITE → A2
  (`20261030130000_down`) → I3c → I3b → I3a — antes dos inversos da L9/L8/R14.

## Reforço de segurança (out/2026; plano `.superpowers/sdd/2026-10-03-reforco-seguranca/plan.md`, releases S1–S6)

- **Custo/preço é ESCONDIDO na tela, NÃO trancado no banco** (P-230 = D1 A, aceito pelo dono): quem não tem "ver custos"
  não vê custo/preço nas telas (`custo_unitario_modelos`/`modelo_mo_resumo` mascaram), mas as colunas de custo e preço
  (`modelos.custo_peca_previsto`/`preco_venda`, `modelo_tecidos.custo_previsto`, `cad_tecidos.custo_cad`, `artigos.preco`,
  `ocs_tecido_itens.preco`, `aviamentos.preco`…) seguem legíveis pela API para qualquer usuário da loja. Gap DOCUMENTADO, não
  regressão; trancar por coluna seria frente própria (M3 opção B).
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
  ⚠️ Frente nova não deve supor "o servidor confere a página" fora desta lista.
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
- **Regra operacional (S5 B3): objeto novo em `public` SÓ por migration (`postgres`).** O default ACL do `supabase_admin` (painel
  do Supabase: Table Editor/SQL do painel como outro papel) ainda dá `anon=arwdDxtm`/EXECUTE a PUBLIC no objeto que ele cria — o
  PRIV-2 da S1 só cobriu o `postgres`. Tabela criada pelo painel nasce aberta para anon (reabre o ANON-3) e faz a pós-condição da
  S5 recusar. Mudar o default ACL do `supabase_admin` é frente própria (exige o papel dono).

## Backend (out/2026; plano/relatórios em `.superpowers/sdd/2026-10-05-backend/`; branch `backend/lote`)

Frente de endurecimento do servidor + front sem engolir erro. Detalhes das regras ficam nos blocos citados; aqui só o mapa.

- **Migrations (cada uma com inverso em `supabase/rollback/`):** `20261103140000_bk_lancado_protegido` (B1 — inv. 6),
  `20261103141000_bk_rev_uma_vez_raizes` (B2 — "Colaboração em tempo real"), `20261103143000_bk_integracao_produto_unico` (B4 — inv. 14;
  `_down` no-op + `_down_drop` opcional), `20261103145000_bk_opcoes_colecao` (F2.1 — "Coleção pelo rótulo"; `_down` no-op + `_down_drop`
  opcional), **`20261103147000_bk_p0002_ascii` (B3 — "Colaboração em tempo real", regra do ASCII; só catálogo, `_down` neutro devolve os 11
  textos; sem `_down_drop`)** e **`20261103148000_bk_otb_pagina` (B5 — "Reforço › Alcance"; só catálogo, `_down` neutro; sem `_down_drop`)**.
  B1/B2/B4 NÃO mudam dado; B4/F2 criam objeto novo inerte; B3/B5 só trocam texto/portão de função (B5 só RECUSA, dado intacto).
  Gerador/md5/`mig/` ficam FORA do git (`.superpowers/`) e vão junto do kit. **Ida (banco ANTES do site):** Mod `131000` → `140000` →
  `141000` → `143000` → `145000` → `147000` (B3) → `148000` (B5) → Camada `160000` → `161000` (**horário calmo**: CREATE TRIGGER pega
  ShareRowExclusive em `producao_terceirizados`) → T5 `200000` → SITE.
- **Volta (LIFO pela aplicação):** SITE → T5 `200000_down` → **`161000_down` (neutro) → `160000_down` → `148000_down` → `147000_down`** →
  **`145000_down` (no-op) → `143000_down` (no-op) → `141000_down` →
  `140000_down`** → Mod `130000_down` … Os `_down_drop` (`161000` — DROP TRIGGER/FUNCTION, AccessExclusive em `producao_terceirizados` e,
  em produção E na cópia (ambas carregam o supautils), prende ~23 tabelas de auth/storage/realtime até o COMMIT; `145000` e depois `143000`) (`145000` e depois `143000`) são opcionais, DEPOIS, em horário calmo, e só com o
  SITE já voltado (o site novo chama a RPC). **Inversos ANTIGOS que recusam (md5) com o Backend/Camada vivos — desfazer o novo antes:**
  - B1/B2: S3d `20261101210000_down`/`_down_drop` (`fn_seg_pagina_modelos`, B1) e L9 `20261029100000_down` (`fn_colab_bump_oc_avi`, B2).
  - **B3 (só DEPOIS do `147000_down`):** Mod `20261103100000_down` (`voltar_modelo_desenvolvimento`) e `20261030100000_down`
    (`_limpar_produto_acabado/importado_core`). (S3a `100000_down`/S3d `190000_down` só dão PERFORM nos `_core`, sem md5: não afetados.)
  - **B5 (só DEPOIS do `148000_down`):** S4 `20261101230000_down` e `_down_drop` (fixam `fn_seg_modulo_otb`), Mod `20261103110000_down`
    (`otb_excluir_colecao`) e S3a `20261101100000_down_drop` (DROP do helper recusa enquanto alguém chama `_seg_exige_pagina`; a B5 soma 10).
  - **C1 (só DEPOIS do `160000_down`):** S3a `20261101100000_down` e `_down_drop` (`salvar_oc_tecido`/`salvar_oc_aviamento`), S3b
    `20261101130000_down` (`salvar_terceirizados`/`salvar_direcionamento`/`confirmar_direcionamento`) e S6 `20261101250000_down`
    (`salvar_oc_etiqueta`). O `161000_down_drop` exige a função do gatilho NEUTRA (rode o `161000_down` antes).
  ⚠️ **S1 `20261031130000_down` NÃO recusa** (só confere que as funções existem e devolve o EXECUTE aos bumps `_cq`/`_oc`/`_plan`,
  sem olhar md5); o risco é o OPOSTO: rodado ANTES do `141000_down`, ele muda a ACL dos bumps e o `141000_down` aborta na
  pós-condição de ACL (`proacl::text` exato). Ordem certa: `141000_down` primeiro, S1 `_down` depois (LIFO). A lista final é a "cadeia md5" de cada `mig/md5-bkN.txt`.
- **Teste de trava por DIFERENÇA (R6):** a txn do teste já segura as travas dos ganchos `MOD_TXN`/`BK_TXN`/`S*_TXN`; testes que medem
  `pg_locks` comparam só as travas NOVAS depois do `aplicarArquivo` (receita do fix I1 da B1). Medir tudo dá falso vermelho (ex.: o
  índice da B4 criado pelo gancho numa cópia sem ele).
- **OC Tecido: Salvar/Marcar Recebido esperam o modo OC/Rolo (F2.2, R7):** `useModoOcRoloEstado()` → `{modo, pronto, erro, recarregar}`
  (`pronto` = já houve leitura OK, `data !== undefined` — NÃO `isSuccess`, que cai a false num refetch com erro). Sem `pronto` os
  botões (`OcAcoesSalvar.tsx`), os handlers e o `mutationFn` recusam (title PT-BR + aviso com "Tentar de novo" se a 1ª carga falhou), e a
  query da OC só carrega com o modo pronto (`enabled: !!ocId && modoPronto`) — antes uma falha da 1ª leitura deixava decidir com o
  fallback `"ambos"`. Leituras de `modelos` sem `.range` em OUTRAS abas do `dashboard.tsx` seguem como backlog (lojas ~280 cards).
- **B3 e B5 ENTRARAM (05/out):** B3 = os 11 `P0002` antigos → `nao_encontrado: <entidade>` ASCII + tradução PT (P-259; ver a regra
  "RAISE 5xx só ASCII" em Convenções); B5 = OTB exige EDITAR a página `otb` no servidor (gatilho das 12 tabelas + 9 RPCs DEFINER, P-258 A;
  ver "Reforço › Alcance"). Achado fora do escopo da B5 (Faxina/segurança): `salvar_mix_padrao(uuid,text,jsonb,integer)` ainda tem EXECUTE
  para PUBLIC/anon (o anon não grava, mas destoa do anti-drift da S1/S5).
- **Fora desta frente (DROP vai para a Faxina, item a item — nada é apagado aqui):** sobrecargas mortas de 3 args (S6, ver
  "Reforço de segurança") e o legado dos itens 10/11/22 do plano.

## Camada intermediária — Onda 1 (out/2026; plano/relatórios em `.superpowers/sdd/2026-10-05-camada/`; branch `camada/lote`)

Frente "nada some em silêncio": o servidor recusa salvar lista vazia/serviço pago sem confirmação, a tela pergunta antes de desfazer, e o merge
colaborativo não ressuscita nem apaga calado. Migrations `20261103160000_camada_estado_vazio` (só catálogo, 6 funções) e
`20261103161000_camada_parcela_paga` (objeto novo, arquivo próprio; ver "Backend" para ida/volta/inversos antigos). C3 ("Carregar sem enganar")
está em "Convenções de código". Onda 2 = backlog no fim desta seção.

- **C1 — regras no SERVIDOR (P-77 A / P-262 A / P-268 A):**
  - **Lista de ESTADO COMPLETO vazia** (`null`, `[]`; em `salvar_terceirizados` também não-lista) com linhas no servidor →
    `P0001 estado_vazio_recusado: <entidade> <n>` (ASCII; entidade `servicos` | `direcionamento` | `itens_oc`) e nada é apagado, salvo com a marca:
    **PCP Serviços** `_rev_base._apagar_tudo = N` (N = contagem de serviços ATIVOS que o diálogo mostrou, só dígitos; `true` NÃO vale; N ≠
    contagem do servidor → `P0409 conflito_versao: a lista de servicos mudou…`); **3 OCs** (`salvar_oc_tecido/aviamento/etiqueta`) `_oc._apagar_itens
    = true`. **Direcionamento (`salvar_direcionamento`/`confirmar_direcionamento`) recusa vazio SEMPRE** (a tela nunca manda marca). OC nova e
    servidor já vazio passam; `_rev_base` null = bypass de manutenção/testes. Nomes das marcas em UM lugar no front: `src/lib/apagar-tudo.ts`
    (anti-drift tela × migration em `tests/unit/camada-c1-marcas.test.ts`). Sobrecargas mortas (`salvar/confirmar_direcionamento(2)`,
    `salvar_oc_aviamento(3)`, `salvar_oc_etiqueta(3)`) seguem inalcançáveis (42725) — o anti-drift falha se voltarem a funcionar.
  - **I2 — rev de TODO bloco que o Salvar APAGA** (`salvar_terceirizados`, `_rev_base` objeto): cada serviço que sai precisa estar no
    `_rev_base` com o MESMO rev; editado por outra pessoa OU criado por outra e nunca visto (fora do `_rev_base`) → `P0409 conflito_versao: um
    servico removido foi alterado ou criado por outra pessoa`. Consequência: a tela manda no `_rev_base` o rev de TODO bloco da base
    (`revByBlocoRef`), não só o do payload; chamada com UM bloco num CAD com vários é recusada em vez de apagar os outros.
  - **Molde** (`observacoes_molde`, coluna do `cad`): chaves reservadas `_rev_base._molde_tocado` (bool) e `_molde_base` (texto carregado).
    Ausente = grava como antes; `false` = NÃO grava; `true` = trava o cad (`FOR NO KEY UPDATE`) e, se o texto do servidor ≠ base →
    `P0409 conflito_versao: observacoes_molde`.
  - **Estado completo só nas linhas `ativo IS TRUE`**: o I2, a contagem N, a guarda de vazio, a checagem da parcela paga e o DELETE do
    `salvar_terceirizados` ignoram linha `ativo = false` (nunca é conferida nem apagada; só `excluir_cad` a leva).
  - **Serviço com parcela PAGA** (`status='pago' OR data_pagamento IS NOT NULL`): o Salvar do PCP lista quais →
    `P0001 servico_com_parcela_paga: <categoria - fornecedor>: parcela n, m…` (ASCII no prefixo; o detalhe vem do cadastro e pode ter acento — P0001
    é 400, sem o problema do 5xx) e o **gatilho `trg_servico_parcela_paga_bloqueia_delete`** (BEFORE DELETE FOR EACH ROW em
    `producao_terceirizados`, função `fn_servico_parcela_paga_bloqueia_delete`, INVOKER) pega TODO caminho: `excluir_cad` (cascata
    cad → serviço, antes sem guarda), `_reverter_corte_tecido_core` (caso `data_pagamento` sem status), SQL direto. **Excluir card/CAD inteiro
    com serviço pago = RECUSADO** (desmarque o pagamento antes). **NÃO morde o reset/excluir loja**: o `_wipe_tenant_core` liga
    `session_replication_role = replica` (gatilho comum não dispara). TRUNCATE não dispara gatilho de DELETE.
  - Textos PT: `mensagemCamada` em `src/lib/erro-mensagem.ts` (por entidade, singular/plural); os dois P0409 novos caem no texto genérico de
    P0409 ("Outra pessoa salvou…"), e `observacoes_molde` tem texto próprio.
- **C2 — diálogos "Tem certeza?" (P-263 A, P-267 A, P-272 A):** `ConfirmarAcaoDialog` + `useConfirmacao()`
  (`src/components/shared/ConfirmarAcaoDialog.tsx`; AlertDialog único, vermelho quando desfaz/apaga, neutro quando refaz/reabre/ajusta;
  Cancelar/Esc/clique fora NUNCA executam). **Os textos aprovados pelo dono vivem em `src/lib/confirmacoes-textos.ts` (funções puras, fonte
  única — mudar texto = o dono aprova; teste `camada-c2-textos` fixa verbatim).** Regra (P-263 A): **só ação que DESFAZ pede confirmação;
  avançar não** (ex.: "Reprovado" da peça-teste pergunta, "Aprovado" é direto). ~14 diálogos: cancelar lançamento, desmarcar CQ Pré/Pós,
  desmarcar Direcionamento, desconfirmar coleção OTB (orçamento/PV), desmarcar pago (parcela de OC e de serviço), cancelar/reabrir rolo,
  ajustar quantidade, recalcular parcelas (o `confirm()` nativo foi REMOVIDO), reprovar peça-teste. **"Apagar todos os N?"** nas 4 telas de
  lista (PCP Serviços, OC Tecido/Aviamento/Insumo): o `mutationFn` lança `ApagarTudoPendenteError(N)` quando o payload sai vazio e o servidor
  TEM linhas; o `onError` abre o diálogo (sem toast); Cancelar não manda nada; Confirmar salva de novo com a marca; o retry do P0409 mantém a
  confirmação. N=1 usa a frase no singular (P-272 A); `nServidor` vem do cache relido (`getQueryData`). Dialog novo de ação que desfaz: texto
  em `confirmacoes-textos.ts` e teste de comportamento (clicar → texto → Cancelar não grava → Confirmar grava UMA vez).
- **Merge colaborativo com linha REMOVIDA (OC Tecido/Aviamento/Insumo + PCP Serviços):** `mergeLinhas({removidasIds})` (opt-in, `@/lib/colab/merge`):
  linha que EU removi e o servidor não mexeu **segue removida** (antes o merge a ressuscitava); se o servidor a mudou depois da base vira conflito
  de LINHA (`meu: null`, `dele: linha`), nem restaurada nem apagada em silêncio; removida sem base = conflito. As telas marcam o id removido em
  `setItemsTracked`/`setBlocosTracked`. Regras de `src/lib/colab/conflitos-pendentes.ts` (`juntarConflitos`, `baseSemAvancarEmConflito`,
  `baseComLinhaResolvida`): conflitos pendentes de CAMPO/GRADE são juntados aos novos; **conflito de LINHA vale SÓ pelo que o merge atual
  recalculou** (lição I1b: conflito de linha velho mantido deixava "usar o novo" ressuscitar linha que o outro apagou/reverteu — os ramos "merge
  sem resultado" descartam via `semConflitosDeLinha`); **a base de uma linha em conflito NÃO avança** (o conflito é recalculado com o valor mais
  novo; linha em conflito sem base antiga fica FORA da base); ao resolver ("manter meu"/"usar o novo") a base da linha vira o que o servidor
  tem; Salvar segue travado enquanto houver conflito. "Usar o novo" numa removida a restaura (substitui a linha nova da mesma
  variante/aviamento, sem duplicar; se o fornecedor — ou o tecido, na OC Tecido — mudou, NÃO restaura e avisa). OC Aviamento aceita o mesmo
  aviamento em 2 linhas: restaura como linha separada + toast. OC Tecido mantém o tempId da linha nova (rolosPorItem não fica órfão). PCP
  Serviços: o retry do P0409 lê `blocosLiveRef` (não a closure do clique) — senão o retry mandava o rascunho pré-merge e sobrescrevia o que
  a outra pessoa mudou. Fora (backlog): `plan-tecido/colab-merge-arvore.ts`.
- **C4 REVERTIDA (RULING R1) — só o F6a ficou:** a Explosão (`ExplosaoDetail.tsx`) tem o mesmo merge/eco/salvar de antes da C4; ficou o F6a
  (`falhaCarga` das 6 leituras: aviso "Não foi possível carregar os dados." + "Tentar de novo", Salvar/Enviar travados, nenhuma RPC sai).
  Continuam valendo o aviso falso ao próprio autor ("atualizada por outra pessoa", cosmético) e os pré-existentes R1–R3 (Salvar = 3 RPCs em
  3 transações; RPCs 2 e 3 com `_rev_base` null → perda de dado possível). O teste `camada-c4-explosao-f6a.test.ts` FIXA o aviso falso de
  propósito — a Onda 2 (Explosão em RPC única atômica) tem de atualizá-lo junto.
- **Etapas PL — edição rápida usa o MESMO builder do PCP (hotfix, 14º deploy, `b0ea37fd`):** a edição rápida do card (Saída/Entrada/Aprovação/Data
  de envio) chamava `salvar_terceirizados` com `_blocos: [só o bloco do card]` — e a RPC é estado COMPLETO por CAD, então apagava os OUTROS
  serviços (e as parcelas a pagar, em cascata) e zerava `nf_saida`/`nf_entrada`/`peca_foto*`. Agora `src/lib/servicos-payload.ts`
  (`blocoDeLinha`, `blocoParaPayload`, `montarPayloadEdicaoRapida`, `ServicoSumiuError`) é a ÚNICA fonte do payload para o sheet do PCP e
  para `useSalvarEtapaRapida` (que relê TODAS as linhas do CAD por `cad_id` e o molde): manda todos os blocos, o rev de cada um, linha inativa
  com `ativo:false` (no-op) e `_molde_tocado: false`. **Regra: nunca montar `_blocos` com um subconjunto do CAD.** Com a C1 viva o payload
  antigo de 1 bloco é RECUSADO (I2). Testes: `etapas-salvar-rapida-payload` (unit) e `etapas-salvar-rapida` (integração, cópia).
- **Deploy/kit (para o roteiro):** banco ANTES do site. Aba aberta antes do deploy precisa RECARREGAR: remover serviço dá P0409 (a aba velha
  não manda o rev do removido); "apagar tudo"/serviço pago mostram o texto cru (`estado_vazio_recusado: …`/`servico_com_parcela_paga: …`). Passo 0
  (só leitura): `c1-passo0.sql` (md5/ACL dos 6, gatilho ausente, parcelas pagas por loja, **3b** Direcionamento com todas as grades `'{}'` e
  **3c** serviços `ativo IS NOT TRUE` — se > 0, PARE e leve ao controlador) e `bk5-passo0.sql`. ACL ≠ `md5-*.txt` = PARE. QA limpando
  serviços/itens por lista vazia passa a exigir a marca.
- **R13 — OC com vários produtos (Onda 2; kit único, ordem e volta):** uma migration `20261105100000_urg_r13_oc_itens` (BEGIN…COMMIT atômica,
  `lock_timeout 1500ms`; fotos de ANTES na própria txn e pós-condições de identidade: `_imp_etapas_brl_oc`, parcelas, custo real, ponteiros), gerada
  por `mig/gerar-r13.mjs` + `md5-r13.txt` (FORA do git, vão com o kit). **Passo 0 (só leitura, 1 linha por loja): `supabase/consultas/urg_r13_passo0.sql`
  — PARE se `pa_dup`/`pi_dup` > 0 (produto em mais de 1 OC), `pa_ptr_outra`/`pi_ptr_outra` > 0 (ponteiro de outra loja), `itens_ja_existem` > 0 ou
  `md5_divergente` > 0; avisar o dono das OCs encomendadas (seguem como OC de 1 produto).** **Ida (banco ANTES do site):** R9 `20261103192000 → 196000` →
  R11 `20261103199000 → 199400` → **R13 `20261105100000`** → SITE (a R1b `20261103198000` já está em producao, fora do kit). Horário calmo (AccessExclusive por instantes em `ocs_p_acabado`/`ocs_importado`, ShareRowExclusive
  nas tabelas das FKs novas); **55P03/40P01 = nada mudou, rodar de novo**. ⚠️ **A ida TOCA auth/storage/realtime** (corrigido 30/out, medido no ensaio da Onda 2): o `CREATE POLICY tenant_select` nas 2 tabelas de itens dispara o hook supautils (`policy_grants`) → **AccessExclusive nas ~23 tabelas de auth/storage/realtime até o COMMIT** (ver `reference_policy_ddl_trava_auth`), e a txn é atômica (inclui a cópia dos itens) → **o login pode esperar durante a txn: HORÁRIO CALMO obrigatório**. **Volta (LIFO):** SITE →
  `supabase/rollback/20261105100000_urg_r13_oc_itens_down.sql` (NEUTRO: devolve as funções de antes, repõe o ponteiro do cabeçalho a partir do item
  único e as colunas legadas só onde `IS DISTINCT FROM`; as TABELAS de itens FICAM; **RECUSA** com OC de 2+ produtos [`r13_down_oc_varios_produtos: N`] e
  se o vivo não for o "depois" da R13 [md5]) → inversos da R11 → inversos da R9. `_down_drop` (opcional, DEPOIS, horário calmo — o DROP TABLE prende
  auth/storage até o COMMIT; só com `SET app.confirmo_apagar_itens_oc_r13='sim'` e `app.confirmo_apagar_backup_r13='sim'`; exige o `_down` antes;
  R13 primeiro entre os drops). **Inversos ANTIGOS que RECUSAM (md5) com a R13 viva — desfazer a R13 antes:** `20261002100000_down` (Nota),
  `20261028200000_down` (L8), `20261103147000_down` (B3), `20261103173000_down` (`_custo_unitario_modelos_core`), `20261022100000_down` (R12),
  `20261017100000_down` (P-137), `20261030100000_down` (I3a), `20260905190000`/`130000` (`_imp_*`). ⚠️ **`20261103171000_down` NÃO tem guarda para
  `_receber_oc_p_acabado_core`**: rodado com a R13 viva devolveria o escritor antigo — só a LIFO protege. **Site velho + banco novo (minutos):** produtos
  legados aparecem "sem OC" no canvas velho, a lista de OCs segue certa, e qualquer gravação de OC pela tela velha dá `versao_antiga:` (nada se
  perde). **Site novo + banco velho: QUEBRA** (RPC/tabela inexistente) ⇒ banco antes do site; aba aberta antes do deploy: RECARREGAR. Dados que NÃO voltam
  sozinhos: OCs criadas/alteradas com 2+ produtos (o `_down` recusa), números gerados, `_bkp_r13_oc_vinculo`. Ensaio: `URG_R13_TXN=1` (cadeia LIFO R13 → R11 →
  R9 → …; `urg-r13-helpers.ts`), suíte de integração só com a cópia QUIETA.
- **Onda 2 (backlog, nada disto está feito):**
  - **Salvar por card** (C6/C7; mockup aprovado em P-269..P-271: "Aplicar a todas" → rascunho, foto/endereços na hora; decisão P-260 A);
  - **Salvar único do Planejamento**;
  - **Explosão em RPC única atômica** (prioridade ALTA: corrige o aviso falso ao próprio autor e a perda de dado pré-existente R1–R3; atualizar o teste do F6a);
  - **`rolos_planejados` no merge da OC Tecido modo rolo** (hoje sobrescreve o plano alheio) e o item B-c da revisão do merge de removidas;
  - **merge em árvore do Plan. Tecido** com `removidasIds`;
  - **M2 do PCP**: tratamento próprio do P0409 do molde na tela + Realtime do `cad` (`tabelasExtra: ['cad']` no `useColabRegistro`) — a
    Oficina ainda grava o molde sem rev;
  - menores: `scope: { id: card.cadId }` na `useSalvarEtapaRapida` (2 edições rápidas em cards diferentes do mesmo CAD ao mesmo tempo dão P0409
    "outra pessoa"; falha segura) e lista "efetivamente vazia" nas OCs (lista não vazia sem as chaves do item ainda apaga tudo; a tela sempre manda as chaves).

## Urgentes R1–R8 (out/2026; plano/relatórios/kit em `.superpowers/sdd/2026-10-05-urgentes/`; branch `camada/lote`)

Pedidos urgentes do dono (05/out; spec `spec.md`, plano `plan-a.md` = R1–R3, `plan-b.md` = R4–R8, decisões em `progress.md`). **Kit por
migration (o que faz, travas, hora, Passo 0 em SQL só-leitura, pós-ida, volta, drops): `kit-a.md` (R1–R3) e `kit-b.md` (R4–R8) NA MESMA
PASTA, fora do git** (junto com geradores `mig/gerar-a1|a2|a3|b.mjs`, `md5-*.txt` e `mig/<bloco>/{antes,depois}`). Cada regra de negócio mora
no bloco que ela altera (R1 → "Cadastro › Insumos" + inv. 15; R2 → "Config da Loja colaborativa" + abaixo; R3 → inv. 4; R4/R5 → inv. 8;
R6/R7 → mapa de rotas + "Sheet do Dev"; R8 → inv. 14); aqui só o mapa de ida/volta.

- **R1** insumo vinculado a UM tamanho (`170000` colunas+helpers, `170500` correção única do legado, `171000` consumidores, `172000` fila da
  grade, `173000` custo real); **R2** insumos padrão da loja (`174000` coluna + `salvar_config_loja`, `175000` criação do card);
  **R3** extrato de estoque (`176000` `estoque_mov_log`, `177000` RPCs, `178000` índice); **R4** M.O. com fornecedor + blocos de Serviços
  (`180000`, `181000`); **R5** previsão da peça de foto (`185000`); **R6** campos fora do PCP › Serviços e **R7** card do Dev abre o Sheet do
  Planejamento (SÓ front); **R8** título das sublinhas (`190000` regra, `191000` reprocesso). Todas `20261103…`; cada uma com `_down`
  NEUTRO (sem DROP) e `_down_drop` separado em `supabase/rollback/`; geradas por troca de texto exata sobre o `pg_get_functiondef` vivo com
  guarda md5 antes/depois (o gerador PARA se o vivo divergir).
- **Ida (banco ANTES do site; RODA DEPOIS do deploy único — P-322 A; P-329 A: onda 1 = R1–R8 logo depois dele, R9 só depois em ramo
  próprio):** `170000 → 170500 → 171000 → 172000 → 173000 → 174000 → 175000 → 176000 → 177000 → 178000 → 180000 → 181000 → 185000 → 190000
  → 191000` → SITE. Nenhuma toca auth/storage/realtime na ida (medido, supautils carregado). **Horário calmo** (pegam trava de tabela):
  `170000` (AccessExclusive `etiquetas`, ~20 ms), `172000` (ShareRowExclusive `modelo_grades`: bloqueia ESCRITA de grade ≤1,5 s),
  **`174000` (AccessExclusive `tenant_config`, ~8 ms: TODA checagem de RLS/`tenant_module_enabled` lê esta tabela — fila de ≤1,5 s no app
  inteiro; laço de 3 tentativas)**, `176000` (ShareRowExclusive `cad_aviamentos`/`cad_etiquetas`), `178000` (CONCURRENTLY: espera
  transação aberta; `lock_timeout 60s`, `statement_timeout 15min`; rodar o Passo 0 `supabase/consultas/urg_r3_178000_passo0.sql` e conferir
  `indisvalid`), `180000` (AccessExclusive `modelo_servico_mo` + ShareRowExclusive `empresas`), `181000`/`185000` (AccessExclusive
  `producao_terceirizados`; mesma janela), `191000` (LOCK EXCLUSIVE `integracao_produtos`/`integracao_linhas`, `lock_timeout 500ms`) e a
  CORREÇÃO do `170500` (ShareLock `variantes_etiqueta`, ~25 ms). **55P03 (ou 40P01) = nada mudou, rodar o arquivo de novo — e a reexecução
  também em horário calmo.** `171000`/`173000`/`175000`/`177000`/`190000` = só catálogo. `178000` é arquivo SOZINHO, fora de txn
  (`psql -v ON_ERROR_STOP=1 -f`, nunca `-1`). `181000` EXIGE a `180000`; `172000` exige a `171000` viva; `191000` exige a `190000`.
- **Volta (LIFO pela aplicação):** SITE → `191000_down` → `190000_down` → `185000_down` → `181000_down` → `180000_down` → `178000_down`
  (no-op) → `177000_down` (no-op) → `176000_down` (neutraliza o gatilho) → `175000_down` → `174000_down` (devolve o texto 2d43c259;
  a coluna FICA) → `173000_down` → `172000_down` (neutraliza; sem trava) → `171000_down` → `170500_down` → `170000_down` (no-op) →
  inversos do deploy único. **`_down_drop` (opcionais, DEPOIS de todos os `_down`, SITE já voltado, horário calmo, LIFO):** `191000` →
  `190000` → `185000` → `181000` → `180000` → `178000` (`DROP INDEX CONCURRENTLY`, fora de txn) → `177000` (só catálogo) → `176000` →
  `175000` → `174000` → `172000` → `170500` → `170000`. Travas dos drops: `172000` e `176000` (DROP TRIGGER) prendem **~23 tabelas de
  auth/storage/realtime até o COMMIT** (supautils); `174000` AccessExclusive `tenant_config`; `170000` `etiquetas`; `180000` `modelo_servico_mo`
  + `empresas`; `181000`/`185000` `producao_terceirizados`. Ordem entre drops: **`177000_down_drop` ANTES dos `_down_drop` da `170000` e da
  Modularidade `20261103100000`** (os `_core` do extrato citam `_insumo_pecas…`/`_exige_modulos`) **e ANTES do `171000_down` se o SITE novo
  estiver no ar** (senão o Histórico de insumo vinculado da revenda mostra "não confere"); `176000_down_drop` recusa sozinho enquanto o
  extrato existir; `181000_down_drop` antes do `180000_down_drop` e do Mod `100000_down_drop`; `175000_down_drop` antes do `174000_down_drop`
  (e do S3a `20261101100000_down_drop`/Mod `100000_down_drop`, que recusam enquanto a RPC viva citar `_seg_exige_pagina`/`_exige_modulos`);
  `172000_down_drop` antes do `170000_down_drop` (este recusa com QUALQUER função citando `tamanho_vinculado`/helpers, e com vínculo gravado
  exige `SET LOCAL app.confirmo_apagar_vinculo_tamanho='sim'`). Dados só caem com GUC: `app.confirmo_apagar_insumos_padrao` (174000),
  `app.confirmo_apagar_backup_tamanho_legado` (170500), `app.confirmo_apagar_estoque_mov_log` (176000, a TABELA; sem ela fica).
- **Inversos ANTIGOS que RECUSAM (md5) com o lote vivo — desfazer o nosso antes:** com a `171000`: `20261019300000_down`/`_down_neutraliza`
  (`fn_custo_fila_preco`), `20261026300000_down` (`_estoque_etiqueta_core`) e reaplicar as idas `20261019300000`/`20261019310000`/
  `20261026300000`; ⚠️ **`_custo_backfill_rodar` (P-166, correção única do custo) recusa com a `171000` viva — se ainda tiver de rodar,
  rode ANTES**. Com a `173000`: `20261026200000_down` (`_custo_unitario_modelos_core` 4bf2770e) e reaplicar `20261026200000`/
  `20261028200000` (o `20261028200000_down` da L8 NÃO recusa). Com a `174000`: `20261027130000_down` (`salvar_config_loja` 2d43c259) e
  reaplicar `20261027110000`/`130000`. Com a `175000`: `20261014100000_down` (`_plan_tecido_criar_card_core` fceac02c) e
  `20261101190000_down` (S3d, `importar_modelo_linha` db0c3dcb) e reaplicar essas idas + a `20261019300000`. Com a `180000`:
  `20261019110000_down` (`enforce_servico_mo_aprovacao` a2115ce0); o `180000_down` recusa com a `181000` viva. Com a `181000`: S1
  `20261031120000_down` (`_enviar_modelo_para_cad_core` bf28796b), S3c `20261101160000_down` (`excluir_cad` ba41974b) e a L3
  `20261027100000_down`. Com a `185000`: Camada `20261103160000_down` (`salvar_terceirizados` fe253087; recusa provada) — atrás dele S3b
  `20261101130000_down` e `20261023100000_down`. Com a `190000`: I3b `20261030110000_down`, R14 `20261024200000_down` e reaplicar as idas da
  I3b/I3c; **I3a `100000_down` NÃO recusa** (só a LIFO protege). Regerar a `171000` ⇒ regerar a `172000` (a guarda exige `_custo_calcular`
  d10bf139). Quem nenhum inverso guarda: `_receber_oc_p_acabado_core`, `177000`, `176000`.
- **Correções únicas:** (1) **`170500` — tamanho LEGADO do insumo (P-305 A + P-307 B):** a migration só cria `_urg_r1_tamanho_legado_lista()`/
  `_rodar()` e o backup `_bkp_urg_r1_tamanho_legado` (NÃO liga nada sozinha). A coluna legada `etiquetas.tamanho` (18 insumos da Ave Rara
  no formato da grade, "34|PPP"…) é ligada a `tamanho_vinculado` SÓ item a item, com a **LISTA APROVADA pelo dono** (prévia
  `supabase/consultas/urg_r1_tamanho_legado_previa.sql` → `hash_lista`/`n`; regras: valor ∈ `tamanhos_grade` da loja, insumo sem variante
  com tamanho, número/sigla do NOME bate; aprovação pode ser PARCIAL), em `BEGIN; SET LOCAL app.confirmo_tamanho_legado='sim'; SELECT
  public._urg_r1_tamanho_legado_rodar('<array jsonb>', '<hash>', <n>); COMMIT;` — **rodar a prévia e a correção no MESMO passo** (o hash
  inclui nome e nº de modelos; `lista_mudou` não grava nada). Idempotente: 2ª rodada = 0 ligados (`ja_corrigido_antes`/`ja_vinculado`; o que
  a pessoa desligou depois não é religado); `_down` devolve só o que ainda é o "depois" e relata o que a pessoa mudou. **Rodando DEPOIS da
  `171000`, o gatilho enfileira o custo dos cards internos NÃO cortados que usam os insumos ligados (cópia: 106 modelos, 0 cortados)** →
  Passo 0 conta `custo_recalculo_fila` e os cortados. A prévia mostra POR INSUMO os modelos que cairiam a 0 peças (grade com total e sem
  células: cópia 23 pares/12 modelos, ex. SAIA MARY, VESTIDO BEATRIX). (2) **`191000` — reprocesso R8** (automático na ida; ver inv. 14).
  Nenhuma outra migration do lote muda valor gravado (a `175000`/`177000` só criam função; a `176000` começa com o log vazio).
- **Dados que NÃO voltam sozinhos:** vínculos de tamanho e listas de insumos padrão gravados (colunas inertes); custo previsto recalculado
  pela regra nova (fica até a próxima edição do card); `cad_etiquetas` regravado/materializado; linhas do `estoque_mov_log`; `empresa_id`/
  `mo_linha_id`/`peca_foto_previsao` e os blocos de Serviços criados da M.O.; backups `_bkp_urg_r1_tamanho_legado` e `_bkp_r8_titulo_sublinha`.
- **Site velho + banco novo: inofensivo** (colunas novas ignoradas; nenhuma RPC antiga mudou de assinatura; `empresa_id`/`peca_foto_previsao`
  ausentes = mantêm). **Site novo + banco velho: QUEBRA** (cadastro de insumo grava `tamanho_vinculado`; Histórico, Insumos padrão,
  fornecedor da M.O. e previsão da peça de foto chamam RPC/coluna que não existe) ⇒ banco ANTES do site. Aba aberta antes do deploy:
  RECARREGAR (a aba velha do PCP mantém a previsão porque não manda a chave; Config da Loja velha não manda `insumos_padrao` — nada se perde,
  CAS por coluna).
- **R2 — onde os insumos padrão entram (P-306 B; SÓ origem INTERNO; produto existente não muda):** (a) "+ Novo" do Planejamento: a seção
  "Insumos" (sem número, entre Tecidos e Mão de obra) nasce pré-preenchida com a lista da loja como RASCUNHO (não acende "não salvo"); o 1º
  Salvar grava via `salvar_insumos_iniciais(_modelo_id, _linhas)` logo após o INSERT (DEFINER; só card interno SEM nenhum insumo; ≤20 linhas,
  consumo 0..9999 ≤4 casas, `loss_percent` 0..100 ≤2 casas opcional (desde o 64º, ausente ou JSON null = o "% Loss padrão" da loja — 410000; antes null = 0); portão `_seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento')`;
  nunca apaga); falha de rede ao carregar a lista TRAVA o Salvar ("Tentar de novo", P-57); falha da RPC deixa o card criado e o toast nomeia
  o passo (`etapaFalha="insumos"`, `criacao-card-passos.ts`). (b) "Criar vários cards": `insert(…).select("id")` + 1 RPC por card (falha de
  um não para os outros; 1 toast). (c) Plan. Tecido "Criar card(s)" e Importar (planilha, ramo `criado`): `_plan_tecido_criar_card_core` e
  `importar_modelo_linha` chamam o helper `_insumos_padrao_aplicar(modelo)` (RE-VALIDA a lista crua: insumo de outra loja/apagado, consumo
  inválido, par repetido → ignora; cor que não é variante do insumo → sem cor; ≤20; 3 SELECTs sem subtransação quando vazia; **NUNCA derruba a
  criação** — EXCEPTION vira WARNING ASCII e 0). Espelho TS `normalizarInsumosPadraoParaCard` (`insumos-padrao-normalizadores.ts`) ⇄ SQL,
  fixture `CASOS_APLICAR` (18 casos; `urg-a2-insumos-aplicar-casos.test.ts`). **NÃO recebem:** Duplicar/Nova versão (copiam o BOM da origem),
  Replicar do Plan. Tecido, Revenda/Importado, `criar_card_simulacao` (RPC morta) e a confirmação do OTB (`otb_confirmar*` só muda
  `colecoes.status` desde jul/2026 — "grava junto da criação" não tem caminho). Órfão (insumo apagado, cor que saiu do insumo, `reset_loja`
  mantém `tenant_config`) = ignorado no prefill (aviso âmbar com a contagem) e "Insumo removido" na Config.
- **R3 front:** Histórico por item nas 3 abas (inv. 4); `sem_permissao_ver:` traduzido em `mensagemSegS3`. **R6/R7:** só front (descritos no mapa
  de rotas e em "Sheet do Dev"); sem migration. **R8 front:** `titulo` da filha só leitura + "i"; Manual da API usa `tituloSublinha`.
- **Testes/harness:** ganchos `URG_A_TXN=1` (plan-a) e `URGB_TXN=1` (plan-b) em `tests/integration/db.ts`, cadeia LIFO camada → urg-a → urgb
  (`urg-a-helpers.ts`, `urgb-helpers.ts`; `md5UrgASucessor`/`md5UrgbSucessor` — pino antigo aceita o SUCESSOR, nunca trocar número à mão;
  `dropUrgAExtratoSePreciso`/`dropUrgbSePreciso` antes dos `_down_drop` de Mod/170000). `tests/integration/urg-a-dados.ts` é GERADO: a seção
  R3 fica DEPOIS de `URG_A_JSON_FIM` — rodar o `gerar-a1.mjs` de novo a APAGA (re-rodar `gerar-a3.mjs`). Testes R1 não dependem de vínculo
  pré-existente (`zeraVinculosTamanhoNaTxn`, só dentro da txn revertida: a QA no navegador grava vínculos na cópia). Teste de trava mede por
  DIFERENÇA de `pg_locks`. Cópia local: suíte de integração só com a cópia QUIETA (suítes simultâneas dão 55P03/40P01 falsos).
- **Avisos ao dono (ao ligar/deploy):** cards em curso — o 1º Salvar do Sheet num CAD ainda não enviado ao PCP regrava os insumos vinculados;
  card cortado fica com o previsto cheio (congelado, A4); grade com total e SEM células → insumo vinculado vai a 0 + aviso (não é bug);
  num integrável v=4 mudar o título acende `titulo` e `sublinhas`; aprovar a M.O. passa a esperar (ms) um Salvar do PCP aberto no mesmo card.

## Botões Regerar REF (por card) e Regerar todos os SKUs da loja (nov/2026; spec `docs/superpowers/specs/2026-11-16-botoes-regerar-ref-sku-design.md`, plano `docs/superpowers/plans/2026-11-16-botoes-regerar-ref-sku.md`; migrations `20261201100000..120000`, inversos em `supabase/rollback/`)

- **Só FUNÇÕES novas** (nenhum dado/tabela/gatilho; sem trava além do catálogo); o motor de SKU (`_sku_*`, `_skus_*`, `skus_previa`, `aplicar_skus_modelo`) e `fn_modelo_ref_auto` seguem INTOCADOS (a ida confere o md5 deles). A decisão de **pular** mora numa função só, `_regerar_pulo_integracao(modelo)` (`'integracao'` = integrável/integrado em QUALQUER estado — o SKU trava sempre —; `'ja_exportado'` = rastro que sobra após "Desfazer"): a Parte A e a B a usam; nenhuma outra função cita as tabelas da Integração.
- **B — "Regerar REF" por card** (`CodigosSecao`, só interno, só Sheet do Planejamento): `ref_regerar_previa` (só leitura; o cálculo é do BANCO — `_regerar_ref_calcular` espelha o ramo "não revelado" do `fn_modelo_ref_auto` REAPROVEITANDO o número do `ref_auto`; NUNCA consome número; anti-drift em `tests/integration/regerar-ref-card.test.ts`) → estado "REF a gravar" FORA do Draft (`useRegerarRef`; liga o Regerar da prévia de SKUs, então entra no "não salvo") → o Salvar chama a RPC ATÔMICA `regerar_ref_card` (UPDATE `ref`/`ref_auto` + `_aplicar_skus_modelo_core('regerar')` na MESMA transação; `_ref_esperada` velha/assinatura errada = `P0409`, desfaz tudo). REF digitada à mão pede AlertDialog "REF atual → nova" E `_confirma_manual` no servidor (`P0001 ref_manual_confirmar`). Réplicas/irmãos NÃO são tocados (só o aviso `irmaos`). Digitar REF/categoria/sub1 no rascunho cancela a prévia. Servidor: `_seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento')`; a TELA exige também editar o Planejamento (a prévia de SKUs usa `skus_previa`).
- **A — "Regerar todos os SKUs da loja"** (Config da Loja, abaixo do Formato do SKU, admin): `regerar_skus_loja_previa(tenant, apos, limite)` (cursor por `modelos.id`, 25 por página, teto 50) e `regerar_skus_loja_aplicar(tenant, itens)` (máx. 50, sub-bloco `EXCEPTION` por produto, idempotente por página, 1 linha de `audit_log` `acao='regerar_skus_loja'` por página com de/para) — o `statement_timeout` de 8 s não aceita a loja inteira de uma vez: o front (`src/lib/regerar-skus-loja.ts`) recua a página ÷2 (mín. 5) no timeout e permite continuar de onde parou. Só os produtos `muda` são gravados; SKU manual nunca muda; conflito não grava nem derruba. Botão desabilitado com a página suja ou o Formato do SKU em rascunho (`FormatoSkuCard.onDirtyChange`).
- **Volta (LIFO, SITE antes):** `20261201120000_down` → `110000_down` → `100000_down` (só `DROP FUNCTION`, guardados por md5; o `100000_down` recusa enquanto as outras o chamarem). Dados que NÃO voltam sozinhos: REFs/SKUs já regerados (trilha: `audit_log` "Editou Modelo" `ref` de/para; `acao='regerar_skus_loja'` de/para por produto). Banco ANTES do site (site novo + banco velho: os 2 botões dão erro de função inexistente; site velho + banco novo: inofensivo). Entra no DEPLOY ÚNICO junto da reforma da Peça Teste (`20261129*` antes, `20261201*` depois; volta LIFO: Regerar sai antes da Peça Teste).

## Deploys 50º–61º (dez/2026) — mapa curto (detalhe nos cabeçalhos das migrations e dos inversos)

Todos no ar, EXCETO o Deploy A (último bullet, em construção). Regra comum: banco ANTES do site (site novo + banco velho quebra);
volta = SITE primeiro, depois os `_down` em LIFO; `_down_drop` só opcional, depois, em horário calmo. Lançamento configurável/Status/Lacrado/Molde (60º)
e Importar fotos por cor (57º) estão nos blocos próprios acima.

- **Fechamento de custo/preço + trava estrutural (50º; spec `docs/superpowers/specs/2026-12-03-fechamento-custo-preco-design.md`;
  `20261221100000..170500`):** 3 selos no Sheet do Planejamento (`FechamentoBarra.tsx`, lógica pura `src/lib/fechamento.ts`): Custo ·
  Preço varejo · Preço atacado, com Fechar/Reabrir. Colunas `modelos.{custo,preco_varejo,preco_atacado}_fechado_{em,por_nome}` (nome em
  texto, SEM FK; "fechado" = `*_em IS NOT NULL`; CHECK de par). RPCs `fechar_custo`/`reabrir_custo`/`fechar_preco`/`reabrir_preco`
  (permissões `criacao_planejamento:fechar_custo`/`:fechar_preco`; admin NÃO fura, super sim); custo antes do preço (`custo_nao_fechado`),
  reabrir custo reabre os 2 preços, fechar com o card na fila de custo = `custo_pendente`. Trava À PROVA DE API: gatilho
  `trg_aab_custo_fechado` nas 7 tabelas de composição (critério `auth.uid()`, atravessa DEFINER; passa sem JWT e com
  `app.custo_sistema='on'`), `trg_aab_seg_fechamento` (colunas `*_fechado_*` só pelas RPCs: `fechamento_so_por_rpc`), `preco_fechado`
  no gate de preço e nas RPCs de preço do comprado; card de custo fechado não é recalculado por preço de catálogo (congela).
  **Volta LIFO:** SITE → `170500_down` → `170000_down` → (`161000_down_drop` opcional) `160000_down` → `150000_down` → `140000_down`
  (freio sem trava; neutraliza os gatilhos) → `130000_down` → `120000_down` → `110000_down` → `100000_down` (DESTRUTIVO: recusa com card
  fechado salvo `SET LOCAL app.confirmo_apagar_fechamento='sim'`); `_down_drop` de `141000`/`120000` separados (DROP TRIGGER prende
  auth/storage).
- **Markup avançado (51º; spec `docs/superpowers/specs/2026-12-04-markup-avancado.md`; `20261222100000..120000`):** modo por loja
  `tenant_config.markup_modo` (`simples` padrão = markup da Linha, como antes | `avancado`), gravado por `salvar_config_loja`. Tela própria
  `/cadastro/markup` (página `cadastro_markup`, `MarkupMatrizPage.tsx`): arquitetura por escopo (coleção | coleção+subcoleção | mês/ano)
  × combinação de 6 dims, tabelas `markup_arquitetura`/`markup_faixas` (cliente só lê; grava `markup_arquitetura_salvar`, estado
  completo por escopo) e leitura `markup_matriz`. No avançado o Sheet troca a sugestão ,90 pela sugestão da combinação
  (`useSugestaoMarkup.ts`; sem arquitetura = markup da Linha). **Volta LIFO:** SITE → `120000_down` → `110000_down` (DROP TABLE: perde as
  arquiteturas, exige `app.confirmo_apagar_markup_arquitetura='sim'`, horário calmo) → `100000_down` (devolve `salvar_config_loja` md5
  08382539; a coluna fica) → `100000_down_drop` opcional.
- **Integração/API + tecido e aviamento (53º; `20261220100000_integracao_tecav` + `20261220110000_integracao_tecav_reprocesso`;
  ⚠️ prefixo `20261220*` compartilhado com o 49º — aplicar por NOME EXATO):** 2 campos opcionais novos (vazio não é falta nem trava):
  `subcategoria_tecido` (texto, só do Tecido 1, MARCADO por padrão) e `aviamentos` (array `{categoria, subcategoria}` 1 por linha do BOM,
  sem deduplicar, SÓ no produto, DESMARCADO por padrão); comprados = null/`[]`. Layout 21 → 23, retrato `v` 4 → 5,
  colunas novas em `integracao_linhas`; a API aninha `aviamentos` no objeto do produto (`src/lib/integracao/campos.ts`). **MUDA o contrato
  da API → avisar o ERP.** A `110000` é correção única (config ganha `subcategoria_tecido`; integráveis v=4 reprocessados com assinatura
  refeita; INTEGRADOS intocados; backup `_bkp_integracao_tecav_reprocesso`). **Volta LIFO:** SITE → `110000_down` (só quem segue integrável
  com a assinatura do reprocesso) → `100000_down` (9 funções de volta; colunas ficam inertes) → inversos da R8/I3.
- **Distribuir por loja no comprado PA/PI (`20261223100000_dist_pa_pi`, aplicada em hotfix antes do 54º):** `produto_acabado_variantes`/
  `produto_importado_variantes` ganham `distribuicao jsonb` (CHECK objeto; mesma forma do interno), gravada pelos `_salvar_produto_*_core`
  POR VARIANTE (chave ausente no item = PRESERVA o que a variante já tinha); dialog no card PA/PI (`ProdutoCard`/`ProdutoImportadoCard`).
  Volta: `_down` devolve os 2 `_core` (colunas ficam inertes).
- **Reforma do Direcionamento (54º/55º; spec `docs/superpowers/specs/2026-12-07-direcionamento-reforma-design.md`; `20261224100000..140000` +
  `20261225100000`):** distribuição automática por REGRAS configuráveis por loja em `tenant_config.direcionamento_regras` (lista ordenada =
  prioridade; 17 tipos + composto `blocos`, inclusive `percent_lojas`; condição `eh_repeticao` = `modelos.versao > 1`) e
  `direcionamento_leitura` (margem/limiar/opcao4x), gravadas SÓ por `salvar_config_loja` (validação `_dir_*_motivo`; catálogo canônico em
  `src/lib/direcionamento/tipos.ts` — mexeu num lado, mexe no outro). Motor puro `src/lib/direcionamento/` (`motor.ts`) preenche SÓ o
  RASCUNHO (`preencherComPlano` em `expedicao.direcionamento.$modeloId.tsx`); Salvar/Confirmar do servidor INTOCADOS (inv. 10: Σ = real).
  Sem regras = plano da RPC `direcionamento_plano_modelo` (como antes); desde a `20261225100000` ela devolve plano também do COMPRADO (lê a
  `distribuicao` do PA/PI). Drawer "Regras de distribuição" (`RegrasDrawer.tsx`) no índice; Imprimir Romaneio na tela do item. `reset_loja`
  zera as 2 colunas (`110000`); seed só da Ave Rara (`140000`, idempotente por coluna vazia). **Volta LIFO:** SITE → `20261225100000_down` →
  `140000_down` (só desfaz se as colunas ainda forem o seed) → `130000_down` → `120000_down` → `110000_down` → `100000_down` (devolve
  `salvar_config_loja` md5 ecf40291; colunas FICAM) → `100000_down_drop` opcional (apaga regras: `app.confirmo_apagar_direcionamento_regras='sim'`;
  AccessExclusive em `tenant_config`, horário calmo).
- **PDF → imagem nos imprimíveis (55º, só site):** ao subir um PDF o navegador gera a "imagem-irmã" `<path>.jpg` da 1ª página
  (`src/lib/pdf-para-imagem.ts`, pdf.js por import dinâmico, chunk separado; TOLERANTE: falha devolve `null` e nunca bloqueia o upload);
  as impressões usam a irmã. Backfill dos PDFs antigos em `/admin/manutencao-pdf` (só super admin; só mexe no Storage; `src/lib/pdf-backfill.ts`; 5 fontes em `FONTES_BACKFILL`: etiqueta, fotos do modelo, croqui, desenho técnico e referência — coluna texto OU lista).
- **CQ do tecido em 3 estados (55º; `20261224200000_cq_tecido_estoque_buckets`):** por item recebido: Alerta (alerta em aberto) > OK
  (`cq_ok`) > Pendente — regra pura `src/lib/cq-tecido-estado.ts` ⇄ SQL (anti-drift pela fixture `tests/fixtures/cq-tecido-estado-casos.ts`);
  selo na lista de OC Tecido e 3 colunas na aba Estoque (`recebido_cq_ok_m/_pendente_m/_alerta_m` de `_estoque_tecido_core`/`estoque_tecido`;
  soma = `recebido_m`; físico/previsto intocados). DROP + CREATE (o RETURNS TABLE mudou; md5 do core 9140c253 → f0090afb). **Volta:**
  `_down` recusa enquanto outra função citar `recebido_cq_*` (desfazer antes quem consome as colunas).
- **Exportar dados — 56º (`/exportar-dados`, `src/components/exportar/`; plano `docs/superpowers/plans/2026-12-09-exportar-configurar-guiado.md`;
  `20261226100000_exportar_lancamento` + `20261226110000_export_tecido_colunas`):** tipo/recorte/níveis/colunas moram no Dialog
  "Configurar" (a prévia fica no topo). Produto ganha a coluna "Lançamento" (= `modelos.semana`, só leitura). Tecido ganha 12 colunas de
  OC/estoque/CQ/compras (nível 1 = artigo, nível 2 = variante), todas tiradas de `_estoque_tecido_core` (inv. 4, nenhuma conta nova) e de
  `ocs_tecido_itens`; a OC de rolo DERIVADA de separação fica fora de pedido/cancelado/nº de OCs. Só `CREATE OR REPLACE` dos 2 `_core`
  (guarda md5). Volta: `110000_down` → `100000_down` (o `110000_down` RECUSA com o 61º vivo — desfazer o 61º antes).
- **Exportar — 61º (no ar 15/dez; plano `docs/superpowers/plans/2026-12-14-exportar-lupa-copiar-historico.md`; kit
  `savepoints/deploy-exportar-61-2026-12-14/kit`; `20261231100000..120000`, só catálogo):** (1) **obrigatórios vazios em VERMELHO** no
  arquivo de Produto: RPC `exportar_obrigatorios()` (wrapper + `_core`) devolve as chaves que a Integração da loja cobra (marcadas, não
  opcionais, sem `foto/aviamentos/cor_apelido/tamanho`; `preco_custo` só com permissão de custo); a tela pinta a célula vazia
  (`src/lib/exportar/obrigatorios.ts`, anti-drift SQL≡TS). (2) **Tecido POR MÊS** (`110000` + ajustes `112000`): chave `tipo` (papel mais
  usado do artigo nas fichas); com nível 2 + Mês/Ano + Recebido e/ou A receber, linhas de mês sob cada cor, só meses com movimento, Mês/Ano
  em branco na linha do artigo/cor; "A receber" do mês = o que ainda falta chegar dos pedidos daquele mês (decisão A do dono). (3) **Por Nº
  DO PEDIDO** (`111000`, chave `oc_numero_pedido`): uma linha por pedido dentro do mês ou, sem mês, sob a cor. As 3 trocam o texto de
  `_exportar_tecidos_core` em CADEIA (cada guarda só aceita o texto anterior ou o próprio). **Volta LIFO** (o `volta.sh` do kit decide pelo
  md5 vivo): SITE → `120000_down` → `112000_down` → `111000_down` → `110000_down` → `100000_down`, ANTES do `20261226110000_down` (que
  recusa com o 61º vivo); `20261212100000_down` e `20261121100000_f5_historico_audit_down` fazem DROP SEM guarda — só a LIFO protege.
- **Lupa, copiar e histórico (61º; `20261231120000_historico_quem_moveu`):** lupa de produto por nome/REF no Plan. Tecido, Produto Acabado
  e Produto Importado (`LupaProduto`; LOCALIZA e destaca, nunca filtra — `src/lib/plan-tecido/foco.ts`, deep-link `?focoModelo=`); nome e
  REF selecionáveis com o mouse nos cards. Histórico do Planejamento (`HistoricoProdutoSheet.tsx`): `historico_modelo` passa a mostrar QUEM
  moveu o card (o `user_nome` do "Editou Modelo" gêmeo no `audit_log`, mesma transação; retroativo) e omite o gêmeo que só repete a etapa;
  filtros (pessoa, tipo, seção, período) no CLIENTE (`src/lib/historico-filtros.ts`). Volta: `120000_down` (devolve `historico_modelo` 0962a09b).
- **Ficha Técnica do Sheet = a de PCP › Serviços (58º, só site):** o Sheet imprime pela MESMA rotina do detalhe de Serviços (`PrintFicha` +
  `printWithImages`; anti-drift `tests/unit/ficha-sheet-igual-servicos.test.ts` — documento/rotina de impressão nova pega); produto comprado
  rotula a grade por cor + apelido e traz Insumos/Aviamentos do BOM. **Antes da Explosão:** "⋯ › Ficha Técnica" vale para todo card SALVO
  (sem CAD a ficha sai do BOM salvo; "Qtd a Enviar" = 0 pelo estado `enviado_cad`); com alteração não salva o clique avisa e NÃO imprime;
  a impressão espera a ficha pronta e sem leitura em andamento. Regras puras `src/lib/ficha-antes-explosao.ts` + `useFichaTecnicaDoSheet`.
- **NCM só 8 números (59º; `20261229100000..130000`):** gatilho `trg_ncm_digitos` (`fn_ncm_oito_digitos`) em `modelos`/`artigos`/`aviamentos`:
  tira o que não é número e RECUSA o que não fecha 8 (`P0001 ncm_invalido: precisa ter 8 numeros`, DETAIL `<tabela> <id>`); vazio = NULL;
  valida SÓ quando o NCM muda (valor antigo inválido não trava o resto do registro nem a trava da Integração). Tela: `src/lib/ncm.ts`
  (`filtrarNcm`). `110000` = correção única do legado com backup `_bkp_ncm_digitos` (travados na Integração e o que não fecha 8 ficam de
  fora); `120000` = NCM do exemplo da API; `130000` = Replicar do Plan. Tecido copia o NCM só se válido (nunca aborta o lote). **Volta
  LIFO:** SITE → `130000_down` → `120000_down` → `110000_down` (devolve só quem segue igual ao "depois"; usa `app.ncm_sistema='on'`) →
  `100000_down` (FREIO: função vira passa-direto, sem trava) → `100000_down_drop` opcional (DROP dos 3 gatilhos, exige a função neutra).
- **CQ → "Expedição" (59º, só rótulo):** a página `producao_cq` passou a se chamar "Expedição" (`permissions-catalog.ts`, Home e título da
  lista); chave de permissão, rotas `expedicao.cq.*` e o grupo "Expedição & Logística" NÃO mudaram.
- **Deploy A (EM CONSTRUÇÃO — NÃO está no ar; depois do 61º): grade (E1) + campo Entrada + Integração pai por cor.** Parte "pai por cor": 3 migrations
  `20261231300000`/`310000`/`320000` (schema + helper, retrato `v=6` com linha `pai` + `integracao_marcar`/exemplo, leitura
  `_integracao_ler`/`gerar_json_ler`/`listar`) e site (`cor_chave`, `pagina.produtos`, `traduzirAviamentos`, Manual da API); a API v1 muda de formato
  no mesmo endereço e a chave existente continua valendo — **MUDA o contrato da API → avisar o ERP**. Passo 0 = 0 integrável/integrado e
  `integracao_linhas` vazia (PARE se não); volta LIFO `320000` → `310000` → `300000`. Detalhe e md5 na invariante 14 › "Release PC — pai por cor".
  **Ondas de correção pós-Debugger (16/dez; relatório `.superpowers/sdd/2026-12-16-e1-sobra-delta/debugger-fix-report.md`) — só site/teste, exceto a O-1:** (C-009/C-015)
  **proporção mudada com o "Cálculo automático" desligado e cor com sobra CONFIRMADA** leva o BOM junto (`proporcaoMudouComMarca`, `ficha-calc.ts` →
  `gravaPelaProporcao` no `capturar`) e o `_e1_grade_gravar` recusa com `grade_nao_fecha` (cor + os dois números); **a guarda no SERVIDOR para
  `modelos.proporcoes` gravado SOZINHO é a migration `20261231340000_e1_proporcao_marca`** (re-revisão I-1; parágrafo abaixo); (C-032) o **Voltar das
  5 OCs** passa pelo guarda de alterações não salvas (`OcVoltarButton`, ver "UI de edição"); (O-6) **a vaga reservada numa FAMÍLIA vira card na mesma família**
  (`slotParaCriarCard` manda o `mix_id`; o servidor só herda se vier no payload — pré-existente ao Deploy A, o 61º já era assim, NÃO regressão); (Manual da API) FAQ
  "produto sem cor nem tamanho" só vale quando a loja não usa cor/tamanho/SKU nos Campos da API; ("No queryFn was passed") o comparativo da grade lê o `rev` do
  cache sem observer (`useRevDoCache`; ruído de console do build de DEV, pré-existente da F5-2); (Ruling 98) `e1-criar-card-travas` semeia dentro do `try` e varre no `afterAll`.
  **Correção pós-Debugger O-1 (16/dez):** **migration `20261231330000_e1_replicar_vaga_com_dados`** (1 `CREATE OR REPLACE`
  de `_replicar_cards_plan_tecido_core`, md5 `6fd60697` → `bda14949`; só catálogo, qualquer hora): o Replicar NÃO reaproveita mais a vaga SEM card que tem dados
  da pessoa (material do plano, vínculo de OC, nome, preço, categoria, proporção, custo, referências, família, "Tamanho em" ou reprovada) — vai à próxima vazia
  e, sem nenhuma, a uma vaga NOVA (o "sem vaga livre" de sempre; o plano da vaga e a confirmação da sobra deixam de ser apagados em silêncio). **Ida: DEPOIS da
  `320000` (… 300000 → 310000 → 320000 → 330000 → SITE); volta LIFO: `330000_down` ANTES do `320000_down`.** O `20261231176000_e1_sobra_gravar_down` RECUSA
  (guarda md5: só aceita 8d000c08/6fd60697) com a 330000 viva — desfazer esta antes; os inversos mais antigos do replicar (`140000`, `20261229130000`, `20261018100000`,
  `20261014100000`, `20261005100000`) já recusavam com a 176000 viva. Harness: `E1_MIGS["330000"]` (o padrão `aplicaE1` e o `E1_TRAVA_TXN` NÃO a aplicam; `voltaE1SePreciso`
  a desfaz primeiro) e `md5E1Sucessor` aceita o texto novo nos pinos antigos do replicar; **gancho `E1_REPLICAR_TXN=1`** (`db.ts`, `aplicaE1Replicar`) ensaia a suíte no estado "depois"
  da 330000 (o caso "12º objeto" do `tamanho-em-cards` confere os dois estados). Teste: `tests/integration/e1-replicar-vaga-com-dados.test.ts`.
  **Guarda da proporção × marca da sobra no SERVIDOR (re-revisão I-1, 17/dez):** **migration `20261231340000_e1_proporcao_marca`** (+ `_down` FREIO e `_down_drop`
  separado). A confirmação da sobra vale só para aquele (total, proporção) (spec E1 §13.2), mas a trava (180000) só dispara em `modelo_grades`: mudar `modelos.proporcoes`
  SOZINHO (PostgREST, aba velha no dia do deploy, `salvar_card_planejamento` só com o cabeçalho, `_salvar_cad_completo_core` com `_grades` vazio) deixava a cor com uma marca
  que só valia para a proporção de antes. Cria `fn_e1_proporcao_marca()` (DEFINER, `search_path=public`, REVOKE de PUBLIC/anon/authenticated, EXECUTE só `service_role`) e o
  **CONSTRAINT TRIGGER ADIADO** `trg_e1_proporcao_marca` (`AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED`, `WHEN OLD.proporcoes IS DISTINCT FROM NEW.proporcoes`).
  **No COMMIT** relê a linha viva e recusa (`P0001`, ASCII, `grade_nao_fecha: v<n> total <t> soma <s>` — o texto que a tela NOVA traduz; a aba velha mostra o texto cru até recarregar, como na trava 180000) SÓ quando uma cor do card interno tem
  marca (`sobra_confirmada_em`), total ≠ soma e `_e1_sobra_aceita` já não aceita a forma com a proporção final; **não apaga a marca** (recusa a transação). Passa: proporção equivalente
  (2-4-6-6 de 1-2-3-3), cor sem marca, marca com total = soma, card não interno, INSERT. ⚠️ **ADIADO de propósito:** o Salvar do Sheet grava o cabeçalho ANTES do BOM e o
  `_e1_grade_gravar` grava a proporção ANTES das linhas — um gatilho imediato recusaria um Salvar correto (teste "contra-prova do ADIADO"). `tamanho_tipo` fora do `OF`
  (`_e1_sobra_aceita` não depende dele). **Gravar a proporção como `{}`/NULL num card com sobra confirmada passa a ser recusado** (sem proporção a marca não vale). Guarda da ida (idempotente):
  md5 completo de `_e1_sobra_aceita` `c8f766f8`, `_e1_tamanhos_loja` `632c4ecc`, `fn_modelo_grade_fecha` `8397351a` + o gatilho `trg_aac_grade_fecha` LIGADO (exige a trava viva;
  `e1prop_dep`), a função própria ausente|NEUTRA|DEPOIS e o gatilho próprio na definição esperada (`e1prop_fn`/`e1prop_trg`) e, sob `LOCK TABLE modelos`, a contagem de marcas que JÁ não valem
  (`proporcao_marca_pendente: N linhas`, esperado 0). md5 da função: DEPOIS `a7cce61d`, NEUTRA `33c9ade7`. **HORÁRIO CALMO** (não herda o "qualquer hora" da 330000): `CREATE CONSTRAINT TRIGGER` toma
  **ShareRowExclusive em `modelos`** (bloqueia escrita por ms; `lock_timeout 1500ms`, 55P03/40P01 = nada mudou, rodar de novo); NÃO toca auth/storage/realtime (só o DROP TRIGGER toca).
  **Ida: DEPOIS da `330000` (… 320000 → 330000 → 340000 → SITE); volta LIFO: `340000_down` (FREIO: só neutraliza a função, o gatilho FICA, sem trava) ANTES do `330000_down`**; `340000_down_drop`
  (DROP TRIGGER + FUNCTION, horário calmo) opcional, DEPOIS de todos os `_down` e ANTES do `180000_down_drop`. **Com ela viva RECUSA** o `20261231175000_e1_sobra_regra_down`
  (`e1b7_down: ainda usam as funcoes da 175000: …fn_e1_proporcao_marca`) — desfazer a 340000 antes; o `180000_down` não recusa, mas a LIFO manda desfazer a 340000 antes.
  Harness: `E1_MIGS["340000"]` (o padrão `aplicaE1` e o `E1_TRAVA_TXN` NÃO a aplicam; `voltaE1SePreciso` a desfaz primeiro), `E1_MD5["340000"]` e o gancho **`E1_PROPORCAO_TXN=1`**
  (`db.ts` → `aplicaE1Proporcao`: E1 até a trava + a 340000; a 330000 não é trazida). ⚠️ Nenhum `withTx` dá COMMIT: o gatilho adiado só dispara com `SET CONSTRAINTS trg_e1_proporcao_marca IMMEDIATE`
  (feito no MESMO savepoint da ação, e de volta a `DEFERRED`). Impacto cruzado: quem grava `modelos.proporcoes` — `_e1_grade_gravar`, `salvar_card_planejamento` (cabeçalho), `_salvar_cad_completo_core`
  (NULL vira `{}`) e UPDATE direto pela API — sai do COMMIT com a marca válida, sem marca ou recusado. Teste: `tests/integration/e1-proporcao-marca.test.ts`; kit: `savepoints/deploy-a-2026-12/kit/README.md`.
  **O Salvar do Plan. Tecido deriva o plano de TODO card da coleção e a aba não carimba autor falso (Debugger 2ª rodada, C-054/C-050/C-051, 17/dez):** (SERVIDOR) **migration
  `20261231350000_e1_plano_deriva_todos`** (+ `_down`; **2 `CREATE OR REPLACE`, só catálogo, QUALQUER hora** — nenhuma trava de tabela, medida por diferença de `pg_locks`; assinaturas/ACL/atributos iguais).
  O Salvar único apaga e reinsere TODAS as variantes do plano como a aba mandou e só derivava (card → plano, `_e1_plano_derivar`) os cards de `_cards` (os que a aba tocou): uma aba com a lista de cards VELHA
  mandava a cor de um card que não tocou com o pç de ANTES e o plano ficava ≠ card (prévia do pedido −67,2 m no caso do Debugger; a prévia/necessidade lê o PLANO), e `_e1_plano_marcas_aplicar` carimbava
  `grade_total_por` = quem salvou (autor FALSO: ele nunca tocou na vaga). Agora: (1) `_salvar_plan_tecido_cards_core` passa a lista de `_cards` (as chaves de `v_estado`: IDOR já feito) na chave RESERVADA `_cards` da
  FOTO das marcas (`_antes`; as chaves da foto são `slot|tipo|numero|cor`, nunca colidem) e, depois dos cards gravados, **deriva TODO card INTERNO desta coleção que tem vaga no plano** (mesma elegibilidade do
  `v_estado` menos o pertencer a `_cards`; ordem de id; o laço antigo `FOREACH v_validos` saiu) — o plano de TODO card volta a ser o do card (a R5 garante que vaga já igual não faz DML nem trava/bump); (2)
  `_e1_plano_marcas_aplicar`, na vaga COM card interno DESTA coleção cujo card NÃO está em `_cards`, devolve as 4 colunas (`sobra_confirmada_por/em`, `grade_total_por/em`) IGUAIS às da foto: não carimba autor, não
  limpa a marca, não recusa (vaga SEM card, vaga de card de `_cards` e vaga de card de outra coleção/não interno seguem a regra de sempre; **o Salvar VELHO `salvar_plan_tecido` NÃO manda a chave `_cards` e fica como era**
  — não deriva depois; sem sobrecarga nova: o `_down` da 176000, o harness e os pinos de md5 seguem por assinatura). **Ordem de travas: nenhuma nova** (`colecoes FOR UPDATE` já é a 1ª; a derivação só LÊ
  `modelos`/BOM e escreve a cópia do plano, nunca trava `modelos`). **Custo medido** (cópia, `RESORT 27` = 193 cards, rolled back): Salvar com a árvore em dia ~205 ms → ~275 ms (+~70 ms); 1ª passada da derivação
  em todos os cards 122 ms, 2ª (sem DML) 55 ms. **Efeito conhecido:** a vaga COM card que a aba NÃO tocou volta a ser o card — inclusive se o card ainda não tem linha em `modelo_grades` (plano vira 0/sem tamanhos;
  nenhum caso `total > 0 → 0` na cópia, medido); os avisos `distribuicao_refeita` da derivação agora podem ser de um card que a aba não tocou. md5: `_e1_plano_marcas_aplicar` `f236d2ac` → `defbeb06`,
  `_salvar_plan_tecido_cards_core` `87a4c6db` → `21f514d8` (ANTES = o DEPOIS da 176000). Guarda da ida (idempotente): as 2 funções no ANTES ou no DEPOIS (`deriva350_fn`) e as 2 dependências no md5 completo
  (`_e1_plano_derivar` `72688bd8`, `_salvar_plan_tecido_core` `36c7e23f`; `deriva350_dep`); pós-condição: md5, ACL/atributos, 1 assinatura por nome. **Ida: DEPOIS da `340000` (… 330000 → 340000 → 350000 → SITE);
  volta LIFO: `350000_down` (devolve o ANTES das 2; nenhum dado) ANTES do `340000_down`.** Com ela viva **RECUSA** o `20261231176000_e1_sobra_gravar_down` (`e1b8_down: … com texto inesperado`: pina o md5 das 2 funções)
  — desfazer a 350000 antes (a LIFO já manda). Dados que NÃO voltam sozinhos: os planos que a derivação já reescreveu seguem derivados. Harness: `E1_MIGS["350000"]` (sentinela `_e1_plano_marcas_aplicar`; o padrão
  `aplicaE1` e o `E1_TRAVA_TXN` NÃO a aplicam; `voltaE1SePreciso` a desfaz primeiro; `_salvar_plan_tecido_cards_core` segue "vivo" para a 160000 pela cadeia `md5E1Sucessor` 160000 → 176000 → 350000),
  `E1_MD5["350000"]` e o gancho **`E1_DERIVA_TXN=1`** (`db.ts` → `aplicaE1Deriva`: E1 até a 176000 + a 350000). Teste: `tests/integration/e1-plano-deriva-todos.test.ts` (RED→GREEN dos passos do
  Debugger, controles, ida/volta/LIFO/guardas/registro); `e1-sobra-gravar` (I1) aceita o plano = card sem linha de grade quando a 350000 está viva; kit: `savepoints/deploy-a-2026-12/kit/README.md`. (TELA, só site, sem migration)
  **C-050/C-051 — o aviso do Realtime do Plan. Tecido recarrega a lista de cards e a vaga do card criado por outra pessoa não é desligada:** o `onMudancaServidor` do `useColabRegistro` também relê
  `["plan-tecido-modelos", colecaoId]`, DEPOIS de a árvore chegar (a lição do N1 do eco); a lista de cards só decide "o card SAIU" (`limparSlotsOrfaos`, est #14) se foi lida DEPOIS da árvore salva
  (`dataUpdatedAt` das 2 queries: `listaDeCardsEmDia`, `idsDeCardsVivos`, `cardsForaDaLista` em `engine.ts`) — com a árvore mais nova que a lista todo `modelo_id` que a árvore liga fica LIGADO, a lista é relida
  1× por versão da árvore e, em dia, o card que de fato saiu da coleção segue virando vaga sem card com o selo âmbar; o retry do P0409 usa `refazerAteFresco` (`src/lib/plan-tecido/buscas-frescas.ts`: árvore +
  colecao + lista, as 3 lidas DEPOIS da chamada; leitura que falha = nada é mesclado com dado velho, cai no "salve de novo") e monta a árvore com a lista RECÉM-LIDA (`modelosReaisDe`, extraído do `useMemo` do
  Sheet para `src/lib/plan-tecido/modelos-reais.ts`). Testes: `tests/unit/plan-tecido-colab-lista-render.test.ts` (render real do Sheet) e `plan-tecido-lista-cards.test.ts`. ⚠️ **Aba SUJA (I-1 da re-revisão, 17/dez — consertado):** a carga com rascunho aberto PAUSAVA sempre que a fonte mudava (`fonteMudou`), e a lista de cards agora muda a cada gravação alheia que mexe/cria um card: do 2º aviso
  em diante a árvore nova NÃO era mesclada enquanto o `revRef` andava — o Salvar saía com o `_rev_base` em dia e o rascunho VELHO (a vaga ligada ao card criado pela outra pessoa ia com `modelo_id: null`, o C-051 inteiro, e a 2ª gravação
  alheia era desfeita calada). Agora a pausa vale só para a RE-SEMEADURA: gravação alheia nova (`salvoNovo`) é mesclada SEMPRE (`if (fonteMudou && !salvoNovo) return`); a vaga que EU mexi cujo card mudou vira conflito no aviso do topo. Teste de
  render RED→GREEN (aba suja + 2 gravações alheias seguidas). **Defesa de SERVIDOR "o Salvar preserva o `modelo_id` que a vaga tem no banco quando o card existe e o payload manda NULL": decisão = BACKLOG, não é portão da prévia**
  (desenho mínimo: migration 360000 só no `_salvar_plan_tecido_cards_core`, antes do core, reescrevendo o `_arvore` e devolvendo um aviso `vinculo_preservado`; só protegeria o vínculo vaga↔card, a API direta e o `salvar_plan_tecido` velho — que nenhum
  código do site chama; as demais gravações alheias de vaga sem card/preço/nome/categoria não). **"Substitutos" (O-1, pré-existente na E1; a 350000 só aumenta a frequência):** num card cuja cor SUBSTITUTA tem artigo com bloco próprio no card (9 cards
  na cópia), a tela põe a cor no bloco do ARTIGO (T2) e a derivação no bloco da VARIANTE (T1, o BOM): o 1º Salvar com a 350000 move a cor de bloco (nenhuma se perde) e todo Salvar seguinte refaz a troca (DML); a tela pode mostrar pç diferente da prévia do pedido para
  essas cores — backlog: casar a substituta pelo bloco da variante também na tela. **Eco do próprio Salvar:** a lista de cards agora é
  relida também a cada aviso do Realtime (inclusive o eco do próprio Salvar) — 1 leitura grande a mais por Salvar.
  **Kit CONJUNTO do Deploy A (17/dez; `savepoints/deploy-a-2026-12/kit/`, absorve o kit do pai-cor `savepoints/deploy-a-paicor-2026-12/kit/`, que fica como histórico):** `lib-kit.sh` (lê a URL SÓ de
  `~/.sistrama/producao-db-url`; molde do 61º), `passo0.sh`+`passo0.sql` (SÓ leitura, `BEGIN READ ONLY`: o md5 vivo de TODAS as funções das 16 migrations contra a CADEIA `ANTES → DEPOIS(1) → DEPOIS(2)` lida do texto dos
  cabeçalhos ACCEPTED-MD5 por `deriva-pins.pl`; objetos/gatilhos/índices/CHECK; dependências que a entrega não toca; ACL; contagens: linhas incoerentes, internas sem célula, **cards de custo fechado com linha incoerente**,
  blocos duplicados, integráveis/integrados = 0, `integracao_linhas` = 0, falta nova por loja, "substitutos" O-1, proporção × marca pendente; `git log` das migrations entre o 61º e o HEAD = exatamente as 16 — situação
  `PRE-IDA | MEIO | POS-IDA | NEUTRA | FREIO | INESPERADO | DECIDIR`), `backup.sh` (pg_dump do CONTAINER), `ida.sh` (um passo por vez, com SIM, cronometrado, 55P03/40P01 = repete o MESMO arquivo; retomável), `lista-correcao.sh` +
  `pendentes-180000.sql` (a lista da correção única e o que a 180000 recusaria), `volta.sh` (decide pelo md5 vivo, LIFO, `--freio`, `--desfazer-correcao`, `--drop`), `pins.txt`+`repin.sh`, `portao-site.sh` (build em cópia
  separada, Worker < 2900 KiB; medido 2420 KiB), `README.md` (roteiro para o painel). **Ordem ÚNICA da ida:** `130000 → 140000 → 150000 → 160000 → 170000 → 175000+176000 (sempre juntas) → autor
  (_e1_autor_preencher_rodar) → correção única (lista APROVADA pelo dono, gerada DEPOIS do autor; o kit só roda com o hash que ele aprovou) → 180000 → 250000 → 260000 → 300000 → 310000 → 320000 → 330000 → 340000 → 350000 → SITE`.
  **Volta LIFO:** `SITE → 350000_down → 340000_down → 330000_down → 320000_down → 310000_down → 300000_down → 260000_down → 250000_down → 180000_down (FREIO) → [_e1_correcao_desfazer só se o dono mandar] →
  176000_down → 175000_down → 170000_down … 130000_down`; `_down_drop` opcionais DEPOIS, LIFO: `340000 → 300000 → 250000 → 180000 → 175000`. **Decisão do dono ANTES da lista:** card de CUSTO FECHADO com linha de grade
  incoerente (a correção não o toca; a 180000 recusaria `correcao_pendente`; reabrir o custo reabre TAMBÉM os 2 preços e muda o hash da lista — o Passo 0 conta por CARD, não pelo nome; a cópia tinha a BLUSA MARIENE).
  O Version ID do 61º (a volta do site) NUNCA foi registrado no projeto: o portão (passo 7/7) LÊ o Version ID ativo (`wrangler deployments status --json`, só leitura), PARA se não houver exatamente 1 versão a 100% e o grava em `~/backup-deploy-a/versao-site-antes.txt` ANTES de publicar (nunca sobrescreve um ID diferente já anotado). **Estado FREIO:** `./volta.sh --freio` deixa a 180000/340000 NEUTRAS com as posteriores em DEPOIS — situação CONHECIDA do Passo 0 (não INESPERADO): dali `./volta.sh` desfaz o resto em LIFO e `./ida.sh` religa só o que está neutro (autor e correção não repetem). **A ida EXIGE backup COMPLETO** (`OK-COMPLETO`; sem dump só com `./ida.sh --aceito-sem-dump` + digitar `SEM-DUMP`, decisão do dono) e o kit RECUSA o pooler em modo transação (porta 6543: use a conexão direta ou o Session pooler 5432). Pendências do kit antes da liberação (repin no fim, ensaio real em banco descartável, `wrangler` real, tag `deploy-a-kit`): README do kit. O Claude só RODA este kit com liberação explícita do dono PARA ESTE deploy.
  **Concorrência conhecida (residual, medida pelo BANCO-1 e triada em 17/dez — NÃO é da 350000):** o **Salvar do card no Planejamento (Sheet) × o Salvar do Plan. Tecido na MESMA coleção** pode dar `40P01` — qualquer card
  que tenha vaga nessa coleção (não só os de `_cards`), quando o Salvar do card MUDA a cópia do plano (pç, grade ou cor do tecido): o Sheet segura `modelos X` e pede `colecoes` (R5c da derivação) enquanto o Salvar do Plan. Tecido segura
  `colecoes` e, ao reinserir as vagas (FK `plan_tecido_slots_modelo_id_fkey`), pede `FOR KEY SHARE` em `modelos X` (núcleo `_salvar_plan_tecido_core` de 14/nov, já em produção). Raro (janela de ~100 a 300 ms por Salvar do Plan. Tecido), traduzido
  ("Outra pessoa salvou ao mesmo tempo — tente de novo. Nada foi perdido") e SEM perda (a transação inteira é desfeita; repetir passa). **Backlog = pacote 360000 "concorrência" (logo depois do Deploy A; NÃO reabrir a cadeia antes):** (1)
  `FOR UPDATE` → `FOR NO KEY UPDATE` em `salvar_card_planejamento` (:160) e `_salvar_modelo_bom_core` (:31) — provado (T2c): o PT não bloqueia mais e some o 40P01 (volta o residual só do card em `_cards`, o ciclo do advisory); (2)
  o cabeçalho do Sheet com `proporcoes` e SEM `_bom` passa a chamar `_e1_plano_derivar(card)` (o `plan_rev` sobe e a aba velha do Plan. Tecido leva P0409 em vez de desfazer a proporção calada — achado 5, pré-existente do 61º); (3)
  a defesa de servidor "o Salvar preserva o `modelo_id` que a vaga tem no banco quando o card existe e o payload manda NULL" (C-051/Ruling 112, com o aviso `vinculo_preservado`); (4) o merge EM ÁRVORE do Plan. Tecido (conflito que some no 2º aviso;
  "Manter meu" que solta o card criado pela outra pessoa; conflito falso em vaga não tocada). Mexem em funções pinadas por vários inversos antigos (md5): migration única, com gerador e guardas, depois do Deploy A.
- **Deploy A2 (63º) — LOSS do tecido (+ hierarquia de foto, só site: último parágrafo deste bloco); depois do 62º (Deploy A, NO AR).** Kit PRÓPRIO: `savepoints/deploy-a2-loss-foto/kit/` (nascido do kit FINAL do Deploy A, tag
  `deploy-a-kit`; `ida` aplica a `370000` e a `375000` e depois o SITE; `passo0` exige o Deploy A inteiro em DEPOIS e as duas em ANTES; `volta` = `375000_down` → `370000_down` + site de volta ao 62º, Version ID `5e988d04-c7c4-4d33-b957-47b7d920105e`).
  O `savepoints/deploy-a-2026-12/kit/` NÃO muda: é a referência de volta do 62º. **LOSS do tecido (17/dez):** a compra do Plan. Tecido (necessidade, Resumo, "A comprar", Modo Plano, prévia e "Fazer pedido") e o custo da
  vaga passam a usar **consumo × (1 + loss/100)** — o MESMO loss do card (`modelo_tecidos.loss_percent` ↔ `plan_tecido_materiais.loss_percent`). A vaga ganha o campo "% Loss" em 2ª linha própria (`MaterialBlock`; dono 18/dez: editável TAMBÉM com card, o Salvar grava
  no card; trava só com `readOnly`, junto do consumo; card com CAD: o próximo Salvar do CAD com `loss_percent_cad > 0` prevalece, regra de 03/dez; `clampLoss` 0..100 SÓ no cliente — o servidor não valida, paridade com o card; se o dono exigir, vira `loss_vaga_valida` — ⚠️ o nº `20261231380000` foi ocupado no 64º por `corvo_quem_pode`; usar o próximo livre). **A baixa NÃO muda** (`cad_tecido_variantes.metragem_enviada`;
  `_baixar_estoque_tecido_corte_core` intocada). **Migration `20261231370000_loss_tecido_compra`** (+ `_down`; 1 `CREATE FUNCTION` + 2 `CREATE OR REPLACE`, **SÓ catálogo, QUALQUER hora**: nenhuma trava de tabela, nada em auth/storage/realtime;
  `lock_timeout` 1500 ms, `transaction_timeout` 30 s). **Fonte única da conta de metros (SQL ⇄ TS):** `public._plan_tecido_metros_variante(consumo, loss, grade, mult)` = `coalesce(consumo,0) × (1 + coalesce(loss,0)/100) × coalesce(grade,0) × coalesce(mult,1)`,
  `IMMUTABLE`, sem arredondar, EXECUTE revogado de PUBLIC/anon/authenticated (como `_custo_linha`); espelho `metrosVariante` em `src/lib/plan-tecido/calc.ts`; anti-drift pela fixture `tests/fixtures/loss-tecido-casos.ts`
  (usada pelo unit e pela integração). **`_plan_tecido_nec_variante_core` em 2 RAMOS por vaga (disjuntos):** (a) vaga NÃO cortada — ou cortada SEM nenhuma cor com `metragem_enviada > 0` (decisão do dono, §9: segue pela grade ×
  (1 + perda) até a enviada existir) — pelo helper; (b) vaga CORTADA com alguma cor enviada: ignora o plano e conta a `metragem_enviada` por cor da Explosão, com o artigo REAL da variante, sem perda e sem multiplicador (a enviada já é o
  total; inclui o déficit de corte), e a cor/material da Explosão fora do plano também conta (ex.: a entretela do corte — Ruling 11). **`_plan_tecido_previa_pedido_core`** herda os 2 ramos pela necessidade e ganha: CTEs `cortado` e `cortado_nonsel`
  (o que os cards cortados já baixaram em `estoque_tecido_baixas`; **crédito** = só a baixa cuja fonte a pedida bruta da OC NÃO cobre: item de rolo — salvo rolo cuja OC de origem já está no `oc_link` como própria/`has_card` —, OC fora do
  `oc_link` ou "aplicada pura"; OC própria/`has_card` = crédito 0: a pedida bruta já contém o que saiu, nada 2×); `nonsel_net = greatest(0, nec dos não selecionados − crédito deles)`; `deficit_m` desconta o crédito; `outras_col` nos 2 ramos
  (só exibição); `nec_m` sai com 4 casas SÓ na saída; a `cobertura` ganha 2 chaves ADITIVAS **`cortado_baixado_m`** (tudo que os cortados da seleção baixaram) e **`cortado_credito_m`** (o que entrou no déficit); `estoque_m`, `fisico_m`,
  `recebido_m`, `prev_receb_m`, `reserva_outras_m` e `qtd` (ceil /10 m, /5 kg) INTOCADOS. **md5 ANTES → DEPOIS:** helper (nova) → `05c54db352c3d4551a3bd06f57bfb682`; `_plan_tecido_nec_variante_core`
  `825a4b1b1cca8e3309f10b272fc8c76d` → `0e690be450a59e108ec95f8aacfac862`; `_plan_tecido_previa_pedido_core` `149ccb37cd945baa9665fcb2217ecc51` → `8375b916d7d3eaba46449dca2aae33ab`. **Guardas (idempotente):** o helper ausente ou no DEPOIS;
  nec e prévia no ANTES ou no DEPOIS; outro texto = P0001 `loss370_fn` (nada muda); pós-condição `loss370_pos` (md5, ACL/atributos iguais, 1 assinatura por nome; o texto novo cita `metragem_enviada` e `cortado_credito_m`); o `_down` devolve
  os 2 ANTES e só apaga o helper se nenhuma função de `public` o cita (`loss370_down`). Nenhum dado muda (ida ou volta). **Ordem: `… 340000 → 350000 → 370000 → SITE` (a 360000 está reservada e NÃO existe no repo); no Deploy A2 = `370000 → 375000 → SITE`.
  Volta LIFO: SITE → `375000_down` → `370000_down` → (`350000_down` → … só se o Deploy A também fosse desfeito).** Com a 370000 viva **RECUSAM** (guardas de md5; nada muda) os 4 inversos antigos que pinam a prévia/necessidade:
  `20261117100000_est_reserva_outras_down`, `20261116100000_f3_1_papel_substituto_down`, `20261115100000_f3_resumo_transparencia_down` e `20261025400000_plan_tecido_reprovado_down` — desfaça a 370000 antes; depois dela cada um só
  passa depois do anterior (EST → F3.1 → F3 → R15b; a prévia termina no texto da R11). **Janela:** banco ANTES do site; site VELHO + banco novo por minutos = o "a comprar ao vivo" do site velho subestima (necessidade viva sem perda ×
  `deficit_m` com perda) até recarregar; site NOVO + banco velho é o inverso e NÃO se faz. **Efeito medido (cópia, Ave Rara, RESORT 27, regra §9):** necessidade 97.417,25 → **101.336,34 m (+4,0 %)**; "a comprar" 29.247,66 → **30.667,07 m (+4,9 %)**;
  89 linhas com déficit 0 hoje têm a necessidade subindo e **10** passam a déficit > 0; crédito novo 427,22 m (4 baixas FIFO em rolos fora — e NÃO muda o déficit de nenhuma linha dessa coleção: a pedida das OCs com card já cobre). Exemplos:
  BTCC0541 (loss 5 %, 104 pç, 1,72 m/pç) 178,88 → **187,82 m** (= a reserva); OPVC1596 (cortado) 600 m pela grade → **541,8 m** enviados, crédito 0; OPVC1616 (cortado) enviado 432, crédito 206,22 (rolos fora), o déficit de corte (144) segue "a comprar".
  Custo da vaga e poder de venda do Resumo passam a usar o custo do card (`round2(preço × consumo × (1 + loss/100))` por material). **Telas:** `metrosDaVariante` (a enviada vence a conta do plano, inclusive 0) alimenta `slotMetros`, o Modo Plano
  (`necessidadePorVarianteDaArvore` — a cor OCULTA de card cortado com enviada continua contando, como o servidor e o Resumo), o Resumo/Drawer (`necessidadePorTecido`/`necVivoPorVariante`) e a Demanda por OC (`detalheOc`); `linhaResumoAoVivo` recebe
  `cortado_baixado_m` (`planAberto = max(0, plan − cortado)`; o PLAN exibido segue o bruto); o select do Sheet (`PlanTecidoSheet`) lê `cad(enviado_corte, cad_tecidos(…, cad_tecido_variantes(variante_tecido_id, metragem_enviada)))` e `modelos-reais.ts` soma a
  enviada POR VARIANTE (como o ramo (b)); chip "CORTADO · X m" na cor e hover "já cortado (baixado)". **Quem NÃO muda:** `_estoque_tecido_core` (a reserva já tem a perda; md5 pinado), `_plan_tecido_situacao_ocs_core`, `plan_tecido_vinculos_detalhe`,
  `_plan_tecido_fazer_pedido_core` (recebe `qtd` da prévia), `_e1_card_vinculos_oc`/`_plan_tecido_reescrever_vinculo_oc_core`, `_baixar_estoque_tecido_corte_core`, `_completar_deficit_corte_variante`, `_e1_plano_derivar`/`_e1_card_gravar_do_plano`/
  `_salvar_plan_tecido_core`/`_salvar_plan_tecido_cards_core`, `_replicar_cards_plan_tecido_core`, `consumo_por_oc` (morta), a Explosão planejada (`ficha-cad.ts`; a de TECIDO — a necessária de aviamento/insumo ganha o loss só no 64º, ver "Deploy 64º" › (a)) e `_custo_linha`; Exportar, Dashboard de estoque, Relatório, OTB e Integração/API não leem
  isto. **Residual conhecido (raro, 0 casos na cópia):** OC NÃO própria com `greatest(0, pedida − owner_nec)` menor que a nossa baixa; cor da Explosão fora do plano só aparece na tela depois de recarregar o Sheet (o servidor já conta). **Harness/testes:**
  `tests/integration/loss-helpers.ts` (`lossViva`, `aplicaLoss`, `voltaLossSePreciso`, `md5LossSucessor`, `marcadoresCortadoDo`) e o gancho **`LOSS_TXN=1`** em `db.ts` (como `E1_DERIVA_TXN`; a migration VIVA dentro da txn do teste, só na cópia); `tests/integration/loss-tecido.test.ts`
  (ida/guarda/pós/`_down`/LIFO, exemplos reais, crédito, `nonsel_net`, paridade ao vivo, aditivo); unit: `plan-tecido-loss.test.ts` (inclui o Manual), `plan-tecido-loss-render.test.ts`, `plan-tecido-engine.test.ts`; pinos atualizados:
  `plan-tecido-reprovado`, `plan-tecido-f3-transparencia`, `saldo-item-regra-core`, `plan-tecido-reserva-outras`. Manual: Planejamento › ficha de materiais e Plan. Tecido › necessidade, A comprar, OCs, Modo Plano (campos "perda" e "CORTADO"). Spec:
  `docs/superpowers/specs/2026-12-17-loss-tecido-design.md`.
  **% Loss do Plan. Tecido acompanha no % Loss CAD (dono 18/dez, opção A; `20261231375000_loss_plano_no_cad` + `_down`; 1 `CREATE OR REPLACE` de `_e1_card_gravar_do_plano`, só catálogo; md5 4c5437ef → 90395f38):** o Salvar do Planejamento SEMPRE manda
  o `_cad` e o CAD preenchido devolve consumo/perda ao BOM e ao plano — a perda editada no Plan. Tecido voltava sozinha (226 cards na cópia). Agora o bloco cuja perda MUDOU neste Salvar leva a perda também a `cad_tecidos.loss_percent_cad` (+ `custo_cad`
  por `_custo_linha`), SÓ com o CAD preenchido (consumo OU perda > 0) e card não lançado / não enviado à Explosão / custo não fechado / CAD não enviado ao corte. NÃO toca consumo, folhas nem `metragem_planejada` do CAD, nem perda divergente antiga, nem a ordem das cores.
  Consumo/perda mudados pelo plano viram 1 linha "Editou Tecidos" com autor na Auditoria (o log que falha não derruba o Salvar). Ficha aberta ANTES da mudança leva P0409 (`modelos.rev`). **Custo fechado trava consumo E perda** (tela e servidor). ⚠️ Segue igual:
  o CONSUMO mudado no Plan. Tecido com o CAD preenchido volta ao do CAD no Salvar da ficha (03/dez, o CAD manda). Com a 375000 viva o `20261231176000_down` RECUSA (`e1b8_down`). Testes: `e1-salvar-unico.test.ts` ("LOSS no CAD").
  **Hierarquia de foto (dez/2026; TELA, só site, SEM migration; desenho `docs/superpowers/specs/2026-12-17-foto-hierarquia-design.md`, plano/relatórios `.superpowers/sdd/2026-12-17-foto-hierarquia-plans/`, branch `foto/hierarquia`):**
  a foto que representa o produto nas TELAS e IMPRESSÕES internas = **foto do modelo > croqui > desenho técnico > referência** (CORREÇÃO pedida pelo dono em 16/dez; havia 6 regras diferentes). **Fonte ÚNICA em TS:**
  `src/lib/foto-principal.ts` (`fotoPrincipal`, `fontesDeProduto`, `fontesDaVaga`, `fotosDoModelo`, `espelhoFotoDoModelo`) + o hook `useFotoUrl` (`src/hooks/useFotoUrl.ts`). Os componentes compartilhados (`ModeloResumoFoto`, `ModeloThumb`,
  `ModeloFotoHoverRow`, `ModeloResumoLinhaMobile`, `EtapaPlCard`) recebem `fonte: FonteFoto` (objeto com as 4 colunas = aplica a hierarquia; string = caminho já escolhido por um helper; `null` = sem foto) e resolvem tudo por dentro — **tela nova NÃO monta a
  ordem à mão**; todo SELECT que alimenta uma foto pede as 4 colunas (`fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia`; a sequência `subcategoria2_id, status_planejamento, fotos_modelo` segue proibida pelo `produto-grade-toggle`). Vazio, só espaços, nulo
  ou tipo torto pulam; nas listas vale a 1ª foto NÃO vazia. **Exceções (desenho §3.6, fechadas):** (i) foto por COR (Armário, `FotoPorCorSecao`) = a da cor; sem ela, a capa pela hierarquia (a miniatura da Foto por cor assina por `useFotoUrl`, T5-M2); (ii) Produto Acabado/Importado =
  `foto_url` do PRÓPRIO produto > hierarquia do card espelho (`fontesDeProduto`; `foto_url` legada no bucket antigo `produto-acabado/`/`produto-importado/` conta como ausente), igual em card, picker e OC — a OC de PA passou a preferir a foto própria; (iii) PDF = a imagem-irmã
  `<pdf>.jpg` (`useFotoUrl`/`ModeloPhotoPrint`), **irmã ausente = ícone/placeholder, NUNCA cai para a próxima fonte**, sem `<iframe>`; (iv) a OC de Produto Importado e o picker assinam no bucket `modelos` (antes `oc-tecido`, errado: o card sobe em `modelos`); (v) **Integração/API/Gerar JSON/Exportar =
  SÓ `fotos_modelo`** (decisão A do dono, 17/dez; é a foto da loja virtual; a tela do Exportar nem oferece coluna de foto). Não é exceção, é regra da impressão (§3.3): a Ficha Técnica imprime TODAS as `fotos_modelo` quando há, senão UMA pela hierarquia. **Decisão A = sem migration:** as 4 funções SQL
  seguem como estão (`_plan_tecido_arvore_core.thumb_path` vira só fallback — o TS usa o thumb do seed vivo; `_plan_tecido_modelos_da_oc_core`, `armario_variantes_disponiveis` e `_peca_teste_quadro_core.fotos_fontes` não mudam). **Residual aceito (0 miniaturas mudam hoje):** o
  diálogo "OC vinculada" do Plan. Tecido e a foto de reserva por cor do painel "Variantes disponíveis" do Armário seguem modelo > desenho > croqui (SQL); o Markup avançado usa `fotoPrincipal` SEM a referência (a RPC `_markup_matriz_core` não devolve `fotos_referencia`);
  `fotos_fontes` da peça-teste não tem leitor. Se o dono trocar para a opção B: migration de catálogo `foto_hierarquia_sql` (o nº `20261231380000` já é da `corvo_quem_pode` do 64º: usar o próximo livre) (cascata de pinos de md5 + kit + Passo 0) e a validação opcional do LOSS passa a `390000`. **Anti-drift:**
  `tests/unit/foto-hierarquia-antidrift.test.ts` varre `src/**/*.{ts,tsx}` (LITERAIS + GRAFIAS por regex, 2 camadas) e falha se uma tela escolher foto à mão fora de `foto-principal.ts` e da LISTA BRANCA (`src/lib/integracao/`, `src/components/integracao/`, `src/lib/import/`,
  `src/components/exportar/`, `src/lib/exportar/` e os escritores de anexo); `PENDENTES = []` — exceção nova = justificar por escrito no teste. **Manual:** Planejamento › Anexos (verbete "Qual foto aparece para o produto"), Plan. Tecido, Armário, Produto Acabado/Importado,
  OCs de PA/PI e Integração (teste `tests/unit/manual-foto-hierarquia.test.ts`). **Mudança visível:** o card do Planejamento/Desenvolvimento, o cabeçalho do Sheet e a Foto por cor passaram de "modelo > desenho > croqui" para "modelo > croqui > desenho > referência".
  **Deploy:** só SITE (nenhuma migration; nada no Passo 0, nada na ordem da ida/volta; a volta é a volta do site do kit). **Backlog (nada disto está feito):** T4-M1 (PI legado sem espelho vira placeholder na OC de PI — depende de contagem em produção); T5-M3..M5; mover os objetos legados de `produto-acabado/`/`produto-importado/` para o bucket `modelos`. T5-M1 FEITO na T6b (17/dez): o backfill cobre croqui, desenho técnico e referência, e o upload novo dessas fontes já gera a irmã.
- **Deploy 64º — LOSS de aviamento/insumo + LOSS padrão da loja + LACRADO que trava a grade + CORVO (2 fases) + faxina das 20 falhas; EM CONSTRUÇÃO — AINDA NÃO PUBLICADO; depois do 63º (NO AR).** Pasta de integração `deploy-64` (branch `deploy-64/integra`); o kit de
  deploy está em `savepoints/deploy-64-loss-lacrado-corvo/` (em construção). **13 migrations `20261231…`:** `380000_corvo_quem_pode`, `400000_loss_padrao_config`, `410000_loss_padrao_insumos`, `420000_explosao_conferencia`, `430000_explosao_gravadores`,
  `440000_loss_estoque_aviamento`, `450000_explosao_semente_vazia_liga`, `460000_corvo_transicoes`, `469000_lacrado_permissao`, `470000_lacrado_colunas_rpcs`, `480000_lacrado_trava_grade`, `500000_lacrado_status_exportar_relatorio`, `510000_lacrado_trava_pedido_oc`. O
  CABEÇALHO de cada uma é a fonte de guardas, md5 e volta (inversos em `supabase/rollback/`; consultas do Passo 0 em `supabase/consultas/lossg_*.sql`).
  **Ordem da ida: `380000 → 400000 → 410000 → 420000 → 430000 → 440000 → 460000 → 469000 → 470000 → 480000 → 500000 → 510000 → SITE → 450000`** (banco ANTES do site; a `450000` é SEMPRE a última, DEPOIS do site). **Volta: `450000_down → SITE → 510000_down → 500000_down
  → 480000_down → 470000_down → 469000_down → 460000_down → 440000_down → 430000_down → 420000_down → 410000_down → 400000_down → 380000_down`**; os `_down_drop` são opcionais, vêm DEPOIS e também em LIFO: `510000 → 480000 → 470000 → 460000 → 420000 → 400000`. **Só
  catálogo (qualquer hora):** 380000, 410000, 420000, 430000, 440000, 450000, 469000, 500000. **Travam tabela (horário calmo; `lock_timeout` 1500 ms, 3 tentativas; 55P03/40P01 = nada mudou, é só rodar de novo):** 400000 e 460000 (`tenant_config`, AccessExclusive por
  ms), 470000 (`modelos`, AccessExclusive), 480000 (SHARE ROW EXCLUSIVE em `modelos` e `modelo_grades`), 510000 (SHARE ROW EXCLUSIVE nas 6 tabelas de OC/produto; o `DROP TRIGGER` do `_down_drop` dela pega ACCESS EXCLUSIVE nelas e em 23 tabelas de auth/storage/realtime,
  só em horário calmo — o FREIO `_down` basta para liberar a pedida).
  **Dependências (as guardas recusam e nada muda):** 410000 exige a 400000; 430000 exige a 420000 (md5 exato dos helpers); 440000 usa `_plan_tecido_metros_variante` (370000); 460000 mexe sobre o texto da 400000; 470000 exige a 469000; 480000 a 470000; 510000 a
  470000+480000; **450000 exige a 420000 + a 430000 FECHADA (5 funções por md5 exato; versão final = commit `c68132c4`, `_salvar_cad_completo_core` `bfdc3724` — as 2 versões anteriores da 430000 NÃO servem) + a 440000 (conferida pelo que a função FAZ)**; 380000 não
  depende de nada e a 500000 só lê `lacrado` do 60º. 410000 e 440000 aceitam DOIS textos ANTES por função (cópia local e produção oficial); o Passo 0 TEM de conferir, só leitura, que o vivo em produção é um deles (o conteúdo do kit está em construção). **`_down` ANTIGOS que passam a RECUSAR com a frente viva (só o
  que os cabeçalhos afirmam):** com a 400000, os 3 da Reforma do Direcionamento (`20261224100000`, `…120000`, `…130000`); com a 460000, o `_down` e o `_down_drop` da 400000 e os mesmos 3; com a 430000, `20261231176000_down` e `20261221150000_down`; com a 440000,
  `20261103199200_down` e reaplicar a `20261103199300`; com a 500000, `20261230110000_down`; com a 469000, reaplicar `20261221100000`/`20261221160000`; com a chave da 450000 LIGADA, `420000_down`, `430000_down` e `440000_down`. **Confirmação dos `_down`/`_down_drop` que
  pedem `app.confirmo_…='sim'`:** a guarda lê `current_setting` e o arquivo tem o PRÓPRIO `BEGIN`, então `SET LOCAL` antes dele NÃO vale — use `psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_…='sim'" -f <arquivo>` (SET de SESSÃO). ⚠️ Os cabeçalhos/mensagens de
  `400000_down_drop`, `420000_down_drop` e `470000_down_drop` ainda dizem `SET LOCAL`: está errado, vale esta regra.
  **(a) LOSS de aviamento/insumo + LOSS padrão (400000–450000; spec `docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md`, decisões do dono de 18/dez).** Para o usuário: a "Qtd necessária" de aviamento e de insumo (Explosão e fichas) passa a ser `consumo
  × peças × (1 + loss/100)`; a Config da Loja ganha o "% Loss padrão" (só linha NOVA); "a separar"/"a enviar" da Explosão NASCE VAZIO, vazio BLOQUEIA o envio ao corte, e o botão "Usar planejada" (por linha e "em tudo"; copia a necessária COM loss, 2 casas; tecido não
  muda) é o jeito de preencher. **Invariantes:** (1) **vazio = ninguém conferiu; 0 = conferi e não vai** (NULL em `cad_aviamentos.quantidade_separar`/`cad_etiquetas.quantidade_enviar`): nunca converter vazio em 0 (`src/lib/loss-padrao.ts`
  `lossPadraoDeTexto`/`textoDoLossPadrao`; `src/lib/explosao-conferencia.ts`). `salvar_explosao(_enviar:=true)` e `baixar_estoque_tecido_corte` chamam `_explosao_exige_conferencia` ANTES da baixa e recusam com P0001 `explosao_sem_conferencia: aviamentos=N insumos=M` (a
  tela lista as linhas; `PREFIXO_EXPLOSAO_SEM_CONFERENCIA`, `erro-mensagem.ts`); CAD já enviado + Salvar sem enviar NÃO troca número por vazio (`explosao_esvaziar_enviado`); aba velha (item sem `fmt`) = `explosao_versao_antiga`; a Auditoria ganha a entidade `Explosao`
  (`_explosao_foto`; se a foto falhar, o Salvar segue sem o evento). (2) **A chave `_explosao_semente_vazia()` nasce `false` (420000) e SÓ a 450000 a liga (`true`), depois do site**; desligada = comportamento de hoje (cards pré-preenchidos); site novo com banco sem
  420000/430000/440000 é PROIBIDO, e a 450000 antes do site entregaria cards vazios à tela velha, que os mostra pré-preenchidos. Cards já na Explosão ficam como estão (sem backfill); pós-deploy, um card novo na loja de teste TEM de chegar vazio (plano em cache).
  (3) **As colunas gravadas seguem BASE, sem loss** (`quantidade_enviar` do aviamento, `quantidade_planejada` do insumo): o loss entra na LEITURA; o custo (`_custo_linha`, inv. 15) NÃO muda; peça teste sem loss. **Fonte única SQL ⇄ TS:**
  `_plan_tecido_metros_variante(consumo, loss, peças, 1)` (370000) ⇄ `src/lib/loss-qtd.ts` (`qtdComLoss`, `fatorPorPar`, `mapaFatorPorPar`, `planejadaAviamento`/`planejadaInsumo`, `lossInicial`; fixture `tests/fixtures/loss-qtd-casos.ts`) — mexer na conta = os dois
  lados. Nas fichas o fator do par é `Σ(consumo_i×(1+loss_i/100))/Σconsumo_i` (Σconsumo=0 → `1+maior loss/100`); linha sem par no BOM = fator 1; leitura do BOM que falha = "—" + `falhaCarga`, NUNCA "sem loss" calado; insumo por tamanho sem chave e com total conferido
  REPARTE o total pela base do tamanho (`enviarInsumoPorTamanhoFicha`/`aEnviarInsumoPorTamanho`); a ficha sai em BRANCO onde ninguém conferiu. **Telas:** `src/components/producao/explosao/` (`ExplosaoDetail`, `ExplosaoAviamentosSection` — agrupa linha a linha,
  `agruparAviamentosExplosao` —, `ExplosaoInsumosSection`, `BotoesUsarPlanejada`).
  (4) **% Loss padrão (400000 + 410000):** `tenant_config.loss_padrao numeric(5,2)` NULL + CHECK 0..100 (`salvar_config_loja` md5 `b8a42330…` → `163068aa…`; entra no CAS por coluna); **NULL = sem padrão (a linha nasce 0); 0 = padrão zero EXPLÍCITO**; só linha NOVA usa o
  padrão — cópias (replicar, Duplicar, Importar de modelo, `_e1_plano_derivar`) mantêm o loss da origem e "Aplicar tecido em massa" mantém o da linha que já tinha material. Nasce em vários pontos (Plan. Tecido `ModelCard`/`PlanTecidoSheet`, `useFichaBom` aviamento/insumo "+
  linha", `TecidosBomSecao`, `blocosTecidosIniciais`, `src/lib/insumos-iniciais.ts`, "+ insumo" do `PlanejamentoDetail`) por `src/hooks/useLossPadrao.ts` (queryKey `["tenant_config","loss_padrao",tenantId]`; o "+ Novo" nunca vira 0 calado enquanto o padrão carrega — o
  Salvar fica travado, P-57). Card `LossPadraoCard` (Config da Loja › Planejamento, ao lado do `InsumosPadraoCard`; `data-colab-path="cfg:loss_padrao"`; NÃO usa `NumberInput`, que devolve vazio como 0). 410000: `_insumos_padrao_aplicar` e `salvar_insumos_iniciais` leem
  `loss_percent` AUSENTE ou JSON null como o padrão da loja (antes null = 0); o número informado vale como veio. `COLUNAS_PAGINA` (`config-loja-colab.ts`) passa a 30 colunas (`tests/unit/config-loja-colab.test.ts`). O `_down_drop` da 400000 apaga a coluna e exige
  `app.confirmo_apagar_loss_padrao='sim'` (regra de confirmação acima); o `_down` só devolve o texto de antes e a coluna FICA inerte.
  (5) **430000 (5 `CREATE OR REPLACE`, TUDO atrás da chave; chave desligada = comportamento de hoje):** `_salvar_cad_completo_core`, `_enviar_modelo_para_cad_core`, `_receber_item_oc_p_acabado_core`, `_receber_item_oc_importado_core` e `_receber_oc_p_acabado_core` (esta
  é código MORTO: `raise 'versao_antiga'`). Com a chave ligada os gravadores travam a linha do `cad` (`FOR UPDATE`) ANTES da foto e fotografam a conferência POR PAR (insumo×cor; aviamento×variante) para devolvê-la no INSERT. **Linha repetida do mesmo material na mesma
  cor (vale para aviamento E insumo):** (a) mesmo nº de linhas: casa primeiro pela linha de consumo igual, depois as sobras por posição (consumo, ordem); linha não conferida continua vazia; (b) nº de linhas mudou e CAD NÃO cortado: as linhas do par ficam VAZIAS (o
  portão cobra de novo) e o que saiu vai à Auditoria; (c) nº mudou e CAD JÁ cortado: o total conferido (só o conferido) vai à 1ª linha, as outras ficam 0 e a Auditoria registra a junção; nada conferido = tudo vazio; par novo = vazio. `_enviar_modelo_para_cad_core`: CAD
  novo nasce NULL; CAD existente com card ainda não enviado e CAD não cortado tem as colunas esvaziadas (o número, inclusive 0, vai à Auditoria); reenvio e CAD cortado: nada muda. `_baixar_estoque_tecido_corte_core` NÃO muda.
  `salvar_explosao_aviamento_separar`/`salvar_explosao_etiqueta_enviar` PERDEM o EXECUTE de PUBLIC/anon/authenticated (420000; nenhuma tela as chama — a tela usa `salvar_explosao`).
  (6) **Estoque (440000, 3 funções):** a baixa de AVIAMENTO passa a contar SÓ o número informado — `SUM(COALESCE(quantidade_separar,0))`, antes `COALESCE(NULLIF(quantidade_separar,0), quantidade_enviar, 0)` (o 0 caía na planejada) — e a reserva do modelo conta COM perda
  (`_plan_tecido_metros_variante(consumo, loss_percent, grade, 1)`) em `_estoque_aviamento_core`; `_estoque_extrato_aviamento_core` e `fn_estoque_mov_log` mudam JUNTO (repino do extrato: `_estoque_tecido_core f0090afb`, `_estoque_aviamento_core aaa258d9`,
  `_estoque_etiqueta_core de6eeb18`; anti-drift `tests/integration/urg-a3-extrato.test.ts`). Efeito esperado: mesmo aviamento+cor em 2 linhas (total na 1ª, 0 na 2ª) baixava 22 e passa a baixar 16. **Guarda de dados `lossg_baixa_mudaria` (P0001, nada muda) + Passo 0
  `lossg_passo0.sql` (rodar DIAS ANTES e de novo logo depois da ida): PARE se `baixa_mudaria > 0`, `nulos_em_cad_cortado > 0` ou `baixa_antiga <> baixa_nova`;** a saída (a) do dono é `lossg_manter_estoque.sql` (UPDATE comentado; só com OK do dono, na MESMA janela,
  imediatamente antes da 440000). Lojas que usam a condição de kanban `separar_enviar_preenchido` (lê "a separar/a enviar" > 0) precisam de aviso. **Volta:** o `440000_down` recusa se a chave está LIGADA, se outra frente redefiniu as funções ou se a volta mudaria a
  baixa de CAD cortado (confirma com `psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_baixa_voltar_440000='sim'" -f <arquivo>`); o `450000_down` PARA (P0001 `lossg450_down`, nada muda) no mesmo caso e só segue com `app.confirmo_baixa_voltar_450000`; guarde antes a lista de
  `lossg_conferidos_antes_da_volta.sql` — depois da volta, um Salvar do Sheet/recebimento troca o número conferido pelo planejado (em CAD cortado o estoque muda).
  **(b) LACRADO — botão Fechar/Reabrir que TRAVA a grade (469000, 470000, 480000, 500000, 510000; spec `docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md`).** Para o usuário: o Select Não/Sim vira o botão Fechar/Reabrir (`LacradoBotao.tsx`), com a
  permissão própria "Fechar/reabrir lacrado" (`criacao_planejamento:fechar_lacrado`: o admin da loja NÃO fura, o super admin sim; só quem tem EDITAR a própria chave (ou o super admin) a concede, pelas telas de permissão — SEM backfill: ninguém a recebe sozinho no deploy); o card fechado aparece como "Lacrado" e a grade PLANEJADA fica travada em todas as portas
  (Sheet, Plan. Tecido, Produto Acabado/Importado, importação, edição em massa, CAD/Explosão), enquanto a grade REAL segue livre (CQ, PCP/Serviços, Direcionamento, recebimento, corte). **Invariantes:** (1) **a verdade é `modelos.lacrado`**; o "Lacrado" é STATUS EXIBIDO
  (`status_planejamento` NÃO ganha 5º valor; reprovado vence; espelho TS `statusExibido` em `src/lib/status-planejamento.ts`). (2) **Só as 2 RPCs mexem no lacre:** `fechar_lacrado(_modelo_id,_rev_base)`/`reabrir_lacrado(_modelo_id)` (wrapper + `_core` DEFINER; login →
  módulo Criação → página Planejamento → chave via `_pode_editar_preco`; a 469000 põe a chave na delegação "não dá o que não tem"); o gatilho `trg_aab_lacrado_so_rpc` recusa 42501 `lacrado_so_por_rpc` mudar `lacrado`/`lacrado_em`/`lacrado_por_nome` por outro caminho com
  JWT (o cabeçalho do `salvar_card_planejamento` com `lacrado` IGUAL ao gravado passa). Fechar recusa P0409 `conflito_versao: modelo`, P0001 `lacrado_reprovado`/`lacrado_sem_grade`; reabrir não mexe em `status_planejamento`; lacrado ANTIGO fica sem nome/data e aparece
  "Fechado"; Duplicar/nova versão/replicar nascem abertos. (3) **Ordem de travas (anti-deadlock): advisory do CARD → advisory do CAD → `modelos FOR UPDATE`** nas RPCs; na MIGRATION 480000, **`modelos` (gatilho `trg_aab_lacrado_card_excluir`) ANTES de `modelo_grades`
  (`trg_aab_lacrado_grade`)** — função/migration nova que mexa nos dois segue a mesma ordem.
  (4) **`modelo_grades` BEFORE I/U/D** (`fn_lacrado_grade`; `_lacrado_card(uuid)` falha fechado): compara só as PEÇAS (`_lacrado_grade_canon`); 42501 `lacrado_grade_travada`, DETAIL = nome de quem lacrou; linha sem peça não é grade; cor SEM grade pode sair. `cad_grades`
  NÃO ganha gatilho (opção B: é cópia do card/OC; comparar quebraria o recebimento). Fato medido: desde a S3c `authenticated`/`anon` não têm INSERT/UPDATE/DELETE em `modelo_grades`/`cad_grades` (anti-drift de privilégio em `lacrado-trava.test.ts`; a 510000 recusa se
  voltarem a gravar nas 6 tabelas dela). **Produto fechado NÃO se exclui sem reabrir:** `fn_lacrado_card_excluir` (BEFORE DELETE em `modelos`, 42501 `lacrado_card_excluir`) vale para TODO card lacrado, super admin também; sem JWT passa (o wipe de
  `reset_loja`/`excluir_loja` roda em `session_replication_role=replica`); em lote, 1 lacrado recusa o comando inteiro; a spec NÃO fala de exclusão (ruling I1 — AVISAR O DONO); o produto COMPRADO de card lacrado também NÃO se exclui pela tela dele, nem sem OC (510000, item D: `fn_lacrado_produto_excluir`, BEFORE DELETE em `produtos_acabados`/`produtos_importados`, mesmo 42501 `lacrado_card_excluir` com DETAIL = quem lacrou e HINT = o produto, lê o card por `_lacrado_card`/FOR KEY SHARE; sem JWT passa; reaberto volta a excluir; o `_down` o deixa passa-direto `RETURN OLD`; o cruzamento renomear o card × excluir o produto pode dar 40P01 num dos dois, como já dava pelo FOR SHARE da Integração); a tela decide por
  `src/lib/lacrado-excluir.ts` (`motivoExcluirTravado`: só leitura vence, depois a Integração, depois o lacre). (5) **A OC do comprado trava SÓ a PEDIDA e a quantidade (510000):** nos itens `ocs_p_acabado_itens`/`ocs_importado_itens` (`trg_aab_lacrado_pedido`), mudar as peças pedidas ou `qtd_total`, ou
  sair do produto = 42501 `lacrado_pedido_travado`; entrar (INSERT/troca) com pedida DIFERENTE da grade lacrada do card = P0001 `lacrado_pedido_difere` ("Fazer pedido"/"Adicionar produto"/vincular entram quando o pedido nasce igual à grade e `qtd_total` = soma);
  recebida, defeito, status, valores, desconto, NF etc. ficam LIVRES (`estruturaVoltaAoServidor` em `src/lib/lacrado-oc.ts`: item recebido tem cor/peso/proporção livres na tela e o banco só trava pedida/qtd). No produto (`produtos_acabados`/`produtos_importados`) travam
  `qtd_total`, o canon de `grade_proporcao` e soltar/trocar `modelo_id` (`lacrado_grade_travada`); nas variantes, a quantidade por cor é conferida no COMMIT por CONSTRAINT TRIGGER (`trg_zy_lacrado_var_depois`; cor/peso neutros). **Ficam de fora (D11):** trocar só a cor
  mantendo as quantidades; item avulso/produto sem card; pedido que já era diferente da grade na hora do lacre (congela).
  (6) **500000 (só catálogo):** `_exportar_produtos_core` (`894a1594` → `7f0f4c48`; chave reservada `'_lacrado': true` no meta do produto fechado; a coluna Sim/Não `lacrado` não muda) e `_relatorio_dim_sql` (`aee3188d` → `e9b91b8f`: no eixo `etapa_planejamento` a CHAVE
  CRUA vira `reprovado`/`lacrado`, então o lacrado deixa de contar em "Em desenvolvimento"/"Aprovado" ali); anti-drift `tests/integration/lacrado-status.test.ts`. Produto já marcado "Sim" em produção passa a ter a grade travada e OCs em aberto com produto lacrado travam
  o pedido (contar no Passo 0; sem autor/hora retroativos — aparece "Fechado" sem nome). **Volta do Lacrado:** `480000_down` = FREIO (as funções viram passa-direto, SEM trava de tabela); `470000_down` apaga as 4 RPCs e neutraliza o gatilho (colunas e valores FICAM);
  `469000_down` recusa enquanto `fechar_lacrado`/`reabrir_lacrado` existirem. O FREIO e o `_down_drop` da 510000 TÊM de rodar ANTES do `_down_drop` da 470000 — sem o FREIO, a trava do pedido segue viva sem as RPCs de reabrir, e o `_down` da 470000 NÃO enxerga
  `fn_lacrado_oc_item` (só a ordem LIFO protege); o `_down_drop` da 480000 vem DEPOIS do drop da 510000 e recusa enquanto outra função citar `_lacrado_card`; o da 470000 só pede `app.confirmo_apagar_lacrado_autor` se houver autor/data gravados. Telas/libs:
  `src/lib/lacrado.ts`, `lacrado-oc.ts`, `lacrado-telas.ts`, `useLacrado.ts`, `useGradeLacradaQueChega.ts` (Plan. Tecido); Manual: `manual-lacrado-trava-grade.test.ts`.
  **(c) CORVO — mascote do Sheet, em 2 fases (380000 e 460000; spec `docs/superpowers/specs/2026-12-17-mascote-corvo-design.md`).** Para o usuário: um corvo do Sheet do Planejamento/Desenvolvimento — no computador (≥ 640 px) na ÁREA ESCURA à esquerda da ficha (fora da borda, `lugar="fora"`; dentro do DOM do Sheet, que é modal), no celular (< 640 px) no fluxo do cabeçalho, abaixo da foto (`lugar="cabecalho"`); a troca segue o corte `sm` do Sheet via `useMediaQuery("(min-width: 40rem)")`, UM mascote por vez —, só com card existente e não lançado (o
  Dialog de card novo não tem): fala sozinho 1× ao abrir e depois de um Salvar SÓ se o nº de faltas mudou (nunca enquanto digita, nunca abre a janela sozinho); o clique abre "Precisa de ajuda?" com o que falta para o próximo passo; clicar no item voa até o campo, abre a
  seção e põe um anel âmbar ~3 s (`data-corvo-alvo`; alvos em `src/lib/corvo/alvos.ts`); sem permissão no item, diz quem tem (até 3 nomes, nunca e-mail/id, super admin não é listado); "Silenciar" é por usuário (`user_ui_prefs` via `useUserPref("ui","corvo")`). **Fase
  1** = mascote (`src/components/planejamento/planejamento-detail/corvo/`; libs `src/lib/corvo/{alvos,destinos,fala,permissao,prefs}.ts`; banco 380000: `_corvo_mapa_permissao()` + `corvo_quem_pode(uuid,text[])`, só catálogo, sem dado). **Fase 2** = Config da Loja ›
  "Depois desta coluna, pode ir para…" (460000: `tenant_config.kanban_transicoes` e `revenda_kanban_transicoes` jsonb NOT NULL DEFAULT `{}` + CHECK objeto; `salvar_config_loja` `163068aa…` → `75dc8381…`, limites ≤60 colunas, ≤60 destinos, texto ≤80, `__proto__`
  recusado, CAS por coluna `P0409 conflito_versao: config_loja`; `transicoes.ts`/`transicoes-tela.ts`). **Invariantes:** o corvo só ORIENTA — NENHUM requisito é recalculado (usa `faltandoPara`/`destinoDrop`/`entradaParaDerivacao` de `kanban-auto.ts` com a chave ligada e
  `podeEntrarHoje` de `etapa-kanban.ts` desligada) e o "pode ir para" NÃO trava arraste nem "Mover para…"; as 2 colunas FICAM FORA do motor do kanban (`c_kanban`, WHEN de `trg_kanban_config`) e `reset_loja`/`_wipe_tenant_core` NÃO mudam; loja sem configuração (ou lista
  que fica vazia após o filtro) = regra padrão da Fase 1; a fala é pura (`falaDoCorvo`), camada separada para o futuro Claude no sistema. **Anti-drift de permissão em 3 lados:** `ehPaginaSemBypassAdmin` (`useAuth.tsx`) ⇄ `PAGINAS_SEM_BYPASS_ADMIN`
  (`src/lib/corvo/permissao.ts`) ⇄ `v_sem_bypass` da 380000 — chave nova sem bypass de admin (como `fechar_lacrado`) = mexer nos 3 e regerar a 380000. **Ligação ao Sheet:** `useCorvo.ts` (hook único) + `PlanejamentoDetail.tsx`/`useFichaKanban.ts`; o corvo
  NUNCA grava, move o card, marca "não salvo" nem prende o foco. Ativo com `isEdit && semeado` e, só para quem VÊ o Desenvolvimento, ficha carregada; quem não vê também tem corvo (por ITEM, §5.5), sem nada deduzido de lista vazia. Conferindo ou com erro ele DIZ isso, nunca
  "nada pendente". O item "reabrir o Lacrado" exige `criacao_planejamento:fechar_lacrado` (a mesma do botão; só no site, fora do mapa da RPC). Testes: `corvo-*.test.ts` (o `corvo-use-corvo-efeitos` monta o hook com relógio falso) e `manual-corvo.test.ts`.
  **(d) Faxina das 20 falhas ANTIGAS da suíte unit** (merge `a6b62b3a`, sem migration): 2 correções de fonte (`MarkupProdutos.tsx` passa a usar o `brl()` central; `MaterialBlock.tsx` — os avisos da cor voltam com acento) e 5 testes atualizados (`armario-montagem`,
  `insumos-padrao`, `integracao-tela-fonte`, `modularidade-f2-puras`, `plan-tecido-distribuicao-fonte`). **Harness/testes do 64º:** ganchos `LOSSG_TXN=1` (`lossg-helpers.ts`: `aplicaLossg(c, ate?)` aplica 400000…450000 que existam, a 450000 SÓ por
  `aplicaLossg(c,"450000")`; `voltaLossgSePreciso`), `CORVO2_TXN=1` (`corvo2-helpers.ts`) e `LACRADO_TXN=1|470000` (`lacrado-helpers.ts`: `aplicaLacrado`, `md5LacradoSucessor`); integração `loss-geral*`, `explosao-*`, `corvo-quem-pode`, `corvo-transicoes`, `lacrado-*`
  (`lacrado-corrida.test.ts` exige o DDL aplicado); Manual `manual-loss-geral.test.ts`.
- **Deploy B — baixa ao salvar a Explosão de produto JÁ enviado ao PCP (migration `20261231700000_explosao_baixa_ao_salvar`; EM CONSTRUÇÃO — AINDA NÃO PUBLICADO; banco em `deploy-b`, tela na branch `deploy-b/tela-baixa`; spec/plano `docs/superpowers/{specs,plans}/2026-12-18-baixa-salvar-explosao-enviada*`; kit de deploy e Passo 0 desta frente AINDA NÃO FEITOS — saem junto com a Auditoria).**
  **Regra (5 funções trocadas — `salvar_explosao`, `baixar_estoque_tecido_corte`, as 3 estreitas `salvar_explosao_metragem/_aviamento_separar/_etiqueta_enviar` — e 5 novas; só catálogo):** em CAD `enviado_corte`, `salvar_explosao(…, _enviar:=false)` com mudança que mexe no estoque é RECUSADO (P0001 `explosao_muda_baixa`; a tela traduz em "…Salve de novo para confirmar"); **`_enviar:=true` é a CONFIRMAÇÃO (`_enviar`):** salva, exige a conferência do 64º (`explosao_sem_conferencia`), refaz a baixa de TECIDO em TODO Salvar confirmado, mesmo que só aviamento ou insumo tenha mudado, pelo mesmo `_baixar_estoque_tecido_corte_core` do Reenviar (apaga e refaz — vínculo com a OC e depois FIFO — em `estoque_tecido_baixas` do CAD: refaz, NÃO soma) e grava UM registro CRÍTICO na MESMA transação (`_explosao_baixa_registrar`; verbos `alterou_baixa`/`refez_baixa`; formato no cabeçalho da migration e em `ROTULO_VERBO_BAIXA`); registro que falha desfaz tudo (`auditoria_obrigatoria`). Aviamento e insumo NÃO têm ledger (a baixa é lida ao vivo do CAD, 440000): para eles a confirmação + o registro é o que muda. Em produto enviado o evento "Editou Explosão" do 64º NÃO sai (o registro novo o substitui); produto não enviado = igual a antes.
  **Recusas (P0001, ASCII, traduzidas em `erro-mensagem.ts`):** `explosao_muda_baixa`; `explosao_rev_obrigatoria` (produto enviado sem `_rev_base`); `explosao_use_salvar` (as 3 estreitas RECUSAM produto enviado: salvar pela tela da Explosão; produto não enviado segue como no 64º). **Trava do `cad` / ordem de travas (anti-deadlock):** advisory `corte_tenant:<loja>` (produto enviado OU `_enviar`) → linha do `cad` (`_explosao_check_rev`; com `_rev_base` NULL ela ganha `FOR UPDATE`); `baixar_estoque_tecido_corte` segue a mesma ordem; NUNCA pedir a chave advisory segurando a linha do `cad` (dá 40P01 com o Reverter) — função/migration nova que mexa nos dois segue a ordem. **Vazio × 0:** em aviamento/insumo vazio ≠ 0 (invariante do 64º; `explosao_esvaziar_enviado` intacto); na METRAGEM do tecido vazio vale 0 (`coalesce(metragem_enviada,0)`): vazio → 0 não é mudança e 0 → 5 aparece "de 0 m para 5 m".
  **Aviso "Baixa diferente da metragem":** RPC de leitura `explosao_baixa_divergencias()` (portão de módulo e de ver a página; EXECUTE só authenticated/service_role) compara, por cor de produto enviado, a metragem `enviada` com `baixada` + `falta` e acusa quando a diferença é ≥ 0,01 m; produtos antigos podem tê-lo; **esta diferença NÃO é corrigida sozinha** (o banco completa a falta quando o tecido chega, `20261025300000`) — o "Reenviar para PCP" (botão da faixa do produto) refaz a baixa e fica registrado; `variante` sai como rótulo legível (cor repetida ganha " (2)"). **Testes:** fixture `tests/fixtures/explosao-baixa-casos.ts`; `tests/unit/explosao-baixa*.test.ts`; Manual `manual-baixa-salvar-explosao.test.ts` (o Manual não tem página da Auditoria: o registro está descrito na da Explosão até a Auditoria trazer a dela). **NÃO foi construído** o aviso "o saldo não cobre" ANTES de confirmar: a falta só aparece depois de salvar ("Salvo, mas faltou estoque").
  **Ida/volta (só catálogo, qualquer hora, idempotente; banco ANTES do site):** `64º NO AR (inclusive a 450000) → migrations da Auditoria (a 700000 exige no mínimo até a 620000; a lista inteira é a do kit da Auditoria) → 700000 → SITE`. A 700000 recusa sem a Auditoria viva (`bxe_dep_auditoria`) e sem os helpers da 420000 (`bxe_dep_loss`); e a `450000` (`lossg450_dep`) só liga com `salvar_explosao`/`baixar_estoque_tecido_corte` no texto da 420000 (md5 `d7849ee9…`/`479cdb6b…`) — com a 700000 viva ela RECUSA, então a 450000 vai ANTES. Site novo com banco antigo é PROIBIDO; entre o banco e o site, só aba velha que salva mudança de quantidade em produto enviado recebe "recarregue a página" (texto cru; recarregar só adianta depois que o site novo subir) e nada é salvo. **Volta LIFO:** SITE (volta ao site do 64º) → `700000_down` (devolve o texto das 5 funções e a ACL; as 5 novas FICAM inertes; baixas refeitas e registros FICAM) → opcional `700000_down_drop` (apaga as 5; TEM de vir ANTES do `610000_down_drop` da Auditoria, que recusa `audg610x_em_uso` enquanto a `_explosao_baixa_registrar` existir) → `_down` da Auditoria → `_down` do 64º, na ordem da volta do próprio 64º (acima; ela começa em `450000_down` e tem o SITE que volta ao 63º); dos inversos do 64º só o `420000_down` enxerga a 700000 (guarda `lossg420_down`: recusa com "texto inesperado" se ela ainda estiver viva); o `430000_down` guarda outras 5 funções.

## O que NÃO fazer

- Não esquecer de aplicar a migration na cópia local (teste) e de colocá-la no kit de deploy
  (produção só pelo kit, com liberação do dono — regra 1). Nunca usar `/tmp/dburl.txt`.
- Login é só e-mail/senha por convite (sem Google, sem "Criar conta" — regra 2). Não
  reintroduzir `signInWithOAuth`/`signUp` no `auth.tsx` sem o dono pedir.
- Não atualizar recharts para v3 agora (breaking changes).
- Não editar `src/components/ui/` (shadcn gerado) sem necessidade.
- Não commitar `.env` (já no `.gitignore`); os 3 docs em `docs/` são gitignored (locais).
- **Não criar `UNIQUE`/FK em coluna ÚNICA que é embedada** (ex.: `cad.modelo_id`,
  `controle_qualidade.cad_id`): o PostgREST passa a tratar o embed como **objeto** (to-one)
  e quebra todo código que usa `x?.[0]`/`(x ?? []).some(...)`. Para "1:1" use **TRIGGER**
  (`enforce_unique_fk`), não constraint. UNIQUE **composta** é segura. (Regressão real.)
  ⚠️ Ao trocar UNIQUE→TRIGGER numa coluna FK, **recrie um índice plano** nela (`CREATE INDEX`):
  o UNIQUE removido leva o índice implícito junto, e `enforce_unique_fk`/embeds passam a fazer
  seq scan. (Faltava em `controle_qualidade`/`producao_oficina`.cad_id — corrigido em 29/06/2026.)

## Agentes — times por especialidade (`.claude/agents/`)

**⚠️ COMPOSIÇÃO DE TIMES: ver `.claude/agents/EQUIPES.md` (playbook operacional).**
Define o time por TIPO de trabalho (correção ≠ feature ≠ modificação ≠ design ≠
banco/sensível), quais fichas cada papel carrega, o modelo por papel (planejar=Fable,
executar=Sonnet, revisar=Opus/Fable) e a regra de PRÉ-VOO (ficha defasada → atualizar
ANTES de despachar). As fichas não são invocáveis por nome no harness — o orquestrador
carrega o conteúdo delas no prompt do subagente.

Times pequenos. Em auditoria/varredura, os agentes de auditoria são **read-only**
(encontram e sugerem; não executam nem inventam). Rodar em **paralelo** por módulo; cada um
devolve achados com `arquivo:linha` + severidade. Módulo bom = "sem achados" — nunca inventar.

- **Produto & Domínio**: `product-lead` (estratégia/backlog), `domain-plm-pcp` (domínio
  PLM+PCP de moda: BOM, grade, OC, rolo, CQ, terceirizados)
- **Arquitetura & Dados**: `architect-system` (Vite+React+TanStack+Supabase multi-tenant,
  modularização, modos), `data-engineer` (schema, integridade, índices, RPCs/triggers, perf)
- **Qualidade & Código**: `code-reviewer` (React+TanStack+Supabase+RLS), `qa-engineer`
  (suíte Vitest unit + integração transacional + build/tsc/lint), `debug-expert` (causa raiz),
  `bug-hunter` (varredura proativa report-only — ficha no nível PAI do workspace,
  `PLM + Criação/.claude/agents/`, invocável por nome; ver time 🛰️ no EQUIPES.md)
- **UX**: `ux-tester` (usabilidade dos fluxos), `ui-ux-mobile` (mobile-first, lente de código),
  `mobile-ui-auditor` (varredura mobile MEDIDA no navegador — 360/390/768; prova overflow
  horizontal e drift de padrão com número + screenshot + `arquivo:linha`; ficha no nível PAI
  do workspace, `PLM + Criação/.claude/agents/`, invocável por nome; **report-only**)
- **Segurança & Infra**: `security-auditor` (RLS, RPCs DEFINER, storage, escalonamento,
  RPCs destrutivas), `devops-specialist` (git, build, migrations na cópia local, kit de deploy)
- **Processos** (conduzem o ciclo de trabalho, não auditam): `release-shipper` (leva UMA
  mudança de ponta a ponta: classifica → build/tsc → migration+teste txn+diff → push),
  `docs-keeper` (mantém os 3 docs locais + memória em dia após mudança de regra de negócio)
