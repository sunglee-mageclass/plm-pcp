# Tarefa 8 (parte b, Deploy E) - relatorio: a CHAVE `20261231999890_seg_b_vinculo_so_rpc`

**Status: BLOCKED por limite de ferramentas (~60), com a entrega quase toda pronta. Falta UMA edicao de 1 linha (abaixo, "O que falta").**
Prefixo escolhido para erros/guardas: `segb890_` (`segb890_dep`, `segb890_pos`, `segb890_down_pos`), usado em tudo. A 999804 recusa o proprio `_down`/`_down_drop` com `segb804_chave_viva` olhando o PRIVILEGIO (`has_column_privilege`), nao o numero: provado verde com o arquivo REAL da 999890.

## Commits
- `f4795eb9` test(seg-b): helpers da chave (`comVinculoDireto`, `segbChaveViva`, `desfazSegB890SePreciso`, `reaplicaSegB890`) em `seg-b-helpers.ts` (SO acrescentado) + `seg-b-804-helpers.ts` desfaz a chave antes do proprio `_down` (feito primeiro, por causa da T12).
- `697d290e` fix(seg-b): vinculo produto x card so por RPC (999890): migration, `_down`, teste novo e os ajustes dos testes existentes.

## Passo 1 - sondagem do estado real (cópia local)
- `relacl` de `produtos_acabados`/`produtos_importados`: `{postgres=arwdDxtm, authenticated=r, service_role=arwdDxtm}` (sem UPDATE de tabela). `attacl`: `modelo_id` e `mix_id` com `authenticated=w` (formato POR COLUNA). anon e PUBLIC sem UPDATE. Nenhuma coluna gerada. => a migration usou o ramo `REVOKE UPDATE (modelo_id)`; o ramo "GRANT de tabela" (formato possivel em producao) e provado em teste (PA e PI, com PUBLIC tambem).
- Funcoes que gravam produtos_*: 14 em `public` citam UPDATE (`_criar_card_produto_*_core`, `_criar_produto_no_card_core`, `_e2_grade_acerto_desfazer`, `_grade_comprado_card_para_produto`, `_grade_comprado_oc_para_produto`, `_mural_decidir_troca_core`, `_replicar_produtos_*_core`, `_salvar_produto_*_core`, `fn_modelo_espelho_*`, `fn_preco_comprado_por_insumo`): TODAS `SECURITY DEFINER`. INVOKER que grava produto: NENHUMA (teste anti-drift novo).
- `src/` (refeito com aspas apos o erro do zsh na 1a tentativa): nenhum `.update(` em `produtos_acabados/importados`; `modelo_id: null` so em payload de vaga do Plan. Tecido (RPC) e valor padrao de formulario (`produto-importado/shared.ts:178`); `catalogo.ts:319/329` so SELECT; multilinha `.update(` com `modelo_id` fora do Plan. Tecido: vazio. `criar_produto_no_card` e chamado em `useRevendaPlanejamento.ts`, `produto-sem-card.ts`, `usePlanejamentoSave.ts`. => nenhuma tela liga/desliga por UPDATE direto: a prévia 5190 (codigo da deploy-e) nao quebra com a chave.
- `tests/`: grep refeito (cresceu desde o brief): alem dos 15 arquivos do brief, entraram `seg-b-criar-e-ligar(.corrida)`, `seg-b-produto-grade-real` (T12), `tamanho-em-cards`, `direcionamento-plano-comprado`, `card-nasce-desenvolvimento`, `lacrado-excluir-comprado`, `categoria-card-produto`. Em vez de classificar so por leitura, apliquei a chave na copia e rodei CADA arquivo (fase A); depois desfiz a chave e rodei os que falharam (fase B = linha de base) e comparei por nome de teste.

