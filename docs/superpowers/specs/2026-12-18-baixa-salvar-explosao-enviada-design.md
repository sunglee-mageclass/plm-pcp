# Salvar a Explosão depois de enviada refaz a baixa, com confirmação e registro — Desenho (Deploy B)

**Data:** 18/dez/2026 · **Branch:** `deploy-b/auditoria-e-baixa` (base `b24a7a02`) · **Começa depois do 64º no ar.**
**Documento de desenho, não plano de tarefas.** Números medidos na cópia local.

## 1. A decisão do dono (não se reabre)
Salvar a Explosão **depois de enviada** refaz a baixa de tecido sozinha, com **UMA** confirmação "isto muda a baixa de estoque" que vale para tecido, aviamento e insumo, e cada mudança vai para a Auditoria (quem, quando, antes, depois).

## 2. Como é hoje (conferido na fonte)

| # | Fato | Fonte |
|---|---|---|
| 1 | Tecido tem livro próprio (`estoque_tecido_baixas`). A baixa só é feita em Enviar/Reenviar: apaga as linhas do produto e refaz do zero, pelo vínculo com a OC e depois pelo estoque mais antigo | `_baixar_estoque_tecido_corte_core` |
| 2 | "Salvar rascunho" depois de enviado grava a metragem nova e **não refaz a baixa**. Na cópia, 2 dos 20 produtos enviados já estão com a metragem diferente da baixa (384,5 m no total) | `salvar_explosao` com `_enviar = false`; consulta |
| 3 | Aviamento e insumo não têm livro: o estoque lê ao vivo `cad_aviamentos.quantidade_separar` e `cad_etiquetas.quantidade_enviar`. Mudou o número, o estoque muda na hora; o autor fica em `estoque_mov_log`, fora da Auditoria | cores de estoque, `fn_estoque_mov_log` |
| 4 | Quando falta saldo, a baixa grava o que deu e anota a falta (`cad.deficit_corte`); a lista mostra "Faltou estoque". Quando chega tecido, o sistema completa a falta sozinho | idem #1, `_completar_deficit_corte_variante` |
| 5 | O Reenviar já pede confirmação ("dar baixa de estoque?") com o resumo de metros | `ExplosaoDetail.tsx` |
| 6 | O site só chama `salvar_explosao` (2 chamadas, Salvar e Enviar/Reenviar; conferido também em chamadas quebradas em várias linhas). As 3 funções antigas e estreitas (`salvar_explosao_metragem`, `_aviamento_separar`, `_etiqueta_enviar`) continuam liberadas para qualquer usuário logado, sem tela | busca no site, permissões das funções |
| 7 | O Salvar do Sheet do produto também regrava a metragem enviada com o que a tela manda | `_salvar_cad_completo_core` |
| 8 | Peça teste baixa tecido em linhas próprias, sem ligação com o produto enviado | regra da tabela (`origem = peca_teste`, sem `cad_id`) |
| 9 | A Explosão exige os módulos Criação e Entrada e Saída, e a permissão de editar a página | começo de `salvar_explosao` |
| 10 | Uma regra do kanban lê "tem metragem enviada maior que zero"; e a janela de Enviar/Reenviar já não deixa confirmar com total zero | `_avaliar_condicoes_kanban_core`, `ExplosaoDetail.tsx` |

**O que o 64º muda antes (considerado como base):** "a separar / a enviar" nasce vazio; vazio bloqueia o envio e 0 é valor válido (`_explosao_exige_conferencia`); o estoque baixa só o informado; fora da Explosão ninguém mexe nesses números; `salvar_explosao` passa a fotografar antes/depois de aviamento e insumo e grava "Editou Explosão" na Auditoria. O Lacrado trava a **grade planejada**; metragem e quantidades da Explosão não são grade e continuam livres — o lacre não bloqueia nada deste desenho.

## 3. Opções consideradas

