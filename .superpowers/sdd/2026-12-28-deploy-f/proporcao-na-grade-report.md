# Relatório: proporção por tamanho como 1ª linha da Grade Real (CQ do PCP)

Pedido do dono (29/dez): "a proporção por tamanho em CQ pode ficar debaixo dos títulos da grade real, entre os títulos e as variantes."

## O que mudou

- `src/lib/cq-pcp.ts`: função pura nova `proporcaoPorColuna(proporcoes, colunas)`: peso (> 0) de cada coluna pela chave cheia, com o mesmo `pesoDe` de `proporcaoLegivel` (número > 0, texto numérico vale, 2 casas). Coluna sem peso não entra; chave da proporção que não é coluna fica de fora; `proporcoes` nulo/array/não objeto = `{}`; só chave PRÓPRIA do objeto conta (`hasOwnProperty`: "toString"/"constructor" não vazam).
- `src/components/pcp/cq-pcp-detail/Cabecalho.tsx`:
  - Linha NOVA `<tr data-proporcao>` no `<thead>`, colada abaixo da linha de títulos e antes das cores: 1ª célula "Proporção" à esquerda (como "Cor"), uma célula por coluna de tamanho com o peso (centralizado, `tabular-nums`, vírgula decimal pelo `qtd`) ou "—", e "—" na coluna Total. Fundo leve (`bg-muted/20`) para não parecer variante; o texto fica na cor normal (cinza nos pesos se confundiria com valor apagado, o mesmo que o dono reclamou dos placeholders).
  - As células da linha são `td` (não `th`): não são títulos de coluna; assim os seletores `thead th` da ficha seguem valendo e a 1ª linha do `tbody` continua sendo a 1ª cor. O fundo `bg-muted/50` dos títulos passou do `<thead>` para a `<tr>` dos títulos (para a linha nova ter fundo próprio).
  - Mesmas larguras (`ColunasFicha`, `table-fixed`): a linha tem o mesmo nº de células que o `<colgroup>`; nada desalinha com a tabela de Medidas.
  - Campo `<Campo rotulo="Proporção">` do bloco de cima REMOVIDO; prop `proporcao` (texto) trocada por `proporcaoPorTamanho: Record<string, number> | null` (`null` = acessório: a linha nem aparece).
  - Sem grade real: só "Sem grade real registrada." (sem proporção em lugar nenhum), como o brief mandou.
- `src/components/pcp/CqPcpDetail.tsx`: `proporcaoPorTamanho = acessorio ? null : proporcaoPorColuna(modelo.proporcoes, colunasGradeReal)` (useMemo) passado ao `Cabecalho`; `proporcaoLegivel` deixou de ser usado aqui.
- `proporcaoLegivel` NÃO foi apagada de `cq-pcp.ts`: 15 testes de `tests/unit/cq-pcp.test.ts` a usam (e segue exportada).
- Manual (`src/lib/manual/conteudo/pcp-expedicao.ts`): a frase da ficha agora diz "…com o nome, a REF, a referência do molde e a Grade Real. A proporção por tamanho é a primeira linha da Grade Real, logo abaixo dos títulos e acima das cores (nos acessórios… ela não aparece)."
- `docs/regras/cq-e-direcionamento.md`: item (c) na seção da prévia da ficha ("A proporção por tamanho é a 1ª linha da Grade Real…") e o resumo da ficha ("nome, REF, molde e a Grade Real").

## Testes (TDD: a função e a tela foram escritas depois dos testes vermelhos)

- `tests/unit/cq-pcp.test.ts`: `describe("proporcaoPorColuna")` com 7 testes novos (mapa normal; coluna sem peso/0/negativo/texto/NaN; chave que não é coluna; chave cheia × solta; texto numérico e 2 casas; `proporcoes` nulo/indefinido/texto/número/booleano/array; sem colunas, coluna repetida e chave herdada do protótipo). Vermelho antes (7 falhas "is not a function"), verde depois: 143/143.
- `tests/unit/cq-pcp-detail.test.ts`: 4 testes antigos ajustados (o `dd` "Proporção" e o texto "P:1 · M:2" do bloco de cima saíram) + bloco novo "proporção na Grade Real" com 8 testes (posição entre títulos e cores e conteúdo "Proporção/—/—/1/2/—/—/—"; não vira variante e o Total segue 30; alinhamento e nº de células = colunas; fracionário com vírgula; sem proporção; só peso 0/negativo; tamanho fora da grade da loja; acessório sem a linha). 123/123.
- Família do CQ do PCP + Manual (11 arquivos: cq-pcp, cq-pcp-detail, cq-pcp-ficha, cq-pcp-lista, cq-pcp-permissao, cq-pcp-config-card, manual-cq-pcp, audit-legivel-cq-pcp, historico-cq-pcp, erro-mensagem-cq-pcp, manual-estrutura): 478/478 verdes.
- `npm run build`: OK. `npx tsc --noEmit | grep TS2304`: vazio.
- Mais 20 arquivos de teste que leem fonte/Manual/telas vizinhas (`expedicao-rename`, `cursores-do-registro-telas`, `leitura-navegavel`, todos os `manual-*`): 518/518 verdes. `ui-padroes-antidrift`: 8/8 verdes.
- Suíte unit COMPLETA (`tests/unit`, ~17h53): NÃO concluída quando entreguei (rodava havia mais de 15 min). O que ela já tinha apontado: 24 falhas em 2 arquivos, `plan-tecido-lupa-render` (20) e `plan-tecido-colab-lista-render` (4), que falham também sozinhos com `useAuth must be used within AuthProvider` vindo de `CursoresDoRegistro` (setas ao vivo do Plan. Tecido, commit `17d32e56`, Deploy E): o teste não põe o `AuthProvider`. NÃO é desta tarefa (nenhum arquivo meu aparece no erro; o Plan. Tecido não importa `cq-pcp`) nem dos arquivos do outro executor.

## Arquivos

- src/lib/cq-pcp.ts
- src/components/pcp/cq-pcp-detail/Cabecalho.tsx
- src/components/pcp/CqPcpDetail.tsx
- src/lib/manual/conteudo/pcp-expedicao.ts
- docs/regras/cq-e-direcionamento.md
- tests/unit/cq-pcp.test.ts
- tests/unit/cq-pcp-detail.test.ts
- este relatório

Nada de banco. Não toquei nos arquivos do outro executor (ModeloDetailPanel, PlanejamentoDetail, useFichaTecnica, save-ficha, exp-trava*).
