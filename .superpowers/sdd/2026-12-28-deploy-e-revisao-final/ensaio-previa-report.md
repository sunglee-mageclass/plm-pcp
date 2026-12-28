# Ensaio do roteiro da prévia 5190 (no navegador) + palco das setas — relatório

Worktree `deploy-e`, branch `deploy-e/integra`. **Código ensaiado = `9aaa09d5`** (HEAD no início; no fim `src/`, `supabase/` e `tests/` seguem idênticos: só entraram documentos). Debugger na 5199 (subiu e desceu; 5173/5190/5191 intocadas). Banco só `127.0.0.1:54422`, só a "Loja Debugger 20261227-2101". Navegador: Chromium (Playwright), usuários dbg-editor-a (e dbg-editor-b para ver a 2ª pessoa; os dois têm as mesmas 82 permissões). Senhas não impressas. Nenhum vitest rodou.

## Prova de que nenhum card do dono foi gasto
`ensaio-previa-foto.sql` (md5 da linha de cada card PREVIA/C2, produtos, OCs PRV-*, grades, `tenant_config`, `tenant_config_obrig_permitidos`) rodado antes e depois: **única diferença = as 2 linhas novas do card "PREVIA (e) Explosão aberta"**. Tudo que gravou foi nos gêmeos. A config da loja não foi tocada. Cards PREVIA/OCs PRV-* foram só ABERTOS (setas), sem Salvar.

## 1. Palco das setas (criado e commitado, `ensaio-previa-setas-semente.sql`)
- Card **"PREVIA (e) Explosão aberta (não salvar)"** `59626b47-4a92-48c0-bad0-b98a457739db`, REF `C10000021`, interno, Aprovado, coleção "(estacionamento)"; tecidos/variantes/grade copiados do card doador "Peça M1-4"; enviado à Explosão por `enviar_modelo_para_cad` (claims do dbg-editor-a). CAD `404ee2ea-c66d-437a-817c-acffe36de515`, 9 linhas de metragem, **não enviado ao corte** (lápis ligado: 9 campos `expl-*` marcados na tela).
- **OC de Tecido `PRV-T1`** `0d057a23-5a64-4e01-9f91-6a14e1a16b57`, encomendada, 3 cores do Tecido 1, por `salvar_oc_tecido` (sem fornecedor, sem datas de nota).
- **Gêmeos "ENSAIO…"** (`ensaio-previa-gemeos.sql`, gerado do `palco-previa-semente.sql`) na coleção "Coleção Medida Setas" (NÃO a do dono) + OCs `ENS-*`; mais 3 séries extras criadas durante o ensaio (`ENSAIO2…`/`EN2-*`, `ENSAIO3 (d1)`, `ENSAIO (1c-2)…(1e-3)`). Só criar; nada apagado. Ids abaixo.

