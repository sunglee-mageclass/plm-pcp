# Lacrado: botão Fechar/Fechado que trava a grade — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o Select "Lacrado" vira um botão Fechar/Reabrir com permissão própria; fechado, o status mostra "Lacrado" e a grade planejada do produto fica travada no banco em todas as portas, com a grade real livre.

**Architecture:** `modelos.lacrado` continua sendo a verdade (o status é derivado só na exibição). A trava é um gatilho PRÓPRIO, por linha e imediato, em `modelo_grades` (molde do `trg_aab_custo_fechado`: critério `auth.uid()`, atravessa RPC DEFINER), que compara só as PEÇAS da linha; nenhuma função existente de grade/CAD/recebimento é redefinida. A coluna `lacrado` só muda pelas 2 RPCs novas (gatilho em `modelos` com GUC ligada só pelos cores). As telas só espelham.

**Tech Stack:** Postgres (Supabase) + migrations SQL com guarda md5; React + TS + TanStack Query; Vitest (unit + integração em transação revertida na cópia local).

**Spec:** `docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md` (ler junto; este plano não reabre nenhuma decisão dela).

## Decisão do dono em 18/dez, 13h55 (PREVALECE sobre o resto deste arquivo)

Pergunta: no produto comprado (Acabado e Importado) lacrado, a grade PEDIDA dentro da OC continua editável? Resposta: **"se estiver lacrado, isso não deve ser editável"**. A grade pedida da OC também trava; para mudar o pedido, é preciso reabrir o lacrado. Continuam livres a recebida, o defeito, o recebimento e a grade real.

Muda neste plano: cai a parte do D4 que deixava `grade_detalhe` livre, cai o limite D11(c) e a pergunta 2 está respondida. **Falta detalhar antes de construir a Task 2 (banco) e a Task 8 (tela):**
- gatilho próprio em `ocs_p_acabado_itens` e `ocs_importado_itens` que compara só a `pedida` de `grade_detalhe` (e `grade_proporcao`, se mudar peças) e recusa com o card lacrado; `recebida` e `defeito` neutros, para `receber_item_oc_*` seguir funcionando;
- proporção e quantidade por cor do produto (`produtos_acabados`/`produtos_importados` e variantes) travadas também no banco, porque chegam à pedida da OC;
- tirar o produto da OC, adicionar e "Fazer pedido" de produto já lacrado: definir (a pedida que nasce igual à grade lacrada não muda a grade);
- OC com vários produtos: só o item do produto lacrado trava, os outros seguem editáveis;
- tela da OC (`oc-p-acabado`, `oc-p-importado`): células da pedida cinza com o motivo; testes e Manual.

## Global Constraints

