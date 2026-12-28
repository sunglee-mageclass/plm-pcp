# Harness 1: suítes vermelhas pela junção do Deploy E (antes do kit)

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`, branch `deploy-e/integra`.

Convenção do projeto (T18): uma suíte que o próprio Deploy E quebrou é corrigida antes do deploy. Corrigir aqui é acertar o TESTE ou o harness para o texto e a ordem que o Deploy E criou. NUNCA afrouxe uma trava do banco e NUNCA mude migration.

Leia antes:
- nesta pasta: `correcao-1-review.md`, a seção da preocupação (3), com a lista e a causa de cada vermelho;
- nesta pasta: `revisao-banco.md`;
- `docs/regras/deploys-e-volta.md`, a parte da ordem de ida e volta do Deploy E.

## Itens

1. **`corvo-transicoes`** (25 casos): o harness roda o `_down` da 999500 com a 999600 ainda viva. Faça o harness seguir a ordem LIFO certa: desfazer a 999600 antes, ou a mesma solução que os outros arquivos `obrig-*` já usam, como o `desfazE2SePreciso` da correção 1.
2. **Pinos de md5** em `bxe-detector`, `explosao-gravadores` e `fechamento-guarda-preco`.
   - Atualize para o texto de hoje, conferindo com `pg_get_functiondef` na cópia.
   - Onde o pino representa um "texto de produção esperado" pela guarda de uma migration, use o valor que a guarda aceita.
   - Não invente valor.
3. **`urg-a3-extrato`** (`e1b4_down`) e a lista fixa de **`loss-geral`**: o mesmo critério, acertar para a junção.
4. **As 2 linhas da "Loja Debugger 64-A"** que fazem o `_down` da 450000 recusar (`lossg450_down`).
   - NÃO apague dado da cópia.
   - Faça o harness passar a confirmação que a 450000 oferece, ou isolar essas linhas dentro da transação do teste, se der.
   - Se nenhuma das duas der, PARE nesse item e explique.
5. **`seg-s3c`:** o vermelho por cadeias de md5 que não são a `52dea1d7`. O mesmo critério do item 2.
6. **m-2 da re-revisão:** em `tests/integration/card-nasce-desenvolvimento.test.ts`, o `RESET ROLE` dentro do `finally` esconde o erro original. Guarde o erro e relance depois do reset, ou use o padrão que outros testes usam.
7. **m-1 da re-revisão:** em `src/lib/manual/conteudo/criacao.ts:518`, troque "tudo de uma vez" por "no mesmo Salvar", ou frase equivalente que não sugira uma gravação só.
8. **Prova pendente:** o card comprado (PA ou PI), com Preço obrigatório, sem cadastro do produto e com a Categoria vazia.
   - Escreva 1 teste de integração que mostre como a pessoa sai desse caso pelo caminho real: a RPC que a tela chama e a ordem de chamadas que a tela faz, com `src/` como fonte.
   - Se não houver saída (beco), o teste fica marcado `it.skip`, com um comentário dizendo "beco pré-existente", e você explica no relatório. NÃO conserte o banco.

## Conferência
- Rode cada arquivo citado ANTES e DEPOIS, um por vez, com caminho literal e `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Registre as contagens.
- Rode também, depois, `obrig-campos-integracao`, `obrig-portas`, `obrig-inicio-kanban` e `card-nasce-desenvolvimento`, que precisam continuar verdes.
- `npm run build` OK e `npx tsc --noEmit 2>&1 | grep TS2304` vazio.

## Regras duras
- Banco SÓ na cópia local. `/tmp/dburl.txt` é PROIBIDO e `~/.sistrama/` nunca se lê.
- Nunca rode `\i` de migration dentro de transação de teste fora do padrão que o harness já usa, nem `_down` na cópia principal fora de transação.
- Não mude nada em `supabase/`. Só `tests/`, mais a frase do item 7.
- Não suba servidor e não toque nas portas 5190/5173/5191/5199. Não despache subagentes.
- Commits pequenos, um por item ou grupo:
  - `git add -- <arqs> && git commit --only -m "test(deploy-e): …" -- <arqs>`;
  - rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`;
  - nunca use stash, `add -A`, reset, amend ou push.
- O relatório vai com `git add -f`, porque `.superpowers/` é ignorado.

## Entregue
`harness-1-report.md` nesta pasta, com:
- cada item: a causa confirmada, o que mudou, e as contagens antes e depois;
- o resultado do item 8 (saída provada, ou beco);
- os commits.

Para o coordenador: status, hashes, uma linha de testes, preocupações.
