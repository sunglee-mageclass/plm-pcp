// @vitest-environment happy-dom
// A parte de cima (montarResposta/montarManual/respostaExemplo, PUROS) roda sob "node" hoje; happy-dom é um
// SUPERSET dela — nenhum desses testes toca DOM, então nada muda de comportamento. A parte de baixo (render de
// verdade de ManualAba/ExemploDialog) é a única que PRECISA de happy-dom — mesmo padrão de
// integracao-api-tela.test.ts/integracao-celula.test.ts (checklist não-negociável: "regex-on-source test does
// NOT count" para componente com hooks/estado).
import { describe, it, expect, vi } from "vitest";
import { CAMINHO_FOTO_EXEMPLO, montarResposta, type LinhaLer, type RespostaLer } from "@/lib/integracao/api/resposta";
import {
  CHAVE_FICTICIA, TEXTO_PAGINA_PODE_MUDAR, montarManual, respostaExemplo,
  TEXTO_IDENTIFICACAO, TEXTO_UNIAO_COLUNAS, TEXTO_ENTREGUE_UMA_VEZ, TEXTO_SEM_WEBHOOK, TEXTO_UMA_LOJA_POR_CHAVE,
  TEXTO_REPROVADO_NAO_ENTREGA, TEXTO_PRECO_DIGITADO, TEXTO_LIMITE_POR_CHAVE, TEXTO_NOME_SUBLINHA, TEXTO_LOJA_OBRIGATORIA,
  TEXTO_FORMATO_OBJETOS,
} from "@/components/integracao/manual-conteudo";

// n6 (mesma razão de integracao-celula.test.ts/integracao-api-tela.test.ts): silencia o aviso de act() do React
// 19 dev.
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const R: RespostaLer = {
  status: "ok", modo: "normal", tenant_id: "t1", loja: { id: "t1", nome: "Loja X" }, colunas: ["Nome", "Foto"],
  chaves_colunas: ["nome", "foto"], proximo_cursor: null, validade_foto_dias: 7, pagina: { limite: 2, maximo: 50 },
  produtos: [
    { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
      { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", ["t1/fotos_modelo/a.jpg", "t1/fotos_modelo/b.jpg"]] },
      { tipo: "variante", loja_nome: "Loja X", valores: ["Saia P", []] }] },
    { modelo_id: "m2", estado: "integravel", assinatura: "b", integrado_em: null, linhas: [
      { tipo: "produto", valores: ["Blusa", []] }] },
  ],
};

describe("montarResposta — formato público em OBJETOS chave-valor + variantes aninhadas (Release A2, P-222 B/P-223 A)", () => {
  it("só os confirmados; produto = objeto com as chaves; variantes dentro; Foto = lista de links SÓ no produto ([] na variante)", () => {
    const out = montarResposta(R, {
      geradoEm: "2026-09-26T20:48:00.000Z",
      foto: (c) => c.map((p) => `https://x/${p}`),
      incluir: (id) => id === "m1",
      integradoEm: () => "2026-09-26T17:35:00.000Z",
    });
    expect(out).toEqual({
      versao: 1, modo: "normal", loja: { id: "t1", nome: "Loja X" }, gerado_em: "2026-09-26T20:48:00.000Z",
      pagina: { limite: 2, maximo: 50, produtos: 1 }, // D39 (P-89 A) + pai por cor: `produtos` = nº de modelos
      produtos: [{
        produto_id: "m1", cor_chave: null, loja_id: "t1", loja_nome: "Loja X", integrado_em: "2026-09-26T17:35:00.000Z",
        nome: "Saia", foto: ["https://x/t1/fotos_modelo/a.jpg", "https://x/t1/fotos_modelo/b.jpg"],
        variantes: [{ produto_id: "m1", cor_chave: null, loja_id: "t1", loja_nome: "Loja X", integrado_em: "2026-09-26T17:35:00.000Z", nome: "Saia P", foto: [] }],
      }],
      proximo_cursor: null,
    });
    // sem `colunas`/`linhas`; ordem das chaves: identificação → campos (ordem do layout) → variantes
    expect(Object.keys(out)).toEqual(["versao", "modo", "loja", "gerado_em", "pagina", "produtos", "proximo_cursor"]);
    expect(Object.keys(out.produtos[0])).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "foto", "variantes"]);
    expect(Object.keys(out.produtos[0].variantes[0])).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "foto"]);
  });
  it("sem incluir = todos; loja_nome cai no nome da loja; produto sem variantes => variantes: []; pagina ausente => null", () => {
    const out = montarResposta(R, { geradoEm: "g", foto: () => null });
    expect(out.produtos.map((p) => p.produto_id)).toEqual(["m1", "m2"]);
    expect(montarResposta({ ...R, pagina: undefined }, { geradoEm: "g", foto: () => null }).pagina).toBeNull();
    expect(out.produtos[1]).toEqual({ produto_id: "m2", cor_chave: null, loja_id: "t1", loja_nome: "Loja X", integrado_em: null, nome: "Blusa", foto: null,
      variantes: [] });
  });
  // m2/m2-R (mantido no formato novo): retrato do produto SEM a coluna Foto (P-93 A, fora da união) => o valor cru já chega
  // `null` em TODAS as linhas do produto — `montarResposta` preserva `null` no produto E na variante (nunca finge "lista vazia").
  it("Foto null no retrato do produto (P-93 A, campo fora da união) fica null no produto E na variante", () => {
    const semFoto: RespostaLer = {
      ...R,
      produtos: [
        { modelo_id: "m3", estado: "integravel", assinatura: "c", integrado_em: null, linhas: [
          { tipo: "produto", loja_nome: "Loja X", valores: ["Calça", null] },
          { tipo: "variante", loja_nome: "Loja X", valores: ["Calça P", null] },
        ] },
      ],
    };
    let chamouFoto = false;
    const out = montarResposta(semFoto, { geradoEm: "g", foto: () => { chamouFoto = true; return ["nunca"]; } });
    expect(out.produtos[0].foto).toBeNull(); // produto: null preservado
    expect(out.produtos[0].variantes[0].foto).toBeNull(); // variante: null TAMBÉM preservado (m2-R)
    expect(chamouFoto).toBe(false); // `foto()` nem é chamada quando o valor cru já é null
  });
  it("união de chaves da página: campo fora do retrato de UM produto vem null nele (e nas variantes dele), presente nos outros", () => {
    const uniao: RespostaLer = {
      ...R, chaves_colunas: ["nome", "ncm", "colecao"], colunas: ["Nome", "NCM", "Coleção"],
      produtos: [
        { modelo_id: "novo", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
          { tipo: "produto", valores: ["Saia", "6204.52.00", "Verão"] }, { tipo: "variante", valores: ["Saia P", "6204.52.00", "Verão"] }] },
        { modelo_id: "antigo", estado: "integrado", assinatura: "b", integrado_em: "2026-09-01T00:00:00.000Z", linhas: [
          { tipo: "produto", valores: ["Blusa", "6106.10.00", null] }, { tipo: "variante", valores: ["Blusa M", "6106.10.00", null] }] },
      ],
    };
    const out = montarResposta(uniao, { geradoEm: "g", foto: () => null });
    for (const p of out.produtos) {
      expect(Object.keys(p)).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "ncm", "colecao", "variantes"]);
      for (const v of p.variantes) expect(Object.keys(v)).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "ncm", "colecao"]);
    }
    expect(out.produtos[1]).toMatchObject({ produto_id: "antigo", integrado_em: "2026-09-01T00:00:00.000Z", colecao: null });
    expect(out.produtos[1].variantes[0]).toMatchObject({ nome: "Blusa M", colecao: null, integrado_em: "2026-09-01T00:00:00.000Z" });
    expect(out.produtos[0].variantes[0]).toMatchObject({ colecao: "Verão" });
  });
  it("as 21 chaves fixas do sistema (P-223 A) viram as chaves do objeto, na ordem do layout", () => {
    const chaves = ["nome", "ref_sku", "preco_anterior", "preco_venda", "peso", "ncm", "preco_custo", "cor_base", "cor_apelido", "tamanho",
      "titulo", "descricao", "keywords", "metatag", "comprimento", "largura", "altura", "foto", "colecao", "categoria_tecido", "linha"];
    const r21: RespostaLer = { ...R, chaves_colunas: chaves, colunas: chaves, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
        { tipo: "produto", valores: chaves.map((k) => (k === "foto" ? ["t1/x.jpg"] : `${k}-v`)) }] }] };
    const p = montarResposta(r21, { geradoEm: "g", foto: (c) => c }).produtos[0];
    expect(Object.keys(p)).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", ...chaves, "variantes"]);
    expect(p.ref_sku).toBe("ref_sku-v");
    expect(p.foto).toEqual(["t1/x.jpg"]);
  });
  it("chave reservada no chaves_colunas nunca sobrescreve a identificação (a rota já recusa com 500)", () => {
    const mal: RespostaLer = { ...R, chaves_colunas: ["produto_id", "nome"], colunas: ["X", "Nome"], produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [{ tipo: "produto", valores: ["HACK", "Saia"] }] }] };
    const p = montarResposta(mal, { geradoEm: "g", foto: () => null }).produtos[0];
    expect(p.produto_id).toBe("m1");
    expect(p.nome).toBe("Saia");
  });
});

