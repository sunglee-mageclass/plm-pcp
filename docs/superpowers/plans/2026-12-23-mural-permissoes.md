# Mural com permissão própria — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o Mural vira um item próprio da tela de permissões (`criacao_mural`, Ver/Editar + 6 opções liga/desliga), conferido no servidor, e começa FECHADO para todos menos admin da loja e super admin.

**Architecture:** uma migration (`20261231992000`) reescreve os 14 wrappers `mural_*` (só o portão; os `_core` não mudam) e troca o `USING` das 6 policies de SELECT. A tela ganha uma função pura `permissoesDoMural` (fonte única das bandeiras) e cada área do Mural passa a ler a sua bandeira em vez do "somente leitura" da página. Catálogo, modal de permissões, menu, Manual e regras acompanham. Deploy pequeno próprio (69º), banco antes do site.

**Tech Stack:** Postgres (RLS, plpgsql DEFINER), React + TanStack, Vitest (unit + integração transacional na cópia local), kit bash de deploy.

**Spec:** `docs/superpowers/specs/2026-12-23-mural-permissoes-design.md` (a seção **"Regra final do dono"** prevalece sobre o resto). Levantamentos: `/private/tmp/claude-501/s/752941776948/scratchpad/recon-mural-perm-batedor.md` e `/private/tmp/claude-501/s/752941776948/scratchpad/recon-mural-perm-conferente.md`.

## Global Constraints

- Worktree `/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/mural`, branch `mural/integra`. Banco: SÓ a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. NUNCA `/tmp/dburl.txt`, `~/.sistrama/producao-db-url` nem `.env`. Produção só pelo kit, com liberação do dono.
- Leia antes: `CLAUDE.md` da worktree e, por trilha — banco: `docs/regras/{mural,seguranca,auditoria,deploys-e-volta,modulos-e-papeis}.md`; telas: `docs/regras/{mural,ui-edicao,modulos-e-papeis}.md`.
- Vitest: sempre `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run <lista LITERAL de arquivos>`. Suítes de integração do Mural: acrescente `--no-file-parallelism`.
- Antes de cada commit: `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` (tem de sair vazio). Commit: `git add -- <arquivos>` + `git commit --only -m "…" -- <arquivos>` com o trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Nunca stash, `add -A`, `commit -a`, reset, amend ou push.
- `RAISE` só ASCII. Comentário de SQL não cita nome de função, tabela ou coluna que a função não usa (os `_down_drop` varrem texto). `_core` segue com EXECUTE revogado de PUBLIC, anon e authenticated; `CREATE OR REPLACE` preserva a ACL do wrapper (a pós-condição confere).
- SEM backfill: a migration não insere nem apaga linha em `user_permissions`/`papel_permissoes`. As linhas antigas `criacao_planejamento:aprovar_troca_lancamento` ficam.
- Toda ação segue com autor na Auditoria (os `_core` não mudam; nenhum teste de auditoria pode regredir).
- `docs/regras/mural.md` tem teto de 8.192 B (hoje 8.191 B). `CLAUDE.md` teto 25 KB.
- Divisão: trilha **BANCO** (Tarefas 1–5; revisão Opus) e trilha **TELAS** (Tarefas 6–12; Sonnet constrói e revisa). As duas correm em paralelo; a Tarefa 13 junta; a 14 é o kit.

## Modelo de permissão (fonte única; banco e tela derivam daqui)

Chaves novas (todas no módulo `criacao`): página `criacao_mural` (Ver/Editar) e 6 seções `soEdicao`:
`criacao_mural:mover_lancamento`, `criacao_mural:aprovar_troca_lancamento`, `criacao_mural:vagas`, `criacao_mural:adesivos`, `criacao_mural:referencias`, `criacao_mural:aparencia`.

**BASE** = editar `criacao_planejamento` OU `criacao_desenvolvimento`.

| Ação | RPC(s) | 1ª chave (editar) | Exige BASE? |
|---|---|---|---|
| Ver o Mural | SELECT nas 6 tabelas `mural_*` | `user_can_view('criacao_mural')` | não |
| Mover card (pedir, cancelar, "Confirmar" resultado, arrastar) | `mural_pedir_troca`, `mural_cancelar_troca`, `mural_confirmar_resultado_troca` | `criacao_mural:mover_lancamento` | **não** |
| Aprovar/recusar troca | `mural_decidir_troca` | `criacao_mural:aprovar_troca_lancamento` | **não** |
| Vagas (criar, excluir, virar card) | `mural_criar_vaga`, `mural_excluir_vaga`, `mural_vaga_virar_card` | `criacao_mural:vagas` | sim |
| Duplicar (Repetição: conclui a vaga) | `mural_vaga_concluir` | `criacao_mural` (Editar da página) | sim (e o INSERT do card exige Editar do Planejamento, pelo gatilho de `modelos`, que NÃO muda) |
| Adesivos | `mural_salvar_adesivo`, `mural_excluir_adesivo`, `mural_redimensionar_adesivo` | `criacao_mural:adesivos` | sim |
| Fotos de referência | `mural_salvar_referencias` | `criacao_mural:referencias` | sim |
| Aparência | `mural_salvar_aparencia`, `mural_limpar_aparencia` | `criacao_mural:aparencia` | sim |

**Reforço do dono (23/dez):** "um pode exigir troca, outro pode aprovar, ou seja, são dois permissionamentos" e "ter acesso ao mural […] não é obrigatoriamente poder requisitar troca". Ver ou Editar do Mural, sozinhos, NÃO deixam pedir troca: pedir, cancelar e arrastar exigem `mover_lancamento`; aprovar exige `aprovar_troca_lancamento`. São duas permissões separadas (a pessoa pode ter uma, a outra ou as duas). Sem `mover_lancamento`, arrastar a peça não faz nada e a tela mostra um aviso; o servidor também recusa.

Decisões deste plano (registradas para a revisão):
1. **"Editar" da página `criacao_mural` = só o Duplicar** (Repetição). As 6 opções NÃO dependem dele; dependem do Ver.
2. **Todos os 14 wrappers conferem também o Ver** (`user_can_view('criacao_mural')`), antes da chave da ação: opção sem Ver não faz nada.
3. `mural_vagas_plano` (leitura do Plan. Tecido, guardada por `criacao_plan_tecido` no core) **não muda** (md5 `a4d0f617…` igual antes e depois). O `criacao_plan_tecido` do core de virar card (vaga do plano) também fica.
4. Regras "só o autor ou o admin" dos cores (adesivo, vaga, pedido) ficam como estão. Quem pediu continua podendo aprovar o próprio, se tiver as duas opções.
5. Admin da loja e super admin passam em tudo (`user_can_view`/`user_can_edit` já os liberam); nenhuma chave nova entra em `ehPaginaSemBypassAdmin`.
6. **Vaga de Repetição abre para quem tem Vagas OU Duplicar** (`vagas || duplicar`): o Duplicar não exige a opção Vagas (o servidor confere Editar do Mural + BASE em `mural_vaga_concluir`). "+ vaga" e o "×" seguem só pela opção Vagas.
7. Tela: sem a opção = o controle some (como hoje para o leitor), EXCETO o arrasto da peça, que avisa (reforço do dono); com a opção mas sem BASE (ou Duplicar sem Editar do Planejamento) = controle visível, desligado, com aviso.
8. Limites aceitos: as fotos de referência no storage seguem legíveis por qualquer pessoa da loja (policy por pasta da loja); o canal das setas ao vivo segue sem permissão (item 27 da fila); no celular, o menu lateral ainda mostra "Estilo & Engenharia" a quem só tem o Mural (o índice abre sem telas; só o atalho da Home é tratado, na Tarefa 8); "marcar todos" e "Voltar ao papel" do modal podem deixar uma opção ligada sem o Ver (o servidor recusa pela decisão 2; inofensivo).

Nota (Duplicar): se o dono quiser que quem só tem Desenvolvimento, ou só o Mural, duplique, o caminho é uma RPC DEFINER nova do Mural (ex.: `mural_vaga_repetir`) que cria o card por dentro (como `_plan_tecido_criar_card_core`), nunca afrouxar o ramo INSERT/DELETE de `fn_seg_pagina_modelos`. Mudaria: Tarefa 2 (1 wrapper + core novos), Tarefa 10 (`repetirVaga` chama a RPC) e a regra `duplicar` da Tarefa 8.

md5 dos 15 wrappers no 68º (`md5(pg_get_functiondef(...))`, estado de ANTES; conferidos na cópia local em 23/dez):

