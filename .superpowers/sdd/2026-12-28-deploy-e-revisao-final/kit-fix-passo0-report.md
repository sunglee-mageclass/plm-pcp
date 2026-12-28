# Relatório: correção das 2 conferências do Passo 0 que pararam na produção (28/dez, 13h01 -03)

**Status: DONE_WITH_CONCERNS.** As 3 causas estão corrigidas, testadas e commitadas, e o ensaio completo passou numa base nova. A produção não foi tocada.
As preocupações estão no fim do relatório.

## Commits (branch `deploy-e/integra`)
- `e658713f` fix(kit-deploy-e): Passo 0 que parou na produção. Arquivos: `supabase/consultas/seg_b_passo0.sql` e `savepoints/deploy-e/kit/passo0.sh`.
- `e73a2de6` kit(deploy-e): repin. Mudaram o `pins.txt`, o sha256 do seg_b e o SITE_REF, que passou de `548c8557` para `e658713f`.
- O commit seguinte leva este relatório e `savepoints/deploy-e/kit/ENSAIO-SAIDA-final2.txt`.

## Causa 1: `_seg_exige_pagina` com 2 textos (parte 5 do seg_b, linha 510)
- A lista `dep` ganhou a 4ª coluna, `alt`: o md5 de um texto alternativo aceito. Só `_seg_exige_pagina` tem um valor ali: `85eff0037e61fdecefb46154ac9479d2`. As outras 6 dependências ficam com NULL e continuam estritas, porque `vivo = NULL` nunca casa.
- Com o texto alternativo, a linha dá **OK nas 2 rodadas** (`antes` e `janela`), e o valor diz "texto alternativo aceito (85eff003; …)". O cabeçalho da parte 5 e o comentário da lista explicam o motivo.
- Evidência de que `85eff003` é o texto certo: as migrations antigas `20261101120000`, `…160000`, `…190000` e `…210000` e a `20261103148000` exigem exatamente `85eff003`. Nenhuma migration do Deploy E confere esse md5: a 999000 só cita `ee2e3b2e` num comentário e exige apenas que a função exista.
- **Teste** em `ensaiodeploye`, dentro de `BEGIN…ROLLBACK`. Rodei só o `CREATE` das linhas 183–200 da 20261101100000, nunca o arquivo inteiro.
  - Depois do create, o md5 era `85eff003…`. A linha 5 deu `OK` em `antes` e em `janela`, e os 2 vereditos deram OK.
  - Um 3º texto (o mesmo corpo com 1 comentário a mais, md5 `051d4fd9…`) deu `OUTRO … | PARE` nas 2 rodadas, e o veredito foi PARE.
  - Depois do ROLLBACK, a base voltou a `ee2e3b2e`.

## Causa 2: linha 707 e `supautils.policy_grants`
- Criei 3 CTEs novas: `rt_pg`, `rt_pg_v` e `rt_pg_r`.
  - O valor bruto só é lido se o ajuste aparece em `pg_settings`. Ajuste que o papel não pode ler não aparece lá, e o `current_setting` daria ERRO mesmo com `missing_ok`. Nesse caso o script lê com `current_setting('supautils.policy_grants', true)`, tira os espaços, e vazio vira NULL.
  - A validade do JSON é conferida com `pg_input_is_valid`, chamado por `query_to_xml` e guardado por `to_regprocedure`. Em Postgres sem essa função (anterior ao 16), o resultado é falso, nunca ERRO.
  - O `::jsonb` só roda dentro de um único CASE, depois dessa conferência. O valor precisa ser um objeto JSON, com uma lista (array) na chave `current_user`, e a lista precisa conter `realtime.messages`. O resultado é `IS TRUE`, nunca NULL.
- **707:** dá OK se `(eu_super OR pg_has_role(…dono…) OR lista_tem) IS TRUE`, e PARE-RT em qualquer outro caso, NULL inclusive (fail-closed). Antes, um NULL caía no ELSE 'OK'.
  - O valor agora mostra os 3 caminhos, por exemplo `true (superusuario=false; membro do dono=true; supautils.policy_grants=true)`.
  - A mesma linha vale para a rodada `janela`: é o mesmo SQL, e não há outra cópia dessa lógica.
