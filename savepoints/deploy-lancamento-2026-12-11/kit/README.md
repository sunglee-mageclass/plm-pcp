# DEPLOY 60º (11/dez) — Lançamento configurável + Status "Aprovado" / Lacrado / Modelista / Molde (BANCO + SITE)

> **Banco ANTES do site.** 2 migrations de banco (nenhuma muda dado que já existe) + o site. Branch `feat/lancamentos-atributo` (worktree `lancamentos-atributo`). **Quem roda é o DONO** (nunca o agente). Pasta do kit: `savepoints/deploy-lancamento-2026-12-11/kit`. Roteiro passo a passo no painel: `painel-roteiro.json` (mensagens "Deploy Lançamento — Passo X de 11").
> **A prévia 5190 NÃO é fechada em momento nenhum**: o build do portão é feito numa **cópia limpa** do código (`~/deploy-build/lancamento-60`), nunca nesta worktree (o build regerava `src/routeTree.gen.ts`, que a prévia vigia).
> O que está no ar hoje é o **59º** (NCM só com 8 números + Expedição): Version ID `3a50673e-a923-4a70-bde4-ecd6345269d3`, código `40262103`. A volta do site é este Version ID.

## O que sobe

### O que muda para quem usa (em português simples)
- **Lançamento virou cadastro:** em **Cadastro › Atributos › Lançamentos** cada loja tem a sua lista (nasce com 1, 2, 3, 4, 5). Dá para **adicionar**, **renomear** (pode virar letra ou nome: "Outono") e **remover**. O cartão do produto continua guardando o NÚMERO: renomear muda só o que aparece, em todas as telas (Sheet, quadro, Dashboard, Relatório, Exportar). Remover um item **em uso** é recusado e a tela diz quantos usam; a **última** opção da loja não sai.
- **Os campos de Coleção** (Coleção, Subcoleção, Linha, Lançamento, Mês, Ano) saíram da seção "Coleção" e foram para **Informações Gerais do Produto**, depois da Subcategoria 2 e antes do Título para a página; as seções seguintes se renumeram sozinhas.
- **Status** com 4 opções: Em planejamento · **Em desenvolvimento** · **Aprovado** · Reprovado. "Em desenvolvimento" é só o **novo nome** do antigo "Planejado" (o valor gravado não muda); "Aprovado" é novo e libera o "Enviar Ordem de Criação" como o "Em desenvolvimento" libera.
- **Lacrado** (Sim/Não, nasce Não) ao lado do Status, travado junto com ele; o card lacrado aparece com **borda verde**. Não trava nada.
- **Modelista** virou uma seção própria (a Equipe deixa de mostrar o Modelista) e entrou o campo **Molde** (texto livre) dentro dela.
- **Filtros** Status / Lacrado / Molde na lista do Planejamento e no quadro do Desenvolvimento.
- **Exportar dados:** 3 colunas novas (Status, Lacrado, Molde). **Relatório:** a dimensão "Semana" passa a se chamar "Lançamento". Integração/API e Importar não mudam.

### Banco (2 migrations, nesta ordem; cada uma com BEGIN/COMMIT, guarda md5 e inverso em `supabase/rollback/`)
1. **`20261230100000_lancamento_opcoes`** — tabela `public.lancamento_opcoes` (número fixo + nome editável, 1 a 5 em cada loja, mais qualquer número já em uso), 3 RPCs (`lancamento_opcao_salvar`, `lancamento_opcao_excluir`, `lancamento_opcoes_uso`) + 2 auxiliares, `_seed_tenant_defaults` (loja nova/`reset_loja` nascem com 1 a 5) e o rótulo "Lançamento" do `_relatorio_catalogo`. **A ida RECUSA inteira** (P0001 `lancamento_valor_invalido`, nada muda) se algum valor de Lançamento em uso não for inteiro positivo: o Passo 0 lista isso antes. `CREATE POLICY` é o ÚLTIMO comando da transação: o hook do Supabase prende ~23 tabelas de login/arquivos/tempo real até o COMMIT (janela de milissegundos) — **HORÁRIO CALMO**. `lock_timeout 1500ms`: 55P03/40P01 = nada mudou.
2. **`20261230110000_status_lacrado_molde`** — 2 colunas em `modelos` (`lacrado boolean NOT NULL DEFAULT false`, `molde text`; `ADD COLUMN` com DEFAULT constante = só catálogo, sem reescrever a tabela) e o texto de 5 funções: `salvar_card_planejamento` (aceita `lacrado`/`molde`; `lacrado` só booleano), `_dashboard_colecao_core`, `_dashboard_producao_core` (comprado sem Ordem em `aprovado` conta em Desenvolvimento), `_exportar_produtos_core` (3 chaves), `_relatorio_dim_sql` (nomes da etapa). `AccessExclusive` em `modelos` por instantes. Exige a tabela da Lançamento (por isso vem depois).

