# Exportar produtos — células obrigatórias VAZIAS em vermelho (design)

Data: 10/12/2026. Origem: pedido do dono depois do 57º deploy ("ao exportar os produtos; gostaria que deixasse as células em VERMELHO as quais são obrigatórias, e os itens obrigatórios são relacionados aos itens obrigatórios em integração"). Resposta dele à única dúvida: **(A) vermelho só nas células obrigatórias que estão VAZIAS, mostrando o que falta preencher**.
Código-base: branch `exportar/vermelho-tecido-mes` = `importar/fotos-por-cor` (o que está no ar no 57º, Version ID `3e31425a…`). Irmão deste documento: `2026-12-10-exportar-tecido-por-mes-design.md` (usa a mesma infraestrutura de Excel com estilo, definida aqui).

## Intenção e por quê
O dono usa o Exportar dados para ver, produto a produto, o que ainda falta preencher antes de integrar. Hoje a planilha não diferencia o que a Integração exige do que é opcional. Com o vermelho, quem abre o arquivo vê de relance onde está o furo.

## Objetivos
1. No arquivo exportado de **Produto**, a célula fica com **fundo vermelho** quando (a) a coluna é obrigatória na Integração **da loja** e (b) a célula está **vazia**.
2. "Obrigatório" = exatamente o que a Integração considera obrigatório (campo marcado na configuração da loja e que não é opcional).
3. Um checkbox no diálogo Configurar liga/desliga o destaque (ligado por padrão).

## Não objetivos
- Tecido, aviamento, insumo (não têm relação com a Integração).
- Prévia e Visão Geral na tela com o mesmo vermelho (a lista de obrigatórios criada aqui serve para isso depois; fora desta entrega).
- Cor em CSV (impossível: CSV não guarda formatação).
- Mudar a regra da Integração, validar formato de valores ou bloquear a exportação por falta de dados.

## Anti-objetivos (falha mesmo que "funcione")
- Pintar o que a Integração não cobra, ou deixar de pintar o que ela cobra (a regra tem de bater com a dela).
- Pintar `preco_custo` para quem não pode ver custo (a célula vem vazia por permissão, não por falta de dado); idem qualquer outra coluna que o core de produtos mascara por permissão.
- Pintar `cor_base` na linha-pai / nível 1 (vem nula por construção; só a linha de cor tem valor).
- Trocar sem aviso o formato do que as pessoas baixam hoje (1 nível = CSV): por isso o checkbox e o aviso de que sai em Excel.
- Mexer em `_exportar_produtos_core` (640 linhas, md5 pinado em testes e kits de deploy).

## Fatos verificados no código (10/12/2026)
- Exportar dados: `ExportarDados.tsx` (modos "exportar" e "visao-geral"), driver `drivers/produto.tsx` → RPC `exportar_produtos` → `_exportar_produtos_core` (7 args, migration vigente `20261226100000_exportar_lancamento.sql`, md5 pós `d98c7e58…`). Retorno `{colunas, total, niveis}`; cada linha é objeto com os campos pedidos (vazio = JSON null) e chaves `_*` de meta (nível 1: `_modelo_id,_rev,_origem,_integracao_estado,_keywords_proprio`; linha de cor do nível 2: `_variante_ordem,_cq_id`; linha-pai do nível 2: nenhuma `_*`).
- Arquivo: `src/lib/integracao/export.ts` (`montarMatriz` pura; `baixarExport` decide `abas.length===1 ? ".csv" : ".xlsx"` na linha ~94). Biblioteca: SheetJS `xlsx@0.18.5`, que **não grava estilo de célula**. Nada no repo estiliza Excel. `xlsx` é importado de forma estática em 5 arquivos de `src/` (`export.ts`, `import/parse.ts`, `import/template.ts`, `relatorio/exportar.ts`, `dashboard/relatorio/DocumentoAcoes.tsx`) e há testes que o mockam (`export-arquivo`, `export-parametrizado`, `exportar-erro-campo`, `exportar-tecido-colunas`, `documento-acoes`).
- Regra de obrigatório da Integração (só no servidor, `_integracao_retrato_core`, `20261220100000_integracao_tecav.sql:356-650`): linha do produto tem "falta" quando o valor é NULL e o campo **não** está em `_integracao_opcionais()` (= `colecao, categoria_tecido, linha, subcategoria_tecido, aviamentos`); só entram campos **marcados** em `integracao_config.campos` da loja (`_integracao_cfg(tenant)`; linha ausente = `_integracao_padrao()`); `foto` e `aviamentos` são pulados na linha do produto; `cor_apelido` nunca gera falta; `_integracao_num` trata número ≤ 0 como NULL (o export já emite null nesses casos).
- 20 chaves da Integração têm coluna no Exportar de produtos: nome, ref_sku, preco_anterior, preco_venda, peso, ncm, preco_custo, cor_base, cor_apelido, tamanho, titulo, descricao, keywords, metatag, comprimento, largura, altura, colecao, categoria_tecido, linha. Sem coluna: foto, subcategoria_tecido, aviamentos. `tamanho` só existe no nível 3, que a tela não oferece.
- O export emite o valor **efetivo** (título herdado, keywords com padrão da loja, preço anterior automático, metatag = descrição) igual ao retrato da Integração. Divergências: `preco_custo` sai NULL para quem não vê custo; `ref_sku` no nível 2 é o SKU até a cor.
- Quem só tem a permissão `exportar_dados` **não** consegue ler a configuração da Integração (`integracao_config_ler` dá 42501; os helpers `_integracao_*` têm EXECUTE revogado de authenticated). O portão do Exportar é `_exportar_exige()`.
- `_exportar_produtos_core` já chama internos revogados (`_integracao_extras`, `_modelo_automaticos`, `_pode_ver_custos`…): uma função nossa, DEFINER, pode chamar `_integracao_cfg` e `_integracao_opcionais`.
- O driver de produto copia só `colunas/total/niveis` da resposta; chave nova no topo do JSON seria descartada. Vários testes fixam os argumentos da RPC com `toEqual`.

