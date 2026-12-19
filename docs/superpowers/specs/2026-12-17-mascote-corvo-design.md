# Corvo do Sheet — mascote que diz o que falta para o card seguir

**Data:** 17/dez/2026 · **Pedido do dono:** sessão de 17/dez (tarde) · **Estado:** APROVADO pelo dono (17/dez ~18h) com divisão em 2 fases (§0)
**Mockup aprovado (direção A — Geométrico):** https://claude.ai/artifact/Mpm9gJDJ753bUFN7q271DQ
**Memória:** `project_mascote_sheet`

## 0. Fases (decisão do dono, 17/dez ~18h)

- **Fase 1 — o corvo no Sheet (construir agora; sobe no deploy SEGUINTE ao do LOSS + foto, que não esperam):**
  tudo do §5 EXCETO §5.6. Destinos = o padrão do §5.1 (todas as colunas à frente + as manuais, menos a atual).
  Banco: só a função de permissão (§5.5) — migration só de catálogo, sem DDL.
- **Fase 2 — "depois desta coluna, pode ir para…" na Config da Loja (§5.6):** 2 colunas novas em `tenant_config`
  (DDL), nova `salvar_config_loja`/`reset_loja`. O corvo passa a usar a lista configurada.

## 1. Por quê

O Sheet do produto (Planejamento/Desenvolvimento) tem muitos campos e o usuário não sabe o que falta para o card
andar no kanban — nem para qual coluna ele pode ir, porque o card pode pular etapas (ir direto para Aprovado,
Cadastro de modelo…) ou sair do fluxo (Ajuste, Standby, Cancelado). Hoje a única pista é a linha discreta
"→ Próxima: X — falta: Y" (`proximaEtapa`, só card automático) e os avisos âmbar "falta …" por seção.

O corvo é a cara amigável dessa informação: avisa sozinho, explica quando pedem, leva até o campo e, quando a
pessoa não pode resolver, diz quem pode.

## 2. Metas, não-metas, anti-metas

**Metas**
- Mostrar, para o destino que a pessoa quer, tudo o que falta — com a MESMA conta do kanban (nunca divergir do quadro).
- Levar até o campo (voo + abrir seção + rolar + circular).
- Dizer quem tem permissão quando a pessoa não tem.
- Deixar a loja dizer, por coluna, para onde o card pode ir depois (só orienta).

**Não-metas (agora)**
- Claude/IA de verdade — entra no FINAL (Dep. J, `project_claude_no_sistema`), falando "pela boca" do corvo. O
  desenho deixa a fala do corvo numa camada separada para isso.
- Notificar a pessoa com permissão (botão "avisar fulano") — só quando houver sistema de notificações.
- Nova trava de movimento no kanban.

**Anti-metas (seria fracasso mesmo funcionando)**
- Corvo chato: falar enquanto a pessoa digita, repetir o mesmo aviso, abrir janela sozinho.
- Corvo mentiroso: dizer que falta algo que o quadro não exige, ou o contrário.
- Expor dados de permissão de outros usuários além do NOME de quem pode resolver.

## 3. Decisões do dono (travadas)

