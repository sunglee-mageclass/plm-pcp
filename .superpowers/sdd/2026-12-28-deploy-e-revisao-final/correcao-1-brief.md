# Correção 1 da revisão final do Deploy E (onda única)

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`, branch `deploy-e/integra`. Base desta rodada: o HEAD atual.

Leia antes de começar:
- `revisao-banco.md`: achados I-1 e M-1 a M-5, com prova;
- `revisao-telas.md`: M3 e a seção 6, a frase do Manual;
- `docs/regras/seguranca.md`, `docs/regras/deploys-e-volta.md` e `docs/regras/auditoria.md`, porque você mexe em migration.

Todos ficam nesta pasta, menos os três de `docs/regras/`.

## O que corrigir (7 itens)

1. **I-1, o mais importante.** A guarda da `supabase/migrations/20261231999500_*.sql` (perto de `:55` e `:65`) precisa aceitar também o texto de `salvar_config_loja` deixado pela 999700 (md5 `e7133f6e…`; confira o valor completo na cópia local). Nesse caso a migration NÃO redefine a função, porque a 999700 já contém a 999500 inteira.
   - Isso faz a sequência "soltar o freio geral" (`deploys-e-volta.md`, perto de `:118`: `994000 → 998600 → 999500 → 999600`) andar até o fim com a (c) no ar.
   - **Regra dura:** o texto da função que a 999500 CRIA continua byte a byte igual. As guardas da 999700 e das seguintes dependem desse md5. Mude só a guarda/desvio.
   - Confira se a 999600 tem o mesmo problema mais à frente na sequência e trate do mesmo jeito, se tiver.
   - O `_down` correspondente: confira se precisa do mesmo desvio. Se precisar, acerte.
   - Atualize `deploys-e-volta.md` se a sequência mudar.
   - Prova: `tests/integration/obrig-campos-integracao.test.ts:404` passa.
   - Se o teste aplica a sequência, ele mostra que ela vai até o fim com a 999700 viva, sem deixar a 994000/998600 gravadas pela metade.
2. **M-1:** os 7 vermelhos de `obrig-portas` causados pela (d).
   - 3 são pinos de md5: atualize para o texto de hoje, conferindo com `pg_get_functiondef` na cópia.
   - 4 são de fixture: a grade inicial roda ANTES de o produto existir, como no app real. Não afrouxe a trava `grade_cor_sem_variante`.
3. **M-2:** o teste `obrig-campos-integracao.test.ts:423` passa a esperar a recusa do `999500_down` com a 999700 viva. Essa é a ordem LIFO certa.
4. **M-3:** o comentário desatualizado de `_obrig_conferir_direto`.
   - Se o comentário fica DENTRO do corpo de uma função numa migration, NÃO mexa e anote no relatório: mudar o corpo muda o md5 que outras guardas conferem.
   - Corrija só se estiver fora do corpo (ou num arquivo de regra).
5. **M-5:** `tests/integration/card-nasce-desenvolvimento.test.ts:455` liga o produto por UPDATE direto de `modelo_id`, o caminho que a 999890 fechou. Passe a usar o caminho real, a RPC que a tela usa (`criar_produto_no_card` ou a que o código chamar hoje; ache em `src/`), no papel `authenticated` com claims de JWT, para provar o caminho de verdade.
6. **Telas M3:** em `src/lib/config-loja-colab.ts:30`, o comentário "Contagem ATUAL = 32" passa a dizer 35, que é o que o teste fixa.
7. **Frase do Manual** (`src/lib/manual/conteudo/criacao.ts`, seção "Produto Acabado, Produto Importado e card comprado"): "Se o card ainda não tem cadastro do produto e o Preço é obrigatório, salve o preço primeiro."
   - Confira no código (o caminho de `card_sem_produto_comprado` em `src/`, a 9B-fix) o que a tela faz HOJE e reescreva a frase para o que acontece.
   - Confira também a tradução da chave em `src/lib/erro-mensagem.ts`; se a tradução disser o contrário do que a tela faz, acerte a tradução.
   - NÃO mude o texto do RAISE no banco, porque muda o md5 de função.

## Conferência
- `npm run build` OK e `npx tsc --noEmit 2>&1 | grep TS2304` vazio.
- Testes de integração um por vez, caminho literal, `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`:
  - `obrig-campos-integracao`;
  - os arquivos `obrig-portas*` (ache com `git ls-files tests | grep obrig-portas`);
  - `card-nasce-desenvolvimento`;
  - os do Manual (`manual-*` em `tests/unit` que leiam `criacao.ts`);
  - o teste do `config-loja-colab`;
  - os `seg-b-*` que tocam produto/vínculo (pelo menos o do vínculo só por RPC).
- Registre antes e depois de cada um.
- Banco SÓ na cópia local. `/tmp/dburl.txt` é PROIBIDO e `~/.sistrama/` nunca se lê.
- Nunca rode `\i` de migration dentro de transação de teste, nem `_down` na cópia principal.
- A cópia local já tem a 999500 aplicada: a mudança do ARQUIVO vale para o deploy. Prove o desvio novo com o teste e/ou com um `psql` numa transação com `ROLLBACK`, se der, sem aplicar a migration na cópia principal.

## Commit
- Um commit por item ou por grupo pequeno: `git add -- <arqs> && git commit --only -m "fix(deploy-e): …" -- <arqs>`.
- Rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Nunca use stash, `add -A`, reset, amend ou push.
- Não suba servidor e não toque nas portas 5190/5173/5191/5199. Não despache subagentes.

## Entregue
`correcao-1-report.md` nesta pasta, com:
- cada item: o que mudou, arquivo:linha e o teste que prova;
- o md5 antes/depois do texto da função criado pela 999500 (precisa ser IGUAL);
- a lista de commits.

Para o coordenador: status, hashes, uma linha de testes, preocupações.
