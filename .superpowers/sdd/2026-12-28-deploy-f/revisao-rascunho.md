# Revisão Opus do rascunho do Deploy F (CQ do PCP), 28/dez 14h45 (-03)

- Commit revisado: `c7d79a84` (branch `deploy-f/integra`), base `228027d1` (70º no ar).
- Nota de regras: `.claude/equipe/revisor-forte.md` não existe, valeram só `projeto.md` e as regras gerais. A lente React não se aplica, porque a mudança só tem SQL e documentos.
- Banco usado: uma base minha, `revcqpcp`, feita por `pg_dump` + `pg_restore` do `postgres` local (2 erros de FK já conhecidos). Foi apagada no fim. O banco `postgres` da cópia local foi só lido, e a produção não foi tocada.

## Veredito: RESSALVAS. Recomendação (A): aproveitar as migrations e corrigir os 4 pontos IMPORTANTES de banco. O PLANO precisa ser reescrito.

Não há achado CRÍTICO. A segurança de acesso está certa e foi provada. Faltam 4 correções de banco e 1 reescrita do plano.

---

## 1. O desenho cumpre as decisões do dono?

Ele cumpre o que o dono decidiu:
- aba CQ no PCP;
- os 5 filtros;
- os agrupamentos por tecido e por confirmado × pendente;
- o Sheet com nome, molde, REF, proporção e grade real;
- a tabela "Medidas da Peça" com as 5 linhas fixas, linha manual e células digitáveis;
- Confirmar, Cancelar e Reabrir;
- só produto recebido na Expedição;
- permissão própria;
- P1 (Editar faz tudo) e P2 (PP, PA e PI por interruptor, Acessórios desligado).

Coisas que o desenho INVENTOU sem pedido registrado (são perguntas ao dono, não defeitos):
- `spec:43`: botão **"Salvar"** (rascunho sem confirmar). O dono pediu "Confirmar e Cancelar".
- `spec:34`: agrupamentos extras **"Status + Tecido"** e **"Lista simples"**, e **busca por REF/Nome** (`spec:32`), além da miniatura da foto com zoom (`spec:36`).
- `spec:23-24`: regras de Acessórios que o dono não ditou. São três: coluna única `UN`, as 5 linhas fixas somem, e Acessórios exige também o interruptor da família ligado.
- `spec:17`: "o erro do Dashboard foi movido para o Deploy H". Não há registro dessa decisão na memória nem em `cq-e-direcionamento.md`.
- Confirmar sem nenhuma medida é permitido (provado). O dono não disse se pode.

O que o desenho deixou de fora:
- O que acontece com o CQ do PCP quando a Expedição é desfeita (achado I4).
- O que a Auditoria mostra em cada ação. A pergunta (2) do dono, "só confirmar o que aparece", ficou sem resposta (achado I3).
- Qual Categoria vale: `modelos` tem `categoria_principal_id` e `categoria_secundaria_id`, e o desenho só diz `categorias_produto.nome`.
- Como se chega ao "grupo Acessórios" de um modelo. `ehGrupoAcessorio` recebe o NOME do grupo, e `modelos` não tem `grupo_id`.
- `docs/regras/cq-e-direcionamento.md:113` ainda diz "Em aberto" para P1 e P2. As decisões de 28/dez só estão no desenho.

## 2. As migrations, conferidas no banco real

Tudo o que foi PROVADO e está certo:
- **Volta LIFO funciona:**
  - `_down_drop` antes do `_down` recusa;
  - com a 999910 viva, o `_down_drop` recusa ao varrer `prosrc`, que inclui comentários (`_auditoria_numjson_ok`);
  - `999910_down` → `999900_down` → `_down_drop` termina limpo: 0 tabela, 0 coluna `cq_pcp_*`, 0 função;
  - `salvar_config_loja` volta a `e7133f6e` e `_auditoria_numjson_ok` volta a `9f2df315`.
- **Ida:** a ida sobre o 70º passa nas pós-condições e é idempotente (aplicada 2×). A ida por cima do NEUTRO (depois do `_down`, sem o `_down_drop`) NÃO foi testada: entra nos testes da migration corrigida.
- **Guardas por md5:** batem com o estado da CÓPIA LOCAL. A lição do Deploy E (`deploys-e-volta.md`) diz que o texto e os papéis da produção podem diferir, então o Passo 0 do kit do F tem de conferir. As pós-condições conferem DEFINER, `search_path`, ACL e RLS sem FORCE, REPLICA IDENTITY FULL, ausência de UNIQUE, os 4 gatilhos, a publicação e o texto da policy.
- **`salvar_config_loja` é sucessora fiel do 70º.** O diff contra `pg_get_functiondef` de `e7133f6e` dá só 3 trechos: +4 chaves em `c_permitidas` (37→41), +1 `WHEN` booleano (`cq_pcp_config_invalida`, ASCII) e +4 linhas no `UPDATE`. Nenhuma chave foi perdida.
- **Acesso:**
  - leitor sem permissão → `42501 sem_permissao_pagina`;
  - só Ver → lê a linha (1) e não grava nem reabre (`_seg_exige_pagina` = `user_can_edit`);
  - Editar → grava;
  - admin de outra loja → `P0002 nao_encontrado: modelo`;
  - usuário de outra loja e leitor sem permissão leem 0 linhas;
  - `INSERT` direto → `permission denied`, e `_core` direto → `permission denied`;
  - `anon` sem EXECUTE;
  - módulo `producao` desligado → `modulo_desligado: producao`.
