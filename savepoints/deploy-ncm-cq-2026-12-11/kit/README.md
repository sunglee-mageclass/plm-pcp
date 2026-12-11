# DEPLOY 59º (11/dez) — NCM só com 8 números + a página "Controle de Qualidade" vira "Expedição" (BANCO + SITE)

> **Banco ANTES do site, e o site LOGO DEPOIS** (ver M5 abaixo). 4 migrations de banco (uma delas com dado: limpeza dos NCM com ponto) + o site. Branch `fix/ncm-digitos-cq-expedicao` (worktree `ncm-cq-expedicao`). **Quem roda é o DONO** (nunca o agente). Pasta do kit: `savepoints/deploy-ncm-cq-2026-12-11/kit`. Roteiro curto no painel: `painel-roteiro.json`.
> **A prévia 5190 NÃO é fechada em momento nenhum**: o build do portão é feito numa **cópia limpa** do código (`~/deploy-build/ncm-cq-59`), nunca nesta worktree (o build regerava `src/routeTree.gen.ts`, que a prévia vigia).

## O que sobe
### Banco (4 migrations, nesta ordem; cada uma com BEGIN/COMMIT, guarda md5 e inverso em `supabase/rollback/`)
1. **`20261229100000_ncm_oito_digitos`** — função `fn_ncm_oito_digitos` + 3 gatilhos `trg_ncm_digitos` (`modelos`, `artigos`, `aviamentos`): **todo NCM que chega ao banco é gravado só com números e tem de fechar EXATAMENTE 8** (tela velha, importação, Exportar, Integração, API). Tira o que não é número ("6104.43.00" vira "61044300"); o que não fecha 8 é recusado com `ncm_invalido` (só se o NCM MUDOU: NCM antigo curto como "111111" não trava o resto do registro; o mesmo número em outra grafia conta como "não mudou"). `CREATE TRIGGER` pega trava de ESCRITA (ShareRowExclusive) nas 3 tabelas por alguns ms (leitura passa); `lock_timeout 1500ms` (55P03 = nada mudou). Não toca auth/storage/realtime.
2. **`20261229110000_ncm_oito_digitos_limpeza`** — correção ÚNICA: grava o NCM só com números onde, sem os não-números, fecha 8 (modelos, artigos, aviamentos; todas as lojas), com backup antes/depois em `public._bkp_ncm_digitos`. **Não mexe** nos travados (produto Integrável/Integrado com `ncm` nos campos da Integração) nem nos que não fecham 8. Só trava de LINHA; o `rev` dos cards limpos sobe 1 vez (Sheet aberto desses cards leva "outra pessoa salvou" uma vez).
3. **`20261229120000_ncm_exemplo_api`** — `_integracao_exemplo` (modo teste da API/Integração): o NCM do exemplo passa de `6109.10.00` para `61091000`. Só catálogo.
4. **`20261229130000_ncm_replicar_so_valido`** — `_replicar_cards_plan_tecido_core` (Replicar do Plan. Tecido): copia o NCM só se válido (senão copia vazio) — um NCM curto legado não derruba mais o lote. Só catálogo. (Não depende das outras; a ordem é convenção.)

### Site
- **NCM só com 8 números em todos os campos da tela:** Sheet do Planejamento, grade de Produtos, Cadastro/grade de Tecidos e Aviamentos, Integração › Produtos, Exportar › Visão Geral, Importar Dados (produto, tecido, aviamento). Digitando/colando só entram números (até 8); NCM que a pessoa MUDOU para menos de 8 fica vermelho e não salva (nas grades a linha recusa e as outras salvam); o valor antigo nunca é reescrito (NCM antigo com ponto/curto continua salvando outro campo). **Duplicar** um produto com NCM curto não copia o NCM e avisa. Erro do servidor `ncm_invalido` traduzido.
- **Página "Controle de Qualidade" → "Expedição"** na navegação (menu, cartão do hub, Home, título e breadcrumb da página, editor de permissões). A chave `producao_cq`, as rotas (`/expedicao/cq`) e os textos "Confirmar Controle de Qualidade" não mudam. O grupo continua "Expedição & Logística".
- Site = o código do 58º (`dbc6892a`, Ficha Técnica, já no ar) + a lista `EXPECT` do `pins.txt` (os arquivos de `src/` desta frente + testes + as 9 migrations/inversos).

