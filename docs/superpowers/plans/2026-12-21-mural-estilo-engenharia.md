# Mural em Estilo & Engenharia — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a equipe de Estilo abre `/criacao/mural` e vê a coleção como na parede (coleção › subcoleção › lançamento › Novidades/Repetições › fila por tecido), com zoom, adesivos, vagas que viram card, fotos de referência, setas ao vivo e pedido de troca de lançamento com aprovação.

**Architecture:** página React do próprio sistema (caminho A do desenho). Uma função PURA transforma cards + estrutura da coleção em faixas/painéis/blocos/grupos/filas; o quadro é HTML/CSS em fluxo normal dentro de um contêiner com `transform` (zoom e arrastar), então ele "se arruma sozinho". Parte 1 só lê (consultas diretas, sem migration). Partes 2 e 3 criam 6 tabelas `mural_*` (a 6ª é `mural_aparencia`, pedido do dono de 21/dez) com RPC = wrapper + `_core`; a aprovação da troca grava `modelos` por UPDATE direto dentro do `_core` (os gatilhos do card fazem o resto, como no `otb_atribuir_card`).

**Tech Stack:** Vite + React + TS, TanStack Router/Query, Tailwind + shadcn, Supabase (Postgres, RLS, Realtime broadcast, Storage), Vitest (unit + integração transacional na cópia local). **Nenhuma dependência nova** (as 6 fontes da aparência são arquivos em `public/fonts/mural/`, não pacote: D36).

**Ordem de execução (dono, 21/dez: "então faça a parte 3"):** Tasks **1–8 → 14 → 15 → 15B → 16 (com o portão da Parte 3 na 5190) → 9 → 10 → 11 → 12 → 12B → 12C → 13 → 17–20** (23 tarefas). A numeração das tarefas não muda; a Parte 3 vem antes do resto da Parte 2 e não depende dele (D33, D34).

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
- **Subcoleção por id** nas tabelas novas (FK `colecao_subcolecoes`, `ON DELETE SET NULL`; duas exceções com `ON DELETE CASCADE`: `mural_referencias_arranjo`, D24, e `mural_aparencia`, D35). **Nada de `UNIQUE` simples em FK** (regra do embed): unicidade por gatilho + índice plano.
- **Foto:** só `fotoPrincipal`/`useFotoUrl`/`fotosDoModelo` (`src/lib/foto-principal.ts`, `src/hooks/useFotoUrl.ts`). Proibidos os literais de `tests/unit/foto-hierarquia-antidrift.test.ts` (ex.: `fotos[0]`, `fotos_modelo?.[0]`, `.croqui_url ||`).
- **Coleção pelo rótulo:** todo `select` que lê `modelos.colecao` pede `EMBED_COLECAO` (`colecoes(nome)`) e passa por `comRotuloColecaoLista` (`src/lib/colecao-rotulo.ts`).
- **Cores:** nenhum hex, `oklch()` ou `hsl()` fora de `src/styles.css`. Tags e adesivos por token novo em `styles.css`, exportado em `src/lib/chart-colors.ts`. Novidades = tom `success`, Repetições = tom `danger` (`TONE_BG`/`TONE_FG`). Única exceção: `src/lib/mural/aparencia-paleta.ts` (a paleta da aparência é DADO gravado no banco, D40) entra em `EXCECAO_DADO_REAL` do anti-drift.
- **UI:** `docs/regras/ui-edicao.md`. Editar = Sheet; criar/confirmar = Dialog; leitor navega por `SheetContentNavegavel` + `BotaoNavegacao` (`src/components/shared/leitura-navegavel.tsx`); o que grava continua `<button>` sob a trava.
- **Carga:** `queryKey` própria (`"mural-dados"`); `if (error) throw error`; nunca decidir "vazio" de `data ?? []`; paginar com `buscarTodas` (`src/lib/buscar-todas.ts`).
- **Realtime:** tabela nova que a tela lê entra em `REALTIME_INVALIDATION_TABLES`/`BUSINESS_TABLES` com o token da queryKey **e** na lista esperada de `tests/unit/realtime-invalidation-map.test.ts` (o teste exige `.from("<tabela>")` vivo em `src/`).
- **Storage:** bucket `modelos`, caminho por `tenantPrefix()` + `sanitizeStorageName()` (`src/lib/storage-tenant.ts`).
- **Tabela/RPC fora do `types.ts`:** cast `as any`, como o resto do código.
- **Teste de tela:** sempre `tests/unit/<nome>.test.ts` (NUNCA `.test.tsx`: o `vitest.config.ts` só coleta `*.test.ts`), com `// @vitest-environment happy-dom`, `createElement` e `createRoot` + `act`; o projeto não tem `@testing-library`. Molde: `tests/unit/mural-peca-sheet-leitor.test.ts`. Onde este plano ainda escreve `.test.tsx` (tarefas anteriores a esta regra), leia `.test.ts`.
- **Gesto no quadro:** o `useVistaQuadro` é o ÚNICO que escuta ponteiros na janela do quadro (D29). Coisa nova que se arrasta dentro dele (peça na Task 15B, adesivo na Task 12) marca o elemento com `data-mural-pega` e entra pelo árbitro do hook; nunca listener de ponteiro próprio nem `@dnd-kit` dentro da janela com zoom.
- **Janela das fotos de referência (Task 12B): nada grava antes do Salvar** (regra do dono; D23): trabalha em rascunho, com `useUnsavedGuard` (`docs/regras/ui-edicao.md`). Vale para ela e para a janela da aparência (Task 12C): vagas, diálogos de confirmação e adesivos continuam gravando na hora, como descrito nas tarefas deles.
- **Aparência (Tasks 11 e 12C):** nada dentro do `ConteudoDoQuadro` (faixa, painel, bloco, fila, peça) lê a aparência nem a prévia, por prop ou por contexto: as cores e a letra chegam por variáveis CSS escritas num `<style>` irmão (D38). A janela da aparência também segue "nada grava antes do Salvar" (D39, D44).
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
| D22 | Auditoria: `x`, `y` e `rev` do adesivo e o `rev` do arranjo das fotos de referência ficam fora da lista de números visíveis (`mascara.ts` / função SQL equivalente) | não são informação para quem lê; entrar na lista exigiria trocar função com md5 fixado |
| D18 | 3 migrations: `20261231940000` (vagas), `…950000` (adesivos + referências), `…960000` (pedidos) | última existente = `20261231930000`; uma por tarefa de banco |
| D23 | **Fotos de referência (pedidos do dono 21/dez): a janela trabalha em RASCUNHO e grava tudo no Salvar, por UMA RPC atômica `mural_salvar_referencias` com `rev`** (conflito = `P0409`). Substitui `mural_adicionar_referencia`/`mural_remover_referencia` do desenho 6.3 (o desenho 6.3 precisa ser acertado pelo coordenador) | regra do dono "nada grava antes do Salvar"; ordem + esconder + adicionar + excluir num passo só não deixam estado pela metade; `rev` evita que duas pessoas arrumando o mesmo painel se atropelem caladas |
| D24 | Forma no banco: `mural_referencias` guarda SÓ as fotos subidas; `mural_referencias_arranjo` guarda UMA linha por escopo (coleção + subcoleção) com `ordem text[]` e `escondidas text[]` de caminhos das duas fontes. Foto de card nunca ganha linha e o caminho dela não é validado. No arranjo a subcoleção é `ON DELETE CASCADE` (exceção ao `SET NULL`) | linha por foto daria 30 registros de auditoria e 30 eventos ao vivo por arrasto; com `SET NULL` o arranjo da subcoleção apagada colidiria com o do escopo nulo e poderia travar o salvar do OTB; `UNIQUE` não segura escopo nulo (unicidade por gatilho + índice plano + trava consultiva); foto que sai do card deixa de casar com o caminho e some sem erro |
| D25 | Escopo sem subcoleção = o painel "Sem subcoleção" da coleção, que passa a aparecer também quando só há foto subida solta. Painel "subcoleção não cadastrada" e coleção só em texto não têm escopo: a janela abre só para olhar | sem id não há onde gravar (mesmo motivo do D7); foto subida de subcoleção apagada no OTB não pode sumir da tela |
| D26 | WebP: `comprimirImagem` ganha `tipoReserva` (2ª codificação em JPEG quando o navegador devolve outro tipo; canvas sem WebP devolve PNG) e o nome segue o tipo final (`nomeParaTipo`). No Mural só imagem (sem PDF); original que já é menor que o convertido sobe como está; tipo final que o navegador não mostra (ex.: HEIC) é recusado com mensagem | checar só o `blob.type` não bastava: hoje o nome sai sempre `.jpg`; o padrão JPEG 800 px das outras telas não muda |
| D27 | Auditoria do salvar das referências = UMA ação nomeada (`_audit_acao`, entidade Mural) com o que escondeu, voltou a mostrar, adicionou e removeu; o `fn_audit` das 2 tabelas fica calado só dentro do `_core` (`app.audit_silencio`) | um salvar = um registro legível com autor e hora; escrita por fora da RPC continua auditada |
| D28 | A Task 12 foi dividida: 12 = adesivos na tela; **12B** = fotos de referência na tela (o plano passa a ter 21 tarefas) | agentes curtos: a janela das referências é uma tela inteira |
| D29 | **Arrastar a peça = arrasto PRÓPRIO por eventos de ponteiro, dentro do `useVistaQuadro`** (máquina pura `criarGestoPeca` em `src/lib/mural/arrasto.ts`); `@dnd-kit` NÃO entra no quadro (continua na janela das referências, Task 12B) | o hook escuta `pointerdown` nativo na janela, e esse listener roda ANTES de qualquer handler React da peça (o React delega na raiz): com ou sem dnd-kit o hook teria de mudar para ceder o ponteiro, então o árbitro fica num lugar só. dnd-kit exigiria `useDraggable` em ~300–660 peças e `useDroppable` nos blocos (todos redesenham a cada mudança de `active`/`over`, contra o `memo` do quadro), sombra escalada na mão, e o auto-scroll dele só anda contêiner com rolagem (o quadro é `transform` num recorte). Colisão = `elementFromPoint` + `closest("[data-mural-bloco]")`, que já respeita zoom |
| D30 | Quem pega e quando: só quem edita o Planejamento (`!useReadOnly()`); só com zoom ≥ 35% (`ZOOM_MIN_ARRASTO` = `ZOOM_MIN_FOTOS`); mouse depois de 5 px; toque depois de segurar 300 ms parado (andou antes = arrastar o quadro). Peça lacrada, lançada ou com pedido pendente NÃO sai do lugar: aviso (toast) e o quadro não anda naquele gesto. Integração: a peça sai e o servidor recusa no Enviar (D17). Leitor: arrastar sobre a peça move o quadro, como hoje. **A confirmar com o dono no portão da Parte 3** (zoom mínimo; aviso × nada na peça travada) | abaixo de 35% a peça é um bloco com a REF e quase tudo na tela é peça: sem o piso, ninguém moveria o quadro com o mouse e sairia pedido sem querer; o desenho pede "aviso" para lacrada/lançada |
| D31 | Destino válido = bloco de lançamento `normal` de coleção cadastrada, em painel de subcoleção cadastrada ou "Sem subcoleção"; nunca o bloco de origem, painel "subcoleção não cadastrada", bloco "sem lançamento" nem "lançamento fora da lista". Soltar em qualquer outro lugar = nada. O Dialog mostra o destino, pede o motivo (**opcional**) e tem Enviar/Cancelar; a peça só muda de lugar quando aprovarem. **A confirmar com o dono:** motivo opcional; "fora da lista" não recebe peça | mesmo motivo do D7 (sem id não há destino); o servidor não valida o lançamento contra a lista da subcoleção, então a tela não oferece o que a lista não tem; o desenho 6.4 não exige motivo no pedido (só na recusa, D14) |
| D32 | Auto-scroll ENTRA: com a peça na mão, a 56 px da borda da janela o quadro anda sozinho (por TEMPO, não por quadro: 16 px a cada ~16,7 ms, com o quadro limitado a 50 ms; `MARGEM_AUTO`, `VEL_AUTO`, `QUADRO_MS` e `TETO_QUADRO_MS` em `src/lib/mural/arrasto.ts`); roda e dois dedos continuam movendo o quadro durante o arrasto | no zoom em que a peça é pega (≥ 35%) o lançamento de destino costuma estar fora da tela, e no toque não há outro jeito de andar com a peça na mão; custa uma função pura testada e um laço de animação que só vive durante o arrasto |
| D33 | Ordem de execução: 1–8 → 14, 15, 15B, 16 → 9–13 → 17–20. A antiga Task 15 foi dividida: 15 = permissão + pedido pelo painel; **15B** = arrastar a peça (o plano passa a ter 22 tarefas) | pedido do dono; agentes curtos (o gesto é uma peça inteira, com teste próprio) |
| D34 | Para a Parte 3 não depender das Tasks 9–13: `useMuralAcoes.ts`, `mensagemMural` e `tests/unit/mural-erro-mensagem.test.ts` NASCEM na Task 15 (as Tasks 10, 12 e 12B só acrescentam); a `960000` exige só a `940000` e não cita nada da `950000`; `aplicaMural` aplica só os arquivos que existem no disco (já é assim desde a Task 8). No kit a ida continua `940000 → 950000 → 960000`; na cópia local a ordem real é `940000 → 960000 → 950000`, então a `950000` não pode recusar por encontrar a `960000` viva | a migration `950000` e as telas de vaga/adesivo ainda não existem quando a Parte 3 roda |
| D35 | **Aparência (pedido do dono 21/dez; desenho 5.9 e 6.6): `mural_aparencia` tem UMA linha por alvo** = (`colecao_id`, `subcolecao_id`, `alvo`), e as RPCs recebem o alvo, não o id da linha (`_rev_base 0` = ainda não há linha). Os 4 campos aceitam nulo = "padrão do sistema naquele campo"; `cor_fundo` e `cor_titulo` andam EM PAR (as duas ou nenhuma); linha com tudo nulo não existe (é o "Voltar ao padrão"). Coleção e subcoleção `ON DELETE CASCADE` | mudar só a letra não pode congelar um fundo; cor de fundo fixa com título no padrão ficaria ilegível no tema escuro (o padrão do título muda com o tema), e com o par o aviso de contraste sempre compara duas cores conhecidas; com `SET NULL` a aparência da subcoleção apagada colidiria com a do painel "Sem subcoleção" (mesmo motivo do D24) |
| D36 | **Lista fixa de 8 fontes** (chave → nome): `outfit` Outfit e `figtree` Figtree (as do sistema), `playfair` Playfair Display, `cormorant` Cormorant Garamond, `dm_serif` DM Serif Display, `bodoni` Bodoni Moda (serifadas), `bebas` Bebas Neue (forte), `caveat` Caveat (manuscrita). As 6 novas são 6 arquivos `.woff2` (subconjunto latino, UM peso cada) copiados para `public/fonts/mural/` a partir dos pacotes `@fontsource/*` 5.3.1 (licença OFL-1.1), com `@font-face` em `src/styles.css`. **Sem pacote no `package.json`** e sem carregador em JS | servidas pelo próprio site, sem chamada a servidor de fontes; o navegador só baixa o arquivo de um `@font-face` quando algum texto na tela usa a família (é o "só as que estão em uso" do desenho 6.6). Custo medido: 151.108 bytes (~148 KiB) de arquivo estático no total, 14 a 51 KB cada; **Worker: esperado 0 KiB** (arquivo de `public/` não entra em `dist/server`; conferir no build da Task 12C) e ~1 KB no CSS. Outfit e Figtree continuam vindo do Google Fonts como hoje (`__root.tsx:90-94`): trazê-las para o site é outra frente |
| D37 | Tamanhos do título em rem, por alvo: **faixa** P 1,5 · M 1,875 · G 2,5 · GG 3,25; **painel** P 1 · M 1,25 · G 1,625 · GG 2,125. M = o tamanho de hoje; fonte nula = Outfit no peso de hoje (faixa 600, painel 500); tamanho nulo = M | a faixa já nasce maior que o painel; uma escala só deixaria o "P" da faixa menor que o painel ou o "GG" do painel maior que a faixa |
| D38 | **Desempenho: a aparência chega por variáveis CSS num `<style>` irmão do `ConteudoDoQuadro`**, gerado pela função pura `cssDaAparencia` (uma regra por alvo, seletor `[data-mural-ap="…"]`). Faixa e painel só ganham o atributo fixo `data-mural-ap` e classes fixas com `var(--mural-…, <valor de hoje>)`. A prévia troca só o texto desse `<style>`. Variáveis com nome próprio por alvo (`--mural-faixa-*`, `--mural-painel-*`) | só o `ConteudoDoQuadro` tem `memo`: prop ou contexto novo na faixa/painel redesenharia as ~300 peças a cada movimento do seletor de cor; variável CSS é herdada, então com um nome só o painel pegaria a cor da faixa |
| D39 | **A janela é um Dialog NÃO modal** (`<Dialog modal={false}>`, sem a película escura), presa ao canto direito (no celular, embaixo, até 60% da altura). Clicar no quadro não fecha (dá para mover e aproximar para ver a prévia); Esc, × e Voltar passam pelo `requestClose` do `useUnsavedGuard`. Uma janela por vez: com ela aberta os outros pincéis ficam apagados (CSS) | `ui-edicao.md`: configuração = Dialog, com rodapé Voltar · Salvar e guarda de alterações; Popover não tem a trava do leitor nem rodapé, e ancorado num elemento com `transform` anda com o zoom; a película do Dialog modal escureceria o quadro e falsearia a cor da prévia |
| D40 | Paleta pronta = 12 fundos e 8 cores de título em `src/lib/mural/aparencia-paleta.ts`, arquivo novo em `EXCECAO_DADO_REAL` de `tests/unit/ui-padroes-antidrift.test.ts`; cor livre = `<input type="color">` nativo + campo `#rrggbb` | o que se grava é o `#rrggbb` (dado da loja, como `cor-hex.ts`), não um token do tema; token em `styles.css` obrigaria a tela a ler o valor de volta do CSS para gravar; sem biblioteca de seletor de cor |
| D41 | Com fundo escolhido no PAINEL, os textos que ficam direto sobre ele (mês, nome da fila, "Sem peças") usam uma **tinta derivada**: preto ou branco, o que der mais contraste com o fundo (`tintaPara`), a 70% | o aviso de contraste só olha o título; sem a tinta, um fundo escuro deixaria o resto do painel ilegível. A peça tem fundo próprio opaco (`bg-card`) e não muda; a área vazia das referências passa de `bg-muted/50` para `bg-muted` (opaca), para o fundo escolhido não vazar por ela; cabeçalho do lançamento e títulos Novidades/Repetições (`TONE_BG`) são conferidos na prévia (Task 12C, Step 7) |
| D42 | Aviso de contraste = razão WCAG 2.x entre `cor_titulo` e `cor_fundo`; limiar **3:1** quando o título é "texto grande" (≥ 24 px, ou ≥ 18,66 px com peso ≥ 700, no tamanho a 100% de zoom) e **4,5:1** nos demais. Só aparece com cores escolhidas (D35) e nunca impede salvar | desenho 5.9; na prática a faixa cai sempre em 3:1 e o painel em 4,5:1 nos tamanhos P e M |
| D43 | Auditoria da aparência = UMA ação nomeada por salvar ou por voltar ao padrão (`_audit_acao`, entidade Mural, com o antes e o depois); a tabela tem `fn_audit`, calado só dentro dos 2 `_core` (`app.audit_silencio`, igual ao D27). O `rev` dela também fica fora da lista de números visíveis (D22) | um salvar = um registro legível; a aparência que some porque o OTB apagou a subcoleção (CASCADE) e qualquer escrita por fora da RPC continuam com registro |
| D44 | "Voltar ao padrão" só zera o rascunho (a prévia mostra o padrão); o Salvar chama `mural_limpar_aparencia` com `_rev_base`. Conflito (`P0409`): a janela fica aberta, avisa e MANTÉM a escolha de quem estava editando; o `rev` novo chega pela releitura e o 2º Salvar grava | gravar no clique furaria "nada grava antes do Salvar"; são 4 campos: refazer a escolha custa mais do que conferir e salvar de novo |
| D45 | A aparência na tela é a **Task 12C** (depois da 12B, antes da 13); o banco dela entra na Task 11 (migration `950000`, ainda não construída). O plano passa a ter 23 tarefas | desenho 5.9: entra junto com os adesivos, depois do portão da Parte 3; agentes curtos |

## Impacto cruzado (desenho 6.5) — o que muda em cada tela quando a troca é aprovada

| Tela | Efeito | Regra |
|---|---|---|
| Kanban | `trg_kanban_fila_upd_campos_d` reenfileira o card (campos D) | `kanban.md` |
| Plan. Tecido / OTB | o card passa a contar na coleção/subcoleção de destino; a vaga do plano continua ligada ao card | `otb-plan-tecido.md` |
| Grade E1 | nada é regravado; a comparação plano × card segue a vaga ligada | `grade-e1-plano-x-card.md` |
| Lacrado, lançado, Integração | pedido e aprovação recusam antes de gravar | `lacrado.md`, `integracao-api.md` |
| Produto Acabado/Importado | o produto espelho acompanha o card na aprovação (D19); as outras portas (Sheet, edição em massa) seguem como hoje, sem levar o produto (na cópia, 11 de 312 já divergem em subcoleção) | `produto-acabado-importado.md` — confirmar com o dono no roteiro |
| OTB apaga subcoleção | vagas, adesivos e fotos subidas vão para "Sem subcoleção"/faixa (`SET NULL`); o arranjo (ordem e escondidas) das fotos daquela subcoleção some (`CASCADE`, D24) e as fotos subidas dela entram no fim do painel "Sem subcoleção"; pedido pendente com destino apagado é recusado na aprovação; a aparência do painel daquela subcoleção some (`CASCADE`, D35) e a do painel "Sem subcoleção" e a da faixa ficam | D12, D24, D25, D35 |
| OTB renomeia subcoleção | nada se perde; pedido pendente continua válido | D12 |
| OTB tira lançamento de `semanas[]` | peças e vagas aparecem no bloco "lançamento fora da lista" | desenho 5.2 |
| Auditoria | pedido, decisão e cancelamento = `_audit_acao`; o UPDATE do card = `fn_audit` de `modelos` | `auditoria.md` |

## Review Focus

