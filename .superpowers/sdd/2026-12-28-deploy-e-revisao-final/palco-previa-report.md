# Palco da prévia 5190 — relatório

Loja "Loja Debugger 20261227-2101" (`ca1b0a6f-1a51-496c-a349-9d98c154e579`), cópia local 127.0.0.1:54422. Script: `palco-previa-semente.sql` (uma transação, ROLLBACK por padrão, `-v commit=1` grava; para se já existir card "PREVIA %"). COMMITADO às ~11h BRT de 28/dez. Só criou: nenhuma linha existente mudou (config da loja intacta: `obrig_colunas` e lista de permitidos iguais a antes; conferido depois).
Como: cards por INSERT sem login (como os "C2": não ganham a isenção de criação, `obrig_criacao_ate` vazio); produto por `criar_produto_no_card`, grade do card por `_e1_grade_gravar`, itens das OCs por `salvar_oc_p_acabado_itens` / `salvar_oc_importado_itens` (claims do dbg-editor-a, sem senha). Recebido = item e OC com status `recebido` por UPDATE (último recurso, itens antes do status).

## Dados criados (11 cards, 4 OCs; todos na loja do palco)
| card | card id | produto id | OC (id) | estado conferido |
|---|---|---|---|---|
| PREVIA (1c) PI sem cadastro: Categoria e preço | 5906d2ee-b540-44d3-bc42-ab7a75924c28 | — | — | importado, sem Categoria, sem cadastro |
| PREVIA (1d) PA sem cadastro: dois Salvar | a2a6851e-fd5c-46b4-8017-6205a6f05bab | — | — | revenda, idem |
| PREVIA (1e) PI sem cadastro: Categoria sem Grupo | 9bd70d26-764a-470e-9204-f84d908e4baf | — | — | importado, idem |
| PREVIA (a1) Interno em Em Pilotagem sem NCM | f013b786-bcf1-41c0-8bde-8f3edd13b1f1 | — | — | interno, `em_pilotagem`, preço 199,90, NCM vazio |
| PREVIA (a2) Interno em Aprovado sem NCM | 3a9a541c-ee89-49ee-966b-55baba7d1e67 | — | — | interno, `aprovado`, REF C10000009, NCM vazio |
| PREVIA (b4) Revenda sem produto | 68cd4991-a28a-466d-aa4c-668f7475c209 | — | — | revenda, Categoria "Dbg C2 Categoria PA" já salva, sem produto |
| PREVIA (d1) PA sem OC | 24685b0e-0cda-426f-8714-59c1ee740b8e | e2600af1-20e9-4ace-84ce-191438c657d2 | — | grade `livre`, REF DBD10000011 |
| PREVIA (d3) PA com OC encomendada | 2d28e858-0bfe-4959-be22-39e4e9bf7935 | 3586870e-8589-4b10-936f-506979d6e859 | PRV-D3 `84819822-9747-45a3-9f9f-9032e6db75c6` | `oc`, REF DBD10000013 |
| PREVIA (d4) PA recebido | a0bc308b-01f4-4f3c-bffe-ff930b788949 | fe399a69-a793-428e-9bab-c75d5292ee3e | PRV-D4 `d8b30bd0-3b98-4a38-a4eb-e18bb9ceabd5` | `real` (item recebido), REF DBD10000015 |
| PREVIA (d5) PA custo fechado | 9e8d7996-833e-4890-af2b-32c8b2ad13ac | 0d70a32e-ff37-4ea9-aad3-23187dcb5c4b | PRV-D5 `823a69b2-30dc-4a79-936d-93c48fd02636` | `oc` + custo fechado, REF DBD10000017 |
| PREVIA (e1) PI com OC | 31552151-caed-4c32-9ac9-c6f7493c502f | 23ca185a-54e2-4327-9116-fc07cf00f131 | PRV-E1 `6edb8fe6-5e04-40e9-ad40-8f0bb015bb4f` | `oc`, REF DBD10000019 |

PA/PI: 2 cores (Cor M1 = 60, Cor M2 = 40), proporção 38|P : 40|M = 1:1 (as chaves da loja, ver CORREÇÃO abaixo), preço 249,90 (já no produto e no card, para o Preço obrigatório não recusar o Salvar). Existentes reaproveitados no roteiro (não mexi): `C2 PA sem categoria` `dfae35dc-…`, `C2 PI sem categoria` `a6908346-…`.

## Conferido no banco (dentro da transação, antes do COMMIT, e de novo depois)
- Estado de cada comprado pela regra do banco (`_grade_comprado_dono`): d1 livre, d3/d5/e1 `oc`, d4 `real`, d5 custo fechado. Grade do card = 100 peças em todos; REF do card = REF do produto; `cards_com_oc` devolve os 4 cards com OC.
- (b4): `criar_produto_no_card` funciona nele como `authenticated` (desfeito no ato).
- Bloco (a), com a configuração do roteiro SIMULADA e DESFEITA (NCM permitido, "a partir daqui" em Corte de Piloto I, NCM "A partir de" Em Pilotagem): Salvar de outro campo no a1 recusa **só** com `ncm_preenchido` (o Preço não entra, o card já tem); mover o a1 para `prova_roupa_1` recusa `obrigatorios_faltando_mover … ncm_preenchido`; o a2 (Aprovado) recusa pelo NCM; salvar o d1 (comprado com preço) passa; com NCM o a1 salva. Depois do desfazer: config igual à de antes, NCM do a1 vazio.
- Pós-COMMIT: 11 cards "PREVIA" todos no tenant do palco; 4 OCs `PRV-*` ligadas aos produtos; nada criado fora da loja nas últimas 15 min.

