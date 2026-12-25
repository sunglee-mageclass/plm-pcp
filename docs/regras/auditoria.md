# Auditoria global

> Leia ao mexer em: `/admin/auditoria`, `audit_log`, função nova que grava dado importante, `supabaseAdmin`, permissão `auditoria`.

No ar desde o 65º (Deploy B, 20/dez/2026); a chave do autor obrigatório (`20261231690000`) está LIGADA. Desenho e plano:
`docs/superpowers/specs/2026-12-18-auditoria-global-design.md` e `docs/superpowers/plans/2026-12-18-auditoria-global.md`. O cabeçalho de cada
migration `20261231600000..690000` é a fonte de guardas, md5 e volta.

- **Regra do dono:** toda ação (salvar, confirmar, aprovar, excluir) deixa autor e hora.
- **Como se grava:** linha gravada no lugar = gatilho `fn_audit` (tabela nova de negócio ganha o dela); função que apaga e regrava tudo = 1 registro
  da própria função (`_audit_evento_secao` ou `_audit_acao`), calando o gatilho só da tabela dela com `app.audit_silencio`.
- **Autor** = `_audit_autor()`: o login; senão o cabeçalho `x-sistrama-ator` da chave de serviço; senão "Sistema (motivo)".
- ⚠️ **Código de servidor que grava em nome de uma pessoa usa `supabaseAdminComo`** (`src/integrations/supabase/client.server.ts`), nunca o `supabaseAdmin` puro.
  Com a 690000 ligada, gravação CRÍTICA pela chave de serviço sem autor é RECUSADA (`P0001 auditoria_sem_autor: <tabela>`). Críticas
  (`_audit_critica`): baixa de estoque, usuários/papéis/permissões, pagar ou desfazer parcela, fechar/reabrir custo, preço ou lacrado.
- Crítica que não consegue registrar desfaz a gravação inteira (`auditoria_obrigatoria`); a comum segue, e a falha vai para `audit_falhas`.
- **Trocar o acesso de uma pessoa** = só `admin_trocar_acesso` (uma transação; EXECUTE só `service_role`).
- **Leitura:** a tela lê só pelas RPCs (`auditoria_listar`, `auditoria_pessoas`, `auditoria_falhas_listar`, `auditoria_registrar_exportacao`). `auditoria_falhas_listar` é SÓ do super admin. As outras 3: super admin, admin da loja
  (sem precisar da permissão) e quem tem "Ver Auditoria" (`_auditoria_pode_loja`: para quem só tem a permissão, ela vale apenas na loja atual do cadastro). Limite conhecido: a policy antiga "Auditoria: leitura admin" ainda deixa os dois admins lerem a tabela
  `audit_log` direto, sem máscara. Quem não vê custo recebe o
  valor mascarado: campo novo de dinheiro, ou número fora da lista de `_auditoria_numjson_ok`, sai oculto. Cada pessoa só vê a própria loja;
  o super admin vê tudo.
- **Permissão "Ver Auditoria" (`auditoria`)** só o super admin concede; papel nunca a carrega (mesma proteção da `integracao`).
- **Volta:** `690000_down` PRIMEIRO, depois o SITE (64º), depois o resto do banco, tudo pelo `volta.sh` de `savepoints/deploy-b-auditoria-baixa/kit/`. A `600000` fica (protege a chave) e
  nenhum registro é apagado. `_down` antigo que fixa o md5 do `fn_audit` (`20261019300000`, `20261103192000`, `20261103199000`,
  `20261231250000`) recusa enquanto a `620000` estiver viva. A `640000` aceita DOIS textos de `reprocessar_faltas_corte` (cópia local e
  produção, que só diferem em comentários).
