# Importar Dados — duplicatas (nome/código/SKU/REF) + Keywords — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`).

**Goal:** a importação identifica o item já existente por TODO identificador (nome, código do aviamento, REF, SKU, Ref. fornecedor, código da variante, cor base/apelido), alerta e deixa a pessoa decidir (complementar · criar novo · escolher entre candidatos · **não importar**), avisa de nomes parecidos, acusa duplicados dentro da planilha, passa a importar Keywords sem apagar NCM/"Tamanho em", e ao fim **baixa uma planilha reimportável com os itens que ficaram de fora** (com motivo).

**Architecture:** motor PURO no front (`src/lib/import/identificar.ts`) cruza cada item da planilha com um índice do cadastro (montado no `analisarBanco` dos descritores) e devolve estado + candidatos; a decisão da pessoa vira `_alvo_id`/`_criar_novo` nas RPCs de importação, que validam loja/tipo no servidor.

**Tech Stack:** React + TanStack Query, Vitest (unit + integração txn revertida na cópia 54422), Supabase/Postgres (migrations `psql -f`, guarda-por-md5).

**Spec:** `docs/superpowers/specs/2026-11-27-importar-duplicatas-design.md`

## Global Constraints
- Cópia local: `export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"`. NUNCA `/tmp/dburl.txt` (PROD). `psql -v ON_ERROR_STOP=1 -f` (nunca `-1`). Testes de integração em txn revertida; cópia quieta.
- Toda CREATE OR REPLACE com guarda-por-md5 do texto vivo + marcador + pós-condição + `_down`. Mudança de assinatura = `DROP FUNCTION` da antiga + `CREATE` da nova **com os parâmetros novos em DEFAULT** (o site antigo continua chamando sem eles — banco antes do site) na MESMA transação (BEGIN/COMMIT), preservando ACL (REVOKE de PUBLIC/anon; GRANT authenticated/service_role) e o portão `_seg_exige_pagina('importar')`.
- RAISE de 5xx só ASCII; motivos em ASCII com prefixo (ex. `import_alvo_invalido:`), traduzidos no front.
- Normalização do nome: o TS espelha EXATAMENTE `public._import_nome_norm` (fixture anti-drift).
- "Célula vazia não apaga": NCM, "Tamanho em" e Keywords vazios NÃO são enviados (chave ausente = mantém). Keywords igual ao padrão da loja = herda (não envia).
- REF/SKU/Código da planilha só CASAM — nunca alteram os do cadastro.
- PT-BR em toda UI. Commit: `git add -- <arqs>` + `git commit --only <arqs> -m "..."` (o `-m` antes da lista), terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca `git add .`.

## Review Focus
1. Item que casa por SKU com A e por nome com B → nunca grava sem decisão (conflito bloqueia o Confirmar).
2. Reimportar a mesma planilha (já importada) → tudo "Já existe", nada duplica, NCM/"Tamanho em"/Keywords do cadastro preservados quando as células vêm vazias.
3. `_alvo_id` de outra loja ou de outro tipo (ex. id de tecido mandado como produto) → recusado no servidor.
4. Aviamento/insumo com nome igual a um existente e decisão "não é o mesmo" → a tela não oferece criar com o mesmo nome (o banco recusaria por UNIQUE); pede renomear.
5. Mesmo SKU em dois itens diferentes da planilha → os dois ficam pendentes ("duplicado na planilha").
6. Planilha "de fora" reimportada sem mexer → volta exatamente os itens de fora, com as edições feitas na análise, e a coluna "Motivo" é ignorada.

---

### Task 1: Banco — Produto e Modelo (alvo, criar novo, complementar Modelo, Keywords, NCM/Tamanho em)

**Files:**
- Create: `supabase/migrations/20261218100000_importar_produto_modelo_alvo.sql`, `supabase/rollback/20261218100000_importar_produto_modelo_alvo_down.sql`
- Test: `tests/integration/importar-duplicatas.test.ts` (novo)

