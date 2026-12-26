# Plano de Implementação — Card nasce direto no Desenvolvimento (Deploy E, Parte c / E4)

**Data:** 26/dez/2026  
**Desenho de referência:** `docs/superpowers/specs/2026-12-26-card-nasce-desenvolvimento-design.md`  
**Worktree / Branch:** `deploy-e` (`deploy-e/integra`, base `aa6bffb9`)

---

## Tarefa 1 — Banco: Migration `20261231999700`, Rollbacks (`_down` e `_down_drop`) e Harness

1. **Criar `supabase/migrations/20261231999700_card_nasce_desenvolvimento.sql` (100% ASCII):**
   - Guardas de pré-condição (`nascedev9997_dep`, `nascedev9997_fn`, `nascedev9997_col`, `nascedev9997_trg`):
     - Conferir `salvar_config_loja(uuid,jsonb,jsonb,boolean)` no md5 `ANTES` (`3ec8cdbdc0cd3e57e639d77d9ee472d4`, da `999500`) ou `DEPOIS`.
     - Conferir `fn_modelo_ref_auto()` intacta (`6d68b20b0e5086a9a9dc0c87a8b42c69`).
     - Conferir forma das 3 colunas `nasce_dev_pp`, `nasce_dev_pa`, `nasce_dev_pi` se já existirem (reaplicação pós-`_down`).
   - Adicionar em `public.tenant_config` (`LOCK TABLE ... IN ACCESS EXCLUSIVE MODE` com `lock_timeout = '1500ms'`, até 3 tentativas, idempotente):
     - `nasce_dev_pp boolean NOT NULL DEFAULT false`
     - `nasce_dev_pa boolean NOT NULL DEFAULT false`
     - `nasce_dev_pi boolean NOT NULL DEFAULT false`
   - Redefinir `public.salvar_config_loja(uuid,jsonb,jsonb,boolean)` sobre o texto da `999500`:
     - Incluir `'nasce_dev_pp'`, `'nasce_dev_pa'`, `'nasce_dev_pi'` em `c_permitidas`, na validação booleana (`P0001 nasce_dev_config_invalida: <col>`) e no `UPDATE public.tenant_config`.
   - Criar `public.fn_modelo_nasce_desenvolvimento()` (`SECURITY DEFINER`, `search_path = public`, `REVOKE EXECUTE FROM PUBLIC, anon, authenticated`) + gatilho `trg_modelo_00_nasce_dev` (`BEFORE INSERT ON public.modelos FOR EACH ROW`).
   - Criar `public.fn_grade_programada_nasce_dev()` (`SECURITY DEFINER`, `search_path = public`, `REVOKE EXECUTE FROM PUBLIC, anon, authenticated`) + gatilho `trg_grade_programada_nasce_dev` (`AFTER INSERT ON public.modelo_grades REFERENCING NEW TABLE AS novas FOR EACH STATEMENT`).
   - Bloco `$pos$` validando md5 `DEPOIS`, preservação de ACL/atributos de `salvar_config_loja`, `has_function_privilege` falso em `PUBLIC/anon/authenticated` nas 2 funções de gatilho e existência/ordem alfabética de `trg_modelo_00_nasce_dev` antes de `trg_modelo_ref_auto`.
   - ⚠️ Não citar em comentários dentro do corpo das funções nenhum nome de função/tabela/coluna não utilizada (regra das varreduras de `_down_drop`).

2. **Criar `supabase/rollback/20261231999700_card_nasce_desenvolvimento_down.sql` (FREIO sem trava de tabela):**
   - Devolve `salvar_config_loja` ao texto `3ec8cdbdc0cd3e57e639d77d9ee472d4` (`999500`) e troca `fn_modelo_nasce_desenvolvimento()` e `fn_grade_programada_nasce_dev()` pelas versões neutras (`RETURN NEW;` / `RETURN NULL;`).

3. **Criar `supabase/rollback/20261231999700_card_nasce_desenvolvimento_down_drop.sql` (limpeza em horário calmo):**
   - Exige `salvar_config_loja` em `3ec8cdbd…`, as 2 funções no estado neutro e `current_setting('app.confirmo_apagar_nasce_dev', true) = 'sim'`.
   - Apaga `trg_modelo_00_nasce_dev`, `trg_grade_programada_nasce_dev`, as 2 funções e as 3 colunas de `tenant_config`.

4. **Registrar `999700` nos harnesses de integração:**
   - `tests/integration/obrig-helpers.ts`: adicionar `999700` no fim de `OBRIG_FILA` e em `TOPOS_DA_FILA` (para que `sem999500` / `dropObrigSePreciso` desfaçam `999700` antes de `999500` / `993000`).
   - `tests/integration/lossg-helpers.ts`: adicionar `999700` no fim de `LOSSG_SUCESSORAS` (`foraDoGancho: true`, `SIG_SALVAR_CONFIG_LOJA`: `3ec8cdbd… → <DEPOIS>`).

---

