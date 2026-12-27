# Task 6 — Anti-drift dos escritores e concorrência (só testes) — STATUS: BLOCKED por orçamento (partes 1 e 2 FEITAS e commitadas; passe de harness NÃO iniciado)

Base 7ba64b0e. Nenhuma migration criada ou mudada; nenhum arquivo existente tocado (só 2 arquivos novos de teste). Nada ficou rodando em segundo plano (os vite que aparecem no `ps` são os do dono).

## Commits
- **1223697b** `test(e2-grade): anti-drift dos escritores da grade …` → `tests/integration/e2-grade-anti-drift.test.ts` (13 testes)
- **5cb41165** `test(e2-grade): corrida da grade …` → `tests/integration/e2-grade-corrida.test.ts` (30 testes)

## Testes
- `e2-grade-anti-drift`: 13/13. `e2-grade-corrida`: 30/30 (rodados 1 arquivo por vez com DATABASE_URL local). `npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio (antes de cada commit).
- Regressão dos 62 arquivos (`rodar3.sh`): NÃO rodada (só entraram 2 arquivos novos, nenhum existente foi editado; risco nulo para nomes que já existiam).

## Passo 1 — anti-drift (o que fixa)
- 4 listas fixas lidas do TEXTO VIVO (`pg_proc.prosrc`, regex de INSERT/UPDATE/DELETE/TRUNCATE/MERGE): `modelo_grades` (14), variantes do produto (9), `ocs_*_itens` (9), chamadores de `_e1_grade_gravar` (11). Função nova fora da lista → "escritor novo: classifique e chame o espelho"; função da lista que sumiu → falha também. Controle positivo: cria uma função fantasma na transação e o detector a enxerga.
- Classes: as 6 do plano + `espelho` (as próprias `_grade_comprado_*_para_*`), `motor` (`_e1_grade_gravar`), `delega`, `recusa` (`_aplicar_sim_no_modelo_core`), `so_valor`, `so_sem_card` (descritas no cabeçalho do arquivo). `espelha` exige o texto citar a função de espelho da direção; `delega` exige o texto citar o delegado (Receber → Salvar da OC) ou que só o espelhante chame (`_poda_variantes_cad`: só `_salvar_cad_completo_core` e `_e1_correcao_card`); `so_interno`/`recusa` exigem a guarda de origem no texto.
- Observação: os 3 núcleos do card (`_salvar_grade_revenda_core`, `_salvar_modelo_bom_core`, `_salvar_cad_completo_core`) e `fn_modelo_grade_fecha` NÃO escrevem `modelo_grades` direto (gravam por `_e1_grade_gravar`): entram só na lista dos chamadores.
- `_aplicar_produto_ao_modelo_core` (aposentado, só o RAISE) e `_grade_comprado_origem_trava` + `trg_aac_e2_origem_oc` (sistema) estão fixados fora das listas de escritores (não gravam nenhum alvo; o gatilho: BEFORE UPDATE OF origem, FOR EACH ROW, WHEN origem muda, habilitado).
- `modelos.origem`: escritores = exatamente `_editar_cards_em_massa_core` (SET dinâmico) e `salvar_card_planejamento`; nenhuma função desliga gatilho/`session_replication_role` exceto `_wipe_tenant_core`.
- `_aplicar_plan_tecido_grade_core`: dado = 0 vagas (`plan_tecido_slots`) ligadas a card revenda/importado; se aparecer, o teste falha pedindo a guarda.
- Privilégio: `authenticated`, `anon`, `public` sem INSERT/UPDATE/DELETE em `modelo_grades`, `cad_grades`, `produto_*_variantes`, `produtos_*`, `ocs_*_itens` (tabela) e sem INSERT/UPDATE por coluna, exceto UPDATE de `mix_id` e `modelo_id` em `produtos_*` (fixado de propósito: é o furo do achado abaixo).

## ACHADO DE BANCO (para a parte (b); NÃO consertei)
**F1 — desvio do gatilho `trg_aac_e2_origem_oc` por desligar o produto do card.** Reproduzido em PA e PI, dentro de transação revertida: SET ROLE authenticated com claims, em card com OC `encomendado`:
1. controle: `UPDATE modelos SET origem=<outra>` → recusa `origem_com_oc` (OK);
2. `UPDATE produtos_acabados|importados SET modelo_id = NULL` → passa (n=1);
3. `UPDATE modelos SET origem=<outra>` → passa (n=1; sem produto ligado o estado do card não é lido da OC);
4. `UPDATE produtos_… SET modelo_id = <card>` → passa (n=1). Resultado: card com OC encomendada termina com a origem trocada (revenda→interno, importado→interno) e o produto religado.
Passa com **super admin** e com usuário **comum que só tem a página `criacao_planejamento` com edição** (os triggers de página `fn_seg_pagina_produtos_*` aceitam `criacao_planejamento`; `authenticated` tem UPDATE de coluna em `modelo_id`/`mix_id`; RLS `tenant_update` é só da loja). O teste PINA o furo (4 testes: PA/PI × 2 usuários) com o rótulo "ACHADO ABERTO"; quando a parte (b) fechar, ele vai falhar e as asserções do passo 2–4 devem virar a recusa. Correção sugerida (não feita): gatilho BEFORE UPDATE OF modelo_id em `produtos_*` que recuse desligar/mudar o vínculo com OC/recebimento, ou o gatilho da origem olhar os itens da OC por `modelo_id` do produto histórico.

## Passo 2 — corrida (30 testes; modelo C-segura-o-advisory do `e2-grade-oc-corrida`, duas ordens, PA e PI quando a porta existe nas duas)
Cobertura (tabela também no cabeçalho do arquivo). NÃO dupliquei: OC×produto, OC×card, reabrir_custo×OC, receber×reabrir, reabrir_lacrado×OC (T4) e Salvar do card×`_voltar_cq_para_servico_core` (T3).
- A1 produto (muda grade) × Sheet do card (muda grade); A2 `receber_item_oc` × Salvar do produto; A3 `exportar_salvar_grades` × Salvar do produto do mesmo card (PA); A4 `salvar_produto_acabado_com_preco` × `salvar_grade_revenda` (PA); A5 `reabrir_custo` × Salvar do card (reabrir sempre passa); A6 `vincular_oc_*` × Salvar do produto (vincular sempre passa; OC avulsa). Todos: nenhum 40P01/55P03/57014, ao menos um passa; A1/A3/A4 conferem card = produto (total por cor) no fim.
- **A7 (M-3, resíduo aceito) — "Adicionar produto" da OC × "Fazer pedido" do mesmo produto, PA e PI, nas duas ordens:** o "Fazer pedido" GANHA em todas; o "Adicionar produto" PERDE com recusa de negócio `P0001 pedido_recusado: <produto>: ja_tem_oc`. **Nenhum 40P01 nesta cópia** (o "Fazer pedido" nem chega à trava do advisory do card). O teste aceita 40P01 (permitido) mas nunca 55P03/57014.
- **B1 literal (2 cards, `exportar` × Salvar do produto ALTO e depois o BAIXO na MESMA transação):** `exportar` PERDE com **40P01** (por construção: a inversão está nas duas chamadas de uma mesma transação do chamador; nenhuma ordem interna das RPCs evita isso); o Salvar dos produtos passa; cada card = seu produto no fim (sem grade pela metade). **B1b** (os dois Salvar dos produtos em transações SEPARADAS, 3 conexões): nenhum 40P01, todos passam, card = produto.
- C1/C2 (2 abas, `_rev_base` velho, PA e PI, as duas direções): a aba que salva primeiro commita; a segunda recebe `P0409`, nada dela grava, card = produto e ficou a grade da primeira aba.
- **NÃO COBERTO:** `salvar_grade_revenda` COM campos obrigatórios ligados × `salvar_produto_acabado`. Ligar obrigatórios é escrita COMMITADA na config da Loja Teste (compartilhada com os outros arquivos) e o portão de obrigatórios só lê campos (não pega trava); deixado de fora de propósito.
- Detalhes do harness: sessão que passa commita na hora (uma sessão que termina cedo não segura a trava da outra); `antes()` faz o teste dizer o motivo quando uma sessão termina sem esperar a trava; semente apagada no fim SEM engolir erro e com contagem de sobra. Exportar exige `variante_numero >= 1`: a semente do A3/B1 renumera as cores para 1 e 2 (como o teste da T3).

## Passe de harness (arquivos vermelhos por pino md5 antigo) — NÃO INICIADO (orçamento de ~60 chamadas acabou depois das partes 1 e 2)
Faltam, na ordem de prioridade do coordenador: `fechamento-reforco-comprado`, `fechamento-reforco-comprado-round3`, `fechamento-guarda-preco`; depois `e1-correcao`, `e1-plano-deriva-todos`, `e1-sobra-regra`, `e1-trava`; depois `seg-s2`, `mod-5-rev`, `custo-previsto-servidor`, `urg-a1-fila-grade`, `urg-r1b-enviar`. Passo seguinte: ler o log em `task-3-apoio/*.logs` (ou rodar um por vez), se o pino for de 710–750/99xxxx aplicar o padrão "ANTES ou DEPOIS" (`desfazE2SePreciso`, `MD5_7x0_DEPOIS`, `lossg-helpers`); outra causa → só registrar.

## Preocupações
1. F1 acima é achado de segurança/integridade real (usuário comum com a página do Planejamento troca a origem de card com OC); não bloqueia o código das Tasks 1–5, mas deve entrar no escopo da parte (b) antes do deploy.
2. Os testes do anti-drift leem o texto vivo da cópia local: dependem de 999710..999750 aplicadas (como os demais da frente); o `confere` usa regex sobre `prosrc`, então um comentário que cite `INSERT INTO modelo_grades` viraria "escritor novo" (falha barulhenta, não silenciosa).
3. A7 e B1 imprimem o resultado com `console.info` (`[E2 T6 …]`) — para ver: `vitest run … --reporter=verbose --silent=false`.
4. Não pedi revisão nem despachei agentes (regra da tarefa).
