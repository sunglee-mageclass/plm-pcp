# Grade do Produto Acabado/Importado ↔ card do Planejamento em mão dupla (Deploy E, parte d — "E2")

**Data:** 26/dez/2026 · **Worktree:** `deploy-e` (branch `deploy-e/integra`, base `46b40d8a`) · **Migrations:** depois da `999700`
**Desenho APROVADO pelo dono em 26/dez ("ok").** Base: fechado em 11/dez (memória `project_grade_pa_pi_mao_dupla`, perguntas P1–P3 + hierarquia) e reconfirmado em 26/dez ("pode seguir").
**Regras a ler antes de construir:** `docs/regras/produto-acabado-importado.md`, `oc-varios-produtos.md`, `grade-e1-plano-x-card.md`,
`lacrado.md`, `custo-preco-markup.md` (custo fechado), `seguranca.md`, `deploys-e-volta.md`, `auditoria.md`.

## 1. Intenção (o porquê)

Hoje, no Produto Acabado (PA), a grade digitada na tela do produto (peso, quantidade por cor e proporção) só chega ao card do
Planejamento se alguém clicar em ⋯ → "Aplicar ao modelo". O caminho contrário não existe: mudar a grade no card nunca volta ao produto.
O Produto Importado (PI) nem tem o "Aplicar". Por isso, 29 cards da cópia local já estão diferentes do próprio produto.

O dono quer **uma grade só**: mudou de um lado, o outro acompanha. A ordem de quem manda é a do processo físico. Primeiro vale o que foi
contado na Expedição, depois o que foi pedido ao fornecedor, e só então o planejamento.

## 2. Metas, não-metas, anti-metas

**Metas**
- PA/PI e card refletem um ao outro ao salvar, sem botão.
- Com OC, quem manda é a OC: a mudança na OC chega ao produto e ao card.
- Quando a grade foge da proporção, o Salvar é recusado com "Verifique a proporção" em todo lugar que edita a grade.
- O "Aplicar ao modelo" sai.
- No dia da ida, os cards divergentes são acertados uma vez, com lista e backup.
- O PI ganha o mesmo comportamento do PA.

**Não-metas**
- Não muda a grade REAL (CQ/Expedição), a meta Programada nem a grade do card interno (produção própria).
- Não muda a distribuição por loja, o rateio por peso do PI (`ratearPorPeso`) nem o cálculo da matriz (`_pa_grade_variante`).
- Não ganha grade editável: a Lista e o Exportar do PI, que continuam só leitura.

**Anti-metas (seria fracasso mesmo funcionando)**
- Salvar um lado e o outro ficar pela metade. A troca é tudo ou nada, na mesma transação.
- Uma trava existente (Lacrado, custo fechado, grade real) ser furada pela troca.
- Eco ou ping-pong entre os dois lados, ou o rev de um lado mudar sem motivo e derrubar o Salvar de quem está editando o outro.
- Mexer na Programada ou na grade real.

## 3. Regras decididas pelo dono (não reabrir)

1. **Hierarquia** (11/dez): grade REAL da Expedição/CQ (o "chefe") › OC › PA/PI ↔ card. Quem está abaixo nunca muda quem está acima.
2. **Sem OC:** PA/PI ↔ card em mão dupla ao salvar de qualquer lado.
3. **Com OC:** a OC manda e reflete no PA/PI e no card. Os dois ficam só leitura, com o aviso "ajuste pela OC nº X". Numa OC com vários produtos, cada
   item manda só na grade do próprio produto.
4. **Proporção:**
   - Uma cor fora da proporção do produto barra o Salvar com "Verifique a proporção". A tela mostra a cor e como ficaria certa.
   - Uma cor na proporção, mas com outra quantidade, é aceita: mudam a quantidade da cor e o total do produto.
   - Vale no Sheet, na Lista, no Exportar e na OC.
5. **Grade real existe:** a planejada trava, e as telas mostram "Planejada × Real".
6. **Acerto único na ida:**
   - com OC, vale a OC; sem OC, vale o PA/PI, e o card é refeito pela proporção;
   - mostrar a lista antes e guardar backup para desfazer.