### Site
- O código do 59º (`40262103`, já no ar) + a lista `EXPECT` do `pins.txt` (119 arquivos: `src/`, testes, `CLAUDE.md`, as 2 migrations e os 4 inversos).

## O que esperar HOJE (Passo 0 em produção)
Se o Passo 0 do dia mostrar **qualquer coisa diferente disto, PARE e avise**:
- `base59=OK` (a base é mesmo o 59º: `fn_ncm_oito_digitos`, os 3 gatilhos, `_integracao_exemplo` e `_replicar_cards_plan_tecido_core` no texto dele).
- **`m100000=ANTES` e `m110000=ANTES`** (`NEUTRA` só depois de uma volta; `DEPOIS` só depois da ida).
- `invalidos=0` (valores de Lançamento em uso que não são inteiro positivo) e `fora_de_1a5=0` (hoje nenhum; se aparecer, é só aviso: a ida cria a opção extra para a loja).
- `lojas=6`, `aprovados=0`, `lacrados=0`, `moldes=0`.
- md5 de ANTES (= produção hoje; a guarda de cada migration RECUSA e nada muda se for outro) e de DEPOIS, todos lidos do texto das migrations pelo `repin.sh`:

| objeto | ANTES (produção hoje) | DEPOIS |
|---|---|---|
| `_seed_tenant_defaults` | `68fa8c35` | `eb4068c2` |
| `_relatorio_catalogo` (se existir) | `06d88f98` | `453618c4` |
| `lancamento_opcao_salvar` / `_excluir` / `lancamento_opcoes_uso` | não existem | `3dc6fd7f` / `e4c2a126` / `4cf39274` (neutro após o `_down`: `c356c9a8` / `9fdd0e68` / `c6c4676f`) |
| `salvar_card_planejamento` | `ca8207f3` | `a0a165eb` |
| `_dashboard_colecao_core` | `e216bde5` | `4811dba2` |
| `_dashboard_producao_core` | `2faa3210` | `25c3e6b8` |
| `_exportar_produtos_core` | `d98c7e58` | `894a1594` |
| `_relatorio_dim_sql` | `6f090bc8` | `aee3188d` |

- **Pós-ida:** os 2 md5 acima em DEPOIS, `cards lacrados = 0`, `cards em 'aprovado' = 0` (a ida não muda nenhum card) e a tabela `lancamento_opcoes` com **1 = 1 | 2 = 2 | 3 = 3 | 4 = 4 | 5 = 5 em cada loja** (30 opções para 6 lojas).

## Ordem e horário
**HORÁRIO CALMO para a ida** (a policy da Lançamento prende login/arquivos/tempo real por milissegundos; a SLM pega `modelos` por instantes). **55P03/40P01 = nada mudou naquela migration: rode o script de novo** (também em horário calmo; o que já está DEPOIS o script pula — provado no ensaio). Banco → site sem demora (o site novo com o banco velho quebra; o site velho com o banco novo é inofensivo).

## O que o `pins.txt` fixa (e o `repin.sh`) — nenhum md5 fica escrito à mão nos scripts
`SITE_REF` = o último commit que tocou a **árvore inteira** (menos `savepoints/`, `docs/` e `.superpowers/`) = `64ccc0d4`. `FILE` = md5 das **2 migrations e dos 4 inversos** (`_down` e `_down_drop` de cada). `EXPECT` = a lista exata dos arquivos da árvore que o HEAD tem além do 59º. `FN` = md5 das funções que a entrega toca, **lidos do TEXTO** das migrations e dos inversos (cabeçalho `ACCEPTED-MD5` × guarda da ida × guarda do `_down` × `_down_drop`: o `repin` PARA se não baterem). `NOAR` = o que o 59º deixa no ar e o Passo 0 prova em produção. Se qualquer SQL ou arquivo da árvore mudar depois da revisão, o Passo 0/ida/portão **PARAM** com "rode ./repin.sh": só o **controlador** faz (não toca em banco nem na rede), commita o `pins.txt` por caminho e avisa você ANTES.