## Passo 2/3 - RED / GREEN (`tests/integration/seg-b-vinculo-so-rpc.test.ts`, 17 testes)
RED (sem migration): 16 de 17 falharam por `ENOENT` do arquivo (o anti-drift INVOKER ja passava). GREEN com a migration aplicada em transacao: 17/17 (depois de eu remover do proprio teste uma assercao errada de `nome`: o `authenticated` so atualiza `mix_id`/`modelo_id` nessas tabelas). Cobre: PA e PI x admin da loja e comum: `modelo_id` = card da loja / NULL / `= modelo_id` / junto de outra coluna -> `42501 permission denied for table` e nada muda; `mix_id` segue (1 linha); `criar_produto_no_card` e `criar_card_produto_*` seguem ligando; ciclo ida -> `_down` (UPDATE direto volta e passa pelo gatilho; card de outra loja recusado pelo gatilho, nao pelo privilegio) -> ida; privilegios (authenticated/anon/PUBLIC sem `modelo_id`, mesmas demais colunas); formato GRANT de TABELA (authenticated + PUBLIC); idempotencia; guarda `segb890_dep`; M-2 com a chave REAL (`_down` e `_down_drop` da 804 recusam `segb804_chave_viva`, passam depois do `_down` da 999890); `comVinculoDireto`/`segbChaveViva`.

## Passo 5 - destino de cada teste (fase A com a chave viva x fase B sem ela)
| Arquivo | Resultado | O que fiz |
|---|---|---|
| `e2-grade-anti-drift` | A: 17 falhas so por causa da chave; B: 0 | `passoAuth` chama `comVinculoDireto` quando o SQL mexe em `modelo_id` de produtos_* (cobre as linhas 401-700); PINO (311-316) le `segbChaveViva` ANTES de tudo: `["mix_id"]` viva / `["mix_id","modelo_id"]` sem. Depois: 37/37 |
| `espelho-ref-ao-vincular` | A: +5 por causa da chave; B: 3 ja vermelhas | `vincularComoSheet` chama `comVinculoDireto`. Depois: 3 falhas = as da linha de base (`medios_r14_sku18`, nao e da chave) |
| `obrig-trava-direta` | A: 1 (linha 1415); B: 0 | `comVinculoDireto` antes. Depois 98/98 |
| `seg-b-criar-e-ligar` | A: 4 (a `_down` da 804 recusa com a chave); B: 0 | `prepara` chama `desfazSegB890SePreciso`. Depois 22/22 |
| `seg-b-criar-e-ligar-corrida` | A: 4; B: 0 | as sessoes A/B sao `authenticated` COMMITADAS na copia compartilhada (nao da para GRANT so na txn): `disparaLiga` roda a LIGA como DONO do banco (RESET ROLE, JWT mantido). A ordem das travas (FOR SHARE do card, linha do produto) e a mesma. Depois 13/13 |
| `integracao-4-trava` | passa com a chave viva (20/20) | SEM mudanca: o `falha` e dono do banco (o erro esperado e `42501 integracao_travado`, nao de privilegio). Desvio do brief (173/192) |
| `sku-automatico:470` | arquivo VERMELHO em A e B (24 falhas, `codigo_sku_duplicado: AM`, dado da copia) | SEM mudanca: o `falha` de la roda como dono do banco (sem `SET ROLE`). Desvio do brief |
| `lacrado-pedido` | VERMELHO em A e B (32/32, `lacrado500_dep` md5 de `_exportar_produtos_core`, outra frente) | editado SEM poder ver verde: teste 14 chama `comVinculoDireto` depois do `aplica`; pino do 15 (701) usa `segbChaveViva` lido antes do `aplica`. md5 NAO consertado |
| `seg-s3d` | VERMELHO em A e B (16/20, `dlr840_down`/`lossg440_down`, outras frentes) | editado SEM poder ver verde: `prepara` le `segbChaveViva` antes do `aplicaS3d` e reaplica a chave depois; pino de colunas por `segbChaveViva`; linha 643 chama `comVinculoDireto`; `aplicaS3d`/`voltaS3d` (seg-s3d-helpers) desfazem a chave antes (LIFO: a ida da S3d devolve o GRANT e confere ACL exata) |
| `seg-s5` / `seg-s4` | VERMELHOS (9/9 e 13/13); sem linha de base sem a chave | descoberta da varredura: o `_down` da S5 recusa `s5_privilegios_down: ACL inesperada em produtos_acabados` com a chave viva. `aplicaS5`/`voltaS5`/`voltaS5SePreciso` (seg-s5-helpers) desfazem a chave antes: a unica mensagem que mudou foi essa (agora o seg-s5 so mostra os erros antigos `s3a_gates` e default ACL). Nao consegui provar seg-s4 |
| `exportar-editavel`, `pa-sync-card-so-mudou`, `categoria-card-produto` | 1/1/2 falhas ja na linha de base (sem a chave) | nao toquei; ja vermelhas por outra causa |
| `urg-r13-*`, `integracao-5-salvar`, `tamanho-em-cards`, `direcionamento-plano-comprado`, `card-nasce-desenvolvimento`, `e2-grade-produto-card`, `produto-acabado-hardening` | verdes/skip com a chave | ligam como dono para montar palco: nao mudam |

