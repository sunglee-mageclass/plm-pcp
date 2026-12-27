# Tarefa 18 — relatório (onda final da (b), telas e textos)

Status: **DONE_WITH_CONCERNS** (ver "Preocupações"). Worktree `deploy-e`, branch `deploy-e/integra`.
Commits: `7491ed31` (telas, textos, Manual e testes) e `e144b51e` (docs/regras). Nada de migration, SQL, `seg_b_passo0.sql`, `deploys-e-volta.md` nem `seg-b-helpers.ts` foi tocado (os arquivos de `tests/integration/` e `seg_b_passo0.sql` que aparecem no `git status` são da Tarefa 17).

## Item a item

1. **Textos que mandavam desvincular item JÁ RECEBIDO** (`TEXTO_ITEM_RECEBIDO_PRODUTO` reaproveitado, nenhuma frase duplicada)
   - `ProdutoCard.tsx` "Limpar card" em cinza: item recebido diz a frase do recebido; encomendado segue "Desvincule a OC antes de limpar".
   - `ProdutoCard.tsx` nota "identidade travada": recebido = "— identidade travada. <frase do recebido>" (vale com 1 ou vários produtos na OC, `data-testid="identidade-travada-recebido"`); encomendado segue "(desvincule a OC para editar)" / "(abra a OC e tire o produto dela para editar)".
   - `OcVinculadaProduto.tsx`, OC de vários produtos: item recebido mostra a frase do recebido (`data-testid="oc-vinculada-recebido-na-oc"`) no lugar de "Abra a OC para tirar o produto." e o aviso "Para tirar da OC, abra a OC (…)" some; encomendado igual a antes.
   - `lacrado-excluir.ts:103/112` (lote do Excluir card): **não mudou**. Confirmado: a leitura `cards_com_oc` devolve só `modelo_id` + `oc_numero` (`useCardsComOc.ts`), sem o status do item; a frase do dono "tire antes o produto da OC" fica. (Já estava anotado no "Limites conhecidos" de `oc-varios-produtos.md`.)
2. **M3 T16**: novo `ehRecusaItemRecebidoProduto(e)` em `erro-mensagem.ts` (P0001 + código `item_recebido_produto`, direto ou dentro de `error`). `OcVinculadaProduto` refaz o cache por ele, não pela frase traduzida. Efeito colateral aceito: a trava local (botão em cinza) já sabe do recebido e não precisa refazer.
3. **M6 T16**: novo `ehRecusaExcluirProdutoComOcOuGradeReal(e)` (P0001 `produto_com_grade_real` ou "Desvincule a OC X antes de excluir."). `ProdutoImportadoSheet` (onError do Excluir) e `ProdutoCard` (Produto Acabado, que não tinha o equivalente) refazem a lista (`produtos-importados`/`produtos-acabados`) nessas recusas. O diálogo do PA fecha como sempre (o `AlertDialogAction` fecha sozinho); ao reabrir, a frase vem certa se a OC chegou à tela.
4. **T7 M-1**: `usePlanejamentoSave.ts` (auto-criação do espelho de revenda) lê `{ data: existente, error: existenteErr }` e lança antes de decidir "não existe" (cai no catch que avisa e NÃO cria). Teste de leitura de fonte em `produto-sem-card.test.ts` (padrão que já existia ali). O ramo do importado (`existenteImpErr`) já checava.
5. **T5 N1**: `ModelCard.tsx`: `motivoNaoVirarVaga` ganhou `slot.modelo_id && portaoOc.aviso` (depois dos motivos que já se sabem, antes da OC de tecido). Com a leitura dos pedidos carregando = "Conferindo os pedidos de compra…"; com erro = "Não foi possível conferir os pedidos de compra." (constantes de `lacrado-excluir.ts`), no `title` e no "i" (`InfoHover`). **Acréscimo meu:** no erro, um "Tentar de novo" ao lado do "i" (`data-testid="limpar-slot-tentar-de-novo"`), porque o botão em cinza não abre mais o diálogo onde ele morava. A vaga sem card segue livre.
   **T5 N2**: `criacao.planejamento.tsx` barra do lote no celular: `flex flex-wrap` no contêiner dos botões (o "Definir em massa" continua `flex-1`). **Não medido no navegador a 360 px** (só classe; ver "Não testado").
