# Loss na Qtd necessária (aviamento/insumo) + % Loss padrão da loja — Plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** (P1) a "Qtd necessária" de aviamentos e insumos na Explosão e nas fichas passa a `consumo × peças × (1 + loss/100)`, sem mexer no "a separar/a enviar" gravado; (P2) a Config da Loja ganha o "% Loss padrão" e toda linha NOVA de tecido, aviamento e insumo nasce com ele.

**Architecture:** P1 é leitura: uma lib TS pura (`src/lib/loss-qtd.ts`) que delega na conta já existente (`metrosVariante`) e um "fator do par" tirado do BOM, aplicados na Explosão e nas fichas; as colunas gravadas do CAD continuam a base sem loss. O lado SQL da fonte única é a função que já existe, `_plan_tecido_metros_variante(consumo, loss, pecas, 1)`. P2 é uma coluna em `tenant_config` gravada por `salvar_config_loja`, lida por um hook e aplicada só onde a linha é criada (9 pontos no cliente, 2 funções no banco). Duas migrations opcionais dependem do dono (semente da Explosão e reserva de aviamento).

**Tech Stack:** PostgreSQL 15 (cópia local 54422), Supabase, TypeScript/React (Vite), Vitest (unit + integração em `withTx`), geradores de migration fora do git, kit de deploy em bash.

**Spec:** `docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md` (§ citados abaixo). Molde de migration e de harness: `supabase/migrations/20261231370000_loss_tecido_compra.sql`, `tests/integration/loss-helpers.ts`, `tests/integration/loss-tecido.test.ts`. Molde de coluna em `tenant_config`: `supabase/migrations/20261222100000_markup_modo.sql`.

## Decisões do dono que mudam o escopo (perguntar ANTES de começar; uma por vez, pelo painel)
- **D1 — semente do "a separar/a enviar" dos cards novos.** A (recomendado) = nasce igual à necessária com loss → Tasks 5 e 6 entram. B = fica sem loss → Tasks 5 e 6 saem.
- **D2 — reserva de aviamento conta o loss** (recomendado: sim) → Task 11 entra ou sai.
- **D3 — peça teste** (recomendado: fica como está) → nenhuma tarefa. Se o dono quiser, é frente própria (mexe na baixa da mini).
Tasks 0–4, 7–10, 12 e 13 não dependem de decisão.

## Atualização 18/dez 13h10 (coordenador)
- Base da branch = `b24a7a02` (Deploy A2, 63º, NO AR e CONFERIDO pelo dono em 18/dez): a 370000 e a **375000** (`_e1_card_gravar_do_plano` = md5 `90395f38…`; a "% Loss" do tecido mudada no Plan. Tecido acompanha no CAD) estão em produção e na cópia local.
- A Task 0 compara com `b24a7a02`, não com `d2335799`.