## Abordagens consideradas
**Como obter a lista de obrigatórios**
1. **(escolhida) Função nova e pequena `exportar_obrigatorios()`** que devolve só as chaves de coluna obrigatórias para o usuário. A célula vazia é decidida no front, olhando o que já está na linha. Não toca no core de produtos; é isolada e fácil de testar e de desfazer.
2. Marcar a falta linha a linha dentro do core (`_faltas` por linha): descartada. Redefinir o core invalida md5 de testes e kits, e o payload cresce.
3. Reusar `integracao_previa`/`faltas`: descartada. Exige permissão de Integração, a falta é por produto (não por célula) e mistura regras que não são de célula (SKU desatualizado, foto, espelho PA/PI).

**Excel com estilo**
1. **(escolhida, sujeita ao spike T0) Trocar `xlsx` por `xlsx-js-style`** (fork do SheetJS com `cell.s`) via **alias de pacote npm** (`"xlsx": "npm:xlsx-js-style@…"`): uma cópia só no bundle, nenhum import nem `vi.mock("xlsx")` muda.
2. Fallback: usar `xlsx-js-style` só em `export.ts` (duas cópias; custa Worker/bundle e exige ajustar os mocks).
3. `exceljs`: descartada (muito mais pesada e API diferente: reescreve o export e os testes).

## Desenho
### Banco — 1 migration, só funções, sem trava de tabela
`supabase/migrations/20261228100000_exportar_obrigatorios.sql` + `supabase/rollback/…_down.sql`.
- `_exportar_obrigatorios_core(_tenant uuid) RETURNS text[]` (EXECUTE só `service_role`) e wrapper `exportar_obrigatorios() RETURNS text[]` (STABLE, SECURITY DEFINER, `search_path=public`; `v_tenant := _exportar_exige()`; GRANT `authenticated`/`service_role`, REVOKE PUBLIC/anon). Padrão wrapper + `_core` (invariante 9).
- Regra: `_integracao_cfg(tenant).campos` **menos** `_integracao_opcionais()` **menos** `{foto, aviamentos, cor_apelido, tamanho}` (os dois primeiros não têm coluna; `cor_apelido` a Integração nunca cobra; `tamanho` não é oferecido) **menos** `preco_custo` se o usuário não pode ver custo (mesmo teste do core de produtos) **e menos qualquer outra coluna que o core mascara por permissão** (o construtor enumera lendo o core). Devolve na ordem do layout da Integração.
- A ida confere que as 2 funções **não existem** antes e grava o md5 depois (kit de deploy do mesmo molde das fotos por cor). `_down` = DROP das 2. Banco ANTES do site (site novo + banco velho: o Baixar com destaque dá erro visível).

