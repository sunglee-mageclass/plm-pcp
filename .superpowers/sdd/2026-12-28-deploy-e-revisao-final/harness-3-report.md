# Harness 3 — relatório (família Lacrado/fechamento classificada, 2 linhas D e o texto da volta)

Worktree `deploy-e`, branch `deploy-e/integra`. Banco: só a cópia local `127.0.0.1:54422`. Nada em `supabase/`, nenhuma migration tocada, nada em `src/`, nenhum dado da cópia apagado (as limpezas abaixo valem só dentro da txn de teste, com ROLLBACK), nenhum servidor, nenhum subagente; `/tmp/dburl.txt` e `~/.sistrama/` nunca lidos. Um arquivo por vez, caminho literal. Lista final dos vermelhos: **`harness-3-vermelhos-conhecidos.md`** (94 = 40 do harness 2 + 54 novos).

## Resumo

- **Nenhum vermelho da família é bug do Deploy E.** As 2 linhas D (`lacrado-rpcs` caso 16, `lacrado-permissao` caso 8) eram TESTES desatualizados pela ordem de volta do Deploy E (999740_down antes da 470000_down) e foram acertadas.
- `lacrado-permissao`: **0/9 → 9/9**. `lacrado-rpcs`: 15/2 → **16/1** (+1 pulo de propósito, caso 15). Sobram **54 vermelhos** em 7 arquivos, todos A (camada antiga já no ar) ou X (dado/estado da cópia), cada um explicado.
- **Classe D escondida atrás de guarda: não encontrei além das 2 linhas.** Onde consegui passar a guarda (SLM em `status-lacrado-molde`: 7 dos 17 passam atrás dela), os demais são A/X. Onde não consegui sem reconstruir a cópia (`fechamento-travas`, `lacrado-status`), listei o porquê com md5 e dono; **nesses 2 arquivos (31 testes) não dá para afirmar que não há D atrás**, só que a guarda é de produção.
- Texto da volta corrigido (com a 999740 no ar, o FREIO da 510000 sozinho não basta), conferido no banco. A afirmação "930000 pendente" do harness 2 foi corrigida.

## Tabela: arquivo × antes × depois × classe

| arquivo | ANTES (passou/falhou) | DEPOIS | o que mudou / classe |
|---|---|---|---|
| `lacrado-permissao` | 0/9 | **9/0** | caso 8: D (999740 viva → `lacrado470_down ... 1f5ffa44`), acertado; 8 casos: X (9 linhas da chave na cópia), acertados limpando SÓ na txn |
| `lacrado-rpcs` | 15/2 (+1 pulo) | **16/1** (+1 pulo) | caso 16: D, acertado; caso 17: A+X, segue vermelho |
| `fechamento-travas` | 0/18 | 0/18 | A, igual |
| `lacrado-status` | 1/13 | 1/13 | A, igual |
| `status-lacrado-molde` | 0/17 | 0/17 | A (com X no caso 2), igual |
| `r16-parcela-complemento` | 13/1 | 13/1 | X (pino `05f05e87`, igual ao `pa-prazo-parser`), igual |
| `audg-criticas` | 19/2 | 19/2 | A, igual |
| `fechamento-colunas` | 12/2 | 12/2 | A + X, igual |

## Item 1 — as 2 linhas D (commit `ca4521a2`)

