import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hammer, ImageIcon, ChevronRight, ChevronDown, ChevronsDownUp, ChevronsUpDown, Check, X, AlertTriangle, Tag, Zap, Hand, Pin, ArrowRight } from "lucide-react";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { comRotuloColecaoLista } from "@/lib/colecao-rotulo";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { opcoesLancamentoComValores } from "@/lib/lancamentos-opcoes";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { DEFAULT_STATUSES, type KanbanStatus, normalizeKanbanStatuses } from "@/lib/kanban-status";
import { requisitosOk, requisitosEfetivos, type Condicao } from "@/lib/kanban-condicoes";
import { lerRevendaConfig, revendaColunaPermitida, revendaRequisitos } from "@/lib/revenda-config";
import { ehOrigemComprada, normalizarOrigem, rotuloOrigem, rotuloOrigemLane } from "@/lib/origem";
import { useKanbanConfig } from "@/hooks/useKanbanConfig";
import { boardDaLoja, type Derivacao, type DestinoDrop } from "@/lib/kanban-auto";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import { obrigDecidivel, OBRIG_VAZIA } from "@/lib/obrigatorios/gate";
import { derivarComObrig, destinoDropComObrig, limiteDoModelo, moverDiretoPermitido, type ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import type { CardFresco, ClienteFresco } from "@/lib/obrigatorios/leitura-fresca-card";
import { confirmarBloqueioDoSolte, lerFrescoDoCard, recontaChaveDesligada, recontaChaveLigada } from "@/lib/obrigatorios/quadro-fresco";
import {
  dropBloqueado, modoColuna, notaMoverPara, proximaFalta, rotuloModoColuna, subtituloColuna, textoFaixaDrop, textoParaSairDaEtapa, textoPreenchaAntes, toastDoMover,
  type ModoColuna,
} from "@/lib/kanban-auto-ui";
import { kanbanMover } from "@/lib/kanban-auto-rpc";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ModeloDetailPanel } from "@/components/desenvolvimento/ModeloDetailPanel";
import { PlanejamentoDetail } from "@/components/planejamento/PlanejamentoDetail";
import { ImagePreview } from "@/components/shared/ImagePreview";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { FilterButton, SearchToggle, AgrupamentoButton } from "@/components/shared/filters";
import { useCursorTip } from "@/components/shared/CursorTip";
import { useSort } from "@/components/shared/sort";
import { useFilterState } from "@/hooks/useFilterState";
import { OPCOES_LACRADO, OPCOES_STATUS_FILTRO, opcoesMolde, passaStatusLacradoMolde } from "@/lib/filtros-status-lacrado-molde";
import { bordaCardLacrado } from "@/components/planejamento/modelo-shared";
import { colunasVisiveis } from "@/lib/kanban-colunas-visiveis";
import { useAgrupamentoState } from "@/hooks/useAgrupamentoState";


import { RequirePermission } from "@/components/RequirePermission";

// R7 (dono 05/out, P-48 A de volta): o card do kanban abre o MESMO Sheet do Planejamento (`PlanejamentoDetail`), único
// editor do card; a trava por seção pelas 2 permissões vale ("nem ganha nem perde"). O Sheet antigo (`ModeloDetailPanel`
// só leitura, F5a de 28/set) fica OCULTO atrás da chave — NÃO apagar (faxina depois).
const SHEET_DEV_SOMENTE_LEITURA = false;

export const Route = createFileRoute("/_authenticated/criacao/desenvolvimento")({
  component: () => (
    <RequirePermission page="criacao_desenvolvimento">
      <DesenvolvimentoPage />
    </RequirePermission>
  ),
});

type Opt = { id: string; nome: string };

type Modelo = {
  id: string;
  nome: string | null;
  ref: string | null;
  ref_auto: string | null;
  versao: number | null;
  estilista_id: string | null;
  modelista_id: string | null;
  piloteiro1_id: string | null;
  piloteiro2_id: string | null;
  piloteiro3_id: string | null;
  colecao: string | null;
  subcolecao: string | null;
  semana: string | null;
  mes_id: string | null;
  ano_id: string | null;
  categoria_principal_id: string | null;
  subcategoria1_id: string | null;
  linha_id: string | null;
  status_desenvolvimento: string | null;
  // Status do Planejamento (4 opções; NULL = Em planejamento), Lacrado (Sim/Não; NULL = Não) e Molde (texto livre): só alimentam os filtros novos (dez/2026).
  status_planejamento: string | null;
  lacrado: boolean | null;
  molde: string | null;
  fotos_modelo: string[] | null;
  desenho_tecnico_url: string | null;
  croqui_url: string | null;
  fotos_referencia: string[] | null;
  enviado_cad: boolean | null;
  // `modelos.lancado` — fonte única de "Lançado". Quando true, o card sai do fluxo normal e vai
  // SÓ pra coluna terminal sintética "Lançado" (derivada; volta ao fluxo se reverter a false).
  lancado: boolean | null;
  origem: string | null;
  // `#Erro` por etapa (jsonb). A chave 'kanban' é acesa pela regressão automática (Fase 2):
  // um requisito de etapa anterior caiu e o card VOLTOU pra coluna que o exige.
  revisao_pendente: Record<string, boolean> | null;
  cad: { enviado_corte: boolean | null }[] | null;
  created_at: string | null;
};

// Coluna terminal SINTÉTICA "Lançado" (pedido #2, kanban coluna terminal). NÃO faz parte de
// `statusKanban`/`tenant_config.status_kanban` (então é ineditável pelo usuário E imune ao
// recolher/expandir-todas, que só itera `statusKanban`). Renderizada por ÚLTIMO, sempre colapsada
// por default, com estado de colapso PRÓPRIO. Recebe os cards com `modelos.lancado===true`
// (bucketing em `byStatus`). Cor = tom semântico success (§Q9/§R — token, nunca hex/hsl solto).
const TERMINAL_DEV = { key: "__lancado__", label: "Lançado", color: "var(--tone-success-fg)" };

const SORT_FIELDS = [
  { key: "nome", label: "Nome" },
  { key: "ref", label: "REF" },
  { key: "versao", label: "Versão" },
  { key: "created_at", label: "Data" },
] as const;

// Agrupamento combinável DENTRO de cada coluna de status (mesmo padrão do Planejamento). Por
// enquanto só "tecido"; adicionar dimensão = +splitter + +item no AgrupamentoButton. Persiste
// os agrupamentos ativos (lista) por usuário no banco (segue o dispositivo) via
// `useAgrupamentoState`. A chave legada de localStorage "desenv-groupby" é migrada 1×/usuário
// pelo próprio `useUiPrefs` (seed idempotente — só se o banco ainda não tiver a pref).

function useOpts(table: string, key = "nome") {
  return useQuery({
    queryKey: ["opt", table, key],
    queryFn: async () => {
      const { data, error } = await supabase.from(table as any).select(`id, ${key}`).order(table === "meses" ? "ordem" : key);
      if (error) throw error;
      return (data ?? []).map((r: any) => ({ id: r.id, nome: r[key] })) as Opt[];
    },
  });
}

function useColaboradoresByTipo(tipo: string) {
  return useQuery({
    queryKey: ["colab", tipo],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("colaboradores")
        .select("id, nome")
        .eq("tipo", tipo)
        .order("nome");
      if (error) throw error;
      return (data ?? []) as Opt[];
    },
  });
}

