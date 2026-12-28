# Correção 1 da revisão final do Deploy E — relatório (Sonnet, 28/dez)

Worktree `deploy-e`, branch `deploy-e/integra`. BASE `ef180b5a`. Banco: só a cópia local (`127.0.0.1:54422`); nenhum `_down` rodado na cópia principal, nenhuma migration aplicada fora de transação revertida; `/tmp/dburl.txt` e `~/.sistrama/` não lidos. Nenhum subagente. Nenhum servidor subido; portas 5190/5173/5191/5199 intocadas.

## Status: os 7 itens feitos (M-1 com UM DESVIO da letra do brief, ver preocupação 1; item 7 aparado ao que está provado, saída do caso fica ABERTA, preocupação 2). Build OK, `tsc | grep TS2304` vazio, todas as suítes pedidas verdes (e as 18 outras `obrig-*`).

## Commits (BASE `ef180b5a`)

| hash | itens | o que |
|---|---|---|
| `d959ae09` | I-1 + M-2 | guarda da 999500 aceita o texto da 999700 e não redefine `salvar_config_loja`; testes; docs da sequência |
| `208188f2` | M-1 | `obrig-portas` 41/41 (3 pinos + 4 fixtures) |
| `33b3311d` | M-5 | teste I-1 da parte (c) liga o produto pela RPC real |
| `5dd6124f` | M3 das telas, frase do Manual, M-3 (doc) | comentário 32→35; Manual; regra do comentário velho |
| `23fbaf07` | item 7 (aparar) | Manual e `planejamento-sheet.md` sem o remédio "salve só o preço" (não provado); a saída vira item aberto |
| `8d8fd00b` | M-2 (título) | título do teste `freio_com_999600_viva_volta` agora diz que o `_down` da 999500 RECUSA com a 999700 viva |
| (sem commit) | — | este `correcao-1-report.md` fica só em disco: `.superpowers/` é ignorado pelo git (os arquivos irmãos foram adicionados com `-f` pelo coordenador); não forcei o `add` |

## 1. I-1 — soltar o freio geral com a 999700 no ar

**Mudou** (`supabase/migrations/20261231999500_obrig_inicio_kanban.sql`, só guarda/desvio/cabeçalho):
- `:54-:67` guarda: a 4ª coluna do `VALUES` (antes `neutro`, nunca lida) passa a ser `sucessor`; só `salvar_config_loja` a preenche, com `e7133f6e7e2ae345b50598ba56ace974`. O `IF` aceita `antes`, `depois` ou `sucessor`. O NEUTRO de `_obrig_ativo`/`_obrig_colunas_efetivas` continua recusado (provado em `obrig-inicio-kanban`, teste `freio:`).
- `:160-:667` o `CREATE OR REPLACE FUNCTION public.salvar_config_loja` ficou dentro de `DO $scl$ … IF md5(vivo) IS DISTINCT FROM 'e7133f6e…' THEN EXECUTE $sql$ … $sql$; END IF; END $scl$;` (mesmo padrão `EXECUTE $sql$` que o `_down` da 999500 já usa). Só linhas ADICIONADAS acima e abaixo; o texto da função não foi tocado nem reindentado.
- `:674-:681` pós-condição `$pos$`: `salvar_config_loja` aceita `depois` ou `sucessor` (sem isso a ida recusaria com `obrig9995_pos` mesmo com a guarda aceitando).
- Cabeçalho `:13-:15` (frase da exceção) e `:35` (linha `SUCESSOR e7133f6e…`, rótulo próprio: `obrig-inicio-kanban` só lê ANTES/DEPOIS/NEUTRO e exige o cabeçalho do `_down` igual ao da ida, que segue igual).

**Texto da função que a 999500 cria — igual, byte a byte:**
- Trecho do arquivo (`CREATE OR REPLACE FUNCTION public.salvar_config_loja … $function$;`): 32027 caracteres, md5 `3ae165bb1d7670c69bb2bdf4324b8c4e` em `ef180b5a` e em `HEAD` (`git show` nos dois).
- `pg_get_functiondef` que a ida deixa: `3ec8cdbdc0cd3e57e639d77d9ee472d4` antes e depois (o teste `registro` de `obrig-inicio-kanban` e o `$pos$` da migration o afirmam; a ida a partir do ANTES `c7bedf2d…` continua indo para ele).