## Passo a passo (scripts na pasta do kit; comandos completos no painel — a numeração é a MESMA do painel: "Deploy Lançamento — Passo X de 11")
1. **Ler o que muda e preparar o terminal (preparos, 1 vez):** `chmod 600 /tmp/dburl.txt` e `chmod 600 "/Users/sunglee/PLM + Criação/plm-pcp/.env"` (os scripts avisam em destaque, sem bloquear, se a permissão estiver aberta). Terminal NOVO (sem `VITE_SUPABASE_*`/`SUPABASE_URL`/`CLOUDFLARE_ENV` exportadas). Não precisa copiar `.env` para a worktree: o portão copia o do projeto principal para a cópia de build.
2. **Backup (a ida EXIGE um conferido de menos de 6 h):** `./backup.sh` — pasta nova em `~/backup-lancamento-1112/AAAAMMDD-HHMMSS/` com o texto das 6 ou 7 funções que a ida troca (volta MANUAL das funções) e o `pg_dump` de `public`+`auth` pelo container Docker (**conferido** pelo sumário: tem de listar os dados de `public.modelos` e `auth.users`). Só então ganha o marcador `OK-COMPLETO` (do MESMO modo e MESMO alvo da ida).
3. **Passo 0 (só leitura — pode rodar antes da janela; COLE A SAÍDA INTEIRA DE VOLTA):** `./passo0.sh` — confere pelo git (branch, árvore limpa, o 59º contido, código = o revisado, `supabase/` = SÓ as 2 migrations + 4 inversos, **lista as migrations entre o 59º e o código revisado: têm de ser exatamente as 2**, md5 dos 6 SQL = `pins.txt`) e roda a leitura em produção (transação READ ONLY): **C** a base é o 59º; **A** estado das 2 migrations (ANTES/DEPOIS/NEUTRA pelo md5 vivo + ACL + colunas + ordem); **B** valores de Lançamento em uso (8 fontes); **D** status/dados novos; **E** horário calmo; **F** `datlocprovider` (informativo). Termina com a lista `RESUMO` (OK/AVISO/PARE) e `VEREDITO ok …`. **Qualquer `INESPERADO` ou `PARE` = pare e avise** (nada foi aplicado).
4. **Ida do banco (HORÁRIO CALMO):** `./ida.sh` (pede SIM). Refaz o Passo 0, exige o backup, mostra o ALVO (sem senha) e aplica **só o que está ANTES** (NEUTRA = depois de uma volta), MEDINDO o tempo de cada migration; **depois de cada uma** confere o estado. No fim exige as 2 DEPOIS, a lista 1 a 5 em TODA loja, `lacrados`/`moldes` iguais ao de antes (0 na 1ª ida) e nenhum status mudado; imprime a lista por loja e os md5 vivos; termina com **"BANCO PRONTO"**. Não há teste de escrita em produção: a prova de comportamento está no ensaio na cópia local.
5. **Conferir o resultado da ida** (você confere; o painel diz o que deve aparecer) e esperar ~10 s (o PostgREST recarrega o esquema).
6. **Portão do site (não publica; ~2 min):** `./portao-site.sh` — (1/6) Passo 0 inteiro com o banco em DEPOIS; (2/6) o `.env` do projeto principal tem como valor EFETIVO de `VITE_SUPABASE_URL` EXATAMENTE `https://ruinwcuabilumcspeyjk.supabase.co` e não há `VITE_SUPABASE_*`/`SUPABASE_URL`/`CLOUDFLARE_ENV` no terminal; (3/6) cria a **cópia limpa** em `~/deploy-build/lancamento-60` (`git worktree add --detach` no `SITE_REF`; se já existe de uma rodada anterior, remove pelo `git worktree remove --force` antes, só se tiver a marca do kit), copia o `.env` (chmod 600) e clona o `node_modules` (`cp -c -R`); (4/6) build **na cópia**, árvore idêntica ao commit revisado depois do build, Worker `sistrama`, **prova `grep -rl ruinwcuabilumcspeyjk dist/client/assets/*.js` (o bundle leva o host de produção)** e nenhum outro `https://<ref>.supabase.co`, sem banco local; apaga o `.dev.vars` que o build grava e confere que nenhum arquivo de `dist/` contém segredo do `.env`; (5/6) tamanho do Worker (**≈ 2550 KiB gzip pela estimativa do script**; o 59º no ar mediu 2539,71 KiB pelo wrangler; PARA se passar de 2900, limite do plano 3072); (6/6) `wrangler deploy --dry-run` na cópia. Termina com **"Portão OK. NADA foi publicado."**
7. **Antes de publicar — confira a versão ATIVA no Cloudflare** (o portão não vê isso daqui): `( cd ~/deploy-build/lancamento-60 && npx wrangler deployments status --name sistrama )` — tem de mostrar **`(100%) 3a50673e-a923-4a70-bde4-ecd6345269d3`** (o 59º). Outra versão (ou mais de uma) = PARE: houve deploy depois do 59º e este site o desfaria.
8. **Publicar (só o dono) — LOGO depois do banco:** `( cd ~/deploy-build/lancamento-60 && npx wrangler deploy )`. **Não** rode `npm run deploy` (pula as checagens). Anote o **Version ID NOVO** e o de volta (59º). Não rode outro build entre o portão e o deploy.
9. **Conferir na tela (Cmd+Shift+R):** ver o painel.
10. **Limpar a cópia de build** (guarda o `.env` e o `dist`): `cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/lancamentos-atributo" && git worktree remove --force ~/deploy-build/lancamento-60`.

