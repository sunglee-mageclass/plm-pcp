// SSOT de navegação (URLs + ícones por módulo/página), consumido pela sidebar E pelos HUBs de setor
// (páginas basePath). Assim os "bloquinhos" do hub derivam do MESMO catálogo (permissions-catalog) e
// nunca ficam desatualizados em relação à sidebar.
import {
  BarChart3, ClipboardList, Package, Palette, Factory, DollarSign, Target,
  Tags, Users, Building2, Layers, Scissors, Boxes, ShoppingCart, AlertTriangle, Tag, MapPin,
  Hammer, CheckCircle2, Split, Rocket, FileText, Truck, Store, ListChecks, Upload, Plug, Download, LayoutGrid, BookOpen, Table2, Calculator, ScrollText, Ruler, type LucideIcon,
} from "lucide-react";
import type { ModuleDef } from "@/lib/permissions-catalog";
// PAGE_ICONS de produto_acabado (revenda) usa Package (planejador) e ShoppingCart (OC) —
// mesmo ícone de OC das demais entradas de compra (paridade visual com OC Tecido/Aviamento).

export const MODULE_META: Record<string, { title: string; icon: LucideIcon }> = {
  dashboard: { title: "Dashboard", icon: BarChart3 },
  cadastro: { title: "Cadastro", icon: ClipboardList },
  entrada_saida: { title: "Entrada e Saída", icon: Package },
  criacao: { title: "Estilo & Engenharia", icon: Palette },
  pcp: { title: "PCP", icon: Factory },
  expedicao: { title: "Expedição & Logística", icon: Truck },
  visao_geral: { title: "Visão Geral", icon: Table2 },
  financeiro: { title: "Financeiro", icon: DollarSign },
  otb: { title: "OTB", icon: Target },
  markup: { title: "Markup avançado", icon: Calculator },
  importar: { title: "Importar Dados", icon: Upload },
  integracao: { title: "Integração", icon: Plug },
  exportar_dados: { title: "Exportar dados", icon: Download },
  // Auditoria global (dez/2026): quem fez o quê. Link direto (não entra em PAGE_URLS), como Exportar dados.
  auditoria: { title: "Auditoria", icon: ScrollText },
  // Manual de uso: item de ajuda, visível a TODOS os logados (ver permissions-catalog). BookOpen = "livro de ajuda".
  manual: { title: "Manual", icon: BookOpen },
};

// key da página -> URL. Módulo sem entrada aqui vira link direto (sem sub-itens/hub).
export const PAGE_URLS: Record<string, string> = {
  cadastro_atributos: "/cadastro/atributos",
  cadastro_colaboradores: "/cadastro/colaboradores",
  cadastro_servico: "/cadastro/servico",
  cadastro_tecidos: "/cadastro/tecidos",
  cadastro_aviamentos: "/cadastro/aviamentos",
  cadastro_etiquetas: "/cadastro/etiquetas",
  cadastro_destinos: "/cadastro/destinos",
  cadastro_lojas: "/cadastro/lojas",
  entrada_oc_tecido: "/entrada-saida/oc-tecido",
  entrada_alertas_tecido: "/entrada-saida/alertas-tecido",
  entrada_oc_p_acabado: "/entrada-saida/oc-p-acabado",
  entrada_oc_p_importado: "/entrada-saida/oc-p-importado",
  entrada_oc_aviamento: "/entrada-saida/oc-aviamento",
  entrada_oc_insumo: "/entrada-saida/oc-insumo",
  entrada_os_tecido: "/entrada-saida/os-tecido",
  entrada_os_aviamento: "/entrada-saida/os-aviamento",
  criacao_plan_tecido: "/criacao/plan-tecido",
  criacao_produto_acabado: "/criacao/produto-acabado",
  criacao_produto_importado: "/criacao/produto-importado",
  criacao_planejamento: "/criacao/planejamento",
  criacao_desenvolvimento: "/criacao/desenvolvimento",
  criacao_armario: "/criacao/armario",
  producao_explosao: "/entrada-saida/explosao",
  // PCP virou hub multi-página (Serviços + Etapas, gate `etapas_pl`) — Serviços/Etapas entram em
  // PAGE_URLS como cards do hub / sub-itens da sidebar, igual às demais páginas de setor.
  // Oficina e CAD são acessados dentro de outras telas — também sem item próprio na navegação.
  producao_terceirizados: "/pcp/servicos",
  producao_cq_pcp: "/pcp/cq", // CQ do PCP (medidas da peça; chave PRÓPRIA, NÃO é o `producao_cq` abaixo, que é a "Expedição")
  producao_etapas: "/pcp/etapas",
  producao_cq: "/expedicao/cq",
  producao_direcionamento: "/expedicao/direcionamento",
  producao_lancamentos: "/expedicao/lancamentos",
};

