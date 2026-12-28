# Revisão Opus do KIT do Deploy E (70º), antes de rodar em produção (28/dez)

Regras lidas: `PLM + Criação/.claude/equipe/projeto.md` (fica na pasta pai; na worktree não há `.claude/equipe/`). `revisor-forte.md` não existe. A lente React não se aplica, porque o kit é bash/SQL e não tem tela.
Revisado: `b777b501` (kit `e98a5926..b777b501`, base `4cac03fd`). `git diff b777b501..HEAD` em `savepoints/deploy-e/kit`, `supabase` e `docs/regras` está vazio.
**Os `.sh` do kit NÃO são pinados** (o `pins.txt` cobre só SQL, `passo0.sql` e `retrato.sql`). Este veredito vale para os scripts de `b777b501`: se o agente paralelo mexer num `.sh` depois disso, o trecho mexido precisa de nova revisão.

## Veredito: **APROVA COM RESSALVAS**
Não há nada CRÍTICO. Há 1 IMPORTANTE a corrigir antes de rodar em produção: **não rodar `./ida.sh` em produção antes dessa correção**. A correção é curta e fail-closed. O resto é MENOR (texto).

## Achados

### IMPORTANTE 1: o acerto ignora o PARE da linha 1 da parte 5a, e um preço FECHADO pode ser reescrito sem a palavra `REESCREVE-PRECO`
- **Onde:** `savepoints/deploy-e/kit/ida.sh:128-135` (`acerto_e2`). O kit só lê a linha 22 da 5a.
- **Fonte:** `supabase/consultas/e2_grade_passo0.sql:486-493`. A linha 1 da 5a ("funcoes da conta de preco com o MESMO texto da copia local (de 4)") sai com a nota `PARE: a conta da parte 5 foi escrita sobre o texto da copia local…` quando `n_igual <> 4`. As 4 funções são `_pa_recomputar_precos_modelo_core`, `_imp_recomputar_precos_modelo_core`, `_imp_custo_landed` e `_integracao_campo_travado`.
- **Por que nada mais pega:** essas 4 funções não estão no `estados.tsv`, porque o Deploy E não as muda (`grep` vazio). Também não estão na parte 2 (md5) do `e2_grade_passo0.sql` nem no `seg_b_passo0.sql`. Assim, nem o Passo 0 por posição, nem o portão `pre710`, nem o portão `janela` conferem o texto delas em produção.
- **Cenário:** uma dessas funções está em produção com texto diferente da cópia local. A conta da 5a é um SELECT que copia o texto da cópia local, então a linha 22 pode sair 0 mesmo havendo preço fechado a reescrever. O kit pede só `SIM`, e `_e2_grade_acerto_rodar('sim')` roda sem login: a guarda de preço fechado não barra (cabeçalho da consulta, linha 22). Os preços fechados são reescritos e o desfazer NÃO devolve preço. Dinheiro, sem a decisão do dono. O kit até imprime a linha com "PARE" (grep `^ *(3 |4 |5a )`), mas segue.
- **Correção curta (nos 2 lugares):**
  - (a) no `passo0.sh:109-115`, que já roda o `e2_grade_passo0.sql` em PRE-IDA: a linha 1 da 5a "vale desde já" (`e2_grade_passo0.sql:491`), então conferir ali faz o kit parar ANTES de gravar qualquer coisa;
  - (b) em `acerto_e2`, de novo, antes de qualquer pergunta: ler a linha `$1 ~ /^5a/ && $2 == "1"` (colunas `parte|n|contagem|pa|pi|nota`) e exigir `$4 == 4` e `$6 == "ok"`. Se não, `die` sem perguntar nada, no mesmo formato do `X` da linha 22 (`ida.sh:130`).
  Só com (b), o PARE apareceria na posição 25, com (a), (c) e (d) já aplicadas, o que ainda é seguro, porque o site 69º funciona com elas.
