# DEPLOY DA PERMISSÃO PRÓPRIA DO MURAL (69º) — Kit de Deploy

> ## ✅ PUBLICADO em 23/dez 21h43 (Version ID 45dc2f7e); volta pronta em ./volta.sh
> O `pins.txt` está gerado (`./repin.sh`: 3 arquivos FILE — a migration `992000`, o `_down` dela e o `passo0.sql` — e a conferência cruzada de md5 passou) e o **ensaio inteiro rodou na cópia local** (banco `ensaio_mural_perm`, nunca produção): Passo 0 → `PRE-IDA`; backup; ida → `POS-IDA`; volta → `PRE-IDA` com os 14 md5 do 68º e as 6 regras de leitura de antes (retrato idêntico ao de antes da ida); ida de novo → `POS-IDA` idêntico ao da 1ª; mais o portão do site em modo ensaio. A saída está em `ENSAIO-SAIDA.txt` (o ensaio foi **repetido em 23/dez depois da correção 1 da revisão**: veja a "RODADA 2" no fim do arquivo — ida recusada com o site fora do 68º, volta recusada com o banco intocado, queda das linhas do Mural só como aviso e a parada depois do COMMIT).
> **Não rode nada disto em produção sem a liberação explícita do dono para o 69º.** Qualquer commit novo no site, em migration, rollback ou `passo0.sql` deixa o `pins.txt` velho (os scripts PARAM em `pins_ok`): rode `./repin.sh`, commite o `pins.txt` e refaça o ensaio (`./ensaio.sh`).

Molde: kit do 68º (Mural), que veio dos Deploys D, C e B. O `lib-kit.sh` lê a URL de produção **só** de `$HOME/.sistrama/producao-db-url` (arquivo ausente ou com permissão aberta = PARE; recusa `/tmp/dburl.txt`) e conecta com `verify-full` + o certificado da Supabase (`~/.sistrama/supabase-ca.crt`).

> **Pré-requisito obrigatório (travado pelo Passo 0):** o **68º Deploy (Mural)** — Version ID `928026a4-e63a-4204-b942-90d0337caee0`, código `37f42155` — tem de estar no ar e inteiro (as 22 funções do Mural que esta migration não troca, os objetos das migrations `940000`…`990000`, a Auditoria `4d0254b7…`/`af1eb242…`, a chave `690000` LIGADA). Se faltar qualquer parte, `./passo0.sh` **PARA** e nada é aplicado.
>
> ⚠️ **Antes de rodar de verdade, releia o `handoff.md`.** Se NÃO for mais o 68º que está no ar (outro deploy entrou antes deste), troque `BASE68` e `VERSAO_68` no topo do `lib-kit.sh`, os md5 da seção "deploy anterior" do `passo0.sql`, rode `./repin.sh` e ensaie de novo.

## O que entra neste deploy

**Banco: 1 migration (`992000`)** — só texto de funções e de regras de leitura; **nenhum dado é criado, mudado ou apagado** (nenhuma linha de permissão é inserida: não há "backfill"). Não existe `_down_drop` desta migration.

| O quê | O que faz |
|---|---|
| 14 funções do Mural (`mural_*`) | Em vez de olhar a permissão do **Planejamento**, cada uma confere: (1) **Ver** a página **Mural**; (2) a **opção** da ação (veja a tabela abaixo); (3) nas escritas que mexem no conteúdo do Planejamento (vagas, adesivos, fotos de referência, aparência, Duplicar), **também** editar o Planejamento **ou** o Desenvolvimento. |
| 6 regras de leitura (uma por tabela do Mural: vagas, adesivos, fotos de referência + arranjo, aparência, pedidos de troca) | Passam a exigir o **Ver do Mural**: quem não vê o Mural lê **0 linhas** e não recebe nada ao vivo. |

| Opção na tela de permissões | Exige também editar Planejamento ou Desenvolvimento? |
|---|---|
| Mover card para outro lançamento (pedir/cancelar/confirmar o resultado da troca) | **Não** |
| Aprovar troca de lançamento (aprovar/recusar) | **Não** |
| Vagas · Adesivos · Fotos de referência · Aparência | **Sim** |
| "Editar" da página Mural (só serve para **Duplicar**, a vaga de Repetição) | **Sim** |

