# Task 10 — Lista e Exportar (relatório do executor)

Base: `b26c0e9f` (branch `deploy-e/integra`). Sem migration, sem banco (nada rodou contra o banco; só testes unit com mocks).

## O que foi feito

### Lista (`src/lib/produto-grade/`, `src/components/planejamento/grade/`)
- `grade-revenda.ts`
  - `motivoGradeRevendaSomenteLeitura` ganhou `dono?: DonoGrade | null`. Precedência: tela só leitura > sem permissão (e "enviado à Explosão") > lacrado > `real` (`TEXTO_GRADE_REAL_EXISTE`) > `oc` (`textoAvisoGradePelaOc(ocNumero)`). `livre`/`null`/ausente não trava; custo fechado só passa adiante. PI continua só leitura (`MOTIVO_IMPORTADO`, não mexi).
  - Funções puras novas: `coresForaDaProporcao` (só as cores TOCADAS — o banco só confere a linha que mudou), `linhaComEdicoes`, `textoLinhaSugerida`, `textoCorForaProporcao`, `textoRecusaForaProporcao`, `ehRecusaForaProporcao`. Usam `linhaNaProporcao` da Task 8 (nada de regra duplicada); a linha sugerida vem de `linhaNaProporcao`, nunca da chave de tamanho do servidor.
- `useProdutoGradeTamanhos.ts` (fora da lista do brief, mas dentro de `planejamento/grade/`): para a REVENDA lê o dono da grade — embed `oc_item` (`EMBED_OC_ITEM_PA` + `ocInfoDeItens` + `donoDaGrade`) + `custo_fechado_em` junto do `rev` + CQ do card (`cad` → `controle_qualidade.status='confirmado'`, que o servidor também conta como `real`) — e o `grade_proporcao` com os PESOS. Erro de leitura lança (nunca vira "livre"). Devolve `dono` e `proporcaoPesos`.
- `ProdutoLinhaExpandida.tsx`: passa `dono` ao motivo (oc/real → matriz só leitura + a nota "Ajuste pela OC nº X." / "Este produto já foi recebido…"; só o texto, sem bloco "Planejada × Real"). Cor tocada fora da proporção: fundo vermelho claro na linha + aviso (`role=alert`, `data-fora-proporcao`) com o NOME da cor, o total, a linha certa e "Verifique a proporção."; botão "Usar sugestão" (`data-usar-sugestao`) só quando todos os tamanhos da linha certa estão na matriz; sem proporção no produto mostra `TEXTO_SEM_PROPORCAO`.
- `useRascunhoGradeRevenda.ts`: conferência ao vivo (cores tocadas) + no Salvar (antes de chamar o servidor: não chama, mostra o erro na linha, reporta `erro`, o rascunho fica); recusa `grade_fora_proporcao` do servidor (aba velha) → relê a grade/proporção e mostra o mesmo texto com o nome da cor; depois de salvar invalida `["produtos-acabados"]` e `["modelo-grades-revenda", modeloId]`. Proporção não lida (`null`) não bloqueia (o servidor confere).
- NÃO precisaram mudar: `ProdutosGradeTabela.tsx` e `useColarProduto.ts`. A colagem de bloco (TSV) só cobre campos do produto (a matriz de tamanhos está em outra `<tr>`, sem `data-col`); colar um número numa célula da matriz entra pelo mesmo `onChange` da digitação, então a conferência da proporção já cobre (teste "colar um número…").

### Exportar (`src/lib/exportar/`)
- `recusas.ts`: `motivoEmPortugues` agora traduz `grade_pela_oc: <nº>`, `grade_real_existe`, `grade_fora_proporcao`… por `mensagemGradeComprado` (antes caíam em "O sistema não aceitou a alteração deste produto."). Com o nome da cor (`RespostaItem.cor`): "A grade da cor X não segue a proporção do produto. Para o total dela, a linha certa é: PP 1 · P 4. Verifique a proporção." (tamanho com '?' tira a linha).
- `salvar-grades.ts`: `nomesDasCores(linhasCor)` (nome da linha de cor da prévia; sem nome = "Cor <posição>") e `salvarGrades(itens, nomeDaCor?)` preenche `cor` na resposta de `grade_fora_proporcao`. A cor NÃO viaja no payload da RPC. A RPC já responde item a item: recusa de um produto não derruba os salvos (testado: 1 salvo + OC + proporção no mesmo bloco; aviso nomeia produto/REF ou "Um dos produtos").
- `salvar-produtos.ts`: só o tipo `RespostaItem` ganhou `cor?`.
- `src/components/exportar/ExportarDados.tsx` (1 linha + 1 import, FORA dos arquivos do brief): `salvarGrades(itensGrade, nomesDasCores(linhasCor))`. Ninguém mais tem esse arquivo nos briefs 9/11/12.