7. **PI** igual ao PA.

**Calls do Claude, mostradas ao dono em 26/dez sem objeção** ("pode seguir")
- A troca nunca mexe na meta Programada.
- PI continua só leitura na Lista e no Exportar.
- O peso da cor não muda quando a quantidade vem do card ou da OC.
- ~~Card enviado à Explosão sem OC tem a grade travada.~~ Substituída pela resposta E-d1 (§8).

## 4. Fatos do sistema de hoje

Fatos confirmados por 2 leitores independentes e por medições na cópia local, 26/dez.

**Onde fica a grade**
- Produto (`produtos_acabados`/`produtos_importados`): `grade_proporcao` (uma proporção por produto), `qtd_total` e `rev`.
- Variantes do produto: `ordem`, `cor_id`, `peso`, `qtd` e `distribuicao` (por loja).
- Card: `modelo_grades`, uma linha por cor, com `variante_numero` = `ordem` da variante. A matriz cor × tamanho de uma cor é
  `_pa_grade_variante(grupo, proporcao, qtd)` (rateio pelo maior resto; Acessórios = `{"UN": qtd}`).

**O que salvar o produto faz hoje**
- `_salvar_produto_*_core` aceita `qtd` explícita por cor (`redistribuir=false`), exige Σ cores = `qtd_total` e guarda o peso como veio.
- Só recalcula a quantidade a partir do peso com `redistribuir=true`.
- Nunca grava a grade do card: só apaga a linha de uma cor que saiu. Por isso uma cor nova não ganha linha no card (22 casos).

**Quem grava a grade do card de um comprado hoje**
- criar card; replicar;
- "Aplicar ao modelo" (só PA; DELETE+INSERT fora de `_e1_grade_gravar`, perde a Programada);
- `_salvar_grade_revenda_core` (PA: Sheet, Lista, Exportar, inicial);
- `_salvar_modelo_bom_core` (PI: Sheet);
- `_salvar_cad_completo_core`; `_aplicar_sim_no_modelo_core`.
- `authenticated` não grava `modelo_grades` direto.
- `_e1_grade_gravar` grava só a diferença e preserva a Programada pela cor. Os gatilhos de Lacrado (`fn_lacrado_grade`) e de custo
  fechado (`trg_aab_custo_fechado`) disparam em cima dele.

**OC**
- O item (`ocs_*_itens`, 1 por produto, nunca 2 OCs por produto) tem `grade_proporcao` e `grade_detalhe`
  `{ordem:{tamanho:{pedida,recebida,defeito}}}`, copiados do produto no pedido.
- É editável até receber (Σ pedida = `qtd_total`, sem regra de proporção) e não volta ao produto nem ao card.
- Receber grava `cad_grades`: planejada = pedida; real = recebida − defeito.

**Medições na cópia local**

| O quê | PA | PI |
|---|---|---|
| Produtos (com card) | 327 (312) | 9 (8) |
| Com OC | 140 (64 itens recebidos) | 6 (2 recebidos) |
| Itens de OC fora da proporção do produto | 0 | 0 |
| Cards divergentes do produto | 29 (23 com OC, 14 já recebidos, 1 com custo fechado, 0 lacrados) | 0 |
| Com custo fechado | 82 | 0 |
| Lacrados com card | 5 | 3 |
| Card enviado à Explosão (`enviado_cad`) sem OC | 28 (de 93 enviados, todos com CAD) | 0 |
| Variantes com distribuição por loja | 0 | 0 |

## 5. Abordagens

**A — Recomendada e escolhida: a troca dentro dos núcleos do banco, por chamada explícita**
- Cada núcleo que grava um lado chama, no fim e na mesma transação, a função que espelha no outro lado.
- Produto → card passa por `_e1_grade_gravar`, que é diff, preserva a Programada e herda Lacrado e custo fechado.
- Um teste anti-drift lista todos os escritores de `modelo_grades` e das variantes, como já existe para o "nasce no Desenvolvimento".
- Prós:
  - não há eco, por construção, porque só o núcleo de origem chama o espelho;
  - o erro sai com o motivo certo;
  - segue o padrão do projeto (E1).
