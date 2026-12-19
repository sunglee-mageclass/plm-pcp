# DEPLOY 64 (64º) — Loss geral + Lacrado + corvo + faxina — BANCO + SITE — kit PRÓPRIO

> **Este README é o roteiro para o PAINEL.** A parte de cima (até a linha `=== PARTE TÉCNICA ===`) é para o dono, em português simples. Nada daqui está no ar.
> ⚠️ **ESTE KIT NÃO TRAZ `pins.txt`** (a lista de md5 que o kit confere) de propósito: ela só vale depois do ÚLTIMO merge de migration em `deploy-64/integra` (a 380000 ainda vai mudar por merge). O controlador roda `./repin.sh` no FIM (ele lê os arquivos que estão no HEAD, sem edição à mão) e comita SÓ o `pins.txt`. Sem ele, **todo script PARA** com "pins.txt ausente"; com ele velho (qualquer SQL mudou depois), PARA com "pins desatualizados" — é de propósito.

## Para o dono — o que vai acontecer (em palavras simples)

**Em uma frase:** primeiro o banco ganha as regras novas (12 passos pequenos, cada um pede o seu SIM), depois o site novo sobe, e **só por último** liga-se a regra da "Explosão vazia" (passo 13, que fica separado de propósito para poder ser desligado sozinho).

1. **Banco antes do site.** O kit faz um backup, confere tudo em modo "só olhar" (Passo 0) e só então aplica os passos, um por vez. Cada passo mostra o que faz e espera você digitar **SIM**.
2. **Depois o site novo.** O kit prepara e confere o site numa cópia separada (não mexe na sua prévia 5190); quem publica é o `wrangler deploy`, com a sua liberação.
3. **Por último, a "Explosão vazia"** (`./liga.sh`): só roda se o site novo está no ar e conferido e o banco está inteiro. Se algo parecer estranho, **não rode**: o sistema funciona sem esse último passo.
4. **⚠️ Horário calmo — NÃO é "qualquer hora".** Cinco passos do banco criam colunas ou gatilhos em tabelas que todo mundo usa (configuração da loja, produtos/cards, grade, e 6 tabelas dos pedidos de OC). Cada um pega uma trava de milésimos de segundo, com limite de espera (`lock_timeout`). Se alguém estiver salvando naquele instante, o banco **desiste sozinho sem mudar nada** (erro 55P03) e o kit tenta de novo (até 3 vezes). Mesmo assim: **rode quando ninguém estiver salvando** (fim do dia, almoço). O kit mostra, antes de cada passo desses, quantas pessoas estão mexendo agora.
5. **Se der errado em qualquer ponto antes do site:** pare e me diga; nada fica pela metade (cada passo é tudo-ou-nada).

### O que a equipe percebe depois do deploy

- **Enviar para o PCP com linha vazia na Explosão é BLOQUEADO** (depois do último passo, o `liga.sh`): o produto novo chega com as quantidades em branco para a pessoa conferir; quem não preencher não envia.
- **A "Qtd necessária" e as fichas passam a mostrar a perda (Loss)** — aviamento e insumo também (loss padrão por item novo, configurável em Config da Loja).
- **O "Reservado" do estoque de aviamento sobe** (a reserva passa a incluir a perda). É esperado, não é erro.
- **Lacrado vira botão Fechar/Reabrir** e **trava a grade** do produto fechado (e a grade pedida da OC do comprado). **Só o super admin fecha e reabre**, até você dar a permissão a alguém.
- **Quem estiver com o site ANTIGO aberto e mexer num produto fechado vê "Você não tem permissão para esta ação".** Resolve recarregando a página (Cmd+Shift+R). Avise a equipe para recarregar assim que o site novo subir.
- **Um filtro salvo em "Aprovado" deixa de mostrar os produtos fechados** (eles têm status próprio agora).

### Como voltar atrás

