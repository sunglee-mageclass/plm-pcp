# Roteiro da prévia 5190 — Deploy E (para o dono testar)

## Antes de começar
- Endereço `http://localhost:5190`. Entre com a **sua conta** (super admin). Depois de entrar, troque a loja ativa para **"Loja Debugger 20261227-2101"** (nunca a Ave Rara). Recarregue com **Cmd+Shift+R** agora e depois de qualquer pausa.
- Os cards de teste estão na coleção **"Coleção Medida Setas (estacionamento)"** (Planejamento, busque pelo nome; use "Expandir todos"). Os cards "C2 …" já existiam; os "PREVIA (…)" foram feitos para este roteiro. **Cada card serve uma vez só**: o nome do card entre aspas diz qual usar. Os cards "ENSAIO…" (coleção "Coleção Medida Setas", sem "estacionamento") são do ensaio do Claude: ignore.
- O 2º navegador (setas e presença) entra como **dbg-editor-a** (senha com Claude). É o único outro usuário deste roteiro.
- Claude **não roda testes no banco** enquanto o senhor testa (pode derrubar um Salvar seu).
- Depois da seta (→) está o que deve acontecer. Os campos "Preço para venda" e (no bloco 2) "NCM" ficam como estão: **não desmarque o Preço**.
- Colunas do kanban desta loja, em ordem: Em Modelagem, Corte de Piloto I, II, III, Em Pilotagem, Prova de Roupa I a V, Em Ajuste, Stand By, Reprovado, Aprovado. O kanban automático está **desligado** (deixe assim). "Enviar à Explosão" só abre a partir de **Aprovado**.

## 1. Card comprado sem cadastro (faça este bloco primeiro)
O Preço é exigido nos comprados. Se faltar algum campo de preço na sua conta, repita o passo no 2º navegador (dbg-editor-a) e avise.
1. "C2 PA sem categoria": mude só a Descrição e Salve (sem preço, sem Categoria). → "Para salvar, preencha: Preço para venda. Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar."; nada gravado; ficha aberta.
2. "C2 PI sem categoria": na seção "6. Preço e Custos" digite Preço de venda 199,90, **sem escolher Categoria**, e Salve. → "Nada foi salvo. Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar."; ficha aberta.
3. "PREVIA (1c) PI sem cadastro: Categoria e preço": Grupo "Dbg C2 Grupo", Categoria "Dbg C2 Categoria PI", Preço de venda 199,90 (seção 6), Salve. → **1 Salvar só**: "Produto criado no Produto Importado." (e "Modelo salvo"); REF no cabeçalho; ficha aberta.
4. "PREVIA (1d) PA sem cadastro: dois Salvar": Categoria "Dbg C2 Categoria PA" (Grupo "Dbg C2 Grupo"), **sem preço**, Salve. → Cadastro criado; ficha aberta; no aviso da barra "…O cadastro do Produto Acabado foi criado. Agora digite o Preço e salve de novo." e, na seção 6, aparecem os campos de preço. Digite Preço varejo 249,90 e Salve de novo. → "Modelo salvo"; preço gravado.
5. "PREVIA (1e) PI sem cadastro: Categoria sem Grupo": escolha a Categoria **"Categoria M1"** (ela não tem Grupo), digite o preço 199,90 e Salve. → "Nada foi salvo. A Categoria escolhida não tem Grupo: ligue-a a um Grupo no cadastro de Categorias para o cadastro do produto ser criado."

Anote: o **PA sai em 2 Salvar** (se preferir 1 Salvar só no Acabado, diga). Depois do Salvar que cria o cadastro pode surgir a faixa amarela "Alguém salvou agora" e o PA fica com "alterações não salvas" até o 2º Salvar; anote se estranhar. Se algo diferente acontecer, anote o passo.

## 2. Parte (a) — Campos obrigatórios
1. Config da Loja → "Campos obrigatórios da loja": marque **NCM** (deixe "Preço para venda") → "Salvar lista". → O contador "N de 43 marcados" sobe.
2. Em "Status do Kanban", na coluna **Corte de Piloto I**, ligue **"Exigir campos obrigatórios a partir daqui"** e Salve a página. → "Ligado — a partir daqui" nela e "incluída" nas seguintes; ligar outra coluna troca a anterior. Não ligue o botão em "Fluxo de Revenda".
3. No card "Campos obrigatórios", o NCM está em "Seguir o kanban"; em "A partir de" escolha **Em Pilotagem** e Salve. → O NCM vale a partir dela.
4. "PREVIA (a1) Interno em Em Pilotagem sem NCM" (já tem o Preço): abra. → Aviso "Campos obrigatórios nesta etapa: NCM". Mude a Descrição e Salve → "Para salvar, preencha: NCM"; só o NCM é cobrado. **Ainda não preencha o NCM.**
5. No mesmo card, arraste-o para **Prova de Roupa I** ou use "Mover para…". → Não passa ("Para sair desta etapa, preencha: NCM"); no "Mover para…" a coluna fica cinza ("Preencha antes: NCM."). Agora preencha o NCM (8 números) e Salve. → Salva.
6. "PREVIA (a2) Interno em Aprovado sem NCM": veja o corvo e o botão "Enviar à Explosão". → Corvo: "Preencher: NCM", nunca "Pronto!"; "Para enviar, falta: …" traz o NCM (a lista tem outras coisas: é um card de teste incompleto); o Salvar da Explosão segue livre.