**`_down` da 999500: SEM desvio, de propósito.** Com a 999700 viva ele recusa `e7133f6e…` (`obrig9995_down`), que é a ordem LIFO certa (a 999700 sai antes; o `999700_down` aceita `3ec8cdbd`/`e7133f6e` e devolve `3ec8cdbd`). Aceitar e seguir deixaria `salvar_config_loja` no texto da 999700 com as outras 3 voltando ao ANTES e quebraria o `999700_down`/`_down_drop`. Arquivo `_down` não mexido.

**999600: sem o mesmo problema, nada mudou.** Na cópia, as 10 funções dela estão no DEPOIS do cabeçalho dela e nenhuma migration posterior as redefine (consulta `md5(pg_get_functiondef)` nas 13 assinaturas); a guarda da 999600 só vê o que a 999500 deixa (`58cb369a…`, o ANTES dela). Provado pelo `freio_sequencia_real` indo até o fim.

**Docs:** `docs/regras/deploys-e-volta.md` (parágrafo de ida/volta do Deploy E, "soltar o freio = 994000, 998600, 999500 e depois 999600 (…)") e `docs/regras/campos-obrigatorios.md` (degrau 2): a sequência NÃO mudou; acrescentei o que acontece com a 999700 no ar, a recusa do `_down` e as provas.

**Provas:**
- `tests/integration/obrig-campos-integracao.test.ts` `freio_sequencia_real` (`:406`): ANTES 17/19 com `obrig9995_fn … e7133f6e`; DEPOIS passa. Agora `salvar_config_loja` está na lista `sigs` (o teste antigo ficava verde mesmo se a função fosse redefinida): afirma `e7133f6e` antes e depois da religada e que a função ainda grava `nasce_dev_*`. Roda tudo numa transação, mas cada arquivo fica no próprio `SAVEPOINT`: se algum recusasse, os dois primeiros já teriam gravado (era o defeito); agora nenhum recusa.
- `tests/integration/obrig-inicio-kanban.test.ts` `sucessor_999700` (`:181`, NOVO; falha contra a migration antiga com `obrig9995_fn … e7133f6e`, passa agora): com `salvar_config_loja` no texto da 999700 e as outras 3 no ANTES, a ida deixa as 3 no DEPOIS e `salvar_config_loja` com o texto inteiro igual (comparado o `pg_get_functiondef` inteiro, não só o md5), 2× no-op; o `_down` recusa e nada muda; texto estranho em `salvar_config_loja` ainda recusa a ida (`obrig9995_fn`).
- Parse real do `psql` do `DO $scl$ … EXECUTE $sql$ … $function$ … $sql$ … $scl$` aninhado: conferido num arquivo de teste mínimo (`pg_temp`, `BEGIN … ROLLBACK`) na cópia local, `-v ON_ERROR_STOP=1 -f`.

## 2. M-1 — `obrig-portas` (7 vermelhos → 41/41)

- **3 pinos** (`tests/integration/obrig-portas.test.ts:727` `registro`, `:746` ida 2×/volta, `:886` `elo_s3c`): a causa é a grade E2 (999720/999730) por cima de `salvar_modelo_bom` (`52dea1d7`) e `salvar_grade_revenda_inicial`; a ida da 995700 recusa esse texto (`obrig9957_fn`, falha segura certa). Os 3 testes medem a 995700 EXATA, então passam a chamar `desfazE2SePreciso(c)` antes (como as outras suítes `obrig-*`: `obrig-trava-pa-pi`, `obrig-importar-integracao`…). **Não mexi nos pinos `OBRIG_5700_MD5`/`md5OuSucessorS3c`:** eles dizem "3º elo = 995700" e são lidos por `s3cViva` e `distribuicao-produto`; o 4º elo (`52dea1d7`) já está pinado em `e2-grade-card-produto.test.ts:29` e `e2-grade-helpers.ts:293`. Foi a opção que o revisor listou ("`desfazE2SePreciso` nesses testes"); conferi o texto de hoje na cópia (`52dea1d7…`, `b0e134aa…`).
- **4 fixtures** (`:253-257`, `:292`, `:469`, `:498`): a grade inicial roda ANTES de o produto existir, como no app (`usePlanejamentoSave.ts`: `salvarGradeRevendaInicial` → `criarProdutoNoCard`). Os 4 criam o card com `criarCard(c, { origem: "revenda" })` (sem produto), rodam a porta e só o 1º (`criacao_em_coluna_exigida`) liga o produto depois (helper novo `ligarProdutoAoCard`, `obrig-helpers.ts:435`; `criarCardComprado` o chama e segue igual para os outros usuários). Nesse 1º teste a grade do card sobrevive à ligação (`[1,1,1]`). A trava `grade_cor_sem_variante` (999730) não foi tocada.

