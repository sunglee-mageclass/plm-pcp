/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a, Task 9) — o aviso do "Enviar para PCP" / "Reenviar para PCP" e a lista "Para enviar, falta".
 * A regra é do banco (`enviar_explosao_pcp` recusa com `obrigatorios_faltando_envio`); a tela só avisa ANTES, com a MESMA conta (`faltasDoEnvio`), e nunca bloqueia no escuro.
 */
import { describe, it, expect } from "vitest";
import { faltasEnvioPcp, textoAvisoEnvioPcp, rotuloDaChave } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";

const cfg = (exigeEnvio: boolean): ObrigConfig => ({ permitidos: ["ncm_preenchido", "categoria_definida"], colunas: { proprio: {}, comprado: {} }, inicio: { proprio: null, comprado: null }, exigeEnvio });

describe("faltasEnvioPcp", () => {
  it("1º envio com o NCM vazio: devolve o NCM", () => {
    expect(faltasEnvioPcp(cfg(true), ["ncm_preenchido", "categoria_definida"], { ncm_preenchido: false, categoria_definida: true })).toEqual(["ncm_preenchido"]);
  });

  it("reenviar_tambem_avisa: o produto já enviado tem as mesmas faltas (a função não sabe se já foi enviado — R4)", () => {
    const exigidos = ["ncm_preenchido"];
    const cond = { ncm_preenchido: false };
    expect(faltasEnvioPcp(cfg(true), exigidos, cond)).toEqual(["ncm_preenchido"]);
    expect(textoAvisoEnvioPcp("reenviar", ["NCM"])).toBe("Para reenviar para PCP, preencha no card do produto: NCM.");
  });

  it("com 'Exigir também ao enviar' desligado não avisa nada", () => {
    expect(faltasEnvioPcp(cfg(false), ["ncm_preenchido"], { ncm_preenchido: false })).toEqual([]);
  });

  it("NCM preenchido: nada falta", () => {
    expect(faltasEnvioPcp(cfg(true), ["ncm_preenchido"], { ncm_preenchido: true })).toEqual([]);
  });

  it("envio_pcp_leitura_do_card_falhou_nao_bloqueia: sem a linha do card, a config do kanban ou as condições → [] (o banco decide)", () => {
    expect(faltasEnvioPcp(cfg(true), null, { ncm_preenchido: false })).toEqual([]);
    expect(faltasEnvioPcp(cfg(true), ["ncm_preenchido"], null)).toEqual([]);
    expect(faltasEnvioPcp(cfg(true), undefined, undefined)).toEqual([]);
  });

  it("condição ausente do retorno vale como NÃO cumprida (só `true` cumpre), como no banco", () => {
    expect(faltasEnvioPcp(cfg(true), ["ncm_preenchido"], {})).toEqual(["ncm_preenchido"]);
  });
});

describe("textoAvisoEnvioPcp", () => {
  it("os 2 textos: enviar e reenviar (não existe texto para o Salvar — R5)", () => {
    expect(textoAvisoEnvioPcp("enviar", ["NCM", "Categoria"])).toBe("Para enviar para PCP, preencha no card do produto: NCM, Categoria.");
    expect(textoAvisoEnvioPcp("reenviar", ["NCM", "Categoria"])).toBe("Para reenviar para PCP, preencha no card do produto: NCM, Categoria.");
  });

  it("sem campos devolve só o começo da frase", () => {
    expect(textoAvisoEnvioPcp("enviar")).toBe("Para enviar para PCP, preencha no card do produto");
  });
});

describe("rotuloDaChave", () => {
  it("chave do catálogo → o nome na tela; chave desconhecida → a própria chave (o aviso nunca esconde um campo)", () => {
    expect(rotuloDaChave("ncm_preenchido")).toBe("NCM");
    expect(rotuloDaChave("campo_que_nao_existe")).toBe("campo_que_nao_existe");
  });
});
