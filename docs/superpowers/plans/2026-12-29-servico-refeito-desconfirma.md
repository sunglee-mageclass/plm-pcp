# Recebimento confirmado trava as etapas anteriores (Deploy F, 71º) — Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Neste projeto: 1 arquivo de tarefa por executor (`equipe:tarefa-em-arquivo`), TDD, revisão por tarefa (banco = `equipe:revisor-forte`, Opus).

**Goal:** enquanto o recebimento (CQ Pré da Expedição) de um produto interno estiver confirmado, ninguém muda os serviços até a costura nem a Explosão dele; para mudar, desmarca antes na Expedição.

**Architecture:** uma migration nova (`20261231999930`) cria um gatilho por linha em `producao_terceirizados` que compara valor antigo × novo numa lista fixa de colunas e recusa com erro ASCII; a Explosão é barrada pelo auxiliar `_explosao_check_rev`, que as 5 RPCs dela já chamam, e o "Voltar uma etapa" de Serviços pelo wrapper `reverter_corte_tecido`. A Expedição continua gravando o próprio recebimento por uma marca de sessão ligada só pelo wrapper `salvar_cq`. As 3 telas mostram a etapa travada antes da tentativa, por uma regra pura única (`src/lib/exp-trava.ts`).

**Tech Stack:** Postgres (Supabase, cópia local `127.0.0.1:54422`), Vite + React + TypeScript, TanStack Query, Vitest (unit + integração em transação revertida).

**Spec:** `docs/superpowers/specs/2026-12-29-servico-refeito-desconfirma-design.md` (revista em 29/dez: BLOQUEAR, decisão do dono). Executores leem a spec e este plano.

**Data:** 29/dez/2026 · **Worktree:** `plm-pcp/.claude/worktrees/deploy-f` · **Branch:** `deploy-f/integra` · **HEAD real na hora do plano:** `0527a593` (o commit da spec; `6d728f90` é o anterior).

---

## Global Constraints

- Banco: SÓ a cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt`, nunca `~/.sistrama/`. Executor não seeda nem "conserta" dado da cópia.
- Vitest: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run <caminho literal> --no-file-parallelism`, um arquivo de integração por vez. Teste de migration: `aplicarArquivo` de `tests/integration/mig-txn.ts` dentro do `withTx`; **nunca `\i`** dentro da transação de teste.
- Commit: `git add -f -- <arqs> && git commit --only -m "<msg>" -m "Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>" -- <arqs>`. Nunca `git stash`, nunca `git add -A`. Antes de commit com `src/` ou `tests/`: `npm run build` e `npx tsc --noEmit 2>&1 | grep TS2304` (vazio).
- Nunca derrubar as portas 5190, 5173, 5191. Nenhuma tarefa monta kit, publica ou roda `_down_drop` no `postgres` local (só dentro de teste).
- Ler antes de mexer no banco: `plm-pcp/CLAUDE.md` (regras críticas 1, 3, 4; invariantes 6, 8, 9), `docs/regras/seguranca.md`, `deploys-e-volta.md` › "Deploy F (71º)", `auditoria.md`, `cq-e-direcionamento.md`, `servicos-mao-de-obra-pcp.md`.
- Migration nova: número `20261231999930` (maior que `999920`), `BEGIN … COMMIT`, `SET LOCAL lock_timeout = '1500ms'`, idempotente, cabeçalho `ACCEPTED-MD5`, guarda de md5 de ANTES e pós-condições, no molde da `999920`. Inversos em `supabase/rollback/`: `_down` (FREIO) e `_down_drop` (opcional, com confirmação de sessão).
- Função nova: `SECURITY DEFINER`, `SET search_path TO 'public'`, `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` (as 3 novas são internas: nenhuma é RPC). Conferir com `has_function_privilege`.
- `RAISE` só ASCII. Comentário dentro de função não cita função, tabela ou coluna que ela não usa (os `_down_drop` varrem o texto de todas as funções).
- **Não redefinir** (md5 selados do 71º em `deploys-e-volta.md`): `salvar_terceirizados`, `desmarcar_cq`, `_voltar_cq_para_servico_core`, `voltar_cq_para_servico`, `excluir_cad`, `_cq_liberado`, `fn_rebaixa_cq_pcp`. Também não redefinir `_salvar_cq_core`, `_reverter_corte_tecido_core`, `salvar_explosao`, `baixar_estoque_tecido_corte`, `_salvar_cad_completo_core`.
- Função existente alterada = colar no relatório o diff de `pg_get_functiondef` antes/depois.
- Textos fixos: código `exp_recebimento_confirmado:` (ERRCODE `P0001`); tela: **"O recebimento deste produto já foi confirmado na Expedição. Para mudar, desmarque antes a confirmação na Expedição."**

