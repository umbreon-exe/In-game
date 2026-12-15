'use strict';

const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  serveClient: true,
  transports: ['websocket', 'polling'],
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e5
});

const PORT = Number(process.env.PORT) || 10000;
const ROUND_SECONDS = 180;
const MAX_PLAYERS = 12;
const TICK_MS = 50;
const WORLD = { width: 3600, height: 2400 };

const MAPS = {
  neon: { id: 'neon', name: 'NEON CITY', mood: 'Midnight metropolis', accent: '#6fe7ff' },
  harbor: { id: 'harbor', name: 'HARBOR DISTRICT', mood: 'The waterfront never sleeps', accent: '#54e3cf' },
  grove: { id: 'grove', name: 'VERDANT GROVE', mood: 'A city reclaimed by nature', accent: '#a5ed8b' }
};

const SKINS = new Set(['rift', 'solar', 'violet', 'mint', 'ember', 'arctic']);
const SKIN_COLORS = {
  rift: '#64e8ff',
  solar: '#ffd36e',
  violet: '#bd8cff',
  mint: '#71f0c1',
  ember: '#ff8b79',
  arctic: '#e8f4ff'
};

const OBJECTS = {
  paper:      { r: 4,  min: 14, mass: 2,  score: 7 },
  can:        { r: 5,  min: 15, mass: 3,  score: 10 },
  cone:       { r: 7,  min: 18, mass: 4,  score: 14 },
  bollard:    { r: 7,  min: 22, mass: 5,  score: 18 },
  bench:      { r: 12, min: 29, mass: 10, score: 34 },
  bin:        { r: 9,  min: 30, mass: 9,  score: 30 },
  lamp:       { r: 9,  min: 34, mass: 11, score: 38 },
  tree:       { r: 15, min: 42, mass: 17, score: 58 },
  fountain:   { r: 19, min: 45, mass: 22, score: 76 },
  playground: { r: 20, min: 48, mass: 24, score: 82 },
  car:        { r: 18, min: 55, mass: 27, score: 94 },
  bus:        { r: 27, min: 73, mass: 43, score: 148 },
  crate:      { r: 12, min: 28, mass: 12, score: 42 },
  container:  { r: 24, min: 70, mass: 44, score: 150 },
  house:      { r: 35, min: 96, mass: 62, score: 205 },
  shop:       { r: 38, min: 110, mass: 72, score: 242 },
  warehouse:  { r: 45, min: 124, mass: 82, score: 280 },
  tower:      { r: 49, min: 138, mass: 96, score: 330 },
  palm:       { r: 14, min: 40, mass: 17, score: 58 },
  boat:       { r: 37, min: 105, mass: 68, score: 230 },
  ship:       { r: 61, min: 158, mass: 135, score: 465 },
  statue:     { r: 18, min: 48, mass: 24, score: 82 }
};

