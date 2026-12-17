# Integração / API: pai = variante por COR, filho = tamanho — Plano de construção

> **Para agentes executores:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar tarefa a tarefa. Os passos usam checkbox (`- [ ]`).

**Goal:** a API `GET /api/integracao/v1/produtos` passa a entregar, para cada produto Integrável/Integrado, UM objeto por COR (o
pai: SKU da loja sem a parte do tamanho, nome com a cor) com os tamanhos daquela cor em `variantes[]` — tudo assinado no retrato
congelado, com Integrável/Integrado, trava, tela, paginação e confirmação continuando POR PRODUTO.

**Architecture:** o pai nasce no BANCO como linha nova `tipo='pai'` do retrato (`_integracao_retrato_core`, marcador `v=6`), gravada
em `integracao_linhas` (2 colunas novas `variante_key`/`tamanho_key`, CHECK com 3 tipos, índice único parcial do pai) e devolvida
por `_integracao_ler`/`integracao_gerar_json_ler` com `variante_key`; o SQL do SKU do pai é um helper único
`_sku_config_sem_tamanho(jsonb)` espelhado pelo `formatoAteCor` TS já existente. No site, `montarResposta` agrupa por
`variante_key` (chave pública `cor_chave`), `validarFormato` falha fechado (500) em pai repetido/variante órfã, a página ganha
`pagina.produtos`, e a tela Integração › Produtos mostra as sublinhas agrupadas sob um cabeçalho por cor. 3 migrations geradas
(`20261231300000` schema, `310000` retrato, `320000` leitura), cada uma com guarda md5 e inverso LIFO.

**Tech Stack:** Vite + React + TypeScript · TanStack Query · Supabase (Postgres plpgsql, DEFINER, RLS) · Worker Cloudflare (rota da
API) · Vitest (unit `tests/unit/*.test.ts` com `// @vitest-environment happy-dom` para componente; integração em transação revertida
na CÓPIA LOCAL `127.0.0.1:54422`, harness `tests/integration/db.ts` + `mig-txn.ts`).

**Spec:** `docs/superpowers/specs/2026-12-16-integracao-pai-por-cor-design.md` (commit `b8d5241f`) — autoridade. Decisões do dono
(16/dez): 1–3 do spec + **P1 = A** (loja sem Formato do SKU: cor sem SKU do pai é FALTA; o produto só fica Integrável depois de
configurar o formato) + **esclarecimento ~18h30 sobre o SKU do pai** (ver Global Constraints, item "SKU do PAI").

---

## Pontos fechados pelo planejador (o executor aplica; o coordenador pode rever)

1. **SKU do PAI = o Formato do SKU da loja MENOS SÓ a parte `tamanho` (e o separador dela), as demais partes na MESMA ordem.** Palavra
   do dono (vale acima do spec onde o spec diz "até a cor"): no futuro o código do fornecedor entra no Formato e pode ficar DEPOIS
   da cor — o pai continua sendo "tudo menos o tamanho". **Conferido no código vivo (16/dez):** o nível 2 do Exportar
   (`_exportar_produtos_core` linhas 199–216: `array_remove(v_partes,'tamanho')` + separador `tamanho|próx` religado como
   `ant|próx`) e o `formatoAteCor` (`src/lib/import/fotos-cor/catalogo.ts:89-99`: `partes.filter(p => p !== "tamanho")` + a mesma
   religação) JÁ fazem exatamente isso — nenhum dos dois trunca depois da cor; "Até cor" é só o RÓTULO. Não há diferença a anotar
   nem débito de truncamento; o débito do spec (Exportar manter a lógica inline em vez do helper) continua. Os textos do Manual
   do Exportar/Importar fotos por cor já dizem "o SKU da loja sem a parte do tamanho" (`outros.ts:397`).
2. **3 migrations em vez de 1** (spec sugeria `…190000` única): tarefa de banco pequena + revisão Opus por tarefa, e o `DELETE` dos
   pais fica na volta de QUEM os cria (310000), nunca junto do CHECK (300000) — ver Global Constraints › Volta LIFO.
3. **`meta.pais` do spec vira chave IRMÃ `pais`** no retorno de `_integracao_retrato_core` (`'pais', v_pais`) e em `integracao_listar`
   (`'pais', v_ret -> 'pais'` ao lado de `'sublinhas', v_ret -> 'meta'`): `meta` hoje é um ARRAY (1 entrada por variante×tamanho),
   não cabe uma chave dentro. O front lê `o.pais` em `produtoDe`.
4. **Nome da fixture segue o spec (`tests/fixtures/sku-ate-cor-casos.ts`) e o texto da falta segue o spec verbatim** (`'N cor(es)
   sem SKU até a cor (ex.: Preto)'`), mesmo com a semântica "sem tamanho" — a autoridade do texto é o spec; marcado para o
   coordenador decidir se renomeia (ver handback).
5. **Caso hipotético "parte extra DEPOIS da cor"**: do lado TS usa `cor_apelido` depois de `cor_base` (`SkuParte` válido:
   `["ref","cor_base","tamanho","cor_apelido"]`); do lado SQL entra TAMBÉM um caso com parte inexistente `fornecedor`
   (`["ref","cor_base","fornecedor","tamanho"]` e `["ref","tamanho","cor_base","fornecedor"]`) — o helper é transformação pura de
   jsonb e não valida partes; o TS (`normalizarSkuConfig`) recusaria a parte desconhecida, por isso esse caso é SÓ SQL.
6. **`docs/api-integracao-erp.md` NÃO existe nesta worktree** (só o plano/spec de set/2026): a documentação vai no CLAUDE.md
   (invariante 14 + mapa dos deploys) e no Manual da tela; se o docs-keeper tiver o arquivo em outra pasta, o coordenador manda.
7. **Harness:** gancho `PAICOR_TXN=1` em `tests/integration/db.ts` (bloco novo, o ÚLTIMO da cadeia, DEPOIS do `E1_TRAVA_TXN`) +
   `tests/integration/paicor-helpers.ts`. É o padrão da casa para reexecutar as suítes antigas da Integração no estado "depois"
   sem tocar a cópia.

## Global Constraints

- **Worktree:** `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/pai-cor`, branch `integracao/pai-por-cor` (saída do HEAD da
  E1 `a65ef9ce`; spec em `b8d5241f`). Esta branch será JUNTADA em `grade/e1-grade-unica` antes da prévia conjunta do Deploy A.
- **Banco:** só a CÓPIA LOCAL `postgresql://postgres:postgres@127.0.0.1:54422/postgres`; leitura em `BEGIN READ ONLY; … ROLLBACK;`;
  migration SÓ em transação revertida (`withTx` + `aplicaPaiCor`, `tests/integration/mig-txn.ts`); **NADA é aplicado de forma
  permanente na cópia antes da prévia conjunta** (a cópia é compartilhada com a E1 e a Entrada — difere do plano da E1, que
  aplicava no fim de cada tarefa). NUNCA `/tmp/dburl.txt`, nunca `\i` dentro de `BEGIN…ROLLBACK`, nunca DDL fora da cópia.
  Testes de integração **um arquivo por vez, cópia QUIETA** (o DDL em `integracao_linhas` dentro da txn segura AccessExclusive até
  o ROLLBACK; `integracao-4-trava.test.ts` da E1 toca a mesma tabela); 55P03/40P01 = rodar de novo. `DATABASE_URL` local fixada e
  caminho LITERAL do arquivo em todo `npx vitest run`.
- **Migrations (3, nesta ordem; numeradas DEPOIS da E1 `…180000`/`175000`/`176000`/`177000` e da Entrada `…250000`/`260000`):**
  `20261231300000_integracao_pai_cor_schema.sql` · `20261231310000_integracao_pai_cor_retrato.sql` ·
  `20261231320000_integracao_pai_cor_ler.sql`. Cada uma `SET client_encoding='UTF8'; BEGIN; SET LOCAL lock_timeout='1500ms'; SET
  LOCAL transaction_timeout='30s';` → guarda md5 (aceita ANTES ou DEPOIS = idempotente; dependências pelo md5 COMPLETO) → DDL /
  `CREATE OR REPLACE` → ACL → pós-condição md5/ACL → `NOTIFY pgrst, 'reload schema'; COMMIT;`. GERADAS por
  `.superpowers/sdd/2026-12-16-integracao-pai-cor/mig/gen_<n>.py` (fora do git; molde
  `.superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b6.py` da worktree `grade-e1`: troca de texto EXATA sobre o
  `pg_get_functiondef` vivo, âncora 1×, ANTES salvo em `mig/antes/<fn>.raw.txt` por `psql -At`, md5 DEPOIS em `mig/md5_<n>.json`,
  cabeçalho `ACCEPTED-MD5`). Nunca editar SQL à mão. Inversos em `supabase/rollback/` com a mesma guarda.
- **md5 ANTES (cópia = produção pós-61º, lidos 16/dez):** `_integracao_retrato_core(uuid,text[],jsonb)` 6727ce082fb10711c43c146589c19b47 ·
  `integracao_marcar(jsonb)` da016da49706117fce6e5fdfa715a293 · `_integracao_exemplo(text[],integer)` 31cfcae703023ea37125fec08a712280 ·
  `_integracao_ler(text,boolean,text,integer,text,text)` 1ac58b343e992fefe0062dac512e11eb · `integracao_gerar_json_ler(uuid[],uuid)`
  5ba46a17792ddaba7a6e13e1cb1a101d · `integracao_listar(text,jsonb,integer,integer)` 5fd15e4b95fc5555e055935a67af62e8.
  **Dependências que NÃO mudam (guarda por md5 completo):** `_integracao_valores(integracao_linhas,text[],text[])`
  8548d443dd5cd65e6623f67c67bf945d · `_integracao_nome_sublinha(text,text,text,text,text)` 9fdfb0472cce4118f17bbda459122ecc ·
  `_integracao_titulo_sublinha(text,text,text,text)` a847a61f50f4b72608aa10edaa7ac0c9 · `_sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)`
  390596838baf5a8855bb44a5146246a7 · `_sku_variante_key(uuid,uuid)` c82de176f859ac0d9c2651c3ae741d3c ·
  `_skus_calc_ref_tipo(uuid,text,text)` ff2e575909f83fc0355fe20a049fd906 · `_integracao_confirmar(uuid,uuid,jsonb)`
  ede617dcdca6fb562a63ed06c31b9914 · `_exportar_produtos_core(…7 args)` 894a159441e3bfad6049488c86a03575 (INTOCADA).