- Banco de teste: SÓ a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt`, `~/.sistrama`, produção. Vitest com `DATABASE_URL` local e caminhos LITERAIS de arquivo. Nada de `git stash`; não tocar nas portas 5173/5190.
- Migrations: `20261231470000` em diante (400000–450000 são do loss; 460000+ do corvo fase 2). Cada uma com `_down` em `supabase/rollback/`, guarda md5 ANTES/DEPOIS (P0001 e nada muda), idempotente, pós-condição (md5, ACL, 1 assinatura por nome). `_down_drop` separado e opcional. Volta LIFO.
- Função existente só muda por **troca de texto exata** sobre o `pg_get_functiondef` vivo (gerador, como nas frentes anteriores). **Proibido redefinir** `_salvar_cad_completo_core`, `_enviar_modelo_para_cad_core`, os `_receber_*_core`, `salvar_explosao*`, `_e1_*`, `salvar_card_planejamento`, `salvar_config_loja`, `_estoque_aviamento_core` (o loss redefine vários; esta frente não precisa de nenhum).
- `_core` novo: `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated`. Função de gatilho idem. Conferir com `has_function_privilege`.
- Mensagem de `RAISE` em ASCII. Códigos: 42501 (recusa de permissão/trava), P0001 (regra), P0002 `nao_encontrado: modelo`, P0409 `conflito_versao: modelo`.
- Testes de banco com **usuário comum** (nunca super admin, que fura a permissão) e com super admin só onde o caso é "super passa".
- Texto de tela, Manual, comentários e commits em português simples. `vite build` não roda tsc: `npx tsc --noEmit` antes de cada commit de tela.
- Modelos: **Sonnet** constrói tudo e revisa telas; **Opus** revisa as migrations (Tasks 1–4) e faz a revisão final da frente. O coordenador commita; o executor não faz `git push`.
- Texto exato das recusas no banco (o front traduz pelo prefixo):
  `lacrado_so_por_rpc` (42501) · `fechar_sem_permissao: lacrado` (42501) · `lacrado_grade_travada` (42501, `DETAIL` = nome de quem lacrou, vazio no lacrado antigo) · `lacrado_reprovado` (P0001) · `lacrado_sem_grade` (P0001).
- Chave da permissão: `criacao_planejamento:fechar_lacrado`, rótulo **"Fechar/reabrir lacrado"**.

## Decisões do plano (com evidência)

**D1. Mecanismo da trava = gatilho BEFORE por linha em `modelo_grades`, comparando só as peças.**
- Quase todo gravador de `modelo_grades` passa por `_e1_grade_gravar`, que escreve só a diferença ("conjunto igual = nenhuma DML", corpo :378-430): `_salvar_modelo_bom_core`, `_salvar_cad_completo_core` (:134), `_salvar_grade_revenda_core` (:69), `_e1_card_gravar_do_plano` (:436), `importar_modelo_linha`, `_replicar_cards_plan_tecido_core`, `_aplicar_plan_tecido_grade_core`. Salvar o card, o CAD ou o plano com a MESMA grade não gera DML em `modelo_grades`, então passa sem tocar em nenhuma dessas funções.
- Os ramos de UPDATE do `_e1_grade_gravar` regravam a linha com a grade igual para mexer em `variante_numero` (renumeração, campo `de`), `grades_programada` e nas marcas da sobra. Por isso o gatilho compara **só `grades` e `grade_total` normalizados**; o resto é neutro. Renumerar o Tecido 1 (`_e1_t1_compactar`, :405-408 do `_e1_card_gravar_do_plano`) passa.
- Descartado: gatilho adiado comparando com um retrato da grade tirado no fechamento. Cobre qualquer gravador, mas o erro só sai no COMMIT: o `exportar_salvar_grades` captura erro por item (bloco EXCEPTION :129-134) e perderia a resposta por item (o bloco de 50 cairia inteiro); exige coluna de retrato, correção dos lacrados antigos e 5 gatilhos.
- Único apaga-e-reinsere de `modelo_grades` por usuário: `_aplicar_produto_ao_modelo_core` (DELETE :33 + INSERT). É botão explícito do card de Produto Acabado (`ProdutoCard.tsx:440-447`, :577), não vem encadeado no Salvar. Em produto lacrado ele é **sempre recusado** (aplicar É mudar a grade) e a tela desabilita o botão. `_aplicar_sim_no_modelo_core` não tem tela (simulador removido).
- Tirar cor que tem grade: `_poda_variantes_cad` (:19), `_salvar_produto_acabado_core` (:310), `_salvar_produto_importado_core` (:408) e o `_e1_grade_gravar` (:384) apagam a linha da cor que saiu; DELETE de linha com peça é recusado. Linha sem peça nem é gravada (regra do `_e1_grade_gravar`), então tirar cor sem grade passa.

- Total da linha: o `_e1_grade_gravar` normaliza `grade_total` para a soma dos tamanhos quando a linha não tem sobra confirmada; uma linha antiga com total nulo ou diferente da soma geraria um UPDATE "sem mudança" que o gatilho recusaria. Medido na cópia: 1.428 linhas com peça, **0** com total nulo e **0** com total ≠ soma fora da sobra confirmada. O Passo 0 repete a conta em produção; se der > 0 **nos cards lacrados**, PARE e traga ao coordenador (saída: o canon passar a ignorar `t` quando a linha não tem `sobra_confirmada_em`).
- API direta: para `current_user IN ('authenticated','anon')` o `variante_numero` NÃO é neutro em linha com peça (a tela nunca grava `modelo_grades` direto; fecha a troca de número entre duas cores pela API).

**D2. Plan. Tecido nos dois sentidos, sem redefinir nada.** `_salvar_plan_tecido_cards_core` (:69-77, :126-129): card lacrado não está na lista de travados (lançado/Explosão/custo fechado), então vai a `_e1_card_gravar_do_plano` → `_e1_grade_gravar` modo `pc_vale`, que só refaz tamanhos se o pç ou a proporção mudou. Grade igual = nenhuma DML = passa, com quantos cards forem. Grade mudada (aba velha) = o gatilho recusa e a transação inteira cai: nem o plano nem o card mudam, logo o plano nunca fica diferente do card. Card fora de `_cards`: o plano dele é re-derivado do card (:152-165). `plan_tecido_variantes.grades` não ganha gatilho.

**D3. `cad_grades`: só a escrita DIRETA do cliente é barrada.** Todo gravador DEFINER das colunas planejadas deriva do card ou da OC: `_salvar_cad_completo_core` (copia `modelo_grades`, :137-145), `_enviar_modelo_para_cad_core` (copia), `_receber_item_oc_*_core` (pedida da OC, upsert :71-75), `_e1_*` (só renumera/apaga órfã). Os que mexem na real (`_salvar_cq_core`, `_desmarcar_cq_core`, `_voltar_cq_para_servico_core`, `_reverter_corte_tecido_core`, `_aplicar_reais_do_grade_detalhe`) não atribuem `grades_planejadas`. Comparar valor em `cad_grades` quebraria o recebimento e os 27 CADs que hoje já divergem do card (12 internos legados, 15 revendas; consulta no Passo 0). A policy `child_all_cad_grades` deixa o cliente gravar direto: o gatilho novo fecha só essa porta.

**D4. Comprado.** `grade_proporcao` + `qtd` das variantes do produto só viram grade do produto pelo "Aplicar ao card" e pelo "Criar card" (card novo nasce aberto). A grade do produto comprado é `modelo_grades` (`useGradeComprado`), gravada por `salvar_grade_revenda`, pelo `_bom` (importado) e pelo Exportar: todas caem no gatilho. `grade_detalhe` (pedida/recebida/defeito) da OC **não trava**: é o pedido de compra, e receber precisa funcionar. Na tela do produto, proporção, quantidade por cor, tirar cor e "Aplicar" ficam desabilitados com o motivo (ver pergunta 2 ao dono).

**D5. Coluna `lacrado` só pela RPC.** O critério `current_user` do `fn_seg_fechamento_direto` não serve: `salvar_card_planejamento` é DEFINER e repassa o `lacrado` do cabeçalho. Critério novo: `auth.uid()` presente E GUC `app.lacrado_rpc` ≠ `on` E valor mudou → `lacrado_so_por_rpc`. Cabeçalho com `lacrado` igual ao gravado passa (o UPDATE não muda o valor); `salvar_card_planejamento` não é redefinida. Cobre também INSERT/UPDATE direto pela API.

**D6. Corrida fechar × salvar grade.** O gatilho da grade lê o card com `FOR KEY SHARE` (a mesma trava que a FK já pega no INSERT; não conflita com o UPDATE do bump, conflita com o `FOR UPDATE` do fechar). `_fechar_lacrado_core` segue a ordem única: advisory do card (`hashtext('cad:modelo_id:'||id)`) → advisory do CAD (`hashtext(cad.id::text)`, em ordem de id) → `modelos … FOR UPDATE`. Quem chega depois enxerga o estado do outro.

**D7. Fechar a grade que está na tela.** `fechar_lacrado` recebe `_rev_base` (o `rev` do card é `integer`) e devolve P0409 se outra pessoa salvou no meio; a tela relê e pede de novo. `reabrir_lacrado` não precisa.

**D8. Lacrado antigo.** O booleano é a verdade; `lacrado_em`/`lacrado_por_nome` nulos = "Fechado" sem nome. Não há correção de dados nem CHECK de par (data × nome); o único CHECK é "aberto não tem autor".

**D9. Permissão e rollout.** Chave nova entra nas 2 listas fixas do banco (`_exige_delegacao_preco` md5 `fd8ea531`, `fn_preco_perm_so_rpc` md5 `9ed7aa99`) e nas listas do front. Admin da loja NÃO fura; super admin passa. **Sem backfill** (a spec manda): o fechamento de custo deu a chave a quem editava custos e a todos os admins (`20261221100000` :119-152); aqui ninguém ganha. Efeito a avisar ao dono: quem hoje muda o Select perde o acesso, e os lacrados antigos só reabrem pelo super admin até ele conceder. Só quem tem a chave (ou o super admin) pode dá-la a outro; papel pode carregá-la, com a mesma regra de delegação.

**D10. Auditoria e Realtime.** `audit_modelos` já grava autor e hora de todo UPDATE do card (fechar e reabrir são UPDATE das 3 colunas). O UPDATE sobe o `rev` e o canal `colab:modelo:<id>` relê `["modelo", id]` na outra aba (`PlanejamentoDetail.tsx:1288-1301`); as listas relêem pelo `realtime-invalidation-map.ts:202-228`.

**D11. Furos de servidor que ficam, diante do "em todas as portas" da spec (a tela bloqueia; o banco não).** (a) Trocar a cor de uma variante que tem grade mantendo as quantidades (pergunta 1). (b) Chamada forjada de RPC que troca o campo `de` de duas cores no mesmo Salvar: as linhas não mudam de peça e passam (a API direta em `modelo_grades` está fechada, D1). (c) Proporção e quantidade por cor do produto comprado (`produtos_acabados`/`produtos_importados` e variantes) não têm gatilho: mudadas por aba velha ou API, chegam à pedida da OC e, no recebimento, à planejada do CAD (pergunta 2). (d) `plan-tecido-modelos` não é relido pelo Realtime de `modelos`: aba do Plan. Tecido aberta descobre o lacre pela recusa.

## Cruzamento com as outras frentes do 64º

- **Loss (400000–450000; plano reescrito, commit `2c76b10c`):** conferido por busca no plano dele: nenhuma das 4 funções que esta frente troca (`_exige_delegacao_preco`, `fn_preco_perm_so_rpc`, `_exportar_produtos_core`, `_relatorio_dim_sql`) aparece lá, nem `modelo_grades`/`cad_grades`. O loss redefine `_salvar_cad_completo_core`, `_enviar_modelo_para_cad_core`, os 3 `_receber_*_core` e mexe em `salvar_explosao`; esta frente não redefine nenhuma, só pendura gatilho próprio, então vale sobre o corpo antigo ou o novo. **Rodar a Task 2 de novo depois de juntar o loss** (os testes chamam essas RPCs). Arquivos de tela em comum (conflito só de texto): `PlanejamentoDetail.tsx`, `ModelCard.tsx`, `PlanTecidoSheet.tsx`, `erro-mensagem.ts`, `src/lib/manual/conteudo/criacao.ts`, `CLAUDE.md`. **Ordem de junção: loss → lacrado → corvo**; o Lacrado é rebaseado sobre o loss e a suíte roda de novo.
- **Corvo:** a 5ª chave sem bypass de admin entra em `useAuth.tsx:22-25`. O corvo espelha essa lista em `src/lib/corvo/permissao.ts:41` (`PAGINAS_SEM_BYPASS_ADMIN`) e no literal `v_sem_bypass` da `20261231380000` (:175), com md5 pinado e anti-drift TS×SQL (`corvo-quem-pode.test.ts:257`). Nenhuma condição do kanban usa a chave, então nada quebra se o corvo não mudar; para o espelho ficar literal, **a frente do corvo acrescenta a chave nos dois lados e repina a 380000** ao rebasear sobre o Lacrado (a 380000 ainda não foi a produção).
- **O que o corvo lê para avisar que a grade está travada** (Task 5 do corvo): do card já em cache (`["modelo", id]`, `select("*")`): `lacrado`, `lacrado_por_nome`, `lacrado_em`; de `src/lib/lacrado.ts`: `lacreDaLinha`, `textoGradeLacrada`, `CHAVE_FECHAR_LACRADO`. Quando `grade_preenchida`/`grade_todas_variantes` estiver pendente e o card lacrado, quem resolve é quem tem `criacao_planejamento:fechar_lacrado` (reabrir), não quem edita a grade.

## Review Focus

1. Aba velha (site novo, rascunho antigo) muda a grade de um card que outra pessoa acabou de lacrar e salva: o Salvar inteiro é recusado com "lacrado por Fulano", nada grava pela metade. Teste na Task 2 (`salvar_card_planejamento` com `_bom` de grade diferente).
2. Card lacrado em que se tira uma cor SEM grade que vem antes de uma cor COM grade (renumeração): passa. Teste na Task 2.
3. Lacrado antigo (sem nome/data): botão mostra "Fechado", a recusa diz "produto lacrado" sem nome, reabrir funciona. Testes nas Tasks 1 e 5.
4. Salvar do Plan. Tecido com 3 cards, 1 lacrado: grade igual passa; grade do lacrado mudada recusa tudo e nenhum dos 3 muda. Teste na Task 2.
5. Exportar em bloco com 1 produto lacrado no meio: esse item volta `status: erro` com o motivo, os outros gravam. Teste na Task 2.

---

### Task 1: migration `470000` — colunas, RPCs e coluna só pela RPC (1 h 45; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231470000_lacrado_colunas_rpcs.sql`, `supabase/rollback/20261231470000_lacrado_colunas_rpcs_down.sql`, `supabase/rollback/20261231470000_lacrado_colunas_rpcs_down_drop.sql`
- Create: `tests/integration/lacrado-helpers.ts` (molde `tests/integration/loss-helpers.ts`: `lacradoViva(c)`, `aplicaLacrado(c)` aplica as migrations da frente que existirem no disco em ordem, `usuarioComumCom(c, chaves[])`, gancho `LACRADO_TXN=1`)
- Test: `tests/integration/lacrado-rpcs.test.ts`
- Modify: `tests/integration/status-lacrado-molde.test.ts` — os casos que ligam `lacrado: true` pelo cabeçalho com JWT (`salvaHeader`, :233-278, :348-349, :511) passam a receber `lacrado_so_por_rpc`. Reescrever: o que testa o `molde` segue pelo cabeçalho sem a chave `lacrado`; o que precisa de card lacrado usa `fechar_lacrado` (ou UPDATE sem JWT quando o caso é só leitura do Exportar/Relatório); o caso "cabeçalho com `lacrado` não booleano → `lacrado_invalido`" fica. Conferir outros com `grep -rn "lacrado" tests/integration tests/unit`.