## Comandos e resultados (todos com `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`, um arquivo por vez)
- `psql -v ON_ERROR_STOP=1 -f supabase/migrations/20261231999890_seg_b_vinculo_so_rpc.sql` 2x: `COMMIT` nas duas (idempotente). `attacl` final: so `mix_id` com `authenticated=w` nas 2 tabelas.
- Fase B: `_down` aplicado na copia (modelo_id voltou `t`), 12 arquivos rodados, chave REAPLICADA (`has_column_privilege = f`). **A chave ficou desligada na copia compartilhada por alguns minutos nessa fase**; estado final = chave APLICADA (conferido por `attacl` depois do ultimo commit).
- `npm run build` ok (2x); `npx tsc --noEmit | grep TS2304` vazio; 0 erros de tipo.
- Final: `seg-b-vinculo-so-rpc` 17/17; `e2-grade-anti-drift` 37/37; `obrig-trava-direta` 98/98; `seg-b-criar-e-ligar` 22/22; corrida 13/13; `espelho-ref` 5/8 (3 = linha de base).

## Notas para a T14 (kit) e T13 (docs)
1. **Ordem:** a chave e o ULTIMO passo da ida (depois do site novo conferido e das abas antigas recarregadas) e o PRIMEIRO da volta (antes do site e antes de qualquer `_down` da parte b). Com ela viva recusam: `999804_down`, `999804_down_drop` (`segb804_chave_viva`), o `_down` da S5 (`s5_privilegios_down: ACL inesperada`) e a ida/volta da S3d (ACL exata de produtos). Nao ha `_down_drop` (nada e criado).
2. O `_down` devolve SO o GRANT de coluna `UPDATE (modelo_id)` para `authenticated`. Se a producao tiver GRANT de TABELA, o efeito e o mesmo, mas coluna criada depois nao entra sozinha: o Passo 0 deve gravar o formato real de `relacl`/`attacl`.
3. A migration e idempotente, sem trava de tabela (so catalogo de privilegios; `lock_timeout 3s`), aplicar com `psql -v ON_ERROR_STOP=1 -f`. Aba antiga que tentar criar produto pelo Sheet depois da chave recebe o aviso "nao deu para confirmar se foi ligado" e deixa produto sem card: avisar a equipe para recarregar.
4. O comentario da migration `999807` (T12) cita "a chave 999809": o numero real e 999890 (so comentario, sem efeito).

