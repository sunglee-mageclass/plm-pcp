# Re-revisão Opus do KIT do Deploy E (70º), antes de rodar em produção (28/dez), rodada 2

Regras lidas: `PLM + Criação/.claude/equipe/projeto.md` (na pasta pai; na worktree não há `.claude/equipe/`). `revisor-forte.md` não existe. A lente React não se aplica: o kit é bash/SQL e não tem tela.

**Escopo:** `git diff b777b501..8bd66d02 -- savepoints/deploy-e/kit docs/regras/deploys-e-volta.md`.
- Os `.sh` só mudaram em `96895c70`. De `96895c70` a `8bd66d02` só entrou o `ENSAIO-SAIDA.txt`. `supabase/`, `pins.txt` e `passo0.sql` não mudaram desde `b777b501`.
- **Os `.sh` não são pinados.** Este veredito vale para os scripts de `96895c70` (iguais aos de `8bd66d02`; os `.sh` da worktree estão limpos). Qualquer mudança num `.sh` depois disso pede nova revisão do trecho.

## Veredito para rodar em produção: **APROVA**
- Não há nada CRÍTICO nem IMPORTANTE.
- O IMPORTANTE 1 da rodada 1 está corrigido nos dois lugares, sem nenhum caminho novo de gravação: o código novo só acrescenta `pare`/`die`, e a consulta roda com `default_transaction_read_only=on`.
- Os 5 MENORES da rodada 1 foram tratados. Sobram 5 MENORES (abaixo), que não abrem nova rodada; o M1 é efeito colateral da correção do antigo MENOR 3.

## Achados

### CRÍTICO
Nenhum.

### IMPORTANTE
Nenhum.

### MENOR (não abre nova rodada)

**M1. Retomada INESPERADO com `--desfazer-acerto` pode travar o kit (sem gravar nada)**
- **Onde:**
  - `volta.sh:61-62`: o plano da retomada sai das linhas `feito`;
  - `volta.sh:107-117`: o desfazer roda sempre que `acerto_bkp_linhas` > 0;
  - `volta.sh:41-46`: a opção agora é obrigatória na retomada.
- **Cenário:**
  1. A volta começa no MEIO da ida, na posição 25 ou depois, com o acerto já gravado e com `--desfazer-acerto`.
  2. O desfazer grava. O `999760_down` grava e apaga `_e2_grade_acerto_desfazer()`.
  3. A conexão cai no COMMIT, antes de `feito 999760` (`volta.sh:81`).
  4. A retomada sai em INESPERADO, porque a volta começou no meio e os estados intermediários não estão no `estados.tsv`. Ela segue as linhas `feito`, sem `999760`. `acerto_bkp_linhas` (`passo0-modelo.sql:87`, `passo0.sql:697`) é um `count(*)` de TODAS as linhas da `_bkp_e2_grade_acerto`, inclusive as já desfeitas, e a tabela fica. Por isso o valor segue > 0 e o kit chama o desfazer de novo, mas a função já não existe.
  5. O erro (42883) cai em "erro fora de…" (`lib-kit.sh` `roda_funcao_kit`) e o kit para.
  6. Toda retomada repete o mesmo `die`. Sem a opção, a checagem nova recusa.
- **Efeito:** fail-closed (nada grava), mas só o coordenador destrava, editando o `volta-em-andamento.txt`.
- **É efeito colateral da correção do antigo MENOR 3.** Antes de `volta.sh:41-46`, retomar SEM a opção era a saída desse beco; agora a checagem recusa. Continua MENOR: não grava nada e só acontece se a conexão cair no COMMIT.
- **Correção curta:** gravar `feito desfazer` no arquivo de andamento logo depois do `roda_funcao_kit` e pular o desfazer na retomada. Outra saída: pular o desfazer com aviso quando a função não existe (com a opção COM obrigatória, o desfazer já rodou antes do `_down`).

**M2. A volta não anula o marcador `site-no-ar-conferido.txt` (risco 4b)**
- **Onde:**
  - `chave.sh:35-38` confere só `modo`, `alvo` e `versao_no_ar`;
  - `portao-site.sh:73-77` grava também `pins_txt_sha256` e `head`, mas ninguém os compara.
