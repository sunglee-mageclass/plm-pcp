# Task 14 — Passo 0 do kit: relatório

**Status: DONE_WITH_CONCERNS** (concerns no fim). Banco: só a cópia local (`127.0.0.1:54422`), só SELECT, sob `PGOPTIONS='-c default_transaction_read_only=on'`. Nada de vitest, nada em `src/`, nada de produção, nenhum subagente.

## Commits

- `e9c3de00` `chore(e2-grade): consultas do Passo 0` — `supabase/consultas/e2_grade_passo0.sql` (4 resultados, só SELECT/WITH).
- `7d256923` `docs(e2-grade): Passo 0, ida/volta e procedimentos do kit da grade em mao dupla` — seção nova no fim de `docs/regras/deploys-e-volta.md`.
- este relatório (commit próprio).

## O que a consulta faz

1. **contagens** (69 linhas, colunas PA e PI, nota = número da Sondagem quando existe): produtos/card/OC; card ≠ produto (com OC, recebido, custo fechado, lacrado, sem OC); OC ≠ produto (quantidade, proporção, cor); itens (encomendados, recebidos, grupo ≠ e grupo nulo, sem cor, uuid ruim, ordem inválida, pedida malformada, cor de outra loja, total ≠ Σ pedida, linha sem cor correspondente, fora da proporção, sem produto); Integração; sem proporção (com/sem card); linhas do card fora da proporção; Σ cores ≠ `qtd_total`; distribuição em uso; variante `ordem < 1` (Exportar); "cards custo-fechado/lacrados cuja OC não se aplicaria"; cards comprados (sem produto, produto da outra família, PA+PI no mesmo card, `enviado_cad`, sem recebimento, real = planejada, CQ confirmado, `cad.enviado_corte` sem recebimento (P2), `ordem_criacao_enviada_at = created_at`); vagas do Plan. Tecido em card comprado.
2. **md5**: 56 funções (25 redefinidas, 28 novas, 3 dependências só conferidas) lidas dos `ACCEPTED-MD5` das 7 migrations; estados `ANTES` / `PRE_E` / `DEPOIS` / `NOVA_PRESENTE` / `AUSENTE` / `OUTRO`; última linha = VEREDITO (PARE se `OUTRO` ou E2 pela metade).
3. **lista do acerto** agrupada por ação/família e 4. **pulados** (loja, REF, estado, motivo, OC) — via `query_to_xml` condicionado a `to_regprocedure`, então a consulta roda também ANTES da 999760 (mostra "AUSENTE").
- Nada da E2 é usado nas partes 1 e 2 (só `_pa_grade_variante`, `_grupo_eh_acessorio`, `_sku_variante_key`, que já existem em produção): a conta "card ≠ produto" reimplementa em SQL puro `_grade_comprado_canon/prop_canon/dono` e a conferência de proporção.
- Conferência cruzada na cópia: card ≠ produto 29/0 e OC ≠ produto 5/1 batem com `muda->>'card_difere'`/`'oc_difere'` da `_e2_grade_acerto_lista()`; "card OU OC ≠ produto" 34+1 = 35 = as 35 linhas da lista.

## Saída da parte 1 na cópia local (27/dez) — PA | PI

