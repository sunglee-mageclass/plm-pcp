// Integração — Manual da API (P-81 A; mockup 7f): os 9 tópicos como DADOS (a tela só desenha). Linguagem simples, para o
// dono E para o dev; sem segredos (chave fictícia). Os JSONs de exemplo são montados pela MESMA função da rota
// (montarResposta) — o manual nunca diverge do formato real.
// Release A2 (P-222 B/P-223 A/P-224 B+, dono 03/out): resposta em OBJETOS chave-valor com as variantes aninhadas no produto
// (saem `colunas`/`linhas`) e `loja=<código da loja>` obrigatório em toda chamada — comandos, parâmetros, resposta, códigos,
// FAQ e checklist atualizados; os comandos usam o código da loja ATIVA quando a tela o passa (senão um marcador).
// Release PC — pai por cor (dez/2026, spec 2026-12-16-integracao-pai-por-cor-design; mesmo endereço, `versao` segue 1): cada item de
// `produtos[]` passa a ser UMA COR do produto (o pai: SKU da loja sem a parte do tamanho) com os tamanhos em `variantes`; entra a chave
// de identificação `cor_chave` e `pagina.produtos` — identificação, formato, tabela da resposta, exemplos, FAQ e checklist abaixo.
import { CAMPOS } from "@/lib/integracao/campos";
import { tituloSublinha } from "@/lib/integracao/titulo-sublinha";
import { CAMINHO_FOTO_EXEMPLO, montarResposta, type AviamentoApi, type RespostaApi, type RespostaLer } from "@/lib/integracao/api/resposta";
import type { Bloco as BlocoGenerico } from "@/components/shared/manual/tipos";

// O motor de conteúdo-como-dados (Bloco genérico/SecaoManual) foi extraído para @/components/shared/manual (A1). Aqui o `Bloco`
// da Integração = o genérico MAIS o caso `exemplo`, que é específico desta aba (botão "Ver resposta de exemplo" → ExemploDialog).
export type Bloco = BlocoGenerico | { tipo: "exemplo" };
export type SecaoManual = { id: string; titulo: string; blocos: Bloco[] };
export const CHAVE_FICTICIA = "wish_live_EXEMPLO1234567890";
/** P-89 A (dono 27/set): "isso pode mudar depois … como fazer no manual/guia?" — vai em Parâmetros, Boas práticas e FAQ. */
export const TEXTO_PAGINA_PODE_MUDAR =
  "O número de produtos por página pode mudar (é uma configuração da loja). Seu programa nunca deve contar com um tamanho fixo de página: siga o proximo_cursor até ele vir vazio e, se quiser, leia pagina.maximo para pedir páginas maiores.";
// Fix round 1 T16 (revisão I1–I8): decisões do dono que faltavam no Manual (carry.md:42-45 "T16 (Manual)" +
// dispatch progress.md:171). Cada uma tem teste em integracao-resposta.test.ts checando a frase-chave dentro de
// montarManual — para não sumir em silêncio numa próxima edição.
/** I1 (+ pai por cor): identificação do PAI (produto_id + cor_chave) e da variante (produto_id + SKU) — NUNCA por nome/título; a mesma REF/SKU pode repetir em 2 réplicas. */
export const TEXTO_IDENTIFICACAO =
  "Identifique o PAI (uma cor do produto) por produto_id + cor_chave — os dois são fixos, e a cor_chave é a mesma em todos os tamanhos daquela cor — e a VARIANTE (um tamanho) por produto_id + SKU (campo ref_sku dentro de variantes), nunca pelo nome ou pelo título. A mesma REF/SKU pode aparecer em dois produtos diferentes (réplicas, por desenho): a chave de ligação é sempre produto_id + cor_chave no pai e produto_id + SKU na variante. Por isso, mantenha o campo REF / SKU marcado em Campos da API.";
/** I2 (P-93 A): colunas de uma página são a UNIÃO dos retratos; campo fora do retrato de um produto vem null. */
export const TEXTO_UNIAO_COLUNAS =
  "Se a loja mudar os Campos da API, os produtos que ficaram Integráveis ANTES da mudança continuam com os campos daquela época: num campo novo, eles vêm com o valor vazio (null). Os campos (chaves) de uma página são a união dos campos dos produtos dela — todo produto e toda variante da página trazem as mesmas chaves; leia as chaves de CADA resposta, nunca conte com uma lista fixa.";
/** I3: cada produto é entregue UMA vez. */
export const TEXTO_ENTREGUE_UMA_VEZ =
  "Cada produto é entregue UMA vez: quando a API confirma a entrega, ele vira Integrado e não vem mais nas consultas normais (só relendo com incluir_integrados=1). Depois de integrado, a REF/SKU e os demais campos enviados ficam travados — só o super admin pode desfazer a integração.";
