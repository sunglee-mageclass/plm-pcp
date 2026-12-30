# Tabela de medidas do CQ no Sheet do Planejamento — desenho curto

**Pedido do dono (30/dez 08h):** "ao CQ ser preenchido, abrirá um novo bloco na seção 1 em sheet de planejamento abaixo de peso, comprimento, largura, altura; mostrando a tabela de medidas".
**Decisão do dono (30/dez, pergunta `m-cq-medidas-sheet-quando`):** A — o bloco aparece assim que há uma medida salva, marcado "pendente", e troca para "confirmado por (nome) em (data)" quando alguém confirmar.

## Por quê
Quem está no Planejamento vê as medidas reais da peça sem ir ao PCP, e sabe se elas ainda podem mudar.

## O que entra
- Bloco novo no FIM da seção 1 do Sheet do Planejamento (`InfoGeraisSecao.tsx`), logo abaixo da linha Peso / Comprimento / Largura / Altura.
- Título "Medidas do CQ do PCP" e a marca de estado: "Pendente" ou "Confirmado por (nome) em (data)" (lidos de `producao_cq_pcp.status`, `confirmado_por_nome`, `confirmado_em`).
- Tabela igual à do CQ do PCP: uma linha por medida (as 5 padrão + as manuais, na ordem gravada em `linhas`), uma coluna por tamanho que aparece nas medidas, na ordem da grade da loja (tamanho fora da grade vai ao fim, como na ficha do PCP). Célula sem medida = "—". Número com vírgula decimal (2 casas, "cm").
- Só leitura. Quem mede e corrige continua no CQ do PCP (nada aqui grava).
- Aparece só quando: existe o registro do CQ do PCP do produto E há pelo menos uma medida (cm) em alguma linha. Sem medida = o bloco não aparece.
- Aparece só para quem pode ver o CQ do PCP (a regra de acesso do banco já filtra: sem permissão, nada chega e o bloco não aparece). Erro de carga NÃO vira "sem bloco": mostra "Não consegui carregar as medidas do CQ" com Tentar de novo.
- Atualiza ao vivo quando alguém salva/confirma/reabre o CQ (a tabela já está no realtime; acrescentar a chave nova no mapa de invalidação).
- Celular: a tabela rola de lado dentro do bloco, sem estourar a tela.
- Manual: uma frase na parte do Sheet do Planejamento.
- **Quem editou as medidas (dono, 30/dez: "saber quem editou a tal tela de medidas"):** JÁ EXISTE, no ar desde o 71º — o Histórico do produto (aberto pelo Sheet) lista cada Salvou/Confirmou/Reabriu CQ do PCP com autor, hora e as medidas de → para por linha e tamanho, com filtro Seção = "CQ do PCP" (`HistoricoProdutoSheet.tsx`, commit 313fe012). Nada novo a construir; a marca do bloco mostra quem confirmou.

## O que NÃO entra (fora do pedido)
- Não aparece no Desenvolvimento, no Dialog de card novo, no Exportar, na Ficha Técnica nem na Integração.
- Não muda banco, RPC nem permissão.

## Decisões minhas (o dono pode corrigir)
1. Só no Sheet do Planejamento, porque Peso/Comprimento/Largura/Altura também são só do Planejamento.
2. Consulta própria e leve (`producao_cq_pcp` do modelo, colunas status/linhas/confirmado_*), sem mexer na consulta grande do card.
3. Entra no pacote pós-F (ainda em construção, sem deploy marcado), por ser só tela.

## Abordagens consideradas
- **Ler direto a tabela pelo acesso já existente (escolhida):** só tela, sem banco; a regra de acesso já esconde de quem não pode ver.
- RPC nova para o Sheet: daria a mesma coisa com mais risco e um item a mais no kit — descartada.
- Mostrar dentro do bloco de Peso/medidas (mesma grade): misturaria campo editável com dado só de leitura de outra tela — descartada.

## Para quem constrói
Ler `docs/regras/planejamento-sheet.md`, `docs/regras/ui-edicao.md`, `docs/regras/colaboracao-e-carga.md` e `docs/regras/cq-e-direcionamento.md` (CQ do PCP). Reaproveitar a ordem de tamanhos e a formatação da ficha do PCP (`src/components/pcp/cq-pcp-detail/`) sem importar componentes de edição.
