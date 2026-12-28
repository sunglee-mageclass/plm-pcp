# DEPLOY E (70º) — Kit de Deploy (um deploy só: partes a, c, d, b + e)

Parte do 69º no ar (permissão própria do Mural): Version ID `45dc2f7e-e9e5-4389-90b2-ed871399cf75` (= a VOLTA do site), código do site `efe1d315`.
Branch `deploy-e/integra`. Molde: kit do 69º (`savepoints/deploy-mural-perm/kit/`) — mesma conexão segura com a produção (`verify-full` + certificado
fixado em `~/.sistrama/supabase-ca.crt`, URL só de `~/.sistrama/producao-db-url`, senha por arquivo temporário), mesmos pins, backup, portão do site e ensaio.

## O que entra neste deploy
- **(a) Campos obrigatórios em 2 níveis** — 17 migrations `20261231993000 … 999600`.
- **(c) Card nasce no Desenvolvimento por tipo** — `20261231999700`.
- **(d) Grade PA/PI ↔ card em mão dupla** — `20261231999710 … 999760` + o **acerto único** das grades (passo à parte, logo depois da 999760).
- **(b) Segurança** — `20261231999800` (fecha as tabelas `_bkp_`) + `999801 … 999808` e, por último, a **chave** `20261231999890` (depois do site novo).
- **(e) Setas ao vivo** — só site, sem migration.

## Para o dono — o que vai acontecer (em palavras simples)
1. **Escolher um horário calmo** (pouca gente usando). Algumas mudanças seguram uma trava que congela login, envio de arquivo e atualização ao vivo:
   sem ninguém usando, menos de 1 décimo de segundo cada. **Com gente usando**, cada tentativa pode ficar esperando de 1,5 a 3 segundos e, nesse tempo,
   login e atualização ao vivo esperam junto; se não der, a mudança desiste sozinha sem estragar nada e o kit tenta de novo (até 3 vezes, 6 s entre elas).
2. **O banco muda primeiro** (uns 40 segundos no ensaio). O site de hoje (69º) continua funcionando normalmente com o banco novo.
   No meio, o kit mostra a **lista do acerto das grades** (produtos acabados/importados cuja grade difere do card) e os **preços** que o acerto mudaria:
   se algum produto com **preço FECHADO** aparecer, o kit para e pergunta (palavra própria `REESCREVE-PRECO`) — só você decide.
3. **Depois o site novo entra** (mais ou menos 2 minutos de montagem; ninguém fica sem sistema).
4. **Conferências no site novo** (o Claude e você, antes da chave):
   - criar produto pelo Sheet de um card revenda (o produto nasce ligado ao card);
   - excluir um card com produto em pedido de compra (aparece o aviso e não exclui);
   - produto de card Interno não entra em pedido;
   - "Desvincular OC" de um item JÁ RECEBIDO recusa ("Este item da OC já foi recebido e não pode ser desligado do produto.");
   - 2 pessoas da mesma loja se veem na presença (anéis/setas) e uma de outra loja não vê; a presença entra de primeira;
   - 2 abas no mesmo card: fechar uma e o campo libera (até 10 s); barra do lote no celular (360 px).
5. **Recarregar TODAS as abas abertas do sistema** (Cmd+Shift+R), de todo mundo. Aba antiga que criar produto depois da chave deixa o produto sem card.
6. **Chave** (último passo, `./chave.sh`): ligar produto a card passa a ser só pelo botão do site novo.
7. **Depois do deploy no ar:** repetir a prova **P2b** (canal público de mesmo nome não vê nem fala no canal privado da presença): é passo da conferência final.

**No painel da Supabase:** em Realtime, **"Allow public access" fica LIGADO** — não desligue (os canais de dados são públicos; desligar derruba o aviso de
mudança alheia sem nenhum sinal na tela). **Política de senha/sessão** (tamanho mínimo, tempo de sessão) é item seu, **opcional**, sem relação com o deploy.

### Como voltar atrás (`./volta.sh`)
Volta na ordem inversa e **nenhum dado se perde**: (1) desfaz a chave, (2) o site volta ao 69º, (3) o banco volta ao texto do 69º.
As grades corrigidas pelo acerto **ficam** corrigidas, a não ser que você mande desfazer (`./volta.sh --desfazer-acerto`; os preços não voltam).
**Essa decisão é na hora de começar a volta:** a volta sem `--desfazer-acerto` apaga a função que desfaz o acerto (`999760_down`); depois disso o kit não
desfaz mais (só refazendo a ida). A opção fica gravada em `volta-em-andamento.txt` e a retomada exige a MESMA opção.
As tabelas `_bkp_` continuam fechadas (é mais seguro e não muda nada para ninguém).

## === PARTE TÉCNICA ===