## O que a sondagem do banco mostrou (29/dez, só leitura) e o que foi decidido

| Fato medido | Decisão |
|---|---|
| `authenticated` só tem SELECT em `producao_terceirizados`, `cad`, `cad_*`, `controle_qualidade`. Escritores de `producao_terceirizados`: `salvar_terceirizados`, `_salvar_cq_core`, `_voltar_cq_para_servico_core`, `_reverter_corte_tecido_core`, `cq_set_oficina_desconto_multa`, `_servicos_da_mo_criar`, `_servico_mo_preencher_preco`, a FK `mo_linha_id` (SET NULL) e as cascatas do `cad`. | Gatilho por linha (pega todos, inclusive escritor futuro). |
| `salvar_terceirizados` regrava TODAS as colunas de TODOS os blocos a cada Salvar (um Salvar só do pós reenvia os blocos pré). | O gatilho compara por VALOR (com a mesma normalização do Salvar), nunca "houve UPDATE". |
| `_voltar_cq_para_servico_core` apaga o CQ ANTES de zerar os serviços; `_desmarcar_cq_core` não toca em serviço. | Passam sozinhos, pela ordem. |
| `_reverter_corte_tecido_core` apaga os serviços ANTES do CQ. | Fica BARRADO com a Expedição confirmada (é mudança de etapa anterior); passa depois do Desmarcar. Recusa já no wrapper, para valer também em produto sem serviço. |
| `_salvar_cq_core` grava recebida/defeito no bloco-fonte (até costura): no 1º Confirmar o status ainda é pendente (passa); no Salvar de recebimento JÁ confirmado (botão Editar da ficha) o CQ está confirmado. | Marca de sessão `app.exp_trava_expedicao = '1'`, ligada e desligada só pelo wrapper `salvar_cq`: com ela, o gatilho libera `grade_detalhe` e as 3 quantidades, e só em UPDATE. |
| `_salvar_cq_core` não pega a chave do CAD; sem linha de CQ, `FOR UPDATE` não tranca nada: um Salvar do PCP e o 1º Confirmar podiam cruzar. | O wrapper `salvar_cq` pega `pg_advisory_xact_lock(hashtext(_cad_id::text))` (a mesma do `salvar_terceirizados`, na mesma posição: chave do CAD → CQ → blocos) antes do `_core`. O gatilho NÃO pega chave nenhuma. |
| `_salvar_cad_completo_core` é chamado pelo Salvar do card do Planejamento (`salvar_card_planejamento`) e foi feito para rodar com o CQ confirmado (preserva a Grade Real). | NÃO é barrado. Fica dito: o card ainda muda grade planejada e materiais do CAD de produto recebido (trava dele = Fechar/Lacrado). Vai ao coordenador como ponto aberto. |
| As 5 RPCs da Explosão (`salvar_explosao`, `salvar_explosao_metragem`, `_aviamento_separar`, `_etiqueta_enviar`, `baixar_estoque_tecido_corte`) chamam `_explosao_check_rev` (11 linhas, md5 `8ebef8fdeafdc55fcb6d8616cd9b58c7`); `enviar_explosao_pcp` repassa a `salvar_explosao`. | A recusa entra em `_explosao_check_rev`, ANTES do `IF _rev_base IS NULL THEN RETURN`. Nenhuma função grande é redefinida. |
| `producao_oficina` aceita INSERT/UPDATE direto do `authenticated` (tela PCP › Oficina). | FORA deste plano (o coordenador não a listou). Ponto aberto. |
| Cópia local: 6 internos com a Expedição confirmada, 1 deles com o pré não finalizado (Elara). A lista da Expedição esconde esse 1. | O atalho das telas abre a FICHA (`/expedicao/cq/<modelo>`), não a lista. |

**Regra antiga que deixa de valer para interno** (dizer nas regras e reescrever os testes): P-192 A / R13 ("editar recebida/defeito no PCP com o CQ confirmado move a Grade Real; Σ = 0 devolve o CQ a pendente") e o Salvar da Explosão enviada com o CQ confirmado (Deploy B). O trecho correspondente do `salvar_terceirizados` fica como está (segue valendo para revenda).

## Review Focus

1. **Salvar só do pós-costura com blocos pré antigos** (NULL em quantidade, `grade_detalhe`, datas): tem de passar. Teste `noop_real` (Tarefa 1) e `roundtrip_colunas_travadas` (Tarefa 3).
2. **Editar um recebimento já confirmado na Expedição e salvar** (muda recebida/defeito do bloco-fonte): tem de passar. Teste `expedicao_edita_confirmado` (Tarefa 1).
3. **1º Confirmar × Salvar do PCP ao mesmo tempo:** nunca termina "confirmado + serviço mudado". Teste `corrida_confirmar_x_pcp`, 2 conexões (Tarefa 2).
4. **Caso já existente (pré não finalizado, fora da lista da Expedição):** a pessoa tem de conseguir chegar à ficha e desmarcar. Passo de conferência no navegador (Tarefa 3); se a ficha não abrir, PARE e avise.
5. **M.O. com a Expedição confirmada:** apagar a linha de M.O. (FK zera `mo_linha_id`) e aprovar M.O. (preenche o preço) têm de passar. Teste `mo_livre` (Tarefa 1).

