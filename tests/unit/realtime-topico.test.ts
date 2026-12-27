// Deploy E (b) segurança, Tarefa 10 — o tópico dos canais de Realtime é montado num lugar só (`src/lib/realtime/topico.ts`).
// O formato `t:<loja>:<canal>` / `t:global:<canal>` é o que a policy de `realtime.messages` (999805) lê; este teste trava o lado da tela.
import { describe, it, expect } from "vitest";
import {
  CANAL_DADOS_PRIVADO, MAX_NOME_COLAB, TopicoInvalidoError, nomeExibido, opcoesCanalDados, opcoesCanalPresenca, resolverTopico, topicoDaLoja, topicoGlobal,
} from "@/lib/realtime/topico";

const LOJA = "8f1c5d1e-0b6e-4f0a-9c1d-2b3a4c5d6e7f";
const NIL = "00000000-0000-0000-0000-000000000000";

describe("topicoDaLoja", () => {
  it("monta t:<loja>:<canal> (o canal pode ter ':' dentro)", () => {
    expect(topicoDaLoja(LOJA, "colab:modelo:abc")).toBe(`t:${LOJA}:colab:modelo:abc`);
    expect(topicoDaLoja(LOJA, "colab-cursor:mural")).toBe(`t:${LOJA}:colab-cursor:mural`);
  });
  it("recusa loja vazia, em branco, nil ou com ':'", () => {
    for (const ruim of ["", "   ", NIL, "a:b"]) expect(() => topicoDaLoja(ruim, "c"), JSON.stringify(ruim)).toThrow(TopicoInvalidoError);
  });
  it("recusa canal vazio e canal que já começa com 't:' (tópico montado à mão)", () => {
    for (const ruim of ["", "  ", "t:global:x", `t:${LOJA}:x`]) expect(() => topicoDaLoja(LOJA, ruim), JSON.stringify(ruim)).toThrow(TopicoInvalidoError);
  });
});

describe("topicoGlobal", () => {
  it("monta t:global:<canal>", () => {
    expect(topicoGlobal("colab-canvas:admin-identidade")).toBe("t:global:colab-canvas:admin-identidade");
  });
  it("recusa canal vazio ou com prefixo 't:'", () => {
    expect(() => topicoGlobal("")).toThrow(TopicoInvalidoError);
    expect(() => topicoGlobal(`t:${LOJA}:x`)).toThrow(TopicoInvalidoError);
  });
});

describe("resolverTopico — null em vez de lançar (quem usa só abre o canal quando vem texto)", () => {
  it("escopo loja (padrão): precisa da loja; sem loja, com a sentinela nil ou sem canal = null", () => {
    expect(resolverTopico({ canal: "colab:x:1", tenantId: LOJA })).toBe(`t:${LOJA}:colab:x:1`);
    expect(resolverTopico({ canal: "colab:x:1", escopo: "loja", tenantId: LOJA })).toBe(`t:${LOJA}:colab:x:1`);
    expect(resolverTopico({ canal: "colab:x:1", tenantId: "" })).toBeNull();
    expect(resolverTopico({ canal: "colab:x:1", tenantId: NIL })).toBeNull();
    expect(resolverTopico({ canal: null, tenantId: LOJA })).toBeNull();
    expect(resolverTopico({ canal: "", tenantId: LOJA })).toBeNull();
    expect(resolverTopico({ canal: "t:global:x", tenantId: LOJA })).toBeNull();
  });
  it("escopo global não precisa de loja", () => {
    expect(resolverTopico({ canal: "admin-identidade", escopo: "global", tenantId: "" })).toBe("t:global:admin-identidade");
    expect(resolverTopico({ canal: null, escopo: "global", tenantId: "" })).toBeNull();
  });
});

describe("opções dos canais", () => {
  it("presença: sempre PRIVADA, com a chave da aba e sem eco do broadcast", () => {
    expect(opcoesCanalPresenca("u::a")).toEqual({ config: { private: true, presence: { key: "u::a" }, broadcast: { self: false } } });
  });
  it("dados: só a constante decide (FALSE de propósito, rodada 1 da Tarefa 11: a RLS do postgres_changes já filtra por loja; só a presença é privada)", () => {
    expect(CANAL_DADOS_PRIVADO).toBe(false);
    expect(opcoesCanalDados()).toEqual({ config: { private: CANAL_DADOS_PRIVADO } });
  });
});

describe("nomeExibido — o nome que se mostra vem do banco, cortado e sem e-mail", () => {
  it("nome normal passa; espaços das pontas saem", () => {
    expect(nomeExibido("  Maria Souza ")).toBe("Maria Souza");
  });
  it("ausente, vazio, só espaço, não-texto e com '@' viram 'Alguém'", () => {
    for (const x of [undefined, null, "", "   ", 7, {}, "a@b.com", "Maria (m@x.com)"]) expect(nomeExibido(x), JSON.stringify(x)).toBe("Alguém");
  });
  it(`corta em ${MAX_NOME_COLAB} caracteres (sem partir um par substituto)`, () => {
    expect(nomeExibido("x".repeat(500))).toHaveLength(MAX_NOME_COLAB);
    const emoji = nomeExibido("😀".repeat(200));
    expect(Array.from(emoji)).toHaveLength(MAX_NOME_COLAB);
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
});