Um comando só: **`./volta.sh`**. Ele diz onde estamos, mostra os passos numerados, pede **uma** confirmação (`VOLTA`) e faz TUDO sem pausa, **nesta ordem fixa**: (1) se a "Explosão vazia" estiver ligada, ela é desfeita PRIMEIRO; (2) o **site volta ao 63º** (Version ID `c7cb8e28-4eba-4d8a-bb4d-df5d7193ccd3`) — o script espera você voltar o site e confere no Cloudflare antes de seguir; (3) o banco desfaz os passos do último para o primeiro. Ele se recusa a andar fora de ordem.
- **Nenhum dado é apagado pelo `volta.sh`.** Colunas/regras novas ficam **inertes** (sem efeito); os 6 `_down_drop` (que removem de vez) **nunca** são rodados pelo kit: só por decisão sua, em horário calmo, depois de tudo conferido.
- Se houver linhas de aviamento em CAD já cortado cuja baixa de estoque mudaria ao voltar, o script **lista** (CSV na pasta da volta) e pede confirmações extras (`ACEITO-BAIXA-…`). Se não houver, não pede.
- **Se a volta parar no meio** (a conexão caiu, ou você digitou `PARAR` no passo do site), **o que já foi desfeito continua desfeito**: rode `./volta.sh` de novo, ele lê o estado real do banco e retoma.
- ⚠️ **Quem recebeu a permissão de fechar/reabrir Lacrado depois do deploy continua com ela depois da volta** (o kit não apaga dado). Uma **nova ida PARA** no Passo 0 enquanto essas linhas existirem, até o dono/controlador decidir removê-las. A volta mostra quantas são.

### O que é seu (o dono) neste deploy

1. **Liberar o kit PARA ESTE deploy** e marcar o horário (calmo).
2. **Backup completo** (`./backup.sh`, com `pg_dump`, Docker no ar) é o padrão e a ida **exige** ele. Seguir sem dump só por decisão sua no painel (`./backup.sh --sem-dump` + `./ida.sh --aceito-sem-dump`): desta vez a ida CRIA colunas/gatilhos, então o dump é a rede de segurança de verdade.
3. **Dizer "conferi o site novo"** (você abre, recarrega, a tela abre normal) para o `./portao-site.sh --no-ar` gravar o marcador que libera o último passo.
4. Avisar a equipe (itens acima). Aviso ao ERP: este kit não conhece nenhum (o contrato da API não é tocado pelas 13 migrations); o controlador confirma antes do dia.
5. **Decidir sobre o estoque de aviamento, SE o Passo 0 mostrar uma lista** (linhas de CAD já cortado cuja baixa mudaria): ver o **PASSO 1b** do roteiro. O padrão é manter o estoque de hoje, mas **a lista vai a você ANTES** (dias antes, com `./manter-estoque.sh --lista`) e **a decisão é sua**; linhas vazias em CAD cortado você preenche na tela.

=== PARTE TÉCNICA ===

## ORDEM ÚNICA

```
(já em produção = 63º, Deploy A2, Version ID c7cb8e28-4eba-4d8a-bb4d-df5d7193ccd3; base = 18 migrations 130000 … 375000)
380000  corvo_quem_pode             só catálogo
400000  loss_padrao_config          COLUNA tenant_config.loss_padrao + CHECK — ACCESS EXCLUSIVE curto — HORÁRIO CALMO (lock_timeout 1,5 s)
410000  loss_padrao_insumos         só catálogo
420000  explosao_conferencia        só catálogo (7 funções; chave "explosão vazia" nasce DESLIGADA; REVOKE EXECUTE de authenticated nos 2 gravadores antigos)
430000  explosao_gravadores         só catálogo (5 funções)
440000  loss_estoque_aviamento      só catálogo (3 funções; baixa/reserva de aviamento com Loss — o estoque PODE mudar)
460000  corvo_transicoes            2 COLUNAS em tenant_config + 2 CHECKs — HORÁRIO CALMO
469000  lacrado_permissao           só catálogo (recusa se já houver a chave de permissão cedida antes da hora)
470000  lacrado_colunas_rpcs        COLUNAS modelos.lacrado_em/lacrado_por_nome + CHECK + gatilho trg_aab_lacrado_so_rpc — ACCESS EXCLUSIVE em modelos — HORÁRIO CALMO
480000  lacrado_trava_grade         gatilhos em modelo_grades e modelos — HORÁRIO CALMO
500000  lacrado_status_exportar_relatorio   só catálogo
510000  lacrado_trava_pedido_oc     8 gatilhos em 6 tabelas dos pedidos de OC (recusa se authenticated/anon tiverem escrita direta nas 8 tabelas de OC) — HORÁRIO CALMO
→ SITE   (./portao-site.sh → npx wrangler deploy → ./portao-site.sh --no-ar)           ← depois do banco, ANTES da 450000
450000  explosao_semente_vazia_liga   LIGA a chave da Explosão vazia (só catálogo) — SÓ depois do site novo no ar e conferido (./liga.sh)
```
**VOLTA (LIFO, uma passada só, sem pausa):** `450000_down` (se aplicada) → **SITE velho (63º)** → `510000_down` → `500000_down` → `480000_down` → `470000_down` → `469000_down` → `460000_down` → `440000_down` → `430000_down` → `420000_down` → `410000_down` → `400000_down` → `380000_down`. **Nunca** `_down_drop` (6 existem: 400000, 420000, 460000, 470000, 480000, 510000; só por decisão do dono, em horário calmo, depois).
Arquivos: migrations em `supabase/migrations/20261231<chave>_*.sql`, inversos em `supabase/rollback/…_down.sql` / `…_down_drop.sql`, consulta `supabase/consultas/lossg_passo0.sql`.

