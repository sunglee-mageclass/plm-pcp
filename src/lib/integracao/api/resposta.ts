// Integração — API: o contrato com o banco (RespostaLer — _integracao_ler/_integracao_ler_loja/integracao_exemplo) e a
// montagem PURA da resposta pública (spec §7).
// Release A2 (P-222 B / P-223 A, dono 03/out): a resposta é em OBJETOS chave-valor, com as variantes ANINHADAS no produto —
// {versao: 1, modo, loja{id,nome}, gerado_em, pagina{limite,maximo}, produtos[{produto_id, loja_id, loja_nome, integrado_em,
// <chave>: valor…, variantes[{produto_id, loja_id, loja_nome, integrado_em, <chave>: valor…}]}], proximo_cursor}. Saem
// `colunas` e `linhas`. As chaves são as chaves FIXAS do sistema (as de `chaves_colunas` que o banco já devolve — nome,
// ref_sku, preco_anterior, preco_venda, peso, ncm, preco_custo, cor_base, cor_apelido, tamanho, titulo, descricao, keywords,
// metatag, comprimento, largura, altura, foto, colecao, categoria_tecido, linha), na ordem do layout. As chaves presentes =
// união das chaves da página (mesma regra de antes: campo fora do retrato daquele produto = null, P-93 A/D6). A página
// conta por PRODUTO (a família nunca se divide — `_integracao_ler`), então cada produto leva TODAS as suas variantes;
// produto sem variantes ⇒ `variantes: []`. `pagina` (D39, P-89 A): quantos produtos por página esta resposta usou e o
// máximo da loja HOJE. Usada pela rota e pelo "Ver resposta de exemplo"/Manual (o exemplo nunca diverge do formato real).
// Foto (D5): chega do banco como LISTA de caminhos na linha do produto ([] nas sublinhas); quem chama decide o valor
// (links assinados, link público de exemplo ou null).
// m2/m2-R (mantido): quando o retrato do produto NÃO tinha a coluna Foto marcada na época em que ficou Integrável, o valor
// cru já chega `null` em TODAS as linhas do produto — `montarResposta` PRESERVA esse `null` no produto E nas variantes em
// vez de fingir "lista vazia" (`[]` só quando o retrato TINHA a coluna Foto e o produto não tinha foto nenhuma).
// tecav (frente tecido/aviamento, dez/2026): DOIS campos novos, tratados de formas DIFERENTES.
//  • subcategoria_tecido = chave POSICIONAL simples (string|null), igual a categoria_tecido/linha: entra em `chaves_colunas`
//    (layout nº 22), sai pelo loop normal de chaves (produto pela posição; sublinha HERDA, como as outras informativas).
//    Nenhum tratamento especial aqui — o loop já a emite.
//  • aviamentos = NÃO é chave posicional de texto. É um ARRAY ANINHADO no PRODUTO (como `variantes`). O banco (`_integracao_valores`)
//    o entrega POSICIONAL — 23ª chave do layout: último de `chaves_colunas` e de `valores` (array na linha `produto`, `[]` nas demais) —
//    e `traduzirAviamentos` (A1, abaixo) o converte em `linha.aviamentos` na linha do PRODUTO ANTES da montagem (`[]` quando o campo
//    está marcado, `null` quando NÃO está marcado). Regra (decidida — ver abaixo): marcado ⇒ o objeto-produto ganha
//    `aviamentos: [{categoria, subcategoria}, …]` (array, possivelmente `[]` p/ comprado/produto sem aviamento); NÃO marcado ⇒
//    a linha vem `null`/ausente e o objeto-produto NÃO ganha a chave `aviamentos`. A variante (sublinha) NUNCA tem aviamentos
//    (só o produto).
//    ⚠️ Por que DIFERE da Foto (que, quando `null`, mantém a chave com valor `null`): `foto` é chave POSICIONAL do layout,
//    sempre presente na UNIÃO das chaves da página (P-93 A) — por isso a chave existe sempre, só o valor é `null`.
//    Depois da tradução `aviamentos` NÃO fica em `chaves_colunas`; é um bloco opcional que só aparece quando a loja o
//    marcou. Sem marcação, a chave simplesmente não entra no objeto (o ERP distingue "loja não pediu aviamentos" de
//    "pediu e o produto não tem nenhum" = `[]`).
// PAI POR COR (dez/2026, spec `2026-12-16-integracao-pai-por-cor-design`; mesmo endereço, `versao` segue 1): o produto deixa de ser
// UM objeto e vira UM objeto POR COR (o "pai") — nome/título/SKU da cor, `variantes[]` = só os tamanhos DAQUELA cor. O banco entrega,
// por modelo, linhas `produto` (1), `pai` (1 por cor) e `variante` (cor×tamanho), as duas últimas com `variante_key` (uuid estável da
// cor+apelido). Regras desta montagem:
//  • todo item (pai E filha) ganha a 5ª chave de IDENTIFICAÇÃO `cor_chave` (= `variante_key`; `null` no produto sem cor×tamanho). É
//    chave RESERVADA (CHAVES_RESERVADAS): nunca vem de `chaves_colunas`. Ordem: produto_id, cor_chave, loja_id, loja_nome, integrado_em.
//    `cor_chave` sai SEMPRE (`variante_key ?? null`): a linha `produto` do modo teste vem SEM as chaves e `undefined` sumiria no JSON.
//  • o pai leva `foto` e `aviamentos` da linha `produto` (são do PRODUTO, repetidos em cada cor); os demais campos vêm da linha `pai`.
//    A filha continua com `foto: []` e sem `aviamentos`. A regra m2 (foto `null` preservada) vale igual para o pai.
//  • produto SEM pai (D5): 1 objeto do produto com `cor_chave: null` e `variantes` = as linhas `variante` (hoje isso só acontece com
//    ZERO variantes: a rota recusa — `validarFormato` — variante sem pai; a montagem pura segue tolerante para o exemplo/Manual).
//  • `pagina.produtos` = quantos MODELOS entraram na resposta (a página/limite/cursor/confirmar continuam POR PRODUTO; `produtos[]`
//    pode ter MAIS objetos que `limite`, 1 por cor).
// A1 (bug do 53º/tecav, achado no pré-voo desta frente): o banco entrega `aviamentos` POSICIONAL — último de `chaves_colunas` e de
// `valores` (array na linha `produto`, `[]` no pai/filha) — mas este contrato espera `linha.aviamentos` e trata a chave como
// reservada ⇒ 500 em toda chamada de loja com `aviamentos` marcado. `traduzirAviamentos` converte ANTES do `validarFormato`/montagem.
export type StatusLer =
  | "ok" | "parametro_invalido" | "chave_invalida" | "loja_inativa" | "loja_nao_autorizada" | "ip_bloqueado" | "limite_excedido";