```
mural_cancelar_troca(uuid)                                              80013ed28517bd5f400d91015fb511b1
mural_confirmar_resultado_troca(uuid)                                   d76509100864bdc5fa2acc47796b16e5
mural_criar_vaga(uuid,uuid,text,text,uuid,text)                         bad18a32841436271b63f4ec08edf1d4
mural_decidir_troca(uuid,boolean,text)                                  b5e5bb4f387fd40ea547ccad030fa18e
mural_excluir_adesivo(uuid)                                             7ba41d4f41567e96011ebb6996d48694
mural_excluir_vaga(uuid)                                                d97c066596cd5f6e0cc3801e98bb0e03
mural_limpar_aparencia(uuid,uuid,text,integer)                          716952aec4925e7b7cacc7ec1a90c6c0
mural_pedir_troca(uuid,uuid,uuid,text,text)                             4d95079eec4eebb31535c37ef0fb93fb
mural_redimensionar_adesivo(uuid,numeric,numeric,integer)               5c12cd699ecf4e1128d49886f6567b3c
mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)  7365d2ee522b8a2f176a0fe4f912f7e9
mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)      0527a7e8a6c31bec0df4c6dfa8949ef0
mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer) 8171228415bbb5e37783651e21679a65
mural_vaga_concluir(uuid,uuid)                                          525186a0f5e02a0ab814be86f1e34102
mural_vaga_virar_card(uuid,uuid)                                        fba6f3deefe5c7809183b31cb13acb49
mural_vagas_plano(uuid,uuid)  (NAO muda)                                a4d0f6175038f8cd0f4b64d03c23be3e
```

Quem mais lê as 6 tabelas (mapeado na cópia local; a Tarefa 3 prova com teste): só funções DEFINER (`_mural_*_core`, os gatilhos `fn_mural_pedido_velho` em `modelos`, `fn_mural_pedido_unico`, `fn_mural_pedido_confirma_anterior`, `_mural_aparencia_unica`, `_mural_referencias_arranjo_unico`), a tela do Mural (`src/lib/mural/consulta.ts`, `useMuralPedidos.ts`, `useMuralAcoes.ts:373`) e o Realtime. Nenhuma view. `_auditoria_area` e `_auditoria_numjson_ok` só citam os NOMES (não leem as tabelas); a Auditoria lê `audit_log`. O Planejamento não lê `mural_*`.

## Review Focus

1. Pessoa com uma opção marcada mas SEM o Ver do Mural (linha herdada de papel, ou Ver tirado depois): o servidor recusa com `sem_permissao_pagina: criacao_mural` e a tela nem abre → teste na Tarefa 2; a regra do modal que impede esse estado, na Tarefa 7.
2. Permissão vinda de PAPEL (`papel_permissoes`), sem linha própria: vale igual à linha do usuário → teste na Tarefa 2.
3. Quem edita o Planejamento, mas não vê o Mural, muda o card com pedido pendente: o pedido vira `cancelado` do mesmo jeito (gatilho DEFINER) → teste na Tarefa 3.
4. Realtime: quem tem Ver recebe a mudança ao vivo, quem não tem não recebe nada (a suíte transacional não cobre) → passo manual na Tarefa 13.
5. Pessoa só com o Mural no CELULAR: não pode ganhar um atalho de "Estilo & Engenharia" que cai num índice vazio → teste na Tarefa 8.

---

## Trilha BANCO

### Task 1: Testes de integração passam a conceder as chaves novas E as antigas

Deixa as suítes verdes nos dois estados (antes e depois da 992000), para a Tarefa 2 não quebrar nada.

**Files:**
- Modify: `tests/integration/mural-helpers.ts:240-262` (usuários e permissões), `tests/integration/mural-950-corrida-helpers.ts:20,81`, `tests/integration/mural-vagas-corrida.test.ts:28,87`, `tests/integration/mural-troca-corrida.test.ts:32,85,90`, `tests/integration/mural-troca.test.ts:20,64`, `tests/integration/mural-troca-ajustes.test.ts:19,50`, `tests/integration/mural-troca-resultado.test.ts:22,61`, `tests/integration/data-do-lancamento-paridade.test.ts:20,183-184`

**Interfaces:**
- Produces (em `mural-helpers.ts`):
  - `export const CHAVES_MURAL = { pagina: "criacao_mural", mover: "criacao_mural:mover_lancamento", aprovar: "criacao_mural:aprovar_troca_lancamento", vagas: "criacao_mural:vagas", adesivos: "criacao_mural:adesivos", referencias: "criacao_mural:referencias", aparencia: "criacao_mural:aparencia" } as const`
  - `export const CHAVE_APROVAR_ANTIGA = "criacao_planejamento:aprovar_troca_lancamento"`
  - `export type PerfilMural = "editorCompleto" | "leitor" | "aprovador"`
  - `export async function concedeMural(c: Client, userId: string, tenantId: string, perfil: PerfilMural): Promise<void>` — `INSERT … ON CONFLICT (user_id, pagina) DO UPDATE`. `editorCompleto` = `criacao_mural` ver+editar, as 5 opções que não são aprovar (ver+editar) e `criacao_planejamento` ver+editar; `leitor` = `criacao_mural` e `criacao_planejamento` só ver; `aprovador` = `criacao_mural` ver + `CHAVES_MURAL.aprovar` + `CHAVE_APROVAR_ANTIGA` (ver+editar).

- [ ] **Step 1:** Rode as suítes de hoje e guarde a contagem (linha de base): `… npx vitest run tests/integration/mural-vagas.test.ts tests/integration/mural-adesivos.test.ts tests/integration/mural-adesivo-tamanho.test.ts tests/integration/mural-referencias.test.ts tests/integration/mural-aparencia.test.ts tests/integration/mural-auditoria.test.ts tests/integration/mural-troca.test.ts tests/integration/mural-troca-ajustes.test.ts tests/integration/mural-troca-resultado.test.ts tests/integration/data-do-lancamento-paridade.test.ts tests/integration/audg-leitura.test.ts --no-file-parallelism`. Esperado: tudo verde.
- [ ] **Step 2:** Implemente `CHAVES_MURAL`, `CHAVE_APROVAR_ANTIGA`, `concedeMural`. Em `semeiaMural`: `editor`, `editor2`, `semPlano` = `editorCompleto` (+ `criacao_plan_tecido` só para `editor`/`editor2`, como hoje); `leitor` = `leitor`; `outraLoja` = `editorCompleto` na outra loja (+ `criacao_plan_tecido`). Nos 7 arquivos com `perm(...)`/`PAGINAS` próprios: troque as concessões diretas por `concedeMural` (quem aprovava ganha também `aprovador`). O caso `mural-troca.test.ts:481` ("sem a seção = 42501, mesmo editando o Planejamento") passa a usar uma pessoa `editorCompleto` SEM `aprovador`.
- [ ] **Step 2b:** `grep -n "sem_permissao_pagina: criacao_planejamento" tests/integration/mural-*.ts tests/integration/data-do-lancamento-paridade.test.ts` (em 23/dez: nenhum literal). Se aparecer asserção com a mensagem antiga (ex.: o `leitor` recusado), troque por uma que valha nos dois estados: código `42501` + mensagem começando com `sem_permissao_pagina:`.
- [ ] **Step 3:** Rode a mesma lista do Step 1 + `tests/integration/mural-vagas-corrida.test.ts tests/integration/mural-troca-corrida.test.ts tests/integration/mural-referencias-corrida.test.ts tests/integration/mural-aparencia-corrida.test.ts`. Esperado: mesma contagem do Step 1, tudo verde (o banco ainda é o do 68º).
- [ ] **Step 4:** Commit `test(mural): suítes concedem as chaves novas e as antigas do Mural`.

### Task 2: Migration 992000 — os 14 wrappers com o portão novo

**Files:**
- Create: `supabase/migrations/20261231992000_mural_permissao_propria.sql`
- Create: `tests/integration/mural-permissao.test.ts`
- Modify: `tests/integration/mural-helpers.ts` (`MuralId`, `MURAL_ORDEM`, `MURAL_ARQ`, `MARCA_VIVA`), `tests/integration/mural-adesivo-tamanho.test.ts` (pinos `7ba41d4f…`/`7365d2ee…`: aceitar também o md5 de DEPOIS da 992000, ou desfazer a 992000 antes de comparar)

