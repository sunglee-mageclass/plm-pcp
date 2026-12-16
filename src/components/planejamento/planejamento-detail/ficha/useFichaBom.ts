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
import { distribuiAncora, distribuiTotal, redistribuiPorEscala, somaGrade, somaProporcao } from "@/lib/grade-proporcao";
import { tamanhosVisiveis } from "@/lib/tamanho-exibicao";
import type { TamanhoTipo } from "@/lib/tamanho";
import {
  makeEmptyBlocks, recomputeAviamento, recomputeBlock,
  remapGradesAposRemocao, removerVarianteDoBloco,
  type AviamentoRow, type GradeRow, type ModeloEtiquetaRow, type OcAlloc, type TecidoBlock,
} from "@/components/desenvolvimento/modelo-detail/types";
import type { Draft } from "@/components/planejamento/modelo-shared";
import {
  acompanharBase, deveHidratarCarga, estadoBomDoServidor, hidratarAviamentos, hidratarBlocos, hidratarEtiquetas, hidratarGrades,
  foraDaProporcaoDaLinha, relevantArtigoIds, tecido1Slots,
  type EstadoBom, type FlagsBom,
} from "./ficha-calc";
import { recomputarEtiquetaComGrade, type PatchBlocoCad } from "./ficha-cad";
import type { FichaDados } from "./useFichaDados";
import type { PatchCopia } from "@/components/desenvolvimento/importar/importar-copia";
import { patchCadDoImport } from "./importar-ficha";

const MAPA_VAZIO: Record<string, string> = {};

const FLAGS_ZERO: FlagsBom = { grade: false, consumo: false, aviamentos: false };

export type ConfirmGrade = { msg: string; onConfirm: () => void } | null;

