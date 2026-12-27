# Task 12 — relatório (telas da OC PA/Importado, aviso na Explosão, avisos do reabrir custo/Lacrado)

Status: **DONE_WITH_CONCERNS** · Commit de código: `581c13e2` (branch `deploy-e/integra`, base `b26c0e9f`).

## O que foi feito
- **OC de Produto Acabado e de Importado** (`OcPaDialog/OcPaItem/GradeDestrinchada`, `OcImpDialog/OcImpItem`): pedida de cor fora da proporção do item → cor marcada, "Verifique a proporção.", sugestão com "Usar sugestão", Salvar bloqueado (botão desabilitado + aviso `aviso-proporcao-salvar` + trava no `mutationFn`). Total por cor refaz a pedida pela proporção (`aplicarTotalDaCor`; atualiza também `variante.qtd` e `qtd_total`, porque o servidor exige Σ pedida = qtd_total). Item recebido, item não tocado e item sem produto não conferem (espelha o servidor). Custo fechado e pedida ≠ produto → `TEXTO_OC_DIFERE_CUSTO_FECHADO`. Aviso "O peso desta cor no produto não muda pela OC." (T4-c4b). Depois de salvar invalida `modelo-grades-revenda`, `plan-comprado-produto`, `modelos-planejamento`.
- `src/lib/oc-multi-itens.ts`: funções puras de conferência (`conferirProporcaoDoItem`, `aplicarTotalDaCor`, `usarSugestaoDaCor`, `ocDifereDoProdutoComCustoFechado`, `pesoNaoMudaPelaOc`, `produtoDaOcDeRow`). `SELECT_OC` (PA e Importado) agora traz `produto.qtd_total/grade_proporcao/variantes` e `modelo.custo_fechado_em`.
- **Avisos do reabrir custo/Lacrado**: `avisoGradeOcDoRetorno` em `src/lib/fechamento.ts` (aplicou≠false → nada; `loja_diferente` → "Este item é de outra loja e não pode ser usado aqui."; motivo traduzido por `mensagemGradeComprado`; `integracao_travado`/`lacrado_grade_travada` por `mensagemErro`; sem tradução → "A grade da OC não pôde ser aplicada; ajuste pela OC."). Ligado em `useFechamento.ts` (`reabrir_custo`) e `useLacrado.ts` (`reabrir`), com invalidação de `modelo-grades-revenda`.
- **Explosão (P2)**: `grade-card.ts` (helper puro) + `ExplosaoDetail.tsx`: comprado "Enviado para PCP", não recebido, sem CQ confirmado, planejada ≠ `modelo_grades` do card → aviso `TEXTO_EXPLOSAO_DIFERE_CARD`, Salvar habilitado sem outra edição, diferença entra na regra local "isto muda a baixa?" (janela abre; Confirmar manda `_enviar: true`), com bloco "Cor 1: P 100 → P 80". Leitura que falha mostra "Não foi possível conferir…" + "Tentar de novo" (nunca vira "igual"). Confirmar relê o card antes (Task 2 P2/M3) e, se mudou, avisa e não envia.

## Comandos e saídas
- `npx vitest run` (13 arquivos listados abaixo): **12 arquivos / 426 testes passando** (rodada final após o último ajuste de tipos: 2 arquivos da Explosão, 56 passando).
  grade-comprado-oc-render (9), grade-comprado-explosao-render (3), explosao-baixa-tela, grade-comprado, r13-t7-oc-pa-dialog-render, r13-t8-oc-imp-dialog-render, lacrado-oc, lacrado-oc-importado, lacrado-comprado-render, fechamento-botoes, `_fix_hidratacao/{camada-c4-explosao-f6a,explosao-vazio-vs-zero,explosao-envio-obrigatorios-tela}`.
- `npx tsc --noEmit -p . | grep -E "TS2304|<meus arquivos>"` → vazio.
- `npm run build` → `✓ built in 41.20s`.

## Fora de escopo / não alterado
`colab-itens.ts` (mergeGrade — testes colaborativos seguem passando), `src/lib/grade-comprado.ts`, `erro-mensagem.ts`, arquivos das Tasks 9/10/11.