| # | Decisão |
|---|---|
| D1 | Só regras do sistema agora (A); Claude no final. |
| D2 | Canto **inferior ESQUERDO** do Sheet do produto. |
| D3 | Fala sozinho 1× ao abrir o card se faltar algo (balão some em segundos) → depois quieto com contador → volta a falar após Salvar se algo mudou → nunca enquanto digita. |
| D4 | Clique no corvo → "Precisa de ajuda?" → Sim → lista do que falta. |
| D5 | Clique num item da lista → o corvo "acompanha" no Sheet e circula o campo. |
| D6 | Sem permissão: **"Você não tem permissão para esse campo, mas Gleice tem, pede para a Gleice!"** — repete o NOME (o sistema não sabe o gênero). 2+: "…mas Gleice ou Marina podem, pede para uma das duas!". |
| D7 | "Próxima etapa" não é a próxima coluna: há vários destinos possíveis. |
| D8 | Config da Loja ganha, por coluna, **"depois desta, pode ir para…"** (colunas selecionáveis). |
| D9 | Com 2+ destinos o corvo **pergunta** "para qual coluna você quer levar o card?". |
| D10 | A lista "pode ir para" **só orienta** — a trava continua sendo a dos requisitos de entrada que já existem. |
| D11 | Visual: **corvo A, Geométrico** (facetas, azul-marinho do sistema, olho âmbar = cor dos avisos "falta"). |
| D12 | O corvo também transmite o "Para enviar, falta: …" do botão de enviar à Explosão (§5.8). |
| D13 | Silenciar: na janela "Posso ajudar?" (aberta ao clicar no corvo) há a opção **Silenciar** (§5.3). |

## 4. Caminhos considerados

1. **Só regras do sistema (ESCOLHIDO, D1):** rápido, sem custo por uso, sempre fiel ao quadro.
2. Claude por trás desde já: conversa livre, mas depende do Dep. J e tem custo por uso — adiado.
3. Corvo adivinha o destino pelo que está preenchido e fala de um só: descartado (às vezes erraria → corvo mentiroso).

## 5. Como funciona

### 5.1 Destinos possíveis
- Fonte: nova config por loja `kanban_transicoes: { [coluna]: string[] }` (D8). Coluna sem entrada = **todas as
  colunas à frente** no fluxo do modelo + **todas as colunas manuais** do fluxo (onde quer que estejam no board),
  menos a atual. Card parado numa coluna manual (Standby/Ajuste/Reprovado) sem entrada configurada = todas as
  colunas do fluxo menos a atual (nenhuma loja precisa configurar para começar). *(Chamada do Claude.)*
- Para comprados (PA/PI) vale o fluxo próprio de revenda (`revenda_kanban_colunas`/`revenda_kanban_requisitos`);
  `kanban_transicoes` vale para os dois fluxos (uma coluna fora do fluxo do modelo é ignorada).
- Dois grupos na lista:
  - **Seguir em frente** = destinos COM requisitos; para cada um, o que falta = `faltandoPara(input, destino)`
    (`src/lib/kanban-auto.ts:169`, mesma conta do quadro, cascata + exceções). Ordenados do que falta menos; ★ no
    primeiro.
  - **Mover à mão** = destinos SEM requisitos (`colunaManual`): Ajuste/Standby/Cancelado… O corvo só lista; nunca
    sugere sozinho.
- `reprovado` segue a regra própria (`semReprovado`).
- Com a chave do kanban automático DESLIGADA, a conta usa o `podeEntrar` de hoje (espelho em `etapa-kanban.ts`).

### 5.2 Destino escolhido
- 1 destino em "Seguir em frente" → o corvo fala direto dele, sem perguntar.
- 2+ → balão ao abrir: "Este card pode seguir para N lugares. Toque em mim e me diga para onde vai!"; a janela
  pergunta "Para qual coluna você quer levar o card?" (D9).
- A escolha fica **lembrada por card e por usuário** (padrão `user_ui_prefs`/`useUiPrefs`) até o card mudar de
  coluna; botão "trocar destino".
- Destino escolhido 100% cumprido → a fala segue `destinoDrop` (`kanban-auto.ts:189`, a mesma conta do arraste):
  "Pronto! O card já está indo para X" quando o quadro move sozinho; "Pronto! Pode arrastar o card para X" quando
  precisa de arraste (coluna manual ou card fixado). *(Chamada do Claude, após a checagem do construtor.)*

### 5.3 Fala sozinho (D3)
- Ao abrir o Sheet: 1 balão (resumo curto) se faltar algo; some em ~6 s. Depois só o contador (nº de itens que
  faltam para o destino escolhido, ou para o ★ quando ainda não escolheu).
