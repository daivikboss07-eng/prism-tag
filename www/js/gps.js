/* Pulse Wars AR — Outdoor GPS Tracker, Haversine Math & Medkit Spot System */
(function () {
  const EARTH_R = 6371000; // meters

  function toRad(d) { return d * Math.PI / 180; }

  // Real-world distance in meters between two GPS coordinates
  function haversine(lat1, lng1, lat2, lng2) {
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_R * Math.asin(Math.sqrt(Math.min(1, a)));
  }

  // Bearing in degrees (0 = North, 90 = East, 180 = South, 270 = West)
  function bearingDeg(lat1, lng1, lat2, lng2) {
    const p1 = toRad(lat1), p2 = toRad(lat2);
    const dL = toRad(lng2 - lng1);
    const y = Math.sin(dL) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }

  // Offset a GPS lat/lng by (eastMeters, northMeters)
  function offsetLatLng(lat, lng, eastM, northM) {
    const dLat = northM / EARTH_R;
    const dLng = eastM / (EARTH_R * Math.cos(toRad(lat)));
    return {
      lat: lat + dLat * 180 / Math.PI,
      lng: lng + dLng * 180 / Math.PI
    };
  }

  // Convert target lat/lng into local (east, north) meters relative to anchor
  function toLocalMeters(anchorLat, anchorLng, lat, lng) {
    const north = (lat - anchorLat) * (Math.PI / 180) * EARTH_R;
    const east = (lng - anchorLng) * (Math.PI / 180) * EARTH_R * Math.cos(toRad(anchorLat));
    return { east, north };
  }

  const SPOT_NAMES = ['NORTH GATE', 'EAST TREE', 'SOUTH BENCH', 'WEST CORNER', 'CENTER ZONE', 'NE FLANK', 'SW FLANK', 'HIGH POINT'];

  function autoGenerateSpots(centerLat, centerLng, radiusM = 25) {
    const spots = [];
    // Center Mega Medkit
    spots.push({
      id: 'mega_' + Math.random().toString(36).slice(2, 6),
      name: 'CENTER ZONE',
      lat: centerLat,
      lng: centerLng,
      type: 'mega_medkit',
      heal: 100,
      shield: 35,
      respawn: 45,
      active: true,
      respawnAt: 0
    });

    // 4 Cardinal Field/Trauma Medkits around radius
    const offsets = [
      { n: radiusM, e: 0, type: 'trauma_kit', heal: 55, respawn: 30, name: 'NORTH SPOT' },
      { n: 0, e: radiusM, type: 'medkit', heal: 40, respawn: 22, name: 'EAST SPOT' },
      { n: -radiusM, e: 0, type: 'trauma_kit', heal: 55, respawn: 30, name: 'SOUTH SPOT' },
      { n: 0, e: -radiusM, type: 'medkit', heal: 40, respawn: 22, name: 'WEST SPOT' },
      { n: radiusM * 0.72, e: radiusM * 0.72, type: 'medkit', heal: 35, respawn: 24, name: 'NE CORNER' },
      { n: -radiusM * 0.72, e: -radiusM * 0.72, type: 'medkit', heal: 35, respawn: 24, name: 'SW CORNER' }
    ];
    for (const o of offsets) {
      const pos = offsetLatLng(centerLat, centerLng, o.e, o.n);
      spots.push({
        id: 'med_' + Math.random().toString(36).slice(2, 6),
        name: o.name,
        lat: pos.lat,
        lng: pos.lng,
        type: o.type,
        heal: o.heal,
        shield: 0,
        respawn: o.respawn,
        active: true,
        respawnAt: 0
      });
    }
    return spots;
  }

  class GpsTracker {
    constructor() {
      this.watchId = null;
      this.lat = null;
      this.lng = null;
      this.accuracy = null;
      this.heading = 0; // degrees clockwise from North
      this.simMode = false;
      this.onUpdate = null;
      this.onError = null;
    }

    start() {
      if (this.simMode) return;
      if (!navigator.geolocation) {
        this.enableSimMode();
        this.onError?.('GPS unavailable — Demo GPS Simulator enabled so you can test spots indoors!');
        return;
      }
      this.watchId = navigator.geolocation.watchPosition(
        pos => {
          this.lat = pos.coords.latitude;
          this.lng = pos.coords.longitude;
          this.accuracy = Math.round(pos.coords.accuracy || 0);
          if (pos.coords.heading !== null && !isNaN(pos.coords.heading)) {
            this.heading = pos.coords.heading;
          }
          this.onUpdate?.(this.lat, this.lng, this.accuracy);
        },
        err => {
          // Graceful fallback so users on desktop / indoors can immediately test
          if (this.lat === null) {
            this.enableSimMode();
            this.onError?.(`GPS signal blocked (${err.message}). Indoor Demo GPS enabled — move with arrows/WASD!`);
          }
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
      );
    }

    stop() {
      if (this.watchId !== null) {
        navigator.geolocation.clearWatch(this.watchId);
        this.watchId = null;
      }
    }

    enableSimMode(anchorLat = 28.6139, anchorLng = 77.2090) {
      this.stop();
      this.simMode = true;
      if (this.lat === null) {
        this.lat = anchorLat;
        this.lng = anchorLng;
      }
      this.accuracy = 3;
      this.onUpdate?.(this.lat, this.lng, this.accuracy);
    }

    moveSim(eastM, northM) {
      if (!this.simMode) return;
      const p = offsetLatLng(this.lat, this.lng, eastM, northM);
      this.lat = p.lat;
      this.lng = p.lng;
      this.onUpdate?.(this.lat, this.lng, this.accuracy);
    }

    setHeading(deg) {
      this.heading = (deg % 360 + 360) % 360;
    }
  }

  window.PW_GPS = {
    haversine,
    bearingDeg,
    offsetLatLng,
    toLocalMeters,
    autoGenerateSpots,
    SPOT_NAMES,
    GpsTracker
  };
})();