## Global Constraints
- **Banco: SÓ a cópia local** `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. NUNCA produção, `/tmp/dburl.txt`, `~/.sistrama/producao-db-url` nem o `.env`. Teste de banco em `withTx` (BEGIN…ROLLBACK). O executor **não aplica migration de vez** na cópia (quem aplica é o coordenador, depois da revisão); nunca `\i` de migration dentro de txn de teste — use o gancho `LOSSG_TXN=1` (Task 7).
- **Não muda** (spec §2 item 14, §4.2): baixa (`baixa_cad`, `fn_estoque_mov_log`), `_custo_linha`, `_salvar_cad_completo_core`, `_salvar_modelo_bom_core`, `_e1_card_gravar_do_plano`, `_salvar_etiquetas_modelo_core`, `_salvar_plan_tecido_core`, os 3 `_receber_*`, `_peca_teste_mini_linhas`, `_estoque_etiqueta_core`, `_estoque_tecido_core`, `_plan_tecido_metros_variante`.
- **Colunas gravadas do CAD nunca recebem loss:** `cad_aviamentos.quantidade_enviar` e `cad_etiquetas.quantidade_planejada` continuam `consumo × peças`. Com D1-A só `quantidade_separar` (aviamento) e `quantidade_enviar` (insumo) nascem com loss.
- **O padrão só entra onde a linha é criada.** Nunca na carga de dados, nunca "0 vira padrão", nunca UPDATE em linha existente, nunca no CAD (`loss_percent_cad`).
- **Migrations:** `20261231400000`, `410000`, `420000` (D1), `430000` (D2) — conferir de novo `ls supabase/migrations | tail` antes de criar (360000/380000 reservadas, 390000 condicional). Cada uma com `_down` em `supabase/rollback/`, guarda ANTES/DEPOIS por `md5(pg_get_functiondef)`, pós-condição, `SET client_encoding='UTF8'`, `SET LOCAL lock_timeout='1500ms'`, `transaction_timeout='30s'`, RAISE 5xx só ASCII. Texto novo de função gerado por troca exata sobre o `pg_get_functiondef` vivo (gerador em `.superpowers/sdd/2026-12-18-loss-geral/mig/`, fora do git; o gerador PARA se o vivo divergir do ANTES).
- **Pino antigo aceita o SUCESSOR, nunca trocar número à mão** (padrão `md5LossSucessor`/`md5UrgdSucessor`).
- **Vitest:** `DATABASE_URL` local fixada; caminho LITERAL do arquivo; integração um arquivo por vez com `--no-file-parallelism`. A suíte unit tem falhas antigas conhecidas (ver `project_faxina_20_testes_baseline`): compare com a baseline da Task 0, não com zero.
- **Antes de cada commit:** `npm run build` e `npx tsc --noEmit` sem erro novo.
- **Git:** branch `loss/planejado-e-padrao` na worktree `.claude/worktrees/loss-geral`; `git add <arquivo novo>` + `git commit --only <arquivos>`; nunca `git add -A`, nunca `git stash`; não tocar outras worktrees nem as portas 5173/5190.
- **Revisão:** banco (Tasks 6, 7, 10, 11) pelo Opus; telas (2–5, 8, 9) pelo Sonnet; final (13) pelo Opus.
- **Idioma:** tela, Manual, comentários e commits em português simples.

## Review Focus (casos que ganham teste na tarefa dona)
1. **[RF-1] Par repetido com loss diferente** (1 grupo de aviamento, 5 pares de insumo na cópia): o total do par é exato. → T1, T2, T3.
2. **[RF-2] BOM ainda carregando ou com erro:** a necessária mostra "—" e o Salvar da Explosão fica travado pelo `falhaCarga`; nunca mostra o número sem loss como se fosse o certo. → T3, T4.
3. **[RF-3] Valor salvo não muda:** linha com `quantidade_separar`/`quantidade_enviar` gravado (inclusive 0) sai da tela e do payload com o MESMO número. → T2, T3, T5.
4. **[RF-4] Vazio × 0 na Config:** vazio grava `null`; 0 grava 0; os dois fazem a linha nascer 0, mas a tela mostra "sem padrão" × "0 %". → T7, T8.
5. **[RF-5] A carga não aplica o padrão:** abrir um card antigo com loss 0 e salvar sem tocar grava 0. → T9.
6. **[RF-6] CAD nasce 0** mesmo com padrão 5 (senão o próximo Salvar do CAD sobrescreve o loss do BOM). → T9.
7. **[RF-7] Cópia mantém a origem:** padrão 7, origem 5 → Replicar, Duplicar e Importar de modelo gravam 5. → T9, T10.
8. **[RF-8] UPDATE cru em `tenant_config.loss_padrao`** com 150 ou −1 é recusado pelo CHECK; `lossInicial` clampa mesmo assim. → T7, T1.

---

### Task 0: Baseline e conferência dos fatos

**Files:** nenhum no git (anotações em `.superpowers/sdd/2026-12-18-loss-geral/`).

- [ ] **Step 1:** `git -C "<worktree>" status --short` (limpo, salvo os 2 docs) e `git log --oneline -1` = `d2335799` ou descendente.
- [ ] **Step 2:** Rodar `npx tsc --noEmit` e `npx vitest run tests/unit` e guardar a lista de falhas como baseline.
- [ ] **Step 3:** Conferir os md5 ANTES na cópia (têm de bater com o spec §7):
```sql
select proname, md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=pronamespace
where nspname='public' and proname in ('salvar_config_loja','_insumos_padrao_aplicar','salvar_insumos_iniciais','_enviar_modelo_para_cad_core','_estoque_aviamento_core','_plan_tecido_metros_variante');
```
Esperado: `b8a42330…`, `21ef2312…`, `c174ac10…`, `8127c969…`, `439093c8…`, e o helper presente. Divergiu = PARE e avise o coordenador.
- [ ] **Step 4:** Rodar as consultas do spec §11 (a–d) e conferir os números do §6. Diferença = anotar e avisar (a cópia pode ter sido renovada).

### Task 1: Fonte única — `src/lib/loss-qtd.ts` + fixture + anti-drift SQL

**Files:**
- Create: `tests/fixtures/loss-qtd-casos.ts`, `src/lib/loss-qtd.ts`, `tests/unit/loss-qtd.test.ts`, `tests/integration/loss-geral.test.ts`

- [ ] **Step 1: fixture.** `CASOS_QTD: {nome, consumo, pecas, loss, esperado}[]` com: loss 0 (1,58 × 104 = 164,32); loss 5 (1,58 × 104 × 1,05 = 172,536); 0,44 × 104 × 1,05 = 48,048; loss 65; loss 100 (dobra); consumo 0; peças 0; loss `null` (= 0). `CASOS_PAR: {nome, linhas: {consumo, loss}[], fator}[]` com: 1 linha @5 → 1,05; {1 @5, 1 @0} → 1,025; {2,5 @5, 0,98 @0} → (2,625 + 0,98) / 3,48; {0 @0, 1 @5} → 1,05; Σ consumo 0 com losses {0, 5} → 1,05; lista vazia → 1. `CASOS_LOSS_INICIAL`: `null`→0, `undefined`→0, 5→5, 0→0, 150→100, −1→0, `NaN`→0, "5"→5.
- [ ] **Step 2: teste unit que falha.** `tests/unit/loss-qtd.test.ts` percorre as 3 listas contra `qtdComLoss`, `fatorPorPar`, `lossInicial` (tolerância 1e-9) e prova que `qtdComLoss(c, p, l) === metrosVariante(c, l, p, 1)`. Rodar: `npx vitest run tests/unit/loss-qtd.test.ts` → FALHA (módulo não existe).
- [ ] **Step 3: implementação.**
```ts
// src/lib/loss-qtd.ts — conta ÚNICA da quantidade com perda (aviamento e insumo). Espelho SQL: _plan_tecido_metros_variante(consumo, loss, pecas, 1).
import { clampLoss, metrosVariante } from "@/lib/plan-tecido/calc";

export const qtdComLoss = (consumo: number | null | undefined, pecas: number | null | undefined, loss: number | null | undefined): number =>
  metrosVariante(Number(consumo) || 0, Number(loss) || 0, Number(pecas) || 0, 1);

