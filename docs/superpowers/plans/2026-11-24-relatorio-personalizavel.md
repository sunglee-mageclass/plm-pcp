# Relatório personalizável (Dashboard) — Plano de Implementação (1ª entrega)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aba nova "Relatórios" no Dashboard com construtor de cruzamento livre (N eixos, ROLLUP), resultado em árvore+gráfico, imprimível/baixável, e relatórios salvos (privado/loja, expurgo 6 meses sem uso) + prontos de fábrica (grupos 1–6).

**Architecture:** Motor = RPC única catalogada no banco (`relatorio_executar(config jsonb)`): o cliente manda só chaves de um catálogo fixo; o SQL monta `GROUP BY ROLLUP` por whitelist (`format %I`) — nunca SQL livre; conta produtos DISTINTOS; mascara custo/preço no servidor; reusa os helpers canônicos (coleção, custo, lead time, cq, reprovado). Front em pasta própria `src/components/dashboard/relatorio/` com lib pura testável. Salvos em tabela nova com expurgo oportunista dentro da RPC de listagem (não há pg_cron).

**Tech Stack:** Vite + React + TanStack Query + Supabase (Postgres/RLS) + recharts v2 + zod + Tailwind/Radix.

**Spec:** `docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md`

## Global Constraints
- Banco é Supabase próprio (ref `ruinwcuabilumcspeyjk`); migration aplicada por `psql -v ON_ERROR_STOP=1 -f` na CÓPIA LOCAL `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (NUNCA produção; sem `DATABASE_URL` o fallback é produção). NUNCA `\i` migration dentro de BEGIN…ROLLBACK de teste (o COMMIT vaza).
- Toda RPC segue wrapper DEFINER (`_exige_modulos('dashboard')` + `user_can_view('dashboard_relatorios')`) → `_core` com `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (os TRÊS). `SET search_path TO 'public'`.
- Todo RAISE que o PostgREST devolve como 5xx (P0409/P0002) tem mensagem SÓ ASCII; P0001 (400)/42501 (403) idem por padrão do projeto.
- `vite build` NÃO roda tsc → após imports rodar `npx tsc --noEmit 2>&1 | grep TS2304`.
- Cor de gráfico SÓ via `src/lib/chart-colors.ts` (tokens `--chart-*`); teste `ui-padroes-antidrift` barra hex/`hsl()` cru.
- Multi-tenant: todo join filtra por `tenant_id`; filhas sem `tenant_id` (`modelo_tecidos`, `modelo_grades`, `cad_*`) filtram pelo pai.
- Contar produtos DISTINTOS: dimensões de BOM/cor (1:N) nunca inflam `n_produtos`.
- Custo/preço mascarados NO SERVIDOR; medida sem permissão = `null` + aviso, nunca 0.
- Git: `git add` só dos arquivos tocados (nunca `git add .`); commit por task; sem push a menos que pedido.
- Não inflar `dashboard.tsx` (2.261 linhas) — a aba vai em `src/components/dashboard/relatorio/`.

## Review Focus
- **Dimensão 1:N inflando contagem** — produto com 3 aviamentos deve contar 1 em `n_produtos`/`pecas_planejadas` (DISTINCT antes do GROUP BY). → Task 3.
- **Custo/preço vazando sem permissão** — usuário COMUM sem `_pode_ver_custos()` recebe medida `null` + aviso; admin fura. → Task 3.
- **Config maliciosa / chave fora do catálogo** — qualquer chave desconhecida ou >5 eixos → P0001 ASCII, nenhum SQL executado. → Task 2/3.
- **Expurgo apagando loja errada ou relatório em uso** — só `aberto_em < 6 meses` da PRÓPRIA loja; `relatorio_abrir` renova; fábrica nunca entra. → Task 6.
- **Revenda/importado sem BOM de tecido** — dimensões de tecido viram "— (sem tecido)", cor vem das variantes do produto, custo pelo ramo próprio da RPC. → Task 3.

---

## Mapa de arquivos

**Banco (migrations + rollback):**
- `supabase/migrations/20261125100000_relatorio_personalizavel.sql` — `_relatorio_catalogo()`, `_relatorio_executar_core`, `relatorio_executar`, `relatorio_opcoes` (+ `_relatorio_opcoes_core`). Catálogo SQL é a whitelist.
- `supabase/migrations/20261125110000_relatorios_salvos.sql` — tabela `relatorios_salvos` + RLS/ACL + 5 RPCs + backfill de permissão.
- `supabase/rollback/20261125100000_*_down.sql` e `…110000_*_down.sql` (+ `…110000_*_down_drop.sql` separado p/ DROP TABLE).

**Lib pura TS (testável, sem React):**
- `src/lib/relatorio/catalogo.ts` — espelho TS do catálogo SQL (dimensões/medidas/filtros com chave/rótulo/tipo/gate). Anti-drift com o SQL.
- `src/lib/relatorio/config.ts` — tipo `ConfigRelatorio` + `validarConfig` (zod) + defaults + migração por `v`.
- `src/lib/relatorio/fabrica.ts` — prontos de fábrica (grupos 1–6) como `ConfigRelatorio` nomeadas; cada um valida no catálogo.
- `src/lib/relatorio/arvore.ts` — linhas da RPC → árvore (nivel/GROUPING) + % do pai.
- `src/lib/relatorio/achatar.ts` — árvore → matriz para CSV/print.
- `src/lib/relatorio/grafico.ts` — série para recharts (top N + "Outros").
- `src/lib/relatorio/textos.ts` — rótulos de avisos + `textoExcluirRelatorio` (adicionado em `confirmacoes-textos.ts`).

**Front (pasta própria):**
- `src/components/dashboard/relatorio/RelatoriosTab.tsx` — visões Montar | Salvos.
- `.../BarraPeriodoFiltros.tsx`, `.../EixosEditor.tsx`, `.../MedidasEditor.tsx`, `.../GraficoSeletor.tsx`.
- `.../ResultadoArvore.tsx`, `.../ResultadoGrafico.tsx`, `.../ResultadoKpis.tsx`.
- `.../SalvarRelatorioDialog.tsx`, `.../ListaSalvos.tsx`, `.../AvisoRetencao.tsx`.
- Edição: `src/routes/_authenticated/dashboard.tsx` (entrada em DASH_TABS + anyOf), `src/lib/dashboard-abas.ts` (DASH_ABA_MODULOS), `src/lib/permissions-catalog.ts` (chave `dashboard_relatorios`), `src/lib/confirmacoes-textos.ts` (texto), Manual em `src/lib/manual/conteudo/`.

