# Exportar dados — Configurar guiado + coluna Lançamento — Plano de implementação

> **Para executores:** SDD (um implementador Sonnet por tarefa + revisão Opus). Branch `exportar/ajustes-0912` (worktree `exportar-ajustes-0912`, a partir do 55º no ar `30995b51`). Sem deploy automático: quem publica é o dono. Mockup APROVADO pelo dono (artifact `7RQDfdQdoSGnMnbddnYotm`, v2): níveis ANTES das colunas, etiquetas de onde a coluna preenche, coluna que não vale para o nível fica **OCULTA (não deletada)**, "Lançamento" = só o número.

**Goal:** (1) coluna "Lançamento" no Exportar dados; (2) Configurar guiado: coluna fora do nível escolhido fica oculta; "Marcar tudo" nunca mais manda campo que o banco recusa; erro do servidor explicado; (3) ocultar "Preço do conjunto" e "Agrupados" enquanto a frente do conjunto estiver arquivada; (4) acertos do arquivo baixado.

**Estado de produção (provado em 09/dez):** `_exportar_produtos_core` em produção = 7 argumentos, md5 **9184788f…** (com a coluna Versão, SEM as migrations do conjunto 20261219140000/150000/160000, que estão ARQUIVADAS por decisão do dono 03/dez). O front já oferece `preco_conjunto` e "Agrupados", que o banco não conhece: `exportar_campo_invalido: preco_conjunto` rejeita o pedido inteiro.