```
    10 | produtos                                                                                                 |  327 |    9 | Sondagem: 327 / 9
    11 | produtos com card                                                                                        |  312 |    8 | Sondagem: 312 / 8
    12 | produtos SEM card                                                                                        |   15 |    1 | 
    13 | produtos com OC (item encomendado ou recebido)                                                           |  142 |    7 | Sondagem: 140 / 6 (so os COM card; aqui entram tambem os da linha 19)
    14 | produtos SEM OC                                                                                          |  185 |    2 | 
    15 | produtos com item de OC encomendado (OC aberta)                                                          |   78 |    5 | 
    16 | produtos com item de OC recebido                                                                         |   64 |    2 | Sondagem: 64 / 2
    17 | produtos em estado real (recebido ou CQ confirmado)                                                      |   64 |    2 | 
    18 | produtos em real SEM nenhuma OC (CQ confirmado sem item)                                                 |    0 |    0 | 
    19 | produtos com OC e SEM card                                                                               |    2 |    1 | o pedido ficaria sem card: lista do dono
    20 | produtos com card lacrado                                                                                |    5 |    3 | Sondagem: 5 / 3
    21 | lacrado com OC aberta (item encomendado)                                                                 |    3 |    1 | 
    22 | produtos com custo fechado                                                                               |   82 |    0 | Sondagem: 82 / 0
    23 | custo fechado com OC aberta (item encomendado)                                                           |    0 |    0 | 
    24 | custo fechado com OC so recebida                                                                         |    0 |    0 | 
    25 | custo fechado SEM OC                                                                                     |   82 |    0 | 
    30 | card DIFERENTE do produto                                                                                |   29 |    0 | Sondagem: 29 / 0
    31 | card diferente, com OC                                                                                   |   23 |    0 | Sondagem: 23 com OC
    32 | card diferente, ja recebido                                                                              |   14 |    0 | Sondagem: 14 ja recebidos
    33 | card diferente, com custo fechado                                                                        |    1 |    0 | Sondagem: 1 com custo fechado
    34 | card diferente, lacrado                                                                                  |    0 |    0 | Sondagem: 0 lacrados
    35 | card diferente, SEM OC                                                                                   |    6 |    0 | 
    40 | OC DIFERENTE do produto (quantidade, proporcao ou cor)                                                   |    5 |    1 | lista do acerto (oc_difere): 5 / 1
    41 | OC diferente na quantidade                                                                               |    1 |    0 | 
    42 | OC diferente na proporcao                                                                                |    1 |    0 | 
    43 | OC diferente nas cores (ordem, cor, apelido ou quantidade por cor)                                       |    5 |    1 | 
    44 | OC diferente, item recebido                                                                              |    1 |    0 | 
    45 | o que o acerto avalia: card OU OC diferente do produto                                                   |   34 |    1 | lista do acerto: 35 linhas = 32 acerta + 3 pulam
    50 | itens de OC com produto                                                                                  |  142 |    7 | 
    51 | itens ENCOMENDADOS                                                                                       |   78 |    5 | Sondagem: 78 / 5
    52 | itens RECEBIDOS                                                                                          |   64 |    2 | Sondagem: 64 / 2
    53 | itens com grupo DIFERENTE do produto (grupo preenchido)                                                  |    0 |    0 | 
  53.1 | itens com grupo NULO (tolerado: vale o grupo do produto)                                                 |    1 |    0 | o "1 / 142" do ledger (T4-c1) e ESTE grupo nulo; grupo diferente de verdade = 0
  53.2 | itens com grupo diferente OU nulo (o IS DISTINCT FROM do ledger)                                         |    1 |    0 | 
    54 | itens SEM nenhuma cor                                                                                    |    2 |    0 | o item de 0 pecas (encomendado, vazio) e o recebido sem variantes (vira pula_oc_invalida/sem_cores)
    55 | itens com cor_id/cor_apelido_id fora do formato uuid                                                     |    0 |    0 | ledger T4-m1b: 0
    56 | itens com "ordem" de cor invalida                                                                        |    0 |    0 | 
    57 | itens com pedida MALFORMADA (daria 22P02)                                                                |    0 |    0 | ledger T4-m1: 0 (se > 0: trava o Reabrir lacre daquele item; o acerto pula como pula_oc_invalida)
    58 | itens com cor/apelido de OUTRA loja                                                                      |    0 |    0 | 
    59 | itens com qtd_total DIFERENTE da soma da pedida                                                          |    0 |    0 | 
  59.5 | itens com linha de pedida SEM a cor correspondente em variantes                                          |    1 |    0 | 
    60 | itens FORA da proporcao do produto (so item valido: os invalidos ja estao nas linhas acima)              |    0 |    0 | Sondagem: 0 / 0
    61 | itens de OC SEM produto (produto_*_id nulo)                                                              |    0 |    0 | ledger: 0
    70 | produtos integravel/integrado com item de OC (encomendado ou recebido)                                   |    0 |    0 | 
    71 | ... com as cores do item DIFERENTES das chaves da Integracao                                             |    0 |    0 | 
    72 | ... com as cores do item DIFERENTES das cores do produto                                                 |    0 |    0 | 
    80 | produto nao-acessorio SEM proporcao e COM pecas                                                          |    0 |    0 | 
    81 | ... com card                                                                                             |    0 |    0 | 
    82 | ... sem card                                                                                             |    0 |    0 | 
    83 | produtos com card com alguma LINHA do card fora da proporcao do produto                                  |    1 |    0 | 
    84 | LINHAS do card fora da proporcao do produto                                                              |    1 |    0 | Sondagem: 1
    90 | soma das cores DIFERENTE de qtd_total                                                                    |    0 |    0 | Sondagem: 0 / 0
    91 | distribuicao por loja EM USO nas variantes                                                               |    0 |    0 | Sondagem: 0 / 0
    92 | produtos com card e variante de ordem < 1 (o Exportar recusaria)                                         |    8 |    3 | so PA e exportado por exportar_salvar_grades
    93 | ... com pecas (qtd > 0) na variante de ordem < 1                                                         |    8 |    3 | 
    95 | cards custo-fechado ou lacrados cuja OC NAO se aplicaria (item invalido, fora da proporcao ou cor x Integracao) |    0 |    0 | 
   100 | cards COMPRADOS (origem revenda = PA, importado = PI)                                                    |  312 |    9 | 
   101 | card comprado SEM produto                                                                                |    0 |    1 | Sondagem: 1 (e um card importado = coluna pi)
   102 | card comprado com produto da OUTRA familia                                                               |    0 |    0 | 
 102.5 | cards com PA E PI ao mesmo tempo (viola um produto por card; total, nao por familia)                     |    0 |      | um numero so (coluna pa)
   103 | cards comprados enviados a Explosao (enviado_cad)                                                        |   93 |    0 | Sondagem: 93 enviados
   104 | ... SEM recebimento (nenhum item recebido)                                                               |   85 |    0 | E-d4: 85 cards, todos real = planejada
   105 | ... sem recebimento e com real = planejada                                                               |   85 |    0 | Sondagem: 85
   106 | ... sem recebimento e com CQ confirmado                                                                  |    0 |    0 | 
   107 | cards comprados "Enviado para PCP" (cad.enviado_corte)                                                   |    2 |    0 | 
   108 | ... SEM recebimento (o caso P2)                                                                          |    0 |    0 | 
   109 | cards comprados com ordem_criacao_enviada_at = created_at                                                |    0 |    0 | 
 109.5 | cards INTERNOS com ordem_criacao_enviada_at = created_at (so informativo; fora da E2)                    |   10 |      | um numero so (coluna pa)
   110 | vagas do Plan. Tecido ligadas a card comprado                                                            |    0 |    0 | Sondagem: 0
```

### Parte 2 (md5) na cópia

