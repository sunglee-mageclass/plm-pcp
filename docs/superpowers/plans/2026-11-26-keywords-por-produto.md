# Keywords (SEO) por produto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`).

**Goal:** cada produto pode ter keywords (SEO) próprias, editadas no Sheet do Planejamento e na Visão Geral; sem próprias, usa o padrão ATUAL da Config da Loja (`tenant_config.keywords`). Integração/API e Export entregam o valor efetivo; a trava da Integração cobre o campo.

**Architecture:** coluna nova `modelos.keywords text` (NULL = herda ao vivo). Valor efetivo = `coalesce(nullif(btrim(m.keywords),''), nullif(btrim(tenant_config.keywords),''))`, calculado no servidor (retrato da Integração e `_exportar_produtos_core`). Front: molde do `titulo_pagina` (NULL = automático, digitar igual ao padrão mantém NULL, ↺ volta, selo).

**Tech Stack:** Supabase/Postgres (migrations por `psql -f`, guarda-por-md5), React + TanStack Query, Vitest (unit + integração transacional na cópia 54422).

**Spec:** `/Users/sunglee/.claude/plans/h-uma-necessidade-de-flickering-lovelace.md` (plano aprovado pelo dono, com decisões e rulings R1–R6).

## Global Constraints
- Cópia local: `export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"`. NUNCA `/tmp/dburl.txt` (PROD). `psql -v ON_ERROR_STOP=1 -f` (nunca `-1`). Integração em txn revertida. Cópia quieta.
- Toda CREATE OR REPLACE com guarda-por-md5 do texto vivo (antes) + marcador idempotente + pós-condição + round-trip `_down`. `_down` NEUTRO: devolve funções; a coluna `modelos.keywords` FICA (R6). `_down_drop` separado com `SET app.confirmo_apagar_keywords_produto='sim'`.
- RAISE de 5xx só ASCII. Mensagem de trava: `42501 integracao_travado: keywords`.
- Herança AO VIVO (decisão 1): NULL nunca é gravado como cópia do padrão. Digitar exatamente o padrão = NULL.
- Permissão compartilhada (decisão 2): Planejamento OU Desenvolvimento.
- Commit: `git commit --only <arquivos> -m "..."` (o `-m` antes da lista). Nunca `git add .`. Mensagem termina com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- PT-BR em toda UI/mensagem. DateField/Textarea dos primitivos do projeto.

## Review Focus
1. Card sem keywords próprias + loja muda o padrão → retrato/Export mostram o NOVO padrão (não um valor congelado).
2. Pessoa abre o Sheet antes do padrão da loja carregar e digita → nunca grava o padrão como "próprio" (campo travado até carregar).
3. Pessoa digita só espaços / apaga tudo → volta a herdar (NULL), não grava "".
4. Produto integrável/integrado com Keywords marcado → Sheet trava o campo, o Salvar não manda `keywords`, o banco recusa mudança direta.
5. Visão Geral: célula de produto herdado aparece com o padrão como placeholder; não editar → nada é enviado; esvaziar → volta a herdar.

---

### Task 1: Banco — escrita (coluna + Salvar do card + Visão Geral + trava)

**Files:**
- Create: `supabase/migrations/20261217100000_keywords_produto_escrita.sql`
- Create: `supabase/rollback/20261217100000_keywords_produto_escrita_down.sql`
- Create: `supabase/rollback/20261217100000_keywords_produto_escrita_down_drop.sql`
- Test: `tests/integration/keywords-produto.test.ts` (novo)

**Interfaces:**
- Produces: coluna `modelos.keywords text` (nullable, COMMENT "NULL = padrao da loja (tenant_config.keywords)"); `salvar_card_planejamento` aceita `'keywords'` no `_header` (lista `c_header_ok`); `exportar_salvar_produtos` aceita `keywords` em `campos` (grava `nullif(btrim(v),'')`); `fn_integracao_trava_modelos` recusa mudança de `keywords` quando o campo `keywords` está marcado e o produto é integrável/integrado (`42501 integracao_travado: keywords`).
- Estado vivo a conferir: `salvar_card_planejamento` md5 5e076ef3 (`20261216180000:206-407`); `exportar_salvar_produtos` md5 72a6945a (`20261216180000`); `fn_integracao_trava_modelos` (`20261007130000_integracao_4_trava.sql:76-131` — confirmar o texto VIVO por `pg_get_functiondef` e guardar o md5 dele).