1. **Quem só VÊ o Planejamento** abre o Mural, troca de aba, usa zoom e abre a peça; não vê nenhum controle de escrita habilitado → teste na Task 6.
2. **Ocupar vaga do Plan. Tecido que já tem plano** não apaga as cores planejadas da vaga → teste na Task 8.
3. **Renomear subcoleção no OTB com pedido pendente** não cancela o pedido; **apagar a subcoleção de destino** faz a aprovação recusar com mensagem → testes na Task 14.
4. **Coleção com mais de 1.000 cards** carrega inteira; falha de carga mostra erro e "Tentar de novo", nunca um quadro vazio → testes na Task 3.
5. **Duas pessoas ao mesmo tempo:** a mesma vaga vira card uma vez só; dois pedidos para a mesma peça deixam 1 pendente → testes nas Tasks 8 e 14.
6. **Fotos de referência:** esconder uma foto de card NUNCA altera `modelos.fotos_referencia`; foto que saiu do card some do Mural sem erro; nada grava antes do Salvar; duas pessoas arrumando o mesmo painel = a 2ª recebe o aviso de conflito, não sobrescreve → testes nas Tasks 11 e 12B.
7. **Leitor na janela das referências:** abre, olha e fecha; nenhum controle de escrita, nem arrasto, nem campo de arquivo → teste na Task 12B. As fotos da janela carregam mesmo com o quadro abaixo de 35% de zoom.
8. **Upload do Mural:** o arquivo vai em WebP (ou JPEG quando o navegador não codifica WebP), com a extensão do tipo final, em `<loja>/mural/<coleção>/`; se o salvar falha, o que subiu é apagado → testes na Task 12B.
9. **Arrastar a peça × arrastar o quadro:** arrastar o fundo, a pinça, a roda e o clique na peça continuam como na Parte 1; o leitor nunca tira a peça do lugar; soltar no mesmo lançamento, no fundo ou fora do quadro não cria pedido; a peça só muda de bloco depois da aprovação → testes na Task 15B.
10. **A Parte 3 roda sem a `950000`:** a `960000` aplica e volta só com a `940000`; depois, a `950000` aplica com a `960000` já viva → testes nas Tasks 14 e 11.
11. **Aparência não redesenha o quadro:** mexer no seletor de cor, salvar ou receber a aparência de outra pessoa não re-renderiza nenhuma peça; o `<style>` só aceita `#rrggbb`, fonte e tamanho da lista e id em formato de uuid (valor estranho é descartado, nunca escrito no CSS) → testes na Task 12C.
12. **Aparência, quem e quando:** leitor não vê pincel; coleção só em texto e painel "subcoleção não cadastrada" não têm pincel; nada grava antes do Salvar; Cancelar e Esc devolvem o quadro ao que estava; duas pessoas no mesmo alvo = a 2ª recebe o aviso de conflito → testes nas Tasks 11 e 12C.
13. **Fontes sem servidor de fora:** os 6 `@font-face` novos apontam só para `/fonts/mural/…`; os 6 arquivos conferem com o sha256 do plano → teste na Task 12C.

## File Structure

```
src/lib/mural/tipos.ts            tipos (MuralCard, FaixaMural, …)
src/lib/mural/organizar.ts        organizarMural (pura) + mesDoPainel, dataDoLancamento
src/lib/mural/consulta.ts         buscarMural (consultas) + montarEntradaMural (pura)
src/lib/mural/vista.ts            zoomNoPonto, caberNaTela, limitarZoom, vista ⇄ pref (puras)
src/lib/mural/ancora.ts           chave de âncora + conversão ponto ⇄ âncora (puras)
src/lib/mural/referencias.ts      ordenarReferencias, moverReferencia, rascunho da janela, montarSalvar (puras)
src/lib/mural/referencias-upload.ts  prepararFotoDoMural (WebP), subirFotoDoMural, apagarFotosDoMural
src/lib/comprimir-imagem.ts       (existente) + tipoReserva e nomeParaTipo
src/lib/mural/troca.ts            PedidoTroca, DestinoTroca, pegaDaPeca, destinosDeTroca, mesmoLugar (puras)
src/lib/mural/arrasto.ts          criarGestoPeca (máquina do arrasto da peça), passoAutoScroll (puras)
src/lib/mural/cursor.ts           criarEmissorCursor, limparCursoresParados (puras)
src/lib/mural/aparencia.ts        FONTES_TITULO, TAMANHOS_TITULO, contraste, tintaPara, cssDaAparencia, rascunho da janela (puras)
src/lib/mural/aparencia-paleta.ts PALETA_FUNDO, PALETA_TITULO, TINTA_ESCURA, TINTA_CLARA (únicos hex fora de styles.css; exceção de dado real)
public/fonts/mural/               6 arquivos .woff2 + LICENCAS.txt (OFL-1.1)
src/lib/duplicar-card.ts          duplicarCard (extraído do Sheet)
src/hooks/useMuralDados.ts        query "mural-dados"
src/hooks/useMuralAcoes.ts        mutations (nasce na Task 15 com a troca; vagas, adesivos e salvarReferencias entram depois)
src/hooks/useMuralPedidos.ts      query "mural-pedidos" (aba Aprovações)
src/hooks/useVistaQuadro.ts       zoom/arrastar + preferência + árbitro do arrasto da peça (Task 15B)
src/hooks/useCursoresAoVivo.ts    canal de broadcast reutilizável
src/components/shared/CursoresAoVivo.tsx   setas + nomes (reutilizável)
src/components/mural/             MuralPage, MuralCabecalho, MuralQuadro, MuralFaixa, MuralPainel, MuralBloco,
                                  MuralFila, MuralPeca, MuralFoto, MuralReferencias, MuralReferenciasDialog, MuralPecaSheet, MuralVagaCartao,
                                  CriarCardDaVagaDialog, MuralAdesivoNota, MuralAparenciaEstilo, MuralAparenciaDialog, MuralPincel, MuralTrocaArea, MuralTrocaDialog, mural-troca-contexto, MuralAprovacoes
src/routes/_authenticated/criacao.mural.tsx
supabase/migrations/20261231940000_mural_vagas.sql                 (+ rollback _down, _down_drop)
supabase/migrations/20261231950000_mural_adesivos_referencias.sql  (+ rollback _down, _down_drop; inclui mural_aparencia)
supabase/migrations/20261231960000_mural_pedidos_troca.sql         (+ rollback _down, _down_drop)
tests/unit/mural-*.test.ts (nunca .tsx) · tests/integration/mural-helpers.ts · tests/integration/mural-*.test.ts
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
- Test: `tests/unit/mural-quadro-render.test.ts`

**Interfaces:**
- Consumes: `useMuralDados`, tipos da Task 2.
- Produces: tokens `--mural-tag-int` (= navy do tema), `--mural-tag-pa` (`#8a4b0f`), `--mural-tag-pi` (`#5b2a86`) em `styles.css` e `export const MURAL_TAG: Record<OrigemMural, { sigla: "INT" | "PA" | "PI"; cor: string }>` em `chart-colors.ts`; `referenciasDoPainel(cards: MuralCard[]): { path: string; ref: string | null }[]` (sem repetir o mesmo arquivo) e `colunasDaGrade(n: number): number` (= `Math.min(6, Math.ceil(Math.sqrt(n)))`, mínimo 1) exportadas de `MuralReferencias.tsx`; `<MuralPeca card mostrarDatas pendente onAbrir />`; atributo `data-mural-ancora={chavePainel(…)}` em cada painel e faixa (as Partes 2 usam). Cabeçalho: filtro de coleção (várias; guardado por `useUserPref("filtro", "mural", "colecoes", [])`), interruptores "Mostrar datas nas peças" e "Mostrar reprovados", legenda do mockup.

- [ ] **Step 1: Testes que falham** (render com `@testing-library/react`, molde `tests/unit/foto-hierarquia-produto-card-render.test.ts`; `useMuralDados` mockado com uma entrada pequena)

```ts
it("peça mostra tag de origem, REF, Lanç. e Lacre", …);       // textos "INT", "1234", "Lanç. 18/02", "sem lacre"
it("data real vence a prevista e leva o selo real", …);        // "Lanç. 20/02" + "real"
it("repetição mostra o selo ↻ v2", …);
it("interruptor de datas esconde Lanç. e Lacre", …);
it("painel mostra o mês e as fotos de referência dos cards com o selo do card", …); // "FEVEREIRO & MARÇO", "do card REF 1234"
it("referenciasDoPainel não repete o mesmo arquivo; colunasDaGrade(1)=1, (4)=2, (5)=3, (40)=6", …);
it("estado de erro mostra Tentar de novo e nenhum painel", …);
it("sem coleção escolhida mostra o convite para escolher", …);
```

- [ ] **Step 2:** rodar `tests/unit/mural-quadro-render.test.ts` → FALHA.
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
- Test: `tests/unit/mural-peca-sheet-leitor.test.ts`

**Interfaces:**
- Produces: `<MuralPecaSheet card={MuralCard | null} entrada={EntradaMural} onFechar />` com um ponto de extensão `rodape?: ReactNode` (a Task 15 põe ali a área de troca).

Conteúdo: desenho 5.3 e o painel do mockup `Main.dc.html`. O plano fixa: datas em `dd/mm/aaaa` ou "—"; "Abrir card no Planejamento" abre um `AlertDialog` "Sair do Mural e abrir o card no Planejamento?" e só então navega para `/criacao/planejamento?modelo=<id>`.

- [ ] **Step 1: Testes que falham** (molde `tests/unit/_fix_hidratacao/planejamento-leitor-navega.test.ts`)

```ts
it("mostra as 4 datas do card", …);                                // "Desenho técnico", "Aprovação", "Piloto 1", "Lacre (fechado em)"
it("leitor: abre a peça, fecha e chega ao aviso de sair", …);       // dentro de ReadOnlyScope value={true}: o controle "Abrir card no Planejamento" tem role="button" e não está aria-disabled
it("leitor: nenhum <button>/<input> habilitado além de Close", …);  // varredura do Sheet
it("não navega sem confirmar", …);                                  // clicar em Cancelar não chama navigate
```

- [ ] **Step 2:** rodar `tests/unit/mural-peca-sheet-leitor.test.ts` → FALHA.
- [ ] **Step 3:** implementar com `SheetContentNavegavel` e `BotaoNavegacao`.
- [ ] **Step 4:** rodar → PASSA; rodar `tests/unit/leitura-navegavel.test.ts` → PASSA.
- [ ] **Step 5: Commit** `feat(mural): painel lateral da peca`.

### Task 7: PORTÃO da Parte 1 — prévia 5190 para o dono testar

**Files:**
- Create: `PLM + Criação/banco-local/app-teste/subir-previa-mural-5190.sh` e `vite.config.previa-mural-5190.mjs` (cópias de `subir-previa-lancamentos-5190.sh` e do config correspondente, trocando `REPO` para `…/worktrees/mural` e os nomes de log), `docs/superpowers/plans/2026-12-21-mural-roteiro-previa-parte1.md`

- [ ] **Step 1:** `npm run build` e `npx tsc --noEmit` → sem erro; anotar o tamanho do Worker (tem de ficar abaixo de 2.950 KiB).
- [ ] **Step 2:** rodar, um a um, `tests/unit/mural-nav.test.ts`, `mural-organizar.test.ts`, `mural-consulta.test.ts`, `mural-quadro-render.test.ts`, `mural-vista.test.ts`, `mural-peca-sheet-leitor.test.ts`, `ui-padroes-antidrift.test.ts`, `foto-hierarquia-antidrift.test.ts`, `colecao-rotulo-antidrift.test.ts`, `realtime-invalidation-map.test.ts` → todos PASSAM.
- [ ] **Step 3:** escrever o roteiro da prévia (linguagem do dono, passo a passo): abrir o Mural pelo menu e pelo hub; escolher 1 e 2 coleções; conferir subcoleção vazia, peça sem lançamento, comprados, repetição; zoom com roda, botões e "Tudo"; arrastar; fechar e reabrir (vista guardada); clicar numa peça; entrar com um usuário só-leitura; abrir no celular. Incluir a medição: coleção com ~300 peças abre em menos de 2 s. Se não fechar (a vista "Tudo" põe todas as fotos na tela): assinar no máximo 12 fotos por vez, em fila, e abaixo de 35% de zoom trocar a foto por um bloco com a REF; vira tarefa de correção antes da Parte 2.
- [ ] **Step 4 (coordenador, não o construtor):** subir a prévia com `subir-previa-mural-5190.sh` (regras em `docs/regras/deploys-e-volta.md`; nunca derrubar a 5173) e pôr o roteiro no painel do dono.
- [ ] **Step 5: PARAR.** As Partes 2 e 3 só começam depois de o dono testar a Parte 1 na prévia e mandar seguir ("precisamos testar para ter a certeza"). Achado do dono vira tarefa de correção antes da Parte 2.
- [ ] **Step 6: Commit** `docs(mural): roteiro da previa da parte 1`.

---

# PARTE 2 — Mão na massa (vagas, adesivos, fotos subidas, setas ao vivo)

Só começa depois do portão da Task 7. **Depois da Task 8 a execução pula para a Parte 3 (Tasks 14–16) e só então volta para as Tasks 9–13** (ver "Ordem de execução" no topo). Regras de leitura obrigatória para as tarefas de banco: `docs/regras/seguranca.md`, `auditoria.md`, `modulos-e-papeis.md`, `deploys-e-volta.md`, `otb-plan-tecido.md`, `grade-e1-plano-x-card.md`.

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
- Create: `src/components/mural/MuralVagaCartao.tsx`, `src/components/mural/CriarCardDaVagaDialog.tsx`
- Modify: `src/hooks/useMuralAcoes.ts` (já existe desde a Task 15: acrescenta as mutations das vagas), `src/components/mural/{MuralFila,MuralBloco}.tsx`, `src/lib/mural/consulta.ts` (lê `mural_vagas`), `src/lib/erro-mensagem.ts` (`mensagemMural` já existe desde a Task 15: acrescenta os códigos das vagas e `TEXTOS_NAO_ENCONTRADO.mural_vaga`), `src/lib/realtime-invalidation-map.ts` (tabela `mural_vagas` → `"mural-dados"`)
- Test: `tests/unit/mural-vagas-tela.test.ts`, `tests/unit/mural-erro-mensagem.test.ts` (já existe desde a Task 15: acrescenta casos)

**Interfaces:**
- Consumes: RPCs da Task 8; `duplicarCardPorId` (Task 9); `dataDoLancamento` (Task 2); `useReadOnly()`.
- Produces: `useMuralAcoes()` ganha as mutations `criarVaga`, `excluirVaga`, `virarCard({ vagaId, slotPlanoId })`, `repetir({ vaga, baseId })` (= `duplicarCardPorId` + `mural_vaga_concluir`); todas invalidam `["mural-dados"]`. A vaga (`MuralVagaCartao`) NÃO leva `data-mural-pega`: arrastar sobre ela move o quadro.

Comportamento: desenho 5.5 e os 2 diálogos do mockup. O plano fixa: sem "+ vaga" para leitor, coleção só em texto e filas Acabado/Importado/Sem tecido; "×" da vaga só para quem criou ou admin; vaga do plano única = já marcada; Repetição pede "Card base" (só internos; primeiro os do mesmo Tecido 1 da vaga; aviso quando o tecido difere, D21); **Ficar no Mural** é o padrão; **Ir para o Plan. Tecido** = `/criacao/plan-tecido?colecao=<id>&focoModelo=<id>`, só com o módulo `otb` ligado e `canView("criacao_plan_tecido")`.

- [ ] **Step 1: Testes que falham**

```ts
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

> Revisada em 21/dez (pedidos do dono: janela de ordenar/esconder/adicionar/excluir; desenho 5.4). Decisões D23–D25 e D27. Os adesivos ficam como estavam.
> Acrescida em 21/dez (pedido do dono: aparência das coleções e subcoleções; desenho 5.9 e 6.6): a tabela `mural_aparencia` e as RPCs `mural_salvar_aparencia` / `mural_limpar_aparencia`. Decisões D35–D37 e D43. A tela é a Task 12C.

**Files:**
- Create: `supabase/migrations/20261231950000_mural_adesivos_referencias.sql` + `_down` + `_down_drop` em `supabase/rollback/`, `tests/integration/mural-adesivos.test.ts`, `tests/integration/mural-referencias.test.ts`, `tests/integration/mural-referencias-corrida.test.ts`, `tests/integration/mural-aparencia.test.ts`, `tests/integration/mural-aparencia-corrida.test.ts`
- Modify: `tests/integration/mural-helpers.ts` (id `950000`; sentinela = `to_regprocedure('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)')`)

**Interfaces (Produces):**

*Adesivos (sem mudança):*
- `mural_adesivos(id, tenant_id, colecao_id not null references colecoes on delete cascade, subcolecao_id references colecao_subcolecoes on delete set null, x numeric not null, y numeric not null, texto text not null, cor text not null check (cor in ('amarelo','rosa','azul','verde','laranja')), autor_id uuid, autor_nome text, criado_em, atualizado_em, rev integer not null default 1)`.
- `mural_salvar_adesivo(_id uuid, _colecao_id uuid, _subcolecao_id uuid, _x numeric, _y numeric, _texto text, _cor text, _rev_base integer) returns jsonb` (`{id, rev}`): `_id` nulo = cria (autor = quem chama); senão edita texto/cor/posição, só o autor ou admin (`42501 mural_sem_permissao_autor`), `rev` diferente = `P0409 conflito_versao: mural_adesivo`; `P0001 mural_adesivo_texto_vazio`, `mural_cor_invalida`; texto com no máximo 500 caracteres (`mural_adesivo_texto_longo`).
- `mural_excluir_adesivo(_id uuid) returns void` — autor ou admin.

*Fotos de referência (forma nova, D24):*
- `mural_referencias(id uuid pk default gen_random_uuid(), tenant_id uuid not null references tenants, colecao_id uuid not null references colecoes on delete cascade, subcolecao_id uuid references colecao_subcolecoes on delete set null, path text not null, enviado_por uuid, enviado_por_nome text, criado_em timestamptz not null default now())` + índices planos em `colecao_id` e `subcolecao_id`. **Só as fotos SUBIDAS no Mural** (uma linha por arquivo). Foto de card NUNCA ganha linha aqui.
- `mural_referencias_arranjo(id uuid pk default gen_random_uuid(), tenant_id uuid not null references tenants, colecao_id uuid not null references colecoes on delete cascade, subcolecao_id uuid references colecao_subcolecoes ON DELETE CASCADE, ordem text[] not null default '{}', escondidas text[] not null default '{}', rev integer not null default 1, atualizado_por uuid, atualizado_por_nome text, atualizado_em timestamptz not null default now())` — **uma linha por escopo** (coleção + subcoleção; `subcolecao_id` nulo = o painel "Sem subcoleção" da coleção, D25). `ordem` = caminhos (das DUAS fontes) na ordem em que aparecem; `escondidas` = caminhos de fotos de card escondidas no Mural. Os caminhos são só rótulos: nenhum é validado contra os cards (caminho antigo não tem a pasta da loja; a foto que saiu do card simplesmente não casa com nada). Um escopo, uma linha: índice plano `(colecao_id, subcolecao_id)` + gatilho `BEFORE INSERT` `_mural_referencias_arranjo_unico` (`P0001 mural_referencias_arranjo_duplicado` se já existe linha com a mesma coleção e `subcolecao_id IS NOT DISTINCT FROM`). Sem `UNIQUE` (regra do embed; e `UNIQUE` não segura o escopo nulo).
- `mural_salvar_referencias(_colecao_id uuid, _subcolecao_id uuid, _ordem text[], _escondidas text[], _adicionar text[], _remover uuid[], _rev_base integer) returns jsonb` — página `criacao_planejamento`; a ÚNICA porta de escrita das 2 tabelas (D23: a janela grava tudo de uma vez no Salvar). Devolve `{ rev, removidos: text[], adicionados: [{ id, path }] }` (`removidos` = caminhos que a tela apaga do bucket). O `_core(_tenant, _colecao_id, _subcolecao_id, _ordem, _escondidas, _adicionar, _remover, _rev_base)`, nesta ordem:
  1. Coleção da loja e subcoleção da coleção, senão `P0001 mural_referencia_invalida: <colecao|subcolecao>`.
  2. `PERFORM pg_advisory_xact_lock(hashtextextended('mural_referencias:' || _colecao_id || ':' || coalesce(_subcolecao_id::text, ''), 0))` (dois salvamentos do mesmo escopo andam em fila; precedente: `pg_advisory_xact_lock` das OCs).
  3. Versão: lê a linha do arranjo do escopo. Com linha e `rev <> _rev_base`, ou sem linha e `_rev_base <> 0` → `P0409 conflito_versao: mural_referencias` (nada é gravado).
  4. Limpa as listas: `btrim`, tira vazios e repetidos (fica a 1ª vez); `_ordem` e `_escondidas` com no máximo 500 caminhos cada, `_adicionar` com no máximo 50 (`P0001 mural_referencias_limite`). Caminho que está nas duas listas fica só em `_escondidas`.
  5. `_remover`: cada id tem de ser linha de `mural_referencias` da loja E deste escopo (`colecao_id = _colecao_id AND subcolecao_id IS NOT DISTINCT FROM _subcolecao_id`), senão `P0002 nao_encontrado: mural_referencia`; apaga e junta os `path` em `removidos`; esses caminhos saem de `_ordem`.
  6. `_adicionar`: cada caminho tem de começar por `<tenant>/mural/<_colecao_id>/` e não pode já existir em `mural_referencias` da loja (`P0001 mural_path_invalido`); insere com `enviado_por`/`enviado_por_nome` de quem chama; caminho novo que não veio em `_ordem` vai para o fim dela.
  7. `_escondidas` não pode conter caminho de foto subida (qualquer `mural_referencias.path` da loja): `P0001 mural_referencia_invalida: escondida` (foto subida se EXCLUI, não se esconde).
  8. Grava o arranjo: `INSERT` (rev 1) ou `UPDATE … SET ordem, escondidas, rev = rev + 1, atualizado_por, atualizado_por_nome, atualizado_em = now()`.
  9. Auditoria (D27): UMA ação — `_audit_acao('editou', 'Mural', 'mural_referencias_arranjo', <id do arranjo>, tenant, 'Fotos de referencia do Mural reorganizadas', jsonb_build_object('colecao_id', …, 'subcolecao_id', …, 'fotos_na_ordem', <n>, 'escondeu', <caminhos que entraram em escondidas>, 'voltou_a_mostrar', <caminhos que saíram>, 'adicionou', <caminhos>, 'removeu', <caminhos>), false)`. As 2 tabelas têm o gatilho `fn_audit` (escrita por fora da RPC nunca fica sem registro), calado SÓ dentro do `_core` por `app.audit_silencio = 'mural_referencias,mural_referencias_arranjo'`, e o valor anterior da configuração é devolvido antes de sair (molde: `supabase/migrations/20261231640000_auditoria_acoes.sql`, linhas ~1299–1301: guarda `v_sil`, `set_config('app.audit_silencio', <v_sil + as tabelas>, true)`, grava, `set_config('app.audit_silencio', v_sil, true)`). O verbo `'editou'` já é usado por outras ações nomeadas dessa migration.
*Aparência da faixa e dos painéis (D35–D37, D43; desenho 6.6):*
- `mural_aparencia(id uuid pk default gen_random_uuid(), tenant_id uuid not null references tenants, colecao_id uuid not null references colecoes on delete cascade, subcolecao_id uuid references colecao_subcolecoes ON DELETE CASCADE, alvo text not null check (alvo in ('faixa','painel')), cor_fundo text check (cor_fundo ~ '^#[0-9a-f]{6}$'), cor_titulo text check (cor_titulo ~ '^#[0-9a-f]{6}$'), fonte_titulo text check (fonte_titulo in ('outfit','figtree','playfair','cormorant','dm_serif','bodoni','bebas','caveat')), tamanho_titulo text check (tamanho_titulo in ('P','M','G','GG')), rev integer not null default 1, atualizado_por uuid, atualizado_por_nome text, atualizado_em timestamptz not null default now())` + 3 CHECKs de linha: `mural_aparencia_faixa_sem_sub` (`alvo <> 'faixa' OR subcolecao_id IS NULL`), `mural_aparencia_cores_em_par` (`(cor_fundo IS NULL) = (cor_titulo IS NULL)`), `mural_aparencia_nao_vazia` (`num_nonnulls(cor_fundo, fonte_titulo, tamanho_titulo) > 0`).
  - **Uma linha por alvo.** Alvo = (`colecao_id`, `subcolecao_id`, `alvo`): `('faixa', nulo)` = a faixa da coleção; `('painel', <id>)` = o painel da subcoleção; `('painel', nulo)` = o painel "Sem subcoleção". Índice plano `(colecao_id, subcolecao_id, alvo)` + gatilho `BEFORE INSERT` `_mural_aparencia_unica` (`P0001 mural_aparencia_duplicada` se já existe linha com a mesma coleção, o mesmo `alvo` e `subcolecao_id IS NOT DISTINCT FROM`). Sem `UNIQUE` (regra do embed; e `UNIQUE` não segura o nulo).
  - Campo nulo = "padrão do sistema naquele campo" (D35). As chaves de fonte e de tamanho deste CHECK são as MESMAS de `FONTES_TITULO` / `TAMANHOS_TITULO` da Task 12C (um teste de lá compara as duas listas lendo este arquivo).
- `mural_salvar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _cor_fundo text, _cor_titulo text, _fonte_titulo text, _tamanho_titulo text, _rev_base integer) returns jsonb` (`{ id, rev }`). O `_core(_tenant, …os mesmos 8…)`, nesta ordem:
  1. `_alvo` em ('faixa','painel'), senão `P0001 mural_aparencia_invalida: alvo`; `'faixa'` com `_subcolecao_id` não nulo = o mesmo erro. Coleção da loja e subcoleção da coleção, senão `P0001 mural_aparencia_invalida: <colecao|subcolecao>`.
  2. `PERFORM pg_advisory_xact_lock(hashtextextended('mural_aparencia:' || _colecao_id || ':' || coalesce(_subcolecao_id::text, '') || ':' || _alvo, 0))`.
  3. Limpa os valores: `lower(btrim(...))` nas cores e `btrim` em fonte e tamanho; texto vazio vira nulo. Cor fora de `^#[0-9a-f]{6}$` = `P0001 mural_aparencia_invalida: <cor_fundo|cor_titulo>` (3 dígitos, nome de cor, `rgb()` e 8 dígitos são recusados; `#AABBCC` é aceito e gravado `#aabbcc`); só uma das duas cores = `mural_aparencia_invalida: cores`; fonte fora da lista = `…: fonte`; tamanho fora da lista = `…: tamanho`; os 4 nulos = `…: vazia` (a tela usa `mural_limpar_aparencia`).
  4. Versão: lê a linha do alvo. Com linha e `rev <> _rev_base`, ou sem linha e `_rev_base <> 0` → `P0409 conflito_versao: mural_aparencia` (nada é gravado).
  5. Grava: `INSERT` (rev 1) ou `UPDATE … SET` os 4 campos, `rev = rev + 1`, `atualizado_por`, `atualizado_por_nome`, `atualizado_em = now()`.
  6. Auditoria (D43): `_audit_acao('editou', 'Mural', 'mural_aparencia', <id da linha>, tenant, 'Aparencia do Mural alterada', jsonb_build_object('alvo', …, 'colecao_id', …, 'subcolecao_id', …, 'de', <os 4 campos antes, ou null se não havia linha>, 'para', <os 4 campos gravados>), false)`. O `fn_audit` da tabela fica calado só aqui dentro (`app.audit_silencio`, mesmo molde do passo 9 de `mural_salvar_referencias`, devolvendo o valor anterior antes de sair).
