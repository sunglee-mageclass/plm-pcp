# Auditoria global: quem fez o quê, com o verbo certo — Desenho (Deploy B)

**Data:** 18/dez/2026 · **Branch:** `deploy-b/auditoria-e-baixa` (base `b24a7a02`, o que está em produção) · **Começa depois do 64º no ar.**
**Documento de desenho, não plano de tarefas.** Números medidos na cópia local (dump de produção de 11/dez + testes locais depois disso).

## 1. O pedido

"É sempre ter o log das pessoas, para que assim possamos achar o culpado por gerar erro (…) no global tem que ter histórico de tudo, até de quem salvou, confirmou, aprovou, e ter a lupa, filtro por pessoa, período de data." O histórico próprio do Desenvolvimento (por produto) continua como está.

## 2. Como é hoje (conferido na fonte)

| # | Fato | Fonte |
|---|---|---|
| 1 | `audit_log`: 39.586 linhas, 24 MB (14 de dados + 10 de índices); ~17 mil nos últimos 30 dias; pico de 7.524 linhas num dia, dia normal até ~750 | consultas na cópia |
| 2 | 33 tabelas têm o gatilho `fn_audit` (linha a linha: criar / editar / excluir). O "editar" guarda de→para só dos campos que mudaram | `pg_trigger`, texto de `fn_audit` |
| 3 | 8 funções gravam "seção" (1 linha por Salvar com o de→para da seção): BOM, CAD, grade, mão de obra, insumos do card | `_audit_evento_secao` |
| 4 | O verbo é sempre Criou / Editou / Excluiu. Aprovar, confirmar, enviar, receber, lançar, fechar custo aparecem como "Editou Modelo" ou "Editou CAD" | texto das duas funções |
| 5 | Excluir e criar gravam `dados` vazio: 6.071 de 6.071 exclusões não dizem o que foi apagado | consulta |
| 6 | Sem gatilho nem registro próprio: `colecoes` (confirmar OTB), `ocs_etiqueta`, `ocs_p_acabado`, `ocs_importado`, `produtos_acabados`, `papeis`, `papel_permissoes`, `variantes_tecido`, `ocs_tecido_itens`; no Plan. Tecido só a parte dos cards registra | `pg_trigger` + busca no corpo das funções |
| 7 | Autor = `auth.uid()` + nome em texto. Não há vínculo (FK) com a pessoa: se ela for removida, o nome fica | `pg_constraint` |
| 8 | Se a gravação da auditoria falha, o erro é engolido e ninguém fica sabendo | bloco `EXCEPTION` das duas funções |
| 9 | Tela: 50 por página, filtros de ação, entidade, usuário (só nome), período e loja. Sem busca por produto/OC/texto. Só admin vê | `admin/auditoria.tsx`, política da tabela |
| 10 | Quem mais lê `audit_log`: `historico_modelo` (histórico do produto), os 3 extratos de estoque e `_e1_autor_preencher_rodar` | busca no corpo das funções |

### 2.1 Por que há linhas sem autor (4.812 de 13.490 em dezembro)

| Causa | Linhas | É de produção? | O que é |
|---|---|---|---|
| Migração da Delight em 01/dez | 2.964 (62 %) | sim | carga em massa direto no banco, sem login |
| Testes automáticos na Loja Teste, 15–18/dez | 1.622 (34 %) | **não** (só na cópia; produtos "ITEST-…") | ruído local |
| Usuários, papéis e permissões | ~170 | sim | **furo real** (abaixo) |
| Acertos feitos por deploy (ex.: NCM sem pontos, 11/dez) | ~50 | sim | rotina do sistema |

**O furo real:** criar, editar, desativar e excluir usuário, trocar papel e apagar permissões passam por funções do servidor que usam a chave de serviço (`admin.functions.ts`, `tenant-admin.functions.ts`, cerca de 23 gravações). Com essa chave o banco não sabe quem está logado, então **quem mexeu em usuário e permissão nunca fica registrado** — justamente o que mais importa para achar responsável. No histórico inteiro, a Ave Rara tem 1.060 linhas assim. Também entram aqui as 393 linhas "Editou Usuário" (todas as lojas) que são só o super admin trocando de loja.
Fora isso, o que não tem autor é carga, deploy ou recálculo — nenhum outro caminho de tela ficou sem autor nas amostras.

## 3. Opções consideradas