- **Gate `cqLiberado` no servidor:**
  - modelo sem CQ confirmado → `cq_pcp_expedicao_pendente`;
  - Pelas regras, PA/PI passam pelo mesmo caminho (NÃO testado com um PA/PI): o recebimento da OC cria `cad` + `controle_qualidade` pendente (`produto-acabado-importado.md:36`), e o CQ só entra depois que a Expedição confirma.
- **`rev`/P0409:**
  - 2º gravador com `rev` velho ou `NULL` → `P0409 conflito_versao: cq_pcp`;
  - Salvar em confirmado → `cq_pcp_ja_confirmado`;
  - Reabrir mantém as medidas.
- **Autor na Auditoria:** `user_id`/`user_nome`/`modelo_id` preenchidos, área `pcp_servicos`. Com a 999910, `linhas` e `rev` aparecem sem máscara para quem não vê custo (`_auditoria_dados_mascarados`).
- **Loja:**
  - `fn_seg_loja_fk('modelo_id:modelos')` existe no INSERT e no UPDATE, com o mesmo formato das 6 tabelas cobertas;
  - FK para `tenants` sem cascata (igual às outras 81);
  - `modelos` em cascata (igual às outras 25);
  - `_wipe_tenant_core` limpa a tabela nova.
- **RAISE:** todas as mensagens novas são ASCII.

### IMPORTANTES

**I1. A validação das medidas deixa passar quando falta uma chave (falha aberta).** `999900:826,835,843,847,851,862`.
- **Defeito:** `jsonb_typeof(v_it -> 'chave') <> 'string'`, `v_chave !~ …`, `jsonb_typeof(v_it -> 'manual') <> 'boolean'`, `IF NOT v_manual AND …`, `jsonb_typeof(… 'medidas') <> 'array' OR …` e `jsonb_typeof(v_med -> 'tam') <> 'string'` viram NULL quando a chave falta, e o `IF` não dispara.
- **Prova** (Editar, transação desfeita):
  - `salvar_cq_pcp(modelo, '[{}]')` gravou `[{"chave":null,"manual":null,"rotulo":null,"medidas":[]}]`;
  - `[{"chave":"qualquer_coisa","rotulo":"X","medidas":[{"cm":5}]}, {"rotulo":"Y","manual":true,...}, {"chave":"z","rotulo":"Z","manual":true}]` com `_confirmar=true` gravou `status=confirmado`, com `manual:null`, que pula a recusa `chave_padrao`, `tam:null` e `chave:null`.
- **Por que nada pega:** o formato "canônico fixo" do desenho (`spec:58-60`) fica furado e o leitor recebe nulos. Só quem tem Editar consegue, e só na própria loja.
- **Correção:**
  - trocar por `IS DISTINCT FROM 'string'|'boolean'|'array'`, inclusive em `rotulo` e `medidas`;
  - `v_chave`/`v_tam` NULL = recusa;
  - teste que omite cada uma das 6 chaves, uma de cada vez.
- **Efeito na ida:** o md5 do `_core` muda, então os DEPOIS/NEUTRO têm de ser recalculados (ver "Passo antes da correção").

**I2. Com a 999900 viva, o freio dos campos obrigatórios não se solta mais.** `20261231999500_obrig_inicio_kanban.sql:58` aceita em `salvar_config_loja` só `c7bedf2d`, `3ec8cdbd` e `e7133f6e`.
- **Regra afetada:** `campos-obrigatorios.md:30` manda "Soltar o degrau 2 = reaplicar a 994000 E DEPOIS a 998600 E DEPOIS a 999500 E DEPOIS a 999600".
- **Prova:** em `revcqpcp` com a 999900 viva, `994000_down` (freio) → `994000` → `998600` → `999500` recusou com `obrig9995_fn: public.salvar_config_loja … md5 7bfbf7431d63bddab711878ce6adefb5`. A produção ficaria com o freio meio solto, e a saída seria desfazer o CQ do PCP.
- **Correção:** fazer o que a 999700 fez:
  - a guarda da 999500 aceita `7bfbf743…` como sucessor e não redefine a função;
  - caso `sucessor_999900` em `obrig-inicio-kanban.test.ts`;
  - `SUCESSORAS_POS_OBRIG` (`obrig-helpers.ts`) e `LOSSG_SUCESSORAS` (`lossg-helpers.ts:330`);
  - nota em `campos-obrigatorios.md`/`deploys-e-volta.md`.
