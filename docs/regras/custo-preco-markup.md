# Custo, preço e markup

> Leia ao mexer em: custo previsto/real, `preco.ts`, fechamento de custo/preço, markup avançado.

15. **Custo previsto derivado no servidor (release 8, contas certas C; plano `.superpowers/sdd/2026-09-30-contas-certas-cd/plan-cd.md`)** —
    `modelos.custo_peca_previsto`, `custo_tecido/forro/entretela/aviamento_total` e o `custo_previsto` das linhas do BOM
    (tecido/aviamento/etiqueta) de `origem='interno'` são calculados NO BANCO (`20261019300000_custo_previsto_servidor.sql`);
    o front (C3) **não manda mais** esses campos — `trg_modelo_custo_derivado` (BEFORE UPDATE em `modelos`, `WHEN` OLD×NEW)
    **reverte** gravação do cliente neles (só passa com a GUC `app.custo_sistema='on'`). **Fila + processador:** os gatilhos de
    ficha/preço (`trg_custo_fila_*`, um por evento, `FOR EACH STATEMENT` com transição; em `modelos` por linha com `WHEN`)
    enfileiram em `custo_recalculo_fila` (RLS sem policy, `REVOKE ALL`); o **CONSTRAINT TRIGGER adiado**
    `trg_custo_processar_fila` roda no COMMIT (`fn_custo_processar_fila`): orçamento de **3 s contados de
    `statement_timestamp()`**, lotes de **25** cards, `SKIP LOCKED` (nunca espera trava), linhas travadas em `ORDER BY id`;
    o que sobra **fica na fila** e o **WARNING (ASCII) nunca aborta o COMMIT do usuário**; o `DELETE … RETURNING` fica DENTRO do
    bloco protegido (R1: nunca perde recálculo; lote falhou → card a card, cada um com sub-bloco EXCEPTION); card que falha
    **5 vezes** (`tentativas`) para de ser tentado sozinho e segue na fila; **rearme** na próxima edição real do card
    (`_custo_enfileirar`: `criado_at = clock_timestamp()`, `tentativas = 0`, só se a linha não foi escrita por ESTA transação
    — `xmin` — ou já falhou; o gatilho adiado escuta INSERT e `UPDATE OF criado_at`). O aplicador
    (`_custo_recalcular_modelos`) liga `app.custo_sistema='on'` e **RESTAURA** o valor anterior ao sair. **Cálculo:**
    `_custo_calcular` espelha `recomputeBlock`/`recomputeAviamento`/`recomputeEtiqueta`/`pecaCom` (TS só alimenta a prévia ao
    vivo do Sheet; o valor que vale é o do servidor); anti-drift com tolerância **0,01** por linha (caso do meio centavo: preço
    1,005 → SQL 1,01, TS 1,00, documentado); `custos_adicionais[].valor` = número, string numérica ou 0 (R-CD6). Consulta de
    preço **SEMPRE filtrada pela loja do modelo** (M3, nunca por id solto). **RC1:** `_precos_tecido_congelado_core(_modelo,
    _tenant)` + wrapper JWT (preço do tecido pela OC vinculada congelada, agora também chamável pelo servidor). **Congelar
    (P-169 A, R-CD1):** mudança de preço de catálogo (`artigos`, `aviamentos`, `etiquetas`, `variantes_etiqueta`,
    `ocs_tecido_itens`) **pula** o modelo cuja `cad.enviado_corte` (EXISTS no 1 CAD por modelo); editar a ficha (linhas do BOM,
    `modelo_tecido_variantes`, `modelo_tecido_oc_links`, `modelo_servico_mo`, `custos_adicionais`/`origem`) recalcula o
    **modelo INTEIRO com os preços de HOJE** — inclusive card já cortado (R3, aviso ao dono); reverter o corte
    (`enviado_corte` true→false) **re-enfileira**. **Autor da auditoria** (`fn_audit`) = quem disparou a transação (quem mudou o
    preço do artigo aparece como autor dos N cards — R-CD5); só a correção única sai como "Sistema". Toda escrita do aplicador
    usa `IS DISTINCT FROM` (obrigatório: UPDATE sem mudança real sobe o `rev` à toa — antes da T5 da Modularidade, 1× por
    linha do BOM; desde ela, 1× por transação). **Revenda/importado NÃO são tocados** (o previsto deles vem dos ramos próprios de
    `_custo_unitario_modelos_core`). Limite consciente (R-C1c): UPDATE do cliente só de `custo_previsto` de uma linha não é
    recalculado até a próxima edição do card. **Correção única (P-166 A):** `20261019310000_custo_previsto_backfill.sql` só
    cria `_custo_backfill_rodar(_aprovado jsonb, _hash text, _n int)` (+ `_custo_previa_lista`/`_custo_lista_hash`/
    `_custo_lista_canonica`) e a tabela de backup `_bkp_custo_previsto` (modelos + linhas do BOM, antes/depois por lote); NÃO
    recalcula sozinha. Só roda com a **lista aprovada pelo dono** (linhas do `passo0-cd-lista-canonica-<ts>.txt`, gerada pelo
    kit SOMENTE-LEITURA do Passo 0-CD a partir de `supabase/consultas/custo_previa_lista.sql`; hash = `hash_lista` do kit),
    em `BEGIN; SET LOCAL app.confirmo_recalculo_custo='sim'; SELECT _custo_backfill_rodar(...); COMMIT;` (R-C2c). Conferência
    R-CD7: hash/`n` errados, id fora da aprovada ou `antes`/`depois` divergente abortam (P0001 ASCII); modelo **enviado ao corte
    depois da aprovação é PULADO e relatado** (R-C2b; os cortados não entram na correção, R-CD2). **Ordem das travas**
    (R-C2a): SHARE nas tabelas de preço/corte PRIMEIRO, depois SHARE ROW EXCLUSIVE em `modelos`/BOM (evita deadlock com o
    gravar de preço); o kit repete em 40P01/55P03, em horário calmo. **Volta (R2):** site primeiro; `300000_down_neutraliza`
    (só `CREATE OR REPLACE`, sem trava) → `300000_down` (`DISABLE TRIGGER` + neutraliza + restaura `precos_tecido_congelado`;
    **sem DROP**) → `300000_down_drop` SEPARADO (DROP TRIGGER prende ~23 tabelas auth/storage/realtime até o COMMIT —
    `supautils.policy_grants`; transação curtíssima, horário calmo); `310000_down` derruba as 4 funções mas **MANTÉM
    `_bkp_custo_previsto` e os valores gravados**; devolver os custos antigos é passo explícito à parte
    (`supabase/rollback/20261019310000_custo_previsto_restaurar.sql`, só com decisão do dono; pode deixar uma linha do BOM
    fora de passo com os totais até a próxima edição — inofensivo, R-C2d).
    **Insumo vinculado a UM tamanho no custo e na baixa (R1, out/2026; `20261103171000`/`172000`/`173000`; regra e helpers no bloco
    Cadastro › Insumos):** TODA conta que antes usava "consumo × grade TOTAL" para insumo passa a usar os helpers da `170000` — insumo
    sem vínculo = idêntico ao de hoje (fator 1; diff-validado byte a byte nas 7 lojas da cópia), vínculo = consumo × peças DAQUELE
    tamanho. (1) **Custo PREVISTO rateado (A3):** `_custo_calcular` usa `consumo × _insumo_fator_custo(...)` = preço × consumo × (1+perda)
    × (peças do tamanho ÷ grade total do modelo); grade vazia ⇒ fator 1 (custo cheio, como hoje, até existir grade); tamanho fora da
    grade ⇒ 0. (2) **Fila:** `fn_custo_fila_preco` enfileira também ao mudar `tamanho_vinculado`/`formato_tamanho` do insumo e o `tamanho`
    de `variantes_etiqueta`; **`fn_custo_fila_grade`** (3 gatilhos AFTER STATEMENT em `modelo_grades`, `trg_custo_fila_grade_ins/upd/del`)
    enfileira o card interno COM insumo vinculado quando a grade muda (só linha que mudou de verdade; ≤1 card por Salvar — o 2º
    enfileiramento da mesma txn não rearma) — ambos chamam `_custo_enfileirar(…, true)`: **o CONGELADO vale (A4): card já enviado ao
    corte NÃO é movido** por mudar vínculo/grade (ficou com o rateio antigo; é o R-CD1). (3) **Custo REAL (A5):** `_custo_unitario_modelos_core`
    (CTE `mat`, soma de `cad_etiquetas`) rateia pela grade do CAD (`_grade_mapa_cad(cad, true)`, real senão planejada por linha; total =
    o MESMO da coluna `grade`); só muda a chave `real` de card cortado com insumo vinculado, e sempre para MENOS ou igual. (4) **Baixa de
    estoque da revenda:** `_estoque_etiqueta_core` (`baixa_revenda`) por peças recebidas do tamanho; `_receber_oc_p_acabado_core`
    materializa `cad_etiquetas` pela mesma regra (sem baixa em dobro depois do "Enviar para PCP"). (5) **Explosão/Fichas/Sheet:**
    `quantidade_planejada`/`quantidade_enviar` do `cad_etiquetas` (`montarCadPayload` + `tamanhoPorEtiquetaDe`), Explosão (chip "Só tam. M",
    aviso âmbar fora da grade, "a enviar" gravado vale — A6) e impressões (UMA linha por insumo vinculado). **Revenda/importado: o
    PREVISTO no TS usa fator 1 (A7 — a grade cor×tamanho do comprado mora em `useGradeComprado`, fora do `useFichaBom`); o servidor
    (baixa/materialização) segue a regra.** ⚠️ **A6 — SEM retroatividade:** `cad_etiquetas.quantidade_enviar` já gravado não muda ao ligar o
    vínculo; o 1º Salvar do Sheet num CAD AINDA NÃO enviado ao PCP regrava `cad_etiquetas` (o "a enviar" manual é refeito — até o 63º; desde o 64º, com a chave da 450000 ligada, o Salvar devolve a conferência por par: ver "Deploy 64º" › (a)); depois de
    "Enviar para PCP" a trava impede. Limites: `_grade_mapa_cad` usa a grade PLANEJADA nas linhas de `cad_grades` com
    `grade_total_real` NULL (CAD de revenda com variante que saiu antes da 2ª OC pode contar células a mais); CAD cortado cujo
    `grade_total_real` ≠ Σ do mapa (legado; 20 de 485 na cópia, todos não cortados) subestima/superestima o `real` do insumo vinculado.
    Em `_custo_calcular` os helpers (`SET search_path`, não inlináveis) rodam por linha de insumo mesmo sem vínculo (medido: < 0,5 s nas 7
    lojas; orçamento do processador 3 s/lote de 25). Anti-drift: fixtures `GRADE_FATOR`/`CASOS_ETIQUETA_FATOR`/`CASO_MODELO_FATOR` em
    `tests/fixtures/custo-bom-casos.ts` (TS `recomputeEtiqueta(r, map, fator)` ⇄ SQL; `custo-bom-antidrift` + `custo-previsto-servidor` (h)).
    O `custo_previsto` ao vivo do Sheet é só prévia (o do servidor vale).

