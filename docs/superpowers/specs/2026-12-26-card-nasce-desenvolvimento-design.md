# Desenho — Card nasce direto no Desenvolvimento (Deploy E, Parte c / E4)

**Data:** 26/dez/2026  
**Worktree / Branch:** `deploy-e` (`deploy-e/integra`)  
**Status:** Aprovado pelo dono em 26/dez/2026 ("parecem certos")  
**Posição no Deploy E:** Parte `(c)` na ordem `a → c → d → b → e` (um deploy único no fim da frente; migrations numeradas depois da `20261231999600`).

---

## 1. Objetivo

Permitir que cada loja escolha, em **Admin › Configurações da Loja** (`/admin/configuracoes`), se os cards recém-criados já devem **nascer diretamente na 1ª coluna do kanban de Desenvolvimento** (sem precisar clicar em *"Enviar Ordem de Criação"*), com controle independente por tipo de card:

- **PP** — Produção Própria / card interno (`modelos.origem = 'interno'`)
- **PA** — Produto Acabado / revenda (`modelos.origem = 'revenda'`)
- **PI** — Produto Importado (`modelos.origem = 'importado'`)

Quando **desligado** (padrão em todas as lojas): o comportamento permanece idêntico ao atual (`ordem_criacao_enviada = false`, card fica só no Planejamento até o envio explícito da Ordem de Criação).

---

## 2. Configuração da Loja e Colaboração

### 2.1. Banco (`public.tenant_config` + `public.salvar_config_loja`)
Três colunas booleanas independentes em `public.tenant_config`:
- `nasce_dev_pp boolean NOT NULL DEFAULT false`
- `nasce_dev_pa boolean NOT NULL DEFAULT false`
- `nasce_dev_pi boolean NOT NULL DEFAULT false`

**Por que 3 colunas booleanas (e não um `jsonb`):**
1. **Concorrência fina (`P0409` por coluna):** `salvar_config_loja` faz compare-and-set coluna a coluna; dois administradores mexendo em tipos diferentes (ex.: um liga `PP`, outro liga `PA`) não colidem.
2. **Auditoria nativa sem tocar na máscara:** o crivo `_auditoria_numjson_ok` só mascara números, listas e `jsonb`; booleanos passam direto para quem vê a Auditoria sem redefinir `_auditoria_numjson_ok` (`998800`) nem `_auditoria_dados_mascarados` (`999600`), e `audit-legivel.ts` (`CAMPOS_SIM_NAO` + `CAMPO_LABEL`) exibe `"Não → Sim"` com rótulo claro.
3. **Sem estado inválido em escrita direta:** mesmo que o admin da loja faça `UPDATE tenant_config` direto pela API, o tipo `boolean NOT NULL` impede lixo estrutural; em `salvar_config_loja`, valores não-booleanos retornam `P0001 nasce_dev_config_invalida: <coluna>`.

`COLUNAS_PAGINA` (`src/lib/config-loja-colab.ts`) passa de **32 para 35 colunas** (e `c_permitidas` de `salvar_config_loja`, de 34 para 37).

### 2.2. Tela (`/admin/configuracoes`)
Novo card **`CardNasceDesenvolvimentoCard`** (*"Nascer direto no Desenvolvimento"*), exibido quando `blocos.statusKanban` está ativo (`criacao && !isStockOnly`), logo abaixo de **"Status do Kanban"**:
- `data-colab-path="cfg:nasce_dev"` (as 3 colunas apontam para `"cfg:nasce_dev"` em `BLOCO_DA_COLUNA`).
- Três linhas com `Switch` (desabilitadas até `hydrated`):
  - **PP — Produção Própria (card interno):** sempre visível quando `criacao` está ligado; mostra a 1ª coluna ativa de `status_kanban` (ex.: *"Nasce em: Ficha Criada"*).
  - **PA — Produto Acabado (revenda):** visível quando `modules.produto_acabado` está ligado; mostra a 1ª coluna ativa do fluxo de comprados (`revenda_kanban_colunas` filtrando `status_kanban`, ou `status_kanban` quando vazio).
  - **PI — Produto Importado:** visível quando `modules.produto_importado` está ligado (funciona inclusive em loja que só tem PI sem PA); mostra a 1ª coluna ativa do fluxo de comprados.
- Esconder PA ou PI quando o módulo correspondente está desligado **não apaga** o valor gravado.

---

## 3. Regra Única de Nascimento no Banco (todas as 10 portas)

