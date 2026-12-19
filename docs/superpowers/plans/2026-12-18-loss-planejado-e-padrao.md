# Loss na Qtd necessária (aviamento/insumo) + % Loss padrão da loja — Plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** (P1) a "Qtd necessária" de aviamentos e insumos na Explosão e nas fichas passa a `consumo × peças × (1 + loss/100)`, sem mexer no "a separar/a enviar" gravado; (P2) a Config da Loja ganha o "% Loss padrão" e toda linha NOVA de tecido, aviamento e insumo nasce com ele; **(P3, decisões do dono de 18/dez à tarde)** o "a separar/a enviar" de aviamentos e insumos nasce VAZIO nos cards novos, o envio ao PCP bloqueia e mostra as linhas sem conferência (0 digitado vale), "Usar planejada" passa a existir em aviamentos e insumos, o estoque baixa só o que foi informado e o Reservado de aviamento conta a perda.

**Architecture:** P1 é leitura: uma lib TS pura (`src/lib/loss-qtd.ts`) que delega na conta já existente (`metrosVariante`) e um "fator do par" tirado do BOM, aplicados na Explosão e nas fichas; as colunas gravadas do CAD continuam a base sem loss. O lado SQL da fonte única é a função que já existe, `_plan_tecido_metros_variante(consumo, loss, pecas, 1)`. P2 é uma coluna em `tenant_config` gravada por `salvar_config_loja`, lida por um hook e aplicada só onde a linha é criada (9 pontos no cliente, 2 funções no banco). P3: o marcador de "ninguém conferiu" é NULL nas 2 colunas que já existem (`cad_aviamentos.quantidade_separar`, `cad_etiquetas.quantidade_enviar`) — sem DDL e sem backfill, porque hoje não há nenhum NULL nelas. O servidor passa a ser o dono dessas colunas: só a Explosão grava número; o Salvar do Sheet e o recebimento do comprado preservam; o envio à Explosão esvazia. O bloqueio mora no servidor (`_explosao_exige_conferencia`) e a tela só o antecipa. A baixa de aviamento muda nos 3 textos juntos (core, extrato, log), na mesma redefinição que traz a reserva com loss. Uma chave (`_explosao_semente_vazia()`) separa "banco pronto" de "cards chegando vazios", para o deploy em 2 tempos.

**Tech Stack:** PostgreSQL 15 (cópia local 54422), Supabase, TypeScript/React (Vite), Vitest (unit + integração em `withTx`), geradores de migration fora do git, kit de deploy em bash.

**Spec:** `docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md` (§ citados abaixo). Molde de migration e de harness: `supabase/migrations/20261231370000_loss_tecido_compra.sql`, `tests/integration/loss-helpers.ts`, `tests/integration/loss-tecido.test.ts`. Molde de coluna em `tenant_config`: `supabase/migrations/20261222100000_markup_modo.sql`.

## Decisões do dono (18/dez) — dá para começar já; a P1 (fim do documento) tem de estar respondida ANTES da Task 14
- **D1 — SUBSTITUÍDA** pelas decisões E1–E4 (spec §1 e §12): o "a separar/a enviar" nasce VAZIO; enviar com linha vazia bloqueia e mostra quais faltam, 0 digitado vale; "Usar planejada" em aviamentos e insumos (copia a necessária COM loss); o estoque baixa só o que foi informado; cards que já estão na Explosão ficam como estão. → Tasks 5, 6, 11, 14, 15, 16, 17.
- **D2 — DECIDIDA: sim** ("sim, pode"). A reserva de aviamento conta o loss → Task 11, **obrigatória**.
- **D3 — DECIDIDA: peça teste fica sem loss** → nenhuma tarefa.
- Perguntas que sobram: **P1** (decide a regra R4 — responder antes da Task 14; o plano está escrito com a recomendação A) e P2 (só registro), no fim do documento.

## Atualização 18/dez (tarde) — replanejamento da Explosão
- As Tasks 5 e 6 foram REESCRITAS, a 11 virou obrigatória e ganhou a baixa, e entraram as Tasks 14–17. Os números das tarefas 0–13 não mudaram.
- ⚠️ As Tasks 2, 3 e 4 foram escritas com a regra antiga ("sem valor gravado, a tela mostra a necessária"): caso (e) da Task 2, caso (d) da Task 3 e o `?? planej` da Task 4. **As Tasks 5 e 16 invertem esses 3 pontos de propósito.** Se a 2–4 ainda estiverem em execução, podem terminar como estão; nenhum retrabalho além do previsto na 5 e na 16.
- **Ordem de execução:** 0 → 1 → 2 → 3 → 4 → **5 → 7 (só o Step 1, harness) → 6 → 14 → 11 → 15 → 16** → 7 (resto) → 8 → 9 → 10 → 12 → **17** → 13.

## Atualização 18/dez 13h10 (coordenador)
- Base da branch = `b24a7a02` (Deploy A2, 63º, NO AR e CONFERIDO pelo dono em 18/dez): a 370000 e a **375000** (`_e1_card_gravar_do_plano` = md5 `90395f38…`; a "% Loss" do tecido mudada no Plan. Tecido acompanha no CAD) estão em produção e na cópia local.
- A Task 0 compara com `b24a7a02`, não com `d2335799`.