// Ícone por página (bloquinhos do hub). Sem entrada = usa o ícone do módulo (fallback no SectionHub).
export const PAGE_ICONS: Record<string, LucideIcon> = {
  cadastro_atributos: Tags,
  cadastro_colaboradores: Users,
  cadastro_servico: Building2,
  cadastro_tecidos: Layers,
  cadastro_aviamentos: Boxes,
  cadastro_etiquetas: Tag,
  cadastro_destinos: MapPin,
  cadastro_lojas: Store,
  producao_explosao: Scissors,
  entrada_oc_tecido: ShoppingCart,
  entrada_alertas_tecido: AlertTriangle,
  entrada_oc_p_acabado: ShoppingCart,
  entrada_oc_p_importado: ShoppingCart,
  entrada_oc_aviamento: ShoppingCart,
  entrada_oc_insumo: ShoppingCart,
  entrada_os_tecido: FileText,
  entrada_os_aviamento: FileText,
  criacao_plan_tecido: Layers,
  criacao_produto_acabado: Package,
  criacao_produto_importado: Package,
  criacao_planejamento: ClipboardList,
  criacao_desenvolvimento: Hammer,
  criacao_armario: LayoutGrid,
  producao_terceirizados: Factory,
  producao_cq_pcp: Ruler,
  producao_etapas: ListChecks,
  producao_cq: CheckCircle2,
  producao_direcionamento: Split,
  producao_lancamentos: Rocket,
};

// Links extras do menu/hub de um módulo que NÃO têm URL em `PAGE_URLS`: a página existe no catálogo de permissões, mas o item do menu e o card do hub vêm daqui. Quem vê é decidido pela
// permissão da página `pageKey`. O Mural (dez/2026) tem página PRÓPRIA no catálogo (`criacao_mural`, ver `@/lib/mural/permissoes`): quem tem só o Planejamento de Produto NÃO o vê no menu.
// Por isso o Mural NÃO entra em `PAGE_URLS` (entrando, viraria também sub-item e card automáticos, e o link apareceria duas vezes).
export type LinkExtra = {
  modulo: string;
  key: string;
  label: string;
  description: string;
  url: string;
  pageKey: string;
  icon: LucideIcon;
  /** Depois de qual página da lista o link entra (a posição NO MENU, não a permissão). Sem ele vale `pageKey`. O Mural tem página própria no catálogo mas nenhuma URL em `PAGE_URLS`, então `pageKey` nunca está na lista: sem `depoisDe` ele cairia no fim. */
  depoisDe?: string;
  /** Só abre no computador e no tablet (não é celular: `useEhCelular` = toque + sem hover + menor lado da tela < 600 px): no celular o link some do menu e do hub (decisão do dono, 22/dez: o Mural não existe no celular). */
  soComputador?: boolean;
};

export const LINKS_EXTRAS: LinkExtra[] = [
  { modulo: "criacao", key: "mural", label: "Mural", description: "A coleção como na parede: peças por lançamento e tecido.", url: "/criacao/mural", pageKey: "criacao_mural", depoisDe: "criacao_planejamento", icon: LayoutGrid, soComputador: true },
];

/** As páginas do catálogo cujo ÚNICO destino é um link `soComputador` (hoje `criacao_mural`): não contam como tela para quem está no celular (`moduloTemTelaNoCelular`). */
export const CHAVES_SO_COMPUTADOR: ReadonlySet<string> = new Set(LINKS_EXTRAS.filter((l) => l.soComputador).map((l) => l.pageKey));