## 2. Passo a passo (PASSOU / DIVERGIU)
**Bloco 1** (nos gêmeos): 1.1 PASSOU (texto exato) · 1.2 PASSOU (texto exato; 1ª vez vista na tela) · 1.3 PASSOU ("Produto criado no Produto Importado." + também "Modelo salvo"; REF no cabeçalho) · 1.4 PASSOU (1º Salvar: aviso da barra e campos de preço na seção 6; faixa "Alguém salvou agora — 1 campo(s) atualizado(s)" e "alterações não salvas" aparecem como o roteiro já avisa; 2º Salvar "Modelo salvo") · 1.5 PASSOU (texto exato; "Categoria M1" aparece na lista sem escolher Grupo; 1ª vez vista na tela). *Roteiro ajustado:* "seção 6" onde o preço mora.
**Bloco 2 e 3: NÃO ensaiados no navegador.** Os 3 usuários de teste são papel `user`; a Config da Loja redireciona quem não é admin da loja/super admin (`admin/configuracoes.tsx:1184`) e o bloco "Campos obrigatórios da loja" exige super admin (`:1628`). Não promovi ninguém nem mexi na config. Conferido por CÓDIGO: todos os rótulos do roteiro existem (contador "N de 43 marcados" = 43 chaves no catálogo; "Salvar lista", "Exigir campos obrigatórios a partir daqui", "Ligado — a partir daqui", "incluída", "Seguir o kanban", "A partir de", "Nascer direto no Desenvolvimento", "Desligado — nasce no Planejamento (…)", "Ligado — nasce em \"Em Modelagem\"", "Campos obrigatórios nesta etapa", "Para salvar, preencha", "Para sair desta etapa, preencha", "Preencha antes", "Preencher:", "Para enviar, falta"). As recusas do a1/a2 seguem as do palco (banco, config simulada e desfeita). **Os textos de 2.4–2.6 (barra, corvo, "Preencha antes") só aparecem com a config gravada e não foram vistos na tela.**
**Bloco 4** (nos gêmeos): 4.1 DIVERGIU e roteiro corrigido (o botão fica na seção "7. Produto Acabado" e leva à LISTA da coleção, não ao produto; no produto só a "qtd" da cor recusa com "A soma das variantes precisa bater com a Qtd total…": é preciso trocar também a "Qtd total"; feito assim, card e produto ficam iguais, Cor M2 vira 25+25; digitar 80 no Total da Cor M1 refaz a linha 40/40 e o card salva) · 4.2 DIVERGIU e roteiro corrigido (o aviso na cor é "A cor … não segue a proporção do produto. Para 50 peças a linha certa é: P 25 · M 25." + "Usar sugestão"; o Salvar fora da proporção RECUSA "Verifique a proporção."; com "Usar sugestão" + Cor M2 zerada salva; "a meta Programada some" não conferido) · 4.3 PASSOU na parte do card (grade travada por `fieldset`, "Ajuste pela OC nº …"), DIVERGIU na OC e roteiro corrigido (P 35 / M 35 só na Cor M1 dá "A soma da grade pedida (110) difere da quantidade total (100)"; com Cor M2 P 15 / M 15 a OC salva — "OC salva." — e o card vira 35/35 e 15/15; **a OC salva sem fornecedor e sem datas: não foi preciso completar as PRV-***) · 4.4 PASSOU ("Este produto já foi recebido: a grade planejada não muda mais."; "PLANEJADA × REAL" com "30 / —") · 4.5 PASSOU (aviso "O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card. Ela passa a valer quando o custo for reaberto."; card segue 30/30 e 20/20; "ao reabrir o custo" não ensaiado).
**Bloco 5**: 5.1 PASSOU no card (faixa azul "dbg-editor-a também está nesta tela" + seta com o nome; entra em ≤ 2 s; **2 abas do mesmo card e "libera em 10 s" NÃO ensaiado**) · 5.2 PASSOU (Excluir cinza; "i" com o texto exato) · 5.3 DIVERGIU e roteiro corrigido (no d4 não há botão cinza: vem o texto "Este item da OC já foi recebido e não pode ser desligado do produto." no lugar; sem botão Excluir; **o texto do Excluir produto não foi lido**) · 5.4 PASSOU ("Produto acabado criado e vinculado."; vai para a lista do Produto Acabado) · 5.5 PASSOU com ressalva (360 px, "Selecionar todos": barra "Limpar (429) Definir em massa" 0→360, sem rolagem lateral; a seleção de 2 cards por caixinha não foi feita: não achei as caixinhas nessa largura).
**Bloco 6** (a + b, janelas iguais 1440×900): 6.1 PASSOU (b vê a seta com o nome de a) · 6.3 PASSOU em Chromium (parado 6 s → some; mexe → volta); **Firefox NÃO ensaiado; "rolar sem mexer o mouse" NÃO ensaiado** · 6.4 PASSOU (b em outro card: nenhuma seta) · 6.5 PASSOU em todas as telas novas: **Explosão** (9 campos marcados, seta a 1 px do centro do campo em b), **OC de Tecido PRV-T1** (seta presente; só aparece abrindo pela aba "Encomendadas"), OC PA PRV-D3 e OC PI PRV-E1 (seta a 0 px do campo), **Plan. Tecido** (só depois de clicar em "Sub M1"; seta a 1 px do campo de consumo; a lista de coleções não tem campo nem seta) · 6.2 (janelas de tamanhos diferentes) e 6.6 ("Descartar alterações?") NÃO ensaiados. *Roteiro:* 6.5 agora lista as 5 telas e avisa "na Explosão não clique em Salvar".

