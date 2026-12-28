# Correção 2, rodada 2 — re-revisão de escopo (commit `548c8557`)

Revisor de tarefa, somente leitura. Worktree `deploy-e`, branch `deploy-e/integra`. O pacote `review-correcao-2-r2.diff` é idêntico a `git show 548c8557`, e `src/`, `tests/` e `docs/` não mudaram de lá até o HEAD. Não existe `.claude/equipe/revisor-de-tarefa.md`; valeu o `projeto.md` do workspace. Sem mudança de banco (nada em `supabase/`), então não é caso do `equipe:revisor-forte`.

## Veredito: APROVA

## Resumo
Os dois casos ficaram resolvidos. O Importado sem Categoria e com preço digitado para antes do servidor, com "Nada foi salvo." verdadeiro. A Categoria sem Grupo tem texto próprio e a regra de criação (Grupo + Categoria) não mudou. A parada só dispara onde o servidor recusaria de qualquer jeito, e a mudança em `preco_exigido_junto_passa` é legítima (a RPC real recusa o caso antigo). Nenhum achado CRÍTICO nem IMPORTANTE; só 4 MENORES.

## Contra a tarefa

### 1. Os 2 casos ficaram resolvidos? — SIM
- **PI sem Categoria + preço digitado: feito.**
  - `usePlanejamentoSave.ts:799` marca `pararSemCategoria` quando a decisão é "pedir Categoria", o cadastro não existe (`!temCadastro`, leitura fresca em `:792`) e há `montagemPreco.preco`. `:817` lança `RecusaEsperadaError("Nada foi salvo. …")` FORA do `try` (`:793-815`), então não vira "Não foi possível criar o cadastro". O lançamento vem antes da prévia, do núcleo e da função nova (`:821` em diante).
  - Esse caminho não grava nada. Entre o início do `mutationFn` e `:817` só há leituras: `lerGradeServidorComprado` (`:605`), `conferirCategoriaAcessorioPedido` (`:663`) e `compradoTemCadastro` (`:792`). O passo da Peça Teste só roda DEPOIS do núcleo, e o ramo "só Peça Teste" (`:455-459`) devolve antes. "Nada foi salvo" é verdade.
  - O toast sai pelo `onError` genérico. `faltasObrig` dá `null` porque não é `FaltamObrigatoriosError` nem `etapaFalha === "nucleo"`. `textoErroSalvarCard` e `textoGradeForaProporcaoDoErro` devolvem `null` para esse erro. `mensagemErro` devolve a própria mensagem do `RecusaEsperadaError` (`erro-mensagem.ts:1649`), o mesmo caminho do NCM. Sem retry de P0409 (o erro não tem `code`).
  - Teste `rodada2_pi_sem_categoria_com_preco` (`preco-comprado-no-nucleo-hook.test.ts:316`): `RecusaEsperadaError`, texto exato, zero chamadas a `salvar_card_comprado_com_preco`, `salvar_card_planejamento` e `criar_produto_no_card`.
  - PA: o argumento da executora vale. `montarPrecoComprado` devolve `SEM_PRECO` quando `revendaCongelada` é nulo (`usePlanejamentoSave.ts:1807-1815`), então não existe PA sem cadastro com preço digitado. A recusa continua sendo a da prévia, com a mesma dica. O teste `rodada2_pa_sem_cadastro` (`:331`) cobre.
- **Categoria sem Grupo: feito.**
  - `cadastro-antes-do-preco.ts:79-82`: `sem_categoria` → `sem_grupo` → `criar`. A regra de criação não mudou: `criar` continua exigindo `grupoId` E `categoriaId`, e `grupoId` vazio (`""`, `null`, `undefined`) cai em `sem_grupo`. O texto próprio está em `:19`/`:22`. O cadastro de Categorias de Produto (`cadastro.atributos.tsx:322-324`) tem o campo Grupo, então a instrução é executável.
  - O teste `rodada2_categoria_sem_grupo` (`:324`) prova o texto e que nada vai ao servidor.
- Observação: o item numerado 5 de `correcao-2-navegador.md` é efeito colateral de navegação do próprio agente. A Categoria sem Grupo vem da "Observação sobre a loja de teste", no fim do arquivo. Revisei o caso pelo conteúdo, não pelo número.