- `mural_limpar_aparencia(_colecao_id uuid, _subcolecao_id uuid, _alvo text, _rev_base integer) returns jsonb` (`{ removida: boolean }`) — o "Voltar ao padrão". O `_core`: passos 1, 2 e 4 iguais aos de cima; sem linha e `_rev_base = 0` → devolve `{ removida: false }` sem gravar nem auditar; com linha → `DELETE` + `_audit_acao('editou', 'Mural', 'mural_aparencia', <id>, tenant, 'Aparencia do Mural voltou ao padrao', jsonb_build_object('alvo', …, 'colecao_id', …, 'subcolecao_id', …, 'de', <os 4 campos>), false)`, com o mesmo silêncio do gatilho.
- Qualquer pessoa que edita o Planejamento muda a aparência de qualquer alvo (não há "só o autor": desenho 5.9, vale para todos).
- As 5 RPCs desta migration (`mural_salvar_adesivo`, `mural_excluir_adesivo`, `mural_salvar_referencias`, `mural_salvar_aparencia`, `mural_limpar_aparencia`): página `criacao_planejamento`, wrapper + `_core` (Global Constraints). As 4 tabelas (`mural_adesivos`, `mural_referencias`, `mural_referencias_arranjo`, `mural_aparencia`): `REVOKE ALL` + `GRANT SELECT … TO authenticated`, policy de SELECT permissiva por loja como último comando, gatilho `fn_audit`, e as 4 em `ALTER PUBLICATION supabase_realtime ADD TABLE`.
- `_down` = neutraliza as 5 RPCs e deixa as 4 tabelas; `_down_drop` = apaga as 4 tabelas e as funções (com `app.confirmo_…`). Os arquivos do bucket não são apagados por nenhum dos dois (registrar no cabeçalho do `_down_drop`).

- [ ] **Step 1: Testes que falham** (tudo em `withTx` + `aplicaMural(c, "950000")`)

```ts
// mural-adesivos.test.ts
it("adesivo: editor cria; leitor 42501; outra loja nao le", …);
it("adesivo: so o autor ou admin edita e exclui", …);
it("adesivo: rev velho = P0409 conflito_versao: mural_adesivo; salvar certo soma 1 no rev", …);
it("adesivo: texto vazio, texto com 501 caracteres e cor fora da lista sao recusados", …);
it("adesivo: apagar a subcolecao deixa a linha com subcolecao NULL (vai para a faixa)", …);
it("adesivo: auditoria gravada com autor em criar, editar e excluir", …);

// mural-referencias.test.ts
it("1o salvar (rev_base 0) cria o arranjo com rev 1 e devolve { rev: 1, removidos: [], adicionados: [] }", …);
it("ordem mistura as duas fontes: caminho de card e caminho subido ficam na ordem enviada", async () => {
  // _adicionar [m1]; _ordem ["cards/antigo.jpg", m1, "<tenant>/ref/b.jpg"] → arranjo.ordem igual; mural_referencias: 1 linha (m1)
});
it("caminho de card nao e validado: caminho antigo sem a pasta da loja e caminho que nenhum card tem sao aceitos em ordem e em escondidas", …);
it("esconder NAO toca o card: modelos.fotos_referencia fica igual antes e depois", async () => {
  // antes = fotos_referencia do card; salva com _escondidas [foto do card]; expect(depois).toEqual(antes); arranjo.escondidas = [foto]
});
it("mostrar de novo: salvar sem o caminho em _escondidas tira da lista; a auditoria traz voltou_a_mostrar", …);
it("caminho nas duas listas fica so em escondidas; listas chegam aparadas e sem repetidos", …);
it("adicionar: caminho fora de <tenant>/mural/<colecao>/, de outra loja, de outra colecao ou repetido = mural_path_invalido e nada e gravado", …);
it("adicionar sem citar na ordem: o caminho novo vai para o fim de ordem", …);
it("remover: apaga a linha, devolve o path em removidos e tira o caminho de ordem; id de outro escopo ou de outra loja = P0002 nao_encontrado: mural_referencia", …);
it("esconder foto subida = mural_referencia_invalida: escondida", …);
it("rev velho = P0409 conflito_versao: mural_referencias e nada muda (nem ordem, nem linhas de foto); rev_base diferente de 0 sem arranjo tambem", …);
it("501 caminhos em _ordem ou 51 em _adicionar = mural_referencias_limite", …);
it("escopo sem subcolecao (subcolecao_id NULL) tem arranjo proprio; 2a linha direta no mesmo escopo = mural_referencias_arranjo_duplicado", …);
it("subcolecao de outra colecao = mural_referencia_invalida: subcolecao; colecao de outra loja = mural_referencia_invalida: colecao", …);
it("leitor = 42501 sem_permissao_pagina; modulo criacao desligado = 42501 modulo_desligado: criacao; outra loja nao le as 2 tabelas (RLS)", …);
it("apagar a subcolecao (salvar do OTB nao falha): as fotos subidas ficam com subcolecao_id NULL, o arranjo DELA some e o arranjo que ja existia no escopo NULL fica intacto", …);
it("auditoria: 1 registro por salvar, entidade Mural, autor = o usuario, com escondeu/voltou_a_mostrar/adicionou/removeu; nenhum registro extra do gatilho", …);
it("o silencio da auditoria nao vaza: depois do salvar, um INSERT direto em mural_referencias na mesma transacao gera registro do gatilho", …);
it("privilegios: os _core nao tem EXECUTE para PUBLIC, anon, authenticated; anon nao executa nenhum wrapper; authenticated nao escreve direto nas 4 tabelas", …);
it("as 4 tabelas estao na publicacao supabase_realtime e a policy de SELECT e permissiva", …);
it("_down neutraliza as 5 RPCs e deixa as tabelas; _down_drop apaga; reaplicar a ida funciona", …);

// mural-aparencia.test.ts
it("1o salvar (rev_base 0) cria a linha com rev 1 e devolve { id, rev: 1 }; o 2o (rev_base 1) edita a MESMA linha e devolve rev 2", …);
it("os 3 alvos da mesma colecao tem linha propria: faixa, painel da subcolecao e painel Sem subcolecao (subcolecao NULL)", async () => {
  // 3 salvamentos → 3 linhas; mudar a faixa não toca o painel "Sem subcolecao", que tem o mesmo colecao_id e subcolecao_id NULL
});
it("campo nulo = padrao: salvar so a fonte grava cor_fundo, cor_titulo e tamanho_titulo NULL", …);
it("cor so #rrggbb: '#abc', 'red', 'rgb(0,0,0)', '#12345g', '#11223344' e 'fff' = mural_aparencia_invalida: cor_fundo (ou cor_titulo); '#AABBCC' e ' #aabbcc ' sao gravados '#aabbcc'", …);
it("cores em par: so cor_fundo ou so cor_titulo = mural_aparencia_invalida: cores", …);
it("fonte fora da lista ('arial', 'Outfit') e tamanho fora da lista ('XL', 'm') = mural_aparencia_invalida: fonte / tamanho; as 8 fontes e os 4 tamanhos sao aceitos", …);
it("os 4 campos nulos = mural_aparencia_invalida: vazia", …);
it("alvo fora da lista e faixa com subcolecao = mural_aparencia_invalida: alvo; subcolecao de outra colecao = ...: subcolecao; colecao de outra loja = ...: colecao", …);
it("rev velho = P0409 conflito_versao: mural_aparencia e nada muda; rev_base diferente de 0 sem linha tambem (salvar e limpar)", …);
it("limpar: apaga a linha e devolve { removida: true }; sem linha e rev_base 0 devolve { removida: false } e nao audita", …);
it("unicidade por alvo sem UNIQUE: 2o INSERT direto no mesmo alvo (com subcolecao e com subcolecao NULL) = mural_aparencia_duplicada; pg_constraint nao tem UNIQUE em mural_aparencia", async () => {
  // expect(await um(c, "select count(*)::int n from pg_constraint where conrelid = 'public.mural_aparencia'::regclass and contype = 'u'")).toEqual({ n: 0 });
});
it("CHECKs da tabela seguram escrita direta: cor '#ABC', cores sem par, faixa com subcolecao e linha toda nula sao recusadas (23514)", …);
it("leitor = 42501 sem_permissao_pagina (salvar e limpar); modulo criacao desligado = 42501 modulo_desligado: criacao; outra loja nao le a tabela (RLS) nem muda a aparencia desta", …);
it("editor que nao criou a aparencia muda e limpa (vale para todos)", …);
it("apagar a subcolecao (salvar do OTB nao falha): a aparencia DELA some; a do painel Sem subcolecao e a da faixa ficam intactas; apagar a colecao apaga as 3", …);
it("auditoria: 1 registro por salvar e 1 por limpar, entidade Mural, autor = o usuario, com alvo, de e para; nenhum registro extra do gatilho", …);
it("o silencio da auditoria nao vaza: depois do salvar, um UPDATE direto em mural_aparencia na mesma transacao gera registro do gatilho; a exclusao em cascata pela subcolecao tambem", …);
it("privilegios: _mural_salvar_aparencia_core e _mural_limpar_aparencia_core sem EXECUTE para PUBLIC, anon, authenticated; anon nao executa os wrappers; authenticated nao escreve direto", …);
it("_down neutraliza mural_salvar_aparencia e mural_limpar_aparencia (mural_desativado) e a linha gravada continua la; _down_drop apaga a tabela e as 4 funcoes; reaplicar a ida funciona", …);
```

`mural-aparencia-corrida.test.ts` (2 conexões; mesmo molde e mesma condição do teste de corrida das referências): dois `mural_salvar_aparencia` simultâneos no mesmo alvo, os dois com `_rev_base 0` → 1 linha, um devolve `rev 1` e o outro recebe `P0409`.

`mural-referencias-corrida.test.ts` (2 conexões; molde `tests/integration/lacrado-corrida-helpers.ts`; só roda com a migration confirmada na cópia, senão `it.skip` com o motivo): dois `mural_salvar_referencias` simultâneos no mesmo escopo, os dois com `_rev_base 0` → 1 linha de arranjo, um devolve `rev 1` e o outro recebe `P0409`.

- [ ] **Step 2:** rodar `tests/integration/mural-adesivos.test.ts`, `tests/integration/mural-referencias.test.ts` e `tests/integration/mural-aparencia.test.ts` (um a um) → FALHAM (migration ausente).
- [ ] **Step 3:** escrever a migration e os inversos (mesmo molde da Task 8). **A guarda exige só a `940000`; não exige nem recusa a `960000`** (D34: na cópia local a `960000` já estará viva quando esta for aplicada; no kit ela vem depois). Acrescentar ao arquivo de teste desta tarefa: `it("aplica com a 960000 ja viva e tambem sem ela", …)` (com `aplicaMural(c)` e com `aplicaMural(c, "950000")` a partir da `940000`).
- [ ] **Step 4:** rodar os 3 → PASSAM; rodar `mod-antidrift.test.ts`, `seg-s1.test.ts`, `seg-s5.test.ts` com `MURAL_TXN=1` → PASSAM; rodar os testes de deriva da auditoria que listam tabelas com gatilho (`grep -l "fn_audit" tests/integration/*.test.ts`, um a um) → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): tabelas e RPCs de adesivos, fotos de referencia e aparencia`. (O coordenador aplica a migration na cópia depois da revisão do banco; então roda os 2 testes de corrida. As Tasks 12, 12B e 12C só começam com ela aplicada: a leitura do Mural passa a consultar as 4 tabelas.)

### Task 12: Adesivos na tela

> As fotos de referência saíram desta tarefa e viraram a Task 12B (21/dez). A 12B começa depois desta (as duas mexem em `consulta.ts`, `useMuralDados.ts`, `useMuralAcoes.ts`, `erro-mensagem.ts` e `realtime-invalidation-map.ts`).

**Files:**
- Create: `src/lib/mural/ancora.ts`, `src/components/mural/MuralAdesivoNota.tsx`
- Modify: `src/components/mural/{MuralQuadro,MuralPainel,MuralFaixa}.tsx`, `src/hooks/useMuralAcoes.ts`, `src/hooks/useMuralDados.ts`, `src/lib/mural/consulta.ts`, `src/lib/mural/tipos.ts`, `src/styles.css` + `src/lib/chart-colors.ts` (`--mural-adesivo-*` e `MURAL_ADESIVO_COR`), `src/lib/erro-mensagem.ts`, `src/lib/realtime-invalidation-map.ts` + `tests/unit/realtime-invalidation-map.test.ts` (`mural_adesivos` → `"mural-dados"`)
- Test: `tests/unit/mural-ancora.test.ts`, `tests/unit/mural-adesivos-tela.test.ts`

**Interfaces (Produces):**

```ts
export type Ancora = { chave: string; dx: number; dy: number };                 // chave = chavePainel(...) da Task 2
export type Retangulo = { chave: string; x: number; y: number; w: number; h: number }; // em coordenadas do quadro (sem zoom)
export function pontoParaAncora(p: { x: number; y: number }, paineis: Retangulo[], faixas: Retangulo[]): Ancora | null; // painel que contém o ponto; senão a faixa; fora de tudo = null
export function ancoraParaPonto(a: Ancora, todos: Retangulo[]): { x: number; y: number } | null; // null = âncora não está na tela
export function telaParaQuadro(p: { x: number; y: number }, v: Vista): { x: number; y: number };
```

Também: `type MuralAdesivo = { id; colecaoId; subcolecaoId: string | null; x: number; y: number; texto; cor: "amarelo" | "rosa" | "azul" | "verde" | "laranja"; autorId; autorNome; rev: number }` em `tipos.ts`; `buscarMural` lê `mural_adesivos` das coleções do filtro (`buscarTodas`, `if (error) throw error`) e `useMuralDados` passa a devolver também `adesivos: MuralAdesivo[]` (fora de `EntradaMural`, que continua só com o que a função pura usa).

Comportamento: desenho 5.6. **Arrastar o adesivo entra pelo árbitro do `useVistaQuadro` (Task 15B, já construída; D29): o adesivo leva `data-mural-pega` e o hook ganha o ramo dele; nenhum listener de ponteiro próprio na janela do quadro.** O plano fixa: 5 cores; âncora = `subcolecao_id` do painel ou nulo (faixa); conflito de versão recarrega o adesivo e avisa.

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
// tela (mural-adesivos-tela.test.ts, createElement)
it("leitor ve o adesivo e o nome de quem colou, sem editar nem excluir", …);
it("editor que nao e o autor nao ve excluir; admin ve", …);
it("conflito de versao (P0409) recarrega o adesivo e mostra o aviso", …);
```

- [ ] **Step 2:** rodar os 2 arquivos → FALHAM.
- [ ] **Step 3:** implementar; os retângulos vêm de `getBoundingClientRect` dos elementos `[data-mural-ancora]` convertidos por `telaParaQuadro`, medidos de novo quando os dados mudam (`ResizeObserver` no conteúdo).
- [ ] **Step 4:** rodar → PASSAM; rodar `ui-padroes-antidrift.test.ts`, `realtime-invalidation-map.test.ts` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): adesivos no quadro`.

### Task 12B: Fotos de referência na tela (janela de ordenar, esconder, adicionar e excluir; WebP)

> Nova em 21/dez (pedidos do dono; desenho 5.4). Decisões D23–D26. Depende da Task 11 aplicada na cópia e vem depois da Task 12.

**Files:**
- Create: `src/lib/mural/referencias.ts`, `src/lib/mural/referencias-upload.ts`, `src/components/mural/MuralReferenciasDialog.tsx`
- Modify: `src/lib/comprimir-imagem.ts`, `src/lib/mural/tipos.ts`, `src/lib/mural/consulta.ts`, `src/lib/mural/organizar.ts`, `src/hooks/useMuralDados.ts`, `src/hooks/useMuralAcoes.ts`, `src/components/mural/{MuralReferencias,MuralPainel,MuralFaixa,MuralQuadro}.tsx`, `src/lib/erro-mensagem.ts`, `src/lib/realtime-invalidation-map.ts`
- Test: `tests/unit/mural-referencias-ordem.test.ts`, `tests/unit/mural-referencias-upload.test.ts`, `tests/unit/mural-referencias-dialog.test.ts` (novos); acrescenta casos em `tests/unit/comprimir-imagem.test.ts`, `tests/unit/mural-organizar.test.ts`, `tests/unit/mural-consulta.test.ts`, `tests/unit/mural-quadro-render.test.ts`, `tests/unit/realtime-invalidation-map.test.ts`

**Interfaces:**
- Consumes: `mural_salvar_referencias` (Task 11); `referenciasDoPainel`, `gradeDasReferencias` (`MuralReferencias.tsx`); `MuralFoto`, `MuralRaizContext`, `MuralFotosLigadasContext` (`MuralFoto.tsx`); `uploadToBucket` (`storage-tenant.ts`); `@dnd-kit/core` + `@dnd-kit/sortable` (já no projeto; molde `src/components/armario/ArmarioMontagem.tsx`: `rectSortingStrategy`, `PointerSensor` com `distance: 5`, `KeyboardSensor` com `sortableKeyboardCoordinates`); `useUnsavedGuard`/`UnsavedChangesGuard`/`UnsavedIndicator`; `BotaoNavegacao`/`BotaoLeitura`; `useReadOnly()`.
- Produces:

```ts
// src/lib/comprimir-imagem.ts (acréscimos; o padrão JPEG 800 px q0,7 NÃO muda)
export interface ComprimirOpcoes { maxLado?: number; qualidade?: number; tipo?: string;
  /** Se o navegador não codifica `tipo` (o `blob.type` volta diferente; ex.: canvas sem WebP devolve PNG), codifica de novo neste tipo. Sem ele, fica o que voltou (como hoje). */
  tipoReserva?: string }
export function nomeParaTipo(nome: string, tipo: string): string; // troca a extensão: image/jpeg → .jpg, image/webp → .webp, image/png → .png; outro tipo = nome igual

// src/lib/mural/tipos.ts
export type MuralReferencia = { id: string; colecaoId: string; subcolecaoId: string | null; path: string; enviadoPorNome: string | null; criadoEm: string };
export type MuralArranjoReferencias = { colecaoId: string; subcolecaoId: string | null; ordem: string[]; escondidas: string[]; rev: number };
// EntradaMural ganha `colecoesComFotoSolta?: string[]` (ids de coleção com foto subida sem subcoleção, D25)