- **Linha nova 713 (INFO):** "realtime.messages na lista de supautils.policy_grants do papel do kit (<papel>)". Valores possíveis:
  - `true`
  - `false`
  - `false (o ajuste nao e JSON valido)`
  - `ausente (ajuste inexistente, vazio ou nao legivel)`
- O ALERTA do `apply_rls` (709) continua sendo só ALERTA, sem mudança.
- **Testes em `ensaiodeploye`, só leitura:**
  - O arquivo real, nas 2 rodadas, deu 707 OK e 713 `true`. O valor de verdade da cópia lista `realtime.messages` para `postgres`.
  - Não dá para mudar o ajuste com `SET LOCAL`: ele é `sighup`. Por isso usei uma cópia do script no scratchpad, com a leitura trocada por `current_setting('kit.teste_pg', true)` (continua sem constante, igual à de verdade). Nessa cópia, superusuário e membro do dono foram forçados a falso só no bloco da 707.
  - Resultado da cópia:

    | Valor de teste | 707 | 713 |
    |---|---|---|
    | com `realtime.messages` | OK | true |
    | lista sem `realtime.messages` | PARE-RT | false |
    | chave de outro papel | PARE-RT | false |
    | vazio | PARE-RT | ausente |
    | só espaços | PARE-RT | ausente |
    | JSON inválido | PARE-RT | inválido |
    | valor da chave não é lista | PARE-RT | false |
    | topo é lista | PARE-RT | false |
    | topo é texto | PARE-RT | false |
    | ajuste não definido | PARE-RT | ausente |

  - Outra cópia, só com a leitura trocada (valor ausente) e o `pg_has_role` intacto, deu 707 OK pelo caminho "membro do dono" nas 2 rodadas.

## Causa 3: Passo 0 PRE-IDA mostra tudo antes do veredito (`passo0.sh`)
**Mudanças no `.sh`** (só o bloco `if [ -z "$MODO" ] && [ "$SIT" = "PRE-IDA" ]` e 2 funções novas logo acima dele):
1. `anota_pare` acumula cada motivo numa string, porque o bash 3.2 do macOS não aceita array vazio com `set -u`. Cada motivo é impresso na hora como "PARE (anotado; as outras conferências continuam): …".
2. `e2_linhas_problema` imprime as linhas da e2 com md5 `OUTRO`, as `AUSENTE` que não são `nova` e todo campo que começa por `PARE`. Ela tira os espaços de cada coluna antes do `cut`.
3. O seg_b (`antes`) e a e2 rodam sempre. Os 5 pontos são avaliados um a um: rc do seg_b, veredito do seg_b, rc da e2, veredito da e2 e linha 1 da 5a. Antes, a 5a nem era lida quando o veredito da e2 já parava.
4. No fim, se houver algum motivo, sai a lista "PASSO 0 (PRE-IDA): … N motivo(s) de PARE:" e depois `pare` (exit 1, `VEREDITO PARE …`), como antes.
5. As linhas `OK    seg_b…`, `OK    e2…` e `VEREDITO e2: …` ficaram iguais, byte a byte, porque o `ensaio.sh` procura por elas. Os modos `--so-banco` e `--volta`, o RESUMO e a lógica da ida não mudaram. A ida chama o `passo0.sh` e só olha o código de saída.

**Teste negativo** em `ensaiodeploye3`, em PRE-IDA, logo depois do `--preparar` e antes do ensaio:
- Quebrei 3 funções de uma vez, todas fora do `estados.tsv`, com 1 comentário a mais em cada: `_seg_exige_pagina` (seg_b), `_split_maior_resto` (e2, parte 2) e `_imp_custo_landed` (e2, 5a).
- O `./passo0.sh` saiu com exit 1 e mostrou as 3 coisas: a linha 5 PARE do seg_b, a linha `OUTRO` do `_split_maior_resto` com o veredito da e2 e a 5a com `3` de 4. Depois listou "3 motivo(s) de PARE" e deu `VEREDITO PARE`.
- Restaurei as 3 a partir do `pg_get_functiondef` guardado. Os md5 conferiram com os originais (`ee2e3b2e`, `29e39014`, `47744a97`) e as permissões (ACL) ficaram iguais às da `ensaiodeploye`.

