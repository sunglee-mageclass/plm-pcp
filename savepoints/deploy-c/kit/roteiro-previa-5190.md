# Roteiro de verificação na prévia local (`http://localhost:5190`)

A prévia local `http://localhost:5190` roda o código consolidado do **Deploy C** (sobre a base do **65º Deploy / Deploy B**) com as 6 migrations (`800000..850000`) aplicadas.

Confira os **5 itens** abaixo em ordem:

---

## 1. Código do fornecedor no SKU (`Fornecedores` + `Formato do SKU`)
1. **Cadastro de Fornecedores (`Cadastro › Fornecedores`):**
   - Abra um fornecedor de tecido/produto existente e preencha o campo **Código para o SKU** (ex.: digite `abc-12` e salve — deve normalizar para `ABC12`, só letras A–Z e números).
2. **Formato do SKU (`Configurações › Formato do SKU`):**
   - Confirme que a parte **Fornecedor** aparece disponível para incluir na ordem do SKU (junto com REF, Cor base, Cor apelido e Tamanho).
   - Inclua **Fornecedor** no formato, confira a prévia e salve (se quiser, teste depois sem salvar ou volte ao formato original da loja).
3. **Seção Códigos do produto (`Criação › Planejamento`):**
   - Abra um produto interno cujo Tecido 1 tenha fornecedor com código preenchido e confira a prévia/geração do SKU usando a sigla do fornecedor.
   - Teste também um produto cujo fornecedor esteja **sem** código para o SKU: o sistema deve avisar claramente qual fornecedor está sem código e não gerar SKU incompleto.

---

## 2. Tonalidade em Cor apelido (`Atributos` + `Exportar` + `Relatórios`)
1. **Cadastro de Cor apelido (`Cadastro › Atributos › Cor apelido`):**
   - Tente criar uma nova **Cor apelido** sem escolher **Tonalidade**: o botão/salvamento deve exigir escolher **Claro**, **Médio** ou **Escuro**.
   - Crie uma nova cor apelido escolhendo uma tonalidade e salve: deve gravar e mostrar o selo/coluna de tonalidade.
   - Abra uma cor apelido **antiga** (ainda sem tonalidade): salve outra alteração mantendo vazia (permitido) ou preencha a tonalidade; depois de preenchida, confirme que não permite voltar para vazio.
2. **Exportar dados (`Exportar dados`):**
   - Em **Produtos**, **Tecidos** e **Aviamentos**, confirme que a coluna **Tonalidade** está disponível no nível de cor/variante e sai como `Claro`, `Médio`, `Escuro` ou vazio.
3. **Relatórios (`Dashboard › Relatórios`):**
   - Confirme que **Tonalidade** aparece como **dimensão** de agrupamento e como **filtro** (incluindo **Sem tonalidade**).

---

## 3. Preço e Custos sem linha "Consumo de tecido"
1. Abra um produto interno em **Criação › Planejamento** (ou **Desenvolvimento**) e role até a seção **Preço e Custos**.
2. Confirme que a linha redundante **"Consumo de tecido"** não aparece mais na tabela de Preço e Custos, mantendo todos os demais custos, margens e preços funcionando normalmente.

---

## 4. Data de lançamento real (`Planejamento`, `Grade`, `Lançamentos`, `Kanban/Corvo`, `Exportar`, `Relatórios`)
1. **Ficha do produto (`Planejamento`):**
   - Confirme que aparecem separadas a **Data de lançamento planejada** e a **Data de lançamento real**.
   - Edite e salve a **Data de lançamento real** sem alterar a planejada (e confirme na **Auditoria** que o nome do campo aparece legível).
2. **Edição em massa e Grade:**
   - Na lista do Planejamento, abra a **Edição em massa** e confirme o campo de **Data de lançamento real**.
   - Na visão de **Grade**, confirme a exibição diferenciada das datas planejada e real no card do produto.
3. **Tela de Lançamentos (`Produção › Lançamentos`):**
   - Ao clicar em **Lançar**, confirme que o sistema pede/grava a **Data de lançamento real** sem sobrescrever a data planejada; ao cancelar lançamento, ambas permanecem intactas.
4. **Kanban Automático / Corvo:**
   - Em **Configurações › Kanban**, confirme a nova condição **"Data de lançamento real preenchida"** (ao lado da planejada) e, se aplicável, a fala correspondente no Corvo.
5. **Exportar dados e Relatórios:**
   - No **Exportar Produtos**, confirme a coluna **Data de lançamento real** (formato `dd/mm/aaaa`).
   - Em **Relatórios**, abra o seletor de base do **Período** e confirme a opção **Data de lançamento real**.

---

## 5. Importar — Reimportar Exportar com comparação (Fase B) e Shooting por cor (Fase C)
1. **Reimportar planilha do Exportar (`Exportar dados` → `Cadastro › Importar`):**
   - Exporte uma pequena amostra de produtos pelo **Exportar dados** (nível Produto ou Cor), altere 1 ou 2 campos permitidos na planilha e suba o arquivo em **Cadastro › Importar**.
   - Confirme que o sistema reconhece automaticamente o formato do Exportar e exibe a **comparação Antes → Depois** destacando só o que mudou antes de confirmar a importação.
2. **Shooting por cor (`Exportar` ↔ `Importar`):**
   - Exporte produtos no **nível Cor** incluindo **Status de shooting** e **Data de shooting**.
   - Altere o status/data de shooting de uma variante na planilha, reimporte em **Cadastro › Importar**, confira a comparação por cor na prévia e aplique; verifique no **Controle de Qualidade / Exportar** que o shooting daquela cor foi atualizado corretamente.

---

## 6. Manual do sistema
- Abra o **Manual** e confirme os textos atualizados para **Fornecedor no SKU**, **Tonalidade**, **Data de lançamento real** e **Importar (reimportação do Exportar + shooting por cor)**.