**Testes:**
- `tests/integration/relatorio-motor.test.ts`, `tests/integration/relatorios-salvos.test.ts` (cópia local, txn revertida).
- `tests/unit/relatorio-catalogo-antidrift.test.ts`, `tests/unit/relatorio-config.test.ts`, `tests/unit/relatorio-arvore.test.ts`, `tests/unit/relatorio-achatar.test.ts`, `tests/unit/relatorio-grafico.test.ts`, `tests/unit/relatorio-fabrica.test.ts`.

## Ordem das tasks (resumo; detalhe abaixo, preenchido após exploração das assinaturas)
1. **Catálogo (TS + SQL) + anti-drift** — a whitelist; base de tudo.
2. **Config + validação (TS/zod) + guarda SQL** — formato do que a RPC recebe.
3. **Motor `relatorio_executar` + `_core`** (banco) — base/expansão/DISTINCT/ROLLUP/máscara/teto.
4. **`relatorio_opcoes`** (banco) — opções dos filtros.
5. **Lib pura de resultado** (`arvore`/`achatar`/`grafico`) + unit.
6. **Tabela `relatorios_salvos` + 5 RPCs + expurgo + backfill** (banco).
7. **Fábrica (prontos 1–6)** + unit (validam no catálogo).
8. **Aba + permissão + construtor (Montar)** — DASH_TABS/anyOf/catálogo + BarraPeriodoFiltros/Eixos/Medidas/Gráfico/Gerar.
9. **Resultado na tela** — árvore + gráfico + KPIs + avisos.
10. **Imprimir + Baixar** — RelatorioPrint + baixarExport.
11. **Salvos na tela** — lista (fábrica/loja/meus), salvar/abrir/excluir/compartilhar, AvisoRetencao.
12. **Manual + ajustes finais** — seção da aba + revisão whole-branch.

---

> **Fatos de schema confirmados na cópia local (usar EXATO):** `anos(id, tenant_id, ano varchar, created_at)` SEM `ordem`; `meses(id, tenant_id, mes varchar, ordem smallint, created_at)` SEM `ano` → período junta as duas por `make_date(anos.ano::int, meses.ordem::int, 1)` (é o que `_modelo_no_periodo(p_mes_id, p_ano_id, p_inicio, p_fim)` já faz — REUSAR, não reescrever). `cores(id, nome, sigla_sku)` **NÃO tem `cor_base_id`**; só `cores_apelido(id, nome, sigla_sku, cor_base_id)`. **`_cor_rotulo` NÃO existe** → o rótulo de cor no SQL do motor monta-se inline: `coalesce(nullif(ca.nome,''), c.nome, '— (sem cor)')`. `_custo_unitario_modelos_core(_ids uuid[]) → jsonb` = `jsonb_object_agg(id::text → {previsto, real, mao_obra_previsto, mao_obra_real, confirmado})`; wrapper `custo_unitario_modelos(_ids)` devolve `{}` sem `_pode_ver_custos()`. `_dashboard_leadtime_itens_core(p_colecao uuid, p_subcolecao text, p_semana text) → {itens:[{modelo_id, duracoes{planejamento, kanban:<status>, cad_corte, servicos, cq, direcionamento, lancamento, compra}}], slaServico}`. `_cq_liberado(_cad_id)`, `_grupo_eh_acessorio(_grupo_id)`, `_modelo_colecao_rotulo(_tenant, _colecao_id, _colecao)`, `opcoes_colecao_modelos() → {colecoes[], subcolecoes[]}`. Teste de integração: `tests/integration/db.ts` exporta `hasDb`, `withTx(fn)` (BEGIN…ROLLBACK), `comoUsuario(c, userId)`, `um(c, sql, params)`, `TENANT_TESTE`, `USER_TESTE`; `describe.skipIf(!hasDb)`.

### Task 1: Catálogo do relatório (TS + SQL) + anti-drift

O catálogo é a WHITELIST: toda chave que o cliente pode mandar (dimensão/medida/filtro) existe aqui, com o fragmento SQL fixo que a monta. É a peça de segurança central — nenhuma string do cliente vira SQL; só a CHAVE seleciona um fragmento do catálogo.

**Files:**
- Create: `src/lib/relatorio/catalogo.ts`
- Create: `supabase/migrations/20261125100000_relatorio_personalizavel.sql` (começa aqui com só `_relatorio_catalogo()`; Tasks 3-4 acrescentam o motor na MESMA migration)
- Test: `tests/unit/relatorio-catalogo-antidrift.test.ts`, `tests/integration/relatorio-catalogo.test.ts`

**Interfaces:**
- Produz (TS): `export type DimKey = "grupo"|"categoria"|"subcategoria1"|"subcategoria2"|"linha"|"colecao"|"subcolecao"|"semana"|"mes"|"ano"|"estilista"|"modelista"|"origem"|"etapa_kanban"|"etapa_planejamento"|"lancado"|"mes_lancamento"|"tamanho_tipo"|"versao"|"tecido_principal"|"tecido_qualquer"|"categoria_tecido"|"subcategoria_tecido"|"fornecedor_tecido"|"aviamento"|"categoria_aviamento"|"material_aviamento"|"cor_aviamento"|"insumo"|"tipo_insumo"|"cor"|"cor_base"|"cor_apelido"|"loja_direcionamento";` · `export type MedidaKey = "n_produtos"|"n_familias"|"pecas_planejadas"|"pecas_reais"|"pecas_direcionadas"|"n_cores_medio"|"n_versoes_medio"|"consumo_tecido_previsto_m"|"custo_previsto_medio"|"custo_real_medio"|"custo_previsto_total"|"custo_real_total"|"desvio_custo"|"custo_tecido_medio"|"custo_aviamento_medio"|"custo_mo_medio"|"preco_varejo_medio"|"preco_atacado_medio"|"preco_sobre_custo"|"leadtime_planejamento_dias"|"leadtime_kanban_dias"|"leadtime_cad_corte_dias"|"leadtime_servicos_dias"|"leadtime_cq_dias"|"leadtime_direcionamento_dias"|"leadtime_lancamento_dias"|"leadtime_compra_dias"|"leadtime_total_dias"|"pct_reprovados"|"pct_lancados";`
- Produz (TS): `export type Dimensao = { key: DimKey; rotulo: string; tipo: "produto"|"material"|"cor"|"tempo"|"processo"; card: 1|2 };` (`card:2` = 1:N) · `export type Medida = { key: MedidaKey; rotulo: string; gate: "nenhum"|"custo"|"preco_varejo"|"preco_atacado"|"preco_ambos" };` · `export const DIMENSOES: Dimensao[]`, `export const MEDIDAS: Medida[]`, `export const DIM_BY_KEY`, `export const MEDIDA_BY_KEY`.
- Produz (SQL): `_relatorio_catalogo() → jsonb` = `{dimensoes:[{key,rotulo,tipo,card}], medidas:[{key,rotulo,gate}], filtros:[...]}`. É a fonte que o anti-drift compara com o TS. NÃO contém os fragmentos SQL de join (esses ficam embutidos no `_core`, Task 3; o catálogo público lista só chave/rótulo/tipo/gate).

