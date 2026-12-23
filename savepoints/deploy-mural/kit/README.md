# DEPLOY DO MURAL — Kit de Deploy (Mural em Estilo & Engenharia)

Molde: kit do Deploy D (67º), que veio dos Deploys C e B. O `lib-kit.sh` lê a URL de produção **só** de `$HOME/.sistrama/producao-db-url` (arquivo ausente ou com permissão aberta = PARE; recusa `/tmp/dburl.txt`).

> **Pré-requisito obrigatório (travado pelo Passo 0):** o **67º Deploy (Deploy D)** — Version ID `4364e4c4-fc4f-4900-a057-1832d91cbd7c`, código `0964ce7a` — tem de estar no ar e inteiro (17 md5 vivos, 16 gatilhos do `910000`/`920000`, chave `690000` LIGADA). Se faltar qualquer parte, `./passo0.sh` **PARA** e nada é aplicado.
>
> ⚠️ **Antes de rodar de verdade, releia o `handoff.md`.** Se NÃO for mais o 67º que está no ar (outro deploy entrou antes do Mural), troque só `BASE67` e `VERSAO_67` no topo do `lib-kit.sh`, os md5 da seção "deploy anterior" do `passo0.sql`, rode `./repin.sh` e ensaie de novo.

## O que entra no Deploy do Mural

**Banco (6 migrations, nesta ordem):**

| # | Migration | O que faz |
|---|---|---|
| 1 | `940000` vagas | Tabela de **vagas** (o card branco do quadro, que reserva um lugar do Plan. Tecido) + 11 funções (criar, mover, excluir, virar card…), com permissão e auditoria. |
| 2 | `950000` adesivos, referências, aparência | 4 tabelas (**adesivos** do quadro, **fotos de referência** + arranjo, **aparência** por coleção/subcoleção) + 12 funções; redefine `_auditoria_area` (`e961103c` → `4d0254b7`). |
| 3 | `960000` pedidos de troca | Tabela de **pedidos de troca de lançamento** + gatilho em `modelos` + 8 funções (pedir, aprovar, recusar, cancelar). |
| 4 | `970000` resultado visto | 3 colunas + índice + gatilho + 3 funções: o aviso do resultado da troca some depois que a pessoa vê. |
| 5 | `980000` ajustes do dono | Reescreve só 2 funções da troca: peça lacrada não bloqueia mais (só lançamento real/lançada), motivo do pedido obrigatório, destino sem lançamento/subcoleção. |
| 6 | `990000` tamanho do adesivo | 2 colunas (`largura`, `altura`) + trava de valores + 2 funções. |

**Site:** tela **Mural** (Quadro + Aprovações), vagas, adesivos, fotos de referência, aparência (6 fontes `.woff2` servidas pelo próprio site), pedir/aprovar troca, linhas "Dev"/"PL" abaixo da REF, e o que a Tarefa 20 fechar.

## Para o dono — o que vai acontecer (em palavras simples)

0. **Uma vez, antes do dia (passo novo):** baixe o **certificado da Supabase** (painel da Supabase → Database → SSL Configuration → "Download certificate") e salve em `~/.sistrama/supabase-ca.crt`. É o que permite ao kit ter certeza de que está falando com o banco de verdade; sem esse arquivo o kit **para antes de conectar** e explica.
1. **Conferência (`./passo0.sh`)** — só olha, não muda nada. Confere que o deploy de antes (67º) está inteiro, que as peças do sistema que o Mural usa existem do jeito esperado, que **nada do Mural existe pela metade** e que o **armazenamento de fotos** (`modelos`) deixa subir e apagar foto pela tela. Se algo não bater, **para** e explica; nada é aplicado.
2. **Backup completo (`./backup.sh`)** — uma cópia inteira do banco antes de qualquer mudança.
3. **Ida do banco (`./ida.sh`)** — 6 passos pequenos, um de cada vez; em cada um o kit mostra o que faz e pede **SIM**. Os **3 primeiros** (`940000`, `950000`, `960000`) pedem **horário calmo**: por alguns milissegundos prendem login, envio de foto e atualização ao vivo. Se a trava não sair em 1,5 s, o passo **desiste sozinho sem mudar nada** e repete (até 3 vezes). Depois de cada passo o kit confere o resultado antes de seguir. Parou no meio? É só rodar de novo: ele pula o que já foi.
4. **Site (`./portao-site.sh` → publicar → `./portao-site.sh --no-ar --versao <ID>`)** — monta o site numa cópia limpa (sem mexer na prévia 5190), confere as 6 fontes do Mural, só publica com a versão ativa = 67º, e depois de publicar confere que o site no ar entrega os arquivos novos.

**Por que banco antes do site:** site novo + banco velho = o Mural não acha as funções. Site velho + banco novo = **inofensivo** (nada do site velho chama o que é do Mural).

