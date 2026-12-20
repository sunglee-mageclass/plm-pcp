# Backend e Camada intermediária (regras no servidor)

> Leia ao mexer em: lista vazia recusada, serviço pago, diálogos de confirmação, merge com linha removida, R13 ida/volta.

## Backend (out/2026; plano/relatórios em `.superpowers/sdd/2026-10-05-backend/`; branch `backend/lote`)

Frente de endurecimento do servidor + front sem engolir erro. Detalhes das regras ficam nos blocos citados; aqui só o mapa.

- **Migrations (cada uma com inverso em `supabase/rollback/`):** `20261103140000_bk_lancado_protegido` (B1 — inv. 6),
  `20261103141000_bk_rev_uma_vez_raizes` (B2 — "Colaboração em tempo real"), `20261103143000_bk_integracao_produto_unico` (B4 — inv. 14;
  `_down` no-op + `_down_drop` opcional), `20261103145000_bk_opcoes_colecao` (F2.1 — "Coleção pelo rótulo"; `_down` no-op + `_down_drop`
  opcional), **`20261103147000_bk_p0002_ascii` (B3 — "Colaboração em tempo real", regra do ASCII; só catálogo, `_down` neutro devolve os 11
  textos; sem `_down_drop`)** e **`20261103148000_bk_otb_pagina` (B5 — "Reforço › Alcance"; só catálogo, `_down` neutro; sem `_down_drop`)**.
  B1/B2/B4 NÃO mudam dado; B4/F2 criam objeto novo inerte; B3/B5 só trocam texto/portão de função (B5 só RECUSA, dado intacto).
  Gerador/md5/`mig/` ficam FORA do git (`.superpowers/`) e vão junto do kit. **Ida (banco ANTES do site):** Mod `131000` → `140000` →
  `141000` → `143000` → `145000` → `147000` (B3) → `148000` (B5) → Camada `160000` → `161000` (**horário calmo**: CREATE TRIGGER pega
  ShareRowExclusive em `producao_terceirizados`) → T5 `200000` → SITE.
- **Volta (LIFO pela aplicação):** SITE → T5 `200000_down` → **`161000_down` (neutro) → `160000_down` → `148000_down` → `147000_down`** →
  **`145000_down` (no-op) → `143000_down` (no-op) → `141000_down` →
  `140000_down`** → Mod `130000_down` … Os `_down_drop` (`161000` — DROP TRIGGER/FUNCTION, AccessExclusive em `producao_terceirizados` e,
  em produção E na cópia (ambas carregam o supautils), prende ~23 tabelas de auth/storage/realtime até o COMMIT; `145000` e depois `143000`) (`145000` e depois `143000`) são opcionais, DEPOIS, em horário calmo, e só com o
  SITE já voltado (o site novo chama a RPC). **Inversos ANTIGOS que recusam (md5) com o Backend/Camada vivos — desfazer o novo antes:**
  - B1/B2: S3d `20261101210000_down`/`_down_drop` (`fn_seg_pagina_modelos`, B1) e L9 `20261029100000_down` (`fn_colab_bump_oc_avi`, B2).
  - **B3 (só DEPOIS do `147000_down`):** Mod `20261103100000_down` (`voltar_modelo_desenvolvimento`) e `20261030100000_down`
    (`_limpar_produto_acabado/importado_core`). (S3a `100000_down`/S3d `190000_down` só dão PERFORM nos `_core`, sem md5: não afetados.)
  - **B5 (só DEPOIS do `148000_down`):** S4 `20261101230000_down` e `_down_drop` (fixam `fn_seg_modulo_otb`), Mod `20261103110000_down`
    (`otb_excluir_colecao`) e S3a `20261101100000_down_drop` (DROP do helper recusa enquanto alguém chama `_seg_exige_pagina`; a B5 soma 10).
  - **C1 (só DEPOIS do `160000_down`):** S3a `20261101100000_down` e `_down_drop` (`salvar_oc_tecido`/`salvar_oc_aviamento`), S3b
    `20261101130000_down` (`salvar_terceirizados`/`salvar_direcionamento`/`confirmar_direcionamento`) e S6 `20261101250000_down`
    (`salvar_oc_etiqueta`). O `161000_down_drop` exige a função do gatilho NEUTRA (rode o `161000_down` antes).
  ⚠️ **S1 `20261031130000_down` NÃO recusa** (só confere que as funções existem e devolve o EXECUTE aos bumps `_cq`/`_oc`/`_plan`,
  sem olhar md5); o risco é o OPOSTO: rodado ANTES do `141000_down`, ele muda a ACL dos bumps e o `141000_down` aborta na
  pós-condição de ACL (`proacl::text` exato). Ordem certa: `141000_down` primeiro, S1 `_down` depois (LIFO). A lista final é a "cadeia md5" de cada `mig/md5-bkN.txt`.
