# Cadastros, Importar Dados e NCM

> Leia ao mexer em: `/cadastro/*`, fornecedor, tecidos, aviamentos, insumos, importação por planilha e de fotos.

- **cadastro**: atributos (categorias tecido/aviamento/material/subcategoria, linhas,
  categorias de serviço fixas Corte/Oficina), colaboradores, servicos, tecidos
  (+variantes), aviamentos. **Fornecedor** (cadastro Tecido/Aviamento + OC Tecido/Aviamento):
  dropdown ÚNICO `FornecedorSelect` (`src/components/shared`) lista **empresa (direto)** E cada
  **representante** dela — grava `(empresa_id, representante_id)`. Filtra empresas por `tipo='material'`
  + categoria de fornecedor casada por **TOKEN flexível** (`src/lib/fornecedor-categoria.ts`:
  normaliza sem acento/minúsculo + substring; `FABRIC_TOKENS` inclui `artigo`) — NÃO casar o nome
  exato da categoria (é texto livre por loja; hard-coded `["Tecido"...]` sumia quando a loja renomeava).
  `artigos`/`aviamentos` têm `representante_id` (FK `representantes`).
  **Insumos › "Vincular a um tamanho" (R1, out/2026, `cadastro.etiquetas.tsx`):** coluna NOVA `etiquetas.tamanho_vinculado` (texto =
  chave EXATA de `tamanhos_grade`, ex. `"40|M"`; NÃO a legada `etiquetas.tamanho`, que continua sem leitor — a ligação dela é a
  correção única 170500, ver "Urgentes R1–R8"). Switch + Select do tamanho. **Regra "sem tamanho" (A2):** o vínculo só vale em insumo
  com formato `nenhum` OU sem nenhuma variante com tamanho (mesma regra da Ficha/`ce_sem`); nos demais é IGNORADO pelos helpers e o Salvar
  do cadastro o limpa; Switch ligado sem tamanho escolhido = recusa na tela. **Fonte única TS ⇄ SQL:** `src/lib/insumo-tamanho.ts`
  (`tamanhoEfetivoInsumo`, `pecasDoInsumo`, `fatorCustoInsumo`, `vinculoDisponivel`, `tamanhoVinculadoParaSalvar`, `mapaTamanhoVinculado`)
  ⇄ helpers `_insumo_tamanho_efetivo`/`_insumo_pecas`/`_insumo_fator_custo`/`_insumo_tamanho_de`/`_grade_mapa_modelo`/`_grade_mapa_cad`
  (`20261103170000`; INVOKER, REVOKE dos 3), anti-drift pela fixture `tests/fixtures/insumo-tamanho-casos.ts` (`CASOS_INSUMO_TAMANHO`,
  31 casos — mexeu na regra, mexe nos dois lados e na fixture). Peças = células da grade DAQUELE tamanho (chave exata; célula 0 conta como
  fora da grade); tamanho fora da grade = 0 + aviso âmbar. Não reimplementar: todo consumidor de insumo chama os helpers (ver inv. 15).
