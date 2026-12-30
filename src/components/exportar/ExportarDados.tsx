// Exportar dados — escolhe o TIPO (produto/tecido/aviamento/insumo), o recorte do tipo, os níveis e as colunas, mostra uma PRÉVIA
// (20 itens) e baixa o arquivo (CSV com 1 nível; Excel com 2+ níveis, 1 aba por nível).
//
// - Layout (ajuste pós-prévia 26/nov): a PRÉVIA fica no topo; tipo + recorte + níveis + colunas moram num Dialog "Configurar" (botão ao lado
//   da prévia). Os seletores já gravam em prefs/estado que disparam o refetch — fechar o Dialog não precisa "aplicar" nada. Os AVISOS
//   (mistura resumo×serviço, agrupado) ficam FORA do Dialog, junto da tabela. Baixar/Salvar também.
// - CONFIGURAR GUIADO (dez/2026): NÍVEIS vêm ANTES das colunas, e a lista de colunas mostra só as que VALEM para os níveis marcados
//   (`camposVisiveis`; com 2 níveis = a união). Coluna que não vale fica OCULTA — nunca apagada: a pref `colunas` guarda a marcação e toda ação
//   da tela (marcar, desmarcar, tudo, grupo) passa por `mesclarMarcacao`. O que vai para a RPC/prévia/arquivo (`colunasSel`) = marcadas ∩ visíveis.
//   Cada coluna leva uma ETIQUETA de onde preenche (`etiquetaDaColuna`) e a dica sob os níveis lista o que só aparece no outro nível.
// - Esta tela só tem o que é COMUM a todo tipo: seletor de TIPO, níveis, colunas (catálogo do tipo), prévia (uma aba por nível marcado, quando são 2 ou mais) e Baixar.
//   O RECORTE (filtros) e a RPC de cada tipo moram no driver (`./drivers/<tipo>.tsx`, contrato em `./drivers/tipos.ts`).
// - Tipo/colunas/níveis persistem POR USUÁRIO (`useUserPref("export", …)`). Todo valor é string[]: tipo = array de 1 elemento
//   (vazio = "produto"), níveis = ["1","2"] (NUNCA number[]). O produto mantém as prefs de sempre (`export`/`integracao`).
// - Ao LER do pref: colunas passam pelas chaves VISÍVEIS do tipo e dos níveis marcados (chave que saiu do catálogo, ou que está oculta, é ignorada — mas segue guardada).
// - A prévia mostra as linhas de UM nível por vez (1 = pai/SKU, 2 = até cor; o tamanho da grade é COLUNA) e SÓ as colunas que valem para esse nível
//   (`colunasDoNivel`); o limite da RPC conta ITENS do tipo. Com 2 níveis, a RPC recebe a UNIÃO das colunas e o ARQUIVO leva, em cada aba, só as do nível dela.
//   ABA POR NÍVEL (pos-f, `@/lib/exportar/previa-abas`): no modo exportar com 2+ níveis marcados a prévia ganha uma aba por nível (rótulo = `driver.nomeAba`); o nível
//   que ela mostra é a aba escolhida enquanto ainda está marcada, senão o PRIMEIRO marcado (`nivelDaPrevia`). Trocar de aba não consulta o servidor (a RPC já traz
//   todos os níveis marcados). Com 1 nível, e na Visão Geral, não há abas.
// - COLUNAS PRÓPRIAS DO NÍVEL (`NivelExport.marcaColunasProprias`, hoje o "4. Movimentações" e o "5. SLA por etapa"): ao MARCAR o nível no modo exportar a tela marca, no MESMO clique, as
//   colunas que só ele tem (`marcacaoAoLigarNivel`; com a marcação de colunas VAZIA marca também o Nome e a REF / SKU, senão a aba seria só passagens ou etapas sem dizer de que produto)
//   e leva a aba para ele; já marcado e sem nenhuma delas marcada, a aba do nível avisa e oferece marcá-las (`nivelSemColunaPropria`). Desmarcar o nível NÃO desmarca coluna; se era a
//   aba escolhida, a escolha é esquecida (marcar o nível de novo não pula de volta para ela sem querer). Enquanto a consulta de uma marcação nova carrega, a prévia ainda guarda a resposta
//   anterior (`placeholderData`), que pode não ter o nível recém-marcado: nesse caso mostra "Carregando…" em vez de uma tabela vazia.
// - NÍVEL "5. SLA por etapa" (só no Exportar, Produto): o driver monta as linhas e as colunas por etapa (`@/lib/exportar/sla-etapas`) e devolve também `rotulosExtras` (o cabeçalho delas); a tela
//   os soma ao mapa de rótulos do tipo na prévia e no arquivo. A Visão Geral mantém só os níveis "1" e "2".
// - O botão Baixar chama a RPC SEM limite e usa `baixarExport` (a geração do arquivo mora em `@/lib/integracao/export`); o toast "Arquivo gerado" só
//   aparece se o arquivo foi mesmo gerado. Entre a RPC e o arquivo o driver pode ter um `prepararArquivo` (busca o que falta, pluga estilos/extensão — o
//   vermelho dos obrigatórios do produto): se ele falhar (`ArquivoNaoPreparadoError`) nada é baixado e o toast explica. As opções do arquivo do tipo
//   (`opcoesArquivo`) moram na seção "4. Arquivo" do Configurar, só no modo exportar.
// - Aviso da PRÉVIA do tipo (`recorte.avisoPrevia(colunas, níveis, previa)`, acima da tabela): o tecido por mês avisa que Estoque, CQ e Compras se repetem em cada linha (não somar) e que o
//   Nº do pedido, fora do nível "Até variante" (ou sem Recebido/A receber), sairia vazio. A porta não sabe qual aba a prévia mostra: o aviso vale para a montagem inteira. A tela só mostra
//   o texto que o driver devolve.
// - PORTA DA PRÉVIA (`recorte.linhasDaPrevia` / `recorte.destaqueLinha`): o tipo ajusta as linhas que a tabela mostra e quais ele destaca — o tecido por mês ACHATA a aba “Até variante” em
//   1 linha por variante e mês (pela mesma conta do arquivo; não há mais linha de total nem destaque). A tela não sabe de tecido: só aplica a porta. A contagem “Mostrando N … de M”
//   segue sendo de ITENS do tipo (tecidos), nunca de linhas — as de mês e as de pedido não entram.
// - Se o servidor recusa uma coluna (`exportar_campo_invalido`), a prévia explica (texto com o rótulo) e oferece "Desmarcar essa coluna" — a ÚNICA ação
//   que tira uma chave da marcação (a visibilidade nunca apaga).
// - Produto Relacionado (conjunto): o driver `produto` tem o toggle "Separados / Agrupados" (pref `export/<prefScreen>/agrupar`: ["1"] = agrupado,
//   [] = separado, default separado) — SÓ com o recurso `RECURSOS.conjunto` ligado (a frente está ARQUIVADA: sem ele o toggle não existe e a tela nunca
//   manda `_agrupar`, mas a pref guardada não é apagada). Agrupado = o SERVIDOR colapsa o nível SKU em 1 linha por conjunto e pagina por conjunto
//   (prévia e Baixar veem o mesmo recorte); a linha de conjunto não tem `_modelo_id`, então não é editável na Visão Geral. Níveis de cor/tamanho não agrupam.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, Save, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { useUserPref } from "@/hooks/useUiPrefs";
import { useAuth } from "@/hooks/useAuth";
import { podeEditarPrecoAtacado, podeEditarPrecoVarejo } from "@/lib/preco-permissao";
import { chaveExportarCampoInvalido, ehExportarCampoInvalido, mensagemErro } from "@/lib/erro-mensagem";
import { baixarExport } from "@/lib/integracao/export";
import { rotulosDoTipo, keysValidasDoTipo } from "@/lib/exportar/campos-por-tipo";
import { camposVisiveis, colunasDoNivel, dicaOutroNivel, mesclarMarcacao, niveisSemColuna } from "@/lib/exportar/visibilidade";
import { marcacaoAoLigarNivel, nivelDaPrevia, nivelSemColunaPropria } from "@/lib/exportar/previa-abas";
import { mesclarOrdem, ordenarColunas } from "./ordenar-colunas";
import { agruparPorGrupo } from "./agrupar-campos";
import { aplicarMarcacao, todasMarcadas } from "./marcar-colunas";
import { ETIQUETA_SKU_E_COR, ETIQUETA_SO_COR, ETIQUETA_SO_MOV, ETIQUETA_SO_SKU, ETIQUETA_SO_SLA, etiquetaDaColuna, type EtiquetaColuna } from "./etiqueta-coluna";
import { misturaResumoEServico } from "./servico-nivel";
import { PreviaTabela } from "./PreviaTabela";
import { aplicarEdicaoSuja, produtosComNcmInvalido } from "@/lib/exportar/sujas";
import { MSG_NCM_INVALIDO } from "@/lib/ncm";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { colunasDaPrevia } from "@/lib/exportar/grade-nivel";
import { offsetDaPagina, totalPaginas } from "@/lib/exportar/paginacao";
import { montarItens, salvarProdutos, textoResultadoExport, type ResultadoExport } from "@/lib/exportar/salvar-produtos";
import { montarItensGrade, nomesDasCores, salvarGrades, separarSujas, somarResultados, ehChaveGradeSuja } from "@/lib/exportar/salvar-grades";
import { lembrarRotulo, restamMarcados, rotuloDoProduto, textoRecusas, tirarGradeRecusadaPorLacre, type RotulosProdutos } from "@/lib/exportar/recusas";
import { agruparShootingPorModelo, salvarShooting, ehChaveShootingSuja } from "@/lib/exportar/salvar-shooting";
import { driverProduto } from "./drivers/produto";
import { driverTecido } from "./drivers/tecido";
import { driverAviamento } from "./drivers/aviamento";
import { driverInsumo } from "./drivers/insumo";
import { ArquivoNaoPreparadoError, TIPOS_EXPORT, tipoValido, type ArquivoPreparado, type DriverRecorte, type TipoExport } from "./drivers/tipos";

