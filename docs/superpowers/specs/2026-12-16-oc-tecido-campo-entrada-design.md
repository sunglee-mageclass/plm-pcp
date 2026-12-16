# OC Tecido — campo "Entrada" com sugestões (desenho)

Data: 16/dez/2026 · Branch `entrada/oc-tecido-entrada` (sai da branch da E1, vai no mesmo deploy da grade) · Status: **aguardando o dono**

## 1. Por quê (palavras do dono, 14/dez)

> "Em OC Tecido, no sheet, deve existir o campo ENTRADA, que ficaria acima de observações, este campo será do tipo texto, e tem uma
> especialidade aqui que ao digitar, deve sugerir o nome da coleção, subcoleção, mês e ano. Caso o usuário diga algo como: Esta entrada
> equivale ao mês de N (sugere Novembro) para clicar, aí na Coleção R (sugere Resort 27), na subcoleção R (R1, R2, são sugeridos)".

**Respostas do dono (não reabrir):** (1) guardar **também** coleção/subcoleção/mês/ano escolhidos como dado, para filtrar depois — filtro na
lista de OCs de Tecido e no Exportar › Tecido; (2) subcoleções sugeridas = **só as da coleção citada**; (3) a Entrada aparece na
**impressão da OC** e no **Exportar › Tecido** (na linha por nº de pedido que já existe); (4) **só OC Tecido** (Aviamento/Insumo não).

## 2. Como funciona hoje

- Sheet da OC: `src/components/oc-tecido/OcTecidoForm.tsx:256-259` — "Observações de Entrega" (`Textarea`, `draft.observacoes_entrega`), último
  campo da seção 1 (Pedido). Rascunho `Draft` em `src/components/oc-tecido/shared.ts:78-99`; semeado por `draftFromOc`
  (`src/routes/_authenticated/entrada-saida.oc-tecido.tsx:444`); payload do Salvar em `:1342-1365`; nada grava antes do Salvar.
- Gravação: só pela RPC `salvar_oc_tecido(uuid,jsonb,jsonb,integer,jsonb)` → `_salvar_oc_tecido_core(5)` (vivo na cópia: md5
  `c2235ef685c27dfa21aea5dd0de8684a`, wrapper `7febb57d57abb6b48f2d779af7050cb8` = o DEPOIS da `20261107100000`). S3a: o cliente só tem
  `UPDATE` em 7 colunas de `ocs_tecido` (nfs, recebimento_responsavel_*, rolo_*, numero_pedido); `SELECT` é da tabela inteira.
- Colaboração: `mergeDraft` compara **chave a chave** do `Draft` (`src/lib/colab/merge.ts:7`); `touched` marca a chave cuja referência mudou
  (`entrada-saida.oc-tecido.tsx:770`); retry automático do P0409 em `src/components/oc-tecido/retry-p0409.ts`; rótulos do banner de
  conflito em `ROTULO_CONFLITO` (`:473`).
- Impressão: 2 montadores, ambos com `observacoes: [{ titulo: "Observações de entrega", … }]` — lista (`:193`) e Sheet (`:1171`).
- Lista de OCs: filtros `useFilterState("oc-tecido", …)` (Fornecedor, Responsável, Alerta) no `FilterButton` (`:94-114`, `:325`).
- Exportar › Tecido: `exportar_tecidos` (md5 `d7f4b182…`) → `_exportar_tecidos_core` (vivo md5 `dd8baaa59a0e160195372b1447d6e2f4` = DEPOIS da
  `20261231112000`); linha por pedido = chave `oc_numero_pedido` (`src/lib/exportar/campos-por-tipo.ts:68`, `tecido-por-mes.ts:40`).
- Fontes das sugestões: coleções do OTB (`colecoes`, com `colecao_subcolecoes` por `colecao_id` — ex. Resort 27 → R1,R2,R3) e o texto livre
  `modelos.colecao` (regra do rótulo `src/lib/colecao-rotulo.ts`: nome do OTB, senão o texto); `modelos.subcolecao` é texto;
  meses = 12 fixos por loja, identidade = `meses.ordem` (o nome é rótulo editável — a loja French usa "01".."12"); anos = `anos.ano`
  (varchar por loja). `opcoes_colecao_modelos()` devolve listas planas (sem amarrar subcoleção à coleção) e não traz coleção do OTB sem card.
