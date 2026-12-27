# Onda única de correção (d) — recorte BANCO: relatório (Sonnet, 27/dez)

Status: **DONE** (nenhuma migration, nada em `src/` nem em `tests/unit`). Banco só a cópia local 127.0.0.1:54422.

## Commits (FIX_BASE 4e5c3202)
| Commit | Menor | O que mudou |
|---|---|---|
| `2d6a177b` | M-5 | `docs/regras/deploys-e-volta.md`: +2 linhas na tabela dos `_down` antigos (`20261101160000_seg_s3c_gates_ficha_down`, `20261101190000_seg_s3d_gates_planejamento_down`). Conferido nos arquivos de rollback: ambos têm a guarda `v NOT IN (ANTES, DEPOIS)` e o DEPOIS deles = o md5 PRE_E do Passo 0 (s3c: `salvar_modelo_bom` `42d05bcf…`; s3d: `b5c221a6…`, `0c49981e…`, `6fa4c5ee…`, `22232a0b…`, `c994305f…`); o ANTES da E2 é outro texto, então já recusam com as partes (a)/(c). |
| `34a2b864` | M-3 | `e2-grade-card-produto-corrida.test.ts`: `limpa()` não engole mais erro: tenta TODOS os DELETE, confere que cad/produto/card/grupo da semente sumiram e junta os erros; o `afterAll` falha com a lista (não lança de dentro do `finally`, para não mascarar o erro do teste). |
| `608057e4` | M-1, M-4 | `e2-grade-acerto.test.ts`: (M-1) a asserção vácua virou retrato contra retrato (`fotoAntesDesfazer` ≠ `fotoAntesRodar` e `cad_grades` do retrato = planejada/real 30/70). (M-4) teste novo "CQ confirmado DEPOIS do acerto" com os 3 caminhos do desfazer, 3 produtos na mesma transação: (a) CQ mexeu na real da Explosão → `editados_depois`, nada tocado, backup `{editado_depois, desfeito}`; (b) estado real e a Explosão do acerto ≠ a de antes → `nao_desfeitos` `real_ou_enviado_depois`, produto/card/Explosão intactos, backup aberto; (c) estado real e Explosão do acerto = a de antes → linha desfeita (retrato = o de antes do acerto, produto 60/40, card 60/40, Explosão igual, backup `{null, desfeito}`). Premissas asseridas: estado `oc` antes do CQ e `real` depois (via `_grade_comprado_dono`); A/B com a Explosão mudada pelo acerto, C sem. |
| `772e28f6` | M-2 (N5) | `e2-grade-card-produto.test.ts`: `:471` agora exige `erro` nulo E `RETURNING` = `[{origem:'revenda'}]` (a prova é o RETURNING: o savepoint do `comoAuth` desfaz a gravação, então reler a origem depois não serve). `:703` (T3-r3): tirado o `.catch(() => ({e:'real'}))` + `toBeTruthy` (duplamente vácuo: o objeto `{e}` é sempre truthy); a premissa é conferida por `_grade_comprado_dono` nos dois ramos (`estado 'real'`, `modelo_id` = card) e `_grade_comprado_estado_card` = `{e:'real'}` só no ramo com a 999730. |

Desvio da sugestão literal do M-2 em `:703`: `.toEqual({e:"real"})` sem `catch` não vale no ramo "antes" (o `_down` da 730 apaga `_grade_comprado_estado_card`); por isso a premissa dos dois ramos vai pelo `_grade_comprado_dono` (base 999710, existe sem a 730).

## Provas (cada teste mordendo, não só verde)
- Mutação descartável (arquivo restaurado e conferido com `cmp`): corrida — DELETE em tabela inexistente → arquivo VERMELHO (2 erros listados no `afterAll`), e a semente saiu da cópia do mesmo jeito (0 `E2G%`).
- M-4: sem confirmar o CQ → falha em "depois do CQ confirmado: a real manda (esperado real, veio oc)"; C com Explosão que muda → falha; A sem o CQ mexer na Explosão → falha.
- M-2: `[p.card, "interno"]` no UPDATE → falha no RETURNING; recebido→encomendado no T3-r3 → falha na premissa (`oc` ≠ `real`).

## Testes (rodados 1 arquivo por vez, caminho literal, `DATABASE_URL` local)
- `e2-grade-acerto.test.ts`: 10/10 (eram 9; +1 novo). `e2-grade-card-produto.test.ts`: 39 passam, 1 pula (o `it.skipIf(fam === "pi")` que já era). `e2-grade-card-produto-corrida.test.ts`: 2/2.

## Lixo na cópia (contagens das tabelas que os testes usam, antes e depois de CADA arquivo, no mesmo comando)
Iguais em: `modelos` (754), `modelos`/`grupos_produto`/`cores` com nome `E2G%` (0), `grupos_produto`, `produtos_*`, `cad`, `cad_grades`, `controle_qualidade`, `modelo_grades`, `cores`, `_bkp_e2_grade_acerto` (0), `audit_falhas` (0), OCs. Única diferença: `audit_log`, nos arquivos com COMMIT real (a Auditoria só acrescenta; não apaguei linhas dela, é o adiado T7-z m-4): corrida +24 por rodada (igual antes e depois da correção; os +32 vistos na primeira contagem eram a corrida +24 mais o acerto +8, porque a contagem-base foi tirada antes de rodar o acerto) e acerto +8 (2ª conexão real). `card-produto` e as demais tabelas: iguais. A limpeza nova não muda a Auditoria.

## Não testado
`tsc` (só pela fila; o vitest não confere tipos); os outros `e2-grade-*.test.ts` (não foram tocados); no M-3 a mutação provou o ramo do DELETE com erro, o ramo "sobrou em" (DELETE que não apaga nada) não foi exercitado.

## Dúvidas / fora do escopo
- Nenhuma dúvida aberta. M-6 (comentários 999710/999755) fica para a próxima regeração, como mandado.
- `audit_log` +N por rodada dos testes com COMMIT real continua (T7-z m-4), só cópia local.