- [ ] **Step 1: escrever o teste de anti-drift (falha)** — `tests/unit/relatorio-catalogo-antidrift.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { DIMENSOES, MEDIDAS } from "@/lib/relatorio/catalogo";
describe("catálogo do relatório", () => {
  it("toda dimensão 1:N (card=2) é de material/cor/processo, nunca produto 1:1", () => {
    for (const d of DIMENSOES) if (d.card === 2) expect(["material","cor","processo"]).toContain(d.tipo);
  });
  it("não há chaves duplicadas", () => {
    expect(new Set(DIMENSOES.map(d=>d.key)).size).toBe(DIMENSOES.length);
    expect(new Set(MEDIDAS.map(m=>m.key)).size).toBe(MEDIDAS.length);
  });
  it("medidas de custo têm gate 'custo'; de preço têm gate de preço", () => {
    expect(MEDIDAS.find(m=>m.key==="custo_previsto_medio")!.gate).toBe("custo");
    expect(MEDIDAS.find(m=>m.key==="preco_varejo_medio")!.gate).toBe("preco_varejo");
  });
});
```
- [ ] **Step 2: rodar — FALHA** (`npx vitest run tests/unit/relatorio-catalogo-antidrift.test.ts`): módulo não existe.
- [ ] **Step 3: escrever `src/lib/relatorio/catalogo.ts`** com as constantes `DIMENSOES`/`MEDIDAS` conforme a §4 da spec (rótulos PT exatos; `card:2` para `tecido_qualquer, aviamento, categoria_aviamento, material_aviamento, cor_aviamento, insumo, tipo_insumo, cor, cor_base, cor_apelido, loja_direcionamento`; o resto `card:1`). Gates: `custo` em `custo_*`/`desvio_custo`; `preco_varejo` em `preco_varejo_medio`; `preco_atacado` em `preco_atacado_medio`; `preco_ambos` em `preco_sobre_custo`; `nenhum` nos demais.
- [ ] **Step 4: rodar — PASSA.**
- [ ] **Step 5: migration — cabeçalho + `_relatorio_catalogo()`** em `20261125100000_relatorio_personalizavel.sql` (cabeçalho-comentário no estilo de `20261122100000`: o que faz, segurança, trava só-catálogo, volta, "banco ANTES do site", "aplicar fora de txn de teste"; `BEGIN; SET LOCAL lock_timeout='1500ms';`). Função:
```sql
CREATE OR REPLACE FUNCTION public._relatorio_catalogo() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'dimensoes', $dims$[ {"key":"grupo","rotulo":"Grupo","tipo":"produto","card":1}, … ]$dims$::jsonb,
    'medidas',   $meds$[ {"key":"n_produtos","rotulo":"Nº de produtos","gate":"nenhum"}, … ]$meds$::jsonb,
    'filtros',   $fils$[ "periodo","colecoes","subcolecoes","origens","linhas","grupos","categorias","estilistas","etapas","lancado","incluir_reprovados","versoes" ]$fils$::jsonb);
$$;
REVOKE EXECUTE ON FUNCTION public._relatorio_catalogo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_catalogo() TO service_role;
```
(enumerar TODAS as dimensões/medidas do TS, mesma ordem e chaves). NÃO fechar `COMMIT;` ainda — Tasks 3-4 continuam o arquivo. Se preferir, feche `COMMIT;` e reabra `BEGIN;` no topo de cada task; o importante é o arquivo final ser um único `psql -f`.
- [ ] **Step 6: teste de integração do catálogo** — `tests/integration/relatorio-catalogo.test.ts`: aplica a migration NÃO (ela é aplicada manualmente na cópia antes; ver nota de harness). Com a função viva, confere `_relatorio_catalogo()->'dimensoes'` tem o MESMO conjunto de chaves que `DIMENSOES` do TS (lê o TS importando `catalogo.ts`). Rodar como postgres (a função tem EXECUTE revogado):
```ts
import { DIMENSOES, MEDIDAS } from "@/lib/relatorio/catalogo";
it("catálogo SQL == TS", async () => { await withTx(async (c) => {
  const cat = (await um(c, "select public._relatorio_catalogo() j")).j;
  const sqlDims = new Set(cat.dimensoes.map((d:any)=>d.key));
  expect(sqlDims).toEqual(new Set(DIMENSOES.map(d=>d.key)));
  const sqlMeds = new Set(cat.medidas.map((m:any)=>m.key));
  expect(sqlMeds).toEqual(new Set(MEDIDAS.map(m=>m.key)));
}); });
```
- [ ] **Step 7: commit** `git add src/lib/relatorio/catalogo.ts tests/unit/relatorio-catalogo-antidrift.test.ts tests/integration/relatorio-catalogo.test.ts supabase/migrations/20261125100000_relatorio_personalizavel.sql` → `feat(relatorio): catálogo de dimensões/medidas (TS + SQL) + anti-drift`.

### Task 2: Config + validação (TS/zod)

**Files:** Create `src/lib/relatorio/config.ts`; Test `tests/unit/relatorio-config.test.ts`.

