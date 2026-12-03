"use strict";
/**
 * Playthrough real (Rodada 7): cria a conta de teste "PilotoR7", joga de
 * verdade contra o servidor HTTP (registro → prime → abates → saves →
 * missões → gates de mapa → guarda de proeza) e imprime o relatório.
 *
 * Uso: node scripts/test_playthrough.js [porta] [minutos]
 */
const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const W = (p) => require(path.join(ROOT, "web-export", "js", p));
const D = (p) => require(path.join(ROOT, "web-export", "data", p));

const PORT = Number(process.argv[2]) || 8093;
const MAX_MIN = Number(process.argv[3]) || 11;
const BASE = `http://127.0.0.1:${PORT}`;

const PS = W("progression.js");
PS.init(D("progression.json"), D("monsters.json"), D("drops.json"), D("pacing.json"));
const maps = W("maps.js");
const cfgA = {};
for (const a of D("areas/index.json").areas) { const c = D(`areas/${a.file}`); cfgA[c.id] = c; }
maps.applyAreaConfigs(cfgA);
maps.hydrateSpawnersFromData(D("monsters.json"), D("balance.json"), D("zones.json"));
const sb = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "web-export", "js", "config.js"), "utf8"), sb);
const C = sb.window.SSConfig;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, endpoint, body, token) {
  const res = await fetch(BASE + endpoint, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, body: json || {} };
}

async function freePort() {
  const srv = net.createServer();
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const p = srv.address().port;
  await new Promise((r) => srv.close(r));
  return p;
}

const log = [];
function say(s) { log.push(s); console.log(s); }

