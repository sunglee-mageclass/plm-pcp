# Mural em Estilo & Engenharia — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a equipe de Estilo abre `/criacao/mural` e vê a coleção como na parede (coleção › subcoleção › lançamento › Novidades/Repetições › fila por tecido), com zoom, adesivos, vagas que viram card, fotos de referência, setas ao vivo e pedido de troca de lançamento com aprovação.

**Architecture:** página React do próprio sistema (caminho A do desenho). Uma função PURA transforma cards + estrutura da coleção em faixas/painéis/blocos/grupos/filas; o quadro é HTML/CSS em fluxo normal dentro de um contêiner com `transform` (zoom e arrastar), então ele "se arruma sozinho". Parte 1 só lê (consultas diretas, sem migration). Partes 2 e 3 criam 4 tabelas `mural_*` com RPC = wrapper + `_core`; a aprovação da troca grava `modelos` por UPDATE direto dentro do `_core` (os gatilhos do card fazem o resto, como no `otb_atribuir_card`).

**Tech Stack:** Vite + React + TS, TanStack Router/Query, Tailwind + shadcn, Supabase (Postgres, RLS, Realtime broadcast, Storage), Vitest (unit + integração transacional na cópia local). **Nenhuma dependência nova.**

**Spec:** `docs/superpowers/specs/2026-12-21-mural-estilo-engenharia-design.md` (aprovado pelo dono em 21/dez; ler junto. Este plano não reabre decisão dele; onde o código contradiz o desenho, ver "Decisões do plano"). Mockup (só visual): `/private/tmp/claude-501/s/752941776948/scratchpad/mural/project/Main.dc.html` e `Aprovacoes.dc.html`.

## Global Constraints

- **Pasta e branch:** `plm-pcp/.claude/worktrees/mural`, branch `mural/integra`. Commit: `git commit --only -- <arquivos>` com trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Antes de cada commit: `npm run build` e `npx tsc --noEmit 2>&1 | grep -E "TS2304|mural"` (saída vazia).
- **Banco:** só a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt`, nunca `~/.sistrama`. Migration aplicada na cópia só pelo coordenador, depois da revisão; os testes aplicam DENTRO da transação (`aplicarArquivo` de `tests/integration/mig-txn.ts`, nunca `\i`).
- **Vitest:** sempre `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run <caminho literal do arquivo>`.
- **Worker:** 2.570 KiB de 2.950 KiB. Sem biblioteca de quadro branco, de desenho ou de gesto.
- **RPC = wrapper + `_core`** (invariante 9): wrapper `SECURITY DEFINER SET search_path = public`, ordem fixa **login → `PERFORM public._exige_modulos('criacao')` → `PERFORM public._seg_exige_pagina(<chave>)` → `_core`**; `REVOKE EXECUTE ON FUNCTION public._xxx_core(...) FROM PUBLIC, anon, authenticated;`; wrapper `REVOKE … FROM PUBLIC, anon; GRANT … TO authenticated, service_role;`. Função que reusa outra chama o `_core` dela, nunca o wrapper.
- **Anti-drift de módulo:** acrescentar `{ re: /^mural_/, dono: "criacao" }` em `DONOS` de `tests/integration/mod-antidrift.test.ts`. Nenhuma RPC do Mural usa `_exige_modulos('otb')`.
- **Auditoria:** toda gravação deixa autor e hora. Tabela de linha simples = gatilho `fn_audit`; ação nomeada = `_audit_acao(_verbo, _entidade, _tabela, _registro_id, _tenant, _descricao, _dados, _critica)` com `_entidade = 'Mural'`.
- **`RAISE` só ASCII**, no formato `prefixo: detalhe`; a tela traduz em `src/lib/erro-mensagem.ts` (função nova `mensagemMural`, chamada de dentro de `mensagemErro`). Não encontrado = `nao_encontrado: mural_<x>` (P0002) + entrada em `TEXTOS_NAO_ENCONTRADO`.
- **`_down_drop` varre o texto de todas as funções:** em comentário de função, não citar nome de função, tabela ou coluna que ela não usa.
- **Tabela nova:** molde `supabase/migrations/20261230100000_lancamento_opcoes.sql` (guardas de dependência, `SET LOCAL lock_timeout = '1500ms'`, `REVOKE ALL … FROM PUBLIC, anon, authenticated` + `GRANT SELECT … TO authenticated`, gatilho `fn_audit`, **`CREATE POLICY` como último comando antes do `COMMIT`**, pós-condições) e os dois inversos dela (`_down` = neutraliza, `_down_drop` = apaga, com `app.confirmo_…`). Policy de SELECT **permissiva** `tenant_id = get_user_tenant_id()` (nenhuma RESTRICTIVE: regra M12 do Realtime). Escrita só pelas RPCs. `ALTER PUBLICATION supabase_realtime ADD TABLE` (a publicação não é `FOR ALL TABLES`).
- **Subcoleção por id** nas tabelas novas (FK `colecao_subcolecoes`, `ON DELETE SET NULL`). **Nada de `UNIQUE` simples em FK** (regra do embed): unicidade por gatilho + índice plano.
- **Foto:** só `fotoPrincipal`/`useFotoUrl`/`fotosDoModelo` (`src/lib/foto-principal.ts`, `src/hooks/useFotoUrl.ts`). Proibidos os literais de `tests/unit/foto-hierarquia-antidrift.test.ts` (ex.: `fotos[0]`, `fotos_modelo?.[0]`, `.croqui_url ||`).
- **Coleção pelo rótulo:** todo `select` que lê `modelos.colecao` pede `EMBED_COLECAO` (`colecoes(nome)`) e passa por `comRotuloColecaoLista` (`src/lib/colecao-rotulo.ts`).
- **Cores:** nenhum hex, `oklch()` ou `hsl()` fora de `src/styles.css`. Tags e adesivos por token novo em `styles.css`, exportado em `src/lib/chart-colors.ts`. Novidades = tom `success`, Repetições = tom `danger` (`TONE_BG`/`TONE_FG`).
- **UI:** `docs/regras/ui-edicao.md`. Editar = Sheet; criar/confirmar = Dialog; leitor navega por `SheetContentNavegavel` + `BotaoNavegacao` (`src/components/shared/leitura-navegavel.tsx`); o que grava continua `<button>` sob a trava.
- **Carga:** `queryKey` própria (`"mural-dados"`); `if (error) throw error`; nunca decidir "vazio" de `data ?? []`; paginar com `buscarTodas` (`src/lib/buscar-todas.ts`).
- **Realtime:** tabela nova que a tela lê entra em `REALTIME_INVALIDATION_TABLES`/`BUSINESS_TABLES` com o token da queryKey **e** na lista esperada de `tests/unit/realtime-invalidation-map.test.ts` (o teste exige `.from("<tabela>")` vivo em `src/`).
- **Storage:** bucket `modelos`, caminho por `tenantPrefix()` + `sanitizeStorageName()` (`src/lib/storage-tenant.ts`).
- **Tabela/RPC fora do `types.ts`:** cast `as any`, como o resto do código.
- **Valores do desenho:** rota `/criacao/mural`; abas "Quadro" e "Aprovações"; tags `INT`/`PA` (`#8a4b0f`)/`PI` (`#5b2a86`); datas do clique = `data_desenho_tecnico`, `data_aprovacao`, `data_piloto1`, `lacrado_em`; canal `colab-cursor:mural:<tenant>`; no máximo 8 mensagens de cursor por segundo por pessoa (intervalo 125 ms); meta = coleção de ~300 peças abre em menos de 2 s na prévia.

## Decisões do plano (o desenho deixou ao construtor, seção 11)

| # | Decisão | Por quê (1 linha) |
|---|---|---|
| D1 | Menu: `LINKS_EXTRAS` em `src/lib/nav.ts` (sem `PageDef`), lido por `app-sidebar.tsx` **e** `SectionHub.tsx` | `PageDef` nova criaria chave de permissão; o hub de `/criacao` é o menu no celular e o desenho não o citou |
| D2 | Leitura por consultas diretas (sem RPC `mural_dados`) | a Parte 1 não pode ter migration; a RLS de loja já cobre; paginação por `buscarTodas` |
| D3 | Reprovado = `ehReprovado` de `src/lib/reprovado.ts`, calculado na montagem; some do quadro salvo com "Mostrar reprovados" | predicado único do sistema (`kanban.md`) |
| D4 | Zoom/arrastar: estado `{zoom, x, y}` + `transform: translate() scale()` e eventos de ponteiro nativos; limites 0,1 a 2 | sem dependência; funções puras testáveis |
| D5 | Foto preguiçosa: `IntersectionObserver` (margem 600 px) monta `useFotoUrl` só da peça perto da tela. **Sem miniatura reduzida** | não existe helper de assinatura em lote no cliente nem transformação de imagem em uso; `useSignedUrl` já guarda a URL em cache. Medir os 2 s na prévia (Task 7) |
| D6 | Vista guardada por `useUserPref("ui", "mural", "vista:<chave da coleção>", [])` como `[zoom, x, y]` em texto | o hook só guarda `string[]` |
| D7 | Vaga exige `colecao_id` (coleção cadastrada); coleção só em texto não tem "+ vaga" nem é destino de troca | `_plan_tecido_criar_card_core` recusa coleção sem id |
| D8 | Novidade: `_mural_vaga_virar_card_core` chama `_plan_tecido_criar_card_core` e depois grava `semana`, `versao = 1` e a data do lançamento | o `_core` do Plan. Tecido não grava `semana` nem `versao` |
| D9 | **Repetição: o Duplicar é código de tela** (`PlanejamentoDetail.tsx:1487`), não RPC. Extrai-se `duplicarCard()` para uma lib usada pelo Sheet e pelo Mural; depois a RPC `mural_vaga_concluir` apaga a vaga | contradiz o "mesma transação" do desenho 6.1; portar o Duplicar para SQL duplicaria a regra. Se o 2º passo falhar, o card existe e a vaga fica (dá para excluir) |
| D10 | Ocupar vaga do Plan. Tecido: o servidor monta os `materiais` a partir do plano SALVO da vaga; só aparecem vagas "simples" (sem vínculo de OC, sem distribuição por loja, toda cor com variante real) | medido na cópia (transação revertida): payload magro APAGA as cores planejadas da vaga (1 → 0); payload montado do plano salvo preserva tudo (13 vagas, 37 cores, 0 perdidas, 0 recusas) |
| D11 | Aprovação grava `modelos` por UPDATE direto no `_core` (não por `salvar_card_planejamento`) | o salvar do Sheet não tem `_core`, exige editar a página e pede o card inteiro; as regras desses 3 campos vivem em gatilhos de `modelos` (precedentes: `otb_atribuir_card`, `BulkEditDialog`) |
| D12 | Pedido velho: gatilho em `modelos` compara o "de" por id da subcoleção (nome atual), não por texto guardado | renomear subcoleção no OTB reescreve `modelos.subcolecao` de todos os cards e cancelaria tudo |
| D13 | Ordem de travas: sempre `modelos FOR UPDATE` → linha do pedido | o gatilho do pedido velho já roda com o card travado; ordem inversa daria deadlock |
| D14 | Recusar exige motivo; aprovar aceita motivo vazio | recusa sem motivo não ajuda quem pediu |
| D15 | Permissão nova é seção comum, sem migration e sem backfill (ninguém aprova até o admin conceder; admin da loja e super admin passam por `user_can_edit`) | fala do dono: "permissão dada pelo admin" |
| D16 | Manual: seções novas dentro de `criacao_planejamento` em `src/lib/manual/conteudo/criacao.ts` | o Manual é montado por chave de página e o Mural não tem chave própria |
| D17 | Trava da Integração: a tela não lê `integracao_produtos`; mostra a recusa do servidor | a leitura dessa tabela depende de outra permissão |
| D19 | **CONFIRMADO pelo dono 21/dez (pergunta 9: A).** Card comprado (PA/PI): a aprovação leva o produto espelho junto (`produtos_acabados`/`produtos_importados`: `colecao_id`, `subcolecao`, `semana`) | hoje nenhum produto diverge do card em coleção (0 de 312); sem isso o produto ficaria na coleção antiga na tela dele. O salvar do produto não regrava esses campos no card (conferido), então a troca não se desfaz. **Confirmar com o dono no roteiro** |
| D20 | Coleção `orcamento`: os lançamentos da subcoleção = `semanas[]` ∪ `colecao_semanas.semana`; lançamentos de `colecao_semanas` sem subcoleção pertencem ao painel "Sem subcoleção" | na cópia as 13 subcoleções de orçamento têm `semanas[]` vazio, e 7 das 15 coleções de orçamento não têm subcoleção |
| D21 | Repetição: card base só `origem = interno`; a cópia fica na fila do Tecido 1 DELE (o Dialog avisa quando difere do tecido da vaga) | o Duplicar copia o BOM inteiro; comprado nasce pelas telas de Produto Acabado/Importado (desenho 5.5) |
| D22 | Auditoria: `x`, `y` e `rev` do adesivo ficam fora da lista de números visíveis (`mascara.ts` / função SQL equivalente) | não são informação para quem lê; entrar na lista exigiria trocar função com md5 fixado |
| D18 | 3 migrations: `20261231940000` (vagas), `…950000` (adesivos + referências), `…960000` (pedidos) | última existente = `20261231930000`; uma por tarefa de banco |