**Interfaces:**
- Consome: `DimKey`, `MedidaKey`, `DIM_BY_KEY`, `MEDIDA_BY_KEY` (Task 1).
- Produz: `export type ConfigRelatorio = { v: 1; eixos: DimKey[]; medidas: MedidaKey[]; filtros: Filtros; periodo: Periodo; grafico: Grafico; opcoes: Opcoes };` onde `Filtros = { colecoes?: string[]; subcolecoes?: string[]; origens?: string[]; linhas?: string[]; grupos?: string[]; categorias?: string[]; estilistas?: string[]; etapas?: string[]; lancado?: "sim"|"nao"|"todos"; incluir_reprovados?: boolean; versoes?: "todas"|"ultima" }`, `Periodo = { base: "mes_ano_card"|"data_lancamento"|"created_at"; de?: string; ate?: string }`, `Grafico = { tipo: "barras"|"barras_empilhadas"|"barras_horizontais"|"pizza"|"rosca"|"linha"|"tabela"; medida?: MedidaKey; top?: number }`, `Opcoes = { ordenar_por?: MedidaKey; desc?: boolean; subtotais?: boolean }`. · `export const CONFIG_PADRAO: ConfigRelatorio` (eixos `["categoria"]`, medidas `["n_produtos"]`, periodo `{base:"mes_ano_card"}`, grafico `{tipo:"barras"}`, opcoes `{subtotais:true, desc:true}`). · `export function validarConfig(raw: unknown): { ok: true; config: ConfigRelatorio } | { ok: false; erro: string }` (zod; eixos 1..5 chaves válidas e distintas; medidas ≥1 válidas; `linha` só com eixo de tempo). · `export const MAX_EIXOS = 5`.

- [ ] **Step 1: teste (falha)** — `tests/unit/relatorio-config.test.ts`:
```ts
import { validarConfig, CONFIG_PADRAO, MAX_EIXOS } from "@/lib/relatorio/config";
it("aceita a config padrão", () => { const r = validarConfig(CONFIG_PADRAO); expect(r.ok).toBe(true); });
it("recusa eixo desconhecido", () => { const r = validarConfig({ ...CONFIG_PADRAO, eixos: ["xyz"] }); expect(r.ok).toBe(false); });
it("recusa mais de 5 eixos", () => { const r = validarConfig({ ...CONFIG_PADRAO, eixos: Array(MAX_EIXOS+1).fill(0).map((_,i)=>["grupo","categoria","linha","colecao","origem","versao"][i]) }); expect(r.ok).toBe(false); });
it("recusa eixos duplicados", () => { const r = validarConfig({ ...CONFIG_PADRAO, eixos: ["categoria","categoria"] }); expect(r.ok).toBe(false); });
it("recusa sem medida", () => { const r = validarConfig({ ...CONFIG_PADRAO, medidas: [] }); expect(r.ok).toBe(false); });
it("gráfico linha exige eixo de tempo", () => { const r = validarConfig({ ...CONFIG_PADRAO, eixos:["categoria"], grafico:{tipo:"linha"} }); expect(r.ok).toBe(false); });
```
- [ ] **Step 2: rodar — FALHA.**
- [ ] **Step 3: implementar `config.ts`** com zod (`z.object`, `.refine` para distintos/≤5/tempo; chaves validadas contra `DIM_BY_KEY`/`MEDIDA_BY_KEY`). Eixos de tempo = `["mes","ano","mes_lancamento","semana"]`.
- [ ] **Step 4: rodar — PASSA.**
- [ ] **Step 5: commit** `feat(relatorio): config + validação (zod)`.

### Task 3: Motor `relatorio_executar` + `_core` (banco)

O coração. Monta SQL dinâmico por whitelist, nunca com texto do cliente. Continua a migration `20261125100000`.

**Files:** Modify `supabase/migrations/20261125100000_relatorio_personalizavel.sql`; Create `supabase/rollback/20261125100000_relatorio_personalizavel_down.sql`; Test `tests/integration/relatorio-motor.test.ts`.

**Interfaces:**
- Consome (SQL helpers, assinaturas confirmadas): `_modelo_colecao_rotulo`, `_modelo_no_periodo`, `_custo_unitario_modelos_core(uuid[])`, `_dashboard_leadtime_itens_core(uuid,text,text)`, `_cq_liberado(uuid)`, `_pode_ver_custos()`, `user_can_view(text)`, `_exige_modulos(variadic)`, `get_user_tenant_id()`.
- Produz: `relatorio_executar(_config jsonb) → jsonb` = `{colunas:[{key,rotulo,tipo}], linhas:[{nivel int, chaves:[text…], rotulos:[text…], m:{<medida>:num|null}}], total_base int, truncado bool, avisos:[text], gerado_em timestamptz}`.

