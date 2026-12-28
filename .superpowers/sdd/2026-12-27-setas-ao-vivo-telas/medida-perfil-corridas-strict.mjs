// Auxiliar do perfil (so le um .cpuprofile.gz): separa as corridas da funcao pedida em "caminho normal" e "via setIsStrictModeForDevtools" (a passagem repetida do StrictMode, so dev): corridas/s, ms/s e ms por corrida.
// Uso: node medida-perfil-corridas-strict.mjs perfil-dados/com-rep2-w8c.cpuprofile.gz CursoresAoVivo2   (ou campoDoPath, querySelectorAll, elementFromPoint)
import fs from "node:fs"; import zlib from "node:zlib";
const [,, arq, alvoNome] = process.argv;
const p = JSON.parse(zlib.gunzipSync(fs.readFileSync(arq)).toString());
const por = new Map(p.nodes.map(n => [n.id, n])); const pai = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) pai.set(c, n.id);
const cls = new Map();
// 0 = fora do alvo; 1 = dentro do alvo, caminho normal; 2 = dentro do alvo e do setIsStrictModeForDevtools
const classe = (id) => { if (cls.has(id)) return cls.get(id); let alvo = false, strict = false; for (let x = id; x !== undefined; x = pai.get(x)) { const f = por.get(x).callFrame.functionName; if (f === alvoNome) alvo = true; if (f === "setIsStrictModeForDevtools") strict = true; } const r = !alvo ? 0 : strict ? 2 : 1; cls.set(id, r); return r; };
const n = p.samples.length, res = { 1: { runs: 0, us: 0 }, 2: { runs: 0, us: 0 } }; let atual = 0;
for (let i = 0; i < n; i++) { const d = i + 1 < n ? p.timeDeltas[i + 1] : 0; const c = classe(p.samples[i]); if (c !== 0) { res[c].us += d; if (atual !== c) res[c].runs++; } atual = c; }
const durS = (p.endTime - p.startTime) / 1e6;
for (const c of [1, 2]) console.log(alvoNome, c === 1 ? "caminho normal " : "via StrictMode  ", "corridas/s", (res[c].runs / durS).toFixed(1), "ms/s", (res[c].us / 1000 / durS).toFixed(1), "ms por corrida", (res[c].us / 1000 / Math.max(1, res[c].runs)).toFixed(2));