## Preocupações
1. `useFechamento.ts` e `useLacrado.ts` (planejamento-detail) não estavam na lista do brief; são os consumidores do retorno de `reabrir_*` e precisaram ser editados. Novo arquivo `explosao/grade-card.ts` (helper puro) também fora da lista.
2. Dois testes existentes (`lacrado-oc.test.ts` ~l.564, `lacrado-oc-importado.test.ts` ~l.402, caso "(h) lacrado_pedido_travado") digitavam pedida 7 (fora da proporção 1:1), que agora trava o Salvar na tela; passaram a digitar 6 e 6.
3. Os embeds novos de `SELECT_OC` (`variantes:produto_*_variantes`, `modelo:modelo_id(custo_fechado_em…)`) só foram confirmados pela FK na cópia local, não rodados contra o PostgREST real.
4. Dono `real` por CQ confirmado sem item recebido não é visível na OC: o cliente pode travar a mais; o servidor decide.
5. "Total por cor" também altera `variante.qtd` e `qtd_total` (necessário para Σ pedida = qtd_total).
6. O aviso do peso foi inserido num container flex sem wrap (possível ajuste visual, conferir na prévia).
7. `grade_oc.pulou:'lacrado'` sem motivo mostra o texto genérico.
8. Casts `(supabase as any)` na leitura da Explosão (tabelas escolhidas por origem em runtime; tipos gerados não resolvem a união).
9. Advisor não consultado (orçamento de usos estourado).

## Correção rodada 1

Status: **DONE**. Commit de código: `db3b5272`. Rodada pedida por `task-12-fix-1-brief.md` (revisão `task-12-review.md`: I-1 e M-1 a M-9).

### O que mudou (por item do brief)
1. **I-1** — `avisoGradeOcDoRetorno` (`src/lib/fechamento.ts`) agora avisa **só quando `grade_oc.motivo` existe** (texto traduzido como antes; `loja_diferente` à parte; sem tradução → genérico). `{aplicou:false}` sem motivo, `{aplicou:false, pulou:null}`, `{aplicou:true}` e motivo em branco = silêncio. Vale para reabrir custo (`useFechamento`) e reabrir Lacrado (`useLacrado`), que usam a mesma função.
2. **M-4** — `pulou:'lacrado'` (sem motivo) → `TEXTO_GRADE_OC_CARD_LACRADO` = "O card está lacrado: a grade da OC só chega ao produto quando o Lacrado for reaberto." Teste da linha ~245 atualizado; casos de silêncio acrescentados.
3. **M-1** — `colab-itens.ts` (PA e Importado): na mesclagem, `custoFechado` e `produtoGrade` vêm sempre de `fr` (servidor). Dois testes novos em cada `r13-t7/t8-colab-itens.test.ts` (adota; e o contrário: custo reaberto no servidor).
4. **M-2** — `grade-card.ts`: `linhasDaDiferenca(planejada, card, nomeDaCor?)` e `rotuloDaCor`: nome da cor (cor − apelido do produto) se a leitura trouxe; senão "Cor n+1" (o `variante_numero` começa em 0). Nunca "Cor 0". Para ter o nome, a leitura do produto na Explosão (`ExplosaoDetail.tsx`) agora traz `variantes:produto_*_variantes(ordem, cor, apelido)` **na mesma requisição** (se ela falha, tudo segue como "não conferiu"; cor sem nome cai em "Cor n+1").
5. **M-3** — `GradeDestrinchada.tsx`: nova opção `semProporcao` na conferência; com ela o "Total por cor" fica `disabled` (com `title`) e `TEXTO_SEM_PROPORCAO` aparece acima da grade (`data-testid="aviso-sem-proporcao"`; não repete quando a cor marcada já mostra o texto). Regra pura nova: `itemSemProporcao(item, acessorio)` em `oc-multi-itens.ts` (Acessórios nunca é "sem proporção"). Ligada em `OcPaItem` e `OcImpItem`.
6. **M-5** — reabrir custo e reabrir Lacrado invalidam também `["produtos-acabados"]` e `["produtos-importados"]` (chaves conferidas: as telas usam `["produtos-acabados", colecaoId]` / `["produtos-importados", colecaoId]`; a chave curta pega todas). No Lacrado só em `reabrir`.
7. **M-7** — testes novos: Explosão (a grade do card mudou com a janela aberta: avisa, não manda, mostra a diferença nova, o 2º Confirmar manda `_enviar:true`; relê com erro → "Não foi possível conferir a grade do card." (`TEXTO_EXPLOSAO_NAO_CONFERIU_CARD`), nada mandado, janela aberta, 2º Confirmar passa; nome da cor na janela); `useFechamento`/`useLacrado` (invalidações e avisos). Código: o ramo do erro de leitura no relê agora mostra o texto de "não conferiu" em vez do de divergência. Conferido por mutação: com o ramo desfeito o teste novo falha.
8. **`foto-hierarquia-produto-oc.test.ts`** — os casos "OC de PA"/"OC de PI" tinham a regex `produto:produto_acabado_id\(ref, foto_url, modelo:modelo_id\(` (a `modelo` logo depois da `foto_url`). Com a grade do produto no meio do embed ela quebrou. Agora: `produto:…_id\(ref, foto_url, .*modelo:modelo_id\(fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia,` — mede o mesmo (o embed do produto começa por `ref, foto_url` e o `modelo` carrega as 4 colunas da hierarquia de foto); o resto do teste (4 colunas nos dois embeds, picker, sem `ocs:` no embed) ficou igual.
9. **tsc** — `npx tsc --noEmit` hoje sai **sem erro algum** (TS2352/TS2589 do brief não aparecem mais; não isolei qual edição os tirou, mas a leitura do produto/variantes da Explosão foi reescrita com tipo explícito e o `as any` que já existia segue só nos nomes de tabela escolhidos em tempo de execução, sem `any` novo além deles).