- [ ] **Step 1: teste de integração (falha)** — `tests/integration/relatorio-motor.test.ts` cobrindo o Review Focus. Usa a Loja Teste; semeia 1 modelo interno com 3 aviamentos e grade, dentro da txn (revertida). Ex. do caso anti-inflar:
```ts
import { hasDb, withTx, comoUsuario, um, TENANT_TESTE, USER_TESTE } from "./db";
describe.skipIf(!hasDb)("motor de relatório", () => {
  it("produto com 3 aviamentos conta 1 em n_produtos", async () => { await withTx(async (c) => {
    await comoUsuario(c);
    // semear: 1 modelo + 3 modelo_aviamentos (helper local semearModeloComAviamentos)
    const cfg = { v:1, eixos:["aviamento"], medidas:["n_produtos"], filtros:{incluir_reprovados:false}, periodo:{base:"mes_ano_card"}, grafico:{tipo:"barras"}, opcoes:{subtotais:false} };
    const r = (await um(c, "select public.relatorio_executar($1) j", [JSON.stringify(cfg)])).j;
    const soma = r.linhas.filter((l:any)=>l.nivel===0).reduce((s:number,l:any)=>s+l.m.n_produtos,0);
    // 3 linhas (uma por aviamento), cada uma n_produtos=1 — o MESMO modelo não vira 3 no total distinto quando o eixo é removido
    const total = (await um(c, "select public.relatorio_executar($1) j", [JSON.stringify({...cfg, eixos:[]})])).j;
    expect(total.linhas[0].m.n_produtos).toBe(1);
  }); });
});
```
Casos adicionais (cada um um `it`): custo `null`+aviso para usuário COMUM sem permissão (vs admin vê número); chave inválida → P0001 `relatorio_config_invalida`; >5 eixos → P0001; reprovado fora por padrão / dentro com flag; `versoes:"ultima"`; ROLLUP subtotais somam os filhos; teto 2000 → `truncado:true`; revenda sem tecido → rótulo "— (sem tecido)".
- [ ] **Step 2: rodar — FALHA.**
- [ ] **Step 3: implementar `_relatorio_executar_core(_tenant uuid, _cfg jsonb) → jsonb`** (plpgsql, DEFINER, STABLE, `SET search_path=public`, `SET LOCAL statement_timeout='8s'`). Lógica (ver spec §7.1): valida cada chave de `_cfg` contra `_relatorio_catalogo()` (chave fora → `RAISE 'relatorio_config_invalida: %' USING ERRCODE='P0001'`); monta `v_sql` com `format()` a partir de um mapa plpgsql `dim → {join, expr_chave, expr_rotulo}` (literais no corpo da função, NUNCA de `_cfg`); CTE `base` (modelos da loja + filtros + `_modelo_no_periodo` ou coluna + reprovado por predicado canônico + `versoes` + medidas por modelo: grade Σ, real via `cad_grades`+`_cq_liberado`, custo via `_custo_unitario_modelos_core(array_agg(id))` quando `_pode_ver_custos()`, preços quando `user_can_view('criacao_planejamento:preco_venda'|':preco_atacado')`, leadtime via `_dashboard_leadtime_itens_core`); CTE `exp` (LEFT JOIN LATERAL dos eixos 1:N); CTE `dist` (DISTINCT chaves+modelo_id+medidas-por-modelo); `agg` (`GROUP BY ROLLUP` quando `opcoes.subtotais`, `GROUPING()`→`nivel`; `COUNT(DISTINCT modelo_id)`, `SUM`/`AVG`); ordenar; `LIMIT 2001` → `truncado`. Medida gated sem permissão sai `null` + append em `avisos`. REVOKE dos 3.
- [ ] **Step 4: implementar o wrapper** `relatorio_executar(_config jsonb) → jsonb` (DEFINER): `IF auth.uid() IS NULL THEN RAISE '42501 relatorio_nao_autenticado'…; PERFORM _exige_modulos('dashboard'); IF NOT user_can_view('dashboard_relatorios') THEN RAISE 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE='42501'; END IF; RETURN _relatorio_executar_core(get_user_tenant_id(), _config);`. GRANT authenticated; REVOKE anon. Guarda de sobrecarga + dependências + pós-condição de ACL. Fechar `COMMIT;`.
- [ ] **Step 5: rollback** `…_down.sql`: `DROP FUNCTION IF EXISTS public.relatorio_executar(jsonb); DROP FUNCTION … _relatorio_executar_core(uuid,jsonb); DROP FUNCTION … _relatorio_catalogo();` (+ a de opções da Task 4, LIFO).
- [ ] **Step 6: aplicar na cópia** (`export DATABASE_URL=…54422; psql -v ON_ERROR_STOP=1 -f`) e rodar `tests/integration/relatorio-motor.test.ts` — PASSA.
- [ ] **Step 7: commit** `feat(relatorio): motor relatorio_executar (ROLLUP catalogado, máscara de custo, teto)`.

### Task 4: `relatorio_opcoes` (banco)

**Files:** Modify `20261125100000_relatorio_personalizavel.sql` (acrescentar antes do COMMIT) + o `_down`; Test `tests/integration/relatorio-opcoes.test.ts`.

**Interfaces:** Produz `relatorio_opcoes() → jsonb` = `{colecoes:[{id,nome}], subcolecoes:[{id,nome}], linhas:[{id,nome}], grupos:[{id,nome}], categorias:[{id,nome}], estilistas:[{id,nome}], etapas:[{id,nome}], origens:[{id,nome}]}` (formato `FilterOption`). Reusa `opcoes_colecao_modelos()` para coleções/subcoleções; as demais = `SELECT id, nome` dos cadastros da loja; etapas = colunas de `tenant_config.status_kanban`.

- [ ] **Step 1: teste (falha)** — confere que `relatorio_opcoes()` devolve as 8 listas e que cada item tem `{id,nome}`.
- [ ] **Step 2: FALHA.**
- [ ] **Step 3: implementar `_relatorio_opcoes_core(_tenant)` + wrapper `relatorio_opcoes()`** (mesmo portão do motor; `_core` REVOKE dos 3).
- [ ] **Step 4: aplicar na cópia + rodar — PASSA.**
- [ ] **Step 5: commit** `feat(relatorio): relatorio_opcoes (opções dos filtros da loja)`.

### Task 5: Lib pura de resultado (árvore / achatar / gráfico)

Transforma o retorno da RPC em árvore, matriz (CSV/print) e série (recharts). Pura, testável sem React.

**Files:** Create `src/lib/relatorio/arvore.ts`, `src/lib/relatorio/achatar.ts`, `src/lib/relatorio/grafico.ts`; Test `tests/unit/relatorio-arvore.test.ts`, `relatorio-achatar.test.ts`, `relatorio-grafico.test.ts`.

**Interfaces:**
- Consome: o retorno do motor (Task 3): `{colunas, linhas:[{nivel, chaves, rotulos, m}], total_base, truncado, avisos}`; `MedidaKey` (Task 1).
- Produz: `export type LinhaResultado = { nivel: number; chaves: string[]; rotulos: string[]; m: Record<string, number|null> };` · `export type NoArvore = { rotulo: string; chave: string; nivel: number; m: Record<string, number|null>; pctDoPai: Record<string, number|null>; filhos: NoArvore[] };` · `export function montarArvore(linhas: LinhaResultado[]): NoArvore[]` (usa `nivel`/`GROUPING`: nível 0 = folhas mais fundas, o maior nível = total geral; reconstrói a hierarquia pelos prefixos de `chaves`; `pctDoPai` = m ÷ m do pai por medida). · `export function achatarArvore(nos: NoArvore[], medidas: MedidaKey[]): Record<string,unknown>[]` (1 linha por nó, colunas = eixos + medidas; indentação por `nivel`). · `export function serieGrafico(nos: NoArvore[], medida: MedidaKey, top?: number): { nome: string; valor: number }[]` (só o 1º nível; ordena desc; junta o resto em "Outros" após `top`).

