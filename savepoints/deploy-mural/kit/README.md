# DEPLOY DO MURAL — Kit de Deploy (Mural em Estilo & Engenharia)

Molde: kit do Deploy D (67º), que veio dos Deploys C e B. O `lib-kit.sh` lê a URL de produção **só** de `$HOME/.sistrama/producao-db-url` (arquivo ausente ou com permissão aberta = PARE; recusa `/tmp/dburl.txt`).

> **Pré-requisito obrigatório (travado pelo Passo 0):** o **67º Deploy (Deploy D)** — Version ID `4364e4c4-fc4f-4900-a057-1832d91cbd7c`, código `0964ce7a` — tem de estar no ar e inteiro (17 md5 vivos, 16 gatilhos do `910000`/`920000`, chave `690000` LIGADA). Se faltar qualquer parte, `./passo0.sh` **PARA** e nada é aplicado.
>
> ⚠️ **Antes de rodar de verdade, releia o `handoff.md`.** Se NÃO for mais o 67º que está no ar (outro deploy entrou antes do Mural), troque só `BASE67` e `VERSAO_67` no topo do `lib-kit.sh`, os md5 da seção "deploy anterior" do `passo0.sql`, rode `./repin.sh` e ensaie de novo.

## O que entra no Deploy do Mural

**Banco (7 migrations, nesta ordem):**

| # | Migration | O que faz |
|---|---|---|
| 1 | `940000` vagas | Tabela de **vagas** (o card branco do quadro, que reserva um lugar do Plan. Tecido) + 11 funções (criar, mover, excluir, virar card…), com permissão e auditoria. |
| 2 | `950000` adesivos, referências, aparência | 4 tabelas (**adesivos** do quadro, **fotos de referência** + arranjo, **aparência** por coleção/subcoleção) + 12 funções; redefine `_auditoria_area` (`e961103c` → `4d0254b7`). |
| 3 | `960000` pedidos de troca | Tabela de **pedidos de troca de lançamento** + gatilho em `modelos` + 8 funções (pedir, aprovar, recusar, cancelar). |
| 4 | `970000` resultado visto | 3 colunas + índice + gatilho + 3 funções: o aviso do resultado da troca some depois que a pessoa vê. |
| 5 | `980000` ajustes do dono | Reescreve só 2 funções da troca: peça lacrada não bloqueia mais (só lançamento real/lançada), motivo do pedido obrigatório, destino sem lançamento/subcoleção. |
| 6 | `990000` tamanho do adesivo | 2 colunas (`largura`, `altura`) + trava de valores + 2 funções. |
| 7 | `991000` Auditoria | Redefine **uma** função da Auditoria (`_auditoria_numjson_ok`, `174c19ff` → `af1eb242`): quem não vê custo passa a ver posição e tamanho do adesivo, as listas das fotos de referência e o número da Versão do card criado pela vaga. Só catálogo; nenhum dado muda. |

**Site:** tela **Mural** (Quadro + Aprovações); vagas (card branco, "+ vaga") e virar card; adesivos (colar, editar, mover, alça de tamanho, nunca se sobrepõem, recolher só para quem recolheu, aviso aos 500 caracteres); fotos de referência (ordenar, esconder, adicionar, excluir; gravadas em WebP); aparência das coleções (cores e 6 fontes `.woff2` servidas pelo próprio site); pedir, aprovar e recusar troca de lançamento; linhas "Dev"/"PL" abaixo da REF; Duplicar liberado ao Mural; setas ao vivo (só mouse e caneta); legenda fixa na tela cheia; Mural bloqueado no celular (só computador e tablet); nomes legíveis na Auditoria e no Histórico do produto; Manual. **Fora do Mural, no Planejamento:** trocar o Lançamento (ou a coleção/subcoleção) no Sheet ou no Definir em massa muda a data de lançamento planejada sozinha (Task 21).

## Para o dono — o que vai acontecer (em palavras simples)

