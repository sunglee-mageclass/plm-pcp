# DEPLOY F (71º) — Kit de Deploy: CQ dentro do PCP + trava das etapas anteriores

Parte do **70º no ar** (Deploy E): Version ID `1996f72a-c874-42cc-8ea2-593a6df6767d` (= a **volta do site**), base de código `e658713f`.
Branch `deploy-f/integra`. Molde: o kit do 70º (`savepoints/deploy-e/kit/`) — mesma conexão segura com a produção (`verify-full`, certificado
fixado em `~/.sistrama/supabase-ca.crt`, URL só de `~/.sistrama/producao-db-url`, senha por arquivo temporário; **recusa `/tmp/dburl.txt`**),
mesmos pins, backup, portão do site e ensaio. Este kit só vale para o banco que está **exatamente no 70º**.

## O que entra neste deploy
- **CQ dentro do PCP** (`/pcp/cq`): config por loja, tabela `producao_cq_pcp`, salvar/reabrir, auditoria das medidas e rebaixa quando a Expedição é desfeita.
- **Trava das etapas anteriores** (calça Elara): recebimento CONFIRMADO trava Serviços até a costura + Explosão, até desconfirmar.
- Quatro migrations, nesta ordem única: **999900 → 999910 → 999920 → 999930 → SITE**. Não há "chave" depois do site.
- **999500** (guardas do kanban) é a única exceção: está **pinada** em `pins.txt` (sha256 selado) e **não roda** neste kit.

## Para o dono — o que vai acontecer (em palavras simples)
1. **Escolha um horário calmo** (pouca gente usando). A primeira mudança do banco segura, por uma fração de segundo, uma trava que congela login,
   envio de arquivo e atualização ao vivo. Sem ninguém usando, é menos de meio segundo. Com gente usando, a mudança pode esperar de 1,5 a 3 segundos
   e, se não der, **desiste sozinha sem estragar nada** — o kit tenta de novo (até 3 vezes).
2. **O Claude roda, na ordem:** `./passo0.sh` (só leitura: confere se o banco está como esperado; se qualquer coisa divergir, PARA e explica) →
   `./backup.sh` → `./ida.sh` (grava as 4 mudanças no banco, uns 20 segundos) → `./portao-site.sh` (monta o site novo numa cópia limpa, confere que
   nenhum segredo foi parar no site e que a tela do CQ do PCP enxerga a tabela nova) → publicar o site → `./portao-site.sh --no-ar`.
3. **⚠️ JANELA CURTA entre a ida e o site.** A última mudança do banco (999930) **liga a trava das etapas anteriores já no banco**. O site de hoje (70º)
   ainda não sabe lidar com ela: quem estiver no painel do Desenvolvimento nesse intervalo pode receber uma recusa "crua" ao salvar. Por isso a ida
   e o site vão **um logo depois do outro** (o Claude não para entre os dois) e, de preferência, em horário em que ninguém esteja mexendo ali.
4. **⚠️ DEPOIS do site novo: todo mundo recarrega a página** (Cmd+Shift+R), de todas as pessoas com o sistema aberto. Quem ficar com a tela antiga
   aberta continua com o código antigo e esbarra na trava sem a mensagem explicativa. O `./ida.sh` mostra esse aviso na tela.
5. **O que o kit mostra para você decidir:** a contagem informativa da trava (`exp_trava_passo0`: quantos modelos já estão com recebimento
   confirmado e vão ficar com as etapas anteriores travadas). **Ela nunca para o kit**; é só para você saber quem vai notar.
6. **Conferências no site novo — em PRODUÇÃO são SÓ VISUAIS.** Abrir `/pcp/cq` e ver a tela carregar (sem "relationship not found"); abrir um produto com
   recebimento **confirmado** e ver a tela **travada** (Serviços e Explosão) com o aviso; se alguém **já** salvou um CQ do PCP no ar, abrir a Auditoria e ver que as medidas dele aparecem (a tabela `producao_cq_pcp` nasce
   VAZIA na 999900: **sem CQ salvo por um usuário não há o que ver, e isso é normal; nunca crie um só para testar**).
   **⚠️ NUNCA, em produção, desconfirmar um produto, nem salvar ou reabrir o CQ do PCP em produto real.** Motivo: **desconfirmar sobrescreve a grade real,
   tira o "Lançado" e mexe na Integração** (é uma ação de verdade, não um teste); salvar/reabrir CQ do PCP também grava dado real da loja. Esses fluxos
   (desconfirmar destrava as etapas; salvar e reabrir) **já foram provados na prévia e pelo Debugger**; no ar a conferência é só olhar.