Veredito: `E2 JA APLICADA por inteiro (copia pronta ou ida ja feita); nao e ponto de partida` — 25 `DEPOIS`, 28 `NOVA_PRESENTE`, 3 dependências `ANTES` (iguais antes e depois), 0 `OUTRO`. O que prova: os 53 md5 "DEPOIS" extraídos dos cabeçalhos batem com o texto vivo da cópia (extração correta). Os md5 de "ANTES" e "pre_deploy_e" NÃO podem ser conferidos ao vivo nesta cópia (a E2 está aplicada): vêm das guardas das migrations (ANTES da E2) e dos cabeçalhos de `995000/995500/995700/997500/998000/998700` (pre_deploy_e). Emulei 5 estados trocando, no texto da consulta, só a expressão do md5 vivo (SELECT, nada gravado): todos ANTES → "OK: todas no ANTES…"; tudo "produção de hoje" (11 em PRE_E) → "OK só ANTES das partes (a) e (c)…: 11"; 1 função com md5 estranho → "PARE: md5 INESPERADO em 1…"; 1 função em ANTES e o resto em DEPOIS → "PARE: E2 PELA METADE (52 … 1 …)"; 1 função redefinida AUSENTE → "PARE: 1 função(ões) … NÃO existe". **O que isso prova e o que não prova:** prova a LÓGICA do veredito e a de classificação; NÃO prova os hashes de ANTES/pre_deploy_e (a emulação devolve à consulta os próprios valores da tabela). Os hashes vêm só dos cabeçalhos. Revisão do advisor achou um erro nos hashes e foi corrigido: `salvar_explosao` tinha como `pre_deploy_e` o `6f1fd43c` (que é o DEPOIS da 998000, do próprio Deploy E); o certo é `220e8dc7` (texto de `20261231700000`, a produção de hoje). Reconferi com um parser sobre TODOS os `ACCEPTED-MD5` de `993000…999600`: dos 23 nomes redefinidos pela E2, só os 11 já listados são trocados pelas partes (a)/(c), e a cadeia de cada um termina no ANTES da E2 (inclusive `salvar_explosao`: `220e8dc7 → 6f1fd43c → e88bbaac → 5ae9379a`). As partes 3 e 4 também foram testadas no caminho "lista ausente" (nome de função inexistente, somente-leitura): saem as linhas "AUSENTE" sem erro.

### Partes 3 e 4 (lista do acerto, cópia)

```
acerta              pa 31 | pi 1
pula_custo_fechado  pa 1   (Ave Rara, ACPU0107, custo_fechado)
pula_lacrado        pa 1   (Loja Debugger 64-C, ROVMI10000002, card_lacrado, OC DMARVE-00001)
pula_oc_invalida    pa 1   (Loja Debugger 64-A, ROVMI10000001, sem_cores, estado real, OC DMARVE-00001)
```
Total 35 = 32 acerta + 3 pulam, igual ao ledger.

## Conferência com a Sondagem (29 / 0 / 0 / 78 / 85 / 1 / 1) — TODAS batem

| Sondagem | Linha | Cópia |
|---|---|---|
| 29 cards PA ≠ produto | 30 | 29 (23 com OC, 14 já recebidos, 1 custo fechado, 0 lacrados, como na spec §4) |
| 0 cards PI ≠ produto | 30 | 0 |
| 0 Σ cores ≠ `qtd_total` | 90 | 0 / 0 |
| 78 itens de OC encomendados | 51 | 78 PA (+5 PI); 0 custo fechado (23), 3 lacrados (21) |
| 85 cards comprados enviados sem recebimento, real = planejada | 104/105 | 85 / 85 (todos sem CQ confirmado: linha 106 = 0) |
| 1 linha de card comprado fora da proporção | 84 | 1 (1 produto, linha 83) |
| 1 card comprado sem produto | 101 | 1 — é um card **importado** (coluna PI), não PA |

## Divergências com o ledger e a spec (explicadas)

1. **"item de OC com grupo ≠ produto (cópia: PA 1/142, PI 0/7)"**: o 1 é um item com `grupo_id` **NULO** (tolerado, T4-c1: vale o grupo do produto), não um grupo diferente. Medi as duas coisas: grupo preenchido e diferente = 0/0 (linha 53); nulo = 1/0 (53.1); "diferente OU nulo" (o `IS DISTINCT FROM` do ledger) = 1/0 (53.2).
2. **Itens fora da proporção**: medido sobre itens VÁLIDOS = 0/0 (Sondagem). Sem esse filtro o recebido sem variantes (ROVMI10000001) apareceria como fora da proporção; ele já está nas linhas "sem nenhuma cor" (54), "linha de pedida sem a cor" (59.5) e é o `pula_oc_invalida/sem_cores` da lista. A linha 54 mostra 2 PA: esse recebido e um item vazio (encomendado, 0 peças).
3. **"Com OC" 140/6 da spec** vs 142/7 da linha 13: a spec contou só produtos COM card; os 2 PA + 1 PI com OC e sem card são a linha 19 (a contagem pedida "produto com OC sem card").
4. **md5**: na cópia o veredito é "E2 JÁ APLICADA", não "ANTES" — esperado (a cópia tem 710–760). O PARE de verdade só vale na produção; ver preocupação 1.
5. **Integração (70–72) = 0/0** na cópia (só 1 `integracao_produtos`, `nao_integravel`): a lógica de cor ≠ chaves não executou na cópia. Testei só a expressão `_sku_variante_key` sobre todos os itens PA (142, sem erro). Em produção tem de ser olhada.
6. **`ordem_criacao_enviada_at = created_at`**: 0 em cards comprados; 10 em cards INTERNOS (linha 109.5, informativa).
7. **Variante `ordem < 1`** (Exportar recusaria): 8 PA e 3 PI com card, todos com peças. Só PA passa por `exportar_salvar_grades`; é achado informativo, não coberto pela E2.

