# Task 11 — Telas do Produto Acabado e do Importado (relatório)

Base `b26c0e9f`. Executor de tela (Sonnet). Nenhuma migration; banco só leitura (cópia local); nada em segundo plano de propósito (o `tsc` e o `build` longos foram movidos pelo harness).

## Status: DONE_WITH_CONCERNS (passei do teto de ~60 usos; os dois commits de código estão verdes e o relatório é o terceiro commit)

## Commits
1. `1dd6deb7` `feat(e2-grade): tira o 'Aplicar ao modelo' do menu do Produto Acabado` — `ProdutoCard.tsx` (estado `aplicando`, `aplicarMut`, botão), comentário de `lacrado-excluir.ts`, testes `lacrado-comprado-render.test.ts` e `lacrado-comprado-menu-render.test.ts` reescritos.
2. `4b38ee0e` `feat(e2-grade): produto so leitura com OC, sem Aplicar ao modelo` — estados `oc`/`real` nos 2 cards (ver abaixo).

## O que foi feito
- **"Aplicar ao modelo"**: sai do menu ⋯ do Acabado (e a chamada a `aplicar_produto_ao_modelo`). O **Importado nunca teve** item equivalente (conferido: o menu dele só tem Limpar card e Excluir produto). Teste novo: o botão não existe (editor, leitor, lacrado) e o código dos 2 cards não contém a RPC.
- **Quem manda na grade** (`src/lib/grade-comprado-produto.ts`, novo, puro): `donoDoProduto` (usa `donoDaGrade` da Task 8 com a OC que o card já carrega, `produto.oc`/`draft.oc`), `textoGradeTravada` (precedência Lacrado > grade real > OC), `manterGradeDoProduto` (rede de segurança do `onChange`), `planejadaXRealPorCor`, `ocDifereDoProduto`.
- **Estado `oc`** (OC encomendada): quantidade total, proporção, cor, apelido, **peso** e quantidade por cor, "Redistribuir por peso", "Adicionar variante" e remover cor ficam **só leitura**, com `title` = "Ajuste pela OC nº X." e a faixa `aviso-grade-pela-oc` (mesmas classes da faixa do lacre). Segue editável: REF do fornecedor, foto, "Distribuir por loja" (abre editável) e o resto do produto. Com OC o Acabado já travava nome/grupo/categoria/valor (regra antiga, `identidadeTravada`) — não mexi.
- **Estado `real`** (item recebido): mesma trava, faixa `aviso-grade-real` = `TEXTO_GRADE_REAL_EXISTE` e o bloco **"Planejada × Real"** por cor e no total, calculado do `grade_detalhe` do item da OC que o card já tem (planejada = Σ pedida; real = Σ max(0, recebida − defeito), a conta do recebimento no banco). Não usei `GradeComparativoBloco` (é do Sheet do Planejamento, pesado e editável).
- **`livre`**: igual a hoje (testes antigos com `oc: null` passam sem mudança).
- **Lacrado**: continua vindo primeiro (a faixa do lacre aparece e a da OC não repete).
- **Distribuição por loja com OC/recebimento**: `aplicarDistribuicao` guarda só a distribuição e **não** grava `qtd`/`qtd_total` (no Importado também não marca `_touched` nem refaz o total) — o servidor recusaria. Sem OC segue como antes.
- **Importado**: `setPeso`, `setVariante`, `addVariante`, `removeVariante`, `setQtdTotal` não rodam com a grade travada (o rateio por peso não pode rodar). **Σ cores ≠ quantidade total** agora avisa dentro do card (`aviso-soma-variantes`), mesma frase do Acabado ("Σ variantes (X) ≠ Qtd total (Y)" + a saída que cabe ao caso).
- **Custo fechado × OC diferente** (E-d3): `TEXTO_OC_DIFERE_CUSTO_FECHADO` na faixa `aviso-oc-difere-custo-fechado`. "Diferente" = quantidade total ou soma por cor do item da OC ≠ produto; "fechado" vem de uma **leitura própria** (`src/hooks/useCustoFechadoModelo.ts`, novo: `modelos.custo_fechado_em`, só roda com card E OC). Erro de leitura NÃO vira "aberto": mostra `TEXTO_CUSTO_FECHADO_NAO_CARREGOU` (só quando a OC difere) e a grade segue só leitura.
- **Componente compartilhado** `src/components/shared/GradeCompradoAvisos.tsx` (novo): as faixas e o bloco Planejada × Real, iguais nos 2 cards.
- **`grade_pela_oc` traduzido**: já era a Task 8 (`mensagemErro`); o teste passa pelo caminho do próprio card ("Criar card" com edição não salva e `onSalvarProduto` recusando) e confere o texto em português sem o código.
- **Depois de criar o card** (`invalidarVizinhos` do Acabado) a grade do card (`["modelo-grades-revenda"]`) e a leitura do custo fechado são relidas.