// src/lib/mural/referencias.ts (tudo puro)
export type FotoDoCard = { path: string; ref: string | null };                       // = ReferenciaDoPainel
export type FotoReferencia = { path: string; origem: "card" | "mural"; id: string | null; ref: string | null; enviadoPorNome: string | null };
export const chaveEscopoReferencias: (colecaoId: string, subcolecaoId: string | null) => string;   // `${colecaoId}:${subcolecaoId ?? ""}`
export function ordenarReferencias(doCard: readonly FotoDoCard[], doMural: readonly MuralReferencia[],
  arranjo: { ordem: readonly string[]; escondidas: readonly string[] } | null): { visiveis: FotoReferencia[]; escondidas: FotoReferencia[] };
export function moverReferencia(ordem: readonly string[], de: string, para: string): string[];     // tira `de` e põe no lugar de `para`; chave desconhecida = a mesma lista
export type RascunhoReferencias = { ordem: string[]; escondidas: string[]; remover: string[]; novas: string[] }; // ordem = chaves visíveis (caminho, ou `nova:<n>` da foto ainda não subida); remover = ids; novas = chaves `nova:<n>`
export type AcaoRascunho = { tipo: "mover"; de: string; para: string } | { tipo: "esconder" | "mostrar"; path: string }
  | { tipo: "remover" | "desfazerRemover"; foto: FotoReferencia } | { tipo: "adicionar"; chaves: string[] } | { tipo: "tirarNova"; chave: string };
export function rascunhoInicial(visiveis: readonly FotoReferencia[], escondidas: readonly FotoReferencia[]): RascunhoReferencias;
export function aplicarNoRascunho(r: RascunhoReferencias, a: AcaoRascunho): RascunhoReferencias;
export function rascunhoMudou(inicial: RascunhoReferencias, atual: RascunhoReferencias): boolean;
export function montarSalvar(r: RascunhoReferencias, pathDaNova: Readonly<Record<string, string>>): { ordem: string[]; escondidas: string[]; adicionar: string[]; remover: string[] };

// src/lib/mural/referencias-upload.ts
export const FOTO_MURAL = { maxLado: 1200, qualidade: 0.75, tipo: "image/webp", tipoReserva: "image/jpeg" } as const;
export const TIPOS_FOTO_MURAL: readonly string[];   // image/webp, image/jpeg, image/png, image/gif
export const TAMANHO_MAXIMO_FOTO_MURAL = 8 * 1024 * 1024;
export async function prepararFotoDoMural(file: File): Promise<File>;                // comprimirImagem(file, FOTO_MURAL); tipo final fora de TIPOS_FOTO_MURAL → Error("mural_foto_invalida"); maior que o máximo → Error("mural_foto_grande")
export async function subirFotoDoMural(colecaoId: string, file: File): Promise<string>; // uploadToBucket("modelos", `mural/${colecaoId}`, await prepararFotoDoMural(file)) → `<tenant>/mural/<colecao_id>/<uuid>-<nome sanitizado>.<ext do tipo final>`
export async function apagarFotosDoMural(paths: readonly string[]): Promise<void>;   // storage.from("modelos").remove; NUNCA lança (falha = arquivo órfão + console.warn)
```

- `buscarMural` lê `mural_referencias` (`id, colecao_id, subcolecao_id, path, enviado_por_nome, criado_em`, ordem `criado_em, id`) e `mural_referencias_arranjo` (`colecao_id, subcolecao_id, ordem, escondidas, rev`) das coleções cadastradas do filtro, por `buscarTodas`, `if (error) throw error`; `BrutoMural` ganha `referencias` e `arranjos`; `montarEntradaMural` preenche `colecoesComFotoSolta`. `useMuralDados` devolve também `referencias: MuralReferencia[]` e `arranjos: MuralArranjoReferencias[]`.
- `useMuralAcoes().salvarReferencias({ colecaoId, subcolecaoId, revBase, rascunho, arquivos })` (`arquivos: Map<chave nova, File>`; `revBase = arranjo?.rev ?? 0`): (1) `subirFotoDoMural` de cada nova, em série; (2) `mural_salvar_referencias` com `montarSalvar(...)`; (3) deu certo: `apagarFotosDoMural(removidos)` e invalida `["mural-dados"]`; falhou em (1) ou (2): `apagarFotosDoMural(<o que subiu nesta tentativa>)` e o erro sobe.
- `MuralReferencias` passa a receber `{ fotos: readonly FotoReferencia[]; onAbrir?: () => void }`; `MuralReferenciasDialog` recebe `{ titulo: string; colecaoId: string | null; subcolecaoId: string | null; editavel: boolean; doCard: readonly FotoDoCard[]; doMural: readonly MuralReferencia[]; arranjo: MuralArranjoReferencias | null; onFechar: () => void }`.
- Realtime: `mural_referencias` e `mural_referencias_arranjo` → token `"mural-dados"` em `REALTIME_INVALIDATION_TABLES`/`BUSINESS_TABLES` e na lista esperada do teste (a queryKey continua `["mural-dados", loja, ids, textos]`; nenhuma key nova).

**Regras que o plano fixa** (o resto é desenho 5.4):

1. **Junção das fontes (`ordenarReferencias`).** O universo é o que EXISTE agora: `doCard` (já sem repetido) + `doMural`. Caminho comparado aparado. Arranjo só dá posição e "escondida": caminho do arranjo que não está no universo é ignorado, sem erro (a foto saiu do card). `escondidas` = fotos de CARD cujo caminho está em `arranjo.escondidas`. `visiveis` = o resto: primeiro as que têm posição em `arranjo.ordem`, nessa ordem; depois as sem posição, na ordem atual (as dos cards na ordem dos cards, depois as subidas por `criadoEm`). Sem arranjo = tudo visível na ordem atual. O mesmo caminho nas duas fontes aparece uma vez (a do card).
2. **Quadro.** `MuralQuadro` monta, em `useMemo`, um mapa `chaveEscopoReferencias → { doMural, arranjo }` e o entrega por contexto (zoom e arrasto não redesenham os painéis). `MuralPainel` recebe o `colecaoId` da faixa, chama `ordenarReferencias(referenciasDoPainel(cards), doMural, arranjo)` e mostra só as `visiveis` na grade de sempre (`gradeDasReferencias` sobre o número de visíveis; área fixa de 12rem, fotos em pé). Painel `nao_cadastrada` e coleção só em texto não têm escopo: mostram só as fotos dos cards, na ordem dos cards.
3. **Abrir a janela.** A área inteira das referências (com ou sem foto) é um `BotaoNavegacao` (`data-mural-referencias`, `aria-label="Fotos de referência de <painel>: abrir"`): o leitor abre, Enter/Espaço abrem, e arrastar a vista não abre (a guarda de clique depois de arrasto do `useVistaQuadro` engole o clique na fase de captura, para qualquer elemento do quadro; conferir na prévia, Step 5). O estado "qual painel está aberto" (a chave do painel) mora no `MuralQuadro`, com `onAbrir` estável (`useCallback`, como `onAbrirPeca`); a janela é montada por `{aberta && <MuralReferenciasDialog … />}` fora do contêiner com `transform` e some se o painel sumir do quadro.
4. **A janela (Dialog, `fixedFooter`, `mobileFull`, larga).** Título "Fotos de referência — <nome do painel>" + `UnsavedIndicator`. Corpo: grade de fotos em pé (3:4), ordenável por arrasto e por teclado; cada foto diz de onde veio ("do card REF X" / "subida por <nome>" / "nova") e tem UM botão: foto de card = **Esconder do Mural**; foto subida = **Excluir foto**; foto nova = **Tirar**. Abaixo: "Escondidas (n)" (fotos de card escondidas, cada uma com **Mostrar de novo**) e "A excluir ao salvar (n)" (subidas marcadas, cada uma com **Desfazer**); as duas seções só aparecem com n > 0. **Adicionar fotos** = botão + área de soltar arquivos (`accept="image/*"`, vários; sem PDF, D26): a foto nova entra no fim da grade com prévia local (`URL.createObjectURL`, revogada ao tirar/fechar). Rodapé: **Voltar** (esquerda) · **Salvar** (`ml-auto`, desabilitado sem mudança ou salvando). Voltar/×/Esc com mudança passam pelo `requestClose` do `useUnsavedGuard` ("Descartar alterações?").
5. **Nada grava antes do Salvar (D23).** Arrastar, esconder, mostrar, marcar exclusão e escolher arquivos só mexem no rascunho. Salvar = `salvarReferencias`; sucesso fecha a janela. `P0409`: a janela fica aberta, avisa, recomeça o rascunho do estado novo do servidor e MANTÉM as fotos novas ainda não gravadas (os `File` continuam na memória). Qualquer outro erro: aviso por `mensagemErro`, rascunho intacto. Com a janela aberta e SEM mudança, dado novo do servidor (`rev` diferente, foto de card nova ou tirada) refaz o rascunho; COM mudança, o rascunho fica e a diferença aparece no Salvar.
6. **Só para olhar.** `somenteLeitura = useReadOnly() || !editavel`, com `editavel = colecaoId !== null && painel.tipo !== "nao_cadastrada"` (D25). Nesse modo: a mesma grade só com as visíveis, sem arrasto (a célula não é `useSortable`: nada de `aria-roledescription="sortable"`), sem Esconder/Excluir/Adicionar, sem área de soltar, sem `input[type=file]`, sem as seções Escondidas/A excluir e sem Salvar; Voltar é `BotaoLeitura` (o `fieldset` do `DialogContent` desabilita `<button>` para o leitor; o × fica fora dele). Editor em painel não editável vê a frase "Cadastre a subcoleção na coleção para organizar as fotos deste painel."
7. **Fotos dentro da janela.** O contexto do React atravessa o Portal: a janela envolve a grade em `MuralRaizContext.Provider value={undefined}` e `MuralFotosLigadasContext.Provider value={true}` (senão, abaixo de 35% de zoom as fotos não carregariam, e o observador usaria a caixa do quadro como raiz). Continua tudo por `MuralFoto` (fila de 12).
8. **WebP (D26).** `comprimirImagem` com `tipoReserva`: quando o `blob.type` volta diferente de `tipo` (`blob.type` vazio conta como `tipo`: não refaz), faz UMA 2ª codificação em `tipoReserva` e usa esse resultado; o nome sai de `nomeParaTipo(nome, <tipo final>)`. Continua valendo "nunca lança" e "se não reduziu, devolve o original" (o original pequeno sobe no tipo dele). Sem `tipoReserva`, o comportamento de hoje não muda (os testes atuais passam sem edição).
9. **"Sem subcoleção" (D25).** `organizarMural` cria o painel "Sem subcoleção" também quando a coleção está em `colecoesComFotoSolta` (foto subida que ficou sem subcoleção não some da tela).
10. **Mensagens (`mensagemMural`).** `P0409 conflito_versao: mural_referencias` → "Outra pessoa arrumou as fotos deste painel agora há pouco. A janela foi atualizada: confira e salve de novo."; `mural_path_invalido` → "Não foi possível gravar a foto enviada. Envie de novo."; `mural_referencias_limite` → "Fotos demais neste painel."; `nao_encontrado: mural_referencia` (em `TEXTOS_NAO_ENCONTRADO`) → "Esta foto não existe mais (outra pessoa pode tê-la excluído). Atualize o Mural."; `Error("mural_foto_invalida")` → "Não foi possível usar esta foto. Envie JPG, PNG ou WebP."; `Error("mural_foto_grande")` → "Foto grande demais (máximo de 8 MB depois de reduzida)."

- [ ] **Step 1: Testes que falham** (todos `.test.ts`; os de tela com `// @vitest-environment happy-dom` e `createElement`, molde `tests/unit/mural-peca-sheet-leitor.test.ts`. Arrasto NÃO se simula no happy-dom: a ordem é testada em `moverReferencia`/`aplicarNoRascunho` e no payload do Salvar)

```ts
// mural-referencias-ordem.test.ts
it("sem arranjo: tudo visivel, cards primeiro (ordem dos cards), depois as subidas por criadoEm", …);
it("com arranjo: as duas fontes misturadas na ordem gravada; quem nao tem posicao vai para o fim, na ordem atual", () => {
  const r = ordenarReferencias([{ path: "c1", ref: "10" }, { path: "c2", ref: "11" }, { path: "c3", ref: null }], [mural("m1", "2027-01-02"), mural("m2", "2027-01-01")],
    { ordem: ["m1", "c2"], escondidas: [] });
  expect(r.visiveis.map((f) => f.path)).toEqual(["m1", "c2", "c1", "c3", "m2"]);
});
it("escondida sai das visiveis e vai para escondidas; so foto de card pode estar escondida", …);
it("foto que saiu do card: o caminho do arranjo (em ordem ou em escondidas) e ignorado, sem erro", () => {
  expect(ordenarReferencias([{ path: "c1", ref: null }], [], { ordem: ["sumiu", "c1"], escondidas: ["sumiu2"] })).toEqual({ visiveis: [expect.objectContaining({ path: "c1" })], escondidas: [] });
});
it("caminho comparado aparado; o mesmo caminho nas duas fontes aparece uma vez (a do card)", …);
it("moverReferencia: leva `de` para o lugar de `para`; chave desconhecida devolve a mesma lista", () => {
  expect(moverReferencia(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
});
it("aplicarNoRascunho: esconder tira da ordem e poe em escondidas; mostrar devolve ao FIM da ordem; remover e desfazerRemover; adicionar poe as chaves novas no fim; tirarNova", …);
it("rascunhoMudou: falso para o inicial; verdadeiro depois de mover, esconder, marcar remocao ou adicionar", …);
it("montarSalvar: troca cada chave nova:<n> pelo caminho subido, em ordem e em adicionar; remover leva os ids", () => {
  expect(montarSalvar({ ordem: ["nova:1", "c1"], escondidas: ["c2"], remover: ["id9"], novas: ["nova:1"] }, { "nova:1": "t/mural/col/u-a.webp" }))
    .toEqual({ ordem: ["t/mural/col/u-a.webp", "c1"], escondidas: ["c2"], adicionar: ["t/mural/col/u-a.webp"], remover: ["id9"] });
});

// comprimir-imagem.test.ts (acréscimos; os casos atuais ficam como estão)
it("tipo webp aceito pelo navegador: File .webp, image/webp", …);                       // toBlob falso devolve blob image/webp → out.name "grande.webp"
it("navegador devolve outro tipo (png) e ha tipoReserva: codifica de novo em jpeg e o File sai .jpg, image/jpeg", …); // toBlob chamado 2×: (webp), (jpeg)
it("sem tipoReserva nada muda: uma codificacao so e o nome segue o tipo que voltou", …);
it("nomeParaTipo: jpeg → .jpg, webp → .webp, png → .png, tipo desconhecido mantem o nome", …);

// mural-referencias-upload.test.ts (mocks de comprimirImagem, uploadToBucket e supabase.storage)
it("prepararFotoDoMural pede 1200 px, qualidade 0.75, webp com reserva jpeg", …);         // expect(comprimirImagem).toHaveBeenCalledWith(f, { maxLado: 1200, qualidade: 0.75, tipo: "image/webp", tipoReserva: "image/jpeg" })
it("tipo final que o navegador nao mostra (ex.: image/heic devolvido como original) = mural_foto_invalida; maior que 8 MB = mural_foto_grande", …);
it("subirFotoDoMural sobe no bucket modelos com o prefixo mural/<colecao_id> e o arquivo ja convertido", …); // expect(uploadToBucket).toHaveBeenCalledWith("modelos", "mural/col-1", <File .webp>)
it("apagarFotosDoMural nunca lanca, mesmo com erro do storage; lista vazia nao chama o storage", …);

// mural-organizar.test.ts (acréscimo)
it("colecao com foto subida sem subcolecao ganha o painel Sem subcolecao mesmo sem card nem vaga la", …);

// mural-consulta.test.ts (acréscimos)
it("buscarMural le mural_referencias e mural_referencias_arranjo so das colecoes cadastradas do filtro; erro em qualquer uma SOBE", …);
it("montarEntradaMural: colecoesComFotoSolta = colecoes com foto subida de subcolecao nula", …);

// mural-quadro-render.test.ts (acréscimos)
it("o painel mostra as fotos na ordem do arranjo e nao mostra as escondidas; a grade conta so as visiveis", …);
it("painel nao cadastrado e colecao so em texto mostram so as fotos dos cards", …);
it("clicar (e Enter) na area das referencias chama onAbrir com o painel; a area vazia tambem abre", …);

// mural-referencias-dialog.test.ts
it("editor: mostra as visiveis na ordem, a origem de cada foto e as secoes Escondidas / A excluir so quando ha itens", …);
it("Esconder do Mural move a foto do card para Escondidas e NAO chama nenhuma RPC; Mostrar de novo devolve", …);
it("foto subida tem Excluir foto (vai para A excluir, com Desfazer); foto de card NAO tem Excluir foto", …);
it("nada grava antes do Salvar: depois de esconder, marcar exclusao e escolher arquivo, rpc e upload tem 0 chamadas; Salvar comeca desabilitado e habilita com mudanca", …);
it("Salvar sobe as novas, chama mural_salvar_referencias com ordem/escondidas/adicionar/remover/rev_base e depois apaga do bucket os removidos", async () => {
  // expect(rpc).toHaveBeenCalledWith("mural_salvar_referencias", { _colecao_id: "col-1", _subcolecao_id: "sub-a", _ordem: [...], _escondidas: ["c2"], _adicionar: ["t/mural/col-1/u-a.webp"], _remover: ["id-m1"], _rev_base: 3 });
  // expect(remove).toHaveBeenCalledWith(["t/mural/col-1/velha.webp"])
});
it("RPC falha: os arquivos subidos nesta tentativa sao apagados do bucket, a janela fica aberta e o rascunho fica igual", …);
it("P0409: avisa, refaz o rascunho do estado novo e mantem as fotos novas pendentes", …);
it("fechar com mudanca pede Descartar alteracoes?; sem mudanca fecha direto", …);
it("leitor: ve as fotos; nenhum controle habilitado alem de Close e Voltar; sem sortable, sem input de arquivo, sem Salvar, sem secao Escondidas", () => {
  // varredura: document.querySelectorAll('button, input, [role="button"]') menos os travados (helper `travado` do molde) = só Close e Voltar
  // expect(document.querySelector('[aria-roledescription="sortable"]')).toBeNull(); expect(document.querySelector('input[type="file"]')).toBeNull();
});
it("editor em painel nao cadastrado (editavel=false): mesmo modo so para olhar, com a frase de cadastrar a subcolecao", …);
it("as fotos da janela carregam mesmo com o quadro abaixo de 35% de zoom", …);   // janela montada sob MuralFotosLigadasContext false e MuralRaizContext null → data-mural-foto != "desligada" e a URL é assinada
it("a previa da foto nova usa URL.createObjectURL e revoga ao tirar e ao fechar", …);

// realtime-invalidation-map.test.ts (acréscimo)
it("Mural: mural_referencias e mural_referencias_arranjo refazem o quadro (mural-dados)", …);
```

- [ ] **Step 2:** rodar, um a um, os 3 arquivos novos e os 5 com acréscimo → os casos novos FALHAM.
- [ ] **Step 3:** implementar na ordem: `comprimir-imagem.ts` → `referencias.ts` → `referencias-upload.ts` → `tipos.ts`/`consulta.ts`/`organizar.ts`/`useMuralDados.ts` → `useMuralAcoes.ts` → `MuralReferencias`/`MuralPainel`/`MuralFaixa`/`MuralQuadro` → `MuralReferenciasDialog` → `erro-mensagem.ts` e `realtime-invalidation-map.ts`.
- [ ] **Step 4:** rodar tudo do Step 2 → PASSA; rodar `mural-fotos.test.ts`, `mural-dados-hook.test.ts`, `mural-peca-sheet-leitor.test.ts`, `ui-padroes-antidrift.test.ts`, `foto-hierarquia-antidrift.test.ts` → PASSAM; `npm run build` (Worker dentro do limite; nenhuma dependência nova).
- [ ] **Step 5 (conferência na cópia, coordenador):** na prévia 5190, como editor: subir 1 JPG e 1 PNG (conferir no bucket que viraram `.webp` e o tamanho), arrastar a vista começando em cima da área das referências (a janela NÃO pode abrir), ordenar misturando com foto de card, esconder e mostrar uma foto de card (o card continua com ela no Sheet), excluir uma subida (o arquivo some do bucket); como leitor: abrir e só olhar. **A cópia local hoje só tem policy de LEITURA no bucket `modelos` (`previa_local_ver_modelos`; conferido em `pg_policies` em 21/dez):** se subir/apagar falhar, criar na cópia as policies locais de INSERT e DELETE por pasta da loja, no mesmo script que criou a de leitura (nunca em migration). Em produção elas foram criadas pela `20260612125741` ("modelos tenant insert" / "modelos tenant delete") e nenhuma migration posterior as derruba (grep em 21/dez), mas o estado real só se confirma no `passo0.sql` do kit (Task 19, Step 2).
- [ ] **Step 6: Commit** `feat(mural): janela das fotos de referencia (ordenar, esconder, adicionar, excluir) e upload em WebP`.

### Task 12C: Aparência das coleções e subcoleções na tela (pincel, janela, prévia ao vivo)

> Nova em 21/dez (pedido do dono; desenho 5.9 e 6.6). Decisões D35–D45. Depende da Task 11 aplicada na cópia e vem depois da Task 12B (as duas mexem em `consulta.ts`, `useMuralDados.ts`, `useMuralAcoes.ts`, `erro-mensagem.ts`, `realtime-invalidation-map.ts`, `MuralFaixa`, `MuralPainel` e `MuralQuadro`).

**Files:**
- Create: `src/lib/mural/aparencia.ts`, `src/lib/mural/aparencia-paleta.ts`, `src/components/mural/{MuralAparenciaEstilo,MuralAparenciaDialog,MuralPincel}.tsx`, `public/fonts/mural/` (6 arquivos `.woff2` + `LICENCAS.txt`)
- Modify: `src/styles.css` (6 `@font-face` + as classes `mural-*` abaixo), `src/lib/mural/tipos.ts`, `src/lib/mural/consulta.ts`, `src/hooks/useMuralDados.ts`, `src/hooks/useMuralAcoes.ts`, `src/components/mural/{MuralQuadro,MuralFaixa,MuralPainel,MuralBloco,MuralFila,MuralReferencias}.tsx`, `src/lib/erro-mensagem.ts`, `src/lib/realtime-invalidation-map.ts`, `tests/unit/ui-padroes-antidrift.test.ts` (só a linha nova em `EXCECAO_DADO_REAL`)
- Test: `tests/unit/mural-aparencia-pura.test.ts`, `tests/unit/mural-aparencia-fontes.test.ts`, `tests/unit/mural-aparencia-tela.test.ts` (novos); acrescenta casos em `tests/unit/mural-consulta.test.ts`, `tests/unit/mural-dados-hook.test.ts`, `tests/unit/mural-quadro-render.test.ts`, `tests/unit/mural-erro-mensagem.test.ts`, `tests/unit/realtime-invalidation-map.test.ts`