**Site (deploy seguinte, no mesmo dia):** o Mural vira um item próprio na tela de permissões (página "Mural" com Ver/Editar + 6 opções) e os botões do Mural passam a usar essas permissões. Fica **fechado para todos**, menos para quem administra a loja (e o super admin), até a pessoa receber o acesso.

## Para o dono — o que vai acontecer (em palavras simples)

0. **Uma vez, antes do dia:** baixe o **certificado da Supabase** (painel da Supabase → Database → SSL Configuration → "Download certificate") e salve em `~/.sistrama/supabase-ca.crt` (se ainda não fez no deploy do Mural). É o que permite ao kit ter certeza de que está falando com o banco de verdade; sem o arquivo o kit **para antes de conectar** e explica. O kit também confere que a pasta `~/.sistrama` e o certificado são **da sua conta** e que a pasta **não dá permissão a mais ninguém**: se `ls -ld ~/.sistrama` não mostrar `drwx------`, rode `chmod 700 ~/.sistrama` (e `chmod 600 ~/.sistrama/supabase-ca.crt`).
1. **Escolha um horário calmo.** A ida do banco segura uma trava forte em **cerca de 29 tabelas** (as do login, dos arquivos e da atualização ao vivo, mais as 6 do Mural) normalmente por **menos de 1 segundo** (sem disputa): nesse instante o **login** e a **atualização ao vivo** ficam congelados. Se alguém estiver usando essas tabelas na mesma hora, a ida espera **até 1 segundo por trava pedida** e depois **desiste sozinha, sem mudar nada**, e o kit tenta de novo (até 3 vezes). Se aparecer `55P03` ou `40P01`, quer dizer só isso: **nada mudou**, é só rodar `./ida.sh` de novo. O Passo 0 avisa se o horário **não parece calmo**.
2. **Conferência (`./passo0.sh`)** — só olha, não muda nada. Confere que o 68º está inteiro, que as 14 funções e as 6 regras de leitura estão **todas** no estado de antes (ou todas no de depois: nada pela metade), e que o dono das tabelas do Mural é o mesmo das funções que as leem (a mesma conferência que a ida faz; senão a leitura por dentro do sistema quebraria). Mostra também **quem vai perder o quê**: quantas pessoas usam o Mural hoje porque **veem** o Planejamento de Produto (no 68º, quem vê o Planejamento já abre o Mural; depois da ida todas elas ficam sem acesso até recebê-lo), quantas têm a permissão antiga de aprovar troca, e se há pedidos de troca pendentes (e de quem). Se algo não bater, **para** e explica; nada é aplicado.
3. **Backup completo (`./backup.sh`)** — cópia inteira do banco antes de qualquer mudança, mais duas listas: as 6 regras de leitura de antes e **quem tinha a permissão antiga de aprovar troca** (arquivo `quem-tinha-aprovar-troca.txt`, na pasta do backup em `~/backup-deploy-mural-perm/`).
4. **Ida do banco (`./ida.sh`)** — 1 passo; antes de pedir o SIM o kit confere que o **site no ar na Cloudflare é o 68º** (se não for, **PARA antes de gravar**, sem mudar nada); então mostra o que faz e pede **SIM**. Depois confere o resultado.
5. **Site logo em seguida (`./portao-site.sh` → publicar → `./portao-site.sh --no-ar --versao <ID>`)** — monta o site numa cópia limpa (sem mexer na prévia 5190), só publica com a versão ativa = 68º, e depois de publicar confere que o site no ar entrega os arquivos novos.

**⚠️ O que as pessoas vão sentir (e por quê o site tem de vir logo depois do banco):**

