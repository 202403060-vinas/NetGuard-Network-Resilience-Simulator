'use strict';

/* =========================================================================
   NetGuard dashboard
   -------------------------------------------------------------------------
   This file runs its OWN lightweight copy of the simulation rules (same
   thresholds, same priority-based QoS, same cost-aware nearest-node search,
   same Brandes' betweenness centrality) so the map is instantly clickable
   for a live demo with no server running.

   The C++ engine in /engine is the algorithmic core — that's what you'd
   point to for the "real" implementation, larger topologies, and the
   benchmarking story. This dashboard is the presentation layer, built on
   the same rules, for showing the system reacting live in an interview.
   ========================================================================= */

const STATUS = { ALIVE: 'ALIVE', FAILED: 'FAILED' };

const TIME_OF_DAY = [
  0.2, 0.15, 0.1, 0.1, 0.1, 0.15, 0.3, 0.5,
  0.6, 0.5, 0.5, 0.6, 0.7, 0.6, 0.5, 0.5,
  0.6, 0.7, 0.9, 1.1, 1.4, 1.5, 1.2, 0.6
];

// Same campus topology as engine/topology.cpp, laid out for the canvas.
const NODE_DEFS = [
  { id: 0,  name: 'Main-Gate-Router',    x: 450, y: 330, baseCapacity: 150, baseDemand: 40 },
  { id: 1,  name: 'Academic-Block-Core', x: 450, y: 180, baseCapacity: 200, baseDemand: 60 },
  { id: 2,  name: 'CS-Department',       x: 300, y: 90,  baseCapacity: 120, baseDemand: 70 },
  { id: 3,  name: 'ECE-Department',      x: 450, y: 60,  baseCapacity: 100, baseDemand: 50 },
  { id: 4,  name: 'Library',             x: 600, y: 90,  baseCapacity: 100, baseDemand: 55 },
  { id: 5,  name: 'Hostel-A',            x: 220, y: 420, baseCapacity: 120, baseDemand: 90 },
  { id: 6,  name: 'Hostel-B',            x: 450, y: 480, baseCapacity: 120, baseDemand: 85 },
  { id: 7,  name: 'Hostel-C',            x: 450, y: 555, baseCapacity: 100, baseDemand: 75 },
  { id: 8,  name: 'Cafeteria',           x: 680, y: 420, baseCapacity: 80,  baseDemand: 45 },
  { id: 9,  name: 'Admin-Block',         x: 680, y: 180, baseCapacity: 90,  baseDemand: 30 },
  { id: 10, name: 'Sports-Complex',      x: 720, y: 60,  baseCapacity: 60,  baseDemand: 20 },
  { id: 11, name: 'Auditorium',          x: 800, y: 220, baseCapacity: 80,  baseDemand: 15 },
  { id: 12, name: 'Guest-House',         x: 800, y: 140, baseCapacity: 50,  baseDemand: 10 },
  { id: 13, name: 'Medical-Center',      x: 220, y: 240, baseCapacity: 50,  baseDemand: 12 },
];

const EDGE_DEFS = [
  [0,1,1,1.0], [1,2,1,1.0], [1,3,1,1.0], [1,4,1,1.0], [1,9,2,1.5],
  [0,5,2,1.2], [0,6,2,1.2], [5,6,1,0.8], [6,7,1,0.8], [0,8,1,1.0],
  [8,5,1,0.9], [8,6,1,0.9], [9,11,2,1.5], [9,12,3,2.0], [1,10,2,1.3],
  [0,13,2,1.4], [4,10,3,1.8],
];

class NetworkSim {
  constructor(nodeDefs, edgeDefs) {
    this.nodeDefs = nodeDefs;
    this.edgeDefs = edgeDefs;
    this.reset();
  }

