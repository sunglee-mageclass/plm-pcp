# DEPLOY PÓS-F (72º) — Kit de Deploy: requisito "Ajustes resolvidos" no kanban + SLA por etapa no Exportar

Parte do **71º no ar** (Deploy F): Version ID `89071090-b3bd-4d7f-9a82-ecdbb153c47c` (= a **volta do site**), base de código `a30b8b75`.
Branch `pos-f/integra`. Molde: o kit do 71º (`savepoints/deploy-f/kit/`) — mesma conexão segura com a produção (`verify-full`, certificado
fixado em `~/.sistrama/supabase-ca.crt`, URL só de `~/.sistrama/producao-db-url`, senha por arquivo temporário; **recusa `/tmp/dburl.txt`**),
mesmos pins, backup, portão do site e ensaio. Este kit só vale para o banco que está **exatamente no 71º**.

## O que entra neste deploy
- **Banco (2 migrations, nesta ordem única: 999940 → 999950 → SITE; não há "chave" depois do site):**
  - **999940** — o kanban ganha o requisito **"Ajustes resolvidos"** (a condição `ajustes_prova_resolvidos`: o card só passa se não houver nenhum ajuste de prova em aberto).
    Redefine 2 funções (`_avaliar_condicoes_kanban_core`, `_corvo_mapa_permissao`) e cria **4 gatilhos** em `modelo_prova_comentarios` (3 para o kanban automático reavaliar o card
    quando alguém comenta/resolve/reabre/exclui um ajuste, 1 para a Auditoria registrar autor e hora). Nenhuma tabela nem coluna muda.
  - **999950** — a RPC do **SLA por etapa** do Exportar (`exportar_sla_etapas()` + `_exportar_sla_etapas_core()`): 2 funções NOVAS, só leitura dos mesmos números do Dashboard de Leadtime.
- **Só no site (não mexem no banco):** o nível "SLA por etapa" e o de Tecido por variante/mês no Exportar, a prévia do Exportar por nível, a tela do requisito na Config da Loja,
  os placeholders mais claros e os demais ajustes que já estão no código do pós-F.
- Nenhum card muda de coluna por causa das migrations (o Passo 0 PARA se alguma loja já tiver o requisito; o ensaio prova que a contagem de cards por coluna não muda).

## Para o dono — o que vai acontecer (em palavras simples)
1. **Qualquer horário serve; um horário calmo é só um cuidado extra.** A 1ª mudança do banco segura, por uma fração de segundo (~0,1 s), uma trava só na tabela
   de comentários de ajustes da prova (a leitura continua; quem estiver comentando um ajuste naquele instante espera um instante). **Não** mexe em login, envio de arquivo nem na atualização
   ao vivo. Se a trava estiver ocupada, a mudança **desiste sozinha sem estragar nada** e o kit tenta de novo (até 3 vezes).
2. **O Claude roda, na ordem:** `./passo0.sh` (só leitura: confere se o banco está como esperado; se qualquer coisa divergir, PARA e explica) →
   `./backup.sh` → `./ida.sh` (grava as 2 mudanças no banco, poucos segundos) → `./portao-site.sh` (monta o site novo numa cópia limpa, confere que nenhum segredo
   foi parar no site e que a API de produção **já conhece** a função do SLA) → publicar o site → `./portao-site.sh --no-ar`.
3. **Janela entre a ida e o site: sem efeito visível.** O site de hoje (71º) segue funcionando com o banco novo: as duas mudanças só **acrescentam**; ninguém chama a função
   do SLA antes do site novo, e nenhuma loja tem o requisito configurado. Mesmo assim o site vai **logo depois** da ida.
4. **⚠️ DEPOIS do site novo: todo mundo recarrega a página** (Cmd+Shift+R). Quem ficar com a tela antiga aberta continua com o código antigo (sem o nível "SLA por etapa" e sem o requisito).
5. **O que as pessoas vão notar:** no Exportar, o nível novo "SLA por etapa" (para quem tem a permissão de exportar); na Config da Loja, a coluna do kanban/Explosão passa a poder
   exigir "Ajustes resolvidos". **Ninguém é afetado** enquanto nenhuma loja ligar esse requisito. Quem ligar numa coluna com o kanban automático vê, na prévia do recálculo, os cards com ajuste aberto recuarem.
6. **Conferências no site novo — em PRODUÇÃO são SÓ VISUAIS:** abrir o Exportar e ver o nível "SLA por etapa" listado (e, se quiser, baixar: é só leitura); abrir a Config da Loja
   e ver o requisito "Ajustes resolvidos" na lista. **Nunca ligue o requisito numa loja real só para testar** (é o que impede a volta simples, ver abaixo).