- **Assim que a ida do banco termina, o Mural FECHA para todo mundo, menos para quem administra a loja (e o super admin).** Nenhuma pessoa perde nada guardado: vagas, adesivos, fotos, aparência e pedidos continuam no banco. Elas só deixam de **ver** e de **mexer** até receberem o acesso (veja "Depois do deploy: dar o acesso").
- **Entre a ida do banco e o site novo, quem estiver com o Mural aberto no site ANTIGO** vê o quadro **vazio** e recebe um aviso de **"sem permissão"** ao tentar mexer. **Isso tem efeito visível para as pessoas.** Por isso o kit manda fazer o site **logo em seguida** — e lembre que o portão do site só monta depois da ida (ele confere que o banco já está em POS-IDA), então essa janela inclui o tempo de montar o site: na medição do ensaio, cerca de **20 s** de `npm ci` + cerca de **2 min** de build, mais o `wrangler deploy` e a conferência, ou seja, de **2 a 4 minutos** com o Mural vazio para quem não administra a loja, no site antigo. **Banco antes do site** continua sendo a ordem certa: com o site novo e o banco antigo, o site novo fecharia o Mural na tela enquanto o banco ainda segue as chaves do Planejamento, e o acesso dado na tela nova não teria efeito.
- Quem **administra a loja** e o **super admin** não notam nada: passam em tudo.

### Depois do deploy: dar o acesso (passo a passo para quem administra a loja)

O Mural nasce **fechado**. Para cada pessoa (ou para cada papel) que deve usá-lo:

1. Entre no menu **Admin → Gerenciar Usuários**.
2. **Por pessoa:** na linha da pessoa, clique em **"Permissões"**. **Por papel** (vale para todos que têm aquele papel): na mesma tela, clique em **"Papéis"** e escolha o papel.
3. Abra o módulo **"Estilo & Engenharia"** e procure o item **"Mural"**.
4. Marque **"Leitor"** (é o **Ver** o Mural: sem ele a pessoa não vê nada, nem o que já podia antes).
5. Marque, na coluna **"Editor"**, só as opções que a pessoa deve ter (são interruptores; ligar uma opção liga sozinho o "Leitor"):
   - **"Mover card para outro lançamento"** — pedir a troca de lançamento de um card (e cancelar/confirmar o resultado).
   - **"Aprovar troca de lançamento"** — aprovar ou recusar os pedidos. **É uma opção separada da anterior**: uma pessoa pode ter só uma, só a outra, as duas ou nenhuma. Ter o Mural aberto **não** deixa pedir nem aprovar troca.
   - **"Vagas"**, **"Adesivos"**, **"Fotos de referência"**, **"Aparência"** — cada uma libera aquela parte do quadro. **Estas quatro exigem também que a pessoa possa editar o Planejamento ou o Desenvolvimento**; "Mover" e "Aprovar" não exigem.
   - O **"Editar"** da própria página "Mural" serve **só para Duplicar** (concluir a vaga de Repetição), e também exige editar o Planejamento ou o Desenvolvimento.
6. Clique em **Salvar**. A pessoa passa a ver o Mural na hora (ou ao recarregar a página).

**Atenção:** quem tinha a permissão **antiga** "Aprovar troca de lançamento" (a do Planejamento) **não aprova mais** depois da ida: a opção nova de mesmo nome começa **desligada para todos**. A lista de quem a tinha está no backup (`quem-tinha-aprovar-troca.txt`); o Passo 0 mostra quantas pessoas e papéis a têm. Se uma pessoa tem permissão **própria** e o papel dela diz outra coisa, **vale a da pessoa**.

### Como voltar atrás (`./volta.sh`)

Ordem fixa, retomável:

1. **Voltar o site** para o 68º: `npx wrangler rollback 928026a4-e63a-4204-b942-90d0337caee0 --name sistrama` (o `volta.sh` confere e espera).
2. **Banco:** `992000_down` (devolve as 14 funções ao texto **exato** do 68º e as 6 regras de leitura a "só a loja").

**Nenhum dado é apagado ou mudado na volta** (não há cópia de dados para guardar, nem confirmação para digitar: isso existia só na volta do 68º, por causa do tamanho dos adesivos). Entre o site voltar e o banco voltar existe uma janela curta com o Mural vazio — o `volta.sh` faz o banco logo em seguida.

**O que as pessoas vão sentir depois da volta:**