7. **Pergunta ao dono (MENOR 3 da revisão, não bloqueia):** o histórico do modelo (`historico_modelo`) mostra as medidas do CQ do PCP a quem não tem a
   página? **A = sim** (igual à Expedição/Oficina; é como está) ou **B = esconder** (exige migration nova, fica para depois).

### Como voltar atrás (`./volta.sh`)
Volta na ordem inversa e **nenhum dado se perde**: (1) o **site** volta ao 70º (`1996f72a…`) — o kit mostra o comando `npx wrangler rollback 1996f72a… --name sistrama` (ou o painel da Cloudflare), confere a
versão ativa e **só depois** mexe no banco (`--site-voltou-no-painel` se o site já voltou); se o site novo nem chegou a ser publicado, já está no 70º e segue; (2) `999930_down → 999920_down → 999910_down → 999900_down`.
A volta deixa o banco **NEUTRO** (`VOLTOU`): a tabela e as funções do F **ficam**, mas os gatilhos viram "passa-direto" (a trava das etapas anteriores
desliga e o CQ do PCP deixa de rebaixar). Os dados da tabela `producao_cq_pcp` e a config `cq_pcp_pp` não são apagados.
**Voltar para ANTES do 70º** (o `./volta.sh` do kit do 70º) **só roda pela worktree `deploy-e`** (`.claude/worktrees/deploy-e/savepoints/deploy-e/kit/`); esta worktree (`deploy-f`) não serve para isso (e
nunca rode o `./repin.sh` do kit do 70º daqui). **NÃO apague a worktree `deploy-e` até o 71º estar conferido no ar.** Com o 71º no ar, o Passo 0 **do 70º** dá `INESPERADO` — **isso é esperado**
(o banco já está à frente da cadeia do 70º), não é defeito.
**Depois de uma volta**, `./ida.sh` recusa ir de novo por cima: é decisão do coordenador; se ele mandar, `./ida.sh --re-ida` (pede a palavra `RE-IDA` e um
backup novo). O kit **nunca** roda os `_down_drop` (faxina; ordem provada no ensaio).

## === PARTE TÉCNICA ===

### Ordem única e trava de cada passo (medida no ensaio, sem disputa — `travas.txt`)
| Passo | Migration | Trava forte de tabela até o COMMIT | Tempo |
|---|---|---|---|
| 1 | **999900** CQ do PCP: config + tabela + RPCs + `NOTIFY pgrst` | **ACCESS EXCLUSIVE** em `producao_cq_pcp` (nova), `tenant_config` e 23 tabelas de `auth`/`storage`/`realtime` (publicação de Realtime) | 0,27 s |
| 2 | **999910** Auditoria mostra as medidas (`_auditoria_numjson_ok`) | nenhuma | 0,51 s |
| 3 | **999920** Expedição desfeita rebaixa o CQ do PCP (gatilhos) | SHARE ROW EXCLUSIVE em `cad`, `controle_qualidade`, `producao_terceirizados` | 0,29 s |
| 4 | **999930** recebimento confirmado trava as etapas anteriores (gatilhos) | SHARE ROW EXCLUSIVE em `modelo_etiquetas`, `modelos`, `producao_terceirizados` | 0,51 s |
| SITE | `./portao-site.sh` → `wrangler deploy` (com liberação do dono) → `./portao-site.sh --no-ar --versao <ID>` | — | ~2 min |

Só a **999900** pega a trava que bloqueia até leitura (e em 23 tabelas de login/arquivos/ao vivo): **horário calmo obrigatório**. Com disputa, a
migration desiste (`lock_timeout`) sem gravar nada e o `aplica_sql` repete 3× (55P03/40P01; 6 s entre tentativas só em produção).