### 2. A parada nova não pega caso que antes salvava certo — CONFIRMADO
- A parada só roda dentro de `decisao.acao !== "nao"` (`:786`). Isso exige card EXISTENTE comprado, origem salva = rascunho, a prévia sabendo o que o card exige, Preço exigido e NÃO cumprido no card salvo, sem grade comprada no mesmo Salvar, e permissão de editar o Planejamento (`cadastro-antes-do-preco.ts:60-78`).
- **Card que JÁ tem cadastro:** `:792` lê o cadastro fresco. Com cadastro, `!temCadastro` é falso e nem a dica nem a parada entram. O Salvar segue como antes (prévia → função nova). O teste `preco_exigido_junto_passa` (`:306`, agora com cadastro declarado) cobre: 1 chamada à função nova, sem recusa.
- **Card próprio (interno):** `decidirCadastroAntesDoSalvar` devolve `nao` para `origem` diferente de revenda/importado (`:60-62`), e `montagemPreco` é `SEM_PRECO` fora do comprado (`usePlanejamentoSave.ts:763-765`). Teste de unidade em `cadastro-antes-do-preco.test.ts:50-54`.
- **Só dispara onde o servidor recusaria de qualquer jeito.** `montagemPreco.preco` só é não nulo com algo a gravar. A função nova recusa `card_sem_produto_comprado` quando não há produto ligado (`20261231998900_*.sql:132-134`), e a cópia local tem as duas funções. Então a parada não bloqueia um Salvar que o servidor aceitaria.
- `categoriaConhecida` (lista de Categorias ainda carregando) devolve `nao` em vez de acusar "sem Grupo" sem saber (`:80`). A lista (`usePlanejamentoOpts`, `categorias_produto`) não é filtrada, então `!cat` só ocorre durante a carga.
- Nenhum uso órfão dos nomes trocados (`textoEscolhaCategoria` saiu do import do hook e não é mais usado nele; só o arquivo do módulo e os testes o usam).

### 3. Mudança em `preco_exigido_junto_passa` — LEGÍTIMA, não é afrouxar
- O teste modelava o Importado COM Preço exigido, preço digitado e sem Categoria, e a função nova do mock "passava". O mock tem `produtoImportado: false` como padrão (`montar`, `:120`), então o teste nunca declarou que o card tinha cadastro.
- Na RPC real, esse caso é recusado: `20261231998900_*.sql:130-134` faz `SELECT … FROM produtos_importados` e, com `v_prod IS NULL`, `RAISE 'card_sem_produto_comprado'`. Conferi na cópia local, só leitura, que `salvar_card_comprado_com_preco` e `_salvar_card_comprado_com_preco_core` existem com os 12 argumentos.
- A linha nova (`:308`, `h.produtoImportado = true`, depois do `montar`) mantém a intenção original do teste ("o caso que motivou a 9B": preço exigido + digitar o preço + mudar outra coisa = passa pela função nova). A assertiva não foi enfraquecida. O caso SEM cadastro agora tem teste próprio (`rodada2_pi_sem_categoria_com_preco`) com resultado oposto. Só esse teste do arquivo precisava da mudança: os outros ou não têm Preço obrigatório (`exigidos` nulo → `nao`) ou já declaram `produtoImportado`.

### 4. Texto em português simples; "Nada foi salvo" — OK
- "Nada foi salvo. Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar." e "Nada foi salvo. A Categoria escolhida não tem Grupo: ligue-a a um Grupo no cadastro de Categorias para o cadastro do produto ser criado." São frases curtas, sem sigla nem código, e dizem o que fazer. Nenhum texto desta rodada diz que o card foi salvo (o teste confere `not.toMatch(/foi salvo, mas/)`).
- Revisei também os outros "nada foi salvo" do mesmo fluxo (`:1657`, `cadastro-antes-do-preco.ts` `TEXTO_FALHA_CONFERIR_CADASTRO`, etapa `cadastro`). Todos saem de falhas ANTES de qualquer gravação do card (leituras, ou a RPC de criar, atômica), então são verdadeiros.
- Manual (`criacao.ts:518`) e `docs/regras/planejamento-sheet.md` dizem os dois comportamentos novos, sem contradizer o que o código faz.

### `## Não fazer` / escopo
Só tela, Manual, regra da área e testes. Nada em `supabase/`, nada de `lacrado-*`, nada fora do passo do cadastro.

## Achados
Nenhum CRÍTICO. Nenhum IMPORTANTE.

