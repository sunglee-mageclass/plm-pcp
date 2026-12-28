# Roteiro da prévia 5190 do Deploy E (as 5 partes), para o DONO testar

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`, branch `deploy-e/integra`. Tarefa SÓ DE TEXTO: nada de código, banco ou servidor.

Quem lê o roteiro: o dono do sistema. Ele não é programador, testa no navegador e lê em português simples (trata-se por "o senhor"). Cada passo diz: onde clicar, o que fazer, o que deve acontecer. Sem jargão técnico (nada de "RPC", "md5", "rev", "P0409").

## As 5 partes (fontes; leia o que precisar)
- **(a) Campos obrigatórios em 2 níveis.** Ledger `.superpowers/sdd/2026-12-24-campos-obrigatorios/progress.md` e `2026-12-25-obrig-coluna-no-kanban/`; regras em `docs/regras/kanban.md`, `config-da-loja.md`, `planejamento-sheet.md`; Manual em `src/lib/manual/conteudo/`. Inclua o toggle "Exigir campos obrigatórios" por coluna, a escolha dos campos, o card que não sai da coluna sem os campos, o corvo avisando o que falta, e o Preço obrigatório em card comprado.
- **(c) Card nasce no Desenvolvimento por tipo (PP/PA/PI).** `.superpowers/sdd/2026-12-26-card-nasce-dev/`; `config-da-loja.md`.
- **(d) Grade PA/PI ↔ card em mão dupla.** `.superpowers/sdd/2026-12-26-grade-pa-pi-mao-dupla/progress.md`; `produto-acabado-importado.md`, `grade-e1-plano-x-card.md`, `lacrado.md`. Decisões do dono: card com produto em OC não se exclui; produto com grade real não se exclui; a real nunca é tocada depois do recebimento/CQ; a OC não tranca a grade.
- **(b) Segurança.** `.superpowers/sdd/2026-12-27-seguranca-b/progress.md` (há "carries da prévia"); `docs/regras/seguranca.md`. Só o que o dono VÊ na tela; o resto é conferido por Claude.
- **(e) Setas ao vivo** no Sheet Plan./Dev., Plan. Tecido, Explosão e nas 3 OCs. `docs/regras/deploys-e-volta.md` (seção "parte (e) setas ao vivo: roteiro da prévia", já escrita: reaproveite). Teste com 2 navegadores.
- **Correção 2, o card comprado sem cadastro.** `.superpowers/sdd/2026-12-28-deploy-e-revisao-final/correcao-2-navegador.md`:
  - PI sai em 1 Salvar;
  - PA em 2 Salvar (anote: "se o senhor preferir 1 Salvar só no Acabado, diga");
  - sem Categoria, aparece a dica;
  - use as Categorias `Dbg C2 Categoria PI/PA`.

## Regras do roteiro
- Loja de teste: "Loja Debugger 20261227-2101" (os dados já preparados estão em `correcao-2-navegador.md` e nos ledgers). Nunca a Ave Rara.
- Endereço: `http://localhost:5190`. Login: diga só "o usuário de teste dbg-editor-a / dbg-editor-b (senhas com Claude)". NÃO copie senhas.
- Um bloco por parte. Em cada bloco: 3 a 8 passos numerados e "O que deve acontecer". No fim do bloco: "Se algo diferente acontecer, anote o passo".
- Primeiro um bloco "Antes de começar": recarregar com Cmd+Shift+R e saber que Claude não roda testes no banco durante a prévia.
- No fim: "O que NÃO precisa testar (Claude já conferiu)", em 5 linhas no máximo.
- Tamanho: o mais curto que cubra tudo, no máximo cerca de 2 páginas.

## Entregue
- `roteiro-previa-deploy-e.md` nesta pasta (commit com `git add -f -- <arq> && git commit --only -m "docs(deploy-e): roteiro da previa 5190" -- <arq>`, rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`).
- Diga, para cada passo, de onde tirou o comportamento esperado (arquivo), numa seção final "Fontes" só para o coordenador.
- Não despache subagentes. Não suba servidor. Não leia `/tmp/dburl.txt` nem `~/.sistrama/`.
