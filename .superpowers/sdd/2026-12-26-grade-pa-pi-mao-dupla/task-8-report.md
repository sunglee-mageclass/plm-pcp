# Task 8 — relatório (regra pura da tela + mensagens)

**Status: DONE_WITH_CONCERNS** (nenhuma bloqueia). Commit de código: `c866d544` (`feat(e2-grade): regra pura da tela e mensagens`). Só `src/lib/` e testes; nenhuma migration; não toquei `supabase/`, `e2-grade-acerto.test.ts`, `*-helpers.ts` nem `mig/`.

## O que foi feito
- `src/lib/grade-comprado.ts` (novo): `DonoGrade`, `donoDaGrade`, `linhaNaProporcao`, `refazerLinhaPeloTotal`, `textoAvisoGradePelaOc` e os 5 textos fixos do brief (letra por letra).
- `src/lib/erro-mensagem.ts`: `mensagemGradeComprado(code, msg)` + `lerGradeForaProporcao(msg)` (parser: `{varianteNumero, esperado}`, para a Task 9 marcar a cor), ligada em `mensagemErro` logo depois do `mensagemR13`. `loja_diferente` NÃO foi duplicada (já é do `mensagemSegS3`).
- `tests/unit/grade-comprado.test.ts` (80 testes) e `tests/integration/e2-grade-ts-sql.test.ts` (paridade TS × SQL).

## Comandos e saídas
- Passo 2 (falha antes de implementar): `npx vitest run tests/unit/grade-comprado.test.ts` → "no tests" / falha de import (módulo inexistente).
- `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54422/postgres npx vitest run tests/unit/grade-comprado.test.ts` → **80 passed**.
- `… npx vitest run tests/integration/e2-grade-ts-sql.test.ts` → **1 passed** (219 casos: 64 ok, 133 fora, 21 soma 0, 1 total inválido; 0 divergência).
- Mutação de verificação: troquei temporariamente a proporção canônica por "proporção crua" em `refazerLinhaPeloTotal` → o teste de paridade FALHOU com divergências; arquivo restaurado (diff vazio).
- Regressão: 20 arquivos `tests/unit/erro-mensagem*.test.ts`/`auditoria-erro-mensagem`/`mural-erro-mensagem` → 239 passed.
- `npx tsc --noEmit` → exit 0, 0 erros (TS2304 vazio). `npm run build` → exit 0 (`built in 46.72s`).

## Paridade TS × SQL — como foi feita
219 casos = 19 de borda escritos à mão + 200 gerados (semente 20261226). Metade dos gerados parte da linha CERTA calculada pelo próprio banco (`_pa_grade_variante`), com ou sem uma peça movida de tamanho; a outra metade é aleatória. Entradas cruas iguais nos dois lados (peso/quantidade em número, texto, negativo, fracionário; proporção vazia, só zeros, decimais; grupo Acessórios, comum e NULL). Cada caso: uma linha por chamada, `SAVEPOINT`/`ROLLBACK TO`. Compara veredito e `esperado` (o do banco vem do RAISE, lido por `lerGradeForaProporcao` — confere o formato real) e, além disso, `refazerLinhaPeloTotal` × a linha que o banco calcula para o mesmo total. Os 2 grupos de produto (um "Acessorios") são inseridos DENTRO do `withTx` (rollback): é a única escrita, na cópia local e desfeita — o resto é só leitura. Mínimos garantidos pelo teste: ≥40 ok, ≥40 fora, ≥3 soma 0, ≥1 total inválido.

Semântica espelhada (confirmada lendo `pg_get_functiondef`): o banco tira os pesos ≤ 0 ANTES de repartir (proporção só de zeros = vazia, NÃO divide igual — o `splitMaiorResto` cru dividiria igual); `_grade_comprado_confere` nunca levanta `grade_sem_proporcao` (proporção vazia + linha preenchida dá `grade_fora_proporcao … esperado {}`); soma 0 não confere; soma > 2147483647 dá `grade_total_invalido: v<n>`.

## Tabela código → texto → onde ligado
Ligação: todas em `mensagemGradeComprado` (`erro-mensagem.ts`), chamada em `mensagemErro` logo após `mensagemR13`. SQLSTATE e formato conferidos nas migrations 999710–999755.

