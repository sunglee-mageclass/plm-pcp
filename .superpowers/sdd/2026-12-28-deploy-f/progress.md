# Ledger Deploy F (CQ do PCP) — coordenação Claude (retomada 28/dez 14h33, dono: "pode continuar")

- Rascunho do Antigravity guardado em c7d79a84 (spec+plano+999900/999910 e inversos; 999900 E 999910 aplicadas no `postgres` local).
- Revisão Opus do rascunho: revisao-rascunho.md (d735f411, c0d55170) — RESSALVAS, opção A (aproveitar migrations, corrigir I1–I4), plano a reescrever (I5).
- Ruling: tudo que está no spec conta como aprovado pelo dono (spec:4 registra "resumo final aprovado com sim"): botão Salvar, agrupamentos extras, busca, regras de Acessórios (UN, sem as 5 linhas) — não reperguntar — custo se errado: ajuste de tela na prévia.
- Ruling: Q6 (erro do Dashboard fora do F) JÁ respondida pelo dono no chat ("em deploy F vamos colocar apenas CQ, o erro de dashboard vamos colocar no próximo") — não perguntar.
- Ruling: Q5 filtro de Categoria = categoria_principal_id (é a categoria do produto no resto do sistema) — custo se errado: troca de coluna no filtro.
- Ruling: Q7 Auditoria = regra do dono (toda ação com autor): Confirmou/Reabriu/Salvou CQ do PCP com quem, quando e medidas de→para (corrige I3) — não perguntar.
- Pergunta ao dono 1/2 (painel m-deploy-f-p3-expedicao-desfeita, 15h05): Expedição desfeita com CQ confirmado (A volta a pendente / B fica / C bloqueia). Depois: 2/2 confirmar sem nenhuma medida.
- Ruling: o rascunho aplicado no `postgres` local é desfeito em LIFO (999910_down → 999900_down → _down_drop com app.confirmo_apagar_cq_pcp='sim'; 0 linhas) dentro da Tarefa 1 do plano novo, antes de aplicar a versão corrigida — 5190 serve deploy-e, que não usa esses objetos.
- Plano reescrito (Fable): 946f8369 + 07c5ccc7, 17 tarefas (1–8 banco/Opus; 9–17 tela). T5 (Expedição desfeita, escrita com A) e T6 (confirmar sem medida, parâmetro) aguardam o dono; T8/T16 dependem delas.
- Decisões do planejador a validar na revisão: sem verbo novo na Auditoria (salvou/editou + frase fixa); registro_id = modelo; salvar idêntico não grava; canal de colaboração pelo id do modelo; 999920 nova para a T5.
- Revisão Opus do plano despachada → revisao-plano.md.
- DONO respondeu A (chat, 28/dez ~15h40): Expedição desfeita → CQ do PCP volta sozinho a pendente com as medidas guardadas. T5 fica como está escrita (opção A). Pergunta 2/2 (confirmar sem medida) no painel m-deploy-f-p4-confirmar-sem-medida.
- Revisão Opus do plano: revisao-plano.md (f50bc5f5, a3b99abf) APROVA COM RESSALVAS — I-A (serviço pós-costura acrescentado/reativado fura a T5 → +2 gatilhos em producao_terceirizados), I-B (conferir Expedição DEPOIS da trava, já na T1), I-C (3 telas da Auditoria) + menores.
- Ruling: I-C opção (a) — mantém editou/salvou + frase fixa, corrige agrupar/exportar/detalhe — custo se errado: filtro por ação junta Confirmar em "Editou".
- Ruling: troca de etapa de serviço no cadastro depois da Expedição = exceção documentada (regras + Manual), sem gatilho — ação rara de admin, gatilho mexeria em muitos modelos — custo se errado: um CQ confirmado fica com Expedição não liberada até alguém reabrir.
- Ruling: furo igual no "Lançado" (pré-existente) fica FORA do F; levar ao dono depois da pergunta 2/2.
- Ruling: worktree deploy-e NÃO pode ser apagada até o 71º no ar (volta do 70º depende do pins.txt dela).
- Planejador retomado para aplicar as correções no plano.
