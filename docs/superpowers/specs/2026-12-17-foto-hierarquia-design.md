# Hierarquia de foto — desenho (17/dez/2026, Deploy A)

Worktree `grade/e1-grade-unica`. Leitura conferida em dupla: `.superpowers/sdd/2026-12-17-foto-hierarquia/leitura-conferente.md`. Cópia local 54422 (só leitura) já com o Deploy A (… → 350000). Molde: `2026-12-17-loss-tecido-design.md`.

## 1. Intenção do dono (nas palavras dele)
- 16/dez ~13h55: "em todos os lugares que expõe foto, existe uma hierarquia: **foto do modelo > foto do croqui > foto do desenho técnico > foto de referência**". É CORREÇÃO (deveria ser assim e não está).
- 16/dez ~21h58 (painel): "coloque a correção da hierarquia como próximo para entrar junto no deploy A".
- 17/dez 06h43 (painel, pergunta `m-foto-proposta`, **opção A**): API/Integração e a coluna Foto do Exportar continuam **SÓ com a foto do modelo** (a da loja/e-commerce); a hierarquia vale em **todas as TELAS e IMPRESSÕES internas**.
- Exceções propostas ao dono e não contestadas: (i) foto por **COR** (Armário, seção "Foto por cor") continua sendo a da cor; (ii) card do **Produto Acabado/Importado** mostra a foto do PRÓPRIO produto (`foto_url`) e cai para a hierarquia do espelho; (iii) **PDF** usa a imagem-irmã `<path>.jpg`, não um ícone; (iv) corrigir o **bucket errado da OC de PI** (`oc-tecido` × `modelos`).

## 2. Hoje (fatos; arquivo:linha conferidos no código da worktree e no catálogo vivo da cópia)
Colunas: `modelos.fotos_modelo text[]` (M), `croqui_url` (C), `desenho_tecnico_url` (D), `fotos_referencia text[]` (R) — todas no bucket `modelos`; vaga sem card do Plan. Tecido: `plan_tecido_slots.referencia_paths`; foto por cor: `modelo_variante_fotos`; PA/PI: `produtos_*.foto_url` (sobe em `modelos/fotos_modelo`; o gatilho `_sync_foto_modelo_do_produto` copia para `fotos_modelo[1]` do espelho).

**6 regras diferentes hoje:**
- (a) **M > D > C, sem R** — a maioria: `ModeloResumoFoto.tsx:26` (pega a 1ª fonte truthy da lista que o chamador monta), `ModeloFotoHover.tsx:18` (doc), `EtapaPlCard.tsx:23`, `pcp-etapas-pl-board.ts:76`, `PlanejamentoDetail.tsx:1883` (cabeçalho do Sheet) e `:2422` (`capaModelo`), `criacao.planejamento.tsx:1520`, `criacao.desenvolvimento.tsx:1299/:1362` (2 cards do kanban), `expedicao.cq.index.tsx:196/:204`, `expedicao.cq.$modeloId.tsx:1361`, `expedicao.direcionamento.index.tsx:69`, `expedicao.direcionamento.$modeloId.tsx:960`, `DirecionamentoLupa.tsx:76`, `entrada-saida.explosao.index.tsx:334/:345`, `pcp.servicos.index.tsx:279/:289`, `pcp.servicos.$modeloId.tsx:1657`, `ArmarioMontagem.tsx:107` (capa de fallback), `ProdutoAcabadoSheet.tsx:167-171` (`modeloThumbFontes`) + `ProdutoCard.tsx:316`; **SQL**: `_plan_tecido_arvore_core` (`thumb_path`, `coalesce((m.fotos_modelo)[1], m.desenho_tecnico_url, m.croqui_url)`, sem `nullif`), `_plan_tecido_modelos_da_oc_core` (`thumb_path`, idem), `armario_variantes_disponiveis` (`foto` = fallback da cor, com `nullif`), `_peca_teste_quadro_core` (`fotos_fontes` — **sem nenhum consumidor no site**; só `types.ts`).
- (b) **M > D > C > R**: `EditarMixDialog.tsx:114`, `modelos-reais.ts:93-97` (`thumb_path` da vaga, que `engine.ts:230` carrega e `engine.ts:721` troca pelo `saved.thumb_path` vindo do SQL (a) quando o slot já está salvo).
- (c) **M > C > D, sem R**: `markup-data.ts:168-171` (`fotoDoModelo`; a RPC `_markup_matriz_core` devolve só M/C/D).
- (d) **M > C > D > R = a pedida**: `src/lib/foto-principal.ts` `fotoPrincipal` — usada só em `PlanTecidoSheet.tsx:753-758` (diálogo da sobra), `ConfirmarSobraDialog`, `grade-sobra.ts:159`.
- (e) **só `fotos_modelo`, sem cair**: `FichaTecnica.tsx:25,40-42` (TODAS as fotos; "sem foto"), `pcp.oficina.$modeloId.tsx:380,540` (1ª), `ExplosaoDetail.tsx:1022,1074` (`firstPhoto`), `expedicao.lancamentos.tsx:586` (`RelThumb` dos membros do conjunto), `ProdutoRelacionadoSetor.tsx:200,218`, OC de PA (`ProdutoAcabadoPicker.tsx:88,120`, `oc-p-acabado/itens.ts:111`, `queries.ts:7` — ignora o `foto_url` do produto), Integração/API/Gerar JSON/Exportar (por decisão do dono, ficam).
- (f) **só `foto_url` do produto**: `ProdutoImportadoCard.tsx:374` (sem fallback; o PI Sheet `:85` não embeda as 4 colunas do espelho), OC de PI (`ProdutoImportadoPicker.tsx:170`, `oc-p-importado/itens.ts:122`) **assinando no bucket errado** (`ProdutoImportadoPicker.tsx:52`, `OcImpDialog.tsx:91` = `"oc-tecido"`; o card sobe em `"modelos"`, `ProdutoImportadoCard.tsx:247`).

