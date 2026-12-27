# Grade do Produto Acabado/Importado ↔ card em mão dupla (Deploy E, parte d — "E2") — Plano de construção

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: `superpowers:subagent-driven-development` (recomendada) ou `superpowers:executing-plans`, tarefa a tarefa. Os passos usam caixas (`- [ ]`).

**Objetivo:** PA/PI e card passam a ter uma grade só (mudou de um lado, o outro acompanha na mesma transação); com OC, a OC manda; fora da proporção, o Salvar é recusado; o "Aplicar ao modelo" sai; os cards divergentes são acertados uma vez na ida.

**Arquitetura:** abordagem A da spec. Cada núcleo que grava um lado chama, no fim e na mesma transação, uma função de espelho (nunca gatilho). Produto → card passa por `_e1_grade_gravar` (só a diferença, Programada preservada, Lacrado e custo fechado herdados pelos gatilhos). Card → produto e OC → produto gravam variantes/`qtd_total` direto, dentro de função DEFINER. Um teste anti-drift lista todo escritor.

**Stack:** Postgres (plpgsql; migrations geradas do texto VIVO com guarda de md5), Vitest (integração transacional na cópia local + unit), React + TanStack Query.

**Spec (autoridade, aprovada):** `docs/superpowers/specs/2026-12-26-grade-pa-pi-mao-dupla-design.md`. Quem executa lê a spec e este plano.

**Worktree / branch:** `deploy-e` (`deploy-e/integra`). Base do banco: cópia local com a `20261231999700` viva.

---

## Respostas do dono (26/dez; na spec §8: E-d4 e E-d5)

- **P1 = A — a "real" provisória da Explosão acompanha.** Comprado na Explosão e ainda não recebido: enquanto não houver recebimento nem CQ confirmado, `grades_reais`/`grade_total_real` seguem a grade nova (o insumo descontado e o custo vão junto; é o que o Salvar da Explosão já faz). Depois do recebimento ou do CQ confirmado, a real nunca é tocada.
- **P2 = A — a Explosão já "Enviada para PCP" fica como está.** Produto e card mudam; a planejada da Explosão enviada não muda sozinha. A tela da Explosão mostra que a planejada está diferente do card, e quem cuida dela salva lá, com a confirmação de sempre (Deploy B). Nada do estoque muda sem confirmação. O "a enviar" digitado nunca é recalculado pelo espelho.
- **Desvio consciente da tabela 6.6 (Ruling do coordenador, spec §8):** "Aplicar simulação" RECUSA card comprado em vez de espelhar. Motivo: a simulação é de tecido, e não há comprado com tecido (0 na cópia local).

---

## Rulings do coordenador (26/dez, depois da correção; o dono pode corrigir)

Valem como requisito. Cada tarefa citada aplica a sua parte.
- **P-3 (Tarefa 4 e Tarefa 7):** reabrir o custo e reabrir o Lacrado de um produto que o acerto da ida pulou reconcilia aquele produto pela
  regra do estado atual: com OC, a OC → produto → card (já é a E-d3); sem OC, produto → card (a regra do acerto, P3 = A de 11/dez). Isso
  acontece no mesmo `_core` do reabrir, depois da reabertura, com autor = quem reabriu. O Lacrado entra pela RPC de reabrir lacrado (sondar
  o nome no texto vivo). O teste cobre um caso com OC e um sem OC.
- **P-5 (Tarefa 1):** `_grade_comprado_dono` devolve `real` também quando o CQ do card está confirmado sem item recebido. A grade real é o
  topo da hierarquia.
- **Ponto novo, produto recebido com a Explosão enviada diferente do card:** nenhuma regra nova. O recebimento já grava a planejada = pedida;
  dali em diante vale o estado `real`. O executor da Tarefa 4 confirma isso no texto vivo de `receber_item_oc_*`. Se não for assim, PARA e avisa
  o coordenador.
- **M-4 (Tarefa 4):** as pré-checagens de cor (Integração e Lacrado) rodam ANTES do passo de custo fechado. Assim, a OC recusa a troca de cor
  em produto integrado ou lacrado mesmo com o custo fechado (E-d2), e o reabrir nunca falha por isso. Teste: reabrir com card lacrado e com
  card integrado.
- **M-10:** basta o texto "Planejada × Real" na Lista e no Exportar.
- **P-4:** as partes (b) e (e) do Deploy E vêm depois desta. Se redefinirem um núcleo daqui, geram do texto vivo já com a (d) e entram na cadeia
  de md5. Nenhuma migration desta frente espera por elas.

## Global Constraints

- Banco só a cópia local (`postgresql://postgres:postgres@127.0.0.1:54422/postgres`); **nunca** `/tmp/dburl.txt`. Testes de integração com `DATABASE_URL` local fixo, caminho literal, um arquivo por vez.
- RPC = wrapper + `_core`; `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` em toda função nova deste plano (todas são internas) e na função de acerto da ida. Pós-condição da migration confere `has_function_privilege` = falso.
- `RAISE` só ASCII; a tela traduz em `src/lib/erro-mensagem.ts`. Nunca decidir "vazio" de `data ?? []` de consulta que pode falhar.
- Toda escrita (a espelhada e o acerto da ida inclusive) deixa autor e hora na Auditoria.
- Commits: `git add -- <arq> && git commit --only -m "..." -- <arq>`; antes, `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` vazio. Rodapé `Co-Authored-By` do executor.
- Aposentar = ocultar primeiro ("Aplicar ao modelo": botão some, RPC recusa; DROP só na faxina).
- Manual (`src/lib/manual/conteudo/`) e `docs/regras/` atualizados junto (Tarefa 13).
- Migrations: `20261231999710` … `999760`, 100% ASCII, cada uma num `BEGIN … COMMIT`, idempotente. Corpo de núcleo existente **gerado do texto VIVO** por `.superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs` (molde: `plm-pcp/.superpowers/sdd/2026-12-07-distribuir-por-loja-pa-pi/mig/gerar-dist.mjs`): confere md5 ANTES, aplica trocas de texto exatas 1×, lê o md5 DEPOIS numa transação revertida, escreve migration + inverso. Nunca editar corpo gerado à mão. **Cada núcleo é redefinido em UMA migration só.**
- Volta: cada migration tem `_down` (FREIO: devolve os núcleos ao texto de ANTES, por md5, sem trava de tabela; as funções novas ficam inertes). As que criam objeto (710, 720, 730, 740, 760) têm `_down_drop` separado, que exige `SET app.confirmo_apagar_e2_grade='sim'` (SET de sessão, `psql -c "SET …" -f arquivo`) e recusa enquanto qualquer função de `public` citar o objeto. ⚠️ O `_down_drop` varre o texto de TODAS as funções, comentários inclusive: não cite em comentário nome de função/tabela/coluna que a função não usa.
- Ordem de travas, fixa em todo caminho: **cabeçalho da OC `FOR UPDATE` (só caminho que nasce na OC ou no reabrir custo) → advisory do card `pg_advisory_xact_lock(hashtext('cad:modelo_id:' || id))` → advisory do CAD `hashtext(cad.id::text)` (a chave de `salvar_card_planejamento`) → `modelos FOR UPDATE` (o modo de `salvar_card_planejamento`, `_salvar_modelo_bom_core` e `_obrig_antes`) → produto `FOR UPDATE` → item da OC**; vários cards/produtos em ordem crescente de id. Quem pega é `_grade_comprado_travar` (Tarefa 1), chamada DEPOIS de conferir loja e posse (nunca se trava id de outra loja) e ANTES da primeira trava de `modelos` ou de produto de cada caminho. No lado do produto isso é no WRAPPER, que hoje trava o produto antes do núcleo. No lado do card, também nos wrappers que travam `modelos` antes do núcleo: `salvar_grade_revenda` (antes do `_obrig_antes`) e `exportar_salvar_grades` (uma vez, antes do laço, com todos os cards e produtos do lote). Resíduo aceito e documentado: função fora desta frente que atualiza o produto e lê o card depois (preço fixo, markup, Mural) pode levar `40P01` num cruzamento raro, como já pode hoje pela trava da Integração.
- Erro que só sai no COMMIT: `trg_zz_integracao_trava_var` e `trg_zy_lacrado_var_depois` são gatilhos adiados. Teste transacional que espera essas recusas roda `SET CONSTRAINTS ALL IMMEDIATE` antes do `ROLLBACK`.
- Fora de escopo (não-metas da spec): grade REAL, Programada, grade de card interno, distribuição por loja, `ratearPorPeso`, `_pa_grade_variante`.

## Review Focus

