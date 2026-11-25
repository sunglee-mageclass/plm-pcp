# Relatório COMPOSTO (documento com N blocos) — Design (2ª entrega)

**Data:** 25/nov/2026 · **Frente:** Dashboard › aba "Relatórios", evolução p/ documento multi-bloco · **Branch:** `feature/plan-tecido-a1`
**Tipo:** arquitetural (banco leve + front) · **Base:** 1ª entrega NO AR (43º deploy, `ffd211a1`; spec `2026-11-24-relatorio-personalizavel-design.md`).
**Deploy:** em lote com o fix da ordenação da tabela (`a410ba59`); banco antes do site; `vite build` ANTES do `wrangler deploy`.

## 1. Problema e objetivo
A aba "Relatórios" (1ª entrega) gera UM cruzamento por vez. O dono quer um **relatório completo**: vários BLOCOS de análise
num só documento (ex.: "aviamento por categoria" + "cores por coleção" + tabela de custos + KPIs), cada bloco com seu
cruzamento, montados via "Montar → Adicionar ao relatório", **reordenáveis**, impresso e baixado como um todo, salvo inteiro.
Sucesso = o gestor monta um documento de N blocos em minutos, reordena, e exporta/imprime o conjunto coerente.

## 2. Decisões do dono (travadas)
| # | Decisão |
|---|---------|
| 1 | Relatório = **documento com N blocos** (até 20); cada bloco = um cruzamento (eixos+medidas+gráfico/tabela/KPI). |
| 2 | Fluxo **"Montar → Adicionar ao relatório"**: monta no construtor atual, confere, adiciona como bloco; repete. |
| 3 | **Blocos reordenáveis** (arrastar + setas ↑↓); a ordem vale na prévia, na impressão (PDF) e no arquivo (XLSX). |
| 4 | **Filtros/período GLOBAIS do documento + override por bloco** (`herdaFiltros`). |
| 5 | **Salvos antigos migram** para documento de 1 bloco (backfill). A tela só lida com o formato novo. |
| 6 | **Gerar sob demanda + "Gerar relatório todo"**; mudar filtro global marca blocos herdeiros como "desatualizados". |
| 7 | Vai junto o **fix da ordenação da tabela** (toda coluna de eixo clicável, `a410ba59`), no mesmo deploy. |

## 3. O que já existe e é REUSADO sem mudar
- `RelatorioPrint` (`src/components/shared/RelatorioPrint.tsx`) aceita `secoes: RelSecao[]` em sequência → imprimir N blocos =
  concatenar as seções. `RelSecao = {titulo, icone?, descricao?, grafico?, colunas?, linhas?, rodape?, zebra?}`.
- Motor `relatorio_executar(_config)` (migration `20261125105000`) — **por bloco, N chamadas**; cada uma com teto 2.000 +
  timeout 8s PRÓPRIOS. NÃO muda.
- Libs puras `arvore.ts`/`achatar.ts`/`grafico.ts`/`resultado.ts` (1 resultado por chamada; compor = loop).
- XLSX multi-aba de `exportar.ts` (`baixarRelatorio`/`planoExport`/`matrizAba`/`book_append_sheet`).
- Tabela/RPCs/ACL/expurgo 6m de `relatorios_salvos` (independem da forma do `config` jsonb).

## 4. Modelo de dados
```ts
// src/lib/relatorio/documento.ts (novo)
type DocumentoRelatorio = { v: 1; titulo: string; periodo: Periodo; filtros: Filtros; blocos: BlocoRelatorio[] };
type BlocoRelatorio = { id: string; titulo?: string; herdaFiltros: boolean; config: ConfigRelatorio };
```
- Dois níveis de `v`: o documento tem o seu; cada `config` de bloco segue com o `v:1` da 1ª entrega, intacto.
- `herdaFiltros=true` → período/filtros efetivos do bloco = os do documento; `false` → usa os do próprio `config`.
- Lib: `DOCUMENTO_PADRAO` (1 bloco com `CONFIG_PADRAO`, `herdaFiltros:true`); `validarDocumento(raw)` (reusa `validarConfig`
  por bloco; `titulo` 1..120; `blocos` 1..20; ids únicos); `configEfetiva(doc, bloco)` (aplica herança → `ConfigRelatorio`
  completo p/ o motor); `migrarParaDocumento(raw)` (aceita `ConfigRelatorio` antiga OU `DocumentoRelatorio`); `MAX_BLOCOS=20`.