## 3. Possíveis defeitos (NÃO consertei; nenhum bloqueia o ensaio)
1. **"Ver no Produto Acabado" não abre o produto**, só a lista de subcoleções da coleção (`RevendaSetores.tsx:288–290`; o `?focoProduto=` de 14/dez existe e não é usado aqui). Já era assim antes do Deploy E; o roteiro foi corrigido. Print `4-1-ver-no-produto-acabado-abre-a-lista-da-colecao.png`.
2. **A "mão dupla" não é simétrica na tela do Produto Acabado:** no card, mudar o Total da cor ajusta o total sozinho; no produto, mudar a "qtd" de uma cor recusa até a "Qtd total" ser trocada junto. Pode ser a validação antiga do PA (provavelmente intencional), mas o roteiro prometia "mesma grade nas duas direções" sem esse passo. Decisão do dono.
3. **"Desvincular OC" cinza vs texto:** o roteiro/palco falavam de botão cinza; a tela mostra só o texto no lugar. Pode ser o desenho (spec) ou um desvio; print `5-3-d4-texto-no-lugar-do-botao-desvincular.png`.
4. **Item da OC de Produto Acabado mostra "Categoria — Selecione…"** apesar de o produto ter Categoria (só visto no texto da OC aberta). Provável artefato do palco (itens criados sem `categoria_id`), não investigado.
5. Cosmético: 1.3 mostra 2 avisos ("Produto criado…" e "Modelo salvo").
6. Print `6-5-plan-tecido-lista-de-colecoes-sem-campos.png`: a primeira tela do Plan. Tecido não tem nenhum campo (o dono precisa clicar em "Sub M1"); já está no roteiro.

## 4. NÃO testado (leia antes de confiar)
- Config da Loja inteira (blocos 2 e 3) e tudo que depende dela; bloco 1 só com dbg-editor-a (não com a conta super admin do dono); Firefox/Safari; só-leitura e celular das setas; 6.2, 6.6, "rolar sem mexer", 2 abas do mesmo card; "reabrir o custo" (4.5); "meta Programada some" (4.2); texto do Excluir produto (5.3); erros de console/rede (não coletei); tamanho do roteiro: corpo 1.748 → 1.915 palavras (+10%).
- O vite serve a worktree ao vivo: o código ensaiado é o `9aaa09d5`; se `src/` mudar antes da prévia, os textos podem divergir de novo.