- **Outros arquivos que fixam `e7133f6e`:** `card-nasce-desenvolvimento.test.ts`, `obrig-campos-integracao.test.ts`, `savepoints/deploy-e/kit/passo0.sql` e `estados.tsv`. O kit do F precisa do seu próprio Passo 0.

**I3. Confirmar no 1º gravar some da Auditoria, e Confirmar/Reabrir saem como "Editou producao_cq_pcp".** `999900:901-914` (INSERT já com `status='confirmado'`).
- **Prova:** gravar já com `_confirmar=true` gerou 1 linha `criar | Criou | "Criou producao_cq_pcp" | dados = NULL`, porque o `fn_audit` nunca grava `dados` em INSERT (padrão do sistema: 0 de 7400/3793/… linhas `criar` têm `dados`). Ninguém vê na Auditoria que houve confirmação nem quais medidas foram confirmadas.
- **Caso comum:** abrir, digitar e Confirmar direto é o uso esperado.
- **Regra quebrada:** "toda ação com autor" fica só com "Criou". Confirmar e Reabrir depois do 1º gravar aparecem como "Editou producao_cq_pcp", com nome cru da tabela.
- **Correção:**
  - no 1º gravar, inserir pendente vazio e fazer o `UPDATE` na mesma transação, para o `fn_audit` ter o de→para; ou gravar `_audit_acao('confirmou'|'reabriu', 'CQ do PCP', …)`;
  - mapear verbo/rótulo em `audit-legivel.ts`;
  - teste que confere o que aparece em cada uma das 3 ações.

**I4. O gate só vale na gravação: com a Expedição desfeita, o CQ do PCP continua "confirmado".** `999900:765-789` só em `salvar`. `_reabrir_cq_pcp_core` não tem gate, e nada em `controle_qualidade` toca `producao_cq_pcp`.
- **Prova:** CQ do PCP confirmado, depois `controle_qualidade.status = 'pendente'`. A linha seguiu `confirmado`. O Reabrir funcionou e o novo Confirmar recusou (`cq_pcp_expedicao_pendente`).
- **Caminhos reais que desfazem a Expedição:** `desmarcar_cq`, `_voltar_cq_para_servico_core`, o PCP zerar a grade (P-192 A) e `excluir_cad`, que apaga o CQ.
- **Efeito:** o item some da lista (`cqLiberado` falso) e volta depois "confirmado" com medidas de outra rodada.
- **Precedente:** `trg_rebaixa_lancado_cq` rebaixa o "Lançado" na mesma situação.
- **Correção:** depende do dono (pergunta 1 abaixo).

**I5. O plano não serve para executores sem contexto. Reescrever.** `docs/superpowers/plans/2026-12-28-cq-pcp.md`, 36 linhas, 6 tarefas.
- As tarefas 1 e 2 mandam "Escrever" arquivos que já existem (e com I1–I3 a corrigir).
- Não há interfaces: tipos e assinaturas de `src/lib/cq-pcp.ts`, forma do `select` da lista, chaves de query, contrato da RPC para o front.
- Não há nome de caso de teste nem critério de aceite por tarefa.
- A tarefa 3 junta cerca de 10 arquivos de áreas diferentes, e a tarefa 4 é a tela inteira + Manual + 4 arquivos de regra.
- Não diz que pôr `producao_cq_pcp` em `COBERTAS` quebra as contagens fixas `40`/`46` de `seg-b-loja-fk-drift.test.ts:124-125` (passam a 41/47). Hoje esse teste já falha na base com a 999900: `expected ['producao_cq_pcp.modelo_id>modelos'] to deeply equal []`.
- Não segue o modelo da equipe: 1 arquivo de tarefa por executor, TDD, revisão por tarefa.
- Correção: refazer como plano de tarefas pequenas, cada uma com arquivos, interface, testes nomeados e comando de verificação.