## Impacto cruzado (desenho 6.5) — o que muda em cada tela quando a troca é aprovada

| Tela | Efeito | Regra |
|---|---|---|
| Kanban | `trg_kanban_fila_upd_campos_d` reenfileira o card (campos D) | `kanban.md` |
| Plan. Tecido / OTB | o card passa a contar na coleção/subcoleção de destino; a vaga do plano continua ligada ao card | `otb-plan-tecido.md` |
| Grade E1 | nada é regravado; a comparação plano × card segue a vaga ligada | `grade-e1-plano-x-card.md` |
| Lacrado, lançado, Integração | pedido e aprovação recusam antes de gravar | `lacrado.md`, `integracao-api.md` |
| Produto Acabado/Importado | o produto espelho acompanha o card na aprovação (D19); as outras portas (Sheet, edição em massa) seguem como hoje, sem levar o produto (na cópia, 11 de 312 já divergem em subcoleção) | `produto-acabado-importado.md` — confirmar com o dono no roteiro |
| OTB apaga subcoleção | vagas, adesivos e fotos vão para "Sem subcoleção"/faixa (`SET NULL`); pedido pendente com destino apagado é recusado na aprovação | D12 |
| OTB renomeia subcoleção | nada se perde; pedido pendente continua válido | D12 |
| OTB tira lançamento de `semanas[]` | peças e vagas aparecem no bloco "lançamento fora da lista" | desenho 5.2 |
| Auditoria | pedido, decisão e cancelamento = `_audit_acao`; o UPDATE do card = `fn_audit` de `modelos` | `auditoria.md` |

## Review Focus

1. **Quem só VÊ o Planejamento** abre o Mural, troca de aba, usa zoom e abre a peça; não vê nenhum controle de escrita habilitado → teste na Task 6.
2. **Ocupar vaga do Plan. Tecido que já tem plano** não apaga as cores planejadas da vaga → teste na Task 8.
3. **Renomear subcoleção no OTB com pedido pendente** não cancela o pedido; **apagar a subcoleção de destino** faz a aprovação recusar com mensagem → testes na Task 14.
4. **Coleção com mais de 1.000 cards** carrega inteira; falha de carga mostra erro e "Tentar de novo", nunca um quadro vazio → testes na Task 3.
5. **Duas pessoas ao mesmo tempo:** a mesma vaga vira card uma vez só; dois pedidos para a mesma peça deixam 1 pendente → testes nas Tasks 8 e 14.

## File Structure

```
src/lib/mural/tipos.ts            tipos (MuralCard, FaixaMural, …)
src/lib/mural/organizar.ts        organizarMural (pura) + mesDoPainel, dataDoLancamento
src/lib/mural/consulta.ts         buscarMural (consultas) + montarEntradaMural (pura)
src/lib/mural/vista.ts            zoomNoPonto, caberNaTela, limitarZoom, vista ⇄ pref (puras)
src/lib/mural/ancora.ts           chave de âncora + conversão ponto ⇄ âncora (puras)
src/lib/mural/cursor.ts           criarEmissorCursor, limparCursoresParados (puras)
src/lib/duplicar-card.ts          duplicarCard (extraído do Sheet)
src/hooks/useMuralDados.ts        query "mural-dados"
src/hooks/useVistaQuadro.ts       zoom/arrastar + preferência
src/hooks/useCursoresAoVivo.ts    canal de broadcast reutilizável
src/components/shared/CursoresAoVivo.tsx   setas + nomes (reutilizável)
src/components/mural/             MuralPage, MuralCabecalho, MuralQuadro, MuralFaixa, MuralPainel, MuralBloco,
                                  MuralFila, MuralPeca, MuralFoto, MuralReferencias, MuralPecaSheet, MuralVagaCartao,
                                  CriarCardDaVagaDialog, MuralAdesivoNota, MuralTrocaArea, MuralAprovacoes
src/routes/_authenticated/criacao.mural.tsx
supabase/migrations/20261231940000_mural_vagas.sql                 (+ rollback _down, _down_drop)
supabase/migrations/20261231950000_mural_adesivos_referencias.sql  (+ rollback _down, _down_drop)
supabase/migrations/20261231960000_mural_pedidos_troca.sql         (+ rollback _down, _down_drop)
tests/unit/mural-*.test.ts(x) · tests/integration/mural-helpers.ts · tests/integration/mural-*.test.ts
docs/regras/mural.md · savepoints/deploy-mural/kit/
```

---

# PARTE 1 — Quadro de leitura (só site, nenhuma mudança no banco)

### Task 1: Rota, menu e casca da página

**Files:**
- Create: `src/routes/_authenticated/criacao.mural.tsx`, `src/components/mural/MuralPage.tsx`
- Modify: `src/lib/nav.ts`, `src/components/app-sidebar.tsx:154-170`, `src/components/SectionHub.tsx:35-47`, `src/routeTree.gen.ts` (gerado pelo `npm run build`; commitar junto)
- Test: `tests/unit/mural-nav.test.ts`

**Interfaces:**
- Produces: `LINKS_EXTRAS: LinkExtra[]` e `linksExtrasVisiveis(modulo: string, pode: (pageKey: string) => boolean): LinkExtra[]` em `nav.ts`, com `type LinkExtra = { modulo: string; key: string; label: string; description: string; url: string; pageKey: string; icon: LucideIcon }`. Único item: `{ modulo: "criacao", key: "mural", label: "Mural", description: "A coleção como na parede: peças por lançamento e tecido.", url: "/criacao/mural", pageKey: "criacao_planejamento", icon: LayoutGrid }`.
- Produces: `<MuralPage aba onAba />` com `type AbaMural = "quadro" | "aprovacoes"`; a rota valida `?aba=` (padrão `quadro`).

- [ ] **Step 1: Teste que falha**

```ts
import { linksExtrasVisiveis, LINKS_EXTRAS, PAGE_URLS } from "@/lib/nav";
it("Mural aparece para quem vê o Planejamento e some para quem não vê", () => {
  expect(linksExtrasVisiveis("criacao", (k) => k === "criacao_planejamento").map((l) => l.url)).toEqual(["/criacao/mural"]);
  expect(linksExtrasVisiveis("criacao", () => false)).toEqual([]);
  expect(linksExtrasVisiveis("pcp", () => true)).toEqual([]);
});
it("o Mural não cria chave de página", () => {
  expect(Object.keys(PAGE_URLS)).not.toContain("criacao_mural");
  expect(LINKS_EXTRAS[0].pageKey).toBe("criacao_planejamento");
});
```

- [ ] **Step 2:** `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/mural-nav.test.ts` → FALHA (`linksExtrasVisiveis` não existe).
- [ ] **Step 3:** implementar `LINKS_EXTRAS`/`linksExtrasVisiveis` em `nav.ts`.
- [ ] **Step 4:** em `app-sidebar.tsx`, depois do `.map` dos `subs`, acrescentar os links extras do módulo com `pode = (k) => isAdmin || isSuperAdmin || isTenantAdmin || canView(k)`; em `SectionHub.tsx`, acrescentar ao fim de `blocks` (com `n: 0`). O item fica logo depois de "Planejamento de Produto".
- [ ] **Step 5:** criar a rota (molde `criacao.armario.tsx`): `createFileRoute("/_authenticated/criacao/mural")`, `validateSearch` de `aba`, `<RequirePermission page="criacao_planejamento"><MuralPage …/></RequirePermission>`. `MuralPage`: `<Breadcrumb>` "Estilo & Engenharia › Mural", `Tabs` "Quadro"/"Aprovações" (a 2ª mostra "Em construção" até a Task 16) e área vazia do quadro.
- [ ] **Step 6:** rodar o teste → PASSA; `npm run build` → sem erro e `routeTree.gen.ts` contém `/criacao/mural`.
- [ ] **Step 7:** rodar `tests/unit/auditoria-sidebar.test.ts` e `tests/unit/exportar-dados-sidebar.test.ts` → PASSAM (o menu não regrediu).
- [ ] **Step 8: Commit** `feat(mural): rota /criacao/mural, item no menu e no hub`.

### Task 2: Função pura de organização

**Files:**
- Create: `src/lib/mural/tipos.ts`, `src/lib/mural/organizar.ts`
- Test: `tests/unit/mural-organizar.test.ts`

**Interfaces (Produces):**

```ts
export type OrigemMural = "interno" | "revenda" | "importado";
export type MuralCard = {
  id: string; nome: string; ref: string | null; origem: OrigemMural; versao: number;
  colecaoChave: string;            // "id:<uuid>" | "txt:<rótulo>"
  subcolecao: string | null; semana: string | null; artigoTecido1: string | null;
  reprovado: boolean; lacrado: boolean; lacradoEm: string | null; lancado: boolean;
  dataLancamento: string | null; dataLancamentoReal: string | null;
  dataDesenhoTecnico: string | null; dataAprovacao: string | null; dataPiloto1: string | null;
  fontesFoto: FontesFoto; fotosReferencia: string[];
};
export type MuralColecao = { chave: string; id: string | null; nome: string; tipo: "poder_venda" | "orcamento" | null;
  semanasSoltas: string[]; datasSoltas: Record<string, string> };   // lançamentos sem subcoleção (orçamento, D20)
export type MuralSubcolecao = { id: string; colecaoId: string; nome: string; ordem: number; semanas: string[];
  datas: Record<string, string>; dataPadrao: string | null };   // semanas e datas já resolvidas (PV: semanas[] e datas_semanas; orçamento: colecao_semanas)
export type MuralVaga = { id: string; colecaoId: string; subcolecaoId: string | null; semana: string | null;
  grupo: "novidade" | "repeticao"; artigoId: string | null; nomeProvisorio: string | null; criadoPor: string | null; criadoPorNome: string | null };
export type EntradaMural = { colecoes: MuralColecao[]; subcolecoes: MuralSubcolecao[]; cards: MuralCard[]; vagas: MuralVaga[];
  artigos: Record<string, string>; lancamentos: LancamentoOpcao[]; mostrarReprovados: boolean };
export type FilaMural = { chave: string; tipo: "tecido" | "acabado" | "importado" | "sem_tecido"; artigoId: string | null; nome: string; cards: MuralCard[]; vagas: MuralVaga[] };
export type GrupoMural = { filas: FilaMural[] };
export type BlocoMural = { chave: string; semana: string | null; titulo: string; data: string | null;
  tipo: "normal" | "fora_da_lista" | "sem_lancamento"; novidades: GrupoMural; repeticoes: GrupoMural };
export type PainelMural = { chave: string; subcolecaoId: string | null; nome: string;
  tipo: "cadastrada" | "nao_cadastrada" | "sem_subcolecao"; mes: string | null; blocos: BlocoMural[] };
export type FaixaMural = { chave: string; colecaoId: string | null; nome: string; paineis: PainelMural[] };
export function organizarMural(e: EntradaMural): FaixaMural[];
export function mesDoPainel(datasIso: (string | null)[]): string | null;
export function dataDoLancamento(sub: MuralSubcolecao | null, semana: string | null, colecao?: MuralColecao): string | null;  // sub: datas[semana] ?? dataPadrao; sem sub: colecao.datasSoltas[semana]
export function chavePainel(colecaoChave: string, subcolecaoId: string | null, nomeSolto?: string | null): string; // "sub:<uuid>" | "faixa:<colecaoChave>" | "solta:<colecaoChave>:<nome>"
```

