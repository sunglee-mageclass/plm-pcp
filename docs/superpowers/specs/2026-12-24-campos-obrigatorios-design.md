# Campos obrigatórios em 2 níveis — desenho (Deploy E, item a)

Data: 24/dez/2026 · Branch: `deploy-e/integra` (nasceu de `mural/integra` `82dfa744`, código no ar = 69º).
Levantamentos do sistema atual: `PLM + Criação/estudos/deploy-e/levantamento-A.md` e `-B.md` (iguais; os números de linha abaixo vêm deles).
Memória: `project_campos_obrigatorios_superadmin`.

## 1. Intenção e porquê

Hoje um card pode andar pelo kanban e ser salvo com dados de cadastro faltando (NCM, categoria, composição…). Isso chega a PCP, CQ e Lançar
sem os dados que esses setores e o ERP precisam. O dono quer que cada loja exija esses dados a partir de um ponto do fluxo.

Palavras do dono (23/dez): "o super admin define quais campos serão, e quem tem acesso ao configuração da loja, define em qual coluna será
necessário o preenchimento desses dados". Desde 16/dez: "campo obrigatório vazio TRAVA o Salvar do card/cadastro" e "a partir de qual etapa do
kanban os campos serão obrigatórios". Motivo dado em 24/dez: "sem esses dados nem vão poder passar para a fase do PCP, CQ, lançar etc".

## 2. Decisões do dono (não reabrir)

| # | Decisão | Quando |
|---|---|---|
| D1 | 2 níveis: o **super admin** escolhe QUAIS campos podem ser obrigatórios; **quem acessa a Config da Loja** escolhe EM QUAL COLUNA do kanban cada um passa a ser exigido. | 23/dez |
| D2 | Vazio **trava o Salvar** do card a partir dessa coluna. | 16/dez |
| D3 | Separado dos requisitos do kanban e dos obrigatórios da Integração (mecanismos próprios, cada um com sua configuração). | 23/dez |
| D4 | Opção **A**: o card **entra** na coluna normalmente mesmo com o campo vazio; dali em diante o Salvar fica travado até preencher. Cards que já estão adiante caem nisso na próxima edição. Quem quiser impedir a ENTRADA marca o mesmo campo também como requisito do kanban (mecanismo que já existe). | 24/dez |
| D5 | Opção **A**: a trava vale **só nas telas que editam os dados do produto** — Sheet do Planejamento, Desenvolvimento, Produto Acabado, Produto Importado, Editar em massa. Explosão, PCP, CQ e Lançar **continuam funcionando**. Mover o card no kanban continua funcionando **salvo o que a D9 diz** (o card não avança com obrigatório vazio); o envio ao PCP segue a R1 e a R4(a). | 24/dez (ajustada pela D9 e pela R1 no mesmo dia) |
| D6 | Um **liga/desliga** para o botão **"Enviar para PCP"** (envio à Explosão) também exigir os campos obrigatórios. | 24/dez |
| D7 | Opção **A**: a trava fica **no banco** (pega qualquer caminho de salvar) e a **tela avisa antes**, mostrando quais campos faltam. | 24/dez |
| D8 | Salvar com várias pessoas: cada uma salva só os campos que mexeu (já é assim hoje, merge 3-vias por campo tocado). E, nas palavras do dono: "no momento em que entrou na coluna que os campos são obrigatórios, não adianta preencher coisas que não são obrigatórias, não vai salvar". | 24/dez |
| R1 | **D6, qual botão: os DOIS.** O liga/desliga trava no "Enviar à Explosão" do Sheet E confere de novo no "Enviar para PCP" da tela Explosão. Objetivo: nada chega ao PCP incompleto. Resposta à revisão do plano. | 24/dez |
| R2 | **Lista tipo Excel do Planejamento: trava DURA.** Ali só salva se nenhum obrigatório ficar vazio. No Sheet e nas outras telas de D5 continua a D8 (salva quem só mexe em obrigatórios, mesmo que não todos). Resposta à revisão do plano. | 24/dez |
| R3 | **Corrigir um obrigatório que já tinha valor, com outro ainda vazio: SALVA.** "Só mexe em obrigatório" inclui corrigir valor existente, não só vazio → preenchido. Resposta à revisão do plano. | 24/dez |
| D9 | "Não vai conseguir sair da coluna do kanban se não preencher os campos obrigatórios." **Obrigatório a partir da coluna X vira, sozinho, requisito para SAIR dela:** o card não avança (arrastando, pelo kanban automático nem movendo vários de uma vez) enquanto houver obrigatório vazio da coluna atual ou das anteriores. Não se configura duas vezes. Voltar para coluna anterior continua livre; card sem etapa (C11) e Reprovado (C6) seguem as regras já escritas. Altera a D5 só neste ponto. | 24/dez |
| R4 | **(a) O "Reenviar para PCP" da Explosão TAMBÉM confere os obrigatórios**, como o 1º "Enviar para PCP" (produto já no PCP, refazendo a baixa). Motivo do dono: "se alguém tirou, não fica pronto para seguir". Segue o mesmo liga/desliga da D6/R1. **(b) O corvo do Sheet avisa o obrigatório que falta:** como a D9 faz do obrigatório um requisito para sair da coluna, ele entra na lista "o que falta para o próximo passo" do corvo como item "Preencher: <campo>", clicável, voando até o campo, com a regra de permissão por item que o corvo já tem. O corvo continua só orientando: não grava, não move, não trava. | 24/dez (~12h50) |
| R5 | **Só o botão "Reenviar para PCP" confere os obrigatórios; o Salvar comum da Explosão continua livre** (D5), mesmo quando refaz a baixa de estoque de um produto já enviado. Resposta "B" do dono à pergunta da 3ª revisão do plano (a versão anterior fazia esse Salvar conferir, por usar o mesmo comando do Reenviar). O 1º "Enviar para PCP" continua conferindo (R1/R4). Para o banco distinguir os dois, o botão manda um sinal próprio (detalhe no plano, Task 6). | 24/dez (~13h10) |
| R6 | **Coluna manual pode ser escolhida no "A partir de"** (resposta "B" do dono ao ponto 14 do plano). Quando o campo é exigido a partir de uma coluna manual (sem requisito do kanban, ex.: Stand By) e o card anda pelo kanban automático, ele **para na última coluna automática antes dela**: não é gravado na coluna manual, não fica preso à mão, e volta a andar sozinho quando o campo for preenchido. Sem coluna automática antes, fica onde está. Card que alguém arrastou à mão segue a D9 sem mudança. | 24/dez (17h20 UTC) |

