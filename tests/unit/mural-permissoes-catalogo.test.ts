// Mural com permissão PRÓPRIA (23/dez, Tarefa 6): a página `criacao_mural` do catálogo (Ver/Editar) e as 6 opções (`soEdicao`), as constantes de
// `src/lib/mural/permissoes.ts` e o rótulo que a tela mostra quando o servidor recusa. As chaves ficam LITERAIS aqui e no catálogo de propósito:
// o teste compara os dois lados, então um erro de digitação em qualquer um aparece.
import { describe, it, expect } from "vitest";
import { ALL_PAGE_KEYS, PAGES_CATALOG, modulosExigidosDaPagina } from "@/lib/permissions-catalog";
import { rotuloPaginaPermissao, textoSemPermissaoPagina } from "@/lib/erro-mensagem";
import {
  CHAVE_ADESIVOS, CHAVE_APARENCIA, CHAVE_APROVAR_TROCA as CHAVE_APROVAR_TROCA_NOVA, CHAVE_MOVER, CHAVE_MURAL, CHAVE_REFERENCIAS, CHAVE_VAGAS, CHAVES_OPCOES_MURAL,
} from "@/lib/mural/permissoes";
import { CHAVE_APROVAR_TROCA } from "@/lib/mural/tipos";

const criacao = PAGES_CATALOG.find((m) => m.module === "criacao")!;
const pagina = criacao.pages.find((p) => p.key === "criacao_mural");

const SECOES_ESPERADAS = [
  {
    key: "criacao_mural:mover_lancamento", label: "Mover card para outro lançamento", soEdicao: true,
    hint: 'Pede e cancela a troca de lançamento, inclusive arrastando a peça. Sem esta opção a pessoa não pede troca, mesmo vendo ou editando o Mural.',
  },
  {
    key: "criacao_mural:aprovar_troca_lancamento", label: "Aprovar troca de lançamento", soEdicao: true,
    hint: 'Aprova ou recusa os pedidos de troca feitos no Mural. É separada de "Mover card": quem pede não aprova só por pedir.',
  },
  {
    key: "criacao_mural:vagas", label: "Vagas", soEdicao: true,
    hint: "Cria, exclui e transforma vaga em card. Exige também editar o Planejamento de Produto ou o Desenvolvimento.",
  },
  {
    key: "criacao_mural:adesivos", label: "Adesivos", soEdicao: true,
    hint: "Cola, muda e apaga os próprios adesivos. Exige também editar o Planejamento de Produto ou o Desenvolvimento.",
  },
  {
    key: "criacao_mural:referencias", label: "Fotos de referência", soEdicao: true,
    hint: "Adiciona, tira e ordena as fotos. Exige também editar o Planejamento de Produto ou o Desenvolvimento.",
  },
  {
    key: "criacao_mural:aparencia", label: "Aparência", soEdicao: true,
    hint: "Muda cores e fontes da coleção e da subcoleção. Exige também editar o Planejamento de Produto ou o Desenvolvimento.",
  },
];

