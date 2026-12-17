# DEPLOY A — parte "Integração pai por cor" (3 migrations + site) — roteiro e pinos

> **Esta é a PARTE da frente `integracao/pai-por-cor` do kit do Deploy A.** O kit CONJUNTO (E1 grade + Entrada + esta frente) é montado pelo coordenador e absorve estes 3 arquivos
> (`README-paicor.md`, `passo0-paicor.sql`, `pins-paicor.txt`). Branch `integracao/pai-por-cor` (worktree `pai-cor`); fica a juntar em `grade/e1-grade-unica`. **Nada daqui está no ar.**
> Plano: `docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md` · spec: `docs/superpowers/specs/2026-12-16-integracao-pai-por-cor-design.md` · revisão final (Opus):
> `.superpowers/sdd/2026-12-16-integracao-pai-por-cor/final-review.md`.

## Regras de quem roda (valem para este kit inteiro)

- **O Claude só roda este kit com liberação EXPLÍCITA do dono PARA AQUELE deploy** (na hora que ele mandar ou no dia/hora que ele marcar). Sem a liberação: só leitura na CÓPIA LOCAL.
- **URL do banco de produção: `~/.sistrama/producao-db-url`** (fora do projeto; nunca no `.env`). **NUNCA `/tmp/dburl.txt`** (aponta para produção e já causou 2 incidentes de teste).
  ⚠️ **O `lib-kit.sh` herdado do 61º (`savepoints/deploy-exportar-61-2026-12-14/kit/lib-kit.sh`, função `db_init`, linha 155) AINDA lê `/tmp/dburl.txt`.** Ao absorver este kit no conjunto, o coordenador
  TEM de trocar o `DBURL_FILE` para `$HOME/.sistrama/producao-db-url` — senão o kit conjunto herdaria o arquivo proibido sem ninguém notar. Nada neste README manda ler `/tmp/dburl.txt`.
- Erro ANTES de gravar = parar e explicar. Erro DEPOIS de gravar = a VOLTA do kit primeiro; correção só testada na cópia, com nova liberação.
- `psql -v ON_ERROR_STOP=1 -f <arquivo>` por arquivo, **nunca** `\i` dentro de `BEGIN…ROLLBACK` (o COMMIT vaza), nunca `-1`.

## Avisos ao dono NO DIA (antes de ligar)

1. **O contrato da API MUDA** (a v1 passa a entregar 1 objeto por COR, com `cor_chave` e `pagina.produtos`; mesmo endereço, a chave existente continua valendo) → **avisar o ERP**. Hoje ninguém consome a API
   (a única chave é a da Ave Rara, último uso 07/out), mas o aviso é obrigatório.
2. **A falta nova** (decisão A do dono): com `ref_sku` marcado, produto cuja cor não calcula o SKU até a cor (loja SEM Formato do SKU, ou cor sem sigla) ganha a falta `N cor(es) sem SKU até a cor` e **não fica
   integrável**. Na cópia isso pega **1 produto na French e 2 na Delight**. O **Passo 0 (E2b) recalcula o número em produção**: confira que bate e diga ao dono.
3. Janela "marcar entre o banco e o site" (abaixo): publicar o site LOGO depois do banco.

## O que sobe

### Banco (3 migrations, nesta ordem; cada uma com `BEGIN/COMMIT`, guarda md5 e inverso em `supabase/rollback/`; nenhuma muda dado existente)
1. **`20261231300000_integracao_pai_cor_schema`** — `integracao_linhas` ganha `variante_key uuid` e `tamanho_key text` (nullable); o CHECK `integracao_linhas_tipo_chk` passa a 3 valores (`produto|pai|variante`);
   índice único parcial `integracao_linhas_pai_unico (modelo_id, variante_key) WHERE tipo='pai'`; helper NOVO `_sku_config_sem_tamanho(jsonb)` (só `service_role`). **É a única que pega trava de tabela:**
   AccessExclusive em `integracao_linhas` por milissegundos (`lock_timeout 1500ms`) → **HORÁRIO CALMO**; **55P03 / 40P01 = nada mudou, rodar o arquivo de novo (também em horário calmo)**.