## 3. M-2

`obrig-campos-integracao.test.ts:427` (`freio_com_999600_viva_volta`): depois do `_down` da 999600 com o freio ligado, o `999500_down` com a 999700 viva é tentado, tem de dar `obrig9995_down`, e o estado (md5 das 7 funções + `salvar_config_loja`) não muda. Em seguida `dropObrigSePreciso([999500])` desfaz a 999700 e a 999500 em LIFO, o freio segue ligado, a religada 994000 → 998600 → 999500 → 999600 volta ao DEPOIS.

## 4. M-3 — não alterado (anotado)

O comentário "hoje authenticated so tem UPDATE em mix_id e modelo_id" está na linha 307 de `20261231996000_obrig_trava_direta.sql`, DENTRO do corpo de `_obrig_conferir_direto`: mexer muda o md5 que outras guardas conferem. Não mexi. (A mesma frase também está no cabeçalho da 996000, linha 57, fora do corpo, mas descreve o estado da época; também não mexi.) Anotei a pendência em `docs/regras/seguranca.md` (bullet "Vínculo produto ↔ card só por RPC": comentário velho que fica, sai na faxina com a próxima regeração).

## 5. M-5

`tests/integration/card-nasce-desenvolvimento.test.ts:451-462`: o teste I-1 da (c) cria o produto pelo caminho da tela: `criar_produto_no_card(_familia, _modelo_id, _dados)` (a RPC de `produto-sem-card.ts:30`), com `comoUsuario` (claims) + `SET LOCAL ROLE authenticated` / `RESET ROLE`. Mantidas as duas afirmações originais (REF do produto = REF do card; um número gasto) e acrescentei `modelo_id` do produto = card. Antes: o `UPDATE` direto de `modelo_id`. 8/8.

## 6. Telas M3

`src/lib/config-loja-colab.ts:30`: "Contagem ATUAL = 35 (a lista branca da RPC tem 37; o teste … fixa o 35)" e a lista acrescenta as 3 `nasce_dev_*`. Conferido: `COLUNAS_PAGINA` tem 35 (`node` contando as chaves) e `c_permitidas` da função viva tem 37 (o brief só falava do 32; o "34" do mesmo comentário também estava velho).

## 7. Frase do Manual (aparada na 2ª passada: `23fbaf07`)

