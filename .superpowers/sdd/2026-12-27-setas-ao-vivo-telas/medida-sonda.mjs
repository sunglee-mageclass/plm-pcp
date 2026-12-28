// Sonda: abre a colecao da medida com os 3 usuarios do palco e mostra o que renderiza (nao mede nada).
import { abrirUsuarios, irPara, print, errosDe, fechar } from "/Users/sunglee/PLM + Criação/debugger/multiusuario.mjs";
import { execSync } from "node:child_process";
const DB = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const COL = execSync(`psql "${DB}" -X -At -c "select id from colecoes where nome='Coleção Medida Setas' and tenant_id=(select id from tenants where nome like 'Loja Debugger%' order by created_at desc limit 1) limit 1"`).toString().trim();
console.log("colecao", COL);
const p = await abrirUsuarios(["dbg-editor-a", "dbg-editor-b", "dbg-leitor"], { viewport: { width: 1440, height: 900 } });
const SUB = execSync(`psql "${DB}" -X -At -c "select id from colecao_subcolecoes where colecao_id='${COL}' and nome='Sub M3'"`).toString().trim();
const url = `/criacao/plan-tecido?colecao=${COL}&sub=${SUB}`;
for (const [k, pg] of Object.entries(p)) await irPara(pg, url, { espera: 60000 });
await p["dbg-editor-a"].waitForTimeout(8000);
const info = await p["dbg-editor-a"].evaluate(() => {
  const mains = [...document.querySelectorAll("main")].map((m) => { const cs = getComputedStyle(m); return { cls: m.className.slice(0, 80), oy: cs.overflowY, sh: m.scrollHeight, ch: m.clientHeight, cw: m.clientWidth, nos: m.querySelectorAll("*").length, paths: m.querySelectorAll("[data-colab-path]").length }; });
  return { h1: document.querySelector("h1")?.textContent, mains, cursores: document.querySelectorAll("[data-cursor-ao-vivo]").length, url: location.href, ws: performance.getEntriesByType("resource").filter(e=>e.name.includes("websocket")).length };
});
console.log(JSON.stringify(info, null, 1));
for (const k of Object.keys(p)) { const e = errosDe(p[k], { fase: "uso" }); console.log(k, "erros", e.console.length, e.pageerror.length, e.rede.length, e.falhas.length, JSON.stringify(e.console.map(x=>x.texto.slice(0,160))), JSON.stringify(e.falhas.map(x=>x.url.slice(0,100)+" "+x.erro))); if (e.rede.length) console.log(JSON.stringify(e.rede.slice(0, 3))); if (e.pageerror.length) console.log(JSON.stringify(e.pageerror.slice(0,2))); }
console.log(await print(p["dbg-editor-a"], "sonda-plan-tecido"));
await fechar();
