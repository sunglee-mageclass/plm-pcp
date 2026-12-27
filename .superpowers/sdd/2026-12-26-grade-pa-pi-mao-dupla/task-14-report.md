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
    10 |  produtos                                                                                                |  327 |    9 | Sondagem: 327 / 9
    11 |  produtos com card                                                                                       |  312 |    8 | Sondagem: 312 / 8
    12 |  produtos SEM card                                                                                       |   15 |    1 | 
    13 |  produtos com OC (item encomendado ou recebido)                                                          |  142 |    7 | Sondagem: 140 / 6 (so os COM card; aqui entram tambem os da linha 19)
    14 |  produtos SEM OC                                                                                         |  185 |    2 | 
    15 |  produtos com item de OC encomendado (OC aberta)                                                         |   78 |    5 | 
    16 |  produtos com item de OC recebido                                                                        |   64 |    2 | Sondagem: 64 / 2
    17 |  produtos em estado real (recebido ou CQ confirmado)                                                     |   64 |    2 | 
    18 |  produtos em real SEM nenhuma OC (CQ confirmado sem item)                                                |    0 |    0 | 
    19 |  produtos com OC e SEM card                                                                              |    2 |    1 | o pedido ficaria sem card: lista do dono
    20 |  produtos com card lacrado                                                                               |    5 |    3 | Sondagem: 5 / 3
    21 |    lacrado com OC aberta (item encomendado)                                                              |    3 |    1 | 
    22 |  produtos com custo fechado                                                                              |   82 |    0 | Sondagem: 82 / 0
    23 |    custo fechado com OC aberta (item encomendado)                                                        |    0 |    0 | 
    24 |    custo fechado com OC so recebida                                                                      |    0 |    0 | 
    25 |    custo fechado SEM OC                                                                                  |   82 |    0 | 
    30 |  card DIFERENTE do produto                                                                               |   29 |    0 | Sondagem: 29 / 0
    31 |    card diferente, com OC                                                                                |   23 |    0 | Sondagem: 23 com OC
    32 |    card diferente, ja recebido                                                                           |   14 |    0 | Sondagem: 14 ja recebidos
    33 |    card diferente, com custo fechado                                                                     |    1 |    0 | Sondagem: 1 com custo fechado
    34 |    card diferente, lacrado                                                                               |    0 |    0 | Sondagem: 0 lacrados
    35 |    card diferente, SEM OC                                                                                |    6 |    0 | 
    40 |  OC DIFERENTE do produto (quantidade, proporcao ou cor)                                                  |    5 |    1 | lista do acerto (oc_difere): 5 / 1
    41 |    OC diferente na quantidade                                                                            |    1 |    0 | 
    42 |    OC diferente na proporcao                                                                             |    1 |    0 | 
    43 |    OC diferente nas cores (ordem, cor, apelido ou quantidade por cor)                                    |    5 |    1 | 
    44 |    OC diferente, item recebido                                                                           |    1 |    0 | 
    45 |  o que o acerto avalia: card OU OC diferente do produto                                                  |   34 |    1 | lista do acerto: 35 linhas = 32 acerta + 3 pulam
    50 |  itens de OC com produto                                                                                 |  142 |    7 | 
    51 |    itens ENCOMENDADOS                                                                                    |   78 |    5 | Sondagem: 78 / 5
    52 |    itens RECEBIDOS                                                                                       |   64 |    2 | Sondagem: 64 / 2
    53 |  itens com grupo DIFERENTE do produto (grupo preenchido)                                                 |    0 |    0 | 
  53.1 |  itens com grupo NULO (tolerado: vale o grupo do produto)                                                |    1 |    0 | o "1 / 142" do ledger (T4-c1) e ESTE grupo nulo; grupo diferente de verdade = 0
  53.2 |  itens com grupo diferente OU nulo (o IS DISTINCT FROM do ledger)                                        |    1 |    0 | 
    54 |  itens SEM nenhuma cor                                                                                   |    2 |    0 | o item de 0 pecas (encomendado, vazio) e o recebido sem variantes (vira pula_oc_invalida/sem_cores)
    55 |  itens com cor_id/cor_apelido_id fora do formato uuid                                                    |    0 |    0 | ledger T4-m1b: 0
    56 |  itens com "ordem" de cor invalida                                                                       |    0 |    0 | 
    57 |  itens com pedida MALFORMADA (daria 22P02)                                                               |    0 |    0 | ledger T4-m1: 0 (se > 0: trava o Reabrir lacre daquele item; o acerto pula como pula_oc_invalida)
    58 |  itens com cor/apelido de OUTRA loja                                                                     |    0 |    0 | 
    59 |  itens com qtd_total DIFERENTE da soma da pedida                                                         |    0 |    0 | 
  59.5 |  itens com linha de pedida SEM a cor correspondente em variantes                                         |    1 |    0 | 
    60 |  itens FORA da proporcao do produto (so item valido: os invalidos ja estao nas linhas acima)             |    0 |    0 | Sondagem: 0 / 0
    61 |  itens de OC SEM produto (produto_*_id nulo)                                                             |    0 |    0 | ledger: 0
    70 |  produtos integravel/integrado com item de OC (encomendado ou recebido)                                  |    0 |    0 | 
    71 |    ... com as cores do item DIFERENTES das chaves da Integracao                                          |    0 |    0 | 
    72 |    ... com as cores do item DIFERENTES das cores do produto                                              |    0 |    0 | 
    80 |  produto nao-acessorio SEM proporcao e COM pecas                                                         |    0 |    0 | 
    81 |    ... com card                                                                                          |    0 |    0 | 
    82 |    ... sem card                                                                                          |    0 |    0 | 
    83 |  produtos com card com alguma LINHA do card fora da proporcao do produto                                 |    1 |    0 | 
    84 |  LINHAS do card fora da proporcao do produto                                                             |    1 |    0 | Sondagem: 1
    90 |  soma das cores DIFERENTE de qtd_total                                                                   |    0 |    0 | Sondagem: 0 / 0
    91 |  distribuicao por loja EM USO nas variantes                                                              |    0 |    0 | Sondagem: 0 / 0
    92 |  produtos com card e variante de ordem < 1 (o Exportar recusaria)                                        |    8 |    3 | so PA e exportado por exportar_salvar_grades
    93 |    ... com pecas (qtd > 0) na variante de ordem < 1                                                      |    8 |    3 | 
    95 |  cards custo-fechado ou lacrados cuja OC NAO se aplicaria (item invalido, fora da proporcao ou cor x Integracao) |    0 |    0 | 
   100 |  cards COMPRADOS (origem revenda = PA, importado = PI)                                                   |  312 |    9 | 
   101 |    card comprado SEM produto                                                                             |    0 |    1 | Sondagem: 1 (e um card importado = coluna pi)
   102 |    card comprado com produto da OUTRA familia                                                            |    0 |    0 | 
   103 |  cards comprados enviados a Explosao (enviado_cad)                                                       |   93 |    0 | Sondagem: 93 enviados
   104 |    ... SEM recebimento (nenhum item recebido)                                                            |   85 |    0 | E-d4: 85 cards, todos real = planejada
   105 |    ... sem recebimento e com real = planejada                                                            |   85 |    0 | Sondagem: 85
 105.5 |  cards com PA E PI ao mesmo tempo (viola um produto por card; total, nao por familia)                    |    0 |      | um numero so (coluna pa)
   106 |    ... sem recebimento e com CQ confirmado                                                               |    0 |    0 | 
   107 |  cards comprados "Enviado para PCP" (cad.enviado_corte)                                                  |    2 |    0 | 
   108 |    ... SEM recebimento (o caso P2)                                                                       |    0 |    0 | 
   109 |  cards comprados com ordem_criacao_enviada_at = created_at                                               |    0 |    0 | 
 109.5 |  cards INTERNOS com ordem_criacao_enviada_at = created_at (so informativo; fora da E2)                   |   10 |      | um numero so (coluna pa)
   110 |  vagas do Plan. Tecido ligadas a card comprado                                                           |    0 |    0 | Sondagem: 0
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