### Comandos e saídas
- Cada arquivo com caminho literal: `grade-comprado-oc-render` 14, `grade-comprado-explosao-render` 6, `r13-t7-colab-itens` 29, `r13-t8-colab-itens` 31, `foto-hierarquia-produto-oc` 24, `ui-padroes-antidrift` 8, `r13-t7-oc-pa-dialog-render` 20, `r13-t8-oc-imp-dialog-render` 26, `lacrado-oc` 110, `lacrado-oc-importado` 58, `lacrado-comprado-render` 15, `explosao-baixa-tela` 53, `grade-comprado` 80, `r13-t8-fonte` 9, `fechamento-salvar` 7, `fechamento-ui` 40, `lacrado-sheet` 59, `lacrado-ficha-hook` 11, `_fix_hidratacao/camada-c4-explosao-f6a` 14, `explosao-vazio-vs-zero` 7, `explosao-envio-obrigatorios-tela` 31 — todos passam.
- `npx tsc --noEmit` → 0 erros (TS2304 vazio). `npm run build` → `✓ built in 1m 43s`.

### Preocupações
- M-6 (leitura da Explosão filtrada por RLS vira "sem produto") e M-8/M-9 seguem como estavam (a revisão os deixou como pergunta/aceito).
- O texto "Defina a proporção no produto…" aparece também em item avulso (sem produto); é o texto fixado pelo coordenador.
- A janela da Explosão agora pode mostrar "Preto - Fosco: P 100 → P 80" (nome) no lugar de "Cor 1: …": confira o texto na prévia.
- Advisor não consultado (orçamento de usos esgotado).

## Correção rodada 2

Status: **DONE_WITH_CONCERNS**. Commits de código: `683d4bbc` (I-1), `231c5c06` (regex), `d0f35df7` (T12-c), `2f996cda` (T12-b + lint). Rodada pedida por `task-12-fix-2-brief.md` (revisão `task-12-review-fix1.md`: I-1, m-1 a m-5; rulings T12-b e T12-c do `progress.md`).

