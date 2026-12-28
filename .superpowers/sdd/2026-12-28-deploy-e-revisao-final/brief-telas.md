# Revisão final do Deploy E: TELAS (costuras entre as partes)

Você é o revisor final (Opus) do lado das telas do Deploy E. O Deploy E é UM deploy só, com 5 partes. Cada parte já passou pela própria revisão:
- (a) campos obrigatórios e coluna no kanban;
- (c) card nasce no Desenvolvimento;
- (d) grade PA/PI ↔ card em mão dupla;
- (b) segurança: travas de exclusão, vínculo só por RPC, custo escondido só na tela;
- (e) setas ao vivo em 6 telas: Sheet Plan./Dev., Plan. Tecido, Explosão e as 3 OCs.

Base = o que está no ar: commit `82dfa744`. Revise `82dfa744..<HEAD indicado no despacho>`, na worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`.

Seu foco é SÓ o que aparece quando as partes se juntam.

## Entradas (nesta pasta)
`entrada-telas-cruzadas.txt` lista os 27 arquivos de `src` tocados por mais de uma parte. Por exemplo, `PlanejamentoDetail.tsx` (a, b, d, e) e `usePlanejamentoSave.ts` (a, b, c, d).

Veja o histórico de cada um com `git log --oneline 82dfa744..HEAD -- <arq>` e `git diff 82dfa744..HEAD -- <arq>`.

## Perguntas
1. **Conflitos de junção.** Em cada arquivo cruzado, uma parte desfez ou contornou o que a outra pôs? Exemplos:
   - o salvar da (a) (bloqueio por obrigatório) ainda roda no caminho novo da (d) (grade espelhada);
   - a trava da (b) (exclusão com OC/grade real) aparece em todas as telas que a (d) ligou;
   - as setas da (e) não marcam campo de custo (`custo-descricao:`/`custo-valor:` nunca viram âncora) nas telas em que a (b) esconde custo.
2. **Mensagens de erro.** As mensagens novas do banco (RAISE ASCII) de todas as partes têm tradução em `src/lib/erro-mensagem.ts`, sem uma parte sobrescrever a chave da outra?
3. **Manual.** `src/lib/manual/conteudo/criacao.ts` e `colaboracao.ts` (várias partes): o texto final está coerente, sem frase de uma parte contradizendo a outra?
4. **Somente leitura.** Quem só lê vê as telas cruzadas sem botão de ação novo habilitado por engano?
5. **Menores adiados para a revisão final**, na área de telas. Fontes:
   - `../2026-12-24-campos-obrigatorios/progress.md`;
   - `../2026-12-26-card-nasce-dev/revisao-opus-report.md`;
   - `../2026-12-26-grade-pa-pi-mao-dupla/progress.md`;
   - `../2026-12-27-seguranca-b/progress.md`;
   - `../2026-12-27-setas-ao-vivo-telas/progress.md`, que inclui da tentativa 2 os M1-M3 (`tentativa-2-review.md`) e da tentativa 3 os M1/M3 (`tentativa-3-review.md`).

   Procure "adiad", "deferred", "revisão final", "parked". Para cada item, diga se ainda vale e se bloqueia.

## Como
- Leitura de código. Se rodar teste, use só caminho literal e `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`, um arquivo de integração por vez.
- `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` (deve sair vazio) uma vez.
- `/tmp/dburl.txt` é PROIBIDO e `~/.sistrama/` nunca se lê.
- Não suba servidor e não toque nas portas 5190/5173/5191/5199. Não mude código. Não despache subagentes.
- Pode usar a skill `equipe:lente-react`.

## Entregue
`revisao-telas.md` nesta pasta:
- veredito APROVA ou RESSALVAS;
- achados C/I/M, cada um com arquivo:linha e prova;
- a tabela dos menores adiados, com as colunas ainda vale / bloqueia / sugestão.

Commit só desse arquivo:
- `git add -f -- <arq> && git commit --only -m "docs(deploy-e): revisao final telas" -- <arq>`
- rodapé `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

Para o coordenador: veredito, contagem C/I/M e hash.
