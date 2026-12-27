# Conferência geral da parte (b) — relatório

Worktree `deploy-e`, HEAD `b4a496c0`, 27/dez/2026 ~20h UTC. Banco: só a cópia local (127.0.0.1:54422). Vitest sempre com caminho literal e `DATABASE_URL` local, um arquivo por vez. Nenhum código editado.

## Veredito: VERDE COM HERDADOS

Nenhum vermelho novo. Todo vermelho tem causa nas famílias herdadas (cadeia de `_down` que recusa porque há migration por cima na cópia; md5 de `_exportar_produtos_core`; `salvar_oc_tecido` de 4 args). Uma mensagem (seg-s5, 1 teste) não estava citada no brief — ver destaque 2.

## 1. seg-b-* (um por vez)

| Arquivo | Resultado |
|---|---|
| seg-b-card-com-oc-corrida | 7/7 passou |
| seg-b-card-com-oc | 18/18 passou |
| seg-b-criar-e-ligar-corrida | 13/13 passou |
| seg-b-criar-e-ligar | 22/22 passou |
| seg-b-item-recebido | 19/19 passou |
| seg-b-loja-fk-drift | 4/4 passou |
| seg-b-loja-fk | 24/24 passou |
| seg-b-loja-leituras | 13/13 passou |
| seg-b-presenca-policy | 13/13 passou |
| seg-b-produto-grade-real | 28/28 passou |
| seg-b-rls-todas | 8/8 passou |
| seg-b-vinculo-so-rpc | 18/18 passou |
| seg-b-realtime-e2e (`SEGB_REALTIME=1`) | 16 passou, 1 pulado (o P8, `it.skip` declarado no próprio teste) |

Total seg-b: 203 passaram (187 nos 12 arquivos + 16 do realtime), 1 pulado de propósito, 0 falhou.

Nota sobre o realtime-e2e: só com `SEGB_REALTIME=1` ele FALHA por falta de ambiente (exige `SEGB_REALTIME_URL`, `SEGB_ANON_KEY`, `SEGB_JWT_SECRET`; o brief não os cita). A 1ª tentativa falhou assim (17 pulados, suíte vermelha por ambiente). Na 2ª (a única com ambiente) li `ANON_KEY`/`JWT_SECRET` de `supabase status -o env` em `banco-local/` para variáveis só do próprio comando (sem imprimir, sem arquivo) e `SEGB_REALTIME_URL=http://127.0.0.1:54321`, como o cabeçalho do teste manda. Resultado acima. A exceção declarada do teste (1 gravação comitada `UPDATE modelos SET nome = nome` numa loja descartável, sem gatilho) rodou 1 vez na 2ª execução.

## 2. Herdados (um por vez)

| Arquivo | Resultado | Esperado | Causa (mensagem) |
|---|---|---|---|
| seg-s1 | 14 falharam, 0 passaram | 14 | 13 × `e1b4_down: public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb) com texto inesperado (md5 9e71aba7…) - outra frente mexeu; desfaca-a antes`; 1 × `lossg440_down: a chave _explosao_semente_vazia() esta LIGADA (a 450000 esta por cima) - desfaca a 450000 antes` |
| seg-s5 | 9 falharam | 9 | 8 × `s3a_gates: public.salvar_oc_tecido(uuid,jsonb,jsonb,integer) com texto inesperado (md5 ausente)` (a de 4 args apagada em 04/nov); 1 × `s5_privilegios_down: default ACL de tabelas do postgres em public inesperado (anon=Dxtm/postgres,authenticated=arwdDxtm/…)` |
| seg-s3d | 16 falharam, 4 passaram (de 20) | 16 de 20 | 15 × `dlr840_down: rode 20261231850000_…_down antes (_exportar_produtos_core ainda cita data_lancamento_real)`; 1 × `lossg440_down` (mesma de cima) |
| lacrado-pedido | 32 falharam | 32 | 32 × `lacrado500_dep: public._exportar_produtos_core(...) com texto desconhecido (md5 c5b32435…) - nada foi mudado` |
| lacrado-excluir-comprado | 19 falharam | 19 | 19 × `lacrado500_dep` (mesma md5 c5b32435…) |
| e2-grade-anti-drift | 37/37 passou | verde | — |