## Tarefa 2 — Biblioteca Pura, Config da Loja, Sheet (PA/PI auto-espelho), Auditoria e Manual

1. **Criar `src/lib/card-nasce-dev.ts`:**
   - `COLUNAS_NASCE_DEV = ["nasce_dev_pp", "nasce_dev_pa", "nasce_dev_pi"] as const`
   - `normalizarNasceDev(v: unknown): boolean` (`v === true`)
   - `primeiraColunaNasceDev(origem: "interno" | "revenda" | "importado", cfg: KanbanAutoConfig): { key: string; label: string } | null` (usa `fluxoDoModelo(origem, cfg)` filtrando `reprovado`).
2. **Atualizar `src/lib/config-loja-colab.ts`:**
   - Adicionar `nasce_dev_pp`, `nasce_dev_pa`, `nasce_dev_pi` a `COLUNAS_PAGINA` (32 → 35), `ConfigLojaColab`, `serializarColuna` e `ROTULOS`.
3. **Criar `src/components/admin/CardNasceDesenvolvimentoCard.tsx` e ligar em `src/routes/_authenticated/admin/configuracoes.tsx`:**
   - Exibir abaixo de "Status do Kanban" quando `blocos.statusKanban` estiver ativo.
   - Switches independentes para **PP** (sempre), **PA** (`modules.produto_acabado`) e **PI** (`modules.produto_importado`), indicando a 1ª coluna atual onde cada tipo nascerá.
   - Mapear as 3 colunas para `"cfg:nasce_dev"` em `BLOCO_DA_COLUNA` e formatar `"ligado"` / `"desligado"` no resumo de conflito.
4. **Sincronizar REF na auto-criação de espelho PA/PI pelo Sheet (`src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts`):**
   - No INSERT de card novo (`modelos`), selecionar `id, ref`; ao auto-criar o espelho em `salvar_produto_acabado` ou `salvar_produto_importado`, enviar `ref` em `_dados` quando o card já nasceu com `ref` preenchida, evitando gerar uma 2ª REF divergente.
5. **Atualizar Auditoria (`src/lib/audit-legivel.ts`) e Manual (`src/lib/manual/conteudo/`):**
   - `CAMPO_LABEL` e `CAMPOS_SIM_NAO` para `nasce_dev_pp`, `nasce_dev_pa`, `nasce_dev_pi`.
   - Documentar a opção no Manual do sistema.

---

## Tarefa 3 — Testes (Unit + Integração), Verificação Anti-Drift, Build/TSC e Documentação

1. **Testes unitários:**
   - `tests/unit/card-nasce-dev.test.ts` (normalização, resolução da 1ª coluna por origem PP/PA/PI, serialização/diff em `COLUNAS_PAGINA`, rótulos de Auditoria e render do `CardNasceDesenvolvimentoCard` por módulos).
   - Ajustar contagem `COLUNAS_PAGINA` (32 → 35) nos testes existentes (`tests/unit/config-loja-colab.test.ts`, `tests/unit/config-loja-obrigatorios.test.ts`).
2. **Testes de integração (`tests/integration/card-nasce-desenvolvimento.test.ts`, transacionais na cópia local `127.0.0.1:54422`):**
   - `salvar_config_loja`: gravação, `P0409` por coluna, recusa `P0001 nasce_dev_config_invalida`, Auditoria.
   - Nascimento desligado vs ligado para **PP**, **PA** e **PI** nas portas reais (INSERT direto como tela/Duplicar, `_plan_tecido_criar_card_core`, `_replicar_cards_plan_tecido_core`, `importar_modelo_linha`, `_criar_card_produto_acabado_core`, `_criar_card_produto_importado_core`, `importar_produto_linha`, `criar_card_simulacao`).
   - 1ª coluna customizada em `status_kanban` e em `revenda_kanban_colunas`; card que nasce `reprovado` não entra no Desenvolvimento.
   - REF automática em PP + prova de **zero consumo** de `_modelo_ref_next_num` em PA/PI + auto-geração da REF comprada quando card PA/PI nasce sem espelho.
   - Congelamento de `grades_programada` na 1ª grade do card nascido no Dev + preservação de `NULL` em variante adicionada depois (paridade F5-2).
   - Interação com Kanban Automático e com Campos Obrigatórios da Parte (a) exigidos na 1ª coluna (nasce sem erro e fica retido pelo teto na 1ª coluna).
   - Ciclo completo LIFO: `ida → _down (freio) → _down_drop → ida`, verificando `fn_modelo_ref_auto` intocada e guardas de md5/ACL.
3. **Verificações finais e docs:**
   - Rodar suítes afetadas (`obrig-config`, `obrig-inicio-kanban`, `regerar-ref-card`, `grade-programada`, `mod-5-rev`, `seg-s1`, `seg-s5`, unit tests), `npx tsc --noEmit` e `npm run build`.
   - Atualizar `docs/regras/config-da-loja.md`, `docs/regras/deploys-e-volta.md`, `docs/regras/campos-obrigatorios.md` e `/Users/sunglee/PLM + Criação/handoff.md`.