const MAP_LAYOUTS = {
  neon: {
    roads: [
      { x: 0, y: 475, w: 3600, h: 116 }, { x: 0, y: 1160, w: 3600, h: 116 }, { x: 0, y: 1845, w: 3600, h: 116 },
      { x: 575, y: 0, w: 118, h: 2400 }, { x: 1515, y: 0, w: 118, h: 2400 }, { x: 2455, y: 0, w: 118, h: 2400 }, { x: 3335, y: 0, w: 118, h: 2400 }
    ],
    parks: [{ x: 115, y: 665, w: 365, h: 405 }, { x: 2620, y: 1320, w: 600, h: 390 }],
    water: [],
    buildings: [
      [175,155,250,235,'tower'],[790,150,225,230,'shop'],[920,710,240,250,'house'],[1730,150,265,245,'house'],
      [2630,150,265,240,'tower'],[170,1320,245,245,'shop'],[820,1325,250,250,'tower'],[1735,1320,230,250,'shop'],
      [810,2020,255,225,'house'],[1730,2020,240,235,'tower'],[2640,2020,250,235,'house'],[3200,150,210,235,'shop'],
      [3200,710,210,250,'house'],[3200,1325,210,235,'shop'],[170,2025,240,230,'house'],[2640,710,245,245,'house']
    ]
  },
  harbor: {
    roads: [
      { x: 0, y: 555, w: 2760, h: 120 }, { x: 0, y: 1370, w: 2760, h: 120 }, { x: 0, y: 2140, w: 2760, h: 112 },
      { x: 540, y: 0, w: 116, h: 2400 }, { x: 1430, y: 0, w: 116, h: 2400 }, { x: 2350, y: 0, w: 116, h: 2400 }
    ],
    parks: [{ x: 130, y: 1630, w: 320, h: 390 }],
    water: [{ x: 2740, y: 0, w: 860, h: 2400 }],
    buildings: [
      [150,150,290,285,'warehouse'],[760,150,260,265,'shop'],[1640,150,300,285,'warehouse'],
      [150,800,285,265,'warehouse'],[770,800,250,245,'shop'],[1640,800,290,260,'warehouse'],
      [150,1580,270,265,'shop'],[770,1580,275,250,'warehouse'],[1640,1580,300,275,'warehouse'],
      [2520,150,180,260,'warehouse'],[2520,800,180,250,'shop'],[2520,1580,180,260,'warehouse']
    ]
  },
  grove: {
    roads: [
      { x: 0, y: 300, w: 3600, h: 92 }, { x: 0, y: 1155, w: 3600, h: 100 }, { x: 0, y: 2070, w: 3600, h: 92 },
      { x: 680, y: 0, w: 96, h: 2400 }, { x: 1770, y: 0, w: 100, h: 2400 }, { x: 2860, y: 0, w: 96, h: 2400 }
    ],
    parks: [{ x: 860, y: 480, w: 700, h: 570 },{ x: 2050, y: 1320, w: 690, h: 600 },{ x: 120, y: 1320, w: 420, h: 560 }],
    water: [{ x: 1190, y: 635, w: 230, h: 180 },{ x: 2290, y: 1480, w: 230, h: 170 }],
    buildings: [
      [130,80,240,175,'house'],[430,510,190,190,'shop'],[890,90,230,180,'house'],[2050,90,250,180,'shop'],
      [3060,90,230,180,'house'],[120,680,235,195,'house'],[430,850,195,180,'house'],[2030,560,245,185,'house'],
      [3060,610,240,195,'shop'],[130,1910,245,175,'house'],[890,1910,230,175,'house'],[2040,1910,245,175,'house'],
      [3070,1910,225,175,'house'],[3060,1340,235,175,'house']
    ]
  }
};

const instances = new Map();
let instanceCounter = 0;