## Global Constraints
- **Banco: SÓ a cópia local** `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. NUNCA produção, `/tmp/dburl.txt`, `~/.sistrama/producao-db-url` nem o `.env`. Teste de banco em `withTx` (BEGIN…ROLLBACK). O executor **não aplica migration de vez** na cópia (quem aplica é o coordenador, depois da revisão); nunca `\i` de migration dentro de txn de teste — use o gancho `LOSSG_TXN=1` (Task 7).
- **Não muda** (spec §4.2, §12.1): `_custo_linha`, `_salvar_modelo_bom_core`, `_e1_card_gravar_do_plano`, `_salvar_etiquetas_modelo_core`, `_salvar_plan_tecido_core`, `_peca_teste_mini_linhas`, `_estoque_etiqueta_core` e `_estoque_extrato_insumo_core` (a baixa do insumo já é só o informado), `_estoque_tecido_core`, `_plan_tecido_metros_variante`, `_baixar_estoque_tecido_corte_core` (pinado — o bloqueio fica nos 2 embrulhos), `_reverter_corte_tecido_core`, `voltar_modelo_desenvolvimento`, o "Usar planejada" do TECIDO e `montarCadPayload` (o Sheet continua mandando as chaves; o servidor é que passa a ignorá-las).
- **Muda, e só nas tarefas indicadas:** os 2 `_salvar_explosao_*_core`, `salvar_explosao`, `baixar_estoque_tecido_corte` (T6); `_salvar_cad_completo_core`, `_enviar_modelo_para_cad_core`, os 3 `_receber_*` (T14, atrás da chave); `_estoque_aviamento_core`, `_estoque_extrato_aviamento_core`, `fn_estoque_mov_log` (T11, os 3 juntos).
- **Vazio ≠ 0, em todo lugar:** NULL = ninguém conferiu; 0 = conferi e não vai. Nunca `?? 0`, `COALESCE(…, 0)` ou `blankZero` no caminho do "a separar/a enviar" — exceto em SOMA de total e na baixa. Grupo de aviamento (aviamento × variante no CAD) é vazio só se TODAS as linhas são NULL (lib `explosao-conferencia.ts` ⇄ `_explosao_exige_conferencia`, fixture `explosao-conferencia-casos.ts`).
- **Chave desligada = hoje.** Enquanto `_explosao_semente_vazia()` devolve false, nenhuma linha NULL nasce pelo sistema. Site novo NUNCA sobre banco velho (o banco velho grava `null` como 0).
- **Colunas gravadas do CAD nunca recebem loss pelo sistema:** `cad_aviamentos.quantidade_enviar` e `cad_etiquetas.quantidade_planejada` continuam `consumo × peças`. O loss só chega ao "a separar/a enviar" pela mão da pessoa (digitando ou com "Usar planejada").
- **O padrão só entra onde a linha é criada.** Nunca na carga de dados, nunca "0 vira padrão", nunca UPDATE em linha existente, nunca no CAD (`loss_percent_cad`).
- **Migrations:** `20261231400000`, `410000` (P2), `420000`, `430000`, `440000`, `450000` (Explosão/estoque) — conferir de novo `ls supabase/migrations | tail` antes de criar (360000/380000 reservadas, 390000 condicional). Cada uma com `_down` em `supabase/rollback/`, guarda ANTES/DEPOIS por `md5(pg_get_functiondef)`, pós-condição, `SET client_encoding='UTF8'`, `SET LOCAL lock_timeout='1500ms'`, `transaction_timeout='30s'`, RAISE 5xx só ASCII. Texto novo de função gerado por troca exata sobre o `pg_get_functiondef` vivo (gerador em `.superpowers/sdd/2026-12-18-loss-geral/mig/`, fora do git; o gerador PARA se o vivo divergir do ANTES).
- **Pino antigo aceita o SUCESSOR, nunca trocar número à mão** (padrão `md5LossSucessor`/`md5UrgdSucessor`).
- **Vitest:** `DATABASE_URL` local fixada; caminho LITERAL do arquivo; integração um arquivo por vez com `--no-file-parallelism`. A suíte unit tem falhas antigas conhecidas (ver `project_faxina_20_testes_baseline`): compare com a baseline da Task 0, não com zero.
- **Antes de cada commit:** `npm run build` e `npx tsc --noEmit` sem erro novo.
- **Git:** branch `loss/planejado-e-padrao` na worktree `.claude/worktrees/loss-geral`; `git add <arquivo novo>` + `git commit --only <arquivos>`; nunca `git add -A`, nunca `git stash`; não tocar outras worktrees nem as portas 5173/5190.
- **Revisão:** banco (Tasks 6, 7, 10, 11, 14, 17) pelo Opus; telas (2–5, 8, 9, 12, 15, 16) pelo Sonnet; final (13) pelo Opus.
- **Idioma:** tela, Manual, comentários e commits em português simples.

## Review Focus (casos que ganham teste na tarefa dona)
1. **[RF-1] Par repetido com loss diferente** (1 grupo de aviamento, 5 pares de insumo na cópia): o total do par é exato. → T1, T2, T3.
2. **[RF-2] BOM ainda carregando ou com erro:** a necessária mostra "—" e o Salvar da Explosão fica travado pelo `falhaCarga`; nunca mostra o número sem loss como se fosse o certo. → T3, T4.
3. **[RF-3] Valor salvo não muda:** linha com `quantidade_separar`/`quantidade_enviar` gravado (inclusive 0) sai da tela e do payload com o MESMO número. → T2, T3, T5, T14 (o Salvar do Sheet e o recebimento também não mudam o número).
4. **[RF-4] Vazio × 0 na Config:** vazio grava `null`; 0 grava 0; os dois fazem a linha nascer 0, mas a tela mostra "sem padrão" × "0 %". → T7, T8.
5. **[RF-5] A carga não aplica o padrão:** abrir um card antigo com loss 0 e salvar sem tocar grava 0. → T9.
6. **[RF-6] CAD nasce 0** mesmo com padrão 5 (senão o próximo Salvar do CAD sobrescreve o loss do BOM). → T9.
7. **[RF-7] Cópia mantém a origem:** padrão 7, origem 5 → Replicar, Duplicar e Importar de modelo gravam 5. → T9, T10.
8. **[RF-8] UPDATE cru em `tenant_config.loss_padrao`** com 150 ou −1 é recusado pelo CHECK; `lossInicial` clampa mesmo assim. → T7, T1.
9. **[RF-9] Vazio ≠ 0 de ponta a ponta:** linha vazia grava NULL, 0 grava 0; tela, payload, 3-vias, ficha impressa, bloqueio e baixa tratam os dois de forma diferente. → T5, T6, T11, T15, T16.
10. **[RF-10] Par repetido de aviamento** (11 grupos na cópia): o grupo é a unidade — vazio só com todas as linhas NULL; número na 1ª linha e 0 nas demais; o 0 estrutural das demais NÃO conta como "conferido 0" de um grupo vazio. → T5, T6, T14.
11. **[RF-11] Nenhuma porta envia sem conferência:** `salvar_explosao(_enviar)` e `baixar_estoque_tecido_corte`; anti-drift por `prosrc`. → T6.
12. **[RF-12] Aba velha:** Explosão antiga não transforma vazio em número (`explosao_versao_antiga`); Sheet antigo não apaga conferência. → T6, T14, T17.
13. **[RF-13] Baixa real não muda na ida:** linha a linha idêntica ao ANTES; guarda `lossg_baixa_mudaria`; extrato = físico. → T11.
14. **[RF-14] Chave desligada = texto ANTES**, provado por comparação de resultado nas 5 funções. → T14.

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

### Task 5 (REESCRITA — decisões E1/E2): Explosão — vazio é vazio, 0 é 0 (cliente)

**Revisão:** Sonnet. **Depende de:** Tasks 2 e 3 prontas. **Spec:** §12.3 (R1), §12.7.
⚠️ Esta tarefa INVERTE de propósito 3 coisas que as Tasks 2–4 construíram com a regra antiga: o caso (e) da Task 2 ("chave ausente → `aSeparar` = necessária"), o caso (d) da Task 3 ("`quantidade_enviar` null → `aEnviar` = necessária") e a semente local da tela. Não é regressão.

**Files:**
- Create: `tests/fixtures/explosao-conferencia-casos.ts`, `src/lib/explosao-conferencia.ts`, `tests/unit/explosao-conferencia.test.ts`
- Modify: `src/lib/explosao-aviamentos.ts` (tipo `AviVarLinha.aSeparar`, fechamento do grupo — hoje `aSeparar: salvo ?? quantidade`), `src/lib/insumo-tamanho.ts` (`linhaInsumoExplosao` — hoje `aEnviar: salvo ?? quantidade`), `src/components/producao/explosao/ExplosaoDetail.tsx` (mapa `separarPorVariante`, as 2 sementes, `freshAviBlob`/`freshEtiBlob`, `updateAviSeparar`/`updateEtiEnviar`, os 2 `build…Payload`, totais), `src/components/producao/explosao/ExplosaoAviamentosSection.tsx` e `ExplosaoInsumosSection.tsx` (`NumberInput` sem `blankZero`), `src/components/producao/cad/types.ts` (`quantidade_separar: number | null`), `tests/unit/explosao-aviamentos.test.ts`, `tests/unit/explosao-insumo-tamanho.test.ts`

- [ ] **Step 1: fixture + lib pura.** `CASOS_GRUPO: {nome, linhas: (number|null)[], valor: number|null}[]`: `[null]`→null; `[null, null]`→null; `[0]`→0; `[164.32]`→164.32; `[10, 0]`→10; `[null, 5]`→5; `[0, null]`→0. `src/lib/explosao-conferencia.ts`:
```ts
// "A separar/a enviar" da Explosão: vazio (null) = ninguém conferiu; número (inclusive 0) = conferido. Espelho SQL: _explosao_exige_conferencia.
export type Conferido = number | null;
/** Valor do grupo aviamento × variante: vazio só se TODAS as linhas do CAD estão vazias; senão a soma (vazio conta 0). */
export function valorDoGrupo(linhas: readonly (number | string | null | undefined)[]): Conferido {
  if (linhas.length === 0 || linhas.every((v) => v == null)) return null;
  return linhas.reduce<number>((s, v) => s + (Number(v) || 0), 0);
}
/** Texto do campo → valor: "" = vazio; número negativo vira 0. */
export function conferidoDeTexto(txt: string): Conferido {
  const t = txt.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.max(0, n) : null;
}
/** Soma para os totais da tela: vazio conta 0. */
export const somaConferidos = (vs: readonly Conferido[]): number => vs.reduce<number>((s, v) => s + (v ?? 0), 0);
/** Linhas ainda sem conferência (para o aviso e o bloqueio do envio). */
export function semConferencia<T extends { valor: Conferido; conferivel?: boolean }>(linhas: readonly T[]): T[] {
  return linhas.filter((l) => l.conferivel !== false && l.valor == null);
}
```
- [ ] **Step 2: testes que falham.** `explosao-conferencia.test.ts` percorre `CASOS_GRUPO` e cobre `conferidoDeTexto` ("", "0", "12,5" já normalizado para "12.5", "-3"→0, "abc"→null), `somaConferidos`, `semConferencia`. Em `explosao-aviamentos.test.ts`: mapa com a chave = `null` → `aSeparar` null; chave = 0 → 0; chave = 164,32 → 164,32 [RF-3]; **chave AUSENTE → `aSeparar` null e `semLinhaCad: true`** (substitui o caso (e) da Task 2); `totalSeparar` soma vazio como 0. Em `explosao-insumo-tamanho.test.ts`: `quantidade_enviar` null → `aEnviar` null **com a necessária calculada** (substitui o caso (d) da Task 3); 0 → 0; 100 → 100. Rodar os 3 arquivos → FALHA.
- [ ] **Step 3: libs.** `agruparAviamentosExplosao`: o 3º parâmetro vira `Map<string, number | null>`; `aSeparar: number | null` = o valor do mapa (sem `?? quantidade`); campo novo `semLinhaCad: boolean` (chave ausente). `linhaInsumoExplosao`: `aEnviar = salvo` (nos 2 ramos). Atualizar os comentários do topo dos 2 arquivos (o "default = necessária" acabou).
- [ ] **Step 4: ExplosaoDetail.** `separarPorVariante`: agrupar as linhas de `cadAviamentosSeparar` por chave e usar `valorDoGrupo` (hoje `Number(c.quantidade_separar ?? 0)` somado). Estados `aviSeparar`/`etiEnviar` e os 2 blobs do 3-vias: `Record<string, number | null>`; `freshAviBlob` por `valorDoGrupo`, `freshEtiBlob[e.id] = e.quantidade_enviar == null ? null : Number(e.quantidade_enviar)`; semente dos insumos `init[l.id] = l.aEnviar` (sem `?? 0`). `updateAviSeparar`/`updateEtiEnviar` aceitam `number | null`. Payload: `{ aviamento_id, variante_aviamento_id, quantidade_separar: l.aSeparar, fmt: 2 }` e `{ id, quantidade_enviar: l.aEnviar, fmt: 2 }` (o `null` vai como `null`; grupo com `semLinhaCad` NÃO entra no payload). Totais (`totalSeparar`, `totalAviamentos`, `totalInsumos`) por `somaConferidos`. `aviamentosPrint`: `quantidade_separar: l.aSeparar` (pode ser null). Conferir `mergeDraft` (`src/lib/colab/merge.ts`) com um teste: base `{a: null}`, fresh `{a: 0}`, seção não tocada → adota 0; tocada com meu `5` → conflito.
- [ ] **Step 5: campos.** Nos 2 blocos: tirar `blankZero`; `value={l.aSeparar ?? ""}`; `onChange={(e) => onChange(conferidoDeTexto(e.target.value))}`; `placeholder="—"`. Grupo com `semLinhaCad`: campo `disabled` + `InfoHover` "Salve o card no Planejamento para criar esta linha." (`conferivel: false`).
- [ ] **Step 6:** os 3 arquivos de teste passam; `npx vitest run tests/unit/explosao-teclado.test.ts tests/unit/planejamento-envio-explosao.test.ts tests/unit/_fix_hidratacao` verdes; conferir à mão (porta própria do executor, NUNCA 5173/5190, banco local) um card da Explosão: os números gravados aparecem iguais, apagar um campo e Salvar ainda grava 0 (o banco ainda é o antigo — esperado até a Task 6).
- [ ] **Step 7:** build + tsc + commit `feat(explosao): "a separar/a enviar" distingue vazio de 0 (sem pré-preencher)`.

**Pronto quando:** nenhum `?? quantidade`/`?? 0` sobra nos caminhos do "a separar/a enviar" (`grep -n "aSeparar\|aEnviar" src/lib/explosao-aviamentos.ts src/lib/insumo-tamanho.ts src/components/producao/explosao/ExplosaoDetail.tsx`), e valor gravado sai da tela e do payload idêntico [RF-3].

### Task 6 (REESCRITA — decisão E2): migration `20261231420000_explosao_conferencia`

**Revisão:** Opus. **Depende de:** harness da Task 7 (`lossg-helpers.ts` + gancho `LOSSG_TXN`) — fazer o Step 1 da Task 7 antes. **Spec:** §12.4.

**Files:**
- Create: `supabase/migrations/20261231420000_explosao_conferencia.sql`, `supabase/rollback/20261231420000_explosao_conferencia_down.sql`, `supabase/rollback/20261231420000_explosao_conferencia_down_drop.sql`, `tests/integration/explosao-conferencia.test.ts`
- Modify: `tests/integration/explosao-rpc-unica.test.ts`, `explosao-aviamento-separar.test.ts`, `explosao-envio.test.ts`, `explosao-envio-consumo-zero.test.ts` (só o que o formato novo exigir)

- [ ] **Step 1: testes que falham** (`explosao-conferencia.test.ts`, usuário COMUM com `producao_explosao`, card de teste com 2 aviamentos — um deles par repetido — e 2 insumos):
  - Salvar (`_enviar: false`) com `{quantidade_separar: null, fmt: 2}` → todas as linhas do grupo ficam NULL; com `0` → 1ª linha 0 e demais 0; com `12.5` → 1ª 12,5 e demais 0; insumo `null` → NULL, `0` → 0.
  - `_explosao_exige_conferencia(cad)`: com 1 grupo e 1 insumo vazios → P0001, mensagem `explosao_sem_conferencia: aviamentos=1 insumos=1`, DETAIL com os ids; tudo conferido (inclusive com 0) → não levanta; CAD sem linhas (revenda de BOM vazio) → não levanta; insumo NULL com `enviar_por_tamanho` preenchido → não conta.
  - `salvar_explosao(_enviar: true)` com linha vazia → P0001, **`cad.enviado_corte` continua false, `estoque_tecido_baixas` sem linha nova e o que veio no payload NÃO ficou gravado** (transação inteira desfeita); com tudo conferido → envia. `baixar_estoque_tecido_corte` com linha vazia → mesmo P0001.
  - Aba velha: item SEM `fmt` com número para grupo/linha vazio → P0001 `explosao_versao_antiga: …`; item sem `fmt` em linha que já tem número → grava (como hoje); item sem `fmt` e sem a chave de quantidade em linha vazia → não mexe.
  - Auditoria: Salvar que muda 1 aviamento (vazio → 0) e 1 insumo (100 → 80) grava 1 linha em `audit_log` (`entidade = 'Explosão'`, `tabela = 'cad'`, `registro_id` = modelo, `user_id` = quem salvou, `dados` com os 2 de/para; vazio = `null`); Salvar sem mudança não grava.
  - Chave: `select public._explosao_semente_vazia()` = false; `has_function_privilege` false para `anon` e `authenticated` nos 2 helpers.
  - Anti-drift (lista EXATA): `select proname from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ '_baixar_estoque_tecido_corte_core'` devolve hoje 5 nomes. Os 2 que CHAMAM o core — `salvar_explosao` e `baixar_estoque_tecido_corte` — têm de citar `_explosao_exige_conferencia`. Os outros 3 só o citam em comentário/texto e ficam numa lista branca escrita no teste: `_peca_teste_tecido_baixar`, `_plan_tecido_vinculos_detalhe_core`, `_reverter_corte_tecido_core`. Nome novo na consulta = o teste falha e manda classificar.
  - Fixture `CASOS_GRUPO` (Task 5): para cada caso, montar as linhas e conferir que o helper trata o grupo como vazio exatamente quando `valor === null`.
  - Ida 2× idempotente; guarda recusa texto estranho (`lossg420_fn`); `_down` devolve os 4 md5 ANTES e deixa os 2 helpers inertes; `_down_drop` apaga os helpers.
- [ ] **Step 2: migration** (gerador por troca exata sobre o `pg_get_functiondef` vivo; ANTES: `_salvar_explosao_aviamento_separar_core` `8a80a182…`, `_salvar_explosao_etiqueta_enviar_core` `3eae6b9b…`, `salvar_explosao` `c64e79a7…`, `baixar_estoque_tecido_corte` `599d3e6f…`):
```sql
CREATE OR REPLACE FUNCTION public._explosao_semente_vazia() RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$ SELECT false $$;

