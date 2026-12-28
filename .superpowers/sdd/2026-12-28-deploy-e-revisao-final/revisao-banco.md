# Revisão final do Deploy E: BANCO (costuras entre as partes) — Opus, revisor-forte, 28/dez

- Intervalo: `82dfa744..f1901c0a` (branch `deploy-e/integra`, worktree `deploy-e`). Banco: só a cópia local `127.0.0.1:54422`, só leitura (consultas e suítes de teste transacionais, um arquivo por vez). Nenhum `_down` rodado por mim, nenhum código mudado.
- `.claude/equipe/projeto.md` lido. `.claude/equipe/revisor-forte.md` **não existe**. A lente React não se aplica (recorte só banco).

## Veredito: RESSALVAS — CRÍTICO 0 / IMPORTANTE 1 / MENOR 5

A junção das 5 partes está certa no texto: toda função cruzada carrega as mudanças das partes anteriores, cada `_down` devolve o texto da migration ANTERIOR, nenhuma RPC ficou com EXECUTE para PUBLIC/anon, e nada de (a), (c) ou (d) grava `modelo_id` direto depois da `999890`. O que a junção quebrou é o **freio geral dos campos obrigatórios**: com a (c) no ar, a sequência documentada para SOLTAR o freio para no meio (I-1). E duas suítes da (a), que ninguém rodou depois da (d) e da (b), estão vermelhas (M-1).

## Achados

### IMPORTANTE

**I-1. Soltar o freio geral (degrau 2) para no meio com a `999700` (parte c) no ar, e deixa a régua dos obrigatórios com o texto velho.**
- Onde: `supabase/migrations/20261231999500_obrig_inicio_kanban.sql:55` e `:65`. A guarda aceita para `salvar_config_loja` só `c7bedf2d` (ANTES) ou `3ec8cdbd` (DEPOIS da 999500). Com a 999700 viva, o texto é `e7133f6e`, e a guarda recusa com `obrig9995_fn`.
- O procedimento que quebra: `docs/regras/deploys-e-volta.md:118` e o cabeçalho da `999600:29` mandam religar o freio com `994000 → 998600 → 999500 → 999600`, em sequência, sem desfazer nada antes.
- Cenário: com o Deploy E inteiro no ar, alguém liga o freio geral (`994000_down`). Depois, para soltar, o kit aplica cada arquivo numa transação própria (`psql -f`):
  - a `994000` e a `998600` passam e gravam;
  - a `999500` recusa (P0001, nada dela grava) e a `999600` nem chega a rodar.
  - Resultado: a régua volta a decidir, mas com o texto anterior à 999500 e à 999600. Concretamente, `_obrig_ativo`, `_obrig_cfg` e `_obrig_colunas_efetivas` ficam sem o `inicio` (o botão "ponto de partida" por kanban que o dono escolheu em 25/dez), e campo exigido só pelo `inicio` deixa de ser exigido. Já `_obrig_veredito` volta ao da 994000, que põe REF/SKU e Preço de custo de novo no Salvar. A regra de negócio fica errada nos dois sentidos enquanto ninguém completar a sequência. `deploys-e-volta.md:118` já avisa que o meio da sequência não pode durar; aqui o meio vira o estado final.
  - Por que IMPORTANTE e não CRÍTICO: só acontece no caminho de emergência (freio geral ligado e depois solto), a 999500 para com um P0001 visível para quem roda o kit, e nenhum dado é apagado nem corrompido.
- Prova: `tests/integration/obrig-campos-integracao.test.ts:404` (`freio_sequencia_real`) falha na cópia com a fila inteira:
  `error: obrig9995_fn: public.salvar_config_loja(uuid,jsonb,jsonb,boolean) com texto inesperado (md5 e7133f6e…) - o freio geral da 994000 esta ligado ou ha outra mudanca por cima`
  O mesmo arquivo, `:423` (`freio_com_999600_viva_volta`), falha no `999500_down`, que recusa `e7133f6e`. Esse é o LIFO correto (a 999700 tem de sair antes); ali o defeito é só do teste.
