# Tarefa 3 — Relatório (placeholders claros: "ex. " em `src/routes/`, `src/hooks/`, `src/lib/` + Manual)

Worktree `placeholders`, branch `placeholders/integra`, BASE `3a5d89bc`. Executor: Sonnet 5.5. 29/dez/2026.

## Status

DONE_WITH_CONCERNS. Tudo do escopo trocado, testado e commitado. As preocupações (abaixo) são decisões que o coordenador precisa ver; nenhuma bloqueia.

## Commits (23, todos `--only`; um por arquivo, exceto `2cb3dc2e` que leva 3 testes `_fix_hidratacao`; o do planejamento é o último da tarefa de código)

Os commits da T3 estão intercalados com ~60 da T2 no mesmo branch: `3a5d89bc..HEAD` NÃO isola a T3. Para revisar, use os hashes da tabela ou `git log --oneline 3a5d89bc..HEAD | grep "T3"` (o `T3 (M4)` casa por `T3 `).

| Commit | O quê |
|---|---|
| `59e68447` | teste novo `tests/unit/placeholder-ex-rotas.test.ts` (1º, falhando: TDD) |
| `5940ba21` | `admin/configuracoes.tsx` (2) |
| `dfe564f9` | `admin/identidade.tsx` (2, texto) |
| `d1722fad` | `admin/lojas.tsx` (2) |
| `bed2a488` | `cadastro.atributos.tsx` (2: "ex. AM", "ex. 0,00") |
| `63dd8af2` | `cadastro.aviamentos.tsx` (4) |
| `23532be4` | `cadastro.colaboradores.tsx` (1) |
| `d8078931` | `cadastro.destinos.tsx` (1) |
| `87042446` | `cadastro.etiquetas.tsx` (4) |
| `f9f6a23c` | `cadastro.lojas.tsx` (2) |
| `9784c893` | `cadastro.servico.tsx` (6 + e-mail de texto) |
| `7bcec8a6` | `cadastro.tecidos.$artigoId.tsx` (5) |
| `f30bfe66` | `cadastro.tecidos.index.tsx` (1) |
| `6f76068d` | `entrada-saida.oc-aviamento.tsx` (3) |
| `021e5254` | `entrada-saida.oc-insumo.tsx` (4) |
| `deb4fc7c` | `expedicao.cq.$modeloId.tsx` (5) |
| `90e64aa8` | `pcp.oficina.$modeloId.tsx` (4) |
| `3eb6df46` | `pcp.servicos.$modeloId.tsx` (6) |
| `2f7f73a6` | Manual: verbete "campo-vazio" em `cadastro.ts` (Atributos › como-usar) |
| `e1b81d49` | M4: receita do §D de `docs/design/ui-padroes.md` = `placeholder="ex. 0,00"` |
| `2cb3dc2e` | 3 testes `_fix_hidratacao` (7 ocorrências de `input[placeholder="Ex: Em Modelagem"]` → `ex. Em Modelagem`) |
| `47658043` | `tests/e2e/forms.spec.ts` (`getByPlaceholder("ex. Linho 100% premium")`; só editado, e2e NÃO rodado: baseURL é produção) |
| `4d11a16e` | `criacao.planejamento.tsx` (`brl(preco) : "ex. 0,00"`), ISOLADO e último |

## O que mudou (números)

- Scanner sobre `src/routes + src/hooks + src/lib` (sem `lib/manual`) ANTES: 53 achados (50 EXEMPLO/JA_TEM_EX do TSV + 3 alternativas MISTO). DEPOIS: 1 achado, liberado pela exceção D1.
- 55 linhas trocadas em `src/routes`: 52 achados do scanner (53 menos o do Direcionamento, que é D1; dos 52, 51 em 16 arquivos e 1 no `criacao.planejamento.tsx`, commit isolado) + 3 textos livres que o scanner não pega (`identidade.tsx` ×2, `cadastro.servico.tsx` e-mail ×1). Conferência por script: TODOS os 54 pares `-`/`+` de `git diff -U0 -- src/routes` (sem o planejamento) diferem SÓ pelo prefixo (`Ex:`/`Ex.:`/nada → `ex. `); 0 divergentes. O do planejamento é `"0,00"` → `"ex. 0,00"`, 1 par.
- `src/hooks` e `src/lib`: nenhuma troca. `lib/ncm.ts:13` ("8 números, ex.: 61091000") e `hooks/useNumeroPedidoAuto.ts` ("T-… (escolha fornecedor e tecido)") são instrução (R4/R3) e ficam; o teste novo fixa os dois.
- Ficaram como estão (estado/instrução): "Automático" (`cadastro.atributos.tsx:97`, `cadastro.servico.tsx` criação), `placeholder={mod.label}`/`{p.label}`/`{FIELD_LABEL_DEFAULTS[k] ?? k}` (DADO_REAL), `placeholder={resetTarget?.nome ?? ""}`.

