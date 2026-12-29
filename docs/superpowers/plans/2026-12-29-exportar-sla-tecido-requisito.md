# Exportar (SLA por etapa, Tecido por mês plano, prévia em abas) + requisito "Ajustes resolvidos" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O Exportar › Produto ganha o nível "SLA por etapa" (mesmos números do Dashboard), o Exportar › Tecidos por mês vira 1 linha por variante × mês sem buraco, a prévia ganha uma aba por nível marcado, e a Config da Loja ganha o requisito de kanban "Ajustes resolvidos".

**Architecture:** Só o requisito do kanban redefine função existente no banco (`_avaliar_condicoes_kanban_core`, `_corvo_mapa_permissao`) e cria gatilhos. O SLA é montado NO FRONT com as MESMAS funções puras do Dashboard (`src/lib/leadtime-sla.ts`) sobre os MESMOS `_core` do Dashboard, lidos por uma RPC nova e fina do Exportar; `_exportar_produtos_core` e `_exportar_tecidos_core` NÃO mudam (o tecido plano é uma função pura sobre as linhas que o servidor já devolve com a meta `_linha`).

**Tech Stack:** Vite + React + TypeScript, TanStack Query, Supabase (Postgres, RPC wrapper + `_core`), Vitest (unit + integração transacional na cópia local).

**Spec:** `.superpowers/sdd/pos-f/plano-exportar-brief.md` (decisões do dono de 29/dez; não reabrir). Revisão sênior aplicada: `.superpowers/sdd/pos-f/plano-exportar-review.md` (2 importantes, menores, Q1 e Q2 do coordenador).

## Global Constraints

- Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/pos-f`, branch `pos-f/integra`. Há trabalho de outra tarefa sem commit (`BarraTopoFixa`): commit SEMPRE com `git commit --only -- <arquivos>`; nunca `git stash`, nunca `git add -A`.
- Banco: só a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt` nem `~/.sistrama/`. Não subir servidor. O executor NÃO aplica migration na cópia; aplicar na cópia para a prévia é passo do coordenador.
- Migration nova nos testes = padrão `<FRENTE>_TXN=1` de `tests/integration/db.ts` (:255-300): helper `tests/integration/posf-helpers.ts` (molde `expobr-helpers.ts`: caminho dos arquivos, md5 DEPOIS, `posfViva`, `aplicaPosf`, `voltaPosfSePreciso` — LIFO: `999950_down`, depois `999940_down` —, zera as travas ao sair) registrado em `db.ts` sob `POSF_TXN=1`, que aplica `999940` e depois `999950` DENTRO da transação (a já viva na cópia é pulada; arquivo ausente = no-op). Todo teste de integração deste plano, e todo anti-drift que compara o TS com a função viva, roda com `POSF_TXN=1`. As suítes antigas que desfazem a `999600` passam a desfazer a `999940` antes (Task 1, Step 1b).
- Vitest: `POSF_TXN=1 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run <caminho literal>`, um arquivo de integração por vez.
- RPC = wrapper + `_core`; `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` no `_core` (invariante 9). `RAISE` só ASCII.
- Migration nova numerada DEPOIS de `20261231999930`: `20261231999940` (kanban) e `20261231999950` (SLA). Os dois números já estão reservados pelo coordenador para este plano.
- Função redefinida: guarda por md5 de `pg_get_functiondef` (aceita só ANTES ou DEPOIS), md5 ANTES/DEPOIS no cabeçalho, pós-condição que confere o DEPOIS. Volta em `supabase/rollback/`: `_down` (devolve o texto de antes) e `_down_drop` (apaga gatilho/função nova; opcional, horário calmo).
- `DROP TRIGGER` trava auth/storage até o COMMIT (`docs/regras/deploys-e-volta.md:12/35/61`): NUNCA na ida nem no `_down`; só no `_down_drop`. Na ida, gatilho se cria só se não existir (confere `pg_trigger`).
- Comentário dentro de função não cita nome de função, tabela ou coluna que a função não usa (os `_down_drop` varrem o texto de todas as funções de `public`).
- Nada muda para o Dashboard: as 4 funções `dashboard_leadtime`, `dashboard_leadtime_itens`, `_dashboard_leadtime_core`, `_dashboard_leadtime_itens_core` ficam com o md5 de hoje (`47bef54f…`, `b30fe5ac…`, `520312bb…`, `2f563c9f…`) e `src/lib/leadtime-sla.ts` não é editado.
- "Base plana (por pedido)" do tecido (nível 3) fica como está. Barra fixa do Planejamento e placeholders: fora do escopo.
- Antes de cada commit: `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` (vazio).
- Manual (`src/lib/manual/conteudo/`) e `docs/regras/` atualizados na mesma tarefa que muda a regra.
- Ordem de deploy: `999940` → `999950` → SITE. Volta LIFO: SITE → `999950_down` → `999940_down`; com a `999940` viva o `_down` da `999600` recusa (desfaça a `999940` antes).

## Review Focus

1. Loja com permissão de Exportar mas SEM o módulo Dashboard ou sem `dashboard_leadtime`: o nível SLA responde (não dá 42501). Teste na Task 4.
2. Produto sem nenhuma medição (card novo) no nível SLA: aparece com as células de etapa vazias, não some e não quebra. Teste na Task 5.
3. Preferência antiga: nível "4" já marcado sem nenhuma coluna `mov_*` (a conta do dono hoje). A aba avisa e oferece marcar; chave/nível do SLA nunca chegam a `exportar_produtos`. Testes nas Tasks 2 e 6.
4. Tecido por mês: a soma do Recebido das linhas da variante fecha com o Recebido total dela (com "Sem data" e "Ajuste de rolo"); Estoque, CQ e Compras se REPETEM em cada linha (não somar); variante sem movimento não some. Teste na Task 3.
5. Kanban automático ligado: resolver, reabrir ou excluir um ajuste move o card no COMMIT; resposta (`parent_id` preenchido) nunca trava. Teste na Task 1.
6. Com `POSF_TXN=1`, as suítes antigas que partem do texto de antes da `999600` continuam verdes (a `999940` sai antes, LIFO). Task 1, Steps 1b e 8.

---

### Task 1: Requisito "Ajustes resolvidos" (banco + catálogo + corvo)

Revisão: banco, revisor forte.

**Files:**
- Create: `supabase/migrations/20261231999940_kanban_ajustes_prova_resolvidos.sql`
- Create: `supabase/rollback/20261231999940_kanban_ajustes_prova_resolvidos_down.sql`, `…_down_drop.sql`
- Modify: `src/lib/kanban-condicoes.ts` (`CONDICOES`, bloco Desenvolvimento)
- Modify: `src/lib/corvo/alvos.ts`, `src/lib/corvo/permissao.ts`, `src/components/planejamento/planejamento-detail/ficha/selos-secoes.ts`
- Modify: `src/components/desenvolvimento/modelo-detail/ModeloAjustesProvaSection.tsx` (invalidação)
- Modify: `src/lib/manual/conteudo/criacao.ts`, `docs/regras/kanban.md`, `docs/regras/deploys-e-volta.md`
- Create: `tests/integration/posf-helpers.ts`; Modify: `tests/integration/db.ts` (bloco `POSF_TXN`), `tests/integration/obrig-helpers.ts` (`dropObrigSePreciso`, :268)
- Test: `tests/integration/kanban-ajustes-prova.test.ts` (novo); atualizar `tests/integration/requisitos-pa-pi.test.ts` (:86-87), `tests/integration/corvo-quem-pode.test.ts` (:270), `tests/integration/obrig-campos-integracao.test.ts` (:108, :335-347), `tests/unit/corvo-alvos.test.ts`, `tests/unit/corvo-permissao.test.ts`

