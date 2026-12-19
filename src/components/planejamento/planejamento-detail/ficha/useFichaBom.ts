// F3.2 — estado EDITÁVEL do BOM no Sheet do Planejamento + carga + handlers. PORTA (cópia) do PanelContent
// do Desenvolvimento (ModeloDetailPanel.tsx — carga :870-1038, herança :1452-1468, handlers :2435-2652),
// que fica INTOCADO até a F5 (decisão travada 8). Diferenças DELIBERADAS (registradas no plano F3.2):
//  • G-mockup R5: o pré-preenchimento com `tecidos_planejados` só roda com o BOM VAZIO (ficha-calc).
//  • CAD (F3.3): o estado mora no useFichaCad; aqui ficam a propagação BOM→CAD do updateBlock (Dev :2441-2456, + artigo)
//    e o CAD→BOM (`aplicarConsumoDoCad`, Dev :1187-1210).
//  • Carga num efeito ÚNICO (as 5 queries juntas) + `hidratarTick`, p/ "descartar e recarregar" reaplicar
//    mesmo quando o refetch devolve dados idênticos (structural sharing do React Query não troca a ref).
//  • "Tocado" também como ESTADO (alimenta o "não salvo" — useFichaGuarda); `toggleGradeAuto` marca tocado
//    (no Dev não marca, e a redistribuição podia ser sobrescrita por uma recarga).
//  • Confirmar "Apagar grade preenchida?" (troca do Tecido 1) marca o #Erro de grade (no Dev não marca).
//  • Marcadores do #Erro em ref (só o Salvar lê).
//  • R5a (re-check do guardião): com o BOM TOCADO a carga não sobrescreve (igual ao Dev), mas COMPARA o BOM que chegou
//    com a referência do usuário (`aoRecarregarComTocado` → o orquestrador acende "Tecidos & BOM" se divergir). O Dev só
//    retorna — tem o mesmo buraco, que fica lá (decisão travada 8; aviso ao dono no plano, §7 D5).
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { destrincharMaiorResto, distribuiAncora, distribuiTotal, somaProporcao } from "@/lib/grade-proporcao";
import { temDistribuicao } from "@/lib/distribuicao-produto";
import type { EstadoGrade } from "@/lib/grade-sobra";
import { tamanhosVisiveis } from "@/lib/tamanho-exibicao";
import type { TamanhoTipo } from "@/lib/tamanho";
import {
  makeEmptyBlocks, recomputeAviamento, recomputeBlock,
  remapGradesAposRemocao, removerVarianteDoBloco,
  type AviamentoRow, type GradeRow, type ModeloEtiquetaRow, type OcAlloc, type TecidoBlock,
} from "@/components/desenvolvimento/modelo-detail/types";
import type { Draft } from "@/components/planejamento/modelo-shared";
import {
  acompanharBase, aviamentoNovo, comLossDeNascimento, deveHidratarCarga, estadoBomDoServidor, hidratarAviamentos, hidratarBlocos, hidratarEtiquetas, hidratarGrades, insumoNovo,
  coresComSobraPendente, estadoDaCorDaLinha, marcasPorCor, relevantArtigoIds, tecido1Slots,
  type EstadoBom, type FlagsBom,
} from "./ficha-calc";
import { recomputarEtiquetaComGrade, type PatchBlocoCad } from "./ficha-cad";
import type { FichaDados } from "./useFichaDados";
import type { PatchCopia } from "@/components/desenvolvimento/importar/importar-copia";
import { patchCadDoImport } from "./importar-ficha";
import { blocoComCoresDoServidor, ehTecido1, motivoCorLacrada, patchBlocoTravadoPeloLacre } from "@/lib/lacrado";
import { corAcrescentadaPerdeuGrade, desfazerMudancasTravadasPeloLacre, type FichaDevolvidaPeloLacre } from "./lacre-desfazer";

const MAPA_VAZIO: Record<string, string> = {};

const FLAGS_ZERO: FlagsBom = { grade: false, consumo: false, aviamentos: false };

export type ConfirmGrade = { msg: string; onConfirm: () => void } | null;

