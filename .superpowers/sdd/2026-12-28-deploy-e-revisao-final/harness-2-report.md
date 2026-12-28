# Harness 2 — relatório (vermelhos herdados, classificados por causa antes do kit)

Worktree `deploy-e`, branch `deploy-e/integra`. Banco: só a cópia local `127.0.0.1:54422`. Nada em `supabase/`, nenhum dado apagado, nenhuma migration tocada, nenhum servidor, nenhum subagente; `/tmp/dburl.txt` e `~/.sistrama/` nunca lidos. Uma suíte por vez, caminho literal, `--reporter=verbose`. Saída do brief: `harness-2-vermelhos-conhecidos.md` (40 linhas).

## Resumo

- **Nenhum vermelho das 6 suítes é bug do código do Deploy E.** Os 4 testes de classe D (3 casos: caso 2 pa/pi e caso 20 do `lacrado-pedido`, caso 13 do `lacrado-excluir-comprado`) eram TESTES desatualizados diante de regras novas do dono (grade em mão dupla 999740 e ordem de volta da 999740) e foram acertados.
- `lacrado-pedido` (32) e `lacrado-excluir-comprado` (19): **51 → 0 vermelhos** (32/32 e 19/19). Os 51 caíam todos ANTES de qualquer asserção, na mesma guarda; destravada a guarda, 4 testes (3 em `lacrado-pedido`, 1 em `lacrado-excluir-comprado`) mostraram vermelho de verdade, de classe D, e foram acertados.
- `seg-s1` (14), `seg-s5` (9), `seg-s3d` (16), `pa-prazo-parser` (1): **40 seguem vermelhos**, 38 classe A + 2 classe X, listados um a um no arquivo de vermelhos conhecidos. Contagens iguais antes e depois.

## Tabela: suíte × classe × contagens (passou/falhou)

| suíte | D (Deploy E) | A (camada antiga) | X (cópia) | ANTES | DEPOIS |
|---|---|---|---|---|---|
| `lacrado-pedido` | 3 testes (caso 2 pa e pi, caso 20) — corrigidos | 32 (a guarda caía em todos; os 3 D estavam escondidos atrás dela) — destravada | 0 | 0/32 | **32/0** |
| `lacrado-excluir-comprado` | 1 teste (caso 13) — corrigido | 19 (idem) — destravada | 0 | 0/19 | **19/0** |
| `seg-s1` | 0 | 14 (13× `e1b4_down`, 1× `r12_down`) | 0 | 0/14 | 0/14 |
| `seg-s5` | 0 | 8 (`s3a_gates`) | 1 (`s5_privilegios_down`) | 0/9 | 0/9 |
| `seg-s3d` | 0 | 16 (15× `e1b4_down`, 1× `r12_down`) | 0 | 4/16 | 4/16 |
| `pa-prazo-parser` | 0 | 0 | 1 (pino de md5 de comentário) | 10/1 | 10/1 |

## Classificação pela guarda e pelo md5 (cada texto conferido por `grep -rn <md5> supabase/` e por `pg_get_functiondef` na cópia)