**Interfaces:**
- Produces: chave `ajustes_prova_resolvidos` no mapa de `avaliar_condicoes_kanban` (62 chaves) e em `CONDICOES`.
- Molde de migration: `20261231910000_requisitos_kanban_todos_campos_pa_pi.sql` (gatilhos de fila :410-436: `IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = … AND tgname = … AND NOT tgisinternal) THEN CREATE TRIGGER`) e `20261231999600_obrig_campos_integracao.sql` (guarda por md5).

Valores fixos:
- Catálogo: `{ key: "ajustes_prova_resolvidos", label: "Ajustes resolvidos", modulo: "desenvolvimento", secao: "prova", descricao: "Não há ajuste da prova em aberto. Card sem nenhum comentário também passa.", aviso: "Card com ajuste em aberto fica parado (com o kanban automático, volta) até alguém marcar “Resolver” em Ajustes na Prova. Em card já enviado à Explosão, use “Editar” para liberar a seção. Em produto comprado, a seção pode estar escondida pelo Fluxo de Revenda: com ajuste em aberto, mostre a seção lá para resolver." }`. Sem `requer`. NÃO entra em `REVENDA_COND_NA` nem em `_obrig_catalogo`.
- SQL, no 2º `jsonb_build_object` do core (bloco Desenvolvimento, passa a 18 chaves; o comentário do core "= 26 chaves (52 args)" vira "27 chaves (54 args)", sem citar nome que a função não usa): `'ajustes_prova_resolvidos', not exists (select 1 from public.modelo_prova_comentarios pc where pc.modelo_id = m.id and pc.parent_id is null and not pc.resolvido)`. É o mesmo predicado de `useProvaAbertosCount`.
- md5 ANTES: `_avaliar_condicoes_kanban_core(uuid,uuid[])` = `bd6b4dcc35ccde8e0d3981f97f341f93`; `_corvo_mapa_permissao()` = `e898ff8e56a713f43c57f321d782c492`. O DEPOIS é o que o executor medir; vai no cabeçalho e na guarda.
- `_corvo_mapa_permissao`: + linha `('ajustes_prova_resolvidos', '', 'qualquer', 'criacao_desenvolvimento')` (quem resolve é quem edita o Desenvolvimento: `prova_resolver` exige essa página).
- Gatilhos novos em `public.modelo_prova_comentarios`: `trg_kanban_fila_ins`, `trg_kanban_fila_upd`, `trg_kanban_fila_del`, por STATEMENT, com tabelas de transição `novas`/`antigas`, chamando `fn_kanban_fila_por_modelo()` (a tabela tem `modelo_id`). Hoje ela só tem `trg_colab_bump`, e o bump de `modelos.rev` não enfileira.

- [ ] **Step 1: Teste de integração que falha** — criar `posf-helpers.ts` + o bloco `POSF_TXN` em `db.ts` + o Step 1b; `tests/integration/kanban-ajustes-prova.test.ts`, transacional. Casos (nomes dos `it`):
  - `card sem comentario = true`
  - `fio de topo aberto = false; resolvido = true; reaberto = false`
  - `resposta aberta sob fio resolvido = true` (linha com `parent_id` preenchido e `resolvido = false`)
  - `2 fios, 1 aberto = false`
  - `comprado (revenda) com fio aberto = false` (não é "não se aplica")
  - `INSERT, UPDATE de resolvido e DELETE enfileiram o modelo em kanban_recalculo_fila` (o palco precisa de loja com `kanban_automatico` ligado e card com `ordem_criacao_enviada`; sem os dois a fila não recebe nada)
  - `kanban automatico: coluna B exige a chave; card com fio aberto para em A; resolver leva a B; reabrir devolve a A` (molde: `tests/integration/mod-3-kanban-colecao.test.ts:341`, helpers de `equipe-kanban-helpers.ts`)
  - `mapa devolve 62 chaves e CONDICOES tem as mesmas`
  - `ida 2x (a 2a nao recria gatilho); ACL; md5 DEPOIS; _down devolve os 2 md5 ANTES e os gatilhos ficam; _down_drop recusa com a ida viva; _down + _down_drop; re-ida`
  - `o arquivo da ida e o _down nao tem DROP TRIGGER` (lê os 2 arquivos; só o `_down_drop` tem)
- [ ] **Step 1b: Suítes antigas × `POSF_TXN=1`** — a `999940` fica por cima de `_avaliar_condicoes_kanban_core` e `_corvo_mapa_permissao`; o `_down` da `999600` recusa com ela viva.
  - `obrig-helpers.ts`, em `dropObrigSePreciso`: quando a volta toca a `999600` ou entrada abaixo dela (`menor >= 0 && menor <= posNaFila("999600")`), chamar `await voltaPosfSePreciso(c)` ANTES de qualquer outra volta, inclusive de `voltaExpTravaSePreciso` (LIFO: a `999940` é a mais nova). No-op sem ela viva. Molde: `voltaExpTravaSePreciso` (:277).
  - `requisitos-pa-pi.test.ts:86-87` (roda sem a `999600`, logo sem a `999940`): comparar com `CONDICAO_KEYS` SEM `ajustes_prova_resolvidos` e manter o `toHaveLength(61)` sobre essa lista filtrada. O teste das 62 chaves fica no arquivo novo.
  - `corvo-quem-pode.test.ts:270`: `61` → `62`.
  - `corvo-quem-pode.test.ts:167-199`: acrescentar a constante `MD5_MAPA_999940` (o md5 DEPOIS de `_corvo_mapa_permissao`, medido depois da ida da 999940) e incluí-la na condição de saída cedo de `aplica(c)` (:199). Sem isso, o anti-drift reaplica a `20261231380000_corvo_quem_pode.sql` por cima do texto da 999940 e falha.
  - `obrig-campos-integracao.test.ts`: md5 vivo esperado de `av` e `mapa` no molde de `sclVivoEsperado`/`SCL_999900` (:25-27): constantes `AV_999940`/`MAPA_999940` (os DEPOIS da `999940`) e `avVivoEsperado(c)`/`mapaVivoEsperado(c)` = o da `999940` se `posfViva(c)`, senão o da `999600`; usar em :108 e no ciclo :335-347.
