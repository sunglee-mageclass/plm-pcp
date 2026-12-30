# Correção final B (banco) — relatório do executor

Worktree `deploy-f` (branch `deploy-f/integra`), 29/dez. Brief: `fix-final-B-brief.md`. A 999930 foi REABERTA (não está no ar, kit 71º não montado): editei a própria `20261231999930_exp_trava_etapas_anteriores.sql` e os 2 `_down`. Nenhuma migration nova.

## Status

**FEITO, com 1 desvio do brief (abaixo, §2) e 1 dúvida de decisão (§9).** Cópia local (a da prévia 5190) com a 999930 nova VIVA e conferida; ida reaplicada por cima (idempotente) sem erro.

## 1. Commits

- `1a10b910` — `fix(deploy-f): 999930 fecha modelo_etiquetas (gravacao direta) e aplicar_simulacao_modelo ...` (17 arquivos: migration, `_down`, `_down_drop`, 8 arquivos de teste/dados, 5 docs).
- (commit seguinte, só este relatório.)
- NÃO commitado: `.superpowers/sdd/2026-12-28-deploy-f/progress.md` (do coordenador). Não toquei `AvisoExpTrava.tsx` nem `criacao.ts`.

## 2. DESVIO do brief (importante)

O brief pedia: função **SECURITY DEFINER** + `IF current_user IN ('authenticated','anon')` **dentro do corpo**. **Isso é código morto**: dentro de função DEFINER o `current_user` é o dono (`postgres`), mesmo numa gravação direta de `authenticated`. Medido numa sonda em transação revertida na cópia local: gatilho DEFINER → `current_user = postgres`; gatilho INVOKER → `authenticated`.

**O que fiz (mesma intenção do brief, mecanismo que funciona):** o critério foi para a cláusula `WHEN` do gatilho; a função continua DEFINER, `search_path=public`, `REVOKE EXECUTE` de PUBLIC/anon/authenticated.

```
CREATE TRIGGER trg_zz_exp_trava_modelo_etiquetas BEFORE INSERT OR UPDATE OR DELETE ON public.modelo_etiquetas
FOR EACH ROW WHEN (current_user IN ('authenticated', 'anon')) EXECUTE FUNCTION public.fn_exp_trava_modelo_etiquetas();
-- deparse vivo: WHEN ((CURRENT_USER = ANY (ARRAY['authenticated'::name, 'anon'::name])))
```

Sonda (transação revertida): o gatilho **dispara** para INSERT/UPDATE/DELETE direto de `authenticated`; **NÃO dispara** para RPC DEFINER chamada por `authenticated`, para `ON DELETE CASCADE` de FK (a RI roda como dono da tabela) nem para `postgres`. É exatamente o conjunto do brief ("só a escrita direta de quem está logado"). Descartados de propósito: `auth.uid()` / `current_setting('role')` (atravessam o DEFINER e pegariam as RPCs do dono, `salvar_insumos_iniciais` e a cascata, que o brief quer livres); gatilho INVOKER relendo `cad`/`controle_qualidade` sob RLS (duplica lógica e depende de RLS). Precedentes no repo: `fn_obrig_trava_direta` e `fn_seg_fechamento_direto` (INVOKER).

Tem teste que discrimina (§5, `etiquetas_so_a_gravacao_direta`): uma função de teste DEFINER chamada por `authenticated` e o dono sem claims GRAVAM `modelo_etiquetas` em card confirmado e PASSAM; a gravação direta do mesmo usuário é RECUSADA.

## 3. O que foi construído

**Migration 999930 (editada):** cabeçalho/contagens; ACCEPTED-MD5 com 2 entradas novas; guarda de dependência `_aplicar_sim_no_modelo_core` (existência); 7ª redefinida; 5ª neutralizável; 4º gatilho (regex do deparse com o `WHEN`); ACL das 7 RPCs; marcadores "9 funcoes novas / 7 redefinidas / 4 gatilhos"; pós-condições (md5 das 16, ACL, 9 sem EXECUTE, 4 gatilhos ligados + deparse do novo).