1. **Produto com divergência antiga e card travado** (custo fechado ou lacrado; 1 caso na cópia): salvar só o nome do produto tem de passar. O espelho só roda quando a grade do produto MUDOU neste Salvar. Teste na Tarefa 2.
2. **Sheet do card com OC, sem tocar na grade:** o Sheet manda a grade inteira em todo Salvar; a recusa `grade_pela_oc` só vale quando a grade muda. Teste na Tarefa 3.
3. **Salvar da Explosão em card comprado** (`salvar_cad_completo`, `salvar_card_planejamento`): `_poda_variantes_cad` usa as cores do Tecido 1, que comprado não tem (0 de 0 na cópia) — pelo texto, apagaria `modelo_grades`/`cad_grades` inteiras; e o núcleo regrava `grades_reais` = planejada quando o CQ não está confirmado, mesmo com item recebido (63 comprados recebidos sem CQ confirmado na cópia). A guarda entra sempre (Tarefa 3); os testes confirmam a guarda.
4. **Quantidade 0 e volta do 0:** cor zerada no card vira `qtd` 0 na variante e some a linha do card; subir de 0 para N recria a linha. Testes nas Tarefas 2 e 3.
5. **Acessórios (`{"UN": n}`) e produto não-acessório sem proporção (`{}`):** o primeiro sempre passa; o segundo, com peças, nunca apaga a grade do card: do lado do card é recusado com `grade_fora_proporcao: v<n> esperado {}`; do lado do produto, o espelho não roda e o Salvar que mudou a grade é recusado com `grade_sem_proporcao`; o acerto da ida pula e lista. A tela diz para definir a proporção no produto. Testes nas Tarefas 1, 2, 7 e 8.

---

## Sondagem do sistema real (cópia local, 26/dez; base de todas as tarefas de banco)

**Escritores de `modelo_grades`** (lista completa, para o anti-drift da Tarefa 6):

| Escritor | Alcança card comprado? | Classe |
|---|---|---|
| `_e1_grade_gravar` | sim (é a gravação única) | motor; quem chama é que espelha |
| `_salvar_grade_revenda_core`, `_salvar_modelo_bom_core`, `_salvar_cad_completo_core` (os 3 via `_e1_grade_gravar`) | sim | card → produto (T3) |
| `_aplicar_sim_no_modelo_core` (DELETE+INSERT direto, `grades = {}`) | sim pelo texto; 0 comprados com tecido | recusa em comprado (T3) |
| `_salvar_produto_acabado_core`, `_salvar_produto_importado_core` (só DELETE da cor que saiu) | sim | produto → card (T2) |
| `_aplicar_produto_ao_modelo_core` | sim (só PA) | aposentado (T5) |
| `_criar_card_produto_*_core`, `_replicar_produtos_*_core` | sim | nasce igual ao produto; não muda |
| `_poda_variantes_cad` (chamada por `_salvar_cad_completo_core`) | sim (Review Focus 3) | T3 |
| `importar_modelo_linha`, `_e1_card_gravar_do_plano`, `_e1_plano_derivar`, `_replicar_cards_plan_tecido_core` | não (exigem `origem = 'interno'` ou recusam revenda) | só interno |
| `_aplicar_plan_tecido_grade_core` | só card ligado a vaga do Plan. Tecido | só interno; a T6 prova com consulta (0 vagas com card comprado) |
| `_salvar_grade_programada_core`, `fn_modelo_grade_programada`, `fn_grade_programada_nasce_dev`, `_grade_programada_backfill_rodar` | sim | só Programada (fora de escopo) |
| `_e1_correcao_*`, `_e1_t1_compactar`, `_e1_autor_preencher_rodar`, `_wipe_tenant_core` | manutenção | sistema |

**Escritores das variantes** (`produto_*_variantes`): `_salvar_produto_*_core` (DELETE + INSERT de todas), `importar_produto_linha` (INSERT das cores que faltam, **também em produto que já tem card**, e muda `qtd_total`/`grade_proporcao` do produto sem passar pelo núcleo), `_replicar_produtos_*_core` (produto novo), `_limpar_produto_*_core` (só produto sem card e sem OC). As variantes **não têm gatilho de auditoria**; `modelo_grades` também não: a autoria do espelho precisa de evento explícito.

**Escritores de `ocs_*_itens.grade_detalhe`:** `_fazer_pedido_*_core` e "Adicionar produto" (nascem do produto por `_ocpa_item_de_produto`/`_oci_item_de_produto`), `_salvar_oc_*_itens_core` (estado completo; aceita trocar o produto de um item existente), `_vincular_oc_*_core`, `_receber_item_oc_*_core` (chama `_salvar_oc_*_itens_core` antes de receber) e `_imp_recalcular_landed_real_oc` (só valores).

**Respostas a "quem cria / que gatilho copia / como alguém fura":**
- **SKU de variante nova:** a variante não tem coluna de SKU. O SKU mora em `modelo_skus` (por cor + tamanho) e nasce sob demanda (`gerar_skus_modelo`/`aplicar_skus_modelo` → `_skus_executar_plano`, que lê as variantes do produto); nenhum gatilho gera SKU sozinho. Cor criada pela OC fica sem SKU até o próximo "Gerar SKUs", e o SKU da cor tirada fica em `modelo_skus` até lá — igual à cor criada ou tirada pela tela do produto. Nada a fazer no espelho.
- **Trava da Integração (invariante 14):** `fn_integracao_trava_variantes` (adiado, COMMIT) compara só o CONJUNTO de cores (`_sku_variante_key`); mudar quantidade passa, mudar cor dá 42501 `integracao_travado: variantes`. `fn_integracao_trava_espelho` não olha `qtd_total` nem `grade_proporcao`. Na cópia: 0 produtos integráveis com OC encomendada.
- **Custo fechado:** `trg_aab_custo_fechado` em `modelo_grades` (`fn_custo_fechado_composicao` → `_custo_fechado_barra`) recusa 42501 `custo_fechado` toda escrita com JWT (menos `grades_programada`); **sem JWT passa** — o acerto da ida tem de pular os fechados no código. O núcleo do PI já barra `qtd_total`/proporção/variantes com custo fechado; o do PA só valor e desconto. Reabrir = `reabrir_custo` → `_reabrir_custo_core(_modelo_id)` (trava `modelos FOR UPDATE` primeiro).
- **Lacrado:** `trg_aab_lacrado_pedido` já recusa mudar a pedida/`qtd_total` do item (`lacrado_pedido_travado`); `trg_aab_lacrado_produto` e `trg_zy_lacrado_var_depois` (adiado) recusam no produto; `fn_lacrado_grade` no card. Todos usam `auth.uid()`: atravessam função DEFINER.
- **Gatilhos do produto no espelho card → produto:** `fn_seg_pagina_produtos_*` e `fn_obrig_trava_direta` saem quando `current_user` não é `authenticated`/`anon` (dentro de função DEFINER passam, como já passa `fn_modelo_espelho_categoria`); `fn_colab_touch_rev` soma 1 ao `rev` por UPDATE (o espelho faz UM UPDATE no produto); `fn_audit` registra o UPDATE do produto com o autor (o espelho o cala com `app.audit_silencio` e grava 1 evento próprio, regra de `auditoria.md`).
- **`rev` do card:** `fn_colab_bump_modelo` sobe 1 vez por transação.
- **Travas hoje (diferente da §6.8 da spec; a ordem das Global Constraints corrige):** os wrappers `salvar_produto_acabado`/`salvar_produto_importado` (2 assinaturas cada) travam o produto `FOR UPDATE` ANTES de chamar o núcleo, que trava de novo; `_salvar_produto_acabado_com_preco_core` trava produto → card e chama o wrapper; `importar_produto_linha` trava o produto; `exportar_salvar_grades` trava os cards em ordem de id e chama `_salvar_grade_revenda_core`; o da OC trava cabeçalho → itens (`ordem + 1000000`) → produto (`fn_oc_item_produto_unico` dispara no UPDATE do item, porque `produto_*_id` está no SET); `_salvar_grade_revenda_core` só trava o card quando vem `_rev_base`; `_vincular_oc_*_core` trava cabeçalho → produto.
- **Furar gravando direto:** `authenticated`/`anon` não têm INSERT/UPDATE/DELETE em `modelo_grades`/`cad_grades` (anti-drift em `lacrado-trava.test.ts`); `authenticated` também não tem INSERT/UPDATE/DELETE em `produto_*_variantes`, `produtos_*` e `ocs_*_itens` (medido pela revisão); a T6 fixa o privilégio e os escritores por nome.
- **Explosão:** antes do "Enviar para PCP", o insumo do comprado baixa por `grade_total_real` (P1); depois, pelo "a enviar" de `cad_etiquetas`, repartido pelos pesos de `grades_planejadas` (P2). `_salvar_cad_completo_core` apaga `cad_grades` e reinsere depois do `_e1_grade_gravar`.
- **Medidas:** 29 cards PA divergentes do produto; 0 PA e 0 PI com Σ cores ≠ `qtd_total`; 78 itens de OC encomendados com produto (0 custo fechado, 3 lacrados); 1 linha de card comprado fora da proporção do produto; 1 card comprado sem produto.

**md5 vivos (ANTES) e quem os fixa hoje** (cada tarefa atualiza o que cita):