2. **`20261231310000_integracao_pai_cor_retrato`** — só catálogo (3 `CREATE OR REPLACE`): retrato `v=6` com a linha `pai` por cor + a falta nova, `integracao_marcar`, `_integracao_exemplo` (modo teste).
3. **`20261231320000_integracao_pai_cor_ler`** — só catálogo (3 `CREATE OR REPLACE`): `_integracao_ler`, `integracao_gerar_json_ler`, `integracao_listar` entregam `variante_key`/`tamanho_key`/`pais`.

Quando a 310000 e a 320000 rodam sem nenhum produto integrável/integrado, são **inertes para o site velho** (é por isso que o Passo 0 exige 0/0).

### Site
`montarResposta` (1 objeto por pai; `cor_chave`; `pagina.produtos`), `traduzirAviamentos` (corrige o bug do 53º: `aviamentos` posicional dava 500 na API/modo teste/Gerar JSON de lojas com o campo marcado),
Manual da API, Integração › Produtos com as sublinhas sob 1 cabeçalho por cor, resumo "Pais por cor N · Sublinhas M", Gerar JSON, Log, aba API ("Linhas (produto + pais + sublinhas)"). Worker medido na T8a: **2393 KiB**
(`portao-site.sh:97`, parada em 2900).

## ORDEM ÚNICA do Deploy A (a canônica da E1, `4d8ed0b9`; Ruling P24 desta frente)

```
E1 130000 → 140000 → 150000 → 160000 → 170000 → 175000 → 176000
  → autor (_e1_autor_preencher_rodar())
  → correção (_e1_correcao_rodar, lista aprovada pelo dono, gerada DEPOIS do autor)
  → E1 180000 (trava; horário calmo)
  → Entrada 250000 → 260000
  → pai-cor 300000 → 310000 → 320000      (a 300000 em horário calmo)
  → E1-replicar 330000                    (Debugger O-1; só catálogo, qualquer hora; ver "Acréscimo pós-Debugger" abaixo)
  → E1-proporcao 340000                   (re-revisão I-1: guarda da proporção × marca no servidor; HORÁRIO CALMO — ShareRowExclusive em `modelos`;
                                           exige a trava 180000 VIVA; ver "Acréscimo pós-re-revisão" abaixo)
  → SITE   (por ÚLTIMO: o banco INTEIRO vai antes do site)
```
A ordem antiga do plano ("… pai-cor → SITE → E1 170000 → E1 180000") está **SUPERADA** — o site publicado antes da correção/trava da E1 é exatamente o que a ordem canônica evita.

**Volta (LIFO = a inversa):**
```
SITE
  → E1-proporcao 340000_down                         (PRIMEIRO do banco: a 340000 é a última da ida; FREIO sem trava, qualquer hora; ANTES do 330000_down)
  → E1-replicar 330000_down
  → pai-cor 320000_down → 310000_down → 300000_down  (→ 300000_down_drop, opcional)
  → Entrada 260000_down → 250000_down
  → E1 180000_down → … (o resto da volta da E1, no kit dela)
  → só então, se um dia, os inversos da tecav (20261220110000_down / 20261220100000_down: a guarda exige o retrato 6727ce08 = o ANTES desta frente)
```

## Passo 0 (só leitura) — `passo0-paicor.sql`