- `fn_exp_trava_modelo_etiquetas()`: UPDATE que não muda nenhuma das 6 colunas (`modelo_id, etiqueta_id, cor_id, numero, consumo, loss_percent`, IS DISTINCT FROM) devolve NEW (o `custo_previsto` fica livre); UPDATE que troca `modelo_id` olha o card de ANTES e o de DEPOIS; INSERT olha NEW; DELETE olha OLD. Chama `_exp_trava_exigir(c.id)` por CAD (escopo por loja; sem oráculo entre lojas). DELETE devolve OLD, INSERT/UPDATE devolvem NEW. Mensagem `exp_recebimento_confirmado:` (ASCII). Roda por último (`trg_zz_`), depois de `trg_aaa_seg_pagina` e `trg_aab_custo_fechado`.
- `aplicar_simulacao_modelo` (o WRAPPER, menos pinado que o `_aplicar_sim_no_modelo_core`): depois de `_seg_exige_pagina('otb')` e antes de "aprovado", se o card é da loja de quem chama (ou super admin): advisory do card (`cad:modelo_id:…`) → advisory de cada CAD → `_exp_trava_exigir`. Mesma ordem única do Salvar do card. Card de outra loja não ganha oráculo. Não há outra redefinição 9999xx da função (conferi); ANTES = md5 vivo local = DEPOIS da B5 (`20261103148000`, no ar desde o 64º).

**`_down` (FREIO):** `aplicar_simulacao_modelo` volta ao texto exato de ANTES (md5 conferido); `fn_exp_trava_modelo_etiquetas` vai a corpo neutro (`IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW`, nunca NULL), com REVOKE; gatilho fica. **`_down_drop`:** remove função e gatilho; varredura de texto cobre a função nova; sem citar nome que a função não usa.

## 4. md5 e contagens

| Objeto | ANTES | DEPOIS | NEUTRO |
|---|---|---|---|
| `aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)` (7ª redefinida) | `6c8c12d01dcc19b38c2a81c25c895c45` | `ccb7fcd2da333d659ed5aaa910081c43` | = ANTES |
| `fn_exp_trava_modelo_etiquetas()` (9ª nova, 5ª neutralizável) | (não existe) | `a4983f012c4b4240e17c9661ec6bcf92` | `5556c47548ddb903a69ee9ed1f296cc6` |

Os outros 14 md5 NÃO mudaram. Contagens: funções novas **8 → 9**; gatilhos **3 → 4**; redefinidas **6 → 7**; neutralizáveis **4 → 5**; auxiliares 4; registro de objetos nos testes **14 → 16**. Passo 0 informativo `exp_trava_passo0.sql` não conta funções/gatilhos: sem mudança. A consulta de contagem do item 6 vive em `docs/regras/deploys-e-volta.md` e foi atualizada (esperado 9/4 viva ou neutra; 0/0 depois do `_down_drop`).

### `pg_get_functiondef` de `aplicar_simulacao_modelo`, ANTES → DEPOIS (diff)

```diff
   PERFORM public._seg_exige_pagina('otb');  -- [backend B5 / P-258 A] gravar o OTB exige EDITAR a pagina OTB
+  -- [exp trava] recebimento confirmado: a simulacao troca o tecido e a grade do card, entao so passa desmarcando a confirmacao na Expedicao. So o card da loja de quem chama (ou o super admin) entra:
+  -- as mesmas 2 chaves e na mesma ordem do Salvar do card (card, depois cada CAD), para o Confirmar que corre junto esperar aqui e reavaliar
+  IF EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = _modelo_id AND (m.tenant_id = public.get_user_tenant_id() OR public.is_super_admin())) THEN
+    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || _modelo_id::text));
+    PERFORM pg_advisory_xact_lock(hashtext(c.id::text)) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
+    PERFORM public._exp_trava_exigir(c.id) FROM public.cad c WHERE c.modelo_id = _modelo_id ORDER BY c.id;
+  END IF;
   IF (SELECT status_desenvolvimento FROM public.modelos WHERE id = _modelo_id) = 'aprovado' THEN
```
(Só isso muda; o resto do texto é idêntico. ACL `{postgres=X, authenticated=X, service_role=X}` mantida.)

