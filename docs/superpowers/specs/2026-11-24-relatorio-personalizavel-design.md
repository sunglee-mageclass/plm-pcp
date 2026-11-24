# Relatório personalizável (cruzamento livre) + Relatórios salvos — Design

**Data:** 24/nov/2026 · **Frente:** Dashboard › aba nova "Relatórios" · **Branch:** `feature/plan-tecido-a1`
**Tipo:** arquitetural (banco + front) · **Deploy:** em lote, banco ANTES do site, prévia no 5190 antes.

## 1. Problema e objetivo

As 5 abas do Dashboard consomem RPCs `dashboard_*` que agregam por dimensões FIXAS. Não há como o gestor cruzar
livremente os dados (ex.: "qual aviamento é mais usado por tipo de produto", "cores mais usadas por coleção",
"lead time por categoria e estilista"). O dono quer:

1. Uma aba onde escolhe **quais KPIs medir** e **cruza os dados livremente** (N eixos aninhados), gerando **tabela e
   gráfico**, **imprimível e baixável**.
2. **Modelos salvos** ("relatório tipo 1, 2…"): guardar a configuração inteira e abrir pronta, sem escolher campo a campo.
3. **Período e filtros** em todo relatório, ajustáveis sem mexer no resto.
4. **Tipo de gráfico** à escolha.
5. Aba **"Relatórios salvos"** com exclusão e **expurgo automático após 6 meses sem uso**, com mensagem avisando.
6. Preparar o terreno para **vendas** (futuro, via API do ERP/e-commerce, por SKU) sem construí-las agora.

Sucesso = o dono monta/abre um cruzamento em segundos, o número está certo (sem inflar por BOM), custo/preço respeitam
permissão, e o resultado sai impresso/CSV com a marca da loja.

## 2. Decisões do dono (travadas)

| # | Decisão |
|---|---------|
| 1 | Público: **os dois** — construtor LIVRE + catálogo de PRONTOS. "Pronto" = configuração salva do próprio construtor. |
| 2 | Cruzamento **LIVRE TOTAL, N eixos aninhados** → `GROUP BY ROLLUP` no banco, árvore expansível na tela; gráfico usa 1–2 níveis. |
| 3 | Salvo **privado OU da loja**, escolhido ao salvar; **editável depois** (privado ↔ loja). |
| 4 | Expurgo de 6 meses conta da **ÚLTIMA ABERTURA**. Prontos de fábrica nunca expiram. |
| 5 | Vendas no futuro por **API do ERP/e-commerce** → chave **SKU** (`modelo_skus`) preparada; nada de vendas agora. |
| 6 | Salvo guarda a config INTEIRA (eixos, medidas, filtros, período, gráfico); abrir = construtor preenchido. |
| 7 | Todo relatório tem **período + filtros**; ao abrir um salvo ficam numa **barra rápida** editável. |
| 8 | **Tipo de gráfico** à escolha: barras, empilhadas, horizontais, pizza, rosca, linha (eixo de tempo), só tabela. |
| 9 | Motor = **RPC única no banco, catalogada** (chaves de um catálogo fixo; nunca SQL livre). |
| 10 | Layout = **1 aba "Relatórios"** com 2 visões **Montar \| Salvos**; 1 permissão `dashboard_relatorios`. |
| 11 | **Lead time entra na 1ª entrega** como medida (reusa `_dashboard_leadtime_itens_core`). |
| 12 | Prontos de fábrica na 1ª entrega = **grupos 1–6** (§6). Grupo 7 (Vendas) só com a API. |
| 13 | Excluir relatório compartilhado: **dono OU admin da loja**. Privado: só o dono. |
| 14 | `incluir_reprovados` **padrão NÃO** (coerente com as 5 abas). |

## 3. Arquitetura

```
[Catálogo TS ⇄ SQL]  dimensões / medidas / filtros com chave fixa, rótulo, tipo, fonte, gate  (anti-drift por fixture)
        │
[Construtor (front)]  CONFIG = {eixos[], medidas[], filtros{}, periodo{}, grafico{}, opcoes{}}
        │  supabase.rpc('relatorio_executar', { _config })
[Motor (banco)]       wrapper DEFINER (módulo dashboard + user_can_view('dashboard_relatorios')) → _relatorio_executar_core
        │             valida chaves no catálogo SQL · SQL por WHITELIST (format %I) · base por modelo · expansão 1:N ·
        │             DISTINCT(chaves, modelo) · GROUP BY ROLLUP(eixos) · máscara custo/preço · teto de linhas
        ▼
[Resultado]           {colunas, linhas[{nivel, chaves, rotulos, m}], total_base, truncado, avisos, gerado_em}
                      → Árvore expansível + Gráfico + KPIs → Imprimir (RelatorioPrint) / Baixar (CSV/XLSX) / Salvar
[Salvos]              tabela relatorios_salvos + RPCs listar (expurgo 6m) / salvar / abrir / excluir / compartilhar
                      fábrica = código TS (nunca expira)
```