/** I4: modelo PULL — o ERP busca, o sistema nunca envia sozinho (sem webhook). */
export const TEXTO_SEM_WEBHOOK =
  "Quem busca é o seu programa: o sistema NUNCA envia nada sozinho (não há webhook nem aviso automático). Para pegar produtos novos, o ERP consulta a API de tempos em tempos, respeitando o limite de consultas por minuto.";
/** I5: loja_id/loja_nome em toda linha; uma chave pertence a UMA loja só. */
export const TEXTO_UMA_LOJA_POR_CHAVE =
  "Todo produto e toda variante trazem loja_id e loja_nome (a EMPRESA dona do produto). Cada chave pertence a UMA loja só e só enxerga os produtos dessa loja; para outra loja, crie outra chave dentro dela (e use o código daquela loja no parâmetro loja).";
/** m4/m4-R: loja_nome é o retrato tirado ao marcar; pode divergir do loja.nome ATUAL no topo (renomeada depois). */
export const TEXTO_LOJA_NOME_RETRATO =
  "loja_nome de um produto/variante é o nome da loja no momento em que o produto foi marcado Integrável (um retrato); se a loja for renomeada depois, o loja.nome no topo da resposta (o nome ATUAL) pode ficar diferente do loja_nome de produtos antigos.";
/** I6 (P-99 A): produto reprovado não é entregue enquanto reprovado. */
export const TEXTO_REPROVADO_NAO_ENTREGA =
  "Produto Integrável que estiver reprovado (no Planejamento ou no Desenvolvimento) NÃO é entregue pela API enquanto estiver reprovado; quando deixar de ser reprovado, volta a ser levado normalmente. Um produto que já estava Integrado continua aparecendo quando você relê com incluir_integrados=1.";
/** I7 (P-100 A): só o preço DIGITADO conta, nunca o sugerido. */
export const TEXTO_PRECO_DIGITADO =
  "O Preço de venda enviado é SEMPRE o preço digitado no produto — o preço sugerido pelo sistema não conta. Com o campo Preço de venda marcado, produto sem preço de venda digitado não fica Integrável.";
/** I8: limite por chave por minuto (padrão 60); modo teste também conta. */
export const TEXTO_LIMITE_POR_CHAVE =
  "Cada chave pode fazer até N consultas por minuto (configuração da loja; padrão 60) — o modo teste também conta. Passou disso: 429; espere o tempo indicado em Retry-After. Chave errada: depois de N tentativas erradas em 10 minutos vindas do mesmo IP (padrão 10), esse IP fica bloqueado para chaves erradas (429) — a chave certa continua funcionando.";
/** m1: modo teste ignora `limite` — é sempre 2 produtos por página, 2 páginas (D22). */
export const TEXTO_TESTE_IGNORA_LIMITE =
  "No modo teste o limite é ignorado: sempre 2 produtos por página, em 2 páginas (4 produtos de exemplo).";
/** I9 (P-126, dono 29/set): o nome de cada sublinha (variante × tamanho) leva Nome do produto + cor + tamanho.
 *  Sem aspas retas no texto de propósito — elas viram `\"` dentro do JSON de exemplo (montarManual embute o
 *  exemplo inteiro como texto), e o teste do Manual busca esta constante DENTRO do JSON.stringify da seção toda. */
export const TEXTO_NOME_SUBLINHA =
  "O nome de cada variante (sublinha cor × tamanho) é Nome do produto + cor + tamanho (ex.: Saia Marola Preto P). A cor é a Cor base ou o Apelido, conforme a escolha da loja em Config da Loja › Formato do SKU › Cor no nome da sublinha (Integração); variante sem apelido usa a cor base, e sem cor fica só o nome + tamanho.";

/** R8 (P-301 B): o título de cada sublinha é o do produto com a cor inserida antes do último " | ". Sem aspas retas (mesma razão do
 *  TEXTO_NOME_SUBLINHA: o teste busca a constante dentro do JSON.stringify do Manual). */
export const TEXTO_TITULO_SUBLINHA =
  "O título de cada variante (campo titulo) é o título do produto com a cor inserida antes do último separador de barra vertical (a mesma cor do nome da variante: a Cor base ou o Apelido, conforme Config da Loja › Formato do SKU › Cor no nome da sublinha; ex.: Vestido Suelen | Ave Rara vira Vestido Suelen Preto | Ave Rara); título sem barra vertical recebe a cor no fim, e variante sem cor traz o mesmo título do produto. O PAI (a cor) leva o mesmo título que as variantes daquela cor: o título do produto com a cor, sem o tamanho. É calculado pelo sistema — não se edita na variante.";