1. **`lacrado-pedido` e `lacrado-excluir-comprado`, todos os 51:** `lacrado500_dep: _exportar_produtos_core … texto desconhecido (md5 c5b32435187427cea1953014b563891e)`. Guarda: a ida da `20261231500000_lacrado_status_exportar_relatorio` (Lacrado, 64º, no ar). Dona do texto: `20261231930000_exportar_produto_movimentacoes` (Deploy D, **no ar desde o 67º**: ida 900000..930000, e está em `82dfa744` — corrigido no harness 3; DEPOIS no cabeçalho), por cima da `850000` (Deploy C, 66º, `eece1ea5`), `830000` e `810000`. Causa: a sentinela `lacradoViva("500000")` só aceita o DEPOIS exato da 500000 (`7f0f4c48`), então `aplicaLacrado` tentava reaplicá-la. Classe A. Não toquei na sentinela nem nos `_down`: criei `lacrado500PorBaixo` (`d090fb2e`), usado só por `aplicaLacrado` (e pelo caso 13), que reconhece os 2 textos sucessores e pula a reaplicação. Medido: 0 regressão nas 11 outras suítes que chamam `aplicaLacrado`; `lacrado-trava` 28→29 e `lacrado-rpcs` 14→15.
2. **Os que apareceram atrás da guarda (classe D, `bb768b04`):**
   - `lacrado-pedido` caso 2 pa/pi: o controle “a MESMA mudança passa com o card aberto” agora recusa `grade_fora_proporcao: v1 esperado {"38|P":4,"40|M":3}` (999710/730/740: o Salvar da OC confere cada cor contra a proporção do item) e, para “só o qtd_total”, `grade_total_invalido`. Regra: `docs/regras/produto-acabado-importado.md` (“Proporção”, “Grade do PA/PI ↔ card em MÃO DUPLA”) e `oc-varios-produtos.md`. Teste acertado: células na proporção (4/3 e 6/5), “tamanho novo” = proporção nova do item (`38|P:42|G`), e o qtd_total sozinho passa a ser asserido como recusado no card ABERTO (`grade_total_invalido`) e continua `lacrado_pedido_travado` no lacrado.
   - `lacrado-pedido` caso 20 (FREIO da 510000): com só a 510000 freada, a pedida vai ao produto e ao card e o card lacrado recusa `lacrado_grade_travada` (trava da GRADE, 480000). O teste agora asserta essa recusa e prova a passagem soltando também a 480000 num savepoint (a 480000 segue de pé para a asserção final). **Regra escrita que cobre:** `docs/regras/lacrado.md`, parágrafo “Produto→card e card→produto passam por `_e1_grade_gravar`” (`fn_lacrado_grade` dispara em cima do espelho; com o card lacrado e a grade mudando, o Salvar inteiro é recusado com `lacrado_grade_travada`; “Pela OC … não pula a grade”). Não há frase que diga o efeito sobre o FREIO da 510000 sozinho: ver Preocupação 1.
   - `lacrado-excluir-comprado` caso 13: o `_down` da 470000 passou a recusar antes `_reabrir_lacrado_core … md5 1f5ffa44` (DEPOIS da `999740`); ordem de volta do Deploy E (`deploys-e-volta.md`): 999740_down antes da 470000_down → `desfazE2_740DoLacradoSePreciso(c)` (helper que já existia). Mais adiante o `_down` da 500000 recusa o texto dos sucessores (classe A, mesma causa do item 1), então o teste só o aplica quando a 500000 não está “por baixo”.
   - **Prova de que as travas de exclusão das partes (a) e (d) convivem com o Lacrado:** `lacrado-pedido` caso 21 pa/pi (excluir o card de produto lacrado com OC = `lacrado_card_excluir`; card aberto/reaberto com OC = `card_com_oc` 999803; sem JWT exclui) e os 19 casos de `lacrado-excluir-comprado` (exclusão do produto comprado de card lacrado) passam, nas duas famílias (PA e PI).
