# Task 3 — proporção lida no cabeçalho de cada cor

- `detalhe.ts`: `planoPeloMotor` agora chama `distribuirComDetalhes` e devolve `leituras?` (opcional, só com plano). `plano` idêntico ao de `distribuir()`. Assinatura compatível; `escolherFontePlano` intocado; nenhum chamador/teste existente precisou mudar.
- `proporcao-rotulo.ts` (novo, exportado no index): `rotuloVetor`, `rotuloProporcao(recebido, lido)` -> "recebido 9·10·21·22·9·10 → lido 1·1·2·2·1·1" | "lido ..." (sem recebido/tamanho divergente) | null (sem proporção/tudo 0).
- Tela (`variantes.map`): `<p>` discreto sob o `<h3>` da cor (comum a desktop/mobile), só quando `fontePlano === "regras"`; `data-testid="dir-proporcao-lida"`.
- Testes: `direcionamento-proporcao-rotulo.test.ts` (novo) + 2 casos em `direcionamento-detalhe-motor.test.ts` (leituras == motor direto; sem plano => sem leituras).
- Verificação: build ok, tsc limpo (0 TS2304), `npm test -- direcionamento` 379 passed.
- Ressalva: proporção é indexada pelos tamanhos do motor (tela + extras da grade real); se diferir em tamanho do recebido, mostra só "lido". Sem mockup/spec localizado para o formato; usei o do pedido.
