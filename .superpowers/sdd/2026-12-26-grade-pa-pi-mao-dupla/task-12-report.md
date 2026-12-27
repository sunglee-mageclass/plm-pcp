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
