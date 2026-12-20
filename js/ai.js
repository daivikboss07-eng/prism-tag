/* Pulse Wars AR — Smart AI for Drones, Bosses & Tactical Bots (with Medkit Seeking) */
(function () {
  function dist2D(ax, az, bx, bz) {
    return Math.hypot(bx - ax, bz - az);
  }

  // Segment-AABB intersection (2D XZ plane) for line of sight
  function segHitsBox(x1, z1, x2, z2, box, pad = 0) {
    const minX = box.x - box.w * 0.5 - pad;
    const maxX = box.x + box.w * 0.5 + pad;
    const minZ = box.z - box.d * 0.5 - pad;
    const maxZ = box.z + box.d * 0.5 + pad;
    const dx = x2 - x1;
    const dz = z2 - z1;
    let tmin = 0, tmax = 1;

    if (Math.abs(dx) < 1e-6) {
      if (x1 < minX || x1 > maxX) return false;
    } else {
      let t1 = (minX - x1) / dx;
      let t2 = (maxX - x1) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    if (Math.abs(dz) < 1e-6) {
      if (z1 < minZ || z1 > maxZ) return false;
    } else {
      let t1 = (minZ - z1) / dz;
      let t2 = (maxZ - z1) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return false;
    }
    return true;
  }

  function hasLineOfSight(x1, z1, x2, z2, walls, arActive) {
    if (arActive) return true;
    for (const box of walls) {
      if (box.h >= 1.75 && segHitsBox(x1, z1, x2, z2, box, 0)) return false;
    }
    return true;
  }

  function pushOutOfWalls(ent, radius, walls, half) {
    ent.x = Math.max(-half + radius, Math.min(half - radius, ent.x));
    ent.z = Math.max(-half + radius, Math.min(half - radius, ent.z));
    for (const box of walls) {
      const hw = box.w * 0.5;
      const hd = box.d * 0.5;
      const cx = Math.max(box.x - hw, Math.min(box.x + hw, ent.x));
      const cz = Math.max(box.z - hd, Math.min(box.z + hd, ent.z));
      const dx = ent.x - cx;
      const dz = ent.z - cz;
      const d = Math.hypot(dx, dz);
      if (d < radius && d > 1e-5) {
        ent.x += (dx / d) * (radius - d);
        ent.z += (dz / d) * (radius - d);
      } else if (d <= 1e-5) {
        ent.x += radius;
      }
    }
  }

  function chooseTarget(ent, game) {
    const candidates = [];
    if (game.player.alive) {
      const playerTeam = game.mode === 'teams' ? 'alpha' : 'player';
      if (ent.team !== playerTeam) {
        candidates.push({ ref: game.player, isPlayer: true, x: game.player.x, z: game.player.z, y: game.player.y });
      }
    }
    for (const other of game.entities) {
      if (other === ent || !other.alive) continue;
      if (game.mode === 'teams' && other.team === ent.team) continue;
      if (game.mode === 'solo' && (other.kind === 'drone' || other.kind === 'boss')) continue;
      candidates.push({ ref: other, isPlayer: false, x: other.x, z: other.z, y: other.y });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => {
      const da = dist2D(ent.x, ent.z, a.x, a.z);
      const db = dist2D(ent.x, ent.z, b.x, b.z);
      return da - db;
    });
    return candidates[0];
  }

  function findBestMedkit(ent, pickups) {
    let best = null;
    let bestScore = Infinity;
    for (const p of pickups) {
      if (!p.active) continue;
      if (!(p.type.includes('medkit') || p.type === 'trauma_kit')) continue;
      const d = dist2D(ent.x, ent.z, p.x, p.z);
      const bonus = p.type === 'mega_medkit' ? 6 : p.type === 'trauma_kit' ? 3 : 0;
      const score = d - bonus;
      if (score < bestScore) { bestScore = score; best = p; }
    }
    return best;
  }

  function updateEntities(dt, game) {
    const walls = game.arActive ? [] : window.PW_DATA.ARENA_WALLS;
    const half = window.PW_DATA.ARENA_HALF;

    for (const e of game.entities) {
      if (!e.alive) {
        if (e.kind === 'bot') {
          e.respawnTimer -= dt;
          if (e.respawnTimer <= 0) game.respawnBot(e);
        }
        continue;
      }

      if (e.hitFlash > 0) e.hitFlash -= dt;
      if (e.slowTimer > 0) e.slowTimer -= dt;
      if (e.stunned > 0) {
        e.stunned -= dt;
        e.moving = false;
        continue;
      }
      e.fireCooldown -= dt;
      e.strafeTimer -= dt;
      if (e.strafeTimer <= 0) {
        e.strafeDir = Math.random() < 0.5 ? -1 : 1;
        e.strafeTimer = 1.4 + Math.random() * 1.8;
      }

      const target = chooseTarget(e, game);
      if (!target) continue;

      if (e.kind === 'drone') {
        updateDrone(e, target, dt, game, walls, half);
      } else if (e.kind === 'boss') {
        updateBoss(e, target, dt, game, walls, half);
      } else {
        updateBot(e, target, dt, game, walls, half);
      }
    }
  }

  function updateDrone(e, target, dt, game, walls, half) {
    const dx = target.x - e.x;
    const dz = target.z - e.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist, nz = dz / dist;

    // Orbit / approach desired engagement distance
    const desired = e.droneType === 'shield' ? 9.5 : e.droneType === 'striker' ? 12 : 7.5;
    let mx = -nz * e.strafeDir * 0.75;
    let mz =  nx * e.strafeDir * 0.75;
    if (dist > desired + 2) { mx += nx * 0.9; mz += nz * 0.9; }
    else if (dist < desired - 2) { mx -= nx * 0.7; mz -= nz * 0.7; }

    const ml = Math.hypot(mx, mz) || 1;
    const slowMult = e.slowTimer > 0 ? 0.45 : 1;
    e.x += (mx / ml) * e.speed * slowMult * dt;
    e.z += (mz / ml) * e.speed * slowMult * dt;
    e.y = e.baseY + Math.sin(game.time * 2.2 + e.phase) * 0.25;

    if (!game.arActive) pushOutOfWalls(e, e.radius + 0.3, walls, half - 1);
    else {
      // Keep drones orbiting cleanly within AR camera radius
      if (dist > 18) { e.x += nx * dt * 4; e.z += nz * dt * 4; }
    }

    if (e.fireCooldown <= 0 && dist < 30 && hasLineOfSight(e.x, e.z, target.x, target.z, walls, game.arActive)) {
      game.entityShoot(e, target);
      e.fireCooldown = e.fireRate * (0.85 + Math.random() * 0.35);
    }
  }

  function updateBoss(e, target, dt, game, walls, half) {
    const dx = target.x - e.x;
    const dz = target.z - e.z;
    const dist = Math.hypot(dx, dz) || 1;
    const nx = dx / dist, nz = dz / dist;

    // Boss slowly patrols wide arc around player/center
    let mx = -nz * e.strafeDir * 0.85;
    let mz =  nx * e.strafeDir * 0.85;
    if (dist > 16) { mx += nx * 0.7; mz += nz * 0.7; }
    else if (dist < 10) { mx -= nx * 0.5; mz -= nz * 0.5; }
    const ml = Math.hypot(mx, mz) || 1;
    const slowMult = e.slowTimer > 0 ? 0.45 : 1;
    e.x += (mx / ml) * e.speed * slowMult * dt;
    e.z += (mz / ml) * e.speed * slowMult * dt;
    if (!game.arActive) pushOutOfWalls(e, e.radius + 0.6, walls, half - 2);

    // Periodic Overcharge attack telegraph
    e.overchargeTimer -= dt;
    if (e.overcharging > 0) {
      e.overcharging -= dt;
      if (e.overcharging <= 0) {
        // Release triple burst!
        for (let i = 0; i < 3; i++) game.entityShoot(e, target, 1.35);
        e.fireCooldown = 1.6;
        e.overchargeTimer = 7.5;
      }
      return;
    }

    if (e.overchargeTimer <= 0) {
      e.overcharging = 1.45;
      game.pushToast(`⚠ ${e.name} OVERCHARGING! Take cover!`, 'warn');
      window.PW_AUDIO.playBossSiren();
      // Summon 1-2 helper scout drones on phase 2
      if (e.hp < e.maxHp * 0.65 && game.entities.filter(x => x.alive && x.kind === 'drone').length < 4) {
        game.spawnDrone('scout', e.x + (Math.random() - 0.5) * 6, e.z + (Math.random() - 0.5) * 6);
      }
      return;
    }

    if (e.fireCooldown <= 0 && hasLineOfSight(e.x, e.z, target.x, target.z, walls, game.arActive)) {
      game.entityShoot(e, target, 1.0);
      e.fireCooldown = e.hp < e.maxHp * 0.45 ? 0.95 : 1.35;
    }
  }

  function updateBot(e, target, dt, game, walls, half) {
    // Injured bots actively seek and contest medkit spots!
    const lowHp = e.hp < e.maxHp * 0.48;
    const medkit = lowHp ? findBestMedkit(e, game.pickups) : null;

    let goalX = target.x;
    let goalZ = target.z;
    let seekingMed = false;

    if (medkit && !game.arActive) {
      e.state = 'seek_medkit';
      goalX = medkit.x;
      goalZ = medkit.z;
      seekingMed = true;
    } else {
      e.state = 'engage';
    }

    const dxG = goalX - e.x;
    const dzG = goalZ - e.z;
    const dG = Math.hypot(dxG, dzG) || 1;
    const nxG = dxG / dG, nzG = dzG / dG;

    const dxT = target.x - e.x;
    const dzT = target.z - e.z;
    const dT = Math.hypot(dxT, dzT) || 1;

    let mx = 0, mz = 0;
    if (seekingMed) {
      // Sprint directly to medkit spot while dodging slightly
      mx = nxG * 1.15 - nzG * e.strafeDir * 0.25;
      mz = nzG * 1.15 + nxG * e.strafeDir * 0.25;
    } else {
      const los = hasLineOfSight(e.x, e.z, target.x, target.z, walls, game.arActive);
      const preferred = e.weapon === 'rail' ? 18 : e.weapon === 'pulse' ? 9 : 13;
      if (!los || dT > preferred + 3) {
        mx = nxG * 0.85 - nzG * e.strafeDir * 0.55;
        mz = nzG * 0.85 + nxG * e.strafeDir * 0.55;
      } else if (dT < preferred - 3) {
        mx = -nxG * 0.65 - nzG * e.strafeDir * 0.75;
        mz = -nzG * 0.65 + nxG * e.strafeDir * 0.75;
      } else {
        mx = -nzG * e.strafeDir * 0.9;
        mz =  nxG * e.strafeDir * 0.9;
      }
    }

    const ml = Math.hypot(mx, mz) || 1;
    const spd = (seekingMed ? e.speed * 1.22 : e.speed) * (e.slowTimer > 0 ? 0.45 : 1);
    e.x += (mx / ml) * spd * dt;
    e.z += (mz / ml) * spd * dt;
    e.moving = true;

    if (!game.arActive) {
      pushOutOfWalls(e, e.radius + 0.25, walls, half - 1);
      // Soft separation between bots so they don't stack
      for (const o of game.entities) {
        if (o === e || !o.alive || o.kind !== 'bot') continue;
        const ox = e.x - o.x, oz = e.z - o.z;
        const od = Math.hypot(ox, oz);
        if (od < 1.8 && od > 0.01) {
          e.x += (ox / od) * (1.8 - od) * 0.5;
          e.z += (oz / od) * (1.8 - od) * 0.5;
        }
      }
    } else if (dT > 18) {
      e.x += (dxT / dT) * dt * 4;
      e.z += (dzT / dT) * dt * 4;
    }

    // Bots can still fire opportunistically while running to a medkit!
    if (e.fireCooldown <= 0 && dT < 34 && hasLineOfSight(e.x, e.z, target.x, target.z, walls, game.arActive)) {
      game.entityShoot(e, target);
      e.fireCooldown = e.fireRate * (seekingMed ? 1.35 : (0.9 + Math.random() * 0.45));
    }
  }

  window.PW_AI = {
    updateEntities,
    hasLineOfSight,
    segHitsBox,
    pushOutOfWalls
  };
})();