**PDF hoje (3 comportamentos):** `ModeloResumoFoto.tsx:27-35` mostra ÍCONE se a 1ª fonte é PDF (não cai para a próxima); `ModeloThumb.tsx` não trata PDF (o `<img>` quebra); `CardCover` do Dev (`criacao.desenvolvimento.tsx:1233-1236`) põe um `<iframe>`; `ModeloPhotoPrint` (`producao/cad/shared.tsx:50-64`) e o diálogo da sobra já usam a **imagem-irmã** `<pdf>.jpg` (`pdf-para-imagem.ts:8,11`). Cópia: 2 `desenho_tecnico_url` em PDF (mesmo arquivo, "Brand Identity"; os 2 produtos TÊM foto do modelo; a irmã NÃO existe no Storage), 0 croqui/foto em PDF.

**Vazio hoje (3 comportamentos):** `""`/espaços passam nos `coalesce` SQL sem `nullif` (arvore/modelos_da_oc) e nos `||` do TS que não aparam; `fotoPrincipal` já pula vazio/espaços/tipo torto e pega a 1ª NÃO vazia das listas.

**Sem foto do produto (fora do escopo):** Lupa de produto (`LupaProduto`), Dashboards, Relatório, Home, Exportar do Armário — não mostram foto; não ganham.

**Impacto medido na cópia (683 modelos, 7 lojas; `SELECT` só leitura, 17/dez):** trocar C×D muda **0** miniaturas (nenhum produto tem croqui E desenho sem ter foto do modelo); cair para R acrescenta foto a **1** produto; **17** produtos (Ave Rara) sem foto do modelo mas COM croqui — hoje "sem foto" nas telas da regra (e) e com foto nas da (a)/(b); **8** sem foto nenhuma; **0** com desenho sem foto do modelo. PA (Ave Rara): **21** produtos com `foto_url` ≠ capa do espelho (a OC mostra outra foto) e **14** com `foto_url` e sem espelho (a OC mostra nada). PI: 0 de 1 com foto.

## 3. A regra (depois)

### 3.1 Fonte única em TS: `src/lib/foto-principal.ts`
- `fotoPrincipal(m: FontesFoto): string | null` **já existe e já é a ordem do dono** (M > C > D > R; vazio/espaços/tipo torto pulam; 1ª NÃO vazia das listas; caminho aparado) — não muda. Ganha 2 irmãs no mesmo arquivo:
  - `fontesDeProduto(foto_url, espelho: FontesFoto | null)` = `caminho(foto_url) ?? fotoPrincipal(espelho ?? {})` — a exceção (ii) do dono, para PA/PI (card, picker e OC).
  - `fontesDaVaga(slot: {referencia_paths?}, modelo: FontesFoto | null)` = `modelo ? fotoPrincipal(modelo) : fotoPrincipal({ fotos_referencia: slot.referencia_paths })` — vaga do Plan. Tecido (já é o que `PlanTecidoSheet:753` faz à mão; passa a ser helper).