  reset() {
    this.tick = 0;
    this.totalCost = 0;
    this.totalDropped = 0;
    this.totalDemandSeen = 0;
    this.failureEvents = 0;
    this.log = [];
    this.centrality = new Map();

    this.costWeight = 0.5;
    this.overloadThreshold = 0.85;
    this.idleThreshold = 0.30;
    this.cascadeLimit = 2;
    this.maxBoost = 1.5;

    this.nodes = new Map();
    this.adjacency = new Map();
    this.nodeDefs.forEach(n => {
      this.nodes.set(n.id, {
        ...n,
        boostedCapacity: n.baseCapacity,
        ownDemand: { critical: 0, normal: 0, low: 0 },
        load: { critical: 0, normal: 0, low: 0 },
        userCount: 0,
        status: STATUS.ALIVE,
        overloadStreak: 0,
      });
      this.adjacency.set(n.id, []);
    });
    this.edgeDefs.forEach(([a, b, dist, cost]) => {
      this.adjacency.get(a).push({ to: b, distance: dist, transferCost: cost });
      this.adjacency.get(b).push({ to: a, distance: dist, transferCost: cost });
    });

    this.computeCentrality();
  }

  currentLoad(n) { return n.load.critical + n.load.normal + n.load.low; }
  demandTotal(d) { return d.critical + d.normal + d.low; }
  utilization(n) { return n.boostedCapacity > 0 ? this.currentLoad(n) / n.boostedCapacity : 0; }
  spareCapacity(n) { return Math.max(0, n.boostedCapacity - this.currentLoad(n)); }

  addLog(msg, cls) {
    this.log.unshift({ tick: this.tick, msg, cls: cls || '' });
    if (this.log.length > 60) this.log.pop();
  }

  // ---- feature 9: time-of-day demand -------------------------------------
  generateOwnDemand() {
    const hour = this.tick % 24;
    const mult = TIME_OF_DAY[hour];
    this.nodes.forEach(n => {
      const jitter = 0.85 + Math.random() * 0.3;
      const demand = n.baseDemand * mult * jitter;
      n.ownDemand = { critical: demand * 0.15, normal: demand * 0.60, low: demand * 0.25 };
      this.totalDemandSeen += this.demandTotal(n.ownDemand);
    });
  }

  resetServedLoad() {
    this.nodes.forEach(n => {
      if (n.status === STATUS.FAILED) {
        n.load = { critical: 0, normal: 0, low: 0 };
        n.userCount = 0;
      } else {
        n.load = { ...n.ownDemand };
        n.userCount = Math.round(this.demandTotal(n.ownDemand) / 2);
      }
    });
  }

  // ---- feature 11: cost-aware nearest-node search (Dijkstra) -------------
  nearestOrder(sourceId) {
    const dist = new Map();
    this.nodes.forEach((n, id) => dist.set(id, Infinity));
    dist.set(sourceId, 0);
    const visited = new Set();
    const order = [];

    while (true) {
      let u = null, best = Infinity;
      dist.forEach((d, id) => { if (!visited.has(id) && d < best) { best = d; u = id; } });
      if (u === null) break;
      visited.add(u);
      if (u !== sourceId) order.push({ id: u, dist: best });

      this.adjacency.get(u).forEach(e => {
        const v = this.nodes.get(e.to);
        if (v.status === STATUS.FAILED || visited.has(e.to)) return;
        const w = e.distance + this.costWeight * e.transferCost;
        if (best + w < dist.get(e.to)) dist.set(e.to, best + w);
      });
    }
    order.sort((a, b) => a.dist - b.dist);
    return order.map(o => o.id);
  }

  // ---- feature 6: QoS priority allocation ---------------------------------
  allocate(target, incoming, weightedDist) {
    ['critical', 'normal', 'low'].forEach(tier => {
      if (incoming[tier] <= 0) return;
      const spare = this.spareCapacity(target);
      const toPlace = Math.min(incoming[tier], spare);
      target.load[tier] += toPlace;
      incoming[tier] -= toPlace;
      this.totalCost += toPlace * weightedDist * 0.01;
    });
    target.userCount = Math.round(this.demandTotal(target.load) / 2);
  }