- **Mural:** trocas, fotos de referência e aparência gravam por `_audit_acao('editou', 'Mural', 'mural_*', …)`; adesivos e vagas, pelo `fn_audit` (com o nome cru da tabela). `_auditoria_area` (REDEFINIDA pela 950000 do Mural) põe todo `mural_*` na área `planejamento`. A 991000 do Mural REDEFINE `_auditoria_numjson_ok` (a lista permitida ganha 9 chaves do Mural, 4 do adesivo e 5 das fotos, e a condição da Versão do card criado pela vaga, par `modelos` + `Versão`: nada disso é custo). LIFO: para desfazer a 650000 desfaça ANTES a 991000 e a 950000 (`mural.md`; `MD5_650_SUCESSORES` em `tests/integration/audg-sucessores-md5.ts`). `paresDaLinha` desdobra o "de"/"para" em retrato (um campo por chave); o "Histórico do produto" do card usa o mesmo desdobramento (`desdobrarRetratoDoHistorico` em `agrupar.ts`), só se o espelho local não esconderia o retrato inteiro.
- **Sucessor de `_auditoria_numjson_ok`:** quem redefinir a função parte do texto da 991000 do Mural (não da 650000, que apagaria em silêncio as 9 chaves do Mural e a Versão do card) e aceita `af1eb24268cb6096a3fa01631495b4fc` como estado de ANTES; o `_down` dele devolve o texto da 991000. Antes da correção da revisão final a 991000 tinha o texto `d5137cad461ac8190618dfecb29cc8c9` (sem a Versão): só a cópia local e a prévia o tiveram, a guarda da migration o aceita como ponto de partida e a produção nunca o teve. O kit `savepoints/deploy-mural/kit/` dá o estado da 991000 por esse md5 (`174c19ff…` ANTES, `af1eb242…` DEPOIS; outro valor, o `d5137cad…` inclusive, = PARE).
- **Campos obrigatórios (Deploy E, 998800):** REDEFINE `_auditoria_numjson_ok` pela 2ª vez (texto da 991000 + `tenant_config.obrig_colunas` e `tenant_config_obrig_permitidos.campos` no fim da lista; ANTES `af1eb242…` → DEPOIS `9f2df315…`): o mapa campo → coluna e a lista dos campos que a loja pode exigir não são custo e aparecem a todos que veem a Auditoria. `obrig_exige_envio` (booleano) fica fora da lista de propósito: o crivo só julga número, JSON e lista, e o teste de deriva exige coluna numérica/JSON/lista. Dentro do JSON liberado o crivo por NOME segue valendo: as 3 chaves `preco_*` do catálogo aparecem escondidas, entrada a entrada, para quem não vê custo. A tela e o Excel mostram o mapa com as entradas visíveis e cada escondida como "<campo> → sem permissão para ver valores" (`resumoDoMapaObrigComEscondidas` em `audit-legivel.ts`, ANTES do crivo que esconde o valor inteiro; marca fora do desenho = campo inteiro escondido, falha fechado). LIFO: o `_down` da 998800 vem ANTES do da 991000 e do `_down_drop` da 993000 (o texto novo cita a tabela e as colunas dos campos obrigatórios); nos testes `voltaObrigAuditoriaSePreciso` (`mural-helpers.ts`), `MD5_998800_SUCESSORES` (`audg-sucessores-md5.ts`) e a fila `OBRIG_FILA`. Teste próprio: `tests/integration/obrig-auditoria-valores.test.ts`.
- **Campos obrigatórios (Deploy E, 993000):** a tabela `tenant_config_obrig_permitidos` cai na área `configuracoes` pelo prefixo `tenant_config` (`_auditoria_area` não muda); quem grava a lista (super admin) e a hora saem do log da tabela, e `tenant_config.obrig_colunas`/`obrig_exige_envio` entram como qualquer coluna da config. Nada grava sem deixar autor e hora (regra da frente). Detalhe: `campos-obrigatorios.md`.

- **Testes:** `tests/integration/audg-*.test.ts`, `tests/unit/auditoria-*.test.ts`, `tests/unit/admin-cliente-ator.test.ts`.