### MENOR (não abre nova rodada)
- **M-1 — a parada só aparece como toast** (`usePlanejamentoSave.ts:817`, `PlanejamentoDetail.tsx:2871-2873`). O preço digitado cumpre o Preço, então a barra de "obrigatórios" fica vazia, e a dica fixa não tem onde aparecer. Cenário: a pessoa perde o toast (some em poucos segundos), a barra não diz nada, e ela clica Salvar de novo e vê o mesmo toast. Nada se perde, mas é frágil. A executora já registrou isso. É decisão do dono (aviso fixo na barra) e não deve bloquear.
- **M-2 — a parada também barra o Salvar de quem edita só campos obrigatórios junto com o preço** (`:799`, `:817`). Leitura do código, não executada. Antes, com Preço exigido, preço digitado e sem cadastro, um Salvar que mexesse só em outro campo obrigatório (por exemplo NCM) passava pela regra D8/R3 do núcleo no caminho de volta. Salvava o NCM e dizia "o card foi salvo, mas o preço NÃO". Agora nada é salvo até escolher a Categoria. É coerente com o pedido (parar antes, sem dizer que salvou) e o texto é honesto, então não conto como regressão. Vale o dono saber.
- **M-3 — texto "sem permissão de Preço" de `textoNadaSalvoPedirCategoria` é inalcançável** (`cadastro-antes-do-preco.ts:27`, chamado em `usePlanejamentoSave.ts:799`). A parada exige `montagemPreco.preco`, que só existe com permissão de preço (`:1790-1797`, `:323`), então `podeDigitarPreco` é sempre verdadeiro ali. É código sobrando e inofensivo; o teste de unidade só prova o texto, não um caminho real.
- **M-4 — lista de Categorias ainda carregando com Categoria já escolhida** (`cadastro-antes-do-preco.ts:80`) devolve `nao`, e o Importado com preço digitado cai no caminho antigo (texto "o card foi salvo, mas o preço NÃO"). A janela é curta (a lista carrega ao abrir o Sheet) e é a mesma que a executora já descreveu para a config da prévia. Antes dessa rodada esse caso também ia ao servidor, então não é regressão.

## O que verifiquei
- Li `correcao-2-navegador.md`, a "Rodada 2" de `correcao-2-report.md` e o diff inteiro de `548c8557`, e o código atual de `usePlanejamentoSave.ts` (`:440-470`, `:500-530`, `:655-700`, `:740-900`, `:1395-1700`, `:1786-1830`), `cadastro-antes-do-preco.ts` inteiro, `erro-mensagem.ts` (`mensagemErro`, `textoErroSalvarCard`), `obrigatorios/erro.ts` (`faltasDoErro`), `grade-comprado-ui.ts` (`textoGradeForaProporcaoDoErro`), `usePlanejamentoOpts` (lista de Categorias) e `cadastro.atributos.tsx` (Grupo da Categoria).
- Na cópia local (`127.0.0.1:54422`, só `SELECT`): `salvar_card_comprado_com_preco` e `_salvar_card_comprado_com_preco_core` existem; o texto `card_sem_produto_comprado` está na migration `20261231998900_*.sql:15,133,230`. `/tmp/dburl.txt` não foi usado.
- Testes rodados por mim, um arquivo por vez, caminho literal, `DATABASE_URL` local: `tests/unit/cadastro-antes-do-preco.test.ts` 30 de 30; `tests/unit/preco-comprado-no-nucleo-hook.test.ts` 50 de 50; `tests/unit/manual-estrutura.test.ts` 7 de 7; `tests/unit/obrigatorios-salvar-hook.test.ts` 23 de 23.
- `git status` limpo; nenhum arquivo meu fora este relatório.

### O que NÃO verifiquei
- **Navegador:** os dois textos só têm prova por teste de hook com mock mais a leitura do `onError`. Nenhum agente está na 5199, e eu não subi servidor. Recomendo o agente de navegador repetir só dois casos na loja de teste: (a) PI sem Categoria COM preço digitado (esperado: toast "Nada foi salvo. Para gravar o preço, escolha a Categoria…", `rev` inalterado, nada no banco); (b) uma Categoria sem Grupo (as `Categoria M1…M4` da loja de teste).
- `npm run build`, `tsc` e a suíte de integração não foram rodados por mim (a rodada não mexe em banco; a executora relata build e `TS2304` verdes, e não há uso órfão dos nomes trocados).