- **Importar Dados — duplicatas + Keywords (nov-dez/2026; `/cadastro/importar`; plano `docs/superpowers/plans/2026-11-27-importar-duplicatas.md`,
  migrations `20261218100000` Produto/Modelo + `20261218110000` Tecido, inversos em `supabase/rollback/`):** a análise passa a IDENTIFICAR o item que
  já existe — `src/lib/import/identificar.ts` (puro): nome por `normNomeImport` ≡ SQL `_import_nome_norm` (`nome-norm.ts`, anti-drift
  `tests/integration/import-nome-norm-antidrift.test.ts`), código, REF (também `ref_auto` do card), SKU, REF do fornecedor e código da variante (este
  SÓ identifica o ITEM quando é único no cadastro; sozinho = decisão padrão PENDENTE); parecido = fuzzy (aviso, nunca decide sozinho; dígitos
  diferentes nunca são parecidos); `duplicadosNaPlanilha` (mesmo SKU/REF/nome em 2 linhas = os dois ficam pendentes). A DECISÃO é por entidade
  (`src/lib/import/decisao.ts`: `criar | complementar{alvoId} | criar_novo | pular | pendente`; padrão: Novo = criar, Já existe = complementar, Conflito/duplicado/só
  código de variante = pendente); **"Não importar" existe em todo item** e o Confirmar só trava por PENDÊNCIA (tudo "Não importar" confirma e gera a
  planilha de fora). **RPCs** `importar_produto_linha`/`importar_modelo_linha` ganharam `_alvo_id`/`_criar_novo` e `importar_tecido_linha` `_criar_novo`
  (todos DEFAULT — chamada antiga segue valendo; **banco ANTES do site**); alvo de outra loja/tipo/inexistente ou alvo+criar_novo = `P0001
  import_alvo_invalido: <produto|modelo|tecido>`. **Aviamento/insumo NÃO criam novo com nome igual** (nome único no banco; a tela pede renomear).
  **Complementar NUNCA troca o nome** do item existente (Produto e Modelo; nome da planilha só vale ao CRIAR) e o **Modelo existente passa a
  COMPLEMENTAR** (antes só dava 'inalterado'; com alvo devolve `complementado` sem escrever se nada mudou — o `rev` não sobe; preço no complementar
  passa pelo gatilho `fn_modelo_preco_venda_gate`, 42501 sem permissão). **Vazio NÃO apaga:** `ncm`/`tamanho_tipo` ("Tamanho em")/`keywords`
  ausentes, `""` ou só espaços MANTÊM o do cadastro (`cabecalhoParaRpc` também tira `keywords` igual ao padrão da loja); `keywords` entra na planilha
  de Produto/Modelo (coluna do template) e a trava da Integração vale (`42501 integracao_travado: keywords|ncm` no complemento que MUDA o campo).
  **Planilha dos itens de fora** (`src/lib/import/fora.ts`, `montarPlanilhaFora`): pulado/erro/variante recusada/módulo desligado entram com a coluna
  "Motivo" (ignorada no reimport) no formato do template, já com as edições da análise; criado/complementado/inalterado não entram. Testes:
  `tests/integration/importar-duplicatas.test.ts` (inclui o ponta a ponta "reimportar a mesma planilha"), `tests/unit/import-*`. ⚠️ Passo 0 do deploy:
  md5 vivos de `importar_produto_linha`/`importar_modelo_linha`/`importar_tecido_linha` = os "ANTES" das migrations (a guarda recusa) e
  `datlocprovider` do banco (o anti-drift do nome foi provado contra o ICU; em libc NBSP/sigma podem diferir — só exibição). **Volta LIFO:**
  SITE → `20261218110000_down` (tecido; ANTES do `20261210110000_down`, sem guarda criaria overload ambíguo) → `20261218100000_down`, ambos ANTES dos
  `_down` das keywords `20261217*`; nenhum dado gravado volta sozinho.
  **Fase B (migration `20261219100000_importar_campos_produto_modelo`, JÁ NO AR no banco — por baixo de `20261221170000` Fechamento [produto `93b5aab5`] e `20261231140000` E1 grade [modelo `368d278e`]; `_down` histórico sai em LIFO DEPOIS desses dois e ANTES do `20261218100000_down`):** a tela
  aceita a planilha do Exportar (`detectarFormato` + `export-adapter.ts`; só produtos, interno descartado), casa por REF e a importação de produto/modelo grava
  preço (comprado = preço FIXO, nunca `modelos.preco_venda` direto)/preço anterior/peso/dimensões/título/descrição; vazio NÃO apaga. Comparação antes→depois
  (`comparar.ts`, "Ver comparação" na análise; custo/fluxo/grade/Status/Lacrado/Lançamento/Molde/Versão = "Não alterável"): `cabecalhoParaEnvio` só envia o que difere do EFETIVO — título/preço anterior/keywords
  herdados que o Export traz resolvidos NÃO viram literal (reimportar sem editar não muda nada nem sobe o `rev`). Testes: `tests/integration/importar-fase-b-e2e.test.ts`, `tests/integration/importar-campos-ampliados.test.ts`.
  **Fase C (SÓ front — reusa `shooting_definir`):** reimportar o Export também grava o **shooting por COR** (colunas Shooting/Data de shooting; a cor casa com a variante e a `ordem` sai do
  CADASTRO, não da planilha) nos itens que já têm Controle de Qualidade; só as cores que diferem do atual, num passo À PARTE da gravação do produto (`shooting-envio.ts`). Item **sem CQ**: produto grava e o relato
  mostra "shooting ignorado: sem Controle de Qualidade" (âmbar; NÃO muda o status do item nem entra na planilha "itens não importados"). Comparação mostra "Shooting (cor)"/"Data de shooting (cor)" (atual → novo; sem CQ = "não alterável (motivo)").
