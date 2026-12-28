# Config da Loja

> Leia ao mexer em: `/admin/configuracoes`, `salvar_config_loja`, insumos padrão da loja.

- **Config da Loja colaborativa (P-28 A, release 5, migration `20261015100000`)** — a tela deixou
  de fazer `upsert` da linha inteira de `tenant_config` ("último vence": trocar de loja/o outro
  editar zerava o que você tinha acabado de gravar noutra coluna) e passou a chamar
  `salvar_config_loja(_tenant_id, _mudancas jsonb, _base jsonb, _chave_kanban_esperada)` — RPC
  única, SEM DDL na tabela (`tenant_config` fica sem `rev`/gatilho novo; zero risco do incidente
  de 23/set), com **compare-and-set POR COLUNA**: só grava as colunas em `_mudancas`; qualquer
  outra que divergiu de `_base` desde a última leitura vira `RAISE 'conflito_versao: config_loja'
  USING ERRCODE='P0409'` (ASCII) e nada é gravado. Chave do Kanban Automático exige
  `_chave_kanban_esperada` explícito quando a mudança toca colunas do kanban (diverge →
  `chave_kanban_mudou`, P0409). Nomenclaturas grava por RPC própria, com base só dos mapas que
  mudaram. **P-122 A:** conflito no mesmo item BLOQUEIA o Salvar até resolver (igual às outras 7
  telas colaborativas). **P-123 A:** Nomenclaturas entra na mesma frente. **P-124 A:** o anel de
  presença é POR BLOCO (`data-colab-path` em cada card/seção da página, não por controle
  individual). `<ColabPresenceOverlay>` ganhou a opção `abaixoDeModal` (usada pelo 2º overlay
  dentro do dialog Nomenclaturas, que fica acima da página mas abaixo do próprio modal).
  **"Insumos padrão" da loja (R2, out/2026, `20261103174000`):** a página passa a ter **17 colunas** colaborativas (naquela data; até o 63º são 27 e desde o 64º **30**: + `loss_padrao`, `kanban_transicoes`, `revenda_kanban_transicoes`; com o Deploy E **32**: + `obrig_colunas`, `obrig_exige_envio`)
  (`COLUNAS_PAGINA` em `src/lib/config-loja-colab.ts`; a 17ª = `insumos_padrao`): coluna NOVA `tenant_config.insumos_padrao jsonb NOT
  NULL DEFAULT '[]'`, entrada na lista branca e no CAS por coluna de `salvar_config_loja` (md5 27fdf9f2; mesmo `P0409
  conflito_versao: config_loja`, DETAIL `insumos_padrao`; anel de presença `cfg:insumos_padrao` por bloco). Forma normalizada ESTÁVEL
  `[{etiqueta_id, cor_id|null, consumo}]` (3 chaves, uuid minúsculo, cor ausente/`""` = null, consumo = número JSON); a RPC RECUSA
  (P0001 PT `Lista de insumos padrão inválida: …`, nada grava) lista > **20** itens, consumo fora de 0..9999 ou com > 4 casas, consumo em
  TEXTO, par (insumo, cor) repetido, insumo/cor de outra loja. ⚠️ `authenticated` tem UPDATE de tabela em `tenant_config` (RLS = admin
  da loja): a coluna também pode ser gravada CRUA pela API fora da validação (como as outras 16) — **todo LEITOR re-filtra** (A12; ver
  "Urgentes R1–R8 › R2"). Card `InsumosPadraoCard` (Config da Loja › Planejamento; só com módulo Criação e fora do só-estoque); linha
  órfã aparece como "Insumo removido"/"Cor removida" e trava o Salvar SÓ se a lista foi tocada.

## Campos obrigatórios em 2 níveis (Deploy E, no ar desde o 70º (28/dez); regras em `campos-obrigatorios.md`)

