# Salvar a Explosão depois de enviada refaz a baixa — Plano de construção (Deploy B)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** num produto já enviado, salvar a Explosão com mudança de metragem, "a separar" ou "a enviar" pede UMA confirmação "isto muda a baixa de estoque", refaz a baixa de tecido e deixa um registro com quem, quando, antes e depois; sem mudança de quantidade, salva como hoje.

**Architecture:** o banco é quem decide. `salvar_explosao` fotografa antes e depois; em produto enviado, mudança de estoque com `_enviar = false` é recusada, e com `_enviar = true` (que já significa "confirmo a baixa") grava, exige a conferência do 64º e chama a função de baixa de hoje, sem alterá-la. Nenhuma assinatura muda. As 3 funções estreitas antigas passam a recusar em produto enviado. Um detector único compara metragem gravada com baixa + falta e alimenta o aviso "Baixa diferente da metragem". A tela só antecipa a pergunta.

**Tech Stack:** PostgreSQL 17 (cópia local 54422), Supabase, TypeScript/React, Vitest (unit + integração em `withTx`, com 2 conexões nos testes de corrida), gerador de migration fora do git, kit de deploy em bash.

**Spec:** `docs/superpowers/specs/2026-12-18-baixa-salvar-explosao-enviada-design.md`. Plano irmão: `docs/superpowers/plans/2026-12-18-auditoria-global.md` (fornece `_audit_acao`).

## Decisões do dono (18/dez) — não se reabrem
1. Salvar depois de enviada refaz a baixa de tecido sozinha, com UMA confirmação que vale para tecido, aviamento e insumo, e cada mudança vai para a Auditoria.
2. Produto que já passou do corte pode ter a baixa alterada: "sim, com um aviso em destaque e o registro de quem mudou."
3. Mudar a baixa de estoque é ação crítica: se o registro falhar, a baixa não muda.
4. Do 64º: vazio bloqueia o envio, 0 é valor válido, o estoque baixa só o informado; peça teste sem loss.

