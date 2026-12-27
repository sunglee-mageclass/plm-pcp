// E2 (grade do Produto Acabado/Importado <-> card em mão dupla) — os avisos da grade do PRODUTO comprado, iguais nos 2 cards (Acabado e Importado):
//   • grade nas mãos da OC → "Ajuste pela OC nº X."; grade recebida → "Este produto já foi recebido: a grade planejada não muda mais." + o bloco "Planejada × Real";
//   • o Lacrado vem ANTES (precedência do plano: Lacrado > grade real > OC): com o produto fechado quem chama já mostra a faixa do lacre, e aqui só o resto aparece;
//   • custo fechado com a OC diferente do produto → `TEXTO_OC_DIFERE_CUSTO_FECHADO` (a mudança da OC não chegou ao produto nem ao card).
// Só leitura: nada aqui grava. Faixa = as mesmas classes da faixa do lacre (`aviso-grade-lacrada`).
import { Lock } from "lucide-react";
import { TEXTO_OC_DIFERE_CUSTO_FECHADO, type DonoGrade } from "@/lib/grade-comprado";
import { TEXTO_CUSTO_FECHADO_NAO_CARREGOU, TEXTO_PLANEJADA_X_REAL, textoGradeTravada, type LinhaPlanejadaXReal } from "@/lib/grade-comprado-produto";

const FAIXA = "flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-500/40";

export type PlanejadaXReal = { linhas: Array<LinhaPlanejadaXReal & { rotulo: string }>; planejada: number; real: number };

export function GradeCompradoAvisos({ dono, lacrado, ocDifereCustoFechado, custoFechadoNaoCarregou, planejadaXReal }: {
  dono: DonoGrade;
  /** Produto fechado (Lacrado): a faixa dele já está na tela, então o aviso da OC/recebimento não repete. */
  lacrado: boolean;
  /** A OC está diferente do produto E o custo do card está fechado (E-d3). */
  ocDifereCustoFechado: boolean;
  /** A OC está diferente do produto mas não foi possível ler se o custo está fechado: avisa em vez de calar. */
  custoFechadoNaoCarregou: boolean;
  /** Só no estado `real` (grade recebida); `null` nos outros. */
  planejadaXReal: PlanejadaXReal | null;
}) {
  const texto = lacrado ? null : textoGradeTravada(dono);
  return (
    <>
      {texto && (
        <div data-testid={dono.estado === "real" ? "aviso-grade-real" : "aviso-grade-pela-oc"} className={FAIXA}>
          <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
          <span>{texto}</span>
        </div>
      )}
      {dono.estado === "real" && planejadaXReal && (
        <div data-testid="planejada-x-real" className="max-w-sm space-y-1 rounded-md border p-2 text-xs">
          <p className="font-medium">{TEXTO_PLANEJADA_X_REAL}</p>
          {planejadaXReal.linhas.map((l) => (
            <div key={l.ordem} className="flex items-center justify-between gap-2">
              <span className="truncate">{l.rotulo}</span>
              <span className="tabular-nums">{l.planejada} × {l.real}</span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 border-t pt-1 font-medium">
            <span>Total</span>
            <span className="tabular-nums">{planejadaXReal.planejada} × {planejadaXReal.real}</span>
          </div>
        </div>
      )}
      {ocDifereCustoFechado && (
        <div data-testid="aviso-oc-difere-custo-fechado" className={FAIXA}>
          <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
          <span>{TEXTO_OC_DIFERE_CUSTO_FECHADO}</span>
        </div>
      )}
      {custoFechadoNaoCarregou && (
        <div data-testid="aviso-custo-fechado-nao-carregou" className={FAIXA}>
          <span>{TEXTO_CUSTO_FECHADO_NAO_CARREGOU}</span>
        </div>
      )}
    </>
  );
}
