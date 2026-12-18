# DEPLOY A2 (63º) — LOSS do tecido no Plan. Tecido (+ hierarquia de foto, só site) — BANCO + SITE — kit PRÓPRIO

> **Banco antes do site.** 2 migrations, **SÓ catálogo** (`20261231370000_loss_tecido_compra`: 1 função nova + 2 trocadas; `20261231375000_loss_plano_no_cad`: 1 trocada; nenhuma trava de tabela, nenhum dado muda, **qualquer hora**) + o site. Branch `deploy/a2-2026-12` (worktree `deploy-a2`). Pasta do kit: `savepoints/deploy-a2-loss-foto/kit`.
> **Este README é o roteiro para o PAINEL** (1 mensagem por passo; a do "Volta" fica fixada o deploy inteiro). Nada daqui está no ar.
> O que está no ar hoje é o **62º = Deploy A** (grade E1 + Entrada + pai por cor; 16 migrations `130000…350000` já aplicadas), código `55a07d64`, **Version ID `5e988d04-c7c4-4d33-b957-47b7d920105e`** (é a VOLTA do site; o portão PARA se o ativo não for este).
> Este kit nasceu do kit FINAL do Deploy A (tag `deploy-a-kit`). **O `savepoints/deploy-a-2026-12/kit/` NÃO foi alterado**: é a referência de volta do 62º. Aqui não há autor, correção única, freio nem drop (as duas só trocam texto de função; a 370000 cria 1 helper).
> **Hierarquia de foto** (modelo > croqui > desenho técnico > referência): **só site, sem migration**, sobe no mesmo SITE.

## ANTES de pedir a liberação ao dono — pendências CONHECIDAS do kit (o controlador confere; nada disto é do dono)

1. **Junção FEITA em 18/dez** na branch `deploy/a2-2026-12` (worktree `deploy-a2`), a partir do `1529007b` (= o 62º `55a07d64` + o repin do kit do Deploy A), e `pins.txt` COMPLETO pelo `./repin.sh` (tem `SITE_REF` e `EXPECT`). ⚠️ Se a junção tiver de ser refeita: o LOSS entra por **`git cherry-pick -x`** dos 12 commits, **NUNCA por `git merge`** — os reverts `00baa475`/`a0f655de` estão na história do 62º, e o merge dá 5 conflitos e APAGA em silêncio `tests/fixtures/loss-tecido-casos.ts`. A foto entra depois, por `git merge foto/hierarquia` (1 conflito, no CLAUDE.md), restaurando `savepoints/deploy-a-2026-12/kit/` do `1529007b` (o commit `360cd823` da foto edita o README de lá, que fica intocado). Mudou código depois do repin = rode `./repin.sh` de novo e commite SÓ o `pins.txt`.
2. **O que foi exercitado** (contra a CÓPIA LOCAL, em `KIT_ENSAIO=1`, nada aplicado): `passo0.sh` inteiro (git + banco: 16 de 16 em DEPOIS, 370000 em ANTES → `PRE-IDA`), `backup.sh --sem-dump`, `ida.sh` até a pergunta do SIM (cancelada), `volta.sh` ("nada a desfazer"), a guarda do `portao-site.sh` (recusa sem POS-IDA) e a recusa do `passo0.sql` com um md5 da base adulterado (`INESPERADO`). **NÃO foi exercitado:** a ida e a volta APLICANDO de verdade num banco descartável, o `npm ci`/build/`wrangler` do portão e o `pg_dump`. A migration e o `_down` já foram provados aplicando em txn revertida (gerador) e pelo `loss-tecido.test.ts` (ida, guarda, pós-condição, `_down`, LIFO). Se o dono quiser, o ensaio real (como o I6 do Deploy A) é o passo seguinte.
3. O cabeçalho da migration ainda diz "no kit conjunto do Deploy A, depois da 350000": é só COMENTÁRIO e ficou como está (o texto do arquivo está provado por md5; mexer nele muda o pino). A ordem correta é a deste README: **`370000 → 375000 → SITE`**.
4. **Version ID do 62º** (`5e988d04-…`) = o valor informado pelo coordenador do projeto, fixado em `VERSAO_62` no `lib-kit.sh`. Se o portão disser que a versão ativa é OUTRA, **PARE**: alguém publicou depois do Deploy A (ou o A2 já subiu). Só o controlador troca `VERSAO_62`, depois de conferir no painel.
5. **1ª execução real = SÓ `./passo0.sh`** (leitura): prova a forma da URL (conexão direta ou Session pooler `:5432`) e o estado de produção antes de qualquer outra coisa.

