import { useCallback, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { comRotuloColecao } from "@/lib/colecao-rotulo";
import { supabase } from "@/integrations/supabase/client";
import { varianteLabel, corApelidoLabel } from "@/lib/variante";
import { roundTo } from "@/lib/num";
import { somaGravada } from "@/lib/grade-proporcao";
import { ehOrigemComprada } from "@/lib/origem";
import { chaveParAviamento, chaveParInsumo, mapaFatorPorPar, planejadaAviamento } from "@/lib/loss-qtd";
import { aEnviarDoCadEhZero, tecidosDoBomComoCad, esvaziarAEnviarAviamentos, esvaziarAEnviarEtiquetas } from "@/lib/ficha-antes-explosao";
import { aSepararPorLinha, conferidoDoBanco } from "@/lib/explosao-conferencia";
import {
  VARIANTES_COMPRADO_POR_ORIGEM,
  estadoLeituras,
  labelsDaFicha,
  labelsVariantesCompradas,
  linhasAviamentoDoBom,
  linhasEtiquetaDoBom,
  listaDaFicha,
  type LeituraFicha,
} from "@/lib/ficha-comprado";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useTamanhoVinculadoInsumos } from "@/hooks/useTamanhoVinculadoInsumos";
import { montarParesPorArtigo, rotuloCategoriasTecido } from "@/lib/tecido-categoria-label";
import type { TecidoRow, GradeRow, AviamentoRow, EtiquetaRow } from "./types";

const num = (v: any) => Number(v ?? 0) || 0;
// Lista vazia ESTÁVEL (default de leitura sem dado): `data ?? []` criaria um array novo a cada render e re-rodaria os useMemo.
const SEM_LINHAS: any[] = [];
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const tecLabel = (tipo: string, numero: number) =>
  tipo === "tecido" ? `Tecido ${numero}` : numero > 1 ? `${cap(tipo)} ${numero}` : cap(tipo);

export type ObsRow = { id: string; descricao: string | null; observacao: string | null };

export type FichaData = {
  modelo: any;
  cadRow: any;
  /** true quando a leitura do CAD VOLTOU com sucesso e SEM linha (o card ainda não foi enviado à Explosão): tecidos, aviamentos e insumos vêm do
   *  BOM salvo e as colunas de corte do Tecido saem "—". NUNCA é true com a leitura do CAD pendente ou falha (P-57). */
  semCad: boolean;
  previsaoEntrega?: string;
  observacoesMolde?: string;
  tecidos: TecidoRow[];
  grades: GradeRow[];
  tamanhosAll: string[];
  aviamentos: AviamentoRow[];
  etiquetas: EtiquetaRow[];
  gradeTotalGeral: number;
  labelByNumero: Record<number, string>;
  composicao: string;
  observacoes: ObsRow[];
  ocLinksByKey: Record<string, string[]>;
  /** Rótulo (varianteLabel) das variantes do Tecido 1, por variante_tecido_id — p/ mostrar
   *  "casada com {Tecido 1 · cor}" na Ficha (ver casar-variantes-fatia2). */
  tecido1LabelById: Map<string, string>;
  /** true quando os dados essenciais da ficha já carregaram (p/ imprimir só depois). */
  isReady: boolean;
  /** P-57 (urg R1 + ficha do comprado): ALGUMA leitura da ficha (modelo, CAD, grade, aviamentos/insumos/observações, tamanhos vinculados e,
   *  p/ comprado, produto espelho/BOM) falhou na 1ª carga e não há dado — `isReady` não chega; quem imprime avisa e oferece `refazerLeitura`. */
  leituraErro: boolean;
  /** ALGUMA leitura que entra no `isReady` está sendo lida/relida agora (inclusive a releitura de um dado velho do cache, em que `isReady` já é true).
   *  Quem imprime espera `isReady && !atualizando`: o documento ainda vai mudar. */
  atualizando: boolean;
  /** Refaz SÓ as leituras que falharam (as que já têm dado não são relidas). */
  refazerLeitura: () => void;
  /** Alguma leitura que falhou está sendo refeita agora ("Tentando…" no aviso; o aviso não some até chegar o dado). */
  tentandoDeNovo: boolean;
};