---

### Task 1 [BANCO]: migration `999930` (trava) + inversos + testes da trava

**Files:**
- Create: `supabase/migrations/20261231999930_exp_trava_etapas_anteriores.sql`
- Create: `supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down.sql`, `…_down_drop.sql`
- Create: `tests/integration/exp-trava-helpers.ts`, `tests/integration/exp-trava.test.ts`, `tests/integration/exp-trava-ciclo.test.ts`

**Interfaces (Produces):**
- `public._exp_recebimento_confirmado(_cad_id uuid) RETURNS boolean` (STABLE): verdadeiro só se o `cad` existe, `COALESCE(modelos.origem,'interno') NOT IN ('revenda','importado')` e há `controle_qualidade` com `status = 'confirmado'`. Não olha loja.
- `public._exp_trava_exigir(_cad_id uuid) RETURNS void`: se o `cad` é da loja de quem chama (ou super admin) E `_exp_recebimento_confirmado`, `RAISE EXCEPTION 'exp_recebimento_confirmado: desmarque a confirmacao na Expedicao antes de mudar' USING ERRCODE = 'P0001'`. `cad` de outra loja ou inexistente: volta calado (sem oráculo; a RPC que chamou dá o erro dela).
- `public.fn_exp_trava_servico() RETURNS trigger` + `trg_exp_trava_servico BEFORE INSERT OR UPDATE OR DELETE ON producao_terceirizados FOR EACH ROW`.
- Redefinidas (ANTES → guarda de md5): `_explosao_check_rev(uuid,integer)` `8ebef8fdeafdc55fcb6d8616cd9b58c7` (1ª linha vira `PERFORM public._exp_trava_exigir(_cad_id);`); `reverter_corte_tecido(uuid)` `4d396d24df2de754981e39eac12a64ac` (a mesma chamada depois do `_seg_exige_pagina`, antes do `_core`); `salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)` `a8a4e3897521959ed703a3ed3334d2a1` (depois do `_seg_exige_pagina`: chave do CAD só se o `cad` é da loja de quem chama; guarda o valor anterior da marca, liga `'1'`, chama o `_core`, restaura, devolve).
- Erro para a tela: `P0001`, mensagem começa com `exp_recebimento_confirmado:`.

**Regra do gatilho (a única parte que a assinatura não determina):**
- Linha "conta" = `ativo` E etapa da categoria `<> 'pos_costura'` (categoria NULL = até costura, como a tela e o `_cq_liberado`).
- INSERT: recusa se NEW conta e `_exp_recebimento_confirmado(NEW.cad_id)`.
- DELETE: recusa se OLD conta e `_exp_recebimento_confirmado(OLD.cad_id)`. Se o `cad` já não é visível (cascata de `excluir_cad`/exclusão do card), a função auxiliar devolve falso e passa.
- UPDATE: se nem OLD nem NEW contam, passa. Senão, se `_exp_recebimento_confirmado` de `OLD.cad_id` ou de `NEW.cad_id`, recusa quando mudar alguma coluna TRAVADA.
- **Colunas travadas** (comparadas com `IS DISTINCT FROM` depois de normalizar): `cad_id`, `categoria_terceirizado_id`, `ativo`, `detalhado` (`COALESCE(…, false)`), `quantidade_enviada`/`quantidade_recebida`/`quantidade_defeito` (`COALESCE(…, 0)`), `data_enviado`, `data_prevista`, `data_entregue`, `grade_detalhe` (só vale quando `detalhado`: compara `CASE WHEN detalhado THEN COALESCE(grade_detalhe, '{}') ELSE '{}' END`, porque a tela manda `{}` em bloco não destrinchado — `blocoParaPayload`, `src/lib/servicos-payload.ts:126`).
- **Limite conhecido da comparação por valor:** em bloco `detalhado` a tela manda as 3 quantidades como a SOMA da grade. Linha antiga com quantidade gravada diferente da soma faria o Salvar "sem mudança" ser recusado. Não afrouxe o gatilho por isso: a Tarefa 3 manda os blocos travados com os valores LIDOS, e a consulta do Passo 0 (Tarefa 2) conta essas linhas.
- **Colunas livres (todas as outras, lista exata):** `interno`, `empresa_id`, `colaborador_id`, `representante_id`, `preco_metro_unidade`, `desconto_total`, `multa_total`, `numero_parcelas`, `aprovado`, `observacao`, `aviamentos_enviados`, `tecidos_enviados`, `nf_saida`, `nf_entrada`, `pt_data_saida`, `pt_data_entrada`, `pt_aprovacao`, `peca_foto`, `peca_foto_data`, `peca_foto_previsao`, `mo_linha_id`, `rev`, `status` (derivada das quantidades pelo `auto_status_prod_terc_trg`), `tenant_id`, `created_at`, `id`.
- Com `current_setting('app.exp_trava_expedicao', true) = '1'` e `TG_OP = 'UPDATE'`: `grade_detalhe` e as 3 quantidades saem da lista travada; o resto continua travado.
- **Retorno:** INSERT e UPDATE devolvem `NEW`; **DELETE devolve `OLD`** (devolver `NEW`, que é NULL no DELETE, cancelaria a exclusão calado, sem erro).
- `session_replication_role = replica` (reset/exclusão de loja) não dispara gatilho: nada a fazer.

