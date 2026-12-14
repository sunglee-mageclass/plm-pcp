# Exportar tecido por mês (design)

Data: 10/12/2026. Origem: pedido do dono depois do 56º ("tecido, quando marcado mês e ano juntamente com a receber, recebido, deve ser destrinchado por mês a quantidade pedida/recebida. Pedido e a receber são a mesma coisa."), mais as respostas de 09 e 10/12 e o esquema que ele desenhou em 10/12. Código-base: branch `exportar/vermelho-tecido-mes` = código do 57º. Usa o Excel com estilo definido em `2026-12-10-exportar-obrigatorios-vermelho-design.md` (variante pintada, linhas de total em negrito).

## Intenção e por quê
No Exportar dados › Tecido, o dono quer enxergar, por variante (cor) do tecido, **o que chegou e o que foi pedido mês a mês**, para acompanhar compras ao longo do tempo, com as variantes agrupadas por tipo de tecido e um total no fim.

## Esquema do dono (10/12)
```
nome | recebido | a receber | etc            ← linha da variante
mês  | ano | recebido x | a receber y | etc   ← linha de um mês (nome em branco)
mês  | ano | recebido x | a receber y | etc   ← outro mês
```
(Na 3ª linha ele escreveu "recebido y"; entendido como erro de digitação. Se não for, ele corrige.) Ordem das colunas: **Recebido antes de A receber** — a que o sistema já usa. O exemplo dele: pedido de 1000 em janeiro, recebido em fevereiro ⇒ `Janeiro: Recebido 0 · A receber 1000` e `Fevereiro: Recebido 1000 · A receber 0`.

## O que o dono já decidiu
- Gatilho: marcar **Mês e Ano** junto com **Recebido e/ou A receber**, e o nível **"Até variante"**.
- "**Pedido e a receber são a mesma coisa**" nas linhas de mês: a coluna **Pedido sai** do tecido; ficam Recebido e A receber.
- **A receber = o que falta chegar** (linha da variante e totais), como o sistema já define (OC ainda encomendada). _(Superado em 14/dez (dono, resposta A): o A receber do MÊS também é o que falta chegar dos pedidos feitos naquele mês — migration 20261231112000.)_
- Cada quantidade aparece **no mês em que aconteceu** (pedido no mês do pedido, recebido no mês do recebimento). A soma dos meses de A receber, portanto, **não** precisa bater com a linha da variante. _(Superado em 14/dez (dono, resposta A): a linha da cor é a SOMA EXATA dos meses, no Recebido e no A receber.)_
- Variante **pintada** (só no Excel); **total na última linha**; separar/agrupar por **Tipo (Tecido, Forro, Entretela)**, depois Categoria e Subcategoria.

## Não objetivos
- Meses sob o nível 1 (artigo); só sob variante.
- Mudar a definição de Pedido/A receber/Recebido da linha da variante e do estoque (regras R1–R4 do 56º ficam; em especial, em OC recebida com recebida < pedida a diferença **não** é "a receber").
- Criar o campo "Tipo" no cadastro do tecido (o Tipo é derivado, ver abaixo).
- Totais na prévia da tela (a prévia é paginada por artigo; totais parciais enganariam): só no arquivo. _(Superado em 14/dez (dono): a prévia também mostra os totais — somam só os tecidos mostrados, com aviso quando cortada.)_

## Anti-objetivos
- A soma dos **Recebido por mês** de uma variante tem de ser **idêntica** ao Recebido da linha da variante (mesma regra de rolo/cancelado/kg→m do core). Números diferentes na mesma planilha = falha.
- Duplicar na linha de total as linhas de mês ou a linha-pai do nível 2.
- Quebrar quem tem colunas salvas com `oc_pedido_m` (preferência por usuário) ou o contrato da RPC.

