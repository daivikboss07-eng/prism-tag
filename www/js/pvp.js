/* Pulse Wars AR — Real-World Friends PvP Controller (Zero Drones, Zero Bots!) */
(function () {
  const CV = window.PW_CV;
  const GPS = window.PW_GPS;
  const NET = window.PW_NET;
  const SFX = window.PW_AUDIO;

  const PICKUP_RADIUS_M = 8; // generous outdoor phone GPS pickup radius

  class RealPvpApp {
    constructor() {
      this.net = new NET.NetManager();
      this.cv = new CV.VisionDetector();
      this.gps = new GPS.GpsTracker();
      this.video = document.getElementById('cam-video');

      this.camStream = null;
      this.camActive = false;
      this.screen = 'setup'; // setup | lobby | hud | end

      this.myName = localStorage.getItem('pw_pvp_name') || 'PLAYER';
      this.myColor = localStorage.getItem('pw_pvp_color') || 'red';
      this.myGun = localStorage.getItem('pw_pvp_gun') || 'viper';
      this.empJamUntil = 0;
      this.myTeam = 'red';
      this.hp = 100;
      this.maxHp = 100;
      this.shield = 25;
      this.maxShield = 75;
      this.sprays = 1;
      this.alive = true;
      this.invulnUntil = 0;
      this.respawnTimer = 0;
      this.fireCooldown = 0;
      this.lastLocked = null;

      // Room state
      this.mode = 'ffa'; // 'ffa' | 'teams'
      this.targetKills = 10;
      this.hitMode = 'cv'; // 'cv' | 'hybrid'
      this.radarMode = 'on'; // 'on' | 'off'
      this.players = new Map(); // id -> { id, name, colorId, team, customHsv, lat, lng, hp, alive, kills, deaths, medkits }
      this.spots = []; // GPS medkit spots synced from Host
      this.anchorLat = null;
      this.anchorLng = null;

      this.matchActive = false;
      this.matchEndsAt = 0;
      this.proofTimer = 0;
      this.dmgVig = 0;
      this.healVig = 0;
      this.loopId = null;
      this.lastGpsSend = 0;

      this._initUI();
      this._bindNet();
      this._bindGps();
      this._checkTransport();
    }

    async _checkTransport() {
      const el = document.getElementById('transport-status');
      const localOk = await this.net.detectLocalServer();
      if (localOk) {
        el.className = 'transport-pill';
        el.textContent = '✓ Local Wi-Fi / Hotspot Server Detected (Zero-Internet Ready!)';
      } else {
        el.className = 'transport-pill warn';
        el.textContent = 'Phone-Only P2P Mode (uses Room Code) — or run "node server.js" for offline hotspot';
      }
    }

    _showScreen(name) {
      this.screen = name;
      ['setup', 'lobby', 'hud', 'end'].forEach(s => {
        document.getElementById(s + '-screen').classList.toggle('active', s === name);
      });
    }

    _toast(msg, kind = '') {
      const box = document.getElementById('toast-box');
      const d = document.createElement('div');
      d.className = 'toast ' + kind;
      d.textContent = msg;
      box.appendChild(d);
      setTimeout(() => d.remove(), 3000);
    }

    _myRecord() {
      return {
        id: this.net.myId,
        name: this.myName,
        colorId: this.myColor,
        team: this.myTeam,
        customHsv: this.cv.calibrated[this.net.myId] || null,
        lat: this.gps.lat,
        lng: this.gps.lng,
        hp: this.hp,
        alive: this.alive,
        kills: this.players.get(this.net.myId)?.kills || 0,
        deaths: this.players.get(this.net.myId)?.deaths || 0,
        medkits: this.players.get(this.net.myId)?.medkits || 0
      };
    }

    _upsertMe() {
      this.players.set(this.net.myId, this._myRecord());
    }

    _initUI() {
      const nameInp = document.getElementById('my-name');
      nameInp.value = this.myName;
      nameInp.oninput = () => {
        this.myName = (nameInp.value.trim() || 'PLAYER').toUpperCase().slice(0, 12);
        localStorage.setItem('pw_pvp_name', this.myName);
      };
      const gunSel = document.getElementById('my-gun');
      if (gunSel) {
        gunSel.value = this.myGun;
        gunSel.onchange = () => {
          this.myGun = gunSel.value;
          localStorage.setItem('pw_pvp_gun', this.myGun);
        };
      }

      // Vest color swatches
      const cp = document.getElementById('color-picker');
      cp.innerHTML = Object.values(CV.VEST_COLORS).map(c => `
        <button type="button" class="c-swatch ${c.id === this.myColor ? 'selected' : ''}" data-c="${c.id}" style="background:${c.hex}">${c.name.slice(0, 3)}</button>
      `).join('');
      cp.querySelectorAll('.c-swatch').forEach(b => b.onclick = () => {
        SFX.unlock(); SFX.playClick();
        this.myColor = b.dataset.c;
        localStorage.setItem('pw_pvp_color', this.myColor);
        cp.querySelectorAll('.c-swatch').forEach(x => x.classList.remove('selected'));
        b.classList.add('selected');
        if (this.net.connected) { this._upsertMe(); this._broadcastPlayer(); }
      });

      // Host / Join
      document.getElementById('btn-host').onclick = async () => {
        SFX.unlock(); SFX.playClick();
        try {
          document.getElementById('btn-host').textContent = 'CREATING...';
          await this.net.hostRoom();
        } catch (err) {
          this._toast(err.message || 'Failed to create room', 'warn');
        } finally {
          document.getElementById('btn-host').textContent = 'HOST NEW ROOM';
        }
      };

      document.getElementById('btn-join').onclick = async () => {
        SFX.unlock(); SFX.playClick();
        const code = document.getElementById('join-code-input').value.trim().toUpperCase();
        if (!code) { this._toast('Enter a 4-letter Room Code!', 'warn'); return; }
        try {
          document.getElementById('btn-join').textContent = 'JOINING...';
          await this.net.joinRoom(code);
        } catch (err) {
          this._toast(err.message || 'Failed to join room', 'warn');
        } finally {
          document.getElementById('btn-join').textContent = 'JOIN ROOM';
        }
      };

      document.getElementById('btn-leave-room').onclick = () => {
        this.net.leave();
        this.gps.stop();
        this.players.clear();
        this.spots = [];
        this._showScreen('setup');
      };

      // Mode toggles
      document.getElementById('mode-ffa').onclick = () => { this._setMode('ffa'); };
      document.getElementById('mode-teams').onclick = () => { this._setMode('teams'); };
      document.getElementById('target-kills').onchange = (e) => { this.targetKills = Math.max(3, Math.min(50, parseInt(e.target.value, 10) || 10)); this._syncRules(); };
      document.getElementById('hit-mode').onchange = (e) => { this.hitMode = e.target.value; this._syncRules(); };
      document.getElementById('radar-mode').onchange = (e) => { this.radarMode = e.target.value; this._syncRules(); };

      document.getElementById('btn-switch-team').onclick = () => {
        this.myTeam = this.myTeam === 'red' ? 'blue' : 'red';
        this.myColor = this.myTeam === 'red' ? 'red' : 'blue';
        this._upsertMe();
        this._broadcastPlayer();
        this._renderLobby();
      };

      // GPS Medkit Spot setup
      document.getElementById('btn-sim-toggle').onclick = () => {
        if (!this.gps.simMode) {
          this.gps.enableSimMode(this.anchorLat || 28.6139, this.anchorLng || 77.2090);
          document.getElementById('btn-sim-toggle').textContent = 'DEMO ON';
          document.getElementById('sim-pad').classList.add('show');
          this._toast('Indoor GPS Simulator ON — move with D-pad / WASD!', 'warn');
        } else {
          this.gps.simMode = false;
          this.gps.start();
          document.getElementById('btn-sim-toggle').textContent = 'DEMO GPS';
          document.getElementById('sim-pad').classList.remove('show');
        }
        this._renderLobby();
      };

      [15, 25, 40].forEach(r => {
        document.getElementById(`btn-auto-${r}`).onclick = () => {
          if (!this.net.isHost) return;
          if (this.gps.lat === null) { this.gps.enableSimMode(); }
          this.anchorLat = this.gps.lat;
          this.anchorLng = this.gps.lng;
          this.spots = GPS.autoGenerateSpots(this.gps.lat, this.gps.lng, r);
          this._syncSpots();
          this._renderLobby();
          this._toast(`✚ Placed 7 outdoor Medkit spots (${r}m radius)!`, 'med');
        };
      });

      document.getElementById('btn-drop-med').onclick = () => this._dropSpotHere('medkit');
      document.getElementById('btn-drop-mega').onclick = () => this._dropSpotHere('mega_medkit');

      document.getElementById('btn-start-match').onclick = () => {
        if (!this.net.isHost) { this._toast('Waiting for Host to start the match.', 'warn'); return; }
        if (!this.spots.length && this.gps.lat !== null) {
          this.anchorLat = this.gps.lat; this.anchorLng = this.gps.lng;
          this.spots = GPS.autoGenerateSpots(this.gps.lat, this.gps.lng, 25);
          this._syncSpots();
        }
        this._startMatch(true);
      };

      // Badge overlays
      document.getElementById('btn-open-badge-lobby').onclick = () => this._openBadge();
      document.getElementById('btn-badge').onclick = () => this._openBadge();
      document.getElementById('btn-close-badge').onclick = () => document.getElementById('badge-overlay').classList.remove('show');

      // Active HUD actions
      document.getElementById('btn-fire').onclick = () => this._fire();
      document.getElementById('btn-spray').onclick = () => this._useMedSpray();
      document.getElementById('btn-calibrate').onclick = () => this._calibratePrompt();
      document.getElementById('btn-cam-toggle').onclick = () => this._toggleCamera();
      document.getElementById('btn-end-match').onclick = () => {
        if (this.net.isHost) {
          this.net.send({ kind: 'match_end' });
          this._endMatch();
        } else {
          this._showScreen('lobby');
          this._stopLoop();
        }
      };
      document.getElementById('btn-back-lobby').onclick = () => {
        this._stopLoop();
        this._showScreen('lobby');
        this._renderLobby();
      };

      // Simulator D-pad & WASD keys (for indoor testing)
      document.querySelectorAll('#sim-pad button').forEach(btn => {
        btn.onclick = () => {
          const d = btn.dataset.dir;
          if (d === 'n') this.gps.moveSim(0, 4);
          if (d === 's') this.gps.moveSim(0, -4);
          if (d === 'e') this.gps.moveSim(4, 0);
          if (d === 'w') this.gps.moveSim(-4, 0);
        };
      });
      window.addEventListener('keydown', e => {
        if (this.screen !== 'hud' || !this.gps.simMode) return;
        if (e.code === 'KeyW' || e.code === 'ArrowUp') this.gps.moveSim(0, 3);
        if (e.code === 'KeyS' || e.code === 'ArrowDown') this.gps.moveSim(0, -3);
        if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.gps.moveSim(-3, 0);
        if (e.code === 'KeyD' || e.code === 'ArrowRight') this.gps.moveSim(3, 0);
        if (e.code === 'Space') { e.preventDefault(); this._fire(); }
      });

      // Mobile compass heading
      window.addEventListener('deviceorientation', e => {
        if (typeof e.webkitCompassHeading === 'number') this.gps.setHeading(e.webkitCompassHeading);
        else if (e.alpha !== null) this.gps.setHeading(360 - e.alpha);
      });
    }

    _setMode(m) {
      if (!this.net.isHost) return;
      this.mode = m;
      document.getElementById('mode-ffa').classList.toggle('active', m === 'ffa');
      document.getElementById('mode-teams').classList.toggle('active', m === 'teams');
      this._syncRules();
      this._renderLobby();
    }

    _dropSpotHere(type) {
      if (!this.net.isHost) return;
      if (this.gps.lat === null) { this.gps.enableSimMode(); }
      if (this.anchorLat === null) { this.anchorLat = this.gps.lat; this.anchorLng = this.gps.lng; }
      const idx = this.spots.length + 1;
      const isMega = type === 'mega_medkit';
      this.spots.push({
        id: 'drop_' + Math.random().toString(36).slice(2, 6),
        name: isMega ? `MEGA SPOT #${idx}` : `MEDKIT #${idx}`,
        lat: this.gps.lat,
        lng: this.gps.lng,
        type,
        heal: isMega ? 100 : 50,
        shield: isMega ? 35 : 0,
        respawn: isMega ? 45 : 25,
        active: true,
        respawnAt: 0
      });
      this._syncSpots();
      this._renderLobby();
      SFX.playMedkit(isMega);
      this._toast(`✚ Dropped ${isMega ? 'MEGA MEDKIT' : 'MEDKIT'} at your exact GPS spot!`, 'med');
    }

    _bindGps() {
      this.gps.onUpdate = (lat, lng, acc) => {
        if (this.anchorLat === null) { this.anchorLat = lat; this.anchorLng = lng; }
        document.getElementById('gps-status-txt').textContent = this.gps.simMode
          ? `DEMO GPS Active (${lat.toFixed(5)}, ${lng.toFixed(5)}) — Indoor Test Mode`
          : `GPS Locked ±${acc}m (${lat.toFixed(5)}, ${lng.toFixed(5)})`;
        document.getElementById('hud-gps-acc').textContent = this.gps.simMode ? 'DEMO GPS' : `GPS ±${acc}m`;

        const me = this.players.get(this.net.myId);
        if (me) { me.lat = lat; me.lng = lng; }

        if (this.screen === 'lobby') this._renderLobbyRadar();
        if (this.net.connected && Date.now() - this.lastGpsSend > 1200) {
          this.lastGpsSend = Date.now();
          this._broadcastPlayer();
        }
      };
      this.gps.onError = (msg) => {
        this._toast(msg, 'warn');
        document.getElementById('btn-sim-toggle').textContent = 'DEMO ON';
        document.getElementById('sim-pad').classList.add('show');
      };
    }

    _bindNet() {
      this.net.on('room_ready', ({ room, isHost, transport }) => {
        document.getElementById('lobby-code').textContent = room;
        document.getElementById('lobby-transport-label').textContent =
          `${isHost ? 'HOST' : 'PLAYER'} · ${transport === 'ws' ? 'LOCAL WI-FI / HOTSPOT' : 'PHONE-ONLY P2P'}`;

        this._upsertMe();
        this.gps.start();
        this._showScreen('lobby');
        this._applyHostUiVisibility();
        this._broadcastPlayer();
        this._renderLobby();
        this._toast(`Room ${room} ready! Share this code with friends.`, 'med');
      });

      this.net.on('peer_joined', ({ id }) => {
        this._broadcastPlayer(id);
        if (this.net.isHost) {
          this._syncRules(id);
          this._syncSpots(id);
        }
        this._toast('A friend joined the room!', 'med');
      });

      this.net.on('peer_left', ({ id }) => {
        const p = this.players.get(id);
        if (p) this._toast(`${p.name} left the room.`, 'warn');
        this.players.delete(id);
        this._renderLobby();
      });

      this.net.on('error', msg => this._toast(msg, 'warn'));

      this.net.on('message', ({ from, payload }) => {
        if (!payload || !payload.kind) return;
        const senderId = payload._sender || from;

        if (payload.kind === 'player_state') {
          const p = { ...payload.player, id: payload.player.id || senderId };
          this.players.set(p.id, p);
          if (p.customHsv) this.cv.setCalibrated(p.id, p.customHsv);
          if (this.screen === 'lobby') this._renderLobby();
        } else if (payload.kind === 'rules') {
          this.mode = payload.mode;
          this.targetKills = payload.targetKills;
          this.hitMode = payload.hitMode;
          this.radarMode = payload.radarMode;
          this._renderLobby();
        } else if (payload.kind === 'spots') {
          this.spots = payload.spots || [];
          this.anchorLat = payload.anchorLat ?? this.anchorLat;
          this.anchorLng = payload.anchorLng ?? this.anchorLng;
          this._renderLobby();
        } else if (payload.kind === 'match_start') {
          this.spots = payload.spots || this.spots;
          this.matchEndsAt = payload.matchEndsAt;
          this._startMatch(false);
        } else if (payload.kind === 'match_end') {
          this._endMatch();
        } else if (payload.kind === 'hit') {
          this._handleIncomingHit(payload);
        } else if (payload.kind === 'kill') {
          const att = this.players.get(payload.attackerId);
          const vic = this.players.get(payload.victimId);
          if (att) att.kills = (att.kills || 0) + 1;
          if (vic) vic.deaths = (vic.deaths || 0) + 1;
          this._toast(`${payload.attackerName} eliminated ${payload.victimName}!`, 'hit');
          this._checkWin();
        } else if (payload.kind === 'medkit_taken') {
          const s = this.spots.find(x => x.id === payload.spotId);
          if (s) { s.active = false; s.respawnAt = payload.respawnAt; }
          if (payload.byName) this._toast(`✚ ${payload.byName} grabbed ${payload.spotName}!`, 'med');
        }
      });
    }

    _broadcastPlayer(to = null) {
      this._upsertMe();
      this.net.send({ kind: 'player_state', player: this._myRecord() }, to);
    }

    _syncRules(to = null) {
      if (!this.net.isHost) return;
      this.net.send({
        kind: 'rules', mode: this.mode, targetKills: this.targetKills,
        hitMode: this.hitMode, radarMode: this.radarMode
      }, to);
    }

    _syncSpots(to = null) {
      if (!this.net.isHost) return;
      this.net.send({
        kind: 'spots', spots: this.spots,
        anchorLat: this.anchorLat, anchorLng: this.anchorLng
      }, to);
    }

    _applyHostUiVisibility() {
      const h = this.net.isHost;
      document.getElementById('host-rules-card').style.opacity = h ? '1' : '0.72';
      document.getElementById('host-spot-btns').style.display = h ? 'flex' : 'none';
      document.getElementById('btn-start-match').textContent = h ? 'START REAL-WORLD MATCH' : 'WAITING FOR HOST TO START...';
    }

    _renderLobby() {
      document.getElementById('player-count').textContent = this.players.size;
      document.getElementById('btn-switch-team').style.display = this.mode === 'teams' ? 'inline-block' : 'none';
      document.getElementById('mode-ffa').classList.toggle('active', this.mode === 'ffa');
      document.getElementById('mode-teams').classList.toggle('active', this.mode === 'teams');
      document.getElementById('lobby-spot-count').textContent = this.spots.length;

      const list = document.getElementById('lobby-players');
      list.innerHTML = Array.from(this.players.values()).map(p => {
        const col = CV.VEST_COLORS[p.colorId]?.hex || '#fff';
        const badgeCls = this.mode === 'teams' ? (p.team === 'blue' ? 'blue' : 'red') : 'ffa';
        const badgeTxt = this.mode === 'teams' ? p.team.toUpperCase() : (CV.VEST_COLORS[p.colorId]?.name || 'FFA');
        return `<div class="p-row"><div><span class="p-dot" style="background:${col}"></span><b>${p.name}</b> ${p.id === this.net.myId ? '(YOU)' : ''}</div><span class="p-badge ${badgeCls}">${badgeTxt}</span></div>`;
      }).join('');

      document.getElementById('lobby-spots-list').innerHTML = this.spots.map(s =>
        `<span class="spot-chip ${s.type === 'mega_medkit' ? 'mega' : ''}">${s.type === 'mega_medkit' ? '★' : '✚'} ${s.name} (+${s.heal})</span>`
      ).join('') || '<span class="info-note">Host: tap an AUTO button or walk & DROP MEDKIT HERE.</span>';

      this._renderLobbyRadar();
    }

    _renderLobbyRadar() {
      const c = document.getElementById('lobby-radar');
      if (!c) return;
      this._drawRadar(c, 50);
    }

    async _startMatch(isHostTrigger) {
      this.hp = 100; this.shield = 25; this.sprays = 1;
      this.alive = true; this.invulnUntil = 0; this.respawnTimer = 0;
      this.matchActive = true;
      if (isHostTrigger) {
        this.matchEndsAt = Date.now() + 8 * 60 * 1000;
        for (const s of this.spots) { s.active = true; s.respawnAt = 0; }
        for (const p of this.players.values()) { p.kills = 0; p.deaths = 0; p.medkits = 0; }
        this.net.send({ kind: 'match_start', spots: this.spots, matchEndsAt: this.matchEndsAt });
      }
      this._showScreen('hud');
      this._broadcastPlayer();
      await this._toggleCamera(true);
      this._startLoop();
      this._toast('MATCH LIVE! Hunt friends — watch GPS for Medkits!', 'med');
    }

    async _toggleCamera(forceOn = false) {
      const btn = document.getElementById('btn-cam-toggle');
      if (this.camActive && !forceOn) {
        if (this.camStream) this.camStream.getTracks().forEach(t => t.stop());
        this.camStream = null; this.camActive = false; this.video.srcObject = null;
        btn.textContent = 'CAM OFF';
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this._toast('Camera unavailable (use HTTPS or phone browser).', 'warn');
        btn.textContent = 'NO CAM';
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } }, audio: false
        });
        this.camStream = stream;
        this.video.srcObject = stream;
        await this.video.play();
        this.camActive = true;
        btn.textContent = 'CAM ON';
      } catch {
        this._toast('Camera permission blocked — GPS radar & honor hits still work!', 'warn');
        btn.textContent = 'NO CAM';
      }
    }

    _enemyTargets() {
      const out = [];
      for (const p of this.players.values()) {
        if (p.id === this.net.myId) continue;
        if (this.mode === 'teams' && p.team === this.myTeam) continue;
        out.push(p);
      }
      return out;
    }

    _calibratePrompt() {
      if (!this.camActive) { this._toast('Turn on camera first to calibrate a shirt color!', 'warn'); return; }
      const enemies = this._enemyTargets();
      const sig = this.cv.sampleCenterColor(this.video);
      if (!sig) { this._toast('Aim center reticle directly at a friend\'s shirt and retry!', 'warn'); return; }
      if (!enemies.length) {
        // Save as own shirt color if alone testing
        this.cv.setCalibrated(this.net.myId, sig);
        this._broadcastPlayer();
        this._toast(`Calibrated YOUR shirt color (${sig.hex})!`, 'med');
        return;
      }
      const target = enemies[0];
      this.cv.setCalibrated(target.id, sig);
      SFX.playClick();
      this._toast(`Locked custom color (${sig.hex}) for ${target.name}!`, 'med');
    }

    _fire() {
      if (!this.alive || this.fireCooldown > 0) return;
      SFX.unlock();
      SFX.playLaser(this.myGun);

      const gunCfg = {
        viper:   { dmg: 34, cd: 0.28, pierce: false, emp: false, label: 'VIPER' },
        pulse:   { dmg: 22, cd: 0.16, pierce: false, emp: false, label: 'PULSE' },
        rail:    { dmg: 62, cd: 0.92, pierce: true,  emp: false, label: 'RAIL' },
        scatter: { dmg: 40, cd: 0.58, pierce: false, emp: true,  label: 'SCATTER' }
      }[this.myGun] || { dmg: 34, cd: 0.28, pierce: false, emp: false, label: 'VIPER' };
      this.fireCooldown = gunCfg.cd;

      const enemies = this._enemyTargets();
      let hitTarget = this.lastLocked?.target || null;

      // In Hybrid mode, allow manual hit claim on nearest enemy if camera CV didn't lock
      if (!hitTarget && this.hitMode === 'hybrid' && enemies.length) {
        hitTarget = enemies[0];
      }

      if (!hitTarget) {
        this._toast('No enemy color locked in crosshair!', 'warn');
        return;
      }

      const proof = this.camActive ? this.cv.captureProof(this.video) : null;
      this.net.send({
        kind: 'hit',
        victimId: hitTarget.id,
        attackerId: this.net.myId,
        attackerName: this.myName,
        weapon: gunCfg.label,
        damage: gunCfg.dmg,
        pierceShield: gunCfg.pierce,
        empJam: gunCfg.emp,
        proof
      });
      SFX.playHit(true);
      navigator.vibrate?.(45);
      const traitNote = gunCfg.pierce ? ' [SHIELD PIERCE]' : gunCfg.emp ? ' [EMP JAM]' : '';
      this._toast(`${gunCfg.label} HIT ${hitTarget.name}! (-${gunCfg.dmg} HP)${traitNote}`, 'hit');
      if (proof) this._showProof(proof, `HIT ${hitTarget.name}`);
    }

    _handleIncomingHit(msg) {
      if (msg.victimId !== this.net.myId || !this.alive) return;
      if (Date.now() < this.invulnUntil) return;

      this.invulnUntil = Date.now() + 900; // prevents unfair instant double-burst
      let remain = msg.damage || 34;
      if (this.shield > 0 && !msg.pierceShield) {
        const abs = Math.min(this.shield, remain);
        this.shield -= abs;
        remain -= abs;
      }
      if (msg.empJam) {
        this.empJamUntil = Date.now() + 2600;
        this._toast('EMP DISRUPTED — Radar jammed for 2.6s!', 'warn');
      }
      this.hp = Math.max(0, this.hp - remain);
      this.dmgVig = 0.9;
      SFX.playHurt();
      navigator.vibrate?.([140, 60, 140]);
      if (msg.proof) this._showProof(msg.proof, `SHOT BY ${msg.attackerName}`);

      if (this.hp <= 0) {
        this.alive = false;
        this.respawnTimer = 6;
        const me = this.players.get(this.net.myId);
        if (me) me.deaths = (me.deaths || 0) + 1;
        this.net.send({
          kind: 'kill',
          attackerId: msg.attackerId,
          attackerName: msg.attackerName,
          victimId: this.net.myId,
          victimName: this.myName
        });
        document.getElementById('respawn-by').textContent = `Tagged by ${msg.attackerName}`;
        const rp = document.getElementById('respawn-proof');
        if (msg.proof) { rp.src = msg.proof; rp.style.display = 'block'; } else { rp.style.display = 'none'; }
        document.getElementById('respawn-overlay').classList.add('show');
        navigator.vibrate?.([300, 100, 300]);
      }
      this._broadcastPlayer();
    }

    _showProof(dataUrl, label) {
      document.getElementById('proof-img').src = dataUrl;
      document.getElementById('proof-txt').textContent = label;
      document.getElementById('proof-card').classList.add('show');
      this.proofTimer = 2.6;
    }

    _useMedSpray() {
      if (!this.alive || this.sprays <= 0 || this.hp >= this.maxHp) return;
      this.sprays--;
      this.hp = Math.min(this.maxHp, this.hp + 30);
      this.healVig = 0.8;
      SFX.playMedkit(false);
      navigator.vibrate?.(60);
      this._toast('✚ Used Med-Spray (+30 HP)!', 'med');
      this._broadcastPlayer();
    }

    _openBadge() {
      const col = CV.VEST_COLORS[this.myColor]?.hex || '#ff2e4d';
      const ov = document.getElementById('badge-overlay');
      ov.style.background = col;
      document.getElementById('badge-ring').style.background = 'rgba(0,0,0,0.28)';
      document.getElementById('badge-name').textContent = this.myName;
      document.getElementById('badge-color-lbl').textContent = `${CV.VEST_COLORS[this.myColor]?.name || ''} TARGET`;
      document.getElementById('badge-hp').textContent = `HP ${Math.ceil(this.hp)}`;
      ov.classList.add('show');
    }

    _checkMedkitPickups() {
      if (!this.alive || this.gps.lat === null) return;
      const now = Date.now();
      for (const s of this.spots) {
        if (!s.active) {
          if (now >= s.respawnAt) s.active = true;
          continue;
        }
        const d = GPS.haversine(this.gps.lat, this.gps.lng, s.lat, s.lng);
        if (d <= PICKUP_RADIUS_M && (this.hp < this.maxHp || (s.shield > 0 && this.shield < this.maxShield))) {
          s.active = false;
          s.respawnAt = now + s.respawn * 1000;
          const gained = Math.min(this.maxHp - this.hp, s.heal);
          this.hp = Math.min(this.maxHp, this.hp + s.heal);
          if (s.shield) this.shield = Math.min(this.maxShield, this.shield + s.shield);
          if (this.sprays < 2) this.sprays++;
          this.healVig = 0.9;
          const me = this.players.get(this.net.myId);
          if (me) me.medkits = (me.medkits || 0) + 1;

          SFX.playMedkit(s.type === 'mega_medkit');
          navigator.vibrate?.([70, 40, 70]);
          this._toast(`✚ Grabbed ${s.name}! +${gained || s.heal} HP`, 'med');
          this.net.send({ kind: 'medkit_taken', spotId: s.id, spotName: s.name, respawnAt: s.respawnAt, byName: this.myName });
          this._broadcastPlayer();
        }
      }
    }

    _checkWin() {
      if (this.mode === 'ffa') {
        for (const p of this.players.values()) {
          if ((p.kills || 0) >= this.targetKills) { this._endMatch(); return; }
        }
      } else {
        let r = 0, b = 0;
        for (const p of this.players.values()) {
          if (p.team === 'red') r += p.kills || 0;
          else b += p.kills || 0;
        }
        if (r >= this.targetKills || b >= this.targetKills) this._endMatch();
      }
    }

    _endMatch() {
      this.matchActive = false;
      this._stopLoop();
      document.getElementById('respawn-overlay').classList.remove('show');
      const rows = Array.from(this.players.values()).sort((a, b) => (b.kills || 0) - (a.kills || 0));
      document.getElementById('end-title').textContent = rows[0] ? `${rows[0].name} WINS!` : 'MATCH COMPLETE';
      document.getElementById('end-board').innerHTML = rows.map((p, i) => `
        <div class="p-row">
          <div><b>#${i + 1} ${p.name}</b></div>
          <div>${p.kills || 0} K · ${p.deaths || 0} D · ✚ ${p.medkits || 0}</div>
        </div>
      `).join('');
      this._showScreen('end');
    }

    _startLoop() {
      this._stopLoop();
      let last = performance.now();
      const tick = (now) => {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        this._tick(dt);
        if (this.matchActive) this.loopId = requestAnimationFrame(tick);
      };
      this.loopId = requestAnimationFrame(tick);
    }

    _stopLoop() {
      if (this.loopId) { cancelAnimationFrame(this.loopId); this.loopId = null; }
    }

    _tick(dt) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
      this.dmgVig = Math.max(0, this.dmgVig - dt * 2);
      this.healVig = Math.max(0, this.healVig - dt * 1.6);
      if (this.proofTimer > 0) {
        this.proofTimer -= dt;
        if (this.proofTimer <= 0) document.getElementById('proof-card').classList.remove('show');
      }

      // Respawn countdown
      if (!this.alive) {
        this.respawnTimer -= dt;
        document.getElementById('respawn-sec').textContent = Math.max(0, Math.ceil(this.respawnTimer));
        if (this.respawnTimer <= 0) {
          this.alive = true; this.hp = 100; this.shield = 25; this.invulnUntil = Date.now() + 2500;
          document.getElementById('respawn-overlay').classList.remove('show');
          this._broadcastPlayer();
          this._toast('BACK IN ACTION! Grab a Medkit if hurt.', 'med');
        }
      }

      // Real-time Camera Color Vest Lock
      if (this.camActive) {
        const scan = this.cv.scanTargets(this.video, this._enemyTargets());
        this.lastLocked = scan.locked;
        const ret = document.getElementById('cv-reticle');
        const lbl = document.getElementById('lock-label');
        const fbtn = document.getElementById('btn-fire');
        if (scan.locked) {
          ret.classList.add('locked');
          lbl.classList.add('locked');
          fbtn.classList.add('locked');
          lbl.textContent = `LOCKED: ${scan.locked.target.name} (${Math.round(scan.locked.confidence * 100)}%)`;
        } else {
          ret.classList.remove('locked');
          lbl.classList.remove('locked');
          fbtn.classList.remove('locked');
          lbl.textContent = this.hitMode === 'hybrid' ? 'AIM OR TAP TO TAG' : "AIM AT FRIEND'S COLOR VEST";
        }
      }

      // Outdoor GPS Medkit pickups
      this._checkMedkitPickups();

      // Match timer
      const rem = Math.max(0, Math.floor((this.matchEndsAt - Date.now()) / 1000));
      document.getElementById('hud-timer').textContent = `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
      if (rem <= 0 && this.net.isHost) { this.net.send({ kind: 'match_end' }); this._endMatch(); return; }

      // Update HUD bars & score
      document.getElementById('hud-hp-val').textContent = Math.ceil(this.hp);
      document.getElementById('hud-hp-fill').style.width = `${this.hp}%`;
      document.getElementById('hud-sh-val').textContent = Math.ceil(this.shield);
      document.getElementById('hud-sh-fill').style.width = `${(this.shield / this.maxShield) * 100}%`;
      document.getElementById('hud-spray-cnt').textContent = this.sprays;
      document.getElementById('vig-dmg').style.opacity = this.dmgVig;
      document.getElementById('vig-heal').style.opacity = this.healVig;
      document.getElementById('badge-hp').textContent = `HP ${Math.ceil(this.hp)}`;

      const me = this.players.get(this.net.myId);
      if (this.mode === 'teams') {
        let r = 0, b = 0;
        for (const p of this.players.values()) { if (p.team === 'red') r += p.kills || 0; else b += p.kills || 0; }
        document.getElementById('hud-score-left').textContent = `RED ${r}`;
        document.getElementById('hud-score-right').textContent = `BLUE ${b}`;
      } else {
        document.getElementById('hud-score-left').textContent = `KILLS ${me?.kills || 0}`;
        document.getElementById('hud-score-right').textContent = `GOAL ${this.targetKills}`;
      }

      const activeMeds = this.spots.filter(s => s.active).length;
      document.getElementById('hud-med-active').textContent = `${activeMeds}/${this.spots.length}`;

      // Nearest medkit compass
      let nearest = null, bestD = Infinity;
      if (this.gps.lat !== null) {
        for (const s of this.spots) {
          if (!s.active) continue;
          const d = GPS.haversine(this.gps.lat, this.gps.lng, s.lat, s.lng);
          if (d < bestD) { bestD = d; nearest = s; }
        }
      }
      const mc = document.getElementById('med-compass');
      if (nearest) {
        const brg = GPS.bearingDeg(this.gps.lat, this.gps.lng, nearest.lat, nearest.lng);
        const rel = brg - this.gps.heading;
        document.getElementById('med-arrow').style.transform = `rotate(${Math.round(rel)}deg)`;
        document.getElementById('med-dist').textContent = `✚ ${nearest.name} · ${Math.round(bestD)}m`;
        mc.classList.toggle('urgent', this.hp < 55);
      } else {
        document.getElementById('med-dist').textContent = 'RESPAWNING...';
        mc.classList.remove('urgent');
      }

      this._drawRadar(document.getElementById('hud-radar'), 45);
    }

    _drawRadar(canvas, rangeM) {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const sz = canvas.width;
      const r = sz * 0.5;
      const scale = r / rangeM;

      ctx.clearRect(0, 0, sz, sz);
      ctx.save();
      ctx.beginPath();
      ctx.arc(r, r, r - 2, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = 'rgba(4, 12, 26, 0.88)';
      ctx.fillRect(0, 0, sz, sz);

      // Distance rings
      ctx.strokeStyle = 'rgba(0,240,255,0.16)';
      ctx.lineWidth = 1;
      for (const f of [0.33, 0.66]) {
        ctx.beginPath(); ctx.arc(r, r, r * f, 0, Math.PI * 2); ctx.stroke();
      }

      const lat0 = this.gps.lat ?? this.anchorLat;
      const lng0 = this.gps.lng ?? this.anchorLng;

      if (lat0 !== null && lng0 !== null) {
        ctx.translate(r, r);
        ctx.rotate(-(this.gps.heading || 0) * Math.PI / 180);

        // Medkit spots
        for (const s of this.spots) {
          const { east, north } = GPS.toLocalMeters(lat0, lng0, s.lat, s.lng);
          const px = east * scale, py = -north * scale;
          ctx.fillStyle = !s.active ? 'rgba(130,150,170,0.4)' : (s.type === 'mega_medkit' ? '#ffe040' : '#22f57a');
          if (s.active) {
            ctx.fillRect(px - 4.5, py - 1.5, 9, 3);
            ctx.fillRect(px - 1.5, py - 4.5, 3, 9);
          } else {
            ctx.beginPath(); ctx.arc(px, py, 2.5, 0, Math.PI * 2); ctx.fill();
          }
        }

        // Friends (when radar ON or same team — hidden briefly while EMP jammed!)
        const jammed = Date.now() < this.empJamUntil;
        if (!jammed) {
          for (const p of this.players.values()) {
            if (p.id === this.net.myId || p.lat === null || p.lng === null) continue;
            const isAlly = (this.mode === 'teams' && p.team === this.myTeam);
            if (this.radarMode === 'off' && !isAlly) continue;
            const { east, north } = GPS.toLocalMeters(lat0, lng0, p.lat, p.lng);
            ctx.fillStyle = isAlly ? '#00f0ff' : (CV.VEST_COLORS[p.colorId]?.hex || '#ff2e4d');
            ctx.beginPath(); ctx.arc(east * scale, -north * scale, 4, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
      ctx.restore();

      // Player center chevron
      ctx.save();
      ctx.translate(r, r);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.5, 4); ctx.lineTo(0, 1.5); ctx.lineTo(-4.5, 4); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.PW_PVP = new RealPvpApp();
  });
})();
