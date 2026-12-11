# NCM só com 8 números + página "Controle de Qualidade" → "Expedição" — desenho curto (11/dez/2026)

## Pedido do dono (literal)
- "Campos: NCM preciso que sejam apenas numerais, nada de caracteres especiais nem pontuações, investigue todos os campos NCM existentes no sistema."
- "todo ncm é 8 digitos?" → (resposta: sim; "00" só p/ item que não é mercadoria) → "tudo bem, deixe a pessoa possa preencher apenas 8 dígitos; sem poder inserir letra, caracteres especiais e pontuações"
- "Aba Controle de Qualidade, mude o nome para Expedição" → "existe o expedição e logística no menu lateral, e logo abaixo está controle de qualidade, porém a aba controle de qualidade dever ser renomeada para expedição"

## Por quê
O NCM vai para o ERP (API da Integração / Gerar JSON / Exportar) e para a nota fiscal, que exige o código completo de 8 números; o ponto é só formatação. Hoje o produto aceita ponto e tecido/aviamento aceitam qualquer coisa → dado sujo chega ao ERP.

## Decisões (do dono)
1. Todo campo de NCM aceita SÓ números, no máximo 8; letra, ponto, traço, espaço e qualquer outro caractere não entram (somem ao digitar, colar e importar).
2. Preenchido = EXATAMENTE 8 números; vazio continua permitido. Com menos de 8 não salva e mostra aviso.
3. A página `producao_cq` (sub-item do grupo "Expedição & Logística") passa a se chamar "Expedição" em toda a navegação; o grupo "Expedição & Logística" fica (repetição "Expedição & Logística › Expedição" aceita).

## Minhas decisões (corrigíveis; ditas ao dono)
- **Limpeza do que já está gravado:** NCM com ponto vira só números (só quando o resultado tem 8 números). Fica como está: produto Integrável/Integrado com o NCM travado na Integração (a trava impede, e o retrato já entregue ao ERP tem aquele valor) e valor que não fecha 8 números (2 na cópia: "111111", "5806200") — relatados no Passo 0; corrigidos à mão quando alguém editar.
- **Valor antigo inválido não trava o resto:** só valida quando o NCM MUDA (servidor e tela). Editar outro campo de um item com NCM antigo inválido continua funcionando.
- **O servidor também garante** (gatilho nas 3 tabelas): tira o que não é número e recusa quando não fecha 8 (`P0001 ncm_invalido`), venha de onde vier (tela velha, importação, Visão Geral, Integração). Texto não vazio que não tem número nenhum é RECUSADO (nunca apaga o NCM existente em silêncio).
- **Exemplo da API em modo teste** passa de "6109.10.00" para "61091000".
- **Rename:** só o NOME da página na navegação (menu lateral, cartão do hub, título, caminhos no topo, atalho da Home, editor de permissões, mensagem de "sem permissão", árvore do Manual, subtítulo do hub) e para TODAS as lojas. Não mudam: textos de ação ("Confirmar Controle de Qualidade", "CQ Pré/Pós", grupo "Controle de Qualidade" dos requisitos do kanban, conteúdo do Manual) e o DADO da Auditoria (`audit_log.entidade = 'Controle de Qualidade'`, filtro em `auditoria.tsx`).

## Onde (da investigação, código do 58º)
- Colunas: `modelos.ncm` (produto interno/acabado/importado), `artigos.ncm` (tecido), `aviamentos.ncm`. Cópias que NÃO mudam: `integracao_linhas.ncm`, `integracao_produtos.retrato`, `audit_log.dados`.
- Escritores no servidor: `salvar_card_planejamento`, `integracao_salvar`, `exportar_salvar_produtos`, `importar_produto_linha`, `importar_tecido_linha`, `importar_aviamento_linha`, `_replicar_cards_plan_tecido_core`; escrita direta da tela em `artigos`/`aviamentos` (cadastros e grades).
- Front: `filtrarNcm` (`planejamento-detail/helpers.ts:179`, hoje dígitos+ponto, máx 10) no Sheet, Grade de Produtos, Integração e Salvar; SEM filtro em cadastro/grade de tecido e aviamento, Exportar › Visão Geral, Importar Dados.

## Abordagens consideradas
- (A, escolhida) Filtro + validação na tela E gatilho no banco que normaliza e valida só quando o NCM muda + limpeza única com backup. Cobre todo caminho, não quebra registro antigo, volta fácil.
- (B) Só na tela: tela velha/importação/API continuariam gravando ponto — não atende "nada de pontuação".
- (C) CHECK no banco: obriga limpar 100% antes (travados e curtos não dá) e quebraria qualquer UPDATE de linha antiga — descartada.

## Fora do escopo
Retratos já integrados; `audit_log`; tabela oficial de NCM/sugestão; o "00" de serviço (nenhuma das 3 tabelas é serviço).