- [ ] **Step 1: Testes que falham** (um `it` por regra; fábricas `card()`, `sub()` no próprio arquivo):

```ts
it("hierarquia: faixa › painel na ordem de `ordem` › bloco por lançamento › grupos › fila por tecido em ordem alfabética", …);
// 2 subcoleções (ordem 2 e 1), semanas ["1","2"], cards v1 e v2 em tecidos "Viscose" e "Algodão":
// faixas[0].paineis.map(p => p.nome) = ["B", "A"] pela ordem; blocos[0].titulo = "Lançamento 1";
// blocos[0].novidades.filas.map(f => f.nome) = ["Algodão", "Viscose"]; card versao 2 só em repeticoes.
it("subcoleção vazia e lançamento sem peça aparecem", …);          // painel com 2 blocos e filas []
it("usa o nome configurável do lançamento", …);                     // lancamentos [{numero:1,nome:"Drop A"}] → "Lançamento Drop A"
it("versão vazia ou 1 = novidade; 2 ou mais = repetição", …);
it("comprados: filas Acabado e Importado depois das de tecido", …); // tipos na ordem ["tecido","acabado","importado"]
it("interno sem Tecido 1 vai para a fila Sem tecido, no fim", …);
it("card sem subcoleção → painel Sem subcoleção no fim da faixa", …); // tipo "sem_subcolecao"
it("subcoleção que não existe mais → painel nao_cadastrada com o nome do card", …);
it("sem lançamento → bloco sem_lancamento no fim; lançamento fora de semanas[] → bloco fora_da_lista", …);
it("coleção só em texto agrupa pelo rótulo e a subcoleção pelo texto do card", …); // colecaoId null, painel nao_cadastrada
it("coleção sem nenhuma subcoleção: painel Sem subcoleção com os blocos de semanasSoltas, mesmo sem peça", …);
it("reprovado some; com mostrarReprovados volta", …);
it("peças por REF crescente, depois nome; sem REF por último", …);
it("vaga entra na fila do tecido dela e cria a fila se não existir; vaga de subcoleção apagada vai para Sem subcoleção", …);
it("mesDoPainel", () => {
  expect(mesDoPainel(["2027-02-18", "2027-03-04"])).toBe("FEVEREIRO & MARÇO");
  expect(mesDoPainel(["2027-02-18", "2027-02-25"])).toBe("FEVEREIRO");
  expect(mesDoPainel([null])).toBeNull();
});
it("dataDoLancamento: a data do lançamento vence a data padrão da subcoleção", …);
it("nada some: a soma dos cards das filas = cards não reprovados da entrada", …);
```

- [ ] **Step 2:** rodar `tests/unit/mural-organizar.test.ts` → FALHA.
- [ ] **Step 3:** implementar. Datas tratadas como texto `AAAA-MM-DD` (sem `new Date()` com fuso); meses por tabela fixa PT-BR; ordenação por `localeCompare("pt-BR", { numeric: true })`; nome do lançamento por `nomeLancamento` de `src/lib/lancamentos-opcoes.ts`.
- [ ] **Step 4:** rodar → PASSA.
- [ ] **Step 5: Commit** `feat(mural): funcao pura de organizacao do quadro`.

### Task 3: Leitura dos dados

**Files:**
- Create: `src/lib/mural/consulta.ts`, `src/hooks/useMuralDados.ts`
- Modify: `src/lib/realtime-invalidation-map.ts` (token `"mural-dados"` nas tabelas `modelos` e `colecoes`)
- Test: `tests/unit/mural-consulta.test.ts`, `tests/unit/realtime-invalidation-map.test.ts` (já existe; tem de continuar passando)

**Interfaces:**
- Consumes: tipos da Task 2; `buscarTodas`, `EMBED_COLECAO`, `comRotuloColecaoLista`, `ehReprovado`, `artigoTecido1DoEmbed`, `normalizarLancamentoOpcoes`.
- Produces: `COLUNAS_MURAL` (texto do select), `montarEntradaMural(bruto: BrutoMural, mostrarReprovados: boolean): EntradaMural` (pura), `buscarMural(cliente, filtro: { colecaoIds: string[]; textos: string[] }): Promise<BrutoMural>`, `opcoesDeColecao(cliente): Promise<MuralColecao[]>`, e `useMuralDados(filtro, mostrarReprovados): { faixas: FaixaMural[]; entrada: EntradaMural | null; carregando: boolean; erro: boolean; tentarDeNovo: () => void }`. `queryKey = ["mural-dados", tenantId, [...colecaoIds].sort(), [...textos].sort()]`.

`COLUNAS_MURAL` = `id, nome, ref, ref_auto, origem, colecao, colecao_id, colecoes(nome), subcolecao, semana, versao, status_planejamento, status_desenvolvimento, lacrado, lacrado_em, lancado, data_lancamento, data_lancamento_real, data_desenho_tecnico, data_aprovacao, data_piloto1, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia, modelo_tecidos(artigo_id, numero, tipo)`. Demais leituras: `colecoes(id, nome, tipo)`, `colecao_subcolecoes(id, colecao_id, nome, ordem, semanas, datas_semanas, data_lancamento, colecao_semanas(semana, data))`, `colecao_semanas(colecao_id, semana, data)` com `subcolecao_id` nulo, `artigos(id, nome)` só dos ids usados, `lancamento_opcoes`. Vagas, adesivos, referências e pedidos entram nas Partes 2 e 3 (listas vazias agora).

- [ ] **Step 1: Testes que falham**

```ts
it("montarEntradaMural: REF = ref, senão ref_auto; rótulo pela coleção do OTB; Tecido 1 pelo embed", …);
it("datas do lançamento: PV usa datas_semanas; orçamento usa colecao_semanas.data", () => {
  // sub PV { datas_semanas: {"1":"2027-02-18"}, data_lancamento: "2027-02-01" } → datas {"1":"2027-02-18"}, dataPadrao "2027-02-01"
  // sub orçamento { semanas: [], colecao_semanas: [{semana:"2", data:"2027-03-04"}] } → semanas ["2"], datas {"2":"2027-03-04"}
  // colecao_semanas com subcolecao_id nulo → colecao.semanasSoltas / datasSoltas
});
it("COLUNAS_MURAL pede o embed da coleção", () => expect(COLUNAS_MURAL).toContain("colecoes(nome)"));
it("mais de 1.000 cards: buscarMural junta todas as páginas", async () => {
  // cliente falso que devolve 1000 + 1000 + 250 linhas por range → resultado.modelos.length === 2250
});
it("erro em qualquer consulta é lançado (não vira lista vazia)", async () => {
  await expect(buscarMural(clienteQueFalha, { colecaoIds: ["x"], textos: [] })).rejects.toBeTruthy();
});
```

- [ ] **Step 2:** rodar `tests/unit/mural-consulta.test.ts` → FALHA.
- [ ] **Step 3:** implementar `consulta.ts` (filtro: `.in("colecao_id", ids)`; para os textos, `.is("colecao_id", null).in("colecao", textos)`; ambos por `buscarTodas`) e `useMuralDados` (`enabled` só com loja resolvida e filtro não vazio; `throw` no `queryFn`).
- [ ] **Step 4:** acrescentar `"mural-dados"` ao mapa do Realtime; rodar os 2 arquivos de teste → PASSAM.
- [ ] **Step 5:** rodar `tests/unit/colecao-rotulo-antidrift.test.ts` → PASSA.
- [ ] **Step 6: Commit** `feat(mural): leitura dos dados do quadro`.

### Task 4: O quadro (faixas, painéis, blocos, filas, peça, fotos de referência dos cards)

**Files:**
- Create: `src/components/mural/{MuralCabecalho,MuralQuadro,MuralFaixa,MuralPainel,MuralBloco,MuralFila,MuralPeca,MuralFoto,MuralReferencias}.tsx`
- Modify: `src/components/mural/MuralPage.tsx`, `src/styles.css` (tokens), `src/lib/chart-colors.ts`
- Test: `tests/unit/mural-quadro-render.test.tsx`

**Interfaces:**
- Consumes: `useMuralDados`, tipos da Task 2.
- Produces: tokens `--mural-tag-int` (= navy do tema), `--mural-tag-pa` (`#8a4b0f`), `--mural-tag-pi` (`#5b2a86`) em `styles.css` e `export const MURAL_TAG: Record<OrigemMural, { sigla: "INT" | "PA" | "PI"; cor: string }>` em `chart-colors.ts`; `referenciasDoPainel(cards: MuralCard[]): { path: string; ref: string | null }[]` (sem repetir o mesmo arquivo) e `colunasDaGrade(n: number): number` (= `Math.min(6, Math.ceil(Math.sqrt(n)))`, mínimo 1) exportadas de `MuralReferencias.tsx`; `<MuralPeca card mostrarDatas pendente onAbrir />`; atributo `data-mural-ancora={chavePainel(…)}` em cada painel e faixa (as Partes 2 usam). Cabeçalho: filtro de coleção (várias; guardado por `useUserPref("filtro", "mural", "colecoes", [])`), interruptores "Mostrar datas nas peças" e "Mostrar reprovados", legenda do mockup.

- [ ] **Step 1: Testes que falham** (render com `@testing-library/react`, molde `tests/unit/foto-hierarquia-produto-card-render.test.ts`; `useMuralDados` mockado com uma entrada pequena)

```tsx
it("peça mostra tag de origem, REF, Lanç. e Lacre", …);       // textos "INT", "1234", "Lanç. 18/02", "sem lacre"
it("data real vence a prevista e leva o selo real", …);        // "Lanç. 20/02" + "real"
it("repetição mostra o selo ↻ v2", …);
it("interruptor de datas esconde Lanç. e Lacre", …);
it("painel mostra o mês e as fotos de referência dos cards com o selo do card", …); // "FEVEREIRO & MARÇO", "do card REF 1234"
it("referenciasDoPainel não repete o mesmo arquivo; colunasDaGrade(1)=1, (4)=2, (5)=3, (40)=6", …);
it("estado de erro mostra Tentar de novo e nenhum painel", …);
it("sem coleção escolhida mostra o convite para escolher", …);
```

