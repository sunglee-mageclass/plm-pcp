# Importar fotos por cor (sem planilha) — Plano de implementação

> **Para agentes executores:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar tarefa a tarefa. Os passos usam checkbox (`- [ ]`).

---

## RULINGS DO CONTROLADOR (09/12/2026, depois de o dono dizer "termine o importar fotos")

O dono pediu para terminar a frente; as 6 decisões abaixo ficam **resolvidas pela recomendação do próprio plano**
(registradas também no ledger e no painel; ele pode trocar qualquer uma na prévia):

1. **Casamento = B'** (SKU + fim do nome, separador ou tamanho da loja). Custo: cauda colada que não é tamanho fica de fora.
2. **SKU repetido em 2+ produtos = A** (não casa; a prévia nomeia os produtos).
3. **"Não sobrescreve" no banco = B** → **Tarefa 5B entra**: 1 migration só de FUNÇÃO nova
   (`modelo_variante_foto_preencher`, prefixo `20261227100000`). **Muda o deploy: banco antes do site** (1 `CREATE
   FUNCTION`, sem trava de tabela, sem mexer em dado; volta = apagar a função).
4. **Produto reprovado = A** (não recebe foto; fica listado).
5. **Limites** = 500 fotos · 20 MB · JPG/PNG/WEBP (HEIC recusado com aviso "exporte como JPG").
6. **Nomes reais de arquivo:** não bloqueiam. A Tarefa 1 usa SKUs reais da cópia (Ave Rara) com as formas "tamanho
   colado" (`…AZ042P`, `…AZ042PPP`, `…AZ042-P`); o pedido de 15–20 nomes do fotógrafo segue como **opcional** para
   o dono (cada nome real vira mais um caso de teste).

**Base 56º (ruling do controlador):** esta branch recebeu o merge de `exportar/ajustes-0912 @01286db5` (o código do
Exportar que o dono vai publicar ANTES). Sem isso, publicar as fotos a partir de `30995b51` desfaria o Exportar no site.
O kit/portão do deploy das fotos TEM de conferir `git merge-base --is-ancestor 01286db5 HEAD` e que a versão ativa no
Cloudflare é a do Exportar (56º).

## (histórico) Decisões que eram do dono — agora resolvidas pelos rulings acima

1. **Como o nome do arquivo casa com o SKU.** As 3 lojas que têm formato de SKU (Ave Rara, Delight e Loja Teste)
   gravam o SKU **sem separador**, com o tamanho colado no fim (ex.: `OPVL1497AZ042P`).
   - **A — regra literal:** vale qualquer SKU da loja que seja o começo do nome; se 2 servirem, não casa.
     Aceita qualquer coisa colada no fim. Mas, se o SKU certo não estiver na lista (cor sem sigla ou ainda
     não salva), a foto vai **calada** para a cor vizinha (a foto de `…AZ042` cai em `…AZ`).
   - **B' — recomendo:** depois do SKU tem de vir o fim do nome, um separador (espaço `-` `_` `.` `(`) ou um
     **tamanho da loja** (P, M, G, GG, PP, PPP/3P, 34…44) seguido de fim ou separador. O erro de cima vira
     "sem SKU reconhecido", à vista na prévia. O custo: cauda colada que não é tamanho (`…042P2`, `…042final`)
     fica de fora; basta separar (`…042-P2`).
   - A "fronteira simples" (depois do SKU não pode vir letra nem número) **não serve**: com o tamanho colado,
     quase toda foto certa ficaria de fora.
2. **SKU igual em 2 ou mais produtos.** Acontece com versões v1/v2 de mesma REF ou com cadastro duplicado. Na
   cópia da Ave Rara são 12 SKUs, 5 deles entre versões.
   - **A — recomendo:** não casa; a prévia mostra os produtos envolvidos.
   - **B:** se forem versões da mesma família, a foto vai para a versão mais nova; se forem famílias
     diferentes, não casa.
3. **"Não sobrescreve" garantido pelo banco?** Hoje a função que grava a foto **troca** a foto que já existe.
   - **A:** zero banco, deploy só do site. A tela confere de novo logo antes de gravar. Sobra uma janela de
     fração de segundo: se alguém enviar foto da mesma cor no mesmo instante, a importação troca a dele.
   - **B — recomendo:** 1 migration pequena, só uma função nova (`modelo_variante_foto_preencher`), que grava
     **só se a cor estiver vazia**. Sem tabela nova e sem mexer em dado. O deploy vira banco antes do site
     (1 arquivo; a volta é apagar a função).
4. **Produto reprovado recebe foto?**
   - **A — recomendo:** não; fica listado como "produto reprovado".
   - **B:** recebe como os outros.
5. **Limites do lote: confirme ou ajuste os números.**
   - Até 500 fotos por vez.
   - Até 20 MB por foto.
   - Só JPG, PNG ou WEBP. Foto HEIC do iPhone é recusada, com o aviso "exporte como JPG".
6. **Pedido (não é decisão):** mande 15 a 20 nomes reais de arquivos de um shooting recente, do jeito que o
   fotógrafo entrega. Eles entram como casos no teste do casamento (Tarefa 1) e confirmam a decisão 1 antes do
   código.

Já definido no plano, sem precisar de decisão:
- Quando vêm várias fotos da mesma cor, vale a de nome mais "limpo": o SKU sem nada depois; no empate, a ordem
  alfabética. Na prévia dá para trocar por outra do mesmo grupo, e as demais ficam listadas.
- Produto sem REF fica fora do catálogo. Sem REF, o SKU degenera em só a sigla da cor.

---

**Goal:** criar o modo "Fotos por cor" no Importar Dados. Ele sobe um lote de fotos **sem planilha**, casa cada
arquivo com o produto×cor pelo SKU até a cor no começo do nome, mostra uma prévia (casadas e de fora, com
motivo) e grava, comprimida, **só nas cores sem foto**.

**Architecture:** tudo roda no navegador, em libs puras testáveis mais 1 componente de modo na rota do Importar.
1. **Catálogo:** leituras da loja com RLS (modelos, Tecido 1, variantes de PA/PI, cores, apelidos e o formato
   do SKU). O SKU até a cor sai do espelho TS `resolverSku`, usando o formato **sem tamanho** portado de
   `_exportar_produtos_core`. Um anti-drift de integração confere contra o nível 2 do Exportar.
2. **Matcher:** puro, por prefixo, com índice por comprimento.
3. **Estado da cor:** o ponteiro da variante e a "foto atual" vêm de `modelo_variante_fotos_listar`, chamado por
   produto casado; é a verdade do servidor.
4. **Plano puro:** separa o que vai ser gravado do que fica de fora.
5. **Gravação:** uma por foto (`comprimirImagem` → `uploadFile` → RPC), isolada, com remoção do objeto órfão.

Este modo **não** usa o registry, o engine nem o `foto-match` da planilha, porque eles estão presos à planilha
(ver "Spec × código"). Banco: nenhum (decisão 3 = A) ou 1 função (decisão 3 = B, Tarefa 5B).

**Tech Stack:** React 18 + TanStack Query + supabase-js (RLS, RPC, Storage); Vitest (unit, render em happy-dom,
integração transacional na cópia local); `xlsx` via `baixarAbasXlsx`.

**Spec:** `docs/superpowers/specs/2026-12-08-importar-fotos-por-cor-design.md`

## Global Constraints

- **Base:** branch `importar/fotos-por-cor` a partir de `30995b51` (código do 55º) **+ merge de
  `exportar/ajustes-0912 @01286db5` (base do 56º, commit `24a46b36`)**, no worktree
  `.claude/worktrees/importar-fotos-cor`. O `node_modules` é symlink: não reinstalar. Todo teste/baseline é medido
  DEPOIS desse merge. O portão de deploy exige `01286db5` ancestral do HEAD (publicar sem ele desfaz o Exportar).
- **Deploy SEPARADO** dos outros lotes. Não tocar as telas do Exportar (`src/components/exportar/**`,
  `src/routes/_authenticated/*exportar*`, funções `_exportar_*`) nem as do Direcionamento
  (`src/components/direcionamento/**`, `src/routes/_authenticated/expedicao.direcionamento*`,
  `src/lib/direcionamento-*`).
- **Não alterar:** `_modelo_variante_foto_salvar_core`, `modelo_variante_foto_salvar` e
  `modelo_variante_fotos_listar` (md5 do `prosrc` na cópia: `92ac7a0c…`, `f53aceef…` e `b8653db2…`); nem
  `src/lib/sku-montar.ts` (só importar dele), `src/lib/import/{registry,engine,foto-match,fora}.ts`,
  `MatchVisualFoto.tsx` e `FotoPorCorSecao.tsx`.
- **Gravação:** só com `comprimirImagem(file)` (padrão: 800 px, JPEG 0,7) e com
  `uploadFile(arquivo, \`variante-fotos/${modeloId}\`)` (bucket `modelos`, `tenantPrefix` + `sanitizeStorageName`),
  igual ao `FotoPorCorSecao`.
- **Textos:** de tela em PT-BR. Motivos e avisos ficam só em `src/lib/import/fotos-cor/textos.ts`; mudar um texto
  exige aprovação do dono.
- **UI:** primitivos do sistema (`Button`, `Badge`, `StatusBadge`, `PageActionBar`, `Tabs`), sem cor solta
  (anti-drift `ui-padroes-antidrift`). É página inteira, sem Sheet nem Dialog novo.
- **Banco (decisão 3 = B, ruling 09/12):** RAISE só em ASCII; padrão wrapper + `_core`; REVOKE do `_core` para
  `PUBLIC, anon, authenticated`; banco antes do site.