**Interfaces:**
- Estado vivo: `importar_produto_linha(_cabecalho jsonb, _variantes jsonb, _tipo text)` em `supabase/migrations/20261207100000_importar_produto_campos_novos.sql:45`; `importar_modelo_linha(_cabecalho jsonb, _grades jsonb)` em `supabase/migrations/20261103175000_urg_r2_insumos_iniciais.sql:377`. Confirmar md5 vivo antes.
- Produces:
  - `importar_produto_linha(_cabecalho jsonb, _variantes jsonb, _tipo text, _alvo_id uuid DEFAULT NULL, _criar_novo boolean DEFAULT false)`: com `_alvo_id` usa esse produto (tem de existir em `produtos_acabados`/`produtos_importados` conforme `_tipo`, na loja do usuário — senão `P0001 import_alvo_invalido: produto`); `_criar_novo=true` ⇒ INSERT mesmo com nome igual; nenhum dos dois ⇒ casa pelo nome (hoje). `keywords`: se a chave vier com texto não vazio, grava em `modelos.keywords` do card (criado ou existente) — `nullif(btrim(...),'')`; chave ausente = não mexe. `ncm`: só atualiza o card quando a chave vier com valor não vazio (chave ausente/null = mantém). `tamanho_tipo`: no complementar só muda se vier; no criar default `letra`.
  - `importar_modelo_linha(_cabecalho jsonb, _grades jsonb, _alvo_id uuid DEFAULT NULL, _criar_novo boolean DEFAULT false)`: `_alvo_id` (modelo `origem='interno'` da loja, senão `P0001 import_alvo_invalido: modelo`) ⇒ COMPLEMENTA: UPDATE só das chaves presentes e não vazias do `_cabecalho` (mesma lista que o INSERT aceita + `keywords`), grade NÃO é reescrita no complementar, `acao='complementado'`; `_criar_novo` ⇒ INSERT mesmo com nome igual; nenhum ⇒ hoje (nome igual = `inalterado`). `keywords` no INSERT.
  - Trava da Integração: o UPDATE de `modelos` dispara `trg_zz_integracao_trava` normalmente (`42501 integracao_travado: <campo>`) — a RPC NÃO engole.
- [ ] Step 1: testes de integração (txn revertida, usuário com página `importar`): alvo da loja → complementa o alvo (não o homônimo); alvo de outra loja → `import_alvo_invalido`; alvo de tipo errado (id de revenda chamando como importado) → recusado; `_criar_novo` com nome igual → 2º produto/modelo; Modelo com alvo complementa sem apagar (campo vazio mantém); keywords gravada / vazia não mexe; NCM preservado com chave ausente; `tamanho_tipo` preservado no complementar; chamada SEM os parâmetros novos (assinatura antiga por nome) continua funcionando.
- [ ] Step 2: ver falhar. Step 3: migration (BEGIN/COMMIT; DROP + CREATE com DEFAULT; guarda md5; ACL; portão; pós-condições). Step 4: `_down` (devolve as 2 assinaturas/textos antigos) + round-trip. Step 5: verde + tsc; commit.

### Task 2: Banco — Tecido aceita "criar novo"

**Files:**
- Create: `supabase/migrations/20261218110000_importar_tecido_criar_novo.sql` + `_down`; Test: `tests/integration/importar-duplicatas.test.ts` (acrescentar)

**Interfaces:**
- Estado vivo: `importar_tecido_linha` em `supabase/migrations/20261210110000_set_artigo_categorias_sub.sql:47` (confirmar assinatura e md5 vivos; já aceita alvo explícito `_artigo_alvo_id`).
- Produces: parâmetro `_criar_novo boolean DEFAULT false` — true ⇒ cria artigo novo mesmo com nome+fornecedor iguais; alvo explícito continua validado na loja. Aviamento e insumo NÃO mudam (nome único no banco).
- [ ] Steps: teste (criar_novo cria 2º artigo; sem ele casa como hoje; assinatura antiga funciona) → migration → `_down` → verde → commit.

### Task 3: Front — normalização + motor de identificação (puro)

**Files:**
- Create: `src/lib/import/nome-norm.ts` (espelho TS de `_import_nome_norm` — mesma lista de acentos do `translate`, lower, btrim, espaços internos juntados), `src/lib/import/identificar.ts`
- Create: `tests/fixtures/import-nome-norm-casos.ts`; Tests: `tests/unit/import-identificar.test.ts`, `tests/unit/import-nome-norm.test.ts`; integração anti-drift `tests/integration/import-nome-norm-antidrift.test.ts` (roda a fixture no SQL)