- [ ] **Step 2:** rodar `tests/unit/mural-quadro-render.test.tsx` → FALHA.
- [ ] **Step 3:** implementar os componentes em fluxo normal (flex/grid; nenhum `position: absolute` para peça). `MuralFoto` usa `useFotoUrl(card.fontesFoto)` e só monta quando um `IntersectionObserver` (margem 600 px) marca a peça como próxima; antes disso, um quadro cinza do mesmo tamanho. A fonte da foto (modelo, croqui, desenho técnico, referência) aparece no canto inferior direito, derivada do caminho devolvido por `useFotoUrl`.
- [ ] **Step 4:** rodar → PASSA; rodar `tests/unit/foto-hierarquia-antidrift.test.ts` e `tests/unit/ui-padroes-antidrift.test.ts` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): quadro com faixas, paineis, lancamentos, filas e pecas`.

### Task 5: Zoom, arrastar e vista guardada

**Files:**
- Create: `src/lib/mural/vista.ts`, `src/hooks/useVistaQuadro.ts`
- Modify: `src/components/mural/MuralQuadro.tsx` (barra "+", "−", "%", "Tudo"; ferramenta Mover)
- Test: `tests/unit/mural-vista.test.ts`

**Interfaces (Produces):**

```ts
export type Vista = { zoom: number; x: number; y: number };
export const ZOOM_MIN = 0.1, ZOOM_MAX = 2;
export function limitarZoom(z: number): number;
export function zoomNoPonto(v: Vista, fator: number, px: number, py: number): Vista;   // o ponto (px,py) da tela fica parado
export function caberNaTela(conteudo: { w: number; h: number }, tela: { w: number; h: number }, margem?: number): Vista;
export function vistaParaPref(v: Vista): string[]; export function prefParaVista(p: string[]): Vista | null;
export function useVistaQuadro(chavePref: string): { vista: Vista; alvoRef: RefObject<HTMLDivElement>; conteudoRef: RefObject<HTMLDivElement>;
  aproximar(): void; afastar(): void; caber(): void; arrastando: boolean };