describe("tecav — subcategoria_tecido (posicional) + aviamentos (array aninhado no produto)", () => {
  // subcategoria_tecido é chave POSICIONAL simples (como categoria_tecido/linha): produto pela posição, sublinha HERDA.
  it("subcategoria_tecido: string|null posicional no produto E herdada na sublinha (união da página)", () => {
    const comSub: RespostaLer = {
      ...R, chaves_colunas: ["nome", "subcategoria_tecido"], colunas: ["Nome", "Subcategoria do Tecido Principal"],
      produtos: [
        { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
          { tipo: "produto", valores: ["Saia", "Malha Fina"] },
          { tipo: "variante", valores: ["Saia P", "Malha Fina"] }] },
        { modelo_id: "m2", estado: "integravel", assinatura: "b", integrado_em: null, linhas: [
          { tipo: "produto", valores: ["Blusa", null] }] },
      ],
    };
    const out = montarResposta(comSub, { geradoEm: "g", foto: () => null });
    expect(out.produtos[0].subcategoria_tecido).toBe("Malha Fina");
    expect(out.produtos[0].variantes[0].subcategoria_tecido).toBe("Malha Fina"); // herda do produto (posicional)
    expect(out.produtos[1].subcategoria_tecido).toBeNull();
    // ordem: identificação → campos (incl. subcategoria_tecido) → variantes; aviamentos NÃO aparece (não marcado)
    expect(Object.keys(out.produtos[0])).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "subcategoria_tecido", "variantes"]);
  });
  // aviamentos MARCADO: array aninhado SÓ no produto, na ordem do banco (1 item por linha do BOM, pode ter duplicados —
  // NÃO deduplica). A variante NUNCA tem a chave.
  it("aviamentos marcado => produto ganha aviamentos:[{categoria,subcategoria},…] (ordem do banco, duplicados ok); variante sem a chave", () => {
    const bom = [
      { categoria: "Linha", subcategoria: "Costura" },
      { categoria: "Botão", subcategoria: "Metal" },
      { categoria: "Botão", subcategoria: "Metal" }, // duplicado de propósito (1 por linha do BOM)
    ];
    const comAvi: RespostaLer = {
      ...R, chaves_colunas: ["nome"], colunas: ["Nome"],
      produtos: [
        { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
          { tipo: "produto", valores: ["Saia"], aviamentos: bom },
          { tipo: "variante", valores: ["Saia P"] }] },
      ],
    };
    const p = montarResposta(comAvi, { geradoEm: "g", foto: () => null }).produtos[0];
    expect(p.aviamentos).toEqual(bom); // mesma ordem, inclusive o duplicado
    // ordem das chaves: identificação → campos → aviamentos → variantes
    expect(Object.keys(p)).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "aviamentos", "variantes"]);
    expect("aviamentos" in p.variantes[0]).toBe(false); // sublinha NUNCA tem aviamentos
  });
  it("aviamentos marcado mas produto sem aviamento (ou comprado) => array VAZIO (chave presente, [])", () => {
    const comAviVazio: RespostaLer = {
      ...R, chaves_colunas: ["nome"], colunas: ["Nome"],
      produtos: [
        { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
          { tipo: "produto", valores: ["Blusa"], aviamentos: [] }] },
      ],
    };
    const p = montarResposta(comAviVazio, { geradoEm: "g", foto: () => null }).produtos[0];
    expect(p.aviamentos).toEqual([]); // marcado => chave presente, mesmo vazia (distingue de "não marcado")
    expect(Object.keys(p)).toContain("aviamentos");
  });
  it("aviamentos NÃO marcado (coluna null/ausente) => o objeto-produto NÃO tem a chave aviamentos", () => {
    const semAvi: RespostaLer = {
      ...R, chaves_colunas: ["nome"], colunas: ["Nome"],
      produtos: [
        { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
          { tipo: "produto", valores: ["Saia"], aviamentos: null }] },
        { modelo_id: "m2", estado: "integravel", assinatura: "b", integrado_em: null, linhas: [
          { tipo: "produto", valores: ["Blusa"] }] }, // aviamentos ausente (undefined)
      ],
    };
    const out = montarResposta(semAvi, { geradoEm: "g", foto: () => null });
    for (const p of out.produtos) {
      expect("aviamentos" in p).toBe(false); // null e ausente => chave omitida
      expect(Object.keys(p)).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "variantes"]);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Integração PAI POR COR (dez/2026, T4): o produto deixa de ser 1 objeto e vira 1 objeto POR COR (o "pai"), com as filhas
