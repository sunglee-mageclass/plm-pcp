# Harness 1 — relatório (Deploy E, rodada de testes antes do kit)

Worktree `deploy-e`, branch `deploy-e/integra`, BASE `111aa94f`. Só `tests/` + a frase do Manual (item 7). Nada em `supabase/`; nenhum dado apagado da cópia; nenhuma migration tocada; nenhum servidor; `/tmp/dburl.txt` e `~/.sistrama/` nunca lidos. Cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`, um arquivo por vez, caminho literal.

## Resumo em 10 linhas

- **Fechados (verde):** `fechamento-guarda-preco` 23/23, `loss-geral` 26/26, `explosao-gravadores` 59/59, e as 3 que a mesma causa derrubava (`loss-tecido` 58/58, `explosao-conferencia` 30/30, `corvo-transicoes` 4 → 21 de 30).
- **Melhorados, com vermelho que NÃO é do Deploy E:** `bxe-detector` 30/31, `loss-geral-440000` 24/26, `corvo-transicoes` 21/30.
- **Não consegui fechar (cadeia da Auditoria/Deploy C+D na cópia, não pino de md5):** `urg-a3-extrato` (7 vermelhos), `seg-s3c` (13). Evidência abaixo; recomendo NÃO insistir antes do kit.
- **Item 8:** PA tem saída provada (botão "Criar produto acabado"); **PI é beco** (`it.skip`). Atenção ao "pré-existente": ver a ressalva no item 8.
- Itens 6 e 7 feitos. Build OK; `tsc | grep TS2304` vazio; as 4 suítes de guarda do Deploy E seguem verdes (19/19, 41/41, 17/17, 8/8).

## Descoberta que muda a leitura do brief

Os vermelhos NÃO são, em sua maioria, "pinos de md5 que a junção das 5 partes moveu". Rodei o harness de ANTES da junção (`82dfa744`, num worktree descartável, removido) contra a MESMA cópia: `urg-a3-extrato` 2/7, `corvo-transicoes` 4/25, `seg-s3c` 1/13, `bxe-detector` 6/25, `fechamento-guarda-preco` 0/23, `loss-geral` 22/3, `explosao-gravadores` 10/49, `loss-geral-440000` 15/11, `loss-geral-400000` 3/21. A causa é o ESTADO da cópia: ela guarda, de forma persistente, a 450000 (chave `_explosao_semente_vazia()` LIGADA), a Auditoria (Deploy B, 640000/650000/700000), o Deploy C (800000…850000), o Deploy D PENDENTE (900000…930000), o Mural e o Deploy E. As suítes antigas assumem uma cópia "limpa" e dependem do gancho `*_TXN` para empilhar cada frente, então pedem para desfazer coisas que já estão por baixo/por cima. O Deploy E acrescentou elos novos à cadeia (999500…999760, 995000…998700) e isso aparece em `corvo2-helpers` e `lossg-helpers`, que corrigi; `fechamento-guarda-preco` depende do Deploy D (pendente).

## Item por item

### 1. `corvo-transicoes` — 4 → 21 de 30 (parcial; 9 vermelhos que NÃO são do Deploy E)
- **Causa confirmada (25 casos):** `voltaSucessorasDoCorvo2SePreciso` (`corvo2-helpers.ts`) rodava o `_down` da 999500 com a 999600 ainda de pé (a 999600 fica POR CIMA da 999500): `obrig9995_down` recusava.
- **Mudança** (`e3bd47fd`): o helper chama `sem999600(c)` primeiro (LIFO).
- **Sobram 9:** 8× `corvo460_down_drop: funcoes ainda citam kanban_transicoes (_auditoria_numjson_ok)` + 1 teste que espera outro texto dessa mesma recusa. A função `_auditoria_numjson_ok` (Deploy B, 650000, JÁ em produção desde o 65º) cita `tenant_config.kanban_transicoes` em TODOS os textos dela (650000, 991000, 998800). Provei aplicando o `_down` da 998800 numa txn revertida: depois dele a função segue citando a coluna. Mesmo vermelho aparece no baseline `82dfa744`. Não é pino de md5 e não é do Deploy E. **Efeito de produção a saber:** o `_down_drop` da 460000 (que apaga a coluna do corvo; é "opcional" na volta) hoje recusaria em produção por causa da Auditoria do 65º. Registrado, sem conserto.
- Os 2 casos `lossg450_down` que também estavam aqui foram resolvidos pelo item 4.

### 2. Pinos de md5 — `bxe-detector` 23 → 30/31, `fechamento-guarda-preco` 21 → 23/23, `explosao-gravadores` 39 → 59/59
- **`fechamento-guarda-preco`** (`501b96e5`): a `dist_pa_pi` (Deploy D, pendente) deixa `salvar_importacao` com o texto `cdab2753…`; o `_down` da 150000 só aceita `4cd3774d…` (valor que a guarda dela aceita, lido do registro, nada inventado). `estadoAntes` desfaz a `dist_pa_pi` antes.
- **`bxe-detector`** (`80270fd7`): `semBxe` só desfazia o envio; a cópia tem a 700000 de pé (Deploy B). Passou a chamar `dropBxeSePreciso`. **Sobra 1:** `audg640d_texto: set_empresa_categorias md5 d15c8661…` — esse texto vem da `20261231800000_empresas_sigla_sku` (Deploy C, JÁ em produção); o `_down` da 640000 pina o texto de antes da 800000. Pré-existente ("já conhecido"), só se resolve desfazendo o Deploy C na txn.
- **`explosao-gravadores`** (`a2e724a8`): NÃO eram pinos de md5. Causas: (a) ~12× `lossg430_down: a chave … está LIGADA (a 450000 está por cima)` porque `desfaz430/desfaz420` chamavam o `_down` direto; (b) vários casos assumem a chave DESLIGADA no início (a cópia a tem LIGADA); (c) a ida da 440000/`_down` da 450000 recusavam pelas 2 linhas da Loja Debugger. Mudança: `aplica430` passa a deixar o estado EXATO da 430000 (`voltaLossgDepoisDe(c,"430000")`, que já passa as confirmações do item 4); `desfaz430/desfaz420` idem; `aplica440/aplica450` isolam as 2 linhas na txn; o teste de `comChaveLigada` parte do estado da 420000. 59/59.

### 3. `urg-a3-extrato` e lista fixa do `loss-geral`
- **`loss-geral`** (`48471149`): a lista fixa `lossgSucessoras` estava velha; agora é o registro real (`460000, 700000, 993000, 995700, 998000, 998700, 999500, 999600, 999700, 999720, 999730, 999740, 999750`). Com o item 4, 24 → 26/26.
- **`urg-a3-extrato` (7 vermelhos): NÃO resolvido, sem conserto barato.** Erro: `e1b4_down: salvar_plan_tecido_cards md5 9e71aba7…` = texto da `20261231640000_auditoria_acoes` (Deploy B, em produção) por cima da E1. `voltaE1SePreciso` só desfaz a Auditoria sob o gancho `AUDG_TXN`; chamá-la sempre só leva ao `audg640d_texto` (Deploy C) e, desfeito este, ao `sku_forn810_down` (930000 do Deploy D), e assim por diante (as migrations 800000…930000 e o Mural que estão de pé na cópia): é reconstruir a cópia "pré-Auditoria" na txn, trabalho de cadeia inteira, não de pino. Mesmo vermelho no baseline `82dfa744` (lá por `lossg430_down`, ainda antes). Deixei intocado.

### 4. As 2 linhas da "Loja Debugger 64-A" — RESOLVIDO sem apagar nada
Duas portas, as duas usadas:
- **Confirmação (`e2997f05`):** `lossg-helpers.ts` ganhou `aplicaDownDoBloco`, que liga `app.confirmo_baixa_voltar_450000`/`_440000` em volta do `_down` do bloco e restaura o valor anterior; `voltaLossgSePreciso` e `voltaLossgDepoisDe` passam por ela. Efeito: `loss-tecido` 3 → 58/58, `explosao-conferencia` 3 → 30/30, os 2 casos do corvo, e boa parte de `loss-geral`.
- **Isolamento na txn (`4d5eadb0`):** a ida da 440000 tem guarda de DADOS (`lossg_baixa_mudaria`) sem confirmação possível; `isolaLinhasQueMudariamABaixa(c)` faz, DENTRO da txn do teste, `quantidade_separar = quantidade_enviar` nas linhas que mudariam a baixa (só `UPDATE` em txn revertida; a cópia fica intacta). Chamado por `aplicaLossg` (bloco 440000), `aplica440/aplica450` do `explosao-gravadores` e `estadoAntes/estadoDepois` do `loss-geral-440000`.
- **Fora do pedido, mesma causa:** `loss-geral-440000` 15 → 24/26 (`efa93c50`). Os 2 que sobram são PINOS DE DADO da cópia (Σ baixa dos CADs cortados = 28663.92 de 18/dez, hoje 30522.40; nulos 10/25 na cópia), não de harness. `loss-geral-400000` fica 19/24: 4× `corvo460_down_drop` (a mesma `_auditoria_numjson_ok` do item 1) + 1 regex do `loss400_down_drop` que a mesma função desvia.

### 5. `seg-s3c` — 1/14, NÃO resolvido (cadeia, não pino); ganho parcial commitado
Os 12 `dlr840_down` tinham duas causas verdadeiras que corrigi (`48f0454c`, **PARCIAL**): (a) a 930000 (Deploy D, `_exportar_produtos_core`) por cima da 850000; (b) a fila `obrigatórios` (995000 em diante) redefinindo `salvar_card_planejamento` por cima da 840000 (md5 `c62fcd83…`); mais o 13º vermelho (`lossg440_down` pela chave LIGADA, via `urgd-helpers`). Depois deles o erro avançou para `e1b4_down` (mesma cadeia da Auditoria do item 3) e, ao tentar desfazer a Auditoria, para `audg640d_texto` (Deploy C). Parei aí: fechar exige o "desfazer o Deploy C+D+Auditoria" do item 3. Garantia de não-regressão: rodei 56 suítes que importam esses helpers (S1–S6, bk-*, mod-*, urg*, obrig-*, otb…) ANTES e DEPOIS: contagens idênticas, suíte por suíte.

### 6. m-2 — feito (`259d897b`)
`card-nasce-desenvolvimento.test.ts`: o `finally { RESET ROLE }` virou `catch` que guarda o erro original, tenta o `RESET ROLE` (que numa txn abortada falha com 25P02) sem deixar o erro dele esconder o original, e relança o ORIGINAL (se só o RESET falhar, relança esse). 8/8.

### 7. m-1 — feito (`1b07bed3`)
`src/lib/manual/conteudo/criacao.ts:518`: "…e grava o preço logo em seguida, tudo de uma vez." → "…e grava o preço logo em seguida, tudo no mesmo Salvar (em passos seguidos, não numa gravação só)." Nenhum teste fixa o texto (`grep`); testes de unidade do Manual (47 arquivos filtrados por "manual") passam.

### 8. Prova pendente (card comprado + Preço obrigatório + sem cadastro + Categoria vazia) — `775a06cd`
Teste novo `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts` (3 passam, 1 `it.skip`), com a ordem de chamadas lida em `usePlanejamentoSave.ts` (:794, :803-816, :939-952, :1000-1013, :1029, :1779-1788) e `useRevendaPlanejamento.ts` (:122-163), `RevendaSetores.tsx` (:296-306). O que o BANCO responde, na ordem da tela:
1. `salvar_card_comprado_com_preco` → `P0001 card_sem_produto_comprado` (nada grava).
2. Caminho de volta, `salvar_card_planejamento` sem `_preco`: com o Preço exigido ainda vazio no banco, **qualquer mudança de cabeçalho é recusada** (`obrigatorios_faltando … preco_venda_preenchido`), inclusive a Categoria sozinha, com ou sem outra mudança, e também para o super admin. Só passa o Salvar que não muda cabeçalho nenhum (no-op).
3. A auto-criação do cadastro só roda `if (grupoId && d.categoria_principal_id)` (rascunho); `criar_produto_no_card` chamado sem Categoria recusa ("Informe grupo e categoria do produto.").
4. `gravarPrecoSeparado`: importado sem cadastro lança "Crie o cadastro…"; revenda sem cadastro nem tem o que gravar (`montarPrecoComprado` devolve SEM_PRECO).
- **Produto Acabado (revenda): SAÍDA PROVADA (teste `saida_pa_botao_criar_produto`, passa).** O Salvar sozinho não sai. A saída é o botão "Criar produto acabado" (Seção Produto Acabado do card): ele lê a Categoria do RASCUNHO (não precisa estar salva), chama `criar_produto_no_card` e liga o cadastro ao card; o Salvar seguinte (`salvar_card_comprado_com_preco`, Categoria + preço juntos) passa e grava Categoria, preço do card e preço fixo do produto.
- **Produto Importado: BECO** (`it.skip`, comentário "beco pré-existente", com o corpo da saída que deveria existir). Não há botão equivalente: o único `criarProdutoNoCard` fora do Salvar é o da revenda. Categoria + preço digitados no Sheet param no passo 2 (o núcleo do caminho de volta recusa a Categoria enquanto o Preço está vazio) antes da auto-criação; o preço depende do cadastro; o cadastro depende de salvar a Categoria. Nenhum conserto de banco feito.
- **Ressalva sobre o rótulo "pré-existente":** é pré-existente à rodada de harness e ao código sob revisão (já na junção, `correcao-1-report.md` §7), mas **não existe no site de hoje**: "Preço obrigatório" é do Deploy E (a). O beco nasce da combinação obrigatórios (Deploy E a) + `card_sem_produto_comprado` (9B). Ele só aparece para cards comprados sem cadastro e sem Categoria, que `docs/regras/produto-acabado-importado.md` já prevê (card PA/PI que nasce sem Categoria, Deploy E c), em loja que exija o Preço nessa coluna. A isenção de criação só vale nas portas `_inicial`, não no Salvar comum, então não salva depois. Decisão sobre corrigir antes do deploy fica com o coordenador/dono.

## Contagens (passou/falhou[/pulou]), um arquivo por vez

| arquivo | ANTES (`111aa94f`) | DEPOIS |
|---|---|---|
| corvo-transicoes | 4/26 | 21/9 |
| bxe-detector | 23/8 | 30/1 |
| explosao-gravadores | 39/20 | 59/0 |
| fechamento-guarda-preco | 21/2 | 23/0 |
| urg-a3-extrato | 2/7 | 2/7 |
| loss-geral | 24/2 | 26/0 |
| seg-s3c | 1/13 | 1/13 |
| loss-tecido | 3/55 | 58/0 |
| explosao-conferencia | 3/27 | 30/0 |
| loss-geral-440000 | 15/11 | 24/2 |
| loss-geral-400000 | 19/5 | 19/5 |
| loss-geral-410000 | 22/0 | 22/0 |
| config-loja-salvar | 26/0 (+2 pulados) | 26/0 (+2) |
| explosao-gravadores-corrida | 1/0 (+1) | 1/0 (+1) |
| obrig-config / obrig-regua | 25/0 / 36/0 | 25/0 / 36/0 |
| obrig-preco-comprado | — | 42/0 |
| **obrig-campos-integracao** | 19/0 | **19/0** |
| **obrig-portas** | 41/0 | **41/0** |
| **obrig-inicio-kanban** | 17/0 | **17/0** |
| **card-nasce-desenvolvimento** | 8/0 | **8/0** |
| obrig-comprado-sem-cadastro-sem-categoria (novo) | — | 3 passam + 1 `it.skip` |

Regressão: 56 suítes que importam `equipe-kanban-helpers`/`urgd-helpers`/S-helpers — contagens IDÊNTICAS antes e depois dos commits do item 5.
`npm run build` OK (24 s). `npx tsc --noEmit 2>&1 | grep TS2304` vazio.

## Commits (todos com o rodapé `Co-Authored-By: Claude Sonnet 5.5`)
| hash | o que |
|---|---|
| `e3bd47fd` | item 1 — corvo2-helpers: `sem999600` antes da 999500 |
| `e2997f05` | item 4 — `aplicaDownDoBloco` (confirmação 450000/440000) |
| `501b96e5` | item 2 — fechamento-guarda-preco: desfaz a dist_pa_pi |
| `4d5eadb0` | item 4 — `isolaLinhasQueMudariamABaixa` em `aplicaLossg` |
| `80270fd7` | item 2 — bxe-detector sem a 700000 |
| `48471149` | item 3 — lista fixa do loss-geral |
| `1b07bed3` | item 7 — Manual "no mesmo Salvar" |
| `259d897b` | item 6 — card-nasce: erro original preservado |
| `775a06cd` | item 8 — prova do card comprado (PA sai; PI beco `it.skip`) |
| `a2e724a8` | item 2 — explosao-gravadores 59/59 |
| `efa93c50` | extra — loss-geral-440000 24/26 |
| `48f0454c` | item 5 — PARCIAL: 930000, fila obrigatórios e 450000 desfeitos em LIFO |
| (este relatório) | `git add -f` |

## Preocupações para o coordenador
1. **`urg-a3-extrato` (7) e `seg-s3c` (13) seguem vermelhos** e dependem de reconstruir "pré-Auditoria + pré-Deploy C/D" na txn. Não são regressão do Deploy E (o baseline `82dfa744` também as tem) nem bloqueiam o deploy por si; peço que o kit não as use como portão.
2. **Beco do Produto Importado** (item 8): Preço obrigatório + importado sem cadastro + sem Categoria não tem saída pelo Salvar do Sheet. Decidir se corrige antes do deploy ou se entra no roteiro da prévia 5190; o "pré-existente" vale só para a rodada, não para o site de hoje.
3. **`_down_drop` da 460000 (corvo)** hoje recusaria em produção pela `_auditoria_numjson_ok` do 65º (cita `kanban_transicoes`): a volta "com DROP" do corvo está bloqueada desde o Deploy B (a volta sem DROP não é afetada).
4. Pinos de DADO da cópia no `loss-geral-440000` (28663.92 e nulos 10/25) vão continuar vermelhos até alguém decidir atualizá-los; não toquei neles (seria inventar valor).