## O que esperar HOJE (diagnóstico de produção do dono, 11/dez)
Se o Passo 0 do dia mostrar **qualquer número diferente destes, PARE e avise**:
- **24 NCM a limpar** = **16 produtos** + **6 tecidos** + **2 aviamentos** (Ave Rara: 16 produtos e 5 tecidos; Ark Store: 1 tecido e 1 aviamento; Loja Teste: 1 aviamento). Na ida, o NOTICE da limpeza tem de dizer `modelos limpos=16`, `artigos limpos=6`, `aviamentos limpos=2`, `total limpos=24`, `travados=0` nas 3 e `nao_fecha_8=1` em modelos e `nao_fecha_8=1` em aviamentos, `vazios=0`.
- **0 travados** na Integração.
- **2 não fecham 8 e ficam como estão:** o aviamento RABO DE RATO da Ave Rara (`5806200`) e o produto TOBMC10000009 "Blusa do Teste 1" da Loja Teste (`111111`).
- `_replicar_cards_plan_tecido_core` = `2f2669cf` e `_integracao_exemplo` = `cc50096b` (a guarda das migrations RECUSA e nada muda se for outro); nada da entrega existe ainda em produção; 0 lojas com nome próprio para a aba (`tab_labels.producao_cq`).

## Ordem e horário
**HORÁRIO CALMO para a ida** (a 100000 trava a escrita nas 3 tabelas por ms; a 110000 faz UPDATE nas ~24 linhas). **55P03/40P01 = nada mudou naquela migration: rode o script de novo** (também em horário calmo; o que já está DEPOIS o script pula). Banco → site sem demora (**M5**).

## O que o `pins.txt` fixa (e o `repin.sh`) — nenhum md5 fica escrito à mão nos scripts
`SITE_REF` = o último commit que tocou a **árvore inteira** (menos `savepoints/`, `docs/` e `.superpowers/`). `FILE` = md5 das **4 migrations e dos 5 inversos** (incluindo o `_down_drop`). `EXPECT` = a lista exata dos arquivos da árvore que o HEAD tem além do 58º. `FN` = md5 das 3 funções que a entrega toca, **lidos do TEXTO das migrations** (prosrc da função do gatilho; `pg_get_functiondef` ANTES/DEPOIS de `_integracao_exemplo` e de `_replicar_cards_plan_tecido_core`, conferindo ida × inverso). `NOAR` = md5 das funções que as migrations JÁ no ar (54º..57º) deixam e o Passo 0 prova em produção. Se qualquer SQL ou arquivo da árvore mudar depois da revisão, o Passo 0/ida/portão **PARAM** com "rode ./repin.sh": só o **controlador** faz (não toca em banco nem na rede), commita o `pins.txt` por caminho e avisa você ANTES.

## Passo a passo (scripts na pasta do kit; comandos completos no painel)
0. **Preparos (1 vez):** `chmod 600 /tmp/dburl.txt` e `chmod 600 "/Users/sunglee/PLM + Criação/plm-pcp/.env"` (os scripts avisam em destaque, sem bloquear, se a permissão estiver aberta). Não precisa copiar `.env` para a worktree: o portão copia o do projeto principal para a cópia de build.
1. **Prévia 5190** (portão da casa; local, nada vai para produção; **continua no ar o tempo todo**):
   ```
   "/Users/sunglee/PLM + Criação/banco-local/app-teste/subir-previa-ncm-5190.sh"
   ```
   Abra `http://localhost:5190`. O que olhar: (a) o menu e o hub dizem **"Expedição"** no lugar de "Controle de Qualidade" (e a Home); (b) num produto, digite um NCM com **7 números** (campo fica vermelho e o Salvar recusa) e com **8** (salva); cole "6104.43.00" → vira `61044300`; (c) **Duplicar** o TOBMC10000009 (NCM `111111`): o card novo nasce sem NCM e avisa; (d) em Importar Dados, um NCM com ponto vira só números. Se pedir ajuste: o controlador corrige, refaz o `./repin.sh` e avisa antes do passo 2.