/** Release I3: Coleção, Categoria do Tecido Principal e Linha (colunas 19–21) são informativas e NÃO obrigatórias. */
export const TEXTO_COLUNAS_INFORMATIVAS =
  "Os campos colecao (Coleção), categoria_tecido (Categoria do Tecido Principal) e linha (Linha) são INFORMATIVOS e não obrigatórios: podem vir vazios (null) quando o produto não tem esse dado. Os produtos integrados antes dessa mudança não têm o retrato reescrito: numa página só com produtos integrados antes da mudança, esses campos podem nem aparecer. Em revenda/importado, a Categoria do Tecido Principal vem do campo \"Categoria do tecido\" (ou \"Material do aviamento\", em Acessórios) do card do produto.";

/** tecav: Subcategoria do Tecido Principal (campo 22) — texto informativo, igual aos 3 da I3. */
export const TEXTO_SUBCATEGORIA_TECIDO =
  "O campo subcategoria_tecido (Subcategoria do Tecido Principal) é INFORMATIVO e não obrigatório: é a subcategoria da categoria principal do Tecido 1 do produto; herda do produto nas variantes (uma por sublinha). Pode vir vazio (null) quando não há esse dado — e os comprados (revenda/importado) vêm SEMPRE vazios (não têm subcategoria de tecido no cadastro).";
/** tecav: Aviamentos (campo 23) — ARRAY aninhado no produto, opcional e DESMARCADO por padrão. AVISO IMPORTANTE p/ o ERP:
 *  pode ter itens repetidos (1 por linha do BOM, NÃO deduplicado); só no produto, nunca na variante; quando não marcado, a
 *  chave nem aparece. Sem aspas retas de propósito (o teste do Manual busca a constante dentro do JSON.stringify da seção). */
export const TEXTO_AVIAMENTOS =
  "O campo aviamentos é OPCIONAL e vem DESMARCADO por padrão — a loja precisa marcá-lo em Campos da API para que apareça. Quando NÃO está marcado, a chave aviamentos nem aparece no objeto do produto (diferente de aparecer vazia). Quando está marcado, cada produto ganha aviamentos: uma LISTA de {categoria, subcategoria}, um item por aviamento da ficha (linha do BOM). ATENÇÃO: a lista PODE ter itens repetidos (o mesmo {categoria, subcategoria} mais de uma vez) — é uma linha por aviamento, não um conjunto; nunca conte com itens únicos. A lista fica SÓ no produto (as variantes não têm aviamentos). Os comprados (revenda/importado) vêm com a lista vazia ([]).";

/** Release A2 (P-224 B+): `loja` obrigatório em toda chamada (normal e teste). */
export const TEXTO_LOJA_OBRIGATORIA =
  "Toda chamada (normal E teste) precisa do parâmetro loja com o código da loja dona da chave (o super admin vê e copia em Integração › API › Chaves › Código da loja). Sem ele, ou fora do formato: 400. Com o código de OUTRA loja: 403 loja_nao_autorizada — nada é entregue nem confirmado, e a chamada fica registrada em Acessos recentes.";
/** Release A2 (P-222 B/P-223 A) + pai por cor: o formato em objetos chave-valor, UM item por COR (o pai) e os tamanhos em variantes. Sem aspas retas de propósito
 *  (mesma razão do TEXTO_NOME_SUBLINHA: o teste busca a constante dentro do JSON.stringify do Manual). */
export const TEXTO_FORMATO_OBJETOS =
  "Cada item de produtos é UMA COR de um produto (o pai), com os campos em chave-valor (ex.: nome → Saia Marola Preto, ref_sku → SAMA0019PR, que é o SKU da loja sem a parte do tamanho) e os tamanhos daquela cor dentro de variantes (um por tamanho, no mesmo formato chave-valor, com o SKU completo). Um produto com 3 cores vem como 3 itens, sempre na mesma página (um produto nunca é dividido entre páginas); produto sem variantes vem como 1 item com cor_chave vazio (null) e variantes vazio ([]); com variantes, a cor_chave sempre vem preenchida. As chaves são fixas do sistema (minúsculas, sem acento) — veja a tabela de chaves abaixo.";
/** Release A2: marcador do código da loja nos comandos quando a tela não tem a loja ativa. */
export const LOJA_FICTICIA = "<codigo-da-loja>";