- [ ] **Step 2: Rodar e ver falhar** — `POSF_TXN=1 DATABASE_URL=… npx vitest run tests/integration/kanban-ajustes-prova.test.ts`. Esperado: FAIL (arquivo de migration não existe).
- [ ] **Step 3: Migration `999940`** — `BEGIN … COMMIT`, `lock_timeout 1500ms`; guarda md5 das 2 funções; `CREATE OR REPLACE` das 2 com o texto de hoje + o mínimo acima; os 3 gatilhos criados SÓ se não existirem (`IF NOT EXISTS` em `pg_trigger`, molde `910000:410-436`; SEM `DROP TRIGGER` na ida); pós-condição md5 + os 3 gatilhos presentes. Cabeçalho: o que faz, janela (qualquer hora; `CREATE TRIGGER` pega SHARE ROW EXCLUSIVE breve em `modelo_prova_comentarios`), depende da `999600`, volta, md5.
- [ ] **Step 4: Rollbacks** — `_down`: guarda (aceita DEPOIS ou ANTES) e devolve as 2 funções ao texto ANTES; não toca gatilho. `_down_drop`: recusa se alguma função de `public` ainda citar `ajustes_prova_resolvidos`; depois `DROP TRIGGER IF EXISTS` dos 3 (único arquivo com DROP TRIGGER; trava auth/storage até o COMMIT, por isso horário calmo e `lock_timeout`).
- [ ] **Step 5: Catálogo e espelhos TS** — entrada em `CONDICOES`; `alvos.ts`: `...noSheet("secao", "prova", ["ajustes_prova_resolvidos"])`; `selos-secoes.ts`: `prova: ["ajustes_prova_resolvidos"]` em `CONDICOES_SECAO_SHEET`; `permissao.ts`: a chave entra na lista "só Desenvolvimento" (`qualquer(DEV)`).
- [ ] **Step 6: Invalidação na tela** — em `ModeloAjustesProvaSection.tsx`, o `onSuccess` de comentar, resolver e excluir invalida também `["modelo-condicoes-kanban", modeloId]`, `["plan-ficha-condicoes"]`, `["plan-kanban-cond"]`, `["desenv-condicoes"]`, `["modelos-desenvolvimento"]` e `["modelos-planejamento"]` (o card pode andar ou voltar no quadro).
- [ ] **Step 7: Atualizar os anti-drifts** — `requisitos-pa-pi.test.ts` (62 chaves), tabelas esperadas de `corvo-alvos.test.ts` e `corvo-permissao.test.ts` (+1 linha cada). Acrescentar em `corvo-alvos.test.ts`: `it("Ajustes resolvidos leva à seção prova, sem marca de campo")`.
- [ ] **Step 8: Rodar** (integração com `POSF_TXN=1`) — o teste novo e, um por vez: `tests/integration/kanban-condicoes.test.ts`, `requisitos-pa-pi.test.ts`, `corvo-quem-pode.test.ts`, `mod-3-kanban-colecao.test.ts`, `obrig-campos-integracao.test.ts`, `obrig-auditoria-valores.test.ts` e uma suíte de cada helper que chama `sem999600`/`dropObrigSePreciso` (`corvo2-helpers.ts:62`, `mural-helpers.ts:169`; ache com `grep -ln`); `npx vitest run tests/unit/corvo-alvos.test.ts tests/unit/corvo-permissao.test.ts tests/unit/corvo-alvos-fonte.test.ts`. Esperado: PASS.
- [ ] **Step 9: Conferir na tela pelo código** — a seção "Ajustes na Prova" continua com UM selo (o `SeloProvaBadge` / contador do Dev), sem selo duplicado vindo de `CONDICOES_SECAO_SHEET.prova`. Se duplicar, o selo de requisito cede ao contador. Conferir o mesmo no acordeão "prova" do painel do Dev (`ModeloDetailPanel.tsx:2947`). Confirmar também que "Resolver" funciona com a seção liberada por "Editar" num card já enviado à Explosão (a seção fica dentro de `fieldset disabled={devBloqueado}`; a RPC `prova_resolver` não olha o envio). Na cópia: 204 cards têm ajuste aberto, 16 deles já na Explosão.
- [ ] **Step 10: Manual e regras** — `criacao.ts` (Requisitos): parágrafo "Ajustes resolvidos" com a regra e o aviso de que card com ajuste aberto fica parado; no comprado, a seção "Ajustes na Prova" pode estar escondida pelo Fluxo de Revenda (`revenda-config.ts:37`) e precisa aparecer para resolver. `kanban.md`: bloco novo (62 chaves, predicado, gatilhos, corvo, comprado não é "não se aplica" e a seção escondida pelo Fluxo de Revenda, gatilho sem DROP na ida, LIFO com a `999600`). `deploys-e-volta.md`: a linha de ida e volta.
- [ ] **Step 11: build + tsc + commit** — `git commit --only -m "feat(pos-f): requisito de kanban Ajustes resolvidos" -- <arquivos>`.

### Task 2: Prévia com uma aba por nível + colunas próprias do nível

**Files:**
- Create: `src/lib/exportar/previa-abas.ts`
- Modify: `src/components/exportar/drivers/tipos.ts` (`NivelExport`), `src/components/exportar/drivers/produto.tsx` (`NIVEIS_PRODUTO`), `src/components/exportar/ExportarDados.tsx` (:181-185, :302-313, :358-370, :579-582)
- Test: `tests/unit/exportar-previa-abas.test.ts` (novo); ajustar `tests/unit/exportar-dados-corpo.test.ts` se fixar o texto "linhas do nível"

**Interfaces:**
- Produces (`previa-abas.ts`, puro):
  - `nivelDaPrevia(niveisSel: readonly string[], abaEscolhida: string | null): string | undefined` — a aba escolhida se ainda está marcada; senão o primeiro marcado.
  - `colunasPropriasDoNivel(catalogo: readonly CampoExport[], nivel: string): string[]` — chaves cujo `niveis` é exatamente `[nivel]`, não `oculto`, na ordem do catálogo.
  - `marcacaoAoLigarNivel(prefAtual: readonly string[], catalogo: readonly CampoExport[], nivel: string): string[]` — `prefAtual` ∪ colunas próprias, sem duplicar, sem tirar nada.
  - `nivelSemColunaPropria(colunasSel: readonly string[], catalogo: readonly CampoExport[], nivel: string): boolean` — o nível tem colunas próprias e nenhuma está em `colunasSel`.
  - `NivelExport` ganha `marcaColunasProprias?: boolean`; `true` no nível `"4"` (e no `"5"`, Task 6).