### Posições na cadeia (`estados.tsv`: 68 objetos de catálogo × 9 posições)
**0** = 70º (PRE-IDA) · **1..3** = ida no meio (MEIO-IDA; n = as n primeiras aplicadas) · **4** = banco pronto (POS-IDA) · **5..7** = volta no meio
(VOLTANDO) · **8** = volta inteira só com `_down` (VOLTOU = NEUTRO). As posições 5..7 também são alcançadas por uma **re-ida** por cima do NEUTRO; o
**sentido** vem de `ida-em-andamento.txt` / `volta-em-andamento.txt` (sem nenhum dos dois = sentido DESCONHECIDO = PARE; `./volta.sh` é sempre seguro).
Os 9 retratos são distintos (o `gerar-estados.sh` recusa se dois forem iguais, e confere re-ida == volta e fim == começo). Contagens do retrato
(`cnt frente_cq_pcp` = linhas CQ PCP; `cnt exp_trava` = trava): `0/0/0/0/0/0` e `0/0` no 70º; `4/6/9/4/1/1` e `9/4` no POS-IDA.
**Regerar** (migration/`_down`/`retrato.sql` mudou): numa base de ensaio em PRE-IDA, `./gerar-estados.sh --local-copia ensaio<x> --gerar` →
`./monta-passo0.sh` → `./repin.sh`. O `repin.sh` recusa se o `estados.tsv` saiu de arquivos diferentes (`estados-fontes.txt`).

### Volta (LIFO) e retomada
`SITE → 999930_down → 999920_down → 999910_down → 999900_down`. Retomável: `volta.sh` relê a posição; plano = só as migrations ainda vivas, em LIFO;
guarda o andamento em `<backup>/volta-em-andamento.txt`. Ida retomada: `<backup>/ida-em-andamento.txt` (só existe na re-ida; a ida de verdade anda
pela posição medida — o kit nunca "pula" migration por achar que já está aplicada).

### O que o Passo 0 confere (`passo0.sql`, montado por `./monta-passo0.sh`; sempre `BEGIN TRANSACTION READ ONLY`)
O Passo 0 **acumula** os motivos de PARE (não para no 1º) e só então dá o veredito.
1. **Posição na cadeia** e o **70º inteiro** (`base70`: 200 objetos tirados de `savepoints/deploy-e/kit/estados.tsv`; qualquer falha = PARE).
2. **As 9 funções que o F redefine** — md5 ANTES (esperado em PRE-IDA) / DEPOIS (esperado em POS-IDA); `OUTRO` ou `AUSENTE` = PARE:

   | # | Função | ANTES (70º) | DEPOIS (F) |
   |---|---|---|---|
   | 1 | `_explosao_check_rev` | `8ebef8fdeafdc55fcb6d8616cd9b58c7` ⚠️ | `1bd0939e819ce56b20e0293c0c0fff41` |
   | 2 | `aplicar_simulacao_modelo` | `6c8c12d01dcc19b38c2a81c25c895c45` | `ccb7fcd2da333d659ed5aaa910081c43` |
   | 3 | `salvar_cad_completo` | `eba98c3bed577eedfdb5aad91a8a9b50` | `88d3b04bbe4202faa879cbf067e0f06e` |
   | 4 | `salvar_cq` | `a8a4e3897521959ed703a3ed3334d2a1` | `39f735a448ccb699eb45eaa91e7dbeff` |
   | 5 | `reverter_corte_tecido` | `4d396d24df2de754981e39eac12a64ac` | `e9b3a66b51f9577375ae8ea3bfb61e1b` |
   | 6 | `salvar_card_planejamento` | `16e639b95b1c66c3d6120a4b951c0256` | `d16a2ec820a573aef6733206c234a98f` |
   | 7 | `salvar_modelo_bom` | `52dea1d74aefeb293904fb22782ed541` | `938a4ee6b9bf021f3452247481858931` |
   | 8 | `salvar_config_loja` | `e7133f6e7e2ae345b50598ba56ace974` | `7bfbf7431d63bddab711878ce6adefb5` |
   | 9 | `_auditoria_numjson_ok` | `9f2df31547925d63339f9a6c07c6f309` | `0562e18ff1e07b580e26f0fa6b83721f` |

   ⚠️ `_explosao_check_rev` **nunca foi fixada em produção**: o `8ebef8fd…` foi medido só na cópia local (70º puro). O 1º `./passo0.sh` real é a
   medida: se disser `OUTRO`, **PARE e leve ao coordenador** (nada foi gravado).