- **O que a tela faz hoje** (`usePlanejamentoSave.ts:794-818` + `:1022-1031`): card comprado existente, sem cadastro do produto, com preço a gravar: o banco recusa `card_sem_produto_comprado` (nada grava); a tela refaz o núcleo SEM `_preco` (`:808`), cria o cadastro do produto se houver categoria/grupo (`criarProdutoNoCard`, exige `categoria_principal_id` e o `grupo_id` dela, `:937-940`) e grava o preço pelo passo separado (`gravarPrecoSeparado`), tudo no mesmo Salvar, sem toast. Com o Preço obrigatório na etapa, o núcleo do caminho de volta julga com o preço ainda vazio e a prévia NÃO é refeita (teste "decisão: NÃO refaz a prévia", `tests/unit/preco-comprado-no-nucleo-hook.test.ts`): um Salvar que mexe em outra coisa junto volta com "Para salvar, preencha: Preço" e nada grava.
- **Frase no Manual hoje** (`src/lib/manual/conteudo/criacao.ts:518`): "Se o card ainda não tem cadastro do produto, o Salvar salva o card, cria o cadastro do produto (precisa da categoria preenchida) e grava o preço logo em seguida, tudo de uma vez. Se o Preço é obrigatório nessa etapa, o preço só entra depois que o cadastro nasce; então um Salvar que muda outra coisa junto volta pedindo o Preço e nada é salvo." A frase velha ("salve o preço primeiro") só estava certa para o caso do Preço obrigatório e mal dizia como.
- **Por que tirei o remédio "salve primeiro só o preço, sem mexer em mais nada"** (estava na 1ª versão, `5dd6124f`): NÃO está provado de ponta a ponta. A saída depende de o cadastro poder nascer; sem categoria/grupo a auto-criação não roda, e um Salvar que grava a categoria junto também "mexe em outra coisa" e volta pedindo o Preço. Provado só pelo teste de hook "o produto continua ausente depois do núcleo" + a regra D8 por leitura. **Item aberto para o coordenador: confirmar (na prévia 5190 ou em teste) como quem tem Preço obrigatório + card comprado sem cadastro + categoria vazia consegue sair.** Se for um beco, é bug de produto antigo (existe no site de hoje), não da 999700. `docs/regras/planejamento-sheet.md:218` diz a mesma coisa (frase aparada + aviso "A SAÍDA desse caso NÃO está provada").
- **Tradução `TEXTO_CARD_SEM_PRODUTO_COMPRADO` (`erro-mensagem.ts:552`): NÃO alterada.** Motivo único: o texto não chega a quem usa hoje. O único chamador de `salvar_card_comprado_com_preco` é o Salvar do Sheet e ele captura a recusa (`ehRecusaCardSemProdutoComprado`) antes de qualquer toast. `tests/unit/erro-mensagem-preco-comprado.test.ts:89` o fixa. O `RAISE` do banco também não foi tocado.

## Testes (cópia local, um arquivo por vez, caminho literal, `DATABASE_URL` local) — antes → depois

| arquivo | antes | depois |
|---|---|---|
| `tests/integration/obrig-campos-integracao.test.ts` | 17/19 (`freio_sequencia_real` `:404`, `freio_com_999600_viva_volta` `:423`) | 19/19 |
| `tests/integration/obrig-portas.test.ts` | 34/41 (7) | 41/41 |
| `tests/integration/obrig-inicio-kanban.test.ts` | 16/16 | 17/17 (+`sucessor_999700`) |
| `tests/integration/obrig-inicio-paridade.test.ts` | 4/4 | 4/4 |
| `tests/integration/card-nasce-desenvolvimento.test.ts` | 8/8 | 8/8 |
| `tests/integration/seg-b-vinculo-so-rpc.test.ts` | 18/18 | 18/18 |
| `tests/integration/seg-b-criar-e-ligar.test.ts` | 22/22 | 22/22 |
| `tests/integration/seg-b-card-com-oc.test.ts` | 18/18 | 18/18 |
| `tests/integration/seg-b-item-recebido.test.ts` | 19/19 | 19/19 |
| `tests/integration/seg-b-produto-grade-real.test.ts` | 28/28 | 28/28 |
| `tests/unit/config-loja-colab.test.ts` | 66/66 | 66/66 |
| `tests/unit/erro-mensagem-preco-comprado.test.ts` | — | 10/10 |
| `tests/unit/manual-*.test.ts` (16 arquivos, todos os que existem) | todos verdes (13+44+10+30+30+25+21+7+37+23+26+6+93+24+13+16) | idem, mesmos números |
| as outras 18 `tests/integration/obrig-*.test.ts` (anti-drift, auditoria-valores, colunas-mat, config, envio, envio-reprovado, importar-integracao, massa, passa, preco-comprado(+corrida), preco-produto-acabado(+corrida), regua, saida, trava-direta, trava-pa-pi, trava-rpc) | (revisão: verdes) | todas verdes, 18 arquivos |

