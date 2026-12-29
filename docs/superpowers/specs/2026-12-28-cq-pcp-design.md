# Desenho — Deploy F (71º): CQ do PCP (`PCP › CQ` + Medidas da Peça + Config da Loja)

**Data:** 28/dez/2026 · **Branch / Worktree:** `deploy-f/integra` (`plm-pcp/.claude/worktrees/deploy-f`, base `228027d1` = 70º no ar)
**Aprovado pelo dono:** 23/dez (lista + Sheet de Medidas da Peça), 27/dez (momento após Expedição + Reabrir + permissão própria), 28/dez (P1 = A mesma permissão; P2 = A + toggle na Config da Loja com Acessórios desligado por padrão; resumo final aprovado com `"sim"`).

---

## 1. Contexto e objetivo

- A antiga tela de CQ em `/expedicao/cq` foi renomeada para **Expedição** no 59º deploy (`producao_cq` = recebimento, conserto, lavagem e defeito). **Não existe CQ na Expedição**: o novo **CQ do PCP** (`/pcp/cq`) é o único Controle de Qualidade do sistema.
- O **CQ do PCP** entra **depois do recebimento confirmado na Expedição** (`cqLiberado(cad) === true`, quando a Grade Real está consolidada em `cad_grades.grades_reais`) e permite conferir as **Medidas da Peça (em cm × tamanhos)**, confirmar a aprovação da peça e reabri-la quando necessário.

---

## 2. Decisões fechadas do dono

1. **Escopo do Deploy F:** somente o CQ do PCP (o erro do Dashboard foi movido para o Deploy H).
2. **Momento de entrada:** só entram no `PCP › CQ` produtos **já recebidos e confirmados na Expedição** (`cqLiberado`: Pré confirmado e, se houver serviço pós-costura ativo, Pós confirmado).
3. **Configuração da Loja (`/admin/configuracoes`):** card colaborativo **"CQ do PCP"** (`salvar_config_loja`, CAS por coluna `P0409` + Auditoria Sim/Não), com 4 interruptores que definem quais produtos entram na lista do `PCP › CQ`:
   - `cq_pcp_pp` (**PP — Produção Própria / interno**): `boolean NOT NULL DEFAULT true`.
   - `cq_pcp_pa` (**PA — Produto Acabado / revenda**): `boolean NOT NULL DEFAULT true` (exibido quando `modules.produto_acabado` está ativo).
   - `cq_pcp_pi` (**PI — Produto Importado**): `boolean NOT NULL DEFAULT true` (exibido quando `modules.produto_importado` está ativo).
   - `cq_pcp_acessorios` (**Acessórios — grupo Acessórios / tamanho `UN`**): `boolean NOT NULL DEFAULT false` (desligado de fábrica, pois acessórios não possuem medidas de roupa como ombro a ombro, busto, cintura e quadril). Quando ligado pela loja, produtos do grupo Acessórios (`ehGrupoAcessorio`) entram na lista com coluna única `UN` e **sem** as 5 linhas fixas de roupa (apenas linhas manuais).
   - *Regra de precedência:* se o grupo do produto é Acessórios (`ehGrupoAcessorio`), vale `cq_pcp_acessorios` (e exige também o interruptor da família PP/PA/PI ligado); nos demais grupos, vale o interruptor da família (`cq_pcp_pp` / `cq_pcp_pa` / `cq_pcp_pi`). Desligar um interruptor apenas oculta o tipo da lista (nunca apaga medidas já salvas no banco).
4. **Permissão própria (`producao_cq_pcp`):**
   - Nova página em `PAGES_CATALOG` dentro do módulo `pcp` (`gate: "producao"`), rótulo `"CQ"`, URL `/pcp/cq` em `PAGE_URLS`, ícone em `PAGE_ICONS`.
   - Começa **fechada** para usuários comuns (sem backfill; `tenant_admin` e `super_admin` passam por `user_can_view`/`user_can_edit`).
   - **Ver** = consulta a lista e abre o Sheet em modo somente leitura navegável (`BotaoLeitura` no Voltar).
   - **Editar** = digita medidas, salva rascunho, **Confirma** e **Reabre** (P1 = A, mesma permissão).
   - Garantida também no banco: `SELECT` via policy `producao_cq_pcp_sel` (`tenant_id = get_user_tenant_id() AND user_can_view('producao_cq_pcp')`), escrita somente pelas RPCs DEFINER com `_exige_modulos('producao')` e `_seg_exige_pagina('producao_cq_pcp')`.