## Fatos verificados no código (10/12/2026)
- `_exportar_tecidos_core(_tenant,_categoria,_campos,_niveis,_limite)` — migration vigente `20261226110000_export_tecido_colunas.sql` (md5 do core `a9b86fc2…` DEPOIS = **o de produção hoje**; ANTES `c924f282…`); wrapper `exportar_tecidos` (md5 `d7f4b182…`) **não muda**. Retorno `{colunas,total,niveis}`; `total` = nº de artigos do recorte antes do `_limite`. Tecido **não** tem chaves `_*`.
- Linhas: nível 1 = 1 por **artigo**; nível 2 = linha-pai (do artigo) + 1 por **variante** (`v_fil := v_pai` sobrescreve cor/apelido/código e as 12 colunas `oc_*`/`est_*`/`cq_*` com os da variante). O catálogo SQL `v_catalogo` tem 28 chaves (em ordem): nome, unidade, composicao, rendimento, ncm, preco, preco_por_metro, largura, fornecedor, mes, ano, categorias, subcategoria_tecido, cor_base, cor_apelido, codigo_variante, **oc_pedido_m, oc_recebido_m, oc_a_receber_m**, est_fisico_m, est_previsto_m, est_reservado_m, cq_ok_m, cq_pendente_m, cq_alerta_m, oc_qtd, oc_cancelado_m, oc_ultima_entrega. O front tem o espelho `CAMPOS_TECIDO` (`src/lib/exportar/campos-por-tipo.ts`), checado por anti-drift (`tests/unit/exportar-campos-por-tipo.test.ts`). Precedente de chave presente no SQL e ausente no front: `foto` no produto.
- **Definições SQL hoje:** Pedido = pedida (kg→m) dos itens não cancelados de OC encomendada **ou** recebida, sem rolo derivado; Recebido = `recebido_m` do `_estoque_tecido_core` (itens não cancelados de OC `recebido`: `COALESCE(quantidade_recebida, pedida)`, 0 em reposição de troca; menos as baixas `separacao_rolo`); A receber = `prev_receb_m` do core (pedida dos itens não cancelados de OC `encomendado`). Tudo agregado por variante, **sem dimensão de OC nem de data**.
- Mês/Ano do export de tecido são do **cadastro do artigo** (`artigos.mes_id/ano_id`; 0 de 372 artigos da Delight têm mês). Não servem de eixo.
- **Dados de data:** `ocs_tecido.data_pedido`, `data_entrega` (o front grava a última parcela de recebimento ao marcar recebida), `data_prevista_entrega`, `data_nota_entrada` (nula em 59/61 OCs recebidas); `parcelas_recebimento jsonb [{data,recebido}]` **sem quantidades**; `ocs_tecido_itens` tem **um** número `quantidade_recebida` por item, sem data nem histórico. Logo, todo o recebido de um item cai no mês da `data_entrega` da OC.
- Cópia local: 61 OCs recebidas comuns, 0 sem `data_entrega`; 24 de 61 com mês do pedido ≠ mês da entrega; 7 com entrega futura; 2 com entrega anterior ao pedido; 126 de 205 itens com recebida ≠ pedida; rolos têm `data_pedido = data_entrega`.
- **Tipo:** só existe como o papel `modelo_tecidos.tipo` (`tecido` 857 / `forro` 382 / `entretela` 7 linhas na cópia); 468 artigos: 321 usados em ficha, 147 sem uso; 5 artigos usam 2 papéis; empates de "mais usado": 0. Categoria/Subcategoria vêm de `artigo_categorias_tecido` (N:N; agregadas com `string_agg`).
- Front: não existe estilo por linha, linha de seção, subtotal nem total em lugar nenhum; `PreviaTabela` desenha 1 `<tr>` por linha do servidor; a prévia mostra só o menor nível marcado; `baixarExport` gera 1 aba por nível. Testes que fixam o tecido: `tests/unit/exportar-campos-por-tipo.test.ts` (anti-drift), `tests/integration/export-tecido-colunas.test.ts` (paridade com o core, 6 lojas), `tests/integration/exportar-por-tipo.test.ts`.

## Abordagens consideradas
**Onde nascem as linhas de mês**
1. **(escolhida) No servidor**, dentro de `_exportar_tecidos_core` (nova migration que o redefine): é onde estão as regras de rolo, cancelado, kg→m e rendimento; a paridade com o Recebido da variante é testável no banco; a prévia e o arquivo recebem as mesmas linhas.
2. No front a partir de linhas por OC devolvidas pelo servidor: descartada (replica regras sensíveis de estoque no TS; risco de números diferentes).
**Totais e subtotais**
1. **(escolhida) No front, só no arquivo** (função pura sobre as linhas já baixadas): evita mexer no servidor e evita totais falsos na prévia paginada. _(Superado em 14/dez (dono): a prévia mostra os totais pela mesma função pura.)_
2. No servidor: descartada (a prévia paginada por artigo quebraria os totais).

