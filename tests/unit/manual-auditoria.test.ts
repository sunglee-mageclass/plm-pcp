// Manual × Auditoria Global (Part 9, dez/2026): confere a posição no grupo Sistema (= sidebar), a visibilidade
// alinhada com `useAcessoAuditoria`, todos os pontos do conteúdo da Auditoria e anti-drift com os números reais do código.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { montarEstruturaManual, ordenarComoSidebar } from "@/lib/manual/estrutura";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";
import { resolverModulos } from "@/hooks/useTenantModules";
import { AREAS } from "@/lib/auditoria/areas";
import { LIMITE_EXPORTAR } from "@/lib/auditoria/exportar";
import { TAMANHO_MINIMO_BUSCA } from "@/lib/auditoria/filtros";
import { VERBOS_NO_FILTRO } from "@/lib/auditoria/verbos";
import { GRUPOS_POR_PAGINA } from "@/components/auditoria/useAuditoria";
import { TEXTO_VALOR_OCULTO } from "@/lib/audit-legivel";

const secoes = conteudoDaTela("auditoria");
const secao = (id: string) => secoes.find((s) => s.id === id);
const verbete = (secaoId: string, campo: string) => secao(secaoId)?.campos?.find((c) => c.campo === campo);
const textoSecao = (id: string) => JSON.stringify(secao(id) ?? null);
const textoTudo = JSON.stringify(secoes);

describe("Manual — Auditoria na estrutura e ordem da sidebar", () => {
  it("entra no grupo Sistema logo depois de Integração (importar → exportar_dados → integracao → auditoria)", () => {
    const arvore = montarEstruturaManual({
      modules: resolverModulos({ otb: true }),
      isStockOnly: false,
      criacaoLigada: true,
      podeVer: () => true,
    }).filter((m) => m.moduleKey !== "manual");

    const ordenada = ordenarComoSidebar(arvore);
    const keys = ordenada.map((m) => m.moduleKey);

    expect(keys.slice(-4)).toEqual(["importar", "exportar_dados", "integracao", "auditoria"]);
    const modAud = ordenada.find((m) => m.moduleKey === "auditoria")!;
    expect(modAud.telas.map((t) => t.pageKey)).toEqual(["auditoria"]);
  });

  it("aparece em qualquer perfil de loja (inclusive só-estoque) quando podeVer libera e some quando nega", () => {
    const modulesEstoque = resolverModulos({
      cadastro: true,
      entrada_saida: true,
      criacao: false,
      producao: false,
      financeiro: false,
      dashboard: false,
    });
    const comAcesso = montarEstruturaManual({
      modules: modulesEstoque,
      isStockOnly: true,
      criacaoLigada: false,
      podeVer: (k) => k === "auditoria",
    });
    expect(comAcesso.map((m) => m.moduleKey)).toEqual(["auditoria"]);

    const semAcesso = montarEstruturaManual({
      modules: resolverModulos(null),
      isStockOnly: false,
      criacaoLigada: true,
      podeVer: (k) => k !== "auditoria",
    });
    expect(semAcesso.some((m) => m.moduleKey === "auditoria")).toBe(false);
  });

  it("ManualPage aplica a mesma regra de acesso da sidebar/rota (useAcessoAuditoria) para a chave auditoria", () => {
    const src = readFileSync("src/components/shared/manual/ManualPage.tsx", "utf8");
    expect(src).toMatch(/useAcessoAuditoria/);
    expect(src).toMatch(/CHAVE_AUDITORIA/);
  });
});