- [ ] **Step 1: Teste que falha** — `tests/unit/exportar-previa-abas.test.ts`:
  ```ts
  expect(nivelDaPrevia(["1", "4"], null)).toBe("1");
  expect(nivelDaPrevia(["1", "4"], "4")).toBe("4");
  expect(nivelDaPrevia(["1"], "4")).toBe("1");
  expect(nivelDaPrevia([], "4")).toBeUndefined();
  expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "4")).toEqual(["mov_etapa", "mov_entrou_em", "mov_saiu_em", "mov_dias", "mov_quem_moveu", "mov_tipo", "mov_em_aberto"]);
  expect(colunasPropriasDoNivel(CAMPOS_EXPORT, "1")).not.toContain("grade_qtd_planejada"); // vale em 1 e 2
  expect(marcacaoAoLigarNivel(["nome", "mov_dias"], CAMPOS_EXPORT, "4")).toEqual(expect.arrayContaining(["nome", "mov_etapa", "mov_dias", "mov_em_aberto"]));
  expect(new Set(marcacaoAoLigarNivel(["nome", "mov_dias"], CAMPOS_EXPORT, "4")).size).toBe(8);
  expect(nivelSemColunaPropria(["nome"], CAMPOS_EXPORT, "4")).toBe(true);
  expect(nivelSemColunaPropria(["nome", "mov_etapa"], CAMPOS_EXPORT, "4")).toBe(false);
  expect(nivelSemColunaPropria(["nome"], CAMPOS_EXPORT, "9")).toBe(false);
  ```
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run tests/unit/exportar-previa-abas.test.ts`. FAIL (módulo não existe).
- [ ] **Step 3: Implementar `previa-abas.ts`** e o campo novo em `NivelExport`.
- [ ] **Step 4: Tela** — em `ExportarDados.tsx`:
  - estado local `abaPrevia`; `nivelPrevia = nivelDaPrevia(niveisSel, abaPrevia)` substitui `menorNivel` em `linhasDoNivel`, `linhasPrevia` (ctx `nivel`), `colunasPrevia` e no texto da contagem;
  - com `modo === "exportar"` e 2+ níveis marcados, `Tabs` (`@/components/ui/tabs`) acima da tabela, um `TabsTrigger` por nível marcado com o rótulo `driver.nomeAba[n]`; some a frase "(o arquivo traz também os outros níveis marcados)". Com 1 nível e na Visão Geral nada muda;
  - `alternarNivel`: ao MARCAR um nível com `marcaColunasProprias` no modo exportar, grava no mesmo clique `setColunasPref(marcacaoAoLigarNivel(colunasPref, catalogo, valor))` (direto, não por `mesclarMarcacao`: as colunas ainda não estão visíveis) e leva a aba para ele. Desmarcar o nível não desmarca coluna;
  - na aba de um nível com `marcaColunasProprias` e `nivelSemColunaPropria(...)`: aviso âmbar `Nenhuma coluna de “<rótulo do nível>” está marcada.` + botão `Marcar as colunas deste nível` (mesma função). `data-testid="aviso-nivel-sem-coluna-propria"`.
- [ ] **Step 5: Teste de tela** — no molde de `tests/unit/exportar-dados-corpo.test.ts`: com níveis `["1","4"]` há 2 abas "SKU" e "Movimentações"; com `["4"]` e sem `mov_*` aparece o aviso; com 1 nível não há `role="tablist"`.
- [ ] **Step 6: Rodar** — os 2 arquivos + `tests/unit/exportar-produto-movimentacoes.test.ts`, `exportar-configurar-guiado.test.ts`, `exportar-modo.test.ts`. PASS.
- [ ] **Step 7: build + tsc + commit** — `feat(pos-f): previa do Exportar com uma aba por nivel e colunas do nivel marcadas`.

### Task 3: Exportar › Tecidos por mês = 1 linha por variante × mês

Sem migration: `_exportar_tecidos_core` (md5 `88e5c565…`) não muda.

**Files:**
- Modify: `src/lib/exportar/tecido-por-mes.ts`, `src/components/exportar/drivers/tecido.tsx` (:172-178 e o cabeçalho)
- Modify: `src/lib/manual/conteudo/outros.ts`, `docs/regras/exportar.md`
- Test: `tests/unit/exportar-tecido-por-mes.test.ts` (reescrever os casos de total/estilo); ajustar o que citar os símbolos removidos em `tests/unit/exportar-tecido-base-plana.test.ts`, `exportar-tecido-colunas.test.ts` e `manual-exportar-lupa-historico.test.ts`

**Interfaces:**
- Produces: `achatarTecidoPorMes(linhas: readonly Linha[]): Linha[]`; `COLUNAS_REPETIDAS_TECIDO: readonly string[]`; `ROTULO_SEM_MOVIMENTO = "Sem movimento"`; `AVISO_MES_VALORES_REPETIDOS: string`.
- Remove (ficam sem uso): `comTotaisTecido`, `estilosTecidoPorMes`, `ehLinhaDeTotal`, `rotuloSubtotal`, `ROTULO_TOTAL_GERAL`, `COLUNAS_SOMAVEIS_TECIDO`, `AVISO_MES_SO_EXCEL`, `AVISO_MES_PREVIA_CABECALHO`, `avisoTotaisParciaisPrevia` e o `destaqueLinha` do driver do tecido (a porta `destaqueLinha` do contrato e da `PreviaTabela` fica). Confira com grep que ninguém mais importa; `COR_LINHA_TOTAL`/`COR_VARIANTE_COM_MESES` de `export-estilo.ts` saem se ficarem sem uso.

Regras do formato (decisão Q2 do coordenador: "sem buraco"; gatilho igual: `modoPorMes`, só a aba do nível "2"):
- Cada linha `_linha === "mes"` vira uma linha completa: copia TODAS as chaves da última linha `_linha === "variante"` vista e sobrescreve só `mes`, `ano`, `oc_recebido_m` e `oc_a_receber_m` (as que existirem na linha de mês) com os valores do mês.
- `COLUNAS_REPETIDAS_TECIDO` = `est_fisico_m`, `est_previsto_m`, `est_reservado_m`, `cq_ok_m`, `cq_pendente_m`, `cq_alerta_m`, `oc_pedido_m`, `oc_qtd`, `oc_cancelado_m`, `oc_ultima_entrega`: REPETEM o valor da variante em toda linha dela (é o total da cor, não do mês).
- Nº do pedido e as 5 de `COLUNAS_ENTRADA_TECIDO`: são os DO MÊS quando o servidor manda linhas `pedido` logo depois da linha de mês (ele manda quando o Nº do pedido está marcado: `20261231900000…sql:689-702`): valores distintos não vazios dessas linhas, na ordem, juntos por `", "`. Mês sem linha de pedido: o valor da variante (hoje o servidor não manda esses campos na variante, então a célula fica vazia). Na linha "Ajuste de rolo", Nº do pedido = `"Ajuste de rolo"` (igual ao modo por pedido). O texto `(sem nº)` que o servidor põe em pedido sem número entra como qualquer valor (igual ao modo por pedido). Se não sobrar nenhum valor, a célula fica `null`.
- Variante sem nenhuma linha de mês NÃO some: 1 linha com as chaves da variante (Recebido e A receber inclusive) e `mes` = `ano` = `"Sem movimento"`. Artigo sem nenhuma variante: 1 linha com as chaves do artigo e `mes` = `ano` = `"Sem movimento"` (nenhum tecido some).
- Saem do resultado: as linhas `artigo`, `variante` e `pedido` em si. Não há subtotal nem total. Toda linha do resultado leva `_linha: "mes"`.
- "Sem data" fica (Mês e Ano = `"Sem data"`, como o servidor manda). "Ajuste de rolo" fica, com Mês e Ano = `"Ajuste de rolo"` (o servidor manda Ano `""`).
- Nenhuma linha com a meta `_linha` (banco velho): devolve as linhas como vieram.
- A aba "Cabeçalho" (nível 1) no modo por mês sai como o servidor manda, sem total. O modo por pedido sem Mês/Ano (nível 2 + Nº do pedido) não muda.

- [ ] **Step 1: Teste que falha** — fixture (`linhas`, na ordem do servidor), todas com `nome: "Linho"`, `fornecedor: "ACME"`, `tipo: "Tecido"` só nas linhas artigo/variante (as de mês/pedido vêm com essas chaves `null`):
  1. artigo `Linho`;
  2. variante `Azul/Marinho`: `oc_recebido_m: 150`, `oc_a_receber_m: 20`, `est_fisico_m: 40`, `cq_ok_m: 35`, `oc_pedido_m: 170`, `oc_numero_pedido: null`, `oc_entrada: null`;
  3. mês `Março`/`2026`: `100` / `0`; depois 2 linhas `pedido`: (`oc_numero_pedido: "P-10"`, `oc_entrada: "Verão 27"`, 60/0) e (`"P-11"`, `oc_entrada: "Verão 27"`, 40/0);
  4. mês `Sem data`/`Sem data`: `30` / `20`; depois 1 linha `pedido` (`"P-12"`, `oc_entrada: null`, 30/20);
  5. mês `Ajuste de rolo`/`""`: `20` / `0`;
  6. variante `Branco` (sem apelido): `oc_recebido_m: 0`, `oc_a_receber_m: 0`, `est_fisico_m: 12`, `cq_ok_m: 0`, `oc_pedido_m: 0`, sem mês;
  7. artigo `Sarja` (fornecedor `BETA`), sem variante.
  ```ts
  const out = achatarTecidoPorMes(linhas);
  expect(out).toHaveLength(5);
  expect(out.every((l) => l._linha === "mes")).toBe(true);
  expect(out[0]).toMatchObject({ nome: "Linho", fornecedor: "ACME", tipo: "Tecido", cor_base: "Azul", cor_apelido: "Marinho", mes: "Março", ano: "2026", oc_recebido_m: 100, oc_a_receber_m: 0, est_fisico_m: 40, cq_ok_m: 35, oc_pedido_m: 170, oc_numero_pedido: "P-10, P-11", oc_entrada: "Verão 27" });
  expect(out[1]).toMatchObject({ mes: "Sem data", ano: "Sem data", oc_recebido_m: 30, oc_a_receber_m: 20, est_fisico_m: 40, cq_ok_m: 35, oc_pedido_m: 170, oc_numero_pedido: "P-12", oc_entrada: null });
  expect(out[2]).toMatchObject({ mes: "Ajuste de rolo", ano: "Ajuste de rolo", oc_recebido_m: 20, oc_a_receber_m: 0, cor_base: "Azul", est_fisico_m: 40, oc_numero_pedido: "Ajuste de rolo", oc_entrada: null });
  expect(out[3]).toMatchObject({ nome: "Linho", cor_base: "Branco", mes: "Sem movimento", ano: "Sem movimento", oc_recebido_m: 0, oc_a_receber_m: 0, est_fisico_m: 12, oc_pedido_m: 0 });
  expect(out[4]).toMatchObject({ nome: "Sarja", fornecedor: "BETA", mes: "Sem movimento", ano: "Sem movimento" });
  const azul = out.filter((l) => l.cor_base === "Azul");
  expect(azul.reduce((s, l) => s + (l.oc_recebido_m as number), 0)).toBe(150); // fecha com o Recebido da variante
  expect(azul.reduce((s, l) => s + (l.oc_a_receber_m as number), 0)).toBe(20); // fecha com o A receber da variante
  expect(azul.map((l) => l.est_fisico_m)).toEqual([40, 40, 40]); // repete: nao somar
  expect(achatarTecidoPorMes(semMeta)).toEqual(semMeta);
  expect(linhasDaPreviaTecido({ nivel: "1", linhas, colunas, niveis: ["1", "2"] })).toEqual(linhas);
  expect(linhasDaPreviaTecido({ nivel: "3", linhas, colunas, niveis: ["3"] })).toEqual(linhas);
  expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m", "est_fisico_m"], ["2"])).toContain(AVISO_MES_VALORES_REPETIDOS);
  expect(avisoPreviaTecido(["nome", "mes", "ano", "oc_recebido_m"], ["2"])).toBeNull();
  ```
  Mais um caso, mesma fixture SEM as linhas `pedido` (Nº do pedido desmarcado): `out[0].oc_numero_pedido` é `undefined` ou `null` (o da variante) e os demais valores acima não mudam.
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run tests/unit/exportar-tecido-por-mes.test.ts`.
- [ ] **Step 3: Implementar** — `achatarTecidoPorMes`; `linhasDaPreviaTecido` = achatar quando `nivel === "2"` e `modoPorMes`, senão as linhas; `avisoPreviaTecido`: no modo por mês só `AVISO_MES_VALORES_REPETIDOS` (quando há coluna de `COLUNAS_REPETIDAS_TECIDO` marcada), texto exato: `No formato por mês, Estoque, CQ e Compras se repetem em cada linha: são o total da cor, não do mês. Na Tabela Dinâmica, não some essas colunas (use Máximo ou Média).`; os avisos do Nº do pedido e da Entrada FORA do modo por mês continuam (no modo por mês `AVISO_ENTRADA_SO_PEDIDO` segue valendo quando a Entrada está marcada sem o Nº do pedido).
- [ ] **Step 4: Driver** — `prepararArquivo`: no modo por mês devolve `{ dados: { ...dados, niveis: { ...dados.niveis, "2": achatarTecidoPorMes(dados.niveis["2"] ?? []) } } }`, sem `estilos` e sem `forcarXlsx`; tira `destaqueLinha`; `ajuda` do nível 2 passa a citar "com Mês, Ano e Recebido/A receber: 1 linha por variante e mês, todas as colunas preenchidas".
- [ ] **Step 5: Rodar** — o arquivo + `tests/unit/exportar-tecido-base-plana.test.ts`, `exportar-tecido-colunas.test.ts`, `exportar-drivers-tipos.test.ts`; integração, um por vez, sem mexer neles: `export-tecido-por-mes.test.ts`, `export-tecido-mes-ajustes.test.ts`. PASS (o servidor não mudou).
- [ ] **Step 6: Manual e regras** — `outros.ts` (Exportar › Tecido) e `exportar.md`: formato novo; Estoque, CQ e Compras se repetem em cada linha e NÃO devem ser somados na Tabela Dinâmica (Recebido e A receber podem); Nº do pedido e Entrada do mês; "Sem movimento", "Sem data" e "Ajuste de rolo"; sem totais nem cor.
- [ ] **Step 7: build + tsc + commit** — `feat(pos-f): Exportar Tecidos por mes em linha unica por variante e mes`.