## ROTEIRO (1 mensagem de painel por passo; os comandos estão prontos para copiar)

> Todos os comandos rodam **na pasta do kit**: `cd "<worktree deploy-64>/savepoints/deploy-64-loss-lacrado-corvo/kit"` (**com aspas**: o caminho tem espaços). Só o `PASSO 0` é fora dela. Cole **a saída inteira** de cada passo no painel.

**PASSO 0 — preparar (sem tocar em produção).** No terminal do dono: `cd "<worktree deploy-64>" && git rev-parse --abbrev-ref HEAD` tem de dar `deploy-64/integra`; `git status` limpo; `ls -l ~/.sistrama/producao-db-url` tem de dar `-rw-------`; Docker ligado (o backup usa o container); `npx wrangler login` feito (o portão lê o Cloudflare). Se algum script disser "pins.txt ausente" ou "pins desatualizados", **PARE** (quem roda o `./repin.sh` é o controlador, não o dono). **Só UM terminal roda este kit por vez** (ver "Só uma execução que escreve por vez").

**PASSO 1 — Passo 0 do banco e do git (SÓ LEITURA).** `./passo0.sh` — tem de terminar em `VEREDITO ok` e `situacao=PRE-IDA`. Qualquer `PARE`/`INESPERADO` = **PARE e avise**. Se o PARE for do **Loss geral** (`baixa_mudaria > 0`), siga o **PASSO 1b** antes de continuar.

**PASSO 1b — só se o Passo 0 parou por `baixa_mudaria > 0` (a baixa de estoque de aviamento de CAD já cortado MUDARIA).** O padrão é **manter o estoque de hoje**, mas **o dono decide, vendo a lista ANTES**:
1. **Dias antes (leitura pura, qualquer hora):** `./manter-estoque.sh --lista`. Mostra `N` (quantas linhas) e o **CÓDIGO** de 12 caracteres da lista (a "assinatura" do que o dono viu), as 20 primeiras linhas e salva a lista COMPLETA em `~/backup-deploy-64/lossg-lista-<data>/lista.csv`. **Leve a lista e o CÓDIGO ao dono pelo painel** e guarde o arquivo (é a prova do que ele aprovou).
2. **O dono escolhe:** **(a) manter o estoque de hoje** — o kit grava a quantidade PLANEJADA como "a separar" nessas linhas, então a baixa de hoje e a nova ficam IGUAIS (é tudo-ou-nada: vale para a lista inteira, não linha a linha); ou **(b) aceitar que o estoque mude** — corrigir os dados na tela ANTES, até a lista ficar vazia (aí o `manter-estoque.sh` nem é usado). As linhas **VAZIAS** (NULL) em CAD cortado (`nulos_em_cad_cortado`, que também faz o Passo 0 PARAR): as de **aviamento com planejada > 0** aparecem na MESMA lista (situação `vazio`) e o `manter-estoque.sh` as resolve do mesmo jeito (grava a planejada = mantém o estoque; `--lista` diz quantas são); as de **planejada 0** e as de **insumo** ("a enviar" vazio) ele **não** resolve: o dono digita 0 ou o número na tela.
3. **Na janela do deploy**, com ninguém usando a Explosão: `./backup.sh` (PASSO 2) → `./manter-estoque.sh --aplica <CÓDIGO>` (digita `MANTER-ESTOQUE-<N>`) → `./passo0.sh` (tem de dar `baixa_mudaria = 0`) → `./ida.sh` **logo em seguida** (enquanto a conta antiga vale, um Salvar da Explosão soma as linhas e a baixa sobe).
4. **Como a ida segue SEM afrouxar nenhuma parada:** não existe "flag" nem exceção. O Passo 0 e a guarda da 440000 continuam estritos; a ida só passa porque a lista ficou **vazia**. O `--aplica` só roda se a lista de AGORA tiver o mesmo `N` e o mesmo CÓDIGO que o dono viu (senão PARA sem gravar e manda mostrar a lista nova); depois reconfere TUDO já sob a trava (`SHARE ROW EXCLUSIVE` em `cad_aviamentos`) dentro da transação e só dá COMMIT se gravou EXATAMENTE `N` linhas e a lista restante ficou vazia (senão ROLLBACK, "NADA foi gravado").
5. **O arquivo `supabase/consultas/lossg_manter_estoque.sql` NUNCA é editado** (nem copiado com alteração à mão): o `UPDATE` é extraído, sem mudar uma vírgula, do bloco comentado do arquivo pinado por md5. O kit guarda `manter-estoque-<data>/lista-antes.csv` e um `desfazer.sql` (que o kit **não roda**; cada linha só desfaz se o valor ainda for o gravado) — e o `pg_dump` do PASSO 2 é a rede de segurança.
6. **O dono precisa saber antes:** a Explosão e a ficha desses cards passam a mostrar a SOMA que o estoque já baixava (ex.: 22 onde alguém digitou 16); quem estiver com a Explosão aberta recebe o aviso de conflito (sobe o `rev` do CAD); o kanban recalcula esses cards (podem avançar sozinhos).

