# DEPLOY A — grade única (E1) + campo Entrada da OC Tecido + Integração pai por cor (BANCO + SITE) — kit CONJUNTO

> **Banco INTEIRO antes do site.** 16 migrations (só 6 mexem em tabela por instantes; a correção única MUDA DADO da grade) + o site. Branch `deploy/a-2026-12` (worktree `deploy-a`). Pasta do kit: `savepoints/deploy-a-2026-12/kit`.
> **Este README é o roteiro para o PAINEL** (1 mensagem por passo; a do "Volta" fica fixada o deploy inteiro). Nada daqui está no ar.
> O que está no ar hoje é o **61º** (Exportar: obrigatórios em vermelho, tecido por mês/pedido, lupa, histórico "quem moveu"), código `173d5c61`. O **Version ID do 61º nunca foi registrado no projeto**: o portão o LÊ do Cloudflare e o grava (Passos 6–7) — é a VOLTA do site.
> Este kit **absorve** o kit do pai-cor (`savepoints/deploy-a-paicor-2026-12/kit/`: `README-paicor.md`, `passo0-paicor.sql`, `pins-paicor.txt` ficam como histórico da frente; a fonte agora é este kit).

## ANTES de pedir a liberação ao dono — pendências CONHECIDAS do kit (o controlador confere; nada disto é do dono)

1. **Repin feito na branch `deploy/a-2026-12`** (`SITE_REF 200626ff`, 17/dez). Se QUALQUER commit do site entrar depois, o controlador roda `./repin.sh` de novo e commita só o `pins.txt` (senão o Passo 1 PARA com "o código do site mudou depois do commit revisado").
2. **Ensaio real (I6) FEITO em 17/dez**, num banco DESCARTÁVEL local restaurado do dump de ANTES, com os `_down` e as migrations REAIS: Passo 0 → backup → ida (parada da lista da correção + retomada com o hash) → freio → ida → freio → volta com `--desfazer-correcao` → `--drop --apagar-dados` → re-ida (com a lista de novo); mais 55P03 real (lock segurado por outra sessão: a 180000 repetiu e passou na 2ª tentativa). Relatório: `.superpowers/sdd/2026-12-16-e1-sobra-delta/kit-conjunto-report.md`, seção "Ensaio I6". **Os tempos de lá (banco ocioso, 683 cards) NÃO valem para produção** (tráfego e tabelas maiores): o kit cronometra cada passo.
3. **`wrangler`**: `whoami`, `deployments status --json` (só leitura) e `deploy --dry-run` rodaram DE VERDADE no ensaio do portão (conta logada; formato do JSON conferido); o `wrangler deploy` (publicar) NUNCA foi chamado pelo kit.
4. **Tag `deploy-a-kit`** (a volta, dias depois, parte dela): ainda não criada — o controlador a cria no commit aprovado, depois do repin.
5. **1ª execução real = SÓ `./passo0.sh`** (leitura): prova a forma da URL (conexão direta ou Session pooler `:5432`) e o estado de produção antes de qualquer outra coisa.

## Regras de quem roda (valem para o kit inteiro)