- **Conferido:** depois de volta e nova ida, o site fica no 69º, e a chave dá PARE (`confere_site_novo_no_ar`, `lib-kit.sh:836`). Um `wrangler deploy` novo gera outro Version ID e também dá PARE até rodar o `--no-ar`.
- **Furo que resta:** alguém reativa À MÃO a versão antiga V1 (`wrangler rollback V1`), em vez de portão + deploy, depois de o `SITE_REF` ter mudado por causa da volta. A chave passa com o site velho.
- **Por que é MENOR:** exige sair do roteiro do kit. E V1 foi conferido como site do Deploy E.
- **Correção curta:** o `volta.sh` renomeia o marcador (`.anulado-<data>`) no passo do site. Ou o `chave.sh` exige `head` e `pins_txt_sha256` iguais aos de agora.

**M3. A opção do desfazer só é conferida em VOLTANDO/INESPERADO (`volta.sh:41`), e o aviso do `volta.sh` não mudou**
- **Conferido:** o caso grave (a opção trocada depois que o `999760_down` apagou a função) está FECHADO.
  - O `estados.tsv:8-9` (e as colunas seguintes) marca `_bkp_e2_grade_acerto` como AUSENTE em 0..24 e presente em 25..66.
  - Logo, depois do `999760_down` o banco nunca é relido como MEIO-IDA/POS-IDA, e a checagem sempre vale.
- **Resíduo, só de texto:**
  - Volta a partir da posição 25 COM a opção: o desfazer grava e o `999760_down` dá 55P03 três vezes. O banco segue na posição 25 (MEIO-IDA). Uma retomada SEM a opção é aceita e imprime "NÃO é desfeito" (`volta.sh:73`), embora já tenha sido. Inofensivo: a função ainda existe e o dono pediu o desfazer.
  - O aviso de `volta.sh:73` ainda não diz que, sem a opção, depois do `999760_down` não dá mais para desfazer. O README:39-40 já diz. Era a 2ª metade do antigo MENOR 3.

**M4. Textos**
- (a) `README.md:116` (obrigação 9): "as linhas 'Kit da parte (b)' apontam para este kit". Esse texto não existe mais em `deploys-e-volta.md` (hoje é "Kit do Deploy E (todas as partes)", linha 179): mesma espécie de referência morta do antigo MENOR 4. A linha é anterior a esta rodada.
- (b) O `trava_mig` da 993000 (`ida.sh:64`) não cita `tenants` (SHARE ROW EXCLUSIVE) nem `tenant_config_obrig_permitidos` (`travas.txt:3`). É detalhe: o texto já pede horário calmo.

**M5. Volta CANCELADA deixa o `volta-em-andamento.txt` com plano velho**
- **Onde:** `volta.sh:69` grava o arquivo ANTES do "Digite VOLTA" (`:75`), e o `cancelado.` não o apaga.
- **Cenário:**
  1. Uma volta começa em MEIO-IDA e é cancelada; o arquivo fica.
  2. A ida é retomada, e a posição relida depois de uma migration não bate (o Plano B do README).
  3. O `./volta.sh` acha INESPERADO e, em vez de recusar como diz o README:70-73, "retoma" o plano velho, que não inclui as migrations aplicadas depois.
- **Proteções que restam:** o plano aparece antes do `VOLTA`, e as guardas de md5 dos `_down` recusam quando uma migration posterior mexeu na mesma função.
- **Correção curta:** gravar o arquivo só depois do `VOLTA`, ou apagá-lo no `cancelado`.

### Observação de processo (não é defeito do kit)
- O `ENSAIO-SAIDA.txt` da worktree está MODIFICADO e sem commit: um ensaio novo em `ensaiodeploye2` no HEAD `8bd66d02` o regrava (+32/−315 linhas).
- Se ele for commitado assim, somem as seções 12–16, que são a única prova da retomada do meio, da repetição por 55P03 e do PARE do IMPORTANTE 1.
- Antes do commit, reanexar as seções 12–16 (de `8bd66d02`) ou refazê-las.
- As citações abaixo são de `git show 8bd66d02:…`.

## O que conferi (por item do pedido)

**1. Correções da rodada 1**
- **IMPORTANTE 1: corrigido.**
  - **Passo 0:** `passo0.sh:116-118`, no bloco PRE-IDA, depois de conferir o rc do psql (`:110`) e o veredito (`:112-115`). `pare` = exit 1, e `ida.sh:162` faz `die` ("Nada foi aplicado") antes do backup, do site e de qualquer SIM.
  - **Acerto:** `ida.sh:137-140`, ANTES da linha 22 (`:141`), do `REESCREVE-PRECO` (`:146`) e do `SIM` (`:153`). A retomada a partir da posição 25 passa de novo pelo `acerto_e2` (a chave seguinte é a 999801, `ida.sh:224-225`).
  - **Colunas:** `e2_grade_passo0.sql:490,493` (`parte|n|contagem|pa|pi|nota`). `n_igual` fica na coluna `pa` (`$4`), e a nota `ok` só sai com `n_igual = 4`. Nenhum outro caminho chama `_e2_grade_acerto_rodar` (grep).
  - **Saída:** não há `local x=$(…)` nas capturas, e `[ … ] || pare/die` não engole código de saída.