5. **Lista de `PCP › CQ` (`/pcp/cq`):**
   - Busca por **REF** ou **Nome**.
   - **5 filtros:** *Coleção* (`rotuloColecaoDoModelo` + `colecoes(nome)`), *Subcoleção* (`modelos.subcolecao`), *Lançamento* (`modelos.semana`), *Categoria* (`categorias_produto.nome`), *Subcategoria* (`subcategorias1_produto.nome`).
   - **Agrupamentos:** seletor na barra da lista com *Pendente × Confirmado* (padrão), *Por tecido* (Tecido 1 `artigos.nome` nos internos; Categoria do tecido / Material do aviamento ou `"Sem tecido"` em PA/PI), *Status + Tecido* e *Lista simples*.
6. **Sheet do item (`Medidas da Peça`):**
   - **Cabeçalho (somente leitura):** miniatura da foto com zoom (`ModeloResumoFoto`), **Nome**, **REF** (+ `VersaoBadge`), **Referência do molde** (`modelos.molde`, `"—"` quando vazio), **Proporção** (formatada em número ou letra conforme `modelos.tamanho_tipo`, ou `"UN"` em Acessórios) e **Grade Real** (`cad_grades.grades_reais`, por cor/variante × tamanhos visíveis no `tamanho_tipo` do produto, com total real).
   - **Tabela digitável `"Medidas da Peça"` (em cm):**
     - **Colunas:** tamanhos visíveis do produto conforme `modelos.tamanho_tipo` (`tamanhosVisiveis(gradeDaLoja, tipoEfetivo(modelo.tamanho_tipo), chavesComValorOuProporcao)`, ou `["UN"]` em Acessórios).
       - **Decisão do dono, 29/dez: A** — a ficha mostra uma coluna de medida para TODO tamanho que tem peça, mesmo que a grade da loja não tenha mais esse tamanho: as colunas são as mesmas, na mesma ordem, da Grade Real do cabeçalho (grade da loja + tamanhos com peça fora dela), mais o tamanho que só existe numa medida já salva. A regra acima (só a grade da loja) fica substituída por esta.
     - **Linhas padrão (peças não-Acessórios):** `OMBRO A OMBRO`, `BUSTO`, `CINTURA`, `QUADRIL`, `COMPRIMENTO TOTAL`.
     - **Linhas manuais (`"+ Adicionar linha"`):** abaixo das linhas padrão (ou desde a 1ª linha em Acessórios), botão `"+ Adicionar linha"` com campo de nome digitável e botão de remover linha manual enquanto `status = 'pendente'`.
     - **Células:** valores numéricos em `cm` (`>= 0`, `<= 9999`, até 2 casas decimais, aceitando vírgula/ponto na digitação; célula vazia = sem medida naquele tamanho). Todas as células são opcionais (nenhuma medida é calculada ou puxada de outra tela).
   - **Ciclo e rodapé sticky (`ui-edicao.md`):**
     - Em **Pendente**: `Cancelar` (Voltar com `useUnsavedGuard`), `Salvar` (rascunho sem confirmar) e `Confirmar` (salva as medidas e marca `status = 'confirmado'`, carimbando autor e data/hora).
     - Em **Confirmado**: tabela e linhas bloqueadas para edição, selo `Confirmado` (com quem confirmou e data/hora no fuso da loja), botão `Voltar` e botão `Reabrir` (volta a `pendente` mantendo todas as medidas já digitadas, carimbando quem reabriu e data/hora).

---

## 3. Modelo de dados, RPCs, Segurança e Auditoria