**Como dar o verbo certo**
- **A. Reescrever cada função de ação** (~25) para gravar uma linha própria. Preciso, mas mexe em funções sensíveis com md5 pinado em cascata, e o passado continua sem verbo.
- **B. Trocar a linha de campos pela linha de ação.** Perde o de→para e quebra `historico_modelo` e os extratos, que dependem das linhas de hoje. Descartada.
- **C. (escolhida) O verbo é deduzido da própria mudança, por uma tabela de regras única, e gravado na mesma linha.** Ex.: `cad.enviado_corte` de não para sim = "Enviou para PCP". Não cria linha a mais, não mexe nas funções de ação e **vale para o passado** (as 39 mil linhas antigas ganham verbo). Só os atos que não mudam campo nenhum ganham chamada explícita (§4.2).

**Como evitar enxurrada**
- A. Apagar/resumir linhas depois: perde prova. Descartada.
- **B. (escolhida) Três regras:** (1) tabela apagada e regravada a cada Salvar nunca ganha gatilho por linha, ganha 1 registro de seção com de→para; (2) toda linha guarda o número do Salvar (transação) e a tela mostra **1 linha por Salvar**, que abre para ver os detalhes; (3) o que é automático fica marcado e escondido por padrão.

## 4. O desenho escolhido

### 4.1 Colunas novas em `audit_log` (só acrescenta; nada some)
- `verbo` (texto curto: aprovou, confirmou, enviou, recebeu, lançou, fechou, reabriu, pagou, cancelou, baixou, salvou, criou, editou, excluiu…).
- O grupo "mesma gravação" não precisa de coluna: sai da hora da linha, que já é igual para tudo o que uma gravação escreveu (o plano trocou o `txid` por isso). `salvar_id` junta as várias chamadas de uma função do servidor.
- `modelo_id` (produto a que a linha pertence, quando houver) e `rotulo` (REF, nome, nº do pedido/OC, em texto) — é o que a lupa procura.
- `origem`: `pessoa` | `sistema`, e `motivo` quando é sistema.
As linhas de campos continuam exatamente como são; por isso `historico_modelo`, os extratos e o histórico do Desenvolvimento não mudam.

### 4.2 O verbo certo sem duplicar
Uma função única de regras, `_audit_verbo(tabela, operação, de→para)`, chamada por `fn_audit` e por `_audit_evento_secao` na hora de gravar. Regras iniciais (colunas conferidas no banco):

| Mudança | Verbo |
|---|---|
| `modelos.enviado_cad` não→sim / sim→não | Enviou à Explosão / Voltou ao Desenvolvimento |
| `cad.enviado_corte` não→sim / sim→não | Enviou para PCP / Reverteu o corte |
| `modelos.lancado` | Lançou / Desfez o lançamento |
| `modelos.custo_fechado_em`, `preco_varejo_fechado_em`, `preco_atacado_fechado_em` | Fechou / Reabriu custo, preço varejo, preço atacado |
| `modelos.lacrado` (64º) | Fechou / Reabriu o lacrado |
| `modelos.status_desenvolvimento`, `status_planejamento`, `status_etapa_pl` | Mudou a etapa (de → para) |
| `modelo_servico_mo.aprovado`, `producao_terceirizados.aprovado` | Aprovou / Reprovou |
| `ocs_*.status` → recebido / cancelado / volta | Recebeu / Cancelou / Desmarcou o recebimento |
| `parcelas.status`, `parcelas_servico.status` → pago | Pagou / Desfez o pagamento |
| `controle_qualidade.confirmado_at`, `confirmado_pos_at` | Confirmou o CQ / Desmarcou |
| `cad.direcionamento_status`, `colecoes.status`, `lancamentos.verificado`, `ordens_saida_tecido.baixado` | Confirmou o Direcionamento / Confirmou o OTB / Verificou / Baixou a OS |

Sem regra que case, fica Criou / Editou / Excluiu. A lista fecha na Task 0 lendo cada RPC de ação **pelo nome** (o levantamento automático não serve para isso, ver §10).

**Atos que não mudam campo** ganham chamada explícita a um auxiliar novo, `_audit_acao(verbo, entidade, registro, resumo)`: **aprovar/reprovar mão de obra** (`aprovar_servico_mo`: a tabela não tem gatilho e hoje o registro sai com o texto do status como nome de campo), **receber um produto da OC** (`receber_item_oc_*`: grava nos itens, e recebimento parcial não muda o status da OC), **gerar rolos no recebimento** (só mexe nos itens), gerar/confirmar JSON da Integração, exportar dados, reprocessar faltas de corte, forçar logout, salvar relatório, alterar a baixa de estoque (desenho irmão) e exportar a própria Auditoria. Cada uma é uma troca exata numa função, com guarda md5.