- A Config da Loja ganha 2 partes. **Nível 1** (só super admin): o bloco "Campos obrigatórios da loja" (marcar = obrigatório; contador "N de 43 marcados") grava a tabela `tenant_config_obrig_permitidos` pela RPC `obrig_definir_permitidos`, fora de `salvar_config_loja`; "quem salva por último vale" e a lista só atualiza na tela ao reabrir. **Nível 2** (quem acessa a Config da Loja): em cada kanban, a coluna a partir da qual os campos marcados passam a valer (o botão "Exigir campos obrigatórios a partir daqui", com a frase escrita a partir de 768px e só o ícone abaixo disso, UM por kanban, na linha da coluna em "Status do Kanban" e em "Fluxo de Revenda"; a coluna ligada mostra "Ligado — a partir daqui" e as seguintes "incluída"; Reprovado e coluna fora do fluxo não têm o botão) e, se a loja quiser, uma coluna PRÓPRIA por campo, separada por fluxo (próprio/PP × comprados; os seletores não oferecem o Reprovado, aceitam coluna manual, R6, e não têm "Não exigir": o 1º item é "Seguir o kanban (a partir de <coluna>)"), e o liga/desliga do envio ao PCP (`obrig_exige_envio`, nasce ligado). Os dois valores gravam por `salvar_config_loja` (colunas `obrig_colunas` e `obrig_exige_envio`, com base/versão e `P0409` como as outras), com autor e hora na Auditoria. **Ponto de partida do kanban (999500):** `obrig_colunas` aceita também a chave `inicio` = `{proprio?: coluna, comprado?: coluna}` (objeto só com essas 2 chaves, cada valor um texto não vazio, no máximo um por kanban; desligar = omitir a chave; qualquer outra forma = `P0001 obrigatorios_config_invalida: inicio`). A coluna própria de cada campo vence o `inicio`; detalhes e invariantes em `campos-obrigatorios.md`. **Só a lista "Fluxo de Revenda" (módulo Produto Acabado) tem o botão dos comprados:** loja só com Produto Importado não a tem e usa a coluna própria de cada campo. O botão aparece mesmo com a lista do super admin vazia (nada é exigido nesse caso). O botão grava no Salvar da página (`data-colab-path="cfg:obrig_colunas"`), não por RPC própria.
- Coluna escolhida que sumiu do quadro: a exigência fica sem efeito e a Config mostra o aviso (nunca cai para outra coluna). Subcategoria 2 em categoria que não usa: o aviso da própria Config. A tela lê a config direto (`useObrigConfig`): o freio de uma loja é esvaziar a lista dela.

## Card nasce direto no Desenvolvimento (Deploy E, parte c / E4, no ar desde o 70º (28/dez); `20261231999700`)

- Card **"Nascer direto no Desenvolvimento"** (`CardNasceDesenvolvimentoCard`, `data-colab-path="cfg:nasce_dev"`, visível com `blocos.statusKanban`), logo abaixo de "Formato da REF": 3 interruptores independentes por tipo de produto — **PP** (`nasce_dev_pp`, Produção Própria / `origem = 'interno'`), **PA** (`nasce_dev_pa`, Produto Acabado / `origem = 'revenda'`, visível com `modules.produto_acabado`) e **PI** (`nasce_dev_pi`, Produto Importado / `origem = 'importado'`, visível com `modules.produto_importado`), todos `boolean NOT NULL DEFAULT false` em `tenant_config` (a página passa a ter **35 colunas** colaborativas em `COLUNAS_PAGINA`, e a lista branca de `salvar_config_loja` passa a 37; validação `P0001 nasce_dev_config_invalida: <coluna>`; CAS `P0409` por coluna e Auditoria Sim/Não nativos).
- **Regra única no banco (`trg_modelo_00_nasce_dev`, `BEFORE INSERT ON public.modelos`):** quando a chave do tipo está ligada na loja e o card não nasce `reprovado` nem já enviado, o `INSERT` preenche `ordem_criacao_enviada = true`, `ordem_criacao_enviada_at = created_at`, `status_planejamento` (`'aprovado'` fica, demais viram `'planejado'`) e `status_desenvolvimento` na **1ª coluna ativa (não reprovado)** do fluxo daquela origem (`status_kanban` para PP; `revenda_kanban_colunas`/`status_kanban` para PA/PI), cobrindo todas as 10 portas de criação. `fn_modelo_ref_auto()` segue intocada (`6d68b20b…`): em PA/PI a sombra `ref_auto` é populada a partir da `ref` do produto (ou gerada pela regra oficial de comprado se o card nasceu direto pelo Sheet sem espelho prévio, repassando a mesma `ref` na auto-criação do espelho em `usePlanejamentoSave.ts`), sem consumir contador extra. A meta `grades_programada` congela na 1ª onda de grade do card nascido no Desenvolvimento (`trg_grade_programada_nasce_dev`, `AFTER INSERT ON modelo_grades FOR EACH STATEMENT`), mantendo `NULL` em variantes adicionadas depois (paridade F5-2). Desenho: `docs/superpowers/specs/2026-12-26-card-nasce-desenvolvimento-design.md`.
