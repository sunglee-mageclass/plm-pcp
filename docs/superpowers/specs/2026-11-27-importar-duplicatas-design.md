# Importar Dados — identificação de duplicatas (nome/código/SKU) + Keywords — Design

**Data:** 27/nov/2026 · **Tela:** Cadastro › Importar Dados (`/cadastro/importar`) · **Branch:** worktree `exportar-editavel` (feature/plan-tecido-a1)
**Tipo:** arquitetural (motor de análise dos 5 tipos + RPCs de importação). Fase A da série "Importar atualizado"; depois vêm a Fase B (ida e volta com o Exportar, só ATUALIZA existentes por REF/ID) e a Fase C (Shooting por cor e Tecido 1 como colunas do formato da B) — fora deste design.

## 1. Problema
Hoje a importação reconhece "já existe" **só pelo nome normalizado** (tecido e aviamento também pelo fornecedor). Código, SKU, REF, Ref. fornecedor e código da variante não casam em lugar nenhum (nem no front, nem nas RPCs). Resultado: o mesmo item entra duplicado quando o nome vem diferente, e itens diferentes com o mesmo nome são fundidos sem aviso. Além disso, a importação não conhece as Keywords por produto (frente recém-feita) e tem 2 defeitos antigos: reimportar com NCM vazio APAGA o NCM do card; "Tamanho em" é sempre sobrescrito (cai para "letra").

## 2. Decisões do dono (travadas)
1. Casar por TODO identificador disponível: nome, código do aviamento, REF, SKU, Ref. fornecedor, código da variante, cor base/cor apelido. Qualquer coincidência ⇒ **alerta**.
2. Achou um item ⇒ **mostra e deixa decidir**: padrão = complementar o existente; a pessoa pode dizer "Não é o mesmo → criar novo". Nada grava sem ela ver.
3. Identificadores apontando para itens **diferentes** ⇒ **pendência obrigatória** (escolher A, B ou novo).
4. Colunas novas na planilha: **Código** (Aviamento), **REF** e **SKU** (Produto e Modelo); Ref. fornecedor e Código da variante passam a CASAR (além de gravar).
5. Nome **parecido** (sem casamento exato) ⇒ **só aviso** com "Usar este" / "Seguir como novo".
6. Keywords entram na planilha (Produto e Modelo); corrigir junto os 2 defeitos (célula vazia não apaga NCM; "Tamanho em" só muda se vier).
7. (27/nov) Em todo casamento (já existe / conflito / parecido) a pessoa decide também **se importa ou não** o item: opção **"Não importar"** em todas as decisões (e em qualquer linha).
8. (27/nov) Depois da importação, **baixar uma planilha com os itens que ficaram de fora** (por qualquer motivo), no MESMO formato do template, com os valores já ATUALIZADOS pelas edições feitas na análise e uma coluna **"Motivo"** — para revisar, corrigir e reimportar.

## 3. Identificadores por tipo (fatos do banco)
| Tipo | Nome | Código | REF / SKU | Variante |
|---|---|---|---|---|
| Tecido (`artigos`) | nome (sem UNIQUE) + fornecedor | — (não existe) | — | `variantes_tecido.codigo_variante` (sem UNIQUE), cor+apelido |
| Aviamento (`aviamentos`) | `codigo_nome` UNIQUE (loja, nome, fornecedor) | `codigo` automático (ex. ZIP-0001) UNIQUE na loja | — | `variantes_aviamento.codigo_variante`, cor+apelido |
| Insumo (`etiquetas`) | `nome` UNIQUE na loja | — | — | cor/tamanho (UNIQUE combo) |
| Produto (`produtos_acabados`/`produtos_importados` + card) | nome (sem UNIQUE) | `ref` (sistema), `ref_fornecedor` | `modelo_skus.sku` do card (único na loja por gatilho, exceto réplicas da mesma REF) | cor base+apelido |
| Modelo interno (`modelos origem='interno'`) | nome (sem UNIQUE) | `ref` (vazia até a etapa de revelação; `ref_auto` sombra) | `modelo_skus.sku` (só depois) | — |