## Preocupações (DONE_WITH_CONCERNS)

1. **Os md5 "ANTES" são da cópia local, não da produção.** A produção pode ter texto diferente (precedente: 410000/440000 aceitam dois textos ANTES). Se vier `OUTRO` na produção, o kit PARA e quem decide é o dono; nada aqui foi conferido contra a produção (proibido).
2. **O ANTES da E2 inclui as partes (a) e (c)**: 11 das 25 funções trocam de texto nelas (9 com md5 de produção de hoje lido dos cabeçalhos — `salvar_explosao` corrigido para `220e8dc7` depois da revisão —, 2 que nascem lá). O md5 do Passo 0 de dias antes sai `PRE_E` (OK) e TEM de ser repetido logo antes da 999710. Documentado em `deploys-e-volta.md`. Os hashes de "pre_deploy_e" nunca foram conferidos contra a produção nem contra uma cópia anterior às partes (a): só contra os cabeçalhos.
3. **O ensaio de preço** (rodar + ROLLBACK comparando `modelos.preco_*`) NÃO está no SQL do Passo 0 (exige o `rodar`, que grava); ficou como procedimento no `deploys-e-volta.md` para o script do ensaio do kit.
4. **Cabeçalho do `999730_down.sql` ainda diz SHARE ROW EXCLUSIVE** para o DROP TRIGGER (o lock real é ACCESS EXCLUSIVE; ledger N4, ainda aberto). Não toquei no arquivo; a nota em `deploys-e-volta.md` já diz o certo.
5. A parte 1 é uma consulta grande (50 KB de SQL, 14 CTEs de apoio). Leva ~0,4 s na cópia; em produção (mais linhas) deve continuar curta, mas não medi. Não é "embutível" no estilo de `lossg_passo0.sql` (um único SELECT sem `;`): são 4 SELECTs com `;`, para rodar por `psql -f`.
6. O número das linhas 43/72 ("cor ≠") usa a mesma imagem (ordem, cor, apelido, qtd por cor) da lista do acerto; item com dado malformado conta como "≠".
7. **Ordem da volta no PLANO (Tarefa 13 e "Verificação final") está errada:** `SITE → 999760_down → [_e2_grade_acerto_desfazer só se o dono mandar]`. O `999760_down` faz `DROP FUNCTION _e2_grade_acerto_desfazer()` (e as outras 4): o desfazer tem de vir ANTES do `999760_down`. Corrigi só em `deploys-e-volta.md`; o plano (`docs/superpowers/plans/2026-12-26-grade-pa-pi-mao-dupla.md` linha ~403) e o `task-13-brief.md` repetem a ordem errada: a Tarefa 13 vai reescrever a seção, atenção.
8. Não invoquei o `task-observer` do CLAUDE.md global (executor de tarefa em arquivo; nenhum uso extra).

## Correção rodada 1 (I-1, m-1..m-4)

**Status: DONE_WITH_CONCERNS.** Banco: só a cópia local (`127.0.0.1:54422`), toda sessão com `PGOPTIONS='-c default_transaction_read_only=on'` (confirmado: `CREATE TEMP TABLE` falha nela). `/tmp/dburl.txt` não usado, sem vitest, sem subagente, nada em segundo plano, nada em `src/`, 5190/5173/5191 intocadas. Os cabeçalhos de `999730_down`/`999755_down` ficaram para a Task 13.

### Commits
- `chore/feat` do SQL `supabase/consultas/e2_grade_passo0.sql` (parte 5, `momento`, 2 dependências, gatilhos).
- `docs` de `docs/regras/deploys-e-volta.md` (procedimentos (1), (2), (3), (5) e o parágrafo do Passo 0).
- este relatório (commit próprio). Os hashes saem no retorno ao coordenador.

### I-1 — PARTE 5 (preço), só leitura
A conta é a de `_pa_recomputar_precos_modelo_core` e `_imp_recomputar_precos_modelo_core`, lidas na cópia, reproduzida em SELECT: **PA** custo = `valor_unitario × (1 − desconto_pct/100) + Σ modelo_etiquetas.custo_previsto + Σ modelo_servico_mo.valor`; **PI** custo = `_imp_custo_landed(id)` (STABLE) + Σ mão de obra; por canal: preço FIXO manda; senão `round(custo × markup, 2)` se markup > 0; senão NULL; o varejo congelado pela Integração (`_integracao_campo_travado`, STABLE) fica o atual. "Diferente" usa a mesma comparação da guarda de preço fechado (atacado em 2 casas, varejo sem arredondar). "Canal com preço fechado" = canal que muda E `preco_atacado_fechado_em`/`preco_varejo_fechado_em` preenchido. Nada que grave é chamado (`_preco_comprado_fechado_barra` e os `_core` não são chamados). Dois resultados, `5a` (resumo) e `5b` (lista: loja, REF, nome, fonte, canal, fechado, atacado atual/esperado, varejo atual/esperado; até 50; canal fechado primeiro). Antes da 999760 mostram "AUSENTE" (a linha 1 e as 30–32 valem desde já). A linha 1 do resumo confere que as 4 funções da conta (`_pa_/_imp_recomputar_precos_modelo_core`, `_imp_custo_landed`, `_integracao_campo_travado`) têm o md5 da cópia; se não, PARE e reler em produção.