```
DB="$(cat "$HOME/.sistrama/producao-db-url")"      # NUNCA /tmp/dburl.txt; não imprima $DB (tem a senha)
psql "$DB" -X -q -v ON_ERROR_STOP=1 \
  -v "pins=$(awk '$1=="FN"{printf "FN|%s|%s|%s|\n",$2,$3,$4} $1=="NOAR"{printf "NOAR|%s|%s|%s|%s\n",$2,$3,$4,$5}' pins-paicor.txt)" \
  -f passo0-paicor.sql
```
Transação `BEGIN TRANSACTION READ ONLY` + `ROLLBACK` (o servidor recusa escrita). Nenhum md5 está no SQL: vêm do `pins-paicor.txt`. A **prova de que não há outra migration pendente** entre produção e HEAD é do **repositório**, não
do banco: o passo0 conjunto faz `git log` de `supabase/migrations` e tem de listar EXATAMENTE a E1 (130000…180000), a Entrada (250000/260000), estas 3, a `20261231330000_e1_replicar_vaga_com_dados` (Debugger O-1; seção "Acréscimo pós-Debugger" no fim) e a `20261231340000_e1_proporcao_marca` (re-revisão I-1; seção "Acréscimo pós-re-revisão" no fim) — não existe em SQL.

**O que tem de aparecer HOJE (pré-ida):** `RESULTADO m300000 ANTES`, `m310000 ANTES`, `m320000 ANTES`, `intocadas OK`, `ordem OK`, `default_acl OK`, `dados OK`, `integraveis_integrados 0`, `integracao_linhas 0`,
`produtos_variante_sem_pai 0`, **`situacao PRE-IDA`**. Qualquer `INESPERADO` (escrito junto, de propósito) = **PARE e avise**; **"integrável/integrado ≠ 0" ou "linhas ≠ 0" = PARE e PERGUNTE ao dono**
(reprocesso ou voltar+marcar) — o script nunca decide por ele.

A MESMA leitura serve a ida, a re-ida e a volta: cada migration diz `ANTES | DEPOIS | NEUTRA` (NEUTRA = só a 300000, depois de voltar SEM o `_down_drop`: o CHECK volta a 2 valores, o resto fica) e a `situacao` resume:
`PRE-IDA` (pronto) · `MEIO` (ida ou volta no meio) · `POS-IDA` (as 3 DEPOIS) · `NEUTRA` · `INESPERADO`.

| objeto | ANTES (produção hoje) | DEPOIS |
|---|---|---|
| `_integracao_retrato_core` | `6727ce08` | `73cc7ed7` |
| `integracao_marcar` | `da016da4` | `cef15b54` |
| `_integracao_exemplo` | `31cfcae7` | `07f7da73` |
| `_integracao_ler` | `1ac58b34` | `adfa6a2b` |
| `integracao_gerar_json_ler` | `5ba46a17` | `afd57bd3` |
| `integracao_listar` | `5fd15e4b` | `de5de4e2` |
| `_sku_config_sem_tamanho` (novo) | não existe | `4646501a` |

Dependências que a guarda da ida exige no md5 completo (não mudam): `_integracao_valores` 8548d443 · `_integracao_nome_sublinha` 9fdfb047 · `_integracao_titulo_sublinha` a847a61f · `_sku_resolver` 39059683 ·
`_sku_variante_key` c82de176 · `_skus_calc_ref_tipo` ff2e5759. Intocadas que o Passo 0 também prova: `_integracao_confirmar` ede617dc · `_exportar_produtos_core` 894a1594. Também exige: CHECK de 2 valores, helper ausente,
colunas ausentes, índice ausente, ACL/atributos exatos de hoje das 6 funções e **`pg_default_acl` do `postgres` em `public` (funções) = `authenticated` + `postgres` + `service_role`** (a pós-condição do helper exige a ACL
exata; vale para o Deploy A inteiro — a E1 exige o mesmo). Informativos: chaves ativas, Formato do SKU × `ref_sku` por loja, **E2b = quantos produtos ganham a falta nova**, horário calmo.

## Ida (banco ANTES do site)