Perguntas ao senhor (sem teste): (1) ao ligar o botão da coluna, quer um aviso de quantos cards ficam parados? (2) Com o kanban automático ligado, num card na última coluna, sente falta de "próx.: falta X"?
Se algo diferente acontecer, anote o passo.

## 3. Parte (c) — Card nasce no Desenvolvimento
1. Config da Loja → **"Nascer direto no Desenvolvimento"**. → Interruptores PP, PA e PI, com "Desligado — nasce no Planejamento" ou "Ligado — nasce em 'Em Modelagem'".
2. Ligue só o **PP**, Salve, e crie um **Novo Modelo** (Origem Interno). → Aparece em Desenvolvimento, na 1ª coluna (Em Modelagem), sem "Enviar Ordem de Criação".
3. Desligue o PP e crie outro. → Nasce só no Planejamento, esperando a Ordem.
4. Ligue só o **PA** (Novo Modelo de Origem Revenda) e depois só o **PI** (Origem Importado). → Cada um nasce em Em Modelagem; sem Categoria, a REF só vem depois da Categoria (esperado).
5. Deixe os três desligados no fim. Se algo diferente acontecer, anote o passo.

## 4. Parte (d) — Grade do PA/PI e do card, em mão dupla
Cada card tem 2 cores (Cor M1 = 60 peças, Cor M2 = 40) e proporção P:M = 1:1.
1. "PREVIA (d1) PA sem OC": no card, digite **80** no campo "Total" da Cor M1 (a linha se refaz pela proporção) e Salve; abra a seção "7. Produto Acabado" e clique "Ver no Produto Acabado" (abre a coleção: entre em "Sub M1" e no produto); na linha da Cor M2 digite **50** em "qtd" **e troque a "Qtd total" para 130** (só a qtd dá "A soma das variantes precisa bater com a Qtd total…") e Salve; volte ao card. → Mesma grade nos dois, nas duas direções (Cor M2 vira 25 + 25).
2. No mesmo card, digite uma cor fora da proporção (Cor M1: P 40, M 10). → "A cor Cor M1 não segue a proporção do produto. Para 50 peças a linha certa é: P 25 · M 25." e "Usar sugestão"; o Salvar assim recusa ("Verifique a proporção."). Clique "Usar sugestão", zere a Cor M2 e Salve → salva; a meta Programada da Cor M2 some (esperado; diga se não quer).
3. "PREVIA (d3) PA com OC encomendada" (OC **PRV-D3**). → Grade do card só leitura, "Ajuste pela OC nº PRV-D3."; em Entrada e Saída → OC P. Acabado, aba Encomendadas, abra a PRV-D3 e mude a grade pedida: Cor M1 P 35 e M 35, Cor M2 P 15 e M 15 (a soma tem de continuar 100) e Salve ("OC salva."; sem fornecedor nem datas): card e produto acompanham.
4. "PREVIA (d4) PA recebido" (OC **PRV-D4**, já recebida). → "Este produto já foi recebido: a grade planejada não muda mais."; "Planejada × Real"; real ainda não lançada = "—".
5. "PREVIA (d5) PA custo fechado" (OC **PRV-D5**; custo já fechado): na OC PRV-D5 (aba Encomendadas) mude a grade como acima e Salve. → No card: "O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card…"; ao reabrir o custo (Preço e Custos), a OC passa a valer.

Se algo diferente acontecer, anote o passo.

## 5. Parte (b) — Segurança (só o que se vê)
1. Os dois navegadores (sua conta e dbg-editor-a), mesma loja, **mesmo card** ("PREVIA (d1) PA sem OC"). → Faixa azul "também está nesta tela" com o **nome** da outra pessoa e anel no campo; entra logo (no máximo ~6 s). No 2º navegador abra 2 abas do card, entre num campo e feche uma aba → o campo libera em até 10 s.
2. "PREVIA (d3) PA com OC encomendada". → Excluir cinza; o "i" diz "Este card tem produto em pedido de compra (OC nº PRV-D3). Para excluir o card, tire antes o produto da OC." (vale até para o senhor).
3. "PREVIA (d4) PA recebido": no Produto Acabado dele (seção "Compra & variantes"). → no lugar do botão "Desvincular OC" vem "Este item da OC já foi recebido e não pode ser desligado do produto."; sem botão Excluir produto.
4. "PREVIA (b4) Revenda sem produto" (Categoria já escolhida): abra a seção "Produto Acabado" e clique "Criar produto acabado" **sem salvar antes**. → "Produto acabado criado e vinculado."; a tela vai para o Produto Acabado e o produto nasce ligado ao card; se falhar, nada é criado e a tela diz o motivo.
5. Janela de 360 px: Planejamento, "Selecionar todos". → A barra de baixo ("Limpar (N) Definir em massa") cabe sem estourar.