/** Carrega os dados SALVOS do CAD de um modelo nos formatos da ficha (read-only). */
export function useFichaData(modeloId: string): FichaData {
  const tenantId = useActiveTenantId();
  // P-57: as leituras que DECIDEM o que a ficha imprime (modelo → origem, CAD, grade, listas do CAD) LANÇAM o erro — `data ?? []` de uma
  // leitura que falhou viraria "sem CAD"/"sem insumos" calado (e, p/ comprado, o BOM entraria no lugar do CAD). Ver `estadoLeituras`.
  const qModelo = useQuery({
    queryKey: ["ft-modelo", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelos")
        // `origem`: comprado (revenda/importado) rotula a grade pelo produto e cai no BOM (ver `ficha-comprado.ts`) — sem query nova p/ isso.
        // `enviado_cad`: o ESTADO do card (não a existência da linha em `cad`) decide se "a enviar" sai 0 (ver `aEnviarDoCadEhZero`) — mesma leitura.
        .select("id, ref, nome, origem, enviado_cad, colecao, colecoes(nome), versao, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, linha:linha_id(nome), cat_p:categoria_principal_id(nome, grupo:grupo_id(nome)), sub1:subcategoria1_id(nome), sub2:subcategoria2_id(nome), estilista:estilista_id(nome), modelo_colaboradores(id, tipo, ordem, created_at, colaborador_id, colaboradores:colaborador_id(nome))")
        .eq("id", modeloId)
        .maybeSingle();
      if (error) throw error;
      // [equipe dinamica] Modelista/Piloteiro = 1º de cada tipo da filha `modelo_colaboradores` (resolvido no FichaHeader por `primeiroNomeDoTipo`)
      return data ? comRotuloColecao(data) : data; // [modularidade R11] `colecao` = rótulo (Ficha Técnica impressa)
    },
  });
  const modelo = qModelo.data;
  const origem = (modelo as any)?.origem as string | null | undefined;
  const ehComprado = ehOrigemComprada(origem);

  const qCad = useQuery({
    queryKey: ["ft-cad", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad")
        .select("id, data_previsao_corte, observacoes_molde, enviado_corte")
        .eq("modelo_id", modeloId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const cadRow = qCad.data;
  const cadId = (cadRow as any)?.id;
  // "Sem CAD" só quando a leitura do CAD CHEGOU e veio vazia (maybeSingle: `null`); `undefined` = carregando ou 1ª carga com falha — nunca vira
  // "sem CAD" (P-57). Só neste caso a ficha lê o cadastro do próprio produto (BOM salvo); com linha em `cad` nenhuma leitura de BOM é feita (salvo o
  // comprado, que já lia o BOM p/ lista vazia do CAD).
  const semCad = cadRow === null;

  const qTecidos = useQuery({
    queryKey: ["ft-tecidos", cadId],
    enabled: !!cadId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad_tecidos")
        .select("*, artigos:artigo_id(nome, composicao, etiqueta_lavagem_urls, largura_estimada, categoria_tecido_id), cad_tecido_variantes(*, variantes_tecido:variante_tecido_id(nome_variante, codigo_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome)))")
        .eq("cad_id", cadId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const cadTecidosDoCad = qTecidos.data ?? SEM_LINHAS;

  // Antes da Explosão (sem linha em `cad`): os tecidos vêm do BOM salvo (`modelo_tecidos` + variantes), no formato das linhas de `cad_tecidos` — o mesmo
  // mapeamento da ficha as consome. As colunas de corte ficam em 0 (a tela as mostra "—"); o consumo do BOM é o "Cons.". Leitura LANÇA o erro e só liga com
  // `semCad`: interno COM CAD = zero requisição nova.
  const qBomTecidos = useQuery({
    queryKey: ["ft-bom-tecidos", modeloId],
    enabled: semCad,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelo_tecidos" as any)
        .select("*, artigos:artigo_id(nome, composicao, etiqueta_lavagem_urls, largura_estimada, categoria_tecido_id), modelo_tecido_variantes(*, variantes_tecido:variante_tecido_id(nome_variante, codigo_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome)))")
        .eq("modelo_id", modeloId);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const bomTecidosRaw = qBomTecidos.data;
  const cadTecidos = useMemo(
    () => (semCad ? (tecidosDoBomComoCad(bomTecidosRaw) as any[]) : cadTecidosDoCad),
    [semCad, bomTecidosRaw, cadTecidosDoCad],
  );

  // Categoria › Subcategoria de cada tecido (SÓ leitura, p/ a Ficha Técnica impressa). Caminho separado do da tela viva
  // (`useFichaDados`), mas o rótulo sai do MESMO helper (`@/lib/tecido-categoria-label`). `subcategoria_tecido_id` ainda não
  // está no types.ts gerado → cast.
  const artigoIdsTecidos = useMemo(
    () => Array.from(new Set((cadTecidos as any[]).map((t) => t.artigo_id as string | null).filter((x): x is string => !!x))).sort(),
    [cadTecidos],
  );
  const qCats = useQuery({
    queryKey: ["ft-tecido-categorias", tenantId, artigoIdsTecidos.join(",")],
    enabled: artigoIdsTecidos.length > 0,
    queryFn: async () => {
      const [links, cats, subs] = await Promise.all([
        (supabase.from("artigo_categorias_tecido") as any).select("artigo_id, categoria_tecido_id, subcategoria_tecido_id").in("artigo_id", artigoIdsTecidos),
        supabase.from("categorias_tecido").select("id, nome"),
        (supabase.from("subcategorias_tecido" as any) as any).select("id, nome"),
      ]);
      if (links.error) throw links.error;
      if (cats.error) throw cats.error;
      if (subs.error) throw subs.error;
      const catNome = new Map(((cats.data ?? []) as { id: string; nome: string }[]).map((c) => [c.id, c.nome] as const));
      const subNome = new Map(((subs.data ?? []) as { id: string; nome: string }[]).map((x) => [x.id, x.nome] as const));
      const principal = new Map((cadTecidos as any[]).map((t) => [t.artigo_id as string, (t.artigos?.categoria_tecido_id ?? null) as string | null] as const));
      return montarParesPorArtigo((links.data ?? []) as any[], catNome, subNome, principal);
    },
  });
  const catsTecidoPorArtigo = qCats.data;

  const qGrades = useQuery({
    queryKey: ["ft-grades", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase.from("modelo_grades").select("*").eq("modelo_id", modeloId);
      if (error) throw error;
      return data ?? [];
    },
  });
  const modeloGrades = qGrades.data ?? SEM_LINHAS;

  // OCs vinculadas (Desenvolvimento) p/ a coluna OC(s) da Ficha de Corte — mesma
  // fonte/chave usada na tela de detalhe do CAD, para a impressão pela LISTA
  // também mostrar as OCs (antes saíam como "—").
  const { data: ocLinks = [] } = useQuery({
    queryKey: ["ft-oc-links", modeloId],
    queryFn: async () => {
      const { data } = await supabase
        .from("modelo_tecido_oc_links" as any)
        .select("tipo, numero, ordem, variante_tecido_id, prioridade, oc_item:oc_tecido_item_id(ocs_tecido:oc_tecido_id(numero_pedido))")
        .eq("modelo_id", modeloId);
      return (data ?? []) as any[];
    },
  });

  const qAviamentos = useQuery({
    queryKey: ["ft-aviamentos", cadId],
    enabled: !!cadId,
    // Embed da variante (cor base + apelido) do aviamento — cad_aviamentos agora é POR variante.
    // `variantes_aviamento` ainda não está no types.ts gerado → cast.
    queryFn: async () => {
      const { data, error } = await supabase.from("cad_aviamentos" as any).select("*, aviamentos:aviamento_id(codigo_nome, preco), variante:variante_aviamento_id(cor:cor_id(nome), apelido:cor_apelido_id(nome))").eq("cad_id", cadId).order("numero");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const cadAviamentos = qAviamentos.data ?? SEM_LINHAS;

  const qEtiquetas = useQuery({
    queryKey: ["ft-etiquetas", cadId],
    enabled: !!cadId,
    queryFn: async () => {
      const { data, error } = await supabase.from("cad_etiquetas" as any).select("*, etiquetas:etiqueta_id(nome, tamanho), cor:cor_id(nome)").eq("cad_id", cadId);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const cadEtiquetas = qEtiquetas.data ?? SEM_LINHAS;

  // Comprado (revenda/importado): o CAD "BARE" não tem Tecido 1 — o rótulo da grade vem das variantes do produto espelho (cor base +
  // apelido, na mesma `ordem` de `modelo_grades.variante_numero`), como CQ/Direcionamento. Cada origem lê a SUA tabela. Chave `ft-*` PRÓPRIA
  // (as de CQ/Direcionamento — `pa-variantes`/`imp-variantes` — têm outro shape).
  const qCompradoVars = useQuery({
    queryKey: ["ft-comprado-variantes", modeloId, origem],
    enabled: ehComprado,
    retry: 1,
    queryFn: async () => {
      const cfg = VARIANTES_COMPRADO_POR_ORIGEM[origem as "revenda" | "importado"];
      const { data, error } = await (supabase.from(cfg.tabela as any) as any).select(cfg.select).eq("modelo_id", modeloId).maybeSingle();
      if (error) throw error;
      return data ?? null; // sem produto espelho (estado válido) = null → "Variante N", como CQ
    },
  });
  // BOM do produto — USADO (1) no comprado, só quando a lista do CAD vem vazia (CAD de comprado só ganha `cad_etiquetas` no recebimento da OC e
  // nunca `cad_aviamentos`) e (2) em qualquer produto SEM linha em `cad` (antes da Explosão: a lista do CAD ainda não existe). Mesmos embeds das
  // linhas do CAD: o mapeamento da ficha é o mesmo (layout da impressão não muda).
  const qBomEtiquetas = useQuery({
    queryKey: ["ft-bom-etiquetas", modeloId],
    enabled: ehComprado || semCad,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from("modelo_etiquetas" as any).select("id, etiqueta_id, cor_id, consumo, numero, etiquetas:etiqueta_id(nome, tamanho), cor:cor_id(nome)").eq("modelo_id", modeloId).order("numero");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const qBomAviamentos = useQuery({
    queryKey: ["ft-bom-aviamentos", modeloId],
    enabled: ehComprado || semCad,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from("modelo_aviamentos" as any).select("id, numero, aviamento_id, variante_aviamento_id, consumo, aviamentos:aviamento_id(codigo_nome, preco), variante:variante_aviamento_id(cor:cor_id(nome), apelido:cor_apelido_id(nome))").eq("modelo_id", modeloId).order("numero");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  // Perda (%) do BOM do card (loss-geral T4): sempre lida (a ficha do CAD também a usa — o CAD guarda a BASE sem perda). LANÇA o erro: sem dado = a ficha
  // não fica pronta (nunca imprime a planejada sem perda como se fosse a certa) e o "Tentar de novo" refaz. Só a "Qtd Planejada" usa; o "a enviar" não.
  const qBomLoss = useQuery({
    queryKey: ["ft-bom-loss", modeloId],
    retry: 1,
    queryFn: async () => {
      const [avi, eti] = await Promise.all([
        supabase.from("modelo_aviamentos" as any).select("aviamento_id, variante_aviamento_id, consumo, loss_percent").eq("modelo_id", modeloId),
        supabase.from("modelo_etiquetas" as any).select("etiqueta_id, cor_id, consumo, loss_percent").eq("modelo_id", modeloId),
      ]);
      if (avi.error) throw avi.error;
      if (eti.error) throw eti.error;
      return { aviamentos: (avi.data ?? []) as any[], etiquetas: (eti.data ?? []) as any[] };
    },
  });
  const fatorAviamento = useMemo(
    () => mapaFatorPorPar(qBomLoss.data?.aviamentos ?? SEM_LINHAS, (l: any) => chaveParAviamento(l.aviamento_id, l.variante_aviamento_id)),
    [qBomLoss.data],
  );
  const fatorInsumo = useMemo(
    () => mapaFatorPorPar(qBomLoss.data?.etiquetas ?? SEM_LINHAS, (l: any) => chaveParInsumo(l.etiqueta_id, l.cor_id)),
    [qBomLoss.data],
  );
  // "Sem tamanho" por insumo (formato Nenhum ou sem variante com tamanho). Query SEPARADA
  // (o embed aninhado cad_etiquetas→etiquetas→variantes_etiqueta vinha vazio → tudo "Geral").
  const qSemTamanho = useQuery({
    queryKey: ["ft-etiquetas-semtamanho"],
    queryFn: async () => {
      const { data, error } = await supabase.from("etiquetas" as any).select("id, formato_tamanho, variantes_etiqueta(tamanho)");
      if (error) throw error;
      const m: Record<string, boolean> = {};
      for (const e of (data ?? []) as any[]) {
        const vs = (e.variantes_etiqueta ?? []) as any[];
        m[e.id] = (e.formato_tamanho ?? "ambos") === "nenhum" || vs.every((v) => !v.tamanho);
      }
      return m;
    },
  });
  const etqSemTamanhoMap = qSemTamanho.data ?? {};

  // urg R1: tamanho a que cada insumo está vinculado. `undefined` = carregando/falhou: NÃO imprime como "sem vínculo".
  // Falha na 1ª carga => `isReady` fica false (não imprime com quantidade de insumo duvidosa) e `leituraErro` true (o PrintFicha
  // avisa com "Tentar de novo").
  const qTamVinc = useTamanhoVinculadoInsumos();
  const tamVinc = qTamVinc.data;

  const { data: tamanhosConfig = [] } = useQuery({
    queryKey: ["ft-tamanhos", tenantId],
    enabled: !!tenantId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase.from("tenant_config").select("tamanhos_grade").eq("tenant_id", tenantId).maybeSingle();
      const raw = (data as any)?.tamanhos_grade;
      return Array.isArray(raw) && raw.length
        ? raw.map((x: any) => (typeof x === "string" ? x : x?.nome ?? x?.label ?? String(x)))
        : ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
    },
  });

  // Mesma key/select das outras leituras de `modelo-observacoes` (SelosAuxiliares, ModeloObservacoes) — que já lançam o erro.
  const qObservacoes = useQuery({
    queryKey: ["modelo-observacoes", modeloId],
    queryFn: async () => {
      const { data, error } = await supabase.from("modelo_observacoes" as any).select("id, descricao, observacao, ordem").eq("modelo_id", modeloId).order("ordem").order("created_at");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const observacoes = qObservacoes.data ?? SEM_LINHAS;

  const tecidos: TecidoRow[] = useMemo(
    () =>
      (cadTecidos as any[]).map((t) => ({
        id: t.id,
        numero: t.numero,
        tipo: t.tipo,
        artigo_id: t.artigo_id,
        consumo_cad: num(t.consumo_cad),
        loss_percent_cad: num(t.loss_percent_cad),
        custo_cad: num(t.custo_cad),
        tamanho_folha: num(t.tamanho_folha),
        preco: 0,
        largura: t.artigos?.largura_estimada ?? null,
        artigo_nome: t.artigos?.nome ?? null,
        categorias_label: t.artigo_id ? rotuloCategoriasTecido(catsTecidoPorArtigo?.get(t.artigo_id)) : "",
        etiqueta_lavagem_urls: t.artigos?.etiqueta_lavagem_urls ?? [],
        variantes: (t.cad_tecido_variantes ?? []).map((v: any) => ({
          variante_tecido_id: v.variante_tecido_id,
          ordem: v.ordem,
          multiplicador: v.multiplicador,
          quantidade_folhas: num(v.quantidade_folhas),
          metragem_planejada: num(v.metragem_planejada),
          metragem_enviada: num(v.metragem_enviada),
          variante_nome: v.variantes_tecido?.nome_variante,
          variante_cor: v.variantes_tecido?.cor?.nome,
          variante_apelido: v.variantes_tecido?.apelido?.nome,
          complementa_variante_ids: v.complementa_variante_ids ?? null,
        })),
      }))
      .sort((a, b) => {
        const ord: Record<string, number> = { tecido: 0, forro: 1, entretela: 2 };
        return (ord[a.tipo] ?? 9) - (ord[b.tipo] ?? 9) || ((a.numero ?? 0) - (b.numero ?? 0));
      }),
    [cadTecidos, catsTecidoPorArtigo],
  );

  // E1 (delta da sobra, §13.4): a ficha de corte/produção é CAD — lê os TAMANHOS. O total da cor aqui é a SOMA DOS TAMANHOS (74 digitado com sobra 2 = 72), o mesmo número que o
  // `salvar_cad_completo`/`_enviar_modelo_para_cad_core` gravam em `cad_grades` e que `montarCadPayload` usa p/ aviamento/insumo sem tamanho (a ficha de antes = a de depois).
  // O total digitado (`modelo_grades.grade_total`) segue sendo o do custo, do pedido e do tecido — NÃO passa por aqui. Card sem sobra: soma = total (nada muda).
  const grades: GradeRow[] = useMemo(
    () => (modeloGrades as any[]).map((g) => {
      const celulas = (g.grades ?? {}) as Record<string, number>;
      return { variante_numero: g.variante_numero, grades: celulas, grade_total: somaGravada(celulas) };
    }),
    [modeloGrades],
  );

  const gradeTotalGeral = useMemo(() => grades.reduce((a, g) => a + (g.grade_total || 0), 0), [grades]);

  // Comprado: lista do CAD vazia => a do BOM (com a conta do recebimento/envio ao CAD, pela grade PLANEJADA); CAD com linhas => só o CAD,
  // BOM ignorado (NUNCA somar). SEM linha em `cad` (antes da Explosão): a do BOM, também. Interno COM CAD: sempre o CAD, como sempre foi (inclusive
  // com a lista vazia). Os `useMemo` abaixo mapeiam as duas fontes pelo MESMO caminho.
  // Insumo do BOM: comprado = 2 casas (conta do recebimento da OC); interno = 4 casas, a mesma que o Salvar do Sheet grava em `cad_etiquetas`
  // (`montarCadPayload`: round4(consumo × peças do tamanho efetivo)) — a ficha de antes é a de depois. Aviamento: round4(consumo × grade total) nos dois.
  const bomEtiquetas = qBomEtiquetas.data;
  const bomAviamentos = qBomAviamentos.data;
  const usaBom = ehComprado || semCad;
  // "Qtd a Enviar" é decisão da Explosão: interno COM linha em `cad` (criada pelo Salvar do Sheet) mas ainda NÃO enviado (`enviado_cad` false/null) sai
  // com a enviar VAZIA (null → a ficha imprime em branco; T16) — a planejada e as colunas de corte ficam as do CAD. Enviado (true), CAD já cortado (`enviado_corte`, card devolvido ao Desenvolvimento)
  // ou estado ainda desconhecido: a lista do CAD como gravada.
  const zeraAEnviarDoCad = aEnviarDoCadEhZero({ ehComprado, semCad, enviadoCad: (modelo as any)?.enviado_cad, enviadoCorte: (cadRow as any)?.enviado_corte });
  const cadAviamentosFicha = useMemo(() => (zeraAEnviarDoCad ? esvaziarAEnviarAviamentos(cadAviamentos) : cadAviamentos), [zeraAEnviarDoCad, cadAviamentos]);
  const cadEtiquetasFicha = useMemo(() => (zeraAEnviarDoCad ? esvaziarAEnviarEtiquetas(cadEtiquetas) : cadEtiquetas), [zeraAEnviarDoCad, cadEtiquetas]);
  const linhasAviamento = useMemo(
    () => listaDaFicha(cadAviamentosFicha, linhasAviamentoDoBom(bomAviamentos ?? SEM_LINHAS, gradeTotalGeral), usaBom) as any[],
    [cadAviamentosFicha, bomAviamentos, gradeTotalGeral, usaBom],
  );
  const linhasEtiqueta = useMemo(
    () => listaDaFicha(cadEtiquetasFicha, linhasEtiquetaDoBom(bomEtiquetas ?? SEM_LINHAS, grades, tamVinc, ehComprado ? 2 : 4), usaBom) as any[],
    [cadEtiquetasFicha, bomEtiquetas, grades, tamVinc, ehComprado, usaBom],
  );

  // "a enviar" do aviamento: vazio (NULL) sai vazio, sem `num()`; a regra do vazio é a do GRUPO aviamento × variante (linha vazia dentro de grupo já conferido = 0).
  const aviamentos: AviamentoRow[] = useMemo(() => {
    const separar = aSepararPorLinha(linhasAviamento.map((a) => ({ grupo: chaveParAviamento(a.aviamento_id, a.variante_aviamento_id), valor: a.quantidade_separar })));
    return linhasAviamento.map((a, i) => { const fator = fatorAviamento.get(chaveParAviamento(a.aviamento_id, a.variante_aviamento_id) ?? "") ?? 1; const consumo = num(a.consumo); const preco = num(a.aviamentos?.preco); const varLbl = corApelidoLabel(a.variante?.cor?.nome, a.variante?.apelido?.nome); return ({ id: a.id, numero: a.numero, aviamento_id: a.aviamento_id, aviamento_nome: a.aviamentos?.codigo_nome, variante_label: varLbl !== "—" ? varLbl : null, consumo, grade_total: 0, quantidade_enviar: planejadaAviamento(num(a.quantidade_enviar), fator), quantidade_separar: separar[i], preco, custo_cad: roundTo(consumo * preco, 2) }); });
  }, [linhasAviamento, fatorAviamento]);

  const etiquetas: EtiquetaRow[] = useMemo(
    () => linhasEtiqueta.map((e) => ({
      id: e.id, etiqueta_id: e.etiqueta_id, etiqueta_nome: e.etiquetas?.nome ?? "—", cor_id: e.cor_id ?? null, cor_nome: e.cor?.nome ?? null, tamanho: e.etiquetas?.tamanho ?? null, consumo: num(e.consumo), quantidade_planejada: num(e.quantidade_planejada), quantidade_enviar: conferidoDoBanco(e.quantidade_enviar), enviarPorTamanho: (e.enviar_por_tamanho ?? {}) as Record<string, number | null>,
      // Sem tamanho vindo do mapa (query separada) — default true se ainda não carregou.
      semTamanho: (etqSemTamanhoMap as Record<string, boolean>)[e.etiqueta_id] ?? true,
      tamanhoVinculado: tamVinc && Object.prototype.hasOwnProperty.call(tamVinc, e.etiqueta_id) ? tamVinc[e.etiqueta_id] : null,
      fatorLoss: fatorInsumo.get(chaveParInsumo(e.etiqueta_id, e.cor_id) ?? "") ?? 1,
    })),
    [linhasEtiqueta, etqSemTamanhoMap, tamVinc, fatorInsumo],
  );

  const tamanhosAll = useMemo(() => {
    const present = new Set<string>();
    grades.forEach((g) => Object.keys(g.grades).forEach((k) => present.add(k)));
    const result = [...(tamanhosConfig as string[])];
    present.forEach((t) => { if (!result.includes(t)) result.push(t); });
    return result;
  }, [grades, tamanhosConfig]);

  const labelByNumero = useMemo(() => {
    const t1 = tecidos.find((t) => t.tipo === "tecido" && t.numero === 1);
    const m: Record<number, string> = {};
    (t1?.variantes ?? []).forEach((v) => {
      const lbl = varianteLabel({ nome: v.variante_nome, cor: v.variante_cor, apelido: v.variante_apelido });
      if (v.ordem) m[v.ordem] = lbl !== "—" ? `${v.ordem} - ${lbl}` : `${v.ordem}`;
    });
    // Comprado sem Tecido 1 no CAD: "ordem - cor - apelido" do produto, igual a CQ/Direcionamento (interno segue como sempre).
    return labelsDaFicha(m, labelsVariantesCompradas((qCompradoVars.data as any)?.variantes), ehComprado);
  }, [tecidos, qCompradoVars.data, ehComprado]);

  // Rótulo das variantes do Tecido 1 por variante_tecido_id (não por ordem) — usado pra
  // resolver "casada com {Tecido 1 · cor}" a partir de complementa_variante_ids (ver
  // casar-variantes-fatia2, Task 2).
  const tecido1LabelById = useMemo(() => {
    const t1 = tecidos.find((t) => t.tipo === "tecido" && t.numero === 1);
    const m = new Map<string, string>();
    (t1?.variantes ?? []).forEach((v) => {
      if (!v.variante_tecido_id) return;
      const lbl = varianteLabel({ nome: v.variante_nome, cor: v.variante_cor, apelido: v.variante_apelido });
      if (lbl !== "—") m.set(v.variante_tecido_id, lbl);
    });
    return m;
  }, [tecidos]);

  const ocLinksByKey = useMemo(() => {
    const tmp: Record<string, { prioridade: number; num: string }[]> = {};
    for (const l of ocLinks as any[]) {
      const num = l.oc_item?.ocs_tecido?.numero_pedido;
      if (!num) continue;
      const key = `${l.tipo}-${l.numero}-${l.ordem}-${l.variante_tecido_id}`;
      (tmp[key] ??= []).push({ prioridade: Number(l.prioridade ?? 1), num });
    }
    const out: Record<string, string[]> = {};
    Object.entries(tmp).forEach(([k, arr]) => {
      out[k] = arr.sort((a, b) => a.prioridade - b.prioridade).map((x) => x.num);
    });
    return out;
  }, [ocLinks]);

  const composicao = useMemo(() => {
    // Hierarquia fixa: tecido > forro > entretela (e por número dentro do tipo).
    const tipoOrder: Record<string, number> = { tecido: 0, forro: 1, entretela: 2 };
    const lines = (cadTecidos as any[])
      .slice()
      .sort((a, b) => ((tipoOrder[a.tipo] ?? 9) - (tipoOrder[b.tipo] ?? 9)) || a.numero - b.numero)
      .map((t) => {
        const c = (t.artigos?.composicao ?? "").trim();
        // Junta tudo numa linha só (quebras → espaço); cada linha = um tecido.
        return c ? `${tecLabel(t.tipo, t.numero)}: ${c.replace(/\s+/g, " ").trim()}` : null;
      })
      .filter(Boolean);
    return lines.join("\n");
  }, [cadTecidos]);

  // P-57 — o que a ficha ainda espera / o que falhou. O BOM do comprado só é necessário quando a lista do CAD vem vazia (CAD de comprado só
  // ganha `cad_etiquetas` no recebimento): leitura do BOM que falha com a lista do CAD já preenchida não impede imprimir. SEM linha em `cad` o BOM
  // (tecidos, aviamentos e insumos) é a ÚNICA fonte: conta sempre — e só então, porque só então as leituras estão ligadas.
  const aviamentosCadPronto = !cadId || qAviamentos.data !== undefined;
  const etiquetasCadPronto = !cadId || qEtiquetas.data !== undefined;
  const precisaBomAviamentos = semCad || (ehComprado && aviamentosCadPronto && cadAviamentos.length === 0);
  const precisaBomEtiquetas = semCad || (ehComprado && etiquetasCadPronto && cadEtiquetas.length === 0);
  const todas: { q: LeituraFicha; ativa: boolean }[] = [
    { q: qModelo, ativa: true },
    { q: qCad, ativa: true },
    { q: qGrades, ativa: true },
    { q: qTecidos, ativa: !!cadId },
    { q: qBomTecidos, ativa: semCad },
    { q: qCats, ativa: artigoIdsTecidos.length > 0 },
    { q: qAviamentos, ativa: !!cadId },
    { q: qEtiquetas, ativa: !!cadId },
    { q: qSemTamanho, ativa: true },
    { q: qObservacoes, ativa: true },
    { q: qTamVinc, ativa: true },
    { q: qCompradoVars, ativa: ehComprado },
    { q: qBomAviamentos, ativa: precisaBomAviamentos },
    { q: qBomEtiquetas, ativa: precisaBomEtiquetas },
    { q: qBomLoss, ativa: true },
  ];
  const leituras = estadoLeituras(todas);
  // Em ref: o callback devolvido é ESTÁVEL (o PrintFicha o guarda em ref de qualquer jeito) e relê o estado mais recente das queries.
  const todasRef = useRef(todas);
  todasRef.current = todas;
  const refazerLeitura = useCallback(() => {
    for (const { q, ativa } of todasRef.current) if (ativa && q.isError && q.data === undefined) void q.refetch();
  }, []);
  const atualizando = todas.some(({ q, ativa }) => ativa && q.isFetching);
  const tentandoDeNovo = todas.some(({ q, ativa }) => ativa && q.isError && q.data === undefined && q.isFetching);

  return {
    modelo,
    cadRow,
    semCad,
    previsaoEntrega: (cadRow as any)?.data_previsao_corte ?? undefined,
    observacoesMolde: (cadRow as any)?.observacoes_molde ?? undefined,
    tecidos,
    grades,
    tamanhosAll,
    aviamentos,
    etiquetas,
    gradeTotalGeral,
    labelByNumero,
    composicao,
    observacoes: observacoes as ObsRow[],
    ocLinksByKey,
    tecido1LabelById,
    // Só está "pronto" quando TODA leitura necessária trouxe DADO (modelo, CAD, grade, tecidos/categorias, aviamentos/insumos/observações do
    // CAD, tamanhos vinculados e, p/ comprado, produto espelho + BOM quando a lista do CAD vem vazia). Evita imprimir a ficha em branco no
    // 1º clique (cache frio) e, P-57, decidir "vazio" a partir de leitura que falhou (`isFetched` também vale depois de falha).
    isReady: leituras.pronto,
    leituraErro: leituras.erro,
    atualizando,
    refazerLeitura,
    tentandoDeNovo,
  };
}