```

- [ ] **Step 1: Testes que falham**

```ts
it("zoomNoPonto mantém o ponto sob o cursor", () => {
  const v = zoomNoPonto({ zoom: 1, x: 0, y: 0 }, 2, 100, 50);
  expect(v).toEqual({ zoom: 2, x: -100, y: -50 });
});
it("zoom respeita 0,1 e 2", () => { expect(limitarZoom(5)).toBe(2); expect(limitarZoom(0.01)).toBe(0.1); });
it("caberNaTela centraliza e nunca aumenta além de 1", () => {
  expect(caberNaTela({ w: 2000, h: 1000 }, { w: 1000, h: 1000 }, 0)).toEqual({ zoom: 0.5, x: 0, y: 250 });
  expect(caberNaTela({ w: 100, h: 100 }, { w: 1000, h: 1000 }, 0).zoom).toBe(1);
});
it("preferência vai e volta; lixo vira null", () => {
  expect(prefParaVista(vistaParaPref({ zoom: 0.5, x: -10, y: 20 }))).toEqual({ zoom: 0.5, x: -10, y: 20 });
  expect(prefParaVista(["abc"])).toBeNull();
});
```

- [ ] **Step 2:** rodar `tests/unit/mural-vista.test.ts` → FALHA.
- [ ] **Step 3:** implementar `vista.ts` e o hook: `wheel` (com `passive: false`) = zoom no ponteiro; `pointerdown/move/up` com 1 ponteiro = arrastar; 2 ponteiros = pinça (razão das distâncias, centro como ponto fixo); `touch-action: none` no alvo; `transform` aplicado no `conteudoRef` com `transform-origin: 0 0`. Grava a preferência com atraso de 800 ms; sem preferência, abre em `caber()`. `chavePref = "vista:" + chaves das coleções ordenadas`.
- [ ] **Step 4:** rodar → PASSA.
- [ ] **Step 5: Commit** `feat(mural): zoom, arrastar e vista guardada por usuario`.

### Task 6: Painel lateral da peça (leitura)

**Files:**
- Create: `src/components/mural/MuralPecaSheet.tsx`
- Modify: `src/components/mural/MuralPage.tsx`
- Test: `tests/unit/mural-peca-sheet-leitor.test.tsx`

**Interfaces:**
- Produces: `<MuralPecaSheet card={MuralCard | null} entrada={EntradaMural} onFechar />` com um ponto de extensão `rodape?: ReactNode` (a Task 15 põe ali a área de troca).

Conteúdo: desenho 5.3 e o painel do mockup `Main.dc.html`. O plano fixa: datas em `dd/mm/aaaa` ou "—"; "Abrir card no Planejamento" abre um `AlertDialog` "Sair do Mural e abrir o card no Planejamento?" e só então navega para `/criacao/planejamento?modelo=<id>`.

- [ ] **Step 1: Testes que falham** (molde `tests/unit/_fix_hidratacao/planejamento-leitor-navega.test.ts`)

```tsx
it("mostra as 4 datas do card", …);                                // "Desenho técnico", "Aprovação", "Piloto 1", "Lacre (fechado em)"
it("leitor: abre a peça, fecha e chega ao aviso de sair", …);       // dentro de ReadOnlyScope value={true}: o controle "Abrir card no Planejamento" tem role="button" e não está aria-disabled
it("leitor: nenhum <button>/<input> habilitado além de Close", …);  // varredura do Sheet
it("não navega sem confirmar", …);                                  // clicar em Cancelar não chama navigate
```

- [ ] **Step 2:** rodar `tests/unit/mural-peca-sheet-leitor.test.tsx` → FALHA.
- [ ] **Step 3:** implementar com `SheetContentNavegavel` e `BotaoNavegacao`.
- [ ] **Step 4:** rodar → PASSA; rodar `tests/unit/leitura-navegavel.test.ts` → PASSA.
- [ ] **Step 5: Commit** `feat(mural): painel lateral da peca`.

### Task 7: PORTÃO da Parte 1 — prévia 5190 para o dono testar

**Files:**
- Create: `PLM + Criação/banco-local/app-teste/subir-previa-mural-5190.sh` e `vite.config.previa-mural-5190.mjs` (cópias de `subir-previa-lancamentos-5190.sh` e do config correspondente, trocando `REPO` para `…/worktrees/mural` e os nomes de log), `docs/superpowers/plans/2026-12-21-mural-roteiro-previa-parte1.md`

- [ ] **Step 1:** `npm run build` e `npx tsc --noEmit` → sem erro; anotar o tamanho do Worker (tem de ficar abaixo de 2.950 KiB).
- [ ] **Step 2:** rodar, um a um, `tests/unit/mural-nav.test.ts`, `mural-organizar.test.ts`, `mural-consulta.test.ts`, `mural-quadro-render.test.tsx`, `mural-vista.test.ts`, `mural-peca-sheet-leitor.test.tsx`, `ui-padroes-antidrift.test.ts`, `foto-hierarquia-antidrift.test.ts`, `colecao-rotulo-antidrift.test.ts`, `realtime-invalidation-map.test.ts` → todos PASSAM.
- [ ] **Step 3:** escrever o roteiro da prévia (linguagem do dono, passo a passo): abrir o Mural pelo menu e pelo hub; escolher 1 e 2 coleções; conferir subcoleção vazia, peça sem lançamento, comprados, repetição; zoom com roda, botões e "Tudo"; arrastar; fechar e reabrir (vista guardada); clicar numa peça; entrar com um usuário só-leitura; abrir no celular. Incluir a medição: coleção com ~300 peças abre em menos de 2 s. Se não fechar (a vista "Tudo" põe todas as fotos na tela): assinar no máximo 12 fotos por vez, em fila, e abaixo de 35% de zoom trocar a foto por um bloco com a REF; vira tarefa de correção antes da Parte 2.
- [ ] **Step 4 (coordenador, não o construtor):** subir a prévia com `subir-previa-mural-5190.sh` (regras em `docs/regras/deploys-e-volta.md`; nunca derrubar a 5173) e pôr o roteiro no painel do dono.
- [ ] **Step 5: PARAR.** As Partes 2 e 3 só começam depois de o dono testar a Parte 1 na prévia e mandar seguir ("precisamos testar para ter a certeza"). Achado do dono vira tarefa de correção antes da Parte 2.
- [ ] **Step 6: Commit** `docs(mural): roteiro da previa da parte 1`.

---

# PARTE 2 — Mão na massa (vagas, adesivos, fotos subidas, setas ao vivo)

Só começa depois do portão da Task 7. Regras de leitura obrigatória para as tarefas de banco: `docs/regras/seguranca.md`, `auditoria.md`, `modulos-e-papeis.md`, `deploys-e-volta.md`, `otb-plan-tecido.md`, `grade-e1-plano-x-card.md`.

### Task 8: Banco das vagas (`20261231940000_mural_vagas`)

**Files:**
- Create: `supabase/migrations/20261231940000_mural_vagas.sql`, `supabase/rollback/20261231940000_mural_vagas_down.sql`, `supabase/rollback/20261231940000_mural_vagas_down_drop.sql`, `tests/integration/mural-helpers.ts`, `tests/integration/mural-vagas.test.ts`, `tests/integration/mural-vagas-corrida.test.ts`
- Modify: `tests/integration/mod-antidrift.test.ts` (`DONOS`), `tests/integration/db.ts` (gancho `MURAL_TXN=1`, no molde do `LACRADO_TXN`)

**Interfaces (Produces):**
- Tabela `mural_vagas(id uuid pk default gen_random_uuid(), tenant_id uuid not null references tenants, colecao_id uuid not null references colecoes on delete cascade, subcolecao_id uuid references colecao_subcolecoes on delete set null, semana text, grupo text not null check (grupo in ('novidade','repeticao')), artigo_id uuid references artigos on delete set null, nome_provisorio text, criado_por uuid, criado_por_nome text, criado_em timestamptz not null default now())` + índices planos em `colecao_id` e `subcolecao_id`.
- `_mural_data_lancamento(_colecao_id uuid, _subcolecao_id uuid, _semana text) returns date` (STABLE, EXECUTE revogado dos 3): coleção `poder_venda` = `coalesce((datas_semanas->>_semana)::date, data_lancamento)` da subcoleção; `orcamento` = `colecao_semanas.data` da coleção, da subcoleção (ou `subcolecao_id IS NULL`) e da semana; sem semana = `NULL`.
- `mural_criar_vaga(_colecao_id uuid, _subcolecao_id uuid, _semana text, _grupo text, _artigo_id uuid, _nome_provisorio text) returns uuid` — página `criacao_planejamento`; confere que coleção, subcoleção e artigo são da loja e que a subcoleção é da coleção; `_artigo_id` obrigatório. Recusas `P0001 mural_vaga_invalida: <colecao|subcolecao|artigo|grupo>`.
- `mural_excluir_vaga(_vaga_id uuid) returns void` — página `criacao_planejamento`; só quem criou ou admin (`is_tenant_admin() OR is_super_admin()`), senão `42501 mural_sem_permissao_autor`; `P0002 nao_encontrado: mural_vaga`.
- `mural_vagas_plano(_colecao_id uuid, _artigo_id uuid) returns jsonb` — leitura; lista `[{slot_id, nome, subcolecao_id, subcolecao_nome, posicao}]` das vagas do Plan. Tecido SEM card, da coleção, cujo Tecido 1 no plano é o artigo, e "simples" (D10: sem linha em `plan_tecido_slot_oc`, nenhuma cor com `distribuicao` preenchida, nenhuma cor sem `variante_tecido_id`). Devolve `[]` se a loja não tem o módulo `otb` (`_tenant_modulo_ligado`) ou se a pessoa não edita `criacao_plan_tecido`.
- `mural_vaga_virar_card(_vaga_id uuid, _slot_plano_id uuid default null) returns uuid` — página `criacao_planejamento`; só `grupo = 'novidade'` (`P0001 mural_vaga_invalida: repeticao`); vaga sem tecido = `P0001 mural_vaga_invalida: artigo`. O `_core`: (1) trava na ordem `colecoes FOR KEY SHARE` → `mural_vagas … FOR UPDATE` → (se houver) a vaga do plano `FOR UPDATE`, antes de ler o plano; `SELECT … FROM mural_vagas WHERE id = … FOR UPDATE` (2ª chamada espera e recebe `P0002 nao_encontrado: mural_vaga`); (2) monta o `_slot` jsonb: `nome` = nome provisório ou `'Novo — ' || <nome do tecido>`, `subcolecao_id`, e `materiais` = `[{tipo:'tecido', numero:1, artigo_id, variantes:[]}]`; **com `_slot_plano_id`**: confere de novo que a vaga do plano está na lista de `mural_vagas_plano` (senão `P0001 mural_plano_vaga_indisponivel`; sem permissão `42501 mural_plano_sem_permissao`), usa `slot_id`, `linha_id` (de `plan_tecido_linhas`), `categoria_id`, `preco_venda`, `custo_simulado`, `mix_id`, `referencia_paths` da vaga do plano e `materiais` = blocos tecido/forro de `plan_tecido_materiais` com as cores de `plan_tecido_variantes` (`variante_tecido_id, ordem, multiplicador, grade_total`); (3) `v_mid := _plan_tecido_criar_card_core(tenant, colecao_id, _slot)`; (4) `UPDATE modelos SET semana = <da vaga>, versao = 1, data_lancamento = coalesce(_mural_data_lancamento(…), data_lancamento) WHERE id = v_mid`; (5) `DELETE` da vaga; (6) `_audit_acao('criou', 'Mural', 'modelos', v_mid, tenant, 'Card criado pela vaga do Mural', jsonb com vaga, lançamento, grupo, tecido e slot do plano)`.
- `mural_vaga_concluir(_vaga_id uuid, _modelo_id uuid) returns void` — para a Repetição (D9): página `criacao_planejamento`; confere que o card é da loja, da coleção da vaga, `origem = 'interno'` e tem `versao >= 2` (`P0001 mural_vaga_invalida: card`); apaga a vaga; `_audit_acao('criou', …, 'Repeticao criada pela vaga do Mural', …)`.
- `tests/integration/mural-helpers.ts`: `MURAL_ARQ` (os 3 ids → `{mig, down, downDrop}`), `muralViva(c, id)` (sentinela: `to_regprocedure` do wrapper principal de cada migration), `aplicaMural(c, ate?)`, `voltaMuralSePreciso(c, ate?)`, `semeiaMural(c): Promise<{ colecao, subA, subB, artigo, card, editor, leitor, outraLoja }>` (coleção `poder_venda` com 2 subcoleções, `semanas {1,2}` e `datas_semanas {"1":"2027-02-18","2":"2027-03-04"}`, 1 tecido, 1 card interno v1; mais `colecaoOrc` = coleção `orcamento` sem subcoleção com `colecao_semanas` {semana "1", data "2027-04-01"}; usuários criados na transação no molde de `tests/integration/lacrado-permissao.test.ts`).

- [ ] **Step 1: Testes que falham** (`mural-vagas.test.ts`, tudo em `withTx` + `aplicaMural(c, "940000")`)

```ts
it("editor cria vaga; leitor recebe 42501 sem_permissao_pagina", …);
it("modulo criacao desligado = 42501 modulo_desligado: criacao", …);
it("subcolecao de outra colecao e artigo de outra loja = mural_vaga_invalida", …);
it("outra loja nao enxerga a vaga (RLS) nem a exclui", …);
it("excluir: quem criou e admin passam; outro editor = 42501 mural_sem_permissao_autor", …);
it("virar card (novidade): card nasce com colecao, subcolecao, semana, versao 1, Tecido 1 e data do lancamento; a vaga some", async () => {
  // expect(card).toMatchObject({ colecao_id, subcolecao: "A", semana: "2", versao: 1, origem: "interno", data_lancamento: "2027-03-04" });
  // modelo_tecidos: 1 linha { tipo: "tecido", numero: 1, artigo_id }; mural_vagas: 0 linhas
});
it("virar card 2x na mesma transacao: a 2a = P0002 nao_encontrado: mural_vaga e existe 1 card so", …);
it("vaga de repeticao em virar_card = mural_vaga_invalida: repeticao", …);
it("_mural_data_lancamento: PV pela data do lancamento, senao a da subcolecao; orcamento por colecao_semanas, com e sem subcolecao", …);
it("vaga em colecao de orcamento sem subcolecao vira card com a data de colecao_semanas", …);
it("ocupar vaga do plano: o card fica ligado a vaga do plano e as cores do plano NAO mudam", async () => {
  // semeia vaga do Plan. Tecido sem card, Tecido 1 = artigo, 2 cores com variante real e grade_total 30 e 20
  // antes = linhas (variante_tecido_id, grade_total) de plan_tecido_variantes; chama mural_vaga_virar_card(vaga, slot)
  // expect(depois).toEqual(antes); expect(slot.modelo_id).toBe(card)
});
it("mural_vagas_plano esconde vaga com vinculo de OC, com distribuicao por loja ou com cor sem variante real", …);
it("vaga do plano que ja ganhou card = mural_plano_vaga_indisponivel e nada e criado", …);
it("concluir (repeticao): exige card v2+ da mesma colecao; apaga a vaga", …);
it("auditoria: criar e excluir vaga pelo gatilho; virar card com verbo criou e entidade Mural, autor = o usuario", …);
it("privilegios: os _core nao tem EXECUTE para PUBLIC, anon, authenticated; anon nao executa nenhum wrapper", …);
it("apagar a subcolecao manda a vaga para subcolecao_id NULL (salvar do OTB nao falha)", …);
it("_down neutraliza as RPCs e deixa a tabela; _down_drop apaga; reaplicar a ida funciona", …);
```

`mural-vagas-corrida.test.ts` (2 conexões; molde `tests/integration/lacrado-corrida-helpers.ts`; só roda com a migration confirmada na cópia, senão `it.skip` com o motivo): duas chamadas simultâneas de `mural_vaga_virar_card` para a mesma vaga → exatamente 1 card criado, a outra chamada recebe `P0002`.

- [ ] **Step 2:** rodar `tests/integration/mural-vagas.test.ts` → FALHA (migration ausente).
- [ ] **Step 3:** escrever a migration no molde da `20261230100000` (cabeçalho com TRAVAS, guardas de dependência por `to_regprocedure`/md5 de `_plan_tecido_criar_card_core`, policy por último, pós-condições de ACL) e os 2 inversos; `ALTER PUBLICATION supabase_realtime ADD TABLE public.mural_vagas`.
- [ ] **Step 4:** acrescentar a linha `mural_` em `DONOS`.
- [ ] **Step 5:** rodar `tests/integration/mural-vagas.test.ts` → PASSA; rodar `tests/integration/mod-antidrift.test.ts`, `seg-s1.test.ts` e `seg-s5.test.ts` com a migration aplicada na transação (gancho no molde de `LACRADO_TXN`, variável `MURAL_TXN=1` em `tests/integration/db.ts`) → PASSAM.
- [ ] **Step 6: Commit** `feat(mural): tabela e RPCs das vagas`. (O coordenador aplica a migration na cópia depois da revisão do banco; então roda o teste de corrida.)

### Task 9: Extrair o Duplicar do Sheet para uma lib

**Files:**
- Create: `src/lib/duplicar-card.ts`
- Modify: `src/components/planejamento/PlanejamentoDetail.tsx:1487-1548` (o `mutationFn` passa a chamar a lib; `onSuccess`/`onError` não mudam)
- Test: `tests/unit/duplicar-card.test.ts`

**Interfaces (Produces):**

```ts
export type DestinoDuplicar = { colecao_id: string; colecao: string; subcolecao: string | null; semana: string | null; data_lancamento: string | null };
export async function duplicarCard(o: {
  modeloId: string; draft: Draft; isComprado: boolean; tecidosDaCopia: string[]; destino?: DestinoDuplicar;
}): Promise<{ id: string }>;   // lança o erro com `etapaFalha = "tecidos"` como hoje
export async function duplicarCardPorId(modeloId: string, destino: DestinoDuplicar): Promise<{ id: string }>;
// lê o card (`select("*")` + EMBED_COLECAO), monta o draft por `draftFromModeloRow`, tecidosDaCopia = draft.tecidos_planejados.slice(0, 3)
```

Regra: mesmo corpo de hoje (`camposParaDuplicar`, raiz da família, `versao = maior + 1`, `status_planejamento = "em_planejamento"`, `data_lancamento_real = null`, BOM por `buscarModeloParaCopia` + `gravarBomCompletoDuplicado`). Sem `destino`, `data_lancamento = null` e coleção/subcoleção/lançamento do original (comportamento de hoje); com `destino`, os 5 campos do destino substituem os do original.

- [ ] **Step 1: Testes que falham** (cliente Supabase mockado como nos testes de `usePlanejamentoSave`)

```ts
it("sem destino: payload igual ao de hoje (versao maior+1, modelo_base_id = raiz, data_lancamento null)", …);
it("com destino: colecao_id, colecao, subcolecao, semana e data_lancamento vem do destino", …);
it("nao herda REF nem lacrado", …);
it("falha ao gravar o BOM: lança com etapaFalha = 'tecidos' e o card ja criado", …);
```

- [ ] **Step 2:** rodar `tests/unit/duplicar-card.test.ts` → FALHA.
- [ ] **Step 3:** mover o corpo para a lib e trocar o `mutationFn` do Sheet por `duplicarCard({ modeloId, draft, isComprado, tecidosDaCopia })`.
- [ ] **Step 4:** rodar → PASSA; rodar os testes existentes que citam o Duplicar (`grep -rln "camposParaDuplicar\|ncmParaDuplicar\|Card duplicado" tests/unit` e rodar cada arquivo listado) → PASSAM.
- [ ] **Step 5: Commit** `refactor(planejamento): Duplicar vira lib compartilhada`.

### Task 10: Vagas na tela ("+ vaga", "Deseja criar este card?", ficar ou ir para o Plan. Tecido)

**Files:**
- Create: `src/components/mural/MuralVagaCartao.tsx`, `src/components/mural/CriarCardDaVagaDialog.tsx`, `src/hooks/useMuralAcoes.ts`
- Modify: `src/components/mural/{MuralFila,MuralBloco}.tsx`, `src/lib/mural/consulta.ts` (lê `mural_vagas`), `src/lib/erro-mensagem.ts` (`mensagemMural` + `TEXTOS_NAO_ENCONTRADO`), `src/lib/realtime-invalidation-map.ts` (tabela `mural_vagas` → `"mural-dados"`)
- Test: `tests/unit/mural-vagas-tela.test.tsx`, `tests/unit/mural-erro-mensagem.test.ts`

**Interfaces:**
- Consumes: RPCs da Task 8; `duplicarCardPorId` (Task 9); `dataDoLancamento` (Task 2); `useReadOnly()`.
- Produces: `useMuralAcoes()` com mutations `criarVaga`, `excluirVaga`, `virarCard({ vagaId, slotPlanoId })`, `repetir({ vaga, baseId })` (= `duplicarCardPorId` + `mural_vaga_concluir`); todas invalidam `["mural-dados"]`. `mensagemMural(code: string, msg: string): string | null`.

Comportamento: desenho 5.5 e os 2 diálogos do mockup. O plano fixa: sem "+ vaga" para leitor, coleção só em texto e filas Acabado/Importado/Sem tecido; "×" da vaga só para quem criou ou admin; vaga do plano única = já marcada; Repetição pede "Card base" (só internos; primeiro os do mesmo Tecido 1 da vaga; aviso quando o tecido difere, D21); **Ficar no Mural** é o padrão; **Ir para o Plan. Tecido** = `/criacao/plan-tecido?colecao=<id>&focoModelo=<id>`, só com o módulo `otb` ligado e `canView("criacao_plan_tecido")`.

- [ ] **Step 1: Testes que falham**

```tsx
it("leitor nao ve + vaga nem o x da vaga", …);
it("colecao so em texto nao tem + vaga", …);
it("novidade com 1 vaga do plano: a opcao de ocupar ja vem marcada; confirmar chama mural_vaga_virar_card com o slot", …);
it("repeticao exige o card base; confirmar chama duplicarCardPorId com o destino da vaga e depois mural_vaga_concluir", …);
it("depois de criar, fica no Mural por padrao e so navega no clique de Ir para o Plan. Tecido", …);
it("sem modulo otb o botao Ir para o Plan. Tecido nao aparece", …);
// mural-erro-mensagem.test.ts
it("traduz os codigos do Mural", () => {
  expect(mensagemMural("42501", "mural_sem_permissao_autor")).toBe("Só quem criou (ou um administrador) pode fazer isso.");
  expect(mensagemMural("P0001", "mural_plano_vaga_indisponivel")).toBe("Essa vaga do Plan. Tecido não está mais livre. Escolha outra ou crie sem usar vaga do plano.");
  expect(mensagemMural("P0001", "mural_vaga_invalida: artigo")).toBe("Esta vaga está sem tecido. Exclua a vaga e crie outra.");
  expect(mensagemMural("P0001", "outro_erro")).toBeNull();
});
```

- [ ] **Step 2:** rodar os 2 arquivos → FALHAM.
- [ ] **Step 3:** implementar; `mensagemErro` passa a consultar `mensagemMural`; `nao_encontrado: mural_vaga` → "Esta vaga não existe mais (outra pessoa pode tê-la usado). Atualize o Mural."
- [ ] **Step 4:** rodar → PASSAM; rodar `tests/unit/realtime-invalidation-map.test.ts` → PASSA.
- [ ] **Step 5 (conferência na cópia, coordenador):** criar um card sem vaga do plano pelo Mural e abrir "Ir para o Plan. Tecido": o card tem de aparecer (o Plan. Tecido monta vaga viva para card da coleção). Se não aparecer, o botão fica só para o caso "ocupou vaga do plano" — registrar em `docs/regras/mural.md`.
- [ ] **Step 6: Commit** `feat(mural): vagas e criacao de card pelo Mural`.

### Task 11: Banco dos adesivos e das fotos de referência (`20261231950000_mural_adesivos_referencias`)

**Files:**
- Create: `supabase/migrations/20261231950000_mural_adesivos_referencias.sql` + `_down` + `_down_drop` em `supabase/rollback/`, `tests/integration/mural-adesivos-referencias.test.ts`
- Modify: `tests/integration/mural-helpers.ts` (id `950000`)

**Interfaces (Produces):**
- `mural_adesivos(id, tenant_id, colecao_id not null references colecoes on delete cascade, subcolecao_id references colecao_subcolecoes on delete set null, x numeric not null, y numeric not null, texto text not null, cor text not null check (cor in ('amarelo','rosa','azul','verde','laranja')), autor_id uuid, autor_nome text, criado_em, atualizado_em, rev integer not null default 1)`.
- `mural_salvar_adesivo(_id uuid, _colecao_id uuid, _subcolecao_id uuid, _x numeric, _y numeric, _texto text, _cor text, _rev_base integer) returns jsonb` (`{id, rev}`): `_id` nulo = cria (autor = quem chama); senão edita texto/cor/posição, só o autor ou admin (`42501 mural_sem_permissao_autor`), `rev` diferente = `P0409 conflito_versao: mural_adesivo`; `P0001 mural_adesivo_texto_vazio`, `mural_cor_invalida`; texto com no máximo 500 caracteres (`mural_adesivo_texto_longo`).
- `mural_excluir_adesivo(_id uuid) returns void` — autor ou admin.
- `mural_referencias(id, tenant_id, colecao_id not null references colecoes on delete cascade, colecao_subcolecao_id references colecao_subcolecoes on delete set null, path text not null, enviado_por uuid, enviado_por_nome text, criado_em)`.
- `mural_adicionar_referencia(_colecao_id uuid, _subcolecao_id uuid, _path text) returns uuid` — o `_path` tem de começar por `<tenant>/mural/` (`P0001 mural_path_invalido`).
- `mural_remover_referencia(_id uuid) returns text` — devolve o `path` apagado (a tela remove o arquivo do bucket); qualquer editor do Planejamento pode tirar (desenho 5.4).
- Todas: página `criacao_planejamento`; gatilho `fn_audit` nas 2 tabelas; as 2 na publicação do Realtime.

- [ ] **Step 1: Testes que falham**

```ts
it("adesivo: editor cria; leitor 42501; outra loja nao le", …);
it("adesivo: so o autor ou admin edita e exclui", …);
it("adesivo: rev velho = P0409 conflito_versao: mural_adesivo; salvar certo soma 1 no rev", …);
it("adesivo: texto vazio, texto com 501 caracteres e cor fora da lista sao recusados", …);
it("adesivo e referencia: apagar a subcolecao deixa a linha com subcolecao NULL (vai para a faixa)", …);
it("referencia: path de outra loja ou fora de <tenant>/mural/ = mural_path_invalido", …);
it("referencia: remover devolve o path; qualquer editor remove", …);
it("auditoria gravada com autor em criar, editar e excluir", …);
it("modulo desligado recusa; _core sem EXECUTE; _down e _down_drop funcionam", …);
```

- [ ] **Step 2:** rodar `tests/integration/mural-adesivos-referencias.test.ts` → FALHA.
- [ ] **Step 3:** escrever a migration e os inversos (mesmo molde da Task 8).
- [ ] **Step 4:** rodar → PASSA; rodar `mod-antidrift.test.ts`, `seg-s1.test.ts`, `seg-s5.test.ts` com `MURAL_TXN=1` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): tabelas e RPCs de adesivos e fotos de referencia`.