**PASSO 2 — backup.** `./backup.sh` (pg_dump do container Docker; leitura INTEIRA do dump + tamanho + md5 gravados no marcador). Pasta nova `~/backup-deploy-64/AAAAMMDD-HHMMSS/` com `OK-COMPLETO`; a ida só aceita backup de **menos de 6 h**, do MESMO modo/alvo, e **o dump tem de continuar igual ao marcador** (existência, tamanho e md5). Tem dado de produção: não apague nem compartilhe. Seguir sem dump só por decisão do dono (`./backup.sh --sem-dump` + `./ida.sh --aceito-sem-dump`).

**PASSO 3 — a ida do banco (12 passos).** `./ida.sh` — cada passo mostra o que faz e a trava, pede **SIM**, é cronometrado e é conferido pelo Passo 0 estrito. Grava `~/backup-deploy-64/backup-usado-na-ida.txt` (qual backup foi usado). No fim: `OK: as 12 migrations da ida DEPOIS | a 450000 ANTES (de propósito) | situação POS-IDA`. **Retomável:** se o script parar (inclusive "A CONEXÃO COM O BANCO CAIU NO MEIO"), rode **o MESMO `./ida.sh`** de novo: ele lê o estado real e só faz o que falta.

**PASSO 4 — espere ~10 s** (o PostgREST recarrega o esquema).

**PASSO 5 — portão do site.** `./portao-site.sh` (build numa **CÓPIA limpa** `~/deploy-build/deploy-64`; a prévia 5190 não é tocada): banco POS-IDA + git; `npm ci` (PRECISA DE REDE: o xlsx vem de `cdn.sheetjs.com`); build; bundle com o host de produção; Worker; `wrangler deploy --dry-run`; e **lê o Version ID ATIVO** — **PARA se não for o 63º** (`c7cb8e28-4eba-4d8a-bb4d-df5d7193ccd3`): alguém publicou depois, **só o controlador** confere e decide. Nada é publicado.

**PASSO 6 — publicar (só o dono, ou o Claude com a liberação dele).** `( cd ~/deploy-build/deploy-64 && npx wrangler deploy )` — **logo** (o banco novo está esperando o site). **Anote o Version ID NOVO** que o wrangler imprime ("Current Version ID").

**PASSO 7 — o site novo está no ar? (marcador).** `./portao-site.sh --no-ar --versao <Version ID novo>` — **`--versao` é obrigatório**; o script recusa o ID do 63º, exige que o ID informado seja o ATIVO no Cloudflare (1 versão a 100%) e **compara os arquivos `/assets/…` que o site no ar serve com os da cópia do portão** (`dist/client/assets`): se o site no ar cita um arquivo que a cópia não tem, **PARA** (era outro build). Digitando `SITE-NO-AR` grava `~/backup-deploy-64/site-no-ar-conferido.txt` (valendo **24 h**; passou disso, refaça o PASSO 7). ⚠️ **NÃO apague a cópia de build `~/deploy-build/deploy-64` antes do PASSO 7 e do PASSO 8**: o PASSO 7 precisa dela para comparar os arquivos. Depois, o dono abre o site, recarrega (**Cmd+Shift+R**) e confere que a tela abre normal.

**PASSO 8 — ligar a "Explosão vazia" + SMOKE + limpar.** `./liga.sh` (só a 450000). Exige o marcador do PASSO 7 (mesmo `pins.txt`, mesmo modo/alvo, site ativo = o do marcador), o backup da ida ainda igual ao marcador dele e o Passo 0 estrito em `POS-IDA`; pede **SIM**; termina em `LIGADA`. Rode o **SMOKE** (abaixo). Só depois, limpe a cópia de build (tem o `.env` e o `dist`): `cd "<worktree deploy-64>" && git worktree remove --force ~/deploy-build/deploy-64`.