**Inversos:** `_down` (FREIO): as 3 redefinidas voltam ao texto de ANTES (md5 acima, conferido); `fn_exp_trava_servico` e `_exp_trava_exigir` ficam em texto NEUTRO (devolvem sem conferir); gatilho e `_exp_recebimento_confirmado` ficam, inertes; ida por cima do NEUTRO tem de funcionar. `_down_drop`: exige `app.confirmo_apagar_exp_trava='sim'` na sessão, exige as 2 funções no NEUTRO, varre o texto das outras funções atrás dos 3 nomes novos, apaga o gatilho e as 3 funções. **Guardas de md5 que já fixam as 3 (medido em 29/dez pelo hash, não pelo nome):** `grep -rln "8ebef8fdeafdc55fcb6d8616cd9b58c7\|4d396d24df2de754981e39eac12a64ac\|a8a4e3897521959ed703a3ed3334d2a1" supabase tests savepoints/deploy-e` devolve `20261101130000_seg_s3b_gates_producao` (ida e `_down`), `20261103100000_mod_gates_rpcs` (ida e `_down`), `tests/integration/seg-s3b-dados.ts` e `tests/integration/mod-1-dados.ts`. Nenhuma está no conjunto do freio dos obrigatórios (`994000 → 998600 → 999500 → 999600`) nem no kit do 70º. Consequências: (1) com a `999930` viva os `_down` dessas 2 migrations antigas recusam — é a ordem LIFO (o `999930_down` sai antes), documentar na Tarefa 2; (2) os testes `seg-s3b` e `mod-1` fixam o hash antigo: na Tarefa 2 passam a aceitar o sucessor (o md5 DEPOIS), do jeito que esses arquivos já aceitam sucessores. Rode o grep de novo antes de escrever; resultado diferente deste = avise quem coordena.

- [ ] **Step 1: escrever `exp-trava-helpers.ts`.** `aplicaExpTrava(c)` (aplica a ida se a sentinela não está viva: `fn_exp_trava_servico` existe e não está no NEUTRO), `palcoExpTrava(c, { origem })` (loja de teste, card, CAD `enviado_corte`, 1 serviço até costura finalizado e destrinchado, 1 serviço pós-costura, CQ pendente; devolve ids), `confirma(c, palco)` (pelo `salvar_cq`, como usuário), `salvaServicos(c, palco, muda)` (lê as linhas, monta o payload pelo `blocoDeLinha` → `blocoParaPayload` de `src/lib/servicos-payload.ts`, aplica `muda`, chama `salvar_terceirizados`). Reaproveite `comoUsuario`, `md5Fn` e o molde de palco de `cq-pcp-helpers.ts`.

- [ ] **Step 2: escrever os testes que falham** em `exp-trava.test.ts` (cada um num `withTx`, espera a mensagem começar com `exp_recebimento_confirmado:` onde diz "recusa"):

