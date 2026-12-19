# Auditoria global — Plano de construção (Deploy B)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** toda ação do sistema fica na Auditoria com o verbo certo, autor sempre identificado (pessoa ou "Sistema (motivo)"), ficha do que foi excluído, lupa e filtros por pessoa, período, ação e área; ação crítica sem registro não acontece; quem o super admin escolher vê a Auditoria da própria loja pela permissão "Ver Auditoria".

**Architecture:** só acrescenta. `audit_log` ganha colunas (`verbo`, `modelo_id`, `rotulo`, `origem`, `motivo`, `salvar_id`); `fn_audit` e `_audit_evento_secao` passam a chamar uma regra única de verbo, a resolver o autor (login → cabeçalho da chave de serviço → "Sistema") e a não engolir a falha das ações críticas; as outras falhas vão para `audit_falhas`. Nenhuma RPC de ação é redefinida para "ganhar verbo": o verbo sai da mudança de campo. A tela lê por RPC (`auditoria_listar`), que aplica loja, permissão e máscara de custo. As linhas de campos de hoje não mudam — `historico_modelo` e os 3 extratos de estoque seguem iguais.

**Tech Stack:** PostgreSQL 17 (cópia local 54422, com PostgREST/Kong na 54321), Supabase, TypeScript/React (Vite, TanStack), Vitest (unit + integração em `withTx`), geradores de migration fora do git, kit de deploy em bash.

**Spec:** `docs/superpowers/specs/2026-12-18-auditoria-global-design.md` (este plano não reabre decisão dela; onde difere, está em "Decisões do plano" com o motivo).

## Decisões do dono (18/dez) — não se reabrem
1. **Quem vê:** "os administradores, como hoje, e mais quem você escolher, por uma permissão nova, 'Ver Auditoria', que só você dá."
2. **Falha do registro:** barra só as críticas — mudar a baixa de estoque, pagar parcela, fechar ou reabrir custo, preço e lacrado, mexer em usuário ou permissão. O resto segue, com alerta ao super admin.
3. O histórico próprio do Desenvolvimento continua.