## 5. Dados criados (ids)
| card | id |
|---|---|
| ENSAIO (1a) PA sem categoria | 3f9c6a77-4fd9-4672-9047-d5cf7077d176 |
| ENSAIO (1b) PI sem categoria | 41086572-6806-4854-ac9e-41c7338801e5 |
| ENSAIO (1c-2) PI sem cadastro: Categoria e preço | 86b7265b-81ec-48ff-b698-f8dab307e2cf |
| ENSAIO (1c) PI sem cadastro: Categoria e preço | 9c5a7e5d-80b9-424e-afe3-de5dde965ba9 |
| ENSAIO (1d-2) PA sem cadastro: dois Salvar | ca5491f5-52b2-47cd-a7a8-be1c4c912cb7 |
| ENSAIO (1d-3) PA sem cadastro: dois Salvar | b32c91a3-0c0a-4285-968d-19df9d8bb0d7 |
| ENSAIO (1d) PA sem cadastro: dois Salvar | 28906af2-3ebb-4dae-819d-ae9b91df831d |
| ENSAIO (1e-2) PI sem cadastro: Categoria sem Grupo | b593c330-8c65-4348-9c20-eddbefc856b8 |
| ENSAIO (1e-3) PI sem cadastro: Categoria sem Grupo | 5f3e9590-c007-43f2-9c0d-48adf66662a3 |
| ENSAIO (1e) PI sem cadastro: Categoria sem Grupo | 419eea90-207c-4b4a-9b75-bd730b268bbd |
| ENSAIO (a1) Interno em Em Pilotagem sem NCM | 1e4d9dc2-b423-416a-9557-f6f14f360bb1 |
| ENSAIO (a2) Interno em Aprovado sem NCM | a5ce4555-6eea-4a6d-9121-84e2db81aea7 |
| ENSAIO (b4) Revenda sem produto | 702a00bf-8b0d-4b82-8886-7a21dc62469c |
| ENSAIO (d1) PA sem OC | 0c01c4ad-7899-4015-8da8-22d1d0762f96 |
| ENSAIO (d3) PA com OC encomendada | f1de7537-6b76-4152-82d1-3d96ac522346 |
| ENSAIO (d4) PA recebido | eedf2d68-4fdd-4c55-850d-d01cf87b891c |
| ENSAIO (d5) PA custo fechado | f3aca58b-9a9f-4e22-81eb-cf73b2311528 |
| ENSAIO (e1) PI com OC | 254de7d7-3829-4dc7-8e4e-6cf221a195a6 |
| ENSAIO2 (d1) PA sem OC | be10f48e-ddda-439a-a848-a7cb79436e85 |
| ENSAIO2 (d3) PA com OC encomendada | 3ce11dc5-ee3a-4bd9-a756-7b544d64d154 |
| ENSAIO2 (d4) PA recebido | b9fd36bc-8354-4734-a3cc-593c448879f3 |
| ENSAIO2 (d5) PA custo fechado | 1ac03fa6-a506-4459-a383-6fb525462090 |
| ENSAIO2 (e1) PI com OC | 844bf1da-6277-4f42-a0e6-6e97e98e2cda |
| ENSAIO3 (d1) PA sem OC | 3d2787f7-de32-4b6c-a7d5-9cc3fb95be20 |
| PREVIA (e) Explosão aberta (não salvar) | 59626b47-4a92-48c0-bad0-b98a457739db |

| OC | id | status |
|---|---|---|
| EN2-D3 | a95a55e7-f054-470e-9d95-661b45299e34 | encomendado |
| EN2-D4 | ecec4fe3-cb8f-4ee5-a9da-541a1e86a095 | recebido |
| EN2-D5 | 61e98d9d-a691-4918-aff6-325ca2fb9da0 | encomendado |
| EN2-E1 | 67499528-44d0-471a-a8f6-6fa45d6cef8b | encomendado |
| ENS-D3 | afffefd4-e1fe-4fd7-95e1-d30ff1ee251d | encomendado |
| ENS-D4 | 58c15083-808e-44c8-b641-23bc2edf6f1e | recebido |
| ENS-D5 | e110e19b-c31c-445b-abc0-07fee2e5779f | encomendado |
| ENS-E1 | b06f9909-8858-4c00-8132-d1c67dea7e92 | encomendado |
| PRV-T1 | 0d057a23-5a64-4e01-9f91-6a14e1a16b57 | encomendado |

Cards extras: os 5 itens "ENSAIO (1c-2)/(1d-2)/(1d-3)/(1e-2)/(1e-3)", "ENSAIO3 (d1)" e a série "ENSAIO2 …" nasceram de `novos-gemeos*.sql`/`gemeos2.sql`/`gemeos3.sql` (não commitados; mesmos moldes do `ensaio-previa-gemeos.sql`). Os gêmeos usados no ensaio ficaram "sujos" (cadastro criado, grade mexida): não reusar; os cards PREVIA do dono seguem virgens.

## 6. Roteiro atualizado
`roteiro-previa-deploy-e.md` (mesma pasta): ajustes nos passos 1.3, 1.4, 4.1, 4.2, 4.3, 4.5, 5.3, 5.5, 6.5 e em "Antes de começar" (aviso sobre os cards "ENSAIO…") e "Fora desta prévia" (setas na Explosão e na OC de Tecido agora têm dado). Regra nova no passo 4: a soma da grade tem de continuar igual à quantidade total.