- **Não existe** componente de autocomplete em campo de texto; há `ui/popover.tsx` + `ui/command.tsx` e `semAcento` em `src/lib/busca.ts`.
- Auditoria: gatilho `audit_ocs_tecido` → `fn_audit` grava em `audit_log` **todo** INSERT/UPDATE/DELETE de `ocs_tecido`, com autor
  (`auth.uid()` + nome) e hora, e no UPDATE só as colunas que mudaram (`{de, para}`).

## 3. O desenho

### 3.1 Banco — colunas novas em `ocs_tecido` (todas NULL, sem default)

| coluna | tipo | o que é |
|---|---|---|
| `entrada` | text | o texto livre digitado |
| `entrada_colecao_id` | uuid FK `colecoes(id)` ON DELETE SET NULL | só quando a coleção escolhida é do OTB |
| `entrada_colecao` | text | nome da coleção no momento da escolha (OTB ou texto livre) |
| `entrada_subcolecao` | text | nome da subcoleção |
| `entrada_mes` | smallint CHECK 1..12 | = `meses.ordem` |
| `entrada_ano` | text | = `anos.ano` escolhido |

**Por quê assim:** a coleção pode ser do OTB **ou** texto livre conforme a loja — o par `id + texto` é o mesmo de `modelos`
(`colecao_id` + `colecao`), então o rótulo sai pela regra única `rotuloColecao({colecao: entrada_colecao, colecaoNome: <nome do OTB>})`
(renomear no OTB acompanha; apagar a coleção do OTB deixa o texto). Subcoleção é texto em todo o sistema (`modelos.subcolecao`). Mês por
**ordem** (nunca pelo nome — regra dos meses fixos) e ano por texto: sem FK nem checagem de loja, e o diff da Auditoria já sai legível
(sem mexer na `audit_resolver_referencias`, que é guardada por md5).

### 3.2 RPC `_salvar_oc_tecido_core(5)` (wrapper `salvar_oc_tecido` não muda — repassa o `_oc`)

- INSERT grava as 6 chaves do `_oc` (ausente = NULL; `""` = NULL). UPDATE: **chave ausente = mantém** (mesmo padrão de `data_nota_entrada`:
  site velho × banco novo e o `_plan_tecido_fazer_pedido_core` — que cria OC sem estas chaves — não apagam nada); presente = grava.
- `entrada_colecao_id` de outra loja → `RAISE 'entrada_colecao_invalida: …' USING ERRCODE='P0001'` (ASCII; PT em `erro-mensagem.ts`).
  Mês fora de 1..12 = CHECK da coluna (a tela nunca manda).
- Mesma trava otimista `rev`/P0409 e a mesma recusa S6 (`oc_recebida_so_desmarcar`) — nada muda nelas.

### 3.3 RPC nova de leitura `opcoes_entrada_oc_tecido()` → jsonb

`{colecoes: [{id|null, nome, subcolecoes: [..]}], meses: [{ordem, rotulo}], anos: [..]}` da loja ativa (`get_user_tenant_id()`).
Coleções = OTB (todas, mesmo sem card) ∪ rótulos de texto livre dos cards que não casam com nome do OTB (comparação sem acento/caixa).
Subcoleções de cada coleção = `colecao_subcolecoes` (por `ordem`) ∪ `modelos.subcolecao` distintos dos cards com aquele rótulo (mesmo
casamento do `exportar_subcolecoes`). Meses por `ordem`; anos ordenados. DEFINER, STABLE, EXECUTE só `authenticated`/`service_role`,
sem portão de módulo (mesma decisão do `opcoes_colecao_modelos`). Uma chamada só, sem o teto de 1000 linhas do PostgREST.
**O rótulo da coleção dos cards sai CHAMANDO o helper `_modelo_colecao_rotulo(tenant, colecao_id, colecao)`** (DEFINER) — nunca uma 4ª cópia
da regra (hoje ela existe em 3 textos SQL + TS, com anti-drift `bk-f2-opcoes-colecao`). Consequência de volta: o `_down` desta frente (que apaga
a RPC) roda ANTES de `supabase/rollback/20261103120000_mod_kanban_colecao_down_drop.sql`, que recusa enquanto alguma função citar o helper.
Não citar o helper em comentário de função que não o chama (o `_down_drop` varre o `prosrc` com comentários).