- Por que as proteções não pegam:
  - A guarda é falha segura só por arquivo. Como cada arquivo é uma transação, os dois primeiros já gravaram quando o terceiro recusa.
  - Nenhum doc fala da `999700` no freio: `campos-obrigatorios.md:30` e `deploys-e-volta.md:118` param na 999600.
  - A revisão da (c) conferiu que o `999500_down` recusa fora de ordem, mas não a RE-ida da 999500.
  - A última corrida registrada de `obrig-campos-integracao` é a da Tarefa 16 da (a) (19/19, `campos-obrigatorios/progress.md:432`), antes da (c). A suíte não aparece nas listas de regressão da (c), da (d) nem da (b).
- A `999700` contém a `999500` por inteiro. No diff dos corpos 999500 → 999700, as 2 linhas "removidas" só ganham vírgula e as chaves `nasce_dev_*`; nenhuma regra da 999500 sai.
- Correção curta, uma das duas:
  - (a) Na guarda da 999500, aceitar `e7133f6e` para `salvar_config_loja` e, nesse caso, NÃO redefini-la (o texto vivo já tem a 999500 por baixo). É o mesmo padrão do `994000_down`, que aceita os textos sucessores. A 999500 ainda não foi a produção, então mudar o arquivo é livre. Depois, atualizar o teste `:404` e o `:423`.
  - (b) Sem mudar migration: escrever no doc do freio e no kit uma sequência que desfaça a (c) antes e a refaça depois. **Ela não pode ser só `999700_down → 994000 → … → 999600 → 999700`**: a ida da 999700 exige `fn_modelo_ref_auto` com o md5 de antes da (b) (`999700…sql:66-69` e a pós-condição `:864`, `6d68b20b`). Com a `999802` viva (`665defd8`), a re-ida da 999700 também recusa (`nascedev9997_dep`). Seria preciso desfazer e refazer também a 999802, com a 999890 e a ordem da (b) por cima.
  - Recomendo (a): é uma mudança só, e o operador não precisa saber da (c) nem da (b) para soltar o freio.

### MENORES

**M-1. `obrig-portas.test.ts`: 7 vermelhos que a junção com a (d) causou. A suíte não está em nenhuma lista de regressão da (d) (`task-3-apoio/lista.txt` e `telas-apoio/lista.txt` não a citam).**
- 3 de pino (`:724`, `:742`, `:881`): o pino de `salvar_modelo_bom` segue em `ecd24d9a` (DEPOIS da 995700), mas o vivo é `52dea1d7` (999730). O ciclo "ida 2×/volta" reaplica a 995700 por cima da 730 e recusa (`obrig9957_fn`, falha segura certa). É o carry da (d) em `task-3-report.md:97,:111` ("4º elo") que ficou aberto.
- 4 de fixture (`:239`, `:288`, `:449`, `:481`): `criarCardComprado` (`obrig-helpers.ts:427`) insere produto SEM cor, e a grade v1 bate em `grade_cor_sem_variante: v1` (regra da 999730, `_grade_comprado_card_para_produto`). Esses testes deixaram de provar a porta de criação da (a) no card comprado.
- No app real isso NÃO acontece. O único chamador de `salvar_grade_revenda_inicial` é `usePlanejamentoSave.ts:883`. Ele roda antes de `criarProdutoNoCard` (`:942`/`:1003`), sem produto ligado (o espelho da 730 devolve `mudou=false`), e o próprio comentário (`:877-879`) diz que o ramo é hoje inalcançável (`gradeRevendaDirty` nunca é true sem `isEdit`).
- Correção: semente do produto com a cor (ordem 1) em `criarCardComprado`, ou o `desfazE2SePreciso` nesses testes, mais o 4º elo do pino. Pela convenção da final da (a) (T18, suíte vermelha por causa do Deploy E = corrigir antes do deploy), vale entrar na MESMA rodada do I-1. Não abre rodada sozinho.
- Base: o T19 deu obrig-* 706/706 antes da (d) e da (b); todo vermelho de obrig-* agora veio da junção.

**M-2. `obrig-campos-integracao.test.ts:423`: o teste do freio espera que o `999500_down` rode com a 999700 viva.** Ele recusa (LIFO certo). Entra junto com a correção do I-1.

**M-3. `_obrig_conferir_direto` (996000): o comentário do ramo `produtos_*` diz "hoje authenticated so tem UPDATE em mix_id e modelo_id"; depois da `999890` é só `mix_id`.** Só texto dentro do corpo (mudar muda o md5). Faxina.