  // ---- feature 3: failover with capacity boosting -------------------------
  rerouteOneNode(failedId) {
    const failed = this.nodes.get(failedId);
    const orphaned = { ...failed.ownDemand };
    if (this.demandTotal(orphaned) <= 0) return;

    for (const cid of this.nearestOrder(failedId)) {
      if (this.demandTotal(orphaned) <= 0) break;
      const c = this.nodes.get(cid);
      if (this.spareCapacity(c) <= 0) {
        const maxCap = c.baseCapacity * this.maxBoost;
        if (c.boostedCapacity < maxCap) c.boostedCapacity = maxCap;
      }
      if (this.spareCapacity(c) > 0) this.allocate(c, orphaned, 1.0);
    }

    const remaining = this.demandTotal(orphaned);
    if (remaining > 0) {
      this.totalDropped += remaining;
      this.addLog(`No spare capacity for ${remaining.toFixed(1)} Mbps from ${failed.name}`, 'log-fail');
    }
  }

  rerouteFailedDemand() {
    this.nodes.forEach((n, id) => { if (n.status === STATUS.FAILED) this.rerouteOneNode(id); });
  }

  // ---- feature 2: failure trigger ------------------------------------------
  failNode(id, reason = 'manual') {
    const n = this.nodes.get(id);
    if (!n) return; // no such node — mirrors the C++ engine's hasNode() guard
    if (n.status === STATUS.FAILED) return;
    n.status = STATUS.FAILED;
    n.load = { critical: 0, normal: 0, low: 0 };
    n.userCount = 0;
    n.overloadStreak = 0;
    this.failureEvents++;
    this.addLog(`${n.name} FAILED [${reason}]`, reason === 'disaster' ? 'log-disaster' : 'log-fail');
    this.rerouteOneNode(id);
  }

  recoverNode(id) {
    const n = this.nodes.get(id);
    if (!n) return; // no such node — mirrors the C++ engine's hasNode() guard
    n.status = STATUS.ALIVE;
    n.boostedCapacity = n.baseCapacity;
    n.overloadStreak = 0;
    n.history = [];
    this.addLog(`${n.name} recovered`, 'log-recover');
  }

  // ---- feature 10: correlated multi-node disaster ---------------------------
  triggerDisaster(size = 3) {
    const alive = [...this.nodes.values()].filter(n => n.status !== STATUS.FAILED);
    if (!alive.length) return;
    const start = alive[Math.floor(Math.random() * alive.length)];
    const cluster = [start.id, ...this.nearestOrder(start.id)].slice(0, size);
    this.addLog(`DISASTER — correlated failure across ${cluster.length} nodes`, 'log-disaster');
    cluster.forEach(id => this.failNode(id, 'disaster'));
  }

  detectCascades() {
    const toFail = [];
    this.nodes.forEach((n, id) => {
      if (n.status === STATUS.FAILED) return;
      if (this.utilization(n) > 1.0) n.overloadStreak++; else n.overloadStreak = 0;
      if (n.overloadStreak >= this.cascadeLimit) toFail.push(id);
    });
    toFail.forEach(id => {
      this.addLog(`Cascading failure at ${this.nodes.get(id).name}`, 'log-fail');
      this.failNode(id, 'cascade');
    });
  }

  // ---- feature 4: proactive load balancing -----------------------------------
  balanceLoad() {
    const candidates = [...this.nodes.entries()]
      .filter(([id, n]) => n.status !== STATUS.FAILED && this.utilization(n) > this.overloadThreshold)
      .sort((a, b) => this.utilization(b[1]) - this.utilization(a[1]));

    for (const [id, source] of candidates) {
      if (source.status === STATUS.FAILED) continue;
      const targetUtil = this.overloadThreshold - 0.15;
      let excess = (this.utilization(source) - targetUtil) * source.boostedCapacity;
      if (excess <= 0) continue;

      const toShift = { critical: 0, normal: 0, low: 0 };
      const takeLow = Math.min(source.load.low, excess);
      toShift.low = takeLow; excess -= takeLow;
      const takeNormal = Math.min(source.load.normal, Math.max(0, excess));
      toShift.normal = takeNormal;
      source.load.low -= toShift.low;
      source.load.normal -= toShift.normal;

      for (const cid of this.nearestOrder(id)) {
        if (this.demandTotal(toShift) <= 0) break;
        const c = this.nodes.get(cid);
        if (this.utilization(c) >= this.idleThreshold) continue;
        this.allocate(c, toShift, 1.0);
      }
      source.load.low += toShift.low;
      source.load.normal += toShift.normal;
      source.userCount = Math.round(this.demandTotal(source.load) / 2);
    }
  }