### 3.4 Tela — o campo e as sugestões

- **Onde:** `OcTecidoForm.tsx`, logo **acima** de "Observações de Entrega", largura total (`sm:col-span-2`), rótulo "Entrada". `Input` de
  uma linha (componente novo `src/components/oc-tecido/EntradaField.tsx`; lógica pura em `src/lib/entrada-sugestoes.ts`, com teste unitário).
- **Gatilho:** a cada tecla, pega o trecho que está sendo digitado = o **maior final do texto até o cursor (até 3 palavras)** que é começo
  de algum candidato, comparando **sem acento e sem caixa** (`semAcento`). Ex.: "…mês de N" → Novembro; "…coleção R" → Resort 27; "…Resort 2"
  → Resort 27. Casa no começo do nome ou no começo de qualquer palavra dele ("27" acha "Resort 27"). Trecho vazio = lista fechada.
- **O que entra na lista** (até 8, agrupados com cabeçalho pequeno Coleção / Subcoleção / Mês / Ano):
  coleções (3.3); **subcoleções só da coleção já escolhida** e só depois de escolher a coleção; meses — casa pelo nome da loja **e** pelo
  nome em português da ordem (loja French: digitar "N" sugere "11 (Novembro)"; grava a ordem 11, escreve o rótulo da loja); anos da loja.
- **Escolher:** clique, ou ↑/↓ + Enter/Tab. Troca o trecho digitado pelo nome completo + espaço e grava o dado no rascunho. Esc fecha.
  Enter com a lista fechada não faz nada (não salva a OC).
- **Chips de confirmação** logo abaixo do campo: "Coleção: Resort 27 · Subcoleção: R1 · Mês: Novembro · Ano: 2027", cada um com ×
  (tira só o dado; o texto fica). Mostra a quem lê o que vai virar filtro.
- **Apagar a palavra tira o dado:** a cada mudança do texto, para cada dado escolhido, confere se o rótulo dele ainda aparece no texto
  como palavra inteira (sem acento/caixa); se não aparece, limpa aquele dado (e a subcoleção cai junto com a coleção).
- A lista é posicionada dentro do Sheet: se usar `Popover`, aplicar o conserto de rolagem dentro de Sheet
  (`overscroll-contain touch-pan-y` + `stopPropagation` de wheel/touch + teto `max-h-[min(60vh,…)]`, como em `MoverEtapaMenu.tsx`).
- Quem só vê a OC: campo somente leitura, chips sem ×.

### 3.5 Salvar, rascunho e colaboração

- `Draft` ganha **uma** chave `entrada: { texto, colecao_id, colecao, subcolecao, mes, ano }` (objeto). Assim o `touched` e o `mergeDraft`
  tratam a Entrada como **um campo só** (`igual()` de `src/lib/colab/merge.ts:81` compara objetos por estrutura, chave a chave — o mesmo
  que já vale para `nfs`/`parcelas_recebimento`): 2 pessoas mexendo ao mesmo tempo = 1 conflito "Entrada" (nunca o texto de uma com a coleção da
  outra). `draftFromOc` monta o objeto e o rascunho vazio de OC nova (`shared.ts:152`) ganha `entrada` com tudo vazio/null; o payload achata nas 6 chaves, **sempre presentes** (`null` limpa). `ROTULO_CONFLITO.entrada = "Entrada"`.
  O retry do P0409 (`retry-p0409.ts`) não muda (já é genérico sobre o `Draft`).
- Nada grava antes do Salvar (staging); o "há mudanças" do Sheet passa a contar a Entrada.

### 3.6 Filtro na lista de OCs de Tecido

`FilterButton` ganha 4 filtros multi: "Entrada · Coleção" (pelo rótulo), "Entrada · Subcoleção", "Entrada · Mês", "Entrada · Ano"
(`useFilterState("oc-tecido", …)`; opções da 3.3). Mês e ano filtram no servidor (`.in`); coleção/subcoleção no cliente pelo rótulo (a
consulta já traz as OCs da aba; select passa a embutir `colecoes!entrada_colecao_id(nome)`). Entram na `queryKey`.

### 3.7 Exportar › Tecido

