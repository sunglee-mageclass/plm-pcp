// Exportar Excel da Auditoria global: junta as páginas da RPC `auditoria_listar` (cursor opaco, devolvido como chegou) até o teto de 5.000 LINHAS, monta a matriz
// (1 linha do Excel por linha da Auditoria, valores sempre pelo texto legível de `paresDaLinha` — nunca o `dados` cru, nunca o valor que o banco escondeu) e escreve o arquivo
// com o `xlsx` oficial (import dinâmico: a biblioteca só carrega quando a pessoa exporta). Corte (teto, grupo cortado pelo banco, busca truncada) NUNCA some em silêncio:
// a tela e a aba "Resumo" do arquivo dizem o que ficou de fora. Só `baixarAuditoriaXlsx` toca o navegador; o resto é puro.
import { TEXTO_VALOR_OCULTO, descricaoLegivel, fmtDataHoraFuso, nomeDaEntidade, rotuloDaAcaoCqPcp } from "@/lib/audit-legivel";
import { paresDaLinha, rotuloOrigem, rotuloPessoa, type ContextoDeValores } from "@/lib/auditoria/agrupar";
import { ROTULO_AREA, rotuloArea } from "@/lib/auditoria/areas";
import { modoDaFicha, textoDoPar } from "@/lib/auditoria/ficha";
import { PESSOA_SISTEMA, textoDoProdutoFiltrado, type FiltrosTela } from "@/lib/auditoria/filtros";
import { RespostaAuditoriaInvalida, type CursorAuditoria, type GrupoAuditoria, type PaginaAuditoria } from "@/lib/auditoria/leitor";
import { ROTULO_VERBO, rotuloVerbo, type VerboAuditoria } from "@/lib/auditoria/verbos";
import type { AreaAuditoria } from "@/lib/auditoria/areas";
import { nomeArquivoExport } from "@/lib/nome-arquivo-export";

/** O teto do arquivo: 5.000 linhas da Auditoria por exportação (spec §4.7). */
export const LIMITE_EXPORTAR = 5000;
/** Quantos grupos pedir por página ao exportar (o máximo que a RPC aceita). */
export const GRUPOS_POR_PAGINA_EXPORTAR = 500;
/** Rede de segurança contra um banco que devolva páginas sem fim (cada página traz ao menos 1 linha; em 1.000 páginas o teto já estourou). */
const MAX_PAGINAS_EXPORTAR = 1000;
/** O Excel não guarda mais de 32.767 caracteres por célula. */
const MAX_CELULA = 32000;
const MAX_CORTES_NO_TEXTO = 3;

const NUMERO = (n: number) => n.toLocaleString("pt-BR");

export interface GrupoCortado {
  rotulo: string;
  mostradas: number;
  qtd: number;
}

export interface ColetaExportar {
  grupos: GrupoAuditoria[];
  /** quantas linhas da Auditoria entraram (≤ `LIMITE_EXPORTAR`) */
  totalLinhas: number;
  /** parou no teto e ainda havia mais registros com estes filtros */
  parouNoTeto: boolean;
  /** o banco escondeu valores de custo/preço (sem permissão) */
  mascarado: boolean;
  /** a busca parou no limite de produtos (200) */
  buscaTruncada: boolean;
  /** há linhas automáticas do sistema que a chave "Mostrar automáticos" deixou de fora */
  sistemaOcultas: boolean;
  /** grupos em que o BANCO devolveu menos alterações do que o grupo tem (até 500 por grupo) */
  gruposCortados: GrupoCortado[];
}

/**
 * Pede as páginas, uma depois da outra, devolvendo o cursor EXATAMENTE como chegou, até acabar a lista ou chegar a `limite` linhas. Erro de qualquer página
 * SOBE (não se entrega arquivo pela metade como se fosse completo). Página vazia com próximo cursor = resposta inválida (nunca laço sem fim).
 */