CREATE OR REPLACE FUNCTION public._explosao_exige_conferencia(_cad_id uuid) RETURNS void
  LANGUAGE plpgsql SET search_path TO 'public' AS $fn$
DECLARE v_avi jsonb; v_etq jsonb;
BEGIN
  SELECT jsonb_agg(jsonb_build_object('aviamento_id', g.aviamento_id, 'variante_aviamento_id', g.variante_aviamento_id))
    INTO v_avi
    FROM (SELECT ca.aviamento_id, ca.variante_aviamento_id
            FROM public.cad_aviamentos ca
           WHERE ca.cad_id = _cad_id AND ca.aviamento_id IS NOT NULL
           GROUP BY 1, 2
          HAVING count(ca.quantidade_separar) = 0) g;
  SELECT jsonb_agg(ce.id) INTO v_etq
    FROM public.cad_etiquetas ce
   WHERE ce.cad_id = _cad_id AND ce.quantidade_enviar IS NULL
     AND coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb;
  IF v_avi IS NOT NULL OR v_etq IS NOT NULL THEN
    RAISE EXCEPTION 'explosao_sem_conferencia: aviamentos=% insumos=%',
      coalesce(jsonb_array_length(v_avi), 0), coalesce(jsonb_array_length(v_etq), 0)
      USING ERRCODE = 'P0001',
            DETAIL = jsonb_build_object('aviamentos', coalesce(v_avi, '[]'::jsonb), 'insumos', coalesce(v_etq, '[]'::jsonb))::text;
  END IF;
