# Setas ao vivo nas telas de trabalho conjunto — Plano de Implementação (Deploy E, parte e)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** quem está no MESMO registro (card, coleção do Plan. Tecido, Explosão, OC) vê a seta e o nome dos outros, presa ao mesmo campo nas duas janelas, sem pesar e sem vazar para outra loja.

**Architecture:** uma âncora de DOM nova (`src/lib/colab/ancora-dom.ts`) transforma o ponteiro em "campo + fração dentro dele" (ou "contêiner + fração da largura + altura desde o topo do conteúdo") e de volta em ponto da janela. Um componente novo, `CursoresDoRegistro`, montado UMA vez por tela ao lado do `ColabPresenceOverlay` e com o mesmo `scopeRef`, liga `useCursoresAoVivo` (canal privado da T10, sem mudança) ao `CursoresAoVivo` (sem mudança) dentro de um portal fixo no `body`. Nada vai ao banco.

**Tech Stack:** React 19 + TypeScript, Supabase Realtime (presença + broadcast em canal privado), Vitest 4 com happy-dom (`tests/**/*.test.ts`, `createElement`, sem testing-library).

**Spec:** `docs/superpowers/specs/2026-12-27-setas-ao-vivo-telas-design.md` (aprovada pelo dono; leia inteira antes da sua tarefa).

**Worktree / branch:** `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e` (`deploy-e/integra`, base `0aa53449`).

## Global Constraints

