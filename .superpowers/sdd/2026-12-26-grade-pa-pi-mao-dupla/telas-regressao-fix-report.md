# Regressão das telas: 2 testes unitários que passaram a falhar (relatório)

Status: DONE_WITH_CONCERNS. Branch `deploy-e/integra`. Nenhuma migration; banco só leitura; 5190/5173/5191 intocados; sem subagentes; nada em segundo plano (só o build, que a ferramenta mandou para o fundo por tempo sob a carga da bateria e terminou com código 0).

## Commits
1. `c4ef400a` test(e2-grade): anti-drift da Auditoria conhece a entidade Grade (item 2)
2. `a0b9f40f` fix(e2-grade): Cancelar/Esc durante a releitura do card não manda mais `_enviar:true` (defeito achado ao decidir o item 1; código + teste de reprodução)
3. `aca91d2f` test(e2-grade): teste do Manual da baixa ao salvar com os 2 ramos do botão (item 1)
4. `7764739f` fix(e2-grade): item 3 (corrida da revisão de segurança): releitura amarrada a ESTA confirmação; o Reenviar não abre com Salvar no ar
5. este relatório (`add -f`)

## Item 1: `manual-baixa-salvar-explosao.test.ts` (2 casos)

Decisão: o 2º `salvarMut.mutate(true)` NÃO abre um caminho paralelo de confirmação. As 2 chamadas são 2 ramos do MESMO `onClick` do ÚNICO `AlertDialogAction`, sob a MESMA condição `{salvarPodeConfirmar && (` (`ExplosaoDetail.tsx`, a condição na linha ~1895 e o botão até o `</AlertDialogAction>`):
- grade do card igual (`!explosaoGradeDifere`): fecha a janela e manda na hora, como sempre;
- grade diferente (Task 12): relê `modelo_grades` e só manda se a diferença for a mesma que a pessoa viu.
A fórmula mudou só no `|| explosaoGradeDifere` (`:1094`), DENTRO dos parênteses: `situacaoPronta && baixaFaltam.length === 0 && !nadaASeparar && (baixaBlocos.length > 0 || explosaoGradeDifere)`. As 3 conferências (situação lida, nada vazio, "Nada a separar") valem também no caso só-grade, e `explosaoGradeDifere` já exige `gradeCardPronta` (= `situacaoLida && !!situacaoProduto && …`), então "Conferindo…" e "Não foi possível conferir" também travam o botão da grade. A regra de `docs/regras/explosao-cad-loss.md` (Deploy B: `_enviar:=true` é a confirmação; `explosao_sem_conferencia`) segue verdadeira; o `_enviar:true` do caso só-grade evita o laço com `explosao_muda_baixa` (comentário em `:1092`).

Teste ajustado sem afrouxar: existe um só `{salvarPodeConfirmar && (`; o trecho até o `</AlertDialogAction>` tem 1 só botão; `salvarMut.mutate(true)` aparece 2 vezes no arquivo e as 2 DENTRO desse trecho; ramo 1 em forma fixa; ramo 2 em ordem: `await relerGradeCard()` < guarda da janela (com a soltura das travas e `return`) < divergência (`chaveDaGrade… !== mostrada`, com `return`) < `mutate(true)`; a fórmula inteira (`||` entre parênteses, com o `;`) nos 2 lugares que a citam; `gradeCardPronta`/`explosaoGradeDifere` exigem a situação.
Mutações (aplicar, rodar o arquivo, restaurar; o arquivo volta byte a byte, conferido com `cmp`/`git diff`): `mutate(true)` extra no `handleSalvar` (fora do botão): CAI (1); fórmula sem os parênteses do `||`: CAI (2); fórmula sem `situacaoPronta &&`: CAI (2); guarda da releitura de volta à forma antiga: CAI (1); `handleEnviar` sem o `salvandoRef`: CAI (1).

## Defeito achado ao decidir o item 1 (commit 2)
O Salvar com grade diferente relê o card ANTES de mandar e a janela fica aberta nessa espera. Confirmar e depois Cancelar/Esc ainda mandava `salvar_explosao(_enviar:true)` quando a releitura voltava (regra do Manual "Cancelar: nada é salvo" furada; baixa refeita sem confirmação). Reproduzido ANTES do conserto (`FAKE.segurar("modelo_grades")`, Confirmar, Cancelar, soltar: 1 gravação, esperado 0). Teste: "Confirmar e, DURANTE a releitura do card, Cancelar…" em `grade-comprado-explosao-render.test.ts` (falhava sem a guarda).

## Item 2: `auditoria-mascara.test.ts:229`
Premissas do brief corrigidas pela leitura:
- O mapa JÁ tinha `"Grade": "modelo_grades"` (`src/lib/auditoria/mascara.ts:202`, entidade dos registros de seção do card). Não mexi no mapa: só faltava "Grade" na lista esperada das ações `_audit_acao` (entre "Faltas do corte" e "Integração").
- Quem o anti-drift pega é a `20261231999720_e2_grade_produto_card.sql` (3 chamadas `_audit_acao('editou','Grade',…)`: 2 com `cad_grades`, a última com `modelo_grades`; o `Map` guarda a última, por isso o laço final bate com `modelo_grades`). As da 999760 (desfazer; `r.modelo_id` no 4º argumento) NÃO casam o regex e ficam fora; não alarguei o regex nem toquei na migration.
- "Grade" é gravada em DUAS tabelas (`modelo_grades` e `cad_grades`) e o site conhece uma. Para a ficha tanto faz: a chave é SEMPRE o rótulo `Grade v<n> <tam>` (`_grade_comprado_diff`, 999720:170), nenhuma das duas é tabela de dinheiro e o rótulo passa no crivo numérico pela `RE_ROTULO_VERSAO_GRADE`.
- Aparece para quem vê o card: `historico_modelo` (650000) junta por `registro_id` (o registro é gravado no id do modelo, igual nas duas tabelas) sem filtrar por tabela; a máscara do banco usa `a.tabela`, a do site usa a entidade, e as duas liberam o rótulo de grade.
Teste novo ("Grade (E2…)"): `tabelaDaEntidade("Grade") = modelo_grades`; para `modelo_grades` e `cad_grades`: não é tabela de dinheiro, `numeroOuJsonPermitido(t,"Grade v1 PP")` verdadeiro e `campoSensivel` falso; `valorEscondidoNaFicha("Grade","Grade v1 PP"/"Grade v12 36",{de,para})` falso; controles: `quantidade_x` e `Preço v1 PP` continuam escondidos.

