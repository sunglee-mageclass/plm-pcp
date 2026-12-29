# CQ, Direcionamento e Lançar

> Leia ao mexer em: `/expedicao/*`, `salvar_cq`, Pré/Pós, Grade Cortada, direcionamento por loja, `modelos.lancado`; e, para o CQ do PCP (Deploy F), `/pcp/cq`, `producao_cq_pcp`, `salvar_cq_pcp`/`reabrir_cq_pcp`, `fn_rebaixa_cq_pcp` (seção "CQ do PCP", mais abaixo).

6. **CQ** — `salvar_cq`/`desmarcar_cq` fazem status + `cq_variantes` + grade real numa txn.
   `salvar_cad_completo` PRESERVA a grade real quando o CQ do CAD está confirmado. CQ de
   tecido em `ocs_tecido_itens.cq_*` + página Alertas (`cq_alerta_status`: troca/cancelar).
   **Regras do `_salvar_cq_core`/`_desmarcar_cq_core` (jul/2026, `7ab1b1c`):** [C1] NÃO confirma
   com Σ da grade real = 0 (não dá pra "confirmar" sem contar peça); [Σ] `grade_total`
   (`cq_variantes` + `cad_grades` planejada/real) é DERIVADO no servidor da soma do mapa de
   grades — nunca confia no escalar do cliente (alimenta custo real e dashboards); [M2] desmarcar
   o Pré REBAIXA o Pós (`status_pos` confirmado→pendente), que se apoiava naquela grade real.
   **CQ Pré/Pós (Fase 3):** 2 visões DENTRO do item. **Pré** = o de sempre (status, `cq_variantes`,
   grade real → `cad_grades`). **Pós** (acabamento) = `controle_qualidade.status_pos` + tabela
   `cq_pos_variantes` (serviço pós-costura × variante × etapa), RPCs `salvar_cq_pos`/`desmarcar_cq_pos`
   que **NÃO** tocam `cad_grades` (só exibem a grade real do Pré) — wrappers com EXECUTE revogado de
   PUBLIC/anon (só authenticated), igual ao Pré. O Pós **espelha as guardas do Pré** (jul/2026):
   `grade_total` DERIVADO no servidor da soma do mapa `grades` (não confia no escalar do cliente) e
   **não confirma com Σ=0** ([C1]/[Σ]). Gates: Pré abre com pré finalizado; Pós com pós
   finalizado. **Gate downstream ÚNICO `cqLiberado()` (`@/lib/cq-status`)** = Pré confirmado E (se há
   serviço pós-costura ativo) Pós confirmado; consumido por **Direcionamento, "Lançar" (Planejamento) e
   Lançamentos** — não duplicar o predicado. "Sem acabamento" = `cad.sem_acabamento` (Pré finalizado
   vira Finalizado sem pós). **"Lançado" tem fonte ÚNICA = `modelos.lancado`** (setado por "Lançar" no
   Planejamento, gated por `cqLiberado` **só quando a loja tem Produção**, P-252 A). **`lancado` só muda por caminho do
   SERVIDOR (Backend B1, `20261103140000`):** o gatilho `fn_seg_pagina_modelos` (`trg_aaa_seg_pagina`) recusa com `42501
   lancado_protegido: use o botao Lancar do card` (ASCII; o front traduz em `mensagemBackend`) todo `INSERT … lancado = true` e todo
   `UPDATE` que mude `lancado` (inclusive para NULL) vindo de CLIENTE (authenticated/anon, super admin incluso) — a checagem vem ANTES
   do portão de página e do atalho da GUC `app.explosao_sistema`; sem claims (migration/psql) e `service_role` passam. Os escritores
   legítimos são DEFINER (`lancar_modelo`, `fn_rebaixa_lancado_cq`, `_reverter_corte_tecido_core`, `_voltar_cq_para_servico_core`,
   `_replicar_cards_plan_tecido_core`): **função NOVA que grave `lancado` TEM de ser SECURITY DEFINER** — o anti-drift
   `bk-1-lancado.test.ts` pega `UPDATE … SET lancado =`, `SET (…, lancado, …) =`, `INSERT INTO modelos (… lancado …)`, `INSERT` sem lista de
   colunas e função de gatilho de `modelos` que atribui `NEW.lancado`; função INVOKER com `EXECUTE` citando `modelos` vai para revisão manual
   (o gerador aborta). O front nunca escreve `lancado` (o `Draft` não tem a chave; Duplicar manda `data_lancamento: null`).
   ⚠️ **`data_lancamento` NÃO é protegida, de propósito (R5, P-252):** é campo normal do Sheet, preenchido ANTES do Lançar; o cliente ainda
   pode mudá-la direto pela API (se o dono quiser trancar: 1 linha no mesmo gatilho). A tabela `lancamentos` está APOSENTADA (o botão de foto-amostra
   saiu em 18/jun; nada mais a popula) — não reintroduzir dependência dela. Os dashboards derivam "Lançado"
   de `m.lancado`: `_dashboard_producao_core` (etapa da timeline, era `EXISTS(lancamentos)`) E
   `_dashboard_colecao_core` (KPI "Lançados"/"Em Produção", era "CQ Pré confirmado" — unificado jul/2026). Trigger `trg_rebaixa_lancado_cq` em `controle_qualidade`: desmarcar o CQ
   (Pré ou Pós → deixa de estar liberado) rebaixa `modelos.lancado=false` + acende `#Erro` na etapa
   'lancamentos' (espelha o #10 do Direcionamento).
   **Grade Cortada (ago/2026, fonte única):** quando o modelo tem um **bloco-fonte de confecção
   destrinchado** (PL ou Oficina, `detalhado`+`ativo`, resolvido por `_resolver_fonte_confeccao`/
   `tenant_config.confeccao_prioridade` — paridade com `resolverFonteConfeccao` TS), o
   `_salvar_cq_core` grava Recebido/Defeito do CQ no `producao_terceirizados.grade_detalhe` desse
   bloco (chave `variante_tecido_id`, traduzida de/para `variante_numero` via
   `cad_tecido_variantes.ordem`) e DERIVA `cad_grades.grades_reais` = `max(0,recebida−defeito)`
   DELE, na MESMA txn (`_aplicar_reais_do_grade_detalhe`, também chamado por `salvar_terceirizados`
   quando o CQ já está confirmado — editar recebida/defeito no PCP move a Grade Real). **[C1] passa
   a computar dessa fonte (não do `_reais`/escalar do cliente); [Σ] de `cad_grades` idem.
   `cq_variantes.grade_total` CONTINUA vindo do payload do formulário de CQ** (não lê
   `grade_detalhe`) — pode DIVERGIR do `grade_detalhe`/`cad_grades` depois de uma edição feita só
   no PCP (CQ já confirmado). A "Grade (CAD)" no CQ vira **"Grade Cortada"** (lida da CORTADA do
   bloco-fonte, read-only — só editável no PCP/Serviços). Modelo SEM bloco-fonte destrinchado =
   comportamento de hoje (`cq_variantes`/`_reais` intocados). Ver memória
   `project_terceirizados_grade_detalhe`.

10. **Direcionamento MULTI-LOJAS (ago/2026)** — a Grade Real é distribuída em **N linhas
    digitáveis, uma por loja** do cadastro `lojas_direcionamento` (Cadastro > Lojas;
    seed "E-commerce" default + "Loja Física"; default não-excluível; RLS de escrita e
    `excluir_loja_direcionamento` exigem tenant_admin). Linhas em `direcionamento_lojas`
    (cad × loja × variante, UNIQUE triplo); a tabela legada `direcionamento` está
    **INERTE** (backfill feito; nenhum save NOVO cria linha nela — rebaixe/limpezas
    legítimas seguem tocando o legado, não remover esses blocos; não reintroduzir leitor/writer NOVO).
    Validação **no SERVIDOR** (`_salvar_direcionamento_core` v2, payload
    `[{loja_id, variante_numero, grades}]` = **estado COMPLETO** — linha ausente é
    APAGADA (**lista VAZIA com linhas no servidor é RECUSADA sempre**: `estado_vazio_recusado: direcionamento N`, a tela nunca manda
    marca de "apagar tudo" — ver "Camada intermediária"); front monta sempre o estado inteiro): grade real autoritativa de
    `cad_grades.grades_reais`; rascunho livre; **Confirmar = RAISE P0001 em PT se
    Σ por tamanho ≠ real** (mensagem com tamanho+diferença — não trocar o ERRCODE:
    23514 seria engolido pelo erro-mensagem.ts), atômico com `direcionamento_status=
    'separado'` e **exige CQ liberado** (`_cq_liberado`). Linha nova só em loja ATIVA do
    tenant (front espelha: célula de loja inativa sem par histórico fica disabled —
    `paresHistoricos`). Rodapé vivo usa `@/lib/direcionamento-diff` (não reimplementar a
    conta). **Gates downstream olham as DUAS tabelas** (`fn_rebaixa_direcionamento_grade`,
    `modelo_etapas_afetadas`, `marcar_revisao_por_mudanca` — `EXISTS legado OR EXISTS
    novo`; qualquer gate novo por direcionamento deve fazer igual). Trigger de rebaixa:
    grade real mudou + estava 'separado' → 'pendente' + `#Erro` (espelha o M2 do CQ).
    2º lote NÃO entra (a grade real já o desconta). ⚠️ A queryKey `["cad-grades", cad?.id]`
    é **compartilhada** por Direcionamento (sufixo `"reais"`) e Oficina (`"full"`) —
    sufixo por consumidor; o CQ invalida por prefixo E `["direcionamento-lojas", id]`.

- **CQ (Achados MÉDIOS + LEVES, out/2026):** R13 [C1] pelo status final; o PCP zerar a grade manda o CQ de volta a pendente + #Erro (P-192 A) e o Direcionamento
  acompanha. L6: Pós [C1]; Voltar CQ limpa; `producao_terceirizados.ativo` NOT NULL. Ordem de trava: CQ → fonte → `cad_grades`.

- **Reforma do Direcionamento (54º/55º; spec `docs/superpowers/specs/2026-12-07-direcionamento-reforma-design.md`; `20261224100000..140000` +
  `20261225100000`):** distribuição automática por REGRAS configuráveis por loja em `tenant_config.direcionamento_regras` (lista ordenada =
  prioridade; 17 tipos + composto `blocos`, inclusive `percent_lojas`; condição `eh_repeticao` = `modelos.versao > 1`) e
  `direcionamento_leitura` (margem/limiar/opcao4x), gravadas SÓ por `salvar_config_loja` (validação `_dir_*_motivo`; catálogo canônico em
  `src/lib/direcionamento/tipos.ts` — mexeu num lado, mexe no outro). Motor puro `src/lib/direcionamento/` (`motor.ts`) preenche SÓ o
  RASCUNHO (`preencherComPlano` em `expedicao.direcionamento.$modeloId.tsx`); Salvar/Confirmar do servidor INTOCADOS (inv. 10: Σ = real).
  Sem regras = plano da RPC `direcionamento_plano_modelo` (como antes); desde a `20261225100000` ela devolve plano também do COMPRADO (lê a
  `distribuicao` do PA/PI). Drawer "Regras de distribuição" (`RegrasDrawer.tsx`) no índice; Imprimir Romaneio na tela do item. `reset_loja`
  zera as 2 colunas (`110000`); seed só da Ave Rara (`140000`, idempotente por coluna vazia). **Volta LIFO:** SITE → `20261225100000_down` →
  `140000_down` (só desfaz se as colunas ainda forem o seed) → `130000_down` → `120000_down` → `110000_down` → `100000_down` (devolve
  `salvar_config_loja` md5 ecf40291; colunas FICAM) → `100000_down_drop` opcional (apaga regras: `app.confirmo_apagar_direcionamento_regras='sim'`;
  AccessExclusive em `tenant_config`, horário calmo).

- **CQ → "Expedição" (59º, só rótulo):** a página `producao_cq` passou a se chamar "Expedição" (`permissions-catalog.ts`, Home e título da
  lista); chave de permissão, rotas `expedicao.cq.*` e o grupo "Expedição & Logística" NÃO mudaram.
  Deploy F (prévia do dono, 29/dez): o botão principal da ficha passou a **"Confirmar Recebimento"** (antes "Confirmar Controle de Qualidade"), com o aviso "Recebimento confirmado — enviado ao Direcionamento", "Observações da Expedição"
  e o guarda de saída "na Expedição". **Ficam como estavam** (o dono ainda não pediu): "Confirmar CQ Pós" e as abas "CQ Pré/Pós", "Desmarcar CQ", "CQ voltou a editável", o grupo "Controle de Qualidade" do kanban, o filtro da Auditoria e os nomes de RPC/tabela.
  O botão **"Oficina"** só aparece com o CQ Pré aberto E quando `cq_oficina_servico` voltou com serviço (`null` = sem serviço de Oficina = sem botão; enquanto carrega = sem botão; leitura com ERRO = botão aparece para abrir o diálogo e ver o erro).
  A leitura é a MESMA do diálogo (`useCqOficinaServico`, queryKey `["cq-oficina-servico", cadId]`): nunca duas consultas diferentes. O Direcionamento não tem botão de Oficina.
  **Ficha "Medidas da Peça" (PCP › CQ), mesma prévia:** (a) títulos, campos e números dos tamanhos CENTRALIZADOS nas duas tabelas (Grade Real e Medidas); "Cor"/"Medida" à esquerda; as duas usam as MESMAS larguras de coluna
  (`ColunasFicha.tsx`, `table-fixed` + `<colgroup>`, sem `w-full`: o PPP da Grade Real fica em cima do PPP das Medidas). (b) Digitar a medida (`parseCm`, SÓ desta ficha): "." ou "," como decimal; com vírgula, ela é a decimal e os pontos antes são
  milhar ("1.234,5"); sem vírgula, 1 ponto + 1–2 dígitos é decimal ("92.5") e ponto + 3 dígitos é milhar ("1.234" = 1234); "1.234.5", "12,345" e "0.123" são inválidos; limite 0 a 9999, até 2 casas. Ao SAIR do campo o texto válido vira o padrão
  brasileiro (`textoNaSaida`/`cmParaTexto`: "92.5" → "92,5", "1234.5" → "1.234,5"); inválido fica como digitado. O valor salvo volta já nesse padrão (o texto não muda depois do Salvar) e a ficha segue "limpa" (`assinaturaDaFicha` é por valor).
  `parseNumeroBR` (Importar) e `NumberInput` têm regra própria e NÃO mudaram.

- **Data de lançamento REAL (Deploy C Item 4; `20261231840000_modelos_data_lancamento_real` + `20261231850000_data_lancamento_real_exportar_relatorio`):**
  nova coluna `modelos.data_lancamento_real date NULL` (a planejada `modelos.data_lancamento` permanece intacta). Sempre digitada manualmente (nasce vazia, nunca auto-preenchida).
  O botão **Lançar** (Sheet, foguete da lista e "Lançar selecionados") exige `data_lancamento_real` preenchida e `lancar_modelo(uuid,date,boolean)` grava `data_lancamento_real` sem tocar em `data_lancamento`; cancelar (`_send=false`) preserva ambas.
  `salvar_card_planejamento` inclui `data_lancamento_real` em `c_header_ok`; `BulkEditDialog` tem checkbox+`DateField` separados para planejada e real; Grade do Planejamento (`src/lib/produto-grade/*`) exibe `data_lancamento` (planejada) e coluna `data_lancamento_real` editável (`tipo="date"`, `dono="planejamento"`).
  Em **Expedição › Lançamentos** (`expedicao.lancamentos.tsx` + `DatasLancamentoBadges.tsx`), o card exibe ambos os badges (**Planejado** borda amarela `border-amber-400` e **Real** borda verde `border-emerald-500`) e o filtro De/Até escolhe a base **Real** (padrão) ou **Planejada**.
  **Volta LIFO:** SITE → `850000_down` → `840000_down` (só catálogo, coluna/gatilho inertes) → `840000_down_drop` (opcional, horário calmo; com dados exige SET de sessão `app.confirmo_apagar_data_lancamento_real='sim'`).

## CQ do PCP (Deploy F, em desenho: NÃO está no ar)

> ⚠️ **TROCAR NO DIA DO DEPLOY (71º):** este título ("em desenho: NÃO está no ar") e as marcas "em construção" das outras áreas viram "no ar desde o 71º (data)" SÓ depois de o banco e o site estarem publicados e conferidos pelo dono, no mesmo dia (regra do `plm-pcp/CLAUDE.md`: "Ao publicar um deploy, troque 'em construção' por 'no ar' no mesmo dia"). **Onde estão as marcas** (todas com a mesma frase; para achar: `grep -rn "TROCAR NO DIA DO DEPLOY" docs/regras`): `cq-e-direcionamento.md` (este aviso), `config-da-loja.md`, `modulos-e-papeis.md`, `colaboracao-e-carga.md` (2 marcas: as setas e o `campoFocado`), `seguranca.md`, `cadastro-e-importar.md`, `auditoria.md`, `deploys-e-volta.md` e `servicos-mao-de-obra-pcp.md`. Depois de trocar, o mesmo `grep` tem de voltar vazio. Hoje a frente está construída e revisada tarefa a tarefa na branch `deploy-f/integra`; faltam a revisão final, a prévia do dono, o kit e a liberação.

- **Não existe CQ na Expedição.** A antiga tela de CQ virou a **Expedição** (59º, só o rótulo; as rotas `expedicao.cq.*` e a chave de permissão `producao_cq` continuam). O CQ do PCP do Deploy F é o ÚNICO CQ: nunca chamar a Expedição de "CQ da Expedição".
- Decisões do dono (27/dez, não reperguntar): o CQ do PCP só vale para produto JÁ RECEBIDO na Expedição; depois de confirmado, reabre por um botão **"Reabrir"**; quem preenche tem **permissão própria** (não herda de outra tela).
- Desenho pedido (23/dez): aba "CQ" em PCP com lista (filtros coleção, subcoleção, lançamento, categoria, subcategoria; agrupar por tecido e por confirmado × pendente) e Sheet com nome, molde, REF, proporção, grade real e a tabela digitável "Medidas da Peça" (cm × tamanhos; OMBRO A OMBRO, BUSTO, CINTURA, QUADRIL, COMPRIMENTO TOTAL + linha manual), Confirmar/Cancelar.
- **Perguntas em aberto do brainstorming: RESOLVIDAS** (o que o dono respondeu ou aprovou no desenho, em 27 e 28/dez; não reperguntar): **(P1)** confirmar e reabrir usam a MESMA permissão, a própria `producao_cq_pcp` (Ver abre a lista e a ficha; quem tem Editar salva, confirma e reabre; nasce fechada: `modulos-e-papeis.md`). **(P2)** medidas em PA/PI e em acessório: os 4 interruptores do card "CQ do PCP" da Config da Loja decidem quem entra na lista (`config-da-loja.md`). **Auditoria:** toda ação deixa autor e hora, por ação (Salvou, Confirmou, Reabriu e a rebaixa por Expedição desfeita; `auditoria.md`). **Expedição desfeita** (resposta A, 28/dez): o CQ do PCP confirmado volta SOZINHO a pendente, com as medidas guardadas (abaixo). **Confirmar sem nenhuma medida** (resposta A, 28/dez): RECUSADO, com o aviso "Preencha pelo menos uma medida antes de confirmar." (servidor `P0001 cq_pcp_sem_medida`; `cm = 0` conta como medida; a tela desabilita o botão; `CQ_PCP_CONFIRMAR_SEM_MEDIDA = "recusado"` em `src/lib/cq-pcp.ts`). Salvar rascunho sem medida segue aceito.
- **A lista e a ficha (o que existe):** lista `/pcp/cq` (`pcp.cq.index.tsx`; carga em `useCqPcpLista`): só entra o produto com o recebimento confirmado na Expedição (`cqLiberado`, o gate único) E o interruptor da família ligado (um acessório pede também o de Acessórios), por `entraNoCqPcp`; busca por REF ou nome, filtros Coleção, Subcoleção, Lançamento, Categoria e Subcategoria, "Agrupar por" Pendente × Confirmado (padrão), por tecido, os dois juntos ou sem agrupar. A ficha **"Medidas da Peça"** (`CqPcpDetail.tsx` e `cq-pcp-detail/`, abre por `?modelo=<id>`) mostra nome, REF, molde, proporção e a Grade Real, e a tabela digitável em cm: as 5 linhas fixas na ordem (OMBRO A OMBRO, BUSTO, CINTURA, QUADRIL, COMPRIMENTO TOTAL), 1 coluna por tamanho do produto (**decisão do dono, 29/dez: A** — as MESMAS colunas, na mesma ordem, da Grade Real do cabeçalho: a grade da loja no "Tamanho em" do produto MAIS todo tamanho com peça que a grade da loja não tem mais, `colunasDaGradeReal`; as Medidas só acrescentam, no fim, o tamanho que existe apenas na medida já SALVA, `colunasDoSheet`; uma lista só, o rótulo vem de `rotuloDaColuna`; acessório segue com `UN`; o servidor já aceita medida em tamanho fora da grade), e "+ Adicionar linha" (linha manual de chave gravada `m-<slug do nome>`; o caminho da seta e do anel é por POSIÇÃO, `cq:m<n>:<tamanho>`, e o nome nunca viaja: `colaboracao-e-carga.md`; nome repetido, inclusive igual a uma das 5, é recusado: `cq_pcp_rotulo_repetido`). Medida de 0 a 9999 cm, até 2 casas; limites do servidor espelhados na tela: 80 linhas, 40 medidas por linha, tamanho com até 40 caracteres, nome com até 120. **Acessório** (grupo da categoria principal; produto sem categoria = roupa) NÃO tem as 5 linhas fixas e usa 1 coluna `UN`. Botões: **Salvar** (rascunho; salvar igual ao gravado não grava), **Confirmar** (precisa de pelo menos 1 medida) e **Reabrir** (só quem edita; confirmado trava a tabela); versão `rev` com `P0409 conflito_versao: cq_pcp` quando outra pessoa salvou antes. **Voltar sem salvar pergunta "Descartar alterações?"** (Cancelar, o ×, o "CQ" do caminho de pão e o Voltar do navegador). **Produto que sai da lista com a ficha aberta** (a Expedição foi desfeita, ou o interruptor do tipo dele foi desligado na Config da Loja): a rota (`pcp.cq.index.tsx`) guarda o último item visto e manda `saiuDaLista` à ficha SÓ quando a lista foi relida COM SUCESSO (sem erro e sem carga em andamento) sem ele; erro de carga, carga em andamento e `?modelo=` de um produto que nunca esteve na lista (esse vai para "Produto indisponível") não contam. A ficha (`CqPcpDetail`, derivado do render, sem efeito) mostra `TEXTO_SAIU_DA_LISTA` (`Rodape.tsx`) como aviso âmbar e como motivo no rodapé, trava Salvar, Confirmar, Reabrir e as células, MANTÉM o que foi digitado e deixa Cancelar/Voltar fechar (com digitação, "Descartar alterações?"); se o produto volta à lista o aviso some e o `defasado`/"Recarregar" de sempre segue. O servidor NÃO olha o interruptor ao gravar (só confere `_cq_liberado`, com `cq_pcp_expedicao_pendente`): com o interruptor desligado e a Expedição em dia, quem barra o gravar é a tela. Testes: `cq-pcp-lista.test.ts` (a rota) e `cq-pcp-detail.test.ts` (a ficha). Regra pura em `src/lib/cq-pcp.ts` e `src/lib/cq-pcp-ficha.ts`; o servidor (`_salvar_cq_pcp_core`, `_reabrir_cq_pcp_core`, migration `999900`) é a autoridade e a tela só impede o que ele recusaria.
- **Expedição desfeita volta o CQ do PCP a pendente (migration `999920`, `fn_rebaixa_cq_pcp`).** Quando o gate `_cq_liberado` de um modelo deixa de passar (nenhum CAD dele passa) e ele tem CQ do PCP `confirmado`, o servidor grava `status = 'pendente'`, zera `confirmado_*`, marca `reaberto_em`/`reaberto_por_nome` (quem desfez, ou "Sistema") e `rev + 1`, e DEIXA as linhas (medidas) como estão; o produto sai da lista (`cqLiberado` falso) e volta como pendente, com as medidas, quando a Expedição for confirmada de novo. A função pega a trava `pg_advisory_xact_lock(hashtextextended('cq_pcp:' || modelo, 0))` ANTES de conferir o gate (a mesma do Confirmar: quem confirma e quem desfaz a Expedição se enfileiram, e o Confirmar nunca termina `confirmado` com o gate fechado; o `_salvar_cq_pcp_core` confere `_cq_liberado` DEPOIS da trava). Auditoria: 1 linha por rebaixa (`editou`, "Reabriu CQ do PCP (Expedicao desfeita)", `motivo = expedicao_desfeita`), NÃO crítica. **São 5 entradas (5 gatilhos `AFTER … FOR EACH ROW`, todos chamando `fn_rebaixa_cq_pcp`):**
  1. `trg_rebaixa_cq_pcp` — `AFTER UPDATE OF status, status_pos ON controle_qualidade` (desmarcar o Pré ou o Pós);
  2. `trg_rebaixa_cq_pcp_del` — `AFTER DELETE ON controle_qualidade`;
  3. `trg_rebaixa_cq_pcp_cad` — `AFTER DELETE ON cad` (usa `OLD.modelo_id`: na cascata do CAD o gatilho 2 não acha mais o CAD e sai sem fazer nada);
  4. `trg_rebaixa_cq_pcp_serv_ins` — `AFTER INSERT ON producao_terceirizados` (serviço novo; um pós-costura novo fecha o gate);
  5. `trg_rebaixa_cq_pcp_serv_upd` — `AFTER UPDATE OF ativo, categoria_terceirizado_id, cad_id ON producao_terceirizados`, com `WHEN` (um dos 3 mudou; são 2 gatilhos de serviço porque `INSERT OR UPDATE` não pode ter `WHEN` que leia `OLD`, e o Salvar dos serviços põe essas colunas no `SET` de todo bloco a cada vez).
  Teste: `tests/integration/cq-pcp-rebaixa.test.ts`.
- **REGRA PARA O FUTURO: todo caminho NOVO que mude uma entrada do `_cq_liberado` tem de rebaixar o CQ do PCP.** As entradas do gate são: o `status` e o `status_pos` de `controle_qualidade` (e a existência da linha), a existência do `cad`, e, em `producao_terceirizados`, o `ativo`, o `cad_id` e a `categoria_terceirizado_id` (mais a `etapa` dessa categoria, que é a exceção abaixo). Função, gatilho ou RPC nova que escreva alguma delas entra nos 5 gatilhos (ou ganha o dela chamando `fn_rebaixa_cq_pcp`) e ganha um caso em `cq-pcp-rebaixa.test.ts`; sem isso o CQ do PCP fica `confirmado` com a Expedição desfeita. **O "Lançado" (`modelos.lancado`) tem o mesmo furo do serviço pós-costura novo (pré-existente): a 999920 NÃO mexe nele** (fora do Deploy F; vai ao dono depois).
- **EXCEÇÃO REGISTRADA (decisão do coordenador, 28/dez): trocar a ETAPA de um tipo de serviço no cadastro (`categorias_terceirizado.etapa`, "Até costura" → "Pós costura", em Cadastro › Atributos › Categoria do Serviço) DEPOIS da Expedição NÃO devolve o CQ do PCP a pendente.** Quem faz essa troca reabre à mão os CQs afetados. **Motivo:** é ação rara de admin, e um gatilho em `categorias_terceirizado` mexeria nos CQs de MUITOS modelos de uma vez (uma só troca geraria muitas rebaixas e muitas linhas de Auditoria de uma vez). Custo se a escolha estiver errada: um CQ do PCP confirmado fica com a Expedição já não liberada até alguém reabrir. Está dita no Manual (PCP › CQ) e no cabeçalho da `999920`.
- **A worktree `deploy-e` NÃO pode ser apagada (nem pela Faxina) até o 71º estar no ar e conferido.** A volta do 70º (`./volta.sh` do kit do Deploy E) roda SÓ dela (`228027d1`): a `999500` editada na Tarefa 2 do Deploy F (aceita o sucessor `7bfbf743…` de `salvar_config_loja`, sem redefini-la) tem sha256 diferente do `pins.txt` do kit do 70º, e de dentro da `deploy-f` o `pins_ok` para com "999500 difere do pins.txt". Detalhe: `deploys-e-volta.md` › "Deploy F (71º)", requisito 8.
- **Ordem do banco (ida e volta; selada em 28/dez, o detalhe, os md5 e os requisitos do Passo 0 estão em `deploys-e-volta.md` › "Deploy F (71º)").** Ida: `999900 → 999910 → 999920 → SITE` (banco ANTES do site; a `999500` editada NÃO roda na ida). Volta (LIFO): SITE → `999920_down → 999910_down → 999900_down` (FREIO: nenhum dado muda; a tabela `producao_cq_pcp` e as 4 colunas `cq_pcp_*` ficam inertes). Opcionais, depois, em horário calmo: `999920_down_drop → 999900_down_drop` (o segundo apaga as medidas gravadas); o `_down_drop` da 999900 vem ANTES do `_down_drop` da 999801 (FK de loja), senão a 999801 recusa com erro cru de dependência do Postgres.
