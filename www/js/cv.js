/* Pulse Wars AR — Real-Time Camera Color Vest & Target Badge Detection */
(function () {
  // Preset HSV ranges for outdoor/indoor high-visibility shirts & phone target badges
  // Hue: 0..360, Sat: 0..1, Val: 0..1
  const VEST_COLORS = {
    red:     { id: 'red',     name: 'RED',     hex: '#ff2e4d', hRanges: [[0, 18], [338, 360]], minS: 0.36, minV: 0.24 },
    blue:    { id: 'blue',    name: 'BLUE',    hex: '#1e90ff', hRanges: [[198, 245]],           minS: 0.34, minV: 0.22 },
    green:   { id: 'green',   name: 'GREEN',   hex: '#1ee86b', hRanges: [[95, 160]],            minS: 0.32, minV: 0.22 },
    yellow:  { id: 'yellow',  name: 'YELLOW',  hex: '#ffe12b', hRanges: [[42, 70]],             minS: 0.36, minV: 0.34 },
    magenta: { id: 'magenta', name: 'MAGENTA', hex: '#ff2ec4', hRanges: [[282, 336]],           minS: 0.32, minV: 0.24 },
    cyan:    { id: 'cyan',    name: 'CYAN',    hex: '#00e5ff', hRanges: [[166, 198]],           minS: 0.34, minV: 0.28 }
  };

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d > 1e-5) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
      if (h < 0) h += 360;
    }
    const s = max > 1e-5 ? d / max : 0;
    return [h, s, max];
  }

  function hueDist(a, b) {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  }

  class VisionDetector {
    constructor() {
      this.scanSize = 72;
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.scanSize;
      this.canvas.height = this.scanSize;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });

      this.proofCanvas = document.createElement('canvas');
      this.proofCanvas.width = 160;
      this.proofCanvas.height = 120;
      this.proofCtx = this.proofCanvas.getContext('2d');

      // Custom per-player calibrated HSV signatures (overrides preset if calibrated!)
      this.calibrated = {}; // playerId -> { h, s, v, hex }
      this.threshold = 0.14; // % of crosshair pixels matching vest color
    }

    setCalibrated(playerId, sig) {
      if (!sig) delete this.calibrated[playerId];
      else this.calibrated[playerId] = sig;
    }

    // Sample the center box of the video stream (handles object-fit: cover aspect ratio!)
    _drawCenterPatch(video, outCtx, outW, outH, cropFrac = 0.22) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return false;
      const side = Math.min(vw, vh) * cropFrac;
      const sx = (vw - side) * 0.5;
      const sy = (vh - side) * 0.5;
      outCtx.drawImage(video, sx, sy, side, side, 0, 0, outW, outH);
      return true;
    }

    // Calibrate exact shirt/vest color currently inside the center reticle
    sampleCenterColor(video) {
      if (!video || !this._drawCenterPatch(video, this.ctx, this.scanSize, this.scanSize, 0.12)) {
        return null;
      }
      const data = this.ctx.getImageData(0, 0, this.scanSize, this.scanSize).data;
      let sumSin = 0, sumCos = 0, sumS = 0, sumV = 0, sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let i = 0; i < data.length; i += 16) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const [h, s, v] = rgbToHsv(r, g, b);
        if (v < 0.12) continue;
        const rad = h * Math.PI / 180;
        sumSin += Math.sin(rad);
        sumCos += Math.cos(rad);
        sumS += s; sumV += v;
        sumR += r; sumG += g; sumB += b;
        count++;
      }
      if (count < 10) return null;
      let h = Math.atan2(sumSin, sumCos) * 180 / Math.PI;
      if (h < 0) h += 360;
      const r = Math.round(sumR / count), g = Math.round(sumG / count), b = Math.round(sumB / count);
      const hex = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
      return { h: Math.round(h), s: +(sumS / count).toFixed(2), v: +(sumV / count).toFixed(2), hex };
    }

    // Match crosshair center against all valid enemy targets
    // targets: array of { id, name, colorId, team, customHsv? }
    scanTargets(video, targets) {
      if (!video || !targets.length) return { locked: null, scores: {} };
      if (!this._drawCenterPatch(video, this.ctx, this.scanSize, this.scanSize, 0.22)) {
        return { locked: null, scores: {} };
      }
      const data = this.ctx.getImageData(0, 0, this.scanSize, this.scanSize).data;
      const total = (this.scanSize * this.scanSize) / 4; // stride 4 pixels
      const counts = {};
      for (const t of targets) counts[t.id] = 0;

      for (let i = 0; i < data.length; i += 16) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const [h, s, v] = rgbToHsv(r, g, b);
        if (v < 0.16) continue;

        for (const t of targets) {
          const cal = this.calibrated[t.id] || t.customHsv;
          if (cal) {
            const hd = hueDist(h, cal.h);
            const sd = Math.abs(s - cal.s);
            const vd = Math.abs(v - cal.v);
            if (hd <= 18 && sd <= 0.28 && vd <= 0.34) counts[t.id]++;
            continue;
          }
          const preset = VEST_COLORS[t.colorId];
          if (!preset) continue;
          if (s >= preset.minS && v >= preset.minV) {
            for (const [lo, hi] of preset.hRanges) {
              if (h >= lo && h <= hi) { counts[t.id]++; break; }
            }
          }
        }
      }

      const scores = {};
      let best = null;
      let bestScore = this.threshold;
      for (const t of targets) {
        const sc = counts[t.id] / total;
        scores[t.id] = sc;
        if (sc > bestScore) { bestScore = sc; best = { target: t, confidence: Math.min(1, sc / 0.45) }; }
      }
      return { locked: best, scores };
    }

    // Capture small JPEG snapshot proof from camera on confirmed hit
    captureProof(video) {
      try {
        if (!video || !video.videoWidth) return null;
        this._drawCenterPatch(video, this.proofCtx, 160, 120, 0.55);
        // Subtle crosshair overlay on proof image
        const ctx = this.proofCtx;
        ctx.strokeStyle = '#ff2e4d';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(80, 60, 18, 0, Math.PI * 2);
        ctx.moveTo(80, 36); ctx.lineTo(80, 84);
        ctx.moveTo(56, 60); ctx.lineTo(104, 60);
        ctx.stroke();
        return this.proofCanvas.toDataURL('image/jpeg', 0.55);
      } catch {
        return null;
      }
    }
  }

  window.PW_CV = {
    VEST_COLORS,
    VisionDetector
  };
})();
