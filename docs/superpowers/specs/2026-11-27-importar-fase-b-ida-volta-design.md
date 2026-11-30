# Importar — Fase B: reimportar a planilha do Exportar + comparação antes→depois — Design

**Data:** 27/nov/2026 · **Tela:** Cadastro › Importar Dados · **Branch:** worktree `exportar-editavel` (feature/plan-tecido-a1, pós 45º deploy)
**Tipo:** arquitetural, risco MÉDIO (novo parser de formato + diff na tela + **1 migration** que amplia as RPCs de importação a gravar preço/dimensões/título/descrição/preço anterior). Fase B da série. A Fase C (Shooting/Tecido 1 na importação) vem depois.

> ⚠️ **Mudança de escopo (30/nov, decisão do dono):** descobriu-se que a importação de PRODUTO hoje NÃO grava preço/dimensões/título/descrição (o descritor/RPC não têm esses campos) — pela planilha do Export eles cairiam todos em "não alterável", esvaziando a ida-e-volta. Decisão: **ampliar a importação** para esses campos. Vira front + 1 migration.

## 1. Problema
Hoje Importar e Exportar têm formatos disjuntos (abas "Produto/Modelo" × "SKU/Até cor"; headers do `ColumnSpec` × rótulos de `CAMPOS_EXPORT`; "Origem"×"Tipo"; grade texto × colunas). Não dá para baixar a planilha do Export, editar no Excel e reimportar. E, mesmo no template normal, quando um item "já existe" a tela oferece complementar mas NÃO mostra campo a campo o que vai mudar. O dono quer: enviar a planilha inteira; todo item identificado como duplicata/atualização é avisado com a **comparação antes→depois na tela**, antes de gravar.

## 2. Decisões do dono (travadas)
1. Reimportar o formato do Export acontece na **tela Importar Dados** (um pipeline que aceita os DOIS formatos: o template atual e a planilha do Export).
2. Casar pela **REF** contida em "REF / SKU" do Export (sem coluna nova de id). Produto sem REF revelada / REF manual que não casa → tratado como os demais não-casados (novo/parecido), com aviso.
3. A pessoa envia **tudo**; o que casar como duplicata/atualização é **avisado com a comparação antes→depois** — para QUALQUER item que casa, nos DOIS formatos.
4. Comparação mostrada **expandindo a linha** do item: lista só os campos que MUDAM (atual → novo).
5. Campos que a importação não grava (custo, fluxo, SKU, shooting, grade, serviços, dimensões/SEO quando o tipo não os aceita) aparecem na comparação marcados **"não alterável"** (vieram na planilha mas não serão gravados).

## 3. O que já existe e é REUSADO
- Motor `src/lib/import/identificar.ts` (casa por nome/código/REF/SKU/ref forn.; `montarIndice`/`identificar`), `decisao.ts`, `fora.ts`, descritores, tela de análise (`TabelaAnalise`/`AbaAnalise`/`IdentificacaoCelula`), RPCs `importar_produto_linha`/`importar_modelo_linha`/`importar_tecido_linha` (`_alvo_id`/`_criar_novo`). Já no ar (45º deploy).
- `parseAba` ignora cabeçalho desconhecido (`headersDesconhecidos`).
- O Export sabe os rótulos de `CAMPOS_EXPORT` e a estrutura dos níveis (`src/lib/integracao/export.ts`, `drivers/produto.tsx`).

## 4. Design

### 4.1 Detecção do formato (front)
- Ao ler o workbook (`cadastro.importar.tsx` `lerWorkbook`), antes de escolher o descritor: detectar se é **formato Export** (abas "SKU"/"Até cor", cabeçalhos = rótulos de `CAMPOS_EXPORT`) ou **formato Template** (abas "Produto"/"Modelo"/"Tecido"/… , headers do `ColumnSpec`). Heurística pela aba + 1-2 cabeçalhos âncora. `src/lib/import/formato.ts` (puro): `detectarFormato(workbook): "template" | "export"`.

### 4.2 Adaptador Export → modelo interno da importação (front, puro)
- `src/lib/import/export-adapter.ts`: converte as abas do Export nas `RawRow[]` que o `agregar`/descritor de PRODUTO já consome (a Fase B cobre PRODUTO revenda/importado; Modelo interno e os cadastros ficam fora — o Export é de produto). Faz:
  - aba "Até cor" (preferida) ou "SKU": 1 linha por cor; se vier só "SKU" (cor×tamanho), reconstrói 1 linha por cor + a "Grade" texto a partir das linhas de tamanho (quando a grade for importável — ver 4.4).
  - mapeia rótulos → chaves do descritor: "Nome"→nome, "Origem"→Tipo (interno é IGNORADO — Export de modelo interno não entra nesta fase; só revenda/importado), "REF / SKU"→REF (desmembra: a parte do nível produto é a REF), "Categoria do Tecido Principal"→categoria_tecido, "Preço de venda/atacado/anterior", Keywords, NCM, dimensões, Título/Descrição, Cor base/apelido, Grupo/Categoria/Sub1-2/Coleção/Subcoleção/Linha.
  - colunas derivadas/fluxo (custo, kanban, status CQ, datas, SKU, serviços, shooting, Tecido) → marcadas como "veio mas não grava" (lista `COLUNAS_EXPORT_SO_LEITURA`), para a comparação mostrar "não alterável".
- O resultado entra no MESMO `agregar`/`analisarBanco`/`identificar` do template — daí para frente o fluxo é o de hoje.