## Decisão que contraria uma linha da nota do coordenador (peso da cor)
A nota diz "peso da cor continua editável onde o desenho diz". O brief diz o contrário ("cores, peso e quantidade por cor só leitura") e o banco confirma o brief: o "retrato" da grade que o servidor compara (`_grade_comprado_produto_foto`, migration `20261231999720`, linhas ~277/281) inclui `peso` de cada cor; mudar o peso com OC/recebimento faria o Salvar do produto ser recusado com `grade_pela_oc`. Por isso o peso fica só leitura nos estados `oc`/`real` (continua livre em `livre` e no Lacrado, como hoje). Se o dono quiser peso editável, o servidor tem de tirar o peso do retrato (Task de banco, não de tela).

## O que NÃO foi feito (fora dos arquivos permitidos) — carries
1. **Invalidar a grade do card depois do Salvar em lote.** O Salvar mora em `ProdutoAcabadoSheet.tsx` (`onSuccess` ~linhas 1081–1088) e `ProdutoImportadoSheet.tsx`; `["modelo"]` não cobre `["modelo-grades-revenda", id]`. Falta incluir `qc.invalidateQueries({ queryKey: ["modelo-grades-revenda"] })` nos dois `onSuccess`. Os Sheets não estão na lista de arquivos da Task 11 — não editei. (O card já faz isso nos fluxos que ele mesmo dispara: criar card.)
2. **Salvar do Importado não bloqueia no cliente com Σ ≠ total** (o Acabado bloqueia em `ProdutoAcabadoSheet.tsx:1027-1039`). `validarDraft` está em `produto-importado/shared.ts` (fora da lista). Hoje: aviso no card + o servidor recusa com a frase "A soma das variantes (X) difere da quantidade total (Y)" (P0001 em português; nada é salvo).
3. **Recusa `grade_pela_oc`/`grade_real_existe` no Salvar em lote** não relê a lista (como o lacre faz em `onError`); a pessoa vê o texto traduzido, mas o rascunho com a grade editada fica até recarregar. Também nos Sheets.
4. **Estado `real` por Controle de Qualidade confirmado sem item recebido**: não se vê pela OC (`donoDaGrade` só lê o item); a tela mostra `livre`/`oc` e a recusa `grade_real_existe` do banco, traduzida, é a rede de segurança (carry já anotado na Task 8).
5. Docs: `docs/regras/ui-edicao.md` ainda cita "Aplicar ao modelo (só PA)" no popover — atualizar na Task 13 (docs/Manual).

## Preocupações (para o coordenador)
- **Salvar em lote:** o item do brief "depois de salvar, a grade do card é invalidada" só vale hoje para o fluxo do próprio card (criar card). Os dois Sheets não invalidam `["modelo-grades-revenda"]` no `onSuccess` do Salvar (carry 1).
- **Rascunho preso:** se a pessoa editou a grade e a OC chega depois (outra aba ou "Vincular OC"), os campos travam com a edição dentro; o Salvar é recusado e só descartando se sai. O conserto é no Sheet, no molde do `aplicarLacreNoMerge` do lacre (carry 3).
- **Leitura por card:** `useCustoFechadoModelo` roda para todo card com OC e card, mesmo fechado (a seção aberta ou não). Condicionar a `open` é uma linha, se o custo de consultas pesar.
- **Arquivos novos fora da lista do brief:** `src/lib/grade-comprado-produto.ts`, `src/hooks/useCustoFechadoModelo.ts`, `src/components/shared/GradeCompradoAvisos.tsx` (e o teste `grade-comprado-produto.test.ts`). Não conflitam com as outras 3 tarefas.
- **Peso da cor** só leitura com OC/recebimento (ver a seção acima; confirmado na cópia local com `pg_get_functiondef` de `_grade_comprado_produto_foto`: `peso` está no retrato).