### Como voltar atrás (`./volta.sh`)

Ordem fixa, retomável:

1. **Voltar o site** para o 67º: `npx wrangler rollback 4364e4c4-fc4f-4900-a057-1832d91cbd7c --name sistrama` (o `volta.sh` confere e espera).
2. **Banco**, na ordem inversa: `990000_down` → `980000_down` → `970000_down` → `960000_down` → `950000_down` → `940000_down`.

**O que FICA depois da volta:** as tabelas do Mural, todas as linhas (vagas, adesivos, pedidos, aparência) e as fotos. As funções viram "neutras" (recusam se alguém chamar) e o site velho não as usa. Os `_down_drop` **nunca** rodam pelo kit.

**O que SE PERDE na volta:** só o **tamanho dos adesivos** (o `990000_down` apaga as colunas `largura`/`altura`; o adesivo volta ao tamanho padrão, o resto dele não muda). O `volta.sh` grava antes um arquivo `mural-tamanhos-adesivos-<data>.csv` (id, largura, altura) em `~/backup-deploy-mural/` e avisa o caminho. Pedidos de troca pendentes sem lançamento de destino ficam na tabela (nada é apagado).

---

## === PARTE TÉCNICA ===

### Ordem única de IDA

`940000` → `950000` → `960000` → `970000` → `980000` → `990000` → **SITE** (banco ANTES do site). Cada migration é aplicada **fora de transação** (`psql -v ON_ERROR_STOP=1 -f`), com `lock_timeout 1500ms`; `55P03`/`40P01` = nada mudou, o kit repete (3×, espera 6 s).

| Migration | Trava | Guarda (recusa se…) |
|---|---|---|
| `940000` | **HORÁRIO CALMO**: `CREATE TABLE` com FK = ShareRowExclusive curto em `tenants`/`colecoes`/`colecao_subcolecoes`; `CREATE POLICY` = AccessExclusive nas 23 tabelas de auth/storage/realtime até o COMMIT (policy é o último comando) | falta objeto de base; o `_wipe_tenant_core` perdeu o loop por `tenant_id`; `_plan_tecido_criar_card_core` com md5 ≠ `4fc98f6c`; função do Mural já existente com texto desconhecido |
| `950000` | **HORÁRIO CALMO**: 4 tabelas com FK + policies (janela um pouco maior que a da 940000) | exige a `940000` viva (não neutra); `_auditoria_area` tem de estar em `e961103c` ou já em `4d0254b7`; função do Mural com texto desconhecido |
| `960000` | **HORÁRIO CALMO**: tabela + `CREATE TRIGGER` em `modelos` (ShareRowExclusive curto, criado perto do fim do arquivo) + policy | exige o auxiliar `_mural_data_lancamento` da `940000` com md5 `fe1fe681` |
| `970000` | AccessExclusive só em `mural_pedidos_troca` | exige `pedir`/`decidir` no texto DEPOIS da `960000` (**com a `980000` viva ela RECUSA** — por isso a ordem) |
| `980000` | só catálogo (2 funções) | exige as colunas `lancado`, `data_lancamento_real`, `semana`, `data_lancamento` em `modelos` |
| `990000` | AccessExclusive só em `mural_adesivos` | exige a `950000` viva (md5 do `mural_salvar_adesivo`) |

### Comandos na pasta do kit

```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/mural/savepoints/deploy-mural/kit"
./passo0.sh                                             # 1. só leitura; tem de terminar em VEREDITO ok, PRE-IDA
./backup.sh                                             # 2. pg_dump PG 17 (public + auth) + conferência inteira
./ida.sh                                                # 3. 6 passos, cada um pede SIM; termina em POS-IDA
./portao-site.sh                                        # 4. cópia limpa ~/deploy-build/deploy-mural (build, fontes, Worker < 2.950 KiB)
( cd ~/deploy-build/deploy-mural && npx wrangler deploy )   # 5. publicar (COM liberação do dono) — anotar o Version ID novo
./portao-site.sh --no-ar --versao <Version ID novo>     # 6. confere o site no ar e grava site-no-ar-conferido.txt
./volta.sh                                              # volta de emergência (site primeiro; veja acima)
```

### O que o Passo 0 confere (`passo0.sql`, `BEGIN TRANSACTION READ ONLY`)

