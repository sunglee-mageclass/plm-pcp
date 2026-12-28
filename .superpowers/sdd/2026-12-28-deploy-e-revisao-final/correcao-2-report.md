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
