# Setas ao vivo nas telas de trabalho conjunto — desenho curto (Deploy E, parte e)

## Intenção
O dono quer ver ao vivo o que a outra pessoa está fazendo na mesma tela, como já vê no Mural ("se essas setas ao vivo realmente funcionam, aplicar em todas as telas"; "estudar uma forma de não pesar, mas que funcione igualmente").

## Escopo (resposta A do dono, 27/dez 17h37)
Agora, no Deploy E, entram as telas onde duas pessoas mexem no mesmo item ao mesmo tempo:
- o Sheet do Planejamento e do Desenvolvimento (`PlanejamentoDetail`, mais `ModeloDetailPanel` se ainda servir alguma rota);
- Plan. Tecido (`PlanTecidoSheet`);
- Explosão (`ExplosaoDetail`);
- as OCs de Tecido (`OcTecidoForm`), Acabado (`OcPaDialog`) e Importado (`OcImpDialog`).

As outras telas ficam para depois, em lotes, e não seguram o Deploy E.

## Objetivos, não-objetivos e anti-objetivos
- **Objetivo:** a pessoa vê a seta e o nome de quem está no MESMO registro (o mesmo card, a mesma OC, a mesma Explosão). A seta cai no mesmo campo para as duas pessoas, mesmo com janelas de tamanhos diferentes.
- **Não-objetivo:**
  - mostrar a seta de quem está em OUTRO registro da mesma tela;
  - mostrar o texto digitado: o anel colorido por campo e a co-edição já existem e continuam iguais;
  - setas no celular.
- **Anti-objetivo:**
  - pesar a tela ou a cota de mensagens da loja;
  - vazar a seta ou o nome para outra loja;
  - a seta aparecer num lugar errado. Se não der para achar o lugar certo, não desenhar.

## Abordagens consideradas
1. **(escolhida) Âncora por campo.** A seta fica presa ao elemento marcado mais próximo: os campos já têm `data-colab-path` (282 campos) e o anel de presença já os acha por `elementoDoPath`. Viaja "qual campo + onde dentro dele, em fração da largura e da altura". Fora de qualquer campo, a seta só é desenhada se as duas telas estiverem iguais (mesmo tamanho, mesmas seções abertas); senão não é desenhada. Dentro de um campo funciona com janelas diferentes, e reaproveita o que já existe.
2. **Posição em porcentagem da janela.** É mais simples, mas a seta cai no lugar errado quando as janelas, a rolagem ou o layout diferem. Descartada pelo anti-objetivo.
3. **Só reforçar o anel do campo, sem seta.** Já existe e não atende ao pedido. Descartada.

## Como (decisões do coordenador; o dono pode corrigir)
- **Canal:**
  - 1 canal PRIVADO por registro: `colab-cursor:<tela>:<id do registro>`, pela interface da T10, `useCursoresAoVivo({canal})`. O tópico fica `t:<loja>:…` e a policy 999805 já fecha por loja.
  - Nada é gravado no banco, e não há migration nova.
  - O canal é outro, separado do canal do anel e do canal de dados.
- **Peso:**
  - a seta só é enviada com outra pessoa no mesmo registro;
  - no máximo 8 envios por segundo, sempre com a última posição;
  - para quando a aba fica escondida;
  - some depois de 5 s parada;
  - tudo isso vem herdado do hook. A medida do campo só é feita quando há companhia.
- **Celular e toque:** sem seta (sem mouse, não há ponteiro). Usar a mesma regra que o Mural usa para detectar aparelho sem mouse.
- **Peças novas:**
  - âncora genérica de DOM em `src/lib/colab/ancora-dom.ts`, com teste puro da conta;
  - componente `CursoresDoRegistro`, montado UMA vez por tela, ao lado do `ColabPresenceOverlay` e com o mesmo `scopeRef`;
  - `CursoresAoVivo` reaproveitado sem mudança, ou com mudança mínima. A âncora do Mural continua como está.
- **Nome:** vem do banco, como hoje (`useNomesColab`), nunca da rede.
- **Somente leitura:** quem só lê também vê as setas. Quem só lê e mexe o mouse também aparece para os outros, igual ao anel de presença de hoje.

## Fica para quem constrói
- Detalhes da conta da âncora, como rolagem interna e campo escondido (aba fechada).
- Medir com 2 abas o número de mensagens por segundo e o tempo de desenho.
- Testes de render nas 6 telas.

## Restrições
- Banco só na cópia local.
- Canal privado da T10.
- `ui-edicao.md`.
- Manual atualizado, na seção Colaboração.
- O roteiro da prévia ganha um teste com 2 navegadores numa loja descartável, nunca na Ave Rara.
