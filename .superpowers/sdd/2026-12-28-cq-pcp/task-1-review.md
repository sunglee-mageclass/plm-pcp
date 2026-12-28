# Revisão da Task 1 (CQ do PCP, Deploy F) — Opus, 28/dez 16h03

Escopo: `ef06d0e0..b6e056cd` (commits `2ae01650` e `b6e056cd`). Banco revisado: só a 999900 (`_salvar_cq_pcp_core`, cabeçalho, guarda, pós-condições), os 2 inversos, `md5-cq-pcp.sh`, os helpers e os 2 testes. A diff não tem arquivo de tela (React): a lente React não se aplica a esta tarefa.

- **Spec: ✅**
- **Qualidade: aprovada** (nenhum Critical nem Important; só Minor, que não reabrem o md5)

## O que foi pedido x entregue

| Pedido (brief + plano) | Entregue | Conferido |
|---|---|---|
| Passo 1: desfazer o rascunho em LIFO | sim | relatório; estado vivo hoje `f55a4070`, 0 linhas |
| I1: toda conferência de tipo com `IS DISTINCT FROM`; `v_chave`/`v_tam` nulo = recusa | sim, `999900:803-898` | li linha a linha; `omitida_*` (6), `tipo_errado`, `confirmar_com_lixo_nao_confirma` cobrem e exigem "nada grava" |
| Portão único `_cq_liberado` DEPOIS de `pg_advisory_xact_lock` | sim, `999900:769-781` | teste de texto + prova dinâmica (abaixo) |
| Rótulo canônico; manual com chave padrão recusada | sim, `999900:844-862` | `rotulo_canonico`, `chave_padrao` |
| md5 nos 3 lugares da ida + `_down`; `_down_drop` sem `SET CONSTRAINTS` | sim | `git grep` 2fdd/7f84 = 0; `registro` lê os md5 dos ARQUIVOS (não compara constante com ela mesma) |
| `salvar_config_loja` e 999910 intocados | sim | hunks só em cabeçalho, guarda, `_core` e pós-condição; `7bfbf743` e `0562e18f` mantidos |
| cm ≤ 2 casas no texto, valor canônico, teto do payload (pedido no meio) | sim, `999900:810`, `:897`, `:901` | `cm_escala_gigante`, `cm_valor_canonico`, `payload_acima_do_teto` |
| RPC = wrapper + `_core`, REVOKE | sim | `proacl` vivo: os 3 internos só `postgres`/`service_role`; wrappers + `authenticated`; pós-condição confere |
| Autor na Auditoria | parcial, como planejado | `_core` grava `confirmado_por`/`confirmado_por_nome` de `auth.uid()`; a pós-condição exige `audit_producao_cq_pcp` ligado. A linha única por ação com `_audit_acao` (I3) é da Task 3 |
| Guarda de dependência `_cq_liberado(uuid)` | só existência, sem md5 | aceito: md5 vivo = `55a5f7ad…`, o do brief; fixar o md5 travaria a evolução do portão do sistema (invariante 6), que o CQ do PCP deve seguir |
| RAISE só ASCII | sim | `pg_get_functiondef ~ '[^\x01-\x7F]'` = f nas 5 |
| Comentário não cita objeto que a função não usa | sim | os comentários novos não nomeiam tabela/função; o `_core` deixou de citar `controle_qualidade`/`producao_terceirizados`/`categorias_terceirizado` |

## As 2 perguntas de quem coordena

**1. I-B sem prova com sessões concorrentes: NÃO bloqueia.** Provei numa base minha (`rev_t1_cqpcp_opus`, esquema `public`+`auth` copiado do `postgres` por `pg_dump -s`, 1 loja/modelo/CAD/CQ semeados; apagada no fim com `DROP DATABASE … WITH (FORCE)`, conferido 0):
- Roteiro da revisão: C segura `cq_pcp:<modelo>` 4 s; A chama `_salvar_cq_pcp_core(…, '[]', true)` → `pg_stat_activity` mostra A em `Lock/advisory`; B desfaz a Expedição e comita; C solta → A: `ERROR: cq_pcp_expedicao_pendente`, 0 linha em `producao_cq_pcp`. **A correção da Task 1 funciona.**
- Ordem inversa (B desfaz sem trava, comita DEPOIS que A passou do portão): A grava `confirmado` e `_cq_liberado = f`. Isso a Task 1 não fecha sozinha: só o gatilho da Task 5 pegando a MESMA trava (`hashtextextended('cq_pcp:'||modelo,0)`) antes de ler `producao_cq_pcp` (plano:307). **Requisito para a Task 5:** o `concorrencia_portao` tem de cobrir as 2 ordens (trava segurada por C e Expedição desfeita depois do portão da RPC), não só a primeira.