// tecav: `aviamentos` NÃO é chave POSICIONAL do contrato que `montarResposta` consome (array aninhado no item da cor — está em
// CHAVES_RESERVADAS e `montarResposta` o pula no loop posicional). No BANCO ele chega posicional (último de `chaves_colunas`/`valores`);
// `traduzirAviamentos` (resposta.ts, A1) o converte ANTES da montagem. O exemplo abaixo já nasce no formato TRADUZIDO (linha.aviamentos),
// e `montarResposta` (idempotente) aceita os dois. As chaves POSICIONAIS do exemplo são as do catálogo menos `aviamentos`.
const CHAVES = CAMPOS.map((c) => c.key).filter((k) => k !== "aviamentos");
// Uma linha do retrato como o banco a entrega: `produto` (leva o array de aviamentos e as fotos), `pai` (1 por cor) e `variante`
// (cor × tamanho); as duas últimas levam `variante_key` (= a `cor_chave` da resposta) e a variante o `tamanho_key`.
// `aviamentos` só na linha do PRODUTO — `montarResposta` o repete em cada pai e nunca o põe na variante.
const linhaDe = (
  tipo: "produto" | "pai" | "variante", v: Record<string, unknown>,
  extra: { aviamentos?: AviamentoApi[]; variante_key?: string; tamanho_key?: string | null } = {},
) => ({ tipo, valores: CHAVES.map((k) => (k in v ? v[k] : null)), ...extra });

/** Resposta de exemplo no formato REAL (objetos chave-valor com as chaves do layout + `aviamentos` aninhado) — pai por cor: UM item por
 *  COR do produto (o pai: nome com a cor, SKU da loja sem o tamanho, `cor_chave`) com os tamanhos P e M dentro de `variantes` (SKU
 *  completo = o do pai + o tamanho). Normal = Saia Marola Preto (a única "Integrado em" do mockup); teste = produtos FICTÍCIOS
 *  "Produto Exemplo N" (P-82 A), foto = endereço público de exemplo (n3), espelho do `_integracao_exemplo` do banco. */
export function respostaExemplo(modo: "normal" | "teste", origem: string): RespostaApi {
  const loja = { id: "a91f0c2d-0000-4000-8000-000000000001", nome: "WISH360 Demo" };
  // tecav: subcategoria_tecido = chave POSICIONAL (string) — entra no `base` como as outras informativas (Coleção/Categoria/Linha);
  // o modo teste usa "Malha Fina" (igual ao _integracao_exemplo do banco). O array `aviamentos` NÃO entra aqui (vai na linha do produto).
  const base = modo === "normal"
    ? { nome: "Saia Marola", ref_sku: "SAMA0019", preco_anterior: "199.90", preco_venda: "179.90", peso: "0.310", ncm: "62045200",
        preco_custo: "71.30", titulo: "Saia Marola Godê", descricao: "Saia godê em crepe, comprimento midi.", keywords: "moda feminina, roupas",
        metatag: "Saia godê em crepe, comprimento midi.", comprimento: "90", largura: "36", altura: "2",
        colecao: "Verão 2027", categoria_tecido: "Crepe", linha: "Feminina", subcategoria_tecido: "Crepe de Seda" }
    : { nome: "Produto Exemplo 1", ref_sku: "EXPL0001", preco_anterior: "109.90", preco_venda: "99.90", peso: "0.300", ncm: "61091000",
        preco_custo: "42.00", titulo: "Produto Exemplo 1 - exemplo", descricao: "Descrição de exemplo do produto 1.", keywords: "exemplo, teste",
        metatag: "Descrição de exemplo do produto 1.", comprimento: "60", largura: "40", altura: "2",
        colecao: "Coleção Exemplo", categoria_tecido: "Malha", linha: "Casual", subcategoria_tecido: "Malha Fina" };
  // tecav: array de aviamentos SÓ no produto (1 item por linha do BOM, pode repetir). Teste = os 2 itens do _integracao_exemplo do banco.
  const aviamentos: AviamentoApi[] = modo === "normal"
    ? [{ categoria: "Zíper", subcategoria: "Invisível" }, { categoria: "Botão", subcategoria: "Metal" }]
    : [{ categoria: "Botão", subcategoria: "Metal" }, { categoria: "Zíper", subcategoria: "Invisível" }];
  // Pai por cor: a UMA cor do exemplo. `cor_chave` (= `variante_key`) é a MESMA no pai e nas filhas; o teste usa o valor do
  // `_integracao_exemplo` do banco (md5('exemplo-pai-1')::uuid — IMMUTABLE), o normal um código fictício de mesmo formato.
  const corChave = modo === "normal" ? "7b2d9a10-0000-4000-8000-000000000001" : "f632ad59-8811-c54f-0e4c-c9e9b02b1e77";
  const cor = modo === "normal"
    ? { base: "Preto", apelido: null, nome: "Saia Marola Preto", sku: "SAMA0019PR", sep: "" }
    : { base: "Cor Exemplo", apelido: "Apelido Exemplo", nome: "Produto Exemplo 1 Cor Exemplo", sku: "EXPL0001-COR", sep: "-" };
  // O pai (nome com a cor, SKU = o SKU da loja sem a parte do tamanho, tamanho vazio) e a variante (mesmo formato; nome + tamanho,
  // SKU completo). P-126/R8: o título leva a cor — espelho TS `tituloSublinha` (o mesmo da fixture anti-drift), nunca à mão; no pai e
  // na variante é o mesmo. `foto: []` nas duas: a lista de links vem da linha do PRODUTO (`montarResposta` a põe só no pai).
  const pai = {
    ...base, nome: cor.nome, ref_sku: cor.sku, titulo: tituloSublinha(base.titulo, cor.base, cor.apelido, "cor_base"),
    cor_base: cor.base, cor_apelido: cor.apelido, tamanho: null, foto: [],
  };
  const variante = (tamanho: string) => ({ ...pai, nome: `${cor.nome} ${tamanho}`, ref_sku: `${cor.sku}${cor.sep}${tamanho}`, tamanho });
  const r: RespostaLer = {
    status: "ok", modo, tenant_id: loja.id, loja, colunas: CAMPOS.map((c) => c.rotulo), chaves_colunas: CHAVES,
    proximo_cursor: modo === "teste" ? "eyJleGVtcGxvIjogMn0=" : null,
    pagina: modo === "teste" ? { limite: 2, maximo: 50 } : { limite: 50, maximo: 50 },
    produtos: [{
      modelo_id: modo === "normal" ? "c3a1e2b4-0000-4000-8000-000000000001" : "exemplo-0001", estado: modo === "normal" ? "integrado" : "teste",
      assinatura: null, integrado_em: modo === "normal" ? "2026-09-26T17:35:00.000Z" : null,
      linhas: [
        linhaDe("produto", { ...base, foto: modo === "normal" ? ["saia-marola.jpg"] : ["exemplo"] }, { aviamentos }),
        linhaDe("pai", pai, { variante_key: corChave, tamanho_key: null }),
        ...["P", "M"].map((t) => linhaDe("variante", variante(t), { variante_key: corChave, tamanho_key: t })),
      ],
    }],
  };
  return montarResposta(r, {
    geradoEm: "2026-09-26T23:48:00.000Z",
    foto: (c) => c.map((p) => (modo === "teste" ? `${origem}${CAMINHO_FOTO_EXEMPLO}` : `https://…/fotos/${p}?token=…`)),
  });
}