- [ ] Step 1: teste de integração (txn revertida): (a) coluna existe, nullable; (b) `salvar_card_planejamento` com `_header {keywords:'a, b'}` grava; com `{keywords:null}` limpa; (c) `exportar_salvar_produtos` com `campos {keywords:'x'}` grava e com `''` grava NULL; (d) produto integrável com `keywords` em `integracao_produtos.campos` → UPDATE de `modelos.keywords` dá `42501 integracao_travado: keywords`; sem o campo marcado → passa; (e) ACL/assinaturas intactas.
- [ ] Step 2: rodar e ver falhar.
- [ ] Step 3: migration em `BEGIN; … COMMIT;`, `SET LOCAL lock_timeout='1500ms'`; ADD COLUMN IF NOT EXISTS; 3 CREATE OR REPLACE com guarda md5/marcador; pós-condições (md5 novos, coluna). `NOTIFY pgrst, 'reload schema'`.
- [ ] Step 4: `_down` (devolve os 3 textos de antes, guarda do novo md5; coluna fica) e `_down_drop` (DROP COLUMN só com a GUC e só com o `_down` já aplicado). Round-trip na cópia.
- [ ] Step 5: testes verdes + `npx tsc --noEmit`; commit.

### Task 2: Banco — leitura (retrato da Integração + Export)

**Files:**
- Create: `supabase/migrations/20261217110000_keywords_produto_leitura.sql`
- Create: `supabase/rollback/20261217110000_keywords_produto_leitura_down.sql`
- Test: `tests/integration/keywords-produto.test.ts` (acrescentar); repinar md5 de `_exportar_produtos_core` em `tests/integration/exportar-dados-permissao.test.ts`, `tests/integration/exportar-por-tipo.test.ts` e onde mais pinar b91b4316.

**Interfaces:**
- Consumes: `modelos.keywords` (Task 1).
- Produces: `_integracao_retrato_core` (vivo `20261103190000_urg_r8_titulo_sublinha.sql:118`; :164 lê `v_kw`, :203 `WHEN 'keywords'`) passa a `to_jsonb(coalesce(nullif(btrim(m.keywords),''), nullif(btrim(coalesce(v_kw,'')),'')))`; sublinhas herdam (já é o ELSE :246). `_exportar_produtos_core` (vivo md5 b91b4316, `20261216170000:235-237,403`): `keywords` = mesma expressão POR PRODUTO (`(r.mo).keywords`), e a linha do nível 1 ganha a chave reservada `_keywords_proprio` (text|null = `nullif(btrim((r.mo).keywords),'')`), fora de `colunas`. Marcador do retrato `v` NÃO muda (R3).
- Conferir se `integracao_listar`, `_integracao_base` ou `integracao_previa` recalculam keywords fora do retrato; se sim, mesma troca (com guarda md5).

- [ ] Step 1: testes: card sem próprio → retrato e `_core` devolvem o da loja; mudar `tenant_config.keywords` → passam a devolver o novo; card com próprio → o próprio (retrato: produto E sublinhas); `_keywords_proprio` null/valor; `keywords` fora de colunas reservadas; vazio no próprio e na loja → null (falta na Integração).
- [ ] Step 2: falhar.
- [ ] Step 3: migration (só catálogo) com guardas md5 + marcadores + pós-condições; NOTIFY.
- [ ] Step 4: `_down` (devolve textos; md5 antigos) + round-trip; repinar md5 legados (nunca deixar teste pinando o md5 antigo).
- [ ] Step 5: verde + tsc; commit. Documentar no cabeçalho a LIFO: este `_down` roda ANTES dos `_down` da R8 (`20261103191000/190000`) e do `20261216170000_down`.

### Task 3: Front — lib + Draft/helpers/save/duplicar

**Files:**
- Create: `src/lib/keywords-produto.ts`; Test: `tests/unit/keywords-produto.test.ts`
- Modify: `src/components/planejamento/modelo-shared.ts` (Draft :141, emptyDraft :166, draftFromModeloRow :221 — molde `titulo_pagina`)
- Modify: `src/components/planejamento/planejamento-detail/helpers.ts` (rótulo `ROTULO_CONFLITO_PLAN` :35; lista de campos COMPARTILHADOS — NÃO `CAMPOS_SO_PLANEJAMENTO_DRAFT` :120-124; `camposNovosParaPayload` :228-239; `camposParaDuplicar` :288-296 COPIA keywords; `normalizarDraftSalvo` :329-338)
- Modify: testes `tests/unit/planejamento-detail-helpers.test.ts`, `tests/unit/planejamento-draft.test.ts`, `tests/unit/planejamento-permissao-secao-fonte.test.ts` (anti-drift: cada chave do Draft em exatamente 1 lista)

**Interfaces:**
- Produces: `keywordsExibido(proprio: string|null, loja: string|null): string` (= `proprio ?? loja ?? ""`); `keywordsAoDigitar(v: string, loja: string|null): string|null` (igual ao padrão → null); `keywordsAoSair(v: string|null, loja: string|null): string|null` (aparado; vazio ou igual ao padrão aparado → null, senão o aparado). Espelho de `src/lib/titulo-pagina.ts:52-66`. `Draft.keywords: string|null`; payload `keywords: textoOuNull(trim)`.
- `usePlanejamentoSave.ts:443` já leva o campo via `camposNovosParaPayload`; `resolverColunasTravadas`/`omitirColunasTravadas` passam a cobrir `keywords` quando a Task 5 mudar o catálogo (não mexer em `trava.ts` aqui).