## Regras de quem roda (valem para o kit inteiro)

- **O Claude só RODA este kit com liberação EXPLÍCITA do dono PARA ESTE deploy** (na hora que ele mandar ou no dia/hora que ele marcar). Sem a liberação: só leitura na CÓPIA LOCAL.
- **URL do banco de produção: `~/.sistrama/producao-db-url`** (uma linha; `chmod 600`; fora do projeto; nunca no `.env`). **NUNCA `/tmp/dburl.txt`** (o `lib-kit.sh` RECUSA esse caminho). Arquivo ausente, vazio, com permissão aberta ou apontando para outro banco = **PARE** (nada é feito).
  Formas aceitas: a **conexão direta** (`postgresql://postgres:<senha>@db.ruinwcuabilumcspeyjk.supabase.co:5432/postgres`) ou o **Session pooler** (`postgresql://postgres.ruinwcuabilumcspeyjk:<senha>@<host>.pooler.supabase.com:5432/postgres`, **porta 5432**). O pooler em **modo TRANSAÇÃO (6543) é RECUSADO**. Senha com `@`, `:` ou `/` tem de estar **codificada** (`%40`, `%3A`, `%2F`).
  **A senha NUNCA vai na linha de comando**: o kit usa `PGHOST`/`PGPORT`/`PGUSER`/`PGDATABASE` e um `PGPASSFILE` temporário (`chmod 600`, apagado ao sair). Nada imprime a URL/senha.
- Erro ANTES de gravar = parar e explicar. Erro DEPOIS de gravar = a VOLTA do kit primeiro; correção só testada na cópia, com nova liberação. **Nunca** `psql -1`, nunca `\i` dentro de `BEGIN…ROLLBACK`.
- 55P03/40P01 = **nada mudou** naquele arquivo: o kit repete o MESMO arquivo (até 3 tentativas, 6 s entre elas).
- Ensaio (só para testar o kit numa cópia): `KIT_ENSAIO=1` + `KIT_ENSAIO_DBURL_FILE`/`KIT_ENSAIO_BKP_RAIZ`/`KIT_ENSAIO_BUILD_DIR` (+ `KIT_ENSAIO_DB_DOCKER`, `KIT_ENSAIO_ENV_ORIGEM`, `KIT_ENSAIO_PULA_DRYRUN`, `KIT_ENSAIO_VERSAO_ATIVA_ARQ`). Sem `KIT_ENSAIO=1` qualquer gancho PARA o script.

## ORDEM ÚNICA

```
(Deploy A, 62º, já em produção)  130000 … 350000
370000   (LOSS do tecido na compra; só catálogo, QUALQUER hora)
375000   (% Loss do Plan. Tecido acompanha no % Loss CAD; só catálogo, QUALQUER hora)
→ SITE (portão em CÓPIA separada + `npx wrangler deploy`)       ← SEMPRE por ÚLTIMO   [inclui a hierarquia de foto: só site]
```
A **360000 está reservada** (pacote "concorrência") e **não existe no repositório**: a ordem é `350000 → 370000 → 375000`.
**VOLTA (LIFO; o SITE primeiro):** `SITE → 375000_down → 370000_down`. O Deploy A NÃO é desfeito por este kit (tem o próprio: `savepoints/deploy-a-2026-12/kit/volta.sh`, que começa por `350000_down` e só vale com o A2 já desfeito).