## Global Constraints
- **Banco: só a cópia local** `postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Nunca `/tmp/dburl.txt`, `~/.sistrama`, produção. Testes em `withTx`; o executor não aplica migration de vez; nunca `\i` de migration em txn de teste (gancho `BXE_TXN=1`, no molde do `LOSSG_TXN`).
- **Migration única desta frente: `20261231700000`** (a faixa `600000`–`690000` é da Auditoria; a última do 64º é `510000`). `_down` em `supabase/rollback/`, guarda md5 ANTES/DEPOIS, pós-condição (md5, ACL, 1 assinatura por nome), RAISE só ASCII, `lock_timeout 1500ms`. Só catálogo: qualquer hora.
- **md5 ANTES — RELER DEPOIS DO 64º.** As 5 funções que esta frente troca são trocadas antes pela `420000` do loss: `salvar_explosao` (hoje `c64e79a7…`), `baixar_estoque_tecido_corte` (`599d3e6f…`), e possivelmente as 3 estreitas `salvar_explosao_metragem` (`c113acb7…`), `_aviamento_separar` (`0cbf2716…`), `_etiqueta_enviar` (`cbe72977…`). **Ponto exato da releitura: Task 0, Step 1**, depois de o coordenador aplicar `400000`–`510000` na cópia; e de novo no Passo 0 de produção. O gerador lê o texto vivo e PARA se não for o esperado; nenhum md5 é escrito à mão.
- **Não mudam (pinadas):** `_baixar_estoque_tecido_corte_core` (`2a6f0ef2…`), `_reverter_corte_tecido_core`, `_completar_deficit_corte_variante`, `_explosao_exige_conferencia` (64º), os 3 cores de estoque, `fn_estoque_mov_log`, `_salvar_cad_completo_core`.
- **Vazio ≠ 0** em todo o caminho (regra do 64º): nunca `?? 0`/`COALESCE(…, 0)` na comparação de antes e depois.
- Vitest: `DATABASE_URL` local, caminho LITERAL, integração um arquivo por vez com `--no-file-parallelism`. Antes de cada commit: `npm run build` e `npx tsc --noEmit`.
- Git: worktree `deploy-b`; `git add <arquivo>` + `git commit --only`; nunca `git add -A` nem `git stash`; não tocar 5173/5190.
- **Base de código:** as Tasks 1–3 precisam do código do loss na branch (libs de conferência e a `420000` em disco). "64º no ar" só é exigido para o deploy; para construir basta o 64º **fechado nas branches dele e aplicado na cópia**.
- Revisão: banco pelo Opus; tela pelo Sonnet; final pelo Opus.

## Decisões do plano (com evidência)

**D1. `_enviar = true` é a confirmação.** O site só chama `salvar_explosao` (2 pontos: `ExplosaoDetail.tsx:892` e `:945`). Em produto enviado: sem mudança de estoque → `_enviar = false`, como hoje; com mudança → a tela confirma e manda `_enviar = true`. O banco recusa `_enviar = false` que mudaria estoque (`P0001 explosao_muda_baixa: recarregue a pagina`).

**D2. Com `_enviar = true` a baixa de tecido é sempre refeita**, como o Reenviar de hoje. O banco não distingue Salvar confirmado de Reenviar e não precisa.

**D3. "Mudou" = gravado antes × gravado depois, no mesmo Salvar**, por: metragem enviada de cada cor (`cad_tecido_variantes`), "a separar" por grupo aviamento × variante, "a enviar" por linha de insumo e por tamanho. Folhas não contam. A comparação é do banco; a tela usa a mesma regra pura só para abrir a janela (fixture compartilhada).

**D4. Ordem das travas.** O texto novo pega `pg_advisory_xact_lock(hashtext('corte_tenant:'||tenant))` ANTES de `_explosao_check_rev` quando o produto está enviado ou `_enviar = true`. Hoje é o contrário do `_reverter_corte_tecido_core` (corte da loja → produto) e as duas ordens se cruzam. A trava é reentrante: o core que a pede de novo não trava. Em produto enviado, `_rev_base` nulo é recusado (`explosao_rev_obrigatoria`).

**D5. Vazio depois de enviado.** O caminho `_enviar = true` já chama `_explosao_exige_conferencia` (64º): número → vazio é recusado com a lista das linhas. Linha que já era vazia não impede Salvar sem mudança de estoque. **Total zero fica como hoje, só na tela:** a janela não confirma quando tecido, aviamento e insumo estão todos zerados e o produto não é revenda (`nadaASeparar`, `ExplosaoDetail.tsx:793`); revenda e produto só com aviamento/insumo têm tecido zero de propósito, então o banco NÃO ganha recusa de total zero.

**D6. Registro.** Só em produto JÁ enviado, uma chamada `_audit_acao(verbo, 'Explosão', 'cad', modelo_id, tenant, descrição, dados, _critica => true)`: verbo `alterou_baixa` (mudou) ou `refez_baixa` (nada mudou). O 1º envio não ganha chamada: o verbo "Enviou para PCP" já sai da regra de `cad.enviado_corte` e o diff do 64º continua. `dados` no formato PLANO que a tela atual e o histórico do produto já abrem (`{rótulo: {de, para}}`): `"<tecido> · <cor> — enviada (m)"`, `"… — baixada (m)"`, `"… — falta (m)"`, `"<aviamento> · <variante> — a separar"`, `"<insumo> · <cor> — a enviar"`, mais `"Situação do produto": {de: null, para: "serviço lançado, CQ confirmado"}`. Em produto enviado substitui o "Editou Explosão" do 64º (um registro, não dois). Crítica: falhou o registro, a transação inteira volta.

**D7. Detector único** `_explosao_baixa_divergencia(_cad_id) RETURNS jsonb` (por cor: enviada, baixada, falta, diferença) e a RPC de leitura `explosao_baixa_divergencias()` (lista da loja; portão de módulo e de ver a página). Pega qualquer porta: Sheet do produto, correção da grade E1 e o passado. Nada é corrigido sozinho.

**D8. As 3 estreitas recusam em produto enviado** (`explosao_use_salvar`); em produto não enviado ficam iguais. `baixar_estoque_tecido_corte` ganha o mesmo registro da D6.

**D9. Fora deste plano** (como no desenho): fazer o Sheet preservar a metragem enviada, salvo se a Task 0 provar que ele a altera na prática — aí entra como Task 1B (+2 h, redefine `_salvar_cad_completo_core` depois da `430000`).

## Review Focus (cada caso ganha teste na tarefa dona)
1. **[RF-1] Sem mudança = nada:** Salvar igual em produto enviado → nenhuma linha nova em `estoque_tecido_baixas`, nenhum registro, mesmos ids no livro. → T1.
2. **[RF-2] Porta fechada:** `_enviar = false` com mudança de metragem, de aviamento ou de insumo em produto enviado → recusa e nada grava; as 3 estreitas idem. → T1.
3. **[RF-3] Falta:** aumentar além do saldo → baixa o que há, falta anotada; diminuir → falta recalculada; falta já completada pelo sistema não dobra. → T1.
4. **[RF-4] Vazio × 0:** apagar número → recusa com as linhas; digitar 0 → aceita e baixa 0; linha já vazia + Salvar sem mudança → passa. → T1, T2.
5. **[RF-5] Duas pessoas:** dois Salvar com a mesma versão → o segundo recebe P0409 e nada grava; Salvar confirmado × Reverter o corte em 2 conexões → sem travamento cruzado, um espera o outro. → T1.
6. **[RF-6] Peça teste intacta:** linhas `peca_teste` do mesmo tecido não mudam com o refazer. → T1.
7. **[RF-7] Registro obrigatório:** erro forçado no registro → a baixa não muda. → T1.
8. **[RF-8] Passou do corte:** com serviço lançado, CQ confirmado ou produto lançado → passa, a janela mostra o aviso em destaque e o registro guarda a situação. → T1, T3.
9. **[RF-9] Aba velha:** payload sem `fmt` (site antigo) com mudança em produto enviado → recusa legível; Reenviar antigo → funciona e registra. → T1.
10. **[RF-10] Quem pode / módulo:** sem editar a página → 42501; loja sem Entrada e Saída → 42501, como hoje. → T1.

---

### Task 0: releitura e medidas (1 h 30; Sonnet; revisão Opus) — Steps 2–4 podem começar JÁ; o Step 1 espera o 64º na cópia
**Files:** nenhum no git; `.superpowers/sdd/2026-12-18-deploy-b/t0-baixa.md`.
- [ ] **Step 1 (pós-64º):** com `400000`–`510000` aplicadas na cópia, gravar o md5 e o texto vivo das 5 funções e confirmar onde a `420000` chama `_audit_evento_secao('Explosão', …)` e `_explosao_exige_conferencia` (são os pontos da troca exata).
- [ ] **Step 2:** portas: `grep` em `tests/`, `scripts/` e `src/` pelas 3 estreitas e por `baixar_estoque_tecido_corte` (o site não chama; confirmar o resto).
- [ ] **Step 3:** o Sheet do produto altera a metragem enviada? Ler `montarCadPayload` e provar em `withTx` (salvar o Sheet de um produto enviado sem tocar no CAD e comparar `metragem_enviada`). Resultado decide a D9. Idem `_e1_correcao_card` em produto cortado.
- [ ] **Step 4:** medida da divergência na cópia (hoje 2 de 20 produtos, 384,5 m) com a consulta do desenho; guardar a consulta para o Passo 0.
- **Pronto quando** o relatório traz os 5 md5, os pontos de troca, o veredito da D9 e a consulta do Passo 0.

### Task 1: migration `700000` — banco (5 h; Sonnet; revisão Opus) — depende da Task 0 Step 1 e da Task 2 do plano da Auditoria (`_audit_acao`)
**Files:** Create `supabase/migrations/20261231700000_explosao_baixa_ao_salvar.sql`, `supabase/rollback/…_down.sql`; `tests/fixtures/explosao-baixa-casos.ts`; `tests/integration/bxe-helpers.ts`, `bxe-salvar.test.ts`, `bxe-corrida.test.ts`, `bxe-detector.test.ts`.
**Interfaces:**
- Recusas (P0001, ASCII): `explosao_muda_baixa`, `explosao_rev_obrigatoria`, `explosao_use_salvar`; as do 64º seguem (`explosao_sem_conferencia`, `explosao_versao_antiga`).
- `salvar_explosao` devolve o mesmo JSON de hoje mais `baixa: {refeita: bool, mudou: bool}`.
- `_explosao_baixa_divergencia(_cad_id uuid) RETURNS jsonb` (REVOKE dos 3) e `explosao_baixa_divergencias() RETURNS jsonb` (`[{cad_id, modelo_id, cores:[{variante, enviada, baixada, falta, diferenca}]}]`).
- [ ] **Step 1: fixture** `explosao-baixa-casos.ts`: pares antes/depois com o veredito "muda estoque?" (metragem, a separar, a enviar, por tamanho, vazio × 0, só folhas, nada).
- [ ] **Step 2: testes que falham** para RF-1 a RF-10 (os de corrida com 2 conexões, no molde de `urgb-r4-servicos-da-mo`), mais: revenda com tecido zero salva e reenvia; o histórico do produto mostra o registro novo. Podem ser escritos antes do 64º no ar, desde que a branch esteja rebaseada sobre o loss (a `420000` já está em disco em `../loss-geral`) e o gancho a aplique na txn.
- [ ] **Step 3:** rodar → falham.
- [ ] **Step 4: migration** pelo gerador (troca exata sobre o texto vivo): `salvar_explosao` (D1–D6), as 3 estreitas (D8), `baixar_estoque_tecido_corte` (D4 e D6), funções novas da D7. Guarda: `610000`/`620000` da Auditoria vivas (`bxe_dep_auditoria`) e `420000` do loss viva (`bxe_dep_loss`). `_down` devolve os 5 textos ANTES e deixa as funções novas inertes.
- [ ] **Step 5:** verde + suíte do loss (`loss-geral.test.ts`, conferência) + `urg-a3-extrato-reconcilia` e `urg-a3-mov-log` (o extrato continua fechando com o físico).
- [ ] **Step 6:** `feat(banco): salvar a Explosao enviada refaz a baixa, com confirmacao e registro (700000)`.

### Task 2: libs do site (1 h 30; Sonnet; revisão Sonnet) — pode começar quando o código do loss estiver na branch; não espera a Task 1
**Files:** Create `src/lib/explosao-baixa.ts`; Modify `src/lib/erro-mensagem.ts`, `src/lib/audit-legivel.ts`, `src/lib/explosao.ts` (situação "baixa diferente"); Test `tests/unit/explosao-baixa.test.ts`.
- [ ] **Step 1: testes que falham:** `mudancaDeEstoque(base, rascunho)` devolve os 3 blocos e bate com a fixture da Task 1 (anti-drift TS ⇄ SQL); `resumoConfirmacao` monta as linhas "de X para Y" com vazio escrito "vazio"; `avisosDaSituacao({servico, cqPre, cqPos, lancado})`; tradução das 3 recusas novas; rótulos do registro.
- [ ] **Step 2:** implementar (puro, sem default numérico para vazio). **Step 3:** verde, tsc. **Step 4:** `feat(explosao): regra pura do que muda a baixa e mensagens`.

### Task 3: tela da Explosão (3 h 30; Sonnet; revisão Sonnet) — depende da Task 2 e das interfaces da Task 1
**Files:** Modify `src/components/producao/explosao/ExplosaoDetail.tsx` (botões e janela, linhas ~880–960 e ~1019–1380), a lista da Explosão (chip), `src/lib/realtime-invalidation-map.ts` se a lista nova precisar; Test `tests/unit/explosao-baixa-tela.test.tsx`, ajuste de `camada-c4-explosao-f6a.test.ts`.
- [ ] **Step 1: testes de render que falham:** produto enviado: o botão vira "Salvar"; sem mudança de estoque chama `_enviar: false` sem janela; com mudança abre a janela "Isto muda a baixa de estoque" com só os blocos que mudaram e chama `_enviar: true`; aviso em destaque quando há serviço lançado, CQ confirmado ou produto lançado (RF-8); linha vazia marcada "falta conferir" e a janela não confirma; total zero como hoje (regra `nadaASeparar` intocada; revenda passa); depois de salvar mostra a falta, se houver; chip e faixa "Baixa diferente da metragem" com o botão Reenviar; produto não enviado: tudo igual a hoje.
- [ ] **Step 2:** implementar (a janela é a do Reenviar ampliada; nada de janela nova). **Step 3:** verde, build, tsc. **Step 4:** `feat(explosao): salvar depois de enviado confirma e refaz a baixa`.

### Task 4: Manual e fecho (2 h; Sonnet; revisão final Opus) — depende das Tasks 1–3
**Files:** Modify páginas da Explosão, do Estoque e da Auditoria no Manual, `CLAUDE.md`; Create `savepoints/<data>-deploy-b-baixa/kit/` (pins, passo0.sql, ida.sh, volta.sh, roteiro).
- [ ] **Step 1: Passo 0** (só leitura): md5 vivos das 5 funções = os da Task 0; `420000`, `610000` e `620000` aplicadas; **lista dos produtos enviados com baixa diferente da metragem**, por loja (vai ao dono; nada é corrigido); produtos enviados com linha vazia de aviamento/insumo.
- [ ] **Step 2:** ensaio de ida e volta na cópia por transação revertida. **Step 3:** Manual (o que muda ao salvar depois de enviado; vazio × 0; o aviso de divergência; de onde vem cada baixa). **Step 4:** `CLAUDE.md` (invariante 7 e o parágrafo da Explosão). **Step 5:** revisão Opus da frente.

## Ordem de ida e de volta
**Ida (banco antes do site):** 64º no ar e conferido → migrations da Auditoria até `620000` → `700000` → site. Entre o banco e o site, o único comportamento que muda é: aba velha salvando mudança de quantidade em produto enviado recebe "recarregue a página" e nada grava. Site novo nunca sobre banco velho.
**Volta (inversa):** site antigo → `700000_down` → só então os `_down` da Auditoria. Baixas refeitas e registros ficam (são a verdade do estoque).

## Ordem de execução e tempo

| Task | O quê | Depende de | Pode começar antes do 64º | Constrói | Revisa | Tempo |
|---|---|---|---|---|---|---|
| 0 | releitura e medidas | 64º na cópia (só o Step 1) | Steps 2–4 sim | Sonnet | Opus | 1 h 30 |
| 1 | `700000` banco | 0 (Step 1); Auditoria Task 2 | testes sim; migration **não** | Sonnet | Opus | 5 h |
| 2 | libs do site | código do loss na branch | sim, com o loss fechado | Sonnet | Sonnet | 1 h 30 |
| 3 | tela | 2; interfaces da 1 | sim, com o loss fechado | Sonnet | Sonnet | 3 h 30 |
| 4 | Manual e fecho | 1, 2, 3 | não | Sonnet | Opus | 2 h |

Total: cerca de 13 h 30 de agente, mais ~2 h 30 de revisão. **Em paralelo:** Task 0 (Steps 2–4), Task 2 e os testes da Task 1 juntos; depois a migration da Task 1 e a Task 3 juntas; por fim a 4. Cabe em 7 a 8 h de relógio. **O que espera o 64º:** só o Step 1 da Task 0, o Step 4 da Task 1 e a Task 4.

## Riscos
- `salvar_explosao` é redefinida duas vezes seguidas (64º e este deploy); o gerador para se o texto vivo não for o esperado, e a Task 0 fixa os pontos de troca.
- Refazer do zero pode trocar o lote de OC de onde o tecido saiu quando o estoque mudou desde o envio (já é assim no Reenviar); o registro guarda antes e depois.
- Registro obrigatório: defeito na auditoria impede mudar a baixa. Rede: RF-7 e o freio `620000_down` da Auditoria.
- O aviso de divergência aparece em produtos antigos no primeiro dia; o roteiro e o Manual explicam, e a lista do Passo 0 vai ao dono antes.
- Se a Task 0 mostrar que o Sheet altera a metragem enviada, entra a Task 1B (+2 h) e uma segunda redefinição de `_salvar_cad_completo_core`.
- Dependência dupla (64º e Auditoria): atraso em qualquer uma segura a migration, não as Tasks 2 e 3.

## Perguntas ao dono
Nenhuma em aberto. Um aviso, sem decisão a tomar: no dia do deploy você recebe a lista dos produtos já enviados em que a metragem não bate com a baixa; eles ganham o aviso na tela e só mudam quando alguém reenviar.