- `FontesFoto` continua a ÚNICA forma de passar foto para os componentes compartilhados: **`ModeloResumoFoto`, `ModeloFotoHoverRow`, `ModeloResumoLinhaMobile` e `EtapaPlCard` trocam `fontes: (string|null|undefined)[]` por `fonte: FontesFoto | string | null`** (objeto = aplica `fotoPrincipal`; string = caminho já escolhido por um helper, ex.: PA/PI). A regra mora dentro do componente — tela nova NÃO consegue montar a ordem à mão (regra única por construção, não por disciplina). `pcp-etapas-pl-board.ts` para de montar array: `fotoFontes` vira `fonte: FontesFoto` (o teste `pcp-etapas-pl.test.ts:29` muda junto — §8).
- **Todo SELECT que alimenta uma foto pede as 4 colunas** (`fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia`). Hoje faltam `fotos_referencia` em: `expedicao.cq.index.tsx:54`, `pcp.servicos.index.tsx:69`, `entrada-saida.explosao.index.tsx:122`, `expedicao.direcionamento.index.tsx:58`, `useEtapasPlProdutos.ts:16`, `ProdutoAcabadoSheet.tsx:189`, `DirecionamentoLupa`, `expedicao.cq.$modeloId.tsx:143`, `pcp.servicos.$modeloId.tsx:188`, `expedicao.direcionamento.$modeloId.tsx:123`, `useFichaData.ts:81` (+ `croqui_url`, `desenho_tecnico_url`), `pcp.oficina.$modeloId.tsx:101` (+ C/D/R), `ExplosaoDetail` (select do modelo), `expedicao.lancamentos.tsx:127` (+ C/D/R), `ProdutoRelacionadoSetor.tsx:68,105,124` (+ C/D/R), `ProdutoImportadoSheet.tsx:85` (embed do espelho ganha as 4), `oc-p-acabado/queries.ts:7` e `ProdutoAcabadoPicker.tsx:88` (embed ganha `foto_url` do produto + as 4 do espelho), `oc-p-importado/queries.ts:10` e `ProdutoImportadoPicker.tsx:123` (embed `modelo:modelo_id(4 colunas)`).