- **Pinos existentes que passam a aceitar o SUCESSOR (padrão `md5…Sucessor`; dono = a tarefa que redefine, T3 salvo onde dito):**
  `tests/integration/integracao-10-api-loja.test.ts:21` (`MD5_LER`), `integracao-8-nome-cor.test.ts:61` e
  `integracao-11-gerar-json.test.ts:36` (DEPS `_integracao_ler`), `integracao-11-gerar-json.test.ts:26` (`lerIda` =
  `integracao_gerar_json_ler`), `urgb-dados.ts:105` (`integracao_listar` depois), `ncm-helpers.ts:35` + `ncm-oito-digitos.test.ts:34`
  (`_integracao_exemplo` → T2), `CLAUDE.md:1318` (texto "md5 1ac58b34" → T7). Os `pins.txt` dos kits antigos NÃO mudam (histórico).
- **Estado da base (Passo 0 do spec, conferido na cópia 16/dez):** `integracao_produtos` = 1 `nao_integravel`, 0 integrável/integrado;
  `integracao_linhas` = 0 linhas; CHECK `integracao_linhas_tipo_chk` = `tipo IN ('produto','variante')`; colunas `variante_key`/
  `tamanho_key` NÃO existem; índice `integracao_linhas_produto_unico` existe; `sku_config.partes`: Ave Rara/Delight
  `["ref","cor_base","cor_apelido","tamanho"]`, Loja Teste `["ref","cor_base","tamanho"]`, Ark Store/Controle de Estoque/French NULL.
- **Nomes e valores EXATOS (spec):** linha nova `tipo='pai'` (CHECK `integracao_linhas_tipo_chk` → `tipo IN ('produto','pai','variante')`);
  colunas `integracao_linhas.variante_key uuid NULL` e `integracao_linhas.tamanho_key text NULL`; índice único parcial
  `integracao_linhas_pai_unico (modelo_id, variante_key) WHERE tipo = 'pai'`; marcador do retrato `'v', 6` (era 5); helper
  `public._sku_config_sem_tamanho(_cfg jsonb) RETURNS jsonb` (`LANGUAGE sql IMMUTABLE`, INVOKER, `SET search_path TO 'public'`,
  REVOKE dos 3 + GRANT `service_role`); chave reservada nova `cor_chave` (5ª chave de identificação de TODO item = `variante_key`;
  `null` no produto sem cor×tamanho); `pagina.produtos` (nº de modelos da página); `versao` segue `1`; falta nova com `campo:
  'ref_sku'` e texto `'<N> cor(es) sem SKU até a cor (ex.: <cor>)'`; ordem das linhas `produto 0 · pai A · A×t1 · A×t2 · pai B · …`
  (`ordem` contínua, pai conta); Log `integrar` ganha `pais: N` e `sublinhas` passa a contar só `variante`.
- **SKU do PAI (dono 16/dez ~18h30):** `ref_sku` do pai = `_sku_resolver(_sku_config_sem_tamanho(v_skucfg), m.ref, cor, apelido, NULL,
  v_tipo, NULL) ->> 'sku'`; o helper remove APENAS a parte `tamanho` de `partes`, preserva a ordem e os separadores das demais e, quando
  o tamanho está no MEIO, religa `separadores['tamanho|<próx>']` como `separadores['<ant>|<próx>']` (as chaves antigas ficam inertes);
  `_cfg` NULL → NULL; `partes` não-array / sem `tamanho` / `[]` → `_cfg` intacto. NÃO reaproveitar nenhuma regra que trunque depois da cor.
- **Decisão A (P1):** SKU do pai vazio (`''`/NULL: sem REF, cor sem sigla, loja sem formato `partes` NULL/`[]`, ou `_sku_resolver` com
  `faltas` não vazia) ⇒ a falta acima, SÓ quando `ref_sku` está marcado. Nas 3 lojas com `partes` NULL isso vira falta em TODO
  produto com variantes quando `ref_sku` está marcado — comportamento pretendido pelo dono (zero efeito hoje: ninguém integra).
- **Textos PT-BR exatos:** IntegrarDialog/resumo: `Pais por cor N · Sublinhas M`; GerarJsonDialog (resultado): `N produtos · M pais por
  cor`; Log `integrar`: `Retrato com X campos + P pais por cor + S sublinhas` (sem `pais` no detalhe = texto de hoje); aba API, coluna
  `Linhas` → `Linhas (produto + pais + sublinhas)`; `erro-mensagem.ts` 23505 `integracao_linhas_pai_unico` → `Este produto já tem a linha de pai
  desta cor no espelho da Integração (só pode haver 1 por cor). Recarregue a tela e confira o estado do produto.`; cabeçalho por cor na
  tabela: célula de tipo `pai por cor`. Textos do Manual: ver T7 (verbatim lá). Recusas do banco (`RAISE … ERRCODE`) só ASCII.
- **Segurança (inv. 9/14):** helper novo IMMUTABLE INVOKER com REVOKE dos 3; funções redefinidas mantêm DEFINER/ACL de hoje (pós-condição
  prova); `_integracao_ler`/`integracao_gerar_json_ler` continuam EXECUTE só `service_role`/autenticado como hoje (a migration não mexe
  em GRANT, só no texto). Nenhum gatilho novo; a trava `trg_zz_integracao_trava*` não muda.
- **Site:** `montarResposta` continua PURA; `entregar()` continua colhendo fotos SÓ da linha `produto`; `validarFormato` fail-closed
  (500) — toda `pai`/`variante` exige `variante_key` string não vazia, pais sem repetição, toda `variante` com um `pai` da mesma
  `variante_key`; produto com ZERO variantes e zero pais = 1 pai "sem cor" montado da linha `produto` (D5). Testes de componente =
  `.test.ts` com `// @vitest-environment happy-dom` + `createRoot`/`act` (padrão `tests/unit/integracao-trava-tela.test.ts`); Testing
  Library NÃO está instalada; o vitest só coleta `tests/**/*.test.ts`.
- **Arquivos COMPARTILHADOS com E1/Entrada e regra de merge (branch alvo `grade/e1-grade-unica`):** `tests/integration/db.ts` (E1 e
  Entrada inserem ganchos ~linhas 304–330: nós só ACRESCENTAMOS o bloco `PAICOR_TXN` no FIM da cadeia, depois do `E1_TRAVA_TXN`; em
  conflito, manter os 3 blocos, Entrada → E1 → pai-cor) · `src/lib/erro-mensagem.ts` (E1 mexe: nós só 1 constante + 1 `if` logo abaixo
  da linha do `integracao_linhas_produto_unico`; manter ambos) · `CLAUDE.md` (E1 e Entrada mexem: nós só 1 parágrafo novo na inv. 14 e
  1 bullet no mapa "Deploys"; manter ambos) · `tests/integration/fotos-cor-catalogo-antidrift.test.ts` (E1 mexeu: NÃO tocar — o
  anti-drift novo vai em arquivo próprio) · `tests/README.md` (E1 mexeu: não tocar). Não tocar nada de `src/lib/plan-tecido/*`,
  `src/components/plan-tecido/*`, `src/lib/manual/conteudo/{criacao,entrada-saida,pcp-expedicao}.ts`, `src/lib/exportar/*`,
  `src/lib/entrada-sugestoes.ts`, `src/lib/meses-pt.ts` nem nas migrations/testes da E1/Entrada. Livres: tudo de `src/lib/integracao/`,
  `src/components/integracao/`, `src/lib/manual/conteudo/outros.ts`, `src/lib/import/fotos-cor/catalogo.ts` (só leitura aqui).
- **Deploy A conjunto (posição desta frente; o kit conjunto é do coordenador):** banco ANTES do site; as 3 migrations são INERTES para o
  site velho ENQUANTO não houver pai (Passo 0 exige 0 integrável/integrado). **ORDEM ÚNICA do Deploy A** (a canônica que a E1 fixou na revisão
  final dela, `4d8ed0b9`; Ruling P24 desta frente, 16/dez — a ordem que este plano trazia antes, "… pai-cor → SITE → E1 `170000` (correção) → E1 `180000`",
  está SUPERADA): E1 `130000 → 140000 → 150000 → 160000 → 170000 → 175000 → 176000` → autor (`_e1_autor_preencher_rodar()`) → correção
  (`_e1_correcao_rodar`, lista aprovada pelo dono e gerada DEPOIS do autor) → E1 `180000` (trava, horário calmo) → Entrada `250000 → 260000` →
  pai-cor `300000 → 310000 → 320000` (a `300000` em horário calmo) → **SITE por último** (o banco INTEIRO vai antes do site). Janela
  conhecida: marcar Integrável entre o banco e o site cria pais e a API VELHA responde 500 na RESPOSTA INTEIRA que contém esse produto
  (`validarFormato` lança por página, não só pelo produto) — publicar o site logo após. **Volta LIFO (a inversa):** SITE primeiro → pai-cor
  `320000_down` (3 textos ANTES) → `310000_down` (`DELETE FROM integracao_linhas WHERE tipo='pai'` ANTES de devolver os 3 textos ANTES; relata a
  contagem; recusa se a `320000` estiver viva — Ruling P7) → `300000_down` (recusa `paicor_down: N linhas pai vivas` se ainda houver pai; CHECK de
  volta a 2 valores; colunas/índice/helper ficam inertes) → `300000_down_drop` opcional, horário calmo (DROP INDEX + DROP COLUMN ×2 + DROP FUNCTION;
  AccessExclusive; exige `SET LOCAL app.confirmo_apagar_pai_cor='sim'` se alguém marcou Integrável depois da ida, porque as filhas gravam as
  colunas; mesma guarda LIFO do `310000_down`) → Entrada `260000_down → 250000_down` → E1 `180000_down` → … (o resto da volta da E1, no plano dela) →
  só então, se um dia, os inversos da tecav (`20261220110000_down`/`20261220100000_down`, cuja guarda exige o retrato 6727ce08 = o ANTES desta).
  Integrável marcado DEPOIS da ida (retrato `v=6`) e voltado pelo `310000_down` fica com retrato `v=6` (com as linhas `pai` DENTRO do jsonb) sem
  linhas `pai` em `integracao_linhas` — a API velha o entrega como hoje (fallback do produto); re-marcar refaz. ⚠️ Numa RE-IDA depois dessa volta o
  site novo acha "variante sem pai" e dá 500 nessa resposta até re-marcar (ou voltar) esses produtos: a re-ida repete o Passo 0 (que PARA com
  integrável ≠ 0) ou o dono decide re-marcar. O kit da frente: `savepoints/deploy-a-paicor-2026-12/kit/` (README-paicor.md, passo0-paicor.sql, pins-paicor.txt).