- O Mural **reabre** para quem **vê** o Planejamento de Produto (volta a valer a permissão do Planejamento, como no 68º): **abrir** o Mural volta a exigir só **ver** o Planejamento, e **mexer** nele volta a exigir **editar** o Planejamento (quem só vê, só vê).
- As permissões do Mural novo que foram dadas no site novo **ficam guardadas no banco, sem efeito**. Se alguém salvar as permissões de uma pessoa **ou de um papel** no site **antigo**, essas linhas somem para ela (ou para o papel), porque o site antigo não as conhece.
- **Quem tinha a permissão antiga de aprovar troca e teve as permissões salvas no site NOVO perdeu essa linha**: o Salvar do site novo a apaga tanto quando se salva uma **pessoa** quanto quando se salva um **papel** (no papel, perdem a linha todos os que a tinham por ele). Depois da volta, **ela não aprova mais** até quem administra a loja marcar de novo, no site antigo. A lista está no backup (`quem-tinha-aprovar-troca.txt`).
- Os `_down_drop` não existem para esta migration; o kit nunca apaga tabela.

---

## === PARTE TÉCNICA ===

### Ordem única de IDA

`992000` → **SITE** (banco ANTES do site). A migration é aplicada **fora de transação** (`psql -v ON_ERROR_STOP=1 -f`; o arquivo faz o próprio `BEGIN … COMMIT`), com `lock_timeout 1500ms` e `transaction_timeout 30s`; `55P03`/`40P01` = nada mudou, o kit repete (3×, espera 6 s). Qualquer outro erro (inclusive o `transaction_timeout`, que não é repetido pelo kit) = PARE e avisar: a transação inteira foi desfeita, nada foi gravado.

| Migration | Trava | Guarda (recusa se…) |
|---|---|---|
| `992000` | **HORÁRIO CALMO.** As 14 `CREATE OR REPLACE FUNCTION` só mexem no catálogo. O `ALTER POLICY` (6×) dispara o gancho do supautils = `ACCESS EXCLUSIVE` nas **23 tabelas** de auth/storage/realtime (no 1º `ALTER`) **e** na tabela do Mural alterada, **até o COMMIT**: por isso as 6 policies são o último bloco. Para esperar **antes** de prender o login, o bloco pede primeiro as tabelas do Mural que ainda têm `ALTER` a fazer (`LOCK TABLE`, `lock_timeout` próprio de 1 s). Sem disputa a janela é de milissegundos (**< 1 s**); com disputa, o pior caso é 1 s por trava pedida (29), limitado pelo `transaction_timeout` de 30 s. | wrapper ausente ou com md5 diferente do 68º (e do desta migration); `mural_vagas_plano` ≠ `a4d0f617…`; policy a mais, ausente ou de outro texto (**igualdade** de texto; nada de `LIKE`/filtro por `OR`); as 6 tabelas com donos diferentes, com `FORCE ROW LEVEL SECURITY`, ou função `DEFINER` de `public` que cita as 6 tabelas (qualquer nome), ou função de um dos 5 gatilhos do pedido, de outro dono; helpers de permissão/módulo ausentes |

**Estados:** `PRE-IDA` (14 wrappers e 6 policies em ANTES) → `POS-IDA` (14 e 6 em DEPOIS). Qualquer mistura = `INESPERADO` = PARE (a migration aceita estado misto só para **terminar**; o Passo 0 de ida não). A volta aceita estado misto e termina o resto.

### Comandos na pasta do kit

```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/mural/savepoints/deploy-mural-perm/kit"
./passo0.sh                                             # 1. só leitura; tem de terminar em VEREDITO ok, situacao=PRE-IDA
./backup.sh                                             # 2. só LÊ (sessão read-only) + pg_dump PG 17 (public + auth) + listas (policies, quem tinha a chave antiga)
./ida.sh                                                # 3. confere o site no ar = 68º ANTES do SIM; 1 passo, pede SIM; termina em POS-IDA; se PARAR, diz o que foi gravado
./portao-site.sh                                        # 4. cópia limpa ~/deploy-build/deploy-mural-perm (build, fontes do Mural, Worker < 2.950 KiB); exige POS-IDA
( cd ~/deploy-build/deploy-mural-perm && npx wrangler deploy )   # 5. publicar (COM liberação do dono) — anotar o Version ID novo
./portao-site.sh --no-ar --versao <Version ID novo>     # 6. confere o site no ar e grava site-no-ar-conferido.txt
./volta.sh                                              # volta de emergência (site primeiro; veja acima)
```