**Interfaces:**
- Consumes: `concedeMural`, `CHAVES_MURAL` (Tarefa 1); `chama`, `semeiaMural`, `aplicaMural` de `mural-helpers.ts`.
- Produces: `MuralId` ganha `"992000"`, último de `MURAL_ORDEM`; `MURAL_ARQ["992000"] = { mig: "supabase/migrations/20261231992000_mural_permissao_propria.sql", down: "supabase/rollback/20261231992000_mural_permissao_propria_down.sql", downDrop: "" }` (sem `_down_drop`: a migration não cria objeto; `aplicaMural`/`voltaMuralSePreciso` já tratam arquivo ausente como no-op — confira e ajuste se `downDrop` vazio quebrar); sentinela positiva `MARCA_VIVA["992000"] = "criacao_mural:mover_lancamento"` lida no texto de `public.mural_pedir_troca(uuid,uuid,uuid,text,text)`.

Molde ÚNICO dos 14 wrappers (assinatura, tipo de retorno, `SECURITY DEFINER`, `SET search_path TO 'public'` e a chamada do `_core` copiados de `pg_get_functiondef` do wrapper vivo; só muda o miolo):

```sql
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  IF NOT public.user_can_view('criacao_mural') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: criacao_mural' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('<1a chave da tabela do Modelo de permissao>');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');  -- SO nas linhas "Exige BASE = sim"
  RETURN public._mural_<nome>_core(<mesmos argumentos>);   -- ou PERFORM, nos que devolvem void
END
```

(Duas chamadas separadas de `_seg_exige_pagina` = E; as chaves de UMA chamada = OU.)

- [ ] **Step 1: Teste que falha.** `tests/integration/mural-permissao.test.ts`, com a 992000 aplicada na transação (`aplicaMural(c)`). Personas criadas no próprio arquivo (role `user`, sem papel): `soVer` (`criacao_mural` ver), `editarSemMover` (`criacao_mural` ver+editar + `criacao_planejamento` ver+editar; nenhuma opção), `soMover` (ver + `mover`), `soAprovar` (ver + `aprovar`), `opcoesSemBase` (ver + vagas, adesivos, referencias, aparencia + `criacao_mural` editar; SEM planejamento/desenvolvimento), `opcoesComDev` (o mesmo + `criacao_desenvolvimento` editar), `soPlanejamento` (`criacao_planejamento` ver+editar + `CHAVE_APROVAR_ANTIGA`; nada do Mural), `opcaoSemVer` (`mover` editar, sem linha de `criacao_mural`), `porPapel` (sem linha própria; `papel_id` de um papel com `criacao_mural` ver + `mover`), mais `admin` e `outraLoja` do `semeiaMural`. Asserções (código do erro e prefixo da mensagem):
  - `soVer`: as 14 RPCs → `42501`, mensagem começa com `sem_permissao_pagina: criacao_mural:` (ou `sem_permissao_pagina: criacao_mural` em `mural_vaga_concluir`).
  - **`editarSemMover` (reforço do dono):** `mural_pedir_troca` → `42501 sem_permissao_pagina: criacao_mural:mover_lancamento`, e nenhuma linha nasce em `mural_pedidos_troca`; `mural_cancelar_troca` e `mural_confirmar_resultado_troca` de um pedido de `soMover` → o mesmo `42501`; `mural_decidir_troca` → `42501 …:aprovar_troca_lancamento`; `mural_vaga_concluir` passa do portão (Editar do Mural + Planejamento bastam para o Duplicar, sem a opção Vagas) e `mural_criar_vaga` → `42501 …:vagas`.
  - `soMover`: pedir, cancelar e confirmar resultado funcionam; `mural_decidir_troca` → `42501 sem_permissao_pagina: criacao_mural:aprovar_troca_lancamento` (quem pede não aprova só por pedir); `mural_criar_vaga` → `42501 sem_permissao_pagina: criacao_mural:vagas`.
  - `soAprovar`: aprova e recusa um pedido de `soMover`; `mural_pedir_troca` → `42501 …:mover_lancamento` (quem aprova não pede só por aprovar).
  - `opcoesSemBase`: criar/excluir vaga, virar card, concluir, os 3 de adesivo, referências, salvar e limpar aparência → `42501`, mensagem `sem_permissao_pagina: criacao_planejamento|criacao_desenvolvimento`.
  - `opcoesComDev`: os mesmos 10 funcionam (virar card sem vaga do plano).
  - `soPlanejamento`: as 14 → `42501 sem_permissao_pagina: criacao_mural` (inclusive aprovar: a chave antiga não vale mais).
  - `opcaoSemVer`: `mural_pedir_troca` → `42501 sem_permissao_pagina: criacao_mural`.
  - `porPapel`: `mural_pedir_troca` funciona.
  - `admin`: as 14 funcionam sem linha nenhuma. `outraLoja` (editor completo na outra loja): `mural_pedir_troca` de um card desta loja → `P0002`.
  - Sem oráculo: `soVer` chamando `mural_cancelar_troca` com id inexistente recebe o MESMO `42501` de permissão (não `P0002`).
  - `mural_vagas_plano`: md5 `a4d0f6175038f8cd0f4b64d03c23be3e` antes e depois.
  - Auditoria: depois de `soMover` pedir e `soAprovar` aprovar, `audit_log` tem as 2 linhas com `user_id` de cada um.
- [ ] **Step 2:** Rode `… npx vitest run tests/integration/mural-permissao.test.ts --no-file-parallelism`. Esperado: FALHA (arquivo da migration não existe / chaves antigas).
- [ ] **Step 3: Escreva a migration.** Cabeçalho no padrão da `20261231991000` (o que muda, travas, deploy, ACCEPTED-MD5, volta). `BEGIN; … COMMIT;` com `SET LOCAL lock_timeout = '1500ms'`. Bloco `$guarda$`: cada um dos 14 wrappers tem de estar no md5 de ANTES (lista acima) ou no de DEPOIS desta migration (reaplicar = no-op); qualquer outro texto = `RAISE EXCEPTION 'mural_perm: % com texto inesperado (md5 %)'`; exige `user_can_view(text)`, `_seg_exige_pagina(text[])` e `_exige_modulos` vivos; recusa se `mural_vagas_plano` ≠ `a4d0f617…`. Depois os 14 `CREATE OR REPLACE` pelo molde. Bloco `$pos$`: os 14 no md5 de DEPOIS; `has_function_privilege('authenticated', <wrapper>, 'EXECUTE')` verdadeiro e `anon` falso nos 14; os 15 `_core` sem EXECUTE para os três. Os md5 de DEPOIS: aplique numa transação revertida na cópia local, leia `md5(pg_get_functiondef(...))` e cole na guarda, na pós-condição e no cabeçalho.
- [ ] **Step 4:** Atualize `mural-helpers.ts` (Interfaces) e `mural-adesivo-tamanho.test.ts`.
- [ ] **Step 5: Diff-validar.** Numa transação revertida na cópia local, guarde `pg_get_functiondef` dos 14 antes e depois e compare com `diff`: as únicas linhas diferentes são as do miolo do molde. Cole o resumo do diff na mensagem de entrega para a revisão.
- [ ] **Step 6:** Rode `mural-permissao.test.ts` + a lista inteira do Step 1 da Tarefa 1 com `MURAL_TXN=1` (um arquivo por vez, como manda o cabeçalho do helper). Esperado: tudo verde.
- [ ] **Step 7:** Commit `feat(mural): wrappers conferem a permissao propria do Mural (992000)`.

### Task 3: Migration 992000 — Ver no servidor (6 policies) e prova de que nada mais quebra

**Files:**
- Modify: `supabase/migrations/20261231992000_mural_permissao_propria.sql` (policies = ÚLTIMO comando antes do `COMMIT`)
- Create: `tests/integration/mural-permissao-leitura.test.ts`

**Interfaces:**
- Antes de fixar a expressão, leia o cabeçalho de `supabase/migrations/20261231960000_mural_pedidos_troca.sql:11` ("a leitura do Realtime roda sem contexto de loja": por isso a policy é UMA, permissiva, e nada de RESTRICTIVE).
- Produces: nas 6 tabelas (`mural_vagas`, `mural_adesivos`, `mural_referencias`, `mural_referencias_arranjo`, `mural_aparencia`, `mural_pedidos_troca`), a policy `<tabela>_sel` (mesmo nome; `ALTER POLICY`, nunca DROP+CREATE: a 970000 e os testes a procuram pelo nome) com `USING (tenant_id = get_user_tenant_id() AND (SELECT public.user_can_view('criacao_mural')))`. Marca de estado: `qual` de `pg_policies` contém `criacao_mural`.