- **O Claude só RODA este kit com liberação EXPLÍCITA do dono PARA ESTE deploy** (na hora que ele mandar ou no dia/hora que ele marcar). Sem a liberação: só leitura na CÓPIA LOCAL.
- **URL do banco de produção: `~/.sistrama/producao-db-url`** (uma linha; `chmod 600`; fora do projeto; nunca no `.env`). **NUNCA `/tmp/dburl.txt`** (aponta para produção, já causou 2 incidentes de teste: o `lib-kit.sh` RECUSA esse caminho).
  Arquivo ausente, vazio, com permissão aberta ou apontando para outro banco = **PARE** (nada é feito). Os scripts só LEEM o arquivo, e só quando você os roda.
  **Que forma de URL colar nesse arquivo (uma linha, `postgresql://…`):** (a) a **conexão direta** (`postgresql://postgres:<senha>@db.ruinwcuabilumcspeyjk.supabase.co:5432/postgres`) ou (b) o **Session pooler** (`postgresql://postgres.ruinwcuabilumcspeyjk:<senha>@<host>.pooler.supabase.com:5432/postgres` — **porta 5432**). O pooler em **modo TRANSAÇÃO (porta 6543) é RECUSADO** pelo kit
  (o `pg_dump` e os ajustes de sessão — só leitura, confirmações — não funcionam por ele; o kit PARA com mensagem clara e sem mostrar a URL). Senha com `@`, `:` ou `/` tem de estar **codificada** na URL (`%40`, `%3A`, `%2F`); quebra de linha não vale. A 1ª execução real deve ser SÓ o `./passo0.sh` (leitura).
  **A senha NUNCA vai na linha de comando** (visível em `ps`): o kit separa a URL em `PGHOST`/`PGPORT`/`PGUSER`/`PGDATABASE` (+ `sslmode`) e passa a senha por um `PGPASSFILE` temporário (`mktemp`, `chmod 600`, só esse arquivo, apagado ao sair ou no Ctrl+C); `psql` roda SEM string de conexão. No `backup.sh` o `pg_dump` do container recebe só os NOMES das variáveis (`docker exec -e PGPASSWORD …`). Nada imprime a URL/senha (o log mostra só `host:porta/banco`).
- Erro ANTES de gravar = parar e explicar. Erro DEPOIS de gravar = a VOLTA do kit primeiro; correção só testada na cópia, com nova liberação. **Nunca** `psql -1`, nunca `\i` dentro de `BEGIN…ROLLBACK`.
- Cada passo é um script; a saída inteira volta para o painel. 55P03/40P01 = **nada mudou** naquele arquivo: o kit repete o MESMO arquivo (até 3 tentativas, 6 s entre elas).
- Ensaio (só para testar o kit numa cópia): `KIT_ENSAIO=1` + `KIT_ENSAIO_DBURL_FILE`/`KIT_ENSAIO_BKP_RAIZ`/`KIT_ENSAIO_BUILD_DIR` (+ `KIT_ENSAIO_DB_DOCKER`, `KIT_ENSAIO_ENV_ORIGEM`, `KIT_ENSAIO_PULA_DRYRUN`, `KIT_ENSAIO_VERSAO_ATIVA_ARQ` — a saída SIMULADA do `wrangler deployments status --json`). Sem `KIT_ENSAIO=1` qualquer gancho PARA o script.

## ORDEM ÚNICA (a canônica; "… SITE → correção → 180000" do plano antigo está SUPERADA)

```
E1   130000 → 140000 → 150000 → 160000 → 170000
     → 175000 + 176000        (SEMPRE juntas; horário calmo)
     → AUTOR  (_e1_autor_preencher_rodar, app.confirmo_autor_total)
     → [DECISÃO DO DONO: card de custo fechado com linha incoerente? PARE e pergunte — vem ANTES da lista]
     → CORREÇÃO ÚNICA (lista gerada DEPOIS do autor, APROVADA pelo dono; o kit só roda com o hash aprovado; horário calmo)
     → 180000 (a trava; horário calmo)
Entrada   250000 (horário calmo) → 260000
pai-cor   300000 (horário calmo) → 310000 → 320000
E1        330000 → 340000 (horário calmo; exige a trava viva) → 350000
→ SITE (portão em CÓPIA separada + `npx wrangler deploy`)                     ← SEMPRE por ÚLTIMO
```
**VOLTA (LIFO; o SITE primeiro; a lista vem do `lib-kit.sh`, `chaves_lifo`):** `SITE → 350000_down → 340000_down → 330000_down → 320000_down → 310000_down → 300000_down → 260000_down → 250000_down → 180000_down (FREIO) → [_e1_correcao_desfazer — só se o dono mandar]
→ 176000_down → 175000_down → 170000_down → 160000_down → 150000_down → 140000_down → 130000_down`. `_down_drop` opcionais DEPOIS, LIFO, horário calmo: `340000 → 300000 → 250000 → 180000 → 175000`.
**FREIO** (`./volta.sh --freio`, qualquer hora, sem trava de tabela): neutraliza a 340000 e a 180000 FORA da LIFO. O banco fica em **`FREIO`** — um estado CONHECIDO do Passo 0 (não "inesperado"): dali `./volta.sh` desfaz o resto em LIFO (pula as já neutras) e `./ida.sh` RELIGA só o que está neutro (autor e correção NÃO repetem; antes da 180000 o kit confere o que ela recusaria agora).