export function montarManual(origem: string, lojaId: string | null = null): SecaoManual[] {
  const url = `${origem}/api/integracao/v1/produtos`;
  const lj = `loja=${lojaId || LOJA_FICTICIA}`;
  const h = `-H "Authorization: Bearer ${CHAVE_FICTICIA}"`;
  return [
    { id: "s1", titulo: "O que é e como funciona", blocos: [
      { tipo: "p", texto: "A Integração organiza os produtos da loja para serem LIDOS por um programa externo (ERP ou e-commerce) através de uma API própria do sistema. Em 3 passos:" },
      { tipo: "passos", itens: ["Integrável — produto completo, marcado à mão.", "A API leva — o dev consulta com a chave.", "Integrado — travado; só o super admin desfaz."] },
      { tipo: "p", texto: 'O que foi levado fica travado no banco (nome, preço, SKU, fotos…). Um erro depois de enviado é responsabilidade de quem confirmou — não existe "corrigir depois" pelo sistema.' },
      { tipo: "p", texto: TEXTO_ENTREGUE_UMA_VEZ },
      { tipo: "p", texto: TEXTO_SEM_WEBHOOK },
      { tipo: "p", texto: TEXTO_REPROVADO_NAO_ENTREGA },
    ] },
    { id: "s2", titulo: "Passo a passo para integrar", blocos: [
      { tipo: "passos", itens: [
        "Criar uma chave em API › Chaves (super admin).",
        "Entregar a chave ao dev por um canal SEGURO (nunca por e-mail aberto ou chat público), junto do Código da loja (API › Chaves) — o parâmetro loja é obrigatório em toda chamada.",
        'O dev testa em modo teste (modo=teste) — no mesmo formato, com produtos de EXEMPLO fictícios; nada vira integrado. Serve para montar o programa sem "gastar" produtos.',
        "Quando estiver funcionando, o dev liga de verdade (sem modo=teste).",
        'Conferir no Log e na aba Produtos se os produtos certos ficaram "Integrado".',
      ] },
    ] },
    { id: "s3", titulo: "Endereço e comandos", blocos: [
      { tipo: "p", texto: "Endereço: GET /api/integracao/v1/produtos — exemplos prontos (chave fictícia abaixo — troque pela sua):" },
      { tipo: "codigo", titulo: "Terminal (curl)", codigo: `# Consulta normal\ncurl "${url}?${lj}&limite=50" \\\n  ${h}` },
      { tipo: "codigo", titulo: "JavaScript", codigo: `// Consulta normal\nconst r = await fetch(\n  "${url}?${lj}&limite=50",\n  { headers: { Authorization: "Bearer ${CHAVE_FICTICIA}" } }\n);\nconst dados = await r.json();\nfor (const produto of dados.produtos) {\n  console.log(produto.produto_id, produto.cor_chave, produto.nome);\n  for (const variante of produto.variantes) console.log("  ", variante.ref_sku, variante.tamanho);\n}` },
      { tipo: "codigo", titulo: "Python", codigo: `import requests\nr = requests.get(\n    "${url}",\n    params={"loja": "${lojaId || LOJA_FICTICIA}", "limite": 50},\n    headers={"Authorization": "Bearer ${CHAVE_FICTICIA}"},\n)\ndados = r.json()\nfor produto in dados["produtos"]:\n    print(produto["produto_id"], produto["cor_chave"], produto.get("nome"))\n    for variante in produto["variantes"]:\n        print("  ", variante.get("ref_sku"), variante.get("tamanho"))` },
      { tipo: "codigo", titulo: "Modo teste — produtos de EXEMPLO (fictícios) no formato real; nada vira integrado (limite é ignorado — ver abaixo)", codigo: `curl "${url}?${lj}&modo=teste" \\\n  ${h}` },
      { tipo: "codigo", titulo: "Próxima página (cursor)", codigo: `curl "${url}?${lj}&limite=50&cursor=<proximo_cursor da resposta anterior>" \\\n  ${h}` },
      { tipo: "codigo", titulo: "Reler produtos já integrados (ex.: a resposta anterior se perdeu)", codigo: `curl "${url}?${lj}&incluir_integrados=1&limite=50" \\\n  ${h}` },
    ] },
    { id: "s4", titulo: "Parâmetros", blocos: [
      { tipo: "tabela", cabecalho: ["Parâmetro", "O que faz", "Padrão", "Exemplo"], linhas: [
        ["loja", "OBRIGATÓRIO — o código da loja dona da chave (Integração › API › Chaves › Código da loja). Ausente ou fora do formato = 400; de outra loja = 403 loja_nao_autorizada (nada é entregue)", "— (obrigatório)", `loja=${lojaId || LOJA_FICTICIA}`],
        ["modo", "normal ou teste — teste devolve produtos de EXEMPLO fictícios no formato real, nunca dados reais; nada vira integrado", "normal", "modo=teste"],
        ["incluir_integrados", "0 = só integráveis; 1 = inclui os já integrados também", "0", "incluir_integrados=1"],
        ["limite", "nº de produtos por página, até o máximo configurado da loja (hoje, padrão 50); sem limite = o máximo; um produto nunca é partido entre páginas (cada COR de um produto é um item de produtos[], então a lista pode trazer mais itens que o limite); IGNORADO em modo=teste (sempre 2)", "o máximo da loja", "limite=50"],
        ["cursor", "devolvido em proximo_cursor da resposta anterior — envie de volta para pedir a próxima página", "vazio (1ª página)", "cursor=…"],
      ] },
      { tipo: "p", texto: TEXTO_LOJA_OBRIGATORIA },
      { tipo: "p", texto: TEXTO_PAGINA_PODE_MUDAR },
      { tipo: "p", texto: TEXTO_TESTE_IGNORA_LIMITE },
    ] },
    { id: "s5", titulo: "A resposta explicada", blocos: [
      { tipo: "tabela", cabecalho: ["Campo", "O que é"], linhas: [
        ["versao", "versão do formato da resposta"],
        ["modo", '"normal" ou "teste" (espelha o parâmetro pedido)'],
        ["loja", "{id, nome} — a EMPRESA (não as lojas do Direcionamento)"],
        ["gerado_em", "data/hora em que esta resposta foi gerada"],
        ["pagina", "{limite, maximo, produtos} — limite = quantos PRODUTOS por página ESTA resposta usou; maximo = o máximo que a loja permite HOJE (pode mudar); produtos = quantos produtos (modelos) vieram nesta página. produtos[] pode trazer MAIS itens que limite: é um item por COR de cada produto. Para páginas maiores, peça limite até pagina.maximo"],
        ["produtos[]", "UM objeto por COR de cada produto (o pai): produto_id, cor_chave, loja_id, loja_nome, integrado_em + os campos em chave-valor (nome com a cor; ref_sku = o SKU da loja sem a parte do tamanho) + variantes. Produto sem variantes = 1 objeto com cor_chave null"],
        ["produtos[].variantes[]", "os tamanhos daquela cor (um por tamanho), no MESMO formato: produto_id, cor_chave, loja_id, loja_nome, integrado_em + os campos em chave-valor (ref_sku = o SKU completo); [] quando o produto não tem variantes"],
        ["produtos[].aviamentos[]", "só quando o campo Aviamentos está marcado em Campos da API: lista de {categoria, subcategoria}, um item por aviamento da ficha (PODE repetir) — só no pai (a mesma lista em cada cor do produto), nunca na variante; vazia ([]) em comprados. Campo não marcado = a chave nem aparece"],
        ["produto_id", "id FIXO do produto (nunca muda; o mesmo em todas as cores e em todas as variantes dele) — com cor_chave, é a chave de ligação do pai"],
        ["cor_chave", "código FIXO da cor do produto (o mesmo no pai e em todas as variantes daquela cor; null só no produto sem variantes) — com produto_id, é a chave de ligação do pai"],
        ["loja_id / loja_nome", "a EMPRESA (não as lojas do Direcionamento) — todo produto e toda variante trazem os dois; loja_nome é o retrato de quando o produto foi marcado (pode divergir do nome atual, se a loja for renomeada depois)"],
        ["integrado_em", "data/hora em que a API confirmou a entrega (vazio em modo teste — nada é integrado nesse modo)"],
        ["foto", "no pai, a LISTA de links (Foto 1..N) do produto — a mesma em cada cor; os links expiram; nas variantes, [] (null quando o campo Foto não estava no retrato daquele produto)"],
        ["proximo_cursor", "passe em cursor na próxima chamada; vazio = não há mais páginas"],
      ] },
      { tipo: "p", texto: TEXTO_FORMATO_OBJETOS },
      { tipo: "tabela", cabecalho: ["Chave", "Campo"], linhas: CAMPOS.map((c) => [c.key, c.rotulo]) },
      { tipo: "p", texto: TEXTO_UNIAO_COLUNAS },
      { tipo: "p", texto: TEXTO_LOJA_NOME_RETRATO },
      { tipo: "p", texto: TEXTO_PRECO_DIGITADO },
      { tipo: "p", texto: TEXTO_NOME_SUBLINHA },
      { tipo: "p", texto: TEXTO_TITULO_SUBLINHA },
      { tipo: "p", texto: TEXTO_COLUNAS_INFORMATIVAS },
      { tipo: "p", texto: TEXTO_SUBCATEGORIA_TECIDO },
      { tipo: "p", texto: TEXTO_AVIAMENTOS },
      { tipo: "exemplo" },
      { tipo: "codigo", titulo: "JSON de exemplo — modo NORMAL (dados reais da loja; só produtos JÁ INTEGRÁVEIS são levados)", codigo: JSON.stringify(respostaExemplo("normal", origem), null, 2) },
      { tipo: "codigo", titulo: "JSON de exemplo — modo TESTE (resumido: 1 produto de exemplo; a chamada de verdade sempre traz 2 por página)", codigo: JSON.stringify(respostaExemplo("teste", origem), null, 2) },
      { tipo: "p", texto: 'Nunca dados reais no modo teste — nomes/REFs sempre "Exemplo"/"EXPL..." mesmo que sua loja tenha produtos de verdade. O link da foto também é de exemplo (público).' },
    ] },
    { id: "s6", titulo: "Códigos de resposta", blocos: [
      { tipo: "tabela", cabecalho: ["Código", "O que fazer"], linhas: [
        ["200", "Ok — a resposta veio normal, use os dados."],
        ["400", "Parâmetro inválido — confira loja (obrigatório, o código da loja), modo, incluir_integrados, limite e cursor (ou cursor do outro modo: um cursor de modo=teste usado em modo=normal, e vice-versa, também dá 400). Qualquer parâmetro fora desses cinco (ou repetido) também dá 400."],
        ["401", "Chave errada ou revogada — confira a chave; se foi revogada, peça uma nova ao super admin."],
        ["403", "loja_nao_autorizada — o código em loja não é o da loja desta chave (confira em Integração › API › Chaves › Código da loja); nada é entregue. loja_inativa — a loja está inativa: fale com o super admin."],
        ["405", "Método não permitido — a API só aceita GET."],
        ["429", "Limite excedido (ou IP bloqueado por chaves erradas) — espere o tempo indicado em Retry-After e tente de novo."],
        ["500", "Erro do site — tente de novo; se repetir, avise o suporte."],
      ] },
      { tipo: "p", texto: TEXTO_LIMITE_POR_CHAVE },
    ] },
    { id: "s7", titulo: "Boas práticas", blocos: [
      { tipo: "lista", itens: [
        TEXTO_PAGINA_PODE_MUDAR,
        TEXTO_IDENTIFICACAO,
        "Se a resposta se perder no meio do caminho, releia com incluir_integrados=1.",
        "Nunca coloque a chave no código do site/app (client-side) — ela é para o servidor do ERP, nunca aparece no navegador.",
        "As fotos expiram em N dias (configuração da loja; padrão 7) — baixe/guarde a foto no seu lado, não dependa do link para sempre.",
      ] },
    ] },
    { id: "s8", titulo: "Perguntas frequentes", blocos: [
      { tipo: "faq", itens: [
        { p: "Posso testar sem afetar os produtos de verdade?", r: "Sim — use modo=teste. A resposta traz produtos de EXEMPLO (fictícios) no mesmo formato da sua loja, nunca dados reais, e nada vira integrado." },
        { p: "Um produto integrado pode ser editado depois?", r: 'Não — os campos que foram para a API ficam travados. Só o super admin pode "Desfazer integração" (com motivo), e aí o produto volta a ser editável.' },
        { p: "Perdi a resposta de uma consulta — e agora?", r: "Releia com incluir_integrados=1: os produtos já confirmados aparecem de novo, sem duplicar nada no banco." },
        { p: "Quantos produtos vêm por página?", r: 'Até o "Máximo de produtos por página" configurado da loja (hoje, padrão 50). A própria resposta diz: pagina.limite (usado nesta resposta) e pagina.maximo (o máximo de hoje). Um produto nunca é dividido entre duas páginas.' },
        { p: "Por que vieram mais itens em produtos[] do que o limite?", r: "Porque cada COR de um produto é um item (o pai). limite e pagina.produtos contam PRODUTOS; um produto com 3 cores vem como 3 itens, sempre na mesma página (um produto nunca é dividido entre páginas)." },
        { p: "E um produto sem cor nem tamanho?", r: "Vem como 1 item com cor_chave null, tamanho null, ref_sku igual à REF e variantes vazio ([]). Isso só vale quando a loja não usa cor, tamanho nem SKU nos Campos da API; com os campos padrão, o produto sem cor × tamanho fica com a falta “variantes cor × tamanho” e não pode ser integrado (a regra de sempre)." },
        { p: "O tamanho da página pode mudar?", r: TEXTO_PAGINA_PODE_MUDAR },
        { p: "Os campos (chaves) são sempre os mesmos em toda resposta?", r: TEXTO_UNIAO_COLUNAS },
        { p: "Por que recebo 403 loja_nao_autorizada?", r: TEXTO_LOJA_OBRIGATORIA },
        { p: "O que acontece se eu errar a chave várias vezes?", r: "Depois de N tentativas erradas em 10 minutos (configurável), chaves erradas vindas desse IP ficam bloqueadas por um tempo — a chave certa continua funcionando." },
        { p: "Quantas consultas por minuto uma chave pode fazer?", r: TEXTO_LIMITE_POR_CHAVE },
        { p: "Posso ter mais de uma chave?", r: `Sim — crie uma por integração/ambiente (ex.: uma para o ERP, outra para testes) e revogue a que não usa mais. ${TEXTO_UMA_LOJA_POR_CHAVE}` },
      ] },
    ] },
    { id: "s9", titulo: "Checklist antes de ligar de verdade", blocos: [
      { tipo: "lista", itens: [
        "Mando loja=<código da loja> em TODA chamada (normal e teste).",
        "Testei em modo=teste e a resposta trouxe os campos que eu esperava (um item por cor, com os tamanhos dentro de variantes).",
        "Sei paginar até proximo_cursor vazio.",
        "Guardo o produto_id e a cor_chave de cada pai no meu sistema.",
        "Sei que produtos[] pode ter mais itens que limite (um por cor).",
        "A chave está guardada com segurança (nunca no código do site/app).",
        "Leio os itens de produtos[] por chave (nome, ref_sku…) e as variantes dentro de cada um — nunca por posição.",
        "Sei o que fazer em cada código de erro (400/401/403/429/500).",
        'Combinei com o time quando os produtos vão passar de "Integrável" para "Integrado" de verdade.',
      ] },
    ] },
  ];
}
