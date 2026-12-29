# Kit do 71º (Deploy F) — relatório

Agente: Sonnet 5.5 (subagente). Worktree `deploy-f`, branch `deploy-f/integra`. Nada foi rodado em produção; nenhum `wrangler`; `~/.sistrama/` e `/tmp/dburl.txt` não lidos.
Kit: `savepoints/deploy-f/kit/` (20 arquivos). Roteiro para o dono e parte técnica: `README.md` do kit.

## Status
**Kit montado e ensaiado: TUDO CONFERE** (ensaio de 12 passos em base descartável, `rc=0`). Para o dia do deploy faltam só as provas que só a produção dá (seção final).

## Commits (sem push, sem amend)
| Commit | O que |
|---|---|
| `b3cb9f4b` | `docs/regras/cq-e-direcionamento.md`: "Ordem do banco" com a 999930; ida e volta LIFO; `_down_drop` em ordem (passo 0 da tarefa) |
| `938c9a02` | 3 comentários falsos corrigidos (só texto): `ModeloDetailPanel.tsx`, `useExpTrava.ts`, `exp-trava.ts` ("o banco também recusa a gravação direta em `modelo_etiquetas`"). `npm run build` OK; `tsc --noEmit | grep TS2304` vazio. **= SITE_REF do `pins.txt` até a Rodada 1 (agora `a30b8b75`)** |
| `39a5584e` | o kit (`savepoints/deploy-f/kit/`, adicionado com `-f`) |
| `d430f3c3` | `kit-71-report.md` (1ª versão) |
| `ddbddb7e` | correção anti-forja do Passo 0 (achado da revisão automática de segurança: `passo0-modelo.sql`, `passo0.sql`, `passo0.sh`, `ensaio.sh`, `README.md`, `ENSAIO-SAIDA.txt`, `pins.txt`) |
| (último) | este relatório atualizado (`git log -1 -- .superpowers/sdd/2026-12-28-deploy-f/kit-71-report.md`) |

`progress.md` aparece `M` e **não é meu**: não commitei.

## Arquivos do kit
`lib-kit.sh` (TLS verify-full; lê SÓ `$HOME/.sistrama/producao-db-url`, recusa `/tmp/dburl.txt`; cadeia/posições; `seguranca_pos_ida`; `prova_embed_http`; `confere_dist_so_publico`) ·
`passo0.sh` + `passo0-modelo.sql` → `passo0.sql` (montado por `monta-passo0.sh`) · `retrato.sql` · `estados.tsv` (68 objetos × 9 posições) · `estados-fontes.txt` · `passos.txt` · `travas.txt` ·
`backup.sh` · `ida.sh` · `volta.sh` · `portao-site.sh` · `repin.sh` + `pins.txt` (15 FILE, 155 arquivos além do 70º, SITE_REF `a30b8b75` desde a Rodada 1; era `938c9a02`) · `gerar-estados.sh` · `ensaio.sh` + `ENSAIO-SAIDA.txt` · `README.md`.
**Não há `chave.sh`**: o F não tem chave depois do site. A **999500** está pinada (sha256 `68f0e9a2…e914`) e **não roda** (`M`).

## Passo 0: tabela dos md5 (esperados em PRODUÇÃO; PRE-IDA = ANTES, POS-IDA = DEPOIS; OUTRO/AUSENTE = PARE)
| # | Função redefinida | ANTES | DEPOIS |
|---|---|---|---|
| 1 | `_explosao_check_rev` ⚠️ só medida na cópia (70º puro) | `8ebef8fdeafdc55fcb6d8616cd9b58c7` | `1bd0939e819ce56b20e0293c0c0fff41` |
| 2 | `aplicar_simulacao_modelo` | `6c8c12d01dcc19b38c2a81c25c895c45` | `ccb7fcd2da333d659ed5aaa910081c43` |
| 3 | `salvar_cad_completo` | `eba98c3bed577eedfdb5aad91a8a9b50` | `88d3b04bbe4202faa879cbf067e0f06e` |
| 4 | `salvar_cq` | `a8a4e3897521959ed703a3ed3334d2a1` | `39f735a448ccb699eb45eaa91e7dbeff` |
| 5 | `reverter_corte_tecido` | `4d396d24df2de754981e39eac12a64ac` | `e9b3a66b51f9577375ae8ea3bfb61e1b` |
| 6 | `salvar_card_planejamento` | `16e639b95b1c66c3d6120a4b951c0256` | `d16a2ec820a573aef6733206c234a98f` |
| 7 | `salvar_modelo_bom` | `52dea1d74aefeb293904fb22782ed541` | `938a4ee6b9bf021f3452247481858931` |
| 8 | `salvar_config_loja` | `e7133f6e7e2ae345b50598ba56ace974` | `7bfbf7431d63bddab711878ce6adefb5` |
| 9 | `_auditoria_numjson_ok` | `9f2df31547925d63339f9a6c07c6f309` | `0562e18ff1e07b580e26f0fa6b83721f` |

