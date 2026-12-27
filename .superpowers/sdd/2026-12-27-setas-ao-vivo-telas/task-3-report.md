# Relatório da Tarefa 3 (setas ao vivo: card, Plan. Tecido, Explosão + carries A e B)

Status: DONE (3 pequenos acréscimos ao brief, listados em "Desvios"; observações no fim).
Executor: Sonnet 5.5, worktree `deploy-e`. Nenhum subagente despachado, nenhuma aplicação subida, nenhuma porta tocada.

## Commits (em ordem)

| Hash | Mensagem | Arquivos |
|---|---|---|
| `545032d9` | `fix(setas-e): CursoresDoRegistro, rolar sem mexer o mouse apaga a seta (mover(null) uma vez) e comentario de alvo fora do scope` | `src/components/shared/CursoresDoRegistro.tsx`, `tests/unit/cursores-do-registro.test.ts` |
| `17d32e56` | `feat(setas-e): setas ao vivo no card, no Plan. Tecido e na Explosao` | `PlanejamentoDetail.tsx`, `PlanTecidoSheet.tsx`, `ExplosaoDetail.tsx`, `tests/unit/cursores-do-registro-telas.test.ts` (novo) |
| (este) | `docs(setas-e): relatorio da tarefa 3` | este arquivo |

Dois commits, como o coordenador preferiu (carries A+B primeiro, telas depois).

## Carries A e B (commit `545032d9`)

TDD: 8 testes novos em `tests/unit/cursores-do-registro.test.ts` (bloco "rolar sem mexer o mouse (carry A da Tarefa 3)"); antes do código 5 falharam e 3 passaram (os 3 que já valem sem o código: "scroll sem pointermove", "pointerleave e depois rolagem" e "dedo"; ficam como controle).

`CursoresDoRegistro.tsx`, só dentro do efeito "o meu ponteiro":
- `dentro` (true no `pointermove` de mouse/caneta, false no `pointerleave`) e `enviouAncora` (true quando o quadro chama `mover` com âncora, false quando chama `mover(null)` e no `pointerleave`).
- ouvinte `scroll` no `scopeEl` com `{ capture: true, passive: true }`; se `dentro && enviouAncora`: `ultimo = null`, cancela o quadro pendente, `enviouAncora = false`, `mover(null)`. Senão não faz nada (não repete o "saí" a cada evento de rolagem). O próximo `pointermove` volta a ancorar. O ouvinte sai na limpeza (com `{ capture: true }`, senão o `removeEventListener` não casa).
- o efeito de reposição de quem RECEBE ficou igual.
- Carry B: comentário do alvo fora do scope agora diz "a seta some (mover(null))". Também acrescentei 1 linha no cabeçalho do arquivo explicando a rolagem sem mouse.

Testes do carry A (os 5 pedidos + 3 extras):
1. ponteiro sobre campo + quadro (âncora `c:`) → scroll no scope → `mover(null)` 1 vez; 2º e 3º scroll seguidos → nenhuma chamada nova;
2. scroll sem `pointermove` antes → `mover` não chamado;
3. depois do scroll, novo `pointermove` + quadro → `mover` com âncora de novo (e rolar de novo apaga de novo);
4. scroll de um filho com rolagem própria (evento não borbulha; o teste prova com um ouvinte sem captura que ele NÃO vê o evento) → `mover(null)`;
5. `pointerleave` e depois scroll → nada além do próprio "saí";
6. (extra) quadro pendente de um `pointermove` novo é cancelado pela rolagem: o quadro não manda a âncora velha depois do `null`;
7. (extra) dedo (`touch`) nunca arma a rolagem: rolar com o dedo não chama `mover`;
8. (extra) o ouvinte `scroll` entra com `{ capture: true, passive: true }` e sai (com `capture: true`) quando a companhia vai embora (`outros: 0`).

## Telas (commit `17d32e56`)

Uma linha `<CursoresDoRegistro … />` logo depois do `ColabPresenceOverlay` e um `import` em cada arquivo; nenhuma outra linha mudou, sem condição de leitura:

| Arquivo | Marcação |
|---|---|
| `PlanejamentoDetail.tsx` | `tela="modelo" registroId={modeloId} scopeRef={colabScopeRef}` (card novo: `modeloId` nulo = sem canal = sem seta) |
| `PlanTecidoSheet.tsx` | `tela="plan-tecido" registroId={colecaoId} scopeRef={colabScopeRef}` |
| `ExplosaoDetail.tsx` | `tela="explosao" registroId={modeloId} scopeRef={colabScopeRef}` |