| Migration | O que faz | Trava | Horário |
|---|---|---|---|
| `20261231370000_loss_tecido_compra` | helper `_plan_tecido_metros_variante` (consumo × (1 + perda) × grade × mult) + `_plan_tecido_nec_variante_core` (2 ramos: não cortado pela grade com perda; cortado pela metragem ENVIADA) + `_plan_tecido_previa_pedido_core` (crédito do que o card cortado já baixou) | só catálogo | qualquer |
| `20261231375000_loss_plano_no_cad` | `_e1_card_gravar_do_plano`: a "% Loss" mudada no Plan. Tecido vai também para a "% Loss CAD" (e refaz o custo do tecido no CAD) enquanto o card não foi à Explosão, não foi lançado e o custo não está fechado; consumo e perda mudados viram linha na Auditoria | só catálogo | qualquer |

## O QUE O DONO DECIDE / APROVA

1. **Liberar o kit PARA ESTE deploy** e marcar o horário (qualquer hora serve; o kit pede um SIM por passo).
2. **Backup:** o padrão é o backup COMPLETO (`./backup.sh`, com `pg_dump`). Como as migrations NÃO mudam dado (só texto de função, devolvido pelos `_down`), o dono pode escolher seguir só com o texto das funções (`./backup.sh --sem-dump` + `./ida.sh --aceito-sem-dump` + digitar `SEM-DUMP`). É decisão dele pelo painel.
3. **Entender os AVISOS DO DIA** (abaixo): os números de necessidade e de "A comprar" SOBEM de propósito (a perda entra na conta).
4. **Não há aviso ao ERP** (a API não muda neste deploy).

## AVISOS DO DIA (antes de ligar)

Números MEDIDOS na CÓPIA de 17/dez (Ave Rara, coleção RESORT 27; a produção terá os dela — o que vale é a ordem de grandeza):
1. **A necessidade e o "A comprar" SOBEM.** Necessidade 97.417,25 → **101.336,34 m (+4,0 %)**; "A comprar" 29.247,66 → **30.667,07 m (+4,9 %)**; as 202 linhas de cobertura são as mesmas. Motivo: a **perda** (% Loss do card) passa a contar na compra (os produtos não cortados sobem de 89.402 para 93.209 m) e o produto **já cortado** passa a contar pelo que foi **enviado ao corte** (8.015 m pela grade → 7.390 m enviados + 737 m de um cortado sem enviada, que segue pela grade).
2. **Mais itens no assistente "Fazer pedido":** 89 linhas (cor × tecido) que hoje têm "a comprar" 0 passam a ter necessidade maior; em **10** delas o "a comprar" deixa de ser 0. O pedido (`qtd`, arredondado a cada 10 m ou 5 kg) também sobe.
3. **Exemplos para conferir:** BTCC0541 (CALÇA ANDREZA, perda 5 %, 104 pç, 1,72 m/pç): **178,88 → 187,82 m** (= a reserva do estoque) e custo do tecido por peça 34,46 → **36,19** (= o card). A cor VERMELHO-CEREJA (3 cards): 765,68 → **803,96 m**; o pedido de 290 kg passa a **300 kg**.
   OPVC1596 (cortado): 600 m pela grade → **541,8 m** enviados (OFF WHITE 247 · PRETO 127,8 · VERMELHO-CEREJA 167), nada pedido 2×. OPVC1616 (cortado): enviado 432 m; 206,22 m que o card já tirou de rolos de fora entram como crédito; o déficit de corte (144 m) segue "a comprar".
4. **Crédito do cortado:** na cópia o crédito novo é 427,22 m e **não muda o "a comprar" de nenhuma linha** dessa coleção (a pedida das OCs com card já cobre). O efeito aparece quando um card cortado baixou de um rolo que nenhuma OC da coleção cobre.
5. **Regras que o dono já decidiu:** card cortado SEM metragem enviada em nenhuma cor continua pela grade × (1 + perda) até a enviada existir; o material do corte que não está no plano (ex.: a entretela) também conta pelo enviado; o custo da vaga e o poder de venda do Resumo passam a usar o mesmo custo do card (com perda); a baixa de estoque **não muda** (segue a metragem enviada da Explosão).
6. **Janela "banco → site":** publique o site LOGO depois do banco. Site VELHO + banco novo por minutos é aceitável (o "a comprar ao vivo" do site velho **subestima** até recarregar); site NOVO + banco VELHO **não** se faz.
7. **Abas abertas precisam RECARREGAR** (Cmd+Shift+R) depois do site novo. Uma cor da Explosão que não está na ficha de materiais só aparece na tela depois de recarregar o card (o servidor já a conta).
8. **Pedidos já gerados** (OCs) não mudam. A volta também não os muda.
9. **Residual conhecido (raro; 0 casos na cópia):** OC que não é da coleção com sobra menor que a baixa do card cortado. Documentado no CLAUDE.md.
10. **ANTES da ida, anote** o "A comprar" total do Resumo de uma coleção grande (ou da RESORT 27), para comparar depois (o esperado é subir ~4–5 %, não dobrar nem zerar).