2. **Passo 0 (só leitura — pode rodar HOJE, antes da janela; COLE A SAÍDA INTEIRA DE VOLTA):**
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ncm-cq-expedicao/savepoints/deploy-ncm-cq-2026-12-11/kit"
   ./passo0.sh
   ```
   Confere pelo git (branch, árvore limpa, o 58º contido, código = o revisado, `supabase/` = SÓ as 4 migrations + 5 inversos, md5 dos 9 SQL, lista do Passo 0 cobrindo TODA migration de `20261214` em diante) e roda a leitura em produção (transação READ ONLY): **A** estado das 4 migrations + md5 de ANTES das 2 funções (e que a função/os gatilhos novos AINDA NÃO existem); **B** os NCM por tabela e por loja (com caractere não-número, quantos ficam com 8 limpando, **travados com ponto — LISTADOS**, **curtos/compridos — LISTADOS**, vazios à parte); **D** (lição do incidente do 54º) **toda migration de `20261214` em diante, uma por uma**: no ar (provada por objeto/md5), arquivada (as 3 do preço do conjunto, ausência provada) ou pendente (as 4); **E** as lojas com nome PRÓPRIO para a aba `producao_cq` (continuam vendo o nome delas, não "Expedição" — só aviso); **G** horário calmo. Termina com `VEREDITO ok …`. **Qualquer `INESPERADO` ou `PARE` = pare e avise** (nada foi aplicado).
3. **Backup (rede de segurança; a ida EXIGE um conferido de menos de 6 h):** `./backup.sh` — pasta nova em `~/backup-ncm-cq-1112/AAAAMMDD-HHMMSS/` com os NCM de modelos/artigos/aviamentos (CSV), o texto das 2 funções antes e o `pg_dump` de `public`+`auth` (pelo container Docker; **conferido** pelo sumário: tem de listar os dados de `public.modelos` e `auth.users`). **Se a contagem de registros do CSV de qualquer tabela não bater com a da tabela, o backup é FATAL** (nenhum marcador é gravado; a ida não roda): rode de novo. Só então ganha o marcador `OK-COMPLETO`. (`./backup.sh --sem-dump` = escolha sua, marcador `OK-SEM-DUMP`.)
4. **Ida do banco (HORÁRIO CALMO):** `./ida.sh` (pede SIM). Refaz o Passo 0, exige o backup, aplica **só o que está ANTES** (NEUTRA = depois do freio, na 100000), e **depois de cada migration** confere o estado e imprime o resultado; a **limpeza é confrontada** com o que o Passo 0 previu (`limpos` por tabela = `ficam_8_limpando`). No fim exige as 4 DEPOIS, 0 NCM por limpar, os travados inalterados e o backup da limpeza com exatamente os registros limpos; termina com **"BANCO PRONTO"**. Não há teste de escrita em produção (nada de UPDATE de teste lá): a prova de comportamento está no ensaio na cópia; aqui se confere catálogo (gatilhos idênticos, ACL fechada, md5) e dado.
5. **Portão do site (não publica; ~2 min):** `./portao-site.sh` — (1/6) Passo 0 inteiro com o banco em DEPOIS; (2/6) o `.env` do projeto principal tem como valor EFETIVO (última atribuição) de `VITE_SUPABASE_URL` EXATAMENTE `https://ruinwcuabilumcspeyjk.supabase.co` e **não há** `VITE_SUPABASE_*`/`SUPABASE_URL`/`CLOUDFLARE_ENV` exportadas no terminal (o script lista só os NOMES); (3/6) cria a **cópia limpa** em `~/deploy-build/ncm-cq-59` (`git worktree add --detach` no `SITE_REF`; se já existe de uma rodada anterior, remove pelo `git worktree remove --force` antes; pasta que não é worktree = PARE), copia o `.env` (chmod 600) e clona o `node_modules` (`cp -c -R`, clone APFS, rápido e sem gastar disco; `--npm-ci` instala pelo `package-lock.json` na cópia se preferir); (4/6) build **na cópia**, árvore da cópia idêntica ao commit revisado depois do build, Worker `sistrama`, bundle com o host de produção e **nenhum outro** `https://<ref>.supabase.co` (cliente e servidor), sem banco local; **apaga o `.dev.vars` que o build grava** (cópia do `.env`, com segredos) e confere que **nenhum arquivo de `dist/` contém a chave de serviço nem a URL do banco com senha**; (5/6) tamanho do Worker (esperado ≈ **2538 KiB gzip**, o 58º no ar mediu ~2532; PARA se passar de 2900, limite do plano 3072); (6/6) `wrangler deploy --dry-run` na cópia. Termina com **"Portão OK. NADA foi publicado."**
6. **Antes de publicar — confira a versão ATIVA no Cloudflare** (o portão não vê isso daqui):
   ```
   ( cd ~/deploy-build/ncm-cq-59 && npx wrangler deployments status --name sistrama )
   ```
   Tem de mostrar a linha **`(100%) 5cf83723-82bd-44cc-ac12-1d7f4e99c8be`** (o 58º, Ficha Técnica). **Se mostrar OUTRA versão (ou mais de uma), PARE e avise:** houve deploy depois do 58º e este site o desfaria.