- **Sem migration e sem banco novo.** Nenhum arquivo em `supabase/`. A policy `20261231999805` já fecha o canal por loja.
- **Canal privado só pela interface da T10:** `useCursoresAoVivo({ canal })`. Ninguém chama `supabase.channel(` nem escreve `t:...` (o teste `tests/unit/realtime-canais-drift.test.ts` tem de continuar verde, com os mesmos 5 arquivos).
- **Não mudar** `src/hooks/useCursoresAoVivo.ts`, `src/components/shared/CursoresAoVivo.tsx`, `src/lib/mural/ancora.ts`, `src/lib/mural/cursor.ts`, `src/components/mural/*` nem `src/components/shared/ColabPresenceOverlay.tsx`. Se uma tarefa achar que precisa, para e avisa o coordenador.
- **Banco de teste:** só a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt`.
- **Vitest:** sempre com caminho literal e a URL local, por exemplo `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/colab-ancora-dom.test.ts`. Nunca a suíte inteira, nunca glob.
- **Antes de commitar:** `npm run build` sem erro e `npx tsc --noEmit 2>&1 | grep TS2304` vazio.
- **Commit:** `git add -- <arq…> && git commit --only -m "<mensagem>" -- <arq…>`, só com os arquivos da tarefa, rodapé `Co-Authored-By: Claude Sonnet <noreply@anthropic.com>` (ou o modelo que executou). Nunca `stash`, `add -A`, `reset`, `amend` nem `push`.
- **Nunca derrubar** as portas 5190, 5173 e 5191.
- **Textos de tela e do Manual** em português simples, sem travessão e sem jargão. O Manual é atualizado junto (Tarefa 5).
- **Celular:** sem seta. Regra do Mural: `useEhCelular()` (`src/hooks/useEhCelular.ts`) verdadeiro = nenhum canal abre; ponteiro de dedo (`pointerType === "touch"`) nunca envia.
- **Nome da seta:** vem do banco (já é assim no hook). Nada de nome, e-mail ou valor de campo no canal.
- **Somente leitura:** quem só lê vê as setas e aparece para os outros. Não condicionar a `readOnly`/`somenteLeitura`.
- **Revisão:** por tarefa, Sonnet; Tarefa 2 com Opus (toca o canal). Revisão final da frente: Opus.

## Decisões deste plano (o dono pode corrigir)

| Tela | Arquivo que monta o `ColabPresenceOverlay` | `scopeRef` | Registro | `tela` (vai no canal) |
|---|---|---|---|---|
| Sheet do card (Planejamento e Desenvolvimento usam o MESMO) | `src/components/planejamento/PlanejamentoDetail.tsx` | `colabScopeRef` | `modeloId` | `modelo` |
| Sheet antigo do Desenvolvimento (aberto só em leitura por `criacao.desenvolvimento.tsx:1242`) | `src/components/desenvolvimento/ModeloDetailPanel.tsx` | `colabScopeRef` | `modeloId` | `modelo-leitura` |
| Plan. Tecido | `src/components/plan-tecido/PlanTecidoSheet.tsx` | `colabScopeRef` | `colecaoId` | `plan-tecido` |
| Explosão | `src/components/producao/explosao/ExplosaoDetail.tsx` | `colabScopeRef` | `modeloId` | `explosao` |
| OC Tecido (o overlay fica na ROTA, não no `OcTecidoForm`) | `src/routes/_authenticated/entrada-saida.oc-tecido.tsx` | `colabScopeRef` | `ocId` | `oc-tecido` |
| OC Acabado | `src/components/oc-p-acabado/OcPaDialog.tsx` | `colabScopeRef` | `ocId` | `oc-pa` |
| OC Importado | `src/components/oc-p-importado/OcImpDialog.tsx` | `colabScopeRef` | `ocId` | `oc-imp` |

- Nas 7, o `scopeRef` é o contêiner que rola (`overflow-y-auto`). Registro novo (id nulo) = `canal: null` = sem seta.
- Canal lógico: `colab-cursor:<tela>:<id>`. O tópico real fica `t:<loja>:colab-cursor:<tela>:<id>`; `conferirCanal` aceita e a policy casa (1º pedaço `t`, 2º a loja, 3º não vazio).
- `modelo` e `modelo-leitura` são canais SEPARADOS de propósito: é o mesmo card, mas as duas telas têm desenho diferente, e a seta cairia em lugar errado. (Dúvida para o dono no fim.)
- **Chave da âncora:** campo = `c:<path>` (o `path` de `pathDoElemento`: `data-colab-path`, `name:`, `id:` ou `lbl:`), com `dx` e `dy` em fração de 0 a 1 da caixa do campo. Contêiner = `tela`, com `dx` em fração da largura do `scope` e `dy` em px desde o topo do conteúdo rolável (`clientY − topo do scope + scrollTop`).
- **Camada:** portal fixo no `body` (`pointer-events-none fixed inset-0 z-[60]`, o mesmo nível do anel), com o `CursoresAoVivo` dentro; os pontos são da janela (viewport).
- **Peso além do que o hook já faz:** os ouvintes de `pointermove`/`pointerleave` só existem com `outros > 0`; a conta da âncora roda no máximo 1 vez a cada `INTERVALO_CURSOR_MS` (125 ms), sempre com o último ponto; a reposição de quem recebe (scroll em captura, resize, `ResizeObserver` no scope) só liga com `cursores.length > 0`.

## Como alguém fura isto? (respostas que o código tem de cumprir)

1. **Canal de outra loja:** fechado pela policy 999805 (o 2º pedaço do tópico é a loja ativa de quem entra; a loja nunca vem de quem chama). Nada a fazer além de não montar tópico à mão.
2. **Canal de outro registro da MESMA loja:** quem é da loja consegue entrar à mão no canal de um registro que a tela não lhe mostraria. O que vê: ids de usuário e âncoras (nome de campo + frações). Nenhum valor, nenhum nome. Limite aceito, igual ao do Mural (fila item 27); vai escrito em `colaboracao-e-carga.md`.
3. **Id do registro esquisito no nome do canal:** `canalDoRegistro` só aceita id no formato `^[\w-]{1,64}$` (sem `:`), senão `null`.
4. **Chave de âncora malformada vinda da rede:** `lerAncora` (hook) só garante texto até 200 caracteres e números finitos. O `path` vai parar num seletor CSS (`elementoDoPath` só escapa `\` e `"`): uma quebra de linha ou caractere de controle faz o `querySelector` LANÇAR, e o `resolver` roda dentro do render das setas, então derrubaria o Sheet de todo mundo no registro. Regra: `pontoDaAncora` NUNCA lança (`try/catch` → `null`) e recusa antes qualquer `path` com caractere de controle (`/[\u0000-\u001f\u007f]/`).
5. **Frações fora da faixa:** campo com `dx` ou `dy` fora de 0 a 1 = `null`; contêiner com `dx` fora de 0 a 1 ou `dy` < 0 ou > `scope.scrollHeight` = `null`. A seta nunca é desenhada fora do registro.
6. **`data-colab-path` repetido ou com texto estranho na tela de quem ENVIA:** só vira âncora de campo se a ida e volta fecha (`elementoDoPath(path, scope) === elemento`) e a chave cabe em 200 caracteres; senão cai no contêiner. Um `data-colab-path` com o texto `tela` não colide com o contêiner por causa do prefixo `c:`.
7. **Seta por cima do que não é o registro** (rodapé fixo, modal aberto por cima, lista suspensa): ponto fora da área visível do `scope` = `null`; e, se `document.elementFromPoint` existir, o elemento do topo naquele ponto tem de estar dentro do `scope`, senão `null`.