- Contra: escritor novo que esquecer de chamar o espelho fica divergente. O anti-drift pega isso.

**B — Gatilhos em `modelo_grades` e nas variantes, com marca de origem (GUC)**
- Prós: cobre escritor futuro sozinho.
- Contras:
  - o card grava por DELETE+INSERT em várias instruções, e o gatilho veria o meio do caminho; conferir a proporção no COMMIT pede
    gatilho de restrição adiado por linha;
  - o erro sai no COMMIT, longe da tela;
  - eco e ordem de travas ficam implícitos.
- Mais frágil num sistema que já tem 5+ gatilhos em `modelo_grades`.

**C — A tela grava os dois lados**
- Descartada:
  - duas chamadas não são uma transação;
  - a Lista, o Exportar e a OC teriam de repetir a lógica;
  - fura a regra "escrita só pelas RPCs".

## 6. Desenho

### 6.1 Quem manda na grade de um produto

Uma função pura de leitura, `_grade_comprado_dono(produto)`, responde:

| Estado | Quando | Quem edita a grade planejada |
|---|---|---|
| `real` | o item da OC do produto está recebido (há grade real) | ninguém; telas mostram "Planejada × Real" |
| `oc` | há item de OC encomendado | só a OC (produto e card só leitura, aviso "ajuste pela OC nº X") |
| `livre` | nenhum dos anteriores | produto e card, em mão dupla |

- **Explosão não é estado** (E-d1 = A): ter ido para a Explosão não muda quem manda.
- **No banco:**
  - Lacrado e custo fechado continuam valendo por cima disso, com as travas que já existem (custo fechado × OC: §6.5, E-d3).
  - Produto sem card, ou card sem produto, = só o próprio lado; não há o que espelhar.
- **Na tela:**
  - a tela lê o estado para mostrar a grade só leitura e o aviso;
  - o banco recusa igual: P0001 ASCII `grade_pela_oc: <numero>` e `grade_real_existe`, traduzidos em `erro-mensagem.ts`.

### 6.2 Conferência da proporção (servidor)

- **A regra:** para cada cor, a linha só é aceita se for igual a `_pa_grade_variante(grupo, proporcao, Σ linha)`. Isto é, se a linha for o que a
  proporção daria para aquele total.
- **Recusa:** P0001 `grade_fora_proporcao: v<ordem> esperado <json>`. A tela diz "Verifique a proporção", aponta a cor e mostra como ficaria
  certo com o mesmo total.
- **Onde vale:** em todo escritor da grade planejada de comprado (card, Lista, Exportar e OC).
- **Na tela, antes de gravar:** a mesma conta, pelo espelho que já existe no cliente.
- **Acessórios:** a linha é `{"UN": n}` e sempre passa.

### 6.3 Produto → card

No fim de `_salvar_produto_acabado_core` e `_salvar_produto_importado_core`, se o produto tem card:
- monta as linhas `{variante_numero: ordem, grades: _pa_grade_variante(...)}` de todas as cores com quantidade;
- chama `_e1_grade_gravar`.

O efeito:
- cor nova ganha linha no card, cor que saiu perde a linha e cor igual não gera escrita;
- a Programada é preservada;
- o card ganha 1 bump de `rev`;
- se o card estiver lacrado ou com custo fechado e a grade mudar, o Salvar inteiro é recusado com o motivo de hoje (`lacrado_grade_travada` /
  custo fechado). Nada é gravado pela metade.

### 6.4 Card → produto

No fim de cada escritor da grade de card comprado (tabela 6.6), quando o estado é `livre`:
1. Confere a proporção de cada cor (6.2).
2. Grava na variante `qtd` = Σ da linha, sem mudar peso, cor nem distribuição.
3. Grava no produto `qtd_total` = Σ das cores e dá 1 bump no `rev` do produto.