- **Processo:** `npx tsc --noEmit 2>&1 | grep TS2304` vazio antes de cada commit; `npm run build` em cópia separada só em T8 (a 5190
  vigia o checkout). Nunca matar 5173/5190/5199; nunca `rm -rf`; nunca `git stash`. Commit SEMPRE `git commit --only <arquivos> -m "…"`
  com o trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Tarefas `[BANCO · revisão Opus]`: revisão Opus própria
  antes da próxima; `[tela · revisão Sonnet]`: revisão Sonnet por tarefa; T8 = revisão final pelo OPUS (não Fable).

## Review Focus

1. **Legado: produto com variantes gravadas e NENHUMA linha `pai`** (integrado antes desta mudança, ou pai apagado pelo
   `310000_down` com o site novo no ar): `validarFormato` → 500 fail-closed, nunca "1 pai = produto" com variantes penduradas. → T4.
2. **Loja com `sku_config.partes` NULL/`[]` e `ref_sku` marcado:** todo produto com variantes ganha a falta `N cor(es) sem SKU até a cor
   (ex.: …)` e NÃO fica Integrável (decisão A); com `ref_sku` DESMARCADO nada muda. → T2.
3. **Acessórios (grade `UN`):** 1 pai por cor + 1 filho com `tamanho: "UN"`; nada especial, nenhuma falta nova. → T2 + T4.
4. **Variante sem cor (cor_id NULL):** pai com `cor_base: null`, `cor_chave = _sku_variante_key(NULL,NULL)`, falta "variante(s) sem cor
   base" como hoje; a API agrupa os filhos sob esse pai. → T2 + T4.
5. **Trocar Formato do SKU / sigla de cor depois de Integrável:** `retrato_difere` acende `sublinhas` (guarda `v>=6`), a API segue
   entregando o retrato; um gravado `v=5` contra o vivo `v=6` NÃO acende `sublinhas` em falso. → T3.

---

## Mapa de arquivos

- **Banco:** `supabase/migrations/20261231{300000,310000,320000}_integracao_pai_cor_{schema,retrato,ler}.sql` + `supabase/rollback/`
  `…300000_…_down.sql`, `…300000_…_down_drop.sql`, `…310000_…_down.sql`, `…320000_…_down.sql`; geradores
  `.superpowers/sdd/2026-12-16-integracao-pai-cor/mig/gen_{1,2,3}.py` (fora do git).
- **Harness/testes:** `tests/integration/paicor-helpers.ts` (NOVO), `tests/integration/db.ts` (gancho `PAICOR_TXN`),
  `tests/integration/integracao-12-pai-cor.test.ts` (NOVO), `tests/integration/sku-sem-tamanho-antidrift.test.ts` (NOVO),
  `tests/fixtures/sku-ate-cor-casos.ts` (NOVO), `tests/unit/sku-ate-cor-formato.test.ts` (NOVO), `tests/unit/integracao-resposta.test.ts`,
  `tests/unit/integracao-api.test.ts`, `tests/unit/integracao-produtos.test.ts`, `tests/unit/integracao-resumo.test.ts`,
  `tests/unit/integracao-nome-sublinha.test.ts` (+ fixture `nome-sublinha-casos.ts`), `tests/unit/integracao-log.test.ts`,
  `tests/unit/erro-mensagem-integracao.test.ts`, `tests/unit/integracao-produtos-tabela-pai.test.ts` (NOVO, happy-dom),
  `tests/unit/integracao-tela-fonte.test.ts`, `tests/unit/integracao-gerar-json.test.ts`; pinos listados nas Global Constraints.
- **Site:** `src/lib/integracao/api/{resposta.ts,rota.ts}`, `src/lib/integracao/{produtos.ts,resumo.ts,log.ts,api-tela.ts,gerar-json.ts}`,
  `src/components/integracao/{ProdutosTabela.tsx,IntegrarDialog.tsx,GerarJsonDialog.tsx,ApiAba.tsx,manual-conteudo.ts}`,
  `src/lib/erro-mensagem.ts`, `src/lib/manual/conteudo/outros.ts`, `CLAUDE.md`.
- **Kit (parte pai-cor):** `savepoints/deploy-a-paicor-2026-12/kit/{README-paicor.md,passo0-paicor.sql,pins-paicor.txt}` (T8).

---

### Task 0 (T0): Preparação — `.env`, baseline só leitura, pinos [só leitura] — ~0,5 h

**Files:** nenhum versionado. Scratch: `.superpowers/sdd/2026-12-16-integracao-pai-cor/{baseline.txt,pinos.txt,antes/}` (fora do git).

- [ ] **Passo 1:** `cp "/Users/sunglee/PLM + Criação/plm-pcp/.env" "<worktree>/.env" && chmod 600 "<worktree>/.env"`; `git -C <worktree>
  check-ignore .env` imprime `.env`. `git rev-parse --abbrev-ref HEAD` = `integracao/pai-por-cor`.
- [ ] **Passo 2 (banco, `BEGIN READ ONLY … ROLLBACK`):** gravar em `baseline.txt`: md5 dos 6 objetos que mudam + das 8 dependências
  (Global Constraints) via `md5(pg_get_functiondef(to_regprocedure('…')))`; `SELECT estado, count(*) FROM integracao_produtos GROUP BY 1`;
  `SELECT count(*) FROM integracao_linhas`; `pg_get_constraintdef` de `integracao_linhas_tipo_chk`; colunas de `integracao_linhas`;
  `sku_config->'partes'` por loja. **Esperado = os valores das Global Constraints; diferente ⇒ PARE e avise o coordenador** (outra
  frente mexeu ou a cópia foi atualizada).
- [ ] **Passo 3:** salvar o texto vivo das 6 funções em `antes/<fn>.raw.txt` (`psql -At -c "SELECT pg_get_functiondef(…)"`); md5 do
  arquivo = md5 do baseline.
- [ ] **Passo 4:** `grep -rn "1ac58b34\|6727ce08\|da016da4\|5fd15e4b\|31cfcae7\|5ba46a17" tests src CLAUDE.md` → `pinos.txt`; tem de bater
  com a lista das Global Constraints (novo achado ⇒ acrescentar à tarefa dona).
