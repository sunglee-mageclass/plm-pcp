# Dashboards

> Leia ao mexer em: `/dashboard`, RPCs `dashboard_*`, Leadtime, Comercial.

- **dashboard**: 7 abas (coleção, estoque, produção, financeiro, custos, **comercial**,
  **leadtime**). *Comercial* = poder de venda/margem (Planejado vs Realizado, colunas
  agrupadas). *Leadtime* = tempo por etapa vs ideal, em ordem de FLUXO **Planejamento →
  Desenvolvimento (por coluna do kanban, via `modelo_kanban_historico`) → Produção** (marcos +
  Serviços macro OU micro por categoria). Config `tenant_config.leadtime` (`{etapas:[{key,tipo,
  idealDias}], slaServico}`) em `/admin/configuracoes` escolhe quais etapas + ideal (sem config =
  todas default 7d/5d). Cards (médias, RPC `dashboard_leadtime`) + **matriz item × etapas** (RPC
  `dashboard_leadtime_itens`, tracking individual) sob **um filtro global** (coleção/subcol/semana).
  **SLA de Serviços por item**: `subcategorias1_produto.sla_oficina` (rótulo "SLA de Serviços") vira
  o prazo da etapa apontada por `slaServico`; opções = serviços de confecção (`src/lib/servico-
  confeccao.ts`). Hoje são 5 abas por gestor, cada uma com permissão própria
  (`dashboard_desenvolvimento`/`_producao_qualidade`/`_comercial_colecao`/`_custo_financeiro`/
  `_leadtime`); as 6 chaves de DADOS (`dashboard_colecao/estoque/producao/financeiro/custos/
  comercial`) CONTINUAM (gates das RPCs + `_pode_ver_custos`) e no editor de permissões aparecem
  agrupadas como "Dados: …" sob a aba que alimentam (F5c, P-112 A) — não renomear nem apagar.

- **Dashboards (Achados MÉDIOS + LEVES, out/2026):** R12: custo = custo do card; a última coluna do kanban NUNCA conta tempo (P-185 A); comprado lançado. L4: funil
  por `ordem_criacao_enviada`; balde "Reprovados".
- **Relatórios — Tonalidade (Deploy C Item 2; `20261231830000_tonalidade_exportar_relatorio`):** nova dimensão/eixo `tonalidade` (`rotulo: "Tonalidade"`, `tipo: "cor"`, `card: 2`, espelhando `cor_apelido` com rótulos `Claro`/`Médio`/`Escuro` e fallback `— (sem tonalidade)`) em `_relatorio_catalogo()` / `_relatorio_dim_sql()` / `src/lib/relatorio/catalogo.ts`, e novo filtro multi `tonalidades` (`claro`, `medio`, `escuro`, `__sem__` = `"Sem tonalidade"`) em `_relatorio_opcoes_core()`, `_relatorio_executar_core()`, `src/lib/relatorio/config.ts`, `BarraPeriodoFiltros.tsx` e `resumoFiltros` (`exportar.ts`). Volta LIFO: SITE → `830000_down` → `820000_down`.
- **Relatórios — Data de lançamento real no período (Deploy C Item 4; `20261231850000_data_lancamento_real_exportar_relatorio`, parte do `_relatorio_executar_core` pós-830000 `3b3efd8e`):** `periodo.base` aceita `'data_lancamento_real'` (`"Data de lançamento real"`) ao lado de `'data_lancamento'` (`"Data de lançamento (planejada)"`), `'mes_ano_card'` e `'created_at'` (`_relatorio_executar_core`, `src/lib/relatorio/config.ts`, `BarraPeriodoFiltros.tsx`, `src/lib/relatorio/exportar.ts`). Volta LIFO: SITE → `850000_down` → `840000_down` (antes da `830000_down`).
