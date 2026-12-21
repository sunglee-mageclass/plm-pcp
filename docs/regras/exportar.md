# Exportar dados

> Leia ao mexer em: `/exportar-dados`, `src/lib/exportar`, relatório.

- **Exportar dados — 56º (`/exportar-dados`, `src/components/exportar/`; plano `docs/superpowers/plans/2026-12-09-exportar-configurar-guiado.md`;
  `20261226100000_exportar_lancamento` + `20261226110000_export_tecido_colunas`):** tipo/recorte/níveis/colunas moram no Dialog
  "Configurar" (a prévia fica no topo). Produto ganha a coluna "Lançamento" (= `modelos.semana`, só leitura). Tecido ganha 12 colunas de
  OC/estoque/CQ/compras (nível 1 = artigo, nível 2 = variante), todas tiradas de `_estoque_tecido_core` (inv. 4, nenhuma conta nova) e de
  `ocs_tecido_itens`; a OC de rolo DERIVADA de separação fica fora de pedido/cancelado/nº de OCs. Só `CREATE OR REPLACE` dos 2 `_core`
  (guarda md5). Volta: `110000_down` → `100000_down` (o `110000_down` RECUSA com o 61º vivo — desfazer o 61º antes).
- **Exportar — 61º (no ar 15/dez; plano `docs/superpowers/plans/2026-12-14-exportar-lupa-copiar-historico.md`; kit
  `savepoints/deploy-exportar-61-2026-12-14/kit`; `20261231100000..120000`, só catálogo):** (1) **obrigatórios vazios em VERMELHO** no
  arquivo de Produto: RPC `exportar_obrigatorios()` (wrapper + `_core`) devolve as chaves que a Integração da loja cobra (marcadas, não
  opcionais, sem `foto/aviamentos/cor_apelido/tamanho`; `preco_custo` só com permissão de custo); a tela pinta a célula vazia
  (`src/lib/exportar/obrigatorios.ts`, anti-drift SQL≡TS). (2) **Tecido POR MÊS** (`110000` + ajustes `112000`): chave `tipo` (papel mais
  usado do artigo nas fichas); com nível 2 + Mês/Ano + Recebido e/ou A receber, linhas de mês sob cada cor, só meses com movimento, Mês/Ano
  em branco na linha do artigo/cor; "A receber" do mês = o que ainda falta chegar dos pedidos daquele mês (decisão A do dono). (3) **Por Nº
  DO PEDIDO** (`111000`, chave `oc_numero_pedido`): uma linha por pedido dentro do mês ou, sem mês, sob a cor. As 3 trocam o texto de
  `_exportar_tecidos_core` em CADEIA (cada guarda só aceita o texto anterior ou o próprio). **Volta LIFO** (o `volta.sh` do kit decide pelo
  md5 vivo): SITE → `120000_down` → `112000_down` → `111000_down` → `110000_down` → `100000_down`, ANTES do `20261226110000_down` (que
  recusa com o 61º vivo); `20261212100000_down` e `20261121100000_f5_historico_audit_down` fazem DROP SEM guarda — só a LIFO protege.
- **Exportar — Tonalidade (Deploy C Item 2; `20261231830000_tonalidade_exportar_relatorio`, parte do `_exportar_produtos_core` pós-810000 `ae3ee372`):** nova coluna `tonalidade` (rótulo `"Tonalidade"`, `soVariante: true`, nível 2 / cor-variante, somente leitura) em Produto (`CAMPOS_EXPORT` + `_exportar_produtos_core`), Tecido (`CAMPOS_TECIDO` + `_exportar_tecidos_core`) e Aviamento (`CAMPOS_AVIAMENTO` + `_exportar_aviamentos_core`), exibindo `"Claro"`, `"Médio"`, `"Escuro"` ou vazio (`null`) quando a variante não tem apelido ou o apelido legado está sem tonalidade. Volta LIFO: SITE → `830000_down` → `820000_down` (antes da `810000_down`).
- **Exportar — Data de lançamento real (Deploy C Item 4; `20261231850000_data_lancamento_real_exportar_relatorio`, parte do `_exportar_produtos_core` pós-830000 `9caa8824`):** Produto leva as duas colunas no grupo Fluxo — `data_lancamento` (`"Data de lançamento (planejada)"`) e `data_lancamento_real` (`"Data de lançamento real"`), ambas DD/MM/YYYY e somente leitura. Em `src/lib/import/export-adapter.ts` (`MAPA_EXPORT` + `ROTULO_CANONICO`), os três rótulos (`"Data de lançamento"`, `"Data de lançamento (planejada)"`, `"Data de lançamento real"`) são aceitos como `null` (somente leitura) para compatibilidade com planilhas antigas e novas. Volta LIFO: SITE → `850000_down` → `840000_down` (antes da `830000_down`).
- **Nome padrão de arquivo em TODO download (Deploy D Item 2 — E6; só front-end):** todo download/exportação do sistema usa o helper único puro `nomeArquivoExport(tipo, ext?, agora?, timeZone?)` em `src/lib/nome-arquivo-export.ts`, no formato `<tipo>-AAAAMMDD-HHMM.<ext>` (data 8 dígitos sem hífens internos + hora 4 dígitos 24h no fuso da loja `useStoreTimezone()`, fallback `STORE_TIMEZONE`, zero-padding, `tipo` sanitizado em `[a-z0-9-]`). Cobre: Exportar dados (`produtos|tecidos|aviamentos|insumos`), Relatórios (`/dashboard`: `relatorio` / `relatorio-<slug>`), Auditoria (`auditoria`), Armário (`armario` / `armario-<slug>`), Integração Gerar JSON (`integracao-<loja>`), Importar dados (`modelo-importacao`, `importacao-nao-importados`, `importacao-fotos-por-cor`). Protegido por teste unitário + anti-drift em `tests/unit/nome-arquivo-export.test.ts`.