**Resultado na cópia (27/dez), saída da `5a` (rótulos abreviados; os números são os reais):**
```
 1 | funcoes da conta de preco com o MESMO texto da copia local (de 4)                  |  4 |    | ok
10 | linhas ACERTA da lista do acerto                                                   | 31 |  1 |
11 |   ... produto SEM card (modelo_id nulo): o recalculo sai sem mexer em preco        |  2 |  0 | sao os produtos com OC e sem card da linha 19 da parte 1
20 | preco gravado DIFERENTE do que o recalculo daria (qualquer canal)                  |  0 |  0 |
21 |   ... so em canal SEM fechamento                                                   |  0 |  0 |
22 |   ... em canal COM PRECO FECHADO (decisao do dono ANTES do rodar)                  |  0 |  0 |
23 |       varejo (preco_venda) fechado e diferente                                     |  0 |  0 |
24 |       atacado fechado e diferente                                                  |  0 |  0 |
25 | das da linha 20, com fonte = oc                                                    |  0 |  0 |
26 |   ... com canal fechado                                                            |  0 |  0 |
30 | INFORMATIVO: todos os produtos com card cujo preco difere do recalculo             |  1 |  0 |
31 |   ... com canal fechado                                                            |  0 |  0 |
32 |   ... FORA da lista do acerto (o acerto nao mexe)                                  |  1 |  0 |
```
`5b`: 0 linhas (nada difere dentro do acerto). **O 1 PA do revisor, conferido:** `ONV0000001` "Vestido Teste": custo 32,99 × 0,90 = 29,691; markup 2,22 → atacado esperado 65,91 (gravado 65,91, ok) e varejo esperado 65,91 (gravado **146,32** = 65,91 × 2,22, a fórmula ANTIGA "atacado × markup varejo"); não fechado, sem Integração, **fora do acerto** (linha 32 = 1). Ou seja, a diferença é real e a minha conta está certa: ela bate em 311 de 312 produtos PA e em 8 de 8 PI com card. A `fonte`: das 32 linhas `acerta`, 27 são `oc` (26 PA + 1 PI) e 5 `produto`; só a `oc` passa por `_grade_comprado_oc_para_produto` (chama o recálculo quando o produto muda); `produto → card` não chama. As linhas 20–24 contam TODAS as `acerta`, como o brief pede; 25–26 mostram só as `oc`.

**Teste da lista e do "fechado" (variantes só de teste no scratchpad, não commitadas, só SELECT):** (A) trocando a lista do acerto por "todos os produtos com card": `5a` 20 = 1 PA, 21 = 1, 22 = 0; `5b` mostra `lojaX | ONV0000001 | Vestido Teste | oc | varejo | | 65.91 | 65.91 | 146.32 | 65.91`. (B) forçando `varejo_fechado = true`: 21 = 0, **22 = 1, 23 = 1, 24 = 0** e a 5b mostra `FECHADO varejo`. Isto prova que a separação fechado/resto e a lista funcionam; a cópia em si não tem caso.

### m-1 — `-v momento=pre710`
O arquivo define `momento = padrao` quando a variável não vem (`\if :{?momento}`: precisa de um psql que conheça `:{?var}`, que eu lembro ser o 13 em diante e não consegui testar versão antiga; o local é 15.18; **conferir `psql --version` no kit**). Com `pre710`: função em `PRE_E` → `PARE: as partes (a)/(c) do Deploy E nao entraram por inteiro (N funcao(oes) ... PRE_E); nada de ida`; gatilho `trg_aac_e2_*` já existente → PARE; valor de `momento` diferente de `pre710` → PARE. Sem a variável nada mudou. Emulei os estados de produção trocando só a expressão do md5 vivo em cópias de teste (só SELECT): "produção de hoje" → padrão `OK so ANTES das partes (a) e (c)… 11`, `pre710` → **PARE** (11 em PRE_E); "tudo no ANTES" → padrão e `pre710` ambos `OK: todas no ANTES…`; "tudo no ANTES + gatilhos" → padrão OK, `pre710` **PARE** por gatilho; função de existência ausente → PARE nas duas; `-v momento=foo` → PARE. Na cópia: padrão e `pre710` dão `E2 JA APLICADA…` (a E2 está aplicada), exit 0, 174 linhas nas duas.

### m-4 — dependências e gatilhos (parte 2)
2 linhas novas, tipo `existe` (só EXISTIR, como a guarda da 999720 que confere `to_regprocedure`, não o texto: as duas funções mudam de texto em deploys seguintes): `_e1_grade_gravar(uuid,jsonb,jsonb,text)` e `_audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)`; ausente → o veredito dá PARE (mesma regra de "função de que a E2 depende AUSENTE"; testei trocando o nome). 1 linha `gatilhos trg_aac_e2_* ja existentes`: `AUSENTE (ok)` / `PRESENTE <nomes>` / com `pre710` `PARE: PRESENTE <nomes>`; na cópia: `trg_aac_e2_card_um_produto, trg_aac_e2_origem_oc, trg_aac_e2_vinculo_oc`. As contas de "DEPOIS/NOVA_PRESENTE/ANTES" do veredito passaram a olhar `tipo IN ('nova','redefinida')` (antes `<> 'dependencia'`), para as linhas `existe` não entrarem nelas.