**Interfaces:**
- Consumes: `mural_salvar_aparencia`, `mural_limpar_aparencia` (Task 11); `useReadOnly()`; `Dialog`/`DialogContent` (`src/components/ui/dialog.tsx`, sem alterar o arquivo); `useUnsavedGuard`/`UnsavedChangesGuard`/`UnsavedIndicator`; `StatusBadge`; ícone `Paintbrush` do `lucide-react`; o `ConteudoDoQuadro` com `memo` e a guarda de clique depois de arrasto do `useVistaQuadro`.
- Produces:

```ts
// src/lib/mural/tipos.ts
export type AlvoAparencia = "faixa" | "painel";
export type TamanhoTitulo = "P" | "M" | "G" | "GG";
export type FonteTitulo = "outfit" | "figtree" | "playfair" | "cormorant" | "dm_serif" | "bodoni" | "bebas" | "caveat";
export type ValoresAparencia = { corFundo: string | null; corTitulo: string | null; fonteTitulo: FonteTitulo | null; tamanhoTitulo: TamanhoTitulo | null };
export type MuralAparencia = ValoresAparencia & { id: string; colecaoId: string; subcolecaoId: string | null; alvo: AlvoAparencia; rev: number };

// src/lib/mural/aparencia-paleta.ts (ÚNICO arquivo com hex; entra em EXCECAO_DADO_REAL)
export type CorDaPaleta = { chave: string; nome: string; hex: string };
export const PALETA_FUNDO: readonly CorDaPaleta[];   // 12, nesta ordem: Branco #ffffff, Areia #f5efe6, Creme #fbf3d9, Rosa #f8dfe3, Pêssego #fbe3d0, Lilás #e9e2f5,
                                                     // Azul #dde9f7, Menta #dcefe4, Cinza #e8eaee, Terracota #b5533c, Navy #1c2742, Preto #1a1a1a
export const PALETA_TITULO: readonly CorDaPaleta[];  // 8: Preto #1a1a1a, Branco #ffffff, Navy #1c2742, Vinho #6b1f33, Terracota #b5533c, Dourado #8a6a1f, Verde #1f4033, Cinza #5b6270
export const TINTA_ESCURA = "#1a1a1a";
export const TINTA_CLARA = "#ffffff";

// src/lib/mural/aparencia.ts (tudo puro; nenhum hex aqui)
export const FONTES_TITULO: readonly { chave: FonteTitulo; nome: string; familia: string; peso: number | null; grupo: "sistema" | "serifada" | "forte" | "manuscrita" }[];
//  outfit    Outfit              '"Outfit", "Figtree", system-ui, sans-serif'   peso null (= o peso de hoje do alvo)   sistema
//  figtree   Figtree             '"Figtree", system-ui, sans-serif'             600   sistema
//  playfair  Playfair Display    '"Playfair Display", Georgia, serif'           600   serifada
//  cormorant Cormorant Garamond  '"Cormorant Garamond", Georgia, serif'         600   serifada
//  dm_serif  DM Serif Display    '"DM Serif Display", Georgia, serif'           400   serifada
//  bodoni    Bodoni Moda         '"Bodoni Moda", Georgia, serif'                600   serifada
//  bebas     Bebas Neue          '"Bebas Neue", Impact, sans-serif'             400   forte
//  caveat    Caveat              '"Caveat", cursive'                            700   manuscrita
export const TAMANHOS_TITULO: Record<AlvoAparencia, Record<TamanhoTitulo, number>>; // rem — faixa { P: 1.5, M: 1.875, G: 2.5, GG: 3.25 }; painel { P: 1, M: 1.25, G: 1.625, GG: 2.125 }
export const PESO_PADRAO_TITULO: Record<AlvoAparencia, number>;                     // faixa 600, painel 500 (os de hoje)
export const APARENCIA_PADRAO: ValoresAparencia;                                    // os 4 nulos
export const chaveAparencia: (alvo: AlvoAparencia, colecaoId: string, subcolecaoId: string | null) => string; // "faixa:<col>" | "painel:<col>:<sub ou vazio>"
export function normalizarCor(v: string): string | null;       // apara e põe em minúsculas; fora de ^#[0-9a-f]{6}$ = null
export function contraste(a: string, b: string): number;        // razão WCAG 2.x (luminância relativa sRGB), de 1 a 21
export function limiarContraste(alvo: AlvoAparencia, v: ValoresAparencia): 3 | 4.5;  // D42: px = rem × 16; 3 se px ≥ 24, ou px ≥ 18.66 com peso ≥ 700; senão 4.5
export function contrasteBaixo(alvo: AlvoAparencia, v: ValoresAparencia): { razao: number; limiar: 3 | 4.5 } | null; // null = sem cores escolhidas OU contraste suficiente
export function tintaPara(corFundo: string): string;            // TINTA_ESCURA ou TINTA_CLARA, a de maior contraste com o fundo
export function escolherCor(v: ValoresAparencia, campo: "corFundo" | "corTitulo", hex: string | null): ValoresAparencia; // mantém o par (regra 4)
export function aparenciaVazia(v: ValoresAparencia): boolean;   // os 4 nulos
export function aparenciaMudou(a: ValoresAparencia, b: ValoresAparencia): boolean;
export type AparenciaDoAlvo = ValoresAparencia & { alvo: AlvoAparencia; colecaoId: string; subcolecaoId: string | null };
export function cssDaAparencia(lista: readonly AparenciaDoAlvo[], previa?: AparenciaDoAlvo | null): string; // regra 2
```

- `buscarMural` lê `mural_aparencia` (`id, colecao_id, subcolecao_id, alvo, cor_fundo, cor_titulo, fonte_titulo, tamanho_titulo, rev`) das coleções cadastradas do filtro, por `buscarTodas`, `if (error) throw error`; `BrutoMural` ganha `aparencias`. `useMuralDados` devolve também `aparencias: MuralAparencia[]`, **fora de `EntradaMural`** (como os adesivos): a função de organizar não sabe da aparência. **Para a aparência não refazer o quadro:** hoje `entrada` sai de `useMemo([dado, mostrarReprovados])` e o `dado` inteiro troca de referência a cada releitura que traga qualquer diferença; `aparencias` fica num campo próprio de `BrutoMural` e o `useMemo` de `entrada` passa a depender dos OUTROS campos do `dado`, um a um (a partilha estrutural do React Query mantém a referência dos campos que não mudaram). Assim uma releitura em que só a aparência mudou devolve as MESMAS `faixas` e o `ConteudoDoQuadro` não redesenha.
- `useMuralAcoes().salvarAparencia({ alvo, colecaoId, subcolecaoId, valores, revBase })` (`revBase = salva?.rev ?? 0`): `aparenciaVazia(valores)` → `mural_limpar_aparencia({ _colecao_id, _subcolecao_id, _alvo, _rev_base })`; senão `mural_salvar_aparencia({ _colecao_id, _subcolecao_id, _alvo, _cor_fundo, _cor_titulo, _fonte_titulo, _tamanho_titulo, _rev_base })`. Deu certo: `await` da invalidação de `["mural-dados"]` (a promessa só resolve depois da releitura) e só então devolve.
- `<MuralAparenciaEstilo aparencias previa />` (`previa: AparenciaDoAlvo | null`): um `<style data-mural-aparencia dangerouslySetInnerHTML={{ __html: cssDaAparencia(aparencias, previa) }} />`. `<MuralPincel nome onAbrir />`. `<MuralAparenciaDialog alvo titulo colecaoId subcolecaoId salva onPrevia onFechar />` (`salva: MuralAparencia | null`; `onPrevia: (v: ValoresAparencia | null) => void`).
- Realtime: `mural_aparencia` → token `"mural-dados"` em `REALTIME_INVALIDATION_TABLES`/`BUSINESS_TABLES` e na lista esperada do teste.

**Regras que o plano fixa** (o resto é desenho 5.9):

1. **Fontes (D36).** O construtor baixa os 6 pacotes para o scratchpad (`npm pack @fontsource/<pacote>@5.3.1`, sem instalar nada no projeto) e copia de `package/files/` para `public/fonts/mural/`, com o MESMO nome, estes arquivos (sha256 conferido pelo teste):

   | Família (`font-family`) | Peso | Arquivo | Bytes | sha256 |
   |---|---|---|---|---|
   | Playfair Display | 600 | `playfair-display-latin-600-normal.woff2` | 23.228 | `5d2286941a6b02a29387efa94809a064f8917598eafa67b938261cf13bb887cd` |
   | Cormorant Garamond | 600 | `cormorant-garamond-latin-600-normal.woff2` | 23.396 | `ae062b6d5ae308e7edf61b28b07b9984bbb6e961b1f34d9b2c2f4389c33f21ea` |
   | DM Serif Display | 400 | `dm-serif-display-latin-400-normal.woff2` | 24.744 | `fdf61e20fd2c0108e0ea28da4daca0035205b4b7fc031a3974b865b704de160a` |
   | Bodoni Moda | 600 | `bodoni-moda-latin-600-normal.woff2` | 14.952 | `a4975772d313f22af5758888ce83dad5001e9a3afb9cf8bde805ad1c5caeaacc` |
   | Bebas Neue | 400 | `bebas-neue-latin-400-normal.woff2` | 13.768 | `a7c90c89240c134f7fdd33d40c000ec90b79d675ea53e8cc5a6d423c073de412` |
   | Caveat | 700 | `caveat-latin-700-normal.woff2` | 51.020 | `15f9638095ad5ec9816f93d66805ca1a87e71dc5a76b596bfce1c78d4704c405` |

   `LICENCAS.txt` = o texto da OFL-1.1 (o `LICENSE` de um dos pacotes) + a lista das 6 famílias com a origem (`@fontsource/<pacote>` 5.3.1). Em `src/styles.css`, 6 blocos `@font-face { font-family: "<Família>"; font-style: normal; font-weight: <peso>; font-display: swap; src: url("/fonts/mural/<arquivo>") format("woff2"); }` (sem `unicode-range`: o subconjunto latino cobre U+0000–00FF, que inclui ã, ç, õ, é). **Nenhum carregador em JS:** o navegador só baixa o arquivo quando algum texto na tela usa a família, então quem abre um Mural sem fonte escolhida não baixa nenhuma. Na janela, cada opção de fonte é escrita na própria fonte: abrir a janela baixa as 6 (~148 KiB, uma vez, só para quem edita). Nada de `<link>` nem `preload` para elas.
2. **O `<style>` (D38).** `cssDaAparencia` devolve uma regra por alvo, sem espaço nem quebra de linha entre as declarações (a família sai como está em `FONTES_TITULO`): `[data-mural-ap="<chaveAparencia>"]{…}`. Declarações (só as dos campos não nulos):
   - faixa: `--mural-faixa-fundo:<cor_fundo>`, `--mural-faixa-titulo-cor:<cor_titulo>`, `--mural-faixa-titulo-fonte:<familia>`, `--mural-faixa-titulo-peso:<peso>` (só se a fonte tem peso), `--mural-faixa-titulo-tam:<rem>rem`;
   - painel: os mesmos 5 com `--mural-painel-…`, mais `--mural-painel-tinta:<tintaPara(cor_fundo)>` e `--mural-painel-tinta-suave:color-mix(in srgb,<tinta> 70%,transparent)` quando há `cor_fundo` (D41).
   - **Só entra o que é válido:** `colecaoId`/`subcolecaoId` em formato de uuid, cor que passa em `normalizarCor`, fonte e tamanho da lista; qualquer outra coisa é pulada (o campo, ou o alvo inteiro se o id não é uuid). Nada vindo do banco é concatenado sem passar por isso.
   - `previa` substitui a regra do mesmo alvo (ou acrescenta); prévia com os 4 nulos TIRA a regra (é o "Voltar ao padrão" ainda não salvo).
3. **Quadro.** `MuralFaixa` e `MuralPainel` NÃO recebem a aparência. Ganham: o atributo `data-mural-ap={chaveAparencia(…)}` (só quando o alvo tem onde gravar: faixa com `colecaoId`; painel `cadastrada` ou `sem_subcolecao` de coleção com `colecaoId`), as classes fixas abaixo no lugar das de cor/letra de hoje, e o `MuralPincel` ao lado do título. `MuralPainel` recebe o `colecaoId` da faixa (a Task 12B já passa). Classes novas em `src/styles.css` (o valor depois da vírgula é o de HOJE; sem aparência gravada o quadro fica idêntico):

   ```css
   .mural-faixa-fundo   { background-color: var(--mural-faixa-fundo, color-mix(in oklab, var(--muted) 60%, transparent)); }
   .mural-faixa-titulo  { color: var(--mural-faixa-titulo-cor, var(--foreground)); font-family: var(--mural-faixa-titulo-fonte, var(--font-display));
                          font-weight: var(--mural-faixa-titulo-peso, 600); font-size: var(--mural-faixa-titulo-tam, 1.875rem); line-height: 1.2; }
   .mural-painel-fundo  { background-color: var(--mural-painel-fundo, var(--card)); }
   .mural-painel-titulo { color: var(--mural-painel-titulo-cor, var(--card-foreground)); font-family: var(--mural-painel-titulo-fonte, var(--font-display));
                          font-weight: var(--mural-painel-titulo-peso, 500); font-size: var(--mural-painel-titulo-tam, 1.25rem); line-height: 1.4; }
   .mural-tinta-suave   { color: var(--mural-painel-tinta-suave, var(--muted-foreground)); }
   [data-mural-aparencia-aberta] [data-mural-pincel] { pointer-events: none; opacity: 0.4; }
   ```

   Saem das classes de hoje: na faixa `bg-muted/60` e, no `h2`, `font-display text-3xl font-semibold text-foreground`; no painel `bg-card` e, no `h3`, `font-display text-xl font-medium`. `mural-tinta-suave` substitui `text-muted-foreground` no mês (`MuralPainel`), no nome da fila (`MuralFila`) e no "Sem peças" (`MuralBloco`): são os 3 textos direto sobre o fundo do painel. Em `MuralReferencias`, a área vazia troca `bg-muted/50` por `bg-muted` (D41). `MuralQuadro` monta `<MuralAparenciaEstilo>` como IRMÃO do `ConteudoDoQuadro` (dentro da janela do quadro, fora da árvore com `memo`) e guarda o estado `aparenciaAberta: { alvo, colecaoId, subcolecaoId, titulo } | null` e `previa: ValoresAparencia | null`; `onAbrirAparencia` é estável (`useCallback`, como `onAbrirPeca`) e desce por `ConteudoDoQuadro` → `MuralFaixa` → `MuralPainel`.
4. **Cores em par (D35).** `escolherCor`: escolher um fundo com o título nulo põe `corTitulo = tintaPara(fundo)`; escolher uma cor de título com o fundo nulo põe `corFundo = PALETA_FUNDO[0].hex` (Branco); escolher "Padrão" (`hex = null`) em qualquer um dos dois zera OS DOIS. Com as duas escolhidas, mudar uma não mexe na outra. **Fonte e tamanho padrão são NULO, nunca a chave:** clicar em Outfit grava `fonteTitulo = null` e clicar em M grava `tamanhoTitulo = null` (o banco aceita `'outfit'` e `'M'`, mas a tela não os escreve); assim "o rascunho é o padrão" = `aparenciaVazia` = o que a pessoa vê marcado, e não nasce linha que só repete o padrão.
5. **Pincel.** `<button type="button" data-mural-pincel aria-label="Aparência de <nome>: mudar cores e letra" title="Mudar cores e letra">` com o ícone `Paintbrush`, à direita do título, discreto (aparece mais forte no `hover`/`focus-visible`; em tela de toque fica sempre visível). Só existe no DOM quando `!useReadOnly()` E o alvo tem `data-mural-ap` (regra 3): leitor, coleção só em texto e painel "subcoleção não cadastrada" não têm pincel. Clique depois de arrastar o quadro não abre (a guarda do `useVistaQuadro` engole o clique). Com uma janela aberta, `MuralQuadro` põe `data-mural-aparencia-aberta` na janela do quadro e os pincéis ficam apagados (CSS da regra 3).
6. **A janela (D39).** `{aparenciaAberta && <MuralAparenciaDialog … />}` fora do contêiner com `transform`. `<Dialog open modal={false}>` + `DialogContent fixedFooter` estreito (`max-w-sm`), preso à direita em telas largas e embaixo no celular (até 60% da altura), com `onInteractOutside={(e) => e.preventDefault()}` (clicar, arrastar ou dar zoom no quadro não fecha) e `onEscapeKeyDown` → `requestClose`. O Radix não desenha a película quando o Dialog não é modal; se o `DialogContent` do projeto desenhar mesmo assim (o teste "não é modal" acusa), PARAR e avisar o coordenador: `ui/dialog.tsx` não se altera nesta tarefa. Título "Aparência — <nome>" + `UnsavedIndicator`. Corpo, nesta ordem:
   - **Cor de fundo:** botão "Padrão" + os 12 da `PALETA_FUNDO` (cada um `<button aria-pressed aria-label="<nome>">`, pintado por `style={{ backgroundColor: hex }}`) + "Outra cor" (`<input type="color">` e um campo de texto `#rrggbb` validado por `normalizarCor`; valor inválido não entra no rascunho e o campo mostra "Use o formato #rrggbb").
   - **Cor do título:** "Padrão" + os 8 da `PALETA_TITULO` + "Outra cor" (iguais).
   - **Fonte do título:** as 8 de `FONTES_TITULO` (`role="radiogroup"`; cada opção mostra o nome escrito na própria fonte). Fonte nula marca Outfit.
   - **Tamanho do título:** P · M · G · GG (`role="radiogroup"`). Tamanho nulo marca M.
   - **Aviso de contraste** (só quando `contrasteBaixo` devolve valor): `role="status"`, `StatusBadge tone="warning"` + "O título pode ficar difícil de ler sobre este fundo (contraste <razão com 1 casa>:1; o recomendado é <limiar>:1)." Não desabilita o Salvar.
   - Rodapé: **Voltar** (esquerda) · **Voltar ao padrão** (`variant="outline"`; desabilitado quando o rascunho já é o padrão) · **Salvar** (`ml-auto`; desabilitado sem mudança ou salvando).
7. **Prévia e Salvar (D44).** O rascunho começa nos valores salvos (ou `APARENCIA_PADRAO`). Cada mudança chama `onPrevia(rascunho)`: o quadro mostra na hora, só pelo `<style>`. "Voltar ao padrão" = rascunho com os 4 nulos (não grava). Voltar/×/Esc: com mudança passam pelo `requestClose` ("Descartar alterações?"); ao fechar sem salvar, `onPrevia(null)` e o quadro volta ao que estava. Salvar = `salvarAparencia`; como ele só volta depois da releitura, a janela fecha e a prévia sai sem piscar a aparência antiga. `P0409`: a janela fica aberta, mostra o aviso e mantém o rascunho e a prévia; `salvarAparencia` invalida `["mural-dados"]` também no erro de conflito (não espera o Realtime) e `revBase` é sempre lido da `salva` atual, então o 2º Salvar usa o `rev` novo (é o "manter o meu" do padrão de `colaboracao-e-carga.md`, sem tela de merge: são 4 campos e a prévia já mostra a escolha). Outro erro: aviso por `mensagemErro`, rascunho intacto. Com a janela aberta e SEM mudança, aparência nova vinda do servidor refaz o rascunho; COM mudança, o rascunho fica. Se o alvo sai do quadro (filtro, subcoleção apagada), a janela fecha e a prévia é limpa.
8. **Mensagens (`mensagemMural`).** `P0409 conflito_versao: mural_aparencia` → "Outra pessoa mudou esta aparência agora há pouco. Confira no quadro e salve de novo."; `mural_aparencia_invalida: cor_fundo | cor_titulo | cores` → "Cor inválida. Escolha uma cor da paleta ou use o formato #rrggbb."; `…: fonte | tamanho` → "Opção de letra inválida. Atualize a página e tente de novo."; `…: colecao | subcolecao | alvo` → "Esta coleção ou subcoleção não existe mais. Atualize o Mural."; `…: vazia` e `mural_aparencia_duplicada` → "Não foi possível gravar a aparência. Atualize o Mural e tente de novo."

- [ ] **Step 1: Testes que falham** (todos `.test.ts`; os de tela com `// @vitest-environment happy-dom` e `createElement`, molde `tests/unit/mural-peca-sheet-leitor.test.ts`)

