// Modo "Fotos por cor" do Importar Dados: o usuário escolhe as fotos (sem planilha), o sistema casa o NOME de cada arquivo
// com o SKU até a cor de um produto da loja, confere no servidor quais cores ainda não têm foto e mostra a prévia do que
// vai receber foto e do que fica de fora. Nada é gravado aqui (a gravação é da próxima etapa).
//
// Fases (`Fase`): vazio → conferindo → previa, mais `bloqueado` (a loja não pode usar o modo) e `erro` (uma leitura do
// servidor falhou). A etapa da gravação acrescenta `gravando` e `concluido` ao tipo.
//
// P-57 ("carregar sem enganar"): leitura que falha NUNCA vira "sem foto" nem "catálogo vazio": vai para `erro`, com
// "Tentar de novo", e os arquivos escolhidos ficam. O catálogo é lido de novo a CADA conferência (nunca se confere com um
// catálogo velho). Cada leitura carrega uma geração: trocar de loja, recomeçar ou desmontar invalida o que ainda estava em
// voo, e o resultado atrasado é descartado.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type ReactNode,
} from "react";
import { AlertTriangle, ArrowLeft, ImagePlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useTenantModules } from "@/hooks/useTenantModules";
import { useReadOnly } from "@/components/RequirePermission";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageActionBar } from "@/components/shared/PageActionBar";
import { PreviaFotosPorCor } from "@/components/importar/fotos-cor/PreviaFotosPorCor";
import { indexarCatalogo } from "@/lib/import/fotos-cor/casar";
import { carregarCatalogo, montarCatalogo, type Catalogo } from "@/lib/import/fotos-cor/catalogo";
import { carregarEstadoCores } from "@/lib/import/fotos-cor/estado-cores";
import { LIMITES, modelosCasados, montarPlano } from "@/lib/import/fotos-cor/plano";
import {
  TEXTO_BLOQUEIO,
  TEXTO_LIMITE_LOTE,
  TEXTO_TAMANHO_NO_MEIO,
} from "@/lib/import/fotos-cor/textos";
import type { ArquivoEntrada, VarianteServidor } from "@/lib/import/fotos-cor/tipos";

type Fase = "vazio" | "conferindo" | "previa" | "bloqueado" | "erro";

const TEXTO_INTRO =
  "Selecione as fotos, sem planilha. Cada foto vai para o produto × cor cujo SKU até a cor está no COMEÇO do nome do arquivo. Só cores sem foto recebem; nada é gravado antes de Confirmar.";
const TEXTO_ERRO_LEITURA = "Não foi possível conferir o catálogo/as cores.";

/** A loja não pode usar o modo: formato do SKU que não serve (`bloqueio`) ou nenhum produto com SKU até a cor. */
const semUso = (c: Catalogo): boolean => c.bloqueio !== null || c.itens.length === 0;

/** O que o plano precisa de cada arquivo (o `File` fica na tela); o `id` é o mesmo do `Map` de arquivos. */
const entradasDe = (arquivos: Map<string, File>): ArquivoEntrada[] =>
  Array.from(arquivos, ([id, f]) => ({ id, nome: f.name, bytes: f.size, mime: f.type }));

/** Aviso âmbar (mesma receita do "somente leitura" da página). */
function AvisoAmbar({
  children,
  alerta = false,
  tipo,
}: {
  children: ReactNode;
  alerta?: boolean;
  tipo?: "bloqueio" | "erro" | "tamanho";
}): JSX.Element {
  return (
    <div
      role={alerta ? "alert" : undefined}
      data-aviso={tipo}
      className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="space-y-2">{children}</div>
    </div>
  );
}