### 4.3 Comparação antes→depois (os 2 formatos)
- Para TODO item cuja identificação é `existe` (ou quando a pessoa escolhe um alvo num `conflito`), calcular o **diff** entre o valor atual do item no cadastro e o valor que a importação gravaria: `src/lib/import/comparar.ts` (puro) `compararComAlvo(entidade, itemCadastroAlvo, descritor): { campo, rotulo, de, para, alteravel }[]`.
  - `de` = valor atual (do `ItemCadastro`/cadastro já carregado no `analisarBanco`); `para` = o que a RPC gravaria (regra "complementar": campo vazio não muda; nome nunca muda; keywords/NCM/tamanho_tipo só quando vêm; os demais por COALESCE).
  - Lista só os campos que MUDAM (`de !== para`) + os `COLUNAS_EXPORT_SO_LEITURA` presentes marcados `alteravel:false`.
  - Para isso o `analisarBanco` passa a carregar, no `ItemCadastro`, os VALORES ATUAIS dos campos comparáveis (hoje carrega só os identificadores). Leitura em lote, sem N+1.
- Tela: a linha de um item `existe` ganha um **expandir** (`TabelaAnalise`): mostra `rótulo: atual → novo` por campo alterado; os "não alterável" em cinza no fim. Sem mudanças = "nenhuma alteração" (vira `inalterado`).

### 4.4 Grade / limites
- A grade do Export (colunas `gplan__<tam>`/`greal__<tam>`, ou linhas de tamanho no nível SKU) **não é gravada** nesta fase (fica em "não alterável"); a Visão Geral continua sendo o lugar de editar grade. (Reconstruir "Grade" texto e gravar é possível, mas o dono deixou a grade de fora do escopo da reimportação por produto — Fase C/futuro reavalia.)
- Modelo interno e cadastros (tecido/aviamento/insumo) não entram na reimportação do Export (o Export é de produto). Se a pessoa reimporta um Export numa loja, só a aba de produto é aproveitada.

### 4.5 Servidor — ampliar as RPCs de importação (1 migration)
As RPCs passam a aceitar e gravar os campos de catálogo de `modelos` (hoje faltam). Destino e trava (mapa confirmado):
- **Dimensões** (`peso_kg`/`comprimento_cm`/`largura_cm`/`altura_cm`), **título** (`titulo_pagina`), **descrição** (`descricao_produto`), **preço anterior** (`preco_anterior`), **NCM** (`ncm`, produto já grava): UPDATE direto em `modelos`. Travas: CHECK ≥0 (dimensões) e a **trava da Integração** (produto integrável/integrado com o campo marcado → `42501 integracao_travado: <campo>`, recusa a linha). `preco_anterior` exige a seção `criacao_planejamento:preco_venda` (gate S5) — sem ela, `42501`, linha recusada com aviso. Vazio NÃO apaga (regra "chave ausente/vazia = mantém", como keywords/NCM).
- **Preço de venda/atacado INTERNO** (modelo): `importar_modelo_linha` já grava `preco_venda`/`preco_atacado` (INSERT sem gate; UPDATE/complementar passa pelo `fn_modelo_preco_venda_gate` — sem a permissão, `42501`, linha recusada).
- **Preço de venda/atacado do COMPRADO** (revenda/importado): NÃO gravar `modelos.preco_venda` direto (é derivado → `42501 preco_comprado_derivado`). A importação grava **preço FIXO no produto** (`produtos_acabados/importados.preco_varejo_fixo`/`preco_atacado_fixo`) e deixa o recompute (`_pa_recomputar_precos_modelo`/`_imp_...`, que liga a GUC `app.preco_comprado_sistema`) gravar o card — MESMO caminho de `salvar_precos_fixo_produto_*`. Vazio = não mexe (não zera o fixo). Exige a permissão de preço (gate das RPCs de preço fixo) — sem ela, recusa a linha. (Markup fica fora: a planilha do Export traz o preço final, não o markup.)
- Decisão padrão para item que casa continua `complementar` (com o diff antes→depois; a pessoa confirma / "não é o mesmo" / "não importar"). Linha sem produto correspondente = `novo` (a pessoa vê e decide; o dono envia tudo).
- Molde do comportamento de trava por item = `exportar_salvar_produtos` (grava os 18 campos de `modelos` por UPDATE direto, DEFINER, relato parcial capturando 42501/P0001). A ampliação das RPCs de importação segue o mesmo idioma (guarda-por-md5, `_down`, ACL/portão `_seg_exige_pagina('importar')` preservados).

## 5. Fora de escopo
- Gravar grade/shooting pela reimportação (grade = Visão Geral; shooting = Fase C).
- Reimportar Modelo interno / cadastros pelo formato do Export.
- Ida-e-volta por `_modelo_id` estável (decisão: casar por REF).

## 6. Verificação
- Unit: `detectarFormato` (template × export × ambíguo); `export-adapter` (rótulos→chaves, Origem→Tipo, REF desmembrada, SKU→1 linha por cor + Grade texto, derivados→só-leitura); `compararComAlvo` (só campos que mudam; nome nunca muda; complementar; não-alterável); render do expandir.
- Integração (cópia): reimportar uma planilha gerada pelo próprio Export (produto revenda/importado) → casa por REF, diff certo, complementa sem apagar; item sem REF casa por nome/novo.
- Prévia 5191: exportar produtos → editar no Excel → reimportar na tela Importar → ver a comparação por item → confirmar.
- Deploy: **front + 1 migration** (banco ANTES do site; as RPCs ampliadas têm os campos novos em chaves opcionais do jsonb — site antigo não manda, segue funcionando). Vai no próximo lote.