### Task 4: RPC `exportar_sla_etapas` (porta do Exportar para os dados do Leadtime)

Revisão: banco, revisor forte.

**Files:**
- Create: `supabase/migrations/20261231999950_exportar_sla_etapas.sql`, `supabase/rollback/20261231999950_exportar_sla_etapas_down.sql`
- Modify: `tests/integration/posf-helpers.ts` (a `999950` entra na ida e na volta do helper, depois da `999940`), `docs/regras/seguranca.md` (1 linha), `docs/regras/deploys-e-volta.md`
- Test: `tests/integration/exportar-sla-etapas.test.ts`

**Interfaces:**
- Produces:
  - `public._exportar_sla_etapas_core() RETURNS jsonb` — `LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'`; corpo: `SELECT public._dashboard_leadtime_core() || public._dashboard_leadtime_itens_core(NULL, NULL, NULL)`. Devolve `{ etapas, kanbanOrder, itens, slaServico }`. A loja vem da sessão, como nos dois `_core` que ela chama. EXECUTE revogado dos três; `GRANT` a `service_role`.
  - `public.exportar_sla_etapas() RETURNS jsonb` — `plpgsql STABLE SECURITY DEFINER`; `PERFORM public._exportar_exige();` e devolve o `_core`. `REVOKE ALL FROM PUBLIC, anon`; `GRANT EXECUTE TO authenticated, service_role`.