| Migration | O que faz | Trava | Horário |
|---|---|---|---|
| `20261231130000_e1_grade_regra` | conta única da grade (6 funções) | só catálogo | qualquer |
| `…140000_e1_gravar_grade` | gravação única + 6 gravadores | só catálogo | qualquer |
| `…150000_e1_derivar_plano` | cópia do plano derivada do card | só catálogo | qualquer |
| `…160000_e1_salvar_unico` | Salvar único do Plan. Tecido | só catálogo | qualquer |
| `…170000_e1_correcao` | ferramentas da correção + tabela de backup `_bkp_e1_grade` (vazia) | tabela nova | qualquer |
| `…175000_e1_sobra_regra` | 8 colunas (autor/sobra) + gatilho das marcas | AccessExclusive por instantes (`plan_tecido_variantes`, `modelo_grades`) | **calmo** |
| `…176000_e1_sobra_gravar` | gravadores/derivação com a regra da sobra (16 funções) | só catálogo | com a 175000 |
| *autor* | preenche o autor do total (1×); sobe o `rev` dos cards tocados | UPDATE ~1.600 linhas | calmo |
| *correção única* | corrige a grade dos cards ELEGÍVEIS da lista aprovada (backup antes/depois) | trava `colecoes` e cada card até o COMMIT (~4 s na cópia) | **calmo** |
| `…180000_e1_trava` | trava total = soma + índice único do bloco | SHARE `modelo_tecidos` + SHARE ROW EXCLUSIVE `modelo_grades` | **calmo** |
| `…250000_oc_tecido_entrada` | campo Entrada (6 colunas em `ocs_tecido`) | AccessExclusive `ocs_tecido` por instantes | **calmo** |
| `…260000_exportar_tecido_entrada` | Exportar de tecido com a Entrada | só catálogo | qualquer |
| `…300000_integracao_pai_cor_schema` | colunas + CHECK + índice em `integracao_linhas` + helper | AccessExclusive `integracao_linhas` por ms | **calmo** |
| `…310000` / `…320000` | retrato `v=6` com a linha `pai` / leitura da API | só catálogo | qualquer |
| `…330000_e1_replicar_vaga_com_dados` | Replicar não apaga vaga com dados | só catálogo | qualquer |
| `…340000_e1_proporcao_marca` | guarda proporção × marca (gatilho ADIADO em `modelos`) | ShareRowExclusive `modelos` por ms | **calmo** |
| `…350000_e1_plano_deriva_todos` | o Salvar do Plan. Tecido deriva o plano de todo card | só catálogo | qualquer |

Na cópia quieta a ida inteira levou **≈ 4 s** (nenhum 55P03/40P01). Em produção, com tráfego e tabelas maiores, será outro tempo: **não extrapole**; o kit cronometra cada passo.

## O QUE O DONO DECIDE / APROVA

1. **Liberar o kit PARA ESTE deploy** e marcar o horário (tudo na janela calma: o kit pede um SIM por passo; os de "só catálogo" podem ir em qualquer hora, mas o conjunto é uma janela só).
2. **Card de CUSTO FECHADO com linha de grade incoerente** (Ruling 95/101). A correção única não toca card de custo fechado e a 180000 recusa `correcao_pendente`. O Passo 0 conta **por card** (não pelo nome) e **PARA**
   ("DECISÃO DO DONO"). Reabrir o custo (pelo sistema, com a permissão `fechar_custo`) **reabre TAMBÉM os 2 preços** (varejo e atacado) e **muda o hash da lista** — por isso a decisão vem ANTES da lista. Na cópia era 1 card (a BLUSA MARIENE);
   em produção só o Passo 0 diz. Se o dono não quiser reabrir, o kit não segue (a 180000 recusaria): decisão fora do kit.
