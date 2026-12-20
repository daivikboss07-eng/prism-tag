/* Pulse Wars AR — Main Game Controller, Medkit Spots, AR Camera & Progression */
(function () {
  const D = window.PW_DATA;
  const SFX = window.PW_AUDIO;
  const AI = window.PW_AI;

  class PulseWarsGame {
    constructor() {
      this.save = D.loadSave();
      SFX.muted = this.save.muted;

      this.canvas = document.getElementById('game-canvas');
      this.radarCanvas = document.getElementById('radar-canvas');
      this.radarCtx = this.radarCanvas ? this.radarCanvas.getContext('2d') : null;
      this.arVideo = document.getElementById('ar-video');
      this.renderer = new window.PW_RENDERER(this.canvas);

      this.screen = 'lobby'; // lobby | playing | paused | gameover
      this.mode = 'solo';    // solo | ffa | teams
      this.roomCode = D.genRoomCode();
      this.arActive = false;
      this.arStream = null;
      this.gyroActive = false;
      this.baseGyroAlpha = null;

      this.time = 0;
      this.lastFrame = 0;
      this.rafId = null;
      this.matchTime = 0;
      this.matchLimit = 180;
      this.wave = 1;
      this.wavePending = 0;
      this.scores = { alpha: 0, omega: 0, player: 0 };
      this.matchStats = { tags: 0, deaths: 0, medkits: 0, streak: 0, bestStreak: 0, dmg: 0 };

      this.player = this._freshPlayer();
      this.entities = [];
      this.pickups = [];
      this.beams = [];
      this.particles = [];
      this.popups = [];
      this.flashbangs = [];
      this.killFeed = [];
      const kf = document.getElementById('kill-feed');
      if (kf) kf.innerHTML = '';

      this.bobPhase = 0;
      this.recoilVisual = 0;
      this.muzzleFlash = 0;
      this.screenShake = 0;
      this.pulseRamp = 0;
      this.hitMarker = 0;
      this.hitMarkerCrit = false;
      this.damageVignette = 0;
      this.healVignette = 0;
      this.flashWhite = 0;
      this.tagCardTimer = 0;

      // Controls
      this.keys = {};
      this.mouseDown = false;
      this.dragging = false;
      this.lastPtrX = 0;
      this.lastPtrY = 0;
      this.pointerLocked = false;
      this.touchMove = { x: 0, y: 0, id: null };
      this.touchLook = { id: null, x: 0, y: 0 };

      this._bindEvents();
      this._initPickups();
      this._refreshLobbyUI();
      this._renderLobbyBgLoop();
    }

    _freshPlayer() {
      return {
        x: 0, y: 1.65, z: 21.5,
        yaw: 0, pitch: 0,
        hp: 100, maxHp: 100,
        shield: 25, maxShield: 75,
        heat: 0, overheated: false, overTimer: 0,
        coolBoost: 0, overcharge: 0,
        fireCooldown: 0,
        flashCd: 0, coolCd: 0,
        medSprays: 1,
        dashCd: 0,
        alive: true,
        respawnTimer: 0
      };
    }

    _initPickups() {
      this.pickups = D.PICKUP_SPOTS.map(s => ({
        ...s,
        active: true,
        respawnTimer: 0
      }));
    }

    _weapon() {
      return D.WEAPONS[this.save.selectedWeapon] || D.WEAPONS.viper;
    }

    _tracerColor() {
      const tr = D.getTracer(this.save.selectedTracer);
      return tr.color || this._weapon().tracerDefault;
    }

    startMatch(mode) {
      SFX.unlock();
      SFX.playClick();
      this.mode = mode || this.mode;
      this.screen = 'playing';
      this.matchTime = this.mode === 'solo' ? 0 : 180;
      this.wave = 1;
      this.wavePending = 0;
      this.scores = { alpha: 0, omega: 0, player: 0 };
      this.matchStats = { tags: 0, deaths: 0, medkits: 0, streak: 0, bestStreak: 0, dmg: 0 };
      this.player = this._freshPlayer();
      this.entities = [];
      this.beams = [];
      this.particles = [];
      this.popups = [];
      this.flashbangs = [];
      this.killFeed = [];
      const kf = document.getElementById('kill-feed');
      if (kf) kf.innerHTML = '';
      this.hitMarker = 0;
      this.damageVignette = 0;
      this.healVignette = 0;
      this.flashWhite = 0;

      this._initPickups();

      if (this.mode === 'solo') {
        this.player.x = 0; this.player.z = 16; this.player.yaw = 0;
        this._spawnWave(1);
        this.pushToast('SOLO WAVE 1 · Drones incoming! Grab Medkits at marked spots.', 'info');
      } else if (this.mode === 'ffa') {
        this.player.x = 0; this.player.z = 21; this.player.yaw = 0;
        const ffaSpawns = [
          { x: -18, z: -14 }, { x: 18, z: -14 }, { x: 0, z: -21 }
        ];
        for (let i = 0; i < 3; i++) {
          this.entities.push(this._makeBot(D.BOT_PROFILES[i], 'ffa_' + i, ffaSpawns[i].x, ffaSpawns[i].z, false));
        }
        this.pushToast('FREE-FOR-ALL · First to 12 tags! Contest CENTER PAD Mega Medkit.', 'info');
      } else {
        // 3v3 Teams
        this.player.x = 0; this.player.z = 21.5; this.player.yaw = 0;
        const allies = [
          { p: D.BOT_PROFILES[4], x: -11, z: 20.5 },
          { p: D.BOT_PROFILES[5], x:  11, z: 20.5 }
        ];
        const enemies = [
          { p: D.BOT_PROFILES[0], x: -11, z: -20.5 },
          { p: D.BOT_PROFILES[1], x:   0, z: -21.5 },
          { p: D.BOT_PROFILES[2], x:  11, z: -20.5 }
        ];
        for (const a of allies) {
          const b = this._makeBot(a.p, 'alpha', a.x, a.z, true);
          b.color = '#00f0ff';
          this.entities.push(b);
        }
        for (const en of enemies) {
          const b = this._makeBot(en.p, 'omega', en.x, en.z, false);
          b.color = '#ff3ea5';
          this.entities.push(b);
        }
        this.pushToast(`SQUAD 3v3 · Room ${this.roomCode} · First team to 20 tags!`, 'info');
      }

      this._showScreen('hud');
      this._updateHud();
      this.renderer.resize();
      this.lastFrame = performance.now();
      if (this.rafId) cancelAnimationFrame(this.rafId);
      const tick = (now) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
        this.lastFrame = now;
        this._update(dt);
        this._render();
        if (this.screen === 'playing' || this.screen === 'paused') {
          this.rafId = requestAnimationFrame(tick);
        }
      };
      this.rafId = requestAnimationFrame(tick);
    }

    _makeBot(profile, team, x, z, isAlly) {
      return {
        id: profile.name + '_' + Math.random().toString(36).slice(2, 6),
        kind: 'bot',
        name: profile.name,
        team,
        isAlly,
        color: profile.color,
        card: profile.card,
        weapon: profile.weapon,
        x, y: 1.1, z,
        radius: 0.62,
        hp: 100, maxHp: 100,
        shield: 15,
        speed: 4.3 + Math.random() * 0.9,
        fireRate: profile.weapon === 'rail' ? 1.7 : profile.weapon === 'pulse' ? 0.58 : 0.95,
        fireCooldown: 0.8 + Math.random() * 0.8,
        damage: profile.weapon === 'rail' ? 16 : profile.weapon === 'pulse' ? 6 : 9,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        strafeTimer: 1.6,
        phase: Math.random() * 6.28,
        state: 'engage',
        hitFlash: 0,
        stunned: 0,
        moving: false,
        alive: true,
        respawnTimer: 0,
        tags: 0
      };
    }

    respawnBot(e) {
      const sp = D.SPAWN_POINTS[Math.floor(Math.random() * D.SPAWN_POINTS.length)];
      e.x = sp.x + (Math.random() - 0.5) * 3;
      e.z = sp.z + (Math.random() - 0.5) * 2;
      e.hp = e.maxHp;
      e.shield = 15;
      e.alive = true;
      e.stunned = 0;
      e.fireCooldown = 1.0;
    }

    _spawnWave(waveNum) {
      this.wave = waveNum;
      const isBossWave = (waveNum % 3 === 0);
      if (isBossWave) {
        const bName = D.BOSS_NAMES[(Math.floor(waveNum / 3) - 1) % D.BOSS_NAMES.length];
        const ang = Math.random() * Math.PI * 2;
        const dist = this.arActive ? 14 : 15;
        const boss = {
          id: 'boss_' + waveNum,
          kind: 'boss',
          name: bName,
          team: 'drones',
          color: '#ff3ea5',
          x: this.arActive ? this.player.x + Math.sin(ang) * dist : 0,
          y: 2.35,
          z: this.arActive ? this.player.z - Math.cos(ang) * dist : -6,
          radius: 1.75,
          hp: 360 + waveNum * 110,
          maxHp: 360 + waveNum * 110,
          shield: 0,
          speed: 2.8,
          fireRate: 1.25,
          fireCooldown: 1.4,
          damage: 14,
          strafeDir: 1,
          strafeTimer: 3.0,
          overchargeTimer: 6.5,
          overcharging: 0,
          phase: 0,
          hitFlash: 0,
          stunned: 0,
          alive: true
        };
        this.entities.push(boss);
        SFX.playBossSiren();
        this.pushToast(`⚠ BOSS WAVE ${waveNum}: ${bName} DETECTED!`, 'warn');
        // Plus 2 escort drones
        for (let i = 0; i < 2; i++) this.spawnDrone('scout');
      } else {
        const count = 3 + Math.min(5, waveNum);
        for (let i = 0; i < count; i++) {
          let dt = 'scout';
          if (waveNum >= 2 && i % 3 === 1) dt = 'striker';
          if (waveNum >= 2 && i === count - 1) dt = 'shield';
          this.spawnDrone(dt);
        }
        this.pushToast(`WAVE ${waveNum} · ${count} AR Drones deployed!`, 'info');
      }
      // Refresh one medkit spot each wave
      const deadMed = this.pickups.find(p => !p.active && p.type.includes('medkit'));
      if (deadMed) { deadMed.active = true; deadMed.respawnTimer = 0; }
    }

    spawnDrone(droneType, x, z) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 10 + Math.random() * 10;
      const px = x !== undefined ? x : (this.arActive ? this.player.x + Math.sin(ang) * dist : Math.sin(ang) * dist);
      const pz = z !== undefined ? z : (this.arActive ? this.player.z - Math.cos(ang) * dist : Math.cos(ang) * (dist - 4));
      const cfg = droneType === 'shield'
        ? { name: 'SHIELD DRONE', color: '#00f0ff', hp: 85, shield: 60, speed: 3.2, dmg: 10, rof: 1.5, r: 0.92, y: 2.0 }
        : droneType === 'striker'
        ? { name: 'STRIKER', color: '#ff3366', hp: 70, shield: 0, speed: 4.5, dmg: 11, rof: 1.05, r: 0.72, y: 1.85 }
        : { name: 'SCOUT', color: '#ffb020', hp: 50, shield: 0, speed: 5.2, dmg: 7, rof: 1.55, r: 0.65, y: 1.95 };

      this.entities.push({
        id: droneType + '_' + Math.random().toString(36).slice(2, 6),
        kind: 'drone',
        droneType,
        name: cfg.name,
        team: 'drones',
        color: cfg.color,
        x: Math.max(-22, Math.min(22, px)),
        y: cfg.y,
        baseY: cfg.y,
        z: Math.max(-22, Math.min(22, pz)),
        radius: cfg.r,
        hp: cfg.hp + this.wave * 8,
        maxHp: cfg.hp + this.wave * 8,
        shield: cfg.shield,
        maxShield: cfg.shield,
        speed: cfg.speed,
        fireRate: cfg.rof,
        fireCooldown: 1.0 + Math.random() * 1.1,
        damage: cfg.dmg,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        strafeTimer: 1.5,
        phase: Math.random() * 6.28,
        hitFlash: 0,
        stunned: 0,
        alive: true
      });
    }

    _update(dt) {
      if (this.screen !== 'playing') return;
      this.time += dt;

      // Match timer
      if (this.mode === 'solo') {
        this.matchTime += dt;
      } else {
        this.matchTime -= dt;
        if (this.matchTime <= 0) { this.matchTime = 0; this._endMatch(); return; }
      }

      // Visual FX decay
      this.recoilVisual = Math.max(0, this.recoilVisual - dt * 6);
      this.muzzleFlash = Math.max(0, this.muzzleFlash - dt * 11);
      this.screenShake = Math.max(0, this.screenShake - dt * 3.8);
      if (!this.mouseDown || this._weapon().id !== 'pulse') this.pulseRamp = Math.max(0, this.pulseRamp - dt * 2.2);
      this.hitMarker = Math.max(0, this.hitMarker - dt * 5);
      this.damageVignette = Math.max(0, this.damageVignette - dt * 2.2);
      this.healVignette = Math.max(0, this.healVignette - dt * 1.8);
      this.flashWhite = Math.max(0, this.flashWhite - dt * 1.2);
      if (this.tagCardTimer > 0) {
        this.tagCardTimer -= dt;
        if (this.tagCardTimer <= 0) document.getElementById('tag-card-popup').classList.remove('show');
      }

      this._updatePlayer(dt);
      this._updatePickups(dt);
      this._updateFlashbangs(dt);
      AI.updateEntities(dt, this);

      // Solo wave progression
      if (this.mode === 'solo') {
        const aliveEnemies = this.entities.filter(e => e.alive && (e.kind === 'drone' || e.kind === 'boss')).length;
        if (aliveEnemies === 0) {
          if (this.wavePending <= 0) this.wavePending = 2.2;
          else {
            this.wavePending -= dt;
            if (this.wavePending <= 0) this._spawnWave(this.wave + 1);
          }
        }
      }

      // Beams, particles & popups decay
      for (let i = this.beams.length - 1; i >= 0; i--) {
        this.beams[i].life -= dt;
        if (this.beams[i].life <= 0) this.beams.splice(i, 1);
      }
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
        pt.vy -= 9 * dt;
        if (pt.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.life -= dt;
        pop.y += dt * 1.25;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }

      this._updateHud();
    }

    _updatePlayer(dt) {
      const p = this.player;
      const w = this._weapon();

      // Cooldowns
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      p.flashCd = Math.max(0, p.flashCd - dt);
      p.coolCd = Math.max(0, p.coolCd - dt);
      p.coolBoost = Math.max(0, p.coolBoost - dt);
      p.overcharge = Math.max(0, p.overcharge - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);

      // Respawn if tagged out
      if (!p.alive) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.alive = true;
          p.hp = p.maxHp;
          p.shield = 25;
          p.heat = 0; p.overheated = false;
          const sp = D.SPAWN_POINTS[this.mode === 'teams' ? Math.floor(Math.random() * 3) : Math.floor(Math.random() * D.SPAWN_POINTS.length)];
          p.x = sp.x; p.z = sp.z; p.yaw = sp.yaw || 0;
          this.pushToast('RESPAWNED · Get back in the fight!', 'info');
        }
        return;
      }

      // Heat & Overheat cooling
      if (p.overheated) {
        p.overTimer -= dt;
        p.heat = Math.max(0, p.heat - (100 / w.overheatPenalty) * dt);
        if (p.overTimer <= 0 || p.heat <= 5) {
          p.overheated = false;
          p.heat = 0;
        }
      } else {
        const rate = p.coolBoost > 0 ? w.coolRate * 2.5 : w.coolRate;
        p.heat = Math.max(0, p.heat - rate * dt);
      }

      // Movement (WASD / Arrow keys + Mobile virtual thumbstick)
      let fwd = 0, str = 0;
      if (this.keys['KeyW'] || this.keys['ArrowUp']) fwd += 1;
      if (this.keys['KeyS'] || this.keys['ArrowDown']) fwd -= 1;
      if (this.keys['KeyD']) str += 1;
      if (this.keys['KeyA']) str -= 1;
      // Arrow left/right turn smoothly if no pointer lock
      if (this.keys['ArrowLeft']) p.yaw -= 2.2 * dt;
      if (this.keys['ArrowRight']) p.yaw += 2.2 * dt;

      fwd += -this.touchMove.y;
      str += this.touchMove.x;

      const mag = Math.hypot(fwd, str);
      if (mag > 0.05) {
        const sprinting = this.keys['ShiftLeft'] || this.keys['ShiftRight'];
        const speed = (sprinting ? 10.6 : 7.6) * Math.min(1, mag);
        const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw);
        const rx = Math.cos(p.yaw), rz = Math.sin(p.yaw);
        p.x += ((fx * fwd + rx * str) / mag) * speed * dt;
        p.z += ((fz * fwd + rz * str) / mag) * speed * dt;
        this.bobPhase += dt * (sprinting ? 12 : 8.5);
        if (!this.arActive) AI.pushOutOfWalls(p, 0.72, D.ARENA_WALLS, D.ARENA_HALF - 0.8);
      }

      // Auto-fire while holding trigger/mouse
      if (this.mouseDown && (w.auto || p.fireCooldown <= 0)) {
        this.fireWeapon();
      }
    }

    _updatePickups(dt) {
      const p = this.player;
      for (const pk of this.pickups) {
        if (!pk.active) {
          pk.respawnTimer -= dt;
          if (pk.respawnTimer <= 0) {
            pk.active = true;
            if (pk.type === 'mega_medkit') {
              this.pushToast(`✚ MEGA MEDKIT ready at ${pk.name}!`, 'med');
            }
          }
          continue;
        }

        // Player walk-over collection
        if (p.alive) {
          const d = Math.hypot(p.x - pk.x, p.z - pk.z);
          if (d < 2.25 && this._canUsePickup(p, pk)) {
            this._collectPickup(pk, p, true);
            continue;
          }
        }

        // AI Bot walk-over collection (creates awesome fights over medkit spots!)
        for (const e of this.entities) {
          if (!e.alive || e.kind !== 'bot') continue;
          const d = Math.hypot(e.x - pk.x, e.z - pk.z);
          if (d < 2.1 && this._canUsePickup(e, pk)) {
            this._collectPickup(pk, e, false);
            break;
          }
        }
      }
    }

    _canUsePickup(unit, pk) {
      if (pk.type === 'mega_medkit') return unit.hp < unit.maxHp || unit.shield < 75;
      if (pk.type.includes('medkit') || pk.type === 'trauma_kit') return unit.hp < unit.maxHp;
      if (pk.type === 'shield_cell') return unit.shield < 75;
      return true; // overcharge always useful
    }

    _collectPickup(pk, unit, isPlayer) {
      pk.active = false;
      pk.respawnTimer = pk.respawn;

      if (pk.heal > 0) {
        const gained = Math.min(unit.maxHp - unit.hp, pk.heal);
        unit.hp = Math.min(unit.maxHp, unit.hp + pk.heal);
        if (isPlayer) {
          this.matchStats.medkits++;
          this.save.stats.medkits++;
          this.healVignette = 0.85;
          // Also refill emergency Med-Spray charge!
          if (unit.medSprays < 2) unit.medSprays++;
          SFX.playMedkit(pk.type === 'mega_medkit');
          this._addPopup(pk.x, 1.5, pk.z, `+${Math.round(gained || pk.heal)} HP`, pk.type === 'mega_medkit' ? '#ffd93d' : '#39ff88', true);
          this.pushToast(`✚ ${pk.type === 'mega_medkit' ? 'MEGA MEDKIT' : pk.type === 'trauma_kit' ? 'TRAUMA KIT' : 'MEDKIT'} grabbed at ${pk.name} (+${Math.round(gained || pk.heal)} HP)`, 'med');
        } else {
          this._addPopup(unit.x, 2.0, unit.z, `+${pk.heal} HP`, '#39ff88', false);
          this.pushToast(`${unit.name} grabbed ${pk.name} Medkit!`, 'warn');
        }
      }
      if (pk.shield > 0) {
        unit.shield = Math.min(75, unit.shield + pk.shield);
        if (isPlayer && pk.heal === 0) {
          SFX.playShield();
          this._addPopup(pk.x, 1.5, pk.z, `+${pk.shield} SHIELD`, '#00f0ff', true);
          this.pushToast(`🛡 SHIELD CELL grabbed at ${pk.name}!`, 'info');
        }
      }
      if (pk.type === 'overcharge' && isPlayer) {
        unit.overcharge = 8.0;
        unit.coolBoost = 8.0;
        unit.heat = 0; unit.overheated = false;
        SFX.playLoot();
        this._addPopup(pk.x, 1.5, pk.z, `OVERCHARGE!`, '#ff3ea5', true);
        this.pushToast(`⚡ OVERCHARGE from ${pk.name}! 8s Rapid Fire + Zero Heat`, 'info');
      }

      // Burst particles
      const pCol = pk.type === 'mega_medkit' ? '#ffd93d' : pk.type === 'shield_cell' ? '#00f0ff' : pk.type === 'overcharge' ? '#ff3ea5' : '#39ff88';
      this._burst(pk.x, 0.9, pk.z, pCol, 14);
    }

    fireWeapon() {
      const p = this.player;
      if (!p.alive || this.screen !== 'playing') return;
      if (p.fireCooldown > 0 || p.overheated) return;

      const w = this._weapon();
      // PULSE Trait: Momentum Ramp — fires up to 42% faster while sustained!
      let rof = w.fireRate;
      if (w.rampUp) {
        this.pulseRamp = Math.min(1, this.pulseRamp + 0.14);
        rof = w.fireRate * (1 - this.pulseRamp * 0.42);
      } else {
        this.pulseRamp = 0;
      }
      p.fireCooldown = p.overcharge > 0 ? rof * 0.62 : rof;
      if (p.coolBoost <= 0 && p.overcharge <= 0) {
        p.heat += w.heatPerShot;
        if (p.heat >= 100) {
          p.heat = 100;
          p.overheated = true;
          p.overTimer = w.overheatPenalty;
          SFX.playOverheat();
          this.pushToast('BLASTER OVERHEATED — Press [Q] to vent', 'warn');
        }
      }

      this.recoilVisual = Math.min(1, this.recoilVisual + (w.id === 'rail' || w.id === 'scatter' ? 0.95 : 0.6));
      this.muzzleFlash = 1.0;
      this.screenShake = Math.min(1, this.screenShake + (w.shake || 0.16));
      SFX.playLaser(w.id);

      const tCol = this._tracerColor();
      const pellets = w.pellets || 1;
      const rx = Math.cos(p.yaw), rz = Math.sin(p.yaw);

      for (let i = 0; i < pellets; i++) {
        const sp = (Math.random() - 0.5) * w.spread;
        const yaw = p.yaw + sp;
        const pitch = p.pitch + (Math.random() - 0.5) * w.spread * (pellets > 1 ? 0.72 : 1);
        const dirX = Math.sin(yaw) * Math.cos(pitch);
        const dirY = Math.sin(pitch);
        const dirZ = -Math.cos(yaw) * Math.cos(pitch);

        const mx = p.x + rx * 0.28 + dirX * 0.6;
        const my = p.y - 0.22 + dirY * 0.6;
        const mz = p.z + rz * 0.28 + dirZ * 0.6;

        // 1. Check wall hit distance first
        let wallDist = w.range;
        let hitWall = false;
        if (!this.arActive) {
          for (const box of D.ARENA_WALLS) {
            const d = this._rayBoxDist(p.x, p.y, p.z, dirX, dirY, dirZ, box, wallDist);
            if (d !== null && d < wallDist) { wallDist = d; hitWall = true; }
          }
        }

        // 2. Check Shoot-to-Grab Medkit tether (only on primary pellet)
        let grabbedMed = null;
        let beamDist = wallDist;
        if (i === 0) {
          for (const pk of this.pickups) {
            if (!pk.active) continue;
            const t = this._raySphereDist(p.x, p.y, p.z, dirX, dirY, dirZ, pk.x, 0.9, pk.z, 0.95);
            if (t !== null && t < beamDist && t < 19 && this._canUsePickup(p, pk)) {
              beamDist = t; grabbedMed = pk; hitWall = false;
            }
          }
        }

        // 3. Collect enemy hits along ray (RAIL pierces ALL targets in line!)
        const hits = [];
        for (const e of this.entities) {
          if (!e.alive || e.isAlly) continue;
          const cy = e.kind === 'bot' ? 1.05 : e.y;
          const hr = e.kind === 'boss' ? e.radius * 1.1 : e.kind === 'drone' ? e.radius * 1.15 : 0.72;
          const t = this._raySphereDist(p.x, p.y, p.z, dirX, dirY, dirZ, e.x, cy, e.z, hr);
          if (t !== null && t < wallDist) {
            const hx = p.x + dirX * t, hy = p.y + dirY * t, hz = p.z + dirZ * t;
            const crit = e.kind === 'bot' ? hy > 1.48 : Math.hypot(hx - e.x, hy - cy, hz - e.z) < hr * 0.55;
            hits.push({ e, t, hx, hy, hz, crit });
          }
        }
        hits.sort((a, b) => a.t - b.t);

        if (grabbedMed && (!hits.length || beamDist < hits[0].t)) {
          this.beams.push({ x1: mx, y1: my, z1: mz, x2: p.x + dirX * beamDist, y2: p.y + dirY * beamDist, z2: p.z + dirZ * beamDist, color: tCol, width: w.beamWidth, life: w.beamLife, maxLife: w.beamLife, seed: Math.random() });
          this._collectPickup(grabbedMed, p, true);
          continue;
        }

        const targetsHit = w.pierceTargets ? hits : (hits.length ? [hits[0]] : []);
        const endDist = w.pierceTargets ? wallDist : (hits.length ? hits[0].t : wallDist);
        const endX = p.x + dirX * endDist, endY = p.y + dirY * endDist, endZ = p.z + dirZ * endDist;
        this.beams.push({ x1: mx, y1: my, z1: mz, x2: endX, y2: endY, z2: endZ, color: tCol, width: w.beamWidth, life: w.beamLife, maxLife: w.beamLife, seed: Math.random() });

        for (const h of targetsHit) {
          const dmg = Math.round(w.damage * (h.crit ? w.critMult : 1));
          this._damageEntity(h.e, dmg, h.crit, h.hx, h.hy, h.hz, w);
        }
        if (!targetsHit.length && hitWall) {
          this._burst(endX, endY, endZ, tCol === 'rainbow' ? '#ffffff' : tCol, pellets > 1 ? 3 : 5);
        }
      }
    }

    _damageEntity(e, dmg, crit, hx, hy, hz, weapon = null) {
      const w = weapon || this._weapon();
      e.hitFlash = 0.1;
      this.hitMarker = 1.0;
      this.hitMarkerCrit = crit;
      this.matchStats.dmg += dmg;
      SFX.playHit(crit);

      // PULSE Trait: hitting targets refunds a bit of heat!
      if (w.hitCoolRefund && !this.player.overheated) {
        this.player.heat = Math.max(0, this.player.heat - w.hitCoolRefund);
      }
      // SCATTER Trait: EMP slow disrupt!
      if (w.empSlow > 0) e.slowTimer = Math.max(e.slowTimer || 0, w.empSlow);

      let remain = dmg;
      // RAIL Trait: ignores enemy shields completely!
      if (e.shield > 0 && !w.pierceShield) {
        const absorbed = Math.min(e.shield, remain);
        e.shield -= absorbed;
        remain -= absorbed;
      }
      e.hp -= remain;
      this._burst(hx, hy, hz, crit ? '#ffe64d' : e.color, crit ? 10 : 6);
      const popLbl = w.pierceShield && e.shield > 0 ? `PIERCE ${dmg}` : (crit ? `CRIT ${dmg}` : `${dmg}`);
      this._addPopup(hx, hy + 0.3, hz, popLbl, w.pierceShield ? '#f2c94c' : (crit ? '#ffe64d' : '#ffffff'), crit);

      if (e.hp <= 0) {
        e.alive = false;
        e.hp = 0;
        this.matchStats.tags++;
        this.matchStats.streak++;
        if (this.matchStats.streak > this.matchStats.bestStreak) this.matchStats.bestStreak = this.matchStats.streak;
        SFX.playTag();
        this._burst(e.x, e.kind === 'bot' ? 1.1 : e.y, e.z, e.color, e.kind === 'boss' ? 42 : 20);

        if (this.mode === 'solo') {
          this.scores.player += e.kind === 'boss' ? 500 : 100;
          if (e.kind === 'boss') {
            this.pushToast(`♛ BOSS DEFEATED: ${e.name}! MEGA MEDKIT DROPPED!`, 'med');
            this.save.lbucks += 60;
            this.save.crates++;
            // Force spawn MEGA MEDKIT right at CENTER PAD!
            const center = this.pickups.find(p => p.id === 'center_pad');
            if (center) { center.active = true; center.respawnTimer = 0; }
          } else if (Math.random() < 0.28) {
            // Random spot medkit refresh on drone kill
            const inactive = this.pickups.find(p => !p.active && p.type.includes('medkit'));
            if (inactive) { inactive.active = true; inactive.respawnTimer = 0; this.pushToast(`✚ Medkit respawned at ${inactive.name}!`, 'med'); }
          }
        } else if (this.mode === 'ffa') {
          this.scores.player++;
          e.respawnTimer = 4.0;
          if (this.scores.player >= 12) this._endMatch();
        } else {
          this.scores.alpha++;
          e.respawnTimer = 4.5;
          if (this.scores.alpha >= 20) this._endMatch();
        }

        this._showTagCard(this.save.playerName, e.name, this._weapon().name, this.save.selectedCard, false);
        this._pushFeed(`${this.save.playerName} tagged ${e.name}`);
      }
    }

    entityShoot(shooter, target, dmgMult = 1) {
      const dist = Math.hypot(target.x - shooter.x, target.z - shooter.z);
      SFX.playEnemyShot(dist);

      const accuracy = shooter.stunned > 0 ? 0.08 : (shooter.kind === 'boss' ? 0.58 : 0.36);
      const hit = Math.random() < accuracy;
      const spread = hit ? 0.25 : 2.2;
      const ex = target.x + (Math.random() - 0.5) * spread;
      const ey = (target.isPlayer ? 1.4 : (target.y || 1.1)) + (Math.random() - 0.5) * 0.5;
      const ez = target.z + (Math.random() - 0.5) * spread;

      this.beams.push({
        x1: shooter.x, y1: shooter.kind === 'bot' ? 1.25 : shooter.y, z1: shooter.z,
        x2: ex, y2: ey, z2: ez,
        color: shooter.color, width: shooter.kind === 'boss' ? 5 : 2.2, life: 0.14, maxLife: 0.14, seed: Math.random()
      });

      if (!hit) return;
      const dmg = Math.round(shooter.damage * dmgMult);
      if (target.isPlayer) {
        this._damagePlayer(dmg, shooter);
      } else {
        const bot = target.ref;
        bot.hitFlash = 0.1;
        bot.hp -= dmg;
        if (bot.hp <= 0) {
          bot.alive = false;
          bot.respawnTimer = 4.5;
          shooter.tags = (shooter.tags || 0) + 1;
          this._pushFeed(`${shooter.name} tagged ${bot.name}`);
          if (this.mode === 'teams') {
            if (shooter.team === 'alpha') this.scores.alpha++;
            else this.scores.omega++;
            if (this.scores.alpha >= 20 || this.scores.omega >= 20) this._endMatch();
          }
        }
      }
    }

    _damagePlayer(dmg, attacker) {
      const p = this.player;
      if (!p.alive) return;
      let remain = dmg;
      if (p.shield > 0) {
        const abs = Math.min(p.shield, remain);
        p.shield -= abs;
        remain -= abs;
      }
      p.hp -= remain;
      this.damageVignette = Math.min(1, this.damageVignette + 0.55);
      SFX.playHurt();

      if (p.hp <= 0) {
        p.hp = 0;
        p.alive = false;
        p.respawnTimer = 3.2;
        this.matchStats.deaths++;
        this.matchStats.streak = 0;
        this._showTagCard(attacker.name, this.save.playerName, attacker.weapon || 'LASER', attacker.card || 'blaze', true);
        this._pushFeed(`${attacker.name} tagged YOU!`);

        if (this.mode === 'solo') {
          if (this.matchStats.deaths >= 3) this._endMatch();
          else this.pushToast(`TAGGED! ${3 - this.matchStats.deaths} lives left. Respawning...`, 'warn');
        } else if (this.mode === 'teams') {
          this.scores.omega++;
          if (this.scores.omega >= 20) this._endMatch();
        } else {
          attacker.tags = (attacker.tags || 0) + 1;
        }
      }
    }

    // Tactical Utilities
    useCooldownDevice() {
      const p = this.player;
      if (!p.alive || p.coolCd > 0) return;
      p.coolCd = 11;
      p.heat = 0;
      p.overheated = false;
      p.coolBoost = 2.6;
      SFX.playCooldown();
      this.pushToast('❄ COOLDOWN VENTED! 2.6s zero-heat boost.', 'info');
    }

    useFlashbang() {
      const p = this.player;
      if (!p.alive || p.flashCd > 0) return;
      p.flashCd = 12;
      const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      this.flashbangs.push({
        x: p.x + fx * 1.1,
        y: p.y - 0.1,
        z: p.z + fz * 1.1,
        vx: fx * 15,
        vy: 3.4 + Math.sin(p.pitch) * 6,
        vz: fz * 15,
        timer: 0.75
      });
      SFX.playClick();
    }

    useMedSpray() {
      const p = this.player;
      if (!p.alive || p.medSprays <= 0 || p.hp >= p.maxHp) return;
      p.medSprays--;
      const heal = 28;
      p.hp = Math.min(p.maxHp, p.hp + heal);
      this.healVignette = 0.75;
      SFX.playMedkit(false);
      this.pushToast(`✚ MED-SPRAY used (+${heal} HP)! Grab a Medkit crate to refill.`, 'med');
    }

    _updateFlashbangs(dt) {
      for (let i = this.flashbangs.length - 1; i >= 0; i--) {
        const fb = this.flashbangs[i];
        fb.timer -= dt;
        fb.x += fb.vx * dt;
        fb.y += fb.vy * dt;
        fb.z += fb.vz * dt;
        fb.vy -= 12 * dt;
        if (fb.y < 0.25) { fb.y = 0.25; fb.vy *= -0.3; fb.vx *= 0.6; fb.vz *= 0.6; }

        if (fb.timer <= 0) {
          SFX.playFlashbang();
          this._burst(fb.x, fb.y + 0.3, fb.z, '#ffffff', 28);
          let stunnedCount = 0;
          for (const e of this.entities) {
            if (!e.alive || e.isAlly) continue;
            if (Math.hypot(e.x - fb.x, e.z - fb.z) < 11) {
              e.stunned = e.kind === 'boss' ? 1.8 : 3.2;
              stunnedCount++;
            }
          }
          if (Math.hypot(this.player.x - fb.x, this.player.z - fb.z) < 5.5) {
            this.flashWhite = 0.5;
          }
          if (stunnedCount > 0) this.pushToast(`✦ FLASHBANG blinded ${stunnedCount} target${stunnedCount > 1 ? 's' : ''}!`, 'info');
          this.flashbangs.splice(i, 1);
        }
      }
    }

    // Grab nearest active medkit via [E] key if close/medium range
    interactNearest() {
      const p = this.player;
      if (!p.alive) return;
      for (const pk of this.pickups) {
        if (!pk.active) continue;
        if (Math.hypot(p.x - pk.x, p.z - pk.z) < 5.5 && this._canUsePickup(p, pk)) {
          this._collectPickup(pk, p, true);
          return;
        }
      }
    }

    _endMatch() {
      if (this.screen === 'gameover') return;
      this.screen = 'gameover';
      if (document.pointerLockElement) document.exitPointerLock?.();

      let victory = false;
      if (this.mode === 'solo') {
        victory = this.wave >= 3;
        if (this.wave > this.save.stats.bestWave) this.save.stats.bestWave = this.wave;
      } else if (this.mode === 'teams') {
        victory = this.scores.alpha >= this.scores.omega;
      } else {
        const bestBot = Math.max(0, ...this.entities.filter(e => e.kind === 'bot').map(b => b.tags || 0));
        victory = this.scores.player >= bestBot;
      }

      const xpGain = 80 + this.matchStats.tags * 22 + this.matchStats.medkits * 15 + (victory ? 120 : 0);
      const lbGain = 40 + this.matchStats.tags * 10 + this.matchStats.medkits * 8 + (victory ? 80 : 0);
      this.save.xp += xpGain;
      this.save.lbucks += lbGain;
      this.save.stats.tags += this.matchStats.tags;
      this.save.stats.matches++;
      if (victory) { this.save.stats.wins++; this.save.crates++; }

      let leveledUp = false;
      while (this.save.xp >= this.save.level * 250) {
        this.save.xp -= this.save.level * 250;
        this.save.level++;
        this.save.crates++;
        leveledUp = true;
      }
      D.writeSave(this.save);
      if (victory) SFX.playLoot();

      document.getElementById('go-title').textContent = victory ? 'VICTORY!' : (this.mode === 'solo' ? `WAVE ${this.wave} COMPLETE` : 'MATCH COMPLETE');
      document.getElementById('go-title').className = victory ? 'go-title win' : 'go-title';
      document.getElementById('go-tags').textContent = this.matchStats.tags;
      document.getElementById('go-medkits').textContent = this.matchStats.medkits;
      document.getElementById('go-streak').textContent = this.matchStats.bestStreak;
      document.getElementById('go-rewards').textContent = `+${xpGain} XP · +${lbGain} L-BUCKS${victory || leveledUp ? ' · +1 SUPPLY DROP' : ''}`;
      this._showScreen('gameover');
    }

    // Raycast helpers
    _raySphereDist(ox, oy, oz, dx, dy, dz, sx, sy, sz, r) {
      const lx = ox - sx, ly = oy - sy, lz = oz - sz;
      const b = lx * dx + ly * dy + lz * dz;
      const c = lx * lx + ly * ly + lz * lz - r * r;
      const disc = b * b - c;
      if (disc < 0) return null;
      const t = -b - Math.sqrt(disc);
      return t >= 0.2 ? t : null;
    }

    _rayBoxDist(ox, oy, oz, dx, dy, dz, box, maxD) {
      const minX = box.x - box.w * 0.5, maxX = box.x + box.w * 0.5;
      const minY = 0, maxY = box.h;
      const minZ = box.z - box.d * 0.5, maxZ = box.z + box.d * 0.5;
      let tmin = 0, tmax = maxD;
      const axes = [[ox, dx, minX, maxX], [oy, dy, minY, maxY], [oz, dz, minZ, maxZ]];
      for (const [o, d, mn, mx] of axes) {
        if (Math.abs(d) < 1e-6) { if (o < mn || o > mx) return null; continue; }
        let t1 = (mn - o) / d, t2 = (mx - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
      return tmin > 0.1 ? tmin : null;
    }

    _burst(x, y, z, color, count) {
      for (let i = 0; i < count; i++) {
        this.particles.push({
          x, y, z,
          vx: (Math.random() - 0.5) * 7,
          vy: 1.5 + Math.random() * 5,
          vz: (Math.random() - 0.5) * 7,
          color,
          size: 0.9 + Math.random() * 1.4,
          life: 0.28 + Math.random() * 0.35,
          maxLife: 0.63
        });
      }
    }

    _addPopup(x, y, z, text, color, big) {
      this.popups.push({ x, y, z, text, color, big, life: 0.95, maxLife: 0.95 });
    }

    _render() {
      const p = this.player;
      const shk = this.screenShake * 0.045;
      this.renderer.setCamera(
        p.x + (Math.random() - 0.5) * shk,
        p.y + (Math.random() - 0.5) * shk,
        p.z,
        p.yaw + (Math.random() - 0.5) * shk * 0.2,
        p.pitch + (Math.random() - 0.5) * shk * 0.2
      );
      this.renderer.renderFrame({
        time: this.time,
        arActive: this.arActive,
        walls: D.ARENA_WALLS,
        pickups: this.pickups,
        entities: this.entities,
        beams: this.beams,
        particles: this.particles,
        popups: this.popups,
        flashbangs: this.flashbangs,
        player: p,
        weapon: this._weapon(),
        skin: D.getSkin(this.save.selectedSkin),
        tracerColor: this._tracerColor(),
        bobPhase: this.bobPhase,
        recoilVisual: this.recoilVisual,
        muzzleFlash: this.muzzleFlash
      });

      this._renderRadar();
      this._renderMedkitIndicators();
    }

    _renderRadar() {
      const ctx = this.radarCtx;
      if (!ctx) return;
      const size = this.radarCanvas.width;
      const r = size * 0.5;
      const scale = r / (D.ARENA_HALF + 2);
      const p = this.player;

      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath();
      ctx.arc(r, r, r - 2, 0, Math.PI * 2);
      ctx.clip();

      // Background
      ctx.fillStyle = 'rgba(5, 12, 26, 0.84)';
      ctx.fillRect(0, 0, size, size);

      // Rotate radar relative to player yaw
      ctx.translate(r, r);
      ctx.rotate(-p.yaw);

      // Arena walls
      ctx.fillStyle = 'rgba(65, 120, 195, 0.35)';
      if (!this.arActive) {
        for (const b of D.ARENA_WALLS) {
          const rx = (b.x - p.x) * scale;
          const ry = (b.z - p.z) * scale;
          ctx.fillRect(rx - b.w * 0.5 * scale, ry - b.d * 0.5 * scale, b.w * scale, b.d * scale);
        }
      }

      // Medkit & pickup spots (bright pulsing +!)
      for (const pk of this.pickups) {
        const px = (pk.x - p.x) * scale;
        const py = (pk.z - p.z) * scale;
        const isMed = pk.type.includes('medkit') || pk.type === 'trauma_kit';
        const isMega = pk.type === 'mega_medkit';
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(p.yaw); // keep + upright
        if (!pk.active) {
          ctx.fillStyle = 'rgba(120, 140, 160, 0.35)';
          ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
        } else if (isMed) {
          ctx.fillStyle = isMega ? '#ffd93d' : '#39ff88';
          const s = isMega ? 5.5 : 4.2;
          ctx.fillRect(-s, -1.6, s * 2, 3.2);
          ctx.fillRect(-1.6, -s, 3.2, s * 2);
        } else {
          ctx.fillStyle = pk.type === 'shield_cell' ? '#00f0ff' : '#ff3ea5';
          ctx.beginPath(); ctx.arc(0, 0, 3.3, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }

      // Enemies & Allies
      for (const e of this.entities) {
        if (!e.alive) continue;
        const ex = (e.x - p.x) * scale;
        const ey = (e.z - p.z) * scale;
        ctx.fillStyle = e.isAlly ? '#00f0ff' : e.kind === 'boss' ? '#ff2a55' : e.color;
        ctx.beginPath();
        ctx.arc(ex, ey, e.kind === 'boss' ? 5.2 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // Player center chevron + radar ring
      ctx.save();
      ctx.translate(r, r);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.5, 4.5);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4.5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 240, 255, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r - 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    _renderMedkitIndicators() {
      const el = document.getElementById('medkit-tracker');
      if (!el) return;
      const p = this.player;
      let nearest = null, bestD = Infinity;
      for (const pk of this.pickups) {
        if (!pk.active || !(pk.type.includes('medkit') || pk.type === 'trauma_kit')) continue;
        const d = Math.hypot(pk.x - p.x, pk.z - p.z);
        if (d < bestD) { bestD = d; nearest = pk; }
      }
      if (!nearest) { el.style.opacity = '0.4'; el.innerHTML = '✚ NO MEDKIT ACTIVE'; return; }

      // Compute relative bearing for arrow
      const angTo = Math.atan2(nearest.x - p.x, -(nearest.z - p.z));
      let rel = angTo - p.yaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      const deg = Math.round(rel * 180 / Math.PI);
      const urgent = p.hp < 55;
      el.style.opacity = '1';
      el.className = urgent ? 'medkit-tracker urgent' : 'medkit-tracker';
      el.innerHTML = `<span class="med-arrow" style="transform:rotate(${deg}deg)">▲</span> ✚ <strong>${nearest.name}</strong> · ${Math.round(bestD)}m`;
    }

    _updateHud() {
      const p = this.player;
      const w = this._weapon();
      document.getElementById('hud-hp-fill').style.width = `${(p.hp / p.maxHp) * 100}%`;
      document.getElementById('hud-hp-text').textContent = Math.ceil(p.hp);
      document.getElementById('hud-sh-fill').style.width = `${(p.shield / p.maxShield) * 100}%`;
      document.getElementById('hud-sh-text').textContent = Math.ceil(p.shield);
      document.getElementById('hud-heat-fill').style.width = `${p.heat}%`;
      document.getElementById('hud-heat-fill').className = p.overheated ? 'heat-fill over' : (p.heat > 70 ? 'heat-fill hot' : 'heat-fill');
      document.getElementById('hud-weapon-name').textContent = p.overheated ? 'OVERHEAT!' : `${w.name}`;
      const traitEl = document.getElementById('hud-weapon-trait');
      if (traitEl) traitEl.textContent = w.id === 'pulse' && this.pulseRamp > 0.2 ? `${w.traitName} +${Math.round(this.pulseRamp * 42)}% RPM` : w.traitName;

      // Crosshair heat ring
      const arc = document.getElementById('reticle-heat-arc');
      if (arc) {
        const dash = 138;
        arc.style.strokeDashoffset = `${dash - (dash * Math.min(100, p.heat) / 100)}`;
        arc.style.stroke = p.overheated ? '#ff2a4b' : p.heat > 70 ? '#ffb020' : '#00f0ff';
      }

      // Hitmarker
      const hm = document.getElementById('hitmarker');
      if (hm) {
        hm.style.opacity = this.hitMarker;
        hm.style.borderColor = this.hitMarkerCrit ? '#ffe64d' : '#ffffff';
        hm.classList.toggle('show', this.hitMarker > 0.1);
      }

      // Vignettes
      document.getElementById('vignette-dmg').style.opacity = this.damageVignette;
      document.getElementById('vignette-heal').style.opacity = this.healVignette;
      document.getElementById('vignette-flash').style.opacity = this.flashWhite;

      // Score / Mode bar
      const mm = String(Math.floor(this.matchTime / 60)).padStart(2, '0');
      const ss = String(Math.floor(this.matchTime % 60)).padStart(2, '0');
      document.getElementById('hud-timer').textContent = `${mm}:${ss}`;
      if (this.mode === 'solo') {
        document.getElementById('hud-score-left').textContent = `WAVE ${this.wave}`;
        document.getElementById('hud-score-right').textContent = `LIVES ${Math.max(0, 3 - this.matchStats.deaths)}`;
      } else if (this.mode === 'teams') {
        document.getElementById('hud-score-left').textContent = `ALPHA ${this.scores.alpha}`;
        document.getElementById('hud-score-right').textContent = `OMEGA ${this.scores.omega}`;
      } else {
        document.getElementById('hud-score-left').textContent = `YOU ${this.scores.player}`;
        document.getElementById('hud-score-right').textContent = `TARGET 12`;
      }

      // Active medkits count badge
      const activeMeds = this.pickups.filter(pk => pk.active && (pk.type.includes('medkit') || pk.type === 'trauma_kit')).length;
      document.getElementById('hud-med-count').textContent = `${activeMeds}/7`;

      // Utility cooldown badges
      document.getElementById('btn-cool').classList.toggle('ready', p.coolCd <= 0);
      document.getElementById('cd-cool').textContent = p.coolCd > 0 ? Math.ceil(p.coolCd) + 's' : 'Q';
      document.getElementById('btn-flash').classList.toggle('ready', p.flashCd <= 0);
      document.getElementById('cd-flash').textContent = p.flashCd > 0 ? Math.ceil(p.flashCd) + 's' : 'F';
      document.getElementById('btn-spray').classList.toggle('ready', p.medSprays > 0 && p.hp < p.maxHp);
      document.getElementById('cd-spray').textContent = `C·${p.medSprays}`;
    }

    _showTagCard(attacker, victim, weaponName, cardId, isDeath) {
      const card = D.getCard(cardId);
      const el = document.getElementById('tag-card-popup');
      el.style.background = card.bg;
      el.style.borderColor = isDeath ? '#ff2a55' : card.accent;
      el.innerHTML = `<div class="tc-icon">${card.icon}</div><div><div class="tc-kicker">${isDeath ? 'TAGGED BY' : 'YOU TAGGED'}</div><div class="tc-name">${isDeath ? attacker : victim}</div><div class="tc-sub">${weaponName.toUpperCase()} · ${card.name}</div></div>`;
      el.classList.add('show');
      this.tagCardTimer = 2.3;
    }

    _pushFeed(text) {
      this.killFeed.unshift(text);
      if (this.killFeed.length > 3) this.killFeed.pop();
      const el = document.getElementById('kill-feed');
      if (el) el.innerHTML = this.killFeed.map(f => `<div class="kf-item">${f}</div>`).join('');
    }

    pushToast(text, kind = 'info') {
      const box = document.getElementById('toast-box');
      if (!box) return;
      const div = document.createElement('div');
      div.className = `toast ${kind}`;
      div.textContent = text;
      box.appendChild(div);
      setTimeout(() => { div.classList.add('out'); setTimeout(() => div.remove(), 300); }, 2900);
    }

    // Live Rear-Camera AR Mode
    async toggleARCamera() {
      const btn = document.getElementById('btn-ar-toggle');
      if (this.arActive) {
        if (this.arStream) this.arStream.getTracks().forEach(t => t.stop());
        this.arStream = null;
        this.arActive = false;
        this.arVideo.srcObject = null;
        this.arVideo.classList.remove('active');
        btn.textContent = 'AR CAM';
        btn.classList.remove('active');
        this.pushToast('Switched to 3D Tactical Arena mode.', 'info');
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.pushToast('Camera API unavailable — staying in 3D Arena mode.', 'warn');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false
        });
        this.arStream = stream;
        this.arVideo.srcObject = stream;
        await this.arVideo.play();
        this.arVideo.classList.add('active');
        this.arActive = true;
        btn.textContent = 'AR ON';
        btn.classList.add('active');
        this.pushToast('📷 AR Camera active! Shoot Medkits directly to grab them.', 'med');

        // Enable mobile gyroscope aim when available
        if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
          try {
            const perm = await DeviceOrientationEvent.requestPermission();
            if (perm === 'granted') this.gyroActive = true;
          } catch {}
        } else if ('DeviceOrientationEvent' in window) {
          this.gyroActive = true;
        }
      } catch (err) {
        this.pushToast('Camera permission denied or no webcam found — playing in 3D Arena mode.', 'warn');
      }
    }

    // Supply Drop Loot Crate Opener (4 Rarity Tiers)
    openSupplyDrop() {
      if (this.save.crates <= 0) {
        if (this.save.lbucks < 150) { this.pushToast('Need 150 L-Bucks or 1 Crate!', 'warn'); return; }
        this.save.lbucks -= 150;
      } else {
        this.save.crates--;
      }
      SFX.playLoot();

      // Roll rarity
      const r = Math.random();
      const tier = r > 0.92 ? 'prism' : r > 0.72 ? 'epic' : r > 0.40 ? 'rare' : 'common';

      // Build locked pool of that tier (or fallback to L-Bucks)
      const lockedSkins = D.SKINS.filter(s => !this.save.unlockedSkins.includes(s.id));
      const lockedTracers = D.TRACERS.filter(t => !this.save.unlockedTracers.includes(t.id));
      const lockedCards = D.TAG_CARDS.filter(c => !this.save.unlockedCards.includes(c.id));

      let rewardLabel = '';
      let rewardRarity = tier;
      const pool = [
        ...lockedSkins.map(x => ({ kind: 'skin', item: x })),
        ...lockedTracers.map(x => ({ kind: 'tracer', item: x })),
        ...lockedCards.map(x => ({ kind: 'card', item: x }))
      ];
      const tierPool = pool.filter(p => p.item.rarity === tier);
      const pick = (tierPool.length ? tierPool : pool)[Math.floor(Math.random() * (tierPool.length || pool.length))];

      if (pick) {
        rewardRarity = pick.item.rarity;
        if (pick.kind === 'skin') { this.save.unlockedSkins.push(pick.item.id); this.save.selectedSkin = pick.item.id; rewardLabel = `${pick.item.name} Blaster Skin`; }
        if (pick.kind === 'tracer') { this.save.unlockedTracers.push(pick.item.id); this.save.selectedTracer = pick.item.id; rewardLabel = `${pick.item.name} Laser Tracer`; }
        if (pick.kind === 'card') { this.save.unlockedCards.push(pick.item.id); this.save.selectedCard = pick.item.id; rewardLabel = `${pick.item.name} Tag Card`; }
      } else {
        const bonus = tier === 'prism' ? 300 : tier === 'epic' ? 180 : 120;
        this.save.lbucks += bonus;
        rewardLabel = `+${bonus} L-BUCKS (All cosmetics owned!)`;
      }

      D.writeSave(this.save);
      const res = document.getElementById('drop-result');
      res.className = `drop-result show rarity-${rewardRarity}`;
      res.innerHTML = `<div class="dr-tier">${rewardRarity.toUpperCase()} SUPPLY DROP</div><div class="dr-name">${rewardLabel}</div>`;
      this._refreshLobbyUI();
    }

    _refreshLobbyUI() {
      const s = this.save;
      document.getElementById('top-level').textContent = `LVL ${s.level}`;
      document.getElementById('top-bucks').textContent = s.lbucks;
      document.getElementById('top-crates').textContent = s.crates;
      document.getElementById('room-code-display').textContent = this.roomCode;
      document.getElementById('btn-mute').textContent = s.muted ? '🔇' : '🔊';
      document.getElementById('drop-count-label').textContent = s.crates > 0 ? `OPEN CRATE (${s.crates} FREE)` : `BUY CRATE (150 L-BUCKS)`;

      // Populate weapons grid (with realistic preview render + trait-based price!)
      const wGrid = document.getElementById('loadout-weapons');
      const ownedW = s.unlockedWeapons || ['viper'];
      wGrid.innerHTML = Object.values(D.WEAPONS).map(w => {
        const owned = ownedW.includes(w.id) || w.price === 0;
        const priceTag = owned ? (s.selectedWeapon === w.id ? 'EQUIPPED' : 'OWNED') : `${w.price} L-BUCKS`;
        return `
        <button class="item-card ${s.selectedWeapon === w.id ? 'selected' : ''} ${owned ? '' : 'locked'}" data-weapon="${w.id}">
          <div class="gun-thumb-wrap"><img class="gun-thumb" src="models/${w.id}.jpg" alt="${w.name}" onerror="this.style.display='none'" /></div>
          <div class="ic-head-row">
            <div class="ic-title" style="color:${w.color}">${w.name}</div>
            <span class="ic-price ${owned ? 'owned' : ''}">${priceTag}</span>
          </div>
          <div class="ic-sub">${w.role}</div>
          <div class="ic-trait" style="color:${w.color}">${w.traitName}: <span>${w.traitDesc}</span></div>
          <div class="stat-bars">
            <div><span>DMG</span><i style="width:${w.stats.dmg}%;background:${w.color}"></i></div>
            <div><span>ROF</span><i style="width:${w.stats.rof}%;background:${w.color}"></i></div>
            <div><span>COOL</span><i style="width:${w.stats.heat}%;background:${w.color}"></i></div>
          </div>
        </button>`;
      }).join('');

      // Populate skins grid
      const sGrid = document.getElementById('loadout-skins');
      sGrid.innerHTML = D.SKINS.map(sk => {
        const owned = s.unlockedSkins.includes(sk.id);
        return `
        <button class="item-card skin-card rarity-${sk.rarity} ${s.selectedSkin === sk.id ? 'selected' : ''} ${owned ? '' : 'locked'}" data-skin="${sk.id}">
          <div class="skin-swatch" style="background:linear-gradient(135deg,${sk.body},${sk.accent})"></div>
          <div class="ic-title">${sk.name}</div>
          <div class="ic-sub">${owned ? sk.rarity.toUpperCase() : `🔒 ${sk.price} L`}</div>
        </button>`;
      }).join('');

      // Populate tracers
      const tGrid = document.getElementById('loadout-tracers');
      tGrid.innerHTML = D.TRACERS.map(tr => {
        const owned = s.unlockedTracers.includes(tr.id);
        const sw = tr.color === 'rainbow' ? 'linear-gradient(90deg,#f0f,#0ff,#ff0)' : (tr.color || '#00f0ff');
        return `
        <button class="item-card mini ${s.selectedTracer === tr.id ? 'selected' : ''} ${owned ? '' : 'locked'}" data-tracer="${tr.id}">
          <div class="tracer-bar" style="background:${sw}"></div>
          <div class="ic-title">${tr.name}</div>
          <div class="ic-sub">${owned ? (s.selectedTracer === tr.id ? 'EQUIPPED' : 'SELECT') : `🔒 ${tr.price}`}</div>
        </button>`;
      }).join('');

      // Populate tag cards
      const cGrid = document.getElementById('loadout-cards');
      cGrid.innerHTML = D.TAG_CARDS.map(c => {
        const owned = s.unlockedCards.includes(c.id);
        return `
        <button class="item-card mini ${s.selectedCard === c.id ? 'selected' : ''} ${owned ? '' : 'locked'}" data-card="${c.id}" style="background:${c.bg}">
          <div class="ic-title">${c.icon} ${c.name}</div>
          <div class="ic-sub">${owned ? (s.selectedCard === c.id ? 'EQUIPPED' : 'SELECT') : `🔒 ${c.price}`}</div>
        </button>`;
      }).join('');

      // Leaderboard
      const board = [...D.MOCK_LEADERBOARD, {
        name: `${s.playerName} (YOU)`,
        tags: s.stats.tags,
        wins: s.stats.wins,
        medkits: s.stats.medkits,
        level: s.level,
        isYou: true
      }].sort((a, b) => b.tags - a.tags);
      document.getElementById('leaderboard-rows').innerHTML = board.map((r, i) => `
        <tr class="${r.isYou ? 'you' : ''}">
          <td>#${i + 1}</td>
          <td>${r.name}</td>
          <td>${r.level}</td>
          <td>${r.tags}</td>
          <td>${r.wins}</td>
          <td>${r.medkits}</td>
        </tr>`).join('');

      // Wire dynamic click handlers
      wGrid.querySelectorAll('[data-weapon]').forEach(b => b.onclick = () => {
        const w = D.WEAPONS[b.dataset.weapon];
        if (!this.save.unlockedWeapons) this.save.unlockedWeapons = ['viper'];
        if (this.save.unlockedWeapons.includes(w.id) || w.price === 0) {
          SFX.playClick();
          this.save.selectedWeapon = w.id;
        } else if (this.save.lbucks >= w.price) {
          this.save.lbucks -= w.price;
          this.save.unlockedWeapons.push(w.id);
          this.save.selectedWeapon = w.id;
          SFX.playLoot();
          this.pushToast(`Unlocked ${w.name} (${w.traitName})!`, 'med');
        } else {
          this.pushToast(`Need ${w.price} L-Bucks to unlock ${w.name} (${w.traitName}).`, 'warn');
          return;
        }
        D.writeSave(this.save); this._refreshLobbyUI();
      });
      sGrid.querySelectorAll('[data-skin]').forEach(b => b.onclick = () => {
        const sk = D.getSkin(b.dataset.skin);
        if (this.save.unlockedSkins.includes(sk.id)) this.save.selectedSkin = sk.id;
        else if (this.save.lbucks >= sk.price) {
          this.save.lbucks -= sk.price; this.save.unlockedSkins.push(sk.id); this.save.selectedSkin = sk.id; SFX.playLoot();
        } else { this.pushToast(`Need ${sk.price} L-Bucks to unlock ${sk.name}!`, 'warn'); return; }
        D.writeSave(this.save); this._refreshLobbyUI();
      });
      tGrid.querySelectorAll('[data-tracer]').forEach(b => b.onclick = () => {
        const tr = D.getTracer(b.dataset.tracer);
        if (this.save.unlockedTracers.includes(tr.id)) this.save.selectedTracer = tr.id;
        else if (this.save.lbucks >= tr.price) {
          this.save.lbucks -= tr.price; this.save.unlockedTracers.push(tr.id); this.save.selectedTracer = tr.id; SFX.playLoot();
        } else { this.pushToast(`Need ${tr.price} L-Bucks!`, 'warn'); return; }
        D.writeSave(this.save); this._refreshLobbyUI();
      });
      cGrid.querySelectorAll('[data-card]').forEach(b => b.onclick = () => {
        const c = D.getCard(b.dataset.card);
        if (this.save.unlockedCards.includes(c.id)) this.save.selectedCard = c.id;
        else if (this.save.lbucks >= c.price) {
          this.save.lbucks -= c.price; this.save.unlockedCards.push(c.id); this.save.selectedCard = c.id; SFX.playLoot();
        } else { this.pushToast(`Need ${c.price} L-Bucks!`, 'warn'); return; }
        D.writeSave(this.save); this._refreshLobbyUI();
      });
    }

    _renderLobbyBgLoop() {
      // Subtle animated 3D arena showcase behind lobby glass
      const loop = () => {
        if (this.screen !== 'lobby') return;
        this.time += 0.016;
        const a = this.time * 0.14;
        this.renderer.setCamera(Math.sin(a) * 18, 5.2, Math.cos(a) * 18, a + Math.PI, -0.18);
        this.renderer.renderFrame({
          time: this.time,
          inLobby: true,
          arActive: false,
          walls: D.ARENA_WALLS,
          pickups: this.pickups,
          entities: [],
          beams: [],
          particles: [],
          popups: [],
          flashbangs: [],
          player: { hp: 100, maxHp: 100, heat: 0, overheated: false },
          weapon: this._weapon(),
          skin: D.getSkin(this.save.selectedSkin),
          tracerColor: this._tracerColor(),
          bobPhase: 0,
          recoilVisual: 0,
          muzzleFlash: 0
        });
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }

    _showScreen(name) {
      document.getElementById('lobby-screen').classList.toggle('active', name === 'lobby');
      document.getElementById('hud-screen').classList.toggle('active', name === 'hud');
      document.getElementById('gameover-screen').classList.toggle('active', name === 'gameover');
      document.getElementById('pause-screen').classList.toggle('active', name === 'paused');
    }

    returnToLobby() {
      if (document.pointerLockElement) document.exitPointerLock?.();
      this.screen = 'lobby';
      this._showScreen('lobby');
      this._refreshLobbyUI();
      this._renderLobbyBgLoop();
    }

    _bindEvents() {
      window.addEventListener('resize', () => this.renderer.resize());

      // Keyboard
      window.addEventListener('keydown', e => {
        this.keys[e.code] = true;
        if (this.screen !== 'playing') return;
        if (e.code === 'KeyQ') this.useCooldownDevice();
        if (e.code === 'KeyF') this.useFlashbang();
        if (e.code === 'KeyC') this.useMedSpray();
        if (e.code === 'KeyE') this.interactNearest();
        const canSwitch = (id) => (this.save.unlockedWeapons || ['viper']).includes(id) || (D.WEAPONS[id]?.price === 0);
        if (e.code === 'Digit1' && canSwitch('viper')) { this.save.selectedWeapon = 'viper'; D.writeSave(this.save); }
        if (e.code === 'Digit2' && canSwitch('pulse')) { this.save.selectedWeapon = 'pulse'; D.writeSave(this.save); }
        if (e.code === 'Digit3' && canSwitch('rail')) { this.save.selectedWeapon = 'rail'; D.writeSave(this.save); }
        if (e.code === 'Digit4' && canSwitch('scatter')) { this.save.selectedWeapon = 'scatter'; D.writeSave(this.save); }
        if (e.code === 'KeyP') {
          this.screen = 'paused';
          document.exitPointerLock?.();
          this._showScreen('paused');
        }
        if (e.code === 'Space') { e.preventDefault(); this.fireWeapon(); }
      });
      window.addEventListener('keyup', e => { this.keys[e.code] = false; });

      // Mouse look (supports both Pointer Lock AND smooth drag-to-aim fallback!)
      this.canvas.addEventListener('mousedown', e => {
        if (this.screen !== 'playing') return;
        SFX.unlock();
        if (e.button === 0) {
          this.mouseDown = true;
          this.fireWeapon();
          this.dragging = true;
          this.lastPtrX = e.clientX;
          this.lastPtrY = e.clientY;
        }
      });
      window.addEventListener('mouseup', () => { this.mouseDown = false; this.dragging = false; });
      window.addEventListener('mousemove', e => {
        if (this.screen !== 'playing') return;
        if (this.pointerLocked) {
          this.player.yaw += e.movementX * 0.0026;
          this.player.pitch = Math.max(-0.62, Math.min(0.62, this.player.pitch - e.movementY * 0.0023));
        } else if (this.dragging) {
          const dx = e.clientX - this.lastPtrX;
          const dy = e.clientY - this.lastPtrY;
          this.lastPtrX = e.clientX; this.lastPtrY = e.clientY;
          this.player.yaw += dx * 0.0042;
          this.player.pitch = Math.max(-0.62, Math.min(0.62, this.player.pitch - dy * 0.0036));
        }
      });
      this.canvas.addEventListener('dblclick', () => {
        if (this.screen === 'playing' && this.canvas.requestPointerLock) {
          try { this.canvas.requestPointerLock(); } catch {}
        }
      });
      document.addEventListener('pointerlockchange', () => {
        this.pointerLocked = (document.pointerLockElement === this.canvas);
      });

      // Gyroscope for mobile AR camera
      window.addEventListener('deviceorientation', e => {
        if (!this.arActive || !this.gyroActive || this.screen !== 'playing') return;
        if (e.alpha === null) return;
        if (this.baseGyroAlpha === null) this.baseGyroAlpha = e.alpha;
        this.player.yaw = -((e.alpha - this.baseGyroAlpha) * Math.PI) / 180;
        if (e.beta !== null) {
          const p = ((e.beta - 90) * Math.PI) / 180;
          this.player.pitch = Math.max(-0.6, Math.min(0.6, p));
        }
      });

      // Touch joysticks & look
      const moveZone = document.getElementById('touch-move');
      if (moveZone) {
        moveZone.addEventListener('touchstart', e => {
          const t = e.changedTouches[0];
          this.touchMove.id = t.identifier;
          this.touchMove.ox = t.clientX; this.touchMove.oy = t.clientY;
        }, { passive: true });
        moveZone.addEventListener('touchmove', e => {
          for (const t of e.changedTouches) {
            if (t.identifier === this.touchMove.id) {
              this.touchMove.x = Math.max(-1, Math.min(1, (t.clientX - this.touchMove.ox) / 42));
              this.touchMove.y = Math.max(-1, Math.min(1, (t.clientY - this.touchMove.oy) / 42));
            }
          }
        }, { passive: true });
        moveZone.addEventListener('touchend', () => { this.touchMove.x = 0; this.touchMove.y = 0; this.touchMove.id = null; });
      }
      this.canvas.addEventListener('touchstart', e => {
        if (this.screen !== 'playing') return;
        SFX.unlock();
        const t = e.changedTouches[0];
        this.touchLook = { id: t.identifier, x: t.clientX, y: t.clientY };
      }, { passive: true });
      this.canvas.addEventListener('touchmove', e => {
        if (this.screen !== 'playing') return;
        for (const t of e.changedTouches) {
          if (t.identifier === this.touchLook.id) {
            this.player.yaw += (t.clientX - this.touchLook.x) * 0.0055;
            this.player.pitch = Math.max(-0.62, Math.min(0.62, this.player.pitch - (t.clientY - this.touchLook.y) * 0.0045));
            this.touchLook.x = t.clientX; this.touchLook.y = t.clientY;
          }
        }
      }, { passive: true });

      const tFire = document.getElementById('touch-fire');
      if (tFire) {
        tFire.addEventListener('touchstart', e => { e.preventDefault(); SFX.unlock(); this.mouseDown = true; this.fireWeapon(); });
        tFire.addEventListener('touchend', () => { this.mouseDown = false; });
      }

      // Lobby UI buttons
      document.querySelectorAll('.tab-btn').forEach(btn => btn.onclick = () => {
        SFX.playClick();
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
      });

      document.querySelectorAll('[data-mode]').forEach(btn => btn.onclick = () => {
        SFX.playClick();
        document.querySelectorAll('[data-mode]').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        this.mode = btn.dataset.mode;
      });

      document.getElementById('btn-play').onclick = () => this.startMatch(this.mode);
      document.getElementById('btn-new-room').onclick = () => {
        SFX.playClick(); this.roomCode = D.genRoomCode(); document.getElementById('room-code-display').textContent = this.roomCode;
        this.pushToast(`Created local room ${this.roomCode}`, 'info');
      };
      document.getElementById('btn-open-drop').onclick = () => this.openSupplyDrop();
      document.getElementById('btn-mute').onclick = () => {
        this.save.muted = !this.save.muted; SFX.muted = this.save.muted; D.writeSave(this.save);
        document.getElementById('btn-mute').textContent = this.save.muted ? '🔇' : '🔊';
      };

      // HUD buttons
      document.getElementById('btn-ar-toggle').onclick = () => this.toggleARCamera();
      document.getElementById('btn-cool').onclick = () => this.useCooldownDevice();
      document.getElementById('btn-flash').onclick = () => this.useFlashbang();
      document.getElementById('btn-spray').onclick = () => this.useMedSpray();
      document.getElementById('btn-pause').onclick = () => { this.screen = 'paused'; document.exitPointerLock?.(); this._showScreen('paused'); };
      document.getElementById('btn-resume').onclick = () => {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.screen = 'playing';
        this._showScreen('hud');
        this.lastFrame = performance.now();
        const tick = (now) => {
          const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
          this.lastFrame = now;
          this._update(dt);
          this._render();
          if (this.screen === 'playing' || this.screen === 'paused') this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
      };
      document.getElementById('btn-quit').onclick = () => this.returnToLobby();
      document.getElementById('btn-rematch').onclick = () => this.startMatch(this.mode);
      document.getElementById('btn-go-lobby').onclick = () => this.returnToLobby();

      // Player callsign input
      const nameInput = document.getElementById('player-name-input');
      nameInput.value = this.save.playerName;
      nameInput.addEventListener('change', () => {
        this.save.playerName = (nameInput.value.trim() || 'PLAYER_1').toUpperCase().slice(0, 14);
        nameInput.value = this.save.playerName;
        D.writeSave(this.save);
        this._refreshLobbyUI();
      });
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.PW_GAME = new PulseWarsGame();
  });
})();