export function useFichaBom({ modeloId, habilitada, dados, tecidosPlanejados, proporcoes, proporcoesBase, setDraftTracked, aoRecarregarComTocado, aoMudarBloco, gradeExterna = false, tamanhoTipo = null, lossPadrao, gradeLacrada = false }: {
  modeloId: string | null;
  habilitada: boolean;
  dados: FichaDados;
  tecidosPlanejados: string[];
  proporcoes: Record<string, number>;
  /** E1 (delta da sobra) — a proporção do card como o SERVIDOR a tem (a base do rascunho): a confirmação da sobra só vale com a MESMA proporção. Omitido/nulo = não conferida (só total + tamanhos contam). */
  proporcoesBase?: Record<string, number> | null;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  /** R5a — a carga chegou com o BOM local JÁ tocado: recebe o BOM do SERVIDOR (montado pelas MESMAS funções da carga). */
  aoRecarregarComTocado?: (servidor: EstadoBom) => void;
  /** F3.3 — consumo/%loss/artigo de um bloco mudaram por AÇÃO do usuário: leva à linha do CAD (useFichaCad). */
  aoMudarBloco?: (tipo: string, numero: number, patch: PatchBlocoCad) => void;
  /** F3.4 — comprado: a grade é a cor × tamanho do produto (fora da ficha) — Tecido 1 e grade não se tocam. */
  gradeExterna?: boolean;
  /** loss-geral T9 — % Loss padrão da loja (lido por quem monta a tela, `useLossPadrao`): a linha NOVA (+ aviamento, + insumo, 1º artigo num bloco vazio) nasce com ele.
   *  Ausente (carregando/erro/loja sem padrão) = 0, como antes. NUNCA entra na carga nem no CAD. */
  lossPadrao?: number;
  /** P-120 A (plano `2026-09-29-tamanho-em`, fix I-1) — `draft.tamanho_tipo`: quando presente, a Grade Total
   *  digitada SEM proporção (`distribuiTotal` no ramo "divide igualmente") reparte só entre os tamanhos
   *  VISÍVEIS (`tamanhosVisiveis`), não toda a grade da loja — a tela mostra só o lado escolhido, então
   *  dividir por todos preenchia numerações ocultas por engano. Omitido/null = comportamento de sempre
   *  (divide por TODOS os `tamanhos`, como antes desta fix). */
  tamanhoTipo?: TamanhoTipo | null;
  /** Lacrado (dez/2026, Task 6) — o card está FECHADO: a grade PLANEJADA do interno não muda (o servidor também recusa). Os handlers abaixo viram no-op e a herança de cor não copia grade; consumo e
   *  aviamentos seguem livres. Valor + REF: os dois pedidos de confirmação ("Trocar o Tecido 1…" e "Remover variante com grade") e o Importar rodam depois do clique e leem o estado ATUAL (o lacre pode chegar com o diálogo na tela). Comprado (`gradeExterna`) tem a própria trava (RevendaSetores). */
  gradeLacrada?: boolean;
}) {
  // Sempre a versão atual do callback (o efeito da carga não o tem nas dependências).
  const aoRecarregarRef = useRef(aoRecarregarComTocado);
  aoRecarregarRef.current = aoRecarregarComTocado;
  const gradeLacradaRef = useRef(gradeLacrada);
  gradeLacradaRef.current = gradeLacrada;
  const aoMudarBlocoRef = useRef(aoMudarBloco);
  aoMudarBlocoRef.current = aoMudarBloco;
  const [blocks, setBlocks] = useState<TecidoBlock[]>(makeEmptyBlocks);
  const [aviamentosState, setAviamentosState] = useState<AviamentoRow[]>([]);
  const [etiquetasState, setEtiquetasState] = useState<ModeloEtiquetaRow[]>([]);
  const [grades, setGrades] = useState<GradeRow[]>([]);
  // Grade automática LIGADA por padrão (Dev :764-766).
  const [gradeAuto, setGradeAuto] = useState(true);
  const [hidratado, setHidratado] = useState(false);
  const [hidratarTick, setHidratarTick] = useState(0);
  // I1 (fix round 1) — incrementado a cada carga bem-sucedida; entra nas deps dos 3 efeitos de
  // recálculo de preço (ver comentário na seção de Carga abaixo).
  const [cargaSeq, setCargaSeq] = useState(0);
  // "Apagar grade preenchida?" — ação adiada até confirmar (Dev :659-661, :3221-3237).
  const [confirmGrade, setConfirmGrade] = useState<ConfirmGrade>(null);
  const confirmGradeRef = useRef<ConfirmGrade>(null);
  confirmGradeRef.current = confirmGrade;
  // Destaque do "Importar dados" (o diálogo é da F3.3; o estado já nasce aqui p/ as seções).
  const [camposCopiados, setCamposCopiados] = useState<Set<string>>(() => new Set());
  const [tocado, setTocado] = useState(false);
  const colecoesTouchadasRef = useRef(false);
  // Re-review E (fix round 2, RULING do controlador) — paridade com o Dev, que regrava o BOM a todo
  // Salvar: quando o BOM do SERVIDOR está VAZIO, a carga pré-preenche Tecido 1..N a partir de
  // `tecidos_planejados` (hidratarBlocos, ficha-calc :120-128) SEM marcar como tocado — sem isto,
  // `capturar.gravar=false` e o Salvar nunca grava o que o usuário está vendo na tela. Esta ref
  // sinaliza "há um pré-preenchimento pendente de gravação" p/ o `capturar` do useFichaTecnica somar
  // à condição de `gravar`, sem acender o "não salvo" (o usuário não tocou em nada).
  const prefillPendenteRef = useRef(false);
  const flagsRef = useRef<FlagsBom>(FLAGS_ZERO);
  const estadoRef = useRef<EstadoBom>({ blocks, aviamentos: aviamentosState, etiquetas: etiquetasState, grades });
  estadoRef.current = { blocks, aviamentos: aviamentosState, etiquetas: etiquetasState, grades };

  const marcarTocado = () => {
    if (colecoesTouchadasRef.current) return;
    colecoesTouchadasRef.current = true;
    setTocado(true);
  };
  const limparTocado = () => { colecoesTouchadasRef.current = false; setTocado(false); prefillPendenteRef.current = false; };
  const marcarFlag = (k: keyof FlagsBom) => { flagsRef.current = { ...flagsRef.current, [k]: true }; };
  const limparFlags = () => { flagsRef.current = FLAGS_ZERO; };

  // Ruling 56 (E1): números das cores do Tecido 1 "já vistas" (a herança de grade só vale para a cor ACRESCENTADA na sessão — ver o efeito de herança abaixo) e a
  // `cargaSeq` em que esse conjunto foi aprendido.
  const coresVistasRef = useRef<Set<number> | null>(null);
  const cargaVistaRef = useRef(-1);
  // Os números das cores que o USUÁRIO acrescentou nesta sessão (zerado a cada carga e na troca de card): só elas podem herdar a grade da 1ª linha com quantidade.
  const coresAcrescentadasRef = useRef<Set<number>>(new Set());
  // Rodada 3 (Ruling 59): as acrescentadas cuja PRÓPRIA linha o usuário já editou (total/célula/import) — essas deixam de acompanhar a linha-base. Acrescentadas MENOS editadas =
  // as "herdadas não tocadas", cuja linha é sempre a cópia atual da base.
  const coresEditadasRef = useRef<Set<number>>(new Set());
  // Trocar de card na MESMA instância (ex.: Dialog → Sheet do card recém-criado) zera tudo (Dev :674-690).
  useEffect(() => {
    setBlocks(makeEmptyBlocks());
    setAviamentosState([]);
    setEtiquetasState([]);
    setGrades([]);
    setHidratado(false);
    setConfirmGrade(null);
    setCamposCopiados(new Set());
    colecoesTouchadasRef.current = false;
    setTocado(false);
    prefillPendenteRef.current = false;
    flagsRef.current = FLAGS_ZERO;
    setCargaSeq(0);
    coresVistasRef.current = null; // Ruling 56: o card novo recomeça a lista de cores "já vistas" na próxima carga
    cargaVistaRef.current = -1;
    coresAcrescentadasRef.current = new Set();
    coresEditadasRef.current = new Set();
  }, [modeloId]);

  // Variante → artigo dos pools (Dev :776-803): alimenta substitutos órfãos e o custo pelo maior preço.
  const relevantes = useMemo(
    () => relevantArtigoIds({
      planejados: tecidosPlanejados ?? [],
      extras: [...dados.artigosForro.map((a) => a.id), ...dados.artigosEntretela.map((a) => a.id)],
      blocks,
    }),
    [tecidosPlanejados, dados.artigosForro, dados.artigosEntretela, blocks],
  );
  const qVarianteArtigo = useQuery({
    queryKey: ["plan-ficha-variante-artigo", relevantes.join(",")],
    enabled: habilitada && relevantes.length > 0,
    // I3 (fix round 1): a key muda a cada artigo novo do bloco (`relevantes` deriva de `blocks`) e sem
    // isto a query desmonta/remonta (isLoading) a cada troca — as seções que dependem do mapa somem por
    // um instante ("Carregando…") e um Salvar nessa janela perde a edição. Mantém o mapa ANTERIOR
    // visível enquanto o novo artigo resolve (TanStack v5).
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.from("variantes_tecido").select("id, artigo_id").in("artigo_id", relevantes);
      if (error) throw error;
      const m: Record<string, string> = {};
      (data ?? []).forEach((v: any) => { if (v.artigo_id) m[v.id] = v.artigo_id; });
      return m;
    },
  });
  const varianteArtigoMap = qVarianteArtigo.data ?? MAPA_VAZIO;
  const varianteArtigoMapPronto = relevantes.length === 0 || qVarianteArtigo.isSuccess;
  const varianteArtigoMapRef = useRef(varianteArtigoMap);
  varianteArtigoMapRef.current = varianteArtigoMap;

  // ── Carga (Dev :870-957, :976-984, :1029-1038) ── só com as 5 queries prontas, ESTÁVEIS e NADA tocado.
  // `cargaSeq` (I1, fix round 1): incrementado a cada carga bem-sucedida (ramo sem toque). Entra nas
  // deps dos 3 efeitos de recálculo de preço abaixo — sem ele, do 2º card em diante o recompute só
  // dispara se a query da PRÓPRIA coleção mudou no MESMO commit da carga; se `artigoMap`/`aviamentoMap`/
  // `etiquetaMap`/`frozenPrecos` já estavam quentes no cache (2º card do mesmo catálogo), a carga hidrata
  // com `custo_previsto` CRU do banco e nenhum efeito recalcula. O Dev resolve isso fazendo hidratação e
  // recálculo dependerem da MESMA query (`ModeloDetailPanel.tsx:959-965`, `:986-999`, `:1010-1017` — o
  // próprio array de dados hidratado é a dependência); aqui a carga é 1 efeito único com 5 fontes, então
  // um contador dedicado que muda toda vez que ela roda cobre o mesmo caso.
  const planejadosKey = JSON.stringify(tecidosPlanejados ?? []);
  useEffect(() => {
    // I2 (fix round 1) — as 5 queries do BOM resolvem em commits separados; com QUALQUER uma em
    // refetch, a carga espera (mesma receita do gate do CAD no Dev, `:1047-1054`,
    // `cadRowDevFetching || tecidosDataFetching`; extraída em `deveHidratarCarga`, ficha-calc.ts,
    // p/ ser testável). Sem isto: (a) sem toque, um refetch parcial re-hidrata com o cache VELHO
    // das outras 4 — a tela volta ao estado de antes por um instante, e uma edição nessa janela faz
    // o Salvar seguinte gravar o dado velho; (b) com toque, `aoRecarregarComTocado` recebe um BOM
    // MISTO (novo+velho) e acende um conflito "Tecidos & BOM" falso.
    const { tecidosData, ocLinksData, aviamentosData, etiquetasData, gradesData } = dados;
    // F3.3 — `cadPronto`: o CAD hidrata no MESMO instante (useFichaCad segue `cargaSeq`); com a ficha tocada, o CAD
    // do servidor vai junto na comparação (`aoRecarregarComTocado` — o orquestrador lê `dados.cadData`).
    if (!deveHidratarCarga({ habilitada, bomFetching: dados.bomFetching, tecidosData, ocLinksData, aviamentosData, etiquetasData, gradesData, cadPronto: dados.cadData !== undefined })) return;
    // Narrowing local p/ o TS (deveHidratarCarga já garante isto em runtime — ela é a fonte da decisão).
    if (!tecidosData || !ocLinksData || !aviamentosData || !etiquetasData || !gradesData) return;
    // Item E (fix round 3, (b)) — o BOM do SERVIDOR chegou NÃO-vazio (alguém — ex.: outro usuário pelo Dev
    // — gravou tecidos de verdade): zera o prefill pendente ANTES dos dois ramos abaixo. Vale nos DOIS: (i)
    // ramo COM toque (R5a) — outra pessoa completou o BOM enquanto eu tinha só o prefill (BOM do servidor
    // vazio na MINHA carga) e nesse meio-tempo toquei outra coisa do BOM; sem zerar aqui, minha próxima
    // captura ainda somaria `prefillPendenteRef` a `gravar`, arriscando escrever por cima; (ii) ramo SEM
    // toque (hidrata) — o cenário do bug do topo do item E: sem isto, a carga que confirma "o BOM mudou de
    // verdade" (disparada por `bomMudouNoServidor`/refetch após o P0409) hidrataria de novo com os dados
    // NOVOS do servidor mas manteria `prefillPendenteRef=true` de antes, e o PRÓXIMO Salvar voltaria a somar
    // a pendência a `gravar` — mesmo já não fazendo sentido (o servidor não está mais vazio).
    if (tecidosData.tecidos.length > 0) prefillPendenteRef.current = false;
    // Colab: com alguma coleção tocada NÃO sobrescreve — mas COMPARA (R5a do re-check do guardião). O `aoMudarNoServidor`
    // só confere quando o rev chega com o BOM JÁ tocado; se o rev chegou com o BOM INTOCADO (ele só invalidou) e o usuário
    // tocou ANTES de o refetch chegar, é AQUI que o BOM alheio aparece — sem comparar, o Salvar passaria o `.eq("rev")`
    // (o merge já avançou o rev) e `salvar_modelo_bom(_rev_base:null)` sobrescreveria o BOM de outra pessoa sem aviso.
    // Cobre também o refetch de foco. O orquestrador compara a assinatura × referência e acende "Tecidos & BOM".
    if (colecoesTouchadasRef.current) {
      aoRecarregarRef.current?.(estadoBomDoServidor({
        tecidos: tecidosData.tecidos, variantes: tecidosData.variantes, ocLinks: ocLinksData,
        aviamentos: aviamentosData, etiquetas: etiquetasData, grades: gradesData,
        planejados: JSON.parse(planejadosKey) as string[],
      }));
      return;
    }
    const planejadosAgora = JSON.parse(planejadosKey) as string[];
    setBlocks(hidratarBlocos({ tecidos: tecidosData.tecidos, variantes: tecidosData.variantes, ocLinks: ocLinksData, planejados: planejadosAgora }));
    setAviamentosState(hidratarAviamentos(aviamentosData));
    setEtiquetasState(hidratarEtiquetas(etiquetasData));
    setGrades(hidratarGrades(gradesData));
    setHidratado(true);
    setCargaSeq((n) => n + 1);
    // Item E (fix round 2) — MESMA condição de `hidratarBlocos` (ficha-calc :123): BOM do servidor
    // vazio E há algo em `tecidos_planejados` p/ pré-preencher. Marca pendência SEM tocar (o
    // pré-preenchimento não é edição do usuário) — o `capturar` do useFichaTecnica soma isto à
    // condição de `gravar`, senão o Salvar nunca grava o Tecido 1..N que a tela está mostrando.
    if (tecidosData.tecidos.length === 0 && planejadosAgora.some((a) => !!a)) {
      prefillPendenteRef.current = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habilitada, dados.bomFetching, dados.tecidosData, dados.ocLinksData, dados.aviamentosData, dados.etiquetasData, dados.gradesData, dados.cadData, planejadosKey, hidratarTick]);

  // Preços chegam DEPOIS da carga (Dev :959-1027): recalcula SÓ custo_previsto. Guarda de mapa vazio +
  // guarda de no-op (só troca o array se algum custo mudou) — sem ciclo. `cargaSeq` nas deps (I1): garante
  // que TODA carga (inclusive quando o preço já estava em cache) dispara o recompute — ver comentário acima.
  useEffect(() => {
    if (Object.keys(dados.aviamentoMap).length === 0) return;
    setAviamentosState((rows) => {
      if (!rows.length) return rows;
      const next = rows.map((r) => recomputeAviamento(r, dados.aviamentoMap));
      return next.some((r, i) => r.custo_previsto !== rows[i].custo_previsto) ? next : rows;
    });
  }, [dados.aviamentoMap, dados.aviamentosData, cargaSeq, hidratarTick]);
  useEffect(() => {
    if (Object.keys(dados.etiquetaMap).length === 0) return;
    setEtiquetasState((rows) => {
      if (!rows.length) return rows;
      const next = rows.map((r) => recomputarEtiquetaComGrade(r, dados.etiquetaMap, grades, gradeExterna));
      return next.some((r, i) => r.custo_previsto !== rows[i].custo_previsto) ? next : rows;
    });
    // urg R1: `grades` nas deps — mudar a grade muda o fator do insumo vinculado a um tamanho.
  }, [dados.etiquetaMap, dados.etiquetasData, grades, gradeExterna, cargaSeq, hidratarTick]);
  useEffect(() => {
    if (Object.keys(dados.artigoMap).length === 0) return;
    setBlocks((bs) => {
      if (!bs.length) return bs;
      // Custo congelado pela OC vinculada (Fase B): recomputeBlock usa `frozenPrecos["tipo|numero"]`.
      const next = bs.map((b) => recomputeBlock(b, dados.artigoMap, varianteArtigoMap, dados.frozenPrecos));
      return next.some((b, i) => b.custo_previsto !== bs[i].custo_previsto) ? next : bs;
    });
  }, [dados.artigoMap, varianteArtigoMap, dados.frozenPrecos, dados.tecidosData, cargaSeq, hidratarTick]);

  // Herança de grade (Dev :1441-1468): variante nova do Tecido 1 herda a grade da 1ª. Monotônica.
  // E1 (desenho 5.2): as cores do Tecido 1 NÃO param no 1º buraco — `tecido1VarianteIds` traz todas e `tecido1VarianteNumeros` o número de cada uma
  // (= o slot; num card legado com as cores 1–7 e 9, a última é a 9 e a herança não fabrica a 8).
  const tecido1Cores = useMemo(() => tecido1Slots(blocks), [blocks]);
  const tecido1VarianteIds = useMemo(() => tecido1Cores.map((c) => c.id), [tecido1Cores]);
  const tecido1VarianteNumeros = useMemo(() => tecido1Cores.map((c) => c.numero), [tecido1Cores]);
  // Ruling 56 (E1, D4): AO CARREGAR o card a herança NUNCA roda — cor do Tecido 1 sem linha de grade aparece VAZIA (0/0) e o Salvar não cria linha para ela (a herança
  // copiava a 1ª linha e o Salvar a gravava: dado fabricado, e o kit da correção pulava o card). Só a cor ACRESCENTADA pelo usuário na sessão herda (como sempre).
  // Como saber qual é "acrescentada": `coresVistasRef` guarda os números de cor já vistos; a carga (`cargaSeq` novo) REAPRENDE esse conjunto e zera acrescentadas/editadas
  // SEM herdar; depois, todo número que aparece fora do conjunto entra em `coresAcrescentadasRef` e PERMANECE lá até a cor sair do Tecido 1 / a próxima carga.
  // Ruling 59: a cor acrescentada e ainda NÃO editada ("seguidora") ACOMPANHA a linha-base (`acompanharBase`) — o `NumberInput` chama `onChange` a cada TECLA, e digitar "90" no
  // total da cor 1 passa por 9 → 90: com cópia única, as outras ficariam em 9. Editar a própria linha (`updateGradeTotal`/`updateGradeCell`/import) tira a cor das seguidoras.
  // `grades` nas dependências: a cor pode ser posta ANTES de existir uma linha com quantidade (card novo: cores 1, 2, 3 e só depois a grade da 1ª). Só chama `setGrades`
  // quando algo de fato muda (`acompanharBase` devolve a mesma referência senão).
  useEffect(() => {
    if (gradeExterna || !hidratado) return;
    const vistas = coresVistasRef.current;
    if (vistas === null || cargaVistaRef.current !== cargaSeq) {
      cargaVistaRef.current = cargaSeq;
      coresVistasRef.current = new Set(tecido1VarianteNumeros);
      coresAcrescentadasRef.current = new Set();
      coresEditadasRef.current = new Set();
      return;
    }
    const acrescentadas = coresAcrescentadasRef.current;
    const editadas = coresEditadasRef.current;
    for (const n of tecido1VarianteNumeros) if (!vistas.has(n)) acrescentadas.add(n);
    coresVistasRef.current = new Set(tecido1VarianteNumeros);
    const presentes = new Set(tecido1VarianteNumeros);
    for (const n of Array.from(acrescentadas)) if (!presentes.has(n)) acrescentadas.delete(n); // a cor saiu do Tecido 1 (remover / trocar o tecido)
    for (const n of Array.from(editadas)) if (!presentes.has(n)) editadas.delete(n);
    const seguidoras = tecido1VarianteNumeros.filter((n) => acrescentadas.has(n) && !editadas.has(n));
    // Lacrado: a cor nova NÃO herda a grade (criaria linha de grade num card fechado e o servidor recusaria o Salvar) — fica vazia (0/0) e deixa de ser "seguidora".
    if (gradeLacradaRef.current) { for (const n of seguidoras) editadas.add(n); return; }
    if (seguidoras.length === 0 || acompanharBase(grades, seguidoras) === grades) return;
    setGrades((prev) => acompanharBase(prev, seguidoras));
  }, [tecido1VarianteNumeros, hidratado, cargaSeq, grades, gradeExterna, gradeLacrada]);

  const tamanhos = dados.tamanhos;
  const frozen = dados.frozenPrecos;

  // Fix I-1 (review T3+T7) + ruling R-1 (re-review) — tamanhos do LADO ESCOLHIDO pro "Tamanho em" do card, pra
  // alimentar o `visiveis` de `distribuiTotal` (ramo "divide igualmente", Σprop == 0). `comValor` junta os com
  // proporção > 0 OU quantidade > 0 em QUALQUER variante da grade JÁ carregada (mesma regra do
  // `ModeloGradeSection`, aqui recalculada sobre o estado do ficha em vez de props) — mas aqui só serve pra
  // computar `tamanhosVisiveis` (que decide o que aparece na TELA); o `alvo` da divisão exclui os itens
  // `esmaecido` (soltos do lado NÃO escolhido, visíveis só porque já têm valor — R-1: recebem cota igual seria
  // reescrever um dado do OUTRO lado sem a pessoa ter pedido isso; eles mantêm o valor que já tinham, a
  // divisão nem toca neles). Sem `tamanhoTipo`, `tamanhosVisiveisLista` fica igual a `tamanhos` (== o
  // comportamento de sempre do `distribuiTotal`, sem o parâmetro `visiveis`).
  const tamanhosVisiveisLista = useMemo(() => {
    if (!tamanhoTipo) return tamanhos;
    const comValor = new Set<string>();
    for (const t of tamanhos) {
      if (Number(proporcoes?.[t]) > 0) { comValor.add(t); continue; }
      for (const g of grades) if (Number(g.grades?.[t]) > 0) { comValor.add(t); break; }
    }
    return tamanhosVisiveis(tamanhos, tamanhoTipo, comValor)
      .filter((v) => !v.esmaecido) // R-1: exclui do "alvo" da divisão igual — só o LADO escolhido recebe cota.
      .map((v) => v.chave);
  }, [tamanhos, tamanhoTipo, proporcoes, grades]);

  // ── Handlers (Dev :2435-2652) ──
  const updateBlock = (idx: number, patch: Partial<TecidoBlock>) => {
    // Lacrado: trocar o tecido do Tecido 1 (apaga as cores) ou tirar um substituto com cor que tem peça mudaria a grade — barra (consumo, %loss etc. passam).
    if (gradeLacradaRef.current && patchBlocoTravadoPeloLacre({ bloco: blocks[idx], patch, grades, varianteArtigoMap })) return;
    marcarTocado();
    // Só consumo/%loss mudam a metragem (#Erro); trocar artigo/substituto não.
    if (patch.consumo !== undefined || patch.loss_percent !== undefined) marcarFlag("consumo");
    // (Dev :2441-2456 — propagação BOM→CAD: no fim do `applyPatch`, abaixo — F3.3.)
    const target = blocks[idx];
    const isTecido1 = target?.tipo === "tecido" && target?.numero === 1;
    const applyPatch = () => {
      setBlocks((bs) => bs.map((b, i) => {
        if (i !== idx) return b;
        // loss-geral T9: o 1º artigo num bloco VAZIO leva o % Loss padrão (só aqui; o marcador/CAD abaixo seguem pelo `patch` do usuário, como antes).
        let merged = { ...b, ...comLossDeNascimento(b, patch, lossPadrao) };
        // Substituto removido: descarta variantes que pertenciam a ele (ficariam órfãs fora do pool).
        if (patch.artigoIdsExtra !== undefined) {
          const pool = new Set<string>([merged.artigo_id, ...merged.artigoIdsExtra].filter(Boolean) as string[]);
          const variantes = merged.variantes.map((v) => (v && varianteArtigoMap[v] && !pool.has(varianteArtigoMap[v]) ? null : v));
          merged = { ...merged, variantes };
        }
        return recomputeBlock(merged, dados.artigoMap, varianteArtigoMap, frozen);
      }));
      // F3.3 — propagação BOM → CAD (Dev :2441-2456) + artigo (T4): consumo/%loss/artigo do bloco vão à linha do CAD do
      // mesmo tipo+número. Aqui dentro p/ valer também depois do "Apagar grade preenchida?" (troca do Tecido 1).
      if (target && (patch.consumo !== undefined || patch.loss_percent !== undefined || patch.artigo_id !== undefined)) {
        aoMudarBlocoRef.current?.(target.tipo, target.numero, { consumo: patch.consumo, loss_percent: patch.loss_percent, artigo_id: patch.artigo_id });
      }
    };
    // Trocar o artigo do Tecido 1 zera as variantes; a grade é indexada por elas → confirma e limpa.
    if (!gradeExterna && isTecido1 && patch.artigo_id !== undefined && patch.artigo_id !== target.artigo_id) {
      const hasGrade = grades.some((g) => g.grade_total > 0 || Object.values(g.grades || {}).some((v) => (v ?? 0) > 0));
      if (hasGrade) {
        setConfirmGrade({
          msg: "Trocar o Tecido 1 vai apagar a grade preenchida. Continuar?",
          // m2 (fix round 1): reforça o tocado no próprio onConfirm — a confirmação roda depois,
          // desacoplada do clique que abriu o diálogo; não confia só no marcarTocado() do topo do handler.
          // Lacrado: o pedido pode ficar na tela enquanto OUTRA pessoa fecha o produto — apagar a grade agora a mudaria num card travado (o Salvar seria recusado).
          onConfirm: () => { if (gradeLacradaRef.current) return; marcarTocado(); setGrades([]); marcarFlag("grade"); applyPatch(); },
        });
        return;
      }
      setGrades([]);
    }
    applyPatch();
  };

  const updateBlockVariante = (idx: number, vIdx: number, value: string | null) => {
    // Lacrado: trocar/tirar a cor do Tecido 1 que tem peça muda a grade; tirar uma cor SEM peça que vem antes de uma COM peça renumera a grade (o banco recusa) — barra os
    // dois (`motivoCorLacrada`). Pôr cor em espaço vazio, trocar cor sem peça e tirar cor sem peça depois da última com peça passam.
    if (gradeLacradaRef.current && motivoCorLacrada({ bloco: blocks[idx], vIdx, value, grades })) return;
    marcarTocado();
    marcarFlag("consumo");
    const target = blocks[idx];
    const isTecido1 = target?.tipo === "tecido" && target?.numero === 1;
    const applyChange = () => {
      setBlocks((bs) => bs.map((b, i) => {
        if (i !== idx) return b;
        if (!value) {
          // Remove SÓ a variante alvo e desloca as seguintes (sem cascata).
          return recomputeBlock(removerVarianteDoBloco(b, vIdx), dados.artigoMap, varianteArtigoMap, frozen);
        }
        const variantes = [...b.variantes];
        const oc_links = (b.oc_links ?? []).map((a) => [...(a ?? [])]);
        while (oc_links.length < 10) oc_links.push([]);
        const complementas: (string[] | null)[] = [...(b.complementas ?? [])];
        while (complementas.length < 10) complementas.push(null);
        const prev = variantes[vIdx];
        variantes[vIdx] = value;
        // Trocou de variante: OC e casamento eram da ANTIGA — zera os dois.
        if (prev !== value) { oc_links[vIdx] = []; complementas[vIdx] = null; }
        return recomputeBlock({ ...b, variantes, oc_links, complementas }, dados.artigoMap, varianteArtigoMap, frozen);
      }));
    };
    if (!gradeExterna && isTecido1 && !value) {
      // Remover variante do Tecido 1 renumera as cores: a grade SEGUE a variante (v3 vira v2).
      const numeroRemovido = vIdx + 1;
      const remapEAplicar = () => {
        // m2 (fix round 1): reforça o tocado — mesmo motivo do updateBlock acima.
        marcarTocado();
        // Ruling 56: remover a cor `numeroRemovido` renumera as seguintes (v3 vira v2) — o conjunto das acrescentadas (e o das já vistas) acompanha.
        const desloca = (conj: Set<number>) => new Set(Array.from(conj).filter((n) => n !== numeroRemovido).map((n) => (n > numeroRemovido ? n - 1 : n)));
        coresAcrescentadasRef.current = desloca(coresAcrescentadasRef.current);
        coresEditadasRef.current = desloca(coresEditadasRef.current);
        if (coresVistasRef.current) coresVistasRef.current = desloca(coresVistasRef.current);
        setGrades((gs) => remapGradesAposRemocao(gs, numeroRemovido));
        marcarFlag("grade");
        applyChange();
      };
      const alvo = grades.find((g) => g.variante_numero === numeroRemovido);
      const alvoTemGrade = !!alvo && (alvo.grade_total > 0 || Object.values(alvo.grades || {}).some((v) => (v ?? 0) > 0));
      if (alvoTemGrade) {
        setConfirmGrade({
          msg: `A Variante ${numeroRemovido} possui grade preenchida. Remover mesmo assim? As variantes seguintes mantêm suas grades (renumeradas).`,
          // Lacrado: mesmo motivo do pedido do Tecido 1 — o guarda mora AQUI e não no `remapEAplicar`, que também roda direto ao tirar uma cor SEM grade (permitido com o produto lacrado).
          onConfirm: () => { if (gradeLacradaRef.current) return; remapEAplicar(); },
        });
        return;
      }
      remapEAplicar();
      return;
    }
    applyChange();
  };

  const updateBlockOcLinks = (idx: number, vIdx: number, allocs: OcAlloc[]) => {
    marcarTocado();
    setBlocks((bs) => bs.map((b, i) => {
      if (i !== idx) return b;
      const oc_links = (b.oc_links ?? []).map((a) => [...(a ?? [])]);
      while (oc_links.length < 10) oc_links.push([]);
      oc_links[vIdx] = allocs;
      return { ...b, oc_links };
    }));
  };

  const updateAviamento = (idx: number, patch: Partial<AviamentoRow>) => {
    marcarTocado();
    marcarFlag("aviamentos");
    setAviamentosState((rows) => rows.map((r, i) => (i === idx ? recomputeAviamento({ ...r, ...patch }, dados.aviamentoMap) : r)));
  };
  const addAviamento = () => {
    marcarTocado();
    marcarFlag("aviamentos");
    if (aviamentosState.length >= 20) return;
    setAviamentosState((rows) => [...rows, aviamentoNovo(lossPadrao)]);
  };
  const removeAviamento = (idx: number) => {
    marcarTocado();
    marcarFlag("aviamentos");
    setAviamentosState((rows) => rows.filter((_, i) => i !== idx));
  };

  const updateEtiqueta = (idx: number, patch: Partial<ModeloEtiquetaRow>) => {
    marcarTocado();
    setEtiquetasState((rows) => rows.map((r, i) => (i === idx ? recomputarEtiquetaComGrade({ ...r, ...patch }, dados.etiquetaMap, grades, gradeExterna) : r)));
  };
  const addEtiqueta = () => {
    marcarTocado();
    if (etiquetasState.length >= 20) return;
    setEtiquetasState((rows) => [...rows, insumoNovo(lossPadrao)]);
  };
  const removeEtiqueta = (idx: number) => {
    marcarTocado();
    setEtiquetasState((rows) => rows.filter((_, i) => i !== idx));
  };

  // ── Grade (E1, delta da sobra §13) ──
  // A cor `n` do Tecido 1 é DISTRIBUÍDA por loja (plano da vaga)? Então os tamanhos dela são a soma das lojas no MAIOR RESTO (Σ = total, nunca sobra — Ruling 50): sem isto o Sheet mandaria 8/16/24/24
  // sem o estado "sobra" (distribuída nunca pede confirmação) e o servidor recusaria `sobra_nao_confirmada` sem saída.
  const idDaCor = (n: number): string | undefined => tecido1Cores.find((c) => c.numero === n)?.id;
  const corDistribuida = (n: number): boolean => { const id = idDaCor(n); return !!id && temDistribuicao(dados.distribuicaoT1?.[id]); };
  /** Os tamanhos da cor `n` para `total` peças e a proporção `props`: a CONTA NOVA (a sobra pela proporção NÃO é repartida — 74 em 1-2-3-3 = 8/16/24/24, Σ 72) ou, na cor distribuída, o maior resto. */
  // (A distribuição ainda não carregada = `distribuicaoT1` vazia: a seção Grade fica TRAVADA e o Salvar espera — `distribuicao.pendente` em `useFichaTecnica` —, então nenhum caminho daqui roda nessa janela.)
  const tamanhosDoTotal = (n: number, total: number, props: Record<string, number>): Record<string, number> =>
    somaProporcao(tamanhos, props) > 0 && total > 0 && corDistribuida(n)
      ? destrincharMaiorResto(total, props, tamanhos, tamanhoTipo)
      : distribuiTotal(total, tamanhos, props, tamanhosVisiveisLista);
  /** A lista de linhas com a cor `n` refeita para o TOTAL digitado `total` (a regra do campo "Grade Total"). */
  const gradesComTotal = (gs: GradeRow[], n: number, total: number): GradeRow[] => {
    const cur = gs.find((g) => g.variante_numero === n) ?? { variante_numero: n, grades: {}, grade_total: 0 };
    // Fix I-1 — `visiveis` só entra em jogo no ramo "divide igualmente" (Σprop == 0) de `distribuiTotal`;
    // com proporção definida, a conta é a conta nova (a proporção já decide quem recebe).
    const distribuido = tamanhosDoTotal(n, total, proporcoes ?? {});
    // Ruling R-1/R-2 (re-review) — no ramo "divide igualmente" (Σprop == 0), `distribuiTotal` zera TODOS os
    // `tamanhos` (inclusive os fora de `tamanhosVisiveisLista`, pra cobrir chamadores SEM filtro). Com o
    // filtro ativo (`tamanhoTipo` presente) e SEM proporção, um tamanho esmaecido (solto do lado NÃO
    // escolhido, mostrado só porque já tem valor) NÃO pode ser zerado por uma divisão que a pessoa nem vê —
    // ele mantém o valor que já tinha, intocado (só as chaves de `tamanhosVisiveisLista` — o "alvo" real da
    // divisão — recebem o resultado). No ramo PROPORCIONAL (Σprop > 0), `visiveis` nunca entra em jogo
    // (comentário de `distribuiTotal`) — `distribuido` já cobre TODOS os `tamanhos`, esmaecido incluso, com
    // a proporção real de cada um; aplicar o resultado inteiro aqui é o comportamento certo. Sem `tamanhoTipo`,
    // `tamanhosVisiveisLista === tamanhos` — os dois ramos aplicam o resultado inteiro. Só protege o esmaecido
    // no ramo "divide igualmente COM total > 0"; Grade Total zerada/negativa é um "limpar tudo" explícito.
    const somaProp = somaProporcao(tamanhos, proporcoes ?? {});
    const chaves = somaProp > 0 || total <= 0 ? tamanhos : tamanhosVisiveisLista;
    const next = { ...cur.grades };
    for (const t of chaves) next[t] = distribuido[t] ?? 0;
    // `grade_total`: COM proporção é o total DIGITADO (pode passar da soma dos tamanhos: a sobra pela proporção, §13.1 — o servidor só a aceita depois de confirmada); SEM proporção segue a regra R-1 de sempre — a SOMA
    // REAL da linha (mesmo padrão de `updateGradeCell`): com o esmaecido preservado fora da divisão, a soma real pode passar do que foi digitado.
    const realTotal = tamanhos.reduce((s, t) => s + (Number(next[t]) || 0), 0);
    const others = gs.filter((g) => g.variante_numero !== n);
    return [...others, { variante_numero: n, grades: next, grade_total: somaProp > 0 ? total : realTotal }].sort((a, b) => a.variante_numero - b.variante_numero);
  };
  const updateGradeTotal = (n: number, total: number) => {
    if (gradeLacradaRef.current) return; // Lacrado: a grade planejada não muda
    marcarTocado();
    marcarFlag("grade");
    coresEditadasRef.current.add(n); // Ruling 59: editou a PRÓPRIA linha — esta cor deixa de acompanhar a base
    setGrades((gs) => gradesComTotal(gs, n, total));
  };
  /** Confirmar no diálogo da sobra: aplica os TOTAIS que a pessoa editou lá (cada um pela mesma conta do campo) — e, ao contrário do `updateGradeTotal`, SÍNCRONO no `estadoRef`: o Salvar que vem em
   *  seguida (`capturar`) lê esse espelho, que só se atualiza no próximo render. */
  const aplicarTotaisSobra = (totais: Record<number, number>) => {
    if (gradeLacradaRef.current) return; // Lacrado: a grade planejada não muda
    const numeros = Object.keys(totais).map(Number).filter((n) => Number.isFinite(n) && Number(totais[n]) >= 1);
    if (numeros.length === 0) return;
    marcarTocado();
    marcarFlag("grade");
    let proximo = estadoRef.current.grades;
    for (const n of numeros) { coresEditadasRef.current.add(n); proximo = gradesComTotal(proximo, n, Math.round(Number(totais[n]))); }
    estadoRef.current = { ...estadoRef.current, grades: proximo };
    setGrades(proximo);
  };
  const updateGradeCell = (n: number, tam: string, qty: number) => {
    if (gradeLacradaRef.current) return; // Lacrado: a grade planejada não muda
    marcarTocado();
    marcarFlag("grade");
    coresEditadasRef.current.add(n); // Ruling 59: editou a PRÓPRIA linha — esta cor deixa de acompanhar a base
    setGrades((gs) => {
      const cur = gs.find((g) => g.variante_numero === n) ?? { variante_numero: n, grades: {}, grade_total: 0 };
      const props = proporcoes ?? {};
      const propTam = Number(props[tam]) || 0;
      // Auto: a célula digitada vira ÂNCORA e distribui pela proporção; senão só grava a célula. À MÃO o total é a soma (§13.2: grade à mão com total ≠ soma é recusada).
      const next = gradeAuto && qty > 0 && propTam > 0 ? distribuiAncora(qty, tam, tamanhos, props) : { ...cur.grades, [tam]: qty };
      const realTotal = tamanhos.reduce((s, t) => s + (Number(next[t]) || 0), 0);
      const others = gs.filter((g) => g.variante_numero !== n);
      return [...others, { variante_numero: n, grades: next, grade_total: realTotal }].sort((a, b) => a.variante_numero - b.variante_numero);
    });
  };
  const updateProporcao = (tam: string, val: number) => {
    if (gradeLacradaRef.current) return; // Lacrado: a proporção é da grade — não muda
    marcarFlag("grade");
    const oldProp = proporcoes ?? {};
    const newProp = { ...oldProp, [tam]: Math.max(0, val) };
    // Proporções são coluna de `modelos` (Draft) — o "não salvo"/merge do draft cobrem.
    setDraftTracked((d) => ({ ...d, proporcoes: newProp }));
    if (gradeAuto) {
      marcarTocado();
      const oldSum = somaProporcao(tamanhos, oldProp);
      if (oldSum > 0) {
        setGrades((gs) => gs.map((g) => {
          const total = g.grade_total || 0;
          if (total <= 0) return g;
          // E1 (delta da sobra, Ruling 64 ponto 7): mudar a proporção com o automático ligado MANTÉM o total DIGITADO de cada cor e refaz os tamanhos pela conta da proporção nova (a sobra, se
          // houver, aparece no estado da cor e pede confirmação no Salvar). Antes o total andava junto da escala (T' = Σ round(unit × prop')).
          return { ...g, grades: tamanhosDoTotal(g.variante_numero, total, newProp), grade_total: total };
        }));
      }
    } else if (!gradeExterna) {
      // Debugger C-009/C-015: com o "Cálculo automático" DESLIGADO as células ficam como estão, mas a proporção nova pode invalidar a sobra já CONFIRMADA (a marca só vale com a proporção em que foi dada).
      // A proporção mudada conta como mudança da ficha: marca tocado (o diálogo da sobra volta a olhar a cor) e o Salvar leva o BOM junto (`proporcaoMudouComMarca`, useFichaTecnica) — o servidor confere a marca
      // e recusa com a cor e os dois números. Antes o BOM nem ia (snapshot igual) e a proporção gravava calada.
      marcarTocado();
    }
  };
  const toggleGradeAuto = (v: boolean) => {
    if (gradeLacradaRef.current) return; // Lacrado: ligar o cálculo automático refaria as células da grade
    setGradeAuto(v);
    if (!v) return;
    const props = proporcoes ?? {};
    const sum = somaProporcao(tamanhos, props);
    if (sum <= 0) return;
    marcarTocado();
    marcarFlag("grade");
    setGrades((gs) => gs.map((g) => {
      const total = g.grade_total || 0;
      if (total <= 0) return g;
      return { ...g, grades: tamanhosDoTotal(g.variante_numero, total, props), grade_total: total };
    }));
  };

  // O que o servidor tem por cor (e as 4 marcas) — só leitura: base do estado da cor.
  const baseDoServidor = useMemo(() => marcasPorCor(dados.gradesData), [dados.gradesData]);
  /** E1 (delta da sobra §13.3) — o ESTADO da cor `numero` do Tecido 1 (não fecha > sobra > confirmada > não encaixa > fora > ok): `estadoDaGrade` com a marca do servidor SÓ quando total, proporção e tamanhos
   *  da linha são os da base. Cor distribuída por loja: Ruling 50; a distribuição ainda carregando é DESCONHECIDA (o âmbar espera). Card comprado (grade externa) nunca. */
  const estadoDaCor = (numero: number): EstadoGrade => {
    if (gradeExterna) return { tipo: "ok" };
    const id = idDaCor(numero);
    return estadoDaCorDaLinha({
      linha: grades.find((g) => g.variante_numero === numero), base: baseDoServidor.get(numero),
      proporcoes, proporcoesBase, tamanhos, tamanhoTipo,
      distribuicao: id ? dados.distribuicaoT1?.[id] : undefined, distribuicaoPronta: dados.distribuicaoPronta === true,
    });
  };
  /** As cores que pedem CONFIRMAÇÃO da sobra (estado "sobra") no estado da tela AGORA (o espelho síncrono) — [] no comprado e antes da carga. A decisão de "este Salvar grava a grade?" é de quem chama. */
  const coresComSobra = (): number[] => {
    if (gradeExterna || !hidratado) return [];
    const distribuidas = new Set(tecido1Cores.map((c) => c.numero).filter(corDistribuida));
    return coresComSobraPendente(estadoRef.current.grades, dados.gradesData, proporcoes, tamanhos, tamanhoTipo, { proporcoesBase, distribuidas, distribuicaoPronta: dados.distribuicaoPronta === true });
  };

  /** F3.3 — CAD → BOM (Dev :1187-1210): consumo/%loss editados na seção CAD vão ao bloco do mesmo tipo+número. */
  const aplicarConsumoDoCad = (tipo: string, numero: number, patch: { consumo?: number; loss_percent?: number }) => {
    marcarTocado();
    marcarFlag("consumo");
    setBlocks((bs) => bs.map((b) => {
      if (b.tipo !== tipo || b.numero !== numero) return b;
      const bomPatch: Partial<TecidoBlock> = {};
      if (patch.consumo !== undefined && b.consumo !== patch.consumo) bomPatch.consumo = patch.consumo;
      if (patch.loss_percent !== undefined && b.loss_percent !== patch.loss_percent) bomPatch.loss_percent = patch.loss_percent;
      if (bomPatch.consumo === undefined && bomPatch.loss_percent === undefined) return b;
      return recomputeBlock({ ...b, ...bomPatch }, dados.artigoMap, varianteArtigoMap, frozen);
    }));
  };

  /**
   * F3.3 — Importar dados (Dev :2328-2350): aplica o patch no BOM em STAGING (só o Salvar grava), recalcula os custos com
   * o preço ATUAL (a cópia traz o custo do modelo de origem) e marca o destaque. T3: leva consumo/%loss/artigo de cada
   * bloco ao CAD (o Dev não leva — o CAD dele ficava com o consumo antigo até a próxima carga).
   */
  const aplicarImportacao = (patch: PatchCopia, campos: Set<string>) => {
    if (patch.blocks || patch.aviamentos || patch.etiquetas || patch.grades) marcarTocado();
    if (patch.blocks !== undefined) {
      const novos = patch.blocks.map((b) => recomputeBlock(b, dados.artigoMap, varianteArtigoMap, frozen));
      // Acréscimo pós-T10 (M2, aprovado) — `setBlocks` funcional (era `setBlocks(novos)` direto), mesmo padrão
      // do resto do arquivo: `patch.blocks` já é o estado COMPLETO a substituir (não depende do anterior),
      // mas a forma funcional evita qualquer risco de stale closure se outro `setBlocks` estiver em voo no
      // mesmo batch (ex.: a carga do servidor resolvendo no mesmo tick da confirmação do import).
      setBlocks(() => novos);
      // Acréscimo pós-T10 (M1, aprovado) — `patch.blocks` traz SEMPRE a lista COMPLETA de `_destinoBlocks`
      // (construirCopia.ts ~:60), não só os blocos que o import de fato tocou; a granularidade real está em
      // `campos` (`tecido:${tipo}:${numero}:artigo|consumo|variantes` — importar-copia.ts ~:67-73). Propagar
      // ao CAD para TODOS os `novos` (como antes) sobrescrevia o CAD de blocos que o usuário NÃO marcou pra
      // importar — numa ficha legada com BOM≠CAD, isso apagava em silêncio uma divergência intencional.
      // Fix pós-rebase (item 4) — e, dentro do bloco tocado, só os CAMPOS marcados (`patchCadDoImport`, importar-ficha.ts):
      // `:artigo` leva só o artigo, `:consumo` leva consumo + %loss, e um bloco marcado só em `:variantes` não empurra
      // nada (as variantes chegam ao CAD pelo `sincronizarCadComBlocos`).
      for (const b of novos) {
        const patchCad = patchCadDoImport(b, campos);
        if (patchCad) aoMudarBlocoRef.current?.(b.tipo, b.numero, patchCad);
      }
      marcarFlag("consumo");
    }
    if (patch.aviamentos !== undefined) {
      setAviamentosState(patch.aviamentos.map((r) => recomputeAviamento(r, dados.aviamentoMap)));
      marcarFlag("aviamentos");
    }
    if (patch.etiquetas !== undefined) {
      const gradesDoImport = patch.grades ?? grades; // a cópia pode trazer a grade junto: o fator usa a que vai valer
      setEtiquetasState(patch.etiquetas.map((r) => recomputarEtiquetaComGrade(r, dados.etiquetaMap, gradesDoImport, gradeExterna)));
    }
    // Lacrado: última linha de defesa (o Importar já aborta antes, em `useImportarDados`) — a grade da cópia nunca entra num card fechado.
    if (patch.grades !== undefined && !gradeLacradaRef.current) {
      for (const g of patch.grades) coresEditadasRef.current.add(g.variante_numero); // linhas que vieram da cópia são dados reais, não seguidoras
      setGrades(patch.grades);
      marcarFlag("grade");
    }
    setCamposCopiados((prev) => new Set([...prev, ...campos]));
  };

  const onCampoEditado = (chave: string) => setCamposCopiados((prev) => {
    if (!prev.has(chave)) return prev;
    const n = new Set(prev); n.delete(chave); return n;
  });
  const marcarCopiados = (campos: Set<string>) => setCamposCopiados((prev) => new Set([...prev, ...campos]));
  const limparCopiados = () => setCamposCopiados(new Set());

  /**
   * Lacrado (I1): OUTRA pessoa fechou o produto enquanto esta tela tinha grade ou cores do Tecido 1 NÃO salvas. Devolve SÓ essa parte ao servidor (`servidor` = o BOM relido AGORA):
   * a grade (células e total), o tecido/as cores/os substitutos do Tecido 1 que o lacre barraria, o pedido de confirmação pendente e a marca "grade mexida" do #Erro. Consumo, % loss,
   * aviamentos, insumos e o resto ficam como a pessoa digitou. Escreve o espelho síncrono (`estadoRef`) junto: o Salvar que vem em seguida lê este espelho.
   */
  const desfazerPeloLacre = (servidor: EstadoBom, o?: { coresMexidas?: boolean }): FichaDevolvidaPeloLacre => {
    const dialogoCancelado = confirmGradeRef.current !== null;
    if (dialogoCancelado) setConfirmGrade(null);
    const atual = estadoRef.current;
    const r = desfazerMudancasTravadasPeloLacre({ local: atual, servidor, varianteArtigoMap: varianteArtigoMapRef.current });
    if (!r.grade && !r.cores) return { grade: false, cores: false, dialogoCancelado, digitadoGrade: false, digitadoCores: false };
    // `digitadoGrade`/`digitadoCores` = a pessoa MEXEU no que voltou, parte por parte (M-b/N-1 da revisão): a grade só conta como digitada se a marca "grade mexida" estava ligada — senão a tela só ficou atrás do que a outra
    // pessoa salvou e o aviso não pode dizer que desfez mudança dela. As cores/OC do Tecido 1 só contam se quem chama diz que a PESSOA mexeu nelas (`coresMexidas`, comparado com o que a
    // tela adotou do servidor — a outra pessoa pode ter trocado a cor sem a tela adotar); sem a informação, vale o lado seguro (sim).
    // N-2: a cor que a pessoa acrescentou herdou a grade (sem marca) e o lacre a devolve zerada — é mudança DELA na grade. Lido ANTES de `coresAcrescentadasRef` ser zerado, mais abaixo.
    const gradeMexida = flagsRef.current.grade || corAcrescentadaPerdeuGrade({ local: atual.grades, servidor: servidor.grades, acrescentadas: coresAcrescentadasRef.current });
    const coresMexidas = o?.coresMexidas ?? true;
    const t1Servidor = servidor.blocks.find((b) => ehTecido1(b)) ?? null;
    const refazer = (b: TecidoBlock): TecidoBlock => (ehTecido1(b) && t1Servidor ? recomputeBlock(blocoComCoresDoServidor(b, t1Servidor), dados.artigoMap, varianteArtigoMapRef.current, frozen) : b);
    if (r.cores) {
      setBlocks((bs) => bs.map(refazer));
      // o CAD recebeu a troca do tecido (consumo/% loss/artigo vão do bloco à linha do CAD): a volta vai pelo mesmo caminho; as cores o CAD acompanha pelos blocos
      if (r.artigoMudou && t1Servidor) aoMudarBlocoRef.current?.("tecido", 1, { artigo_id: t1Servidor.artigo_id });
    }
    if (r.grade) setGrades(r.proximo.grades);
    estadoRef.current = { ...atual, blocks: r.cores ? atual.blocks.map(refazer) : atual.blocks, grades: r.grade ? r.proximo.grades : atual.grades };
    // A marca "grade mexida" é desta parte; a de consumo só sai se nenhum bloco tem consumo/% loss diferente do servidor (cor trocada marcava os dois).
    flagsRef.current = { ...flagsRef.current, grade: false, consumo: r.cores && r.consumoIgualAoServidor ? false : flagsRef.current.consumo };
    // A herança de cor e as listas de "cor acrescentada/editada" aprendem tudo de novo na próxima passada (com o produto lacrado nenhuma cor herda grade).
    coresVistasRef.current = null;
    coresAcrescentadasRef.current = new Set();
    coresEditadasRef.current = new Set();
    return { grade: r.grade, cores: r.cores, dialogoCancelado, digitadoGrade: r.grade && gradeMexida, digitadoCores: r.cores && coresMexidas };
  };
  /** Só a marca "grade mexida" do #Erro (quando a proporção, que mora no rascunho, foi desfeita sem a grade mudar). */
  const limparMarcaGrade = () => { flagsRef.current = { ...flagsRef.current, grade: false }; };

  /** "Descartar e recarregar" do conflito de seção: solta o tocado e força reaplicar o que está no cache. */
  const descartarEdicoes = () => {
    limparTocado();
    limparFlags();
    limparCopiados();
    setConfirmGrade(null);
    setHidratarTick((n) => n + 1);
  };

  return {
    blocks, aviamentosState, etiquetasState, grades, gradeAuto, hidratado, tocado,
    colecoesTouchadasRef, estadoRef, flagsRef, prefillPendenteRef,
    varianteArtigoMap, varianteArtigoMapRef, varianteArtigoMapPronto, tecido1VarianteIds, tecido1VarianteNumeros, estadoDaCor, coresComSobra, aplicarTotaisSobra,
    confirmGrade, setConfirmGrade,
    camposCopiados, onCampoEditado, marcarCopiados, limparCopiados,
    limparTocado, limparFlags, descartarEdicoes, desfazerPeloLacre, limparMarcaGrade,
    // F3.3 — o CAD (useFichaCad) hidrata junto com esta carga (`cargaSeq`) e marca o MESMO "tocado".
    marcarTocado, cargaSeq, aplicarConsumoDoCad, aplicarImportacao,
    handlers: {
      updateBlock, updateBlockVariante, updateBlockOcLinks,
      updateAviamento, addAviamento, removeAviamento,
      updateEtiqueta, addEtiqueta, removeEtiqueta,
      updateGradeTotal, updateGradeCell, updateProporcao, toggleGradeAuto,
    },
  };
}