### Task 12: Adesivos e fotos de referência na tela

**Files:**
- Create: `src/lib/mural/ancora.ts`, `src/components/mural/MuralAdesivoNota.tsx`
- Modify: `src/components/mural/{MuralQuadro,MuralPainel,MuralFaixa,MuralReferencias}.tsx`, `src/hooks/useMuralAcoes.ts`, `src/lib/mural/consulta.ts`, `src/styles.css` + `src/lib/chart-colors.ts` (`--mural-adesivo-*` e `MURAL_ADESIVO_COR`), `src/lib/erro-mensagem.ts`, `src/lib/realtime-invalidation-map.ts`
- Test: `tests/unit/mural-ancora.test.ts`, `tests/unit/mural-adesivos-tela.test.tsx`

**Interfaces (Produces):**

```ts
export type Ancora = { chave: string; dx: number; dy: number };                 // chave = chavePainel(...) da Task 2
export type Retangulo = { chave: string; x: number; y: number; w: number; h: number }; // em coordenadas do quadro (sem zoom)
export function pontoParaAncora(p: { x: number; y: number }, paineis: Retangulo[], faixas: Retangulo[]): Ancora | null; // painel que contém o ponto; senão a faixa; fora de tudo = null
export function ancoraParaPonto(a: Ancora, todos: Retangulo[]): { x: number; y: number } | null; // null = âncora não está na tela
export function telaParaQuadro(p: { x: number; y: number }, v: Vista): { x: number; y: number };
```

Também: `type MuralAdesivo = { id; colecaoId; subcolecaoId: string | null; x: number; y: number; texto; cor: "amarelo" | "rosa" | "azul" | "verde" | "laranja"; autorId; autorNome; rev: number }` e `type MuralReferencia = { id; colecaoId; subcolecaoId: string | null; path; enviadoPorNome }` em `tipos.ts`; `useMuralDados` passa a devolver também `adesivos: MuralAdesivo[]` e `referencias: MuralReferencia[]` (fora de `EntradaMural`, que continua só com o que a função pura usa).

Comportamento: desenho 5.4 e 5.6. O plano fixa: 5 cores; âncora = `subcolecao_id` do painel ou nulo (faixa); conflito de versão recarrega o adesivo e avisa; upload em `<tenantPrefix()>mural/<colecao_id>/<uuid>-<sanitizeStorageName(nome)>` no bucket `modelos` e depois `mural_adicionar_referencia`; tirar = RPC e depois o arquivo; a grade usa `colunasDaGrade` sobre o total (cards + subidas).

- [ ] **Step 1: Testes que falham**

```ts
it("ponto dentro do painel ancora no painel com o deslocamento do canto", () => {
  expect(pontoParaAncora({ x: 150, y: 80 }, [{ chave: "sub:a", x: 100, y: 50, w: 400, h: 300 }], [])).toEqual({ chave: "sub:a", dx: 50, dy: 30 });
});
it("fora de painel ancora na faixa; fora de tudo = null", …);
it("ancoraParaPonto acompanha o painel quando ele muda de lugar", () => {
  expect(ancoraParaPonto({ chave: "sub:a", dx: 50, dy: 30 }, [{ chave: "sub:a", x: 700, y: 50, w: 400, h: 300 }])).toEqual({ x: 750, y: 80 });
});
it("telaParaQuadro desfaz zoom e deslocamento", () => expect(telaParaQuadro({ x: 100, y: 50 }, { zoom: 2, x: -100, y: -50 })).toEqual({ x: 100, y: 50 }));
// tela
it("leitor ve o adesivo e o nome de quem colou, sem editar nem excluir", …);
it("editor que nao e o autor nao ve excluir; admin ve", …);
it("foto do card mostra o selo do card e nao tem x; foto subida tem x", …);
it("upload usa tenantPrefix e sanitizeStorageName", …);   // arquivo "Véu - 2060.jpeg" → caminho sem acento nem espaço, começando pelo prefixo da loja
```

- [ ] **Step 2:** rodar os 2 arquivos → FALHAM.
- [ ] **Step 3:** implementar; os retângulos vêm de `getBoundingClientRect` dos elementos `[data-mural-ancora]` convertidos por `telaParaQuadro`, medidos de novo quando os dados mudam (`ResizeObserver` no conteúdo).
- [ ] **Step 4:** rodar → PASSAM; rodar `ui-padroes-antidrift.test.ts`, `foto-hierarquia-antidrift.test.ts`, `realtime-invalidation-map.test.ts` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): adesivos e fotos de referencia subidas`.

### Task 13: Presença ao vivo (seta + nome), reutilizável

**Files:**
- Create: `src/lib/mural/cursor.ts`, `src/hooks/useCursoresAoVivo.ts`, `src/components/shared/CursoresAoVivo.tsx`
- Modify: `src/components/mural/MuralQuadro.tsx`
- Test: `tests/unit/mural-cursor.test.ts`, `tests/unit/cursores-ao-vivo-render.test.tsx`

**Interfaces (Produces):**

```ts
export const INTERVALO_CURSOR_MS = 125;      // 8 por segundo
export const CURSOR_PARADO_MS = 5000;        // some depois de 5 s sem mexer
export type CursorRemoto = { chave: string; userId: string; nome: string; ancora: Ancora; visto: number };
export function criarEmissorCursor(enviar: (a: Ancora) => void, agora?: () => number): { mover(a: Ancora): void; cancelar(): void };
// envia o 1º na hora, depois no máximo 1 a cada 125 ms, sempre com a ÚLTIMA posição (envio final atrasado)
export function limparCursoresParados(lista: CursorRemoto[], agora: number): CursorRemoto[];
export function useCursoresAoVivo(o: { canal: string | null }): { cursores: CursorRemoto[]; mover(a: Ancora | null): void };
// <CursoresAoVivo cursores={…} resolver={(a) => ancoraParaPonto(a, retangulos)} />  — desenha só os que resolvem
```

Canal `colab-cursor:mural:<tenantId>` (próprio; não reusar o nome do `useColabPresencaPagina`). Padrão do `useColabPresencaPagina.ts`: presença por aba (`userId::abaId`) só com `{nome}`; a posição vai por broadcast `self: false`; remover canal remanescente do mesmo tópico antes de criar; sair = `presence leave` tira a seta; aba em segundo plano para de enviar. Cor da seta por `CHART_CATEGORICAL` (índice pelo `userId`).

- [ ] **Step 1: Testes que falham** (relógio falso do Vitest)

```ts
it("no maximo 8 envios por segundo, e o ultimo ponto sempre chega", () => {
  // 100 chamadas de mover em 1000 ms → enviar chamado entre 8 e 9 vezes; a última chamada de enviar leva a posição final
});
it("limparCursoresParados tira quem passou de 5 s", …);
it("cancelar nao envia o pendente", …);
// render
it("desenha seta e nome de cada cursor que resolve; ignora o que nao resolve", …);
```

- [ ] **Step 2:** rodar os 2 arquivos → FALHAM.
- [ ] **Step 3:** implementar; no `MuralQuadro`, `pointermove` → `telaParaQuadro` → `pontoParaAncora` → `mover`; ponteiro fora do quadro → `mover(null)`.
- [ ] **Step 4:** rodar → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): setas ao vivo com hook e componente reutilizaveis`.