**Como refazer a baixa de tecido**
- A. Lançar só a diferença (um ajuste de +/− metros). Livro mais "bonito", mas é uma segunda conta de baixa, com as mesmas regras de vínculo, OC e falta — dois lugares para errar.
- **B. (escolhida) Refazer do zero pela mesma função do Reenviar**, que não é alterada (continua com o md5 de hoje). Uma conta só. Custo: a baixa pode mudar de lote de OC quando o estoque mudou desde o envio (§8).

**Como pedir a confirmação**
- A. Parâmetro novo "confirmo" em `salvar_explosao`: muda a assinatura da função (apagar e recriar).
- **B. (escolhida) Depois de enviada, salvar com mudança de quantidade É um reenvio.** A tela mostra a confirmação e chama com `_enviar = true`, que já significa "confirmo a baixa". Sem mudança de quantidade, chama com `_enviar = false`, como hoje. O banco confere: `_enviar = false` que mudaria a baixa de um produto enviado é **recusado**. Nenhuma assinatura muda.

**Quem decide se mudou**
- A. A tela. Descartada: aba velha ou outra porta gravaria sem perguntar.
- **B. (escolhida) O banco**, comparando o que estava gravado com o que ficou, dentro do mesmo Salvar. A tela só antecipa para mostrar a pergunta.

## 4. O desenho escolhido

### 4.1 Regra única
Num produto **já enviado**, o Salvar é comparado linha a linha:
- **Mudança que mexe no estoque** = metragem enviada de alguma cor de tecido, "a separar" de algum aviamento, "a enviar" de algum insumo (inclusive por tamanho).
- **Não mexeu em nenhuma dessas** (ex.: só mudou a quantidade de folhas, ou não mudou nada): salva como hoje, **sem pergunta, sem refazer, sem registro de baixa.**
- **Mexeu:** a tela abre UMA confirmação; confirmado, o banco grava tudo, refaz a baixa de tecido e grava UM registro na Auditoria.

### 4.2 A confirmação (uma só)
Título: **"Isto muda a baixa de estoque"**. Corpo, em três blocos que só aparecem se tiverem mudança:
- Tecido: cor — de X m para Y m (a baixa será refeita).
- Aviamentos: item · variante — de X para Y.
- Insumos: item · cor — de X para Y.
Mais os avisos do §4.5 quando couberem. Botões: "Cancelar" e "Salvar e mudar a baixa". É a mesma janela do Reenviar de hoje, ampliada; o botão "Reenviar para PCP" continua existindo e usa a mesma janela.

### 4.3 No banco (um Salvar, uma transação)
Ordem dentro de `salvar_explosao` (texto novo por troca exata sobre o texto que o 64º deixar):
1. Permissões e módulos, como hoje.
2. **Trava do corte da loja primeiro**, depois a conferência de versão do produto (ver §5.5).
3. Foto do antes: metragem por cor, aviamento por grupo, insumo por linha — e a baixa e a falta registradas.
4. Grava as 3 listas (como hoje).
5. Compara. Produto enviado + mudança de estoque + `_enviar = false` → recusa `explosao_muda_baixa`, nada fica gravado.
6. Com `_enviar = true`: exige a conferência (64º) e chama a função de baixa, **sempre, como o Reenviar de hoje**. O banco não tem como separar "Salvar confirmado" de "Reenviar" (os dois chegam iguais), e não precisa: refazer com a mesma metragem dá o mesmo total. O botão Reenviar não muda de comportamento.
7. Foto do depois e registro na Auditoria (§4.6).

O primeiro envio (produto ainda não enviado) não muda em nada.