1. Backup (como no 61º: o kit conjunto só aplica com um backup conferido, de menos de 6 h).
2. Passo 0 (acima) → `situacao PRE-IDA`.
3. `300000` (horário calmo; **medir o tempo**; 55P03 = nada mudou, rodar de novo) → `310000` → `320000`. Depois de cada uma, o Passo 0 de novo: tem de mostrar a migration em `DEPOIS`.
4. Conferir o DEPOIS: os 6 md5 DEPOIS + helper `4646501a`; CHECK de 3 valores; índice válido; ACL igual à de antes → `situacao POS-IDA`.
5. … (Entrada/E1 na ordem única acima, ANTES desta frente) … **SITE por último** (portão em cópia limpa; registrar o Version ID).
6. **Smoke `modo=teste`** com a chave existente (a da Ave Rara, `loja=<uuid da loja>`; a chave vem do cofre do dono, nunca do repositório):
   `GET /api/integracao/v1/produtos?modo=teste&loja=<uuid>` → **HTTP 200 (não 500)**, 1 item por produto do exemplo (`"Produto Exemplo N Cor Exemplo"`, `ref_sku` `EXPLnnnn-COR`), `cor_chave` (uuid) **igual no pai e nas 2 filhas P/M**,
   `tamanho` null no pai, `pagina.produtos` = nº de produtos do exemplo. **Vale também com `aviamentos` marcado** (a Ave Rara o tem) — é o que prova a correção A1 do site.

**Janela conhecida:** marcar um produto Integrável entre o banco e o site cria `pai` no retrato v=6 e a API VELHA ainda não o conhece — ela dá **500 na RESPOSTA INTEIRA que contém esse produto** (`validarFormato` lança por
página, não só pelo produto). Por isso o Passo 0 exige 0 integrável e o site sobe logo depois do banco. (Os cabeçalhos das migrations 310000/320000 dizem "500 só para esse produto": é comentário; o certo é este — não regerar
os arquivos por causa disso, o pino mudaria.)

## Volta (LIFO) — só se precisar

1. **SITE primeiro** (Version ID anterior no Cloudflare). 2. `320000_down` (3 textos de antes; nenhum dado). 3. `310000_down` (apaga as linhas `pai`; relata a contagem; **recusa** se a 320000 estiver viva — P0001, ASCII,
   Ruling P7). 4. `300000_down` (CHECK volta a 2 valores; **recusa** com `N linhas pai vivas`; colunas/índice/helper FICAM, inertes). 5. `300000_down_drop` (opcional, horário calmo; DROP INDEX + 2 DROP COLUMN +
   DROP FUNCTION; AccessExclusive; **recusa** com a 320000 viva).
- **`300000_down_drop` exige `SET LOCAL app.confirmo_apagar_pai_cor='sim'` se alguém marcou Integrável DEPOIS da ida** — as linhas filhas já gravaram `variante_key`/`tamanho_key` e esses valores não voltam (o Marcar os
  refaz). Sem a marca o arquivo recusa e nada muda. Explique ao dono antes.
- **Atenção à re-ida (nota que faltava nos cabeçalhos):** produto marcado ENTRE a ida e a volta fica com `integracao_produtos.retrato` `v=6` (as linhas `pai` DENTRO do jsonb), mas o `310000_down` só apaga as linhas `pai` de
  `integracao_linhas`. Com o **site velho** a entrega é como antes. Numa **RE-IDA** posterior o **site novo** acha "variante sem pai" nesses produtos e dá **500 na resposta que os contém até re-marcá-los (ou voltar)**.
  Por isso a re-ida **repete o Passo 0**: ele PARA (`integraveis_integrados ≠ 0` / `produtos_variante_sem_pai ≠ 0`) e o dono decide re-marcar. Não suba o site novo sem um Passo 0 limpo.
- **Inversos/idas ANTIGOS que RECUSAM com a 320000 viva (desfazer esta antes):** Gerar JSON `20261102100000` (ida e `_down`), A2 `20261030130000`, tecav `20261220100000`, I3b `20261030110000`, r8a `20261103190000`
  (ida, `_down` e `_down_drop`) e a ida da r8b `20261103191000`. **`20261007150000_integracao_6_api_down` apaga `_integracao_ler` SEM conferir** — só a LIFO protege.
- Travas: 300000 = AccessExclusive em `integracao_linhas` por ms; 310000/320000 só catálogo; `310000_down` = SHARE ROW EXCLUSIVE por ms; `300000_down` = AccessExclusive por ms.