Princípios:
- (a) O cliente **nunca** manda SQL ou nome de coluna — só chaves do catálogo. O SQL é montado por `format()` sobre fragmentos
  fixos do catálogo SQL.
- (b) Toda contagem é de **produtos DISTINTOS**: dimensões de BOM/cor (1:N) não inflam.
- (c) Custo/preço **mascarados no servidor** pela mesma regra das telas; medida mascarada = `null` + aviso (nunca 0).
- (d) **Reusar** helpers canônicos: `_modelo_colecao_rotulo`, `_modelo_no_periodo`, `_custo_unitario_modelos_core`,
  `_dashboard_leadtime_itens_core`, `_cq_liberado`, predicado canônico de reprovado, `_grupo_eh_acessorio`. Nada recalculado.
- (e) 1 aba, 1 permissão, 2 migrations (motor só-catálogo + 1 tabela nova).

## 4. Catálogo v1 (fonte única: `src/lib/relatorio/catalogo.ts` ⇄ `_relatorio_catalogo()` SQL; teste anti-drift)

### 4.1 Dimensões (eixos). `tipo ∈ produto|material|cor|tempo|processo`; `card ∈ 1|N`
| chave | rótulo | fonte | card |
|---|---|---|---|
| `grupo` | Grupo | `categoria_principal_id→categorias_produto.grupo_id→grupos_produto.nome` | 1 |
| `categoria` | Categoria | `categorias_produto.nome` | 1 |
| `subcategoria1` / `subcategoria2` | Subcategoria 1 / 2 | `subcategorias1_produto.nome` / `subcategorias2_produto.nome` | 1 |
| `linha` | Linha | `linhas.nome` | 1 |
| `colecao` | Coleção | `_modelo_colecao_rotulo(tenant, colecao_id, colecao)` | 1 |
| `subcolecao` / `semana` | Subcoleção / Semana | `modelos.subcolecao` / `modelos.semana` (texto) | 1 |
| `mes` / `ano` | Mês / Ano | `meses.mes` (ordem `meses.ordem`) / `anos.ano` | 1 |
| `estilista` / `modelista` | Estilista / Modelista | `colaboradores.nome` | 1 |
| `origem` | Origem | `modelos.origem` (interno/revenda/importado) | 1 |
| `etapa_kanban` | Etapa (Desenvolvimento) | `status_desenvolvimento` → rótulo de `tenant_config.status_kanban` (fallback texto) | 1 |
| `etapa_planejamento` | Etapa (Planejamento) | `status_planejamento` | 1 |
| `lancado` | Lançado | `modelos.lancado` (Sim/Não) | 1 |
| `mes_lancamento` | Mês de lançamento | `date_trunc('month', data_lancamento)` | 1 |
| `tamanho_tipo` | Tamanho em | `modelos.tamanho_tipo` | 1 |
| `versao` | Versão | `modelos.versao` | 1 |
| `tecido_principal` | Tecido principal | `modelo_tecidos(tipo='tecido', numero=1)→artigos.nome` | 1 |
| `tecido_qualquer` | Tecido/Forro/Entretela | `modelo_tecidos→artigos.nome` | N |
| `categoria_tecido` | Categoria do tecido | `artigos.categoria_tecido_id` senão 1ª do M2M `artigo_categorias_tecido` (do tecido principal) | 1 |
| `subcategoria_tecido` | Subcategoria do tecido | `artigo_categorias_tecido.subcategoria_tecido_id→subcategorias_tecido.nome` (principal) | 1 |
| `fornecedor_tecido` | Fornecedor do tecido | `artigos.empresa_id→empresas.nome` (principal) | 1 |
| `aviamento` | Aviamento | `modelo_aviamentos→aviamentos.codigo_nome` | N |
| `categoria_aviamento` / `material_aviamento` | Categoria / Material do aviamento | `categorias_aviamento.nome` / `materiais_aviamento.nome` | N |
| `cor_aviamento` | Cor do aviamento | `variantes_aviamento→cores/cores_apelido` (rótulo `_cor_rotulo`) | N |
| `insumo` / `tipo_insumo` | Insumo / Tipo de insumo | `modelo_etiquetas→etiquetas.nome` / `tipos_insumo.nome` | N |
| `cor` | Cor do produto | interno: Tecido 1 → `modelo_tecido_variantes→variantes_tecido→cores/cores_apelido`; revenda/importado: `produto_*_variantes` | N |
| `cor_base` / `cor_apelido` | Cor base / Cor apelido | idem, separadas | N |
| `loja_direcionamento` | Loja (direcionamento) | `cad→direcionamento_lojas→lojas_direcionamento.nome` | N |

