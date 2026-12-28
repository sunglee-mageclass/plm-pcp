# Correção 2 — card comprado sem cadastro + Preço obrigatório (relatório)

Worktree `deploy-e`, branch `deploy-e/integra`. Só tela; nada em `supabase/`; nenhum subagente.

## Status: CÓDIGO PRONTO E TESTADO; PROVA NO NAVEGADOR **NÃO FEITA** (parei no limite de turno da REGRAS.md; passagem no fim)

## Commits (todos com o rodapé `Co-Authored-By: Claude Sonnet 5.5`)
| hash | o que |
|---|---|
| `4b2e1b3b` | teste de integração: a nova ordem da tela (criar o cadastro pela Categoria do rascunho → salvar com preço), PA e PI, com e sem REF |
| `53c64853` | a correção na tela (módulo novo, passo no Salvar, dica na recusa, Manual, regra da área, testes de unidade) |
| `b6489b01` | achado de segurança do coordenador: o `rev` relido só passa com o incremento EXATO do caso; outra pessoa gravando no meio vira P0409; testes de integração dos 3 casos de REF e do "outra pessoa no meio" |
| (este arquivo) | relatório |

## O que mudou (arquivo:linha)
- `src/components/planejamento/planejamento-detail/cadastro-antes-do-preco.ts` (NOVO): `decidirCadastroAntesDoSalvar` (pura: quando criar antes / só pedir a Categoria / não mexer), `revDepoisDeCriarCadastro` (pura: aceita só o rev esperado), `compradoTemCadastro` e `lerRevDoCard` (leituras que LANÇAM no erro), `criarCadastroAntesDoSalvar` (outra família → não cria; REF do card, senão a digitada, senão a do produto), `dadosDoCadastro`, os textos.
- `usePlanejamentoSave.ts:777-825`: o passo novo, DENTRO do ramo do card existente, depois do `montagemPreco`/`exigidosObrig` e ANTES da prévia dos obrigatórios e do núcleo. Cria o cadastro (`criar_produto_no_card`, mesma RPC do botão e da auto-criação), invalida `pa-produto-modelo`, `plan-comprado-produto`, `plan-kanban-cond`, relê o `rev` e segue com ele em `:855` e `:869` (`revBase: revBaseSalvar`, os dois chamadores do núcleo). `:800` tira a `ref` vazia do cabeçalho (senão apagaria a REF que o vínculo acabou de copiar para o card). `:805` erro de criação/leitura PARA com `etapaFalha = "cadastro"`; `:1642` mostra "Não foi possível criar o cadastro do produto — nada foi salvo…" (texto do botão B). `:982` o sucesso mantém o aviso "produto criado" (`autoProduto`).
- Dica na recusa: `usePlanejamentoSave.ts:347,1119,1422` (estado `dicaCadastro`, ref `dicaCadastroRef`), toast com a dica no `onError`; `AvisoObrigatorios.tsx` ganhou a prop `dica` (só na RECUSA, nunca no aviso fixo); `PlanejamentoDetail.tsx:1376,2873` liga os dois.
  - Sem grupo/Categoria no rascunho: "Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar." (só quando a falta é o Preço).
  - Cadastro criado neste Salvar e o resto não passou: "O cadastro do Produto Acabado foi criado. Agora digite o Preço e salve de novo."
- Manual: `src/lib/manual/conteudo/criacao.ts:518` (a frase "volta pedindo o Preço e nada é salvo" era o comportamento antigo; trocada). Regra da área: `docs/regras/planejamento-sheet.md:218` (o "⚠️ não provado" virou a descrição da saída).
- `tests/unit/obrigatorios-salvar-tela.test.ts` (M-6): a âncora do JSX do aviso aceita a prop `dica`.

## Quando o passo roda (guardas, todas em `decidirCadastroAntesDoSalvar`)
Card EXISTENTE comprado, origem salva = origem do rascunho, prévia sabe o que o card exige (config carregada), algum campo de PREÇO exigido e NÃO cumprido no card salvo, `podeEditarPlanejamento`, módulo ligado (Importado também exige o Produto Acabado, como a auto-criação), Importado com nome, e **este Salvar não grava a grade do comprado**. Fora disso o Salvar é exatamente o de antes (a auto-criação de DEPOIS do núcleo segue igual; só o Preço-obrigatório muda a ordem).

