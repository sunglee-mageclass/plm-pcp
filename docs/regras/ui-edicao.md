# Padrão das telas de edição

> Leia ao mexer em: Sheet/Dialog, alterações não salvas, barra de ações, InfoHover, somente leitura que navega, DateField.

- **UI de edição — PADRÃO DO SISTEMA** (docs/design/ui-padroes.md §A/§G; NÃO reinventar; §K–§P =
  padrões do redesign ago/2026 — divisão por função/InfoStrip, ações de ciclo na tela + ⋯ no card,
  canvas colapsável, grade/peso/variante·apelido, form padrão OC, rollout tela a tela; **§Q =
  padrões v3 + §R = Gráficos & Dataviz (cartilhas ago/2026)** — toda tela/componente NOVO segue
  §Q/§R via primitivos compartilhados (Button/PageActionBar/DateField/MoneyInput/StatusBadge…; cor
  de gráfico SÓ via `src/lib/chart-colors.ts` → tokens `--chart-*`), nunca valor solto (hex, `hsl()`
  de gráfico, px fora da escala, toFixed manual); teste anti-drift em
  `tests/unit/ui-padroes-antidrift.test.ts` **ATIVO** (ago/2026, onda 3 + Dashboard v2 —
  `ANTIDRIFT_LIGADO=true`; regras a–f, `f` = `hsl()` cru de gráfico; regra de cor respeita a exceção
  de impressão/dado real documentada em §Q3/§R12; `src/lib/mural/aparencia-paleta.ts`, a paleta de cores do Mural, é exceção de dado real em `EXCECAO_DADO_REAL`)):
  - **Guarda de "alterações não salvas"**: todo form com Salvar usa `useUnsavedGuard({dirty,
    onClose?, blockNav?})` + `<UnsavedChangesGuard confirm message>` (só o AlertDialog "Descartar
    alterações?") de `@/components/shared/UnsavedChangesGuard`, e `useDirtySnapshot` (`@/hooks`) p/
    detectar `dirty`. O SELO âmbar é INLINE no header via `<UnsavedIndicator show={dirty}>` (topo-dir).
    ⚠️ `useUnsavedGuard` já faz `enableBeforeUnload` gated (o default do `useBlocker` é `true` e ignora
    o shouldBlockFn — sem gate, o prompt nativo dispara em toda tela). **O "Voltar" do rodapé tem de passar pelo `requestClose` também**
    (Debugger C-032): nas 5 OCs (Tecido/Aviamento/Insumo/Produto Acabado/Importado) o `OcModalShell` entrega o `requestClose` por contexto e o
    Voltar é `<OcVoltarButton onClose={onClose} />` (`src/components/shared/OcModalShell.tsx`) — nunca `onClick={onClose}` direto.
  - **Container**: editar registro existente = **Sheet** (`side=right` ~70vw); criar/novo/config =
    **Dialog**. **Ações** numa barra STICKY no rodapé, TODOS os tamanhos, ordem **Voltar (esq, ArrowLeft)
    · Excluir (destructive) · Salvar (ml-auto)** — nunca no header; página inteira usa
    `<PageActionBar>` (portal, `pb-24` no container). **Header** com `<Breadcrumb>` "Módulo › Tela ›
    Entidade". Modais persistentes que só existem quando abertos: montar `{open && <Modal/>}` p/ nascer limpo.
  - **Informação complementar de campo = `InfoHover`** (`src/components/shared/InfoHover.tsx`,
    set/2026): "i" ao lado do rótulo, mostra no hover (mesmo visual do `CondicaoInfo`) e TAMBÉM abre
    com toque/teclado (`open` controlado; é o único lugar da informação) — nunca texto fixo embaixo do campo. Em uso: motivo da Origem travada e preço/estoque do Tecido
    1..3 no Sheet do Planejamento; motivo do "Desvincular OC" em cinza quando o item da OC já foi recebido (`OcVinculadaProduto.tsx`).

**Somente leitura que NAVEGA (C-056/C-057, 17/dez; `src/components/shared/leitura-navegavel.tsx`):** um `<fieldset disabled>`
desabilita todo `<button>`/`<input>` descendente e um `<fieldset disabled={false}>` aninhado NUNCA reabilita. Quem só VÊ o card
ficava sem abrir as seções, sem Voltar, sem o ⋯ e sem os "Tentar de novo". Regra: (1) o Sheet que decide a leitura POR SEÇÃO usa
`SheetContentNavegavel` — o fieldset do `SheetContent` fica LIVRE (`ReadOnlyScope value={false}` por fora, o valor de verdade por
dentro) e a trava de escrita vive nos fieldsets de DENTRO (cabeçalho, grupos A/B, ações do rodapé `sheet-rodape-acoes`/`-enviar` e a
rede `sheet-peca-teste-leitor` = `sheetSomenteLeitura && !podeEditarPT`); ⚠️ por isso **controle NOVO fora desses fieldsets fica vivo
para o leitor** — a única barreira é a varredura do teste `planejamento-leitor-navega` (falha se o leitor ganhar qualquer controle
habilitado além de Close/Mais ações/Voltar). (2) Controle de NAVEGAÇÃO/RELEITURA que precisa viver dentro de um grupo travado NÃO é
`<button>`: é `BotaoNavegacao`/`BotaoLeitura` (`div|span role="button"`, Enter/Espaço, `pointer-events-auto` para o perfil "só Peça
Teste") — cabeçalho do acordeão (`CabecalhoSecao`), "?" da Ajuda, "i" (`InfoHover`/`CondicaoInfo` viraram `span role="button"` no
APP INTEIRO), os "Tentar de novo" que relêem, "Tentativas anteriores" da Peça Teste; zoom da miniatura (`ImagePreview`
`pointer-events-auto`, app-wide). (3) O ⋯ fica ENTRE os 2 fieldsets do rodapé: o leitor vê só Ficha Técnica e Histórico. **Nunca
converter o que GRAVA** (campo, Salvar, "Mover para…", ação de escrita seguem `<button>`/`<input>` sob a trava). Seletor de teste:
`[role="button"]`, travado = `aria-disabled`. Testes: `tests/unit/_fix_hidratacao/planejamento-leitor-navega.test.ts` (render real,
perfis leitor / só Peça Teste / editor) e `tests/unit/leitura-navegavel.test.ts`.
**Estendido no 64º (Debugger NAV-A1 S3 / NAV-C2 S1; `sheet.tsx`/`dialog.tsx` NÃO mudam — o fieldset do Sheet segue travando tudo):** só para quem só VÊ,
(a) **Explosão** (`ExplosaoDetail`): os 2 "Voltar" (desktop/celular, rótulo `Voltar`) são `BotaoLeitura` e "mais detalhes" é `BotaoNavegacao` (`data-testid="explosao-mais-detalhes"`);
a rota esconde o × do Sheet em toda largura, então o Voltar é a saída; **"Ficha de Corte" fica DESABILITADA de propósito** (`|| somenteLeitura`; o dono ainda decide
imprimir); o "Tentar de novo" do aviso de falha de carga também é `BotaoLeitura` para o leitor (só RELÊ; `desabilitado` enquanto tenta); (b) **as 5 OCs** (Tecido, Aviamento, Insumo,
Produto Acabado e Importado): o Voltar (`OcVoltarButton navegaNaLeitura`, opt-in — as 5 telas passam a prop) é `BotaoLeitura`, e nas OCs de Produto Acabado/Importado o cabeçalho do
produto em `OcItemAcordeao` é `BotaoNavegacao` (o leitor lê o aviso "Pedido travado: produto lacrado por …"); "Imprimir pedido" segue desabilitado. Quem EDITA continua com
`<button>` nativo. Varreduras (falham se o leitor ganhar qualquer controle habilitado além de Close/cabeçalhos/Voltar/"mais detalhes"/"Tentar de novo"): `tests/unit/oc-leitor-navega.test.ts`,
`tests/unit/_fix_hidratacao/oc-tecido-aviamento-insumo-leitor.test.ts`, `tests/unit/_fix_hidratacao/explosao-leitor-navega.test.ts` e `tests/unit/_fix_hidratacao/explosao-tentar-de-novo-leitor.test.ts`.
**Ainda aberto (sheets de Produto Acabado/Importado, correção maior, não feita):** o leitor não consegue sair do Sheet no celular nem abrir uma subcoleção (rodapé "Voltar"/"Subcoleções", breadcrumb, quadros de subcoleção,
"Resumo", cabeçalhos de faixa e as seções "N · …" dentro do card (verificado por render no Importado) são `<button>` dentro do fieldset; o cabeçalho do card de produto já é `div role="button"`). O
popover "Mais ações" do card fica FORA do fieldset (Portal; `ui/popover.tsx` não tem trava) e por isso o PRÓPRIO card o desabilita para o leitor (`useReadOnly()` em `ProdutoCard`/`ProdutoImportadoCard`; texto `TEXTO_SO_LEITURA` de `src/lib/lacrado-excluir.ts`): "Criar card em Planejamento", "Limpar card" e "Excluir produto" (o item que reaplicava a grade ao card saiu na E2, no ar desde o 70º: produto e card se acompanham a cada Salvar, `produto-acabado-importado.md`) — `tests/unit/lacrado-comprado-menu-render.test.ts`; o servidor já recusava (`_seg_exige_pagina`).
Teclado igual ao de um `<button>`: Enter ativa no keydown, Espaço no keyup (só se o aperto começou no elemento), tecla segurada não repete.
Dentro de `<p>`/`<h2>`/`span[role=alert]` use a forma inline (`BotaoLeitura como="span"`) — `div` ali é HTML inválido e dá aviso de DOM
nesting. Os atalhos "Para enviar, falta…" do rodapé (`data-testid="para-enviar-falta"` / `-mobile`) também só navegam para a seção.

- **Front (L1/L2/L7; Achados MÉDIOS + LEVES, out/2026):** DateField: ano 1900–2100, estouro rejeitado, `onCommit`. Financeiro pagina além de 1000 linhas; parcela
  paga de OC cancelada permanece. `PlanejamentoDetail` usa o guard `hostGuardaNavegacao`. Plan. Tecido: desempate D5 por
  `created_at`, depois `modelo_id`; a visão "oc" da gaveta usa `sobraOc`.