R1, R2, R3, R4, R5, R6 e D9 são posteriores ao texto das seções 3, 6.5 e 6.6 e **prevalecem sobre elas onde conflitarem** (em especial: a R4(a) estende a 6.6 ao reenvio, e a R5 limita essa extensão ao botão "Reenviar para PCP", deixando o Salvar da Explosão livre como manda a D5; "mover o card continua funcionando" da D5/6.5, a não-meta "não mexe em mover", o botão único da 6.6 e a frase de C12 sobre caminhos fora das 5 telas, que não vale para a Lista tipo Excel). O plano traz o detalhe em 7.3, 7.5, 7.5b e 7.7, a R4(b) na Task 10C e a R6 em 7.7 (item "Teto em coluna manual").

## 3. Metas, não-metas, anti-metas

**Metas**
- Super admin marca, por loja, a lista de campos que podem ser obrigatórios.
- Quem acessa a Config da Loja escolhe, para cada campo dessa lista, a coluna a partir da qual ele é exigido (ou deixa sem coluna = não exige).
- Salvar o card numa das telas de D5, com o card na coluna escolhida ou depois dela e o campo vazio → recusa com a lista do que falta.
- "Enviar para PCP" recusa quando o liga/desliga estiver ligado e faltar campo (D6).
- Nenhum caminho de gravação das telas de D5 escapa (D7).

**Não-metas**
- Não mexe nos requisitos do kanban (mover) nem nos obrigatórios da Integração/Exportar.
- Não bloqueia ações operacionais de outros setores (D5).
- Não cria tipo de dado novo para os campos nem catálogo novo de campos (ver C1).

**Anti-metas (seria fracasso mesmo funcionando)**
- Travar o motor do kanban automático, a fila de recálculo, a colaboração (`rev`), Lacrado, Lançar ou qualquer gravação do sistema que não seja uma pessoa editando os dados do produto.
- Um card ficar sem saída: a pessoa precisa SEMPRE conseguir preencher o campo que falta e salvar (a trava não pode impedir o próprio preenchimento).
- Quem administra a loja conseguir mudar a lista do super admin por qualquer caminho (hoje a RLS `tenant_update` de `tenant_config` deixa o admin da loja fazer UPDATE cru — levantamento A, item 7).
- Mensagem genérica de erro. A pessoa tem que ver QUAIS campos faltam, com o nome que aparece na tela.

## 4. Restrições do projeto

- Regras gerais: `plm-pcp/CLAUDE.md`; ler `docs/regras/kanban.md`, `config-da-loja.md`, `planejamento-sheet.md`, `produto-acabado-importado.md`,
  `explosao-cad-loss.md`, `seguranca.md`, `deploys-e-volta.md`, `auditoria.md`, `colaboracao-e-carga.md`, `ui-edicao.md`.