(async () => {
  const usePort = PORT;
  const server = spawn("node", [path.join(ROOT, "backend", "server.js")], {
    env: Object.assign({}, process.env, { HOST: "127.0.0.1", PORT: String(usePort), TOKEN_SECRET: "playthrough-local-secret-0123456789abcdef", DATA_DIR: "data_playthrough" }),
    stdio: ["ignore", "pipe", "pipe"]
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/api/health")).ok) break; } catch (_) {}
    await sleep(200);
  }
  const t0 = Date.now();
  const runAt = new Date(t0).toISOString();
  say(`# Relatório de Playthrough (conta teste PilotoR7) — ${runAt}`);

  // 1) registro + login
  let reg = await call("POST", "/api/auth/register", { username: "PilotoR7", password: "piloto-senha-1" });
  if (!reg.body.token) {
    const lg = await call("POST", "/api/auth/login", { username: "PilotoR7", password: "piloto-senha-1" });
    if (lg.body.token) reg = lg;
  }
  const token = reg.body.token;
  say(`Auth: register HTTP ${reg.status}${reg.body.error ? ` (${reg.body.error})` : ""} → ${token ? "token ok" : "SEM TOKEN"}`);
  if (!token) throw new Error("sem token");
  say(`Conta: ${reg.status === 200 ? "criada" : "reusada"} (${(await call("GET", "/api/save", undefined, token)).body.saveData ? "com save" : "sem save ainda"})`);

  // 2) prime: primeiro save honesto (baseline da guarda) — conta nova não tem save ainda
  let rev = (await call("GET", "/api/save", undefined, token)).body.serverTime;
  const fetched = (await call("GET", "/api/save", undefined, token)).body.saveData;
  const initial = fetched || C.createInitialState();
  let p1 = await call("POST", "/api/save", { saveData: initial, expectedServerTime: rev }, token);
  for (let tries = 0; p1.status !== 200 && tries < 3; tries++) {
    const again = await call("GET", "/api/save", undefined, token);
    rev = again.body.serverTime;
    p1 = await call("POST", "/api/save", { saveData: again.body.saveData || initial, expectedServerTime: rev }, token);
  }
  if (!p1.body.saveData && p1.status !== 200) {
    const fresh = await call("POST", "/api/save", { saveData: initial }, token);
    if (fresh.body.serverTime) rev = fresh.body.serverTime;
    p1 = fresh;
  }
  rev = p1.body.serverTime;
  say(`Prime save: HTTP ${p1.status} · nível ${(p1.body.saveData || initial).level}${p1.body.corrections ? ` · correções: ${Object.keys(p1.body.corrections).join(",")}` : ""}`);

  const regionOf = (lv) => (lv >= 35 ? "asgard" : lv >= 15 ? "death_forest" : "sanctuary_athena");
  const spawnersOf = (r) => maps.MAPS[r].spawners.filter((s) => !s.isTrainer);
  const save = () => JSON.parse(JSON.stringify(initial));

  let st = save();
  const T = { batches: 0, kills: 0, saves: 0, flags: [], rejectedTotal: 0, pointsObs: null, questClaims: 0 };
  const deadline = t0 + MAX_MIN * 60 * 1000;
  let lastRegion = null;

  // 3) loop de jogo honesto: 6 abates por 15 s (jogador bom, ritmo do respawn)
  while (Date.now() < deadline) {
    await sleep(15000);
    const region = regionOf(st.level);
    if (region !== lastRegion) {
      lastRegion = region;
      const regDef = (C.WORLD_REGIONS || []).find((r) => r.id === region);
      say(`→ Região alcançada: ${regDef ? regDef.name : region} (req Nv.${regDef ? regDef.reqLevel : "?"}) no nível ${st.level} · ${Math.round((Date.now() - t0) / 6000) / 10} min de jogo`);
    }
    const sps = spawnersOf(region).filter((s) => !s.isBoss && !s.isMiniBoss);
    const mapMaxLv = Math.max(...maps.MAPS[region].spawners.map((s) => s.level || 1));
    const batch = [];
    for (let k = 0; k < 6; k++) {
      const sp = sps[Math.floor(Math.random() * sps.length)];
      batch.push({ m: sp.id, r: region, t: Date.now() });
    }
    const kb = await call("POST", "/api/kills", { kills: batch }, token);
    T.batches += 1;
    T.kills += kb.body.accepted || 0;
    T.rejectedTotal += Object.values(kb.body.rejected || {}).reduce((a, b) => a + b, 0);

    if ((kb.body.accepted || 0) === batch.length) {
      // aplica o XP/ouro dos abates aceitos no save local (como o cliente faria)
      for (const sp of sps.filter((s) => batch.some((b) => b.m === s.id))) {
        const mult = PS.computeMonsterXpGain(st.level, sp).multiplier;
        const eff = st.level <= mapMaxLv + 2 ? Math.max(mult, 0.75) : mult;
        const xp = Math.round(Math.round((sp.xpBase ?? sp.xp) * eff) * (C.XP_RATE_MULT || 1) * (sp.isBoss ? 1.5 : sp.isMiniBoss ? 1.15 : 1));
        st.xp += xp;
        st.gold += sp.gold || 0;
        while (st.level < 600 && st.xp >= PS.getXpRequired(st.level)) { st.xp -= PS.getXpRequired(st.level); st.level += 1; }
      }
    } else {
      // cliente pré-valida como o servidor: em rejeição, re-sincroniza com o servidor
      const again = await call("GET", "/api/save", undefined, token);
      if (again.body.serverTime) rev = again.body.serverTime;
      if (again.body.saveData) st = again.body.saveData;
    }

    // save a CADA batch (o cliente salva a XP logo após a leva)
    let r = await call("POST", "/api/save", { saveData: st, expectedServerTime: rev }, token);
    if (r.status === 409) {
      const again = await call("GET", "/api/save", undefined, token);
      rev = again.body.serverTime;
      st = again.body.saveData || st;
      r = await call("POST", "/api/save", { saveData: st, expectedServerTime: rev }, token);
    }
    rev = r.body.serverTime;
    T.saves += 1;
    const cut = r.body.saveData && Number(r.body.saveData.level) < Number(st.level)
      ? `Nv ${st.level}→${r.body.saveData.level}${r.body.corrections ? " (" + Object.keys(r.body.corrections).join(",") + ")" : ""}`
      : null;
    if (cut) T.flags.push(`${cut} (corte de nível)`);
    if (r.body.saveData) st = r.body.saveData;
    say(`  batch ${T.batches}: ${region} · lv ${st.level} · aceitos ${kb.body.accepted}/${batch.length}${cut ? " · ⚠ " + cut : ""} · ${Math.round((deadline - Date.now()) / 1000)}s restantes`);
    // checkpoint: guarda de proeza (tenta inflar pontos e ver o servidor cortar)
    if (T.batches === 8 && T.pointsObs === null) {
      const inflated = JSON.parse(JSON.stringify(st));
      const cid = inflated.saintId || "pegasus";
      inflated.proezaPtsByChar = { [cid]: { avail: 50, earned: 50, progress: 9999 } };
      let pr = await call("POST", "/api/save", { saveData: inflated, expectedServerTime: rev }, token);
      if (pr.status === 409) {
        const again = await call("GET", "/api/save", undefined, token);
        rev = again.body.serverTime;
        pr = await call("POST", "/api/save", { saveData: inflated, expectedServerTime: rev }, token);
      }
      if (pr.body.serverTime) rev = pr.body.serverTime;
      const back = await call("GET", "/api/save", undefined, token);
      const pp = back.body.saveData && back.body.saveData.proezaPtsByChar ? back.body.saveData.proezaPtsByChar[cid] : null;
      T.pointsObs = pp ? pp.avail : null;
      say(`Guarda de proeza: pedi 50 pontos após ~2 min de combate → servidor aceitou ${T.pointsObs} (teto ${(0.75 * 2).toFixed(1)}/min)`);
      if (back.body.serverTime) rev = back.body.serverTime;
      if (back.body.saveData) st = back.body.saveData;
    }
  }

  // 4) gate de mapa pelo cliente (nível baixo tentando mapa alto)
  const gate = (await call("POST", "/api/kills", { kills: [{ m: maps.MAPS.elysium.spawners.find((s) => !s.isTrainer).id, r: "elysium", t: Date.now() }] }, token)).body;
  say(`Abate em Campos Elísios (req 450) com nível ${st.level}: ${gate.accepted ? "ACEITO (bug!)" : "recusado ✓"} · flags: ${JSON.stringify(gate.rejected || {})}`);

  // 5) missão da história: claim se houver elegível
  const qr = await call("POST", "/api/quests/claim", { questId: (C.QUESTS[0] || {}).id }, token);
  say(`Missão inicial (${(C.QUESTS[0] || {}).id}): HTTP ${qr.status} ${qr.body.error ? `— ${qr.body.error}` : "— recompensa concedida"}`);

  // 6) ranking
  const lb = await call("GET", "/api/leaderboard?limit=5");
  const me = (lb.body.leaderboard || []).find((p) => p.account === "PilotoR7");
  say(`Ranking: ${me ? `PilotoR7 aparece (Nv.${me.level})` : "não listado"} · ${lb.body.leaderboard ? lb.body.leaderboard.length : 0} entradas`);

  // 7) resumo
  const mins = (Date.now() - t0) / 60000;
  say("");
  say("## Números da sessão");
  say(`- Tempo jogado: ${mins.toFixed(1)} min · batches: ${T.batches} · abates aceitos: ${T.kills} · recusados: ${T.rejectedTotal}`);
  say(`- Nível final: ${st.level} (XP ${st.xp}/${PS.getXpRequired(st.level)}) · ouro: ${st.gold}`);
  say(`- Saves aceitos: ${T.saves} · cortes de nível: ${T.flags.length}${T.flags.length ? " → " + T.flags.slice(0, 3).join("; ") : ""}`);
  say(`- XP/nível médio observado: ${(T.kills / Math.max(1, st.level - 1)).toFixed(1)} abates por nível`);
  fs.writeFileSync(path.join(ROOT, "docs", "RELATORIO_PLAYTHROUGH.md"), log.join("\n") + "\n");
  server.kill("SIGTERM");
  process.exit(0);
})().catch((e) => { console.error("ERRO:", e); process.exit(1); });