## Review Focus

1. **Campo fechado do lado de quem recebe** (acordeão fechado, aba escondida, `max-md:hidden`): a seta some; nunca cai em outro campo. → teste na Tarefa 1.
2. **Dois campos com o mesmo `data-colab-path`** (linhas de grade): quem envia usa o contêiner, não o 1º campo achado. → teste na Tarefa 1.
3. **Modal ou lista suspensa aberta por cima do Sheet:** a seta dos outros não aparece por cima. → teste na Tarefa 2.
4. **Trocar de registro sem fechar a tela** (abrir outro card): o canal troca e as setas do registro anterior somem na hora. → teste na Tarefa 2.
5. **Eu parado e a outra pessoa também, e eu rolo a tela ou mudo o tamanho da janela:** a seta acompanha o campo. → teste na Tarefa 2.

Fora de teste automático, no roteiro da prévia (Tarefa 5): ponteiro parado sobre campo desabilitado de quem só lê (alguns navegadores não entregam `pointermove` ali; o aceitável é a seta sumir em 5 s, nunca ficar em lugar errado).

---

### Task 1: Âncora de DOM (`ancora-dom.ts`)

**Files:**
- Create: `src/lib/colab/ancora-dom.ts`
- Test: `tests/unit/colab-ancora-dom.test.ts` (`// @vitest-environment happy-dom`; o happy-dom não tem layout, então o teste troca `getBoundingClientRect`, `scrollTop`, `scrollHeight`, `clientWidth` por valores fixos, no molde de `tests/unit/colab-presence-overlay-zindex.test.ts`)

**Interfaces:**
- Consumes: `Ancora`, `Ponto` de `@/lib/mural/ancora`; `pathDoElemento`, `elementoDoPath` de `@/lib/colab/colab-field-path`.
- Produces:
  - `export type TelaCursor = "modelo" | "modelo-leitura" | "plan-tecido" | "explosao" | "oc-tecido" | "oc-pa" | "oc-imp"`
  - `export const CHAVE_TELA = "tela"` e `export const PREFIXO_CAMPO = "c:"`
  - `export function canalDoRegistro(tela: TelaCursor, id: string | null | undefined): string | null`
  - `export function ancoraDoPonteiro(scope: HTMLElement, alvo: Element | null, x: number, y: number): Ancora | null` (`x`, `y` = `clientX`, `clientY`)
  - `export function pontoDaAncora(scope: HTMLElement, a: Ancora): Ponto | null` (ponto da janela; nunca lança)