- [ ] **Step 1: testes (falham)** — `relatorio-arvore.test.ts`:
```ts
import { montarArvore } from "@/lib/relatorio/arvore";
it("reconstrói a árvore e calcula % do pai", () => {
  const linhas = [
    { nivel:0, chaves:["Vestido","Azul"], rotulos:["Vestido","Azul"], m:{ n:3 } },
    { nivel:0, chaves:["Vestido","Rosa"], rotulos:["Vestido","Rosa"], m:{ n:1 } },
    { nivel:1, chaves:["Vestido"], rotulos:["Vestido"], m:{ n:4 } },      // subtotal ROLLUP
    { nivel:2, chaves:[], rotulos:[], m:{ n:4 } },                         // total geral
  ];
  const arv = montarArvore(linhas);
  expect(arv[0].rotulo).toBe("Vestido");
  expect(arv[0].m.n).toBe(4);
  expect(arv[0].filhos.map(f=>f.rotulo)).toEqual(["Azul","Rosa"]);
  expect(arv[0].filhos[0].pctDoPai.n).toBeCloseTo(0.75);
});
```
`relatorio-grafico.test.ts`: `serieGrafico` com `top:2` sobre 4 itens → 2 + "Outros" somando o resto. `relatorio-achatar.test.ts`: achatar devolve 1 linha por nó com as colunas certas.
- [ ] **Step 2: rodar — FALHA.**
- [ ] **Step 3: implementar os 3 arquivos.**
- [ ] **Step 4: rodar — PASSA.**
- [ ] **Step 5: commit** `feat(relatorio): lib pura de resultado (árvore/achatar/gráfico)`.

### Task 6: Tabela `relatorios_salvos` + 5 RPCs + expurgo + backfill (banco)

**Files:** Create `supabase/migrations/20261125110000_relatorios_salvos.sql`, `supabase/rollback/20261125110000_relatorios_salvos_down.sql` e `…_down_drop.sql` (DROP TABLE separado); Test `tests/integration/relatorios-salvos.test.ts`.

**Interfaces:**
- Consome: `user_can_view('dashboard_relatorios')`, `_exige_modulos('dashboard')`, `get_user_tenant_id()`, `validarConfig` (a validação forte é no TS; a RPC só confere chaves contra `_relatorio_catalogo()`).
- Produz: `relatorios_listar() → {apagados int, meus:[{id,nome,descricao,config,compartilhado,aberto_em}], da_loja:[…]}` · `relatorio_salvar(_id uuid, _nome text, _descricao text, _config jsonb, _compartilhado bool) → uuid` · `relatorio_abrir(_id uuid) → {id,nome,descricao,config,compartilhado,dono bool}` · `relatorio_excluir(_id uuid) → void` · `relatorio_compartilhar(_id uuid, _compartilhado bool) → void`.

- [ ] **Step 1: teste (falha)** — `tests/integration/relatorios-salvos.test.ts` (Review Focus do expurgo): salvar, abrir (renova `aberto_em`), listar, excluir; um relatório com `aberto_em` de 7 meses atrás some na listagem e volta em `apagados`; relatório de OUTRA loja nunca aparece nem é apagado; privado de outro usuário não aparece; compartilhado aparece para a loja; excluir compartilhado: dono OU admin; teto 50.
- [ ] **Step 2: FALHA.**
- [ ] **Step 3: migration** — tabela (spec §7.2: `id, tenant_id, user_id → users ON DELETE CASCADE, nome varchar(80), descricao text, config jsonb, compartilhado bool default false, created_at, updated_at, aberto_em timestamptz default now()`; índices `(tenant_id, aberto_em)`, `(tenant_id, user_id)`; `set_tenant_id_trg`; `REVOKE ALL FROM PUBLIC, anon, authenticated`; `GRANT ALL TO service_role`; RLS + policy SELECT `tenant = get_user_tenant_id() AND (user_id = auth.uid() OR compartilhado)`). `CREATE POLICY` → **horário calmo** (hook supautils prende auth/storage). As 5 RPCs wrapper+`_core` (REVOKE dos 3); `relatorios_listar` faz o `DELETE … aberto_em < now()-interval '6 months'` limitado a 500 com `GET DIAGNOSTICS v_apagados = ROW_COUNT`; `relatorio_salvar` confere chaves de `_config` no catálogo + teto 50 (`P0001 relatorios_limite`); `relatorio_excluir`/`_compartilhar` conferem dono/admin (`is_tenant_admin()`); mensagens ASCII.
- [ ] **Step 4: backfill de permissão** (mesma migration, molde `20261210100000:69-82`): quem tem ver em qualquer `dashboard_*` ganha `dashboard_relatorios` ver (users + papéis, `ON CONFLICT DO NOTHING`).
- [ ] **Step 5: rollback** `_down` (DROP das 5 RPCs; mantém a tabela) + `_down_drop` separado (`DROP TABLE relatorios_salvos` só com `SET LOCAL app.confirmo_drop_relatorios='sim'`).
- [ ] **Step 6: aplicar na cópia + rodar — PASSA.**
- [ ] **Step 7: commit** `feat(relatorio): relatorios_salvos + RPCs (expurgo 6m, privado/loja, backfill permissão)`.

### Task 7: Prontos de fábrica (grupos 1–6)

**Files:** Create `src/lib/relatorio/fabrica.ts`; Test `tests/unit/relatorio-fabrica.test.ts`.

**Interfaces:** Consome `ConfigRelatorio`, `validarConfig` (Task 2). Produz `export type ProntoFabrica = { id: string; grupo: string; nome: string; descricao: string; config: ConfigRelatorio };` · `export const PRONTOS_FABRICA: ProntoFabrica[]` (os ~30 da spec §6, grupos 1–6).

- [ ] **Step 1: teste (falha)** — `relatorio-fabrica.test.ts`:
```ts
import { PRONTOS_FABRICA } from "@/lib/relatorio/fabrica";
import { validarConfig } from "@/lib/relatorio/config";
it("todo pronto de fábrica tem config válida", () => {
  for (const p of PRONTOS_FABRICA) { const r = validarConfig(p.config); expect(r.ok, p.id).toBe(true); }
});
it("ids únicos e grupos 1–6", () => {
  expect(new Set(PRONTOS_FABRICA.map(p=>p.id)).size).toBe(PRONTOS_FABRICA.length);
  expect(new Set(PRONTOS_FABRICA.map(p=>p.grupo))).toEqual(new Set(["Mix","Material","Cor","Custo e preço","Processo e lead time","Produção"]));
});
it("os de reprovação ligam incluir_reprovados", () => {
  const rep = PRONTOS_FABRICA.find(p=>p.id==="reprovacao_por_categoria")!;
  expect(rep.config.filtros.incluir_reprovados).toBe(true);
});
```
- [ ] **Step 2: FALHA.**
- [ ] **Step 3: implementar `fabrica.ts`** com as configs nomeadas (spec §6, grupos 1–6; cada uma usa só chaves do catálogo).
- [ ] **Step 4: rodar — PASSA** (este teste é a trava de que todo pronto é executável).
- [ ] **Step 5: commit** `feat(relatorio): prontos de fábrica grupos 1–6`.

