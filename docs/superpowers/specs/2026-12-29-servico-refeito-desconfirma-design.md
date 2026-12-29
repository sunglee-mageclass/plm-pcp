# Recebimento confirmado trava as etapas anteriores (era: "serviço refeito desconfirma a Expedição") — desenho curto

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

- Correção da sondagem (29/dez, banco local): o papel `authenticated` só tem SELECT em `producao_terceirizados`, `cad`, `cad_*` e `controle_qualidade`; não existe escrita direta pela API nessas tabelas, só pelas RPCs. Em `producao_oficina` existe (INSERT/UPDATE direto).

## O que fica (regra) — REVISTA em 29/dez (manhã): BLOQUEAR (decisão do dono, vale sobre o desenho anterior)
Frase do dono: **"se foi confirmado, as etapas anteriores ficam proibidos de mudança a não ser que desconfirme"**. Não é mais "desconfirmar sozinho": enquanto o recebimento (CQ Pré da Expedição) de um produto INTERNO estiver CONFIRMADO, as etapas anteriores ficam TRAVADAS. Para mudar, alguém desconfirma antes na Expedição ("Desmarcar confirmação" ou "Voltar uma etapa", que já existem e já fazem a cascata de CQ do PCP, Direcionamento e Lançado).
- **Travado:** (a) serviço ATÉ A COSTURA ativo: excluir, adicionar, desativar/reativar, trocar a categoria, mudar de produto, e mudar quantidade enviada/recebida/defeito, as 3 datas (enviado, prevista, entregue), "detalhado" e a grade por tamanho; (b) a Explosão do produto: Salvar, Enviar/Reenviar para PCP, refazer a baixa do corte e "Voltar uma etapa" (reverter o corte) em Serviços.
- **Livre (não trava):** serviço PÓS-costura (vem depois); o financeiro do serviço (preço, desconto, multa, parcelas, aprovação, notas fiscais, fornecedor/colaborador/representante, interno), observação, peça de foto e peça teste, o vínculo com a linha de M.O.; o desconto/multa da Oficina lançado da própria Expedição; a aprovação de M.O. que preenche o preço; o card do Planejamento (tem a trava própria do Fechar/Lacrado); "Reprocessar faltas" do corte.
- **Mora no BANCO** (todo escritor, inclusive escrita direta): recusa com erro ASCII `exp_recebimento_confirmado:`, que a tela traduz para **"O recebimento deste produto já foi confirmado na Expedição. Para mudar, desmarque antes a confirmação na Expedição."**
- **Não podem ser barrados:** "Desmarcar confirmação", "Voltar uma etapa" da Expedição, Salvar/Confirmar da própria Expedição (inclusive editar um recebimento já confirmado), excluir CAD em rascunho, reset/exclusão de loja. O "Voltar uma etapa" de Serviços (reverter o corte) passa a exigir desmarcar antes.
- Revenda e importado: fora (não dependem de serviço até costura para entrar).
- **Tela:** Serviços, edição rápida das Etapas PL e Explosão mostram a etapa travada ANTES de a pessoa tentar (aviso com o mesmo texto + campos e botões desligados) e um atalho para a ficha do produto na Expedição. Quem só lê continua lendo.
- **Auditoria:** a recusa não grava nada. O "Desmarcar confirmação" que libera a mudança já fica na Auditoria com autor e hora.
- **Aceitação:** com a Expedição Pré confirmada, nenhum escritor muda o que está travado; desmarcando, tudo volta a ser editável; os caminhos legítimos seguem verdes.
- **Casos que JÁ existem** (confirmado e pré não finalizado, ex.: calça Elara na cópia): nada muda sozinho. O Passo 0 do kit conta (só leitura) quantos há em produção; o dono decide. Depois da trava eles só se resolvem desmarcando na Expedição (pelo atalho das telas para a ficha; o plano confere no navegador que a ficha abre com o produto fora da lista e, se não abrir, a decisão volta ao dono).
- **Regra antiga que deixa de valer para produto interno:** "editar recebida/defeito no PCP com a Expedição confirmada move a Grade Real, e zerar devolve a Expedição a pendente" (P-192 A / R13) e "Salvar a Explosão enviada com a Expedição confirmada" (Deploy B). Agora os dois pedem desmarcar antes.

## Abordagens consideradas
- Desconfirmar sozinho quando o serviço muda (gatilho chamando o núcleo do desmarcar) — era a escolhida até a manhã de 29/dez; **descartada pelo dono**: "se foi confirmado, as etapas anteriores ficam proibidos de mudança a não ser que desconfirme".
- Regra só no `salvar_terceirizados` — descartada: há 6 outros escritores.
- Mostrar o confirmado na lista mesmo sem pré finalizado — descartada pelo dono ("não ficar como recebimento confirmado").
- Travar também o Salvar do card do Planejamento (`_salvar_cad_completo_core`) — descartada: barraria todo Salvar do card de produto já recebido (data de lançamento, preço, fotos), e o card já tem a trava do Fechar/Lacrado.
- **Escolhida: BLOQUEAR no banco** (gatilho em `producao_terceirizados` + recusa nas entradas da Explosão) **+ etapa travada visível nas 3 telas.**

## Decidido na sondagem do banco (29/dez; detalhe no plano `docs/superpowers/plans/2026-12-29-servico-refeito-desconfirma.md`)
Gatilho por LINHA comparando valor antigo × novo numa lista fixa de colunas; a Expedição passa por uma marca de sessão ligada só pelo `salvar_cq`; a Explosão é barrada pelo auxiliar que as 5 RPCs dela já chamam; `_down` em FREIO, entrando na volta LIFO do kit do 71º logo depois do site.
