# Correção 2: card comprado sem cadastro + Preço obrigatório (achado do Deploy E, só TELA)

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`, branch `deploy-e/integra`.

## O problema (provado pelo harness 1)
Leia nesta pasta `harness-1-report.md`, item 8, e o teste `tests/integration/obrig-comprado-sem-cadastro-sem-categoria.test.ts`.

Caso: card comprado (PA ou PI), sem cadastro do produto, Categoria vazia no banco, numa coluna que exige o Preço (Deploy E parte a).

O que o Salvar do Sheet faz hoje:
1. `salvar_card_comprado_com_preco` → `card_sem_produto_comprado`.
2. Volta para `salvar_card_planejamento` sem preço → recusado (`obrigatorios_faltando … preco_venda_preenchido`), inclusive a Categoria sozinha.
3. A auto-criação do cadastro (`criar_produto_no_card`, que aceita a Categoria do RASCUNHO) nunca é alcançada.

A pessoa vê "preencha: Preço" e não consegue sair. O botão "Criar produto acabado" (só PA) funciona, mas fecha o Sheet e perde o rascunho.

## O que fazer (decisão do coordenador: só tela, NUNCA afrouxar trava do banco, NUNCA mudar migration)
1. **No Salvar do Sheet** (`usePlanejamentoSave.ts`, mais `useRevendaPlanejamento.ts` se for por lá; as linhas que o relatório cita):
   - Condição: card comprado sem cadastro E o rascunho tem grupo + Categoria.
   - Crie o cadastro ANTES (`criar_produto_no_card` com a Categoria do rascunho, o mesmo que o botão B e a auto-criação já usam).
   - Depois siga o caminho com preço (`salvar_card_comprado_com_preco` / `gravarPrecoSeparado`, conforme o tipo), no mesmo Salvar.
   - Vale para PA e PI.
   - Não feche o Sheet e não perca o rascunho.
   - Se o card já tem cadastro, nada muda.
2. **Se o rascunho NÃO tem Categoria** (ou grupo), a recusa "falta Preço" precisa dizer à pessoa o que fazer. Exemplo: "Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar." Use o lugar onde a tela já traduz essa recusa (`erro-mensagem.ts` e/ou o aviso dos obrigatórios), em português simples. Mensagem de RAISE continua ASCII; não mude o banco.
3. **Se a criação do cadastro der certo e o Salvar seguinte falhar** (outro obrigatório faltando): o cadastro fica ligado ao card, igual ao botão B. Aceitável. Garanta que a tela recarregue o estado (invalidar as queries do card e do produto) para o próximo Salvar seguir pelo caminho com cadastro.
4. **Erros:** nunca decida "vazio" a partir de `data ?? []` de consulta que pode ter falhado. Erro de `criar_produto_no_card` = parar e mostrar, sem seguir.
5. **Manual:** em `src/lib/manual/conteudo/` (procure a frase do preço em card comprado, por exemplo `criacao.ts:518`), diga em uma frase que, com Categoria escolhida, o Salvar cria o cadastro e grava o preço.
6. **Teste:** em `obrig-comprado-sem-cadastro-sem-categoria.test.ts`, acrescente o caso que segue a NOVA ordem da tela (criar cadastro pela Categoria do rascunho → salvar com preço) para PA e para PI, como `authenticated`, provando que passa e que o preço fica gravado. Os casos existentes continuam.
   - Se der para isolar a decisão de ordem numa função pura, faça e cubra com teste de unidade em `tests/unit/`.
7. **Navegador (obrigatório):** suba o Debugger `"/Users/sunglee/PLM + Criação/debugger/servidor.sh" subir deploy-e` (porta 5199), numa loja de teste descartável. NUNCA a Ave Rara.
   - Monte o caso (Preço exigido na coluna, card PA e card PI sem cadastro e sem Categoria) e faça pela tela: escolher a Categoria, digitar o preço, Salvar.
   - Confira no banco que o cadastro e o preço gravaram, e que o Sheet não fechou.
   - Prints em `$D/correcao-2-prints/`. No fim: `servidor.sh descer`.
   - Não toque em 5190/5173/5191.

## Conferência
- Os arquivos que você mudar/rodar, um por vez, com caminho literal e `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`.
- Também: `obrig-preco-comprado`, `obrig-campos-integracao`, `obrig-portas`, `obrig-inicio-kanban`, `card-nasce-desenvolvimento`. Precisam ficar verdes.
- `npm run build` OK e `npx tsc --noEmit 2>&1 | grep TS2304` vazio.

## Regras duras
- Banco SÓ na cópia local. `/tmp/dburl.txt` PROIBIDO; `~/.sistrama/` nunca.
- Nada em `supabase/`.
- Outro agente está mexendo em testes ao mesmo tempo (harness 2). Não mexa em `tests/integration/*-helpers.ts`, `seg-*`, `lacrado-*`, `pa-prazo-*`.
- Não despache subagentes.
- Commits pequenos:
  - `git add -- <arqs> && git commit --only -m "fix(deploy-e): …" -- <arqs>`;
  - rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`;
  - nunca stash, `add -A`, reset, amend, push.
- Relatório com `git add -f`.

## Entregue
`correcao-2-report.md` nesta pasta: o que mudou (`arquivo:linha`), testes antes e depois, o resultado do navegador com os prints, commits. Para o coordenador: status, hashes, uma linha de testes, preocupações.