/** Quantos ITENS a prévia traz (o limite da RPC conta itens do tipo, não linhas). */
const LIMITE_PREVIA = 50;

/** O mapa de rótulos do tipo + os que o driver trouxe na resposta (`rotulosExtras`: as colunas por etapa do SLA). Sem extras = o mesmo mapa (mesma identidade). */
function comRotulosExtras(rotulos: Map<string, string>, extras?: Record<string, string>): Map<string, string> {
  if (!extras || Object.keys(extras).length === 0) return rotulos;
  return new Map([...rotulos, ...Object.entries(extras)]);
}

/** Um driver por tipo do seletor (o `Partial` fica: tipo sem driver mostra o aviso "ainda não está disponível"). */
const DRIVERS: Partial<Record<TipoExport, DriverRecorte>> = {
  produto: driverProduto,
  tecido: driverTecido,
  aviamento: driverAviamento,
  insumo: driverInsumo,
};

/** `exportar` = como sempre (só leitura + Baixar). `visao-geral` = a MESMA tela sem Baixar, com edição inline (tipo produto) + Salvar. */
export type ModoExportarDados = "exportar" | "visao-geral";

export function ExportarDados({ modo = "exportar" }: { modo?: ModoExportarDados } = {}) {
  const [tipoPref, setTipoPref] = useUserPref("export", "tipo", "tipo", []);
  // Visão Geral é SÓ tipo Produto (edição/grade só existem p/ produto); tecido/aviamento/insumo não aparecem lá.
  const tipo: TipoExport = modo === "visao-geral" ? "produto" : tipoValido(tipoPref);
  const driver = DRIVERS[tipo];
  // Aberto/fechado do Dialog "Configurar" mora AQUI: trocar de tipo remonta o corpo (key={tipo}) e não deve fechar o Dialog.
  const [configAberto, setConfigAberto] = useState(false);

  // Seletor de Tipo só no modo exportar (na Visão Geral o tipo é fixo em Produto).
  const seletorTipo = modo === "exportar" ? (
    <div className="grid max-w-xs gap-1">
      <Label htmlFor="exportar-tipo">Tipo</Label>
      <Select value={tipo} onValueChange={(v) => setTipoPref([v])}>
        <SelectTrigger id="exportar-tipo" className="min-w-0 [&>span]:truncate">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TIPOS_EXPORT.map((t) => <SelectItem key={t.valor} value={t.valor}>{t.rotulo}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  ) : null;

  return (
    <div className="grid gap-4">
      {driver ? (
        // key={tipo}: cada tipo monta o PRÓPRIO conjunto de hooks (prefs/queries do recorte) — trocar de tipo troca filtro+colunas+níveis+prévia.
        <ExportarCorpo
          key={tipo}
          driver={driver}
          modo={modo}
          seletorTipo={seletorTipo}
          tipoRotulo={TIPOS_EXPORT.find((t) => t.valor === tipo)?.rotulo ?? ""}
          configAberto={configAberto}
          setConfigAberto={setConfigAberto}
        />
      ) : (
        <>
          {seletorTipo}
          <p className="text-sm text-muted-foreground">A exportação de {TIPOS_EXPORT.find((t) => t.valor === tipo)?.rotulo.toLowerCase()} ainda não está disponível.</p>
        </>
      )}
    </div>
  );
}

/** Etiqueta de onde a coluna tem valor ("só SKU" / "só Cor" / "SKU · Cor" / "só variante"): StatusBadge em minúsculas (é texto de apoio, não status). */
function EtiquetaBadge({ etiqueta, id, testId }: { etiqueta: EtiquetaColuna; id?: string; testId?: string }) {
  return (
    <StatusBadge tone={etiqueta.tom} className="normal-case tracking-normal" id={id} data-testid={testId}>
      {etiqueta.texto}
    </StatusBadge>
  );
}

/** Botão que alterna "marcar/desmarcar" um conjunto de colunas: todas marcadas → oferece desmarcar; senão, marcar. */
function ControleMarcar({
  keys, selecionadas, onMarcar, rotuloMarcar, rotuloDesmarcar, variant,
}: {
  keys: string[];
  selecionadas: string[];
  onMarcar: (keys: string[], marcar: boolean) => void;
  rotuloMarcar: string;
  rotuloDesmarcar: string;
  variant: "outline" | "ghost";
}) {
  const tudo = todasMarcadas(selecionadas, keys);
  return (
    <Button
      type="button"
      size="sm"
      variant={variant}
      className={variant === "ghost" ? "h-6 px-2 text-xs" : undefined}
      onClick={() => onMarcar(keys, !tudo)}
    >
      {tudo ? rotuloDesmarcar : rotuloMarcar}
    </Button>
  );
}

/**
 * Corpo da prévia com UMA ABA POR NÍVEL (`abas` = modo exportar com 2+ níveis marcados). O corpo (contagem, avisos, tabela) é o painel da aba ativa — o `aria-controls`
 * da aba ativa aponta para ele; trocar de aba só troca o nível que a tabela mostra (o servidor já trouxe todos). Sem abas, devolve o corpo como está.
 */
function PreviaComAbas({
  abas, niveis, valor, rotuloDaAba, onValor, children,
}: {
  abas: boolean;
  niveis: string[];
  valor: string;
  rotuloDaAba: (nivel: string) => string;
  onValor: (nivel: string) => void;
  children: React.ReactNode;
}) {
  if (!abas) return <>{children}</>;
  return (
    <Tabs value={valor} onValueChange={onValor} className="grid gap-3">
      <TabsList aria-label="Níveis da prévia" className="justify-self-start">
        {niveis.map((n) => <TabsTrigger key={n} value={n}>{rotuloDaAba(n)}</TabsTrigger>)}
      </TabsList>
      <TabsContent value={valor} className="mt-0 grid gap-3">{children}</TabsContent>
    </Tabs>
  );
}

function ExportarCorpo({
  driver, modo, seletorTipo, tipoRotulo, configAberto, setConfigAberto,
}: {
  driver: DriverRecorte;
  modo: ModoExportarDados;
  seletorTipo: React.ReactNode;
  tipoRotulo: string;
  configAberto: boolean;
  setConfigAberto: (v: boolean) => void;
}) {
  const tenantId = useActiveTenantId();
  const fuso = useStoreTimezone();
  const { tipo, catalogo, prefScreen } = driver;
  // Visão Geral é edição inline de produto: fica fixa nos níveis editáveis ("1" SKU e "2" Até cor) — nunca oferece os que só leem ("4" Movimentações, "5" SLA por etapa).
  const niveisDriver = useMemo(
    () => (modo === "visao-geral" ? driver.niveis.filter((n) => n.valor === "1" || n.valor === "2") : driver.niveis),
    [driver.niveis, modo],
  );

  const [colunasPref, setColunasPref] = useUserPref("export", prefScreen, "colunas", []);
  const [niveisPref, setNiveisPref] = useUserPref("export", prefScreen, "niveis", []);
  // Ordem escolhida pelo usuário (prévia + arquivo): o arrastar do cabeçalho da prévia grava aqui (por `mesclarOrdem`, que preserva a posição das
  // colunas OCULTAS — a prévia só enxerga as visíveis) e `ordenarColunas` lê daqui.
  const [ordemPref, setOrdemPref] = useUserPref("export", prefScreen, "ordem", []);
  // Largura por coluna ("<chave>:<px>") e colunas congeladas (chaves) da prévia — por usuário.
  const [larguraPref, setLarguraPref] = useUserPref("export", prefScreen, "largura", []);
  const [congeladasPref, setCongeladasPref] = useUserPref("export", prefScreen, "congeladas", []);
  // Separados (default) / Agrupados por conjunto: array de 1 elemento ("1" = agrupado; vazio = separado). Só o driver com `suportaAgrupar` o usa.
  const [agruparPref, setAgruparPref] = useUserPref("export", prefScreen, "agrupar", []);

  const rotulos = useMemo(() => rotulosDoTipo(tipo), [tipo]);
  const catalogoKeys = useMemo(() => catalogo.map((c) => c.key), [catalogo]);
  const niveisDoDriver = useMemo(() => niveisDriver.map((n) => n.valor), [niveisDriver]);

  // Níveis: só os do tipo, ordenados. Na Visão Geral é ESCOLHA ÚNICA: no máx. 1 (o menor marcado; default SKU "1"
  // se nada salvo) — a tabela mostra um nível por vez, então pref com 2 níveis (legado) cai para o primeiro.
  const niveisSel = useMemo(() => {
    const marcados = niveisDoDriver.filter((v) => niveisPref.includes(v));
    if (modo !== "visao-geral") return marcados;
    return marcados.length > 0 ? [marcados[0]] : (niveisDoDriver[0] ? [niveisDoDriver[0]] : []);
  }, [niveisDoDriver, niveisPref, modo]);

  // Aba da prévia (só com 2+ níveis marcados no modo exportar): o nível que a prévia mostra é a aba escolhida enquanto ainda está marcada; senão o primeiro marcado.
  const [abaPrevia, setAbaPrevia] = useState<string | null>(null);
  const nivelPrevia = nivelDaPrevia(niveisSel, abaPrevia);
  const mostrarAbas = modo === "exportar" && niveisSel.length > 1;

  const recorte = driver.useRecorte(niveisSel);
  const agrupar = !!recorte.suportaAgrupar && agruparPref[0] === "1";

  // Edição inline (só Visão Geral, tipo Produto): linhas tocadas por `_modelo_id` → {campo: valor}; o Salvar (abaixo) grava o Map INTEIRO.
  // Trocar de recorte (coleção/subcoleção) descarta o que foi tocado: nunca editar o produto de um recorte e salvar noutro.
  const { canEdit } = useAuth();
  const qc = useQueryClient();
  const [sujas, setSujas] = useState<Map<string, Record<string, unknown>>>(() => new Map());
  // `rev` de cada produto na 1ª vez que foi tocado (a base da edição): a prévia relida/paginada NÃO troca a base de quem já está sujo
  // (senão o Salvar sobrescreveria o que outra pessoa gravou no meio). `revsVistosRef` = o que a prévia atual traz (`_rev` do nível 1).
  const revsVistosRef = useRef<Map<string, { rev: number | string | null | undefined }>>(new Map());
  // NCM como veio do servidor, por produto, ACUMULADO entre páginas (como `coresVistasRef`): o aviso "8 números" só vale para o NCM que a pessoa MUDOU.
  const ncmOriginaisRef = useRef<Map<string, unknown>>(new Map());
  const revBaseRef = useRef<Map<string, { rev: number | string | null | undefined }>>(new Map());
  // Linhas de COR (nível 2) por produto, ACUMULADAS entre páginas/prévias: o Salvar da grade manda a grade COMPLETA do produto tocado
  // (a RPC é estado completo), então precisa das linhas mesmo se a pessoa mudou de página depois de editar.
  const coresVistasRef = useRef<Map<string, Record<string, unknown>[]>>(new Map());
  // Nome (ou REF/SKU) de cada produto visto na prévia, ACUMULADO entre páginas: o aviso do Salvar diz QUAL produto o banco recusou, não só "N com erro".
  const rotulosVistosRef = useRef<RotulosProdutos>(new Map());
  const recorteChave = JSON.stringify(recorte.chave);
  useEffect(() => {
    setSujas(new Map());
    revBaseRef.current = new Map();
    coresVistasRef.current = new Map(); // NB1: zerar junto (senão linhas de cor de outro recorte vazam no ref)
  }, [recorteChave]);
  const onEditarCelula = useCallback((modeloId: string, key: string, valor: unknown) => {
    if (!revBaseRef.current.has(modeloId)) {
      revBaseRef.current.set(modeloId, revsVistosRef.current.get(modeloId) ?? { rev: null });
    }
    setSujas((prev) => {
      // `undefined` = a pessoa voltou a célula ao valor original (ex. Keywords): tira só a chave; sem mais nada tocado o produto deixa de estar sujo.
      const { sujas: prox, produtoLimpo } = aplicarEdicaoSuja(prev, modeloId, key, valor);
      if (produtoLimpo) revBaseRef.current.delete(modeloId);
      return prox;
    });
  }, []);

  // Colunas VISÍVEIS = as que valem para os níveis marcados (com 2 níveis, a união) e não dependem de um recurso desligado. Coluna fora disso fica
  // OCULTA, nunca apagada: a pref `colunas` segue guardando a marcação (trocar de nível e voltar a reapresenta).
  const visiveis = useMemo(() => camposVisiveis(catalogo, niveisSel, niveisDoDriver), [catalogo, niveisSel, niveisDoDriver]);
  const visiveisKeys = useMemo(() => visiveis.map((c) => c.key), [visiveis]);
  const gruposVisiveis = useMemo(() => agruparPorGrupo(visiveis), [visiveis]);

  // Colunas que vão à RPC/prévia/arquivo: marcadas ∩ VISÍVEIS, na ordem do usuário (pref `ordem`); sem posição = ordem do catálogo.
  // Vira `_campos` → a RPC preserva a ordem → `baixarExport` usa `dados.colunas`: vale na prévia e no arquivo. Pref antiga com coluna oculta
  // (ex. "Preço do conjunto" com o recurso desligado) nunca chega ao servidor, que recusaria o pedido inteiro.
  const colunasSel = useMemo(
    () => ordenarColunas(colunasPref, ordemPref, visiveisKeys),
    [colunasPref, ordemPref, visiveisKeys],
  );

  const pronto = recorte.escolhido && colunasSel.length > 0 && niveisSel.length > 0;

  // Página da prévia (0-based; só o driver com `suportaOffset` navega). Volta à 1ª ao mudar recorte/colunas/níveis.
  // Paginar NÃO mexe em `sujas` (o descarte das edições é só no efeito de `recorteChave`). Reordenar colunas não reseta (compara o CONJUNTO).
  const [pagina, setPagina] = useState(0);
  const conjuntoColunas = [...colunasSel].sort().join(",");
  const conjuntoNiveis = [...niveisSel].sort().join(",");
  useEffect(() => {
    setPagina(0);
  }, [recorteChave, conjuntoColunas, conjuntoNiveis, agrupar]);
  const paginaAtiva = recorte.suportaOffset ? pagina : 0;

  // ---- Prévia ----
  const previaQ = useQuery({
    queryKey: ["exportar-previa", tenantId, ...recorte.chave, colunasSel.join(","), niveisSel.join(","), paginaAtiva, agrupar],
    enabled: !!tenantId && pronto && recorte.pronta,
    // 1 nova tentativa — menos para a recusa de coluna (`exportar_campo_invalido`): é determinística (repetir só atrasaria 1 s a explicação).
    retry: (tentativas, erro) => tentativas < 1 && !ehExportarCampoInvalido(erro),
    placeholderData: (anterior) => anterior,
    queryFn: () => recorte.chamarRpc(colunasSel, niveisSel, LIMITE_PREVIA, offsetDaPagina(paginaAtiva, LIMITE_PREVIA), agrupar),
  });

  // ---- Baixar ----
  const baixar = useMutation({
    mutationFn: async () => {
      const dados = await recorte.chamarRpc(colunasSel, niveisSel, null, 0, agrupar);
      // O driver prepara o arquivo (ex.: produto com "Destacar em vermelho" busca os obrigatórios da Integração): se falhar, lança e NADA é baixado.
      const prep: ArquivoPreparado = recorte.prepararArquivo ? await recorte.prepararArquivo({ dados, niveisSel, colunas: colunasSel }) : { dados };
      const gerou = await baixarExport(prep.dados, niveisSel, recorte.nomeBaseArquivo(fuso), {
        rotulos: comRotulosExtras(rotulos, prep.dados.rotulosExtras), // + o cabeçalho das colunas que o driver montou (SLA por etapa)
        nomeAba: driver.nomeAba,
        keysValidas: keysValidasDoTipo(tipo),
        catalogo, // cada aba leva só as colunas que valem para o nível dela
        estilos: prep.estilos,
        forcarXlsx: prep.forcarXlsx,
      });
      return { total: prep.dados.total, gerou };
    },
    onSuccess: ({ total, gerou }) => {
      // "Arquivo gerado" só se o arquivo existe: nível marcado que não veio na resposta (ou sem coluna que valha) não gera nada.
      if (gerou) toast.success(`Arquivo gerado com ${total} ${total === 1 ? driver.item.um : driver.item.varios}.`);
      else toast.warning("Nenhum nível com dados para exportar.");
    },
    // `ArquivoNaoPreparadoError` = o driver não conseguiu preparar o arquivo: o texto do PASSO que falhou (ex.: "…Nada foi baixado.") é o fallback.
    onError: (e) => toast.error(e instanceof ArquivoNaoPreparadoError ? mensagemErro(e.causa, e.fallback) : mensagemErro(e, "Não foi possível exportar.")),
  });

  // TODA ação de marcar na tela grava por aqui: nova pref = (pref atual SEM as chaves visíveis) ∪ (visíveis marcadas). Só o que está visível muda;
  // a marcação OCULTA (outro nível, recurso desligado) e a chave fora do catálogo ficam como estão. Nenhum efeito reescreve a pref ao trocar de nível.
  const gravarMarcadasVisiveis = (marcadasVisiveis: string[]) =>
    setColunasPref(mesclarMarcacao(colunasPref, visiveisKeys, marcadasVisiveis, catalogoKeys));
  const alternarColuna = (key: string, marcar: boolean) => gravarMarcadasVisiveis(aplicarMarcacao(colunasSel, [key], marcar));
  // Marcar/desmarcar um conjunto de colunas (tudo ou um grupo) — só as visíveis (as `keys` já vêm da lista visível).
  const marcarKeys = (keys: string[], marcar: boolean) => gravarMarcadasVisiveis(aplicarMarcacao(colunasSel, keys, marcar));
  const alternarNivel = (valor: string, marcar: boolean) => {
    // Visão Geral: ESCOLHA ÚNICA (a tabela mostra um nível por vez; marcar vários não mostra "as duas versões").
    // Exportar dados: MULTI (um nível = CSV; vários = Excel com uma aba por nível).
    if (modo === "visao-geral") {
      if (marcar) setNiveisPref([valor]);
      return; // não permite desmarcar o único no modo escolha-única
    }
    const set = new Set(niveisSel);
    // Nível com colunas só dele (ex.: "4. Movimentações"): ao LIGAR, marca-as no MESMO clique — direto na pref, não por `mesclarMarcacao`, porque elas ainda não estão
    // visíveis (só passam a ser com o nível marcado) — e leva a aba da prévia para ele. Desmarcar o nível não desmarca coluna (ocultar ≠ apagar).
    if (marcar && !set.has(valor) && niveisDriver.find((n) => n.valor === valor)?.marcaColunasProprias) {
      setColunasPref(marcacaoAoLigarNivel(colunasPref, catalogo, valor));
      setAbaPrevia(valor);
    }
    if (marcar) set.add(valor);
    else {
      set.delete(valor);
      // Desmarcou o nível da aba escolhida: esquece a escolha (a prévia já cai no primeiro marcado; sem isto, marcar o nível de novo pularia de volta para a aba velha).
      if (abaPrevia === valor) setAbaPrevia(null);
    }
    setNiveisPref(niveisDoDriver.filter((v) => set.has(v)));
  };

  // Mistura de colunas-resumo (por produto) com colunas por serviço (1 linha cada). `colunasSel` já é só o VISÍVEL: a coluna por serviço só existe no
  // nível SKU, então o aviso não dispara quando ela está oculta. (O antigo aviso "serviço sem o nível SKU" + atalho "Mostrar SKU" saiu: a coluna de
  // serviço oculta no nível Cor nem chega à RPC, e a dica sob os níveis já diz que ela aparece no outro nível.)
  const avisoMisturaServico = misturaResumoEServico(colunasSel);

  // Aviso da prévia: com 2+ níveis marcados e algum sem NENHUMA coluna que valha (ex. só "Cor base" com SKU + Até cor), o arquivo pula a aba vazia — e com
  // uma aba só sai CSV. Só avisa; o arquivo não muda (decisão do dono: aba sem coluna é pulada).
  const rotuloDoNivel = (n: string) => niveisDriver.find((x) => x.valor === n)?.rotulo ?? n;
  const niveisVazios = niveisSel.length > 1 ? niveisSemColuna(colunasSel, niveisSel, catalogo) : [];
  const niveisComColuna = niveisSel.filter((n) => !niveisVazios.includes(n));
  const avisoNivelSemColuna = niveisVazios.length > 0 && niveisComColuna.length > 0
    ? `As colunas marcadas só têm valor em ${niveisComColuna.map((n) => `“${rotuloDoNivel(n)}”`).join(" e ")}; o arquivo terá só ${niveisComColuna.length === 1 ? "essa aba" : "essas abas"}.`
    : null;

  // Aviso do TIPO sobre a prévia (ex.: tecido por mês: a cor do arquivo só no Excel, totais parciais da prévia cortada; Nº do pedido que sairia vazio). Calculado sobre o que vai à RPC.
  const avisoDaPrevia = recorte.avisoPrevia?.(colunasSel, niveisSel, previaQ.data ? { total: previaQ.data.total, limite: LIMITE_PREVIA } : undefined) ?? null;

  // Dica sob os níveis: o que só aparece no OUTRO nível (vazia com todos os níveis marcados).
  const dicaNivel = dicaOutroNivel(catalogo, niveisSel, niveisDoDriver);
  // Legenda das etiquetas: produto = onde preenche (SKU/Cor); outros tipos = o aviso de variante do driver, só se há coluna de variante visível.
  const legendaVariante = tipo !== "produto" && visiveis.some((c) => c.soVariante) ? driver.avisoVariante : undefined;

  // Coluna que o servidor recusou na prévia (site novo × banco velho, coluna que sumiu): o botão "Desmarcar essa coluna" tira SÓ essa chave da marcação
  // (a única ação que remove marcação; não mexe em ordem/níveis/outras). Só aparece se a chave está mesmo marcada.
  const chaveRecusada = previaQ.isError ? chaveExportarCampoInvalido(previaQ.error) : null;
  const desmarcarRecusada = chaveRecusada && colunasPref.includes(chaveRecusada)
    ? () => setColunasPref(colunasPref.filter((k) => k !== chaveRecusada))
    : null;

  const baixarDesabilitado = !pronto || baixar.isPending;
  const previa = previaQ.data;
  // Cabeçalhos da prévia: os do catálogo do tipo + os que o driver montou na resposta (colunas por etapa do SLA).
  const rotulosPrevia = useMemo(() => comRotulosExtras(rotulos, previa?.rotulosExtras), [rotulos, previa?.rotulosExtras]);
  // Marcou um nível novo e a consulta ainda carrega: a resposta anterior (`placeholderData`) não tem as linhas dele — não mostra uma tabela vazia como se fosse o resultado.
  const previaSemONivel = previaQ.isPlaceholderData && !!nivelPrevia && !!previa && !(nivelPrevia in previa.niveis);
  const linhasDoNivel = previa && nivelPrevia ? (previa.niveis[nivelPrevia] ?? []) : [];
  // Porta do tipo: o tecido por mês acrescenta as linhas de total (a mesma conta do arquivo); sem porta, as linhas do servidor como vieram.
  const linhasPrevia = recorte.linhasDaPrevia && nivelPrevia
    ? recorte.linhasDaPrevia({ nivel: nivelPrevia, linhas: linhasDoNivel, colunas: colunasSel, niveis: niveisSel })
    : linhasDoNivel;
  // Ordem da prévia = `colunasSel` (já com a `ordem` do usuário), restrita ao que a RPC trouxe: reordenar reflete na hora,
  // sem esperar o refetch (senão `placeholderData` mostraria a ordem antiga por um instante e a coluna "voltaria").
  // + as colunas DINÂMICAS de grade (`gplan__/greal__<tam>`) que o servidor devolveu: elas não estão em `colunasSel` (lá só há os mestres).
  // Só as colunas que valem para o nível que a prévia mostra (a aba): com 2 níveis a RPC traz a UNIÃO (o arquivo precisa dela), mas a prévia
  // das linhas do SKU não exibe "Cor base" (coluna toda vazia). A grade dinâmica passa (vale nos níveis 1 e 2).
  const colunasPrevia = previa && nivelPrevia ? colunasDoNivel(colunasDaPrevia(colunasSel, previa.colunas), nivelPrevia, catalogo) : [];
  const nomeNivelPrevia = niveisDriver.find((n) => n.valor === nivelPrevia)?.rotulo ?? "";
  // Aba de nível com colunas próprias (ex.: "4. Movimentações") em que NENHUMA delas está marcada: avisa e oferece marcá-las (a mesma conta de ligar o nível).
  const nivelPreviaMarcaProprias = !!niveisDriver.find((n) => n.valor === nivelPrevia)?.marcaColunasProprias;
  const avisoSemColunaPropria = !!nivelPrevia && nivelPreviaMarcaProprias && nivelSemColunaPropria(colunasSel, catalogo, nivelPrevia);
  const nPaginas = previa ? totalPaginas(previa.total, LIMITE_PREVIA) : 0;
  // Fatia da página atual: itens a partir do offset, no máximo LIMITE_PREVIA.
  const itensMostrados = previa ? Math.max(0, Math.min(LIMITE_PREVIA, previa.total - offsetDaPagina(paginaAtiva, LIMITE_PREVIA))) : 0;
  const mostrarNavegacao = !!recorte.suportaOffset && !!previa && previa.total > LIMITE_PREVIA;
  // Se o total encolheu (outra pessoa apagou produtos) e a página saiu do alcance, volta à última.
  useEffect(() => {
    if (recorte.suportaOffset && nPaginas > 0 && pagina >= nPaginas) setPagina(nPaginas - 1);
  }, [recorte.suportaOffset, nPaginas, pagina]);
  const nNiveis = niveisDriver.length;

  // `_rev` por produto: as linhas da prévia que trazem `_modelo_id`/`_rev` (nível 1 sempre; qualquer nível que traga serve).
  // Guardado em ref (lido no 1º toque de cada produto); atualizado a cada prévia nova.
  useEffect(() => {
    if (!previa) return;
    const m = new Map<string, { rev: number | string | null | undefined }>();
    for (const linhas of Object.values(previa.niveis)) {
      for (const l of linhas ?? []) {
        if (l._modelo_id != null && l._rev != null && !m.has(String(l._modelo_id))) m.set(String(l._modelo_id), { rev: l._rev as number | string });
      }
    }
    revsVistosRef.current = m;
    for (const linhas of Object.values(previa.niveis)) {
      for (const l of linhas ?? []) if (l._modelo_id != null && "ncm" in l) ncmOriginaisRef.current.set(String(l._modelo_id), l.ncm);
    }
    for (const linhas of Object.values(previa.niveis)) {
      for (const l of linhas ?? []) {
        if (l._modelo_id == null) continue;
        lembrarRotulo(rotulosVistosRef.current, String(l._modelo_id), l); // só vale se a coluna Nome / REF-SKU foi marcada na exportação
      }
    }
    // Linhas de cor da prévia nova substituem as do mesmo produto (valor mais fresco); produtos de outras páginas ficam.
    const porProduto = new Map<string, Record<string, unknown>[]>();
    for (const l of previa.niveis["2"] ?? []) {
      if (l._modelo_id == null || l._variante_ordem == null) continue;
      const id = String(l._modelo_id);
      porProduto.set(id, [...(porProduto.get(id) ?? []), l]);
    }
    for (const [id, ls] of porProduto) coresVistasRef.current.set(id, ls);
  }, [previa]);

  // ---- Salvar (só Visão Geral) ----
  // NCM só com 8 números: produto com NCM editado que não fecha 8 = célula em vermelho + Salvar travado com o aviso (nada vai ao servidor).
  const ncmInvalidos = useMemo(() => produtosComNcmInvalido(sujas, ncmOriginaisRef.current), [sujas]);
  const salvar = useMutation({
    mutationFn: async () => {
      if (produtosComNcmInvalido(sujas, ncmOriginaisRef.current).length > 0) throw new RecusaEsperadaError(MSG_NCM_INVALIDO);
      const enviados = new Map(sujas); // retrato do que foi mandado (a pessoa pode seguir editando durante o envio)
      // Três canais SEPARADOS: o escalar nunca recebe chave de grade nem `shooting__*` (a RPC de produtos as rejeitaria) e cada outro só recebe as suas.
      // Shooting POR COR (status Sim/Não E data, chave `shooting__<cq>__<ordem>` com valor `{foto?,data?}`) vai TODO pelo canal de shooting
      // (`shooting_definir`); não existe mais data de shooting escalar do produto.
      const { escalar, grade, shooting } = separarSujas(enviados);
      const vazio: ResultadoExport = { salvos: 0, conflito: 0, erro: 0, porLinha: new Map() };
      const itensEscalar = montarItens(escalar, revBaseRef.current);
      const rp = itensEscalar.length > 0 ? await salvarProdutos(itensEscalar) : vazio;
      // Mesmo produto nos 2 canais: o escalar salvo já subiu o `rev` — a grade segue com o rev novo (senão conflitaria consigo mesma).
      const revGrade = new Map(revBaseRef.current);
      for (const [id, resp] of rp.porLinha) {
        if (resp.status === "salvo") revGrade.set(id, { rev: resp.rev_novo as number | string | null | undefined });
      }
      const linhasCor = [...coresVistasRef.current.values()].flat();
      const itensGrade = montarItensGrade(grade, revGrade, linhasCor);
      const rg = itensGrade.length > 0 ? await salvarGrades(itensGrade, nomesDasCores(linhasCor)) : vazio;
      // Shooting: 1 chamada de `shooting_definir` por MODELO tocado, mandando só as cores/campos tocados; o merge por cor (preserva o que não
      // foi tocado, inclusive cor fora da prévia) é do SERVIDOR — o cliente não lê estado antes. Sem rev (não mexe em `modelos.rev`).
      const shootingPorModelo = agruparShootingPorModelo(shooting);
      const rs = shootingPorModelo.length > 0 ? await salvarShooting(shootingPorModelo) : { ...vazio, modelosSalvos: new Set<string>() };
      return { rp, rg, rs, enviados, r: somarResultados(somarResultados(rp, rg), rs) };
    },
    onSuccess: async ({ rp, rg, rs, r, enviados }) => {
      const texto = textoResultadoExport(r);
      if (r.conflito === 0 && r.erro === 0) toast.success(`${texto}.`);
      else {
        // Diz QUAL produto o banco recusou e por quê (em português). Recusa da grade por lacre (produto fechado depois que a prévia abriu) ou por dono da grade (OC encomendada / recebido: a prévia não sabe) não deixa célula marcada: ela volta ao valor salvo.
        const recusas = textoRecusas([rp, rg, rs], (id) => rotuloDoProduto(rotulosVistosRef.current, id));
        const marcados = restamMarcados(rp, rg, rs) ? " Os que não salvaram continuam marcados." : "";
        toast.warning(`${texto}.${marcados}${recusas ? ` ${recusas}` : ""}`);
      }
      // Salvo (por CANAL): a base passa a ser o rev novo; sai de `sujas` só a chave salva e não reeditada durante o envio.
      // Conflito/erro FICAM. Produto com 1 canal salvo e o outro pendente mantém só as chaves do canal pendente.
      const revNovo = new Map<string, { rev: number | string | null | undefined }>();
      for (const res of [rp, rg]) {
        for (const [id, resp] of res.porLinha) {
          if (resp.status === "salvo") revNovo.set(id, { rev: resp.rev_novo as number | string | null | undefined });
        }
      }
      for (const [id, base] of revNovo) {
        // Algum canal do produto em conflito → a base fica (seguir com o rev novo sobrescreveria a mudança alheia).
        if (rp.porLinha.get(id)?.status === "conflito" || rg.porLinha.get(id)?.status === "conflito") continue;
        revBaseRef.current.set(id, base);
      }
      setSujas((prev) => {
        const prox = new Map(prev);
        const ids = new Set<string>([...rp.porLinha.keys(), ...rg.porLinha.keys(), ...rs.porLinha.keys()]);
        for (const id of ids) {
          const mandado = enviados.get(id);
          const atual = prev.get(id);
          if (!mandado || !atual) continue;
          const salvoEscalar = rp.porLinha.get(id)?.status === "salvo";
          const salvoGrade = rg.porLinha.get(id)?.status === "salvo";
          const resto = { ...atual };
          for (const k of Object.keys(mandado)) {
            // Shooting: salvo por MODELO (a RPC é por modelo; erro/conflito mantém as chaves). O `rev` não entra.
            const doCanalSalvo = ehChaveGradeSuja(k)
              ? salvoGrade
              : ehChaveShootingSuja(k)
                ? rs.modelosSalvos.has(id)
                : salvoEscalar;
            if (doCanalSalvo && k in resto && Object.is(resto[k], mandado[k])) delete resto[k];
          }
          if (Object.keys(resto).length === 0) {
            prox.delete(id);
            revBaseRef.current.delete(id);
          } else {
            prox.set(id, resto);
          }
        }
        // Grade recusada por LACRE ou por DONO da grade (OC/recebido): a célula volta ao valor salvo (senão a mesma recusa se repetiria a cada Salvar). As outras células do produto e os outros produtos ficam como estão.
        const sem = tirarGradeRecusadaPorLacre(prox, enviados, rg);
        for (const id of sem.produtosLimpos) revBaseRef.current.delete(id);
        return sem.sujas;
      });
      // Relê a prévia (rev novo e valores do servidor).
      await qc.invalidateQueries({ queryKey: ["exportar-previa"] });
    },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível salvar.")),
  });

  // No modo exportar o resumo começa pelo tipo; na Visão Geral o tipo é fixo (Produto), então omite.
  const resumoColsNiveis = `${colunasSel.length} ${colunasSel.length === 1 ? "coluna" : "colunas"} · ${niveisSel.length} ${niveisSel.length === 1 ? "nível" : "níveis"}`;
  const resumoConfig = modo === "exportar" ? `${tipoRotulo} · ${resumoColsNiveis}` : resumoColsNiveis;

  return (
    <div className="grid gap-4">
      {/* Barra: Configurar (abre o Dialog com tipo/recorte/níveis/colunas) + resumo + Baixar (exportar) / Salvar (visão geral). Fora do Dialog. */}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => setConfigAberto(true)}>
          <SlidersHorizontal className="mr-2 h-4 w-4" />
          Configurar
        </Button>
        <span className="text-xs text-muted-foreground">{resumoConfig}</span>
        {recorte.suportaAgrupar && (
          <div className="flex items-center gap-1" role="group" aria-label="Conjuntos" title="Agrupados: 1 linha por conjunto no nível SKU (as linhas de cor e tamanho não agrupam).">
            <Button type="button" size="sm" variant={agrupar ? "outline" : "default"} aria-pressed={!agrupar} onClick={() => setAgruparPref([])}>
              Separados
            </Button>
            <Button type="button" size="sm" variant={agrupar ? "default" : "outline"} aria-pressed={agrupar} onClick={() => setAgruparPref(["1"])}>
              Agrupados
            </Button>
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {modo === "visao-geral" && tipo === "produto" && sujas.size > 0 && (
            <>
              <span className="text-xs text-muted-foreground">
                {sujas.size} {sujas.size === 1 ? "produto alterado" : "produtos alterados"}
              </span>
              {ncmInvalidos.length > 0 && (
                <span role="alert" className="text-xs text-destructive" data-testid="aviso-ncm-invalido">
                  {MSG_NCM_INVALIDO}
                </span>
              )}
              <Button type="button" onClick={() => salvar.mutate()} disabled={!pronto || salvar.isPending || ncmInvalidos.length > 0}>
                <Save className="mr-2 h-4 w-4" />
                {salvar.isPending ? "Salvando…" : "Salvar"}
              </Button>
            </>
          )}
          {modo === "exportar" && (
            <Button type="button" onClick={() => baixar.mutate()} disabled={baixarDesabilitado}>
              <Download className="mr-2 h-4 w-4" />
              {baixar.isPending ? "Gerando…" : "Baixar"}
            </Button>
          )}
        </div>
      </div>

      {/* Tabela: no modo exportar chama-se "Prévia"; na Visão Geral é a tabela de trabalho (sem título). */}
      <section className="grid gap-3">
        {modo === "exportar" && <h2 className="text-sm font-medium">Prévia</h2>}
        {!recorte.escolhido ? (
          <p className="text-sm text-muted-foreground">{recorte.avisoSemRecorte} Use o botão “Configurar”.</p>
        ) : colunasSel.length === 0 ? (
          <p className="text-sm text-muted-foreground">Marque ao menos uma coluna (em “Configurar”).</p>
        ) : niveisSel.length === 0 ? (
          <p className="text-sm text-muted-foreground">Marque ao menos um nível (em “Configurar”).</p>
        ) : recorte.avisoDependenciaErro ? (
          <p className="text-sm text-muted-foreground">{recorte.avisoDependenciaErro}</p>
        ) : previaQ.isError ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-destructive">{mensagemErro(previaQ.error, modo === "exportar" ? "Não foi possível carregar a prévia." : "Não foi possível carregar os dados.")}</span>
            {desmarcarRecusada && (
              <Button type="button" size="sm" variant="outline" onClick={desmarcarRecusada}>
                Desmarcar essa coluna
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" onClick={() => void previaQ.refetch()} disabled={previaQ.isFetching}>
              {previaQ.isFetching ? "Tentando…" : "Tentar de novo"}
            </Button>
          </div>
        ) : !previa || previaSemONivel ? (
          <p className="text-sm text-muted-foreground">{modo === "exportar" ? "Carregando a prévia…" : "Carregando os dados…"}</p>
        ) : previa.total === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum {driver.item.um} neste recorte.</p>
        ) : (
          <PreviaComAbas
            abas={mostrarAbas}
            niveis={niveisSel}
            valor={nivelPrevia ?? ""}
            rotuloDaAba={(n) => driver.nomeAba[n] ?? rotuloDoNivel(n)}
            onValor={setAbaPrevia}
          >
            <p className="text-xs text-muted-foreground">
              Mostrando {itensMostrados} {agrupar ? (itensMostrados === 1 ? "conjunto ou produto" : "conjuntos e produtos") : itensMostrados === 1 ? driver.item.um : driver.item.varios} de {previa.total} · linhas do nível “{nomeNivelPrevia}”
              {modo === "visao-geral" && tipo === "produto" ? " · Os campos com caixa são editáveis; “Salvar” grava as alterações." : ""}
            </p>
            {mostrarNavegacao && (
              <div className="flex items-center gap-2 text-sm" role="navigation" aria-label="Páginas da prévia">
                <Button type="button" size="sm" variant="outline" aria-label="Página anterior" disabled={paginaAtiva <= 0} onClick={() => setPagina((p) => Math.max(0, p - 1))}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span data-testid="previa-pagina">Página {paginaAtiva + 1} de {nPaginas}</span>
                <Button type="button" size="sm" variant="outline" aria-label="Próxima página" disabled={paginaAtiva >= nPaginas - 1} onClick={() => setPagina((p) => Math.min(nPaginas - 1, p + 1))}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
            {agrupar && (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground" role="status" data-testid="aviso-agrupado">
                Agrupados: no nível “SKU”, os produtos de um mesmo conjunto saem numa linha só (“Conjunto: A + B”, REF do primeiro, preço do conjunto; o resto fica vazio)
                {modo === "visao-geral" ? " e essa linha não é editável" : ""}. {niveisSel.includes("1") ? "" : "O nível “SKU” não está marcado, então nada é agrupado. "}As linhas de cor não agrupam.
              </p>
            )}
            {avisoDaPrevia && (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground" role="status" data-testid="aviso-previa">
                {avisoDaPrevia}
              </p>
            )}
            {avisoNivelSemColuna && (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground" role="status" data-testid="aviso-nivel-sem-coluna">
                {avisoNivelSemColuna}
              </p>
            )}
            {avisoSemColunaPropria && nivelPrevia && (
              <div className="flex flex-wrap items-center gap-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground" role="status" data-testid="aviso-nivel-sem-coluna-propria">
                <span>Nenhuma coluna de “{rotuloDoNivel(nivelPrevia)}” está marcada.</span>
                <Button type="button" size="sm" variant="outline" onClick={() => setColunasPref(marcacaoAoLigarNivel(colunasPref, catalogo, nivelPrevia))}>
                  Marcar as colunas deste nível
                </Button>
              </div>
            )}
            {avisoMisturaServico && (
              <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-muted-foreground" role="status">
                Você marcou colunas-resumo de serviço (por produto) e colunas por serviço (1 linha cada): as colunas-resumo vão se repetir em cada linha de serviço.
              </p>
            )}
            <PreviaTabela
              colunas={colunasPrevia}
              linhas={linhasPrevia}
              rotulos={rotulosPrevia}
              // Base = a ordem EFETIVA de tudo o que tem lugar guardado: as marcadas (visíveis ou ocultas, na ordem do usuário/do catálogo) E as chaves que só
              // estão na pref `ordem` (coluna DESMARCADA que a pessoa pode remarcar depois e que volta ao lugar que tinha). `nova` só traz as visíveis.
              setOrdem={(nova) => setOrdemPref(mesclarOrdem(ordenarColunas([...new Set([...colunasPref, ...ordemPref])], ordemPref, catalogoKeys), nova))}
              largura={larguraPref}
              setLargura={setLarguraPref}
              congeladas={congeladasPref}
              setCongeladas={setCongeladasPref}
              editavel={modo === "visao-geral" && tipo === "produto"}
              onEditarCelula={onEditarCelula}
              sujas={sujas}
              podeEditarPrecoVarejo={podeEditarPrecoVarejo(canEdit)}
              podeEditarPrecoAtacado={podeEditarPrecoAtacado(canEdit)}
              alturaMaxClasse={modo === "visao-geral" ? "max-h-[70vh]" : "max-h-96"}
              moedaVirgula={modo === "visao-geral"}
              destaqueLinha={recorte.destaqueLinha}
            />
          </PreviaComAbas>
        )}
      </section>

      {/* Dialog "Configurar": TODOS os seletores (tipo, recorte, níveis, colunas). Estado/prefs já disparam o refetch da prévia ao mudar. */}
      <Dialog open={configAberto} onOpenChange={setConfigAberto}>
        <DialogContent fixedFooter className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Configurar</DialogTitle>
            <DialogDescription>
              {modo === "exportar"
                ? recorte.opcoesArquivo ? "Tipo, recorte, níveis, colunas e as opções do arquivo (“4. Arquivo”)." : "Tipo, recorte, níveis e colunas."
                : "Recorte, nível e colunas."} A tabela atualiza sozinha; feche para vê-la inteira.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid content-start gap-6 pr-1">
      {/* 0. Tipo (só no modo exportar; a Visão Geral é sempre Produto) */}
      {seletorTipo && (
        <section className="grid gap-3">
          {seletorTipo}
        </section>
      )}

      {/* 1. Filtros */}
      <section className="grid gap-3">
        <h2 className="text-sm font-medium">1. Recorte</h2>
        {recorte.filtros}
      </section>

      {/* 2. Níveis — vêm ANTES das colunas: a lista de colunas se ajusta aos níveis marcados.
          Exportar: multi (CSV/Excel por nível). Visão Geral: ESCOLHA ÚNICA (a tabela mostra um nível por vez). */}
      <section className="grid gap-3">
        <h2 className="text-sm font-medium">{modo === "visao-geral" ? "2. Nível" : "2. Níveis"}</h2>
        <div className="grid gap-2" role={modo === "visao-geral" ? "radiogroup" : undefined}>
          {niveisDriver.map((n) => (
            <div key={n.valor} className="flex items-center gap-2">
              {modo === "visao-geral" ? (
                <input
                  type="radio"
                  name="exportar-nivel"
                  id={`exportar-nivel-${n.valor}`}
                  className="h-4 w-4 accent-primary"
                  checked={niveisSel.includes(n.valor)}
                  onChange={() => alternarNivel(n.valor, true)}
                />
              ) : (
                <Checkbox
                  id={`exportar-nivel-${n.valor}`}
                  checked={niveisSel.includes(n.valor)}
                  onCheckedChange={(v) => alternarNivel(n.valor, v === true)}
                />
              )}
              <label htmlFor={`exportar-nivel-${n.valor}`} className="text-sm">
                {n.rotulo}{n.ajuda && <> <span className="text-xs text-muted-foreground">— {n.ajuda}</span></>}
              </label>
            </div>
          ))}
        </div>
        {modo === "exportar" && (
          <p className="text-xs text-muted-foreground" data-testid="dica-formato-arquivo">
            Um nível gera um arquivo CSV; {nNiveis > 2 ? "dois ou mais níveis geram" : "dois níveis geram"} um Excel com uma aba por nível — a não ser que as colunas marcadas só valham em um deles: aí sai um CSV só com ele.
            {tipo === "produto" && " No Produto, com “Destacar em vermelho” ligado, o arquivo sai em Excel (.xlsx) mesmo com um nível só."}
            {tipo === "tecido" && " No Tecido por mês (Mês, Ano e Recebido e/ou A receber), o arquivo traz 1 linha por variante e mês, sem linhas de total nem cor: com um nível só sai em CSV, com as mesmas linhas."}
          </p>
        )}
        {dicaNivel.length > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="dica-outro-nivel">
            Com o outro nível também aparecem: {dicaNivel.join(", ")}.
          </p>
        )}
      </section>

      {/* 3. Colunas — só as VISÍVEIS para os níveis marcados (as ocultas ficam guardadas na pref). Marcar tudo/grupo/Desmarcar operam só nelas. */}
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium">3. Colunas</h2>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted-foreground" data-testid="contador-colunas">
              {colunasSel.length} de {visiveis.length} colunas marcadas
            </span>
            <ControleMarcar
              keys={visiveisKeys}
              selecionadas={colunasSel}
              onMarcar={marcarKeys}
              rotuloMarcar="Marcar tudo"
              rotuloDesmarcar="Desmarcar tudo"
              variant="outline"
            />
          </div>
        </div>
        {tipo === "produto" ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>Etiqueta = onde a coluna tem valor:</span>
            <EtiquetaBadge etiqueta={ETIQUETA_SO_SKU} /> <span>só na linha do produto</span>
            <EtiquetaBadge etiqueta={ETIQUETA_SO_COR} /> <span>só nas linhas de cor</span>
            {modo !== "visao-geral" && (
              <>
                <EtiquetaBadge etiqueta={ETIQUETA_SO_MOV} /> <span>só nas movimentações</span>
                <EtiquetaBadge etiqueta={ETIQUETA_SO_SLA} /> <span>só no SLA por etapa</span>
              </>
            )}
            <EtiquetaBadge etiqueta={ETIQUETA_SKU_E_COR} /> <span>nos dois</span>
          </div>
        ) : legendaVariante ? (
          <p className="text-xs text-muted-foreground">{legendaVariante}</p>
        ) : null}
        {gruposVisiveis.map((g) => (
          <div key={g.grupo} className="grid gap-2">
            {/* Produto e Tecido têm seções nomeadas (`grupo` no catálogo); aviamento e insumo caem num grupo único "Colunas" (sem subtítulo = grid como antes). */}
            {gruposVisiveis.length > 1 && (
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.grupo}</h3>
                <ControleMarcar
                  keys={g.campos.map((c) => c.key)}
                  selecionadas={colunasSel}
                  onMarcar={marcarKeys}
                  rotuloMarcar="Marcar grupo"
                  rotuloDesmarcar="Desmarcar grupo"
                  variant="ghost"
                />
              </div>
            )}
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {g.campos.map((c) => {
                const etiqueta = etiquetaDaColuna(c, tipo);
                const idEtiqueta = `exportar-etiqueta-${c.key}`;
                return (
                  // Checkbox ao lado de um bloco (rótulo + etiqueta): se não couber, quebra a ETIQUETA para baixo do rótulo — nunca separa o rótulo do checkbox.
                  // A etiqueta é lida junto do checkbox (aria-describedby) para quem navega por Tab ouvir "só Cor".
                  <div key={c.key} className="flex min-w-0 items-start gap-2">
                    <Checkbox
                      id={`exportar-col-${c.key}`}
                      className="mt-0.5"
                      checked={colunasSel.includes(c.key)}
                      onCheckedChange={(v) => alternarColuna(c.key, v === true)}
                      aria-describedby={etiqueta ? idEtiqueta : undefined}
                    />
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <label htmlFor={`exportar-col-${c.key}`} className="text-sm">{c.rotulo}</label>
                      {etiqueta && <EtiquetaBadge etiqueta={etiqueta} id={idEtiqueta} testId={`etiqueta-${c.key}`} />}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      {/* 4. Arquivo — opções do ARQUIVO do tipo (hoje só o produto: "Destacar em vermelho"). Só no modo exportar: a Visão Geral não baixa nada. */}
      {modo === "exportar" && recorte.opcoesArquivo && (
        <section className="grid gap-3">
          <h2 className="text-sm font-medium">4. Arquivo</h2>
          {recorte.opcoesArquivo}
        </section>
      )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" className="ml-auto" onClick={() => setConfigAberto(false)}>Concluído</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