### 4.4 Campo vazio depois de enviado
- **Apagar um número** (número → vazio) num produto enviado é mudança de estoque; vai pelo caminho confirmado, e esse caminho exige conferência: **recusa**, mostrando as linhas — "depois de enviado não dá para deixar em branco; se não vai, digite 0". É a mesma regra do envio (vazio bloqueia, 0 vale).
- **Linha que já estava vazia** (pode nascer num produto enviado quando alguém acrescenta um aviamento pelo Sheet, previsto no 64º): ela baixa 0 até alguém conferir. Salvar **sem** mexer em estoque continua permitido (dá para ajustar folhas); qualquer Salvar que mexa em estoque só passa com ela preenchida. A tela marca a linha como "falta conferir".
- **Metragem:** a tela nunca manda vazio (vazio conserva o número gravado, como hoje). **Tudo zerado** (tecido, aviamento e insumo) continua não passando na janela, como hoje; revenda e produto só com aviamento/insumo têm tecido zero de propósito e seguem passando. A regra fica na tela, sem recusa nova no banco.

### 4.5 Casos pedidos

| Caso | O que acontece |
|---|---|
| **Falta de saldo** ao aumentar a metragem | Igual ao Enviar de hoje: baixa o que tem, anota a falta, mostra "Faltou estoque" e o resultado depois de salvar. Não bloqueia. A confirmação avisa antes quando a tela já sabe que o saldo não cobre |
| **Falta já registrada** | A baixa é refeita do zero, então a falta é recalculada: some se agora há saldo, diminui se a metragem diminuiu, aumenta se aumentou. O que o sistema já tinha completado sozinho entra na conta nova, sem dobrar |
| **Diminuir a metragem** | Devolve tecido ao estoque. Não completa sozinho a falta de OUTROS produtos (mesma regra do Reverter; para isso existe "Reprocessar faltas") |
| **CQ, corte ou serviços já adiantados** | Não bloqueia (a correção depois do corte real é o uso esperado). A confirmação ganha um aviso em destaque: "Este produto já tem serviço lançado / CQ confirmado / está lançado", e o registro guarda essa situação. Decidido pelo dono (§10) |
| **Duas pessoas salvando ao mesmo tempo** | Quem salvar por último com a tela velha recebe "o registro foi salvo por outra pessoa" e nada grava (conferência de versão, agora obrigatória em produto enviado). As baixas da loja já rodam uma de cada vez. Ver §5.5 |
| **Salvar sem mudar quantidade** | Não pergunta, não refaz, não registra baixa |
| **Peça teste** | Não participa: as baixas dela não têm ligação com o produto enviado, e o refazer só apaga as linhas do produto. Continua sem loss (decisão D3) |
| **Quem pode** | Quem hoje pode Enviar/Reenviar: permissão de **editar** a página Explosão. Não crio permissão nova — quem já pode refazer a baixa pelo Reenviar é a mesma pessoa. Admin e super admin como hoje |
| **Loja sem o módulo** | Sem Criação ou sem Entrada e Saída a Explosão não existe e o banco recusa, como hoje. Nada novo |
| **Revenda / comprado** | Mesma regra: passou a "enviado", salvar com mudança pede confirmação |

### 4.6 Auditoria (quem, quando, antes, depois)
Um registro por Salvar confirmado, ligado ao produto (aparece no histórico do produto e na Auditoria global):
- Verbo **"Alterou a baixa de estoque"** (no primeiro envio: "Enviou para PCP"; no Reenviar sem mudança: "Refez a baixa").
- Conteúdo: por cor de tecido — enviada de→para, baixada de→para, falta de→para; por aviamento e por insumo — de→para (vazio aparece como "vazio", 0 como 0); e a situação do produto na hora (serviço / CQ / lançado).
- Autor e hora pelo mecanismo da Auditoria. Esta ação está na lista crítica proposta no desenho irmão (se o registro não puder ser gravado, a baixa não muda) — vale se o dono aprovar a pergunta 2 de lá; senão segue a regra geral (salva e alerta o super admin).
- Substitui, no produto enviado, o "Editou Explosão" do 64º (um registro, não dois). As linhas "criou/excluiu Baixa de Estoque" que o livro gera ao ser refeito ficam agrupadas dentro desta ação na tela nova.
- `estoque_mov_log` continua igual (é dele que o extrato de estoque vive).
- **Dependência:** usa `_audit_acao` e o agrupamento do desenho da Auditoria global. Se este desenho subir antes, grava pelo `_audit_evento_secao` com a entidade "Baixa de estoque (Explosão)" e ganha o verbo quando a Auditoria subir.

