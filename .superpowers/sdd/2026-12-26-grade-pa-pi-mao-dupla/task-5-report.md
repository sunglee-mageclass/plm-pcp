# Task 5 — Aposentar o "Aplicar ao modelo" no banco (999750) — STATUS: DONE_WITH_CONCERNS
Base 99ef8718. Commit de código: **9a18239f** (`feat(e2-grade): Aplicar ao modelo aposentado (999750)`). A 999750 está aplicada na cópia local 54422 (md5 vivo do núcleo `e390be31844a06aa20e3ea92f2710567`, ANTES `24c3488391ac79b8d9646517eaf97b44` conferido no vivo antes de mexer).

## O que mudou
- `supabase/migrations/20261231999750_e2_aplicar_aposentado.sql` + `supabase/rollback/..._down.sql` (sem `_down_drop`: não cria objeto; a função fica, DROP na faxina). Gerados por `gerar-e2.mjs 750` a partir de `mig/alvo-750.mjs` (guardas: base 999710..999740 por md5, ANTES/DEPOIS do núcleo, ACL igual). Núcleo vira só `raise exception 'aplicar_ao_modelo_aposentado' using errcode='P0001'` (ASCII). Wrapper `aplicar_produto_ao_modelo` NÃO mudou (portões: módulo, página, login, vêm antes).
- `gerar-e2.mjs`: caminho "alvo sem funções novas" (sem bloco de novas/REVOKE/`_down_drop`). Prova: regerar 720/730/740 deixa os arquivos idênticos (git status limpo).
- Chamadores (sonda): no banco só o wrapper chama o núcleo (`prosrc`), sem view; em `src/` só `ProdutoCard.tsx:461` (menu "⋯ › Aplicar ao modelo", sai na Task 11; não mexi) e um comentário em `useGradeComprado.ts`.
- Harness: `e2-grade-helpers` (`E2_ARQ 999750`, `MD5_750_DEPOIS`, `aplicarAoModeloAposentado`, `desfazE2_750SePreciso`; `desfazE2_740SePreciso` e `desfazSucessorasE2` desfazem a 750 antes), `lacrado-helpers`, `obrig-helpers` (SUCESSORAS_POS_OBRIG) e `lossg-helpers` (LOSSG_SUCESSORAS) com a entrada da 750 (LIFO).
- Testes: novo `e2-grade-aplicar-aposentado.test.ts` (8): comum e super admin recusam; grade/Programada/produto/rev/Auditoria intactos; card comprado com OC encomendada e recebida (PA e PI); sem login e sem permissão de página = mesma mensagem de antes (nunca a de aposentado); wrapper md5 e ACL iguais; controle (nas duas pontas, com a 750 desfeita o chamado refaz a grade); ida 2x, `_down`, guardas. Ajustados em "ANTES ou DEPOIS": `produto-acabado`, `lacrado-trava` (teste 10), `fechamento-trava-estrutural` ((h) e a lista de escritores (f): o núcleo sai), `seg-s3d.test.ts`. `seg-s3d-dados.ts` NÃO mudou: só fixa o md5/páginas do wrapper, que não mudou.

## Testes
- Novo 8/8. Um por vez: `produto-acabado` 29/29; `lacrado-trava` 28/29 (a falha é a pré-existente do teste 3); `fechamento-trava-estrutural` 28/34 e `seg-s3d` 4/20 = os MESMOS 6 e 16 da base (no (f) agora só sobra o `novos: _e1_autor_preencher_rodar()` pré-existente; o `sumidos` do núcleo foi tratado).
- 62 arquivos (`rodar3.sh`, `task-5-apoio/pos750.txt`) × **`pos740i.txt`** (é a base dos 62; `pos740j.txt` só tem os 5 avulsos): 1 nome novo, `obrig-regua > _down recusa texto estranho (obrig994_down)` por **deadlock detected** no `aplicarArquivo` (cópia compartilhada); rodado de novo 2x: 36/36 nas duas. Fora isso 0 novos, 0 deixaram de falhar, 639 FAIL na base e 640 com o flaky.
- `lacrado-rpcs` (consome o `desfazE2_740DoLacradoSePreciso` editado) × `cadeia-depois.txt`: 3 falhas = iguais, 0 novas.
- `npm run build` ok; `tsc --noEmit | grep TS2304` vazio.

## Preocupações / NÃO testado
1. **Passo 2 (ver falhar)** foi feito como controle dentro da txn (`_down` da 750 → o chamado refaz a grade → ida → recusa), não antes de a migration existir.
2. `seg-s3d.test.ts` (teste "Produto Acabado: produto → card espelho → ... aplicar ao modelo"): a linha editada **nunca rodou**; esse teste morre antes, em `prepara/voltaModSePreciso` (`dlr840_down`, pré-existente, 16 falhas na base). Correta só por leitura.
3. **A 750 está persistida na cópia local**: a prévia 5190, se o dono clicar em "⋯ › Aplicar ao modelo", recebe o erro cru `aplicar_ao_modelo_aposentado` até a Task 11. Para desfazer: `psql ... -f supabase/rollback/20261231999750_e2_aplicar_aposentado_down.sql`.
4. Sem login: a mensagem exata não foi fixada no teste (só "não é a de aposentado" e "igual à de antes, com a 750 desfeita").
5. `docs/regras/produto-acabado-importado.md` e o Manual ainda descrevem o botão (ficam para a Task 11/13). Kit de deploy: a 750 entra depois da 740 (ida), antes dela na volta; sem `_down_drop`.
6. Em `lacrado-helpers`, o desfazer da 750 dispara mesmo quando a 740 não ia sair (equivalente na cópia de hoje).