- [ ] **Step 1: Teste que falha** (`mural-permissao-leitura.test.ts`, 992000 aplicada na transação; personas da Tarefa 2 recriadas aqui ou exportadas de um helper comum):
  - `soVer` lê as 6 tabelas (contagem > 0 na cena semeada com 1 vaga, 1 adesivo, 1 foto, 1 arranjo, 1 aparência, 1 pedido); `soPlanejamento` e `opcaoSemVer` leem 0 linhas nas 6; `admin` lê; `outraLoja` (com Ver na outra loja) lê 0 desta loja; `anon` → `42501`.
  - Continua sem policy de INSERT/UPDATE/DELETE e `authenticated` só com SELECT nas 6.
  - **Pedido velho:** com um pedido pendente, `soPlanejamento` faz `UPDATE public.modelos SET semana = …` do card (como `authenticated`); o pedido vira `cancelado` com `motivo_decisao = 'o card mudou por outro caminho'` (lido como dono do banco).
  - **Um pendente por card:** `soMover` pede 2× o mesmo card → `P0001 mural_troca_pendente_existe` (o gatilho enxerga o pedido).
  - **Auditoria:** pessoa com `auditoria` ver e SEM o Mural chama `auditoria_listar` (mesmos argumentos de `mural-auditoria.test.ts`) e recebe as linhas do Mural da área `planejamento`.
  - **Publicação:** as 6 tabelas seguem em `pg_publication_tables` (`supabase_realtime`) e com `relreplident = 'f'`.
- [ ] **Step 2:** Rode o arquivo. Esperado: FALHA nos casos de 0 linhas.
- [ ] **Step 3:** Acrescente à migration os 6 `ALTER POLICY`, a guarda (cada `qual` é o do 68º, `(tenant_id = get_user_tenant_id())`, ou já o novo; outro = recusa) e a pós-condição (6 policies, cmd SELECT, permissivas, `qual` com `criacao_mural`; nenhuma policy a mais nas 6 tabelas).
- [ ] **Step 4: Meça as travas.** Numa transação revertida na cópia local, compare `pg_locks` antes e depois dos `ALTER POLICY` (método do cabeçalho da 940000). Se o gancho `supautils` pegar AccessExclusive nas tabelas de auth/storage/realtime (como no `CREATE POLICY`), escreva no cabeçalho "HORÁRIO CALMO; 55P03/40P01 = nada mudou, rodar de novo"; se travar só as 6 tabelas, escreva isso. O texto vai igual para o kit (Tarefa 14).
- [ ] **Step 5:** Rode `mural-permissao-leitura.test.ts`, `mural-permissao.test.ts` e, com `MURAL_TXN=1`, `tests/integration/mural-auditoria.test.ts tests/integration/audg-leitura.test.ts tests/integration/mural-adesivo-tamanho.test.ts tests/integration/mural-aparencia.test.ts tests/integration/mural-adesivos.test.ts` (leem as tabelas como usuário). Esperado: verde.
- [ ] **Step 6:** Commit `feat(mural): ler as tabelas do Mural exige ver o Mural (992000)`.

### Task 4: Inverso da 992000 e a ordem LIFO

**Files:**
- Create: `supabase/rollback/20261231992000_mural_permissao_propria_down.sql`
- Create: `tests/integration/mural-permissao-volta.test.ts`
- Modify: `tests/integration/mural-helpers.ts` (se `voltaMuralSePreciso` precisar de ajuste para o id novo), `tests/integration/audg-helpers.ts:288-305` (`desfazMuralAreaSePreciso` aplica o `950000_down` DIRETO: com a 992000 viva ele recusa; a função passa a desfazer ANTES a 992000, quando viva, pela mesma sentinela de `mural-helpers.ts`)

- [ ] **Step 1: Teste que falha** (`mural-permissao-volta.test.ts`):
  - ida → `_down`: os 14 wrappers voltam EXATAMENTE aos md5 do 68º (lista do topo), `mural_vagas_plano` segue `a4d0f617…`, as 6 policies voltam a `(tenant_id = get_user_tenant_id())`; ida de novo → md5 de DEPOIS idênticos aos da 1ª ida.
  - `_down` sobre o estado de ANTES = no-op sem erro; `_down` com um wrapper em texto desconhecido = recusa `mural_perm_down: …` e nada muda.
  - LIFO: com a 992000 viva, `supabase/rollback/20261231991000_mural_auditoria_down.sql` roda, mas `20261231990000_mural_adesivo_tamanho_down.sql` RECUSA (`mural_down: … texto inesperado`); depois do `992000_down`, `voltaMuralSePreciso(c)` desfaz as 8 em ordem.
  - Nenhuma linha de `user_permissions`/`papel_permissoes` muda na ida nem na volta (contagem e `md5(string_agg(…))` iguais).
  - `desfazMuralAreaSePreciso(c)` com a 992000 viva termina sem erro e deixa `_auditoria_area` no md5 da 650000 (`e961103c…`).
  - Depois do `_down`, a pessoa `soPlanejamento` (com a chave antiga de aprovar) volta a pedir e aprovar troca.
- [ ] **Step 2:** Rode. Esperado: FALHA (arquivo ausente).
- [ ] **Step 3:** Escreva o `_down`: guarda (cada wrapper no md5 de DEPOIS ou já no de ANTES; cada policy idem), 14 `CREATE OR REPLACE` com o texto do 68º copiado de `pg_get_functiondef` da cópia local ANTES da ida (confira que cada um dá o md5 da lista), 6 `ALTER POLICY … USING (tenant_id = get_user_tenant_id())` por último, pós-condição pelos md5 de ANTES. `BEGIN … COMMIT`, `lock_timeout 1500ms`. Não apaga dado nenhum.
- [ ] **Step 4:** Rode `mural-permissao-volta.test.ts` + as duas suítes das Tarefas 2 e 3. Esperado: verde.
- [ ] **Step 5:** Commit `feat(mural): inverso da 992000 devolve os wrappers e as policies do 68º`.

### Task 5: Revisão do banco, cópia local e suítes de corrida

- [ ] **Step 1: Revisão (Opus)** da migration e do `_down` (com o diff do Step 5 da Tarefa 2 e as medidas de trava da Tarefa 3). Só segue com a revisão aprovada.
- [ ] **Step 2:** Aplique a ida na CÓPIA LOCAL, fora de transação: `psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/20261231992000_mural_permissao_propria.sql`. Confira os 14 md5 de DEPOIS e as 6 policies. (A prévia 5190 usa este banco: a partir daqui só admin vê o Mural na prévia, até a Tarefa 13 conceder as permissões de teste.)
- [ ] **Step 3:** Rode, um comando, `--no-file-parallelism`: `tests/integration/mural-vagas-corrida.test.ts tests/integration/mural-troca-corrida.test.ts tests/integration/mural-referencias-corrida.test.ts tests/integration/mural-aparencia-corrida.test.ts tests/integration/mural-permissao.test.ts tests/integration/mural-permissao-leitura.test.ts tests/integration/mural-permissao-volta.test.ts` e depois todos os `tests/integration/mural-*.test.ts` restantes + `tests/integration/data-do-lancamento-paridade.test.ts tests/integration/mod-antidrift.test.ts tests/integration/seg-s1.test.ts tests/integration/seg-s5.test.ts` + TODOS os `tests/integration/audg-*.test.ts` e os arquivos que importam `histq-helpers.ts` (`grep -ln "histq-helpers\|desfazMuralAreaSePreciso" tests/integration/*.test.ts`, lista literal no comando). Esperado: verde. Falha de corrida que venha de concessão antiga = corrija o helper do arquivo (Tarefa 1) e rode de novo.
- [ ] **Step 4:** Commit (só se houve ajuste de teste) `test(mural): corridas do Mural com a 992000 na copia local`.
- [ ] **Step 5 (manual; assim que a Tarefa 8 estiver pronta, ANTES das Tarefas 9–11 seguirem longe): Realtime.** Suba a prévia (`banco-local/app-teste/subir-previa-mural-5190.sh`) com 2 navegadores: um admin e uma pessoa só com Ver do Mural (concedida pelo modal). O admin cola um adesivo: a pessoa com Ver tem de recebê-lo sem recarregar; uma 3ª pessoa sem o Mural não recebe evento nenhum das tabelas `mural_*` (aba de rede, canal `realtime`). Se quem tem Ver NÃO receber: PARE e avise o coordenador (ver "Pontos em aberto").

---

## Trilha TELAS

### Task 6: Catálogo — página `criacao_mural`, 6 opções e `soEdicao` na seção

