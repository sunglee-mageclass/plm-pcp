# Correção 2 — prova no navegador (item 7 do brief): card comprado sem cadastro + Preço obrigatório

Worktree `deploy-e`, branch `deploy-e/integra`. Debugger na porta 5199 (subiu e desceu duas vezes; 5173/5190/5191 intocadas). Banco só `127.0.0.1:54422`. Eu não mudei código.

## ⚠️ Qual código foi provado (leia antes do veredito)
O vite do Debugger serve a worktree AO VIVO, e outro agente commitou código de `src/` enquanto eu testava (`62a2ae90` às 07:00:20 e `3a786755` às 07:06:54, ambos "correção 2, rodada 1/M-3": `cadastro-antes-do-preco.ts` e `usePlanejamentoSave.ts`). Pelas horas dos prints, a primeira leva (`pi-01…04`, `pi-sem-categoria-01…03`, 06:50–06:52) rodou no código de `b6489b01`/início da rodada 1; `paB-*` (07:02) no de `62a2ae90`. **Por isso repeti PI e PI-sem-Categoria no código final** e os demais (`pa2-*`, `pa-sem-categoria-*`, `pi-sem-categoria-com-preco-*`) já tinham rodado depois de `3a786755`. **Todos os vereditos abaixo valem para o código final:** HEAD `293844da` = `src/` de `3a786755`; `git status -- src` limpo antes e depois das repetições; md5 de `usePlanejamentoSave.ts` `e58736b5…` e de `cadastro-antes-do-preco.ts` `7c4f8d3f…`, iguais antes e depois. As provas da primeira leva ficam como evidência extra (mesmo resultado).

## Veredito por caso
| caso | resultado |
|---|---|
| **PI** (card importado sem cadastro, Categoria + preço, 1 Salvar) | **PASSOU** |
| **PA** (card de revenda sem cadastro, Categoria, depois preço: 2 Salvares) | **PASSOU** (com o desvio já declarado no relatório: PA não grava o preço no MESMO Salvar) |
| **sem Categoria** (PI e PA, sem preço digitado: o caso do roteiro) | **PASSOU** (mensagem nova, nada gravado, Sheet aberto) |
| **sem Categoria, variante: PI COM preço digitado** (quem faz o que a barra pede, "Preço para venda") | **NÃO LIMPO**: mensagem antiga, sem a dica nova. Observado 1 vez, no código final (`pi-sem-categoria-com-preco-*`, 07:10, depois de `3a786755`). Cabe na intenção do item 2 do brief; a decisão é do coordenador (ver "Achados", item 1) |

## Palco
Loja de teste que já existia: **"Loja Debugger 20261227-2101"**, tenant `ca1b0a6f-1a51-496c-a349-9d98c154e579` (`debugger/palco/atual.json`; senhas não impressas). Usuário do navegador: `dbg-editor-a` (já tinha `criacao_planejamento:preco_venda`; módulos `produto_acabado` e `produto_importado` já ligados). Não rodei `palco.sh apagar`.

O que EU mexi na loja (fica para a prévia):
- `tenant_config_obrig_permitidos`: inseri `{preco_venda_preenchido}` (antes: nenhuma linha).
- `tenant_config.obrig_colunas`: antes `{"proprio":{},"comprado":{}}`; agora `comprado.preco_venda_preenchido = "em_modelagem"` (`jsonb_set`; não toquei em `status_kanban`, `user_permissions` nem no resto da config).
- Grupo **`Dbg C2 Grupo`** `0cb6a57a-e8b5-4909-901a-c23292192520` com as categorias **`Dbg C2 Categoria PI`** `5b2c3bd7-3b3d-4083-8f19-a96184560aff` e **`Dbg C2 Categoria PA`** `88e0bb07-8a76-4ba7-98f2-b5c3adbad43f` (a loja não tinha grupo nenhum, e sem grupo a decisão só chega em "pedir Categoria").
- 7 cards (Coleção "Coleção Medida Setas (estacionamento)", Sub M1, `em_modelagem`, `ordem_criacao_enviada=true`, sem `obrig_criacao_ate`, criados por SQL sem login = nunca ganham a isenção de criação):