```ts
// mural-aparencia-pura.test.ts
it("contraste: preto no branco = 21; a ordem dos argumentos nao importa; cores iguais = 1", () => {
  expect(contraste("#000000", "#ffffff")).toBeCloseTo(21, 1);
  expect(contraste("#ffffff", "#000000")).toBeCloseTo(21, 1);
  expect(contraste("#1c2742", "#1c2742")).toBeCloseTo(1, 5);
});
it("contraste nos limiares: no branco, #767676 passa de 4,5 e #777777 nao; #949494 passa de 3 e #959595 nao", () => {
  expect(contraste("#767676", "#ffffff")).toBeGreaterThan(4.5);   // 4,542
  expect(contraste("#777777", "#ffffff")).toBeLessThan(4.5);      // 4,478
  expect(contraste("#949494", "#ffffff")).toBeGreaterThan(3);     // 3,033
  expect(contraste("#959595", "#ffffff")).toBeLessThan(3);        // 2,995
});
it("limiarContraste: faixa em qualquer tamanho = 3; painel P e M = 4.5; painel G e GG = 3; painel M com Caveat (700, 20 px) = 3", () => {
  const v = (fonteTitulo: FonteTitulo | null, tamanhoTitulo: TamanhoTitulo | null) => ({ corFundo: "#ffffff", corTitulo: "#000000", fonteTitulo, tamanhoTitulo });
  expect(limiarContraste("faixa", v(null, "P"))).toBe(3);
  expect(limiarContraste("painel", v(null, null))).toBe(4.5);
  expect(limiarContraste("painel", v("bebas", "P"))).toBe(4.5);
  expect(limiarContraste("painel", v(null, "G"))).toBe(3);
  expect(limiarContraste("painel", v("caveat", "M"))).toBe(3);
});
it("contrasteBaixo: #777777 no branco avisa no painel M (4,48 < 4,5) e nao avisa na faixa M; #959595 avisa na faixa; sem cores = null", () => {
  expect(contrasteBaixo("painel", { corFundo: "#ffffff", corTitulo: "#777777", fonteTitulo: null, tamanhoTitulo: null })).toEqual({ razao: expect.closeTo(4.478, 2), limiar: 4.5 });
  expect(contrasteBaixo("faixa", { corFundo: "#ffffff", corTitulo: "#777777", fonteTitulo: null, tamanhoTitulo: null })).toBeNull();
  expect(contrasteBaixo("faixa", { corFundo: "#ffffff", corTitulo: "#959595", fonteTitulo: null, tamanhoTitulo: null })).not.toBeNull();
  expect(contrasteBaixo("painel", APARENCIA_PADRAO)).toBeNull();
});
it("tintaPara: fundo escuro pede tinta clara e fundo claro pede tinta escura", () => {
  expect(tintaPara("#1c2742")).toBe(TINTA_CLARA);
  expect(tintaPara("#f5efe6")).toBe(TINTA_ESCURA);
});
it("normalizarCor: ' #AABBCC ' vira '#aabbcc'; '#abc', 'red', 'rgb(0,0,0)', '#12345g', '#11223344' e '' viram null", …);
it("escolherCor mantem o par: fundo com titulo nulo poe a tinta de maior contraste; titulo com fundo nulo poe o Branco; Padrao em um zera os dois; com os dois escolhidos, mudar um nao mexe no outro", () => {
  expect(escolherCor(APARENCIA_PADRAO, "corFundo", "#1c2742")).toMatchObject({ corFundo: "#1c2742", corTitulo: "#ffffff" });
  expect(escolherCor(APARENCIA_PADRAO, "corTitulo", "#6b1f33")).toMatchObject({ corFundo: "#ffffff", corTitulo: "#6b1f33" });
  expect(escolherCor({ ...APARENCIA_PADRAO, corFundo: "#1c2742", corTitulo: "#ffffff" }, "corTitulo", null)).toMatchObject({ corFundo: null, corTitulo: null });
});
it("cssDaAparencia: faixa completa sai com as 5 variaveis da faixa e o seletor do alvo", () => {
  const css = cssDaAparencia([{ alvo: "faixa", colecaoId: COL, subcolecaoId: null, corFundo: "#1c2742", corTitulo: "#ffffff", fonteTitulo: "playfair", tamanhoTitulo: "G" }]);
  expect(css).toBe(`[data-mural-ap="faixa:${COL}"]{--mural-faixa-fundo:#1c2742;--mural-faixa-titulo-cor:#ffffff;--mural-faixa-titulo-fonte:"Playfair Display", Georgia, serif;--mural-faixa-titulo-peso:600;--mural-faixa-titulo-tam:2.5rem}`);
});
it("cssDaAparencia: painel com fundo leva a tinta derivada; so a fonte = so a variavel da fonte (e o peso, se a fonte tem); Outfit nao escreve peso", …);
it("cssDaAparencia: o painel Sem subcolecao (painel:<col>:) e a faixa (faixa:<col>) da mesma colecao tem regras separadas", …);
it("cssDaAparencia descarta o que nao e valido: cor '#fff;} body{display:none', fonte 'arial', tamanho 'XL' e id que nao e uuid nao aparecem no texto; o resultado nunca tem '<'", …);
it("cssDaAparencia com previa: troca a regra do mesmo alvo, acrescenta a de alvo sem linha, e previa toda nula TIRA a regra", …);
it("aparenciaVazia e aparenciaMudou", …);
it("as chaves de FONTES_TITULO e de TAMANHOS_TITULO sao as mesmas dos CHECKs de mural_aparencia na migration 950000", () => {
  // lê supabase/migrations/20261231950000_mural_adesivos_referencias.sql e extrai as listas de `fonte_titulo in (...)` e `tamanho_titulo in (...)`
});
it("a paleta: 12 fundos e 8 cores de titulo, todas #rrggbb minusculas e sem repeticao; cada cor de titulo tem contraste >= 4,5 com pelo menos um fundo", …);

// mural-aparencia-fontes.test.ts (lê src/styles.css e public/fonts/mural com node:fs e node:crypto)
it("styles.css declara os 6 @font-face com a familia, o peso e o arquivo da tabela do plano, todos com font-display: swap", …);
it("nenhum dos 6 aponta para fora do site: o src e sempre url(\"/fonts/mural/...\") (nada de http, fonts.googleapis nem fonts.gstatic)", …);
it("os 6 arquivos existem em public/fonts/mural e o sha256 de cada um e o do plano; LICENCAS.txt existe e cita a OFL", …);
it("toda fonte de FONTES_TITULO fora do grupo sistema tem @font-face com o mesmo nome de familia e o mesmo peso", …);

// mural-consulta.test.ts e mural-dados-hook.test.ts (acréscimos)
it("buscarMural le mural_aparencia so das colecoes cadastradas do filtro; erro na leitura SOBE", …);
it("useMuralDados devolve aparencias; releitura em que SO a aparencia mudou mantem a mesma referencia de faixas", …);

// mural-quadro-render.test.ts (acréscimos)
it("faixa e painel cadastrados levam data-mural-ap; colecao so em texto e painel nao cadastrado NAO levam", …);
it("o quadro tem UM <style data-mural-aparencia> fora do conteudo com memo, com a regra de cada aparencia lida", …);
it("sem aparencia gravada o <style> fica vazio e a faixa e o painel usam as classes mural-faixa-fundo / mural-painel-fundo / mural-*-titulo", …);
it("trocar a aparencia (dado novo) e trocar a previa NAO re-renderizam nenhuma peca", async () => {
  // contador de render num mock de MuralPeca (molde: o teste "uma leitura em andamento … NÃO re-renderiza" deste arquivo); muda `aparencias` e depois a prévia → contador igual
});

// mural-aparencia-tela.test.ts
it("editor: pincel no titulo da faixa e de cada painel cadastrado, e no painel Sem subcolecao de colecao cadastrada", …);
it("leitor: nenhum [data-mural-pincel] no quadro", …);
it("colecao so em texto e painel subcolecao nao cadastrada nao tem pincel, nem para o editor", …);
it("clicar no pincel abre a janela com o nome do alvo e os valores salvos marcados (fonte nula marca Outfit, tamanho nulo marca M)", …);
it("a janela nao e modal: nao ha pelicula e clicar fora nao fecha", …);
it("escolher fundo, cor do titulo, fonte e tamanho muda o <style> do quadro na hora e NAO chama nenhuma RPC", …);
it("cor livre: o input de cor e o campo #rrggbb entram no rascunho; texto invalido nao entra e mostra o formato", …);
it("aviso de contraste aparece com titulo #777777 em fundo #ffffff no painel, traz os dois numeros e NAO desabilita o Salvar", …);
it("Salvar chama mural_salvar_aparencia com o alvo, os 4 valores e o rev_base, espera a releitura e fecha", async () => {
  // expect(rpc).toHaveBeenCalledWith("mural_salvar_aparencia", { _colecao_id: "col-1", _subcolecao_id: "sub-a", _alvo: "painel", _cor_fundo: "#1c2742", _cor_titulo: "#ffffff", _fonte_titulo: "playfair", _tamanho_titulo: "G", _rev_base: 3 });
});
it("Voltar ao padrao so zera o rascunho (previa sem regra, 0 chamadas); o Salvar chama mural_limpar_aparencia com o rev_base", …);
it("Voltar ao padrao fica desabilitado quando o rascunho ja e o padrao; Salvar comeca desabilitado", …);
it("clicar em Outfit e em M grava nulo: sem linha salva, escolher Outfit e M nao habilita o Salvar; com fonte playfair salva, escolher Outfit manda _fonte_titulo null", …);
it("fechar com mudanca pede Descartar alteracoes?; confirmar tira a previa e o quadro volta ao que estava; sem mudanca fecha direto", …);
it("P0409: a janela fica aberta, mostra o aviso, mantem o rascunho e a previa; o 2o Salvar usa o rev novo", …);
it("com a janela aberta o quadro leva data-mural-aparencia-aberta; fechou, o atributo sai", …);
it("o alvo sai do quadro com a janela aberta: a janela fecha e a previa e limpa", …);

// mural-erro-mensagem.test.ts e realtime-invalidation-map.test.ts (acréscimos)
it("mensagens da aparencia: conflito, cor invalida, letra invalida, alvo que nao existe mais", …);
it("Mural: mural_aparencia refaz o quadro (mural-dados)", …);
```

- [ ] **Step 2:** rodar, um a um, os 3 arquivos novos e os 5 com acréscimo → os casos novos FALHAM.
- [ ] **Step 3:** baixar os 6 pacotes para o scratchpad, copiar os 6 `.woff2` e escrever `LICENCAS.txt`; conferir o sha256 de cada um com a tabela da regra 1 (`shasum -a 256 public/fonts/mural/*.woff2`). Arquivo que não bate = parar e avisar o coordenador (não trocar o hash do plano por conta própria).
- [ ] **Step 4:** implementar na ordem: `aparencia-paleta.ts` + a linha em `EXCECAO_DADO_REAL` → `tipos.ts` → `aparencia.ts` → `styles.css` (`@font-face` e classes) → `consulta.ts`/`useMuralDados.ts` → `useMuralAcoes.ts` → `MuralAparenciaEstilo` → `MuralPincel` + `MuralFaixa`/`MuralPainel`/`MuralBloco`/`MuralFila`/`MuralQuadro` → `MuralAparenciaDialog` → `erro-mensagem.ts` e `realtime-invalidation-map.ts`.
- [ ] **Step 5:** rodar tudo do Step 2 → PASSA; rodar `mural-fotos.test.ts`, `mural-peca-sheet-leitor.test.ts`, `mural-referencias-dialog.test.ts`, `mural-adesivos-tela.test.ts`, `ui-padroes-antidrift.test.ts`, `foto-hierarquia-antidrift.test.ts` → PASSAM.
- [ ] **Step 6:** `npm run build`; medir o Worker como o kit mede (`cd dist/server && find . \( -name '*.js' -o -name '*.mjs' \) -print0 | sort -z | xargs -0 cat | gzip -c | wc -c`, dividido por 1024) antes e depois desta tarefa e anotar os dois números no relatório: a diferença esperada é de poucos KiB (código da janela) e **nenhum byte das fontes** (conferir que `dist/server` não tem `.woff2` e que `dist/client/fonts/mural/` tem os 6).
- [ ] **Step 7 (conferência na cópia, coordenador):** na prévia 5190, como editor: (a) sem aparência gravada, o quadro está igual ao de antes desta tarefa (faixa, painel, títulos, mês, nome da fila); (b) abrir o pincel de uma faixa e de um painel, mexer no seletor de cor com ~300 peças na tela e conferir que não engasga; (c) fundo Navy, Preto e Terracota (o meio-tom, onde a tinta a 70% fica mais fraca) no painel: mês, nome da fila, "Sem peças", cabeçalho do lançamento, títulos Novidades/Repetições e a área vazia das referências continuam legíveis, e anotar qualquer outro texto que tenha ficado ilegível (vira correção antes do portão); (d) na aba Rede do navegador, com um Mural sem fonte escolhida nenhum `.woff2` de `/fonts/mural/` é pedido, e nenhuma das 6 vem de outro endereço; (e) tema escuro: a aparência gravada fica igual nos dois temas; (f) mover e dar zoom no quadro com a janela aberta; (g) duas abas: salvar numa muda a outra sem recarregar, e "Voltar ao padrão" + Salvar numa também devolve o padrão na outra; (h) como leitor: nenhum pincel.
- [ ] **Step 8: Commit** `feat(mural): aparencia das colecoes e subcolecoes (cores e letra do titulo)`.

### Task 13: Presença ao vivo (seta + nome), reutilizável

**Files:**
- Create: `src/lib/mural/cursor.ts`, `src/hooks/useCursoresAoVivo.ts`, `src/components/shared/CursoresAoVivo.tsx`
- Modify: `src/components/mural/MuralQuadro.tsx`
- Test: `tests/unit/mural-cursor.test.ts`, `tests/unit/cursores-ao-vivo-render.test.ts`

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

> **Revisada em 21/dez (pedidos do dono na prévia).** (1) A Parte 3 é construída **logo depois da Task 8 e antes das Tasks 9–13** (D33, D34): nada aqui usa adesivo, vaga na tela, foto subida, presença nem a migration `950000`. (2) **Arrastar a peça** para outro bloco de lançamento abre o pedido de troca (Task 15B; D29–D32). Ordem dentro da parte: 14 → 15 → 15B → 16 → portão na 5190 (Task 16, Steps 6–7).

Leitura obrigatória da tarefa de banco: `docs/regras/seguranca.md`, `auditoria.md`, `modulos-e-papeis.md`, `deploys-e-volta.md`, `otb-plan-tecido.md`, `grade-e1-plano-x-card.md`, `lacrado.md`, `kanban.md`, `integracao-api.md`, `produto-acabado-importado.md`. Das tarefas de tela: `ui-edicao.md`, `colaboracao-e-carga.md`.

### Task 14: Banco dos pedidos de troca (`20261231960000_mural_pedidos_troca`)

**Files:**
- Create: `supabase/migrations/20261231960000_mural_pedidos_troca.sql` + `_down` + `_down_drop` em `supabase/rollback/`, `tests/integration/mural-troca.test.ts`, `tests/integration/mural-troca-corrida.test.ts`
- Não modificar: `tests/integration/mural-helpers.ts`, `tests/integration/db.ts`, `tests/integration/mod-antidrift.test.ts` (são da Task 8 e já servem: ver "Consumes"). Se faltar algo neles, PARE e avise o coordenador.

**Interfaces:**
- Consumes (Task 8, já no disco): `MURAL_ARQ` já tem o id `960000` (com os 3 caminhos desta tarefa) e a sentinela `public.mural_pedir_troca(uuid,uuid,uuid,text,text)`. **`aplicaMural(c, ate = "960000")` aplica, em ordem, só as migrations cujo arquivo EXISTE no disco** (ausente = pula; já viva = pula): com a `950000` ainda sem arquivo, `aplicaMural(c)` deixa vivas a `940000` e a `960000`, que é o estado desta parte. `voltaMuralSePreciso` idem, em LIFO. `chama(c, user, sql, params, manter?)`, `erro(r)`, `sucesso(r)`, `semeiaMural(c)` (coleção `poder_venda` com `subA`/`subB`, lançamentos `1`/`2` com datas, 1 card interno v1, `editor`, `leitor`, `outraLoja`, `colecaoOrc`). **A cena extra desta tarefa (card comprado com o produto espelho, linha em `integracao_produtos`, usuário que só tem a seção de aprovar, 2º editor) é semeada DENTRO de `mural-troca.test.ts`**, sem mudar a assinatura de `semeiaMural`. `_mural_data_lancamento(_colecao_id, _subcolecao_id, _semana)` vem da `940000`.
- **Independência da `950000` (D34):** a `960000` exige só a `940000` viva; não cita `mural_adesivos`, `mural_referencias` nem `mural_referencias_arranjo`, e a guarda dela não exige nem recusa a `950000`. No kit a ida continua `940000 → 950000 → 960000`; na cópia local a ordem real será `940000 → 960000 → 950000`.

**Produces:**
- `mural_pedidos_troca(id, tenant_id, modelo_id uuid not null references modelos on delete cascade, de_colecao_id uuid, de_colecao_nome text, de_subcolecao_id uuid references colecao_subcolecoes on delete set null, de_subcolecao_nome text, de_semana text, para_colecao_id uuid references colecoes on delete set null, para_colecao_nome text, para_subcolecao_id uuid references colecao_subcolecoes on delete set null, para_subcolecao_nome text, para_semana text, motivo text, status text not null default 'pendente' check (status in ('pendente','aprovado','recusado','cancelado')), pedido_por uuid, pedido_por_nome text, pedido_em timestamptz not null default now(), decidido_por uuid, decidido_por_nome text, decidido_em timestamptz, motivo_decisao text)` + índices planos em `modelo_id` e `(tenant_id, status)`. **Sem** gatilho `fn_audit` (as 3 ações gravam por `_audit_acao`, com `_registro_id = modelo_id`, para aparecer no histórico do card).
- Gatilho `trg_mural_pedido_unico` (BEFORE INSERT): já existe pendente do mesmo `modelo_id` = `P0001 mural_troca_pendente_existe`.
- `mural_pedir_troca(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text) returns uuid` — página `criacao_planejamento`. `_core`: `SELECT … FROM modelos WHERE id = … AND tenant_id = … FOR UPDATE` (`P0002 nao_encontrado: modelo`); recusas `P0001`: `mural_troca_lacrado`, `mural_troca_lancado`, `mural_troca_integracao` (`integracao_produtos.estado IN ('integravel','integrado')`), `mural_troca_destino_invalido` (coleção de outra loja, subcoleção que não é da coleção, `_para_semana` vazia), `mural_troca_destino_igual` (mesma coleção, mesma subcoleção e mesma semana do card). **O motivo é opcional** (`nullif(btrim(_motivo), '')`, no máximo 500 caracteres: `left(…, 500)`). Grava o "de" do card (`de_colecao_id` e `de_colecao_nome` = `modelos.colecao_id` e o rótulo da coleção do card, que pode existir só em texto; `de_subcolecao_id` = a subcoleção da coleção com o nome do card, se existir) e os nomes do destino (`para_colecao_nome`, `para_subcolecao_nome`). **Os nomes de coleção são retrato do momento do pedido, só para a tela mostrar "de → para"** (`de_colecao_id` não tem FK e coleção só em texto não tem id: não dá para embedar); nenhuma regra compara por eles; `_audit_acao('editou', 'Mural', 'mural_pedidos_troca', modelo, …, 'Pedido de troca de lancamento', {de, para, motivo})`.
- `mural_cancelar_troca(_pedido_id uuid) returns void` — página `criacao_planejamento`; pedido inexistente ou de outra loja = `P0002 nao_encontrado: mural_pedido`; só quem pediu ou admin (`42501 mural_sem_permissao_autor`); só pendente (`P0001 mural_troca_ja_decidida`); `_audit_acao('editou', …, 'Pedido de troca de lancamento cancelado', …)`.
- `mural_decidir_troca(_pedido_id uuid, _aprovar boolean, _motivo text) returns jsonb` (`{status, aviso}`) — portão `_seg_exige_pagina('criacao_planejamento:aprovar_troca_lancamento')` (não exige editar a página; quem pediu pode decidir o próprio). `_core`, nesta ordem (D13): lê `modelo_id` do pedido sem trava (`P0002 nao_encontrado: mural_pedido`) → `modelos FOR UPDATE` → pedido `FOR UPDATE`; não pendente = `mural_troca_ja_decidida`; recusar sem motivo = `mural_troca_motivo_obrigatorio`. Ao aprovar: confere de novo lacre, lançado e Integração (mesmos códigos); confere que o card ainda está no "de" (`mural_troca_card_mudou`); confere que o destino ainda existe (`para_colecao_id` não nulo; se o pedido tinha subcoleção, `para_subcolecao_id` não nulo) senão `mural_troca_destino_invalido`; **grava o pedido como `aprovado` ANTES** de mexer no card; depois `UPDATE modelos SET colecao_id, colecao = <nome da coleção>, subcolecao = <nome ATUAL da subcoleção de destino ou NULL>, semana, data_lancamento = coalesce(_mural_data_lancamento(…), data_lancamento), mes_id = coalesce(mes_id, <da coleção>), ano_id = coalesce(ano_id, <da coleção>)`; `aviso = 'sem_data_no_destino'` quando o destino não tem data. Card `revenda`/`importado`: no mesmo passo, `UPDATE` do produto espelho (`produtos_acabados`/`produtos_importados` por `modelo_id`) com `colecao_id`, `subcolecao`, `semana` do destino (D19); se um gatilho do produto recusar, a aprovação inteira é desfeita e a recusa sobe. `_audit_acao('editou', 'Mural', 'mural_pedidos_troca', modelo, …, 'Troca de lancamento aprovada' | '… recusada', {de, para, pedido_por_nome, decidido_por_nome, mesma_pessoa})`.
- Gatilho `trg_mural_pedido_velho` em `modelos` (AFTER UPDATE OF `colecao_id, subcolecao, semana`): para cada pedido **pendente** do card, se o card continua no "de" (mesma coleção, mesma semana e `subcolecao` = nome atual de `de_subcolecao_id`, ou o texto guardado quando não há id) só atualiza `de_subcolecao_nome`; senão marca `cancelado` com `motivo_decisao = 'o card mudou por outro caminho'` e grava `_audit_acao`. Função DEFINER, EXECUTE revogado dos 3.
- Publicação do Realtime: `mural_pedidos_troca`.

- [ ] **Step 1: Testes que falham** (`mural-troca.test.ts`, `withTx` + `aplicaMural(c)`)

```ts
it("a 960000 nao depende da 950000: o SQL da ida e dos 2 inversos nao cita mural_adesivos nem mural_referencias", () => {
  // lê os 3 arquivos de MURAL_ARQ["960000"] do disco: expect(texto).not.toMatch(/mural_adesivos|mural_referencias/)
});
it("aplica so com a 940000 viva (sem a 950000): mural_pedir_troca responde e a volta em LIFO funciona", async () => {
  // aplicaMural(c, "940000"); aplicarArquivo(c, MURAL_ARQ["960000"].mig); expect(await muralViva(c, "960000")).toBe(true);
  // se muralViva(c, "950000") era false antes, continua false; voltaMuralSePreciso(c) → as duas ficam neutras
});
it("pedir: editor passa; leitor = 42501 sem_permissao_pagina; modulo desligado recusa; outra loja nao ve", …);
it("pedir recusa card lacrado, lancado e na Integracao (integravel e integrado)", …);  // 4 casos, 3 códigos
it("pedir recusa destino igual a origem e destino invalido", …);
it("pedir grava de_colecao_nome e para_colecao_nome (card de colecao so em texto: de_colecao_id NULL e o rotulo no nome)", …);
it("pedir sem motivo grava motivo NULL; motivo com 600 letras e cortado em 500", …);
it("1 pendente por card: o 2o pedido = mural_troca_pendente_existe; depois de decidido, pode pedir de novo", …);
it("cancelar: quem pediu e admin passam; outro editor = mural_sem_permissao_autor", …);
it("cancelar e decidir pedido que nao existe (ou de outra loja) = P0002 nao_encontrado: mural_pedido", …);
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
- [ ] **Step 3:** escrever a migration (guarda: exige a `940000` viva por causa de `_mural_data_lancamento`, e **só ela**; `CREATE TRIGGER` em `modelos` = `SHARE ROW EXCLUSIVE`, horário calmo, `lock_timeout`) e os inversos (`_down`: as 2 funções de gatilho viram passa-direto e as 3 RPCs ficam neutras com o texto `mural_desativado`, como os wrappers da `940000`; `_down_drop`: gatilhos e tabela).
- [ ] **Step 4:** rodar → PASSA; rodar `mod-antidrift.test.ts`, `mod-5-rev.test.ts`, `seg-s1.test.ts`, `seg-s5.test.ts`, `lacrado-rpcs.test.ts` com `MURAL_TXN=1` (um arquivo por vez) → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): pedidos de troca de lancamento com aprovacao`. (O coordenador aplica a `960000` na cópia depois da revisão do banco, com a `940000` já lá; então roda o teste de corrida.)

### Task 15: Permissão nova + pedir troca no painel da peça

**Files:**
- Create: `src/lib/mural/troca.ts`, `src/hooks/useMuralAcoes.ts`, `src/components/mural/mural-troca-contexto.ts`, `src/components/mural/MuralTrocaArea.tsx`
- Modify: `src/lib/permissions-catalog.ts:189` (nova seção depois de `fechar_lacrado`), `src/lib/mural/tipos.ts` (`CHAVE_APROVAR_TROCA`), `src/lib/mural/consulta.ts` (lê `mural_pedidos_troca` pendentes), `src/hooks/useMuralDados.ts`, `src/components/mural/{MuralPage,MuralFila}.tsx`, `src/lib/erro-mensagem.ts` (`mensagemMural` + `TEXTOS_NAO_ENCONTRADO`), `src/lib/realtime-invalidation-map.ts` (`mural_pedidos_troca` → `"mural-dados"`) + a lista esperada de `tests/unit/realtime-invalidation-map.test.ts`, `tests/unit/mural-consulta.test.ts` e `tests/unit/mural-dados-hook.test.ts` (o cliente de mentira passa a responder `mural_pedidos_troca`; acrescentar 1 caso em cada: pendentes lidos e devolvidos por `modelo_id`)
- Test: `tests/unit/mural-troca.test.ts` (puro), `tests/unit/mural-troca-tela.test.ts`, `tests/unit/mural-erro-mensagem.test.ts`

**Pré-requisito (coordenador): a `940000` e a `960000` já aplicadas na cópia local ANTES de esta tarefa começar.** A prévia 5190 roda desta pasta, ao vivo: no instante em que `consulta.ts` passar a ler `mural_pedidos_troca`, o quadro do dono cai em erro de carga se a tabela não existir.

**Interfaces:**
- Consumes: RPCs da Task 14; `MuralPecaSheet` já aceita `rodape?: ReactNode` (dentro de `fieldset disabled` para o leitor) e `MuralPeca` já aceita `pendente?: boolean` (borda vermelha + `aria-label`); `useReadOnly()`; `useAuth()` (`user`, `isTenantAdmin`, `isSuperAdmin`).
- **Nascem AQUI (antes ficavam na Task 10, que agora vem depois e só acrescenta):** `src/hooks/useMuralAcoes.ts`, `mensagemMural` e `tests/unit/mural-erro-mensagem.test.ts`.
- Produces:

```ts
// src/lib/mural/tipos.ts
export const CHAVE_APROVAR_TROCA = "criacao_planejamento:aprovar_troca_lancamento";
// permissions-catalog.ts: { key: CHAVE (literal), label: "Aprovar troca de lançamento", hint: "Editor aprova ou recusa os pedidos de troca feitos no Mural." }

// src/lib/mural/troca.ts (puro)
export type PedidoTroca = { id: string; modeloId: string; de: { colecao: string | null; subcolecao: string | null; semana: string | null };
  para: { colecaoId: string | null; colecao: string | null; subcolecaoId: string | null; subcolecao: string | null; semana: string | null };
  motivo: string | null; status: "pendente" | "aprovado" | "recusado" | "cancelado"; pedidoPor: string | null; pedidoPorNome: string | null; pedidoEm: string;
  decididoPorNome: string | null; decididoEm: string | null; motivoDecisao: string | null };
export type DestinoTroca = { blocoChave: string; colecaoId: string; colecao: string; subcolecaoId: string | null; subcolecao: string | null;
  semana: string; titulo: string; data: string | null };          // um bloco de lançamento que pode receber peça
export type Pega = "livre" | "lacrada" | "lancada" | "pendente";  // a peça pode sair do lugar? (vale para o formulário e para o arrasto da Task 15B)
export function pegaDaPeca(card: Pick<MuralCard, "lacrado" | "lancado">, pendente: boolean): Pega;   // precedência: lancada › lacrada › pendente › livre
export const AVISO_PEGA: Record<Exclude<Pega, "livre">, string>;
export function destinosDeTroca(faixas: readonly FaixaMural[]): Map<string /*bloco.chave*/, DestinoTroca>;
export function mesmoLugar(card: Pick<MuralCard, "colecaoChave" | "subcolecao" | "semana">, d: DestinoTroca): boolean;
export function pedidoDaLinha(linha: Record<string, unknown>): PedidoTroca;   // linha de `mural_pedidos_troca` → PedidoTroca; os nomes vêm das colunas `de_colecao_nome`, `de_subcolecao_nome`, `para_colecao_nome`, `para_subcolecao_nome` (sem embed)