0. **Uma vez, antes do dia (passo novo):** baixe o **certificado da Supabase** (painel da Supabase → Database → SSL Configuration → "Download certificate") e salve em `~/.sistrama/supabase-ca.crt`. É o que permite ao kit ter certeza de que está falando com o banco de verdade; sem esse arquivo o kit **para antes de conectar** e explica. O kit também confere que a pasta `~/.sistrama` e o certificado são **da sua conta** e que a pasta **não dá nenhuma permissão a grupo/outros**: se `ls -ld ~/.sistrama` não mostrar `drwx------`, rode `chmod 700 ~/.sistrama` (e `chmod 600 ~/.sistrama/supabase-ca.crt`). Sem isso o kit **para antes de conectar** e diz o comando.
1. **Conferência (`./passo0.sh`)** — só olha, não muda nada. Confere que o deploy de antes (67º) está inteiro, que as peças do sistema que o Mural usa existem do jeito esperado, que **nada do Mural existe pela metade** e que o **armazenamento de fotos** (`modelos`) deixa subir e apagar foto pela tela. Se algo não bater, **para** e explica; nada é aplicado.
2. **Backup completo (`./backup.sh`)** — uma cópia inteira do banco antes de qualquer mudança.
3. **Ida do banco (`./ida.sh`)** — 7 passos pequenos, um de cada vez; em cada um o kit mostra o que faz e pede **SIM**. Os **3 primeiros** (`940000`, `950000`, `960000`) pedem **horário calmo**: por alguns milissegundos prendem login, envio de foto e atualização ao vivo. Se a trava não sair em 1,5 s, o passo **desiste sozinho sem mudar nada** e repete (até 3 vezes). Depois de cada passo o kit confere o resultado antes de seguir. Parou no meio? É só rodar de novo: ele pula o que já foi.
4. **Site (`./portao-site.sh` → publicar → `./portao-site.sh --no-ar --versao <ID>`)** — monta o site numa cópia limpa (sem mexer na prévia 5190), confere as 6 fontes do Mural, só publica com a versão ativa = 67º, e depois de publicar confere que o site no ar entrega os arquivos novos.

**Por que banco antes do site:** site novo + banco velho = o Mural não acha as funções. Site velho + banco novo = **inofensivo** (nada do site velho chama o que é do Mural).

### Como voltar atrás (`./volta.sh`)

Ordem fixa, retomável:

1. **Voltar o site** para o 67º: `npx wrangler rollback 4364e4c4-fc4f-4900-a057-1832d91cbd7c --name sistrama` (o `volta.sh` confere e espera).
2. **Banco**, na ordem inversa: `991000_down` → `990000_down` → `980000_down` → `970000_down` → `960000_down` → `950000_down` → `940000_down`.

**O que FICA depois da volta:** as tabelas do Mural, as linhas (vagas, adesivos, pedidos, aparência) e as fotos. As funções viram "neutras" (recusam se alguém chamar) e o site velho não as usa. Os `_down_drop` **nunca** rodam pelo kit.

**⚠️ O que SE PERDE na volta (a ÚNICA exceção; o resto fica):** o **tamanho próprio dos adesivos**. O `990000_down` apaga as colunas `largura`/`altura`: todo adesivo que alguém redimensionou **volta ao tamanho padrão (176×104)**; o resto do adesivo (texto, cor, posição, autor) não muda. O CSV `mural-tamanhos-adesivos-<data>.csv` (id, largura, altura de **todos** os adesivos com tamanho próprio) guarda tudo o que se perde, em `~/backup-deploy-mural/`. Antes de apagar — e, de propósito, **antes de desfazer QUALQUER migration** (a 991000 vem primeiro na ordem inversa e seria desfeita antes da 990000; assim cancelar deixa o banco **inteiro** como estava) — o `volta.sh`:

1. consulta o banco e **grava o CSV**; **confere que o número de linhas do arquivo é igual ao número de adesivos com tamanho no banco** (agora, não o número lido lá no início). Qualquer falha ou diferença (a consulta cair, o arquivo sair incompleto, alguém redimensionar naquele instante) = **PARE antes do `990000_down`: "NADA foi apagado"**, e o arquivo incompleto é removido;
2. mostra **quantos adesivos** têm tamanho próprio e **o caminho do CSV já conferido**;
3. pede uma confirmação **própria**: digitar **`APAGAR-TAMANHOS`** (o `VOLTA` do início **não serve**; qualquer outra resposta, Enter vazio ou falta de resposta **cancela sem apagar nada**; nenhuma migration chegou a ser desfeita nesse ponto). **Ao cancelar, a mensagem é montada pelo estado REAL do banco** (a `situacao` que o Passo 0 leu no começo da volta), nunca por uma frase fixa: o **site já voltou ao 67º** (sem o Mural; o Mural fica fora do ar para as pessoas até alguém decidir), o CSV conferido ficou na pasta, e o **banco** aparece assim: em **POS-IDA** "segue com o Mural inteiro (7/7 em DEPOIS)"; em qualquer **outra situação** (MEIO ou INESPERADO) a mensagem diz que o banco NÃO está inteiro e lista quais migrations estão em DEPOIS e quais não. Há duas saídas: **terminar a volta** = rodar `./volta.sh` de novo (o passo do site só confere que o 67º continua no ar e segue; os tamanhos são guardados de novo) ou **desistir da volta** = publicar de novo a versão do site com o Mural (`npx wrangler rollback <ID> --name sistrama`, com o ID da linha `versao_no_ar` de `~/backup-deploy-mural/site-no-ar-conferido.txt`, gravada pelo portão `--no-ar` **depois do deploy do Mural**: confira a linha `data`; se o arquivo não existir ou for de um deploy mais antigo, o ID do deploy do Mural sai de `npx wrangler deployments list`). **"Não precisa de ida" só vale em POS-IDA**; fora dela a mensagem manda rodar **`./ida.sh` primeiro** (até POS-IDA) e só depois republicar o site do Mural (se o `./ida.sh` PARAR por estado inesperado: não improvisar, avisar o coordenador);
4. depois de digitado, **relê os tamanhos e compara byte a byte com o CSV**: se alguém mexeu num tamanho enquanto você decidia = PARE, nada apagado (rode o `volta.sh` de novo).