3. **23 funções que o F chama (ou cujas escritas disparam os gatilhos) sem redefinir**: **PARE** se o md5 for diferente (**15**: `_cq_liberado`, `_audit_acao`, `fn_audit`, `_seg_exige_pagina`,
   `_exige_modulos`, `user_can_view` `643c9aa7…`, `fn_seg_loja_fk`, `_wipe_tenant_core`, `_grupo_eh_acessorio` **e** as 6 que a 999920 dispara por escrita: `desmarcar_cq`,
   `desmarcar_cq_pos`, `_voltar_cq_para_servico_core`, `voltar_cq_para_servico`, `excluir_cad`, `salvar_terceirizados` — ruling kit-I1; md5 novo = ler o texto vivo antes de repinar); **LER** (1: `_desmarcar_cq_core`
   `47888f082026a4f87d0761427af28448`, a única saída da trava): md5 diferente **bloqueia** até alguém ler o texto vivo
   (`SELECT pg_get_functiondef('public._desmarcar_cq_core(uuid)'::regprocedure)`) e rodar com `export KIT_LI_DESMARCAR_CQ_CORE_MD5=<md5 lido>` **na mesma janela do terminal**
   (a variável vale para `./passo0.sh`, `./ida.sh`, `./portao-site.sh` e `./portao-site.sh --no-ar`, que rodam o Passo 0 por dentro);
   **AVISO** (7: `_salvar_cq_core`, `_reverter_corte_tecido_core`, `salvar_explosao`, `baixar_estoque_tecido_corte`, `_salvar_cad_completo_core`, `voltar_modelo_desenvolvimento`, `_aplicar_sim_no_modelo_core`: só avisa, a produção pode ter comentário diferente). `get_user_tenant_id()`: só a existência (não há md5 fixado em nenhum arquivo).
4. **Locale** (6 valores: provider/collate/ctype/datlocale/`lower_pt`/trad; qualquer diferença da cópia = PARE; o `lower` unicode é só INFO).
5. **Realtime**: o papel do kit precisa poder alterar a publicação `supabase_realtime` (superuser, dono ou membro do dono) = senão PARE.
6. **Contagens**: antes `0/0/0/0/0/0` e `0/0`; depois `4/6/9/4/1/1` e `9/4`. **Acessório** PA/PI sem divergência (INFO). `exp_trava_passo0.sql`
   só mostrada (informativa; nunca para o kit).
7. **Segurança** (`seg_tabelas_sem_rls = 0` antes da ida; e `seguranca_pos_ida` em POS-IDA): nenhuma função do F executável por `anon`, 0 tabelas de
   `public` sem RLS, a **lista de funções do anon igual à de antes da ida** (`anon-exec-antes.txt`, gravado pelo `backup.sh`), e `authenticated` só
   **lê** `producao_cq_pcp` (sem INSERT/UPDATE/DELETE/TRUNCATE). Falhou depois da ida = **NÃO publique o site**; o coordenador decide a volta.

### Anti-forja da saída do Passo 0 (achado da revisão automática de segurança, gravidade média)
O `passo0.sh` decide o portão lendo as linhas `RESULTADO`/`DIFERENCA`/`DIFERENCA70`/`LISTA` que o SQL imprime. O SQL também imprime **texto livre de loja**
(nome da loja, REF, nome do grupo na lista `LISTA` do "Acessório", `SQLERRM`): um nome com quebra de linha + `RESULTADO situacao POS-IDA` forjaria uma linha de controle.
Três camadas: (1) `passo0-modelo.sql` passa todo texto livre por `regexp_replace(…, '[[:cntrl:]]', ' ', 'g')` (e os campos de catálogo viram `_`); (2) o `passo0.sh` **recusa (PARE)**
qualquer chave `RESULTADO` repetida, qualquer `situacao`/`posicao`/`direcao`/`m<chave>` vinda do SQL (só o shell as escreve) e exige **exatamente 24** linhas `chamada_`;
(3) os leitores (`resultado()` em `lib-kit.sh` e `resto()` em `passo0.sh`, ambos por `awk`) só aceitam `RESULTADO ` **na coluna 0** (`index($0,"RESULTADO ")==1`): uma linha recuada ou com texto antes é ignorada; a contagem informativa da trava (`exp_trava_passo0.sql`, que também traz nome de loja/modelo) sai recuada em 4 espaços e **depois** de todas as linhas `RESULTADO` reais, e os leitores usam a **1ª** ocorrência, então a **ordem** é a 2ª camada (o recuo sozinho NÃO protegeria; só ajuda quem lê a tela). Todas as chaves que `ida.sh`, `portao-site.sh`, `volta.sh` e `backup.sh` leem saem antes desse bloco. Ensaio: seção 1c (prova as 7 linhas forjadas, uma a uma, e o próprio `resultado()` só na coluna 0).