### 3.2 SQL — decisão: **as funções SQL NÃO mudam (sem migration)**, pelo critério "o TS tem as 4 colunas cruas nesse ponto?"
- `_plan_tecido_arvore_core.thumb_path`: o `PlanTecidoSheet.tsx:556` já carrega as 4 colunas e `modelos-reais.ts:93` monta o thumb em TS → `modelos-reais` passa a usar `fotoPrincipal` e `engine.ts:721` passa a preferir o **thumb do seed vivo** (`slot.thumb_path ?? saved.thumb_path`; `thumb_path` nunca é gravado — só `types.ts:48` e o jsonb de leitura da RPC). O `thumb_path` do SQL vira fallback só para slot cujo card não está na lista viva (e esses viram "card saiu", `limparSlotsOrfaos`).
- `_plan_tecido_modelos_da_oc_core.thumb_path`: `OcVinculadaDialog.tsx:86` só tem o resultado da RPC. Sem SQL, o diálogo "OC vinculada" fica M > D > C — **residual aceito e documentado** (0 miniaturas mudam hoje; o diálogo lista modelos que usam a OC, foto é secundária).
- `armario_variantes_disponiveis.foto` (fallback da cor sem foto, `coalesce(fv.foto_path, mo.foto)`): `VariantesDialog.tsx:136` não distingue cor×capa. Sem SQL, o FALLBACK do Armário fica M > D > C (a foto da COR, exceção (i), não muda em nenhuma hipótese) — residual aceito; `ArmarioMontagem.tsx:107` (TS) corrige.
- `_peca_teste_quadro_core.fotos_fontes`: a RPC `peca_teste_quadro` (wrapper desse core) **não é chamada pelo site** (`usePecaTeste.ts:103` chama `peca_teste_modelo`; 0 ocorrências de `peca_teste_quadro` em `src/` fora de `types.ts`) e a chave `fotos_fontes` não tem leitor — não tocar; registrar como chave não consumida.
- `_markup_matriz_core`: devolve M/C/D crus e o TS escolhe (`fotoDoModelo`) → o TS passa a `fotoPrincipal` (sem R: a RPC não devolve `fotos_referencia`; residual = Markup avançado não cai para a referência; 1 produto na cópia teria referência e ele tem… só referência, sem markup — impacto 0).
- **Por quê não mudar:** impacto medido 0 miniaturas (C×D) + 1 (R) contra uma cascata de pinos de md5: `armario_variantes_disponiveis` é pinada por `20261206100000_down` (md5 do `prosrc`), `20261203100000_down`, `20261204100000_down`, `20261202120000_down` e pelos testes `armario-variantes*`/`tamanho-em-cards`; `_plan_tecido_arvore_core` por `20261231176000_down` (DEPOIS 9c899d3a), `e1-dados.ts:87`, 6 testes e1, S3c `20261101160000_down`, `20261014100000_down`, `20261006100000_down`, `2026111*_down`; mais 1 migration no kit (17 → 18), `passo0.sql`, `pins.txt` e revisão Opus de banco. Proporção (feedback "processo proporcional ao risco"): não compensa para 0 casos.
- **Alternativa B (se o dono exigir "em todo lugar" também no SQL):** migration de catálogo `20261231380000_foto_hierarquia_sql` com helper `public._foto_principal(_fotos_modelo text[], _croqui text, _desenho text, _referencia text[]) RETURNS text` IMMUTABLE (`SET search_path=public`; REVOKE dos 3; espelho byte a byte de `fotoPrincipal`: `nullif(btrim(...),'')` e 1ª não vazia da lista) + `CREATE OR REPLACE` de `_plan_tecido_modelos_da_oc_core` e `armario_variantes_disponiveis` (as 2 vivas sem saída TS; `arvore_core` FORA — o TS resolve e a cascata E1 é a mais cara), guarda md5 ANTES/DEPOIS, `_down`, qualquer hora (só catálogo), LIFO `380000_down` antes do `20261206100000_down`/`20261204100000_down`; anti-drift SQL ⇄ TS pela fixture de §8. ⚠️ Se B for escolhida, a **validação opcional do LOSS (§3.5/§6 do desenho do LOSS, hoje "20261231380000_loss_vaga_valida") passa a `20261231390000`** — a 380000 fica com a hierarquia; essa troca é uma EDIÇÃO em `2026-12-17-loss-tecido-design.md` §3.5/§6 e no plano do LOSS (Global Constraints), feita na T8. A 360000 segue RESERVADA (pacote concorrência), a 370000 é do LOSS.