**Interfaces:**
- `normNomeImport(s: string): string`.
- Tipos: `Identificadores = { nome?: string; fornecedorId?: string|null; codigo?: string; ref?: string; refFornecedor?: string; skus?: string[]; variantes?: { codigoVariante?: string; corId?: string|null; corApelidoId?: string|null }[] }`; `ItemCadastro = { id: string; rotulo: string; detalhe?: string } & Identificadores`; `IndiceCadastro` (mapas por identificador → ids); `montarIndice(itens: ItemCadastro[]): IndiceCadastro`.
- `identificar(item: Identificadores, indice: IndiceCadastro, opts: { fuzzy: boolean }): ResultadoIdentificacao` com `{ estado: "novo"|"existe"|"conflito"|"parecido"; candidatos: { id: string; porQuais: ("nome"|"codigo"|"ref"|"ref_fornecedor"|"sku"|"codigo_variante")[] }[]; parecidos: string[]; variantes: ("nova"|"existe"|"conflito")[] }`. Nome casa só com o MESMO fornecedor em tecido/aviamento (nome igual + outro fornecedor = `parecido`). Parecido usa `src/lib/import/fuzzy.ts` (limiar conservador; só quando nenhum casamento exato).
- `duplicadosNaPlanilha(itens: Identificadores[]): Set<number>` — índices de itens DIFERENTES que repetem SKU/REF/código/código de variante.
- [ ] Steps: testes unit (cada estado, multi-identificador mesmo item = existe, 2 itens = conflito, fornecedor, variantes, duplicado na planilha) + fixture TS⇄SQL → implementar → verde + tsc → commit.

### Task 4: Front — descritores, colunas novas, índice do cadastro e envio

**Files:**
- Modify: `src/lib/import/entities/{tecido,aviamento,insumo,produto,modelo}.descriptor.ts`, `src/lib/import/types.ts`, `src/lib/import/engine.ts`, `src/lib/import/template.ts` (se precisar), `src/lib/import/aggregate.ts` ("N linhas juntadas")
- Tests: `tests/unit/import-produto.test.ts`, `import-modelo.test.ts`, `import-aviamento.test.ts`, `import-insumo.test.ts`, `import-massa.test.ts` (ajustar/acrescentar)

**Interfaces:**
- Colunas novas (`ColumnSpec`): Aviamento "Código"; Produto e Modelo "REF", "SKU", "Keywords" (opcionais, com exemplo/hint no template). Ref. fornecedor e Código da variante passam a alimentar `Identificadores`.
- `analisarBanco` de cada descritor monta `ItemCadastro[]` com os identificadores (produto/modelo: REF do produto e/ou `modelos.ref`/`ref_auto`, `ref_fornecedor`, SKUs de `modelo_skus` do card; aviamento: `codigo`; variantes com `codigo_variante`/cor/apelido) e grava na entidade `identificacao: ResultadoIdentificacao` + `decisao` padrão (`existe` → complementar o candidato; `conflito` → pendente; `parecido` → seguir como novo; `novo` → criar).
- O estado antigo `conflito_fornecedor` (tecido/aviamento) é substituído por `identificacao` (manter compatibilidade só no que a UI da Task 5 ainda não trocar — a Task 5 troca tudo).
- Envio (`engine.ts` / `toRpcArgs` dos descritores): decisão → `_alvo_id` (complementar/usar X) ou `_criar_novo` (não é o mesmo / seguir novo, só onde o banco permite); NCM, "Tamanho em" e Keywords vazios NÃO entram no payload; Keywords igual ao padrão da loja (lookup `tenant_config.keywords` carregado com os demais lookups) não entra.
- Aviamento/insumo: decisão "não é o mesmo" com nome igual ⇒ pendência "renomeie na planilha" (não envia).
- [ ] Steps: testes (colunas no template; índice; decisão padrão por estado; payload sem vazios; keywords igual ao padrão omitida; aviamento/insumo sem criar_novo) → implementar → verde + tsc + build → commit.

### Task 5: Front — tela de análise (identificação, decisões, contadores, Confirmar)

**Files:**
- Modify: `src/components/importar/TabelaAnalise.tsx`, `src/components/importar/AbaAnalise.tsx`, `src/routes/_authenticated/cadastro.importar.tsx` (relatório final), `src/lib/erro-mensagem.ts` (traduzir `import_alvo_invalido:`)
- Test: `tests/unit/import-analise-identificacao.test.ts` (render)

**Interfaces:**
- Coluna "Identificação": selo (Novo / Já existe / Conflito / Parecido / Duplicado na planilha) + tooltip "casou por SKU e Nome com *X (REF …, fornecedor …)*"; "N linhas juntadas" quando agregou.
- Decisões por linha: existe → [Complementar este] [Não é o mesmo → criar novo]; conflito → [Usar A] [Usar B] … [Criar novo]; parecido → [Usar este] [Seguir como novo]; aviamento/insumo sem "criar novo" com nome igual (texto: "Renomeie na planilha para criar outro"). **Em TODAS (inclusive Novo): [Não importar]** — decisão `pular`, resolve a pendência, a entidade não vai ao `engine.importar` e o relatório a lista como "não importado (você escolheu)". O tipo `decisao` (Task 4) ganha `{ tipo: "pular" }`.
- Contadores em `AbaAnalise`: "N novos · N já existem · N conflitos · N parecidos · N duplicados na planilha".
- Confirmar bloqueado com conflito/duplicado sem decisão (entram em pendências).
- Relatório: criado / complementado (com qual item) / recusado (motivo traduzido, inclusive `integracao_travado`).
- [ ] Steps: teste de render (cada estado, decidir muda a decisão, conflito bloqueia, contadores) → implementar → verde + tsc + build → commit.