### Portão do site (`./portao-site.sh`, 8 passos) e `--no-ar`
1. Passo 0 inteiro em POS-IDA (inclui a segurança pós-ida) · 2. `.env` do projeto principal (só confere URL de produção) · 3. **PROVA DO EMBED**
(`GET /rest/v1/modelos?select=id,producao_cq_pcp(...)` com a chave anon pública; **200**, ou **401/403 com código `42501`** = a relação foi resolvida =
OK; **400 `PGRST200`** = o PostgREST não recarregou o esquema = **PARE** depois de 5 tentativas de 3 s; qualquer outra resposta = PARE; grava
`embed-provado.txt`) · 4. cópia limpa no `SITE_REF` (git worktree detached) · 5. build limpo **com o `.env` certo antes do build** + varredura de segredo
no `dist` por **lista branca** (todo token tipo JWT tem de ser a chave anon; nada de `sb_secret_`; só o host supabase da URL pública; nenhuma
`postgres://usuario:senha@`) · 6. tamanho do Worker (limite 2950 KiB gzip) · 7. `wrangler deploy --dry-run` · 8. a versão ATIVA tem de ser a do 70º.
Depois do `wrangler deploy` (**só com liberação do dono para este deploy**): `./portao-site.sh --no-ar --versao <ID novo>` confere que o ID ativo é o
informado e ≠ 70º, que o HTML servido só pede `/assets/` que existem na cópia do build, e grava `site-no-ar-conferido.txt`.

### Comandos (na pasta do kit)
`./passo0.sh` (só leitura) · `./backup.sh` · `./ida.sh [--re-ida] [--aceito-sem-dump] [--so-passo0]` · `./portao-site.sh` · `npx wrangler deploy` (na cópia do
portão; **liberação do dono**) · `./portao-site.sh --no-ar --versao <ID>` · `./volta.sh [--site-voltou-no-painel]` · `./repin.sh [--check]`.
Só ensaio: `./gerar-estados.sh`, `./ensaio.sh ensaio<algo>`. Na ida, o kit pede a palavra `SIM` (e `RE-IDA` na re-ida).

### Ensaio local (NUNCA em produção) — saída em `ENSAIO-SAIDA.txt`
Base descartável criada **só para o ensaio**, com nome `ensaio<algo>` (regex `^ensaio[a-z0-9_]*$`; `ensaiokit71` foi a usada; o `kit71_ensaio` do brief é recusado
por não começar com `ensaio`): `pg_dump` da base `postgres` (só leitura; **nunca rodar nada nela — é a prévia 5190**)
→ `CREATE DATABASE ensaiokit71` → `pg_restore` → `./gerar-estados.sh --local-copia ensaiokit71 --preparar` (volta LIFO + `_down_drop`: a base fica no
70º puro) → `./ensaio.sh ensaiokit71` (passos 1…12, mais o 1b controles e o 1c anti-forja; cada controle NEGATIVO é desfeito e o catálogo tem de voltar idêntico). Ao fim:
`git worktree remove --force` na cópia de build do ensaio e `DROP DATABASE ensaiokit71` (só ela).

### O que só a produção prova (fica para o dia do deploy)
`.env` real e a busca de segredos no `dist/` com os segredos reais; `wrangler deploy --dry-run`; a versão ativa de verdade; o TLS `verify-full`; a disputa
real das travas em horário de uso; **a prova do embed contra a API de produção** (no ensaio só a FORMA é provada, contra o REST local); os md5 reais
da produção (principalmente `_explosao_check_rev`); o locale e o Realtime reais (no ensaio o papel é membro do dono: o caminho PARE do Realtime e
do locale com valor alterado **não** é exercitado); `get_user_tenant_id()` só tem existência conferida.

### Limitações conhecidas
- O `pg_restore` do ensaio dá 6 erros de FK (dados órfãos da cópia local: `ocs_etiqueta_itens`, `cad_tecido_variantes`, `modelo_tecido_variantes`;
  o ensaio do 70º previa 2). Nenhuma FK é do Deploy F; `base70_falhas = 0` mesmo assim.
- 38 testes herdados ficam vermelhos (guardas de md5 em `seg-s1`/`seg-s3a`/`seg-s5`, de antes do F): o kit faz a própria checagem de `anon`.
- Frase da 999930:32 ("Sem o site novo nada muda") ficou como está: mudar o texto mudaria o md5/sha da migration selada.
- O REST local lê a base `postgres`, não `ensaiokit71`: por isso o ensaio prova só a forma do embed.