**M-5. `card-nasce-desenvolvimento.test.ts:455`: o teste do I-1 da (c) (REF do card = REF do produto) liga o produto por `UPDATE` direto de `modelo_id`, o caminho que a `999890` fechou.** Ele só passa porque a conexão do teste fica no papel do dono do banco: `comoUsuario` só põe as claims e não troca para `authenticated`. Não prova mais o caminho real (`criar_produto_no_card`). Sugestão: trocar pelo `criar_produto_no_card` na faxina de testes. A tela já usa a RPC: `usePlanejamentoSave.ts:942,:1003`.

**M-4. md5 `3b74e215` aceito nas guardas da `999804` (`migrations/…999804…sql:59`, `_down:25`, `_down_drop:31`).** É um texto intermediário que produção nunca teve (`seguranca-b/progress.md:163`). Aceitar a mais é inofensivo, porque produção não tem esse texto. Decisão: deixar como está; limpar na faxina E→F junto com os pinos de teste.

## 1. Texto final de cada função cruzada (pergunta 1)

Método: extraí do arquivo cada definição das 21 funções de `entrada-funcoes-cruzadas.txt` e de todas as 122 funções criadas ou redefinidas em `993000..999890`.
- `md5(texto do arquivo + "\n")` = `md5(pg_get_functiondef)` em todas as que vêm em formato normalizado.
- As 16 escritas à mão (999000, 998900, (b) e 3 da 999710) foram comparadas pelo `prosrc` (corpo idêntico) ou pelo md5 que a própria migration fixa.

| Conferência | Resultado |
|---|---|
| Cópia local = última migration de cada função (124 assinaturas) | **igual em todas**; nenhuma função foi reescrita por SQL dinâmico depois |
| ANTES da migration N = texto da migration anterior (cadeia) | **fecha em todas as 33 passagens**, inclusive as entre partes: `salvar_explosao` 998700→999720, `salvar_config_loja` 999500→999700, `salvar_produto_*` (4 assinaturas) 995500→999720, `importar_produto_linha` 997500→999720, `_salvar_produto_acabado_com_preco_core` 999000 (`7f998632`, texto à mão)→999720, `salvar_modelo_bom`/`salvar_grade_revenda(_inicial)`/`salvar_card_planejamento` 995xxx→999730 |
| Diff dos corpos, entre partes (linhas REMOVIDAS) | `salvar_explosao`: 1 linha (`v_mudou := v_fb0 IS DISTINCT FROM v_fb1;` vira `… OR v_dif`); `salvar_config_loja`: 2 linhas, só para pôr vírgula e as chaves `nasce_dev_*`; as outras 9 passagens: 0 removidas. Nenhuma trava, campo ou chamada de uma parte sumiu na outra |
| `salvar_explosao` (a)×(d) | `card_reprovado_pcp` e `_obrig_exigir_envio` seguem só no 1º envio ou no Reenviar pelo botão; o `v_dif` da E2 só força a confirmação em produto já enviado (onde o Salvar confirmado é livre, R5/D5): não cria caminho que esbarre no Reprovado |

## 2. Ordem e volta (pergunta 2)

- Cada `_down` das passagens entre partes devolve o texto da migration ANTERIOR, e não o de produção:
  - `999700_down` devolve `salvar_config_loja` a `3ec8cdbd` (999500);
  - `999720_down` devolve os 9 textos (`7bcc…`, `d7dd…`, `75c7…`, `4508…`, `7f99…`, `2f9c…`, `e88b…` e os 2 núcleos);
  - `999730_down` devolve os 9 (`ecd2…`, `6aa7…`, `2172…`, `c62f…`…).
  - Conferido pelo md5 do texto restaurado e pela pós-condição de cada arquivo.
- As triplas `(assinatura, ANTES, DEPOIS)` das guardas batem entre cada migration e o seu `_down` (17 pares). Diferenças só onde são de propósito:
  - `996000_down` também guarda `criar_card_simulacao`;
  - `998500` aceita o texto da 998600 para `_obrig_colunas_efetivas`;
  - `994000` e `999500`/`999700` usam a guarda própria (conferidas uma a uma).