**PASSO 9 (VOLTA — fixar no painel o deploy inteiro).** **Version ID do 63º (a volta do site): `c7cb8e28-4eba-4d8a-bb4d-df5d7193ccd3`.** `./volta.sh` — mostra onde estamos e os passos numerados, pede **uma** confirmação (`VOLTA`) e faz tudo na ordem fixa (450000_down → **site volta ao 63º** → `_down` do último ao primeiro; nunca `_down_drop`). O passo do site lê o Cloudflare até ver o 63º (`npx wrangler rollback c7cb8e28-4eba-4d8a-bb4d-df5d7193ccd3 --name sistrama`, de uma pasta que EXISTE, ou o painel do Cloudflare); se o `wrangler` não estiver disponível, `./volta.sh --site-voltou-no-painel` pede a palavra `SITE-VOLTOU`. **Se parar no meio** (conexão caiu, `PARAR` no passo do site), **o que JÁ foi desfeito continua desfeito**: rode `./volta.sh` de novo — ele lê o estado real e continua. Se o backup da ida não confere mais com o marcador, a volta **avisa** e pede `SEM-BACKUP` (a volta de emergência nunca é bloqueada por isso: os `_down` não dependem do dump). ⚠️ **A chave de permissão `criacao_planejamento:fechar_lacrado` que alguém recebeu depois da ida NÃO é apagada pela volta** (a volta mostra quantas linhas são, no plano e no fim): **uma ida de NOVO PARA** no Passo 0/469000 enquanto elas existirem — remover é decisão do dono/controlador (o kit não apaga dado). Para ida de novo depois da volta, faça um backup novo (< 6 h).

### Quando aparecer um PARE comum — o que fazer

| Aparece | O que quer dizer / o que fazer |
|---|---|
| `55P03` / `40P01` (timeout de trava / deadlock) | **Nada mudou** naquele arquivo; o kit repete sozinho (até 3×). Se esgotar, tente de novo em horário mais calmo. |
| **"A CONEXÃO COM O BANCO CAIU NO MEIO"** (também: "terminating connection", `25P03` idle-in-transaction) | O passo é tudo-ou-nada, mas o kit não sabe se chegou a valer. **Rode o MESMO script de novo** (`./ida.sh`, `./liga.sh` ou `./volta.sh`): ele lê o estado real. **Não** rode a volta nem SQL à mão. Se cair de novo, pare e avise (rede, ou algo derrubando a sessão). |
| "não consegui conectar … NADA mudou" | Rede/URL/senha. Nada foi aplicado. |
| **"OUTRA execução … em andamento"** | Outro script do kit está escrevendo (outro terminal). Espere terminar; **não** rode dois. |
| **"sobrou a TRAVA … rm -r '…'"** | Uma queda deixou a trava (`~/backup-deploy-64/trava-escrita-kit.lock`). Confirme que **nenhum** script do kit está rodando (`ps aux \| grep -E 'ida\|liga\|volta\|manter-estoque'`) e só então rode o comando que a mensagem mostra. |
| "NÃO confere com o marcador" (backup) / "refaça ./backup.sh" | O dump foi cortado, trocado ou apagado, ou o marcador é de versão antiga: rode `./backup.sh` de novo e depois o script. |
| backup com mais de 6 h | `./backup.sh` de novo. |
| marcador do site com mais de 24 h, ou `pins.txt` mudou depois do portão | Refaça o PASSO 5 e o PASSO 7. |
| "o Version ID informado é o do 63º" / "ID informado ≠ ativo" / "FALTAM" (arquivos do site) | O ID está errado, ou o site no ar não é o build do portão. Confira o ID do `wrangler deploy` e se a cópia `~/deploy-build/deploy-64` é a mesma do deploy. |
| Passo 0: `baixa_mudaria > 0` ou `nulos_em_cad_cortado > 0` | PASSO 1b (a primeira) / decisão do dono na tela (a segunda). |
| Passo 0: `chave_lacrado` > 0 | Alguém já recebeu a chave `fechar_lacrado` antes da delegação existir: PARE; o dono/controlador decide. |
| Passo 0: `grants` (anon com escrita direta, inclusive **por coluna**) | PARE e avise. (`authenticated` com UPDATE só em colunas soltas, como `mix_id`/`modelo_id` de PA/PI, é só um AVISO esperado.) |
| `pins.txt` ausente / desatualizado | Controlador: `./repin.sh` e commitar só o `pins.txt`. |