**Files:**
- Modify: `src/lib/permissions-catalog.ts:11` (`SectionDef`), `:180-195` (sai a seção antiga; entra a página nova LOGO DEPOIS de `criacao_planejamento`)
- Create: `src/lib/mural/permissoes.ts` (só as constantes, nesta tarefa)
- Modify: `src/lib/mural/tipos.ts:13-18` (`CHAVE_APROVAR_TROCA` passa a reexportar a constante nova)
- Test: `tests/unit/mural-permissoes-catalogo.test.ts` (novo); ajustar `tests/unit/mural-troca-tela.test.ts:221-233`, `tests/unit/cadastro-exige-peca-teste.test.ts:168-188`, `tests/unit/preco-permissao.test.ts:24-27`

**Interfaces:**
- Produces:
  - `SectionDef = { key: PageKey; label: string; hint?: string; soEdicao?: boolean }`.
  - `src/lib/mural/permissoes.ts`: `CHAVE_MURAL = "criacao_mural"`, `CHAVE_MOVER = "criacao_mural:mover_lancamento"`, `CHAVE_APROVAR_TROCA = "criacao_mural:aprovar_troca_lancamento"`, `CHAVE_VAGAS = "criacao_mural:vagas"`, `CHAVE_ADESIVOS = "criacao_mural:adesivos"`, `CHAVE_REFERENCIAS = "criacao_mural:referencias"`, `CHAVE_APARENCIA = "criacao_mural:aparencia"`, `CHAVES_OPCOES_MURAL: readonly string[]` (as 6, nesta ordem).
  - Página no catálogo: `{ key: "criacao_mural", label: "Mural", description: "A coleção como na parede: peças por lançamento e tecido.", sections: [...] }` sem `gate`, sem `modes`. Seções, nesta ordem, todas `soEdicao: true`:

| key | label | hint |
|---|---|---|
| `criacao_mural:mover_lancamento` | Mover card para outro lançamento | Pede e cancela a troca de lançamento, inclusive arrastando a peça. Sem esta opção a pessoa não pede troca, mesmo vendo ou editando o Mural. |
| `criacao_mural:aprovar_troca_lancamento` | Aprovar troca de lançamento | Aprova ou recusa os pedidos de troca feitos no Mural. É separada de "Mover card": quem pede não aprova só por pedir. |
| `criacao_mural:vagas` | Vagas | Cria, exclui e transforma vaga em card. Exige também editar o Planejamento de Produto ou o Desenvolvimento. |
| `criacao_mural:adesivos` | Adesivos | Cola, muda e apaga os próprios adesivos. Exige também editar o Planejamento de Produto ou o Desenvolvimento. |
| `criacao_mural:referencias` | Fotos de referência | Adiciona, tira e ordena as fotos. Exige também editar o Planejamento de Produto ou o Desenvolvimento. |
| `criacao_mural:aparencia` | Aparência | Muda cores e fontes da coleção e da subcoleção. Exige também editar o Planejamento de Produto ou o Desenvolvimento. |

- [ ] **Step 1: Teste que falha** (`mural-permissoes-catalogo.test.ts`): a página `criacao_mural` existe no módulo `criacao`, logo depois de `criacao_planejamento`; `sections` `toEqual` a tabela acima (com `soEdicao: true`); `criacao_planejamento` tem exatamente 7 seções e nenhuma `aprovar_troca_lancamento`; `ALL_PAGE_KEYS` contém as 7 chaves novas, não contém a antiga e não tem duplicata; as constantes de `permissoes.ts` batem com o catálogo; `rotuloPaginaPermissao("criacao_mural:vagas")` = `{ modulo: "Estilo & Engenharia", pagina: "Mural › Vagas" }`; `textoSemPermissaoPagina(["criacao_planejamento","criacao_desenvolvimento"])` cita "Planejamento de Produto" e "Desenvolvimento".
- [ ] **Step 2:** Rode `… npx vitest run tests/unit/mural-permissoes-catalogo.test.ts`. Esperado: FALHA.
- [ ] **Step 3:** Implemente (catálogo, constantes, reexport em `tipos.ts`). Atualize os 3 testes antigos: `mural-troca-tela` passa a esperar a chave nova na página `criacao_mural`; `cadastro-exige-peca-teste` e `preco-permissao` perdem o item "Aprovar troca de lançamento" das listas de `criacao_planejamento`.
- [ ] **Step 4:** Rode `tests/unit/mural-permissoes-catalogo.test.ts tests/unit/mural-troca-tela.test.ts tests/unit/cadastro-exige-peca-teste.test.ts tests/unit/preco-permissao.test.ts tests/unit/lacrado.test.ts tests/unit/auditoria-permissao.test.ts tests/unit/modularidade-f2-puras.test.ts tests/unit/modularidade-f2-fix1.test.ts tests/unit/modulos-deps.test.ts tests/unit/corvo-permissao.test.ts tests/unit/perfil-pagina.test.ts`. Esperado: verde.
- [ ] **Step 5:** Commit `feat(mural): Mural vira pagina propria do catalogo de permissoes, com 6 opcoes`.

### Task 7: Tela de permissões — opção liga/desliga e a regra do Ver

**Files:**
- Modify: `src/lib/permissoes-estado.ts`, `src/components/admin/PermissoesModal.tsx:177-185` (toggle), `:361-385` (seções, usuário), `:660-676` (seções, papel)
- Test: `tests/unit/permissoes-secao-so-edicao.test.ts` (novo)

**Interfaces:**
- Consumes: `SectionDef.soEdicao` (Tarefa 6).
- Produces (em `permissoes-estado.ts`): `export function alternarPermissao(state: PermState, key: string, field: "pode_ver" | "pode_editar", v: boolean, catalogo: readonly ModuleDef[]): PermState` — regra de hoje do `toggle` (Editar liga o Ver da própria chave; tirar o Ver desliga o Editar) MAIS: (a) seção `soEdicao`: ligar grava `{pode_ver: true, pode_editar: true}` na seção e liga o `pode_ver` da página-mãe; desligar grava `{false,false}` só na seção; (b) tirar o `pode_ver` de uma página desliga TODAS as seções `soEdicao` dela. Ligar o Editar da página NÃO liga nenhuma seção. O `toggle` do modal (usuário e papel) passa a chamar esta função.

- [ ] **Step 1: Teste que falha:** ligar `criacao_mural:vagas` num estado vazio → `criacao_mural.pode_ver === true`, `criacao_mural.pode_editar === false`, seção `{true,true}`; ligar o Editar de `criacao_mural` num estado vazio → as 6 seções continuam `{false,false}` (Editar do Mural não dá "Mover card"); ligar `mover_lancamento` não liga `aprovar_troca_lancamento` e vice-versa; tirar o Ver de `criacao_mural` → as 6 seções `{false,false}` e `pode_editar` da página `false`; seção comum (`criacao_planejamento:custos`) segue com a regra antiga e não mexe na página; `ehChaveSoVer` continua barrando o Editar da Auditoria; `montarPermsPayload` de um estado com só `criacao_mural:mover_lancamento` ligada devolve 2 linhas (página ver, seção ver+editar); `marcarTodosNoModulo` não muda de comportamento (snapshot do resultado para o módulo `criacao`).
- [ ] **Step 2:** Rode `… npx vitest run tests/unit/permissoes-secao-so-edicao.test.ts`. Esperado: FALHA.
- [ ] **Step 3:** Implemente `alternarPermissao` e use-a no modal. Nas DUAS grades (usuário e papel), seção com `s.soEdicao`: coluna Leitor mostra o mesmo "—" da página `soEdicao` (`title="Permissão só de ação — use a coluna Editor"`), coluna Editor mostra o checkbox único (mesmos `disabled`/classe de herança de hoje). Nada muda nas seções comuns.
- [ ] **Step 4:** Rode o teste novo + `tests/unit/modularidade-f2-fix1.test.ts tests/unit/permissoes-sheet.test.ts tests/unit/permissoes-dash-fin.test.ts tests/unit/auditoria-permissao.test.ts tests/unit/integracao-permissao-super.test.ts`. Esperado: verde.
- [ ] **Step 5:** Commit `feat(permissoes): opcao liga/desliga em secao e Ver do Mural junto com a opcao`.

### Task 8: Bandeiras do Mural, rota, menu e celular

**Files:**
- Modify: `src/lib/mural/permissoes.ts`, `src/routes/_authenticated/criacao.mural.tsx:6,14`, `src/lib/nav.ts:115`, `src/components/home/HomeLogado.tsx:243-246`
- Create: `src/hooks/useMuralPermissoes.ts`
- Test: `tests/unit/mural-permissoes.test.ts` (novo); ajustar `tests/unit/mural-nav.test.ts`, `tests/unit/mural-celular.test.ts:379-432`