- **Teste de trava por DIFERENÇA (R6):** a txn do teste já segura as travas dos ganchos `MOD_TXN`/`BK_TXN`/`S*_TXN`; testes que medem
  `pg_locks` comparam só as travas NOVAS depois do `aplicarArquivo` (receita do fix I1 da B1). Medir tudo dá falso vermelho (ex.: o
  índice da B4 criado pelo gancho numa cópia sem ele).
- **OC Tecido: Salvar/Marcar Recebido esperam o modo OC/Rolo (F2.2, R7):** `useModoOcRoloEstado()` → `{modo, pronto, erro, recarregar}`
  (`pronto` = já houve leitura OK, `data !== undefined` — NÃO `isSuccess`, que cai a false num refetch com erro). Sem `pronto` os
  botões (`OcAcoesSalvar.tsx`), os handlers e o `mutationFn` recusam (title PT-BR + aviso com "Tentar de novo" se a 1ª carga falhou), e a
  query da OC só carrega com o modo pronto (`enabled: !!ocId && modoPronto`) — antes uma falha da 1ª leitura deixava decidir com o
  fallback `"ambos"`. Leituras de `modelos` sem `.range` em OUTRAS abas do `dashboard.tsx` seguem como backlog (lojas ~280 cards).
- **B3 e B5 ENTRARAM (05/out):** B3 = os 11 `P0002` antigos → `nao_encontrado: <entidade>` ASCII + tradução PT (P-259; ver a regra
  "RAISE 5xx só ASCII" em Convenções); B5 = OTB exige EDITAR a página `otb` no servidor (gatilho das 12 tabelas + 9 RPCs DEFINER, P-258 A;
  ver "Reforço › Alcance"). Achado fora do escopo da B5 (Faxina/segurança): `salvar_mix_padrao(uuid,text,jsonb,integer)` ainda tem EXECUTE
  para PUBLIC/anon (o anon não grava, mas destoa do anti-drift da S1/S5).
- **Fora desta frente (DROP vai para a Faxina, item a item — nada é apagado aqui):** sobrecargas mortas de 3 args (S6, ver
  "Reforço de segurança") e o legado dos itens 10/11/22 do plano.

## Camada intermediária — Onda 1 (out/2026; plano/relatórios em `.superpowers/sdd/2026-10-05-camada/`; branch `camada/lote`)

Frente "nada some em silêncio": o servidor recusa salvar lista vazia/serviço pago sem confirmação, a tela pergunta antes de desfazer, e o merge
colaborativo não ressuscita nem apaga calado. Migrations `20261103160000_camada_estado_vazio` (só catálogo, 6 funções) e
`20261103161000_camada_parcela_paga` (objeto novo, arquivo próprio; ver "Backend" para ida/volta/inversos antigos). C3 ("Carregar sem enganar")
está em `colaboracao-e-carga.md`. Onda 2 = backlog no fim desta seção.

