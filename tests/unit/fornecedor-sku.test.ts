import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatoAteCor, montarCatalogo, type DadosCatalogo } from "@/lib/import/fotos-cor/catalogo";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const fonte = (rel: string) => readFileSync(fileURLToPath(new URL(`../../${rel}`, import.meta.url)), "utf8");

describe("Deploy C Item 1 — fotos-cor/catalogo com parte fornecedor", () => {
  it("formatoAteCor preserva fornecedor e reconecta separadores ao remover tamanho", () => {
    expect(
      formatoAteCor({
        partes: ["fornecedor", "ref", "cor_base", "tamanho"],
        separadores: { "fornecedor|ref": "-", "ref|cor_base": ".", "cor_base|tamanho": "/" },
      }),
    ).toEqual({
      partes: ["fornecedor", "ref", "cor_base"],
      separadores: { "fornecedor|ref": "-", "ref|cor_base": ".", "cor_base|tamanho": "/" },
    });

    expect(
      formatoAteCor({
        partes: ["ref", "tamanho", "fornecedor", "cor_base"],
        separadores: { "ref|tamanho": "-", "tamanho|fornecedor": "_", "fornecedor|cor_base": "." },
      }),
    ).toEqual({
      partes: ["ref", "fornecedor", "cor_base"],
      separadores: {
        "ref|tamanho": "-",
        "tamanho|fornecedor": "_",
        "ref|fornecedor": "_",
        "fornecedor|cor_base": ".",
      },
    });
  });

  it("montarCatalogo resolve fornecedor nas 3 origens (interno=Tecido 1, revenda=PA, importado=PI) e bloqueia falta", () => {
    const base: DadosCatalogo = {
      skuConfig: {
        partes: ["fornecedor", "ref", "cor_base", "tamanho"],
        separadores: { "fornecedor|ref": "-", "ref|cor_base": "-", "cor_base|tamanho": "-" },
      },
      tamanhosSku: { P: "P" },
      cores: [{ id: "c1", nome: "Preto", sigla_sku: "PR" }],
      apelidos: [],
      empresas: [
        { id: "e-int", nome_fantasia: "Têxtil Alfa", sigla_sku: "ALFA" },
        { id: "e-pa", nome_fantasia: "Confecção Beta", sigla_sku: "BETA" },
        { id: "e-pi", nome_fantasia: "Import Gama", sigla_sku: "GAMA" },
        { id: "e-sem", nome_fantasia: "Sem Código", sigla_sku: null },
      ],
      modelos: [
        { id: "m-int", nome: "Vestido Int", ref: "R1", origem: "interno", versao: 1, modelo_base_id: null, status_planejamento: "aprovado", status_desenvolvimento: "aprovado" },
        { id: "m-pa", nome: "Blusa PA", ref: "R2", origem: "revenda", versao: 1, modelo_base_id: null, status_planejamento: "aprovado", status_desenvolvimento: "aprovado" },
        { id: "m-pi", nome: "Bolsa PI", ref: "R3", origem: "importado", versao: 1, modelo_base_id: null, status_planejamento: "aprovado", status_desenvolvimento: "aprovado" },
        { id: "m-sem-cod", nome: "Sem Cod", ref: "R4", origem: "interno", versao: 1, modelo_base_id: null, status_planejamento: "aprovado", status_desenvolvimento: "aprovado" },
        { id: "m-sem-forn", nome: "Sem Forn", ref: "R5", origem: "revenda", versao: 1, modelo_base_id: null, status_planejamento: "aprovado", status_desenvolvimento: "aprovado" },
      ],
      tecido1: [
        { modelo_id: "m-int", empresa_id: "e-int", cores: [{ cor_id: "c1", cor_apelido_id: null }] },
        { modelo_id: "m-sem-cod", empresa_id: "e-sem", cores: [{ cor_id: "c1", cor_apelido_id: null }] },
      ],
      produtos: [
        { modelo_id: "m-pa", origem: "revenda", empresa_id: "e-pa", cores: [{ cor_id: "c1", cor_apelido_id: null }] },
        { modelo_id: "m-pi", origem: "importado", empresa_id: "e-pi", cores: [{ cor_id: "c1", cor_apelido_id: null }] },
        { modelo_id: "m-sem-forn", origem: "revenda", empresa_id: null, cores: [{ cor_id: "c1", cor_apelido_id: null }] },
      ],
    };

    const cat = montarCatalogo(base);
    expect(cat.bloqueio).toBeNull();
    expect(cat.itens.map((i) => [i.modeloId, i.skuCor])).toEqual([
      ["m-int", "ALFA-R1-PR"],
      ["m-pa", "BETA-R2-PR"],
      ["m-pi", "GAMA-R3-PR"],
    ]);
    expect(cat.contagem.produtos).toBe(3);
    expect(cat.contagem.semSigla).toBe(2);
  });
});

describe("Deploy C Item 1 — tela de Fornecedores (cadastro.servico.tsx)", () => {
  it("exibe coluna Código SKU, filtra na busca, normaliza no blur/salvar e envia em set_empresa_categorias", () => {
    const s = fonte("src/routes/_authenticated/cadastro.servico.tsx");
    expect(s).toContain('label="Código SKU" sortKey="sigla_sku"');
    expect(s).toContain('data-label="Código SKU"');
    expect(s).toContain('(e.sigla_sku ?? "").toLowerCase().includes(s)');
    expect(s).toContain('id="empresa-sigla-sku"');
    expect(s).toContain("sigla_sku: normalizarSigla(form.sigla_sku)");
    expect(s).toContain("normalizarSigla(f.sigla_sku)");
    expect(s).toContain('qc.invalidateQueries({ queryKey: ["tenant-sku-exemplo"] })');
  });
});

describe("Deploy C Item 1 — Manual atualizado (Fornecedores, Planejamento/Códigos e Fotos por cor)", () => {
  it("documenta Código SKU do fornecedor nas 3 telas do Manual", () => {
    const forn = JSON.stringify(conteudoDaTela("cadastro_servico"));
    const plan = JSON.stringify(conteudoDaTela("criacao_planejamento"));
    const imp = JSON.stringify(conteudoDaTela("importar"));
    expect(forn).toContain("Código SKU");
    expect(forn).toContain("fornecedor do Tecido 1");
    expect(forn).toContain("não muda SKUs já gerados");
    expect(plan).toContain("código do fornecedor");
    expect(imp).toContain("o código do fornecedor (se estiver no formato)");
  });
});