// src/components/mural/mural-troca-contexto.ts
export type MuralTroca = { pendentes: ReadonlySet<string>; podePedir: boolean };
export const MuralTrocaContext = createContext<MuralTroca>({ pendentes: new Set(), podePedir: false });

// src/hooks/useMuralDados.ts: MuralDados ganha
pedidosPendentes: Record<string /*modelo_id*/, PedidoTroca>;   // fora de EntradaMural; {} enquanto não carregou

// src/hooks/useMuralAcoes.ts
export function useMuralAcoes(): {
  pedirTroca: UseMutationResult<string, unknown, { modeloId: string; colecaoId: string; subcolecaoId: string | null; semana: string; motivo: string }>;
  cancelarTroca: UseMutationResult<void, unknown, { pedidoId: string }>;
  decidirTroca: UseMutationResult<{ status: string; aviso: string | null }, unknown, { pedidoId: string; aprovar: boolean; motivo: string }>;
};   // todas invalidam ["mural-dados"] e ["mural-pedidos"]; o erro NÃO vira toast aqui (quem chama usa `mensagemErro`)

// src/lib/erro-mensagem.ts
export function mensagemMural(code: string, msg: string): string | null;   // chamada de dentro de `mensagemErro`; código que não é do Mural = null
```

Textos fixos: `AVISO_PEGA.lancada` = "Peça já lançada: não dá para trocar de lançamento."; `.lacrada` = "Peça lacrada: reabra o lacrado antes de pedir a troca de lançamento."; `.pendente` = "Esta peça já tem um pedido de troca esperando aprovação.".

`destinosDeTroca` (D31): entra o bloco `tipo === "normal"` (tem `semana`) de faixa com `colecaoId` (D7), em painel `cadastrada` (`subcolecaoId` e `subcolecao` = id e nome do painel) ou `sem_subcolecao` (os dois `null`). **Ficam fora:** faixa só em texto, painel `nao_cadastrada` (tem `subcolecaoId` nulo igual ao "Sem subcoleção" e mandaria a peça para lá calada), blocos `sem_lancamento` e `fora_da_lista`. A chave do bloco nunca é lida como texto: o mapa é a única ponte chave → destino.

Comportamento: desenho 5.3/6.4 e a área "Mover para outro lançamento" do mockup (textos de lá). O plano fixa:
- `consulta.ts`: `buscarMural` lê também `mural_pedidos_troca` com `status = 'pendente'` (todas da loja, por `buscarTodas`, erro SOBE). `useMuralDados` devolve `pedidosPendentes`.
- `MuralPage` (`AbaQuadro`): `MuralTrocaContext.Provider` em volta do `MuralQuadro`, com `value` em `useMemo` (`pendentes` = ids de `pedidosPendentes`; `podePedir = !useReadOnly()`). `MuralFila` lê o contexto e passa `pendente={pendentes.has(card.id)}` à peça (contexto, e não prop pela árvore: o quadro é `memo`).
- `MuralTrocaArea` (props `{ card: MuralCard; pedido: PedidoTroca | null; destinos: ReadonlyMap<string, DestinoTroca> }`; vai no `rodape` do `MuralPecaSheet`). As opções do formulário saem SÓ de `destinos` = `destinosDeTroca(dados.faixas)` (as coleções que estão no quadro; sem filtro marcado são todas; para mandar a uma coleção fora do filtro, a pessoa a marca no filtro): `pegaDaPeca` ≠ `livre` → mostra `AVISO_PEGA[…]` e não o formulário; com pedido pendente mostra também de → para, quem pediu e quando, e "Cancelar pedido" só para quem pediu (`pedidoPor === user.id`) ou admin. `livre` → formulário: coleção (só cadastradas), subcoleção, lançamento (com nome e data) e motivo (opcional, `maxLength={500}`); "Pedir troca" desabilitado sem lançamento ou com destino igual ao lugar atual. Sucesso: toast "Pedido de troca enviado para aprovação." Leitor não vê a área (o `fieldset` do Sheet já a trava; aqui ela nem é montada: `podePedir` falso → `rodape` indefinido).
- A Integração a tela não lê (D17): a recusa do servidor aparece no toast.

- [ ] **Step 1: Testes que falham**

```ts
// mural-troca.test.ts (puro)
it("pegaDaPeca: lancada vence lacrada, que vence pendente", () => {
  expect(pegaDaPeca({ lacrado: true, lancado: true }, true)).toBe("lancada");
  expect(pegaDaPeca({ lacrado: true, lancado: false }, true)).toBe("lacrada");
  expect(pegaDaPeca({ lacrado: false, lancado: false }, true)).toBe("pendente");
  expect(pegaDaPeca({ lacrado: false, lancado: false }, false)).toBe("livre");
});
it("destinosDeTroca: so bloco normal de colecao cadastrada, em painel cadastrado ou Sem subcolecao", () => {
  // faixas de mentira: [cadastrada: painel A (blocos normal '1', fora_da_lista '9', sem_lancamento), painel Sem subcoleção (normal '1'), painel nao_cadastrada (normal '1')], [faixa txt: (normal '1')]
  // expect([...mapa.keys()]).toEqual([chave de A/1, chave de SemSub/1]);
  // expect(mapa.get(chave de A/1)).toMatchObject({ colecaoId: "c1", subcolecaoId: "sA", subcolecao: "A", semana: "1" });
  // expect(mapa.get(chave de SemSub/1)).toMatchObject({ subcolecaoId: null, subcolecao: null });
});
it("as chaves de bloco de um quadro montado por organizarMural nao se repetem entre faixas e paineis", …);   // trava (hoje já é assim: `<chave do painel>:lanc:<semana>`): 2 coleções com a mesma subcoleção "A" e o lançamento "1"
it("mesmoLugar compara colecao, nome da subcolecao e lancamento", …);
// mural-troca-tela.test.ts (happy-dom, createElement; molde tests/unit/mural-peca-sheet-leitor.test.ts)
it("a secao nova esta no catalogo e em ALL_PAGE_KEYS", …);
it("peca com pedido pendente tem borda vermelha (classe border-destructive) e o aria-label diz pendente", …);
it("lacrada, lancada e pendente mostram o aviso e nao o formulario", …);
it("pedir chama mural_pedir_troca com _para_colecao_id, _para_subcolecao_id, _para_semana e _motivo; motivo vazio passa", …);
it("destino igual ao lugar atual: Pedir troca desabilitado", …);
it("so quem pediu ou admin ve Cancelar pedido", …);
it("leitor: o painel da peca nao tem a area de troca", …);
it("a leitura dos pedidos falha: o quadro mostra o erro com Tentar de novo (nunca sem as bordas, calado)", …);
// mural-erro-mensagem.test.ts
it("traduz os codigos de troca do Mural", () => {
  expect(mensagemMural("P0001", "mural_troca_integracao")).toBe("Esta peça já foi enviada à Integração. Desfaça o envio antes de pedir a troca.");
  expect(mensagemMural("P0001", "mural_troca_pendente_existe")).toBe("Esta peça já tem um pedido de troca esperando aprovação.");
  expect(mensagemMural("P0001", "mural_troca_card_mudou")).toBe("O card mudou desde o pedido. Peça a troca de novo.");
  expect(mensagemMural("P0001", "mural_troca_destino_invalido")).toBe("O lançamento de destino não existe mais. Peça a troca de novo.");
  expect(mensagemMural("P0001", "mural_troca_lacrado")).toBe(AVISO_PEGA.lacrada);
  expect(mensagemMural("P0001", "mural_troca_lancado")).toBe(AVISO_PEGA.lancada);
  expect(mensagemMural("42501", "mural_sem_permissao_autor")).toBe("Só quem criou (ou um administrador) pode fazer isso.");
  expect(mensagemMural("P0001", "outro_erro")).toBeNull();
});
it("mensagemErro usa mensagemMural e o P0002 do pedido tem texto", …);   // nao_encontrado: mural_pedido → "Este pedido de troca não existe mais. Atualize o Mural."
```

- [ ] **Step 2:** rodar os 3 arquivos → FALHAM.
- [ ] **Step 3:** implementar. Todos os códigos `mural_troca_*` da Task 14 ganham texto em `mensagemMural` (os que o teste não fixa: `mural_troca_destino_igual` = "A peça já está nesse lançamento."; `mural_troca_ja_decidida` = "Este pedido já foi decidido ou cancelado. Atualize o Mural."; `mural_troca_motivo_obrigatorio` = "Escreva o motivo da recusa."); `TEXTOS_NAO_ENCONTRADO.mural_pedido`.
- [ ] **Step 4:** rodar → PASSAM; rodar `tests/unit/perfil-pagina.test.ts`, `tests/unit/lacrado.test.ts`, `tests/unit/mural-peca-sheet-leitor.test.ts`, `tests/unit/mural-dados-hook.test.ts`, `tests/unit/mural-consulta.test.ts`, `tests/unit/mural-quadro-render.test.ts` e `tests/unit/realtime-invalidation-map.test.ts` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): pedido de troca de lancamento na peca`. ⚠️ A partir deste commit o quadro lê `mural_pedidos_troca`: sem a `960000` na cópia a prévia mostra o erro de carga (certo: banco antes do site).

### Task 15B: Arrastar a peça para pedir a troca

> Pedido do dono na prévia (21/dez): "ainda não dá para arrastar um card para outro lugar, fica movendo a tela toda". Desenho § 2 (linha "Ajuste do dono na prévia"). Decisões D29–D32.

**Files:**
- Create: `src/lib/mural/arrasto.ts`, `src/components/mural/MuralTrocaDialog.tsx`
- Modify: `src/hooks/useVistaQuadro.ts`, `src/components/mural/{MuralQuadro,MuralPeca,MuralFila,MuralBloco,MuralPage}.tsx`
- Test: `tests/unit/mural-arrasto.test.ts` (puro, relógio falso), `tests/unit/mural-arrasto-quadro.test.ts` (happy-dom; molde: o bloco de ponteiros de `tests/unit/mural-vista.test.ts`, função `ponteiro(el, tipo, x, y, init)`)

**Interfaces:**
- Consumes (Task 15): `Pega`, `pegaDaPeca`, `AVISO_PEGA`, `DestinoTroca`, `destinosDeTroca`, `mesmoLugar`, `MuralTrocaContext`, `useMuralAcoes().pedirTroca`. Da Parte 1: `ZOOM_MIN_FOTOS` (0,35), `LIMIAR_ARRASTO` (5 px, mouse) e `LIMIAR_ARRASTO_TOQUE` (10 px) do `useVistaQuadro`, `data-mural-peca`, `data-mural-bloco`.
- Produces:

```ts
// src/lib/mural/arrasto.ts (puro: sem DOM, sem React; o relógio é injetado)
export const SEGURAR_TOQUE_MS = 300;                 // no toque, segurar parado este tempo pega a peça
export const ZOOM_MIN_ARRASTO = ZOOM_MIN_FOTOS;      // abaixo disso a peça não é pega: o arrasto move o quadro (D30)
export const MARGEM_AUTO = 56;                       // px da borda da janela em que o quadro começa a andar sozinho
export const VEL_AUTO = 16;                          // px por quadro de animação, encostado na borda
export type Ponto = { x: number; y: number };        // coordenadas da JANELA do quadro (as mesmas de `local(e)` no hook)
export function passoAutoScroll(p: Ponto, tela: { w: number; h: number }): Ponto;
// quanto SOMAR à vista neste quadro: perto da borda esquerda x > 0, da direita x < 0 (idem y); linear de 0 (a 56 px) a 16 (na borda); arredondado
export type FaseGesto = "nada" | "espera" | "arrastando" | "barrado";
export type AlvoDoGesto = { pecaId: string; pega: Pega; blocoChave: string | null };
export type GestoPeca = {
  fase(): FaseGesto;
  /** `true` = este ponteiro é do gesto da peça (o hook NÃO começa o arrasto do quadro). `false` com zoom < ZOOM_MIN_ARRASTO. */
  apertar(e: { id: number; mouse: boolean } & Ponto, alvo: AlvoDoGesto, zoom: number): boolean;
  /** `true` = consumiu (o quadro não anda). `false` = não é dele OU cedeu agora (toque que andou antes de 300 ms): o hook assume como arrasto do quadro a partir deste ponto. */
  mover(e: { id: number } & Ponto): boolean;
  /** `true` = houve arrasto ou aviso (o hook engole o clique). `false` = foi um clique/toque simples (o clique chega à peça e abre o painel). */
  soltar(e: { id: number } & Ponto): boolean;
  /** 2º dedo, Escape, `pointercancel`, janela perdeu o foco: larga sem soltar em lugar nenhum. */
  cancelar(): void;
  /** O quadro andou (auto-scroll, roda) com o ponteiro parado: recalcula o bloco sob o último ponto. */
  reavaliar(): void;
};
export function criarGestoPeca(o: {
  blocoSob(p: Ponto): string | null;                           // chave do bloco de lançamento sob o ponto (o hook resolve no DOM)
  destinoValido(blocoChave: string): boolean;
  aoPegar(pecaId: string, p: Ponto): void;                      // visual: nasce a sombra
  aoAndar(p: Ponto, destino: string | null): void;              // visual: a sombra segue; `destino` = bloco VÁLIDO sob o ponteiro (≠ o de origem) ou null
  aoLargar(): void;                                             // visual: some a sombra e o destaque (sempre, com ou sem pedido)
  aoSoltar(pecaId: string, blocoChave: string): void;           // soltou sobre um destino válido
  aoAvisar(pega: Exclude<Pega, "livre">): void;                 // tentou pegar peça que não sai do lugar
  agendar?(fn: () => void, ms: number): () => void;             // padrão setTimeout/clearTimeout
}): GestoPeca;

// src/hooks/useVistaQuadro.ts
export type PecasDoQuadro = { destinoValido(blocoChave: string): boolean; aoSoltar(pecaId: string, blocoChave: string): void; aoAvisar(pega: Exclude<Pega, "livre">): void };
export function useVistaQuadro(chavePref: string, pecas?: PecasDoQuadro): VistaQuadro & { sombraRef: RefObject<HTMLDivElement | null> };

// MuralPeca: prop nova `pega?: Pega` → escreve `data-mural-pega={pega}` no botão (sem a prop, sem o atributo)
// MuralQuadro: prop nova `pecas?: PecasDoQuadro` (repassa ao hook)
// MuralTrocaDialog: { card: MuralCard | null; destino: DestinoTroca | null; onFechar(): void }
```

**A máquina (`criarGestoPeca`), que os testes do Step 1 fixam:**

| Fase | Acontece | Resultado |
|---|---|---|
| nada | `apertar` com zoom ≥ 0,35 | `espera`; no toque agenda `SEGURAR_TOQUE_MS` |
| espera (mouse) | andou ≥ 5 px | peça `livre` → `arrastando` (`aoPegar`); senão → `barrado` (`aoAvisar` 1 vez) |
| espera (toque) | andou ≥ 10 px antes dos 300 ms | cede: fase `nada`, `mover` devolve `false` (vira arrastar o quadro) |
| espera (toque) | 300 ms sem andar 10 px | `livre` → `arrastando`; senão → `barrado` (`aoAvisar`) |
| arrastando | `mover` / `reavaliar` | `aoAndar(p, destino)`; `destino` = `blocoSob(p)` se ≠ bloco de origem e `destinoValido`, senão `null` |
| arrastando | `soltar` | com destino → `aoSoltar(pecaId, destino)`; sempre `aoLargar`; devolve `true` |
| barrado | `mover` | devolve `true` (o quadro NÃO anda neste gesto: é a queixa do dono) ; `soltar` devolve `true` |
| espera | `soltar` | devolve `false` (clique normal) |
| qualquer | `cancelar` | `aoLargar` se estava `arrastando`; fase `nada`; nunca `aoSoltar` |

**A costura no `useVistaQuadro` (um árbitro só; nenhum listener novo na peça):**
- `aoApertar`: com 1 ponteiro, `const el = (e.target as Element).closest("[data-mural-pega]")`; se existe e `pecas` foi passado, chama `gesto.apertar(…, { pecaId: el.getAttribute("data-mural-peca"), pega, blocoChave: el.closest("[data-mural-bloco]")?.getAttribute("data-mural-bloco") ?? null }, vistaRef.current.zoom)`. Devolveu `true` → o ponteiro entra em `ponteiros`, mas `arrasto` fica `null`. **`data-mural-pega` é a marca genérica de "isto não é fundo do quadro"**: a Task 12 (adesivo arrastável) entra pelo mesmo árbitro, nunca com listener próprio.
- `aoMover`: **primeiro** o teste de hoje "mouse voltou com o botão já solto" (`(e.buttons & 1) === 0` → `aoSoltar`), **depois** o gesto (senão um mouse em espera que solta fora da janela e volta pegaria a peça sem botão apertado): se `gesto.fase() !== "nada"` chama `gesto.mover`; `true` → `return`; `false` (cedeu) → cria `arrasto = { id, x: p.x, y: p.y, passou: false }` e segue o caminho de hoje. Ao entrar em `arrastando`: `capturar(id)`, `setArrastando(true)`.
- 2º ponteiro com o gesto vivo: `gesto.cancelar()` e vira pinça, como hoje. `pointercancel`, `keydown` Escape (na `window`, só enquanto `arrastando`) e `blur` da janela: `gesto.cancelar()`.
- `aoSoltar`: `if (gesto.soltar(…)) moveu = true` (o clique seguinte é engolido pelo mesmo mecanismo de hoje).
- `contextmenu` no `alvo` com fase ≠ `nada`: `preventDefault` (toque longo no Android/iPad). Acrescentar `[-webkit-touch-callout:none]` à classe da janela.
- `aoRolar` e os `gesture*`: continuam valendo durante o arrasto; depois de `mudar`, `gesto.reavaliar()`.
- **Auto-scroll (D32):** enquanto `arrastando`, um `requestAnimationFrame` por quadro: `const d = passoAutoScroll(ultimoPonto, tela)`; se `d` ≠ 0, `mudar({ ...v, x: v.x + d.x, y: v.y + d.y })` e `gesto.reavaliar()`. O laço para em `aoLargar`.
- `blocoSob(p)` = `document.elementFromPoint(clientX, clientY)?.closest("[data-mural-bloco]")?.getAttribute("data-mural-bloco") ?? null`, só se o elemento está dentro do `alvo` (soltar fora do quadro = `null`).
- **Visual, direto no DOM (nenhuma peça é redesenhada):** `aoPegar` clona o botão da peça (`cloneNode(true)`, sem `data-mural-peca`, `aria-hidden`) para dentro de `sombraRef` — um `<div>` que o `QuadroComZoom` desenha **irmão da janela, fora do `conteudoRef`** (`pointer-events-none absolute left-0 top-0 z-20`, vazio) — com `transform: translate(<ponteiro − ponto em que pegou>) scale(<zoom>)`, `transform-origin: 0 0`, `opacity .85` e sombra; a peça original ganha `data-mural-arrastando="true"` (classe `data-[mural-arrastando=true]:opacity-40` no `MuralPeca`). `aoAndar` move a sombra e põe `data-mural-destino="true"` no bloco válido sob o ponteiro, tirando do anterior (classe no `MuralBloco`: `data-[mural-destino=true]:ring-2 data-[mural-destino=true]:ring-primary data-[mural-destino=true]:bg-primary/5 rounded-md`). `aoLargar` esvazia `sombraRef` e tira os dois atributos.