export function useFichaBom({ modeloId, habilitada, dados, tecidosPlanejados, proporcoes, setDraftTracked, aoRecarregarComTocado, aoMudarBloco, gradeExterna = false, tamanhoTipo = null }: {
  modeloId: string | null;
  habilitada: boolean;
  dados: FichaDados;
  tecidosPlanejados: string[];
  proporcoes: Record<string, number>;
  setDraftTracked: Dispatch<SetStateAction<Draft>>;
  /** R5a — a carga chegou com o BOM local JÁ tocado: recebe o BOM do SERVIDOR (montado pelas MESMAS funções da carga). */
  aoRecarregarComTocado?: (servidor: EstadoBom) => void;
  /** F3.3 — consumo/%loss/artigo de um bloco mudaram por AÇÃO do usuário: leva à linha do CAD (useFichaCad). */
  aoMudarBloco?: (tipo: string, numero: number, patch: PatchBlocoCad) => void;
  /** F3.4 — comprado: a grade é a cor × tamanho do produto (fora da ficha) — Tecido 1 e grade não se tocam. */
  gradeExterna?: boolean;
  /** P-120 A (plano `2026-09-29-tamanho-em`, fix I-1) — `draft.tamanho_tipo`: quando presente, a Grade Total
   *  digitada SEM proporção (`distribuiTotal` no ramo "divide igualmente") reparte só entre os tamanhos
   *  VISÍVEIS (`tamanhosVisiveis`), não toda a grade da loja — a tela mostra só o lado escolhido, então
   *  dividir por todos preenchia numerações ocultas por engano. Omitido/null = comportamento de sempre
   *  (divide por TODOS os `tamanhos`, como antes desta fix). */
  tamanhoTipo?: TamanhoTipo | null;
}) {
  // Sempre a versão atual do callback (o efeito da carga não o tem nas dependências).
  const aoRecarregarRef = useRef(aoRecarregarComTocado);
  aoRecarregarRef.current = aoRecarregarComTocado;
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
    if (seguidoras.length === 0 || acompanharBase(grades, seguidoras) === grades) return;
    setGrades((prev) => acompanharBase(prev, seguidoras));
  }, [tecido1VarianteNumeros, hidratado, cargaSeq, grades, gradeExterna]);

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
    marcarTocado();
    // Só consumo/%loss mudam a metragem (#Erro); trocar artigo/substituto não.
    if (patch.consumo !== undefined || patch.loss_percent !== undefined) marcarFlag("consumo");
    // (Dev :2441-2456 — propagação BOM→CAD: no fim do `applyPatch`, abaixo — F3.3.)
    const target = blocks[idx];
    const isTecido1 = target?.tipo === "tecido" && target?.numero === 1;
    const applyPatch = () => {
      setBlocks((bs) => bs.map((b, i) => {
        if (i !== idx) return b;
        let merged = { ...b, ...patch };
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
          onConfirm: () => { marcarTocado(); setGrades([]); marcarFlag("grade"); applyPatch(); },
        });
        return;
      }
      setGrades([]);
    }
    applyPatch();
  };

  const updateBlockVariante = (idx: number, vIdx: number, value: string | null) => {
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
          onConfirm: remapEAplicar,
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
    setAviamentosState((rows) => [...rows, { aviamento_id: null, variante_aviamento_id: null, consumo: 0, loss_percent: 0, custo_previsto: 0 }]);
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
    setEtiquetasState((rows) => [...rows, { etiqueta_id: null, cor_id: null, consumo: 0, loss_percent: 0, custo_previsto: 0 }]);
  };
  const removeEtiqueta = (idx: number) => {
    marcarTocado();
    setEtiquetasState((rows) => rows.filter((_, i) => i !== idx));
  };

  const updateGradeTotal = (n: number, total: number) => {
    marcarTocado();
    marcarFlag("grade");
    coresEditadasRef.current.add(n); // Ruling 59: editou a PRÓPRIA linha — esta cor deixa de acompanhar a base
    setGrades((gs) => {
      const cur = gs.find((g) => g.variante_numero === n) ?? { variante_numero: n, grades: {}, grade_total: 0 };
      // Fix I-1 — `visiveis` só entra em jogo no ramo "divide igualmente" (Σprop == 0) de `distribuiTotal`;
      // com proporção definida, a conta é igual a antes (a proporção já decide quem recebe).
      const distribuido = distribuiTotal(total, tamanhos, proporcoes ?? {}, tamanhosVisiveisLista);
      // Ruling R-1/R-2 (re-review) — no ramo "divide igualmente" (Σprop == 0), `distribuiTotal` zera TODOS os
      // `tamanhos` (inclusive os fora de `tamanhosVisiveisLista`, pra cobrir chamadores SEM filtro). Com o
      // filtro ativo (`tamanhoTipo` presente) e SEM proporção, um tamanho esmaecido (solto do lado NÃO
      // escolhido, mostrado só porque já tem valor) NÃO pode ser zerado por uma divisão que a pessoa nem vê —
      // ele mantém o valor que já tinha, intocado (só as chaves de `tamanhosVisiveisLista` — o "alvo" real da
      // divisão — recebem o resultado). No ramo PROPORCIONAL (Σprop > 0), `visiveis` nunca entra em jogo
      // (comentário de `distribuiTotal`) — `distribuido` já cobre TODOS os `tamanhos`, esmaecido incluso, com
      // a proporção real de cada um; aplicar o resultado inteiro aqui é o comportamento certo (a proporção já
      // decide quem recebe, e ela não distingue esmaecido). Sem `tamanhoTipo`, `tamanhosVisiveisLista ===
      // tamanhos` — os dois ramos aplicam o resultado inteiro, byte a byte o de antes desta ressalva.
      // Só protege o esmaecido no ramo "divide igualmente COM total > 0" (o caso do achado); Grade Total
      // zerada/negativa é um "limpar tudo" explícito e continua zerando a linha inteira, esmaecido incluso.
      const somaProp = somaProporcao(tamanhos, proporcoes ?? {});
      const chaves = somaProp > 0 || total <= 0 ? tamanhos : tamanhosVisiveisLista;
      const next = { ...cur.grades };
      for (const t of chaves) next[t] = distribuido[t] ?? 0;
      // R-1 — `grade_total` reflete a SOMA REAL da linha (mesmo padrão de `updateGradeCell`, ~:445), não o
      // `total` digitado: com o esmaecido preservado fora da divisão, a soma real pode passar do que foi
      // digitado (ex.: digitou 10 pro lado Letra, "36" esmaecido tinha 3 → soma real 13). Sem `tamanhoTipo`
      // (ou com proporção, ou "limpar tudo"), `chaves === tamanhos` e a soma real bate com `total` de sempre.
      const realTotal = tamanhos.reduce((s, t) => s + (Number(next[t]) || 0), 0);
      const others = gs.filter((g) => g.variante_numero !== n);
      return [...others, { variante_numero: n, grades: next, grade_total: realTotal }].sort((a, b) => a.variante_numero - b.variante_numero);
    });
  };
  const updateGradeCell = (n: number, tam: string, qty: number) => {
    marcarTocado();
    marcarFlag("grade");
    coresEditadasRef.current.add(n); // Ruling 59: editou a PRÓPRIA linha — esta cor deixa de acompanhar a base
    setGrades((gs) => {
      const cur = gs.find((g) => g.variante_numero === n) ?? { variante_numero: n, grades: {}, grade_total: 0 };
      const props = proporcoes ?? {};
      const propTam = Number(props[tam]) || 0;
      // Auto: a célula digitada vira ÂNCORA e distribui pela proporção; senão só grava a célula.
      const next = gradeAuto && qty > 0 && propTam > 0 ? distribuiAncora(qty, tam, tamanhos, props) : { ...cur.grades, [tam]: qty };
      const realTotal = tamanhos.reduce((s, t) => s + (Number(next[t]) || 0), 0);
      const others = gs.filter((g) => g.variante_numero !== n);
      return [...others, { variante_numero: n, grades: next, grade_total: realTotal }].sort((a, b) => a.variante_numero - b.variante_numero);
    });
  };
  const updateProporcao = (tam: string, val: number) => {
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
          // E1 (desenho 5.1): mudar a proporção com o automático ligado MANTÉM A ESCALA do total (T' = Σ round(unit × prop')) e destrincha T' pela
          // CONTA ÚNICA (maior resto) — a linha nasce igual ao que o banco daria para T' e a proporção nova (sem âmbar falso), e o total é a soma.
          // (Antes: a célula era `round(unit × prop')` solta; o resto do arredondamento ficava de fora e a linha já nascia "fora da proporção".)
          const tNovo = somaGrade(redistribuiPorEscala(total / oldSum, tamanhos, newProp));
          const next = distribuiTotal(tNovo, tamanhos, newProp);
          return { ...g, grades: next, grade_total: somaGrade(next) };
        }));
      }
    }
  };
  const toggleGradeAuto = (v: boolean) => {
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
      return { ...g, grades: distribuiTotal(total, tamanhos, props), grade_total: total };
    }));
  };

  /** E1 (D2, Ruling 50) — a cor `numero` do Tecido 1 está "fora da proporção"? A MESMA regra do Plan. Tecido (`foraDaProporcaoDaCor` via `foraDaProporcaoDaLinha`):
   *  calculado ao vivo sobre a grade e a proporção que estão na tela (nunca gravado); cor distribuída por loja só acende com célula corrigida à mão
   *  (a distribuição vem do plano da vaga — `dados.distribuicaoT1`, por variante). Card comprado (grade externa) nunca. */
  const foraDaProporcao = (numero: number): boolean => {
    if (gradeExterna) return false;
    // I2: a distribuição ainda carrega (ou a query errou) = DESCONHECIDO, não "fora" — a cor distribuída acenderia o âmbar falso (Ruling 50).
    if (dados.distribuicaoPronta !== true) return false;
    const id = tecido1Cores.find((c) => c.numero === numero)?.id;
    return foraDaProporcaoDaLinha({
      grade: grades.find((g) => g.variante_numero === numero),
      distribuicao: id ? dados.distribuicaoT1?.[id] : undefined,
      proporcoes, tamanhos, tamanhoTipo,
    });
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
    if (patch.grades !== undefined) {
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
    varianteArtigoMap, varianteArtigoMapRef, varianteArtigoMapPronto, tecido1VarianteIds, tecido1VarianteNumeros, foraDaProporcao,
    confirmGrade, setConfirmGrade,
    camposCopiados, onCampoEditado, marcarCopiados, limparCopiados,
    limparTocado, limparFlags, descartarEdicoes,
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