- **Cor que existe no card e não no produto:** recusa `grade_cor_sem_variante: v<n>`. Cor se cria no produto (ou na OC); o card não cria variante.
- **Cor sem peças no card** (todos os tamanhos zerados, ou linha ausente): vale como quantidade 0 da cor ("não comprar esta cor"). A variante
  fica no produto com `qtd` 0; o card não guarda linha sem peça (`_e1_grade_gravar`). Tirar a cor de vez se faz no produto ou na OC. Call do
  Claude (achado do revisor: recusar a linha ausente travaria todo Salvar seguinte).
- **Quantidade 0** vale em todo lugar que edita a grade (produto, card, Lista, Exportar, OC).
- **Na tela do card:** editar uma célula solta quase sempre sai da proporção; a grade do comprado ganha um total por cor que refaz a linha
  pela proporção, e a célula editada à mão fora da proporção mostra a sugestão certa antes de salvar.
- **Proporção:** não muda pelo card. Mudar a proporção é no produto ou na OC.

### 6.5 OC → produto → card

`salvar_oc_p_acabado_itens` / `salvar_oc_importado_itens`, por item com produto e não recebido:
1. Confere a proporção de cada cor da pedida contra a `grade_proporcao` do item.
2. **Cores (E-d2 = A, a OC manda nas cores):** o produto passa a ter as cores do item. Cor acrescentada na OC cria a variante no produto (com
   o SKU, pelo caminho normal de variante nova); cor trocada troca a cor da variante; cor tirada tira a variante (e a linha do card). Casamento
   por `ordem` do item = `ordem` da variante. Produto integrado (trava da Integração): o Salvar da OC é recusado com o motivo. Lacrado segue a regra D11 de `lacrado.md` (decisão do dono no 64º): o Salvar da OC é recusado quando muda as peças pedidas ou a quantidade total; trocar só a cor mantendo as quantidades passa.
3. Copia para o produto: `grade_proporcao` do item, cor/apelido/peso das variantes, `qtd` por cor = Σ pedida da cor, `qtd_total` = Σ.
4. Espelha no card (6.3) e na cópia planejada da Explosão, se houver (§6.11).
5. **Custo fechado (E-d3, resposta do dono):** "a grade pode ficar trancada, e a OC não deve influenciar, não necessariamente trancar a grade
   da OC". Com o custo do card fechado, a OC continua editável, mas os passos 2–4 NÃO acontecem: produto e card ficam como estão (travados).
   As telas mostram que a OC está diferente do card, com o motivo (custo fechado). Ao reabrir o custo: ver §8.

Os outros caminhos da OC:
- **"Fazer pedido" e "Adicionar produto":** nascem iguais ao produto, então nada muda.
- **Vincular uma OC avulsa antiga a um produto:** a OC passa a mandar. Se ela estiver fora da proporção, o vínculo é recusado com
  "Verifique a proporção". Se não estiver, aplica os passos 2 e 3 acima.
- **"Tirar da OC":** o produto volta ao estado `livre` e mantém a grade que tinha.
- **Receber:** não muda; é a hora em que nasce a grade real.

### 6.6 Cada escritor da grade de um card comprado

| Escritor | `livre` | `oc` / `real` |
|---|---|---|
| Criar card / Replicar / importar (`importar_produto_linha`) | nasce igual ao produto (já é assim) | idem (copia o produto, que já é a OC) |
| "Aplicar ao modelo" (PA) | **sai**: botão some; RPC recusa `aplicar_ao_modelo_aposentado` (aposentar = ocultar; DROP na faxina) | idem |
| `_salvar_grade_revenda_core` (Sheet/Lista/Exportar/inicial do PA) | 6.2 + 6.4 | recusa `grade_pela_oc` / `grade_real_existe` |
| `_salvar_modelo_bom_core` (Sheet do PI) | 6.2 + 6.4 | recusa |
| `_salvar_cad_completo_core` (CAD) em card comprado | 6.2 + 6.4 | recusa a mudança da planejada (real segue livre, como hoje) |
| `_aplicar_sim_no_modelo_core` em card comprado | 6.2 + 6.4 | recusa |
| `_salvar_produto_*_core` | 6.3 | recusa mudança de grade (`grade_pela_oc`); o resto do produto salva |
| `salvar_oc_*_itens` | — | 6.5 (só item não recebido; custo fechado = só a OC muda) |