## Ensaio completo (base nova `ensaiodeploye3`)
- Preparo: `pg_dump` do `postgres` → `CREATE DATABASE ensaiodeploye3 OWNER postgres`, rodado a partir da `ensaiodeploye` e não do `postgres` → `pg_restore` (os 2 erros de FK esperados, de `ocs_etiqueta_itens`) → `--preparar` OK.
- `./ensaio.sh ensaiodeploye3`: **exit 0**, "ENSAIO DO BANCO: TUDO CONFERE".
  - Rodou no HEAD `e73a2de6`, com os pins íntegros.
  - A ida inteira levou 44,0 s, e só as migrations somaram 1,70 s.
  - O portão `janela` deu "OK: PONTO DE PARTIDA CERTO".
- A saída está em `savepoints/deploy-e/kit/ENSAIO-SAIDA-final2.txt`. O `ENSAIO-SAIDA.txt` e o `ENSAIO-SAIDA-final.txt` ficaram intactos (sha256 conferido antes e depois).
- Faxina feita: `ensaiodeploye3` apagada; as pastas de backup e do gerar-estados em `$TMPDIR` e o dump do scratchpad foram removidos. Não ficou processo nem sessão aberta.

## Preocupações
1. **Regra quebrada no começo:** usei `psql` só de leitura no banco `postgres` 2 vezes antes de perceber a regra (`select version()`, `show supautils.policy_grants`, `pg_roles`/`pg_settings`, o dono de `realtime.messages`, `pg_input_is_valid('{','jsonb')`). Nada foi gravado. Depois disso, o `postgres` só foi lido por `pg_dump`.
2. **O SITE_REF mudou** de `548c8557` para `e658713f`, porque `supabase/consultas/` está dentro da árvore do site. Desde `548c8557` só o `seg_b_passo0.sql` mudou nessa árvore (`git diff --stat`). Mesmo assim, o portão do site em modo ensaio (seções 9–11 do kit-report) foi feito no ref antigo. Quem coordena decide se repete o `./portao-site.sh` em ensaio. O `kit-review.md` e o `kit-report.md` ainda citam `548c8557`.
3. **Os `.sh` vão para nova revisão Opus.** Só mudou o `passo0.sh`: o bloco PRE-IDA e as funções `anota_pare` e `e2_linhas_problema`. Nenhuma migration, rollback, `src/`, `lib-kit.sh` ou `ida.sh` mudou.
4. **Não testado:**
   - O caminho `policy_grants` com o valor real da produção. Não sei se lá o `postgres` vê `supautils.policy_grants` em `pg_settings`. Se não vir, a 713 diz `ausente` e a 707 continua PARE-RT, com a decisão do coordenador.
   - O caminho de Postgres anterior ao 16 (sem `pg_input_is_valid`). Por construção dá falso, mas não foi rodado.
   - O caso "seg_b com erro de SQL e a e2 rodando depois". O código anota o motivo e segue, mas não foi rodado.
5. A linha do veredito do seg_b aparece 2 vezes quando dá PARE (pelo filtro de estados e pela `segb_ultima`). Isso já acontecia antes e é só visual.
6. **Fora do escopo** (1 linha): o cabeçalho da 999000 diz que o `tenant_module_enabled` tem `75cd1040…`, e a 20261103148000 diz `ddd46592…`. Na `pre_dep` o seg_b só confere se ela existe. Pode ser outra diferença de texto entre a cópia e a produção, sem efeito no Passo 0.

## Conferências finais
- Nenhum teste em `tests/` lê `seg_b_passo0.sql` ou `passo0.sh` (grep sem resultado): a suíte não muda.
- Quando a ida chama o `passo0.sh` (`ida.sh:162`), a falha aparece pelo `mostra_falha_passo0` (`lib-kit.sh:603`). Ele mostra as últimas 40 linhas e TODAS as linhas com PARE (até 30), então a lista de motivos chega inteira.
- O `README.md` do kit não descreve a regra da 707: não há texto velho para corrigir.
- Não testado, e vem de antes desta mudança: se a saída da e2 vier sem a linha `>>> VEREDITO`, o `E2V="$(e2_veredito)"` aborta por `set -e` e `pipefail`. O resultado continua fail-closed (exit 1 com o veredito genérico), mas a lista final de motivos não sai.
