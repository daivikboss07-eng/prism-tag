/* Pulse Wars AR — High-FPS Custom 3D Perspective Canvas Engine */
(function () {
  class Renderer3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.w = 1280;
      this.h = 720;
      this.fovScale = 640;
      this.near = 0.25;
      this.cosY = 1; this.sinY = 0;
      this.cosP = 1; this.sinP = 0;
      this.camX = 0; this.camY = 1.65; this.camZ = 0;
      this.resize();
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = this.canvas.getBoundingClientRect();
      this.w = Math.max(320, Math.floor(rect.width || window.innerWidth));
      this.h = Math.max(240, Math.floor(rect.height || window.innerHeight));
      this.canvas.width = Math.floor(this.w * dpr);
      this.canvas.height = Math.floor(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Responsive FOV (wider feel on landscape, comfortable on mobile portrait)
      const base = Math.min(this.w * 0.68, this.h * 1.02);
      this.fovScale = Math.max(300, base);
    }

    setCamera(x, y, z, yaw, pitch) {
      this.camX = x;
      this.camY = y;
      this.camZ = z;
      // Yaw = 0 looks down -Z. Positive yaw turns RIGHT.
      this.cosY = Math.cos(yaw);
      this.sinY = Math.sin(yaw);
      this.cosP = Math.cos(pitch);
      this.sinP = Math.sin(pitch);
    }

    toCam(wx, wy, wz) {
      const dx = wx - this.camX;
      const dy = wy - this.camY;
      const dz = wz - this.camZ;
      // Rotate world into camera space (+Z forward, +X right, +Y up)
      const rx = dx * this.cosY + dz * this.sinY;
      const rz0 = dx * this.sinY - dz * this.cosY;
      const ry = dy * this.cosP - rz0 * this.sinP;
      const rz = dy * this.sinP + rz0 * this.cosP;
      return [rx, ry, rz];
    }

    projectCam(cx, cy, cz) {
      if (cz < this.near - 0.001) return null;
      const safeZ = Math.max(0.05, cz);
      const s = this.fovScale / safeZ;
      return {
        x: this.w * 0.5 + cx * s,
        y: this.h * 0.5 - cy * s,
        z: safeZ,
        s
      };
    }

    project(wx, wy, wz) {
      const c = this.toCam(wx, wy, wz);
      return this.projectCam(c[0], c[1], c[2]);
    }

    // Clip 3D segment against near plane z = near
    clipSegment(a, b) {
      const n = this.near;
      let ax = a[0], ay = a[1], az = a[2];
      let bx = b[0], by = b[1], bz = b[2];
      if (az < n && bz < n) return null;
      if (az < n) {
        const t = (n - az) / (bz - az);
        ax += (bx - ax) * t;
        ay += (by - ay) * t;
        az = n;
      } else if (bz < n) {
        const t = (n - bz) / (az - bz);
        bx += (ax - bx) * t;
        by += (ay - by) * t;
        bz = n;
      }
      const pa = this.projectCam(ax, ay, az);
      const pb = this.projectCam(bx, by, bz);
      if (!pa || !pb) return null;
      return [pa, pb];
    }

    // Clip polygon (camera-space vertices) against near plane z = near
    clipPoly(pts) {
      const n = this.near;
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const curr = pts[i];
        const prev = pts[(i + pts.length - 1) % pts.length];
        const cIn = curr[2] >= n;
        const pIn = prev[2] >= n;
        if (cIn) {
          if (!pIn) {
            const t = (n - prev[2]) / (curr[2] - prev[2]);
            out.push([
              prev[0] + (curr[0] - prev[0]) * t,
              prev[1] + (curr[1] - prev[1]) * t,
              n
            ]);
          }
          out.push(curr);
        } else if (pIn) {
          const t = (n - prev[2]) / (curr[2] - prev[2]);
          out.push([
            prev[0] + (curr[0] - prev[0]) * t,
            prev[1] + (curr[1] - prev[1]) * t,
            n
          ]);
        }
      }
      return out;
    }

    drawLine3D(x1, y1, z1, x2, y2, z2, color, width = 1.5, alpha = 1) {
      const seg = this.clipSegment(this.toCam(x1, y1, z1), this.toCam(x2, y2, z2));
      if (!seg) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(seg[0].x, seg[0].y);
      ctx.lineTo(seg[1].x, seg[1].y);
      ctx.stroke();
      ctx.restore();
    }

    drawPoly3D(worldVerts, fill, stroke, lineWidth = 1.2, alpha = 1) {
      const camVerts = worldVerts.map(v => this.toCam(v[0], v[1], v[2]));
      const clipped = this.clipPoly(camVerts);
      if (clipped.length < 3) return false;
      const projected = [];
      for (let i = 0; i < clipped.length; i++) {
        const p = this.projectCam(clipped[i][0], clipped[i][1], clipped[i][2]);
        if (p) projected.push(p);
      }
      if (projected.length < 3) return false;
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = 0; i < projected.length; i++) {
        if (i === 0) ctx.moveTo(projected[i].x, projected[i].y);
        else ctx.lineTo(projected[i].x, projected[i].y);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
      ctx.restore();
      return true;
    }

    renderFrame(state) {
      const ctx = this.ctx;
      const { w, h } = this;
      const isAR = state.arActive;
      const t = state.time;

      ctx.clearRect(0, 0, w, h);

      // 1. Background / Sky dome (transparent in Live Camera AR mode)
      if (!isAR) {
        this._drawSkyAndFloor(t, state.shakeY || 0);
      } else {
        this._drawARFloorGrid(t);
      }

      // 2. Collect depth-sorted drawables (walls, medkits, drones, bots, beams, particles)
      const drawList = [];

      if (!isAR) {
        // Outer perimeter walls (subtle neon grid panels)
        this._pushPerimeterWalls(drawList);
        // Interior tactical cover boxes
        for (const box of state.walls) {
          const dist = Math.hypot(box.x - this.camX, box.z - this.camZ);
          drawList.push({
            dist,
            draw: () => this._drawCoverBox(box, t)
          });
        }
      }

      // Medkits & Tactical Pickups on different spots
      for (const p of state.pickups) {
        const dist = Math.hypot(p.x - this.camX, p.z - this.camZ);
        drawList.push({
          dist: dist + 0.1,
          draw: () => this._drawPickup(p, t, isAR, state.player.hp < state.player.maxHp * 0.65)
        });
      }

      // Flashbangs in flight
      for (const fb of state.flashbangs) {
        const dist = Math.hypot(fb.x - this.camX, fb.z - this.camZ);
        drawList.push({
          dist,
          draw: () => this._drawFlashbang(fb, t)
        });
      }

      // Enemies / Bots / Drones / Boss
      for (const e of state.entities) {
        if (!e.alive) continue;
        const dist = Math.hypot(e.x - this.camX, e.z - this.camZ);
        drawList.push({
          dist,
          draw: () => {
            if (e.kind === 'drone') this._drawDrone(e, t);
            else if (e.kind === 'boss') this._drawBoss(e, t);
            else this._drawBot(e, t);
          }
        });
      }

      // Beams
      for (const b of state.beams) {
        const mx = (b.x1 + b.x2) * 0.5;
        const mz = (b.z1 + b.z2) * 0.5;
        drawList.push({
          dist: Math.hypot(mx - this.camX, mz - this.camZ) - 0.5,
          draw: () => this._drawBeam(b, t)
        });
      }

      // Particles
      for (const pt of state.particles) {
        drawList.push({
          dist: Math.hypot(pt.x - this.camX, pt.z - this.camZ) - 0.6,
          draw: () => this._drawParticle(pt)
        });
      }

      // Floating 3D text popups (+55 HP, CRIT!, etc.)
      for (const pop of state.popups) {
        drawList.push({
          dist: Math.hypot(pop.x - this.camX, pop.z - this.camZ) - 2,
          draw: () => this._drawPopup(pop)
        });
      }

      // Sort back-to-front (painter's algorithm)
      drawList.sort((a, b) => b.dist - a.dist);
      for (const item of drawList) item.draw();

      // 3. First-person 3D Blaster with skin shader & recoil
      if (!state.inLobby) this._drawBlaster(state);
    }

    _drawSkyAndFloor(t) {
      const ctx = this.ctx;
      const { w, h } = this;
      // Horizon Y based on pitch
      const horizonY = h * 0.5 + this.sinP / Math.max(0.25, Math.abs(this.cosP)) * this.fovScale;
      const hy = Math.max(-h * 0.5, Math.min(h * 1.5, horizonY));

      // Sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, Math.max(10, hy));
      sky.addColorStop(0, '#040814');
      sky.addColorStop(0.55, '#09142c');
      sky.addColorStop(1, '#13244a');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, Math.max(0, hy + 2));

      // Distant glowing ceiling halo ring
      const ringCenter = this.project(0, 14, 0);
      if (ringCenter) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.18)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(ringCenter.x, ringCenter.y, Math.min(w, 22 * ringCenter.s), Math.min(h, 6 * ringCenter.s), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Subtle star/dust points on upper sky
      ctx.fillStyle = 'rgba(130, 220, 255, 0.45)';
      for (let i = 0; i < 18; i++) {
        const ang = i * 0.349 + 0.2;
        const p = this.project(Math.sin(ang) * 42, 8 + (i % 5) * 3.2, Math.cos(ang) * 42);
        if (p) ctx.fillRect(p.x, p.y, 2, 2);
      }

      // Floor gradient
      const floor = ctx.createLinearGradient(0, Math.min(h - 2, hy), 0, h);
      floor.addColorStop(0, '#0d1a33');
      floor.addColorStop(1, '#050b18');
      ctx.fillStyle = floor;
      ctx.fillRect(0, Math.max(0, hy), w, h - Math.max(0, hy));

      // Neon AR grid across arena floor
      const half = window.PW_DATA.ARENA_HALF;
      const step = 4;
      for (let g = -half; g <= half; g += step) {
        const accent = (g === 0);
        const alpha = accent ? 0.36 : 0.16;
        const col = accent ? '#00f0ff' : '#3a78c9';
        this.drawLine3D(g, 0, -half, g, 0, half, col, accent ? 1.8 : 1, alpha);
        this.drawLine3D(-half, 0, g, half, 0, g, col, accent ? 1.8 : 1, alpha);
      }

      // Glowing horizon line accent
      const glow = ctx.createLinearGradient(0, hy - 14, 0, hy + 14);
      glow.addColorStop(0, 'rgba(0,240,255,0)');
      glow.addColorStop(0.5, 'rgba(0,240,255,0.28)');
      glow.addColorStop(1, 'rgba(0,240,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, hy - 14, w, 28);

      // Center pad holographic ring on floor
      this._drawFloorRing(0, 0, 3.1, '#39ff88', 0.32 + Math.sin(t * 2.5) * 0.12);
      this._drawFloorRing(0, 0, 4.4, '#00f0ff', 0.18);
    }

    _drawARFloorGrid(t) {
      // Lightweight transparent holographic floor rings for Live Camera AR
      for (let r = 4; r <= 16; r += 6) {
        this._drawFloorRing(this.camX, this.camZ, r, '#00f0ff', 0.14);
      }
      this._drawFloorRing(0, 0, 2.8, '#39ff88', 0.28 + Math.sin(t * 3) * 0.1);
    }

    _drawFloorRing(cx, cz, radius, color, alpha) {
      const segs = 24;
      for (let i = 0; i < segs; i++) {
        const a1 = (i / segs) * Math.PI * 2;
        const a2 = ((i + 1) / segs) * Math.PI * 2;
        this.drawLine3D(
          cx + Math.cos(a1) * radius, 0.03, cz + Math.sin(a1) * radius,
          cx + Math.cos(a2) * radius, 0.03, cz + Math.sin(a2) * radius,
          color, 1.8, alpha
        );
      }
    }

    _pushPerimeterWalls(drawList) {
      const half = window.PW_DATA.ARENA_HALF;
      const wh = window.PW_DATA.WALL_HEIGHT;
      const sides = [
        { ax: -half, az: -half, bx:  half, bz: -half, col: '#00f0ff', distZ: Math.abs(this.camZ + half) },
        { ax: -half, az:  half, bx:  half, bz:  half, col: '#ff3ea5', distZ: Math.abs(this.camZ - half) },
        { ax: -half, az: -half, bx: -half, bz:  half, col: '#39ff88', distZ: Math.abs(this.camX + half) },
        { ax:  half, az: -half, bx:  half, bz:  half, col: '#7c6cff', distZ: Math.abs(this.camX - half) }
      ];
      for (const s of sides) {
        drawList.push({
          dist: 60 + s.distZ,
          draw: () => {
            this.drawPoly3D(
              [[s.ax, 0, s.az], [s.bx, 0, s.bz], [s.bx, wh, s.bz], [s.ax, wh, s.az]],
              'rgba(10, 22, 46, 0.72)', s.col, 1.6, 0.85
            );
            // Mid stripe
            this.drawLine3D(s.ax, wh * 0.55, s.az, s.bx, wh * 0.55, s.bz, s.col, 1.5, 0.45);
            this.drawLine3D(s.ax, wh * 0.96, s.az, s.bx, wh * 0.96, s.bz, s.col, 2.6, 0.7);
            // Vertical ribs
            for (let i = 1; i < 6; i++) {
              const f = i / 6;
              const px = s.ax + (s.bx - s.ax) * f;
              const pz = s.az + (s.bz - s.az) * f;
              this.drawLine3D(px, 0, pz, px, wh, pz, s.col, 1, 0.22);
            }
          }
        });
      }
    }

    _drawCoverBox(box, t) {
      const hw = box.w * 0.5;
      const hd = box.d * 0.5;
      const h = box.h;
      const x0 = box.x - hw, x1 = box.x + hw;
      const z0 = box.z - hd, z1 = box.z + hd;

      const faces = [
        { v: [[x0,0,z0],[x1,0,z0],[x1,h,z0],[x0,h,z0]], n: [0,0,-1], shade: 0.95 },
        { v: [[x1,0,z1],[x0,0,z1],[x0,h,z1],[x1,h,z1]], n: [0,0, 1], shade: 0.85 },
        { v: [[x0,0,z1],[x0,0,z0],[x0,h,z0],[x0,h,z1]], n: [-1,0,0], shade: 0.78 },
        { v: [[x1,0,z0],[x1,0,z1],[x1,h,z1],[x1,h,z0]], n: [ 1,0,0], shade: 0.88 },
        { v: [[x0,h,z0],[x1,h,z0],[x1,h,z1],[x0,h,z1]], n: [0, 1,0], shade: 1.15 }
      ];

      // Cull backfaces relative to camera
      const visible = [];
      for (const f of faces) {
        const cx = (f.v[0][0] + f.v[2][0]) * 0.5;
        const cy = (f.v[0][1] + f.v[2][1]) * 0.5;
        const cz = (f.v[0][2] + f.v[2][2]) * 0.5;
        const dot = (this.camX - cx) * f.n[0] + (this.camY - cy) * f.n[1] + (this.camZ - cz) * f.n[2];
        if (dot > 0) visible.push({ f, d: Math.hypot(this.camX - cx, this.camY - cy, this.camZ - cz) });
      }
      visible.sort((a, b) => b.d - a.d);

      for (const { f } of visible) {
        const fill = f.n[1] === 1 ? 'rgba(26, 42, 70, 0.98)' : 'rgba(12, 22, 42, 0.96)';
        this.drawPoly3D(f.v, fill, box.accent, 1.8, 0.98);
        if (f.n[1] === 0 && h > 1.8) {
          // glowing neon accent band on tactical cover
          const yBand = h * 0.78;
          this.drawLine3D(f.v[0][0], yBand, f.v[0][2], f.v[1][0], yBand, f.v[1][2], box.accent, 2.2, 0.55 + Math.sin(t * 2 + box.x) * 0.15);
        }
      }
    }

    _drawPickup(p, t, isAR, lowHp) {
      const ctx = this.ctx;
      const isMed = p.type.includes('medkit') || p.type === 'trauma_kit';
      const isMega = p.type === 'mega_medkit';
      const isShield = p.type === 'shield_cell';
      const col = isMega ? '#ffd93d' : isMed ? '#39ff88' : isShield ? '#00d9ff' : '#ff3ea5';

      // Pad ring on ground (always visible so player remembers spots!)
      const ringR = isMega ? 1.35 : 0.98;
      this._drawFloorRing(p.x, p.z, ringR, col, p.active ? 0.65 : 0.2);

      // If respawning, show compact countdown marker on spot
      if (!p.active) {
        const sp = this.project(p.x, 0.55, p.z);
        if (sp && sp.z < 28) {
          const rad = Math.max(8, Math.min(20, 0.45 * sp.s));
          ctx.save();
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
          ctx.stroke();

          const frac = 1 - Math.max(0, p.respawnTimer / p.respawn);
          ctx.strokeStyle = col;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, rad, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = 'rgba(255,255,255,0.75)';
          ctx.font = `700 ${Math.max(8, Math.round(rad * 0.8))}px "Rajdhani", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(Math.ceil(p.respawnTimer) + 's', sp.x, sp.y);
          ctx.restore();
        }
        return;
      }

      // Active glowing vertical light beacon column (helps spot medkits across arena!)
      const bob = Math.sin(t * 3.1 + p.x * 0.7) * 0.16;
      const py = 0.88 + bob;
      const beaconH = isMega ? 6.5 : isMed ? 4.2 : 3.4;
      const baseP = this.project(p.x, 0.05, p.z);
      const topP = this.project(p.x, beaconH, p.z);
      if (baseP && topP) {
        const grad = ctx.createLinearGradient(baseP.x, baseP.y, topP.x, topP.y);
        grad.addColorStop(0, col);
        grad.addColorStop(0.5, isMega ? 'rgba(255,217,61,0.18)' : 'rgba(57,255,136,0.12)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save();
        ctx.globalAlpha = (lowHp && isMed) ? 0.55 + Math.sin(t * 9) * 0.25 : 0.3;
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(4, Math.min(34, (isMega ? 0.5 : 0.32) * baseP.s));
        ctx.beginPath();
        ctx.moveTo(baseP.x, baseP.y);
        ctx.lineTo(topP.x, topP.y);
        ctx.stroke();
        ctx.restore();
      }

      // Spinning 3D Crate
      const ang = t * 1.8 + p.z;
      const s = isMega ? 0.44 : 0.34;
      const hs = isMega ? 0.29 : 0.23;
      const cos = Math.cos(ang), sin = Math.sin(ang);
      const rot = (lx, ly, lz) => [p.x + lx * cos - lz * sin, py + ly, p.z + lx * sin + lz * cos];

      const bodyCol = isMega ? 'rgba(42, 34, 8, 0.92)' : isMed ? 'rgba(235, 255, 245, 0.95)' : isShield ? 'rgba(10, 32, 52, 0.92)' : 'rgba(44, 10, 38, 0.92)';
      const top = [rot(-s, hs, -s), rot(s, hs, -s), rot(s, hs, s), rot(-s, hs, s)];
      const bot = [rot(-s, -hs, -s), rot(s, -hs, -s), rot(s, -hs, s), rot(-s, -hs, s)];
      const faces = [
        [bot[0], bot[1], top[1], top[0]],
        [bot[1], bot[2], top[2], top[1]],
        [bot[2], bot[3], top[3], top[2]],
        [bot[3], bot[0], top[0], top[3]],
        top
      ];
      for (const f of faces) this.drawPoly3D(f, bodyCol, col, isMega ? 2.1 : 1.5, 0.96);

      // Billboard glow halo + crisp `+` cross or icon
      const cp = this.project(p.x, py, p.z);
      if (cp) {
        const r = Math.max(9, Math.min(48, 0.42 * cp.s));
        ctx.save();
        const halo = ctx.createRadialGradient(cp.x, cp.y, r * 0.2, cp.x, cp.y, r * 2.1);
        halo.addColorStop(0, isMega ? 'rgba(255,217,61,0.5)' : isMed ? 'rgba(57,255,136,0.42)' : 'rgba(0,217,255,0.4)');
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cp.x, cp.y, r * 2.1, 0, Math.PI * 2);
        ctx.fill();

        if (isMed) {
          // Crisp Medical Cross
          const cw = r * 0.85, ct = r * 0.34;
          ctx.fillStyle = isMega ? '#ffd93d' : '#10b981';
          ctx.fillRect(cp.x - cw * 0.5, cp.y - ct * 0.5, cw, ct);
          ctx.fillRect(cp.x - ct * 0.5, cp.y - cw * 0.5, ct, cw);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1, r * 0.08);
          ctx.strokeRect(cp.x - cw * 0.5, cp.y - ct * 0.5, cw, ct);
        } else if (isShield) {
          ctx.strokeStyle = '#00f0ff';
          ctx.lineWidth = Math.max(2, r * 0.16);
          ctx.beginPath();
          ctx.moveTo(cp.x, cp.y - r * 0.55);
          ctx.lineTo(cp.x + r * 0.45, cp.y - r * 0.25);
          ctx.lineTo(cp.x + r * 0.32, cp.y + r * 0.32);
          ctx.lineTo(cp.x, cp.y + r * 0.58);
          ctx.lineTo(cp.x - r * 0.32, cp.y + r * 0.32);
          ctx.lineTo(cp.x - r * 0.45, cp.y - r * 0.25);
          ctx.closePath();
          ctx.stroke();
        } else {
          // Overcharge lightning bolt
          ctx.fillStyle = '#ff3ea5';
          ctx.font = `900 ${Math.round(r * 1.1)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚡', cp.x, cp.y);
        }

        // Spot label floating above crate when reasonably close (or AR)
        if (cp.z < (isAR ? 34 : 26) || (lowHp && isMed)) {
          const ly = cp.y - r * 1.5;
          const label = isMega ? `MEGA MEDKIT +100` : p.type === 'trauma_kit' ? `TRAUMA KIT +55` : isMed ? `MEDKIT +35` : isShield ? `SHIELD +50` : `OVERCHARGE`;
          ctx.font = `700 ${Math.max(10, Math.min(13, Math.round(r * 0.48)))}px "Rajdhani", sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(4, 10, 22, 0.78)';
          const tw = ctx.measureText(label).width + 12;
          ctx.fillRect(cp.x - tw * 0.5, ly - 9, tw, 17);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.strokeRect(cp.x - tw * 0.5, ly - 9, tw, 17);
          ctx.fillStyle = col;
          ctx.fillText(label, cp.x, ly + 3);
          if (cp.z < 18) {
            ctx.font = '600 9px "Rajdhani", sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.fillText(`${p.name} · ${Math.round(cp.z)}m`, cp.x, ly - 15);
          }
        }
        ctx.restore();
      }
    }

    _drawDrone(e, t) {
      const ctx = this.ctx;
      const hover = Math.sin(t * 4 + e.phase) * 0.14;
      const cy = e.y + hover;
      const cp = this.project(e.x, cy, e.z);
      if (!cp) return;

      // Ground contact shadow
      const sh = this.project(e.x, 0.04, e.z);
      if (sh) {
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.ellipse(sh.x, sh.y, Math.max(4, 0.48 * sh.s), Math.max(2, 0.16 * sh.s), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      const r = Math.max(8, Math.min(82, e.radius * cp.s));
      const col = e.stunned > 0 ? '#ffffff' : e.hitFlash > 0 ? '#ffffff' : e.color;

      // Rotating wing fins
      const spin = t * 5 + e.phase;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2, r * 0.12);
      for (let i = 0; i < 4; i++) {
        const a = spin + i * (Math.PI * 0.5);
        const wx = cp.x + Math.cos(a) * r * 1.38;
        const wy = cp.y + Math.sin(a) * r * 0.46;
        ctx.beginPath();
        ctx.moveTo(cp.x, cp.y);
        ctx.lineTo(wx, wy);
        ctx.stroke();
        ctx.fillStyle = '#0c1830';
        ctx.beginPath();
        ctx.arc(wx, wy, Math.max(2, r * 0.2), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Drone chassis diamond/octa
      const grad = ctx.createRadialGradient(cp.x - r * 0.2, cp.y - r * 0.2, r * 0.1, cp.x, cp.y, r);
      grad.addColorStop(0, '#2a3c5f');
      grad.addColorStop(1, '#091121');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.8, r * 0.08);
      ctx.stroke();

      // Shield ring for Shield Drones
      if (e.shield > 0) {
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.75)';
        ctx.lineWidth = Math.max(2, r * 0.09);
        ctx.setLineDash([r * 0.5, r * 0.25]);
        ctx.beginPath();
        ctx.arc(cp.x, cp.y, r * 1.18, t * 2, t * 2 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Glowing weak-point eye core
      const eyeR = r * 0.34;
      ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : (e.droneType === 'striker' ? '#ff3366' : e.droneType === 'shield' ? '#00f0ff' : '#ffb020');
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, eyeR, 0, Math.PI * 2);
      ctx.fill();

      // Health bar above drone
      this._drawEntityBar(cp.x, cp.y - r * 1.28, r * 1.6, e.hp / e.maxHp, e.shield / Math.max(1, e.maxShield || 1), e.name, col, e.stunned > 0);
      ctx.restore();
    }

    _drawBoss(e, t) {
      const ctx = this.ctx;
      const hover = Math.sin(t * 2.1) * 0.22;
      const cy = e.y + hover;
      const cp = this.project(e.x, cy, e.z);
      if (!cp) return;
      const r = Math.max(24, Math.min(180, e.radius * cp.s));
      const flash = e.hitFlash > 0;
      const over = e.overcharging > 0;
      const col = flash ? '#ffffff' : (over ? '#ff2a55' : '#ff3ea5');

      // Outer pulsing aura
      ctx.save();
      const aura = ctx.createRadialGradient(cp.x, cp.y, r * 0.3, cp.x, cp.y, r * 1.7);
      aura.addColorStop(0, over ? 'rgba(255,42,85,0.45)' : 'rgba(255,62,165,0.3)');
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, r * 1.7, 0, Math.PI * 2);
      ctx.fill();

      // Spinning armor plates
      for (let i = 0; i < 6; i++) {
        const a = t * 1.2 + i * (Math.PI / 3);
        const ax = cp.x + Math.cos(a) * r * 1.05;
        const ay = cp.y + Math.sin(a) * r * 0.72;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(a + Math.PI * 0.5);
        ctx.fillStyle = '#181029';
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(2, r * 0.045);
        ctx.fillRect(-r * 0.28, -r * 0.14, r * 0.56, r * 0.28);
        ctx.strokeRect(-r * 0.28, -r * 0.14, r * 0.56, r * 0.28);
        ctx.restore();
      }

      // Main Boss core sphere
      const coreGrad = ctx.createRadialGradient(cp.x - r * 0.2, cp.y - r * 0.2, r * 0.08, cp.x, cp.y, r * 0.76);
      coreGrad.addColorStop(0, '#3e1f52');
      coreGrad.addColorStop(1, '#10061a');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, r * 0.76, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = Math.max(2.5, r * 0.05);
      ctx.stroke();

      // Weak-point glowing eye
      const eyeR = r * 0.34;
      ctx.fillStyle = over ? '#ffff66' : '#ff2a55';
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, eyeR * 0.42, 0, Math.PI * 2);
      ctx.fill();

      // Overcharge warning ring
      if (over) {
        ctx.strokeStyle = '#ffff66';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cp.x, cp.y, r * (1.35 + Math.sin(t * 25) * 0.12), 0, Math.PI * 2);
        ctx.stroke();
      }

      this._drawEntityBar(cp.x, cp.y - r * 1.25, Math.max(100, r * 2.1), e.hp / e.maxHp, 0, `BOSS · ${e.name}`, '#ff3ea5', e.stunned > 0);
      ctx.restore();
    }

    _drawBot(e, t) {
      const ctx = this.ctx;
      const feet = this.project(e.x, 0.03, e.z);
      const chest = this.project(e.x, 1.15, e.z);
      const head = this.project(e.x, 1.78, e.z);
      if (!feet || !head || !chest) return;

      const h = Math.max(18, feet.y - head.y);
      const w = h * 0.42;
      const flash = e.hitFlash > 0;
      const col = flash ? '#ffffff' : e.color;
      const isAlly = e.team === 'alpha' && stateAllyColor(e);

      // Shadow
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(feet.x, feet.y, w * 0.65, w * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle team beacon ring on feet
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(feet.x, feet.y, w * 0.85, w * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      const sway = Math.sin(t * 7 + e.phase) * (e.moving ? w * 0.09 : w * 0.02);

      // Legs
      ctx.strokeStyle = '#182438';
      ctx.lineWidth = Math.max(3, w * 0.24);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(chest.x - w * 0.2, feet.y - h * 0.42);
      ctx.lineTo(feet.x - w * 0.22 - sway, feet.y);
      ctx.moveTo(chest.x + w * 0.2, feet.y - h * 0.42);
      ctx.lineTo(feet.x + w * 0.22 + sway, feet.y);
      ctx.stroke();

      // Neon shin trim
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.2, w * 0.05);
      ctx.beginPath();
      ctx.moveTo(feet.x - w * 0.22 - sway, feet.y - h * 0.06);
      ctx.lineTo(chest.x - w * 0.2, feet.y - h * 0.34);
      ctx.moveTo(feet.x + w * 0.22 + sway, feet.y - h * 0.06);
      ctx.lineTo(chest.x + w * 0.2, feet.y - h * 0.34);
      ctx.stroke();

      // Torso armor vest (classic laser tag vest!)
      const tw = w * 0.88, th = h * 0.38;
      const tx = chest.x - tw * 0.5, ty = head.y + h * 0.22;
      ctx.fillStyle = flash ? '#ffffff' : '#111d33';
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.6, w * 0.07);
      this._roundRect(ctx, tx, ty, tw, th, w * 0.14);
      ctx.fill();
      ctx.stroke();

      // Chest target core LED (classic laser tag sensor!)
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(chest.x, ty + th * 0.46, Math.max(2.5, tw * 0.19), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(chest.x, ty + th * 0.46, Math.max(1.2, tw * 0.09), 0, Math.PI * 2);
      ctx.fill();

      // Helmet / Head with glowing visor
      const hr = Math.max(5, h * 0.13);
      ctx.fillStyle = flash ? '#ffffff' : '#101a2e';
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1.5, hr * 0.14);
      ctx.beginPath();
      ctx.arc(head.x, head.y + hr * 0.2, hr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Visor slit
      ctx.fillStyle = col;
      ctx.fillRect(head.x - hr * 0.65, head.y + hr * 0.05, hr * 1.3, Math.max(2, hr * 0.34));

      // Shield bubble if bot has shield
      if (e.shield > 0) {
        ctx.strokeStyle = 'rgba(0, 224, 255, 0.42)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(chest.x, chest.y + h * 0.05, w * 0.85, h * 0.56, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Label + health/shield bar (+ medkit icon if bot is heading for a medkit!)
      const tag = e.state === 'seek_medkit' ? `${e.name} ✚` : e.name;
      this._drawEntityBar(head.x, head.y - hr * 1.7, Math.max(44, w * 1.4), e.hp / e.maxHp, e.shield / 100, tag, col, e.stunned > 0, isAlly);
      ctx.restore();
    }

    _drawEntityBar(cx, cy, width, hpFrac, shFrac, label, color, stunned) {
      const ctx = this.ctx;
      const bw = Math.max(38, Math.min(130, width));
      const bh = 5;
      hpFrac = Math.max(0, Math.min(1, hpFrac));
      shFrac = Math.max(0, Math.min(1, shFrac || 0));

      ctx.font = '700 11px "Rajdhani", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = stunned ? '#ffff66' : 'rgba(255,255,255,0.92)';
      ctx.fillText(stunned ? `${label} · STUN` : label, cx, cy - 5);

      ctx.fillStyle = 'rgba(4,10,20,0.82)';
      ctx.fillRect(cx - bw * 0.5 - 1, cy - 1, bw + 2, bh + 2);
      ctx.fillStyle = hpFrac > 0.45 ? color : '#ff3355';
      ctx.fillRect(cx - bw * 0.5, cy, bw * hpFrac, bh);
      if (shFrac > 0.01) {
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(cx - bw * 0.5, cy - 3, bw * Math.min(1, shFrac), 2.5);
      }
    }

    _drawBeam(b, t) {
      const alpha = Math.max(0, b.life / b.maxLife);
      let col = b.color;
      if (col === 'rainbow') {
        col = `hsl(${Math.floor((t * 360 + b.seed * 120) % 360)}, 100%, 62%)`;
      }
      // Outer neon glow
      this.drawLine3D(b.x1, b.y1, b.z1, b.x2, b.y2, b.z2, col, b.width * 2.6 * alpha + 1, alpha * 0.35);
      // Inner white-hot core
      this.drawLine3D(b.x1, b.y1, b.z1, b.x2, b.y2, b.z2, '#ffffff', Math.max(1.2, b.width * 0.85 * alpha), alpha);
    }

    _drawFlashbang(fb, t) {
      const cp = this.project(fb.x, fb.y, fb.z);
      if (!cp) return;
      const r = Math.max(4, Math.min(20, 0.22 * cp.s));
      const ctx = this.ctx;
      ctx.save();
      const pulse = Math.sin(t * 28) > 0;
      ctx.fillStyle = pulse ? '#ffffff' : '#ffcf33';
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ff9900';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    _drawParticle(pt) {
      const cp = this.project(pt.x, pt.y, pt.z);
      if (!cp) return;
      const a = Math.max(0, pt.life / pt.maxLife);
      const r = Math.max(1.5, pt.size * cp.s * 0.08 * a);
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    _drawPopup(pop) {
      const cp = this.project(pop.x, pop.y, pop.z);
      if (!cp) return;
      const a = Math.max(0, pop.life / pop.maxLife);
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${pop.big ? 22 : 16}px "Orbitron", "Rajdhani", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillText(pop.text, cp.x + 1.5, cp.y + 1.5);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, cp.x, cp.y);
      ctx.restore();
    }

    // Grounded Metallic Tactical First-Person Blaster (VIPER / PULSE / RAIL / SCATTER)
    // (Also ready to swap with a Tripo 3D .glb weapon overlay once generated & imported.)
    _drawBlaster(state) {
      const ctx = this.ctx;
      const { w, h } = this;
      const skin = state.skin;
      const weapon = state.weapon;
      const heatFrac = state.player.heat / 100;
      const t = state.time;

      const scale = Math.min(w, h) / 720;
      const bobX = Math.sin(state.bobPhase) * 5.5 * scale;
      const bobY = Math.abs(Math.cos(state.bobPhase)) * 4.5 * scale;
      const kick = state.recoilVisual * (weapon.id === 'rail' || weapon.id === 'scatter' ? 40 : 28) * scale;
      const bx = w * 0.72 + bobX + kick * 0.2;
      const by = h * 0.87 + bobY + kick;

      let accent = skin.accent;
      if (skin.animated === 'prism') {
        accent = `hsl(${Math.floor((t * 95) % 360)}, 75%, 64%)`;
      } else if (skin.animated === 'pulse') {
        accent = Math.sin(t * 4) > 0 ? skin.accent : skin.trim;
      }
      const heatCol = state.player.overheated ? '#ff3b4e' : heatFrac > 0.72 ? '#f59e0b' : accent;

      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(-0.14 + state.recoilVisual * 0.16);
      ctx.scale(scale, scale);

      const len = weapon.id === 'rail' ? 195 : weapon.id === 'pulse' ? 158 : weapon.id === 'scatter' ? 162 : 128;
      const bodyH = weapon.id === 'scatter' ? 88 : weapon.id === 'rail' ? 76 : 68;

      // Subtle directional muzzle flash
      if (state.muzzleFlash > 0) {
        const fx = weapon.id === 'rail' ? -len - 46 : -len - 10;
        const fy = -78;
        const fr = (weapon.id === 'scatter' ? 62 : 42) * state.muzzleFlash + 14;
        const mg = ctx.createRadialGradient(fx, fy, 2, fx, fy, fr);
        mg.addColorStop(0, 'rgba(255,255,255,0.95)');
        mg.addColorStop(0.45, state.tracerColor === 'rainbow' ? accent : state.tracerColor);
        mg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI * 2); ctx.fill();
      }

      // Grip with textured polymer ribbing
      const gripGrad = ctx.createLinearGradient(-10, 0, 62, 125);
      gripGrad.addColorStop(0, '#2a303b'); gripGrad.addColorStop(1, '#12161c');
      ctx.fillStyle = gripGrad;
      ctx.beginPath();
      ctx.moveTo(16, -4); ctx.lineTo(66, 124); ctx.lineTo(14, 134); ctx.lineTo(-24, 6);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath(); ctx.moveTo(-4 + i * 5, 22 + i * 16); ctx.lineTo(28 + i * 5, 18 + i * 16); ctx.stroke();
      }

      // Trigger guard + trigger
      ctx.strokeStyle = '#1b2029'; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.moveTo(-16, 4); ctx.lineTo(-34, 24); ctx.lineTo(-68, 12); ctx.lineTo(-56, -12); ctx.stroke();
      ctx.strokeStyle = '#9aa4b2'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-30, -8); ctx.quadraticCurveTo(-36, 6, -28, 14); ctx.stroke();

      // Magazine / Foregrip for Pulse carbine
      if (weapon.id === 'pulse') {
        ctx.fillStyle = '#191e27';
        ctx.beginPath();
        ctx.moveTo(-66, -14); ctx.lineTo(-42, -10); ctx.lineTo(-54, 66); ctx.lineTo(-78, 60);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 1; ctx.stroke();
        // Angled foregrip
        ctx.fillStyle = '#252b36';
        ctx.beginPath();
        ctx.moveTo(-116, -20); ctx.lineTo(-94, -18); ctx.lineTo(-102, 18); ctx.lineTo(-124, 12);
        ctx.closePath(); ctx.fill();
      }

      // Main receiver (shaded brushed gunmetal)
      const metalGrad = ctx.createLinearGradient(-len, -105, 60, -10);
      metalGrad.addColorStop(0, '#3a424f');
      metalGrad.addColorStop(0.32, skin.body);
      metalGrad.addColorStop(0.7, '#222833');
      metalGrad.addColorStop(1, '#12161d');
      ctx.fillStyle = metalGrad;
      ctx.beginPath();
      ctx.moveTo(-len, -88);
      ctx.lineTo(70, -64);
      ctx.lineTo(80, 12);
      ctx.lineTo(-len + 20, -88 + bodyH);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1.6; ctx.stroke();

      // Upper machined specular bevel edge
      ctx.strokeStyle = 'rgba(220,235,255,0.28)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-len + 4, -84); ctx.lineTo(66, -61); ctx.stroke();

      // Picatinny top rail notches
      ctx.fillStyle = '#141922';
      ctx.fillRect(-len + 16, -98, len + 26, 13);
      ctx.fillStyle = '#2b3340';
      for (let x = -len + 22; x < 34; x += 14) ctx.fillRect(x, -102, 8, 5);

      // Weapon-specific front assembly & optics
      if (weapon.id === 'viper') {
        // Compact reflex sight
        ctx.fillStyle = '#181e27'; ctx.fillRect(-38, -124, 48, 22);
        ctx.fillStyle = 'rgba(86,204,242,0.18)'; ctx.fillRect(-32, -120, 36, 14);
        ctx.fillStyle = '#ff3b4e'; ctx.beginPath(); ctx.arc(-14, -113, 2.2, 0, Math.PI * 2); ctx.fill();
        // Suppressor tip
        ctx.fillStyle = '#161b22'; ctx.fillRect(-len - 22, -84, 24, 22);
      } else if (weapon.id === 'rail') {
        // Long twin magnetic accelerator rails + sniper scope
        ctx.fillStyle = '#232934'; ctx.fillRect(-len - 52, -92, 58, 12);
        ctx.fillStyle = '#1c222c'; ctx.fillRect(-len - 52, -62, 58, 12);
        ctx.fillStyle = heatCol; ctx.fillRect(-len - 46, -77, 50, 7);
        // Scope cylinder
        ctx.fillStyle = '#171c24'; ctx.fillRect(-74, -130, 96, 22);
        ctx.fillStyle = '#2e3745'; ctx.fillRect(-82, -134, 18, 30); ctx.fillRect(16, -133, 18, 28);
        ctx.fillStyle = 'rgba(242,201,76,0.28)'; ctx.fillRect(-82, -130, 4, 22);
      } else if (weapon.id === 'scatter') {
        // Wide heavy twin-barrel EMP muzzle + pump slide
        ctx.fillStyle = '#181d25'; ctx.fillRect(-len - 20, -90, 26, 24);
        ctx.fillStyle = '#141820'; ctx.fillRect(-len - 20, -60, 26, 24);
        // Pump grip under barrel
        ctx.fillStyle = '#2e3540'; ctx.fillRect(-len + 28, -22, 68, 20);
        ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2;
        for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(-len + 36 + i * 9, -22); ctx.lineTo(-len + 36 + i * 9, -2); ctx.stroke(); }
      } else {
        // Pulse holographic box optic
        ctx.fillStyle = '#181e28'; ctx.fillRect(-58, -128, 62, 26);
        ctx.fillStyle = 'rgba(232,121,166,0.2)'; ctx.fillRect(-50, -122, 46, 15);
      }

      // Subtle heat strip indicator (restrained, realistic LED line)
      ctx.fillStyle = heatCol;
      ctx.fillRect(-len + 22, -71, len * 0.48, 4);

      // Machined cooling vent slots
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(-len + 26 + i * 22, -56, 14, 15);
        ctx.fillStyle = heatFrac > 0.2 ? heatCol : '#283242';
        ctx.globalAlpha = Math.max(0.25, heatFrac);
        ctx.fillRect(-len + 28 + i * 22, -52, 10, 7);
        ctx.globalAlpha = 1;
      }

      // Integrated rear ammo/heat readout panel
      ctx.fillStyle = '#0c1017'; ctx.fillRect(-16, -54, 68, 18);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1; ctx.strokeRect(-16, -54, 68, 18);
      ctx.fillStyle = heatCol;
      ctx.fillRect(-12, -49, 60 * Math.min(1, heatFrac), 8);

      ctx.restore();
    }

    _roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  }

  function stateAllyColor(e) {
    return e.isAlly;
  }

  window.PW_RENDERER = Renderer3D;
})();