### 3.1. Fonte única: gatilho `BEFORE INSERT ON public.modelos`
Em vez de espalhar `if` pelas 10 portas de criação (Novo modelo no Sheet, Criar vários cards, vaga do Plan. Tecido, Replicar do Plan. Tecido, Duplicar no Sheet/Mural, Simulação do OTB, Importar planilha de Modelos, "Criar card(s)" de PA/PI, Replicar PA/PI e Importar planilha de Produtos), a regra mora num único gatilho:

- **`trg_modelo_00_nasce_dev`** (`BEFORE INSERT ON public.modelos FOR EACH ROW EXECUTE FUNCTION public.fn_modelo_nasce_desenvolvimento()`).
- Pelo nome alfabético (`trg_modelo_00_nasce_dev`), roda **depois** dos portões de segurança/fechamento (`trg_aaa_seg_pagina`, `trg_aab_lacrado_so_rpc`, `trg_aab_seg_fechamento`) e **antes** de `trg_modelo_markup_congela`, `trg_modelo_mo_flag`, `trg_modelo_ref_auto` e `trg_zz_obrig_criacao_ins`.
- Como é **somente `BEFORE INSERT`** (não dispara em `UPDATE`), não altera o inventário de gatilhos de `UPDATE` verificado por `mod-5-rev.test.ts`.

### 3.2. Condições e campos preenchidos no `INSERT`
Quando `NEW.tenant_id IS NOT NULL`:
1. Se `coalesce(NEW.ordem_criacao_enviada, false)` já for `true`, ou se o card nascer reprovado (`_kanban_norm(NEW.status_planejamento) = 'reprovado'` ou `_kanban_norm(NEW.status_desenvolvimento) = 'reprovado'`), **não faz nada** (`RETURN NEW`).
2. Lê `nasce_dev_pp`, `nasce_dev_pa`, `nasce_dev_pi`, `status_kanban` e `revenda_kanban_colunas` da loja:
   - `origem = 'revenda'` → olha `nasce_dev_pa` (`v_comprado = true`)
   - `origem = 'importado'` → olha `nasce_dev_pi` (`v_comprado = true`)
   - demais (`'interno'` / nulo) → olha `nasce_dev_pp` (`v_comprado = false`)
   - Se a chave do tipo for `false` (ou loja sem linha em `tenant_config`), **não faz nada** (`RETURN NEW`).
3. Resolve a **1ª coluna ativa do fluxo** daquela origem:
   - Primeiro elemento de `_kanban_fluxo(cfg, v_comprado)` cujo `_kanban_norm(col) <> 'reprovado'`; fallback `'em_modelagem'` apenas se o quadro estiver vazio.
4. Preenche na linha `NEW`:
   - `NEW.created_at := coalesce(NEW.created_at, now());`
   - `NEW.ordem_criacao_enviada := true;`
   - `NEW.ordem_criacao_enviada_at := coalesce(NEW.ordem_criacao_enviada_at, NEW.created_at);`
   - `NEW.status_planejamento := CASE WHEN NEW.status_planejamento = 'aprovado' THEN 'aprovado' ELSE 'planejado' END;` (mesma regra `statusAoEnviarOrdem` do Sheet)
   - `NEW.status_desenvolvimento := v_col1;`

---

## 4. Efeitos Colaterais Tratados

### 4.1. REF automática e proteção da sequência de PA/PI (sem tocar em `fn_modelo_ref_auto`)
- `public.fn_modelo_ref_auto()` é mantida **100% intocada** (`md5 = 6d68b20b0e5086a9a9dc0c87a8b42c69`, preservando os pinos de `20261201110000_regerar_ref_card.sql`, `regerar-ref-card.test.ts` e `leves-l3.test.ts`).
- **Em PP (`interno`):** `trg_modelo_ref_auto` roda logo em seguida no mesmo `BEFORE INSERT`, vê `NEW.ordem_criacao_enviada = true`, gera `NEW.ref_auto` quando já há Categoria/Grupo e já revela em `NEW.ref` se `ref_exibir_status` estiver na 1ª coluna.
- **Em PA / PI (`revenda` / `importado`):**
  - Nas portas em que o produto já existe (`_criar_card_produto_acabado_core`, `_criar_card_produto_importado_core`, `_replicar_produtos_*_core`, `importar_produto_linha`), `NEW.ref` já chega preenchida com a REF do produto. Para impedir que `fn_modelo_ref_auto` veja `NEW.ref_auto` vazia e consuma um número extra de `_modelo_ref_next_num`, `fn_modelo_nasce_desenvolvimento()` preenche a sombra `NEW.ref_auto` a partir de `NEW.ref` (`NEW.ref` se termina em dígitos, senão `NEW.ref || '0'`). Assim `fn_modelo_ref_auto` não consome contador nem altera `NEW.ref`.
  - Na criação direta de card comprado pelo Sheet (`PlanejamentoDetail` / `duplicarCard`), onde `modelos` é inserido antes do espelho em `produtos_acabados`/`produtos_importados` e `NEW.ref` chega vazia: quando há `NEW.categoria_principal_id`, `fn_modelo_nasce_desenvolvimento()` gera `NEW.ref` pela fórmula oficial do comprado (`_ref_montar_sigla` para `'acabado'`/`'importado'` + regra de Acessórios + `_produto_acabado_ref_next`/`_produto_importado_ref_next`) e popula `NEW.ref_auto := NEW.ref`; no `usePlanejamentoSave.ts`, a auto-criação do produto espelho passa a `ref` já gravada no card para `salvar_produto_acabado`/`salvar_produto_importado`, mantendo card e produto com a mesma REF (1 único número consumido).