/** Uma linha do retrato lida do banco. `pai`/`variante` trazem `variante_key` (obrigatória, texto não vazio — `validarFormato`);
 *  `tamanho_key` só nas `variante`. A linha `produto` do modo normal traz as 2 chaves `null`; a do modo teste vem SEM elas. */
export type LinhaLer = {
  tipo: "produto" | "pai" | "variante"; loja_nome?: string | null; valores: unknown[];
  // tecav: a LINHA DO PRODUTO pode trazer `aviamentos` (jsonb array vindo de `integracao_linhas.aviamentos`,
  // `coalesce(..,'[]')` quando marcado, `null`/ausente quando não). A linha de pai/variante nunca o traz.
  aviamentos?: unknown;
  variante_key?: string | null; tamanho_key?: string | null;
};
export type ProdutoLer = {
  modelo_id: string; estado: string; assinatura: string | null; integrado_em: string | null;
  linhas: LinhaLer[];
};
/** Gerar JSON: quem ficou de fora de uma geração e por quê (nao_integravel/reprovado/sem_custo vêm do banco; mudou = o
 *  produto voltou/foi desfeito entre a leitura e a confirmação). */
export type ForaGerarJson = {
  modelo_id: string; nome: string | null; ref: string | null; motivo: "nao_integravel" | "reprovado" | "sem_custo" | "mudou";
};
/** A página como o BANCO a entrega (entrada): quantos produtos por página esta resposta usou e o máximo da loja hoje. */
export type PaginaLer = { limite: number; maximo: number };
/** A página como a API a devolve (saída): + `produtos` = nº de MODELOS da resposta (`produtos[]` tem 1 objeto por cor — pode ter mais). */
export type PaginaApi = PaginaLer & { produtos: number };
export type RespostaLer = {
  status: StatusLer; retry_after?: number | null; tenant_id?: string | null; modo?: "normal" | "teste" | "manual"; acesso_id?: string;
  chave_id?: string; loja?: { id: string; nome: string }; colunas?: string[]; chaves_colunas?: string[]; produtos?: ProdutoLer[];
  proximo_cursor?: string | null; validade_foto_dias?: number; pagina?: PaginaLer;
  /** Gerar JSON (modo manual): selecionados que NÃO entraram (a API nunca devolve). NUNCA vai para o arquivo/JSON público. */
  fora?: ForaGerarJson[];
};
/** Um item da resposta (pai por cor ou variante): 5 campos de identificação + os campos chave-valor da página. `cor_chave` = o
 *  `variante_key` da cor (o mesmo no pai e nas filhas dele); `null` no produto sem cor×tamanho. */