### Task 8: Aba + permissão + construtor (Montar)

**Files:** Modify `src/routes/_authenticated/dashboard.tsx` (DASH_TABS + anyOf), `src/lib/permissions-catalog.ts` (chave), `src/lib/dashboard-abas.ts` (DASH_ABA_MODULOS); Create `src/components/dashboard/relatorio/RelatoriosTab.tsx`, `BarraPeriodoFiltros.tsx`, `EixosEditor.tsx`, `MedidasEditor.tsx`, `GraficoSeletor.tsx`.

**Interfaces:** Consome `catalogo.ts`, `config.ts`, `relatorio_opcoes` (via `supabase.rpc`). Produz `RelatoriosTab` (default-exportless; referenciado em DASH_TABS como `Comp`). O construtor mantém um `ConfigRelatorio` em estado e um `useMutation` que chama `relatorio_executar`.

- [ ] **Step 1: adicionar a chave de permissão** em `permissions-catalog.ts` bloco `dashboard.pages`, junto das 5 abas: `{ key: "dashboard_relatorios", label: "Relatórios" }`.
- [ ] **Step 2: adicionar a aba** em `dashboard.tsx` `DASH_TABS`: `{ value: "relatorios", label: "Relatórios", Comp: RelatoriosTab } as const` (import no topo) e somar `"dashboard_relatorios"` ao `anyOf` da rota (linha 54). Opcional: entrada em `DASH_ABA_MODULOS` = `{ algum: ["criacao"] }`.
- [ ] **Step 3: `RelatoriosTab.tsx`** — shell com `useIsMobile()`; visões "Montar" | "Salvos" via Tabs (desktop) / `SegmentedTabs` (mobile). Toolbar desktop abre com `<DashTabsList/>` pattern. Estado `config` (inicia em `CONFIG_PADRAO`), `resultado`, `useMutation` que faz `supabase.rpc("relatorio_executar", { _config: config })`.
- [ ] **Step 4: `BarraPeriodoFiltros.tsx`** — `PeriodoPicker` (base via `<Select>`: mês/ano do card | data de lançamento | criação) + filtros `FilterButton`/`MobileFilterBar` com `FilterConfig[]` montados de `relatorio_opcoes()` (coleções/linhas/grupos/categorias/estilistas/etapas multi; origens multi; `lancado` single; `incluir_reprovados` checkbox; `versoes` single). Persistir via `useFilterState("relatorio", key, [])`.
- [ ] **Step 5: `EixosEditor.tsx`** — lista ordenável (até `MAX_EIXOS`) agrupada por `tipo` (Produto/Material/Cor/Tempo/Processo); chips removíveis; adicionar por dropdown das dimensões do catálogo ainda não escolhidas.
- [ ] **Step 6: `MedidasEditor.tsx`** — checkboxes agrupados; medida com `gate` que o usuário não tem aparece desabilitada com motivo (lê `canView` das chaves de custo/preço; espelha `_pode_ver_custos` no TS — reusar `CHAVES_VER_CUSTOS` de `src/lib/mao-obra.ts` se existir, senão o OR das 5 chaves).
- [ ] **Step 7: `GraficoSeletor.tsx`** — tipo (`Select`), medida (das escolhidas), top N; "linha" só habilita com eixo de tempo.
- [ ] **Step 8: build + tsc** (`npm run build` + `npx tsc --noEmit | grep TS2304`) — sem erro. Smoke manual na prévia depois.
- [ ] **Step 9: commit** `feat(relatorio): aba Relatórios + permissão + construtor (período/filtros/eixos/medidas/gráfico)`.

### Task 9: Resultado na tela (árvore + gráfico + KPIs)

**Files:** Create `src/components/dashboard/relatorio/ResultadoArvore.tsx`, `ResultadoGrafico.tsx`, `ResultadoKpis.tsx`; Modify `RelatoriosTab.tsx` (render do resultado + avisos).

**Interfaces:** Consome o retorno do motor + `montarArvore`/`serieGrafico` (Task 5) + `chart-colors`. Produz os 3 componentes.

- [ ] **Step 1: `ResultadoArvore.tsx`** — tabela em árvore expansível (colunas = eixos + medidas; linhas de `montarArvore`; recolher/expandir por nó; subtotais em negrito; % do pai ao lado da medida; ordenação por coluna). `font-variant-numeric: tabular-nums` nas medidas.
- [ ] **Step 2: `ResultadoGrafico.tsx`** — `ResponsiveContainer` + `BarChart`/`Bar` (ou Pie conforme `grafico.tipo`), dados de `serieGrafico`, cores `CHART_CATEGORICAL`/`CHART_SERIE`. Empilhado = 2º eixo. "linha" = `LineChart`.
- [ ] **Step 3: `ResultadoKpis.tsx`** — KPIs do total geral (nível máximo da árvore) por medida, usando o widget `Kpi` (extrair de `dashboard.tsx` para `relatorio/` ou um KPI local simples).
- [ ] **Step 4: render + avisos** em `RelatoriosTab`: mostra `truncado` ("mostrando as primeiras 2.000 linhas") e `avisos` (ex. "Sem permissão para ver custo") em banner âmbar §E.
- [ ] **Step 5: build + tsc — sem erro.**
- [ ] **Step 6: commit** `feat(relatorio): resultado na tela (árvore + gráfico + KPIs + avisos)`.

### Task 10: Imprimir + Baixar

**Files:** Modify `RelatoriosTab.tsx`; Create helper se preciso em `src/lib/relatorio/achatar.ts` (já existe) para o CSV.

**Interfaces:** Consome `RelatorioPrint`/`printWithImages`/`PBar`, `baixarExport`/`montarMatriz`, `achatarArvore`.