## 5. Testes (cópia local, 1 arquivo por vez, `--no-file-parallelism`)

**Os da frente — todos verdes:**
- `exp-trava.test.ts` **45/45** (eram 39; +6 do bloco "D1": `etiquetas_direto_recusa`, `etiquetas_custo_livre`, `etiquetas_livre_sem_confirmacao`, `etiquetas_so_a_gravacao_direta`, `etiquetas_salvar_do_card_livre`, `simulacao_recusa`). Cobrem os 5 casos do brief: (a) UPDATE `loss_percent` em confirmado recusa; (b) só `custo_previsto` passa; (c) INSERT e DELETE recusam; (d) mesmo UPDATE em card sem confirmação passa; (e) `aplicar_simulacao_modelo` em confirmado recusa — e a foto das linhas protegidas fica idêntica; depois de Desmarcar passa e grava de verdade.
- `exp-trava-ciclo.test.ts` **10/10** (+1: `lifo_b5`): ida 2×, `_down` 2× (FREIO), ida por cima do NEUTRO, `_down_drop`, ACL, 16 md5, 4 gatilhos com o deparse do `WHEN`, escrita direta que muda linha de verdade no NEUTRO.
- `exp-trava-cadeia` 2/2; `exp-trava-ordem-travas` 2/2 (+1: card → CAD → `_exp_trava_exigir` → core); `exp-trava-corrida` 5/5 (2 conexões com COMMIT).
- Salvar do card / escritores: `explosao-gravadores` 59/59, `fechamento-mo-salvar-card` 2/2, `etiqueta` 1/1, `obrig-trava-direta` 98/98, `e2-grade-aplicar-aposentado` 8/8, `e2-grade-anti-drift` 37/37; o Salvar do card em card sem confirmação / em confirmado sem mudar etiqueta passa e em confirmado mudando etiqueta recusa (`etiquetas_salvar_do_card_livre`). `build` OK; `tsc --noEmit | grep TS2304` vazio; `tsc` sem erro nos arquivos de teste que toquei.

