# Campos obrigatórios — "marcar = obrigatório" + botão na coluna do kanban — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a coluna do kanban ganha "Exigir campos obrigatórios a partir daqui" (ponto de partida padrão por kanban), cada campo segue esse ponto ou tem coluna própria, e a lista do super admin passa a ser "marcar = obrigatório".

**Architecture:** o ponto de partida mora DENTRO de `tenant_config.obrig_colunas`, numa chave nova `inicio` (`{"inicio": {"proprio": "<coluna>", "comprado": "<coluna>"}}`), sem coluna nova na tabela. O banco resolve "coluna própria do campo, senão o `inicio` do fluxo" em `_obrig_colunas_efetivas`; a tela espelha em `src/lib/obrigatorios/regra.ts`.

**Tech Stack:** Postgres (migration + `_down`), React/TS (Vite), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-obrig-coluna-no-kanban-design.md` (complementa `2026-12-24-campos-obrigatorios-design.md`).

## Global Constraints
- Banco SÓ na cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`; `/tmp/dburl.txt` PROIBIDO; produção só pelo kit com liberação do dono.
- Migration nova: `supabase/migrations/20261231999500_obrig_inicio_kanban.sql`; volta: `supabase/rollback/20261231999500_obrig_inicio_kanban_down.sql` (devolve as 4 funções ao md5 de ANTES). Cabeçalho com bloco ACCEPTED-MD5 (ANTES → DEPOIS) como as 15 anteriores. Mensagens de `RAISE` só ASCII.
- Regra 12: a tela nunca recusa o que o banco aceitaria. `colunasEfetivas` (TS) ≡ `_obrig_colunas_efetivas` (SQL), com teste de paridade.
- `inicio` só aceita as chaves `proprio`/`comprado`, cada valor texto não vazio (ausente = sem ponto de partida). Coluna que não está no fluxo = sem efeito (como a coluna por campo hoje).
- Coluna própria do campo VENCE o `inicio`. No fluxo comprado, as condições de `_obrig_na_comprado()` continuam fora.
- A opção "Não exigir" SAI da tela do nível 2; o banco continua aceitando campo sem coluna própria (= segue o `inicio`).
- Freio: degrau 1 (desmarcar tudo na lista do super admin) continua soltando a loja. Soltar o degrau 2 passa a ser `994000` → `998600` → `999500`.
- Commits: `git add -- <arqs> && git commit --only -m … -- <arqs>`; `npm run build` + `npx tsc --noEmit 2>&1 | grep TS2304` vazio antes de cada commit; vitest com caminhos LITERAIS e `DATABASE_URL` local; integração um arquivo por vez.

## Review Focus
1. A coluna do `inicio` some do kanban (desligada/renomeada) → nada é exigido por ela e a Config avisa (coluna órfã), sem travar ninguém.
2. Loja com `inicio` ligado e lista do super admin vazia → nada exigido (`_obrig_ativo` falso); o freio do degrau 1 continua valendo.
3. Fluxo comprado com `inicio`: as condições "não se aplica" (`_obrig_na_comprado()`) não viram exigência.
4. Campo com coluna própria ANTES ou DEPOIS do `inicio` → vale a própria.
5. Duas pessoas ligando o botão em colunas diferentes ao mesmo tempo → fica uma só por kanban (quem salva por último), nunca duas.

---

### Task 12: Banco — `inicio` no `obrig_colunas`

**Files:**
- Create: `supabase/migrations/20261231999500_obrig_inicio_kanban.sql`, `supabase/rollback/20261231999500_obrig_inicio_kanban_down.sql`
- Test: `tests/integration/obrig-inicio-kanban.test.ts`; atualizar os pinos de md5 que citam as 4 funções (grep pelo md5 atual de cada uma em `tests/`).
- Docs: `docs/regras/campos-obrigatorios.md` (lista do kit: 16 migrations com a `999500`; volta LIFO com o `_down` dela primeiro; "Freio": soltar o degrau 2 = `994000` → `998600` → `999500`; tabela de md5); `docs/regras/config-da-loja.md` (chave `inicio`).

**Interfaces:**
- Produces (lido pela Task 13): `tenant_config.obrig_colunas.inicio = {proprio?: string, comprado?: string}`; `_obrig_cfg(_tenant)` devolve também `'inicio': {'proprio': text|null, 'comprado': text|null}`; recusa nova `obrigatorios_config_invalida: inicio`.