### Ordem única (ida) e trava de cada passo
| Passo | Migrations | Trava medida (travas.txt; ensaio sem disputa) |
|---|---|---|
| (a) | 993000 994000 995000 995500 995700 996000 997000 997500 998000 998500 998600 998700 998800 998900 999000 999500 999600 | **993000**: ACCESS EXCLUSIVE em 23 tabelas de login/arquivos/ao vivo + `tenant_config`; **995700**: ACCESS EXCLUSIVE em `modelos`; **996000**: SHARE ROW EXCLUSIVE em `modelos`, `modelo_etiquetas`, `produtos_acabados/importados`; resto: catálogo |
| (c) | 999700 | ACCESS EXCLUSIVE em `tenant_config`; SHARE ROW EXCLUSIVE em `modelos` e `modelo_grades` |
| portão | `e2_grade_passo0.sql -v momento=pre710` | exige `OK: todas no ANTES` (só leitura) |
| (d) | 999710 999720 999730 999740 999750 999755 999760 | 999730: SHARE ROW EXCLUSIVE em `modelos`; 999755: em `produtos_acabados/importados`; 999760: ACCESS EXCLUSIVE só na `_bkp_e2_grade_acerto` nova (ms) |
| acerto | `_e2_grade_acerto_rodar('sim')` | sua transação, `lock_timeout` 3 s; 55P03/40P01/P0409 repete, 42501 PARA |
| portão | `seg_b_passo0.sql -v momento=janela` | rc 0 **e** última linha `- \| VEREDITO \| OK: PONTO DE PARTIDA CERTO … \| OK` |
| (b) | 999800, 999801 999802 999803 999804 999805 999807 999808 | **999801**: SHARE ROW EXCLUSIVE em `modelos`, `categorias_produto`, `produtos_*` e variantes; **999803/999804/999807/999808**: ACCESS EXCLUSIVE em 23 tabelas de login/arquivos/ao vivo (+ `modelos` na 803; produtos e itens de OC na 804; produtos na 807; itens de OC na 808); **999805**: em 24 (inclui `realtime.messages`); 999802: catálogo |
| SITE | portão → `wrangler deploy` → `portao-site.sh --no-ar` | — |
| chave | 999890 (`./chave.sh`) | só GRANT/REVOKE |

**Horário calmo (obrigatório):** as 993000, 999803, 999804, 999805, 999807 e 999808 seguram ACCESS EXCLUSIVE (trava que bloqueia até leitura) em
23/24 tabelas de `auth`, `storage` e `realtime` até o COMMIT, e a 995700 e a 999803 em `modelos`. Medido no ensaio: 0,04–0,08 s por migration,
**soma das 34 = 1,8 s**; a ida inteira com os 2 portões, o acerto e as 34 releituras do Passo 0 levou **~44 s**. O Passo 0 mostra a atividade do momento
e avisa se não estiver calmo. Com disputa, a migration desiste (`lock_timeout`), nada muda, e o `aplica_sql` repete até 3× (6 s entre tentativas).

### Volta (LIFO)
`999890_down` (ANTES do site) → SITE no 69º (`wrangler rollback 45dc2f7e…`) → `999808_down … 999801_down` (FREIO; a 999800 não tem volta executável) →
[`--desfazer-acerto`: `_e2_grade_acerto_desfazer()` com `SET LOCAL app.confirmo_acerto_e2='sim'` na mesma transação; o kit mostra só o resultado
(`restaurados`, `nao_desfeitos` com motivo)] → `999760_down … 999710_down` → `999700_down` → `999600_down` → `999500_down` → `999000_down_drop` →
`998900_down_drop` (estas 2 só têm `_down_drop`) → `998800_down … 993000_down`. Retomável: relê a posição; volta que começou no MEIO da ida guarda o
plano em `<backup>/volta-em-andamento.txt` e continua por ele (ensaiada: `ENSAIO-SAIDA.txt` seção 12 — ida parada por 55P03 na 999755, posição 23; volta
parada por 55P03 no `999730_down`; `./volta.sh` de novo diz "Retomando a volta registrada…" e termina). Volta do MEIO termina em `INESPERADO` (o
`volta.sh` avisa e conclui; `./ida.sh` recusa ir por cima): o passo seguinte é decisão do coordenador (no ensaio: `_down_drop` → PRE-IDA → ida, seção 12–13). **Plano B — posição que não bate depois de gravar:** a ida (e a volta) PARAM quando a posição relida depois de uma migration não é a esperada, e ambas recusam
`INESPERADO` sem um `volta-em-andamento.txt` deste kit. Não rode SQL à mão: guarde a saída do `./passo0.sh --volta` (linhas `DIFERENCA` e `cadeia_mais_perto`)
e chame o coordenador, que decide entre rodar os `_down` LIFO das migrations que entraram (pelo log `<backup>/ida-*.log`) e a volta do site. O site 69º segue
funcionando com o banco no meio da ida. O kit **nunca** roda os outros `_down_drop` (faxina; ordem provada no ensaio: `gerar-estados.sh --drops`).
- **Volta de emergência do Lacrado com a 999740 viva (obrigação 7):** o FREIO da `510000` sozinho não solta mais a pedida de produto com card lacrado
  (o Salvar da OC leva a pedida ao card e a `480000` recusa `lacrado_grade_travada`): rode `510000_down` **e logo depois** `480000_down`, ou faça antes a
  volta da (d) (`./volta.sh` faz). Texto completo: `docs/regras/deploys-e-volta.md` (E2) e `docs/regras/lacrado.md`.
