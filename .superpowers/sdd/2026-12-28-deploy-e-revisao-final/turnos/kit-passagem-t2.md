# Kit único do Deploy E — passagem do turno 2 (28/dez ~12h00 local)

Tarefa: `../kit-brief.md` + `PLM + Criação/.claude/tarefas/REGRAS.md`. Worktree `deploy-e`, branch `deploy-e/integra`. Relatório: `../kit-report.md`.

## Feito (commits)
- `4a0c49c3` kit completo: passo0.sh por posição, ida.sh (portões e2 pre710 / seg_b janela, acerto, 999800), chave.sh, volta.sh (LIFO, --desfazer-acerto, volta-em-andamento.txt), backup/portão/repin adaptados, gerar-estados `--furo|--drops`, estados-fontes.txt, README (obrigações 1–9), docs/regras/deploys-e-volta.md (ponteiro do kit).
- `f2e585c9` kit-report.md final (ainda cita o 1º ensaio: 44,1 s; atualizar com o novo).
- `95869a86` achado do coordenador (POS-IDA com m999800=ANTES): ida.sh reaplica a 999800 (idempotente) e confere; portao-site.sh e chave.sh exigem m999800=DEPOIS; ensaio passos 4b (prova) e 8b (obrigação 3: 999808_down+_down_drop → posição 31 → ida roda só a 808 sem portão).
- `a50b2ba7` ensaio não morre se o backup do acerto está vazio.

## Testado
- 1º ensaio completo (HEAD 5d075658 + kit sem commit): todos os CONFERE; portão do site em modo ensaio OK (Worker 2759 KiB/2950); --no-ar simulado; chave com marcador real; volta.
- 2º ensaio (HEAD 95869a86): 4b PASSOU (chave e portão PARAM; ida reaplica 999800; catálogo idêntico); parou no passo 6 por grep frágil (corrigido em a50b2ba7) — a base tinha perdido as 32 linhas do acerto (volta anterior sem desfazer + faxina).
- 3º ensaio (HEAD a50b2ba7) com base NOVA (pg_dump da prévia → DROP/CREATE ensaiodeploye → pg_restore (2 erros de FK esperados) → `--preparar`): rodando em segundo plano quando esta passagem foi escrita; saída em `savepoints/deploy-e/kit/ENSAIO-SAIDA.txt`.

## Falta
1. Conferir o 3º ensaio (`grep -n 'FALHOU\|ACHADO\|CONFERE\|TEMPO' ENSAIO-SAIDA.txt`); se rc 0, refazer as seções 9–11 (portão do site em modo ensaio com .env falso + `git worktree remove --force` da cópia de build; --no-ar simulado com HTML falso de 3 assets; chave com o marcador real → volta) e anexar ao ENSAIO-SAIDA.txt — comandos exatos estão no README ("Ensaio local") e foram usados no 1º ensaio (scratchpad: env-falso, v69.json, vnova.json).
2. Commitar ENSAIO-SAIDA.txt e atualizar kit-report.md (tempos, commits, achado 999800 tratado, 8b).
3. Texto (advisor): README "O que só a produção prova" + "a posição 0 do estados.tsv saiu da cópia local; o 1º ./passo0.sh real é o teste (linhas DIFERENCA)"; e em deploys-e-volta.md, no item "Volta e _down_drop" mantido, dizer que o "PARE (situação MISTO)" é do seg_b_passo0.sql, não do passo0.sh do kit (que diz VOLTOU).

## Armadilhas
- zsh não divide `$F` em palavras: commits com lista via `bash -c` e array.
- Volta sem `--desfazer-acerto` + faxina apaga o backup do acerto: a base perde as linhas 'acerta' (rebuild da base resolve).
- Não rodar vitest; `progress.md` é do coordenador (não commitar).

## Próximo passo exato
Ler a saída do 3º ensaio (item 1 acima).
