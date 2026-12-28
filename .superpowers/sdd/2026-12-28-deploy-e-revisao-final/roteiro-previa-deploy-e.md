# Roteiro da prévia 5190 — Deploy E (para o dono testar)

## Antes de começar
- Endereço `http://localhost:5190`. Recarregue com **Cmd+Shift+R** agora e depois de qualquer pausa.
- Loja de teste: **"Loja Debugger 20261227-2101"** (nunca a Ave Rara). Usuário de teste dbg-editor-a / dbg-editor-b (senhas com Claude).
- Claude **não roda testes no banco** enquanto o senhor testa (pode derrubar um Salvar seu).
- A Config da Loja pede conta de administrador; "Campos obrigatórios da loja" pede super admin. Sem o menu, peça a conta certa a Claude.
- Depois da seta (→) está o que deve acontecer. **[PREPARAR: …]** = dado de teste que Claude deixa pronto antes.

## 1. Card comprado sem cadastro (faça este bloco primeiro)
Usuário dbg-editor-a. O "Preço para venda" já está exigido nos comprados: **não desmarque**. Cada card serve **uma vez só**. Use só as Categorias "Dbg C2 …" (as "Categoria M1…M4" não têm Grupo).
1. Planejamento → busque **C2 PI sem categoria** → "Expandir todos" → abra. Sem Categoria, mude só a Descrição e Salve; faça o mesmo em **C2 PA sem categoria**. (Não digite preço.) → Dica "…escolha a Categoria: o cadastro do produto é criado no Salvar"; nada gravado; ficha aberta.
2. PI: feche a ficha (se perguntar "Descartar alterações?", confirme) e reabra. Grupo "Dbg C2 Grupo", Categoria "Dbg C2 Categoria PI", na seção "6. Preço e Custos" Preço de venda 199,90, Salvar. → **1 Salvar só**: "Produto criado no Produto Importado."; REF no cabeçalho; ficha aberta.
3. PA: descarte, reabra, Categoria "Dbg C2 Categoria PA", **sem preço**, Salvar. → Cadastro criado; ficha aberta; surgem os campos de preço e o aviso "…O cadastro do Produto Acabado foi criado. Agora digite o Preço e salve de novo."
4. PA: Preço varejo 249,90, Salvar. → "Modelo salvo"; preço gravado.

Anote: o **PA sai em 2 Salvar** (se o senhor preferir 1 Salvar só no Acabado, diga). Depois do Salvar que cria o cadastro pode surgir a faixa amarela "Alguém salvou agora", e o PA fica com "alterações não salvas" até o 2º Salvar; anote se estranhar.
Se algo diferente acontecer, anote o passo.

## 2. Parte (a) — Campos obrigatórios
Só em "Status do Kanban"; **não** ligue o botão em "Fluxo de Revenda".
1. Config da Loja → "Campos obrigatórios da loja": marque **NCM** (deixe "Preço para venda") → "Salvar lista". → O contador "N de 43 marcados" sobe.
2. Em "Status do Kanban", numa coluna do meio, ligue **"Exigir campos obrigatórios a partir daqui"** e Salve a página. → "Ligado — a partir daqui" nessa coluna, "incluída" nas seguintes; ligar outra troca a anterior. (Pergunta: quer um aviso de quantos cards ficam parados ao ligar?)
3. No card "Campos obrigatórios", NCM está em "Seguir o kanban"; escolha uma coluna mais adiante em "A partir de" (não no de Comprados) e Salve. → O NCM vale a partir dela.
4. Card Interno na coluna exigida ou depois, NCM vazio **[PREPARAR]**. → Aviso "Campos obrigatórios nesta etapa: NCM". Mude outro campo e Salve → "Para salvar, preencha: NCM"; só o NCM salva.
5. Arraste esse card para a coluna seguinte, ou use "Mover para…". → Não passa ("Para sair desta etapa, preencha: NCM"); no "Mover para…" a coluna fica cinza ("Preencha antes: NCM.").
6. Com o NCM vazio, veja o corvo e clique "Enviar à Explosão". → Corvo: "Preencher: NCM", nunca "Pronto!"; o envio recusa dizendo o que falta; o Salvar da Explosão segue livre. Com o kanban automático ligado a ficha mostra "Próxima: <coluna> — falta: NCM"; num card na última coluna, o senhor sente falta do "próx.: falta X"? Diga.

O Preço obrigatório em card comprado é o bloco 1. Se algo diferente acontecer, anote o passo.