END $fn$;
REVOKE EXECUTE ON FUNCTION public._explosao_semente_vazia() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._explosao_exige_conferencia(uuid) FROM PUBLIC, anon, authenticated;
```
  Core do aviamento (corpo novo do laço):
```sql
      v_avi := NULLIF(it->>'aviamento_id','')::uuid;
      v_var := NULLIF(it->>'variante_aviamento_id','')::uuid;
      IF v_avi IS NULL OR NOT (it ? 'quantidade_separar') THEN CONTINUE; END IF;
      v_val := CASE WHEN (it->>'quantidade_separar') IS NULL THEN NULL   -- JSON null = vazio (GREATEST(NULL, 0) daria 0)
                    ELSE GREATEST((it->>'quantidade_separar')::numeric, 0) END;
      SELECT id INTO v_first FROM public.cad_aviamentos
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
       ORDER BY numero NULLS LAST, id LIMIT 1;
      IF v_first IS NULL THEN CONTINUE; END IF;
      IF NOT (it ? 'fmt') THEN  -- aba antiga: nunca confere linha vazia (ela mostra a necessaria como se fosse valor)
        IF v_val IS NULL THEN CONTINUE; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.cad_aviamentos
                        WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
                          AND quantidade_separar IS NOT NULL) THEN
          RAISE EXCEPTION 'explosao_versao_antiga: recarregue a pagina para conferir as quantidades desta Explosao' USING ERRCODE = 'P0001';
        END IF;
      END IF;
      UPDATE public.cad_aviamentos
         SET quantidade_separar = CASE WHEN v_val IS NULL THEN NULL WHEN id = v_first THEN v_val ELSE 0 END
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
         AND quantidade_separar IS DISTINCT FROM (CASE WHEN v_val IS NULL THEN NULL WHEN id = v_first THEN v_val ELSE 0 END);
```
  (o `IS DISTINCT FROM` evita escrita à toa: sem ele o `rev` do CAD e o log de estoque andariam em todo Salvar.) Core do insumo: o mesmo desenho por `id` (`NOT (it ? 'quantidade_enviar')` → CONTINUE; sem `fmt` e linha NULL com número → `explosao_versao_antiga`; `UPDATE … WHERE … AND quantidade_enviar IS DISTINCT FROM v_val`). Atenção: `GREATEST(NULL, 0)` no Postgres devolve 0 — por isso o `CASE`; o teste "null grava NULL" do Step 1 cobre.
  `salvar_explosao`: antes dos cores, `v_antes := public._explosao_foto(_cad_id)`; depois deles, diff com a foto nova → `PERFORM public._audit_evento_secao(v_modelo, v_tenant, 'Explosão', 'cad', v_diff)` dentro de `BEGIN … EXCEPTION WHEN OTHERS THEN NULL; END` (a auditoria nunca derruba o Salvar); e `IF _enviar THEN PERFORM public._explosao_exige_conferencia(_cad_id); v_baixa := …`. `_explosao_foto(_cad_id) RETURNS jsonb` (helper novo, EXECUTE revogado dos 3): `{"<nome do aviamento> · <rótulo da variante> — a separar": valor do grupo, "<nome do insumo> · <cor> — a enviar": valor}` (par de insumo repetido ganha o sufixo ` (2)`). `baixar_estoque_tecido_corte`: `PERFORM public._explosao_exige_conferencia(_cad_id);` antes da chamada ao core.
  Cabeçalho, guardas ANTES/DEPOIS, pós-condição (md5, ACL, 1 assinatura por nome), `_down`/`_down_drop` no padrão da frente (Global Constraints). Comentários das funções sem citar helper que elas não chamam.
- [ ] **Step 3:** testes passam; os 4 arquivos `explosao-*` e `f6-explosao-requisitos.test.ts`, `loss-tecido.test.ts`, `saldo-item-regra-core.test.ts`, `urg-a3-mov-log.test.ts` verdes com `LOSSG_TXN=1` (um por vez, `--no-file-parallelism`).
- [ ] **Step 4:** commit `feat(banco): Explosão aceita linha vazia, bloqueia o envio sem conferência e registra na Auditoria (420000)`.

**Pronto quando:** nenhum caminho envia ao PCP com linha vazia (prova = anti-drift + os 2 testes de envio) e a aba velha não consegue transformar vazio em número.

### Task 7: migration `20261231400000_loss_padrao_config` + harness

**Files:**
- Create: `supabase/migrations/20261231400000_loss_padrao_config.sql`, `supabase/rollback/20261231400000_loss_padrao_config_down.sql`, `supabase/rollback/20261231400000_loss_padrao_config_down_drop.sql`, `tests/integration/lossg-helpers.ts`
- Modify: `tests/integration/db.ts` (gancho `LOSSG_TXN=1`, depois do `LOSS_TXN`), `tests/integration/loss-geral.test.ts`, `tests/integration/config-loja-salvar.test.ts` (pino → sucessor)

- [ ] **Step 1: harness.** `lossg-helpers.ts` no molde do `loss-helpers.ts`: `lossgViva(c)`, `aplicaLossg(c)` (aplica as migrations da frente que existirem no disco, na ordem 400000 → 410000 → 420000 → 430000 → 440000 → 450000; viva = no-op), `voltaLossgSePreciso(c)`, `md5LossgSucessor(sig, pinado)`.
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

### Task 11 (OBRIGATÓRIA — D2 decidida + decisão E4): migration `20261231440000_loss_estoque_aviamento`

**Revisão:** Opus. **Depende de:** Task 6. **Spec:** §3.5, §12.5. Uma redefinição SÓ de `_estoque_aviamento_core` (baixa + reserva) e, no MESMO arquivo, o extrato e o log — os 3 textos da baixa mudam juntos ou o extrato deixa de fechar com o físico.

**Files:**
- Create: `supabase/migrations/20261231440000_loss_estoque_aviamento.sql`, `supabase/rollback/20261231440000_loss_estoque_aviamento_down.sql`, `supabase/consultas/lossg_passo0.sql`
- Modify: `tests/integration/loss-geral.test.ts`, `tests/integration/urgd-dados.ts` (sucessor, pelo helper), conferir `estoque-aviamento.test.ts`, `estoque-tecido.test.ts:332`, `urg-a3-extrato-reconcilia.test.ts`, `urg-a3-extrato.test.ts:505-527`, `urg-a3-mov-log.test.ts:222`, `cq-tecido-estoque.test.ts`

- [ ] **Step 1: testes que falham** (`describe("440000 estoque de aviamento")`):
  - **Baixa só do informado:** CAD cortado de teste com 3 linhas — `separar = 12` → baixa 12; `separar = 0` com planejada 20 → baixa **0** (ANTES: 20); `separar = NULL` com planejada 20 → baixa **0** (ANTES: 20).
  - **Nada muda nos dados reais:** para TODAS as linhas de `_estoque_aviamento_core(loja)` da Ave Rara, `recebido`, `baixa`, `fisico` e `prev_receb` idênticos ao ANTES (cópia `pg_temp` do texto do `_down`, padrão `plan-tecido-reserva-outras`); Σ baixa dos CADs cortados = 28.663,92.
  - **Reserva (D2):** card de teste com aviamento consumo 2, loss 5, grade 10, não cortado → `reservado` 21 (era 20); loss NULL → 20; card reprovado e card cortado não reservam (como hoje); Ave Rara: Σ `reservado` = 355.061,75 (hoje 338.801,03) e `previsto` cai o mesmo tanto, linha a linha.
  - **Extrato:** `urg-a3-extrato-reconcilia` verde (saldo final = físico em todos os itens); no CAD de teste acima o extrato mostra a saída 12 e nada das linhas 0/NULL.
  - **Log:** em CAD cortado, `UPDATE` de `quantidade_separar` NULL → 7 grava 1 linha em `estoque_mov_log` (antes 0, depois 7); 7 → 0 grava (7 → 0); 0 → NULL não grava (0 = 0). Os 3 textos da baixa são iguais (regex sobre `prosrc` do core, do extrato e do log: nenhum `NULLIF(…quantidade_separar` sobra).
  - **Guarda de dados:** criar na txn uma linha em CAD cortado com `separar = 0` e planejada 5 e rodar a ida → P0001 `lossg_baixa_mudaria: 1 linhas`, os 3 md5 intactos.
  - `_down` devolve `439093c8…`, `2c0a9988…`, `aa7c2693…`; com a 440000 viva os inversos `20261103199200_down`/`199300_down` recusam.
- [ ] **Step 2: migration** (troca exata; ANTES `439093c8…`, `2c0a9988…`, `aa7c2693…`). Antes de qualquer `CREATE OR REPLACE`:
```sql
DO $$ DECLARE n bigint; BEGIN
  SELECT count(*) INTO n FROM public.cad_aviamentos ca JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
   WHERE COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0);
  IF n > 0 THEN RAISE EXCEPTION 'lossg_baixa_mudaria: % linhas', n USING ERRCODE = 'P0001'; END IF;