## Global Constraints
- **Banco: só a cópia local** `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt`, `~/.sistrama`, `.env` de produção. Testes em `withTx` (BEGIN…ROLLBACK); o executor não aplica migration de vez (quem aplica é o coordenador, depois da revisão); nunca `\i` de migration dentro de txn de teste — gancho `AUDG_TXN=1` no molde do `LOSSG_TXN`.
- **Faixa de migrations desta frente: `20261231600000` a `20261231690000`** (a última do 64º é `510000`). Conferir `ls supabase/migrations | tail` antes de criar. Cada uma com `_down` em `supabase/rollback/`, guarda md5 ANTES/DEPOIS (`md5(pg_get_functiondef)`, completos, lidos da cópia), pós-condição (md5, ACL, 1 assinatura por nome), `SET client_encoding='UTF8'`, `SET LOCAL lock_timeout='1500ms'`, RAISE só ASCII. Função existente só muda por **troca exata** sobre o texto vivo (gerador em `.superpowers/sdd/2026-12-18-deploy-b/mig/`, fora do git; o gerador PARA se o vivo divergir do ANTES).
- **md5 ANTES lidos hoje na cópia (base `b24a7a02`).** Nenhuma destas funções aparece nas migrations do 64º que já estão em disco (`380000` corvo, `400000` e `420000` loss, `469000` e `470000` lacrado) nem nos planos do loss e do lacrado; as migrations do 64º ainda não escritas só se confirmam na releitura: `fn_audit` `63e5855f…`, `_audit_evento_secao` `b102e335…`, `fn_integracao_perm_user` `76ac1899…`, `fn_integracao_perm_papel` `18b6e1f1…`, `set_user_permissions` `9a0cc89c…`, `salvar_papel` `ede0d4ad…`, `aprovar_servico_mo` `48667b28…`, `otb_confirmar` `51424511…`, `reprocessar_faltas_corte` `37f6c5bd…`, `integracao_gerar_json_confirmar` `e53973ef…`. **Ponto de releitura:** Task 9, Step 1 (depois de o coordenador aplicar `400000`–`510000` na cópia) e de novo no Passo 0 de produção. Divergiu = PARE.
- **Pino antigo aceita o SUCESSOR**, nunca trocar número à mão (padrão `md5LossSucessor`).
- `_core` e auxiliares novos: `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (inv. 9). Gatilho novo em tabela = horário calmo, `lock_timeout 1500ms`, 55P03 = nada mudou.
- **Nada some:** nenhuma linha de `audit_log` é apagada, trocada de formato ou fundida. Teste fixo: `historico_modelo` e `estoque_extrato_*` devolvem o mesmo resultado antes e depois.
- Vitest: `DATABASE_URL` local; caminho LITERAL do arquivo; integração um arquivo por vez com `--no-file-parallelism`. Antes de cada commit: `npm run build` e `npx tsc --noEmit` sem erro novo.
- Git: worktree `deploy-b`, `git add <arquivo>` + `git commit --only <arquivos>`; nunca `git add -A` nem `git stash`; não tocar portas 5173/5190.
- Revisão: banco pelo Opus; telas pelo Sonnet; final pelo Opus. Tela, Manual e commits em português simples.

## Decisões do plano (com evidência)

**D1. Autor na chave de serviço (depende da Task 0).** Plano A: o servidor cria o cliente de serviço com os cabeçalhos `x-sistrama-ator` (id de quem está logado, já validado por `requireSupabaseAuth`) e `x-sistrama-salvar` (id do clique). O banco lê `current_setting('request.headers', true)` e **só confia no cabeçalho quando `request.jwt.claims.role = 'service_role'`** — quem não tem a chave de serviço pode mandar o cabeçalho, mas ele é ignorado. Plano B (se a Task 0 falhar): as ~23 gravações de `admin.functions.ts`/`tenant-admin.functions.ts` passam a RPCs DEFINER chamadas com o cliente DO USUÁRIO (`auth.uid()` real); +3 h na Task 6. As Tasks 1–5 não dependem do resultado: a resolução do autor fica isolada em `_audit_autor()`.

**D2. "Ver Auditoria" nasce protegida (e a proteção nunca sai antes da leitura).** A chave é `auditoria`. A proteção vem ANTES de a chave existir em qualquer lugar (Task 1, migration `600000`, a primeira da faixa): troca exata em `fn_integracao_perm_user` e `fn_integracao_perm_papel`, que já fazem exatamente a regra pedida para a Integração — só super admin grava a linha; papel nunca carrega; gravação sem JWT de super admin é ignorada em silêncio. Só catálogo, sem trava de tabela. Hoje há 0 linhas com `auditoria%` em `user_permissions` e `papel_permissoes` (cópia); a migration recusa se achar alguma (`audg_perm_preexistente: N`) e o Passo 0 conta em produção. A chave só entra no catálogo do site na Task 7. Na volta, a `600000` NÃO é desfeita (é só proteção, inerte para o site antigo): desfazê-la com `auditoria_listar` viva deixaria o admin da loja dar a permissão e o usuário chamar a RPC direto. Diferente do Lacrado, não usa a delegação de preço (`_exige_delegacao_preco`): lá "quem tem pode dar"; aqui só o super admin dá.

**D3. Leitura por RPC; a política da tabela não muda.** `audit_log` continua com a política de hoje (super admin tudo; admin da loja a sua). Quem tem só "Ver Auditoria" **não lê a tabela**: lê `auditoria_listar`, DEFINER, que decide: super admin = tudo; admin da loja = a própria loja; "Ver Auditoria" = **só a própria loja, nunca linhas sem loja, nunca outra loja** (`tenant_id = get_user_tenant_id()`). Sem DDL de política (evita a trava em login que DDL de policy já causou).

**D4. Preço e custo não vazam pela Auditoria.** Para quem não é admin e não passa em `_pode_ver_custos()`, a RPC devolve os valores de→para dos campos de custo/preço como `null` com `oculto: true` (a tela mostra "sem permissão para ver valores"); o nome do campo e o verbo continuam visíveis ("Fulana fechou o custo"). Lista única `_auditoria_campo_sensivel(tabela, campo)`: campos de `modelos` de custo/preço/markup, valores de OC, parcelas e serviços; chave desconhecida em tabela financeira = sensível (falha fechado). **Linhas de seção** têm rótulo em texto como chave (ex.: `PL: aprovado`, `Tecido 1 · perda (%)`), não nome de coluna: nelas a regra é por tabela + padrão do rótulo (`valor`, `preço`, `custo`, `markup`, `desconto`), e a Task 4 lista as chaves reais de cada seção na cópia antes de fixar o padrão. Anti-drift com `audit-legivel.ts`. Admin vê tudo, como hoje. O histórico do produto (`historico_modelo`) não filtra custo hoje e não muda aqui; a Task 7 faz o `HistoricoProdutoSheet` esconder, pela mesma lista, os valores da ficha de exclusão para quem não vê custos.

**D5. Críticas dentro do gatilho.** `_audit_critica(tabela, verbo)` decide. No `EXCEPTION` de `fn_audit`: crítica → `RAISE EXCEPTION 'auditoria_obrigatoria: <tabela>' USING ERRCODE = 'P0001'` (a gravação inteira volta); não crítica → grava em `audit_falhas` e segue. Lista: `estoque_tecido_baixas` (tudo); `parcelas`/`parcelas_servico` quando o status entra ou sai de pago; `modelos` quando muda `custo_fechado_em`, `preco_varejo_fechado_em`, `preco_atacado_fechado_em` ou `lacrado`; `users`, `user_roles`, `user_permissions`, `papeis`, `papel_permissoes` (tudo). `_audit_acao(..., _critica => true)` faz o mesmo para a baixa da Explosão (plano irmão). Assim "pagar parcela", que é UPDATE direto do site, também fica coberto sem RPC nova. **Crítica nunca fica sem autor:** gravação crítica com chave de serviço e sem o cabeçalho do autor é recusada (`auditoria_sem_autor`) — mas só depois de a chave `_audit_exige_ator()` ser ligada (nasce `false`; a migration `690000` liga DEPOIS do site novo, porque o site antigo não manda o cabeçalho). Sem claims (migration, psql) passa como "Sistema (motivo)".

**D6. Itens de OC por gatilho, não por seção (difere do desenho §4.3).** Os itens de OC são gravados por diferença, com id preservado (invariante 3 do `CLAUDE.md`; R13 nas OCs de comprado), não apagados e regravados. Então `ocs_tecido_itens`, `ocs_aviamento_itens`, `ocs_etiqueta_itens`, `ocs_p_acabado_itens`, `ocs_importado_itens` ganham `fn_audit`, e "Recebeu o produto" sai da regra de verbo no status do item. Efeito: nenhuma função de OC é redefinida — some a dependência com os `_receber_*` que o loss troca. A Task 3 confere tabela por tabela (apaga-e-regrava → vira seção).

**D7. Calar o gatilho só dentro da função de seção.** `fn_audit` respeita `app.audit_silencio = '<tabela>'` (GUC local, ligada e restaurada pela função). Usado em `set_user_permissions` (1 registro "Alterou permissões de Fulana: +3, −2") e `salvar_papel`. Fora delas o gatilho de `user_permissions` continua: excluir usuário apaga permissões por fora e precisa de rastro. O registro de seção dessas duas funções é **crítico** (falhou, nada grava) e o "+3, −2" sai da comparação da TABELA antes e depois, nunca do que a tela mandou.

**D8. Ficha do excluído no formato que a tela atual abre** (`{campo: {de: valor, para: null}}`), sem colunas de bloco grande (jsonb > 2 KB, fotos em lista).

**D9. Grupo = mesma gravação, sem coluna nova.** `audit_log.created_at` tem default `now()`, que é a hora de início da transação: todas as linhas de uma gravação têm a MESMA hora (conferido: 9.266 grupos hora + pessoa nos últimos 30 dias, para 16.652 linhas). A tela agrupa por `(created_at, user_id, loja)`, no passado e no presente; o `txid` do desenho deixa de ser necessário. `salvar_id` existe só para juntar as várias chamadas de uma função do servidor (excluir usuário são 4). O Salvar do Sheet do Planejamento, que são várias gravações do navegador, aparece como linhas vizinhas, uma por gravação — juntá-las fica fora.

## Review Focus (cada caso ganha teste na tarefa dona)
1. **[RF-1] Cabeçalho forjado:** usuário comum mandando `x-sistrama-ator` de outra pessoa → o registro sai com o `auth.uid()` dele. → T0, T2.
2. **[RF-2] Janela da permissão:** antes da Task 7 existir, admin da loja tentando gravar `auditoria` em `user_permissions` ou num papel → nada grava. → T1.
3. **[RF-3] Outra loja / sem loja:** usuário com "Ver Auditoria" não recebe linha de outra loja nem linha com `tenant_id` nulo, por nenhum filtro ou busca. → T4.
4. **[RF-4] Custo oculto:** mesmo usuário sem `_pode_ver_custos()` não recebe valor de custo/preço em `dados`, na ficha de exclusão, na descrição nem no Excel. → T4, T8.
5. **[RF-5] Crítica barra, comum não:** forçando erro na gravação da auditoria, pagar parcela falha com `auditoria_obrigatoria` e nada muda; editar o nome de um tecido salva e deixa 1 linha em `audit_falhas`. → T2.
6. **[RF-6] Leitores antigos iguais:** `historico_modelo` e os 3 extratos, mesmo resultado antes/depois. → T2, T5.
7. **[RF-7] Usuário removido:** linhas antigas mantêm nome e id; a lista de pessoas mostra "(removida)". → T4.
8. **[RF-8] Excluir usuário deixa autor** (plano A ou B) e permissões apagadas por fora continuam registradas. → T3, T6.
9. **[RF-9] Tela antiga com banco novo:** `auditoria.tsx` de hoje abre a ficha de exclusão sem quebrar. → T2.
10. **[RF-10] Peso:** Salvar do card e do Plan. Tecido no máximo 5 % mais lentos (mediana de 20 execuções, antes × depois). → T2, T9.

---

### Task 0: prova do cabeçalho do autor (45 min; Sonnet; revisão Opus) — pode começar JÁ
**Files:** nenhum no git; relatório em `.superpowers/sdd/2026-12-18-deploy-b/t0-cabecalho.md`.
- [ ] **Step 1:** pedir ao coordenador para criar na cópia 1 função descartável `_t0_cabecalho()` (STABLE, devolve `current_setting('request.headers', true)` e `current_setting('request.jwt.claims', true)`), com EXECUTE para `authenticated` e `service_role`.
- [ ] **Step 2:** pela API local (Kong, porta 54321), 4 chamadas: (a) chave de serviço + `x-sistrama-ator`; (b) chave de serviço sem cabeçalho; (c) usuário comum logado + `x-sistrama-ator` de outra pessoa; (d) `anon` + cabeçalho.
- [ ] **Step 3:** registrar o que chegou em cada uma. **Passa** se: (a) traz o cabeçalho e `role = service_role`; (c) e (d) trazem o cabeçalho mas `role` ≠ `service_role` (logo, ignorado pela regra D1).
- [ ] **Step 4:** provar pelo `supabase-js` do projeto que `createClient(..., { global: { headers } })` manda o cabeçalho em `.from()` e `.rpc()`.
- [ ] **Step 5:** coordenador apaga a função. **Pronto quando** o relatório diz "plano A" ou "plano B" com as 4 respostas coladas.

### Task 1: migration `600000` — "Ver Auditoria" protegida antes de existir (45 min; Sonnet; revisão Opus) — pode começar JÁ
**Files:** Create `supabase/migrations/20261231600000_auditoria_permissao_guarda.sql`, `supabase/rollback/…_down.sql`; Test `tests/integration/audg-permissao.test.ts` (molde `integracao-permissao-super.test.ts`).
- [ ] **Step 1: testes que falham:** admin da loja gravando `auditoria` por `set_user_permissions`, por INSERT direto e por `salvar_papel` → nenhuma linha; super admin → grava em `user_permissions`; papel nunca fica com a chave; `service_role` sem JWT de super admin → nada; DELETE da linha por admin da loja → fica; as regras da `integracao` seguem iguais.
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3:** migration: troca exata nas 2 funções (acrescenta `OR pagina = 'auditoria' OR pagina LIKE 'auditoria:%'` nas mesmas condições); guarda md5; recusa se já houver linha `auditoria%`. Cria `_auditoria_pode()` (DEFINER, `is_super_admin() OR is_tenant_admin() OR` permissão efetiva `auditoria` com ver), REVOKE dos 3 + GRANT a `service_role`.
- [ ] **Step 4:** verde + `integracao-permissao-super.test.ts`. **Step 5:** `feat(banco): permissao Ver Auditoria so pelo super admin (600000)`.

### Task 2: migrations `610000` + `620000` — colunas, verbo, autor, falhas e os 2 gravadores (5 h; Sonnet; revisão Opus) — pode começar JÁ
**Files:** Create `…610000_auditoria_base.sql` (+`_down`, `_down_drop`), `…620000_auditoria_gravadores.sql` (+`_down`); `tests/fixtures/audit-verbo-casos.ts`; `tests/integration/audg-helpers.ts`, `audg-gravadores.test.ts`, `audg-criticas.test.ts`.
**Interfaces (contrato das outras tarefas):**
- Colunas novas de `audit_log`, todas nulas: `verbo text`, `modelo_id uuid`, `rotulo text`, `origem text` (`pessoa|sistema`), `motivo text`, `salvar_id uuid`.
- `audit_falhas(id, created_at, tabela, operacao, sqlstate, mensagem, user_id, tenant_id)` — RLS sem policy + REVOKE ALL.
- `_audit_verbo(_tabela text, _op text, _dados jsonb) RETURNS text` (IMMUTABLE; tabela de regras do desenho §4.2, mais item de OC → "recebeu").
- `_audit_autor(OUT user_id uuid, OUT nome text, OUT origem text, OUT motivo text, OUT salvar_id uuid)`: login → cabeçalho (só `service_role`) → `app.audit_motivo` → "Sistema (manutenção)" sem claims, "Sistema (servidor)" com chave de serviço sem cabeçalho.
- `_audit_exige_ator() RETURNS boolean` (chave; nasce `false`). `_audit_critica(_tabela text, _verbo text) RETURNS boolean`; `_audit_acao(_verbo, _entidade, _tabela, _registro_id, _tenant, _descricao, _dados jsonb, _critica boolean DEFAULT false)`.
- [ ] **Step 1: fixture + testes que falham** (RF-1, 5, 6, 9): cada linha de `audit-verbo-casos.ts` (tabela, de→para, verbo esperado) contra `_audit_verbo`; autor nos 5 casos de `_audit_autor`; exclusão grava a ficha (D8); `app.audit_silencio` cala só a tabela nomeada; crítica × comum com erro forçado (CHECK temporário dentro da txn); leitores antigos iguais.
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3:** `610000` (só acrescenta: colunas sem default, tabela, funções; `ALTER TABLE … ADD COLUMN` nulo = trava de milissegundos, horário calmo).
- [ ] **Step 4:** `620000`: troca exata de `fn_audit` e `_audit_evento_secao` (autor por `_audit_autor`, colunas novas, `_audit_verbo`, ficha do excluído, silêncio, bloco `EXCEPTION` da D5). `_down` devolve os 2 textos ANTES; `_down_drop` da `610000` é separado e opcional.
- [ ] **Step 4b:** arquivo `…690000_auditoria_exige_ator.sql` (+`_down`): só `CREATE OR REPLACE … _audit_exige_ator() … SELECT true` (guarda: 620000 viva); teste: com a chave ligada, gravação crítica pela chave de serviço sem cabeçalho → `auditoria_sem_autor`; com cabeçalho ou sem claims → passa. Vai na ida DEPOIS do site.
- [ ] **Step 5:** medir RF-10 e anotar. **Step 6:** verde + suíte de auditoria existente (`historico-audit-ficha.test.ts`). **Step 7:** `feat(banco): auditoria com verbo, autor sempre identificado e falha registrada (610000, 620000)`.

### Task 3: migrations `630000` + `640000` — cobertura (4 h; Sonnet; revisão Opus) — pode começar JÁ, depois da Task 2
**Files:** Create `…630000_auditoria_gatilhos.sql`, `…640000_auditoria_acoes.sql` (+`_down` de cada, `_down_drop` da 630000); Test `tests/integration/audg-cobertura.test.ts`.
- [ ] **Step 1:** conferir na cópia, tabela por tabela, se a gravação é no lugar ou apaga-e-regrava (lista do desenho §4.3 + D6) e fechar as duas listas no relatório da tarefa.
- [ ] **Step 2: testes que falham**, 1 por tabela/ação: confirmar OTB, salvar OC de insumo/acabado/importado, receber 1 produto de OC com vários, salvar item de OC de tecido, salvar papel (1 registro com +/−), `set_user_permissions` (1 registro, gatilho calado), excluir usuário pela chave de serviço (permissões apagadas registradas), aprovar e reprovar M.O. ("Aprovou"/"Reprovou", com o nome do serviço), reprocessar faltas, gerar JSON da Integração, salvar Plan. Tecido (1 registro com contagem e nº da foto).
- [ ] **Step 3:** `630000`: `CREATE TRIGGER … fn_audit` nas tabelas-raiz novas (horário calmo; guarda: 620000 viva). `_down` = nada a desfazer no texto; `_down_drop` = DROP dos gatilhos.
- [ ] **Step 4:** `640000`: trocas exatas em `set_user_permissions`, `salvar_papel`, `aprovar_servico_mo` (a chamada a `_audit_evento_secao` mora no embrulho, não no `_core`: é SUBSTITUÍDA por `_audit_acao`, não somada), `otb_confirmar`, `reprocessar_faltas_corte`, `integracao_gerar_json_confirmar` e na função do Salvar do Plan. Tecido que a Step 1 apontar. **Nenhuma destas é trocada pelo 64º**; se a Step 1 apontar alguma que seja, ela sai para uma migration `645000` construída depois do 64º.
- [ ] **Step 5:** verde. **Step 6:** `feat(banco): auditoria cobre OTB, OCs, papeis, permissoes, M.O. e Plan. Tecido (630000, 640000)`.

### Task 4: migrations `650000` + `660000` — leitura, máscara e índices (3 h 30; Sonnet; revisão Opus) — pode começar JÁ, depois da Task 1 e da interface da Task 2
**Files:** Create `…650000_auditoria_leitura.sql` (+`_down`), `…660000_auditoria_indices.sql` (sozinho, fora de txn, `CREATE INDEX CONCURRENTLY`; +`_down_drop`); Test `tests/integration/audg-leitura.test.ts`.
**Interfaces:** `auditoria_listar(_filtros jsonb, _cursor jsonb, _limite int DEFAULT 50) RETURNS jsonb` — `{grupos: [{chave, quando, pessoa, origem, motivo, verbo, area, rotulo, modelo_id, qtd, linhas:[…]}], proximo_cursor}`; filtros `{busca, user_id, de, ate, verbos[], areas[], tenant_id, mostrar_sistema}`; teto 500 (exportar chama em páginas até 5.000). `auditoria_pessoas()`, `auditoria_falhas_listar()` (só super admin), `_auditoria_area(tabela)`, `_auditoria_campo_sensivel(tabela, campo)`.
- [ ] **Step 1: testes que falham** (RF-3, 4, 7): os 3 perfis × loja própria/outra/sem loja; sem permissão → 42501 `sem_permissao_ver: auditoria`; máscara de custo em `dados`, ficha e descrição; busca por REF acha card, CAD, Explosão e CQ do mesmo produto; grupo = `salvar_id`, senão `(created_at, user_id, loja)`; cursor por data; teto.
- [ ] **Step 2:** rodar → falha. **Step 3:** `650000` (DEFINER, `SET search_path`, REVOKE de PUBLIC/anon; `_core` revogado dos 3). `CREATE EXTENSION IF NOT EXISTS pg_trgm` aqui.
- [ ] **Step 4:** `660000`: 3 índices (loja+pessoa+data; loja+produto+data parcial; trigram em `rotulo`/descrição); o `idx_audit_user` antigo sai no `_down_drop` de outra hora, não aqui.
- [ ] **Step 5:** `EXPLAIN` dos 4 filtros principais sem varredura completa. **Step 6:** `feat(banco): leitura da Auditoria por loja, com mascara de custo e indices (650000, 660000)`.

### Task 5: migration `670000` — preencher o passado (2 h; Sonnet; revisão Opus) — pode começar JÁ, depois da Task 2
**Files:** Create `…670000_auditoria_passado.sql` (+`_down`); Test `tests/integration/audg-passado.test.ts`.
- [ ] **Step 1: testes que falham:** `_audit_passado_rodar(_lote int)` preenche `verbo`, `rotulo`, `modelo_id`, `origem` e `motivo` de N linhas e devolve quantas faltam; rodar 2× não muda nada; `dados`, `descricao`, `user_id`, `user_nome` e `created_at` ficam byte a byte iguais; linha sem autor da Delight em 01/dez → "Sistema (migração de dados)"; lote de deploy no mesmo segundo → "Sistema (deploy)"; o resto → "Sistema (não identificado)"; nunca inventa pessoa.
- [ ] **Step 2:** migration só cria a função (lotes de 2.000, `FOR UPDATE SKIP LOCKED`, sem trava de tabela); quem roda é o kit, fora do horário, até devolver 0. `_down`: `_audit_passado_desfazer()` zera só as colunas novas das linhas que a ida marcou.
- [ ] **Step 3:** verde + RF-6. **Step 4:** `feat(banco): verbo e origem nas linhas antigas da auditoria (670000)`.

### Task 6: autor nas funções do servidor (2 h no plano A, 5 h no B; Sonnet; revisão Opus) — depende das Tasks 0 e 2
**Files:** Modify `src/integrations/supabase/client.server.ts`, `src/lib/admin.functions.ts`, `src/lib/tenant-admin.functions.ts`; Create `src/lib/salvar-id.ts`; Test `tests/unit/admin-cliente-ator.test.ts`, `tests/integration/audg-servidor.test.ts`.
- [ ] **Step 1: testes que falham:** `supabaseAdminComo(userId, salvarId)` devolve cliente com os 2 cabeçalhos; nenhum `supabaseAdmin.from(...).insert/update/delete/upsert` sobra nos 2 arquivos (anti-drift por texto); criar, editar, desativar e excluir usuário e trocar papel deixam o autor certo e 1 grupo por clique (RF-8).
- [ ] **Step 2:** implementar (plano A: fábrica + troca das ~23 chamadas; plano B: RPCs `admin_usuario_*` na migration `680000`, chamadas com `context.supabase`).
- [ ] **Step 3:** troca de loja do super admin grava "Entrou na loja X". **Step 4:** verde, build, tsc. **Step 5:** `feat(admin): quem mexe em usuario e permissao fica registrado`.

### Task 7: libs do site (2 h 30; Sonnet; revisão Sonnet) — começa depois do REBASE da branch sobre o código final do 64º (a Task 5 do lacrado mexe nos mesmos arquivos); não espera o deploy
**Files:** Create `src/lib/auditoria/verbos.ts`, `areas.ts`, `filtros.ts`, `agrupar.ts`; Modify `src/lib/audit-legivel.ts`, `src/lib/permissions-catalog.ts` (página `auditoria`, rótulo "Ver Auditoria", fora de papel), `src/lib/erro-mensagem.ts` (`auditoria_obrigatoria`, `sem_permissao_ver: auditoria`), `src/lib/nav.ts`, `src/components/planejamento/HistoricoProdutoSheet.tsx` (valores sensíveis da ficha de exclusão, D4); testes que enumeram chaves de página (`grep -rl "ALL_PAGE_KEYS" tests/`, mesma lista da Task 5 do lacrado); Test `tests/unit/auditoria-*.test.ts`.
- [ ] **Step 1: testes que falham:** rótulo de cada verbo e área; anti-drift TS ⇄ SQL pela fixture `audit-verbo-casos.ts` e pela lista de áreas; filtros → JSON da RPC; período no fuso da loja; campo `oculto` vira "sem permissão para ver valores"; a chave `auditoria` não aparece no editor de papel e, no editor de usuário, só para super admin.
- [ ] **Step 2:** implementar. **Step 3:** verde, tsc. **Step 4:** `feat(auditoria): regras puras, permissao e mensagens`.

### Task 8: tela (5 h; Sonnet; revisão Sonnet) — depende das Tasks 4 e 7
**Files:** Modify `src/routes/_authenticated/admin/auditoria.tsx` (quebra em `src/components/auditoria/`: `AuditoriaFiltros`, `AuditoriaGrupo`, `AuditoriaDetalhe`, `AuditoriaFalhasAviso`, `useAuditoria`), `src/components/app-sidebar.tsx`; Test `tests/unit/auditoria-tela.test.tsx`.
- [ ] **Step 1: testes de render que falham:** entra super admin, admin e usuário com "Ver Auditoria"; os outros voltam ao início; lupa única; filtros de pessoa (com removidos e "Sistema"), período, ação, área e loja (só super admin); 1 linha por grupo que abre os detalhes; ficha do excluído; "ver tudo deste produto / desta pessoa neste dia"; chave "mostrar automáticos"; Exportar Excel até 5.000 com aviso; alerta de falhas só para super admin; erro de carga = "Tentar de novo"; valores ocultos (RF-4).
- [ ] **Step 2:** implementar com os primitivos do padrão (§Q), queryKey única `["auditoria", filtros]`. **Step 3:** verde, build, tsc. **Step 4:** `feat(auditoria): tela com lupa, filtros, grupos e exportar`.

### Task 9: Manual e fecho (2 h 30; Sonnet; revisão final Opus) — depende de tudo e do 64º aplicado na cópia
**Files:** Modify a página da Auditoria do Manual (`src/lib/manual/`), `CLAUDE.md`; Create `savepoints/<data>-deploy-b-auditoria/kit/` (pins, passo0.sql, ida.sh, volta.sh, roteiro).
- [ ] **Step 1: releitura pós-64º:** com `400000`–`510000` aplicadas na cópia, reler os 10 md5 das Global Constraints; qualquer diferença volta para a tarefa dona antes de seguir.
- [ ] **Step 2: Passo 0** (só leitura): linhas `auditoria%` em permissões (tem de ser 0); linhas e tamanho de `audit_log`; sem autor por loja e mês; md5 vivos; versão do PostgREST.
- [ ] **Step 3:** ensaio de ida e volta na cópia por transação revertida, na ordem abaixo; nenhum dado antigo muda. **Step 4:** Manual. **Step 5:** `CLAUDE.md` (invariante nova: gravador e leitor únicos, lista crítica, permissão). **Step 6:** RF-10 final e revisão Opus da frente inteira.

## Ordem de ida e de volta
**Ida (banco antes do site):** `600000` → `610000` → `620000` → `630000` (horário calmo) → `640000` → `650000` → `660000` (sozinha) → `670000` + rodar o passado em lotes → [`680000` só no plano B] → site → `690000` (liga `_audit_exige_ator`, só com o site novo conferido). O site antigo funciona em todos os passos.
**Volta (inversa):** `690000_down` (desliga a chave) → site antigo → `640000_down` → `630000_down_drop` (opcional, horário calmo) → `620000_down`. **A `600000` fica** (D2). `650000`, `660000`, `670000` e as colunas da `610000` ficam: são inertes para o site antigo. Linhas gravadas não voltam (são história).
**Com o plano irmão:** a migration `700000` da baixa exige `610000` e `620000` vivas e sai antes delas na volta.

## Ordem de execução e tempo

| Task | O quê | Depende de | Pode começar antes do 64º | Constrói | Revisa | Tempo |
|---|---|---|---|---|---|---|
| 0 | prova do cabeçalho | — | sim | Sonnet | Opus | 45 min |
| 1 | `600000` permissão protegida | — | sim | Sonnet | Opus | 45 min |
| 2 | `610000`+`620000` base e gravadores | — | sim | Sonnet | Opus | 5 h |
| 3 | `630000`+`640000` cobertura | 2 | sim | Sonnet | Opus | 4 h |
| 4 | `650000`+`660000` leitura e índices | 1; interface da 2 | sim | Sonnet | Opus | 3 h 30 |
| 5 | `670000` passado | 2 | sim | Sonnet | Opus | 2 h |
| 6 | autor no servidor | 0, 2 | sim | Sonnet | Opus | 2 h (B: 5 h) |
| 7 | libs do site | interfaces da 2 e 4; rebase sobre o 64º | depois do rebase | Sonnet | Sonnet | 2 h 30 |
| 8 | tela | 4, 7 | depois do rebase | Sonnet | Sonnet | 5 h |
| 9 | Manual e fecho | todas + 64º na cópia | **não** | Sonnet | Opus | 2 h 30 |

Total: cerca de 28 h de agente (31 h no plano B), mais ~5 h de revisão. **Em paralelo:** onda 1 = Tasks 0, 1 e 2 juntas (banco puro, podem começar hoje); onda 2 = 3, 4, 5 e 6 juntas, mais a 7 assim que a branch for rebaseada sobre o 64º (arquivos e migrations diferentes; `git commit --only`); onda 3 = 8; onda 4 = 9. Cabe em 13 a 15 h de relógio. **Esperam o código do 64º: 7 e 8. Espera o 64º aplicado na cópia: só a 9.** A `690000` é 1 linha e sai na Task 2 (ida depois do site).

## Riscos
- `fn_audit` roda em 33+ tabelas; erro nela afeta todo Salvar. Troca exata, teste por tabela, e a volta é uma função só (`620000_down`).
- A lista crítica barra de verdade: um defeito na auditoria pararia pagamento, fechamento e gestão de usuário. O teste de erro forçado (RF-5) e o freio `620000_down` são a rede.
- A máscara de custo depende de uma lista de campos; campo novo de custo fora da lista vazaria para quem tem "Ver Auditoria" sem ver custos. Mitigação: falha fechado nas tabelas financeiras + anti-drift.
- Gatilhos novos em tabelas de OC: mais linhas por Salvar de OC grande (agrupadas na tela). Medir na Task 3.
- Plano B aumenta a Task 6 em 3 h e acrescenta 1 migration.
- A cópia local não tem os dados de produção depois de 11/dez: contagens do Passo 0 podem surpreender (principalmente linhas `auditoria%` e volume).

## Perguntas ao dono
Nenhuma em aberto. Dois avisos, sem decisão a tomar: (a) no dia do deploy ninguém além dos administradores vê a Auditoria até você dar "Ver Auditoria" a alguém; (b) quem receber essa permissão e não puder ver custos enxerga quem mudou e quando, mas não os valores de custo e preço.

## Anotação de 19/dez (veio da revisão do 64º)
- `salvar_explosao` (migration `20261231420000`) hoje SEGUE quando o registro da Auditoria falha (bloco `EXCEPTION WHEN OTHERS THEN NULL`). Quando o Salvar mexe na baixa (envio ao corte, ou card já enviado), isso é ação crítica pela decisão do dono de 18/dez: se o registro falhar, barrar. Ajustar nesta frente, junto com a baixa ao salvar a Explosão (`700000`).