| as 13 suítes que importam `lossg-helpers` (que também aplica/lê o arquivo da 999500: `bxe-detector`, `config-loja-salvar`, `corvo-transicoes`, `explosao-conferencia`, `explosao-gravadores`(-corrida), `fechamento-guarda-preco`, `loss-geral`(-400000/-410000/-440000), `loss-tecido`, `urg-a3-extrato`) | com o arquivo da 999500 da BASE: 165 testes vermelhos | com o arquivo editado (HEAD): os MESMOS 165 vermelhos, mesmos nomes (diff vazio); os outros passam igual |

(O "antes" de `obrig-inicio-kanban`/`paridade` foi medido com o arquivo da 999500 de `HEAD` posto de volta por um instante, já com a mudança guardada no scratchpad; o arquivo editado foi restaurado e conferido por `git diff` antes de qualquer outro teste.) Saídas em `/private/tmp/claude-501/s/466887887068/scratchpad/c1/` (`antes-*.txt`, `dep-*.txt`, `depois-int.txt`).

`npm run build` OK (23 s, duas vezes: antes do commit 1 e antes do commit 4); `npx tsc --noEmit 2>&1 | grep TS2304` vazio nas duas.

## Preocupações

1. **DESVIO do brief no M-1 (o coordenador precisa aceitar).** O brief dizia "atualize os pinos"; não atualizei `OBRIG_5700_MD5`/`md5OuSucessorS3c`. Nenhum pino resolve o `:742` (a ida da 995700 RECUSA o texto da grade E2, `obrig9957_fn`; é a falha segura certa), então desfiz a E2 antes (`desfazE2SePreciso`), que é a outra opção que o revisor listou. Consequência: `OBRIG_5700_MD5` continua com o 3º elo; quem comparar `salvar_modelo_bom` com a 999730 viva usando `md5OuSucessorS3c` ainda não enxerga o 4º elo (nenhuma suíte faz isso hoje; as e2-grade têm o pino próprio).
2. **Saída do caso "Preço obrigatório + card comprado sem cadastro + categoria vazia" NÃO provada** (item 7). Tirei do Manual e da regra a instrução "salve primeiro só o preço"; o Manual agora diz só o que está provado. Falta alguém exercitar na prévia 5190 (ou escrever o teste) como o usuário sai desse caso; se for beco, é bug antigo do site de hoje, não da 999700. Não bloqueia o deploy por si só (a frase nova é verdadeira), mas é pergunta ao dono/revisor.
3. **13 suítes `lossg-helpers` já estavam vermelhas na BASE e seguem iguais** (165 testes, mesmos nomes antes e depois da minha mudança; medidas com o arquivo da 999500 da BASE posto de volta por um instante e o editado restaurado e conferido por `git diff`). Causa que vi na primeira (`loss-geral-400000`): o harness dessas suítes tenta desfazer a 450000 na cópia e o `_down` dela recusa com `lossg450_down` ("2 linha(s) de aviamento de CAD já cortado…") por DADOS da cópia local, não por código. Não mexi em nada disso; fica para a faxina/dono decidir se a cópia local é limpa ou se essas suítes ganham o mesmo `desfazer…SePreciso` das `obrig-*`.
4. **I-1 vale só para o texto `e7133f6e`.** Se a 999700 for refeita antes do deploy (md5 novo de `salvar_config_loja`), a guarda da 999500 volta a recusar na religada do freio; o teste `freio_sequencia_real` pega, e o md5 está em 3 lugares (guarda, `$pos$`, `DO $scl$`) mais o cabeçalho. Fora a 999700, nada mais redefine `salvar_config_loja` depois da 999500.
5. **Prova em transação única.** O harness aplica cada arquivo no próprio `SAVEPOINT` da mesma transação do teste; a produção roda cada arquivo no próprio `COMMIT`. A lógica da guarda é a mesma, mas o "sem gravar pela metade" é provado pela ausência de recusa, não por commits reais (não rodei `psql -f` com `COMMIT` na cópia, regra do brief).
6. M-3 ficou como no brief (dentro do corpo da função, não mexi): faxina.
7. Suítes que não rodei: o resto de `tests/integration` que não importa `obrig-helpers` nem `lossg-helpers` (a mudança em `obrig-helpers.ts` é só um export novo, e `criarCardComprado` tem o mesmo efeito).
8. **Este relatório fica só em disco**, não commitado (`.superpowers/` é ignorado pelo git; não forcei o `add`).
