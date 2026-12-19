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

### O que é seu (o dono) neste deploy

1. **Liberar o kit PARA ESTE deploy** e marcar o horário (calmo).
2. **Backup completo** (`./backup.sh`, com `pg_dump`, Docker no ar) é o padrão e a ida **exige** ele. Seguir sem dump só por decisão sua no painel (`./backup.sh --sem-dump` + `./ida.sh --aceito-sem-dump`): desta vez a ida CRIA colunas/gatilhos, então o dump é a rede de segurança de verdade.
3. **Dizer "conferi o site novo"** (você abre, recarrega, a tela abre normal) para o `./portao-site.sh --no-ar` gravar o marcador que libera o último passo.
4. Avisar a equipe (itens acima). Aviso ao ERP: este kit não conhece nenhum (o contrato da API não é tocado pelas 13 migrations); o controlador confirma antes do dia.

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

## Scripts (todos só leitura, exceto `ida.sh`, `liga.sh`, `volta.sh`, `backup.sh`, `portao-site.sh`)

| Script | O que faz |
|---|---|
| `./passo0.sh [--so-banco \| --volta]` | **Passo 0, só leitura.** Sem argumento: git (branch `deploy-64/integra`, árvore limpa, o 63º contido, `pins.txt` = o código revisado, lista EXPECT, md5 dos SQL) + banco. `--so-banco`: só o banco, ESTRITO (usado a cada passo da ida). `--volta`: leitura TOLERANTE (não confia em números, não exige git) usada pelo `volta.sh`. Lista **toda** migration entre a produção e o HEAD (por chave, ANTES/DEPOIS/NEUTRA), md5 vivo das funções trocadas, a consulta do Loss geral (`lossg_passo0.sql`), grants das 2 funções antigas da 420000, portas diretas de escrita, chave de permissão do Lacrado, nº de Lacrado=Sim (e quantos com pedido de OC aberto), linhas vazias da Explosão, horário calmo. Saída em português com **OK / AVISO / PARAR** por item. **Situação** do banco: `PRE-IDA`, `MEIO`, `POS-IDA`, `LIGADA`, `VOLTOU`, `INESPERADO` (esta PARA). |
| `./backup.sh [--sem-dump]` | Texto + **ACL (`proacl`)** das funções que a ida e a 450000 trocam; contagem+md5 das 17 tabelas que o 64º toca (`modelos`, `modelo_grades`, `cad*`, `tenant_config`, permissões, PA/PI…); `tenant_config` e Lacrado em CSV; estado das migrations; `pg_dump` conferido (Docker). Grava o marcador `OK-COMPLETO` (ou `OK-SEM-DUMP`). Pasta `~/backup-deploy-64/<data>` (tem dado de produção: não apague nem compartilhe). |
| `./ida.sh [--aceito-sem-dump]` | As 12 migrations, uma por vez: Passo 0 estrito antes e depois de cada, SIM por passo, mostra a atividade no banco nos passos de horário calmo, repete 55P03/40P01 (até 3×), retomável (decide pelo md5 vivo). Exige `OK-COMPLETO` < 6 h do mesmo modo/alvo. **PARA antes da 450000.** Confere contagens (modelos, OCs de tecido, kanban, auditoria, config: não podem diminuir). |
| `./portao-site.sh` | Cópia limpa no `SITE_REF` (`~/deploy-build/deploy-64`), `npm ci` na cópia, `.env` só depois, build, prova do host de produção no bundle, `.dev.vars` apagado, medida do Worker, `wrangler deploy --dry-run`. Exige situação **POS-IDA** e Version ID ativo = 63º. **Não publica.** |
| `./portao-site.sh --no-ar [--versao <ID>]` | **Depois** do `wrangler deploy`: confere (Cloudflare, só leitura) que há UMA versão a 100%, ≠ 63º (e = `--versao`, se informada), digitando `SITE-NO-AR` grava `~/backup-deploy-64/site-no-ar-conferido.txt` (data, ID, md5 do `pins.txt`, modo, alvo). |
| `./liga.sh` | **Só a 450000.** Exige: marcador < 24 h do mesmo modo/alvo/`pins.txt`; site ATIVO agora = o do marcador (≠ 63º); Passo 0 estrito = `POS-IDA` e `m450000=ANTES`; SIM. Depois confere `m450000=DEPOIS` e situação `LIGADA`. Já `LIGADA` = nada a fazer. |
| `./volta.sh [--site-voltou-no-painel]` | Descrito acima. Valida estados/ordem/base antes de começar; uma confirmação `VOLTA`; `ACEITO-BAIXA-450000`/`ACEITO-BAIXA-440000` só se a baixa de aviamento mudaria (as GUCs `app.confirmo_baixa_voltar_*` vão **só** àqueles `_down`, como `-c "SET …='sim'"` no mesmo psql antes do `-f` — o modo que os cabeçalhos dos `_down` prescrevem; não depende de o pooler repassar `PGOPTIONS`); guarda a lista dos CONFERIDOS (`lossg_conferidos_antes_da_volta.sql`) se o arquivo existir no checkout (senão avisa e exige `SEM-LISTA`). O passo do site lê o Cloudflare até ver o 63º (ENTER para reler; `PARAR` sai sem desfazer mais nada; retoma depois). `--site-voltou-no-painel` troca a leitura por `SITE-VOLTOU` digitado (escape se o `wrangler` não estiver disponível). |
| `./repin.sh` | **Só o controlador, no FIM.** Regera `pins.txt` (`SITE_REF`, `FILE` md5 de cada SQL, `EXPECT`, e as linhas derivadas por `deriva-pins.pl`). Exige TODOS os arquivos da lista presentes (inclusive a 450000 e a consulta) e `supabase/` só com o deste deploy. Comitar SÓ o `pins.txt`. |
| `deriva-pins.pl` | Lê as migrations (cabeçalhos `ACCEPTED-MD5`) e deriva a cadeia ANTES→DEPOIS por função/objeto. Se uma migration cita md5 que a anterior não declara, **PARA** (é o que pega junção inconsistente). Regressão: com o conjunto do A2 reproduz byte a byte o `pins.txt` do A2. |
| `lib-kit.sh`, `passo0.sql` | Comuns (constantes `BASE63`, `VERSAO_63`, `CHAVES_*`, travas de credencial/host/ensaio) e o SQL read-only do Passo 0. |

