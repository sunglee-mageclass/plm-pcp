# Grade do Plan. Tecido × card (E1), campo Entrada, kit do Deploy A

> Leia ao mexer em: sobra confirmada, derivação plano→card, proporção, replicar, travas da E1.

- **Deploy A (EM CONSTRUÇÃO — NÃO está no ar; depois do 61º): grade (E1) + campo Entrada + Integração pai por cor.** Parte "pai por cor": 3 migrations
  `20261231300000`/`310000`/`320000` (schema + helper, retrato `v=6` com linha `pai` + `integracao_marcar`/exemplo, leitura
  `_integracao_ler`/`gerar_json_ler`/`listar`) e site (`cor_chave`, `pagina.produtos`, `traduzirAviamentos`, Manual da API); a API v1 muda de formato
  no mesmo endereço e a chave existente continua valendo — **MUDA o contrato da API → avisar o ERP**. Passo 0 = 0 integrável/integrado e
  `integracao_linhas` vazia (PARE se não); volta LIFO `320000` → `310000` → `300000`. Detalhe e md5 na invariante 14 › "Release PC — pai por cor".
  **Ondas de correção pós-Debugger (16/dez; relatório `.superpowers/sdd/2026-12-16-e1-sobra-delta/debugger-fix-report.md`) — só site/teste, exceto a O-1:** (C-009/C-015)
  **proporção mudada com o "Cálculo automático" desligado e cor com sobra CONFIRMADA** leva o BOM junto (`proporcaoMudouComMarca`, `ficha-calc.ts` →
  `gravaPelaProporcao` no `capturar`) e o `_e1_grade_gravar` recusa com `grade_nao_fecha` (cor + os dois números); **a guarda no SERVIDOR para
  `modelos.proporcoes` gravado SOZINHO é a migration `20261231340000_e1_proporcao_marca`** (re-revisão I-1; parágrafo abaixo); (C-032) o **Voltar das
  5 OCs** passa pelo guarda de alterações não salvas (`OcVoltarButton`, ver "UI de edição"); (O-6) **a vaga reservada numa FAMÍLIA vira card na mesma família**
  (`slotParaCriarCard` manda o `mix_id`; o servidor só herda se vier no payload — pré-existente ao Deploy A, o 61º já era assim, NÃO regressão); (Manual da API) FAQ
  "produto sem cor nem tamanho" só vale quando a loja não usa cor/tamanho/SKU nos Campos da API; ("No queryFn was passed") o comparativo da grade lê o `rev` do
  cache sem observer (`useRevDoCache`; ruído de console do build de DEV, pré-existente da F5-2); (Ruling 98) `e1-criar-card-travas` semeia dentro do `try` e varre no `afterAll`.
  **Correção pós-Debugger O-1 (16/dez):** **migration `20261231330000_e1_replicar_vaga_com_dados`** (1 `CREATE OR REPLACE`
  de `_replicar_cards_plan_tecido_core`, md5 `6fd60697` → `bda14949`; só catálogo, qualquer hora): o Replicar NÃO reaproveita mais a vaga SEM card que tem dados
  da pessoa (material do plano, vínculo de OC, nome, preço, categoria, proporção, custo, referências, família, "Tamanho em" ou reprovada) — vai à próxima vazia
  e, sem nenhuma, a uma vaga NOVA (o "sem vaga livre" de sempre; o plano da vaga e a confirmação da sobra deixam de ser apagados em silêncio). **Ida: DEPOIS da
  `320000` (… 300000 → 310000 → 320000 → 330000 → SITE); volta LIFO: `330000_down` ANTES do `320000_down`.** O `20261231176000_e1_sobra_gravar_down` RECUSA
  (guarda md5: só aceita 8d000c08/6fd60697) com a 330000 viva — desfazer esta antes; os inversos mais antigos do replicar (`140000`, `20261229130000`, `20261018100000`,
  `20261014100000`, `20261005100000`) já recusavam com a 176000 viva. Harness: `E1_MIGS["330000"]` (o padrão `aplicaE1` e o `E1_TRAVA_TXN` NÃO a aplicam; `voltaE1SePreciso`
  a desfaz primeiro) e `md5E1Sucessor` aceita o texto novo nos pinos antigos do replicar; **gancho `E1_REPLICAR_TXN=1`** (`db.ts`, `aplicaE1Replicar`) ensaia a suíte no estado "depois"
  da 330000 (o caso "12º objeto" do `tamanho-em-cards` confere os dois estados). Teste: `tests/integration/e1-replicar-vaga-com-dados.test.ts`.
  **Guarda da proporção × marca da sobra no SERVIDOR (re-revisão I-1, 17/dez):** **migration `20261231340000_e1_proporcao_marca`** (+ `_down` FREIO e `_down_drop`
  separado). A confirmação da sobra vale só para aquele (total, proporção) (spec E1 §13.2), mas a trava (180000) só dispara em `modelo_grades`: mudar `modelos.proporcoes`
  SOZINHO (PostgREST, aba velha no dia do deploy, `salvar_card_planejamento` só com o cabeçalho, `_salvar_cad_completo_core` com `_grades` vazio) deixava a cor com uma marca
  que só valia para a proporção de antes. Cria `fn_e1_proporcao_marca()` (DEFINER, `search_path=public`, REVOKE de PUBLIC/anon/authenticated, EXECUTE só `service_role`) e o
  **CONSTRAINT TRIGGER ADIADO** `trg_e1_proporcao_marca` (`AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED`, `WHEN OLD.proporcoes IS DISTINCT FROM NEW.proporcoes`).
  **No COMMIT** relê a linha viva e recusa (`P0001`, ASCII, `grade_nao_fecha: v<n> total <t> soma <s>` — o texto que a tela NOVA traduz; a aba velha mostra o texto cru até recarregar, como na trava 180000) SÓ quando uma cor do card interno tem
  marca (`sobra_confirmada_em`), total ≠ soma e `_e1_sobra_aceita` já não aceita a forma com a proporção final; **não apaga a marca** (recusa a transação). Passa: proporção equivalente
  (2-4-6-6 de 1-2-3-3), cor sem marca, marca com total = soma, card não interno, INSERT. ⚠️ **ADIADO de propósito:** o Salvar do Sheet grava o cabeçalho ANTES do BOM e o
  `_e1_grade_gravar` grava a proporção ANTES das linhas — um gatilho imediato recusaria um Salvar correto (teste "contra-prova do ADIADO"). `tamanho_tipo` fora do `OF`
  (`_e1_sobra_aceita` não depende dele). **Gravar a proporção como `{}`/NULL num card com sobra confirmada passa a ser recusado** (sem proporção a marca não vale). Guarda da ida (idempotente):
  md5 completo de `_e1_sobra_aceita` `c8f766f8`, `_e1_tamanhos_loja` `632c4ecc`, `fn_modelo_grade_fecha` `8397351a` + o gatilho `trg_aac_grade_fecha` LIGADO (exige a trava viva;
  `e1prop_dep`), a função própria ausente|NEUTRA|DEPOIS e o gatilho próprio na definição esperada (`e1prop_fn`/`e1prop_trg`) e, sob `LOCK TABLE modelos`, a contagem de marcas que JÁ não valem
  (`proporcao_marca_pendente: N linhas`, esperado 0). md5 da função: DEPOIS `a7cce61d`, NEUTRA `33c9ade7`. **HORÁRIO CALMO** (não herda o "qualquer hora" da 330000): `CREATE CONSTRAINT TRIGGER` toma
  **ShareRowExclusive em `modelos`** (bloqueia escrita por ms; `lock_timeout 1500ms`, 55P03/40P01 = nada mudou, rodar de novo); NÃO toca auth/storage/realtime (só o DROP TRIGGER toca).
  **Ida: DEPOIS da `330000` (… 320000 → 330000 → 340000 → SITE); volta LIFO: `340000_down` (FREIO: só neutraliza a função, o gatilho FICA, sem trava) ANTES do `330000_down`**; `340000_down_drop`
  (DROP TRIGGER + FUNCTION, horário calmo) opcional, DEPOIS de todos os `_down` e ANTES do `180000_down_drop`. **Com ela viva RECUSA** o `20261231175000_e1_sobra_regra_down`
  (`e1b7_down: ainda usam as funcoes da 175000: …fn_e1_proporcao_marca`) — desfazer a 340000 antes; o `180000_down` não recusa, mas a LIFO manda desfazer a 340000 antes.
  Harness: `E1_MIGS["340000"]` (o padrão `aplicaE1` e o `E1_TRAVA_TXN` NÃO a aplicam; `voltaE1SePreciso` a desfaz primeiro), `E1_MD5["340000"]` e o gancho **`E1_PROPORCAO_TXN=1`**
  (`db.ts` → `aplicaE1Proporcao`: E1 até a trava + a 340000; a 330000 não é trazida). ⚠️ Nenhum `withTx` dá COMMIT: o gatilho adiado só dispara com `SET CONSTRAINTS trg_e1_proporcao_marca IMMEDIATE`
  (feito no MESMO savepoint da ação, e de volta a `DEFERRED`). Impacto cruzado: quem grava `modelos.proporcoes` — `_e1_grade_gravar`, `salvar_card_planejamento` (cabeçalho), `_salvar_cad_completo_core`
  (NULL vira `{}`) e UPDATE direto pela API — sai do COMMIT com a marca válida, sem marca ou recusado. Teste: `tests/integration/e1-proporcao-marca.test.ts`; kit: `savepoints/deploy-a-2026-12/kit/README.md`.
  **O Salvar do Plan. Tecido deriva o plano de TODO card da coleção e a aba não carimba autor falso (Debugger 2ª rodada, C-054/C-050/C-051, 17/dez):** (SERVIDOR) **migration
  `20261231350000_e1_plano_deriva_todos`** (+ `_down`; **2 `CREATE OR REPLACE`, só catálogo, QUALQUER hora** — nenhuma trava de tabela, medida por diferença de `pg_locks`; assinaturas/ACL/atributos iguais).
  O Salvar único apaga e reinsere TODAS as variantes do plano como a aba mandou e só derivava (card → plano, `_e1_plano_derivar`) os cards de `_cards` (os que a aba tocou): uma aba com a lista de cards VELHA
  mandava a cor de um card que não tocou com o pç de ANTES e o plano ficava ≠ card (prévia do pedido −67,2 m no caso do Debugger; a prévia/necessidade lê o PLANO), e `_e1_plano_marcas_aplicar` carimbava
  `grade_total_por` = quem salvou (autor FALSO: ele nunca tocou na vaga). Agora: (1) `_salvar_plan_tecido_cards_core` passa a lista de `_cards` (as chaves de `v_estado`: IDOR já feito) na chave RESERVADA `_cards` da
  FOTO das marcas (`_antes`; as chaves da foto são `slot|tipo|numero|cor`, nunca colidem) e, depois dos cards gravados, **deriva TODO card INTERNO desta coleção que tem vaga no plano** (mesma elegibilidade do
  `v_estado` menos o pertencer a `_cards`; ordem de id; o laço antigo `FOREACH v_validos` saiu) — o plano de TODO card volta a ser o do card (a R5 garante que vaga já igual não faz DML nem trava/bump); (2)
  `_e1_plano_marcas_aplicar`, na vaga COM card interno DESTA coleção cujo card NÃO está em `_cards`, devolve as 4 colunas (`sobra_confirmada_por/em`, `grade_total_por/em`) IGUAIS às da foto: não carimba autor, não
  limpa a marca, não recusa (vaga SEM card, vaga de card de `_cards` e vaga de card de outra coleção/não interno seguem a regra de sempre; **o Salvar VELHO `salvar_plan_tecido` NÃO manda a chave `_cards` e fica como era**
  — não deriva depois; sem sobrecarga nova: o `_down` da 176000, o harness e os pinos de md5 seguem por assinatura). **Ordem de travas: nenhuma nova** (`colecoes FOR UPDATE` já é a 1ª; a derivação só LÊ
  `modelos`/BOM e escreve a cópia do plano, nunca trava `modelos`). **Custo medido** (cópia, `RESORT 27` = 193 cards, rolled back): Salvar com a árvore em dia ~205 ms → ~275 ms (+~70 ms); 1ª passada da derivação
  em todos os cards 122 ms, 2ª (sem DML) 55 ms. **Efeito conhecido:** a vaga COM card que a aba NÃO tocou volta a ser o card — inclusive se o card ainda não tem linha em `modelo_grades` (plano vira 0/sem tamanhos;
  nenhum caso `total > 0 → 0` na cópia, medido); os avisos `distribuicao_refeita` da derivação agora podem ser de um card que a aba não tocou. md5: `_e1_plano_marcas_aplicar` `f236d2ac` → `defbeb06`,
  `_salvar_plan_tecido_cards_core` `87a4c6db` → `21f514d8` (ANTES = o DEPOIS da 176000). Guarda da ida (idempotente): as 2 funções no ANTES ou no DEPOIS (`deriva350_fn`) e as 2 dependências no md5 completo
  (`_e1_plano_derivar` `72688bd8`, `_salvar_plan_tecido_core` `36c7e23f`; `deriva350_dep`); pós-condição: md5, ACL/atributos, 1 assinatura por nome. **Ida: DEPOIS da `340000` (… 330000 → 340000 → 350000 → SITE);
  volta LIFO: `350000_down` (devolve o ANTES das 2; nenhum dado) ANTES do `340000_down`.** Com ela viva **RECUSA** o `20261231176000_e1_sobra_gravar_down` (`e1b8_down: … com texto inesperado`: pina o md5 das 2 funções)
  — desfazer a 350000 antes (a LIFO já manda). Dados que NÃO voltam sozinhos: os planos que a derivação já reescreveu seguem derivados. Harness: `E1_MIGS["350000"]` (sentinela `_e1_plano_marcas_aplicar`; o padrão
  `aplicaE1` e o `E1_TRAVA_TXN` NÃO a aplicam; `voltaE1SePreciso` a desfaz primeiro; `_salvar_plan_tecido_cards_core` segue "vivo" para a 160000 pela cadeia `md5E1Sucessor` 160000 → 176000 → 350000),
  `E1_MD5["350000"]` e o gancho **`E1_DERIVA_TXN=1`** (`db.ts` → `aplicaE1Deriva`: E1 até a 176000 + a 350000). Teste: `tests/integration/e1-plano-deriva-todos.test.ts` (RED→GREEN dos passos do
  Debugger, controles, ida/volta/LIFO/guardas/registro); `e1-sobra-gravar` (I1) aceita o plano = card sem linha de grade quando a 350000 está viva; kit: `savepoints/deploy-a-2026-12/kit/README.md`. (TELA, só site, sem migration)
  **C-050/C-051 — o aviso do Realtime do Plan. Tecido recarrega a lista de cards e a vaga do card criado por outra pessoa não é desligada:** o `onMudancaServidor` do `useColabRegistro` também relê
  `["plan-tecido-modelos", colecaoId]`, DEPOIS de a árvore chegar (a lição do N1 do eco); a lista de cards só decide "o card SAIU" (`limparSlotsOrfaos`, est #14) se foi lida DEPOIS da árvore salva
  (`dataUpdatedAt` das 2 queries: `listaDeCardsEmDia`, `idsDeCardsVivos`, `cardsForaDaLista` em `engine.ts`) — com a árvore mais nova que a lista todo `modelo_id` que a árvore liga fica LIGADO, a lista é relida
  1× por versão da árvore e, em dia, o card que de fato saiu da coleção segue virando vaga sem card com o selo âmbar; o retry do P0409 usa `refazerAteFresco` (`src/lib/plan-tecido/buscas-frescas.ts`: árvore +
  colecao + lista, as 3 lidas DEPOIS da chamada; leitura que falha = nada é mesclado com dado velho, cai no "salve de novo") e monta a árvore com a lista RECÉM-LIDA (`modelosReaisDe`, extraído do `useMemo` do
  Sheet para `src/lib/plan-tecido/modelos-reais.ts`). Testes: `tests/unit/plan-tecido-colab-lista-render.test.ts` (render real do Sheet) e `plan-tecido-lista-cards.test.ts`. ⚠️ **Aba SUJA (I-1 da re-revisão, 17/dez — consertado):** a carga com rascunho aberto PAUSAVA sempre que a fonte mudava (`fonteMudou`), e a lista de cards agora muda a cada gravação alheia que mexe/cria um card: do 2º aviso
  em diante a árvore nova NÃO era mesclada enquanto o `revRef` andava — o Salvar saía com o `_rev_base` em dia e o rascunho VELHO (a vaga ligada ao card criado pela outra pessoa ia com `modelo_id: null`, o C-051 inteiro, e a 2ª gravação
  alheia era desfeita calada). Agora a pausa vale só para a RE-SEMEADURA: gravação alheia nova (`salvoNovo`) é mesclada SEMPRE (`if (fonteMudou && !salvoNovo) return`); a vaga que EU mexi cujo card mudou vira conflito no aviso do topo. Teste de
  render RED→GREEN (aba suja + 2 gravações alheias seguidas). **Defesa de SERVIDOR "o Salvar preserva o `modelo_id` que a vaga tem no banco quando o card existe e o payload manda NULL": decisão = BACKLOG, não é portão da prévia**
  (desenho mínimo: migration 360000 só no `_salvar_plan_tecido_cards_core`, antes do core, reescrevendo o `_arvore` e devolvendo um aviso `vinculo_preservado`; só protegeria o vínculo vaga↔card, a API direta e o `salvar_plan_tecido` velho — que nenhum
  código do site chama; as demais gravações alheias de vaga sem card/preço/nome/categoria não). **"Substitutos" (O-1, pré-existente na E1; a 350000 só aumenta a frequência):** num card cuja cor SUBSTITUTA tem artigo com bloco próprio no card (9 cards
  na cópia), a tela põe a cor no bloco do ARTIGO (T2) e a derivação no bloco da VARIANTE (T1, o BOM): o 1º Salvar com a 350000 move a cor de bloco (nenhuma se perde) e todo Salvar seguinte refaz a troca (DML); a tela pode mostrar pç diferente da prévia do pedido para
  essas cores — backlog: casar a substituta pelo bloco da variante também na tela. **Eco do próprio Salvar:** a lista de cards agora é
  relida também a cada aviso do Realtime (inclusive o eco do próprio Salvar) — 1 leitura grande a mais por Salvar.
  **Kit CONJUNTO do Deploy A (17/dez; `savepoints/deploy-a-2026-12/kit/`, absorve o kit do pai-cor `savepoints/deploy-a-paicor-2026-12/kit/`, que fica como histórico):** `lib-kit.sh` (lê a URL SÓ de
  `~/.sistrama/producao-db-url`; molde do 61º), `passo0.sh`+`passo0.sql` (SÓ leitura, `BEGIN READ ONLY`: o md5 vivo de TODAS as funções das 16 migrations contra a CADEIA `ANTES → DEPOIS(1) → DEPOIS(2)` lida do texto dos
  cabeçalhos ACCEPTED-MD5 por `deriva-pins.pl`; objetos/gatilhos/índices/CHECK; dependências que a entrega não toca; ACL; contagens: linhas incoerentes, internas sem célula, **cards de custo fechado com linha incoerente**,
  blocos duplicados, integráveis/integrados = 0, `integracao_linhas` = 0, falta nova por loja, "substitutos" O-1, proporção × marca pendente; `git log` das migrations entre o 61º e o HEAD = exatamente as 16 — situação
  `PRE-IDA | MEIO | POS-IDA | NEUTRA | FREIO | INESPERADO | DECIDIR`), `backup.sh` (pg_dump do CONTAINER), `ida.sh` (um passo por vez, com SIM, cronometrado, 55P03/40P01 = repete o MESMO arquivo; retomável), `lista-correcao.sh` +
  `pendentes-180000.sql` (a lista da correção única e o que a 180000 recusaria), `volta.sh` (decide pelo md5 vivo, LIFO, `--freio`, `--desfazer-correcao`, `--drop`), `pins.txt`+`repin.sh`, `portao-site.sh` (build em cópia
  separada, Worker < 2900 KiB; medido 2420 KiB), `README.md` (roteiro para o painel). **Ordem ÚNICA da ida:** `130000 → 140000 → 150000 → 160000 → 170000 → 175000+176000 (sempre juntas) → autor
  (_e1_autor_preencher_rodar) → correção única (lista APROVADA pelo dono, gerada DEPOIS do autor; o kit só roda com o hash que ele aprovou) → 180000 → 250000 → 260000 → 300000 → 310000 → 320000 → 330000 → 340000 → 350000 → SITE`.
  **Volta LIFO:** `SITE → 350000_down → 340000_down → 330000_down → 320000_down → 310000_down → 300000_down → 260000_down → 250000_down → 180000_down (FREIO) → [_e1_correcao_desfazer só se o dono mandar] →
  176000_down → 175000_down → 170000_down … 130000_down`; `_down_drop` opcionais DEPOIS, LIFO: `340000 → 300000 → 250000 → 180000 → 175000`. **Decisão do dono ANTES da lista:** card de CUSTO FECHADO com linha de grade
  incoerente (a correção não o toca; a 180000 recusaria `correcao_pendente`; reabrir o custo reabre TAMBÉM os 2 preços e muda o hash da lista — o Passo 0 conta por CARD, não pelo nome; a cópia tinha a BLUSA MARIENE).
  O Version ID do 61º (a volta do site) NUNCA foi registrado no projeto: o portão (passo 7/7) LÊ o Version ID ativo (`wrangler deployments status --json`, só leitura), PARA se não houver exatamente 1 versão a 100% e o grava em `~/backup-deploy-a/versao-site-antes.txt` ANTES de publicar (nunca sobrescreve um ID diferente já anotado). **Estado FREIO:** `./volta.sh --freio` deixa a 180000/340000 NEUTRAS com as posteriores em DEPOIS — situação CONHECIDA do Passo 0 (não INESPERADO): dali `./volta.sh` desfaz o resto em LIFO e `./ida.sh` religa só o que está neutro (autor e correção não repetem). **A ida EXIGE backup COMPLETO** (`OK-COMPLETO`; sem dump só com `./ida.sh --aceito-sem-dump` + digitar `SEM-DUMP`, decisão do dono) e o kit RECUSA o pooler em modo transação (porta 6543: use a conexão direta ou o Session pooler 5432). Pendências do kit antes da liberação (repin no fim, ensaio real em banco descartável, `wrangler` real, tag `deploy-a-kit`): README do kit. O Claude só RODA este kit com liberação explícita do dono PARA ESTE deploy.
  **Concorrência conhecida (residual, medida pelo BANCO-1 e triada em 17/dez — NÃO é da 350000):** o **Salvar do card no Planejamento (Sheet) × o Salvar do Plan. Tecido na MESMA coleção** pode dar `40P01` — qualquer card
  que tenha vaga nessa coleção (não só os de `_cards`), quando o Salvar do card MUDA a cópia do plano (pç, grade ou cor do tecido): o Sheet segura `modelos X` e pede `colecoes` (R5c da derivação) enquanto o Salvar do Plan. Tecido segura
  `colecoes` e, ao reinserir as vagas (FK `plan_tecido_slots_modelo_id_fkey`), pede `FOR KEY SHARE` em `modelos X` (núcleo `_salvar_plan_tecido_core` de 14/nov, já em produção). Raro (janela de ~100 a 300 ms por Salvar do Plan. Tecido), traduzido
  ("Outra pessoa salvou ao mesmo tempo — tente de novo. Nada foi perdido") e SEM perda (a transação inteira é desfeita; repetir passa). **Backlog = pacote 360000 "concorrência" (logo depois do Deploy A; NÃO reabrir a cadeia antes):** (1)
  `FOR UPDATE` → `FOR NO KEY UPDATE` em `salvar_card_planejamento` (:160) e `_salvar_modelo_bom_core` (:31) — provado (T2c): o PT não bloqueia mais e some o 40P01 (volta o residual só do card em `_cards`, o ciclo do advisory); (2)
  o cabeçalho do Sheet com `proporcoes` e SEM `_bom` passa a chamar `_e1_plano_derivar(card)` (o `plan_rev` sobe e a aba velha do Plan. Tecido leva P0409 em vez de desfazer a proporção calada — achado 5, pré-existente do 61º); (3)
  a defesa de servidor "o Salvar preserva o `modelo_id` que a vaga tem no banco quando o card existe e o payload manda NULL" (C-051/Ruling 112, com o aviso `vinculo_preservado`); (4) o merge EM ÁRVORE do Plan. Tecido (conflito que some no 2º aviso;
  "Manter meu" que solta o card criado pela outra pessoa; conflito falso em vaga não tocada). Mexem em funções pinadas por vários inversos antigos (md5): migration única, com gerador e guardas, depois do Deploy A.