3. **A LISTA da correção única** (hash + cards). O kit gera `lista.txt` (inteira, em português) e `linhas.txt` (o arquivo canônico, 1 linha por card elegível) em `~/backup-deploy-a/correcao-*/`; o dono aprova linha a linha no painel
   (**pode aprovar PARTE**: apaga linhas do `linhas.txt` e passa `./ida.sh --lista-aprovada <arquivo>`; o kit recalcula o hash dele). A correção só roda com o hash que o dono aprovou (você digita os 8 primeiros caracteres). Na cópia: 186 cards
   elegíveis (caso A: 9 cores / 7 cards pelo maior resto). Se um card mudou depois da aprovação, a própria correção o PULA e relata (`mudou_desde_aprovacao`).
4. **Avisar o ERP** (o contrato da API MUDA — abaixo).

## AVISOS DO DIA (antes de ligar)

1. **Contrato da API MUDA** (a v1 passa a entregar **1 objeto por COR**, com `cor_chave` e `pagina.produtos`; mesmo endereço, a chave existente continua valendo) → **avisar o ERP**. Hoje só a Ave Rara tem chave (último uso 07/out), mas o aviso é obrigatório.
2. **Falta NOVA do pai por cor** (decisão A do dono): com `ref_sku` marcado, produto cuja cor não calcula o SKU até a cor (loja SEM Formato do SKU, ou cor sem sigla) ganha a falta `N cor(es) sem SKU até a cor` e **não fica integrável**. Na cópia: **French 1 + Delight 2**.
   O Passo 0 recalcula o número em produção (`produtos_com_falta_nova`): confira que bate e diga ao dono.
3. **Replicar** (Plan. Tecido) num bucket cujas vagas livres têm dados da pessoa **acrescenta uma vaga** (o bucket pode passar do alvo do OTB): é o "sem vaga livre" de sempre, agora também para vaga que tem plano (330000).
4. **9 "substitutos" (O-1)**: cards cuja cor substituta tem artigo com bloco próprio trocam de material no 1º Salvar do Plan. Tecido depois da 350000 (nenhuma cor se perde; a tela pode mostrar pç diferente da prévia do pedido). Na cópia: 9 cards / 20 variantes
   (Resort 27: 2; RESORT 27: 7) — o Passo 0 imprime o número de produção (`substitutos_cards`).
5. **Abas abertas precisam RECARREGAR** (Cmd+Shift+R) depois do site novo. Aba velha: a proporção que invalida uma sobra confirmada mostra o texto CRU (`grade_nao_fecha: v1 total 74 soma 72`) até recarregar; remover/mexer em vaga pode dar P0409.
6. **Concorrência conhecida (raro, sem perda):** o **Salvar do card no Planejamento × o Salvar do Plan. Tecido na MESMA coleção** pode dar `40P01` — **qualquer card com vaga** nessa coleção, quando o Salvar do card MUDA a cópia do plano (pç, grade ou cor do tecido). Janela de ~100 a 300 ms
   por Salvar do Plan. Tecido; a tela mostra "Outra pessoa salvou ao mesmo tempo — tente de novo. Nada foi perdido" (a transação inteira é desfeita; repetir passa). A causa é a FK da reinserção das vagas do núcleo antigo (em produção desde nov/2026) + a trava
   `colecoes` que a derivação do Deploy A passou a pedir; o conserto é o **pacote 360000** (backlog, abaixo).
7. **Janela "banco → site"**: publique o site LOGO depois do banco (site velho + banco novo por minutos é aceitável; site NOVO + banco VELHO NÃO). Marcar um produto Integrável nessa janela cria linha `pai` que a API VELHA não conhece (500 na resposta que o contém):
   o Passo 0 exige 0 integrável/integrado e `integracao_linhas` vazia — **PARE e PERGUNTE** se não for.
8. **Autor do total**: o passo AUTOR o preenche do `audit_log` (uma vez); linhas sem registro de auditoria ficam sem autor (o resultado do passo mostra `sem_registro`). Quem confirmou a sobra só existe depois que o site novo estiver no ar.

## ROTEIRO (1 mensagem de painel por passo)

**PASSO 0 — preparar (sem tocar em produção).** No terminal do dono: `cd "<worktree deploy-a>" && git rev-parse --abbrev-ref HEAD` = `deploy/a-2026-12`; `git status` limpo; `ls -l ~/.sistrama/producao-db-url` = `-rw-------` (uma linha, a URL do banco). Docker rodando (o backup usa o container).
Se o Passo 1 disser "difere da versão aprovada em pins.txt", **PARE** (o controlador roda o `repin.sh` depois da revisão final; o dono não).