## Testes
- Novos: `tests/unit/grade-comprado-produto.test.ts` (9, regra pura), `tests/unit/grade-comprado-produto-render.test.ts` (18, render real dos 2 cards).
- Reescritos: `lacrado-comprado-render.test.ts`, `lacrado-comprado-menu-render.test.ts` (+1 teste de fonte).
- Rodados juntos (23 arquivos que montam os cards + `ui-padroes-antidrift`, `lacrado-excluir`, `grade-comprado`): 802 verdes, **2 falhas em `foto-hierarquia-produto-oc.test.ts`**, que NÃO são minhas: o teste lê `src/components/oc-p-importado/queries.ts`, que a Task 12 está mudando (diff não commitado dela: `SELECT_OC` agora com `custo_fechado_em` e o produto) — a regex antiga do teste não casa mais. Conferido: os 2 casos que falham ("OC de PA" e "OC de PI", linhas 165–174) leem só `oc-p-acabado/queries.ts` e `oc-p-importado/queries.ts`; os casos que leem `ProdutoCard.tsx`/`ProdutoImportadoCard.tsx` (linhas 146–153) passam. Quem fecha a Task 12 ajusta o teste.
- `npm run build` ok; `npx tsc --noEmit | grep TS2304` vazio. (Um erro TS2774 em `planejamento-detail/RevendaSetores.tsx(470)` é da Task 9, não é TS2304 nem meu.)

## Correção rodada 1 (fix-1, executor de tela, Sonnet) — I-1, I-2, I-3 + menores

Base `4307ef4a`. Nenhuma migration; banco só leitura (cópia local). Nada em segundo plano de propósito (o `tsc` longo foi movido pelo harness).

### O que foi feito
- **I-1** `ProdutoCard.tsx` / `ProdutoImportadoCard.tsx`: `gradeOc` e `ocDifere` saem ANTES do hook (`custoFechado` só passa adiante, nunca muda o estado — conferido: ninguém lê `dono.custoFechado` nos cards) e `useCustoFechadoModelo(modeloId, open && ocDifere)`. Cai a consulta em todo card fechado da lista e em todo card cuja OC bate com o produto (o caso normal).
- **I-2** os 2 `onSuccess` do Salvar em lote (`ProdutoAcabadoSheet.tsx`, `ProdutoImportadoSheet.tsx`) invalidam `["modelo-grades-revenda"]` (chave do leitor: `useGradeComprado.ts:161`, `["modelo-grades-revenda", modeloId]`; o prefixo cobre). Observação da revisão que NÃO tratei (é da Task 9/13): `invalidateQueries` em consulta inativa só a marca velha; para o Planejamento reabrir com a grade nova dentro do cache o leitor teria de reler ao montar.
- **I-3 (a)** `shared/OcVinculadaProduto.tsx` ganha `dirty?`; "Vincular a uma OC existente" fica desabilitado com `dirty` e dica **"Salve as alterações antes de vincular a OC."** (produto ainda não salvo mantém a dica antiga). Os 2 cards passam `dirty`.
- **I-3 (b)** `aplicarOcNoMerge` (novo, em `lib/grade-comprado-produto.ts`) no molde de `aplicarLacreNoMerge`: se a OC (ou o recebimento) CHEGA por outra pessoa (base livre, fresh com OC) com a grade em edição, a grade do rascunho volta ao valor salvo (`manterGradeDoProduto`), somem os conflitos de `qtd_total`/`grade_proporcao` (e de `variantes` se ficou igual ao servidor; se não, o `meu` vira o valor já revertido), o resto da edição e a distribuição por loja continuam, 1 aviso. Ligado nos **4 pontos** (merge periódico e `reconciliarProdutoP0409`, nos 2 Sheets), logo depois do gancho do lacre.
- **M3** toast do funil: `motivoGrade` (Lacrado > real > OC) nos 2 cards, 1 toast só por mudança.
- **M4** asserção vácua trocada por `/>\s*Aplicar ao modelo\s*<\//` — confirmada com `perl -0ne` que CASA no `ProdutoCard.tsx` de `b26c0e9f` (o botão tinha quebra de linha antes do `</button>`) e NÃO casa no atual.
- **M6** `useCustoFechadoModelo`: `data == null` (sem linha) lança erro → "Não foi possível carregar… só leitura", nunca "aberto".
- **M8** `OcVinculadaProduto.tsx`: CONFIRMADO. `aposMudar` engolia a falha da releitura e devolvia `null`, e `onVinculada(null)` deixava o card `livre` logo depois de um vínculo que deu certo. Agora `aposMudar` devolve `{ok, oc}`: vinculou + releitura falhou (ou voltou sem OC) → NÃO mexe no card, avisa e a invalidação traz a OC pela lista; desvincular passa direto `onVinculada(null)` (sem OC é a resposta certa, não precisa reler).
- **Importado Σ cores ≠ Qtd total** (`produto-importado/shared.ts` `validarDraft`): o servidor recusa sem exceção (`_salvar_produto_importado_core`, "A soma das variantes (X) difere da quantidade total (Y)"); o cliente agora recusa antes, depois das checagens de etapas (para não mudar o texto dos testes/regras de cotação). Frase: "A soma das variantes (X) precisa bater com a Qtd total (Y) — ajuste a quantidade das cores ou a Qtd total." (a do Acabado sem "Redistribuir por peso", que o Importado não tem); lacrado → `textoSomaNaoBateLacrado`, o mesmo do Acabado. `validarDraft(draft, { ignorarSoma })`: o assistente de "Fazer pedido" (`produtoPedidoImportado`) passa `ignorarSoma` porque já tem o motivo próprio `soma_nao_bate` (evita motivo duplicado).