7. **Publicar (só o dono) — LOGO depois do banco:**
   ```
   ( cd ~/deploy-build/ncm-cq-59 && npx wrangler deploy )
   ```
   Anote o **Version ID NOVO** e o de volta (58º): `5cf83723-82bd-44cc-ac12-1d7f4e99c8be`. (Os parênteses `( … )` deixam o terminal FORA da cópia de build, que o passo 9 apaga.) O deploy publica o `dist/` que o portão gerou NESTA pasta: não rode outro build entre o portão e o deploy (se rodar, refaça o portão).
8. **Conferir na tela (Cmd+Shift+R; abas abertas antes precisam recarregar):** (a) o menu mostra **"Expedição"**; (b) abra um produto da Ave Rara que tinha NCM com ponto (ex.: um dos 16 limpos): o NCM aparece **só com números**; (c) digite **7 números** num NCM: fica vermelho e não salva; **8** salva; (d) em Integração › exemplo da API (modo teste), o NCM do exemplo é `61091000`.
9. **Limpeza da cópia de build (depois de tudo conferido; ela guarda o `.env` e o `dist/`):**
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ncm-cq-expedicao" && git worktree remove --force ~/deploy-build/ncm-cq-59
   ```

## Volta (só se precisar) — LIFO: SITE → `130000_down` → `120000_down` → `110000_down` → `100000_down`
> **Todos os comandos da volta começam por `cd` para uma pasta que EXISTE DEPOIS do passo 9** (a worktree e a pasta do kit); nenhum depende de `~/deploy-build/ncm-cq-59`, que o passo 9 apaga. Pode voltar antes ou depois da limpeza.
1. **SITE primeiro:** painel Cloudflare (Workers › sistrama › Deployments) volte ao Version ID do 58º `5cf83723-82bd-44cc-ac12-1d7f4e99c8be`, **ou** pelo terminal:
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ncm-cq-expedicao" && npx wrangler rollback 5cf83723-82bd-44cc-ac12-1d7f4e99c8be --name sistrama
   ```
2. **Banco:**
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ncm-cq-expedicao/savepoints/deploy-ncm-cq-2026-12-11/kit" && ./volta.sh
   ```
   (pede SIM; confere cada inverso contra o `pins.txt`): Replicar volta a copiar o NCM cru; o exemplo da API volta a `6109.10.00`; a limpeza é desfeita (o NCM **com ponto volta só onde o valor atual ainda é o que a limpeza deixou** — quem editou depois não é pisado; relata `devolvidos/ja_mudou/travados` por tabela; o backup FICA); a função do gatilho fica **NEUTRA** (passa-direto; os 3 gatilhos ficam inertes). O estado pós-volta no Passo 0 é **NEUTRA** (não "ANTES"), até o drop.
3. **FREIO DE EMERGÊNCIA** — só o `100000_down` (neutraliza o gatilho; os NCM gravados ficam como estão). Rápido, sem trava de tabela, qualquer hora, e **NÃO depende do estado do Passo 0** (a guarda md5 do próprio `_down` decide: aceita a função da ida ou a neutra; outro texto = recusa e nada muda):
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ncm-cq-expedicao/savepoints/deploy-ncm-cq-2026-12-11/kit" && ./volta.sh --freio
   ```
   Uma ida depois do freio restaura a função (o script trata NEUTRA como "aplicar").
4. **`./volta-drop.sh`** (SEPARADO e opcional, **horário calmo**):
   ```
   cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/ncm-cq-expedicao/savepoints/deploy-ncm-cq-2026-12-11/kit" && ./volta-drop.sh
   ```
   DROPA os 3 gatilhos e a função (o `_down_drop` da 100000; exige a função NEUTRA). `DROP TRIGGER` prende `auth`/`storage`/`realtime` até o COMMIT (medido: 26 relações com AccessExclusive; 1 transação por tabela, `lock_timeout 1500ms`, 3 tentativas).
