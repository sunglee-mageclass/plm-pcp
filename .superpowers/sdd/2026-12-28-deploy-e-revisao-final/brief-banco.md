# Revisão final do Deploy E: BANCO (costuras entre as partes)

Você é o revisor final (Opus) do lado do banco do Deploy E. O Deploy E é UM deploy só, com 5 partes. Cada parte já passou pela própria revisão Opus:
- (a) campos obrigatórios: `993000..999600`;
- (c) card nasce no Desenvolvimento: `999700`;
- (d) grade PA/PI mão dupla: `999710..999760`;
- (b) segurança: `999800..999808` + `999890`;
- (e) setas ao vivo: sem banco.

Base = o que está no ar: commit `82dfa744` (branch `mural/integra`). Revise `82dfa744..<HEAD indicado no despacho>`, na worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`.

Seu foco é SÓ o que aparece quando as partes se juntam. Não refaça a revisão de cada parte.

## Entradas (nesta pasta)
- `entrada-funcoes-cruzadas.txt`: as funções redefinidas (`CREATE OR REPLACE`) em mais de uma migration nova, e a lista das 34 migrations.

## Perguntas
1. **Texto final de cada função cruzada.** Para cada função da lista, a última definição carrega as mudanças das definições anteriores, de outras partes? Exemplos: `salvar_explosao` (998000 → 998700 → 999720) e `salvar_config_loja` (993000 → 999500 → 999700). Ache a trava ou o campo que uma parte pôs e que a outra apagou ao recriar a função a partir de um texto antigo. Compare com `pg_get_functiondef` na cópia local, que já tem tudo aplicado, contra os arquivos.
2. **Ordem e volta.** Os `_down` (`supabase/rollback/`) em ordem inversa devolvem cada função ao texto da migration ANTERIOR, e não ao de produção, quando há mais de uma migration no meio. Confira:
   - as guardas de md5/texto de cada `_down` aceitam o ANTES e o DEPOIS certos;
   - nenhum `_down` de uma parte restaura um texto que perde a outra parte.
3. **Segurança × as outras partes.** A parte (b) mexe em EXECUTE, RLS e vínculos (`999890` só por RPC). Alguma RPC nova ou recriada em (a), (c) ou (d) ficou:
   - sem `REVOKE` de PUBLIC/anon/authenticated (invariante 9: wrapper + `_core`);
   - ou com o EXECUTE devolvido por um `CREATE OR REPLACE` posterior?
   Algum caminho de (a), (c) ou (d) grava no vínculo que a `999890` fechou para "só por RPC"?
4. **Auditoria e autor.** Nas funções cruzadas, o autor e a ação continuam indo para a Auditoria depois da junção?
5. **Menores adiados para a revisão final.** Junte os itens da área de banco dos ledgers:
   - `../2026-12-24-campos-obrigatorios/progress.md` (inclui a coluna no kanban);
   - `../2026-12-26-card-nasce-dev/revisao-opus-report.md` e `correcao-1-report.md`;
   - `../2026-12-26-grade-pa-pi-mao-dupla/progress.md`;
   - `../2026-12-27-seguranca-b/progress.md`.

   Procure "adiad", "deferred", "revisão final", "final review", "parked". Para cada item, diga se ainda vale e se bloqueia o deploy.

## Como
- Banco SÓ na cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Leitura, ou transação com `ROLLBACK`.
- `/tmp/dburl.txt` é PROIBIDO e `~/.sistrama/` nunca se lê.
- Nunca rode `\i` de migration dentro de transação de teste, nem `_down` na cópia principal.
- Nada de vitest sem caminho literal. Se rodar teste, use caminho literal e `DATABASE_URL` local, um arquivo de integração por vez.
- Não suba servidor e não toque nas portas 5190/5173/5191/5199. Não mude código. Não despache subagentes.

## Entregue
`revisao-banco.md` nesta pasta:
- veredito APROVA ou RESSALVAS;
- achados C/I/M, cada um com arquivo:linha e prova (consulta ou diff);
- a tabela dos menores adiados, com as colunas ainda vale / bloqueia / sugestão.

Commit só desse arquivo:
- `git add -f -- <arq> && git commit --only -m "docs(deploy-e): revisao final banco" -- <arq>`
- rodapé `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

Para o coordenador: veredito, contagem C/I/M e hash.
