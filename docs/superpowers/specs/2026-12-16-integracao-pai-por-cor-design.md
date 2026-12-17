# Integração / API: pai = variante por COR, filho = tamanho — desenho

Status: DESENHO (16/dez/2026) — aguarda leitura do dono. Nada implementado. Worktree `pai-cor` (branch `integracao/pai-por-cor`,
saída do HEAD da E1 `a65ef9ce`). Base lida: cópia local = produção pós-61º (md5 vivos citados abaixo).

## Intenção (palavras do dono, 12/dez)

> "Em integração, hoje, o pai é a REF e os filhos são SKU. Porém, para a integração, a maneira de resolver pai e filho é da
> seguinte forma: Pai é o SKU sem o tamanho e o filho é com o tamanho; todo o restante de informação segue no pai, entende? só a
> forma de organizar mesmo, porque as informações, por mais que repita devem ser separadas por variante; esse seria o nível que
> preciso."

## Decisões do dono (16/dez — finais, não reabrir)

1. **Integrável/Integrado continua POR PRODUTO.** Marca-se o produto uma vez e TODAS as cores saem juntas, cada cor como um pai
   separado. Trava de campos e a tela Integração › Produtos continuam por produto.
2. **MESMO endereço da API** (`GET /api/integracao/v1/produtos`; a v1 muda de formato no dia do deploy; nada de v2 em paralelo).
   Ninguém consome a API ainda; só é preciso MANTER a chave já criada (`integracao_chaves` continua valendo).
3. **Reentrega: não há nenhum produto integrável/integrado** na cópia local (= produção pós-61º; só 1 `nao_integravel` na Loja
   Teste). O desenho assume isso; o Passo 0 do kit confere em produção e PARA se houver algum integrável/integrado.

## O que existe hoje (lido no código e no banco local)

- **Retrato** (`_integracao_retrato_core`, md5 `6727ce08`, marcador `v=5`): `linhas[0]` = `tipo='produto'` (valores do produto;
  `cor_base/cor_apelido/tamanho` = `null`; `fotos` = `modelos.fotos_modelo`; `aviamentos` só aqui) + N linhas `tipo='variante'`
  (uma por cor × tamanho com grade > 0, `_skus_calc_ref_tipo`), cada uma com `variante_key`/`tamanho_key` e os valores PRÓPRIOS
  (`nome` = R4 `_integracao_nome_sublinha(nome, cor, apelido, tamanho, modo)`, `ref_sku` = SKU GRAVADO em `modelo_skus`,
  `cor_base`, `cor_apelido`, `tamanho`, `titulo` = R8 `_integracao_titulo_sublinha`) e o resto HERDADO do produto. A assinatura
  HMAC (`_integracao_assinar`) é do retrato inteiro.
- **`integracao_linhas`** (gravada por `integracao_marcar`, md5 `da016da4`): 1 linha `produto` (índice B4
  `integracao_linhas_produto_unico`) + sublinhas, `UNIQUE (modelo_id, ordem)`, CHECK `integracao_linhas_tipo_chk`
  (`tipo IN ('produto','variante')`). **Não tem `variante_key` nem `tamanho_key`** — só `ordem`. Lida por `_integracao_valores`
  (md5 `8548d443`), `_integracao_ler` (md5 `1ac58b34`, pinado no CLAUDE.md e no anti-drift `integracao-11-gerar-json.test.ts`) e
  pelo espelho `integracao_gerar_json_ler`; apagada por `integracao_voltar`/`integracao_desfazer` (`WHERE modelo_id`).
- **API (Release A2)**: `montarResposta` (`src/lib/integracao/api/resposta.ts`) monta `produtos[]` = 1 objeto por modelo
  (`produto_id, loja_id, loja_nome, integrado_em, <chaves>…, aviamentos?, variantes[]`); `rota.ts › validarFormato` exige
  EXATAMENTE 1 linha `produto` por modelo; `entregar()` coleta fotos SÓ da linha `produto`; página por PRODUTO (keyset
  `integracao_produtos.id`, D21 "a família nunca se divide"); `_integracao_confirmar` confirma por produto.