## ROTEIRO (1 mensagem de painel por passo)

**PASSO 0 — preparar (sem tocar em produção).** No terminal do dono: `cd "<worktree deploy-a2>" && git rev-parse --abbrev-ref HEAD` = `deploy/a2-2026-12`; `git status` limpo; `ls -l ~/.sistrama/producao-db-url` = `-rw-------`. Docker rodando (o backup usa o container). Se o Passo 1 disser "difere da versão aprovada em pins.txt" ou "pins.txt sem SITE_REF", **PARE** (o controlador roda o `repin.sh`; o dono não).

**PASSO 1 — Passo 0 do banco e do git (SÓ LEITURA).** `cd savepoints/deploy-a2-loss-foto/kit && ./passo0.sh` — **cole a saída inteira**. Tem de terminar em `VEREDITO ok` e `situacao=PRE-IDA`. O que prova:
branch/árvore/SITE_REF/EXPECT; o 62º contido; **`git diff` do 62º até o HEAD em `supabase/` = SÓ a 370000, a 375000 e os inversos delas** (TODA migration do repositório que não está em produção — qualquer outra = PARE); md5 dos 4 SQL = `pins.txt`; as **16 migrations do Deploy A TODAS em DEPOIS** (funções, objetos, dependências, ACL); a 370000 em ANTES (nec `825a4b1b…`, prévia `149ccb37…`, helper inexistente) e a 375000 em ANTES (`_e1_card_gravar_do_plano` `4c5437ef…`); contagens. Qualquer `INESPERADO` = **PARE e avise**.

**PASSO 2 — backup.** `./backup.sh` (pg_dump do **container** Docker 17; schemas `public` + `auth`, conferido pelo sumário; mais o texto exato das 3 funções de ANTES e o estado das migrations). Pasta nova em `~/backup-deploy-a2/AAAAMMDD-HHMMSS/` com marcador `OK-COMPLETO`; a ida só aceita backup de **menos de 6 h**, do MESMO modo e alvo, COMPLETO (ver "O que o dono decide", item 2). Não apague até o deploy estar conferido E você não precisar mais da volta.

**PASSO 3 — a ida do banco.** `./ida.sh` — cada passo mostra o que faz e a trava, pede **SIM**, é cronometrado e é conferido pelo Passo 0 (ordem em prefixo, 0 função fora da cadeia, dependências intocadas iguais). No fim: `BANCO PRONTO` e as contagens (cards, OCs, kanban, auditoria: nenhuma pode diminuir; se diminuir, o kit PARA com o banco já em POS-IDA — confira pela Auditoria e siga para o portão sem demora). Retomável: rodar de novo pula o que já está DEPOIS.

**PASSO 4 — espere ~10 s** (o PostgREST recarrega o esquema) e rode o portão.

**PASSO 5 — portão do site.** `./portao-site.sh` (build numa **CÓPIA limpa** `~/deploy-build/deploy-a2`; a prévia 5190 não é tocada): banco POS-IDA + git; `.env` com a URL de produção EXATA; `npm ci` (PRECISA DE REDE: o xlsx vem de `cdn.sheetjs.com`); build; bundle com o host de produção e SÓ ele; sem segredo em `dist/`; **Worker < 2900 KiB** (o Deploy A mediu 2420 KiB; limite do plano Free 3072); `wrangler deploy --dry-run`; e **7/7: lê o Version ID ATIVO** (`wrangler deployments status --json`, só leitura) — PARA se não houver exatamente 1 versão a 100% e **PARA se não for o 62º** (`VERSAO_62`). Precisa de `npx wrangler login`. Nada é publicado.