- Sem portão de módulo e sem `user_can_view('dashboard_leadtime')` (decisão Q1 do coordenador: basta `exportar_dados`; o nível "4" já entrega os dias por etapa).
- Sem `_down_drop`: a migration só cria 2 funções, e o `_down` é o próprio DROP (recusa se outra função de `public` citar `exportar_sla_etapas`).

- [ ] **Step 1: Teste que falha** — casos:
  - `quem tem exportar_dados recebe { etapas, kanbanOrder, itens, slaServico }`
  - `mesmos dados do Dashboard: itens e etapas == dashboard_leadtime_itens() e dashboard_leadtime() para um usuario com as duas permissoes` (comparação `toEqual` do jsonb)
  - `com exportar_dados e SEM dashboard_leadtime: responde; com o modulo dashboard desligado: responde`
  - `sem exportar_dados: 42501; anon: sem EXECUTE; authenticated nao executa o _core`
  - `as 4 funcoes do dashboard seguem com o md5 de antes` (os 4 valores das Global Constraints)
  - `ida 2x; _down apaga as 2; re-ida`
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Migration** — `BEGIN … COMMIT`; guarda: os 2 `_core` do dashboard e `_exportar_exige` existem; `CREATE OR REPLACE` das 2; ACL; pós-condição de ACL. Cabeçalho com janela (qualquer hora; só catálogo), volta e md5 das 2 novas.
- [ ] **Step 4: `_down`** — guarda da varredura + `DROP FUNCTION IF EXISTS` do wrapper e do `_core`.
- [ ] **Step 5: Rodar** — ANTES de criar a migration, rode `tests/integration/dashboards-fonte-unica.test.ts` e anote o resultado: a linha :19 espera o md5 `e90d4417…` e a cópia tem `2f563c9f…`, falha que já existe e NÃO conta como regressão (não "conserte" o teste). Depois: o teste novo, `dashboards-fonte-unica.test.ts` (mesmas falhas de antes, nenhuma nova) e `mod-antidrift.test.ts`, um por vez.
- [ ] **Step 6: Regras** — `seguranca.md`: a RPC lê o Leadtime com a permissão do Exportar (decisão registrada). `deploys-e-volta.md`: ida e volta.
- [ ] **Step 7: commit** — `feat(pos-f): RPC exportar_sla_etapas (Leadtime pela porta do Exportar)`.

### Task 5: Montagem pura do nível "SLA por etapa"

**Files:**
- Create: `src/lib/exportar/sla-etapas.ts`
- Test: `tests/unit/exportar-sla-etapas.test.ts`

**Interfaces:**
- O que o Dashboard faz hoje (`dashboard.tsx:1588-1601` e `:1777-1783`/`:1844-1850`; `LeadtimeSlaTabela.tsx:50-55`), e que a montagem repete: `etapas = dashboard_leadtime().etapas`; `kanbanOrder = dashboard_leadtime().kanbanOrder`; `slaServico = dashboard_leadtime_itens().slaServico`; `itens` = os de `dashboard_leadtime_itens().itens` com `(i.origem ?? "interno") === origem` (uma sub-aba por origem); `colunas = resolverColunasEtapasSla(etapas, itens, { slaServico, kanbanOrder, origem })`; `linhas = calcularLinhasSla(itens, colunas)`.
- Consumes (sem editar): `resolverColunasEtapasSla`, `calcularLinhasSla`, `montarAbasLeadtimeSla`, tipos `EtapaSlaConfig`, `ItemLeadtimeRaw`, `EtapaSlaColuna` de `@/lib/leadtime-sla`; `CampoExport` de `@/lib/integracao/campos-export`.
- Produces:
  - `NIVEL_SLA = "5"`.
  - `CAMPOS_SLA_ETAPA: readonly CampoExport[]` — 7 campos, `grupo: "SLA por etapa"`, `niveis: ["5"]`, `soVariante: false`, nesta ordem: `sla_etapa_dias` "Dias em cada etapa", `sla_etapa_ideal` "SLA ideal de cada etapa", `sla_etapa_desvio` "Desvio de cada etapa", `sla_total_dias` "Total (dias) — todas as etapas", `sla_total_dias_com_prazo` "Total nas etapas com prazo (dias)", `sla_total_ideal` "SLA total (dias)", `sla_total_desvio` "Desvio total (dias)". Os 3 primeiros são mestres: não viram coluna, expandem por etapa. O desvio total é `Total nas etapas com prazo − SLA total` (o `Total (dias)` conta também etapa sem SLA, por isso não fecha sozinho).
  - `chaveSlaDinamica(etapa: string, parte: "dias" | "ideal" | "desvio"): string` → `` `sla__${etapa}__${parte}` `` (a etapa tem `:`, ex. `kanban:prova`; a pref de largura da prévia separa pelo ÚLTIMO `:`, `PreviaTabela.tsx:58`, então não quebra).
  - `ehColunaSlaDinamica(k: string): boolean` (`sla__…`); `ehChaveSla(k: string): boolean` (as 7 do catálogo ou dinâmica).
  - `type DadosSlaEtapas = { etapas: EtapaSlaConfig[]; kanbanOrder: unknown; itens: ItemLeadtimeRaw[]; slaServico: string | null }`; `lerDadosSlaEtapas(data: unknown): DadosSlaEtapas | null` (sem lista de `itens` ou de `etapas` = `null`).
  - `montarNivelSla(linhasNivel1: readonly Linha[], campos: readonly string[], dados: DadosSlaEtapas): { linhas: Linha[]; colunasDinamicas: string[]; rotulos: Record<string, string> }`.

Algoritmo de `montarNivelSla` (a conta é toda de `leadtime-sla.ts`; aqui só se junta):
1. Produtos = `linhasNivel1` com `_modelo_id`, sem repetir (a 1ª de cada produto; coluna de serviço repete a linha do produto). Linha sem `_modelo_id` é ignorada.
2. `itens` = os de `dados.itens` cujo `modelo_id` está nesses produtos. Para cada origem (`interno`, `revenda`, `importado`; `itensDaOrigem` = `(i.origem ?? "interno") === origem`): `colunas = resolverColunasEtapasSla(dados.etapas, itensDaOrigem, { slaServico, kanbanOrder, origem })` e `linhas = calcularLinhasSla(itensDaOrigem, colunas)`. É o que cada sub-aba do Dashboard faz.
3. Colunas da aba = as do interno; `compra` entra antes da 1ª coluna que não é `planejamento` nem kanban; depois as do comprado que faltarem, na ordem em que vieram.
4. Colunas dinâmicas, por etapa e lado a lado: `dias`, `ideal`, `desvio`, só das partes cujo mestre está em `campos`. Rótulos: `<label> — dias`, `<label> — SLA ideal`, `<label> — desvio`.
5. Linha de saída = as chaves da linha do nível 1 + células da linha de SLA do produto (`etapas[etapa].dias/sla/desvio`; etapa fora das colunas da origem dele = `null`) + `sla_total_dias`, `sla_total_dias_com_prazo`, `sla_total_ideal`, `sla_total_desvio` = `totalDias`, `totalDiasComSla`, `totalSla`, `totalDesvio` quando marcados. Produto sem item de SLA: todas as células de SLA `null`. A ordem das linhas é a do nível 1.