// (variante×tamanho) daquela cor aninhadas em `variantes[]`; todo item ganha `cor_chave` (= variante_key; null no produto sem
// cor×tamanho); `pagina.produtos` conta MODELOS.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const VK_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const VK_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const FOTOS_M1 = ["t1/fotos_modelo/a.jpg", "t1/fotos_modelo/b.jpg"];
const AVI_M1 = [{ categoria: "Botão", subcategoria: "Metal" }, { categoria: "Linha", subcategoria: null }];
// `chaves_colunas` do pai por cor: nome, cor_base, tamanho, foto (posições 0..3). A linha PAI leva o nome/cor do pai; o `foto` do pai
// NÃO vem da linha pai (a foto é do produto) — de propósito a linha pai traz `[]` ali para provar que ela é ignorada.
const RPAI: RespostaLer = {
  status: "ok", modo: "normal", tenant_id: "t1", loja: { id: "t1", nome: "Loja X" }, colunas: ["Nome", "Cor", "Tamanho", "Foto"],
  chaves_colunas: ["nome", "cor_base", "tamanho", "foto"], proximo_cursor: null, validade_foto_dias: 7, pagina: { limite: 2, maximo: 50 },
  produtos: [
    { modelo_id: "m1", estado: "integravel", assinatura: "a", integrado_em: null, linhas: [
      { tipo: "produto", loja_nome: "Loja X", variante_key: null, tamanho_key: null, valores: ["Vestido", null, null, FOTOS_M1], aviamentos: AVI_M1 },
      { tipo: "pai", loja_nome: "Loja X", variante_key: VK_A, tamanho_key: null, valores: ["Vestido Preto", "Preto", null, []] },
      { tipo: "variante", loja_nome: "Loja X", variante_key: VK_A, tamanho_key: "P", valores: ["Vestido Preto P", "Preto", "P", []] },
      { tipo: "variante", loja_nome: "Loja X", variante_key: VK_A, tamanho_key: "M", valores: ["Vestido Preto M", "Preto", "M", []] },
      { tipo: "pai", loja_nome: "Loja X", variante_key: VK_B, tamanho_key: null, valores: ["Vestido Azul", "Azul", null, []] },
      { tipo: "variante", loja_nome: "Loja X", variante_key: VK_B, tamanho_key: "P", valores: ["Vestido Azul P", "Azul", "P", []] },
    ] },
    { modelo_id: "m2", estado: "integravel", assinatura: "b", integrado_em: null, linhas: [
      { tipo: "produto", variante_key: null, tamanho_key: null, valores: ["Blusa", null, null, []] }] },
  ],
};
const ID = ["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em"];