**Interfaces — Produces:**
- Colunas `modelos.lacrado_em timestamptz NULL`, `modelos.lacrado_por_nome text NULL`.
- `fechar_lacrado(_modelo_id uuid, _rev_base integer) RETURNS jsonb` e `reabrir_lacrado(_modelo_id uuid) RETURNS jsonb`, ambos `{"lacrado": bool, "em": timestamptz|null, "por_nome": text|null, "rev": int}`. Wrappers no molde de `fechar_custo`: login → `tenant_module_enabled('criacao')` → `_seg_exige_pagina('criacao_planejamento')` → `_pode_editar_preco('criacao_planejamento:fechar_lacrado')` senão `fechar_sem_permissao: lacrado` → `_fechar_lacrado_core`/`_reabrir_lacrado_core`.
- `fn_lacrado_so_rpc()` + `trg_aab_lacrado_so_rpc BEFORE INSERT OR UPDATE ON modelos`.

- [ ] **Step 1: testes que falham** (`lacrado-rpcs.test.ts`, usuário comum com a chave salvo indicação):
  - fechar grava `lacrado = true`, `lacrado_em` e `lacrado_por_nome = users.nome`; `status_planejamento` não muda; `audit_log` ganha linha do card com o `user_id` de quem fechou;
  - fechar de novo = mesmo retorno, `lacrado_em` não muda; reabrir zera as 3 e devolve o `status_planejamento` de antes intacto; reabrir de novo = no-op;
  - sem a chave → 42501 `fechar_sem_permissao: lacrado` (inclusive `tenant_admin`); super admin sem a chave passa;
  - `_rev_base` diferente do `rev` → P0409 `conflito_versao: modelo`; card de outra loja/inexistente → P0002;
  - card reprovado (`status_planejamento` OU `status_desenvolvimento`) → P0001 `lacrado_reprovado`; card sem nenhuma linha de grade com peça → P0001 `lacrado_sem_grade`;
  - custo fechado não impede fechar/reabrir lacrado e vice-versa (spec item 8);
  - `UPDATE modelos SET lacrado = true` direto como `authenticated` → 42501 `lacrado_so_por_rpc`; idem `lacrado_em`/`lacrado_por_nome`; `INSERT` com `lacrado = true` idem; sem JWT passa;
  - `salvar_card_planejamento` com `_header.lacrado` IGUAL ao gravado passa; diferente → `lacrado_so_por_rpc` e nada grava;
  - lacrado antigo (`lacrado = true` gravado sem JWT, sem nome): reabrir funciona;
  - ACL: `anon` não executa nada; `authenticated` executa só os 2 wrappers.