**Quando a guarda roda:** em QUALQUER estado em que o `990000_down` vai rodar, ou seja, **tudo que não for ANTES/NEUTRO** (DEPOIS, e também um estado parcial ou INESPERADO, que o Passo 0 em modo volta deixa passar: ali as colunas `largura`/`altura` ainda podem ter tamanhos). **Segunda camada:** o laço da volta só roda o `990000_down` se a guarda tiver terminado (marca interna); sem a marca = PARE "guarda dos tamanhos não rodou; nada foi apagado".

Se **nenhum** adesivo tem tamanho próprio, não há CSV nem pergunta (nada a perder). Em **ensaio** (`--sim`) a confirmação é automática. Pedidos de troca pendentes sem lançamento de destino ficam na tabela (nada é apagado).

**Devolver os tamanhos depois de uma nova ida:** veja "Reaplicar os tamanhos depois de uma nova ida" na parte técnica. **Volta retomada** (parou depois do `990000_down` e você rodou `./volta.sh` de novo): a mensagem final lista os CSVs de tamanhos que existem em `~/backup-deploy-mural/` (os de volta cancelada também aparecem; **o mais recente é o último da lista** e é o da volta que apagou), para você saber onde estão.

---

## === PARTE TÉCNICA ===

### Ordem única de IDA

`940000` → `950000` → `960000` → `970000` → `980000` → `990000` → `991000` → **SITE** (banco ANTES do site). Cada migration é aplicada **fora de transação** (`psql -v ON_ERROR_STOP=1 -f`), com `lock_timeout 1500ms`; `55P03`/`40P01` = nada mudou, o kit repete (3×, espera 6 s).

| Migration | Trava | Guarda (recusa se…) |
|---|---|---|
| `940000` | **HORÁRIO CALMO**: `CREATE TABLE` com FK = ShareRowExclusive curto em `tenants`/`colecoes`/`colecao_subcolecoes`; `CREATE POLICY` = AccessExclusive nas 23 tabelas de auth/storage/realtime até o COMMIT (policy é o último comando) | falta objeto de base; o `_wipe_tenant_core` perdeu o loop por `tenant_id`; `_plan_tecido_criar_card_core` com md5 ≠ `4fc98f6c`; função do Mural já existente com texto desconhecido |
| `950000` | **HORÁRIO CALMO**: 4 tabelas com FK + policies (janela um pouco maior que a da 940000) | exige a `940000` viva (não neutra); `_auditoria_area` tem de estar em `e961103c` ou já em `4d0254b7`; função do Mural com texto desconhecido |
| `960000` | **HORÁRIO CALMO**: tabela + `CREATE TRIGGER` em `modelos` (ShareRowExclusive curto, criado perto do fim do arquivo) + policy | exige o auxiliar `_mural_data_lancamento` da `940000` com md5 `fe1fe681` |
| `970000` | AccessExclusive só em `mural_pedidos_troca` | exige `pedir`/`decidir` no texto DEPOIS da `960000` (**com a `980000` viva ela RECUSA** — por isso a ordem) |
| `980000` | só catálogo (2 funções) | exige as colunas `lancado`, `data_lancamento_real`, `semana`, `data_lancamento` em `modelos` |
| `990000` | AccessExclusive só em `mural_adesivos` | exige a `950000` viva (md5 do `mural_salvar_adesivo`) |
| `991000` | só catálogo (`CREATE OR REPLACE` de 1 função; qualquer hora) | `_auditoria_numjson_ok(text,text)` tem de estar no texto da 650000 (`174c19ff…`, o que a produção tem) ou já no desta migration (`af1eb242…`); a guarda da MIGRATION aceita também o texto SUPERADO `d5137cad…` (sem a Versão do card), que só a cópia local e a prévia tiveram, para poder reaplicar ali sem desfazer à mão. **O Passo 0 NÃO o aceita** (veja abaixo): em produção ele nunca existiu e, se aparecer, o kit PARA; outro texto = recusa |