Pastas: backup em `~/backup-deploy-mural-perm`, cópia de build em `~/deploy-build/deploy-mural-perm` (as do 68º não são tocadas).

### O que o Passo 0 confere (`passo0.sql`, `BEGIN TRANSACTION READ ONLY`)

1. **Deploy anterior (68º), igual em PRE-IDA e em POS-IDA:** os md5 vivos das **22 funções do Mural que a 992000 não troca**, as contagens de objetos (`940000`: 4, `950000`: 18, `960000`: 5, `970000`: 5, `990000`: 3), `_auditoria_area` = `4d0254b7…`, `_auditoria_numjson_ok` = `af1eb242…` e a chave `690000` LIGADA (`_audit_exige_ator` = `fafd37b7…`, devolvendo `true`) → `RESULTADO base68 OK|PARE`. **Os 14 wrappers e as 6 policies NÃO entram aqui** (mudam na ida): só a seção 3 os confere.
2. **Dependências:** tabelas (`users`, `user_permissions`, `papel_permissoes`, `user_roles`, `modelos`, `audit_log` e as 6 do Mural) e funções (`user_can_view(text)`, `_seg_exige_pagina(text[])`, `_exige_modulos(text[])`, `get_user_tenant_id()`, `_perm_efetiva(uuid)`).
3. **Estado da 992000:** md5 de cada wrapper (ANTES | DEPOIS), e, para cada tabela do Mural, **exatamente 1** policy `<tabela>_sel`, `SELECT`, permissiva, para `{public}`, sem `WITH CHECK`, RLS ligada, com o `qual` (sem o `public.`) **igual** a `(tenant_id = get_user_tenant_id())` (ANTES) ou a `((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view('criacao_mural'::text) AS user_can_view))` (DEPOIS) → `m992000` ∈ `ANTES | DEPOIS | INESPERADO`, `ordem`, `situacao` ∈ `PRE-IDA | POS-IDA | INESPERADO`.
4. **Donos (`relowner` × `proowner`):** as 6 tabelas têm o **mesmo dono**; esse dono é o `proowner` de **toda** função `DEFINER` de `public` cujo corpo cita as 6 tabelas (qualquer nome, não só `mural*`) e da função de cada um dos 5 gatilhos do pedido; nenhuma tabela tem `relforcerowsecurity`. É o **mesmo predicado** da guarda (`$guarda$`) da ida: o Passo 0 nunca passa onde a ida recusaria. Qualquer diferença = **PARE** (a policy nova esconderia as linhas das funções que leem o Mural). Função do Mural que não é `DEFINER` a ida aceita: a conferência de **donos** não para por isso (só a lista em `funcoes_mural_sem_definer`); o Passo 0 estrito ainda para pelas outras conferências (função `mural*` desconhecida = `mural_extras`/INESPERADO; função conhecida que deixou de ser `DEFINER` muda o md5 e cai em `base68`). No modo `--volta` isto não impede a volta.
5. **Informativo (nunca PARA):** lojas, modelos, coleções, subcoleções, `audit_log`, linhas do Mural (modelos, coleções, subcoleções e `audit_log`: a ida **PARA** se diminuírem; as linhas do Mural: a ida só **AVISA**, porque as pessoas apagam adesivo e vaga no uso normal); pessoas ativas que não administram a loja, quantas veem/editam o Planejamento; quem tem a chave antiga de aprovar troca (pessoas e papéis) e quem já tem a chave nova; pedidos de troca pendentes e de quem; consultas ativas/longas, conexões e auditorias recentes (horário calmo).

Os md5 do `passo0.sql` vêm do cabeçalho `ACCEPTED-MD5` da migration e do `_down`. **Editou a migration? Regere os md5 do `passo0.sql`** — o `./repin.sh` confere nos dois sentidos (todo md5 de 32 hex dos arquivos da migration tem de estar no `passo0.sql`, ou no do 68º, e vice-versa) e recusa se divergir.

### Conexão com a produção: `verify-full` com o certificado da Supabase fixado

Fora do ensaio o kit conecta **só** com `PGSSLMODE=verify-full` e `PGSSLROOTCERT=$HOME/.sistrama/supabase-ca.crt` (criptografa **e** confere o certificado e o nome do servidor).

