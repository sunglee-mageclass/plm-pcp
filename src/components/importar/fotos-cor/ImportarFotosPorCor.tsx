// Modo Fotos por cor do Importar Dados: o usuário escolhe as fotos (sem planilha), o sistema casa o NOME de cada arquivo
// com o SKU até a cor de um produto da loja, confere no servidor quais cores ainda não têm foto e mostra a prévia do que
// vai receber foto e do que fica de fora. Nada é gravado antes de Confirmar; ao confirmar, cada foto é gravada de forma
// isolada (`gravarFotosPorCor`) e a tela mostra o resultado com o relatório em XLSX.
//
// A aba mora em "Importar Dados" (menu lateral, grupo Sistema, só para administradores; rota `/cadastro/importar`), ao lado de "Planilha". As fotos vêm do botão
// "Selecionar fotos" OU de arrastar e soltar (fotos soltas ou uma pasta) em qualquer ponto da tela, só na fase `vazio`: os dois
// caminhos terminam em `receberArquivos` (mesmo limite, mesma conferência); a leitura de pasta está em `soltar.ts`.
//
// Fases (`Fase`): vazio → conferindo → previa → gravando → concluido, mais `bloqueado` (a loja não pode usar o modo) e `erro`
// (uma leitura do servidor falhou). Enquanto grava, as abas da página ficam desabilitadas, o Recomeçar some do alcance e a
// saída da página pede confirmação (`useUnsavedGuard`). O que a saída interrompe de fato: fechar ou recarregar a aba para a
// gravação e as fotos que faltam ficam sem gravar (as já gravadas ficam); sair para outra tela do sistema NÃO a interrompe
// (o laço de gravação de `gravar.ts` não tem parada e segue por TODAS as fotos restantes).
//
// P-57 ("carregar sem enganar"): leitura que falha NUNCA vira "sem foto" nem "catálogo vazio": vai para `erro`, com
// o botão de tentar de novo, e os arquivos escolhidos ficam. O catálogo é lido de novo a CADA conferência (nunca se confere com um
// catálogo velho). Cada leitura carrega uma geração: trocar de loja, recomeçar ou desmontar invalida o que ainda estava em
// voo, e o resultado atrasado é descartado. A gravação segue a mesma regra para o ESTADO da tela, mas NUNCA é abortada: se
// a tela sai no meio (navegação interna ou troca de loja), o laço de gravação segue por TODAS as fotos restantes, o cache é
// atualizado e o aviso final aparece; só fechar ou recarregar a aba o interrompe.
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
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, CheckCircle2, ImagePlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { useTenantModules } from "@/hooks/useTenantModules";
import { useReadOnly } from "@/components/RequirePermission";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageActionBar } from "@/components/shared/PageActionBar";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { PreviaFotosPorCor } from "@/components/importar/fotos-cor/PreviaFotosPorCor";
import { ResultadoFotosPorCor } from "@/components/importar/fotos-cor/ResultadoFotosPorCor";
import { BUCKET, uploadFile } from "@/components/planejamento/modelo-shared";
import { comprimirImagem } from "@/lib/comprimir-imagem";
import { indexarCatalogo } from "@/lib/import/fotos-cor/casar";
import { carregarCatalogo, montarCatalogo, type Catalogo } from "@/lib/import/fotos-cor/catalogo";
import { carregarEstadoCores } from "@/lib/import/fotos-cor/estado-cores";
import { gravarFotosPorCor, type DepsGravacao } from "@/lib/import/fotos-cor/gravar";
import { LIMITES, modelosCasados, montarPlano } from "@/lib/import/fotos-cor/plano";
import { arquivosDoDrop } from "@/lib/import/fotos-cor/soltar";
import {
  TEXTO_ARRASTE_AQUI,
  TEXTO_BLOQUEIO,
  TEXTO_CONFERINDO_CATALOGO,
  TEXTO_CONFERIR_DE_NOVO,
  TEXTO_CONFIRMAR,
  TEXTO_ERRO_LEITURA,
  TEXTO_INTRO,
  TEXTO_LENDO_CATALOGO,
  TEXTO_LIMITE_LOTE,
  TEXTO_NAO_CONFIRMOU_GRAVACAO,
  TEXTO_RECOMECAR,
  TEXTO_SAIR_GRAVANDO,
  TEXTO_SELECIONAR_FOTOS,
  TEXTO_SOLTE_AQUI,
  TEXTO_TAMANHO_NO_MEIO,
  TEXTO_TENTAR_DE_NOVO,
  mensagemFotoCor,
  textoConferindoCores,
  textoExemplo,
  textoGravandoFotos,
  textoResumoGravacao,
  textoResumoPrevia,
} from "@/lib/import/fotos-cor/textos";
import type {
  ArquivoEntrada,
  PlanoFotos,
  ResultadoFoto,
  VarianteServidor,
} from "@/lib/import/fotos-cor/tipos";