## Provado no banco (cópia local, sem supor) — o `rev` ao criar o cadastro
Medido nos 6 casos (PA e PI × 3): card SEM REF = **+1** (o vínculo copia a REF do produto); card COM REF = **+0**; card sem REF com REF digitada no rascunho (a tela manda a digitada) = **+1**. Com o rev congelado antes, o Salvar dá `P0409`; com o relido, passa, e a REF do card = REF do produto. A tela só aceita o rev relido se for EXATAMENTE `congelado + (card já tinha REF ? 0 : 1)`; senão `P0409` sintético e o fluxo de recarregar/juntar/tentar de novo que já existe roda. Prova do "outra pessoa grava no meio": 4 casos (PA/PI × com/sem REF) mostram que o rev relido nunca bate com o esperado e que salvar com o rev congelado dá `P0409`.

## Testes (um arquivo por vez, `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`)
| arquivo | antes | depois |
|---|---|---|
| `integration/obrig-comprado-sem-cadastro-sem-categoria` | 5 | **15** (+6 nova ordem, +4 outra pessoa no meio) |
| `integration/obrig-preco-comprado` | 42 | 42 |
| `integration/obrig-campos-integracao` | 19 | 19 |
| `integration/obrig-portas` | 41 | 41 |
| `integration/obrig-inicio-kanban` | 17 | 17 |
| `integration/card-nasce-desenvolvimento` | 8 | 8 |
| `unit/cadastro-antes-do-preco` (novo) | — | **21** (decisão, rev exato, textos, âncoras de ordem no hook) |
| `unit/obrigatorios-salvar-tela`, `produto-sem-card`, `preco-comprado-no-nucleo-hook`, `obrigatorios-salvar-hook`, `manual-estrutura` | verdes | 56, 21, 46, 23, 7 (verdes) |

`npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio. Tudo no estado final (`b6489b01`).

## Preocupações / achados
1. **PA não grava o preço no MESMO Salvar** (o brief pedia "no mesmo Salvar" para PA e PI). Sem cadastro a tela do PA nem mostra os campos de preço/markup (`RevendaSetores.tsx:119,254`; `PlanejamentoDetail.tsx:788` deixa `revendaSaveRef` nulo). PA: o 1º Salvar cria o cadastro, o Sheet FICA ABERTO com o rascunho (o botão "Criar produto acabado" fecha e perde), os campos de preço aparecem e a recusa diz "digite o Preço e salve de novo"; o 2º Salvar grava Categoria + preço. PI: um Salvar só. Não alarguei os campos do PA (mudaria todo card PA sem cadastro).
2. **Salvar que grava a GRADE do comprado no mesmo momento NÃO usa o passo novo** (continua preso nesse caso estreito). Motivo: com o cadastro criado antes, a grade do mesmo Salvar seria espelhada num produto sem variantes e o banco poderia recusar `grade_cor_sem_variante`. Não testado no banco; a escolha foi a que não piora nada.
3. **Janela residual do `rev`** (a opção forte fica para depois, mexe no banco): o aceite exato fecha o caso "outra pessoa grava no meio" nos 4 casos medidos, mas a leitura da REF do card e a criação são duas chamadas; uma gravação alheia que escreva a REF do card exatamente entre as duas é indistinguível. Sugestão: `criar_produto_no_card` devolver o rev novo, ou o Salvar mandar o `_rev_base` para a criação.
4. Config da prévia ainda carregando (`exigidos` nulo): o passo não roda e o Salvar é o de antes (o banco decide). Card com produto da OUTRA família: o passo não cria (a auto-criação de depois avisa, como sempre).
5. Se o Salvar cair no P0409 de verdade depois da criação, o retry entra de novo com o cadastro já existente (segue direto) mas perde o aviso "cadastro criado" (detalhe).
6. Não toquei em `tests/integration/*-helpers.ts`, `seg-*`, `lacrado-*`, `pa-prazo-*`. O harness 2 commitou seus `lacrado-*` antes (`bb768b04`); a árvore está limpa.

## NÃO TESTADO: navegador (obrigatório no brief)
Nenhum print em `correcao-2-prints/`; o Debugger (5199) NÃO foi subido; nada a descer. Existe `debugger/palco/atual.json` (um palco já criado por outra rodada: `palco.sh criar` recusa com ele ativo; conferir de quem é antes de mexer).

## PASSAGEM (para quem faz o navegador)
- Feito: tudo acima, verde, commitado. Falta: item 7 do brief.
- Roteiro: `"/Users/sunglee/PLM + Criação/debugger/servidor.sh" subir "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e"` (porta 5199; o script exige o CAMINHO da worktree); palco/loja de teste descartável em `debugger/palco.sh` (credenciais em `debugger/palco/atual.json`, não imprimir); Playwright pronto em `debugger/multiusuario.mjs` (`abrirUsuarios`, `irPara`, `print`). Nunca Ave Rara; nunca 5173/5190/5191.
- Montar o caso (SQL na cópia local, como `prepararLoja`/`palco` de `tests/integration/obrig-helpers.ts`): módulos PA e PI ligados; Preço (`preco_venda_preenchido`) exigido a partir de `em_modelagem` no fluxo comprado (`colunasComprado`); o usuário do navegador com a permissão `criacao_planejamento:preco_venda` (como `darPreco` no teste); 1 card `origem='revenda'` e 1 `origem='importado'`, sem cadastro (sem linha em `produtos_acabados`/`produtos_importados`), sem Categoria, em `em_modelagem`, "antigos" (`vencerMarcador`).
- PI: abrir o card no Sheet de `/criacao/planejamento`, escolher a Categoria, digitar o preço, Salvar → esperado: UM Salvar, Sheet aberto, toast "produto criado", cadastro + categoria + `preco_venda` no banco. PA: Salvar com a Categoria → cadastro criado, Sheet aberto, campos de preço aparecem, aviso com "O cadastro do Produto Acabado foi criado. Agora digite o Preço e salve de novo."; digitar o preço e Salvar → grava. Também: card sem Categoria → recusa com "escolha a Categoria".
- Conferir no banco (`psql postgresql://postgres:postgres@127.0.0.1:54422/postgres`): `modelos.categoria_principal_id`, `preco_venda`, `ref` = REF do produto, e a linha em `produtos_*`. Prints em `.superpowers/sdd/2026-12-28-deploy-e-revisao-final/correcao-2-prints/`. No fim `servidor.sh descer` e `palco.sh apagar` (se criou).

---

## Rodada 1 (revisor forte: RESSALVAS) — commit `62a2ae90`
Só tela; nada em `supabase/`; não toquei em `lacrado-*`, `fechamento-*` nem na porta 5199 (o navegador é de outro agente).

### I-1 — o P0409 ainda podia ser furado (REF gravada por outra pessoa no meio) — CORRIGIDO
- `cadastro-antes-do-preco.ts`: `lerCardEProdutoDepoisDeCriar` relê, DEPOIS da criação, `rev` + `ref` do card (uma consulta em `modelos`) e a `ref` do produto criado (`produtos_*` pelo `modelo_id`, em paralelo); erro lança. `conferirCardDepoisDeCriarCadastro` (pura, substitui `revDepoisDeCriarCadastro`) só devolve o `rev` quando as DUAS condições valem: (a) REF do card = REF do produto (as duas preenchidas, comparadas aparadas); (b) `rev` = congelado + (card já tinha REF ? 0 : 1). Qualquer outra coisa = `null`.
- `usePlanejamentoSave.ts:~808-825`: usa essa conferência; `null` (ou a releitura falhar) = P0409 sintético, o fluxo de recarregar/juntar/tentar de novo que já existe roda. Inclui a REF NÃO copiada para o card (REF travada pela Integração, `enviado_cad`): card sem REF ≠ produto → P0409 (lado seguro).
- **Confirmado: no Salvar seguinte o card já tem cadastro e segue o caminho normal.** O passo novo decide "criar/pedir Categoria" pelo Preço ainda exigido e então lê `compradoTemCadastro`; com cadastro de pé (`true`) não cria nada, não grava dica e a execução cai direto na prévia e no `salvar_card_comprado_com_preco` com o rev relido (o retry automático do P0409 reentra no `mutationFn` do zero, com o rev novo). Provado no banco: depois da criação o Salvar com preço passa (os 6 casos "nova_ordem_da_tela").
- Testes de integração (`obrig-comprado-sem-cadastro-sem-categoria`, 15 → **17**): `outra_pessoa_grava_a_REF_no_meio` para PA e PI — a outra pessoa grava `ref` + outro campo entre a leitura da REF e a criação; o banco mostra rev relido = congelado + 1 (PARECE o esperado), `card.ref = REF-DA-OUTRA` ≠ `produto.ref`; `conferirCardDepoisDeCriarCadastro` com os valores REAIS do banco = `null`; o Salvar com o rev congelado dá `P0409`. Nos 6 casos "nova_ordem_da_tela" a mesma função, com os valores reais, aceita exatamente o `rev` que o banco produziu.
- **Resta, sem conserto possível na tela** (confirmado pelo teste): nesse mesmo cenário raro o cadastro JÁ nasceu com uma REF gerada diferente da que a outra pessoa gravou no card (o vínculo não sobrescreve REF de card). O P0409 impede a perda da gravação alheia, mas card e produto ficam com REFs diferentes até alguém corrigir a REF. Fechar de verdade = banco (a criação usar a REF do card dentro da própria transação / devolver o rev), já anotado para depois do Deploy E.

### M-1 — leitura de conferência que falha dizia "Não foi possível criar o cadastro" — CORRIGIDO
Etapa nova `cadastro-leitura` (`marcarEtapa`): `compradoTemCadastro`, `outraFamiliaTemProduto` e `lerRefDoCard` (as leituras ANTES de criar) marcam essa etapa; só a RPC `criar_produto_no_card` marca `cadastro`. O `onError` mostra "Não foi possível conferir o cadastro do produto — nada foi salvo. Tente de novo." (ou o texto próprio de `ErroLeituraRefCard`). O Salvar continua parando; nunca decide "vazio" de leitura que falhou. Cobertura: unit (texto sem "criar", `marcarEtapa`) + âncoras de fonte no hook.

### M-2 — a dica mandava digitar o Preço a quem não pode — CORRIGIDO
`podeDigitarPreco = podeEditarPreco || podeEditarPrecoAtacado` (as mesmas permissões que o Salvar do comprado já usa; `PlanejamentoDetail` as passa ao hook). `textoCadastroCriadoAgora(tela, faltaPreco, podeDigitarPreco)`: sem a permissão e com o Preço faltando → "O cadastro do … foi criado. O Preço precisa de quem pode editá-lo."; e `textoEscolhaCategoria(podeDigitarPreco)`: sem a permissão → "Escolha a Categoria: o cadastro do produto é criado no Salvar. O Preço precisa de quem pode editá-lo." Cobertura: unit.

### Conferência (um arquivo por vez, `DATABASE_URL` local; estado `62a2ae90`)
| arquivo | resultado |
|---|---|
| `integration/obrig-comprado-sem-cadastro-sem-categoria` | **17** (era 15) |
| `integration/obrig-preco-comprado` / `obrig-campos-integracao` / `obrig-portas` / `obrig-inicio-kanban` / `card-nasce-desenvolvimento` | 42 / 19 / 41 / 17 / 8 (iguais) |
| `unit/cadastro-antes-do-preco` | **26** (era 21) |
| `unit/obrigatorios-salvar-tela`, `produto-sem-card`, `preco-comprado-no-nucleo-hook`, `obrigatorios-salvar-hook`, `manual-estrutura` | 56, 21, 46, 23, 7 |

`npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio (0).

### Decisões do coordenador (não mexidas)
PA continua com dois Salvar; Salvar com grade fica fora do passo novo; devolver o rev pela RPC fica para depois do Deploy E.

### Preocupações
1. A REF divergente no cenário raro (acima) só fecha no banco; a tela só evita a perda da gravação alheia.
2. A prova no navegador do item 7 segue com o outro agente (5199); não foi refeita aqui. Com a dica nova e a etapa `cadastro-leitura`, o roteiro de navegador deve conferir também: (a) usuário sem a permissão de Preço vê "precisa de quem pode editá-lo"; (b) PI com Categoria + preço = um Salvar só.

---

## Rodada 2 (achados do navegador: concerns 1 e 5) — commit `548c8557`
Só tela; nada em `supabase/`. O prefixo "Nada foi salvo." do toast de `ErroLeituraRefCard` (`3a786755`, M-3 da re-revisão) ficou como está.

### 1) Importado SEM Categoria e COM preço digitado — CORRIGIDO (decide ANTES do servidor)
- Causa (lida no código e vista no navegador, `pi-sem-categoria-com-preco-01/02`): a prévia dá o Preço por cumprido (está no `_preco`), a função nova recusa `card_sem_produto_comprado`, o caminho de volta salva o núcleo sem mudança (rev 1) e o passo de preço lança "Crie o cadastro no Produto Importado…" → toast "O card foi salvo, mas o preço NÃO". Enganoso duas vezes.
- `usePlanejamentoSave.ts` (passo do cadastro, depois do `compradoTemCadastro`): decisão "pedir Categoria" + cadastro ausente + `montagemPreco.preco` (preço digitado) → lança `RecusaEsperadaError("Nada foi salvo. <dica>")` ANTES de qualquer chamada de gravação (a prévia, o núcleo e a função nova nem rodam). A dica é a de sempre (`Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar.`) ou a variante de quem não pode editar o Preço. O lançamento fica FORA do `try` que marca a etapa (senão virava "não foi possível criar o cadastro").
- **PA, mesmo caso:** não existe PA com preço digitado e sem cadastro (`revendaCongelada` nulo → `montarPrecoComprado` devolve SEM_PRECO; os campos de preço só aparecem com o cadastro). No PA a recusa continua sendo a da prévia ("Para salvar, preencha: Preço" + a mesma dica), já provada no navegador (`pa-sem-categoria-01-recusa`). Teste novo prova as duas coisas.
- Sem preço digitado nada mudou (a prévia recusa e leva a dica). Config da prévia ainda carregando (`exigidos` nulo): o passo não roda e o Salvar é o de antes (o texto antigo ainda pode aparecer nessa janela curta, só no Importado).

### 2) Categoria ESCOLHIDA sem Grupo — CORRIGIDO (a criação continua exigindo Grupo)
- `cadastro-antes-do-preco.ts`: a decisão ganhou `motivo` (`sem_categoria` | `sem_grupo`) e o parâmetro `categoriaConhecida` (a Categoria do rascunho foi achada na lista; lista ainda carregando = não decide, em vez de acusar "sem Grupo" sem saber). `textoPedirCategoria`: `sem_grupo` → "A Categoria escolhida não tem Grupo: ligue-a a um Grupo no cadastro de Categorias para o cadastro do produto ser criado." (sem a permissão de Preço, acrescenta "O Preço precisa de quem pode editá-lo."); `sem_categoria` → o texto de antes.
- A regra de criação (Grupo + Categoria) não mudou.

### Também
- Manual (`criacao.ts:518`) e `docs/regras/planejamento-sheet.md:218` dizem os dois comportamentos novos.
- `tests/unit/preco-comprado-no-nucleo-hook.test.ts`: o teste `preco_exigido_junto_passa` modelava o Importado COM cadastro sem declarar (o mock não tinha o produto) e passou a falhar com a parada nova — exatamente o caso que o banco recusaria; agora declara `h.produtoImportado = true`. Não é afrouxamento: a função nova só passa com cadastro.

### Conferência (um arquivo por vez, `DATABASE_URL` local; estado `548c8557`)
| arquivo | resultado |
|---|---|
| `unit/cadastro-antes-do-preco` | **30** (era 26: +motivo sem_categoria/sem_grupo, categoria desconhecida, os 2 textos novos, âncoras) |
| `unit/preco-comprado-no-nucleo-hook` | **50** (era 46: +PA sem cadastro sem preço, +3 do hook: PI sem Categoria com preço PARA, Categoria sem Grupo, PA recusa da prévia) |
| `unit/obrigatorios-salvar-tela` / `obrigatorios-salvar-hook` / `produto-sem-card` / `manual-estrutura` | 56 / 23 / 21 / 7 |
| `integration/obrig-comprado-sem-cadastro-sem-categoria` | **17** (iguais; o banco não mudou) |

`npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio (0).

### Preocupações
1. O navegador não foi refeito nesta rodada (nenhum agente na 5199): a prova de que o toast mudou é só por teste de hook (a mensagem sai do `mutationFn` e o `onError` genérico a mostra como no caso do NCM). Vale conferir no navegador: PI sem Categoria COM preço (esperado: toast "Nada foi salvo. Para gravar o preço, escolha a Categoria…", rev inalterado) e uma Categoria sem Grupo (`Categoria M1…` da loja de teste).
2. A parada leva só o toast (não há aviso fixo na barra para ela: o preço digitado cumpre o Preço, então a lista de faltas vem vazia); se o dono quiser a dica persistente na barra, é ajuste de tela à parte.
3. Os pontos já registrados seguem: REF divergente no cenário raro (banco), PA em dois Salvar, grade fora do passo novo.