## Volta (só se precisar; é o Passo 11 do painel) — LIFO: SITE → `20261230110000_down` → `20261230100000_down`
> Todos os comandos da volta começam por `cd` para uma pasta que EXISTE DEPOIS do Passo 10 (a worktree e a pasta do kit).
1. **SITE primeiro** (⚠️ site NOVO + banco neutro = TODO Salvar do Sheet do Planejamento recusa com `header_campo_invalido: lacrado,molde`, e a tela de Atributos avisa "lista bloqueada" ao salvar Lançamento): painel Cloudflare (Workers › sistrama › Deployments) volte ao Version ID do 59º `3a50673e-a923-4a70-bde4-ecd6345269d3`, **ou** pelo terminal:
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/lancamentos-atributo" && npx wrangler rollback 3a50673e-a923-4a70-bde4-ecd6345269d3 --name sistrama
   ```
2. **Banco** (pede SIM; mostra os números do que não volta):
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/lancamentos-atributo/savepoints/deploy-lancamento-2026-12-11/kit" && ./volta.sh
   ```
   Desfaz a Status/Lacrado/Molde (devolve o texto de ANTES das 5 funções) e depois a Lançamento (seed de lojas de antes, as 3 RPCs viram NEUTRAS, rótulo do Relatório volta a "Semana"). Só roda o inverso de quem está DEPOIS (o `_down` da Lançamento não é idempotente no ANTES puro: recusa "ida não aplicada"). O estado pós-volta no Passo 0 é **NEUTRA** (não "ANTES"): as funções voltam ao texto de antes, mas **a tabela e as colunas FICAM** — a ida restaura (provado no ensaio). Os dois `_down` são só catálogo: rápidos, qualquer hora.
3. **`./volta-drop.sh`** (SEPARADO e opcional, **horário calmo**, LIFO: Status/Lacrado/Molde primeiro): apaga o que a volta deixou. Pergunta, por escrito, antes de apagar dado: as colunas `lacrado`/`molde` só caem com a frase `APAGAR LACRADO E MOLDE` quando há card lacrado ou com molde (senão a etapa é pulada); a tabela `lancamento_opcoes` só cai com a frase `APAGAR TABELA DE LANCAMENTOS` (sem ela as funções saem e a tabela fica). As confirmações viram `SET LOCAL app.confirmo_apagar_lacrado_molde / app.confirmo_apagar_lancamento_opcoes = 'sim'` num arquivo temporário (vale também atrás do pooler); o arquivo original é conferido contra o `pins.txt` antes. `DROP COLUMN` e `DROP TABLE` pegam `AccessExclusive` (a tabela da Lançamento, por causa da FK, também em `tenants`: fila de até 1,5 s).
4. ⚠️ **LIFO com os inversos ANTIGOS:** com a ida viva, **RECUSAM** (P0001, nada muda): `20261221120000_fechamento_travas_down`, `20261103120000_mod_kanban_colecao_down`, `20261226100000_exportar_lancamento_down` e `20261219120000_relatorio_export_colaboradores_down` (as 5 funções da Status/Lacrado/Molde); `20261007100000_integracao_1_tabelas_down` e a volta de emergência da Integração (o seed de lojas da Lançamento: só aceitam o texto de antes); os `_down_drop` da S3a (`20261101100000`: o DROP do helper recusa enquanto as RPCs da Lançamento o citam) e da Modularidade (`20261103100000`, não recusa por causa desta frente, mas a ordem é a mesma). **Rode o `./volta.sh` ANTES de todos eles.**