## Preocupacoes
- Edicoes de `lacrado-pedido`, `seg-s3d` e do pino da S5 nunca vistas verdes (arquivos vermelhos por md5/LIFO de outra frente, ja antes da chave); revisor deve ler essas linhas.
- `seg-b-criar-e-ligar-corrida` agora prova a ordem das travas com o dono do banco, nao com `authenticated`; o caminho `authenticated` fica provado so no teste novo (42501).
- Efeito colateral aceito: qualquer teste NOVO que faca UPDATE direto de `modelo_id` como `authenticated` precisa de `comVinculoDireto` (a T12 ja usa `claims` = dono).

## O que falta (1 item, limite de ferramentas)
- `tests/integration/lacrado-excluir-comprado.test.ts:383` (`chama(c, U.ed, "UPDATE ... SET modelo_id = NULL ...")`): o `chama` desse arquivo roda `SET LOCAL ROLE authenticated`, entao com a chave viva da 42501. Falta acrescentar `await comVinculoDireto(c);` antes dessa linha e o import de `./seg-b-helpers`. O arquivo esta 19/19 vermelho na linha de base (md5 de outra frente), por isso nao da para ver verde; edicao simples, depois `npm run build` + `tsc | grep TS2304` + commit so desse arquivo.

## Fechamento

**Status: DONE.** O item pendente ("O que falta") e a nota 4 da T13 foram feitos por um segundo executor. Commit: `b5d46ed5` (`test(seg-b): lacrado-excluir-comprado liga com comVinculoDireto; comentario da 999807 cita a chave 999890`), 2 arquivos, 4 inserções e 1 remoção.

1. `tests/integration/lacrado-excluir-comprado.test.ts`: conferido antes que o UPDATE de `modelo_id` como `authenticated` é UM só no arquivo (teste 6, linha 383; os outros `modelo_id` são SELECT, INSERT sem papel ou regex). Acrescentados o import `comVinculoDireto` de `./seg-b-helpers` e `await comVinculoDireto(c);` (com comentário de 1 linha) logo antes dessa chamada, no `c` do `withTx` do teste 6, ainda como dono do banco (o `chama` anterior já fez `RESET ROLE`).
   - Rodado (`DATABASE_URL` local, caminho literal): continua 0/19. Os 19 falham pelo MESMO erro de outra frente, `lacrado500_dep: public._exportar_produtos_core(...) com texto desconhecido (md5 c5b32435187427cea1953014b563891e)`: 13 mensagens idênticas (os pares pa/pi saem agrupados), TODAS dentro de `aplica(c)`. O teste 6 cai na linha 377 (`aplica`) e nenhum stack chega às linhas 383-385. As 4 menções a "42501" na saída são só texto dos títulos dos testes 2 e 6; nenhum erro 42501 de privilégio. Logo a edição NUNCA foi vista verde: a prova de que passa depende de a outra frente consertar o md5 (revisor deve ler essas 3 linhas).
2. `supabase/migrations/20261231999807_seg_b_produto_grade_real.sql`, linha 21 do cabeçalho (fora do `$fn$`): "a chave 999809" virou "a chave 999890". Reaplicada na cópia local com `psql -v ON_ERROR_STOP=1 -f` (`COMMIT`). `md5(prosrc)` de `fn_seg_produto_grade_real` ANTES e DEPOIS: `bc6964dd039f2d673cf9b0ae9f215930` nas duas (igual ao pino do task-12-report.md). A chave 999890 segue viva na cópia (`has_column_privilege` de `modelo_id` = `f` em `produtos_acabados` e `produtos_importados`).
3. `npm run build`: exit 0. `npx tsc --noEmit`: 0 linhas de saída (TS2304 vazio).
4. Nada ficou rodando; não toquei nas portas 5173/5190/5191; nenhum subagente. Os 2 commits desta tarefa usaram `--only`, só com os arquivos dela. Ao terminar, `git status` estava limpo: os docs/Manual/gitignore que estavam modificados no começo foram commitados pelo agente da T13 (`556834db`, `a183c693`) enquanto eu rodava.