describe("pai por cor (T4) — montarResposta: 1 objeto por pai, cor_chave, pagina.produtos", () => {
  it("pai por cor: 1 objeto por pai, cor_chave = variante_key no pai e nas filhas, filhas agrupadas, foto do pai = links da linha produto, [] nas filhas, aviamentos copiados em cada pai, pagina.produtos = nº de modelos (2 pais do mesmo modelo contam 1)", () => {
    const out = montarResposta(RPAI, {
      geradoEm: "g", foto: (c) => c.map((p) => `https://x/${p}`), incluir: (id) => id === "m1", integradoEm: () => "2026-12-16T00:00:00.000Z",
    });
    const links = FOTOS_M1.map((p) => `https://x/${p}`);
    const base = { loja_id: "t1", loja_nome: "Loja X", integrado_em: "2026-12-16T00:00:00.000Z", produto_id: "m1" };
    expect(out.produtos).toEqual([
      { ...base, cor_chave: VK_A, nome: "Vestido Preto", cor_base: "Preto", tamanho: null, foto: links, aviamentos: AVI_M1, variantes: [
        { ...base, cor_chave: VK_A, nome: "Vestido Preto P", cor_base: "Preto", tamanho: "P", foto: [] },
        { ...base, cor_chave: VK_A, nome: "Vestido Preto M", cor_base: "Preto", tamanho: "M", foto: [] }] },
      { ...base, cor_chave: VK_B, nome: "Vestido Azul", cor_base: "Azul", tamanho: null, foto: links, aviamentos: AVI_M1, variantes: [
        { ...base, cor_chave: VK_B, nome: "Vestido Azul P", cor_base: "Azul", tamanho: "P", foto: [] }] },
    ]);
    expect(out.produtos).toHaveLength(2); // 2 objetos...
    expect(out.pagina).toEqual({ limite: 2, maximo: 50, produtos: 1 }); // ...de 1 MODELO só
    // sem `incluir`: 2 modelos => 3 objetos (2 pais do m1 + o produto sem cor do m2), pagina.produtos = 2
    const todos = montarResposta(RPAI, { geradoEm: "g", foto: () => null });
    expect(todos.produtos.map((p) => [p.produto_id, p.cor_chave])).toEqual([["m1", VK_A], ["m1", VK_B], ["m2", null]]);
    expect(todos.pagina?.produtos).toBe(2);
  });
  it("o pai herda a ordem das linhas (pai A, filhas de A, pai B…) e a variante de cor B nunca cai no pai A", () => {
    const embaralhado: RespostaLer = { ...RPAI, produtos: [{ ...RPAI.produtos![0], linhas: [
      RPAI.produtos![0].linhas[0], RPAI.produtos![0].linhas[1], RPAI.produtos![0].linhas[4], // pai A, pai B
      RPAI.produtos![0].linhas[2], RPAI.produtos![0].linhas[5], RPAI.produtos![0].linhas[3], // A×P, B×P, A×M
    ] }] };
    const out = montarResposta(embaralhado, { geradoEm: "g", foto: () => null });
    expect(out.produtos.map((p) => [p.cor_chave, p.variantes.map((v) => v.nome)])).toEqual([
      [VK_A, ["Vestido Preto P", "Vestido Preto M"]], [VK_B, ["Vestido Azul P"]]]);
  });
  it("sem pai e sem variantes: 1 objeto do produto com cor_chave null, variantes []", () => {
    const out = montarResposta(RPAI, { geradoEm: "g", foto: (c) => c, incluir: (id) => id === "m2" });
    expect(out.produtos).toEqual([{ produto_id: "m2", cor_chave: null, loja_id: "t1", loja_nome: "Loja X", integrado_em: null,
      nome: "Blusa", cor_base: null, tamanho: null, foto: [], variantes: [] }]);
    expect(out.pagina?.produtos).toBe(1);
  });
  it("sem pai e COM variantes (montagem direta de exemplo/legado; a rota recusa esse formato): 1 objeto do produto + TODAS as variantes, cor_chave = a da própria linha ?? null", () => {
    const semPai: RespostaLer = { ...RPAI, produtos: [{ ...RPAI.produtos![0], linhas: [
      RPAI.produtos![0].linhas[0], RPAI.produtos![0].linhas[2], { tipo: "variante", valores: ["Vestido sem chave", "Preto", "G", []] }] }] };
    const out = montarResposta(semPai, { geradoEm: "g", foto: () => null });
    expect(out.produtos).toHaveLength(1);
    expect(out.produtos[0].cor_chave).toBeNull();
    expect(out.produtos[0].aviamentos).toEqual(AVI_M1);
    expect(out.produtos[0].variantes.map((v) => [v.nome, v.cor_chave])).toEqual([["Vestido Preto P", VK_A], ["Vestido sem chave", null]]);
  });
  it("m2 preservado: foto null no retrato → null no pai e nas filhas (o `foto()` nem é chamado)", () => {
    const semFoto: RespostaLer = { ...RPAI, produtos: [{ ...RPAI.produtos![0], linhas: RPAI.produtos![0].linhas.map((l) => ({
      ...l, valores: l.valores.map((v, i) => (i === 3 ? null : v)) })) }] };
    let chamou = false;
    const out = montarResposta(semFoto, { geradoEm: "g", foto: () => { chamou = true; return ["nunca"]; } });
    expect(chamou).toBe(false);
    for (const p of out.produtos) {
      expect(p.foto).toBeNull();
      for (const v of p.variantes) expect(v.foto).toBeNull();
    }
  });
  it("cor_chave em chaves_colunas nunca sobrescreve a identificação (a rota já recusa com 500)", () => {
    const mal: RespostaLer = { ...RPAI, chaves_colunas: ["cor_chave", "nome", "cor_base", "foto"], produtos: [{ ...RPAI.produtos![0], linhas:
      RPAI.produtos![0].linhas.map((l) => ({ ...l, valores: ["HACK", l.valores[0], l.valores[1], l.valores[3]] })) }] };
    const out = montarResposta(mal, { geradoEm: "g", foto: () => null });
    expect(out.produtos.map((p) => p.cor_chave)).toEqual([VK_A, VK_B]);
    for (const p of out.produtos) expect(p.variantes.map((v) => v.cor_chave)).toEqual(p.variantes.map(() => p.cor_chave));
    expect(JSON.stringify(out)).not.toContain("HACK");
  });
  it("ordem das chaves do item: produto_id, cor_chave, loja_id, loja_nome, integrado_em, depois os campos (pai: + aviamentos + variantes)", () => {
    const out = montarResposta(RPAI, { geradoEm: "g", foto: () => null });
    const [pai] = out.produtos;
    expect(Object.keys(pai)).toEqual([...ID, "nome", "cor_base", "tamanho", "foto", "aviamentos", "variantes"]);
    expect(Object.keys(pai.variantes[0])).toEqual([...ID, "nome", "cor_base", "tamanho", "foto"]);
    // fallback sem cor (m2): mesma ordem; aviamentos só quando marcado
    expect(Object.keys(out.produtos[2])).toEqual([...ID, "nome", "cor_base", "tamanho", "foto", "variantes"]);
  });
  it("P5 — cor_chave sai SEMPRE (null, nunca undefined): variante_key AUSENTE (linha produto do modo teste) E variante_key null (modo normal) dão a MESMA chave presente com null no JSON", () => {
    const casos: [string, Partial<LinhaLer>][] = [
      ["ausente (modo teste)", {}], ["null (modo normal)", { variante_key: null, tamanho_key: null }],
    ];
    for (const [nome, chaves] of casos) {
      const r: RespostaLer = { ...RPAI, modo: nome.includes("teste") ? "teste" : "normal", produtos: [{ ...RPAI.produtos![1], linhas: [
        { tipo: "produto", valores: ["Produto Exemplo", null, null, []], ...chaves }] }] };
      const out = montarResposta(r, { geradoEm: "g", foto: () => null });
      expect(Object.hasOwn(out.produtos[0], "cor_chave"), nome).toBe(true); // propriedade PRÓPRIA, não só `undefined`
      expect(out.produtos[0].cor_chave, nome).toBeNull(); // null, nunca undefined
      const json = JSON.stringify(out); // o que a rota serializa: `undefined` seria DESCARTADO aqui
      expect(json, nome).toContain('"cor_chave":null');
      expect(Object.hasOwn(JSON.parse(json).produtos[0], "cor_chave"), nome).toBe(true);
      expect(JSON.parse(json).produtos[0].cor_chave, nome).toBeNull();
    }
    // fallback sem pai com filha sem `variante_key` (exemplo/legado): a filha também leva `cor_chave: null` explícito
    const semPai: RespostaLer = { ...RPAI, produtos: [{ ...RPAI.produtos![1], linhas: [
      { tipo: "produto", valores: ["Produto Exemplo", null, null, []] }, { tipo: "variante", valores: ["Produto Exemplo P", null, "P", []] }] }] };
    const j = JSON.parse(JSON.stringify(montarResposta(semPai, { geradoEm: "g", foto: () => null })));
    expect(Object.hasOwn(j.produtos[0].variantes[0], "cor_chave")).toBe(true);
    expect(j.produtos[0].variantes[0].cor_chave).toBeNull();
  });
  it("A1 — formato REAL de `aviamentos` (o que o banco entrega): posicional em `valores` e em `chaves_colunas` → vira o array do pai; nunca a chave posicional", () => {
    // `aviamentos` é a 23ª chave do layout: último de chaves_colunas; array na linha produto; `[]` no pai e nas filhas.
    const real: RespostaLer = { ...RPAI, colunas: ["Nome", "Cor", "Tamanho", "Foto", "Aviamentos"], chaves_colunas: ["nome", "cor_base", "tamanho", "foto", "aviamentos"],
      produtos: [{ ...RPAI.produtos![0], linhas: RPAI.produtos![0].linhas.map((l) => {
        const { aviamentos: _descarta, ...resto } = l as typeof l & { aviamentos?: unknown };
        return { ...resto, valores: [...l.valores, l.tipo === "produto" ? AVI_M1 : []] };
      }) }] };
    const out = montarResposta(real, { geradoEm: "g", foto: () => null });
    expect(out.produtos).toHaveLength(2);
    for (const p of out.produtos) {
      expect(p.aviamentos).toEqual(AVI_M1); // o pai leva os aviamentos do PRODUTO
      expect(Object.keys(p)).toEqual([...ID, "nome", "cor_base", "tamanho", "foto", "aviamentos", "variantes"]);
      for (const v of p.variantes) expect("aviamentos" in v).toBe(false); // a filha nunca
    }
  });
  it("A1 — `aviamentos` NÃO marcado no produto (null na posição, mas na união da página) => nenhum pai ganha a chave; produto sem aviamento marcado => []", () => {
    const real = (avi: unknown): RespostaLer => ({ ...RPAI, chaves_colunas: ["nome", "aviamentos", "cor_base", "tamanho", "foto"],
      produtos: [{ ...RPAI.produtos![0], linhas: RPAI.produtos![0].linhas.map((l) => ({ ...l,
        valores: [l.valores[0], l.tipo === "produto" ? avi : [], ...l.valores.slice(1)] })) }] });
    const nulo = montarResposta(real(null), { geradoEm: "g", foto: () => null });
    for (const p of nulo.produtos) expect("aviamentos" in p).toBe(false);
    const vazio = montarResposta(real([]), { geradoEm: "g", foto: (c) => c });
    for (const p of vazio.produtos) expect(p.aviamentos).toEqual([]);
    // a posição de `aviamentos` NO MEIO: foto/nome/cor continuam nos valores certos depois de tirar o índice
    expect(vazio.produtos[0]).toMatchObject({ nome: "Vestido Preto", cor_base: "Preto", foto: FOTOS_M1 });
  });
  it("a normalização de `aviamentos` não muta a entrada e é idempotente (montarResposta de novo sobre a mesma resposta dá o mesmo)", () => {
    const real: RespostaLer = { ...RPAI, chaves_colunas: ["nome", "aviamentos", "cor_base", "tamanho", "foto"],
      produtos: [{ ...RPAI.produtos![0], linhas: RPAI.produtos![0].linhas.map((l) => ({ ...l, valores: [l.valores[0], l.tipo === "produto" ? AVI_M1 : [], ...l.valores.slice(1)] })) }] };
    const antes = JSON.stringify(real);
    const a = montarResposta(real, { geradoEm: "g", foto: () => null });
    expect(JSON.stringify(real)).toBe(antes);
    expect(montarResposta(real, { geradoEm: "g", foto: () => null })).toEqual(a);
  });
});