export type ItemApi = {
  produto_id: string; cor_chave: string | null; loja_id: string; loja_nome: string; integrado_em: string | null; [campo: string]: unknown;
};
/** tecav: um item do array de aviamentos do produto (só taxonomia — categoria + subcategoria, cada uma string|null). */
export type AviamentoApi = { categoria: string | null; subcategoria: string | null };
/** O objeto de UMA COR (o "pai") — ou o produto sem cor×tamanho: identificação + campos posicionais + (tecav, opcional)
 *  `aviamentos` + `variantes` (os tamanhos daquela cor). `aviamentos` só existe quando o campo foi marcado na config da loja
 *  (senão a chave é omitida — ver nota no topo do arquivo). */
export type ProdutoApi = ItemApi & { aviamentos?: AviamentoApi[]; variantes: ItemApi[] };
export type RespostaApi = {
  versao: 1; modo: "normal" | "teste" | "manual"; loja: { id: string; nome: string }; gerado_em: string;
  pagina: PaginaApi | null; produtos: ProdutoApi[]; proximo_cursor: string | null;
};
export type OpcoesMontar = {
  geradoEm: string;
  /** a LISTA de caminhos da coluna Foto de UMA linha de produto → o valor que vai na resposta */
  foto: (caminhos: string[]) => unknown;
  /** só estes produtos entram (normal: os confirmados pelo _integracao_confirmar); ausente = todos (teste/exemplo) */
  incluir?: (modeloId: string) => boolean;
  integradoEm?: (modeloId: string) => string | null;
};
export const CAMINHO_FOTO_EXEMPLO = "/integracao/exemplo-produto.svg";
/** Nomes que um campo da página NUNCA pode ter (são da identificação/aninhamento ou mexem no protótipo). A rota recusa
 *  (500) um `chaves_colunas` com um deles; `montarResposta` ainda assim nunca deixa um campo sobrescrever a identificação. */
export const CHAVES_RESERVADAS: ReadonlySet<string> = new Set([
  // tecav: `aviamentos` entra aqui — é um campo PRÓPRIO do objeto-produto (array aninhado), como `variantes`; nunca pode
  // ser o nome de uma chave posicional de `chaves_colunas` (senão o loop a sobrescreveria/colidiria com o bloco aninhado).
  // pai por cor: `cor_chave` entra aqui — é a 5ª chave de IDENTIFICAÇÃO (o `variante_key` da cor), nunca um campo da página.
  "produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "variantes", "aviamentos", "__proto__", "constructor", "prototype",
]);

