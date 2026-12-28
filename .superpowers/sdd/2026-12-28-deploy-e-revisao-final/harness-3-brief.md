# Harness 3: o resto da família Lacrado/fechamento + 2 linhas + texto da volta

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`, branch `deploy-e/integra`. Leia antes, nesta pasta: `harness-2-report.md` e `harness-2-vermelhos-conhecidos.md`. O harness 2 mostrou que, atrás da guarda antiga, havia 4 testes desatualizados pelo Deploy E: o mesmo pode estar escondido nas suítes que ele só citou.

Fato confirmado pelo coordenador: a `930000` (Deploy D) ESTÁ em produção (67º, ida 900000..930000; e está em `82dfa744`). Então o `c5b32435` é camada antiga (classe A), não "pendente". Corrija esse texto no relatório e na lista do harness 2.

## Itens
1. **As 2 linhas D:** caso 16 do `lacrado-rpcs` e o caso igual do `lacrado-permissao`. Use `desfazE2_740DoLacradoSePreciso` (ou o padrão do harness 2), citando a regra de `docs/regras/lacrado.md`.
2. **Classifique, com o método do harness 2** (guarda que recusa + dono do md5 por `grep -rn <md5> supabase/` e `pg_get_functiondef`):
   - `fechamento-travas` (18);
   - `lacrado-status` (13);
   - `status-lacrado-molde` (17);
   - o resto do `lacrado-permissao`;
   - `r16-parcela-complemento` (1);
   - as outras que o `harness-2-vermelhos-conhecidos.md` só cita.

   O que for camada antiga: TENTE fazer o harness passar dessa guarda, desfazendo as sucessoras em LIFO na txn, como o harness 2 fez com a 500000, SÓ para ver se há classe D atrás. Se der sem reconstruir a cópia, ótimo. Se não der, liste.

   Classe D (teste desatualizado diante de regra nova): acerte o teste. BUG real do Deploy E: descreva com prova e PARE esse item.
3. **Texto da volta** (`docs/regras/deploys-e-volta.md`, seção da parte (d), perto da linha 136; e `docs/regras/lacrado.md` linha ~24): escreva em 1 a 2 frases que, com a `999740` no ar, o FREIO da 510000 sozinho não solta mais a pedida de produto com card lacrado. A 480000 (trava da grade) recusa `lacrado_grade_travada`; a volta de emergência da pedida precisa também do `_down` da 480000, ou da volta da (d) antes. Confira no banco (txn revertida) antes de escrever.
4. Atualize `harness-2-vermelhos-conhecidos.md` (ou crie `harness-3-vermelhos-conhecidos.md` e diga qual é a lista final): uma linha por teste que segue vermelho, com a mesma forma.

## Conferência
- Cada arquivo antes e depois, um por vez, caminho literal, `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`.
- Depois, as guardas do Deploy E (`obrig-campos-integracao`, `obrig-portas`, `obrig-inicio-kanban`, `card-nasce-desenvolvimento`) e `lacrado-pedido`, `lacrado-excluir-comprado`, `lacrado-trava`: iguais ou melhores.
- Se mexer em helper: as suítes que o importam, sem regressão.
- `npm run build` OK e `npx tsc --noEmit 2>&1 | grep TS2304` vazio.

## Regras duras
- Banco SÓ na cópia local; `/tmp/dburl.txt` PROIBIDO; `~/.sistrama/` nunca.
- NUNCA afrouxe trava do banco, nunca mude migration, nada em `supabase/`, não invente md5 nem valor.
- Outros agentes estão ativos agora (revisão da correção 2, e navegador na 5199): não toque em `src/`, nem em `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts`, nem em `tests/unit/cadastro-antes-do-preco.test.ts`.
- Não suba servidor; não toque em 5173/5190/5191/5199. Não despache subagentes.
- Commits: `git add -- <arqs> && git commit --only -m "test(deploy-e): …" -- <arqs>`, com o rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Nunca stash, `add -A`, reset, amend ou push. Relatórios com `git add -f`.

## Entregue
`harness-3-report.md` + a lista final de vermelhos conhecidos. Para o coordenador: status, hashes, uma linha de testes, preocupações.
