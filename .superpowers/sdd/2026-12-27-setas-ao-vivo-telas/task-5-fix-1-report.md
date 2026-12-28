# Tarefa 5, correcao 1: relatorio

Commit da correcao: `b151ec10` (4 arquivos, so texto; nenhum codigo de tela ou componente).
Arquivos: `src/lib/manual/conteudo/colaboracao.ts`, `tests/unit/manual-colaboracao.test.ts`, `docs/regras/colaboracao-e-carga.md`, `docs/regras/deploys-e-volta.md`.

## O que mudou por achado

- **I-1 (frase falsa do Manual).** Manual: "...a seta some até a pessoa entrar num campo de novo" virou "...até a pessoa entrar num campo que também aparece na sua tela". Roteiro (a2): "volta quando a pessoa entra num campo que também aparece na tela de quem vê" + "se ela entrar num campo de uma seção que só ela abriu, a seta continua sumida". Teste: caso novo (`it` próprio) com `/campo que também aparece na sua tela/` e `not /entrar num campo de novo/`.
- **M1 (frase só vale em campo marcado).** Manual: 1 bullet novo, sem termo técnico: "Em algumas partes da tela, por exemplo nas linhas de uma tabela, a seta só aparece quando as duas telas estão iguais, mesmo que a pessoa esteja mexendo ali." A frase obrigatória do brief ficou como estava. Teste: `/Em algumas partes da tela/` e `/linhas de uma tabela/`. Roteiro (a): manda usar campo MARCADO e diz quais, achados no fonte:
  - Explosão (3 campos marcados; a "4ª linha" de `data-colab-path` do fonte é um comentário em `ExplosaoAviamentosSection.tsx:112`): coluna "A separar/enviar" de Aviamentos e de Insumos, e "Metr. a Separar/Enviar" de Metragem.
  - Plan. Tecido: consumo (m/pç), % Loss e grade de cores de um material (`MaterialBlock.tsx`), proporção por tamanho do card (`GradeSection.tsx`), "Tamanho em" (`TamanhoEmToggle.tsx`, `pt-tamtipo`; só card Interno e vaga sem card), botão "Atende a" (`AtendeAPopover.tsx`; só o botão). **Excluídos de propósito** (corrigido em commit 2, depois de conferir o fonte): as tabelas do "Distribuir por loja" (`DistribuirPorLojaDialog.tsx` é um Dialog em portal, fora do scope: a seta fica escondida) e a caixa de seleção de dentro do popover "Atende a" (também portal).
- **M2.** Roteiro (a2): "janela de outro tamanho" -> "LARGURA da janela diferente (a assinatura da tela é a largura da janela × a altura do conteúdo)".
- **M3.** Roteiro (n): separado em 2 frases. Barra fixa do Plan. Tecido: a seta some. Tabelas que rolam de lado na Explosão: FORA de campo marcado some; sobre campo marcado (ex.: "A separar/enviar") APARECE, pela regra de campo.
- **M4.** Linha de Cobertura: agora diz (k) nas 3 OCs, (m) no card, (n) no Plan. Tecido e na Explosão, e os demais ((a2), (a3), (c), (d), (e), (f), (g), (h), (i), (j), (l)) no mínimo no card, no Plan. Tecido e em uma OC.
- **M5.** Teste: `/Tecido/` -> `/de Tecido/` (já não casa "Plan. Tecido").
- **M6.** Manual: 1 linha, "Num card ou numa OC nova, que ainda não foi salva, não aparece seta." Teste: `/card ou numa OC nova, que ainda não foi salva, não aparece seta/`.
- **M7.** Título da seção em `colaboracao-e-carga.md`: "(Deploy E, parte (b) segurança e parte (e) setas por registro, em construção; `20261231999805`)".
- **M8.** Roteiro (e): "(o leitor de `fieldset` desabilitado)" -> "quem só lê (a tela dele é um `fieldset` desabilitado)".

## Testes (cópia local 127.0.0.1:54422, um arquivo por vez, caminho literal)

- **Vermelho antes do I-1** (testes novos escritos antes de mexer no Manual): `manual-colaboracao` = 2 falharam | 8 passaram (10): o do I-1 falhou em `/campo que também aparece na sua tela/` (o texto ainda dizia "entrar num campo de novo") e o de M1+M6 falhou em `/Em algumas partes da tela/`.
- **Verde depois:** `manual-colaboracao` 10/10; `manual-estrutura` 7/7; `manual-seguranca-b` 13/13.
- `npm run build` sem erro ("built in 26.60s"); `npx tsc --noEmit | grep TS2304` = 0 linhas.
- Nada rodando no fim (nenhuma aplicação, navegador ou porta 5190/5173/5191 usada).

## Observações

- `colaboracao-e-carga.md` ainda diz "Explosão: 4 linhas de `data-colab-path`; Plan. Tecido: 11". É contagem de LINHAS do fonte (inclui comentários); o roteiro agora lista os campos reais (3 na Explosão). Não mexi nessa frase por não estar nos achados.
- O Manual segue com "janela do mesmo tamanho" (frase obrigatória do brief); só a largura da janela e a altura do conteúdo entram na conta (`ancora-dom.ts:132-133`). Só o roteiro foi precisado (M2).

## Correção posterior (conferência do fonte antes de entregar)

Commit extra em `deploys-e-volta.md` (e neste relatório): o roteiro (a) listava as tabelas do "Distribuir por loja" como campo marcado a usar; elas moram em `DistribuirPorLojaDialog.tsx` (Dialog em portal, fora do scope), então a seta ficaria escondida e o testador veria uma falha falsa. Agora o roteiro manda NÃO usá-las, restringe "Atende a" ao botão e diz que "Tamanho em" só existe no card Interno e na vaga sem card.