| Função | md5 ANTES | Fixado em |
|---|---|---|
| `_salvar_produto_acabado_core(uuid,jsonb,jsonb)` | `dfe00a468a421b75e84a3c7f092fff24` | `20261223100000_dist_pa_pi_down.sql` |
| `_salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)` | `cdab275333f699b98b7a1380ce780a6e` | idem |
| `importar_produto_linha(jsonb,jsonb,text,uuid,boolean)` | `2f9cba23c715142a5dabceec885e49ed` | `tests/integration/obrig-5b-md5.ts`, `20261231997500_…_down.sql` |
| `salvar_produto_acabado(uuid,jsonb,jsonb)` / `(…,integer)` | `7bcc5588010aa5a69381125e1a702f47` / `d7ddc947bf1b6f5dac71047e9c6ac1a1` | `tests/integration/seg-s3d-helpers.ts`, `20261231995500_…_down.sql`, guarda da `20261231999000` |
| `salvar_produto_importado(uuid,jsonb,jsonb,jsonb)` / `(…,integer)` | `75c7c3692f3c5cc2a9401532d37c952b` / `4508a20893864993bbb40b9d6765b3f6` | `seg-s3d-helpers.ts`, `20261231995500_…_down.sql` |
| `_salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)` | `7f998632f702dd5ba276d1ddebe9f245` | `supabase/migrations/20261231999000_obrig_preco_produto_acabado.sql` |
| `_salvar_grade_revenda_core(uuid,jsonb,integer)` | `5b28bacde0a2b66db319627430892206` | `tests/integration/e1-dados.ts`, `20261231140000_…_down.sql` |
| `_salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)` | `75c452b668becb51a3e873c831ac8478` | `e1-dados.ts`, `20261231176000_…_down.sql` |
| `_salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)` | `bfdc37242949bbdfe027edadad6bede9` | `e1-dados.ts`, `lossg-helpers.ts`, `20261231430000_…_down.sql` |
| `_aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)` | `8cf90aad9010a88fc10cdd60d10c221c` | `supabase/migrations/20261019300000_custo_previsto_servidor.sql:82` (como `dep`) |
| `salvar_grade_revenda(uuid,jsonb,integer)` | `2172a08c7047499bee90e50db9a7bb9b` | `seg-s3d-helpers.ts`, `20261231995500` + `_down` |
| `exportar_salvar_grades(jsonb)` | `164a69f858507805bdb2123c9cbaaaee` | — |
| `salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)` | `e88bbaacbe0f36571dcbb9ab826dfe97` | `tests/integration/obrig-envio-dados.ts`, `20261231998700` + `_down` |
| `_salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)` | `b7965b2e1bc88602b6a0599bb7d590eb` | — |
| `_salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)` | `bb1b85d5e55e15bf62468f83ef6396c8` | — |
| `_vincular_oc_p_acabado_core(uuid,uuid)` | `68df0a0954571d756a62f3e3c570893b` | `tests/integration/urg-r13-helpers.ts`, `20261105100000_…_down.sql` |
| `_vincular_oc_importado_core(uuid,uuid)` | `191ea33250d7de6b3b9fc7610c356af6` | — |
| `_reabrir_custo_core(uuid)` | `49246c02994ba431499e1a59e2a7ef5d` | — |
| `_aplicar_produto_ao_modelo_core(uuid)` | `24c3488391ac79b8d9646517eaf97b44` | — |

Regra para toda tarefa que redefine núcleo: (1) o mapa de md5 do harness passa a aceitar ANTES **ou** DEPOIS; (2) a migration entra nos harnesses como a `999700` entrou (`tests/integration/lossg-helpers.ts` › `LOSSG_SUCESSORAS` com `foraDoGancho: true`, e o bloco "partes seguintes do Deploy E" de `tests/integration/obrig-helpers.ts`), para os blocos antigos desfazerem a E2 antes; (3) os `_down` antigos da coluna "Fixado em" passam a RECUSAR com a E2 viva — anotar em `docs/regras/deploys-e-volta.md` (Tarefa 13).

---

## Estrutura de arquivos

- `supabase/migrations/20261231999710_e2_grade_base.sql` … `999760_e2_grade_acerto.sql` + `supabase/rollback/<mesmo nome>_down.sql` (e `_down_drop.sql` onde indicado).
- `.superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs` — gerador único, um alvo por migration (`node gerar-e2.mjs 720`).
- `tests/integration/e2-grade-helpers.ts` — palco transacional (loja, produto PA/PI com card, OC com item, claims de usuário) e `idaVoltaE2`.
- `tests/integration/e2-grade-<tema>.test.ts` — um por tarefa de banco.
- `src/lib/grade-comprado.ts` — regra pura da tela (dono da grade, conferência da proporção, sugestão, textos).
- `supabase/consultas/e2_grade_passo0.sql` — contagens do Passo 0.

---

### Task 1: Base — funções de leitura e a trava única (`999710`)

**Arquivos:** criar `supabase/migrations/20261231999710_e2_grade_base.sql`, `_down.sql` (nada a devolver: só comenta), `_down_drop.sql`; criar `tests/integration/e2-grade-helpers.ts`, `tests/integration/e2-grade-base.test.ts`.

**Interfaces — Produz** (todas `SECURITY DEFINER`, `search_path = public`, EXECUTE revogado):
- `_grade_comprado_produto_do_card(_modelo_id uuid) RETURNS TABLE(familia text, produto_id uuid)` — `'pa'`/`'pi'`; 0 linhas = card sem produto.
- `_grade_comprado_dono(_familia text, _produto_id uuid) RETURNS jsonb` (STABLE) — `{"estado": "real"|"oc"|"livre", "oc_id", "oc_numero", "item_id", "modelo_id", "custo_fechado": bool, "lacrado": bool}`. `real` = item do produto com `status = 'recebido'`; `oc` = item existe e não recebido; senão `livre`.
- `_grade_comprado_canon(_grades jsonb) RETURNS jsonb` (IMMUTABLE) — só tamanhos com inteiro > 0 (número ou texto numérico; o resto vale 0). Corpo próprio, sem depender das funções do Lacrado.
- `_grade_comprado_prop_canon(_proporcao jsonb) RETURNS jsonb` (IMMUTABLE) — só chaves com número > 0.
- `_grade_comprado_confere(_grupo_id uuid, _proporcao jsonb, _linhas jsonb) RETURNS void` — `_linhas` = `[{variante_numero, grades}]`. Para cada linha com Σ > 0: se `canon(grades)` ≠ `canon(_pa_grade_variante(_grupo_id, _proporcao, Σ))` → `P0001 'grade_fora_proporcao: v<n> esperado <json canônico>'`.
- `_grade_comprado_linhas_do_produto(_familia text, _produto_id uuid) RETURNS jsonb` — `[{variante_numero: ordem, grades: _grade_comprado_canon(_pa_grade_variante(grupo, proporcao, qtd))}]` das cores com `qtd > 0`, por ordem (canônica: sem tamanho 0, para o card não ganhar UPDATE à toa). Grupo não-acessório com `prop_canon = {}` e alguma cor com `qtd > 0` → `P0001 'grade_sem_proporcao'`.
- `_grade_comprado_travar(_modelo_ids uuid[], _familia text, _produto_ids uuid[]) RETURNS void` — a ordem das Global Constraints (advisory do card → advisory do CAD → `modelos FOR UPDATE` → produto `FOR UPDATE`, cada grupo em ordem de id); nulos ignorados; reentrante. Com JWT, ANTES de travar, recusa (`42501`) id de card ou produto que não passa na regra de posse que o chamador já aplica (copiada do texto vivo; hoje `tenant_id = get_user_tenant_id()`): nunca trava id alheio e nunca pula em silêncio. Sem JWT (kit) não confere.

- [ ] **Passo 1 — teste que falha** (`e2-grade-base.test.ts`):
  - `dono`: produto sem OC → `livre`; com item encomendado → `oc` + `oc_numero`; com item recebido → `real`; `custo_fechado`/`lacrado` refletem o card; produto sem card → `modelo_id` nulo.
  - `confere`: proporção `{"P":1,"M":2,"G":1}`, linha `{"P":25,"M":50,"G":25}` passa; `{"P":30,"M":45,"G":25}` recusa com `grade_fora_proporcao: v1 esperado {"G": 25, "M": 50, "P": 25}`; linha `{"P":"25","M":50,"G":25,"GG":0}` passa (canon); Σ = 0 passa; Acessórios `{"UN":7}` passa; não-acessório com proporção `{}` e peças recusa com `esperado {}`.
  - `linhas_do_produto`: cor com `qtd` 0 não entra; a linha sai sem tamanho 0 (`{"P":1,"M":2,"G":1}` com `qtd` 1 → `{"M": 1}`); não-acessório sem proporção e com peças recusa `grade_sem_proporcao`; com todas as cores em 0 devolve `[]`.
  - loja: com o JWT de outra loja, `travar` recusa `42501` e não pega advisory nem trava de linha.
  - `travar`: 2 conexões pedindo os mesmos 2 cards em ordem invertida não dão `40P01`.
  - EXECUTE: `has_function_privilege('authenticated', …)` falso nas 7.
  - Ciclo `ida → _down → _down_drop → ida`.