function seeded(seed) {
  let s = seed >>> 0;
  return function random() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function randomSpawn(random) {
  return { x: 95 + random() * (WORLD.width - 190), y: 95 + random() * (WORLD.height - 190) };
}

function makeWorld(mapId, roundNo) {
  const random = seeded((mapId.charCodeAt(0) * 92821 + roundNo * 7919 + 417) >>> 0);
  const base = MAP_LAYOUTS[mapId];
  const layout = {
    roads: base.roads.map(item => ({ ...item })),
    parks: base.parks.map(item => ({ ...item })),
    water: base.water.map(item => ({ ...item }))
  };
  const objects = [];
  let serial = 0;

  function add(kind, x, y, extra) {
    const meta = OBJECTS[kind];
    if (!meta) return;
    const details = extra || {};
    const w = details.w || meta.r * 2.2;
    const h = details.h || meta.r * 1.75;
    objects.push({
      id: mapId + '-' + roundNo + '-' + (++serial),
      kind, x: clamp(x, 35, WORLD.width - 35), y: clamp(y, 35, WORLD.height - 35),
      r: meta.r, minRadius: meta.min, mass: meta.mass, score: meta.score,
      w, h, angle: details.angle || 0,
      shade: details.shade || Math.floor(random() * 4),
      variant: details.variant || 0
    });
  }

  base.buildings.forEach((b, i) => {
    const [x,y,w,h,kind] = b;
    add(kind, x + w / 2, y + h / 2, { w, h, shade: i % 4, variant: i % 3 });
  });

  function inWater(x, y) {
    return base.water.some(a => x > a.x - 20 && x < a.x + a.w + 20 && y > a.y - 20 && y < a.y + a.h + 20);
  }

  function inBuilding(x, y, margin) {
    return base.buildings.some(b => x > b[0] - margin && x < b[0] + b[2] + margin && y > b[1] - margin && y < b[1] + b[3] + margin);
  }

  function safePoint(margin) {
    for (let i = 0; i < 50; i++) {
      const p = randomSpawn(random);
      if (!inWater(p.x, p.y) && !inBuilding(p.x, p.y, margin)) return p;
    }
    return randomSpawn(random);
  }

  base.parks.forEach((park, index) => {
    const count = 18 + Math.floor(random() * 8);
    for (let i = 0; i < count; i++) {
      const x = park.x + 35 + random() * (park.w - 70);
      const y = park.y + 35 + random() * (park.h - 70);
      if (random() < 0.63) add(mapId === 'harbor' ? 'palm' : 'tree', x, y);
      else add('bench', x, y);
    }
    if (index === 0 || mapId === 'neon') {
      add('fountain', park.x + park.w * 0.52, park.y + park.h * 0.52);
      add('playground', park.x + park.w * 0.23, park.y + park.h * 0.72);
    }
  });

  const smallKinds = ['paper','paper','paper','can','can','cone','cone','bollard'];
  for (let i = 0; i < 135; i++) {
    const p = safePoint(38);
    add(smallKinds[Math.floor(random() * smallKinds.length)], p.x, p.y);
  }
  for (let i = 0; i < 42; i++) {
    const p = safePoint(45);
    add(random() < 0.52 ? 'bin' : 'bench', p.x, p.y);
  }
  for (let i = 0; i < 30; i++) {
    const p = safePoint(40);
    add('lamp', p.x, p.y);
  }
  for (let i = 0; i < 32; i++) {
    const p = safePoint(40);
    add(mapId === 'harbor' ? 'palm' : 'tree', p.x, p.y);
  }

  const carLanes = mapId === 'harbor'
    ? [{ y: 500, x1: 80, x2: 2670, horizontal: true },{ y: 1320, x1: 80, x2: 2670, horizontal: true }]
    : [{ y: 420, x1: 80, x2: 3520, horizontal: true },{ y: 1105, x1: 80, x2: 3520, horizontal: true },{ y: 1790, x1: 80, x2: 3520, horizontal: true }];
  carLanes.forEach((lane, li) => {
    for (let i = 0; i < 7; i++) {
      const x = lane.x1 + 130 + i * ((lane.x2 - lane.x1 - 260) / 7);
      add(i === 3 && li === 0 ? 'bus' : 'car', x, lane.y + (i % 2 ? 31 : -31), { angle: 0, w: i === 3 && li === 0 ? 72 : 54, h: i === 3 && li === 0 ? 30 : 27, shade: i % 4 });
    }
  });

  if (mapId === 'harbor') {
    for (let i = 0; i < 18; i++) {
      const x = 2780 + random() * 740;
      const y = 110 + random() * 2180;
      add('container', x, y, { w: 78, h: 35, angle: random() < 0.5 ? 0 : Math.PI / 2, shade: i % 4 });
    }
    add('ship', 3210, 570, { w: 390, h: 105, angle: 0 });
    add('boat', 2990, 1770, { w: 125, h: 52, angle: 0 });
    add('boat', 3420, 1300, { w: 112, h: 45, angle: 0 });
    for (let i = 0; i < 8; i++) add('crate', 2500 + random() * 180, 680 + random() * 570);
  } else if (mapId === 'grove') {
    add('statue', 1190, 930);
    add('fountain', 2380, 1600);
    for (let i = 0; i < 10; i++) {
      const p = safePoint(35);
      add('tree', p.x, p.y);
    }
  } else {
    add('statue', 3000, 1030);
    add('fountain', 455, 870);
  }

  return { layout, objects };
}

function radiusFor(mass) {
  return Math.min(178, 18 + Math.sqrt(Math.max(0, mass)) * 1.78);
}

function safeName(value) {
  const cleaned = String(value || 'Rift Runner')
    .replace(/[^\p{L}\p{N} _.-]/gu, '')
    .trim()
    .slice(0, 14);
  return cleaned || 'Rift Runner';
}

function safeSkin(value) {
  return SKINS.has(value) ? value : 'rift';
}

function playerSnapshot(player) {
  return {
    id: player.id, nickname: player.nickname, x: player.x, y: player.y,
    radius: radiusFor(player.mass), mass: player.mass, score: player.score,
    skin: player.skin, color: SKIN_COLORS[player.skin], energy: player.energy,
    elims: player.elims, invulnerable: player.invulnerableUntil > Date.now()
  };
}

function scoreboard(instance) {
  return Array.from(instance.players.values())
    .sort((a, b) => b.score - a.score)
    .map((p, index) => ({
      id: p.id, nickname: p.nickname, score: p.score,
      radius: radiusFor(p.mass), skin: p.skin, color: SKIN_COLORS[p.skin],
      elims: p.elims, rank: index + 1
    }));
}

function worldPayload(instance) {
  return {
    map: MAPS[instance.mapId], world: WORLD, layout: instance.world.layout,
    objects: Array.from(instance.objects.values()),
    players: Array.from(instance.players.values()).map(playerSnapshot),
    status: instance.status, round: instance.roundNo,
    timeLeft: instance.status === 'playing' ? Math.max(0, Math.ceil((instance.endsAt - Date.now()) / 1000)) : 0,
    leaderboard: scoreboard(instance), online: instance.players.size
  };
}

function createInstance(mapId) {
  const index = ++instanceCounter;
  const instance = {
    id: mapId + '-' + index, mapId, players: new Map(), objects: new Map(),
    status: 'waiting', roundNo: 0, endsAt: 0, lastTick: Date.now(),
    world: { layout: MAP_LAYOUTS[mapId] }, createdAt: Date.now(), finishTimer: null
  };
  instances.set(instance.id, instance);
  return instance;
}

function chooseInstance(mapId) {
  for (const instance of instances.values()) {
    if (instance.mapId === mapId && instance.players.size < MAX_PLAYERS && instance.status !== 'finished') return instance;
  }
  return createInstance(mapId);
}

function startRound(instance) {
  if (!instance.players.size) return;
  if (instance.finishTimer) clearTimeout(instance.finishTimer);
  instance.finishTimer = null;
  instance.roundNo += 1;
  instance.status = 'playing';
  instance.world = makeWorld(instance.mapId, instance.roundNo);
  instance.objects = new Map(instance.world.objects.map(item => [item.id, item]));
  const now = Date.now();
  instance.endsAt = now + ROUND_SECONDS * 1000;
  instance.lastTick = now;
  let index = 0;
  for (const player of instance.players.values()) {
    const spawn = spawnPoint(instance, index++);
    player.x = spawn.x; player.y = spawn.y;
    player.mass = 0; player.score = 0; player.elims = 0;
    player.energy = 100; player.input = { x: 0, y: 0, boost: false };
    player.respawnAt = 0; player.invulnerableUntil = now + 2500;
    player.lastEatAt = 0; player.lastHitAt = 0;
  }
  io.to(instance.id).emit('world:init', worldPayload(instance));
}

function spawnPoint(instance, index) {
  const seed = instance.roundNo * 23 + index * 71 + instance.id.length * 17;
  const x = 250 + (seed * 137) % 3100;
  const y = 180 + (seed * 89) % 2020;
  return { x, y };
}

function finishRound(instance) {
  if (instance.status !== 'playing') return;
  instance.status = 'finished';
  const results = scoreboard(instance);
  io.to(instance.id).emit('round:over', {
    round: instance.roundNo, map: MAPS[instance.mapId], results,
    winner: results[0] || null
  });
  instance.finishTimer = setTimeout(() => {
    if (instance.players.size) startRound(instance);
    else instances.delete(instance.id);
  }, 11000);
  if (instance.finishTimer.unref) instance.finishTimer.unref();
}

function removePlayer(socket, instance, reason) {
  if (!instance || !instance.players.has(socket.id)) return;
  instance.players.delete(socket.id);
  socket.leave(instance.id);
  socket.data.instanceId = null;
  io.to(instance.id).emit('player:left', { id: socket.id, reason: reason || 'left', online: instance.players.size });
  if (!instance.players.size) {
    if (instance.finishTimer) clearTimeout(instance.finishTimer);
    instances.delete(instance.id);
  }
}

function updateStats() {
  const counts = { neon: 0, harbor: 0, grove: 0, total: 0 };
  for (const instance of instances.values()) {
    counts[instance.mapId] += instance.players.size;
    counts.total += instance.players.size;
  }
  io.emit('server:stats', counts);
}

app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.get('/health', (req, res) => res.status(200).json({ ok: true, game: 'RIFT.IO', players: Array.from(instances.values()).reduce((sum, item) => sum + item.players.size, 0) }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

io.on('connection', socket => {
  socket.emit('server:stats', collectStats());

  socket.on('match:join', (payload, acknowledge) => {
    if (socket.data.instanceId) removePlayer(socket, instances.get(socket.data.instanceId), 'changed-room');
    const mapId = payload && MAPS[payload.mapId] ? payload.mapId : 'neon';
    const instance = chooseInstance(mapId);
    const spawn = spawnPoint(instance, instance.players.size);
    const player = {
      id: socket.id, nickname: safeName(payload && payload.nickname),
      skin: safeSkin(payload && payload.skin),
      x: spawn.x, y: spawn.y, mass: 0, score: 0, energy: 100, elims: 0,
      input: { x: 0, y: 0, boost: false }, respawnAt: 0,
      invulnerableUntil: Date.now() + 2500, lastEatAt: 0, lastHitAt: 0,
      lastInputAt: 0
    };
    instance.players.set(socket.id, player);
    socket.data.instanceId = instance.id;
    socket.join(instance.id);
    if (instance.status === 'waiting') startRound(instance);
    else socket.emit('world:init', worldPayload(instance));
    if (typeof acknowledge === 'function') acknowledge({ ok: true, room: instance.id, map: MAPS[mapId] });
    io.to(instance.id).emit('players:count', { online: instance.players.size, max: MAX_PLAYERS });
    updateStats();
  });

  socket.on('player:input', input => {
    const instance = socket.data.instanceId && instances.get(socket.data.instanceId);
    if (!instance || instance.status !== 'playing') return;
    const player = instance.players.get(socket.id);
    if (!player) return;
    const now = Date.now();
    if (now - player.lastInputAt < 25) return;
    player.lastInputAt = now;
    const x = Number(input && input.x) || 0;
    const y = Number(input && input.y) || 0;
    const length = Math.hypot(x, y);
    player.input = {
      x: length > 1 ? x / length : clamp(x, -1, 1),
      y: length > 1 ? y / length : clamp(y, -1, 1),
      boost: !!(input && input.boost)
    };
  });

  socket.on('player:rename', value => {
    const instance = socket.data.instanceId && instances.get(socket.data.instanceId);
    const player = instance && instance.players.get(socket.id);
    if (player) player.nickname = safeName(value);
  });

  socket.on('match:leave', () => {
    const instance = socket.data.instanceId && instances.get(socket.data.instanceId);
    removePlayer(socket, instance, 'left');
    updateStats();
  });

  socket.on('disconnect', () => {
    const instance = socket.data.instanceId && instances.get(socket.data.instanceId);
    removePlayer(socket, instance, 'connection-lost');
    updateStats();
  });
});

function collectStats() {
  const counts = { neon: 0, harbor: 0, grove: 0, total: 0 };
  for (const instance of instances.values()) {
    counts[instance.mapId] += instance.players.size;
    counts.total += instance.players.size;
  }
  return counts;
}

function simulate(instance, now) {
  if (instance.status !== 'playing') return;
  if (now >= instance.endsAt) {
    finishRound(instance);
    return;
  }
  const dt = clamp((now - instance.lastTick) / 1000, 0.01, 0.08);
  instance.lastTick = now;
  const players = Array.from(instance.players.values());

  for (const player of players) {
    if (player.respawnAt && now >= player.respawnAt) {
      const spawn = spawnPoint(instance, Math.floor(Math.random() * 11) + players.indexOf(player));
      player.x = spawn.x; player.y = spawn.y;
      player.mass = Math.floor(player.mass * 0.18);
      player.energy = 100;
      player.respawnAt = 0;
      player.invulnerableUntil = now + 2600;
      io.to(instance.id).emit('player:respawn', { id: player.id, x: player.x, y: player.y });
    }
    if (player.respawnAt) continue;

    const input = player.input;
    const radius = radiusFor(player.mass);
    const boosting = input.boost && player.energy > 1;
    if (boosting) player.energy = Math.max(0, player.energy - 24 * dt);
    else player.energy = Math.min(100, player.energy + 16 * dt);
    const speed = clamp(292 - radius * 0.78, 150, 292) * (boosting ? 1.48 : 1);
    player.x = clamp(player.x + input.x * speed * dt, radius, WORLD.width - radius);
    player.y = clamp(player.y + input.y * speed * dt, radius, WORLD.height - radius);

    if (now < player.invulnerableUntil) continue;
    if (now - player.lastEatAt > 70) {
      for (const [objectId, object] of instance.objects) {
        if (radius < object.minRadius) continue;
        const dx = player.x - object.x;
        const dy = player.y - object.y;
        const reach = radius * 0.72 + object.r * 0.34;
        if (dx * dx + dy * dy <= reach * reach) {
          instance.objects.delete(objectId);
          player.mass += object.mass;
          player.score += object.score;
          player.lastEatAt = now;
          io.to(instance.id).emit('object:remove', [objectId]);
        }
      }
    }
  }

  for (let i = 0; i < players.length; i++) {
    const hunter = players[i];
    if (hunter.respawnAt || now < hunter.invulnerableUntil || now - hunter.lastHitAt < 800) continue;
    for (let j = 0; j < players.length; j++) {
      if (i === j) continue;
      const target = players[j];
      if (target.respawnAt || now < target.invulnerableUntil) continue;
      const hunterRadius = radiusFor(hunter.mass);
      const targetRadius = radiusFor(target.mass);
      if (hunterRadius < targetRadius * 1.2) continue;
      const dx = hunter.x - target.x;
      const dy = hunter.y - target.y;
      const reach = hunterRadius * 0.68;
      if (dx * dx + dy * dy <= reach * reach) {
        hunter.mass += Math.max(12, Math.floor(target.mass * 0.42));
        hunter.score += 110 + Math.floor(target.score * 0.22);
        hunter.elims += 1;
        hunter.lastHitAt = now;
        target.mass = Math.floor(target.mass * 0.18);
        target.energy = 50;
        target.respawnAt = now + 1700;
        target.input = { x: 0, y: 0, boost: false };
        io.to(instance.id).emit('player:eaten', { hunter: hunter.id, target: target.id });
        break;
      }
    }
  }

  io.to(instance.id).emit('state', {
    players: players.map(playerSnapshot),
    timeLeft: Math.max(0, Math.ceil((instance.endsAt - now) / 1000)),
    online: instance.players.size,
    leaderboard: scoreboard(instance),
    round: instance.roundNo
  });
}

setInterval(() => {
  const now = Date.now();
  for (const instance of instances.values()) simulate(instance, now);
}, TICK_MS);

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log('RIFT.IO server listening on port ' + PORT);
});

function shutdown() {
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 8000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
