# Revisão Opus da correção do Passo 0 (diff 711faaf4..0765cf01) — 28/dez

`.claude/equipe/projeto.md` não existe nesta worktree. Li o do projeto principal (`PLM + Criação/.claude/equipe/projeto.md`). Não há `revisor-forte.md`.
A lente React não se aplica: a mudança não toca `src/`.

## Veredito: APROVA

Resumo: as 3 causas foram corrigidas sem afrouxar nada além do pedido.
- O texto alternativo só vale para o `_seg_exige_pagina` e só para o md5 exato do texto da migration original.
- A linha 707 é fail-closed e o critério novo foi provado: o `supautils.policy_grants` deixa um papel que não é dono criar e apagar policy, inclusive pelo `EXECUTE` dentro de `DO`, como a 999805 faz.
- O PRE-IDA do `passo0.sh` continua saindo com código diferente de 0 em qualquer problema.

Não há achado CRÍTICO nem IMPORTANTE. Os 2 MENORES abaixo não abrem nova rodada.

## Achados (só MENOR)

1. **MENOR — `savepoints/deploy-e/kit/passo0.sh:113` e `ida.sh:120`: a linha nova 713 (INFO) não aparece na execução real.**
   - O filtro imprime só `| PARE|PARE-RT|ALERTA|AVISO`, e nada guarda a saída inteira do seg_b.
   - Se a 707 voltar a dar PARE-RT na produção, o valor dela mostra `supautils.policy_grants=false`. Esse valor não diz se o ajuste estava ausente ou ilegível, se não era JSON válido, ou se a lista não tinha `realtime.messages`, que é justamente o diagnóstico pedido no brief.
   - Não muda nenhuma decisão: a 707 continua fail-closed.
   - Correção curta (opcional): imprimir também a linha cujo item é `realtime.messages na lista de supautils.policy_grants`, ou pôr o motivo dentro do valor da 707.
   - Não é "leitor esquecido" (R4.11): nenhum contrato ou campo mudou de sentido e nenhum leitor decide com base na 713. A decisão continua na 707, que aparece. Falta só o diagnóstico, por isso fica MENOR.
2. **MENOR — `supabase/consultas/seg_b_passo0.sql` (`rt_pg_v`/713): num Postgres sem `pg_input_is_valid` (anterior ao 16), a 713 diria "nao e JSON valido" quando, na verdade, falta a função de validação.**
   - Fica fail-closed (707 = PARE-RT).
   - Pelo que os documentos registram, a produção é Postgres 17.6: o plano de setembro em `docs/superpowers/plans` diz "Postgres 17.6 (Supabase próprio)", e o backup exige `pg_dump` 17. Na prática não acontece.

Também vale registrar, sem ser achado: `kit-review.md` e `kit-report.md` ainda citam `SITE_REF 548c8557`. É só texto.

## Respostas às perguntas do coordenador

**1. O texto alternativo abre só o caso pedido?** Sim.
- Só a linha de `_seg_exige_pagina` tem `alt`; as outras 6 têm NULL. `vivo = NULL` dá NULL, e o CASE cai nos ramos de antes, sem mudança. Ausente continua INFO em `antes` e PARE em `janela`.
- O aceite exige o md5 exato do `pg_get_functiondef`, que cobre o corpo, `SECURITY DEFINER`, `search_path`, linguagem e tipo de retorno. Dono e ACL nunca foram conferidos aqui, nem antes da mudança, então nada afrouxou.
- Comparei o texto da migration 20261101100000 (linhas 183–200) com o texto vivo em `ensaiodeploye` (`ee2e3b2e`). São iguais, tirando as 6 linhas de comentário: mesmo comportamento.
- O `85eff003` é exigido por 10 migrations antigas (S3, bk, urg). Nenhuma migration, rollback ou estado do kit do Deploy E confere o `ee2e3b2e` como valor fixo: o grep só o acha num comentário da 999000 e no próprio seg_b.
- **O mesmo bug por outro caminho** (a preocupação 6 do agente, o `tenant_module_enabled` com `75cd1040` no cabeçalho da 999000 e `ddd46592` na 20261103148000): é só comentário.
  - A 998900 e a 999000 conferem `tenant_module_enabled` e `_seg_exige_pagina` só pela existência. Elas guardam o md5 vivo no início da transação (`app.obrig9989_md5`, 998900:66; `app.obrig9990_md5`, 999000:73) e na pós-condição comparam com esse mesmo valor (998900:263; 999000:248), não com um md5 fixo. Por isso aceitam qualquer texto da produção.
  - Procurei também as guardas com md5 fixo em função (`to_regprocedure(...)` comparado a um literal) nas migrations 993000 a 999808. Achei 6 funções: `_auditoria_numjson_ok`, `_kanban_restaurar_destinos`, `fn_grade_programada_nasce_dev`, `fn_modelo_nasce_desenvolvimento`, `fn_modelo_ref_auto` e `salvar_config_loja`. As 6 estão no `estados.tsv`/`passo0.sql`, que já casaram na produção (os 204 objetos na posição 0).
  - Essa busca não pega as guardas que leem o md5 numa variável antes de comparar. A cobertura completa delas foi das 2 revisões anteriores do kit.