1. **Deploy anterior (67º):** os md5 vivos do Deploy D (herdados do `passo0.sql` dele), 13 + 3 gatilhos, `690000` LIGADA → `RESULTADO base67 OK|PARE`.
2. **Dependências:** tabelas e funções de base, colunas de `modelos`, marcadores do `_wipe_tenant_core`, `_plan_tecido_criar_card_core` = `4fc98f6c…` e `_auditoria_area` ANTES `e961103c…` (ou já DEPOIS `4d0254b7…`).
3. **Estado de cada migration** (`m940000`…`m990000` ∈ `ANTES | NEUTRO | DEPOIS | INESPERADO`), contagem de objetos, **extras** (qualquer `mural_*` desconhecido = INESPERADO), ordem coerente → situação **PRE-IDA | MEIO | POS-IDA | VOLTOU | INESPERADO**.
4. **Storage:** policies de INSERT e DELETE em `storage.objects` por pasta da loja para o bucket `modelos` (casadas pelo **conteúdo**, ignorando `previa_local_*`; nomes de produção esperados: `modelos tenant insert` / `modelos tenant delete`) e `storage.buckets.allowed_mime_types` **nulo** — senão **PARE**.
5. **Informativo:** lojas, modelos, coleções, subcoleções, `audit_log`; pessoas com a seção nova "Aprovar troca de lançamento" (esperado 0); produtos Acabado/Importado cuja subcoleção já difere da do card (informativo para o dono: depois do Mural, a troca aprovada move o produto junto); consultas ativas/longas/conexões/auditorias recentes (horário calmo).

Os md5 do `passo0.sql` vêm dos blocos `$guarda$` das 6 migrations (ida e `_down`). **Editou uma migration do Mural? Regere os md5 do `passo0.sql`** — o `./repin.sh` confere os dois sentidos e recusa se divergir.

### Conexão com a produção: `verify-full` com o certificado da Supabase fixado

Fora do ensaio o kit conecta **só** com `PGSSLMODE=verify-full` e `PGSSLROOTCERT=$HOME/.sistrama/supabase-ca.crt` (criptografa **e** confere o certificado e o nome do servidor; `require` só criptografa e deixaria passar quem estivesse no meio do caminho).

- **Passo novo para o dono, uma vez, antes do deploy:** abrir o painel da Supabase → **Database → SSL Configuration → "Download certificate"** e salvar o arquivo exatamente em `~/.sistrama/supabase-ca.crt` (permissão 600). O kit **não baixa nada sozinho**; sem o arquivo (ausente, vazio, ilegível ou sem `BEGIN CERTIFICATE`) **todo script PARA** antes de abrir qualquer conexão, com essa mesma explicação.
- **Se o `verify-full` falhar** (o Passo 0, que só lê, é quem descobre primeiro; ex.: o nome do host do pooler não casa com o certificado): rodar com `KIT_SSL=verify-ca ./passo0.sh` (e os outros scripts do mesmo jeito). Continua conferindo o **mesmo** certificado fixado. A mensagem de erro do Passo 0 já sugere isso e diz que nada foi gravado.
- **A URL nunca rebaixa o modo:** URL **sem** o parâmetro `sslmode` vale (o kit impõe o dele); URL com `sslmode=` **presente e vazio**, ou com `require`, `prefer`, `allow` ou `disable`, é **recusada** (PARE). `KIT_SSL` só aceita `verify-ca` (qualquer outro valor = PARE).
- `docker_com_pg` (o `pg_dump` do backup) copia o certificado para `/tmp` do container, passa `PGSSLROOTCERT`/`PGSSLMODE` e apaga a cópia ao terminar.
- `PGREQUIREAUTH=scram-sha-256` **não** é usado: só o libpq 16+ entende e o `psql` do host é o 15.18 (o do container é o 17.6).
- **Ensaio local** (`--local-copia`, `127.0.0.1:54422`): nada disto vale; continua sem SSL. *(Os kits anteriores, até o Deploy D, aceitavam `sslmode` vazio, `disable`, `allow` ou `prefer` e não fixavam certificado; só este kit foi endurecido.)*

### Ensaio local (NUNCA em produção)

Qualquer script aceita `--local-copia <banco>`, onde o nome tem de casar `ensaio[a-z0-9_]*` (recusa `postgres`): conecta em `127.0.0.1:54422/<banco>` (sem tocar na prévia 5190) e usa o container `supabase_db_banco-local` para o `pg_dump`. Em ensaio, `ida.sh`/`volta.sh` aceitam `--sim`. A saída do ensaio feito para este kit está em `ENSAIO-SAIDA.txt`.

```bash
./passo0.sh --local-copia ensaiomural
./backup.sh --local-copia ensaiomural
./ida.sh    --local-copia ensaiomural --sim
./volta.sh  --local-copia ensaiomural --sim
```

### Como montar a base de ensaio LIMPA (para "ensaie de novo" depois do repin final ou se uma migration mudar)

Banco **separado** da prévia 5190 (`postgres`), no mesmo servidor local; o nome tem de começar por `ensaio` (o kit recusa o resto).