- **Importar Dados — Fotos por cor (dez/2026; aba própria de `/cadastro/importar`, sem planilha; plano `docs/superpowers/plans/2026-12-09-importar-fotos-por-cor.md`, migration
  `20261227100000_modelo_variante_foto_preencher.sql` + `supabase/rollback/20261227100000_modelo_variante_foto_preencher_down.sql`):** modo PRÓPRIO em `src/lib/import/fotos-cor/` + `src/components/importar/fotos-cor/` — **NÃO usa registry, engine nem foto-match** do modo planilha; só aparece p/ quem
  edita `importar` + Criação + Planejamento OU Desenvolvimento (`podeImportarFotosCor`). Catálogo montado NO NAVEGADOR (`catalogo.ts` = `sku-montar.ts` sem `tamanho` + leitura da loja; SKU calculado AO VIVO, nunca o gravado no card), preso ao Exportar
  nível "Até cor" pelo anti-drift `tests/integration/fotos-cor-catalogo-antidrift.test.ts`. **Casamento B'** (`casar.ts`): o nome (sem extensão) COMEÇA pelo SKU até a cor e o resto é fim, separador ou
  tamanho da loja; cauda colada que não é tamanho = "sem SKU"; SKU repetido em 2+ produtos e produto reprovado não recebem. **Grava** foto a foto (`gravar.ts`): `comprimirImagem` + `uploadFile` + RPC
  `modelo_variante_foto_preencher` (SÓ cor vazia → `gravado|ja_tinha`, nunca sobrescreve; a ida confere o md5 `92ac7a0c` do `_modelo_variante_foto_salvar_core`); falha de rede (sem `code`) e resposta 2xx inesperada NÃO apagam o arquivo
  enviado (R21); arquivo que a compressão devolve como veio só sobe com assinatura JPEG/PNG/WEBP (HEIC renomeado não sobe); 0 bytes = "Não é uma imagem". **Arrastar e soltar** (fotos ou PASTA em qualquer ponto da tela): listeners no `window` (`dragenter/over/leave/drop/end`, registrados 1×, fase/`readOnly` lidos por ref), SÓ na fase `vazio` e sem somente leitura — nas outras fases o drop é ignorado mas cancelado (`preventDefault`: o navegador não abre a foto) e arrasto que não é de arquivos nem é tocado; pasta lida recursivamente por `webkitGetAsEntry` em `src/lib/import/fotos-cor/soltar.ts` (`arquivosDoDrop`: captura SÍNCRONA da lista antes do 1º `await`, ignora lixo de sistema, para ao passar de 500) e entra por `receberArquivos`, o MESMO caminho do seletor. Testes: `tests/unit/fotos-cor-*`, `tests/fixtures/fotos-cor-casos.ts`, `tests/integration/modelo-variante-foto-preencher.test.ts`. **Deploy SEPARADO, banco ANTES do site** (2 funções novas, sem
  trava de tabela; site novo + banco velho = o Confirmar falha por função inexistente); volta SITE → o `_down` (só apaga as 2 funções; LIFO: ANTES do `20261206100000_down`, que derruba a tabela). No ar desde o 57º deploy (10/dez).

- **NCM só 8 números (59º; `20261229100000..130000`):** gatilho `trg_ncm_digitos` (`fn_ncm_oito_digitos`) em `modelos`/`artigos`/`aviamentos`:
  tira o que não é número e RECUSA o que não fecha 8 (`P0001 ncm_invalido: precisa ter 8 numeros`, DETAIL `<tabela> <id>`); vazio = NULL;
  valida SÓ quando o NCM muda (valor antigo inválido não trava o resto do registro nem a trava da Integração). Tela: `src/lib/ncm.ts`
  (`filtrarNcm`). `110000` = correção única do legado com backup `_bkp_ncm_digitos` (travados na Integração e o que não fecha 8 ficam de
  fora); `120000` = NCM do exemplo da API; `130000` = Replicar do Plan. Tecido copia o NCM só se válido (nunca aborta o lote). **Volta
  LIFO:** SITE → `130000_down` → `120000_down` → `110000_down` (devolve só quem segue igual ao "depois"; usa `app.ncm_sistema='on'`) →
  `100000_down` (FREIO: função vira passa-direto, sem trava) → `100000_down_drop` opcional (DROP dos 3 gatilhos, exige a função neutra).

- **Cor apelido › Tonalidade (Deploy C Item 2; `20261231820000_cores_apelido_tonalidade` + `20261231830000_tonalidade_exportar_relatorio`):**
  coluna `cores_apelido.tonalidade` (`text NULL`, CHECK `claro | medio | escuro`; rótulos `Claro`, `Médio`, `Escuro` em `src/lib/tonalidade.ts`).
  Gatilho `trg_cores_apelido_tonalidade` (`fn_cores_apelido_tonalidade`, BEFORE INSERT OR UPDATE): exige não-nulo no `INSERT` (`P0001 tonalidade_obrigatoria: ...`, traduzido em `erro-mensagem.ts`) e no `UPDATE` permite manter `NULL` em registro antigo já vazio (ou preenchê-lo), mas impede limpar para `NULL` quem já tem tonalidade. Tela `/cadastro/atributos` (aba Cor apelido, `AttributeTab` `extraEnum.requiredOnCreate`) exibe na tabela/card/busca, exige no criar e preserva vazio em legado na edição. Auditoria `audit_cores_apelido` cobre automaticamente. `MAPA_EXPORT` em `src/lib/import/export-adapter.ts` mapeia `"Tonalidade": null` (somente leitura, evita aviso de coluna desconhecida ao reimportar planilha do Exportar). **Volta LIFO:** SITE → `830000_down` → `820000_down` (FREIO: neutraliza o gatilho sem trava de tabela) → `820000_down_drop` opcional em horário calmo (exige `SET app.confirmo_apagar_cores_apelido_tonalidade = 'sim'` se houver dados).