describe("Mural — página própria no catálogo de permissões", () => {
  it("a página criacao_mural existe no módulo criacao, LOGO DEPOIS de criacao_planejamento", () => {
    expect(pagina).toBeDefined();
    const chaves = criacao.pages.map((p) => p.key);
    expect(chaves.indexOf("criacao_mural")).toBe(chaves.indexOf("criacao_planejamento") + 1);
    expect(chaves.filter((k) => k === "criacao_mural")).toHaveLength(1);
  });

  it("rótulo e descrição da página; sem gate, sem modes e sem soEdicao na página (ela tem Ver e Editar)", () => {
    expect(pagina!.label).toBe("Mural");
    expect(pagina!.description).toBe("A coleção como na parede: peças por lançamento e tecido.");
    expect(pagina!.gate).toBeUndefined();
    expect(pagina!.modes).toBeUndefined();
    expect(pagina!.soEdicao).toBeUndefined();
  });

  it("as 6 seções, nesta ordem, com rótulo e dica exatos, todas soEdicao", () => {
    expect(pagina!.sections).toEqual(SECOES_ESPERADAS);
    expect(pagina!.sections!.every((s) => s.soEdicao === true)).toBe(true);
  });

  it("criacao_planejamento tem exatamente 7 seções e nenhuma é aprovar_troca_lancamento", () => {
    const plan = criacao.pages.find((p) => p.key === "criacao_planejamento")!;
    expect(plan.sections!.map((s) => s.key)).toEqual([
      "criacao_planejamento:custos",
      "criacao_planejamento:preco_venda",
      "criacao_planejamento:preco_atacado",
      "criacao_planejamento:fechar_custo",
      "criacao_planejamento:fechar_preco",
      "criacao_planejamento:fechar_lacrado",
      "criacao_planejamento:peca_teste",
    ]);
    expect(plan.sections!.some((s) => s.key.endsWith(":aprovar_troca_lancamento"))).toBe(false);
  });

  it("ALL_PAGE_KEYS tem as 7 chaves novas, não tem a antiga e não repete chave", () => {
    for (const k of ["criacao_mural", ...SECOES_ESPERADAS.map((s) => s.key)]) {
      expect(ALL_PAGE_KEYS.filter((x) => x === k), k).toHaveLength(1);
    }
    expect(ALL_PAGE_KEYS).not.toContain("criacao_planejamento:aprovar_troca_lancamento");
    expect(new Set(ALL_PAGE_KEYS).size).toBe(ALL_PAGE_KEYS.length);
  });

  it("o módulo exigido da página e de cada opção é só o da Criação (sem gate próprio)", () => {
    expect(modulosExigidosDaPagina("criacao_mural")).toEqual(["criacao"]);
    for (const s of SECOES_ESPERADAS) expect(modulosExigidosDaPagina(s.key), s.key).toEqual(["criacao"]);
  });
});

describe("Mural — constantes de src/lib/mural/permissoes.ts", () => {
  it("batem com o catálogo (o literal do catálogo é a fonte; a constante só o espelha)", () => {
    expect(CHAVE_MURAL).toBe("criacao_mural");
    expect(CHAVE_MOVER).toBe("criacao_mural:mover_lancamento");
    expect(CHAVE_APROVAR_TROCA_NOVA).toBe("criacao_mural:aprovar_troca_lancamento");
    expect(CHAVE_VAGAS).toBe("criacao_mural:vagas");
    expect(CHAVE_ADESIVOS).toBe("criacao_mural:adesivos");
    expect(CHAVE_REFERENCIAS).toBe("criacao_mural:referencias");
    expect(CHAVE_APARENCIA).toBe("criacao_mural:aparencia");
    expect(CHAVE_MURAL).toBe(pagina!.key);
    expect([...CHAVES_OPCOES_MURAL]).toEqual(pagina!.sections!.map((s) => s.key));
  });

  it("CHAVES_OPCOES_MURAL = as 6 opções, nesta ordem, sem a página (Ver/Editar)", () => {
    expect([...CHAVES_OPCOES_MURAL]).toEqual([CHAVE_MOVER, CHAVE_APROVAR_TROCA_NOVA, CHAVE_VAGAS, CHAVE_ADESIVOS, CHAVE_REFERENCIAS, CHAVE_APARENCIA]);
    expect(CHAVES_OPCOES_MURAL).not.toContain(CHAVE_MURAL);
  });

  it("`CHAVE_APROVAR_TROCA` de @/lib/mural/tipos reexporta a constante nova (a tela de Aprovações segue importando de lá)", () => {
    expect(CHAVE_APROVAR_TROCA).toBe(CHAVE_APROVAR_TROCA_NOVA);
    expect(CHAVE_APROVAR_TROCA).toBe("criacao_mural:aprovar_troca_lancamento");
  });
});

describe("Mural — o texto que a tela mostra quando o servidor recusa", () => {
  it('rotuloPaginaPermissao("criacao_mural:vagas") = Estilo & Engenharia › Mural › Vagas', () => {
    expect(rotuloPaginaPermissao("criacao_mural:vagas")).toEqual({ modulo: "Estilo & Engenharia", pagina: "Mural › Vagas" });
    expect(rotuloPaginaPermissao("criacao_mural")).toEqual({ modulo: "Estilo & Engenharia", pagina: "Mural" });
  });

  it("textoSemPermissaoPagina cita Planejamento de Produto e Desenvolvimento (o BASE das opções com Planejamento ou Desenvolvimento)", () => {
    const texto = textoSemPermissaoPagina(["criacao_planejamento", "criacao_desenvolvimento"]);
    expect(texto).toContain("Planejamento de Produto");
    expect(texto).toContain("Desenvolvimento");
  });
});