- [ ] **Step 2:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/lacrado-rpcs.test.ts` → falha por função/coluna inexistente.
- [ ] **Step 3: migration** (`BEGIN … COMMIT`; `lock_timeout 1500ms`).
  - `ALTER TABLE modelos ADD COLUMN IF NOT EXISTS` as 2 colunas (só metadados) + `CHECK (lacrado OR (lacrado_em IS NULL AND lacrado_por_nome IS NULL))` como `ADD CONSTRAINT … NOT VALID` seguido de `VALIDATE CONSTRAINT` (padrão da casa; AccessExclusive só de ms em `modelos`).
  - `fn_lacrado_so_rpc`: se `auth.uid() IS NULL` ou `current_setting('app.lacrado_rpc', true) = 'on'` → passa; INSERT com `lacrado` true ou as 2 colunas preenchidas, ou UPDATE que mude qualquer das 3 → `lacrado_so_por_rpc`.
  - `_fechar_lacrado_core(_modelo_id, _rev_base)`: travas na ordem D6; confere loja (`get_user_tenant_id()`), `rev`, `_modelo_eh_reprovado(sd, sp)`, existência de linha com peça (`_lacrado_grade_canon`, criado aqui: ver Task 2 Interfaces); já lacrado = só devolve; senão liga a GUC, faz o UPDATE das 3 colunas, **restaura a GUC**.
  - `_reabrir_lacrado_core(_modelo_id)`: mesmas travas; zera as 3 com a GUC.
  - Guarda da ida: as 4 funções ausentes ou já no DEPOIS; `lacrado` existe e é `boolean NOT NULL`.
  - `_down`: `fn_lacrado_so_rpc` vira passa-direto (CREATE OR REPLACE, sem trava) e DROP das 4 funções de RPC; colunas e valores ficam. `_down_drop`: DROP do gatilho, do CHECK e das 2 colunas; com `lacrado_em` preenchido exige `SET LOCAL app.confirmo_apagar_lacrado_autor = 'sim'`.
- [ ] **Step 4:** o mesmo comando do Step 2 → verde. Rodar também `tests/integration/status-lacrado-molde.test.ts` (já reescrito) e `tests/integration/fechamento-rpcs.test.ts` (segue verde sem mudança).
- [ ] **Step 5:** entregar ao coordenador: `feat(banco): fechar/reabrir lacrado por RPC, coluna so pela RPC (470000)`.

### Task 2: migration `480000` — trava da grade (2 h 30; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231480000_lacrado_trava_grade.sql`, `…_down.sql` (FREIO), `…_down_drop.sql`
- Test: `tests/integration/lacrado-trava.test.ts`, `tests/integration/lacrado-corrida.test.ts`

**Interfaces:**
- Consumes: Task 1 (`fechar_lacrado`, `lacrado_por_nome`).
- Produces: `_lacrado_grade_canon(_grades jsonb, _total integer) RETURNS jsonb` IMMUTABLE (criada na 470000, usada aqui) = `{"t": greatest(coalesce(_total,0),0), "g": {<tamanho>: n}}` só com `n > 0`; célula número ou texto numérico → `greatest(round(x),0)`, qualquer outra coisa → 0 (a mesma leitura de célula do `_salvar_cad_completo_core` :137). "Tem peça" = `t > 0` ou `g <> '{}'`.
- `fn_lacrado_grade()` + `trg_aab_lacrado_grade BEFORE INSERT OR DELETE OR UPDATE ON modelo_grades FOR EACH ROW`.
- `fn_lacrado_cad_direto()` + `trg_aab_lacrado_cad BEFORE INSERT OR DELETE OR UPDATE ON cad_grades FOR EACH ROW`.

Regra do `fn_lacrado_grade` (DEFINER, `search_path = public`, EXECUTE revogado dos 3):

```
auth.uid() IS NULL                          -> passa (migration, psql, service_role)
INSERT: NEW sem peca                        -> passa
DELETE: OLD sem peca                        -> passa
UPDATE: mesmo modelo_id e canon(NEW) = canon(OLD) -> passa   (variante_numero, grades_programada e marcas sao neutros)
        excecao: current_user IN ('authenticated','anon') e variante_numero mudou em linha com peca -> NAO passa aqui
le o card: SELECT lacrado, lacrado_por_nome FROM modelos WHERE id = <modelo_id de OLD e de NEW> FOR KEY SHARE
card ausente (cascata da exclusao do card)  -> passa
lacrado                                     -> RAISE 'lacrado_grade_travada' USING ERRCODE '42501', DETAIL = coalesce(lacrado_por_nome,'')
```

Regra do `fn_lacrado_cad_direto`: só age com `current_user IN ('authenticated','anon')`; compara `_lacrado_grade_canon(grades_planejadas, grade_total_planejada)` de OLD/NEW como acima; resolve o card por `cad.modelo_id`; mesma recusa. `grades_reais`/`grade_total_real` nunca são olhadas.