## Scripts (todos só leitura, exceto `ida.sh`, `liga.sh`, `volta.sh`, `backup.sh`, `portao-site.sh` e `manter-estoque.sh --aplica`)

| Script | O que faz |
|---|---|
| `./passo0.sh [--so-banco \| --volta]` | **Passo 0, só leitura.** Sem argumento: git (branch `deploy-64/integra`, árvore limpa, o 63º contido, `pins.txt` = o código revisado, lista EXPECT, md5 dos SQL) + banco. `--so-banco`: só o banco, ESTRITO (usado a cada passo da ida). `--volta`: leitura TOLERANTE (não confia em números, não exige git) usada pelo `volta.sh`. Lista **toda** migration entre a produção e o HEAD (por chave, ANTES/DEPOIS/NEUTRA), md5 vivo das funções trocadas, a consulta do Loss geral (`lossg_passo0.sql`), grants das 2 funções antigas da 420000, portas diretas de escrita, chave de permissão do Lacrado, nº de Lacrado=Sim (e quantos com pedido de OC aberto), linhas vazias da Explosão, horário calmo. Saída em português com **OK / AVISO / PARAR** por item. **Situação** do banco: `PRE-IDA`, `MEIO`, `POS-IDA`, `LIGADA`, `VOLTOU`, `INESPERADO` (esta PARA). |
| `./backup.sh [--sem-dump]` | Texto + **ACL (`proacl`)** das funções que a ida e a 450000 trocam; contagem+md5 das 17 tabelas que o 64º toca (`modelos`, `modelo_grades`, `cad*`, `tenant_config`, permissões, PA/PI…); `tenant_config` e Lacrado em CSV; estado das migrations; `pg_dump` conferido (Docker): sumário (`pg_restore -l`) **e leitura INTEIRA** do dump (`pg_restore -f /dev/null`; só o sumário não pega arquivo cortado). Grava o marcador `OK-COMPLETO` com `dump_arquivo`, `dump_bytes` e `dump_md5` (ou `OK-SEM-DUMP`, com `dump_arquivo nenhum`). Pasta `~/backup-deploy-64/<data>` (tem dado de produção: não apague nem compartilhe). |
| `./ida.sh [--aceito-sem-dump]` | As 12 migrations, uma por vez: Passo 0 estrito antes e depois de cada, SIM por passo, mostra a atividade no banco nos passos de horário calmo, repete 55P03/40P01 (até 3×), retomável (decide pelo md5 vivo). Exige `OK-COMPLETO` < 6 h do mesmo modo/alvo **e confere o DUMP contra o marcador** (existe, tamanho e md5: pega arquivo cortado, trocado ou apagado) — marcador de backup antigo, sem essas linhas, PARA ("refaça ./backup.sh"). Grava `backup-usado-na-ida.txt` (qual backup valeu; numa retomada mantém o da 1ª rodada). **PARA antes da 450000.** Confere contagens (modelos, OCs de tecido, kanban, auditoria, config: não podem diminuir). |
| `./portao-site.sh` | Cópia limpa no `SITE_REF` (`~/deploy-build/deploy-64`), `npm ci` na cópia, `.env` só depois, build, prova do host de produção no bundle, `.dev.vars` apagado, medida do Worker, `wrangler deploy --dry-run`. Exige situação **POS-IDA** e Version ID ativo = 63º. Depois do passo 1/7 solta a conexão e as variáveis do banco (só roda código de terceiros daí em diante). **Não publica.** |
| `./portao-site.sh --no-ar --versao <ID>` | **Depois** do `wrangler deploy`. **`--versao` é OBRIGATÓRIO**: recusa o ID do 63º; confere (Cloudflare, só leitura) que há UMA versão a 100% e que ela É o ID informado; **baixa a página inicial do site no ar e confere que TODOS os `/assets/*.js\|css` que ela cita existem em `dist/client/assets` da cópia do portão** (PARA listando os que faltam: o site no ar não seria o build conferido). Digitando `SITE-NO-AR` grava `~/backup-deploy-64/site-no-ar-conferido.txt` (data, ID, md5 do `pins.txt` ARQUIVO INTEIRO, `assets_conferidos`, modo, alvo). Precisa que a cópia de build ainda exista. |
| `./liga.sh` | **Só a 450000.** Exige: marcador < 24 h do mesmo modo/alvo e do MESMO `pins.txt` (md5 do arquivo inteiro); site ATIVO agora = o do marcador (≠ 63º); **o backup que a ida usou ainda confere com o marcador dele** (dump: existência, tamanho e md5); Passo 0 estrito = `POS-IDA` e `m450000=ANTES`; SIM. Depois confere `m450000=DEPOIS` e situação `LIGADA`. Já `LIGADA` = nada a fazer. |
| `./volta.sh [--site-voltou-no-painel]` | Descrito acima. Valida estados/ordem/base antes de começar; uma confirmação `VOLTA`; `ACEITO-BAIXA-450000`/`ACEITO-BAIXA-440000` só se a baixa de aviamento mudaria (as GUCs `app.confirmo_baixa_voltar_*` vão **só** àqueles `_down`, como `-c "SET …='sim'"` no mesmo psql antes do `-f` — o modo que os cabeçalhos dos `_down` prescrevem; não depende de o pooler repassar `PGOPTIONS`); guarda a lista dos CONFERIDOS (`lossg_conferidos_antes_da_volta.sql`) se o arquivo existir no checkout (senão avisa e exige `SEM-LISTA`). O passo do site lê o Cloudflare até ver o 63º (ENTER para reler; `PARAR` sai sem desfazer mais nada; retoma depois). `--site-voltou-no-painel` troca a leitura por `SITE-VOLTOU` digitado (escape se o `wrangler` não estiver disponível). |
| `./manter-estoque.sh --lista \| --aplica <CÓDIGO>` | **Só se o Passo 0 parar por `baixa_mudaria > 0`** (PASSO 1b). `--lista`: só leitura, lista completa em CSV + `N` + CÓDIGO. `--aplica`: UMA transação com trava, que confere `N`/CÓDIGO outra vez e só dá COMMIT se gravou exatamente `N` linhas e a lista ficou vazia (senão ROLLBACK "NADA foi gravado"); exige backup < 6 h conferido e a palavra `MANTER-ESTOQUE-<N>`; guarda `lista-antes.csv` e `desfazer.sql` (não executado). O UPDATE vem do bloco comentado do `lossg_manter_estoque.sql` pinado (que nunca é editado). |
| `./repin.sh` | **Só o controlador, no FIM.** Regera `pins.txt` (`SITE_REF`, `FILE` md5 de cada SQL, `EXPECT`, e as linhas derivadas por `deriva-pins.pl`). Exige TODOS os arquivos da lista presentes (inclusive a 450000 e a consulta) e `supabase/` só com o deste deploy. Comitar SÓ o `pins.txt`. |
| `deriva-pins.pl` | Lê as migrations (cabeçalhos `ACCEPTED-MD5`) e deriva a cadeia ANTES→DEPOIS por função/objeto. Se uma migration cita md5 que a anterior não declara, **PARA** (é o que pega junção inconsistente). Regressão: com o conjunto do A2 reproduz byte a byte o `pins.txt` do A2. |
| `lib-kit.sh`, `passo0.sql` | Comuns (constantes `BASE63`, `VERSAO_63`, `CHAVES_*`, travas de credencial/host/ensaio) e o SQL read-only do Passo 0. |