### 4.2. Grade Programada (`modelo_grades.grades_programada`)
- Hoje `trg_modelo_grade_programada` só congela em `AFTER UPDATE OF ordem_criacao_enviada ON modelos`.
- Novo gatilho `trg_grade_programada_nasce_dev` (`AFTER INSERT ON public.modelo_grades REFERENCING NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_grade_programada_nasce_dev()`):
  - Só atua em linhas recém-inseridas com `grades_programada IS NULL` cujo `modelos` pai **nasceu direto no Desenvolvimento** (`m.ordem_criacao_enviada IS TRUE AND m.ordem_criacao_enviada_at IS NOT NULL AND m.ordem_criacao_enviada_at = m.created_at`).
  - Congela `grades_programada = grades` se ainda estamos na transação de criação do card (`m.created_at = now()`) **ou** se o card ainda não tinha nenhuma linha com `grades_programada IS NOT NULL` antes desse lote (1ª grade salva de um card que nasceu sem grade no Sheet).
  - Variantes adicionadas posteriormente num card que já tem Programada congelada continuam com `grades_programada IS NULL`, preservando a regra F5-2 (`grade-programada.test.ts`).

### 4.3. Kanban Automático, Histórico, SLA/Leadtime e Campos Obrigatórios (Parte a)
- **Histórico (`trg_kanban_historico`):** grava no `INSERT` a entrada na `v_col1` resolvida para a loja/origem.
- **Kanban Automático (`trg_kanban_fila_ins`):** já dispara em `AFTER INSERT WHEN (NEW.ordem_criacao_enviada)` e deriva a coluna no `COMMIT`, respeitando os requisitos do kanban e o teto dos campos obrigatórios (`998500`).
- **Campos Obrigatórios (`995700`/`996000`):** criar o card continua livre (`C13`: marcador de 10 min nas portas da tela e isenção de `DEFINER` nas RPCs); após criado na 1ª coluna, o card fica sujeito ao teto de saída e à regra `D8` nos próximos salvamentos.
- **Leadtime / Dashboards:** etapa Planejamento mede `0 dias` (`ordem_criacao_enviada_at::date - created_at::date = 0`) e o card entra imediatamente no funil de Desenvolvimento.

---

## 5. Ida, Volta (LIFO) e Segurança

- **Migration:** `supabase/migrations/20261231999700_card_nasce_desenvolvimento.sql` (entra **depois da `999600`** na ida).
- **Volta rápida (`_down`, sem trava de tabela):** `supabase/rollback/20261231999700_card_nasce_desenvolvimento_down.sql` — devolve `salvar_config_loja` ao texto exato da `999500` (`3ec8cdbdc0cd3e57e639d77d9ee472d4`) e neutraliza `fn_modelo_nasce_desenvolvimento()` (`RETURN NEW;`) e `fn_grade_programada_nasce_dev()` (`RETURN NULL;`). Sai **antes da `999600_down` e da `999500_down`** na volta LIFO.
- **Limpeza opcional (`_down_drop`, horário calmo):** `supabase/rollback/20261231999700_card_nasce_desenvolvimento_down_drop.sql` — exige `SET app.confirmo_apagar_nasce_dev='sim'`, remove os 2 gatilhos, as 2 funções e as 3 colunas de `tenant_config`.
- **Segurança (Invariante 9 e S1/S5):** `REVOKE EXECUTE` de `PUBLIC, anon, authenticated` nas 2 funções de gatilho `SECURITY DEFINER` com `SET search_path TO 'public'`; `salvar_config_loja` preserva exatamente seu `ACL`, atributos e checagem de admin/módulo.