### 4.3 O que entra e o que fica fora

**Entra por gatilho (tabela-raiz, alterada no lugar):** as 33 de hoje + `colecoes`, `ocs_etiqueta`, `ocs_p_acabado`, `ocs_importado`, `produtos_acabados`, `produtos_importados`, `papeis`, `variantes_tecido`, `variantes_aviamento`, `variantes_etiqueta`, cadastros de atributos que a Task 0 confirmar como raiz (cores, categorias, tipos).

**Entra como seção (1 registro por Salvar, com de→para):** `ocs_tecido_itens` (itens da OC, em `_salvar_oc_tecido_core`), `papel_permissoes` (em `salvar_papel`), Plan. Tecido (1 linha "Salvou o Plan. Tecido <coleção>" com contagem do que mudou e o número da foto em `plan_tecido_snapshots`, que já guarda autor), itens das OCs de aviamento, insumo, acabado e importado. `cad_aviamentos` e `cad_etiquetas` ficam com o registro "Explosão" que o 64º cria; `modelo_servico_mo` já é seção hoje.

**Fica fora, com motivo:**

| O quê | Motivo |
|---|---|
| Tabelas-filhas do card e do Plan. Tecido, linha a linha | são apagadas e regravadas a cada Salvar: virariam centenas de "excluiu/criou" sem sentido; já entram como seção |
| Filas, fotos de segurança, contadores (`*_fila`, `*_snapshot`, `ref_sequencia`, `rolo_counters`) | máquina interna, ninguém "fez" |
| Preferências de tela (`user_ui_prefs`, `relatorios_salvos` de uso pessoal) | não muda dado de negócio |
| Histórico do kanban (`modelo_kanban_historico`) | já é histórico próprio e já aparece no produto; duplicaria |
| `estoque_mov_log`, `integracao_log` | continuam nos seus lugares; a Auditoria ganha só a linha da AÇÃO que os gerou |
| Leitura, abrir tela, imprimir, login e logout | "quem viu" não é pedido e multiplicaria o volume; exportar entra (tira dado do sistema) |
| Comentários da prova | já têm autor e data na própria tela |

### 4.4 Sem enxurrada
- Exemplo real: **Permissões de Usuário** são hoje o pior caso — 2.586 linhas em 30 dias, todas "criou/excluiu" sem conteúdo, porque cada Salvar apaga e regrava tudo. Passa a 1 registro por Salvar: "Alterou permissões de Fulana: +3, −2" com a lista, gravado por `set_user_permissions` (troca exata). **O gatilho por linha fica**, calado só durante essa função: excluir usuário apaga permissões por fora dela e precisa continuar deixando rastro.
- **1 linha por gravação na tela:** as 16.652 linhas de 30 dias são 9.266 gravações (medido: todas as linhas de uma gravação têm a mesma hora, a de início da transação, então o grupo é hora + pessoa e vale também para o passado). A tela mostra a ação ("Enviou para PCP · 14 alterações") e abre os detalhes. O Salvar do Sheet do Planejamento são várias gravações seguidas e aparece como linhas vizinhas; juntá-las num clique só fica fora.
- Linhas de livro regravadas por rotina (ex.: `estoque_tecido_baixas` a cada baixa) ficam dentro do grupo da ação, nunca soltas.
- Recálculos e acertos de deploy: `origem = sistema`, escondidos por padrão, com a chave "mostrar automáticos".

### 4.5 Autor sempre identificado
- **Pessoa:** `user_id` + nome em texto, gravados na hora. Sem FK, então **a remoção da pessoa não apaga nem troca o nome**; a tela mostra "Fulana (removida)". Garantia nova: teste que remove um usuário e confere as linhas.
- **Funções do servidor (o furo):** o cliente de serviço passa a mandar, em cada chamada, um cabeçalho com o id de quem está logado (já validado pelo servidor). `fn_audit` usa esse id **só** quando a chamada vem com a chave de serviço — usuário comum não consegue forjar. Prova na Task 0; se o cabeçalho não chegar ao banco na cópia, o plano B é mover as ~23 gravações para funções do banco que recebem o autor (+3 h).
- **Sem pessoa:** nunca mais vazio. Grava "Sistema (motivo)": `migração de dados`, `deploy <nome>`, `recálculo de custo`, `kanban automático`, `completou falta de estoque`, `servidor`. Carga e migration declaram o motivo numa linha no começo; sem declaração fica "Sistema (manutenção)".
- **Passado:** as linhas antigas sem autor ganham o motivo pelo que dá para provar (dia e loja da migração Delight, lotes de deploy no mesmo segundo); o resto fica "Sistema (não identificado)". Nunca se inventa pessoa.
- Troca de loja do super admin vira "Entrou na loja X", com autor.

