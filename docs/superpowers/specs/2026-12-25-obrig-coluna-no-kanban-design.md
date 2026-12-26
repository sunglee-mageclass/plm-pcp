# Campos obrigatórios — ajuste pedido na prévia (25/dez): "marcar = obrigatório" + botão na coluna do kanban

Complementa `2026-12-24-campos-obrigatorios-design.md` (Deploy E, item a). Pedido do dono ao conferir a prévia 5190.

## Por quê
A tela do super admin ("Campos que a loja pode exigir", "liberados", "tirar um campo daqui desliga a exigência") confunde: o dono quer MARCAR os campos obrigatórios. E quer escolher, na própria lista de colunas do kanban, a partir de onde eles passam a valer.

## Abordagens (o dono escolheu B)
- A: um ponto de partida só para todos os campos; some a coluna por campo.
- **B (escolhida): botão na coluna do kanban como ponto de partida padrão + cada campo ainda pode ter uma coluna própria.**

## Desenho
1. **Super admin (nível 1):** título "Campos obrigatórios da loja"; texto "Marque os campos que esta loja vai exigir. Onde passam a valer: Config da Loja, nas colunas do kanban."; contador "N de 39 marcados". Marcar = obrigatório. Mesma tabela e RPC de hoje (`tenant_config_obrig_permitidos`, `obrig_definir_permitidos`).
2. **Config da Loja, colunas do kanban (nível 2):** em "Status do Kanban" (cards fabricados) e em "Fluxo de Revenda" (comprados), cada coluna ganha um liga/desliga "Exigir campos obrigatórios a partir daqui". Só UMA coluna por kanban fica ligada (ligar outra desliga a anterior); as colunas seguintes mostram que estão incluídas. Reprovado e colunas fora do fluxo não oferecem o botão.
3. **Coluna própria por campo (opcional):** no bloco "Campos obrigatórios" da Config da Loja, cada campo marcado mostra "Seguir o kanban (a partir de <coluna>)" por padrão, ou uma coluna própria. *Minha decisão:* sai a opção "Não exigir" — campo marcado pelo super admin é obrigatório; se nenhuma coluna tiver o botão ligado e o campo não tiver coluna própria, ele ainda não vale, e o bloco avisa "Nenhuma coluna exige ainda".
4. **Banco:** guardar o ponto de partida padrão de cada kanban (próprio e comprado) na config da loja e fazer a conta das colunas efetivas usar "coluna própria, senão o padrão". Uma migration nova (com `_down`), seguindo as regras de sempre (md5, Auditoria, só a cópia local).
5. **O resto não muda:** a régua, o D8/D9, o corvo, as travas, o envio, o freio (desmarcar tudo na lista do super admin continua soltando a loja).

## Fica para quem constrói
Nome exato da chave nova no banco, onde a tela mostra "incluída", textos de ajuda, testes e Manual.