type Fase = "vazio" | "conferindo" | "previa" | "gravando" | "concluido" | "bloqueado" | "erro";

/**
 * Limite de inatividade do arrasto, em ms: com a sobreposição ligada, se nenhum `dragover` com arquivos chegar por este tempo, ela
 * se desliga sozinha. O navegador manda um `dragover` a cada poucas centenas de ms enquanto o arquivo está sobre a janela, então 1 s
 * é folga de sobra; sem este limite a sobreposição podia ficar presa, porque o `dragend` não dispara quando o arrasto nasce no
 * Finder/Explorer e um nó removido com o mouse em cima pode engolir o `dragleave`.
 */
const MS_ARRASTO_SEM_SINAL = 1000;

/** O relógio de inatividade do arrasto (`setTimeout`) guardado num ref: criar e cancelar nunca mexem em estado. */
type RelogioRef = { current: ReturnType<typeof setTimeout> | null };

/** Cancela o relógio pendente (se houver). Vive fora do componente: só toca o ref, então os efeitos não precisam dele como dependência. */
function pararRelogio(ref: RelogioRef): void {
  if (ref.current !== null) {
    clearTimeout(ref.current);
    ref.current = null;
  }
}

/**
 * A fase tem trabalho em andamento? A página desabilita as abas enquanto sim (sair perderia a conferência, a prévia ou a
 * gravação em curso). `concluido` NÃO é ocupada: não há nada em voo (as fotos já estão gravadas e o relatório é opcional).
 * O `switch` é exaustivo de propósito: fase nova no tipo = erro de compilação aqui.
 */
function faseOcupada(f: Fase): boolean {
  switch (f) {
    case "conferindo":
    case "previa":
    case "gravando":
      return true;
    case "vazio":
    case "concluido":
    case "bloqueado":
    case "erro":
      return false;
    default: {
      const _exaustivo: never = f;
      return _exaustivo;
    }
  }
}

/** A loja não pode usar o modo: formato do SKU que não serve (`bloqueio`) ou nenhum produto com SKU até a cor. */
const semUso = (c: Catalogo): boolean => c.bloqueio !== null || c.itens.length === 0;

/** O que o plano precisa de cada arquivo (o `File` fica na tela); o `id` é o mesmo do `Map` de arquivos. */
const entradasDe = (arquivos: Map<string, File>): ArquivoEntrada[] =>
  Array.from(arquivos, ([id, f]) => ({ id, nome: f.name, bytes: f.size, mime: f.type }));

/** Quem comprime, sobe e remove as fotos de verdade (os testes de `gravarFotosPorCor` injetam as falsas). */
const DEPS_GRAVACAO: DepsGravacao = {
  comprimir: comprimirImagem,
  subir: uploadFile,
  remover: (path) =>
    supabase.storage
      .from(BUCKET)
      .remove([path])
      .then(() => undefined),
};

/**
 * Telas que mostram a foto da cor: depois de gravar, o cache delas é invalidado (se alguma foto foi gravada ou ficou sem
 * confirmação do servidor).
 */
const CHAVES_A_INVALIDAR = [
  ["modelo-variante-fotos"],
  ["shooting-cores"],
  ["armario-variantes-disponiveis"],
  ["armario-itens"],
] as const;