- Sem o arquivo (ausente, vazio, ilegível ou sem `BEGIN CERTIFICATE`) **todo script PARA** antes de abrir qualquer conexão. O kit não baixa nada sozinho.
- **Se o `verify-full` falhar** (o Passo 0, que só lê, descobre primeiro; ex.: o nome do host do pooler não casa com o certificado): `KIT_SSL=verify-ca ./passo0.sh` (e os outros do mesmo jeito) — continua conferindo o **mesmo** certificado fixado.
- **A URL nunca rebaixa o modo:** `sslmode=` presente e vazio, `require`, `prefer`, `allow` ou `disable` = recusada (PARE). `KIT_SSL` só aceita `verify-ca`.
- **Dono e pasta do certificado:** `~/.sistrama/supabase-ca.crt` e a pasta `~/.sistrama` têm de ser da conta que roda (`id -u`) e a pasta não pode ter permissão para grupo/outros (`chmod 700 ~/.sistrama`).
- `PGGSSENCMODE=disable` junto do TLS (no host e no container do `pg_dump`).
- **Ensaio local** (`--local-copia`, `127.0.0.1:54422`): nada disto vale; sem SSL.

### Se a ida PARAR no meio

Com 1 migration só há dois casos: **gravou inteira** (`BEGIN … COMMIT`) ou **não gravou nada** (qualquer erro, `55P03`/`40P01`, `transaction_timeout`, queda de conexão ou resposta diferente de `SIM` desfaz a transação). Ao parar, o `ida.sh` relê o estado real e diz qual dos dois. **Erro de SQL ou estado inesperado durante a ida = NADA foi gravado** (é uma transação só): não corrija no escuro, **não rode `./volta.sh`** e avise o coordenador (a correção só se testa na cópia e com nova liberação do dono). Se a falha for passageira (trava `55P03`/`40P01`, conexão que caiu), rode `./ida.sh` de novo. Se a migration **gravou** e o que parou foi uma conferência feita depois dela (o script diz "A IDA FOI GRAVADA, MAS UMA CONFERÊNCIA… PAROU"), **o site ANTIGO vê o Mural vazio** (veja acima): siga a mensagem logo acima desse aviso (conexão ou leitura que falhou: `./ida.sh` de novo, que reconhece o estado e mostra os próximos passos; contagem que diminuiu em modelos, coleções, subcoleções ou `audit_log`: não publique o site e avise o coordenador).

### Ensaio local (NUNCA em produção)

Qualquer script aceita `--local-copia <banco>`, onde o nome tem de casar `ensaio[a-z0-9_]*` (recusa `postgres`, que é a prévia 5190): conecta em `127.0.0.1:54422/<banco>` e usa o container `supabase_db_banco-local` para o `pg_dump`. Em ensaio, `ida.sh`/`volta.sh` aceitam `--sim` (confirma tudo sozinho). O `./ensaio.sh <banco>` roda a sequência inteira e grava `ENSAIO-SAIDA.txt`:

1. `passo0` → `VEREDITO ok`, `situacao=PRE-IDA`, e o retrato do banco (md5 dos 14 wrappers + `mural_vagas_plano`, `qual` das 6 policies) **igual às constantes do 68º** que estão dentro do `ensaio.sh` (não compara com o próprio banco);
2. `backup`;
3. **antes da ida, uma ida RECUSADA:** com o JSON falso do Cloudflare apontando para OUTRA versão (não o 68º), `ida --sim` tem de **PARAR sem gravar** (banco ainda `PRE-IDA`, retrato idêntico ao de antes); depois `ida --sim` (com o JSON falso do 68º a 100%: `KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso>`) → `POS-IDA` com o retrato **igual às constantes da 992000** (os 14 md5 de DEPOIS e o `qual` novo das 6 policies). Sem o JSON falso, a conferência do site na ida é **pulada** em ensaio, com uma linha dizendo isso;
4. `volta --sim` (com a conferência do site **simulada** por um JSON falso do Cloudflare com o 68º a 100%: `KIT_ENSAIO=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso>`; nenhum `wrangler`) → `PRE-IDA` e retrato **idêntico byte a byte** ao de antes da ida (inclusive o md5 do texto de todas as funções do Mural e o de todas as policies);
5. ida de novo (também com o JSON falso do 68º) → `POS-IDA` **idêntico** ao da 1ª.

