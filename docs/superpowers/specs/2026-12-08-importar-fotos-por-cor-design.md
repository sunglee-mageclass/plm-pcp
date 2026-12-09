# Importar fotos por cor (sem planilha) — Desenho

**Data:** 08/dez/2026 · **Status:** desenho (aguarda aprovação do dono → plano → código)
**Frente paralela** (branch própria, DEPLOY SEPARADO do lote de tecido+PDF — decisão do dono de paralelizar).

## Intenção e porquê

Hoje o Importar Dados só sobe fotos casando pelo nome contra a PLANILHA importada. O dono quer subir
um LOTE de fotos SEM planilha e casar cada foto ao produto×cor pelo **SKU-até-a-cor** contido no nome
do arquivo, gravando na foto-por-cor (variante). Objetivo declarado: **prevenir anexar no lugar errado**
(já aconteceu). Por isso o casamento é conservador e há prévia antes de gravar.

## Metas

- Novo tipo **"Importar fotos por cor"** dentro do Importar Dados (reusa a tela/fluxo de match visual).
- Casa foto → produto×cor pelo **SKU-até-a-cor** que aparece como PREFIXO do nome do arquivo.
- Casa contra **TODOS os produtos×cor da LOJA** (não por coleção).
- **Prévia** (casadas × não-casadas com motivo) antes de confirmar; só grava no confirmar.
- Grava na **foto por variante** (`modelo_variante_foto_salvar`), comprimindo (reusar `comprimirImagem`).

## Não-metas / anti-metas

- NÃO exigir planilha (é o caminho só-fotos).
- NÃO sobrescrever foto que já existe (só preenche vazio).
- NÃO adivinhar onde o SKU termina (casa contra a lista real).
- NÃO casar ambíguo (prefixo-de-prefixo) — fica de fora, listado.
- NÃO criar dado novo de banco (usa `modelo_variante_fotos` e as RPCs que já existem).

## Decisões travadas (dono, 08/dez)

1. **Match contra a lista real de SKU-até-a-cor da loja** (gerada de `exportar_produtos` nível 2 / `modelo_skus`): procura qual SKU real da loja aparece como PREFIXO do nome do arquivo (tamanho/lixo no fim ignorados). **Ambíguo** (um SKU é prefixo de outro e os dois casam) = **não casa**.
2. **Só preenche cor SEM foto:** cor que já tem foto por variante é PULADA (listada como "já tinha foto"). Não sobrescreve.
3. **Prévia obrigatória:** casadas (foto → produto×cor) × não-casadas (motivo: ambíguo / sem SKU reconhecido / cor já tinha foto) antes de confirmar.
4. **Comprimir** a foto antes de subir (reusar `comprimirImagem`, como as outras fotos).

## Como o sistema funciona hoje (diagnóstico 08/dez)

- Importar Dados: `cadastro.importar.tsx` + `src/lib/import/` (registry, identificar, decisao, foto-match,
  engine). JÁ sobe fotos soltas em massa + casa por NOME e JÁ tem modo "variante/por-cor"
  (`alvosDeFoto` fotoModo "variante", `MatchVisualFoto`).
- Foto por cor: tabela `modelo_variante_fotos` (`20261206100000`) + RPCs `modelo_variante_foto_salvar`
  (grava na hora) / `modelo_variante_fotos_listar` (lista cores + foto atual por cor). Usada em
  `FotoPorCorSecao.tsx`/`ShootingPorCorSecao.tsx`/Armário.
- SKU: `modelo_skus`, `sku-montar.ts`; LISTAR SKU-até-a-cor = `exportar_produtos` nível "2" (Até cor).
- `comprimirImagem` (`src/lib/comprimir-imagem.ts`) — tolerante, devolve File JPG.

## Abordagem (única sensível)

Reaproveitar o pipeline do Importar Dados (tela + match visual + engine) e trocar só 3 peças (o delta
que o diagnóstico achou), em vez de construir um fluxo novo:

- **foto-match.ts** casa por NOME do produto → novo matcher por **PREFIXO SKU-até-a-cor** contra a
  lista real da loja (ambíguo não casa).
- **descritor de produto** grava foto por ENTIDADE → direcionar para **foto-por-cor**
  (`modelo_variante_foto_salvar`), só onde a cor está vazia (`_listar`).
- **engine** não comprime → reusar `comprimirImagem`.

Rejeitada: fluxo de importação novo do zero — desperdiçaria todo o pipeline/tela que já existe.

## Desenho

### Novo tipo no Importar Dados
Registrar "Importar fotos por cor" no `registry` do import, reusando a tela e o `MatchVisualFoto`.
Entrada: só arquivos de foto (sem planilha). Fonte do catálogo de match: lista de SKU-até-a-cor da
loja (via `exportar_produtos` nível 2 ou consulta equivalente de `modelo_skus`).

### Matcher por prefixo (puro, testável)
`src/lib/import/foto-sku-match.ts` (novo, ou estender foto-match): `casarPorSkuPrefixo(nomeArquivo, skus[])`:
normaliza o nome (sem acento/maiúsc), acha os SKUs da lista que são PREFIXO do nome; **1 match = casa;
0 = "sem SKU reconhecido"; 2+ (prefixo-de-prefixo) = "ambíguo, não casa"**. Devolve o produto×cor do
SKU casado. Fixture anti-drift com casos: SKU exato; SKU + tamanho no fim; SKU + lixo; ambíguo
(sigla de cor "4" vs "41"); sem match.

### Gravação (só vazio)
Para cada foto casada: se a cor JÁ tem foto (`modelo_variante_fotos_listar`), PULA (motivo "já tinha
foto"); senão `comprimirImagem` → `modelo_variante_foto_salvar`. ⚠️ confirmar no plano a cardinalidade
de `modelo_variante_fotos` (1 por cor vs galeria) — "só vazio" = sem registro para aquela cor.

### Prévia + confirmar
Depois de subir/ler os arquivos, montar a prévia: casadas (miniatura → nome do produto · cor) e
não-casadas (motivo). Só o confirmar chama a gravação. Reusar `MatchVisualFoto`.

## O que fica para o builder
- Confirmar cardinalidade de `modelo_variante_fotos` (1/cor vs galeria) → como "só vazio" é detectado.
- Fonte exata da lista de SKU-até-a-cor (RPC `exportar_produtos` nível 2 vs consulta dedicada) e se precisa de RPC nova (preferir reusar — zero banco).
- Normalização do nome do arquivo para o match (sem acento/caixa; onde cortar extensão).
- Textos PT-BR dos motivos de não-casamento.

## Verificação
- Prévia 5190: subir um lote de fotos nomeadas com SKU-até-a-cor (algumas com tamanho no fim, uma
  ambígua, uma de cor que já tem foto); conferir casadas/não-casadas e que só as cores vazias recebem.
- Anti-drift do matcher (fixture). build + tsc.

## Deploy
- Provável ZERO migration (reusa tabela/RPCs existentes) → só site. Se precisar de RPC de listagem de
  SKU-até-a-cor, 1 migration pequena. DEPLOY SEPARADO do lote de tecido+PDF.
