// Data BR "dd/mm/aaaa" (ou ISO "aaaa-mm-dd[…]") → ISO "aaaa-mm-dd" p/ o banco; vazio / inválido → null. PURO.
// Módulo à parte (não no descritor) p/ o adaptador do Export reusar a MESMA conversão sem ciclo (descritor → comparar → adaptador).
export function isoData(txt: string | undefined): string | null {
  const t = (txt ?? "").trim();
  if (!t) return null;
  const br = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return null;
}

/** ISO "aaaa-mm-dd" → "dd/mm/aaaa" p/ exibir; vazio / fora do formato → null. PURO (sem fuso: é só texto de data). */
export function dataBrDeIso(iso: string | null | undefined): string | null {
  const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}