### Comandos na pasta do kit

```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/mural/savepoints/deploy-mural/kit"
./passo0.sh                                             # 1. só leitura; tem de terminar em VEREDITO ok, PRE-IDA
./backup.sh                                             # 2. só LÊ (sessão read-only) + pg_dump PG 17 (public + auth) + conferência inteira
./ida.sh                                                # 3. 7 passos, cada um pede SIM; termina em POS-IDA; se PARAR no meio, diz quais já foram gravadas
./portao-site.sh                                        # 4. cópia limpa ~/deploy-build/deploy-mural (build, fontes, Worker < 2.950 KiB)
( cd ~/deploy-build/deploy-mural && npx wrangler deploy )   # 5. publicar (COM liberação do dono) — anotar o Version ID novo
./portao-site.sh --no-ar --versao <Version ID novo>     # 6. confere o site no ar e grava site-no-ar-conferido.txt
./volta.sh                                              # volta de emergência (site primeiro; veja acima)
```

### O que o Passo 0 confere (`passo0.sql`, `BEGIN TRANSACTION READ ONLY`)

1. **Deploy anterior (67º):** os md5 vivos do Deploy D (herdados do `passo0.sql` dele), 13 + 3 gatilhos, `690000` LIGADA → `RESULTADO base67 OK|PARE`.
2. **Dependências:** tabelas e funções de base, colunas de `modelos`, marcadores do `_wipe_tenant_core`, `_plan_tecido_criar_card_core` = `4fc98f6c…` e `_auditoria_area` ANTES `e961103c…` (ou já DEPOIS `4d0254b7…`).
3. **Estado de cada migration** (`m940000`…`m991000` ∈ `ANTES | NEUTRO | DEPOIS | INESPERADO`), contagem de objetos, **extras** (qualquer `mural_*` desconhecido = INESPERADO), ordem coerente → situação **PRE-IDA | MEIO | POS-IDA | VOLTOU | INESPERADO**. **A 991000 não cria objeto nenhum**: o estado dela é dado SÓ pelo md5 de `public._auditoria_numjson_ok(text,text)` — `174c19ff1ae94ea7658a40e10e1eac09` = ANTES (a da 650000, a que a produção deve ter), `af1eb24268cb6096a3fa01631495b4fc` = DEPOIS, **qualquer outro valor = INESPERADO = PARE** (inclusive o `d5137cad461ac8190618dfecb29cc8c9`: texto SUPERADO da 991000, só da cópia local/prévia, a que a guarda da migration aceita mas o Passo 0 não; a mensagem de INESPERADO o nomeia) (a busca de "extras" por nome `mural` não enxerga essa função, por isso o md5 é conferido de forma explícita; a função também é dependência: ausente = PARE).
4. **Storage:** policies de INSERT e DELETE em `storage.objects` por pasta da loja para o bucket `modelos` (casadas pelo **conteúdo**, ignorando `previa_local_*`; nomes de produção esperados: `modelos tenant insert` / `modelos tenant delete`) e `storage.buckets.allowed_mime_types` **nulo** — senão **PARE**.
5. **Informativo:** lojas, modelos, coleções, subcoleções, `audit_log`; pessoas com a seção nova "Aprovar troca de lançamento" (esperado 0); produtos Acabado/Importado cuja subcoleção já difere da do card (informativo para o dono: depois do Mural, a troca aprovada move o produto junto); consultas ativas/longas/conexões/auditorias recentes (horário calmo).

Os md5 do `passo0.sql` vêm dos blocos `$guarda$` das 7 migrations (ida e `_down`). **Editou uma migration do Mural? Regere os md5 do `passo0.sql`** — o `./repin.sh` confere os dois sentidos e recusa se divergir.

### Conexão com a produção: `verify-full` com o certificado da Supabase fixado

Fora do ensaio o kit conecta **só** com `PGSSLMODE=verify-full` e `PGSSLROOTCERT=$HOME/.sistrama/supabase-ca.crt` (criptografa **e** confere o certificado e o nome do servidor; `require` só criptografa e deixaria passar quem estivesse no meio do caminho).