| card | origem | id | estado final |
|---|---|---|---|
| `C2 PI com categoria` | importado | `12bf278e-3302-496e-9491-b37947949cc9` | cadastro `produtos_importados` `ec82dd2c-2723-406d-89d3-7c53e1b7ac1a`; Categoria sim; `preco_venda` 199,90; REF `DBD10000000`; rev 1→4 |
| `C2 PI final` | importado | `37673f6e-f155-4579-aa2b-319628c935de` | repetição no código final: cadastro criado, Categoria sim, `preco_venda` 199,90, REF `DBD10000006`, rev 1→4 |
| `C2 PA dois salvares` | revenda | `ca01f4e8-a70e-4bee-932e-1535326a1f9a` | cadastro `produtos_acabados` `ab362797-7c7a-48a9-8533-de0b5dedf23a`; Categoria sim; `preco_venda` 249,90; REF `DBD10000004`; rev 1→2→4 |
| `C2 PA fluxo completo` | revenda | `064b2d1b-75b5-48ba-b848-b60f27e8efc5` | só o 1º Salvar: cadastro `9bdff96d-8297-4be3-8ff6-ae992fb2707f`, REF `DBD10000003`, sem Categoria no card, sem preço (rev 2) |
| `C2 PA com categoria` | revenda | `d15d1f54-b455-4e88-931a-ed32e7b15e80` | cadastro `1be502c5-c43b-4acf-b2d9-1a5c6d6fb182`, REF `DBD10000002`, sem preço (rev 2); sobra da tentativa com deadlock (abaixo) |
| `C2 PA sem categoria` | revenda | `dfae35dc-e623-4b2b-babe-2a2f42548205` | intocado (rev 1, sem cadastro) |
| `C2 PI sem categoria` | importado | `a6908346-a217-46fd-b523-14a8c306f564` | intocado (rev 1, sem cadastro) |

## Passo a passo e prova (prints em `correcao-2-prints/`)
**Montagem conferida antes de começar:** cards em `em_modelagem`, sem linha em `produtos_*`, sem Categoria; a barra do Sheet mostrou "Campos obrigatórios nesta etapa: Preço para venda." (o Preço está exigido).

### 1) Sem Categoria — PASSOU (PI e PA)
Sheet do card, campo inofensivo sujo (Descrição), Salvar. Recusa na tela (sem ida ao servidor, 0 erros 4xx): *"Para salvar, preencha: Preço para venda. Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar."* Sheet aberto, rascunho mantido, **banco intacto** (rev 1, 0 linhas em `produtos_*`, Descrição não gravada).
Prints: `pi-sem-categoria-final-03-recusa.png` (+`-01`, `-02`; PI no código final), `pa-sem-categoria-01-recusa.png` (PA, código final); 1ª leva do PI: `pi-sem-categoria-03-pi-sem-categoria-recusa.png`.

### 2) PI — PASSOU, 1 Salvar
`C2 PI com categoria`: Grupo `Dbg C2 Grupo`, Categoria `Dbg C2 Categoria PI`, seção "6. Preço e Custos" → Preço de venda `199,90`, Salvar.
- Toast **"Produto criado no Produto Importado."**; Sheet continua aberto; REF `DBD10000000` apareceu no cabeçalho.
- Banco: 1 linha em `produtos_importados` (REF igual à do card), `categoria_principal_id` gravada, `preco_venda = 199.90`, rev 1→4. Console limpo, 0 respostas 4xx.
Prints: `pi-01-categoria-escolhida.png`, `pi-02-preco-digitado.png`, `pi-03-logo-apos-salvar.png` (toast), `pi-04-depois-de-salvar.png` (1ª leva) e, **no código final**, `pi-final-01…04` (card `C2 PI final`: mesmo toast "Produto criado no Produto Importado.", REF `DBD10000006`, banco com 1 cadastro + Categoria + `preco_venda 199.90`, rev 1→4, 0 respostas 4xx, console limpo).

### 3) PA — PASSOU, em 2 Salvares (não "no mesmo Salvar", como o relatório já avisava)
`C2 PA dois salvares` (mesma sessão do Sheet, sem reabrir):
- Antes do 1º Salvar a seção 6 só diz "Crie o produto acabado (abaixo) para definir os markups de preço." — **não há campo de preço**. `pa2-01-antes-do-1o-salvar.png`.
- **1º Salvar** (só a Categoria): cadastro criado (1 linha em `produtos_acabados`, REF `DBD10000004` = REF do card, rev 1→2); o Sheet **fica aberto**, Categoria **continua escolhida**, selo "alterações não salvas" continua, os campos de preço **aparecem** (Markup atacado/varejo, Preço atacado, Preço varejo) e o aviso diz *"Para salvar, preencha: Preço para venda. O cadastro do Produto Acabado foi criado. Agora digite o Preço e salve de novo."* `pa2-02`, `pa2-03`.
- **2º Salvar** com Preço varejo `249,90`: toast "Modelo salvo"; banco: Categoria do card gravada, `preco_venda = 249.90`, REF do card = REF do produto, rev 2→4. Console limpo, 0 respostas 4xx. `pa2-04`, `pa2-05`, `pa2-06`.
- O 1º Salvar também foi provado sozinho num 2º card (`C2 PA fluxo completo`): `paB-01…04` (mesmo resultado).