- [ ] **Step 1: Escrever os testes que falham.** Nomes e o que cada um afirma:
  - `canalDoRegistro`: `("oc-pa", "6f1c…uuid")` → `"colab-cursor:oc-pa:6f1c…uuid"`; `null`, `undefined`, `""`, `"a:b"`, `"x".repeat(65)` → `null`.
  - `campo marcado vira âncora em fração`: campo com `data-colab-path="grade:P"` e caixa `{left:100, top:200, width:200, height:40}`; ponteiro em `(150, 210)` → `{ chave: "c:grade:P", dx: 0.25, dy: 0.25 }`. O alvo pode ser um filho do campo marcado (`closest("[data-colab-path]")`).
  - `campo sem marcação usa o path do rótulo`: `<label>Preço</label><input>` → chave `c:lbl:preço`.
  - `ida e volta fecha em janelas de tamanhos diferentes`: a âncora feita com a caixa 200×40 em (100, 200), resolvida num `scope` cujo mesmo campo está em `{left:40, top:500, width:400, height:80}` → `{ x: 140, y: 520 }`.
  - `path repetido cai no contêiner` (Review Focus 2): dois elementos com o mesmo `data-colab-path`, ponteiro no 2º → `chave === "tela"`.
  - `fora de campo usa o contêiner`: scope `{left:10, top:50, width:800, height:600}`, `scrollTop = 300`, ponteiro `(410, 150)` → `{ chave: "tela", dx: 0.5, dy: 400 }`; resolvido num scope `{left:0, top:0, width:400, height:600}` com `scrollTop = 350` e `scrollHeight = 2000` → `{ x: 200, y: 50 }`.
  - `chave longa demais cai no contêiner`: `data-colab-path` com 250 caracteres → `chave === "tela"`.
  - `campo fechado não desenha` (Review Focus 1): campo achado com caixa 0×0 → `null`; campo que não existe no scope → `null`.
  - `ponto fora da área visível não desenha`: campo cujo ponto resolvido fica abaixo de `scope.bottom` → `null`.
  - `entrada hostil nunca lança e devolve null`: para cada chave de `["c:a\nb", "c:\u0000", "c:", "c", "tela:x", "outra", "c:" + "x".repeat(300)]` com `dx = dy = 0.5`; e para `{chave:"c:grade:P", dx:1.5, dy:0.5}`, `{…, dx:-0.1}`, `{chave:"tela", dx:0.5, dy:-1}`, `{chave:"tela", dx:0.5, dy: scrollHeight + 1}`, `{chave:"tela", dx:2, dy:0}`: `expect(() => pontoDaAncora(scope, a)).not.toThrow()` e resultado `null`. Um caso a mais troca `scope.querySelector` por uma função que lança e confere `null`.
  - `ponteiro sem sentido`: `ancoraDoPonteiro(scope, null, NaN, 0)` → `null`; scope com largura 0 → `null`.
- [ ] **Step 2: Rodar e ver falhar.** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/colab-ancora-dom.test.ts` → FALHA (módulo não existe).
- [ ] **Step 3: Implementar `src/lib/colab/ancora-dom.ts`** com as 3 funções e as regras 3 a 7 de "Como alguém fura isto?". `ancoraDoPonteiro`: candidato = `alvo.closest("[data-colab-path]") ?? alvo`, só se estiver dentro do `scope`; `path = pathDoElemento(candidato, scope)`; vale como campo só se `elementoDoPath(path, scope) === candidato`, a caixa tem área e `PREFIXO_CAMPO + path` tem até 200 caracteres. `pontoDaAncora`: valida a chave e as faixas, acha o elemento dentro de `try/catch`, recorta pela caixa visível do `scope`, e confere `elementFromPoint` quando existir (`typeof document.elementFromPoint === "function"`). Cabeçalho do arquivo em português explicando a âncora e as regras de segurança.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando → todos PASSAM. Rodar também `DATABASE_URL=… npx vitest run tests/unit/colab-field-path-explicito.test.ts` → PASSA (nada mudou ali).
- [ ] **Step 5: Build, tipos e commit.** `npm run build`; `npx tsc --noEmit 2>&1 | grep TS2304` vazio;
  `git add -- src/lib/colab/ancora-dom.ts tests/unit/colab-ancora-dom.test.ts && git commit --only -m "feat(setas-e): ancora de DOM das setas ao vivo (campo em fracao, conteiner, entrada hostil nunca lanca)" -- src/lib/colab/ancora-dom.ts tests/unit/colab-ancora-dom.test.ts`

### Task 2: Componente `CursoresDoRegistro` (revisão Opus)

**Files:**
- Create: `src/components/shared/CursoresDoRegistro.tsx`
- Test: `tests/unit/cursores-do-registro.test.ts` (`// @vitest-environment happy-dom`; `vi.mock("@/hooks/useCursoresAoVivo", …)` com estado controlável e `vi.mock("@/hooks/useEhCelular", …)`, no molde de `tests/unit/mural-cursores.test.ts`: o hook de verdade abre canal no Supabase)

**Interfaces:**
- Consumes: Tarefa 1 (`canalDoRegistro`, `ancoraDoPonteiro`, `pontoDaAncora`, `TelaCursor`); `useCursoresAoVivo({ canal }) → { cursores, mover(a | null), outros }`; `CursoresAoVivo({ cursores, resolver })`; `useEhCelular()`; `INTERVALO_CURSOR_MS` de `@/lib/mural/cursor`.
- Produces: `export function CursoresDoRegistro(props: { tela: TelaCursor; registroId: string | null | undefined; scopeRef: RefObject<HTMLElement | null> }): ReactElement | null`