### O que mudou (por item do brief)
1. **I-1** — `oc-p-acabado/colab-itens.ts` e `oc-p-importado/colab-itens.ts`: `custoFechado` (comparado como booleano estrito) ou `produtoGrade` (`igual`, null = undefined) diferentes entre o vivo e o do servidor marcam `lacreMudou` (PA) / `derivadoMudou` (Importado) e, por isso, `mudouItens: true`: o diálogo adota o item em vez de cair no "Merge NO-OP". Testes `r13-t7/t8-colab-itens`: os 2 testes novos da rodada 1 agora têm `expect(r.mudouItens).toBe(true)`; casos novos: só `custoFechado` muda (e o contrário, reaberto), só `produtoGrade` muda (e `produtoGrade` igual ao que já tenho = `mudouItens false`). Mutação: com o `colab-itens.ts` do commit anterior, os 4 testes do bloco falham nos dois arquivos.
2. **Regex da foto-hierarquia** — `foto-hierarquia-produto-oc.test.ts`: helper `embedProdutoComModelo(<id>)` com o miolo `(?:[^()]|\([^()]*\))*` (um nível de parênteses balanceado) antes de `modelo:modelo_id(<4 colunas>`. Mutação feita nos dois `queries.ts` (modelo movido para FORA do embed do produto): os 2 casos (PA e PI) FALHAM; com o arquivo original, 24 passam. Os `queries.ts` foram restaurados (sem diff).
3. **T12-b** — `GradeDestrinchada.tsx`: `ConferenciaGrade.semProduto` novo, `TEXTO_ITEM_SEM_PRODUTO` = "Item sem produto: preencha a grade cor a cor." (exportado do próprio arquivo, para não mexer em `lib/grade-comprado.ts`). Item COM produto sem proporção: `TEXTO_SEM_PROPORCAO` (igual). Item AVULSO sem proporção: campo desabilitado + texto próprio. Item travado (`disabled`: lacre, OC recebida, só leitura): não há campo nem texto de proporção; vale o texto da trava que o item já mostra ("Produto recebido…" / `aviso-pedido-lacrado`). O parágrafo tem `id` (`useId`) e o campo `aria-describedby` para ele (o `title` ficou como reforço). O parágrafo deixou de ser omitido quando há cor marcada fora da proporção (senão o `aria-describedby` apontaria para nada); pode repetir o texto ao lado da cor marcada. `OcPaItem`/`OcImpItem` passam `semProduto: !item.produto_acabado_id` / `!item.produto_importado_id`. Testes em `grade-comprado-oc-render.test.ts`: aria-describedby aponta para o parágrafo; avulso sem proporção; avulso COM proporção própria segue editável sem texto; recebido, lacrado e avulso recebido sem proporção = nenhum campo e nenhum texto de proporção. Mutações: sem `!disabled`, sem `aria-describedby`, sem `semProduto` → cada uma derruba os testes certos.
4. **T12-c** — `explosao/grade-card.ts`: `rotuloDaCor(numero, nomeDaCor, ordensDaLista)` e `linhasDaDiferenca(..., ordensDoProduto)`: sem nome = "Cor <posição da cor na lista de cores do produto, de 1 em diante>". `ExplosaoDetail.tsx`: a leitura do produto agora devolve `ordens` (todas as cores, com ou sem nome). Cor que a grade traz mas o produto não tem entra na lista no lugar dela (e as cores da grade somam-se à lista), para nunca repetir número nem cair em `ordem` crua/`ordem+1`. Testes em `grade-comprado-explosao-render.test.ts`: ordem começando em 1 (cor 1 = "Cor 1", não "Cor 2"), em 0 ("Cor 1"/"Cor 2", nunca "Cor 0"), com falha (3 e 5 → "Cor 1"/"Cor 2"), mais 3 casos da regra pura. Mutações `n + 1` e `n` (crua) derrubam os testes.
5. **Lint** — `grade-comprado-oc-render.test.ts`: `Sonda` virou dois componentes (`SondaFechamento`, `SondaLacrado`), sem hook dentro de ternário.

### Comandos e saídas (caminho literal, `DATABASE_URL` local, um arquivo por vez)
`ui-padroes-antidrift` 8, `r13-t7-colab-itens` 31, `r13-t8-colab-itens` 33, `foto-hierarquia-produto-oc` 24, `grade-comprado-oc-render` 17, `grade-comprado-explosao-render` 12, `r13-t7-oc-pa-dialog-render` 20, `r13-t8-oc-imp-dialog-render` 26, `lacrado-oc` 110, `lacrado-oc-importado` 58, `lacrado-comprado-render` 15: todos passam. `npx eslint` nos 12 arquivos tocados: sem nenhum erro/aviso de `react-hooks`. `npx tsc --noEmit`: 0 erros (TS2304 vazio). `npm run build`: `✓ built in 27.16s`.

### Preocupações
- **Importado sem teste próprio do T12-b**: `OcImpItem` recebe a mesma linha `semProduto`, e a lógica vive no `GradeDestrinchada` (compartilhado, testado pela OC de PA); não há render de OC de Importado com item avulso sem proporção.
- A regra de posição para a cor que o produto NÃO tem (a planejada tem, o produto não) é decisão minha: o Exportar cai em `ordem+1` aí, e o ruling proíbe `ordem+1`; usei a posição numa lista = cores do produto + cores da grade. Se o coordenador preferir outro texto para esse caso raro, é 1 linha em `rotuloDaCor`.
- Com cor marcada fora da proporção e item sem proporção, o texto "Defina a proporção…" pode aparecer duas vezes (parágrafo acima da grade e ao lado da cor); trocado por validade do `aria-describedby`.
- Layout do parágrafo/aviso não visto no navegador (prévia).
- Advisor não consultado (orçamento de usos).