- O freio (`994000_down`) aceita os 3 md5 vivos: `_obrig_ativo` `d9bdd76e`, `_obrig_colunas_efetivas` `b7553bb9`, `_obrig_veredito` `77558146`; `_obrig_exigidos` e `_obrig_limite_puro` estão no DEPOIS da 994000. O LIGAR funciona; o SOLTAR é o I-1.
- Nenhum `_down` de uma parte devolve texto que perde outra parte: as guardas recusam fora de LIFO (`999500_down` com a 999700 viva, `995700`/`995500` com a 730 viva, `999802` com pinos antigos). Isso é falha segura, documentada em `deploys-e-volta.md:144,:172-176`.
- `_down` com `DROP FUNCTION` (998700, 999600, 999760): só apagam o que a própria migration criou; nenhum recria função (o ACL padrão não volta).
- Ordem entre partes em `deploys-e-volta.md:114,:136,:182`:
  - ida `(a) → 999700 → 999710…999760 → ACERTO → Passo 0 janela → 999800…999808 → (e) → SITE → 999890`;
  - volta `999890_down → SITE → (b) → (d) → 999700 → (a)`.
  - Bate com o que as guardas impõem: `999890` é a última na ida e a primeira na volta; `_down_drop` da 807 e da 804 antes do da 999710; `999802_down` antes do `999700_down`. O kit único do Deploy E ainda não existe: a ordem sai desse doc.

## 3. Segurança × as outras partes (pergunta 3)

- `has_function_privilege` nas 124 assinaturas: **0** com EXECUTE para `anon` ou `public`.
- `authenticated` só nos wrappers, mais `_obrig_conferir_direto`, que é de propósito: é chamado pelo gatilho INVOKER `fn_obrig_trava_direta` (`996000…sql:580-581`). Nenhum `_core` nem helper `_grade_comprado_*`/`_obrig_*`/`fn_seg_*` tem EXECUTE para `authenticated`.
- `CREATE OR REPLACE` mantém o ACL. Nenhum `DROP`+`CREATE` em ida ou `_down`.
- Vínculo da `999890`, conferido no vivo:
  - `has_column_privilege('authenticated', produtos_acabados/importados, 'modelo_id', 'UPDATE') = f/f`.
  - Todas as 27 funções que fazem `UPDATE produtos_acabados|importados` são DEFINER. Nenhuma INVOKER e nenhum gatilho INVOKER grava `modelo_id`.
  - No `src/`, não há `.update(...modelo_id...)` em produtos. O caminho é `criar_produto_no_card`, que chama os `_core` da 999720 (espelho da grade) e liga na mesma transação; os gatilhos de vínculo, OC, loja e auditoria disparam igual.
  - O conserto I-1 da (c) (REF do card no produto) sobreviveu à reescrita da (b): `usePlanejamentoSave.ts:942,:1003` e o botão mandam `ref` via `lerRefDoCard`.
- Tabelas novas: `tenant_config_obrig_permitidos` (RLS, `authenticated` só SELECT) e `_bkp_e2_grade_acerto` (RLS, sem GRANT). As 29 `_bkp_*` têm RLS ligada (a 999800 vem depois da 999760 e cobre a da E2).
- Ordem dos BEFORE INSERT em `modelos`: `set_tenant_id_trg` < `trg_aab_loja_fk_ins` (b) < `trg_modelo_00_nasce_dev` (c) < `trg_modelo_ref_auto` (texto da 999802, (b)) < `trg_zz_obrig_criacao_ins` (a). A loja é preenchida antes da leitura de cadastro com filtro de loja.

## 4. Auditoria e autor (pergunta 4)

- Nas funções cruzadas, as chamadas de Auditoria de cada parte continuam no texto final (diff só com acréscimos):
  - `salvar_explosao`: `_audit_evento_secao` e o `_explosao_baixa_registrar` crítico, mais os 2 registros de grade da E2;
  - `salvar_config_loja`: `audit_tenant_config` (`fn_audit`) cobre as colunas `nasce_dev_*` e `obrig_*`.