```ts
// TRAVA (Expedicao confirmada, produto interno) - um caso por escritor
it("salvar_terceirizados recusa: excluir, adicionar, desativar, trocar categoria, e cada coluna travada do bloco ate costura")
it("salvar_terceirizados recusa mudar o bloco ate costura mesmo mandando junto mudanca no pos")
it("edicao rapida (montarPayloadEdicaoRapida, data_enviado) recusa em bloco ate costura e passa em bloco pos")
it("_servicos_da_mo_criar nao cria bloco (devolve 0) e INSERT direto de bloco ate costura recusa")
it("UPDATE e DELETE diretos (sem RPC, sem claims) em bloco ate costura recusam")
it("reverter_corte_tecido recusa, com e sem servico no produto")
it("salvar_explosao e enviar_explosao_pcp (com _rev_base) e baixar_estoque_tecido_corte (com e sem _rev_base) recusam")
it("salvar_explosao SEM _rev_base em produto enviado segue dando explosao_rev_obrigatoria (vem antes; nada grava)")
// CAMINHOS LEGITIMOS (Expedicao confirmada)
it("noop_real: para CADA interno confirmado da copia, o Salvar sem mudanca montado pela tela passa")
it("noop_fixture: bloco ate costura NAO destrinchado com grade antiga gravada, e bloco interno, passam no Salvar sem mudanca")
it("todo caso que passa excluindo (bloco pos, voltar_cq_para_servico, reverter depois de desmarcar, cascata do excluir_cad) confere que as linhas SUMIRAM")
it("salvar_terceirizados passa: mudar, criar e excluir bloco POS; e mudar cada coluna LIVRE do bloco ate costura")
it("expedicao_edita_confirmado: salvar_cq em CQ confirmado muda recebida/defeito do bloco-fonte e a Grade Real acompanha")
it("a marca nao libera o resto: com app.exp_trava_expedicao='1', DELETE e troca de categoria seguem recusados")
it("cq_set_oficina_desconto_multa passa")
it("mo_livre: apagar a linha de M.O. zera mo_linha_id; aprovar M.O. preenche o preco")
it("desmarcar_cq passa e, depois dele, cada caso da TRAVA acima passa")
it("voltar_cq_para_servico passa (zera os servicos) com a Expedicao confirmada")
it("depois de desmarcar, reverter_corte_tecido passa; excluir_cad do rascunho passa")
// FORA DO ALCANCE
it("revenda e importado com CQ confirmado: nada e recusado (servico e Explosao)")
it("Expedicao pendente ou sem CQ: nada e recusado")
it("Salvar do card do Planejamento (salvar_card_planejamento) passa com a Expedicao confirmada")
it("CAD de outra loja: _exp_trava_exigir volta calado e a RPC da o erro de permissao de sempre")
// ACEITACAO da spec
it("apos cada tentativa recusada, as colunas travadas dos blocos ate costura e a Explosao estao identicas ao retrato de antes")
```

E em `exp-trava-ciclo.test.ts`: `ida_2x_igual`, `down_freio` (md5 das 3 = ANTES; nada é recusado; gatilho presente), `ida_por_cima_do_neutro`, `down_drop` (sem a confirmação recusa; com ela some tudo; com a ida viva recusa), `acl` (as 3 novas sem EXECUTE para `anon`/`authenticated`; `salvar_cq` e `reverter_corte_tecido` com a ACL de antes), `vivo_igual_ao_arquivo`.

- [ ] **Step 3: rodar e ver falhar.** `DATABASE_URL=… npx vitest run tests/integration/exp-trava.test.ts --no-file-parallelism` → os casos de TRAVA falham ("não recusou"); os legítimos passam.
- [ ] **Step 4: escrever a migration e os 2 inversos** (regra acima; molde de cabeçalho, guarda e pós-condições: `20261231999920_*`). Primeiro verde DENTRO da transação do teste; só então aplicar no `postgres` local (`psql -v ON_ERROR_STOP=1 -f`; a prévia 5190 usa essas tabelas: `55P03` = repetir).
- [ ] **Step 5: rodar os 2 arquivos** → tudo verde. Colar no relatório: o diff das 3 redefinidas, os md5 DEPOIS e NEUTRO das 5, e a resposta, por trava, a "como alguém fura?" e "que caminho legítimo ela quebraria?".
- [ ] **Step 6: commit** (`feat(deploy-f): recebimento confirmado trava servicos ate a costura e a Explosao (999930)`).

### Task 2 [BANCO]: suíte antiga, corrida com 2 conexões, Passo 0 e regras do banco

**Files:**
- Modify (só o que ficar vermelho pela regra nova): `tests/integration/cq-c1-status-final.test.ts`, `grade-cortada.test.ts`, `leves-l6-cq-falta.test.ts`, `cq-pcp-rebaixa.test.ts`, `urgb-r4-servicos-da-mo.test.ts`, `rpc-producao.test.ts`, `pcp-etapas-salvar.test.ts`, `etapas-salvar-rapida.test.ts`, `colab-trava.test.ts`, `seg-s3b.test.ts`, `lacrado-trava.test.ts`, `camada-1-estado-vazio.test.ts`, `urgb-r5-peca-foto.test.ts` e os de Explosão/baixa que salvam com CQ confirmado (ache com `grep -ln "salvar_explosao\|baixar_estoque_tecido_corte\|reverter_corte_tecido" tests/integration`)
- Create: `tests/integration/exp-trava-corrida.test.ts`, `supabase/consultas/exp_trava_passo0.sql`
- Modify: `docs/regras/deploys-e-volta.md` (› "Deploy F (71º)"), `docs/regras/cq-e-direcionamento.md`, `docs/regras/servicos-mao-de-obra-pcp.md`, `docs/regras/explosao-cad-loss.md`, `docs/regras/auditoria.md`, `tests/integration/cq-pcp-helpers.ts` (só o comentário da ordem LIFO)

