# Regeracao 170000 sobre o corpo de PRODUCAO - relatorio (04/dez)

Base (base7) = `713e5b44`.

## O que foi feito
- `20261221170000_fechamento_fix_revisao.sql`: `_custo_recalcular_modelos(uuid,uuid[])` = corpo VIVO de producao (89c50249, com os comentarios custo-servidor C1/R1/RC4a)
  + SO o comentario "[fechamento 11.8 / Minor 2]" e `AND m.custo_fechado_em IS NULL` no SELECT travado. Pin de entrada (guard) e pos-condicao: 04021643 -> 89c50249.
  `importar_produto_linha` f9519d83 (bate com producao): intocada. Pos-condicao nao fixa o md5 novo (so "mudou" + regex), nao precisou ajuste.
- `_down` 170000: guarda de entrada aceita 293f20e7 (depois) ou 89c50249 (antes); restaura `_custo_recalcular_modelos` ao corpo de PRODUCAO; pos-condicao confere 89c50249. importar_produto_linha ja tratada (nao mexi).
- `tests/integration/fechamento-fix-revisao.test.ts`: pins ANTES 04021643->89c50249, DEPOIS b3b91194->293f20e7 (so troca de md5).

## md5 de `_custo_recalcular_modelos`
04021643 (pin velho) -> **89c50249 (producao)** -> **293f20e759d29da89843d2cbf93ebf95** (pos-170000). (b3b91194 era o "depois" antigo.) importar_produto_linha: f9519d83 -> 93b5aab5 (inalterado).

## Provas
- (a) 170000 regerada aplicou sem erro (ON_ERROR_STOP) sobre a copia 100000..161000; guard passou. (b) 170500 aplicou depois.
- (c) diff textual pg_get_functiondef(producao) vs pg_get_functiondef(pos-170000): **so +2 linhas** (comentario Minor 2 + `AND m.custo_fechado_em IS NULL`). Comentarios C1/R1/RC4a e toda a logica intactos.
- _down 170000 testado: devolveu 89c50249 / f9519d83; reaplicar a ida OK (293f20e7 / 93b5aab5).
- (d) `fechamento-trava-estrutural` + `fechamento-fix-revisao` com a copia em 100000..170500: 54/54 passam, incluindo "[11.8 / Minor 2] _custo_recalcular_modelos nao recalcula card fechado".
  (`fechamento-travas.test.ts` espera copia = producao e aplica a 120000 em txn: com a copia ja aplicada ele falha 18/18 - e do desenho do teste, nao regressao; passou 18/18 na copia = producao no regen 120/140.)
- Volta LIFO completa (170500, 170000, 161000_drop, 160000, 150000, 141000_drop, 140000, 141000_drop, 130000, 120000, 120000_drop, 110000, 100000 c/ GUC): todas OK.

## ESTADO EM QUE DEIXEI A COPIA
**= PRODUCAO, frente de fechamento TOTALMENTE FORA**: 0 colunas `*_fechado_*`, 0 funcoes/gatilhos de fechamento, 835 funcoes em public;
`_custo_enfileirar` af8976a4, `_custo_recalcular_modelos` 89c50249, `importar_produto_linha` f9519d83. Pronta para re-ensaio ida (100000 -> 170500) + volta.