7. **Decisão do dono sobre quem vê o SLA (já tomada, A):** o portão do nível é só a permissão de exportar; quem exporta já recebe os dias por etapa no nível "Movimentações".

### Como voltar atrás (`./volta.sh`)
Volta na ordem inversa e **nenhum dado se perde**: (1) o **site** volta ao 71º (`89071090…`) — o kit mostra o comando `npx wrangler rollback 89071090-b3bd-4d7f-9a82-ecdbb153c47c --name sistrama`
(ou o painel da Cloudflare), confere a versão ativa e **só depois** mexe no banco; (2) `999950_down` (apaga as 2 funções do SLA) → `999940_down` (devolve o texto das 2 funções redefinidas).
A volta deixa o banco **NEUTRO** (`VOLTOU`): os **4 gatilhos ficam** (só fazem a fila do kanban reavaliar um card a mais e a Auditoria seguir gravando); nada é apagado.
**⚠️ A volta PARA, sem tocar em nada, se alguma loja já usa o requisito "Ajustes resolvidos"** (o kit conta antes de mexer em QUALQUER coisa, site incluso, e lista as lojas). Motivo: sem a
chave no mapa de permissão a coluna que a exige travaria TODO card dessa loja e o kanban automático faria os cards recuarem em massa. Saídas (decisão do coordenador com o dono):
**(a)** com o site NOVO ainda no ar, tirar o requisito na Config da Loja dessa(s) loja(s) e rodar `./volta.sh` de novo; **(b)** deixar a 999940 **viva** (o site 71º funciona com ela) e voltar só o que o
coordenador decidir à mão. **Depois que o site voltar ao 71º não dá mais para tirar o requisito pela tela** (o editor do 71º não desenha a chave e a preserva ao salvar): aí vale a (b).
O kit **nunca** usa o override `app.confirmo_volta_ajustes_prova` nem o `_down_drop` (que apaga os 4 gatilhos e trava login/arquivos até o COMMIT: faxina opcional, fora do kit).
**Depois de uma volta**, `./ida.sh` recusa ir de novo por cima: é decisão do coordenador; se ele mandar, `./ida.sh --re-ida` (pede a palavra `RE-IDA` e um backup novo).

### O que fazer uma vez antes do dia
Nada novo: o certificado e o arquivo da URL de produção são os do 71º. Confira só que o `handoff.md` ainda diz que o 71º (`89071090…`) é o que está no ar; se outra publicação entrou antes, o kit
**PARA** (o Passo 0 e o portão conferem a versão ativa) e é preciso refazer os pins e o ensaio.

## === PARTE TÉCNICA ===

### Ordem única e trava de cada passo (medida no ensaio, sem disputa — `travas.txt`)
| Passo | Migration | Trava forte de tabela até o COMMIT | Tempo |
|---|---|---|---|
| 1 | **999940** requisito "Ajustes resolvidos": 2 `CREATE OR REPLACE` + 4 `CREATE TRIGGER` | **SHARE ROW EXCLUSIVE** só em `public.modelo_prova_comentarios` (nada em auth/storage/realtime) | ~0,06 s |
| 2 | **999950** RPC do SLA por etapa: 2 funções novas + ACL + `NOTIFY pgrst` | nenhuma (só catálogo) | ~0,05 s |
| SITE | `./portao-site.sh` → `wrangler deploy` (com liberação do dono) → `./portao-site.sh --no-ar --versao <ID>` | — | ~2 min |

`lock_timeout` de 1500 ms; com disputa a migration desiste sem gravar e o `aplica_sql` repete 3× (55P03/40P01; 6 s entre tentativas só em produção; no ensaio o passo 3b prova isso com outra sessão
segurando `modelo_prova_comentarios`, e o passo 3 solta a trava por **evento** — assim que a 2ª tentativa começa — para provar que a repetição passa).

