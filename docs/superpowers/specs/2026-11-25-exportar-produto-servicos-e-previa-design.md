# Exportar dados › Produto — serviços em linhas + UI da prévia (ordenar/congelar/separador/largura) + prefs por usuário — Design

**Data:** 25/nov/2026 · **Frente:** aba lateral "Exportar dados", tipo Produto (2ª leva de melhorias) · **Branch:** `feature/plan-tecido-a1`
**Tipo:** arquitetural (banco: redefine `_exportar_produtos_core` — novo eixo de expansão por serviço; front: UI da prévia + prefs).
**Base:** Exportar fluxo NO AR da leva anterior (migration `20261213100000`, md5 do `_core` = `cfc482d7`). Esta frente redefine o `_core` de novo.
**Fora desta spec (frente própria, DEPOIS — deploy único no fim junto):** #1 editar os dados do produto na prévia gravando no banco (tela de edição por permissão) — brainstorm/spec dedicada.

## 1. Problema e objetivo
A leva anterior entregou os campos de fluxo, mas (a) os serviços saíram achatados numa coluna só; o dono quer **1 linha por serviço, com o valor de cada**; e (b) a prévia é uma tabela rígida — o dono quer **ordenar as colunas**, **congelar a 1ª linha e colunas à escolha**, **linha separadora entre colunas** e **largura ajustável por coluna**, tudo **salvo por usuário**.
Sucesso = o gestor vê/baixa os serviços detalhados por linha e organiza a tabela do seu jeito, e essa organização persiste entre sessões.

## 2. Decisões do dono (travadas)
| # | Decisão |
|---|---------|
| 1 | **Serviços = 1 linha por serviço** (reverte o achatamento da leva anterior, que FICA em paralelo). |
| 2 | 4 colunas próprias **marcáveis no catálogo**: `servico_nome`, `servico_fornecedor`, `servico_valor`, `servico_status`. Marcar QUALQUER uma faz o produto **expandir** em 1 linha por serviço. Nenhuma marcada = 1 linha por produto (como hoje). |
| 3 | Nas linhas de serviço, as **outras colunas repetem os dados do produto** (cada linha autônoma, boa para planilha). |
| 4 | Os **níveis 1/2/3 (produto/cor/tamanho) NÃO influenciam** os serviços — serviço é do PRODUTO. A expansão de serviço é **ortogonal**: aplica-se na linha do **pai** (nível 1); não multiplica por cor/tamanho. |
| 5 | `servico_valor` é **custo** → mascarado por `_pode_ver_custos()` (como os demais custos). |
| 6 | **UI da prévia:** ordenar colunas (vale também no ARQUIVO baixado), congelar 1ª linha + colunas à escolha, linha separadora entre colunas, largura ajustável por coluna. |
| 7 | **Persistência POR USUÁRIO** (campos marcados — já existe — + ORDEM das colunas + LARGURA + colunas CONGELADAS): via `useUserPref` (`user_ui_prefs`, sem tabela nova). |
| 8 | Congelar/largura/separador são só da TELA (prévia). **Ordem** vale na tela E no arquivo. |

## 3. O que já existe e é REUSADO
- **RPC** `_exportar_produtos_core` (migration `20261213100000`): catálogo-whitelist + pré-cargas + CASE do pai + loops de variante. A pré-carga `v_servicos` já traz `linhas` por serviço? NÃO — hoje traz só agregados (nomes/total). Precisa de uma pré-carga de **lista de serviços por modelo** (`_modelo_mo_resumo_core` já devolve `linhas[]` com nome/valor/aprovado/empresa_nome — reusar).
- **Expansão de linhas**: o `_core` já expande o pai em filhas por cor/tamanho (níveis 2/3). O novo eixo de serviço é um **loop adicional** no nível do pai.
- **Front** `ExportarDados.tsx`: `<Table>` (shadcn) para a prévia; `useUserPref("export", prefScreen, key, string[])` para prefs por usuário; `baixarExport` para o arquivo. `camposComuns`/`camposVariante` por `soVariante`.
- **Máscara** `_pode_ver_custos()`.
- **Prefs**: `useUserPref(scope, screen, key, initial: string[]) → [string[], setter]` (valores sempre `string[]`, salvos no banco + espelho localStorage).

## 4. Serviços em linhas (banco)
### 4a. Catálogo (front + v_catalogo SQL) — 4 chaves novas, `soVariante:false`
| key | rótulo | fonte / valor |
|-----|--------|---------------|
| `servico_nome` | Serviço | `categorias_terceirizado.nome` (NULL→"Geral (legado)") |
| `servico_fornecedor` | Serviço — fornecedor | `empresas.nome_fantasia` (ou "—") |
| `servico_valor` | Serviço — valor (R$) | `modelo_servico_mo.valor` · **CUSTO → mascarado** |
| `servico_status` | Serviço — status | aprovado→texto (aprovado/pendente/reprovado) |