- [ ] **Step 1: Escrever os testes que falham.**
  - `abre o canal do registro`: `tela="oc-pa"`, `registroId="<uuid>"` → o hook recebeu `canal === "colab-cursor:oc-pa:<uuid>"`.
  - `registro novo não abre canal`: `registroId={null}` → `canal === null`, nada no `body`.
  - `celular não abre canal`: `useEhCelular` = `true` → `canal === null`.
  - `sozinho não escuta o mouse`: `outros = 0`, `pointermove` no scope → `mover` não chamado.
  - `com companhia envia a âncora, no máximo 1 conta por 125 ms`: `outros = 1`, 5 `pointermove` seguidos (timers falsos) → `mover` chamado 1 vez na hora e 1 vez depois de 125 ms, com a âncora do ÚLTIMO ponto.
  - `dedo não envia`: `pointermove` com `pointerType: "touch"` → `mover` não chamado.
  - `sair do contêiner avisa`: `pointerleave` no scope → `mover(null)`, e a conta pendente não sai depois.
  - `desenha a seta de quem está no campo`: um cursor com âncora `c:grade:P` → existe `[data-cursor-ao-vivo]` dentro de um portal no `body` com `pointer-events-none` e `fixed`, e o `transform` tem o ponto esperado.
  - `rolar reposiciona` (Review Focus 5): muda a caixa do campo e dispara `scroll` na janela → o `transform` muda sem novo cursor.
  - `trocar de registro troca o canal e limpa` (Review Focus 4): re-render com outro `registroId` → o hook recebeu o canal novo.
  - `modal por cima esconde a seta` (Review Focus 3): `document.elementFromPoint` trocado por uma função que devolve um elemento FORA do scope → nenhum `[data-cursor-ao-vivo]`.
  - `sem cursores não liga ouvinte de scroll`: espião em `window.addEventListener` → nenhum `"scroll"` enquanto `cursores` está vazio.
  - `desmontar remove ouvintes e o portal`.