**2. A linha 707 / `policy_grants` é fail-closed?** Sim, em todos os casos.
- **Ajuste ausente ou ilegível:** a guarda de `pg_settings` impede o ERRO do `current_setting`. Vazio ou só espaços viram NULL, e o resultado é falso.
- **JSON inválido:** é testado antes do `::jsonb`. O cast só roda dentro do CASE, e o `current_setting` não é dobrado como constante.
- **Formato inesperado:** se o topo não é objeto ou a chave não aponta para uma lista, o resultado é falso. O resultado final é `IS TRUE`, nunca NULL.
- **Papel com maiúscula ou aspas, ou `current_user` diferente:** a comparação é exata pelo nome cru. Papel fora da lista dá falso. Não conferi no código do supautils como ele compara. O papel do kit é `postgres` (minúsculo, sem aspas). No pior caso, um nome estranho daria um OK falso na 707, e a 999805 seria desfeita inteira (ver abaixo).
- **Linha nula:** valor nulo na 707 cai em `n_nulo`, que vira PARE. A 707 nunca fica nula, porque `eu_super` passa por `coalesce`.
- **Prova do mecanismo:** criei a base `revforte_pg` (`CREATE DATABASE … TEMPLATE ensaiodeploye`), testei com BEGIN/ROLLBACK e apaguei a base. O `postgres` não é superusuário e não é membro de `supabase_auth_admin`, que é o dono de `auth.audit_log_entries`.
  - Tabela que está na lista do `policy_grants`, `CREATE POLICY` direto: funcionou.
  - A mesma tabela por `DO $$ … EXECUTE 'DROP POLICY IF EXISTS …'; EXECUTE 'CREATE POLICY … realtime.topic() …' $$`, repetido 2 vezes, com o DROP de uma policy que já existia: funcionou.
  - Controle negativo, `auth.schema_migrations`, que tem o mesmo dono e não está na lista: `must be owner of table schema_migrations`, tanto direto quanto por `DO`.
  - Conclusão: é o `policy_grants` que libera a operação, e ele vale também para o `EXECUTE` dentro de `DO` (a 999805, linhas 163–168) e para o DROP da `_down`.
  - O `LOCK TABLE` continua coberto pela 708.
- **Risco que sobra:** a versão do supautils da produção pode ser outra. Se a 707 der OK e o `CREATE POLICY` falhar mesmo assim:
  - a 999805 é uma transação só (BEGIN…COMMIT) e é desfeita inteira;
  - o 42501 não é repetido: o `aplica_sql` (lib-kit.sh) só repete 55P03 e 40P01; qualquer outro erro cai em "erro fora de 55P03/40P01 em <migration> = PARE e avise";
  - a ida para em MEIO-IDA, depois da 999804;
  - o trap do `ida.sh` diz para avisar o coordenador e usar `./volta.sh` se ele mandar;
  - o site 69º segue compatível.
  Ou seja, o kit trata esse caso.

