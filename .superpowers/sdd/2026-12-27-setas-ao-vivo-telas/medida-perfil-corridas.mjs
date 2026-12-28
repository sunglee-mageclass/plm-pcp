// Auxiliar do perfil (so le um .cpuprofile.gz): conta as "corridas" (sequencias contiguas de amostras) cujo quadro de pilha tem a funcao pedida, por segundo, e o tempo de cada uma.
// Uso: node medida-perfil-corridas.mjs perfil-dados/com-rep2-w8c.cpuprofile.gz CursoresAoVivo2   (ou calcular, campoDoPath, pontoDaAncora...)
import fs from "node:fs"; import zlib from "node:zlib";
const [,, arq, alvoNome] = process.argv;
const p = JSON.parse(zlib.gunzipSync(fs.readFileSync(arq)).toString());
const por = new Map(p.nodes.map(n => [n.id, n])); const pai = new Map();
for (const n of p.nodes) for (const c of n.children ?? []) pai.set(c, n.id);
const tem = new Map();
const temAlvo = (id) => { if (tem.has(id)) return tem.get(id); let r = false; for (let x = id; x !== undefined; x = pai.get(x)) if (por.get(x).callFrame.functionName === alvoNome) { r = true; break; } tem.set(id, r); return r; };
let corridas = 0, atual = false, dur = 0, durs = [], totalUs = 0;
const n = p.samples.length;
for (let i = 0; i < n; i++) {
  const d = i + 1 < n ? p.timeDeltas[i + 1] : 0; const t = temAlvo(p.samples[i]);
  if (t) { totalUs += d; if (!atual) { corridas++; dur = 0; } dur += d; atual = true; } else { if (atual) durs.push(dur); atual = false; }
}
if (atual) durs.push(dur);
const durS = (p.endTime - p.startTime) / 1e6; durs.sort((a, b) => a - b);
console.log(arq.split("/").pop(), alvoNome, "corridas", corridas, "=", (corridas / durS).toFixed(1) + "/s", "tempo", (totalUs / 1000 / durS).toFixed(1), "ms/s", "mediana da corrida", (durs[Math.floor(durs.length / 2)] / 1000).toFixed(2), "ms", "p90", (durs[Math.floor(durs.length * 0.9)] / 1000).toFixed(2), "ms", "amostras", n, "(", (n / durS).toFixed(0), "/s )");