- [ ] **Step 1: testes que falham** (`lacrado-trava.test.ts`; card interno com 2 cores e grade, CAD, usuário comum que edita o Planejamento e NÃO tem a chave; cada caso roda com o card aberto [controle: passa] e lacrado):
  - `salvar_card_planejamento` com `_bom` + `_cad` e a MESMA grade, mudando o consumo de um aviamento → passa, consumo gravado, `cad_grades` regravadas iguais;
  - idem mudando 1 célula, o total, ou acrescentando peça a uma cor sem grade → `lacrado_grade_travada`, `DETAIL` = nome, nada grava (nem o consumo) [Review Focus 1];
  - tirar a cor que tem grade → recusa; tirar a cor SEM grade que vem antes da cor com grade (renumera) → passa e a grade segue a cor [Review Focus 2];
  - `salvar_grade_programada` → passa (a Programada não é a planejada);
  - `salvar_plan_tecido_cards` com 3 cards, 1 lacrado: mesma grade → passa e nenhum vem em `pulados`; pç do lacrado mudado → recusa e `modelo_grades` + `plan_tecido_variantes` dos 3 ficam como antes [Review Focus 4];
  - revenda: `salvar_grade_revenda` igual passa, diferente recusa; `aplicar_produto_ao_modelo` recusa sempre; `salvar_produto_acabado` mudando o nome com as mesmas variantes passa, tirando variante com grade recusa; importado: `_bom` com grade igual passa, `salvar_produto_importado` tirando variante com grade recusa;
  - `exportar_salvar_grades` com 3 itens, o do meio lacrado e mudado: itens 1 e 3 `ok`, o 2 `erro` com motivo começando por `lacrado_grade_travada` [Review Focus 5];
  - `importar_modelo_linha` complementando card lacrado com grade diferente → recusa; sem coluna de grade → passa;
  - grade real livre: `salvar_cq` confirmando com real ≠ planejada, `desmarcar_cq`, `salvar_terceirizados` com grade cortada, `salvar_direcionamento`, `receber_item_oc_p_acabado` (pedida ≠ grade do card), `reverter_corte_tecido` → todos passam em card lacrado;
  - `enviar_modelo_para_cad` de card lacrado sem CAD → passa e `cad_grades` nasce igual ao card;
  - linha com sobra confirmada (total 74, tamanhos somando 72): Salvar com a mesma grade passa; linha legada montada sem JWT com `grade_total` nulo: documentar no teste o que acontece (hoje não existe nenhuma na cópia);
  - API direta como `authenticated`: UPDATE/DELETE/INSERT em `modelo_grades` → recusa; UPDATE só de `variante_numero` em linha com peça → recusa; UPDATE só de `grades_programada` → passa; UPDATE de `cad_grades.grades_planejadas` → recusa; UPDATE só de `cad_grades.grades_reais` → passa;
  - Duplicar (insert de card novo + `_bom` com a grade copiada) e `replicar_cards_plan_tecido` a partir de card lacrado → o novo nasce `lacrado = false` e grava a grade;
  - reprovar o card lacrado (UPDATE direto de `status_planejamento`, como o `BulkEditDialog`, e `kanban_mover` para reprovado) → passa, `lacrado` continua true, a grade continua travada;
  - reabrir → a mesma mudança de grade passa; fechar de novo trava de novo;
  - sem JWT (psql) a mudança de grade passa.
  `lacrado-corrida.test.ts` (2 conexões, COMMIT de verdade em card descartável criado e apagado pelo teste). Mudar a grade sobe o `rev` do card, então: (a) A abre txn e muda a grade por `salvar_card_planejamento`; B chama `fechar_lacrado` com o `rev` que tinha e ESPERA; A dá COMMIT; B recebe **P0409** e o card segue aberto (é o que a spec quer: não lacrar grade diferente da tela); B relê o `rev`, fecha, e a grade lacrada é a de A. (b) para provar o `FOR KEY SHARE` sem o P0409 entrar na frente, A grava **direto em `modelo_grades`** como `authenticated` (sem `_rev_base`): B abre txn e fecha; A faz o UPDATE da célula e ESPERA; B dá COMMIT; A recebe `lacrado_grade_travada`. (c) o inverso de (b): A abre txn e faz o UPDATE direto; B chama `fechar_lacrado` e ESPERA; A dá COMMIT; B recebe P0409. Sem 40P01 em nenhum dos três.
- [ ] **Step 2:** `DATABASE_URL=… npx vitest run tests/integration/lacrado-trava.test.ts tests/integration/lacrado-corrida.test.ts` → falham (a grade muda).
- [ ] **Step 3: migration.** 2 funções + 2 `CREATE TRIGGER` (ShareRowExclusive em `modelo_grades` e `cad_grades`: horário calmo, `lock_timeout 1500ms`, 55P03 = nada mudou). Guarda: 470000 viva; gatilhos ausentes ou já no DEPOIS. `_down` = FREIO (as 2 funções viram passa-direto, sem trava de tabela). `_down_drop` = DROP dos 2 gatilhos e das 2 funções (exige as funções neutras).
- [ ] **Step 4:** verdes. Rodar a regressão de quem grava grade: `tests/integration/e1-trava.test.ts`, `e1-salvar-unico.test.ts`, `e1-proporcao-marca.test.ts`, `e1-plano-deriva-todos.test.ts`, `fechamento-trava-estrutural.test.ts`, `produto-acabado.test.ts`, `urg-r13-*.test.ts`, `mod-5-rev.test.ts`, `bk-2-rev.test.ts` com `LACRADO_TXN=1`.
- [ ] **Step 5:** medir o custo do gatilho: `EXPLAIN (ANALYZE)` de um `salvar_card_planejamento` de card NÃO lacrado com ~70 linhas, antes e depois (critério: diferença < 5 ms). Entregar: `feat(banco): lacrado trava a grade planejada (480000)`.

### Task 3: migration `490000` — permissão à prova de escalada (45 min; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231490000_lacrado_permissao.sql`, `…_down.sql`
- Test: `tests/integration/lacrado-permissao.test.ts`
- Modify (pinos): os testes que fixam o md5 de `_exige_delegacao_preco`/`fn_preco_perm_so_rpc` (`grep -rl "fd8ea531\|9ed7aa99" tests/`) passam a aceitar o sucessor (padrão `md5LossSucessor`); nunca trocar o número à mão.

- [ ] **Step 1: testes que falham:** `set_user_permissions`/`salvar_papel`/`definir_papel_usuario` dando `criacao_planejamento:fechar_lacrado` por quem NÃO a tem → 42501 `preco_sem_delegacao: criacao_planejamento:fechar_lacrado` (inclusive `tenant_admin`); por quem a tem → grava; super admin → grava; INSERT direto em `user_permissions`/`papel_permissoes` com a chave como `authenticated` → 42501; depois da ida nenhuma linha com a chave existe (sem backfill); as 4 chaves antigas seguem iguais.
- [ ] **Step 2:** rodar → falha (a chave nova passa sem delegação).
- [ ] **Step 3: migration:** troca exata da lista `ARRAY[…]` nas 2 funções (acrescenta a 5ª chave no fim). Guarda md5 ANTES `fd8ea531…`/`9ed7aa99…` (completos, lidos da cópia) ou DEPOIS. Só catálogo, qualquer hora. `_down` devolve os 2 textos (linhas com a chave nova ficam inertes).
- [ ] **Step 4:** verde + `tests/integration/fechamento-delegacao.test.ts` e `fechamento-colunas.test.ts`.
- [ ] **Step 5:** entregar: `feat(banco): permissao Fechar/reabrir lacrado com delegacao (490000)`.

### Task 4: migration `500000` — "Lacrado" como status no Exportar e no Relatório (1 h; revisão Opus)

**Files:**
- Create: `supabase/migrations/20261231500000_lacrado_status_exportar_relatorio.sql`, `…_down.sql`
- Modify: `src/lib/status-planejamento.ts`, `tests/integration/status-lacrado-molde.test.ts` (casos 10–12)
- Test: `tests/unit/status-planejamento.test.ts`

**Interfaces — Produces** (`src/lib/status-planejamento.ts`):
- `type StatusExibido = StatusPlanejamento | "lacrado"`
- `statusExibido(status: string | null | undefined, lacrado: boolean | null | undefined): StatusExibido` — efetivo `reprovado` → `"reprovado"`; senão `lacrado === true` → `"lacrado"`; senão o efetivo.
- `rotuloStatusExibido(status, lacrado): string` — "Lacrado" para `"lacrado"`.
- `STATUS_EXIBIDO`: ordem Em planejamento · Em desenvolvimento · Aprovado · Lacrado · Reprovado.
- `statusLiberaOrdem`/`statusAoEnviarOrdem` NÃO mudam (seguem o status gravado).