3. **`seg-s1` e `seg-s3d`, `e1b4_down` (28 testes):** md5 `9e71aba7c5cb8a06adc6614799c43144` em `salvar_plan_tecido_cards`; vivo na cópia = o mesmo. Dona: `20261231640000_auditoria_acoes` (Deploy B, 65º). Guarda: `_down` da `160000_e1_salvar_unico` (E1, Deploy A). Nenhuma migration 993000..999890 redefine a função. Classe A.
4. **`seg-s1` e `seg-s3d`, `r12_down` (2 testes):** md5 `163068aa89de84c98fd1192e1ca18f35` em `salvar_config_loja`, dono `20261231400000_loss_padrao_config` (64º; também é o texto a que o `_down` da `460000_corvo_transicoes` devolve a função). Guarda: `_down` da R12 `20261106100000`. Classe A (R12 ← Direcionamento `20261224100000` ← LOSS). O texto vivo hoje (`e7133f6e`) é do Deploy E (c), mas a recusa só ocorre depois de a txn do teste já ter desfeito o Deploy E.
5. **`seg-s5`, `s3a_gates` (8):** `salvar_oc_tecido(uuid,jsonb,jsonb,integer)` “md5 ausente”: a assinatura de 4 argumentos foi dropada pela `20261107100000_cq_tecido_no_salvar_oc` (linha 45) e a cópia só tem a de 5. A S3a que o teste reaplica pina a assinatura antiga. Classe A.
6. **`seg-s5`, `s5_privilegios_down` (1), classe X:** `pg_default_acl` de tabelas do `postgres` em `public` na cópia = `anon=Dxtm, authenticated=arwdDxtm, postgres=…, service_role=…`; a guarda do `_down` da S5 só aceita `authenticated=arwdm|arwd` sem anon. Origem não determinada: nenhuma migration do repositório produz `anon=Dxtm` e o passo 3 de `banco-local/ALINHAR-ACL.md` (`GRANT ALL ON TABLES TO anon…`) daria `anon=arwdDxtm`, então também não o explica. Nenhuma migration do Deploy E toca `ALTER DEFAULT PRIVILEGES`.
7. **`pa-prazo-parser` (1), classe X, é anterior ao Deploy E:** o teste pina `parcela_voltar_vencimento_automatico(uuid)` em `05f05e87…`; a cópia tem `ca11ac21…`. Reaplicar o texto da `20261026100000_parcela_complemento` (a dona) numa txn desfeita dá exatamente `05f05e87` (medido nas duas revisões do arquivo). O texto da cópia é o MESMO corpo sem as 14 linhas de comentário do início da função (diff linha a linha) e igual ao `banco-local/dump/schema-1112.sql` (11/dez). **Produção não foi conferida** (não é lida): não afirmo qual texto ela tem. `git log 82dfa744..HEAD` não toca nem o teste nem as 4 migrations dessa função; os commits que as tocam são de out/2026 (`f882c5d5`, `27d4ae68`, teste `717a81da`). Não acertei o teste (não é regra mudada nem bug do Deploy E).

## O que mudou (só `tests/integration/`)

| arquivo | mudança |
|---|---|
| `lacrado-helpers.ts` | `lacrado500PorBaixo` + `aplicaLacrado` pula a 500000 quando `_exportar_produtos_core` está em `eece1ea5` ou `c5b32435` (cadeia 500000 → 810000 → 830000 → 850000 → 930000 comprovada pelos cabeçalhos) |
| `lacrado-pedido.test.ts` | casos 2 (pa/pi) e 20 acertados à regra da grade em mão dupla |
| `lacrado-excluir-comprado.test.ts` | caso 13: 999740_down antes da 470000_down; `_down` da 500000 só se ela não está por baixo |

## Testes rodados (um arquivo por vez)

DEPOIS: `lacrado-pedido` 32/32, `lacrado-excluir-comprado` 19/19, `seg-s1` 0/14, `seg-s5` 0/9, `seg-s3d` 4/20, `pa-prazo-parser` 10/11. Regressão do helper (medida no HEAD `bb768b04`, depois do refactor para `lacrado500PorBaixo`): `audg-criticas`, `fechamento-colunas`, `fechamento-delegacao`, `fechamento-rpcs`, `fechamento-travas`, `lacrado-corrida-excluir`, `lacrado-permissao`, `lacrado-rpcs`, `lacrado-status`, `lacrado-trava`, `status-lacrado-molde` — contagens idênticas antes e depois, exceto `lacrado-trava` 28→29 e `lacrado-rpcs` 14→15. Guardas do Deploy E seguem verdes: `obrig-campos-integracao` 19/19, `obrig-portas` 41/41, `obrig-inicio-kanban` 17/17, `card-nasce-desenvolvimento` 8/8. `npm run build` OK (33 s); `npx tsc --noEmit | grep TS2304` vazio.