### 3.1. Migrations (`20261231999900` e `20261231999910`)
1. **`20261231999900_cq_pcp_config_e_medidas.sql`** (+ `_down.sql` freio + `_down_drop.sql` com `SET app.confirmo_apagar_cq_pcp='sim'`):
   - **`tenant_config`:** 4 colunas booleanas (`cq_pcp_pp DEFAULT true`, `cq_pcp_pa DEFAULT true`, `cq_pcp_pi DEFAULT true`, `cq_pcp_acessorios DEFAULT false`), adicionadas à lista branca `c_permitidas` (37 → 41; `COLUNAS_PAGINA` 35 → 39), à validação booleana (`P0001 cq_pcp_config_invalida: <coluna>`) e ao `UPDATE` de `salvar_config_loja(uuid,jsonb,jsonb,boolean)` (sobre o texto `e7133f6e7e2ae345b50598ba56ace974` da `999700`).
   - **Tabela `public.producao_cq_pcp`:**
     - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
     - `tenant_id uuid NOT NULL REFERENCES public.tenants(id)`
     - `modelo_id uuid NOT NULL REFERENCES public.modelos(id) ON DELETE CASCADE`
     - `status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'confirmado'))`
     - `linhas jsonb NOT NULL DEFAULT '[]'::jsonb` — formato canônico fixo:
       `[{"chave": "ombro_a_ombro", "rotulo": "OMBRO A OMBRO", "manual": false, "medidas": [{"tam": "34|PPP", "cm": 38.5}]}]`
       *(Chaves JSON internas fixas `["chave", "cm", "manual", "medidas", "rotulo", "tam"]`, garantindo que nenhum tamanho customizado nem nome de linha manual vire chave JSON arbitrária na Auditoria!)*
     - `confirmado_em timestamptz`, `confirmado_por uuid`, `confirmado_por_nome text`
     - `reaberto_em timestamptz`, `reaberto_por uuid`, `reaberto_por_nome text`
     - `rev integer NOT NULL DEFAULT 1`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`
     - Índices planos `producao_cq_pcp_modelo_idx (modelo_id)` e `producao_cq_pcp_tenant_idx (tenant_id)` (sem `UNIQUE` em coluna única para manter embed PostgREST em array `producao_cq_pcp(...)`).
     - Gatilhos:
       - `trg_producao_cq_pcp_unico` (`BEFORE INSERT`, `_producao_cq_pcp_unico()`, 1:1 por `modelo_id`).
       - `trg_aab_loja_fk_ins` e `trg_aab_loja_fk_upd` (`fn_seg_loja_fk('modelo_id:modelos')`, cobrindo a catraca `seg-b-loja-fk-drift.test.ts` em `COBERTAS`).
       - `audit_producao_cq_pcp` (`AFTER INSERT OR DELETE OR UPDATE`, `fn_audit()`; como o nome começa por `producao_`, `_auditoria_area` já classifica em `'pcp_servicos'` sem redefinição!).
     - RLS ligada, `REPLICA IDENTITY FULL`, `REVOKE ALL` de `PUBLIC, anon, authenticated`, `GRANT SELECT` apenas para `authenticated`, publicação em `supabase_realtime`, e policy `producao_cq_pcp_sel` como último comando antes do `COMMIT`.
   - **RPCs (wrapper + `_core` DEFINER com `search_path = public` e `REVOKE EXECUTE` de `PUBLIC, anon, authenticated` nos `_core` e função de gatilho):**
     - `salvar_cq_pcp(_modelo_id uuid, _linhas jsonb, _confirmar boolean DEFAULT false, _rev_base integer DEFAULT NULL) RETURNS jsonb`
     - `reabrir_cq_pcp(_modelo_id uuid, _rev_base integer DEFAULT NULL) RETURNS jsonb`
     - Erros ASCII puros traduzidos em `src/lib/erro-mensagem.ts`: `cq_pcp_expedicao_pendente`, `cq_pcp_ja_confirmado`, `cq_pcp_nao_confirmado`, `cq_pcp_linhas_invalidas: <detalhe>`, `conflito_versao: cq_pcp` (`P0409`), `nao_encontrado: modelo` (`P0002`).
2. **`20261231999910_cq_pcp_auditoria_valores.sql`** (+ `_down.sql`):
   - Só catálogo: redefine `_auditoria_numjson_ok(text,text)` sobre a `998800` (`9f2df31547925d63339f9a6c07c6f309`), acrescentando `'producao_cq_pcp.linhas', 'producao_cq_pcp.rev'` ao fim da lista `'tabela.coluna'`, espelhado em `src/lib/auditoria/mascara.ts` e `tests/fixtures/audit-campos-sensiveis.ts`.

### 3.2. Colaboração, Realtime, Setas ao vivo e Manual
- **Realtime nas listas:** `producao_cq_pcp` entra em `REALTIME_INVALIDATION_TABLES` / `BUSINESS_TABLES` invalidando `["pcp-cq-list"]` (e `modelos` / `controle_qualidade` também invalidam `["pcp-cq-list"]`).
- **Colaboração e setas no Sheet:** `useColabRegistro` no registro `producao_cq_pcp` (ou `modeloId` quando ainda sem linha gravada, canal `cq-pcp`) + `<ColabPresenceOverlay>` + `<CursoresDoRegistro tela="cq-pcp" registroId={modeloId} scopeRef={colabScopeRef} />` (registrada em `ancora-dom.ts`, `cursores-do-registro-telas.test.ts` [6 → 7 telas] e Manual de Colaboração).
- **Manual (`src/lib/manual/conteudo/`):** documentação de `PCP › CQ`, do card `"CQ do PCP"` na Config da Loja e da 7ª tela das setas ao vivo.