### 3.3 Tabela de TODOS os pontos (regra hoje → regra nova)
| Ponto (arquivo:linha) | Hoje | Depois |
|---|---|---|
| `ModeloResumoFoto.tsx:26-35` | 1ª truthy da lista do chamador; PDF = ícone | `fotoPrincipal(fonte)`; PDF = irmã `.jpg` (irmã ausente = ícone, NÃO cai para a próxima) |
| `ModeloFotoHover.tsx` (Row + LinhaMobile) | repassa `fontes[]` | repassa `fonte: FontesFoto` |
| `EtapaPlCard.tsx:23,92` + `pcp-etapas-pl-board.ts:76` | array M,D,C | `fonte: FontesFoto` (4 colunas; select `useEtapasPlProdutos:16` ganha R) |
| `PlanejamentoDetail.tsx:1883` (cabeçalho) e `:2422` (`capaModelo`) | M>D>C | `fotoPrincipal(draft)` (o rascunho tem as 4) |
| `criacao.planejamento.tsx:1520` (card) | M>D>C; PDF via `useSignedUrlBucket` | `fotoPrincipal(modelo)`; PDF pela irmã |
| `criacao.desenvolvimento.tsx:1299,1362` (2 cards) + `CardCover:1233` | M>D>C; PDF `<iframe>` | `fotoPrincipal`; PDF pela irmã (sem iframe); select `:316` ganha R |
| `expedicao.cq.index.tsx:196,204`, `pcp.servicos.index.tsx:279,289`, `entrada-saida.explosao.index.tsx:334,345`, `expedicao.direcionamento.index.tsx:69`, `DirecionamentoLupa.tsx:76` | array M,D,C | `fonte={r}` com as 4 colunas (selects ganham R) |
| `expedicao.cq.$modeloId.tsx:1361`, `pcp.servicos.$modeloId.tsx:1657`, `expedicao.direcionamento.$modeloId.tsx:960` | array M,D,C | `fonte={modelo}` (selects ganham R) |
| `ArmarioMontagem.tsx:107` (capa de fallback) | M>D>C | `fotoPrincipal(mo)` (select `:71` ganha R); a foto da COR segue vencendo |
| `VariantesDialog.tsx:136` (RPC `armario_variantes_disponiveis`) | cor > capa SQL M>D>C | **não muda** (residual §3.2) |
| `EditarMixDialog.tsx:114` | M>D>C>R | `fotoPrincipal(m)` |
| `modelos-reais.ts:93-97` (`thumb_path` da vaga) | M>D>C>R | `fotoPrincipal(m)` |
| `engine.ts:721` (`thumb_path` saved × seed) | `saved` (SQL) vence | `slot.thumb_path ?? saved.thumb_path` (seed vivo vence) |
| `ModelCard.tsx:544` (card da vaga) | `thumb_path ?? referencia_paths[0]` | `fontesDaVaga` (mesma ordem; a referência da vaga só sem card) |
| `OcVinculadaDialog.tsx:86` (RPC `_plan_tecido_modelos_da_oc_core`) | SQL M>D>C | **não muda** (residual §3.2) |
| `PlanTecidoSheet.tsx:753-758` (sobra) | `fotoPrincipal` à mão | `fontesDaVaga` |
| `markup-data.ts:168-171` | M>C>D | `fotoPrincipal(m)` (sem R: RPC não devolve) |
| `ProdutoCard.tsx:316` + `ProdutoAcabadoSheet.tsx:167-171,189` | `foto_url` > M>D>C | `fontesDeProduto(foto_url, espelho)` (embed ganha R) |
| `ProdutoImportadoCard.tsx:374` + `ProdutoImportadoSheet.tsx:85` | só `foto_url` | `fontesDeProduto(foto_url, espelho)` (embed do espelho ganha as 4) |
| OC de PA: `ProdutoAcabadoPicker.tsx:88,120`, `oc-p-acabado/itens.ts:111`, `queries.ts:7` | só `fotos_modelo[0]` do espelho | `fontesDeProduto(produto.foto_url, espelho)` = a MESMA foto do card (fecha os 21 + 14 da Ave Rara) |
| OC de PI: `ProdutoImportadoPicker.tsx:52,123,170`, `OcImpDialog.tsx:91`, `oc-p-importado/itens.ts:122`, `queries.ts:10` | só `foto_url`, bucket `oc-tecido` | `fontesDeProduto(foto_url, espelho)`, bucket **`modelos`** |
| `FichaTecnica.tsx:25,40-42` (impressa) | TODAS as `fotos_modelo`; senão "sem foto" | há `fotos_modelo` → todas (como hoje); senão → **1** foto pela hierarquia (C > D > R); senão "sem foto" |
| `pcp.oficina.$modeloId.tsx:380,540` (impressa) | `fotos_modelo[0]` | `fotoPrincipal(modelo)` (select ganha C/D/R) |
| `ExplosaoDetail.tsx:1022,1074` | `fotos_modelo[0]` | `fotoPrincipal(modelo)` (PDF: `ModeloPhoto` pela irmã) |
| `expedicao.lancamentos.tsx:586` (`RelThumb` membros) | `fotos_modelo[0]` | `fotoPrincipal(m)` (select `:127` ganha C/D/R) |
| `ProdutoRelacionadoSetor.tsx:200,218` | `fotos_modelo[0]` | `fotoPrincipal(m)` (selects ganham C/D/R) |
| `ModeloThumb.tsx` | sem tratamento de PDF | PDF pela irmã (irmã ausente = ícone) |
| `grade-sobra.ts:159`, `ConfirmarSobraDialog` | já `fotoPrincipal` + irmã | ficam |
| `foto-principal.test.ts` cabeçalho | "NÃO a do EditarMixDialog/ModeloResumoFoto" | texto atualizado (todos seguem a mesma) |