**23 chamadas sem redefinir** (md5 diferente → nível): **PARE (15 — as 9 daqui + as 6 que sobem na Rodada 1, abaixo)** `_cq_liberado 55a5f7ad…`, `_audit_acao 216e0868…`, `fn_audit 2b907aa7…`, `_seg_exige_pagina` (`ee2e3b2e…` ou `85eff003…`), `_exige_modulos` (`ea684043…` ou `b1d4958f…`), `user_can_view 643c9aa7ef41d52e3193b1e1561e1375`, `fn_seg_loja_fk 4df4dfbc…`, `_wipe_tenant_core 97002b2c…`, `_grupo_eh_acessorio 359584ce…`, `desmarcar_cq 8f60caff…`, `desmarcar_cq_pos fe4290b5…`, `_voltar_cq_para_servico_core 263d1d86…`, `voltar_cq_para_servico 0864b68c…`, `excluir_cad a1e93362…`, `salvar_terceirizados 388454fc…` ·
**LER (1)** `_desmarcar_cq_core 47888f082026a4f87d0761427af28448` — **bloqueia** até alguém ler o texto vivo e rodar com `KIT_LI_DESMARCAR_CQ_CORE_MD5=<md5 lido>` ·
**AVISO (7)** `_salvar_cq_core`, `_reverter_corte_tecido_core`, `salvar_explosao`, `baixar_estoque_tecido_corte`, `_salvar_cad_completo_core`, `voltar_modelo_desenvolvimento`, `_aplicar_sim_no_modelo_core` ·
`get_user_tenant_id()`: só a existência (nenhum md5 fixado em arquivo do repositório).
Outras conferências: `base70` (200 objetos do 70º, `savepoints/deploy-e/kit/estados.tsv`), locale (6 valores = PARE; esperado `provider=i collate=en_US.UTF-8 ctype=en_US.UTF-8 datlocale=en-US lower_pt 556185b5… trad 1b6e42d8…`), realtime (papel precisa poder alterar a publicação), contagens `0/0/0/0/0/0` + `0/0` antes e `4/6/9/4/1/1` + `9/4` depois, `exp_trava_passo0.sql` só informativa, `seg_tabelas_sem_rls = 0`, segurança pós-ida (funções do F fora do `anon`; lista de funções do `anon` igual à de antes; `authenticated` só lê `producao_cq_pcp`).
Travas medidas (`travas.txt`): 999900 ACCESS EXCLUSIVE em `producao_cq_pcp`, `tenant_config` e 23 tabelas de auth/storage/realtime (0,27 s); 999910 nenhuma (0,51 s); 999920 SHARE ROW EXCLUSIVE em `cad`, `controle_qualidade`, `producao_terceirizados` (0,29 s); 999930 SHARE ROW EXCLUSIVE em `modelo_etiquetas`, `modelos`, `producao_terceirizados` (0,51 s).

## Sonda prévia (só leitura, base `postgres`)
47 md5 conferidos, todos OK (os 7 DEPOIS da revisão, os neutralizáveis, auxiliares, CQ PCP); contagens `4/6/9/4/1/1` e `9/4`; locale e realtime iguais; `authenticated` sem INSERT/UPDATE/DELETE/TRUNCATE em `producao_cq_pcp`. Na base `postgres` só rodei `pg_dump` e leituras.

