import { describe, it, expect, vi } from "vitest";
import { lerParametros } from "@/lib/integracao/api/parametros";
import { tratarRequisicao, type DepsRota } from "@/lib/integracao/api/rota";
import type { ProdutoLer, RespostaLer } from "@/lib/integracao/api/resposta";

const CHAVE = "wish_live_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345";
const T = "11111111-1111-4111-8111-111111111111";
// pai por cor (T4): `variante_key` das 2 cores usadas nos fixtures
const VK1 = "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VK2 = "22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OK: RespostaLer = {
  status: "ok", modo: "normal", acesso_id: "ac1", chave_id: "k1", tenant_id: T, loja: { id: T, nome: "Loja X" },
  colunas: ["Nome", "Foto"], chaves_colunas: ["nome", "foto"], proximo_cursor: null, validade_foto_dias: 7,
  pagina: { limite: 50, maximo: 50 },
  produtos: [
    // pai por cor: m1 = linha do produto + 1 pai (a cor) + 1 filha (cor × tamanho); m2 = produto sem cor×tamanho (zero pais, zero variantes)
    { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
      { tipo: "produto", loja_nome: "Loja X", variante_key: null, tamanho_key: null,
        valores: ["Saia", [`${T}/fotos_modelo/a.jpg`, `outra-loja/fotos_modelo/x.jpg`, `${T}/fotos_modelo/sumiu.jpg`]] },
      { tipo: "pai", loja_nome: "Loja X", variante_key: VK1, tamanho_key: null, valores: ["Saia Preta", []] },
      { tipo: "variante", loja_nome: "Loja X", variante_key: VK1, tamanho_key: "P", valores: ["Saia Preta P", []] }] },
    { modelo_id: "m2", estado: "integravel", assinatura: "s2", integrado_em: null, linhas: [{ tipo: "produto", valores: ["Blusa", []] }] },
  ],
};
function deps(o: Partial<DepsRota> = {}) {
  const d: DepsRota = {
    hashChave: vi.fn(async (c: string) => `h(${c.length})`),
    ler: vi.fn(async () => OK),
    assinarFotos: vi.fn(async (c: string[]) => new Map(c.map((p) => [p, p.endsWith("sumiu.jpg") ? null : `https://s/${p}?t=1`]))),
    confirmar: vi.fn(async () => ({ status: "ok", confirmados: [{ modelo_id: "m1", integrado_em: "2026-09-26T17:35:00.000Z" }] })),
    limpar: vi.fn(async () => {}),
    depois: vi.fn((p: Promise<unknown>) => { void p; }),
    tetoIp: vi.fn(async () => true),
    agora: () => new Date("2026-09-26T20:48:00.000Z"),
    origem: "https://site",
    ...o,
  };
  return { d };
}
// Release A2 (P-224 B+): `loja` é obrigatório — o helper acrescenta `loja=T` (a loja da chave) quando a query não traz `loja`;
// `semLoja: true` manda a requisição SEM o parâmetro (400).
const req = (q = "", auth: string | null = `Bearer ${CHAVE}`, headers: Record<string, string> = {}, o: { semLoja?: boolean } = {}) => {
  const u = new URL(`https://site/api/integracao/v1/produtos${q}`);
  if (!o.semLoja && !u.searchParams.has("loja")) u.searchParams.set("loja", T);
  return new Request(u, { headers: { ...(auth ? { authorization: auth } : {}), "cf-connecting-ip": "203.0.113.5", ...headers } });
};
const corpo = async (r: Response) => JSON.parse(await r.text());
// small helper for a promise that never settles (used to prove non-blocking cleanup)
const pendente = () => new Promise<void>(() => {});

describe("parâmetros", () => {
  it("padrões e validação", () => {
    expect(lerParametros(new URL(`https://s/x?loja=${T}`))).toEqual({ modo: "normal", incluir: false, limite: null, cursor: null, loja: T });
    expect(lerParametros(new URL(`https://s/x?loja=${T}&modo=teste&incluir_integrados=1&limite=100&cursor=eyJkZXBvaXMiOiJ4In0=`))).toEqual(
      { modo: "teste", incluir: true, limite: 100, cursor: "eyJkZXBvaXMiOiJ4In0=", loja: T });
    for (const q of ["modo=xpto", "incluir_integrados=talvez", "limite=0", "limite=abc", "limite=99999", "cursor=%3Cscript%3E"]) {
      expect(lerParametros(new URL(`https://s/x?loja=${T}&${q}`)), q).toBeNull();
    }
  });
  it("I3 (ruling): parâmetro desconhecido ou repetido => null; m5: valor vazio = ausente nos 4", () => {
    for (const q of ["MODO=teste", "mode=teste", "modo=teste&modo=xpto", "limite=1&limite=abc", "_=123", "cursor=x&cursor=y", "incluir_integrados=1&incluir_integrados=1"]) {
      expect(lerParametros(new URL(`https://s/x?loja=${T}&${q}`)), q).toBeNull();
    }
    // m5: empty value = absent, for all 4 known params (não mais 400 pra modo=/incluir_integrados=)
    expect(lerParametros(new URL(`https://s/x?loja=${T}&limite=`))).toEqual({ modo: "normal", incluir: false, limite: null, cursor: null, loja: T });
    expect(lerParametros(new URL(`https://s/x?loja=${T}&cursor=`))).toEqual({ modo: "normal", incluir: false, limite: null, cursor: null, loja: T });
    expect(lerParametros(new URL(`https://s/x?loja=${T}&modo=`))).toEqual({ modo: "normal", incluir: false, limite: null, cursor: null, loja: T });
    expect(lerParametros(new URL(`https://s/x?loja=${T}&incluir_integrados=`))).toEqual({ modo: "normal", incluir: false, limite: null, cursor: null, loja: T });
  });
  it("edge cases adicionais: negativo, 0, não-numérico, acima do máximo", () => {
    for (const q of ["limite=-1", "limite=0", "limite=abc", "limite=99999"]) {
      expect(lerParametros(new URL(`https://s/x?loja=${T}&${q}`)), q).toBeNull();
    }
    // dentro do range de dígitos mas acima do "razoável" ainda é aceito localmente (o banco aplica least());
    // só o formato é validado aqui.
    expect(lerParametros(new URL(`https://s/x?loja=${T}&limite=999`))).toEqual({ modo: "normal", incluir: false, limite: 999, cursor: null, loja: T });
  });
  it("m6 gap: cursor com mais de 200 caracteres => 400", () => {
    const cursorGigante = "a".repeat(201);
    expect(lerParametros(new URL(`https://s/x?loja=${T}&cursor=${cursorGigante}`))).toBeNull();
    // exatamente 200 (limite) ainda é válido
    const cursorNoLimite = "a".repeat(200);
    expect(lerParametros(new URL(`https://s/x?loja=${T}&cursor=${cursorNoLimite}`))).toEqual(
      { modo: "normal", incluir: false, limite: null, cursor: cursorNoLimite, loja: T });
  });
  it("m6 gap: incluir_integrados=true|false são ACEITOS pela regra atual do parser (não é 400)", () => {
    // A regra atual de lerParametros aceita literalmente "0"/"1"/"false"/"true"; só "true" vira incluir=true.
    expect(lerParametros(new URL(`https://s/x?loja=${T}&incluir_integrados=true`))).toEqual(
      { modo: "normal", incluir: true, limite: null, cursor: null, loja: T });
    expect(lerParametros(new URL(`https://s/x?loja=${T}&incluir_integrados=false`))).toEqual(
      { modo: "normal", incluir: false, limite: null, cursor: null, loja: T });
  });
});