- [ ] **Step 1: Teste que falha** — fixture: `etapas = [{etapa:"planejamento",tipo:"macro",label:"Planejamento",idealDias:7},{etapa:"kanban:prova",tipo:"kanban",label:"prova",idealDias:5},{etapa:"servicos",tipo:"macro",label:"Tempo em produção",idealDias:7}]`, `slaServico: "servicos"`; itens: A interno (`sub1_sla: 10`, `duracoes: {planejamento: 3.2, "kanban:prova": 9.04, servicos: 12}`), B revenda (`duracoes: {compra: 20, servicos: 4}`); nível 1: linhas de A (2 vezes), B e C (sem item), cada uma com `_modelo_id` e `nome`. `campos` = `nome` + as 7.
  ```ts
  const r = montarNivelSla(n1, campos, dados);
  expect(r.linhas.map((l) => l.nome)).toEqual(["A", "B", "C"]);
  const a = r.linhas[0];
  expect(a[chaveSlaDinamica("kanban:prova", "dias")]).toBe(9);
  expect(a[chaveSlaDinamica("kanban:prova", "ideal")]).toBe(5);
  expect(a[chaveSlaDinamica("kanban:prova", "desvio")]).toBe(4);
  expect(a[chaveSlaDinamica("servicos", "ideal")]).toBe(10); // SLA da Subcategoria 1
  expect(a[chaveSlaDinamica("servicos", "desvio")]).toBe(2);
  expect(a).toMatchObject({ sla_total_dias: 24.2, sla_total_dias_com_prazo: 24.2, sla_total_ideal: 22, sla_total_desvio: 2.2 });
  const b = r.linhas[1];
  expect(b[chaveSlaDinamica("compra", "dias")]).toBe(20);
  expect(b[chaveSlaDinamica("compra", "ideal")]).toBeNull();
  expect(b[chaveSlaDinamica("kanban:prova", "dias")]).toBeNull(); // comprado nao tem kanban, como no Dashboard
  expect(b).toMatchObject({ sla_total_dias: 24, sla_total_dias_com_prazo: 4, sla_total_ideal: 7, sla_total_desvio: -3 }); // 4 - 7: a Compra (20) nao tem SLA
  expect(r.linhas[2]).toMatchObject({ nome: "C", sla_total_dias: null });
  expect(r.colunasDinamicas.slice(0, 3)).toEqual(["dias", "ideal", "desvio"].map((p) => chaveSlaDinamica("planejamento", p as never)));
  expect(r.colunasDinamicas.indexOf(chaveSlaDinamica("compra", "dias"))).toBeGreaterThan(r.colunasDinamicas.indexOf(chaveSlaDinamica("kanban:prova", "desvio")));
  expect(r.rotulos[chaveSlaDinamica("planejamento", "ideal")]).toBe("Planejamento — SLA ideal");
  ```
  Paridade com o Dashboard (mesma fixture): para o interno, `montarAbasLeadtimeSla(colunas, calcularLinhasSla(itensInternos, colunas), []).abaProdutos.linhas` — a célula `<Etapa> (dias)` e a `Total (dias) — todas as etapas` do produto A são iguais a `sla__<etapa>__dias` e `sla_total_dias` da linha A. Mais: só `sla_etapa_dias` marcado → nenhuma coluna `__ideal`/`__desvio`; `ehChaveSla("nome") === false`; `lerDadosSlaEtapas({})` é `null`.
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run tests/unit/exportar-sla-etapas.test.ts`.
- [ ] **Step 3: Implementar `sla-etapas.ts`.**
- [ ] **Step 4: Rodar** — o arquivo + `tests/unit/leadtime-sla.test.ts` (intocado). PASS.
- [ ] **Step 5: commit** — `feat(pos-f): montagem pura do nivel SLA por etapa do Exportar`.

### Task 6: Nível "5. SLA por etapa" no Exportar › Produto

**Files:**
- Modify: `src/components/exportar/drivers/produto.tsx` (níveis, `chamarRpc`), `src/components/exportar/drivers/tipos.ts` (`RespostaExport`), `src/lib/exportar/campos-por-tipo.ts` (`catalogoDoTipo("produto")`), `src/lib/exportar/visibilidade.ts` (`colunasDoNivel`), `src/lib/exportar/grade-nivel.ts` (`colunasDaPrevia`), `src/lib/integracao/export.ts` (:99), `src/components/exportar/etiqueta-coluna.ts`, `src/components/exportar/ExportarDados.tsx` (:183, `rotulos`)
- Modify: `src/lib/manual/conteudo/outros.ts`, `docs/regras/exportar.md`, `docs/regras/dashboards.md` (1 linha)
- Test: `tests/unit/exportar-sla-nivel.test.ts` (novo); ajustar `tests/unit/exportar-campos-por-tipo.test.ts` e `exportar-modo.test.ts` no que fixarem

**Interfaces:**
- Consumes: Task 2 (`marcaColunasProprias`, abas), Task 4 (RPC), Task 5 (tudo de `sla-etapas.ts`).
- Produces:
  - `NIVEIS_PRODUTO` + `{ valor: "5", rotulo: "5. SLA por etapa", ajuda: "1 linha por produto; para cada etapa, os dias, o SLA ideal e o desvio (os números do Dashboard › Leadtime)", marcaColunasProprias: true }`; `NOME_ABA_PRODUTO["5"] = "SLA por etapa"`.
  - `RespostaExport` ganha `rotulosExtras?: Record<string, string>`.
  - `catalogoDoTipo("produto")` (e por ele `rotulosDoTipo`, `keysValidasDoTipo`, `rotuloEmQualquerCatalogo`) = `[...CAMPOS_EXPORT, ...CAMPOS_SLA_ETAPA]`; `driverProduto.catalogo` usa isso. `CAMPOS_EXPORT` NÃO muda (o anti-drift front × `v_catalogo` e o `MAPA_EXPORT` seguem valendo).
  - `ETIQUETA_SO_SLA` ("só SLA por etapa") para campo com `niveis` contendo `"5"`.
  - `argsProdutoComSla(campos: string[], niveis: string[]): { camposServidor: string[]; niveisServidor: string[]; querSla: boolean; querNivel1: boolean }` (puro, exportado do driver): tira toda chave `ehChaveSla` e o nível `"5"`; com SLA pedido garante `"1"` em `niveisServidor`; se `camposServidor` ficar vazio usa `["nome"]`.

- [ ] **Step 1: Teste que falha** — `tests/unit/exportar-sla-nivel.test.ts`:
  ```ts
  expect(argsProdutoComSla(["nome", "sla_etapa_dias", "mov_dias"], ["4", "5"])).toEqual({ camposServidor: ["nome", "mov_dias"], niveisServidor: ["1", "4"], querSla: true, querNivel1: false });
  expect(argsProdutoComSla(["sla_total_dias"], ["5"]).camposServidor).toEqual(["nome"]);
  expect(argsProdutoComSla(["nome"], ["1", "2"])).toEqual({ camposServidor: ["nome"], niveisServidor: ["1", "2"], querSla: false, querNivel1: true });
  expect(colunasDoNivel(["nome", "cor_base", chaveSlaDinamica("servicos", "dias"), "sla_total_dias"], "5", catalogoDoTipo("produto"))).toEqual(["nome", chaveSlaDinamica("servicos", "dias"), "sla_total_dias"]);
  expect(colunasDoNivel(["nome", chaveSlaDinamica("servicos", "dias")], "1", catalogoDoTipo("produto"))).toEqual(["nome"]);
  expect(colunasDaPrevia(["nome", "sla_etapa_dias"], ["nome", chaveSlaDinamica("servicos", "dias")])).toEqual(["nome", chaveSlaDinamica("servicos", "dias")]);
  expect(colunasPropriasDoNivel(catalogoDoTipo("produto"), "5")).toHaveLength(7);
  expect(CAMPOS_EXPORT.some((c) => c.key.startsWith("sla_"))).toBe(false);
  ```
  E um teste do driver (RPCs simuladas): 2 chamadas seguidas de `chamarRpc` com o nível `"5"` chamam `exportar_sla_etapas` UMA vez. E um teste de `baixarExport` (molde `tests/unit/export-arquivo.test.ts`, `XLSX.writeFile` capturado): com níveis `["1","5"]` a aba "SLA por etapa" tem o cabeçalho `Tempo em produção — dias` (vindo de `rotulosExtras`) e a coluna dinâmica não é descartada.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Portas das colunas dinâmicas** — `colunasDoNivel`: chave `ehColunaSlaDinamica` vale só no nível `"5"`; `colunasDaPrevia`: acrescenta também as dinâmicas de SLA que a resposta trouxe; `baixarExport` (:99): aceita `ehColunaSlaDinamica`. `etiquetaDaColuna`: o caso `"5"` antes do `"4"`.
- [ ] **Step 4: Driver** — `chamarRpc` do produto: usa `argsProdutoComSla`; chama `exportar_produtos` com os argumentos do servidor; se `querSla`, busca `exportar_sla_etapas` por `qc.fetchQuery({ queryKey: ["exportar-sla-etapas", tenantId], queryFn, staleTime: 60_000 })` (molde `produto.tsx:224`; a RPC devolve a loja inteira, ≈307 KB para 641 itens, e não pode repetir a cada página da prévia nem a cada lote do Baixar), `lerDadosSlaEtapas` (`null` = erro "Não foi possível ler o SLA por etapa."), `montarNivelSla(niveis["1"], campos, dados)`; devolve `colunas` = as do servidor + as 4 de total marcadas + `colunasDinamicas`, `niveis["5"]` = as linhas, `rotulosExtras`, e remove `niveis["1"]` quando `querNivel1` é falso. `total` é o do servidor.
- [ ] **Step 5: Tela** — `ExportarDados.tsx`: `rotulos` = `rotulosDoTipo(tipo)` + `previa.rotulosExtras` na prévia e + `prep.dados.rotulosExtras` no Baixar; a Visão Geral passa a manter só `"1"` e `"2"` (troca o `!== "4"` de :183).
- [ ] **Step 6: Rodar** — o teste novo + `tests/unit/campos-export.test.ts` (anti-drift intocado), `exportar-campos-por-tipo.test.ts`, `exportar-visibilidade.test.ts`, `exportar-grade-colunas.test.ts`, `export-arquivo.test.ts`, `exportar-previa-abas.test.ts`, `import-export-adapter.test.ts`; integração `exportar-produto-movimentacoes.test.ts`. PASS.
- [ ] **Step 7: Manual e regras** — `outros.ts`: nível "5. SLA por etapa", as abas da prévia, as colunas que vêm marcadas, a etiqueta nova. `exportar.md`: bloco do pacote (nível 5 montado no front, RPC, catálogo separado, colunas dinâmicas `sla__…`, abas, colunas próprias). `dashboards.md`: o Exportar lê os mesmos `_core` e as mesmas funções de `leadtime-sla.ts`; mudar a conta lá muda os dois.
- [ ] **Step 8: build + tsc + commit** — `feat(pos-f): nivel SLA por etapa no Exportar de produtos`.

---

## Decisões do planejador (para o revisor conferir)

1. SLA montado no front, sem tocar `_exportar_produtos_core`: "mesma fonte" = mesmos `_core` e mesmas funções TS do Dashboard; reescrever a conta em SQL criaria uma 2ª fonte.
2. A RPC nova exige só a permissão do Exportar (sem módulo Dashboard, sem `dashboard_leadtime`). CONFIRMADO pelo coordenador (Q1).
3. O recorte do nível SLA é o do Exportar: junta por `_modelo_id` nas linhas do nível 1 (mesmo filtro, paginação e total); produto sem medição aparece com as células vazias.
4. Conta por origem como nas sub-abas do Dashboard; colunas da aba = só etapas com medição nos produtos exportados (na prévia, os da página); ordem Planejamento → kanban → Compra → Produção.
5. 7 colunas no grupo "SLA por etapa" (3 mestres por etapa + 4 totais; "Total nas etapas com prazo" entrou pela revisão, para o desvio total fechar), em catálogo separado de `CAMPOS_EXPORT`. O nível sai SEM o rodapé de médias e SEM a aba "Resumo por etapa" do Excel do Dashboard: é 1 linha por produto, pronta para Tabela Dinâmica (o resumo continua no Dashboard).
6. Tecido por mês: só front, zero migration. Pela decisão Q2 do coordenador: Estoque, CQ e Compras se REPETEM em cada linha (Manual e aviso da tela dizem para não somar); Nº do pedido e Entrada são os do mês quando o Nº do pedido está marcado (o servidor manda as linhas de pedido sob o mês); variante sem movimento fica com Mês/Ano "Sem movimento"; "Sem data" e "Ajuste de rolo" continuam. Do planejador: valores de pedido juntos por ", "; "Ajuste de rolo" também no Nº do pedido dessa linha; artigo sem variante também fica como 1 linha "Sem movimento"; o servidor não manda Nº do pedido/Entrada na variante, então sem linha de pedido essas células ficam vazias (falta real de dado); os totais e a cor do arquivo deixam de existir também na aba Cabeçalho; o modo por pedido sem Mês/Ano não muda.
7. Requisito: chave `ajustes_prova_resolvidos`, módulo Desenvolvimento; conta só fio de topo aberto; comprado NÃO é "não se aplica" (sem comentário já passa); permissão do corvo = editar o Desenvolvimento; não entra nos campos obrigatórios. Na cópia, 300 de 308 fios de topo estão abertos: quem ligar o requisito com o kanban automático verá muitos cards recuarem (a prévia do recálculo mostra antes).
8. (Retirada pela Q2.) O texto de "aba vazia" e a porta `textoPreviaVazia` saíram do plano: com a linha "Sem movimento" a aba não fica mais vazia.
9. Card já enviado à Explosão com ajuste aberto: não mexi na trava; resolve-se pelo "Editar" que já existe (vai no aviso do requisito e no Manual).
10. Migrations novas entram nos testes pelo padrão `POSF_TXN=1` (helper + bloco em `db.ts`), sem aplicar na cópia; `dropObrigSePreciso` desfaz a `999940` antes de tocar a `999600`.
11. Prévia: abas só no modo Exportar com 2+ níveis; marcar o nível marca as colunas próprias dele no clique; para quem já tem o nível marcado sem colunas, aviso + botão na aba (não há correção automática da preferência).
12. Duas migrations (`999940` kanban, `999950` SLA; números reservados); a `999950` não tem `_down_drop` (o `_down` já é o DROP). Na `999940`, DROP TRIGGER só no `_down_drop`.
