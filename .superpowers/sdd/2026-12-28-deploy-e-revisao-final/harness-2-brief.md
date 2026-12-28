# Harness 2: vermelhos herdados, classificar por causa antes do kit

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`, branch `deploy-e/integra`.

Leia antes, nesta pasta, `harness-1-report.md`: a "Descoberta que muda a leitura" e os itens 3 e 5. A cópia local guarda várias frentes empilhadas (450000 ligada, Auditoria, Deploy C, Deploy D pendente, Mural, Deploy E), e as suítes antigas pedem para desfazer camadas que estão por baixo.

## Suítes (nesta ordem)
1. `lacrado-pedido` (32 vermelhos)
2. `lacrado-excluir-comprado` (19)

As partes (a) e (d) do Deploy E mexeram nas travas de exclusão, e as decisões do dono são: card com produto em OC não se exclui; produto com grade real não se exclui. Então esses vermelhos PODEM ser reais.

3. `seg-s1` (14)
4. `seg-s5` (9)
5. `seg-s3d` (16)
6. `pa-prazo-parser` (1, unidade)

## Para cada vermelho, classifique
Rode uma vez com `--reporter=verbose` e leia a mensagem. Classifique pela GUARDA que recusa e pelo md5 citado, conferindo de QUEM é esse texto. Para isso, procure o md5 nas migrations com `grep -rn <md5> supabase/` e veja com `pg_get_functiondef` na cópia.

- **(D) Do Deploy E:** a recusa é de uma migration 993000..999890; ou o teste espera um comportamento que o Deploy E mudou de propósito (nova trava de exclusão, novo obrigatório); ou é a lógica real que quebrou.
  - Se é teste desatualizado diante de uma regra nova do dono: acerte o teste para a regra nova, citando a regra em `docs/regras/`.
  - Se é BUG real do código do Deploy E: NÃO conserte. Descreva com prova e PARE esse item.
- **(A) Camada antiga da cópia:** a cadeia R12 ← Direcionamento ← LOSS ← Auditoria ← Deploy C/D, ou outro md5 de migration já em produção ANTES de `82dfa744`.
  - Não reconstrua a cópia.
  - Registre: suíte, teste, guarda, md5, migration dona do texto.
- **(X) Outro:** dado da cópia, ambiente. Descreva.

Para `pa-prazo-parser` (unidade): descubra se é do Deploy E ou anterior, com `git log -L` ou `git log` do arquivo testado e do teste. Se for texto/regra que mudou de propósito, acerte o teste. Se for bug, descreva e não conserte.

## Saída obrigatória: lista nomeada de vermelhos conhecidos
Escreva `harness-2-vermelhos-conhecidos.md` nesta pasta, uma linha por teste que segue vermelho:
`suíte › nome do teste — classe (A/X) — guarda/md5 — migration dona — por que não bloqueia o Deploy E`

Essa lista vai para o kit. Nada fica fora dela.

## Regras duras
- Banco SÓ na cópia local, `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. `/tmp/dburl.txt` PROIBIDO; `~/.sistrama/` nunca.
- Vitest um arquivo por vez, caminho literal.
- NUNCA afrouxe trava do banco, nunca mude migration, nada em `supabase/`, não invente md5 nem valor de dado.
- Outro agente mexe AO MESMO TEMPO em `src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts`, `useRevendaPlanejamento.ts`, `src/lib/manual/`, `erro-mensagem.ts` e `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts`. Não toque neles.
- Não suba servidor; não toque em 5190/5173/5191/5199. Não despache subagentes.
- Commits:
  - `git add -- <arqs> && git commit --only -m "test(deploy-e): …" -- <arqs>`;
  - rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`;
  - nunca stash, `add -A`, reset, amend, push.
- Relatórios com `git add -f`.
- `npm run build` OK e `npx tsc --noEmit 2>&1 | grep TS2304` vazio antes de cada commit que mexa em código.

## Entregue
- `harness-2-report.md` nesta pasta: tabela suíte × (D/A/X) × contagens antes e depois, o que mudou, bugs reais achados (se houver), commits.
- `harness-2-vermelhos-conhecidos.md`.

Para o coordenador: status, hashes, uma linha de testes, preocupações.