## Item 3 (mensagem do coordenador): corrida Confirmar → Cancelar → abrir outra janela → releitura antiga volta
O padrão `await` + ref compartilhado existe SÓ no handler de confirmar do **Salvar** (o da releitura do card, `ExplosaoDetail.tsx` ~`:1911`); o handler de confirmar do **Enviar** (~`:2030`) é todo síncrono, sem `await`. (A mensagem descreve o handler como "do Enviar": é o do Salvar.) A corrida era alcançável: `handleEnviar` tem um caminho rápido síncrono (sem regra de obrigatórios na loja) que abre a janela sem olhar `salvandoRef`; a guarda do commit 2 só perguntava "tem janela aberta?", e a janela aberta era a NOVA do Reenviar. Reproduzida e provada (abaixo).
Correção (`ExplosaoDetail.tsx`):
- `confirmacaoSeqRef`: número da janela, sobe a cada ABRIR e a cada FECHAR (em `setConfirmEnviarOpen`, só em transição). O clique do Salvar guarda `minhaConfirmacao` antes do `await`; depois dele, número diferente (ou tela desmontada) = nada é mandado.
- Travas: `salvandoRef` é solta sempre (só este Salvar a segurava: `handleSalvar` e `handleEnviar` saem cedo com ela ligada, e o `onSettled` só roda se houver mutação); `enviandoRef` só se `donoDasTravasRef === minhaConfirmacao` (o clique de confirmar do Enviar também grava o dono; um envio mais novo não é solto).
- `handleEnviar` volta cedo se `salvandoRef.current` (junto da pré-checagem e do envio no ar).
Teste: "Confirmar o Salvar, Cancelar, abrir o Reenviar com a releitura no ar…" (`grade-comprado-explosao-render.test.ts`): a janela do Reenviar não abre, a releitura volta e nenhuma RPC sai (`salvar_explosao`/`enviar_explosao_pcp` = 0), depois as travas se soltaram e o Reenviar abre.
Provas por mutação (render): as DUAS camadas desligadas (guarda antiga + `handleEnviar` sem `salvandoRef`) = o defeito: CAI. Só a camada do bloqueio do Reenviar desligada: CAI (pela asserção "a janela não abre"). Só a camada do número da janela desligada (guarda antiga): passa, porque o bloqueio do Reenviar já impede a janela; para provar o número da janela SOZINHO rodei uma cópia descartável do teste (já apagada) sem a asserção de que a janela não abre: com o bloqueio desligado e o número da janela ligado: passa (0 gravações); com os dois desligados: 1 gravação (o defeito). As camadas são redundantes de propósito; se um dia outro caminho abrir uma janela, o número da janela sozinho protege.
Teste do Manual (item 1) também fixa o item 3: o `minhaConfirmacao` antes do `await`, a guarda por número, a soltura condicionada ao dono, a subida do número em `setConfirmEnviarOpen` e o `handleEnviar` com `salvandoRef`.

## Testes
`auditoria-mascara` 50, `manual-baixa-salvar-explosao` 44, `grade-comprado-explosao-render` 14, `ui-padroes-antidrift` e os 18 outros que leem a `ExplosaoDetail` ou `auditoria/mascara` (lista por grep em `tests/unit`): 22 arquivos / 547 testes, zero falha. `npx tsc --noEmit | grep TS2304` vazio. `npm run build` ✓ (26 s, código 0).

## Preocupações
1. Estouro da cota: o brief previa ~45 usos; passei disso por causa do item 3 (pedido depois). Tudo commitado e verde.
2. `vivoRef`: tela desmontada durante a releitura não manda mais (antes mandava). Não achei fluxo que dependa disso.
3. A entidade "Grade" tem 2 tabelas e o mapa do site 1. Sem efeito hoje (provado); se `cad_grades` ganhar coluna sensível, o mapa precisa distinguir. O anti-drift só enxerga a última gravação por entidade.
4. Durante as mutações o `ExplosaoDetail.tsx` ficou alterado por segundos na worktree (a 5190 pode ter recarregado); restaurado byte a byte antes de cada commit.
5. Não toquei `docs/regras/explosao-cad-loss.md`: "confirmação num lugar só" continua verdadeira. Se quiser registrar o ramo da grade, a guarda por número da janela e o bloqueio do Reenviar com Salvar no ar, é uma linha na seção "Deploy B".
6. O caminho do Enviar (`enviarCorte`) não foi alterado além de gravar o dono das travas; a pré-checagem lenta do `handleEnviar` já tinha a própria guarda por refs (`saiuDoCaminho`).