  // ---- feature 5: Brandes' betweenness centrality (unweighted, BFS) ----------
  computeCentrality() {
    const centrality = new Map();
    this.nodes.forEach((n, id) => centrality.set(id, 0));

    this.nodes.forEach((sNode, s) => {
      if (sNode.status === STATUS.FAILED) return;
      const sigma = new Map(), dist = new Map(), pred = new Map();
      this.nodes.forEach((n, id) => { sigma.set(id, 0); dist.set(id, -1); pred.set(id, []); });
      sigma.set(s, 1); dist.set(s, 0);

      const queue = [s], order = [];
      while (queue.length) {
        const v = queue.shift();
        order.push(v);
        this.adjacency.get(v).forEach(e => {
          if (this.nodes.get(e.to).status === STATUS.FAILED) return;
          const w = e.to;
          if (dist.get(w) < 0) { dist.set(w, dist.get(v) + 1); queue.push(w); }
          if (dist.get(w) === dist.get(v) + 1) {
            sigma.set(w, sigma.get(w) + sigma.get(v));
            pred.get(w).push(v);
          }
        });
      }

      const delta = new Map();
      this.nodes.forEach((n, id) => delta.set(id, 0));
      for (let i = order.length - 1; i >= 0; i--) {
        const w = order[i];
        pred.get(w).forEach(v => {
          if (sigma.get(w) > 0) delta.set(v, delta.get(v) + (sigma.get(v) / sigma.get(w)) * (1 + delta.get(w)));
        });
        if (w !== s) centrality.set(w, centrality.get(w) + delta.get(w));
      }
    });
    this.centrality = centrality;
  }

  // ---- main loop ---------------------------------------------------------
  step() {
    this.tick++;
    this.generateOwnDemand();
    this.resetServedLoad();
    this.rerouteFailedDemand();
    this.detectCascades();
    this.balanceLoad();
    if (this.tick % 5 === 0) this.computeCentrality();
  }

  slaPercent() {
    if (this.totalDemandSeen <= 0) return 100;
    return Math.max(0, 100 * (1 - this.totalDropped / this.totalDemandSeen));
  }
}

/* =========================================================================
   Rendering + UI wiring
   ========================================================================= */

const sim = new NetworkSim(NODE_DEFS, EDGE_DEFS);
let selectedId = null;
let autoTimer = null;

const canvas = document.getElementById('netCanvas');
const ctx = canvas.getContext('2d');

const STATUS_COLOR = { ALIVE: '#3ecf8e', FAILED: '#f0555a' };

function drawGraph() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // edges
  ctx.lineWidth = 1.5;
  EDGE_DEFS.forEach(([a, b]) => {
    const na = sim.nodes.get(a), nb = sim.nodes.get(b);
    const bothAlive = na.status !== STATUS.FAILED && nb.status !== STATUS.FAILED;
    ctx.strokeStyle = bothAlive ? 'rgba(125,138,155,0.35)' : 'rgba(240,85,90,0.15)';
    ctx.beginPath();
    ctx.moveTo(na.x, na.y);
    ctx.lineTo(nb.x, nb.y);
    ctx.stroke();
  });

  const maxC = Math.max(1, ...[...sim.centrality.values()]);

  sim.nodes.forEach(n => {
    const c = sim.centrality.get(n.id) || 0;
    const radius = 15 + 11 * (c / maxC);
    const color = STATUS_COLOR[n.status];

    if (n.id === selectedId) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, radius + 6, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(79,184,232,0.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = n.status === STATUS.FAILED ? 0.35 : 1;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#0a0e14';
    ctx.stroke();

    ctx.fillStyle = n.status === STATUS.FAILED ? '#5a6472' : '#0a0e14';
    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(Math.round(sim.utilization(n) * 100) + '%', n.x, n.y);

    ctx.fillStyle = n.status === STATUS.FAILED ? '#4a5568' : '#e4e9ef';
    ctx.font = '500 10.5px "JetBrains Mono", monospace';
    ctx.fillText(n.name, n.x, n.y + radius + 13);
  });
}

canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const mx = (e.clientX - rect.left) * scaleX;
  const my = (e.clientY - rect.top) * scaleY;

  let hit = null;
  sim.nodes.forEach(n => {
    const c = sim.centrality.get(n.id) || 0;
    const maxC = Math.max(1, ...[...sim.centrality.values()]);
    const radius = 15 + 11 * (c / maxC);
    if (Math.hypot(n.x - mx, n.y - my) <= radius + 4) hit = n.id;
  });
  if (hit !== null) { selectedId = hit; renderAll(); }
});

/* ---- pulse strip (signature element) ---- */

const pulseBarsEl = document.getElementById('pulseBars');
const pulsePlayhead = document.getElementById('pulsePlayhead');
const pulseEventsEl = document.getElementById('pulseEvents');

function initPulseStrip() {
  pulseBarsEl.innerHTML = '';
  TIME_OF_DAY.forEach((v) => {
    const bar = document.createElement('div');
    bar.className = 'pulse-bar';
    bar.style.height = (10 + v * 32) + 'px';
    pulseBarsEl.appendChild(bar);
  });
}

function drawPulseStrip() {
  const hour = sim.tick % 24;
  [...pulseBarsEl.children].forEach((bar, i) => bar.classList.toggle('active', i === hour));
  pulsePlayhead.style.left = (hour / 24 * 100) + '%';
}

function markPulseEvent(hour) {
  const dot = document.createElement('div');
  dot.className = 'pulse-event-dot';
  dot.style.left = ((hour + 0.5) / 24 * 100) + '%';
  pulseEventsEl.appendChild(dot);
  while (pulseEventsEl.children.length > 40) pulseEventsEl.removeChild(pulseEventsEl.firstChild);
}

/* ---- sidebar panels ---- */

function renderStats() {
  document.getElementById('clock').textContent = `HOUR ${String(sim.tick % 24).padStart(2, '0')}:00 · TICK ${sim.tick}`;
  document.getElementById('statTick').textContent = sim.tick;
  document.getElementById('statCost').textContent = sim.totalCost.toFixed(2) + ' units';
  document.getElementById('statDropped').textContent = sim.totalDropped.toFixed(1) + ' Mbps';
  document.getElementById('statFailures').textContent = sim.failureEvents;

  const slaEl = document.getElementById('statSla');
  const sla = sim.slaPercent();
  slaEl.textContent = sla.toFixed(1) + '%';
  const row = slaEl.closest('.stat-row');
  row.classList.remove('warn', 'bad');
  if (sla < 99.5 && sla >= 97) row.classList.add('warn');
  else if (sla < 97) row.classList.add('bad');
}