### Dados que NÃO voltam sozinhos
- **O status `aprovado`** já gravado: o `_down` não mexe em nenhum card. Card em `aprovado` continua `aprovado`; no site VELHO ele aparece **sem status**, e o **Enviar Ordem de Criação dele fica BLOQUEADO** (o gate antigo exige "Planejado") até alguém passar o card a Planejado (pelo Sheet ou pela edição em massa). O comprado (revenda/importado) sem Ordem em `aprovado` volta a contar no balde Planejamento dos Dashboards.
- **Filtro salvo "Status = Aprovado":** quem salvou esse filtro continua com a lista filtrada, sem a opção visível no site velho — **limpar o filtro Status salvo**.
- **Lacrado e Molde:** as colunas e os valores ficam gravados (só caem no `volta-drop`, com a frase).
- **A tabela `lancamento_opcoes`** (com os nomes que as lojas configuraram): fica. O site velho volta a mostrar 1 a 5 e os cards continuam com o número.
Nada quebra nem se perde (o Salvar do site velho mantém `aprovado`); é só o que você precisa saber antes de decidir voltar.

## Avisos ao dono
- **Quem estiver com o sistema aberto antes do deploy precisa RECARREGAR (Cmd+Shift+R)** para pegar o site novo (a aba velha segue funcionando contra o banco novo: as telas novas só aparecem com o site novo).
- **Site VELHO + banco novo** (entre a ida e o site) é inofensivo. **Site NOVO + banco VELHO quebra** (o Salvar do Sheet recusa `lacrado`/`molde` e a tela de Atributos não acha as RPCs): por isso o banco vem antes e o site logo depois.
- O `.env` do projeto principal tem a chave de serviço do Supabase e a URL do banco com a senha: mantenha `chmod 600` (o portão avisa, sem bloquear). O build grava `dist/server/.dev.vars` (CÓPIA do `.env`) na cópia de build: **o portão APAGA todo `.dev.vars` de `dist/` antes do dry-run e do deploy** e confere, pelo VALOR (só os NOMES aparecem), que nenhum arquivo de `dist/` (os `.map` entram) contém segredo do `.env` nem uma variante dele.
- **Não apague** `/tmp/dburl.txt` nem os `~/backup-*` por causa deste deploy: ainda há deploys na fila que os usam. O backup `~/backup-lancamento-1112` É a volta manual: só apague depois de tudo conferido.
- A URL do banco (com a senha) aparece no argv do `psql` por convenção do projeto (`psql "$(cat /tmp/dburl.txt)"`); mitigação: `umask 077` em todos os scripts e `chmod 600`.

## Provas feitas (11/dez, sem tocar em produção)
Ensaio na **cópia local** (porta 54422; backup antes em `~/backup-copia-local-antes-ensaio-kit-60-*.dump`) e num **clone descartável** (banco `ensaio_antes`, só nesta máquina) com os ganchos de ensaio. Estados vistos no Passo 0: DEPOIS/DEPOIS → (`volta.sh`) NEUTRA/NEUTRA → (`ida.sh`) DEPOIS/DEPOIS → (`ida.sh` de novo) "nada a aplicar". No clone: DEPOIS/DEPOIS → NEUTRA/NEUTRA → (`volta-drop.sh` com as frases) **ANTES/ANTES de verdade** → (`ida.sh`) DEPOIS/DEPOIS, o caminho que a produção vai percorrer; mais: valor inválido em uso (Passo 0 PARA), ordem trocada (Passo 0 PARA; a volta só desfaz o que está DEPOIS), `ida.sh` sem backup (recusa), 55P03 de verdade na SLM (mensagem, nada muda, rerun aplica só o que falta), `volta-drop.sh` com frase errada (etapa pulada) e com as frases certas, e os `_down_drop` num arquivo com `COMMIT` trocado por `ROLLBACK` (com e sem a confirmação). Portão do site na cópia limpa até o passo 5/6 (o `wrangler deploy --dry-run` **não** foi exercitado no ensaio). Tempos na cópia local: Lançamento ≈ 0,08 s, Status/Lacrado/Molde ≈ 0,04 s (em produção a policy pode demorar mais).

