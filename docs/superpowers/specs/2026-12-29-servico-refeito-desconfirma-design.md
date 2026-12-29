# Serviço refeito depois do recebimento confirmado desconfirma a Expedição — desenho curto

Data: 29/dez/2026 · Frente: Deploy F (71º), junto do CQ do PCP (decisão de Claude: deploy em lote, regra do dono "um deploy por frente").

## Intenção (palavras do dono)
- "se o item foi deletado e por isso passou para CQ e direcionamento, está errado, pois ele deveria ter voltado e não avançado"
- P6 = B: "Refazer o serviço depois do recebimento confirmado desfaz a confirmação, e o produto volta a Pendente na Expedição e sai do Direcionamento e do CQ do PCP até alguém confirmar de novo. Se foi refeito, deveria seguir a ordem."
- "se o serviço for refeito, na verdade, tem que ser voltado e não ficar como recebimento confirmado" · "ou seja, tem que desconfirmar, para voltar etapa".

## Situação de hoje (dupla de leitura cega, concordante — ledger `progress.md` 29/dez)
- Salvar de Serviços (`salvar_terceirizados`, `20261103185000_urg_r5_peca_foto_previsao.sql:126/160/227`) faz UPDATE por id, INSERT do bloco novo e DELETE de quem saiu do payload. Remover um bloco e adicionar outro no mesmo Salvar = "excluiu + criou".
- Nada (tela, RPC, gatilho, RLS) olha a Expedição, o Direcionamento ou o Lançado ao excluir/zerar/recriar serviço até a costura. `_cq_liberado` ignora até costura. A única rebaixa existente é Σ(recebida−defeito)=0 do bloco-fonte detalhado (`:233-250`).
- Caminhos de desfazer: `desmarcar_cq` (status pendente, Pós pendente, `grades_reais = grades_planejadas`, `lancamentos.verificado=false`; cascata por gatilho: CQ do PCP → pendente, Lançado → false + #Erro, Direcionamento separado → pendente + #Erro), `voltar_cq_para_servico`, `reverter_corte_tecido`.
- Lista da Expedição (tela) só mostra interno com `enviado_corte && preFinalizado` (todo serviço até costura ativo com `data_entregue`, enviada>0 e recebida>0 ou defeito>0) — `expedicao.cq.index.tsx:60-62,86,104-108`.

## O que fica (regra)
Produto INTERNO cuja Expedição (CQ Pré) está CONFIRMADA e que deixa de ter "pré finalizado" (mesma definição da lista) por qualquer mudança nos serviços até a costura — excluir, recriar, zerar recebida/defeito, tirar `data_entregue`, desativar, trocar a categoria — tem a confirmação do recebimento DESFEITA no mesmo instante, com os mesmos efeitos do "Desmarcar confirmação" de hoje (reaproveitar `_desmarcar_cq_core`; nada de terceiro caminho). Volta a Pendente na Expedição; Direcionamento, CQ do PCP e Lançado voltam pela cascata que já existe. Só avança de novo quando alguém confirmar o recebimento outra vez.
- Vale para TODO escritor de `producao_terceirizados` (Salvar de Serviços, edição rápida das Etapas PL, `_salvar_cq_core`, Oficina desconto/multa, M.O., DELETE direto pela API/RLS): a regra mora no banco (gatilho), não só na tela.
- Não pode quebrar nem disparar à toa nos caminhos legítimos que já desfazem tudo: `voltar_cq_para_servico`, `reverter_corte_tecido`, `excluir_cad`, nem a própria confirmação (`_salvar_cq_core` mexendo no bloco-fonte antes/depois de confirmar).
- Revenda e importado: fora (não dependem de serviço até costura para entrar).
- Auditoria: uma linha com autor e hora, legível ("Desconfirmou o recebimento: serviço até a costura alterado/excluído"), e o produto mostra o #Erro/aviso que o desmarcar já mostra.
- Tela de Serviços e edição rápida das Etapas PL: ANTES de salvar, se o produto tem recebimento confirmado e a mudança vai desfazer o "pré finalizado", perguntar: "O recebimento deste produto já foi confirmado na Expedição. Salvar assim desfaz a confirmação: o produto volta para a Expedição como Pendente e sai do Direcionamento e do CQ do PCP (e, se estava lançado, deixa de estar) até alguém confirmar de novo. Salvar mesmo assim?" Depois de salvar, avisar que foi desconfirmado.
- Aceitação: nenhum estado possível com CQ Pré confirmado de produto interno e "pré finalizado" falso.
- Casos que JÁ existem (ex.: calça Elara na cópia): nada é corrigido sozinho. O Passo 0 do kit conta (só leitura) quantos há em produção; o dono decide.
- Fora do escopo: a lista da Expedição continua com o filtro de hoje (com a regra nova, confirmado sem pré finalizado deixa de existir).

## Abordagens consideradas
- Bloquear a mudança do serviço com o recebimento confirmado — descartada: o dono escolheu B (automático, "tem que desconfirmar").
- Regra só no `salvar_terceirizados` — descartada: há 6 outros escritores e DELETE direto por RLS.
- Mostrar o confirmado na lista mesmo sem pré finalizado — descartada pelo dono ("não ficar como recebimento confirmado").
- **Escolhida:** gatilho no banco que chama o núcleo do desmarcar + aviso antes do Salvar nas 2 telas.

## Para o construtor decidir (com revisão Opus)
Gatilho por linha ou por comando; como reconhecer os caminhos legítimos (ordem das operações, flag de sessão `set_config`, ou checar ausência do CQ); onde fica a função "pré finalizado" no servidor (uma só, espelhando a tela); `_down` na ordem LIFO do kit do 71º.