- Após Salvar: fala de novo SÓ se o número mudou ("Agora faltam só 2" / "Pronto…").
- Nunca com foco num campo de texto / enquanto digita. Nunca abre a janela sozinho.
- **Silenciar (D13):** a janela "Posso ajudar?" tem "Silenciar". Silenciado = sem balões automáticos em NENHUM card
  (vale por usuário, guardado em `user_ui_prefs`); o corvo fica no canto, mais apagado, com o contador; clicar nele
  abre a mesma janela, agora com "Voltar a falar". *(Detalhes do estado silenciado: chamada do Claude.)*
- Avisos de momento: quando a REF passa a ser exigida/visível (`refCampoVisivel`, `tenant_config.ref_exibir_status`)
  → "Agora é hora de escrever a REF."

### 5.4 Ir até o campo (D5)
- Cada condição do catálogo (`src/lib/kanban-condicoes.ts`) já tem `secao` (accordion do Sheet). O corvo: fecha a
  janela → abre a seção → rola até o alvo → anel tracejado âmbar pulsando ~3 s → corvo volta ao canto.
- Alvo = o campo quando a condição é um campo; a seção/botão quando não é (ex.: "Aprovação de custo", "Peça teste
  aprovada", "Enviado à Explosão").
- Precisa de um mapa condição → alvo no DOM (ex.: `data-corvo-alvo="<key>"` nos campos/botões). Condição sem
  alvo marcado cai no cabeçalho da seção.
- Condições que se resolvem em OUTRA tela (`cq_confirmado`, `cq_liberado`, `servico_finalizado`,
  `direcionamento_feito`, `enviado_para_pcp`, `separar_enviar_preenchido`, `grade_cortada_lancada`, `lancado`…):
  aparecem na lista com o nome da tela e um link "abrir <tela>" (sem voo). O catálogo ganha um tipo de alvo por
  condição: `campo` | `secao` | `outra_tela` (+ rota) | `texto`. *(Chamada do Claude.)*

### 5.5 Permissão (D6)
- Por ITEM, não pelo card: quem edita o card pode não poder aprovar custo (`producao_servico_aprovacao`), ver
  custo (`criacao_planejamento:custos`) etc. (`src/lib/permissions-catalog.ts`).
- "Você pode preencher" só quando o usuário tem a permissão do item **E** o campo está editável agora (o corvo lê o
  mesmo estado de travas do Sheet: `permissoes-sheet.ts` — `planBloqueado`/`devBloqueado`/`compartilhadoBloqueado`,
  trava da Integração, Explosão enviada, Reprovado, etapa da REF). Sem permissão → frase D6. Com permissão mas
  travado por outro motivo → o corvo diz o motivo ("travado porque já foi enviado à Explosão"), nunca "pede para…"
  (senão mente). *(Chamada do Claude, após a checagem do construtor.)*
- Quem citar: até 3 usuários ativos da loja com a permissão (admins da loja contam; super admin da plataforma NÃO).
  A regra "1º o responsável nomeado no card" SAIU: modelista/estilista/piloteiro são `colaboradores` (só nome), sem
  vínculo com usuário do sistema. *(Chamada do Claude.)*
- Usuário comum não lê permissões dos outros → **1 função nova no banco** (SECURITY DEFINER) que recebe
  (modelo, lista de condições) e devolve só `{condicao: [nomes]}` da MESMA loja. O mapa condição → permissão fica
  DENTRO da função (não vem do cliente), e ela confere no servidor que as condições pedidas estão de fato pendentes
  naquele card (recalculando pelo core do kanban) — senão qualquer usuário enumeraria quem tem cada permissão.
  Condição de outra tela → permissão da página daquela tela.
- Quem só pode ver o card também vê o corvo (a fala vira "pede para…").

### 5.6 Config da Loja (D8)
- No diálogo de requisitos de cada coluna (o mesmo `RequisitosStatusDialog` usado em `admin/configuracoes.tsx`),
  um bloco "Depois desta coluna, pode ir para:" com checkboxes das colunas do board (e do fluxo de revenda no
  bloco dos comprados). Vazio = todas à frente.
- Grava em **2 colunas novas** de `tenant_config` (`kanban_transicoes` e `revenda_kanban_transicoes`, uma por fluxo,
  como `kanban_requisitos`/`revenda_kanban_requisitos`) — NÃO dentro de `status_kanban` (que passa pela chave do
  kanban e pelo recálculo). Consequências: migration com DDL (trava curta em `tenant_config`, horário calmo, kit),
  nova versão de `salvar_config_loja` (lista `COLUNAS_PAGINA`) e `reset_loja`, entrada na lista de colunas
  colaborativas. Quem salva fica na Auditoria (regra do dono). *(Chamada do Claude.)*
- Só orienta (D10): nada muda no arraste nem no Select de status.

### 5.7 Visual (D11)
- Corvo A do mockup como SVG inline com tokens do tema (claro padrão + escuro). Botão redondo 64 px, contador
  âmbar, balão com seta. `prefers-reduced-motion` = sem voo/pulso (só rola e destaca).
- Mobile: corvo menor (48 px) acima da barra de ações; balão ocupa a largura útil.

### 5.8 Pendências que não são coluna do kanban (pedido do dono, 17/dez ~16h45)
O corvo também transmite as mensagens de "falta" que o Sheet já calcula fora do kanban — com a mesma fonte, sem
recalcular:
- **Enviar à Explosão:** hoje o Sheet mostra "Para enviar, falta: 1 variante em cada tecido/forro/entretela
  selecionado, Data Desenho Técnico, ao menos 1 piloteiro com data" (`pendenciasEnvioExplosao`). O corvo passa a
  falar isso (e leva até cada item).
- **Antes da Ordem de Criação** (card ainda fora do kanban, `derivavel = false`): fala o que falta para enviar a
  Ordem (`statusLiberaOrdem`). *(Chamada do Claude, mesma ideia do pedido.)*
- **Lançar:** os bloqueios do Lançar (`bloqueiosLancar`). *(Chamada do Claude.)*
- Card lançado: corvo quieto (sem contador). Dialog de card NOVO: sem corvo (só no Sheet de card existente).
  *(Chamadas do Claude.)*
- Quando há mais de uma pendência ao mesmo tempo (ex.: Explosão + destino do kanban), a janela mostra cada uma
  como um bloco ("Para enviar à Explosão", "Para ir para X"); o balão fala da que destrava o próximo passo do card.

### 5.9 Camada de fala (preparo do Claude)
- Toda frase sai de uma função pura `falaDoCorvo(estado) → {balao, lista, acoes}`; o componente só desenha. No
  Dep. J, o Claude troca/estende essa camada sem mexer no desenho.

## 6. Restrições

- Nunca recalcular requisito fora de `kanban-auto.ts`/`kanban-condicoes.ts` (anti-drift existente).
- Tema claro padrão; padrões de UI do repo (Sheet, PageActionBar, tokens).
- Banco: 1 migration (2 colunas novas em `tenant_config` + função de permissão + nova versão de `salvar_config_loja`
  e `reset_loja`), testes na cópia local em txn revertida; produção só pelo kit com liberação.
- Manual atualizado junto (regra impacto cruzado + Manual).
- Toda gravação nova (a config) com autor/hora na Auditoria.

## 7. Fica com quem construir

- Tempo exato do balão, animação do voo, textos de tooltip.
- Nome da chave nova em `tenant_config` e da função de permissão.
- Onde exatamente pôr os `data-corvo-alvo` (por seção) e o fallback.
- Divisão em tarefas e ordem.

## 8. Fora deste desenho / com o dono


- Posição na fila de deploys (A–J) — o dono decide.
- Notificação "avisar fulano"; Claude (Dep. J).