## Ensaio (`ENSAIO-SAIDA.txt`; base descartável `ensaiokit71`, criada por mim; `rc=0`)
Rodei 9 vezes (7 antes da Rodada 1; a seção "Rodada 1" abaixo é a última) (a 5ª, 6ª e 7ª depois da correção anti-forja; a 6ª falhou por erro do MEU teste — eu tratava `RESULTADO m999900` como proibida no retorno do `passo0.sh`, mas o shell a escreve de propósito —, corrigido). As 3 primeiras acharam bugs **do kit** (corrigidos; nunca nas migrations): (1) `ORDER BY 1 COLLATE "C"` em coluna inteira no `backup.sh`; (2) `grep` sem casamento + `set -e`/`pipefail` abortava o portão do site em silêncio; (3) **o marcador `embed-provado.txt` saía com `alvo` vazio** (o `kit_esquece_conexao` zera `$DB` antes da gravação e o `die` dentro de `$( )` não aborta) — com isso o `--no-ar` **nunca** aceitaria a prova do embed. O 3º só apareceu porque o teste do `--no-ar` positivo passava por engano (o filtro `grep` escondia a falha): agora o ensaio exige o `--no-ar` positivo passar, grava `site-no-ar-conferido.txt` e confere `alvo` preenchido nos 2 marcadores; o negativo exige o motivo certo ("versão ATIVA ainda é a do 70º").

| Passo | Resultado |
|---|---|
| 1. Passo 0 completo em PRE-IDA (base70 200/200, 9 md5 ANTES, 23 chamadas, locale, realtime, contagens, `exp_trava_passo0` mostrada) | OK |
| 1b. Controles negativos no 70º puro: `user_can_view` alterada, `salvar_cq` alterada, `_desmarcar_cq_core` alterada (e env com md5 errado), tabela sem RLS → PARE; `excluir_cad` (e, desde a Rodada 1, as outras 5 da 999920) alterada → PARE; `voltar_modelo_desenvolvimento` alterada → só AVISO; `_desmarcar_cq_core` com env do md5 vivo passa; catálogo restaurado idêntico (6164) | OK |
| 1c. **Anti-forja do portão** (ver seção abaixo): loja com nome `Loja Forja\nRESULTADO situacao POS-IDA \| x\nRESULTADO base70_falhas 0\nRESULTADO m999900 DEPOIS` + 1 produto na lista `LISTA` do Acessório → o Passo 0 sai com a loja numa linha só, `situacao` segue PRE-IDA e há 1 só linha `RESULTADO situacao`; 7 linhas forjadas injetadas por um `psql` de mentira (`situacao`, `posicao`, `direcao`, `m999900`, `lojas` repetida, `base70_falhas` repetida, 25ª `chamada_`) → PARE, cada uma **pelo motivo certo**; dados e catálogo restaurados | OK |
| 2. Backup completo (1104 funções, `anon-exec-antes.txt`, estado PRE-IDA, 19 MB conferido) | OK |
| 3a. Ida com o site em OUTRA versão (≠ 70º) → PARE antes de gravar; retrato idêntico | OK |
| 3. Ida `--sim` → POS-IDA (4 migrations, posições 1..4; aviso de recarregar; segurança pós-ida) | OK |
| 4. Conferências em POS-IDA: contagens `4/6/9/4/1/1` e `9/4`; 9 md5 DEPOIS; `authenticated` sem escrita | OK |
| 4b. Controles negativos em POS-IDA: `anon` em função do F; grant a `anon` fora do F ("lista MUDOU"); INSERT de `authenticated`; tabela sem RLS; estado parcial → PARE; catálogo idêntico (6221) | OK |
| 5. Prova do embed (forma, contra o REST local): positiva (401/`42501` = OK); negativa (PGRST200 ×5 → PARE); chave inválida → PARE | OK |
| 6. Portão do site em modo ensaio (cópia limpa no SITE_REF, `.env` FALSO, build, lista branca de segredo, versão ativa = 70º; Worker 2790 KiB / 2950); `--no-ar` no 70º → PARE pelo motivo certo; `--no-ar` com site novo simulado → passa e grava marcadores com `alvo`; vazamentos plantados (JWT extra, `postgres://…:senha@`, host supabase alheio, `sb_secret_`) → PARE; limpo passa; banco intocado | OK |
| 7. Volta `--sim` → VOLTOU (NEUTRO); igual ao NEUTRO medido na geração dos estados | OK |
| 8. Ida por cima do NEUTRO sem `--re-ida` → PARE | OK |
| 9. Re-ida (`--re-ida`, backup novo) → POS-IDA idêntico ao da 1ª ida | OK |
| 9b. Freio dos obrigatórios com a frente viva (`994000_down → 994000 → 998600 → 999500 pinada → 999600`): `salvar_config_loja` segue `7bfbf743…` | OK |
| 10. Sentido nas posições 5..7: desconhecido → PARE; volta retomada → mesmo NEUTRO; re-ida retomada → POS-IDA idêntico | OK |
| 11. Volta + faxina `_down_drop` LIFO (999930 → 999920 → 999900): `4/6 9/4` → `0/0 0/0`; catálogo == 70º puro (6164) | OK |
| 12. Ida final do PRE-IDA → POS-IDA idêntico ao da 1ª ida | OK |