## Regras globais (todas as tarefas)
- **Ocultar ≠ apagar.** A pref `colunasPref` (e `niveisPref`, `agruparPref`) NUNCA perde chave por causa de visibilidade. `alternarColuna`/`marcarKeys` devem preservar as chaves ocultas já marcadas: nova pref = (pref atual SEM as chaves visíveis) ∪ (visíveis marcadas). Trocar de nível e voltar reapresenta a marcação.
- O que vai para o servidor/arquivo = `colunasSel` = marcadas ∩ VISÍVEIS (catálogo × níveis × recursos). Pref antiga com `preco_conjunto` marcado não pode mais gerar erro.
- Banco ANTES do site; RAISE só ASCII; `psql` só na cópia LOCAL `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (NUNCA produção); `git add` por caminho, sem `--amend`/`reset`; `export DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres` antes de rodar testes de integração.
- Gate: `npx tsc --noEmit` limpo, `npm run build`, vitest unit só com as 26 falhas pré-existentes (armario-montagem 13, integracao-trava-tela 6, integracao-tela-fonte 2, plan-tecido-distribuicao-fonte 2, insumos-padrao 1, modularidade-f2-puras 1, ui-padroes-antidrift 1).
- Texto de tela em PT-BR; rótulos iguais aos do catálogo.

## Task 1 — Banco: coluna `lancamento` no `_exportar_produtos_core` (7 args)
**Files:** Create `supabase/migrations/20261226100000_exportar_lancamento.sql` + `supabase/rollback/20261226100000_exportar_lancamento_down.sql`; Test `tests/integration/exportar-lancamento.test.ts`.
- Migration = `CREATE OR REPLACE` do `public._exportar_produtos_core` (7 args) por TROCA DE TEXTO EXATA sobre o `pg_get_functiondef` VIVO da cópia local (md5 `9184788f…`), padrão das migrations geradas do repo (guarda md5 ANTES/DEPOIS que aceita os dois; pós-condição; `BEGIN`/`COMMIT`; `lock_timeout`; idempotente). Guardar o texto de antes em um gerador/pasta `.superpowers/sdd/2026-12-09-exportar-configurar/mig/` (fora do git). NUNCA editar o corpo à mão.
- Mudança: chave `lancamento` no `v_catalogo` (logo depois de `lancado`) e um `WHEN 'lancamento'` no CASE de escalares devolvendo `modelos.semana` como texto (vazio = null; sem formatação: só "1".."5"). Vale nos níveis 1 e 2 (como os outros escalares do produto). Wrapper `exportar_produtos` NÃO muda. ACL preservada (core sem EXECUTE p/ PUBLIC/anon/authenticated).
- Down: devolve o texto de antes, com guarda md5.
- Teste (cópia local): `lancamento` devolve o `semana` do modelo nos níveis 1 e 2, nulo quando vazio; as 53 outras chaves seguem iguais; chave inválida continua recusando.
- Nota de processo: a migration arquivada `20261219160000_exportar_agrupar_conjunto.sql` (8 args) NÃO é tocada, mas ao ser reativada a frente do conjunto ela terá de ser REGERADA sobre este core (registrar isso no cabeçalho da nova migration).

## Task 2 — Catálogo + regras de visibilidade (puro, testável)
**Files:** Modify `src/lib/integracao/campos-export.ts` (e o tipo `CampoExport` em `src/lib/exportar/campos-por-tipo.ts`); Create `src/lib/exportar/visibilidade.ts`, `src/lib/exportar/recursos.ts`; Tests `tests/unit/exportar-visibilidade.test.ts`, ajustar `tests/unit/campos-export.test.ts`.
- `CampoExport` ganha `niveis?: string[]` (níveis em que a coluna TEM valor; ausente = todos) e `recurso?: "conjunto"`.
- Produto: `cor_base`,`cor_apelido` → `niveis:["2"]`; `shooting_status`,`shooting_data` → `["2"]`; `servico_nome/fornecedor/valor/status` → `["1"]`; `tamanho` → `["3"]` (nível que a tela não oferece ⇒ nunca visível); `preco_conjunto` → `recurso:"conjunto"`. Tecido/aviamento/insumo: campos `soVariante:true` → `niveis:["2"]` (derivar na definição, mesma regra).
- Novo campo `lancamento` (rótulo "Lançamento", grupo "Fluxo", logo depois de `lancado`).
- `recursos.ts`: `export const RECURSOS = { conjunto: false } as const` com comentário (frente "preço do conjunto" ARQUIVADA em 03/dez; ligar junto com as migrations 20261219*).
- `visibilidade.ts`: `camposVisiveis(catalogo, niveisSel, niveisDoDriver)` (visível = recurso ligado E (sem `niveis` OU interseção com `niveisSel`; se `niveisSel` vazio usa os níveis do driver)); `mesclarMarcacao(prefAtual, visiveisKeys, novasMarcadasVisiveis, ordemCatalogo)` (preserva ocultas marcadas); `colunasDoNivel(colunas, nivel, catalogo)` (filtra as colunas de UM nível; chaves dinâmicas `gplan__*`/`greal__*` e chaves fora do catálogo passam); `dicaOutroNivel(catalogo, niveisSel, niveisDoDriver)` → rótulos das colunas que só aparecem em outro nível (texto da dica sob os níveis).
- `campos-export.test.ts`: o anti-drift contra o SQL passa a ler a migration MAIS NOVA que define `_exportar_produtos_core` com `v_catalogo` (`20261226100000…`) e compara com o catálogo TS SEM os campos de `recurso` (mais `lancamento`); contagem esperada atualizada.

## Task 3 — Tela do Configurar guiado
**Files:** Modify `src/components/exportar/ExportarDados.tsx`, `src/components/exportar/drivers/produto.tsx` (e os 3 drivers de tipo se precisarem de `niveis`); Tests ajustar `tests/unit/exportar-dados-corpo.test.ts` e criar `tests/unit/exportar-configurar-guiado.test.tsx`.
- Ordem do diálogo: 0 Tipo, 1 Recorte, **2 Níveis**, **3 Colunas** (hoje é o inverso).
- Colunas: só as VISÍVEIS (`camposVisiveis`), grupos sem coluna visível não aparecem. Etiqueta ao lado do rótulo: "só SKU" / "só Cor" / "SKU · Cor" (só no produto; nos outros tipos "só variante" para `soVariante`). Contador "X de Y colunas marcadas" (só visíveis). "Marcar tudo"/"Marcar grupo"/"Desmarcar" operam só nas visíveis e usam `mesclarMarcacao` (nunca apagam marcação oculta). O bloco "Campos de variante" some: `cor_base`/`cor_apelido` entram num grupo "Cor" do próprio catálogo (grupo `"Cor"`).
- Dica sob os níveis (`dicaOutroNivel`): "Com o outro nível também aparecem: …" (texto simples, sem coluna morta).
- `colunasSel` = `ordenarColunas(pref, ordem, keysVisiveis)`. `suportaAgrupar` do driver produto = `RECURSOS.conjunto`; o toggle "Separados/Agrupados" só renderiza com isso, e `agrupar` fica `false` se o recurso estiver desligado (a pref guardada NÃO é apagada).
- Os avisos F2/F3/F4 (serviço só no SKU, mistura, agrupado) continuam coerentes: com colunas ocultas por nível o aviso de serviço-sem-SKU não dispara mais para colunas ocultas (ajustar/remover o que ficar morto, sem deixar teste verde por acidente).
- Visão Geral (modo escolha-única de nível) usa a mesma visibilidade.

## Task 4 — Erro explicado + arquivo baixado
**Files:** Modify `src/lib/erro-mensagem.ts` (`mensagemExportar`), `src/components/exportar/ExportarDados.tsx`, `src/lib/integracao/export.ts`; Tests `tests/unit/exportar-erro-campo.test.ts`, `tests/unit/export-arquivo.test.ts`.
- `exportar_campo_invalido: <chave>` → "A coluna “<rótulo do catálogo>” não está disponível agora. Desmarque-a em Configurar e tente de novo." (rótulo achado em QUALQUER catálogo; chave desconhecida = texto genérico com a chave). Na prévia com esse erro, botão "Desmarcar essa coluna" que tira a chave da pref (essa é a única ação que remove marcação).
- `baixarExport`: as colunas dinâmicas de grade `gplan__<tam>`/`greal__<tam>` passam a ir no arquivo (hoje o filtro `keysValidas` as descarta; a prévia as mostra). Cabeçalho legível (reusar `colunasDaPrevia`/rótulo da grade da prévia).
- **Colunas por nível (decisão do dono, 09/dez):** com 2 níveis marcados a lista mostra a UNIÃO (visível se preenche em ≥1 nível marcado). No ARQUIVO, cada aba/nível leva só as colunas que valem para ELE (`campo.niveis` ausente = todas; as de grade `gplan__/greal__` valem nos níveis 1 e 2), e a PRÉVIA mostra só as colunas do nível que exibe (o menor marcado). Nada de coluna toda vazia numa aba. Helper puro `colunasDoNivel(colunas, nivel, catalogo)` em `visibilidade.ts` (Task 2) usado por `baixarExport` e pela prévia.
- O toast "Arquivo gerado…" só aparece se `baixarExport` realmente gerou arquivo (retornar boolean/lançar); sem arquivo → toast de aviso "Nenhum nível com dados para exportar."

## Review Focus (não testados pelas tarefas acima)
1. Pref antiga com `preco_conjunto` marcado + banco sem a migration: prévia e Baixar funcionam, a pref continua guardando a chave.
2. Trocar de nível (SKU ↔ Até cor) várias vezes: nenhuma marcação some; o arquivo só leva o visível.
3. Visão Geral (escolha única de nível, edição inline) segue idêntica para as colunas que continuam visíveis.
4. Tipos tecido/aviamento/insumo: nenhuma coluna some do nível 1 sem querer (só as `soVariante`).
5. Dois níveis marcados: lista = união; aba SKU sem Cor base/Shooting; aba Cor sem as 4 de Serviço por linha; prévia = só colunas do menor nível.
6. `Lançamento` aparece no Excel de 2 abas e no CSV, com o mesmo valor em SKU e Cor.