## 5. Portas e bordas

### 5.1 As 3 funções estreitas antigas
Passam a **recusar em produto enviado** (`explosao_use_salvar`), por troca exata. Sem isso, continuaria existindo um caminho que muda a baixa sem confirmação nem registro. Em produto não enviado ficam como estão. `baixar_estoque_tecido_corte` (o Reenviar antigo, sem tela) ganha o mesmo registro na Auditoria.

### 5.2 Salvar do Sheet do produto (fato 7)
O 64º já protege aviamento e insumo; **a metragem enviada ainda pode ser regravada por ali**. Neste deploy: o banco ganha um detector único "metragem gravada × baixa + falta registradas" e a lista e a tela da Explosão mostram o aviso **"Baixa diferente da metragem"** com o botão Reenviar. O detector pega qualquer porta (Sheet, correção da grade E1, o passado). Fazer o Sheet preservar a metragem enviada exige redefinir de novo o Salvar do Sheet, a função mais sensível do sistema: fica **fora**, salvo se a Task 0 mostrar que o Sheet altera esse número na prática (+2 h).

### 5.3 O passado
**Padrão adotado.** No Passo 0 do deploy, lista dos produtos enviados em que a metragem não bate com a baixa (2 de 20 na cópia; produção a medir). **Nada é corrigido sozinho** — seria estoque mudando sem ninguém mandar. Eles aparecem com o aviso do §5.2 e uma pessoa resolve com Reenviar, que fica registrado. A lista vai ao dono.

### 5.4 Site antigo com banco novo (banco sobe antes)
- Aba velha, "Salvar rascunho" em produto enviado **com** mudança de quantidade: o banco recusa com texto legível ("recarregue a página") e nada grava. É o único comportamento que muda antes do site.
- Aba velha, Salvar sem mudança, ou Reenviar: funcionam como hoje, e o Reenviar já sai registrado.
- Site novo nunca sobre banco velho (o banco velho salvaria sem refazer).

### 5.5 Ordem das travas
Hoje o Reenviar trava primeiro o produto e depois "o corte da loja"; o Reverter faz o contrário. Duas pessoas, uma reenviando e outra revertendo o mesmo produto, podem se travar uma na outra; o banco derruba uma das duas, sem estrago, mas com erro feio. Como o refazer passa a acontecer com mais frequência, o texto novo de `salvar_explosao` pega **primeiro a trava do corte da loja** (quando o produto está enviado ou vai ser), igualando a ordem do Reverter. Em produto enviado, salvar sem informar a versão da tela é recusado.

### 5.6 Quem mais lê esses números
Metragem enviada: custo real por variante, necessidade e prévia de pedido do Plan. Tecido, condição do kanban. Todos leem o número gravado, que já muda hoje no "Salvar rascunho"; a novidade é só a baixa acompanhar. "A separar/a enviar": estoque de aviamento e insumo, extratos e fichas impressas — sem mudança de conta.

## 6. Banco antes do site, e a volta
1. **Banco:** uma migration (número escolhido na hora, depois das do loss, do lacrado e do corvo) com: troca exata de `salvar_explosao`, das 3 estreitas e de `baixar_estoque_tecido_corte`; detector de divergência; guarda md5 ANTES/DEPOIS de cada uma — **o ANTES é o valor pós-64º, relido na Task 0** (os de hoje, `c64e79a7`, `c113acb7`, `0cbf2716`, `cbe72977`, `599d3e6f`, vão mudar com a migration `420000` do loss, que ainda está no plano, não construída). `_baixar_estoque_tecido_corte_core` (`2a6f0ef2`) e `_reverter_corte_tecido_core` **não mudam**.
2. **Site:** botão "Salvar" no produto enviado, a janela única, o aviso de divergência, mensagens novas, Manual.
3. **Volta:** site antigo primeiro; depois as funções no texto ANTES. Baixas refeitas e registros gravados ficam (são verdade do estoque).