**Vermelhos que NÃO são desta correção (herdados da cópia local; nenhum cita objeto meu):**
- `bk-5-otb-pagina` 0/10 — conferido linha a linha: os **10** erros são o mesmo `mod3_kanban_colecao: _avaliar_condicoes_kanban_core com texto inesperado (md5 bd6b4dcc…)` (= 999600 do Deploy E vivo); nenhum cita `aplicar_simulacao_modelo`, `ccb7fcd2` ou `bk5_otb_pagina`. Prova direta de que a B5 já está bloqueada na cópia por outra camada: na minha 1ª tentativa do `lifo_b5` o `_down` da B5 recusou em `fn_seg_modulo_otb()` (md5 `6aed90fc…`, de frente de cima) ANTES de chegar à minha função.
- `e1-trava` 21/23 — (i) "cruas ≥ 119" dá 0 (dado da cópia já corrigido); (ii) `e1b4_down`: `salvar_plan_tecido_cards` `9e71aba7…` (Deploy E, auditoria 640000).
- `urg-a2-insumos-iniciais` 0/12, `-padrao` 0/10, `-aplicar-casos` 0/1, `seg-s3a` 1/16, `seg-s3c` 1/14: mesma guarda `e1b4_down`/`r12_down` ("outra frente mexeu"); `seg-s3a` já estava no baseline do coordenador (`seg-s1+s3a+s5` = 38 vermelhos, `baseline-seg-antes-999930.txt`); `seg-s3c` tem a mesma causa.
- `audg-cobertura` 11/129: `set_empresa_categorias` md5 `d15c8661…`. `custo-previsto-servidor` 29/33 (3 `e1b4_down` + anti-drift que lista `_obrig_cond_preco_custo`/`_relatorio_base_sql`). `fechamento-trava-estrutural` 28/34 (5× `_custo_enfileirar` LIFO + mapa de escritores com `_e1_autor_preencher_rodar`/`_e2_grade_acerto_desfazer`; a minha função NÃO faz DML).
- `salvar-card-planejamento` 12/17 e `urgd-r11-salvar` 17/20: os 7 vermelhos são os de 2 conexões, `lock timeout` no `UPDATE public.users SET tenant_id=…` do `abre()`. Fato medido: o `USER_TESTE` desses testes é a conta do próprio dono na cópia, cadastrada desde 15/jun na loja **Ave Rara** (`20c84a36…`, criada 17/jun), não na Loja Teste (`37889b78…`); nenhum arquivo `exp-trava*` faz `UPDATE` em `users`, então não é resíduo das minhas suítes COMMIT. Dado da cópia: não mexi (executor não semeia).
- Limite honesto: não medi esses vermelhos ANTES da minha mudança (a cópia não volta no tempo sem abrir buraco na prévia); a prova é indireta (texto do erro cita só objetos fora dos meus 16 + o conjunto bate com o baseline documentado do coordenador).

**Consequência LIFO da B5 (consertada em teste e documentada):** com a 999930 viva o `_down` da B5 (`20261103148000`) recusa por `aplicar_simulacao_modelo`. Em `bk-helpers.ts`, `voltaBk` agora chama `voltaExpTravaSePreciso` antes de tudo. Como a `bk-5` está vermelha por motivo herdado (acima), essa linha só é provada pelo caso `lifo_b5` do `exp-trava-ciclo` (viva ≠ DEPOIS da B5; depois do `_down` da 999930 = `6c8c12d0…`; ida por cima do NEUTRO volta a `ccb7fcd2…`) e pela leitura do código, não pela suíte da B5.

## 6. Docs

`deploys-e-volta.md` (9/4/7; tabela de md5 +2 linhas; item 2 do Passo 0; item 6 com a consulta e "9 e 4"; `estados.tsv`; recusas LIFO com a B5; locks da ida/volta; 45/10/5 testes; aviso novo `_aplicar_sim_no_modelo_core`); `cq-e-direcionamento.md` (itens 6 e 7 do que fica travado + justificativa do `WHEN` + resíduos); `planejamento-sheet.md`; `servicos-mao-de-obra-pcp.md` (ordem de travas); `auditoria.md` (9/4). Não existia lista de "resíduos aceitos" nas docs que citasse `modelo_etiquetas`/`aplicar_simulacao_modelo`: a lista nova (só `salvar_insumos_iniciais`, `_salvar_grade_programada_core` e Plan. Tecido) está em `cq-e-direcionamento.md`, e diz que as duas deixaram de ser resíduo.

## 7. Resíduo novo (aceito, a registrar)

**Confirmar × escrita direta de etiqueta no mesmo instante não se enfileiram.** O gatilho NÃO pega trava de propósito: lock ali (linha do CAD/card) pode dar `40P01` contra as RPCs que seguram a chave do CAD e só depois pedem a linha de `modelo_etiquetas` (quebra a "ordem única de travas"). Quem chega DEPOIS do Confirmar gravado é recusado; só o cruzamento no mesmo instante passa. Mesma classe do já aceito "Explosão × 1º Confirmar sem chave comum". Registrado em `cq-e-direcionamento.md`.

## 8. Escritores de `modelo_etiquetas` (sondagem)