**Interfaces:** Consumes: Tarefa 1 viva no `postgres` local e `exp-trava-helpers.ts`. Produces: `supabase/consultas/exp_trava_passo0.sql` (só leitura) e a seção selada que o kit do 71º vai cumprir.

- [ ] **Step 1: rodar `tests/integration/seg-s3b.test.ts` e os `mod-1*` (fixam o md5 antigo de `salvar_cq`/`reverter_corte_tecido`: aceitar o sucessor) e, um por vez, todo arquivo de `tests/integration` que cite `salvar_terceirizados`, `producao_terceirizados`, `salvar_explosao`, `baixar_estoque_tecido_corte` ou `reverter_corte_tecido`.** Para cada vermelho, classificar no relatório: (A) o teste mudava etapa anterior com a Expedição confirmada → reescrever: afirma a recusa `exp_recebimento_confirmado:` e, onde o teste queria o efeito, desmarca antes; (B) caminho legítimo quebrado → PARE, volte à migration (ciclo: `999930_down` → editar → md5 → ida → testes da Tarefa 1) e avise quem coordena. Os casos P-192 A (PCP zera a grade com CQ confirmado) são (A) para interno; mantenha 1 caso com produto de revenda provando que o trecho antigo do `salvar_terceirizados` segue vivo.
- [ ] **Step 2: escrever `exp-trava-corrida.test.ts` (2 conexões, dados commitados numa loja descartável e apagados no `finally`, molde de `urgb-r4-servicos-da-mo.test.ts`):**

```ts
it("corrida_confirmar_x_pcp: PCP segura o Salvar aberto -> o Confirmar ESPERA; PCP commita -> Confirmar conclui sobre o servico novo")
it("corrida_pcp_x_confirmar: Confirmar aberto -> o Salvar do PCP ESPERA e, liberado, e recusado com exp_recebimento_confirmado:")
it("sem impasse: salvar_cq x aprovar M.O. x salvar_terceirizados no mesmo CAD nao da 40P01")
```

- [ ] **Step 3: rodar** → verde; depois `tests/integration/cq-pcp-ciclo.test.ts`, `cq-pcp-rebaixa.test.ts`, `seg-s1.test.ts` e `seg-s5.test.ts` (vermelhos herdados conhecidos: listar, não consertar).
- [ ] **Step 4: escrever `supabase/consultas/exp_trava_passo0.sql`** (transação `READ ONLY`; nada de DDL): 1 linha por loja com `internos_confirmados`, `pre_nao_finalizado` (confirmado e sem serviço até costura ativo, ou com algum sem `data_entregue`, sem enviada > 0 ou sem recebida/defeito > 0 — a definição da lista da Expedição) a lista de REF/nome desses, e `salvar_sem_mudanca_recusaria` (blocos até costura `detalhado` de interno confirmado cuja quantidade enviada/recebida/defeito gravada difere da soma da grade). Valor esperado na cópia local hoje: 6 e 1 (o terceiro, medir). Só CONTA: nunca PARE por causa dela; o número vai ao dono.
- [ ] **Step 5: `deploys-e-volta.md` › "Deploy F (71º)":** acrescentar a `999930` ("O que entra", com as 3 redefinidas e as 3 novas); **Ida:** `999900 → 999910 → 999920 → 999930 → SITE`; **Volta (LIFO):** SITE → `999930_down → 999920_down → 999910_down → 999900_down`; opcionais depois: `999930_down_drop` antes do `999920_down_drop`; tabela de md5 ANTES/DEPOIS/NEUTRO das 5 funções; as recusas LIFO achadas no grep da Tarefa 1; requisito novo do Passo 0: md5 de produção das 3 redefinidas (qualquer outro = PARE), das que a frente chama sem redefinir (`_salvar_cq_core` `3e8dc987ed35806afbad8cece86562f0`, `_reverter_corte_tecido_core` `c3ca9c2102f75b085f92380f24f371c0`, `_desmarcar_cq_core` `47888f082026a4f87d0761427af28448`, `salvar_explosao` `5ae9379a08a446a1c13ad3a1f6c2a3c6`, `baixar_estoque_tecido_corte` `c30f6bd022e767ae34b686b765a41b59`: valores da cópia local, a produção pode ter texto com comentário diferente → divergência é AVISO a conferir, e a ordem dos comandos dentro delas é o que importa) e a contagem do Step 4. Marca "⚠️ TROCAR NO DIA DO DEPLOY" como as outras.
- [ ] **Step 6: regras.** `cq-e-direcionamento.md` (invariante 6 e o item "CQ (Achados MÉDIOS + LEVES)": P-192 A deixa de valer para interno; regra nova, lista de colunas travadas/livres, a marca de sessão, a chave do CAD no `salvar_cq`; "caminho novo que escreva em serviço até costura passa pelo gatilho; caminho novo da Expedição que grave no bloco-fonte liga a marca"); `servicos-mao-de-obra-pcp.md` (invariante 8: a ordem de travas ganha o `salvar_cq`; o residual "`_salvar_cq_core` não pega a chave do CAD" some); `explosao-cad-loss.md` (Explosão de interno recebido: recusa; revenda/importado e "Reprocessar faltas" seguem); `auditoria.md` (a recusa não grava nada; o Desmarcar já fica com autor e hora pelo `fn_audit` de `controle_qualidade`).
- [ ] **Step 7: commit** (`test+docs(deploy-f): trava da Expedicao: suite antiga, corrida, Passo 0 e regras`).

