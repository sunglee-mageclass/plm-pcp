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

---

# Correção F1 (migration 20261231999755 `e2_grade_vinculo_oc`) — STATUS: NEEDS_CONTEXT (parei na sondagem, como o brief manda; NENHUMA migration, NENHUM arquivo de código/teste/gerador tocado; só este texto)

Base 26c61f92. Cópia local 54422 conferida depois: nada mudou (as 4 provas abaixo rodaram em transação com ROLLBACK; `trg_aac_e2_vinculo_oc` não existe).

## Por que parei (condição de parada do brief, passo 1)
Existe caminho LEGÍTIMO que muda `modelo_id` de produto QUE TEM item de OC: **"Criar card em Planejamento"** (null → card NOVO).
- Banco: `criar_card_produto_acabado/_importado` → `_criar_card_produto_{acabado,importado}_core` fazem `UPDATE produtos_* SET modelo_id = <card novo>` e **não olham OC** (só recusam produto que já tem card e produto `reprovado`).
- Tela: `src/components/produto-acabado/ProdutoCard.tsx:586` — o botão só desabilita com `somenteLeitura || modelo_id || criandoCard || conflitoPendente`; **`temOc` não desabilita** (o "Limpar" na linha 611 desabilita por `temOc`, o "Criar card" não).
- Dado: na cópia local há **2 PA e 1 PI sem card COM item `encomendado`** (PA `2ec2c29a…` JAQUETA ANNE, PA `020b2d5c…` CONJUNTO SAIA E BLUSA KD2012, PI `a961ddd1…`). `ocs_*_itens` aceita produto sem card (a Task 4 trata `modelo_id IS NULL` de propósito).
- **Prova (txn revertida, super admin da loja):** `criar_card_produto_acabado('2ec2c29a…')` → OK, card criado; `criar_card_produto_importado('a961ddd1…')` → OK, card criado. O gatilho literal do ruling T6-f1 (`OLD.modelo_id IS DISTINCT FROM NEW.modelo_id` + item de OC → recusa) passaria a **recusar esses dois botões** para produto já pedido.

## Os 3 pontos que precisam de decisão (uma vez só)
**D1 — null → card com OC (o "Criar card").**
- A) Ruling literal: recusa também null → card com OC. Custo: quebra "Criar card" de PA e PI para produto já pedido (3 casos na cópia; produção não medida); a tela não traduz `vinculo_com_oc`; para manter o botão seria preciso mexer nos 2 `_criar_card_*_core` (md5 fixado em vários testes).
- B) Recusa só quando `OLD.modelo_id IS NOT NULL` (desligar ou trocar de card). **Fecha o F1 inteiro** (o passo 2 do desvio, desligar o produto, nunca passa; os passos 3 e 4 ficam inalcançáveis) e não toca em "Criar card". Resíduo, medido: **UPDATE direto de null → card com OC passa e liga o produto a qualquer card da loja**, até a um card `interno` sem produto (prova C4: 1 linha, origem do card seguiu `interno`) — nenhum gatilho confere a origem do card (`enforce_produto_acabado_modelo_tenant` só confere a loja). Isso já é assim hoje; o ruling A fecharia, B não.
- **Recomendo B** (fecha o furo que o F1 mostrou sem quebrar um botão que funciona); o resíduo vira item de fila (opcional: recusar null → card com OC quando a origem do card não casa com a família do produto, `revenda`↔PA, `importado`↔PI).

**D2 — excluir card cujo produto tem OC (FK `ON DELETE SET NULL`).** Hoje **passa** (prova C3, txn revertida: `DELETE FROM modelos` como super admin, 1 linha, produto fica com `modelo_id = NULL`). Nenhum gatilho de DELETE em `modelos` olha OC (só lacrado, integração, página); a tela faz `supabase.from("modelos").delete()` direto (`PlanejamentoDetail.tsx:1660`) e `otb_excluir_colecao` apaga cards. O SET NULL do FK é um UPDATE comum e **dispararia** o gatilho novo. Como o brief proíbe bloquear sem ruling: o gatilho vai **pular** quando o card antigo já não existe (`NEW.modelo_id IS NULL AND NOT EXISTS (SELECT 1 FROM modelos WHERE id = OLD.modelo_id)`; a ação do FK roda depois do DELETE, com a linha já apagada; quem desliga na mão o card existe, então não escapa). **Preciso só de um "ok, não bloquear"** — e fica registrado como achado: excluir card com OC deixa o pedido sem card (depois dá para "Criar card" de novo). Se quiser bloquear a exclusão, é decisão separada.

**D3 — que estado trava: "item de OC" ou o mesmo estado da trava de origem?** O ruling diz "item de OC (encomendado ou recebido)" — status do CHECK: só `encomendado` e `recebido`. Mas a trava de origem (`_grade_comprado_origem_trava`) recusa `estado_card <> 'livre'`, e `_grade_comprado_dono(fam, produto)->>'estado'` dá `real` também com **CQ confirmado SEM item de OC** (T3-n1). Com a condição só "tem item de OC", produto em `real` por CQ continua com o desvio aberto (desligar → trocar a origem → religar). **Recomendo** usar `_grade_comprado_dono(fam, OLD.id) ->> 'estado' <> 'livre'` (mesma definição da trava de origem; 1 função só, `fam` pelo `TG_TABLE_NAME`). Não contei quantos produtos da cópia estão em `real` sem OC.

