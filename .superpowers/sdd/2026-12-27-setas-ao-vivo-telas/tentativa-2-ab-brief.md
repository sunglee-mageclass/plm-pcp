# A/B no mesmo horário: 1b × 2 (setas ao vivo, Deploy E parte e)

Você só MEDE e não muda código do app. Pasta: `.superpowers/sdd/2026-12-27-setas-ao-vivo-telas/` (worktree `deploy-e`).

## Por quê
A tentativa 2 (`887350c6`) trouxe uma dispersão nova no 6c (eu rolando + B e C varrendo campos).
- Base estreita: script 9,8 a 11,8 ms/s.
- Com setas, larga: 165 a 211 na corrida 2 e até 284 na corrida 1, onde 1 janela deu 4,88 ms/quadro.
- Na 1b o mesmo 6c deu 210 a 212.

A pergunta é se a dispersão vem da mudança da tentativa 2 ou do ambiente (a corrida 1 foi interrompida, e a rep 2 saiu alta nas duas).

Uma suspeita, para conferir e não para assumir: na rolagem, cada quadro é um tique de reposição. A 2 monta um `Map` de ~1.108 entradas por render, o que gera lixo para a coleta de memória. Isso explicaria uma mediana melhor com uma cauda pior.

A 8c da linha de base é de outro horário. Este A/B também dá um número da 8c medido lado a lado.

## Versões
- **A = 1b:** código em `eb0326cb`. O `src` é igual ao de `43ecd953`; confira com `git diff 43ecd953 eb0326cb -- src`, que deve sair vazio.
- **B = 2:** código em `887350c6`.

Crie 2 worktrees temporárias, destacadas: `git worktree add --detach <pasta no scratchpad ou em /private/tmp/...> <commit>`. Cada uma precisa do `.env` LOCAL que o `servidor.sh` espera; leia `debugger/RELATORIO-INFRA.md` para ver como ele monta o vite (`vite.config.palco-5199.mjs`, `REPO`).

Se o `servidor.sh` não aceitar outra pasta, PARE e explique no relatório. Não improvise apontando o vite para o `.env` do repo, que aponta para produção.

No fim, remova as worktrees com `git worktree remove`. Só essas duas.

## Carga (congelada)
- Os mesmos scripts e os mesmos parâmetros:
  - `node tentativa-2-medida-8c.mjs`, só a 8c/9c sem Profiler, se o script permitir; senão o script inteiro;
  - `node medida-setas.mjs --campos` (9c/6c).
- Cada um com saída de prefixo próprio (`ab-1b-…`, `ab-2-…`), mudando SÓ os nomes de saída, como na tentativa 2.
- Ordem alternada A B A B: 2 rodadas completas de cada versão, com `servidor.sh descer` / `subir <worktree>` entre elas.
- Prove a cada subida que o código servido é o certo: `indiceDosCampos` presente só em B.
- Mesma loja do palco ("Loja Debugger 20261227-2101"), Coleção Medida Setas, Sub M3.

## Entregue
Relatório `tentativa-2-ab.md` com:
- tabela A × B (8c delta, 6c delta, ms/quadro e janelas > 4 ms/quadro, longas, 9c);
- a dispersão por versão: base e com, de cada janela;
- o veredito, em uma de três frases:
  - "dispersão vem da 2";
  - "dispersão é do ambiente (aparece nas duas)";
  - "inconclusivo".

Se o Chrome permitir, anote também a contagem de coletas de memória (CDP `HeapProfiler`, ou `Performance.getMetrics` com `JSHeapUsedSize`/GC) por janela no 6c, só como pista.

Commit só dos seus arquivos novos:
- `git add -f -- <arq> && git commit --only -m "docs(setas-e): A/B 1b x 2" -- <arq>`
- rodapé `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Regras duras
- Banco: só a cópia local 127.0.0.1:54422. `/tmp/dburl.txt` é proibido e `~/.sistrama/` nunca se lê.
- Nunca toque nas portas 5190/5173/5191. Não mate processo que você não iniciou.
- No fim, `servidor.sh descer` e nada rodando.
- Nada de vitest. Não toque em `melhoria-peso.md` nem em `progress.md`.

Para o coordenador: status, hash, a tabela curta e o veredito.