describe("Manual da API (P-81 A) — 9 tópicos e exemplos no formato real", () => {
  it("9 tópicos na ordem do mockup; comandos com o endereço do site e a chave fictícia", () => {
    const m = montarManual("https://sistrama.sung-lee.workers.dev");
    expect(m.map((s) => s.titulo)).toEqual([
      "O que é e como funciona", "Passo a passo para integrar", "Endereço e comandos", "Parâmetros", "A resposta explicada",
      "Códigos de resposta", "Boas práticas", "Perguntas frequentes", "Checklist antes de ligar de verdade",
    ]);
    const cmds = JSON.stringify(m[2]);
    // Release A2 (P-224 B+): todo comando leva loja= (sem loja ativa: o marcador)
    expect(cmds).toContain("https://sistrama.sung-lee.workers.dev/api/integracao/v1/produtos?loja=<codigo-da-loja>&limite=50");
    // P-89 A: o tamanho da página pode mudar — o texto aparece em Parâmetros, Boas práticas e FAQ
    for (const i of [3, 6, 7]) expect(JSON.stringify(m[i]), m[i].titulo).toContain(TEXTO_PAGINA_PODE_MUDAR);
    expect(JSON.stringify(m[4])).toContain("pagina.maximo");
    expect(cmds).toContain(`Bearer ${CHAVE_FICTICIA}`);
    expect(cmds).toContain("modo=teste");
  });
  // Fix round 1 T16 (revisão I1–I8, code review "task-16-review.md"): as decisões do dono que o dispatch exige
  // (carry.md:42-45 "T16 (Manual)" + progress.md:171) precisam estar no texto de VERDADE que a tela mostra — um
  // teste por item, cada um checando a frase-chave da constante exportada dentro do JSON do manual inteiro. Sem
  // isso, uma edição futura pode apagar a frase em silêncio e nenhum teste percebe.
  it("I1–I9: cada decisão do dono aparece no texto do Manual (uma vez sumida, o teste falha)", () => {
    const m = montarManual("https://site");
    const tudo = JSON.stringify(m);
    expect(tudo, "I1 produto_id/SKU/nunca por nome/réplicas").toContain(TEXTO_IDENTIFICACAO);
    expect(tudo, "I2 P-93 A: união de colunas, campo fora do retrato = null").toContain(TEXTO_UNIAO_COLUNAS);
    expect(tudo, "I3 produto é entregue uma vez").toContain(TEXTO_ENTREGUE_UMA_VEZ);
    expect(tudo, "I4 pull-only, sem webhook").toContain(TEXTO_SEM_WEBHOOK);
    expect(tudo, "I5 loja_id/loja_nome em toda linha, uma chave = uma loja").toContain(TEXTO_UMA_LOJA_POR_CHAVE);
    expect(tudo, "I6 P-99 A: reprovado não entrega enquanto reprovado").toContain(TEXTO_REPROVADO_NAO_ENTREGA);
    expect(tudo, "I7 P-100 A: só o preço digitado conta").toContain(TEXTO_PRECO_DIGITADO);
    expect(tudo, "I8 limite por chave por minuto, teste conta").toContain(TEXTO_LIMITE_POR_CHAVE);
    expect(tudo, "I9 P-126: nome da sublinha leva a cor").toContain(TEXTO_NOME_SUBLINHA);
  });
  it("exemplo NORMAL: o item é o PAI da cor (nome + cor, SKU sem tamanho); a variante leva Nome + cor + tamanho (P-126) e o SKU completo, DENTRO do pai", () => {
    const n = respostaExemplo("normal", "https://site");
    expect(n.produtos).toHaveLength(1);
    expect(n.produtos[0].nome).toBe("Saia Marola Preto");
    expect(n.produtos[0].ref_sku).toBe("SAMA0019PR");
    expect(n.produtos[0].tamanho).toBeNull();
    expect(n.produtos[0].variantes.map((v) => v.nome)).toEqual(["Saia Marola Preto P", "Saia Marola Preto M"]);
    expect(n.produtos[0].variantes.map((v) => v.ref_sku)).toEqual(["SAMA0019PRP", "SAMA0019PRM"]);
  });
  it("exemplo TESTE: produtos fictícios, 21 chaves, foto pública de exemplo, cursor da 2ª página, nome com a cor (P-126)", () => {
    const t = respostaExemplo("teste", "https://site");
    expect(t.modo).toBe("teste");
    const p = t.produtos[0];
    // identificação(5: + cor_chave, pai por cor) + 22 chaves posicionais (21 do layout + subcategoria_tecido; aviamentos NÃO é posicional) + aviamentos(1, array aninhado) + variantes(1)
    // (pai por cor: o item é o PAI da cor "Cor Exemplo" — espelho do `_integracao_exemplo` do banco — e as filhas P/M ficam dentro dele)
    expect(Object.keys(p)).toHaveLength(5 + 22 + 1 + 1);
    expect([p.colecao, p.categoria_tecido, p.linha]).toEqual(["Coleção Exemplo", "Malha", "Casual"]);
    // tecav: subcategoria_tecido posicional (herda na sublinha) + aviamentos array aninhado SÓ no produto (igual ao _integracao_exemplo do banco)
    expect(p.subcategoria_tecido).toBe("Malha Fina");
    expect(p.variantes[0].subcategoria_tecido).toBe("Malha Fina");
    expect(p.aviamentos).toEqual([{ categoria: "Botão", subcategoria: "Metal" }, { categoria: "Zíper", subcategoria: "Invisível" }]);
    expect("aviamentos" in p.variantes[0]).toBe(false); // sublinha nunca tem aviamentos
    expect(p.produto_id).toBe("exemplo-0001");
    expect(p.foto).toEqual([`https://site${CAMINHO_FOTO_EXEMPLO}`]);
    expect(p.variantes[0].foto).toEqual([]);
    expect([p.integrado_em, ...p.variantes.map((v) => v.integrado_em)].every((x) => x === null)).toBe(true);
    expect(t.proximo_cursor).toBe("eyJleGVtcGxvIjogMn0=");
    expect(t.pagina).toEqual({ limite: 2, maximo: 50, produtos: 1 });
    expect(p.nome).toBe("Produto Exemplo 1 Cor Exemplo");
    expect(p.ref_sku).toBe("EXPL0001-COR");
    expect(p.variantes[0].nome).toBe("Produto Exemplo 1 Cor Exemplo P");
    expect(p.variantes[0].ref_sku).toBe("EXPL0001-COR-P");
  });
  it("textos novos (pai por cor): TEXTO_IDENTIFICACAO cita cor_chave; TEXTO_FORMATO_OBJETOS cita 'UMA COR'; tabela tem a linha cor_chave e pagina com produtos; FAQ 'mais itens'; checklist cor_chave", () => {
    expect(TEXTO_IDENTIFICACAO).toContain("PAI (uma cor do produto) por produto_id + cor_chave");
    expect(TEXTO_IDENTIFICACAO).toContain("a cor_chave é a mesma em todos os tamanhos daquela cor");
    expect(TEXTO_IDENTIFICACAO).toContain("a chave de ligação é sempre produto_id + cor_chave no pai e produto_id + SKU na variante");
    expect(TEXTO_FORMATO_OBJETOS).toContain("UMA COR de um produto (o pai)");
    expect(TEXTO_FORMATO_OBJETOS).toContain("ref_sku → SAMA0019PR, que é o SKU da loja sem a parte do tamanho");
    expect(TEXTO_FORMATO_OBJETOS).toContain("um produto nunca é dividido entre páginas");
    expect(TEXTO_FORMATO_OBJETOS).toContain("cor_chave vazio (null) e variantes vazio ([])");
    // T7 m7 (Ruling P20): cor_chave null vale SÓ para produto SEM variantes — produto com tamanho e sem cor tem pai com cor_chave preenchida
    expect(TEXTO_FORMATO_OBJETOS).toContain("produto sem variantes vem como 1 item com cor_chave vazio (null)");
    expect(TEXTO_FORMATO_OBJETOS).toContain("com variantes, a cor_chave sempre vem preenchida");
    expect(TEXTO_FORMATO_OBJETOS).not.toContain("produto sem cor e sem tamanho vem como 1 item");
    const m = montarManual("https://site");
    const tudo = JSON.stringify(m);
    expect(tudo, "I1 identificação por cor").toContain(TEXTO_IDENTIFICACAO);
    expect(tudo, "formato por cor").toContain(TEXTO_FORMATO_OBJETOS);
    // tabela "A resposta explicada" (s5): pagina com produtos, produtos[] por cor, variantes[] = tamanhos da cor, linha NOVA cor_chave
    const tabela = m[4].blocos.find((b) => b.tipo === "tabela" && b.cabecalho[0] === "Campo");
    expect(tabela && tabela.tipo === "tabela").toBe(true);
    const linhas = (tabela as { linhas: string[][] }).linhas;
    const porCampo = (c: string) => linhas.find((l) => l[0] === c)?.[1] ?? "";
    expect(porCampo("pagina")).toContain("{limite, maximo, produtos}");
    expect(porCampo("pagina")).toContain("produtos[] pode trazer MAIS itens que limite: é um item por COR de cada produto");
    expect(porCampo("produtos[]")).toContain("UM objeto por COR de cada produto (o pai)");
    expect(porCampo("produtos[]")).toContain("produto_id, cor_chave, loja_id, loja_nome, integrado_em");
    expect(porCampo("produtos[]")).toContain("Produto sem variantes = 1 objeto com cor_chave null");
    expect(porCampo("produtos[]")).not.toContain("Produto sem cor × tamanho");
    expect(porCampo("produtos[].variantes[]")).toContain("os tamanhos daquela cor (um por tamanho)");
    expect(porCampo("cor_chave")).toContain("código FIXO da cor do produto");
    expect(porCampo("cor_chave")).toContain("null só no produto sem variantes");
    expect(porCampo("cor_chave")).not.toContain("null no produto sem cor");
    expect(porCampo("cor_chave")).toContain("com produto_id, é a chave de ligação do pai");
    // FAQ (2 novas) — pergunta e resposta verbatim do brief
    const faq = m[7].blocos.flatMap((b) => (b.tipo === "faq" ? b.itens : []));
    expect(faq.find((i) => i.p === "Por que vieram mais itens em produtos[] do que o limite?")?.r)
      .toBe("Porque cada COR de um produto é um item (o pai). limite e pagina.produtos contam PRODUTOS; um produto com 3 cores vem como 3 itens, sempre na mesma página (um produto nunca é dividido entre páginas).");
    expect(faq.find((i) => i.p === "E um produto sem cor nem tamanho?")?.r)
      .toBe("Vem como 1 item com cor_chave null, tamanho null, ref_sku igual à REF e variantes vazio ([]). Isso só vale quando a loja não usa cor, tamanho nem SKU nos Campos da API; com os campos padrão, o produto sem cor × tamanho fica com a falta “variantes cor × tamanho” e não pode ser integrado (a regra de sempre).");
    // checklist (+2)
    const check = m[8].blocos.flatMap((b) => (b.tipo === "lista" ? b.itens : []));
    expect(check).toContain("Guardo o produto_id e a cor_chave de cada pai no meu sistema.");
    expect(check).toContain("Sei que produtos[] pode ter mais itens que limite (um por cor).");
    // exemplos JS/Python leem a cor_chave
    const cmds = JSON.stringify(m[2]);
    expect(cmds).toContain("console.log(produto.produto_id, produto.cor_chave, produto.nome);");
    expect(cmds).toContain('print(produto[\\"produto_id\\"], produto[\\"cor_chave\\"], produto.get(\\"nome\\"))');
  });
  it("respostaExemplo: o 1º item é o PAI (cor_chave string, tamanho null, SKU sem tamanho), variantes[0].cor_chave igual, pagina.produtos = 1 — normal e teste", () => {
    for (const modo of ["normal", "teste"] as const) {
      const r = respostaExemplo(modo, "https://site");
      const p = r.produtos[0];
      expect(typeof p.cor_chave, modo).toBe("string");
      expect(p.cor_chave as string, modo).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(p.variantes.length, modo).toBeGreaterThan(0);
      expect(p.variantes[0].cor_chave, modo).toBe(p.cor_chave);
      expect(p.tamanho, modo).toBeNull();
      for (const v of p.variantes) {
        expect(v.cor_chave, modo).toBe(p.cor_chave);
        expect(v.produto_id, modo).toBe(p.produto_id);
        expect(typeof v.tamanho, modo).toBe("string");
        expect(v.cor_base, modo).toBe(p.cor_base);
        // o SKU do pai = o SKU completo MENOS só o tamanho (a variante começa pelo SKU do pai)
        expect((v.ref_sku as string).startsWith(p.ref_sku as string), modo).toBe(true);
        expect("aviamentos" in v, modo).toBe(false);
      }
      expect(r.pagina?.produtos, modo).toBe(1);
      expect(r.produtos).toHaveLength(1);
    }
    // o teste espelha o `_integracao_exemplo` do banco (mesmo variante_key = md5('exemplo-pai-1')::uuid)
    expect(respostaExemplo("teste", "https://site").produtos[0].cor_chave).toBe("f632ad59-8811-c54f-0e4c-c9e9b02b1e77");
  });
  it("Release A2: comandos com o código da loja ativa; loja obrigatória e formato em objetos no texto do Manual", () => {
    const m = montarManual("https://site", "37889b78-fffb-404b-8c75-18b7e50a1d9b");
    const cmds = JSON.stringify(m[2]);
    expect(cmds).toContain("https://site/api/integracao/v1/produtos?loja=37889b78-fffb-404b-8c75-18b7e50a1d9b&limite=50");
    expect(cmds).toContain("loja=37889b78-fffb-404b-8c75-18b7e50a1d9b&modo=teste");
    expect(cmds).toContain('\\"loja\\": \\"37889b78-fffb-404b-8c75-18b7e50a1d9b\\"'); // Python params
    const tudo = JSON.stringify(m);
    expect(tudo).toContain(TEXTO_LOJA_OBRIGATORIA);
    expect(tudo).toContain(TEXTO_FORMATO_OBJETOS);
    expect(JSON.stringify(m[3])).toContain('"loja"'); // linha da tabela de parâmetros
    expect(JSON.stringify(m[5])).toContain("loja_nao_autorizada"); // códigos de resposta
    expect(JSON.stringify(m[4])).toContain('["categoria_tecido","Categoria do Tecido Principal"]'); // tabela de chaves
    expect(JSON.stringify(m[4])).not.toContain('"colunas"');
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Render de verdade — react-dom/client + happy-dom (mesmo padrão de integracao-api-tela.test.ts/
// integracao-celula.test.ts). ManualAba e ExemploDialog não têm arquivo de teste próprio em permitidos.txt —
// entram aqui, no único arquivo de teste desta task.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function montarManualAba() {
  vi.resetModules();
  const rpcSpy = vi.fn(async (nome: string) => {
    if (nome === "integracao_exemplo") {
      return {
        data: {
          status: "ok", modo: "teste", tenant_id: "t1", loja: { id: "t1", nome: "Loja Teste" },
          colunas: ["Nome", "Foto"], chaves_colunas: ["nome", "foto"], validade_foto_dias: 7,
          pagina: { limite: 2, maximo: 50 }, proximo_cursor: null,
          produtos: [{ modelo_id: "exemplo-0001", estado: "teste", assinatura: null, integrado_em: null,
            linhas: [{ tipo: "produto", valores: ["Produto Exemplo 1", ["exemplo"]] }] }],
        },
        error: null,
      };
    }
    return { data: null, error: new Error(`RPC não mockada: ${nome}`) };
  });
  vi.doMock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcSpy } }));
  vi.doMock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
  const toastMocks = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  vi.doMock("sonner", () => ({ toast: toastMocks }));
  const clipboardMock = { writeText: vi.fn(async () => {}) };
  Object.defineProperty(navigator, "clipboard", { value: clipboardMock, configurable: true });
  const { createElement } = await import("react");
  const { act } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { ManualAba } = await import("@/components/integracao/ManualAba");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ManualAba)));
  });
  return {
    container, rpcSpy, toastMocks, clipboardMock,
    esperar: () => act(async () => { await new Promise((r) => setTimeout(r, 10)); }),
    desmontar: () => act(async () => { root.unmount(); container.remove(); }),
  };
}