/**
 * Links extras do módulo que o usuário pode ver. `pode` é a MESMA regra de visibilidade que quem chama já usa para as páginas do catálogo. `celular` (`useEhCelular()`: toque + sem hover + menor lado da tela < 600 px, não a largura da janela): os links `soComputador` (o Mural)
 * ficam de fora. Sem o 3º argumento vale o computador.
 */
export function linksExtrasVisiveis(modulo: string, pode: (pageKey: string) => boolean, celular: boolean = false): LinkExtra[] {
  return LINKS_EXTRAS.filter((l) => l.modulo === modulo && pode(l.pageKey) && !(celular && l.soComputador));
}

/**
 * O módulo tem alguma tela que abre no CELULAR para quem pode `podeVer`? Ignora as páginas `soEdicao` (permissão sem tela) e as de `CHAVES_SO_COMPUTADOR` (o Mural): quem só tem o Mural não ganha o atalho de
 * "Estilo & Engenharia" na Home do celular, que cairia num índice vazio. Usado no filtro `atalhosMobile` de `HomeLogado`.
 */
export function moduloTemTelaNoCelular(mod: ModuleDef, podeVer: (pageKey: string) => boolean): boolean {
  return mod.pages.some((p) => !p.soEdicao && !CHAVES_SO_COMPUTADOR.has(p.key) && podeVer(p.key));
}

// ── Badges de pendência por PÁGINA (RPC sidebar_badges) — SSOT sidebar + hubs de setor ──
// Cores AA sobre navy E card claro: âmbar/azul com TEXTO ESCURO; vermelho red-600.
export const BADGE_CLS: Record<string, string> = {
  criacao_planejamento: "bg-sky-300 text-sky-950",
  entrada_alertas_tecido: "bg-amber-400 text-amber-950",
  entrada_oc_tecido: "bg-red-600 text-white",
  entrada_oc_aviamento: "bg-red-600 text-white",
  entrada_oc_insumo: "bg-red-600 text-white",
  entrada_oc_p_acabado: "bg-red-600 text-white",
  entrada_oc_p_importado: "bg-red-600 text-white",
  otb_divergencia: "bg-red-600 text-white",
  producao_terceirizados: "bg-red-600 text-white",
  producao_cq: "bg-red-600 text-white",
  producao_direcionamento: "bg-red-600 text-white",
};

/** Contadores da RPC sidebar_badges mapeados por KEY de página (mesma fonte p/ sidebar e hubs). */
export function pageBadgeCounts(b?: Record<string, number>): Record<string, number> {
  const n = (k: string) => Number(b?.[k] ?? 0);
  return {
    criacao_planejamento: n("prontos_lancar"),
    entrada_alertas_tecido: n("alertas_tecido"),
    entrada_oc_tecido: n("oc_tecido_atrasada"),
    entrada_oc_aviamento: n("oc_aviamento_atrasada"),
    entrada_oc_insumo: n("oc_etiqueta_atrasada"),
    entrada_oc_p_acabado: n("oc_p_acabado_atrasada"),
    entrada_oc_p_importado: n("oc_importado_atrasada"),
    otb_divergencia: n("otb_divergencia"),
    producao_terceirizados: n("erro_terceirizados"),
    producao_cq: n("erro_cq"),
    producao_direcionamento: n("erro_direcionamento"),
  };
}

/** Frase da "linha viva" nos cards dos hubs (laudo do time: hub deixa de ser mudo de estado). */
export function badgeViva(key: string, n: number): string | null {
  if (n <= 0) return null;
  const um = n === 1;
  switch (key) {
    case "criacao_planejamento": return `${n} pronto${um ? "" : "s"} p/ lançar`;
    case "entrada_alertas_tecido": return `${n} alerta${um ? "" : "s"} pendente${um ? "" : "s"}`;
    case "entrada_oc_tecido":
    case "entrada_oc_aviamento":
    case "entrada_oc_insumo":
    case "entrada_oc_p_acabado":
    case "entrada_oc_p_importado": return `${n} OC${um ? "" : "s"} atrasada${um ? "" : "s"}`;
    case "producao_cq": return `${n} erro${um ? "" : "s"} de CQ`;
    case "producao_direcionamento": return `${n} erro${um ? "" : "s"} de direcionamento`;
    case "producao_terceirizados": return `${n} erro${um ? "" : "s"} em serviços`;
    default: return null;
  }
}