- [ ] **Passo 5:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/integracao-resposta.test.ts
  tests/unit/integracao-api.test.ts tests/unit/integracao-produtos.test.ts tests/unit/integracao-resumo.test.ts` → todos PASS (falha
  pré-existente = anotar em `baseline.txt`, não corrigir).

---

### Task 1 (T1): Banco — schema + helper `_sku_config_sem_tamanho` + anti-drift SQL×TS (`20261231300000_integracao_pai_cor_schema`) [BANCO · revisão Opus] — ~2,5 h

**Files:**
- Create: `supabase/migrations/20261231300000_integracao_pai_cor_schema.sql`, `supabase/rollback/20261231300000_integracao_pai_cor_schema_down.sql`,
  `supabase/rollback/20261231300000_integracao_pai_cor_schema_down_drop.sql`, `tests/fixtures/sku-ate-cor-casos.ts`,
  `tests/unit/sku-ate-cor-formato.test.ts`, `tests/integration/sku-sem-tamanho-antidrift.test.ts`, `tests/integration/paicor-helpers.ts`,
  `mig/gen_1.py` (fora do git)
- Modify: `tests/integration/db.ts` (bloco `PAICOR_TXN` APPEND depois do `E1_TRAVA_TXN`, antes de `await fn(client)`)

**Interfaces:**
- Produz `public._sku_config_sem_tamanho(_cfg jsonb) RETURNS jsonb` — regra "SKU do PAI" das Global Constraints. `LANGUAGE sql IMMUTABLE
  STRICT` (STRICT = `NULL → NULL`), `SET search_path TO 'public'`, `REVOKE ALL … FROM PUBLIC, anon, authenticated; GRANT EXECUTE … TO
  service_role`.
- Produz DDL: `ALTER TABLE public.integracao_linhas ADD COLUMN IF NOT EXISTS variante_key uuid, ADD COLUMN IF NOT EXISTS tamanho_key text`;
  CHECK `integracao_linhas_tipo_chk` = `CHECK (tipo = ANY (ARRAY['produto','pai','variante']))` (DROP CONSTRAINT IF EXISTS + ADD, só se
  ainda for o de 2 valores); `CREATE UNIQUE INDEX IF NOT EXISTS integracao_linhas_pai_unico ON public.integracao_linhas (modelo_id,
  variante_key) WHERE tipo = 'pai'`. Guarda: CHECK vivo com 2 OU 3 valores (outra definição = `paicor1_chk: definicao inesperada`,
  P0001, ASCII); helper ausente OU no md5 DEPOIS; índice ausente OU com a definição esperada. Travas: `ALTER TABLE` = AccessExclusive por
  ms em `integracao_linhas` (horário calmo; 55P03 = nada mudou).
- Produz harness: `paicor-helpers.ts` exporta `PAICOR_MIGS = ["supabase/migrations/20261231300000_…", "…310000_…", "…320000_…"]`,
  `PAICOR_DOWNS` (LIFO), `aplicaPaiCor(c: Client, ate: "300000" | "310000" | "320000" = "320000")` (arquivo ausente = no-op; usa
  `aplicarArquivo` de `mig-txn.ts`), `voltaPaiCorSePreciso(c)`, `paiCorViva(c, "300000"|…)`, `PAICOR_MD5` (preenchido pelos geradores:
  `antes`/`depois` de cada função). Gancho em `db.ts`: `if (process.env.PAICOR_TXN === "1") { const { aplicaPaiCor } = await
  import("./paicor-helpers"); await client.query("SET LOCAL lock_timeout = '3s'"); await aplicaPaiCor(client); }`.
- Produz fixture `tests/fixtures/sku-ate-cor-casos.ts`: `export const CASOS_SKU_SEM_TAMANHO: { nome: string; cfg: unknown; esperado:
  unknown; soSql?: boolean }[]` com, no mínimo: (a) `ref-cor_base-tamanho` (tamanho no FIM) → sem `tamanho`, separadores iguais; (b)
  `ref-tamanho-cor_base` (tamanho no MEIO, sep `ref|tamanho`="-", `tamanho|cor_base`="_") → `["ref","cor_base"]` + `ref|cor_base`="_";
  (c) `tamanho-ref-cor_base` (INÍCIO) → só remove; (d) `ref-cor_base-tamanho-cor_apelido` (parte DEPOIS da cor; meio) → `["ref","cor_base",
  "cor_apelido"]` + `cor_base|cor_apelido` herdado de `tamanho|cor_apelido`; (e) sem `tamanho` → igual; (f) `partes: []` → igual; (g)
  `partes` NULL → igual; (h) `soSql: true`: `["ref","cor_base","fornecedor","tamanho"]` e `["ref","tamanho","cor_base","fornecedor"]`
  (parte hipotética; o TS não roda); (i) `cfg` com `cor_no_nome` → preservado. Mais `CASOS_SKU_PAI: { cfg; ref; cor; apelido; tipo;
  esperadoSku }[]` (≥ 4: Ave Rara `VESU0012` Preto `PR` apelido `NT` → `VESU0012PRNT`; Loja Teste sem apelido; sem REF → `''`; cor sem
  sigla → `''`) para o lado SQL via `_sku_resolver` e o lado TS via `resolverSku`.

- [ ] **Passo 1: fixture + teste unit (falha: `formatoAteCor` ainda não é importado por este teste → escreve e roda)**
  `tests/unit/sku-ate-cor-formato.test.ts`: `it.each(CASOS_SKU_SEM_TAMANHO.filter(c => !c.soSql))("formatoAteCor %s")` →
  `expect(formatoAteCor(normalizarSkuConfig(c.cfg).valor!)).toEqual(normalizarSkuConfig(c.esperado).valor)`; `it.each(CASOS_SKU_PAI)`
  → `resolverSku({cfg: formatoAteCor(cfg), ref, cor, apelido, tamanhoKey: "", tipo, …}).sku === esperadoSku` (o executor confere a
  assinatura de `resolverSku` em `sku-montar.ts:199`). Run: `npx vitest run tests/unit/sku-ate-cor-formato.test.ts` → PASS (o TS já
  obedece a regra; este teste é o espelho que o SQL tem de bater).
- [ ] **Passo 2: teste de integração (falha: função inexistente)** `tests/integration/sku-sem-tamanho-antidrift.test.ts`
  (`describe.skipIf(!hasDb)`, `exigeBancoLocal()`, `withTx` + `aplicaPaiCor(c, "300000")`): `it.each(CASOS_SKU_SEM_TAMANHO)("SQL %s")` →
  `SELECT public._sku_config_sem_tamanho($1::jsonb)` `toEqual(esperado)` (jsonb → comparar objetos; casos `soSql` entram); `it.each(CASOS_SKU_PAI)`
  → `_sku_resolver(_sku_config_sem_tamanho($cfg), $ref, $cor, $apelido, NULL, $tipo, NULL) ->> 'sku'` = `esperadoSku`;
  `it("helper = Exportar nível 2: para toda loja da cópia com partes array, o cfg2 do Exportar (reproduzido pela consulta das linhas 199–216)
  é idêntico ao helper")`; `it("STRICT: NULL → NULL; partes não-array → intacto")`; `it("ACL: anon/authenticated sem EXECUTE; service_role com")`;
  `it("schema: colunas variante_key uuid / tamanho_key text nullable; CHECK com 3 valores; índice parcial com a definição esperada")`;
  `it("idempotente: aplicar 2× = mesmo md5/definições")`; `it("_down: recusa com 1 linha pai inserida à mão (paicor_down); sem pai → CHECK volta a 2
  valores e colunas/índice/helper ficam")`; `it("_down_drop: depois do _down, some índice, colunas e helper")`.
- [ ] **Passo 3: rodar** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/sku-sem-tamanho-antidrift.test.ts`
  → FAIL (42883 / arquivo ausente).
- [ ] **Passo 4: gerador `gen_1.py`** escreve migration + 2 inversos (cabeçalho `ACCEPTED-MD5` com o md5 DEPOIS do helper; guarda do `_down`:
  helper ausente ou DEPOIS, CHECK 2 ou 3; guarda do `_down_drop`: CHECK já com 2 valores e 0 linhas `pai`). Harness + gancho `db.ts`.
- [ ] **Passo 5: rodar** o teste do Passo 3 → PASS; `DATABASE_URL=… PAICOR_TXN=1 npx vitest run tests/integration/integracao-1-tabelas.test.ts`
  e `…integracao-2-retrato.test.ts` → PASS (o schema sozinho não muda comportamento).
- [ ] **Passo 6: revisão Opus** (guarda, ACL, idempotência, LIFO, anti-drift SQL×TS); corrigir; **Passo 7: commit**
  `git commit --only supabase/migrations/20261231300000_integracao_pai_cor_schema.sql supabase/rollback/20261231300000_integracao_pai_cor_schema_down.sql
  supabase/rollback/20261231300000_integracao_pai_cor_schema_down_drop.sql tests/fixtures/sku-ate-cor-casos.ts tests/unit/sku-ate-cor-formato.test.ts
  tests/integration/sku-sem-tamanho-antidrift.test.ts tests/integration/paicor-helpers.ts tests/integration/db.ts -m "feat(banco): Integracao pai por cor -
  schema de integracao_linhas (variante_key/tamanho_key, CHECK pai, indice) + helper _sku_config_sem_tamanho com anti-drift SQL x TS (20261231300000)"` (+ trailer).

---

### Task 2 (T2): Banco — retrato `v=6` com linhas `pai`, falta "sem SKU até a cor", `integracao_marcar`, `_integracao_exemplo` (`20261231310000_integracao_pai_cor_retrato`) [BANCO · revisão Opus] — ~3,5 h

**Files:**
- Create: `supabase/migrations/20261231310000_integracao_pai_cor_retrato.sql`, `supabase/rollback/20261231310000_integracao_pai_cor_retrato_down.sql`,
  `tests/integration/integracao-12-pai-cor.test.ts`, `mig/gen_2.py` (fora do git)
- Modify: `tests/integration/paicor-helpers.ts` (`PAICOR_MD5`), `tests/integration/ncm-helpers.ts:35` + `tests/integration/ncm-oito-digitos.test.ts:34`
  (`EXEMPLO_DEPOIS` → aceitar também o sucessor), `tests/fixtures/nome-sublinha-casos.ts` + `tests/unit/integracao-nome-sublinha.test.ts`
  (≥ 3 casos com `tam: null` E apelido/cor presentes — hoje só 2 casos têm `tam: null`), `tests/integration/integracao-8-nome-cor.test.ts`
  (roda a fixture ampliada; o pino `_integracao_ler` ali só muda em T3)

**Interfaces:**
- Consome T1 (colunas, CHECK, helper). Guarda da ida: T1 aplicada (coluna `variante_key` existe, CHECK 3 valores, helper no md5 DEPOIS) +
  as 3 funções no ANTES ou no DEPOIS + dependências por md5 completo (`_integracao_valores`, `_integracao_nome_sublinha`,
  `_integracao_titulo_sublinha`, `_sku_resolver`, `_sku_variante_key`, `_skus_calc_ref_tipo`).
- Produz `_integracao_retrato_core` DEPOIS: no loop das sublinhas, quando `s.variante_key IS DISTINCT FROM v_vk_atual`, emite ANTES da
  variante a linha `jsonb_build_object('tipo','pai','ordem',v_n,'variante_key',s.variante_key,'tamanho_key',NULL,'valores',v_pai,'fotos','[]')`
  (incrementando `v_n`), com `v_pai` montado por `FOREACH c IN ARRAY v_campos`: `nome` → `_integracao_nome_sublinha(m.nome, s.cor_nome,
  s.apelido_nome, NULL, v_modo)`; `ref_sku` → `v_sku_cor` = `_sku_resolver(_sku_config_sem_tamanho(v_skucfg), m.ref, <cor jsonb>, <apelido
  jsonb>, NULL, v_tipo, NULL) ->> 'sku'` (os jsonb de cor/apelido na MESMA forma `{'id','nome','sigla'}` do Exportar 503–507; o executor
  obtém `cor_id`/`apelido_id`/siglas pela MESMA origem que `_skus_calc_ref_tipo` usa — confere no texto vivo e documenta no gerador);
  `cor_base`/`cor_apelido` → a MESMA expressão da linha `variante`; `tamanho` → `null`; `titulo` → `_integracao_titulo_sublinha(v_prod ->>
  'titulo', s.cor_nome, s.apelido_nome, v_modo)`; `foto` → `'[]'`; `aviamentos` → NÃO entra na linha `pai` (o site copia da linha
  `produto`); demais chaves → `v_prod -> c` (herdadas). `v_pais` acumula `{'variante_key','variante_ordem','cor_nome','apelido_nome',
  'sku_cor','nome','titulo'}` por pai. Falta: se `'ref_sku' = ANY(v_campos)` e (`nullif(v_sku_cor,'') IS NULL` OU `_sku_resolver(...) ->
  'faltas'` não vazia) ⇒ conta `v_sem_skucor` e guarda o 1º `cor_nome` (ou `'sem cor'`) em `v_ex_skucor`; depois do loop: `IF v_sem_skucor
  > 0 THEN v_faltas := v_faltas || … ('campo','ref_sku','texto', v_sem_skucor || ' cor(es) sem SKU até a cor (ex.: ' || v_ex_skucor || ')')`.
  Retorno: `'v', 6`; `'pais', v_pais` como chave IRMÃ de `'meta'`. Produto sem variantes (`v_n = 0`): NENHUMA linha `pai`, `pais = []`.
- Produz `integracao_marcar` DEPOIS: o INSERT ganha `variante_key, tamanho_key` = `nullif(l.x ->> 'variante_key','')::uuid, l.x ->> 'tamanho_key'`;
  o Log `integrar` grava `'sublinhas', (SELECT count(*) … WHERE x->>'tipo'='variante')`, `'pais', (… 'pai')`. Nada mais muda.
- Produz `_integracao_exemplo` DEPOIS (IMMUTABLE; R7): por produto, 1 linha `pai` `{'tipo':'pai','variante_key': md5('exemplo-pai-' ||
  v_i)::uuid, 'tamanho_key': null, 'valores': …}` com `nome` = `v_nome || ' Cor Exemplo'`, `ref_sku` = `v_ref || '-COR'`, `cor_base`
  `'Cor Exemplo'`, `cor_apelido` `'Apelido Exemplo'`, `tamanho` null, `titulo` = o mesmo `_integracao_titulo_sublinha(...)` das filhas;
  as 2 variantes P/M ganham `'variante_key'` (o MESMO uuid) e `'tamanho_key'` = `v_tam`. Ordem: produto, pai, P, M.
- `_down`: guarda (3 funções no DEPOIS ou ANTES); `DELETE FROM public.integracao_linhas WHERE tipo = 'pai'` com `RAISE NOTICE 'paicor2_down:
  % linhas pai apagadas'`; devolve os 3 textos ANTES (md5 6727ce08 / da016da4 / 31cfcae7 na pós-condição).

- [ ] **Passo 1: fixture do nome** — acrescentar a `CASOS_NOME_SUBLINHA`: `{nome:"Vestido Suelen", base:"Preto", apelido:"Noite", tam:null,
  modo:"cor_base"}` → `"Vestido Suelen Preto"`; o mesmo com `modo:"cor_apelido"` → `"Vestido Suelen Noite"`; `{…, base:null, apelido:null,
  tam:null}` → `"Vestido Suelen"`. Run `npx vitest run tests/unit/integracao-nome-sublinha.test.ts` → PASS (TS já aceita).
- [ ] **Passo 2: teste de integração (falha: retrato ainda `v=5`, sem pai)** `tests/integration/integracao-12-pai-cor.test.ts` (`withTx` +
  `aplicaPaiCor(c,"310000")`; dados: `modeloInterno(...)` de `integracao-helpers` + helpers da T1; loja de teste com `partes
  ["ref","cor_base","tamanho"]` e 2 cores × 2 tamanhos com grade > 0 e SKUs gravados): `it("retrato v=6: linhas = produto 0 · pai A 1 ·
  A×t1 2 · A×t2 3 · pai B 4 · …; pai com tamanho_key null, tamanho null, ref_sku = SKU sem tamanho, nome = nome + cor, titulo R8, cor
  igual às filhas, fotos []; filhos iguais aos de hoje; pais[] com 2 entradas")`; `it("herdados: preco_venda/ncm/descricao/… do pai = os do
  produto")`; `it("aviamentos NÃO na linha pai do retrato")`; `it("produto sem cor×tamanho: nenhuma linha pai, pais = []")`;
  `it("Acessórios UN: 1 pai + 1 filho tamanho 'UN'")`; `it("variante sem cor: pai cor_base null, variante_key = _sku_variante_key(NULL,NULL)")`;
  `it("decisão A: loja com partes NULL + ref_sku marcado → falta '2 cor(es) sem SKU até a cor (ex.: Preto)' e completo=false; ref_sku
  desmarcado → sem a falta")`; `it("cor sem sigla / sem REF → falta com N certo e exemplo da 1ª cor")`; `it("marcar grava integracao_linhas
  com variante_key/tamanho_key (pai e variante), produto com NULL/NULL; Log integrar detalhe {campos, pais: 2, sublinhas: 4}")`;
  `it("índice pai único: 2º INSERT pai da mesma cor → 23505 integracao_linhas_pai_unico")`; `it("_integracao_exemplo: 2 produtos × (pai +
  P + M) com variante_key igual nos 3 e md5(...)::uuid estável entre chamadas")`; `it("assinatura HMAC inclui o pai: mudar a sigla da cor
  muda a assinatura")`; `it("_down: apaga os pais gravados, devolve os 3 md5 ANTES; variante_key das variantes fica (coluna inerte)")`.
- [ ] **Passo 3: rodar** `DATABASE_URL=… npx vitest run tests/integration/integracao-12-pai-cor.test.ts` → FAIL.
- [ ] **Passo 4: gerador `gen_2.py`** (troca de texto exata sobre `antes/*.raw.txt`; `PAICOR_MD5` atualizado; pinos `EXEMPLO_DEPOIS` em
  `ncm-*` → `[31cfcae7, <novo>]`).
- [ ] **Passo 5: rodar** Passo 3 → PASS; suítes antigas no estado DEPOIS, uma por vez: `DATABASE_URL=… PAICOR_TXN=1 npx vitest run
  tests/integration/integracao-2-retrato.test.ts`, `…-3-estados`, `…-4-trava`, `…-8-nome-cor`, `…-9-tres-campos`, `…-tecav`,
  `…-versao-integrada`, `…-r14-sku-sublinhas-voltar`, `…/ncm-oito-digitos` → PASS (mudança de asserção SÓ onde o spec manda — ex.
  contagem de linhas/`sublinhas` do Log — citada no commit).
- [ ] **Passo 6: revisão Opus** (fonte da cor/sigla do pai = a de `_skus_calc_ref_tipo`; falta só com `ref_sku` marcado; `v_n` contínuo;
  `IMMUTABLE` do exemplo; `DELETE` no `_down`); corrigir; **Passo 7: commit** `git commit --only <migration> <down>
  tests/integration/integracao-12-pai-cor.test.ts tests/integration/paicor-helpers.ts tests/integration/ncm-helpers.ts
  tests/integration/ncm-oito-digitos.test.ts tests/fixtures/nome-sublinha-casos.ts -m "feat(banco): Integracao pai por cor - retrato v=6 com
  linha pai por cor, falta sem SKU do pai (decisao A), marcar grava variante_key, exemplo com pai (20261231310000)"` (+ trailer).

---

### Task 3 (T3): Banco — `_integracao_ler`, `integracao_gerar_json_ler`, `integracao_listar` (`20261231320000_integracao_pai_cor_ler`) [BANCO · revisão Opus] — ~2 h

**Files:**
- Create: `supabase/migrations/20261231320000_integracao_pai_cor_ler.sql`, `supabase/rollback/20261231320000_integracao_pai_cor_ler_down.sql`, `mig/gen_3.py`
- Modify: `tests/integration/integracao-12-pai-cor.test.ts` (bloco "leitura"), `tests/integration/paicor-helpers.ts`,
  `tests/integration/integracao-11-gerar-json.test.ts:26,36` (`lerIda` e DEPS `_integracao_ler` → aceitar sucessor; o anti-drift de texto da
  CTE compara os 2 trechos NOVOS), `tests/integration/integracao-10-api-loja.test.ts:21`, `tests/integration/integracao-8-nome-cor.test.ts:61`,
  `tests/integration/urgb-dados.ts:105`

**Interfaces:**
- Consome T1 + T2 (guarda exige o retrato no DEPOIS da T2 e a coluna `variante_key`).
- Produz `_integracao_ler` e `integracao_gerar_json_ler` DEPOIS: o `jsonb_build_object` da linha passa a `('tipo', l.tipo, 'loja_nome',
  l.loja_nome, 'variante_key', l.variante_key, 'tamanho_key', l.tamanho_key, 'valores', …)` — ESPELHO byte a byte nas 2 (o teste 11 compara
  o trecho). Página, cursor, `n_total`, reprovado, `_integracao_valores`: iguais.
- Produz `integracao_listar` DEPOIS: nas CTEs `g`/`h` do `EXCEPT`, `WHERE l.v ->> 'tipo' = 'variante'` → `WHERE l.v ->> 'tipo' = ANY (CASE WHEN
  coalesce((r.ip_retrato ->> 'v')::int, 1) >= 6 THEN ARRAY['pai','variante'] ELSE ARRAY['variante'] END)` nas DUAS CTEs (compara igual com
  igual; `tamanho_key` NULL do pai entra na chave `(vk, tk)`); o objeto do produto ganha `'pais', v_ret -> 'pais'` ao lado de `'sublinhas'`.
- `_down`: 3 textos ANTES (1ac58b34 / 5ba46a17 / 5fd15e4b).

- [ ] **Passo 1: testes (falham)** em `integracao-12-pai-cor.test.ts`, `describe("leitura", …)` com `aplicaPaiCor(c,"320000")`:
  `it("_integracao_ler (modo normal, via _integracao_ler_loja com chave de teste): cada linha traz tipo/variante_key/tamanho_key; pai
  tamanho_key null; produto null/null; página conta PRODUTOS (limite 1 com produto de 2 cores → 1 produto, 7 linhas, proximo_cursor)")`;
  `it("modo teste: o exemplo chega com pai + 2 variantes com variante_key")`; `it("integracao_gerar_json_ler: mesmas linhas/chaves que
  _integracao_ler para os mesmos ids")`; `it("listar: pais[] com {variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome,
  titulo}")`; `it("listar: integrável v=6 + mudar sigla_sku da cor → retrato_difere contém 'sublinhas'; retrato gravado v=5 (inserido à
  mão) contra o vivo → NÃO contém 'sublinhas' por causa do pai")`; `it("md5 DEPOIS das 3 = PAICOR_MD5; ACL inalterada")`; `it("_down: 3
  md5 ANTES")`.
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: gerador `gen_3.py`**; pinos sucessor nos 5 arquivos. **Passo 4: rodar** → PASS; depois, uma por
  vez com `PAICOR_TXN=1`: `integracao-6-api`, `integracao-10-api-loja`, `integracao-11-gerar-json` (anti-drift da CTE atualizado),
  `integracao-7-acl-voltas`, `integracao-permissao-super`, `bk-4-integracao-indice` → PASS.
- [ ] **Passo 5: revisão Opus** (espelho das 2 CTEs; guarda `v>=6` nas DUAS CTEs; LIFO 320000 → 310000 → 300000 provado no teste de volta
  inteira `voltaPaiCorSePreciso`); **Passo 6: commit** `git commit --only <migration> <down> tests/integration/integracao-12-pai-cor.test.ts
  tests/integration/paicor-helpers.ts tests/integration/integracao-11-gerar-json.test.ts tests/integration/integracao-10-api-loja.test.ts
  tests/integration/integracao-8-nome-cor.test.ts tests/integration/urgb-dados.ts -m "feat(banco): Integracao pai por cor - _integracao_ler e
  gerar_json_ler devolvem variante_key/tamanho_key, listar acende sublinhas pelo pai (v>=6) e devolve pais (20261231320000)"` (+ trailer).

---

### Task 4 (T4): Site — API: `montarResposta` por cor, `cor_chave`, `pagina.produtos`, `validarFormato` fail-closed [tela · revisão Sonnet] — ~2 h

**Files:**
- Modify: `src/lib/integracao/api/resposta.ts`, `src/lib/integracao/api/rota.ts` (`validarFormato` 113–132; `entregar` NÃO muda a coleta de fotos),
  `tests/unit/integracao-resposta.test.ts`, `tests/unit/integracao-api.test.ts`

**Interfaces:**
- Consome T3: `linhas[]` com `tipo: "produto"|"pai"|"variante"`, `variante_key`, `tamanho_key`.
- Produz tipos: `ProdutoLer.linhas[]: { tipo: "produto" | "pai" | "variante"; loja_nome?; valores: unknown[]; aviamentos?: unknown;
  variante_key?: string | null; tamanho_key?: string | null }`; `ItemApi = { produto_id; cor_chave: string | null; loja_id; loja_nome;
  integrado_em; [campo]: unknown }` (ordem das chaves: `produto_id, cor_chave, loja_id, loja_nome, integrado_em, …campos`); `PaginaApi =
  { limite: number; maximo: number; produtos: number }`; `CHAVES_RESERVADAS` += `"cor_chave"`.
- Produz `montarResposta(r, o)`: para cada `p` incluído: `linhaProduto`, `pais = linhas.filter(tipo==="pai")`; se `pais.length === 0` → 1
  `ProdutoApi` = `item(p, integradoEm, linhaProduto, true, null)` + `aviamentos` + `variantes` = TODAS as linhas `variante` (comportamento de
  hoje, D5 — a rota já barrou variantes sem pai); senão, 1 `ProdutoApi` por pai: `item(p, integradoEm, linhaPai, true, pai.variante_key)` com
  `foto` lida de `linhaProduto` (mesma regra m2: `null` preservado; lista de links no pai) e `aviamentos` copiados de `linhaProduto`;
  `variantes` = linhas `variante` com `variante_key === pai.variante_key`, cada uma com `cor_chave = variante_key` e `foto: []`.
  `pagina: r.pagina ? { limite, maximo, produtos: <nº de modelos incluídos> } : null`.
- Produz `validarFormato` (lança → 500): `tipo ∈ {produto, pai, variante}`; `nProduto === 1`; toda `pai`/`variante` com
  `typeof variante_key === "string" && variante_key !== ""` (`"formato invalido: variante_key"`); `variante_key` dos pais sem repetição
  (`"formato invalido: pai repetido"`); toda `variante` com um `pai` da mesma `variante_key` (`"formato invalido: variante sem pai"`).

- [ ] **Passo 1: testes (falham)** em `integracao-resposta.test.ts`: `it("pai por cor: 1 objeto por pai, cor_chave = variante_key no pai e nas
  filhas, filhas agrupadas, foto do pai = links da linha produto, [] nas filhas, aviamentos copiados em cada pai, pagina.produtos = nº de
  modelos (2 pais do mesmo modelo contam 1)")`; `it("sem pai e sem variantes: 1 objeto do produto com cor_chave null, variantes []")`;
  `it("m2 preservado: foto null no retrato → null no pai e nas filhas")`; `it("cor_chave em chaves_colunas nunca sobrescreve a identificação")`;
  `it("ordem das chaves do item: produto_id, cor_chave, loja_id, loja_nome, integrado_em, depois os campos")`. Em `integracao-api.test.ts`
  (via `tratarRequisicao` com `ler` mockado, como os testes vizinhos): `it("pai repetido → 500 erro_interno, confirmar NUNCA chamado")`;
  `it("variante sem pai (legado com variantes) → 500")`; `it("pai/variante sem variante_key → 500")`; `it("chaves_colunas com cor_chave → 500")`;
  `it("produto com zero variantes e zero pais → 200 com 1 objeto cor_chave null")`; `it("Acessórios: pai + 1 filha tamanho UN → 200")`.
- [ ] **Passo 2: rodar** `npx vitest run tests/unit/integracao-resposta.test.ts tests/unit/integracao-api.test.ts` → FAIL. **Passo 3:
  implementar** em `resposta.ts`/`rota.ts` (cabeçalho do arquivo ganha o parágrafo "pai por cor"). **Passo 4: rodar** → PASS;
  `npx tsc --noEmit 2>&1 | grep TS2304` vazio (o `ExemploDialog`/`manual-conteudo.ts` compilam com `pagina.produtos`? — se `respostaExemplo`
  quebrar o tipo, ajuste mínimo ali é da T7; aqui só o necessário para compilar).
- [ ] **Passo 5: revisão Sonnet; commit** `git commit --only src/lib/integracao/api/resposta.ts src/lib/integracao/api/rota.ts
  tests/unit/integracao-resposta.test.ts tests/unit/integracao-api.test.ts -m "feat(api): Integracao pai por cor - 1 objeto por cor com cor_chave,
  pagina.produtos, validarFormato fail-closed para pai repetido/variante sem pai"` (+ trailer).

---

### Task 5 (T5): Site — parser do retrato (3 tipos), resumo "Pais por cor", Gerar JSON, Log, aba API, erro 23505 [tela · revisão Sonnet] — ~2 h

**Files:**
- Modify: `src/lib/integracao/produtos.ts` (`LinhaRetrato.tipo`, `retratoDe` ~224, `ProdutoLista` + `produtoDe`), `src/lib/integracao/resumo.ts`,
  `src/components/integracao/IntegrarDialog.tsx`, `src/lib/integracao/gerar-json.ts`, `src/components/integracao/GerarJsonDialog.tsx`,
  `src/lib/integracao/log.ts:50`, `src/components/integracao/ApiAba.tsx:209`, `src/lib/erro-mensagem.ts` (abaixo de 421/506),
  `tests/unit/integracao-produtos.test.ts`, `tests/unit/integracao-resumo.test.ts`, `tests/unit/integracao-gerar-json.test.ts`,
  `tests/unit/integracao-log.test.ts`, `tests/unit/erro-mensagem-integracao.test.ts`

**Interfaces:**
- Produz `LinhaRetrato.tipo: "produto" | "pai" | "variante"`; `retratoDe`: `tipo: l.tipo === "pai" ? "pai" : l.tipo === "variante" ? "variante" :
  "produto"` (R3 — a linha `pai` NUNCA vira "produto"); `export type PaiCor = { varianteKey: string; varianteOrdem: number | null; corNome:
  string | null; apelidoNome: string | null; skuCor: string | null; nome: string | null; titulo: string | null }`; `ProdutoLista.pais: PaiCor[]`
  lido de `o.pais` (tolerante: ausente = `[]`). `linhasVariante` continua `tipo === "variante"` (pai não vira sublinha nem entra na
  ordenação "soVariante").
- Produz `LinhaPrevia.tipo` += `"pai"`; `ResumoIntegrar.pais: number` (= linhas `pai` dos que entram); IntegrarDialog mostra
  `Pais por cor {pais} · Sublinhas {sublinhas}` onde hoje mostra as sublinhas.
- Produz `resumoResultadoGerarJson(novos, relidos, fora)` inalterada + linha nova no resultado do GerarJsonDialog:
  `${json.pagina?.produtos ?? 0} produtos · ${json.produtos.length} pais por cor` (helper puro `resumoPaisGerarJson(produtos: number, pais:
  number): string` em `gerar-json.ts`).
- Produz `log.ts` caso `integrar`: `d.pais !== undefined` → `Retrato com X campos + P pais por cor + S sublinhas`; sem `pais` → texto de hoje.
  `ApiAba` cabeçalho `Linhas` → `Linhas (produto + pais + sublinhas)`. `erro-mensagem.ts`: `TEXTO_INTEGRACAO_PAI_DUPLICADO` (texto das Global
  Constraints) + `if (code === "23505" && msg.includes("integracao_linhas_pai_unico")) return TEXTO_INTEGRACAO_PAI_DUPLICADO;`.

- [ ] **Passo 1: testes (falham)** `integracao-produtos.test.ts`: `it("R3: linha tipo 'pai' no vivo/retrato vira tipo 'pai' (não 'produto');
  linhasVariante ignora o pai; acessores soVariante leem a 1ª variante")`, `it("pais[] lido de o.pais; ausente = []")`;
  `integracao-resumo.test.ts`: `it("pais conta as linhas pai; sublinhas só as variante")`; `integracao-gerar-json.test.ts`:
  `it("resumoPaisGerarJson(1, 3) = '1 produtos · 3 pais por cor'")` (singular/plural: `1 produto · 1 pai por cor`); `integracao-log.test.ts`:
  2 casos (com e sem `pais`); `erro-mensagem-integracao.test.ts`: `it("23505 integracao_linhas_pai_unico → texto")`.
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: implementar.** **Passo 4: rodar** os 5 arquivos + `tests/unit/integracao-tela-fonte.test.ts`
  `tests/unit/integracao-produtos-ordenacao.test.ts` → PASS; `grep TS2304` vazio.
- [ ] **Passo 5: revisão Sonnet; commit** `git commit --only src/lib/integracao/produtos.ts src/lib/integracao/resumo.ts src/components/integracao/IntegrarDialog.tsx
  src/lib/integracao/gerar-json.ts src/components/integracao/GerarJsonDialog.tsx src/lib/integracao/log.ts src/components/integracao/ApiAba.tsx
  src/lib/erro-mensagem.ts tests/unit/integracao-produtos.test.ts tests/unit/integracao-resumo.test.ts tests/unit/integracao-gerar-json.test.ts
  tests/unit/integracao-log.test.ts tests/unit/erro-mensagem-integracao.test.ts -m "feat(integracao): pai por cor - parser do retrato com 3 tipos,
  resumo Pais por cor, contador do Gerar JSON, Log e aba API, erro do indice pai unico"` (+ trailer).

---

### Task 6 (T6): Site — Integração › Produtos: sublinhas agrupadas sob um cabeçalho por cor [tela · revisão Sonnet] — ~1,5 h

**Files:**
- Modify: `src/components/integracao/ProdutosTabela.tsx` (bloco `{aberto && subs.map(...)}` ~172–190)
- Create: `tests/unit/integracao-produtos-tabela-pai.test.ts` (`// @vitest-environment happy-dom`)

**Interfaces:**
- Consome `ProdutoLista.pais` (T5) e `linhasVariante(p)`.
- Produz: ao expandir, as sublinhas ficam agrupadas por `varianteKey` na ordem em que aparecem; antes de cada grupo, 1 `<tr>` de cabeçalho
  (`key={`${p.modeloId}:pai:${varianteKey}`}`, classe de fundo distinta das sublinhas, `data-testid="pai-cor"`) com: célula de tipo
  `pai por cor`; SKU do pai (`pais.find(k => k.varianteKey === varianteKey)?.skuCor ?? "—"`); nome do pai; título do pai; cor (`corNome`
  + apelido pelo `corApelidoLabel`). Nada editável; o "i" de sublinhas (`colunaAvisoSublinhas`) continua onde está. Produto SEM `pais`
  (`[]`): comporta-se como hoje (sem cabeçalho). A tabela continua 1 linha por PRODUTO; ordenação intacta.

- [ ] **Passo 1: teste (falha)** — render real (`createRoot` + `act`, molde `integracao-trava-tela.test.ts:44-50`) de `ProdutosTabela` com 1 produto,
  2 cores × 2 tamanhos e `pais` preenchido, estado aberto: `expect(container.querySelectorAll('[data-testid="pai-cor"]').length).toBe(2)`;
  texto do 1º cabeçalho contém `VESU0012PR` e `Vestido Suelen Preto`; as 2 sublinhas da cor A vêm DEPOIS do cabeçalho A e ANTES do B
  (comparar índices no `querySelectorAll("tr")`); nenhum `input` dentro do `tr` do pai; `pais: []` → 0 cabeçalhos e 4 sublinhas.
- [ ] **Passo 2: rodar** `npx vitest run tests/unit/integracao-produtos-tabela-pai.test.ts` → FAIL. **Passo 3: implementar.** **Passo 4: rodar** →
  PASS; `npx vitest run tests/unit/integracao-celula.test.ts tests/unit/integracao-tela-fonte.test.ts tests/unit/integracao-produtos-ordenacao.test.ts`
  → PASS; `npx vitest run tests/unit/ui-padroes-antidrift.test.ts` → PASS (cor só por token).
- [ ] **Passo 5: revisão Sonnet; commit** `git commit --only src/components/integracao/ProdutosTabela.tsx tests/unit/integracao-produtos-tabela-pai.test.ts
  -m "feat(integracao): pai por cor - sublinhas agrupadas sob cabecalho por cor na aba Produtos"` (+ trailer).

---

### Task 7 (T7): Manual da API + 2 frases (Exportar/Importar) + CLAUDE.md inv. 14 + mapa de impacto [tela · revisão Sonnet] — ~1,5 h

**Files:**
- Modify: `src/components/integracao/manual-conteudo.ts`, `src/lib/manual/conteudo/outros.ts:239,402`, `CLAUDE.md` (inv. 14 + mapa "Deploys
  50º–61º"; linha 1318), `tests/unit/integracao-resposta.test.ts` (parte do Manual/`respostaExemplo`), `tests/unit/integracao-r8-front.test.ts`
  se citar textos mudados

**Textos (verbatim):**
- `TEXTO_IDENTIFICACAO` = `Identifique o PAI (uma cor do produto) por produto_id + cor_chave — os dois são fixos, e a cor_chave é a mesma em
  todos os tamanhos daquela cor — e a VARIANTE (um tamanho) por produto_id + SKU (campo ref_sku dentro de variantes), nunca pelo nome ou pelo
  título. A mesma REF/SKU pode aparecer em dois produtos diferentes (réplicas, por desenho): a chave de ligação é sempre produto_id + cor_chave
  no pai e produto_id + SKU na variante. Por isso, mantenha o campo REF / SKU marcado em Campos da API.`
- `TEXTO_FORMATO_OBJETOS` = `Cada item de produtos é UMA COR de um produto (o pai), com os campos em chave-valor (ex.: nome → Saia Marola Preto,
  ref_sku → SAMA0019PR, que é o SKU da loja sem a parte do tamanho) e os tamanhos daquela cor dentro de variantes (um por tamanho, no mesmo
  formato chave-valor, com o SKU completo). Um produto com 3 cores vem como 3 itens, sempre na mesma página (um produto nunca é dividido entre
  páginas); produto sem cor e sem tamanho vem como 1 item com cor_chave vazio (null) e variantes vazio ([]). As chaves são fixas do sistema
  (minúsculas, sem acento) — veja a tabela de chaves abaixo.`
- Tabela da resposta — `pagina`: `{limite, maximo, produtos} — limite = quantos PRODUTOS por página ESTA resposta usou; maximo = o máximo que a
  loja permite HOJE (pode mudar); produtos = quantos produtos (modelos) vieram nesta página. produtos[] pode trazer MAIS itens que limite: é um
  item por COR de cada produto`; `produtos[]`: `UM objeto por COR de cada produto (o pai): produto_id, cor_chave, loja_id, loja_nome,
  integrado_em + os campos em chave-valor (nome com a cor; ref_sku = o SKU da loja sem a parte do tamanho) + variantes. Produto sem cor × tamanho
  = 1 objeto com cor_chave null`; `produtos[].variantes[]`: `os tamanhos daquela cor (um por tamanho), no MESMO formato: produto_id, cor_chave,
  loja_id, loja_nome, integrado_em + os campos em chave-valor (ref_sku = o SKU completo); [] quando o produto não tem variantes`; linha NOVA
  `cor_chave`: `código FIXO da cor do produto (o mesmo no pai e em todas as variantes daquela cor; null no produto sem cor) — com produto_id, é
  a chave de ligação do pai`.
- FAQ (2 novas): `Por que vieram mais itens em produtos[] do que o limite?` → `Porque cada COR de um produto é um item (o pai). limite e
  pagina.produtos contam PRODUTOS; um produto com 3 cores vem como 3 itens, sempre na mesma página (um produto nunca é dividido entre páginas).`;
  `E um produto sem cor nem tamanho?` → `Vem como 1 item com cor_chave null, tamanho null, ref_sku igual à REF e variantes vazio ([]).`
- Checklist (+2): `Guardo o produto_id e a cor_chave de cada pai no meu sistema.`; `Sei que produtos[] pode ter mais itens que limite (um por cor).`
- Exemplos JS/Python: `console.log(produto.produto_id, produto.cor_chave, produto.nome)` / `print(produto["produto_id"], produto["cor_chave"],
  produto.get("nome"))`. `respostaExemplo`: a `RespostaLer` fictícia ganha 1 linha `pai` por produto + `variante_key` nas variantes e
  `pagina.produtos`; `ExemploDialog` herda de `montarResposta` (nada a fazer).
- `outros.ts:239` (Exportar, ajuda "SKU · Até cor"): acrescentar ao fim do 1º parágrafo ` O SKU do nível Até cor é o mesmo SKU do pai da
  Integração/API: o Formato do SKU da loja sem a parte do tamanho.`; `outros.ts:402` (Importar fotos por cor): `… no nível “Até cor”` →
  `… no nível “Até cor” (e o SKU do pai da Integração/API)`.
- CLAUDE.md inv. 14: parágrafo novo **"Release PC — pai por cor (dez/2026; `20261231300000` + `310000` + `320000`; spec
  `docs/superpowers/specs/2026-12-16-integracao-pai-por-cor-design.md`, plano `docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md`)"**
  com: decisões 1–3 + P1=A + regra do SKU do pai; linha `pai`, `v=6`, colunas/CHECK/índice, helper, `cor_chave`, `pagina.produtos`, `versao 1`;
  md5 ANTES → DEPOIS das 6 funções (o texto "`_integracao_ler` NÃO foi redefinida, md5 1ac58b34" da A2 passa a "redefinida pela Release PC,
  md5 <novo>"); volta LIFO; impacto cruzado (Exportar/Importar/Dashboard/Regerar/trava). Bullet no mapa de deploys (Deploy A).
- Rodar `python3 "/Users/sunglee/PLM + Criação/ferramentas/mapa-impacto.py"` (uso no cabeçalho do script) para `integracao_linhas`,
  `_integracao_retrato_core`, `sku_config` → colar a saída resumida no fim deste plano (seção Rulings) e conferir que não há leitor fora do
  mapa "Impacto cruzado" do spec.

- [ ] **Passo 1: testes (falham)** em `integracao-resposta.test.ts` (parte Manual): `it("textos novos: TEXTO_IDENTIFICACAO cita cor_chave;
  TEXTO_FORMATO_OBJETOS cita 'UMA COR'; tabela tem a linha cor_chave e pagina com produtos; FAQ 'mais itens'; checklist cor_chave")`;
  `it("respostaExemplo('normal'): 1º item tem cor_chave string, variantes[0].cor_chave igual, pagina.produtos = 1; 'teste' idem")`;
  `it("ManualAba renderiza (happy-dom) sem erro com os textos novos")` (molde já no arquivo).
- [ ] **Passo 2: rodar** → FAIL. **Passo 3: implementar** (Manual, `outros.ts`, CLAUDE.md). **Passo 4: rodar** `npx vitest run
  tests/unit/integracao-resposta.test.ts tests/unit/integracao-r8-front.test.ts tests/unit/manual-estrutura.test.ts` → PASS; `grep TS2304` vazio.
- [ ] **Passo 5: revisão Sonnet; commit** `git commit --only src/components/integracao/manual-conteudo.ts src/lib/manual/conteudo/outros.ts CLAUDE.md
  tests/unit/integracao-resposta.test.ts -m "docs(integracao): pai por cor - Manual da API (cor_chave, pagina.produtos, FAQ), frases do Exportar e
  Importar fotos, CLAUDE.md invariante 14"` (+ trailer).

---

### Task 8 (T8): Verificação final + revisão final pelo OPUS + parte pai-cor do kit — ~2,5 h

**Files:** Create `savepoints/deploy-a-paicor-2026-12/kit/{README-paicor.md,passo0-paicor.sql,pins-paicor.txt}`; Modify `docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md` (Rulings).

- [ ] **Passo 1:** `npm run test:unit` inteiro (só falhas pré-existentes do T0); `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres
  PAICOR_TXN=1 npx vitest run tests/integration/<arquivo>` para CADA arquivo `integracao-*`, `sku-*`, `fotos-cor-catalogo-antidrift`,
  `ncm-oito-digitos`, `bk-4-integracao-indice`, `urg-b*` (um por vez, cópia quieta) → sem falha nova; `npx tsc --noEmit 2>&1 | grep TS2304`
  vazio; `npm run lint` sem erro novo.
- [ ] **Passo 2:** build em cópia separada (`git worktree add --detach ~/deploy-build/paicor-revisao HEAD`, copiar `.env` com `chmod 600`,
  `npm ci && npm run build`; Worker < 2900 KiB, conta de `savepoints/deploy-exportar-61-2026-12-14/kit/portao-site.sh:97`);
  `git worktree remove --force ~/deploy-build/paicor-revisao` (só essa pasta).
- [ ] **Passo 3: revisão final pelo OPUS** do conjunto (T1–T7 + os 5 itens do Review Focus + impacto cruzado + arquivos compartilhados sem
  toque indevido: `git diff --stat a65ef9ce HEAD -- src tests supabase CLAUDE.md` confere contra o Mapa de arquivos); corrigir achados;
  commit `fix(pai-cor): revisao final do conjunto` (+ trailer).
- [ ] **Passo 4: parte pai-cor do kit** (o kit CONJUNTO do Deploy A é montado pelo coordenador; esta parte é absorvida nele):
  `passo0-paicor.sql` (transação READ ONLY em produção; **PARE se diferente**): `SELECT count(*) FROM integracao_produtos WHERE estado IN
  ('integravel','integrado')` = **0** (≠ 0 ⇒ PARAR e perguntar ao dono: reprocesso ou voltar+marcar) · `SELECT count(*) FROM integracao_linhas` =
  **0** · md5 dos 6 objetos = ANTES (Global Constraints) · dependências = md5 da guarda · CHECK `integracao_linhas_tipo_chk` com 2 valores ·
  `to_regprocedure('public._sku_config_sem_tamanho(jsonb)') IS NULL` · colunas `variante_key`/`tamanho_key` ausentes · `integracao_chaves` ativas
  (lista; ficam) · lojas com `sku_config->'partes'` NULL (informativo) · `git log` das migrations entre produção e HEAD = exatamente E1 +
  Entrada + estas 3. `README-paicor.md`: ordem no Deploy A (Global Constraints), banco ANTES do site, janela "marcar entre banco e site",
  smoke pós-ida (`modo=teste` com a chave existente → pai + 2 filhas com `cor_chave`; `pagina.produtos`), volta LIFO 320000 → 310000 → 300000
  (→ `_down_drop` opcional), **o Claude só roda o kit com liberação explícita do dono; URL em `~/.sistrama/producao-db-url`, nunca
  `/tmp/dburl.txt`**. `pins-paicor.txt`: md5 dos 3 SQL + 4 inversos e os `FN antes/depois` lidos do TEXTO das migrations (molde `repin.sh`
  do 61º).
- [ ] **Passo 5: commit** `git commit --only savepoints/deploy-a-paicor-2026-12/kit/README-paicor.md savepoints/deploy-a-paicor-2026-12/kit/passo0-paicor.sql
  savepoints/deploy-a-paicor-2026-12/kit/pins-paicor.txt docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md -m "chore(kit): Integracao pai por
  cor - parte do kit do Deploy A (Passo 0, pinos, roteiro de volta)"` (+ trailer).
- [ ] **Próxima etapa (fora deste plano):** merge em `grade/e1-grade-unica` (regras de merge nas Global Constraints) → prévia conjunta 5190 →
  kit conjunto → liberação do dono.

---

## Estimativa (tempo de agente, construção + revisão da própria tarefa)

| Tarefa | Marca | Horas |
|---|---|---|
| T0 preparação | só leitura | 0,5 |
| T1 schema + helper + anti-drift | BANCO · Opus | 2,5 |
| T2 retrato v=6 + marcar + exemplo | BANCO · Opus | 3,5 |
| T3 ler / gerar_json_ler / listar | BANCO · Opus | 2,0 |
| T4 API (resposta/rota) | tela · Sonnet | 2,0 |
| T5 parser/resumo/Gerar JSON/Log/erro | tela · Sonnet | 2,0 |
| T6 tabela com cabeçalho por cor | tela · Sonnet | 1,5 |
| T7 Manual + CLAUDE.md + impacto | tela · Sonnet | 1,5 |
| T8 verificação + revisão Opus + kit | final | 2,5 |
| **Total** | | **≈ 18 h** (spec: 8–10 h construção + 2,5 h revisão; aqui a revisão por tarefa e o harness compartilhado estão dentro) |

Prévia 5190 conjunta, merge e conferência do dono fora da conta.

## Rulings (preenchidos durante a execução)

- T0 — baseline × Global Constraints: **iguais** (Sonnet, 16/dez, `.superpowers/sdd/2026-12-16-integracao-pai-por-cor/baseline.txt`): md5 vivos dos 6 objetos que mudam e das 8
  dependências = Global Constraints; 0 integrável/integrado (1 `nao_integravel` na Loja Teste); `integracao_linhas` = 0; CHECK `integracao_linhas_tipo_chk` de 2 valores; colunas
  `variante_key`/`tamanho_key` e helper ausentes; Passo 5 119/119; o grep dos pinos (8 ocorrências, `pinos.txt`) = exatamente os lugares listados nas Global Constraints.
- T2 — fonte de `cor_id`/`apelido_id`/siglas para o `_sku_resolver` do pai: **as MESMAS 3 origens de `_skus_calc_ref_tipo`** (md5 ff2e5759, texto vivo: interno = `modelo_tecidos` `tipo='tecido'` `numero=1` +
  `modelo_tecido_variantes` (l. 29–30); revenda = `produto_acabado_variantes` (l. 37); importado = `produto_importado_variantes` (l. 43); `DISTINCT ON (va.vkey)` pela menor ordem (l. 47); cor e apelido por
  `LEFT JOIN cores c ON c.id = vs.vcor` / `cores_apelido a ON a.id = vs.vapelido` (l. 80–81) na forma `jsonb_build_object('id','nome','sigla', sigla_sku)` (l. 86–87)). Expressão usada em
  `20261231310000_integracao_pai_cor_retrato.sql:224-260`: `v_skucfg2 := _sku_config_sem_tamanho(v_skucfg)` e, por cor (1 leitura antes do loop, `v_skus_cor`), `_sku_resolver(v_skucfg2, m.ref::text, {id,nome,sigla} da cor,
  {id,nome,sigla} do apelido, NULL, v_tipo, NULL)` — `_skus_calc_ref_tipo` não devolve ids/siglas, por isso as origens são relidas, não chamadas.
- T7 — saída do `mapa-impacto.py` (sobre a worktree; termos `integracao_linhas`, `_integracao_retrato_core`, `sku_config`; `--sem-testes`; fonte completa: `task-7-report.md`): **nenhum leitor de `integracao_linhas`
  em TS** (só comentários em `useIntegracao.ts`/`resposta.ts`/`nome-sublinha.ts`/`produtos.ts`/`rascunho.ts`/`titulo-sublinha.ts`); Integração/API = só migrations da própria Integração + `_regerar_pulo_integracao`;
  Exportar dados/Visão Geral = 10 migrations que só leem `tenant_config.sku_config` (nível "Até cor" = a REFERÊNCIA do SKU do pai), nenhuma lê `integracao_linhas`; Importar fotos por cor lê `sku_config` (`formatoAteCor`,
  espelho TS do helper novo); Planejamento só cita o retrato em comentário; 21 funções da cópia citam os termos (9 da Integração, `_exportar_*_core`, `_skus_*`, `fn_tenant_config_sku_normaliza`,
  `regerar_skus_loja_previa`). **Fora do mapa do spec (2 leitores):** `_exportar_armario_core` (2ª cópia inline da regra "SKU até a cor" = débito, P18) e `integracao_gerar_json_confirmar` (age por `modelo_id`, a linha
  `pai` entra junto, sem mudança). O hit do mapa em `relatorio_export_colaboradores` é só o NOME da migration `20261219120000` (que também redefiniu o `_exportar_produtos_core`): conferido no banco, nenhuma
  função `_relatorio_*` cita `integracao_*` nem `sku_config` — o Relatório não é leitor.

## Auto-revisão (planejador, 16/dez)

- **Cobertura do spec:** D1 → T2; D2 → T2 (+T4 foto/aviamentos); D3 → T1 (+ falta em T2; débito do Exportar anotado); D4 → T4; D5 → T2/T4;
  D6/D7 → T4 (+T7 Manual); "Onde muda — Banco" → T1–T3 (3 migrations em vez de 1: Ponto 2); "Site" → T4–T7; "Impacto cruzado" → T7;
  "Testes" → T1–T7; "Kit" → T8; R1 → T1 (lock_timeout/horário calmo); R2 → T3; R3 → T5; R4 → decisão A em T2; R5 → fora (card separado);
  R6 → T5; R7 → T2. P1 do spec respondida pelo dono (A) e registrada.
- **Tipos consistentes:** `variante_key`/`tamanho_key` (SQL e `RespostaLer`), `cor_chave` (API), `varianteKey`/`skuCor` (`PaiCor`, front),
  `pais` (retrato, listar, `ProdutoLista`, `ResumoIntegrar`), `pagina.produtos` (API/Manual) — os mesmos nomes em todas as tarefas.
- **Review Focus:** 5 itens, cada um com teste na tarefa dona (T2, T3, T4).
- **Proporção:** o plano decide nomes, valores, guardas, ordem e testes; corpos de função só onde a assinatura e os testes não determinam
  (montagem da linha `pai`, regra do helper, CTEs do listar).