- `lacrado-rpcs` caso 16 ("o `_down` da 470000 RECUSA com a 510000 viva"): com a 999740 viva, `_reabrir_lacrado_core` está em `1f5ffa44` e a guarda do `_down` da 470000 recusa ESSE texto antes de olhar a 510000. Acerto: `await desfazE2_740DoLacradoSePreciso(c)` logo depois de `aplicaLacrado(c)` (como `aplicaSo470`), citando a regra (`docs/regras/deploys-e-volta.md`: 999740_down antes de 470000_down). O caso segue discriminando a guarda da 510000.
- `lacrado-permissao` caso 8: o mesmo, `desfazE2_740DoLacradoSePreciso(c)` depois de `voltaLacradoDepoisDe(c, "470000")`. Atrás dele apareceu o X abaixo.
- **X do `lacrado-permissao` (8 dos 9):** `lacrado469_dep: ja ha 9 linha(s) com a chave criacao_planejamento:fechar_lacrado` (9 linhas em `user_permissions`, criadas 19–20/dez, uso real na prévia). A 469000 recusa a ida com qualquer linha da chave; e o caso 5 espera contagem 0. Estado "ANTES da frente" = a chave ainda não existia, então o arquivo ganhou `txSemLinhasDaChave` (limpa as linhas da chave dentro da txn, sem JWT, ROLLBACK ao fim). Não afrouxa nenhuma trava: o caso 6 segue semeando 1 linha e exigindo a recusa. **Decisão a confirmar:** isso é um ajuste de teste de classe X que o brief não pedia explicitamente; fiz porque sem ele o conserto do caso 8 não podia ser provado verde.

## Item 2 — classificação (guarda que recusa → dono do md5)

| suíte | guarda que recusa | dono do md5 | classe | passei a guarda? |
|---|---|---|---|---|
| `fechamento-travas` (18) | `fechamento Task 3: md5 do vivo divergente para fn_modelo_preco_venda_gate()` (vivo `069074fe`, esperado `6fc5d495`) | `20261221120000_fechamento_travas` (50º, no ar; `069074fe` é o DEPOIS dela mesma) | A | **Não.** Desfazer a 120000 exige as 9 funções no DEPOIS dela; 6 das 8 estão por cima de outras camadas (999730 E(d), 995000 E(a), 840000 Deploy C, 640000 Deploy B, 430000 Explosão). Reconstruir a cópia. D atrás: não verificado |
| `lacrado-status` (13) | `slm_dep: salvar_card_planejamento ... md5 16e639b9` | 999730 (Deploy E (d)), sobre 995000 (E (a)) e **840000 (Deploy C, 66º, já quebrava a sentinela antes do Deploy E)**, sobre a SLM (60º) | A | **Parcial.** Passando a SLM (experimento), cai em `lacrado500_dep` (`_exportar_produtos_core` `c5b32435`, 930000 Deploy D). `930000_down`/`850000_down` passam na txn, `830000_down` recusa (`_exportar_tecidos_core(...)` ausente) e `810000_down` recusa `9caa8824`: parou aí. D atrás: não verificado |
| `status-lacrado-molde` (17) | o mesmo `slm_dep` | idem | A (caso 2: X) | **Sim, no experimento** (sentinela tratada como "viva por baixo", revertida): 7 dos 17 passam, os 10 restantes são pinos de md5 (A), 13 cards com `lacrado = true` na cópia (X, caso 2), Exportar já mostrando "Lacrado" pela 500000 (A, caso 10), `slm_down` e `e1b4_down` (`9e71aba7`, 640000). Sem D |
| `lacrado-permissao` (resto) | `lacrado469_dep` (9 linhas) | dado da cópia | X | Sim (limpeza na txn): 9/9 |
| `lacrado-rpcs` caso 17 | `lacrado469_dep` e, atrás, `vivas()` espera `500000: true` | dado da cópia; sentinela exata da 500000 × 930000 (Deploy D) | X + A | Sim até a asserção de `vivas()` (cópia temporária); a 500000 está "por baixo" do Deploy C/D |
| `r16-parcela-complemento` (1) | pino `05f05e87` de `parcela_voltar_vencimento_automatico` | `20261026100000_parcela_complemento` (cópia `ca11ac21` = mesmo corpo sem 14 linhas de comentário) | X, anterior ao Deploy E | n/a (não é guarda) |
| `audg-criticas` (2) | `_audit_exige_ator` em `fafd37b7` (esperava `595d6063`) | `20261231690000_auditoria_exige_ator` (Deploy B 65º; chave LIGADA pelo dono em 20/dez) | A | n/a |
| `fechamento-colunas` (2) | `fechamento_down: ha funcao ... cita as colunas` e `ha 206 valor(es) de fechamento gravado(s)` | Fechamento Tasks 2/3 (50º); dado da cópia (90 cards fechados) | A + X | n/a |