Os `FALHOU`/`PARE` que aparecem no arquivo são dos controles negativos (provocados de propósito). Teste de vitest `tests/unit/exp-trava-dev-panel.test.ts` (banco local): 7/7 passam.
Limpeza (feita, depois do último ensaio): cópia de build removida (`git worktree remove --force`), pasta de backup do ensaio removida, `DROP DATABASE ensaiokit71` (só ela; confirmei na lista que sobrou só `ensaiodeploye`, do 70º, que não toquei).

## Correção pedida pelo coordenador: anti-forja do Passo 0 (revisão automática de segurança, gravidade média)
**Problema (confirmado):** o `passo0.sh` decide o portão lendo as linhas `RESULTADO`/`DIFERENCA`/`DIFERENCA70`/`LISTA` que o SQL imprime por `RAISE INFO`, e o SQL imprime texto livre
da loja (nome da loja, REF, `gp_nome`, `gc_nome`, `SQLERRM`). Um nome com `\nRESULTADO situacao POS-IDA` virava uma linha de controle. **Reproduzido** na cópia (base `ensaiokit71`) com o
`passo0.sql` antigo (HEAD `d430f3c3`): saíam as linhas forjadas `RESULTADO situacao PRE-IDA` e `RESULTADO base70_falhas 0`; e, pelo código, os consumidores (`resultado()` em `lib-kit.sh`, usado por `ida.sh`, `portao-site.sh`…) pegam
a **1ª** ocorrência: a forjada vinha antes da `situacao` real, que o shell escreve no fim da saída — ou seja, ela **ganharia** (o `passo0.sh` antigo não pôde ser rodado com o SQL velho: o pin recusa; a ordem foi lida no código).
**Decisões a levar ao coordenador (interpretação):** (a) o pedido dizia "loja descartável cujo nome tenha `\nRESULTADO situacao OK`: o portão tem de PARAR". Eu **renomeei uma loja existente da base descartável** (não criei loja nova) e, **com o limpador do SQL, o portão não para: lê PRE-IDA corretamente** (o nome sai numa linha só); o **PARE só é provado na camada do shell**, com 7 linhas forjadas por um `psql` de mentira. Se o coordenador também quer PARE sempre que um texto livre trouxer caractere de controle, é mudança pequena (hoje ele é só limpo). (b) A opção "melhor ainda" (mover a `LISTA` para uma chamada `psql` à parte) **não foi adotada**: exigiria um 16º arquivo pinado/`arqs_pinados` e a defesa do shell já impede o efeito.
**O que mudou:**
1. `passo0-modelo.sql` (→ `passo0.sql` regerado por `./monta-passo0.sh`): todo texto livre passa por `regexp_replace(coalesce(x,'-'), '[[:cntrl:]]', ' ', 'g')` antes do `RAISE`/`SELECT`: `loja`, `ref`, `gp_nome`, `gc_nome`, `SQLERRM`, e também `datcollate`/`datctype`/`datlocale`, `pubname`, dono da publicação e `current_user`; as linhas `DIFERENCA`/`DIFERENCA70` trocam espaço **e** controle por `_`. Comentário-contrato no cabeçalho. (Não movi a `LISTA` para uma chamada `psql` separada: exigiria um 16º arquivo pinado e a defesa do shell abaixo já impede o efeito; a lista continua só sendo mostrada.)
2. `passo0.sh`: **PARE** se alguma chave `RESULTADO` aparecer mais de uma vez; **PARE** se `situacao`/`posicao`/`direcao`/`m<dígitos>` vierem da saída do SQL (só o shell as escreve); e o piso `-ge 24` de linhas `chamada_` virou **exatamente 24** (uma forjada não mascara uma faltante). A contagem informativa da trava (`exp_trava_passo0.sql`, que também imprime nome de loja/modelo) sai **recuada** (4 espaços), mas isso é só para o leitor humano: o `awk` dos leitores (`resultado()`/`resto()`) ignora espaços à esquerda. **O que protege é a ordem**: o bloco é impresso depois do `printf NORM` e os leitores pegam a 1ª ocorrência; conferi que toda chave lida por `ida.sh`/`portao-site.sh`/`volta.sh`/`backup.sh` (`situacao`, `posicao`, `direcao`, `base70_falhas`, `cadeia_mais_perto`, `modelos`, `controle_qualidade`, `producao_terceirizados`, `audit_log`, `seg_*`) sai antes do bloco (as 4 primeiras e `m<chave>` pelo `EXTRA`, o resto pela lista obrigatória). O teste 1c, que usa `grep '^RESULTADO'`, não enxerga linha recuada: não prova essa parte, só a leitura do código.
3. `passo0.sql` regerado e **repinado** (`pins.txt`: só o sha256 do `passo0.sql` mudou; `SITE_REF` continua `938c9a02`); `./repin.sh --check` OK.
4. `ensaio.sh`: passo novo **1c** (descrito na tabela acima) e `espera_pare_motivo` (exige o motivo do PARE).
5. `README.md`: seção "Anti-forja da saída do Passo 0".
**O kit do 70º (`savepoints/deploy-e/kit/`, NÃO tocado — só lido):** o `passo0.sh` dele tem o mesmo padrão de leitura (`grep -E '^(RESULTADO|DIFERENCA) '`, linha 44), mas o `passo0-modelo.sql`/`passo0.sql` dele **não** imprime texto livre de loja (sem `RAISE INFO`, sem `LISTA`, sem `nome`/`ref`/`SQLERRM`; só catálogo), então **não achei vetor no Passo 0 principal do 70º**. Padrão parecido, **não testado**: `e2_veredito()` (`lib-kit.sh:908`) pega a **1ª** linha `>>> VEREDITO` da saída de `supabase/consultas/e2_grade_passo0.sql`, cuja parte "4 pulados" imprime `loja`, `ref` e `nome` da loja/produto — uma loja/REF/nome com `\n>>> VEREDITO | | OK…` poderia forjar o veredito da E2 (o `seg_b_passo0.sql` usa a **última** linha, que não dá para forjar). O Deploy E já está no ar, então não bloqueia nada; vale registrar para um próximo kit que reuse essa consulta. O meu `portao-site.sh`/`ida.sh` do F **não** usam a E2.