export async function coletarParaExportar(
  buscarPagina: (cursor: CursorAuditoria | null) => Promise<PaginaAuditoria>,
  limite: number = LIMITE_EXPORTAR,
): Promise<ColetaExportar> {
  const coleta: ColetaExportar = { grupos: [], totalLinhas: 0, parouNoTeto: false, mascarado: false, buscaTruncada: false, sistemaOcultas: false, gruposCortados: [] };
  let cursor: CursorAuditoria | null = null;
  for (let paginas = 0; paginas < MAX_PAGINAS_EXPORTAR; paginas++) {
    const pag = await buscarPagina(cursor);
    coleta.mascarado ||= pag.mascarado;
    coleta.buscaTruncada ||= pag.buscaTruncada === true;
    coleta.sistemaOcultas ||= pag.sistemaOcultas === true;
    if (pag.grupos.length === 0 && pag.proximoCursor) {
      throw new RespostaAuditoriaInvalida("auditoria_listar", "página vazia com próximo cursor");
    }
    for (const g of pag.grupos) {
      const livre = limite - coleta.totalLinhas;
      if (livre <= 0) {
        coleta.parouNoTeto = true;
        break;
      }
      if (g.linhasTruncadas) coleta.gruposCortados.push({ rotulo: g.rotulo?.trim() || rotuloVerbo(g.verbo), mostradas: g.linhas.length, qtd: g.qtd });
      if (g.linhas.length > livre) {
        coleta.grupos.push({ ...g, linhas: g.linhas.slice(0, livre) });
        coleta.totalLinhas += livre;
        coleta.parouNoTeto = true;
        break;
      }
      coleta.grupos.push(g);
      coleta.totalLinhas += g.linhas.length;
    }
    if (coleta.parouNoTeto) return coleta;
    cursor = pag.proximoCursor;
    if (!cursor) return coleta;
    if (coleta.totalLinhas >= limite) {
      coleta.parouNoTeto = true; // encheu o teto e o banco ainda tem mais
      return coleta;
    }
  }
  throw new RespostaAuditoriaInvalida("auditoria_listar", "páginas demais ao exportar");
}

// ── avisos (tela e aba "Resumo") ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface AvisosDaExportacao {
  /** o arquivo NÃO traz tudo: a tela destaca e o arquivo repete */
  cortes: string[];
  /** o que já aparece como aviso na tela da lista; o arquivo repete para quem só abrir o Excel */
  notas: string[];
}

export function avisosDaExportacao(c: Pick<ColetaExportar, "parouNoTeto" | "gruposCortados" | "buscaTruncada" | "mascarado" | "sistemaOcultas">): AvisosDaExportacao {
  const cortes: string[] = [];
  const notas: string[] = [];
  if (c.parouNoTeto) {
    cortes.push(`O Excel parou nas ${NUMERO(LIMITE_EXPORTAR)} primeiras linhas. Há mais registros com estes filtros. Refine o período, a pessoa ou a área e exporte de novo.`);
  }
  if (c.gruposCortados.length > 0) {
    const lista = c.gruposCortados.slice(0, MAX_CORTES_NO_TEXTO).map((g) => `${g.rotulo}: ${NUMERO(g.mostradas)} de ${NUMERO(g.qtd)} alterações`);
    const resto = c.gruposCortados.length - MAX_CORTES_NO_TEXTO;
    cortes.push(
      `Algumas gravações têm mais alterações do que o banco devolve (até 500 por gravação): ${lista.join("; ")}${resto > 0 ? ` e mais ${NUMERO(resto)}` : ""}. O arquivo traz só as primeiras de cada uma.`,
    );
  }
  if (c.buscaTruncada) cortes.push("A busca parou nos 200 primeiros produtos, então pode haver mais resultados. Refine a busca e exporte de novo.");
  if (c.mascarado) notas.push(`Valores de custo e preço aparecem como “${TEXTO_VALOR_OCULTO}”: você não tem permissão para ver custos.`);
  if (c.sistemaOcultas) notas.push("As ações automáticas do sistema não entraram: a chave “Mostrar automáticos” está desligada.");
  return { cortes, notas };
}

// ── matriz ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const COLUNAS_EXCEL = ["Quando", "Quem", "Origem", "Loja", "Ação", "Área", "Produto ou registro", "Entidade", "Descrição", "Alterações", "Avisos"] as const;

/** Célula de texto segura: o que começaria com `= + - @` (ou tab/retorno) viraria fórmula no Excel — ganha um apóstrofo na frente. Texto longo demais é cortado com reticências. */
export function celulaSegura(valor: string | null | undefined): string {
  let t = typeof valor === "string" ? valor : "";
  if (t.length > MAX_CELULA) t = `${t.slice(0, MAX_CELULA)}…`;
  return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
}

/** Entre as alterações da mesma célula "Alterações". */
export const SEPARADOR_ALTERACOES = " | ";