5 chaves novas no fim do `v_catalogo` (grupo Compras): `oc_entrada` "Entrada", `oc_entrada_colecao` "Entrada · Coleção" (rótulo),
`oc_entrada_subcolecao`, `oc_entrada_mes` (rótulo da loja), `oc_entrada_ano`. Valor **só nas linhas de pedido** (`_linha='pedido'`, com e sem
Mês/Ano); nas outras linhas, null — mesmo comportamento do "Nº do pedido". O gatilho do modo por pedido não muda. Espelho no front em
`campos-por-tipo.ts` (+ anti-drift `exportar-campos-por-tipo`). **O filtro por Entrada no Exportar depende da Pergunta 1.**

### 3.8 Impressão

Nos 2 montadores (`:193` e `:1171`), bloco novo `{ titulo: "Entrada", texto }` **antes** de "Observações de entrega" (mesma ordem do Sheet).
Só o texto; vazio = o bloco não aparece (como as observações hoje).

### 3.9 Auditoria (regra do dono: toda ação com autor)

Já coberta pelo gatilho `audit_ocs_tecido`: criar a OC ou mudar a Entrada no Salvar grava em `audit_log` quem, quando e `{de, para}` de
cada coluna que mudou. Só falta legibilidade na tela: `src/lib/audit-legivel.ts` ganha rótulos (`entrada` "Entrada", `entrada_colecao`
"Entrada · Coleção", `entrada_subcolecao`, `entrada_mes` mostrado pelo nome em português da ordem — lista fixa Janeiro..Dezembro, como o Exportar já faz (`v_meses_pt`), sem consulta —, `entrada_ano`) e `entrada_colecao_id` vai para os
ocultos (o nome já aparece em `entrada_colecao`).

### 3.10 Manual

`src/lib/manual/conteudo/entrada-saida.ts`, seção "1. Pedido": campo "Entrada" (o que é, como as sugestões funcionam, chips, apagar a
palavra tira o dado, para que serve o filtro). `outros.ts` (Exportar): as 5 colunas de Entrada e onde aparecem.

## 4. Migrations e ordem de deploy (banco antes do site)

- `20261231250000_oc_tecido_entrada.sql` — ADD COLUMN ×6 + CHECK + FK; `_salvar_oc_tecido_core(5)` regenerado por script sobre o texto vivo
  (guarda md5: ANTES `c2235ef6…` ou DEPOIS = reaplicação; outro = P0001 e nada muda); `opcoes_entrada_oc_tecido()` + ACL; pós-condição.
  ⚠️ ADD COLUMN = AccessExclusive em `ocs_tecido` até o COMMIT → cabeçalho de travas igual à `20261002100000` (`lock_timeout`/
  `transaction_timeout`), **horário calmo**. Sem DDL de policy. Sem `GRANT UPDATE (col)` (escrita só pela RPC; SELECT já é da tabela).
- `20261231260000_exportar_tecido_entrada.sql` — `_exportar_tecidos_core` (guarda ANTES `dd8baaa5…`); mesma assinatura se a Pergunta 1 = B.
- Inversos em `supabase/rollback/`: `…250000_down.sql` **neutro** (devolve o core EXATO `c2235ef6…` — a `20261107100000_down` guarda esse md5 —
  e apaga a RPC de leitura; colunas e dados ficam); `…250000_down_drop.sql` (DROP das 6 colunas — **destrutivo**, apaga as Entradas digitadas;
  só depois do `_down`); `…260000_down.sql` (devolve o core `dd8baaa5…`). Volta LIFO: site → 260000_down → 250000_down → (opcional) _down_drop,
  tudo ANTES de qualquer inverso da E1/Exportar/S6 que guarde estes textos.
- `src/integrations/supabase/types.ts`: regenerar a partir da cópia local se der; senão (precisa `supabase login`) acrescentar à mão só as 6
  colunas de `ocs_tecido` (Row/Insert/Update) e a RPC nova — o resto do front que lê RPC nova usa `as any` (padrão do repo).

## 5. Quem mais lê/grava (mapa de impacto `observacoes_entrega` + `salvar_oc_tecido`)