**PASSO 1 — Passo 0 do banco e do git (SÓ LEITURA).** `cd savepoints/deploy-a-2026-12/kit && ./passo0.sh` — **cole a saída inteira**. Tem de terminar em `VEREDITO ok` e `situacao=PRE-IDA`. O que prova:
branch/árvore/SITE_REF/EXPECT; as migrations do `git log` (= exatamente estas, nenhuma outra); md5 de TODAS as funções delas = o ANTES de produção (a cadeia lida dos cabeçalhos); dependências que a entrega não toca; default ACL;
contagens (linhas incoerentes, internas sem célula, custo fechado × incoerente, blocos duplicados, integráveis/integrados = 0, `integracao_linhas` = 0, falta nova por loja, substitutos, marca pendente). Qualquer `INESPERADO` ou **DECISÃO DO DONO** = **PARE e avise**.
**Dependência com 2 textos aceitos (17/dez, Passo 0 real em produção):** `public._modelo_eh_reprovado(text,text)` existe em produção com o texto OFICIAL da migration `20261103130000` (md5 `aa2a5c16…`, com 4 linhas de comentário) e na cópia local sem os comentários (`9e0f976a…`), mesma semântica; as guardas da 170000/175000/176000 e o Passo 0 aceitam os DOIS (cabeçalho: 2 linhas `DEP` da mesma função; `passo0.sql` seção C compara com o conjunto aceito por migration). Qualquer outro texto continua PARE.

**PASSO 2 — decisão do dono** (só se o Passo 1 listou "DECISÕES DO DONO"): custo fechado × linha incoerente (item 2 acima), bloco duplicado, integrável/integrado ≠ 0. Depois da resposta, rode o Passo 1 de novo.

**PASSO 3 — backup.** `./backup.sh` (pg_dump do **container** Docker 17 — o `pg_dump` do Mac é 15 e recusa o servidor 17; schemas `public` + `auth`, conferido pelo sumário; mais o texto exato das funções de ANTES e o estado das migrations).
Pasta nova em `~/backup-deploy-a/AAAAMMDD-HHMMSS/` com marcador `OK-COMPLETO`; a ida só aceita backup de **menos de 6 h**, do MESMO modo e alvo, e **COMPLETO (com o pg_dump)**: o backup `--sem-dump` (marcador `OK-SEM-DUMP`) a ida **RECUSA** — a correção única e o autor mudam dado. Seguir sem dump é **decisão do DONO pelo painel** (`./ida.sh --aceito-sem-dump` e digitar `SEM-DUMP`). Não apague até o deploy estar conferido E você não precisar mais da volta.

**PASSO 4 — a ida do banco.** `./ida.sh` — um passo por vez, cada um mostra o que faz e a trava, pede **SIM**, é cronometrado e é conferido pelo Passo 0 (ordem em prefixo, 0 função fora da cadeia, dependências intocadas iguais).
No passo **CORREÇÃO ÚNICA**: o kit gera a lista, mostra o resumo e o **HASH** e **PARA** esperando o hash que o dono aprovou (ENTER vazio = parar e aguardar; ao retomar o kit gera a lista de novo — o hash só muda se algum card mudar). O dono aprova no painel (parte ou tudo); o resultado completo por card fica em
`correcao-*/correcao-resultado-*.json`. Antes da 180000 o kit confere o que a trava recusaria (`pendentes-180000.sql`) e PARA com a lista dos cards se houver. A ida é **retomável**: rode `./ida.sh` de novo e ele pula o que já está DEPOIS (uma retomada entre o autor e a 180000 repete o autor — idempotente, 0 linhas — e pede o SIM de novo). Em cada passo de **horário calmo** o kit repete a leitura "quantas consultas/transações abertas há agora" ANTES do SIM: se aparecer transação com mais de 1 min, espere. **Logo antes da 300000** (pai por cor) o kit reconfere que integrável/integrado = 0 e `integracao_linhas` = 0 (alguém pode ter marcado produto durante a espera): se não, PARA ANTES dela e pergunta ao dono.
No fim: `BANCO PRONTO` e as contagens (cards, OCs, auditoria: nenhuma diminuiu; a soma das linhas de grade é conferida e, se mudar, avisa). Se uma contagem DIMINUIR (alguém excluiu registro na janela), o kit PARA com o banco já em POS-IDA e diz: confira pela Auditoria quem excluiu e, se foi só isso e o dono confirma, siga para o portão sem demora (site velho + banco novo não pode se prolongar).

