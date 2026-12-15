(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const STORAGE_KEY = 'rift-io-profile-v1';
  const MAPS = {
    neon: { name: 'NEON CITY', ground: '#182b35', road: '#26323a', park: '#294b42', water: '#163c4d', line: '#d8b86b' },
    harbor: { name: 'HARBOR DISTRICT', ground: '#25343a', road: '#344047', park: '#315345', water: '#174d5f', line: '#d8ba83' },
    grove: { name: 'VERDANT GROVE', ground: '#31483d', road: '#465247', park: '#3e664a', water: '#32717a', line: '#e1d3a6' }
  };
  const SKINS = [
    { id: 'rift', name: 'Rift Core', color: '#64e8ff', level: 1 },
    { id: 'solar', name: 'Solar Flare', color: '#ffd36e', level: 2 },
    { id: 'violet', name: 'Purple Haze', color: '#bd8cff', level: 3 },
    { id: 'mint', name: 'Mint Pulse', color: '#71f0c1', level: 4 },
    { id: 'ember', name: 'Ember', color: '#ff8b79', level: 6 },
    { id: 'arctic', name: 'Arctic', color: '#e8f4ff', level: 9 }
  ];
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const levelFor = (xp) => 1 + Math.floor(Math.max(0, xp) / 1500);
  const xpInLevel = (xp) => Math.max(0, xp) % 1500;
  const formatScore = (n) => Math.max(0, Math.floor(n || 0)).toLocaleString('de-DE');

  function loadProfile() {
    const defaults = {
      nickname: 'Rift Runner', xp: 0, matches: 0, wins: 0, bestScore: 0,
      totalScore: 0, selectedSkin: 'rift', sound: true, quality: 'high'
    };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return { ...defaults, ...saved, nickname: String(saved.nickname || defaults.nickname).slice(0, 14) };
    } catch (error) {
      return defaults;
    }
  }

  let profile = loadProfile();
  let selectedMap = 'neon';
  let socket = null;
  let pendingJoin = false;
  let inMatch = false;
  let myId = null;
  let currentWorld = null;
  let players = new Map();
  let objects = new Map();
  let animationFrame = 0;
  let lastInputSent = 0;
  let toastTimer = 0;
  let resultTimer = 0;
  let resultCountdown = 11;
  let lastProcessedRound = null;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let pixelRatio = 1;
  let camera = { x: 1800, y: 1200, zoom: 1 };
  let mouseActive = false;
  let mouseVector = { x: 0, y: 0 };
  let joystickPointer = null;
  let joystickVector = { x: 0, y: 0 };
  let mobileBoosting = false;
  const keys = new Set();

  const mainMenu = $('#main-menu');
  const gameScreen = $('#game-screen');
  const canvas = $('#game-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const minimap = $('#minimap');
  const miniCtx = minimap.getContext('2d');

  function saveProfile() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(profile)); } catch (error) {}
    updateMenuProfile();
  }

  function currentLevel() { return levelFor(profile.xp); }
  function isSkinUnlocked(skin) { return currentLevel() >= skin.level; }
  function currentSkin() { return SKINS.find(s => s.id === profile.selectedSkin) || SKINS[0]; }

  function updateMenuProfile() {
    $('#menu-player-name').textContent = profile.nickname;
    $('#menu-level').textContent = String(currentLevel()).padStart(2, '0');
    $('#menu-wins').textContent = formatScore(profile.wins);
    $('#menu-best').textContent = formatScore(profile.bestScore);
    $('#menu-player-orb').style.background = 'radial-gradient(circle,#11192a 0 37%,' + currentSkin().color + ' 44%,#9d8aff 58%,#14213a 72%)';
    $('#menu-player-orb').style.boxShadow = '0 0 13px ' + currentSkin().color + '77';
  }

  function showToast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
  }

  function showGameToast(message) {
    const el = $('#game-toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(el._toastTimer);
    el._toastTimer = setTimeout(() => el.classList.remove('show'), 1650);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
  }

  function openModal(panel) {
    const modal = $('#modal-content');
    $$('.nav-link').forEach(button => button.classList.toggle('active', button.dataset.panel === panel));
    let markup = '';
    if (panel === 'locker') {
      markup = '<div class="modal-kicker">RIFT CUSTOMIZATION</div><h2 class="modal-title" id="modal-title">Choose your core.</h2><p class="modal-subtitle">Your portal is your signature. Earn XP in matches to unlock new energy colors. Your selection is saved on this device.</p><div class="skin-grid">' +
        SKINS.map(skin => {
          const unlocked = isSkinUnlocked(skin);
          return '<button class="skin-option ' + (profile.selectedSkin === skin.id ? 'active ' : '') + (!unlocked ? 'locked' : '') + '" data-skin="' + skin.id + '" ' + (!unlocked ? 'disabled' : '') + '><span class="skin-swatch" style="--skin:' + skin.color + '"></span><span><b>' + skin.name + '</b><small>' + (unlocked ? 'UNLOCKED' : 'LEVEL ' + String(skin.level).padStart(2, '0')) + '</small></span></button>';
        }).join('') +
        '</div><div class="xp-track"><i style="width:' + (xpInLevel(profile.xp) / 1500 * 100) + '%"></i></div><p class="modal-subtitle" style="margin:8px 0 0">LEVEL ' + currentLevel() + ' · ' + formatScore(xpInLevel(profile.xp)) + ' / 1,500 XP</p>';
    } else if (panel === 'profile') {
      markup = '<div class="modal-kicker">PLAYER DOSSIER</div><h2 class="modal-title" id="modal-title">' + escapeHtml(profile.nickname) + '</h2><p class="modal-subtitle">Your match history and progress are stored locally in this browser.</p><label class="field-label" for="profile-name">CALLSIGN</label><input id="profile-name" class="text-input" maxlength="14" value="' + escapeHtml(profile.nickname) + '"><div class="profile-grid"><div class="profile-stat"><small>PLAYER LEVEL</small><strong>' + String(currentLevel()).padStart(2, '0') + '</strong></div><div class="profile-stat"><small>VICTORIES</small><strong>' + formatScore(profile.wins) + '</strong></div><div class="profile-stat"><small>MATCHES PLAYED</small><strong>' + formatScore(profile.matches) + '</strong></div><div class="profile-stat"><small>BEST SCORE</small><strong>' + formatScore(profile.bestScore) + '</strong></div></div><div class="xp-track"><i style="width:' + (xpInLevel(profile.xp) / 1500 * 100) + '%"></i></div><p class="modal-subtitle" style="margin:8px 0 12px">' + formatScore(xpInLevel(profile.xp)) + ' / 1,500 XP TO NEXT LEVEL</p><button class="primary-button modal-primary" id="save-profile">SAVE CALLSIGN <span>→</span></button>';
    } else if (panel === 'settings') {
      markup = '<div class="modal-kicker">SYSTEM PREFERENCES</div><h2 class="modal-title" id="modal-title">Make it yours.</h2><p class="modal-subtitle">These preferences are saved on this device.</p><div class="setting-row"><span><b>Sound effects</b><small>Portal and collection feedback</small></span><button class="toggle ' + (profile.sound ? 'on' : '') + '" id="sound-toggle" aria-label="Toggle sound"></button></div><div class="setting-row"><span><b>Visual quality</b><small>Adjust glow and detail effects</small></span><select id="quality-select" class="quality-select"><option value="high" ' + (profile.quality === 'high' ? 'selected' : '') + '>High</option><option value="standard" ' + (profile.quality === 'standard' ? 'selected' : '') + '>Standard</option><option value="low" ' + (profile.quality === 'low' ? 'selected' : '') + '>Low</option></select></div><div class="setting-row"><span><b>Display</b><small>Toggle fullscreen in the arena</small></span><button class="secondary-button" id="modal-fullscreen" style="padding:0 12px;min-height:32px">FULLSCREEN ↗</button></div>';
    } else {
      markup = '<div class="modal-kicker">FIELD GUIDE / 001</div><h2 class="modal-title" id="modal-title">How to bend the city.</h2><p class="modal-subtitle">Start small. Keep moving. The more matter you absorb, the larger your rift becomes.</p><div class="help-list"><div class="help-item"><span class="help-icon">WASD</span><span><b>Move around</b><br>Use W A S D or the arrow keys. On touchscreens, drag the joystick.</span></div><div class="help-item"><span class="help-icon">EAT</span><span><b>Absorb objects</b><br>Move close to objects that are small enough for your current portal size.</span></div><div class="help-item"><span class="help-icon">⇧</span><span><b>Rift Surge</b><br>Hold Shift or Space for a burst of speed. Energy recharges automatically.</span></div><div class="help-item"><span class="help-icon">VS</span><span><b>Challenge other players</b><br>A larger rift can absorb a smaller rival. Watch the live ranking and protect your lead.</span></div><div class="help-item"><span class="help-icon">03</span><span><b>Win the round</b><br>Each round lasts three minutes. The highest score at the end takes the win.</span></div></div>';
    }
    modal.innerHTML = markup;
    $('#modal-layer').hidden = false;

    if (panel === 'locker') {
      $$('[data-skin]').forEach(button => button.addEventListener('click', () => {
        profile.selectedSkin = button.dataset.skin;
        saveProfile();
        openModal('locker');
        playTone(480, 0.06);
      }));
    }
    if (panel === 'profile') {
      $('#save-profile').addEventListener('click', () => {
        profile.nickname = ($('#profile-name').value.trim() || 'Rift Runner').slice(0, 14);
        saveProfile();
        if (socket && socket.connected && inMatch) socket.emit('player:rename', profile.nickname);
        openModal('profile');
        showToast('Callsign updated.');
      });
    }
    if (panel === 'settings') {
      $('#sound-toggle').addEventListener('click', () => {
        profile.sound = !profile.sound;
        saveProfile();
        openModal('settings');
        if (profile.sound) playTone(520, 0.07);
      });
      $('#quality-select').addEventListener('change', (event) => {
        profile.quality = event.target.value;
        saveProfile();
        showToast('Visual quality: ' + profile.quality.toUpperCase());
      });
      $('#modal-fullscreen').addEventListener('click', toggleFullscreen);
    }
  }

  function closeModal() {
    $('#modal-layer').hidden = true;
    $$('.nav-link').forEach(button => button.classList.toggle('active', button.dataset.panel === 'play'));
  }

  function playTone(frequency, duration) {
    if (!profile.sound) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const audio = playTone.context || (playTone.context = new AudioContext());
      if (audio.state === 'suspended') audio.resume();
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, audio.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(90, frequency * 0.72), audio.currentTime + duration);
      gain.gain.setValueAtTime(0.055, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
      oscillator.connect(gain); gain.connect(audio.destination);
      oscillator.start(); oscillator.stop(audio.currentTime + duration);
    } catch (error) {}
  }

  function setSelectedMap(mapId) {
    if (!MAPS[mapId]) return;
    selectedMap = mapId;
    $$('.map-card').forEach(card => {
      const active = card.dataset.map === mapId;
      card.classList.toggle('selected', active);
      card.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function initSocket() {
    if (socket) return;
    if (typeof window.io !== 'function') {
      showToast('Multiplayer connection could not load. Refresh the page.');
      return;
    }
    socket = window.io({ autoConnect: false, transports: ['websocket', 'polling'] });
    socket.on('connect', () => {
      myId = socket.id;
      if (pendingJoin) emitJoin();
    });
    socket.on('connect_error', () => {
      showToast('Server connection issue. Trying again...');
    });
    socket.on('disconnect', () => {
      if (inMatch) showGameToast('Connection lost — reconnecting...');
    });
    socket.on('server:stats', stats => {
      $('#global-online').textContent = formatScore(stats.total);
    });
    socket.on('world:init', data => {
      currentWorld = data;
      myId = socket.id;
      players = new Map((data.players || []).map(player => [player.id, player]));
      objects = new Map((data.objects || []).map(item => [item.id, item]));
      inMatch = true;
      pendingJoin = false;
      mainMenu.hidden = true;
      gameScreen.hidden = false;
      $('#round-overlay').hidden = data.status !== 'finished';
      $('#pause-overlay').hidden = true;
      $('#hud-map-name').textContent = data.map.name;
      updateHud({ players: data.players, leaderboard: data.leaderboard, timeLeft: data.timeLeft, online: data.online });
      resizeCanvases();
      if (!animationFrame) animationFrame = requestAnimationFrame(renderFrame);
    });
    socket.on('state', data => {
      if (!currentWorld) return;
      players = new Map((data.players || []).map(player => [player.id, player]));
      updateHud(data);
    });
    socket.on('object:remove', ids => {
      ids.forEach(id => objects.delete(id));
    });
    socket.on('players:count', data => {
      $('#hud-online').textContent = data.online;
    });
    socket.on('player:left', data => {
      players.delete(data.id);
      if (data.id !== myId) showGameToast('A rift left the arena.');
    });
    socket.on('player:eaten', data => {
      if (data.target === myId) showGameToast('Your rift was absorbed. Regroup!');
      else if (data.hunter === myId) {
        showGameToast('Rival absorbed · mass acquired');
        playTone(190, 0.17);
      }
    });
    socket.on('player:respawn', data => {
      if (data.id === myId) showGameToast('Rift re-stabilized.');
    });
    socket.on('round:over', showRoundResults);
  }

  function emitJoin() {
    if (!socket || !socket.connected || !pendingJoin) return;
    socket.emit('match:join', {
      mapId: selectedMap,
      nickname: profile.nickname,
      skin: profile.selectedSkin
    }, response => {
      if (!response || !response.ok) {
        pendingJoin = false;
        showToast('Could not join this arena. Please try again.');
        return;
      }
    });
  }

  function joinMatch() {
    closeModal();
    initSocket();
    if (!socket) return;
    pendingJoin = true;
    mainMenu.hidden = true;
    gameScreen.hidden = false;
    $('#round-overlay').hidden = true;
    $('#pause-overlay').hidden = true;
    $('#hud-map-name').textContent = MAPS[selectedMap].name;
    showGameToast('Connecting to ' + MAPS[selectedMap].name + '...');
    if (socket.connected) emitJoin();
    else socket.connect();
  }

  function leaveMatch() {
    pendingJoin = false;
    inMatch = false;
    if (socket) {
      if (socket.connected) socket.emit('match:leave');
      socket.disconnect();
    }
    currentWorld = null;
    players.clear();
    objects.clear();
    keys.clear();
    joystickVector = { x: 0, y: 0 };
    mobileBoosting = false;
    mouseActive = false;
    $('#round-overlay').hidden = true;
    $('#pause-overlay').hidden = true;
    gameScreen.hidden = true;
    mainMenu.hidden = false;
    closeModal();
    updateMenuProfile();
    if (animationFrame) {
      cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    }
  }

  function showRoundResults(data) {
    if (!data) return;
    const myResult = (data.results || []).find(item => item.id === myId);
    if (lastProcessedRound !== data.round) {
      lastProcessedRound = data.round;
      profile.matches += 1;
      const myScore = myResult ? myResult.score : 0;
      profile.totalScore += myScore;
      profile.bestScore = Math.max(profile.bestScore, myScore);
      if (data.winner && data.winner.id === myId) profile.wins += 1;
      const earnedXp = Math.max(70, Math.floor(myScore * 0.38) + (data.winner && data.winner.id === myId ? 160 : 0));
      profile.xp += earnedXp;
      saveProfile();
      showToast('+' + formatScore(earnedXp) + ' XP earned');
    }
    const winner = data.winner;
    $('#round-winner').innerHTML = winner
      ? '<span style="font-size:17px">✦</span><span><b>' + escapeHtml(winner.nickname) + '</b> takes the round · ' + formatScore(winner.score) + ' pts</span>'
      : '<span>No winner this time. The arena is quiet.</span>';
    $('#round-results').innerHTML = (data.results || []).slice(0, 5).map((player, index) =>
      '<div class="result-line ' + (player.id === myId ? 'me' : '') + '"><span>' + (index + 1) + '. ' + escapeHtml(player.nickname) + (player.id === myId ? ' (YOU)' : '') + '</span><b>' + formatScore(player.score) + '</b></div>'
    ).join('') || '<div class="result-line">No score recorded.</div>';
    $('#round-overlay').hidden = false;
    resultCountdown = 11;
    $('#next-round-count').textContent = resultCountdown;
    clearInterval(resultTimer);
    resultTimer = setInterval(() => {
      resultCountdown = Math.max(0, resultCountdown - 1);
      $('#next-round-count').textContent = resultCountdown;
      if (resultCountdown === 0) clearInterval(resultTimer);
    }, 1000);
  }

  function updateHud(data) {
    const mine = players.get(myId);
    const seconds = Math.max(0, data.timeLeft || 0);
    const minutes = Math.floor(seconds / 60);
    $('#timer-value').textContent = String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    $('#timer-fill').style.width = (seconds / 180 * 100) + '%';
    $('#hud-online').textContent = data.online || players.size || 1;
    if (mine) {
      const rank = (data.leaderboard || []).findIndex(player => player.id === myId) + 1;
      $('#hud-score').textContent = formatScore(mine.score);
      $('#hud-mass').textContent = String(Math.round(mine.radius));
      $('#hud-rank').textContent = rank ? '#' + rank + ' IN ARENA' : 'IN ARENA';
      $('#mass-fill').style.width = clamp(mine.radius / 178 * 100, 4, 100) + '%';
      $('#boost-fill').style.width = clamp(mine.energy, 0, 100) + '%';
    }
    const ranking = data.leaderboard || [];
    $('#leaderboard-list').innerHTML = ranking.length ? ranking.slice(0, 6).map((player, index) =>
      '<li class="' + (player.id === myId ? 'me' : '') + '"><span class="rank-number">' + (index + 1).toString().padStart(2, '0') + '</span><span class="rank-name">' + escapeHtml(player.nickname) + '</span><span class="rank-score">' + formatScore(player.score) + '</span></li>'
    ).join('') : '<li class="leader-empty">Finding rivals...</li>';
  }

  function inputVector() {
    let x = 0, y = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
    if (x || y) {
      const length = Math.hypot(x, y);
      x /= length; y /= length;
    } else if (Math.hypot(joystickVector.x, joystickVector.y) > 0.08) {
      x = joystickVector.x; y = joystickVector.y;
    } else if (mouseActive) {
      x = mouseVector.x; y = mouseVector.y;
    }
    return {
      x, y,
      boost: keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space') || mobileBoosting
    };
  }

  function sendInput(time) {
    if (!socket || !socket.connected || !inMatch || time - lastInputSent < 45) return;
    lastInputSent = time;
    socket.emit('player:input', inputVector());
  }

  function resizeCanvases() {
    if (!canvas || !ctx) return;
    const rect = gameScreen.getBoundingClientRect();
    canvasWidth = Math.max(1, rect.width);
    canvasHeight = Math.max(1, rect.height);
    pixelRatio = profile.quality === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, profile.quality === 'standard' ? 1.35 : 2);
    canvas.width = Math.round(canvasWidth * pixelRatio);
    canvas.height = Math.round(canvasHeight * pixelRatio);
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  function roundedRect(context, x, y, width, height, radius) {
    const r = Math.min(radius || 0, Math.abs(width) / 2, Math.abs(height) / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function drawWorld(context, world) {
    const colors = MAPS[world.map.id] || MAPS.neon;
    context.fillStyle = colors.ground;
    context.fillRect(0, 0, world.world.width, world.world.height);
    context.save();
    context.globalAlpha = 0.13;
    context.strokeStyle = '#b7d4be';
    context.lineWidth = 1;
    for (let x = 0; x <= world.world.width; x += 80) {
      context.beginPath(); context.moveTo(x, 0); context.lineTo(x, world.world.height); context.stroke();
    }
    for (let y = 0; y <= world.world.height; y += 80) {
      context.beginPath(); context.moveTo(0, y); context.lineTo(world.world.width, y); context.stroke();
    }
    context.restore();

    (world.layout.water || []).forEach(area => {
      context.fillStyle = colors.water;
      context.fillRect(area.x, area.y, area.w, area.h);
      context.save();
      context.beginPath(); context.rect(area.x, area.y, area.w, area.h); context.clip();
      context.strokeStyle = 'rgba(147,224,225,.19)';
      context.lineWidth = 2;
      for (let y = area.y + 16; y < area.y + area.h; y += 36) {
        context.beginPath();
        for (let x = area.x - 20; x < area.x + area.w + 20; x += 10) {
          const yy = y + Math.sin((x + y) * .012) * 4;
          if (x === area.x - 20) context.moveTo(x, yy); else context.lineTo(x, yy);
        }
        context.stroke();
      }
      context.restore();
    });

    (world.layout.parks || []).forEach((park, index) => {
      context.fillStyle = '#203b32';
      roundedRect(context, park.x - 9, park.y - 9, park.w + 18, park.h + 18, 19);
      context.fill();
      context.fillStyle = colors.park;
      roundedRect(context, park.x, park.y, park.w, park.h, 15);
      context.fill();
      context.strokeStyle = 'rgba(194,226,169,.16)';
      context.lineWidth = 3;
      context.stroke();
      context.strokeStyle = 'rgba(220,206,162,.42)';
      context.lineWidth = 12;
      context.setLineDash([]);
      context.beginPath();
      context.moveTo(park.x + 18, park.y + park.h * .55);
      context.quadraticCurveTo(park.x + park.w * .45, park.y + park.h * .28, park.x + park.w - 18, park.y + park.h * .62);
      context.stroke();
      context.strokeStyle = 'rgba(255,255,255,.16)';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(park.x + 18, park.y + park.h * .55);
      context.quadraticCurveTo(park.x + park.w * .45, park.y + park.h * .28, park.x + park.w - 18, park.y + park.h * .62);
      context.stroke();
      if (index % 2 === 0) {
        context.fillStyle = 'rgba(195,230,173,.16)';
        for (let i = 0; i < 13; i++) {
          const px = park.x + 20 + (i * 47) % Math.max(60, park.w - 35);
          const py = park.y + 25 + (i * 71) % Math.max(60, park.h - 40);
          context.beginPath(); context.arc(px, py, 2, 0, Math.PI * 2); context.fill();
        }
      }
    });

    (world.layout.roads || []).forEach((road, index) => {
      context.fillStyle = 'rgba(4,10,15,.2)';
      context.fillRect(road.x - 5, road.y - 5, road.w + 10, road.h + 10);
      context.fillStyle = colors.road;
      context.fillRect(road.x, road.y, road.w, road.h);
      context.strokeStyle = 'rgba(218,222,209,.16)';
      context.lineWidth = 3;
      context.strokeRect(road.x + 5, road.y + 5, road.w - 10, road.h - 10);
      context.strokeStyle = 'rgba(245,219,153,.55)';
      context.lineWidth = 2;
      context.setLineDash([19, 18]);
      context.beginPath();
      if (road.w > road.h) {
        context.moveTo(road.x + 8, road.y + road.h / 2);
        context.lineTo(road.x + road.w - 8, road.y + road.h / 2);
      } else {
        context.moveTo(road.x + road.w / 2, road.y + 8);
        context.lineTo(road.x + road.w / 2, road.y + road.h - 8);
      }
      context.stroke();
      context.setLineDash([]);
      if (index % 2 === 0) {
        context.fillStyle = 'rgba(242,246,224,.36)';
        if (road.w > road.h) {
          for (let x = road.x + 120; x < road.x + road.w - 80; x += 260) {
            for (let k = -2; k <= 2; k++) context.fillRect(x + k * 8, road.y + 9, 4, 17);
          }
        }
      }
    });

    // Curbs and small crosswalk markings at road intersections.
    context.save();
    context.globalAlpha = .45;
    context.strokeStyle = '#c9d2c8';
    context.lineWidth = 2;
    (world.layout.roads || []).filter(r => r.w > r.h).forEach(horizontal => {
      (world.layout.roads || []).filter(r => r.h > r.w).forEach(vertical => {
        const x = vertical.x + vertical.w / 2;
        const y = horizontal.y + horizontal.h / 2;
        context.lineWidth = 4;
        for (let k = -3; k <= 3; k++) {
          context.beginPath(); context.moveTo(x + k * 9, y - 47); context.lineTo(x + k * 9, y - 20); context.stroke();
          context.beginPath(); context.moveTo(x + k * 9, y + 20); context.lineTo(x + k * 9, y + 47); context.stroke();
        }
      });
    });
    context.restore();

    // Small plaza outlines make the street blocks read as connected city spaces.
    if (world.map.id === 'neon') {
      context.fillStyle = 'rgba(75,101,110,.14)';
      [[720,620,730,490],[1660,620,730,490],[720,1290,730,480],[1660,1290,730,480]].forEach(rect => {
        roundedRect(context, rect[0], rect[1], rect[2], rect[3], 12); context.fill();
      });
    }

    objects.forEach(object => drawObject(context, object, world.map.id));
  }

  function drawObject(context, object, mapId) {
    const x = object.x, y = object.y;
    const shade = object.shade || 0;
    context.save();
    context.translate(x, y);
    context.rotate(object.angle || 0);
    const w = object.w || object.r * 2;
    const h = object.h || object.r * 1.6;
    context.globalAlpha = 1;

    if (object.kind === 'paper') {
      context.rotate((object.variant - 1) * .19);
      context.shadowColor = 'rgba(0,0,0,.24)'; context.shadowBlur = 5; context.shadowOffsetY = 3;
      context.fillStyle = '#d9e2dd'; roundedRect(context, -5, -4, 10, 8, 1); context.fill();
      context.shadowColor = 'transparent'; context.strokeStyle = '#9eb5b6'; context.lineWidth = .7;
      context.beginPath(); context.moveTo(-2,-1); context.lineTo(3,-1); context.moveTo(-2,1); context.lineTo(2,1); context.stroke();
    } else if (object.kind === 'can') {
      context.shadowColor = 'rgba(0,0,0,.28)'; context.shadowBlur = 5; context.shadowOffsetY = 3;
      context.fillStyle = ['#d58b65','#74b4b1','#8c9bbb','#d3ba70'][shade];
      roundedRect(context,-4.5,-6,9,12,2); context.fill();
      context.shadowColor = 'transparent'; context.strokeStyle = 'rgba(255,255,255,.55)'; context.lineWidth = 1;
      context.beginPath(); context.moveTo(-2,-4); context.lineTo(2,-4); context.stroke();
    } else if (object.kind === 'cone') {
      context.fillStyle = '#f18d54'; context.beginPath(); context.moveTo(0,-8); context.lineTo(6,6); context.lineTo(-6,6); context.closePath(); context.fill();
      context.fillStyle = '#f9dfae'; context.fillRect(-4,1,8,2);
      context.fillStyle = '#d5d9d4'; context.fillRect(-7,6,14,2);
    } else if (object.kind === 'bollard') {
      context.fillStyle = '#c9d6d7'; roundedRect(context,-3,-7,6,14,2); context.fill();
      context.fillStyle = '#e5a56a'; context.fillRect(-3,-2,6,3);
    } else if (object.kind === 'bench') {
      context.fillStyle = '#684c3e'; context.fillRect(-13,-5,26,10);
      context.fillStyle = '#ba8b64'; context.fillRect(-13,-6,26,5);
      context.fillStyle = '#d2ae81'; context.fillRect(-13,-9,26,3);
      context.fillStyle = '#3e4b4b'; context.fillRect(-10,4,3,7); context.fillRect(7,4,3,7);
    } else if (object.kind === 'bin') {
      context.fillStyle = '#607e78'; roundedRect(context,-8,-8,16,16,3); context.fill();
      context.fillStyle = '#a4b9a8'; roundedRect(context,-9,-9,18,4,2); context.fill();
      context.strokeStyle = 'rgba(255,255,255,.35)'; context.lineWidth = 1; context.beginPath(); context.moveTo(-4,-3); context.lineTo(-4,5); context.moveTo(0,-3); context.lineTo(0,5); context.moveTo(4,-3); context.lineTo(4,5); context.stroke();
    } else if (object.kind === 'lamp') {
      context.strokeStyle = '#4c5961'; context.lineWidth = 3; context.beginPath(); context.moveTo(0,12); context.lineTo(0,-13); context.lineTo(7,-17); context.stroke();
      context.fillStyle = '#ffe4a1'; context.shadowColor = '#ffe4a1'; context.shadowBlur = 10; context.beginPath(); context.arc(7,-17,3.8,0,Math.PI*2); context.fill();
    } else if (object.kind === 'tree' || object.kind === 'palm') {
      context.fillStyle = 'rgba(0,0,0,.2)'; context.beginPath(); context.ellipse(2,9,object.r*1.05,object.r*.55,0,0,Math.PI*2); context.fill();
      context.fillStyle = '#76543d'; context.fillRect(-3,0,6,14);
      const leaf = mapId === 'grove' ? ['#6c9e6d','#7fac70','#4e875f','#92b77a'][shade] : ['#43866e','#4c997c','#3e765e','#67a886'][shade];
      context.fillStyle = leaf; context.beginPath(); context.arc(0,-3,object.r,0,Math.PI*2); context.fill();
      context.fillStyle = 'rgba(203,233,165,.23)'; context.beginPath(); context.arc(-object.r*.32,-object.r*.48,object.r*.43,0,Math.PI*2); context.fill();
      context.fillStyle = 'rgba(29,66,54,.38)'; context.beginPath(); context.arc(object.r*.38,object.r*.22,object.r*.5,0,Math.PI*2); context.fill();
      if (object.kind === 'palm') {
        context.strokeStyle = '#7b694a'; context.lineWidth = 4; context.beginPath(); context.moveTo(0,10); context.quadraticCurveTo(5,-3,0,-13); context.stroke();
        context.strokeStyle = '#86bb79'; context.lineWidth = 4;
        for (let a = 0; a < 6; a++) { const angle = a * Math.PI / 3; context.beginPath(); context.moveTo(0,-13); context.quadraticCurveTo(Math.cos(angle)*14,Math.sin(angle)*7-20,Math.cos(angle)*20,Math.sin(angle)*15-14); context.stroke(); }
      }
    } else if (object.kind === 'car' || object.kind === 'bus') {
      const isBus = object.kind === 'bus';
      context.shadowColor = 'rgba(0,0,0,.32)'; context.shadowBlur = 7; context.shadowOffsetY = 5;
      const colors = isBus ? ['#d4b674','#5b9eaa','#d18b70','#778aa9'] : ['#d47661','#6a9eae','#c8ae77','#8d8dc2'];
      context.fillStyle = colors[shade];
      roundedRect(context,-w/2,-h/2,w,h,isBus ? 7 : 6); context.fill();
      context.shadowColor = 'transparent';
      context.fillStyle = '#223d4c'; roundedRect(context,-w*.22,-h*.34,w*.43,h*.68,3); context.fill();
      context.fillStyle = 'rgba(194,237,245,.56)'; context.fillRect(-w*.18,-h*.28,w*.14,h*.56);
      context.fillStyle = '#202c35'; context.fillRect(-w*.3,-h*.53,w*.15,3); context.fillRect(w*.18,-h*.53,w*.15,3); context.fillRect(-w*.3,h*.43,w*.15,3); context.fillRect(w*.18,h*.43,w*.15,3);
      context.fillStyle = '#ffe6ad'; context.fillRect(w*.39,-h*.27,3,4); context.fillRect(w*.39,h*.1,3,4);
    } else if (['house','shop','tower','warehouse'].includes(object.kind)) {
      const palettes = {
        house: [['#9d715d','#d5a77d','#604b48','#e4c49b'],['#638d8d','#a9c1b2','#3b5c5b','#e2d5a9'],['#8d7868','#cbb08d','#595551','#e6d3ae'],['#777fa0','#b6bdd0','#4c5873','#ead3a2']],
        shop: [['#a96e61','#d8a77a','#e0bd79','#f1d5a1'],['#507e8b','#a1b9b8','#d7bb7f','#e8d4a0'],['#8d78a9','#c9b5d3','#e0bf88','#e8d8ae'],['#758b6c','#b9c59e','#d9bd7d','#e9d8a9']],
        tower: [['#4e677e','#8baab6','#d9c48f','#c0d8db'],['#68698e','#aaa7c8','#e0cba0','#d3e3df'],['#467c83','#9dbdb8','#e7c992','#d0e7e0'],['#75677c','#b4a1ad','#e3c89d','#d8dfdf']],
        warehouse: [['#557a82','#9eb6af','#bc986b','#d5e0d0'],['#846a56','#c2a184','#6c6860','#e4d4b3'],['#647f91','#a8c0c3','#d3b47e','#d4e4dc'],['#7c735f','#bca78b','#d1be99','#e7dfc7']]
      };
      const palette = palettes[object.kind][shade];
      const isTower = object.kind === 'tower';
      const isShop = object.kind === 'shop';
      const isHouse = object.kind === 'house';
      const isWarehouse = object.kind === 'warehouse';
      const left = -w / 2, top = -h / 2;
      const roofDepth = isTower ? 9 : 12;
      // Long cast shadow and raised foundation add readable height to the block.
      context.fillStyle = 'rgba(0,0,0,.28)';
      roundedRect(context,left+9,top+15,w,h,7); context.fill();
      context.fillStyle = '#17242b';
      roundedRect(context,left-3,top+7,w+7,h,6); context.fill();
      // Right and bottom faces form a restrained 2.5D extrusion.
      context.fillStyle = palette[2];
      context.beginPath();
      context.moveTo(left+w,top+roofDepth); context.lineTo(left+w+8,top+roofDepth+7);
      context.lineTo(left+w+8,top+h+7); context.lineTo(left+w,top+h); context.closePath(); context.fill();
      context.beginPath();
      context.moveTo(left,top+h); context.lineTo(left+w,top+h);
      context.lineTo(left+w+8,top+h+7); context.lineTo(left+7,top+h+7); context.closePath(); context.fill();
      // Main façade.
      context.fillStyle = palette[0];
      roundedRect(context,left,top,w,h,5); context.fill();
      // Roof surface and trim.
      context.fillStyle = palette[1];
      roundedRect(context,left+3,top+3,w-6,h-6,4); context.fill();
      context.strokeStyle = 'rgba(239,247,231,.32)'; context.lineWidth = 2;
      context.strokeRect(left+4,top+4,w-8,h-8);
      context.strokeStyle = 'rgba(20,36,48,.35)'; context.lineWidth = 1;
      context.strokeRect(left+9,top+9,w-18,h-18);

      if (isHouse) {
        // House roofs have two contrasting planes, a chimney and a skylight.
        context.fillStyle = palette[2];
        context.beginPath();
        context.moveTo(left+8,top+12); context.lineTo(0,top-12); context.lineTo(w-8,top+12); context.closePath(); context.fill();
        context.fillStyle = palette[3];
        context.beginPath();
        context.moveTo(left+8,top+12); context.lineTo(0,top-12); context.lineTo(0,top+12); context.closePath(); context.fill();
        context.fillStyle = '#594a45'; context.fillRect(w*.23,top-7,8,17);
        context.fillStyle = 'rgba(233,246,220,.65)'; context.fillRect(-w*.1,top+4,w*.2,5);
        context.fillStyle = '#29404a'; roundedRect(context,-w*.12,h*.08,w*.24,h*.32,2); context.fill();
        context.fillStyle = 'rgba(224,243,239,.5)'; context.fillRect(-w*.31,h*.13,w*.13,h*.13); context.fillRect(w*.18,h*.13,w*.13,h*.13);
        context.fillStyle = 'rgba(239,221,176,.85)'; context.fillRect(-2,h*.2,4,4);
      } else if (isShop) {
        // Storefront canopy, display windows and a subtle sign panel.
        context.fillStyle = '#253b4a';
        roundedRect(context,-w*.39,-h*.03,w*.78,h*.5,3); context.fill();
        context.fillStyle = 'rgba(165,224,225,.68)';
        context.fillRect(-w*.35,0,w*.7,h*.19);
        context.fillStyle = palette[3];
        context.fillRect(-w*.42,-h*.12,w*.84,h*.12);
        context.fillStyle = '#304554'; context.fillRect(-w*.11,h*.05,w*.22,h*.43);
        context.fillStyle = 'rgba(238,247,231,.75)'; context.fillRect(-w*.34,-h*.27,w*.68,Math.max(5,h*.07));
        context.fillStyle = 'rgba(34,56,66,.85)'; context.font = '600 6px "DM Mono",monospace'; context.textAlign = 'center';
        context.fillText(['MARKET','NOVA','CORNER','CAFE'][shade],0,-h*.215);
        context.fillStyle = 'rgba(255,218,137,.8)'; context.fillRect(-w*.32,h*.22,4,4); context.fillRect(w*.28,h*.22,4,4);
      } else if (isWarehouse) {
        // Loading bay doors and roof vents.
        context.fillStyle = '#2c4148';
        roundedRect(context,-w*.24,-h*.02,w*.48,h*.5,3); context.fill();
        context.strokeStyle = 'rgba(213,226,209,.38)'; context.lineWidth = 2;
        for (let k=1;k<5;k++) { context.beginPath(); context.moveTo(-w*.21,-h*.02+k*h*.095); context.lineTo(w*.21,-h*.02+k*h*.095); context.stroke(); }
        context.fillStyle = palette[3];
        roundedRect(context,-w*.39,-h*.37,w*.22,h*.18,3); context.fill();
        roundedRect(context,w*.17,-h*.37,w*.22,h*.18,3); context.fill();
        context.fillStyle = '#e0bf85'; context.fillRect(-w*.08,h*.28,w*.16,4);
      } else {
        // Tower rooftop: mechanical core, antenna and modular skylights.
        context.fillStyle = 'rgba(25,43,59,.58)';
        roundedRect(context,-w*.34,-h*.35,w*.68,h*.62,4); context.fill();
        context.fillStyle = palette[3];
        for (let row=0; row<3; row++) for (let col=0; col<3; col++) {
          const wx = -w*.24 + col*w*.22;
          const wy = -h*.27 + row*h*.19;
          context.fillRect(wx,wy,w*.12,h*.1);
          context.fillStyle = 'rgba(236,246,228,.48)'; context.fillRect(wx+2,wy+2,w*.12-4,2);
          context.fillStyle = palette[3];
        }
        context.fillStyle = '#304653'; roundedRect(context,-w*.08,h*.22,w*.16,h*.16,3); context.fill();
        context.strokeStyle = 'rgba(210,234,234,.72)'; context.lineWidth = 2;
        context.beginPath(); context.moveTo(0,-h*.36); context.lineTo(0,-h*.53); context.stroke();
        context.fillStyle = '#d1f6ff'; context.beginPath(); context.arc(0,-h*.54,3,0,Math.PI*2); context.fill();
      }
      // Roof machinery and small edge highlights.
      context.fillStyle = 'rgba(26,43,54,.58)';
      if (!isHouse && !isShop) {
        roundedRect(context,left+w*.66,top+h*.64,w*.19,h*.13,3); context.fill();
        context.fillStyle = 'rgba(201,226,220,.3)'; context.fillRect(left+w*.68,top+h*.67,w*.14,2);
      }
      context.strokeStyle = 'rgba(247,249,230,.24)'; context.lineWidth = 1;
      context.beginPath(); context.moveTo(left+7,top+5); context.lineTo(left+w-7,top+5); context.stroke();
      context.fillStyle = 'rgba(18,32,42,.35)'; context.fillRect(left+4,top+h-5,w-8,3);
    } else if (object.kind === 'container') {
      context.shadowColor = 'rgba(0,0,0,.3)'; context.shadowBlur = 7; context.shadowOffsetY = 4;
      context.fillStyle = ['#b76f54','#528d98','#8a81ad','#b99b62'][shade]; roundedRect(context,-w/2,-h/2,w,h,3); context.fill();
      context.shadowColor = 'transparent'; context.strokeStyle = 'rgba(255,255,255,.32)'; context.lineWidth = 2;
      for (let i = -w/2+8; i < w/2; i += 9) { context.beginPath(); context.moveTo(i,-h/2+3); context.lineTo(i,h/2-3); context.stroke(); }
      context.strokeStyle = 'rgba(27,42,49,.55)'; context.strokeRect(-w/2,-h/2,w,h);
    } else if (object.kind === 'crate') {
      context.fillStyle = '#9a7958'; context.fillRect(-w/2,-h/2,w,h);
      context.strokeStyle = '#d1ae7b'; context.lineWidth = 2; context.strokeRect(-w/2,-h/2,w,h);
      context.beginPath(); context.moveTo(-w/2,-h/2); context.lineTo(w/2,h/2); context.moveTo(w/2,-h/2); context.lineTo(-w/2,h/2); context.stroke();
    } else if (object.kind === 'fountain') {
      context.fillStyle = '#8caaa0'; context.beginPath(); context.ellipse(0,3,object.r,object.r*.68,0,0,Math.PI*2); context.fill();
      context.fillStyle = '#5da6ae'; context.beginPath(); context.ellipse(0,2,object.r*.76,object.r*.48,0,0,Math.PI*2); context.fill();
      context.fillStyle = '#d4c5a0'; context.beginPath(); context.arc(0,-2,object.r*.18,0,Math.PI*2); context.fill();
      context.strokeStyle = 'rgba(191,239,239,.8)'; context.lineWidth = 2; context.beginPath(); context.moveTo(0,-1); context.lineTo(0,-object.r*.7); context.stroke();
    } else if (object.kind === 'playground') {
      context.fillStyle = '#c77e62'; context.fillRect(-w*.38,-h*.35,w*.76,h*.7);
      context.strokeStyle = '#e9c27f'; context.lineWidth = 4; context.beginPath(); context.moveTo(-w*.26,-h*.35); context.lineTo(-w*.26,h*.35); context.moveTo(w*.26,-h*.35); context.lineTo(w*.26,h*.35); context.stroke();
      context.fillStyle = '#6e9a9a'; context.fillRect(-w*.42,-h*.45,w*.84,6);
      context.fillStyle = '#e4b76f'; context.beginPath(); context.arc(0,-h*.36,5,0,Math.PI*2); context.fill();
    } else if (object.kind === 'boat' || object.kind === 'ship') {
      context.fillStyle = '#c6d3cc'; context.beginPath(); context.moveTo(-w/2,-h*.12); context.lineTo(w/2,-h*.12); context.lineTo(w*.35,h*.42); context.lineTo(-w*.35,h*.42); context.closePath(); context.fill();
      context.fillStyle = object.kind === 'ship' ? '#b77b64' : '#557e86'; roundedRect(context,-w*.22,-h*.46,w*.44,h*.48,4); context.fill();
      context.fillStyle = '#e2e2cf'; context.fillRect(-w*.08,-h*.61,w*.16,h*.16);
      context.strokeStyle = 'rgba(255,255,255,.42)'; context.lineWidth = 2; context.beginPath(); context.moveTo(-w*.35,h*.4); context.lineTo(w*.36,h*.4); context.stroke();
    } else if (object.kind === 'statue') {
      context.fillStyle = '#a6a99a'; context.fillRect(-10,4,20,7);
      context.fillStyle = '#c9c3a9'; context.beginPath(); context.arc(0,-6,7,0,Math.PI*2); context.fill();
      context.fillStyle = '#999e91'; context.fillRect(-4,-1,8,9);
      context.fillStyle = 'rgba(255,255,255,.3)'; context.fillRect(-3,-10,2,5);
    }
    context.restore();
  }

  function drawPortal(context, player, isMine) {
    const x = player.x, y = player.y;
    const radius = player.radius || 18;
    const color = player.color || '#64e8ff';
    context.save();
    context.translate(x, y);
    const pulse = 1 + Math.sin(performance.now() * .004 + x * .02) * .035;
    context.scale(pulse, pulse);
    context.globalAlpha = player.invulnerable ? .72 : 1;
    context.fillStyle = 'rgba(0,0,0,.3)';
    context.beginPath(); context.ellipse(0, radius*.28, radius*1.26, radius*.65, 0, 0, Math.PI*2); context.fill();
    const glow = context.createRadialGradient(0,0,radius*.2,0,0,radius*1.55);
    glow.addColorStop(0, color + '00'); glow.addColorStop(.55, color + '23'); glow.addColorStop(1, color + '00');
    context.fillStyle = glow; context.beginPath(); context.arc(0,0,radius*1.55,0,Math.PI*2); context.fill();
    context.strokeStyle = color; context.lineWidth = Math.max(2, radius*.075); context.globalAlpha *= .9;
    context.beginPath(); context.arc(0,0,radius*.92,0,Math.PI*2); context.stroke();
    context.strokeStyle = 'rgba(225,249,255,.75)'; context.lineWidth = Math.max(1,radius*.025);
    context.setLineDash([radius*.23,radius*.12]); context.lineDashOffset = -performance.now()*.018;
    context.beginPath(); context.arc(0,0,radius*1.12,0,Math.PI*2); context.stroke(); context.setLineDash([]);
    context.fillStyle = '#081321'; context.beginPath(); context.arc(0,0,radius*.72,0,Math.PI*2); context.fill();
    const core = context.createRadialGradient(-radius*.23,-radius*.28,1,0,0,radius*.78);
    core.addColorStop(0,color); core.addColorStop(.25,color+'bb'); core.addColorStop(.5,'#253c63'); core.addColorStop(.78,'#0b1424'); core.addColorStop(1,'#060c16');
    context.fillStyle = core; context.beginPath(); context.arc(0,0,radius*.69,0,Math.PI*2); context.fill();
    context.strokeStyle = color; context.globalAlpha *= .6; context.lineWidth = Math.max(1,radius*.03);
    context.beginPath(); context.ellipse(0,0,radius*1.35,radius*.46,-.38,0,Math.PI*2); context.stroke();
    if (player.invulnerable) {
      context.globalAlpha = .5; context.strokeStyle = '#fff'; context.lineWidth = 2;
      context.beginPath(); context.arc(0,0,radius*1.48,0,Math.PI*2); context.stroke();
    }
    context.restore();

    context.save();
    context.font = (isMine ? '600 11px' : '500 10px') + ' "Space Grotesk",sans-serif';
    context.textAlign = 'center';
    context.fillStyle = isMine ? '#ecfaff' : 'rgba(239,247,255,.9)';
    context.shadowColor = 'rgba(0,0,0,.9)'; context.shadowBlur = 6;
    context.fillText(player.nickname, x, y - radius - 13);
    context.font = '8px "DM Mono",monospace';
    context.fillStyle = isMine ? color : 'rgba(219,232,245,.78)';
    context.fillText(formatScore(player.score) + ' PTS', x, y - radius - 2);
    context.restore();
  }

  function drawMinimap() {
    if (!currentWorld) return;
    const w = minimap.width, h = minimap.height;
    miniCtx.clearRect(0,0,w,h);
    const colors = MAPS[currentWorld.map.id] || MAPS.neon;
    miniCtx.fillStyle = colors.ground; miniCtx.fillRect(0,0,w,h);
    (currentWorld.layout.water || []).forEach(area => {
      miniCtx.fillStyle = colors.water;
      miniCtx.fillRect(area.x / currentWorld.world.width * w, area.y / currentWorld.world.height * h, area.w / currentWorld.world.width * w, area.h / currentWorld.world.height * h);
    });
    (currentWorld.layout.roads || []).forEach(road => {
      miniCtx.fillStyle = '#67747a';
      miniCtx.fillRect(road.x/currentWorld.world.width*w,road.y/currentWorld.world.height*h,road.w/currentWorld.world.width*w,road.h/currentWorld.world.height*h);
    });
    (currentWorld.layout.parks || []).forEach(park => {
      miniCtx.fillStyle = '#5b936e';
      miniCtx.fillRect(park.x/currentWorld.world.width*w,park.y/currentWorld.world.height*h,park.w/currentWorld.world.width*w,park.h/currentWorld.world.height*h);
    });
    players.forEach(player => {
      miniCtx.fillStyle = player.id === myId ? '#ffffff' : (player.color || '#ff9b80');
      miniCtx.beginPath();
      miniCtx.arc(player.x/currentWorld.world.width*w,player.y/currentWorld.world.height*h,player.id===myId?3.5:2.5,0,Math.PI*2);
      miniCtx.fill();
    });
  }

  function renderFrame(time) {
    animationFrame = requestAnimationFrame(renderFrame);
    if (!currentWorld || gameScreen.hidden) return;
    sendInput(time);
    const mine = players.get(myId);
    if (mine) {
      camera.x += (mine.x - camera.x) * .12;
      camera.y += (mine.y - camera.y) * .12;
      camera.zoom = clamp(1.05 - mine.radius / 340, .68, 1.05);
    }
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
    ctx.clearRect(0,0,canvasWidth,canvasHeight);
    const world = currentWorld;
    ctx.save();
    ctx.translate(canvasWidth/2, canvasHeight/2);
    ctx.scale(camera.zoom,camera.zoom);
    ctx.translate(-camera.x,-camera.y);
    ctx.save();
    ctx.beginPath(); ctx.rect(0,0,world.world.width,world.world.height); ctx.clip();
    drawWorld(ctx, world);
    players.forEach(player => drawPortal(ctx, player, player.id === myId));
    ctx.restore();
    ctx.restore();
    drawMinimap();
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      const target = gameScreen.hidden ? document.documentElement : gameScreen;
      if (target.requestFullscreen) target.requestFullscreen().catch(() => showToast('Fullscreen is not available here.'));
    } else document.exitFullscreen().catch(() => {});
  }

  function bindJoystick() {
    const joystick = $('#mobile-joystick');
    const knob = $('.joystick-knob');
    if (!joystick) return;
    const update = event => {
      const rect = joystick.getBoundingClientRect();
      const centerX = rect.left + rect.width/2;
      const centerY = rect.top + rect.height/2;
      let dx = event.clientX - centerX;
      let dy = event.clientY - centerY;
      const max = rect.width * .31;
      const distance = Math.hypot(dx,dy);
      if (distance > max) { dx = dx/distance*max; dy = dy/distance*max; }
      joystickVector = { x: dx/max, y: dy/max };
      knob.style.transform = 'translate(calc(-50% + ' + dx + 'px),calc(-50% + ' + dy + 'px))';
    };
    joystick.addEventListener('pointerdown', event => {
      event.preventDefault();
      joystickPointer = event.pointerId;
      joystick.setPointerCapture(event.pointerId);
      update(event);
    });
    joystick.addEventListener('pointermove', event => {
      if (event.pointerId === joystickPointer) update(event);
    });
    const reset = event => {
      if (event.pointerId !== joystickPointer) return;
      joystickPointer = null;
      joystickVector = { x: 0, y: 0 };
      knob.style.transform = 'translate(-50%,-50%)';
    };
    joystick.addEventListener('pointerup', reset);
    joystick.addEventListener('pointercancel', reset);
    const boost = $('#mobile-boost');
    boost.addEventListener('pointerdown', event => { event.preventDefault(); mobileBoosting = true; boost.setPointerCapture(event.pointerId); });
    ['pointerup','pointercancel','lostpointercapture'].forEach(name => boost.addEventListener(name, () => { mobileBoosting = false; }));
  }

  // Menu and modal navigation.
  $$('.map-card').forEach(card => card.addEventListener('click', () => setSelectedMap(card.dataset.map)));
  $('#play-button').addEventListener('click', joinMatch);
  $$('.nav-link').forEach(button => button.addEventListener('click', () => {
    if (button.dataset.panel === 'play') closeModal();
    else openModal(button.dataset.panel);
  }));
  $('#help-btn').addEventListener('click', () => openModal('help'));
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal-backdrop').addEventListener('click', closeModal);
  $('#edit-name-button').addEventListener('click', () => openModal('profile'));
  $('#modal-layer').addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });
  $('#fullscreen-btn')?.addEventListener('click', toggleFullscreen);

  // Arena controls.
  $('#pause-button').addEventListener('click', () => { $('#pause-overlay').hidden = false; });
  $('#resume-button').addEventListener('click', () => { $('#pause-overlay').hidden = true; });
  $('#pause-menu-button').addEventListener('click', leaveMatch);
  $('#results-menu').addEventListener('click', leaveMatch);
  $('#results-continue').addEventListener('click', () => {
    $('#round-overlay').hidden = true;
    showGameToast('Next round is loading...');
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse') {
      mouseActive = true;
      mouseVector = directionFromPointer(event);
      canvas.setPointerCapture(event.pointerId);
    }
  });
  canvas.addEventListener('pointermove', event => {
    if (mouseActive && event.pointerType === 'mouse') mouseVector = directionFromPointer(event);
  });
  canvas.addEventListener('pointerup', event => { if (event.pointerType === 'mouse') mouseActive = false; });
  canvas.addEventListener('pointercancel', () => { mouseActive = false; });

  function directionFromPointer(event) {
    const rect = canvas.getBoundingClientRect();
    let x = event.clientX - rect.left - rect.width/2;
    let y = event.clientY - rect.top - rect.height/2;
    const length = Math.hypot(x,y) || 1;
    return { x: x/length, y: y/length };
  }

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (!$('#modal-layer').hidden) closeModal();
      else if (inMatch) $('#pause-overlay').hidden = !$('#pause-overlay').hidden;
    }
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(event.code)) event.preventDefault();
    keys.add(event.code);
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => { keys.clear(); mobileBoosting = false; });
  window.addEventListener('resize', resizeCanvases);
  document.addEventListener('fullscreenchange', resizeCanvases);
  window.addEventListener('beforeunload', () => {
    if (socket && socket.connected && inMatch) socket.emit('match:leave');
  });

  bindJoystick();
  updateMenuProfile();
  setSelectedMap(selectedMap);
})();