- [ ] **Passo 2 — rodar e ver falhar:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/e2-grade-base.test.ts` → falha "function … does not exist".
- [ ] **Passo 3 — escrever a migration e os inversos** (guardas `e2g9971_*`; pós-condição de md5 e de EXECUTE).
- [ ] **Passo 4 — rodar e ver passar** (mesmo comando).
- [ ] **Passo 5 — commit** (`feat(e2-grade): base de leitura e trava unica (999710)`).

---

### Task 2: Produto → card (e Explosão) (`999720`)

**Arquivos:** criar o gerador `gerar-e2.mjs` (alvo 720), a migration `20261231999720_e2_grade_produto_card.sql`, `_down.sql`, `_down_drop.sql`; `tests/integration/e2-grade-produto-card.test.ts`; atualizar `tests/integration/obrig-5b-md5.ts`, `obrig-envio-dados.ts` e os 2 harnesses.

**Interfaces — Consome:** Tarefa 1; `_e1_grade_gravar(_modelo uuid, _linhas jsonb, _proporcoes jsonb, _incoerente text) RETURNS jsonb`; `_audit_acao(_verbo, _entidade, _tabela, _registro_id, _tenant, _descricao, _dados, _critica)`.
**Produz:**
- `_grade_comprado_explosao(_modelo_id uuid, _confirmado boolean DEFAULT false) RETURNS jsonb` (`{"mudou": bool}`) — card com CAD e produto fora do estado `real`: `cad_grades.grades_planejadas`/`grade_total_planejada` passam a ser as linhas de `modelo_grades` (UPDATE da que mudou, INSERT da cor nova, DELETE da cor sem linha no card). **P1:** na mesma linha, `grades_reais`/`grade_total_real` acompanham **só se** o CQ do CAD não está confirmado. **P2:** com `cad.enviado_corte` verdadeiro só grava quando `_confirmado`; todo espelho chama sem `_confirmado`, então a Explosão enviada fica como está. Sem CAD, ou estado `real`: não faz nada. Nunca recalcula `cad_etiquetas`/`cad_aviamentos`.
- `_grade_comprado_explosao_difere(_cad_id uuid) RETURNS boolean` (STABLE) — verdadeiro só em card comprado, CAD enviado, fora do estado `real`, com a planejada de `cad_grades` ≠ `modelo_grades` (canônicas).
- `_grade_comprado_produto_para_card(_familia text, _produto_id uuid, _motivo text) RETURNS jsonb` (`{"mudou": bool}`) — sem card: devolve `{"mudou": false}`. Com card: `_e1_grade_gravar(modelo, _grade_comprado_linhas_do_produto(...), NULL, 'recusa')`; se alguma linha mudou, `_grade_comprado_explosao(modelo)` e 1 evento `_audit_acao('editou', 'Grade', 'modelo_grades', modelo, tenant, _motivo, <diff por cor e tamanho {de, para}>)`.

**Trocas** — nos 4 wrappers (`salvar_produto_acabado` e `salvar_produto_importado`, 2 assinaturas cada), em `_salvar_produto_acabado_com_preco_core` e em `importar_produto_linha` (ramo complementar), só o item 1; nos 2 núcleos (`_salvar_produto_acabado_core`, `_salvar_produto_importado_core`) e em `importar_produto_linha`, os itens 2–6:
1. Produto existente, ANTES da primeira trava de produto da função: ler `modelo_id` SEM trava → `_grade_comprado_travar(array[modelo], fam, array[produto])`; se depois da trava o `modelo_id` for outro, `P0409 'conflito_versao: produto'`.
2. `v_grade_mudou` = o que será gravado difere do gravado em: `qtd_total`, `_grade_comprado_prop_canon(grade_proporcao)` ou o conjunto `(ordem, cor_id, cor_apelido_id, peso, qtd)` das variantes (com `redistribuir`, as quantidades finais).
3. Estado `oc`/`real` e `v_grade_mudou` → `P0001 'grade_pela_oc: <numero da OC>'` / `'grade_real_existe'`. O resto do produto salva.
4. PI: passa a exigir Σ `qtd` das cores = `qtd_total` (mesmo texto do PA: `'A soma das variantes (%) difere da quantidade total (%)'`).
5. No fim, se `v_grade_mudou` e o produto tem card: `_grade_comprado_produto_para_card(fam, id, 'Grade espelhada do produto')`. `importar_produto_linha`: `'Grade espelhada do produto (importacao)'`, aplicando os itens 1–3 e 5 ao ramo "complementar".
6. O DELETE da cor que saiu (bloco `[leves L8]`) fica como está.

**Troca em `salvar_explosao`** (P2: é a porta da "confirmação de sempre"; a foto da baixa, `_explosao_baixa_foto`, não lê a grade planejada, e nenhum `salvar_explosao*` grava `cad_grades` hoje): se `_grade_comprado_explosao_difere(_cad_id)`, o Salvar conta como "mudou". Com `_enviar` falso, recusa `explosao_muda_baixa`, como toda mudança que mexe no estoque. Com `_enviar` verdadeiro, chama `_grade_comprado_explosao(modelo, true)` antes de refazer a baixa, e a mudança da planejada entra no registro crítico de `_explosao_baixa_registrar`. Card interno e comprado sem diferença: byte a byte igual.

- [ ] **Passo 1 — testes que falham** (`e2-grade-produto-card.test.ts`), por PA e PI:
  - cor nova no produto ganha linha no card; cor que saiu perde; cor igual não gera escrita (`rev` do card igual); mudança sobe o `rev` do card exatamente 1.
  - Programada do card preservada depois do espelho.
  - `qtd` 0 numa cor: a linha some do card; voltar a 10 recria (Review Focus 4).
  - card com custo fechado: mudar a grade do produto = Salvar inteiro recusado `42501 custo_fechado`, produto intacto; card lacrado = `lacrado_grade_travada` (com `SET CONSTRAINTS ALL IMMEDIATE`).
  - **Review Focus 1:** produto divergente + card com custo fechado: salvar só o nome passa e não toca no card.
  - estado `oc`: mudar `qtd` recusa `grade_pela_oc: <numero>`; mudar só o nome passa. Estado `real`: `grade_real_existe`.
  - PI com Σ cores ≠ `qtd_total` recusa.
  - Explosão, card enviado à Explosão e sem recebimento: `grades_planejadas` acompanha; **P1:** `grades_reais` acompanha; com CQ confirmado, `grades_reais` intacta; o card não muda de coluna do kanban.
  - **P2**, CAD "Enviado para PCP": o espelho deixa `cad_grades` intacta e `_grade_comprado_explosao_difere` passa a verdadeiro; `salvar_explosao` com `_enviar` falso recusa `explosao_muda_baixa`; com `_enviar` verdadeiro a planejada (e a real, por P1) vira a do card, com 1 registro crítico; sem diferença, `salvar_explosao` responde como antes.
  - não-acessório sem proporção, com card: mudar a `qtd` recusa `grade_sem_proporcao` e o card fica intacto; salvar só o nome passa.
  - `importar_produto_linha` complementar em produto com card: `qtd_total`/cor nova chegam ao card; em estado `oc`, recusa.
  - Auditoria: 1 linha com o autor do JWT e a descrição do motivo.
  - `salvar_produto_acabado_com_preco` (preço + produto numa gravação) com mudança de grade: card acompanha, tudo ou nada.
  - Produto sem card: nada espelha, nada falha.
  - md5 DEPOIS, ACL preservada, ciclo `ida → _down → _down_drop → ida`.
- [ ] **Passo 2 — rodar e ver falhar:** `… npx vitest run tests/integration/e2-grade-produto-card.test.ts`.
- [ ] **Passo 3 — gerador + migration + inversos;** atualizar `obrig-5b-md5.ts`, `seg-s3d-helpers.ts` e os harnesses. Os wrappers mantêm ACL (EXECUTE de `authenticated`), `_obrig_antes`/`_obrig_depois` e portões como estão: a pós-condição compara a ACL de antes e de depois.
- [ ] **Passo 4 — rodar e ver passar;** rodar também, um por vez: `tests/integration/dist-pa-pi.test.ts`, `produto-acabado.test.ts`, `pa-sync-card-so-mudou.test.ts`, `fechamento-simetria-acabado.test.ts`, `obrig-trava-pa-pi.test.ts`, `lacrado-corrida.test.ts`, `lacrado-corrida-excluir.test.ts`, `obrig-preco-produto-acabado-corrida.test.ts`, `fechamento-reforco-comprado.test.ts`, `fechamento-reforco-comprado-round3.test.ts`, `fechamento-guarda-preco.test.ts`, `oc-p-acabado.test.ts`, `urg-r13-pedido.test.ts`, `categoria-card-produto.test.ts`; e os que citam `salvar_explosao`: `bxe-salvar.test.ts`, `bxe-corrida.test.ts`, `bxe-detector.test.ts`, `explosao-gravadores.test.ts`, `explosao-rpc-unica.test.ts`, `explosao-conferencia.test.ts`, `explosao-aviamento-separar.test.ts`, `obrig-envio.test.ts`, `obrig-envio-reprovado.test.ts`, `obrig-passa.test.ts`, `loss-geral.test.ts`, `bk-2-rev.test.ts`, `mod-1-gates.test.ts`, `mod-antidrift.test.ts`, `seg-s3b.test.ts`. Teste antigo que passa a falhar por mudança DE PROPÓSITO (ex.: custo fechado + grade do PA, que hoje passa) tem a expectativa trocada e é listado no relatório da tarefa.
- [ ] **Passo 5 — commit** (`feat(e2-grade): produto -> card e Explosao (999720)`).

---

### Task 3: Card → produto (`999730`)

**Arquivos:** gerador (alvo 730); `20261231999730_e2_grade_card_produto.sql`, `_down.sql`, `_down_drop.sql`; `tests/integration/e2-grade-card-produto.test.ts`; atualizar `tests/integration/e1-dados.ts`, `lossg-helpers.ts`, `seg-s3d-helpers.ts`.

**Interfaces — Consome:** Tarefas 1 e 2. **Produz:**
- `_grade_comprado_card_para_produto(_modelo_id uuid, _antes jsonb, _motivo text, _explosao boolean DEFAULT true) RETURNS jsonb` (`{"mudou": bool}`) — `_antes` = `{variante_numero: grades}` lido antes da gravação. Card sem produto: nada. Compara `canon` de antes × agora, por cor:
  1. nada mudou → devolve sem gravar (Review Focus 2);
  2. estado `oc`/`real` → `P0001 'grade_pela_oc: <numero>'` / `'grade_real_existe'`;
  3. `livre`: `_grade_comprado_confere` **só das linhas que mudaram**, com grupo e proporção do PRODUTO; linha com peças numa `variante_numero` sem variante → `P0001 'grade_cor_sem_variante: v<n>'`;
  4. `UPDATE` da variante **só das cores cuja linha mudou neste Salvar** (antes × agora): `qtd` = Σ da linha de agora (linha que sumiu ou zerou = 0); cor que não mudou no card não é tocada, mesmo que hoje esteja diferente do produto (fica para o acerto da ida); peso, cor e distribuição intactos;
  5. UM `UPDATE` do produto, **sempre que alguma cor mudou** (mesmo com o total igual, para o `rev` subir): `qtd_total` = Σ das cores e `updated_at = now()`, com `app.audit_silencio` ligado só em volta dele; depois o mesmo recálculo de preço que o núcleo do produto chama no fim;
  6. se `_explosao`, `_grade_comprado_explosao(modelo)`; 1 evento `_audit_acao('editou', 'Produto Acabado' | 'Produto Importado', <tabela das variantes>, produto, tenant, _motivo, {"v<ordem>": {"de", "para"}, "qtd_total": {"de","para"}})`.

**Trocas nos núcleos** (só quando `modelos.origem IN ('revenda','importado')`; card interno byte a byte igual):
- `_salvar_grade_revenda_core`, `_salvar_modelo_bom_core`: logo depois da checagem de loja e posse, `_grade_comprado_travar` (card + produto de `_grade_comprado_produto_do_card`) e a foto `_antes`; depois do `_e1_grade_gravar`, `_grade_comprado_card_para_produto(modelo, _antes, 'Grade espelhada do card')`.
- `_salvar_cad_completo_core`: a mesma trava e a mesma foto no início; a chamada vai **depois do laço que reinsere `cad_grades`**, com `_explosao := false` (este núcleo apaga e regrava `cad_grades` sozinho; chamar a Explosão no meio bateria na chave `(cad_id, variante_numero)`).
- `_salvar_cad_completo_core`, a mais, sempre: em card comprado **nunca** chama `_poda_variantes_cad` (comprado não tem Tecido 1: a poda apagaria o card inteiro); com item recebido, preserva `grades_reais`/`grade_total_real` como já faz com o CQ confirmado; com o CAD "Enviado para PCP" (`cad.enviado_corte`) e sem recebimento, as linhas de `cad_grades` ficam como estão, planejada **e** real (P2: só o Salvar confirmado da Explosão as muda).
- Wrappers do card (ordem de travas): `salvar_grade_revenda` chama `_grade_comprado_travar` antes do `_obrig_antes`; `exportar_salvar_grades` chama uma vez antes do laço, depois de validar a loja, com os cards e produtos do lote. Conferido no texto vivo: só essas duas travam `modelos` antes do advisory do card (`salvar_modelo_bom`, `salvar_grade_revenda_inicial` e `salvar_card_planejamento` pegam o advisory primeiro; `salvar_cad_completo` não trava nada).
- `_aplicar_sim_no_modelo_core`: card comprado → `P0001 'sim_so_card_interno'`. **Desvio consciente da tabela 6.6 da spec** ("6.2 + 6.4"; Ruling do coordenador, spec §8): a simulação grava linha sem tamanhos e mexe no Tecido 1, que comprado não tem (0 comprados com tecido na cópia); a linha sem tamanhos já é recusada pelo `_e1_grade_gravar` em comprado (`grade_pc_so_interno`).

- [ ] **Passo 1 — testes que falham** (`e2-grade-card-produto.test.ts`), pelas portas reais (`salvar_grade_revenda`, `exportar_salvar_grades`, `salvar_grade_revenda_inicial`, `salvar_card_planejamento`, `salvar_modelo_bom` no PI, `salvar_cad_completo`):
  - linha na proporção com outro total: `qtd` da cor e `qtd_total` mudam; peso e distribuição iguais; `rev` do produto sobe exatamente 1.
  - tirar 10 de uma cor e pôr 10 em outra (total igual): as 2 variantes mudam e o `rev` do produto sobe 1.
  - produto com cor sem linha no card (divergência antiga): mudar OUTRA cor no card não zera a `qtd` daquela.
  - `salvar_cad_completo` em card comprado com CAD não enviado ao PCP: grava sem erro de chave duplicada e `cad_grades` fica igual ao card; com o CAD "Enviado para PCP", `cad_grades` fica intacta, planejada e real (P2).
  - linha fora da proporção: recusa `grade_fora_proporcao`, nada gravado (card e produto intactos).
  - linha antiga fora da proporção, não tocada, com outra cor mudando: passa.
  - cor zerada ou ausente: `qtd` 0 na variante; linha em cor sem variante: `grade_cor_sem_variante: v9`.
  - **Review Focus 2:** estado `oc`, Salvar do Sheet com a mesma grade passa; com grade diferente recusa `grade_pela_oc: <numero>`; estado `real` → `grade_real_existe`.
  - produto lacrado / custo fechado: recusa com o motivo de hoje, nada pela metade.
  - quem só edita o Planejamento (sem a página do produto) consegue salvar a grade do card e o produto acompanha.
  - **Review Focus 3:** `salvar_cad_completo` e `salvar_card_planejamento` em card comprado não apagam `modelo_grades`, `cad_grades`, `direcionamento*` nem `cq_*variantes`; com item recebido e CQ não confirmado, `grades_reais` fica intacta; no fim card = produto.
  - `aplicar_sim_no_modelo` em card comprado recusa; em card interno, igual a antes.
  - card interno: `pg_get_functiondef` dos 3 núcleos difere do ANTES só nos trechos da troca (diff-validar) e as suítes do interno passam.
  - Auditoria com autor e motivo; ciclo de ida e volta.
- [ ] **Passo 2 — rodar e ver falhar.**
- [ ] **Passo 3 — gerador + migration + inversos; harnesses.**
- [ ] **Passo 4 — rodar e ver passar;** rodar também, um por vez: `tests/integration/e1-gravar-grade.test.ts`, `e1-grade-regra.test.ts`, `salvar-revenda-no-save.test.ts`, `exportar-grade.test.ts`, `lacrado-trava.test.ts`, `fechamento-trava-estrutural.test.ts`, `blindagem-snapshots.test.ts`, `seg-s3d.test.ts`.
- [ ] **Passo 5 — commit** (`feat(e2-grade): card -> produto (999730)`).

---

### Task 4: OC → produto → card, e reabrir o custo (`999740`)

**Arquivos:** gerador (alvo 740); `20261231999740_e2_grade_oc.sql`, `_down.sql`, `_down_drop.sql`; `tests/integration/e2-grade-oc.test.ts`; atualizar `tests/integration/urg-r13-helpers.ts`.

**Interfaces — Consome:** Tarefas 1 e 2. **Produz:**
- `_grade_comprado_oc_para_produto(_familia text, _item_id uuid, _motivo text, _inclui_recebido boolean DEFAULT false) RETURNS jsonb` — `{"aplicou": bool, "pulou": null | "sem_produto" | "recebido" | "custo_fechado"}`. Ordem:
  1. item sem produto → `sem_produto`; recebido e `_inclui_recebido` falso → `recebido`;
  2. confere a pedida por cor contra `grade_proporcao` e `grupo_id` do ITEM (`_grade_comprado_confere`);
  3. card com custo fechado → `custo_fechado`, sem erro e sem gravar (E-d3);
  4. cores diferentes das do produto e card integrável/integrado → `42501 'integracao_travado: variantes'` (pré-checagem, para sair com o motivo antes do COMMIT);
  5. produto: `grade_proporcao` do item e `qtd_total` = Σ pedida, num UPDATE (com `app.audit_silencio` em volta e 1 evento `_audit_acao('editou', 'Produto Acabado' | 'Produto Importado', <tabela das variantes>, produto, tenant, _motivo, <diff de proporção, total e cores>)`); variantes casadas por `ordem`: atualiza cor/apelido/`qtd` (= Σ pedida da cor) e o peso **só se a chave `peso` vier no item**; cor nova nasce com o peso do item ou 0 e distribuição `{}`; cor que não está no item sai;
  6. `_grade_comprado_produto_para_card(fam, produto, _motivo)`.

**Trocas:**
- `_salvar_oc_p_acabado_itens_core` / `_salvar_oc_importado_itens_core`: logo depois do `FOR UPDATE` do cabeçalho e ANTES do `ordem + 1000000`, juntar os produtos dos itens gravados e do payload e chamar `_grade_comprado_travar`. Depois de gravar cada item com produto, **se o item foi tocado** (pedida, `qtd_total`, proporção, variantes ou produto diferentes do gravado; item novo digitado com produto conta como tocado): `_grade_comprado_oc_para_produto(fam, item, 'Grade espelhada da OC ' || numero)`. Item não tocado não é processado (divergência antiga fica para o acerto da ida). Item nascido por `do_produto` nasce igual: não chama.
- `_vincular_oc_*_core`: ler o `modelo_id` do produto sem trava, cabeçalho `FOR UPDATE`, `_grade_comprado_travar`, e só então o resto; ramo (a) "vincular avulso": `_grade_comprado_oc_para_produto` (fora da proporção recusa o vínculo; custo fechado vincula sem aplicar). Desvincular e "Tirar da OC": não chamam (o produto volta a `livre` com a grade que tinha).
- `_reabrir_custo_core`: ler sem trava o produto, o item e a OC do card; travar cabeçalho da OC → `_grade_comprado_travar`; reler o vínculo depois das travas; reabrir como hoje; **se o custo estava fechado** e o produto tem item de OC (encomendado ou recebido): `_grade_comprado_oc_para_produto(fam, item, 'Grade espelhada da OC ' || numero || ' (custo reaberto)', true)`. Decisão deste plano para o item recebido: aplica também (mesma regra do acerto da ida, §6.9); a real não é tocada.

- [ ] **Passo 1 — testes que falham** (`e2-grade-oc.test.ts`), PA e PI:
  - mudar a pedida na proporção: produto (`qtd` por cor, `qtd_total`) e card acompanham; fora da proporção: `grade_fora_proporcao`, nada gravado.
  - OC com 2 produtos: mudar o item A não toca no produto B.
  - E-d2: cor acrescentada cria variante (sem SKU em `modelo_skus`, como variante nova do produto) e linha no card; cor trocada troca; cor tirada tira variante e linha.
  - produto integrável: mudar quantidade passa; mudar cor recusa `integracao_travado: variantes`.
  - produto lacrado: mudar a pedida recusa `lacrado_pedido_travado` (já é assim; não regredir).
  - E-d3: custo fechado → OC salva, produto e card intactos, retorno `pulou = custo_fechado`; `reabrir_custo` em seguida → produto e card recebem a grade da OC, com evento na Auditoria; `reabrir_custo` de card sem OC = igual a antes.
  - item recebido: não aplica; `receber_item_oc_*` com pedida mudada no mesmo ato: aplica antes de receber e a real nasce como hoje.
  - item não tocado com divergência antiga: Salvar da OC não mexe no produto.
  - vincular avulso fora da proporção recusa; na proporção aplica.
  - "Tirar da OC": produto volta a `livre`, grade intacta.
  - Explosão: card enviado e não recebido acompanha a OC, com a real provisória (P1); CAD "Enviado para PCP" fica como está (P2).
  - ciclo de ida e volta; md5; ACL.
- [ ] **Passo 2 — rodar e ver falhar.**
- [ ] **Passo 3 — gerador + migration + inversos; harness.**
- [ ] **Passo 4 — rodar e ver passar;** rodar também, um por vez: `tests/integration/urg-r13-oc-itens.test.ts`, `urg-r13-importado.test.ts`, `urg-r13-travas.test.ts`, `urg-r13-travas-reais.test.ts`, `lacrado-pedido.test.ts`, `fechamento-rpcs.test.ts`.
- [ ] **Passo 5 — commit** (`feat(e2-grade): OC -> produto -> card e reabrir custo (999740)`).

---

### Task 5: Aposentar o "Aplicar ao modelo" no banco (`999750`)

**Arquivos:** `20261231999750_e2_aplicar_aposentado.sql`, `_down.sql` (devolve o texto `24c34883…`; não cria objeto, sem `_down_drop`); `tests/integration/e2-grade-aplicar-aposentado.test.ts`; ajustar os testes que chamam a RPC (`tests/integration/produto-acabado.test.ts`, `lacrado-trava.test.ts`, `seg-s3d.test.ts`, `seg-s3d-dados.ts`, `fechamento-trava-estrutural.test.ts`).

- [ ] **Passo 1 — teste que falha:** `aplicar_produto_ao_modelo(<produto com card>)` recusa `P0001 'aplicar_ao_modelo_aposentado'` para usuário comum e para super admin; `modelo_grades` e a Programada intactas; o wrapper mantém os portões de hoje (sem login = recusa de login, não a de aposentado).
- [ ] **Passo 2 — rodar e ver falhar.**
- [ ] **Passo 3 — migration:** o corpo de `_aplicar_produto_ao_modelo_core(uuid)` vira só o `RAISE`. A função fica (DROP na faxina).
- [ ] **Passo 4 — rodar e ver passar,** mais os 5 arquivos ajustados, um por vez.
- [ ] **Passo 5 — commit** (`feat(e2-grade): Aplicar ao modelo aposentado (999750)`).

---

### Task 6: Anti-drift dos escritores e concorrência (só testes)

**Arquivos:** criar `tests/integration/e2-grade-anti-drift.test.ts`, `tests/integration/e2-grade-corrida.test.ts` (molde de 2 conexões: `tests/integration/lacrado-corrida-helpers.ts`).

- [ ] **Passo 1 — anti-drift:** consultar `pg_proc` por `prosrc` e comparar com 4 listas fixas no teste, uma por alvo: quem grava `modelo_grades`, quem grava `produto_acabado_variantes`/`produto_importado_variantes`, quem grava `ocs_*_itens`, quem chama `_e1_grade_gravar`. Cada nome da lista leva a classe da tabela da Sondagem (`espelha`, `nasce igual`, `so interno`, `so programada`, `sistema`, `aposentado`). O teste falha com função fora da lista ("escritor novo: classifique e chame o espelho") e com função `espelha` cujo texto não cita a função de espelho da classe. Para `_aplicar_plan_tecido_grade_core`: asserção de dado (0 vagas do Plan. Tecido ligadas a card comprado) e, se houver, falha pedindo a guarda. Privilégio: `has_table_privilege('authenticated', …)` falso para INSERT/UPDATE/DELETE em `modelo_grades`, `cad_grades`, `produto_*_variantes`, `produtos_*` e `ocs_*_itens`.
- [ ] **Passo 2 — corrida** (2 conexões, sem `40P01` e sem grade pela metade):
  - produto × card do mesmo produto ao mesmo tempo: um grava, o outro recebe `P0409` ou grava por cima; no fim card = produto.
  - OC × produto; OC × card; `receber_item_oc_p_acabado` × Salvar do produto; `reabrir_custo` × Salvar da OC; `exportar_salvar_grades` (2 cards) × Salvar dos 2 produtos em ordem invertida; `salvar_produto_acabado_com_preco` × `salvar_grade_revenda`; `salvar_grade_revenda` com os campos obrigatórios ligados × `salvar_produto_acabado`; `exportar_salvar_grades` × `salvar_produto_acabado` do mesmo card.
  - 2 abas, uma em cada lado, com `_rev_base` velho: a segunda recebe `P0409`.
- [ ] **Passo 3 — rodar os 2 arquivos, um por vez; passam.** Falha aqui volta para a tarefa dona do núcleo.
- [ ] **Passo 4 — commit** (`test(e2-grade): anti-drift dos escritores e corrida`).

---

### Task 7: Acerto único da ida (`999760`)

**Arquivos:** `20261231999760_e2_grade_acerto.sql`, `_down.sql` (FREIO como os outros: não olha dado nem a backup), `_down_drop.sql` (exige a confirmação `SET`; não depende do desfazer); `tests/integration/e2-grade-acerto.test.ts`.

**Interfaces — Produz** (EXECUTE revogado; rodam só pelo kit, sem JWT):
- Tabela `_bkp_e2_grade_acerto(id, tenant_id, familia, produto_id, modelo_id, antes jsonb, depois jsonb, aplicado_em, desfeito_em, pulado text)` — `antes`/`depois` = `{produto: {grade_proporcao, qtd_total}, variantes: [...], modelo_grades: [...], cad_grades: [...]}`; RLS ligada sem policy, `REVOKE ALL`.
- `_e2_grade_acerto_lista() RETURNS TABLE(tenant_id uuid, loja text, familia text, produto_id uuid, modelo_id uuid, ref text, nome text, estado text, fonte text, acao text, muda jsonb)` — só leitura. `fonte` = `'oc'` (item encomendado ou recebido) ou `'produto'`. `acao` = `'acerta'`, `'pula_lacrado'`, `'pula_custo_fechado'`, `'pula_oc_fora_proporcao'`, `'pula_integrado_cor'` (cores do item ≠ cores do produto e card integrável ou integrado; item encomendado ou recebido), `'pula_sem_proporcao'` (`fonte = 'produto'`, não-acessório sem proporção e com peças). Entra na lista todo produto com card ≠ produto **ou** OC ≠ produto.
- `_e2_grade_acerto_rodar(_confirma text) RETURNS jsonb` — exige `'sim'`; para cada linha `acerta`: guarda `antes`, aplica (`fonte = 'oc'`: `_grade_comprado_oc_para_produto(…, 'Acerto da ida E2', true)`; `fonte = 'produto'`: `_grade_comprado_produto_para_card(…, 'Acerto da ida E2')`), guarda `depois`. Trava por linha, na ordem das Global Constraints (cabeçalho da OC → `_grade_comprado_travar`), porque roda com o site no ar. Pula **no código** toda ação `pula_*` (sem JWT os gatilhos não barram; o da Integração abortaria o acerto inteiro no COMMIT). Nunca escreve a real CONFIRMADA (recebimento/CQ) nem com o CAD enviado (Ruling T7-r1, E-d4: a real PROVISÓRIA acompanha a planejada). Idempotente (2ª rodada = 0 mudanças): pode rodar de novo, por ordem do dono, depois que um pulado for reaberto. A lista dos pulados vai ao dono no kit.
- `_e2_grade_acerto_desfazer() RETURNS jsonb` — **só por ordem do dono** (precedente da E1: `_e1_correcao_desfazer`); nenhuma volta depende dele. Restaura `antes` só onde o estado atual ainda é o `depois` e marca `desfeito_em`; o que mudou depois não é tocado: recebe `desfeito_em` + `pulado = 'editado_depois'` e é devolvido numa lista.

- [ ] **Passo 1 — testes que falham:** palco com os 7 casos (card ≠ produto sem OC; OC ≠ produto encomendada; recebido; lacrado; custo fechado; integrado com cor da OC ≠ produto, recebido; não-acessório sem proporção). Lista com as ações certas; `rodar('nao')` recusa; `rodar('sim')` deixa card = produto = OC nos casos `acerta`, pulados intactos, Programada e `grades_reais` intactas, Auditoria com origem sistema e descrição "Acerto da ida E2"; 2ª rodada não muda nada; `desfazer` devolve o estado byte a byte, poupa o produto editado depois e o marca `pulado`; o `_down` passa com backup aplicada e não desfeita; na cópia local de hoje a lista traz os 29 cards da medição.
- [ ] **Passo 2 — rodar e ver falhar.**
- [ ] **Passo 3 — migration + inversos.**
- [ ] **Passo 4 — rodar e ver passar.**
- [ ] **Passo 5 — commit** (`feat(e2-grade): acerto unico da ida com previa, backup e volta (999760)`).

---

### Task 8: Regra pura da tela e mensagens

**Arquivos:** criar `src/lib/grade-comprado.ts`, `tests/unit/grade-comprado.test.ts`, `tests/integration/e2-grade-ts-sql.test.ts`; modificar `src/lib/erro-mensagem.ts`.

**Interfaces — Produz:**
- `type DonoGrade = { estado: "real" | "oc" | "livre"; ocNumero: string | null; custoFechado: boolean }`
- `donoDaGrade(oc: OcProdutoInfo | null, custoFechado: boolean): DonoGrade` (entrada = o `ocInfoDeItens` de `src/lib/oc-produto-vinculo.ts`).
- `linhaNaProporcao(acessorio: boolean, proporcao: Record<string, number>, linha: Record<string, number>): { ok: boolean; esperado: Record<string, number> }` — usa `splitMaiorResto` de `src/lib/produto-acabado.ts`.
- `refazerLinhaPeloTotal(acessorio, proporcao, total): Record<string, number>`.
- `textoAvisoGradePelaOc(numero)` = `"Ajuste pela OC nº <numero>."`; `TEXTO_GRADE_REAL_EXISTE` = `"Este produto já foi recebido: a grade planejada não muda mais."`; `TEXTO_VERIFIQUE_PROPORCAO` = `"Verifique a proporção."`; `TEXTO_OC_DIFERE_CUSTO_FECHADO` = `"O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card. Ela passa a valer quando o custo for reaberto."`; `TEXTO_SEM_PROPORCAO` = `"Defina a proporção no produto antes de preencher a grade."`; `TEXTO_EXPLOSAO_DIFERE_CARD` = `"A grade planejada desta Explosão está diferente do card. Salve para atualizar."`.
- Em `erro-mensagem.ts`: `mensagemGradeComprado(code: string, msg: string): string | null` para `grade_pela_oc: <n>`, `grade_real_existe`, `grade_fora_proporcao: v<n> esperado <json>` (devolve a cor e a linha esperada), `grade_cor_sem_variante: v<n>`, `grade_sem_proporcao` (= `TEXTO_SEM_PROPORCAO`), `aplicar_ao_modelo_aposentado`, `sim_so_card_interno`; ligada onde `mensagemR13` já é ligada.

- [ ] **Passo 1 — testes que falham:** unit com os mesmos valores da Tarefa 1 (`{"P":1,"M":2,"G":1}`, Acessórios, proporção vazia, `oc`/`real`/`livre`, cada mensagem); paridade TS × SQL: 200 casos gerados, `linhaNaProporcao` × `_grade_comprado_confere` dão o mesmo veredito e o mesmo `esperado`.
- [ ] **Passo 2 — rodar e ver falhar:** `npx vitest run tests/unit/grade-comprado.test.ts`.
- [ ] **Passo 3 — implementar.**
- [ ] **Passo 4 — rodar os 2 arquivos; passam.**
- [ ] **Passo 5 — commit** (`feat(e2-grade): regra pura da tela e mensagens`).

---

### Task 9: Sheet do card (grade do comprado)

**Arquivos:** modificar `src/components/planejamento/planejamento-detail/useGradeComprado.ts`, `RevendaSetores.tsx` (e o bloco da grade do importado em `PlanejamentoDetail.tsx`); teste `tests/unit/grade-comprado-sheet-render.test.ts`.

**Interfaces — Consome:** Tarefa 8. `useGradeComprado` passa a ler o item da OC do produto espelho pelo embed `EMBED_OC_ITEM_PA`/`EMBED_OC_ITEM_PI` e devolve `dono: DonoGrade`. Leitura do dono com erro = grade só leitura com "Não foi possível carregar" (nunca tratar como `livre`).

- [ ] **Passo 1 — teste de render que falha:** estado `oc` → grade só leitura + "Ajuste pela OC nº X."; estado `real` → só leitura + bloco "Planejada × Real" (reusar `GradeComparativoBloco`/`useGradeComparativo`); `livre` → cada cor ganha um campo "Total" que refaz a linha por `refazerLinhaPeloTotal`; célula fora da proporção mostra a linha sugerida e um botão "Usar sugestão"; Salvar com cor fora da proporção não chama a RPC e mostra "Verifique a proporção." com a cor; produto sem proporção → `TEXTO_SEM_PROPORCAO`; `custoFechado` com OC diferente → `TEXTO_OC_DIFERE_CUSTO_FECHADO`.
- [ ] **Passo 2 — rodar e ver falhar.** — [ ] **Passo 3 — implementar.** — [ ] **Passo 4 — passa; `npm run build` e `tsc`.**
- [ ] **Passo 5 — commit** (`feat(e2-grade): Sheet do card com dono da grade, total por cor e sugestao`).

---

### Task 10: Lista e Exportar

**Arquivos:** modificar `src/lib/produto-grade/grade-revenda.ts`, `src/components/planejamento/grade/ProdutosGradeTabela.tsx`, `ProdutoLinhaExpandida.tsx`, `useRascunhoGradeRevenda.ts`, `useColarProduto.ts`; o Exportar (`src/lib/exportar/salvar-grades.ts`, `src/lib/exportar/recusas.ts`); testes `tests/unit/produto-grade-grade-revenda-lib.test.ts`, `produto-grade-edicao-revenda.test.ts`.

**Interfaces:** `motivoGradeRevendaSomenteLeitura` ganha a entrada `dono: DonoGrade | null` e a precedência: tela só leitura > sem permissão > lacrado > `real` (`TEXTO_GRADE_REAL_EXISTE`) > `oc` (`textoAvisoGradePelaOc`). PI segue só leitura (`MOTIVO_IMPORTADO`). Na Lista e no Exportar o estado `real` mostra só o texto; o bloco "Planejada × Real" fica no Sheet e na tela do produto.

- [ ] **Passo 1 — testes que falham:** a nova precedência; edição/colagem fora da proporção marca a cor, mostra a sugestão e não salva; erro `grade_fora_proporcao` do servidor (aba velha) vira "Verifique a proporção." com a cor; depois de salvar a grade, as queries do produto (`produtos-acabados`) são invalidadas.
- [ ] **Passo 2–4 — falhar, implementar, passar; build e `tsc`.**
- [ ] **Passo 5 — commit** (`feat(e2-grade): Lista e Exportar respeitam o dono da grade e a proporcao`).

---

### Task 11: Telas do Produto Acabado e do Importado

**Arquivos:** modificar `src/components/produto-acabado/ProdutoCard.tsx`, `src/components/produto-importado/ProdutoImportadoCard.tsx`, `src/lib/lacrado-excluir.ts`; testes `tests/unit/lacrado-comprado-menu-render.test.ts`, `lacrado-comprado-render.test.ts`, novo `tests/unit/grade-comprado-produto-render.test.ts`.

- [ ] **Passo 1 — testes que falham:** o item "Aplicar ao modelo" não existe no menu ⋯ (nem a chamada a `aplicar_produto_ao_modelo`); estado `oc` → quantidade total, proporção, cores, peso e quantidade por cor só leitura + "Ajuste pela OC nº X." (nome, preço, foto, distribuição seguem editáveis); estado `real` → só leitura + "Planejada × Real"; `livre` com card → igual a hoje; custo fechado com OC diferente → `TEXTO_OC_DIFERE_CUSTO_FECHADO`; erro `grade_pela_oc` do servidor traduzido; depois de salvar, a query da grade do card é invalidada; PI com Σ cores ≠ quantidade total avisa antes de salvar (mesmo aviso do PA).
- [ ] **Passo 2–4 — falhar, implementar, passar; build e `tsc`.**
- [ ] **Passo 5 — commit** (`feat(e2-grade): produto so leitura com OC, sem Aplicar ao modelo`).

---

### Task 12: Telas da OC (Produto Acabado e Importado) e aviso na Explosão

**Arquivos:** modificar `src/components/oc-p-acabado/OcPaItem.tsx`, `GradeDestrinchada.tsx`, `itens.ts`; `src/components/oc-p-importado/OcImpItem.tsx`, `itens.ts`; `src/lib/oc-multi-itens.ts`; `src/components/producao/explosao/ExplosaoDetail.tsx`; testes novos `tests/unit/grade-comprado-oc-render.test.ts`, `tests/unit/grade-comprado-explosao-render.test.ts`.

- [ ] **Passo 1 — testes que falham:** pedida de uma cor fora da proporção do item → cor marcada, sugestão com "Usar sugestão", Salvar bloqueado com "Verifique a proporção."; total por cor refaz a pedida pela proporção; item recebido não confere; item cujo card tem custo fechado mostra `TEXTO_OC_DIFERE_CUSTO_FECHADO` quando a pedida difere do produto; erros `grade_fora_proporcao` e `integracao_travado: variantes` traduzidos; depois de salvar a OC, as queries do produto e da grade do card são invalidadas; a mesclagem colaborativa da grade (`mergeGrade`) continua passando. **Explosão (P2):** comprado "Enviado para PCP", não recebido, com a planejada da Explosão ≠ grade do card (lida de `modelo_grades`; leitura com erro não vira "igual") → aviso `TEXTO_EXPLOSAO_DIFERE_CARD` e Salvar habilitado mesmo sem outra edição. A tela antecipa "isto muda a baixa?" por uma regra LOCAL sobre metragem, aviamento e insumo: a diferença de grade entra nessa regra, para a janela "Isto muda a baixa de estoque" abrir e o Confirmar mandar `_enviar: true` (sem isso o banco recusa `explosao_muda_baixa` e a pessoa fica em laço). O teste cobre "só a grade difere → janela → `_enviar: true`". Card interno e comprado sem diferença: tela igual.
- [ ] **Passo 2–4 — falhar, implementar, passar; build e `tsc`.**
- [ ] **Passo 5 — commit** (`feat(e2-grade): OC confere a proporcao e avisa custo fechado; Explosao avisa grade diferente`).

---

### Task 13: Regras e Manual

**Arquivos:** `docs/regras/produto-acabado-importado.md` (invariante 13 = mão dupla; tabela "quem manda"; escritores e classes), `oc-varios-produtos.md` (OC manda em quantidade e cores; custo fechado; reabrir), `lacrado.md` e `custo-preco-markup.md` (1 parágrafo cada: o espelho herda a trava), `explosao-cad-loss.md` (a planejada acompanha; P1: a real provisória acompanha; P2: a enviada só muda no Salvar confirmado da Explosão), `integracao-api.md` (valores mudam, formato não: sem aviso ao ERP), `deploys-e-volta.md` (ida `999710 → … → 999760 → acerto → SITE`; volta LIFO `SITE → [_e2_grade_acerto_desfazer() só se o dono mandar: mora na 760 e TEM de vir antes do 999760_down] → 999760_down → 999755_down → 999750_down → … → 999710_down`; os `_down` antigos que passam a recusar, da tabela de md5), `CLAUDE.md` da worktree (linha da invariante 13); Manual em `src/lib/manual/conteudo/criacao.ts` e `entrada-saida.ts`; teste `tests/unit/manual-e2-grade.test.ts` (molde `manual-e1-grade.test.ts`).

- [ ] **Passo 1 — teste do Manual que falha** (cita "Ajuste pela OC", "Verifique a proporção", não cita "Aplicar ao modelo").
- [ ] **Passo 2 — escrever regras e Manual; teste passa.**
- [ ] **Passo 3 — commit** (`docs(e2-grade): regras e Manual da grade em mao dupla`).

---

### Task 14: Passo 0 do kit

**Arquivos:** criar `supabase/consultas/e2_grade_passo0.sql` (só SELECT); anotar em `docs/regras/deploys-e-volta.md`.

- [ ] **Passo 1 — escrever a consulta,** uma linha por contagem, PA e PI: card ≠ produto; OC ≠ produto (quantidade e cor); com/sem OC; itens recebidos; lacrados; custo fechado (com e sem OC aberta); `enviado_cad` sem recebimento, com "real" = planejada e com CQ confirmado; comprado "Enviado para PCP" (`cad.enviado_corte`) sem recebimento (P2); Σ cores ≠ `qtd_total`; distribuição em uso; itens de OC fora da proporção; linhas de card fora da proporção do produto; produto integrável/integrado com item de OC encomendado ou recebido, e quantos deles com cor ≠ produto; produto não-acessório sem proporção e com peças (com e sem card); vagas do Plan. Tecido ligadas a card comprado; md5 vivo de todas as funções da tabela de md5 (PARE se algum não for o ANTES).
- [ ] **Passo 2 — rodar na cópia local** e conferir com a Sondagem (29 / 0 / 0 / 78 / 85 / 1 / 1).
- [ ] **Passo 3 — commit** (`chore(e2-grade): consultas do Passo 0`).

---

## Menores adiados (revisão Opus, 26/dez)

- **M-4 — pré-checagem de cor (Integração/Lacrado) antes do "custo fechado" na OC:** muda o que a OC aceita com o custo fechado, que o dono decidiu na E-d3 ("a OC não deve influenciar, não necessariamente trancar a grade da OC"). O resultado do "Reabrir custo" em card lacrado ou integrado com cor trocada na OC é pergunta ao dono. Até lá o reabrir recusa inteiro, com o motivo de hoje.
- **M-6 — `_grade_comprado_travar` em `salvar_markups_produto_acabado`, `salvar_precos_fixo_produto_acabado`, `salvar_precos_fixo_produto_importado` e `integracao_salvar`:** são 4 funções a mais na cadeia de md5, nos harnesses e na volta, fora do tema da grade. Fica o resíduo já aceito nas Global Constraints (`40P01` raro, que a tela já traduz).
- **M-7 — o que acerta os pulados do acerto depois do "Reabrir":** o plano só garante que o acerto pode rodar de novo e que a lista vai ao dono (Tarefa 7). Acerto automático no Reabrir sem OC é regra nova: pergunta P-3 da revisão, aberta.
- **M-10 — "Planejada × Real" na Lista e no Exportar:** fica só o texto (Tarefa 10); pôr o bloco nas duas telas é mudança de layout. Confirmar com o dono se basta.

## Verificação final da frente

- [ ] Suíte da frente, um arquivo por vez: `tests/integration/e2-grade-*.test.ts` e os arquivos citados nas Tarefas 2–5.
- [ ] `npm run build`; `npx tsc --noEmit 2>&1 | grep TS2304` vazio; `npm run lint` nos arquivos tocados.
- [ ] Ciclo completo na cópia local: ida `999710 → 999760`, `_e2_grade_acerto_lista`, `rodar('sim')`, volta LIFO `999760_down → … → 999710_down` sem desfazer, ida de novo; e, à parte, `rodar('sim')` + `desfazer`.