- RPC = wrapper + `_core`; REVOKE de PUBLIC/anon/authenticated (invariante 9). Mensagem de `RAISE` só ASCII, traduzida em `erro-mensagem.ts`.
- Toda configuração gravada deixa autor e hora na Auditoria.
- Migration testada só na cópia local; inverso em `supabase/rollback/`; produção só pelo kit, com liberação do dono.
- Mudou regra de negócio: atualizar o Manual (`src/lib/manual/conteudo/`) e o arquivo de regras da área.
- Staging: nada grava antes do Salvar.

## 5. Abordagens consideradas

| | Abordagem | Troca | Escolha |
|---|---|---|---|
| A | Trava no **banco** (verificação ao gravar nas tabelas do produto) + aviso na tela antes de salvar | Mais trabalho; cobre todos os caminhos, inclusive UPDATE direto em `modelos` | **Escolhida pelo dono (D7)** |
| B | Trava só na tela | Rápido; quem salvar por outro caminho escapa | Recusada |
| C | Verificação dentro de cada RPC de salvar | Não cobre os UPDATEs diretos (Planejamento `PlanejamentoDetail.tsx:1396`, Desenvolvimento `ModeloDetailPanel.tsx:2028/2211`, Editar em massa `BulkEditDialog.tsx:158`) | Descartada |

## 6. Como funciona (o que o dono decidiu + chamadas minhas, marcadas C#)

### 6.1 Catálogo de campos
- **C1 (minha chamada):** os campos escolhíveis são as condições de `CONDICOES` (`src/lib/kanban-condicoes.ts:57`, 61 hoje) — a mesma lista
  "todos os campos do Sheet" dos requisitos do kanban. Motivo: o sistema já sabe dizer, no cliente e no banco (`_avaliar_condicoes_kanban_core`),
  quando cada uma está cumprida, e já sabe quais não valem para PA/PI (`REVENDA_COND_NA` / `_kanban_cond_na_comprado()`). Dono foi avisado e não
  recusou.
- **C2:** o super admin só enxerga para marcar as condições que são **dado do produto** (módulos `planejamento` e `desenvolvimento`); as de
  processo (`cad`, `explosao`, `servicos`, `cq`, `direcionamento`) ficam de fora, porque são resultado de outros setores e travariam o Salvar por
  algo que a tela de D5 não consegue preencher (anti-meta "sem saída"). O construtor confere a lista final condição a condição e a escreve no plano.
- PA/PI ignoram as condições que não se aplicam a comprados (mesma regra dos requisitos).

### 6.2 Nível 1 — super admin
- Lista por loja, guardada fora do alcance de quem administra a loja (nova tabela ou chave protegida; o construtor escolhe — ver 7).
- Só `is_super_admin()` grava; a loja lê. Fica na Config da Loja num bloco que só o super admin vê, no padrão do bloco escondido "Integração com
  ERP" (`configuracoes.tsx:1838`).
- Tirar um campo da lista desliga a exigência dele na loja (a coluna escolhida pela loja fica guardada, sem efeito).

### 6.3 Nível 2 — Config da Loja
- Quem acessa a Config da Loja vê só os campos marcados pelo super admin e escolhe, **campo por campo (C3)**, a coluna a partir da qual ele é exigido,
  ou "não exigir". Colunas: as do board da loja; para PA/PI, as do fluxo de comprados (`revenda_kanban_colunas`). **C4:** a escolha é separada por
  fluxo (próprio/PP × comprados), como os requisitos do kanban já são.
- Liga/desliga do "Enviar para PCP" (D6) na mesma seção. **C5:** nasce LIGADO (sem efeito até haver campo com coluna escolhida).
- Grava pela `salvar_config_loja` (com base/versão, como as outras chaves) e deixa autor e hora na Auditoria.

### 6.4 A régua "a partir da coluna"
- Mesma régua de `podeEnviarExplosao` / `_ref_exibir_gate`: o card está na coluna escolhida OU em qualquer posterior, pela posição no board.
  Com o kanban automático ligado, vale a posição derivada (`statusParaGate` / `_kanban_status_gate`).
- **C6:** card **Reprovado** não trava (saiu do fluxo; a régua atual já devolve "sem posição" para ele).
- **C11 (revisão do desenho):** card **sem etapa** (ainda no Planejamento, antes de entrar no kanban) **não trava** — mesma régua de `podeEnviarExplosao`/`_ref_exibir_gate`, em que status vazio nunca passa. A 1ª coluna é só onde o card aparece no board; tratá-lo como 1ª coluna travaria todo card novo na criação.
- Coluna escolhida que sumiu do board: **C7** — a exigência fica sem efeito e a Config da Loja mostra o aviso (não "cai" para outra coluna, para não travar cards de surpresa).

