# Harness 1 — relatório (Deploy E, rodada de testes antes do kit)

Worktree `deploy-e`, branch `deploy-e/integra`, BASE `111aa94f`. Só `tests/` + a frase do Manual (item 7). Nada em `supabase/`; nenhum dado apagado da cópia; nenhuma migration tocada; nenhum servidor; `/tmp/dburl.txt` e `~/.sistrama/` nunca lidos. Cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`, um arquivo por vez, caminho literal.

## Resumo em 10 linhas

- **Fechados (verde):** `fechamento-guarda-preco` 23/23, `loss-geral` 26/26, `explosao-gravadores` 59/59, e as 2 que a mesma causa derrubava (`loss-tecido` 58/58, `explosao-conferencia` 30/30).
- **Melhorados, com vermelho que NÃO é do Deploy E:** `bxe-detector` 30/31, `loss-geral-440000` 24/26, `corvo-transicoes` 21/30.
- **NÃO fechei (cadeia de camadas antigas empilhadas na cópia, não pino de md5 do Deploy E):** `urg-a3-extrato` (7 vermelhos) e `seg-s3c` (13). Status geral desta rodada: **PARCIAL** (itens 3 e 5 abertos). Evidência abaixo.
- **Item 8:** o Salvar sozinho NÃO sai, mas HÁ saída provada (teste passa, nada de `it.skip`): PA pelo botão "Criar produto acabado"; PI (e, pela mesma regra do banco, PA) **mudando o card para antes da coluna que exige o Preço** (quadro manual e automático; exercitado só no PI). Nenhuma das duas é avisada pela tela. Atenção ao "pré-existente": ver a ressalva no item 8.
- Itens 1, 2, 4, 6 e 7 feitos (1 e 2 com a sobra descrita). Build OK; `tsc | grep TS2304` vazio; as 4 suítes de guarda do Deploy E seguem verdes (19/19, 41/41, 17/17, 8/8).

## Descoberta que muda a leitura do brief

Os vermelhos NÃO são, em sua maioria, "pinos de md5 que a junção das 5 partes moveu". Rodei o harness de ANTES da junção (`82dfa744`, num worktree descartável, removido) contra a MESMA cópia: `urg-a3-extrato` 2/7, `corvo-transicoes` 4/25, `seg-s3c` 1/13, `bxe-detector` 6/25, `fechamento-guarda-preco` 0/23, `loss-geral` 22/3, `explosao-gravadores` 10/49, `loss-geral-440000` 15/11, `loss-geral-400000` 3/21. A causa é o ESTADO da cópia: ela guarda, de forma persistente, a 450000 (chave `_explosao_semente_vazia()` LIGADA), a Auditoria (Deploy B, 640000/650000/700000), o Deploy C (800000…850000), o Deploy D PENDENTE (900000…930000), o Mural e o Deploy E. As suítes antigas assumem uma cópia "limpa" e dependem do gancho `*_TXN` para empilhar cada frente, então pedem para desfazer coisas que já estão por baixo/por cima. O Deploy E acrescentou elos novos à cadeia (999500…999760, 995000…998700) e isso aparece em `corvo2-helpers` e `lossg-helpers`, que corrigi; `fechamento-guarda-preco` depende do Deploy D (pendente).

## Item por item

### 1. `corvo-transicoes` — 4 → 21 de 30 (parcial; 9 vermelhos que NÃO são do Deploy E)
- **Causa confirmada (25 casos):** `voltaSucessorasDoCorvo2SePreciso` (`corvo2-helpers.ts`) rodava o `_down` da 999500 com a 999600 ainda de pé (a 999600 fica POR CIMA da 999500): `obrig9995_down` recusava.
- **Mudança** (`e3bd47fd`): o helper chama `sem999600(c)` primeiro (LIFO).
- **Sobram 9:** 8× `corvo460_down_drop: funcoes ainda citam kanban_transicoes (_auditoria_numjson_ok)` + 1 teste que espera outro texto dessa mesma recusa. A função `_auditoria_numjson_ok` (Deploy B, 650000, JÁ em produção desde o 65º) cita `tenant_config.kanban_transicoes` em TODOS os textos dela (650000, 991000, 998800). Provei aplicando o `_down` da 998800 numa txn revertida: depois dele a função segue citando a coluna. Mesmo vermelho aparece no baseline `82dfa744`. Não é pino de md5 e não é do Deploy E. **Possível efeito na volta (INFERIDO, produção nunca lida):** pelo texto da migration `650000` no repositório e pelas funções da cópia local, o `_down_drop` da 460000 (que apaga a coluna do corvo; é "opcional" na volta) recusaria em produção por causa de `_auditoria_numjson_ok`, se o 65º estiver como a cópia. Registrado, sem conserto.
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

### 5. `seg-s3c` — 1/14, NÃO resolvido (cadeia, não pino do Deploy E); commit `48f0454c` NÃO trouxe ganho de contagem
- **Estado final dos 13 vermelhos:** 12× `e1b4_down` (a Auditoria `640000`, Deploy B em produção, deixou `salvar_plan_tecido_cards` no md5 `9e71aba7…` por cima da E1 e o `_down` da 160000 recusa) + 1× `r12_down: salvar_config_loja com texto inesperado (md5 163068aa…)` (teste "RPCs e grants", via `voltaUrgcSePreciso → R13/R12`).
- **O 13º não é do Deploy E nem do `52dea1d7`.** `163068aa…` é o texto de `salvar_config_loja` DEPOIS da `20261231400000_loss_padrao_config` (LOSS padrão, 64º, em produção); a R12 (`20261106100000`, nov) pina o texto de antes. Experimento (revertido): fazer `voltaR12` chamar `voltaLossgSePreciso` antes do `_down` — o texto passa a `b8a42330…` = DEPOIS de `20261224100000_direcionamento_regras` (Reforma do Direcionamento, outra camada entre a R12 e a LOSS), e o `_down` da R12 segue recusando. Ou seja, mais uma camada antiga, não da junção do Deploy E. O `52dea1d7` do brief é o DEPOIS da S3c em `salvar_modelo_bom` (`lossg-helpers.ts:367`), já tratado por `voltaObrig5700SePreciso`; não aparece em nenhum dos 13.
- **O que o commit `48f0454c` fez (e não fez):** desfaz em LIFO a 930000 (`_exportar_produtos_core`), a fila obrigatórios (995000+; `salvar_card_planejamento` md5 `c62fcd83`) e a 450000 (`urgd-helpers`). Diff POR TESTE, ANTES × DEPOIS, nas 56 suítes que importam esses helpers: **1035 testes com o mesmo status e a mesma mensagem, 0 com status diferente, 45 só com a mensagem avançada** (27× `dlr840_down` → `e1b4_down` em `seg-s3c`/`seg-s3d`; 18× `lossg440_down` → `r12_down` em 10 suítes: `seg-s1/s2/s3a/s3b/s3c/s3d/s4`, `mod-3-kanban-colecao`, `urgc-r9-base`, `urgd-r11-base`). **Sem ganho de contagem**: o commit só corrige elos reais da cadeia; o vermelho de fundo é o mesmo grupo de camadas antigas (R12 ← Direcionamento ← LOSS ← Auditoria ← Deploy C/D) que bloqueia essas 10 suítes. Mantive o commit pelo risco zero medido; reverta-o se preferir a árvore mínima.

### 6. m-2 — feito (`259d897b`)
`card-nasce-desenvolvimento.test.ts`: o `finally { RESET ROLE }` virou `catch` que guarda o erro original, tenta o `RESET ROLE` (que numa txn abortada falha com 25P02) sem deixar o erro dele esconder o original, e relança o ORIGINAL (se só o RESET falhar, relança esse). 8/8.

### 7. m-1 — feito (`1b07bed3`)
`src/lib/manual/conteudo/criacao.ts:518`: "…e grava o preço logo em seguida, tudo de uma vez." → "…e grava o preço logo em seguida, tudo no mesmo Salvar (em passos seguidos, não numa gravação só)." Nenhum teste fixa o texto (`grep`); testes de unidade do Manual (47 arquivos filtrados por "manual") passam.

### 8. Prova pendente (card comprado + Preço obrigatório + sem cadastro + Categoria vazia) — `775a06cd` + `297780fe`
Teste `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts`, **5 passam, 0 `it.skip`**, com a ordem de chamadas lida em `usePlanejamentoSave.ts` (:794, :803-816, :939-952, :1000-1013, :1029, :1779-1788), `useRevendaPlanejamento.ts` (:122-163), `RevendaSetores.tsx` (:296-306) e `criacao.desenvolvimento.tsx` (:671-675). O que o BANCO responde, na ordem da tela:
1. `salvar_card_comprado_com_preco` → `P0001 card_sem_produto_comprado` (nada grava).
2. Caminho de volta, `salvar_card_planejamento` sem `_preco`: com o Preço exigido ainda vazio no banco, **qualquer mudança de cabeçalho é recusada** (`obrigatorios_faltando … preco_venda_preenchido`), inclusive a Categoria sozinha, com ou sem outra mudança, e também para o super admin. Só passa o Salvar que não muda cabeçalho nenhum (no-op).
3. A auto-criação do cadastro só roda `if (grupoId && d.categoria_principal_id)` (rascunho); `criar_produto_no_card` chamado sem Categoria recusa ("Informe grupo e categoria do produto.").
4. `gravarPrecoSeparado`: importado sem cadastro lança "Crie o cadastro…"; revenda sem cadastro nem tem o que gravar (`montarPrecoComprado` devolve SEM_PRECO).
**Conclusão: o Salvar sozinho não tira ninguém desse caso. Saídas PROVADAS (nenhuma é avisada pela tela):**
- **A. Voltar o card uma coluna (exercitado no PI, `saida_pi_voltar_coluna`, kanban manual e automático; no PA a regra do banco é a mesma, mas não escrevi o caso).** Mover o card para uma coluna ANTES da que exige o Preço (no quadro do Desenvolvimento: `UPDATE status_desenvolvimento` com a chave desligada, `kanban_mover` com ela ligada; no Sheet, "Mover para…"). Ali o Preço não é exigido: o Salvar da tela passa (1→4: Categoria salva, `criar_produto_no_card`, preço por `salvar_precos_fixo_produto_importado`) e o card volta à coluna de origem sem recusa, porque o Preço já está gravado. O banco aceita mover para trás e depois avançar.
- **B. Produto Acabado, botão "Criar produto acabado" (`saida_pa_botao_criar_produto`).** Usa a Categoria do RASCUNHO (não precisa estar salva), chama `criar_produto_no_card` e liga o cadastro ao card; o Salvar seguinte (Categoria + preço juntos, `salvar_card_comprado_com_preco`) passa. **Atenção de uso:** `criarProdutoAcabado.onSuccess` fecha o Sheet (ou navega para o Produto Acabado) e o rascunho não salvo se perde; a pessoa reabre o card e redigita a Categoria e o preço. O teste prova o banco na sequência; não a tela.
- **Produto Importado não tem o botão B.** Outros caminhos que tentei para dar cadastro a card existente: grep de `.rpc(` em `src/` por vínculo/produto importado → `criar_cards_produto_importado`/`criar_card_produto_acabado` fazem o inverso (produto → card NOVO); o `UPDATE modelos_id` direto em `produtos_importados` foi fechado pela 999890 (cabeçalho de `produto-sem-card.ts`; comentário do teste do card nasce). Logo, para PI o único caminho é o A.
- **Ressalva sobre o rótulo "pré-existente":** é anterior à rodada de harness e ao código sob revisão (já na junção, `correcao-1-report.md` §7), mas **não existe no site de hoje**: "Preço obrigatório" é do Deploy E (a). Nasce da combinação obrigatórios (Deploy E a) + `card_sem_produto_comprado` (9B) e só aparece em card comprado sem cadastro e sem Categoria, que `docs/regras/produto-acabado-importado.md` já prevê (card PA/PI que nasce sem Categoria, Deploy E c), em loja que exija o Preço nessa coluna. A isenção de criação só vale nas portas `_inicial`, não no Salvar comum. Fica a lacuna de AVISO/descoberta (a recusa diz "preencha: Preço", que a pessoa não consegue preencher). Decisão (corrigir o aviso/fluxo antes do deploy ou entrar no roteiro da prévia 5190) é do coordenador/dono. Nenhum conserto de banco feito.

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
| obrig-comprado-sem-cadastro-sem-categoria (novo) | — | 5/0 |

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
| `775a06cd` | item 8 — 1ª versão da prova (PA sai pelo botão; PI com `it.skip`, depois trocado) |
| `a2e724a8` | item 2 — explosao-gravadores 59/59 |
| `efa93c50` | extra — loss-geral-440000 24/26 |
| `48f0454c` | item 5 — PARCIAL, SEM ganho de contagem: 930000, fila obrigatórios e 450000 desfeitos em LIFO |
| `297780fe` | item 8 — troca o `it.skip` pela saída "voltar o card uma coluna" (PI, kanban manual e automático) |
| `547c1781` | item 8 — comentário do teste ("voltar coluna" exercitado só no Importado) |
| `e6d208b5`, `9cc7012f` | este relatório (`git add -f`; 2ª versão corrigida) |

## Preocupações para o coordenador
1. **`urg-a3-extrato` (7) e `seg-s3c` (13) seguem vermelhos, e mais ~10 suítes (`seg-s1/s2/s3a/s3b/s3d/s4`, `mod-3-kanban-colecao`, `urgc-r9-base`, `urgd-r11-base`) falham no mesmo grupo de camadas antigas** (R12 ← Direcionamento ← LOSS ← Auditoria ← Deploy C/D). O baseline `82dfa744` também as tem: não é regressão do Deploy E, mas eu não as fechei. Peço que o kit não as use como portão e que o coordenador decida se uma rodada própria reconstrói a cópia "pré-camadas".
2. **Item 8 (contradiz a premissa "pré-existente" do brief):** Preço obrigatório + comprado sem cadastro + sem Categoria NÃO sai pelo Salvar do Sheet; sai voltando o card uma coluna (provado no PI; mesma regra no PA) ou, só no PA, pelo botão "Criar produto acabado". O caso não existe no site de hoje (Preço obrigatório é do Deploy E): é lacuna de aviso/descoberta introduzida por este deploy, não bug antigo. Decidir se corrige ou avisa antes do deploy, ou se vai ao roteiro da prévia 5190.
3. **`_down_drop` da 460000 (corvo):** pelo texto no repositório e na cópia local (produção NÃO lida), `_auditoria_numjson_ok` (Deploy B, 65º) cita `kanban_transicoes` e o faria recusar; conferir na leitura do Passo 0 do kit se a volta "com DROP" do corvo importa.
4. Pinos de DADO da cópia no `loss-geral-440000` (28663.92 e nulos 10/25) vão continuar vermelhos até alguém decidir atualizá-los; não toquei neles (seria inventar valor).