- **A tela resolve `configEfetiva` ANTES de chamar o motor** — o motor segue recebendo 1 `ConfigRelatorio` completo por bloco.

## 5. Front (`src/components/dashboard/relatorio/`)
- `RelatoriosTab`: estado `documento: DocumentoRelatorio` + `blocoEmEdicao: number|null` + `resultadosPorBloco: Map<id, ResultadoGerado>`.
  O construtor atual edita o bloco em edição; **"Adicionar ao relatório"** anexa/atualiza em `documento.blocos`. `BarraPeriodoFiltros`
  ganha o seletor "Filtros do relatório (todos os blocos)" vs "Filtrar só este bloco" (liga/desliga `herdaFiltros` do bloco).
- `BlocosDoDocumento.tsx` (novo): lista **ordenável** (arrastar com `@dnd-kit` — padrão do Armário/Plan.Tecido — + setas ↑↓ p/
  acessibilidade/mobile); por bloco: título editável, resumo (eixos × medidas), selo "desatualizado" (filtro global mudou e o
  bloco herda), ações editar/duplicar/remover. **A ordem do array `blocos` manda em TUDO** (prévia, PDF, XLSX). Botão **"Gerar
  relatório todo"**: N chamadas sequenciais a `relatorio_executar` (guarda `epoca` cobrindo N; cache por `bloco.id`).
- `DocumentoAcoes.tsx` (estende o `ResultadoAcoes`): **Imprimir** = um `RelatorioPrint` com `titulo`=documento + por bloco uma
  seção-título (`RelSecao.titulo`/`icone`/`descricao`) seguida das seções do bloco (KPIs do bloco como primeira linha da seção,
  gráfico via `PBar`, tabela fatiada). **Baixar** = XLSX com abas por bloco (prefixo "B1 …", "B2 …"; respeita a ordem); CSV só
  quando o documento tem 1 bloco e 1 nível.
- `SalvarRelatorioDialog`/`ListaSalvos`: salvam/abrem `DocumentoRelatorio`. Abrir carrega o documento inteiro no editor. Os
  "prontos de fábrica" viram documentos (1 bloco cada; + alguns multi-bloco, §7).
- Lib pura `src/lib/relatorio/compor.ts` (novo): `secoesDoDocumento(doc, resultadosPorBloco): RelSecao[]` e
  `abasDoDocumento(doc, resultadosPorBloco): {nome, matriz}[]` (reusa `planoExport`/`matrizAba` por bloco). Testável sem React.

## 6. Banco — `supabase/migrations/20261125130000_relatorio_documento.sql`
- `_relatorio_salvar_core`: whitelist top-level passa a `('v','titulo','periodo','filtros','blocos')`; valida `titulo` (texto
  1..120), `periodo`/`filtros` (como hoje), `blocos` (array 1..20); para CADA bloco valida `id` (text), `herdaFiltros` (bool) e
  as chaves do `config` pelo MESMO bloco de validação atual (contra `_relatorio_catalogo()`). Limite de bytes 20.000 → 220.000.
  Erros P0001 ASCII (`relatorio_documento_invalido: <campo>`, `relatorio_blocos_demais`). As outras 6 RPCs e o motor NÃO mudam.