Regras: até **5 eixos** por relatório (o motor aceita N; a árvore fica legível). Produto sem o item 1:N vira rótulo
**"— (sem X)"**. Revenda/importado: `cor` vem das variantes do produto; dimensões de tecido = "— (sem tecido)".

### 4.2 Medidas. `agg`, `gate`
| chave | rótulo | cálculo | gate |
|---|---|---|---|
| `n_produtos` | Nº de produtos | `COUNT(DISTINCT modelo_id)` | — |
| `n_familias` | Nº de produtos (famílias) | `COUNT(DISTINCT coalesce(modelo_base_id,id))` | — |
| `pecas_planejadas` | Peças planejadas | `Σ modelo_grades.grade_total` por modelo | — |
| `pecas_reais` | Peças reais (CQ liberado) | `Σ cad_grades.grade_total_real` só com `_cq_liberado(cad_id)` | — |
| `pecas_direcionadas` | Peças direcionadas | `Σ direcionamento_lojas` (por loja quando o eixo/filtro existir) | — |
| `n_cores_medio` | Cores por produto (média) | `AVG(nº de cores)` | — |
| `n_versoes_medio` | Versões por família (média) | `AVG(nº versões)` | — |
| `consumo_tecido_previsto_m` | Consumo previsto de tecido (m) | `Σ consumo×(1+loss/100)×grade_total×multiplicador` (kg→m por `rendimento`) | — |
| `custo_previsto_medio` / `custo_previsto_total` | Custo previsto (média/total) | `_custo_unitario_modelos_core(ids)→previsto` | `_pode_ver_custos()` |
| `custo_real_medio` / `custo_real_total` | Custo real (média/total) | idem `→real` | `_pode_ver_custos()` |
| `desvio_custo` | Desvio real − previsto | diferença das médias | `_pode_ver_custos()` |
| `custo_tecido_medio` / `custo_aviamento_medio` / `custo_mo_medio` | Composição do custo | `custo_tecido_total`… / `mao_obra_previsto` | `_pode_ver_custos()` |
| `preco_varejo_medio` | Preço de venda (média) | `AVG(preco_venda)` | ver `criacao_planejamento:preco_venda` |
| `preco_atacado_medio` | Preço de atacado (média) | `AVG(preco_atacado)` | ver `criacao_planejamento:preco_atacado` |
| `preco_sobre_custo` | Preço ÷ custo | `Σ preco_venda / Σ custo` | ambos |
| `leadtime_<etapa>_dias` | Dias em <etapa> (média) | `duracoes` de `_dashboard_leadtime_itens_core` (planejamento, kanban total, cad_corte, servicos, cq, direcionamento, lancamento, compra) | — |
| `leadtime_total_dias` | Lead time total (média) | soma das durações | — |
| `pct_reprovados` | % reprovados | reprovados ÷ total do grupo (exige `incluir_reprovados`) | — |
| `pct_lancados` | % lançados | lançados ÷ total do grupo | — |

Medida mascarada → `null` em todas as linhas + aviso `"Sem permissão para ver custo"` / `"… preço"`. Nunca 0.

### 4.3 Filtros (todos opcionais)
`periodo {base, de, ate}` com `base ∈ mes_ano_card (padrão, = _modelo_no_periodo) | data_lancamento | created_at` ·
`colecoes[]` (rótulo) · `subcolecoes[]` · `origens[]` · `linhas[]` · `grupos[]` · `categorias[]` · `estilistas[]` · `etapas[]` ·
`lancado ∈ sim|nao|todos` · `incluir_reprovados (padrão false)` · `versoes ∈ todas|ultima` (última = `DISTINCT ON família
ORDER BY versao DESC`). Opções via RPC `relatorio_opcoes()` (reusa `opcoes_colecao_modelos()` + cadastros da loja).