## O que já está levantado (para a próxima despacho não refazer)
- **Escritores de `produtos_*.modelo_id` por UPDATE** (varredura do `prosrc` de TODAS as funções de `public`, inclusive as com EXECUTE/dinâmico; nenhuma função de gatilho escreve): `_criar_card_produto_acabado_core`, `_criar_card_produto_importado_core` (null → card novo; ver D1); `_replicar_produtos_acabados_core`, `_replicar_produtos_importados_core` (produto RECÉM-INSERIDO, sem OC: passam); `src/`: só `useRevendaPlanejamento.ts:153`, `usePlanejamentoSave.ts:941/1013` (produto novo, null → card, sem OC); `catalogo.ts:319/329` só lê. `_limpar_produto_*_core` não escreve `modelo_id` (recusa produto com card). Importar/Duplicar/Replicar: só inserem produto novo. FK `ON DELETE SET NULL` (`produtos_*_modelo_id_fkey`): ver D2.
- **Apagar o produto não fura:** `ocs_*_itens.produto_*_id` é FK sem ON DELETE (recusa); `ocs_p_acabado/ocs_importado.produto_*_id` é SET NULL (cabeçalho). `authenticated` só tem UPDATE por COLUNA em `modelo_id` e `mix_id`; sem INSERT/DELETE em `produtos_*`.
- **Posição do gatilho** (BEFORE UPDATE em ordem alfabética): `trg_aaa_seg_pagina` → `trg_aab_lacrado_produto` → **`trg_aac_e2_vinculo_oc` (novo)** → `trg_colab_rev_*` → `trg_pa_*/trg_pi_*` (cat_material, modelo_tenant, tamanho_tipo, unique_modelo) → `trg_zz_integracao_trava`. Entre `aab` e `colab`, mesma família do `trg_aac_e2_origem_oc` (em `modelos`): permissão de página primeiro, **o Lacrado vence quando os dois valem** (mantém o código `lacrado_*`), o nosso é rede de baixo e não duplica o Lacrado. SQLSTATE: **P0001** (igual a `origem_com_oc`), mensagem `vinculo_com_oc`.
- **Gerador `gerar-e2.mjs` não está pronto para a 755** (1º alvo com `redef` VAZIO e 2 gatilhos em 2 tabelas): `redefVals`, `aclSql` e o bloco `_down` montam `(VALUES\n) AS t(...)` com lista vazia → SQL inválido nos blocos `guarda`, `pos` e `down`; o texto "0 funcoes REDEFINIDAS"; `ALVOS` (linha ~487) precisa da entrada 755 e a mensagem de "alvo desconhecido". A 750 já tem `novas: []`, mas ainda tem 1 redef; a 755 é o inverso (`novas: [_grade_comprado_vinculo_trava]`, `redef: []`, `gatilhos: [2]`). Reservar orçamento para ajustar o gerador e **provar que 720–750 seguem regerando byte a byte**.
- Plano de testes (conforme brief, com B+D2+D3): os 4 "ACHADO ABERTO" viram recusa (PA/PI × super admin e usuário só-Planejamento); null → card SEM OC passa; **"Criar card" com OC passa** (se D1 = B); desligar produto SEM OC passa; excluir card com OC passa (D2); Lacrado mantém o próprio código; ciclo `_down`/`_down_drop` LIFO após a 750 + md5/ACL; harness (`desfazE2SePreciso`, `lacrado-helpers`, `obrig-helpers`, `lossg-helpers`, `e2-grade-helpers`) desfaz a 755 primeiro; regressão dos 62 × `task-5-apoio/pos750.txt`.

## Testado / NÃO testado
Testado: as 4 provas C1–C4 em transação revertida (criar card PA e PI com OC; excluir card com OC; ligar produto com OC a card interno) e varredura estática das funções/telas. NÃO feito: migration, gerador, testes, harness, regressão dos 62, build/tsc (nada foi alterado). Nada ficou rodando em segundo plano.

---

# Correção F1 — construção (migration 20261231999755 `e2_grade_vinculo_oc`) — STATUS: DONE_WITH_CONCERNS (ruling T6-f1b aplicado; revisão Opus ainda não despachada)

Base 178ac262. Commit **d50a00bb** `fix(e2-grade): vinculo produto-card travado com OC (999755)` (gerador + alvo-755 + migration + `_down` + `_down_drop` + md5/depois + 4 helpers + anti-drift). Nada ficou rodando em segundo plano.

## O que foi feito
- **Gerador `gerar-e2.mjs`**: novo `TEM_REDEF`; com `redef` vazio não monta nenhum `VALUES` vazio (guarda e `pos` da ida, guarda/recriação/`pos` do `_down`, foto da ACL); cabeçalhos tratam "nenhuma funcao REDEFINIDA", "1 funcao interna NOVA", nome de gatilho repetido (2 tabelas) listado uma vez; `ALVOS["755"]` + mensagem de alvo desconhecido (720, 730, 740, 750 ou 755). **PROVA 720/730/740/750 byte a byte**: `shasum` de todo `mig/` (alvos, `md5-7x0.txt`, `antes-*`, `depois-*`) + as 5 migrations + todos os `_down`/`_down_drop` 710–750 antes de editar e depois de TODAS as edições (regerei os 4 alvos duas vezes): única diferença = `gerar-e2.mjs` e os arquivos novos do 755. Linha de base antes de editar (gerador intacto regerando 720–750) também deu idêntica.
- **`alvo-755.mjs`**: `novas: [_grade_comprado_vinculo_trava()]`, `redef: []`, `trocas: {}`, `deps720: []` (só a base: chama `_grade_comprado_dono`), `tag: e2g99755` (distinta da 750: `e2g9975`), 2 gatilhos `trg_aac_e2_vinculo_oc` (tgtype 19) `BEFORE UPDATE OF modelo_id ... FOR EACH ROW WHEN (OLD.modelo_id IS NOT NULL AND OLD.modelo_id IS DISTINCT FROM NEW.modelo_id)`.
- **Função** (DEFINER, `search_path=public`, EXECUTE revogado de PUBLIC/anon/authenticated, sem trava dentro, ASCII, sem citar função/tabela que não usa): (1) `OLD.modelo_id` nulo ou igual → passa (repete o WHEN); (2) `NEW.modelo_id` nulo e o card antigo já não existe (FK `ON DELETE SET NULL` depois do DELETE) → passa (D2); (3) família por `TG_TABLE_NAME`; (4) `_grade_comprado_dono(fam, OLD.id) ->> 'estado' IS DISTINCT FROM 'livre'` → `RAISE 'vinculo_com_oc'` **P0001** (mesmo SQLSTATE de `origem_com_oc`; `IS DISTINCT FROM` = falha fechada se vier nulo).
- **Posição dos gatilhos** (conferida na cópia): `trg_aaa_seg_pagina` → `trg_aab_lacrado_produto` → **`trg_aac_e2_vinculo_oc`** → `trg_colab_rev_*` → `trg_pa_*/trg_pi_*` → `trg_zz_integracao_trava`. O Lacrado vence quando os dois valem (devolve `lacrado_grade_travada` 42501; testado). Página (`aaa`) roda antes de ambos.
- Migration aplicada na cópia local 54422 (2× idempotente; EXECUTE só postgres/service_role como as outras internas). Ciclo ida → `_down` (gatilhos apagados, função inerte, md5 igual) → `_down_drop` sem GUC recusa → com GUC apaga a função → ida de novo (md5 e ACL iguais) provado em teste.
- **Harness (LIFO, 755 sai primeiro)**: `e2-grade-helpers.ts` (`E2_ARQ`, `E2_CADEIA_DESFAZER["999750"]=["999755"]`, `E2_SENTINELA`, `vinculoOcNoAr`, `desfazE2_755SePreciso` chamada no começo de `desfazE2_750SePreciso`, `MD5_755`/`SIG_755`); `lacrado-helpers.ts` (`desfazE2_740DoLacradoSePreciso` desfaz a 755 antes da 750); `obrig-helpers.ts` (entrada `999755` com `vivaSql` = gatilho existe, depois da 750 na fila). **`lossg-helpers.ts` NÃO alterado de propósito**: o registro dele vive de md5 de função REDEFINIDA (entrada com `MD5: {}` ficaria "viva" para sempre) e a 755 não redefine nada que a cadeia do loss pine; o `_down_drop` da 710 (que enxerga o `_grade_comprado_dono` citado pela função nova) é atendido por `desfazSucessorasE2` (e2-grade-helpers).

