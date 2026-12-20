/* Pulse Wars AR — Game Data, Arena Map, Medkit Spots, Skins & Persistence */
(function () {
  const STORAGE_KEY = 'pulse_wars_ar_save_v1';

  const WEAPONS = {
    viper: {
      id: 'viper',
      name: 'VIPER',
      role: 'Precision Sidearm',
      traitName: 'DEADSHOT CRIT',
      traitDesc: '1.8x weak-point crits & fastest cooling',
      price: 0,
      damage: 25,
      critMult: 1.8,
      fireRate: 0.25,      // seconds between shots
      heatPerShot: 10,
      coolRate: 36,
      overheatPenalty: 1.45,
      spread: 0.005,
      range: 55,
      beamWidth: 3.0,
      beamLife: 0.13,
      recoil: 0.022,
      shake: 0.16,
      pellets: 1,
      pierceShield: false,
      pierceTargets: false,
      rampUp: false,
      empSlow: 0,
      auto: true,
      tracerDefault: '#56ccf2',
      color: '#56ccf2',
      stats: { dmg: 60, rof: 62, heat: 90, acc: 94 }
    },
    pulse: {
      id: 'pulse',
      name: 'PULSE',
      role: 'Kinetic Carbine',
      traitName: 'MOMENTUM RAMP',
      traitDesc: 'Fires up to 42% faster; hits vent heat',
      price: 280,
      damage: 13,
      critMult: 1.35,
      fireRate: 0.145,
      heatPerShot: 6.8,
      coolRate: 26,
      overheatPenalty: 2.0,
      spread: 0.022,
      range: 44,
      beamWidth: 2.4,
      beamLife: 0.09,
      recoil: 0.014,
      shake: 0.12,
      pellets: 1,
      pierceShield: false,
      pierceTargets: false,
      rampUp: true,
      hitCoolRefund: 2.5,
      empSlow: 0,
      auto: true,
      tracerDefault: '#e879a6',
      color: '#e879a6',
      stats: { dmg: 44, rof: 96, heat: 60, acc: 72 }
    },
    rail: {
      id: 'rail',
      name: 'RAIL',
      role: 'Heavy Lance',
      traitName: 'SHIELD PIERCE',
      traitDesc: 'Ignores shields & pierces lined-up targets',
      price: 650,
      damage: 56,
      critMult: 1.55,
      fireRate: 0.78,
      heatPerShot: 38,
      coolRate: 24,
      overheatPenalty: 2.25,
      spread: 0.001,
      range: 72,
      beamWidth: 5.5,
      beamLife: 0.25,
      recoil: 0.055,
      shake: 0.55,
      pellets: 1,
      pierceShield: true,
      pierceTargets: true,
      rampUp: false,
      empSlow: 0,
      auto: false,
      tracerDefault: '#f2c94c',
      color: '#f2c94c',
      stats: { dmg: 98, rof: 28, heat: 38, acc: 99 }
    },
    scatter: {
      id: 'scatter',
      name: 'SCATTER',
      role: 'CQB Disruptor',
      traitName: 'EMP SPREAD',
      traitDesc: '5-pellet burst that slows tagged enemies',
      price: 420,
      damage: 11,
      critMult: 1.35,
      fireRate: 0.58,
      heatPerShot: 24,
      coolRate: 29,
      overheatPenalty: 1.9,
      spread: 0.088,
      range: 24,
      beamWidth: 2.2,
      beamLife: 0.14,
      recoil: 0.048,
      shake: 0.42,
      pellets: 5,
      pierceShield: false,
      pierceTargets: false,
      rampUp: false,
      empSlow: 0.9,
      auto: false,
      tracerDefault: '#45d494',
      color: '#45d494',
      stats: { dmg: 84, rof: 42, heat: 54, acc: 46 }
    }
  };

  // Purely cosmetic skins (never alter gameplay stats)
  const SKINS = [
    { id: 'factory', name: 'Factory', rarity: 'common', body: '#374659', accent: '#00f0ff', trim: '#7f93ab', glow: '#00f0ff', price: 0 },
    { id: 'graphite', name: 'Graphite', rarity: 'common', body: '#1f232a', accent: '#ff9d2e', trim: '#4b5563', glow: '#ff9d2e', price: 0 },
    { id: 'desert', name: 'Desert', rarity: 'common', body: '#b08f6a', accent: '#ff5d47', trim: '#6b533b', glow: '#ff7e67', price: 0 },
    { id: 'glacier', name: 'Glacier', rarity: 'rare', body: '#dce8f5', accent: '#28c7ff', trim: '#8aa4c2', glow: '#6fe0ff', price: 180 },
    { id: 'crimson', name: 'Crimson', rarity: 'rare', body: '#3a1420', accent: '#ff3366', trim: '#78223d', glow: '#ff4f7a', price: 220 },
    { id: 'pulse_fx', name: 'Pulse', rarity: 'epic', body: '#27143b', accent: '#ff3ea5', trim: '#00f0ff', glow: '#ff3ea5', animated: 'pulse', price: 360 },
    { id: 'venom', name: 'Venom', rarity: 'epic', body: '#12291c', accent: '#39ff88', trim: '#235e3e', glow: '#39ff88', animated: 'pulse', price: 380 },
    { id: 'prism', name: 'Prism', rarity: 'prism', body: '#1b1d33', accent: '#ffffff', trim: '#a68cff', glow: '#7df9ff', animated: 'prism', price: 650 }
  ];

  const TRACERS = [
    { id: 'default', name: 'Standard', rarity: 'common', color: null, price: 0 },
    { id: 'cyber', name: 'Cyber Cyan', rarity: 'common', color: '#00f0ff', price: 0 },
    { id: 'solar', name: 'Solar Gold', rarity: 'rare', color: '#ffcf33', price: 160 },
    { id: 'emerald', name: 'Bio Lime', rarity: 'rare', color: '#39ff88', price: 160 },
    { id: 'magenta', name: 'Shockwave', rarity: 'epic', color: '#ff2ec4', price: 280 },
    { id: 'rainbow', name: 'Prism Beam', rarity: 'prism', color: 'rainbow', price: 520 }
  ];

  const TAG_CARDS = [
    { id: 'spark', name: 'NEON STRIKE', icon: '⚡', bg: 'linear-gradient(120deg,#082032,#0e7490)', accent: '#00f0ff', rarity: 'common', price: 0 },
    { id: 'blaze', name: 'SOLAR FLARE', icon: '✦', bg: 'linear-gradient(120deg,#3b150e,#c2410c)', accent: '#ffb020', rarity: 'common', price: 0 },
    { id: 'medic', name: 'MED HUNTER', icon: '✚', bg: 'linear-gradient(120deg,#062a20,#059669)', accent: '#39ff88', rarity: 'rare', price: 180 },
    { id: 'phantom', name: 'VOID GHOST', icon: '◈', bg: 'linear-gradient(120deg,#1f1037,#7e22ce)', accent: '#d8b4fe', rarity: 'epic', price: 320 },
    { id: 'prism_card', name: 'APEX PRISM', icon: '♛', bg: 'linear-gradient(120deg,#0f172a,#ec4899,#06b6d4)', accent: '#ffffff', rarity: 'prism', price: 600 }
  ];

  // Arena bounds: x in [-26, 26], z in [-26, 26], floor y = 0, wall height = 5.5
  const ARENA_HALF = 26;
  const WALL_HEIGHT = 5.5;

  // Obstacle boxes: { x, z, w, d, h, color, accent, label }
  const ARENA_WALLS = [
    // Center island low/mid cover pillars forming contested ring around CENTER PAD
    { x: -5.2, z: -5.2, w: 2.2, d: 2.2, h: 3.1, color: '#142033', accent: '#00f0ff' },
    { x:  5.2, z: -5.2, w: 2.2, d: 2.2, h: 3.1, color: '#142033', accent: '#00f0ff' },
    { x: -5.2, z:  5.2, w: 2.2, d: 2.2, h: 3.1, color: '#142033', accent: '#ff3ea5' },
    { x:  5.2, z:  5.2, w: 2.2, d: 2.2, h: 3.1, color: '#142033', accent: '#ff3ea5' },

    // North & South tactical barriers
    { x:  0, z: -13.5, w: 9.0, d: 1.6, h: 2.2, color: '#16243a', accent: '#00f0ff' },
    { x:  0, z:  13.5, w: 9.0, d: 1.6, h: 2.2, color: '#16243a', accent: '#ff3ea5' },

    // East & West flank walls
    { x: -13.5, z:  0, w: 1.6, d: 8.6, h: 2.6, color: '#172338', accent: '#39ff88' },
    { x:  13.5, z:  0, w: 1.6, d: 8.6, h: 2.6, color: '#172338', accent: '#39ff88' },

    // Corner bunker blocks
    { x: -16.5, z: -16.5, w: 4.5, d: 1.8, h: 2.5, color: '#182436', accent: '#7c6cff' },
    { x:  16.5, z: -16.5, w: 4.5, d: 1.8, h: 2.5, color: '#182436', accent: '#7c6cff' },
    { x: -16.5, z:  16.5, w: 4.5, d: 1.8, h: 2.5, color: '#182436', accent: '#ffb020' },
    { x:  16.5, z:  16.5, w: 4.5, d: 1.8, h: 2.5, color: '#182436', accent: '#ffb020' },

    // Side wing crates for peeking around corners
    { x: -11.5, z: -10.5, w: 2.6, d: 2.6, h: 1.6, color: '#1b2840', accent: '#00f0ff' },
    { x:  11.5, z:  10.5, w: 2.6, d: 2.6, h: 1.6, color: '#1b2840', accent: '#ff3ea5' }
  ];

  // Medkit & Tactical Pickup Spots across distinct named arena zones
  const PICKUP_SPOTS = [
    { id: 'center_pad',   name: 'CENTER PAD',   x:   0,   z:   0,   type: 'mega_medkit', respawn: 32, heal: 100, shield: 35, initialDelay: 0 },
    { id: 'north_cove',   name: 'NORTH COVE',   x:   0,   z: -18.5, type: 'trauma_kit',  respawn: 22, heal: 55,  shield: 0,  initialDelay: 0 },
    { id: 'south_deck',   name: 'SOUTH DECK',   x:   0,   z:  18.5, type: 'trauma_kit',  respawn: 22, heal: 55,  shield: 0,  initialDelay: 0 },
    { id: 'east_pillar',  name: 'EAST PILLAR',  x:  18.5, z:   0,   type: 'medkit',      respawn: 15, heal: 35,  shield: 0,  initialDelay: 0 },
    { id: 'west_alcove',  name: 'WEST ALCOVE',  x: -18.5, z:   0,   type: 'medkit',      respawn: 15, heal: 35,  shield: 0,  initialDelay: 0 },
    { id: 'ne_bay',       name: 'NE SUPPLY BAY',x:  20.5, z: -20.0, type: 'medkit',      respawn: 16, heal: 35,  shield: 0,  initialDelay: 0 },
    { id: 'sw_bay',       name: 'SW SUPPLY BAY',x: -20.5, z:  20.0, type: 'medkit',      respawn: 16, heal: 35,  shield: 0,  initialDelay: 0 },
    { id: 'nw_corner',    name: 'NW FLANK',     x: -20.0, z: -19.5, type: 'shield_cell', respawn: 24, heal: 0,   shield: 50, initialDelay: 0 },
    { id: 'se_corner',    name: 'SE FLANK',     x:  20.0, z:  19.5, type: 'overcharge',  respawn: 26, heal: 0,   shield: 20, initialDelay: 0 }
  ];

  // Player & bot spawn points (clear of walls)
  const SPAWN_POINTS = [
    { x:   0, z:  21.5, team: 'alpha', yaw: 0 },
    { x: -10, z:  21.0, team: 'alpha', yaw: 0.25 },
    { x:  10, z:  21.0, team: 'alpha', yaw: -0.25 },
    { x:   0, z: -21.5, team: 'omega', yaw: Math.PI },
    { x: -10, z: -21.0, team: 'omega', yaw: Math.PI - 0.25 },
    { x:  10, z: -21.0, team: 'omega', yaw: Math.PI + 0.25 },
    { x: -22.5, z: -8, team: 'ffa', yaw: -Math.PI / 2 },
    { x:  22.5, z:  8, team: 'ffa', yaw:  Math.PI / 2 }
  ];

  const BOT_PROFILES = [
    { name: 'VEX',   color: '#ff3ea5', card: 'phantom', weapon: 'pulse' },
    { name: 'NOVA',  color: '#ffb020', card: 'blaze',   weapon: 'viper' },
    { name: 'KAI',   color: '#a855f7', card: 'spark',   weapon: 'rail'  },
    { name: 'ZARA',  color: '#ff5d47', card: 'medic',   weapon: 'pulse' },
    { name: 'ORION', color: '#00f0ff', card: 'spark',   weapon: 'viper' },
    { name: 'ECHO',  color: '#39ff88', card: 'medic',   weapon: 'viper' }
  ];

  const MOCK_LEADERBOARD = [
    { name: 'SHAKA_PRO',   tags: 1482, wins: 94,  medkits: 318, level: 28 },
    { name: 'NEON_VALK',   tags: 1219, wins: 81,  medkits: 264, level: 24 },
    { name: 'LASER_FOX',   tags: 986,  wins: 62,  medkits: 211, level: 21 },
    { name: 'APEX_MIRA',   tags: 804,  wins: 50,  medkits: 179, level: 18 },
    { name: 'PULSE_ZERO',  tags: 610,  wins: 39,  medkits: 132, level: 14 },
    { name: 'AR_ROOKIE',   tags: 315,  wins: 18,  medkits: 76,  level: 9  }
  ];

  const BOSS_NAMES = [
    'AEGIS CORE',
    'SOLAR WARDEN',
    'PRISM OVERLORD',
    'OMEGA SENTINEL',
    'HYPERION EYE'
  ];

  const DEFAULT_SAVE = {
    playerName: 'PLAYER_1',
    level: 1,
    xp: 0,
    lbucks: 240,
    crates: 1,
    selectedWeapon: 'viper',
    selectedSkin: 'factory',
    selectedTracer: 'default',
    selectedCard: 'spark',
    unlockedWeapons: ['viper'],
    unlockedSkins: ['factory', 'graphite', 'desert'],
    unlockedTracers: ['default', 'cyber'],
    unlockedCards: ['spark', 'blaze'],
    stats: { tags: 0, wins: 0, matches: 0, medkits: 0, bestWave: 0 },
    muted: false
  };

  function loadSave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_SAVE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_SAVE),
        ...parsed,
        stats: { ...DEFAULT_SAVE.stats, ...(parsed.stats || {}) }
      };
    } catch {
      return structuredClone(DEFAULT_SAVE);
    }
  }

  function writeSave(save) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch { /* ignore storage quota errors */ }
  }

  function getSkin(id) {
    return SKINS.find(s => s.id === id) || SKINS[0];
  }
  function getTracer(id) {
    return TRACERS.find(t => t.id === id) || TRACERS[0];
  }
  function getCard(id) {
    return TAG_CARDS.find(c => c.id === id) || TAG_CARDS[0];
  }

  function genRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  window.PW_DATA = {
    WEAPONS, SKINS, TRACERS, TAG_CARDS,
    ARENA_HALF, WALL_HEIGHT, ARENA_WALLS,
    PICKUP_SPOTS, SPAWN_POINTS, BOT_PROFILES,
    MOCK_LEADERBOARD, BOSS_NAMES,
    loadSave, writeSave, getSkin, getTracer, getCard, genRoomCode
  };
})();