| área | o que faz | decisão |
|---|---|---|
| OC Tecido (form, shared, rota) | campo, Draft, payload, impressão, filtros | muda (3.4–3.8) |
| Plan. Tecido — `FazerPedidoWizard.tsx:150` e `_plan_tecido_fazer_pedido_core` | cria OC pelo core, sem as chaves novas | **não precisa**: INSERT sem chave = Entrada vazia; preenche-se depois no Sheet |
| CQ (`CqTecido.tsx`), `apagar-tudo.ts` | usam o `salvar_oc_tecido` para itens | não precisa (só o cabeçalho ganha chaves) |
| Rolos (`criar_rolo`, rolo derivado) | OC de rolo nasce sem Entrada; listas e Exportar já pulam rolo derivado | não precisa |
| Auditoria (`fn_audit`, `audit-legivel.ts`) | registra sozinha | só rótulos (3.9) |
| Exportar › Tecido | linha por pedido | muda (3.7) |
| Integração/API, Dashboards, Relatório | nenhum lê `ocs_tecido` cabeçalho (conferido no banco) | não precisa |
| Manual | — | muda (3.10) |

## 6. Decisões do Claude, para o dono conferir

1. Apagar do texto a palavra que veio da sugestão **tira o dado** (e o × do chip tira o dado e deixa o texto).
2. No máximo **1** coleção, 1 subcoleção, 1 mês e 1 ano por Entrada — a **última** escolhida vale.
3. Subcoleção só é sugerida **depois** de escolher a coleção (e cai se a coleção sair).
4. Só vira dado o que foi **escolhido** na lista (clique/Enter); digitar "Novembro" inteiro sem escolher fica só texto — os chips mostram a diferença.
5. A Entrada é **uma** linha de texto; colunas guardam a coleção como id do OTB + nome, o mês pela ordem (1..12) e o ano como texto.
6. Na lista de OCs, os 4 filtros ficam no botão Filtros; não entra coluna nova "Entrada" na tabela.

## 7. Fora do escopo

OC Aviamento/Insumo/P. Acabado/Importado (resposta 4); preencher a Entrada sozinho a partir do Plan. Tecido (a OC do "Fazer pedido" tem
coleção conhecida — ideia para depois); coluna "Entrada" na tabela da lista; relatório/Dashboard por Entrada; o remodelamento do Exportar
› Tecido em "base plana" (pedido separado de 16/dez, decidido B, desenho próprio).

## 8. Perguntas ao dono

**Pergunta 1 — o filtro por Entrada no Exportar › Tecido entra agora ou junto da "base plana"?**
Hoje as linhas de tecido/cor/mês do Exportar mostram o total da cor (Recebido e A receber vêm do estoque, líquidos de rolo), e as linhas de
pedido somam exatamente esse total. Filtrar por Entrada obriga a recalcular essas linhas só com os pedidos daquela Entrada e a deixar em
branco as colunas de estoque e CQ (elas são da cor inteira, não de uma Entrada) — é mexer de novo no miolo do Exportar que acabou de ir ao ar.
A "base plana" (decidida B hoje) já vai refazer o Exportar › Tecido com uma linha completa por pedido; lá o filtro por Entrada é só filtrar linhas.
- **B (recomendada):** agora — Entrada no Sheet, impressão, filtro na lista de OCs e as 5 colunas de Entrada nas linhas de pedido do Exportar
  (dá para filtrar no próprio Excel). O filtro dentro do Exportar entra no desenho da base plana. ≈ 13 h.
- **A:** tudo agora, com o filtro no Exportar pelo modo acima (linhas de tecido/cor/mês = soma dos pedidos da Entrada; estoque/CQ em branco;
  sem "Ajuste de rolo"; RPC ganha o 6º argumento `_entrada jsonb`). ≈ 19 h, e parte disso é refeita na base plana.

## 9. Tamanho

Banco (colunas, core regenerado com guarda, RPC de opções, inversos, testes de integração) ≈ 4 h · Tela (campo + sugestões + chips + merge
+ impressão + filtros da lista + auditoria + Manual + testes unitários) ≈ 6 h · Exportar colunas ≈ 3 h → **≈ 13 h (B)**; **≈ 19 h (A)**.
Revisão Opus do banco e da tela à parte.

## Resposta do dono (16/dez 17h35, pelo painel)
**B** — agora só as 5 colunas da Entrada nas linhas por pedido do Exportar › Tecido; o FILTRO por Entrada dentro do Exportar fica para a frente da "base plana" (pedido já anotado). Nenhuma pergunta aberta.