- **Passo novo para o dono, uma vez, antes do deploy:** abrir o painel da Supabase → **Database → SSL Configuration → "Download certificate"** e salvar o arquivo exatamente em `~/.sistrama/supabase-ca.crt` (permissão 600). O kit **não baixa nada sozinho**; sem o arquivo (ausente, vazio, ilegível ou sem `BEGIN CERTIFICATE`) **todo script PARA** antes de abrir qualquer conexão, com essa mesma explicação.
- **Se o `verify-full` falhar** (o Passo 0, que só lê, é quem descobre primeiro; ex.: o nome do host do pooler não casa com o certificado): rodar com `KIT_SSL=verify-ca ./passo0.sh` (e os outros scripts do mesmo jeito). Continua conferindo o **mesmo** certificado fixado. A mensagem de erro do Passo 0 já sugere isso e diz que nada foi gravado.
- **A URL nunca rebaixa o modo:** URL **sem** o parâmetro `sslmode` vale (o kit impõe o dele); URL com `sslmode=` **presente e vazio**, ou com `require`, `prefer`, `allow` ou `disable`, é **recusada** (PARE). `KIT_SSL` só aceita `verify-ca` (qualquer outro valor = PARE).
- **Dono e pasta do certificado (M5):** antes de conectar, o kit confere que `~/.sistrama/supabase-ca.crt` e a pasta `~/.sistrama` são **da conta que está rodando** (`id -u`) e que a pasta **não tem permissão para grupo/outros** (700). Quem pudesse gravar na pasta trocaria o certificado e o `verify-full` passaria contra um servidor falso. Segue links simbólicos (vale o que está de fato no disco). Falhou = PARE em português com o comando (`chmod 700 ~/.sistrama`).
- **GSS desligado (M3):** o kit exporta `PGGSSENCMODE=disable` junto do TLS (no host e dentro do container): sem isso, com o padrão `prefer`, uma criptografia GSS/Kerberos poderia ser negociada **no lugar** do TLS verificado.
- `docker_com_pg` (o `pg_dump` do backup) copia o certificado para `/tmp` do container, passa `PGSSLROOTCERT`/`PGSSLMODE`/`PGGSSENCMODE` e apaga a cópia ao terminar.
- `PGREQUIREAUTH=scram-sha-256` **não** é usado: só o libpq 16+ entende e o `psql` do host é o 15.18 (o do container é o 17.6).
- **Ensaio local** (`--local-copia`, `127.0.0.1:54422`): nada disto vale; continua sem SSL. *(Os kits anteriores, até o Deploy D, aceitavam `sslmode` vazio, `disable`, `allow` ou `prefer` e não fixavam certificado; só este kit foi endurecido.)*

### Se a ida PARAR no meio (M1)

Cada migration é gravada inteira (`BEGIN … COMMIT`): parou na 3ª = a 1ª e a 2ª **já estão no banco**. Ao parar por qualquer motivo (erro, queda, trava 3×, ou você respondendo algo diferente de `SIM`), o `ida.sh` relê o estado real e escreve **quais migrations já foram gravadas** (se não conseguir reler, usa a lista do próprio script e avisa). O site **antigo** segue funcionando. Duas saídas: falha passageira (trava, conexão) = `./ida.sh` de novo continua de onde parou; erro de SQL, estado inesperado ou qualquer coisa que exija **corrigir** algo = **`./volta.sh` primeiro**, correção só testada na cópia e com nova liberação do dono. Se nada foi gravado, a mensagem diz isso.

### Reaplicar os tamanhos depois de uma nova ida (M8)

Depois da volta, o adesivo está no padrão; depois de uma **nova ida** (`./ida.sh` até `POS-IDA`, a 990000 em DEPOIS) as colunas `largura`/`altura` existem de novo, **nulas**. Para devolver os tamanhos do CSV que a volta guardou (UPDATE por `id`, **só onde o adesivo ainda existe e ainda não tem tamanho** — não sobrescreve um tamanho refeito depois da ida). É **ESCRITA no banco**: só com liberação do dono, só com a ida concluída, na pasta do kit.

**⚠️ QUANDO rodar (N3): SÓ entre o fim da nova ida do banco (`POS-IDA`) e o `wrangler deploy`**, com o site ANTIGO (67º) ainda no ar: ele não tem o Mural, então ninguém mexe em adesivo nesse intervalo. **NUNCA depois de o site novo voltar ao ar:** a volta deixou todos os adesivos no padrão (176×104) e alguém pode ter criado ou movido um adesivo para o espaço que ficou livre; reaplicar os tamanhos antigos faria adesivos se sobreporem (a regra "sem sobreposição" é só da tela, o banco não a conhece). Se rodou depois mesmo assim: abra o Mural e confira à mão.