## O que atrapalhou (ambiente, não a tela) — registrar
A 1ª tentativa do PA (card `C2 PA com categoria`) recebeu **deadlock do Postgres (40P01)** em `criar_produto_no_card` e em um `GET modelo_grades`: outro agente rodava, ao mesmo tempo, `vitest` de integração (`obrig-inicio-kanban`, e o inverso/freio da 999730 e o DROP opcional da 999700) na MESMA cópia local; migrations em transação pegam `AccessExclusiveLock` em `modelos`/`produtos_acabados`/`modelo_grades`. O log do Postgres mostra a sessão do teste (`-- Inverso (FREIO) de …999730…`) contra a do app. Depois disso o meu script esperava uma janela sem `vitest` (`pgrep`) antes de cada caso, e os casos válidos rodaram nessas janelas.
- Efeito na tela, e é um bônus de prova do item 4 do brief: **erro de `criar_produto_no_card` PARA o Salvar**, mostra *"Não foi possível criar o cadastro do produto — nada foi salvo. Outra pessoa salvou ou excluiu este produto ao mesmo tempo. Nada foi gravado — tente de novo."*, Sheet aberto, Categoria mantida, banco intacto (0 cadastros, rev 1). Prints: `pa-tentativa1-deadlock-02…`, `-03…`.
- Na repetição, o `C2 PA com categoria` acabou com cadastro criado (a 2ª tentativa chegou a criar antes de o meu `psql` de conferência cair em outro deadlock); por isso esse card não serve como "limpo".

## Achados / preocupações
1. **PI sem Categoria, mas COM preço digitado** (caminho natural de quem digita o preço primeiro; fora do roteiro da PASSAGEM, mas dentro da intenção do item 2 do brief; visto 1 vez, no código final): o Salvar chama `salvar_card_comprado_com_preco` → **400 `card_sem_produto_comprado`**, e a pessoa vê o toast *"O card foi salvo, mas o preço NÃO — salve de novo antes de fechar. (Crie o cadastro no Produto Importado antes de definir o preço.)"*; a dica nova ("escolha a Categoria…") **não aparece** nesse caminho (ela só entra na RECUSA da prévia). Nada se perde (Sheet aberto, preço no rascunho), mas o texto antigo é enganoso: manda criar o cadastro em outro lugar, e o Salvar com a Categoria cria sozinho. Banco intacto (rev 1). Prints: `pi-sem-categoria-com-preco-01-logo-apos-salvar.png`, `-02-depois.png`. Sugestão (tela): no `onError` desse caminho, usar a dica quando `dicaCadastroRef` for "pedir Categoria".
2. **"Alguém salvou agora — 1 campo(s) atualizado(s)"** aparece em amarelo logo depois do PRÓPRIO Salvar que cria o cadastro (PI e PA; `pi-03`, `pa2-02`). Provável efeito do vínculo gravar a REF no card (escrita de servidor que o aviso de colaboração conta como de outra pessoa). Não bloqueia nada; só estranha.
3. Os desvios já declarados no relatório continuam: PA em 2 Salvares; Salvar que grava a GRADE do comprado não usa o passo novo; janela residual do `rev`. **Não testados no navegador:** grade no mesmo Salvar, card que já tem REF (+0 no `rev`), concorrência real com 2 pessoas, usuário só-leitura, módulo desligado, Dialog de "Novo Modelo".
4. O Sheet do PA fica com o "alterações não salvas" depois do 1º Salvar (correto: o rascunho da Categoria ainda não foi gravado no card).
5. Efeito colateral da minha navegação: o usuário `dbg-editor-a` ficou com o modo "Cards" (alternei para "Lista" numa sondagem e voltei). Sem outro resíduo fora da loja de teste.

## Como reproduzir
`servidor.sh subir <worktree>` (5199) → login `dbg-editor-a` → `/criacao/planejamento` → buscar pelo nome do card → "Expandir todos" → abrir o card → Grupo/Categoria → seção 6 (PI) → Salvar. Scripts de apoio só na pasta temporária da sessão (não commitados).

## Observação sobre a loja de teste (lida no código, NÃO testada no navegador)
As categorias antigas da loja (`Categoria M1…M4`) **não têm grupo**. Em `decidirCadastroAntesDoSalvar` a criação do cadastro exige grupo E Categoria (`cat?.grupo_id`); com uma Categoria sem grupo a tela cai em "pedir a Categoria" mesmo com uma Categoria escolhida, e a dica "escolha a Categoria" aparece sem fazer sentido. Quem testar na prévia use as categorias **`Dbg C2 Categoria PI`** / **`Dbg C2 Categoria PA`** (grupo `Dbg C2 Grupo`), que já têm grupo.