"Como alguém fura?" — respostas que o plano deve provar com teste:
- **Gravar direto na tabela:** sem privilégio. O anti-drift de privilégio já existe.
- **Escritor esquecido:** pego pelo anti-drift (6.10).
- **Duas abas:** o `rev` de cada lado (6.8).
- **Aba velha sem a tela nova:** o banco recusa do mesmo jeito.
- **Super admin:** não fura. A trava é de dado, não de papel.

### 6.7 Peso, distribuição, PI

- **Peso:** não muda pelo card nem pela OC. **Efeito conhecido:** se depois alguém mudar um peso na tela do PA e pedir "redistribuir", as quantidades
  voltam a sair do peso e a mudança vinda do card se perde. Isso é ação explícita de quem redistribui. A tela já mostra o resultado antes de salvar.
- **Distribuição por loja:** fica como está.
  - Se a quantidade da cor mudar e a distribuição deixar de fechar, a tela do produto mostra o aviso de "não fecha" que já usa.
  - O banco não valida, como hoje.
  - Na cópia local, 0 variantes usam a distribuição; o Passo 0 conta em produção.
  - Call do Claude.
- **PI:** o rateio por peso continua só no preenchimento automático. Card → PI grava a quantidade por cor, como o PA. O núcleo do PI passa a exigir
  Σ cores = `qtd_total` também, como o PA.

### 6.8 Rev, autoria, travas e ordem de travas

- **Rev:** cada lado tem o seu. A troca dá 1 bump no outro lado. Quem estiver com o outro lado aberto, ao salvar, recebe o aviso de versão (`P0409`)
  e recarrega. É o comportamento de hoje quando duas pessoas editam o mesmo registro.
- **Autoria:** a Auditoria registra a escrita espelhada com o mesmo autor de quem salvou e o motivo "grade espelhada do produto", "do card" ou
  "da OC nº X".
- **Gates na escrita espelhada:**
  - Lacrado e custo fechado: sim. Recusam o Salvar inteiro.
  - Campos obrigatórios (`_obrig`) e `_rev_base` do lado espelhado: não. O espelho grava só a grade, e o `rev` do lado de origem já foi conferido.
- **Ordem de travas (anti-deadlock),** fixa para todo caminho: card (advisory do card → `modelos FOR UPDATE`) → produto (`FOR UPDATE`) → item
  da OC. O núcleo do produto lê o `modelo_id`, trava o card primeiro e só então o produto. O núcleo da OC trava card e produto ANTES de tocar
  o item (o gatilho `fn_oc_item_produto_unico` pega `FOR UPDATE` no produto). Isso segue a ordem de `lacrado.md`. O teste de 2 conexões
  inclui o caminho da OC.

### 6.9 Acerto único na ida (kit)

Uma função de manutenção, sem EXECUTE para usuários, com dois modos:
- **"prévia":** devolve a lista de produto / card / o que muda / por quê;
- **"aplicar":** grava; a backup vai para `_bkp_e2_grade_*` e a Auditoria registra autor "sistema (acerto da ida E2)".

O que vale:
- com OC (encomendada ou recebida): a pedida do item → produto → card;
- sem OC: produto → card;
- **pula e lista** os lacrados e os de custo fechado (1 na cópia local), que precisam de "Reabrir" pelo dono da trava;
- a grade real CONFIRMADA (recebimento ou CQ) nunca é tocada, nem a de card com a Explosão já enviada; a real PROVISÓRIA acompanha a planejada (E-d4, regra do dono; 4 PA na cópia).

Na ida:
- o Passo 0 do kit conta em produção: card ≠ produto; **OC ≠ produto** (na cópia: 3 itens encomendados, um com 2014 peças na OC × 100 no
  produto; 1 com cor diferente); com/sem OC; recebidos; lacrados; custo fechado (com e sem OC aberta); `enviado_cad`; PI com Σ cores ≠
  `qtd_total`; distribuição em uso;
- a lista do dono mostra também os casos OC ≠ produto, porque o acerto troca o produto pela OC;
- custo fechado com OC diferente: fica como está (E-d3), só listado;
- o dono vê a lista antes do "aplicar";
- a volta restaura da backup.