## Testes
- `tests/unit/produto-grade-grade-revenda-lib.test.ts` (+11): precedência do dono, `coresForaDaProporcao`/`linhaComEdicoes`/textos/recusa.
- `tests/unit/produto-grade-edicao-revenda.test.ts` (+9 render): oc, recebido, CQ confirmado, livre c/ CQ pendente, cor fora da proporção (marca, sugestão, Salvar não chama a RPC, "Usar sugestão" conserta e salva), colar número, cor zerada/não tocada, recusa do servidor com o nome da cor, invalidação de `produtos-acabados`.
- `tests/unit/exportar-recusas-grade-comprado.test.ts` (novo, 8).
- Ajustados por causa da regra nova (só fixture/edição, nada de regra): `produto-grade-edicao-revenda.test.ts` (proporção do produto da fixture 2 PP : 5 P; a 2ª edição do teste "depois de salvar" digita as 2 células da cor) e `produto-grade-lacre-ao-vivo.test.ts` (fora do brief; a fixture agora dá a cada produto a proporção em que a edição do teste cai — M1 99:4, M3 2:77). Antes o Salvar desses testes editava uma célula solta fora da proporção.

## Comandos / resultados
- `npx vitest run` (caminhos literais, `--maxWorkers=3`): produto-grade-* (13 arquivos) verdes; edicao-revenda 28/28; lib 30/30; exportar-recusas-grade-comprado 8/8; lacre-ao-vivo 26/26; exportar-* relacionados (10 arquivos, 175) verdes; lacrado-exportar*, lacrado-grade-comprado, grade-comprado, erro-mensagem, erro-mensagem-r13 verdes (260).
- Uma rodada com 17 arquivos de uma vez deu 121 falhas por carga (timeouts de DOM com as outras tarefas rodando); cada arquivo isolado/em lotes menores passa.
- Um `vitest run` sem filtro foi iniciado por engano (glob vazio) e parado na hora (TaskStop) — nada ficou rodando.
- `npx tsc --noEmit 2>&1 | grep TS2304`: vazio. `npm run build`: OK (built in 1m 11s).

## Fora / preocupações
1. O Exportar não sabe `oc`/`real` na prévia (não há marca como a `_lacrado`; criar exigiria migration). Então ali o estado só aparece como a RECUSA do banco, com o texto certo. A célula recusada por OC/real FICA marcada (diferente do lacre, que volta ao valor salvo); a pessoa precisa descartar. Pedir ao dono/Opus se vale uma marca na prévia (migration futura) ou o mesmo "voltou ao valor salvo" do lacre (mexe em `idsRecusadosPorLacre`/`ExportarDados`).
2. CQ confirmado vira `real` só pela leitura de `cad`/`controle_qualidade`; se a pessoa não puder ler o CQ pela RLS, a Lista mostra editável e o banco recusa (`grade_real_existe`) — a rede de segurança que a Task 8 já descreveu.
3. A conferência local só trava a cor TOCADA (igual ao banco: `_grade_comprado_card_para_produto` confere só linhas que mudaram). Cor antiga fora da proporção que a pessoa não mexe não bloqueia o Salvar.
4. `resumo.ts` não foi alterado: o aviso do lote por linha ("N linhas não salvaram — veja o aviso vermelho na própria linha") já aponta a linha com o nome do produto; REF não é mostrado ali.
5. Não testado no navegador (só unit/mocks) e nenhuma consulta ao banco: a leitura nova do embed `oc_item` e de `cad(controle_qualidade)` por PostgREST não foi exercitada contra o banco local — vale conferir na prévia (a Task 11/12 usam o mesmo embed no Sheet do PA, que já roda).