- **Custo e preço (Achados MÉDIOS + LEVES, out/2026):** R16 / P-186 A, custo REAL do modelo interno CORTADO, M.O. POR SERVIÇO: serviço com bloco EXTERNO ativo de
  bruto (preço × qtd enviada) > 0 conta o LANÇADO, somando o LÍQUIDO (bruto − desconto + multa; pode ser 0); serviço sem esse bloco
  (inclusive costura/oficina INTERNA) conta a M.O. PREVISTA; "Geral (legado)" sai só se um lançado sem linha própria a substitui;
  bloco inativo/vazio não conta. Modelo interno NÃO cortado: real = previsto. P-187 A:
  parcela de complemento. P-188 A: insumo por tamanho. L8: insumo somado UMA vez; o preço de revenda/importado segue a BOM de
  insumo; P-207 A: regras de cotação, no produto e na OC de importado, só quando há valor de compra. L9: a OC de aviamento
  guarda o preço, pré-preenchido da cor e depois do preço geral (P-206 A / P-216 A); cor obrigatória com 2+ cores quando a
  linha é editada (P-208 A).

- **Fechamento de custo/preço + trava estrutural (50º; spec `docs/superpowers/specs/2026-12-03-fechamento-custo-preco-design.md`;
  `20261221100000..170500`):** 3 selos no Sheet do Planejamento (`FechamentoBarra.tsx`, lógica pura `src/lib/fechamento.ts`): Custo ·
  Preço varejo · Preço atacado, com Fechar/Reabrir. Colunas `modelos.{custo,preco_varejo,preco_atacado}_fechado_{em,por_nome}` (nome em
  texto, SEM FK; "fechado" = `*_em IS NOT NULL`; CHECK de par). RPCs `fechar_custo`/`reabrir_custo`/`fechar_preco`/`reabrir_preco`
  (permissões `criacao_planejamento:fechar_custo`/`:fechar_preco`; admin NÃO fura, super sim); custo antes do preço (`custo_nao_fechado`),
  reabrir custo reabre os 2 preços, fechar com o card na fila de custo = `custo_pendente`. Trava À PROVA DE API: gatilho
  `trg_aab_custo_fechado` nas 7 tabelas de composição (critério `auth.uid()`, atravessa DEFINER; passa sem JWT e com
  `app.custo_sistema='on'`), `trg_aab_seg_fechamento` (colunas `*_fechado_*` só pelas RPCs: `fechamento_so_por_rpc`), `preco_fechado`
  no gate de preço e nas RPCs de preço do comprado; card de custo fechado não é recalculado por preço de catálogo (congela).
  **Volta LIFO:** SITE → `170500_down` → `170000_down` → (`161000_down_drop` opcional) `160000_down` → `150000_down` → `140000_down`
  (freio sem trava; neutraliza os gatilhos) → `130000_down` → `120000_down` → `110000_down` → `100000_down` (DESTRUTIVO: recusa com card
  fechado salvo `SET LOCAL app.confirmo_apagar_fechamento='sim'`); `_down_drop` de `141000`/`120000` separados (DROP TRIGGER prende
  auth/storage).
