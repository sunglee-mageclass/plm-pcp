// Aviso Global — o que o usuário vê em TODAS as telas autenticadas (montado 1× no layout _authenticated, logo abaixo
// do header). Spec docs/superpowers/specs/2026-09-24-aviso-global-design.md §5.
//  • Informativo: faixa discreta (tom info) que o usuário pode fechar (fica fechada para ele, neste navegador).
//  • Manutenção: faixa VERMELHA fixa, sem fechar, com "Manutenção em mm:ss" → "Sistema em manutenção" depois do
//    início; e um CARTÃO flutuante no canto com a mensagem e "Entendi" — que só fecha o cartão (a faixa continua).
// ⚠️ O cartão NÃO pode interromper o trabalho (pedido do dono, 24/set):
//  – nada de Dialog/AlertDialog/Sheet (não é modal; o teste tests/unit/aviso-global-componente.test.ts trava isso);
//  – não rouba foco: sem autoFocus e com onMouseDown preventDefault na RAIZ do cartão (clicar no texto ou no
//    "Entendi" não tira o foco do campo que a pessoa digita — R3 do G-plano);
//  – não fecha o Sheet/Dialog aberto: o Radix fecha um modal em qualquer `pointerdown` que chegue ao `document` vindo
//    de fora dele — o cartão PARA a propagação do pointerdown nele mesmo (listener nativo), então o modal nem fica
//    sabendo; e o modal põe `pointer-events: none` no <body> → o cartão volta a receber clique com pointer-events-auto.
//  – vai por PORTAL no body (a sidebar cria containing block para `fixed` — ver MobileActionBar) e fica ACIMA do
//    escurecido do Sheet/Dialog (z-50) com z-[60]; `bottom-20` em TODOS os tamanhos (acima da PageActionBar e do
//    rodapé do Sheet — R4); desktop no canto ESQUERDO (o Sheet abre à direita e os toasts ficam no topo).
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Info, Wrench, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useAgora, useAvisosGlobais, useDispensaAvisos } from "@/hooks/useAvisosGlobais";
import { avisosVisiveis, formatarDataHora, textoFaixaManutencao, type AvisoGlobal } from "@/lib/aviso-global";
import { cn } from "@/lib/utils";

export function AvisosGlobais() {
  const { user } = useAuth();
  const { avisos, tenantId } = useAvisosGlobais();
  // O relógio liga por quem vai APARECER na tela (visível = ativo + da loja), não por "existe algum aviso no cache"
  // (avisos.length inclui, por ex., um aviso de outra loja que o super admin não está vendo). Date.now() aqui só
  // decide o parâmetro `ligado` do hook — o tique em si (state `agora`) vem de useAgora, sem duplicar o timer.
  const { dispensado, dispensar } = useDispensaAvisos(user?.id);
  const ligado = avisosVisiveis(avisos, tenantId, Date.now()).length > 0;
  const agora = useAgora(ligado);
  const visiveis = avisosVisiveis(avisos, tenantId, agora);
  const faixas = visiveis.filter((a) => a.nivel === "manutencao" || !dispensado("fechado", a.id));
  const cartao = visiveis.find((a) => a.nivel === "manutencao" && !dispensado("entendi", a.id)) ?? null;
  if (faixas.length === 0 && !cartao) return null;
  return (
    <>
      {faixas.length > 0 && (
        <div className="sticky top-14 z-30" data-testid="avisos-globais">
          {faixas.map((a) => (
            <FaixaAviso key={a.id} aviso={a} agora={agora} onFechar={() => dispensar("fechado", a.id)} />
          ))}
        </div>
      )}
      {cartao && typeof document !== "undefined" &&
        createPortal(
          <CartaoManutencao aviso={cartao} agora={agora} onEntendi={() => dispensar("entendi", cartao.id)} />,
          document.body,
        )}
    </>
  );
}

function FaixaAviso({ aviso, agora, onFechar }: { aviso: AvisoGlobal; agora: number; onFechar: () => void }) {
  const manutencao = aviso.nivel === "manutencao";
  return (
    <div
      role={manutencao ? "alert" : "status"}
      data-testid={manutencao ? "aviso-faixa-manutencao" : "aviso-faixa-informativo"}
      className={cn(
        "flex min-w-0 items-start gap-2 border-b px-4 py-2 text-xs sm:text-sm",
        manutencao
          ? "border-destructive bg-destructive text-destructive-foreground"
          : "border-[var(--tone-info-bg)] bg-[var(--tone-info-bg)] text-[var(--tone-info-fg)]",
      )}
    >
      {manutencao ? (
        <Wrench className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <div className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-2">
        {manutencao && (
          <>
            {/* A contagem muda todo segundo: fora do leitor de tela (senão ele "fala" a cada segundo). */}
            <span className="shrink-0 font-semibold tabular-nums" aria-hidden="true" data-testid="aviso-contagem">
              {textoFaixaManutencao(aviso, agora)}
            </span>
            <span className="sr-only">Manutenção programada para {formatarDataHora(aviso.inicio_em)}.</span>
          </>
        )}
        <span className="line-clamp-2 min-w-0 break-words" title={aviso.mensagem}>
          {aviso.mensagem}
        </span>
      </div>
      {!manutencao && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onFechar}
          aria-label="Fechar aviso"
          data-testid="aviso-fechar"
          className="-my-1 h-8 w-8 shrink-0 hover:bg-transparent hover:opacity-70 max-md:h-11 max-md:w-11"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

function CartaoManutencao({ aviso, agora, onEntendi }: { aviso: AvisoGlobal; agora: number; onEntendi: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Isola o cartão do "clique fora" do Radix: o pointerdown para AQUI e não chega ao document (onde o Sheet/Dialog
  // aberto escuta para se fechar). Listener NATIVO (não o do React) para não depender de onde o React escuta.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const parar = (e: Event) => e.stopPropagation();
    el.addEventListener("pointerdown", parar);
    return () => el.removeEventListener("pointerdown", parar);
  }, []);
  return (
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      data-testid="aviso-cartao"
      onMouseDown={(e) => e.preventDefault()}
      className="pointer-events-auto fixed inset-x-4 bottom-20 z-[60] rounded-xl border bg-card p-4 text-card-foreground shadow-[var(--elevation-3)] sm:inset-x-auto sm:left-4 sm:w-[22rem]"
    >
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[var(--tone-danger-bg)] text-[var(--tone-danger-fg)]">
          <Wrench className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-display text-sm font-semibold">Manutenção programada</p>
          <p className="text-xs font-semibold tabular-nums text-[var(--tone-danger-fg)]" aria-hidden="true">
            {textoFaixaManutencao(aviso, agora)}
          </p>
          <p className="max-h-[40vh] overflow-y-auto whitespace-pre-line break-words text-sm">{aviso.mensagem}</p>
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        {/* O onMouseDown da RAIZ já impede que este clique tire o foco do campo que a pessoa está digitando. */}
        <Button type="button" size="sm" data-testid="aviso-entendi" onClick={onEntendi}>
          Entendi
        </Button>
      </div>
    </div>
  );
}