## Pinos (`pins-paicor.txt`) — nenhum md5 digitado à mão

`FILE` = md5 das 3 migrations e dos 4 inversos; `FN antes|depois` = as 6 funções (+ helper `depois`); `FN dep` = as 6 dependências da guarda; `NOAR` = as 2 intocadas (origem: `_integracao_confirmar` na guarda da
`20261102100000`; `_exportar_produtos_core` no 60º `20261230110000`). Lidos do TEXTO (cabeçalho `ACCEPTED-MD5` × guarda da ida × guarda do `_down`: o gerador PARA se não baterem). **Sem `SITE_REF` e sem `EXPECT`:** o repin
CONJUNTO do Deploy A os grava depois do merge em `grade/e1-grade-unica`. Para conferir os 7 `FILE` (a partir da raiz do repositório):
```
awk '$1=="FILE"{print $2, $3}' savepoints/deploy-a-paicor-2026-12/kit/pins-paicor.txt | while read f m; do [ "$(md5 -q "$f")" = "$m" ] && echo "OK $f" || echo "DIFERE $f"; done
```
Se uma migration/inverso for regerado, o md5 muda e este arquivo tem de ser refeito (os md5 das funções também estão citados em testes e no `CLAUDE.md` inv. 14).

## O que o Claude NÃO faz sozinho
Aplicar qualquer migration em produção; rodar `wrangler deploy`; decidir "integrável ≠ 0" pelo dono; usar `/tmp/dburl.txt`; regerar as 3 migrations / 4 inversos (muda o pino).

## Acréscimo pós-Debugger (16/dez): migration `20261231330000_e1_replicar_vaga_com_dados` (E1, Debugger O-1)

**O que é:** 1 `CREATE OR REPLACE` de `_replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)` — o "Replicar card(s)" do Plan. Tecido deixa de reaproveitar a vaga SEM card que tem dados da pessoa (material do plano,
vínculo de OC, nome, preço, categoria, proporção, custo, referências, família, "Tamanho em", reprovada): vai à próxima vaga vazia e, sem nenhuma, a uma vaga NOVA. Só catálogo; nenhum dado muda; **qualquer hora**; sem trava de tabela.
**md5:** ANTES `6fd606977d18c38253480fc8dc14080f` (= o DEPOIS da `20261231176000`) → DEPOIS `bda1494967535785ff5ee2e07ce09ad4`. Arquivos: `supabase/migrations/20261231330000_e1_replicar_vaga_com_dados.sql` e
`supabase/rollback/20261231330000_e1_replicar_vaga_com_dados_down.sql` (md5 dos 2 arquivos: `md5 -q <arquivo>`; **os dois entram no repin conjunto**, não estão no `pins-paicor.txt`).
**Passo 0 (só leitura, 1 linha):** `psql "$DB" -X -tA -c "select md5(pg_get_functiondef(to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)')))"` — **ANTES da ida tem de dar `6fd60697…`**
(o DEPOIS da 176000; senão PARE: outra frente mexeu na função — a guarda do arquivo também recusa com `P0001 replicar330_fn`). Depois da ida: `bda14949…`.
**Ida:** DEPOIS da `320000` (e depois de toda a E1/Entrada), `psql -v ON_ERROR_STOP=1 -f` (nunca `-1`, nunca `\i`). **Volta:** `330000_down` DEPOIS do SITE e do `340000_down`, ANTES do `320000_down`; nenhum dado volta sozinho
(as réplicas feitas com a regra nova ficam onde estão). **Inversos antigos que recusam com a 330000 viva:** `20261231176000_e1_sobra_gravar_down` (só aceita 8d000c08/6fd60697) — desfazer a 330000 antes.
**Aviso ao dono:** com a regra nova, replicar num bucket cujas vagas livres têm dados acrescenta uma vaga (o bucket passa do alvo do OTB) — é o "sem vaga livre" de sempre, agora também para vaga que tem plano.

## Acréscimo pós-re-revisão (17/dez): migration `20261231340000_e1_proporcao_marca` (E1, re-revisão I-1 — guarda da proporção × marca da sobra no servidor)

