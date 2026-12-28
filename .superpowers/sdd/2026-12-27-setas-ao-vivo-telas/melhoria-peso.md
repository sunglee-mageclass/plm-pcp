# Melhorar medindo — peso das setas no Plan. Tecido (Deploy E parte e)

## Linha de base (congelada; medida-report.md, commit b3e8a9d3)
- Medida: tempo de script por segundo (CDP ScriptDuration), delta com setas − base, mediana de 3 repeticoes alternadas. Menor = melhor. Tambem ms/quadro e tarefas > 50 ms.
- Entradas (congeladas): loja do palco "Loja Debugger 20261227-2101", "Coleção Medida Setas", subcolecao "Sub M3" (DOM do scope 26.076 nos, 1.108 [data-colab-path]); colecao "(estacionamento)" para a base. Servidor 5199 com a worktree deploy-e (modo dev), Chromium headless, 3 usuarios do palco.
- Comandos: `medida-semente.sh` (idempotente), `servidor.sh subir <deploy-e>` / `descer`, `node medida-setas.mjs --campos`, `node medida-resumo.mjs`.
- Base de hoje: 9c (meu ponteiro sobre campos, com companhia) +92 ms/s (16,3 → 108,7); 6c (eu rolando + 2 setas passando por campos) +228 ms/s, 3,96 ms/quadro, 0 longas; 8 (rajada recebida, 1a rodada, contêiner) +82 ms/s (~5,2 ms/msg derivado). 8c (rajada recebida com B e C sobre CAMPOS): NAO medida ainda → medir na rodada de perfil.
- Gatilho que disparou: 9 ("ponteiro sobre a grade" com companhia visivelmente acima de sem companhia). Ruling: aplicar ajuste antes do deploy.