**QUEM grava (P7, regra do dono "toda ação deixa autor na Auditoria"):** a transação começa com `SET LOCAL request.jwt.claims = '{"sub":"<id de quem roda>","role":"authenticated"}'`; o gatilho da Auditoria (`_audit_autor`) lê esse `sub` e grava **a pessoa** (`user_id`, nome e origem `pessoa`), em vez de "Sistema (manutenção)". `SET LOCAL role` **não é preciso** (o `_audit_autor` não olha o papel; trocar para `authenticated` ainda sujeitaria o UPDATE cru às regras de linha). O `sub` NÃO é validado pelo gatilho (um id que não existe em `public.users` gravaria o id sem nome), por isso a **última instrução da transação confere** que **toda** linha de auditoria desta transação saiu com ESTA pessoa existente e que há uma linha por adesivo mudado; se não, **a transação inteira é desfeita** (`ERROR: a Auditoria nao registrou a pessoa certa…`, nada gravado). **Quem precisa aprovar:** o dono (a receita escreve em produção) e a pessoa cujo id vai em `AUTOR` tem de ser quem de fato está rodando — o id dela está em `public.users` (a mesma conta do login).

```bash
cd "<pasta do kit>"
# (a) quem sou eu: o id (uuid) da SUA conta em public.users — só leitura
bash -c '. ./lib-kit.sh; db_init; psql -X -At -c "$1"' _ "SELECT id, coalesce(nome, email) FROM public.users WHERE email = '<seu e-mail de login>'"
# (b) a receita
CSV="$HOME/backup-deploy-mural/mural-tamanhos-adesivos-AAAAMMDD-HHMMSS.csv"   # o arquivo que a volta mostrou
AUTOR="<id (uuid) de quem está rodando, do passo (a)>"                        # a Auditoria registra ESTA pessoa
head -1 "$CSV"                                       # tem de ser: id,largura,altura
echo "$(( $(wc -l < "$CSV") - 1 )) linha(s) de dados no CSV"
SQL_AUTOR="SET LOCAL request.jwt.claims = '{\"sub\":\"$AUTOR\",\"role\":\"authenticated\"}'"
SQL_CONFERE="DO \$f\$ DECLARE a int; b int; u int; BEGIN SELECT count(*), count(*) FILTER (WHERE user_id = '$AUTOR' AND origem = 'pessoa' AND user_nome IS NOT NULL) INTO a, b FROM public.audit_log WHERE tabela = 'mural_adesivos' AND created_at = now(); SELECT count(*) INTO u FROM public.mural_adesivos WHERE atualizado_em = now(); IF a <> u OR b <> a THEN RAISE EXCEPTION 'a Auditoria nao registrou a pessoa certa em todas as linhas (% de % ok; % adesivos mudados): nada foi gravado', b, a, u; END IF; END \$f\$"
bash -c '. ./lib-kit.sh; db_init; psql -X -v ON_ERROR_STOP=1 -1 \
  -c "$2" \
  -c "CREATE TEMP TABLE _tam (id uuid, largura numeric, altura numeric) ON COMMIT DROP" \
  -c "COPY _tam FROM STDIN WITH (FORMAT csv, HEADER true)" \
  -c "UPDATE public.mural_adesivos a SET largura = t.largura, altura = t.altura, atualizado_em = now(), rev = a.rev + 1 FROM _tam t WHERE a.id = t.id AND a.largura IS NULL AND a.altura IS NULL" \
  -c "$3" \
  < "$1"' _ "$CSV" "$SQL_AUTOR" "$SQL_CONFERE"
```

- Tem de ser `bash -c` (o `lib-kit.sh` é bash; no zsh ele não funciona). `db_init` usa a **mesma conexão do kit** (URL em `~/.sistrama/producao-db-url`, `verify-full`). A saída mostra `SET`, `COPY n` (linhas do CSV), `UPDATE m` e `DO`: `m` é menor que `n` só se algum adesivo foi apagado, ou já tem tamanho, desde a volta. **Leia esses números:** com `UPDATE 0` (e `COPY` maior que 0) NADA foi devolvido e a conferência `DO` passa mesmo assim (ela só confere as linhas que mudaram): confira se o CSV é o da volta certa (o mais recente) e se os adesivos ainda existem sem tamanho, antes de seguir. Tudo numa transação (`-1`): qualquer erro (inclusive a conferência da pessoa na Auditoria) = nada muda e o código de saída do comando é diferente de 0.
- `rev + 1` e `atualizado_em` imitam a função oficial de redimensionar: quem está com o Mural aberto recebe a mudança ao vivo e não grava por cima de uma versão velha.
- A **Auditoria** registra cada UPDATE como "Editou mural_adesivos" **com a pessoa** (`user_id` preenchido, origem `pessoa`); o `DO` do fim é quem garante isso (veja "QUEM grava").
- Para treinar no ensaio: o mesmo texto, trocando `db_init` por `ativa_local_copia ensaiomural; db_init`. O `ENSAIO-SAIDA.txt` final **não refaz** esta receita (a M8 foi ensaiada na Tarefa 19, nos `.sh`, que não mudaram desde então fora os textos da 20a): treine-a num `ensaio*` antes do dia se quiser vê-la rodar.