## Desenho
### Banco — 1 migration redefinindo `_exportar_tecidos_core`
`supabase/migrations/20261228110000_exportar_tecido_por_mes.sql` + `_down` (devolve o corpo `a9b86fc2…`). Guarda por md5: o core vivo tem de ser `a9b86fc2…` (o `_down` e a ida só aceitam esse estado); troca de texto exata sobre o `pg_get_functiondef` vivo, como as migrations anteriores do Exportar. Banco ANTES do site; sem trava de tabela.
- **Nova chave de catálogo `tipo`** (cadastro; vale nos dois níveis): `Tecido`/`Forro`/`Entretela` = o papel **mais usado** do artigo em `modelo_tecidos` (por nº de linhas; desempate determinístico `tecido` > `forro` > `entretela`); sem uso em nenhuma ficha = `Sem uso nas fichas`. Entra no catálogo SQL e no TS (`CAMPOS_TECIDO`, grupo Cadastro) e no anti-drift.
- **`oc_pedido_m` continua aceito pelo servidor** (preferências salvas e testes antigos não quebram) mas **sai do catálogo do front/UI em todo export de tecido** (decisão do dono: "a coluna Pedido sai do tecido"; no modo normal o usuário deixa de ver o total pedido; isso é intencional).
- **Modo "por mês"** = o gatilho abaixo (colunas `mes`, `ano` e `oc_recebido_m`/`oc_a_receber_m` + nível 2). **Agrupamento, subtotais, total e linhas de mês valem SÓ nesse modo; todo outro export de tecido continua exatamente como hoje** (mesma ordem `ORDER BY a.nome, a.id`, mesmas linhas, sem linhas de total; o resultado é idêntico ao do core antigo — teste).
- **Ordem das linhas no modo por mês** (os dois níveis marcados): Tipo (Tecido, Forro, Entretela, Sem uso) → Categoria → Subcategoria → nome → id. Categoria/Subcategoria só ordenam (sem cabeçalho nem subtotal próprios); artigo com 2+ categorias ordena pelo texto agregado (`string_agg`) que já é exportado. O recorte por categoria continua igual. Neste modo o servidor devolve em **toda linha** as chaves de meta `_linha` (`artigo`/`variante`/`mes`) e `_tipo` (o front precisa do Tipo para os subtotais mesmo com a coluna `tipo` desmarcada).
- **Linhas de mês** — quando o nível 2 está pedido e `_campos` contém `mes`, `ano` e pelo menos um entre `oc_recebido_m` e `oc_a_receber_m`: logo após a linha de cada variante entram as linhas de mês dela, com:
  - `_linha = 'mes'`; nome e demais colunas **vazias**; `mes` = nome do mês em português (Janeiro…Dezembro, texto fixo), `ano` = ano (texto), `oc_a_receber_m` = **pedida** (kg→m, não cancelada, sem rolo derivado, mesma regra de Pedido) das OCs cuja `data_pedido` cai naquele mês; `oc_recebido_m` = recebido por item das OCs `recebido` cuja `data_entrega` cai naquele mês, com **semântica de chegada física**: o item de origem conta **bruto** no mês da sua entrega e os itens de **rolo derivado** (separação interna, não é chegada) **não entram nas linhas de mês** (como já não entram no Pedido). Rolo avulso conta normalmente (é OC com data própria). Isto só fecha com o Recebido da variante (que é líquido de `separacao_rolo` e inclui o item do rolo) quando a quantidade do item do rolo = quantidade separada: o construtor **prova isso nas 6 lojas reais**; se alguma divergir, o desvio vai para um ruling registrado no ledger e a diferença é mostrada à parte, **nunca** escondida.
  - Colunas das linhas de mês: **somente** Mês, Ano, Recebido e A receber; todas as demais (inclusive Estoque, CQ, cancelado, nº de OCs) ficam vazias.
  - **Limite do dado, dito ao dono:** o sistema guarda **uma** data de entrega por OC (a da última parcela de recebimento; `parcelas_recebimento` não tem quantidades) e **uma** quantidade recebida por item. Recebimento em vários dias/meses cai **inteiro** no mês da última entrega (na cópia local, 8 de 61 OCs recebidas têm 2+ parcelas). Dividir por parcela exigiria nova captura de dado na tela da OC (projeto à parte).
  - ~~Meses contínuos **da primeira à última data** (pedido ou entrega) da variante, incluindo meses sem movimento (`0 · 0`)~~ **SUBSTITUÍDO em 14/dez (Ruling R21, migration `20261231112000`; o dono achou linhas `0 · 0` na prévia): só entram os meses COM movimento (buckets não nulos do pedido ∪ entrega da variante), em ordem cronológica, e nunca sai linha de mês cujas colunas de valor MARCADAS (Recebido e/ou A receber) valem todas 0 — só Recebido marcado: o mês só com pedido não aparece (a mesma regra vale para as linhas de Nº do pedido, dentro dos meses e também sob a cor no modo só por pedido)**; item/OC sem data cai numa linha `Sem data` (mes e ano com esse texto), só se existir.
  - Linhas da variante e do artigo ganham `_linha = 'variante'` / `'artigo'` (para o arquivo pintar). Nível 1 não tem linhas de mês; sem o gatilho, nada muda.