## Exceção D1 (1 entrada, 2 pontos de uso)

`src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx`, texto `"0"`, contexto `placeholder: pendente ? "–" : "0"`, quantidade 1, motivo "aguarda D1". É UM literal (`estadoCel`, ~linha 620) que alimenta DUAS células: a tabela (~1128, `<th w-20>` = 80 px por tamanho, input `h-8 flex-1` ao lado do selo "planejado", `px-3` padrão) e o card de celular (~1185, `flex-1`, mais largo). Não toquei no âmbar (R5): as classes `placeholder:text-amber-700 dark:placeholder:text-amber-400` continuam. Quando o dono responder o D1: A = trocar `"0"` por `"ex. 0"` e apagar a exceção; B = deixar `"0"` e apagar a exceção (a cor e o itálico já vêm do token), e o teste `toda exceção libera exatamente o que declara` acusa a entrada sobrando.

Medição: NÃO medi no navegador. Decidi pelas classes de largura (th `w-20`, `px-3` do `Input`) e pela medida que a T2 registrou ("ex. 0" ≈ 29,6 px a 14 px). O banco local aceitava conexão, mas o Direcionamento precisa de variantes, lojas e plano semeados e não vale o custo para uma célula que NÃO foi alterada.

Não-D1 conferidos pela classe de largura (todos trocados): CQ "Campos Gerais" (`grid md:grid-cols-3`) e "Desconto/Multa" (`grid-cols-2`) não são grade por tamanho; Oficina (3 colunas de formulário); OC Insumo (`max-md:w-24`, 96 px); OC Aviamento (célula de tabela por item, largura natural); `cadastro.lojas.tsx:794` (`w-24`); Aviamentos "largura exata" (campo de formulário).

## R3b nos exemplos que não são zero

Conferidos no código: "30/60/90" ×3 (vazio → `parts.length || 1` = 1 parcela; não vira 30/60/90), CNPJ ×3, CEP, telefone, e-mail, "ex. 01" do Código SKU na EDIÇÃO (leitura do save: `cadastro.servico.tsx:1402` grava `normalizarSigla(form.sigla_sku)` = `null` se vazio, e o gatilho `fn_*sigla_sku` da migration `20261231920000_codigos_sku_auto_2chars_unicidade.sql` só gera automático em `TG_OP = 'INSERT' AND NEW.sigla_sku IS NULL`; ao criar continua "Automático…"), "ex. AM" (sigla opcional). Nenhum cai no mesmo valor com o campo vazio: continuam exemplo.

**EXCEÇÃO ao quadro: `identidade.tsx`** — ver Preocupação 1.

## `blankZero` / R6 em `routes/`

15 usos: oficina ×4, tecidos ×3, aviamentos ×3, CQ ×3, lojas ×2 (`:722` placeholder = "Quantidade", rótulo, fica; `:792`/`:794` "ex. 0"), direcionamento ×2 (D1). Nenhum tem `keepEmpty` (grep em `src/routes` = 0). Todos de exemplo agora com "ex. ".

## Testes e busca de literais antigos

- `tests/unit/placeholder-ex-rotas.test.ts` (6 testes, todos verdes): varredura = `[]` com a exceção D1; exceção tem motivo/contexto/quantidade; exceção libera exatamente o que declara (M7 da T1, já embutido aqui); lista fechada dos 3 textos (`ex. WISH360`, `ex. Moda & Confecção`, `ex. empresa@dominio.com`) + instruções/estados fixados; verbete do Manual existe.
- Busca `grep -rnF` em `tests/` (unit, integration, e2e), um literal por vez, sem corte: achei e atualizei `tests/e2e/forms.spec.ts:103` e os 7 `input[placeholder="Ex: Em Modelagem"]` em 3 arquivos de `_fix_hidratacao/`. `tests/unit/codigo-sku-auto.test.ts:112` (`placeholder: "Ex.: AM"`) é fixture própria do teste (config passada ao `AttributeTab`), não lê `src`: não toquei. Os demais achados de "Ex.:" (`fotos-cor-*`) são texto de ajuda de componente, não placeholder.
- Rodei 86 arquivos de `tests/unit` que citam as rotas/Manual alterados: 86 passaram, 1202 testes. Mais `placeholder-ex-rotas`, `placeholder-ex-scan`, `placeholder-token`, `ui-padroes-antidrift`: 59 testes, verdes. Depois do commit do planejamento: `placeholder-ex-rotas`, `produto-card-preco-cruzamentos`, `preco-exibicao-antidrift`, `card-planejamento-preco-rascunho`: 55 verdes.
- `npm run build` exit 0 (2 vezes, a última com a árvore inteira incluindo a T2) e `npx tsc --noEmit` exit 0 (não só TS2304: zero erro), antes do commit do planejamento.
- NÃO rodei: suíte inteira (fica para depois das Tarefas 2+3 juntas), integração/e2e, nem conferência visual no navegador.