- [ ] Steps: testes unit dos 3 helpers (igual→null, vazio→null, só-espaços→null, diferente fica, loja null) + Draft/listas/payload/duplicar; implementar; `npx tsc --noEmit` + unit verdes; commit.

### Task 4: Front — Sheet UI (Informações Gerais) + padrão da loja + trava/permissão

**Files:**
- Create: `src/hooks/useKeywordsLoja.ts` (queryKey `["tenant-keywords-loja", tenantId]`; `select("keywords")` de `tenant_config` da loja; `if (error) throw error`; `retry: 1`; devolve `{valor, pronto, erro, recarregar}`)
- Modify: `src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx` (campo logo após "Título para a página", molde :241-298)
- Modify: `src/components/planejamento/PlanejamentoDetail.tsx` (passar `keywordsLoja`, `compartilhadoBloqueado`, `travaIntegracao` já existente)
- Test: `tests/unit/planejamento-keywords-secao.test.ts` (render)

**Interfaces:**
- Consumes: helpers da Task 3; `perm.compartilhadoBloqueado`; `travaIntegracao` (`colunasTravadas`).
- UI: Label "Keywords (SEO)" + InfoHover ("Vêm da Config da Loja. Digite para ter keywords só deste produto; ↺ volta ao padrão.") + `StatusBadge tone="neutral"` "padrão da loja" quando `draft.keywords === null`; `Textarea` (rows 2) `value=keywordsExibido(draft.keywords, loja)`, `onChange → keywordsAoDigitar`, `onBlur → keywordsAoSair`, `data-colab-path="keywords"`; botão ↺ (`RotateCcw`, aria-label "voltar ao padrão da loja", disabled se já null). Disabled: `compartilhadoBloqueado || trava.has("keywords") || !lojaPronto`. Erro do padrão → aviso "Não foi possível carregar as keywords da loja." + "Tentar de novo" (campo travado). Hover "travado + padrão" igual ao do título.
- A query tem "tenant" no nome → invalidada pelo Salvar da Config e pelo Realtime (`src/lib/realtime-invalidation-map.ts:142-145` — confirmar).

- [ ] Steps: teste de render (herdado mostra o padrão + selo; digitar diferente tira o selo; ↺ volta; travado/sem permissão/carregando = disabled; erro = aviso); implementar; tsc + build + unit; commit.

### Task 5: Front — Integração (catálogo/trava) + Export/Visão Geral editável

**Files:**
- Modify: `src/lib/integracao/campos.ts:39` (`keywords` → `coluna: "keywords"`), `src/lib/integracao/trava.ts:9-11` (`ColunaEditavel` += `"keywords"`)
- Conferir/manter: `src/lib/integracao/celula.ts:27` (célula não editável por produto), `src/components/integracao/CelulaCampo.tsx:510-520` (mostra o efetivo; link "editar" abre o diálogo da LOJA — R4)
- Modify: `src/lib/exportar/colunas-editaveis.ts:84` (`keywords` → `ed("keywords","texto")`), `src/components/exportar/PreviaTabela.tsx` (na Visão Geral a célula keywords edita `_keywords_proprio`; placeholder = efetivo; Exportar mostra o efetivo), `src/lib/exportar/salvar-produtos.ts` (`keywords`: string vazia → null)
- Test: `tests/unit/exportar-colunas-editaveis.test.ts`, `tests/unit/exportar-previa-editar.test.ts`, `tests/unit/exportar-salvar-produtos.test.ts`, testes da trava da Integração (`colunasTravadas` com keywords)

**Interfaces:**
- Consumes: `_keywords_proprio` (Task 2), `exportar_salvar_produtos` com keywords (Task 1).

- [ ] Steps: testes (colunasTravadas inclui keywords quando marcado; Visão Geral: herdado = input vazio com placeholder do efetivo, editar → `sujas` com keywords, esvaziar → null; não editar → nada enviado; Exportar inalterado); implementar; tsc + build + unit; commit.

### Task 6: Verificação ponta a ponta + manual + CLAUDE.md

**Files:**
- Modify: `src/lib/manual/conteudo/criacao.ts` (Informações Gerais: Keywords por produto, padrão da loja)
- Modify: `CLAUDE.md` (substituir a linha "Keywords da loja (`tenant_config.keywords` text) fica em Config da Loja (só texto livre hoje, para uma tela FUTURA de super admin ler)" pela regra nova: padrão da loja + `modelos.keywords` NULL = herda ao vivo; efetivo no servidor; trava; Visão Geral)
- Test: acrescentar ponta a ponta em `tests/integration/keywords-produto.test.ts` se faltar

- [ ] Steps: gates completos (`tests/integration/keywords-produto.test.ts`, `exportar-*`, `shooting-por-cor`, `salvar-card-nucleo`, unit da frente) + tsc + build; commit.