### Front
- **Spike T0 (descartável, antes de tudo):** provar que o alias `xlsx → xlsx-js-style` instala, que Vite e Vitest resolvem, que `aoa_to_sheet`/`writeFile({rawNumbers:true})` continuam iguais e que `cell.s` com preenchimento sai no arquivo (ler de volta com `cellStyles`). Medir o Worker e o bundle antes/depois. Se o alias falhar, cair no fallback 2 e registrar a decisão no ledger.
- `export.ts`: `baixarExport(..., opts.destacar?: { obrigatorios: ReadonlySet<string> })`. Nova função pura `celulasEmFalta(linhas, campos, obrigatorios)` devolve as posições (linha, coluna) a pintar; `baixarExport` cria a célula vazia (`{t:"s",v:""}`) quando preciso — `aoa_to_sheet` não cria célula para null, então sem isso o estilo não aparece — ajusta `!ref` e aplica preenchimento sólido vermelho (constante nomeada). Cabeçalho (linha 1) não é pintado.
- **Célula vazia** = `null`/`undefined`/`""`/só espaços. (Número ≤ 0 já chega `null` do servidor.)
- **Regras por tipo de linha:** `cor_base` só conta nas linhas que têm `_variante_ordem` (linha de cor). **`ref_sku` só conta fora das linhas de cor** (nível 1 e linha-pai do nível 2, onde é a REF do produto): na linha de cor o export calcula o SKU até a cor ao vivo (`_sku_resolver`, sem tamanho) e ele fica vazio por falta de sigla da cor ou por loja "Sem formato", sem que a Integração cobre nada (ela confere os SKUs **gravados por tamanho** em `modelo_skus`); pintar ali daria falso alarme. As demais chaves contam em toda linha (inclusive a linha-pai e as linhas de cor repetindo o valor do produto — a célula realmente está vazia). Linhas "1 por serviço" seguem a mesma regra. **Limite assumido e dito ao dono:** SKU por tamanho gravado vazio (que a Integração cobra) não aparece em vermelho, porque o Exportar não oferece o nível Tamanho.
- **Ponto de extensão de estilo (compartilhado com o tecido por mês):** `baixarExport` ganha um ponto genérico para estilos **por célula e por linha** (preenchimento, negrito) calculados por funções puras de cada recurso, mais um módulo único de constantes de cor (`src/lib/integracao/export-estilo.ts`: vermelho de falta, cor da variante, negrito de total). O vermelho é o primeiro usuário; o tecido por mês pluga depois. O formato exato do ponto de extensão fica com o construtor; exigência: nenhum estilo é decidido dentro de `baixarExport` por tipo de recurso.
- Com `destacar`, o arquivo **sai sempre em `.xlsx`**, mesmo com 1 aba (CSV não tem cor).
- **UI** (`ExportarDados.tsx`, diálogo Configurar; só tipo Produto e só modo "exportar"): checkbox "Destacar em vermelho o que falta preencher (obrigatórios da Integração)", ligado por padrão, preferência por usuário (`useUserPref("export", prefScreen, "destacar", …)`; ausente = ligado), com aviso curto "o arquivo sai em Excel (.xlsx)". O botão Baixar busca `exportar_obrigatorios` antes de montar o arquivo; se a busca falhar, **erro visível e nada é baixado** (não baixar sem vermelho fingindo que está tudo certo).
- Peso: medir o Worker antes/depois (hoje 2532 KiB gzip; limite 3072; portão para em 2900). Se subir mais que ~60 KiB, tornar o import do Excel dinâmico (só no clique).
- Armário (CSV) e os outros tipos não mudam.

### Testes
- Unit: `celulasEmFalta` (null, "", espaços, 0 numérico, texto "0", `cor_base` linha-pai × linha de cor, coluna não obrigatória nunca pinta); `baixarExport` com `destacar` escreve `.xlsx`, a célula vazia obrigatória tem preenchimento vermelho (ler de volta), a não obrigatória não tem, o cabeçalho não tem; sem `destacar` tudo igual a hoje (CSV de 1 nível). Atualizar os mocks do Excel se o spike cair no fallback.
- Integração (banco local, txn revertida): a função devolve o conjunto certo com a configuração padrão, com campos desmarcados, com `foto` marcada (não aparece), para usuário sem permissão de custo (sem `preco_custo`), loja sem linha de configuração (usa o padrão); ACL (`anon` sem EXECUTE; `_core` só `service_role`); **paridade com a Integração**: para um produto com `ncm`, `peso`, `titulo` e REF vazios, as chaves que a Integração lista em `faltas` e que têm coluna no export ⊆ `exportar_obrigatorios()` ∩ células vazias do export; e o caso de divergência conhecido (loja "Sem formato", ou cor sem sigla, com SKUs por tamanho gravados): nenhuma célula `ref_sku` de linha de cor é pintada.
- Anti-drift: lista de chaves excluídas no SQL ≡ constante no TS (se houver).

### Deploy e volta
1 migration (banco antes do site), 1 dependência trocada, 1 checkbox. Entra no **mesmo deploy** do tecido por mês (regra de deploy em lote). Volta: site primeiro, depois o `_down` (DROP das 2 funções). Nenhum dado gravado.

## O que o dono já decidiu
- Obrigatório = o da Integração; vermelho só nas **vazias** (A).
## O que assumi (o dono corrige antes do código)
- Só no Exportar de Produto; checkbox ligado por padrão; com ele ligado o arquivo sai em Excel; erro na busca da lista = não baixa; prévia/Visão Geral ficam para depois; uma única nuance de cor (vermelho de preenchimento) para tudo.
- `ref_sku` não é pintado nas linhas de cor (ver acima) e o SKU por tamanho não aparece (o Exportar não tem esse nível).
- Um ponto de extensão genérico de estilo (célula/linha) em vez de código só para o vermelho, porque o tecido por mês, no mesmo deploy, também precisa pintar linha e pôr negrito.

## O que fica para o construtor
Tom exato do vermelho (constante); textos finais em PT-BR do checkbox e do erro; posição do checkbox no diálogo; enumerar no core de produtos tudo o que é mascarado por permissão; escolha final entre alias e fallback (decidida pelo spike, com evidência); cobertura de teste dos mocks do Excel.