## 3. Parte (c) — Card nasce no Desenvolvimento
1. Config da Loja → **"Nascer direto no Desenvolvimento"**. → Interruptores PP, PA e PI (PA/PI só com o módulo ligado), com "Desligado — nasce no Planejamento" ou "Ligado — nasce em '<1ª coluna>'".
2. Ligue só o **PP**, Salve, e crie um **Novo Modelo** (Origem Interno). → Já aparece em Desenvolvimento, na 1ª coluna, sem clicar em "Enviar Ordem de Criação".
3. Desligue o PP e crie outro. → Nasce só no Planejamento, esperando a Ordem.
4. Ligue só o **PA** (Novo Modelo de Origem Revenda) e depois só o **PI** (Origem Importado). → Cada um nasce na 1ª coluna do fluxo de comprados; sem Categoria, a REF só vem depois da Categoria (esperado).
5. Deixe os três desligados no fim.

Se algo diferente acontecer, anote o passo.

## 4. Parte (d) — Grade do PA/PI e do card, em mão dupla
**[PREPARAR: PA sem OC (com proporção); PA com OC encomendada; PA recebido; PA com custo fechado e OC alterada]**
1. PA sem OC: mude a grade no card e Salve; abra o Produto Acabado; depois mude lá. → Mesma grade nos dois, nas duas direções.
2. Digite uma cor fora da proporção. → "Verifique a proporção.", com a linha certa e "Usar sugestão". Zere uma cor e Salve → a meta Programada dela some (esperado; diga se não quer).
3. PA com OC encomendada. → Grade do card só leitura, "Ajuste pela OC nº X."; mude a grade na OC e card e produto acompanham.
4. PA recebido. → "Este produto já foi recebido: a grade planejada não muda mais."; "Planejada × Real"; real não lançada = "—".
5. PA com custo fechado e OC alterada. → "O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card…"; ao reabrir o custo, a OC passa a valer. Se a OC mudar enquanto A edita a grade, a edição de A é desfeita, com aviso.

Se algo diferente acontecer, anote o passo.

## 5. Parte (b) — Segurança (só o que se vê)
1. Dois navegadores (mesma loja), mesmo card. → Faixa azul "também está nesta tela" com o **nome** da outra pessoa e anel no campo; entra logo (no máximo ~6 s). B abre 2 abas do card, entra num campo e fecha uma aba → o campo libera em até 10 s.
2. Card com produto em OC **[PREPARAR]**. → Excluir cinza; o "i" diz "Este card tem produto em pedido de compra (OC nº X). Para excluir o card, tire antes o produto da OC." (vale até para super admin).
3. PA recebido em OC. → "Desvincular OC" cinza ("Este item da OC já foi recebido e não pode ser desligado do produto."); Excluir produto diz "…já tem grade real… não pode ser excluído", sem botão Excluir.
4. Card Revenda sem produto **[PREPARAR: outro, não os do bloco 1]**: "Criar produto acabado". → Produto nasce já ligado ao card; se falhar, nada é criado e a tela diz o motivo.
5. Janela de 360 px: Planejamento, selecione 2 cards. → A barra de baixo cabe sem estourar.

Se algo diferente acontecer, anote o passo.

## 6. Parte (e) — Setas ao vivo (A = dbg-editor-a, B = dbg-editor-b; janelas iguais no início)
1. Os dois abrem o **mesmo card**; A mexe o mouse. → B vê a seta de A com o nome dela.
2. A passa o mouse num campo (Plan. Tecido: consumo m/pç ou % Loss); mude o tamanho da janela de B. → A seta cai no mesmo campo; fora de campo, com janelas diferentes, ela some.
3. A para 5 s; depois rola sem mexer o mouse. → A seta some e volta ao mexer. Faça em **Chrome e em Firefox** e anote cada um.
4. Outro card, outra coleção ou OC, e card/OC nova não salva. → Nenhuma seta.
5. Repita 1 e 2 no **Plan. Tecido**, na **Explosão** (coluna "A separar/enviar", lápis ligado) e nas OCs de **Tecido**, **Produto Acabado** e **Produto Importado**. → Nas OCs a seta fica por cima da ficha e não atrapalha o clique.
6. "Descartar alterações?" aberto em B; A no celular; dbg-leitor (só leitura). → Seta não fica sobre o aviso; no celular nenhuma seta; quem só lê vê e é visto.

Se algo diferente acontecer, anote o passo.