### Posições na cadeia (`estados.tsv`: 35 objetos de catálogo × 5 posições, 4 retratos distintos)
**0** = 71º (PRE-IDA) · **1** = a 999940 viva e a 999950 ausente (MEIO-IDA) · **2** = banco pronto (POS-IDA) · **3** = volta no meio (**ALIAS da 1**: o retrato é idêntico, porque o
`999950_down` apaga as 2 funções; o `passo0.sql` nunca devolve a 3) · **4** = volta inteira só com `_down` (VOLTOU = **NEUTRO**).
No MEIO-IDA quem diz o **sentido** é o arquivo de andamento: `ida-em-andamento.txt` → ida; `volta-em-andamento.txt` → volta (a ida RECUSA); nenhum dos dois = ida interrompida normal (a `./ida.sh` continua; a
`./volta.sh` também é sempre segura). 9 chaves mudam entre as posições; 26 são fixas (as da tabela `modelo_prova_comentarios` e as 6 funções do Dashboard/`_exportar_exige`/`fn_audit`).
Linha `cnt posf` do retrato = `<4 gatilhos da frente>/<2 funções da 999950>`: `0/0` (71º) · `4/0` · `4/2` (POS-IDA) · `4/0` (NEUTRO).
**NEUTRO ≠ 71º** em exatamente 5 linhas: os 4 gatilhos (`trg modelo_prova_comentarios …`) e `cnt posf`. Só o `_down_drop` os apagaria e o kit **nunca** o roda.
**Regerar** (migration/`_down`/`retrato.sql` mudou): numa base de ensaio em PRE-IDA, `./gerar-estados.sh --local-copia ensaio<x> --gerar` → `./monta-passo0.sh` → `./repin.sh`.
O `repin.sh` recusa se o `estados.tsv` saiu de arquivos diferentes (`estados-fontes.txt`).

### Volta (LIFO) e retomada
`SITE → 999950_down → 999940_down`. Retomável: `volta.sh` relê a posição; plano = só as migrations ainda vivas, em LIFO; guarda o andamento em `<backup>/volta-em-andamento.txt`.
**Antes de tudo** (site incluso) a volta conta as lojas que citam `ajustes_prova_resolvidos` em `kanban_requisitos`, `revenda_kanban_requisitos`, `kanban_requisitos_excecoes` ou
`explosao_requisitos` (o mesmo teste do `_down`): ≥ 1 = PARE com a lista; contagem ilegível = PARE.

### O que o Passo 0 confere (`passo0.sql`, montado por `./monta-passo0.sh`; sempre `BEGIN TRANSACTION READ ONLY`; acumula os motivos de PARE)
1. **Posição na cadeia** e o **71º inteiro** (`base71`: 266 objetos = estados do 70º e do 71º sem as chaves que o pós-F muda; qualquer falha = PARE).
2. **As 2 funções redefinidas** (md5 ANTES em PRE-IDA / DEPOIS em POS-IDA): `_avaliar_condicoes_kanban_core(uuid,uuid[])` `bd6b4dcc…` → `4cec046d…`; `_corvo_mapa_permissao()` `e898ff8e…` → `9d11060e…`.
   As 2 NOVAS: `_exportar_sla_etapas_core()` `a4a8bd1b…` e `exportar_sla_etapas()` `282d01c5…` (ausentes antes). `OUTRO` = PARE.
3. **10 funções de que o pós-F depende** (exatamente 10 linhas `chamada_`): 6 com md5 fixado (`fn_audit` `2b907aa7…`, `_dashboard_leadtime_core` `520312bb…`, `_dashboard_leadtime_itens_core` `2f563c9f…`,
   `dashboard_leadtime` `47bef54f…`, `dashboard_leadtime_itens` `b30fe5ac…`, `_exportar_exige` `b67f190f…`) = PARE se mudou; 4 só pela existência (`fn_kanban_fila_por_modelo`, `_kanban_enfileirar`, `_kanban_cond_na_comprado`, `prova_resolver`).
4. **Lojas com o requisito** (`lojas_ajustes_prova`): PARE em PRE-IDA/VOLTOU se ≥ 1 (a ida criaria um estado que a volta simples não desfaz); só AVISO em MEIO-IDA/POS-IDA. **Gatilhos "outros"** em
   `modelo_prova_comentarios` = 1 (`trg_colab_bump`); gatilho com o nome da frente mas OUTRA forma ou desligado = a 999940 recusa.
5. **Segurança** (`seguranca_pos_ida`, em POS-IDA): nenhuma das 2 funções do SLA executável por `anon`; `core` só `service_role`, `wrapper` `authenticated` + `service_role` (ACL `core=001,wrap=011`); os 4 gatilhos ligados (`4/4`);
   a lista de funções executáveis pelo `anon` igual à de antes da ida (`anon-exec-antes.txt`, do `backup.sh`); 0 tabelas de `public` sem RLS. Falhou depois da ida = **NÃO publique o site**; o coordenador decide a volta.