**2. `rotulo` validado também em linha padrão (fail-closed): aceitável.** O cliente sempre manda `rotulo` (tipo `CqPcpLinha = { chave; rotulo: string; … }` e as 5 padrão com o rótulo canônico, plano:430-437), o valor gravado continua o canônico (o "ignora" vale para o VALOR, e é o que acontece), e um pacote sem `rotulo` só sai de cliente torto. Formato fechado > tolerância.

## Achados

Nenhum Critical. Nenhum Important.

### Minor (corrigir só se o md5 do `_core` reabrir por outro motivo)
1. **`btrim` só tira espaço** — `999900:835-836` e `:883-884`. Provado: `rotulo` `"\t"` ou NBSP numa linha manual grava um rótulo "em branco"; `tam` `"38"` e `"38\t"` gravam como 2 tamanhos distintos. Só por cliente montado à mão, na própria loja (sem vazamento). Correção curta: `regexp_replace(x, '^[[:space:] ]+|[[:space:] ]+$', '', 'g')` ou recusar caractere de controle.
2. **Teto de 128 KB recusa pacote válido pelas contagens** — `999900:810`; o próprio teste prova (`cq-pcp-validacao.test.ts:218-222`: 80 linhas × 40 medidas = `limite`). Regra já decidida por quem coordena (caso real ~11 KB); só garantir que a Task 9/14 traduza `limite` para algo que o usuário entenda.
3. **Ramo pós-costura do portão sem teste** — `cq-pcp-ciclo.test.ts:304-320` cobre só Expedição pendente/confirmada sem serviço pós. É o único ramo em que trocar o predicado copiado por `_cq_liberado` poderia divergir (o antigo também filtrava `cq.tenant_id`/`pt.tenant_id`; o `_cq_liberado` não. `revisao-rascunho.md:125` diz que o resultado é igual hoje; não achei gatilho de loja em `controle_qualidade`/`producao_terceirizados` que garanta isso, então a igualdade depende de nenhum `cad_id` ter linha de outra loja). Cobrir na Task 4 ou 5: serviço pós ativo com `status_pos` pendente → recusa; confirmado → grava.
4. **`md5-cq-pcp.sh:46` usa `${TMPDIR:-/tmp}`**, e o brief pedia o scratchpad. Sem risco real (o arquivo montado termina em `ROLLBACK`, é conferido sem `COMMIT` e apagado no `trap`), mas fora do combinado.

### Pergunta (regra de negócio, não é bug)
- Linha manual pode ter o rótulo `"BUSTO"` (chave `m-x`): a tela mostraria 2 linhas "BUSTO". O servidor deve recusar rótulo manual igual a um canônico? Só o dono/quem coordena decide; nenhum documento diz.

## O que verifiquei
- Li o brief, o plano (17-106), o relatório, a diff inteira da migration e dos inversos, o `md5-cq-pcp.sh`, os helpers e os 2 testes inteiros (`vivo_igual_ao_arquivo`, `ida_2x`, `neutro_e_volta` com `e7133f6e` e `cq_pcp_desativado`, `ida_por_cima_do_neutro`, `lifo_recusas`, `lifo` com 0 tabela/0 coluna/0 função e `portao_unico` sem `categorias_terceirizado` afirmam o que o nome diz); `_cq_liberado` vivo (STABLE DEFINER, mesmo predicado do bloco removido).
- Base própria na cópia local: as 2 corridas acima e 8 entradas de borda (`1e2`, `925e-1`, `-0`, `-0.00` gravam 100/92.5/0/0; `1e-3`, `9999.99`, `1e5000` recusados; chave `"  busto "` com `manual:false` vira `busto`/`BUSTO`; tab/NBSP do achado 1). O banco `postgres` só foi lido.
- Não repeti os testes do executor (19/19 e 12/12).