- **SKU até a cor** já existe em 2 lugares, com a MESMA regra: `_exportar_produtos_core` (nível "Até cor": formato da loja SEM a
  parte `tamanho`, separador `tamanho|próx` passa a `ant|próx`, SKU pelo `_sku_resolver(cfg2, ref, cor, apelido, NULL, tipo, NULL)`)
  e `formatoAteCor` em `src/lib/import/fotos-cor/catalogo.ts` (Importar fotos por cor; o Manual diz: "o SKU até a cor é
  calculado na hora com o Formato de hoje, não lê o SKU guardado").
- **Dados por cor que existem:** `modelo_variante_fotos` (foto por cor, 57º; 6 linhas na cópia; `cor_id`/`cor_apelido_id` →
  `_sku_variante_key`), `produto_acabado_variantes.peso`/`produto_importado_variantes.peso` (comprados). Preço por cor NÃO existe.
  Acessórios: grade `"UN"` é um `tamanho_key` como outro qualquer (324 grades na cópia têm `UN`).
- **Trava:** `trg_zz_integracao_trava*` em `modelos`, `modelo_skus`, `produtos_acabados/importados`, `produto_*_variantes`
  (conjunto de cores = `variantes_chaves`). `modelo_variante_fotos` NÃO tem trava; `tenant_config.sku_config` (Formato do SKU)
  e `cores.sigla_sku` também não (P-128: trocar a escolha não reprocessa).
- **Leitores do `v` do retrato:** só `integracao_listar` (`<> 1` p/ nome; `>= 4` p/ título) — `v=6` passa.

## Decisões de desenho (recomendadas)

### D1. O pai nasce no RETRATO (banco), como linha nova `tipo='pai'` — não em TS

Os valores PRÓPRIOS do pai (SKU até a cor, nome com cor, título R8, cor) **não existem em linha nenhuma hoje** e precisam ir
ASSINADOS no retrato (trava congela; calcular ao vivo na API divergiria do retrato). Logo:

- `_integracao_retrato_core` passa a gravar, entre a linha `produto` e as `variante`, **1 linha `tipo='pai'` por `variante_key`**
  (ordem das cores = `variante_ordem`), com `variante_key` e `tamanho_key = null`.
- A linha `produto` (ordem 0) **continua** (B4, `integracao_listar` lê `linhas->0`, trava, tela, `_integracao_mascarar`,
  `integracao_versoes_integradas` filtram por tipo — tudo intacto). As `variante` continuam iguais (ganham só o pai acima).
- Ordem gravada: `produto 0` · `pai cor A` · `variante A×t1` · `variante A×t2` · `pai cor B` · … (sublinhas presas ao pai).
- **Marcador `v=6`.**

### D2. Valores do PAI (por cor) × do FILHO (por tamanho)

| chave | PAI (cor) | FILHO (cor × tamanho) |
|---|---|---|
| `nome` | `_integracao_nome_sublinha(nome, cor, apelido, NULL, modo)` = "Vestido Suelen Preto" (R4 sem tamanho; a função já aceita tamanho NULL) | como hoje: "Vestido Suelen Preto PPP" |
| `ref_sku` | **SKU até a cor** (helper novo, D3) | SKU GRAVADO (`modelo_skus.sku`), como hoje |
| `cor_base` / `cor_apelido` | da cor | da cor (igual ao pai) |
| `tamanho` | `null` | o tamanho (`UN` em Acessórios) |
| `titulo` | `_integracao_titulo_sublinha(titulo_produto, cor, apelido, modo)` (R8 já é sem tamanho) | igual ao pai (hoje já é) |
| `preco_anterior`, `preco_venda`, `preco_custo`, `ncm`, `descricao`, `keywords`, `metatag`, `comprimento/largura/altura`, `colecao`, `categoria_tecido`, `linha`, `subcategoria_tecido` | repetidos do produto ("por mais que repita") | repetidos (como hoje) |
| `peso` | `modelos.peso_kg` repetido (TRAVADO). O peso por cor do comprado (`produto_*_variantes.peso`) existe, mas NÃO é travado (`fn_integracao_trava_variantes` só compara o CONJUNTO de cores) — entrar no retrato assinado furaria a invariante 14; fica no mesmo card do R5 | igual ao pai |
| `foto` | lida da linha `produto` (`fotos_modelo`), repetida em cada pai como lista de links; a linha `pai` grava `fotos: []` como a variante — `montarResposta` e `entregar()` seguem colhendo da linha `produto`. Foto por cor fica para depois (R5) | `[]` (como hoje) |
| `aviamentos` | lido da linha `produto`, repetido em cada pai (array; só quando marcado) | nunca (como hoje) |

O filho segue no **MESMO formato** do pai (A2: "variante no mesmo formato, sem `variantes`"). Alternativa "filho magro" (só
identificação + `ref_sku` + `tamanho` + `nome`) foi considerada e descartada: muda `montarResposta` em 2 regimes, o Manual
promete "mesmo formato", e repetir é o que o dono pediu ("por mais que repita").

### D3. SKU até a cor — helper SQL único, espelho TS existente, anti-drift

- Helper novo **`_sku_config_sem_tamanho(_cfg jsonb) RETURNS jsonb`** (SQL IMMUTABLE, sem definer, REVOKE dos 3): a MESMA
  transformação do Exportar nível 2 (linhas 198–216 do `_exportar_produtos_core`) e de `formatoAteCor` (TS). Pai: `ref_sku =
  _sku_resolver(_sku_config_sem_tamanho(cfg), m.ref, cor, apelido, NULL, v_tipo, NULL) ->> 'sku'`, com `cfg = tenant_config.sku_config`
  (já lido no retrato como `v_skucfg`).
- **Anti-drift SQL × TS** novo: fixture `tests/fixtures/sku-ate-cor-casos.ts` (formato com tamanho no fim / no meio / no início /
  sem tamanho / `partes: []`) comparada ao helper (teste de integração, txn revertida) e a `formatoAteCor` (unit).
- **Não toca `_exportar_produtos_core`** (md5 `894a1594`, pinado pelo kit do 60º e por 4 inversos que recusam) — o Exportar
  mantém a lógica inline; **débito anotado**: trocar pelo helper numa frente do Exportar.
- **Falta nova** (só com `ref_sku` marcado; depende da resposta à P1 — recomendação A): cor cujo SKU até a cor sai vazio (`''`/NULL — sem REF, cor sem sigla, loja "Sem
  formato" `partes: []`, ou `_sku_resolver` com `faltas`) ⇒ `{'campo':'ref_sku','texto':'N cor(es) sem SKU até a cor (ex.: Preto)'}`.
  Coerente com P-159 ("não ter é sinônimo de não integrável") e com o Importar fotos por cor (que exclui esses produtos).
  ⚠️ 3 das 6 lojas da cópia têm `sku_config.partes` NULL — nelas, `ref_sku` marcado passa a ser falta para TODO produto com
  variantes (hoje já é falta quando as sublinhas não têm SKU gravado; o impacto real é zero: nenhuma está integrando).

### D4. Identificação do pai: chave RESERVADA nova `cor_chave`

`ref_sku` não basta para o ERP distinguir pais (campo pode estar desmarcado; `cor_base`/`cor_apelido` também). Todo item
(pai E filho) ganha a 5ª chave de identificação **`cor_chave`** = `variante_key` (uuid estável de cor+apelido, o mesmo da trava e
do Exportar). Produto sem cor×tamanho (D5): `cor_chave = null`. `CHAVES_RESERVADAS += 'cor_chave'`; `validarFormato` recusa
(500) `chaves_colunas` que a traga. Manual: **ligação = `produto_id` + `cor_chave`** no pai; filho = `produto_id` + `ref_sku`
(SKU completo), como hoje.

### D5. Casos de borda

- **Produto sem cor × tamanho** (`_skus_calc_ref_tipo` vazio — só integrável se `ref_sku/cor_base/cor_apelido/tamanho` estiverem
  DESMARCADOS; senão já é falta "variantes cor × tamanho"): o retrato NÃO grava linha `pai`; a API emite **1 pai "sem cor"
  montado da linha `produto`** (`cor_chave: null`, `cor_base/cor_apelido/tamanho: null`, `ref_sku` = REF, nome puro,
  `variantes: []`) — exatamente o objeto de hoje. Sem isso o produto sumiria da API e `_integracao_confirmar` o marcaria integrado.
- **Variante sem cor** (cor_id NULL no Tecido 1/espelho): pai com `cor_base: null`, `cor_chave = _sku_variante_key(NULL,NULL)`;
  a falta "variante(s) sem cor base" (cor_base marcado) continua como hoje.
- **Acessórios / grade "UN"**: nada especial — pai por cor + 1 filho com `tamanho: "UN"`.
- **Cor com SKU manual nos filhos**: filhos levam o gravado; o pai leva o SKU até a cor calculado pelo formato (regra do Importar
  fotos por cor). Se o formato não gera (D3) ⇒ falta.
- **Legado (integrado antes desta mudança, com variantes e sem linhas `pai`)**: **é 500 fail-closed** (`validarFormato`: toda
  `variante` exige um `pai` com o mesmo `variante_key`), no estilo do `rota.ts`. O fallback "1 pai = produto" vale SÓ para produto
  com ZERO variantes (bullet 1). Por isso o Passo 0 exige 0 integrável/integrado em produção (decisão 3).

### D6. Paginação, cursor e confirmação — continuam por PRODUTO

`limite`/`maximo`/`proximo_cursor` seguem contando **produtos** (modelos). Justificativa: D21 "a família nunca se divide" (todas
as cores de um produto na mesma página); `_integracao_confirmar`, `integrado_em`, o teto do Gerar JSON e o Log são por
produto (decisão 1); contar pais exigiria keyset composto `(ip.id, variante_key)` e partir um produto entre páginas — quebraria o
confirmar. Efeito visível: `produtos[]` pode ter MAIS objetos que `limite` (1 por cor). A resposta ganha
**`pagina.produtos: n`** (quantos modelos vieram) para o ERP não confundir; Manual explica. `versao` continua `1` (mesmo
precedente da A2: trocou o formato e manteve `versao: 1`; ninguém consome ainda — decisão 2).

### D7. Formato final da resposta (exemplo)

```json
{ "versao": 1, "modo": "normal", "loja": {"id": "…", "nome": "Ave Rara"}, "gerado_em": "…",
  "pagina": {"limite": 50, "maximo": 100, "produtos": 1},
  "produtos": [
    { "produto_id": "<modelo_id>", "cor_chave": "<variante_key>", "loja_id": "…", "loja_nome": "Ave Rara", "integrado_em": "…",
      "nome": "Vestido Suelen Preto", "ref_sku": "VESU0012PR", "preco_venda": "199.90", "peso": "0.300", "ncm": "61044200",
      "cor_base": "Preto", "cor_apelido": "Noite", "tamanho": null, "titulo": "Vestido Suelen Preto | Ave Rara", "foto": ["https://…"],
      "colecao": "Verão 27", "aviamentos": [{"categoria": "Botão", "subcategoria": "Metal"}],
      "variantes": [
        { "produto_id": "<modelo_id>", "cor_chave": "<variante_key>", "loja_id": "…", "loja_nome": "Ave Rara", "integrado_em": "…",
          "nome": "Vestido Suelen Preto PP", "ref_sku": "VESU0012PRPP", "cor_base": "Preto", "cor_apelido": "Noite", "tamanho": "PP",
          "titulo": "Vestido Suelen Preto | Ave Rara", "foto": [], "preco_venda": "199.90", "…": "…" } ] },
    { "produto_id": "<mesmo modelo_id>", "cor_chave": "<outra variante_key>", "nome": "Vestido Suelen Azul", "ref_sku": "VESU0012AZ", "…": "…" }
  ],
  "proximo_cursor": null }
```

## Onde muda (mapa por camada)

### Banco — 1 migration gerada (`.superpowers/sdd/2026-12-16-integracao-pai-cor/mig/gerar.mjs`, padrão I3/tecav: troca de texto exata sobre o `pg_get_functiondef` vivo, guarda md5 ANTES/DEPOIS, idempotente, `BEGIN…COMMIT`, `lock_timeout 500ms`)

Nome sugerido `20261231190000_integracao_pai_cor.sql` (> `20261231180000_e1_trava`; renumerar acima do último da E1/Entrada no
dia da geração). Inverso `supabase/rollback/…_down.sql` (neutro) + `…_down_drop.sql` (opcional).

| objeto | mudança | md5 ANTES (= produção hoje) |
|---|---|---|
| `integracao_linhas` | `ADD COLUMN variante_key uuid`, `ADD COLUMN tamanho_key text` (nullable; AccessExclusive por um instante); CHECK `integracao_linhas_tipo_chk` → `IN ('produto','pai','variante')` (DROP + ADD; horário calmo); índice único parcial `integracao_linhas_pai_unico (modelo_id, variante_key) WHERE tipo='pai'` (recusa 23505 traduzida em `erro-mensagem.ts`, como o B4) | — |
| `_sku_config_sem_tamanho(jsonb)` | NOVA (D3) | não existe |
| `_integracao_retrato_core` | linhas `pai` (D1/D2), falta "sem SKU até a cor" (D3), `v=6` (o peso por cor do comprado NÃO entra: D2/R5) | `6727ce08` |
| `integracao_marcar` | INSERT grava `variante_key`/`tamanho_key` das linhas do retrato (pai e variante); Log `integrar` ganha `pais: N` (hoje `sublinhas = linhas − 1`, passa a contar só `variante`) | `da016da4` |
| `_integracao_ler` | o `jsonb_build_object` da linha ganha `variante_key`, `tamanho_key` (o `tipo` já vai); resto IGUAL (página, cursor, reprovado) — 1ª redefinição desde a A2 (`1ac58b34` deixa de valer no CLAUDE.md) | `1ac58b34` |
| `integracao_gerar_json_ler` | ESPELHO da mesma CTE (anti-drift `integracao-11-gerar-json.test.ts` muda junto) | `5ba46a17` |
| `_integracao_exemplo` (modo teste / "Ver resposta de exemplo") | 2 produtos × 1 cor exemplo: linha `pai` "Produto Exemplo N Cor Exemplo" / `EXPLnnnn-COR` + filhos P/M; `variante_key` fixo (`md5(...)::uuid`, IMMUTABLE) | `31cfcae7` |
| `integracao_listar` | o EXCEPT das sublinhas passa a comparar `tipo IN ('pai','variante')` — as linhas `pai` **só quando o retrato GRAVADO é `v>=6`** (guarda igual à da R8 `v>=4`: um gravado v=5 contra um vivo v=6 não acende `sublinhas` em falso); mudar Formato do SKU/sigla de cor acende `sublinhas` no "i" (precedente I3 "mudar é aceito, o i aponta"); o objeto de cada produto ganha `pais: [{variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome, titulo}]` para a tela — chave IRMÃ de `meta` (que é um array e não muda), como ficou implementado | `5fd15e4b` |
| intocadas | `_integracao_valores` (as colunas do pai são as mesmas), `_integracao_assinar`, `_integracao_confirmar` (`integracao_acessos.linhas` passa a contar os pais — informativo), `integracao_voltar/desfazer` (`WHERE modelo_id`), `_integracao_layout/_padrao/_opcionais/_rotulos`, trava, `_integracao_ler_loja`, `integracao_versoes_integradas`, `_regerar_pulo_integracao`, `_integracao_nome_sublinha`, `_integracao_titulo_sublinha`, `_exportar_produtos_core` | |

Volta LIFO: SITE → `_down` (devolve os textos ANTES; **`DELETE FROM integracao_linhas WHERE tipo='pai'` ANTES de restaurar o
CHECK**, senão o CHECK recusa; colunas e índice ficam inertes) → `_down_drop` opcional (DROP índice + colunas; AccessExclusive,
horário calmo) → só então os inversos da tecav (`20261220110000_down`/`20261220100000_down`, cuja guarda exige o retrato
`6727ce08` = o ANTES desta). Integrável marcado DEPOIS da ida (nasce `v=6`) e voltado pelo `_down` fica com retrato `v=6` sem
linhas `pai` em `integracao_linhas` — a API velha o entrega como hoje (fallback do produto); re-marcar refaz.

### Site (TS)

- `resposta.ts`: `ProdutoLer.linhas[].tipo` += `'pai'`, `variante_key?`, `tamanho_key?`; `ItemApi` += `cor_chave`;
  `CHAVES_RESERVADAS += 'cor_chave'`; `montarResposta`: para cada linha `pai` → 1 `ProdutoApi` (foto/aviamentos da linha
  `produto`, repetidos; valores do pai), `variantes` = linhas `variante` com o mesmo `variante_key`; sem linha `pai` → fallback D5.
  `RespostaApi.pagina` += `produtos`.
- `rota.ts`: `validarFormato` aceita `'pai'`, mantém `nProduto === 1`, exige `variante_key` em toda `pai`/`variante`, pais sem
  repetição e toda `variante` com um `pai` correspondente (500 fail-closed); `entregar()` segue colhendo fotos da linha
  `produto` (a foto do pai é a do produto — nada muda ali).
- `gerar-json.ts` (`entregar` é a fonte única — herda; `pagina.produtos` = modelos contados DEPOIS do filtro `incluir`, só os
  confirmados); `GerarJsonDialog`: contador "N produtos · M pais por cor".
- `produtos.ts`: `LinhaRetrato.tipo` += `'pai'`; o parser do retrato NÃO pode descartar o tipo novo; `linhasVariante` já filtra
  `tipo === 'variante'` (pais não viram sublinha nem entram na ordenação "soVariante"). `resumo.ts`/`IntegrarDialog`: "Pais por
  cor N · Sublinhas M".
- `ProdutosTabela`: **continua 1 linha por produto**; ao expandir, as sublinhas ficam agrupadas sob um **cabeçalho por cor** (=
  o pai da API: SKU até a cor, nome e título do pai, vindos de `pais`, chave irmã de `meta`), com o "i" de sublinhas igual. Nada editável no pai.
- `manual-conteudo.ts`: `TEXTO_FORMATO_OBJETOS`, `TEXTO_IDENTIFICACAO` (ligação `produto_id + cor_chave`), tabela `produtos[]`/
  `variantes[]` (+ `cor_chave`, `pagina.produtos`), exemplos JS/Python, FAQ ("por que vieram mais objetos que `limite`?",
  "produto sem cor"), checklist. `ExemploDialog` herda de `montarResposta`.
- `erro-mensagem.ts`: tradução do 23505 do índice `integracao_linhas_pai_unico`.
- `docs/api-integracao-erp.md` (local, docs-keeper) e CLAUDE.md invariante 14 (parágrafo "Release PC — pai por cor"; md5 novos de
  `_integracao_ler`).

### Impacto cruzado (regra do dono; `ferramentas/mapa-impacto.py` rodar de novo na revisão)

- **Exportar dados:** lê `integracao_produtos.estado` (selo travado) — não lê `integracao_linhas`; nível "Até cor" permanece a
  REFERÊNCIA do SKU do pai (mesma regra, helper novo não substitui o inline — débito). Manual do Exportar: 1 frase "é o mesmo SKU
  do pai da Integração/API".
- **Importar fotos por cor:** mesma regra do SKU até a cor (`formatoAteCor` vira espelho TS oficial com anti-drift); texto do
  Manual já aponta para o nível "Até cor" — acrescentar "e o pai da API".
- **Dashboard/Relatório/OTB/Custo:** não leem as linhas da Integração (`_custo_previa_lista`, `_e1_correcao_*`,
  `fn_modelo_versao_congelar_aplicar` leem só `integracao_produtos.estado`) — sem mudança.
- **Regerar SKU** (`_regerar_pulo_integracao`): `EXISTS integracao_linhas` já pula — mais linhas não mudam o resultado.
- **Trava:** por produto, igual (nenhum gatilho novo). Só o SKU até a cor do pai depende de dados NÃO travados (`sku_config`,
  `cores.sigla_sku`) → mudar acende `retrato_difere.sublinhas` (a API entrega o retrato; precedente I3/P-128). Nada do pai lê
  `produto_*_variantes.peso` nem `modelo_variante_fotos` (não travados) — ver D2/R5.
- **Manual:** seções API, Integração › Produtos, Exportar (1 frase), Importar fotos por cor (1 frase).

## Testes

- Unit: `integracao-resposta.test.ts` (agrupamento por `cor_chave`, fallback sem pai, `pagina.produtos`, `cor_chave` reservada,
  foto/aviamentos repetidos no pai), `integracao-api.test.ts` (`validarFormato`: pai repetido/variante órfã = 500),
  `integracao-nome-sublinha.test.ts` (+ casos com `tamanho: null` — a fixture hoje tem 0), fixture nova `sku-ate-cor-casos.ts`
  × `formatoAteCor`, Manual (textos novos), `integracao-produtos.test.ts` (pai não vira sublinha; `pais`, irmã de `meta`).
- Integração (txn revertida, banco LOCAL): `integracao-12-pai-cor.test.ts` — marcar grava `pai` + `variante_key`; `_integracao_ler`
  devolve tipo/keys; `gerar_json_ler` espelho (anti-drift do texto da CTE atualizado); exemplo modo teste; `listar` acende
  `sublinhas` ao trocar Formato do SKU; falta "sem SKU até a cor"; helper SQL × fixture; `_down` apaga pais e restaura CHECK.

## Kit de deploy (banco ANTES do site; site novo + banco velho: o fallback D5 só vale para produto SEM variantes — produto COM variantes e sem linha `pai` dá 500 (fail-closed), por isso o banco vai antes e o Passo 0 exige 0 integrável → publicar o site logo após)

**Passo 0 (produção, READ ONLY — PARE se diferente):** `SELECT count(*) FROM integracao_produtos WHERE estado IN
('integravel','integrado')` = **0** (decisão 3; ≠ 0 ⇒ PARAR e perguntar ao dono: reprocesso ou voltar+marcar) ·
`SELECT count(*) FROM integracao_linhas` = **0** · md5 ANTES dos 7 objetos da tabela acima (via `repin.sh`/`pins.txt`) ·
CHECK `integracao_linhas_tipo_chk` com 2 valores · `integracao_chaves` ativas = as de hoje (ficam) · nenhuma outra migration
entre prod e HEAD fora das da E1/Entrada previstas · horário calmo.
Ordem: backup → Passo 0 → ida (mede tempo; 55P03 = nada mudou) → conferir DEPOIS → portão do site em cópia limpa → publicar →
`modo=teste` com a chave existente (pais no formato novo) → registrar Version ID.

## Riscos e o que fica para o construtor

- **R1 CHECK/índice** = DDL em tabela viva (ms, mas AccessExclusive): horário calmo, `lock_timeout 500ms`.
- **R2 Anti-drift `_integracao_ler` × `integracao_gerar_json_ler`**: o teste 11 compara trechos de texto — gerar as 2 pelo mesmo
  gerador e atualizar o pino `1ac58b34` no CLAUDE.md e nos helpers de teste (`MD5_ANTES`).
- **R3 Parser do retrato no front** (`src/lib/integracao/produtos.ts:224`, `retratoDe`): hoje `tipo: l.tipo === "variante" ?
  "variante" : "produto"` — uma linha `pai` viraria "produto" na tela (2+ "produtos" no retrato; `find(tipo === "produto")`
  acerta por acaso a ordem 0). Tem de virar `'produto' | 'pai' | 'variante'` explícito, com teste em `integracao-produtos.test.ts`.
- **R4 Loja de SKU MANUAL ("Sem formato", `partes` NULL/`[]` — 3 das 6 lojas da cópia)**: hoje ela integra com SKUs manuais nos
  filhos (o retrato só acusa "desatualizado" com `NOT manual`); com a falta da D3, `ref_sku` marcado vira falta em TODO produto com
  variantes dessa loja = **regressão de comportamento** — é a Pergunta 1 ao dono. Zero efeito em produção hoje (ninguém integrando).
- **R5 Foto por cor (`modelo_variante_fotos`) e peso por cor do comprado (`produto_*_variantes.peso`) NÃO entram neste deploy**:
  nenhum dos dois é travado (inv. 14: integrável não muda campo marcado) — entrariam como "foto/peso do pai = o da cor, senão o do
  modelo" COM trava nova nessas 2 tabelas — card separado na fila (junto da hierarquia de foto, pedido 16/dez).
- **R6 Acessos/Log**: `integracao_acessos.linhas` e o Log `integrar` passam a contar pais; textos da aba API/Log ("N linhas") —
  ajustar o rótulo para "linhas (pais + sublinhas)" ou separar.
- **R7 `_integracao_exemplo` IMMUTABLE**: usar `md5(...)::uuid` para `variante_key` (não `gen_random_uuid`).
- Construtor: gerador + migration + inversos (Opus revisa banco); TS por Sonnet; Manual; testes; kit; CLAUDE.md inv. 14.

## Alternativas consideradas

| | o que faz | o que troca | veredito |
|---|---|---|---|
| **A (recomendada) — linha `pai` ADITIVA no retrato e em `integracao_linhas`** | produto (1) + pai por cor (N) + variantes; agrupamento em `montarResposta` por `variante_key` | +2 colunas, CHECK, índice, `v=6`; tudo que lê `linhas->0`/`tipo='variante'` segue igual; valores do pai assinados | **sim** — menor raio de mudança, retrato congelado coerente com a trava |
| B — N linhas `produto` por modelo (o pai VIRA a linha produto) | sem tipo novo; `montarResposta` quase igual | quebra B4 (`produto_unico`), `integracao_listar` (`linhas->0`), `integracao_versoes_integradas`, tela, Log; reescreve 8 funções | não |
| C — agrupar só em TS, SKU até a cor calculado ao vivo | sem migration do retrato | SKU do pai fora do retrato/HMAC (API ≠ o que foi travado/assinado; trocar o formato muda o que o ERP recebe sem registro); `integracao_linhas` sem `variante_key` → precisaria coluna mesmo assim | não |
| D — 3 níveis `produto → cores[] → variantes[]` | preserva 1 objeto por produto | contraria a fala literal do dono ("pai é o SKU sem tamanho") | não |

## Estimativa

- **Construção:** banco (gerador + migration + 2 inversos + testes de integração) ≈ 4–5 h; site (resposta/rota/produtos/tabela/
  resumo/Gerar JSON/Manual + unit) ≈ 3–4 h; kit + CLAUDE.md + docs ≈ 1 h. **Total ≈ 8–10 h de agente.**
- **Revisão:** Opus no banco (guarda, ACL, LIFO, anti-drift) ≈ 1,5 h; Sonnet nas telas ≈ 0,5 h; Fable final ≈ 0,5 h. **≈ 2,5 h.**
- Prévia 5190 + conferência do dono fora da conta.

## Perguntas para o dono

**P1 — Loja de SKU MANUAL (Formato do SKU "Sem formato"): o pai sem SKU até a cor é FALTA ou sai vazio?** Hoje essa loja integra com
os SKUs manuais nos filhos; o pai não tem como ter SKU calculado (não há formato).
- **A (recomendada):** é FALTA ("N cor(es) sem SKU até a cor") — o produto não fica integrável até a loja ter Formato do SKU.
  Mesma regra do Importar fotos por cor e de P-159 ("não ter é sinônimo de não integrável"); o ERP sempre recebe um pai com SKU.
- **B:** o pai sai com `ref_sku: null` SEM falta (o ERP liga o pai por `produto_id + cor_chave`; os filhos continuam com o SKU manual).
  Mantém o comportamento de hoje dessas lojas, mas entrega pai sem SKU.
Hoje nenhuma loja está integrando, então A não trava ninguém de imediato.

(Pontos decididos aqui que o dono pode querer rever na leitura, sem precisar responder: filho no MESMO formato do pai — D2;
foto e peso por cor ficam para um card separado, com trava — R5; `produtos[]` pode trazer mais objetos que `limite`, com
`pagina.produtos` dizendo quantos modelos — D6.)
