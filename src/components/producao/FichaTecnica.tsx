import { useTenantLogo } from "@/hooks/useTenantLogo";
import { FichaHeader } from "@/components/producao/FichaHeader";
import { ModeloPhotoPrint } from "@/components/producao/cad/shared";
import { MaterialTable, Etiquetas, Assinatura } from "@/components/producao/cad/CadFichaCorte";
import { cell, cellH } from "@/components/producao/cad/types";
import { fmtNum, fmtOuVazio } from "@/lib/format";
import { somaGravada } from "@/lib/grade-proporcao";
import { linhaImpressaoInsumoVinculado } from "@/lib/insumo-tamanho";
import { tamanhosComPecas } from "@/lib/ficha-comprado";
import { enviarInsumoPorTamanhoFicha, planejadaInsumo } from "@/lib/loss-qtd";
import { useFichaData } from "@/components/producao/cad/useFichaData";
import { PrintArea } from "@/components/shared/PrintArea";
import { fotoPrincipal, fotosDoModelo } from "@/lib/foto-principal";

const fmt = (n: any) => fmtNum(n);
const fmtTam = (t: string | null) => {
  if (!t) return "Geral";
  const [num, sig] = t.split("|");
  return sig ? `${sig} · ${num}` : t;
};

/** Ficha Técnica (documento de impressão). Carrega os dados salvos do CAD do modelo. */
export function FichaTecnica({ modeloId }: { modeloId: string }) {
  const d = useFichaData(modeloId);
  const logo = useTenantLogo();
  const m: any = d.modelo;
  // Fotos (hierarquia do dono, 16/dez — `src/lib/foto-principal.ts`): o modelo com fotos imprime TODAS (como sempre, lado a lado); sem nenhuma, imprime UMA — a 1ª que existir de
  // croqui > desenho técnico > referência (PDF = imagem-irmã, dentro do `ModeloPhotoPrint`); sem nada, "sem foto". `printWithImages` espera as imagens como antes.
  const fotos = fotosDoModelo(m);
  const capa = fotos.length ? null : fotoPrincipal(m ?? {});
  const tecidoBlocks = d.tecidos.filter((t) => t.tipo === "tecido");
  const forroBlocks = d.tecidos.filter((t) => t.tipo === "forro");
  const entretelaBlocks = d.tecidos.filter((t) => t.tipo === "entretela");
  const gradeSumT = (t: string) => d.grades.reduce((s, g) => s + (Number((g.grades as any)?.[t]) || 0), 0);
  // Os tamanhos que a ficha explode (uma linha por tamanho no insumo): a mesma conta de sempre, agora numa função só (`tamanhosComPecas`).
  const gradeTams = tamanhosComPecas(d.grades);

  return (
    <PrintArea>
      <FichaHeader title="FICHA TÉCNICA" modelo={m} logo={logo} />

      {/* Fotos do modelo (todas, lado a lado, respeitando a proporção; sem foto do modelo, a 1ª pela hierarquia) + etiqueta(s) */}
      <div className="print-section" style={{ display: "flex", gap: 16, marginBottom: 10, alignItems: "flex-start" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flexShrink: 0, maxWidth: "62%" }}>
          {fotos.length
            ? fotos.map((p, i) => <ModeloPhotoPrint key={i} path={p} />)
            : capa
              ? <ModeloPhotoPrint path={capa} />
              : <span style={{ fontSize: 11, color: "#999" }}>sem foto</span>}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Etiquetas blocks={d.tecidos} />
        </div>
      </div>

      {/* Grade por variante */}
      <div className="print-section" style={{ marginTop: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Grade</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, marginTop: 4 }}>
          <thead>
            <tr style={{ background: "#eee" }}>
              <th style={cellH}>Variante</th>
              {d.tamanhosAll.map((t) => <th key={t} style={cellH}>{fmtTam(t)}</th>)}
              <th style={cellH}>Total</th>
            </tr>
          </thead>
          <tbody>
            {d.grades.map((g) => (
              <tr key={g.variante_numero}>
                <td style={cell}>{d.labelByNumero[g.variante_numero] ?? `Variante ${g.variante_numero}`}</td>
                {d.tamanhosAll.map((t) => <td key={t} style={cell}>{(g.grades as any)[t] ?? 0}</td>)}
                {/* E1 (delta da sobra, §13.4): o total da cor na ficha é a SOMA DOS TAMANHOS (a grade que se corta), não o total digitado do card. */}
                <td style={cell}>{somaGravada(g.grades)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Consumo e metragem de tecido */}
      <div className="print-section" style={{ marginTop: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Tecido</h3>
        <MaterialTable blocks={tecidoBlocks} colMaterial="Tecido" ocLinksByKey={d.ocLinksByKey} tecido1LabelById={d.tecido1LabelById} mostrarCategorias semCorte={d.semCad} />
        {forroBlocks.length > 0 && (
          <>
            <h3 style={{ fontSize: 14, fontWeight: 600, margin: "10px 0 0" }}>Forro</h3>
            <MaterialTable blocks={forroBlocks} colMaterial="Forro" ocLinksByKey={d.ocLinksByKey} tecido1LabelById={d.tecido1LabelById} mostrarCategorias semCorte={d.semCad} />
          </>
        )}
        {entretelaBlocks.length > 0 && (
          <>
            <h3 style={{ fontSize: 14, fontWeight: 600, margin: "10px 0 0" }}>Entretela</h3>
            <MaterialTable blocks={entretelaBlocks} colMaterial="Entretela" ocLinksByKey={d.ocLinksByKey} tecido1LabelById={d.tecido1LabelById} mostrarCategorias semCorte={d.semCad} />
          </>
        )}
      </div>

      {/* Explosão de aviamentos */}
      <div className="print-section" style={{ marginTop: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Explosão de Aviamentos</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, marginTop: 4 }}>
          <thead>
            <tr style={{ background: "#eee" }}>
              <th style={cellH}>Aviamento</th>
              <th style={cellH}>Consumo</th>
              <th style={cellH}>Quantidade Planejada</th>
              <th style={cellH}>Quantidade a Enviar</th>
            </tr>
          </thead>
          <tbody>
            {d.aviamentos.length === 0 ? (
              <tr><td style={cell} colSpan={4}></td></tr>
            ) : d.aviamentos.map((a, i) => (
              <tr key={i}>
                <td style={cell}>{a.aviamento_nome ?? ""}</td>
                <td style={cell}>{fmt(a.consumo)}</td>
                <td style={cell}>{fmt(a.quantidade_enviar)}</td>
                {/* "a enviar" sem conferência (null) sai em BRANCO, para preencher à mão; 0 conferido sai "0,00" */}
                <td style={cell}>{fmtOuVazio(a.quantidade_separar)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Explosão de Insumos */}
      {d.etiquetas.length > 0 && (
        <div className="print-section" style={{ marginTop: 10 }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>Insumos</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, marginTop: 4 }}>
            <thead>
              <tr style={{ background: "#eee" }}>
                <th style={cellH}>Insumo</th>
                <th style={cellH}>Cor</th>
                <th style={cellH}>Tamanho</th>
                <th style={cellH}>Qtd Planejada</th>
                <th style={cellH}>Qtd a Enviar</th>
              </tr>
            </thead>
            <tbody>
              {d.etiquetas.flatMap((e, i) => {
                // urg R1: insumo vinculado a UM tamanho = UMA linha desse tamanho (consumo × peças do tamanho);
                // "Qtd a Enviar" é o gravado. Fora da grade: rótulo "(fora da grade)" e planejada 0.
                if (e.tamanhoVinculado) {
                  const v = linhaImpressaoInsumoVinculado(e, e.tamanhoVinculado, d.grades, e.fatorLoss ?? 1);
                  return [(
                    <tr key={i}>
                      <td style={cell}>{e.etiqueta_nome ?? ""}</td>
                      <td style={cell}>{e.cor_nome ?? "—"}</td>
                      <td style={cell}>{v.tamanho}</td>
                      <td style={cell}>{fmt(v.planejada)}</td>
                      <td style={cell}>{fmtOuVazio(v.enviar)}</td>
                    </tr>
                  )];
                }
                // Explode pela GRADE quando o insumo tem tamanho (reflete o cadastro atual,
                // mesmo sem enviar_por_tamanho gravado). Sem tamanho → uma linha "Geral".
                if (e.semTamanho || gradeTams.length === 0) {
                  return [(
                    <tr key={i}>
                      <td style={cell}>{e.etiqueta_nome ?? ""}</td>
                      <td style={cell}>{e.cor_nome ?? "—"}</td>
                      <td style={cell}>Geral</td>
                      <td style={cell}>{fmt(planejadaInsumo(e.consumo, d.gradeTotalGeral, e.fatorLoss))}</td>
                      <td style={cell}>{fmtOuVazio(e.quantidade_enviar)}</td>
                    </tr>
                  )];
                }
                // "a enviar" por tamanho: chave gravada = o gravado; sem chave = o total conferido repartido pela planejada BASE (ninguém conferiu = branco)
                const enviarTam = enviarInsumoPorTamanhoFicha(e.consumo, e.quantidade_enviar, e.enviarPorTamanho, gradeTams.map((t) => ({ tamanho: t, pecas: gradeSumT(t) })));
                return gradeTams.map((t, j) => {
                  // Planejada COM perda (fator do par no BOM); a perda não entra no "a enviar".
                  const planej = planejadaInsumo(e.consumo, gradeSumT(t), e.fatorLoss);
                  return (
                    <tr key={`${i}-${j}`}>
                      <td style={cell}>{j === 0 ? (e.etiqueta_nome ?? "") : ""}</td>
                      <td style={cell}>{j === 0 ? (e.cor_nome ?? "—") : ""}</td>
                      <td style={cell}>{fmtTam(t)}</td>
                      <td style={cell}>{fmt(planej)}</td>
                      <td style={cell}>{fmtOuVazio(enviarTam[j])}</td>
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Observações (última tabela) */}
      <div className="print-section" style={{ marginTop: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 4px" }}>Observações</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
          <thead>
            <tr style={{ background: "#eee" }}>
              <th style={{ ...cellH, width: "28%" }}>Descrição</th>
              <th style={cellH}>Observação</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={cell}>Composição</td>
              <td style={{ ...cell, whiteSpace: "pre-wrap" }}>{d.composicao || ""}</td>
            </tr>
            {d.observacoes.map((o) => (
              <tr key={o.id}>
                <td style={cell}>{o.descricao || ""}</td>
                <td style={{ ...cell, whiteSpace: "pre-wrap" }}>{o.observacao || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Assinatura dataPrevista />
    </PrintArea>
  );
}