/** O que a tela guarda ao fim da gravação: o plano que foi confirmado e o resultado de cada foto. */
type Desfecho = { plano: PlanoFotos; resultados: ResultadoFoto[] };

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

/** Envolve o resultado já pronto com o fuso da loja — só monta na fase `concluido` (não dispara query de fuso nas demais fases). */
function ResultadoFotosComFuso({ plano, resultados }: { plano: PlanoFotos; resultados: ResultadoFoto[] }): JSX.Element {
  const fuso = useStoreTimezone();
  return <ResultadoFotosPorCor plano={plano} resultados={resultados} fuso={fuso} />;
}

export function ImportarFotosPorCor({
  onOcupado,
}: {
  /** Avisa a página que há trabalho em andamento (as abas ficam desabilitadas). Deve ser estável (ex.: um `setState`). */
  onOcupado: (ocupado: boolean) => void;
}): JSX.Element {
  const readOnly = useReadOnly();
  const qc = useQueryClient();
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
  /** O plano confirmado e o resultado de cada foto (fase `concluido`). */
  const [desfecho, setDesfecho] = useState<Desfecho | null>(null);

  // Guarda de saída: SEMPRE chamado no topo (regra dos hooks). Enquanto grava, sair da página pede confirmação.
  const guarda = useUnsavedGuard({ dirty: fase === "gravando", blockNav: true });

  const geracao = useRef(0);
  const entradaRef = useRef<HTMLInputElement>(null);
  /** Já há uma gravação em andamento? Um ref (não um estado): dois cliques antes do próximo render não gravam duas vezes. */
  const gravandoRef = useRef(false);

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
    setDesfecho(null);
    if (entradaRef.current) entradaRef.current.value = "";
  }, [invalidar]);

  /** Lê o catálogo da loja ao entrar no modo, para mostrar o bloqueio e o exemplo antes de escolher as fotos. */
  const abrirModo = useCallback(async () => {
    const minha = ++geracao.current;
    setCatalogo(null); // a tela avisa que lê o catálogo até ele chegar (a escolha das fotos já está liberada)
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

  // As abas da página ficam desabilitadas enquanto a fase estiver ocupada (`faseOcupada`). Ao desmontar, libera.
  useEffect(() => {
    onOcupado(faseOcupada(fase));
  }, [fase, onOcupado]);
  useEffect(() => () => onOcupado(false), [onOcupado]);

  const entradas = useMemo(() => entradasDe(arquivos), [arquivos]);
  const indice = useMemo(
    () => (catalogo ? indexarCatalogo(catalogo.itens, catalogo.tamanhosSku) : null),
    [catalogo],
  );
  // O plano existe quando há catálogo e o estado das cores da conferência (`estado` é zerado ao começar outra conferência).
  const plano = useMemo(
    () =>
      indice && estado ? montarPlano(entradas, indice, estado, { escolhido, desmarcados }) : null,
    [indice, estado, entradas, escolhido, desmarcados],
  );

  /**
   * Recebe um lote de arquivos: o do seletor de arquivos e o do arrastar e soltar passam por aqui (mesma regra, mesmo limite).
   * Mais de `LIMITES.maxArquivos` = aviso e nada é aceito; senão o lote vira o estado da tela e é conferido.
   */
  const receberArquivos = (escolhidos: File[]) => {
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

  const aoEscolherArquivos = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const escolhidos = Array.from(input.files ?? []); // antes de limpar o campo (a lista é a mesma do campo)
    input.value = ""; // permite escolher os mesmos arquivos de novo depois de Recomeçar
    receberArquivos(escolhidos);
  };

  // O que os listeners do arrastar e soltar (registrados UMA vez no `window`) precisam saber a cada evento: a fase, o somente
  // leitura e o `receberArquivos` MAIS RECENTES (ele carrega a loja e os módulos de agora). É atualizado DEPOIS de cada render
  // (efeito passivo): entre o render e o efeito há uma janela, mas ela é desprezível para eventos de arrasto.
  const ultimo = useRef({ fase, readOnly, receberArquivos });
  useEffect(() => {
    ultimo.current = { fase, readOnly, receberArquivos };
  });
  /** Quantos `dragenter` sem o `dragleave` correspondente (filhos da página também disparam): a sobreposição só some em zero. */
  const entradasDoArrasto = useRef(0);
  /** Relógio de inatividade do arrasto (ver `MS_ARRASTO_SEM_SINAL`): só existe com a sobreposição ligada. */
  const relogioDoArrasto = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Número do último arrasto solto: com 2 arrastos seguidos (pasta lenta), só o último vale. */
  const ultimoDrop = useRef(0);
  /** Há um arquivo sendo arrastado sobre a janela (e a tela aceitaria o drop)? Só liga a sobreposição. */
  const [arrastando, setArrastando] = useState(false);

  // Arrastar e soltar as fotos (ou uma pasta) em QUALQUER ponto da tela. A aba mora em Importar Dados (menu lateral, grupo
  // Sistema, só para administradores; rota `/cadastro/importar`). Só a fase `vazio` (e sem somente leitura) recebe; nas outras o drop é ignorado, mas cancelado, para
  // o navegador não abrir a foto na aba. Arrasto que não é de arquivos (texto, link da página) não é tocado nem cancelado.
  useEffect(() => {
    const temArquivos = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const aceita = () => ultimo.current.fase === "vazio" && !ultimo.current.readOnly;
    const zerar = () => {
      pararRelogio(relogioDoArrasto);
      entradasDoArrasto.current = 0;
      setArrastando(false);
    };
    // (Re)arma o limite de inatividade; quando dispara, zera a contagem e esconde a sobreposição. Só mexe no ref.
    const armarRelogio = () => {
      pararRelogio(relogioDoArrasto);
      relogioDoArrasto.current = setTimeout(zerar, MS_ARRASTO_SEM_SINAL);
    };

    const aoEntrar = (e: DragEvent) => {
      if (!temArquivos(e)) return;
      e.preventDefault();
      if (!aceita()) return;
      entradasDoArrasto.current += 1;
      setArrastando(true);
      armarRelogio();
    };
    // Sem o `preventDefault` do `dragover` o navegador não deixa soltar (e o `drop` nunca dispara); nas fases que não recebem ele
    // também segura a foto de abrir na aba. Com a sobreposição ligada, cada `dragover` com arquivos rearma o limite de inatividade
    // (só o ref do relógio: nenhum `setState` aqui, o `dragover` dispara muitas vezes por segundo).
    const aoPassar = (e: DragEvent) => {
      if (!temArquivos(e)) return;
      e.preventDefault();
      if (entradasDoArrasto.current > 0) armarRelogio();
    };
    const aoSair = (e: DragEvent) => {
      if (!temArquivos(e)) return;
      entradasDoArrasto.current = Math.max(0, entradasDoArrasto.current - 1);
      if (entradasDoArrasto.current === 0) zerar();
    };
    const aoSoltar = (e: DragEvent) => {
      if (!temArquivos(e)) return;
      e.preventDefault();
      zerar();
      const dados = e.dataTransfer;
      if (!dados || !aceita()) return;
      const meuDrop = ++ultimoDrop.current;
      const minhaGeracao = geracao.current; // NÃO incrementa: uma leitura do catálogo em voo continua valendo
      // A captura da lista do arrasto é síncrona (dentro de `arquivosDoDrop`); a leitura de pasta é que demora.
      void arquivosDoDrop(dados).then(({ arquivos: soltos, excedeu }) => {
        // A fase mudou (ou a tela saiu, ou a loja trocou, ou veio outro arrasto) enquanto a pasta era lida: descarta.
        if (meuDrop !== ultimoDrop.current || minhaGeracao !== geracao.current || !aceita()) return;
        if (excedeu) toast.error(TEXTO_LIMITE_LOTE);
        else ultimo.current.receberArquivos(soltos);
      });
    };

    window.addEventListener("dragenter", aoEntrar);
    window.addEventListener("dragover", aoPassar);
    window.addEventListener("dragleave", aoSair);
    window.addEventListener("drop", aoSoltar);
    window.addEventListener("dragend", zerar);
    return () => {
      window.removeEventListener("dragenter", aoEntrar);
      window.removeEventListener("dragover", aoPassar);
      window.removeEventListener("dragleave", aoSair);
      window.removeEventListener("drop", aoSoltar);
      window.removeEventListener("dragend", zerar);
      pararRelogio(relogioDoArrasto);
      entradasDoArrasto.current = 0;
    };
  }, []);

  // Mudou a fase (ou o somente leitura): a sobreposição some, o relógio de inatividade para e a contagem do arrasto recomeça do zero.
  useEffect(() => {
    pararRelogio(relogioDoArrasto);
    entradasDoArrasto.current = 0;
    setArrastando(false);
  }, [fase, readOnly]);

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
    if (gravandoRef.current) return; // gravando não se recomeça (o botão também fica desabilitado)
    reiniciar();
    void abrirModo();
  };

  /**
   * Grava as fotos da prévia. O plano é FOTOGRAFADO aqui: o toast, o resultado e o relatório usam o plano que foi
   * confirmado, mesmo que a tela mude depois. A gravação nunca é abortada: o `geracao` só decide se o ESTADO da tela
   * ainda é desta gravação (loja trocada ou tela fechada no meio = o resultado não é mais mostrado), mas o laço de
   * gravação segue por TODAS as fotos restantes, o cache é atualizado e o aviso final aparece de qualquer jeito. Só
   * fechar ou recarregar a aba interrompe a gravação.
   */
  const confirmar = async () => {
    if (
      gravandoRef.current ||
      readOnly ||
      fase !== "previa" ||
      !plano ||
      plano.aGravar.length === 0
    )
      return;
    gravandoRef.current = true;
    const congelado = plano;
    const minha = ++geracao.current;
    // Todo arquivo do plano está no lote (o plano sai dele); `gravarFotosPorCor` trata a ausência como erro da foto.
    const linhas = congelado.aGravar.map((l) => ({
      ...l,
      arquivo: arquivos.get(l.arquivoId) as File,
    }));
    setFase("gravando");
    setProgresso({ feito: 0, total: linhas.length });

    let resultados: ResultadoFoto[];
    try {
      resultados = await gravarFotosPorCor(supabase, linhas, DEPS_GRAVACAO, {
        onProgresso: (feito, total) => {
          if (minha === geracao.current) setProgresso({ feito, total });
        },
      });
    } catch (e) {
      // `gravarFotosPorCor` nunca rejeita; se algo impensado lançar, cada foto aparece como erro com o motivo.
      const mensagem = mensagemFotoCor(e);
      resultados = congelado.aGravar.map((l) => ({
        arquivoId: l.arquivoId,
        nome: l.nome,
        item: l.item,
        status: "erro" as const,
        mensagem,
      }));
    }
    gravandoRef.current = false;

    const gravadas = resultados.filter((r) => r.status === "gravada").length;
    const jaTinham = resultados.filter((r) => r.status === "ja_tinha").length;
    const erros = resultados.filter((r) => r.status === "erro").length;
    // Atualiza o cache se alguma foto foi gravada OU se alguma ficou sem confirmação (falha ambígua da RPC ou resposta
    // inesperada: o servidor pode ter gravado, e quem confere a cor tem de ver a foto de verdade). Recusa definitiva e
    // "já tinha foto" não gravaram nada.
    const semConfirmacao = resultados.some(
      (r) => r.status === "erro" && r.mensagem === TEXTO_NAO_CONFIRMOU_GRAVACAO,
    );
    if (gravadas > 0 || semConfirmacao) {
      for (const queryKey of CHAVES_A_INVALIDAR) void qc.invalidateQueries({ queryKey });
    }
    const resumo = textoResumoGravacao({
      gravadas,
      jaTinham,
      erros,
      fora: congelado.deFora.length,
    });
    if (erros > 0) toast.warning(resumo);
    else toast.success(resumo);

    if (minha !== geracao.current) return; // outra loja, outra tela: o resultado não é mais desta tela
    setDesfecho({ plano: congelado, resultados });
    setProgresso(null);
    setFase("concluido");
  };

  // O exemplo é montado com o SKU do 1º item do catálogo.
  const exemplo = catalogo ? catalogo.itens[0] : null;

  /** O que a fase mostra dentro do cartão. Exaustivo: fase nova no tipo = erro de compilação aqui. */
  const conteudoDaFase = (f: Fase): ReactNode => {
    switch (f) {
      case "bloqueado": {
        // Sem bloqueio mas sem nenhuma cor com SKU: o texto próprio de catálogo vazio.
        const chave = catalogo?.bloqueio ?? "catalogo_vazio";
        return (
          <AvisoAmbar tipo="bloqueio">
            <p>{TEXTO_BLOQUEIO[chave]}</p>
            <Button size="sm" variant="outline" onClick={tentarDeNovo}>
              {TEXTO_CONFERIR_DE_NOVO}
            </Button>
          </AvisoAmbar>
        );
      }
      case "erro":
        return (
          <AvisoAmbar alerta tipo="erro">
            <p>{TEXTO_ERRO_LEITURA}</p>
            <Button size="sm" variant="outline" onClick={tentarDeNovo}>
              {TEXTO_TENTAR_DE_NOVO}
            </Button>
          </AvisoAmbar>
        );
      case "conferindo":
        return (
          <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {progresso && progresso.total > 0
              ? textoConferindoCores(progresso.feito, progresso.total)
              : TEXTO_CONFERINDO_CATALOGO}
          </div>
        );
      case "gravando":
        return (
          <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {textoGravandoFotos(progresso?.feito ?? 0, progresso?.total ?? 0)}
          </div>
        );
      case "concluido":
        return desfecho ? (
          <ResultadoFotosComFuso plano={desfecho.plano} resultados={desfecho.resultados} />
        ) : null;
      case "previa":
        if (!plano || !catalogo) return null;
        return (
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
      case "vazio":
        return (
          <div className="space-y-4">
            <p className="text-sm">{TEXTO_INTRO}</p>
            <p className="text-sm text-muted-foreground">
              {exemplo ? textoExemplo(exemplo.skuCor) : TEXTO_LENDO_CATALOGO}
            </p>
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
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={readOnly}
                onClick={() => entradaRef.current?.click()}
              >
                <ImagePlus className="mr-2 h-4 w-4" /> {TEXTO_SELECIONAR_FOTOS}
              </Button>
              {!readOnly && (
                <span className="text-sm text-muted-foreground">{TEXTO_ARRASTE_AQUI}</span>
              )}
            </div>
          </div>
        );
      default: {
        const _exaustivo: never = f;
        return _exaustivo;
      }
    }
  };

  return (
    <div data-fase={fase}>
      <Card className="min-h-72 p-5">{conteudoDaFase(fase)}</Card>

      {/* Sobreposição do arrastar e soltar: só enquanto um arquivo está sobre a janela e a tela aceitaria o drop. Sem eventos de
          ponteiro (não atrapalha o arrasto); só classes e tokens do sistema. */}
      {arrastando && fase === "vazio" && !readOnly && (
        <div
          data-solte-aqui=""
          className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-background/80 text-lg font-semibold text-foreground"
        >
          {TEXTO_SOLTE_AQUI}
        </div>
      )}

      <PageActionBar>
        <Button variant="ghost" onClick={recomecar} disabled={fase === "gravando"}>
          <ArrowLeft className="mr-2 h-4 w-4" /> {TEXTO_RECOMECAR}
        </Button>
        {fase === "previa" && plano && (
          <>
            <span className="text-sm text-muted-foreground">
              {textoResumoPrevia(plano.aGravar.length, plano.deFora.length)}
            </span>
            <Button
              className="ml-auto"
              onClick={() => void confirmar()}
              disabled={readOnly || plano.aGravar.length === 0}
            >
              <CheckCircle2 className="mr-2 h-4 w-4" /> {TEXTO_CONFIRMAR}
            </Button>
          </>
        )}
      </PageActionBar>

      <UnsavedChangesGuard confirm={guarda.confirm} message={TEXTO_SAIR_GRAVANDO} />
    </div>
  );
}