Segurança herdada do A2 (inalterada): URL do banco só em `~/.sistrama/producao-db-url` (chmod 600; **nunca** `/tmp/dburl.txt`, nunca `.env`); senha nunca na linha de comando (`PGPASSFILE` temporário); o alvo é impresso sem senha; host esperado e confirmação digitada; `KIT_ENSAIO=1` exige os 3 ganchos (`KIT_ENSAIO_BUILD_DIR`, `KIT_ENSAIO_DBURL_FILE`, `KIT_ENSAIO_BKP_RAIZ`) e imprime faixa de aviso. 55P03/40P01 = nada mudou; nunca `psql -1`.

**Só uma execução que escreve por vez (M8):** `ida.sh`, `liga.sh`, `volta.sh` e `manter-estoque.sh --aplica` tomam uma trava (`~/backup-deploy-64/trava-escrita-kit.lock`, pasta criada por `mkdir`, atômico; solta em qualquer saída). Outra execução viva = "OUTRA execução … em andamento"; trava de execução que morreu = "sobrou a TRAVA … rm -r '<caminho>'" (a mensagem dá o comando; confira antes que nada do kit está rodando). Um script que RECUSA por causa de trava alheia **não** a solta.
**Sessão que não fica parada (I1):** todo `psql` que ALTERA o banco (ida, liga, volta, `manter-estoque`) leva `SET idle_in_transaction_session_timeout = '15s'`: se por qualquer motivo a sessão ficar parada DENTRO da transação (rede, processo suspenso), o servidor a derruba em 15 s e **solta as travas de tabela** em vez de segurar o `modelos` até alguém notar. Nenhum passo legítimo fica 15 s parado (medido: 0,06–0,12 s cada). A queda aparece como "A CONEXÃO COM O BANCO CAIU NO MEIO" → rode o MESMO script de novo.