- **C1 — regras no SERVIDOR (P-77 A / P-262 A / P-268 A):**
  - **Lista de ESTADO COMPLETO vazia** (`null`, `[]`; em `salvar_terceirizados` também não-lista) com linhas no servidor →
    `P0001 estado_vazio_recusado: <entidade> <n>` (ASCII; entidade `servicos` | `direcionamento` | `itens_oc`) e nada é apagado, salvo com a marca:
    **PCP Serviços** `_rev_base._apagar_tudo = N` (N = contagem de serviços ATIVOS que o diálogo mostrou, só dígitos; `true` NÃO vale; N ≠
    contagem do servidor → `P0409 conflito_versao: a lista de servicos mudou…`); **3 OCs** (`salvar_oc_tecido/aviamento/etiqueta`) `_oc._apagar_itens
    = true`. **Direcionamento (`salvar_direcionamento`/`confirmar_direcionamento`) recusa vazio SEMPRE** (a tela nunca manda marca). OC nova e
    servidor já vazio passam; `_rev_base` null = bypass de manutenção/testes. Nomes das marcas em UM lugar no front: `src/lib/apagar-tudo.ts`
    (anti-drift tela × migration em `tests/unit/camada-c1-marcas.test.ts`). Sobrecargas mortas (`salvar/confirmar_direcionamento(2)`,
    `salvar_oc_aviamento(3)`, `salvar_oc_etiqueta(3)`) seguem inalcançáveis (42725) — o anti-drift falha se voltarem a funcionar.
  - **I2 — rev de TODO bloco que o Salvar APAGA** (`salvar_terceirizados`, `_rev_base` objeto): cada serviço que sai precisa estar no
    `_rev_base` com o MESMO rev; editado por outra pessoa OU criado por outra e nunca visto (fora do `_rev_base`) → `P0409 conflito_versao: um
    servico removido foi alterado ou criado por outra pessoa`. Consequência: a tela manda no `_rev_base` o rev de TODO bloco da base
    (`revByBlocoRef`), não só o do payload; chamada com UM bloco num CAD com vários é recusada em vez de apagar os outros.
  - **Molde** (`observacoes_molde`, coluna do `cad`): chaves reservadas `_rev_base._molde_tocado` (bool) e `_molde_base` (texto carregado).
    Ausente = grava como antes; `false` = NÃO grava; `true` = trava o cad (`FOR NO KEY UPDATE`) e, se o texto do servidor ≠ base →
    `P0409 conflito_versao: observacoes_molde`.
  - **Estado completo só nas linhas `ativo IS TRUE`**: o I2, a contagem N, a guarda de vazio, a checagem da parcela paga e o DELETE do
    `salvar_terceirizados` ignoram linha `ativo = false` (nunca é conferida nem apagada; só `excluir_cad` a leva).
  - **Serviço com parcela PAGA** (`status='pago' OR data_pagamento IS NOT NULL`): o Salvar do PCP lista quais →
    `P0001 servico_com_parcela_paga: <categoria - fornecedor>: parcela n, m…` (ASCII no prefixo; o detalhe vem do cadastro e pode ter acento — P0001
    é 400, sem o problema do 5xx) e o **gatilho `trg_servico_parcela_paga_bloqueia_delete`** (BEFORE DELETE FOR EACH ROW em
    `producao_terceirizados`, função `fn_servico_parcela_paga_bloqueia_delete`, INVOKER) pega TODO caminho: `excluir_cad` (cascata
    cad → serviço, antes sem guarda), `_reverter_corte_tecido_core` (caso `data_pagamento` sem status), SQL direto. **Excluir card/CAD inteiro
    com serviço pago = RECUSADO** (desmarque o pagamento antes). **NÃO morde o reset/excluir loja**: o `_wipe_tenant_core` liga
    `session_replication_role = replica` (gatilho comum não dispara). TRUNCATE não dispara gatilho de DELETE.
  - Textos PT: `mensagemCamada` em `src/lib/erro-mensagem.ts` (por entidade, singular/plural); os dois P0409 novos caem no texto genérico de
    P0409 ("Outra pessoa salvou…"), e `observacoes_molde` tem texto próprio.