- O caminho novo de vínculo (`criar_produto_no_card`, DEFINER) passa por `audit_produtos_*_upd`. `fn_audit` lê o autor da sessão (claims do JWT), que segue o mesmo dentro de DEFINER.
- Têm gatilho `fn_audit` 8 das tabelas tocadas pelas costuras: `modelos`, `cad`, `tenant_config`, `tenant_config_obrig_permitidos`, `produtos_acabados`, `produtos_importados`, `ocs_p_acabado_itens` e `ocs_importado_itens`. `modelo_grades` e as 2 tabelas de variantes de produto não têm: a grade é auditada por evento explícito da E2 (chaves `Grade v<n> <tam>`, ruling T2-c6), que segue nos textos finais.

## 5. Suítes rodadas na fila inteira (cópia local, um arquivo por vez, `DATABASE_URL` local)

- `obrig-*` (22 arquivos): **20 verdes**; `obrig-portas` 34/41 (M-1); `obrig-campos-integracao` 17/19 (I-1, M-2).
- `seg-b-*` (12, sem o e2e de realtime): **todos verdes** (187 testes).
- `card-nasce-desenvolvimento` 8/8, `grade-programada` 9/9, `kanban-reprovado-gate` 21/21.
- `e2-grade-*` (11): **todos verdes** (279 testes + 1 pulado em `e2-grade-card-produto`; não investiguei o motivo do pulo). Primeira corrida registrada da (d) com a (b) no ar.

## 6. Menores adiados (área de banco) — ainda vale / bloqueia / sugestão

| Origem | Item | Ainda vale? | Bloqueia? | Sugestão |
|---|---|---|---|---|
| (a) final T1 | `_down_drop` da R4/840000 recusa com 993000/994000 vivas | sim (falha segura) | não | linha em `deploys-e-volta.md` |
| (a) T2 | `pi:valor_unitario` sempre nulo | sim | não | faxina (muda o md5 da 994000) |
| (a) T3 | corrida Salvar do produto × Sheet = 40P01 | sim, desfeita sem perda | não | já documentada |
| (a) T4 | sem teste fixo das 5 RPCs do produto como super admin | sim | não | teste na faxina |
| (a) T5 | WHEN do adiado cita `lancado`; marca pendente em IMMEDIATE | sim | não | aceito |
| (a) T6 | teto 300 cards × 57014 em produção | sim | não | conferir o tempo no ar |
| (a) T7 | ordem de travas chave do card → corte → cad → card fora de `explosao-cad-loss.md` | sim | não | doc |
| (a) T8 / 6B m-1 | `_kanban_aplicar` × PATCH direto (residual estreito); estacionado "para a (b)" | **sim: a (b) não pegou** (plano e levantamento da (b) não citam) | não | travar os cards em ordem de id no `_kanban_aplicar` (frente própria) |
| (a) final, estacionado p/ (b) | esvaziar preço exigido por gravador solto ou por `_preco` | **sim: fora do escopo da (b)** (D1 A: preço escondido só na tela) | não (exige chamada direta da API por quem já edita) | levar ao dono como pendência de segurança |
| (a) final, estacionado p/ (b) | gatilhos antigos lendo cadastro de outra loja | **em parte**: 999801 (FK de loja) e 999802 (3 funções) fecharam; ficam a REF de PA/PI e o espelho de categoria (cabeçalho da 999802) | não (a 999801 recusa a gravação) | frente própria |
| (a) T9 | comentário `998700:447` | sim | não | faxina (muda md5) |
| (a) T10/T11/T26 | pinos de worktrees antigas; `preco-*`/`seg-s3a`; 6 suítes pré-existentes | sim | não | faxina E→F |
| (a) T12/T15/T17 | recusa (b) de um lado só; corrida aceita qualquer erro; `tocar_*` sem valor | sim | não | faxina (mudam md5) |
| (a) T20/T21/T23/T24 | frases de ordem nos cabeçalhos; soltar degrau 2 só no cabeçalho; retomar do arquivo que falhou; 993000 em horário calmo | sim; o T21 agora é o **I-1** (a sequência existe no doc, mas quebra com a (c)) | o T21 sim, via I-1 | entra na correção do I-1 |
| (d) ledger `grade-pa-pi-mao-dupla/progress.md:57` | "obrig-* testam sem a 720" | **sim, e mordeu**: obrig-portas vermelha (M-1) | junto do I-1 | M-1 |
| (a) Task 14b M1 | recálculo das condições numa loja enorme (661 cards = 3,0 s; limite ~1.800) | sim | não | frente VELOCIDADE (ruling) |
| (a) Task 13 re-review menores 1/3/4; Task 16 | só comentário, title e NBSP; corvo-quem-pode vermelho por cadeia de volta antiga (840000_down) | sim | não | faxina E→F |
| (c) M-2 | Programada recongela (troca total de cores / Aplicar) | sim | não | decisão do coordenador: fica |
| (c) M-3 | marcador `ordem_criacao_enviada_at = created_at` não depende da chave | sim | não | contar no Passo 0 do kit (ruling) |
| (c) M-4 | PA/PI sem Categoria recebe REF com sigla de interno | sim | não | pergunta ao dono (abaixo) |
| (c) M-5 | REF sem dígito → `ref_auto = ref‖'0'` | sim | não | faxina |
| (d) final M-1..M-4 | asserção vácua; premissas sem prova; `limpa()` engole erro; sem teste de CQ depois do acerto | sim | não | faxina de testes |
| (d) final M-5/M-6 | tabela dos `_down` antigos com critério misturado; comentários "Acessorio" (999710) e deadlock (999755) | sim | não | próxima regeração |
| (d) T1-M2, T2-M1..M3, T4 m-1/m-3/m-5 | travar sem JWT; nome de cor limpa; pedida malformada (0 casos); P0409 passageiro; `ciclo740.sh` | sim | não | Passo 0 conta os casos; faxina |
| (b) T1/T2 (`seguranca-b/progress.md:121`) | `seg-b-rls-todas`: caso vivo vira "pulado" se o filtro das `_bkp_` quebrar; helper `SET CONSTRAINTS ALL DEFERRED` | sim | não | faxina de testes |
| (b) T8 review M1–M3 | pino da S3d lido depois do `prepara`; títulos e comentários de teste falsos com a chave; anti-drift "nenhuma INVOKER grava produto" só casa SQL literal (conferido à parte no catálogo: nenhuma INVOKER grava `produtos_*`) | sim | não | faxina de testes |
| (b) T17 review M1–M3 | anti-drift não casa `UPDATE ONLY`/`MERGE INTO`; linha do relatório; tsc não cobre `tests/` | sim | não | aceitos (ruling) |
| (b) T7 M-2/M-3, T12, T15 | helper sem devolver timeouts; anti-drift do bk-3; sem gatilho de DELETE; status-only | sim | não | aceitos pelo coordenador |
| (b) T11 M-4, T13 M-3/M-5 | CHANNEL_ERROR sem conferir mensagem; doc | sim | não | faxina |
| (b) md5 `3b74e215` | aceito nas guardas da 804 | sim | não | M-4: fica, limpar na faxina |
| (b) T14 onda final (4 linhas do Passo 0/kit) | feitos na T17 (APROVA 0/0/3) | não | não | — |

