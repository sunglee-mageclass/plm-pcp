# Status (Em desenvolvimento/Aprovado) + Lacrado + seção Modelista + Molde — desenho

Status: APROVADO pelo dono em 11/dez/2026 ("pode seguir, finalize essa parte e iremos para o deploy").
Entra no MESMO deploy da frente "Lançamento configurável" (branch `feat/lancamentos-atributo`).

## Intenção (palavras do dono)

- Na seção 1 do Sheet, o **Status** (hoje Em planejamento / Reprovado / Planejado): "Planejado" passa a se chamar
  **"Em desenvolvimento"** e entra **"Aprovado"**.
- Ao lado do Status, um campo **Lacrado** com Sim/Não, que **nasce Não**.
- **Por que existe:** "os produtos lacrados em sim são um sinal para o time de PCP poder começar a agir". Por enquanto o campo
  aparece só no **filtro** e no **Exportar dados**; talvez sirva para o Dashboard no futuro (conversa à parte). **Não trava nada.**
- Na seção **Desenvolvimento**, a Equipe continua igual, mas sem a opção "modelista": o modelista ganha uma **seção própria**
  com só os modelistas e um campo novo **Molde** (texto livre por enquanto; talvez vire atributo no futuro).
- **Status, Lacrado e Molde** entram nos **filtros** do Planejamento de Produto e do Desenvolvimento, e no **Exportar dados**.

## Decisões (propostas aceitas pelo dono)

1. **"Em desenvolvimento" = só o NOME de exibição** do valor gravado `planejado`; o valor no banco NÃO muda.
   - Motivo: `planejado` é exigido pelo "Enviar Ordem de Criação", a própria Ordem grava esse valor, e os Dashboards e o OTB contam por ele.
   - Toda tela/texto que mostra o status passa a dizer "Em desenvolvimento". Inclui o Relatório, que hoje mostra o valor cru
     com `initcap` ("Planejado").
2. **"Aprovado" = valor NOVO `aprovado`** em `modelos.status_planejamento`, escolhido à mão. Ele vale ONDE HOJE VALE `planejado`:
   - libera o "Enviar Ordem de Criação";
   - conta nos Dashboards (`_dashboard_colecao_core`, `_dashboard_producao_core`);
   - conta no OTB (`otb_excluir_colecao`);
   - conta em qualquer outro leitor que trate `planejado` como "passou do planejamento" (o plano mapeia TODOS: SQL vivo + front).
   - O CHECK `modelos_status_plan_normalizado_chk` só normaliza (`lower(btrim)`), então aceita `aprovado`.
   - **Ordem na lista:** Em planejamento · Em desenvolvimento · Aprovado · Reprovado.
3. **Lacrado** = coluna nova `modelos.lacrado boolean NOT NULL DEFAULT false`.
   - Na tela: Select Não/Sim na L1 da seção 1, ao lado do Status (L1 = Status · Lacrado · Estilista · Origem).
   - **Quem edita o Status edita o Lacrado** (mesma trava `planBloqueado`).
   - Nova versão (Duplicar) e Replicar: nasce **Não**. Produto existente: **Não** (o DEFAULT).
4. **Seção Modelista** = seção NOVA do Sheet, logo DEPOIS de "Desenvolvimento" (as seguintes renumeram).
   - Conteúdo: a lista de modelistas (Adicionar/Remover; 2+ modelistas permitidos, como hoje) e o campo **Molde**.
   - **Os modelistas continuam gravados em `modelo_colaboradores` com `tipo='modelista'`.** A seção só mostra/edita as linhas
     desse tipo; o bloco Equipe passa a mostrar as linhas dos OUTROS tipos e tira "modelista" do select de tipo.
   - Os modelistas já cadastrados aparecem sozinhos na seção nova; nenhum dado migra.
   - O requisito de kanban "Modelista definido" e a contagem por tipo NÃO mudam.
   - **Quem edita a Equipe edita a seção Modelista e o Molde** (mesma trava do Desenvolvimento), com a mesma visibilidade da Equipe
     (o card de revenda segue a regra da Equipe).
5. **Molde** = coluna nova `modelos.molde text` (NULL = vazio; texto livre com trim; vazio grava NULL). Um por produto.
   Nova versão (Duplicar) COPIA o Molde; Replicar (Plan. Tecido) nasce vazio.
6. **Filtros:**
   - Planejamento de Produto (já tem Status): + Lacrado (Sim/Não) + Molde.
   - Desenvolvimento: + Status + Lacrado + Molde.
   - O filtro de Molde é multi-seleção dos valores que EXISTEM nos cards (igual aos outros filtros de texto livre).
   - Seguem o padrão `useFilterState`/FilterButton já usado nas duas telas.
7. **Exportar dados:** 3 colunas novas, SÓ LEITURA (também na Visão Geral):
   - **Status**, com os nomes da tela;
   - **Lacrado** (Sim/Não);
   - **Molde**.

   Vêm do servidor (`_exportar_produtos_core`), como as outras.
8. **Relatório:** a dimensão de Status mostra os nomes da tela (Em planejamento / Em desenvolvimento / Aprovado / Reprovado).
9. **Manual** atualizado no mesmo lote (seção 1: Status e Lacrado; seção Modelista; filtros; Exportar).
10. **Auditoria/histórico:** os campos novos aparecem com rótulo legível ("Lacrado", "Molde").

## Fora (não fazer)

- Lacrado travar edição, virar requisito de kanban ou aparecer em Dashboard: FUTURO, conversa à parte.
- Molde como atributo/lista cadastrada: FUTURO.
- Integração/API e Importar: não mudam. Lacrado/Molde/Status NÃO entram na API.
- Mudar o valor gravado `planejado`: NÃO (só o nome).

## Restrições

- **Mapa de impacto obrigatório** (regra do dono), com `ferramentas/mapa-impacto.py` sobre `status_planejamento`,
  `'planejado'`, `modelo_colaboradores`/`modelista`. Todo leitor listado e decidido.
- **Banco:**
  - migration NOVA (`20261230110000_…`), com `_down` neutro e `_down_drop` separado;
  - guarda de md5 "antes" nas funções que muda;
  - aplicada DEPOIS da `20261230100000` (Lançamento) e ANTES do site;
  - `ADD COLUMN` em `modelos` = AccessExclusive por instantes → horário calmo, que já é exigido pelo deploy.
- **A cópia local está ATRÁS da produção** (faltam 8 migrations do fechamento 50º). Toda guarda de md5 "antes" tem de ser o
  texto da PRODUÇÃO. Provar pela migration mais recente do repo que define a função, como no M9 da rodada anterior. Se a cópia
  divergir, gerar a partir do arquivo do repo e registrar.
- **Ordem LIFO da volta:** o `_down` desta migration ANTES do `20261230100000_down`.
- Padrões de UI do sistema; mobile empilha.

## Approaches

Um caminho só faz sentido:
- colunas novas em `modelos` + a lista existente `modelo_colaboradores` filtrada por tipo;
- "Aprovado" ensinado aos 3 leitores SQL de `planejado` e aos gates do front.

Alternativas descartadas:
- (a) renomear o valor `planejado` → `em_desenvolvimento`: mexe em dados, histórico, Dashboards, OTB, Integração e
  kanban sem ganho para o dono;
- (b) tabela nova para modelistas: quebraria o requisito "Modelista definido" e o histórico da Equipe;
- (c) Molde como atributo cadastrado agora: o dono pediu texto livre por enquanto.