Gatilhos já existentes (BEFORE): `set_tenant_id_trg`, `trg_aaa_seg_pagina` (INVOKER), `trg_aab_custo_fechado` (DEFINER, `auth.uid()`). Escritores: `_salvar_etiquetas_modelo_core` (só via `salvar_card_planejamento`, que segue pelo retrato), `_custo_recalcular_modelos` (só `custo_previsto`, livre), `_insumos_padrao_aplicar` (sem EXECUTE para `authenticated`; chamada só por `_plan_tecido_criar_card_core` e por `importar_modelo_linha` DEPOIS de criar o card; só age em card interno SEM nenhuma etiqueta, recém-criado na mesma transação: sem CAD, nada a travar; o ramo "complementar" do importar não a chama), `_replicar_cards_plan_tecido_core` (Plan. Tecido, barrado por `enviado_cad`) — todos DEFINER como dono (não disparam); `salvar_insumos_iniciais` (authenticated EXEC, resíduo aceito pelo brief, também DEFINER → não dispara); direto pela tela só `ModeloDetailPanel.tsx:2143-2152` (o único que dispara). `authenticated` tem só SELECT em `cad`, `controle_qualidade`, `modelo_tecidos`, `modelo_aviamentos`, `modelo_grades`, `cad_*`.

## 9. Dúvidas / para o coordenador

1. **Desvio do §2** (WHEN em vez de IF no corpo): é a única forma de manter DEFINER + "só `authenticated`/`anon`" sem apanhar RPCs do dono. Se preferir o molde INVOKER (`fn_obrig_trava_direta`), muda o desenho (função INVOKER lendo via helper DEFINER concedido a `authenticated`); não vi ganho.
2. Quem grava com `service_role` (chave de servidor) ou como dono NÃO é barrado por este gatilho — igual ao critério do brief e ao de `fn_seg_pagina_modelo_etiquetas`. Não há escritor assim hoje.
3. **Kit 71º:** a conferência da `aplicar_simulacao_modelo` no Passo 0 (ANTES `6c8c12d0…` na produção do 64º) é nova — o `passo0.sql` do 70º não a lista (sem INESPERADO ali); o ensaio de selagem (base `pg_dump`) tem de ser refeito com 9/4 (o de 29/dez foi 8/3).
4. As 12 suítes vermelhas por dado/ordem herdados (§5) precisam de decisão sua se a baseline completa for exigida antes do deploy; não são desta correção. Os 2 testes unitários que leem `docs/regras` (`cq-pcp-lista` 58/58, `mural-dados-hook` 21/21) passam com as docs editadas.
5. **Manual pendente (coordenador):** a regra de negócio mudou (a gravação direta de etiqueta e a simulação da OTB passam a recusar em produto interno recebido) e o `src/lib/manual/conteudo/criacao.ts` é do outro executor; a linha do Manual ficou por fazer.
6. **Caminho de aplicação na cópia local:** a ida NOVA foi aplicada DIRETO por cima da 999930 antiga viva, sem `_down` antes (sem buraco na trava da prévia 5190). Só valeu porque os 14 md5 que já existiam NÃO mudaram e os 2 novos estavam "ausentes/ANTES" nas guardas; o ciclo `_down` → ida nova está provado dentro de `exp-trava-ciclo`. `deploys-e-volta.md` segue dizendo "`_down` antigo → ida nova" para qualquer OUTRA cópia que tenha a 999930 antiga viva (ex.: base de ensaio): nelas a ida nova direta também serve (os 14 md5 que já existiam estão no DEPOIS, ou no ANTES/NEUTRO se o `_down` antigo já rodou: as guardas aceitam os dois). O `_down` antigo só é obrigatório para quem quiser voltar ao 70º.
7. Resíduos aceitos em `cq-e-direcionamento.md`: `salvar_insumos_iniciais`, `_salvar_grade_programada_core`, Plan. Tecido (`enviado_cad`) e o novo da concorrência da etiqueta direta (§7). `_insumos_padrao_aplicar` e `_custo_recalcular_modelos` NÃO são resíduo (§8).