- **Integração:** todo comando leva `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres`. Sem
  essa variável, `tests/integration/db.ts:18-26` cai em `/tmp/dburl.txt`, que é PRODUÇÃO. Nunca rodar psql em
  produção.
- **Gates:**
  - `npx tsc --noEmit` limpo e `npm run build` ok.
  - `npx vitest run tests/unit` com **só** as 26 falhas pré-existentes, conferidas **por nome** contra a linha de
    base da Tarefa 0: armario-montagem 13, integracao-trava-tela 6, integracao-tela-fonte 2,
    plan-tecido-distribuicao-fonte 2, insumos-padrao 1, modularidade-f2-puras 1, ui-padroes-antidrift 1. Os
    arquivos de JSON e de lista de falhas vão para o scratchpad da sessão, nunca para o repositório.
- **Commit por caminho:** `git add -- <arquivos NOVOS da tarefa>`, depois
  `git commit --only -m "<msg>" -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>" -- <todos os caminhos da tarefa>`
  e `git show --stat HEAD`. Sem `--amend`. Nunca `git add .`.
- **Limites (decisão 5):** `LIMITES = { maxArquivos: 500, maxBytes: 20 * 1024 * 1024, extensoes: ["jpg","jpeg","png","webp"] }`.

## Review Focus

1. **SKU de etiqueta defasado.** Na Ave Rara, 921 de 5.920 SKUs gravados (15,6%) não começam pelo SKU até a cor
   atual: a REF mudou ou a cor saiu. Uma foto com nome assim tem de cair em "sem SKU reconhecido", **nunca** em
   outro produto. Teste: Tarefa 1, caso 17.
2. **Cauda colada e prefixo de prefixo.** Inclui REF+COR contra REF+COR+APEL, tamanho colado (`3P`, `PPP`, `40`)
   e cauda que não é tamanho (`P2`, `final`). Teste: Tarefa 1, casos 2, 5–7, 11–15 e 25.
3. **SKU repetido entre produtos** (versões ou cadastro duplicado): não casa e o motivo nomeia os produtos.
   Testes: Tarefa 1, caso 16, e Tarefa 3, texto `sku_repetido`.
4. **Foto que chegou entre a prévia e a gravação:** não sobrescreve. Com decisão 3 = B, o `ja_tinha` remove o
   objeto subido; com decisão 3 = A, a re-conferência pula a foto sem subir. Teste: Tarefa 5.
5. **Falha parcial, objeto órfão e HEIC.**
   - Upload ok e RPC com falha: o objeto é removido e as outras fotos seguem (Tarefa 5).
   - HEIC é recusado já na prévia (Tarefa 3).
   - Compressão que devolve um tipo não aceito vira erro, sem upload (Tarefa 5).

---

## O código responde às perguntas da spec (evidência)

As linhas citadas são de `supabase/migrations/20261206100000_modelo_variante_fotos.sql`, salvo indicação. As
contagens vêm da cópia local (Docker 54422), por consultas só de leitura.

**1. Tabela e RPCs da foto por cor**
- **Cardinalidade:** 1 foto por `(modelo, variante_tecido, produto_variante, cor, apelido)`, garantida por
  `uq_mvf_variante … NULLS NOT DISTINCT` (:75-76). "Cor sem foto" é o `foto_path` nulo na linha da cor em
  `modelo_variante_fotos_listar` (LEFT JOIN pela tupla, :271-276).
- **Comportamento de `_salvar`:** **sobrescreve** (`ON CONFLICT … DO UPDATE SET foto_path`, :178-182); com path
  vazio, **apaga** (:167-175). Por isso, "só vazio" à prova de corrida exige servidor (decisão 3).
- **Gates do wrapper:** login (:195), módulo `criacao` (:198), `_seg_exige_pagina('criacao_planejamento',
  'criacao_desenvolvimento')` (:201). A loja vem do JWT (:104, :126).
- **Sem `rev` nem colaboração:** a tabela não tem `rev`.
- **Fora da trava da Integração:** a tabela só tem `set_tenant_id_trg`, e só 3 funções a citam (`_salvar_core`,
  `_listar`, `armario_variantes_disponiveis`), conferido no `pg_proc` da cópia.

**2. Fonte da lista de SKU até a cor**
- `exportar_produtos` exige a permissão `exportar_dados` (`_exportar_exige` → `_exportar_pode`,
  `20261201130000_exportar_dados_permissao.sql:5-6,58`). Quem só tem Importar levaria 42501.
- O nível 2 só lista cor **com grade**: `_skus_calc_ref_tipo` faz `JOIN tam` com grade > 0
  (`20261005110000_sku_previa_regerar.sql:201`).
- O nível 2 não devolve id de variante, só `_modelo_id`, `_variante_ordem` e nomes.
- O nível 2 usa `modelos.ref` (`20261219160000_exportar_agrupar_conjunto.sql:535`). Produto sem REF vira só a
  cor: `AZ011` aparece em 8 produtos da Ave Rara, e a Delight tem 407 produtos sem REF.
- **"Até a cor"** é o formato sem a parte `tamanho`. Com o tamanho no meio, o separador `tamanho|próx` passa a
  ligar a parte anterior à seguinte (mesmo arquivo, :228-247).
  - `partes: []` dá SKU nulo, e nada casa.
  - Formato sem `ref` dá SKU só da cor, por isso bloqueamos.
- `modelo_skus` (`id, tenant_id, modelo_id, variante_key=md5(cor|apelido), tamanho_key, sku, manual, rev`) guarda
  o SKU **inteiro**, por tamanho. Não serve como fonte do "até a cor".
- **Escolha:**
  - O catálogo é montado no navegador, com RLS mais `resolverSku` (`src/lib/sku-montar.ts:199`, espelho
    anti-drift do `_sku_resolver`) e `formatoAteCor` portado, mais um anti-drift contra o nível 2.
  - O ponteiro da variante vem de `_listar`.
  - A paginação usa `buscarTodas` (`src/lib/buscar-todas.ts:14`).
  - Volume na cópia: Ave Rara com 570 produtos e 1.315 cores com SKU; o nível 2 inteiro roda em 0,66 s.
- **Quem entra no catálogo:** os comprados entram (as 3 origens do `_listar`, :233-258); sem REF fica fora;
  reprovado segue a decisão 4. "Inativo" não existe em `modelos`; só há `motivo_cancelamento`.

**3. Pipeline do Importar**
- A tela é presa à planilha: tudo começa em `onXlsx` (`cadastro.importar.tsx:116`). As fotos só casam contra
  as entidades da planilha (:176-191).
- `DESCRIPTORS` (`registry.ts:12`) alimenta o template, o parse (:128) e o engine.
- `MatchVisualFoto.tsx` está **órfão**: nenhum import em `src/`.
- `fotoModo: "variante"` é foto de **variante de tecido** (`tecido.descriptor.ts:56`), não de
  `modelo_variante_fotos`.
- O engine não comprime e sobe sem travar em falha (`engine.ts:84-104`).
- `fora.ts` monta a planilha no formato do template de entidade e não serve aqui.
- **Permissão:** `RequirePermission page="importar"` (:37) + `useReadOnly()`.
- **Encaixe:** modo separado na mesma tela ("Planilha | Fotos por cor"), sem descritor. Só aparece com
  `importar` editável, módulo Criação e permissão de editar Planejamento **ou** Desenvolvimento (o gate da RPC).

**4.** O matcher está descrito na seção seguinte e na Tarefa 1.

**5. Gravação** (Tarefa 5)
- Uma chamada por foto: a RPC trabalha por variante e é tudo-ou-nada por foto.
- Agrupada por produto, com 3 produtos em paralelo.
- Bucket e prefixo iguais aos do Sheet: `FotoPorCorSecao.tsx:72-87`, `modelo-shared.ts:14,38-46`.
- `comprimirImagem` devolve o **original** quando falha ou quando não reduz (`comprimir-imagem.ts:46-47,84`). Por
  isso o HEIC é recusado antes.
- `storage.buckets` está vazio na cópia, então o limite do bucket **não foi verificado**. Os limites ficam no
  front (decisão 5).
- **Aba fechada no meio:** o que já gravou fica (cada foto é uma transação), o resto não. Rodar o mesmo lote de
  novo dá 0 gravações para o que já foi feito.

**6. Rastro e atualização das telas**
- Sem auditoria: a tabela só tem `set_tenant_id_trg`.
- Fora da publicação do Realtime: entre as tabelas `modelo%`, só `modelos` está nela.
- O envio manual também não audita. O rastro fica no **relatório XLSX** do resultado.
- **Invalidar:** `["modelo-variante-fotos"]`, `["shooting-cores"]`, `["armario-variantes-disponiveis"]` e
  `["armario-itens"]` (`FotoPorCorSecao.tsx:89-96`).
- Outros usuários veem a foto ao voltar o foco para a aba (`QueryClient` padrão, `router.tsx:11`).
- Não mexe em `modelos.rev`, então nenhum Sheet aberto leva P0409.

**7. Textos, UI e Manual:** Tarefas 3, 4 e 6. Os erros `mvf_*` **não** têm tradução em `erro-mensagem.ts`
(grep = 0); a tradução entra em `textos.ts`.

**8. Testes:** em cada tarefa.

**9. Banco:** decisão 3; o desenho está na Tarefa 5B.

## Spec × código (o que a spec dizia e o código desmentiu)