- **C2 — diálogos "Tem certeza?" (P-263 A, P-267 A, P-272 A):** `ConfirmarAcaoDialog` + `useConfirmacao()`
  (`src/components/shared/ConfirmarAcaoDialog.tsx`; AlertDialog único, vermelho quando desfaz/apaga, neutro quando refaz/reabre/ajusta;
  Cancelar/Esc/clique fora NUNCA executam). **Os textos aprovados pelo dono vivem em `src/lib/confirmacoes-textos.ts` (funções puras, fonte
  única — mudar texto = o dono aprova; teste `camada-c2-textos` fixa verbatim).** Regra (P-263 A): **só ação que DESFAZ pede confirmação;
  avançar não** (ex.: "Reprovado" da peça-teste pergunta, "Aprovado" é direto). ~14 diálogos: cancelar lançamento, desmarcar CQ Pré/Pós,
  desmarcar Direcionamento, desconfirmar coleção OTB (orçamento/PV), desmarcar pago (parcela de OC e de serviço), cancelar/reabrir rolo,
  ajustar quantidade, recalcular parcelas (o `confirm()` nativo foi REMOVIDO), reprovar peça-teste. **"Apagar todos os N?"** nas 4 telas de
  lista (PCP Serviços, OC Tecido/Aviamento/Insumo): o `mutationFn` lança `ApagarTudoPendenteError(N)` quando o payload sai vazio e o servidor
  TEM linhas; o `onError` abre o diálogo (sem toast); Cancelar não manda nada; Confirmar salva de novo com a marca; o retry do P0409 mantém a
  confirmação. N=1 usa a frase no singular (P-272 A); `nServidor` vem do cache relido (`getQueryData`). Dialog novo de ação que desfaz: texto
  em `confirmacoes-textos.ts` e teste de comportamento (clicar → texto → Cancelar não grava → Confirmar grava UMA vez).
- **Merge colaborativo com linha REMOVIDA (OC Tecido/Aviamento/Insumo + PCP Serviços):** `mergeLinhas({removidasIds})` (opt-in, `@/lib/colab/merge`):
  linha que EU removi e o servidor não mexeu **segue removida** (antes o merge a ressuscitava); se o servidor a mudou depois da base vira conflito
  de LINHA (`meu: null`, `dele: linha`), nem restaurada nem apagada em silêncio; removida sem base = conflito. As telas marcam o id removido em
  `setItemsTracked`/`setBlocosTracked`. Regras de `src/lib/colab/conflitos-pendentes.ts` (`juntarConflitos`, `baseSemAvancarEmConflito`,
  `baseComLinhaResolvida`): conflitos pendentes de CAMPO/GRADE são juntados aos novos; **conflito de LINHA vale SÓ pelo que o merge atual
  recalculou** (lição I1b: conflito de linha velho mantido deixava "usar o novo" ressuscitar linha que o outro apagou/reverteu — os ramos "merge
  sem resultado" descartam via `semConflitosDeLinha`); **a base de uma linha em conflito NÃO avança** (o conflito é recalculado com o valor mais
  novo; linha em conflito sem base antiga fica FORA da base); ao resolver ("manter meu"/"usar o novo") a base da linha vira o que o servidor
  tem; Salvar segue travado enquanto houver conflito. "Usar o novo" numa removida a restaura (substitui a linha nova da mesma
  variante/aviamento, sem duplicar; se o fornecedor — ou o tecido, na OC Tecido — mudou, NÃO restaura e avisa). OC Aviamento aceita o mesmo
  aviamento em 2 linhas: restaura como linha separada + toast. OC Tecido mantém o tempId da linha nova (rolosPorItem não fica órfão). PCP
  Serviços: o retry do P0409 lê `blocosLiveRef` (não a closure do clique) — senão o retry mandava o rascunho pré-merge e sobrescrevia o que
  a outra pessoa mudou. Fora (backlog): `plan-tecido/colab-merge-arvore.ts`.
