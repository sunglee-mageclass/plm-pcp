# Roteiro de verificação na prévia local (`http://localhost:5190`)

A prévia local `http://localhost:5190` roda o código consolidado do **Deploy D** (sobre a base do **66º Deploy / Deploy C**) com as 4 migrations (`900000..930000`) aplicadas.

Confira os **6 itens** abaixo na ordem que preferir:

---

## 0. Códigos SKU automáticos de 2 caracteres + alerta de código repetido
1. **Fornecedores (`Cadastro › Fornecedores`):**
   - Crie um fornecedor novo deixando o **Código para o SKU** em branco e salve: deve receber automaticamente o próximo código livre na sequência `00..99 → A0..Z9 → AA..ZZ → 0A..9Z`.
   - Tente cadastrar/editar outro fornecedor usando o **mesmo código** de um fornecedor existente: deve bloquear o salvamento mostrando qual fornecedor já usa aquele código.
   - Tente digitar mais de 2 caracteres: o campo limita em 2 caracteres.
   - Confirme que **não existe** botão de reorganizar/regerar códigos.
2. **Cor apelido (`Cadastro › Atributos › Cor apelido`):**
   - Crie uma cor apelido nova (com tonalidade) deixando o código em branco: deve gerar automaticamente o próximo código livre de 2 caracteres.
   - Tente repetir um código já usado por outra cor apelido: deve bloquear informando qual cor apelido já usa o código.
   - Abra uma cor apelido antiga com **3 caracteres** (ex.: da Ave Rara) e edite outro campo mantendo o código antigo: deve salvar normalmente sem travar.
3. **Cor base (`Cadastro › Atributos › Cor base`):**
   - Continua **manual** (não gera automático), mas ao tentar salvar um código já usado por outra cor base da loja, deve bloquear informando qual cor base já usa o código.

---

## 1. Exportar Tecido "Base plana" + filtro por Entrada
1. Abra **Exportar dados › Tecidos**.
2. Escolha o nível **Base plana**:
   - Confirme que aparece o filtro **Entrada** (e que ele **não** aparece nos níveis 1 ou 2).
   - Confirme que colunas de estoque físico não aparecem na Base plana e que as colunas de pedido (`Recebido`, `A receber`, `Cancelado`, `CQ`, etc.) estão disponíveis.
   - Exporte em Excel/CSV: confirme que sai **1 linha por variante × OC**, sem linha pai/subtotal/total, com o cadastro do tecido repetido em todas as linhas.
   - Teste filtrar por uma **Entrada** específica e verifique que só saem os pedidos daquela entrada.

---

## 2. Nome padronizado dos arquivos exportados (`<tipo>-AAAAMMDD-HHMM.<ext>`)
1. Exporte arquivos em 2 ou 3 telas diferentes (por exemplo: **Exportar dados**, **Dashboard › Leadtime (SLA)**, **Auditoria** ou **Relatórios**).
2. Confirme que todos os arquivos baixados seguem o padrão `<tipo>-AAAAMMDD-HHMM.<ext>` (com data e hora no fuso da loja).

---

## 3. Requisitos dos comprados (PA/PI) com todos os campos do Sheet
1. Abra **Configurações › Kanban** e clique para editar os requisitos de uma etapa.
2. Confirme que todos os campos do Sheet agora podem ser ligados/desligados (61 condições ao todo).
3. Confira os 7 campos exclusivos de produção interna (que não existem em PA/PI): devem aparecer marcados como **"não se aplica"** para comprados na tela.
4. Na prática, abra um produto **Comprado (PA/PI)** e confirme que ele não fica travado por requisitos internos marcados como "não se aplica", enquanto requisitos aplicáveis (como custo/preço/fornecedor/datas) continuam sendo cobrados normalmente.

---

## 4. Tempo em cada etapa + Movimentações no Exportar Produtos
1. Abra **Exportar dados › Produtos**.
2. No nível **Produto (1)**, confirme as novas colunas **Tempo total nas etapas (dias)** e **Qtd. movimentações**.
3. Escolha o novo nível **Movimentações**:
   - Exporte em Excel/CSV e confirme **1 linha por passagem** do card pela etapa, com: Produto, REF, Etapa, Entrou em, Saiu em, Dias na etapa (em dias corridos), Quem moveu, Tipo (manual/automático) e se a etapa ainda está aberta (contando até o momento da exportação).

---

## 5. SLA por etapa × produto no Dashboard › Leadtime + Exportar Excel
1. Abra **Dashboard › Leadtime**.
2. Role até a nova seção de **SLA por etapa × produto**:
   - Confirme a tabela de **produto × etapa** mostrando os **dias corridos** (com destaque visual quando passou do SLA ideal configurado em Config da Loja › Leadtime / Subcategoria 1, sem coluna "Gargalo" por produto).
   - Confirme o **resumo / média por etapa** destacando as etapas com maior atraso médio (média real × SLA ideal × desvio médio × % no prazo).
   - Clique em **Exportar Excel**: deve baixar `leadtime-sla-AAAAMMDD-HHMM.xlsx` com **2 abas** (`SLA por produto` e `Resumo por etapa`).

---

## 6. Manual do sistema
- Abra o **Manual** e confirme os textos atualizados para códigos automáticos de 2 caracteres, Base plana de tecidos, nomes de arquivos exportados, requisitos de comprados (PA/PI), Movimentações no Exportar Produtos e tabela/Excel de SLA no Leadtime.