| Spec | Código |
|---|---|
| "Registrar no registry, reusando a tela e o `MatchVisualFoto`" | O registry, o engine e o template são presos à planilha, e o `MatchVisualFoto` está órfão. Vira modo próprio na mesma rota. |
| "JÁ tem modo variante/por-cor (`fotoModo "variante"`)" | Esse modo é a foto da variante de **tecido** (`variantes_tecido`), não a foto por cor do produto. |
| "Só preenche vazio (`_listar`)"; "não criar dado novo de banco" | `_salvar` faz upsert e sobrescreve. "Só vazio" no servidor exige função nova (decisão 3). |
| "Lista de SKU até a cor = `exportar_produtos` nível 2" | Exige a permissão `exportar_dados`, omite cor sem grade, não traz id de variante, e o produto sem REF vira só a cor. A regra foi portada para TS, com anti-drift. |
| "`comprimirImagem` devolve File JPG" | Devolve o **original** em falha ou quando não reduz (HEIC passaria cru). |
| "Ambíguo = sigla de cor `4` × `41`" | Na cópia há 0 pares de prefixo de prefixo. O risco real é o tamanho colado (`separadores: {}` nas 3 lojas com formato) e o SKU certo ausente do catálogo. |
| (não previsto) | 12 SKUs repetidos entre produtos; 921 SKUs gravados defasados; erros `mvf_*` sem tradução; tabela sem auditoria e sem Realtime. |

## Regra do casamento — casos (A × B × B')

**Catálogo de exemplo:**
- `I1` = `OPVL1497AZ042` (Azul/Índigo).
- `I2` = `OPVL1497AZ` (Azul sem apelido, mesmo produto).
- `I3` = `OPVL1497PT213`.
- `D` = `ACBO0171BG118`, em 2 produtos.

Tamanhos da Ave Rara: `{"G":"G","M":"M","P":"P","34":"34",…,"44":"44","GG":"GG","PP":"PP","PPP":"3P"}`.
**B** = depois do SKU não pode vir letra nem número, e o mais longo vence. **B'** = recomendada (decisão 1).