### Task 3 [TELA]: etapa travada visível em Serviços, Etapas PL e Explosão + Manual

**Files:**
- Create: `src/lib/exp-trava.ts`, `tests/unit/exp-trava.test.ts`
- Modify: `src/lib/erro-mensagem.ts` (junto de `mensagemCamada`), `src/routes/_authenticated/pcp.servicos.$modeloId.tsx`, `src/routes/_authenticated/pcp.etapas.tsx` (e o componente da edição rápida que ele usa), `src/components/producao/explosao/ExplosaoDetail.tsx`, `src/lib/manual/conteudo/pcp-expedicao.ts`, `src/lib/manual/conteudo/entrada-saida.ts`, `docs/regras/servicos-mao-de-obra-pcp.md`, `docs/regras/explosao-cad-loss.md` (parágrafo da tela)

**Interfaces (Consumes):** erro `P0001` com prefixo `exp_recebimento_confirmado:`; lista de colunas travadas da Tarefa 1.
**Produces (`src/lib/exp-trava.ts`, puro):**

```ts
export const PREFIXO_EXP_TRAVA = "exp_recebimento_confirmado:";
export const TEXTO_EXP_TRAVA = "O recebimento deste produto já foi confirmado na Expedição. Para mudar, desmarque antes a confirmação na Expedição.";
export const COLUNAS_TRAVADAS = ["cad_id","categoria_terceirizado_id","ativo","detalhado","quantidade_enviada","quantidade_recebida","quantidade_defeito","data_enviado","data_prevista","data_entregue","grade_detalhe"] as const;
/** status = controle_qualidade.status lido do servidor; undefined = ainda não lido ou leitura com erro => NÃO trava (o servidor recusa). */
export function expedicaoTrava(p: { origem: string | null | undefined; statusCq: string | null | undefined }): boolean;
export function blocoTravado(p: { trava: boolean; etapa: string | null | undefined; ativo: boolean }): boolean; // etapa !== "pos_costura"
export function linkFichaExpedicao(modeloId: string): { to: "/expedicao/cq/$modeloId"; params: { modeloId: string } };
```