- **Corvo / 460000 (obrigação 6):** o `_down_drop` da `20261231460000_corvo_transicoes` (corvo) **recusaria em produção** enquanto alguma função citar `kanban_transicoes`
  (guarda ligada a `_auditoria_numjson_ok`). O Passo 0 lista quem cita (`corvo460_citam_kanban_transicoes`; no ensaio: `_auditoria_numjson_ok`, `salvar_config_loja`).
  Não bloqueia a ida nem a volta deste kit (o kit nunca roda aquele `_down_drop`).
- **Depois de uma volta:** o banco fica em `VOLTOU` (gatilhos em FREIO, funções novas sem uso). `./ida.sh` recusa ir de novo por cima: é decisão do
  coordenador (a ida sobre o FREIO funciona — ensaiada na (b) em 27/dez — mas o kit só reconhece a ida a partir do 69º limpo; no ensaio o caminho
  provado é volta → `_down_drop` → ida, passo 7–8).

### Comandos (na pasta do kit)
`./passo0.sh` (só leitura) · `./backup.sh` · `./ida.sh` · `./portao-site.sh` · `wrangler deploy` (na cópia do portão) · `./portao-site.sh --no-ar --versao <ID>` ·
`./chave.sh` · `./volta.sh [--desfazer-acerto]` · `./repin.sh [--check]`. Ensaio: `./ensaio.sh ensaio<algo>`; só ensaio: `./gerar-estados.sh`.

### O que o Passo 0 confere (`passo0.sql`, montado por `./monta-passo0.sh`; sempre `BEGIN TRANSACTION READ ONLY`)
1. O **69º inteiro**: 17 funções no texto do 69º (14 wrappers do Mural + `mural_vagas_plano` + `_auditoria_area` + `_audit_exige_ator`) e a 690000 LIGADA.
2. A **posição na cadeia**: os 204 objetos de catálogo que o Deploy E muda (função = md5 do texto + EXECUTE de anon/authenticated; gatilho; policy de
   public/realtime/storage; tabela/RLS; coluna; restrição; índice; ACL de tabela e UPDATE por coluna em `modelo_id`) comparados com o valor esperado em cada
   posição. Posições (`estados.tsv`): **0** = 69º (PRE-IDA) · **1..31** = ida no meio (MEIO-IDA; posição n = as n primeiras da cadeia aplicadas) ·
   **32** = banco pronto (POS-IDA) · **33** = com a chave (POS-CHAVE) · **34..65** = volta no meio (VOLTANDO; 33+j = depois do j-ésimo `_down` da LIFO) ·
   **66** = volta inteira só com `_down` (VOLTOU) · nenhuma = INESPERADO (PARE; as linhas `DIFERENCA` mostram o que diverge da posição mais perto).
   A cadeia é a ordem de ida **sem a 999800** (fora: só RLS/grants das `_bkp_`, sem volta) **e com a 999890** na posição 33. Quando 2 posições casam
   (a 34 = a 32, porque o `999890_down` desfaz a chave; e o `999710_down` só confere), vale a da ida mais adiantada / a da volta menos adiantada.
   **Regerar** (migration/`_down`/retrato mudou): no banco de ensaio em PRE-IDA, `./gerar-estados.sh --local-copia ensaio<x> --gerar` (anda a cadeia
   inteira, volta, faz os `_down_drop` e confere fim == começo; grava `estados.tsv`, `estados-fontes.txt` com o sha256 de cada arquivo, `travas.txt`,
   `passos.txt`), depois `./monta-passo0.sh`, `./gerar-estados.sh … --furo` e `./repin.sh`. O `repin.sh` recusa se o `estados.tsv` saiu de arquivos diferentes.
3. **999800**: `_bkp_` sem RLS ou com grant a PUBLIC/anon/authenticated (m999800 ANTES/DEPOIS).
4. **Acerto da E2**: linhas `acerta` pendentes, puladas e no backup do acerto.
5. Contagens (a ida PARA se modelos, produtos ou audit_log diminuírem; itens de OC só avisam), atividade (horário calmo) e a obrigação 6.
6. Em **PRE-IDA** (modo completo) roda também `seg_b_passo0.sql -v momento=antes` (PARE/PARE-RT = PARE; o veredito `OK (rodada ANTES … | INFO`
   não libera nada) e `e2_grade_passo0.sql` (veredito `OK so ANTES das partes…`).