- [ ] **Step 1: Sonda (leitura, antes de escrever).** `pg_get_functiondef` + md5 de `_obrig_cfg`, `_obrig_ativo`, `_obrig_colunas_efetivas`, `salvar_config_loja` na cópia local; liste todo chamador delas (as 9 funções que leem `_obrig_colunas_efetivas`/`_obrig_ativo`) e diga em 1 linha por chamador se muda de comportamento. Pergunta obrigatória do relatório: "como alguém fura esta trava com o `inicio`?" (ex.: `inicio` apontando para coluna fora do fluxo, chave estranha, valor não-texto, loja de outra pessoa).
- [ ] **Step 2: Testes que falham** em `obrig-inicio-kanban.test.ts` (transação desfeita, como os outros `obrig-*`):
  - `inicio_vale_para_campo_sem_coluna_propria`: permitidos `{ncm}`, `obrig_colunas = {"inicio":{"proprio":"<2ª coluna do fluxo>"}}` → `_obrig_colunas_efetivas(t,false)` = `{"ncm": "<2ª coluna>"}`.
  - `coluna_propria_vence_inicio`: `{"proprio":{"ncm":"<3ª>"},"inicio":{"proprio":"<2ª>"}}` → `ncm` = `<3ª>`.
  - `inicio_fora_do_fluxo_nao_exige`: `inicio.proprio = "coluna_que_nao_existe"` → `{}`.
  - `comprado_nao_se_aplica_continua_fora`: condição de `_obrig_na_comprado()` permitida + `inicio.comprado` → ausente no resultado com `_comprado=true`.
  - `ativo_com_inicio_e_lista_vazia_falso` / `ativo_com_inicio_e_um_permitido_verdadeiro` (`_obrig_ativo`).
  - `salvar_config_loja_recusa_inicio_invalido`: `inicio` não-objeto, chave diferente de proprio/comprado, valor vazio ou não-texto → `P0001 obrigatorios_config_invalida: inicio`; válido grava.
  - Um card na posição do `inicio` com `ncm` vazio: `salvar_card_planejamento` mudando outro campo → recusa `obrigatorios_faltando`; com a lista do super admin vazia → passa.
