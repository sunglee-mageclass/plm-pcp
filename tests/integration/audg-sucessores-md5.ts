// ESCRITO A MAO - NAO e gerado (o `audg-leitura-md5.ts` vem do 650-gera.py e e regerado por ele; este arquivo fica de fora para a regeracao nao o apagar).
// SUCESSORES: funcoes que uma frente POSTERIOR a 650000 redefine, com o md5 do texto da 650000 (antes) e o do texto novo (depois).
// A `_auditoria_area` e redefinida pela 20261231950000_mural_adesivos_referencias (Mural: toda tabela `mural_*` cai na area Planejamento; o `_down` dela devolve o texto da 650000). MD5_650 continua o da 650000
// (o teste do arquivo dela o confere contra o texto do SQL); quem confere o banco usa `md5AudgSucessor` (audg-helpers), que aceita o DEPOIS daqui. LIFO: o `_down` da 950000 vem ANTES de reaplicar ou desfazer a 650000.
import { MD5_650 } from "./audg-leitura-md5";

export const MD5_650_SUCESSORES: Record<string, { antes: string; depois: string }> = {
  "public._auditoria_area(text)": { antes: MD5_650["public._auditoria_area(text)"], depois: "4d0254b7752424a01a8c9d5292fc5e11" },
};