## 7. Manual
Página da Explosão: "depois de enviado, salvar mudança de quantidade muda o estoque e pede confirmação"; o que é o aviso "Baixa diferente da metragem"; vazio × 0 depois de enviado. Página do Estoque: de onde vem cada baixa. Página da Auditoria: o verbo novo. Sai com o site.

## 8. Fica fora
Livro de baixas para aviamento e insumo (continuam lendo ao vivo); reserva de insumo; baixa por diferença; corrigir sozinho o passado; completar a falta de outros produtos ao devolver tecido; o Sheet preservar a metragem enviada (§5.2); loss na peça teste.

## 9. Riscos
- **Troca de lote:** refazer do zero pode tirar o tecido de outra OC que não a do primeiro envio, se o estoque mudou. O total baixado é o certo; o que pode mudar é "de qual OC saiu" (e o custo por OC onde ele é usado). O registro guarda o antes e o depois. Isso já acontece hoje a cada Reenviar; passa a acontecer também quando só um aviamento ou insumo muda depois do envio.
- `salvar_explosao` é redefinida duas vezes seguidas (64º e Deploy B): o gerador para se o texto vivo não for o esperado.
- Recusar as 3 funções estreitas em produto enviado: o site não as chama (conferido); falta olhar testes e scripts na Task 0.
- Produto com serviço pago ou CQ fechado tendo a baixa alterada: permitido por desenho, com aviso e registro (pergunta 1).
- O aviso de divergência vai aparecer em produtos antigos logo no primeiro dia; o Manual e o roteiro do deploy explicam.

## 10. Pergunta ao dono (RESPONDIDA em 18/dez: SIM)

**Decisão do dono, literal:** "sim, com um aviso em destaque e o registro de quem mudou. Assim dá para corrigir um erro descoberto tarde." Vale o que está no §4.5.

A pergunta era:
1. **Produto que já passou do corte (serviço lançado, CQ confirmado ou lançado): pode ter a baixa alterada?** *Recomendo sim,* com o aviso em destaque na confirmação e o registro — é quando se descobre o consumo real. A alternativa é bloquear depois do CQ confirmado e obrigar a voltar o CQ antes.

## 11. O que não conferi
- Produção: tudo é da cópia local (dump de 11/dez). A quantidade de produtos divergentes lá é desconhecida.
- Se o Sheet do produto, na prática, manda a metragem enviada igual à gravada (provável) ou a recalcula.
- `_e1_correcao_card` regrava metragem enviada; li só que ela olha se o produto está cortado, não o que faz em cada caso.
- O texto final de `salvar_explosao` depois do 64º (a `420000` está só no plano).
- Se a tela consegue saber o saldo antes de confirmar em todos os modos de baixa (por OC e automático).
- Não executei nenhuma gravação: todos os comportamentos de "hoje" vêm da leitura do código das funções.

## 12. Estimativa (tempo de construção com revisão)
| Parte | Tempo |
|---|---|
| Task 0: md5 pós-64º, as portas do §5, medida da divergência | 1 h 30 |
| Banco: `salvar_explosao`, 3 estreitas, reenviar antigo, detector, registro | 5 h |
| Testes de banco (cada caso da tabela do §4.5, duas conexões, aba velha) | 3 h |
| Site: botão, janela única, aviso de divergência, mensagens | 3 h 30 |
| Manual + kit de deploy (Passo 0 com a lista) | 1 h 30 |
| **Total** | **~14 h 30** (2 dias de trabalho) |