- **Conferido e sem defeito:** o `awk` da linha 22 leu `pa=3` numa linha sintética (resultado 3; com `pa` vazio e `pi=2`, resultado 2). A linha 22 (`dif_fechado`) já cobre as linhas 23, 24 e 27 (`e2_grade_passo0.sql:479`). As contagens são `count(*) FILTER` e nunca saem nulas.

### MENOR (não abrem nova rodada)
1. **"Horário calmo": o texto para o dono promete demais** (`README.md:15-16`): "por menos de 1 décimo de segundo cada". Isso só vale sem disputa. Com disputa, cada tentativa espera até o `lock_timeout` da migration (1,5 s na 993000; 3 s nas 999803, 999804, 999805, 999807 e 999808), até 3 tentativas com 6 s entre elas. Enquanto isso, o pedido de ACCESS EXCLUSIVE fica na fila e os logins novos esperam atrás dele. Sugestão: "normalmente menos de 0,1 s; com gente usando, até uns 3 s por tentativa".
2. **Texto das travas por passo** (`ida.sh:61-70` e a tabela do `README.md:45-51`), conferido contra `travas.txt`:
   - a 996000 sai como "só catálogo", e por isso não mostra a atividade do momento, mas segura SHARE ROW EXCLUSIVE em `modelos`, `modelo_etiquetas` e `produtos_*` (`travas.txt:8`);
   - a 999802 sai como SHARE ROW EXCLUSIVE, mas `travas.txt` diz "nenhuma";
   - a 999804 não cita o ACCESS EXCLUSIVE em produtos e itens de OC;
   - a 999700 não cita o SHARE ROW EXCLUSIVE em `modelos` e `modelo_grades`;
   - o README não cita a 996000 nem a 999801 (SHARE ROW EXCLUSIVE em 6 tabelas).
   É só texto: o Passo 0 (`passo0.sh:129`) já avisa do horário.
3. **Desfazer do acerto: a decisão é na hora da volta, e o texto não diz isso** (`README.md:37`, `volta.sh:64`). A volta sem `--desfazer-acerto` roda o `999760_down`, que apaga `_e2_grade_acerto_desfazer()` (`supabase/rollback/20261231999760_e2_grade_acerto_down.sql:3,32`). Depois disso, o kit não desfaz mais o acerto (só refazendo a ida). A flag também não fica gravada em `volta-em-andamento.txt`: uma volta retomada sem a flag não desfaz. Basta uma frase no README e no aviso do `volta.sh`.
4. **Referência morta** (`docs/regras/deploys-e-volta.md:186`): o texto ainda cita "As linhas do 'Kit da parte (b)' que falam em…", mas essas linhas foram trocadas pelo ponteiro do kit (obrigação 9).
5. **Posição inesperada DEPOIS de gravar: o kit não tem saída automática (fail-closed).** Depois de cada migration, a ida exige a posição esperada (`ida.sh:95`). Se a releitura não casar, a ida para e manda usar `./volta.sh` (`ida.sh:47`). Só que a volta recusa INESPERADO sem `volta-em-andamento.txt` (`volta.sh:47-51`), e a ida também recusa (`passo0.sh:88-92`). A regra do projeto diz "depois de gravar, a VOLTA do kit primeiro", mas aqui só sobra o coordenador fazer à mão. Não achei um gatilho concreto: conferi que as 14 funções com `REVOKE … FROM PUBLIC, anon` têm `GRANT EXECUTE … TO authenticated` explícito, e que nenhuma função nasce nas 7 migrations sem `REVOKE`. Não danifica dado (o site 69º funciona com o banco no meio). Sugestão: uma linha no README, "posição inesperada DEPOIS de uma migration = parar e chamar o coordenador; o plano B é o `_down` das migrations aplicadas, em LIFO, à mão, pelo log".

### Em andamento com o agente paralelo (não repito como achado)
- As 3 pendências de texto de `turnos/kit-passagem-t2.md` (inclui "a posição 0 saiu da cópia local; o 1º `./passo0.sh` real é o teste").
- Volta a partir do meio da ida e repetição por 55P03: escritas, mas ainda não ensaiadas.

