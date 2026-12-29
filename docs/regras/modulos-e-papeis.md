# Módulos, papéis e loja

> Leia ao mexer em: `tenant_config.modules`, `useTenantModules`, `permissions-catalog.ts`, Gerenciar Lojas/Usuários, papéis, portão de módulo, coleção pelo rótulo, `rev` 1× por transação (T5).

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
- **Mural: permissão PRÓPRIA (migration `20261231992000`, NO AR no 69º deploy, 23/dez/2026, Version ID `45dc2f7e`).** Até o 68º o Mural seguia `criacao_planejamento` (Ver/Editar) e a seção `criacao_planejamento:aprovar_troca_lancamento`.
  Plano `docs/superpowers/plans/2026-12-23-mural-permissoes.md`; desenho e "Regra final do dono" em `docs/superpowers/specs/2026-12-23-mural-permissoes-design.md`. Fonte única das bandeiras na tela: `permissoesDoMural` (`src/lib/mural/permissoes.ts`); o servidor confere de novo em cada RPC.
  - **Chaves** (módulo `criacao`, logo depois de `criacao_planejamento` no catálogo): a PÁGINA `criacao_mural` (Ver/Editar) e 6 seções `soEdicao`: `:mover_lancamento` ("Mover card para outro lançamento"), `:aprovar_troca_lancamento`, `:vagas`, `:adesivos`, `:referencias` ("Fotos de referência"), `:aparencia`.
  - **BASE** = editar `criacao_planejamento` OU `criacao_desenvolvimento`. **Mover e Aprovar são DUAS permissões separadas e NENHUMA exige a BASE** (dono, 23/dez: "um pode exigir troca, outro pode aprovar" e "ter acesso ao mural […] não é obrigatoriamente poder requisitar troca": Ver ou Editar do Mural, sozinhos, NÃO deixam pedir troca; sem `mover_lancamento` o arrasto da peça não faz nada e a tela avisa). Vagas, adesivos, fotos e aparência exigem a opção E a BASE; o Duplicar exige Editar do Mural E Editar do Planejamento (o INSERT do card passa pelo gatilho de `modelos`, que NÃO muda); abrir a ficha do card exige Ver do Planejamento.
  - **Todos os 14 wrappers `mural_*` conferem o Ver do Mural ANTES da chave da ação** (opção sem o Ver não faz nada, mesmo herdada de papel; erro `sem_permissao_pagina: criacao_mural`) e, nas escritas que mexem no conteúdo do Planejamento, a BASE (duas chamadas = E; chaves de UMA chamada = OU). `mural_vagas_plano` e os `_core` NÃO mudam. As 6 policies `<tabela>_sel` das tabelas `mural_*` passam a exigir `user_can_view('criacao_mural')`.

    | Ação | RPC(s) | Chave (editar) | BASE? |
    |---|---|---|---|
    | Ver o Mural | SELECT nas 6 tabelas | `user_can_view('criacao_mural')` | não |
    | Pedir, cancelar, "Confirmar" o resultado, arrastar | `mural_pedir_troca`, `mural_cancelar_troca`, `mural_confirmar_resultado_troca` | `:mover_lancamento` | não |
    | Aprovar/recusar | `mural_decidir_troca` | `:aprovar_troca_lancamento` | não |
    | Vagas (criar, excluir, virar card) | `mural_criar_vaga`, `mural_excluir_vaga`, `mural_vaga_virar_card` | `:vagas` | sim |
    | Duplicar (concluir vaga de Repetição) | `mural_vaga_concluir` | `criacao_mural` (Editar da página) | sim |
    | Adesivos | `mural_salvar_adesivo`, `mural_excluir_adesivo`, `mural_redimensionar_adesivo` | `:adesivos` | sim |
    | Fotos de referência | `mural_salvar_referencias` | `:referencias` | sim |
    | Aparência | `mural_salvar_aparencia`, `mural_limpar_aparencia` | `:aparencia` | sim |
  - **Editar da página `criacao_mural` = só o Duplicar** (as 6 opções dependem do Ver, não do Editar). A vaga de Repetição abre para quem tem Vagas OU Duplicar; "+ vaga" e o "×" seguem só pela opção Vagas. Regras "só o autor ou o admin" dos `_core` (adesivo, vaga, pedido) ficam; quem pediu continua podendo aprovar o próprio, se tiver as duas opções.
  - **Seção `soEdicao` (`SectionDef.soEdicao`, antes só a página):** a grade do editor mostra um liga/desliga único (coluna Leitor = "—"). `alternarPermissao` (`src/lib/permissoes-estado.ts`, usuário e papel): ligar a opção grava {ver, editar} nela e liga o Ver da página-mãe; tirar o Ver da página desliga TODAS as opções dela; ligar o Editar da página não liga nenhuma opção. "Marcar todos" e "Voltar ao papel" podem deixar uma opção ligada sem o Ver (o servidor recusa; inofensivo). Sem a opção, o controle some, EXCETO o arrasto da peça (avisa); com a opção e sem a BASE, o controle fica à vista, desligado, com aviso. A rota é `RequirePermission page="criacao_mural" editarCom={[…as 6 opções]}`; o link do Mural é `LINKS_EXTRAS` (`pageKey: "criacao_mural"`, `depoisDe: "criacao_planejamento"`, `soComputador`), nunca em `PAGE_URLS` (senão aparece 2× no menu), e o Manual pega a URL dele de lá.
  - **Começa FECHADO, SEM backfill:** a migration não insere nem apaga linha em `user_permissions`/`papel_permissoes`. Chave nova sem linha nem papel = bloqueada para todos, menos admin da loja e super admin (`user_can_view`/`user_can_edit` já os liberam; nenhuma chave nova entra em `ehPaginaSemBypassAdmin`, ao contrário de `fechar_lacrado`). Quem tinha `criacao_planejamento:aprovar_troca_lancamento` NÃO herda nada: a linha antiga fica no banco sem ser lida, e o 1º Salvar das permissões da pessoa (ou do papel) a apaga, porque a chave saiu do catálogo. O admin da loja dá o Ver e as opções, uma pessoa por vez.
  - **Limites aceitos:** as fotos de referência no storage seguem legíveis por qualquer pessoa da loja (policy por pasta da loja); o canal das setas ao vivo segue sem permissão (fila item 27); no celular o menu lateral ainda mostra "Estilo & Engenharia" a quem só tem o Mural (o índice abre sem telas; só o atalho da Home é tratado, `moduloTemTelaNoCelular`).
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
- **PCP › CQ (CQ do PCP; Deploy F, 71º, em construção, NÃO está no ar; ⚠️ TROCAR NO DIA DO DEPLOY; `20261231999900`):** página `/pcp/cq` no hub PCP, rótulo "CQ", com permissão PRÓPRIA `producao_cq_pcp` (Ver e Editar; `gate: "producao"`, mesma flag de contratação do PCP). **Nasce FECHADA para quem não é admin da loja:** nenhum papel padrão a recebe e a migration não insere nem apaga linha em `user_permissions`/`papel_permissoes`; o admin da loja e o super admin passam (`user_can_view`/`user_can_edit` já os liberam; a chave NÃO entra em `ehPaginaSemBypassAdmin`), e quem edita preenche, confirma e reabre (uma só permissão para as 3 ações: a P1 do desenho aprovado pelo dono, ver `cq-e-direcionamento.md`). Não é a `producao_cq` ("Expedição", `/expedicao/cq`): chave, rota e rótulo próprios, e nada herda dela. Os 2 wrappers `salvar_cq_pcp` e `reabrir_cq_pcp` conferem módulo `producao` + Ver e Editar de `producao_cq_pcp` (`_exige_modulos`; os `_core` não têm EXECUTE para ninguém de fora). **`DONOS` do anti-drift** (`tests/integration/mod-antidrift.test.ts`): `/^(salvar|reabrir)_cq_pcp$/` → `"producao"`. Catálogo, `PAGE_URLS` e `PAGE_ICONS` (`Ruler`) em `permissions-catalog.ts` e `nav.ts`; a rota tem portão de página (`pcp.cq.tsx`); teste `tests/unit/cq-pcp-permissao.test.ts`. Regras da lista e da ficha: `cq-e-direcionamento.md` › "CQ do PCP".
- **admin**: lojas (criar/editar/reset/excluir), usuarios, usuarios-loja, configuracoes
  (módulos, modos, fuso, card de Integração ERP)