- [ ] **Step 1: Imprimir** — montar `<RelatorioPrint titulo={nome||"Relatório"} subtitulo={resumoFiltros} dataStr={new Date().toLocaleDateString("pt-BR")} kpis={...} secoes={[{ titulo:"Resultado", colunas, linhas: achatarArvore(...), grafico: <PBar .../> }]}/>` montado SEMPRE no DOM (invisível) + botão "Imprimir" `onClick={() => printWithImages()}` (só desktop, `hidden md:inline-flex`).
- [ ] **Step 2: Baixar** — botão que chama `baixarExport({ colunas, niveis: { "1": achatarArvore(...) } }, ["1"], nomeBase, { rotulos, nomeAba:{"1":"Relatório"}, keysValidas })`. Com subtotais, 2 níveis ("Resumo"/"Detalhe") → XLSX.
- [ ] **Step 3: build + tsc — sem erro.**
- [ ] **Step 4: commit** `feat(relatorio): imprimir (RelatorioPrint) e baixar (CSV/XLSX)`.

### Task 11: Salvos na tela

**Files:** Create `src/components/dashboard/relatorio/ListaSalvos.tsx`, `SalvarRelatorioDialog.tsx`, `AvisoRetencao.tsx`; Modify `RelatoriosTab.tsx`, `src/lib/confirmacoes-textos.ts` (texto novo).

**Interfaces:** Consome as 5 RPCs (Task 6), `PRONTOS_FABRICA` (Task 7), `useConfirmacao`/`ConfirmarAcaoDialog`, `textoExcluirRelatorio`.

- [ ] **Step 1: texto de confirmação** — em `confirmacoes-textos.ts`, `export function textoExcluirRelatorio(nome: string): TextoConfirmacao` (molde `textoExcluirOc`; `titulo: \`Excluir o relatório ${aspas(nome)}?\``, `descricao:"Esta ação não pode ser desfeita."`, `confirmar:"Excluir"`, `cancelar: CANCELAR`, `destrutivo:true`) + teste verbatim em `tests/unit/confirmacoes-textos` (o arquivo já tem testes; adicionar um caso).
- [ ] **Step 2: `SalvarRelatorioDialog.tsx`** — Dialog (criar/editar; regra editar=Sheet/novo=Dialog → aqui é "salvar", Dialog): nome, descrição, radio Privado/Da loja; chama `relatorio_salvar`.
- [ ] **Step 3: `ListaSalvos.tsx`** — 3 blocos: Prontos de fábrica (Abrir / Salvar cópia), Da loja, Meus (Abrir, Renomear, Privado↔Loja via `relatorio_compartilhar`, Excluir via `useConfirmacao`+`textoExcluirRelatorio`). Busca por nome. Query `relatorios_listar`. Abrir = `relatorio_abrir` → carrega a config no construtor e muda para a visão "Montar".
- [ ] **Step 4: `AvisoRetencao.tsx`** — faixa neutra fixa "Relatórios sem uso há 6 meses são apagados automaticamente." + faixa âmbar §E quando `apagados>0`: "N relatório(s) apagado(s) por 6 meses sem abrir."
- [ ] **Step 5: fiação em `RelatoriosTab`** — visão "Salvos" renderiza `ListaSalvos`; botão "Salvar" da visão "Montar" abre `SalvarRelatorioDialog` com a `config` atual.
- [ ] **Step 6: build + tsc + unit do texto — sem erro / PASSA.**
- [ ] **Step 7: commit** `feat(relatorio): salvos (lista fábrica/loja/meus, salvar/abrir/excluir/compartilhar, aviso de retenção)`.

### Task 12: Manual + revisão final

**Files:** Modify `src/lib/manual/conteudo/financeiro-dashboard.ts` (ou o arquivo de conteúdo do Dashboard); Create nada.

- [ ] **Step 1: seção do Manual** — "Relatórios" sob Dashboard: como montar um cruzamento, salvar, prontos de fábrica, expurgo de 6 meses, imprimir/baixar. Seguir o formato guia-de-uso existente.
- [ ] **Step 2: build + tsc + suíte toda** (`npm run build`; `npx tsc --noEmit | grep TS2304`; `npx vitest run tests/unit/relatorio-* tests/integration/relatorio-* --no-file-parallelism` com `DATABASE_URL` local) — tudo verde.
- [ ] **Step 3: commit** `docs(relatorio): seção do Manual + fechamento da 1ª entrega`.
- [ ] **Step 4: revisão whole-branch (Opus)** sobre o diff inteiro (banco = risco real): SQL dinâmico sem injeção (só chaves do catálogo, `format %I`), DISTINCT não infla, máscara de custo/preço, expurgo seguro, multi-tenant, REVOKE dos 3, ASCII. Corrigir achados bloqueantes antes da prévia.

## Self-Review (feita)
1. **Cobertura da spec:** §3 arquitetura → Tasks 1-4; §4 catálogo → Task 1; §5 config → Task 2; §6 prontos → Task 7; §7.1 motor → Task 3; §7.1 opções → Task 4; §7.2 salvos+expurgo+backfill → Task 6; §8 front → Tasks 8-11; §9 segurança → Tasks 3/6 + revisão Task 12; §10 verificação → testes em cada task; §12 1ª entrega → todas. Lib pura de resultado (§8 `src/lib/relatorio/`) → Task 5. SEM lacuna.
2. **Placeholders:** nenhum "TBD"/"etc" sem conteúdo; os enum/código vêm das assinaturas confirmadas.
3. **Consistência de tipos:** `ConfigRelatorio`/`DimKey`/`MedidaKey` definidos na Task 1-2 e consumidos iguais em 5/7/8; retorno do motor (`{colunas, linhas[{nivel,chaves,rotulos,m}], total_base, truncado, avisos}`) idêntico em Task 3 e consumido em Task 5/9/10.
4. **Review Focus:** os 5 riscos têm teste na task dona (inflar→T3; custo→T3; config inválida→T2/T3; expurgo→T6; revenda sem tecido→T3).

## Notas de execução (SDD)
- Banco antes do site; cada migration aplicada na CÓPIA LOCAL (54422) com `DATABASE_URL` exportado; testes de integração em txn revertida.
- Tasks 1→7 (banco+lib) são sequenciais-ish mas de baixo acoplamento; Tasks 8→11 (front) dependem de 1-7 prontas. Reviewer por task; revisão whole-branch no fim (Opus).
- Ao concluir: prévia no 5190 (portão do dono), roteiro de deploy NO PAINEL (banco ANTES do site; CREATE TABLE/POLICY da Task 6 em horário calmo), pós-checagem.