**Interfaces:**
- Produces:
  - `export type PermissoesMural = { mover: boolean; aprovar: boolean; vagas: boolean; adesivos: boolean; referencias: boolean; aparencia: boolean; duplicar: boolean; abrirFicha: boolean; aviso: { mover: string | null; vagas: string | null; adesivos: string | null; referencias: string | null; aparencia: string | null; duplicar: string | null; abrirFicha: string | null } }`
  - `export function permissoesDoMural(canView: (k: string) => boolean, canEdit: (k: string) => boolean): PermissoesMural` — `base = canEdit("criacao_planejamento") || canEdit("criacao_desenvolvimento")`; `mover = canEdit(CHAVE_MOVER)`; `aprovar = canEdit(CHAVE_APROVAR_TROCA)`; `vagas|adesivos|referencias|aparencia = canEdit(<chave>) && base`; `duplicar = canEdit(CHAVE_MURAL) && canEdit("criacao_planejamento")`; `abrirFicha = canView("criacao_planejamento")`. Avisos (senão `null`):
    - `AVISO_SEM_MOVER = "Você não tem a permissão “Mover card para outro lançamento”. Peça ao administrador da loja."` (`aviso.mover`, sempre que `mover` é falso)
    - `AVISO_FALTA_BASE = "Para isto é preciso também poder editar o Planejamento de Produto ou o Desenvolvimento. Peça ao administrador da loja."` (vagas, adesivos, referencias, aparencia: só quando a pessoa TEM a opção e falta a BASE)
    - `AVISO_DUPLICAR = "Duplicar exige também poder editar o Planejamento de Produto. Peça ao administrador da loja."` (tem Editar do Mural, falta Editar do Planejamento)
    - `AVISO_ABRIR_FICHA = "Você vê a peça no Mural, mas a ficha do card abre só para quem tem o Planejamento de Produto."` (sempre que `abrirFicha` é falso)
  - `export function useMuralPermissoes(): PermissoesMural` (memoizado sobre `useAuth()`).
  - `export const CHAVES_SO_COMPUTADOR: ReadonlySet<string>` em `nav.ts` = `pageKey` dos `LINKS_EXTRAS` com `soComputador`.
  - Rota: `<RequirePermission page="criacao_mural" editarCom={[...CHAVES_OPCOES_MURAL]}>` (ver = Ver do Mural; o selo "somente leitura" some para quem tem Editar ou qualquer opção).
  - Menu: `LINKS_EXTRAS[0].pageKey = "criacao_mural"`. NÃO criar `PAGE_URLS["criacao_mural"]`.

- [ ] **Step 1: Teste que falha** (`mural-permissoes.test.ts`): tabela de personas → bandeiras, uma linha por persona da Tarefa 2 (`soVer`: tudo falso, `aviso.mover` e `aviso.abrirFicha` preenchidos; **`editarSemMover` (Editar do Mural + Planejamento, sem opção): `mover === false`, `aviso.mover === AVISO_SEM_MOVER`, `aprovar === false`, `duplicar === true`**; `soMover`: só `mover`, `aprovar === false`; `soAprovar`: só `aprovar`, `mover === false`; `opcoesSemBase`: 4 opções falsas com `AVISO_FALTA_BASE`, `duplicar` falso com `AVISO_DUPLICAR`; `opcoesComDev`: 4 opções verdadeiras, `duplicar` falso com `AVISO_DUPLICAR`; editor completo com Planejamento: tudo verdadeiro e todos os avisos `null`; admin (`canView`/`canEdit` sempre true): tudo verdadeiro). E: `linksExtrasVisiveis("criacao", k => k === "criacao_mural")` devolve `/criacao/mural`; com `k === "criacao_planejamento"` devolve `[]`; `Object.keys(PAGE_URLS)` não contém `criacao_mural`; `CHAVES_SO_COMPUTADOR.has("criacao_mural")`. Celular: uma função pura exportada de `nav.ts`, `moduloTemTelaNoCelular(mod: ModuleDef, podeVer: (k: string) => boolean): boolean`, devolve `false` para o módulo `criacao` quando a única página visível é `criacao_mural`, e `true` quando também vê `criacao_planejamento`.
- [ ] **Step 2:** Rode `… npx vitest run tests/unit/mural-permissoes.test.ts tests/unit/mural-nav.test.ts`. Esperado: FALHA.
- [ ] **Step 3:** Implemente. Em `HomeLogado.tsx`, o filtro `atalhosMobile` passa a usar `moduloTemTelaNoCelular` (ignora `soEdicao` e as páginas de `CHAVES_SO_COMPUTADOR`). Atualize o comentário da rota e os 2 testes antigos (`mural-nav`: o item do menu depende de `criacao_mural`; `mural-celular`: mesma chave).
- [ ] **Step 4:** Rode os 3 arquivos + `tests/unit/require-permission-modulo.test.ts tests/unit/exportar-dados-sidebar.test.ts`. Esperado: verde.
- [ ] **Step 5:** Commit `feat(mural): bandeiras de permissao do Mural, rota e menu na chave propria`.

### Task 9: Mover e Aprovar, cada um pela própria opção

**Files:**
- Modify: `src/components/mural/MuralPage.tsx:29,89,104-118,130,166` e o comentário `:14`, `src/components/mural/MuralAprovacoes.tsx:3-4,155-156`, `src/components/mural/MuralPecaSheet.tsx:128,146`
- Test: ajustar `tests/unit/mural-aprovacoes.test.ts:31`, `tests/unit/mural-arrasto-troca.test.ts`, `tests/unit/mural-peca-sheet-leitor.test.ts`, `tests/unit/mural-troca-tela.test.ts`; novo caso em cada um

**Interfaces:**
- Consumes: `useMuralPermissoes()`, `AVISO_SEM_MOVER`, `AVISO_ABRIR_FICHA` (Tarefa 8).

- [ ] **Step 1: Testes que falham:**
  - (a) `mural-arrasto-troca`, **sem `mover` (inclusive com Editar do Mural)**: o quadro continua recebendo `pecas`, mas `destinoValido` devolve sempre `false` (nenhuma moldura azul), `aoSoltar` não abre o Dialog do pedido, e o gesto de arrastar chama `toast.info(AVISO_SEM_MOVER, { id: "mural-perm" })` (id fixo: não empilha); o rodapé da peça é o de leitura (`MuralTrocaLeitura`), sem botão de pedir nem de cancelar. Nenhuma RPC é chamada.
  - (b) com `mover=true` e SEM Editar da página: a área de troca aparece e os botões estão habilitados.
  - (c) `mural-aprovacoes`: o mock de `canEdit` responde à chave `criacao_mural:aprovar_troca_lancamento`; com a chave antiga, ou só com `mover`, Aprovar e Recusar não aparecem; com `aprovar` e sem `mover` aparecem.
  - (d) `mural-peca-sheet-leitor`: com `abrirFicha=false` o botão "Abrir card no Planejamento" fica desligado (`aria-disabled="true"`), o texto `AVISO_ABRIR_FICHA` aparece abaixo dele e o clique não abre a pergunta; com `abrirFicha=true` nada muda.
- [ ] **Step 2:** Rode os 4 arquivos. Esperado: FALHA nos casos novos.
- [ ] **Step 3:** Implemente: `podePedir = useMuralPermissoes().mover` (sai o `useReadOnly()` do `MuralPage`); o aviso do arrasto sem permissão entra pelo caminho que já existe (`aoAvisar` + o motivo novo `sem_permissao` em `AVISO_PEGA`/`pegaDaPeca`, com o texto `AVISO_SEM_MOVER`); o rodapé da peça vai dentro de `<ReadOnlyScope value={!mover}>` (o `fieldset disabled={somenteLeitura}` do `MuralPecaSheet` passa a obedecer a ele); `MuralAprovacoes` importa a constante de `@/lib/mural/permissoes`; o botão de abrir a ficha usa `BotaoLeitura` com `desabilitado` + aviso (padrão de `docs/regras/ui-edicao.md`).
- [ ] **Step 4:** Rode os 4 arquivos + `tests/unit/mural-quadro-render.test.ts tests/unit/mural-arrasto-quadro.test.ts tests/unit/mural-arrasto.test.ts`. Esperado: verde.
- [ ] **Step 5:** Commit `feat(mural): mover e aprovar troca valem cada um pela propria opcao`.

### Task 10: Vagas, virar card e Duplicar