## O que verifiquei
- 122 funções novas/redefinidas: md5 de arquivo × cópia (124 assinaturas), cadeia ANTES/DEPOIS das 33 passagens, diff dos corpos entre partes (linhas removidas), triplas de guarda migration × `_down` (17 pares), guarda do `994000_down` × md5 vivos.
- ACL: `proacl` e `has_function_privilege` (anon/public); `has_column_privilege` de `modelo_id`; 27 escritores de `produtos_*` (todos DEFINER); grep em `src/`; RLS das tabelas novas e das `_bkp_*`; gatilhos BEFORE de `modelos` e os de `fn_audit`.
- Leitura de `usePlanejamentoSave.ts:860-1015` (ordem grade inicial × criar produto; `ref` mandado).
- Suítes: 22 `obrig-*`, 12 `seg-b-*`, 11 `e2-grade-*`, `card-nasce-desenvolvimento`, `grade-programada`, `kanban-reprovado-gate`, um por vez.

## Perguntas (para quem decide)
1. I-1: corrigir pela guarda da 999500 (recomendado) ou só pelo doc/kit com `999700_down` no meio da religada?
2. (c) M-4: card comprado criado sem Categoria pode receber REF com a sigla de interno, ou a REF do comprado só vem do produto?
3. Pendências de segurança que a (b) não pegou (6B m-1 e "esvaziar preço exigido por gravador solto"): viram frente própria depois do Deploy E?