### 4.4 Gráficos
`barras | barras_empilhadas | barras_horizontais | pizza | rosca | linha | tabela`. Série = medida escolhida (padrão 1ª);
eixo X = 1º eixo; "empilhado por" = 2º eixo (se houver); `linha` só com eixo de tempo (`mes`, `ano`, `mes_lancamento`,
`semana`); `top N` (padrão 10, resto "Outros"). Cores **só** via `src/lib/chart-colors.ts`.

## 5. Formato da configuração (jsonb; é o que se salva e o que a RPC recebe)
```json
{ "v": 1,
  "eixos": ["categoria", "aviamento"],
  "medidas": ["n_produtos", "pecas_planejadas"],
  "filtros": { "colecoes": ["Verão 26"], "origens": ["interno"], "incluir_reprovados": false, "versoes": "ultima" },
  "periodo": { "base": "mes_ano_card", "de": "2026-01-01", "ate": "2026-06-30" },
  "grafico": { "tipo": "barras_empilhadas", "medida": "n_produtos", "top": 10 },
  "opcoes": { "ordenar_por": "n_produtos", "desc": true, "subtotais": true } }
```
Validação em 2 camadas: TS (`validarConfig`, zod, defaults, migração por `v`) e SQL (chave fora do catálogo →
`P0001 relatorio_config_invalida: <campo>`; mais de 5 eixos → `relatorio_eixos_demais`; sem medida → `relatorio_sem_medida`).

## 6. Prontos de fábrica (código TS `src/lib/relatorio/fabrica.ts`; só-leitura; "Salvar cópia" para personalizar)

**1. Mix de produtos:** Produtos por Grupo › Categoria › Sub1 › Sub2 · por Coleção › Subcoleção › Semana · Produtos e peças por
Linha (e Linha × Categoria) · por Origem × Coleção · por Estilista/Modelista × Coleção · Versões por família × Categoria ·
Tamanho em × Categoria.
**2. Material:** Aviamento mais usado por Grupo/Categoria · por Coleção · por Material · por Categoria do aviamento · Tecido mais
usado por Coleção / Categoria · Categoria de tecido × Categoria de produto · Fornecedor de tecido (nº produtos + consumo previsto)
× Coleção · Consumo previsto por Artigo/Coleção · Insumo mais usado por tipo de produto · Completude: produtos sem tecido
principal / sem aviamento por Coleção.
**3. Cor:** Cores mais usadas por Coleção (nº e peças) · Cores × Categoria · Cor base › Cor apelido · Cores por produto (média) ×
Linha/Categoria · Peças por Cor × Coleção.
**4. Custo e preço (gated):** Custo previsto × real por Categoria/Linha/Coleção · Desvio por Categoria · Preço médio varejo/atacado
por Categoria/Linha · Preço ÷ custo por Linha · Composição do custo (tecido/aviamento/M.O.) por Categoria.
**5. Processo e lead time:** Dias por etapa × Categoria/Linha/Estilista · Lead time total × Coleção/Semana · Tempo em produção
× Categoria · Funil atual (Etapa × Coleção) · Reprovação (nº e %) × Categoria/Estilista/Coleção (liga `incluir_reprovados`) ·
Aderência: lançados × não lançados por Coleção/Semana.
**6. Produção (parcial):** Peças planejadas × reais por Categoria/Coleção · Peças direcionadas por Loja × Categoria.
**7. Vendas [futuro, só com a API]:** vendido por produto/cor/tamanho/categoria/grupo/linha · sell-through · BOM dos que mais
vendem · direcionado × vendido por loja · cor que vende × cor que produzimos.
Todos os prontos **validam no catálogo** (teste unit). 2ª entrega: defeitos/SLA de serviço, faixa de custo da linha.

## 7. Banco

### 7.1 Migration `20261125100000_relatorio_personalizavel.sql` (só catálogo; sem trava além do catálogo)
- `_relatorio_catalogo() → jsonb {dimensoes, medidas, filtros}` (IMMUTABLE; fragmentos SQL fixos por chave: `{join, expr_chave,
  expr_rotulo, card}`; é a whitelist).