- [ ] **Step 1: testes que falham:** unit da tabela-verdade acima (lacrado + reprovado = Reprovado; lacrado + NULL = Lacrado); integração: `_exportar_produtos_core` devolve `status_planejamento = 'Lacrado'` para card lacrado não reprovado e `lacrado = 'Sim'` continua; `_relatorio_dim_sql('etapa_planejamento')` rotula "Lacrado"; anti-drift caso 12 compara os 2 `CASE` do SQL com `STATUS_EXIBIDO`.
- [ ] **Step 2:** rodar → falham.
- [ ] **Step 3:** lib TS + migration, por troca exata sobre o texto vivo (lido na cópia):
  - `_exportar_produtos_core` (md5 `894a1594`), ramo `WHEN 'status_planejamento' THEN to_jsonb(CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN …` (:394): embrulhar em `CASE WHEN (r.mo).lacrado IS TRUE AND lower(btrim(coalesce((r.mo).status_planejamento,''))) <> 'reprovado' THEN 'Lacrado' ELSE <o CASE de hoje> END`. O ramo `WHEN 'lacrado'` (:395) não muda.
  - `_relatorio_dim_sql` (md5 `aee3188d`), ramo `WHEN 'etapa_planejamento'` (:50-52): o subselect que hoje monta `x.v` a partir de `m.status_planejamento` passa a devolver `'lacrado'` quando `m.lacrado IS TRUE` e o status não é reprovado, e o `CASE x.v` ganha `WHEN 'lacrado' THEN 'Lacrado'`. **A chave crua `k` muda para `lacrado` nesses cards** (sem isso o Relatório não agrupa nem filtra "Lacrado"; é o mesmo tipo de mudança de quando `aprovado` entrou). Efeito a registrar no Manual e no CLAUDE.md: relatório salvo que filtra "Em desenvolvimento"/"Aprovado" deixa de contar o card lacrado. Antes de fixar o texto, conferir quem lê a chave: `src/lib/relatorio/catalogo.ts:8,52` e os filtros de relatório salvos (`grep -rn "etapa_planejamento" src tests`).
  Só catálogo, qualquer hora. `_down` devolve os 2 textos.
- [ ] **Step 4:** verdes + `tests/unit/campos-export.test.ts`.
- [ ] **Step 5:** entregar: `feat(banco): Lacrado aparece como status no Exportar e no Relatorio (500000)`.

### Task 5: libs do front — lacre, permissão, mensagens (1 h; revisão Sonnet)

**Files:**
- Create: `src/lib/lacrado.ts`; Test: `tests/unit/lacrado.test.ts`
- Modify: `src/lib/permissions-catalog.ts:187` (seção nova logo depois de `fechar_preco`), `src/hooks/useAuth.tsx:22-25`, `src/lib/preco-permissao.ts:33-46`, `src/lib/erro-mensagem.ts` (junto de `mensagemFechamento` :832 e na cadeia de `mensagemErro` :957), `src/lib/audit-legivel.ts:46-47,113,134-137`
- Modify (testes que enumeram chaves): `tests/unit/cadastro-exige-peca-teste.test.ts:178-185`, `tests/integration/fechamento-colunas.test.ts:109-126`, `tests/unit/fechamento-ui.test.ts:188-212`, `tests/unit/preco-delegacao-editor.test.ts:86-92,189`, `tests/unit/manual-estrutura.test.ts:118`

**Interfaces — Produces** (`src/lib/lacrado.ts`, puro):
- `CHAVE_FECHAR_LACRADO = "criacao_planejamento:fechar_lacrado"`
- `type Lacre = { lacrado: boolean; em: string | null; porNome: string | null }`
- `lacreDaLinha(m: { lacrado?: boolean | null; lacrado_em?: string | null; lacrado_por_nome?: string | null } | null | undefined): Lacre`
- `textoLacre(l: Lacre, tz: string): string` — "Fechado por Fulano, dd/mm hh:mm" ou só "Fechado" (lacrado antigo) [Review Focus 3]
- `textoGradeLacrada(l: Lacre): string` — "Grade travada: produto lacrado por Fulano. Para mudar a grade, reabra o lacrado." (sem nome: "…produto lacrado. Para mudar…")
- `estadoBotaoLacrado(a: { lacre: Lacre; podeFechar: boolean; sujo: boolean; ocupado: boolean; reprovado: boolean; temGrade: boolean }): { rotulo: "Fechar" | "Reabrir"; desabilitado: boolean; motivo: string | null }` — sem permissão: desabilitado com "Você não tem a permissão Fechar/reabrir lacrado."; sujo bloqueia fechar E reabrir ("Salve as alterações do card antes."); reprovado/sem grade bloqueiam só fechar.
- `rpcLacrado(acao: "fechar" | "reabrir", modeloId: string, rev: number): { nome: string; args: Record<string, unknown> }`
- `aplicarRetornoLacre(linha, retorno)` — grava `lacrado`, `lacrado_em`, `lacrado_por_nome`, `rev` na linha do cache.
- Em `preco-permissao.ts`: `podeFecharLacrado(canEdit)`; a chave entra em `ehChavePreco` (é o que faz o `PermissoesModal` aplicar a trava de delegação, :49/:90/:492).
- Em `erro-mensagem.ts`: `mensagemLacrado(e): string | null` traduz as 5 recusas; `lacrado_grade_travada` usa `e.details` como nome (o `exportar_salvar_grades` devolve o motivo como texto: tratar também o prefixo no `textoMotivo` de `src/lib/exportar/salvar-grades.ts`).
- Em `audit-legivel.ts`: rótulos "Lacrado em" (data formatada) e "Lacrado por".

- [ ] **Step 1:** testes unit que falham para cada função acima (valores exatos dos textos) e a chave nova nas listas enumeradas.
- [ ] **Step 2:** `npx vitest run tests/unit/lacrado.test.ts tests/unit/erro-mensagem.test.ts tests/unit/audit-legivel.test.ts tests/unit/cadastro-exige-peca-teste.test.ts` → falham.
- [ ] **Step 3:** implementar. **Step 4:** verdes + `npx tsc --noEmit`. **Step 5:** entregar: `feat(lacrado): regras puras, permissao e mensagens`.

### Task 6: Sheet do Planejamento — botão, status e grade travada (2 h 30; revisão Sonnet)