export const fatorLoss = (loss: number | null | undefined): number => 1 + (Number(loss) || 0) / 100;

/** Fator do par (mesmo item + mesma cor/variante) quando o BOM repete o par: Σ consumo×(1+loss) ÷ Σ consumo. Sem linha = 1. */
export function fatorPorPar(linhas: readonly { consumo?: unknown; loss_percent?: unknown }[]): number {
  if (linhas.length === 0) return 1;
  const soma = linhas.reduce((s, l) => s + (Number(l.consumo) || 0), 0);
  if (soma <= 0) return fatorLoss(Math.max(...linhas.map((l) => Number(l.loss_percent) || 0)));
  return linhas.reduce((s, l) => s + (Number(l.consumo) || 0) * fatorLoss(Number(l.loss_percent) || 0), 0) / soma;
}

/** Mapa chave do par → fator. `chave(l)` decide o par (insumo: etiqueta|cor; aviamento: aviamento|variante). */
export function mapaFatorPorPar<T extends { consumo?: unknown; loss_percent?: unknown }>(bom: readonly T[], chave: (l: T) => string | null): Map<string, number> {
  const grupos = new Map<string, T[]>();
  for (const l of bom) { const k = chave(l); if (k == null) continue; grupos.set(k, [...(grupos.get(k) ?? []), l]); }
  return new Map([...grupos].map(([k, ls]) => [k, fatorPorPar(ls)]));
}