- `_relatorio_executar_core(_tenant uuid, _cfg jsonb) → jsonb` — DEFINER, STABLE, `SET search_path=public`, `SET LOCAL
  statement_timeout='8s'`, **REVOKE EXECUTE FROM PUBLIC, anon, authenticated**. Passos: validar cfg → `base` (modelos da loja +
  filtros + período + reprovado + versões + medidas por modelo; custo só se `_pode_ver_custos()`; preços só com a permissão;
  lead time via `_dashboard_leadtime_itens_core`) → `exp` (LEFT JOIN LATERAL dos eixos 1:N) → `dist` (DISTINCT chaves+modelo) →
  `agg` (`GROUP BY ROLLUP` quando `subtotais`, `GROUPING()`→`nivel`) → ordenação → **teto 2.000 linhas** (`truncado`).
- `relatorio_executar(_config jsonb) → jsonb` — wrapper DEFINER: `auth.uid()` → `_exige_modulos('dashboard')` →
  `user_can_view('dashboard_relatorios')` (42501 `sem_permissao_pagina: dashboard_relatorios`) → core. GRANT authenticated.
- `relatorio_opcoes() → jsonb` — mesmo portão; opções dos filtros da loja.
- Guarda de sobrecarga + dependências (`to_regprocedure` dos helpers reusados) + pós-condição de ACL.

### 7.2 Migration `20261125110000_relatorios_salvos.sql` (1 tabela + 5 RPCs + backfill; CREATE TABLE/POLICY → horário calmo)
```sql
relatorios_salvos(
  id uuid pk default gen_random_uuid(), tenant_id uuid not null → tenants, user_id uuid not null → users on delete cascade,
  nome varchar(80) not null, descricao text, config jsonb not null, compartilhado boolean not null default false,
  created_at timestamptz default now(), updated_at timestamptz default now(), aberto_em timestamptz not null default now())
-- índices (tenant_id, aberto_em), (tenant_id, user_id); trigger set_tenant_id_trg
-- ACL: REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT ALL TO service_role (escrita só por RPC DEFINER)
-- RLS ligada; policy SELECT: tenant_id = get_user_tenant_id() AND (user_id = auth.uid() OR compartilhado)
```
RPCs (wrapper DEFINER com o portão `dashboard_relatorios`; `_core` REVOKE dos 3):
- `relatorios_listar()` → **expurgo oportunista**: `DELETE WHERE tenant_id = loja AND aberto_em < now() - interval '6 months'`
  (teto 500/chamada, `GET DIAGNOSTICS ROW_COUNT`) → `{apagados, meus:[…], da_loja:[…]}`.
- `relatorio_salvar(_id uuid, _nome, _descricao, _config, _compartilhado)` → valida config no catálogo; cria ou atualiza (dono;
  admin da loja pode editar compartilhado); **teto 50 por usuário** (`P0001 relatorios_limite`).
- `relatorio_abrir(_id)` → `UPDATE aberto_em = now()` (quem pode ver) e devolve `{nome, descricao, config, compartilhado, dono}`.
- `relatorio_excluir(_id)` → dono OU admin da loja (se compartilhado); senão 42501 `relatorio_sem_permissao`.
- `relatorio_compartilhar(_id, _compartilhado)` → só o dono.
- **Backfill de permissão**: quem VÊ alguma aba do Dashboard (`dashboard_*`) ganha `dashboard_relatorios` ver (users e papéis;
  `ON CONFLICT DO NOTHING`; molde `20261210100000_subcategoria_tecido.sql:69-82`).
- Inversos em `supabase/rollback/` (LIFO: `110000_down` → `100000_down`); `110000_down_drop` separado (DROP TABLE só com GUC de
  confirmação; dados dos salvos se perdem — avisar).

## 8. Front (`src/components/dashboard/relatorio/` — pasta própria; `dashboard.tsx` só ganha a entrada da aba)
- Aba `relatorios` em `DASH_TABS` ("Relatórios"), `DASH_ABA_MODULOS: {algum:["criacao"]}`, chave `dashboard_relatorios` no
  `permissions-catalog.ts` (entre as abas; hint no `PermissoesModal`), `anyOf` da rota.