### 3.4 PDF (exceção iii) — uma regra para os 3 componentes
`ModeloResumoFoto`, `ModeloThumb` e o `CardCover` do Dev (e o card do Planejamento, que hoje usa `useSignedUrlBucket` de `modelo-shared.ts:71` — bucket FIXO `BUCKET = "modelos"` + cache de 1 h; o hook novo cobre o mesmo bucket, o cache fica a cargo do `useSignedUrl`) passam a assinar `caminhoImagemIrma(path)` quando `ehPdfPath(path)` (`src/lib/pdf-para-imagem.ts`), como `ModeloPhotoPrint` já faz; **irmã ausente = ícone/placeholder, nunca cai para a próxima fonte** (o cliente não sabe se o arquivo existe sem pedir; cair mudaria a foto por um motivo invisível). Hook único `useFotoUrl(path)` em `src/hooks/useFotoUrl.ts` (ou dentro de `foto-principal.ts`) = `useSignedUrl(path && ehPdfPath(path) ? caminhoImagemIrma(path) : path, "modelos")`. Pré-requisito operacional (não bloqueia): rodar `/admin/manutencao-pdf` (55º) na loja — na cópia os 2 PDFs não têm irmã, mas os 2 produtos têm foto do modelo (impacto 0).

### 3.5 Vazio / placeholder
`fotoPrincipal` já trata `''`, espaços, `null`, tipo torto e buraco no `[0]`. Nenhuma fonte = `null` → o componente mostra o placeholder de sempre (ícone `ImageIcon`/`ImageOff`; impressão: "sem foto"). Nenhum texto novo.

### 3.6 Exceções (fechadas)
(i) Foto por COR (Armário `VariantesDialog`/`ArmarioMontagem`, seção `FotoPorCorSecao`) = a da cor; o fallback é a capa pela hierarquia (TS) ou M>D>C (SQL residual). (ii) PA/PI = `foto_url` do produto > hierarquia do espelho, em card, picker e OC. (iii) PDF = irmã. (iv) OC de PI no bucket `modelos`. (v) **Integração/API/Gerar JSON/Exportar coluna Foto = só `fotos_modelo`** (decisão A do dono) — `_integracao_retrato_core`, `_exportar_produtos_core:365`, `src/lib/integracao/**`, `src/components/integracao/**` ficam intocados e entram na lista branca do anti-drift.

## 4. Impacto cruzado
- Muda: todas as telas/impressões da tabela §3.3; Manual (§7).
- Não muda: Integração/API/Gerar JSON/Exportar (decisão A), `_integracao_retrato_core`, `_exportar_produtos_core`, `_exportar_armario_core`, `_sync_foto_modelo_do_produto` (segue copiando `foto_url` → `fotos_modelo[1]`), `fn_integracao_trava_modelos`, condições do kanban (`anexo_croqui`/`desenho_tecnico_anexado`/`anexo_modelo` — `_avaliar_condicoes_kanban_core` lê presença, não escolhe foto), Importar (`foto-match.ts`, fotos por cor), Replicar (copia as 4 colunas), upload/remoção dos anexos (`ModeloAnexosSection`, `PlanejamentoDetail:1139,2401-2403`), as 4 funções SQL de §3.2.
- Só site (sem migration): site novo + banco velho = ok; site velho + banco novo não se aplica. Nenhum dado muda; a volta do site é a volta de sempre do kit.

## 5. Manual (`src/lib/manual/conteudo/`)
- `criacao.ts:265` (anexos do produto): "A foto que representa o produto nas telas e impressões segue uma ordem: foto do modelo; se não houver, o croqui; depois o desenho técnico; por fim a foto de referência. A Integração/API e a coluna Foto do Exportar usam só a foto do modelo."
- Plan. Tecido (card da vaga, ~`:153`): "a miniatura do card segue a mesma ordem; a vaga sem card mostra a referência da vaga". Armário: "cor sem foto própria mostra a capa do produto". Produto Acabado/Importado: "a foto do produto vence; sem ela, a do card espelho pela mesma ordem". Integração/Exportar (`outros.ts`/Integração): 1 frase "a Foto da API/Exportar é só a foto do modelo".