/** 1 linha do Excel por linha da Auditoria. */
export function linhasDoExcel(grupos: readonly GrupoAuditoria[], ctx: ContextoDeValores): string[][] {
  const out: string[][] = [];
  for (const g of grupos) {
    for (const l of g.linhas) {
      const modo = modoDaFicha(l.acao);
      const pares = paresDaLinha(l, ctx);
      const avisos: string[] = [];
      if (l.oculto || pares.some((p) => p.oculto)) avisos.push(`valores escondidos (${TEXTO_VALOR_OCULTO})`);
      if (l.descricaoResumida) avisos.push("texto resumido");
      out.push(
        [
          fmtDataHoraFuso(l.quando ?? g.quando ?? "", ctx.fuso),
          rotuloPessoa(g),
          rotuloOrigem(g.origem),
          g.lojaNome ?? "",
          // as 4 ações do CQ do PCP têm a frase própria ("Confirmou CQ do PCP"); toda outra linha segue o verbo, como sempre
          rotuloDaAcaoCqPcp(l) ?? rotuloVerbo(l.verbo ?? g.verbo),
          rotuloArea(l.area ?? g.area),
          l.rotulo ?? g.rotulo ?? "",
          nomeDaEntidade(l.entidade, l.tabela),
          descricaoLegivel(l.descricao ?? ""),
          // separador VISÍVEL: o `xlsx` comum não grava estilo (sem `wrapText`), então um "\n" viraria uma linha só, emendada
          pares.map((p) => textoDoPar(modo, p)).join(SEPARADOR_ALTERACOES),
          avisos.join("; "),
        ].map(celulaSegura),
      );
    }
  }
  return out;
}

const diaBr = (iso: string) => {
  const [a, m, d] = iso.split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
};

/** Os filtros aplicados, em texto, para a aba "Resumo". `nomes` traduz o id da pessoa/loja escolhida (sem nome conhecido, mostra o id). */
export function descreverFiltros(f: FiltrosTela, nomes: { pessoa: (id: string) => string | null; loja: (id: string) => string | null }): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  if (f.busca.trim()) out.push(["Busca", f.busca.trim()]);
  if (f.modeloId) out.push(["Produto", textoDoProdutoFiltrado(f)]);
  if (f.pessoa) out.push(["Pessoa", f.pessoa === PESSOA_SISTEMA ? "Sistema (ações automáticas)" : (nomes.pessoa(f.pessoa) ?? f.pessoa)]);
  if (f.deDia || f.ateDia) out.push(["Período", `${f.deDia ? diaBr(f.deDia) : "o começo"} até ${f.ateDia ? diaBr(f.ateDia) : "hoje"}`]);
  if (f.verbos.length > 0) out.push(["Ação", f.verbos.map((v) => ROTULO_VERBO[v as VerboAuditoria] ?? v).join(", ")]);
  if (f.areas.length > 0) out.push(["Área", f.areas.map((a) => ROTULO_AREA[a as AreaAuditoria] ?? a).join(", ")]);
  if (f.tenantId) out.push(["Loja", nomes.loja(f.tenantId) ?? f.tenantId]);
  if (f.mostrarSistema) out.push(["Ações automáticas do sistema", "incluídas"]);
  return out;
}

/** A aba "Resumo": quando foi gerado, quantas linhas, os filtros e tudo o que ficou de fora do arquivo. */
export function resumoDoExcel(p: { coleta: ColetaExportar; filtros: Array<[string, string]>; geradoEm: string }): string[][] {
  const { cortes, notas } = avisosDaExportacao(p.coleta);
  const linhas: string[][] = [
    ["Auditoria — exportação para Excel"],
    ["Gerado em", p.geradoEm],
    ["Linhas no arquivo", NUMERO(p.coleta.totalLinhas)],
    [""],
    ["Filtros aplicados"],
  ];
  if (p.filtros.length === 0) linhas.push(["Nenhum filtro (tudo o que você pode ver)"]);
  else for (const [k, v] of p.filtros) linhas.push([k, v]);
  if (cortes.length > 0 || notas.length > 0) {
    linhas.push([""], ["Avisos"]);
    for (const t of cortes) linhas.push(["Arquivo incompleto", t]);
    for (const t of notas) linhas.push(["Atenção", t]);
  }
  return linhas.map((l) => l.map(celulaSegura));
}

/** Nome padronizado do Excel da Auditoria (E6): `auditoria-AAAAMMDD-HHMM.xlsx` no fuso da loja. */
export function nomeArquivoAuditoria(agora?: Date, timeZone?: string): string {
  return nomeArquivoExport("auditoria", "xlsx", agora, timeZone);
}

/** Escreve o arquivo (aba "Auditoria" + aba "Resumo") e inicia o download. */
export async function baixarAuditoriaXlsx(p: { nomeArquivo: string; linhas: string[][]; resumo: string[][] }): Promise<void> {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([[...COLUNAS_EXCEL], ...p.linhas]);
  ws["!cols"] = [{ wch: 17 }, { wch: 24 }, { wch: 10 }, { wch: 20 }, { wch: 24 }, { wch: 26 }, { wch: 32 }, { wch: 24 }, { wch: 50 }, { wch: 60 }, { wch: 34 }];
  XLSX.utils.book_append_sheet(wb, ws, "Auditoria");
  const wr = XLSX.utils.aoa_to_sheet(p.resumo);
  wr["!cols"] = [{ wch: 28 }, { wch: 100 }];
  XLSX.utils.book_append_sheet(wb, wr, "Resumo");
  XLSX.writeFile(wb, p.nomeArquivo);
}