| # | Arquivo | A | B | B' |
|---|---|---|---|---|
| 1 | `OPVL1497PT213.jpg` | I3 | I3 | I3 |
| 2 | `OPVL1497PT213P.jpg` (tamanho colado) | I3 | sem SKU | I3 |
| 3 | `OPVL1497PT213-P.jpg` / `_M` / ` (1)` / ` copia` | I3 | I3 | I3 |
| 5 | `OPVL1497PT21340.jpg` | I3 | sem SKU | I3 |
| 6/7 | `…PT2133P.jpg` / `…PT213PPP.jpg` (sigla / nome do tamanho) | I3 | sem SKU | I3 |
| 11 | `OPVL1497AZ042M.jpg` | **ambíguo** (I1 e I2) | sem SKU | I1 |
| 12 | `OPVL1497AZM.jpg` | I2 | sem SKU | I2 |
| 13 | `OPVL1497AZ042M.jpg` com I1 **fora** do catálogo | **I2 — lugar errado, calado** | sem SKU | sem SKU |
| 14/15 | `…PT213P2.jpg` / `…PT213final.jpg` | I3 | sem SKU | **sem SKU** (custo de B') |
| 16 | `ACBO0171BG118.jpg` | repetido | repetido | repetido |
| 17 | `OPVM0582VM112P.jpg` (SKU antigo) | sem SKU | sem SKU | sem SKU |
| 25 | `OPVL1497AZ042.jpg` | **ambíguo** | I1 | I1 |

**Normalização** (igual dos dois lados; só o arquivo perde a extensão):
1. Tira a extensão só se for de imagem (`jpg jpeg png webp gif heic heif avif bmp tif tiff`, sem diferenciar
   caixa).
2. `trim`.
3. `normalize("NFD")` e remoção de `[̀-ͯ]`. O macOS entrega nomes decompostos.
4. MAIÚSCULAS.
5. Cada caractere de `[\s\-_./]` vira `-`.

Letras e números ficam. Outros símbolos ficam como estão e contam como fronteira. Nunca se apaga separador, para
não destruir a fronteira (`REF (1)` não pode virar `REF1`).

**Índice:**
- `Map<chave, ItemCatalogo[]>`: duas linhas com a mesma chave = SKU repetido.
- Lista dos comprimentos distintos, do maior para o menor.
- Por arquivo: `O(nº de comprimentos)` buscas no mapa (`nome.slice(0, L)`).
- Os tamanhos da loja = chaves ∪ valores de `tamanhos_sku`, normalizados.

## Mapa de arquivos

| Arquivo | Responsabilidade | Tarefa |
|---|---|---|
| `src/lib/import/fotos-cor/tipos.ts` | Tipos compartilhados (`ItemCatalogo`, `VarianteServidor`, `AlvoCor`, `Motivo`, `PlanoFotos`, `ResultadoFoto`) | 1, 3, 5 |
| `src/lib/import/fotos-cor/casar.ts` | Normalização, índice e casamento (puro) | 1 |
| `src/lib/import/fotos-cor/catalogo.ts` | `formatoAteCor`, `montarCatalogo` (puro) e `carregarCatalogo` (leituras com RLS) | 2 |
| `src/lib/import/fotos-cor/estado-cores.ts` | `carregarEstadoCores` (`_listar` por produto, com concorrência) | 3 |
| `src/lib/import/fotos-cor/plano.ts` | `modelosCasados` e `montarPlano` (puro) | 3 |
| `src/lib/import/fotos-cor/textos.ts` | Textos PT de motivos e bloqueios, e `mensagemFotoCor` | 3, 5 |
| `src/lib/import/fotos-cor/gravar.ts` | `gravarFotosPorCor` (runner isolado por foto) | 5 |
| `src/lib/import/fotos-cor/relatorio.ts` | `montarRelatorioFotos` e `nomeArquivoRelatorioFotos` | 5 |
| `src/lib/import/oferta.ts` (modificar) | `podeImportarFotosCor` | 4 |
| `src/components/importar/fotos-cor/ImportarFotosPorCor.tsx` | Máquina de fases do modo | 4, 5 |
| `src/components/importar/fotos-cor/PreviaFotosPorCor.tsx` | Prévia (casadas × de fora) | 4 |
| `src/components/importar/fotos-cor/ResultadoFotosPorCor.tsx` | Resultado e botão de relatório | 5 |
| `src/routes/_authenticated/cadastro.importar.tsx` (modificar) | Cabeçalho comum e alternância "Planilha \| Fotos por cor" | 4 |
| `src/lib/manual/conteudo/outros.ts` (modificar) | Seção `fotos-por-cor` em `IMPORTAR` | 6 |
| `supabase/migrations/20261227100000_modelo_variante_foto_preencher.sql` + `supabase/rollback/…_down.sql` | Só com decisão 3 = B | 5B |

---

### Tarefa 0 — Pré-voo (XS · Sonnet · sem commit)

- [ ] **Passo 1: conferir a base.**
  - `git log --oneline -1 30995b51` existe.
  - `git merge-base --is-ancestor 30995b51 HEAD && echo ok` imprime `ok`; idem com `01286db5` (base do 56º).
  - `git status --short` só mostra `docs/`.
- [ ] **Passo 2: linha de base POR NOME, não só por contagem.**
  - `npx tsc --noEmit` dá 0 erros.
  - `npx vitest run tests/unit --reporter=json --outputFile=<scratchpad da sessão>/ifc-base-unit.json`, depois
    extraia os nomes completos (arquivo › teste) com `status: "failed"` para `ifc-base-falhas.txt`.
  - O total tem de ser 26, nos 7 arquivos de Global Constraints; se houver algo além, PARE e reporte.
  - `npx vitest run tests/unit/ui-padroes-antidrift.test.ts 2>&1 | tee …/ifc-base-antidrift.txt`. Este arquivo já
    falha e esconderia uma violação nova.
- [ ] **Passo 3: cópia local e md5 de referência.** Rode
  `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres psql "$DATABASE_URL" -At -c "select proname, md5(prosrc) from pg_proc where proname in ('modelo_variante_foto_salvar','_modelo_variante_foto_salvar_core','modelo_variante_fotos_listar') order by 1"`.
  O resultado esperado começa por `92ac7a0c`, `f53aceef` e `b8653db2`.

### Tarefa 1 — Matcher puro (M · Sonnet executa · revisão Opus)

**Pré-requisito:** decisão 1. O texto abaixo segue B'. Se o dono escolher A, `fronteiraValida` devolve sempre
`true` e as expectativas dos casos passam a ser as da coluna A da tabela acima.

**Files:**
- Create: `src/lib/import/fotos-cor/tipos.ts`, `src/lib/import/fotos-cor/casar.ts`
- Create: `tests/fixtures/fotos-cor-casos.ts`, `tests/unit/fotos-cor-casar.test.ts`

**Interfaces:**
- Consumes: nenhuma.
- Produces:
```ts
// tipos.ts
export type Origem = "interno" | "revenda" | "importado";
export type ItemCatalogo = {
  skuCor: string; modeloId: string; familiaId: string; versao: number | null; nome: string; ref: string;
  origem: Origem; corId: string; corApelidoId: string | null; corNome: string | null; apelidoNome: string | null;
  reprovado: boolean;
};
// casar.ts
export const EXTENSOES_IMAGEM: readonly string[];
export function tirarExtensaoImagem(nome: string): string;
export function chaveComparacao(s: string): string;
export type IndiceSku = {
  ativos: Map<string, ItemCatalogo[]>; reprovados: Map<string, ItemCatalogo[]>;
  comprimentos: number[]; tamanhos: string[];
};
export function indexarCatalogo(itens: ItemCatalogo[], tamanhosSku: Record<string, string> | null): IndiceSku;
export type ResultadoCasamento =
  | { tipo: "casou"; item: ItemCatalogo; resto: string }
  | { tipo: "sem_sku" }
  | { tipo: "ambiguo"; candidatos: ItemCatalogo[] }
  | { tipo: "sku_repetido"; itens: ItemCatalogo[] }
  | { tipo: "reprovado"; item: ItemCatalogo };
export function casarNomeArquivo(nomeArquivo: string, indice: IndiceSku): ResultadoCasamento;
```

- [ ] **Passo 1: escrever a fixture `tests/fixtures/fotos-cor-casos.ts`.**
  - **Catálogo:**
    - `I1` `OPVL1497AZ042` (VESTIDO SUELEN · AZUL/INDIGO).
    - `I2` `OPVL1497AZ` (mesmo modelo · AZUL).
    - `I3` `OPVL1497PT213`.
    - `I4a`/`I4b` `ACBO0171BG118` (CLUTCH ELARA, 2 modelos, famílias diferentes).
    - `I5` `OPVM0595VM099`.
    - `I6` `OPVC1614OW001` com `reprovado: true`.
  - `TAMANHOS_AVE` = o mapa da Ave Rara da seção anterior.
  - **`CASOS: { n; nome; esperado; semI1?: true; porque }[]`**, onde `esperado` é `"casou:<skuCor>"`, `"sem_sku"`,
    `"ambiguo"`, `"sku_repetido"` ou `"reprovado"`, com os 25 casos:
    1. `OPVL1497PT213.jpg` → `casou:OPVL1497PT213`
    2. `OPVL1497PT213P.jpg` → `casou:OPVL1497PT213`
    3. `OPVL1497PT213-P.jpg` → `casou:OPVL1497PT213`
    4. `OPVL1497PT213_M.JPG` → `casou:OPVL1497PT213`
    5. `OPVL1497PT21340.jpg` → `casou:OPVL1497PT213`
    6. `OPVL1497PT2133P.jpg` → `casou:OPVL1497PT213`
    7. `OPVL1497PT213PPP.jpg` → `casou:OPVL1497PT213`
    8. `OPVL1497PT213 (1).jpg` → `casou:OPVL1497PT213`
    9. `OPVL1497PT213 copia.png` → `casou:OPVL1497PT213`
    10. `opvl1497pt213-final.webp` → `casou:OPVL1497PT213`
    11. `OPVL1497AZ042M.jpg` → `casou:OPVL1497AZ042`
    12. `OPVL1497AZM.jpg` → `casou:OPVL1497AZ`
    13. `OPVL1497AZ042M.jpg` com `semI1` → `sem_sku`
    14. `OPVL1497PT213P2.jpg` → `sem_sku`
    15. `OPVL1497PT213final.jpg` → `sem_sku`
    16. `ACBO0171BG118.jpg` → `sku_repetido`
    17. `OPVM0582VM112P.jpg` → `sem_sku`
    18. `OPVC1614OW001.jpg` → `reprovado`
    19. `IMG_4521.jpg` → `sem_sku`
    20. `OPVL1497PT213` (sem extensão) → `casou:OPVL1497PT213`
    21. `OPVL1497AZ.M.jpg` → `casou:OPVL1497AZ`
    22. `ÓPVL1497PT213.jpg` → `casou:OPVL1497PT213`
    23. `"OPVL1497PT213 cópia.jpg"` (NFD: "o" + acento combinante) → `casou:OPVL1497PT213`
    24. `.jpg` → `sem_sku`
    25. `OPVL1497AZ042.jpg` → `casou:OPVL1497AZ042`
  - Acrescentar como casos 26+ os nomes reais que o dono mandar (decisão 6), com a expectativa conferida por ele.
- [ ] **Passo 2: escrever `tests/unit/fotos-cor-casar.test.ts`.**
  - `it.each(CASOS)` monta `indexarCatalogo(semI1 ? catálogo sem I1 : catálogo, TAMANHOS_AVE)` e confere
    `resumo(casarNomeArquivo(nome, indice)) === esperado`, onde `resumo` dá `casou:<skuCor>` ou `tipo`.
  - No caso 11, `resto === "M"`; no caso 1, `resto === ""`.
  - Caso 16: `itens.map(i => i.modeloId)` tem os 2 modelos.
  - `chaveComparacao("Ref_a.b c/d")` é `"REF-A-B-C-D"`.
  - `tirarExtensaoImagem("REF.AZ")` é `"REF.AZ"` (não é extensão de imagem).
  - `tirarExtensaoImagem("x.JPEG")` é `"x"`.
  - **Desempenho:** `indexarCatalogo` de 5.000 itens sintéticos mais 500 nomes casados em menos de 200 ms
    (`performance.now()`).
- [ ] **Passo 3:** `npx vitest run tests/unit/fotos-cor-casar.test.ts` deve FALHAR (módulo inexistente).
- [ ] **Passo 4: implementar `casar.ts`.**
```ts
const ALNUM = /[A-Z0-9]/;
function fronteiraValida(resto: string, tamanhos: string[]): boolean {
  if (resto === "" || !ALNUM.test(resto[0])) return true;
  return tamanhos.some((t) => resto === t || (resto.startsWith(t) && !ALNUM.test(resto[t.length])));
}
function candidatos(n: string, mapa: Map<string, ItemCatalogo[]>, ix: IndiceSku) {
  const out: { chave: string; itens: ItemCatalogo[]; resto: string }[] = [];
  for (const L of ix.comprimentos) {
    if (L > n.length) continue;
    const chave = n.slice(0, L); const itens = mapa.get(chave);
    if (itens && fronteiraValida(n.slice(L), ix.tamanhos)) out.push({ chave, itens, resto: n.slice(L) });
  }
  return out;
}
// casarNomeArquivo: n = chaveComparacao(tirarExtensaoImagem(nome).trim()); n === "" → sem_sku.
// c = candidatos(n, ix.ativos); 0 → (candidatos(n, ix.reprovados) com 1 chave e 1 item → reprovado; senão sem_sku);
// ≥2 chaves → ambiguo (todos os itens); 1 chave com ≥2 itens → sku_repetido; senão casou {item, resto}.
```
  `indexarCatalogo` separa `reprovado` em `reprovados`. `comprimentos` são os comprimentos distintos das chaves
  dos **dois** mapas, em ordem decrescente. `tamanhos` = chaves ∪ valores de `tamanhosSku`, passados por
  `chaveComparacao`, não vazios, sem repetição.
- [ ] **Passo 5:** `npx vitest run tests/unit/fotos-cor-casar.test.ts` deve PASSAR.
- [ ] **Passo 6: commit** `feat(importar-fotos-cor): matcher puro por SKU ate a cor (regra B')`.

### Tarefa 2 — Catálogo de SKU até a cor (M/L · Sonnet executa · revisão Opus)

**Files:**
- Create: `src/lib/import/fotos-cor/catalogo.ts`
- Create: `tests/unit/fotos-cor-catalogo.test.ts`, `tests/integration/fotos-cor-catalogo-antidrift.test.ts`

**Interfaces:**
- Consumes: `ItemCatalogo` (Tarefa 1); `SkuConfig`, `normalizarSkuConfig`, `normalizarRefSku`, `resolverSku`
  (`src/lib/sku-montar.ts`); `ehReprovadoStatus` (`src/lib/reprovado.ts`); `buscarTodas`
  (`src/lib/buscar-todas.ts`).
- Produces:
```ts
export type ParCor = { cor_id: string | null; cor_apelido_id: string | null };
export type DadosCatalogo = {
  skuConfig: unknown; tamanhosSku: unknown;
  modelos: { id: string; nome: string | null; ref: string | null; origem: string | null; versao: number | null;
             modelo_base_id: string | null; status_planejamento: string | null; status_desenvolvimento: string | null }[];
  tecido1: { modelo_id: string; cores: ParCor[] }[];
  produtos: { modelo_id: string; origem: "revenda" | "importado"; cores: ParCor[] }[];
  cores: { id: string; nome: string; sigla_sku: string | null }[];
  apelidos: { id: string; nome: string; sigla_sku: string | null }[];
};
export type Catalogo = {
  bloqueio: null | "sem_formato" | "formato_sem_ref" | "formato_invalido";
  tamanhoNoMeio: boolean; itens: ItemCatalogo[]; tamanhosSku: Record<string, string> | null;
  contagem: { produtos: number; semRef: number; semSigla: number; reprovados: number };
};
export function formatoAteCor(cfg: SkuConfig): SkuConfig;
export function montarCatalogo(d: DadosCatalogo): Catalogo;
export async function carregarCatalogo(
  sb: SupabaseClient, o: { tenantId: string; comRevenda: boolean; comImportado: boolean },
): Promise<DadosCatalogo>;
```

- [ ] **Passo 1: testes unitários (`tests/unit/fotos-cor-catalogo.test.ts`).**
  - **`formatoAteCor`:**
    - `[ref,cor_base,cor_apelido,tamanho]` com `{}` dá `[ref,cor_base,cor_apelido]`.
    - `[ref,tamanho,cor_base]` com `{"ref|tamanho":"-","tamanho|cor_base":"_"}` dá partes `[ref,cor_base]` e
      `separadores["ref|cor_base"] === "_"`. `montarSku` dá `"REF_AZ"`.
    - `[tamanho,ref,cor_base]` com `{"tamanho|ref":"-","ref|cor_base":"."}` dá `[ref,cor_base]`, e `montarSku`
      dá `"REF.AZ"`.
    - Sem `tamanho`: devolve igual.
  - **`montarCatalogo`:**
    - `skuConfig` nulo ou `partes: []` → `bloqueio: "sem_formato"`.
    - Sem `ref` nas partes → `"formato_sem_ref"`.
    - JSON inválido → `"formato_invalido"`.
    - Modelo com `ref` `"  "` → fora, `semRef: 1`.
    - Interno com 2 linhas de Tecido 1 repetindo `(cor, apelido)` → 1 item.
    - Revenda usa `produtos`.
    - Cor sem `sigla_sku` → fora, `semSigla: 1`.
    - Apelido sem sigla com formato `[ref,cor_base,cor_apelido]` → SKU = REF + sigla da cor (regra D4 do
      `resolverSku`).
    - `status_desenvolvimento "Reprovado"` → `reprovado: true`, `reprovados: 1`.
    - `familiaId = modelo_base_id ?? id`.
    - `tamanhoNoMeio` é true só quando `tamanho` não é a última parte.
  - **`carregarCatalogo`** com `fakeSbTabelas` (`tests/unit/import-fake-sb.ts`):
    - Lê as 7 tabelas (`consultas` conta 1 `select` por página).
    - Achata os embeds no formato `DadosCatalogo`.
    - Pula PA/PI quando `comRevenda` ou `comImportado` é falso.
    - Propaga o erro de qualquer leitura.
- [ ] **Passo 2:** rodar e ver FALHAR.
- [ ] **Passo 3: implementar `catalogo.ts`.**
  - `formatoAteCor` espelha o bloco SQL `20261219160000_exportar_agrupar_conjunto.sql:228-247`:
    - Remove `tamanho` das partes.
    - Se estava no meio e existe `separadores["tamanho|<próx>"]`, grava o mesmo valor em `"<ant>|<próx>"`.
    - Mantém os demais separadores.
  - `montarCatalogo`:
    - `normalizarSkuConfig(skuConfig)`: se falhar, `formato_invalido`; com `null` ou sem partes, `sem_formato`;
      sem `ref`, `formato_sem_ref`.
    - Para cada modelo: `ref = normalizarRefSku(m.ref)`; vazio → `semRef++`. Os pares vêm de `tecido1` (interno,
      quando `origem ?? "interno"` é `"interno"`) ou de `produtos` (origem igual). Descartar `cor_id` nulo e
      deduplicar por `cor_id|cor_apelido_id`.
    - `resolverSku({ cfg: formatoAteCor(cfg), ref: m.ref, cor, apelido, tamanhoKey: "", tipo: "letra",
      tamanhosSku: null })`; `sku` nulo → `semSigla++`.
    - `tamanhosSku` é `normalizarTamanhosSku(raw)` (ok → valor; senão `null`).
  - `carregarCatalogo` — só `.select/.eq/.order/.range/.maybeSingle` (o fake não tem `.not`), com o filtro de
    `modelo_id` nulo feito em TS:
    - `tenant_config`: `.select("sku_config, tamanhos_sku").eq("tenant_id", tenantId).maybeSingle()`
    - `modelos`: `"id, nome, ref, origem, versao, modelo_base_id, status_planejamento, status_desenvolvimento"`,
      `.order("id")`, via `buscarTodas`
    - `modelo_tecidos`: `"id, modelo_id, modelo_tecido_variantes(variantes_tecido(cor_id, cor_apelido_id))"`,
      `.eq("tipo","tecido").eq("numero",1).order("id")`
    - `produtos_acabados`: `"id, modelo_id, produto_acabado_variantes(cor_id, cor_apelido_id)"`;
      `produtos_importados`: `"id, modelo_id, produto_importado_variantes(cor_id, cor_apelido_id)"`; ambos
      `.order("id")`
    - `cores` e `cores_apelido`: `"id, nome, sigla_sku"`, `.order("id")`
- [ ] **Passo 4: anti-drift de integração (`tests/integration/fotos-cor-catalogo-antidrift.test.ts`).**
  - Usar `describe.skipIf(!(hasDb && ehBancoLocal()))` e `withTx`.
  - Para **toda** loja com `sku_config` não nulo:
    - Montar `DadosCatalogo` por SQL, como postgres e filtrado por `tenant_id`, com as mesmas colunas acima.
    - `n2 = _exportar_produtos_core(tenant, NULL, NULL, ARRAY['ref_sku'], ARRAY['2'], NULL, 0)->'niveis'->'2'`,
      só as linhas com `_variante_ordem`.
    - Para cada `_modelo_id` com `ref` não vazia: o conjunto de `ref_sku` não nulos do n2 tem de estar contido
      no conjunto de `skuCor` do TS para aquele modelo.
    - Modelo sem REF: o TS tem 0 itens dele.
    - Ave Rara: o TS tem pelo menos 1.200 itens (sanidade).
  - **Formatos sintéticos:** na mesma txn, `UPDATE tenant_config SET sku_config = …` da Loja Teste
    (`TENANT_TESTE`), sem claims, com 3 formatos (tamanho no meio, tamanho no início, separadores `-`), e repetir
    a comparação. Rollback ao fim.
  - Rode: `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/fotos-cor-catalogo-antidrift.test.ts`.
    Esperado: PASS.
- [ ] **Passo 5:** `npx vitest run tests/unit/fotos-cor-catalogo.test.ts` deve PASSAR.
- [ ] **Passo 6: commit** `feat(importar-fotos-cor): catalogo de SKU ate a cor (espelho do Exportar nivel 2 + anti-drift)`.

### Tarefa 3 — Estado das cores + plano puro + textos (M · Sonnet)

**Files:**
- Create: `src/lib/import/fotos-cor/estado-cores.ts`, `src/lib/import/fotos-cor/plano.ts`,
  `src/lib/import/fotos-cor/textos.ts`
- Modify: `src/lib/import/fotos-cor/tipos.ts`
- Create: `tests/unit/fotos-cor-plano.test.ts`, `tests/unit/fotos-cor-estado.test.ts`

**Interfaces:**
- Consumes: `IndiceSku`, `casarNomeArquivo`, `tirarExtensaoImagem`, `chaveComparacao` (Tarefa 1); `Catalogo`
  (Tarefa 2); `chaveVariante` (`src/lib/armario/variante-chave.ts:38`).
- Produces:
```ts
// tipos.ts (acrescentar)
export type VarianteServidor = { variante_tecido_id: string | null; produto_variante_id: string | null;
  cor_id: string | null; cor_apelido_id: string | null; cor_nome: string | null; cor_apelido_nome: string | null;
  ordem: number | null; foto_path: string | null };
export type ArquivoEntrada = { id: string; nome: string; bytes: number; mime: string };
export type AlvoCor = { modeloId: string; varianteTecidoId: string | null; produtoVarianteId: string | null;
  corId: string | null; corApelidoId: string | null };
export type Motivo =
  | { codigo: "nao_imagem" } | { codigo: "formato_nao_suportado"; extensao: string } | { codigo: "grande_demais"; mb: number }
  | { codigo: "sem_sku" } | { codigo: "ambiguo"; candidatos: ItemCatalogo[] } | { codigo: "sku_repetido"; itens: ItemCatalogo[] }
  | { codigo: "reprovado"; item: ItemCatalogo } | { codigo: "cor_nao_encontrada"; item: ItemCatalogo }
  | { codigo: "cor_repetida_no_produto"; item: ItemCatalogo } | { codigo: "ja_tinha_foto"; item: ItemCatalogo }
  | { codigo: "outra_foto_no_lote"; item: ItemCatalogo; vencedor: string } | { codigo: "desmarcada"; item: ItemCatalogo };
export type LinhaAGravar = { arquivoId: string; nome: string; item: ItemCatalogo; alvo: AlvoCor; chaveAlvo: string;
  alternativas: { arquivoId: string; nome: string }[] };
export type PlanoFotos = { aGravar: LinhaAGravar[]; deFora: { arquivoId: string; nome: string; motivo: Motivo }[] };
// estado-cores.ts
export async function carregarEstadoCores(sb: SupabaseClient, modeloIds: string[],
  o?: { concorrencia?: number; onProgresso?: (feito: number, total: number) => void }): Promise<Map<string, VarianteServidor[]>>;
// plano.ts
export const LIMITES: { maxArquivos: number; maxBytes: number; extensoes: readonly string[] };
export function modelosCasados(arquivos: ArquivoEntrada[], indice: IndiceSku): string[];
export function montarPlano(arquivos: ArquivoEntrada[], indice: IndiceSku, estado: Map<string, VarianteServidor[]>,
  escolhas?: { escolhido?: Map<string, string>; desmarcados?: Set<string> }): PlanoFotos;
// textos.ts
export function textoMotivo(m: Motivo): string;
export const TEXTO_BLOQUEIO: Record<"sem_formato" | "formato_sem_ref" | "formato_invalido" | "catalogo_vazio", string>;
export const TEXTO_TAMANHO_NO_MEIO: string; export const TEXTO_LIMITE_LOTE: string;
```

- [ ] **Passo 1: testes (`fotos-cor-plano.test.ts`)**, com o catálogo da fixture da Tarefa 1 e o `estado` montado
  à mão:
  - `x.heic` → `formato_nao_suportado` (`extensao: "HEIC"`); 25 MB → `grande_demais` (`mb: 25`);
    `application/pdf` → `nao_imagem`. Essas verificações rodam **antes** do casamento.
  - Casou com cor livre → `aGravar` com `alvo.varianteTecidoId` vindo do estado (casamento por
    `cor_id` + `cor_apelido_id`). `chaveAlvo = chaveVariante({ modelo_id, variante_tecido_id, … })`.
  - O estado tem `foto_path` → `ja_tinha_foto`. Sem a cor → `cor_nao_encontrada`. 2 variantes com a mesma cor →
    `cor_repetida_no_produto`.
  - **3 arquivos da mesma cor** (`OPVL1497PT213-P.jpg`, `OPVL1497PT213.jpg`, `OPVL1497PT213 (1).jpg`), em
    **qualquer ordem de entrada**:
    - O vencedor é `OPVL1497PT213.jpg` (resto mais curto; empate por
      `localeCompare(…, "pt-BR", { numeric: true, sensitivity: "base" })`, depois `id`).
    - Os outros dois → `outra_foto_no_lote` com `vencedor: "OPVL1497PT213.jpg"`.
    - `alternativas` do vencedor lista os 2.
  - `escolhido.set(chaveAlvo, idDoTerceiro)` troca o vencedor.
  - `desmarcados.add(id)` → `desmarcada`, e **não** promove outro arquivo.
  - **Idempotência:** com o estado inteiro com foto → `aGravar.length === 0` e todos `ja_tinha_foto`.
  - `modelosCasados` devolve ids únicos, só de quem casou.
  - **Textos:** `textoMotivo` cobre todo `codigo` (laço sobre uma lista exaustiva) e fixa, palavra por palavra,
    os de `sku_repetido`, `ja_tinha_foto` e `sem_sku`, abaixo.
- [ ] **Passo 2: testes (`fotos-cor-estado.test.ts`)** com `fakeSbTabelas` e `respostaRpc`:
  - 13 modelos com `concorrencia: 6` → no máximo 6 chamadas em voo (contador no fake com `await` de microtarefa).
  - `onProgresso` chega a `(13, 13)`.
  - O mapa tem as 13 chaves.
  - Uma RPC com erro → a promessa rejeita. A tela nunca decide "sem foto" a partir de uma leitura que falhou
    (regra P-57).
- [ ] **Passo 3:** rodar e ver FALHAR.
- [ ] **Passo 4: implementar os três arquivos.**
  - `estado-cores.ts`: chama `sb.rpc("modelo_variante_fotos_listar" as any, { _modelo_id })` num pool simples.
  - `plano.ts`: ordem por arquivo = (1) checagem de arquivo pela extensão de `nome` e `mime`; (2) casamento;
    (3) estado; (4) agrupar por `chaveAlvo` e eleger o vencedor; (5) desmarcados. `deFora` vem ordenado por
    `codigo` e depois por `nome`.
  - **`textos.ts` — textos exatos** (`{p}` = `nome`, `{c}` = rótulo da cor por `corApelidoLabel`, `{s}` = `skuCor`):
    - `sem_sku`: "Nenhum SKU da loja no começo do nome. O nome precisa começar pelo SKU até a cor do produto." (O
      exemplo com SKU real da loja fica na introdução da tela, Tarefa 4.)
    - `ambiguo`: "Mais de um SKU serve para este nome: {lista "s (p · c)"}. Renomeie deixando só um possível."
    - `sku_repetido`: "O SKU {s} pertence a {n} produtos: {lista "p vN"}. Corrija o cadastro para importar."
    - `reprovado`: "{p} · {c} está reprovado — não recebe foto."
    - `cor_nao_encontrada`: "A cor {c} não está no produto {p} (confira o Tecido 1 ou as cores do produto e salve o card)."
    - `cor_repetida_no_produto`: "A cor {c} aparece mais de uma vez no produto {p} — envie pelo card (Anexos › Foto por cor)."
    - `ja_tinha_foto`: "{p} · {c} já tem foto — a importação não troca foto. Para trocar, use o card (Anexos › Foto por cor)."
    - `outra_foto_no_lote`: "Outra foto deste lote vai para {p} · {c}: {vencedor}."
    - `desmarcada`: "Você marcou para não importar."
    - `nao_imagem`: "Não é uma imagem."
    - `formato_nao_suportado`: "Formato {EXT} não aceito — envie JPG, PNG ou WEBP (foto HEIC do iPhone: exporte como JPG)."
    - `grande_demais`: "Arquivo de {mb} MB — o limite é 20 MB por foto."
  - **`TEXTO_BLOQUEIO`:**
    - `sem_formato`: "A loja ainda não tem Formato do SKU. Configure em Config da Loja › Formato do SKU para importar fotos por cor."
    - `formato_sem_ref`: "O Formato do SKU da loja não usa a REF — o SKU até a cor se repete entre produtos e não serve para casar fotos."
    - `formato_invalido`: "O Formato do SKU da loja está inválido. Revise em Config da Loja."
    - `catalogo_vazio`: "Nenhum produto da loja tem SKU até a cor (faltam REF ou siglas de cor)."
  - `TEXTO_TAMANHO_NO_MEIO`: "No formato da loja o tamanho fica no meio do SKU: o nome do arquivo precisa começar
    pelo SKU até a cor sem o tamanho (o mesmo do Exportar dados › nível Cor)."
  - `TEXTO_LIMITE_LOTE`: "Selecione no máximo 500 fotos por vez."
- [ ] **Passo 5:** os dois testes devem PASSAR.
- [ ] **Passo 6: commit** `feat(importar-fotos-cor): plano puro (casadas x de fora) e textos dos motivos`.

### Tarefa 4 — Modo "Fotos por cor" no Importar + prévia (L · Sonnet executa · revisão Opus)

**Files:**
- Modify: `src/routes/_authenticated/cadastro.importar.tsx`, `src/lib/import/oferta.ts`
- Create: `src/components/importar/fotos-cor/ImportarFotosPorCor.tsx`,
  `src/components/importar/fotos-cor/PreviaFotosPorCor.tsx`
- Create: `tests/unit/fotos-cor-oferta.test.ts`, `tests/unit/fotos-cor-previa-render.test.ts`
- Test (já existe e LÊ o fonte da rota): `tests/unit/import-analise-identificacao.test.ts:273-280`. Ele exige, em
  `cadastro.importar.tsx`, `disabled={readOnly || pendenciasTotal > 0}` e
  `contarPendencias(porTipo[t].agregado.entidades as EntidadeAgregada[])`. O componente da planilha continua
  **no mesmo arquivo**, e essas linhas não mudam.

**Interfaces:**
- Consumes: Tarefas 1–3; `useTenantModules`, `useAuth().canEdit`, `useReadOnly`, `useActiveTenantId`.
- Produces:
```ts
export function podeImportarFotosCor(o: { criacao: boolean; editarImportar: boolean;
  editarPlanejamento: boolean; editarDesenvolvimento: boolean }): boolean; // oferta.ts
export type PreviaFotosPorCorProps = { plano: PlanoFotos; arquivos: Map<string, File>;
  contagem: Catalogo["contagem"]; desmarcados: Set<string>;
  onEscolher: (chaveAlvo: string, arquivoId: string) => void; onAlternarImportar: (arquivoId: string) => void };
export function ImportarFotosPorCor(p: { onOcupado: (ocupado: boolean) => void }): JSX.Element;
```

- [ ] **Passo 1: testes.**
  - `fotos-cor-oferta.test.ts`: tabela-verdade de `podeImportarFotosCor`. É true só com `criacao`,
    `editarImportar` e (`editarPlanejamento` ou `editarDesenvolvimento`).
  - `fotos-cor-previa-render.test.ts` (padrão `// @vitest-environment happy-dom` + `createRoot`/`act`, como em
    `tests/unit/exportar-tecido-shooting-render.test.ts`):
    - Mostra "N vão receber foto" e "M ficam de fora".
    - Cada linha casada mostra produto, REF, cor e SKU até a cor.
    - Os de fora aparecem agrupados por motivo, com o texto de `textoMotivo`.
    - O `select` "Usar outra foto" chama `onEscolher(chaveAlvo, id)`.
    - A caixa "importar" chama `onAlternarImportar(id)`.
    - Plano vazio: "Nenhuma foto vai ser gravada".
- [ ] **Passo 2:** rodar e ver FALHAR.
- [ ] **Passo 3: rota.**
  - Renomeie o componente atual para `ImportarPlanilha` e tire dele o `<header>`.
  - Acrescente a prop `onOcupado?: (b: boolean) => void`, chamada num efeito com
    `fase === "analisando" || fase === "analisado" || fase === "importando"`.
  - O novo `ImportarDadosPage` renderiza o `<header>` com `Tabs` "Planilha | Fotos por cor". A aba "Fotos por cor"
    só existe quando `podeImportarFotosCor(…)` é true. As abas ficam `disabled` enquanto `ocupado`.
  - O wrapper renderiza `<ImportarPlanilha/>` ou `<ImportarFotosPorCor/>`, montando só o ativo (cada um tem a
    própria `PageActionBar`).
  - **Nada mais** muda no fluxo da planilha.
- [ ] **Passo 4: `ImportarFotosPorCor`** — fases `vazio → conferindo → previa`, mais `bloqueado` e `erro`.
  - **Introdução (fase `vazio`):** "Selecione as fotos, sem planilha. Cada foto vai para o produto × cor cujo SKU até
    a cor está no COMEÇO do nome do arquivo. Só cores sem foto recebem; nada é gravado antes de Confirmar." O
    exemplo é montado com o SKU do 1º item do catálogo, assim que ele carrega: "Ex.: {skuCor}.jpg ou
    {skuCor}-P.jpg".
  - **Seleção:** `input type="file" multiple accept="image/*,.heic,.heif"`.
    - Com mais de `LIMITES.maxArquivos` arquivos: `toast.error(TEXTO_LIMITE_LOTE)` e permanece em `vazio`.
    - Cada arquivo recebe o id `String(índice)` e é guardado num `Map<string, File>`.
  - **Catálogo ao abrir o modo:** o catálogo é lido ao entrar no modo, para mostrar o bloqueio e o exemplo antes da
    seleção, e é lido **de novo** em cada conferência (nunca se confere com catálogo velho).
  - **Conferência:**
    1. `carregarCatalogo` (com `comRevenda = modules.produto_acabado` e `comImportado = modules.produto_importado`)
       e `montarCatalogo`. Com `bloqueio`, ou com catálogo sem itens (`catalogo_vazio`), vai para `bloqueado`,
       com o texto num aviso âmbar.
    2. `indexarCatalogo`.
    3. `modelosCasados`.
    4. `carregarEstadoCores`, com progresso "Conferindo as cores… k/n".
    5. `montarPlano`.
  - **Erro de leitura:** aviso "Não foi possível conferir o catálogo/as cores." com o botão "Tentar de novo", que
    repete sem perder os arquivos.
  - **Prévia:**
    - `PreviaFotosPorCor`, com uma linha de informação: "Catálogo: X cores com SKU · Y produtos sem REF fora ·
      Z cores sem sigla fora".
    - `TEXTO_TAMANHO_NO_MEIO` em âmbar quando `tamanhoNoMeio`.
    - `escolhido` e `desmarcados` ficam no estado e recalculam o plano com `useMemo`.
  - **`PageActionBar`:** "Recomeçar" (ghost, ArrowLeft) e o resumo "N vão receber · M ficam de fora". O
    Confirmar entra na Tarefa 5.
  - **Troca de loja:** `useEffect` em `tenantId` volta para `vazio`.
  - `onOcupado(fase === "conferindo" || fase === "previa")`.
  - **Miniaturas:** só nas linhas casadas, com `URL.createObjectURL` revogado no desmonte e
    `<img loading="lazy" decoding="async">` de 56 px.
- [ ] **Passo 5:** os dois testes novos e `tests/unit/import-analise-identificacao.test.ts` devem PASSAR.
  `npx tsc --noEmit` limpo.
- [ ] **Passo 6: commit** `feat(importar-fotos-cor): modo Fotos por cor no Importar Dados com previa`.

### Tarefa 5B — Função `modelo_variante_foto_preencher` (M · Sonnet executa · revisão Opus) — **ENTRA (decisão 3 = B, ruling 09/12)**

**Files:**
- Create: `supabase/migrations/20261227100000_modelo_variante_foto_preencher.sql`,
  `supabase/rollback/20261227100000_modelo_variante_foto_preencher_down.sql`
- Create: `tests/integration/modelo-variante-foto-preencher.test.ts`

**Interfaces:**
- Produces: `public.modelo_variante_foto_preencher(_modelo_id uuid, _variante_tecido_id uuid,
  _produto_variante_id uuid, _foto_path text) RETURNS text`, que devolve `'gravado'` ou `'ja_tinha'`.

- [ ] **Passo 0: prefixo livre.**
  `git log --all --name-only --format= -- 'supabase/migrations/' | grep -c '20261227100000'` deve dar `0`. Se não
  der, use o próximo prefixo livre e atualize as referências.
- [ ] **Passo 1: testes de integração** (txn revertida; `aplicarArquivo` do `mig-txn.ts`; semeadura igual à de
  `tests/integration/modelo-variante-fotos.test.ts:27-60`; `comoUsuario`):
  - (a) Cor vazia → `'gravado'`, e o `_listar` mostra o path.
  - (b) 2ª chamada com outro path → `'ja_tinha'`, e o path não muda.
  - (c) Depois de um `modelo_variante_foto_salvar` manual → `'ja_tinha'`.
  - (d) Path `''` → `P0001 mvf_path_obrigatorio:`.
  - (e) **Espelho:** 6 entradas inválidas recebem o **mesmo** SQLSTATE e o mesmo prefixo antes do `:` em
    `salvar` e em `preencher`:
    - modelo de outra loja;
    - variante de outro modelo;
    - interno com `produto_variante_id`;
    - revenda com `variante_tecido_id`;
    - os dois ponteiros nulos;
    - os dois preenchidos.
  - (f) Usuário comum só com `criacao_planejamento` **sem** editar (padrão `usuarioComum` + `perm` de
    `tests/integration/armario-crud.test.ts:123-136`) → `42501 sem_permissao_pagina:`.
  - (g) ACL: `has_function_privilege('authenticated', core, 'EXECUTE') = false`; o wrapper não tem anon.
  - (h) O `_down` aplica e as 2 funções somem; reaplicar a ida é idempotente.
- [ ] **Passo 2:** rodar (`DATABASE_URL=… npx vitest run tests/integration/modelo-variante-foto-preencher.test.ts`) e
  ver FALHAR.
- [ ] **Passo 3: migration.**
  - **Cabeçalho:** `BEGIN; SET LOCAL lock_timeout='3s';` — só catálogo (`CREATE FUNCTION`), sem trava de tabela.
  - **Guarda:**
    - A tabela e o `uq_mvf_variante` existem.
    - `_seg_exige_pagina(text[])`, `get_user_tenant_id()` e `tenant_module_enabled(text)` existem.
    - `md5(prosrc)` de `_modelo_variante_foto_salvar_core` = `92ac7a0c7e6ae496c54b5d061a05c65f`. A validação
      copiada é desse corpo; se ele mudou, PARE e recopie.
  - **`_modelo_variante_foto_preencher_core`** (DEFINER, `search_path=public`):
    1. `v_path` vazio → `RAISE 'mvf_path_obrigatorio: informe a foto' USING ERRCODE='P0001'`.
    2. Validação **idêntica** às linhas 112-164 do `_salvar_core`: mesmas mensagens e ERRCODE, sem o parâmetro
       de cor.
    3. `INSERT … ON CONFLICT (modelo_id, variante_tecido_id, produto_variante_id, cor_id, cor_apelido_id)
       DO NOTHING RETURNING id`; nulo → `'ja_tinha'`, senão `'gravado'`.
  - **Wrapper:** igual a `:194-203`, chamando o core novo.
  - **ACL e pós-condição:** iguais a `:434-472`, para as 2 funções novas.
  - `NOTIFY pgrst, 'reload schema'`.
  - Nenhum comentário cita helper que a função não chama (aviso do `_down_drop` no CLAUDE.md).
  - **`_down`:** `DROP FUNCTION IF EXISTS` do wrapper e depois do core. Não há dado a guardar.
- [ ] **Passo 4:** o teste deve PASSAR.
- [ ] **Passo 5: commit** `feat(db): modelo_variante_foto_preencher (grava so se a cor esta vazia)`.

### Tarefa 5 — Gravação, Confirmar, resultado e relatório (M · Sonnet executa · revisão Opus)

**Files:**
- Create: `src/lib/import/fotos-cor/gravar.ts`, `src/lib/import/fotos-cor/relatorio.ts`,
  `src/components/importar/fotos-cor/ResultadoFotosPorCor.tsx`
- Modify: `src/components/importar/fotos-cor/ImportarFotosPorCor.tsx`, `src/lib/import/fotos-cor/textos.ts`,
  `src/lib/import/fotos-cor/tipos.ts`
- Create: `tests/unit/fotos-cor-gravar.test.ts`, `tests/unit/fotos-cor-relatorio.test.ts`

**Interfaces:**
- Consumes: `PlanoFotos`, `LinhaAGravar`, `VarianteServidor` (Tarefa 3); `comprimirImagem`; `uploadFile` e `BUCKET`
  (`src/components/planejamento/modelo-shared.ts:14,38`); `baixarAbasXlsx` e `AbaPlanilha`
  (`src/lib/import/template.ts:102,116`); `mensagemErro`.
- Produces:
```ts
export type ResultadoFoto = { arquivoId: string; nome: string; item: ItemCatalogo;
  status: "gravada" | "ja_tinha" | "erro"; mensagem?: string }; // tipos.ts
export type DepsGravacao = { comprimir: (f: File) => Promise<File>; subir: (f: File, prefixo: string) => Promise<string>;
  remover: (path: string) => Promise<void> };
export async function gravarFotosPorCor(sb: SupabaseClient, linhas: (LinhaAGravar & { arquivo: File })[],
  deps: DepsGravacao, o: { concorrencia?: number; onProgresso?: (feito: number, total: number) => void }): Promise<ResultadoFoto[]>;
export function mensagemFotoCor(e: unknown): string; // textos.ts
export function montarRelatorioFotos(plano: PlanoFotos, resultados: ResultadoFoto[]): AbaPlanilha[];
export function nomeArquivoRelatorioFotos(agora?: Date): string; // importacao-fotos-por-cor-AAAA-MM-DD-HHmm.xlsx
```

- [ ] **Passo 1: testes (`fotos-cor-gravar.test.ts`)** com fake `sb.rpc` e `deps` falsos que registram chamadas.
  - **Com decisão 3 = B** (RPC `modelo_variante_foto_preencher`):
    - `'gravado'` → `gravada`, com `subir` chamado com o prefixo `variante-fotos/<modeloId>`.
    - `'ja_tinha'` → `ja_tinha`, e `remover(path)` é chamado.
    - Erro na RPC → `erro`, com mensagem PT, e `remover(path)` é chamado.
    - Erro em `subir` → `erro`, sem RPC.
  - **Ramo da decisão 3 = A: NÃO implementar** (ruling 09/12: decisão 3 = B). Só o ramo com `modelo_variante_foto_preencher`; nenhum código de `_listar`+`_salvar` na gravação (o `_listar` continua só na leitura do estado, Tarefa 3).
  - **Comum aos dois:**
    - 3 linhas com a do meio falhando → 1ª e 3ª `gravada`.
    - `comprimir` devolve `type: "image/heic"` → `erro` ("Formato não aceito…"), sem `subir`.
    - Nunca rejeita.
    - `onProgresso` termina em `(n, n)`.
    - Nunca mais de 3 produtos em voo; dentro de um produto, uma foto por vez.
  - `mensagemFotoCor`:
    - `mvf_variante_invalida` → "A cor não pertence mais a este produto."
    - `mvf_modelo_invalido` → "Produto não encontrado nesta loja."
    - `sem_permissao_pagina` → "Você não tem permissão para editar o Planejamento ou o Desenvolvimento."
    - `modulo_desligado: criacao` → "O módulo Criação está desligado nesta loja."
    - Demais casos → `mensagemErro(e, "Falha ao gravar a foto.")`.
  - `fotos-cor-relatorio.test.ts`:
    - 1 aba "Fotos por cor", com cabeçalhos `["Arquivo","Resultado","Produto","REF","Cor","SKU até a cor","Motivo"]`.
    - Linhas dos `resultados` ("Gravada" / "Já tinha foto" / "Erro") mais as do `plano.deFora` ("Não importada",
      com `textoMotivo`), ordenadas por Resultado e depois por Arquivo.
    - `nomeArquivoRelatorioFotos(new Date(2026,11,9,14,5))` dá
      `"importacao-fotos-por-cor-2026-12-09-1405.xlsx"`.
- [ ] **Passo 2:** rodar e ver FALHAR.
- [ ] **Passo 3: implementar `gravar.ts` e `relatorio.ts`.**
  - `gravar.ts`:
    - Agrupa por `alvo.modeloId` e roda um pool de 3 grupos; dentro do grupo, em sequência.
    - Cada linha fica em `try/catch` próprio.
    - Depois de `comprimir`, aceitar só `image/jpeg`, `image/png` e `image/webp`.
    - O `path` subido é removido (best effort, erro ignorado) em `ja_tinha` e em qualquer erro depois do upload.
  - **Ligação na tela:** `deps = { comprimir: comprimirImagem, subir: uploadFile, remover: (p) =>
    supabase.storage.from(BUCKET).remove([p]).then(() => {}) }`.
- [ ] **Passo 4: tela.**
  - Fases `gravando → concluido`.
  - `PageActionBar`: "Confirmar" (`ml-auto`), desabilitado com `plano.aGravar.length === 0` ou `readOnly`.
  - Progresso "Gravando fotos… k/n".
  - **Guarda de saída:** o hook é chamado SEMPRE, no topo do componente (regra dos hooks; nunca dentro de `if`):
    `const guarda = useUnsavedGuard({ dirty: fase === "gravando", blockNav: true })`. O
    `<UnsavedChangesGuard confirm={guarda.confirm} message="As fotos ainda estão sendo gravadas. Se sair agora, as
    que faltam não serão gravadas (as já gravadas ficam).">` também fica sempre montado. O `onOcupado` é true
    durante a gravação.
  - **No fim:**
    - `toast.success` ou `toast.warning` com "X gravada(s), Y já tinham foto, Z com erro, W fora".
    - Com 1 ou mais `gravada`, invalidar `["modelo-variante-fotos"]`, `["shooting-cores"]`,
      `["armario-variantes-disponiveis"]` e `["armario-itens"]`.
    - `ResultadoFotosPorCor` mostra `StatusBadge` (success = gravadas, neutral = já tinham, danger = erros,
      warning = de fora), a lista e "Baixar relatório" (`baixarAbasXlsx(montarRelatorioFotos(…),
      nomeArquivoRelatorioFotos())`).
- [ ] **Passo 5:** testes PASS; `npx tsc --noEmit` limpo.
- [ ] **Passo 6: commit** `feat(importar-fotos-cor): gravacao isolada por foto, resultado e relatorio`.

### Tarefa 6 — Manual e documentação (S · Sonnet)

**Files:**
- Modify: `src/lib/manual/conteudo/outros.ts` (nova seção no fim de `IMPORTAR`, depois de `confirmar`), `CLAUDE.md`
  (bloco "Importar Dados")

- [ ] **Passo 1: Manual.** Nova seção `{ id: "fotos-por-cor", titulo: "Importar fotos por cor (sem planilha)" }`.
  - `intro` explica:
    - Para que serve e quem vê (Criação + editar Planejamento ou Desenvolvimento).
    - A regra do nome, com exemplos `OPVL1497AZ042.jpg`, `OPVL1497AZ042-P.jpg` e `OPVL1497AZ042P.jpg`.
    - Só cores **sem** foto recebem; nada grava antes de Confirmar.
    - Várias fotos da mesma cor: vale a de nome mais limpo, e dá para trocar na prévia.
    - Limites.
    - Dica: rode "Regerar todos os SKUs da loja" se as etiquetas forem antigas.
  - `campos`: "Prévia", "Ficam de fora (motivos)", "Baixar relatório".
  - Se a decisão 1 for A, troque o parágrafo da regra.
- [ ] **Passo 2: CLAUDE.md.** Parágrafo de 6–8 linhas no bloco "Importar Dados":
  - Modo próprio; catálogo no navegador com anti-drift.
  - Regra do casamento.
  - Gravação e RPC usadas (cite a migration da Tarefa 5B se houver).
  - "Não usa registry nem engine".
  - Testes.
- [ ] **Passo 3:** `npx vitest run tests/unit/manual-estrutura.test.ts tests/unit/manual-colaboracao.test.ts` deve PASSAR.
- [ ] **Passo 4: commit** `docs(importar-fotos-cor): manual e CLAUDE.md`.

### Tarefa 7 — Verificação final (S · Sonnet executa · revisão Opus da branch inteira)

- [ ] **Passo 1:** `npx tsc --noEmit` dá 0 erros.
- [ ] **Passo 2:** `npm run build` termina com sucesso.
- [ ] **Passo 3: suíte unitária por nome.**
  - Repita o JSON da Tarefa 0. O conjunto de nomes que falham é **idêntico** ao `ifc-base-falhas.txt` (`diff`
    vazio); contagem igual não basta.
  - Os testes novos `fotos-cor-*` passam.
  - `npx vitest run tests/unit/ui-padroes-antidrift.test.ts 2>&1 | grep -c "fotos-cor"` dá `0`: nenhuma violação
    nova vinda dos arquivos novos dentro de um teste que já falhava.
- [ ] **Passo 4:**
  `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/integration/fotos-cor-catalogo-antidrift.test.ts tests/integration/modelo-variante-fotos.test.ts`
  — com a decisão 3 = B, inclua também `modelo-variante-foto-preencher.test.ts`. Tudo deve passar.
- [ ] **Passo 5: escopo intocado.**
  `git diff --name-only 24a46b36..HEAD | grep -E 'components/(exportar|direcionamento)|direcionamento|_exportar|sku-montar|import/(registry|engine|foto-match|fora)|MatchVisualFoto|FotoPorCorSecao'`
  deve sair **vazio** (a base é o merge do 56º, `24a46b36`: o diff desde `30995b51` traria o código do Exportar de propósito).
- [ ] **Passo 6:** revisão da branch inteira pelo agente `code-reviewer` (Opus), com o Review Focus acima como
  checklist.
- [ ] **Passo 7: roteiro da prévia 5190 para o dono** (o QA usa a porta 5199; nunca derrubar o vite do dono).
  - **Lote de teste com:**
    - 3 fotos da mesma cor (`SKU.jpg`, `SKU-P.jpg`, `SKU (1).jpg`);
    - 1 SKU repetido;
    - 1 cor que já tem foto;
    - 1 HEIC;
    - 1 `IMG_0001.jpg`;
    - 1 com tamanho colado.
  - **Conferir:**
    - A prévia (casadas × de fora, com os textos) e a troca de foto.
    - Confirmar e checar Sheet › Anexos › Foto por cor e o Armário.
    - Rodar o mesmo lote de novo: 0 gravadas, todas "já tinha foto".

---

## O que NÃO muda / riscos

**Não muda:**
- O Importar por planilha (fluxo, engine, descritores, template e planilha de fora).
- O envio manual de foto no card, que continua trocando a foto: é a ação explícita da pessoa.
- Armário, Exportar, Direcionamento e Integração (a foto por cor não entra no retrato).
- SKU e REF: nada é regerado.
- As 3 RPCs existentes, byte a byte.

**Deploy:**
- SEPARADO, DEPOIS do 56º (Exportar): a base desta branch é `30995b51` + merge de `01286db5` (`24a46b36`); o portão confere que `01286db5` é ancestral do HEAD.
- Decisão 3 = B (ruling 09/12): banco **antes** do site, num kit de 1 arquivo, só catálogo (`CREATE FUNCTION`), sem trava de
  tabela. Passo 0: md5 de `_modelo_variante_foto_salvar_core` em produção = `92ac7a0c…`; se divergir, PARE.
  Volta: SITE e depois o `_down` (`DROP FUNCTION`).
- Site novo com banco velho, no caso B: a RPC não existe, e toda foto cai em "erro" (nada é sobrescrito).

**Riscos e limites aceitos:**
1. **SKU defasado:** 15,6% dos SKUs gravados da Ave Rara ficariam de fora. A saída operacional é "Regerar todos
   os SKUs da loja"; produto integrado continua travado.
2. **SKU repetido:** 12 na Ave Rara (decisão 2).
3. **Produto sem REF fica fora:** 53 na Ave Rara e a Delight inteira.
4. **Tamanho no meio do formato:** a loja precisa nomear os arquivos pelo SKU do nível Cor do Exportar. Hoje
   nenhuma loja tem esse formato; aparece um aviso âmbar.
5. **Cor sem grade:** entra no catálogo. O Exportar não a lista no nível 2, mas o texto do SKU é o mesmo; o
   anti-drift é por "contido em".
6. **Corrida, só na decisão 3 = A:** janela de milissegundos.
7. **Sem auditoria no banco:** o rastro é o relatório XLSX.
8. **Limite do bucket não verificado:** `storage.buckets` está vazio na cópia; o front limita a 20 MB.
9. **Outros usuários:** veem a foto só ao reabrir ou voltar o foco para a aba.
10. **Tempo:** comprimir 500 fotos no navegador leva de 2 a 4 min. Há progresso e guarda de saída, e a
    re-execução é idempotente.
11. **Lojas com formato de SKU diferente:** a regra B' depende dos tamanhos de `tamanhos_sku`; loja sem siglas de
    tamanho só aceita separador depois do SKU.

**Pontos de revisão (Opus):** depois das Tarefas 1, 2, 5B e 5, e na branch inteira (Tarefa 7). Sonnet executa
todas as tarefas.