export function ImportarFotosPorCor({
  onOcupado,
}: {
  /** Avisa a página que há trabalho em andamento (as abas ficam desabilitadas). Deve ser estável (ex.: um `setState`). */
  onOcupado: (ocupado: boolean) => void;
}): JSX.Element {
  const readOnly = useReadOnly();
  const tenantId = useActiveTenantId();
  const { modules, pronto } = useTenantModules();
  const comRevenda = !!modules.produto_acabado;
  const comImportado = !!modules.produto_importado;

  const [fase, setFase] = useState<Fase>("vazio");
  /** Os arquivos escolhidos, por id (`String(índice)`), na ordem em que o navegador os entregou. */
  const [arquivos, setArquivos] = useState<Map<string, File>>(() => new Map());
  /** O catálogo da última leitura (ao abrir o modo ou na última conferência). */
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null);
  /** As cores de cada produto que casou, como o servidor as devolveu na última conferência. */
  const [estado, setEstado] = useState<Map<string, VarianteServidor[]> | null>(null);
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null);
  /** `chaveAlvo → id do arquivo` que a pessoa prefere para aquela cor. */
  const [escolhido, setEscolhido] = useState<Map<string, string>>(() => new Map());
  /** Ids que a pessoa mandou não importar. Sempre um `Set` novo a cada mudança (o plano é um `useMemo`). */
  const [desmarcados, setDesmarcados] = useState<Set<string>>(() => new Set());

  const geracao = useRef(0);
  const entradaRef = useRef<HTMLInputElement>(null);

  /** Invalida toda leitura em voo: o resultado dela, quando chegar, é descartado. */
  const invalidar = useCallback(() => {
    geracao.current += 1;
  }, []);

  /** Volta ao começo (sem arquivos, sem prévia). Não lê nada. */
  const reiniciar = useCallback(() => {
    invalidar();
    setFase("vazio");
    setArquivos(new Map());
    setCatalogo(null);
    setEstado(null);
    setProgresso(null);
    setEscolhido(new Map());
    setDesmarcados(new Set());
    if (entradaRef.current) entradaRef.current.value = "";
  }, [invalidar]);

  /** Lê o catálogo da loja ao entrar no modo, para mostrar o bloqueio e o exemplo antes de escolher as fotos. */
  const abrirModo = useCallback(async () => {
    const minha = ++geracao.current;
    setCatalogo(null); // "Lendo o catálogo da loja…" até chegar (a escolha das fotos já está liberada)
    setFase("vazio");
    try {
      const lido = montarCatalogo(
        await carregarCatalogo(supabase, { tenantId, comRevenda, comImportado }),
      );
      if (minha !== geracao.current) return;
      setCatalogo(lido);
      setFase(semUso(lido) ? "bloqueado" : "vazio");
    } catch (e) {
      if (minha !== geracao.current) return;
      console.error("[importar-fotos-cor] leitura do catálogo falhou", e);
      setFase("erro");
    }
  }, [tenantId, comRevenda, comImportado]);

  /** Confere o lote: catálogo (de novo) → casamento dos nomes → cores no servidor. A prévia é montada pelo `useMemo`. */
  const conferir = useCallback(
    async (lote: Map<string, File>) => {
      const minha = ++geracao.current;
      setFase("conferindo");
      setProgresso(null);
      setEstado(null);
      try {
        const lido = montarCatalogo(
          await carregarCatalogo(supabase, { tenantId, comRevenda, comImportado }),
        );
        if (minha !== geracao.current) return;
        setCatalogo(lido);
        if (semUso(lido)) {
          setFase("bloqueado");
          return;
        }
        const indice = indexarCatalogo(lido.itens, lido.tamanhosSku);
        const modeloIds = modelosCasados(entradasDe(lote), indice);
        if (modeloIds.length > 0) setProgresso({ feito: 0, total: modeloIds.length });
        const lidas = await carregarEstadoCores(supabase, modeloIds, {
          onProgresso: (feito, total) => {
            if (minha === geracao.current) setProgresso({ feito, total });
          },
        });
        if (minha !== geracao.current) return;
        setEstado(lidas);
        setFase("previa");
      } catch (e) {
        if (minha !== geracao.current) return;
        console.error("[importar-fotos-cor] conferência falhou", e);
        setFase("erro");
      }
    },
    [tenantId, comRevenda, comImportado],
  );

  // Entrou no modo ou trocou de loja (com a loja e os módulos já carregados): volta ao começo e lê o catálogo da loja
  // ativa. Sair (troca de loja ou desmontar) invalida o que ainda estiver em voo, para nada da loja antiga aparecer na nova.
  useEffect(() => {
    if (!tenantId || !pronto) return;
    reiniciar();
    void abrirModo();
    return invalidar;
  }, [tenantId, pronto, abrirModo, reiniciar, invalidar]);

  // As abas da página ficam desabilitadas enquanto confere e na prévia (sair perderia a prévia). Ao desmontar, libera.
  useEffect(() => {
    onOcupado(fase === "conferindo" || fase === "previa");
  }, [fase, onOcupado]);
  useEffect(() => () => onOcupado(false), [onOcupado]);

  const entradas = useMemo(() => entradasDe(arquivos), [arquivos]);
  const indice = useMemo(
    () => (catalogo ? indexarCatalogo(catalogo.itens, catalogo.tamanhosSku) : null),
    [catalogo],
  );
  const plano = useMemo(
    () =>
      fase === "previa" && indice && estado
        ? montarPlano(entradas, indice, estado, { escolhido, desmarcados })
        : null,
    [fase, indice, estado, entradas, escolhido, desmarcados],
  );

  const aoEscolherArquivos = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const escolhidos = Array.from(input.files ?? []); // antes de limpar o campo (a lista é a mesma do campo)
    input.value = ""; // permite escolher os mesmos arquivos de novo depois de Recomeçar
    if (escolhidos.length === 0) return;
    if (escolhidos.length > LIMITES.maxArquivos) {
      toast.error(TEXTO_LIMITE_LOTE);
      return;
    }
    const lote = new Map(escolhidos.map((f, i) => [String(i), f] as [string, File]));
    setArquivos(lote);
    setEscolhido(new Map());
    setDesmarcados(new Set());
    void conferir(lote);
  };

  const escolher = useCallback((chaveAlvo: string, arquivoId: string) => {
    setEscolhido((prev) => new Map(prev).set(chaveAlvo, arquivoId));
  }, []);

  const alternarImportar = useCallback((arquivoId: string) => {
    setDesmarcados((prev) => {
      const proximo = new Set(prev);
      if (proximo.has(arquivoId)) proximo.delete(arquivoId);
      else proximo.add(arquivoId);
      return proximo;
    });
  }, []);

  /** Repete o que falhou (ou re-checa o bloqueio) sem perder os arquivos já escolhidos. */
  const tentarDeNovo = () => {
    if (arquivos.size > 0) void conferir(arquivos);
    else void abrirModo();
  };

  const recomecar = () => {
    reiniciar();
    void abrirModo();
  };

  // O exemplo usa o 1º item que recebe foto (produto reprovado não recebe, então não serve de exemplo).
  const exemplo = catalogo ? (catalogo.itens.find((i) => !i.reprovado) ?? catalogo.itens[0]) : null;

  let conteudo: ReactNode;
  if (fase === "bloqueado") {
    // Sem bloqueio mas sem nenhuma cor com SKU: o texto próprio de catálogo vazio.
    const chave = catalogo?.bloqueio ?? "catalogo_vazio";
    conteudo = (
      <AvisoAmbar tipo="bloqueio">
        <p>{TEXTO_BLOQUEIO[chave]}</p>
        <Button size="sm" variant="outline" onClick={tentarDeNovo}>
          Conferir de novo
        </Button>
      </AvisoAmbar>
    );
  } else if (fase === "erro") {
    conteudo = (
      <AvisoAmbar alerta tipo="erro">
        <p>{TEXTO_ERRO_LEITURA}</p>
        <Button size="sm" variant="outline" onClick={tentarDeNovo}>
          Tentar de novo
        </Button>
      </AvisoAmbar>
    );
  } else if (fase === "conferindo") {
    conteudo = (
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {progresso && progresso.total > 0
          ? `Conferindo as cores… ${progresso.feito}/${progresso.total}`
          : "Conferindo o catálogo…"}
      </div>
    );
  } else if (fase === "previa" && plano && catalogo) {
    conteudo = (
      <div className="space-y-4">
        {catalogo.tamanhoNoMeio && (
          <AvisoAmbar tipo="tamanho">
            <p>{TEXTO_TAMANHO_NO_MEIO}</p>
          </AvisoAmbar>
        )}
        <PreviaFotosPorCor
          plano={plano}
          arquivos={arquivos}
          contagem={catalogo.contagem}
          nCoresComSku={catalogo.itens.length}
          desmarcados={desmarcados}
          onEscolher={escolher}
          onAlternarImportar={alternarImportar}
        />
      </div>
    );
  } else {
    conteudo = (
      <div className="space-y-4">
        <p className="text-sm">{TEXTO_INTRO}</p>
        {exemplo ? (
          <p className="text-sm text-muted-foreground">
            {`Ex.: ${exemplo.skuCor}.jpg ou ${exemplo.skuCor}-P.jpg`}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Lendo o catálogo da loja…</p>
        )}
        {catalogo?.tamanhoNoMeio && (
          <AvisoAmbar tipo="tamanho">
            <p>{TEXTO_TAMANHO_NO_MEIO}</p>
          </AvisoAmbar>
        )}
        <input
          ref={entradaRef}
          type="file"
          multiple
          accept="image/*,.heic,.heif"
          className="hidden"
          onChange={aoEscolherArquivos}
        />
        <Button variant="outline" disabled={readOnly} onClick={() => entradaRef.current?.click()}>
          <ImagePlus className="mr-2 h-4 w-4" /> Selecionar fotos
        </Button>
      </div>
    );
  }

  return (
    <div data-fase={fase}>
      <Card className="min-h-72 p-5">{conteudo}</Card>

      <PageActionBar>
        <Button variant="ghost" onClick={recomecar}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Recomeçar
        </Button>
        {fase === "previa" && plano && (
          <span className="text-sm text-muted-foreground">
            {`${plano.aGravar.length} vão receber · ${plano.deFora.length} ficam de fora`}
          </span>
        )}
      </PageActionBar>
    </div>
  );
}