6. **T13 M-5 p2**: nas telas "super admin" aparece 171× e "administrador do sistema" 10× (esta só em mensagens "peça ao administrador do sistema"). `criacao.ts` linha ~596 trocou "inclusive o administrador do sistema" por "inclusive o super admin" (a 595 já dizia "super admin"). Teste `manual-seguranca-b.test.ts` ajustado (`/inclusive o super admin/` e `not /administrador do sistema/` na ajuda "excluir").
7. **M7 T16**: título da seção em `oc-varios-produtos.md` agora "(Deploy E, parte (b) segurança, em construção; migration …999808; telas nas Tarefas 16 e 18)". Também atualizei o parágrafo "Telas (T16)" e tirei do "Limites conhecidos" a frase que dizia que Limpar card/identidade travada ainda mandavam desvincular. `planejamento-sheet.md`: parágrafo da leitura `cards_com_oc` diz que o "Limpar slot" também espera a leitura e que a barra do lote quebra linha.

## Testes
- `tests/unit/item-oc-recebido-telas.test.ts`: 36/36 (acrescentados: vários produtos recebido × encomendado, cache pelo código × pela frase, os 2 reconhecedores, Limpar card, identidade travada com 1 e 3 produtos, Excluir recusado → cache refeito no PA, recusa de rede não refaz, fonte do Importado).
- `tests/unit/excluir-card-com-oc-render.test.ts`: 12/12. Reescrevi os blocos CARREGANDO/ERRO/M-2: antes eles abriam o diálogo clicando em "Limpar slot" com a leitura carregando; agora o botão está em cinza, e o diálogo é testado abrindo em dia e trocando a leitura com o diálogo já aberto.
- `produto-sem-card.test.ts` e `manual-seguranca-b.test.ts` ajustados (ver acima).
- `npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio.
- Vizinhos (arquivos de `tests/unit` que citam ProdutoCard, OcVinculadaProduto, ModelCard, ProdutoImportadoSheet, criacao.planejamento, usePlanejamentoSave, manual conteudo criacao + todos `manual-*` e `erro-mensagem*`), rodados um por vez: ver linha final abaixo.

Resultado dos vizinhos: **186 arquivos, 4.894 testes passando**. UM arquivo falhou na 1ª rodada, `tests/unit/lacrado-comprado-menu-render.test.ts` ("outro erro ao excluir (ex.: OC vinculada) … não relê a lista"): ele pinava o comportamento ANTIGO do Produto Acabado, que o item 3 (M6) manda mudar de propósito. Reescrevi esse teste para um erro que não é de OC/grade real (falha de rede), que continua sem reler a lista; a recusa por OC/grade real fica coberta em `item-oc-recebido-telas.test.ts`. Arquivo reexecutado: 9/9.

## Não testado
- Navegador real (360 px da barra do lote; "Limpar slot" no Plan. Tecido com leitura lenta/erro).
- Sheet do Produto Importado montado de verdade: o `onError` do Excluir está coberto por leitura da fonte + reconhecedor, não por render (o Sheet é pesado demais para o harness).
- Se, depois do refresh do cache, o rascunho aberto no Sheet recebe a OC nova: o hook de hidratação só lê no 1º load; pode ser que o refresh da lista não mude `produto.oc` na tela aberta (o mesmo vale para o que já existia para o lacre).

## Preocupações
1. O "Tentar de novo" no menu do "Limpar slot" foi acréscimo meu (fora do texto da tarefa), pela razão acima; fácil de tirar.
2. "Super admin" × "administrador do sistema": só unifiquei a ajuda "Excluir" do Planejamento (596). Restam no Manual 7 usos de "administrador do sistema" (ex.: `criacao.ts` 404/406/548/885/1026, e a seção de Colaboração, pinada por teste: "A única exceção é o administrador do sistema…"; o corvo repete a frase de `useCorvo.ts`). 885/1026 (excluir produto com grade real) dizem "nem pelo administrador do sistema" e o teste `manual-seguranca-b.test.ts:77` as pina. Decisão de texto do dono se quiser unificar tudo.
3. Os textos dos `_core` com md5 fixado ("Desvincule a OC X antes de excluir/limpar") seguem iguais (só aparecem com tela velha), como já documentado.