| Código (formato do RAISE) | SQLSTATE | Texto |
|---|---|---|
| `grade_pela_oc: <nº>` (`?` no lugar de acento; vazio possível) | P0001 | "Este produto está numa OC encomendada e é a OC que manda na grade. Ajuste pela OC nº X." (sem nº legível: "…Ajuste pela OC.") |
| `grade_real_existe` | P0001 | `TEXTO_GRADE_REAL_EXISTE` |
| `grade_fora_proporcao: v<n> esperado {json}` | P0001 | "A grade da Cor n não segue a proporção do produto. Para o total dela, a linha certa é: G 1 · M 2 · P 1. Verifique a proporção." (`esperado {}` → `TEXTO_SEM_PROPORCAO`; ilegível → texto genérico sem o código) |
| `grade_cor_sem_variante: v<n>` | P0001 | "A grade tem a Cor n, que não existe nas cores do produto. Confira as cores e salve de novo." |
| `grade_sem_proporcao` | P0001 | `TEXTO_SEM_PROPORCAO` |
| `aplicar_ao_modelo_aposentado` | P0001 | "O "Aplicar ao modelo" não existe mais: a grade do produto e a do card agora acompanham uma à outra a cada Salvar." |
| `sim_so_card_interno` | P0001 | "A simulação de tecido só vale para card interno. Card de produto comprado (Acabado ou Importado) não recebe a simulação." |
| `grade_comprado_sem_posse: …` | **42501** | "Este item é de outra loja e não pode ser usado aqui." |
| `grade_comprado_familia: use pa ou pi` e `grade_grupo_diferente: …` | P0001 | "O item da OC é de outra família de tamanhos que o produto. Ajuste a família antes de salvar." |
| `grade_linhas_invalidas: …` | P0001 | "A grade tem uma linha sem cor válida. Confira as cores da grade e salve de novo." (detalhe com "limite": "A grade tem uma cor inválida ou uma quantidade acima do limite. Confira as cores e os números e salve de novo.") |
| `grade_total_invalido: <frase>` / `grade_total_invalido: v<n>` | P0001 | "A soma das cores não bate com a quantidade total. Confira os números e salve de novo." / "A quantidade da Cor n é grande demais. Confira os números e salve de novo." |
| `origem_com_oc` | P0001 | "Este card já tem OC ou grade recebida: a origem não pode mais ser trocada." |
| `origem_e_grade_juntas` | P0001 | "Troque a origem e a grade em dois passos: primeiro salve a origem, depois a grade." |
| `vinculo_com_oc` | P0001 | "Este produto já tem OC ou grade recebida: ele não pode ser desligado nem trocado de card." |
| `card_ja_tem_produto` | P0001 | "Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto." |
| `loja_diferente: …` | P0001 | JÁ existia (`mensagemSegS3`): "Esse item é de outra loja e não pode ser usado aqui. Recarregue a tela e escolha de novo." — só confirmado em teste |
| `conflito_versao: oc/produto` (P0409), `nao_encontrado: oc/produto` (P0002) — m-3 da Task 4 | — | JÁ cobertos (`POR_CODIGO.P0409` "Outra pessoa salvou… salve de novo"; `TEXTOS_NAO_ENCONTRADO` "…Recarregue a tela"). Nada criado; testado via `mensagemErro`. |

Deixados SEM tradução de propósito (só o próprio banco os chama / não é tela): `vinculo_familia`, `card_um_produto_familia`, `acerto_*` (script da 999760). O teste "banco × tela" lê as 6 migrations da ida (999710–999755; a 999760 fica de fora) e FALHA se aparecer recusa nova da família `grade_*/origem_*/vinculo_*/card_ja_*/sim_so_*/aplicar_ao_*/loja_diferente` que não esteja em "traduzidos" ou "internos".

## Preocupações / achados (nenhum bloqueia)
1. **`real` por CQ confirmado não se vê pela OC.** `_grade_comprado_dono` diz `real` também quando o Controle de Qualidade do card está confirmado, sem item recebido. `donoDaGrade(oc, custoFechado)` (assinatura do brief) só enxerga o item da OC; nesse caso a tela mostra `livre` e a recusa `grade_real_existe` do banco é a rede de segurança (texto pronto). A Task 9 decide se lê o estado do servidor.
2. **N2 (Editar em massa):** `origem_com_oc` é levantado SEM id/REF do card (RAISE puro, e é um UPDATE só), então a tradução NÃO consegue citar o card. A Task 9 decide (ex.: dizer "tire da seleção os cards que já têm OC" ou conferir antes no cliente). Não mexi em SQL.
3. **Divergência de significado:** o texto "outra família de tamanhos" (dado pelo coordenador) serve a `grade_grupo_diferente`, mas `grade_comprado_familia: use pa ou pi` é um argumento inválido de função interna (a tela nunca deveria vê-lo). Usei o texto indicado nos dois e deixo o aviso; se a Task 9 quiser, é trocar a constante `TEXTO_GRADE_OUTRA_FAMILIA` por um segundo texto para esse código.
4. **Número da cor:** `v<n>` é a `ordem` da variante, que no banco local começa em **0**. O texto mostra `Cor <ordem>` crua (mesma convenção de `Cor ${v.ordem}` em `ShootingPorCorSecao`/`FotoPorCorSecao`). A Task 9 deve usar `lerGradeForaProporcao` para trocar pelo nome da cor.
5. **Limite conhecido do desempate:** o banco desempata frações iguais com `order by frac desc, key asc` (collation `en_US.UTF-8`), o TS por code unit. Com chaves em maiúsculas/dígitos do mesmo tamanho (o que existe de verdade) são iguais; chave com minúscula/mistura pode divergir. O gerador não usa esses casos. Pesos decimais entraram (0,5/1,5/2,5): 0 divergência em 219 casos; o limite de dízima de `splitMaiorResto` (documentado em `produto-acabado.ts`) segue valendo.
6. Total > 2147483647 em `linhaNaProporcao`/`refazerLinhaPeloTotal` devolve `{}` (o banco recusa `grade_total_invalido`).

## Não testado
Nenhum componente (esta tarefa não toca tela); a ligação real na tela e o `integracao_travado: variantes` da Task 9 não foram tratados aqui.