**Files:**
- Modify: `src/components/mural/MuralPage.tsx:165`, `src/components/mural/mural-vagas-contexto.ts`, `src/components/mural/MuralVagasHost.tsx`, `src/components/mural/MuralVagaCartao.tsx:17-26`, `src/components/mural/CriarCardDaVagaDialog.tsx:79-90,152-180`
- Test: ajustar/estender `tests/unit/mural-vagas-tela.test.ts`, `tests/unit/mural-vagas-arrasto.test.ts`

**Interfaces:**
- Consumes: `PermissoesMural` (Tarefa 8).
- Produces: `MuralVagas` (contexto) ganha `aviso: string | null` e `podeAbrirRepeticao: boolean`; `MuralVagasHost` recebe `podeEditar: boolean` (= `vagas`), `podeAbrirRepeticao: boolean` (= `vagas || duplicar`) e `aviso: string | null` (= `aviso.vagas`).

- [ ] **Step 1: Testes que falham:** (a) sem a opção Vagas: "+ vaga" e o "×" não existem (como o leitor de hoje); (b) com a opção e sem BASE: "+ vaga" e "×" visíveis com `aria-disabled="true"`, e o clique mostra `AVISO_FALTA_BASE` (toast com id fixo `"mural-perm"`) sem abrir diálogo; (c) vaga de novidade com `vagas=true`: "Criar card" habilitado; (d) vaga de Repetição com `duplicar=false`: o botão de criar a repetição fica desligado e `AVISO_DUPLICAR` aparece no diálogo, e `repetir.mutateAsync` NÃO é chamado (nem o INSERT do card); com `duplicar=true` o fluxo de hoje segue igual; (e) "Concluir a vaga" (card já criado, vaga não concluída) obedece a `duplicar`; (f) **`vagas=false` e `duplicar=true`** (Editar do Mural + Planejamento, sem a opção Vagas): a vaga de Repetição abre e duplica; a vaga de novidade não abre; "+ vaga" e "×" não existem.
- [ ] **Step 2:** Rode os 2 arquivos. Esperado: FALHA nos casos novos.
- [ ] **Step 3:** Implemente: `MuralPage` passa `podeEditar={perm.vagas}`, `podeAbrirRepeticao={perm.vagas || perm.duplicar}` e `aviso={perm.aviso.vagas}`; `aoAbrirVaga` de vaga do grupo `repeticao` obedece a `podeAbrirRepeticao`; o diálogo lê `useMuralPermissoes()` e barra a Repetição ANTES de qualquer gravação. Os diálogos de vaga vão em `ReadOnlyScope value={false}` se herdarem a trava da página.
- [ ] **Step 4:** Rode os 2 arquivos + `tests/unit/mural-vagas-puro.test.ts tests/unit/mural-quadro-render.test.ts`. Esperado: verde.
- [ ] **Step 5:** Commit `feat(mural): vagas e Duplicar obedecem a opcao e ao Planejamento/Desenvolvimento`.

### Task 11: Adesivos, fotos de referência e aparência

**Files:**
- Modify: `src/components/mural/MuralPage.tsx:164`, `src/components/mural/MuralAdesivosHost.tsx:68-73`, `src/components/mural/mural-adesivos-contexto.ts:15,42-44`, `src/components/mural/MuralPincel.tsx:19-20`, `src/components/mural/MuralReferenciasDialog.tsx:472-476`
- Test: ajustar/estender `tests/unit/mural-adesivos-tela.test.ts`, `tests/unit/mural-aparencia-tela.test.ts`, `tests/unit/mural-referencias-dialog.test.ts`

**Interfaces:**
- Consumes: `PermissoesMural` (Tarefa 8).
- Produces: `MuralAdesivos` (contexto) ganha `aviso: string | null`; `podeMexerNoAdesivo` não muda de assinatura (`podeEditar` = `adesivos`).

- [ ] **Step 1: Testes que falham:** para cada uma das 3 áreas, os 3 estados: sem a opção = some (ferramenta "Adesivo" e arrasto; pincel; janela de fotos em leitura), exatamente como o leitor de hoje; com a opção e sem BASE = controle visível, desligado, com `AVISO_FALTA_BASE` (ferramenta "Adesivo" e pincel com `aria-disabled`; na janela de fotos, o aviso no topo e a grade em leitura); com a opção e BASE = igual ao editor de hoje, MESMO sem Editar da página. Adesivo de outra pessoa continua em leitura para quem não é admin.
- [ ] **Step 2:** Rode os 3 arquivos. Esperado: FALHA nos casos novos.
- [ ] **Step 3:** Implemente: `MuralPincel` e `MuralReferenciasDialog` trocam `useReadOnly()` por `useMuralPermissoes()` (`aparencia` / `referencias`); `MuralAdesivosHost` recebe `podeEditar={perm.adesivos}` e `aviso`. Janelas que gravam ficam em `ReadOnlyScope value={false}` quando a bandeira da área permite.
- [ ] **Step 4:** Rode os 3 arquivos + `tests/unit/mural-adesivos-acoes.test.ts tests/unit/mural-aparencia-guarda.test.ts tests/unit/mural-aparencia-aba-guarda.test.ts tests/unit/mural-referencias-acessibilidade.test.ts tests/unit/mural-fotos.test.ts`. Depois `grep -n "useReadOnly" src/components/mural/` : só pode sobrar uso que NÃO decide gravação (justifique cada um na entrega).
- [ ] **Step 5:** Commit `feat(mural): adesivos, fotos e aparencia obedecem a propria opcao`.

### Task 12: Manual e regras

**Files:**
- Modify: `src/lib/manual/conteudo/criacao.ts:1004-1019,1045-1048,1076,1179,1185,1201`, `src/lib/manual/estrutura.ts:98`
- Modify: `docs/regras/mural.md:10-11` (+ "Ida e volta"), `docs/regras/modulos-e-papeis.md:16`, `docs/regras/seguranca.md` (lista "Alcance"), `docs/regras/deploys-e-volta.md` (seção nova), `docs/regras/planejamento-sheet.md:142-143`
- Test: ajustar `tests/unit/manual-mural.test.ts`, `tests/unit/manual-estrutura.test.ts`

- [ ] **Step 1: Testes que falham:** `manual-mural`: as seções do Mural moram na chave `criacao_mural` (e `criacao_planejamento` não as tem mais); o texto de "quem pode" contém as frases: "Só o administrador da loja vê o Mural até dar acesso a cada pessoa.", "Ver ou editar o Mural não basta para pedir troca: é preciso a permissão “Mover card para outro lançamento”.", "Pedir a troca e aprovar a troca são duas permissões separadas.", "também poder editar o Planejamento de Produto ou o Desenvolvimento", "Duplicar exige também poder editar o Planejamento de Produto"; não contém mais "Vê o Mural quem vê o Planejamento" nem "Permissões por seção do Planejamento". `manual-estrutura`: quem vê `criacao_mural` ganha a tela "Mural" em Estilo & Engenharia com `url === "/criacao/mural"`; quem não vê não ganha.
- [ ] **Step 2:** Rode os 2 arquivos. Esperado: FALHA.
- [ ] **Step 3:** Manual: mapa final vira `criacao_planejamento: [...PLANEJAMENTO]` e `criacao_mural: [...MURAL]`; reescreva os trechos de permissão (linhas citadas) em linguagem simples, sem travessão no meio da frase. `estrutura.ts`: `url: PAGE_URLS[p.key] ?? LINKS_EXTRAS.find((l) => l.pageKey === p.key)?.url`.
- [ ] **Step 4:** Regras: `mural.md` — troque o item "Quem" por 3 linhas (página `criacao_mural`; as 6 opções, mover ≠ aprovar, e a BASE; "tabela completa em `modulos-e-papeis.md`") e acrescente a 992000 em "Ida e volta"; **confira `wc -c docs/regras/mural.md` ≤ 8192** (enxugue outra linha se passar). `modulos-e-papeis.md:16` — a tabela "Modelo de permissão" deste plano, o reforço do dono, a regra `soEdicao` de seção e "começa fechado, sem backfill". `seguranca.md` — o Mural entra no Alcance (escrita por página/seção E leitura por policy). `deploys-e-volta.md` — seção "Deploy da permissão do Mural (992000; kit `savepoints/deploy-mural-perm/kit/`)": ida `992000 → SITE`; volta `SITE → 992000_down`; **desfazer o 68º exige ANTES o `992000_down`**; a volta reabre o Mural a quem edita o Planejamento; marque "em construção" (vira "no ar" no dia do deploy).
- [ ] **Step 5:** Rode os 2 testes. Commit `docs(mural): Manual e regras da permissao propria do Mural`.

---

## Fecho

### Task 13: Conferência geral e roteiro da prévia 5190