### 4.6 Exclusão mostra o que foi apagado
No excluir de tabela-raiz, `dados` passa a guardar a ficha apagada (campos de texto, número e data; sem blocos grandes), **no mesmo formato de→para que a tela atual já sabe abrir** (de = valor, para = vazio) — o banco sobe antes do site e a tela antiga não pode quebrar. A tela mostra "Excluiu OC de Tecido 123" + a ficha. Ações em que uma exclusão apaga filhos (ex.: reverter o corte) aparecem como 1 ação com os filhos dentro. Exclusões antigas continuam só com o rótulo: o dado não existe mais.

### 4.7 Tela (lupa e filtros)
- **Lupa única:** REF, nome ou SKU do produto, nº de OC/pedido/OS, ou texto livre. Procura em `rotulo` + descrição e, se achar um produto, traz tudo dele (card, CAD, Explosão, PCP, CQ) pelo `modelo_id`.
- **Filtros:** pessoa (lista de quem já agiu, inclusive removidos, e "Sistema"), período (hoje, 7 dias, 30 dias, datas), ação (verbos), área (Planejamento/Desenvolvimento, Explosão, PCP e Serviços, CQ/Expedição, Estoque, Compras, Financeiro, Cadastros, Usuários e permissões, Configurações, Integração, Sistema) e loja (super admin).
- Abrir a linha: de→para legível, ficha do excluído, e "ver tudo deste produto / desta pessoa neste dia".
- A leitura sai da tabela direta e vai para uma função do banco (`auditoria_listar`), paginada por data, sem contar o total a cada página (a contagem exata é o que mais pesa quando a tabela cresce).
- **Exportar: vale.** Excel do que está filtrado, até 5.000 linhas por vez; o próprio exportar fica registrado.

### 4.8 Crescimento, índices e peso no Salvar
- Ritmo: ~200 mil linhas/ano hoje; com a cobertura nova e as fichas de exclusão, estimativa de 250–300 mil linhas e **150–200 MB por ano** (o banco inteiro tem 132 MB hoje). **Padrão adotado:** guardar tudo, sem apagar; quando passar de 2 anos, o mais velho vai para um arquivo que continua consultável. Se o dono preferir outro prazo, é um número a trocar.
- Índices novos (3): loja + pessoa + data; loja + produto + data; busca por texto em `rotulo`/descrição (extensão `pg_trgm`, disponível no servidor e ainda não instalada). O índice solto de `user_id` sai. Cada índice custa um pouco em cada gravação; por isso só 3.
- Peso no Salvar: o gatilho já existe; a regra do verbo é uma comparação a mais por linha. Meta medida na construção: Salvar do card e do Plan. Tecido no máximo 5 % mais lentos; se passar, a regra sai do gatilho e vira cálculo na leitura.
- O preenchimento das linhas antigas roda em lotes pequenos, fora do horário, sem travar a tabela.

### 4.9 Quem pode ver
Continua: super admin vê tudo; admin da loja vê a sua. Linhas sem loja só o super admin. **Decidido pelo dono (18/dez):** além deles, vê quem o super admin escolher, pela permissão nova "Ver Auditoria", que só o super admin dá (papel não carrega). Quem a recebe vê só a própria loja, nunca linhas sem loja, e não vê valores de custo e preço se não puder vê-los nas telas (§9). O histórico por produto continua para quem vê o produto.

### 4.10 Falha de auditoria: não fica mais em silêncio
- Opção A (hoje): engole. Opção B: qualquer falha derruba o Salvar — um defeito na auditoria pararia a fábrica.
- **Escolhida:** a falha continua sem derrubar o Salvar comum, mas passa a ser anotada numa tabela de falhas (tabela, operação, erro, pessoa, hora) e aparece como alerta para o super admin. Para uma lista curta de ações críticas a regra inverte: **sem registro, a ação não acontece** (§9, decidido pelo dono).