function renderRankList() {
  const ranked = [...sim.centrality.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const list = document.getElementById('rankList');
  list.innerHTML = '';
  ranked.forEach(([id, score]) => {
    const n = sim.nodes.get(id);
    const li = document.createElement('li');
    li.innerHTML = `<span class="rk-name">${n.name}</span><span class="rk-score">${score.toFixed(1)}</span>`;
    list.appendChild(li);
  });
}

function renderLog() {
  const list = document.getElementById('logList');
  list.innerHTML = '';
  sim.log.slice(0, 30).forEach(entry => {
    const div = document.createElement('div');
    div.className = entry.cls;
    div.textContent = `[t${entry.tick}] ${entry.msg}`;
    list.appendChild(div);
  });
}

function renderDetail() {
  const empty = document.getElementById('detailEmpty');
  const body = document.getElementById('detailBody');
  if (selectedId === null || !sim.nodes.has(selectedId)) {
    empty.hidden = false; body.hidden = true; return;
  }
  empty.hidden = true; body.hidden = false;
  const n = sim.nodes.get(selectedId);

  document.getElementById('dName').textContent = n.name;
  const statusEl = document.getElementById('dStatus');
  statusEl.textContent = n.status;
  statusEl.style.color = STATUS_COLOR[n.status];
  statusEl.style.background = STATUS_COLOR[n.status] + '1a';

  document.getElementById('dLoad').textContent = `${sim.currentLoad(n).toFixed(1)} / ${n.boostedCapacity.toFixed(0)} Mbps`;
  document.getElementById('dUtil').textContent = (sim.utilization(n) * 100).toFixed(1) + '%';
  document.getElementById('dUsers').textContent = n.userCount;
  document.getElementById('dCentrality').textContent = (sim.centrality.get(n.id) || 0).toFixed(1);

  const actionBtn = document.getElementById('dAction');
  if (n.status === STATUS.FAILED) {
    actionBtn.textContent = 'Recover this node';
    actionBtn.classList.remove('btn-danger');
  } else {
    actionBtn.textContent = 'Fail this node';
    actionBtn.classList.add('btn-danger');
  }
}

function renderAll() {
  drawGraph();
  drawPulseStrip();
  renderStats();
  renderRankList();
  renderLog();
  renderDetail();
}

/* ---- controls ---- */

// Backend mode: when connected to the Spring Boot REST API, the browser acts as a
// presentation client while C++ netguard_bridge remains the computational source of truth.
// If the backend is not running or opened directly as a file://, it gracefully falls back
// to the zero-dependency in-browser simulator.
let BACKEND_MODE = false;
const BACKEND_API = '/api';
let backendSimulationId = null;

function updateBadge() {
  const badge = document.querySelector('.backend-badge');
  if (!badge) return;
  badge.style.cursor = 'pointer';
  if (BACKEND_MODE) {
    badge.textContent = 'API ● C++ ENGINE (LIVE)';
    badge.style.borderColor = 'rgba(62, 207, 142, 0.7)';
    badge.style.color = '#3ecf8e';
    badge.title = 'Connected to Spring Boot REST API + C++ engine. Click to toggle standalone mode.';
  } else {
    badge.textContent = 'STANDALONE DEMO (CLIENT)';
    badge.style.borderColor = 'rgba(100, 150, 255, 0.5)';
    badge.style.color = '#8ab4f8';
    badge.title = 'Running in browser-only mode. Click to connect to backend.';
  }
}

async function backendJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed (${res.status})`);
  }
  return res.json();
}

async function createBackendSimulation() {
  const data = await backendJson(`${BACKEND_API}/simulations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `NetGuard Session ${new Date().toLocaleTimeString()}` })
  });
  backendSimulationId = data.id;
  const state = await backendJson(`${BACKEND_API}/simulations/${backendSimulationId}/state`);
  applyExportedState(state);
}

async function backendCommand(path) {
  const response = await backendJson(`${BACKEND_API}/simulations/${backendSimulationId}${path}`, {
    method: 'POST'
  });
  applyExportedState(response.state);
  return response.state;
}

async function backendReset() {
  const state = await backendJson(`${BACKEND_API}/simulations/${backendSimulationId}/reset`, { method: 'POST' });
  applyExportedState(state);
}

function showBackendError(err) {
  console.warn('Backend unavailable, falling back to standalone mode:', err);
  const message = err?.message || 'Backend unreachable';
  sim.addLog(`Backend notice: ${message} (using standalone engine)`, 'log-fail');
  BACKEND_MODE = false;
  updateBadge();
  renderAll();
}

document.getElementById('btnStep').addEventListener('click', async () => {
  if (!BACKEND_MODE) {
    sim.step();
    renderAll();
    return;
  }
  try { await backendCommand('/tick?n=1'); renderAll(); }
  catch (err) { showBackendError(err); }
});

document.getElementById('btnPlay').addEventListener('click', (e) => {
  if (autoTimer) {
    clearInterval(autoTimer);
    autoTimer = null;
    e.target.textContent = '▶ Auto-Run';
  } else {
    autoTimer = setInterval(async () => {
      try {
        if (BACKEND_MODE) await backendCommand('/tick?n=1');
        else sim.step();
        renderAll();
      } catch (err) {
        clearInterval(autoTimer); autoTimer = null; e.target.textContent = '▶ Auto-Run';
        showBackendError(err);
      }
    }, 1200);
    e.target.textContent = '⏸ Pause';
  }
});

document.getElementById('btnDisaster').addEventListener('click', async () => {
  const hour = sim.tick % 24;
  try {
    if (BACKEND_MODE) await backendCommand('/disaster?size=3');
    else sim.triggerDisaster(3);
    markPulseEvent(hour);
    renderAll();
  } catch (err) { showBackendError(err); }
});