**Files:**
- Create: `savepoints/deploy-mural-perm/kit/roteiro-previa-5190.md`

- [ ] **Step 1:** `npm run build`, `npx tsc --noEmit 2>&1 | grep TS2304` (vazio), `npm run lint`. Rode TODOS os `tests/unit/mural-*.test.ts`, `tests/unit/manual-mural.test.ts`, os arquivos de unit citados nas Tarefas 6–12 e os testes anti-drift de UI citados em `docs/regras/ui-edicao.md`; depois todas as suítes de integração do Step 3 da Tarefa 5. Esperado: verde.
- [ ] **Step 2:** `grep -rn "criacao_planejamento:aprovar_troca_lancamento" src/` = vazio; `grep -rn "aprovar_troca_lancamento" docs/regras/` só cita a chave nova (ou a antiga como "linha sem uso").
- [ ] **Step 3:** Na prévia, como admin da loja, dê as permissões PELO MODAL (Usuários → Permissões; exercita a Tarefa 7 e a Auditoria da mudança) a pessoas de teste que já existem na loja da prévia: uma só com Ver; uma com Ver + Editar do Mural + Planejamento, SEM "Mover card"; uma com Ver + Mover; uma com Ver + Aprovar; uma com as 4 opções + Editar do Mural sem Planejamento/Desenvolvimento; uma com tudo + Planejamento. Anote e-mails no roteiro (senha nunca).
- [ ] **Step 4:** Escreva o roteiro (molde: `savepoints/deploy-mural/kit/roteiro-previa-5190.md`), em passos para o dono: (1) como admin, abrir Usuários → Permissões e ver o item "Mural" com Ver/Editar e as 6 opções de um botão só; "Aprovar troca de lançamento" não aparece mais no Planejamento de Produto; (2) pessoa sem nada: o Mural some do menu e a URL direta dá "Acesso negado"; (3) só Ver: vê tudo, não mexe em nada, botão da ficha desligado com aviso; (4) **Editar do Mural sem "Mover card": arrastar a peça não faz nada e aparece o aviso; não há botão de pedir troca**; (5) Ver + Mover: arrasta e pede troca, não aprova; (6) Ver + Aprovar: aprova e recusa, não pede; (7) opções sem Planejamento/Desenvolvimento: botões desligados com o aviso; (8) com tudo: igual a hoje; (9) **ao vivo, 2 navegadores:** quem tem Ver recebe o adesivo novo sem recarregar; (10) celular: sem atalho vazio; (11) Auditoria mostra quem mudou a permissão e quem pediu/aprovou.
- [ ] **Step 5 (manual, quem executa):** com a prévia no ar, faça os passos 2, 4, 5 e 9 do roteiro (o 9 repete a conferência do Realtime do Step 5 da Tarefa 5, agora com tudo junto).
- [ ] **Step 6:** Commit `docs(mural): roteiro da previa da permissao propria do Mural`.

### Task 14: Kit de deploy `savepoints/deploy-mural-perm/kit/`

Só depois da revisão do banco (Tarefa 5), da revisão das telas e do dono aprovar a prévia. Rodar o kit em produção exige liberação do dono para ESTE deploy.

**Files:**
- Create: `savepoints/deploy-mural-perm/kit/{README.md,lib-kit.sh,passo0.sh,passo0.sql,backup.sh,ida.sh,portao-site.sh,volta.sh,repin.sh,pins.txt,ENSAIO-SAIDA.txt}` (copiados de `savepoints/deploy-mural/kit/` e adaptados)

- [ ] **Step 1:** Copie o kit do 68º. Em `lib-kit.sh`: a base vira o 68º — commit do site publicado (o `SITE_REF` de `savepoints/deploy-mural/kit/pins.txt`, `37f42155`; **confira no `handoff.md` e em `docs/regras/deploys-e-volta.md` antes de fixar**) e Version ID `928026a4-e63a-4204-b942-90d0337caee0` (a volta do site); `CHAVES_IDA="992000"`, `CHAVES_LIFO="992000"`, `CHAVES_COM_DROP=""`; pastas `~/backup-deploy-mural-perm` e `~/deploy-build/deploy-mural-perm`; marca de build nova. Mantém: URL só de `~/.sistrama/producao-db-url`, `verify-full` com `~/.sistrama/supabase-ca.crt`, recusa de `/tmp/dburl.txt`.
- [ ] **Step 2:** `volta.sh` e README: REMOVA a guarda `APAGAR-TAMANHOS`, o CSV e a receita M8 (o `992000_down` não apaga dado). `portao-site.sh`: mantém a conferência das fontes do Mural e o limite do Worker.
- [ ] **Step 3:** `passo0.sql` (`BEGIN TRANSACTION READ ONLY`): (1) **deploy anterior = 68º**: os md5 de DEPOIS das 7 migrations do Mural (copiados do `passo0.sql` do kit do 68º), `_auditoria_area` `4d0254b7…`, `_auditoria_numjson_ok` `af1eb242…`, chave 690000 ligada → `RESULTADO base68 OK|PARE`; (2) dependências: `user_can_view`, `_seg_exige_pagina`, `_exige_modulos`; (3) estado da 992000 (`ANTES | DEPOIS | INESPERADO`) pelos 14 md5 e pelo `qual` das 6 policies → situação `PRE-IDA | POS-IDA | INESPERADO` (misto = INESPERADO); (4) informativo para o dono: quantas pessoas e papéis têm a chave antiga `criacao_planejamento:aprovar_troca_lancamento`; quantas já têm `criacao_mural*` (esperado 0 na ida); pedidos de troca PENDENTES e de quem (ficam esperando até o admin dar acesso); quantas pessoas editam o Planejamento hoje (as que deixam de ver o Mural); consultas ativas/longas.
- [ ] **Step 4:** `ida.sh`: 1 passo; a descrição da trava é a medida da Tarefa 3. `README.md`, parte "Para o dono", em palavras simples: **depois da ida do banco o Mural fecha para todos menos os administradores, até cada pessoa receber o acesso**; **entre a ida do banco e o site novo, quem usa o Mural no site antigo vê o quadro vazio e recebe "sem permissão" ao mexer** (por isso: horário calmo e site logo em seguida; NÃO copie a frase "site velho + banco novo = inofensivo" do kit anterior); a volta reabre o Mural a quem edita o Planejamento, e permissões do Mural dadas no site novo ficam guardadas mas sem uso (e somem da pessoa cujas permissões forem salvas no site antigo); **quem tinha a permissão antiga de aprovar troca e teve as permissões salvas no site NOVO perdeu essa linha: depois de uma volta essa pessoa não aprova mais, até o admin marcar de novo**; passo a passo do admin para dar o acesso depois do deploy (Ver; "Mover card" e "Aprovar troca" separados; as outras opções).
- [ ] **Step 5:** `./repin.sh` (ajuste a conferência cruzada de md5: migration + `_down` da 992000 × `passo0.sql`, com o `passo0.sql` do kit do 68º como "deploy anterior"). Esperado: `pins.txt` gravado, 3 arquivos FILE (migration, `_down`, `passo0.sql`).
- [ ] **Step 6: Ensaio** num banco `ensaio*` da cópia local (nunca `postgres`, nunca produção), partindo do estado do 68º: `./passo0.sh --local-copia <ensaio>` → `PRE-IDA`; `./ida.sh --local-copia <ensaio> --sim` → `POS-IDA`; `./volta.sh --local-copia <ensaio> --sim` → `PRE-IDA` com os 14 md5 do 68º; ida de novo → `POS-IDA` idêntico ao 1º. Grave a saída em `ENSAIO-SAIDA.txt`. `./portao-site.sh` em modo ensaio (build numa cópia limpa).
- [ ] **Step 7:** Commit `chore(deploy): kit do deploy da permissao propria do Mural (69º)`. Avise o coordenador: kit pronto, falta a liberação do dono.

## Pontos em aberto (para o coordenador levar ao dono, se quiser)

- "Editar" do Mural ficou valendo só para o Duplicar (decisão 1). Se o dono preferir, o Duplicar pode virar uma 7ª opção e a página fica só com Ver.
- Na janela entre o banco e o site do deploy, o Mural do site antigo fica vazio para quem não é admin (minutos).
- Se o Realtime não entregar com a policy nova (conferência da Tarefa 5, Step 5), a saída é deixar o Ver só na rota e nos wrappers (as tabelas voltam a ser legíveis pela API por quem é da loja): decisão do dono, não do executor.
- Quem só tem Desenvolvimento não duplica (a nota "Duplicar" no topo traz o caminho alternativo).