## O que NÃO precisa testar (Claude já conferiu)
- Ida e volta do banco no banco de ensaio; testes antigos que já falhavam estão listados à parte.
- Segurança por trás da tela (lojas isoladas, backups trancados, gravação direta barrada; 203 testes), inclusive a presença de outra loja.
- Duas pessoas salvando ao mesmo tempo no card comprado sem cadastro.
- Obrigatórios na Lista tipo Excel, Editar em massa, Importar e Integração.
- Peso das setas: medido em 27 e 28/dez, só em modo de desenvolvimento.

## Fontes (só para o coordenador; caminhos a partir da worktree `deploy-e`)
- **Antes:** brief `roteiro-previa-brief.md`; "sem teste no banco": `progress.md` desta pasta (40P01 vieram de vitest no mesmo banco); admin: `src/routes/_authenticated/admin/configuracoes.tsx:1184`, super admin `:1628`.
- **1:** `correcao-2-navegador.md` (cards, categorias, textos, faixa amarela, "alterações não salvas", Categoria sem Grupo); nota "PA em 2 Salvar" do brief; Manual `src/lib/manual/conteudo/criacao.ts:515`. O passo de descartar e reabrir não foi provado no navegador (evita o rascunho sujo da Descrição).
- **2:** passos 1–3: `criacao.ts:445–452` (passos do Manual), `CamposObrigatoriosSuperAdminCard.tsx` ("Salvar lista", contador), `ObrigInicioToggle.tsx`; passos 4–6: `criacao.ts:478–481` (`obrig_salvar`), `:484` (`obrig_avancar`), `:512` (`obrig_envio`); `src/lib/kanban-auto-ui.ts:173–176`; `docs/regras/campos-obrigatorios.md` (Erros, "Para sair desta etapa"); corvo `criacao.ts:396`; "Próxima" `PlanejamentoDetail.tsx:1771`, `ficha/EtapaHeader.tsx:40`; perguntas ao dono: `2026-12-24-campos-obrigatorios/progress.md` (ressalva "próx.: falta X"; aviso de cards parados).
- **3:** passo 1: `CardNasceDesenvolvimentoCard.tsx:28–110`; `docs/regras/config-da-loja.md` (seção "Card nasce direto no Desenvolvimento"); passos 2–4: `criacao.ts:75,:108`; REF sem Categoria (4): `2026-12-26-card-nasce-dev/correcao-1-report.md` §3; "Novo Modelo": `criacao.planejamento.tsx:1344`.
- **4:** passos 1–4: `criacao.ts:283–292`, textos de `src/lib/grade-comprado.ts:19–24` e `GradeCompradoAvisos.tsx`; Programada some (2): `2026-12-26-grade-pa-pi-mao-dupla/progress.md` (T2-m1); custo fechado e "OC não tranca" (5): spec `docs/superpowers/specs/2026-12-26-grade-pa-pi-mao-dupla-design.md` §6.5 passo 5 e §8 (E-d3); OC no meio da edição (5): `criacao.ts:292`.
- **5:** passo 1: `colaboracao.ts:23–36`, 6 s e 10 s no ledger `2026-12-27-seguranca-b/progress.md` (carry P1c, T10); passos 2–3: `criacao.ts:596,:885`, `erro-mensagem.ts:1011,:1625`; passo 4 "Criar produto acabado": `docs/regras/produto-acabado-importado.md` ("Produto ↔ card só por RPC"); passo 5 (360 px): `criacao.planejamento.tsx:1170–1190` e o mesmo ledger (N2); lista geral: `docs/regras/deploys-e-volta.md` ("Conferências antes da chave").
- **6:** passos 1–5: `deploys-e-volta.md` ("parte (e) setas ao vivo: roteiro da prévia": 1 = (a); 2 = (a)/(a2); 3 = (c)/(i); 4 = (b); 5 = (a), (k), (n)) e `colaboracao.ts:41–58`; passo 6: (f), (g), (e); dbg-leitor: `2026-12-27-setas-ao-vivo-telas/medida-report.md`.
- **"Já conferiu":** `deploys-e-volta.md` ("Ensaiado na cópia"; ficha da medida); `2026-12-27-seguranca-b/progress.md` ("Conferência geral da (b)": 203 ok + 1 pulado; T11: tempo real 16 ok + 1 pulado); `correcao-2-review*.md`; `campos-obrigatorios.md` ("Porta 1/2", "Onde vale").