## O que mudou no roteiro
- "Antes de começar": conta do dono (super admin), troca de loja ativa, Cmd+Shift+R, aviso de não rodar teste no banco, coleção onde estão os cards, 2º navegador = dbg-editor-a (sem dbg-editor-b e sem dbg-leitor), colunas reais do kanban, kanban automático desligado, "Enviar à Explosão" só a partir de Aprovado (`explosao_envio_status` vazio = Aprovado).
- Bloco 1 reorganizado: 5 casos, 5 cards, cada um uma vez; novo caso "preço digitado sem Categoria" em `C2 PI sem categoria` ("Nada foi salvo. …") e o caso "Categoria sem Grupo" (Categoria M1). Textos do commit `548c8557`.
- Bloco 2: "coluna do meio" → Corte de Piloto I (botão) e Em Pilotagem (NCM "A partir de"); card (a1) para salvar/mover e (a2), em Aprovado, para o corvo e o Enviar; ordem do passo 4/5 corrigida (mover ANTES de preencher o NCM); "próx.: falta X" virou pergunta sem teste (kanban automático desligado na loja).
- Blocos 4–5 com os nomes dos cards e das OCs (PRV-D3/D4/D5/E1); passo 5.4 diz "sem salvar antes".
- Bloco 6: A/B → "o senhor + dbg-editor-a"; Plan. Tecido e OCs PA/PI com dados; leitor, celular, Explosão e OC de Tecido fora, com a frase dita no texto.
- Sem "[PREPARAR]" e sem "peça a conta certa". 1.870 palavras (~3 páginas com as Fontes; o corpo do roteiro fica perto de 2,5).

## O que ficou de fora e por quê
- **Setas na Explosão e na OC de Tecido:** a loja não tinha OC de tecido, Explosão enviada nem CAD (contagens 0), e montar isso exige card completo (REF, tecido com variante, grade, piloto com data) + `enviar_modelo_para_cad`, fora do orçamento deste turno. Saíram do passo 6.5 e estão avisadas no texto. Se o dono quiser testá-las, é uma segunda rodada de palco.
- Item (h) (presença de outra loja): fora, já estava em "Não precisa testar".
- "OC chega enquanto A edita a grade": sem passo simples de navegador; passou para "Claude já conferiu" (testes automáticos).
- dbg-leitor (só leitura) e "no celular" da seta: fora (o roteiro só cita dbg-editor-a).
- Aviso de cards parados (pergunta) e "próx.: falta X" ficam como perguntas ao dono, sem dado.

## CORREÇÃO no mesmo dia (achada na revisão antes de entregar): chaves de tamanho
A 1ª carga gravou proporção e grade com as chaves "P"/"M", mas a loja usa `34|PPP … 44|GG` e a tela só mostra coluna de tamanho que está em `tamanhos_grade` E na proporção do produto (`useGradeComprado.ts:126`): o bloco 4 ficaria sem coluna. Corrigido em `palco-previa-correcao-chaves.sql` (uma transação, COMMIT): P→`38|P`, M→`40|M` SÓ nas linhas "PREVIA" que eu criei (5 produtos, 5 grades de card, itens das 4 OCs PRV-*); gatilhos desligados só durante a troca (nada numérico mudou) e religados antes das conferências. Nenhuma linha anterior à PREVIA foi tocada. Conferido: chaves só `38|P`/`40|M` em produto, card e OC; soma das grades = 500 (5 × 100); estados iguais (livre/oc/real/oc+custo fechado). Comportamento, como `authenticated` + dbg-editor-a (desfeito): grade do d1 dentro da proporção SALVOU; fora dela RECUSOU `grade_fora_proporcao`; excluir o card d3 → `card_com_oc`; "Desvincular OC" do d4 → `item_recebido_produto` (a 999808 está viva); excluir o produto d4 pela RPC direta → "Desvincule a OC PRV-D4 antes de excluir." (a tela, para item recebido, mostra o texto de grade real sem botão Excluir: `ProdutoCard.tsx:1224`).

## NÃO testado (leia antes de confiar)
- **Nada foi visto no navegador.** Tudo acima é banco (as mesmas RPCs da tela, como authenticated) e leitura de código. A prévia 5190 não foi aberta.
- O Salvar do **PI com OC (e1)** e o de grade do PI não foram simulados (só o PA d1).
- Texto do **corvo** ("Preencher: NCM") e do "Para sair desta etapa, preencher NCM": vêm do Manual/código; o banco confirmou só a recusa (`obrigatorios_faltando` / `obrigatorios_faltando_mover … ncm_preenchido`).
- Passo 1e (Categoria sem Grupo): só lido no código (`cadastro-antes-do-preco.ts`); Categoria M1 aparece na lista sem Grupo escolhido (`InfoGeraisSecao.tsx:271`), mas não foi clicado.
- **Salvar da OC pela tela (4.3 e 4.5):** as OCs foram criadas sem fornecedor e sem datas de nota (só o que o banco exige); não conferi se o diálogo da OC pede algum campo de cabeçalho para salvar. Se pedir, o dono vê a mensagem no passo.
- Bloco 1 com a conta do dono (super admin): a prova anterior foi com dbg-editor-a; o roteiro manda repetir no 2º navegador se faltar campo de preço.
- Setas na Explosão e na OC de Tecido: sem dado (ver acima).