**NÃO testado:** os 40 testes da lista nunca chegam às asserções (caem no setup), então o comportamento que eles descrevem (S1 N1/MOD-1/M2/B1b/C5/DIR-1, S3d ponta a ponta de cada tela, S5 ACL) não foi exercitado por eles nesta cópia; não rodei esses fluxos por outro caminho. Não rodei a suíte inteira.

## Achados fora do escopo (1 linha cada)

- **Possível classe D em 2 testes de suítes que o brief não listou:** `lacrado-rpcs` caso 16 e `lacrado-permissao` (1 dos 9) recusam `lacrado470_down … _reabrir_lacrado_core md5 1f5ffa44` (DEPOIS da 999740) — o mesmo padrão do caso 13, conserto provável de 1 linha cada. Não mexi (fora do escopo); está no arquivo de vermelhos conhecidos.
- Outras suítes da mesma família seguem vermelhas e não classificadas (`fechamento-travas` 18, `lacrado-status` 13, `status-lacrado-molde` 17, `lacrado-permissao` 9, `lacrado-rpcs` 2, `audg-criticas` 2, `fechamento-colunas` 2, `r16-parcela-complemento` 1, esta última pelo mesmo pino do `pa-prazo-parser`).

## Preocupações

1. **A 999740 mudou o efeito de um `_down` que já está no ar (decisão do coordenador).** Sozinho, o FREIO da 510000 não solta mais a pedida de produto com card lacrado: o Salvar da OC agora leva a pedida ao card e a 480000 (trava da grade) recusa `lacrado_grade_travada`; é preciso também o `_down` da 480000. Isso fecha para o lado seguro e bate com `lacrado.md` (“Pela OC … não pula a grade”), e a ordem de volta do 64º (`deploys-e-volta.md`: `510000_down → 500000_down → 480000_down`) solta as duas. Mas quem leia “FREIO = libera a pedida” e quem monte a volta de emergência só com a 510000 precisam saber: só a 510000 não basta.
2. **Meu conserto do `aplicaLacrado` fez o caso 16 do `lacrado-rpcs` trocar a recusa `lacrado500_dep` (classe A) pela recusa `lacrado470_down … _reabrir_lacrado_core md5 1f5ffa44` (DEPOIS da 999740, classe D do Deploy E)**; o `lacrado-permissao` tem 1 caso igual. Estão fora das 6 suítes e SEM conserto (1 linha cada, `desfazE2_740DoLacradoSePreciso`); peço decisão se entram nesta rodada.
3. **[CORRIGIDO no harness 3] A `930000` (Deploy D) ESTÁ em produção (67º, ida 900000..930000; e em `82dfa744`).** O `c5b32435` é, portanto, camada ANTIGA (classe A), não "pendente"; não depende da ordem do Passo 0 do Deploy E. (O texto original deste item dizia o contrário e estava errado.)
4. A 500000 passa a ser tratada como “por baixo” nos 2 textos sucessores; se um deploy futuro mudar `_exportar_produtos_core` de novo, `EXPORTAR_CORE_SUCESSORES_DA_500` precisa do novo DEPOIS (sem isso volta a cair na guarda, de forma visível).

## Commits

| hash | o que |
|---|---|
| `d090fb2e` | `aplicaLacrado` não reaplica a 500000 com o Deploy C/D por cima |
| `bb768b04` | `lacrado-pedido` (casos 2 e 20) e `lacrado-excluir-comprado` (caso 13) seguem as regras novas |
| `eda4641e` | relatório e lista de vermelhos conhecidos (`git add -f`) |
| `b8421b6a` | título e comentário do caso 20 do `lacrado-pedido` citam a regra de `lacrado.md` |
| `3aae8463` | relatório e lista corrigidos (produção não conferida, ACL sem origem, FREIO da 510000 sozinho, caso 16 do `lacrado-rpcs`) |
| (este) | tabela de commits |