- [ ] **Step 1: testes que falham** em `tests/unit/exp-trava.test.ts`: `expedicaoTrava` (interno + confirmado = true; revenda, importado, pendente, `undefined` = false; origem nula = interno); `blocoTravado` (até costura e categoria sem etapa = true; pós = false; trava desligada = false); `mensagemErro` devolve `TEXTO_EXP_TRAVA` para `{ code: "P0001", message: "exp_recebimento_confirmado: …" }`; **`roundtrip_colunas_travadas`**: para linhas-fixture com NULL em cada coluna travada, `blocoParaPayload(blocoDeLinha(r))` devolve, em cada uma de `COLUNAS_TRAVADAS`, valor igual ao da linha depois da normalização do gatilho (NULL ≡ 0 nas quantidades, NULL ≡ `{}` na grade, NULL ≡ false em `detalhado`), e o mesmo para `montarPayloadEdicaoRapida` nos blocos que não são o editado; anti-drift: `COLUNAS_TRAVADAS` é igual à lista lida do texto da migration `999930`.
- [ ] **Step 2: rodar e ver falhar** (`npx vitest run tests/unit/exp-trava.test.ts`).
- [ ] **Step 3: `exp-trava.ts` + `erro-mensagem.ts`** → verde.
- [ ] **Step 4: Serviços.** Ler `controle_qualidade.status` por `useQuery` com queryKey própria da tela (a leitura de `lerStatusCq` já existe; erro de leitura = sem trava na tela). Com `expedicaoTrava`: aviso âmbar no topo com `TEXTO_EXP_TRAVA` e botão "Abrir na Expedição" (`linkFichaExpedicao`); na aba Pré: desligados SÓ os controles das `COLUNAS_TRAVADAS` (categoria, as 3 quantidades, as 3 datas, "detalhado" e a grade por tamanho) e os botões de adicionar, remover e desativar serviço; os campos LIVRES do bloco pré (preço, desconto, multa, parcelas, fornecedor/colaborador/representante, notas fiscais, observação, peça de foto) seguem editáveis pelo "Editar" de sempre; no Salvar, bloco travado vai com os valores LIDOS do servidor nas colunas travadas (não recalcula a soma da grade); "Voltar uma etapa (volta pra Explosão)" desligado com o texto como motivo; a aba Pós segue editável e o Salvar segue ligado. Recusa do servidor (corrida) cai no toast traduzido. Quem só lê não muda.
- [ ] **Step 5: Etapas PL.** Na edição rápida, card cujo bloco é `blocoTravado`: campo `data_enviado` desligado, com `TEXTO_EXP_TRAVA` e o atalho; bloco pós segue. O status vem da consulta dos cards se ela já traz o CQ; senão, UMA consulta a `controle_qualidade` por `cad_id in (…)` dos cards carregados (SELECT já liberado), nunca uma por card e sem mudar RPC; erro nessa leitura = sem trava na tela.
- [ ] **Step 6: Explosão.** `ExplosaoDetail` já lê `controle_qualidade` em `situacaoProduto`: com interno + Pré confirmado, aviso com `TEXTO_EXP_TRAVA` + atalho, lápis, Salvar e Enviar/Reenviar para PCP desligados; revenda/importado como hoje.
- [ ] **Step 7: Manual.** PCP › Serviços, Etapas PL e Explosão: "Depois que o recebimento é confirmado na Expedição, os serviços até a costura e a Explosão do produto ficam travados. Para mudar, desmarque a confirmação na Expedição; depois de mudar, confirme de novo." Expedição: "Desmarcar confirmação" é o que libera. Tirar/ajustar a frase antiga de que mexer no serviço com o recebimento confirmado muda a Grade Real.
- [ ] **Step 8: conferir no navegador da cópia local (porta 5199, nunca 5190/5173):** produto interno confirmado → as 3 telas travadas; "Abrir na Expedição" abre a ficha do produto que está FORA da lista (o caso `pre_nao_finalizado` da cópia) e o "Desmarcar confirmação" funciona; depois dele as 3 telas editam. Se a ficha não abrir para esse produto: PARE e avise quem coordena (não mexa no filtro da lista).
- [ ] **Step 9:** `npm run build`, `npx tsc --noEmit 2>&1 | grep TS2304` (vazio), testes de `tests/unit` que citem `servicos-payload`, `erro-mensagem` e os anti-drift de UI; **commit** (`feat(deploy-f): Servicos, Etapas PL e Explosao mostram a etapa travada pelo recebimento confirmado`).

---

## Pontos abertos para quem coordena (não seguram as tarefas)

1. O Salvar do **card do Planejamento** ainda muda a grade planejada e os materiais do CAD de produto recebido (só a Grade Real é preservada). Não foi travado porque barraria todo Salvar do card.
2. **PCP › Oficina** (`producao_oficina`, escrita direta) ficou fora.
3. Fornecedor/colaborador e preço do serviço até a costura ficaram LIVRES (financeiro). Se o dono quiser travar "quem fez", é 1 linha na lista de colunas.
4. P-192 A (decisão antiga do dono) e o Salvar da Explosão enviada com a Expedição confirmada deixam de valer para interno.
5. Outros escritores do CAD que NÃO foram travados: "Enviar à Explosão" de novo (`_enviar_modelo_para_cad_core`; em CAD já cortado não muda os "a separar", e não cria serviço com o recebimento confirmado) e o Plan. Tecido (`_e1_card_gravar_do_plano`; renumerar/tirar cor já é recusado em CAD cortado ou com contagem na Expedição). Mesma família do ponto 1.
6. Residual aceito: Salvar da Explosão × 1º Confirmar ao mesmo tempo não se enfileiram (a Explosão não pega a chave do CAD); quem chegar depois do Confirmar gravado é recusado, quem cruzar no mesmo instante pode passar.
7. Trocar a ETAPA de um tipo de serviço no cadastro (até costura → pós) destrava os blocos desse tipo (mesma exceção já registrada para o CQ do PCP).
8. O servidor não confere "pré finalizado" ao Confirmar: uma ficha da Expedição aberta antes de o serviço ser desfeito ainda consegue confirmar e criar um caso novo como a Elara. Fechar isso é 1 conferência no `_salvar_cq_core` (função grande, fora deste plano).
9. Se a ficha da Expedição NÃO abrir para produto fora da lista (Tarefa 3, Step 8), os casos já existentes ficam sem saída pela tela: aí a decisão "a lista não muda" volta ao dono.