**PASSO 5 — espere ~10 s** (o PostgREST recarrega o esquema) e rode o portão.

**PASSO 6 — portão do site.** `./portao-site.sh` (build numa **CÓPIA limpa** `~/deploy-build/deploy-a`; a prévia 5190 não é tocada): banco todas DEPOIS + git; `.env` com a URL de produção EXATA; `npm ci` (PRECISA DE REDE: o xlsx vem de `cdn.sheetjs.com`);
build; bundle com o host de produção e SÓ ele; sem segredo em `dist/`; **Worker < 2900 KiB** (medido no ensaio: **2420 KiB** gzip, estimativa do script; limite do plano Free 3072); `wrangler deploy --dry-run`; e **7/7: lê o Version ID ATIVO no Cloudflare** (`wrangler deployments status --json`, só leitura) — PARA se não houver **exatamente 1 versão a 100%** e GRAVA o ID em `~/backup-deploy-a/versao-site-antes.txt`. Precisa de `npx wrangler login` (a mesma conta do deploy). Nada é publicado.

**PASSO 7 — conferir a versão ATIVA e publicar (só o dono, ou o Claude com a liberação dele).** O portão já LEU o Version ID ativo (o **61º**) e o gravou em `~/backup-deploy-a/versao-site-antes.txt` (uma linha; é a VOLTA do site e o `volta.sh` o imprime pronto): **confira a linha "Versão ATIVA agora" na saída** (e, se quiser, com o painel Cloudflare > Workers > sistrama > Deployments). Se o arquivo já tinha OUTRO ID, o portão NÃO sobrescreve e avisa em ATENÇÃO: só vale se for uma 2ª rodada do portão depois de o Deploy A já publicado.
Só então: `( cd ~/deploy-build/deploy-a && npx wrangler deploy )` — **logo** (o banco novo está esperando o site). Anote o Version ID NOVO e o tamanho do Worker.

**PASSO 8 — Cmd+Shift+R e SMOKE (abaixo).** **PASSO 9 — limpar** a cópia de build (tem o `.env` e o `dist`): `cd "<worktree>" && git worktree remove --force ~/deploy-build/deploy-a`. **Avisar o ERP.**

