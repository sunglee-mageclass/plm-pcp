# Tarefa 18, rodada 1 (menores da revisão) — relatório

Status: **DONE**. Worktree `deploy-e`, branch `deploy-e/integra`. Só tela, texto, Manual, docs e testes; nada de migration, SQL ou banco.

## Item a item

1. **`ModelCard.tsx` "Tentar de novo" só quando o motivo que vale é o da leitura.** Condição `ehCard && portaoOc.tentarDeNovo && motivoNaoVirarVaga === portaoOc.aviso`. Com lacre, lançado, integrado ou OC já lida o botão não aparece. Teste: card LACRADO com a leitura em erro mostra "Produto fechado: reabra o lacrado para excluir" e NÃO tem o retry (mutação provada: sem a comparação, o teste falha); idem LANÇADO.
2. **Teste da vaga:** vaga (sem card) com leitura `COM_ERRO` (e `CARREGANDO`) não tem `limpar-slot-tentar-de-novo` (acrescentado no `it.each` que já existia). Observação: depois do item 1 a comparação já barra a vaga (`motivoNaoVirarVaga` é `null` nela); o `ehCard &&` ficou por clareza, e o teste guarda o comportamento, não a redundância.
3. **Popover estreito (`w-52`):** o "Tentar de novo" saiu da linha do "Limpar slot" + "i" e foi para uma linha própria abaixo (`div px-2 pb-1.5`, botão `w-full`). Teste: o retry não é descendente da linha do botão e o "i" continua nela. Não medido no navegador (ver "Não testado").
4. **Manual `criacao.ts` (verbete "Excluir" do Planejamento):** acrescentei (a) que numa OC de vários produtos o card do produto não tem o "Desvincular OC" e mostra a frase do recebido no lugar de "Abra a OC para tirar o produto."; (b) que o "Limpar slot" também espera a conferência dos pedidos: fica em cinza com o mesmo motivo (no "i") e, se falhar, o menu dele mostra "Tentar de novo". `manual-seguranca-b.test.ts` ganhou as 2 asserções (as antigas seguem).
5. **`ProdutoImportadoCard.tsx` "Limpar card":** mesma guarda do Produto Acabado: `disabled` com `draft.oc`; título = frase do recebido (`TEXTO_ITEM_RECEBIDO_PRODUTO`, importada) ou "Desvincule a OC antes de limpar" (encomendado); comentário falso ("o draft do importado não rastreia OC") trocado. `docs/regras/oc-varios-produtos.md`: parágrafo "Telas (T16)" e "Limites conhecidos" reescritos para o estado novo (Acabado E Importado travados no cliente; a frase do `_core` só chega com a tela velha). `planejamento-sheet.md`: o retry do "Limpar slot" em linha própria e só quando a leitura é o motivo. Testes de render real em `item-oc-recebido-telas.test.ts` (recebido, encomendado, sem OC, com card): 2 deles falham sem a guarda (mutação provada).
6. **`erro-mensagem.ts`:** extraí `ehRecusaProdutoComGradeReal(e)` (privada) e passei a usá-la em `mensagemProdutoComGradeReal` e em `ehRecusaExcluirProdutoComOcOuGradeReal`; a regex deixou de estar duplicada.
7. **Nome do teste:** "com outro código" virou "o MESMO P0001, mas a mensagem sem o código `item_recebido_produto`" (bloco M3 da T16).

## Testes
- Tocados: `excluir-card-com-oc-render.test.ts` 15/15 · `item-oc-recebido-telas.test.ts` 39/39 · `manual-seguranca-b.test.ts` 13/13.
- `npm run build` OK; `npx tsc --noEmit | grep TS2304` vazio.
- Vizinhos (arquivos de `tests/unit` que citam ModelCard, ProdutoImportadoCard, `manual/conteudo/criacao`, `erro-mensagem`, mais todos os `manual-*`), um por vez: **134 arquivos, 3.816 testes, 0 falhas** (inclui os 3 tocados).

## Não testado
- Navegador real: o popover do "Limpar slot" a 360 px e o "Tentar de novo" em linha própria (só estrutura DOM no happy-dom).
- Sheet do Importado montado inteiro (o "Limpar card" está coberto por render do `ProdutoImportadoCard`, que é onde mora a guarda).

## Preocupações
- Nenhuma nova. A barra do lote `fixed` com 2 linhas (item 3 da revisão: "conferir na prévia") continua para conferir na prévia 5190 a 360 px; não mexi nela.
- Item 6 da revisão (`ProdutoCard.tsx:~620`, motivo do "Limpar card" só no `title`, pré-existente) fora desta rodada, como no brief.