**PASSO 6 — publicar (só o dono, ou o Claude com a liberação dele).** Confira a linha "Versão ATIVA agora = o 62º" na saída do portão. Só então: `( cd ~/deploy-build/deploy-a2 && npx wrangler deploy )` — **logo** (o banco novo está esperando o site). Anote o Version ID NOVO e o tamanho do Worker.

**PASSO 7 — Cmd+Shift+R e SMOKE (abaixo).** **PASSO 8 — limpar** a cópia de build (tem o `.env` e o `dist`): `cd "<worktree>" && git worktree remove --force ~/deploy-build/deploy-a2`.

**PASSO 9 (VOLTA — fixar no painel o deploy inteiro).** **Version ID do 62º (a volta do site): `5e988d04-c7c4-4d33-b957-47b7d920105e`.** O kit lê `pins.txt` e os inversos do **HEAD da branch**; o controlador marca o commit APROVADO usado na ida com a tag `deploy-a2-kit` e a volta (dias depois) é rodada **a partir dessa tag**.
(1) SITE: painel Cloudflare ou `cd "<worktree>" && npx wrangler rollback 5e988d04-c7c4-4d33-b957-47b7d920105e --name sistrama` (de uma pasta que EXISTE; não da cópia de build). (2) Banco: `cd savepoints/deploy-a2-loss-foto/kit && ./volta.sh` (decide pelo md5 vivo; 2 passos, cada um com SIM; só catálogo, qualquer hora).
**O que NÃO volta sozinho:** as migrations não escrevem dado; as perdas/custos de CAD e as linhas de Auditoria que os USUÁRIOS gravaram depois da ida ficam. Pedidos (OCs) feitos depois da ida seguem como foram gerados. O `370000_down` apaga o helper SÓ se nenhuma outra função de `public` o cita (senão `loss370_down` e nada muda).
**Com a 375000 viva, o `20261231176000_down` (Deploy A) RECUSA (`e1b8_down`)**: desfaça a 375000 antes.
**Inversos ANTIGOS que RECUSAM com a 370000 viva** (desfazer a 370000 antes; a LIFO deste kit já respeita): `20261117100000_est_reserva_outras_down`, `20261116100000_f3_1_papel_substituto_down`, `20261115100000_f3_resumo_transparencia_down` e `20261025400000_plan_tecido_reprovado_down` (cada um só passa depois do anterior: EST → F3.1 → F3 → R15b).

## SMOKE pós-site (o dono, ~10 min)

1. **Plan. Tecido › Ave Rara › RESORT 27 › card BTCC0541:** o tecido mostra **187,82 m** (número da cópia; em produção confira que o do Plan. Tecido = o "reservado" do mesmo card no estoque); o campo **"% Loss"** aparece na linha abaixo do consumo e é **editável** (trava junto com o consumo: lançado, na Explosão ou custo fechado). Mude, salve, abra o card no Planejamento: o "% Loss" do tecido **e o "% Loss CAD"** acompanham; **salve também no Planejamento e volte ao Plan. Tecido: o valor novo continua** (depois volte o valor). Num produto com **custo fechado**, nem consumo nem % Loss deixam mudar (Plan. Tecido e Planejamento).
2. **Card já cortado (OPVC1596, VESTIDO ANGEL):** cada cor mostra o selo **"CORTADO · X m"** (247 · 127,8 · 167 = **541,8 m**) e o "A comprar" dele é 0. No Modo Plano, passe o mouse no COMPR/EST de uma cor cortada: aparece "já cortado (baixado)".
3. **Vaga SEM card:** digite uma perda (ex.: 5) → a metragem da cor sobe 5 % na hora; Salvar; abra de novo: a perda ficou. Perda fora de 0–100 não é aceita pela tela (clampa).
4. **Resumo/Modo Plano/"Fazer pedido":** o "A comprar" total da coleção subiu na ordem esperada (item 10 dos avisos); a prévia do pedido (quantidade em kg/m) bate com o "A comprar" da cor.
5. **Custo:** o custo do tecido da vaga e o poder de venda do Resumo batem com o custo do card.
6. **Manual › Plan. Tecido:** os campos "% Loss (perda do tecido)" e "Selo CORTADO" existem; "Necessidade" e "A comprar" citam a perda e o cortado.
7. **Hierarquia de foto** (só site): uma tela com foto de produto mostra primeiro a foto do modelo; sem ela, o croqui; depois o desenho técnico; por último a referência.
8. Console do navegador sem erro de RPC inexistente (42883/42703) nas telas acima.