5. ⚠️ **LIFO com os inversos ANTIGOS (M6):** com a **120000 viva**, `20261220100000_integracao_tecav_down` e a **volta de emergência da Integração** (`.superpowers/integracao/mig/volta-producao.sh`) **RECUSAM** (guardam o md5 de `_integracao_exemplo`): rode `./volta.sh` (130000_down e 120000_down) **ANTES**. Com a **130000 viva RECUSAM:** `20261018100000_down`, `20261014100000_down`, `20261005100000_down` e a guarda da `20261019300000` (e a IDA de cada uma); e **SOBRESCREVERIAM em silêncio** (CREATE OR REPLACE sem guarda): `20260930180000` (ida e `_down`), `20260903120000`/`130000`/`140000` e `20260908240000` — **NUNCA reaplique nenhuma dessas com a 130000 no banco.**
6. Dados que NÃO voltam sozinhos: o `rev` dos cards limpos (subiu 1×); a tabela de backup `public._bkp_ncm_digitos` (fica); NCM digitado só com números depois do deploy (o `110000_down` não o pisa).

## Avisos ao dono
- **M5 — publique o SITE logo depois do banco.** Site VELHO + banco novo por muito tempo: uma célula de NCM só com espaço numa importação de tecido/aviamento APAGARIA o NCM existente (o banco novo converte "só espaço" em vazio; antes a importação já o trocava por espaços). Site novo + banco velho é inofensivo.
- **Quem estiver com o sistema aberto antes do deploy precisa RECARREGAR (Cmd+Shift+R)**; quem estiver com o Sheet de um dos 24 cards limpos aberto vê "outra pessoa salvou" UMA vez (o `rev` subiu na limpeza).
- **Travados:** produto Integrável/Integrado com `ncm` nos campos e NCM com ponto NÃO é limpo (a trava da Integração vale). Hoje são **0**; se o Passo 0 mostrar algum, é um 2º passo com o dono (Voltar o produto na Integração, editar, marcar de novo).
- **Não fecham 8 (curtos):** ficam como estão e só aparecem em vermelho quando alguém mexer no NCM. **Duplicar** avisa e **Replicar** copia sem o NCM. INSERT sempre valida.
- **Lojas com nome próprio para a aba (bloco E do Passo 0):** hoje 0. Se aparecer alguma: "estas lojas têm nome próprio para a aba; se quiser 'Expedição' nelas, troque em Config da Loja › Nomenclaturas".
- O `.env` do projeto principal tem a chave de serviço do Supabase e a URL do banco com a senha: mantenha `chmod 600` (o portão avisa, sem bloquear). O build grava `dist/server/.dev.vars` (CÓPIA do `.env`, com a chave de serviço) na cópia de build: **o portão APAGA todo `.dev.vars` de `dist/` antes do dry-run e do deploy** (o deploy não precisa dele) e confere, pelo VALOR (só os NOMES são mostrados), que nenhum arquivo de `dist/` (os `.map` entram) contém o valor de variável secreta do `.env` (chave de serviço, URL do banco com senha...) **nem uma variante dele**: percent-decodificado, só a senha de qualquer URL `postgres(ql)://` (depois do 1º ou do último `:` antes do `@`), o payload (trecho do meio) de qualquer JWT `eyJ…` e o valor com `/` escapado como `\/` (JSON); o valor CRU de cada variável secreta é SEMPRE procurado (de qualquer tamanho); o piso de 12 caracteres vale só para as variantes derivadas; **segredo com valor cru de menos de 8 caracteres = PARE** ("segredo curto demais para conferir com segurança: confira à mão", só o NOME), e variável secreta com 0 variantes testadas também PARA (falha fechada). Achou = PARE (só os NOMES aparecem). Se o dry-run ainda citar `.dev.vars`, também é PARE.
- **Não apague** `/tmp/dburl.txt` nem os `~/backup-*` por causa deste deploy: ainda há deploys na fila que os usam. O backup `~/backup-ncm-cq-1112` É a volta manual de dado: só apague depois de tudo conferido.
- A URL do banco (com a senha) aparece no argv do `psql` por convenção do projeto (`psql "$(cat /tmp/dburl.txt)"`); mitigação: `umask 077` em todos os scripts e `chmod 600`.