## Pinos (`pins.txt`) — nenhum md5 digitado à mão

Gerado por `./repin.sh` a partir do TEXTO das migrations: `SITE_REF`, `FILE` (hoje **36** SQL no HEAD = 12 migrations + a 450000 + 13 `_down` + 6 `_down_drop` + `lossg_passo0.sql` + as 3 consultas irmãs `lossg_passo0_linhas.sql`, `lossg_conferidos_antes_da_volta.sql`, `lossg_manter_estoque.sql`; as 3 irmãs entram só SE estiverem no checkout), `EXPECT` (arquivos da árvore além do 63º) e as linhas derivadas (`FN`, `DEP`, `NEU`, `EXI`, `FICA`, `XTRG`/`XCOL`/`XCHK`, `ACL`, `TRG`/`COL`/`CHK`/`IDX`, `NOAR`).
- **Pinos velhos = o kit PARA** (md5 de qualquer SQL diferente do `pins.txt`, arquivo ausente, SQL fora da lista, etc.). Toda vez que qualquer migration/inverso mudar (hoje: a 380000, por merge): `./repin.sh` de novo e comitar o `pins.txt`.
- **Dois textos de ANTES (410000 e 440000):** a produção tem o texto OFICIAL; a cópia local, outro (mesma lógica, md5 diferente). A migration aceita os dois; o `deriva-pins.pl` pina o de PRODUÇÃO como cadeia (`FN`) e o da cópia como `ALT` (linhas marcadas "producao" no cabeçalho; sem exatamente UMA marcada, PARA). O Passo 0 e o `backup.sh` aceitam os dois como "ainda ANTES". Depois de uma volta, essas 4 funções ficam com o texto OFICIAL (o `_down` devolve o oficial) — é esperado. **Nunca** reaproveitar o `pins.txt` do A2 nem o de um ensaio.

## O que o Passo 0 PARA / AVISA

- **PARAR:** estado fora do esperado, ordem das migrations que não é prefixo da ordem do deploy, função fora da cadeia dos cabeçalhos, dependência intocada que mudou, ACL nova diferente, `lossg_passo0.sql` com `baixa_mudaria > 0` (enquanto a 440000 não está aplicada: a 440000 mudaria a baixa de estoque de linhas de CAD já cortado — mostra as linhas e o roteiro do PASSO 1b) ou com linhas **NULAS** em CAD já cortado (aviamento "a separar" / insumo "a enviar": lista própria; as de aviamento com planejada > 0 o `manter-estoque.sh` resolve junto com a lista (a); as demais, decisão do dono na tela), porta direta de escrita nas tabelas travadas (**`anon` com INSERT/UPDATE em qualquer COLUNA conta; `authenticated` só com colunas soltas, ex. `mix_id`/`modelo_id` de PA/PI, é AVISO**), chave de permissão do Lacrado já cedida, `pins.txt` ausente/velho, git sujo.
- **AVISAR:** Lacrado=Sim já existente (e com pedido de OC aberto), linhas com planejada>0 e "a separar"=0 em CAD não cortado, linhas vazias da Explosão, atividade no banco / transações longas (horário não calmo).

## Smoke pós-site (o dono, ~10 min) — a completar pelo controlador com os números do dia

1. Lacrado: um produto novo mostra Fechar/Reabrir só para super admin; fechado, a grade planejada trava (e a pedida da OC do comprado); reabrir libera. Filtro "Aprovado" não mostra os fechados.
2. Explosão (depois do `./liga.sh`): envio com linha vazia é recusado; card novo chega com a quantidade em branco.
3. Loss: "Qtd necessária" e a ficha mostram a perda; "Reservado" do aviamento sobe; Config da Loja mostra o % Loss padrão.
4. Console sem erro de RPC inexistente (42883/42703) nas telas acima.

## O que o Claude NÃO faz sozinho

Rodar qualquer script deste kit sem a liberação EXPLÍCITA do dono para ESTE deploy (inclusive `manter-estoque.sh --aplica`, que só roda com a lista que o DONO viu e decidiu); editar `lossg_manter_estoque.sql` ou qualquer SQL do kit à mão; aplicar migration em produção; `wrangler deploy`; usar `/tmp/dburl.txt` ou ler o `.env`; regerar migration/inverso (muda o pino); rodar `_down_drop`; reaproveitar `pins.txt` de outro deploy.

Detalhes do que foi e do que NÃO foi testado: `.superpowers/sdd/2026-12-19-kit-64/kit-report.md`.