Se algo diferente acontecer, anote o passo.

## 6. Parte (e) — Setas ao vivo (o senhor + dbg-editor-a; janelas do mesmo tamanho no início)
1. Os dois abrem o **mesmo card** (ex.: "PREVIA (d1) PA sem OC"); um mexe o mouse. → O outro vê a seta com o nome dele.
2. Um passa o mouse num campo (Plan. Tecido: consumo m/pç ou % Loss); mude o tamanho da janela do outro. → A seta cai no mesmo campo; fora de campo, com janelas diferentes, ela some.
3. Um para 5 s; depois rola sem mexer o mouse. → A seta some e volta ao mexer. Faça em **Chrome e em Firefox** e anote cada um.
4. Outro card, outra coleção ou OC, e card/OC nova não salva. → Nenhuma seta.
5. Repita 1 e 2 no **Plan. Tecido** (coleção "Coleção Medida Setas (estacionamento)", clique em "Sub M1"; campo: consumo), nas OCs de **Produto Acabado** (**PRV-D3**) e **Produto Importado** (**PRV-E1**), na **OC de Tecido** (Entrada e Saída → OC Tecido, aba Encomendadas, **PRV-T1**; campo "Nº do pedido") e na **Explosão** (Entrada e Saída → Explosão, card "PREVIA (e) Explosão aberta (não salvar)"; campo: coluna "Metr. a Separar/Enviar"). **Na Explosão não clique em Salvar**: depois de salvar o lápis trava e o card não serve mais. → Nas OCs a seta fica por cima da ficha e não atrapalha o clique. As OCs abrem pela aba "Encomendadas".
6. "Descartar alterações?" aberto no 2º navegador. → A seta não fica sobre o aviso.

Fora desta prévia: o teste com usuário só-leitura e no celular. Claude conferiu por teste automático.
Se algo diferente acontecer, anote o passo.

## O que NÃO precisa testar (Claude já conferiu)
- Ida e volta do banco no banco de ensaio; testes antigos que já falhavam (listados à parte).
- Segurança por trás da tela (lojas isoladas, backups trancados, gravação direta barrada; 203 testes), inclusive a presença de outra loja.
- Duas pessoas salvando ao mesmo tempo no card comprado sem cadastro; OC que chega enquanto alguém edita a grade.
- Obrigatórios na Lista tipo Excel, Editar em massa, Importar e Integração.
- Peso das setas: medido em 27 e 28/dez, só em modo de desenvolvimento.

## Fontes (só para o coordenador; caminhos a partir da worktree `deploy-e`)
- **Dados do palco:** `.superpowers/sdd/2026-12-28-deploy-e-revisao-final/palco-previa-semente.sql` e `palco-previa-report.md` (ids, conferências).
- **Antes:** "sem teste no banco": `progress.md` (40P01 vieram de vitest no mesmo banco); admin: `src/routes/_authenticated/admin/configuracoes.tsx:1184`, super admin `:1628`; "Enviar à Explosão" só em Aprovado: `src/lib/kanban-status.ts:91` (`explosao_envio_status` vazio = aprovado).
- **1:** `correcao-2-navegador.md`; textos de `src/components/planejamento/planejamento-detail/cadastro-antes-do-preco.ts:13–31` (commit `548c8557`); Manual `src/lib/manual/conteudo/criacao.ts:515`. Passo 5 (Categoria sem Grupo) só lido no código, não visto no navegador.
- **2:** `criacao.ts:445–452`, `:478–484`, `:512`; `CamposObrigatoriosSuperAdminCard.tsx`, `ObrigInicioToggle.tsx`; `docs/regras/campos-obrigatorios.md`; recusas conferidas no banco com a configuração simulada e desfeita (`palco-previa-semente.sql`).
- **3:** `CardNasceDesenvolvimentoCard.tsx:28–110`; `config-da-loja.md`; REF sem Categoria: `2026-12-26-card-nasce-dev/correcao-1-report.md` §3.
- **4:** `criacao.ts:283–292`; `src/lib/grade-comprado.ts:19–24`, `GradeCompradoAvisos.tsx`; spec `docs/superpowers/specs/2026-12-26-grade-pa-pi-mao-dupla-design.md` §6.5 e §8.
- **5:** `colaboracao.ts:23–36`; `criacao.ts:596,:885`, `erro-mensagem.ts:1011,:1625`; "Criar produto acabado": `RevendaSetores.tsx:269–310`; "Desvincular OC": `OcVinculadaProduto.tsx:225`; 360 px: `criacao.planejamento.tsx:1170–1190`.
- **6:** `deploys-e-volta.md` ("parte (e) setas ao vivo: roteiro da prévia"); `colaboracao.ts:41–58`.
