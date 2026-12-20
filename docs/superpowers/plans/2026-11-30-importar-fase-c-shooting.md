# Importar — Fase C: Shooting por cor na reimportação — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps: `- [ ]`.

**Goal:** ao reimportar a planilha do Exportar, as colunas "Shooting" (Sim/Não) e "Data de shooting" (por cor) passam a GRAVAR o shooting por cor (via a RPC `shooting_definir`, já no ar) nos itens que têm Controle de Qualidade; item sem CQ é avisado; a comparação antes→depois mostra o shooting; só envia as cores que mudam.

**Architecture:** SÓ FRONT, sem migration. O adapter do Export captura shooting por cor + a `ordem` (`_variante_ordem` que o Export já emite); um 2º canal (como a Visão Geral) chama `shooting_definir(modelo_id, {ordem:{foto,data}})` por entidade com CQ; o `analisarBanco` lê o `shooting_variantes` atual para o diff e o "só o que muda".

**Tech Stack:** React + TanStack, Vitest (unit + integração txn revertida na cópia 54422). RPC `shooting_definir` reusada (nada no banco).

**Spec:** `docs/superpowers/specs/2026-11-30-importar-fase-c-shooting-design.md`

## Global Constraints
- SÓ front; nenhuma migration; reusa `shooting_definir` (gate Planejamento OU Lançamentos; merge por cor; `sem_cq` não cria CQ).
- Shooting é 2º canal, FORA do `_cabecalho` da `importar_produto_linha` (não é campo de modelos/produto). Grava por entidade que tenha shooting na planilha E CQ.
- Só o formato EXPORT (traz "Shooting"/"Data de shooting" por cor + a ordem). Formato template não tem essas colunas por cor → fora.
- ⚠️ **Corrigido (bloqueante achado na T1):** o arquivo do Export NÃO traz a `ordem` (é chave interna). O shooting da planilha é chaveado por **cor (base+apelido)**; a **Task 2 resolve cor→variante→ordem pelo CADASTRO** (`produto_acabado/importado_variantes`), e só então chama `shooting_definir` por ordem.
- Só envia as cores cujo foto/data DIFEREM do `shooting_variantes` atual (evita bump à toa). Item sem CQ → não envia, avisa "shooting ignorado: sem Controle de Qualidade".
- PT-BR. Commit `git commit --only <arqs> -m "..."` (o `-m` antes da lista; nunca `git add .`), terminando com `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- Gates por task: `npx tsc --noEmit` + `npm run build` + testes da task; suíte só pode sobrar as 2 falhas pré-existentes de `integracao-tela-fonte`.

## Review Focus
1. Item COM CQ: reimportar Export com Shooting=Sim/Data → `shooting_definir` grava foto+data na cor certa (pela ordem).
2. Item SEM CQ (ex. produto novo, ou interno sem CAD): `sem_cq` → nada grava, aviso claro; não quebra as outras entidades.
3. Reimportar sem editar o shooting → nenhuma cor enviada (não bumpa o CQ).
4. Cor da planilha sem `_variante_ordem` (ex. planilha template, ou cor sem ordem) → shooting ignorado, sem erro.
5. Shooting não vaza para o `_cabecalho` da RPC de produto (canal separado).

---

### Task 1: Front — adapter captura shooting por cor + ordem

**Files:**
- Modify: `src/lib/import/export-adapter.ts` (as colunas "Shooting"/"Data de shooting" + `_variante_ordem` por cor)
- Modify: `src/lib/import/types.ts` se precisar de um campo na entidade
- Test: `tests/unit/import-export-adapter.test.ts`

**Interfaces:**
- No adapter, por linha de COR do Export: ler "Shooting" (Sim/Não → bool), "Data de shooting" (dd/mm/aaaa ou ISO → ISO|null) e `_variante_ordem` (a ordem da cor). Montar, por entidade de produto, `shootingPorCor: Record<number, { foto: boolean; data: string|null }>` (ordem → {foto,data}), só com as cores que têm ordem. Anexar à entidade (campo tipo `_shootingImport`).
- Reusar a conversão de data já usada (dd/mm↔ISO); Sim/Não → bool (como o toggle do shooting).
- "Shooting"/"Data de shooting" deixam de ser `_exportSoLeitura` (passam a ser consumidos). As demais só-leitura seguem.
- [ ] Steps: testes (2 cores com Sim/data e Não/sem data → shootingPorCor certo por ordem; cor sem `_variante_ordem` → fora; data vazia → null) → implementar → tsc+build+unit → commit.

### Task 2: Front — ler shooting atual no analisarBanco (diff + só-o-que-muda)

**Files:**
- Modify: `src/lib/import/entities/produto.descriptor.ts` (`analisarBanco` carrega `shooting_variantes` atual do CQ do card, em lote)
- Modify: `src/lib/import/comparar.ts` (ou um helper) para o shooting por cor entrar no diff
- Test: `tests/unit/import-comparar.test.ts`

**Interfaces:**
- `analisarBanco`: 1 leitura em lote de `controle_qualidade` por `cad.modelo_id` dos itens citados (como o Export/`_exportar_produtos_core` faz) → `ItemCadastro.shootingAtual: Record<ordem,{foto,data}> | null` (null = sem CQ). Sem N+1.
- `compararComAlvo` / um `compararShooting(shootingPlanilha, shootingAtual): DiffShooting[]`: por cor, `Shooting: Não→Sim`, `Data de shooting: — → 05/12/2026`; só as que mudam. Se `shootingAtual === null` (sem CQ) → marcar como "não alterável (sem Controle de Qualidade)".
- `camposShootingParaEnviar(diff): Record<ordem,{foto?,data?}>` = só as cores que mudam (p/ a Task 3).
- [ ] Steps: testes (diff por cor; sem CQ → não-alterável; igual ao atual → não entra) → implementar → tsc+build+unit → commit.

### Task 3: Front — canal shooting no envio (engine)

**Files:**
- Modify: `src/lib/import/engine.ts` (ou onde o `importar` por entidade roda), `src/routes/_authenticated/cadastro.importar.tsx` se preciso
- Test: `tests/unit/import-shooting-envio.test.ts` (novo) + `tests/integration/importar-fase-b-e2e.test.ts` (acrescentar caso shooting)

**Interfaces:**
- Depois de gravar o produto/card (ou para item que casa), se a entidade tem `_shootingImport` e o alvo tem CQ: chamar `supabase.rpc("shooting_definir", { _modelo_id, _por_variante: camposShootingParaEnviar(...) })`. `_modelo_id` = o do card (alvo ou recém-criado). Só as cores que mudam.
- Resultado por entidade: sucesso (N cores) / `sem_cq` → status do item ganha um aviso "shooting ignorado: sem Controle de Qualidade" (no `ImportReportItem.motivo`/um campo extra); outro erro ASCII → aviso. NÃO derruba as outras entidades (try por entidade). O shooting é um PASSO À PARTE da gravação do produto: se o produto gravou e o shooting falhou com `sem_cq`, o produto conta como gravado + aviso do shooting.
- Shooting NÃO entra no `_cabecalho` (canal separado) — confirme.
- [ ] Steps: testes (com CQ grava via rpc; sem CQ aviso, produto segue; sem editar não chama; não vaza pro cabecalho) + e2e integração (produto com CQ real → shooting_variantes gravado por cor) → implementar → tsc+build+unit+integração → commit.

### Task 4: Front — comparação mostra shooting + planilha de fora + verificação/manual

**Files:**
- Modify: `src/components/importar/ComparacaoItem.tsx` (linhas de shooting por cor no diff), `src/lib/import/fora.ts` (shooting ignorado entra na planilha de fora? — avaliar: o shooting não é coluna de produto; se ignorado, o item do produto gravou — a planilha de fora é por ENTIDADE não-gravada; shooting ignorado NÃO tira o produto; então o aviso fica só no relato, não na planilha de fora. Documentar.), `src/lib/manual/conteudo/` (Importar: reimportar grava shooting por cor onde há CQ)
- Test: `tests/unit/import-comparacao-render.test.ts`

**Interfaces:**
- `ComparacaoItem`: quando há `DiffShooting`, listar por cor "Shooting (cor X): Não → Sim", "Data (cor X): — → …"; sem CQ → entre os "não alterável" com o motivo.
- Relato final: o aviso de shooting ignorado aparece no item (sem tirar o produto do "gravado").
- Manual + CLAUDE.md (1-2 linhas): reimportar a planilha do Export grava o shooting por cor nos itens com CQ; sem CQ avisa.
- [ ] Steps: teste de render (shooting no diff; sem CQ não-alterável) → implementar → tsc+build+unit → commit. Depois whole-branch Opus.

## Verificação
- Integração (cópia): produto COM CQ → reimportar Export com Shooting/Data → `shooting_variantes` gravado por cor (pela ordem); produto SEM CQ → `sem_cq`, produto gravado + aviso; reimportar sem editar → shooting não chamado.
- Unit: adapter (shooting por cor + ordem), comparar (diff shooting; sem CQ), envio (canal separado; só o que muda), render.
- Prévia 5191: exportar com Shooting/Data → editar → reimportar → ver no diff e no relato; item sem CQ avisado.
- Deploy: SÓ FRONT (sem migration); mesmo lote.