6. **Contagens informativas**: lojas, modelos, `modelo_prova_comentarios`, `kanban_recalculo_fila`, `audit_log`. A **ida** confere ainda, antes e depois, o catálogo (só os objetos da cadeia mudaram) e
   a contagem de **cards por coluna** (`status_desenvolvimento/planejamento/etapa_pl`): no ensaio qualquer diferença = erro; em produção = AVISO com os números (o uso real pode mexer em cards durante a ida).

### Anti-forja da saída do Passo 0
Mesmas 3 camadas do 71º: o SQL limpa todo texto livre (nome de loja etc.); o `passo0.sh` recusa chave `RESULTADO` repetida, `situacao/posicao/direcao/m<chave>` vinda do SQL e exige exatamente 10 linhas `chamada_`;
os leitores só aceitam `RESULTADO ` na coluna 0. O ensaio (1c) planta um nome de loja com quebra de linha + 7 linhas forjadas no shell: todas dão PARE.

### Portão do site (`./portao-site.sh`, 8 passos) e `--no-ar`
1. Passo 0 inteiro em POS-IDA (inclui a segurança pós-ida) · 2. `.env` do projeto principal (só confere URL de produção) · 3. **PROVA DA RPC**: `POST /rest/v1/rpc/exportar_sla_etapas` com a chave anon pública:
**401/403 com código `42501`** = a função está no cache da API e o anon não executa = OK; **404 `PGRST202`** = a API não recarregou o esquema = repete (5 tentativas, 3 s) e então **PARE** (o coordenador
roda `NOTIFY pgrst, 'reload schema'`); **200** = o anon executou = falha de SEGURANÇA = PARE; qualquer outra resposta = PARE; grava `rpc-provada.txt` · 4. cópia limpa no `SITE_REF` (git worktree detached) ·
5. build limpo **com o `.env` certo antes do build** + varredura de segredo no `dist` por **lista branca** · 6. tamanho do Worker (limite 2950 KiB gzip) · 7. `wrangler deploy --dry-run` · 8. a versão ATIVA tem de ser a do 71º.
Depois do `wrangler deploy` (**só com liberação do dono para este deploy**): `./portao-site.sh --no-ar --versao <ID novo>` confere que o ID ativo é o informado e ≠ 71º, que o HTML servido só pede `/assets/`
que existem na cópia do build, e grava `site-no-ar-conferido.txt`.
**`SITE_REF` = `68c457e1`**, não o HEAD do kit: é o último commit que mexe no site (`git log` sobre os caminhos de site); os commits depois dele (`4249e320` e os do kit) só mexem em docs e no kit, e
`git diff 4249e320 68c457e1` sobre os caminhos de site é vazio (a árvore do site é a mesma).

### Comandos (na pasta do kit)
`./passo0.sh` (só leitura) · `./backup.sh` · `./ida.sh [--re-ida] [--aceito-sem-dump] [--so-passo0]` · `./portao-site.sh` · `npx wrangler deploy` (na cópia do portão; **liberação do dono**) ·
`./portao-site.sh --no-ar --versao <ID>` · `./volta.sh [--site-voltou-no-painel]` · `./repin.sh [--check]`. Só ensaio: `./clonar-ensaio.sh`, `./rest-ensaio.sh`, `./gerar-estados.sh`, `./ensaio.sh ensaio<algo>`.
Na ida o kit pede a palavra `SIM` (e `RE-IDA` na re-ida); na volta, `VOLTA`.

### Ensaio local (NUNCA em produção) — saída em `ENSAIO-SAIDA.txt`
Base descartável **só para o ensaio**, nome `ensaio<algo>` (regex `^ensaio[a-z0-9_]*$`; recusa `postgres`, a prévia 5190):
1. `./clonar-ensaio.sh ensaio_posf` — `pg_dump` da base `postgres` (**só leitura**) → `CREATE DATABASE` → `pg_restore` com uma lista (`-L`) que **deixa de fora as 4 entradas TRIGGER** da 999940 (a prévia já tem as 2 migrations aplicadas e só o
   `_down_drop` apagaria esses gatilhos; o kit nunca o roda) → `gerar-estados.sh --preparar` (volta LIFO só com `_down`): a base fica no **71º de verdade**. `--apagar` remove só a base do ensaio.