- [ ] **Step 2: Rodar e ver falhar.** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/cursores-do-registro.test.ts` → FALHA.
- [ ] **Step 3: Implementar `CursoresDoRegistro`.** Canal = `useEhCelular() ? null : canalDoRegistro(tela, registroId)`. Ouvintes `pointermove` (passivo) e `pointerleave` no `scopeRef.current`, só com `outros > 0`; o ouvinte só guarda o último `{ alvo, x, y }` e agenda a conta (1ª na hora, depois 1 a cada `INTERVALO_CURSOR_MS`); nunca `preventDefault`, `stopPropagation` nem `setPointerCapture`. `resolver` com `useCallback` que depende de um contador de reposição (scroll em captura, resize, `ResizeObserver` no scope, juntados por `requestAnimationFrame`), ligado só com `cursores.length > 0`. Saída: `createPortal(<div className="pointer-events-none fixed inset-0 z-[60]"><CursoresAoVivo cursores={cursores} resolver={resolver} /></div>, document.body)`. O arquivo não importa o cliente do Supabase.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando → PASSA. Rodar também, um por vez: `tests/unit/realtime-canais-drift.test.ts`, `tests/unit/use-cursores-ao-vivo.test.ts`, `tests/unit/cursores-ao-vivo-render.test.ts`, `tests/unit/mural-cursores.test.ts` → PASSAM sem mudança.
- [ ] **Step 5: Build, tipos e commit** dos 2 arquivos (`feat(setas-e): CursoresDoRegistro, setas ao vivo por registro em portal fixo`).

### Task 3: Ligar no card, no Plan. Tecido e na Explosão

**Files:**
- Modify: `src/components/planejamento/PlanejamentoDetail.tsx` (ao lado do `<ColabPresenceOverlay … />` da linha ~3211)
- Modify: `src/components/desenvolvimento/ModeloDetailPanel.tsx` (~3225)
- Modify: `src/components/plan-tecido/PlanTecidoSheet.tsx` (~2618)
- Modify: `src/components/producao/explosao/ExplosaoDetail.tsx` (~1575)
- Create: `tests/unit/cursores-do-registro-telas.test.ts` (ambiente `node`, lê os fontes com `readFileSync`)

**Interfaces:**
- Consumes: `CursoresDoRegistro({ tela, registroId, scopeRef })` da Tarefa 2; a tabela de "Decisões deste plano".
- Produces: o teste estrutural com a lista `TELAS: Array<{ arquivo: string; tela: TelaCursor; registro: string; ref: string }>`, que a Tarefa 4 aumenta.

- [ ] **Step 1: Escrever o teste que falha.** Para cada uma das 4 telas: o fonte importa `CursoresDoRegistro` de `@/components/shared/CursoresDoRegistro`; tem exatamente 1 `<CursoresDoRegistro`; a marcação tem `tela="<tela da tabela>"`, `registroId={<registro da tabela>}` e `scopeRef={<o mesmo nome que o ColabPresenceOverlay do arquivo usa>}`. Mais 2 casos: nenhum valor de `tela` repete entre os arquivos; `src/components/shared/CursoresDoRegistro.tsx` e `src/lib/colab/ancora-dom.ts` não contêm `supabase`, `.channel(` nem o texto `"t:`.
- [ ] **Step 2: Rodar e ver falhar.** `DATABASE_URL=… npx vitest run tests/unit/cursores-do-registro-telas.test.ts` → FALHA nas 4.
- [ ] **Step 3: Montar** `<CursoresDoRegistro tela="…" registroId={…} scopeRef={colabScopeRef} />` logo depois do `ColabPresenceOverlay` em cada arquivo, sem condição de leitura. Em `PlanejamentoDetail` o card novo já tem `modeloId` nulo (sem seta). Nenhuma outra linha desses arquivos muda.
- [ ] **Step 4: Rodar e ver passar**, mais os testes que já leem esses fontes, um por vez: `tests/unit/obrigatorios-salvar-tela.test.ts`, `tests/unit/plan-tecido-loss-render.test.ts`, `tests/unit/seg-s3d-tela.test.ts` → PASSAM.
- [ ] **Step 5: Build, tipos e commit** dos 5 arquivos (`feat(setas-e): setas ao vivo no card, no Plan. Tecido e na Explosao`).

### Task 4: Ligar nas 3 OCs

**Files:**
- Modify: `src/routes/_authenticated/entrada-saida.oc-tecido.tsx` (~1923; é a rota que monta o overlay do `OcTecidoForm`)
- Modify: `src/components/oc-p-acabado/OcPaDialog.tsx` (~618)
- Modify: `src/components/oc-p-importado/OcImpDialog.tsx` (~657)
- Modify: `tests/unit/cursores-do-registro-telas.test.ts` (3 linhas a mais em `TELAS`)

**Interfaces:**
- Consumes: Tarefa 2 e a lista `TELAS` da Tarefa 3.
- Produces: as 7 telas ligadas.

- [ ] **Step 1: Acrescentar as 3 OCs em `TELAS`** (`oc-tecido`, `oc-pa`, `oc-imp`, registro `ocId`) e um caso `são 7 telas ao todo`.
- [ ] **Step 2: Rodar e ver falhar** nas 3 novas.
- [ ] **Step 3: Montar** o componente depois do `ColabPresenceOverlay` de cada uma, com `registroId={ocId}` (OC nova tem `ocId` nulo: sem seta).
- [ ] **Step 4: Rodar e ver passar**, mais `tests/unit/excluir-card-com-oc.test.ts` → PASSA.
- [ ] **Step 5: Build, tipos e commit** dos 4 arquivos (`feat(setas-e): setas ao vivo nas OCs de Tecido, Acabado e Importado`).

### Task 5: Manual, regras, roteiro da prévia e medida

**Files:**
- Modify: `src/lib/manual/conteudo/colaboracao.ts`
- Modify: `tests/unit/manual-colaboracao.test.ts`
- Modify: `docs/regras/colaboracao-e-carga.md` (seção "Presença e canais do Realtime")
- Modify: `docs/regras/deploys-e-volta.md` (roteiro do Deploy E)

**Interfaces:**
- Consumes: o comportamento das Tarefas 1 a 4.
- Produces: seção do Manual com id `equipe-setas-ao-vivo`.

- [ ] **Step 1: Mudar o teste do Manual para falhar.** A lista de ids passa a ser `["equipe-atualiza-sozinha", "equipe-quem-esta-editando", "equipe-setas-ao-vivo", "equipe-mesmo-lugar"]`. Caso novo `explica as setas ao vivo`: o texto casa `/seta/`, `/mesmo card|mesmo registro/`, `/some/`, `/celular/`, `/sua (própria )?loja/` e NÃO casa `/—/`. O caso "não promete co-edição" fica como está e tem de continuar passando.
- [ ] **Step 2: Rodar e ver falhar.** `DATABASE_URL=… npx vitest run tests/unit/manual-colaboracao.test.ts`.
- [ ] **Step 3: Escrever a seção "A seta de quem está com você"** em `colaboracao.ts` (título livre, id fixo), em português simples: onde aparece (o card do Planejamento e do Desenvolvimento, Plan. Tecido, Explosão e as OCs de Tecido, Acabado e Importado); só para quem está no MESMO card, coleção ou OC; mostra onde está o mouse da pessoa e o nome dela, não o que ela digita; some depois de 5 segundos parada ou quando a pessoa sai; quem só lê também vê e aparece; não aparece no celular; só pessoas da sua loja; a seta não muda nada e não entra na Auditoria. Atualizar o comentário do topo do arquivo.
- [ ] **Step 4: Rodar e ver passar**, mais `tests/unit/manual-estrutura.test.ts` e `tests/unit/manual-seguranca-b.test.ts`, um por vez → PASSAM.
- [ ] **Step 5: Regras.** Em `colaboracao-e-carga.md`, um item novo "Setas por registro (parte e)": os arquivos (`ancora-dom.ts`, `CursoresDoRegistro.tsx`), a tabela de telas e valores de `tela`, o formato da âncora, as 7 respostas de "Como alguém fura isto?" em 1 linha cada, o limite aceito do item 2 (fila item 27), e "tela nova = montar `CursoresDoRegistro` ao lado do overlay + 1 linha em `cursores-do-registro-telas.test.ts`". Em `deploys-e-volta.md`, no roteiro do Deploy E, o teste com 2 navegadores numa loja descartável (nunca na Ave Rara): (a) a mesma OC aberta nos dois, a seta cai no mesmo campo com janelas de tamanhos diferentes; (b) registros diferentes da mesma tela, sem seta; (c) parar 5 s, a seta some; (d) fechar o acordeão de um lado, a seta some, não pula de campo; (e) quem só lê, com o mouse sobre campo desabilitado; (f) abrir "Descartar alterações?" por cima, a seta não fica sobre o aviso; (g) no celular, nenhuma seta; (h) outra loja no mesmo endereço, nada aparece.
- [ ] **Step 6: Medida com 2 abas** na cópia local, em loja descartável, numa porta que NÃO seja 5190, 5173 nem 5191. Anotar no relatório da tarefa: mensagens por segundo no WebSocket com as duas pessoas mexendo o mouse (esperado: até 8 por pessoa), com uma pessoa só no registro (esperado: 0), com a aba escondida (esperado: 0), e o tempo de script por segundo no painel Performance durante 10 s de movimento. Se o navegador local não subir no ambiente do executor, escrever isso no relatório como pendência para o coordenador (vai para o Debugger ou para a prévia); não inventar número.
- [ ] **Step 7: Build, tipos e commit** dos 4 arquivos (`docs(setas-e): Manual, regras e roteiro das setas ao vivo por registro`).

---

## Self-review (feito ao escrever)

- **Cobertura da spec:** escopo das 6 telas + `ModeloDetailPanel` (T3, T4); âncora por campo e contêiner (T1); canal privado por registro, nada no banco (T2, Global Constraints); peso (T2, T5 passo 6); celular e toque (T2); nome pelo banco (herdado, sem mudança); somente leitura (T3, T4, T5); Manual e roteiro (T5); testes de render das telas trocados por 1 teste real do componente + 1 teste estrutural por tela, porque nenhuma dessas telas de 1.500 a 3.200 linhas tem teste que a desenhe inteira.
- **Fora deste plano:** as outras telas (lotes futuros); permissão por tela no canal (fila item 27); seta entre o Sheet novo e o Sheet antigo do mesmo card.