**Files:**
- Create: `src/components/planejamento/planejamento-detail/LacradoBotao.tsx`, `…/useLacrado.ts` (molde `useFechamento.ts`)
- Modify: `…/InfoGeraisSecao.tsx:133-157`, `PlanejamentoDetail.tsx` (:292-298 leitura, :1397-1411 hook/permissão, :577-578 prop da ficha, :1609-1626 motivo do comprado), `…/helpers.ts:136-141,166-174,315-316`, `modelo-shared.ts:111-112,181,223-224`, `…/ficha/useFichaTecnica.ts:165-181`, `…/ficha/secoes/BomSecoes.tsx:126-131,205-218`, `…/useImportarDados.ts`, `…/usePlanejamentoSave.ts:500-509`
- Test: `tests/unit/lacrado-sheet.test.ts` (render); ajustar `tests/unit/planejamento-info-gerais.test.ts:21-51`, `planejamento-detail-helpers.test.ts:522-523,641-660`, `planejamento-draft.test.ts:137-150`, `salvar-card-nucleo.test.ts:119,137`

- [ ] **Step 1: testes de render que falham:** (a) o Select Não/Sim sumiu; no lugar, botão "Fechar" ao lado do Status; fechado mostra "Reabrir" + `textoLacre`; (b) clicar abre AlertDialog; confirmar chama `fechar_lacrado` com `_rev_base` = `rev` do card; (c) com rascunho sujo o botão fica desabilitado com o motivo; sem a permissão aparece desabilitado com o motivo (não some); (d) fechado: o Select de Status vira leitura com "Lacrado" (ou "Reprovado" se reprovado); (e) fechado: a grade fica desabilitada com `data-testid="aviso-grade-lacrada"` = `textoGradeLacrada`, e consumo/aviamentos seguem editáveis; proporção, total por cor e "Cálculo automático" desabilitados; cor do Tecido 1 que tem grade não troca nem sai; (f) o payload do cabeçalho NÃO leva a chave `lacrado`; (g) P0409 no fechar relê o card e mostra "Outra pessoa salvou; confira a grade e feche de novo"; (h) Duplicar/nova versão nasce sem `lacrado`, `lacrado_em`, `lacrado_por_nome`.
- [ ] **Step 2:** `npx vitest run tests/unit/lacrado-sheet.test.ts` → falha.
- [ ] **Step 3:** implementar. `lacrado` sai do Draft e do merge (vira leitura do card em cache, como os selos de fechamento); `useLacrado` no sucesso faz `setQueryData(["modelo", id])` com `aplicarRetornoLacre` e invalida `["modelo", id]`, `["modelos-planejamento"]`, `["modelos-desenvolvimento"]`, `["plan-tecido-modelos"]`; o diálogo fica fora de `<fieldset disabled>`. A trava da grade é um motivo PRÓPRIO (`gradeLacrada`), separado do `MotivoSomenteLeitura` da ficha inteira: só a grade, a proporção e as cores com grade. No comprado, `motivoGradeSomenteLeitura` ganha o ramo lacrado. "Importar dados" não oferece a área Grade em card lacrado; o prefill pendente não altera a grade.
- [ ] **Step 4:** verdes + `tests/unit/fechamento-ui.test.ts`, `tests/unit/_fix_hidratacao/planejamento-leitor-navega.test.ts`, `npx tsc --noEmit`.
- [ ] **Step 5:** entregar: `feat(lacrado): botao Fechar/Reabrir no Sheet e grade travada`.

### Task 7: listas, filtros e edição em massa (1 h 15; revisão Sonnet)

**Files:**
- Modify: `src/routes/_authenticated/criacao.planejamento.tsx` (:490 select, :725-726, :774, :1251, :1522-1566), `criacao.desenvolvimento.tsx` (:316, :488-489, :912), `src/lib/filtros-status-lacrado-molde.ts:44-55`, `src/components/planejamento/modelo-shared.ts:33-40`, `src/components/planejamento/grade/useProdutosGrade.ts:36-40`, `src/lib/produto-grade/celulas.ts:134,165-167`, `linhas.ts:128-132`, `src/lib/produto-grade/grade-revenda.ts:53-70`
- Test: `tests/unit/filtros-status-lacrado-molde.test.ts`, `tests/unit/produto-grade-toggle.test.ts`

- [ ] **Step 1: testes que falham:** `passaStatusLacradoMolde` filtra o Status pelo valor EXIBIDO (card lacrado com `planejado` aparece em "Lacrado" e não em "Em desenvolvimento"; lacrado + reprovado aparece em "Reprovado"); o filtro Lacrado Sim/Não segue igual; selo do card usa `rotuloStatusExibido` com cor própria coerente com a borda verde (`STATUS_TOM.lacrado`); a lista tipo Excel mostra "Lacrado" e `motivoGradeRevendaSomenteLeitura` devolve `textoGradeLacrada`.
- [ ] **Step 2:** rodar → falham. **Step 3:** implementar; os selects ganham `lacrado_em, lacrado_por_nome` logo depois de `lacrado` (a sequência proibida do `produto-grade-toggle` continua proibida). O `BulkEditDialog` não muda: `STATUS_OPTS` continua com 4 opções (só o botão coloca "Lacrado").
- [ ] **Step 4:** verdes + `npx tsc --noEmit`. **Step 5:** entregar: `feat(lacrado): status Lacrado nas listas e filtros`.

### Task 8: Plan. Tecido, Produto Acabado/Importado e Exportar (2 h; revisão Sonnet)

**Files:**
- Modify: `src/components/plan-tecido/PlanTecidoSheet.tsx` (:545-558 select, :764-766, :1136, :1204 tratamento do erro, :2394), `src/components/plan-tecido/ModelCard.tsx` (:313-314, :435, :780-789, :819), `src/lib/plan-tecido/salvar-cards.ts:24-38`
- Modify: `src/components/produto-acabado/ProdutoCard.tsx` (:359, :440-447, :577, :880-910), `ProdutoAcabadoSheet.tsx` (select com embed `modelos(lacrado, lacrado_por_nome)`), `src/components/produto-importado/ProdutoImportadoCard.tsx` (:316-318, :712, :759-804), `ProdutoImportadoSheet.tsx`
- Modify: `src/lib/exportar/colunas-editaveis.ts:117-126`, `src/components/exportar/PreviaTabela.tsx:158-163`
- Test: `tests/unit/lacrado-plan-tecido.test.ts`, `tests/unit/lacrado-comprado.test.ts`, `tests/unit/colunas-editaveis.test.ts`

- [ ] **Step 1: testes que falham:** Plan. Tecido: card lacrado mostra a faixa "Grade travada: produto lacrado por Fulano" e desabilita SÓ pç por cor, células da grade, proporção, distribuir por loja e tirar cor com grade; tecido, forro, preço e status seguem editáveis (não é o `soLeitura` do card inteiro); a recusa `lacrado_grade_travada` do Salvar vira toast com o texto traduzido e relê `["plan-tecido-modelos", colecaoId]`. Comprado: proporção, quantidade por cor, tirar variante com grade e "Aplicar ao card" desabilitados com o motivo. Exportar: `motivoGradeTravada` devolve `textoGradeLacrada` para linha com `lacrado = "Sim"` e a célula `gplan__*` fica só leitura.
- [ ] **Step 2:** rodar → falham. **Step 3:** implementar. **Step 4:** verdes + `tests/unit/plan-tecido-card-travado.test.ts`, `plan-tecido-salvar-cards.test.ts`, `npx tsc --noEmit`.
- [ ] **Step 5:** entregar: `feat(lacrado): Plan. Tecido, comprado e Exportar espelham a grade travada`.