O `ensaio.sh` só roda em banco `ensaio*`, só com o `pins.txt` gerado, e **não** exercita o portão do site (passo 5 de "Como montar a base de ensaio").

```bash
./passo0.sh --local-copia ensaiomuralperm
./ensaio.sh ensaiomuralperm            # roda tudo e grava ENSAIO-SAIDA.txt
```

### Como montar a base de ensaio LIMPA

Banco **separado** da prévia 5190 (`postgres`), no mesmo servidor local; o nome tem de começar por `ensaio`.

1. **Copiar a cópia local** (o banco `postgres` é a prévia 5190, está em uso e pode estar sendo testado por outros: **não** o use como `TEMPLATE`, o servidor recusa copiar um banco com conexões; o `pg_dump` não precisa de silêncio): `docker exec supabase_db_banco-local pg_dump -U supabase_admin -Fc postgres > base-full.dump` (fora do repositório; faça um **dump novo**); depois, como superusuário, `docker exec supabase_db_banco-local psql -U supabase_admin -d postgres -c "CREATE DATABASE ensaiomuralperm OWNER postgres"` — **com `OWNER postgres`**: sem isso o banco fica do `supabase_admin`, o `postgres` não tem `CREATE` no schema `public` dele e a ida/volta do kit falham com `permission denied for schema public` (se já criou sem o `OWNER`, corrija com `ALTER DATABASE ensaiomuralperm OWNER TO postgres`); por fim `docker exec -i supabase_db_banco-local pg_restore -U supabase_admin -d ensaiomuralperm < base-full.dump` (como `postgres` falha por `SET ROLE`/`ALTER OWNER`; **não** use `--no-owner`/`--no-acl`: a guarda de donos da ida compara `relowner` com `proowner`). Erros esperados: **2** — as FKs `ocs_etiqueta_itens_etiqueta_id_fkey` e `ocs_etiqueta_itens_oc_etiqueta_id_fkey` (linhas órfãs da cópia local; nada a ver com o Mural). Qualquer outro erro: refaça com um dump novo, não corrija à mão.
2. **Deixar o banco no estado do 68º (PRE-IDA).** A cópia local pode já ter a `992000` aplicada (a prévia usa o Mural novo). Rode `./passo0.sh --local-copia ensaiomuralperm`: se disser `situacao=POS-IDA`, **desfaça só ali** com o `_down`: `psql -X -v ON_ERROR_STOP=1 -f supabase/rollback/20261231992000_mural_permissao_propria_down.sql "postgresql://postgres:postgres@127.0.0.1:54422/ensaiomuralperm"` (é preparo da base de ensaio; o ensaio em si começa em PRE-IDA). As constantes do `ensaio.sh` independem do que o banco diz: se o preparo falhar, o 1º `confere` do ensaio mostra a diferença.
3. **Conferir** (só leitura, na base de ensaio): `mural_decidir_troca` com md5 `b5e5bb4f…` (o do 68º), as 6 policies com `qual` = `(tenant_id = get_user_tenant_id())`, `_auditoria_area` = `4d0254b7…`, `_auditoria_numjson_ok` = `af1eb242…`.
4. **Rodar o kit de um clone git** (a worktree costuma estar suja por outros agentes; se `git status` estiver **limpo** dá para rodar na própria worktree, como foi feito no ensaio do 69º — `git status --short` só podia mostrar arquivos de `savepoints/`): `git clone` da worktree, e no clone `./repin.sh`, commit local **só** do `pins.txt`, e então `./ensaio.sh ensaiomuralperm` (o `ENSAIO-SAIDA.txt` sai na pasta do kit do clone; copie-o para a worktree e commite junto do `pins.txt` final).
5. **Portão do site em MODO ENSAIO** (sem o `.env` real e sem `wrangler`; o banco `ensaio*` tem de estar em `POS-IDA`: ele fica assim ao fim do `ensaio.sh`): `KIT_ENSAIO=1 KIT_ENSAIO_ENV_ORIGEM=<um .env FALSO, permissão 600, só com VITE_SUPABASE_URL (a URL pública que está no lib-kit.sh) e uma chave publicável falsa> KIT_ENSAIO_PULA_DRYRUN=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json falso com o 68º a 100%> ./portao-site.sh --local-copia ensaiomuralperm` (as quatro na MESMA linha). Ele monta a cópia limpa, `npm ci`, build, as 6 fontes e o tamanho do Worker; **não** exercita o `.env` real, o `wrangler deploy --dry-run`, a busca de segredos no `dist/` nem a versão ativa de verdade: isso só roda no portão real do dia. No fim, `git worktree remove --force` na cópia de build.

