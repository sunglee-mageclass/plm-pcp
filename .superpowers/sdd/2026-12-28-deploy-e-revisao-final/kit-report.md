# Kit único do Deploy E (70º) — relatório final (turnos 1 e 2, 28/dez)

**Status: PRONTO E ENSAIADO na cópia local** (banco `ensaiodeploye`; o `postgres` só teve `pg_dump`). Nada rodou em produção. Commits: `4cac03fd` (base, t1), `e98a5926` (parcial, t1), `4a0c49c3` (kit completo + ensaio + docs, t2).

## Arquivos (`savepoints/deploy-e/kit/`)
Rodam em produção: `passo0.sh` (+ `passo0.sql` montado), `backup.sh`, `ida.sh`, `portao-site.sh`, `chave.sh`, `volta.sh`, `repin.sh` (+ `pins.txt`), `lib-kit.sh`.
Só ensaio/geração: `ensaio.sh`, `gerar-estados.sh` (`--preparar|--gerar|--furo|--drops`), `monta-passo0.sh`, `passo0-modelo.sql`, `retrato.sql`.
Dados gerados: `estados.tsv` (204 objetos × posições 0..66), `estados-fontes.txt` (sha256 dos 89 arquivos de origem), `travas.txt`, `passos.txt`, `ENSAIO-SAIDA.txt`. Documentação: `README.md` (Para o dono + técnica).

## Ordem de ida / volta e travas
Ida: (a) 993000…999600 → (c) 999700 → portão `e2 -v momento=pre710` ("OK: todas no ANTES") → (d) 999710…999760 → acerto (`_e2_grade_acerto_rodar('sim')`, linha 22 da 5a > 0 = palavra `REESCREVE-PRECO`, não vale com `--sim`) → portão `seg_b -v momento=janela` (rc 0 + última linha `- | VEREDITO | OK: PONTO DE PARTIDA CERTO … | OK`; PARE-RT = parar) → 999800 → 999801…999808 → POS-IDA → site → `chave.sh` (999890; exige POS-IDA, site ≠ 69º e = marcador do portão `--no-ar`).
Volta: 999890_down → site 69º → 808…801 _down → [`--desfazer-acerto`] → 760…710 → 700 → 600 → 500 → 999000/998900 `_down_drop` → 998800…993000. Travas por passo: tabela do README (ACCESS EXCLUSIVE em 23 tabelas auth/storage/realtime: 993000, 999803, 999804, 999807, 999808; 24 na 999805; `modelos`: 995700, 999803; `tenant_config`: 993000, 999700).

## Obrigações 1–9 (onde ficaram)
1 seg_b partes 1/2/7 no Passo 0 (antes) e no portão (janela), PARE-RT = parar — `passo0.sh`, `ida.sh:portao_segb_janela`. 2 `roda_consulta` em `lib-kit.sh` (rc=0; saida=$(…) || rc=$?), E2 = pre710, seg_b = antes|janela. 3 `aplica_sql` repete só a 808; retomada na posição 31 vai direto à 808 sem portão; sem "JÁ APLICADA" (posição medida). 4 e 5 README "Para o dono" (Allow public access LIGADO; senha opcional; P2b no ar = item 7). 6 `passo0.sql` `corvo460_citam_kanban_transicoes` + README "Volta" (ensaio: `_auditoria_numjson_ok,salvar_config_loja`). 7 README "Volta" + cabeçalho do `volta.sh`. 8 README técnico aponta `harness-2/3-vermelhos-conhecidos.md`. 9 `docs/regras/deploys-e-volta.md`: "Kit da parte (b)" virou ponteiro "Kit do Deploy E (todas as partes)" (texto da volta mantido); "em construção" NÃO trocado (só depois do deploy).

## Ensaio (ENSAIO-SAIDA.txt)
1 passo0 PRE-IDA (seg_b antes OK/INFO; e2 "OK so ANTES… 11 funções") · 2 backup completo · 3a ida com site ≠ 69º → PARE, catálogo idêntico (6007 objetos) · 3 ida → POS-IDA: acerto 32 linhas (linha 22 = 0; backup 36), portões pre710 e janela OK, **44,1 s no total, 1,77 s só de migrations** · 4 UPDATE de modelo_id ainda true · 5a chave com site 69º → PARE · 5 chave → POS-CHAVE, UPDATE false · 6 volta `--desfazer-acerto` → VOLTOU (restaurados 32, nao_desfeitos []) · 7 `_down_drop` LIFO → PRE-IDA, catálogo idêntico ao do início · 8 ida de novo → POS-IDA idêntico à 1ª (portão janela libera com 999800 já DEPOIS) · 9 portão do site em modo ensaio OK (build 24 s, Worker 2759 KiB/2950, 6 fontes, 1 min 45 s) · 10 `--no-ar` simulado OK · 11 chave com o marcador verdadeiro → POS-CHAVE → volta sem desfazer → VOLTOU (posição 66).

## O que só a produção prova
.env real, `wrangler deploy --dry-run`, segredos reais no dist, versão ativa real, TLS verify-full, disputa real de travas, Realtime Authorization do projeto (P1c/P2b no navegador).

## NÃO testado / dúvidas
- Volta a partir do MEIO da ida e a retomada pelo `volta-em-andamento.txt` (escritas, não ensaiadas). Retomada da ida no meio (posições 1..31) só pela lógica (o ensaio fez idas inteiras). Repetições por 55P03/40P01/P0409 (sem disputa no ensaio).
- `audit_log` sobe durante a ida (o acerto grava Auditoria): o kit avisa "atividade concorrente" — texto impreciso, não bloqueia.
- Worker a 2759 KiB de 2950: pouca folga para o próximo deploy.
- Ida por cima de VOLTOU (FREIO) é recusada pelo kit (decisão do coordenador), como diz a regra da (b).
- vitest não rodado (proibido para este agente).