### Task 9: Manual (30 min; revisão Sonnet)

**Files:**
- Modify: `src/lib/manual/conteudo/criacao.ts` (:57-58, :71-79, :724-727; e uma frase nos trechos do Plan. Tecido :351/:373), `src/lib/manual/conteudo/outros.ts:258-261`
- Modify: `tests/unit/manual-status-lacrado-molde.test.ts:29`

- [ ] **Step 1:** o teste passa a exigir, no verbete `lacrado`: "Fechar", "Reabrir", "trava a grade", "grade real", "Fechar/reabrir lacrado"; e a proibir "não trava nada". **Step 2:** rodar → falha.
- [ ] **Step 3:** reescrever o verbete: o que o botão faz, quem pode, o que trava (grade planejada em todas as telas) e o que continua livre (grade real, CQ, recebimento, demais campos), que o status mostra "Lacrado", que reprovado vence, que reabrir devolve o status de antes, que lacrado e custo fechado são independentes. Status: 5ª opção "Lacrado" (só pelo botão).
- [ ] **Step 4:** `npx vitest run tests/unit/manual-status-lacrado-molde.test.ts tests/unit/manual-estrutura.test.ts` verdes. **Step 5:** entregar: `docs(manual): lacrado trava a grade`.

### Task 10: fecho — Passo 0, ensaio de ida e volta, documentação (1 h 30; Sonnet; revisão final Opus)

**Files:**
- Create: `supabase/consultas/lacrado_passo0.sql`
- Modify: `CLAUDE.md` (bloco "Status/Lacrado/Molde": Lacrado agora trava; invariante nova "grade lacrada"; ordem de ida/volta), `tests/README.md` (gancho `LACRADO_TXN`)

- [ ] **Step 1: Passo 0** (só leitura, `BEGIN READ ONLY`), 1 linha por loja + totais: cards com `lacrado = true`; destes, reprovados; destes, sem linha de grade com peça; destes, já enviados à Explosão; linhas de grade com peça e `grade_total` nulo ou ≠ soma sem `sobra_confirmada_em` (total e só dos lacrados: > 0 nos lacrados = PARE, ver D1); CADs cuja planejada difere do card (informativo); md5 vivo de `_exige_delegacao_preco`, `fn_preco_perm_so_rpc`, `_exportar_produtos_core`, `_relatorio_dim_sql` = ANTES; gatilhos `trg_aab_lacrado_*` ausentes; linhas de `user_permissions`/`papel_permissoes` com a chave nova = 0. **PARE** se algum md5 não bate. O número de lacrados vai ao dono antes da liberação (na cópia: 0).
- [ ] **Step 2: ensaio** na cópia por transação revertida: `470000 → 480000 → 490000 → 500000` e a volta `500000_down → 490000_down → 480000_down → 470000_down`; conferir md5 de volta ao ANTES, colunas presentes, nenhum dado mudado (`select count(*) filter (where lacrado), count(lacrado_em) from modelos`).
- [ ] **Step 3:** suíte: `npm test` com `DATABASE_URL` local (as 20 falhas antigas conhecidas da baseline não contam), `npx tsc --noEmit`, `npm run build`.
- [ ] **Step 4: documentação** (CLAUDE.md): ida `[loss 400000 … 440000] → 470000 (horário calmo) → 480000 (horário calmo) → 490000 → 500000 → SITE → [loss 450000, depois do site]`; a 460000+ (corvo fase 2) não tem dependência com esta frente; aplicar por NOME EXATO (a ordem numérica não é a ordem de aplicação por causa da 450000). **Banco ANTES do site**; volta `SITE → 500000_down → 490000_down → 480000_down (FREIO) → 470000_down`, `_down_drop` opcionais depois (`480000` antes da `470000`). Efeitos de janela: site velho + banco novo = quem trocar o Select "Lacrado" e salvar recebe recusa no Salvar inteiro até o site subir (publicar logo depois); site novo + banco velho = o botão chama RPC inexistente. Dados que não voltam sozinhos: `lacrado_em`/`lacrado_por_nome` ficam; os cards lacrados continuam `lacrado = true` e, com o `_down`, voltam a ser só uma marca.
- [ ] **Step 5:** prévia 5190 para o dono conferir: fechar, tentar mudar a grade em cada tela, reabrir, 2 abas. Entregar: `chore(lacrado): passo 0, ensaio e documentacao`.

## Ordem de execução e tempo

| Task | O quê | Constrói | Revisa | Tempo |
|---|---|---|---|---|
| 1 | 470000 colunas + RPCs | Sonnet | Opus | 1 h 45 |
| 2 | 480000 trava da grade | Sonnet | Opus | 2 h 30 |
| 3 | 490000 permissão | Sonnet | Opus | 45 min |
| 4 | 500000 status Exportar/Relatório | Sonnet | Opus | 1 h |
| 5 | libs do front | Sonnet | Sonnet | 1 h |
| 6 | Sheet | Sonnet | Sonnet | 2 h 30 |
| 7 | listas e filtros | Sonnet | Sonnet | 1 h 15 |
| 8 | Plan. Tecido, comprado, Exportar | Sonnet | Sonnet | 2 h |
| 9 | Manual | Sonnet | Sonnet | 30 min |
| 10 | fecho | Sonnet | Opus (final) | 1 h 30 |

Total: cerca de 15 h de agente, mais 2 h 30 de revisão. Em paralelo (banco 1→2→3 numa trilha; 4→5→6→7→8→9 na outra, a partir da interface da Task 1) cabe em 8 a 9 h de relógio. As Tasks 3 e 4 não dependem da 2.

## Perguntas ao dono (recomendação pronta; o plano segue a recomendação se não houver resposta)

1. **Trocar a cor sem mudar as quantidades.** Num produto lacrado, trocar "Preto" por "Branco" numa cor que já tem grade mantém os mesmos números. A tela vai bloquear essa troca. O banco, nesta entrega, só recusa mudar quantidade ou tirar a cor. **Recomendo** assim: o bloqueio na tela resolve o uso normal, e fechar também no banco pede um mecanismo maior, que pode vir depois.
2. **Produto comprado (revenda/importado).** Depois de lacrado, a grade do card trava, e na tela do produto a proporção, a quantidade por cor e o botão "Aplicar ao card" ficam cinza. A grade PEDIDA dentro da OC continua editável, porque é o pedido ao fornecedor e o recebimento precisa funcionar. **Recomendo** assim.
3. **Quem começa com a permissão.** Ninguém ganha sozinho: no dia do deploy só você (super admin) fecha e reabre, até dar a permissão a quem quiser. Quem hoje troca o campo Lacrado deixa de conseguir. Os produtos já marcados "Sim" ficam com a grade travada na hora (o Passo 0 mostra quantos são antes de você liberar). Só para ficar avisado; não precisa decidir nada.