## Testes (`e2-grade-anti-drift.test.ts`, 13 → 24)
Os 4 "ACHADO ABERTO" viraram a recusa. Novos (PA e PI): recusa `P0001 vinculo_com_oc` com `n=0` para super admin e usuário só-Planejamento ao desligar e ao TROCAR de card (A→B); trocar a origem segue `origem_com_oc`; pedido RECEBIDO recusa; produto em `real` por CQ confirmado SEM item de OC recusa (a semente prova `estado=real` e `item_id` nulo antes); PASSA: desligar sem OC, nulo→card sem OC e com OC (UPDATE direto como `authenticated`), excluir o card com OC (produto fica sem card e continua existindo — D2), `criar_card_produto_acabado/_importado` em produto com item de OC; Lacrado mantém o código dele; **controle negativo** (`_down` na txn → o mesmo desligar passa; ida de novo → volta a recusa); estrutura (ordem dos gatilhos, DEFINER/search_path, md5 pinado, EXECUTE fechado, função sem escrita nos alvos do anti-drift) + ciclo. O teste "aposentado e sistema" também pina a função e os 2 gatilhos.

## Verificação
- `e2-grade-anti-drift` 24/24 (um arquivo por vez, caminho literal); `npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio (antes do commit).
- Regressão `rodar3.sh` (62 da `lista.txt` + `e2-grade-corrida`, `e2-grade-oc`, `lacrado-trava`, `lacrado-corrida`; saída em `task-6-apoio/pos755.txt`): **0 nomes novos falhando** contra `task-5-apoio/pos750.txt`; 1 nome a menos (obrig-regua passou 36/36; era o deadlock transitório já relatado). e2-grade-corrida 30/30, e2-grade-oc 82/82, lacrado-corrida 5/5, e2-grade-base 15/15. `lacrado-trava` 28/29 e `loss-geral` 24/26 falham com os MESMOS nomes do baseline (pré-existentes, não são da 755).

## Preocupações
1. **Resíduo (já registrado no ruling T6-f1b, carry → parte (b))**: UPDATE direto nulo → card de produto com OC passa e liga o produto a QUALQUER card da loja (até a um `interno`); nenhum gatilho confere a origem do card. Fechar = revogar `UPDATE(modelo_id)` de `authenticated` e trocar os 3 pontos de `src/` por RPC.
2. Excluir card com OC deixa o pedido sem card (comportamento de hoje, D2): perguntar ao dono na parte (b).
3. `lossg-helpers` sem entrada da 755 (ver acima) — se o revisor preferir o registro simétrico, precisa de um `viva` próprio, não de `MD5 {}`.
4. Gatilho `BEFORE UPDATE OF modelo_id` pega a trava SHARE ROW EXCLUSIVE de `produtos_acabados`/`produtos_importados` por milissegundos na ida (lock_timeout 1500 ms; repetir se der 55P03); no `_down` dos testes o `DROP TRIGGER` segura a tabela até o fim da transação do teste — nenhum 55P03/40P01 novo apareceu na regressão.
5. Passo 0 do deploy: contar produtos com OC sem card (a cópia tem 2 PA + 1 PI) e produtos em `real` sem OC.
6. Revisão Opus (migration, banco) ainda não feita; o passe de harness (arquivos vermelhos por pino md5 antigo) segue pendente para agente separado.

## Adendo (conferência pós-commit; corrige e completa o texto acima)
- **Correções do texto**: foram **3 helpers** alterados (`e2-grade-helpers`, `lacrado-helpers`, `obrig-helpers`), não 4; o `shasum` de 720–750 cobriu **4 migrations** (720, 730, 740, 750) + `_down`/`_down_drop` 710–750; o `lossg-helpers` NÃO foi tocado (desvio do passo 4 do brief, justificado acima: a 755 não redefine função que o registro do loss pine). O cabeçalho do anti-drift dizia "NUNCA aplica migration": agora cita a exceção (controle negativo e ciclo da 755, dentro da txn revertida).
- **Arquivos da frente que a 1ª regressão não cobria** (`task-6-apoio/pos755b.txt`, 17 arquivos achados por busca de `SET modelo_id|modelo_id = NULL|desfazE2|E2_ARQ|9997x0` menos os já rodados): `e2-grade-aplicar-aposentado` 8/8, `e2-grade-card-produto` 39 + 1 skipped, `e2-grade-card-produto-corrida` 2/2, `e2-grade-oc-corrida` 21/21, `produto-acabado-hardening` 14/14, `obrig-trava-direta` 98/98, `obrig-preco-produto-acabado` 28/28, `integracao-4-trava` 20 (+4 skipped), `integracao-5-salvar` 23 (+17 skipped), `card-nasce-desenvolvimento` 8/8, `direcionamento-plano-comprado` 7/7, `tamanho-em-cards` 19 (+4 skipped) — todos verdes. **Vermelhos, nenhum por causa da 755** (nenhum log cita `vinculo_com_oc`/`e2g99755`; 0 ocorrências de 55P03/40P01): `lacrado-pedido` 32/32, `lacrado-excluir-comprado` 19/19 e `lacrado-rpcs` 3 falhas (todos `lacrado500_dep: _exportar_produtos_core com texto desconhecido`/pino antigo de outra frente — já documentado no task-4/task-5-report; `lacrado-rpcs` = as mesmas 3 da T5); `sku-automatico` 24 (`codigo_sku_duplicado: AM | Amarelo`, dado da cópia) e `espelho-ref-ao-vincular` 3 (`a 20261024210000 nao esta aplicada`): sem baseline em `pos750` (não estavam na lista); a causa lida no log não toca produto/modelo_id. 55P03/40P01 em `pos755.txt.logs` = 2 e `pos750.txt.logs` = 2 (iguais).
- **Variante do F1 pelo resíduo aceito (SÓ LIDA, NÃO PROVADA)**: `_grade_comprado_produto_do_card` devolve `ORDER BY familia, produto_id` ('pa' antes de 'pi') e os chamadores usam `LIMIT 1`; o `trg_pa_unique_modelo`/`trg_pi_unique_modelo` só garante 1 produto por card DENTRO de cada tabela. Logo um PA livre ligado (nulo → card, que passa) a um card cujo produto PI tem OC faria o estado do card ler o PA ('livre') e a troca de origem do card passaria. É o mesmo furo do resíduo nulo → card (concern 1): o conserto da parte (b) (revogar `UPDATE(modelo_id)` ou conferir família/origem) fecha os dois. Fora do ruling; reporto ao coordenador.
- **Carries que faltam**: tradução de `vinculo_com_oc` em `erro-mensagem.ts` (a tela mostra erro cru); `docs/regras` (`lacrado.md`/`produto-acabado-importado.md`/`seguranca.md`/`deploys-e-volta.md`) e o Manual na Task 13; ordem do kit: ida 755 depois da 750; volta `_down` da 755 ANTES do `_down` da 750 e o `_down_drop` da 755 ANTES do da 710 (a função inerte cita `_grade_comprado_dono`); **a cópia local já está com a 755 aplicada, então a prévia 5190 enxerga o gatilho** (produto que já tem card com pedido não desliga mais pelo UPDATE direto; o fluxo normal da tela não faz isso). Leitura de `REGRAS.md`/`seguranca.md`/`deploys-e-volta.md`/`lacrado.md`: só por grep dirigido (LIFO, `_down_drop`, gatilho); nada encontrado que o commit descumpra, mas não li os 4 por inteiro.

---

# Correção F1c — construção (emenda da 999755: um card tem no máximo UM produto, PA ou PI; gatilho `trg_aac_e2_card_um_produto`) — STATUS: DONE_WITH_CONCERNS (construção, testes e regressão feitos; revisão Opus ainda não despachada)

Base e48fd0b4. Escrito na ordem: prova do item 3 → construção → testes → regressão.

## Prova do item 3 (feita ANTES de construir; leitura estática + varredura do texto vivo da cópia 54422)
**Nenhum caminho que o produto SUPORTA liga PA e PI ao mesmo card. Há 1 caminho de borda que o próprio código chama de buraco do invariante 13 (concern 1 abaixo); não o tratei como "legítimo".**
- Escritores de `produtos_*.modelo_id` no banco (regex de INSERT com `modelo_id` na lista de colunas e de UPDATE ... SET modelo_id em TODAS as funções de `public`, inclusive EXECUTE/format e jsonb_populate_record):
  - `_criar_card_produto_acabado_core` / `_criar_card_produto_importado_core`: `insert into modelos ... returning id into v_modelo_id` e logo `update produtos_* set modelo_id = v_modelo_id` → card NOVO criado na própria função: por construção sem outro produto.
  - `_replicar_produtos_acabados_core` / `_importados_core`: `insert into produtos_* (..., modelo_id, ...) values (_tenant, null, ...)` e depois `update ... set modelo_id = v_novo_modelo` (modelo recém-inserido): idem.
  - `_mural_decidir_troca_core`, `fn_modelo_espelho_categoria`, `fn_modelo_espelho_nome_ref`, `fn_preco_comprado_por_insumo`: só `WHERE modelo_id =`, nunca `SET modelo_id`. `_armario_salvar_core` (jsonb_to_recordset): grava `armario_itens`, não produto. `_relatorio_executar_core`/`fn_integracao_trava_variantes` (dinâmico): só leitura/gatilho de variantes.
  - `salvar_produto_*`/`importar_produto_linha`/duplicar/importar: nenhum grava `modelo_id` do produto. `authenticated` não tem INSERT em `produtos_*`.
- `src/`: não há `.insert/.upsert` em `produtos_*`. Os 3 únicos `.update({ modelo_id })`: `usePlanejamentoSave.ts:941` (PA recém-criado → card salvo, só se `existente` e `outroImp` forem nulos), `:1013` (PI recém-criado, só se `existenteImp` e `outroPa` nulos e `paOn`) e `useRevendaPlanejamento.ts:153` (botão manual "Criar produto acabado": produto novo → card). `ProdutoCard.tsx:449` e `ProdutoAcabadoSheet`: só `criar_card_produto_*` (RPC, card novo).
- Escolha de família no cliente: `comprado.ts:motivoTrocaOrigem` barra Importado→Revenda com PI vinculado e Revenda→Importado com PA vinculado ("NUNCA dois espelhos (invariante #13)"); `usePlanejamentoSave.ts:895-915` e `:960-985` conferem a OUTRA família antes de criar.
- Dado: cópia local com 0 cards com PA e PI (a regra não derruba nada existente; o gatilho só dispara quando `modelo_id` é gravado/mudado).
- **Concern 1 (borda, com prova de leitura; NÃO executei no navegador):** (a) `usePlanejamentoSave.ts:903-911` (auto-criar PA do card revenda) só olha o PI com `if (!existente && piOn)` ("resíduo R14" no próprio comentário); (b) `useRevendaPlanejamento.ts:125-155` (botão manual "Criar produto acabado") nunca olha a outra família; (c) `comprado.ts` deixa Interno→Revenda passar com `importado === null` (módulo PI desligado). Cadeia: card importado com PI → Interno (sem OC, permitido) → módulo PI desligado na loja → Interno→Revenda → Salvar cria PA e liga ao mesmo card = PA+PI. É o buraco que o ruling T6-f1c fecha (invariante 13), não fluxo suportado → sigo, sem NEEDS_CONTEXT. Efeito novo com a regra: a RPC do produto passa, o `UPDATE ... modelo_id` recusa `card_ja_tem_produto` (best-effort do Salvar engole, `console.error`), o PA fica SEM card (rascunho, o botão "Criar card" cria outro card) e o botão manual mostra o erro cru (tradução em `erro-mensagem.ts` = carry da Task 8, junto de `vinculo_com_oc`).

## O que foi feito (commits `afbddc74` migration/gerador/pinos e `43fba2ac` testes novos)
- **Gerador**: só `alvo-755.mjs` mudou (o `gerar-e2.mjs` não precisou de edição). Alvo 755 agora tem 2 funções novas (`_grade_comprado_vinculo_trava`, `_grade_comprado_um_produto_trava`) e 4 gatilhos. **Prova byte a byte**: `shasum` de 85 arquivos (todo `mig/` menos os do 755 + as migrations e todos os `_down`/`_down_drop` 710–750) antes e depois de regerar 720/730/740/750 → `diff` vazio (`task-6-apoio` não guarda; saída lida no console: "710-750 BYTE A BYTE IGUAIS (85 arquivos)").
- **Função nova `_grade_comprado_um_produto_trava()`** (DEFINER, `search_path=public`, EXECUTE revogado de PUBLIC/anon/authenticated, ASCII, sem citar função da base — senão bloquearia o `_down_drop` da 710): `NEW.modelo_id` nulo → passa; UPDATE sem mudança → passa (conferido dentro da função por `TG_OP`, porque o `WHEN` de gatilho com INSERT não pode citar `OLD`); card que não é da loja do produto (ou inexistente) → devolve sem ler nem travar (sem oráculo entre lojas; o gatilho de loja do produto e a FK recusam em seguida); trava consultiva `pg_advisory_xact_lock(hashtext('cad:modelo_id:' || card))` — a MESMA expressão de `_grade_comprado_travar` (não chamei `_grade_comprado_travar_card`: ela não trava card interno e trava linhas); só então lê a OUTRA tabela (`EXISTS`, instrução separada, função VOLATILE: o 2º enxerga o commit do 1º) → `RAISE card_ja_tem_produto` P0001.
- **Gatilhos** `trg_aac_e2_card_um_produto` em `produtos_acabados` e `produtos_importados`: `BEFORE INSERT OR UPDATE OF modelo_id ... FOR EACH ROW WHEN (NEW.modelo_id IS NOT NULL)`, `tgtype` 23. Posição (conferida): `trg_aaa_seg_pagina` < `trg_aab_lacrado_produto` (o Lacrado vence) < **`trg_aac_e2_card_um_produto`** < `trg_aac_e2_vinculo_oc` < `trg_colab_rev_*` < `trg_p[ai]_*` < `trg_zz_integracao_trava`; no INSERT o `set_tenant_id_trg` roda antes (tenant já posto).
- **Ordem de travas e deadlock (cabeçalho da migration)**: ordem única da frente = consultiva do card → consultiva do CAD → linha do card → linha do produto. No UPDATE direto a linha do produto já está travada antes do BEFORE; logo o gatilho novo é linha do produto → consultiva do card. Não cria deadlock nos caminhos das RPCs: os criadores (criar card do produto, replicar) ligam a card NOVO que só eles conhecem; os Salvar travam só produto que JÁ está no card (nesse caso o gatilho retorna antes de travar, o card não muda). Ciclo de 2 partes exigiria uma RPC querendo a linha de um produto ainda NÃO ligado ao card que ela trava; ciclo com uma 3ª transação vira 40P01 de UMA delas e nunca grava errado.
- **M-2**: o comentário da `_grade_comprado_vinculo_trava` e o cabeçalho deixaram de dizer "por nenhum caminho"/"QUALQUER escritor": agora "por UPDATE desta coluna (qualquer papel, qualquer chamador)" e "NAO cobre nulo → card nem a exclusão do card". md5 novo: `_grade_comprado_vinculo_trava` `b52bda42…` (era `eaf15699…`: 0 pinos vivos restantes no repo), `_grade_comprado_um_produto_trava` `b5ea3c39…`. Pinos em `e2-grade-helpers.ts` (`MD5_755`, `MD5_755_UM`, `SIG_755_UM`).
- **Cópia local 54422**: antes de regerar rodei o `_down` e o `_down_drop` (com GUC) da 755 ANTIGA (o `_down_drop` novo/ida nova recusam contra o texto v1); depois apliquei a 755 nova 2× (idempotente). Estado final da cópia: 755 NOVA no ar (4 gatilhos, 2 funções).
- **Varredura dos `_down_drop`** (67 `prosrc ~` de `supabase/rollback/*.sql` + LIKE/position): a função nova não casa nenhum; só a `_grade_comprado_vinculo_trava` casa `_grade_comprado_` (a dependência já documentada, M-3).

## Testes novos (`e2-grade-anti-drift.test.ts` 24 → 37)
(a) variante I-1 exata (PI com OC + PA livre ligado ao card; e PA que já tem card A trocado para o card do PI), PA↔PI nas 2 direções × super admin e usuário só-Planejamento: 1º passo recusado `P0001 card_ja_tem_produto`, n=0, o produto segue como estava, estado do card segue `oc`, troca de origem segue `origem_com_oc` · (b) INSERT de PI no card que tem PA e o inverso recusa; na mesma tabela quem recusa é a unicidade dela (outro texto) · (c) PA no card X e PI no card Y passam; nulo → card sem produto da outra tabela; repetir o mesmo card · (d) desligar o PA (sem OC) e ligar o PI ao mesmo card passa; o PA não volta · (e) corrida PA×PI e PI×PA com 2 conexões reais e COMMIT real: a 2ª fica parada na trava consultiva do card (`pg_locks advisory NOT granted`, verificado), a 1ª commita, a 2ª recebe `P0001 card_ja_tem_produto` (nunca 40P01), 1 produto no card; semente apagada com contagem de sobra (0) · (f) controle negativo: com o `_down` a variante liga (e, com o PI com OC, a origem do card troca); com a ida de novo recusa · (g) estrutura/ACL/ordem (Lacrado < um_produto < vinculo_oc < colab_rev; no INSERT o set_tenant_id antes), md5 pinado das 2 funções, ciclo ida→`_down`→`_down_drop` (sem GUC recusa)→ida com md5/ACL das 2 funções iguais · e o "sem oráculo": card de OUTRA loja com produto da outra tabela não vira `card_ja_tem_produto`.
- **Observação do controle negativo**: o desvio de origem completo só existe quando o produto COM OC é o PI (a leitura `LIMIT 1` ordena `pa` antes de `pi`); com o PA com OC a troca de origem já continuava travada. É a explicação do "I-1 só no sentido PI".
- `e2-grade-anti-drift` 37/37; `npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio (antes do 2º commit).

## Regressão (`task-6-apoio/pos755c.txt`, `lista-f1c.txt` = os 81 arquivos de `pos755.txt` + `pos755b.txt`, 1 por vez, `rodar3.sh`)
- Comparada com a linha de base `pos755.txt`+`pos755b.txt` (a mesma regressão feita com a 755 antiga): **2 nomes NOVOS falharam e foram CORRIGIDOS (testes, não produto)**: `e2-grade-base` "travar (posse)" e `e2-grade-card-produto` "T3-r2". Os dois medem "quem trava o card" por `seguraAdvisory` e a SEMENTE (`criaProduto` liga o produto ao card) agora pega a trava consultiva do card pelo gatilho novo (é o desenho). Conserto: helper `semGatilhoUmProduto` (desliga o gatilho SÓ durante a semente, na txn do teste) em `e2-grade-helpers.ts`, usado nas 2 sementes. Reexecutados: `e2-grade-base` 15/15, `e2-grade-card-produto` 39 + 1 skipped, `e2-grade-anti-drift` 37/37.
- Fora esses 2, **0 nomes novos falhando**; mesmos vermelhos pré-existentes da linha de base (lacrado-pedido 32, lacrado-trava 1, lacrado-excluir-comprado, lacrado-rpcs 3, loss-geral*, sku-automatico, espelho-ref-ao-vincular — nenhum cita `card_ja_tem_produto`/`e2g99755`; `grep card_ja_tem_produto` nos logs = 0 arquivos: **nenhuma semente existente monta PA+PI no mesmo card**). 55P03/40P01: 1 arquivo, igual à linha de base.
- Verdes: `e2-grade-corrida` 30/30, `e2-grade-oc` 82/82, `e2-grade-oc-corrida` 21/21, `e2-grade-card-produto-corrida` 2/2, `e2-grade-produto-card` 34/34, `e2-grade-aplicar-aposentado` 8/8, `produto-acabado-hardening` 14/14.
- `npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio (antes do 2º commit e de novo depois do conserto das sementes).

## Preocupações
1. **Caminho de borda que o próprio código chama de buraco do invariante 13** (prova acima, concern 1): módulo PI desligado + Interno→Revenda de um card que já foi importado cria PA ligado ao card do PI. Com a regra, o Salvar/botão fica com PA órfão (sem card) e o botão manual mostra `card_ja_tem_produto` cru. Decisão do coordenador: tradução em `erro-mensagem.ts` (Task 8, junto de `vinculo_com_oc`) e, se quiser, conferir a outra família também no botão manual e no auto-criar com o módulo desligado.
2. Toda transação que liga um produto a um card segura a trava consultiva desse card até o commit (por desenho). Em `usePlanejamentoSave`/`criar card` isso é imediato; só um Salvar longo do mesmo card faria o `UPDATE modelo_id` esperar. Deadlock: ver cabeçalho (só ciclo com 3ª transação, vira 40P01 e nunca grava errado).
3. Passo 0 do kit (Task 14): contar cards com PA e PI ao mesmo tempo em produção (cópia: 0). Dado que já exista não é derrubado nem consertado pela regra; só impede novos.
4. Os 2 helpers de teste que desligam o gatilho (`semGatilhoUmProduto`) usam `ALTER TABLE ... DISABLE TRIGGER` (trava forte da tabela até o fim da txn do teste, como o `_down` dos outros testes). Só na cópia local.
5. A cópia local (e portanto a prévia 5190) já está com a 755 NOVA (4 gatilhos); um produto que já tinha card e tem pedido não desliga/troca e um card com PA não aceita PI (e o inverso) pelo UPDATE direto. O fluxo normal da tela não faz isso.
6. Revisão Opus (migration) da F1c ainda não feita. Sem nada rodando em segundo plano; 3 arquivos de teste existentes tocados só nas sementes/pinos (`e2-grade-base`, `e2-grade-card-produto`, `e2-grade-helpers`).

---

# Passe de harness (Task 6, executor de testes) — STATUS: DONE_WITH_CONCERNS (7 dos 12 voltam a RODAR e medir; 5 param em causa que não é pino E2/(a)/(c))

Base `5883d950`. Commits: `501e8083` (fechamento ×3) e `7002e1e3` (e1-helpers). Só teste/helper: nenhuma migration, nenhum código de produto. Regressão: `task-6-apoio/pos-harness.txt` (81 arquivos de `lista-f1c.txt`, 1 por vez, `rodar3.sh`) contra `pos755c.txt`: **0 nomes NOVOS falhando**. build OK, `tsc | grep TS2304` vazio antes dos commits. Registro antes/depois por arquivo: `task-6-apoio/h-pre.txt` (antes) e `pos-harness.txt` (depois).

## Por arquivo (antes → depois)
- `fechamento-reforco-comprado-round3` 11 falhas → **11/11 verde**. Causa: o teste reaplica a 130000 DENTRO da txn, mas ela já está viva na cópia (guarda md5 do "antes" das 5 funções) → vermelho desde antes da E2 (baseline3). Conserto: ANTES ou DEPOIS (só aplica se `_preco_comprado_fechado_barra` não existe; mede o texto vivo, E2 incluída). 2 casos ainda pediam semente nova pela regra da 999720 (`A soma das variantes (10) difere da quantidade total (0)`: o `dados` agora leva `qtd_total:10`; asserção intacta, 42501 continua).
- `fechamento-reforco-comprado` 15 falhas → **13/15**. Mesmo conserto + semente do produto acabado com 1 cor (ordem 0) e `grade_proporcao {"38":1}` (regra da 999730: `grade_cor_sem_variante`/`grade_fora_proporcao`; sem isso o caso "CUSTO fechado × salvar_grade_revenda" não media). Esse caso agora MEDE e passa com a E2 viva. **2 falhas por comportamento, NÃO são da E2** (falham igual com a cadeia E2 desfeita, testei): `salvar_markups_produto_acabado REENVIANDO o MESMO markup…` e `…canal fechado SEM mudança nenhuma… passa` recebem `42501 preco_fechado` (o teste espera passar). Achado: o mesmo markup reenviado com canal fechado hoje é barrado; alguma migration posterior à 130000 mudou isso. Parei nesse arquivo.
- `fechamento-guarda-preco` 23 falhas → **21/23**. Causa 1 (E2): `_salvar_produto_importado_core` = `bed58cba` (MD5_720_DEPOIS) → `desfazE2SePreciso` no início do `aplica`. Causa 2 (outra frente): por baixo da 720 o texto é `cdab2753` = DEPOIS da `20261223100000_dist_pa_pi`, não o `4cd3774d` da 150000 → aceito como sucessor (const `SALVA_IMP_DIST`, também no pino do E2 "formato"). Causa 3: `_down` da LOSS 450000/440000 para com dado da cópia → confirmação de sessão `app.confirmo_baixa_voltar_450000/440000='sim'` (na txn desfeita) em volta de `voltaLossgSePreciso`. **2 restantes (E4, E5)**: precisam do `_down` da 150000, cuja guarda exige `4cd3774d`, e o vivo é `cdab2753` (dist_pa_pi por cima) → seria preciso voltar a dist_pa_pi antes (LIFO); E5 ainda tem o mesmo `lossg450_down` num caminho que não passa pelo `estadoAntes`. Outra frente: não consertei.
- `e1-correcao` 35 → **26/35**, `e1-plano-deriva-todos` 15 → **14/15**, `e1-sobra-regra` 102 → **95/102**, `e1-trava` 23 → **21/23**. Um conserto central em `e1-helpers.ts::voltaE1SePreciso`: antes do `997500_down` desfaz a cadeia E2 (`desfazE2SePreciso`: `importar_produto_linha` = `dcf34d60…` = 720 por cima da 997500) e antes do `430000_down` desfaz a LOSS por cima (`voltaLossgDepoisDe(c,"430000")` com a confirmação de sessão acima). Efeito colateral bom (mesmo conserto, outros arquivos): `e1-replicar-vaga-com-dados` 29 falhas → **30/30 verde**; `e1-derivar-plano` 32 → 4; `e1-gravar-grade` 26 → 4; `e1-proporcao-marca` 25 → 2; `e1-salvar-unico` 40 → 3; `e1-grade-regra` 3 → 2. Falhas que sobram (não pino E2): (1) `e1b4_down: salvar_plan_tecido_cards … md5 9e71aba7…` = a AUDITORIA 640000 por cima da 160000 (`e1-plano-deriva-todos` LIFO, `e1-trava`); (2) por dado/estado da cópia: `e1-correcao` 9 falhas de contagem ("expected 17 to be 31", "187 to be 1", "0 to be greater than 100" — o próprio cabeçalho diz que dependem da cópia de 15/dez), `e1-sobra-regra` 7 ("cannot drop column sobra_confirmada_em … other objects depend on it"; colunas da 175000 já existem na cópia, o teste espera as colunas ausentes) e `e1-trava` "expected 0 to be >= 119". Parei nesses arquivos (comportamento/dado, não pino).

## Os 5 que NÃO consegui fazer voltar a medir (causa registrada, nada tocado; log em `/private/tmp…/scratchpad/<arq>.log`, linha-chave abaixo)
- `seg-s2` 14/14 falhas: `lossg440_down: a chave _explosao_semente_vazia() esta LIGADA (a 450000 esta por cima)` e depois `e1b4_down … md5 9e71aba7` (auditoria 640000 por cima da E1). Loss/auditoria, não E2.
- `mod-5-rev` 7/10 falhas: `mod3_kanban_colecao: public._avaliar_condicoes_kanban_core(uuid,uuid[]) com texto inesperado (md5 bd6b4dcc35ccde8e0d3981f97f341f93) - outra frente mexeu` (`mod-helpers.ts:136` `aplicaMod`). Qual migration trouxe `bd6b4dcc` não foi investigado.
- `custo-previsto-servidor` 4/33 falhas: 3× `e1b4_down … 9e71aba7` (auditoria) — antes do meu conserto eram `obrig9975_down` (E2); 1× `AssertionError: expected ['_obrig_cond_preco_custo', …] to deeply equal []` (a lista de funções que citam preço/custo agora inclui as da parte (a) obrigatórios; precisa de decisão: atualizar a lista esperada).
- `urg-a1-fila-grade` 7/8 falhas: 5× `e1b4_down` (auditoria) e 2× `urg_r1_172000_down_drop: public.fn_custo_fila_grade() nao esta no texto neutro (md5 bb16de80…) - rode o 20261103172000_down antes`.
- `urg-r1b-enviar` 14/16 falhas: `urg_r1b_198000: public._urg_r1b_enviar_rodar(jsonb,text,integer) com texto inesperado (md5 8f40cdd0da5586efa22648ad05c77480) - outra frente mexeu; gere de novo`. Outra frente.
- **Tentativa revertida:** tirar o gate `AUDG_TXN` de `voltaE1SePreciso` (desfazer a auditoria sempre) leva à camada seguinte (`audg640d_texto: public.set_empresa_categorias(jsonb,uuid[]) … md5 d15c8661…`) e piorou `e1-plano-deriva-todos`/`e1-trava` para 0 verdes → desfeito (arquivo igual ao commit `7002e1e3`). A auditoria precisa de um passe próprio (`voltaAudgSePreciso` + o que está por cima de `set_empresa_categorias`).

## Preocupações / para o coordenador
1. Meus consertos tocaram causas que NÃO são só E2/(a)/(c) quando a E2 era a 1ª camada e a de baixo bloqueava o arquivo inteiro: LOSS 450000/440000 (confirmação de sessão, só na txn desfeita) e o sucessor `dist_pa_pi`. Se preferir só E2, o conserto da LOSS está isolado no bloco `430000` de `voltaE1SePreciso` e no `estadoAntes` do guarda-preco.
2. `fechamento-reforco-comprado` passa a medir o texto VIVO (não reaplica a 130000): vale também para a E2 viva (o caso "custo fechado × grade da revenda" cobre o `salvar_grade_revenda` da 999730 e passa).
3. Achado de comportamento (E2, intencional): grade de card comprado com cor que o produto não tem → `grade_cor_sem_variante`; soma das variantes ≠ `qtd_total` → P0001 (720). Dois testes antigos tinham semente fora disso; ajustei a semente, não a asserção.
4. `e2-grade-base` e `e2-grade-card-produto` aparecem verdes na `pos-harness.txt` e vermelhos na `pos755c.txt` só porque o conserto delas (F1c, semente sem o gatilho) veio depois da linha de base; não é efeito deste passe.
5. Nada em segundo plano ao terminar (a ferramenta moveu 2 execuções de regressão para segundo plano por tempo; ambas terminaram e foram conferidas pelo `FIM`).


---

# Passe de harness — correção I-1 (revisão `task-6-harness-review.md`) — STATUS: DONE_WITH_CONCERNS

Base `b090a384`. Commit do teste: `d19c500f` (só `tests/integration/fechamento-reforco-comprado-round3.test.ts`). Nenhuma migration, nenhum código de produto, `USER_TESTE` e portas 5190/5173/5191 intactos. Banco: só a cópia local `127.0.0.1:54422`.

## O que mudou
- **CASO 1d (I-1):** `qtd_total=10` passou da chamada (`dados='{"qtd_total":10}'`) para a SEMENTE (`UPDATE produtos_importados SET qtd_total = 10` antes do `chama`), e a chamada manda `dados='{}'`. Assim `qtd_total` não muda (10 = 10), a soma das variantes (10) bate com o total guardado (regra da 999720) e só a VARIANTE nova pode causar `42501 preco_fechado`.
- **CASO 4 (mesmo tipo, o revisor citou):** mesma semente + `dados='{}'` e a MESMA etapa reenviada (antes era `'[]'`, que apagava a etapa da semente e fazia o custo mudar por etapas, sem isolar a variante).

## Diff
```diff
 diff --git a/tests/integration/fechamento-reforco-comprado-round3.test.ts b/tests/integration/fechamento-reforco-comprado-round3.test.ts
 index 95f0bb96..f756de35 100644
 --- a/tests/integration/fechamento-reforco-comprado-round3.test.ts
 +++ b/tests/integration/fechamento-reforco-comprado-round3.test.ts
 @@ -178,10 +178,15 @@ describe.skipIf(!RODA)("fechamento Task 8 FIX-ROUND 3 — trava DURA do Salvar a
        const { produto, modelo } = await importadoComCard(c);
        await fechaPreco(c, modelo, "varejo"); // só preço; custo aberto (senão seria custo_fechado)
        // variante nova (peso/qtd entram no custo → preço derivado muda). Reenvia a MESMA etapa p/ nao disparar por etapas.
 -      // E2 (999720): a soma das variantes tem de bater com a quantidade total (`A soma das variantes (10) difere da quantidade total (0)`); o total entra no `dados` (a seed nasce com total 0 e variante de 10).
 +      // E2 (999720): a soma das variantes tem de bater com a quantidade total (`A soma das variantes (10) difere da quantidade total (0)`).
 +      // O total (10) vai na SEMENTE, nao no `dados`: `qtd_total` tambem e entrada de custo (v_muda_custo ja nasceria true com 0 -> 10 e a
 +      // comparacao de variantes nunca seria alcancada). Com `dados` vazio so a VARIANTE nova pode causar a recusa (revisao I-1).
 +      await semJwt(c, async () => {
 +        await c.query(`UPDATE public.produtos_importados SET qtd_total = 10 WHERE id = $1`, [produto]);
 +      });
        const variantes = JSON.stringify([{ ordem: 0, peso: 0, qtd: 10 }]);
        const etapas = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);
 -      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{"qtd_total":10}'::jsonb, $2::jsonb, $3::jsonb)`, [produto, variantes, etapas]));
 +      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, $2::jsonb, $3::jsonb)`, [produto, variantes, etapas]));
        expect([e.code, e.msg]).toEqual(["42501", "preco_fechado"]);
      });
    });
 @@ -232,9 +237,15 @@ describe.skipIf(!RODA)("fechamento Task 8 FIX-ROUND 3 — trava DURA do Salvar a
        const { produto, modelo } = await importadoComCard(c);
        await fechaCusto(c, modelo); // só o custo fechado — preços abertos
        // Salvar amplo com uma variante nova; o custo fechado barra a edicao inteira ANTES de mutar
 -      // E2 (999720): a soma das variantes tem de bater com a quantidade total (`A soma das variantes (10) difere da quantidade total (0)`); o total entra no `dados` (a seed nasce com total 0 e variante de 10).
 +      // E2 (999720): a soma das variantes tem de bater com a quantidade total (`A soma das variantes (10) difere da quantidade total (0)`).
 +      // Total (10) na SEMENTE e `dados` vazio; reenvia a MESMA etapa (com `'[]'` a etapa da semente seria apagada e o custo mudaria por etapas,
 +      // nao pela variante) — assim so a VARIANTE nova pode causar a recusa (mesmo padrao do CASO 1d, revisao I-1).
 +      await semJwt(c, async () => {
 +        await c.query(`UPDATE public.produtos_importados SET qtd_total = 10 WHERE id = $1`, [produto]);
 +      });
        const variantes = JSON.stringify([{ ordem: 0, peso: 0, qtd: 10 }]);
 -      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{"qtd_total":10}'::jsonb, $2::jsonb, '[]'::jsonb)`, [produto, variantes]));
 +      const etapas = JSON.stringify([{ ordem: 0, rotulo: "Merc", base: "mercadoria", percentual: 100, cotacao: 1 }]);
 +      const e = erro(await chama(c, U_TUDO, `SELECT public.salvar_produto_importado($1::uuid, '{}'::jsonb, $2::jsonb, $3::jsonb)`, [produto, variantes, etapas]));
        expect(e.code).toBe("42501");
        expect(e.msg).toBe("custo_fechado");
        expect(e.msg).toMatch(/^[\x20-\x7e]*$/);
```

## Prova (a)/(b) — script de controle, tudo dentro de `BEGIN … ROLLBACK`, cópia local
Script: `node` com `pg` (NODE_PATH do worktree), arquivo temporário no scratchpad (não entra no projeto). Semeia como o teste (usuário, permissões, módulos, produto importado com 1 etapa, varejo fechado) e chama `salvar_produto_importado` como `authenticated`. Para a função mutada: `pg_get_functiondef` de `_salvar_produto_importado_core` com `if v_var_novas is distinct from v_var_atuais then` trocado por `if false then`, aplicada na própria txn e desfeita por `ROLLBACK TO SAVEPOINT` (md5 conferido igual ao vivo depois: `bed58cba6d0781a23d6803d4e2163535`).

Saída (linhas "onde" encurtadas):
```
md5 _salvar_produto_importado_core (vivo): bed58cba6d0781a23d6803d4e2163535

== CASO 1d (preco varejo fechado, custo aberto) ==
(a) semente NOVA (qtd_total=10 na semente, dados={}, variante nova)                  [funcao VIVA]
    -> RECUSOU 42501 preco_fechado [onde: _preco_comprado_fechado_barra(uuid,boolean,boolean) line 20 at RAISE]
(b1) controle: MESMA semente/dados, mas a variante ja existe igual (nao e nova)       [funcao VIVA]
    -> SEM RECUSA (passou)
(b2) controle: MESMA semente/dados, variante nova, clausula das variantes REMOVIDA    [funcao MUTADA; semente tb com grade_proporcao p/ o resto da E2 nao recusar]
    -> SEM RECUSA (passou)
(c) forma ANTIGA (qtd_total=10 no dados, semente total 0), clausula REMOVIDA          [funcao MUTADA] — o buraco do I-1
    -> RECUSOU 42501 preco_fechado [onde: _preco_comprado_fechado_barra(uuid,boolean,boolean) line 20 at RAISE]
md5 apos desfazer a mutacao (deve ser igual ao vivo): bed58cba6d0781a23d6803d4e2163535 IGUAL

== CASO 4 (custo fechado, precos abertos) ==
(a4) semente NOVA (qtd_total=10, dados={}, etapa reenviada igual, variante nova)      [funcao VIVA]
    -> RECUSOU 42501 custo_fechado [onde: _custo_fechado_barra <- _salvar_produto_importado_core line 239 at PERFORM]
(b4a) controle: variante ja existe igual                                              [funcao VIVA]
    -> SEM RECUSA (passou)
(b4b) controle: variante nova, clausula das variantes REMOVIDA                        [funcao MUTADA; idem grade_proporcao]
    -> RECUSOU 42501 custo_fechado [onde: _custo_fechado_barra <- fn_custo_fechado_composicao() line 30 at PERFORM]
(c4) forma ANTIGA do passe (qtd_total=10 no dados, etapas '[]'), clausula REMOVIDA    [funcao MUTADA]
    -> RECUSOU 42501 custo_fechado [onde: _custo_fechado_barra <- _salvar_produto_importado_core line 239 at PERFORM]
(ROLLBACK feito)
```
Leitura:
- **CASO 1d isola a variante.** (a) recusa `preco_fechado`; (b1) com a variante já existente igual (mesma semente, mesmo `dados='{}'`) NÃO recusa; (b2) com a cláusula das variantes removida a chamada NÃO recusa (passou inteira); (c) mostra o buraco antigo: com `qtd_total` no `dados` a recusa continuava mesmo sem a cláusula. Numa 1ª rodada do mesmo controle (b2) SEM `grade_proporcao` na semente a chamada com a cláusula removida recusou `P0001 grade_sem_proporcao`, ou seja, também não dá `preco_fechado`: o teste do repositório (semente sem proporção) fica vermelho se a cláusula sumir.
- **CASO 4 NÃO isola a cláusula** (b4b): sem a cláusula, a variante nova ainda é barrada com `custo_fechado` por OUTRA camada, o gatilho de composição `fn_custo_fechado_composicao()` (`trg_aab_custo_fechado`). O caso agora mede "variante nova com custo fechado = recusa" por causa da variante (e não da etapa), mas não prova a cláusula do Salvar; defesa em profundidade, nenhuma perda de cobertura (o antigo também não isolava).

## Testes (cópia local, caminho literal, `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`)
```
npx vitest run tests/integration/fechamento-reforco-comprado-round3.test.ts
 Test Files  1 passed (1)   Tests  11 passed (11)
npx vitest run tests/integration/fechamento-reforco-comprado.test.ts
 Test Files  1 failed (1)   Tests  2 failed | 13 passed (15)
   × salvar_markups_produto_acabado REENVIANDO o MESMO markup do canal fechado (sem mudança real) = passa; o outro canal segue livre -> 42501 preco_fechado
   × salvar_markups_produto_acabado: canal fechado SEM mudança nenhuma (mesmo markup, mesmo fixo null) passa; outro canal livre -> 42501 preco_fechado
```
As 2 falhas do `reforco-comprado` são as antigas da 150000 (registradas no passe), iguais às de antes.

## Menores da revisão que FICARAM (não são "teste que deixou de medir a cláusula" ou são cobertura maior)
- m-1 `fechamento-guarda-preco` `aplica` desfaz a E2 em todos os 23 casos (A–C/E1/E3 não medem o texto vivo da E2): lacuna de cobertura, vai para a FAXINA.
- m-6 `e1-helpers.voltaE1SePreciso` desfaz a E2 em todos os e1-*: as asserções e1-* sobre as 3 funções que a E2 também redefine medem o texto sem a E2: FAXINA/Task 8.
- m-2 `aplica` do reforco/round3 só confere "a função existe" (sem pino de md5).
- m-3 cabeçalhos desatualizados ("aplica a Task 8 DENTRO da txn") e a linha "Passe de harness — NÃO INICIADO" em `task-6-report.md:39`.
- m-4 `voltaE1SePreciso` muda ~21 consumidores fora dos 81 (sem baseline; rodar na próxima regressão).
- m-5 evidência dos 5 "não feitos" em scratchpad efêmero; `mod-5-rev` sem identificar a migration do md5 `bd6b4dcc`.