**PASSO 10 (VOLTA — fixar no painel o deploy inteiro).** **Version ID do 61º (a volta do site), lido pelo kit em 17/dez: `819c3694-b547-4413-8bde-e2eff7704f2e`** — no Passo 6 a "Versão ATIVA agora" tem de ser ESTA; se for outra, PARE. O kit lê `pins.txt` e os inversos do **HEAD da branch**, que continua andando depois do deploy (pacote 360000, LOSS…): o controlador marca o commit APROVADO que foi usado na ida com a tag `deploy-a-kit` e a volta (dias depois) é rodada **a partir dessa tag** (worktree/checkout nela), não do HEAD novo. (1) SITE: painel Cloudflare ou `cd "<worktree>" && npx wrangler rollback <Version ID do 61º anotado> --name sistrama` (de uma pasta que EXISTE; não da cópia de build). (2) Banco: `cd savepoints/deploy-a-2026-12/kit && ./volta.sh` (decide pelo md5 vivo, LIFO, um passo por vez com SIM).
`./volta.sh --freio` = SÓ neutralizar a trava (180000) e a guarda da proporção (340000): sem trava de tabela, qualquer hora, objetos e dados ficam. `./volta.sh --desfazer-correcao` = inclui o desfazer da correção única entre o `180000_down` e o `176000_down`
(se a correção rodou e o dono pode querer as linhas de ANTES, **use esta opção ANTES de qualquer volta completa**: o `170000_down` apaga a função que desfaz — o kit avisa e pede a confirmação). `./volta.sh --drop [--apagar-dados]` = os 5 `_down_drop` (destrutivos; horário calmo).
**Dados que NÃO voltam sozinhos:** marcas e autores gravados (as colunas ficam até o drop), linhas corrigidas pela correção (só o desfazer; NÃO devolve a coluna do kanban nem o #Erro), `rev` subido pelo autor, valores da Entrada, colunas/índice do pai por cor.
**Inversos ANTIGOS que RECUSAM com o Deploy A vivo** (desfazer o Deploy A antes): `20261231176000_down` com a 330000/350000 vivas (e ele roda **ANTES** do `20261103100000_down` da Modularidade — Ruling 80: devolve `salvar_plan_tecido` aa2d348e); `175000_down` com a 340000 viva; `310000_down` com a 320000 viva; os inversos antigos do replicar (`140000`, `20261229130000`, `20261018100000`, `20261014100000`, `20261005100000`),
o Gerar JSON `20261102100000`, A2 `20261030130000`, tecav `20261220100000`, I3b `20261030110000`, r8a `20261103190000` (+ a ida da r8b `20261103191000`) e `20261226110000_export_tecido_colunas_down` — a LIFO deste kit já respeita.
⚠️ `20261007150000_integracao_6_api_down` apaga `_integracao_ler` SEM conferir: só a LIFO protege.

## SMOKE pós-site (o dono, ~15 min)

1. **API modo teste** (chave da Ave Rara, `loja=<uuid>`): `GET /api/integracao/v1/produtos?modo=teste&loja=<uuid>` → **HTTP 200 (não 500)**, 1 objeto por COR (`cor_chave` igual no pai e nas filhas P/M), `pagina.produtos`; vale também com `aviamentos` marcado.
2. **Sheet do Planejamento**, card interno 1-2-3-3: digitar **74** → "Sobram 2 peças pela proporção nesse total" (vermelho) → Salvar → diálogo → Confirmar = "Confirmado por <você> em <data> · sobram 2"; Cancelar = nada muda; 74 → 72 salva sem sobra.
3. Mudar a proporção/total de cor confirmada: a marca some e volta a pedir confirmação; **proporção que invalida a marca é recusada no COMMIT** (texto PT na tela nova).
4. **Plan. Tecido**: vaga COM e SEM card; Criar card(s); Replicar; Fazer pedido (a prévia lê o PLANO: 74); Salvar com 2 abas: nenhuma peça contada 2×.
5. Ficha de corte/Explosão de um card confirmado = 72; pedido/reserva/custo = 74.
6. **OC Tecido**: campo Entrada (sugestões) e as 5 colunas no Exportar de tecido.
7. **Integração › Produtos**: "Pais por cor N · Sublinhas M"; Gerar JSON "N produtos · M pais por cor"; Exportar "SKU · Até cor".
8. **Auditoria**: filtro "Confirmou sobra" (pessoa e período).
9. Console do navegador sem erro de RPC inexistente (42883/42703) nas telas acima.
10. **Quem só VÊ o card** (usuário só-leitura do Planejamento): abre as seções do Sheet (inclusive Grade e Peça Teste), Voltar, ⋯ (Ficha Técnica/Histórico), "Tentar de novo" e "Para enviar, falta…" navegam — e nada grava.

## Pinos (`pins.txt`) — nenhum md5 digitado à mão

`SITE_REF` (o último commit que tocou a ÁRVORE fora de `savepoints/`, `docs/`, `.superpowers/`), `FILE` (md5 dos **38** SQL: 16 idas, 16 `_down`, 5 `_down_drop` e a consulta da lista da correção), `EXPECT` (arquivos da árvore além do 61º) e as linhas derivadas
(`FN` = a CADEIA ANTES → DEPOIS por função e migration; `NEU` = o texto neutro do `_down`; `DEP` = dependência com md5 completo; `TRG`/`IDX`/`CHK`/`COL` = objetos; `NOAR`), **lidos do TEXTO das migrations** (`deriva-pins.pl`: PARA se a cadeia não fecha entre migrations ou se um md5 DEPOIS não aparece na guarda da própria migration).
Se uma migration/inverso for regerada, rode `./repin.sh` (controlador) e comite SÓ o `pins.txt`. Conferir os 38 `FILE` a partir da raiz: `awk '$1=="FILE"{print $2, $3}' savepoints/deploy-a-2026-12/kit/pins.txt | while read f m; do [ "$(md5 -q "$f")" = "$m" ] && echo "OK $f" || echo "DIFERE $f"; done`.

## Arquivos do kit

`lib-kit.sh` (comum) · `passo0.sh` + `passo0.sql` (só leitura) · `backup.sh` · `ida.sh` · `lista-correcao.sh` + `pendentes-180000.sql` · `volta.sh` · `portao-site.sh` · `repin.sh` + `deriva-pins.pl` + `pins.txt` · este `README.md`.

## Como o controlador ACRESCENTA uma migration à ordem (ex.: LOSS `20261231370000`) — os únicos pontos que se editam

A lista única é `CHAVES_IDA` (`lib-kit.sh`): contagens (`N_MIGS`, `N_FILES`, `N_INVERSOS`), a ordem da volta (`chaves_lifo`), os laços do `ida.sh`/`volta.sh`, o `passo0.sql` (estados, prefixo, RESULTADO) e os pinos NÃO têm lista própria. **Esqueceu um ponto = o kit PARA antes de aplicar (fail-closed).**
1. `lib-kit.sh`: a chave em `CHAVES_IDA` (na posição da ordem) e a linha do `nome_mig` (e `CHAVES_DROP_LIFO` só se tiver `_down_drop`).
2. `ida.sh`: `desc_mig` e `trava_mig` (só catálogo = acrescente a chave à linha "só catálogo — QUALQUER hora").
3. `volta.sh`: `descricao_down`.
4. `passo0.sql`: **nada**, se a migration só troca/cria FUNÇÃO. Se criar coluna/gatilho/índice/CHECK: um bloco `os_<chave>` na seção B + uma linha no `VALUES` do `estj`, e os totais `p_n_neu/p_n_trg/p_n_col/p_n_noar` do teste "pinos completos".
5. A migration e o `_down` precisam do cabeçalho `ACCEPTED-MD5` no formato que o `deriva-pins.pl` lê (senão o `repin.sh` PARA); depois `./repin.sh` (controlador) e commitar só o `pins.txt`.
6. Este README (ordem, tabela, VOLTA, avisos do dia, inversos antigos que recusam, smoke) e o CLAUDE.md.

## BACKLOG logo depois do Deploy A — pacote 360000 "concorrência" (NÃO reabrir a cadeia antes)

Uma migration única, com gerador e guardas md5 (mexe em `salvar_card_planejamento` e `_salvar_modelo_bom_core`, pinadas por vários inversos antigos): (1) `FOR UPDATE` → **`FOR NO KEY UPDATE`** em `salvar_card_planejamento` (:160) e `_salvar_modelo_bom_core` (:31) — elimina o 40P01 do aviso 6
(provado em ROLLBACK: o Salvar do Plan. Tecido deixa de ficar bloqueado; o residual volta a ser só o card em `_cards`); (2) o cabeçalho do Sheet com `proporcoes` e SEM `_bom` chama `_e1_plano_derivar(card)` (o `plan_rev` sobe e a aba velha do Plan. Tecido leva P0409 em vez de desfazer a proporção calada — pré-existente do 61º);
(3) o servidor preserva o `modelo_id` da vaga quando o card existe e o payload manda NULL (C-051; aviso `vinculo_preservado`); (4) o merge em árvore do Plan. Tecido. O C-056/C-057 (quem só vê o card navega sem gravar) SOBE NESTE DEPLOY (só site; ver o item 10 do SMOKE).

## O que o Claude NÃO faz sozinho

Rodar qualquer script deste kit sem a liberação EXPLÍCITA do dono para ESTE deploy; aplicar migration em produção; rodar `wrangler deploy`; decidir "custo fechado", "integrável ≠ 0" ou a lista da correção pelo dono; usar `/tmp/dburl.txt`; regerar as migrations/inversos (muda o pino);
ler ou escrever em `~/.sistrama` fora do `lib-kit.sh` rodando a pedido do dono.