describe("ManualAba — os 9 tópicos, índice e 'Ver resposta de exemplo' (render de verdade)", () => {
  it("desenha as 9 seções (índice + títulos) e o texto 'só super admin'", async () => {
    const view = await montarManualAba();
    const titulos = Array.from(view.container.querySelectorAll("h3")).map((h) => h.textContent);
    expect(titulos).toEqual([
      "1. O que é e como funciona", "2. Passo a passo para integrar", "3. Endereço e comandos", "4. Parâmetros",
      "5. A resposta explicada", "6. Códigos de resposta", "7. Boas práticas", "8. Perguntas frequentes",
      "9. Checklist antes de ligar de verdade",
    ]);
    const linksIndice = Array.from(view.container.querySelectorAll('nav[aria-label="Índice do manual"] a'));
    expect(linksIndice).toHaveLength(9);
    expect(view.container.textContent).toContain("Esta aba é só do super admin.");
    await view.desmontar();
  });
  it("ManualAba renderiza (happy-dom) sem erro com os textos novos do pai por cor", async () => {
    const view = await montarManualAba();
    try {
      const texto = view.container.textContent ?? "";
      expect(texto).toContain("UMA COR de um produto (o pai)");
      expect(texto).toContain("produto_id + cor_chave");
      expect(texto).toContain("Por que vieram mais itens em produtos[] do que o limite?");
      expect(texto).toContain("E um produto sem cor nem tamanho?");
      expect(texto).toContain("Guardo o produto_id e a cor_chave de cada pai no meu sistema.");
      // o exemplo (JSON) mostra o pai com a cor_chave e a página com `produtos`
      expect(texto).toContain('"cor_chave"');
      expect(texto).toContain('"produtos": 1');
    } finally {
      await view.desmontar(); // sempre desmonta: um vermelho aqui não pode deixar o <pre> no body para os testes do ExemploDialog
    }
  });
  it("botão 'Ver resposta de exemplo' abre o dialog e chama a RPC integracao_exemplo (N12)", async () => {
    const view = await montarManualAba();
    const botao = Array.from(view.container.querySelectorAll("button"))
      .find((b) => b.textContent === "Ver resposta de exemplo (modo teste)") as HTMLButtonElement;
    expect(botao).toBeTruthy();
    const { act } = await import("react");
    await act(async () => { botao.click(); });
    await view.esperar();
    expect(view.rpcSpy).toHaveBeenCalledWith("integracao_exemplo");
    // O Dialog do Radix renderiza em portal, no <body> — não dentro de `container`.
    expect(document.body.textContent).toContain("Resposta de exemplo (modo teste)");
    expect(document.body.textContent).toContain("Produto Exemplo 1");
    await view.desmontar();
  });
  it("Copiar num bloco de código chama o clipboard com o código exato", async () => {
    const view = await montarManualAba();
    const botoesCopiar = Array.from(view.container.querySelectorAll("button")).filter((b) => b.textContent === "Copiar");
    expect(botoesCopiar.length).toBeGreaterThan(0);
    const { act } = await import("react");
    await act(async () => { botoesCopiar[0].click(); });
    await view.esperar();
    expect(view.clipboardMock.writeText).toHaveBeenCalledTimes(1);
    expect(view.clipboardMock.writeText.mock.calls[0][0]).toContain(`Bearer ${CHAVE_FICTICIA}`);
    expect(view.toastMocks.success).toHaveBeenCalledWith("Copiado.");
    await view.desmontar();
  });
});