## 6. Anti-drift (pega tela nova escolhendo foto à mão)
- `tests/unit/foto-hierarquia-antidrift.test.ts`: varre `src/**/*.{ts,tsx}` e falha se achar, FORA de `src/lib/foto-principal.ts` e da lista branca, qualquer um dos literais: `fotos_modelo?.[0]`, `fotos_modelo[0]`, `fotos_modelo)[1]`, `.desenho_tecnico_url ||`, `.desenho_tecnico_url ??`, `.croqui_url ||`, `.croqui_url ??`, `fontes={[`, `fotoFontes: [`. **Lista branca EXPLÍCITA e VAZIA de telas**: só `src/lib/integracao/**`, `src/components/integracao/**`, `src/lib/import/**`, `src/components/exportar/**`, `src/lib/exportar/**` (decisão A) e os escritores de anexo (`ModeloAnexosSection.tsx`, `PlanejamentoDetail` só nas linhas de upload/remover — por literal `setDraftTracked`). Exceção nova = justificar por escrito no teste (padrão `r13-sem-ponteiro-cabecalho`).
- `tests/unit/foto-principal.test.ts` ganha os casos de `fontesDeProduto`/`fontesDaVaga` e da irmã do PDF (`useFotoUrl`).
- Render: `ModeloResumoFoto` com objeto {só croqui} mostra o croqui; com PDF mostra a irmã; `EtapaPlCard`/`ProdutoCard`/`OcPaItem` idem.
- Se B (SQL): fixture `tests/fixtures/foto-hierarquia-casos.ts` consumida por TS e por `tests/integration/foto-hierarquia.test.ts` (`_foto_principal` × `fotoPrincipal`, incluindo `''`/espaços).

## 7. Riscos
- Volume: ~35 pontos em ~30 arquivos (só site) — risco de regressão de tela; mitigado pelo anti-drift + testes de render + revisão Sonnet por tarefa.
- Selects que ganham colunas: `fotos_referencia` é `text[]` — `select` curto a mais, sem custo relevante; a sequência proibida `subcategoria2_id, status_planejamento, fotos_modelo` (`produto-grade-toggle`) tem de continuar válida (acrescentar R DEPOIS de `croqui_url`).
- `engine.ts:721`: trocar a preferência do `thumb_path` muda só exibição; teste `plan-tecido-engine.test.ts` (saved × seed) ganha caso.
- Ficha Técnica impressa: produto sem foto do modelo passa a imprimir croqui/desenho — mudança visível e desejada (17 produtos da Ave Rara); o `printWithImages` espera a imagem carregar (`ficha-sheet-igual-servicos` segue).
- PDF sem irmã = ícone (igual a hoje no `ModeloResumoFoto`; melhor que hoje no `ModeloThumb`, que quebrava o `<img>`).
- Baseline de testes unit: 20 falhas em 6 arquivos (`armario-montagem` 13 — NÃO contar como novas), igual ao LOSS.

## 8. Testes a atualizar (ordem antiga fixada)
`pcp-etapas-pl.test.ts:29` (`fotoFontes` → `fonte` + ordem M>C>D>R), `etapas-pl-card.test.ts`, `direcionamento-indice-abas.test.ts`, `produto-acabado-shared.test.ts` (`modeloThumbFontes`), `produto-importado-shared.test.ts`, `plan-tecido-engine.test.ts`, `plan-tecido-lista-cards.test.ts`, `plan-tecido-sobra.test.ts`/`planejamento-sobra.test.ts` (helper `fontesDaVaga`), `armario-montagem.test.ts` (capa pela hierarquia; os 13 vermelhos pré-existentes ficam), cabeçalho de `foto-principal.test.ts`.

## 9. O que NÃO muda (fechado)
Integração › Produtos/Log/Campos, API v1 (`foto` = `fotos_modelo`), Gerar JSON, Exportar coluna Foto (`_exportar_produtos_core:365`), Exportar do Armário (sem foto), Lupa de produto/Dashboard/Relatório/Home (sem foto), a foto por cor (`modelo_variante_fotos`), o gatilho `_sync_foto_modelo_do_produto`, as condições do kanban, as 4 funções SQL (§3.2, salvo B), baixa/estoque/custo (nada).

## 10. Decisão do dono pendente (1)
**SQL (§3.2): A) sem migration** — residual = diálogo "OC vinculada" do Plan. Tecido e o FALLBACK do Armário (cor sem foto) seguem M > D > C; 0 miniaturas mudam hoje; vai no Deploy A só como site — **recomendado**; **B) migration `20261231380000`** nas 2 funções vivas (cascata de pinos + Passo 0 + revisão Opus de banco; a validação opcional do LOSS passa a 390000).