### Obrigações dos ledgers e onde ficaram
1. `_bkp_` com dono/grants, policies de modelos/parcelas/modelo_servico_mo, Realtime Authorization: partes 1, 2 e 7 do `seg_b_passo0.sql`, rodado no Passo 0
   (antes) e como **portão** da (b) (janela); **PARE-RT = parar e chamar o coordenador** (a 999805 é obrigatória) — `passo0.sh`, `ida.sh` (`portao_segb_janela`).
2. Rodadas das consultas: seg_b `-v momento=antes` (Passo 0) e `-v momento=janela` (portão); E2 `-v momento=pre710` (portão antes da 999710; o brief citava
   `antes|janela` para a E2 por engano, decisão do coordenador). Captura `rc=0; saida=$(…) || rc=$?` (`roda_consulta`, `lib-kit.sh`); o kit exige rc 0 **e** o veredito.
3. **55P03 na 999808**: o `aplica_sql` repete SÓ a 808 (3×); rodando `./ida.sh` de novo, a posição 31 leva direto à 808 **sem portão** (o portão da (b)
   só roda quando a próxima é a 999801). O kit nunca usa "JÁ APLICADA": anda pela posição medida.
4. "Allow public access" LIGADO e política de senha opcional: "Para o dono". 5. P2b no ar: "Para o dono", item 7. 6 e 7: "Volta", acima.
8. **94 testes vermelhos conhecidos (nenhum do Deploy E):** `.superpowers/sdd/2026-12-28-deploy-e-revisao-final/harness-2-vermelhos-conhecidos.md` e
   `harness-3-vermelhos-conhecidos.md`. Vermelho fora dessas listas = achado novo.
9. `docs/regras/deploys-e-volta.md`: as linhas "Kit da parte (b)" apontam para este kit; "em construção" só muda DEPOIS do deploy.

### Ensaio local (NUNCA em produção) — saída em `ENSAIO-SAIDA.txt`
Base: `pg_dump` do `postgres` (não `TEMPLATE`) → `CREATE DATABASE ensaiodeploye OWNER postgres` → `pg_restore` como `supabase_admin` (2 erros de FK
esperados) → `./gerar-estados.sh --local-copia ensaiodeploye --preparar` (volta LIFO + `_down_drop` + furo das 5 `_bkp_`: a base fica no 69º) →
`./ensaio.sh ensaiodeploye`. Portão do site em modo ensaio (à parte, banco em POS-IDA): `KIT_ENSAIO=1 KIT_ENSAIO_ENV_ORIGEM=<.env FALSO, 600, só
VITE_SUPABASE_URL de produção + chave publicável falsa> KIT_ENSAIO_PULA_DRYRUN=1 KIT_ENSAIO_VERSAO_ATIVA_ARQ=<json 69º a 100%> ./portao-site.sh --local-copia ensaiodeploye --sim`;
depois `git worktree remove --force` na cópia de build.

### O que só a produção prova
`.env` real, `wrangler deploy --dry-run`, a busca de segredos no `dist/` com os segredos reais, a versão ativa de verdade, o TLS `verify-full`, a disputa
real das travas em horário de uso, e o Realtime Authorization do projeto (o portão da (b) confere o que dá por catálogo; P1c/P2b são de navegador).
A **posição 0** do `estados.tsv` (o 69º) saiu da cópia local: o 1º `./passo0.sh` real é o teste — se ele disser INESPERADO, as linhas `DIFERENCA`
mostram o que a produção tem de diferente (PARE e leve ao coordenador; nada foi gravado). A espera de **6 s** entre as tentativas do 55P03 também só roda
em produção (no ensaio `--local-copia` ela é 0 s, `lib-kit.sh` `ativa_local_copia`).

### Limitações conhecidas
- Worker do build do ensaio: **2759 KiB** (gzip estimado) para limite de 2950 — perto do teto; o portão real mede de novo.
- Volta começando no MEIO da ida e a retomada por `volta-em-andamento.txt`: **ensaiadas** (seção 12); terminam em `INESPERADO`, como dito em "Volta".
- Repetição por 55P03 do `aplica_sql`: **ensaiada** na ida (seção 12: 3 tentativas esgotadas na 999755 = PARE sem gravar; seção 13: 55P03 na 999808,
  tentativa 2 entra) e na volta (seção 12, `999730_down`). A repetição do acerto e do desfazer (`roda_funcao_kit`, 55P03/40P01/P0409): **não** exercitada.