### m-2, m-3 e o procedimento (3) — doc `deploys-e-volta.md`
- m-2: item (5) agora diz que também pegam ACCESS EXCLUSIVE (bloqueando até leitura enquanto esperam) o `999755_down` (4 DROP TRIGGER) e os `_down_drop` da 730 e da 755: horário calmo na ida e na volta. Os cabeçalhos dos `_down` continuam como estão (Task 13).
- m-3: `P0409` entrou na lista de "repetir" ao lado de `55P03`/`40P01`; `42501` não se repete.
- I-1: o procedimento (3) "ensaio de preço na cópia" foi trocado por: "a PARTE 5 do Passo 0, rodada em PRODUÇÃO (só leitura), lista os preços que o acerto mudaria; o dono vê a lista antes do acerto" (com como ler as linhas 20–26 e que a 22 > 0 é decisão do dono). Também: o parágrafo do Passo 0 (6 resultados, 2 funções de existência, gatilhos, segunda rodada com `pre710`) e o item (1) (partes 3–5).

### Preocupações
1. Os 4 md5 da linha 1 da `5a` são da CÓPIA LOCAL (não achei os `_core` de preço nos cabeçalhos ACCEPTED-MD5 de nenhuma migration, então não dá para conferir contra produção por arquivo). Se produção tiver outro texto, a linha 1 dá PARE na hora de rodar; é o lugar certo para pegar isso.
2. A cópia tem 0 diferenças dentro do acerto; a lista e o "fechado" só foram exercitados nas variantes de teste. O número que importa (linha 22) só se sabe rodando em produção, depois da 999760 e antes do `rodar`.
3. Dois fatos de leitura que o kit precisa respeitar: o veredito sai no texto da coluna `estado` da linha `>>> VEREDITO` (use `-At` e filtre `>>> VEREDITO`); com `pre710`, "E2 JA APLICADA…" não começa com PARE, então o kit só pode seguir quando o texto começar com `OK: todas no ANTES`.
4. `5a` e `5b` repetem o mesmo encadeamento de CTEs (psql somente-leitura não cria view/temp); mexeu em uma, mexa na outra (comentário no arquivo).
5. A parte 5 calcula o preço de TODO produto com card (para as linhas 30–32): 0,4 s na cópia (320 produtos); em produção deve ser pouco maior, não medi.
6. Fiz o `task-observer` carregar (CLAUDE.md global) mas não gravei nada no log (executor de tarefa em arquivo).

### Complemento da conferência (revisão do advisor, mesma rodada)

**a) Parte 5 no caminho "lista ausente" (o de produção antes da 999760).** Cópia da parte 5 com `_e2_grade_acerto_lista()` trocada por um nome inexistente (em 5a e 5b; só SELECT, `ON_ERROR_STOP=1`, read-only): **exit 0, stderr vazio**. Saída (espaços de alinhamento reduzidos, texto das notas cortado):
```
5a | 0 | AUSENTE: a lista do acerto so existe depois da 999760 (as linhas 10-26 ficam em 0; a 1 e as 30-32 valem desde ja) |  |  |
5a | 1 | funcoes da conta de preco com o MESMO texto da copia local (de 4) | 4 | | ok
5a | 10 | linhas ACERTA da lista do acerto | 0 | 0
5a | 11, 20, 21, 22, 23, 24, 25, 26 | (todas) | 0 | 0
5a | 30 | INFORMATIVO: todos os produtos com card cujo preco difere do recalculo | 1 | 0
5a | 31 | ... com canal fechado | 0 | 0
5a | 32 | ... FORA da lista do acerto (o acerto nao mexe) | 1 | 0
5b | AUSENTE: a lista so existe depois da 999760   (1 linha)
```

**b) Parte 2, linhas novas, literais das duas rodadas na cópia** (padrão e `-v momento=pre710`; espaços reduzidos). O brief pedia linhas "AUSENTE/OK"; as de existência imprimem `EXISTE` quando a função existe e `AUSENTE` quando falta (aí o veredito dá PARE), e a dos gatilhos imprime `AUSENTE (ok)` / `PRESENTE …` / `PARE: PRESENTE …`.
```
-- padrao
 2 md5 | 720 | _audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) | existe | EXISTE | 216e0868db2e6f8e7b4b9888ebea3807 | | |
 2 md5 | 720 | _e1_grade_gravar(uuid,jsonb,jsonb,text) | existe | EXISTE | 9c07d68e31e1fc3da93b35e2d02e8e14 | | |
 2 md5 | 730/755 | gatilhos trg_aac_e2_* ja existentes (antes da 999710 nenhum pode existir) | gatilho | PRESENTE trg_aac_e2_card_um_produto, trg_aac_e2_origem_oc, trg_aac_e2_vinculo_oc | | | |
 2 md5 | ZZZ | >>> VEREDITO | | E2 JA APLICADA por inteiro (copia pronta ou ida ja feita); nao e ponto de partida | | | |
-- pre710
 2 md5 | 720 | _audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean) | existe | EXISTE | 216e0868db2e6f8e7b4b9888ebea3807 | | |
 2 md5 | 720 | _e1_grade_gravar(uuid,jsonb,jsonb,text) | existe | EXISTE | 9c07d68e31e1fc3da93b35e2d02e8e14 | | |
 2 md5 | 730/755 | gatilhos trg_aac_e2_* ja existentes (antes da 999710 nenhum pode existir) | gatilho | PARE: PRESENTE trg_aac_e2_card_um_produto, trg_aac_e2_origem_oc, trg_aac_e2_vinculo_oc | | | |
 2 md5 | ZZZ | >>> VEREDITO | | E2 JA APLICADA por inteiro (copia pronta ou ida ja feita); nao e ponto de partida | | | |
```
(Na cópia o veredito é "E2 JA APLICADA" nas duas porque a E2 está aplicada; o PARE de `PRE_E`, o de gatilho e o `OK: todas no ANTES` foram provados nas variantes emuladas descritas em m-1.)