### Ensaio local (NUNCA em produção)

Qualquer script aceita `--local-copia <banco>`, onde o nome tem de casar `ensaio[a-z0-9_]*` (recusa `postgres`): conecta em `127.0.0.1:54422/<banco>` (sem tocar na prévia 5190) e usa o container `supabase_db_banco-local` para o `pg_dump`. Em ensaio, `ida.sh`/`volta.sh` aceitam `--sim` (confirma tudo sozinho, inclusive `APAGAR-TAMANHOS`). **Ensaio montado à mão** (`KIT_ENSAIO=1` + `KIT_ENSAIO_DBURL_FILE`) também só aceita banco `ensaio*`: `db_init` PARA se a URL apontar para outro nome (nunca o `postgres` da prévia 5190) (M4). A saída do **ensaio final** deste kit está em `ENSAIO-SAIDA.txt`: PRE-IDA, ida 7/7, volta com `APAGAR-TAMANHOS`, nova ida e portão do site sem `wrangler`, já com a 991000 e o `passo0.sql` atuais (repin `647ecc51`). Depois dele só mudaram texto de tela, Manual e testes (nenhuma migration, rollback nem `.sh`), e o repin e o portão em modo ensaio foram refeitos; o `pins.txt` diz para qual commit do site ele vale.

```bash
./passo0.sh --local-copia ensaiomural
./backup.sh --local-copia ensaiomural
./ida.sh    --local-copia ensaiomural --sim
./volta.sh  --local-copia ensaiomural --sim
```

### Como montar a base de ensaio LIMPA (para "ensaie de novo" depois do repin final ou se uma migration mudar)

Banco **separado** da prévia 5190 (`postgres`), no mesmo servidor local; o nome tem de começar por `ensaio` (o kit recusa o resto).

1. **Copiar a cópia local** (a prévia 5190, banco `postgres`, JÁ TEM o Mural inteiro **com a 991000 aplicada**, então a base nova nasce com ele e o passo 2 o tira; faça um **dump novo** — um dump antigo pode ser de antes da 991000): `docker exec supabase_db_banco-local pg_dump -U postgres -Fc postgres > base-full.dump` (fora do repositório); `CREATE DATABASE ensaiomural;` (a partir do banco `postgres`; **não** use `CREATE DATABASE … TEMPLATE postgres`: a prévia está em uso e o servidor recusa copiar um banco com conexões); `pg_restore` **como superusuário** (`-U supabase_admin`; como `postgres` falha por `SET ROLE`/`ALTER OWNER`). Erros esperados: **2** — as FKs `ocs_etiqueta_itens_etiqueta_id_fkey` e `ocs_etiqueta_itens_oc_etiqueta_id_fkey` (linhas órfãs da cópia local; nada a ver com o Mural).
2. **Tirar o Mural**, **par a par em LIFO** (`_down` e logo em seguida o `_down_drop` da MESMA migration; nunca "todos os `_down` e depois todos os `_down_drop`" — o `980000_down_drop` recusa depois do `960000_down`, e o `950000_down_drop` recusa enquanto a 991000 estiver viva): **`991000` PRIMEIRO** (o `_down` dela aceita o texto atual `af1eb242…` e também o superado `d5137cad…`, caso a cópia ainda não tenha reaplicado a 991000), depois `990000`, `980000`, `970000`, `960000`, `950000`, `940000`. Os `_down_drop` pedem confirmação por sessão: `psql -c "SET app.confirmo_apagar_mural_troca_visto='sim'" -f …970000…_down_drop.sql` (e `…_mural_pedidos_troca` para a 960000, `…_mural_adesivos_referencias` para a 950000, `…_mural_vagas` para a 940000; a 980000, a 990000 e a 991000 não pedem; o `_down_drop` da 991000 só confere).
3. **Conferir:** 0 tabelas e 0 funções com `mural`; `_auditoria_area` = `e961103c…`; `_auditoria_numjson_ok` = `174c19ff…` (não `af1eb242…` nem o superado `d5137cad…`); `_plan_tecido_criar_card_core` = `4fc98f6c…`; o `passo0.sql` do Deploy D dá `base66 OK` (ou o do 67º que estiver em vigor).
4. **Criar as 2 policies de produção do storage** só nesse banco (a cópia local só tem as `previa_local_*`): `"modelos tenant insert"` (INSERT, `WITH CHECK`) e `"modelos tenant delete"` (DELETE, `USING`), ambas `TO authenticated` com `bucket_id = 'modelos' AND (storage.foldername(name))[1] = get_user_tenant_id()::text` (texto na migration `20260612125741`).
5. Rodar o kit **de um clone git** (a worktree costuma estar suja por outros agentes): `git clone` da worktree, `./repin.sh` no clone e commit local do `pins.txt`, e então `./passo0.sh --local-copia ensaiomural` → `./backup.sh …` → `./ida.sh … --sim` → `./volta.sh … --sim`. O portão do site roda no ensaio no **modo ensaio**, sem o `.env` real e sem `wrangler`: `KIT_ENSAIO=1 KIT_ENSAIO_ENV_ORIGEM=<um .env FALSO, permissão 600, só com VITE_SUPABASE_URL (a URL pública que está no lib-kit.sh) e uma chave publicável falsa> KIT_ENSAIO_PULA_DRYRUN=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso com o 67º a 100%> ./portao-site.sh --local-copia ensaiomural` (as quatro na MESMA linha do comando; o banco `ensaio*` tem de estar em POS-IDA). Ele monta a cópia limpa, `npm ci`, build, as 6 fontes e o tamanho do Worker; **não** exercita o `.env` real, o `wrangler deploy --dry-run`, a busca de segredos no `dist/` (o `.env` falso não tem variável alguma) nem a versão ativa de verdade: isso só roda no portão real do dia. No fim, `git worktree remove --force` na cópia de build.