Segurança herdada do A2 (inalterada): URL do banco só em `~/.sistrama/producao-db-url` (chmod 600; **nunca** `/tmp/dburl.txt`, nunca `.env`); senha nunca na linha de comando (`PGPASSFILE` temporário); o alvo é impresso sem senha; host esperado e confirmação digitada; `KIT_ENSAIO=1` exige os 3 ganchos (`KIT_ENSAIO_BUILD_DIR`, `KIT_ENSAIO_DBURL_FILE`, `KIT_ENSAIO_BKP_RAIZ`) e imprime faixa de aviso. 55P03/40P01 = nada mudou; nunca `psql -1`.

## Pinos (`pins.txt`) — nenhum md5 digitado à mão

Gerado por `./repin.sh` a partir do TEXTO das migrations: `SITE_REF`, `FILE` (hoje **36** SQL no HEAD = 12 migrations + a 450000 + 13 `_down` + 6 `_down_drop` + `lossg_passo0.sql` + as 3 consultas irmãs `lossg_passo0_linhas.sql`, `lossg_conferidos_antes_da_volta.sql`, `lossg_manter_estoque.sql`; as 3 irmãs entram só SE estiverem no checkout), `EXPECT` (arquivos da árvore além do 63º) e as linhas derivadas (`FN`, `DEP`, `NEU`, `EXI`, `FICA`, `XTRG`/`XCOL`/`XCHK`, `ACL`, `TRG`/`COL`/`CHK`/`IDX`, `NOAR`).
- **Pinos velhos = o kit PARA** (md5 de qualquer SQL diferente do `pins.txt`, arquivo ausente, SQL fora da lista, etc.). Toda vez que qualquer migration/inverso mudar (hoje: a 380000, por merge): `./repin.sh` de novo e comitar o `pins.txt`.
- **Dois textos de ANTES (410000 e 440000):** a produção tem o texto OFICIAL; a cópia local, outro (mesma lógica, md5 diferente). A migration aceita os dois; o `deriva-pins.pl` pina o de PRODUÇÃO como cadeia (`FN`) e o da cópia como `ALT` (linhas marcadas "producao" no cabeçalho; sem exatamente UMA marcada, PARA). O Passo 0 e o `backup.sh` aceitam os dois como "ainda ANTES". Depois de uma volta, essas 4 funções ficam com o texto OFICIAL (o `_down` devolve o oficial) — é esperado. **Nunca** reaproveitar o `pins.txt` do A2 nem o de um ensaio.

## O que o Passo 0 PARA / AVISA

- **PARAR:** estado fora do esperado, ordem das migrations que não é prefixo da ordem do deploy, função fora da cadeia dos cabeçalhos, dependência intocada que mudou, ACL nova diferente, `lossg_passo0.sql` com `baixa_mudaria > 0` (enquanto a 440000 não está aplicada: a 440000 mudaria a baixa de estoque de linhas de CAD já cortado — mostra as linhas), porta direta de escrita nas tabelas travadas, chave de permissão do Lacrado já cedida, `pins.txt` ausente/velho, git sujo.
- **AVISAR:** Lacrado=Sim já existente (e com pedido de OC aberto), linhas com planejada>0 e "a separar"=0 em CAD não cortado, linhas vazias da Explosão, atividade no banco / transações longas (horário não calmo).

## Smoke pós-site (o dono, ~10 min) — a completar pelo controlador com os números do dia

1. Lacrado: um produto novo mostra Fechar/Reabrir só para super admin; fechado, a grade planejada trava (e a pedida da OC do comprado); reabrir libera. Filtro "Aprovado" não mostra os fechados.
2. Explosão (depois do `./liga.sh`): envio com linha vazia é recusado; card novo chega com a quantidade em branco.
3. Loss: "Qtd necessária" e a ficha mostram a perda; "Reservado" do aviamento sobe; Config da Loja mostra o % Loss padrão.
4. Console sem erro de RPC inexistente (42883/42703) nas telas acima.

## O que o Claude NÃO faz sozinho

Rodar qualquer script deste kit sem a liberação EXPLÍCITA do dono para ESTE deploy; aplicar migration em produção; `wrangler deploy`; usar `/tmp/dburl.txt` ou ler o `.env`; regerar migration/inverso (muda o pino); rodar `_down_drop`; reaproveitar `pins.txt` de outro deploy.

Detalhes do que foi e do que NÃO foi testado: `.superpowers/sdd/2026-12-19-kit-64/kit-report.md`.