---

# PARTE 3 — Troca de lançamento com aprovação

Leitura obrigatória da tarefa de banco: as da Parte 2 + `docs/regras/lacrado.md`, `kanban.md`, `integracao-api.md`, `produto-acabado-importado.md`.

### Task 14: Banco dos pedidos de troca (`20261231960000_mural_pedidos_troca`)

**Files:**
- Create: `supabase/migrations/20261231960000_mural_pedidos_troca.sql` + `_down` + `_down_drop` em `supabase/rollback/`, `tests/integration/mural-troca.test.ts`, `tests/integration/mural-troca-corrida.test.ts`
- Modify: `tests/integration/mural-helpers.ts` (id `960000`)

**Interfaces (Produces):**
- `mural_pedidos_troca(id, tenant_id, modelo_id uuid not null references modelos on delete cascade, de_colecao_id uuid, de_subcolecao_id uuid references colecao_subcolecoes on delete set null, de_subcolecao_nome text, de_semana text, para_colecao_id uuid references colecoes on delete set null, para_subcolecao_id uuid references colecao_subcolecoes on delete set null, para_subcolecao_nome text, para_semana text, motivo text, status text not null default 'pendente' check (status in ('pendente','aprovado','recusado','cancelado')), pedido_por uuid, pedido_por_nome text, pedido_em timestamptz not null default now(), decidido_por uuid, decidido_por_nome text, decidido_em timestamptz, motivo_decisao text)` + índices planos em `modelo_id` e `(tenant_id, status)`. **Sem** gatilho `fn_audit` (as 3 ações gravam por `_audit_acao`, com `_registro_id = modelo_id`, para aparecer no histórico do card).
- Gatilho `trg_mural_pedido_unico` (BEFORE INSERT): já existe pendente do mesmo `modelo_id` = `P0001 mural_troca_pendente_existe`.
- `mural_pedir_troca(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text) returns uuid` — página `criacao_planejamento`. `_core`: `SELECT … FROM modelos WHERE id = … AND tenant_id = … FOR UPDATE` (`P0002 nao_encontrado: modelo`); recusas `P0001`: `mural_troca_lacrado`, `mural_troca_lancado`, `mural_troca_integracao` (`integracao_produtos.estado IN ('integravel','integrado')`), `mural_troca_destino_invalido` (coleção de outra loja, subcoleção que não é da coleção, `_para_semana` vazia), `mural_troca_destino_igual` (mesma coleção, mesma subcoleção e mesma semana do card). Grava o "de" do card (`de_subcolecao_id` = a subcoleção da coleção com o nome do card, se existir) e o nome do destino; `_audit_acao('editou', 'Mural', 'mural_pedidos_troca', modelo, …, 'Pedido de troca de lancamento', {de, para, motivo})`.
- `mural_cancelar_troca(_pedido_id uuid) returns void` — só quem pediu ou admin (`42501 mural_sem_permissao_autor`); só pendente (`P0001 mural_troca_ja_decidida`).
- `mural_decidir_troca(_pedido_id uuid, _aprovar boolean, _motivo text) returns jsonb` (`{status, aviso}`) — portão `_seg_exige_pagina('criacao_planejamento:aprovar_troca_lancamento')` (não exige editar a página; quem pediu pode decidir o próprio). `_core`, nesta ordem (D13): lê `modelo_id` do pedido sem trava → `modelos FOR UPDATE` → pedido `FOR UPDATE`; não pendente = `mural_troca_ja_decidida`; recusar sem motivo = `mural_troca_motivo_obrigatorio`. Ao aprovar: confere de novo lacre, lançado e Integração (mesmos códigos); confere que o card ainda está no "de" (`mural_troca_card_mudou`); confere que o destino ainda existe (`para_colecao_id` não nulo; se o pedido tinha subcoleção, `para_subcolecao_id` não nulo) senão `mural_troca_destino_invalido`; **grava o pedido como `aprovado` ANTES** de mexer no card; depois `UPDATE modelos SET colecao_id, colecao = <nome da coleção>, subcolecao = <nome ATUAL da subcoleção de destino ou NULL>, semana, data_lancamento = coalesce(_mural_data_lancamento(…), data_lancamento), mes_id = coalesce(mes_id, <da coleção>), ano_id = coalesce(ano_id, <da coleção>)`; `aviso = 'sem_data_no_destino'` quando o destino não tem data. Card `revenda`/`importado`: no mesmo passo, `UPDATE` do produto espelho (`produtos_acabados`/`produtos_importados` por `modelo_id`) com `colecao_id`, `subcolecao`, `semana` do destino (D19); se um gatilho do produto recusar, a aprovação inteira é desfeita e a recusa sobe. `_audit_acao('editou', 'Mural', 'mural_pedidos_troca', modelo, …, 'Troca de lancamento aprovada' | '… recusada', {de, para, pedido_por_nome, decidido_por_nome, mesma_pessoa})`.
- Gatilho `trg_mural_pedido_velho` em `modelos` (AFTER UPDATE OF `colecao_id, subcolecao, semana`): para cada pedido **pendente** do card, se o card continua no "de" (mesma coleção, mesma semana e `subcolecao` = nome atual de `de_subcolecao_id`, ou o texto guardado quando não há id) só atualiza `de_subcolecao_nome`; senão marca `cancelado` com `motivo_decisao = 'o card mudou por outro caminho'` e grava `_audit_acao`. Função DEFINER, EXECUTE revogado dos 3.
- Publicação do Realtime: `mural_pedidos_troca`.

- [ ] **Step 1: Testes que falham** (`mural-troca.test.ts`, `withTx` + `aplicaMural(c)`)

```ts
it("pedir: editor passa; leitor = 42501 sem_permissao_pagina; modulo desligado recusa; outra loja nao ve", …);
it("pedir recusa card lacrado, lancado e na Integracao (integravel e integrado)", …);  // 4 casos, 3 códigos
it("pedir recusa destino igual a origem e destino invalido", …);
it("1 pendente por card: o 2o pedido = mural_troca_pendente_existe; depois de decidido, pode pedir de novo", …);
it("cancelar: quem pediu e admin passam; outro editor = mural_sem_permissao_autor", …);
it("decidir: sem a secao aprovar_troca_lancamento = 42501, mesmo editando o Planejamento", …);
it("decidir: quem so tem a secao (sem editar a pagina) aprova", …);
it("aprovar move o card e troca a data pela do destino", async () => {
  // card em sub A, lançamento 1 → pedido para sub B, lançamento 2 (data 2027-03-04)
  // expect(card).toMatchObject({ subcolecao: "B", semana: "2", data_lancamento: "2027-03-04" }); pedido.status = "aprovado"
});
it("aprovar para outra colecao grava colecao_id e o nome; mes e ano so se estavam vazios", …);
it("destino sem data: mantem a data do card e devolve aviso sem_data_no_destino", …);
it("destino em colecao de orcamento sem subcolecao: subcolecao NULL e data de colecao_semanas", …);
it("card comprado: o produto espelho recebe colecao_id, subcolecao e semana do destino; card interno nao toca produto", …);
it("quem pediu aprova o proprio pedido e a Auditoria marca mesma_pessoa = true", …);
it("recusar exige motivo; o card nao muda", …);
it("aprovar recusa se o card foi lacrado depois do pedido", …);
it("card mudou pelo Sheet (UPDATE direto de semana): o pedido pendente vira cancelado com o motivo", …);
it("renomear a subcolecao de origem no OTB NAO cancela o pedido e atualiza de_subcolecao_nome", async () => {
  // UPDATE colecao_subcolecoes SET nome = 'A2' WHERE id = subA  → pedido continua "pendente", de_subcolecao_nome = "A2"; aprovar funciona
});
it("renomear a subcolecao de destino: a aprovacao grava o nome novo no card", …);
it("apagar a subcolecao de destino: a aprovacao = mural_troca_destino_invalido e o card nao muda", …);
it("aprovar reenfileira o kanban e sobe o rev do card", …);       // linha nova na fila do kanban; modelos.rev maior
it("Auditoria: pedido, decisao e cancelamento com autor, de e para", …);
it("pedido decidido nao e cancelado pelo gatilho do pedido velho", …);  // o próprio UPDATE da aprovação não o toca
it("_core sem EXECUTE; anon nao executa; _down neutraliza RPCs e os 2 gatilhos; _down_drop apaga", …);
```

`mural-troca-corrida.test.ts` (2 conexões; só com a migration confirmada na cópia): dois `mural_pedir_troca` simultâneos para o mesmo card → 1 pendente e 1 `mural_troca_pendente_existe`; `mural_decidir_troca` × UPDATE direto do card ao mesmo tempo → termina sem `40P01`, com o pedido `aprovado` ou `cancelado`, nunca `pendente` com o card fora do "de".