describe("rota — códigos HTTP e corpo mínimo ASCII", () => {
  it("sem Authorization: registra a tentativa (hash de vazio) e devolve 401", async () => {
    const { d } = deps({ ler: vi.fn(async () => ({ status: "chave_invalida" }) as RespostaLer) });
    const r = await tratarRequisicao(req("", null), d);
    expect(r.status).toBe(401);
    expect(await corpo(r)).toEqual({ erro: "chave_invalida" });
    expect(d.hashChave).toHaveBeenCalledWith("");
    expect(vi.mocked(d.ler).mock.calls[0][0]).toMatchObject({ ip: "203.0.113.5", modo: "normal" });
  });
  it("status do banco → HTTP (403, 429 + Retry-After), parâmetro inválido = 400 SEM consultar o banco", async () => {
    const a = deps({ ler: vi.fn(async () => ({ status: "loja_inativa" }) as RespostaLer) });
    expect((await tratarRequisicao(req(), a.d)).status).toBe(403);
    const b = deps({ ler: vi.fn(async () => ({ status: "limite_excedido", retry_after: 17 }) as RespostaLer) });
    const rb = await tratarRequisicao(req(), b.d);
    expect(rb.status).toBe(429);
    expect(rb.headers.get("retry-after")).toBe("17");
    expect(await corpo(rb)).toEqual({ erro: "limite_excedido" });
    const c = deps();
    expect((await tratarRequisicao(req("?limite=abc"), c.d)).status).toBe(400);
    expect(c.d.ler).not.toHaveBeenCalled();
    expect(c.d.hashChave).not.toHaveBeenCalled();
  });
  it("teto do Workers (binding) estourado = 429 sem tocar no banco nem no hash", async () => {
    const { d } = deps({ tetoIp: vi.fn(async () => false) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("60");
    expect(d.ler).not.toHaveBeenCalled();
    expect(d.hashChave).not.toHaveBeenCalled();
  });
  it("erro inesperado = 500 com corpo ASCII mínimo; a chave nunca aparece", async () => {
    const { d } = deps({ ler: vi.fn(async () => { throw new Error(`boom ${CHAVE} relation "x" does not exist`); }) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(500);
    const t = await r.text();
    expect(t).toBe('{"erro":"erro_interno"}');
    expect(t).not.toContain(CHAVE);
  });
  it("ip_bloqueado (banco) => 429 + Retry-After", async () => {
    const { d } = deps({ ler: vi.fn(async () => ({ status: "ip_bloqueado", retry_after: 42 }) as RespostaLer) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("42");
    expect(await corpo(r)).toEqual({ erro: "ip_bloqueado" });
  });
  it("ler devolve status desconhecido (nem no mapa) => 500 erro_interno", async () => {
    const { d } = deps({ ler: vi.fn(async () => ({ status: "algo_novo_do_banco" }) as unknown as RespostaLer) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(500);
    expect(await corpo(r)).toEqual({ erro: "erro_interno" });
  });
  it("m8: status com nome de propriedade do protótipo (constructor/toString/__proto__) => 500, não cai na cadeia do protótipo", async () => {
    for (const s of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      const { d } = deps({ ler: vi.fn(async () => ({ status: s }) as unknown as RespostaLer) });
      const r = await tratarRequisicao(req(), d);
      expect(r.status, s).toBe(500);
      expect(await corpo(r), s).toEqual({ erro: "erro_interno" });
    }
  });
  it("m4 (ruling): ip = cf-connecting-ip trim/slice(64) || 'desconhecido'; X-Forwarded-For nunca é usado", async () => {
    const { d } = deps();
    await tratarRequisicao(new Request(`https://site/api/integracao/v1/produtos?loja=${T}`, {
      headers: { authorization: `Bearer ${CHAVE}`, "cf-connecting-ip": "  203.0.113.9  ", "x-forwarded-for": "9.9.9.9" },
    }), d);
    expect(vi.mocked(d.tetoIp).mock.calls[0][0]).toBe("203.0.113.9");
    expect(vi.mocked(d.ler).mock.calls[0][0]).toMatchObject({ ip: "203.0.113.9" });

    const { d: d2 } = deps();
    await tratarRequisicao(new Request(`https://site/api/integracao/v1/produtos?loja=${T}`, {
      headers: { authorization: `Bearer ${CHAVE}`, "x-forwarded-for": "9.9.9.9" },
    }), d2);
    expect(vi.mocked(d2.tetoIp).mock.calls[0][0]).toBe("desconhecido");

    const { d: d3 } = deps();
    await tratarRequisicao(new Request(`https://site/api/integracao/v1/produtos?loja=${T}`, {
      headers: { authorization: `Bearer ${CHAVE}`, "cf-connecting-ip": "" },
    }), d3);
    expect(vi.mocked(d3.tetoIp).mock.calls[0][0]).toBe("desconhecido");
  });
  it("m9 (ruling): resposta do banco com modo diferente do pedido => 500, nunca chama confirmar", async () => {
    const { d } = deps({ ler: vi.fn(async () => ({ ...OK, modo: "teste" }) as RespostaLer) });
    const r = await tratarRequisicao(req("?modo=normal"), d);
    expect(r.status).toBe(500);
    expect(await corpo(r)).toEqual({ erro: "erro_interno" });
    expect(d.confirmar).not.toHaveBeenCalled();
  });
  it("N4: direção perigosa do m9 -- pediu modo=teste, banco responde normal => 500, confirmar NUNCA chamado, sem linhas", async () => {
    const { d } = deps({ ler: vi.fn(async () => ({ ...OK, modo: "normal" }) as RespostaLer) });
    const r = await tratarRequisicao(req("?modo=teste"), d);
    expect(r.status).toBe(500);
    const j = await corpo(r);
    expect(j).toEqual({ erro: "erro_interno" });
    expect(j.produtos).toBeUndefined();
    expect(d.confirmar).not.toHaveBeenCalled();
  });
  it("m10/M9: headers de segurança sempre presentes; WWW-Authenticate só no 401", async () => {
    const { d } = deps();
    const ok = await tratarRequisicao(req(), d);
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    const { d: d401 } = deps({ ler: vi.fn(async () => ({ status: "chave_invalida" }) as RespostaLer) });
    const r401 = await tratarRequisicao(req(), d401);
    expect(r401.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r401.headers.get("www-authenticate")).toBe("Bearer");
    const { d: d500 } = deps({ ler: vi.fn(async () => { throw new Error("boom"); }) });
    const r500 = await tratarRequisicao(req(), d500);
    expect(r500.headers.get("x-content-type-options")).toBe("nosniff");
  });
});

describe("rota — I1/m1: guarda de caminho de foto (fail closed, sem travessia)", () => {
  it("tenant_id ausente/inválido => todas as fotos descartadas, nada assinado", async () => {
    const semTenant: RespostaLer = { ...OK, tenant_id: undefined };
    const { d } = deps({ ler: vi.fn(async () => semTenant) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    expect(d.assinarFotos).not.toHaveBeenCalled();
    const j = await corpo(r);
    expect(j.produtos[0].foto).toEqual([null, null, null]);
    expect(vi.mocked(d.confirmar).mock.calls[0][2]).toMatchObject({ fotos_descartadas: 3 });
  });
  it("N3: tenant_id ausente/inválido -- caminho LITERAL que o código antigo (startsWith cru) TERIA assinado", async () => {
    // N3: fixture discriminante -- com tenant_id ausente, o prefixo antigo virava "undefined/" (via template
    // string) e "undefined/x.jpg".startsWith("undefined/") é true; com tenant_id="nao-uuid" (formato inválido,
    // não-uuid), "nao-uuid/x.jpg".startsWith("nao-uuid/") também é true. Os dois caminhos abaixo são literais
    // que o código ANTIGO assinava; o novo (fail-closed por uuid) tem que descartar os dois.
    const semTenant: RespostaLer = { ...OK, tenant_id: undefined, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", ["undefined/x.jpg"]] }] },
    ] };
    const { d: d1 } = deps({ ler: vi.fn(async () => semTenant) });
    const r1 = await tratarRequisicao(req(), d1);
    expect(r1.status).toBe(200);
    expect(d1.assinarFotos).not.toHaveBeenCalled();
    expect(vi.mocked(d1.assinarFotos).mock.calls).toEqual([]);

    const tenantInvalido: RespostaLer = { ...OK, tenant_id: "nao-uuid", produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", ["nao-uuid/x.jpg"]] }] },
    ] };
    const { d: d2 } = deps({ ler: vi.fn(async () => tenantInvalido) });
    const r2 = await tratarRequisicao(req(), d2);
    expect(r2.status).toBe(200);
    expect(d2.assinarFotos).not.toHaveBeenCalled();
    expect(vi.mocked(d2.assinarFotos).mock.calls).toEqual([]);
  });
  it("travessia (../), barra dupla e barra invertida são rejeitadas mesmo com o prefixo certo", async () => {
    const comTravessia: RespostaLer = { ...OK, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", [
          `${T}/../outra-loja/fotos_modelo/x.jpg`,
          `${T}//fotos_modelo/a.jpg`,
          `${T}/a\\..\\b.jpg`,
          `${T}/fotos_modelo/ok.jpg`,
        ]] }] },
    ] };
    const { d } = deps({ ler: vi.fn(async () => comTravessia) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    // só o caminho canônico (sem .. , sem //, sem \) é assinado
    expect(vi.mocked(d.assinarFotos).mock.calls[0][0]).toEqual([`${T}/fotos_modelo/ok.jpg`]);
    const j = await corpo(r);
    expect(j.produtos[0].foto).toEqual([null, null, null, `https://s/${T}/fotos_modelo/ok.jpg?t=1`]);
    expect(vi.mocked(d.confirmar).mock.calls[0][2]).toMatchObject({ fotos_descartadas: 3 });
  });
  it("N6: caractere DEL (\\u007f) no caminho também é rejeitado", async () => {
    const comDel: RespostaLer = { ...OK, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", [
          `${T}/fotos_modelo/a\u007fb.jpg`,
          `${T}/fotos_modelo/ok.jpg`,
        ]] }] },
    ] };
    const { d } = deps({ ler: vi.fn(async () => comDel) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    expect(vi.mocked(d.assinarFotos).mock.calls[0][0]).toEqual([`${T}/fotos_modelo/ok.jpg`]);
    expect(vi.mocked(d.confirmar).mock.calls[0][2]).toMatchObject({ fotos_descartadas: 1 });
  });
});