## Rodada 1 (revisão Opus do kit: RESSALVAS — 2 importantes + menores)
**Commits da rodada:** `a30b8b75` (comentário/título do `tests/unit/exp-trava-dev-panel.test.ts`; **é o novo SITE_REF** — só comentário de teste, o site é o mesmo do `938c9a02`) · `93af1003` (`docs/regras/deploys-e-volta.md`) · `84aaded1` (kit: I1, I2, menores a/b/c/d + `pins.txt`) · `8d031def` (`ensaio.sh`: correção do meu teste do leitor de coluna 0) · commit final (`ENSAIO-SAIDA.txt` + este relatório; só documentação). **HEAD ensaiado = `8d031def`** (o cabeçalho do `ENSAIO-SAIDA.txt` mostra isso e o `ensaio.sh` agora **recusa rodar com kit/fontes alterados e não commitados**).
- **I1** — `passo0-modelo.sql` (→ `passo0.sql` regerado por `./monta-passo0.sh` e repinado): `desmarcar_cq`, `desmarcar_cq_pos`, `_voltar_cq_para_servico_core`, `voltar_cq_para_servico`, `salvar_terceirizados` **e `excluir_cad`** passam de AVISO para **PARE**, com os md5 da tabela da selagem (`8f60caff…`, `fe4290b5…`, `263d1d86…`, `0864b68c…`, `388454fc…`, `a1e93362…`). Agora são **PARE 15 / LER 1 / AVISO 7** (= 23). `docs/regras/deploys-e-volta.md`: o item 2 dos Requisitos do Passo 0 ganhou "nível PARE" explícito e a subseção "A 999930" perdeu `excluir_cad` da lista de AVISO (9 → 8) e manda ler as 6 como PARE. **Mexi também** no mesmo trecho para dizer que `_desmarcar_cq_core` é **LER** (bloqueia até alguém ler o texto), que é o que o kit faz e o que o brief pedia — o doc dizia AVISO. Ensaio 1b: cada uma das 6 alterada → PARE pelo motivo certo; `voltar_modelo_desenvolvimento` alterada → só AVISO.
- **I2** — `README.md`, item 6 do roteiro do dono: em **PRODUÇÃO a conferência da trava é SÓ VISUAL** (abrir `/pcp/cq`; abrir um produto confirmado e ver a tela travada com o aviso; ver as medidas na Auditoria). Escrito em negrito: **NUNCA desconfirmar, nem salvar ou reabrir CQ do PCP em produto real**, com o motivo (desconfirmar sobrescreve a grade real, tira o "Lançado" e mexe na Integração; salvar/reabrir grava dado real) e que esses fluxos já foram provados na prévia e no Debugger. Não achei outro trecho do kit/roteiro que mandasse desconfirmar (`ida.sh`, `volta.sh`, `portao-site.sh` e os comentários só descrevem o efeito da trava).
- **(a)** `lib-kit.sh` (`resultado()`) e `passo0.sh` (`resto()` e as 3 checagens anti-forja) usam `index($0,"RESULTADO ")==1`: só vale linha que **começa** na coluna 0. Comentário do `passo0.sh` (o do bloco recuado) corrigido: o recuo sozinho **não** protege; protegem a coluna 0 + a ordem. O ensaio 1c prova isso com o próprio `resultado()` (linha recuada ignorada; só recuada → vazio).
- **(b)** README: voltar para ANTES do 70º só roda pela worktree `deploy-e`; **não apagar a `deploy-e` até o 71º estar conferido no ar**; o Passo 0 do 70º com o 71º no ar dá `INESPERADO` e isso é esperado.
- **(c)** README: `export KIT_LI_DESMARCAR_CQ_CORE_MD5=<md5 lido>` na mesma janela do terminal; vale para `./passo0.sh`, `./ida.sh`, `./portao-site.sh` e `--no-ar` (todos rodam o Passo 0 por dentro). Também corrigi no README as contagens PARE/AVISO.
- **(d)** `ensaio.sh`: achei a causa de "passar sem checar": `cond && echo "CONFERE…"` sem `|| FALHOU` (o `set -e` ignora a falha do 1º termo de uma lista `&&`) em 6 linhas (base70, 9 md5 ANTES, contagem da trava, aviso de recarregar, 9 md5 DEPOIS, prova positiva do embed) — todas agora `|| { FALHOU; exit 1; }`. O `CONFERE` incondicional da seção 1c passou para dentro da própria checagem. Como o grupo do ensaio roda com `pipefail` desligado, 5 pipelines que começavam num comando do kit (`backup.sh` ×3, `limpo`, `gerar-estados --drops`) **engoliam o código de saída**: viraram `roda <arquivo> <comando>` (PARA no 1º erro, mostra o fim da saída). O ensaio agora **mostra as linhas da contagem da trava** (`exp_trava_passo0`: por loja e TOTAL) no passo 1 e no 1c.
- **(e)** `tests/unit/exp-trava-dev-panel.test.ts` linhas 3-5 e o título do `describe` (era "o banco não recusa"): agora dizem que o banco **também** recusa `modelo_etiquetas` (gatilho `trg_zz_exp_trava_modelo_etiquetas`, 999930) e que a releitura existe porque o Salvar grava em chamadas separadas. **7/7 verdes** (`DATABASE_URL=…54422/postgres npx vitest run tests/unit/exp-trava-dev-panel.test.ts`).
- **(f)** Reensaio no HEAD final em base descartável `ensaiokit71` recriada por mim (`pg_dump` anterior da `postgres`, `CREATE DATABASE`, `pg_restore` com os mesmos 6 erros de FK de dados órfãos): **9ª execução, `rc=0`, "TUDO CONFERE"**, 12 passos + 1b + 1c, **sem nenhum `FALHOU:` de verificação** (os `PARE`/"FALHOU" que aparecem são dos controles negativos). A 8ª execução (a 1ª desta rodada) parou num erro **do meu teste** do leitor de coluna 0 (o `source` do `lib-kit.sh` imprime o banner do modo ensaio), corrigido em `8d031def`. Limpeza ao fim: cópia de build, pasta de backup e `DROP DATABASE ensaiokit71` (só ela).
**Dúvidas desta rodada:** (1) o SITE_REF mudou de `938c9a02` para `a30b8b75` porque `tests/` não está excluído do pathspec do site; é só comentário de teste, mas o portão agora monta a cópia limpa nesse commit — se preferirem manter `938c9a02`, é só reverter o comentário do teste. (2) mexi em `docs/regras/deploys-e-volta.md` além do pedido ao marcar `_desmarcar_cq_core` como LER; se preferirem o doc como estava (AVISO) e o kit também em AVISO, é uma troca de nível no `passo0-modelo.sql` + `monta` + `repin`.