- [ ] **Step 2:** rodar `tests/integration/mural-troca.test.ts` → FALHA.
- [ ] **Step 3:** escrever a migration (guarda: exige a `940000` viva por causa de `_mural_data_lancamento`; `CREATE TRIGGER` em `modelos` = `SHARE ROW EXCLUSIVE`, horário calmo, `lock_timeout`) e os inversos (`_down`: as 2 funções de gatilho viram passa-direto e as 3 RPCs somem; `_down_drop`: gatilhos e tabela).
- [ ] **Step 4:** rodar → PASSA; rodar `mod-antidrift.test.ts`, `mod-5-rev.test.ts`, `seg-s1.test.ts`, `seg-s5.test.ts`, `lacrado-rpcs.test.ts` com `MURAL_TXN=1` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): pedidos de troca de lancamento com aprovacao`.

### Task 15: Permissão nova + pedir troca na tela

**Files:**
- Create: `src/components/mural/MuralTrocaArea.tsx`
- Modify: `src/lib/permissions-catalog.ts:189` (nova seção depois de `fechar_lacrado`), `src/components/mural/{MuralPecaSheet,MuralPeca,MuralPage}.tsx`, `src/hooks/useMuralAcoes.ts`, `src/lib/mural/consulta.ts` (lê `mural_pedidos_troca` pendentes), `src/lib/erro-mensagem.ts`, `src/lib/realtime-invalidation-map.ts`
- Test: `tests/unit/mural-troca-tela.test.tsx`, `tests/unit/mural-erro-mensagem.test.ts` (acrescenta casos)

**Interfaces:**
- Produces: seção `{ key: "criacao_planejamento:aprovar_troca_lancamento", label: "Aprovar troca de lançamento", hint: "Editor aprova ou recusa os pedidos de troca feitos no Mural." }`; `export const CHAVE_APROVAR_TROCA = "criacao_planejamento:aprovar_troca_lancamento"` em `src/lib/mural/tipos.ts`; `useMuralDados` passa a devolver `pedidosPendentes: Record<string /*modelo_id*/, PedidoTroca>` (fora de `EntradaMural`); `type PedidoTroca = { id; modeloId; de: {colecao, subcolecao, semana}; para: {colecaoId, colecao, subcolecaoId, subcolecao, semana}; motivo; status; pedidoPor; pedidoPorNome; pedidoEm; decididoPorNome; decididoEm; motivoDecisao }`; mutations `pedirTroca`, `cancelarTroca`, `decidirTroca` em `useMuralAcoes`.

Comportamento: desenho 5.3/6.4 e a área "Mover para outro lançamento" do mockup (textos de lá). O plano fixa: destino só em coleção cadastrada; lançamentos = os da subcoleção escolhida (ou os soltos da coleção), com nome e data; lançada: "Peça já lançada: não dá para trocar de lançamento."; "Cancelar pedido" só para quem pediu ou admin; leitor não vê o formulário.

- [ ] **Step 1: Testes que falham**

```tsx
it("a secao nova esta no catalogo e em ALL_PAGE_KEYS", …);
it("peca com pedido pendente tem borda vermelha e o destino", …);
it("lacrada e lancada mostram o aviso e nao o formulario", …);
it("pedir chama mural_pedir_troca com colecao, subcolecao, lancamento e motivo", …);
it("so quem pediu ou admin ve Cancelar pedido", …);
it("leitor nao ve a area de troca", …);
// mensagens
expect(mensagemMural("P0001", "mural_troca_integracao")).toBe("Esta peça já foi enviada à Integração. Desfaça o envio antes de pedir a troca.");
expect(mensagemMural("P0001", "mural_troca_pendente_existe")).toBe("Esta peça já tem um pedido de troca esperando as estilistas.");
expect(mensagemMural("P0001", "mural_troca_card_mudou")).toBe("O card mudou desde o pedido. Peça a troca de novo.");
expect(mensagemMural("P0001", "mural_troca_destino_invalido")).toBe("O lançamento de destino não existe mais. Peça a troca de novo.");
```

- [ ] **Step 2:** rodar os 2 arquivos → FALHAM.
- [ ] **Step 3:** implementar (todos os códigos `mural_troca_*` da Task 14 ganham texto em `mensagemMural`).
- [ ] **Step 4:** rodar → PASSAM; rodar `tests/unit/perfil-pagina.test.ts`, `tests/unit/lacrado.test.ts` e `tests/unit/mural-peca-sheet-leitor.test.tsx` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): pedido de troca de lancamento na peca`.

### Task 16: Aba Aprovações

**Files:**
- Create: `src/components/mural/MuralAprovacoes.tsx`, `src/hooks/useMuralPedidos.ts`
- Modify: `src/components/mural/MuralPage.tsx` (contador de pendentes na aba), `src/lib/realtime-invalidation-map.ts` (`"mural-pedidos"`)
- Test: `tests/unit/mural-aprovacoes.test.tsx`

**Interfaces:**
- Produces: `useMuralPedidos(status: "pendente" | "aprovado" | "recusado")` com `queryKey ["mural-pedidos", tenantId, status]`: `mural_pedidos_troca` + embed `modelos(id, nome, ref, ref_auto, versao, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia)`, ordem `pedido_em desc`, por `buscarTodas`. A aba lista TODOS os pedidos da loja (não depende do filtro de coleção do quadro).

Comportamento: desenho 6.4 e o mockup `Aprovacoes.dc.html` (textos de lá). O plano fixa: botões só para `canEdit(CHAVE_APROVAR_TROCA)`; recusar abre Dialog que exige o motivo; aprovar pede confirmação; `aviso = sem_data_no_destino` → toast "Troca aprovada. O lançamento de destino não tem data: a peça ficou com a data que já tinha."

- [ ] **Step 1: Testes que falham**

```tsx
it("sem a permissao nao ha Aprovar nem Recusar", …);
it("com a permissao: aprovar chama mural_decidir_troca(_aprovar true) depois da confirmacao", …);
it("recusar sem motivo nao envia", …);
it("de → para mostra a colecao so quando ela muda", …);
it("aviso sem_data_no_destino vira o toast certo", …);
it("erro de carga mostra Tentar de novo, nao Nenhum pedido", …);
```

- [ ] **Step 2:** rodar `tests/unit/mural-aprovacoes.test.tsx` → FALHA.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar → PASSA; rodar `realtime-invalidation-map.test.ts`, `ui-padroes-antidrift.test.ts`, `foto-hierarquia-antidrift.test.ts` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): aba Aprovacoes`.

---

# FECHAMENTO — Manual, regras, Debugger, kit e prévia final

### Task 17: Manual e regras

**Files:**
- Create: `docs/regras/mural.md`, `tests/unit/manual-mural.test.ts`
- Modify: `src/lib/manual/conteudo/criacao.ts` (seções novas em `criacao_planejamento`), `src/lib/auditoria/{areas,verbos,referencias,mascara}.ts` (o que for preciso; D22), `CLAUDE.md` (linha no mapa: `` `/criacao/mural`, `mural_*`, `useCursoresAoVivo` `` → `mural.md` + `planejamento-sheet.md`), `docs/regras/modulos-e-papeis.md` (1 linha: seção `aprovar_troca_lancamento` é comum, o admin concede)

- [ ] **Step 1: Teste que falha** (molde `tests/unit/manual-lacrado-trava-grade.test.ts`): o conteúdo de `criacao_planejamento` tem seções com os títulos "Mural", "Mural: vagas", "Mural: adesivos e fotos de referência", "Mural: troca de lançamento"; o texto cita "Aprovar troca de lançamento", "lacrada", "lançada" e "Integração"; não cita nenhum item cancelado.
- [ ] **Step 2:** rodar `tests/unit/manual-mural.test.ts` → FALHA.
- [ ] **Step 3:** escrever o Manual (linguagem do usuário) e `docs/regras/mural.md` (até 8 KB: o que é, hierarquia, quem vê/edita/aprova, as 4 tabelas e as RPCs com os códigos de recusa, D7 a D13 deste plano, a tabela de impacto cruzado, ordem de ida e volta das 3 migrations, testes).
- [ ] **Step 4:** Auditoria legível: registrar as 3 tabelas com `fn_audit` (`mural_vagas`, `mural_adesivos`, `mural_referencias`) e a entidade "Mural" onde a tela de Auditoria nomeia área, tabela e verbo (`src/lib/auditoria/areas.ts`, `verbos.ts`, `referencias.ts`; o precedente de `lancamento_opcoes` está em `mascara.ts`: conferir que o anti-drift da lista de números continua passando sem acrescentar `x`, `y`, `rev` — D22); rodar os `tests/unit/auditoria-*.test.ts` (um a um) → PASSAM.
- [ ] **Step 5:** rodar `tests/unit/manual-mural.test.ts` → PASSA; rodar `tests/unit/manual-estrutura.test.ts` → PASSA; conferir `wc -c CLAUDE.md` abaixo de 25.000.
- [ ] **Step 6: Commit** `docs(mural): Manual, regras e mapa`.

### Task 18: Portão do código e Debugger

- [ ] **Step 1:** `npm run build`, `npx tsc --noEmit`, `npm run lint` nos arquivos novos; tamanho do Worker abaixo de 2.950 KiB (anotar o número).
- [ ] **Step 2:** suíte inteira com `DATABASE_URL` local (`npm test`), antes e depois de o coordenador aplicar as 3 migrations na cópia; comparar com a linha de base da branch: nenhuma falha nova.
- [ ] **Step 3:** com as migrations na cópia, rodar `tests/integration/mural-vagas-corrida.test.ts` e `mural-troca-corrida.test.ts` → PASSAM.
- [ ] **Step 4 (coordenador):** "rode o debugger em Mural" (porta 5199, loja descartável). Cenários mínimos: 3 pessoas no mesmo quadro (setas, adesivo de um aparecendo para os outros); duas clicando na mesma vaga; pedir troca enquanto outra pessoa muda o lançamento pelo Sheet; aprovar enquanto o OTB renomeia a subcoleção; leitor; módulo Criação desligado; comprado (PA/PI); card lacrado, lançado e na Integração; coleção com mais de 1.000 cards.
- [ ] **Step 5:** cada falha confirmada vira tarefa de correção com teste; só segue com todas resolvidas (regra do dono).

### Task 19: Kit de deploy do Mural

**Files:**
- Create: `savepoints/deploy-mural/kit/{README.md,lib-kit.sh,passo0.sh,passo0.sql,backup.sh,ida.sh,portao-site.sh,volta.sh,pins.txt,repin.sh,roteiro-previa-5190.md}` (molde: `savepoints/deploy-d/kit/`; o `lib-kit.sh` herda o do Deploy D, que lê só `$HOME/.sistrama/producao-db-url`)

- [ ] **Step 1:** copiar o kit do Deploy D e trocar: pré-requisito = o deploy que estiver no ar na hora (**ler o Version ID e o commit do `handoff.md`; não escrever de memória**); migrations `940000 → 950000 → 960000`; md5 em `pins.txt` das funções novas e de `_plan_tecido_criar_card_core` (dependência).
- [ ] **Step 2:** `passo0.sql` (só leitura, `BEGIN TRANSACTION READ ONLY`): confere o deploy anterior inteiro; nenhuma tabela `mural_*` existente; `supabase_realtime` sem as 4 tabelas; conta quantos usuários já têm a seção nova (esperado 0) e quantos produtos comprados já divergem do card em subcoleção (informativo para o dono).
- [ ] **Step 3:** `README.md` com a parte "Para o dono" (o que vai acontecer, em palavras simples) e a técnica. **Ida:** `940000 → 950000 → 960000 → SITE` (banco antes do site). As 3 criam policy (prendem login/upload por milissegundos) e a `960000` cria gatilho em `modelos`: **horário calmo**, `lock_timeout` 1500 ms, 3 tentativas. **Volta:** `SITE → 960000_down → 950000_down → 940000_down`; os `_down_drop` nunca rodam pelo kit (tabelas e dados ficam).
- [ ] **Step 4:** ensaiar a ida e a volta inteiras numa cópia limpa do banco local (nunca em produção) e anexar a saída ao kit.
- [ ] **Step 5: Commit** `chore(mural): kit de deploy`.

### Task 20: Prévia final 5190 e liberação

- [ ] **Step 1:** escrever `savepoints/deploy-mural/kit/roteiro-previa-5190.md` para o dono: tudo do roteiro da Parte 1 + criar vaga e virar card (novidade, repetição, ocupando vaga do plano), ficar no Mural × ir para o Plan. Tecido, adesivo (colar, editar, outra pessoa não apaga), subir e tirar foto de referência, duas abas com setas, pedir troca (mesma coleção e outra coleção), aprovar e recusar com uma conta com e outra sem a permissão, conferir a Auditoria, peça lacrada/lançada/na Integração. Avisos que o dono precisa ler: (a) quando a troca de um comprado é aprovada, o produto muda junto de coleção/subcoleção na tela de Produto Acabado/Importado (pelo Sheet continua não mudando, como hoje) — o dono confirma se é isso; (b) ninguém aprova troca até o admin dar a permissão "Aprovar troca de lançamento".
- [ ] **Step 2 (coordenador):** aplicar as 3 migrations na cópia, subir a prévia 5190 e pôr o roteiro no painel.
- [ ] **Step 3:** o dono aprova a prévia. **O deploy em produção só acontece com a liberação explícita do dono para este deploy**, na hora que ele marcar; o coordenador roda o kit (Passo 0 → backup → ida → portão do site → `wrangler deploy` → conferências).
- [ ] **Step 4:** no dia do deploy, trocar "em construção" por "no ar" em `docs/regras/mural.md` e atualizar o `handoff.md`.