- Invariante testável: **Σ `oc_recebido_m` das linhas de mês de uma variante = `oc_recebido_m` da linha da variante** (e idem por artigo), contra o `_estoque_tecido_core` e contra o oráculo independente que o teste de paridade já usa.

### Front
- Catálogo e UI: tirar `oc_pedido_m` da lista; incluir `tipo`; preferência salva com `oc_pedido_m` é filtrada sem erro (o front já descarta chave fora do catálogo — o construtor confirma).
- **Arquivo (Excel):** variante com linhas de mês é pintada (cor suave, constante); linhas de mês sem pintura; para cada Tipo com mais de uma linha de variante/artigo há **subtotal** (`Total Forro`…) e, no fim, **Total geral**; os totais somam as colunas numéricas de quantidade em metros (`oc_recebido_m`, `oc_a_receber_m`, `est_*`, `cq_*`, `oc_cancelado_m`; não somam rendimento, largura, preço, contagem) **só das linhas de variante** (nível 2) ou de artigo (nível 1), nunca das linhas de mês nem da linha-pai do nível 2. Se só existe um Tipo, só o Total geral. Linhas de total em negrito. CSV (1 aba) sai sem cor mas com as mesmas linhas de mês e de total.
- **Prévia:** mostra as linhas de mês; sem subtotais/total (aviso curto "os totais aparecem no arquivo").
- ~~Mês/Ano na linha da variante continuam sendo os do cadastro do artigo; nas linhas de mês mostram o mês do movimento.~~ **SUBSTITUÍDO em 14/dez (R21, `20261231112000`): no modo por mês a linha do artigo (nos 2 níveis) e a da cor saem com Mês e Ano em branco (as colunas tinham 2 sentidos e o dono lia como mês repetido); o mês só existe nas linhas de mês. Fora do modo por mês o Mês/Ano do cadastro continua.**

### Testes
- Integração (banco local): cenário semeado com 1 variante, OC A pedida em janeiro recebida em fevereiro (recebida < pedida), OC B encomendada em março, cancelado, rolo derivado, kg→m, reposição de troca, item sem data; conferir linhas de mês, meses sem movimento, `Sem data`, Σ recebido por mês = variante, e a varredura das lojas reais contra o oráculo; ordem por Tipo/Categoria/Subcategoria; `tipo` (mais usado, sem uso, artigo com 2 papéis); ACL; `oc_pedido_m` ainda aceito; sem o gatilho o resultado é idêntico ao de hoje (comparar com o core antigo).
- Unit: totais/subtotais (sem dupla contagem; um só Tipo; nível 1 × 2), pintura da variante, filtro de preferência com `oc_pedido_m`, anti-drift SQL↔TS do catálogo com a chave escondida.

### Deploy e volta
1 migration (banco antes do site) + front; **mesmo deploy** do vermelho. Volta: site primeiro, depois o `_down` do core (guarda md5). Nenhum dado gravado.

## O que assumi (o dono corrige antes do código)
- Tipo = papel mais usado nas fichas (147 de 468 artigos não estão em ficha nenhuma e viram "Sem uso nas fichas"; 5 artigos têm 2 papéis); sem campo novo no cadastro.
- Agrupamento/subtotais/total só no modo por mês; os outros exports de tecido ficam como hoje.
- ~~Meses sem movimento aparecem entre o primeiro e o último;~~ (R21: só os meses com movimento) `Sem data` só se houver e com valor ≠ 0.
- Nas linhas de mês só Mês, Ano, Recebido e A receber têm valor; as demais colunas ficam vazias.
- Chegada física: rolo derivado não entra nos meses (ver acima); recebimento em vários dias cai todo na última data.
- Categoria/Subcategoria só ordenam (sem cabeçalho/subtotal próprio).
- Subtotal por Tipo só quando há mais de um Tipo; total geral sempre (no modo por mês).
- Variante só é pintada quando tem linhas de mês.
- `Pedido` some da lista de colunas do tecido em todos os exports.

## O que fica para o construtor
Cor da variante; textos de aviso; nome exato das linhas de total; detalhe da fórmula de recebido líquido por item (reaproveitar o core ou a função de saldo por item, provando paridade); estratégia de teste para os pinos de md5 (atualizar kits/pinos que citam o core de tecido); como tratar `data_entrega` futura (mostrar no mês em que está).