### Antes de rodar de verdade (coordenador)

1. Reler o `handoff.md` (o 68º ainda é o que está no ar? O Version ID inteiro confere com o `lib-kit.sh`?).
2. Com a migration e o `_down` **finais e commitados**: `./repin.sh` num clone limpo tem de dizer "pins.txt já está atualizado". **Qualquer commit novo no site, em migration, rollback ou `passo0.sql` deixa o repin velho**: os scripts PARAM em `pins_ok` e nada é aplicado. Nesse caso: `./repin.sh`, commitar só o `pins.txt` e refazer o ensaio.
3. A **liberação explícita do dono** para ESTE deploy, no horário que ele marcar (horário **calmo**). URL do banco só em `~/.sistrama/producao-db-url`; certificado em `~/.sistrama/supabase-ca.crt`; pasta `~/.sistrama` com `drwx------`.
4. O primeiro `./passo0.sh` real é o que confirma, contra a produção de verdade, os md5 das 22 funções do Mural, os 14 wrappers (ANTES), as 6 policies (ANTES) e os donos/FORCE RLS. **Nenhuma ida antes disso.** Se PARE: nada foi aplicado; avisar o coordenador (não improvisar).
5. Erro **antes** de gravar (inclusive erro de SQL ou estado inesperado na ida: é uma transação só, então nada foi gravado) = parar, explicar e avisar o coordenador; **não** rode `./volta.sh`. Erro **depois** de gravar (o script diz que a ida foi gravada e uma conferência parou) = leia a mensagem: falha de conexão ou de leitura, `./ida.sh` de novo; contagem que diminuiu em modelos, coleções, subcoleções ou `audit_log`, ou estado diferente do esperado, não publique o site e avise o coordenador. O `./volta.sh` só entra se o coordenador mandar desfazer; correção só testada na cópia e com nova liberação.

### Limitações conhecidas

- **O "Mural vazio" no site antigo** entre a ida do banco e o site novo é real e visível (veja "Para o dono"). O `portao-site.sh` exige `POS-IDA` antes de montar o site, então a janela inclui `npm ci` (cerca de 20 s) + build (cerca de 2 min) + `wrangler deploy` + conferência: de **2 a 4 minutos** de Mural vazio para quem não administra a loja (medido no ensaio). Alternativa de projeto, **não adotada**: deixar o portão montar o site em PRE-IDA (só o `--no-ar` e o `wrangler deploy` depois da ida).
- **LIFO:** com a `992000` viva, os `_down` das `940000`, `950000`, `960000`, `970000` e `990000` **recusam** (fixam o md5 dos wrappers que esta migration troca). Desfaça **esta** primeiro; o kit só desfaz a `992000`.
- **Volta devolve o texto do 68º, não as linhas de permissão:** as linhas `criacao_mural*` ficam sem efeito, e a linha antiga de aprovar troca que o Salvar do site novo apagou (de pessoa **ou de papel**) **não** volta (é por isso que o backup guarda a lista).
- O **portão do site** de verdade lê o `.env` do projeto principal, na hora do deploy; o ensaio o roda em modo ensaio (passo 5 acima), então o que só o portão real confere fica para o dia.
- **O ensaio não prova o que só a produção tem:** os dados e o dono real das tabelas da produção (é o que o 1º `./passo0.sh` real confere: md5 das 22 funções, dos 14 wrappers, as 6 policies, donos/FORCE RLS), o `.env` real, o `wrangler deploy --dry-run`, a versão ativa de verdade no Cloudflare e o TLS `verify-full`.