## Provas feitas (11/dez, sem tocar em produção)
Ver o relatório `task-3-report.md` (ensaio no CLONE DESCARTÁVEL `ncm_ensaio` da cópia local — nunca na cópia principal — com Passo 0 → backup → ida → Passo 0 → ida de novo (idempotência) → volta → drop → segundo ciclo → freio; recusas: sem backup, migration ausente, md5/gatilho divergente, travado, 55P03; e a simulação do portão até o `wrangler deploy --dry-run` com `.env` de MENTIRA).

## Onde este kit foge do molde (Ficha Técnica / Fotos por cor / Exportar)
Tem BANCO (Passo 0, backup, ida, volta, `_down_drop`), mas **nenhum md5 está escrito à mão**: tudo vem do `pins.txt` (gerado do texto das migrations; `pins_ok` confere que o `pins.txt` ainda é igual ao texto). O Passo 0 lista **toda** migration de `20261214` em diante (lição do 54º) e o git confere que a lista não perde nem sobra nenhuma. **O build NÃO é feito na worktree** (cópia limpa no `SITE_REF` em `~/deploy-build/ncm-cq-59`; a prévia 5190 fica no ar). O `.env` é copiado pelo próprio portão a partir do projeto principal (não há mais o comando `cp` no roteiro).

## Alvo sempre conferido; ganchos de ENSAIO isolados
- **Fora do ensaio, todo script que fala com o banco** (`passo0.sh`, `backup.sh`, `ida.sh`, `volta.sh`, `volta-drop.sh`, `portao-site.sh`) confere, por um padrão que NUNCA mostra a senha, que o alvo é o banco de PRODUÇÃO: o **usuário** (`postgres.<ref>` do pooler) ou o **host** da URL tem de conter o ref `ruinwcuabilumcspeyjk`; senão PARA ("o alvo (host:porta/banco) NÃO parece o banco de PRODUÇÃO"). O `ida.sh` repete o alvo (sem senha) e os números esperados do dia (24 = 16/6/2; travados 0; nao_fecha_8 1 em modelos e 1 em aviamentos) logo acima do SIM, comparando com o Passo 0 do dia.
- **O portão só remove (`git worktree remove --force`) a pasta fixa do kit** (`~/deploy-build/ncm-cq-59`): recusa se a pasta não for exatamente essa, se for esta worktree/o checkout principal/uma pasta que contém uma delas, se não for uma worktree registrada, se estiver num ramo (a cópia do kit é sempre HEAD destacado) ou se não tiver a marca que o próprio portão grava ao criá-la (`kit-ncm-cq-59-marca`, no git-dir da worktree). Qualquer outra worktree (`ncm-cq-expedicao`, as outras do projeto) é recusada.
- **Ganchos de ensaio** (só para testar o kit contra um clone; **o dono nunca usa**): `KIT_ENSAIO_BUILD_DIR`, `KIT_ENSAIO_DB_DOCKER`, `KIT_ENSAIO_DBURL_FILE`, `KIT_ENSAIO_BKP_RAIZ`, `KIT_ENSAIO_ENV_ORIGEM`. **Só valem com `KIT_ENSAIO=1` explícito**; com algum definido sem isso, o script PARA. Com `KIT_ENSAIO=1` aparece o aviso grande "MODO ENSAIO — NÃO É PRODUÇÃO" e a conferência de alvo de produção é dispensada. Os nomes genéricos antigos (`DBURL_FILE`, `BKP_RAIZ`, `BUILD_DIR`, `ENV_ORIGEM`, `DB_DOCKER`) não valem mais para nada.
- **A ida repete o ALVO e os números do dia antes do SIM:** o pedido mostra o host (sem senha) e "esperado hoje: limpos 24 (modelos 16, artigos 6, aviamentos 2), travados 0, não fecham 8: 1 em modelos e 1 em aviamentos", ao lado dos números do Passo 0 de agora, com o veredito CONFERE/DIFERENTE (só informa; quem decide é você). Se o diagnóstico de produção mudar, os números esperados estão no topo do `lib-kit.sh` (`ESPERADO_*`).
- **Segredos nunca na linha de comando:** a conferência de segredos em `dist/` grava as variantes do valor num arquivo temporário (`umask 077`, `chmod 600`) lido por `grep -rqF -f`, apagado ao sair (`trap`) e a cada volta do laço; nenhum programa externo recebe o valor como argumento (não aparece no `ps`).