- [ ] **Step 3: Rodar** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/obrig-inicio-kanban.test.ts` → FALHA.
- [ ] **Step 4: Migration** redefinindo as 4 funções (corpo de hoje + o mínimo): `_obrig_cfg` lê `oc.j -> 'inicio'` (só texto não vazio por chave); `_obrig_ativo` = existe permitido com coluna própria OU (`inicio` do fluxo não nulo e algum permitido aplicável ao fluxo); `_obrig_colunas_efetivas` usa `coalesce(coluna própria, inicio do fluxo)` mantendo o `MATERIALIZED` da 998600 e o filtro do comprado; `salvar_config_loja` aceita `inicio` no ramo `obrig_colunas` (nível `inicio` = objeto só com `proprio`/`comprado`, valor texto não vazio). `_down` devolve as 4 ao ANTES. Aplicar na cópia local.
- [ ] **Step 5: Rodar** o arquivo novo (PASSA) e, um por vez, os `tests/integration/obrig-*.test.ts` + `kanban-auto*` que citam as 4 funções; atualizar pinos de md5. Ensaiar `_down` → ida de novo na cópia local e conferir md5.
- [ ] **Step 6: Docs** (as 2 do bloco Files) e commit.

### Task 13: Telas — botão na coluna, "Seguir o kanban", "marcar = obrigatório"

**Files:**
- Modify: `src/lib/obrigatorios/regra.ts` (`ObrigConfig` ganha `inicio: Record<Fluxo, string | null>`; `lerObrigConfig`, `colunasEfetivas`, `colunasOrfas`, e o equivalente de `_obrig_ativo` se houver), `src/lib/obrigatorios/config-tela.ts`
- Modify: `src/components/admin/CamposObrigatoriosSuperAdminCard.tsx` (textos), `src/components/admin/CamposObrigatoriosCard.tsx` (Select), `src/routes/_authenticated/admin/configuracoes.tsx` (botão nas linhas de "Status do Kanban" ~1393 e "Fluxo de Revenda" ~2457), `src/lib/config-loja-colab.ts` (caminho colaborativo do `inicio`, se as chaves de `obrig_colunas` passarem por ele), `src/lib/audit-legivel.ts` (rótulo do `inicio`)
- Modify: `src/lib/manual/conteudo/criacao.ts` (seção "Campos obrigatórios") e `src/lib/manual/conteudo/` da Config da Loja, se existir
- Test: `tests/unit/obrigatorios-inicio-kanban.test.ts` + paridade TS×SQL (estender o teste de paridade existente de `colunasEfetivas`, se houver; senão `tests/integration/obrig-inicio-paridade.test.ts`)

**Interfaces:**
- Consumes: Task 12 (`obrig_colunas.inicio`, recusa `obrigatorios_config_invalida: inicio`).

- [ ] **Step 1: Testes que falham:** `colunasEfetivas` com `inicio` (os 4 casos da Task 12, mesmos valores) e paridade com o banco; o Select do campo mostra "Seguir o kanban (a partir de <coluna>)" quando não há coluna própria e NÃO tem "Não exigir"; ligar o botão numa coluna desliga o da outra no mesmo kanban (só 1 `inicio` por fluxo no payload); Reprovado e coluna fora do fluxo não mostram o botão; aviso "Nenhuma coluna exige ainda" quando não há `inicio` e o campo marcado não tem coluna própria.
- [ ] **Step 2: Rodar** → FALHA.
- [ ] **Step 3: Implementar.** Textos exatos do super admin: título "Campos obrigatórios da loja"; ajuda "Marque os campos que esta loja vai exigir. Onde passam a valer: Config da Loja, nas colunas do kanban."; contador "N de 39 marcados". Botão da coluna: "Exigir campos obrigatórios a partir daqui"; colunas depois dele mostram "incluída" (texto pequeno). O botão grava pelo mesmo Salvar da Config da Loja (nada grava antes do Salvar). Recusa `obrigatorios_config_invalida: inicio` traduzida em `erro-mensagem.ts`.
- [ ] **Step 4: Rodar** os testes novos + `tests/unit/obrigatorios-*.test.ts` + `tests/unit/manual-*.test.ts` + os de `configuracoes`/`config-loja-colab`; build e tsc.
- [ ] **Step 5: Manual** (como se usa: marcar na lista do super admin → ligar o botão na coluna → opcional coluna própria; freio) e commit.

---

## Adendo: obrigatórios da Integração na lista (dono escolheu A, 25/dez)

### Task 14: Banco — 4 condições novas no catálogo
**Files:** migration `supabase/migrations/20261231999600_obrig_campos_integracao.sql` + `supabase/rollback/20261231999600_obrig_campos_integracao_down.sql`; teste `tests/integration/obrig-campos-integracao.test.ts`; pinos/anti-drift (`obrig-anti-drift`, catálogo 39→43); `docs/regras/campos-obrigatorios.md` (catálogo, kit com 17 migrations, volta LIFO, freio: soltar o degrau 2 = 994000 → 998600 → 999500 → 999600 se a 999600 redefinir função que a 994000 reescreve), `docs/regras/deploys-e-volta.md`.
- [ ] **Step 1: Sonda.** Leia o portão da Integração (`_integracao_gates` e quem decide REF/SKU, Preço de custo, Cor base, Cor apelido; `docs/regras/integracao-api.md`) e escreva, para cada um dos 4, a expressão SQL que a Integração usa (por card e por variante; interno e comprado). Liste toda função `_obrig_*` que muda ao crescer o catálogo (`_obrig_catalogo`, `_obrig_unidades`, retrato/condições, `_obrig_na_comprado`, veredito D8: a que "unidade" cada condição nova pertence — derivada = nenhuma unidade do card a cumpre sozinha, exceto REF manual). Pergunta obrigatória: "como alguém fura esta trava, ou como ela trava um card para sempre?" (REF antes da coluna da REF; custo que só nasce depois; cor de outro cadastro).
- **Sonda FEITA (25/dez, `.superpowers/sdd/2026-12-24-campos-obrigatorios/task-14-report.md`) e decisões tomadas (spec, adendo "Definição de cada uma"):** REF/SKU e Cor base = espelho exato (paridade com `_integracao_retrato_core`); Preço de custo = previsto > 0 sem login (diferença do real documentada); Cor apelido = toda variante com grade tem apelido (sem selo). Unidades D8 conforme §6 do relatório.
- [ ] **Step 2: Testes que falham** (txn desfeita): REF/SKU e Cor base exigidas e cumpridas ≡ o portão da Integração para o mesmo card (interno, revenda, importado); Preço de custo ≡ previsto > 0; Cor apelido falta quando alguma variante com grade não tem apelido; `ref_sku` com coluna anterior à `ref_exibir_status` vale a partir da coluna da REF (card não trava); D8 com as condições novas; `_obrig_catalogo()` tem 43 chaves na ordem nova; `obrig_definir_permitidos` aceita as 4.
- [ ] **Step 3: Migration + `_down`** (md5 ANTES→DEPOIS no cabeçalho; RAISE ASCII; nomes de chave em `snake_case` como as 39: `ref_sku_definidos`, `preco_custo_calculado`, `cor_base_definida`, `cor_apelido_definida` — ajuste se a sonda mostrar nome melhor e diga).
- [ ] **Step 4:** rodar o novo + todos os `obrig-*` e `kanban-auto*` (um por vez); ensaiar `_down` → ida; docs; commit.

### Task 15: Telas — as 4 na lista + selo "Integração"
**Files:** `src/lib/obrigatorios/catalogo.ts` (`OBRIG_CAMPOS` 43, rótulos "REF / SKU", "Preço de custo", "Cor base", "Cor apelido"; campo `integracao: true` nos 19 equivalentes), espelhos TS da regra/condições (o que a Task 14 listar), `CamposObrigatoriosSuperAdminCard.tsx` (selo "Integração" ao lado do nome; contador "N de 43 marcados"), `CamposObrigatoriosCard.tsx` (REF/SKU: aviso quando a coluna escolhida vem antes da coluna da REF), `erro-mensagem.ts` (rótulos das faltas; Cor base/apelido dizem "preencha no cadastro da cor do tecido"), corvo (onde o clique leva: REF → campo REF; custo → seção de custo; cor → aviso do cadastro), Manual. Testes: unit do catálogo/selo/aviso + paridade TS×SQL das 4.