Todos os números batem exatamente com os do brief. Nenhum vermelho com causa fora das famílias herdadas, com a ressalva do destaque 2.

Por que não é da (b): as 9 migrations da (b) (`999800`…`999808`, `999890`) não redefinem `salvar_plan_tecido_cards`, `salvar_oc_tecido` nem `_exportar_produtos_core` (grep vazio) e não mexem em `DEFAULT PRIVILEGES` (grep vazio, ida e volta). A última migration que define `salvar_plan_tecido_cards` é a `640000_auditoria_acoes` (20/dez).

## 3. Build, tipos, lint

| Verificação | Resultado |
|---|---|
| `npm run build` | OK (exit 0, 25,6 s) |
| `npx tsc --noEmit` | exit 0, 0 erros; `grep TS2304` vazio |
| `npm run lint` | exit 1 (pré-existente): 161.995 erros no repositório (154.543 `prettier/prettier`, 7.452 outros: 7.322 `no-explicit-any`, 27 `no-control-regex`, 27 `rules-of-hooks`, 21 `no-unused-expressions`, 15 `no-regex-spaces`…) e 196 avisos |

Arquivos de `src/` tocados pela (b) (`git diff --name-only 16f1ee73..HEAD -- src`, 32 arquivos): têm 6.562 erros (6.202 prettier + 354 `no-explicit-any` + 6 `no-unused-expressions`; 0 `rules-of-hooks`). Comparado com o mesmo conjunto em `16f1ee73` (medido arquivo a arquivo com `eslint --stdin`): os 28 arquivos que já existiam tinham 6.495 erros (6.132 prettier) e agora 6.548; os 4 arquivos novos (`enviarSeEntrado.ts`, `useCardsComOc.ts`, `useNomesColab.ts`, `realtime/topico.ts`) somam 14 (11 prettier, 3 `any`). Erros que não são prettier: 363 → 360 no total (a (b) tirou 8 e pôs 5 `any` novos: `erro-mensagem.ts` +2, `useCardsComOc.ts` 2, `useNomesColab.ts` 1). Ou seja: nada novo de classe grave; só formatação e `any` no padrão do projeto ("cast `as any`").

## 4. Cópia local intacta

- `seg_b_passo0.sql -v momento=janela`, antes e depois: `OK: (b) JA APLICADA (alertas=0, avisos=0); 999808 aplicada` (PARE=0; PARE-RT=0; ALERTA=0; AVISO=0; situacao=DEPOIS).
- `git status` limpo antes e depois (`dist/` é ignorado). Nenhum vitest/eslint ficou rodando. Não toquei em 5190 (segue no ar), 5191 nem 5173 (não estava rodando desde o início).

## Destaques

1. **Nada novo vermelho.** seg-b inteiro verde (203 testes, 1 skip declarado).
2. **seg-s5, 1 teste ("trava medida", `s5_privilegios_down: default ACL ... inesperado`)** tem mensagem diferente das 8 `s3a_gates` que o brief cita. Entra na contagem 9 do brief e a (b) não toca em `DEFAULT PRIVILEGES`, então é herdado; só vale o dono/coordenador saber que a causa dele é a ACL padrão da cópia (`anon=Dxtm`), não a `salvar_oc_tecido`.
3. **seg-s1 tem 2 causas** (13 `e1b4_down` + 1 `lossg440_down`); o brief só dava a contagem.
4. **realtime-e2e exige 3 variáveis de ambiente** além de `SEGB_REALTIME=1` (o brief não as listava); sem elas a suíte falha, não pula.
5. **lint**: o repositório inteiro está vermelho por prettier (já era); nenhum erro de classe grave nos arquivos da (b).