### 6.10 Telas, Manual, regras

**Telas**
- **PA, PI, Sheet, Lista e Exportar:** grade só leitura no estado `oc` / `real`, com o aviso.
- **Erro de proporção:** "Verifique a proporção" mostra a cor e a grade certa.
- **Estado `real`:** "Planejada × Real".
- **"Aplicar ao modelo":** some do menu ⋯.

**Documentação**
- Atualizar `docs/regras/produto-acabado-importado.md` (o invariante 13 passa a ser a mão dupla), `oc-varios-produtos.md` e o Manual
  (`src/lib/manual/conteudo/`).

**Testes**
- Anti-drift de todos os escritores, que se recusa a passar com um escritor novo sem a chamada do espelho.
- Integração por estado × escritor (tabela 6.6).
- Concorrência de 2 abas, uma em cada lado.
- Ordem de travas: 2 conexões salvando produto e card ao mesmo tempo, sem deadlock.

**Quem mais lê a grade** (o mapa de impacto é refeito no plano):
- Exportar, a API da Integração (as quantidades por cor mudam de valor, não de formato: sem aviso ao ERP), dashboards e o CAD (`cad_grades` não muda);
- os requisitos do kanban (`grade_todas_variantes` é "não se aplica" no comprado).

## 7. O que fica para quem constrói

- Nomes finais das funções e mensagens, respeitando os prefixos e o ASCII.
- O formato do texto "esperado" na recusa de proporção.
- Como a tela mostra "Planejada × Real".
- Dividir em migrations (sugestão: funções puras → espelhos nos núcleos → OC → aposentar o "Aplicar" → acerto da ida), cada uma com `_down` e `_down_drop`.
- Gerar os corpos dos núcleos alterados a partir do texto VIVO, com guarda de md5, como na `20261223100000`.

### 6.11 Explosão (E-d1 = A, "a Explosão acompanha")

- Ir para a Explosão não trava a grade do comprado e não muda quem manda.
- Toda escrita espelhada (6.3, 6.4, 6.5) também atualiza a cópia planejada da Explosão (`cad_grades.grades_planejadas`) do card, até o
  recebimento. A grade real nunca é tocada.
- O que já saiu do estoque por causa da Explosão (insumos/etiquetas do comprado, baixa da Explosão enviada) é conferido no plano; se pedir
  decisão, volta ao dono antes de construir.
- O `_salvar_cad_completo_core` em card comprado é um escritor como o card (6.2 + 6.4).

## 8. Respostas do dono (26/dez)

- **E-d1 — grade depois da Explosão:** A, a Explosão acompanha (§6.11).
- **E-d2 — cores na OC:** A, a OC manda nas cores também (§6.5 passo 2).
- **E-d3 — custo fechado × OC:** "isso é mais sensível, a grade pode ficar trancada, e a OC não deve influenciar, não necessariamente trancar
  a grade da OC" (§6.5 passo 5).
- **Reabrir o custo (proposta do Claude, CONFIRMADA pelo dono 26/dez: "ok"):** quando alguém reabre o custo de um card cuja OC ficou diferente, a OC passa a valer na hora
  (produto e card recebem a grade da OC, com registro na Auditoria) — porque, sem o custo fechado, volta a regra "com OC, quem manda é a OC".
- **E-d4 — "real" provisória da Explosão (comprado não recebido):** A — acompanha a grade até o recebimento ou o CQ confirmado; depois, nunca
  é tocada (85 cards na cópia local, todos com real = planejada).
- **E-d5 — Explosão já "Enviada para PCP", produto não recebido:** A — fica como está; produto e card mudam; a tela da Explosão mostra que a
  planejada está diferente do card e quem cuida dela salva lá, com a confirmação de sempre (Deploy B). Nada do estoque muda sem confirmação.
- **Desvio consciente da tabela 6.6 (Ruling do coordenador, achado do plano):** `_aplicar_sim_no_modelo_core` RECUSA card comprado em vez de
  espelhar (a simulação é de tecido; 0 comprados com tecido na cópia local).