describe("ExemploDialog — isolado (foto=null de propósito, N12)", () => {
  it("monta a resposta com montarResposta e mostra a foto como null (sem link)", async () => {
    vi.resetModules();
    const rpcSpy = vi.fn(async (nome: string) => {
      if (nome === "integracao_exemplo") {
        return {
          data: {
            status: "ok", modo: "teste", tenant_id: "t1", loja: { id: "t1", nome: "Loja Teste" },
            colunas: ["Nome", "Foto"], chaves_colunas: ["nome", "foto"], validade_foto_dias: 7,
            pagina: { limite: 2, maximo: 50 }, proximo_cursor: null,
            produtos: [{ modelo_id: "exemplo-0001", estado: "teste", assinatura: null, integrado_em: null,
              linhas: [{ tipo: "produto", valores: ["Produto Exemplo 1", ["exemplo"]] }] }],
          },
          error: null,
        };
      }
      return { data: null, error: new Error(`RPC não mockada: ${nome}`) };
    });
    vi.doMock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcSpy } }));
    vi.doMock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
    const { createElement } = await import("react");
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { ExemploDialog } = await import("@/components/integracao/ExemploDialog");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const onFechar = vi.fn();
    await act(async () => {
      root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExemploDialog, { onFechar })));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(rpcSpy).toHaveBeenCalledWith("integracao_exemplo");
    const pre = document.body.querySelector("pre");
    expect(pre).toBeTruthy();
    const json = JSON.parse(pre!.textContent ?? "{}");
    expect(json.produtos[0].foto).toBeNull(); // foto = null (sem link) de propósito
    expect(json.produtos[0].variantes).toEqual([]);
    expect(json.linhas).toBeUndefined(); // Release A2: formato em objetos
    expect(json.colunas).toBeUndefined();
    // Fechar chama o callback do chamador.
    const fechar = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent === "Fechar") as HTMLButtonElement;
    await act(async () => { fechar.click(); });
    expect(onFechar).toHaveBeenCalledTimes(1);
    await act(async () => { root.unmount(); container.remove(); });
  });
  it("erro da RPC mostra mensagemErro (nunca o dialog fica em 'Montando…' para sempre)", async () => {
    vi.resetModules();
    const rpcSpy = vi.fn(async () => ({ data: null, error: { message: "boom", code: "42501" } }));
    vi.doMock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcSpy } }));
    vi.doMock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
    const { createElement } = await import("react");
    const { act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { ExemploDialog } = await import("@/components/integracao/ExemploDialog");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExemploDialog, { onFechar: () => {} })));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(document.body.textContent).not.toContain("Montando…");
    expect(document.body.querySelector("pre")).toBeNull();
    // m3 (revisão code review "fix round 1"): a mensagem de erro TEM que aparecer na tela — não basta ausência de
    // "Montando…"/`pre`; sem isso o teste passaria mesmo com a tela em branco (nem erro, nem dado, nem loading).
    expect(document.body.textContent).toContain("Você não tem permissão para esta ação.");
    expect(document.body.querySelector(".text-destructive")).not.toBeNull();
    await act(async () => { root.unmount(); container.remove(); });
  });
});

describe("Manual — endereço (dono 28/set: nunca localhost; domínio novo acompanha sozinho)", () => {
  it("localhost/127.0.0.1 → endereço público; site publicado → o próprio endereço; inválido → público", async () => {
    const { enderecoDoManual, ENDERECO_PUBLICO_API } = await import("@/components/integracao/ManualAba");
    expect(enderecoDoManual("http://localhost:5173")).toBe(ENDERECO_PUBLICO_API);
    expect(enderecoDoManual("http://127.0.0.1:5188")).toBe(ENDERECO_PUBLICO_API);
    expect(enderecoDoManual("https://sistrama.sung-lee.workers.dev")).toBe("https://sistrama.sung-lee.workers.dev");
    expect(enderecoDoManual("https://app.wish360.com.br")).toBe("https://app.wish360.com.br");
    expect(enderecoDoManual("")).toBe(ENDERECO_PUBLICO_API);
  });
});