export function caminhosFoto(valores: unknown[], idx: number): string[] {
  const v = valores[idx];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
/** A1 — traduz o formato REAL do banco para o contrato do site: `aviamentos` sai de `chaves_colunas`/`colunas` e de `valores` de
 *  TODAS as linhas, e o valor da linha `produto` vira `linha.aviamentos` (array; `null` = campo fora do retrato daquele produto,
 *  então a chave NÃO entra no objeto). PURA (devolve cópias; nunca muta a resposta do banco) e IDEMPOTENTE (sem `aviamentos` em
 *  `chaves_colunas` devolve a MESMA resposta). Tolerante a formato quebrado: o que não for array fica como está para o
 *  `validarFormato` recusar (500 fail-closed) — a tradução nunca "conserta" nem lança. Só a 1ª ocorrência é a posição traduzida: uma
 *  chave repetida deixa a 2ª em `chaves_colunas` e cai no 500 de chave reservada/repetida. */
export function traduzirAviamentos(r: RespostaLer): RespostaLer {
  const chaves = r.chaves_colunas;
  if (!Array.isArray(chaves)) return r;
  const idx = chaves.indexOf("aviamentos");
  if (idx < 0) return r;
  const sem = <T>(a: T[]): T[] => a.filter((_, i) => i !== idx);
  const traduzida: RespostaLer = { ...r, chaves_colunas: sem(chaves) };
  if (Array.isArray(r.colunas) && r.colunas.length === chaves.length) traduzida.colunas = sem(r.colunas);
  if (Array.isArray(r.produtos)) {
    traduzida.produtos = r.produtos.map((p) => {
      if (!p || !Array.isArray(p.linhas)) return p;
      return { ...p, linhas: p.linhas.map((l) => {
        if (!l || !Array.isArray(l.valores)) return l;
        const novo: LinhaLer = { ...l, valores: sem(l.valores) };
        if (l.tipo === "produto") novo.aviamentos = l.valores[idx] === undefined ? null : l.valores[idx];
        return novo;
      }) };
    });
  }
  return traduzida;
}

export function montarResposta(entrada: RespostaLer, o: OpcoesMontar): RespostaApi {
  // A1: idempotente — quem chega aqui direto (Ver resposta de exemplo, Manual) também recebe `aviamentos` no pai.
  const r = traduzirAviamentos(entrada);
  const chaves = r.chaves_colunas ?? [];
  const loja = r.loja ?? { id: r.tenant_id ?? "", nome: "" };
  /** Um item (pai/produto sem cor ou filha). `l` = a linha dos valores; `corChave` = `variante_key` da cor (`null` no produto sem
   *  cor×tamanho); `fotoDe` = a linha de onde sai a LISTA de fotos (a do PRODUTO, para o pai e o produto sem cor) — ausente =
   *  filha: `[]` (ou `null` preservado, m2-R). */
  const item = (
    p: ProdutoLer, integradoEm: string | null, l: LinhaLer | undefined, corChave: string | null, fotoDe?: LinhaLer,
  ): ItemApi => {
    const ident: [string, unknown][] = [
      ["produto_id", p.modelo_id], ["cor_chave", corChave ?? null], ["loja_id", loja.id], ["loja_nome", l?.loja_nome ?? loja.nome],
      ["integrado_em", integradoEm],
    ];
    const campos: [string, unknown][] = [];
    chaves.forEach((k, i) => {
      if (CHAVES_RESERVADAS.has(k)) return;
      if (k === "foto") {
        // null = a coluna Foto não estava no retrato deste produto (preservado); senão: lista de links (a do PRODUTO) no pai/produto, [] na filha
        const bruto = (fotoDe ?? l)?.valores[i];
        campos.push([k, bruto === null || bruto === undefined ? null : fotoDe ? o.foto(caminhosFoto(fotoDe.valores, i)) : []]);
      } else {
        const bruto = l ? l.valores[i] : null;
        campos.push([k, bruto === undefined ? null : bruto]);
      }
    });
    // Object.fromEntries cria propriedades PRÓPRIAS (nunca toca o protótipo) e mantém a ordem: identificação, depois campos
    return Object.fromEntries([...ident, ...campos]) as ItemApi;
  };
  const produtos: ProdutoApi[] = [];
  let modelos = 0;
  for (const p of r.produtos ?? []) {
    if (o.incluir && !o.incluir(p.modelo_id)) continue;
    modelos += 1;
    const integradoEm = o.integradoEm ? o.integradoEm(p.modelo_id) : (p.integrado_em ?? null);
    const linhaProduto = p.linhas.find((l) => l.tipo === "produto");
    // tecav: `aviamentos` é campo PRÓPRIO do produto (array aninhado), SÓ no produto/pai e SÓ quando o campo está marcado
    // (o banco entrega a coluna com um array — possivelmente `[]`; `null`/ausente = não marcado ⇒ a chave não entra).
    const bruto = linhaProduto?.aviamentos;
    // jsonb OPACO do banco (passthrough, como `valores`): `null`/ausente ⇒ chave omitida; senão entra como veio.
    const aviamentos = bruto === null || bruto === undefined ? undefined : { aviamentos: bruto as AviamentoApi[] };
    const pais = p.linhas.filter((l) => l.tipo === "pai");
    if (pais.length === 0) {
      // D5: produto SEM cor×tamanho — o objeto de hoje (`cor_chave: null`); variantes (só exemplo/legado) levam a própria chave ?? null
      const variantes = p.linhas.filter((l) => l.tipo === "variante").map((l) => item(p, integradoEm, l, l.variante_key ?? null));
      produtos.push({ ...item(p, integradoEm, linhaProduto, null, linhaProduto), ...aviamentos, variantes });
      continue;
    }
    // 1 objeto POR COR: o pai (valores da linha `pai`; foto/aviamentos do PRODUTO) + as filhas daquela `variante_key`
    for (const pai of pais) {
      const chave = pai.variante_key ?? null;
      const variantes = p.linhas.filter((l) => l.tipo === "variante" && (l.variante_key ?? null) === chave).map((l) => item(p, integradoEm, l, chave));
      produtos.push({ ...item(p, integradoEm, pai, chave, linhaProduto), ...aviamentos, variantes });
    }
  }
  return {
    versao: 1, modo: r.modo ?? "normal", loja, gerado_em: o.geradoEm,
    pagina: r.pagina ? { limite: r.pagina.limite, maximo: r.pagina.maximo, produtos: modelos } : null, produtos,
    proximo_cursor: r.proximo_cursor ?? null,
  };
}