1. **Copiar a cópia local:** `docker exec supabase_db_banco-local pg_dump -U postgres -Fc postgres > base-full.dump` (fora do repositório); `CREATE DATABASE ensaiomural;` (a partir do banco `postgres`); `pg_restore` **como superusuário** (`-U supabase_admin`; como `postgres` falha por `SET ROLE`/`ALTER OWNER`). Erros esperados: **2** — as FKs `ocs_etiqueta_itens_etiqueta_id_fkey` e `ocs_etiqueta_itens_oc_etiqueta_id_fkey` (linhas órfãs da cópia local; nada a ver com o Mural).
2. **Tirar o Mural**, **par a par em LIFO** (`_down` e logo em seguida o `_down_drop` da MESMA migration; nunca "todos os `_down` e depois todos os `_down_drop`" — o `980000_down_drop` recusa depois do `960000_down`): `990000`, `980000`, `970000`, `960000`, `950000`, `940000`. Os `_down_drop` pedem confirmação por sessão: `psql -c "SET app.confirmo_apagar_mural_troca_visto='sim'" -f …970000…_down_drop.sql` (e `…_mural_pedidos_troca` para a 960000, `…_mural_adesivos_referencias` para a 950000, `…_mural_vagas` para a 940000; a 980000 e a 990000 não pedem).
3. **Conferir:** 0 tabelas e 0 funções com `mural`; `_auditoria_area` = `e961103c…`; `_plan_tecido_criar_card_core` = `4fc98f6c…`; o `passo0.sql` do Deploy D dá `base66 OK` (ou o do 67º que estiver em vigor).
4. **Criar as 2 policies de produção do storage** só nesse banco (a cópia local só tem as `previa_local_*`): `"modelos tenant insert"` (INSERT, `WITH CHECK`) e `"modelos tenant delete"` (DELETE, `USING`), ambas `TO authenticated` com `bucket_id = 'modelos' AND (storage.foldername(name))[1] = get_user_tenant_id()::text` (texto na migration `20260612125741`).
5. Rodar o kit **de um clone git** (a worktree costuma estar suja por outros agentes): `git clone` da worktree, `./repin.sh` no clone e commit local do `pins.txt`, e então `./passo0.sh --local-copia ensaiomural` → `./backup.sh …` → `./ida.sh … --sim` → `./volta.sh … --sim`. Nunca rodar o portão (precisa do `.env` de produção).

### Antes de rodar de verdade (coordenador)

1. Reler o `handoff.md` (o 67º ainda é o que está no ar? Version ID inteiro confere com `lib-kit.sh`).
2. Com **todas** as tarefas do Mural commitadas (12B, 12C, 13, 17, 18…): `./repin.sh` e commitar só o `pins.txt`. O `SITE_REF` e as linhas `EXPECT` do `pins.txt` só valem para o commit em que foram geradas — **o `pins.txt` que veio com este kit foi gerado no commit `230e2523` (quando o site ainda estava em construção) e está VELHO de propósito**: sem o repin, `passo0.sh` PARA com "arquivos do site mudaram desde o repin". Os sha256 dos 18 SQL e do `passo0.sql` (o que realmente vai para o banco) só mudam se alguém editar migration/rollback.
3. A **liberação explícita do dono** para ESTE deploy, no horário que ele marcar (horário calmo). URL do banco só em `~/.sistrama/producao-db-url`; **certificado da Supabase** em `~/.sistrama/supabase-ca.crt` (o dono baixa no painel: Database → SSL Configuration → "Download certificate").
4. O primeiro `./passo0.sh` real é o que confirma, contra a produção de verdade, os md5 de `_plan_tecido_criar_card_core` e `_auditoria_area` e as policies do storage. **Nenhuma ida antes disso.** Se PARE: nada foi aplicado; avisar o coordenador (não improvisar).
5. Erro **antes** de gravar = parar e explicar. Erro **depois** de gravar = `./volta.sh` primeiro; correção só testada na cópia e com nova liberação.

### Limitações conhecidas

- **`_down_drop` e a ordem:** o `980000_down_drop` **recusa** depois que o `960000_down` rodou (precisa de `pedir`/`decidir` no texto da 960). Se algum dia alguém for apagar as tabelas, tem de ser **um par por vez, em LIFO** (`990000_down` + `_down_drop`, `980000_down` + `_down_drop`, …) — não "todos os `_down`, depois todos os `_down_drop`". O kit nunca roda `_down_drop`.
- **Volta de 940–970 é "neutra"**: tabelas, gatilhos, policies e a publicação Realtime ficam. Não é um estado idêntico ao de antes da ida, e sim um estado seguro para o site antigo.
- O **portão do site** só roda com o `.env` do projeto principal (leitura de `.env` pelo kit é na hora do deploy; o ensaio não o executa).