## 4. Design

### 4.1 Motor de identificação (front, puro — `src/lib/import/identificar.ts`)
- **Normalização única do nome**, igual à do servidor `_import_nome_norm` (sem acento — mesma lista do `translate` —, minúsculas, trim, espaços internos juntados). Espelho TS + fixture anti-drift contra o SQL.
- **Índice do cadastro** montado no `analisarBanco` de cada descritor (que já carrega a tabela da loja), estendido para carregar: código (aviamento), REF e Ref. fornecedor (produto; REF no modelo, com `ref_auto` como identificador também), SKUs (produto/modelo, de `modelo_skus` do card), código da variante e cor+apelido das variantes.
- Para cada item da planilha, coleta os candidatos de cada identificador e produz:
  - `novo` — nenhum candidato;
  - `existe` — UM candidato (pode ter casado por vários identificadores): mostra "Casou por SKU e Nome com *X (REF …)*"; decisão padrão `complementar`, alternativa `criar_novo`;
  - `conflito` — 2+ candidatos distintos: pendência obrigatória, decisão `usar:<id>` ou `criar_novo`;
  - `parecido` — sem casamento exato, mas nome próximo (fuzzy já existente em `src/lib/import/fuzzy.ts`, limiar conservador) de um item: aviso, decisão `usar:<id>` ou `seguir_novo` (padrão = seguir como novo).
- Tecido/aviamento: o fornecedor continua fazendo parte da identidade do nome (o `conflito_fornecedor` atual é absorvido no novo modelo: mesmo nome com outro fornecedor = `parecido`/decisão).
- **Variantes:** cor base+apelido igual a uma cor existente do item escolhido = "cor já existe" (não duplica, como hoje); código da variante igual ao de uma cor existente = mesma cor; código da variante igual ao de OUTRA cor (cor/apelido diferentes) = alerta de conflito de variante (pendência).

### 4.2 Duplicata dentro da planilha
- Linhas com o mesmo nome continuam virando UM item com várias cores (é o formato do template); a análise mostra "N linhas juntadas".
- Mesmo SKU / REF / código / código de variante em itens DIFERENTES da planilha ⇒ pendência "duplicado na planilha" (ambos ficam travados até corrigir/decidir).

### 4.3 Planilha e template
- Aba Aviamento: coluna **Código** (opcional; só casa — item novo continua com código automático; código informado que não existe = aviso "código não encontrado, será criado com código automático").
- Abas Produto e Modelo: colunas **REF** e **SKU** (opcionais; só casam — nunca alteram a REF/SKU existentes) e **Keywords** (opcional).
- Ref. fornecedor (Produto) e Código da variante (Tecido/Aviamento) passam a casar além de gravar.
- Um SKU por linha (a linha é uma cor; o SKU identifica o produto/cor). SKU de outro produto = conflito.

### 4.4 Servidor (RPCs)
- `importar_produto_linha`, `importar_modelo_linha` ganham **alvo explícito** (`_alvo_id`, o item escolhido) e **forçar novo** (`_criar_novo boolean`); tecido/aviamento/insumo já aceitam alvo explícito — passam a aceitar `_criar_novo` também. Com alvo: o servidor confere que o alvo é da LOJA e do TIPO (senão P0001 ASCII); sem alvo e sem forçar novo: comportamento de hoje (casa pelo nome).
- **Limite do banco:** aviamento (nome+fornecedor) e insumo (nome) são ÚNICOS — "criar novo com o mesmo nome" não existe para eles; a tela não oferece a opção e pede para renomear na planilha.
- **Modelo existente escolhido** ⇒ COMPLEMENTA (hoje pula): grava só os campos que vieram preenchidos (célula vazia não apaga), como o Produto.
- **Keywords:** `importar_produto_linha` e `importar_modelo_linha` gravam `modelos.keywords` quando a célula veio preenchida e é diferente do padrão da loja (igual ao padrão = herda, mesma regra do Sheet); vazia = não mexe.
- **Defeitos antigos:** NCM e "Tamanho em" só mudam quando vierem preenchidos (o front deixa de mandar `null`; o servidor usa "chave ausente/vazia = mantém").
- Produto **integrável/integrado** com campo travado (Integração) ⇒ a linha é recusada com a mensagem da trava (`integracao_travado: <campo>` traduzida); as demais seguem.
- Mensagens ASCII nos RAISE; portão `_seg_exige_pagina('importar')` mantido; guarda-por-md5 + `_down` em cada CREATE OR REPLACE.