### Task 6: Front — baixar a planilha dos itens que ficaram de fora

**Files:**
- Create: `src/lib/import/fora.ts` (puro); Modify: `src/routes/_authenticated/cadastro.importar.tsx` (botão no relatório final), `src/lib/import/template.ts` (reusar o gerador de abas/cabeçalhos — extrair helper se preciso)
- Test: `tests/unit/import-fora.test.ts`

**Interfaces:**
- `montarPlanilhaFora(entrada: { porTipo: { tipo: string; descritor: <descriptor>; entidades: <entidade da análise com linhas originais + edições> []; resultado: Map<chave, { status: "criado"|"complementado"|"inalterado"|"pulado"|"erro"; motivo?: string; variantesRecusadas?: { indiceLinha: number; motivo: string }[] }> }[]; tiposIgnorados: { aba: string; linhas: Record<string, unknown>[] }[] }): { abas: { nome: string; cabecalhos: string[]; linhas: (string|number|null)[][] }[]; total: number }`.
  - Entra toda entidade não gravada: `pulado` ("Você marcou Não importar"), `erro` ("Recusado pelo sistema: <mensagemErro traduzida>"), e as cores recusadas de um item gravado parcialmente (só essas linhas, com o motivo de cada uma). Abas de tipo ignorado por módulo desligado entram com "Módulo desligado na loja".
  - Cabeçalhos = os do template daquele tipo (mesmos `ColumnSpec.header`) + "Motivo" no fim. Valores = os da análise (com as edições inline), serializados no formato que o `parseAba` lê (lookup → texto do nome, não o id; grade "P:1, M:2"; datas dd/mm/aaaa; números pt-BR conforme o template).
  - `total` = nº de entidades de fora; 0 ⇒ o botão não aparece.
- Botão "Baixar itens não importados (N)" no relatório final; nome do arquivo `importacao-nao-importados-<aaaa-mm-dd-hhmm>.xlsx`; gerado no navegador com a mesma lib do template (nada no servidor).
- **P1 (parkable da T5, resolver aqui):** hoje o Confirmar fica desabilitado quando `aImportarTotal === 0` (todas "Não importar"), e sem Confirmar não há relatório nem download. Ajuste em `cadastro.importar.tsx`: o Confirmar fica HABILITADO quando não há pendência, mesmo com `aImportarTotal === 0` (o engine processa: todas saem "pulado" e a fase vira `concluido`, com o botão de download) — OU, se preferir não chamar o engine à toa, um caminho que vá direto para a fase `concluido` montando o relatório "todas puladas". O importante: a pessoa sempre alcança a planilha dos itens de fora. (Pendência não resolvida continua bloqueando.)
- [ ] Step 1: testes unit: pulado/erro/parcial/módulo desligado entram com o motivo certo; criado/complementado não entram; edição inline aparece no valor; **ida e volta**: gerar → passar pelo `parseAba` do tipo → as mesmas entidades voltam e "Motivo" é ignorado (`headersDesconhecidos`).
- [ ] Steps 2-5: falhar → implementar → verde + tsc + build → commit.

### Task 7: Verificação ponta a ponta + manual + CLAUDE.md

**Files:**
- Modify: `src/lib/manual/conteudo/` (seção do Importar Dados — grep "Importar"), `CLAUDE.md` (parágrafo curto: identificação por nome/código/SKU/REF/ref fornecedor/código variante; decisões; RPCs com `_alvo_id`/`_criar_novo`; Keywords/NCM/Tamanho em vazio não apaga; volta LIFO `20261218110000_down` → `20261218100000_down`, ANTES dos `_down` das keywords `20261217*`)
- Test: acrescentar em `tests/integration/importar-duplicatas.test.ts` o fluxo de reimportar a mesma planilha (Review Focus 2)
- [ ] Steps: gates completos (unit inteiro; integração `importar-duplicatas`, `seg-s3d` parte importar, `urg-a2-insumos-iniciais`, `keywords-produto`) + tsc + build; commit.