- **Markup avançado (51º; spec `docs/superpowers/specs/2026-12-04-markup-avancado.md`; `20261222100000..120000`):** modo por loja
  `tenant_config.markup_modo` (`simples` padrão = markup da Linha, como antes | `avancado`), gravado por `salvar_config_loja`. Tela própria
  `/cadastro/markup` (página `cadastro_markup`, `MarkupMatrizPage.tsx`): arquitetura por escopo (coleção | coleção+subcoleção | mês/ano)
  × combinação de 6 dims, tabelas `markup_arquitetura`/`markup_faixas` (cliente só lê; grava `markup_arquitetura_salvar`, estado
  completo por escopo) e leitura `markup_matriz`. No avançado o Sheet troca a sugestão ,90 pela sugestão da combinação
  (`useSugestaoMarkup.ts`; sem arquitetura = markup da Linha). **Volta LIFO:** SITE → `120000_down` → `110000_down` (DROP TABLE: perde as
  arquiteturas, exige `app.confirmo_apagar_markup_arquitetura='sim'`, horário calmo) → `100000_down` (devolve `salvar_config_loja` md5
  08382539; a coluna fica) → `100000_down_drop` opcional.
- **Preço e Custos sem "Consumo de tecido" (Deploy C):** a linha "Consumo de tecido" saiu inteira de `PrecoTabela.tsx` (e `PlanejamentoDetail.tsx` não usa mais `consumo_tecido`/`tecidoMaisCaro` na estimativa). A base do custo de tecido é sempre a soma dos tecidos da ficha (previsto) ou do CAD (real); `custoSimulado` em `src/lib/preco.ts` e `limparCustoSim` em `helpers.ts` seguem compatíveis com registros legados sem alterar o banco. Teste: `tests/unit/preco-tabela-sem-consumo.test.ts`.

## E2: custo fechado × grade do comprado (Deploy E, parte d, no ar desde o 70º (28/dez))

O espelho da grade (produto↔card, `produto-acabado-importado.md`) passa por `_e1_grade_gravar` e herda `trg_aab_custo_fechado`: com o custo do card fechado, mudar a grade pelo produto ou pelo card é recusado. Já a OC (E-d3) continua editável com o custo fechado, MAS a grade dela não chega ao produto nem ao card até o custo ser reaberto; ao reabrir, a OC passa a valer na hora e reabrir NUNCA é barrado pela grade (`oc-varios-produtos.md`, item 6). O acerto da ida roda sem login e portanto NÃO é barrado por preço fechado: o Passo 0 lista os preços que ele mudaria (`deploys-e-volta.md`, procedimento 3).