**Tela:**
- `MuralFila` (lê `MuralTrocaContext`): `pega={podePedir ? pegaDaPeca(card, pendente) : undefined}`. Leitor e quem não edita o Planejamento: sem atributo → arrastar sobre a peça move o quadro, como hoje. Vaga, adesivo e foto de referência não têm `data-mural-pega`.
- `MuralPage` (`AbaQuadro`): `destinos = useMemo(() => destinosDeTroca(dados.faixas), [dados.faixas])` guardado numa `ref`; `pecas` ESTÁVEL (`useMemo` sem dependências, lendo as refs): `destinoValido = (k) => destinosRef.current.has(k)`; `aoAvisar = (pega) => toast.info(AVISO_PEGA[pega], { id: "mural-pega" })` (id fixo: não empilha); `aoSoltar = (pecaId, k)` → acha o card em `entradaRef.current.cards` e o destino no mapa; se faltar um dos dois ou `mesmoLugar(card, destino)`, nada; senão `setSolta({ cardId, destino })`. `<MuralTrocaDialog card destino onFechar />` ao lado do `MuralPecaSheet`. Se o card sumir da leitura com o Dialog aberto, fecha.
- `MuralTrocaDialog` (criar/confirmar = Dialog; `docs/regras/ui-edicao.md`): título "Pedir troca de lançamento"; a peça (foto por `MuralFoto`, REF, nome); "De: <subcoleção> · <lançamento atual>" e "Para: <subcoleção> · <título do bloco> (<dd/mm>)", com a coleção só quando muda; campo "Motivo (opcional)" (`Textarea`, `maxLength={500}`); frase "A peça só muda de lugar depois que o pedido for aprovado."; botões "Cancelar" e "Enviar pedido" (desabilitado enquanto envia). Enviar → `pedirTroca`; sucesso = toast "Pedido de troca enviado para aprovação." e fecha (a peça ganha a borda vermelha pela releitura); erro = `toast.error(mensagemErro(e, "Não foi possível pedir a troca."))` e o Dialog continua aberto (é aqui que aparece a recusa da Integração, D17).
- O botão "Mover para outro lançamento" do painel da peça (Task 15) continua igual: é o caminho do teclado e de quem está com o zoom abaixo de 35%.
- Barra do quadro: o `title` do botão Mover passa a "Arraste o fundo para mover. Arraste uma peça até outro lançamento para pedir a troca. Pinça ou Ctrl/⌘ + roda para aproximar."

- [ ] **Step 1: Testes que falham**

```ts
// mural-arrasto.test.ts — vi.useFakeTimers(); `g = criarGestoPeca({ blocoSob: () => sob, destinoValido: (k) => validos.has(k), ...espias })`; alvo = { pecaId: "p1", pega: "livre", blocoChave: "A" }
it("passoAutoScroll", () => {
  const tela = { w: 1000, h: 600 };
  expect(passoAutoScroll({ x: 500, y: 300 }, tela)).toEqual({ x: 0, y: 0 });
  expect(passoAutoScroll({ x: 0, y: 300 }, tela)).toEqual({ x: 16, y: 0 });
  expect(passoAutoScroll({ x: 1000, y: 300 }, tela)).toEqual({ x: -16, y: 0 });
  expect(passoAutoScroll({ x: 28, y: 600 }, tela)).toEqual({ x: 8, y: -16 });
});
it("mouse: 3 px ainda e espera; 8 px pega a peca; soltar sobre outro bloco valido pede a troca", () => {
  // apertar({id:1,mouse:true,x:100,y:100}, alvo, 1) → true; mover(103,100) → true, fase "espera", aoPegar 0x
  // mover(108,100) → fase "arrastando", aoPegar("p1", …) 1x; sob = "B"; mover(300,100) → aoAndar(…, "B")
  // soltar(300,100) → true; aoSoltar("p1","B") 1x; aoLargar 1x; fase "nada"
});
it("soltar no mesmo bloco, em area vazia (null) ou em bloco invalido: nada e pedido, mas o clique e engolido", …);  // aoSoltar 0x, soltar → true, aoAndar recebeu destino null
it("mouse: apertar e soltar sem andar e um clique (soltar devolve false; nada e chamado)", …);
it("toque: andou 12 px antes dos 300 ms → cede (mover devolve false, fase nada) e nunca pega", …);
it("toque: 300 ms parado pega a peca; soltar sem destino nao pede e engole o clique", …);
it("peca lacrada, lancada ou pendente: aoAvisar 1 vez, aoPegar nunca, mover devolve true (o quadro nao anda)", …);
it("zoom 0.3: apertar devolve false (abaixo de ZOOM_MIN_ARRASTO)", …);
it("cancelar no meio do arrasto: aoLargar 1x, aoSoltar nunca; cancelar na espera limpa o timer do toque", …);
it("reavaliar com o ponteiro parado chama aoAndar com o bloco novo", …);
// mural-arrasto-quadro.test.ts — happy-dom; monta MuralQuadro com 2 blocos e peças; `document.elementFromPoint` trocado por um espião que devolve o elemento escolhido pelo teste
it("leitor (sem data-mural-pega): arrastar sobre a peca MOVE o quadro (o transform muda) e nao cria sombra", …);
it("editor: arrastar a peca NAO move o quadro; nasce a sombra, a peca fica com data-mural-arrastando e o bloco sob o ponteiro com data-mural-destino", …);
it("editor: soltar sobre o outro bloco chama pecas.aoSoltar(pecaId, chave do bloco) e limpa sombra e atributos; o clique seguinte nao abre o painel", …);
it("editor: clique simples na peca continua abrindo o painel", …);
it("editor: arrastar comecando no FUNDO (cabecalho do bloco) continua movendo o quadro", …);
it("editor: 2o dedo durante o arrasto cancela (sem aoSoltar) e a pinca funciona", …);
it("editor: Escape durante o arrasto cancela", …);
it("editor: apertou na peca, o mouse volta com o botao ja solto (buttons 0) → nao pega a peca nem move o quadro", …);
it("editor com zoom abaixo de 35%: arrastar sobre a peca move o quadro", …);
it("peca lacrada: aoAvisar('lacrada') e o transform do quadro nao muda", …);
it("o arrasto da peca nao redesenha as pecas (contador de render de MuralPeca nao sobe)", …);
it("MuralTrocaDialog: mostra de → para; Enviar chama mural_pedir_troca com o destino do bloco e o motivo; erro mantem aberto; Cancelar nao chama nada", …);
it("soltar sobre o bloco em que a peca ja esta (mesmoLugar) nao abre o Dialog", …);
```

- [ ] **Step 2:** rodar os 2 arquivos → FALHAM.
- [ ] **Step 3:** implementar na ordem `arrasto.ts` → `useVistaQuadro.ts` → `MuralPeca`/`MuralBloco`/`MuralFila` → `MuralQuadro` → `MuralTrocaDialog` → `MuralPage`.
- [ ] **Step 4:** rodar → PASSAM; rodar `tests/unit/mural-vista.test.ts`, `mural-quadro-render.test.ts`, `mural-quadro-puro.test.ts`, `mural-troca-tela.test.ts`, `mural-peca-sheet-leitor.test.ts`, `ui-padroes-antidrift.test.ts` (um a um) → PASSAM (o comportamento de zoom, pinça e arrasto do fundo não muda).
- [ ] **Step 5: Commit** `feat(mural): arrastar a peca para outro lancamento abre o pedido de troca`.

### Task 16: Aba Aprovações

**Files:**
- Create: `src/components/mural/MuralAprovacoes.tsx`, `src/hooks/useMuralPedidos.ts`
- Modify: `src/components/mural/MuralPage.tsx` (contador de pendentes na aba), `src/lib/realtime-invalidation-map.ts` (`"mural-pedidos"`)
- Test: `tests/unit/mural-aprovacoes.test.ts`

**Interfaces:**
- Consumes (Task 15): `CHAVE_APROVAR_TROCA`, `PedidoTroca`, `pedidoDaLinha`, `useMuralAcoes().decidirTroca`.
- Produces: `useMuralPedidos(status: "pendente" | "aprovado" | "recusado")` com `queryKey ["mural-pedidos", tenantId, status]`: `mural_pedidos_troca` + embed `modelos(id, nome, ref, ref_auto, versao, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia)`, ordem `pedido_em desc`, por `buscarTodas`. A aba lista TODOS os pedidos da loja (não depende do filtro de coleção do quadro).

Comportamento: desenho 6.4 e o mockup `Aprovacoes.dc.html` (textos de lá). O plano fixa: botões só para `canEdit(CHAVE_APROVAR_TROCA)`; recusar abre Dialog que exige o motivo; aprovar pede confirmação; `aviso = sem_data_no_destino` → toast "Troca aprovada. O lançamento de destino não tem data: a peça ficou com a data que já tinha."; pedido sem motivo mostra "sem motivo".

- [ ] **Step 1: Testes que falham**

```ts
it("sem a permissao nao ha Aprovar nem Recusar", …);
it("com a permissao: aprovar chama mural_decidir_troca(_aprovar true) depois da confirmacao", …);
it("recusar sem motivo nao envia", …);
it("de → para mostra a colecao so quando ela muda", …);
it("aviso sem_data_no_destino vira o toast certo", …);
it("erro de carga mostra Tentar de novo, nao Nenhum pedido", …);
```

- [ ] **Step 2:** rodar `tests/unit/mural-aprovacoes.test.ts` → FALHA.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** rodar → PASSA; rodar `realtime-invalidation-map.test.ts`, `ui-padroes-antidrift.test.ts`, `foto-hierarquia-antidrift.test.ts` → PASSAM.
- [ ] **Step 5: Commit** `feat(mural): aba Aprovacoes`.
- [ ] **Step 6 (coordenador): PORTÃO da Parte 3 na prévia 5190.** Com a `940000` e a `960000` aplicadas na cópia (a `950000` ainda não existe), rodar `tests/integration/mural-troca-corrida.test.ts` → PASSA; `npm run build`; anotar o tamanho do Worker (teto 2.950 KiB); subir a prévia. Escrever `docs/superpowers/plans/2026-12-21-mural-roteiro-previa-parte3.md` (molde: o roteiro da Parte 1) e pôr no painel: arrastar uma peça para outro lançamento (mouse e, no celular/tablet, segurando); soltar no mesmo lançamento, no fundo e fora do quadro (nada); arrastar o fundo (move o quadro); peça lacrada, lançada e com pedido (aviso); zoom abaixo de 35% (move o quadro); perto da borda o quadro anda sozinho; pedir pelo botão do painel; cancelar o próprio pedido; aba Aprovações com uma conta com e outra sem a permissão; aprovar (a peça muda de bloco e de data) e recusar; conferir a Auditoria; peça na Integração (recusa ao enviar); leitor. **Perguntas ao dono no roteiro:** as 4 do D30–D32 (ver a tabela de decisões).
- [ ] **Step 7:** o dono testa. Achado vira tarefa de correção com teste antes de seguir para a Task 9.

---

# FECHAMENTO — Manual, regras, Debugger, kit e prévia final

### Task 17: Manual e regras

**Files:**
- Create: `docs/regras/mural.md`, `tests/unit/manual-mural.test.ts`
- Modify: `src/lib/manual/conteudo/criacao.ts` (seções novas em `criacao_planejamento`), `src/lib/auditoria/{areas,verbos,referencias,mascara}.ts` (o que for preciso; D22), `CLAUDE.md` (linha no mapa: `` `/criacao/mural`, `mural_*`, `useCursoresAoVivo` `` → `mural.md` + `planejamento-sheet.md`), `docs/regras/modulos-e-papeis.md` (1 linha: seção `aprovar_troca_lancamento` é comum, o admin concede)

- [ ] **Step 1: Teste que falha** (molde `tests/unit/manual-lacrado-trava-grade.test.ts`): o conteúdo de `criacao_planejamento` tem seções com os títulos "Mural", "Mural: vagas", "Mural: adesivos e fotos de referência", "Mural: aparência das coleções", "Mural: troca de lançamento"; o texto cita "arrastar a peça" (segurar e soltar sobre outro lançamento abre o pedido; no celular, segurar a peça antes de arrastar; abaixo de 35% de zoom o arrasto move o quadro), "Aprovar troca de lançamento", "lacrada", "lançada" e "Integração"; não cita nenhum item cancelado.
- [ ] **Step 2:** rodar `tests/unit/manual-mural.test.ts` → FALHA. (O teste do Step 1 exige também uma seção "Mural: fotos de referência" que cite ordenar, esconder do Mural, mostrar de novo, excluir foto subida e Salvar.)
- [ ] **Step 2B (aparência):** o teste do Step 1 exige também que a seção "Mural: aparência das coleções" cite o pincel, cor de fundo, fonte, tamanho e cor do título, "vale para todos", "Voltar ao padrão", o aviso de contraste e que só grava no Salvar.
- [ ] **Step 3:** escrever o Manual (linguagem do usuário) e `docs/regras/mural.md` (até 8 KB: o que é, hierarquia, quem vê/edita/aprova, as 6 tabelas e as RPCs com os códigos de recusa, a janela das fotos de referência (ordem vale para todos; esconder foto de card × excluir foto subida; nada grava antes do Salvar; upload em WebP; D23–D27), a aparência (uma linha por alvo, cores em par, lista fixa de fontes e tamanhos igual no banco e na tela, `<style>` com variáveis CSS e nada da aparência dentro da árvore com `memo`, fontes em `public/fonts/mural/` sem servidor de fora; D35–D44), D7 a D13 deste plano, a tabela de impacto cruzado, ordem de ida e volta das 3 migrations, testes). No mapa do `CLAUDE.md`, a linha do Mural cita também `public/fonts/mural/`. Em `docs/regras/ui-edicao.md`, 1 linha: `src/lib/mural/aparencia-paleta.ts` é exceção de cor (dado real) do anti-drift.
- [ ] **Step 4:** Auditoria legível: registrar as 5 tabelas com `fn_audit` (`mural_vagas`, `mural_adesivos`, `mural_referencias`, `mural_referencias_arranjo`, `mural_aparencia`), a ação nomeada do salvar das referências (D27) e as 2 da aparência (D43; os campos `cor_fundo`, `cor_titulo`, `fonte_titulo`, `tamanho_titulo` com rótulo legível) e a entidade "Mural" onde a tela de Auditoria nomeia área, tabela e verbo (`src/lib/auditoria/areas.ts`, `verbos.ts`, `referencias.ts`; o precedente de `lancamento_opcoes` está em `mascara.ts`: conferir que o anti-drift da lista de números continua passando sem acrescentar `x`, `y`, `rev` — D22, D43); rodar os `tests/unit/auditoria-*.test.ts` (um a um) → PASSAM.
- [ ] **Step 5:** rodar `tests/unit/manual-mural.test.ts` → PASSA; rodar `tests/unit/manual-estrutura.test.ts` → PASSA; conferir `wc -c CLAUDE.md` abaixo de 25.000.
- [ ] **Step 6: Commit** `docs(mural): Manual, regras e mapa`.

### Task 18: Portão do código e Debugger

- [ ] **Step 1:** `npm run build`, `npx tsc --noEmit`, `npm run lint` nos arquivos novos; tamanho do Worker abaixo de 2.950 KiB (anotar o número).
- [ ] **Step 2:** suíte inteira com `DATABASE_URL` local (`npm test`), antes e depois de o coordenador aplicar as 3 migrations na cópia; comparar com a linha de base da branch: nenhuma falha nova.
- [ ] **Step 3:** com as migrations na cópia, rodar `tests/integration/mural-vagas-corrida.test.ts` e `mural-troca-corrida.test.ts` → PASSAM.
- [ ] **Step 4 (coordenador):** "rode o debugger em Mural" (porta 5199, loja descartável). Cenários mínimos: 3 pessoas no mesmo quadro (setas, adesivo de um aparecendo para os outros); duas pessoas mudando a aparência do mesmo painel ao mesmo tempo (uma grava, a outra recebe o aviso) e o OTB apagando a subcoleção com a janela da aparência aberta; duas clicando na mesma vaga; pedir troca (pelo botão e ARRASTANDO a peça) enquanto outra pessoa muda o lançamento pelo Sheet; arrastar a peça com mouse e com toque (segurar), soltar no mesmo lançamento/no fundo/fora do quadro, leitor arrastando sobre a peça; aprovar enquanto o OTB renomeia a subcoleção; leitor; módulo Criação desligado; comprado (PA/PI); card lacrado, lançado e na Integração; coleção com mais de 1.000 cards.
- [ ] **Step 5:** cada falha confirmada vira tarefa de correção com teste; só segue com todas resolvidas (regra do dono).

### Task 19: Kit de deploy do Mural

**Files:**
- Create: `savepoints/deploy-mural/kit/{README.md,lib-kit.sh,passo0.sh,passo0.sql,backup.sh,ida.sh,portao-site.sh,volta.sh,pins.txt,repin.sh,roteiro-previa-5190.md}` (molde: `savepoints/deploy-d/kit/`; o `lib-kit.sh` herda o do Deploy D, que lê só `$HOME/.sistrama/producao-db-url`)

- [ ] **Step 1:** copiar o kit do Deploy D e trocar: pré-requisito = o deploy que estiver no ar na hora (**ler o Version ID e o commit do `handoff.md`; não escrever de memória**); migrations `940000 → 950000 → 960000`; md5 em `pins.txt` das funções novas e de `_plan_tecido_criar_card_core` (dependência).
- [ ] **Step 2:** `passo0.sql` (só leitura, `BEGIN TRANSACTION READ ONLY`): confere o deploy anterior inteiro; nenhuma tabela `mural_*` existente; `supabase_realtime` sem as 6 tabelas `mural_*`; **bucket `modelos`: existem as policies de INSERT e de DELETE em `storage.objects` por pasta da loja e `storage.buckets.allowed_mime_types` é nulo (o Mural sobe WebP e apaga arquivo pela tela; se faltar, PARA e avisa);** conta quantos usuários já têm a seção nova (esperado 0) e quantos produtos comprados já divergem do card em subcoleção (informativo para o dono).
- [ ] **Step 2B (aparência):** `pins.txt` inclui as 4 funções da aparência (`mural_salvar_aparencia`, `mural_limpar_aparencia` e os 2 `_core`); a `950000` passa a criar 4 tabelas e 4 policies (a trava de login/upload dela dura um pouco mais que a das outras duas: mesma regra de horário calmo); `portao-site.sh` confere que `dist/client/fonts/mural/` tem os 6 `.woff2` e que `dist/server` não tem nenhum; a volta do site não precisa de nada a mais (as linhas de `mural_aparencia` ficam, sem efeito no site antigo).
- [ ] **Step 3:** `README.md` com a parte "Para o dono" (o que vai acontecer, em palavras simples) e a técnica. **Ida:** `940000 → 950000 → 960000 → SITE` (banco antes do site). As 3 criam policy (prendem login/upload por milissegundos) e a `960000` cria gatilho em `modelos`: **horário calmo**, `lock_timeout` 1500 ms, 3 tentativas. **Volta:** `SITE → 960000_down → 950000_down → 940000_down`; os `_down_drop` nunca rodam pelo kit (tabelas e dados ficam).
- [ ] **Step 4:** ensaiar a ida e a volta inteiras numa cópia limpa do banco local (nunca em produção) e anexar a saída ao kit.
- [ ] **Step 5: Commit** `chore(mural): kit de deploy`.

### Task 20: Prévia final 5190 e liberação

- [ ] **Step 1:** escrever `savepoints/deploy-mural/kit/roteiro-previa-5190.md` para o dono: tudo do roteiro da Parte 1 + criar vaga e virar card (novidade, repetição, ocupando vaga do plano), ficar no Mural × ir para o Plan. Tecido, adesivo (colar, editar, outra pessoa não apaga), subir e tirar foto de referência, aparência (pincel na faixa e num painel: cor de fundo da paleta e cor livre, fonte, tamanho, cor do título; ver mudar no quadro antes de salvar; Cancelar; Salvar; outra pessoa vê; Voltar ao padrão; aviso de contraste; conferir na Auditoria), duas abas com setas, pedir troca pelo botão e arrastando a peça (mesma coleção e outra coleção), aprovar e recusar com uma conta com e outra sem a permissão, conferir a Auditoria, peça lacrada/lançada/na Integração. Avisos que o dono precisa ler: (a) quando a troca de um comprado é aprovada, o produto muda junto de coleção/subcoleção na tela de Produto Acabado/Importado (pelo Sheet continua não mudando, como hoje) — o dono confirma se é isso; (b) ninguém aprova troca até o admin dar a permissão "Aprovar troca de lançamento"; (c) a aparência vale para todos da loja, e cor de fundo e cor do título são escolhidas juntas (escolheu uma, a outra é sugerida) — o dono confirma se a lista de 8 fontes e a paleta estão do gosto dele.
- [ ] **Step 2 (coordenador):** aplicar as 3 migrations na cópia, subir a prévia 5190 e pôr o roteiro no painel.
- [ ] **Step 3:** o dono aprova a prévia. **O deploy em produção só acontece com a liberação explícita do dono para este deploy**, na hora que ele marcar; o coordenador roda o kit (Passo 0 → backup → ida → portão do site → `wrangler deploy` → conferências).
- [ ] **Step 4:** no dia do deploy, trocar "em construção" por "no ar" em `docs/regras/mural.md` e atualizar o `handoff.md`.