- **C4 REVERTIDA (RULING R1) — só o F6a ficou:** a Explosão (`ExplosaoDetail.tsx`) tem o mesmo merge/eco/salvar de antes da C4; ficou o F6a
  (`falhaCarga` das 6 leituras: aviso "Não foi possível carregar os dados." + "Tentar de novo", Salvar/Enviar travados, nenhuma RPC sai).
  Continuam valendo o aviso falso ao próprio autor ("atualizada por outra pessoa", cosmético) e os pré-existentes R1–R3 (Salvar = 3 RPCs em
  3 transações; RPCs 2 e 3 com `_rev_base` null → perda de dado possível). O teste `camada-c4-explosao-f6a.test.ts` FIXA o aviso falso de
  propósito — a Onda 2 (Explosão em RPC única atômica) tem de atualizá-lo junto.
- **Etapas PL — edição rápida usa o MESMO builder do PCP (hotfix, 14º deploy, `b0ea37fd`):** a edição rápida do card (Saída/Entrada/Aprovação/Data
  de envio) chamava `salvar_terceirizados` com `_blocos: [só o bloco do card]` — e a RPC é estado COMPLETO por CAD, então apagava os OUTROS
  serviços (e as parcelas a pagar, em cascata) e zerava `nf_saida`/`nf_entrada`/`peca_foto*`. Agora `src/lib/servicos-payload.ts`
  (`blocoDeLinha`, `blocoParaPayload`, `montarPayloadEdicaoRapida`, `ServicoSumiuError`) é a ÚNICA fonte do payload para o sheet do PCP e
  para `useSalvarEtapaRapida` (que relê TODAS as linhas do CAD por `cad_id` e o molde): manda todos os blocos, o rev de cada um, linha inativa
  com `ativo:false` (no-op) e `_molde_tocado: false`. **Regra: nunca montar `_blocos` com um subconjunto do CAD.** Com a C1 viva o payload
  antigo de 1 bloco é RECUSADO (I2). Testes: `etapas-salvar-rapida-payload` (unit) e `etapas-salvar-rapida` (integração, cópia).
- **Deploy/kit (para o roteiro):** banco ANTES do site. Aba aberta antes do deploy precisa RECARREGAR: remover serviço dá P0409 (a aba velha
  não manda o rev do removido); "apagar tudo"/serviço pago mostram o texto cru (`estado_vazio_recusado: …`/`servico_com_parcela_paga: …`). Passo 0
  (só leitura): `c1-passo0.sql` (md5/ACL dos 6, gatilho ausente, parcelas pagas por loja, **3b** Direcionamento com todas as grades `'{}'` e
  **3c** serviços `ativo IS NOT TRUE` — se > 0, PARE e leve ao controlador) e `bk5-passo0.sql`. ACL ≠ `md5-*.txt` = PARE. QA limpando
  serviços/itens por lista vazia passa a exigir a marca.