- **MENOR 1:** `README.md:15-17`: "1,5 a 3 s por tentativa, até 3 vezes, 6 s entre elas", igual aos `lock_timeout` das migrations (1500ms; 3s na 801/803–808).
- **MENOR 2:** os textos do `trava_mig` (`ida.sh:61-77`) e a tabela do README (`:45-56`) batem com o `travas.txt` para 996000, 999700, 999730, 999755, 999760, 999801–999808. A 999802 virou "catálogo". Ressalva só no M4b.
- **MENOR 3:** `README.md:39-40`, mais a opção gravada em `volta.sh:69` e conferida em `:41-46`. O resíduo está no M3.
- **MENOR 4:** `deploys-e-volta.md:186` foi reescrito sem a referência. O resíduo está no M4a.
- **MENOR 5:** o plano B está em `README.md:70-73`.

**2. `e2_5a_linha1()` (`lib-kit.sh:911`) é fail-closed**
- O erro do psql é barrado ANTES, em `passo0.sh:110` e `ida.sh:132` (`ON_ERROR_STOP=1`, rc conferido). Função ausente:
  - `_imp_custo_landed` ou `_integracao_campo_travado` são chamadas direto na parte 5, então a consulta inteira falha e dá rc ≠ 0;
  - as 2 `_recomputar_*` só entram no `to_regprocedure` da CTE `fm`, então dão `n_igual` < 4.
  
  Nos dois casos o kit para.
- Teste sintético do awk, sem banco:

| Entrada | Saída |
|---|---|
| linha certa, alinhada | `ok` |
| linha certa, `-A` | `ok` |
| `n_igual=3` | PARE |
| linha ausente / saída vazia | `X` |
| nota vazia | PARE |
| `4` na coluna errada (`pi` ou `contagem`) | PARE |
| `4.0` | PARE |
| formato expandido, csv ou tab | `X` |
| `n=01` | `X` |
| nota com tab sobrando | PARE |

- Só `4` + `ok` na linha certa libera. Uma falha do próprio awk sob `set -e`/`pipefail` sai ≠ 0, e o trap do `passo0` imprime PARE.

**3. Retomada da volta com `desfazer_acerto`**
- `volta.sh:41-46`: com o arquivo do mesmo modo e alvo e a opção trocada, o kit dá `die` antes do plano e do `VOLTA`.
- Um arquivo antigo sem a linha não bloqueia. A linha 69 regrava a opção só fora de INESPERADO, depois da checagem.
- Ensaio 15.1 (`ENSAIO-SAIDA@8bd66d02:492-513`): a retomada SEM a opção parou com 0 `_down`, e COM a opção chegou a VOLTOU.
- O ensaio só provou o sentido "gravado COM, retomada SEM". Testei a linha 44 isolada (`bash`, `set -euo pipefail`) nos dois sentidos:
  - gravado 0 e agora 1: PARE, código 1;
  - gravado 1 e agora 0: PARE, código 1;
  - opções iguais, ou arquivo sem a linha: segue.
- O caminho INESPERADO com a opção não foi ensaiado, mas usa o mesmo bloco.