function DesenvolvimentoPage() {
  const qc = useQueryClient();
  const { canEdit } = useAuth();
  const tenantId = useActiveTenantId();
  const editable = canEdit("criacao_desenvolvimento");
  const [search, setSearch] = useState("");
  const [fEstilista, setFEstilista] = useFilterState("desenvolvimento", "Estilista", []);
  const [fModelista, setFModelista] = useFilterState("desenvolvimento", "Modelista", []);
  const [fPiloteiro, setFPiloteiro] = useFilterState("desenvolvimento", "Piloteiro", []);
  const [fSemana, setFSemana] = useFilterState("desenvolvimento", "Lançamento nº", []);
  const { lista: lancamentos } = useLancamentoOpcoes(); // Lançamento configurável: filtra pelo NÚMERO gravado, mostra o NOME
  const [fMes, setFMes] = useFilterState("desenvolvimento", "Mês", []);
  const [fAno, setFAno] = useFilterState("desenvolvimento", "Ano", []);
  const [fColecao, setFColecao] = useFilterState("desenvolvimento", "Coleção", []);
  const [fSubcolecao, setFSubcolecao] = useFilterState("desenvolvimento", "Subcoleção", []);
  const [fCat, setFCat] = useFilterState("desenvolvimento", "Categoria", []);
  const [fSub1, setFSub1] = useFilterState("desenvolvimento", "Subcategoria", []);
  const [fStatus, setFStatus] = useFilterState("desenvolvimento", "Status", []);
  const [fCad, setFCad] = useFilterState("desenvolvimento", "Explosão", []);
  // "Status" desta tela é a COLUNA DO KANBAN; o status do Planejamento tem nome próprio (o estado persistido é por rótulo).
  const [fStatusPlan, setFStatusPlan] = useFilterState("desenvolvimento", "Status (Planejamento)", []);
  const [fLacrado, setFLacrado] = useFilterState("desenvolvimento", "Lacrado", []);
  const [fMolde, setFMolde] = useFilterState("desenvolvimento", "Molde", []);
  const [fGrupo, setFGrupo] = useFilterState("desenvolvimento", "Grupo", []);
  const [fOrigem, setFOrigem] = useFilterState("desenvolvimento", "Origem", []);
  // F6 Fluxo 1 (A2): filtro de Etapas esconde colunas do kanban (individual; vazio = todas).
  const [fEtapas, setFEtapas] = useFilterState("desenvolvimento", "Etapas", []);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  // "Reprovado" nasce colapsada já no PRIMEIRO paint (lazy init contra DEFAULT_STATUSES, que
  // contém a key) — evita o flash-de-1-frame de um seed em useEffect pós-paint. O effect abaixo
  // é só rede de segurança p/ tenant cujo status_kanban resolvido traga "reprovado" fora do default.
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    DEFAULT_STATUSES.some((s) => s.key === "reprovado") ? new Set(["reprovado"]) : new Set(),
  );
  // "tocou no colapso" = o usuário mexeu (por coluna ou pelo botão global) → para de re-semear
  // o default (coluna Reprovado nasce colapsada — pedido #1, kanban coluna terminal, ago/2026).
  const collapsedTocadoRef = useRef(false);
  // Colapso da coluna terminal sintética "Lançado": estado LOCAL e self-contained (default
  // colapsada). FORA do `collapsed`/`toggleAll` (que só iteram `statusKanban`), então "expandir
  // todas" nunca a abre — só o botão próprio dela a alterna.
  const [terminalAberta, setTerminalAberta] = useState(false);
  // Popover do botão único "Recolher/Expandir" (junta colunas + tecidos p/ ocupar menos espaço).
  const [recolherOpen, setRecolherOpen] = useState(false);
  // Agrupamento combinável (igual Planejamento) DENTRO de cada status. Tecido default ON; Origem opt-in.
  const agrup = useAgrupamentoState("desenvolvimento", ["tecido"]);
  const groupByTecido = agrup.isOn("tecido");
  const toggleTecido = () => agrup.toggle("tecido", !groupByTecido);
  const groupByOrigem = agrup.isOn("origem");
  // Colapso por grupo — path = "status/grupo[/subgrupo…]" (sessão, igual Planejamento).
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  // "tocou nos tecidos" = o usuário mexeu num grupo (individual ou pelo botão) → para de auto-recolher.
  const tecidosTocadoRef = useRef(false);
  const toggleGroup = (path: string) => { tecidosTocadoRef.current = true; setCollapsedGroups((prev) => {
    const n = new Set(prev); n.has(path) ? n.delete(path) : n.add(path); return n;
  }); };
  const toggleCollapse = (key: string) => {
    collapsedTocadoRef.current = true;
    setCollapsed((prev) => {
      const n = new Set(prev);
      n.has(key) ? n.delete(key) : n.add(key);
      return n;
    });
  };
  const [openId, setOpenId] = useState<string | null>(null);

  const { data: estilistas = [] } = useColaboradoresByTipo("estilista");
  const { data: modelistas = [] } = useColaboradoresByTipo("modelista");
  const { data: piloteiros = [] } = useColaboradoresByTipo("piloteiro");
  const { data: meses = [] } = useOpts("meses", "mes");
  const { data: anos = [] } = useOpts("anos", "ano");
  const { data: grupos = [] } = useOpts("grupos_produto");
  const { data: categorias = [] } = useQuery({
    queryKey: ["opt", "categorias_produto", "com-grupo"],
    queryFn: async () => {
      const { data, error } = await supabase.from("categorias_produto").select("id, nome, grupo_id").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string; grupo_id: string | null }[];
    },
  });
  const { data: sub1Opts = [] } = useQuery({
    queryKey: ["opt", "subcategorias1_produto"],
    queryFn: async () => {
      const { data, error } = await supabase.from("subcategorias1_produto").select("id, nome, categoria_id").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string; categoria_id: string | null }[];
    },
  });

  const { data: statusKanban = DEFAULT_STATUSES } = useQuery({
    queryKey: ["tenant-status-kanban", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tenant_config")
        .select("status_kanban")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      if (error) throw error;
      return normalizeKanbanStatuses(data?.status_kanban);
    },
  });
  // Colunas visíveis no quadro (filtro "Etapas"). A coluna terminal TERMINAL_DEV fica FORA do filtro.
  const colunasKanban = colunasVisiveis(statusKanban, fEtapas);
  // A3b (dono 11/nov): o filtro de Etapas só LISTA as colunas do MEIO — a 1ª e a última do board
  // (entrada/saída do fluxo) ficam SEMPRE visíveis (ver `colunasVisiveis`), então não faz sentido
  // oferecê-las para marcar/desmarcar. Board de ≤2 colunas: nada filtrável (todas são terminais).
  const opcoesFiltroEtapas = useMemo(
    () => statusKanban.slice(1, -1).map((s) => ({ id: s.key, nome: s.label })),
    [statusKanban],
  );

  // Requisitos de entrada por status (motor de regras) + condições satisfeitas por modelo.
  const { data: kanbanReqCfg = { requisitos: {}, excecoes: {} } } = useQuery({
    queryKey: ["tenant-kanban-requisitos", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data } = await supabase.from("tenant_config").select("kanban_requisitos, kanban_requisitos_excecoes").eq("tenant_id", tenantId).maybeSingle();
      return {
        requisitos: ((data as any)?.kanban_requisitos ?? {}) as Record<string, string[]>,
        // Exceções da CASCATA: herdados que o admin desligou por etapa (com alerta). Vazio = cascata pura.
        excecoes: ((data as any)?.kanban_requisitos_excecoes ?? {}) as Record<string, string[]>,
      };
    },
  });
  const kanbanRequisitos = kanbanReqCfg.requisitos;
  const kanbanExcecoes = kanbanReqCfg.excecoes;

  // Config de REVENDA por loja (colunas permitidas + requisitos próprios) — só afeta cards
  // `origem==='revenda'`. `lerRevendaConfig` tolera as 3 chaves faltando (fallbacks documentados).
  const { data: revendaCfgRaw } = useQuery({
    queryKey: ["tenant-revenda-config", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data } = await supabase
        .from("tenant_config")
        .select("revenda_kanban_colunas, revenda_kanban_requisitos")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      return data;
    },
  });
  const revendaCfg = useMemo(() => lerRevendaConfig(revendaCfgRaw), [revendaCfgRaw]);
  // KANBAN AUTOMÁTICO (F2). Chave por loja (`tenant_config.kanban_automatico`). DESLIGADA = todo o caminho
  // abaixo é o de hoje (podeEntrar + updateStatus). LIGADA = a tabela única de arraste (`destinoDrop`, espelho
  // do SQL) dá a DICA e a RPC `kanban_mover` DECIDE (o servidor é a autoridade: as condições aqui podem
  // estar velhas). Sem a F1 aplicada o hook devolve ligado=false.
  const { cfg: kanbanCfg, ligado: kanbanAuto, carregando: kanbanCfgCarregando, isError: kanbanCfgErro } = useKanbanConfig();

  // P-48 A: salvar/fechar o Sheet do Planejamento aberto por cima do kanban — refaz o que o quadro lê (cards, condições do
  // arraste, selo de M.O., tecido do agrupamento) e a lista do Planejamento (mesmo card, outra tela).
  const invalidarQuadro = () => {
    qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
    qc.invalidateQueries({ queryKey: ["desenv-condicoes"] });
    qc.invalidateQueries({ queryKey: ["desenv-mo-resumo"] });
    qc.invalidateQueries({ queryKey: ["desenv-modelo-tecidos"] });
    qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
  };

  const { data: modelos = [] } = useQuery({
    queryKey: ["modelos-desenvolvimento"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelos")
        .select("id, nome, ref, ref_auto, versao, estilista_id, modelista_id, piloteiro1_id, piloteiro2_id, piloteiro3_id, colecao, colecao_id, subcolecao, semana, mes_id, ano_id, categoria_principal_id, subcategoria1_id, linha_id, status_desenvolvimento, status_planejamento, lacrado, molde, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, enviado_cad, lancado, origem, revisao_pendente, cad(enviado_corte), created_at, colecoes(nome)")
        .eq("ordem_criacao_enviada", true)
        .order("created_at", { ascending: false });
      if (error) throw error;
      // [modularidade R11] `colecao` = rótulo (nome do OTB, senão o texto): filtro/opções/exibição veem o card só-id.
      return comRotuloColecaoLista((data ?? []) as unknown as Modelo[]);
    },
  });

  // Tecido PRINCIPAL por modelo (1º bloco tipo='tecido', menor numero) — p/ agrupar por tecido.
  const { data: modeloTecidos = [] } = useQuery({
    queryKey: ["desenv-modelo-tecidos", tenantId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelo_tecidos")
        .select("modelo_id, numero, artigos:artigo_id(nome)")
        .eq("tipo", "tecido")
        .order("numero");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const tecidoPrincipalMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of modeloTecidos) {
      const nome = Array.isArray(r.artigos) ? r.artigos[0]?.nome : r.artigos?.nome;
      if (nome && !m.has(r.modelo_id)) m.set(r.modelo_id, nome); // ordenado por numero → 1º é o principal
    }
    return m;
  }, [modeloTecidos]);

  const modeloIdsAll = useMemo(() => modelos.map((m) => m.id).sort(), [modelos]);
  const {
    data: condicoesMap = {}, isSuccess: condicoesProntas, isFetched: condicoesFetched, isPending: condicoesPending, isError: condicoesErro,
  } = useQuery({
    queryKey: ["desenv-condicoes", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("avaliar_condicoes_kanban" as any, { _ids: modeloIdsAll });
      if (error) throw error;
      return (data ?? {}) as Record<string, Record<string, boolean>>;
    },
  });
  // Com a chave ligada, se `avaliar_condicoes_kanban` der erro, `isSuccess` fica false PARA SEMPRE
  // (React Query não marca sucesso numa tentativa com erro) — sem isso, o board ficaria só-leitura
  // silenciosamente. `condicoesResolvida` = a busca terminou (sucesso ou erro, via isFetched+!isPending),
  // usada só p/ decidir quando mostrar o aviso de erro; `condicoesProntas` (isSuccess) segue sendo o
  // sinal de "dados confiáveis" p/ M1 (próxima falta) e para liberar mover.
  const condicoesResolvida = condicoesFetched && !condicoesPending;
  // Estado da MO por serviço (badge do card) — derivado de `modelo_mo_resumo.estado`
  // (aprovada|pendente|reprovada|sem_servico). O flag cru custo_terceirizados_aprovado virou
  // boolean DERIVADO: false = pendente OU reprovada, então o badge antigo pintava PENDENTE de
  // vermelho ("reprovado"). A RPC mascara p/ quem não vê custos ({} → sem badge).
  const { data: moEstadoMap = {} } = useQuery({
    queryKey: ["desenv-mo-resumo", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("modelo_mo_resumo" as any, { _ids: modeloIdsAll });
      if (error) throw error;
      const src = (data ?? {}) as Record<string, { estado: string }>;
      const m: Record<string, string> = {};
      for (const [id, v] of Object.entries(src)) if (v?.estado) m[id] = v.estado;
      return m;
    },
  });
  // Ordem das colunas do board (SSOT `status_kanban`) — base da CASCATA de requisitos.
  const ordemColunas = useMemo(() => statusKanban.map((s) => s.key), [statusKanban]);
  // Um card pode ENTRAR no status? (requisitos EFETIVOS do status ⊆ condições satisfeitas do modelo)
  // CASCATA (set/2026): p/ o fluxo INTERNO, entrar na etapa N exige os requisitos de TODAS as etapas
  // anteriores (ordem do board) + os próprios (menos exceções da etapa) — via `requisitosEfetivos`.
  // Assim o card não pula da etapa 1 pra 5 sem cumprir 2/3/4. COMPRADO (revenda/importado) usa a
  // config compartilhada de comprado (coluna fora de `revenda_kanban_colunas` = BLOQUEADA; requisitos
  // de `revenda_kanban_requisitos`), SEM cascata — fluxo próprio, intocado.
  const podeEntrar = (modeloId: string, statusKey: string) => {
    const m = modelos.find((x) => x.id === modeloId);
    if (ehOrigemComprada(m?.origem)) {
      if (!revendaColunaPermitida(revendaCfg, statusKey)) {
        return { ok: false, faltando: [{ key: "__revenda_coluna", label: "fora do fluxo de comprado", modulo: "desenvolvimento" }] as Condicao[] };
      }
      return requisitosOk(revendaRequisitos(revendaCfg, statusKey), (condicoesMap as any)[modeloId] ?? {});
    }
    const efetivos = requisitosEfetivos(statusKey, ordemColunas, kanbanRequisitos, kanbanExcecoes);
    return requisitosOk(efetivos, (condicoesMap as any)[modeloId] ?? {});
  };

  // ── Chave LIGADA (F2): helpers. Cards do board têm ordem_criacao_enviada=true (filtro da query). ──
  const kanbanBoardKeys = useMemo(() => boardDaLoja(kanbanCfg).map((c) => c.key), [kanbanCfg]);
  // Campos obrigatórios (D9): o limite do card entra na faixa do arraste, no "Mover para…" e no solte. Só decide com a config PRONTA (sem erro) e as condições carregadas;
  // senão `OBRIG_VAZIA` = a conta de hoje (a tela nunca recusa o que o banco aceitaria: o banco decide).
  const obrigEstado = useObrigConfig(tenantId);
  const obrigQuadro = condicoesProntas ? obrigDecidivel(obrigEstado) : OBRIG_VAZIA;
  const modeloKanban = (m: Modelo): ModeloObrig => ({
    origem: m.origem, status_desenvolvimento: m.status_desenvolvimento, ordem_criacao_enviada: true, lancado: m.lancado, status_planejamento: m.status_planejamento,
  });
  const condDe = (id: string) => (condicoesMap as Record<string, Record<string, boolean>>)[id] ?? {};
  const derivacaoAuto = (m: Modelo): Derivacao => derivarComObrig(modeloKanban(m), kanbanCfg, obrigQuadro, condDe(m.id));
  const destinoAuto = (m: Modelo, para: string): DestinoDrop => destinoDropComObrig(modeloKanban(m), kanbanCfg, obrigQuadro, condDe(m.id), para);
  // Chave DESLIGADA: o card cabe até o limite? (≡ o gatilho da gravação direta, que recusaria além dele)
  const diretoAuto = (m: Modelo, para: string) => moverDiretoPermitido(modeloKanban(m), kanbanCfg, obrigQuadro, condDe(m.id), para);
  // Cabeçalho mostra o modo do fluxo INTERNO (board + kanban_requisitos); o card de revenda leva a derivação dele.
  const modoDaColuna = (key: string): ModoColuna | null =>
    kanbanAuto ? modoColuna(key, kanbanBoardKeys, kanbanCfg.kanban_requisitos) : null;
  const infoAutoDoCard = (m: Modelo) => {
    if (!kanbanAuto) return undefined;
    const d = derivacaoAuto(m);
    // Antes das condições carregarem (ou ao entrar/sair um card, quando a queryKey muda e não
    // mantém dados anteriores), `condicoesMap` fica temporariamente {} — toda condição pareceria
    // "false" e a "próx.: falta X" mentiria por um instante. Só mostra a próxima falta depois que
    // as condições resolveram; `fixado` não depende delas (é sobre status manual).
    // Campos obrigatórios: o limite do card entra no selo (com o limite na última coluna a derivação não carrega o campo que falta)
    return { fixado: d.fixado, proxima: condicoesProntas ? proximaFalta(d, limiteDoModelo(modeloKanban(m), kanbanCfg, obrigQuadro, condDe(m.id))) : null };
  };
  // Médio 2 (revisão final Opus): enquanto a CHAVE não foi lida com sucesso (carregando OU erro), o
  // quadro trata como se estivesse desligada (`kanbanAuto=false`, config vazia) — mas ela pode estar
  // LIGADA de verdade no servidor. Sem travar aqui, um arraste nessa janela cairia no caminho de HOJE
  // (`podeEntrar`/`updateStatus`), que a RPC do servidor nem sempre aceita (ou aceita sem as travas
  // visuais da chave ligada) — trava tudo até a leitura confirmar (sucesso ou erro). Com a chave
  // DESLIGADA e JÁ LIDA, o comportamento é IDÊNTICO ao de hoje (`kanbanCfgCarregando`/`kanbanCfgErro`
  // ficam false depois do 1º fetch bem-sucedido, então esta condição não muda nada pra quem nunca
  // ligou a chave).
  const kanbanChaveIndeterminada = kanbanCfgCarregando || kanbanCfgErro;
  // Com a chave ligada, arrastar/"Mover para…" só depois das condições carregarem (senão a dica mentiria).
  const podeMover = editable && !kanbanChaveIndeterminada && (!kanbanAuto || condicoesProntas);

  const colecoes = useMemo(() => {
    const s = new Set<string>();
    modelos.forEach((m) => m.colecao && s.add(m.colecao));
    return Array.from(s).sort();
  }, [modelos]);

  const subcolecoes = useMemo(() => {
    const s = new Set<string>();
    modelos.forEach((m) => m.subcolecao && s.add(m.subcolecao));
    return Array.from(s).sort();
  }, [modelos]);

  const statusKeySet = useMemo(() => new Set(statusKanban.map((s) => s.key)), [statusKanban]);
  const firstStatusKey = statusKanban[0]?.key;

  const catGrupoMap = Object.fromEntries(categorias.map((c) => [c.id, c.grupo_id]));
  // CASCATA Grupo→Categoria (idêntica ao padrão do Planejamento): opções de Categoria = união
  // dos grupos marcados (nenhum grupo marcado = todas). A poda de fCat mora no useEffect abaixo.
  const categoriasFiltradasPorGrupo = useMemo(
    () => (fGrupo.length ? categorias.filter((c) => c.grupo_id && fGrupo.includes(c.grupo_id)) : categorias),
    [categorias, fGrupo]
  );
  useEffect(() => {
    const validos = new Set(categoriasFiltradasPorGrupo.map((c) => c.id));
    const podado = fCat.filter((id) => validos.has(id));
    if (podado.length !== fCat.length) setFCat(podado); // guarda: só grava/re-renderiza se podou algo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoriasFiltradasPorGrupo]);

  const filtered = modelos.filter((m) => {
    // Lupa casa por nome OU REF (ref/ref_auto — mesma normalização do nome, sem accent-fold).
    if (search) {
      const q = search.toLowerCase();
      const okNome = (m.nome ?? "").toLowerCase().includes(q);
      const okRef = (m.ref ?? "").toLowerCase().includes(q);
      const okRefAuto = (m.ref_auto ?? "").toLowerCase().includes(q);
      if (!okNome && !okRef && !okRefAuto) return false;
    }
    if (fGrupo.length && !fGrupo.includes(m.categoria_principal_id ? catGrupoMap[m.categoria_principal_id] ?? "" : "")) return false;
    if (fCat.length && !fCat.includes(m.categoria_principal_id ?? "")) return false;
    if (fSubcolecao.length && !fSubcolecao.includes(m.subcolecao ?? "")) return false;
    if (fSub1.length && !fSub1.includes(m.subcategoria1_id ?? "")) return false;
    if (fStatus.length) {
      // status efetivo = a coluna onde o card cai (null/desconhecido → primeira)
      const eff = m.status_desenvolvimento && statusKeySet.has(m.status_desenvolvimento)
        ? m.status_desenvolvimento
        : firstStatusKey;
      if (!fStatus.includes(eff ?? "")) return false;
    }
    const naExplosao = !!m.enviado_cad && !m.cad?.[0]?.enviado_corte;
    if (fCad.length) {
      const cadKey = naExplosao ? "enviado" : "nao";
      if (!fCad.includes(cadKey)) return false;
    }
    // Status (Planejamento) / Lacrado / Molde: regra única de `@/lib/filtros-status-lacrado-molde` (a mesma da lista do Planejamento).
    if (!passaStatusLacradoMolde(m, { status: fStatusPlan, lacrado: fLacrado, molde: fMolde })) return false;
    if (fEstilista.length && !fEstilista.includes(m.estilista_id ?? "")) return false;
    if (fModelista.length && !fModelista.includes(m.modelista_id ?? "")) return false;
    // Piloteiro casa em piloteiro1/2/3_id — OR sobre os 3 campos. Multi = "nenhum dos 3 está entre os selecionados".
    if (fPiloteiro.length &&
      ![m.piloteiro1_id, m.piloteiro2_id, m.piloteiro3_id].some((id) => id && fPiloteiro.includes(id))) return false;
    if (fSemana.length && !fSemana.includes(m.semana ?? "")) return false;
    if (fMes.length && !fMes.includes(m.mes_id ?? "")) return false;
    if (fAno.length && !fAno.includes(m.ano_id ?? "")) return false;
    if (fColecao.length && !fColecao.includes(m.colecao ?? "")) return false;
    if (fOrigem.length && !fOrigem.includes(m.origem ?? "interno")) return false;
    return true;
  });

  const estMap = Object.fromEntries(estilistas.map((e) => [e.id, e.nome]));
  const catMap = Object.fromEntries(categorias.map((c) => [c.id, c.nome]));

  // Agrupamento aninhado (mesmo padrão do Planejamento). Splitters ativos aninham nesta ordem.
  type Split = { key: string; nome: string; items: Modelo[] };
  const byTecido = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    for (const m of items) {
      // Comprado (revenda/importado) NÃO tem tecido → agrupa pela CATEGORIA do produto (dono set/2026,
      // antes caía tudo em "Sem tecido — <Origem>"). Rótulo "<Categoria> — <Origem>" (marca de revenda),
      // "Sem categoria — <Origem>" quando falta categoria. Só quando NÃO se agrupa por Origem — aí a
      // dimensão Origem já separa e o sufixo seria redundante (evita lane repetida/vazia).
      let nome: string;
      if (ehOrigemComprada(m.origem)) {
        const cat = (m.categoria_principal_id ? catMap[m.categoria_principal_id] : null) ?? "Sem categoria";
        nome = !groupByOrigem ? `${cat} — ${rotuloOrigem(m.origem)}` : cat;
      } else {
        nome = tecidoPrincipalMap.get(m.id) ?? "Sem tecido";
      }
      const arr = map.get(nome); if (arr) arr.push(m); else map.set(nome, [m]);
    }
    // Ordem: tecidos reais (alfabético) → "Sem tecido" (interno) → comprados por categoria (alfabético).
    const ehComprado = (nome: string) => nome.endsWith(` — Revenda`) || nome.endsWith(` — Importado`);
    return Array.from(map.entries())
      .map(([nome, its]) => ({ key: nome, nome, items: its }))
      .sort((a, b) => {
        // rank: 0 tecido real · 1 "Sem tecido" interno · 2 comprado por categoria — no FIM.
        const rank = (n: string) => (ehComprado(n) ? 2 : n === "Sem tecido" ? 1 : 0);
        const ra = rank(a.nome), rb = rank(b.nome);
        if (ra !== rb) return ra - rb;
        return a.nome.localeCompare(b.nome, "pt-BR"); // dentro do mesmo rank, alfabético
      });
  };
  // Origem (interno/revenda/importado) — reusa o padrão do Planejamento. Interno (NULL/default)
  // primeiro, depois as origens compradas.
  const byOrigem = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    for (const m of items) {
      const key = normalizarOrigem(m.origem);
      const arr = map.get(key); if (arr) arr.push(m); else map.set(key, [m]);
    }
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: rotuloOrigemLane(key), items: its }))
      .sort((a, b) => (a.key === "interno" ? -1 : b.key === "interno" ? 1 : a.nome.localeCompare(b.nome, "pt-BR")));
  };
  const splitters: ((items: Modelo[]) => Split[])[] = [
    groupByOrigem ? byOrigem : null,   // eixo mais AMPLO (1º)
    groupByTecido ? byTecido : null,   // aninhado dentro
  ].filter(Boolean) as ((items: Modelo[]) => Split[])[];
  type Grupo = { key: string; nome: string; items?: Modelo[]; subgroups?: Grupo[] };
  const buildGroups = (items: Modelo[], depth: number): Grupo[] =>
    splitters[depth](items).map((g) => {
      const node: Grupo = { key: g.key, nome: g.nome };
      if (depth + 1 < splitters.length) node.subgroups = buildGroups(g.items, depth + 1);
      else node.items = g.items;
      return node;
    });
  const countLeaves = (g: Grupo): number =>
    g.items ? g.items.length : (g.subgroups ?? []).reduce((s, sg) => s + countLeaves(sg), 0);

  const renderDesktopCard = (m: Modelo) => (
    <KanbanCard
      key={m.id}
      modelo={m}
      moEstado={moEstadoMap[m.id]}
      estilistaNome={m.estilista_id ? estMap[m.estilista_id] : null}
      categoriaNome={m.categoria_principal_id ? catMap[m.categoria_principal_id] : null}
      onOpen={() => setOpenId(m.id)}
      draggable={podeMover}
      auto={infoAutoDoCard(m)}
      dragging={draggingId === m.id}
      onDragStartCard={() => setDraggingId(m.id)}
      onDragEndCard={() => setDraggingId(null)}
    />
  );
  const renderMobileCard = (m: Modelo) => {
    // "Mover para…" no mobile = o equivalente ao arraste do desktop. Já anota o que falta
    // em cada destino bloqueado (mesma regra) e o onMove reusa o gate + toast do handleDrop.
    // Coluna EFETIVA = mesma lógica do byStatus (status inválido/null cai na 1ª coluna) — assim
    // a coluna onde o card aparece nunca entra no "Mover para…".
    const effStatus = m.status_desenvolvimento && statusKeySet.has(m.status_desenvolvimento) ? m.status_desenvolvimento : firstStatusKey;
    const moverOpts = podeMover
      ? statusKanban
          .filter((s) => s.key !== effStatus)
          .map((s) => {
            if (kanbanAuto) {
              // Chave ligada: anota pela tabela única ("fixa aqui", "já cumpre", "falta N dados"…); escolher
              // um destino "bloqueado" ainda vai à RPC, que decide e responde com o toast.
              const nota = notaMoverPara(destinoAuto(m, s.key));
              return { key: s.key, label: s.label, faltando: [] as string[], nota: nota.texto, bloqueada: nota.bloqueada, desabilitada: nota.desabilitada === true, modo: modoDaColuna(s.key) };
            }
            const dir = diretoAuto(m, s.key);
            if (!dir.ok) return { key: s.key, label: s.label, faltando: [] as string[], nota: textoPreenchaAntes(dir.faltam), bloqueada: true, desabilitada: true };
            const { ok, faltando } = podeEntrar(m.id, s.key);
            return { key: s.key, label: s.label, faltando: ok ? [] : faltando.map((c) => c.label) };
          })
      : undefined;
    return (
      <MobileCard
        key={m.id}
        modelo={m}
        moEstado={moEstadoMap[m.id]}
        estilistaNome={m.estilista_id ? estMap[m.estilista_id] : null}
        categoriaNome={m.categoria_principal_id ? catMap[m.categoria_principal_id] : null}
        onOpen={() => setOpenId(m.id)}
        moverOpts={moverOpts}
        auto={infoAutoDoCard(m)}
        onMove={(statusKey) => {
          if (statusKey === effStatus) return;
          void soltarCard(m, statusKey); // o MESMO caminho do arraste do desktop (handleDrop)
        }}
      />
    );
  };
  // Render recursivo dos grupos COLAPSÁVEIS dentro de uma coluna (renderCard difere desktop/mobile).
  const renderGroups = (nodes: Grupo[], path: string, renderCard: (m: Modelo) => React.ReactNode): React.ReactNode =>
    nodes.map((g) => {
      const p = `${path}/${g.key}`;
      const collapsed = collapsedGroups.has(p);
      return (
        <div key={g.key} className="space-y-2">
          <button
            type="button"
            data-testid="kanban-grupo-toggle"
            onClick={() => toggleGroup(p)}
            className="flex w-full items-center gap-1.5 px-1 pt-1 text-left text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            {collapsed ? <ChevronRight className="h-3.5 w-3.5 shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{g.nome}</span>
            <span className="ml-auto shrink-0">{countLeaves(g)}</span>
          </button>
          {!collapsed && (g.subgroups
            ? <div className="space-y-2 border-l pl-2">{renderGroups(g.subgroups, p, renderCard)}</div>
            : <div className="space-y-2">{g.items!.map(renderCard)}</div>)}
        </div>
      );
    });

  // Ordena os cards DENTRO de cada coluna pelo campo escolhido (valor cru).
  const s = useSort(filtered, { key: "created_at", dir: "desc" });

  const byStatus = useMemo(() => {
    const map = new Map<string, Modelo[]>();
    statusKanban.forEach((s) => map.set(s.key, []));
    map.set(TERMINAL_DEV.key, []); // coluna terminal sintética "Lançado"
    const firstKey = statusKanban[0]?.key;
    s.sorted.forEach((m) => {
      // Modelo lançado (`lancado===true`) sai do fluxo normal e vai SÓ pra terminal (derivado —
      // volta ao fluxo se reverter). Feito aqui pra não vazar pra nenhuma coluna de status.
      if (m.lancado === true) { map.get(TERMINAL_DEV.key)!.push(m); return; }
      const k = m.status_desenvolvimento && map.has(m.status_desenvolvimento)
        ? m.status_desenvolvimento
        : firstKey;
      if (k) map.get(k)!.push(m);
    });
    return map;
  }, [s.sorted, statusKanban]);

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await supabase
        .from("modelos")
        .update({ status_desenvolvimento: status })
        .eq("id", id);
      if (error) throw error;
      // Mover manualmente RESOLVE o #Erro de regressão (Fase 2): o usuário reposicionou o card
      // sabendo do requisito perdido. Limpa a chave 'kanban' de revisao_pendente (idempotente).
      await supabase.rpc("marcar_etapa_verificada", { _modelo_id: id, _etapa: "kanban" });
    },
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: ["modelos-desenvolvimento"] });
      const prev = qc.getQueryData<Modelo[]>(["modelos-desenvolvimento"]);
      qc.setQueryData<Modelo[]>(["modelos-desenvolvimento"], (old) =>
        (old ?? []).map((m) => m.id === id ? { ...m, status_desenvolvimento: status } : m)
      );
      return { prev };
    },
    onError: (e: any, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(["modelos-desenvolvimento"], ctx.prev);
      toast.error(mensagemErro(e, "Erro ao atualizar status"));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] }),
  });

  // Chave LIGADA (F2): o servidor aplica a tabela única de arraste (fixar/soltar/nada/bloqueios), apaga o
  // #Erro quando o usuário revisou e NÃO mexe no motivo de cancelamento (decisão 15). Otimista só p/
  // fixar/soltar PREVISTOS; o status final e o toast vêm da RESPOSTA.
  const moverAutoMut = useMutation({
    mutationFn: (v: { id: string; para: string; previsto: DestinoDrop; statusAntes: string | null; fixadoAntes: boolean }) =>
      kanbanMover(v.id, v.para),
    onMutate: async ({ id, previsto }) => {
      await qc.cancelQueries({ queryKey: ["modelos-desenvolvimento"] });
      const prev = qc.getQueryData<Modelo[]>(["modelos-desenvolvimento"]);
      if (previsto.acao === "fixar" || previsto.acao === "soltar") {
        qc.setQueryData<Modelo[]>(["modelos-desenvolvimento"], (old) =>
          (old ?? []).map((m) => (m.id === id ? { ...m, status_desenvolvimento: previsto.status } : m)),
        );
      }
      return { prev };
    },
    onSuccess: (r, { id, para, statusAntes, fixadoAntes }) => {
      qc.setQueryData<Modelo[]>(["modelos-desenvolvimento"], (old) =>
        (old ?? []).map((m) => (m.id === id ? { ...m, status_desenvolvimento: r.status } : m)),
      );
      const t = toastDoMover(r, para, statusKanban, statusAntes, fixadoAntes);
      if (t?.tipo === "error") toast.error(t.texto);
      else if (t?.tipo === "success") toast.success(t.texto);
      else if (t) toast.info(t.texto);
    },
    onError: (e: any, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(["modelos-desenvolvimento"], ctx.prev);
      // Baixo 6 (revisão final Opus): a RPC `kanban_mover` recusou com "O Kanban automático está
      // desligado nesta loja" (P0001) — a chave que o QUADRO tinha lido (`useKanbanConfig`) estava
      // desatualizada (outra aba/admin desligou depois da leitura). Invalida a queryKey da chave para
      // o quadro reler e voltar ao caminho de hoje (`podeEntrar`/`updateStatus`) na próxima interação,
      // em vez de continuar oferecendo arraste pelo caminho automático que o servidor já recusou.
      if (e?.code === "P0001" && String(e?.message ?? "").includes("Kanban automático está desligado")) {
        qc.invalidateQueries({ queryKey: ["tenant-kanban-auto"] });
      }
      toast.error(mensagemErro(e, "Erro ao mover o card"));
    },
    onSettled: (_r, _e, { id }) => {
      qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
      qc.invalidateQueries({ queryKey: ["desenv-condicoes"] });
      qc.invalidateQueries({ queryKey: ["modelo-detail", id] });
    },
  });
  const moverAuto = (m: Modelo, para: string) => {
    const d = derivacaoAuto(m);
    moverAutoMut.mutate({ id: m.id, para, previsto: destinoAuto(m, para), statusAntes: m.status_desenvolvimento, fixadoAntes: d.fixado });
  };

  // O solte (arraste do desktop e "Mover para…" do celular) com os campos obrigatórios (Deploy E, Task 10B, correção A1): a prévia NUNCA recusa o que o banco aceitaria.
  // A conta local usa o mapa `desenv-condicoes` e a posição do card carregados, que ficam VELHOS (outra pessoa preenche o campo e salva). Quando ELA diz "bloqueado por campo
  // obrigatório", o card é lido AGORA (`quadro-fresco.ts`) e a mesma conta é refeita: fresco confirma = aviso com os campos frescos e NADA vai ao servidor; fresco libera ou
  // leitura que falhou = segue o caminho normal (o servidor decide e o `onSettled` atualiza). `desenv-condicoes` é invalidado depois de toda leitura fresca.
  // Sem bloqueio local não há leitura nenhuma. O bloqueio por REQUISITO do kanban (chave desligada, `podeEntrar`) segue como hoje, sem leitura.
  const confirmarBloqueioObrig = (m: Modelo, bloqueadoLocal: boolean, reconta: (f: CardFresco) => string[] | null) =>
    confirmarBloqueioDoSolte({
      bloqueadoLocal, modeloId: m.id, reconta,
      lerFresco: (id) => lerFrescoDoCard(supabase as unknown as ClienteFresco, tenantId, id),
      aoLer: () => { qc.invalidateQueries({ queryKey: ["desenv-condicoes"] }); },
    });
  const soltarCard = async (m: Modelo, statusKey: string) => {
    // Chave LIGADA: sem trava local, exceto o campo obrigatório conferido com dado fresco — a RPC decide (e responde com o toast). A coluna "bloqueada" só dá a dica.
    if (kanbanAuto) {
      const dd = destinoAuto(m, statusKey);
      const v = await confirmarBloqueioObrig(m, dd.acao === "bloquear_obrigatorio", recontaChaveLigada(kanbanCfg, obrigQuadro, statusKey));
      if (v.vai === "bloqueado") { toast.error(textoParaSairDaEtapa(v.faltando)); return; } // fresco confirmou: não chama o servidor (a coluna já mostrou o porquê)
      moverAuto(m, statusKey); return;
    }
    const dir = diretoAuto(m, statusKey);
    const v = await confirmarBloqueioObrig(m, !dir.ok, recontaChaveDesligada(kanbanCfg, obrigQuadro, statusKey));
    if (v.vai === "bloqueado") { toast.error(textoParaSairDaEtapa(v.faltando)); return; }
    // Motor de regras: só entra no status se os requisitos estiverem satisfeitos.
    const { ok, faltando } = podeEntrar(m.id, statusKey);
    if (!ok) {
      toast.error(`Não pode entrar aqui. Faltam: ${faltando.map((c) => c.label).join(", ")}`);
      return;
    }
    updateStatus.mutate({ id: m.id, status: statusKey });
  };

  const handleDrop = (statusKey: string, e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    setDraggingId(null);
    // A coluna terminal "Lançado" é derivada (não recebe drop) — barra por segurança, mesmo que
    // ela não wire onDrop (nenhuma coluna carrega essa key hoje).
    if (statusKey === TERMINAL_DEV.key) return;
    const id = e.dataTransfer.getData("text/plain");
    if (!id) return;
    const cur = modelos.find((m) => m.id === id);
    if (!cur || cur.status_desenvolvimento === statusKey) return;
    void soltarCard(cur, statusKey); // `preventDefault` e `getData` já ficaram para trás: o resto pode esperar a leitura fresca
  };

  const allCollapsed = statusKanban.length > 0 && statusKanban.every((s) => collapsed.has(s.key));
  const toggleAll = () => {
    collapsedTocadoRef.current = true;
    setCollapsed(allCollapsed ? new Set() : new Set(statusKanban.map((s) => s.key)));
  };

  // "Foco Revenda": recolhe as colunas que NÃO fazem parte do fluxo de revenda
  // (`revenda_kanban_colunas`) e mantém as de revenda expandidas; clicar de novo expande todas.
  // Só faz sentido quando a loja configurou colunas de revenda (subconjunto real; [] = todas =
  // nada a focar). O estado "está em foco" é derivado: todas as não-revenda colapsadas E todas as
  // de revenda expandidas.
  const colsRevenda = useMemo(() => {
    const cols = revendaCfg.colunas ?? [];
    return cols.filter((k) => statusKeySet.has(k));
  }, [revendaCfg, statusKeySet]);
  const focoRevendaDisponivel = colsRevenda.length > 0 && colsRevenda.length < statusKanban.length;
  const emFocoRevenda = focoRevendaDisponivel &&
    statusKanban.every((s) => colsRevenda.includes(s.key) ? !collapsed.has(s.key) : collapsed.has(s.key));
  const toggleFocoRevenda = () => {
    collapsedTocadoRef.current = true;
    if (emFocoRevenda) {
      setCollapsed(new Set()); // expande todas
      setFOrigem([]);          // limpa o filtro de origem (volta a mostrar tudo)
    } else {
      // colapsa as não-revenda, expande as de revenda + filtra a lista por origem=revenda
      setCollapsed(new Set(statusKanban.filter((s) => !colsRevenda.includes(s.key)).map((s) => s.key)));
      setFOrigem(["revenda"]);
    }
  };

  // Rede de segurança: se o status_kanban RESOLVIDO do tenant trouxer "reprovado" mas o default
  // não o tinha (config customizada), garante a coluna colapsada. Idempotente (no-op se já está)
  // e gated pelo collapsedTocadoRef — não re-força depois que o usuário expande. O caso comum já
  // nasceu colapsado no lazy init do useState acima (sem flash).
  useEffect(() => {
    if (collapsedTocadoRef.current) return;
    if (!statusKanban.some((s) => s.key === "reprovado")) return;
    setCollapsed((prev) => {
      if (prev.has("reprovado")) return prev;
      const n = new Set(prev);
      n.add("reprovado");
      return n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusKanban]);

  // TECIDOS (grupos dentro das colunas): recolher/expandir TODOS, e DEFAULT recolhido (dono, jul/2026).
  // Todos os caminhos de grupo (formato do render: `${status}/${grupo}[/${sub}…]`).
  const allGroupPaths: string[] = [];
  if (splitters.length > 0) {
    const walk = (nodes: Grupo[], path: string) => {
      for (const g of nodes) { const p = `${path}/${g.key}`; allGroupPaths.push(p); if (g.subgroups) walk(g.subgroups, p); }
    };
    for (const st of statusKanban) { const cards = byStatus.get(st.key) ?? []; if (cards.length) walk(buildGroups(cards, 0), st.key); }
  }
  const allTecidosRecolhidos = allGroupPaths.length > 0 && allGroupPaths.every((p) => collapsedGroups.has(p));
  // ⚠️ Ref compartilhado com toggleGroup (declarado no topo): quando o usuário mexe num grupo OU
  // usa este botão, para de auto-recolher. Aqui só marca + alterna.
  const toggleTecidos = () => {
    tecidosTocadoRef.current = true;
    setCollapsedGroups(allTecidosRecolhidos ? new Set() : new Set(allGroupPaths));
  };
  // DEFAULT: todos os tecidos recolhidos. Re-recolhe enquanto os grupos MUDAM (o tecido por modelo
  // carrega depois — no 1º instante tudo é "Sem tecido"; sem re-semear, os grupos reais nasceriam
  // abertos) — até o usuário mexer (tecidosTocadoRef). Chaveado pelo conteúdo dos paths.
  const groupPathsKey = allGroupPaths.join("|");
  useEffect(() => {
    if (tecidosTocadoRef.current || splitters.length === 0 || allGroupPaths.length === 0) return;
    setCollapsedGroups(new Set(allGroupPaths));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupPathsKey, splitters.length]);

  return (
    <div className="container mx-auto p-4 sm:p-6 space-y-4 sm:space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Hammer className="h-7 w-7 shrink-0 text-primary mt-0.5" />
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-semibold tracking-tight">Desenvolvimento</h1>
            <p className="text-sm text-muted-foreground">Kanban dos modelos planejados.</p>
          </div>
        </div>
        {/* Padrão de toolbar: LUPA à esquerda · ações de lista (Recolher/Foco/Ordenar) no meio ·
            Agrupar + Filtrar colados à direita (ml-auto). */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <SearchToggle value={search} onChange={setSearch} placeholder="Pesquisar por nome ou REF…" />
          {/* Recolher/Expandir num BOTÃO ÚNICO com dropdown (ocupa menos espaço): "Colunas" = as
              colunas do kanban; "Tecidos" = os grupos dentro das colunas (só quando há agrupamento).
              Cada opção é um toggle (executa e fecha); o rótulo alterna Recolher/Expandir. */}
          <Popover open={recolherOpen} onOpenChange={setRecolherOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="hidden md:inline-flex h-9" title="Recolher / Expandir">
                <ChevronsDownUp className="h-4 w-4 sm:mr-1" />
                <span className="max-lg:sr-only">Recolher</span>
                <ChevronDown className="h-3.5 w-3.5 ml-1 opacity-60" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-52 p-1">
              <button
                type="button"
                className="w-full flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent"
                onClick={() => { toggleAll(); setRecolherOpen(false); }}
              >
                {allCollapsed ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
                {allCollapsed ? "Expandir colunas" : "Recolher colunas"}
              </button>
              {splitters.length > 0 && (
                <button
                  type="button"
                  disabled={allGroupPaths.length === 0}
                  className="w-full flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent disabled:opacity-50 disabled:pointer-events-none"
                  onClick={() => { toggleTecidos(); setRecolherOpen(false); }}
                >
                  {allTecidosRecolhidos ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
                  {allTecidosRecolhidos ? "Expandir tecidos" : "Recolher tecidos"}
                </button>
              )}
            </PopoverContent>
          </Popover>
          {focoRevendaDisponivel && (
            <Button
              variant={emFocoRevenda ? "default" : "outline"}
              size="sm"
              className="hidden md:inline-flex h-9"
              onClick={toggleFocoRevenda}
              title={emFocoRevenda ? "Expandir todas as colunas" : "Focar nas colunas de revenda (recolhe as demais)"}
            >
              <Tag className="h-4 w-4 sm:mr-1" />
              <span className="max-lg:sr-only">Foco revenda</span>
            </Button>
          )}
          <Select value={s.sortKey ?? ""} onValueChange={(v) => s.toggle(v)}>
            <SelectTrigger className="h-9 w-auto gap-1 text-xs sm:text-sm">
              <SelectValue placeholder="Ordenar por" />
            </SelectTrigger>
            <SelectContent>
              {SORT_FIELDS.map((f) => (
                <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="ml-auto flex items-center gap-2">
          <AgrupamentoButton
            groups={[
              { label: "Tecido", active: groupByTecido, onToggle: toggleTecido },
              { label: "Origem", active: groupByOrigem, onToggle: () => agrup.toggle("origem", !groupByOrigem) },
            ]}
          />
          <FilterButton
            screen="desenvolvimento"
            filters={[
              { label: "Etapas", value: fEtapas, onChange: setFEtapas, options: opcoesFiltroEtapas },
              { label: "Status", value: fStatus, onChange: setFStatus, options: statusKanban.map((s) => ({ id: s.key, nome: s.label })) },
              { label: "Explosão", value: fCad, onChange: setFCad, options: [{ id: "enviado", nome: "Enviado à Explosão" }, { id: "nao", nome: "Não enviado" }] },
              { label: "Status (Planejamento)", value: fStatusPlan, onChange: setFStatusPlan, options: OPCOES_STATUS_FILTRO },
              { label: "Lacrado", value: fLacrado, onChange: setFLacrado, options: OPCOES_LACRADO },
              { label: "Molde", value: fMolde, onChange: setFMolde, options: opcoesMolde(modelos) },
              { label: "Estilista", value: fEstilista, onChange: setFEstilista, options: estilistas },
              { label: "Modelista", value: fModelista, onChange: setFModelista, options: modelistas },
              { label: "Piloteiro", value: fPiloteiro, onChange: setFPiloteiro, options: piloteiros },
              { label: "Coleção", value: fColecao, onChange: setFColecao, options: colecoes.map((c) => ({ id: c, nome: c })) },
              { label: "Subcoleção", value: fSubcolecao, onChange: setFSubcolecao, options: subcolecoes.map((c) => ({ id: c, nome: c })) },
              { label: "Grupo", value: fGrupo, onChange: setFGrupo, options: grupos },
              { label: "Origem", value: fOrigem, onChange: setFOrigem, options: [{ id: "interno", nome: "Interno" }, { id: "revenda", nome: "Revenda" }, { id: "importado", nome: "Importado" }] },
              { label: "Categoria", value: fCat, onChange: setFCat, options: categoriasFiltradasPorGrupo },
              { label: "Subcategoria", value: fSub1, onChange: setFSub1, options: sub1Opts.map((s) => ({ id: s.id, nome: s.nome })) },
              { label: "Lançamento nº", value: fSemana, onChange: setFSemana, options: opcoesLancamentoComValores(lancamentos, modelos.map((m) => m.semana)) },
              { label: "Mês", value: fMes, onChange: setFMes, options: meses },
              { label: "Ano", value: fAno, onChange: setFAno, options: anos },
            ]}
          />
          </div>
        </div>
      </header>

      {/* Médio 2: a leitura da chave (kanban_automatico) falhou — trata como indeterminada (não
          "desligada"), então `podeMover` já travou o arraste acima. Aviso discreto explica por quê
          (senão pareceria um bug: quadro travado sem nenhuma faixa "Kanban automático ligado" à
          vista, já que `kanbanAuto` também cai em false quando a leitura falha). */}
      {kanbanCfgErro && (
        <div
          data-testid="kanban-auto-erro-chave"
          className="flex items-start gap-2 rounded-md bg-[var(--tone-warning-bg)] px-3 py-2 text-sm text-[var(--tone-warning-fg)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Não foi possível conferir se o Kanban automático está ligado; o quadro está só para leitura. Recarregue a página.</span>
        </div>
      )}

      {kanbanAuto && (
        <div
          data-testid="kanban-auto-faixa"
          className="flex items-start gap-2 rounded-md bg-[var(--tone-info-bg)] px-3 py-2 text-sm text-[var(--tone-info-fg)]"
        >
          <Zap className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="font-semibold">Kanban automático ligado.</span> Colunas <Zap role="img" aria-label="automática" className="inline h-3 w-3 align-baseline" /> andam
            sozinhas pelos campos salvos. Colunas <Hand role="img" aria-label="manual" className="inline h-3 w-3 align-baseline" /> são manuais: o card entra e sai delas arrastado.
          </span>
        </div>
      )}

      {kanbanAuto && condicoesResolvida && condicoesErro && (
        <div
          data-testid="kanban-auto-erro-condicoes"
          className="flex items-start gap-2 rounded-md bg-[var(--tone-warning-bg)] px-3 py-2 text-sm text-[var(--tone-warning-fg)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Não foi possível conferir as condições; o quadro está só para leitura. Recarregue a página.</span>
        </div>
      )}

      {/* Desktop: Kanban — coluna EXPANDIDA tem título HORIZONTAL no topo (era vertical, ~2× mais
          lento de ler — laudo das 3 lentes); coluna RECOLHIDA vira trilho estreito com título
          vertical (só cabe vertical). items-stretch = colunas na altura da mais alta. */}
      <div className="hidden md:flex gap-4 overflow-x-auto pb-4 items-stretch">
        {colunasKanban.map((s) => {
          const cards = byStatus.get(s.key) ?? [];
          const isOver = dragOver === s.key;
          const isCollapsed = collapsed.has(s.key);
          // Feedback de arraste (laudo das 3 lentes): ao arrastar, TODO destino válido acende
          // (não só quando há regra bloqueando); a coluna de ORIGEM fica neutra; o destino
          // bloqueado esmaece + diz o que falta. Usa o status EFETIVO (status null cai na 1ª coluna).
          const dragModel = draggingId ? modelos.find((m) => m.id === draggingId) : null;
          const dragEff = dragModel ? (dragModel.status_desenvolvimento && statusKeySet.has(dragModel.status_desenvolvimento) ? dragModel.status_desenvolvimento : firstStatusKey) : null;
          const isSelf = !!draggingId && dragEff === s.key;
          // Chave LIGADA (F2): a tabela única dá a DICA; a coluna NÃO fica inerte (sem pointer-events-none) —
          // o drop vai à RPC kanban_mover, que decide com as condições do banco.
          const destino = kanbanAuto && dragModel && !isSelf ? destinoAuto(dragModel, s.key) : null;
          const faixaAuto = destino ? textoFaixaDrop(destino, s.key, statusKanban) : null;
          const bloqueio = !kanbanAuto && !!draggingId && !isSelf ? podeEntrar(draggingId!, s.key).faltando : [];
          const diretoBloq = !kanbanAuto && dragModel && !isSelf ? diretoAuto(dragModel, s.key) : null;
          const faltamObrig = diretoBloq && !diretoBloq.ok ? diretoBloq.faltam : [];
          const blocked = kanbanAuto ? (destino ? dropBloqueado(destino) : false) : (bloqueio.length > 0 || faltamObrig.length > 0);
          const canDrop = !!draggingId && !isSelf && !blocked;
          const modo = modoDaColuna(s.key);
          const subtitulo = modo ? subtituloColuna(modo, kanbanCfg.kanban_requisitos[s.key] ?? []) : "";
          return (
            <div
              key={s.key}
              data-testid={`kanban-coluna-${s.key}`}
              className={`shrink-0 rounded-lg flex flex-col max-h-[calc(100vh-260px)] transition-colors ${isCollapsed ? "" : "w-80"} ${
                blocked ? `border border-dashed border-destructive/50 bg-destructive/5${kanbanAuto ? "" : " pointer-events-none"}`
                : canDrop ? "border-2 border-dashed border-primary/60 bg-primary/10"
                : "border bg-muted/30"
              } ${isOver && !isSelf ? "ring-2 ring-primary" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(s.key); }}
              onDragLeave={() => setDragOver((cur) => (cur === s.key ? null : cur))}
              onDrop={(e) => handleDrop(s.key, e)}
            >
              {isCollapsed ? (
                /* Recolhida: trilho vertical estreito (clica p/ expandir) */
                <button
                  type="button"
                  onClick={() => toggleCollapse(s.key)}
                  title={s.label}
                  className="flex-1 w-9 flex flex-col items-center gap-2 py-3 hover:bg-muted/50"
                >
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color ?? "var(--muted-foreground)" }} />
                  {modo && <ModoColunaIcone modo={modo} />}
                  <span className="text-sm font-semibold whitespace-nowrap [writing-mode:vertical-rl] rotate-180">{s.label}</span>
                  <span className="text-xs text-muted-foreground">{cards.length}</span>
                </button>
              ) : (
                <>
                  {/* Título horizontal no topo (clica p/ recolher) */}
                  <button
                    type="button"
                    onClick={() => toggleCollapse(s.key)}
                    title="Recolher coluna"
                    className="flex items-center gap-2 px-3 py-2.5 border-b hover:bg-muted/50 text-left"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color ?? "var(--muted-foreground)" }} />
                    <span className="text-sm font-semibold truncate">{s.label}</span>
                    {modo && <ModoColunaIcone modo={modo} />}
                    {modo === "entrada" && (
                      <StatusBadge tone="neutral" className="text-[10px] normal-case tracking-normal shrink-0">entrada</StatusBadge>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums">{cards.length}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60 rotate-90" />
                  </button>
                  {/* Chave ligada: o que a coluna exige (ou que é manual) — mockup aprovado. */}
                  {modo && (
                    <div data-testid="kanban-col-sub" className="truncate border-b px-3 py-1.5 text-[11px] text-muted-foreground" title={subtitulo}>
                      {subtitulo}
                    </div>
                  )}
                  {/* Bloqueio no arraste: diz O QUE falta (não fica só apagado) */}
                  {!kanbanAuto && blocked && (
                    <div className="px-3 py-1.5 border-b border-dashed border-destructive/40 text-[11px] leading-snug text-destructive">
                      {faltamObrig.length > 0 ? textoParaSairDaEtapa(faltamObrig) : (<><span className="font-semibold">Não pode entrar aqui.</span> Faltam: {bloqueio.map((c) => c.label).join(" · ")}</>)}
                    </div>
                  )}
                  {kanbanAuto && blocked && faixaAuto && (
                    <div data-testid="kanban-drop-faixa" className="px-3 py-1.5 border-b border-dashed border-destructive/40 text-[11px] leading-snug text-destructive">
                      {faixaAuto}
                    </div>
                  )}
                  {/* Destino válido em foco: convite positivo (espelho da faixa de bloqueio). */}
                  {canDrop && isOver && (
                    <div className="px-3 py-1.5 border-b border-dashed border-primary/40 text-[11px] leading-snug text-primary">
                      {faixaAuto ?? "Solte aqui para mover"}
                    </div>
                  )}
                  {/* Cards empilhados */}
                  <div className={`flex-1 min-w-0 p-2 space-y-2 overflow-y-auto transition-opacity ${blocked ? "opacity-40" : ""}`}>
                    {cards.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-6">Sem cards</p>
                    ) : splitters.length === 0 ? (
                      cards.map(renderDesktopCard)
                    ) : (
                      renderGroups(buildGroups(cards, 0), s.key, renderDesktopCard)
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}

        {/* Coluna terminal sintética "Lançado" — SEMPRE por último, colapso próprio (default
            colapsada, imune ao recolher/expandir-todas da página). Mesmo visual das colunas
            normais. Drag DESABILITADO: a coluna é derivada de `modelos.lancado`, não se move card
            de/para ela por arraste (nem aceita drop — sem handlers onDragOver/onDrop). */}
        {(() => {
          const cards = byStatus.get(TERMINAL_DEV.key) ?? [];
          return (
            <div
              className={`shrink-0 rounded-lg flex flex-col max-h-[calc(100vh-260px)] border bg-muted/30 ${terminalAberta ? "w-80" : ""}`}
            >
              {!terminalAberta ? (
                /* Recolhida: trilho vertical estreito (clica p/ expandir) */
                <button
                  type="button"
                  onClick={() => setTerminalAberta(true)}
                  title={TERMINAL_DEV.label}
                  className="flex-1 w-9 flex flex-col items-center gap-2 py-3 hover:bg-muted/50"
                >
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TERMINAL_DEV.color }} />
                  <span className="text-sm font-semibold whitespace-nowrap [writing-mode:vertical-rl] rotate-180">{TERMINAL_DEV.label}</span>
                  <span className="text-xs text-muted-foreground">{cards.length}</span>
                </button>
              ) : (
                <>
                  {/* Título horizontal no topo (clica p/ recolher) */}
                  <button
                    type="button"
                    onClick={() => setTerminalAberta(false)}
                    title="Recolher coluna"
                    className="flex items-center gap-2 px-3 py-2.5 border-b hover:bg-muted/50 text-left"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TERMINAL_DEV.color }} />
                    <span className="text-sm font-semibold truncate">{TERMINAL_DEV.label}</span>
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums">{cards.length}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60 rotate-90" />
                  </button>
                  {/* Cards empilhados — drag DESABILITADO (draggable=false). */}
                  <div className="flex-1 min-w-0 p-2 space-y-2 overflow-y-auto">
                    {cards.length === 0 ? (
                      <p className="text-xs text-muted-foreground text-center py-6">Sem cards</p>
                    ) : (
                      cards.map((m) => (
                        <KanbanCard
                          key={m.id}
                          modelo={m}
                          moEstado={moEstadoMap[m.id]}
                          estilistaNome={m.estilista_id ? estMap[m.estilista_id] : null}
                          categoriaNome={m.categoria_principal_id ? catMap[m.categoria_principal_id] : null}
                          onOpen={() => setOpenId(m.id)}
                          draggable={false}
                        />
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </div>

      {/* Mobile: lista agrupada por status com seletor para mover */}
      <div className="md:hidden">
        <Accordion type="multiple" defaultValue={firstStatusKey ? [firstStatusKey] : []} className="space-y-2">
          {colunasKanban.map((s) => {
            const cards = byStatus.get(s.key) ?? [];
            return (
              <AccordionItem key={s.key} value={s.key} className="rounded-lg border bg-muted/30 px-3">
                <AccordionTrigger className="py-2 hover:no-underline">
                  <div className="flex flex-1 items-center justify-between gap-2 pr-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color ?? "var(--muted-foreground)" }} />
                      <span className="truncate text-sm font-semibold">{s.label}</span>
                      {modoDaColuna(s.key) && <ModoColunaIcone modo={modoDaColuna(s.key)!} testId="kanban-col-modo-mobile" />}
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">{cards.length}</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-3">
                  {cards.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-4">Sem cards</p>
                  ) : splitters.length === 0 ? (
                    <div className="space-y-2">{cards.map(renderMobileCard)}</div>
                  ) : (
                    <div className="space-y-3">{renderGroups(buildGroups(cards, 0), s.key, renderMobileCard)}</div>
                  )}
                </AccordionContent>
              </AccordionItem>
            );
          })}
          {/* Coluna terminal sintética "Lançado" — por ÚLTIMO. Derivada de `modelos.lancado`;
              sem "Mover para…" (não se move card de/para ela). Nasce fechada (não em defaultValue). */}
          {(() => {
            const cards = byStatus.get(TERMINAL_DEV.key) ?? [];
            return (
              <AccordionItem value={TERMINAL_DEV.key} className="rounded-lg border bg-muted/30 px-3">
                <AccordionTrigger className="py-2 hover:no-underline">
                  <div className="flex flex-1 items-center justify-between gap-2 pr-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TERMINAL_DEV.color }} />
                      <span className="truncate text-sm font-semibold">{TERMINAL_DEV.label}</span>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">{cards.length}</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pb-3">
                  {cards.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-4">Sem cards</p>
                  ) : (
                    <div className="space-y-2">
                      {cards.map((m) => (
                        <MobileCard
                          key={m.id}
                          modelo={m}
                          moEstado={moEstadoMap[m.id]}
                          estilistaNome={m.estilista_id ? estMap[m.estilista_id] : null}
                          categoriaNome={m.categoria_principal_id ? catMap[m.categoria_principal_id] : null}
                          onOpen={() => setOpenId(m.id)}
                        />
                      ))}
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            );
          })()}
        </Accordion>
      </div>

      {SHEET_DEV_SOMENTE_LEITURA ? (
        // Só leitura: nada grava no Sheet, então fechar não precisa refazer o quadro. Arrastar e "Mover para…"
        // continuam no QUADRO (a regra "só leitura" é do Sheet).
        <ModeloDetailPanel modeloId={openId} somenteLeitura onClose={() => setOpenId(null)} />
      ) : (
        // P-48 A: o card abre o Sheet do Planejamento (unificado). Montado SÓ com openId — com modeloId null o
        // PlanejamentoDetail abre o Dialog de "Novo" (card novo), o que aqui seria errado.
        openId && (
          <PlanejamentoDetail
            modeloId={openId}
            contexto="desenvolvimento"
            onClose={() => {
              setOpenId(null);
              invalidarQuadro();
            }}
            onSaved={invalidarQuadro}
          />
        )
      )}
    </div>
  );
}

// Capa do card. Foto (imagem) é clicável e abre o lightbox (ImagePreview faz
// stopPropagation, então NÃO abre o painel de detalhe junto). Vazio segue inerte
// (clique cai no card = abre o detalhe). PDF = a imagem-irmã `<pdf>.jpg` (`useFotoUrl`): sem irmã vira o ícone — nunca um <iframe>.
function CardCover({ url, nome }: { url: string | null; nome: string | null }) {
  const box = "h-14 w-14 shrink-0 rounded bg-muted overflow-hidden flex items-center justify-center";
  if (!url) return <div className={box}><ImageIcon className="h-6 w-6 text-muted-foreground" /></div>;
  return (
    <ImagePreview src={url} alt={nome ?? ""} className={box}>
      <img src={url} alt={nome ?? ""} draggable={false} className="h-full w-full object-cover" />
    </ImagePreview>
  );
}

// Badge da MO por serviço no card. `estado` derivado de `modelo_mo_resumo`:
// aprovada=verde, reprovada=vermelho, pendente=âmbar; sem_servico ou undefined
// (sem custo/mascarado pela RPC) = sem badge.
function MaoObraBadge({ estado }: { estado?: string }) {
  if (estado === "aprovada")
    return <StatusBadge tone="success" className="mt-0.5 gap-1 normal-case tracking-normal"><Check className="h-3 w-3" />Custo aprovado</StatusBadge>;
  if (estado === "reprovada")
    return <StatusBadge tone="danger" className="mt-0.5 gap-1 normal-case tracking-normal"><X className="h-3 w-3" />Custo reprovado</StatusBadge>;
  if (estado === "pendente")
    return <StatusBadge tone="warning" className="mt-0.5 gap-1 normal-case tracking-normal"><AlertTriangle className="h-3 w-3" />Custo pendente</StatusBadge>;
  return null;
}

// Kanban automático (F2): ícone do modo da coluna (Zap = automática/entrada; Hand = manual). Nunca emoji.
function ModoColunaIcone({ modo, testId = "kanban-col-modo" }: { modo: ModoColuna; testId?: string }) {
  const manual = modo === "manual" || modo === "manual_sempre";
  const Icon = manual ? Hand : Zap;
  return (
    <span data-testid={testId} role="img" title={rotuloModoColuna(modo)} aria-label={rotuloModoColuna(modo)} className="inline-flex shrink-0 text-muted-foreground">
      <Icon className="h-3.5 w-3.5" />
    </span>
  );
}

// Kanban automático (F2): card FIXADO numa coluna manual (não anda sozinho) ou a PRÓXIMA falta do card automático.
function CardAutoInfo({ auto }: { auto?: { fixado: boolean; proxima: string | null } }) {
  if (!auto) return null;
  if (auto.fixado) {
    return (
      <StatusBadge tone="neutral" data-testid="kanban-card-fixado" className="mt-0.5 gap-1 normal-case tracking-normal">
        <Pin className="h-3 w-3" />fixado — não anda sozinho
      </StatusBadge>
    );
  }
  if (!auto.proxima) return null;
  return (
    <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground">
      <ArrowRight className="h-3 w-3 shrink-0" />próx.: {auto.proxima}
    </p>
  );
}

function MobileCard({ modelo, moEstado, estilistaNome, categoriaNome, onOpen, moverOpts, onMove, auto }: {
  modelo: Modelo;
  moEstado?: string;
  estilistaNome: string | null;
  categoriaNome: string | null;
  onOpen: () => void;
  // `nota`/`bloqueada`/`modo` só com a chave LIGADA (F2); sem eles = rótulo de hoje ("· falta …").
  moverOpts?: { key: string; label: string; faltando: string[]; nota?: string; bloqueada?: boolean; desabilitada?: boolean; modo?: ModoColuna | null }[];
  onMove?: (statusKey: string) => void;
  auto?: { fixado: boolean; proxima: string | null };
}) {
  const fl = useFieldLabels();
  // Capa pela hierarquia do dono (foto do modelo > croqui > desenho técnico > referência; `src/lib/foto-principal.ts`).
  const { url } = useFotoUrl(modelo);
  const naExplosao = !!modelo.enviado_cad && !modelo.cad?.[0]?.enviado_corte;
  return (
    <div className={`relative ${bordaCardLacrado(modelo.lacrado, "border")} rounded-md p-2 space-y-2 ${modelo.origem === "revenda" ? "bg-[var(--tone-info-bg)]" : modelo.origem === "importado" ? "bg-[var(--tone-neutral-bg)]" : "bg-card"}`} title={ehOrigemComprada(modelo.origem) ? rotuloOrigem(modelo.origem) : undefined}>
      {naExplosao && (
        <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-sky-600 ring-2 ring-card" aria-label="Enviado à Explosão" />
      )}
      <div className="flex gap-2" onClick={onOpen} role="button">
        <CardCover url={url} nome={modelo.nome} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-sm font-medium truncate">{modelo.nome ?? "Sem nome"}</p>
            <VersaoBadge versao={modelo.versao} className="text-[10px]" />
            {modelo.revisao_pendente?.kanban && (
              <span title="Voltou de etapa: um requisito de etapa anterior deixou de ser cumprido (ex.: mão de obra reprovada, CQ desmarcado).">
                <StatusBadge tone="danger" className="text-[10px] normal-case tracking-normal shrink-0">#Erro</StatusBadge>
              </span>
            )}
          </div>
          {modelo.ref && <p className="text-xs font-mono text-primary truncate">{fl("ref")} {modelo.ref}</p>}
          <p className="text-xs text-muted-foreground truncate">{estilistaNome ?? "—"}</p>
          <p className="text-xs text-muted-foreground truncate">{categoriaNome ?? "—"}</p>
          <MaoObraBadge estado={moEstado} />
          <CardAutoInfo auto={auto} />
        </div>
      </div>
      {/* "Mover para…" = arraste do desktop, no toque. key por status reseta o placeholder ao mover. */}
      {moverOpts && moverOpts.length > 0 && onMove && (
        <Select key={modelo.status_desenvolvimento} onValueChange={onMove}>
          <SelectTrigger className="h-9 text-xs" onClick={(e) => e.stopPropagation()}>
            <SelectValue placeholder="Mover para…" />
          </SelectTrigger>
          <SelectContent>
            {moverOpts.map((o) => (
              <SelectItem key={o.key} value={o.key} disabled={o.desabilitada === true} className={o.faltando.length || o.bloqueada ? "text-muted-foreground" : ""}>
                {o.label}
                {o.modo && (
                  <span className="ml-1 inline-flex align-middle text-muted-foreground" role="img" aria-label={rotuloModoColuna(o.modo)}>
                    {o.modo === "manual" || o.modo === "manual_sempre" ? <Hand className="h-3 w-3" /> : <Zap className="h-3 w-3" />}
                  </span>
                )}
                {o.nota !== undefined
                  ? o.nota && <span className="text-xs opacity-70"> · {o.nota}</span>
                  : o.faltando.length > 0 && <span className="text-xs opacity-70"> · falta {o.faltando.join(", ")}</span>}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}


function KanbanCard({ modelo, moEstado, estilistaNome, categoriaNome, onOpen, draggable: isDraggable, dragging, onDragStartCard, onDragEndCard, auto }: {
  modelo: Modelo; moEstado?: string; estilistaNome: string | null; categoriaNome: string | null; onOpen: () => void; draggable: boolean;
  dragging?: boolean; onDragStartCard?: () => void; onDragEndCard?: () => void;
  auto?: { fixado: boolean; proxima: string | null };
}) {
  const fl = useFieldLabels();
  // Capa pela hierarquia do dono (foto do modelo > croqui > desenho técnico > referência; `src/lib/foto-principal.ts`).
  const { url } = useFotoUrl(modelo);
  const naExplosao = !!modelo.enviado_cad && !modelo.cad?.[0]?.enviado_corte;
  const { handlers, node } = useCursorTip(naExplosao ? "Enviado à Explosão" : null);
  return (
    <>
    <div
      data-testid="kanban-card"
      draggable={isDraggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", modelo.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStartCard?.();
      }}
      onDragEnd={() => onDragEndCard?.()}
      className={`relative ${bordaCardLacrado(modelo.lacrado, "border")} rounded-md p-2 hover:shadow-md transition-shadow ${modelo.origem === "revenda" ? "bg-[var(--tone-info-bg)]" : modelo.origem === "importado" ? "bg-[var(--tone-neutral-bg)]" : "bg-card"} ${isDraggable ? "cursor-grab active:cursor-grabbing" : ""} ${dragging ? "opacity-50 ring-2 ring-primary" : ""}`}
      onClick={onOpen}
      title={ehOrigemComprada(modelo.origem) ? rotuloOrigem(modelo.origem) : undefined}
      {...handlers}
    >
      {naExplosao && (
        <span className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-sky-600 ring-2 ring-card" aria-label="Enviado à Explosão" />
      )}
      <div className="flex gap-2">
        <CardCover url={url} nome={modelo.nome} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <p className="text-sm font-medium truncate">{modelo.nome ?? "Sem nome"}</p>
            <VersaoBadge versao={modelo.versao} className="text-[10px]" />
            {modelo.revisao_pendente?.kanban && (
              <span title="Voltou de etapa: um requisito de etapa anterior deixou de ser cumprido (ex.: mão de obra reprovada, CQ desmarcado).">
                <StatusBadge tone="danger" className="text-[10px] normal-case tracking-normal shrink-0">#Erro</StatusBadge>
              </span>
            )}
          </div>
          {modelo.ref && <p className="text-xs font-mono text-primary truncate">{fl("ref")} {modelo.ref}</p>}
          <p className="text-xs text-muted-foreground truncate">{estilistaNome ?? "—"}</p>
          <p className="text-xs text-muted-foreground truncate">{categoriaNome ?? "—"}</p>
          <MaoObraBadge estado={moEstado} />
          <CardAutoInfo auto={auto} />
        </div>
      </div>
    </div>
    {node}
    </>
  );
}