## O que verifiquei (por foco)
1. **Nada grava sem SIM nem no estado errado.**
   - Há uma palavra por parte (a, c, d e b), `SIM` no acerto, `REESCREVE-PRECO` que o `--sim` não aceita (`ida.sh:134`), `VOLTA`, `CHAVE` e `SITE-NO-AR`.
   - O `--sim` só vale em ensaio (`ida.sh:28`, `volta.sh:26`, `chave.sh:18`, `portao-site.sh:20`).
   - O site no ar = 69º é conferido ANTES do backup e de qualquer SIM, inclusive na retomada (`ida.sh:177-184`). VOLTANDO e VOLTOU recusam.
   - A chave exige POS-IDA, m999800=DEPOIS, site ≠ 69º e site = marcador do `--no-ar` do mesmo modo e alvo (`chave.sh:23-39`).
   - `aplica_sql` usa `set +e` e `PIPESTATUS[0]`, e religa `set -e`. `roda_consulta` captura com `|| CONS_RC=$?` e todos os chamadores conferem. Não há `local x=$(…)` nas capturas.
   - As 34 migrations e todos os `_down`/`_down_drop` usados têm `BEGIN`/`COMMIT` e `SET` real de `lock_timeout` (conferido sem contar comentário); só o `999800_down` não tem, e o kit nunca o roda. Por isso "55P03 = nada mudou" é verdade.
   - As comparações por prefixo são contra vereditos fixos que não se sobrepõem: e2 `OK: todas no ANTES`; seg_b `- | VEREDITO | OK: PONTO DE PARTIDA CERTO`…`| OK` (`seg_b_passo0.sql:396-404`; PARE e PARE-RT casam com `passo0.sh:101-105` e `ida.sh:114-117`). A versão do site é comparada por igualdade exata.
2. **URL e senha.**
   - As funções de segurança são idênticas, função a função, às do kit do 69º, já usado em produção: `kit_ssl_efetivo`, `kit_confere_ca`, `alvo_e_producao`, `kit_pg_de_url`, `docker_com_pg`, `db_alvo_seguro`, `db_init`, `le_versao_ativa`. Fora delas, só muda o prefixo do arquivo temporário.
   - A URL vem só de `~/.sistrama/producao-db-url`, com permissão 600/400, e `/tmp/dburl*` é recusado.
   - TLS é `verify-full` com o certificado fixado, dono e pasta conferidos; só `KIT_SSL=verify-ca` é aceito como alternativa.
   - A senha vai por PGPASSFILE temporário 600, apagado no EXIT. O docker recebe `-e PGPASSWORD` sem o valor na linha de comando.
   - Em ensaio, URL que cite o ref de produção é recusada e o banco tem de se chamar `ensaio*`.
   - Os erros do psql no Passo 0 escondem o servidor.
3. **Ordem, LIFO, retomada, 999800 e acerto.**
   - CADEIA de 33 posições (a, c, d, 801–808, 890), com a 999800 fora. A volta é 890_down → site → 808…801 → [desfazer do acerto] → 760…993000, com `_down_drop` só nas 998900 e 999000.
   - O gerador garante que todo passo muda o retrato e que estados iguais só ocorrem com o mesmo conjunto aplicado (34 = 32 e o noop 48).
   - O portão `pre710` só roda antes da 999710, e o `janela` só antes da 999801.
   - A 999808 é repetida sozinha (`aplica_sql`; ensaio 8b). O kit não pula migration por "JÁ APLICADA".
   - A 999800 só é pulada com `bkp_sem_rls = bkp_com_grant = 0`, que é exatamente o efeito dela (li a migration); a guarda de tabela sem RLS fora das `_bkp_` está no portão `janela` (parte 1).
   - O acerto roda uma vez só (backup > 0 = não repete), e o desfazer vem antes do 999760_down.
