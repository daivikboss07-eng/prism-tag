/* Pulse Wars AR — Dual-Transport Real-World Multiplayer (Local Hotspot WS + Phone-Only P2P) */
(function () {
  function genCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  class NetManager {
    constructor() {
      this.transport = 'none'; // 'ws' | 'p2p' | 'none'
      this.ws = null;
      this.peer = null;
      this.conns = new Map(); // peerId -> PeerJS DataConnection
      this.myId = 'local_' + Math.random().toString(36).slice(2, 8);
      this.room = null;
      this.isHost = false;
      this.connected = false;
      this.handlers = {};
    }

    on(evt, fn) {
      this.handlers[evt] = fn;
    }

    _emit(evt, data) {
      if (this.handlers[evt]) this.handlers[evt](data);
    }

    // Auto-detect whether our zero-dependency Local Wi-Fi / Hotspot server is running
    async detectLocalServer() {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 900);
        const res = await fetch('/api/health', { signal: ctrl.signal });
        clearTimeout(t);
        if (res.ok) {
          const data = await res.json();
          if (data && data.mode === 'local_ws') return true;
        }
      } catch {}
      return false;
    }

    // -------------------- Local Wi-Fi / Hotspot WebSocket --------------------
    async _connectWs() {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${location.host}/ws`;
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(url);
        this.ws = ws;
        this.transport = 'ws';
        const timer = setTimeout(() => { ws.close(); reject(new Error('WebSocket timeout')); }, 4000);

        ws.onopen = () => { clearTimeout(timer); this.connected = true; resolve(); };
        ws.onerror = () => { clearTimeout(timer); reject(new Error('Could not connect to local room server.')); };
        ws.onclose = () => { this.connected = false; this._emit('status', { state: 'closed' }); };
        ws.onmessage = (ev) => {
          let msg;
          try { msg = JSON.parse(ev.data); } catch { return; }
          if (msg.type === 'welcome') { this.myId = msg.id; }
          else if (msg.type === 'room_created') { this.room = msg.room; this.isHost = true; this._emit('room_ready', { room: msg.room, isHost: true, transport: 'ws' }); }
          else if (msg.type === 'room_joined') { this.room = msg.room; this.isHost = false; this._emit('room_ready', { room: msg.room, isHost: false, transport: 'ws' }); }
          else if (msg.type === 'peer_joined') { this._emit('peer_joined', { id: msg.id }); }
          else if (msg.type === 'peer_left') { this._emit('peer_left', { id: msg.id }); }
          else if (msg.type === 'relay') { this._emit('message', { from: msg.from, payload: msg.payload }); }
          else if (msg.type === 'error') { this._emit('error', msg.message); }
        };
      });
    }

    // -------------------- Phone-Only P2P (WebRTC via PeerJS CDN) --------------------
    async _loadPeerJs() {
      if (window.Peer) return;
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
        s.onload = resolve;
        s.onerror = () => reject(new Error('Phone-Only P2P requires internet once to load PeerJS, OR run node server.js on Wi-Fi/Hotspot.'));
        document.head.appendChild(s);
      });
    }

    async hostRoom(preferredCode = null, forceMode = 'auto') {
      const code = (preferredCode || genCode()).toUpperCase();
      const hasLocal = forceMode === 'ws' ? true : (forceMode === 'p2p' ? false : await this.detectLocalServer());

      if (hasLocal) {
        await this._connectWs();
        this.ws.send(JSON.stringify({ type: 'create_room', room: code }));
        return code;
      }

      // Phone-only P2P fallback (zero laptop needed!)
      await this._loadPeerJs();
      this.transport = 'p2p';
      this.isHost = true;
      this.room = code;
      return new Promise((resolve, reject) => {
        const peer = new window.Peer('PW_AR_' + code, { debug: 0 });
        this.peer = peer;
        peer.on('open', id => {
          this.myId = id;
          this.connected = true;
          this._emit('room_ready', { room: code, isHost: true, transport: 'p2p' });
          resolve(code);
        });
        peer.on('connection', conn => {
          this._setupP2pConn(conn);
        });
        peer.on('error', err => {
          this._emit('error', err.message || 'P2P Host Error');
          reject(err);
        });
      });
    }

    async joinRoom(codeRaw, forceMode = 'auto') {
      const code = String(codeRaw || '').toUpperCase().trim();
      if (!code) throw new Error('Enter a 4-letter Room Code!');
      const hasLocal = forceMode === 'ws' ? true : (forceMode === 'p2p' ? false : await this.detectLocalServer());

      if (hasLocal) {
        await this._connectWs();
        this.ws.send(JSON.stringify({ type: 'join_room', room: code }));
        return code;
      }

      await this._loadPeerJs();
      this.transport = 'p2p';
      this.isHost = false;
      this.room = code;
      return new Promise((resolve, reject) => {
        const peer = new window.Peer(undefined, { debug: 0 });
        this.peer = peer;
        peer.on('open', id => {
          this.myId = id;
          const conn = peer.connect('PW_AR_' + code, { reliable: true });
          this._setupP2pConn(conn, () => {
            this.connected = true;
            this._emit('room_ready', { room: code, isHost: false, transport: 'p2p' });
            resolve(code);
          });
        });
        peer.on('error', err => {
          this._emit('error', err.message || 'Could not join room.');
          reject(err);
        });
      });
    }

    _setupP2pConn(conn, onOpenCb) {
      conn.on('open', () => {
        this.conns.set(conn.peer, conn);
        this._emit('peer_joined', { id: conn.peer });
        onOpenCb?.();
      });
      conn.on('data', payload => {
        this._emit('message', { from: conn.peer, payload });
        // If host, relay non-host broadcasts to other connected peers
        if (this.isHost && payload && payload._relayAll) {
          for (const [id, c] of this.conns) {
            if (id !== conn.peer && c.open) c.send(payload);
          }
        }
      });
      conn.on('close', () => {
        this.conns.delete(conn.peer);
        this._emit('peer_left', { id: conn.peer });
      });
    }

    send(payload, toId = null) {
      if (this.transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'relay', to: toId, payload }));
        return;
      }
      if (this.transport === 'p2p') {
        const msg = { ...payload, _sender: this.myId, _relayAll: !toId };
        if (toId && this.conns.has(toId)) {
          const c = this.conns.get(toId);
          if (c.open) c.send(msg);
        } else {
          for (const c of this.conns.values()) {
            if (c.open) c.send(msg);
          }
        }
      }
    }

    leave() {
      this.connected = false;
      this.room = null;
      if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
      for (const c of this.conns.values()) { try { c.close(); } catch {} }
      this.conns.clear();
      if (this.peer) { try { this.peer.destroy(); } catch {} this.peer = null; }
      this.transport = 'none';
    }
  }

  window.PW_NET = {
    NetManager,
    genCode
  };
})();