describe("Manual — Auditoria: conteúdo completo e fiel à tela", () => {
  it("existe no agregador com as 7 seções esperadas", () => {
    expect(secoes.map((s) => s.id)).toEqual([
      "para-que-serve",
      "como-usar",
      "busca-filtros",
      "lista-detalhe",
      "avisos-privacidade",
      "exportar-excel",
      "falhas-registro",
    ]);
  });

  it("quem vê e onde fica: Sistema › Auditoria; super admin, admin da loja e 'Ver Auditoria' (só super concede, nunca papel, só Leitor sem Editor; papel antigo admin não vê)", () => {
    const t = textoSecao("para-que-serve");
    expect(t).toMatch(/Sistema › Auditoria/);
    expect(t).toMatch(/super admin/);
    expect(t).toMatch(/admin da loja/);
    expect(t).toMatch(/Ver Auditoria/);
    expect(t).toMatch(/Só o super admin pode conceder/);
    expect(t).toMatch(/papel nunca carrega/);
    expect(t).toMatch(/Leitor \(ver\)/);
    expect(t).toMatch(/sem opção de Editor/);
    expect(t).toMatch(/papel antigo “admin”[^"]*não vê/);
  });

  it("busca (lupa única): REF, nome, SKU, nº de OC ou texto; a partir de 3 letras; pausa ou Enter; para nos 200 primeiros produtos com aviso", () => {
    expect(TAMANHO_MINIMO_BUSCA).toBe(3);
    const t = JSON.stringify(verbete("busca-filtros", "busca"));
    expect(t).toMatch(/REF, nome, SKU, nº de OC ou texto/);
    expect(t).toMatch(/3 letras/);
    expect(t).toMatch(/pausa/);
    expect(t).toMatch(/Enter/);
    expect(t).toMatch(/200 primeiros produtos/);
    expect(t).toMatch(/aviso/);
  });

  it("filtros: Pessoa ((removida) e Sistema), Período (fuso da loja; Hoje/7/30/De–Até), Ação (35 verbos + Exportou), Área (13), Loja (só super admin), Mostrar automáticos (ocultos por padrão + aviso), etiqueta Produto", () => {
    expect(VERBOS_NO_FILTRO).toHaveLength(35);
    expect(AREAS).toHaveLength(13);

    const pessoa = JSON.stringify(verbete("busca-filtros", "pessoa"));
    expect(pessoa).toMatch(/\(removida\)/);
    expect(pessoa).toMatch(/Sistema \(ações automáticas\)/);

    const periodo = JSON.stringify(verbete("busca-filtros", "periodo"));
    expect(periodo).toMatch(/Hoje/);
    expect(periodo).toMatch(/7 dias/);
    expect(periodo).toMatch(/30 dias/);
    expect(periodo).toMatch(/De/);
    expect(periodo).toMatch(/Até/);
    expect(periodo).toMatch(/horário \(fuso\) da loja/);

    const acao = JSON.stringify(verbete("busca-filtros", "acao"));
    expect(acao).toMatch(/35 verbos/);
    expect(acao).toMatch(/Exportou/);

    const area = JSON.stringify(verbete("busca-filtros", "area"));
    expect(area).toMatch(/13 áreas/);

    const loja = verbete("busca-filtros", "loja");
    expect(loja?.quando).toMatch(/só super admin/);

    const auto = JSON.stringify(verbete("busca-filtros", "automaticos"));
    expect(auto).toMatch(/ocultas por padrão/);
    expect(auto).toMatch(/aviso/);
    expect(auto).toMatch(/Mostrar automáticos/);

    const prod = JSON.stringify(verbete("busca-filtros", "produto"));
    expect(prod).toMatch(/Ver tudo deste produto/);
    expect(prod).toMatch(/etiqueta/);
  });

  it("ações agrupadas em 'Editou': Confirmou sobra e Regerou SKUs entram em Editou no filtro, acháveis por Área/Pessoa/Período/busca e exibem rótulo exato no detalhe", () => {
    const acao = JSON.stringify(verbete("busca-filtros", "acao"));
    expect(acao).toMatch(/Confirmou sobra/);
    expect(acao).toMatch(/Regerou SKUs/);
    expect(acao).toMatch(/Editou/);
    expect(acao).toMatch(/Área, Pessoa, Período ou busca/);
    expect(acao).toMatch(/rótulo exato/);

    // E o verbete da sobra no Planejamento não promete mais um filtro de ação "Confirmou sobra"
    const planSobra = JSON.stringify(
      conteudoDaTela("criacao_planejamento")
        .find((s) => s.id === "bom")
        ?.campos?.find((c) => c.campo === "grade_sobra"),
    );
    expect(planSobra).not.toMatch(/escolha a ação “Confirmou sobra”/);
    expect(planSobra).toMatch(/ação “Editou”/);
  });

  it("lista em grupos e detalhe: 1 linha = 1 gravação, de → para, Ficha do que foi excluído, nomes no lugar de códigos, atalhos e Carregar mais (50 gravações)", () => {
    expect(GRUPOS_POR_PAGINA).toBe(50);
    const t = textoSecao("lista-detalhe");
    expect(t).toMatch(/1 linha = 1 gravação/);
    expect(t).toMatch(/antes → depois/);
    expect(t).toMatch(/Ficha do que foi excluído/);
    expect(t).toMatch(/nomes legíveis/);
    expect(t).toMatch(/Ver tudo deste produto/);
    expect(t).toMatch(/Ver tudo desta pessoa neste dia/);
    expect(t).toMatch(/50 gravações/);
    expect(t).toMatch(/Carregar mais/);
  });

  it("avisos e privacidade: valores de custo/preço escondidos ('sem permissão para ver valores'), '(texto resumido)', 500 alterações por gravação e operações muito longas ao recarregar", () => {
    const t = textoSecao("avisos-privacidade");
    expect(t).toContain(TEXTO_VALOR_OCULTO);
    expect(t).toMatch(/\(texto resumido\)/);
    expect(t).toMatch(/500 alterações/);
    expect(t).toMatch(/recarregue a lista/);
  });

  it("exportar Excel: respeita filtros, 5.000 linhas, 2 abas (Auditoria e Resumo), valores escondidos continuam escondidos, e a própria exportação fica registrada (se falhar, nada baixa)", () => {
    expect(LIMITE_EXPORTAR).toBe(5000);
    const t = textoSecao("exportar-excel");
    expect(t).toMatch(/filtros atuais/);
    expect(t).toMatch(/5\.000 linhas/);
    expect(t).toMatch(/Aba “Auditoria”/);
    expect(t).toMatch(/Aba “Resumo”/);
    expect(t).toContain(TEXTO_VALOR_OCULTO);
    expect(t).toMatch(/Exportou/);
    expect(t).toMatch(/quem exportou, a data e hora, os filtros usados e o número de linhas/);
    expect(t).toMatch(/se o registro da exportação falhar[^"]*nenhum arquivo é baixado/);
  });

  it("alerta de falhas de registro (24 h, só super admin) e ações críticas barradas se o registro falhar", () => {
    const alerta = verbete("falhas-registro", "alerta_24h");
    expect(alerta?.quando).toMatch(/só super admin/);
    const t = textoSecao("falhas-registro");
    expect(t).toMatch(/24 horas/);
    expect(t).toMatch(/Ver as falhas/);
    expect(t).toMatch(/baixa de estoque/);
    expect(t).toMatch(/pagar parcela/);
    expect(t).toMatch(/fechar ou reabrir custo, preço e lacrado/);
    expect(t).toMatch(/permissões ou usuários/);
    expect(t).toMatch(/exportar a Auditoria/);
  });

  it("guarda de jargão: nada de nomes técnicos internos (RPC, UUID, jsonb, audit_log, tenant_id, modelo_id, trigger, migration, 42501, P0001)", () => {
    expect(textoTudo).not.toMatch(/\b(RPC|UUID|jsonb|audit_log|tenant_id|modelo_id|trigger|migration|42501|P0001)\b/i);
  });
});
