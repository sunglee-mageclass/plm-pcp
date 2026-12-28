# Kit único do Deploy E (70º) — relatório (TURNO 1 de N: NÃO CONCLUÍDO)

**Status: troca de turno (REGRAS §4, ~60 usos de ferramenta).** Nada rodou em produção. Passagem completa: `turnos/kit-passagem-t1.md` (mesma pasta).
Commit deste turno: `4cac03fd` (só arquivos novos em `savepoints/deploy-e/kit/`).

## Arquivos do kit (estado)
| Arquivo | Estado |
|---|---|
| `lib-kit.sh` | PRONTO (34 migrations, CADEIA de 33, volta LIFO, `arq_volta`, pins de 34 mig + 33 `_down` + 22 `_down_drop` + 2 consultas + passo0.sql + retrato.sql; base 69º `efe1d315` / `45dc2f7e`) — commitado |
| `retrato.sql` | PRONTO — foto do catálogo (só leitura) |
| `gerar-estados.sh` | PRONTO e RODADO (só ensaio) |
| `passo0-modelo.sql`, `monta-passo0.sh`, `passo0.sql`, `estados.tsv` | PRONTOS; `passo0.sql` testado na base em PRE (`cadeia_casa 0`) |
| `travas.txt`, `passos.txt` | gerados (medida real) |
| `passo0.sh`, `backup.sh`, `portao-site.sh`, `repin.sh` | cópia CRUA do molde (só nomes trocados), NÃO adaptados, NÃO commitados |
| `ida.sh`, `chave.sh`, `volta.sh`, `ensaio.sh`, `README.md`, `pins.txt`, `ENSAIO-SAIDA.txt` | a fazer |

## Como o kit sabe "onde está" (decisão deste turno)
Em vez de marcador escrito à mão por migration, o `gerar-estados.sh` anda o banco de ensaio pela cadeia inteira (ida → volta → `_down_drop`) e tira a foto do catálogo a cada passo; os 204 objetos que mudam viram o `estados.tsv` (faixas de posição × valor). O `passo0.sql` compara o banco vivo com essas faixas e diz em que posição ele está (0 = 69º; 1..33 ida; 34..66 volta). Provado no gerador: todo passo muda ≥1 objeto (o `999710_down` é o único que não muda nada: só confere, declarado), estados iguais só com o mesmo conjunto aplicado, e o fim (volta + drops) é IGUAL ao começo no catálogo inteiro. A 999800 fica fora da cadeia (estado próprio: `_bkp_` sem RLS/grant).

## Ensaio até aqui (cópia local, banco `ensaiodeploye`)
- Base limpa: dump do `postgres` + restore = só os 2 erros de FK conhecidos. Preparo: as 33 voltas + 20 `_down_drop` em LIFO puro passaram sem recusa; na base preparada `seg_b_passo0 -v momento=antes` = rc 0, veredito `OK (rodada ANTES` (PARE 0) e `e2_grade_passo0` = "OK só ANTES das partes (a) e (c): 11 funções" (= produção de hoje).
- Ciclo completo ida(34) → volta(33) → `_down_drop`(20): sem recusa; catálogo final idêntico ao inicial (fora RLS/ACL das `_bkp_`, que a 999800 não devolve, por projeto).
- Tempo da ida (sem disputa): 0,04–0,08 s por migration (~1,8 s as 34). Travas fortes até o COMMIT: 23 tabelas de login/arquivos/ao vivo em ACCESS EXCLUSIVE nas 993000, 999803, 999804, 999807, 999808 (24 na 999805); `modelos` em ACCESS EXCLUSIVE na 995700 e na 999803; `tenant_config` na 993000 e na 999700; produtos e itens de OC na 999804/999807/999808 (detalhe em `savepoints/deploy-e/kit/travas.txt`).

## Obrigações 1–9: ainda nenhuma fechada no kit (o lugar planejado de cada uma está na passagem, item "Falta"). A 6 (corvo 460000) já tem a linha no `passo0.sql` (`corvo460_citam_kanban_transicoes`; na cópia: `_auditoria_numjson_ok,salvar_config_loja`).

## Achados / dúvidas
- O brief diz "Passo 0 da E2 com `-v momento=antes|janela`": na verdade `antes|janela` é do `seg_b_passo0.sql`; o da E2 é `-v momento=pre710` (só depois da (a)/(c)). O kit vai usar cada um como está no arquivo.
- O seg_b pode dizer `OK: (b) JA APLICADA` (passa no prefixo `OK:`): o portão do kit vai exigir o texto `OK: PONTO DE PARTIDA CERTO`.
- A 993000 também segura as 23 tabelas de login/ao vivo (policy nova em `tenant_config_obrig_permitidos`): não estava nas regras como "trava forte"; vai ao README (horário calmo).