## 5. Banco antes do site, e a volta
1. Banco, 1º tempo: colunas novas (nulas), tabela de falhas, `_audit_verbo`, `_audit_acao`, troca exata de `fn_audit` e `_audit_evento_secao` (guarda md5 ANTES/DEPOIS), gatilhos nas tabelas-raiz novas (horário calmo, trava de milissegundos), seções novas. O site antigo segue igual: só passa a haver mais informação gravada.
2. Banco, 2º tempo: preencher o passado em lotes; índices criados sem travar.
3. Site: cliente de serviço com o autor, tela nova, Manual.
Volta em ordem inversa: site antigo → gatilhos novos desligados → funções no texto ANTES. Colunas e linhas novas ficam (não atrapalham o site antigo). Todo md5 é relido na Task 0 **depois do 64º** — o loss e o lacrado mexem em funções vizinhas; números de migration também só se escolhem lá.

## 6. Manual
Página "Auditoria" reescrita (o que é registrado, o que é "Sistema", como usar a lupa e os filtros, o que significa cada verbo) e uma linha em cada tela de ação dizendo que fica registrada. Sai junto com o site.

## 7. Fica fora deste deploy
Desfazer uma ação a partir da Auditoria; alertas por e-mail; registro de leitura/login; juntar `integracao_log` e `estoque_mov_log` na mesma tela (só a ação entra); reescrever o histórico do Desenvolvimento.

## 8. Riscos
- `fn_audit` roda em 33+ tabelas: um erro nela afeta todo Salvar. Mitigação: troca exata, teste por tabela, falha anotada e nunca propagada (fora da lista crítica).
- Regras de verbo erradas rotulam mal o passado: o preenchimento é reversível (a coluna pode ser recalculada), e as linhas de campos não são tocadas.
- O cabeçalho do autor depende de comportamento do servidor que ainda não provei (§10).
- O registro das permissões muda de formato dali para frente; o passado fica como está.
- Cascata de md5 com o 64º (loss, lacrado, corvo): resolver pelo auxiliar de "sucessor", nunca à mão.

## 9. Perguntas ao dono (2, as duas respondidas)
1. **Quem pode ver a Auditoria?** **RESPONDIDA em 18/dez:** "os administradores, como hoje, e mais quem você escolher, por uma permissão nova, 'Ver Auditoria', que só você dá. Assim, um gestor pode consultar quem mudou algo sem virar administrador." Vale o §4.9.
2. **Se o registro falhar numa ação crítica, a ação deve ser barrada?** **RESPONDIDA em 18/dez: SIM, só nas críticas; as outras seguem, com alerta para o super admin.** Lista: baixa de estoque, pagar parcela, fechar/reabrir custo, preço e lacrado, e mexer em usuário/permissão. No resto, o trabalho continua e o super admin recebe o alerta.

## 10. O que o levantamento errou e o que não conferi
- **Errado:** "não existe RPC de fechar no site" — existem `fechar_custo`, `fechar_preco` e as de reabrir, chamadas por nome em variável (`FechamentoBarra.tsx`); a lista de 230 RPCs não vê as 16 chamadas desse tipo. A coluna "tabelas" da tabela de RPCs tem palavras soltas ("de", "set", "em") e não serve de base. "Produto Acabado 3/3 sem autor, mas com nome" não bate: em dezembro nenhuma linha sem id tem nome.
- **Confirmado na fonte:** 33 gatilhos; exclusões sem conteúdo; `otb_confirmar`, `gerar_rolos_recebimento`, `salvar_papel`, `_salvar_plan_tecido_core`, `fechar_custo/preco`, `lancar_modelo`, `confirmar_direcionamento` sem registro próprio; `aprovar_servico_mo` com seção.
- **Não conferi:** se o cabeçalho do autor chega ao banco (Task 0); o texto exato de cada uma das ~25 RPCs de ação; quais cadastros de atributos são "raiz"; o peso real no Salvar; produção (tudo é da cópia de 11/dez — as proporções de "sem autor" lá não têm a Loja Teste).

## 11. Estimativa (tempo de construção com revisão)
| Parte | Tempo |
|---|---|
| Task 0: md5 pós-64º, lista final de verbos e de tabelas-raiz, prova do cabeçalho | 2 h |
| Banco: colunas, falhas, verbo, ação, troca das 2 funções, gatilhos e seções novas | 9 h |
| Preencher o passado + índices | 3 h |
| Autor nas funções do servidor | 2 h |
| Tela nova (lupa, filtros, grupos, exportar) | 6 h |
| Testes (por tabela, remoção de usuário, falha, peso no Salvar) | 4 h |
| Manual + kit de deploy em 3 tempos | 2 h |
| **Total** | **~28 h** (3 a 4 dias de trabalho) |