**3. O PRE-IDA do `passo0.sh` é fail-closed?** Sim.
- Erro de psql no seg_b ou na e2, veredito fora do formato, PARE ou PARE-RT, veredito da e2 diferente de OK e linha 1 da 5a diferente de `ok`: cada um gera `anota_pare`, e no fim `pare` sai com exit 1.
- Saída da e2 sem `>>> VEREDITO`: o `grep` falha. Com `pipefail` e `set -e`, a atribuição `E2V=` aborta, e o trap imprime "VEREDITO PARE" com exit diferente de 0. Só a lista final de motivos se perde, e os motivos já foram impressos um a um.
- Pin errado: `confere_file_pin` chama `die`.
- Os pipelines só de exibição terminam em `|| true`, inclusive no SIGPIPE do `head`.
- Rodar a e2 depois de o seg_b falhar não grava nada: a sessão tem `default_transaction_read_only=on`.
- Não achei caminho que saia com exit 0 tendo problema.
- O diff só mexe no bloco `[ -z "$MODO" ] && [ "$SIT" = "PRE-IDA" ]`. `--volta` sai antes das definições novas, e MEIO-IDA, POS-IDA, VOLTANDO, VOLTOU e `--so-banco` ficaram iguais.

**4. SITE_REF de `548c8557` para `e658713f`:** sem problema.
- Na árvore do site (o kit exclui `savepoints/`, `docs/` e `.superpowers/`), entre os 2 refs só mudou `supabase/consultas/seg_b_passo0.sql`. Nenhum arquivo de `src/` nem do vite importa `supabase/consultas`, então o build da cópia limpa sai igual.
- Os commits depois de `e658713f` só tocam pastas excluídas, então `HEAD` e `SITE_REF` não divergem na árvore do site.
- A lista EXPECT do `pins.txt` é igual a `git diff efe1d315 HEAD` na árvore do site.
- Os sha256 do seg_b (`d6955ccb…`) e do `passo0.sql` conferem com o `pins.txt`.
- O ensaio do portão feito no ref antigo continua valendo como prova. Repetir é opcional.

**5. Consultas do agente no banco `postgres` local:** nenhum efeito.
- Foram SELECT e `show`, sem escrita e sem trava duradoura. Foi só uma quebra da regra do brief, que o próprio agente declarou.
- A `ensaiodeploye3` já não existe, e o `_seg_exige_pagina` da `ensaiodeploye` continua no texto `ee2e3b2e`.

## O que verifiquei
- Li o brief, o relatório, o diff inteiro (`passo0.sh`, `pins.txt` e `seg_b_passo0.sql`), o fim do seg_b (contagem do veredito e `n_nulo`), a 999805 e a `_down` dela, o `ida.sh` (portão `janela`, parada e retomada) e as funções `roda_consulta`, `segb_ultima`, `e2_veredito`, `e2_5a_linha1`, `mostra_falha_passo0` e `prepara_copia_de_build`.
- Comparei o `ENSAIO-SAIDA-final2.txt` com o `final` inteiro (`diff` com `sed -E`, que tira data, hora, base e tempos). Só mudaram o HEAD (`8bd66d02` para `e73a2de6`) e o SITE_REF. O ensaio terminou em "TUDO CONFERE".
- No banco local:
  - Na base `postgres` fiz só consultas de catálogo: a lista de bases e o `pg_stat_activity`, para ver se a `ensaiodeploye` estava sem conexão. Rodei dali também o `CREATE DATABASE revforte_pg TEMPLATE ensaiodeploye` e o `DROP DATABASE revforte_pg`.
  - Na `ensaiodeploye` fiz só leitura (`BEGIN READ ONLY`).
  - Os testes de policy foram na `revforte_pg`, com ROLLBACK, e ela já foi apagada.
  - Não toquei na produção, em `~/.sistrama` nem nas portas, e não editei nenhum arquivo do kit.

## Pergunta ao coordenador
- Quer que a linha 713 apareça na saída do Passo 0 (MENOR 1) antes da próxima tentativa na produção? Ela só ajuda a diagnosticar se a 707 der PARE-RT de novo.