## Pinos (`pins.txt`) — nenhum md5 digitado à mão

`SITE_REF` (o último commit que tocou a ÁRVORE fora de `savepoints/`, `docs/`, `.superpowers/`), `FILE` (md5 dos **4** SQL: a 370000, a 375000 e os `_down`), `EXPECT` (arquivos da árvore além do 62º) e as linhas derivadas
(`FN` = a CADEIA ANTES → DEPOIS por função e migration; `NEU`, `DEP`, `TRG`/`IDX`/`CHK`/`COL`, `NOAR`), **lidos do TEXTO das 18 migrations** — as 16 do Deploy A (a base, só para o Passo 0 provar que estão em DEPOIS) a 370000 e a 375000 (`deriva-pins.pl`: PARA se a cadeia não fecha ou se um md5 DEPOIS não aparece na guarda da própria migration).
Se a migration/inverso for regerada, rode `./repin.sh` (controlador) e comite SÓ o `pins.txt`. Conferir os 4 `FILE` a partir da raiz: `awk '$1=="FILE"{print $2, $3}' savepoints/deploy-a2-loss-foto/kit/pins.txt | while read f m; do [ "$(md5 -q "$f")" = "$m" ] && echo "OK $f" || echo "DIFERE $f"; done`.

## Arquivos do kit

`lib-kit.sh` (comum) · `passo0.sh` + `passo0.sql` (só leitura) · `backup.sh` · `ida.sh` · `volta.sh` · `portao-site.sh` · `repin.sh` + `deriva-pins.pl` + `pins.txt` · este `README.md`. (Sem `lista-correcao.sh`/`pendentes-180000.sql`: eram da correção única da grade, do Deploy A.)

## Como o controlador ACRESCENTA uma migration a esta ida — os únicos pontos que se editam

A lista é `CHAVES_IDA` (`lib-kit.sh`; as 16 do Deploy A estão em `CHAVES_BASE`): contagens (`N_MIGS`, `N_FILES`, `N_INVERSOS`), a ordem da volta (`chaves_lifo`), os laços do `ida.sh`/`volta.sh`, o `passo0.sql` (estados, prefixo, RESULTADO) e os pinos NÃO têm lista própria. **Esqueceu um ponto = o kit PARA antes de aplicar (fail-closed).**
1. `lib-kit.sh`: a chave em `CHAVES_IDA` (na posição da ordem; sempre maior que a anterior) e a linha do `nome_mig`. 2. `ida.sh`: `desc_mig` e `trava_mig`. 3. `volta.sh`: `descricao_down`.
4. `passo0.sql`: **nada**, se a migration só troca/cria FUNÇÃO. Se criar coluna/gatilho/índice/CHECK: um bloco `os_<chave>` na seção B + uma linha no `VALUES` do `estj`, e os totais do teste "pinos completos".
5. A migration e o `_down` precisam do cabeçalho `ACCEPTED-MD5` no formato que o `deriva-pins.pl` lê; depois `./repin.sh` (controlador) e commitar só o `pins.txt`. 6. Este README e o CLAUDE.md.

## O que o Claude NÃO faz sozinho

Rodar qualquer script deste kit sem a liberação EXPLÍCITA do dono para ESTE deploy; aplicar migration em produção; rodar `wrangler deploy`; usar `/tmp/dburl.txt`; regerar a migration/inverso (muda o pino); ler ou escrever em `~/.sistrama` fora do `lib-kit.sh` rodando a pedido do dono.