- `RelatoriosTab.tsx` → visões **Montar | Salvos** (`SegmentedTabs` no celular / Tabs no desktop).
- **Montar:** `BarraPeriodoFiltros` (período + base; filtros multi `FilterConfig`/`useFilterState`; sempre visível) ·
  `EixosEditor` (até 5, ordenável, agrupado por tipo; chips com remover) · `MedidasEditor` (checkboxes agrupados; mascaradas
  desabilitadas com motivo) · `GraficoSeletor` (tipo + medida + top) · **Gerar** → `ResultadoArvore` (árvore expansível,
  subtotais, % do pai, ordenação) + `ResultadoGrafico` (recharts v2, tokens) + KPIs do total + avisos.
  Ações: **Salvar** (dialog nome/descrição/privado-ou-loja; editar = mesmo dialog) · **Imprimir** (`RelatorioPrint`: KPIs + seção
  tabela achatada + `PBar`; `printWithImages`; só desktop) · **Baixar** (CSV achatado via `baixarExport`; XLSX com abas
  "Resumo"/"Detalhe" quando há subtotais).
- **Salvos:** blocos Prontos de fábrica (Abrir / Salvar cópia) · Da loja · Meus (Abrir, Renomear, Privado↔Loja, Excluir com
  `useConfirmacao` + `textoExcluirRelatorio(nome)`) · busca por nome · aviso neutro fixo "Relatórios sem uso há 6 meses são
  apagados automaticamente." · banner âmbar quando `apagados > 0`: "N relatório(s) apagado(s) por 6 meses sem abrir."
- Lib pura `src/lib/relatorio/`: `catalogo.ts`, `config.ts` (zod/defaults/`v`), `fabrica.ts`, `arvore.ts` (linhas→árvore+% do pai),
  `achatar.ts` (árvore→matriz), `grafico.ts` (série p/ recharts), `textos.ts` (rótulos/avisos).
- Mobile: construtor em acordeão; árvore vira lista por nível; gráfico em `ChartSheet`.
- Manual: seção "Relatórios" (Dashboard) no `src/lib/manual/conteudo/`.

## 9. Segurança
Portão de página + módulo no wrapper; `_core` REVOKE dos 3; nenhuma string do cliente entra no SQL (chaves validadas contra o
catálogo; `format('%I')` nos identificadores DO catálogo); custo/preço mascarados DENTRO do core; multi-tenant em todo join
(filhas sem `tenant_id` filtradas pelo pai); salvos: dono/admin; teto 2.000 linhas + timeout 8s; RAISE só ASCII.
Anti-drift: `mod-antidrift` (`dashboard` em DONOS), catálogo TS⇄SQL, `ui-padroes-antidrift` (cores só tokens).

## 10. Verificação
- **Integração (cópia local, txn revertida):** catálogo SQL ⇄ TS idêntico; produto com 3 aviamentos conta 1 em `n_produtos`
  (e em `pecas_planejadas`); ROLLUP: subtotais = soma dos filhos; reprovado fora por padrão / dentro com flag; `versoes='ultima'`;
  período pelas 3 bases; usuário COMUM sem permissão de custo → medidas `null` + aviso (admin fura); chave inválida → P0001 ASCII;
  teto/truncado; expurgo apaga só `aberto_em < 6 meses` da loja, devolve `apagados`, nunca toca outra loja; `relatorio_abrir`
  renova; excluir/compartilhar só dono/admin; REVOKE dos 3 em todos os `_core`; anon sem EXECUTE nos wrappers.
- **Unit:** `config.ts`, `arvore.ts`, `achatar.ts`, `grafico.ts`, `fabrica.ts` (todo pronto valida no catálogo).
- **Gates:** build + `tsc --noEmit`; prévia 5190 com os prontos; QA do dono; revisão Opus (banco = risco real).

## 11. Riscos e limites aceitos
- Volume: ROLLUP de ≤5 eixos em ~300 cards × BOM é leve; teto + timeout protegem; `truncado` avisa.
- Lead time reusa o core existente (que não filtra reprovados) — o motor filtra por cima.
- Markup "verdadeiro" (regra TS `precoInfo`) não existe em SQL → `preco_sobre_custo` com rótulo honesto.
- Status snake/label: resolver pelo `status_kanban` da loja com fallback ao texto.
- Vendas: só a chave SKU; nenhum dado até a API existir.
- Expurgo apaga relatórios da LOJA sem uso (inclusive compartilhados) — o aviso fixo deixa claro.

## 12. Entregas
- **1ª (esta frente):** motor + catálogo v1 + Montar + Resultado + Imprimir/Baixar + Salvos (tabela, 5 RPCs, expurgo, privado/loja)
  + prontos grupos 1–6 + permissão/backfill + Manual.
- **2ª:** defeitos/SLA de serviço, faixa de custo da linha, mais prontos.
- **Vendas:** tabela `vendas_sku` + medidas `vendido`/`sell_through` quando a API existir.