**O que é:** a metade de SERVIDOR do conserto C-009/C-015. A confirmação da sobra vale só para aquele (total, proporção) (spec E1 §13.2); a trava (180000) só dispara em `modelo_grades`, então mudar
`modelos.proporcoes` SOZINHO (PostgREST, aba velha aberta no dia do deploy, `salvar_card_planejamento` só com o cabeçalho, `_salvar_cad_completo_core` com `_grades` vazio) deixava uma cor com marca que só valia
para a proporção de antes. A migration cria a função `fn_e1_proporcao_marca()` (DEFINER, ACL só `service_role`) e o **CONSTRAINT TRIGGER ADIADO** `trg_e1_proporcao_marca` (`AFTER UPDATE OF proporcoes ON modelos
DEFERRABLE INITIALLY DEFERRED`, `WHEN OLD.proporcoes IS DISTINCT FROM NEW.proporcoes`). **No COMMIT** ele relê a linha viva e recusa (`P0001`, ASCII, `grade_nao_fecha: v<n> total <t> soma <s>`) **só** quando uma
cor do card (interno) tem a marca de sobra confirmada, total ≠ soma e `_e1_sobra_aceita` já não aceita a forma com a proporção final. Não apaga a marca (recusa a transação inteira). Adiado de propósito: o
Salvar do Sheet grava o cabeçalho ANTES do BOM e o gravador único grava a proporção ANTES das linhas — um gatilho imediato recusaria um Salvar correto (provado no teste "contra-prova do ADIADO").
**Nenhum dado muda; nenhuma função existente é redefinida.**
**O que passa (não recusa):** proporção equivalente (2-4-6-6 de 1-2-3-3), cor sem marca, marca com total = soma, card não interno (PA/PI/revenda/importado), card apagado, INSERT (Replicar/Criar card).
**Efeito conhecido:** gravar a proporção como `{}`/NULL num card com sobra confirmada (ex.: `_salvar_cad_completo_core` com `_proporcoes` NULL) passa a ser RECUSADO — sem proporção a marca não vale.
**md5:** função (nova) DEPOIS `a7cce61d564136d48b088889004cd8f9` · NEUTRA (depois do `_down`) `33c9ade76cf2189634f394f55a4ccff1`. **Arquivos (md5 de `md5 -q <arquivo>`; os TRÊS entram no repin conjunto, não estão no `pins-paicor.txt`):**
`supabase/migrations/20261231340000_e1_proporcao_marca.sql` `93056b70aff3530117cd474cbc23a2e4` · `supabase/rollback/20261231340000_e1_proporcao_marca_down.sql` `18596fde1e80c205f2cb0efd16c2acfc` ·
`supabase/rollback/20261231340000_e1_proporcao_marca_down_drop.sql` `77895d4b642ca2a15673c088235b50a7`.
**Dependências pinadas pela guarda da ida (md5 completo; senão `P0001 e1prop_dep` e nada muda):** `_e1_sobra_aceita(jsonb,integer,jsonb,text[],text)` `c8f766f8…`, `_e1_tamanhos_loja(uuid)` `632c4ecc…`,
`fn_modelo_grade_fecha()` `8397351a…` (a TRAVA da 180000, DEPOIS) **e o gatilho `trg_aac_grade_fecha` ligado** — a 340000 exige a trava VIVA.
**Passo 0 (só leitura):** (1) `psql "$DB" -X -tA -c "select to_regprocedure('public.fn_e1_proporcao_marca()') is null"` → tem de dar `t` (função AUSENTE antes da ida; depois da ida, `md5(pg_get_functiondef(...))` = `a7cce61d…`). **Re-ida depois de uma volta SEM `_down_drop`:** a função existe NEUTRA (`md5` = `33c9ade7…`) e o gatilho também — esse é o ANTES aceito (a guarda da ida aceita ausente | NEUTRA | DEPOIS; a ida só religa a função e reconta as marcas, não recria o gatilho); qualquer outro md5 = PARE;
(2) os 3 md5 acima (`select md5(pg_get_functiondef(to_regprocedure('<assinatura>')))`) batem — a trava e a E1 já estão no banco; (3) **a contagem de marcas que já não valem com a proporção de hoje tem de dar 0** — a própria ida a confere
(`P0001 proporcao_marca_pendente: N linhas`, nada muda; N > 0 = a proporção mudou depois da confirmação: corrigir as linhas antes, a ida não decide por você).
**Ida:** DEPOIS da `330000` (… 320000 → 330000 → **340000** → SITE), `psql -v ON_ERROR_STOP=1 -f` (nunca `-1`, nunca `\i`). **HORÁRIO CALMO** (não herda o "qualquer hora" da 330000): `CREATE CONSTRAINT TRIGGER` toma
**ShareRowExclusive em `public.modelos`** (a tabela mais quente; bloqueia ESCRITA por milissegundos, a leitura segue) e a ida faz `LOCK TABLE public.modelos IN SHARE ROW EXCLUSIVE MODE` antes de contar;
`lock_timeout 1500ms` → **55P03 / 40P01 = nada mudou, rodar de novo (também em horário calmo)**. NÃO toca auth/storage/realtime (só o DROP TRIGGER toca, ver o `_down_drop`). Pode ir na mesma janela da 180000/300000.
**Volta (LIFO):** SITE → **`340000_down` PRIMEIRO do banco** (FREIO: só `CREATE OR REPLACE` da função neutra `RETURN NULL`; o gatilho FICA; nenhuma trava de tabela; qualquer hora; idempotente) → `330000_down` → `320000_down` …
`340000_down_drop` (DROP TRIGGER + DROP FUNCTION; opcional; **horário calmo** — AccessExclusive em `modelos` e, com o supautils, ~23 tabelas de auth/storage/realtime até o COMMIT) vem DEPOIS de todos os `_down`, ANTES do `180000_down_drop`;
recusa (`e1prop_down_drop`) com a função ainda no DEPOIS. Re-ida depois de uma volta: a guarda de dados reconta as marcas (uma proporção mudada enquanto a função estava neutra pode ter deixado marca inválida).
**O que recusa com a 340000 viva:** (a) o **`20261231175000_e1_sobra_regra_down`** (`e1b7_down: ainda usam as funcoes da 175000: …fn_e1_proporcao_marca` — a função cita `_e1_sobra_aceita`) — desfazer a 340000 antes (a LIFO já garante);
(b) em uso, **o COMMIT** de qualquer transação que deixe uma cor com marca inválida para a proporção final (UPDATE só de `proporcoes` pela API, Sheet só com o cabeçalho, CAD com proporção `{}`) — é o comportamento pretendido;
(c) o `180000_down` NÃO recusa (a guarda dele só olha os próprios objetos), mas a ida da 340000 exige a trava viva: desfaça a 340000 antes.
**Site velho + banco novo:** a aba velha que muda a proporção de uma cor com marca recebe a recusa em vez de gravar calada — era o defeito — mas **mostra a mensagem crua `grade_nao_fecha: v<n> total <t> soma <s>` até recarregar a página** (só a tela NOVA a traduz com a cor e os dois números; é o mesmo caso da trava 180000 no mesmo kit). **Site novo + banco velho:** só a tela
protege (a API direta segue sem guarda). **Aviso ao dono:** nenhum Salvar correto muda; quem mexia na proporção pela API sem refazer a grade agora recebe erro.
**Cópia local:** a 340000 NÃO está aplicada de forma permanente (o coordenador aplica depois, junto da 330000 e da 2ª rodada do Debugger). Harness: `E1_MIGS["340000"]`, `E1_MD5["340000"]`, gancho **`E1_PROPORCAO_TXN=1`** (`db.ts` →
`aplicaE1Proporcao`: E1 até a trava + a 340000 vivas na txn; a 330000 não é trazida). Teste: `tests/integration/e1-proporcao-marca.test.ts`.