2. `./ensaio.sh ensaio_posf` — sobe um **PostgREST próprio** (`rest-ensaio.sh`; container `posf-rest-<db>`, porta 54398, lê SÓ a base do ensaio) e roda os passos: **1** Passo 0 (+1b controles negativos, 1c anti-forja) ·
   **2** backup · **3a** ida com o site ≠ 71º → PARE · **3b** contenção (outra sessão segura `modelo_prova_comentarios`: 55P03 nas 3 tentativas, nada muda) · **3** ida (a trava solta quando a 2ª tentativa começa: ela passa) ·
   **4** conferências (md5 DEPOIS, gatilhos, ACL, Dashboard igual, cards iguais) + **4b** negativos em POS-IDA · **5** API de verdade (NOTIFY pgrst: `PGRST202` → `42501` anon → **200** usuário que exporta → recusado quem não exporta; o 200 do anon, ramo de segurança da prova, usa uma função de teste executável por anon, porque o wrapper recusa o anon mesmo com concessão) ·
   **6** portão do site em modo ensaio (cópia limpa, build, varredura de segredo com vazamentos plantados, `--no-ar`) · **7** volta com loja usando o requisito (nas 4 colunas) = PARE sem tocar em nada; depois a volta de verdade ·
   **8** ida sem `--re-ida` recusada · **9** RE-ida = retrato idêntico ao da 1ª ida · **10** sentido no MEIO (ida interrompida continua; volta interrompida termina; re-ida interrompida continua) ·
   **11** volta → ida de novo → POS-IDA idêntico. Cada controle negativo é desfeito e o catálogo tem de voltar idêntico. O ensaio recusa rodar com o kit/fontes alterados e não commitados.
   - **Dados de loja plantados** (requisito, nome forjado) são guardados numa tabela auxiliar do **próprio clone** (`ensaio_aux`) e restaurados por `UPDATE … FROM` com conferência no SQL; o valor original nunca passa pelo shell nem é interpolado em SQL.
   - **O `ENSAIO-SAIDA.txt` é versionado**: o ensaio não imprime corpo de resposta da API (só o código HTTP e o código de erro) e mascara a lista de lojas (inclusive nos despejos de falha). A saída é escrita em área temporária e **só
     entra no kit depois de uma guarda anti-vazamento passar E o ensaio terminar com 0** (nome de loja, UUID fora dos 2 Version IDs do cabeçalho, JWT, URL de banco com senha, chave nova do Supabase). Consulta que falha,
     Python com erro, varredura reprovada, ensaio com falha ou script interrompido = nada entra no kit (a cópia vai para `$TMPDIR`); o `ENSAIO-SAIDA.txt` antigo é apagado antes de começar.
   - Nenhum teste fica atrás de `| cut`/`| head`/`| tee`: os subshells gravam em arquivo e o status é conferido (o grupo roda com `pipefail` desligado de propósito, por causa dos `grep` de relatório).
3. Ao fim: `./rest-ensaio.sh ensaio_posf --parar`, `./clonar-ensaio.sh ensaio_posf --apagar` e `git worktree remove --force` na cópia de build do ensaio.

### O que só a produção prova (fica para o dia do deploy)
`.env` real e a busca de segredos no `dist/` com os segredos reais; `wrangler deploy --dry-run`; a versão ativa de verdade (Version IDs reais); o TLS `verify-full`; a disputa real das travas em horário de uso;
**a prova da RPC contra a API de produção** (Kong/PostgREST reais: no ensaio é um PostgREST direto, sem o prefixo `/rest/v1`, e o "200" de um usuário que exporta só se prova ali e pelo dono no site; em produção a prova do portão
é o `42501` do anon); os md5 reais das funções (a cópia local e a produção podem divergir em comentário).

### Limitações conhecidas
- O `pg_restore` do ensaio dá 6 erros de FK (dados órfãos da cópia local) e o clone nasce **sem** os 4 gatilhos da 999940 (filtrados do restore); por isso o NEUTRO do ensaio difere do 71º nas 5 linhas descritas acima.
- O kit **não** tem volta parcial (devolver só a 999950 ou só a 999940 por opção): a volta é inteira ou PARA com a explicação; também não repete o teste do "freio" dos obrigatórios (994000 → 999600) do 71º nem a faxina com `_down_drop`.
- Os rótulos do `ENSAIO-SAIDA.txt` mostram o HEAD ensaiado; commits depois dele só podem mexer no próprio `ENSAIO-SAIDA.txt` e no relatório.
- A "concorrência de 2 sessões" foi lida como **contenção de trava** (passos 3b e 3); não há teste de duas pessoas editando o mesmo ajuste ao mesmo tempo (isso é do Debugger).
