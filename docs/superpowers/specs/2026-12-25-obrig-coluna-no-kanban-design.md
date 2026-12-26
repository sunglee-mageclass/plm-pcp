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

## Adendo (dono 25/dez, depois da prévia): os obrigatórios da Integração entram na lista
Pedido: "a ideia é ter os campos da integração como obrigatório; os campos que são obrigatórios em integração devem existir para serem selecionados". Dos 19 obrigatórios da Integração, 15 já estão no catálogo (Dimensões = C×L×A; Metatag = Descrição; Tamanho = Grade; Foto = Foto do Modelo; Nome o card sempre exige). **Escolha do dono (A):** entram os 4 que faltam — **REF/SKU, Preço de custo, Cor base, Cor apelido** — e os campos que a Integração exige ganham um selo "Integração" na lista do super admin.
- Cada condição nova confere o mesmo que a Integração confere para aquele campo, inclusive em produto comprado, com as exceções definidas abaixo (Preço de custo e Cor apelido).
- **REF/SKU** só vale a partir da coluna em que a REF nasce (`ref_exibir_status` da loja): se a coluna escolhida (ou a do botão) vier antes, vale a da REF — senão o card nunca sairia da coluna.
- Cor base / Cor apelido vêm do cadastro da cor do tecido: o card fica parado até o cadastro ser preenchido (o aviso diz onde preencher).
- **Definição de cada uma (sonda 25/dez + resposta do dono E-a3 "B: igual à Integração"):**
  - **REF / SKU** = espelho EXATO do que a Integração confere: REF; SKU de cada cor × tamanho com grade; SKU até a cor; SKU não desatualizado; "Tamanho em"; existe linha cor × tamanho; no comprado, REF igual à do produto. O dono escolheu isso sabendo que, se marcar, cerca de 8 em 10 cards internos já adiantados ficam parados até Regerar + Salvar.
  - **Cor base** = espelho exato (nenhuma variante com grade sem cor; existe linha cor × tamanho).
  - **Preço de custo** = custo PREVISTO > 0 pela mesma conta do previsto que a Integração usa, por origem, sem depender do login. A Integração usa o REAL depois do corte/OC recebida: a diferença fica dita no aviso da tela.
  - **Cor apelido** = toda variante com grade tem apelido. A Integração NÃO confere o apelido: entra na lista SEM o selo "Integração".
  - As 4 são independentes da lista de campos da Integração da loja (`integracao_config`) e nascem desmarcadas. O card é reavaliado ao salvar ou mover (corrigir só o cadastro da cor não destrava sozinho).