END $$;
```
  Trocas: `COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0)` → `COALESCE(ca.quantidade_separar, 0)` no core (1×) e no extrato (1×); `COALESCE(NULLIF(x.quantidade_separar, 0), x.quantidade_enviar, 0)` → `COALESCE(x.quantidade_separar, 0)` no log (6× — o gerador confere a contagem exata); e em `reserva_modelo` `SUM(COALESCE(ma.consumo, 0) * COALESCE(mg.gt, 0)) AS tot` → `SUM(public._plan_tecido_metros_variante(ma.consumo, ma.loss_percent, mg.gt, 1)) AS tot`. ACL igual (EXECUTE revogado dos 3 nos cores — conferir com `has_function_privilege`). **Repino do extrato (obrigatório):** o cabeçalho traz as 3 linhas `--   public._estoque_<tecido|aviamento|etiqueta>_core(uuid)  (espelhado; exigido) <md5>` (aviamento = md5 DEPOIS; tecido e etiqueta = md5 vivos, iguais aos da `20261224200000`) — o anti-drift `urg-a3-extrato.test.ts:505-527` lê o pino da migration MAIS NOVA que tiver as 3 linhas. Rodar `supabase/consultas/urg_r3_extrato_varredura.sql` (esperado 0). A `20261103177000` NÃO é regerada (a guarda de md5 dela só roda na ida, já aplicada; o extrato de aviamento é redefinido AQUI).
- [ ] **Step 3: Passo 0** (`supabase/consultas/lossg_passo0.sql`, só leitura, 1 linha): `nulos_aviamento`, `nulos_insumo` (esperado 0 e 0), `baixa_mudaria` (a consulta da guarda; esperado 0), `baixa_antiga`, `baixa_nova` (iguais), `zero_com_planejada_nao_cortado` (aviamento em CAD NÃO cortado com `quantidade_separar = 0` e planejada > 0; cópia = 0 — se produção tiver, são zeros digitados quando a tela mostrava 0 como vazio e o estoque baixava a planejada: com a regra nova vão baixar 0; levar a lista ao dono antes de seguir), `lojas_com_requisito_separar_enviar` (informativo). **PARE o deploy se `baixa_mudaria > 0` ou se houver nulo em CAD cortado** e leve o número ao dono — seria estoque mudando sozinho.
- [ ] **Step 4:** testes passam; os arquivos da lista verdes com `LOSSG_TXN=1`, um por vez.
- [ ] **Step 5:** commit `feat(banco): estoque de aviamento baixa só o informado e reserva com a perda (440000)`.

**Pronto quando:** extrato = físico em todos os itens, baixa real idêntica ao ANTES e 0 digitado baixa 0.

### Task 12: Manual

**Files:**
- Modify: `src/lib/manual/conteudo/entrada-saida.ts` (`:26-27`, `:33`, `:57-58`; "Reservado" e a baixa do Estoque de Aviamento), `src/lib/manual/conteudo/criacao.ts` (`:156`; `:194-195`), `src/lib/manual/conteudo/cadastro.ts` (`:460`, `:490`), seção da Config da Loja (localizar com `grep -n "Insumos padr" src/lib/manual/conteudo/*.ts`)
- Create: `tests/unit/manual-loss-geral.test.ts`

- [ ] **Step 1: teste que falha:** o texto da Explosão cita a perda na quantidade necessária, diz que o "a separar/a enviar" **nasce vazio**, que **0 quer dizer "conferi e não vai"**, que **"Usar planejada"** existe nos 3 blocos e copia a necessária já com a perda, que **o envio não sai com linha sem conferir** e que só o que foi informado dá baixa; nenhuma frase diz mais "a necessidade já vem preenchida/ajuste se precisar"; o Estoque de Aviamento diz que o Reservado conta a perda; a Config da Loja tem o campo "% Loss padrão" com "linhas novas"; nenhuma frase promete mudar o que já existe.
- [ ] **Step 2: escrever** em português simples, frases curtas (ex.: "A quantidade necessária já conta a perda: consumo × peças × (1 + perda). O 'a separar' chega vazio: digite o que vai sair, ou clique em 'Usar planejada'. Se um item não vai, digite 0. Linha vazia quer dizer que ninguém conferiu, e o envio não sai. Só o que você informou sai do estoque.").
- [ ] **Step 3:** `manual-estrutura.test.ts` e os demais `manual-*.test.ts` verdes; commit `docs(manual): perda na quantidade necessária e % Loss padrão`.

### Task 13: Fecho — pinos, CLAUDE.md, kit, verificação e revisão final

**Files:**
- Modify: `CLAUDE.md` (bloco novo logo após o do Deploy A2: regra, fonte única, migrations/ordem/volta, pinos que recusam, "colunas-base do CAD sem loss", "CAD não recebe o padrão", **"vazio ≠ 0 no a separar/a enviar; NULL = ninguém conferiu", "só a Explosão grava número nessas 2 colunas — gravador novo preserva", "toda função que chama `_baixar_estoque_tecido_corte_core` chama `_explosao_exige_conferencia`", "a baixa de aviamento existe em 3 textos", a chave e o deploy em 2 tempos**; e corrigir a invariante 4 ("baixa ← cad_aviamentos") e a frase do extrato sobre a Explosão; e corrigir o que diz que mexer no core de aviamento exige regerar a 177000, se a nota estiver lá), comentários velhos que dizem que o `_enviar…` cria `cad_etiquetas` (`explosao-aviamentos.ts`, `ficha-cad.ts:418`)
- Create: kit do deploy (nascido do `savepoints/deploy-a2-loss-foto/kit/`; `repin.sh` gera os pinos; Passo 0 lista TODA migration prod → HEAD)

- [ ] **Step 1:** `grep -rl` de cada md5 ANTES em `tests/` e confirmar que todo pino aceita o sucessor (nenhum número trocado à mão).
- [ ] **Step 2:** suíte unit inteira = baseline da Task 0; integração dos arquivos tocados, um por vez, com e sem `LOSSG_TXN=1`; `npm run build`; `npx tsc --noEmit`.
- [ ] **Step 3:** ensaio de ida e volta na cópia, por transação revertida: `400000 → 410000 → 420000 → 430000 → 440000 → 450000` e a volta LIFO; conferir que nenhum dado mudou (`select loss_percent, count(*)` das 4 tabelas; Σ e contagem de NULL de `quantidade_separar`/`quantidade_enviar` do CAD; Σ `baixa` do core de aviamento e de insumo). Rodar `supabase/consultas/lossg_passo0.sql` na cópia (0, 0, 0). Kit: Passo 0 com essa consulta e a ordem em 2 tempos (banco → site → 450000), com a volta `450000_down → site → resto`.
- [ ] **Step 4:** revisão final (Opus) com o diff da branch; resolver os achados; só então avisar o coordenador para a prévia 5190 e o card do painel (85 % até o dono conferir e o deploy sair).

### Task 14 (NOVA — decisões E1/E4): migration `20261231430000_explosao_gravadores`

**Revisão:** Opus. **Depende de:** Task 6 (a chave nasce lá). **Spec:** §12.3 (R3, R4, R5), §12.6. Regra de ouro: **com a chave desligada, as 5 funções se comportam byte a byte como hoje.**

**Files:**
- Create: `supabase/migrations/20261231430000_explosao_gravadores.sql`, `supabase/rollback/20261231430000_explosao_gravadores_down.sql`, `tests/integration/explosao-gravadores.test.ts`
- Modify: `tests/integration/lossg-helpers.ts` (`comChaveLigada(c, fn)`: dentro da txn, `CREATE OR REPLACE` da chave devolvendo true, roda `fn`), `tests/integration/e1-dados.ts` e `tests/integration/fechamento-guarda-preco.test.ts` (pinos → sucessor, pelo helper)

- [ ] **Step 1: testes que falham** (`explosao-gravadores.test.ts`):
  - **Chave desligada = hoje:** para cada uma das 5 funções, rodar o MESMO cenário com o texto ANTES (cópia `pg_temp`) e com o novo e comparar `cad_aviamentos`/`cad_etiquetas` linha a linha (Salvar do Sheet num CAD com números; envio com CAD novo e com CAD existente; recebimento 1ª vez e repetido).
  - **Chave ligada — envio (R3):** card sem CAD → `quantidade_enviar` = `ROUND(consumo × Σ tamanhos, 4)` e `quantidade_separar` **NULL**; card com CAD não cortado e `enviado_cad` false, linhas com número → depois do envio as 2 colunas NULL, `quantidade_enviar`/`quantidade_planejada` (planejadas) intactas, e 1 linha de Auditoria ("Explosão", de = número, para = `null`, autor = quem enviou); CAD **cortado** → nada muda; card que já está com `enviado_cad` true (envio repetido) → nada muda.
  - **Chave ligada — Salvar do Sheet (R5):** CAD com grupo A = 12 (par repetido: 12 e 0), grupo B = NULL, insumo X = 0, insumo Y = 80; payload manda sementes diferentes para todos + 1 aviamento novo C + 1 insumo novo Z e tira o insumo Y → depois: A = 12/0, B = NULL, X = 0, C = NULL, Z = NULL, Y sumiu **e está no diff da Auditoria do CAD** (`"… — a enviar": {de: 80, para: null}`); as planejadas = as do payload; `enviar_por_tamanho` preservado. CAD cortado: Σ `baixa` do core idêntica antes/depois do Salvar, por item; o `estoque_mov_log` GANHA linhas (o `fn_estoque_mov_log` dispara no DELETE — "sai" — e no INSERT — "entra" — de CAD cortado, como já acontece hoje a cada Salvar do Sheet), mas a soma `depois − antes` por item é 0 e o extrato continua = físico (`urg-a3-extrato-reconcilia`). Par repetido de insumo com valores diferentes: depois de 3 Salvar seguidos o multiconjunto de valores do par é o mesmo.
  - **Chave ligada — recebimento (R5):** 1º recebimento → `quantidade_enviar` NULL e planejada calculada; conferir 30; receber de novo com outra quantidade → planejada nova, "a enviar" continua 30; insumo novo no BOM → NULL.
  - Guardas (`lossg430_fn`), ida idempotente, `_down` devolve os 5 md5 ANTES (`7a44c25f…`, `8127c969…`, `632059dd…`, `61928b34…`, `c7cc50cf…`); com a 430000 viva os inversos `20261231176000_down` e `20261221150000_down` recusam.
- [ ] **Step 2: migration** (troca exata sobre os vivos):
  - `_salvar_cad_completo_core`: logo ANTES do `DELETE FROM public.cad_tecidos` (corpo linha 103), 2 fotos em variáveis novas — `v_conf_avi jsonb` = `{"<aviamento_id>|<variante ou vazio>": Σ ou null}` (null = grupo todo NULL; mesma regra do helper da 420000) e `v_conf_etq jsonb` = `{"<etiqueta_id>|<cor ou vazio>": [{"q": quantidade_enviar, "t": enviar_por_tamanho}, …]}`, a lista do par ordenada por `consumo, quantidade_enviar NULLS LAST, id`. ⚠️ **Não existe "ordem da linha" estável em `cad_etiquetas`:** todo gravador faz DELETE + INSERT na mesma transação e `created_at` = `now()` é igual para todas (286 casos de `created_at` repetido no mesmo CAD na cópia) — `row_number() … ORDER BY created_at, id` embaralharia os valores a cada Salvar. Por isso o par é (insumo, cor) e, dentro dele, as linhas novas (ordenadas por `consumo` e pela posição no payload) recebem os valores da lista NA ORDEM; linha nova a mais = NULL; valor da foto que sobrou com número = Auditoria. Na cópia há 19 pares repetidos, 18 com o MESMO consumo e 0 com "a enviar" diferente entre as linhas — as linhas iguais são intercambiáveis. No `INSERT` dos aviamentos (linha 193), o 6º valor vira
```sql
CASE WHEN NOT public._explosao_semente_vazia() THEN COALESCE((a->>'quantidade_separar')::numeric, 0)
     WHEN NOT (v_conf_avi ? v_k) OR (v_conf_avi->>v_k) IS NULL THEN NULL          -- par novo, ou grupo vazio
     WHEN v_primeira THEN (v_conf_avi->>v_k)::numeric ELSE 0 END                 -- 1a linha do grupo leva o valor
```
  (`v_k` = chave da linha; `v_primeira` = 1ª ocorrência da chave neste laço — controlar com um `jsonb` de chaves já vistas). No dos insumos (linha 202), `quantidade_enviar` e `enviar_por_tamanho` saem da lista do par, na ordem (contador por par num `jsonb` local); sem foto = NULL e `'{}'`. Pares da foto com número que não reapareceram entram no `v_aud_diff` (a função já chama `_audit_evento_secao` na linha 272).
  - `_enviar_modelo_para_cad_core`: no INSERT do CAD novo (linhas 153-161), o 2º `ROUND(COALESCE(ra.consumo, 0) * v_grade_total, 4)` vira `CASE WHEN public._explosao_semente_vazia() THEN NULL ELSE ROUND(…) END`; no caminho "CAD já existe" (linhas 88-99), ANTES do `UPDATE public.modelos SET enviado_cad = true`: se a chave está ligada, o card ainda NÃO está com `enviado_cad` true e o CAD não está cortado → foto (`_explosao_foto`), `UPDATE cad_aviamentos SET quantidade_separar = NULL WHERE cad_id = … AND quantidade_separar IS NOT NULL`, idem `cad_etiquetas.quantidade_enviar` (e `enviar_por_tamanho = '{}'`), e Auditoria do que tinha número. Respeitar a ORDEM DE TRAVAS do card (CLAUDE.md, inv. 8): este trecho roda depois das 2 advisory e antes de `modelos`.
  - 3 `_receber_*`: foto por par antes do `DELETE FROM cad_etiquetas`; no `INSERT … SELECT`, a 6ª coluna vira `CASE WHEN NOT public._explosao_semente_vazia() THEN <expressão de hoje> ELSE <valor da foto pelo par e ordem, ou NULL> END` (mesma regra do par do Sheet: lista por (insumo, cor) ordenada por `consumo, quantidade_enviar NULLS LAST, id`, consumida na ordem `me.consumo, me.ordem, me.id` — conferir o nome da coluna de ordem de `modelo_etiquetas`; NUNCA `created_at` do CAD).
- [ ] **Step 3:** testes passam; `explosao-envio*.test.ts`, `explosao-rpc-unica.test.ts`, `e1-*.test.ts` que citam o CAD, `produto-acabado.test.ts`, `urg-r13-*receber*`, `fechamento-guarda-preco.test.ts`, `urgb-r4-servicos-da-mo*` verdes com `LOSSG_TXN=1`, um por vez.
- [ ] **Step 4:** commit `feat(banco): card chega vazio à Explosão e o Salvar do Sheet/recebimento preservam a conferência (430000, atrás da chave)`.

**Pronto quando:** chave desligada = idêntico ao ANTES (provado); chave ligada = nenhum gravador fora da Explosão cria número nem apaga número sem Auditoria.

### Task 15 (NOVA — decisões E2/E3): Explosão — "Usar planejada" em aviamentos e insumos + bloqueio do envio na tela

**Revisão:** Sonnet. **Depende de:** Tasks 5 e 6. **Spec:** §12.3 (R6, R8), §12.7.

**Files:**
- Modify: `src/lib/explosao-conferencia.ts` (`planejadaParaUsar`, `nomesSemConferencia`), `src/components/producao/explosao/ExplosaoDetail.tsx` (4 ações + diálogo de envio + tratamento do erro), `ExplosaoAviamentosSection.tsx`, `ExplosaoInsumosSection.tsx` (botões, destaque), `src/lib/erro-mensagem.ts` (2 traduções), `tests/unit/explosao-conferencia.test.ts`
- Create: `tests/unit/explosao-usar-planejada.test.ts`, `tests/unit/erro-mensagem-explosao-conferencia.test.ts`

- [ ] **Step 1: testes que falham.** `planejadaParaUsar(necessaria)`: 172,536 → 172,54; 48,048 → 48,05; 0 → 0; `null` (BOM carregando) → `null`. Ação por linha: só a linha clicada muda, e marca a seção como tocada; "em tudo": todas as linhas conferíveis do bloco recebem a planejada (sobrescreve, como o tecido); nenhuma das duas roda com necessária `null`. `nomesSemConferencia`: devolve "ELÁSTICO 2CM · Preto", "ETIQUETA X · Branco" na ordem da tela. Erros: `{code: "P0001", message: "explosao_sem_conferencia: aviamentos=2 insumos=1"}` → "Faltam conferir 2 aviamentos e 1 insumo. Preencha o 'a separar/a enviar' de cada linha (0 = não vai) e envie de novo."; `explosao_versao_antiga: …` → "Esta tela está desatualizada. Recarregue a página para conferir as quantidades."; singular/plural e só um dos dois tipos.
- [ ] **Step 2: botões.** Nos 2 blocos, copiar o desenho do `ExplosaoMetragemSection.tsx` (botão "Usar planejada em tudo" no cabeçalho, `:56-59`; "Usar planejada" por linha, `:94-96`/`:206-208`), só com `editing` e `disabled` quando a necessária da linha é `null`. Props novas: `onUsarPlanejadaLinha(chave)` e `onUsarPlanejadaTudo()`; no `ExplosaoDetail`, `usarPlanejadaAviamento`/`usarPlanejadaAviamentosTudo`/`usarPlanejadaInsumo`/`usarPlanejadaInsumosTudo` ao lado de `usarPlanejadaTecido` (ligam `tocouAviRef`/`tocouEtiRef`). O botão do TECIDO não muda.
- [ ] **Step 3: bloqueio.** `const faltam = useMemo(() => nomesSemConferencia(aviGruposView, insumosView), …)`. No diálogo de confirmação do envio (hoje com o ramo `nadaASeparar`): novo ramo ANTES dos outros — `faltam.length > 0` → texto "Faltam conferir N linha(s): …" (lista; acima de 8, "e mais N"), "Digite a quantidade de cada uma — 0 se não vai — ou use 'Usar planejada'." e SEM o botão de enviar (mesma regra do `nadaASeparar`: `!nadaASeparar && faltam.length === 0`). Linhas vazias com destaque âmbar e `aria-invalid` depois da 1ª tentativa de envio. O **Salvar não bloqueia** (conferência parcial).
- [ ] **Step 4: erro do servidor.** No `onError` do `enviarCorte` (e do Salvar): `explosao_sem_conferencia` → toast traduzido + `invalidateQueries` de `explosao-cad-aviamentos`/`explosao-cad-etiquetas` (outra pessoa pode ter esvaziado); `explosao_versao_antiga` → toast traduzido. Seguir o padrão dos prefixos em `erro-mensagem.ts:214` (`explosao_requisito_faltando:`).
- [ ] **Step 5:** testes passam; conferir à mão na cópia local (com a Task 6 e a 14 aplicadas pelo coordenador na cópia + chave ligada na sessão de teste): card novo chega vazio; Salvar com 1 linha preenchida grava; Enviar mostra as que faltam; "Usar planejada em tudo" + Enviar passa; 0 digitado é aceito e aparece "0".
- [ ] **Step 6:** build + tsc + commit `feat(explosao): "Usar planejada" em aviamentos e insumos e envio bloqueado sem conferência`.

**Pronto quando:** não dá para enviar com linha vazia nem pela tela nem pela API, e a tela diz QUAIS linhas faltam.

### Task 16 (NOVA): fichas impressas — vazio sai em branco

**Revisão:** Sonnet. **Depende de:** Tasks 4 e 5. **Spec:** §12.7. Inverte o `?? planej` da Task 4 nos campos "a enviar" (a PLANEJADA com loss da Task 4 fica).

**Files:**
- Modify: `src/components/producao/cad/useFichaData.ts` (`aviamentos` e `etiquetas`: `quantidade_separar`/`quantidade_enviar` sem `num()` quando nulo), `src/components/producao/cad/types.ts`, `src/components/producao/FichaTecnica.tsx:116-117/163`, `src/components/producao/cad/CadFichaCorte.tsx:216-217/261` (e os ramos por tamanho), `src/lib/ficha-antes-explosao.ts:59-69` (`zerarAEnviar*` → vazio), `src/lib/ficha-comprado.ts:104/116` (`quantidade_enviar`/`quantidade_separar` → `null`), `src/lib/loss-qtd.ts` (`aEnviarInsumoPorTamanho(gravado, planejada)` → `gravado ?? null`)
- Test: `tests/unit/ficha-loss.test.ts`, `tests/unit/ficha-antes-explosao*.test.ts`, `tests/unit/ficha-comprado.test.ts`

- [ ] **Step 1: testes que falham.** Aviamento com `quantidade_separar` null → célula "" (vazia) e planejada com loss intacta; 0 → "0"; 164,32 → "164,32". Insumo "Geral" com `quantidade_enviar` null → ""; por tamanho sem chave em `enviar_por_tamanho` → "" (antes: planejada); com chave → o gravado. Antes da Explosão (interno com CAD não enviado, comprado, sem CAD): "a enviar" vazio em todas as linhas (antes: 0). Renomear `zerarAEnviar*` para `esvaziarAEnviar*` (ajustar os imports).
- [ ] **Step 2: implementar** com um formatador único `fmtOuVazio(v)` (`v == null ? "" : fmt(v)`) nas 2 fichas; totais de "a enviar" (se houver) somam vazio como 0.
- [ ] **Step 3:** testes passam; `ficha-cad-insumo-tamanho.test.ts`, `printaveis*.test.ts` verdes; imprimir 1 Ficha de Corte pela Explosão com 1 linha vazia e conferir o campo em branco.
- [ ] **Step 4:** build + tsc + commit `feat(fichas): "a enviar" sem conferência sai em branco`.

**Pronto quando:** nenhuma ficha imprime número em "a enviar" que ninguém digitou.

### Task 17 (NOVA): migration `20261231450000_explosao_semente_vazia_liga` + ensaio de aba velha

**Revisão:** Opus. **Depende de:** 6, 14, 15, 16 e do SITE novo no ar (no deploy). **Spec:** §12.8.

**Files:**
- Create: `supabase/migrations/20261231450000_explosao_semente_vazia_liga.sql`, `supabase/rollback/20261231450000_explosao_semente_vazia_liga_down.sql`
- Modify: `tests/integration/explosao-gravadores.test.ts`, `tests/integration/lossg-helpers.ts` (ordem de aplicação)

- [ ] **Step 1: testes que falham.** Depois da 450000: `_explosao_semente_vazia()` = true; ponta a ponta — criar card, enviar à Explosão (linhas NULL), `salvar_explosao(_enviar: true)` → `explosao_sem_conferencia`; conferir tudo → envia; baixa = só o digitado. **Aba velha da Explosão:** payload SEM `fmt` com números em card novo → `explosao_versao_antiga`, nada grava. **Aba velha do Sheet:** payload com sementes num CAD conferido → conferência intacta. `_down` volta a false e o envio volta a semear (as linhas NULL que já existem ficam NULL — documentado).
- [ ] **Step 2: migration:** guarda (md5 da chave = o da 420000; as 5 funções da 430000 vivas — senão `lossg450_dep`), `CREATE OR REPLACE … SELECT true`, pós-condição. `_down`: `SELECT false`.
- [ ] **Step 3:** testes passam; commit `feat(banco): cards novos chegam vazios à Explosão (450000 liga a chave)`.

**Pronto quando:** o ensaio completo da ordem do deploy (banco → site → chave) passa na cópia, com a aba velha recusada.

## Ordem de aplicação no deploy (2 tempos)
0. **Passo 0** (`supabase/consultas/lossg_passo0.sql` + md5 ANTES de todas as funções): `nulos_aviamento = 0`, `nulos_insumo = 0`, `baixa_mudaria = 0`. Qualquer um ≠ 0 = PARE.
1. **Banco, 1º tempo:** `400000` (horário calmo: trava de ms em `tenant_config`) → `410000` → `420000` → `430000` → `440000` → **`460000`** (do corvo, outra frente: redefine `salvar_config_loja` POR CIMA da `400000`; entra aqui, antes do SITE). Com a chave desligada o site antigo segue igual; muda só: 0 digitado em aviamento baixa 0, e o Reservado de aviamento sobe 16,3 mil un.
2. **SITE.**
3. **Banco, 2º tempo:** `450000` (liga a chave; qualquer hora). Daqui em diante os cards chegam vazios à Explosão.
**Ida, de ponta a ponta:** `400000` → `410000` → `420000` → `430000` → `440000` → `460000` → SITE → `450000`.
**Nunca** site novo sobre banco velho. **Volta:** `450000_down` → SITE → `460000_down` → `440000_down` → `430000_down` → `420000_down` → `410000_down` → `400000_down` (→ `_down_drop` opcionais, depois, em horário calmo; o da `460000`, se existir, vem antes dos nossos). A `460000` sai ANTES da `400000` (LIFO): enquanto ela estiver viva, o `400000_down` recusa, porque `salvar_config_loja` não está mais no texto do DEPOIS da `400000`. Tudo ANTES do `370000_down`. No harness dos testes (`tests/integration/lossg-helpers.ts`), a `460000` entra como SUCESSORA registrada (`LOSSG_SUCESSORAS`): o apply a coloca depois de todos os blocos, e a volta a desfaz primeiro. O que não volta sozinho: linhas que nasceram vazias continuam vazias (com o site antigo aparecem com a necessária, como antes) e os registros de Auditoria ficam.

## Estimativa
| Task | O quê | Revisão | Tempo de agente |
|---|---|---|---|
| 0 | baseline | — | 20 min |
| 1 | fonte única + fixture | Sonnet | 40 min |
| 2 | Explosão aviamentos (necessária com loss) | Sonnet | 40 min |
| 3 | Explosão insumos (necessária com loss) | Sonnet | 1 h |
| 4 | fichas impressas (planejada com loss) | Sonnet | 1 h 15 |
| 5 | Explosão: vazio ≠ 0 no cliente | Sonnet | 2 h |
| 6 | migration 420000 (vazio, bloqueio, Auditoria, chave) | Opus | 2 h 30 |
| 7 | migration 400000 + harness | Opus | 1 h 30 |
| 8 | campo na Config da Loja | Sonnet | 1 h |
| 9 | 9 pontos de nascimento | Sonnet | 1 h 30 |
| 10 | migration 410000 | Opus | 1 h |
| 11 | migration 440000 (baixa nos 3 textos + reserva) | Opus | 2 h 30 |
| 12 | Manual | Sonnet | 45 min |
| 13 | fecho, kit e revisão final | Opus | 2 h |
| 14 | migration 430000 (5 gravadores atrás da chave) | Opus | 3 h 30 |
| 15 | "Usar planejada" + bloqueio na tela + erros | Sonnet | 1 h 45 |
| 16 | fichas: vazio em branco | Sonnet | 1 h |
| 17 | migration 450000 + ensaio de aba velha | Opus | 45 min |
Total: 18 tarefas, **~25 h 40 de agente** (era ~13 h 30 com tudo), fora as revisões intermediárias (~20–30 min cada; as de banco das Tasks 11 e 14 pedem ~45 min). Feito até agora: 0–4 (~4 h). Faltam ~21 h 45. Paralelo possível depois da 5: trilha Explosão/banco (6 → 14 → 11 → 17) × trilha telas (15, 16) × trilha P2 (7 → 8 → 9 → 10); as migrations da trilha de banco são feitas em série (mesmo harness). Com 3 trilhas: ~11–12 h de relógio.

## Auto-revisão do plano
- Cobertura do spec: §2 itens 1–5 → T2–T4; 6–8 → T14; 10 e 14 → T11; §12.3 R1 → T5/T6, R3–R5 → T14, R6 → T6/T15, R7 → T11, R8 → T15; §12.4 → T6; §12.5 → T11; §12.6 → T14; §12.7 → T5/T15/T16; §12.8 → T17/T13; §12.9 → T6/T12; §3.2 → T1/T3/T4; §4.1 → T7; §4.3 → T9; §4.4 → T10; §4.5 → T9/T10 (testes); §4.6 → T8; §8 → T12; §7 (pinos, ordem, volta) → T6/T7/T10/T11/T13.
- Nomes consistentes: `qtdComLoss`, `fatorLoss`, `fatorPorPar`, `mapaFatorPorPar`, `lossInicial`, `useLossPadrao`, `LOSSG_TXN`, `lossg-helpers.ts`, `loss-qtd-casos.ts`; da Explosão: `explosao-conferencia.ts` (`valorDoGrupo`, `conferidoDeTexto`, `somaConferidos`, `semConferencia`, `planejadaParaUsar`, `nomesSemConferencia`), `explosao-conferencia-casos.ts`, `_explosao_exige_conferencia`, `_explosao_foto`, `_explosao_semente_vazia`, erros `explosao_sem_conferencia:` / `explosao_versao_antiga:` / `lossg_baixa_mudaria:`.
- Pontos a confirmar no código pelo executor (marcados nos passos): assinatura de `metrosVariante`/`clampLoss`; se `montarAviamentosPayload` preserva `loss_percent`; prop do `NumberInput` para vazio = null; se o `CadFichaCorte` da Explosão recebe insumos; onde exatamente o bloco de tecido recebe o 1º artigo em `TecidosBomSecao.tsx`.
- Fora do alcance, mas registrado: `_urg_r1b_enviar_previa`/`_urg_r1b_enviar_rodar` (correção única da R1b; `_rodar` faz UPDATE em `cad_etiquetas.quantidade_enviar`) têm EXECUTE só para `service_role`, nenhuma função as chama e nenhuma tela as usa — não são redefinidas; a Task 13 anota no CLAUDE.md "não rodar de novo: transformaria vazio em número".
- Pontos a confirmar no código pelo executor nas tarefas novas: se a tela de Auditoria precisa de entrada para a entidade "Explosão" no filtro (T6); a coluna de ordem de `modelo_etiquetas` para o `row_number` do par (T14); como o `NumberInput` devolve o campo apagado (`""`) depois de tirar o `blankZero` (T5); se `mergeDraft` compara `null` × `0` como diferentes (T5, com teste).

## Perguntas ao dono (não travam; o plano segue com a recomendação)
- **P1.** Um card que já estava na Explosão, com as quantidades de aviamentos e insumos conferidas, **voltou ao Desenvolvimento e foi reenviado**. As quantidades chegam: **(A, recomendado)** vazias de novo, para conferir outra vez — o card voltou justamente para mudar, e isso evita mandar número velho; o que tinha fica registrado na Auditoria. **(B)** como estavam. O plano está com A; B custa +1 h 30 (o banco precisa de uma marca nova por card).
- **P2 (só registro).** O estoque de insumos não tem a coluna "Reservado" (tecido e aviamento têm), então não há reserva de insumo para "contar a perda". Quer que insumo passe a ter Reservado? Seria uma frente própria; nada muda agora.