### 4.5 Tela de análise
- Coluna "Identificação" com selo por estado (Novo / Já existe / Conflito / Parecido) e tooltip "casou por …" com o item encontrado (nome, REF, fornecedor).
- Botões de decisão por linha (Complementar · Não é o mesmo / Usar A · Usar B · Novo / Usar este · Seguir como novo) **+ "Não importar"** em todas (e disponível em qualquer linha, inclusive "Novo"). "Não importar" resolve a pendência (um conflito pode ser resolvido pulando o item).
- Contadores no topo: "N novos · N já existem · N conflitos · N parecidos · N duplicados na planilha".
- **Confirmar** bloqueado enquanto houver conflito/duplicado-na-planilha sem decisão (mesma regra de pendência de hoje).
- Relatório final informa por linha: criado / complementado (com qual item) / recusado (motivo).

### 4.6 Planilha dos itens que ficaram de fora
- No relatório final, botão **"Baixar itens não importados"** (só aparece se houver algum). Gera um XLSX com as MESMAS abas e cabeçalhos do template (reimportável), contendo só as entidades que não foram gravadas, com TODAS as linhas originais delas (uma por cor).
- Valores = os da análise, já com as edições inline feitas pela pessoa (não o arquivo original cru).
- Coluna extra **"Motivo"** (a importação ignora cabeçalho desconhecido, então a planilha volta sem mexer): "Você marcou Não importar" · "Recusado pelo sistema: <mensagem traduzida>" (inclui trava da Integração, nome duplicado em aviamento/insumo, alvo inválido) · "Pendência não resolvida: <qual>" (se a importação permitir seguir com pendências em algum caso futuro).
- Item que foi gravado parcialmente (cabeçalho ok, alguma cor recusada) entra com as cores que ficaram de fora e o motivo de cada uma.
- Abas de tipos ignorados por módulo desligado também entram, com motivo "Módulo desligado na loja".
- Gerado no navegador (mesma biblioteca do template); nada é gravado no servidor.

## 5. Fora de escopo
- Ida e volta com o Exportar (Fase B) e Shooting/Tecido 1 na importação (Fase C).
- Unificar itens duplicados que JÁ existem no cadastro (merge) — só se evita criar novos.
- Casamento entre tipos diferentes (produto × modelo).

## 6. Verificação
- Unit: normalização TS ⇄ SQL (fixture), motor por tipo (novo/existe/conflito/parecido, variantes, duplicado na planilha), descritores (colunas novas, vazio não enviado, template).
- Integração (cópia local, txn revertida): RPCs com alvo/criar_novo (IDOR de outra loja recusado; tipo errado recusado), Modelo complementar sem apagar, Keywords (igual ao padrão = herda; vazia não mexe), NCM/"Tamanho em" preservados, trava da Integração.
- Prévia: importar planilha com duplicatas por nome/SKU/código/REF/ref fornecedor e com nomes parecidos; conferir alertas, decisões e relatório.
- Planilha de fora: unit (monta as abas/linhas/motivos a partir do resultado; edições da análise refletidas; reimportar a planilha gerada pelo `parseAba` volta as mesmas entidades e ignora "Motivo").
- Deploy: banco ANTES do site; entra no mesmo lote das Keywords por produto (depende de `modelos.keywords`).