### Antes de rodar de verdade (coordenador)

1. Reler o `handoff.md` (o 67º ainda é o que está no ar? Version ID inteiro confere com `lib-kit.sh`).
2. Com **todas** as tarefas do Mural commitadas: `./repin.sh` num clone limpo tem de dizer "pins.txt já está atualizado". O **repin final já foi feito** (o `SITE_REF` e as linhas `EXPECT` do `pins.txt` valem para o commit do site que está lá). **Qualquer commit novo no site (`src/`, `public/`, `tests/`…) ou em migration, rollback ou `passo0.sql` deixa o repin velho**: o `./passo0.sh` e os outros scripts PARAM em `pins_ok` ("difere do pins.txt" / "arquivos do site mudaram desde o repin") e nada é aplicado. Nesse caso: `./repin.sh`, commitar só o `pins.txt` e refazer o Passo 0 e o portão no modo ensaio (um `ensaio*` em POS-IDA); migration editada pede também os md5 do `passo0.sql` novos e o ensaio inteiro.
3. A **liberação explícita do dono** para ESTE deploy, no horário que ele marcar (horário calmo). URL do banco só em `~/.sistrama/producao-db-url`; **certificado da Supabase** em `~/.sistrama/supabase-ca.crt` (o dono baixa no painel: Database → SSL Configuration → "Download certificate"). **A pasta `~/.sistrama` tem de estar `drwx------` e ser da conta do dono** (`chmod 700 ~/.sistrama`): senão o primeiro script PARA antes de conectar (M5).
4. O primeiro `./passo0.sh` real é o que confirma, contra a produção de verdade, os md5 de `_plan_tecido_criar_card_core`, `_auditoria_area` e `_auditoria_numjson_ok` (esperado `174c19ff…`) e as policies do storage. **Nenhuma ida antes disso.** Se PARE: nada foi aplicado; avisar o coordenador (não improvisar).
5. Erro **antes** de gravar = parar e explicar. Erro **depois** de gravar = `./volta.sh` primeiro; correção só testada na cópia e com nova liberação.

### Limitações conhecidas

- **`_down_drop` e a ordem:** o `980000_down_drop` **recusa** depois que o `960000_down` rodou (precisa de `pedir`/`decidir` no texto da 960). Se algum dia alguém for apagar as tabelas, tem de ser **um par por vez, em LIFO** (`991000_down` + `_down_drop`, `990000_down` + `_down_drop`, `980000_down` + `_down_drop`, …) — não "todos os `_down`, depois todos os `_down_drop`". O kit nunca roda `_down_drop`.
- **Volta de 940–970 é "neutra"**: tabelas, gatilhos, policies e a publicação Realtime ficam. Não é um estado idêntico ao de antes da ida, e sim um estado seguro para o site antigo.
- O **portão do site** de verdade lê o `.env` do projeto principal, na hora do deploy. O ensaio o roda em modo ensaio (`.env` falso, sem `wrangler`: veja o passo 5 de "Como montar a base de ensaio LIMPA"), então o que só o portão real confere (o `.env` real, o `wrangler deploy --dry-run`, a busca de segredos no `dist/` e a versão ativa de verdade) fica para o dia.