### Textos novos (dizer ao dono/coordenador)
- "Salve as alterações antes de vincular a OC." (do brief)
- `textoGradeDesfeitaPelaOc`: "<Nome> entrou na OC nº X: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua." (real: "<Nome> já foi recebido: …")
- "OC vinculada, mas não foi possível carregar os dados dela. Recarregue a lista antes de mexer na grade."
- Frase do Importado acima.

### Testes
- `tests/unit/grade-comprado-produto-render.test.ts` (28): I-1 PA e PI (aberto+difere ≥1; fechado, OC igual e sem OC = 0; sem linha → "não foi possível carregar"), Vincular desabilitado com `dirty` (PA e PI, com a dica; sem `dirty` habilitado), toast Lacrado > OC (evento direto no campo desabilitado; 1 toast).
- `tests/unit/grade-comprado-produto.test.ts`: `aplicarOcNoMerge` (6 casos, puro), `validarDraft` Σ (3 casos), asserção de fonte dos 2 Sheets (2× `aplicarOcNoMerge(` e a invalidação).
- `tests/unit/lacrado-comprado-menu-render.test.ts`: asserção M4.
- Rodei, cada um com caminho literal: os 3 acima + `lacrado-comprado-render`, `l8-comprados`, `ui-padroes-antidrift`, `lacrado-comprado-lote`, `obrigatorios-produto-pi-render`, `produto-pa-pi-lista-produtos`, `produto-card-preco-cruzamentos`, `produto-card-linha-status`, `integracao-trava-tela` → verdes (o `l8-comprados` quebrou uma vez pela ordem das checagens do `validarDraft`; corrigido).
- `npm run build` ok; `npx tsc --noEmit | grep TS2304` vazio.

### NÃO testado / fora
- **Não há teste de render do Sheet** (nenhum teste do repo monta `ProdutoAcabadoSheet`/`ProdutoImportadoSheet`): o descarte ao chegar a OC é testado como função pura + asserção de fonte de que os 4 pontos de merge a chamam; a ligação real no navegador (2 abas) NÃO foi exercida. A invalidação do I-2 também só tem asserção de fonte.
- Reler a OC depois de "Vincular" que falhou: a tela fica como estava (`livre`) até a lista relida chegar; não há estado "desconhecido" no card.
- M1, M2, M5 (parte), M7 e "preço de venda editável com OC" ficam como aceitos/Task 13 (ledger).