/** Loss com que uma linha NOVA nasce: o padrão da loja (0..100) ou 0 quando a loja não tem padrão. */
export const lossInicial = (padrao: unknown): number => clampLoss(Number(padrao));
```
Conferir a assinatura real de `metrosVariante` e `clampLoss` em `src/lib/plan-tecido/calc.ts` antes (ordem dos argumentos: consumo, loss, grade, mult). Se `clampLoss(NaN)` não devolver 0, tratar aqui.
- [ ] **Step 4:** unit passa.
- [ ] **Step 5: integração (SQL).** `tests/integration/loss-geral.test.ts`, `describe("fonte única")`: para cada `CASOS_QTD`, `select public._plan_tecido_metros_variante($1,$2,$3,1)` = `esperado` (1e-9). Rodar com `--no-file-parallelism` → PASSA (a função já existe).
- [ ] **Step 6:** build + tsc + commit `feat(loss): conta única da quantidade com perda (TS + fixture + anti-drift SQL)`.

### Task 2: Explosão › Aviamentos — necessária com loss

**Files:**
- Modify: `src/lib/explosao-aviamentos.ts` (tipo `ModeloAviamentoEmbedRow`, acumulação e `quantidade`), `src/components/producao/explosao/ExplosaoDetail.tsx:262` (select), `tests/unit/explosao-aviamentos.test.ts`

- [ ] **Step 1: testes que falham** (em `explosao-aviamentos.test.ts`): (a) 1 linha consumo 1,58, loss 5, grade 104 → `quantidade` 172,536 e `consumo` 1,58; (b) [RF-1] mesma variante com {2,5 @5, 0,98 @0}, grade 10 → 26,25 + 9,8 = 36,05; (c) loss ausente/null → igual a hoje; (d) [RF-3] chave presente no mapa com 164,32 → `aSeparar` 164,32 (e com 0 → 0); (e) chave ausente → `aSeparar` = 172,536; (f) `totalQtd` soma as necessárias com loss.
- [ ] **Step 2: implementar.** `ModeloAviamentoEmbedRow` ganha `loss_percent?: number | string | null`. `AviVarLinha` ganha o campo interno `consumoComLoss` (Σ `consumo_i × fatorLoss(loss_i)`), acumulado junto de `consumo`. No fechamento: `const quantidade = qtdComLoss(l.consumoComLoss, gradeTotalGeral, 0)` (a perda já está no acumulado). Atualizar o comentário do topo do arquivo (a fórmula deixou de ser a do `_enviar…`). No `ExplosaoDetail.tsx:262` acrescentar `loss_percent` ao select de `modelo_aviamentos`.
- [ ] **Step 3:** testes passam; `npx vitest run tests/unit/explosao-teclado.test.ts tests/unit/planejamento-envio-explosao.test.ts` seguem verdes.
- [ ] **Step 4:** build + tsc + commit `feat(explosao): Qtd necessária do aviamento conta a perda`.

### Task 3: Explosão › Insumos — fator do par vindo do BOM

**Files:**
- Modify: `src/lib/insumo-tamanho.ts:175-196` (`linhaInsumoExplosao`) e `:199-212` (`linhaImpressaoInsumoVinculado`), `src/components/producao/explosao/ExplosaoDetail.tsx` (query nova + `insumosBase` + semente + `falhaCarga`), `tests/unit/explosao-insumo-tamanho.test.ts`

- [ ] **Step 1: testes que falham.** `linhaInsumoExplosao(e, tam, grades, fator)`: (a) fator 1,05, consumo 1, 104 peças → `quantidade` 109,2; (b) vinculado a um tamanho com 20 peças → 21; (c) [RF-3] `quantidade_enviar` gravado 100 → `aEnviar` 100; gravado 0 → 0; (d) `quantidade_enviar` null → `aEnviar` = necessária nova; (e) [RF-2] `fator === undefined` → `quantidade` null e `aEnviar` = o salvo (ou null). `linhaImpressaoInsumoVinculado(e, tam, grades, fator)` → `planejada × fator`, `enviar` intocado.
- [ ] **Step 2: implementar a lib.** 4º parâmetro `fator: number | undefined` nas duas funções (sem default: quem chama decide; `undefined` = BOM não carregou). `quantidade = consumo × pecasDoInsumo(...) × fator`.
- [ ] **Step 3: ExplosaoDetail.** Query nova:
```ts
const { data: bomEtiquetas, isError: bomEtiIsErr, isFetching: bomEtiFetching, refetch: refetchBomEti } = useQuery({
  queryKey: ["explosao-modelo-etiquetas-loss", modeloId],
  queryFn: async () => {
    const { data, error } = await (supabase.from("modelo_etiquetas" as any) as any)
      .select("etiqueta_id, cor_id, consumo, loss_percent").eq("modelo_id", modeloId);
    if (error) throw error;
    return (data ?? []) as { etiqueta_id: string | null; cor_id: string | null; consumo: number | null; loss_percent: number | null }[];
  },
});
const fatorInsumo = useMemo(
  () => (bomEtiquetas === undefined ? undefined : mapaFatorPorPar(bomEtiquetas, (l) => (l.etiqueta_id ? `${l.etiqueta_id}|${l.cor_id ?? ""}` : null))),
  [bomEtiquetas],
);
```
`insumosBase` passa `fatorInsumo === undefined ? undefined : (fatorInsumo.get(`${e.etiqueta_id}|${e.cor_id ?? ""}`) ?? 1)`. A semente do "a enviar" (`useEffect` de `etiSeeded`) espera também `bomEtiquetas !== undefined && !bomEtiFetching && !bomEtiIsErr`. `bomEtiIsErr` entra na conta do `falhaCarga` e `refetchBomEti` no "Tentar de novo" (seguir como `tamIsErr`/`refetchTam` estão ligados). Conferir se o `CadFichaCorte` da linha ~1286 recebe os insumos: se sim, passar o fator (Task 4 define o campo `fatorLoss` do `EtiquetaRow`).
- [ ] **Step 4:** testes passam; conferir à mão na prévia local do executor (porta própria, NUNCA 5173/5190) o card BTCC0541: ELÁSTICO 2CM "Qtd necessária" 172,54 e "A separar" 164,32.
- [ ] **Step 5:** build + tsc + commit `feat(explosao): Qtd necessária do insumo conta a perda do card`.

### Task 4: Fichas impressas — planejada com loss

**Files:**
- Modify: `src/components/producao/cad/useFichaData.ts` (leitura do loss do BOM; `aviamentos` `:380`; `etiquetas` `:385`), `src/components/producao/cad/types.ts` (`EtiquetaRow.fatorLoss`), `src/components/producao/FichaTecnica.tsx:140-180`, `src/components/producao/cad/CadFichaCorte.tsx:240-275`
- Test: `tests/unit/ficha-loss.test.ts` (novo), `tests/unit/ficha-comprado.test.ts`, `tests/unit/ficha-antes-explosao.test.ts`

- [ ] **Step 1: extrair o cálculo para função pura testável.** Em `src/lib/loss-qtd.ts`: `planejadaInsumo(consumo, pecas, fator)` e `aEnviarInsumoPorTamanho(gravado: number | undefined, planejada: number)` (= `gravado ?? planejada`). Testes que falham em `ficha-loss.test.ts`: ramo "Geral" (consumo 1 × 104 × 1,05 = 109,2), ramo por tamanho (cada tamanho × fator; tamanho com chave gravada mantém o gravado, sem chave cai na planejada nova), ramo vinculado, aviamento (`quantidade_enviar` gravado 164,32 × fator 1,05 = 172,536; `quantidade_separar` intocado), BOM antes da Explosão (`linhasAviamentoDoBom`/`linhasEtiquetaDoBom` seguem devolvendo a BASE; o fator entra no mapeamento).
- [ ] **Step 2: useFichaData.** Query própria `["ft-bom-loss", modeloId]` (sempre ligada, lança o erro) lendo `modelo_aviamentos (aviamento_id, variante_aviamento_id, consumo, loss_percent)` e `modelo_etiquetas (etiqueta_id, cor_id, consumo, loss_percent)`; dois mapas por `mapaFatorPorPar`. Entra em `estadoLeituras` (a ficha não fica pronta sem ela; erro = aviso + "Tentar de novo", padrão P-57 já existente no hook). `aviamentos`: `quantidade_enviar: num(a.quantidade_enviar) * fatorAvi(a)`. `etiquetas`: novo campo `fatorLoss`.
- [ ] **Step 3: componentes.** `FichaTecnica` e `CadFichaCorte`: nos 3 ramos do insumo usar `planejadaInsumo(e.consumo, <peças>, e.fatorLoss ?? 1)` e `linhaImpressaoInsumoVinculado(e, tam, grades, e.fatorLoss ?? 1)`; o `?? planej` passa a usar a planejada nova.
- [ ] **Step 4:** testes passam; `ficha-comprado.test.ts`, `ficha-antes-explosao*.test.ts`, `ficha-cad-insumo-tamanho.test.ts` seguem verdes (ajustar só chamadas com a assinatura nova).
- [ ] **Step 5:** build + tsc + commit `feat(fichas): Quantidade Planejada de aviamento e insumo conta a perda`.

### Task 5 (só com D1-A): semente do Sheet com loss

**Files:**
- Modify: `src/components/planejamento/planejamento-detail/ficha/ficha-cad.ts:426-440` (`montarCadPayload`), `tests/unit/ficha-cad-insumo-tamanho.test.ts` (+ casos novos)

- [ ] **Step 1: testes que falham.** Aviamento consumo 1,58, loss 5, Σ tamanhos 104 → `quantidade_enviar` 164,32 (BASE) e `quantidade_separar` 172,536; insumo consumo 1, loss 5, 104 peças → `quantidade_planejada` 104 e `quantidade_enviar` 109,2; loss 0 → igual a hoje; insumo vinculado a tamanho → peças do tamanho × 1,05.
- [ ] **Step 2: implementar.** `quantidade_separar: round4(qtdComLoss(a.consumo, gradeTotalGeral, a.loss_percent))`; `quantidade_enviar` do insumo `round4(qtdComLoss(e.consumo, pecasEtiqueta(id), e.loss_percent))`. As duas colunas-base não mudam. Conferir que `montarAviamentosPayload` preserva `loss_percent` na linha (se não, ler de `i.aviamentos`).
- [ ] **Step 3:** testes passam; build + tsc + commit `feat(explosao): "a separar/a enviar" nasce igual à necessária com perda (decisão D1-A)`.

### Task 6 (só com D1-A): migration `20261231420000_loss_semente_explosao`

**Files:**
- Create: `supabase/migrations/20261231420000_loss_semente_explosao.sql`, `supabase/rollback/20261231420000_loss_semente_explosao_down.sql`
- Modify: `tests/integration/loss-geral.test.ts`, `tests/integration/e1-dados.ts` (pino → sucessor, pelo helper)

- [ ] **Step 1: teste que falha** (`describe("420000 semente")`, com a migration viva na txn pelo gancho da Task 7 — fazer a Task 7 antes): card de teste com 1 aviamento (consumo 2, loss 5) e grade 10, SEM CAD → `_enviar_modelo_para_cad_core` → `cad_aviamentos.quantidade_enviar = 20` e `quantidade_separar = 21`; com loss NULL/0 → 20 e 20; CAD já existente → nada regravado; guarda recusa texto estranho (`loss420_fn`); `_down` devolve `8127c969…`.
- [ ] **Step 2: gerar a migration.** Troca exata (2 pontos) no corpo vivo: o SELECT do laço passa a `SELECT aviamento_id, consumo, loss_percent, variante_aviamento_id` e o 2º `ROUND(COALESCE(ra.consumo, 0) * v_grade_total, 4)` (o de `quantidade_separar`) vira `ROUND(public._plan_tecido_metros_variante(ra.consumo, ra.loss_percent, v_grade_total, 1), 4)`. O 1º (`quantidade_enviar`) fica. Comentário da função sem citar nomes de helper que ela não chama (regra do `_down_drop`, CLAUDE.md "Reprovado (ii)").
- [ ] **Step 3:** testes passam; `tests/integration/explosao-envio.test.ts`, `explosao-envio-consumo-zero.test.ts`, `explosao-rpc-unica.test.ts` verdes com `LOSSG_TXN=1`.
- [ ] **Step 4:** commit `feat(banco): envio à Explosão semeia o "a separar" com a perda (420000)`.

### Task 7: migration `20261231400000_loss_padrao_config` + harness

**Files:**
- Create: `supabase/migrations/20261231400000_loss_padrao_config.sql`, `supabase/rollback/20261231400000_loss_padrao_config_down.sql`, `supabase/rollback/20261231400000_loss_padrao_config_down_drop.sql`, `tests/integration/lossg-helpers.ts`
- Modify: `tests/integration/db.ts` (gancho `LOSSG_TXN=1`, depois do `LOSS_TXN`), `tests/integration/loss-geral.test.ts`, `tests/integration/config-loja-salvar.test.ts` (pino → sucessor)

- [ ] **Step 1: harness.** `lossg-helpers.ts` no molde do `loss-helpers.ts`: `lossgViva(c)`, `aplicaLossg(c)` (aplica as migrations da frente que existirem no disco, na ordem 400000 → 410000 → 420000 → 430000; viva = no-op), `voltaLossgSePreciso(c)`, `md5LossgSucessor(sig, pinado)`.
- [ ] **Step 2: testes que falham** (`describe("400000 config")`): coluna existe, `numeric(5,2)`, anulável, sem default; CHECK recusa 150 e −1 por UPDATE cru [RF-8]; `salvar_config_loja` com `{"loss_padrao": 5}` grava 5; `null` grava NULL; `0` grava 0 [RF-4]; `"5"` (texto), −1, 100.01 e 5.123 → P0001 e nada grava; CAS: base 5, vivo 7 → P0409 com DETAIL `loss_padrao`; coluna fora de `_mudancas` não é tocada; ida 2× = idempotente; guarda (`loss400_fn`); pós-condição; `_down` devolve `b8a42330…` e deixa a coluna; `_down_drop` apaga CHECK e coluna; com a 400000 viva o `20261224130000_down` recusa.
- [ ] **Step 3: migration.** Bloco do ADD COLUMN copiado do padrão da `20261222100000` (LOCK TABLE + ALTER atômico, até 3 tentativas, 55P03 = nada mudou):
```sql
ALTER TABLE public.tenant_config ADD COLUMN IF NOT EXISTS loss_padrao numeric(5,2);
ALTER TABLE public.tenant_config ADD CONSTRAINT tenant_config_loss_padrao_chk CHECK (loss_padrao IS NULL OR (loss_padrao >= 0 AND loss_padrao <= 100));
```
`salvar_config_loja` (troca exata sobre o vivo `b8a42330…`): `'loss_padrao'` em `c_permitidas`; ramo de validação
```sql
WHEN 'loss_padrao' THEN
  IF v_t <> 'null' AND (v_t <> 'number' OR (v_v #>> '{}')::numeric < 0 OR (v_v #>> '{}')::numeric > 100
       OR (v_v #>> '{}')::numeric <> round((v_v #>> '{}')::numeric, 2)) THEN
    RAISE EXCEPTION '% Loss padrão inválido: use um número de 0 a 100 com até 2 casas' USING ERRCODE = 'P0001';
  END IF;
```
(atenção ao `%` literal dentro de RAISE: escrever `%%`); e no UPDATE `loss_padrao = CASE WHEN v_m ? 'loss_padrao' THEN (v_m ->> 'loss_padrao')::numeric ELSE loss_padrao END`. Seguir, para o CAS, exatamente o tratamento das outras colunas escalares (ex.: `markup_modo`).
- [ ] **Step 4:** testes passam; `tests/integration/config-loja-salvar.test.ts` e `urg-a2-insumos-padrao.test.ts` verdes com `LOSSG_TXN=1`.
- [ ] **Step 5:** commit `feat(banco): % Loss padrão da loja em tenant_config (400000)`.

### Task 8: Config da Loja — campo "% Loss padrão"

**Files:**
- Modify: `src/lib/config-loja-colab.ts` (`COLUNAS_PAGINA`, tipo, serialização, rótulo), `src/routes/_authenticated/admin/configuracoes.tsx` (estado, leitura `:268`, mapa de anel `:343`, render perto de `:1701`), `src/integrations/supabase/types.ts` (só se o projeto mantiver a coluna tipada à mão; senão `as any` como nas vizinhas)
- Create: `src/components/configuracoes/LossPadraoCard.tsx`, `tests/unit/loss-padrao-card.test.ts`
- Modify: `tests/unit/config-loja-colab.test.ts`

- [ ] **Step 1: testes que falham.** `config-loja-colab`: `loss_padrao` em `COLUNAS_PAGINA`; `montarMudancas` manda `5`, `0` e `null` (vazio) distintos [RF-4]; valor igual à base não entra. Card: campo vazio mostra "sem padrão"; digitar 5 → `onChange(5)`; apagar → `onChange(null)`; digitar 0 → `onChange(0)`; 150 → 100; `data-colab-path="cfg:loss_padrao"`; desabilitado em só-leitura.
- [ ] **Step 2: implementar.** Card em Config da Loja › Planejamento, ao lado do `InsumosPadraoCard` (mesmas condições de exibição: módulo Criação e fora do só-estoque). Título "% Loss padrão"; ajuda (`InfoHover`): "Toda linha nova de tecido, aviamento e insumo nasce com este valor. O que já existe não muda. Vazio = nasce com 0." Usar o `NumberInput` do projeto sem `blankZero` (vazio ≠ 0) — conferir a prop que o componente oferece para devolver vazio como `null`.
- [ ] **Step 3:** testes passam; `config-loja-save-fonte.test.ts` e `erro-mensagem-config-loja.test.ts` verdes.
- [ ] **Step 4:** build + tsc + commit `feat(config-loja): campo % Loss padrão`.

### Task 9: linhas novas nascem com o padrão (cliente)

**Files:**
- Create: `src/hooks/useLossPadrao.ts`, `tests/unit/loss-padrao-nascimento.test.ts`
- Modify: `src/lib/realtime-invalidation-map.ts` (entrada da queryKey, ao lado da de `insumos_padrao` `:130`), e os 9 pontos do spec §4.3:
  - `src/components/plan-tecido/ModelCard.tsx:68` (a fábrica do material novo recebe `lossPadrao`)
  - `src/components/plan-tecido/PlanTecidoSheet.tsx:187`
  - `src/components/planejamento/planejamento-detail/ficha/useFichaBom.ts:440` e `:455`
  - `src/components/planejamento/planejamento-detail/ficha/TecidosBomSecao.tsx` (ao escolher artigo num bloco com `artigo_id` null)
  - `src/components/planejamento/planejamento-detail/ficha/ficha-calc.ts:594` (`blocosTecidosIniciais(artigoIds, lossPadrao)`)
  - `src/lib/insumos-iniciais.ts:41` (`linhasParaRascunho(..., lossPadrao)`) e `:160` (`aplicarInsumosPadraoEmLote(..., lossPadrao)`)
  - `src/components/planejamento/PlanejamentoDetail.tsx:2209`

- [ ] **Step 1: hook.**
```ts
// src/hooks/useLossPadrao.ts — % Loss padrão da loja (linha NOVA nasce com ele). undefined = ainda não sei (nasce 0, como antes).
export function useLossPadrao(): number | undefined {
  const tenantId = useActiveTenantId();
  const { data } = useQuery({
    queryKey: ["tenant_config", "loss_padrao", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data, error } = await (supabase.from("tenant_config") as any).select("loss_padrao").eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      return lossInicial(data?.loss_padrao);
    },
  });
  return data;
}
```
- [ ] **Step 2: testes que falham** (funções puras, sem render onde der): cada fábrica com `lossPadrao = 5` devolve `loss_percent: 5`; com `undefined` devolve 0; [RF-5] `hidratar*`/carga de `ficha-calc.ts:161/180/187` com linha `loss_percent: 0` e padrão 5 → continua 0; [RF-6] linha nova do CAD (`ficha-cad.ts`) → `loss_percent_cad: 0`; [RF-7] `construirCopia` (`importar-copia.ts`) e `gravarBomCompletoDuplicado` mantêm o loss da origem com padrão diferente; bloco de tecido: escolher artigo em bloco vazio → loss 5; trocar o artigo de um bloco JÁ preenchido → loss não muda; "ocultar bloco" (`:186`) → 0; custo previsto da linha nova já sai com o loss (`recomputeAviamento/Etiqueta`).
- [ ] **Step 3: implementar** os 9 pontos passando `lossInicial(useLossPadrao())` por parâmetro (fábricas puras recebem o número; o hook é chamado no componente/hook dono). Não mexer em `ModeloDetailPanel.tsx`, `ModeloTecidosSection.tsx`, `peca-teste-mini.ts`.
- [ ] **Step 4:** testes passam; `plan-tecido-loss*.test.ts`, `insumos-padrao*.test.ts`, `ficha-bom-insumo-tamanho.test.ts` verdes.
- [ ] **Step 5:** build + tsc + commit `feat(loss): linha nova de tecido, aviamento e insumo nasce com o % Loss padrão`.

### Task 10: migration `20261231410000_loss_padrao_insumos`

**Files:**
- Create: `supabase/migrations/20261231410000_loss_padrao_insumos.sql`, `supabase/rollback/20261231410000_loss_padrao_insumos_down.sql`
- Modify: `tests/integration/loss-geral.test.ts`; conferir `urg-a2-insumos-aplicar-casos.test.ts`, `urg-a2-insumos-iniciais.test.ts`

- [ ] **Step 1: testes que falham** (`describe("410000 insumos")`): loja com `loss_padrao = 5` e 1 insumo padrão → `_insumos_padrao_aplicar(modelo)` grava `loss_percent = 5`; loja com NULL → 0 (igual a hoje); `salvar_insumos_iniciais` com linha sem a chave → 5; com `"loss_percent": 0` → 0; com 12.5 → 12.5; card criado por `_plan_tecido_criar_card_core` e por `importar_modelo_linha` nasce com 5; **linhas existentes não mudam**: foto `select loss_percent, count(*)` das 4 tabelas antes e depois de `salvar_config_loja({"loss_padrao": 7})` é idêntica; [RF-7] `_replicar_cards_plan_tecido_core` com padrão 7 e origem 5 → destino 5 (tecido, aviamento, insumo e material da vaga); `_down` devolve `21ef2312…`/`c174ac10…`.
- [ ] **Step 2: migration** (troca exata sobre os vivos): em `_insumos_padrao_aplicar`, o `SELECT v_tenant, _modelo_id, u.e, u.c, u.o::integer, u.q, 0, 0` vira `…, u.q, coalesce((SELECT least(100, greatest(0, tc.loss_padrao)) FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant), 0), 0`; em `salvar_insumos_iniciais`, `v_l := 0;` (antes do `IF … <> 'null'`) vira a mesma leitura do padrão.
- [ ] **Step 3:** testes passam; os 3 `urg-a2-insumos-*` verdes com `LOSSG_TXN=1` (loja de teste sem padrão = 0).
- [ ] **Step 4:** commit `feat(banco): insumos criados pelo sistema nascem com o % Loss padrão (410000)`.

### Task 11 (só com D2): migration `20261231430000_loss_reserva_aviamento`

**Files:**
- Create: `supabase/migrations/20261231430000_loss_reserva_aviamento.sql`, `supabase/rollback/20261231430000_loss_reserva_aviamento_down.sql`
- Modify: `tests/integration/loss-geral.test.ts`, `tests/integration/urgd-dados.ts` (sucessor, pelo helper), conferir `estoque-aviamento.test.ts`, `estoque-tecido.test.ts:332`, `urg-a3-extrato-reconcilia.test.ts`, `urg-a3-mov-log.test.ts:222`, `cq-tecido-estoque.test.ts`

- [ ] **Step 1: testes que falham** (`describe("430000 reserva")`): card de teste com aviamento consumo 2, loss 5, grade 10, não cortado → `reservado` 21 (era 20); loss NULL → 20; card reprovado e card cortado não reservam (como hoje); `recebido`, `baixa`, `fisico`, `prev_receb` de TODAS as linhas idênticos ao ANTES (cópia `pg_temp` do texto do `_down`, padrão `plan-tecido-reserva-outras`); Ave Rara: Σ `reservado` = 355.061,75 (hoje 338.801,03) e `previsto` cai o mesmo tanto, linha a linha; extrato reconcilia; `_down` devolve `439093c8…`; com a 430000 viva os inversos `20261103199200_down`/`199300_down` recusam.
- [ ] **Step 2: migration.** Troca exata de 1 linha em `reserva_modelo`: `SUM(COALESCE(ma.consumo, 0) * COALESCE(mg.gt, 0)) AS tot` → `SUM(public._plan_tecido_metros_variante(ma.consumo, ma.loss_percent, mg.gt, 1)) AS tot`. ACL igual (EXECUTE revogado dos 3 — conferir com `has_function_privilege`). **Repino do extrato (obrigatório):** o cabeçalho da 430000 traz as 3 linhas `--   public._estoque_<tecido|aviamento|etiqueta>_core(uuid)  (espelhado; exigido) <md5>` (aviamento = md5 DEPOIS; tecido e etiqueta = md5 vivos, iguais aos da `20261224200000`) — o anti-drift `tests/integration/urg-a3-extrato.test.ts:505-527` lê o pino da migration MAIS NOVA que tiver as 3 linhas e falha sem isso. Rodar `supabase/consultas/urg_r3_extrato_varredura.sql` (esperado 0: o extrato não mostra reservado/previsto, só recebido/baixa/físico, que não mudam). A `20261103177000` NÃO é regerada (o extrato chama o core; a guarda de md5 dela só roda na ida, já aplicada).
- [ ] **Step 3:** testes passam; os arquivos da lista acima verdes com `LOSSG_TXN=1`.
- [ ] **Step 4:** commit `feat(banco): reserva de aviamento conta a perda (430000)`.

### Task 12: Manual

**Files:**
- Modify: `src/lib/manual/conteudo/entrada-saida.ts` (`:26-27`, `:57-58`; "Reservado" do Estoque de Aviamento só com D2), `src/lib/manual/conteudo/criacao.ts` (`:156`; `:194-195` só com D2), `src/lib/manual/conteudo/cadastro.ts` (`:460`, `:490`), seção da Config da Loja (localizar com `grep -n "Insumos padr" src/lib/manual/conteudo/*.ts`)
- Create: `tests/unit/manual-loss-geral.test.ts`

- [ ] **Step 1: teste que falha:** o texto da Explosão cita a perda na quantidade necessária e diz que o "a separar/a enviar" é o que dá baixa; a Config da Loja tem o campo "% Loss padrão" com "linhas novas"; nenhuma frase promete mudar o que já existe.
- [ ] **Step 2: escrever** em português simples, frases curtas (ex.: "A quantidade necessária já conta a perda: consumo × peças × (1 + perda). O 'a separar' é o que você digita e é o que sai do estoque.").
- [ ] **Step 3:** `manual-estrutura.test.ts` e os demais `manual-*.test.ts` verdes; commit `docs(manual): perda na quantidade necessária e % Loss padrão`.

### Task 13: Fecho — pinos, CLAUDE.md, kit, verificação e revisão final

**Files:**
- Modify: `CLAUDE.md` (bloco novo logo após o do Deploy A2: regra, fonte única, migrations/ordem/volta, pinos que recusam, "colunas-base do CAD sem loss", "CAD não recebe o padrão"; e corrigir o que diz que mexer no core de aviamento exige regerar a 177000, se a nota estiver lá), comentários velhos que dizem que o `_enviar…` cria `cad_etiquetas` (`explosao-aviamentos.ts`, `ficha-cad.ts:418`)
- Create: kit do deploy (nascido do `savepoints/deploy-a2-loss-foto/kit/`; `repin.sh` gera os pinos; Passo 0 lista TODA migration prod → HEAD)

- [ ] **Step 1:** `grep -rl` de cada md5 ANTES em `tests/` e confirmar que todo pino aceita o sucessor (nenhum número trocado à mão).
- [ ] **Step 2:** suíte unit inteira = baseline da Task 0; integração dos arquivos tocados, um por vez, com e sem `LOSSG_TXN=1`; `npm run build`; `npx tsc --noEmit`.
- [ ] **Step 3:** ensaio de ida e volta na cópia, por transação revertida: `400000 → 410000 → [420000] → [430000]` e a volta LIFO; conferir que nenhum dado mudou (`select loss_percent, count(*)` das 4 tabelas; Σ `quantidade_separar`/`quantidade_enviar` do CAD).
- [ ] **Step 4:** revisão final (Opus) com o diff da branch; resolver os achados; só então avisar o coordenador para a prévia 5190 e o card do painel (85 % até o dono conferir e o deploy sair).

## Ordem de aplicação no deploy
`400000` (horário calmo: trava de ms em `tenant_config`) → `410000` → `[420000]` → `[430000]` → SITE. Volta: SITE → `430000_down` → `420000_down` → `410000_down` → `400000_down` (→ `_down_drop` opcional, depois, em horário calmo). Tudo ANTES do `370000_down`. Banco ANTES do site.

## Estimativa
| Task | O quê | Tempo de agente |
|---|---|---|
| 0 | baseline | 20 min |
| 1 | fonte única + fixture | 40 min |
| 2 | Explosão aviamentos | 40 min |
| 3 | Explosão insumos | 1 h |
| 4 | fichas impressas | 1 h 15 |
| 5 (D1) | semente do Sheet | 30 min |
| 6 (D1) | migration 420000 | 1 h |
| 7 | migration 400000 + harness | 1 h 30 |
| 8 | campo na Config da Loja | 1 h |
| 9 | 9 pontos de nascimento | 1 h 30 |
| 10 | migration 410000 | 1 h |
| 11 (D2) | migration 430000 | 1 h 15 |
| 12 | Manual | 30 min |
| 13 | fecho e revisão | 1 h 30 |
Total: 14 tarefas, ~13 h 30 com tudo (≈ 10 h 15 sem D1 e D2), fora as revisões intermediárias. Tasks 2–4 e 7–8 podem andar em paralelo depois da 1.

## Auto-revisão do plano
- Cobertura do spec: §2 itens 1–5 → T2–T4; 6–7 → T5–T6; 10 → T11; §3.2 → T1/T3/T4; §4.1 → T7; §4.3 → T9; §4.4 → T10; §4.5 → T9/T10 (testes); §4.6 → T8; §8 → T12; §7 (pinos, ordem, volta) → T6/T7/T10/T11/T13.
- Nomes consistentes: `qtdComLoss`, `fatorLoss`, `fatorPorPar`, `mapaFatorPorPar`, `lossInicial`, `useLossPadrao`, `LOSSG_TXN`, `lossg-helpers.ts`, `loss-qtd-casos.ts`.
- Pontos a confirmar no código pelo executor (marcados nos passos): assinatura de `metrosVariante`/`clampLoss`; se `montarAviamentosPayload` preserva `loss_percent`; prop do `NumberInput` para vazio = null; se o `CadFichaCorte` da Explosão recebe insumos; onde exatamente o bloco de tecido recebe o 1º artigo em `TecidosBomSecao.tsx`.