## Item 3 — texto da volta (commit `dfe26c9f`)

`docs/regras/deploys-e-volta.md` (seção da parte (d), fim do parágrafo da linha 136; mais um aviso na linha 81 do 64º, que dizia "o FREIO `_down` basta") e `docs/regras/lacrado.md` (parágrafo (6), antes de "Telas/libs"): com a `999740` no ar, o FREIO da 510000 sozinho não solta mais a pedida de produto com card lacrado (a pedida vai ao card, e a trava da grade 480000 recusa `lacrado_grade_travada`); precisa também do `_down` da 480000 (logo depois do da 510000) OU da volta da (d) antes (`999740_down`, em LIFO com a 999750/999755 por cima).
**Conferido no banco, txn desfeita:** (a) `lacrado-pedido` caso 20 (32/32): só 510000_down → a mesma mudança recusa `lacrado_grade_travada`; soltando também a 480000 → grava. (b) Experimento (cópia temporária do caso 20, apagada): `desfazE2_740DoLacradoSePreciso` (999755/999750/999740) + só 510000_down → a mesma mudança GRAVA (`ok:true`). As duas metades da frase estão provadas.

## Item 4 — lista de vermelhos

`harness-3-vermelhos-conhecidos.md` é a lista final (54 linhas novas, uma por teste, mais a razão comum de cada arquivo). Os 40 do harness 2 seguem em `harness-2-vermelhos-conhecidos.md`, inalterados. A correção "930000 está no ar" está no `harness-2-report.md` (itens 1 e 3).

## Conferência (um arquivo por vez, `DATABASE_URL` local)

`obrig-campos-integracao` 19/19, `obrig-portas` 41/41, `obrig-inicio-kanban` 17/17, `card-nasce-desenvolvimento` 8/8 (iguais ao harness 2); `lacrado-pedido` 32/32, `lacrado-excluir-comprado` 19/19, `lacrado-trava` 29/29. Nenhum helper foi alterado no commit (o `slm-helpers.ts` do experimento foi restaurado byte a byte; `git diff HEAD` dos 2 helpers vazio). `npm run build` OK (27,6 s); `npx tsc --noEmit | grep TS2304` = 0.

## NÃO testado / limites

- Os 54 vermelhos continuam sem chegar às asserções (caem no setup), então o que eles descrevem não foi exercitado por eles nesta cópia; não rodei esses fluxos por outro caminho. `fechamento-travas` e `lacrado-status` (31 testes): não passei a guarda, **não sei se há D atrás**. Não rodei a suíte inteira. Produção não foi conferida.
- Os experimentos (SLM "por baixo", 5 downs de exportar, linhas da chave, caso 20 sem a 999740) rodaram em cópias temporárias de teste, apagadas; nada ficou commitado neles.

## Preocupações (1 linha cada)

1. O ajuste X do `lacrado-permissao` (limpar as linhas da chave na txn) vai além do pedido; reverter é 1 commit (`ca4521a2`, parte do `lacrado-permissao`).
2. `lacrado-rpcs` caso 17 ainda tem o mesmo X (9 linhas) e mais um A; não limpei porque ficaria vermelho do mesmo jeito (A).
3. `status-lacrado-molde` (7 testes passariam) e `lacrado-status` ficam sem teste útil até alguém atualizar a sentinela da SLM para "viva por baixo" (a 840000 do Deploy C já a quebrava). Não fiz: mexe no helper compartilhado `slm-helpers.ts` e não achei D.
4. Nesta cópia há 9 linhas da chave `fechar_lacrado` e 13 cards com `lacrado = true` (uso real do dono na prévia): qualquer suíte nova que pressuponha "nenhum lacrado" falha por isso, não por regra.
