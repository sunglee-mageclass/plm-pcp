import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";

// pdf.js só roda no navegador (src/lib/pdf-para-imagem.ts). No build do SERVIDOR (Worker) o `?url` do worker
// do pdf.js seria emitido como asset (~380 KiB gzip) mesmo com o código morto — estoura o limite de 3 MiB do plano Free.
// Nesse ambiente a importação vira um módulo vazio; no cliente nada muda.
const pdfjsSemServidor = () => ({
  name: "pdfjs-sem-servidor",
  enforce: "pre" as const,
  resolveId(this: { environment?: { name?: string } }, id: string) {
    if (this.environment?.name === "ssr" && id.startsWith("pdfjs-dist")) return "\0pdfjs-vazio";
    return null;
  },
  load(id: string) {
    return id === "\0pdfjs-vazio" ? "export default ''; export const GlobalWorkerOptions = {}; export const getDocument = () => { throw new Error('pdfjs indisponivel no servidor'); };" : null;
  },
});

// `xlsx` (SheetJS oficial 0.20.x: lê e escreve sem estilo) e `xlsx-js-style` (fork 1.2.x: só o Exportar o importa, para gravar cor de
// célula) só rodam no navegador: parse/template/export/relatório são todos disparados por clique, nenhum usa o módulo no topo.
// Pelas rotas SSR do TanStack Start os dois entrariam inteiros no Worker (medido no spike T0: 2913 KiB, acima do portão de 2900;
// com o stub, 2362 KiB). No build do SERVIDOR a importação vira um módulo vazio que só falha se alguém chamar; no cliente nada muda.
const xlsxSemServidor = () => ({
  name: "xlsx-sem-servidor",
  enforce: "pre" as const,
  resolveId(this: { environment?: { name?: string } }, id: string) {
    if (this.environment?.name === "ssr" && (id === "xlsx" || id === "xlsx-js-style")) return "\0xlsx-vazio";
    return null;
  },
  load(id: string) {
    return id === "\0xlsx-vazio"
      ? "const f = () => { throw new Error('xlsx indisponivel no servidor'); }; export const utils = {}; export const read = f; export const write = f; export const writeFile = f; export default { utils, read, write, writeFile };"
      : null;
  },
});

// Config padrão do TanStack Start (substitui o wrapper @lovable.dev/vite-tanstack-config).
// - src/server.ts é auto-detectado como server entry (nosso wrapper de erro SSR).
// - Alvo Cloudflare Workers via @cloudflare/vite-plugin + wrangler.jsonc.
// - tsConfigPaths resolve o alias @/* (de tsconfig.json).
export default defineConfig({
  plugins: [
    pdfjsSemServidor(),
    xlsxSemServidor(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tanstackStart(),
    viteReact(),
    tailwindcss(),
    tsConfigPaths(),
  ],
});