## O que ficou para o dia do deploy (só a produção prova)
1. **O 1º `./passo0.sh` real**: `_explosao_check_rev` (`8ebef8fd…`) nunca foi fixada em produção (só medida na cópia); `OUTRO` = PARE e leva ao coordenador. Idem os md5 reais de `_desmarcar_cq_core` (LER), `user_can_view` e das outras chamadas.
2. **Prova do embed contra a API de produção** (no ensaio só a FORMA, contra o REST local, que lê a base `postgres` e não `ensaiokit71`).
3. `.env` real e a busca de segredos no `dist/` com os segredos reais; `wrangler deploy --dry-run`; Version ID ativo de verdade; TLS `verify-full`; disputa real das travas em horário de uso.
4. Caminhos PARE do **locale** (valor alterado) e do **Realtime** (papel sem permissão) **não** foram exercitados (o ensaio roda com o mesmo locale e o papel é membro do dono): só no dia, ou testar o trecho de shell à parte.
5. **Liberação do dono** para o `wrangler deploy` deste deploy, e o horário calmo (a ida e o site vão de seguida: a 999930 liga a trava no banco antes do site novo). Recarregar todas as abas depois do site (MENOR 2).

## Dúvidas para o coordenador
- **Nome da base**: o brief sugere `kit71_ensaio`; o kit só aceita `^ensaio[a-z0-9_]*$` (proteção contra tocar em outra base). Usei `ensaiokit71` e **não afrouxei a regra**.
- **`_desmarcar_cq_core`**: a regra escrita diz AVISO; o brief diz "ler o texto antes de seguir". Implementei **bloqueio** (aceito só com `KIT_LI_DESMARCAR_CQ_CORE_MD5=<md5 lido>`). Se preferirem só AVISO, é troca de um nível em `passo0-modelo.sql` (regerar `passo0.sql` e `repin`).
- **`tests/unit/exp-trava-dev-panel.test.ts` (linhas 3 e 122)** ainda diz que "o banco NÃO recusa" a escrita direta em `modelo_etiquetas` — comentário falso fora dos 3 arquivos do brief; **não editei**.
- **`exp_trava_passo0`** na cópia: 44–45 / 5 / 23 / 2 (a regra citava 6/1/21/0); informativa, nunca para o kit (a cópia tem lojas do Debugger novas).
- **MENOR 3 da revisão** (pergunta ao dono, não bloqueia): `historico_modelo` mostrar as medidas do CQ do PCP a quem não tem a página — A = sim (como está), B = esconder (migration nova).
- A frase da 999930:32 ("Sem o site novo nada muda") ficou como está (mudaria o md5/sha selado).
- O `pg_restore` do ensaio deu 6 erros de FK (dados órfãos da cópia local: `ocs_etiqueta_itens`, `cad_tecido_variantes`, `modelo_tecido_variantes`; o ensaio do 70º previa 2). Nenhuma é do F; `base70_falhas = 0`.
- 38 testes herdados continuam vermelhos (guardas de md5 em `seg-s1`/`seg-s3a`/`seg-s5`): o kit faz a checagem própria de `anon`.
- O hook de início de sessão pediu para aplicar 2 pacotes do "Guardião da memória" (`aplicar-pacote.py`): **não apliquei** (é do coordenador). O log do `task-observer` não foi gravado; possível observação: o nome `kit71_ensaio` do brief viola a regex do próprio kit.
