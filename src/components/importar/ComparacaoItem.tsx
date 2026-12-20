// Importar — Fase B, Task 4: comparação ANTES → DEPOIS de um item que casa, mostrada ao expandir a linha da análise.
// `ComparacaoItem` só RENDERIZA um `DiffCampo[]` (vindo de `compararComAlvo`); `alvoDaComparacao`/`diffDaEntidade` decidem SE a linha
// tem comparação (decisão `complementar` + descritor que compara + alvo com `atual`). Item novo/parecido/pular/pendente = sem diff.
import { compararComAlvo, compararShootingDaEntidade, semAlteracao } from "@/lib/import/comparar";
import type { DiffCampo, EntidadeAgregada, EntityImportDescriptor, ItemCitado } from "@/lib/import/types";

/** Texto exibido p/ valor vazio (nunca "null"). */
export const VAZIO = "—";
export const TEXTO_SEM_ALTERACAO = "Nenhuma alteração";
export const TITULO_NAO_ALTERAVEL = "Não alterável pelo Importar";

/** O item do cadastro que a decisão aponta (`complementar` → `alvoId`), SÓ se o `analisarBanco` já trouxe o `atual` dele. */
export function alvoDaComparacao(ent: EntidadeAgregada): ItemCitado | undefined {
  const d = ent.decisao;
  if (d?.tipo !== "complementar") return undefined;
  const alvo = ent.itensCitados?.find((i) => i.id === d.alvoId);
  return alvo?.atual ? alvo : undefined;
}

/** Diff da entidade contra o alvo da decisão; `null` = a linha não tem comparação (sem alvo, sem `atual` ou o tipo não compara). */
export function diffDaEntidade(ent: EntidadeAgregada, desc: Pick<EntityImportDescriptor, "comparar">): DiffCampo[] | null {
  if (!desc.comparar) return null;
  const alvo = alvoDaComparacao(ent);
  // Fase C: o shooting por cor (2º canal, `shooting_definir`) entra no MESMO diff — alterável onde há CQ, "não alterável (motivo)" onde não há.
  return alvo ? [...compararComAlvo(ent, alvo, desc), ...compararShootingDaEntidade(ent, alvo)] : null;
}

/** Resumo curto do diff p/ o botão de expandir ("2 alterações" / "sem mudança"). */
export function resumoDoDiff(diff: readonly DiffCampo[]): string {
  const n = diff.filter((d) => d.alteravel).length;
  return n === 0 ? "sem mudança" : n === 1 ? "1 alteração" : `${n} alterações`;
}

const vazioOu = (v: string | null | undefined): string => (v == null || v.trim() === "" ? VAZIO : v);

export function ComparacaoItem({ diff, id }: { diff: readonly DiffCampo[]; id?: string }) {
  const alteraveis = diff.filter((d) => d.alteravel);
  const fixos = diff.filter((d) => !d.alteravel);
  return (
    <div id={id} className="flex max-w-[720px] flex-col gap-2 whitespace-normal text-[12px]" data-comparacao>
      {semAlteracao(diff) ? (
        <p className="font-medium text-muted-foreground" data-sem-alteracao>{TEXTO_SEM_ALTERACAO}</p>
      ) : (
        <ul className="flex flex-col gap-1" data-alteraveis>
          {alteraveis.map((d) => (
            <li key={d.campo} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5" data-campo={d.campo}>
              <span className="font-medium">{d.rotulo}:</span>
              <span className="break-words text-muted-foreground" data-de>{vazioOu(d.de)}</span>
              <span aria-hidden="true">→</span>
              <span className="break-words font-semibold" data-para>{vazioOu(d.para)}</span>
            </li>
          ))}
        </ul>
      )}
      {fixos.length > 0 && (
        <div className="flex flex-col gap-0.5 border-t pt-1.5 text-muted-foreground" data-nao-alteraveis>
          <p className="text-[11px] font-medium uppercase tracking-wide">{TITULO_NAO_ALTERAVEL}</p>
          <ul className="flex flex-col gap-0.5">
            {fixos.map((d) => (
              <li key={d.campo} className="break-words" data-campo-fixo={d.campo}>
                <span>{d.rotulo}:</span> <span>{vazioOu(d.para)}</span>
                {d.motivo && <span data-motivo> ({d.motivo})</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