**c) Procedência das 4 funções da conta** (última migration que define cada uma, pelo nome): `_pa_/_imp_recomputar_precos_modelo_core` = `20261221150000_fechamento_guarda_preco_comprado.sql`; `_imp_custo_landed` = `20260904160000_produtos_importados_rpcs.sql`; `_integracao_campo_travado` = `20261007130000_integracao_4_trava.sql`. Todas anteriores às migrations do Deploy A (`20261231140000`), então já estão em produção; a parte 5 as chama sem `to_regprocedure`, e a linha 1 pega o caso de o texto de produção ser outro (se a função faltasse, a consulta quebraria: improvável, ficam pelo menos do 50º deploy).

**d) Preocupação nova — PI e `qtd_total`.** O preço esperado usa o produto de ANTES do acerto. Para PA tanto faz (a conta não usa quantidade). Para PI, `_imp_custo_landed` devolve 0 quando `qtd_total <= 0`, e o caminho `oc` regrava `qtd_total` antes do recálculo: um PI que cruze o zero (de > 0 para ≤ 0 ou o contrário) mudaria de preço sem aparecer na linha 20. Na cópia: o único PI `acerta` (`ROVMI10000004`, fonte `oc`) tem produto 104 e item 104 (não cruza), e há 0 PI com card e `qtd_total <= 0`. Em produção não se sabe; o olhar do dono sobre a parte 1 (itens de 0 peças, linha 54) cobre o caso. Não criei linha de contagem para isso (só cobriria metade do cruzamento).

## Correção rodada 2 (I-A, m-A, m-B)

**Status: DONE_WITH_CONCERNS.** Banco: só a cópia local (`127.0.0.1:54422`). As leituras e o arquivo inteiro rodaram com `PGOPTIONS='-c default_transaction_read_only=on'`. As gravações das provas ficaram só em transações MINHAS (`BEGIN READ WRITE … ROLLBACK`), sem DDL. `/tmp/dburl.txt` não usado, sem vitest, sem subagente, nada em segundo plano, nada em `src/`, 5190/5173/5191 intocados. Arquivos: `supabase/consultas/e2_grade_passo0.sql` e `docs/regras/deploys-e-volta.md` (procedimento (3) e o parágrafo do Passo 0). Os hashes dos commits saem no retorno ao coordenador.

### I-A — PI que cruza `qtd_total` ≤ 0 (parte 5, 5a E 5b)
- **Mudança (idêntica nas duas cópias do encadeamento, conferido por script: 4291 = 4291 caracteres).** O `query_to_xml` da lista passa a trazer também `oc_difere`, `qtd_total_item` e `qtd_total_produto` (a `muda` da lista). Na CTE `av` nasce `cruza` = produto com card (`fpid`), item presente (`qtd_total_item` não nulo) e `(item > 0) <> (produto > 0)` (produto nulo conta como 0). `dif` = `toca_atac OR toca_varejo OR cruza`. `dif_fechado` = `((toca_atac OR cruza) AND atac_fechado) OR ((toca_varejo OR cruza) AND varejo_fechado)`: a linha que cruza o zero conta nos DOIS canais, porque não dá para prever qual muda. As contas de `pf` (`toca_*`) e as linhas 30–32 ficam como eram.
- **5a.** As linhas 20–22 e 25–26 passam a contar a `cruza` pelo `dif`/`dif_fechado`. As linhas 23 e 24 usam `(toca_* OR cruza) AND *_fechado` (assim 22 continua sendo a união de 23 e 24). **Linha nova 27** = quantas entraram por cautela (com nota). `fpid IS NULL` (sem card) nunca cruza.
- **5b.** Coluna nova `motivo` (a última): `qtd_total passa pelo zero (item X, produto Y): preco imprevisivel; os valores esperados usam a qtd de hoje do produto; conferir`. A coluna `canal` mostra `a conferir` quando só a `cruza` pôs a linha ali (antes caía em "varejo") e `fechado` mostra os canais fechados da `cruza`. A linha `AUSENTE` ganhou o NULL da coluna nova.
- **Prova na cópia, transação minha desfeita, PI `ROVMI10000004` (`05665047…`).** Preparo: `markup_atacado = 2`, atacado gravado em 103,20 (o que a 5b esperava) e FECHADO. Arquivos de prova em `/private/tmp/claude-501/s/466887887068/scratchpad/t14fix2/` (`cenarioA.sql`, `cenarioB.sql`, `A_old.out`, `A_new.out`, `B_old.out`, `B_new.out`).

| Cenário | Parte 5 ANTES da correção (HEAD) | Parte 5 DEPOIS (esta correção) | `_e2_grade_acerto_rodar('sim')` na transação |
|---|---|---|---|
| A0: item íntegro (item 104, produto 104) | linhas 20, 22, 24: 0 \| 0 | linhas 20, 22, 24, 27: 0 \| 0 (sem falso alarme) | n/d |
| A1: item da OC zerado (`qtd_total 0`, pedida 0, cores mantidas), produto com 104 (`qtd_total_item: 0`, `qtd_total_produto: 104`) | 20 = 0 \| 0, 22 = 0 \| 0, 24 = 0 \| 0 e 5b vazia | **20, 22, 24, 25, 26, 27 = 0 \| 1**; 5b: `pi, ROVMI10000004, oc, a conferir, FECHADO atacado, atual 103.20, esperado 103.20, motivo "qtd_total passa pelo zero (item 0, produto 104)…"` | `qtd_total 0`, **`preco_atacado 0.00`, fechado = t** |
| B0 (sentido inverso): produto com `qtd_total 0`, item com 104, atacado FECHADO em 0,00 | 20, 22, 24 = 0 \| 0 | **20, 22, 24, 27 = 0 \| 1**, 5b com o motivo (item 104, produto 0) | `qtd_total 104`, **`preco_atacado 103.20`**, fechado = t |