## Restricoes duras (nao podem piorar)
- Testes verdes: tests/unit/colab-ancora-dom.test.ts (101), cursores-do-registro.test.ts (41), cursores-do-registro-telas.test.ts (33), realtime-canais-drift.test.ts (19), mural-cursores*.test.ts e use-cursores-ao-vivo*.test.ts, ui-padroes-antidrift (8).
- "Na duvida, nao desenhar": a seta nunca aparece em lugar errado; todas as 7 respostas de "como alguem fura" seguem valendo (campo unico por igualdade de atributo nos dois lados; pontoDaAncora nunca lanca; faixas; elementFromPoint).
- Nao mudar useCursoresAoVivo.ts, CursoresAoVivo.tsx, src/lib/mural/*, ColabPresenceOverlay.tsx. Nenhum banco.
- Limite de envio 8/s por pessoa inalterado.

## Linha de aprovacao (escrita ANTES das tentativas)
- Tentativa 1 (cache de quem ENVIA): 9c delta mediano <= +55 ms/s (o perfil limita o ganho: ~34 ms/s de JS atribuivel) e acima do ruido; 6c sem piorar.
- Tentativa 2 (indice de quem RECEBE, refeito a cada render e dividido pelas setas): 8c delta mediano <= +75 ms/s; 6c <= 4 ms/quadro e 0 tarefas > 50 ms.
- Tentativa 3 (elementFromPoint / redesenho por mensagem) SO se 6c ou 8c ainda passar da linha depois de 1 e 2.
- Quem implementa nao aceita o proprio ganho: a medida congelada roda separada (3 repeticoes alternadas, mesma loja e Sub M3).

## Orcamento
Ate 3 tentativas (uma ideia por vez). Cada tentativa: agente novo constroi + mede com o mesmo comando; revisao Opus (toca ancora-dom/CursoresDoRegistro). Se o ganho cair no ruido, parar.

## Tabela de tentativas
| # | Hipotese | Comando | Resultado (3 medicoes) | Restricoes | Decisao | Nota |
|---|---|---|---|---|---|---|
| 0 | linha de base | 9c e 6c: `medida-setas.mjs --campos`; 8c: `medida-perfil.mjs` (sem Profiler, delta oficial) | 9c +89,5 ms/s (80,7-90,3) [medida-setas deu +92]; 8c +101,7 ms/s (99,5-118,1; base 7,5); 6c +228 ms/s, 3,96 ms/quadro, 0 longas | verdes | — | ruido ~±10 ms/s; 8c inflada pelo StrictMode de dev (resolver 2x) |
| P | (perfil, sem mudanca) onde vai o tempo | CDP Profiler (`medida-perfil.mjs`; perfil-report.md, 227c532c) | 9c: campoDoPath 95% do JS (~34 ms/s; querySelectorAll 1.108 nos 60x/s); ~25 ms/s nao atribuido. 8c: pontoDaAncora 71% (campoDoPath 37%, elementFromPoint 30%), React ~18% | — | — | H1 = varredura do scope inteiro por chamada (as 2 pontas); H2 = resolver refaz cada seta a cada render (so recebimento); elementFromPoint/redesenho = hipotese separada |
| 1 | quem ENVIA guarda a conferencia de campo unico (1 entrada: elemento+path+scope) por 250 ms | medida-setas.mjs --campos (agente separado; tentativa-1-medida.md, 1f3af29f) | 9c +63,4 ms/s (61,3-63,9) vs base +92,3 (83,3-92,9): -31%, acima do ruido; querySelectorAll 60→38,4/s; 6c +232 (223-251) vs +228, 4,03 ms/quadro, 0 longas (sem mudanca alem do ruido) | verdes | NAO passou na linha (<= +55); substituida pela 1b (mesmo lugar no codigo) | cache de 1 entrada erra a cada troca de campo (varredura troca a cada ~2 quadros) |
| 1b | quem ENVIA guarda um INDICE do scope inteiro (path → elemento unico ou AMBIGUO), 1 varredura a cada 250 ms, consulta O(1) | idem (tentativa-1b-medida.md, d9567954) | 9c +10,7 ms/s (10,2-12,2) vs base +92,3: -88%, bem acima do ruido; querySelectorAll 4,0/s; 6c +211 (210-212), 3,69 ms/quadro, 0 longas (nao piorou; queda nao atribuida a 1b) | verdes (120/46/33/19/8) | ACEITA (medida + revisao Opus APROVA 0C/0I/2M, tentativa-1b-review.md) | 43ecd953; desfazer = git revert 43ecd953 2088992f |
| 2 | quem RECEBE monta 1 indice do scope por render, dividido por todas as setas (nunca guardado entre renders) | tentativa-2-medida-8c.mjs (copia de medida-perfil, so saida) + medida-setas --campos (tentativa-2-medida.md, a67f9ce9/6be4291c) | 8c +85,8 ms/s (82,9-92,1) vs base +101,7 (99,5-118,1): -16%, faixas nao se tocam; varreduras do resolver 57,3→17,9/s; 9c +10,7 (igual 1b); 6c corrida 2 (oficial) 2,86 ms/quadro, delta +161,6 (155,8-199,5), corrida 1 (sessao interrompida) 3,44 ms/quadro, delta 162,6-284,2 com 1 janela a 4,88; 0 longas | verdes (129/52/33/19/8/27/38); revisao Opus APROVA 0C/0I/4M (22db2ebe) | NAO PASSOU (8c > +75). A/B no mesmo horario 1b × 2 (tentativa-2-ab.md, b718a1fe): INCONCLUSIVO pela regra escrita antes (dispersao larga nao reproduziu em nenhuma versao); lado a lado a 2 ganha da 1b na 8c (+93,6 vs +116,0, -19%) e no 6c (+150,9 vs +210,4, -28%; 2,67 vs 3,66 ms/quadro; faixa 9,2 vs 22,6), 0 longas, 9c igual. ACEITA como melhoria mantida (nao bateu a linha); desfazer = git revert 887350c6 | ganho parcialmente artefato do StrictMode de dev (4 varreduras→1 em dev; 2→1 em producao); elementFromPoint ~31 ms/s (perfil) intocado |

| 3 | quem RECEBE reaproveita o PONTO ja conferido da mesma ancora dentro do mesmo tique de reposicao (Map chave+dx+dy, teto 64); so a seta cuja ancora mudou e recalculada | lado a lado com a 2 (B C B C, 2x3; tentativa-3-medida.md, 5cb0eccb/a84b3e5a) | 8c +79,5 (70,5-83,3) vs 2 +93,8 (85,4-96,5): -15%, faixas nao se tocam (folga 2,0); pontoDaAncora/s (proxy elementFromPoint) 78,9→21,2 (-73%); 6c +128,1 vs +146,5, 2,30 vs 2,62 ms/quadro (max 2,37); 0 longas; 9c +10,1 vs +10,6 | verdes (129/66/33/19/8/27/38); revisao Opus APROVA 0C/0I/3M (ac1f3894) | ACEITA pela regra pre-escrita (a-d passam). Linha 8c <= +75 NAO batida no absoluto (+79,5 com loadavg 11-19); estimativa na escala de ontem ~+72,8 (conta, nao medida). FIM do orcamento: melhor variante = 1b+2+3 | 4ffaf506; desfazer = git revert 4ffaf506; so modo dev/headless/2 setas |

## Regra de parada (escrita 28/dez antes da tentativa 3)
- So o gatilho 9 disparou na medida original (task-2-review.md e medida-report.md); a 9c ja passou com a 1b (+92 → +10,7). A 8c (rajada recebida) NUNCA teve gatilho proprio: a linha "8c <= +75" foi escrita so para a tentativa 2.
- A tentativa 3 e a ULTIMA do orcamento. Se ela nao bater a linha da 8c, o resultado e "a melhor variante medida e aceita", relatado ao dono; NAO vira 3b e NAO bloqueia o Deploy E.
- Tentativa 3 e medida contra o numero fresco da 2 (+85,8; 82,9-92,1), com o MESMO script, e a linha do veredito fica a mesma (8c <= +75; 6c <= 4 ms/quadro; 0 longas).
- elementFromPoint e a regra 6 (modal/lista por cima esconde a seta): nunca se pula, e todo calculo NOVO a confere. A alavanca e chamar o resolver MENOS vezes. Ruling da tentativa 3 (brief, 28/dez): o PONTO ja conferido (resultado inteiro do resolver, regra 6 inclusa) pode ser reaproveitado para a MESMA ancora dentro do MESMO tique de reposicao (<= 250 ms, ou ate o proximo scroll/resize/ResizeObserver); nunca a resposta do elementFromPoint isolada, nunca de um tique anterior. O mesmo limite de 250 ms ja valia antes para a seta de quem nao manda mensagem.

## Regra do veredito da tentativa 3 (escrita 28/dez ANTES da medida)
- Ambiente: no A/B a maquina estava com loadavg 11-18 (processos externos ~857% CPU) e os absolutos subiram (2: +85,8 de ontem -> +93,6 hoje). Comparar a 3 com um numero de outro horario mede o ambiente, nao a mudanca. Por isso a 3 e medida LADO A LADO com a 2, no mesmo arranjo do A/B (B = 2 `887350c6`, C = 3 `4ffaf506`; ordem B C B C; 2 rodadas x 3 repeticoes por versao; mesmos scripts so com prefixo de saida).
- ACEITA a 3 (vira a melhor variante) se TODAS: (a) 8c: mediana da 3 menor que a da 2 e as faixas das 6 repeticoes nao se tocam (max da 3 < min da 2); (b) 6c <= 4 ms/quadro em todas as janelas da 3; (c) 0 tarefas > 50 ms; (d) 9c da 3 sem piorar mais que +15 ms/s sobre a 2.
- DESCARTA a 3 (git revert 4ffaf506; a 2 fica como melhor variante) se (a) falhar ou se (b)/(c) quebrarem. (d) falhando: descarta tambem.
- Linha "8c <= +75": reportada com o absoluto desta sessao e com a escala de ontem (razao 3/2 x 85,8, marcada como estimativa). "Bateu a linha" so se a mediana absoluta da 3 nesta sessao for <= +75. Nao bater a linha NAO descarta a 3 (regra de parada: ultima tentativa, relatar a melhor variante).

## Desfazer (atualizado 28/dez, depois dos acertos de texto 49735cf2/5f4cd507)
Os commits de texto mexeram nos mesmos comentarios/regras, entao o revert simples conflita. Degraus que saem limpos (conferidos com git merge-tree -X theirs, sem tocar na branch): so a 3 = `git revert -X theirs 4ffaf506`; 3 e 2 = `git revert -X theirs 4ffaf506 887350c6`; as quatro = `git revert -X theirs 4ffaf506 887350c6 43ecd953 2088992f`. Codigo e testes voltam iguais ao de antes de cada uma; os acertos de texto vizinhos se perdem e sao reaplicados a mao. Instrucao igual em docs/regras/deploys-e-volta.md (ficha).