document.getElementById('btnReset').addEventListener('click', async () => {
  if (autoTimer) { clearInterval(autoTimer); autoTimer = null; document.getElementById('btnPlay').textContent = '▶ Auto-Run'; }
  try {
    pulseEventsEl.innerHTML = '';
    if (BACKEND_MODE) {
      await backendReset();
      selectedId = null;
    } else {
      sim.reset();
      selectedId = null;
    }
    renderAll();
  } catch (err) { showBackendError(err); }
});

document.getElementById('dAction').addEventListener('click', async () => {
  if (selectedId === null) return;
  const n = sim.nodes.get(selectedId);
  const hour = sim.tick % 24;
  try {
    if (n.status === STATUS.FAILED) {
      if (BACKEND_MODE) await backendCommand(`/recover/${selectedId}`);
      else sim.recoverNode(selectedId);
    } else {
      if (BACKEND_MODE) await backendCommand(`/fail/${selectedId}`);
      else sim.failNode(selectedId, 'manual');
      markPulseEvent(hour);
    }
    renderAll();
  } catch (err) { showBackendError(err); }
});

document.getElementById('fileInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      applyExportedState(data);
      renderAll();
    } catch (err) {
      alert('Could not parse that file as NetGuard state JSON.');
    }
  };
  reader.readAsText(file);
document.getElementById('scenarioSelect')?.addEventListener('change', async (e) => {
  const filename = e.target.value;
  if (!filename) return;
  try {
    const res = await fetch(filename);
    if (!res.ok) throw new Error('Status ' + res.status);
    const data = await res.json();
    applyExportedState(data);
    renderAll();
    sim.addLog('Loaded ' + filename + ' from scenario suite', 'log-recover');
  } catch (err) {
    alert('Could not load scenario state file: ' + err.message);
  }
});

// Overlay state exported from the C++ engine (via `export` in the CLI) onto
// the dashboard's own model, so you can also visualize a run computed by
// the "real" engine, not just the in-browser one.
function applyExportedState(data) {
  sim.tick = data.tick ?? sim.tick;
  sim.totalCost = data.totalReroutingCost ?? sim.totalCost;
  sim.totalDropped = data.totalDroppedLoad ?? sim.totalDropped;
  sim.totalDemandSeen = data.totalDemandSeen ?? sim.totalDemandSeen;
  sim.failureEvents = data.failureEvents ?? sim.failureEvents;
  (data.nodes || []).forEach(nd => {
    const n = sim.nodes.get(nd.id);
    if (!n) return;
    n.status = nd.status;
    n.boostedCapacity = nd.capacity;
    n.userCount = nd.users;
    const total = nd.load;
    n.load = { critical: total * 0.15, normal: total * 0.6, low: total * 0.25 };
    sim.centrality.set(nd.id, nd.centrality);
  });
  sim.addLog('Loaded state exported from the C++ engine', 'log-recover');
}

document.querySelector('.backend-badge')?.addEventListener('click', async () => {
  if (!BACKEND_MODE) {
    try {
      await createBackendSimulation();
      BACKEND_MODE = true;
      updateBadge();
      sim.addLog('Connected to Spring Boot backend & C++ engine', 'log-recover');
      renderAll();
    } catch (e) {
      alert('Could not connect to Spring Boot backend. Ensure backend is running at http://localhost:8080.');
    }
  } else {
    BACKEND_MODE = false;
    updateBadge();
    sim.addLog('Switched to Standalone browser demo mode', 'log-recover');
    renderAll();
  }
});

/* ---- init ---- */

initPulseStrip();
if (window.location.protocol.startsWith('http')) {
  fetch(`${BACKEND_API}/health`)
    .then(r => {
      if (r.ok) {
        return createBackendSimulation().then(() => {
          BACKEND_MODE = true;
          updateBadge();
          renderAll();
        });
      }
      throw new Error('Health check non-200');
    })
    .catch(() => {
      BACKEND_MODE = false;
      updateBadge();
      renderAll();
    });
} else {
  BACKEND_MODE = false;
  updateBadge();
  renderAll();
}