**4(a). `_down` rodado 2 vezes (janela entre o COMMIT e a linha `feito`)**
- A janela só existe na retomada INESPERADO (`volta.sh:61-62`). Em VOLTANDO o plano sai da posição relida (`:54-55`), e um `_down` já gravado não roda de novo; o 999710_down "noop" já era tratado assim.
- Os 33 arquivos do plano: 999890; 999808/807/805/804/803/802/801; 999760/755/750/740/730/720/710; 999700/600/500; 999000 e 998900 `_down_drop`; 998800…993000.
  - **Lidos inteiros fora dos corpos de função** (com os corpos `$function$` elididos): 999890, 999808, 999805, 999804, 999760, 999755, 999710, 999700, 999500, 998500, 997500, 997000, 996000, 995500, 995000, 993000, 999000 e 998900 `_down_drop`; nos 999720/730/740, a guarda e o `$pos$` inteiros.
  - **Lidos só a guarda e o `$pos$` diretos, mais varredura do resto** (busca de `IS NULL … RAISE` e de DDL solto fora das funções): 999807, 999803, 999802, 999801, 999750, 999600, 998800, 998700, 998600, 998000, 995700, 994000.
  - O único `IS NULL → RAISE` de guarda (`999600_down`) cobre 7 funções que o próprio arquivo REDEFINE, não apaga: as 3 apagadas (`_obrig_cond_*`) têm `DROP … IF EXISTS`.
  - Toda guarda aceita o md5 de ANTES e o de DEPOIS (ou neutro/recusa/anterior), por exemplo `999720_down` `NOT IN (f.depois, f.antes)`, `999808_down` `NOT IN (ida, passa-direto)`, `999600_down` (antes/depois mais os 2 especiais).
  - O DDL é `CREATE OR REPLACE`, `DROP … IF EXISTS`, `GRANT/REVOKE` ou condicional (`998700_down:439`, dentro de `IF to_regprocedure … IS NOT NULL`).
  - Não há DML executada: o único `INSERT`, na `999500_down`, está dentro do corpo de função.
  - O `$pos$` compara com o texto de antes, que a 2ª rodada mantém, e a ACL é capturada na própria guarda.
- **Conclusão:** cada `_down` aceita rodar 2 vezes, com o mesmo resultado. Cada um é uma transação só, então um RAISE nunca grava. A única exceção é a combinação `999760` + desfazer (M1), que trava sem gravar.

**4(b). Marcador do site:** ver M2. Não deixa a chave passar com site errado pelo roteiro do kit; só por reativação manual de uma versão antiga.

**5. As seções 15.2/15.3 provam o PARE**
- **15.2** (`ENSAIO-SAIDA@8bd66d02:515-523`): `ALTER FUNCTION _imp_custo_landed … COST 101` (o md5 do `functiondef` mudou: `47744a97…` → `654aed48…`). O Passo 0 sai com `VEREDITO PARE … n_igual=3` e código 1; depois de desfeito, volta a `OK e2 5a linha 1`.
- **15.3** (`:525-537`): a divergência entra depois do Passo 0, e o acerto dá `die` com código 1 na posição 25. Desfeita, `./ida.sh` retoma da 25 e chega a POS-IDA com o catálogo idêntico (6166 objetos).
- **Limites da prova:**
  - O ensaio roda com `--sim` e tem 0 linhas 'acerta'. Por isso "nada perguntado" e "o REESCREVE-PRECO não é alcançado" se provam pela ordem do código (`ida.sh:138-139` antes de `:144-153`), não pela saída.
  - O ensaio foi conduzido por um script fora do kit (`ENSAIO-SAIDA@8bd66d02:489`), mas quem executou foram os scripts do kit.

**Rodei (tudo só leitura):**
- `git diff`/`git show`/`git log` no escopo;
- `./repin.sh --check`: OK, `pins.txt` atualizado, 92 FILE e 495 EXPECT, `SITE_REF 548c8557`;
- teste sintético do awk em scratchpad;
- leitura estática dos 33 `_down`, de `estados.tsv`, `travas.txt` e `passo0-modelo.sql`.

Nada contra produção, nada em `~/.sistrama/`, nenhum banco tocado e nenhum arquivo do kit alterado.

## Perguntas ao coordenador
1. M1, M2 e M5: minha posição é NÃO mexer antes deste deploy. Nenhum grava dado nem bloqueia a ida; mexer em `.sh` não pinado pede nova revisão e novo ensaio. Para o dia, basta o coordenador saber os 3 contornos:
   - M1: se a volta travar no desfazer, acrescentar `feito 999760` ao arquivo de andamento;
   - M2: nunca reativar à mão uma versão antiga do site; sempre portão + deploy + `--no-ar`;
   - M5: apagar o `volta-em-andamento.txt` depois de uma volta cancelada.
   
   Corrigir no kit do próximo deploy.
2. Quem cuida do `ENSAIO-SAIDA.txt` sem commit (seções 12–16)?
3. Antes do 1º `./passo0.sh` real: as 4 funções da conta de preço em produção podem não ter o md5 da cópia local. Nesse caso o kit para logo no Passo 0, que é o comportamento certo, e a conta da parte 5 precisa ser refeita antes. Vale prever esse tempo no horário.