### 6.5 A trava (D2, D4, D5, D7)
- Dispara quando uma **pessoa** grava **dados do produto** pelas telas de D5. Não dispara em: mudança só de etapa/status, motor do kanban, fila,
  `rev`/colaboração, Lacrado, Lançar, CQ, Explosão, PCP, gatilhos do sistema.
- Avalia o estado **depois** da gravação (o que vai ficar salvo), não o de antes. Se faltar campo exigido na posição do card → recusa a gravação
  inteira com um código de erro próprio e a lista de chaves que faltam; a tela traduz para os nomes da tela.
- **Regra da gravação (D8):** com o card na coluna escolhida ou depois e algum obrigatório vazio, uma gravação PASSA quando (1) depois dela não sobra obrigatório vazio, ou (2) ela só preenche campos obrigatórios (mesmo que não todos). Qualquer outra gravação é recusada inteira, com a lista do que falta. Assim: preencher coisa não obrigatória não salva; duas pessoas preenchendo obrigatórios diferentes ao mesmo tempo não se travam (cada uma salva o seu); e a trava nunca impede o próprio preenchimento.
- **Consequência de D8 (registrada, dono pode abrir exceção se quiser):** quem não tem permissão para editar o campo que falta (permissão por seção, invariante 12) também não salva outras mudanças até alguém do outro setor preencher. Não há exceção por pessoa nem por papel (C14).
- "Só preenche obrigatórios" = todos os campos alterados na gravação pertencem a condições obrigatórias exigidas naquela posição (mais as colunas técnicas que toda gravação mexe: `rev`, `updated_at`, autor etc.). O construtor mapeia condição → colunas/tabelas no plano.
- **C12 (revisão):** caminhos fora das 5 telas de D5 **não travam**, seguindo D5 ao pé da letra: Plan. Tecido (mix, reprovar), preço de venda e Mix em massa na lista do Planejamento, Replicar PA/PI, Mural (troca de lançamento, vaga que vira card), Importar, fechamento de custo/preço e Duplicar. "Nenhum caminho escapa" (D7) vale para os caminhos de gravação das 5 telas. O construtor lista cada caminho no plano com a decisão (trava/passa) e o teste correspondente.
- **C13 (revisão):** **criar** card (Dialog de novo, Duplicar, vaga do Mural que vira card, Importar) não passa pela trava — o card nasce e só a edição seguinte confere (mesma lógica de D4).
- **C14 (revisão):** **ninguém passa por cima** da trava, nem super admin nem quem administra a loja (mesma linha do Lacrado, que nem o super admin contorna).
- **Editar em massa (C9):** se algum card da seleção ficaria travado, nada é gravado e a tela lista os cards e os campos que faltam.
- Tela: antes de enviar, calcula o que falta (mesma lista de condições do cliente) e mostra o aviso no lugar do Salvar, sem gravar.
- Cobre `modelos` (Planejamento e Desenvolvimento) e `produtos_acabados` / `produtos_importados` (PA/PI, espelho do card — invariante 13).

### 6.6 "Enviar para PCP" (D6)
- Ligado: o envio à Explosão exige **todos** os campos exigidos da loja cuja coluna o card já alcançou (**C10**: mesma régua; o envio já fica
  numa etapa adiantada, então na prática é a lista toda que a loja configurou até ali). Recusa no banco e avisa na tela, com a lista.
- Desligado: o envio ignora os campos obrigatórios (só a trava do Salvar continua).

### 6.7 Textos e Manual
- Linguagem neutra ("quem administra a loja"). Manual ganha uma seção explicando os 2 níveis, a régua, o liga/desliga e o que fazer quando o
  Salvar recusar. `docs/regras/` ganha a regra na área de kanban/config da loja.

## 7. O que fica para o construtor

- Onde guardar a lista do super admin (tabela nova com RLS só-super-admin para escrita, ou chave em `tenant_config` com trigger que recusa mudança
  vinda de quem não é super admin) — requisito: a anti-meta da RLS `tenant_update`.
- Mecanismo exato da trava no banco (trigger por coluna de dado; verificação adiada para o fim da transação; ou combinação) e como distinguir
  "pessoa editando dados do produto" de gravações do sistema — requisito: as anti-metas de 3.
- Como cada Salvar das telas de D5 se divide em chamadas (RPC + UPDATE direto + RPCs de grade/BOM/anexos) e como a regra de D8 se aplica a cada uma (a recusa tem que pegar o Salvar inteiro, sem gravar metade).
- Lista final de condições do C2.
- Forma do código de erro e tradução em `erro-mensagem.ts`.
- Testes: unit da régua no cliente; integração transacional da trava (cada tela de D5, Reprovado, PA/PI, sistema não travado, preencher passa);
  anti-drift entre a lista do cliente e a do banco.