- **Backfill único** (mesma migration): converte `relatorios_salvos.config` ainda no formato antigo (1 `ConfigRelatorio`) em
  `{v:1, titulo:<nome>, periodo, filtros, blocos:[{id:gen, herdaFiltros:true, config:<antigo>}]}`. Idempotente (só os antigos;
  detecta pela ausência de `blocos`). Backup `_bkp_relatorio_documento_backfill`.
- Trava: só catálogo (CREATE OR REPLACE da função + UPDATE do backfill nos salvos da própria loja). Sem CREATE TABLE/POLICY →
  NÃO prende auth/storage (mais leve que a 1ª entrega). `lock_timeout`. Rollback LIFO: `_down` devolve o core de validação de 1
  config (o backfill não se desfaz sozinho — documentado; backup preservado).

## 7. Prontos de fábrica (documentos)
Os 53 prontos de 1 bloco (`fabrica.ts`) viram documentos de 1 bloco. + 3 DOCUMENTOS multi-bloco de fábrica (a confirmar na
revisão): "Panorama da coleção" (mix por categoria + cores por coleção + custo médio por linha + lead time por etapa),
"Saúde de custo" (previsto×real por categoria + desvio + composição + preço÷custo por linha), "Produção & prazo" (peças
planejadas×reais + lead time por etapa + reprovação por categoria). Cada um valida em `validarDocumento`.

## 8. Segurança / limites
Nenhuma mudança no motor nem na superfície de segurança da 1ª entrega. O `relatorio_salvar` continua sendo o único escritor
(DEFINER, portão módulo+página, REVOKE dos 3 no `_core`); só a validação do payload ganha o envelope. Teto 20 blocos (cabe no
jsonb/limite de bytes e evita 20 RPCs pesadas de uma vez — "Gerar tudo" roda em sequência). Teto 50 documentos/usuário (já
existe) é por documento. N chamadas ao motor = N tetos independentes (sem somar timeout).

## 9. Verificação
- **Unit:** `documento.ts` (validarDocumento: ids únicos / ≤20 blocos / titulo 1..120; `configEfetiva` com e sem herança;
  `migrarParaDocumento` de config antiga e de documento) · `compor.ts` (secoesDoDocumento concatena na ORDEM dos blocos;
  abasDoDocumento prefixa por bloco; CSV só com 1 bloco).
- **Integração (cópia local, txn revertida):** `relatorio_salvar` aceita documento válido; recusa >20 blocos, titulo inválido,
  chave de bloco fora do catálogo (P0001 ASCII); backfill converte 1 config→documento de 1 bloco e é idempotente; `relatorio_abrir`
  devolve o documento.
- **Front:** build + `tsc --noEmit`; prévia 5190 — montar 3 blocos, 1 com override de filtro, reordenar (arrastar + ↑↓),
  "Gerar tudo", imprimir (ordem correta), baixar XLSX com N abas na ordem, salvar/abrir.
- **Deploy em lote** com o fix `a410ba59`; banco ANTES do site; **`vite build` antes do `wrangler deploy`** (lição do 43º:
  "No updated asset files" = build velho).

## 10. Entregas
- **2ª entrega (esta):** envelope documento + editor de blocos reordenável + filtros global/override + gerar sob demanda/tudo +
  imprimir/baixar composto + salvar/abrir + backfill + 3 documentos de fábrica + fix da ordenação.
- **3ª (futuro):** tipos de bloco não-cruzamento (nota/texto entre gráficos); vendas quando a API existir; avisos de truncado no
  arquivo exportado (deferido da 1ª entrega); documentos de fábrica adicionais.

## 11. Riscos / limites aceitos
- N blocos = N chamadas ao motor: "Gerar tudo" em sequência (não paralelo) para não estourar conexões; selo "desatualizado"
  evita regerar à toa. Teto 20 blocos.
- Backfill altera dados (os salvos antigos) — backup `_bkp_*` + idempotência + só o formato antigo; a 1ª entrega é recente
  (poucos salvos).
- CSV só serve documento de 1 bloco (1 aba); 2+ blocos exigem XLSX — a UI deixa claro.