4. **Travas:** `travas.txt` medido. O texto tem só os desvios do MENOR 1/2.
5. **Produção ≠ posição 0:** `cadeia_casa = nenhuma` dá INESPERADO e PARE no Passo 0 completo, antes do backup e de qualquer gravação, com as linhas DIFERENCA (`passo0.sh:88-92`; `ida.sh:150`). É fail-closed. Só ACL, policy e texto de objetos que o deploy toca entram na conta.
6. **Portão do site:**
   - build numa cópia limpa no SITE_REF, com marca e recusa de apagar fora de `~/deploy-build/deploy-e`;
   - `.env` com `VITE_SUPABASE_URL` exata, `dist` sem host local, sem outro Supabase e sem segredos (com variantes);
   - 6 fontes do Mural, Worker gzip menor que 2950 KiB (2759 no ensaio), `--dry-run` real;
   - versão ativa a 100% = `45dc2f7e-e9e5-4389-90b2-ed871399cf75`;
   - `--no-ar` confere os assets servidos contra o build.
   O `diff` contra o portão do 69º mostra só nomes e as 2 travas novas de m999800.
7. **Obrigações 1–9:**
   - 1: partes 1, 2 e 7 do `seg_b_passo0.sql`, com PARE e PARE-RT;
   - 2: E2 `pre710` (desvio do brief registrado no README) e seg_b `antes`/`janela`, com rc 0 E veredito;
   - 3: só a 808;
   - 4 e 5: README "Para o dono" (Allow public access LIGADO, senha opcional, P2b);
   - 6: `corvo460_citam_kanban_transicoes` + README;
   - 7: README "Volta" + cabeçalho do `volta.sh`;
   - 8: README aponta os 2 arquivos, que existem;
   - 9: ponteiro em `deploys-e-volta.md`, com "em construção" mantido.
   Todas presentes. A ressalva é só o MENOR 4.
8. **README "Para o dono":** em português simples, sem senha e sem endereço. Faltam só os MENORES 1 e 3.

**O que rodei (tudo só leitura):**
- `./repin.sh --check`: OK, pins em dia, `SITE_REF 548c8557`, 92 FILE e 495 EXPECT; o `passo0.sql` é a montagem atual.
- `git diff b777b501..HEAD`: vazio.
- Teste do parser da linha 22 com uma linha sintética.
- Leitura das listas do acerto do ensaio (`$TMPDIR/backup-deploy-e-local-ensaiodeploye/acerto-e2-lista-*.txt`).
- `grep` de `BEGIN`/`COMMIT`/`lock_timeout` (sem comentário) nos 34 pares migration/rollback.
- Pareamento por assinatura dos `REVOKE … FROM PUBLIC, anon` com os `GRANT … TO authenticated` (14 de 14).
- `git merge-base --is-ancestor 548c8557 5d075658`: OK.
- `diff` contra o kit do 69º.
Nada contra produção, nada em `~/.sistrama/`, nenhum arquivo do kit alterado.

## Perguntas ao coordenador
0. **Quem refaz as seções 9–11 do ensaio** (portão do site em modo ensaio, `--no-ar` simulado, chave com marcador real e volta) antes do deploy? O 3º ensaio para no banco (`ENSAIO-SAIDA.txt:310`), e essas seções não estão na lista do agente paralelo. O `portao-site.sh` mudou em `95869a86`, depois do único ensaio dele (o 1º, HEAD `5d075658`). O código do site é o mesmo: `548c8557` é ancestral de `5d075658` e não há commit de site depois dele. Não muda o veredito, porque o portão não publica e para sozinho; ainda assim, refazer antes é o certo.
1. Como o kit será alimentado em produção? Os `read -p` não exigem terminal (`[ -t 0 ]`). Se as respostas forem mandadas por pipe, `REESCREVE-PRECO`, `VOLTA` e `CHAVE` não podem estar pré-digitadas: a palavra do preço é decisão do dono, na hora em que a lista aparece.
2. O plano B do MENOR 5 (posição inesperada depois de gravar) fica só no README ou o coordenador quer um modo do `volta.sh` para isso? Minha sugestão é só o texto.
