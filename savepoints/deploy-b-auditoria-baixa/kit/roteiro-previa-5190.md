# Roteiro de verificação na prévia local (`http://localhost:5190`)

A prévia local `http://localhost:5190` está rodando o código consolidado do **64º Deploy (completo)** + **Deploy B (Auditoria Global + Baixa ao Salvar a Explosão)** sobre a cópia local do banco (`127.0.0.1:54422/postgres`), já com a `520000`, as 11 migrations do Deploy B e o preenchimento do passado (`_audit_passado_rodar`) aplicados.

## 1. Itens finais do 64º Deploy
1. **Corvo (balão no desktop):**
   - Abra um produto no Planejamento que exiba o balão do Corvo.
   - Clique diretamente no balão (fora do ícone do Corvo): o balão deve **fechar sem abrir o painel** do Corvo.
   - Clique no ícone do Corvo: o painel abre normalmente.
2. **Grade Programada travada quando o produto está Fechado (Lacrado):**
   - Abra um produto **Fechado (Lacrado)** no Planejamento e vá na seção **Grade** (bloco Planejada / Programada).
   - Confirme que a coluna/linha **Programada** está travada para edição (sem botão/campos editáveis).
   - Reabra o produto e confirme que a Grade Programada volta a ficar editável; feche de novo e confirme que rascunhos não salvos são descartados e a edição trava novamente.

## 2. Deploy B — Auditoria Global (`/admin/auditoria`)
1. **Menu e tela nova:**
   - Acesse **Auditoria** pelo menu lateral.
   - Teste a **lupa única** no cabeçalho (ex.: busque por uma REF de produto, nome ou pessoa).
   - Abra o botão **Filtros**: teste **Pessoa** (incluindo "Sistema" e eventuais pessoas removidas), **Ação** (verbos legíveis), **Área** (ex.: "Explosão", "Planejamento e Desenvolvimento", "Compras"), **Período** (Hoje / 7 dias / 30 dias / De–Até), **Loja** (super admin) e **Mostrar automáticos**.
2. **Agrupamento, detalhes e atalhos:**
   - Expanda uma linha agrupada e confira o de→para legível, a ficha completa em caso de exclusão e os atalhos **"Ver tudo deste produto"** e **"Ver tudo desta pessoa neste dia"**.
3. **Exportar Excel:**
   - Clique em **Exportar Excel** e confirme o download do `.xlsx`.
   - Recarregue a Auditoria e confirme o novo registro com verbo **"Exportou"** (contendo linhas exportadas e filtros usados).
4. **Permissão "Ver Auditoria" e máscara de custo:**
   - Em **Usuários** (como super admin), confira a permissão **"Ver Auditoria"** no modal de permissões do usuário (e confirme que ela **não** aparece no editor de papéis).
   - Opcional: teste com um usuário que tenha **"Ver Auditoria"** sem permissão de custos e confirme que valores de custo/preço aparecem como **"sem permissão para ver valores"** (tanto na tela quanto no Excel e no Histórico do produto).
5. **Manual do sistema:**
   - Abra o **Manual** e verifique a nova página **Auditoria** (e a atualização em **Explosão › Onde fica o registro da mudança** citando a área "Explosão").

## 3. Deploy B — Baixa ao Salvar a Explosão
1. **Produto já enviado para o PCP:**
   - Abra um produto **Enviado** na tela de **Explosão** e clique em **Editar**.
   - Salve **sem mudar** nenhuma quantidade de tecido/aviamento/insumo: deve salvar direto com "Salvo", sem janela.
   - Agora altere uma metragem de tecido ou quantidade de aviamento/insumo e clique em **Salvar**:
     - Deve abrir a janela **"Isto muda a baixa de estoque"** mostrando exatamente o que mudou (`de … para …`) e eventuais avisos de pós-corte (serviço lançado, CQ confirmado ou produto lançado).
     - Clique em **Cancelar** e confirme que nada foi salvo e o valor digitado continua na tela.
     - Clique em **Salvar** novamente e confirme em **"Salvar e mudar a baixa"**: o estoque é refeito sem somar e aparece em **Auditoria › Área "Explosão"** como **"Alterou a baixa de estoque"**.
2. **Aviso "Baixa diferente da metragem":**
   - Na lista da Explosão (se houver produto antigo com divergência na cópia local), verifique o chip **"Baixa diferente da metragem"** e, dentro do card, a faixa por cor com o botão **"Reenviar para PCP"**.