describe("rota — I2/M3: limpeza isolada da resposta", () => {
  it("limpar lança de forma síncrona: a resposta ainda é 200 com as linhas", async () => {
    const { d } = deps({ limpar: vi.fn(() => { throw new Error("boom sync"); }) as any });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    const j = await corpo(r);
    expect(j.produtos.length).toBeGreaterThan(0);
  });
  it("N2: limpar rejeita (função PLAIN, não vi.fn) -- 200 E nenhum unhandledRejection escapa", async () => {
    // vi.fn() por si só já anexa um .then/.catch interno para rastrear settledResults, o que faz a promise
    // rejeitada parecer "tratada" mesmo sem nenhuma proteção no código sob teste (falso positivo). Uma função
    // PLAIN não tem esse efeito colateral -- só ela prova de verdade que o handler intercepta a rejeição.
    let capturada: unknown = null;
    const onUnhandled = (reason: unknown) => { capturada = reason; };
    process.on("unhandledRejection", onUnhandled);
    try {
      const limparPlano = () => Promise.reject(new Error("boom async plain"));
      const { d } = deps({ limpar: limparPlano });
      const r = await tratarRequisicao(req(), d);
      expect(r.status).toBe(200);
      // dá tempo para qualquer unhandledRejection pendente disparar: um microtask (a própria rejeição)
      // seguido de uma volta de macrotask (é quando o Node/V8 relata unhandledRejection).
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(capturada).toBeNull();
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
  it("limpar nunca resolve: o handler ainda retorna (não trava esperando)", async () => {
    const { d } = deps({ limpar: vi.fn(() => pendente()) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
  });
  it("depois lança de forma síncrona: ainda 200 com linhas", async () => {
    const { d } = deps({ depois: vi.fn(() => { throw new Error("boom depois"); }) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    const j = await corpo(r);
    expect(j.produtos.length).toBeGreaterThan(0);
  });
  it("prova de não-bloqueio: limpar NUNCA é aguardado pela resposta (mesmo pendente para sempre)", async () => {
    let chamou = false;
    const { d } = deps({ limpar: vi.fn(() => { chamou = true; return pendente(); }) });
    const antes = Date.now();
    const r = await tratarRequisicao(req(), d);
    const depois = Date.now();
    expect(r.status).toBe(200);
    expect(chamou).toBe(true);
    expect(depois - antes).toBeLessThan(1000); // se estivesse esperando `limpar`, isto nunca resolveria
  });
});

describe("rota — m2 (ruling): confirmar com status diferente de ok/chave_invalida/loja_inativa", () => {
  it("confirmar devolve loja_inativa => 403", async () => {
    const { d } = deps({ confirmar: vi.fn(async () => ({ status: "loja_inativa", confirmados: [] })) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(403);
  });
  it("confirmar devolve parametro_invalido (inconsistência de protocolo interna) => 500, NÃO 400", async () => {
    const { d } = deps({ confirmar: vi.fn(async () => ({ status: "parametro_invalido", confirmados: [] })) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(500);
    expect(await corpo(r)).toEqual({ erro: "erro_interno" });
  });
  it("confirmar devolve outro status desconhecido => 500", async () => {
    const { d } = deps({ confirmar: vi.fn(async () => ({ status: "limite_excedido", confirmados: [] })) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(500);
  });
});

describe("rota — M3: formato de linhas/valores fora do contrato falha fechado", () => {
  it("produtos[].linhas não é array => 500 erro_interno (não itera silenciosamente uma string)", async () => {
    const linhasString: RespostaLer = { ...OK, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: "nao-e-array" as any },
    ] };
    const { d } = deps({ ler: vi.fn(async () => linhasString) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(500);
    expect(await corpo(r)).toEqual({ erro: "erro_interno" });
    expect(d.confirmar).not.toHaveBeenCalled();
  });
  it("linhas[].valores não é array => 500 erro_interno", async () => {
    const valoresString: RespostaLer = { ...OK, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: "nao-e-array" as any }] },
    ] };
    const { d } = deps({ ler: vi.fn(async () => valoresString) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(500);
    expect(await corpo(r)).toEqual({ erro: "erro_interno" });
    expect(d.confirmar).not.toHaveBeenCalled();
  });
  it("produtos não é array => 500 erro_interno", async () => {
    const produtosString: RespostaLer = { ...OK, produtos: "nao-e-array" as any };
    const { d } = deps({ ler: vi.fn(async () => produtosString) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(500);
    expect(await corpo(r)).toEqual({ erro: "erro_interno" });
  });
});

describe("rota — m3: Retry-After sempre sano em 429", () => {
  it("retry_after não numérico do banco => cai para 60, nunca NaN", async () => {
    const { d } = deps({ ler: vi.fn(async () => ({ status: "limite_excedido", retry_after: Number.NaN }) as RespostaLer) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("60");
  });
  it("429 sem retry_after nenhum ainda carrega o header (fallback 60)", async () => {
    const { d } = deps({ ler: vi.fn(async () => ({ status: "ip_bloqueado" }) as RespostaLer) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("60");
  });
  it("retry_after fora da faixa (0, negativo, gigante) é clampado entre 1 e 3600", async () => {
    const { d: d0 } = deps({ ler: vi.fn(async () => ({ status: "limite_excedido", retry_after: 0 }) as RespostaLer) });
    expect((await tratarRequisicao(req(), d0)).headers.get("retry-after")).toBe("1");
    const { d: dneg } = deps({ ler: vi.fn(async () => ({ status: "limite_excedido", retry_after: -5 }) as RespostaLer) });
    expect((await tratarRequisicao(req(), dneg)).headers.get("retry-after")).toBe("1");
    const { d: dgig } = deps({ ler: vi.fn(async () => ({ status: "limite_excedido", retry_after: 999999 }) as RespostaLer) });
    expect((await tratarRequisicao(req(), dgig)).headers.get("retry-after")).toBe("3600");
  });
});

describe("Release A2 (P-224 B+): loja obrigatória", () => {
  it("parâmetro: ausente, vazio, fora do formato uuid ou repetido => null; maiúsculas viram minúsculas", () => {
    for (const q of ["", "loja=", "loja=abc", `loja=${T.replace(/-/g, "")}`, `loja=${T}x`, `loja=${T}&loja=${T}`, `LOJA=${T}`,
      "loja=11111111-1111-4111-8111-11111111111g", `modo=teste`]) {
      expect(lerParametros(new URL(`https://s/x?${q}`)), q).toBeNull();
    }
    expect(lerParametros(new URL(`https://s/x?loja=${T.toUpperCase()}`))?.loja).toBe(T);
  });
  it("sem loja (normal OU teste) => 400 parametro_invalido SEM tocar no banco nem no hash", async () => {
    for (const q of ["", "?modo=teste", "?loja=", "?loja=nao-e-uuid"]) {
      const { d } = deps();
      const r = await tratarRequisicao(req(q, `Bearer ${CHAVE}`, {}, { semLoja: true }), d);
      expect(r.status, q).toBe(400);
      expect(await corpo(r), q).toEqual({ erro: "parametro_invalido" });
      expect(d.ler, q).not.toHaveBeenCalled();
      expect(d.hashChave, q).not.toHaveBeenCalled();
      expect(d.confirmar, q).not.toHaveBeenCalled();
    }
  });
  it("a loja pedida vai ao banco (ler) junto do hash", async () => {
    const { d } = deps();
    await tratarRequisicao(req(`?loja=${T.toUpperCase()}`), d);
    expect(vi.mocked(d.ler).mock.calls[0][0]).toMatchObject({ loja: T, hash: `h(${CHAVE.length})`, modo: "normal" });
  });
  it("banco diz loja_nao_autorizada => 403, corpo exato, NADA assinado nem confirmado (normal e teste); limpeza agendada", async () => {
    for (const q of ["", "?modo=teste"]) {
      const { d } = deps({ ler: vi.fn(async () => ({ status: "loja_nao_autorizada", tenant_id: T }) as RespostaLer) });
      const r = await tratarRequisicao(req(q), d);
      expect(r.status, q).toBe(403);
      expect(await r.text(), q).toBe('{"erro":"loja_nao_autorizada"}');
      expect(r.headers.get("www-authenticate"), q).toBeNull();
      expect(d.assinarFotos, q).not.toHaveBeenCalled();
      expect(d.confirmar, q).not.toHaveBeenCalled();
      expect(d.depois, q).toHaveBeenCalledTimes(1);
    }
  });
  it("produto sem variantes => variantes: []; chave fora do retrato do produto => null (união da página)", async () => {
    const r2: RespostaLer = { ...OK, chaves_colunas: ["nome", "ncm", "foto"], colunas: ["Nome", "NCM", "Foto"], produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", null, null] }] },
    ] };
    const { d } = deps({ ler: vi.fn(async () => r2) });
    const j = await corpo(await tratarRequisicao(req(), d));
    expect(j.produtos).toEqual([{ produto_id: "m1", cor_chave: null, loja_id: T, loja_nome: "Loja X", integrado_em: "2026-09-26T17:35:00.000Z",
      nome: "Saia", ncm: null, foto: null, variantes: [] }]);
  });
  it("contrato estrito do aninhamento: sem linha 'produto', 2 linhas 'produto' ou tipo desconhecido => 500 sem confirmar", async () => {
    const casos: ProdutoLer["linhas"][] = [
      [{ tipo: "variante", valores: ["Saia P", []] }],
      [{ tipo: "produto", valores: ["Saia", []] }, { tipo: "produto", valores: ["Saia 2", []] }],
      [{ tipo: "produto", valores: ["Saia", []] }, { tipo: "sublinha" as any, valores: ["Saia P", []] }],
      [],
    ];
    for (const linhas of casos) {
      const { d } = deps({ ler: vi.fn(async () => ({ ...OK, produtos: [
        { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas }] }) as RespostaLer) });
      const r = await tratarRequisicao(req(), d);
      expect(r.status, JSON.stringify(linhas)).toBe(500);
      expect(await corpo(r)).toEqual({ erro: "erro_interno" });
      expect(d.confirmar).not.toHaveBeenCalled();
    }
  });
  it("chaves reservadas/fora do formato/repetidas em chaves_colunas => 500 (nunca sobrescreve a identificação)", async () => {
    // tecav: `aviamentos` é reservado (campo próprio do produto, array aninhado) — como chave_coluna cai no mesmo 500. ATENÇÃO (A1): a
    // posição ÚNICA de `aviamentos` NÃO é mais 500 — é o formato REAL do banco e o site a traduz antes de validar (describe "A1" abaixo);
    // só a REPETIDA (`["nome","aviamentos","aviamentos"]`) sobra reservada e cai aqui. Pai por cor: `cor_chave` também é reservada.
    for (const chaves of [["produto_id", "foto"], ["cor_chave", "foto"], ["nome", "cor_chave"], ["nome", "variantes"], ["nome", "aviamentos", "aviamentos"],
      ["__proto__", "foto"], ["constructor", "foto"], ["Nome", "foto"], ["nome", "nome"], ["nome-x", "foto"], [1 as any, "foto"]]) {
      const { d } = deps({ ler: vi.fn(async () => ({ ...OK, chaves_colunas: chaves }) as RespostaLer) });
      const r = await tratarRequisicao(req(), d);
      expect(r.status, JSON.stringify(chaves)).toBe(500);
      expect(d.confirmar).not.toHaveBeenCalled();
    }
  });
  // tecav: fluxo completo — a linha do PRODUTO traz `aviamentos` (jsonb do banco) e `subcategoria_tecido` (posicional).
  it("tecav: produto com subcategoria_tecido (posicional) + aviamentos (array) sai correto; variante herda a sub e NÃO tem aviamentos", async () => {
    const bom = [{ categoria: "Linha", subcategoria: "Costura" }, { categoria: "Botão", subcategoria: null }];
    const comTecav: RespostaLer = { ...OK, chaves_colunas: ["nome", "subcategoria_tecido"], colunas: ["Nome", "Subcat"], produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", "Malha Fina"], aviamentos: bom },
        { tipo: "pai", loja_nome: "Loja X", variante_key: VK1, tamanho_key: null, valores: ["Saia Preta", "Malha Fina"] },
        { tipo: "variante", loja_nome: "Loja X", variante_key: VK1, tamanho_key: "P", valores: ["Saia Preta P", "Malha Fina"] }] },
    ] };
    const { d } = deps({ ler: vi.fn(async () => comTecav) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    const j = await corpo(r);
    const p = j.produtos[0]; // o PAI da cor: leva os aviamentos do produto
    expect(p.subcategoria_tecido).toBe("Malha Fina");
    expect(p.aviamentos).toEqual(bom);
    expect(Object.keys(p)).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "subcategoria_tecido", "aviamentos", "variantes"]);
    expect(p.variantes[0].subcategoria_tecido).toBe("Malha Fina"); // posicional herdada
    expect("aviamentos" in p.variantes[0]).toBe(false); // sublinha nunca tem aviamentos
  });
  it("tecav: aviamentos NÃO marcado (linha do produto sem a coluna) => objeto-produto sem a chave aviamentos", async () => {
    const semAvi: RespostaLer = { ...OK, chaves_colunas: ["nome"], colunas: ["Nome"], produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia"] }] }, // aviamentos ausente
    ] };
    const { d } = deps({ ler: vi.fn(async () => semAvi) });
    const j = await corpo(await tratarRequisicao(req(), d));
    expect("aviamentos" in j.produtos[0]).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Integração PAI POR COR (T4): 1 objeto por cor + cor_chave + pagina.produtos; validarFormato FALHA FECHADO (500, confirmar NUNCA
// chamado) para pai repetido, variante sem pai e pai/variante sem variante_key — nunca um "pai = produto" com filhas penduradas.
// Cada caso NEGATIVO leva um CONTROLE positivo (a mesma estrutura sem o defeito dá 200): o 500 é pelo defeito, não pelo formato novo.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
type LinhaT = ProdutoLer["linhas"][number];
const linProd = (valores: unknown[], extra: Partial<LinhaT> = {}): LinhaT => ({ tipo: "produto", loja_nome: "Loja X", variante_key: null, tamanho_key: null, valores, ...extra });
const linPai = (vk: unknown, valores: unknown[]): LinhaT => ({ tipo: "pai", loja_nome: "Loja X", variante_key: vk as string, tamanho_key: null, valores });
const linFilha = (vk: unknown, tk: string | null, valores: unknown[]): LinhaT => ({ tipo: "variante", loja_nome: "Loja X", variante_key: vk as string, tamanho_key: tk, valores });
const lerLinhas = (linhas: LinhaT[], extra: Partial<RespostaLer> = {}): RespostaLer => ({ ...OK, chaves_colunas: ["nome", "foto"], colunas: ["Nome", "Foto"],
  produtos: [{ modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas }], ...extra });
const FOTO_A = `${T}/fotos_modelo/a.jpg`;
const BOM_OK = (): LinhaT[] => [linProd(["Saia", [FOTO_A]]), linPai(VK1, ["Saia Preta", []]), linFilha(VK1, "P", ["Saia Preta P", []])];
async function rodar(r: RespostaLer, q = "") {
  const { d } = deps({ ler: vi.fn(async () => r) });
  const res = await tratarRequisicao(req(q), d);
  return { d, res };
}

describe("pai por cor (T4): validarFormato fail-closed + formato da resposta", () => {
  it("CONTROLE: produto + 1 pai + 1 filha, tudo coerente => 200 (o formato novo em si é aceito)", async () => {
    const { d, res } = await rodar(lerLinhas(BOM_OK()));
    expect(res.status).toBe(200);
    expect(d.confirmar).toHaveBeenCalledTimes(1);
  });
  it("pai repetido → 500 erro_interno, confirmar NUNCA chamado", async () => {
    const ok = await rodar(lerLinhas([...BOM_OK(), linPai(VK2, ["Saia Azul", []]), linFilha(VK2, "P", ["Saia Azul P", []])]));
    expect(ok.res.status, "controle: 2 cores diferentes").toBe(200);
    const { d, res } = await rodar(lerLinhas([...BOM_OK(), linPai(VK1, ["Saia Preta de novo", []])]));
    expect(res.status).toBe(500);
    expect(await corpo(res)).toEqual({ erro: "erro_interno" });
    expect(d.confirmar).not.toHaveBeenCalled();
    expect(d.assinarFotos).not.toHaveBeenCalled();
  });
  it("variante sem pai (legado com variantes) → 500, confirmar NUNCA chamado", async () => {
    // (a) legado: produto + variantes e NENHUM pai; (b) variante de uma cor cujo pai não existe; (c) variante com a chave de outro pai
    const casos: LinhaT[][] = [
      [linProd(["Saia", [FOTO_A]]), linFilha(VK1, "P", ["Saia P", []])],
      [linProd(["Saia", [FOTO_A]]), linFilha(null, "P", ["Saia P", []])],
      [...BOM_OK(), linFilha(VK2, "M", ["Saia Azul M", []])],
    ];
    for (const linhas of casos) {
      const { d, res } = await rodar(lerLinhas(linhas));
      expect(res.status, JSON.stringify(linhas)).toBe(500);
      expect(d.confirmar).not.toHaveBeenCalled();
    }
  });
  it("pai/variante sem variante_key (ausente, null, vazia ou não-texto) → 500, confirmar NUNCA chamado", async () => {
    expect((await rodar(lerLinhas(BOM_OK()))).res.status, "controle: com variante_key válida").toBe(200);
    for (const vk of [undefined, null, "", 0, 123, {}, []]) {
      for (const linhas of [
        [linProd(["Saia", []]), linPai(vk, ["Saia Preta", []])],
        [...BOM_OK(), linFilha(vk, "M", ["Saia Preta M", []])],
      ]) {
        const { d, res } = await rodar(lerLinhas(linhas));
        expect(res.status, `${JSON.stringify(vk)} ${linhas.map((l) => l.tipo)}`).toBe(500);
        expect(d.confirmar).not.toHaveBeenCalled();
      }
    }
  });
  it("chaves_colunas com cor_chave → 500 (chave reservada: nunca sobrescreve a identificação)", async () => {
    const ok = await rodar(lerLinhas(BOM_OK(), { chaves_colunas: ["nome", "foto"] }));
    expect(ok.res.status, "controle").toBe(200);
    const { d, res } = await rodar(lerLinhas(BOM_OK().map((l) => ({ ...l, valores: ["x", ...l.valores] })), { chaves_colunas: ["cor_chave", "nome", "foto"] }));
    expect(res.status).toBe(500);
    expect(d.confirmar).not.toHaveBeenCalled();
  });
  it("produto com zero variantes e zero pais → 200 com 1 objeto cor_chave null", async () => {
    const { d, res } = await rodar(lerLinhas([linProd(["Saia", [FOTO_A]])]));
    expect(res.status).toBe(200);
    expect(d.confirmar).toHaveBeenCalledTimes(1);
    const j = await corpo(res);
    expect(j.produtos).toEqual([{ produto_id: "m1", cor_chave: null, loja_id: T, loja_nome: "Loja X", integrado_em: "2026-09-26T17:35:00.000Z",
      nome: "Saia", foto: [`https://s/${FOTO_A}?t=1`], variantes: [] }]);
    expect(j.pagina).toEqual({ limite: 50, maximo: 50, produtos: 1 });
  });
  it("Acessórios: pai + 1 filha tamanho UN → 200 (1 objeto com cor_chave, a filha com tamanho UN)", async () => {
    const r = lerLinhas([linProd(["Cinto", null, [FOTO_A]]), linPai(VK1, ["Cinto Preto", null, []]), linFilha(VK1, "UN", ["Cinto Preto UN", "UN", []])],
      { chaves_colunas: ["nome", "tamanho", "foto"], colunas: ["Nome", "Tamanho", "Foto"] });
    const { res } = await rodar(r);
    expect(res.status).toBe(200);
    const j = await corpo(res);
    expect(j.produtos).toHaveLength(1);
    expect(j.produtos[0]).toMatchObject({ cor_chave: VK1, nome: "Cinto Preto", tamanho: null, foto: [`https://s/${FOTO_A}?t=1`] });
    expect(j.produtos[0].variantes).toEqual([{ produto_id: "m1", cor_chave: VK1, loja_id: T, loja_nome: "Loja X", integrado_em: "2026-09-26T17:35:00.000Z",
      nome: "Cinto Preto UN", tamanho: "UN", foto: [] }]);
  });
  it("2 pais: fotos assinadas UMA vez (a foto é do produto), os 2 pais levam os mesmos links; pagina.produtos = 1 modelo, produtos[] = 2 objetos", async () => {
    const r = lerLinhas([linProd(["Saia", [FOTO_A]]), linPai(VK1, ["Saia Preta", []]), linFilha(VK1, "P", ["Saia Preta P", []]),
      linPai(VK2, ["Saia Azul", []]), linFilha(VK2, "P", ["Saia Azul P", []]), linFilha(VK2, "M", ["Saia Azul M", []])]);
    const { d, res } = await rodar(r);
    expect(res.status).toBe(200);
    expect(vi.mocked(d.assinarFotos).mock.calls).toEqual([[[FOTO_A], 7 * 86400]]);
    const j = await corpo(res);
    expect(j.pagina).toEqual({ limite: 50, maximo: 50, produtos: 1 });
    expect(j.produtos.map((p: any) => [p.produto_id, p.cor_chave, p.foto, p.variantes.map((v: any) => v.nome)])).toEqual([
      ["m1", VK1, [`https://s/${FOTO_A}?t=1`], ["Saia Preta P"]],
      ["m1", VK2, [`https://s/${FOTO_A}?t=1`], ["Saia Azul P", "Saia Azul M"]]]);
    expect(Object.keys(j.produtos[0])).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "foto", "variantes"]);
    expect(vi.mocked(d.confirmar).mock.calls[0][2].produtos).toEqual([{ modelo_id: "m1", assinatura: "s1" }]); // confirmar é por MODELO
  });
  it("pagina.produtos conta só os modelos CONFIRMADOS (m2 não confirmado sai do corpo e não conta)", async () => {
    const r: RespostaLer = { ...OK, chaves_colunas: ["nome", "foto"], colunas: ["Nome", "Foto"], produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: BOM_OK() },
      { modelo_id: "m2", estado: "integravel", assinatura: "s2", integrado_em: null, linhas: [linProd(["Blusa", []])] }] };
    const j = await corpo((await rodar(r)).res); // o `confirmar` padrão só confirma m1
    expect(j.produtos.map((p: any) => p.produto_id)).toEqual(["m1"]);
    expect(j.pagina.produtos).toBe(1);
  });
  it("modo teste: a linha produto vem SEM variante_key/tamanho_key (undefined) e o item sai com cor_chave: null EXPLÍCITO no JSON", async () => {
    const semChaves: LinhaT = { tipo: "produto", valores: ["Produto Exemplo 1", ["exemplo"]] };
    const { d, res } = await rodar(lerLinhas([semChaves], { modo: "teste" }), "?modo=teste");
    expect(res.status).toBe(200);
    expect(d.confirmar).not.toHaveBeenCalled();
    expect(await res.text()).toContain('"cor_chave":null');
  });
  it("cor_chave presente com null no JSON nos 2 casos do produto sem cor: variante_key AUSENTE (modo teste) e variante_key null (modo normal) — o JSON.stringify não a descarta", async () => {
    const casos: [string, "normal" | "teste", Partial<LinhaT>][] = [
      ["ausente (modo teste, linha produto do _integracao_exemplo)", "teste", {}],
      ["null (modo normal)", "normal", { variante_key: null, tamanho_key: null }],
    ];
    for (const [nome, modo, chaves] of casos) {
      const { res } = await rodar(lerLinhas([{ tipo: "produto", loja_nome: "Loja X", valores: ["Produto 1", [FOTO_A]], ...chaves }], { modo }), modo === "teste" ? "?modo=teste" : "");
      expect(res.status, nome).toBe(200);
      const texto = await res.text(); // o corpo EXATO que vai ao ERP
      expect(texto, nome).toContain('"cor_chave":null');
      const j = JSON.parse(texto);
      expect(Object.hasOwn(j.produtos[0], "cor_chave"), nome).toBe(true);
      expect(j.produtos[0].cor_chave, nome).toBeNull();
      expect(Object.keys(j.produtos[0]).slice(0, 5), nome).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em"]);
    }
  });
  it("modo teste com pai + filhas (o _integracao_exemplo da T2): 200, 1 objeto por cor", async () => {
    const r = lerLinhas([{ tipo: "produto", valores: ["Produto Exemplo 1", ["exemplo"]] }, { tipo: "pai", variante_key: VK1, tamanho_key: null, valores: ["Produto Exemplo 1 Cor Exemplo", []] },
      { tipo: "variante", variante_key: VK1, tamanho_key: "P", valores: ["Produto Exemplo 1 Cor Exemplo P", []] }], { modo: "teste" });
    const { res } = await rodar(r, "?modo=teste");
    expect(res.status).toBe(200);
    const j = await corpo(res);
    expect(j.produtos.map((p: any) => [p.cor_chave, p.foto, p.variantes.length])).toEqual([[VK1, ["https://site/integracao/exemplo-produto.svg"], 1]]);
  });
});

// A1 (bug do 53º, ruling do coordenador): o banco manda `aviamentos` como a ÚLTIMA posição de `valores` e dentro de `chaves_colunas`
// (formato fixado em `integracao-12` «formato REAL de aviamentos»), MAS a rota tratava a chave como reservada => 500 sempre que a loja
// marca `aviamentos`. O site traduz ANTES do validarFormato: a posição sai de chaves_colunas/valores e vira `linha.aviamentos`.
describe("A1 — `aviamentos` no formato REAL do banco (posicional) não derruba a API", () => {
  const AVI = [{ categoria: "Botão", subcategoria: "Metal" }, { categoria: "Linha", subcategoria: null }];
  // posição de `aviamentos`: produto = array jsonb; pai/filha = `[]` (coalesce da coluna)
  const real = (avi: unknown = AVI, modo: "normal" | "teste" = "normal"): RespostaLer => lerLinhas([
    { ...linProd(["Saia", [FOTO_A], avi]) }, linPai(VK1, ["Saia Preta", [], []]), linFilha(VK1, "P", ["Saia Preta P", [], []]),
    linPai(VK2, ["Saia Azul", [], []]), linFilha(VK2, "P", ["Saia Azul P", [], []])],
  { chaves_colunas: ["nome", "foto", "aviamentos"], colunas: ["Nome", "Foto", "Aviamentos"], modo });
  it("normal: 200; cada pai leva os aviamentos do produto, as filhas NUNCA; a chave não vira posicional; foto continua certa", async () => {
    const { d, res } = await rodar(real());
    expect(res.status).toBe(200);
    expect(d.confirmar).toHaveBeenCalledTimes(1);
    const j = await corpo(res);
    expect(j.produtos).toHaveLength(2);
    for (const p of j.produtos) {
      expect(p.aviamentos).toEqual(AVI);
      expect(Object.keys(p)).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "foto", "aviamentos", "variantes"]);
      expect(p.foto).toEqual([`https://s/${FOTO_A}?t=1`]);
      for (const v of p.variantes) expect("aviamentos" in v).toBe(false);
    }
  });
  it("aviamentos marcado mas sem aviamento no BOM => [] ; não marcado no produto (null na posição) => o pai não tem a chave", async () => {
    const vazio = await corpo((await rodar(real([]))).res);
    for (const p of vazio.produtos) expect(p.aviamentos).toEqual([]);
    const nulo = await corpo((await rodar(real(null))).res);
    for (const p of nulo.produtos) expect("aviamentos" in p).toBe(false);
  });
  it("`aviamentos` ANTES da foto em chaves_colunas: o índice da foto é recalculado (assina o caminho certo, não o array de aviamentos)", async () => {
    const r = lerLinhas([linProd(["Saia", AVI, [FOTO_A]]), linPai(VK1, ["Saia Preta", [], []]), linFilha(VK1, "P", ["Saia Preta P", [], []])],
      { chaves_colunas: ["nome", "aviamentos", "foto"], colunas: ["Nome", "Aviamentos", "Foto"] });
    const { d, res } = await rodar(r);
    expect(res.status).toBe(200);
    expect(vi.mocked(d.assinarFotos).mock.calls).toEqual([[[FOTO_A], 7 * 86400]]);
    const j = await corpo(res);
    expect(j.produtos[0]).toMatchObject({ foto: [`https://s/${FOTO_A}?t=1`], aviamentos: AVI });
  });
  it("modo teste (o _integracao_exemplo também manda a chave posicional): 200 com aviamentos; nunca confirma", async () => {
    const { d, res } = await rodar(real(AVI, "teste"), "?modo=teste");
    expect(res.status).toBe(200);
    expect(d.confirmar).not.toHaveBeenCalled();
    const j = await corpo(res);
    for (const p of j.produtos) expect(p.aviamentos).toEqual(AVI);
  });
  it("não muta a resposta do banco (o mesmo objeto pode ser reusado) e a chave REPETIDA continua sendo 500", async () => {
    const r = real();
    const antes = JSON.stringify(r);
    expect((await rodar(r)).res.status, "controle: a chave única é aceita").toBe(200);
    expect(JSON.stringify(r)).toBe(antes);
    const dupla = lerLinhas(real().produtos![0].linhas.map((l) => ({ ...l, valores: [...l.valores, []] })), { chaves_colunas: ["nome", "foto", "aviamentos", "aviamentos"] });
    const { d, res } = await rodar(dupla);
    expect(res.status).toBe(500);
    expect(d.confirmar).not.toHaveBeenCalled();
  });
});

describe("rota — 2 fases (R7): ler → fotos → confirmar → só os confirmados", () => {
  it("normal: foto de outra loja descartada, inexistente = null, contagens vão ao confirmar; só m1 sai", async () => {
    const { d } = deps();
    const r = await tratarRequisicao(req("?limite=50"), d);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(vi.mocked(d.assinarFotos).mock.calls[0]).toEqual([[`${T}/fotos_modelo/a.jpg`, `${T}/fotos_modelo/sumiu.jpg`], 7 * 86400]);
    expect(vi.mocked(d.confirmar).mock.calls[0]).toEqual(["k1", "ac1", {
      produtos: [{ modelo_id: "m1", assinatura: "s1" }, { modelo_id: "m2", assinatura: "s2" }], fotos_descartadas: 1, fotos_ausentes: 1 }]);
    const j = await corpo(r);
    // Release A2: objetos chave-valor + variantes aninhadas; só m1 (confirmado) sai; sem `colunas`/`linhas`
    expect(j).toEqual({
      versao: 1, modo: "normal", loja: { id: T, nome: "Loja X" }, gerado_em: "2026-09-26T20:48:00.000Z",
      pagina: { limite: 50, maximo: 50, produtos: 1 }, // D39 + pai por cor (nº de MODELOS confirmados)
      produtos: [{
        produto_id: "m1", cor_chave: VK1, loja_id: T, loja_nome: "Loja X", integrado_em: "2026-09-26T17:35:00.000Z",
        nome: "Saia Preta", foto: [`https://s/${T}/fotos_modelo/a.jpg?t=1`, null, null],
        variantes: [{ produto_id: "m1", cor_chave: VK1, loja_id: T, loja_nome: "Loja X", integrado_em: "2026-09-26T17:35:00.000Z", nome: "Saia Preta P", foto: [] }],
      }],
      proximo_cursor: null,
    });
    expect(Object.keys(j)).toEqual(["versao", "modo", "loja", "gerado_em", "pagina", "produtos", "proximo_cursor"]);
    expect(Object.keys(j.produtos[0])).toEqual(["produto_id", "cor_chave", "loja_id", "loja_nome", "integrado_em", "nome", "foto", "variantes"]);
    expect(d.depois).toHaveBeenCalledTimes(1);
  });
  it("teste: nunca confirma; foto = endereço público de exemplo", async () => {
    const T2: RespostaLer = { ...OK, modo: "teste", produtos: [{ modelo_id: "exemplo-0001", estado: "teste", assinatura: null, integrado_em: null,
      linhas: [{ tipo: "produto", valores: ["Produto Exemplo 1", ["exemplo"]] }] }] };
    const { d } = deps({ ler: vi.fn(async () => T2) });
    const j = await corpo(await tratarRequisicao(req("?modo=teste"), d));
    expect(d.confirmar).not.toHaveBeenCalled();
    expect(d.assinarFotos).not.toHaveBeenCalled();
    expect(j.modo).toBe("teste");
    expect(j.produtos[0].foto).toEqual(["https://site/integracao/exemplo-produto.svg"]);
    expect(j.produtos[0].variantes).toEqual([]);
  });
  it("confirmar diz chave inválida (revogada no meio) = 401, corpo exato e sem linhas", async () => {
    const { d } = deps({ confirmar: vi.fn(async () => ({ status: "chave_invalida", confirmados: [] })) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(401);
    const j = await corpo(r);
    expect(j).toEqual({ erro: "chave_invalida" });
    expect(j.produtos).toBeUndefined();
  });
  it("m6/M8: ler recebe o HASH (nunca a chave crua)", async () => {
    const { d } = deps();
    await tratarRequisicao(req(), d);
    expect(vi.mocked(d.ler).mock.calls[0][0].hash).toBe(`h(${CHAVE.length})`);
    expect(JSON.stringify(vi.mocked(d.ler).mock.calls)).not.toContain(CHAVE);
  });
  it("m7/N5: fotos_descartadas e fotos_ausentes contam sobre o MESMO conjunto (caminhos únicos válidos + inválidos)", async () => {
    // 'a.jpg' duplicado (2x, válido) + 'sumiu.jpg' ausente (válido, único) + caminho de OUTRA loja duplicado 2x
    // (inválido). Antes do fix, `descartadas` contava OCORRÊNCIA bruta (2 para o path de outra loja repetido);
    // agora conta por CAMINHO ÚNICO -- o mesmo path de outra loja repetido 2x só descarta 1.
    const comDuplicata: RespostaLer = { ...OK, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", [
          `${T}/fotos_modelo/a.jpg`, `${T}/fotos_modelo/a.jpg`, `${T}/fotos_modelo/sumiu.jpg`,
          `outra-loja/x.jpg`, `outra-loja/x.jpg`,
        ]] }] },
    ] };
    const { d } = deps({ ler: vi.fn(async () => comDuplicata) });
    await tratarRequisicao(req(), d);
    // 1 caminho ÚNICO de outra loja descartado (não 2, mesmo repetido 2x); sumiu.jpg é único e ausente
    expect(vi.mocked(d.confirmar).mock.calls[0][2]).toMatchObject({ fotos_descartadas: 1, fotos_ausentes: 1 });
  });
  it("sem coluna Foto (idxFoto < 0): não assina nada, confirma normalmente", async () => {
    const semFoto: RespostaLer = { ...OK, chaves_colunas: ["nome"], colunas: ["Nome"] };
    const { d } = deps({ ler: vi.fn(async () => semFoto) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    expect(d.assinarFotos).not.toHaveBeenCalled();
    expect(vi.mocked(d.confirmar).mock.calls[0][2]).toMatchObject({ fotos_descartadas: 0, fotos_ausentes: 0 });
  });
  it("valor de foto null (coluna fora do retrato do produto): preservado como null, não tenta assinar", async () => {
    const fotoNula: RespostaLer = { ...OK, produtos: [
      { modelo_id: "m1", estado: "integravel", assinatura: "s1", integrado_em: null, linhas: [
        { tipo: "produto", loja_nome: "Loja X", valores: ["Saia", null] }] },
    ] };
    const { d } = deps({ ler: vi.fn(async () => fotoNula) });
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
    expect(d.assinarFotos).not.toHaveBeenCalled();
    const j = await corpo(r);
    expect(j.produtos[0].foto).toBeNull();
  });
  it("validade_foto_dias ausente: default de 7 dias é usado na assinatura", async () => {
    const semValidade: RespostaLer = { ...OK, validade_foto_dias: undefined };
    const { d } = deps({ ler: vi.fn(async () => semValidade) });
    await tratarRequisicao(req(), d);
    expect(vi.mocked(d.assinarFotos).mock.calls[0][1]).toBe(7 * 86400);
  });
  it("depois é chamado também no modo teste e nos caminhos de erro do banco", async () => {
    const { d: dTeste } = deps({ ler: vi.fn(async () => ({ ...OK, modo: "teste" }) as RespostaLer) });
    await tratarRequisicao(req("?modo=teste"), dTeste);
    expect(dTeste.depois).toHaveBeenCalledTimes(1);
    const { d: dErro } = deps({ ler: vi.fn(async () => ({ status: "loja_inativa", tenant_id: T }) as RespostaLer) });
    await tratarRequisicao(req(), dErro);
    expect(dErro.depois).toHaveBeenCalledTimes(1);
  });
});

describe("rota — CR-I1b: método diferente de GET vira 405 ANTES de qualquer dep", () => {
  const reqMetodo = (method: string) =>
    new Request("https://site/api/integracao/v1/produtos", {
      method, headers: { authorization: `Bearer ${CHAVE}`, "cf-connecting-ip": "203.0.113.5" },
    });
  for (const metodo of ["HEAD", "POST", "PUT"]) {
    it(`${metodo}: 405 metodo_invalido, allow: GET, e nenhuma dep é chamada`, async () => {
      const { d } = deps();
      const r = await tratarRequisicao(reqMetodo(metodo), d);
      expect(r.status).toBe(405);
      expect(r.headers.get("allow")).toBe("GET");
      expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
      expect(r.headers.get("cache-control")).toBe("no-store");
      if (metodo !== "HEAD") expect(await r.text()).toBe('{"erro":"metodo_invalido"}');
      expect(d.hashChave).not.toHaveBeenCalled();
      expect(d.ler).not.toHaveBeenCalled();
      expect(d.confirmar).not.toHaveBeenCalled();
      expect(d.tetoIp).not.toHaveBeenCalled();
    });
  }
});

describe("rota — M1 (ruling FAIL OPEN): tetoIp rejeita não derruba a API inteira", () => {
  it("tetoIp que rejeita ainda deve, na REGRA do rota.server, ser tratado fail-open (documentado em rota.server.ts)", async () => {
    // O contrato de DepsRota.tetoIp é: uma Promise que resolve para boolean. rota.ts confia no que
    // tetoIp devolve; quem decide fail-open é o PRÓPRIO tetoIp (em rota.server.ts) — ver tests/unit
    // da tela-fonte para a prova de que rota.server.ts implementa esse fail-open com try/catch.
    const { d } = deps({ tetoIp: vi.fn(async () => true) }); // simula o fail-open já resolvido
    const r = await tratarRequisicao(req(), d);
    expect(r.status).toBe(200);
  });
});

describe("rota — M3: chaveTetoIp (chave de bucket do teto por IP; a chave completa continua indo ao banco)", () => {
  it("IPv4 e 'desconhecido' voltam inalterados", async () => {
    const { chaveTetoIp } = await import("@/lib/integracao/api/rota");
    expect(chaveTetoIp("203.0.113.5")).toBe("203.0.113.5");
    expect(chaveTetoIp("desconhecido")).toBe("desconhecido");
  });
  it("dois IPv6 do mesmo /64 (prefixo igual, sufixo diferente) dão a MESMA chave", async () => {
    const { chaveTetoIp } = await import("@/lib/integracao/api/rota");
    const a = chaveTetoIp("2001:db8:1:2:aaaa::1");
    const b = chaveTetoIp("2001:db8:1:2:bbbb::9");
    expect(a).toBe(b);
  });
  it("2001:db8::1 vira 2001:db8:0:0::/64 (expande a compressão :: antes de cortar em 4 hextets)", async () => {
    const { chaveTetoIp } = await import("@/lib/integracao/api/rota");
    expect(chaveTetoIp("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });
  it("::1 (loopback) expande e corta em 4 hextets", async () => {
    const { chaveTetoIp } = await import("@/lib/integracao/api/rota");
    expect(chaveTetoIp("::1")).toBe("0:0:0:0::/64");
  });
});