## Manual

Busca (passo 5, Tarefas 2 e 3): tirei do TSV os 43 `texto_atual` únicos de EXEMPLO/JA_TEM_EX (routes e components) e rodei `grep -F` de cada um em `src/lib/manual/conteudo/*.ts` (curtos, só entre aspas), sem corte, também sem o prefixo "Ex:". Achados: só PROSA com o mesmo valor ("ex.: 30/60/90" ×10 em cadastro/entrada-saida/financeiro, "Linho 100% premium", "Botão metal 12mm", "Cortador", "Etiqueta de composição", "Novidade", "Loja Física", "100% algodão", "entrada de Novembro, coleção Resort 27, R1", e `“0”` de criacao.ts:898 que é sobre a grade real, não placeholder). Nenhum cita o TEXTO do placeholder como o campo o mostra, então nada a atualizar; `outros.ts`/`criacao.ts`: nada a anotar.

Nota nova em `cadastro.ts`: verbete `campo-vazio` ("Campo vazio: o exemplo em cinza") no `como-usar` de Atributos, 2 parágrafos: a dica do campo vazio aparece em cinza claro e itálico, e se for exemplo começa por "ex." (instruções como "Selecione…"/"Automático" ficam cinza, sem "ex."); onde o valor não existe a tela mostra "—", e "R$ 0,00" só quando é zero de verdade. Rodei os 24 arquivos de `tests/unit` que importam `lib/manual` ou são `manual-*.test.ts`: 563 testes verdes (sem contagem fixa de campos).

## Preocupações

1. **Conflito brief × R3b em `admin/identidade.tsx` (decisão do coordenador).** O brief manda `"ex. WISH360"` e `"ex. Moda & Confecção"` (e o teste da lista fechada cobra). Mas a conferência do R3b diz o contrário: `identidade.tsx:137` grava `nome.trim() || "WISH360"` e `useSystemIdentity.ts:40` lê `row.subtitulo || DEFAULTS.subtitulo` ("Moda & Confecção"): com o campo vazio o sistema USA exatamente esses valores, ou seja, são ESTADO (o mesmo tipo do "10" do Top N), não exemplo. Também parecem com `placeholder={mod.label}`/`FIELD_LABEL_DEFAULTS` de `configuracoes.tsx` (DADO_REAL, sem "ex."). Segui o brief (valor exato pedido; o campo vem pré-preenchido com o nome real e o placeholder só aparece se a pessoa apagar) e deixei no teste. Para virar ESTADO: voltar as 2 linhas de `identidade.tsx:208,212` para `"WISH360"` / `"Moda & Confecção"` (1 commit) e trocar as 2 asserções do teste `exemplos de texto` por "não começa com ex.". A T4 (lista nomeada) precisa seguir a mesma decisão.
2. **`pcp.servicos.$modeloId.tsx:1962`**: `<input type="number" ... value={cel(v.id, t)[k] || ""}>` (células Cortada/Recebida por tamanho, `px-1`, `w-full`) é do padrão "zero = vazio" (R6) mas NÃO tem placeholder: o scanner não pode acusar, o brief não pede. Para a T4/D1 saber: campo estreito por tamanho sem placeholder; se o D1 for A ou B, decidir se ganha um.
3. **Verbete do Manual diz "—" onde o valor não existe**: é a promessa da Tarefa 4 (`brlOuTraco`). Se a T4 não cobrir um lugar, o texto "mostra —" fica largo demais para esse lugar; revisar o texto do verbete no fechamento da T4.
4. `tests/unit/codigo-sku-auto.test.ts:112` ainda tem `placeholder: "Ex.: AM"` na fixture (não afeta nada; só para quem comparar com a config real, que agora é "ex. AM").
5. O ledger do passo "o scanner aceita `lib/` inteiro menos `manual`" foi montado no teste (`readdirSync` de `src/lib`), sem tocar o scanner. Arquivo novo direto em `src/lib/` entra sozinho; pasta nova também.