- **R13 — OC com vários produtos (Onda 2; kit único, ordem e volta):** uma migration `20261105100000_urg_r13_oc_itens` (BEGIN…COMMIT atômica,
  `lock_timeout 1500ms`; fotos de ANTES na própria txn e pós-condições de identidade: `_imp_etapas_brl_oc`, parcelas, custo real, ponteiros), gerada
  por `mig/gerar-r13.mjs` + `md5-r13.txt` (FORA do git, vão com o kit). **Passo 0 (só leitura, 1 linha por loja): `supabase/consultas/urg_r13_passo0.sql`
  — PARE se `pa_dup`/`pi_dup` > 0 (produto em mais de 1 OC), `pa_ptr_outra`/`pi_ptr_outra` > 0 (ponteiro de outra loja), `itens_ja_existem` > 0 ou
  `md5_divergente` > 0; avisar o dono das OCs encomendadas (seguem como OC de 1 produto).** **Ida (banco ANTES do site):** R9 `20261103192000 → 196000` →
  R11 `20261103199000 → 199400` → **R13 `20261105100000`** → SITE (a R1b `20261103198000` já está em producao, fora do kit). Horário calmo (AccessExclusive por instantes em `ocs_p_acabado`/`ocs_importado`, ShareRowExclusive
  nas tabelas das FKs novas); **55P03/40P01 = nada mudou, rodar de novo**. ⚠️ **A ida TOCA auth/storage/realtime** (corrigido 30/out, medido no ensaio da Onda 2): o `CREATE POLICY tenant_select` nas 2 tabelas de itens dispara o hook supautils (`policy_grants`) → **AccessExclusive nas ~23 tabelas de auth/storage/realtime até o COMMIT** (ver `reference_policy_ddl_trava_auth`), e a txn é atômica (inclui a cópia dos itens) → **o login pode esperar durante a txn: HORÁRIO CALMO obrigatório**. **Volta (LIFO):** SITE →
  `supabase/rollback/20261105100000_urg_r13_oc_itens_down.sql` (NEUTRO: devolve as funções de antes, repõe o ponteiro do cabeçalho a partir do item
  único e as colunas legadas só onde `IS DISTINCT FROM`; as TABELAS de itens FICAM; **RECUSA** com OC de 2+ produtos [`r13_down_oc_varios_produtos: N`] e
  se o vivo não for o "depois" da R13 [md5]) → inversos da R11 → inversos da R9. `_down_drop` (opcional, DEPOIS, horário calmo — o DROP TABLE prende
  auth/storage até o COMMIT; só com `SET app.confirmo_apagar_itens_oc_r13='sim'` e `app.confirmo_apagar_backup_r13='sim'`; exige o `_down` antes;
  R13 primeiro entre os drops). **Inversos ANTIGOS que RECUSAM (md5) com a R13 viva — desfazer a R13 antes:** `20261002100000_down` (Nota),
  `20261028200000_down` (L8), `20261103147000_down` (B3), `20261103173000_down` (`_custo_unitario_modelos_core`), `20261022100000_down` (R12),
  `20261017100000_down` (P-137), `20261030100000_down` (I3a), `20260905190000`/`130000` (`_imp_*`). ⚠️ **`20261103171000_down` NÃO tem guarda para
  `_receber_oc_p_acabado_core`**: rodado com a R13 viva devolveria o escritor antigo — só a LIFO protege. **Site velho + banco novo (minutos):** produtos
  legados aparecem "sem OC" no canvas velho, a lista de OCs segue certa, e qualquer gravação de OC pela tela velha dá `versao_antiga:` (nada se
  perde). **Site novo + banco velho: QUEBRA** (RPC/tabela inexistente) ⇒ banco antes do site; aba aberta antes do deploy: RECARREGAR. Dados que NÃO voltam
  sozinhos: OCs criadas/alteradas com 2+ produtos (o `_down` recusa), números gerados, `_bkp_r13_oc_vinculo`. Ensaio: `URG_R13_TXN=1` (cadeia LIFO R13 → R11 →
  R9 → …; `urg-r13-helpers.ts`), suíte de integração só com a cópia QUIETA.
- **Onda 2 (backlog, nada disto está feito):**
  - **Salvar por card** (C6/C7; mockup aprovado em P-269..P-271: "Aplicar a todas" → rascunho, foto/endereços na hora; decisão P-260 A);
  - **Salvar único do Planejamento**;
  - **Explosão em RPC única atômica** (prioridade ALTA: corrige o aviso falso ao próprio autor e a perda de dado pré-existente R1–R3; atualizar o teste do F6a);
  - **`rolos_planejados` no merge da OC Tecido modo rolo** (hoje sobrescreve o plano alheio) e o item B-c da revisão do merge de removidas;
  - **merge em árvore do Plan. Tecido** com `removidasIds`;
  - **M2 do PCP**: tratamento próprio do P0409 do molde na tela + Realtime do `cad` (`tabelasExtra: ['cad']` no `useColabRegistro`) — a
    Oficina ainda grava o molde sem rev;
  - menores: `scope: { id: card.cadId }` na `useSalvarEtapaRapida` (2 edições rápidas em cards diferentes do mesmo CAD ao mesmo tempo dão P0409
    "outra pessoa"; falha segura) e lista "efetivamente vazia" nas OCs (lista não vazia sem as chaves do item ainda apaga tudo; a tela sempre manda as chaves).