`tests/unit/cursores-do-registro-telas.test.ts` (ambiente node, `readFileSync`): exporta `TELAS: Array<{ arquivo; tela: TelaCursor; registro; ref }>` (a Tarefa 4 aumenta). Por tela: importa de `@/components/shared/CursoresDoRegistro`; exatamente 1 `<CursoresDoRegistro`; marcação com `tela=`, `registroId={…}`, `scopeRef={…}` e sem `readOnly`/`somenteLeitura`; `scopeRef` igual ao do `ColabPresenceOverlay` do arquivo; fica logo depois do overlay (só espaço em branco no meio, ou seja, sem `{cond && …}`). Mais 2 casos globais: nenhum `tela` repete (e cada um está declarado em `TelaCursor`); `CursoresDoRegistro.tsx` e `ancora-dom.ts` sem `supabase` (sem diferenciar maiúscula), sem `.channel(` e sem `"t:` NO CÓDIGO (os comentários de `//` são retirados antes, porque dizem "Supabase" em texto corrido).
Antes das telas: 12 de 17 falharam (4 por tela); os 5 que já passam são controles (scopeRef do overlay, tela única, guarda de canal).

## Testes (números)

Todos com `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`, caminho literal, um arquivo por vez:
- `cursores-do-registro.test.ts`: 33/33 (25 antigos + 8 novos).
- `cursores-do-registro-telas.test.ts`: 17/17.
- `obrigatorios-salvar-tela.test.ts` 56/56, `plan-tecido-loss-render.test.ts` 23/23, `seg-s3d-tela.test.ts` 3/3.
- `realtime-canais-drift.test.ts` 19/19, `ui-padroes-antidrift.test.ts` 8/8.
- Além do pedido: os 93 arquivos de `tests/unit/` que citam `PlanejamentoDetail.tsx`, `ExplosaoDetail.tsx`, `PlanTecidoSheet.tsx` ou `CursoresDoRegistro` (lista por `grep -l`, depois 1 `vitest run <caminho literal>` por arquivo, em laço): 93 de 93 passaram, 0 falhas.
- `npm run build` sem erro (2 vezes: antes de cada commit); `npx tsc --noEmit 2>&1 | grep TS2304` vazio.

## Desvios e dúvidas

- Os carries A e B foram feitos como decididos. Acréscimos meus ao Step 1 do brief (nenhum muda o código das telas):
  1. teste de canal (`supabase`, `.channel(`, `"t:`): tira os comentários `//` antes e ignora maiúscula/minúscula em `supabase`. Motivo: os dois arquivos citam "Supabase" em comentário de texto corrido; assim a guarda olha só o código e pega até `Supabase` com S maiúsculo num import. Uma checagem literal (só minúsculo, no fonte cru) também passaria hoje; a versão com comentários removidos é só mais rígida.
  2. teste de ADJACÊNCIA: só espaço em branco entre o `ColabPresenceOverlay` e o `<CursoresDoRegistro` (prova "sem condição"). A Tarefa 4 herda essa regra nos 3 arquivos de OC: o `ColabPresenceOverlay` das OCs também tem de ficar imediatamente antes do `CursoresDoRegistro` (na rota de OC Tecido o overlay fica na rota, não no `OcTecidoForm`).
  3. teste de `readOnly|somenteLeitura` na marcação (o plano manda não condicionar a leitura).
- Leitura de `docs/regras/ui-edicao.md` e `docs/regras/colaboracao-e-carga.md` (grep por seta, cursor, rolagem, scroll): nada contradiz o carry A nem a posição de montagem; só `colaboracao-e-carga.md:125` cita "setas" (ida e volta da policy 999805). As regras de setas/rolagem ainda não estão escritas nesses docs: fica para a Tarefa 5 (Manual e docs), que deve registrar que rolar sem mexer o mouse apaga a seta.
- Observação 1: o laço de 93 arquivos foi além do que o brief pediu (3 arquivos nomeados). Foi 1 arquivo por execução, caminho literal, banco local; não houve glob nem suíte inteira. Se o coordenador não quiser esse tipo de laço, avise.
- Observação 2 (não bloqueia): `aoRolar` também apaga a seta quando a rolagem não foi do usuário (ex.: `scrollIntoView` programático ao focar um campo). É o comportamento "na dúvida, não desenhar" do carry; o próximo `pointermove` recoloca a seta.
- Observação 3: no Plan. Tecido, o `<main>` do scope tem `max-md:hidden` fora da aba "canvas"; no celular o componente já não abre canal, então não há efeito.
- Observação 4: o teste estrutural exige o componente "logo depois" do overlay (só espaço em branco entre os dois). Se uma tarefa futura quiser mover a linha, o teste avisa, de propósito.