### 4b. Expansão (novo eixo, ORTOGONAL aos níveis)
- Se NENHUMA das 4 chaves de serviço está em `_campos`: comportamento idêntico ao de hoje (1 linha de pai + filhas de cor/tamanho conforme níveis).
- Se ALGUMA está em `_campos`: para cada modelo, a linha do **PAI** vira **N linhas** (uma por serviço do produto, ordenadas por nome; produto sem serviço = 1 linha com as 4 colunas de serviço vazias). As colunas NÃO-serviço **repetem** os dados do produto (decisão 3). As colunas de serviço só preenchem na expansão (são `ELSE NULL` fora dela, como cor/tamanho hoje).
- **Interação com níveis 2/3**: decisão 4 diz que serviço é do produto e não multiplica por cor/tamanho. Então: a expansão de serviço vale na linha do **pai (nível 1)**. As linhas de **cor/tamanho** (níveis 2/3) continuam como hoje, com as 4 colunas de serviço **vazias** (serviço não é por cor). Ou seja: nível 1 pai → N linhas de serviço; níveis 2/3 → linhas de variante sem serviço. (Isto evita o produto × cor × tamanho × serviço — decisão 4.)
- Fonte: pré-carga `v_servico_linhas jsonb` = `{modelo_id::text: [{nome, fornecedor, valor, status}]}` a partir de `modelo_servico_mo`+joins (reusa o shape de `_modelo_mo_resumo_core.linhas`), só quando alguma chave de serviço ∈ `_campos`. `servico_valor` mascarado por `_pode_ver_custos()`.

### 4c. Banco — migration `supabase/migrations/20261214100000_exportar_servico_linhas.sql`
- `CREATE OR REPLACE _exportar_produtos_core` (assinatura IDÊNTICA; grants/IDOR/pós-condição intactos):
  - `v_catalogo` += 4 chaves de serviço.
  - pré-carga `v_servico_linhas` (condicional).
  - no nível do pai: se há chave de serviço marcada, emitir N linhas (loop sobre `v_servico_linhas -> modelo`), cada uma = o `v_pai` base + as 4 colunas de serviço daquela linha; senão, 1 linha de pai como hoje.
  - `servico_valor` mascarado.
- Rollback devolve o corpo da `20261213100000` (md5 `cfc482d7`). Guarda md5 (marcador).
- Só catálogo (CREATE OR REPLACE) — não prende auth/storage. Banco antes do site.
- Anti-drift front×SQL (do produto) atualizado para as 4 chaves novas.

## 5. UI da prévia (front puro) — `ExportarDados.tsx` (+ componentes)
- **Ordenar colunas (decisão 6/8):** um controle para reordenar as colunas (arrastar o cabeçalho, padrão `@dnd-kit` horizontal, OU setas ←→ por coluna). A ordem vale na prévia E no arquivo (`baixarExport` recebe as colunas na ordem escolhida; a RPC já aceita `_campos` em qualquer ordem — o `_core` hoje REORDENA pelo catálogo, então: ou o `_core` passa a respeitar a ordem de `_campos`, ou o front reordena as colunas da resposta na montagem do arquivo). **Decidir no plano:** preferir o front reordenar (menor toque; não mexe no `_core` de novo).
- **Congelar 1ª linha (decisão 6):** `position: sticky; top: 0` no `<thead>` (sempre ligado).
- **Congelar colunas à escolha (decisão 6/7):** o usuário marca quais colunas ficam fixas à esquerda (`position: sticky; left: …`); persiste por usuário.
- **Linha separadora entre colunas (decisão 6):** borda vertical entre colunas (`border-r` nas células) — toggle simples ou sempre on (decidir no plano; provavelmente sempre on + classe).
- **Largura ajustável por coluna (decisão 6/7):** arrastar a borda do cabeçalho para redimensionar; persiste por usuário.
- **Persistência (decisão 7):** novas prefs `useUserPref("export", prefScreen, "ordem", [])` (array de keys na ordem), `"largura"` (array `"<key>:<px>"`), `"congeladas"` (array de keys). Campos marcados já persistem (`"colunas"`). Tudo `string[]`.

## 6. Verificação
- **Integração (cópia local):** `exportar_produtos` com as 4 chaves de serviço → produto com 2 serviços vira 2 linhas de pai (dados repetidos), cada uma com nome/fornecedor/valor/status; produto sem serviço = 1 linha com serviço vazio; `servico_valor` mascarado sem permissão; níveis 2/3 não multiplicam serviço. Campo inválido → `exportar_campo_invalido`. md5 novo nos testes de md5 (como na leva anterior).
- **Unit:** catálogo front ganha as 4 chaves (anti-drift front×SQL); montagem do arquivo respeita a ORDEM escolhida.
- **Front/prévia:** build + tsc; prévia 5190 — reordenar colunas (reflete no arquivo), congelar linha+coluna, separador, largura; recarregar e confirmar que ordem/largura/congeladas/campos persistem por usuário.

## 7. Segurança / limites
- Injeção fechada (whitelist `v_catalogo`; valores por agregação/`to_jsonb`); IDOR (pré-cargas por `_tenant`). `servico_valor` mascarado no servidor.
- Expansão por serviço aumenta linhas (produto × serviços) — sem teto novo além do atual; serviços por produto são poucos.

## 8. Entregas / fora de escopo
- **Esta:** 4 colunas de serviço em linhas + UI da prévia (ordenar/congelar/separador/largura) + prefs por usuário.
- **Fora (frente própria, por último, mesmo deploy):** #1 editar dados do produto na prévia gravando no banco (ver/editar por permissão) — brainstorm/spec dedicada.

## 9. Riscos / limites aceitos
- Expansão de serviço no nível do pai, ortogonal a cor/tamanho (decisão 4): num export com níveis 2/3 + serviço, o produto tem linhas de pai (uma por serviço) E linhas de cor/tamanho (sem serviço) — o dono quis assim ("níveis não influenciam").
- Ordem das colunas: preferir reordenar no front (não redefinir o `_core` só para isso).
- Redimensionar largura por arrastar é UI delicada; se custar muito, um input numérico de largura por coluna é fallback aceitável (decidir no plano).
