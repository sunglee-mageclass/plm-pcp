# Preparar a loja de teste da prévia 5190 e fechar o roteiro

Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/deploy-e`. O roteiro já escrito é `roteiro-previa-deploy-e.md`, nesta pasta. Ele tem itens **[PREPARAR]** e algumas dúvidas. Você prepara os dados e fecha o texto.

## Fatos que o coordenador confirmou
- A prévia 5190 já está no ar e serve esta worktree com a cópia local. Não mexa nela, não reinicie.
- O DONO entra com a PRÓPRIA conta, que é super admin na cópia local. Ele troca a loja ativa para "Loja Debugger 20261227-2101" (tenant `ca1b0a6f-1a51-496c-a349-9d98c154e579`). Como super admin, ele abre a Config da Loja e o bloco "Campos obrigatórios da loja".
- O 2º navegador (setas, presença) usa `dbg-editor-a@debugger.test`, papel `user`, e é o único que o roteiro cita. As senhas ficam com Claude: nunca no texto.
- Os textos finais da Correção 2 estão no commit `548c8557`:
  - "Nada foi salvo. Para gravar o preço, escolha a Categoria: o cadastro do produto é criado no Salvar.";
  - "A Categoria escolhida não tem Grupo: …".

  Acrescente ao bloco da Correção 2 a variante "digitar o preço sem escolher Categoria". Ela usa o card `C2 PI sem categoria`. Aproveite e reorganize para que cada card seja usado uma vez só.

## O que fazer
1. **Leia o roteiro.** Para cada [PREPARAR] e cada dúvida das "Fontes", crie os dados na loja de teste OU ajuste o texto para o que já existe nela. Confira os nomes reais: as colunas do kanban da loja, se o kanban automático está ligado e os nomes dos cards. Troque "coluna do meio" pelo nome real.
2. **Como criar os dados:**
   - De preferência pelas RPCs que a tela usa, como `authenticated`, com `set_config('request.jwt.claims', …)` do usuário `dbg-editor-a`, ou de um admin da loja se precisar.
   - Para montar estado que a tela não cria direto (OC recebida, custo fechado), siga os helpers de `tests/integration/` como modelo.
   - Tudo SÓ nesta loja e COMMITADO no banco local, porque o dono vai ver. Nunca outra loja, nunca Ave Rara.
   - Dê nomes claros aos cards: "PREVIA (d) PA com OC", e assim por diante.
3. **Usuário de outra loja (setas, item h):** se precisar, use uma loja Debugger que já existe (ex.: `dbg-64a-admin`) e só a cite como "peça a Claude". Senão, deixe o item fora e diga isso.
4. **Ajuste o roteiro:**
   - sem [PREPARAR] pendente;
   - nomes reais;
   - "Antes de começar": a conta do dono, a troca de loja ativa, Cmd+Shift+R e o aviso de que Claude não roda testes no banco durante a prévia;
   - mais curto, se der: alvo de cerca de 2 páginas, sem perder passo.
5. **Confira no banco que cada dado preparado está como o roteiro diz.** Liste os ids no relatório.

## Regras duras
- Banco SÓ na cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. `/tmp/dburl.txt` é PROIBIDO; `~/.sistrama/` nunca.
- Nada em `supabase/`, `src/` ou `tests/`. Não crie migration.
- Não suba servidor. Não toque em 5173/5190/5191/5199. Não despache subagentes.
- Nunca apague dados que já existem na loja. Só crie.
- Commit do roteiro e do relatório: `git add -f -- <arqs> && git commit --only -m "docs(deploy-e): …" -- <arqs>`, com o rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Entregue
- `roteiro-previa-deploy-e.md` atualizado.
- `palco-previa-report.md` com: dados criados (ids), o que mudou no roteiro, o que ficou de fora e por quê.
- Para o coordenador: status, hash e preocupações.