- **Códigos SKU automáticos de 2 caracteres + unicidade nos 3 cadastros (Deploy D Item 0; `20261231920000_codigos_sku_auto_2chars_unicidade`):**
  Fornecedores (`cadastro.servico.tsx`) e Cor apelido (`cadastro.atributos.tsx` › `AttributeTab` `extraText.autoCodigo2`) usam `maxLength={2}`, mostram prévia do próximo código livre (`src/lib/codigo-sku-auto.ts`: `00..99 → A0..Z9 → AA..ZZ → 0A..9Z`, 1.296 combinações) quando vazio ao criar (fonte oficial atômica no servidor com `pg_advisory_xact_lock`), validam `<= 2` chars e alertam/bloqueiam duplicidade na loja mostrando o nome de quem já usa (também traduzido em `erro-mensagem.ts`). Cor base (`cores`) segue manual e ganha a mesma validação de unicidade por loja. **Decisão fechada do dono:** **PROIBIDO** botão de reorganizar/regerar em massa ou backfill automático — o ajuste de códigos antigos é manual, um por um, e legado de 3 caracteres (ex.: `cores_apelido`) não trava ao editar outros campos sem alterar `sigla_sku`. Detalhes da migration e volta LIFO em `docs/regras/ref-e-sku.md`.

## Campos obrigatórios no Importar dados (Deploy E, no ar desde o 70º (28/dez); R7; `campos-obrigatorios.md`)

- **Criar** item novo não leva a trava. O Importar "complementar" (`importar_modelo_linha` com `_alvo_id`; `importar_produto_linha` em produto existente que já tem card) leva a **trava dura por linha**, sem a regra 3: a planilha tem de trazer todos os obrigatórios que faltam naquele card. A linha recusada vira erro DAQUELA linha no relatório e as outras gravam. Lista tipo Excel do Planejamento: trava dura (os dois caminhos).

## Id de cadastro de outra loja é recusado (Deploy E, parte (b) segurança, no ar desde o 70º (28/dez); `20261231999801`, `999802`)

- Card, produto (Acabado e Importado) e as variantes dos dois NÃO aceitam id de cadastro de outra loja (cor, cor apelido, grupo, categoria, subcategorias, empresa, representante, coleção, linha, mix…): recusa `P0001 loja_diferente: <coluna>`, a MESMA para id de outra loja e id que não existe (sem oráculo), por QUALQUER caminho (RPC, Importar dados, Replicar, UPDATE direto), porque a trava é gatilho de tabela. A tela traduz em `erro-mensagem.ts` ("Esse item é de outra loja e não pode ser usado aqui. Recarregue a tela e escolha de novo."). Lista dos 40 pares (41 com o Deploy F, 71º, em construção, ⚠️ TROCAR NO DIA DO DEPLOY: `producao_cq_pcp.modelo_id`, a 7ª tabela coberta; 7 tabelas, 47 FKs de coluna única) e a regra "FK nova de card/produto para cadastro entra no gatilho": `seguranca.md`.
- Cadastro novo ligado a card ou produto por FK: o par entra no gatilho (a catraca `seg-b-loja-fk-drift.test.ts` falha senão). Cadastro sem `tenant_id` não entra.
- O markup, a REF e a sigla da REF só leem linha, categoria, subcategoria e grupo DA LOJA do card (999802): linha de outra loja vira markup nulo, sem erro, e grupo de outra loja não vaza letras para a REF. **O botão Regerar NÃO foi mexido pela 999802:** `_regerar_ref_calcular` lê o grupo da categoria por JOIN sem filtro de loja (caminho de reserva, loja sem montagem da REF); quem o protege é a ORIGEM fechada pela 999801 (gatilho em `categorias_produto.grupo_id`: `loja_diferente: grupo_id`). Por isso, com a **999801** no FREIO (volta), o Regerar volta a poder propor letras de grupo de outra loja; a 999802 desfeita sozinha não reabre isso.