## Onde este kit foge do molde do 59º
- **Sem a lista gigante de migrations do Passo 0 (bloco D) e sem os pinos `NOAR_CABECALHO`/`NOAR_PROSRC` das 48 migrations antigas:** a prova de que não há outra migration pendente (lição do incidente do 54º) é do REPOSITÓRIO e está no `preflight_git` (`supabase/` do HEAD = exatamente as 2 migrations + 4 inversos contra o 59º; as migrations entre o 59º e o código revisado são LISTADAS na saída do Passo 0 e têm de ser as 2). No banco, o bloco C prova que a base é o 59º (função `fn_ncm_oito_digitos`, 3 gatilhos, `_integracao_exemplo`, `_replicar_cards_plan_tecido_core`) e os blocos A provam o ANTES de cada função que as 2 migrations trocam.
- **Sem dado novo a backupar em CSV** (a 59 fazia CSV do NCM): esta ida não muda dado; o backup é o texto das funções + o dump conferido.
- **Estado NEUTRA** (além de ANTES/DEPOIS): os dois `_down` são neutros (tabela e colunas ficam), então depois da volta o banco NÃO está "ANTES"; o Passo 0 diz NEUTRA e a ida restaura.
- **`volta-drop.sh` com frases de confirmação** para os dois dados que se perdem (colunas com valor; tabela com os nomes das lojas), em vez de um GUC solto.
- **Novo gancho de ensaio** `KIT_ENSAIO_PULA_DRYRUN` (só vale com `KIT_ENSAIO=1`): o portão do ensaio PARA antes do `wrangler deploy --dry-run`.

## Alvo sempre conferido; ganchos de ENSAIO isolados
- **Fora do ensaio, todo script que fala com o banco** (`passo0.sh`, `backup.sh`, `ida.sh`, `volta.sh`, `volta-drop.sh`, `portao-site.sh`) confere a URL de verdade (sem mostrar a senha): tem de ser o host `db.ruinwcuabilumcspeyjk.supabase.co` OU um host `*.pooler.supabase.com` com o usuário `postgres.ruinwcuabilumcspeyjk`, e a query não pode trazer `host=`, `hostaddr=`, `port=`, `service=` nem `%`; senão PARA. O `backup.sh` grava no marcador o **modo** (ensaio/producao) e o **alvo** (host:porta/banco, sem usuário nem senha); a ida só aceita marcador do MESMO modo e do MESMO alvo.
- **O portão só remove (`git worktree remove --force`) a pasta fixa do kit** (`~/deploy-build/lancamento-60`) e só com a marca do próprio portão (`kit-lancamento-60-marca`, no git-dir da cópia), HEAD destacado, worktree registrada deste repositório; qualquer outra pasta é recusada.
- **Ganchos de ensaio** (só para testar o kit contra um clone; **o dono nunca usa**): `KIT_ENSAIO_BUILD_DIR`, `KIT_ENSAIO_DB_DOCKER`, `KIT_ENSAIO_DBURL_FILE`, `KIT_ENSAIO_BKP_RAIZ`, `KIT_ENSAIO_ENV_ORIGEM`, `KIT_ENSAIO_PULA_DRYRUN`. **Só valem com `KIT_ENSAIO=1` explícito**; com algum definido sem isso, o script PARA. Com `KIT_ENSAIO=1` aparece o aviso grande "MODO ENSAIO — NÃO É PRODUÇÃO". No ensaio `KIT_ENSAIO_DBURL_FILE`, `KIT_ENSAIO_BKP_RAIZ` e `KIT_ENSAIO_BUILD_DIR` são OBRIGATÓRIOS e a URL do ensaio **não pode citar o ref de produção**.
- **Segredos nunca na linha de comando:** a conferência de segredos em `dist/` grava as variantes do valor num arquivo temporário (`umask 077`, `chmod 600`) lido por `grep -rqF -f`, apagado ao sair.