Ou seja: a parte 5 passou a mostrar a linha nos dois sentidos, e a gravação silenciosa que o revisor provou (preço fechado indo a 0,00 e a 103,20) acontece exatamente nas linhas que a 5a/5b agora apontam.

### m-A — linhas 25 e 26 por `oc_difere`
As linhas 25 e 26 passam a filtrar `fonte = 'oc' AND oc_difere` (só essas chamam o recálculo, porque só nelas o produto muda); as linhas 20–24 continuam contando todas, por cautela. O texto da 25 e a nota dizem isso. A doc (item (3)) foi corrigida. Como `oc_difere` é verdadeiro sempre que `qtd_total_item` difere de `qtd_total_produto` (conferido em `_e2_grade_acerto_lista_core`, `20261231999760`), toda linha `cruza` também entra nas 25–26.

### m-B — gatilho `trg_aac_e2_*` presente, tudo no ANTES
O veredito `PARE: ja existe gatilho da E2 (…) antes da 999710; nada de ida` agora vale em qualquer modo (a condição `momento = pre710` saiu). Continua depois do `E2 JA APLICADA…` (com a E2 inteira aplicada o gatilho é normal e não dá PARE). A linha dos gatilhos na parte 2 deixa de gritar PARE sozinha: mostra `PRESENTE … (so e normal com a E2 ja aplicada por inteiro; senao o veredito da ultima linha e PARE)`. Cabeçalho do SQL e doc ajustados. Prova (emulação só leitura: trocando o `md5_vivo` por `md5_antes` e o `gat` por 1 gatilho; `emu_antes_comgat.sql` e `emu_antes_semgat.sql`): tudo no ANTES **com gatilho** = PARE nos modos padrão e `pre710`; **sem gatilho** = `OK: todas no ANTES da E2…` nos dois (controle).

### Rodadas do arquivo inteiro (item 4)
`PGOPTIONS='-c default_transaction_read_only=on' psql -X -v ON_ERROR_STOP=1 -P pager=off -f …`: sem variável, `-v momento=pre710` e `-v momento=foo` = **exit 0, 175 linhas, stderr vazio** nos três. Na cópia o veredito é `E2 JA APLICADA…` (os dois primeiros) e `PARE: -v momento so aceita pre710…` (`foo`).

### Preocupações
1. **Cautela vale para PA também.** A condição segue o brief ("toda linha `acerta`"). A conta do PA (`_pa_recomputar_precos_modelo_core`) não lê `qtd_total`, então uma linha de PA que cruze o zero é falso alarme (só mostra mais, nunca esconde). Se o coordenador preferir só PI, é trocar `z.cruza` por `(a.fam = 'pi' AND …)` na CTE `av`, nas duas cópias. Na cópia local não há nenhuma linha que cruze (a linha 27 dá 0 \| 0).
2. **Valores esperados da linha `cruza` não são o preço real.** A 5b mostra o esperado calculado com a quantidade de hoje do produto (por isso `atual = esperado` nos cenários); o motivo diz isso. A conta exata (custo = só mão de obra quando a quantidade é ≤ 0) não foi feita: a pergunta 1 do revisor ficou como "marcar por cautela", conforme o brief.

### Complemento da conferência (revisão do advisor, mesma rodada)
- **Premissa do I-A conferida na função.** `_imp_custo_landed` (lida na cópia): `qtd_total` entra como multiplicador da mercadoria e do frete e como divisor final (`return v_total_brl / p.qtd_total`), e as etapas são todas percentuais dessas bases; não há parcela fixa. Para `qtd_total > 0` o custo unitário não depende da grandeza da quantidade; só a guarda `coalesce(p.qtd_total,0) <= 0` (devolve 0) pesa. Então o cruzamento do zero é mesmo o único caso de preço imprevisível por quantidade, e uma diferença de quantidade com as duas > 0 não muda preço (não ampliei a correção).
- **Linhas 25 e 26 no A1.** `A_new.out`: baseline (A0) 25 = 0 \| 0 e 26 = 0 \| 0; no A1, 25 = 0 \| 1 e 26 = 0 \| 1 (a `cruza` tem `oc_difere = true`).
- **Texto velho corrigido:** a linha 0 `AUSENTE` da 5a dizia "as linhas 10-26 ficam em 0"; passou a "10-27" (commit novo, sem amend).
- **Variante de produção antes da 999760** (parte 5 com `_e2_grade_acerto_lista()` renomeada, cópia no scratchpad `parte5_ausente.sql`): exit 0, stderr vazio; 5a mostra a linha 0 AUSENTE, linha 1 = 4 ok, as linhas 10–27 em 0 e 30–32 valendo; 5b mostra a linha AUSENTE (15 colunas fechando). Arquivo inteiro de novo nos dois modos: exit 0, 175 linhas.
- **Efeitos além do pedido (para o revisor):** (1) a linha dos gatilhos da parte 2 perdeu o prefixo `PARE:` também em `pre710` (o PARE fica só no veredito); (2) gatilho presente com funções em `PRE_E` no modo padrão também dá PARE agora, não só com "tudo no ANTES" (lado seguro).