### MENORES
- `999900:765-789` copia o predicado de `_cq_liberado(cad_id)` em vez de chamá-lo. O resultado é igual hoje, mas a regra de `cq-e-direcionamento.md:20` e da invariante 6 é "não duplicar o predicado". Trocar por `public._cq_liberado(cd.id)` junto com I1.
- Os interruptores `cq_pcp_*` não valem no servidor. Provado com um modelo PP (`interno`): com `cq_pcp_pp/pa/pi` todos desligados, o Editar ainda gravou e confirmou (até com lista vazia). Pelo código, PA e PI se comportam igual, mas isso não foi testado. O desenho diz "só oculta", então isso é decisão, não defeito.
- `tam` não é conferido contra a grade do produto. O `rotulo` de linha fixa é livre (ex.: `busto` com rótulo "CINTURA"). A regra de Acessórios não existe no servidor.
- Salvar sem mudança sobe o `rev` sempre (pelo código, `999900:922`). Se isso também cria uma linha na Auditoria, não foi testado.
- A lista de erros do desenho (`spec:73`) não traz `cq_pcp_desativado` (neutras do `_down`) nem `cq_pcp_duplicado` (gatilho 1:1).
- `_down_drop:49-50`: `SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;` não serve para nada.
- `mod-antidrift.test.ts` já falha no 70º puro, sem a 999900 (`mod3_kanban_colecao … _avaliar_condicoes_kanban_core md5 bd6b4dcc`), igual com e sem o rascunho. Não é achado do F, mas impede provar os `DONOS` dos 2 wrappers por esse teste agora.
- **Estado da cópia local:** além da 999900, a **999910 também está aplicada** no `postgres` (`_auditoria_numjson_ok` = `0562e18f`). O pedido dizia que só a 999900 estava.

### Passo antes da correção (para quem coordena)
As correções de I1, I3 e do `_cq_liberado` mudam o md5 de `_salvar_cq_pcp_core`, e o wrapper pode mudar também. A ida corrigida vai RECUSAR no `postgres` local, que tem o texto do rascunho.

Antes de reaplicar, desfaça o rascunho ali na ordem LIFO:
1. `999910_down`;
2. `999900_down`;
3. `_down_drop` com `SET app.confirmo_apagar_cq_pcp='sim'`.

A tabela está vazia (0 linhas). Só quem coordena decide, porque a prévia 5190 usa esse banco.

## 3. Plano
Insuficiente. Precisa ser reescrito (I5). As migrations ficam e entram corrigidas como tarefa 1, com os testes de banco nomeados:
- falha aberta: 6 omissões;
- `sucessor_999900` da 999500;
- Auditoria das 3 ações;
- gate e rebaixa, conforme a resposta do dono;
- `COBERTAS` 41/47;
- `DONOS`;
- `SUCESSORAS`.

## 4. Recomendação final: (A)
Aproveitar as 2 migrations e os 3 inversos.

Por que (A):
- O esqueleto de segurança está certo e provado: wrapper+`_core`, REVOKE, RLS por loja + página, portão de módulo, Ver × Editar, loja na FK, `rev`/P0409, volta LIFO completa, `_down_drop` que varre comentários.
- `salvar_config_loja` é sucessora exata do 70º.

Os defeitos são pontuais:
- I1: trocar 6 comparações;
- I2: aceitar o sucessor na guarda da 999500 + testes;
- I3: mudar a ordem INSERT/UPDATE ou usar `_audit_acao`;
- I4: depende do dono;
- chamar `_cq_liberado`.

Reescrever do zero repetiria o que já está bom e provado. Depois das correções: recalcular os md5, refazer a volta e a ida numa base própria e passar pela revisão de banco de novo.

## Perguntas ao dono (pelo painel, uma por vez)
1. Quando a Expedição é desfeita depois de o CQ do PCP estar confirmado, o CQ do PCP volta sozinho a "pendente" (como o "Lançado")? Ou fica confirmado e só some da lista?
2. Pode Confirmar sem nenhuma medida preenchida?
3. O botão "Salvar" (rascunho sem confirmar) entra? Você pediu só Confirmar e Cancelar.
4. Acessórios: coluna única "UN" e sem as 5 linhas de roupa? E precisa também do interruptor PP/PA/PI ligado?
5. Os filtros usam a Categoria PRINCIPAL do produto?
6. Confirma que o erro do Dashboard saiu do F e foi para o Deploy H?
7. Auditoria: ao Confirmar e ao Reabrir, aparecem "Confirmou CQ do PCP" / "Reabriu CQ do PCP" com quem, quando e as medidas (de → para)?

## O que foi rodado
- `pg_dump` → `revcqpcp`.
- Volta LIFO completa 2×.
- Ida 2× (idempotente).
- Diff de `salvar_config_loja` contra o 70º.
- 4 roteiros SQL em transação desfeita, como `authenticated`/`anon` com claims de 6 usuários de 2 lojas: acesso, falha aberta, ciclo salvar/confirmar/reabrir, P0409, outra loja, módulo, interruptores, Auditoria e máscara, `_wipe_tenant_core`, Expedição desfeita.
- Sequência do freio 994000→998600→999500.
- `vitest`: `mod-antidrift`, `seg-b-rls-todas`, `seg-b-loja-fk-drift` e `realtime-publication-cobre-mapa` contra `revcqpcp`. `mod-antidrift` também no 70º puro.

`revcqpcp`, o dump e o log de restauração foram apagados no fim.
