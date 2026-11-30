// 3D landmark layer: hand-built districts rendered with three.js as a MapLibre custom layer.
// Data comes from /landmarks/<district>.json (built by tools/build_district.py from OpenStreetMap; heights marked "est" are guesses).
// Coordinates in the data are metres east/north of the district origin; one extra step places them on the Mercator globe.
// While the layer is on, the base map's own 3D buildings are switched off everywhere (they z-fought with ours and look generic).
import * as THREE from "/vendor/three.module.min.js";

const DISTRICT_INFO = {                                       // centre + name of every district: lets us fly to / name a district before its data is loaded
  "victory-monument": { c: [100.53832, 13.76497], n: "อนุสาวรีย์ชัยสมรภูมิ" }, siam: { c: [100.5342, 13.7455], n: "สยาม (แยกปทุมวัน)" },
  asok: { c: [100.5602, 13.737], n: "อโศก (แยกอโศก-สุขุมวิท)" }, silom: { c: [100.5345, 13.7285], n: "สีลม (แยกศาลาแดง)" },
  ladprao: { c: [100.561, 13.8175], n: "ห้าแยกลาดพร้าว" },
  mochit: { c: [100.5535, 13.802], n: "หมอชิต-จตุจักร" },
  ari: { c: [100.545, 13.7795], n: "อารีย์-สนามเป้า" },
  "phrom-phong": { c: [100.5695, 13.7305], n: "พร้อมพงษ์-สุขุมวิท" },
  rama9: { c: [100.5655, 13.7585], n: "พระราม 9-รัชดา" },
  sathorn: { c: [100.5290, 13.7215], n: "สาทร-ช่องนนทรี" },
};
const DISTRICTS = Object.keys(DISTRICT_INFO);                // grows when /landmarks/index.json (auto tiles for the whole of Bangkok) arrives
const DETAIL_R = 1100;                                       // metres: poles, trees, wires and roof clutter of a district are drawn only while its centre is this close to the view
const _cv = new THREE.Vector4();
function outsideView(P, pts) {                                // true when all 8 corners lie beyond the same left/right/top/bottom clip plane (valid for any w sign: each plane is linear in clip space)
  let l = 0, r = 0, b = 0, t = 0;
  for (const p of pts) { _cv.copy(p).applyMatrix4(P); if (_cv.x < -_cv.w) l++; if (_cv.x > _cv.w) r++; if (_cv.y < -_cv.w) b++; if (_cv.y > _cv.w) t++; }
  return l === pts.length || r === pts.length || b === pts.length || t === pts.length;
}
const MAX_LOADED = 9;                                         // districts kept in memory (geometry + shadow map); the ones farthest from the view are released
const DETAIL_Z = 16.4;                                        // small things (awnings, poles, signals, trees, wires, roof clutter) are only drawn at or above this zoom
const distM = (a, b) => Math.hypot((a[0] - b[0]) * 111320 * Math.cos(a[1] * Math.PI / 180), (a[1] - b[1]) * 110574);
const reachM = (z) => Math.min(3500, Math.max(1300, 650 * 2 ** (17 - z)));    // a district is loaded / drawn only while the map centre is within this many metres of it
const MIN_ZOOM = 14.2;                       // GL zoom below which the layer is skipped (nothing to see, saves work)
const DECK_Z = { motorway: 13, motorway_link: 10, trunk: 9, trunk_link: 8, primary: 7.5, primary_link: 6.5, footway: 6.4, "rail:subway": 12, "rail:rail": 12, "rail:light_rail": 12 };
const FLOOR = { glass: 3.6, res: 3.1, mall: 5.2, civic: 3.6, plain: 3.2, shop: 4.6, plaster: 3.3 };

// ---- facade textures: one canvas per style, tile = N windows wide x 1 floor tall ----------------------------------------------------------
// bay = metres per window, n = windows per tile. Textures are mostly light so the vertex colour (building tone) tints the wall but not the glass.
const STYLES = {
  glass: { n: 4, bay: 1.6 }, res: { n: 2, bay: 3.6 }, mall: { n: 2, bay: 6 }, civic: { n: 2, bay: 4 }, plain: { n: 2, bay: 3.2 }, shop: { n: 2, bay: 4 }, plaster: { n: 2, bay: 3.4 },
};
const seeded = (seed) => { let a = seed >>> 0 || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const SHOP_BOARD = ["#b3261e", "#1f5fa8", "#2e7d32", "#d99a00", "#6a3fa0", "#2b2f33", "#c2185b", "#00796b"];
// Facade tiles (256 x 128 px = N bays x 1 floor). Drawn procedurally with a fixed seed per (style, weathered, variant): deterministic, no downloads.
// Real-world details per type: reflective curtain-wall glass with spandrels, balconies with rails and air-conditioner units, concrete panel joints,
// ACP mall cladding with a glazing band, shop signboards and roller shutters, curtains/blinds, soot and rain-streak staining on the weathered variants.
function drawTile(style, weathered = false, variant = 0) {
  const W = 256, H = 128, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"), n = STYLES[style].n, cw = W / n;
  const R = seeded(style.charCodeAt(0) * 131 + style.length * 17 + variant * 7919 + (weathered ? 555 : 0));
  const fill = (col, x, y, w, h, a = 1) => { g.globalAlpha = a; g.fillStyle = col; g.fillRect(x, y, w, h); g.globalAlpha = 1; };
  const grad = (x, y, w, h, c0, c1, a = 1) => { const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, c0); gr.addColorStop(1, c1); g.globalAlpha = a; g.fillStyle = gr; g.fillRect(x, y, w, h); g.globalAlpha = 1; };
  const grain = (k, amp) => { for (let i = 0; i < k; i++) fill(R() < 0.5 ? "#000" : "#fff", R() * W, R() * H, 1 + R() * 2, 1 + R() * 2, amp * (0.4 + R())); };
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  if (style === "glass") {
    fill("#b9c7d3", 0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const x = i * cw, tone = R();
      grad(x + 3, 6, cw - 5, H - 40, tone < 0.5 ? "#b3d0e6" : "#9cc0dc", tone < 0.5 ? "#4a6a88" : "#3f5d7a");                               // sky reflected in the pane
      g.globalAlpha = 0.16; g.fillStyle = "#fff"; g.beginPath(); g.moveTo(x + 6, H - 40); g.lineTo(x + 6 + cw * 0.35, 6); g.lineTo(x + 6 + cw * 0.6, 6); g.lineTo(x + 6 + cw * 0.25, H - 40); g.fill(); g.globalAlpha = 1;       // reflection streak
      if (R() < 0.22) fill("#243242", x + 3, 6, cw - 5, H - 40, 0.38 + R() * 0.2);                                                                // blinds drawn
      fill("#6d7e8d", x + 3, H - 32, cw - 5, 24); fill("#55646f", x + 3, H - 32, cw - 5, 3); fill("#8c9aa6", x + 3, H - 9, cw - 5, 2);          // spandrel panel
      fill("#34414e", x, 0, 3, H);
    }
    fill("#34414e", 0, 3, W, 3); fill("#34414e", 0, H - 7, W, 3);
  } else if (style === "res") {
    fill("#f1eadf", 0, 0, W, H); fill("#d9d1c3", 0, H * 0.5, W, 1, 0.35);
    for (let i = 0; i < n; i++) {
      const x = i * cw, curt = pick(["#efe3c8", "#d9d4ea", "#e8d2d2", "#2c3a49", null]);
      fill("#fbfaf6", x + 18, 8, cw - 36, 62); grad(x + 22, 12, cw - 44, 54, "#7d97ad", "#3e566c");                                                  // window frame + glass
      if (curt) fill(curt, x + 22, 12, (cw - 44) * (0.35 + R() * 0.4), 54, 0.9);                                                                  // curtain
      fill("#fbfaf6", x + cw / 2 - 1, 12, 2, 54);
      fill("#cfc6b6", x, H - 34, cw, 11); fill("#a69d8d", x, H - 24, cw, 2);                                                                      // balcony slab
      g.globalAlpha = 0.55; g.strokeStyle = "#6e665a"; g.lineWidth = 1; for (let k = 4; k < cw; k += 6) { g.beginPath(); g.moveTo(x + k, H - 34); g.lineTo(x + k, H - 56); g.stroke(); } g.globalAlpha = 1; fill("#6e665a", x, H - 57, cw, 2, 0.6);   // railing
      if (R() < 0.4) { fill("#e9e9e6", x + cw - 44, H - 22, 32, 18); for (let k = 0; k < 4; k++) fill("#9aa0a4", x + cw - 42, H - 20 + k * 4, 28, 1); }        // air-conditioner condenser
      if (R() < 0.15) { fill("#3f6f3a", x + 14, H - 52, 12, 18, 0.85); }                                                                          // potted plant
    }
  } else if (style === "mall") {
    const accent = ["#f2efe8", "#cfd3d6", "#d9a679"][variant % 3];
    fill("#e9e4d8", 0, 0, W, H); fill(accent, 0, 0, W, 22); fill("#8b8678", 0, 22, W, 2);
    grad(0, 28, W, 50, "#7ea3c0", "#436682"); for (let k = 0; k < n * 4; k++) fill("#344a5e", k * (cw / 4), 28, 2, 50); fill("#344a5e", 0, 28, W, 3); fill("#344a5e", 0, 75, W, 3);   // glazing band + mullions
    g.globalAlpha = 0.14; g.fillStyle = "#fff"; g.beginPath(); g.moveTo(20, 76); g.lineTo(70, 28); g.lineTo(110, 28); g.lineTo(60, 76); g.fill(); g.globalAlpha = 1;
    for (let k = 0; k < 8; k++) fill("#b8b2a3", k * 32, 80, 1, 40, 0.5); fill("#c9c3b4", 0, 118, W, 10);
  } else if (style === "civic") {
    fill("#f0eadd", 0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const x = i * cw; fill("#e0d8c6", x, 0, 9, H); fill("#d1c9b6", x + cw - 4, 0, 4, H);                                                          // pilasters
      fill("#cfc8b8", x + 22, 12, cw - 44, 6); fill("#d8d2c2", x + 20, 64, cw - 40, 6);                                                           // lintel / sill
      grad(x + 26, 18, cw - 52, 46, "#8aa3b8", "#46607a"); g.fillStyle = "#e9e5da"; for (let k = 1; k < 3; k++) g.fillRect(x + 26 + k * (cw - 52) / 3 - 1, 18, 2, 46); g.fillRect(x + 26, 40, cw - 52, 2);   // muntins
    }
    fill("#d3ccbb", 0, 118, W, 10);
  } else if (style === "shop") {
    fill("#d8d2c4", 0, 0, W, H);
    const board = SHOP_BOARD[(variant * 3 + Math.floor(R() * 3)) % SHOP_BOARD.length];
    fill(board, 0, 0, W, 38); fill("#00000033", 0, 36, W, 3);
    for (let k = 0; k < 14; k++) fill("#fff", 8 + k * 17 + R() * 4, 10 + R() * 4, 5 + R() * 9, 14 + R() * 6, 0.85);                                  // sign lettering (blocky strokes, not real text)
    for (let i = 0; i < n; i++) {
      const x = i * cw;
      if (R() < 0.45) { fill("#9ba1a6", x + 4, 44, cw - 8, 70); for (let k = 0; k < 14; k++) fill("#6d7378", x + 4, 46 + k * 5, cw - 8, 1); }        // rolled-down shutter
      else { grad(x + 4, 44, cw - 8, 70, "#566b7b", "#2d3b46"); fill("#1f2a33", x + cw / 2 - 1, 44, 2, 70); g.globalAlpha = 0.14; g.fillStyle = "#fff"; g.fillRect(x + 12, 50, 20, 60); g.globalAlpha = 1; fill("#2a323a", x + 20, 70, 14, 44, 0.35); }   // glazed front
    }
    fill("#8e887a", 0, 116, W, 12);
  } else if (style === "plaster") {                                                              // old-town shophouse: white lime plaster, tall window with two blue wooden shutters, cornice, wall-foot band (Street View, Soi Settakan / Wat Pho wall)
    fill("#f6f3ea", 0, 0, W, H); grain(60, 0.05); fill("#e6e0d0", 0, 0, W, 5); fill("#dcd5c3", 0, 5, W, 2, 0.8);
    for (let i = 0; i < n; i++) {
      const x = i * cw, open = R() < 0.35, shut = pick(["#2a4aa0", "#2b4f9c", "#33569e", "#27408a"]);
      fill("#d8d1be", x + 26, 20, cw - 52, 62); grad(x + 30, 24, cw - 60, 54, open ? "#59473a" : "#7d97ad", open ? "#2c241d" : "#445b70");   // reveal + glass / dark open window
      const sw = (cw - 60) / 2; fill(shut, x + 30, 24, sw - (open ? 14 : 0), 54, open ? 1 : 0.92); fill(shut, x + 30 + sw + (open ? 14 : 0), 24, sw - (open ? 14 : 0), 54, open ? 1 : 0.92);
      for (let k = 0; k < 6; k++) { fill("#1b2f66", x + 31, 28 + k * 8.5, sw - 2 - (open ? 14 : 0), 1, 0.55); fill("#1b2f66", x + 31 + sw + (open ? 14 : 0), 28 + k * 8.5, sw - 2 - (open ? 14 : 0), 1, 0.55); }   // louvres
      fill("#d2cab6", x + 24, 82, cw - 48, 4); fill("#cfc7b3", x + cw - 6, 0, 6, H, 0.45);                                  // sill + pilaster
    }
    fill("#cfc8b6", 0, 116, W, 12); fill("#b9b2a0", 0, 116, W, 2);
  } else {                                                                                       // plain: shophouse / low block
    fill("#ece5d6", 0, 0, W, H); fill("#d9d2c1", 0, H * 0.5, W, 1, 0.3);
    for (let i = 0; i < n; i++) {
      const x = i * cw, curt = pick(["#e9dcc2", "#cfd8e4", null, null]);
      fill("#c4cacf", x + 28, 18, cw - 56, 54); grad(x + 32, 22, cw - 64, 46, "#7c95aa", "#445b70"); if (curt) fill(curt, x + 32, 22, (cw - 64) * 0.45, 46, 0.85);
      fill("#c4cacf", x + cw / 2 - 1, 22, 2, 46); fill("#bdb5a1", x + 22, 12, cw - 44, 6); fill("#a79f8c", x + 22, 17, cw - 44, 2);                       // sunshade
      if (i % 2) { fill("#e5e5e2", x + cw - 40, 82, 30, 20); for (let k = 0; k < 4; k++) fill("#8f969a", x + cw - 38, 84 + k * 4, 26, 1); }
    }
    fill("#d0c9b8", 0, 118, W, 10);
  }
  grain(520, 0.05);
  if (weathered) {                                                                                // rain streaks under sills, mottling, soot at the top, algae near the foot
    for (let i = 0; i < n * 4; i++) { const x = R() * W; fill("#463a28", x, 40 + R() * 20, 2 + R() * 7, 26 + R() * 60, 0.05 + R() * 0.12); }
    for (let k = 0; k < 40; k++) fill(R() < 0.5 ? "#463a28" : "#ffffff", R() * W, R() * H, 8 + R() * 26, 4 + R() * 14, 0.025 + R() * 0.05);
    grad(0, 0, W, 16, "#2a2a2a", "#00000000", 0.16); if (R() < 0.45) grad(0, H - 30, W, 30, "#00000000", "#43593a", 0.22);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function drawRoofTex(kind) {                                                                     // 128 px, near-white greyscale so the roof colour (vertex colour) tints it
  const S = 128, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), R = seeded(kind === "tile" ? 99 : 7);
  g.fillStyle = "#e4e4e2"; g.fillRect(0, 0, S, S);
  if (kind === "tile") {
    for (let r = 0; r < 16; r++) { const y = r * 8; g.fillStyle = `rgba(0,0,0,${0.1 + (r % 2) * 0.05})`; g.fillRect(0, y, S, 1.5); for (let x = (r % 2) * 8; x < S; x += 16) { g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(x, y, 1, 8); } }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${R() < 0.5 ? "0,0,0" : "255,255,255"},${0.03 + R() * 0.05})`; g.fillRect(R() * S, R() * S, 2 + R() * 4, 2 + R() * 3); }
  } else {
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < 0.55 ? "0,0,0" : "255,255,255"},${0.04 + R() * 0.07})`; g.fillRect(R() * S, R() * S, 1 + R() * 2, 1 + R() * 2); }   // gravel / concrete grain
    g.fillStyle = "rgba(0,0,0,0.14)"; g.fillRect(0, S / 2 - 1, S, 1.5); g.fillRect(S / 2 - 1, 0, 1.5, S);                                          // expansion joints
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(60,50,35,${0.04 + R() * 0.07})`; g.beginPath(); g.ellipse(R() * S, R() * S, 8 + R() * 22, 4 + R() * 12, R() * 3, 0, 7); g.fill(); }   // water stains
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function signTexture(name, tone) {                                                              // name board for a notable building (text from OSM, dark panel, light text)
  const W = 640, H = 120, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  g.fillStyle = tone; g.fillRect(0, 0, W, H); g.strokeStyle = "rgba(255,255,255,0.75)"; g.lineWidth = 4; g.strokeRect(6, 6, W - 12, H - 12);
  let size = 58; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff";
  do { g.font = `700 ${size}px "Sarabun","Noto Sans Thai","Thonburi","Helvetica Neue",system-ui,sans-serif`; size -= 3; } while (g.measureText(name).width > W - 48 && size > 18);
  g.fillText(name, W / 2, H / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---- geometry helpers: flat arrays, one BufferGeometry per material -----------------------------------------------------------------------
class Mesh3 {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }
  tri(a, b, c, col, uvs) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    // Mercator y points south, so y is negated here (positions and normals) and the group matrix keeps a positive determinant.
    // (A negative-determinant matrix makes three.js treat every face as a back face and flip all normals: roofs were lit by the "ground" colour.)
    this.pos.push(a[0], -a[1], a[2], b[0], -b[1], b[2], c[0], -c[1], c[2]); this.nor.push(nx, -ny, nz, nx, -ny, nz, nx, -ny, nz); const cs = Array.isArray(col[0]) ? col : [col, col, col]; this.col.push(...cs[0], ...cs[1], ...cs[2]);
    this.uv.push(...(uvs || [0, 0, 0, 0, 0, 0]));
  }
  up(a, b, c, col, uv) {                    // triangle whose normal is forced to point up (+z): roofs, deck tops, canopies (optional uv = [ua,va,ub,vb,uc,vc])
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (nz < 0) { const t = b; b = c; c = t; if (uv) uv = [uv[0], uv[1], uv[4], uv[5], uv[2], uv[3]]; } this.tri(a, b, c, col, uv);
  }
  quadUp(a, b, c, d, col) { this.up(a, b, c, col); this.up(a, c, d, col); }
  quad(a, b, c, d, col, uvs) { this.tri(a, b, c, col, uvs && [uvs[0], uvs[1], uvs[2], uvs[3], uvs[4], uvs[5]]); this.tri(a, c, d, col, uvs && [uvs[0], uvs[1], uvs[4], uvs[5], uvs[6], uvs[7]]); }
  get empty() { return this.pos.length === 0; }
  geometry(uv = false) {                       // compact attributes: Int8 normals, Uint8 colours, UVs only for textured walls (about 60% less GPU memory than Float32 for all)
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute("normal", new THREE.Int8BufferAttribute(Int8Array.from(this.nor, v => Math.round(v * 127)), 3, true));
    g.setAttribute("color", new THREE.Uint8BufferAttribute(Uint8Array.from(this.col, v => Math.max(0, Math.min(255, Math.round(v * 255)))), 3, true));
    if (uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere(); return g;
  }
}
const rgb = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const ccw = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s > 0; };
const areaOf = (p) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
const cent = (p) => [p.reduce((s, a) => s + a[0], 0) / p.length, p.reduce((s, a) => s + a[1], 0) / p.length];
const inPoly = (x, y, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const rng = (seed) => { let a = (seed >>> 0) || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

// box in a rotated local frame: centre (cx,cy), rotation a, extents u0..u1 (along) v0..v1 (across), z0..z1
function box(m, cx, cy, a, u0, u1, v0, v1, z0, z1, col, topCol) {
  const ca = Math.cos(a), sa = Math.sin(a), P = (u, v, z) => [cx + u * ca - v * sa, cy + u * sa + v * ca, z], tc = topCol || col.map(v => v * 1.08), sc = col.map(v => v * 0.88);
  m.quadUp(P(u0, v0, z1), P(u1, v0, z1), P(u1, v1, z1), P(u0, v1, z1), tc);
  m.quad(P(u0, v0, z0), P(u1, v0, z0), P(u1, v0, z1), P(u0, v0, z1), col); m.quad(P(u1, v0, z0), P(u1, v1, z0), P(u1, v1, z1), P(u1, v0, z1), sc);
  m.quad(P(u1, v1, z0), P(u0, v1, z0), P(u0, v1, z1), P(u1, v1, z1), col); m.quad(P(u0, v1, z0), P(u0, v0, z0), P(u0, v0, z1), P(u0, v1, z1), sc);
}

// ---- buildings -----------------------------------------------------------------------------------------------------------------------------
function styleOf(b) {
  switch (b.k) {
    case "office": return b.h >= 22 ? "glass" : "plain";
    case "hotel": return b.h >= 28 ? "glass" : "res";
    case "mall": return "mall";
    case "civic": return "civic";
    case "res": return "res";
    default: return "plain";
  }
}
function wallRing(W, style, p, z0, z1, col, skip) {            // skip: Set of edge indices that touch a neighbouring building (internal wall -> never drawn: no coplanar z-fighting)
  if (z1 - z0 < 0.05) return;
  const st = STYLES[style], tileW = st.n * st.bay, tileV = FLOOR[style] || 3.4;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], c = p[(i + 1) % p.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]); if (len < 0.3 || (skip && skip.has(i))) continue;
    const shade = 0.86 + 0.14 * Math.abs((c[1] - a[1]) / len), cc = col.map(v => v * shade), u = len / tileW, v1 = (z1 - z0) / tileV;   // sides facing other ways get slightly different brightness
    const lo = cc.map(v => v * 0.74), A = [a[0], a[1], z0], B = [c[0], c[1], z0], C = [c[0], c[1], z1], D = [a[0], a[1], z1];     // darker at the foot: cheap ambient occlusion
    W.tri(A, B, C, [lo, lo, cc], [0, 0, u, 0, u, v1]); W.tri(A, C, D, [lo, cc, cc], [0, 0, u, v1, 0, v1]);
  }
}
function parapet(X, p, z, col, skip) {            // low lip round a flat roof
  const hgt = 0.9, t = 0.45;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 1.2 || (skip && skip.has(i))) continue;
    const dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len, nx = -dy * t, ny = dx * t;                  // inward normal for a CCW ring
    X.quad([a[0], a[1], z], [b[0], b[1], z], [b[0], b[1], z + hgt], [a[0], a[1], z + hgt], col);
    X.quadUp([a[0] + nx, a[1] + ny, z + hgt], [b[0] + nx, b[1] + ny, z + hgt], [b[0], b[1], z + hgt], [a[0], a[1], z + hgt], col.map(v => v * 1.1));
  }
}
function rooftop(X, p, z, id, kind) {       // stair/lift cores, plant boxes, water tanks
  const R = rng(id), a = areaOf(p); if (a < 260) return;
  const n = a > 3000 ? 4 : a > 900 ? 3 : 2, c0 = cent(p), conc = rgb("#b9b4a8"), tank = rgb("#c9ced2");
  let placed = 0, tries = 0;
  while (placed < n && tries++ < 20) {
    const ext = Math.sqrt(a) * 0.32, x = c0[0] + (R() - 0.5) * ext * 2, y = c0[1] + (R() - 0.5) * ext * 2, w = 2.5 + R() * 4, d = 2.5 + R() * 4;
    if (![[w, d], [w, -d], [-w, d], [-w, -d]].every(o => inPoly(x + o[0], y + o[1], p))) continue;
    if (R() < 0.3 && kind !== "mall") {
      const cz = z + 3.2, r = Math.min(w, d) * 0.55;
      for (let i = 0; i < 12; i++) { const a0 = i / 12 * Math.PI * 2, a1 = (i + 1) / 12 * Math.PI * 2; X.quad([x + Math.cos(a0) * r, y + Math.sin(a0) * r, z + 1], [x + Math.cos(a1) * r, y + Math.sin(a1) * r, z + 1], [x + Math.cos(a1) * r, y + Math.sin(a1) * r, cz], [x + Math.cos(a0) * r, y + Math.sin(a0) * r, cz], tank); X.up([x, y, cz + 0.4], [x + Math.cos(a0) * r, y + Math.sin(a0) * r, cz], [x + Math.cos(a1) * r, y + Math.sin(a1) * r, cz], tank.map(v => v * 1.05)); }
    } else box(X, x, y, 0, -w / 2, w / 2, -d / 2, d / 2, z, z + 2.4 + R() * 1.8, conc);
    placed++;
  }
}
function hipRoof(R, p, z, h, col) {          // pyramid roof for small houses (apex at the centroid)
  const c0 = cent(p), apex = [c0[0], c0[1], z + h];
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; R.up([a[0], a[1], z], [b[0], b[1], z], apex, col.map(v => v * (0.85 + 0.15 * Math.sin(i * 1.7))), [a[0] / 3, a[1] / 3, b[0] / 3, b[1] / 3, apex[0] / 3, apex[1] / 3]); }
}
function roofCap(R, contour, hv, z, col) {
  const all = contour.concat(...hv); let tris = THREE.ShapeUtils.triangulateShape(contour, hv);
  const ar = (a, b, c) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2, want = Math.abs(THREE.ShapeUtils.area(contour)) - hv.reduce((q, h) => q + Math.abs(THREE.ShapeUtils.area(h)), 0);
  const got = tris.reduce((q, t) => q + ar(all[t[0]], all[t[1]], all[t[2]]), 0);
  if (!tris.length || Math.abs(got - want) > 0.08 * Math.max(want, 1)) {                       // degenerate / self-touching outline: the earcut result left spikes and gaps -> simple fan instead
    const c0 = contour.reduce((q, v) => q.add(v), new THREE.Vector2()).multiplyScalar(1 / contour.length); tris = [];
    const n = contour.length; for (let i = 0; i < n; i++) R.up([c0.x, c0.y, z], [contour[i].x, contour[i].y, z], [contour[(i + 1) % n].x, contour[(i + 1) % n].y, z], col, [c0.x / 8, c0.y / 8, contour[i].x / 8, contour[i].y / 8, contour[(i + 1) % n].x / 8, contour[(i + 1) % n].y / 8]);
    return;
  }
  for (const t of tris) R.up([all[t[0]].x, all[t[0]].y, z], [all[t[1]].x, all[t[1]].y, z], [all[t[2]].x, all[t[2]].y, z], col, [all[t[0]].x / 8, all[t[0]].y / 8, all[t[1]].x / 8, all[t[1]].y / 8, all[t[2]].x / 8, all[t[2]].y / 8]);
}
// Buildings made of several touching pieces (L / U shapes, tower on a podium, part inside a tower) have wall faces lying on the same plane (opposite or same facing).
// Coplanar faces z-fight (patches of the wrong texture show through), so a wall edge that lies (within 0.5 m) on an edge of a taller / higher-id piece and is
// >= 85 % covered by it is dropped from the LOWER piece; the other piece's wall stays and is seen from both sides.
function sharedEdges(list) {
  const top = (b) => b.part ? b.h : (b.b || 0) + b.h, ring = (b) => ccw(b.p) ? b.p : b.p.slice().reverse(), out = new Map(), CELL = 60, grid = new Map(), rings = new Map();
  const cells = (bx) => { const r = []; for (let x = Math.floor(bx[0] / CELL); x <= Math.floor(bx[2] / CELL); x++) for (let y = Math.floor(bx[1] / CELL); y <= Math.floor(bx[3] / CELL); y++) r.push(x + "," + y); return r; };
  const items = [];
  for (const b of list) {
    if (b.cov || b.p.length < 3) continue; const p = ring(b); rings.set(b.id, p);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of p) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
    const it = { b, p, bx: [x0, y0, x1, y1] }; items.push(it); for (const c of cells(it.bx)) { let l = grid.get(c); if (!l) grid.set(c, l = []); l.push(it); }
  }
  const covered = (A, B, o) => {                                                      // length of edge A->B lying on the line of segment o (within 0.5 m)
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 0.5) return 0;
    const dx = (B[0] - A[0]) / L, dy = (B[1] - A[1]) / L, off = (q) => Math.abs((q[0] - A[0]) * dy - (q[1] - A[1]) * dx), t = (q) => (q[0] - A[0]) * dx + (q[1] - A[1]) * dy;
    for (let j = 0; j < o.length; j++) {
      const C = o[j], E = o[(j + 1) % o.length]; if (off(C) > 0.5 || off(E) > 0.5) continue;
      const lo = Math.max(0, Math.min(t(C), t(E))), hi = Math.min(L, Math.max(t(C), t(E))); if (hi - lo >= 0.85 * L) return L;
    }
    return 0;
  };
  for (const it of items) {
    const seen = new Set(); let hidden = null;
    for (const c of cells(it.bx)) for (const ot of grid.get(c) || []) {
      if (ot === it || seen.has(ot)) continue; seen.add(ot);
      const a = it.bx, b = ot.bx; if (a[2] < b[0] - 0.5 || b[2] < a[0] - 0.5 || a[3] < b[1] - 0.5 || b[3] < a[1] - 0.5) continue;
      const ta = top(it.b), tb = top(ot.b); if (!(ta < tb || (ta === tb && it.b.id < ot.b.id))) continue;     // only the lower piece loses wall
      if ((ot.b.b || 0) > (it.b.b || 0) + 0.05) continue;                                                       // ...and only where the other piece's wall really covers its height range (a tower standing ON a podium does not)
      for (let i = 0; i < it.p.length; i++) if (covered(it.p[i], it.p[(i + 1) % it.p.length], ot.p)) (hidden || (hidden = new Set())).add(i);
    }
    if (hidden) out.set(it.b.id, hidden);
  }
  return out;
}

// ---- Thai temple buildings (types come from the names, see build_district.temple_info): chedi / prang with a spire, ubosot & viharn with stacked glazed roofs and golden gable finials, mondop with a stepped spired roof, open sala.
function gable(m, cx, cy, a, L, W, z0, rh, col, edge, ridge) {                                    // gable roof along the long axis a: two slopes, two gable ends, an eave band, golden ridge
  const c = Math.cos(a), sn = Math.sin(a), P = (u, v, z) => [cx + u * c - v * sn, cy + u * sn + v * c, z], hl = L / 2, hw = W / 2;
  m.quad(P(-hl, -hw, z0), P(hl, -hw, z0), P(hl, 0, z0 + rh), P(-hl, 0, z0 + rh), col.map(v => v * 0.92)); m.quad(P(hl, hw, z0), P(-hl, hw, z0), P(-hl, 0, z0 + rh), P(hl, 0, z0 + rh), col);
  m.tri(P(hl, -hw, z0), P(hl, hw, z0), P(hl, 0, z0 + rh), ridge); m.tri(P(-hl, hw, z0), P(-hl, -hw, z0), P(-hl, 0, z0 + rh), ridge);
  box(m, cx, cy, a, -hl - 0.3, hl + 0.3, -hw - 0.15, -hw + 0.55, z0 - 0.2, z0 + 0.25, edge); box(m, cx, cy, a, -hl - 0.3, hl + 0.3, hw - 0.55, hw + 0.15, z0 - 0.2, z0 + 0.25, edge);
  box(m, cx, cy, a, -hl - 0.2, hl + 0.2, -hw - 0.1, -hw + 0.1, z0 - 0.75, z0 - 0.2, rgb("#7a1f1f")); box(m, cx, cy, a, -hl - 0.2, hl + 0.2, hw - 0.1, hw + 0.1, z0 - 0.75, z0 - 0.2, rgb("#7a1f1f"));   // dark red fascia under the eaves
  box(m, cx, cy, a, -hl - 0.4, hl + 0.4, -0.35, 0.35, z0 + rh - 0.1, z0 + rh + 0.5, ridge);                                // ridge board
  for (const u of [-hl - 0.4, hl + 0.4]) ringN(m, cx + u * c, cy + u * sn, z0 + rh + 0.4, z0 + rh + 1.6, 0.5, 0.05, 4, ridge, a);    // chofa finials
}
function addTemple(S, b) {
  const X = S.extra, a = b.ang || 0, L = b.L, W = b.W, cx = b.cx, cy = b.cy, R = rng(b.id), white = rgb("#f2eee2"), gold = rgb("#d4a017"), tile = [rgb("#d6812b"), rgb("#d6812b"), rgb("#cf6f23"), rgb("#2f7d4f")][Math.floor(R() * 4)], edge = tile[1] > tile[0] ? rgb("#e7c04a") : rgb("#3d7a52");        // orange glazed tiles with green trim (or green tiles with gold)
  const st = Math.max(0.2, Math.min(L, W)), z0 = b.b || 0;
  if (b.tp === "chakri" || b.tp === "prasat") {                                                   // Grand Palace halls (proportions from public photos): chakri = white Italianate block under three Thai spired roofs; prasat = square hall under stepped roofs and a tall gilded spire
    const at = (u, v) => [cx + u * Math.cos(a) - v * Math.sin(a), cy + u * Math.sin(a) + v * Math.cos(a)], l = Math.min(L, 90), w = Math.min(W, 34), tileC = rgb("#c4572f"), tileD = rgb("#b4492f"), wh = rgb("#efeadb"), spire = (x, y, base, rad, tiers, step, top) => {
      let z = base, r = rad; for (let i = 0; i < tiers; i++) { const r1 = r * 0.74; ringN(X, x, y, z, z + step, r * 1.414, r1 * 1.414, 4, i % 2 ? tileD : tileC, a + 0.7854, rgb("#e0b83a")); z += step; r = r1; }
      ringN(X, x, y, z, z + top, r * 1.414, 0.4, 4, gold, a + 0.7854); ringN(X, x, y, z + top, z + top * 1.5, 0.3, 0.04, 6, gold);
    };
    if (b.tp === "chakri") {
      box(X, cx, cy, a, -l / 2 - 1, l / 2 + 1, -w / 2 - 1, w / 2 + 1, z0, z0 + 1.2, rgb("#cfc8b6"));                                              // plinth
      box(X, cx, cy, a, -l / 2, l / 2, -w / 2, w / 2, z0 + 1.2, z0 + 15, wh); box(X, cx, cy, a, -l / 2 - 0.4, l / 2 + 0.4, -w / 2 - 0.4, w / 2 + 0.4, z0 + 14, z0 + 15.2, rgb("#fbf7ea"));   // main block + cornice
      for (let i = 0; i <= 14; i++) { const u = -l / 2 + 2 + i * (l - 4) / 14; for (const sv of [-1, 1]) box(X, cx, cy, a, u - 0.5, u + 0.5, sv * (w / 2 + 0.05) - 0.3, sv * (w / 2 + 0.05) + 0.3, z0 + 1.2, z0 + 14, rgb("#e2dccb")); }   // pilasters
      for (const [u, sc] of [[0, 1], [-l * 0.3, 0.72], [l * 0.3, 0.72]]) { const [x, y] = at(u, 0); box(X, x, y, a, -w * 0.3 * sc, w * 0.3 * sc, -w * 0.3 * sc, w * 0.3 * sc, z0 + 15, z0 + 18, wh); spire(x, y, z0 + 18, w * 0.34 * sc, 7, 1.7 * sc, 6 + 6 * sc); }
    } else {
      const w2 = Math.max(8, Math.min(Math.max(l, w), 26));
      box(X, cx, cy, a, -w2 / 2 - 1, w2 / 2 + 1, -w2 / 2 - 1, w2 / 2 + 1, z0, z0 + 1.2, rgb("#cfc8b6")); box(X, cx, cy, a, -w2 / 2, w2 / 2, -w2 / 2, w2 / 2, z0 + 1.2, z0 + 8, rgb("#f3eddc"));
      for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const [x, y] = at(du * w2 * 0.5, dv * w2 * 0.5); gable(X, x, y, a + (du ? Math.PI / 2 : 0), w2 * 0.5, w2 * 0.46, z0 + 8, 2.6, tileC, rgb("#e0b83a"), gold); }   // four gabled arms
      spire(cx, cy, z0 + 8, w2 * 0.3, 4, 2.6, 8 + w2 * 0.35);
    }
    return;
  }
  if (b.tp === "chedi" || b.tp === "prang") {                                                     // bell stupa / corncob tower on square terraces
    const w = Math.max(b.tp === "prang" ? 5 : 9, Math.min(Math.max(L, W), 22)), h = b.th || Math.min(Math.max(b.h || 0, Math.min(70, 9 + w * (b.tp === "prang" ? 2.9 : 2.3))), 6 + w * (b.tp === "prang" ? 3.2 : 2.1)), body = b.gold || /ทอง|gold/i.test(b.n || "") ? gold : white, k = h / 20;
    box(X, cx, cy, a, -w / 2, w / 2, -w / 2, w / 2, z0, z0 + 1.3 * k, rgb("#e7e1d2")); box(X, cx, cy, a, -w * 0.4, w * 0.4, -w * 0.4, w * 0.4, z0 + 1.3 * k, z0 + 2.6 * k, rgb("#efe9da"));
    if (b.tp === "prang") { let z = z0 + 2.6 * k, r = w * 0.36; const step = (h * 0.68) / 5; for (let i = 0; i < 5; i++) { const r1 = r * (i < 3 ? 0.84 : 0.62); ringN(X, cx, cy, z, z + step, r * 1.414, r1 * 1.414, 4, i % 2 ? rgb("#a69680") : body, a + 0.7854, body); z += step; r = r1; } ringN(X, cx, cy, z, z0 + h, r * 1.414, 0.2, 6, gold, a); }
    else { const bt = z0 + 2.6 * k; ringN(X, cx, cy, bt, bt + h * 0.14, w * 0.5, w * 0.5, 14, body, a, body); ringN(X, cx, cy, bt + h * 0.14, bt + h * 0.38, w * 0.5, w * 0.3, 14, body, a, body); ringN(X, cx, cy, bt + h * 0.38, bt + h * 0.46, w * 0.34, w * 0.14, 14, body, a); ringN(X, cx, cy, bt + h * 0.46, bt + h * 0.5, w * 0.17, w * 0.17, 10, gold, a); ringN(X, cx, cy, bt + h * 0.5, z0 + h, w * 0.13, 0.12, 10, body === gold ? gold : rgb("#eadfb8"), a); }
  } else if (b.tp === "mondop") {                                                                 // square hall under a stepped, spired roof
    const w = Math.max(5, Math.min(Math.max(L, W), 18)), wall = 6.5, tiers = 3;
    box(X, cx, cy, a, -w / 2, w / 2, -w / 2, w / 2, z0, z0 + 1.2, rgb("#e7e1d2")); box(X, cx, cy, a, -w * 0.44, w * 0.44, -w * 0.44, w * 0.44, z0 + 1.2, z0 + wall, white);
    let z = z0 + wall, r = w * 0.56; for (let i = 0; i < tiers; i++) { const r1 = r * 0.72; ringN(X, cx, cy, z, z + 1.9, r * 1.414, r1 * 1.414, 4, rgb(i % 2 ? "#b4492f" : "#c4572f"), a + 0.7854, rgb("#e0b83a")); z += 1.9; r = r1; }
    ringN(X, cx, cy, z, z + 2.6, r * 1.414, 0.5, 4, gold, a + 0.7854); ringN(X, cx, cy, z + 2.6, z + 6 + w * 0.3, 0.6, 0.05, 6, gold, a);
  } else if (b.tp === "sala") {                                                                   // open pavilion: posts and one roof
    const l = Math.min(L, 30), w = Math.min(W, 14), z = z0 + 3.4;
    for (const u of [-1, 1]) for (const v of [-1, 1]) box(X, cx, cy, a, u * l * 0.45 - 0.25, u * l * 0.45 + 0.25, v * w * 0.4 - 0.25, v * w * 0.4 + 0.25, z0, z, rgb("#d8d2c2"));
    gable(X, cx, cy, a, l + 1.5, w + 1.5, z, Math.min(3.2, w * 0.4), tile, edge, gold);
  } else {                                                                                        // ubosot / viharn (Street View of Wat Suthat: tapering white pillars all round, three stepped orange roofs with green trim, red fascia)
    const l = Math.min(L, 45), w = Math.min(W, 26), wall = 6.4, pil = rgb("#f4f1e8");
    box(X, cx, cy, a, -l / 2 - 1, l / 2 + 1, -w / 2 - 1, w / 2 + 1, z0, z0 + 0.6, rgb("#c9c2b0")); box(X, cx, cy, a, -l / 2 + 1.5, l / 2 - 1.5, -w / 2 + 1.5, w / 2 - 1.5, z0 + 0.6, z0 + wall, rgb("#8a7662"));   // plinth + recessed inner wall (in shadow)
    const nu = Math.max(2, Math.round(l / 3.2)), nv = Math.max(2, Math.round(w / 3.2));
    const post = (u, v) => ringN(X, cx + u * Math.cos(a) - v * Math.sin(a), cy + u * Math.sin(a) + v * Math.cos(a), z0 + 0.6, z0 + wall, 0.62, 0.46, 4, pil, a + 0.7854);
    for (let i = 0; i <= nu; i++) { const u = -l / 2 + 0.5 + i * (l - 1) / nu; post(u, -w / 2 + 0.5); post(u, w / 2 - 0.5); }
    for (let j = 1; j < nv; j++) { const v = -w / 2 + 0.5 + j * (w - 1) / nv; post(-l / 2 + 0.5, v); post(l / 2 - 0.5, v); }
    const rh = Math.max(1.8, w * 0.11);
    gable(X, cx, cy, a, l + 3.4, w + 3.4, z0 + wall, rh, tile, edge, gold);
    gable(X, cx, cy, a, l * 0.9, w * 0.76, z0 + wall + rh * 0.9, rh * 1.05, tile, edge, gold);
    gable(X, cx, cy, a, l * 0.78, w * 0.5, z0 + wall + rh * 1.85, rh * 1.25, tile, edge, gold);
  }
}

// ---- venues (concert halls / exhibition halls, tools/venue_forms.json -> b.vt): proportions from public Street View of the real buildings, modelled procedurally -----------------
// vt = { form: "vault"|"dome", eave: wall height to the roof springing (m), crown: height of the roof crest above the springing (m), glass: entrance side (+1 / -1 across the long axis, 0 none) }
function obbOf(p, force) {                                                                               // oriented box along the longest edge: { cx, cy, a, L, W, fill }
  let best = 0, ang = 0; for (let i = 0; i < p.length; i++) { const w = p[(i + 1) % p.length], l = Math.hypot(w[0] - p[i][0], w[1] - p[i][1]); if (l > best) { best = l; ang = Math.atan2(w[1] - p[i][1], w[0] - p[i][0]); } }
  if (force !== undefined) ang = force;
  const c0 = Math.cos(ang), s0 = Math.sin(ang); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const q of p) { const u = q[0] * c0 + q[1] * s0, v = -q[0] * s0 + q[1] * c0; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, L = u1 - u0, W = v1 - v0;
  if (W > L && force === undefined) return obbOf(p, ang + Math.PI / 2);                            // the longest edge is not the long axis of the box: turn it
  return { cx: um * c0 - vm * s0, cy: um * s0 + vm * c0, a: ang, L, W, fill: areaOf(p) / (L * W) };
}
function addVenue(S, b) {
  let p = b.p; if (!ccw(p)) p = p.slice().reverse();
  const vt = b.vt, o = obbOf(p), R = rng(b.id), z0 = b.b || 0, eave = vt.eave || 9, crown = vt.crown || 8, X = S.extra, a = o.a, c = Math.cos(a), sn = Math.sin(a);
  const P = (u, v, z) => [o.cx + u * c - v * sn, o.cy + u * sn + v * c, z];
  const wall = rgb(vt.wall || "#d9d9d6"), roofC = rgb(vt.roof || "#b9bec2"), rib = rgb("#8c9296"), glass = rgb("#6f8fa6");
  if (o.fill < (vt.form === "dome" ? 0.55 : 0.7)) return false;                                                                // not a clean rectangle: keep the plain building
  const style = "plaster", wkey = style + "#0";
  wallRing(S.wm(wkey), style, p, z0, z0 + eave, wall);
  const hl = o.L / 2, hw = o.W / 2, N = vt.form === "dome" ? 14 : 12;
  if (vt.form === "hall") {                                                                       // boxy auditorium: flat roof with a deep fascia and parapet, plain fly-tower in the middle
    S.roofs.quadUp(P(-hl, -hw, z0 + eave), P(hl, -hw, z0 + eave), P(hl, hw, z0 + eave), P(-hl, hw, z0 + eave), roofC);
    box(X, o.cx, o.cy, a, -hl - 0.3, hl + 0.3, -hw - 0.3, -hw + 0.4, z0 + eave - 1.4, z0 + eave + 0.9, rgb("#e9e6dc")); box(X, o.cx, o.cy, a, -hl - 0.3, hl + 0.3, hw - 0.4, hw + 0.3, z0 + eave - 1.4, z0 + eave + 0.9, rgb("#e9e6dc"));
    box(X, o.cx, o.cy, a, -hl - 0.3, -hl + 0.4, -hw, hw, z0 + eave - 1.4, z0 + eave + 0.9, rgb("#e9e6dc")); box(X, o.cx, o.cy, a, hl - 0.4, hl + 0.3, -hw, hw, z0 + eave - 1.4, z0 + eave + 0.9, rgb("#e9e6dc"));
    box(X, o.cx, o.cy, a, -hl * 0.35, hl * 0.35, -hw * 0.45, hw * 0.45, z0 + eave, z0 + eave + (vt.crown || 8), wall);            // fly tower over the stage
  } else if (vt.form === "vault") {                                                                      // barrel roof across the short axis, ribs every ~12 m, rounded gable ends
    const prof = (v) => Math.sqrt(Math.max(0, 1 - (v / hw) * (v / hw))) * crown;
    for (let i = 0; i < N; i++) {
      const v0 = -hw + o.W * i / N, v1 = -hw + o.W * (i + 1) / N, h0 = z0 + eave + prof(v0), h1 = z0 + eave + prof(v1), sh = 0.9 + 0.1 * Math.cos((i / N) * Math.PI);
      S.roofs.quadUp(P(-hl, v0, h0), P(hl, v0, h0), P(hl, v1, h1), P(-hl, v1, h1), roofC.map(x => x * sh));
      X.tri(P(-hl, v0, z0 + eave), P(-hl, v1, z0 + eave), P(-hl, v1, h1), wall); X.tri(P(-hl, v0, z0 + eave), P(-hl, v1, h1), P(-hl, v0, h0), wall);          // gable end fills
      X.tri(P(hl, v1, z0 + eave), P(hl, v0, z0 + eave), P(hl, v0, h0), wall); X.tri(P(hl, v1, z0 + eave), P(hl, v0, h0), P(hl, v1, h1), wall);
    }
    for (let u = -hl + 6; u < hl - 3; u += Math.max(10, o.L / 26)) for (let i = 0; i < N; i++) { const v0 = -hw + o.W * i / N, v1 = -hw + o.W * (i + 1) / N; strut(X, P(u, v0, z0 + eave + prof(v0) + 0.15), P(u, v1, z0 + eave + prof(v1) + 0.15), 0.28, 0.28, rib); }   // ribs follow the arch
  } else {                                                                                        // shallow dome on a drum: arena / dome hall
    const rx = hl, ry = hw, rings = 5;
    for (let j = 0; j < rings; j++) {
      const t0 = j / rings, t1 = (j + 1) / rings, k0 = Math.cos(t0 * Math.PI / 2), k1 = Math.cos(t1 * Math.PI / 2), h0 = z0 + eave + Math.sin(t0 * Math.PI / 2) * crown, h1 = z0 + eave + Math.sin(t1 * Math.PI / 2) * crown;
      for (let i = 0; i < N; i++) { const A0 = i / N * 6.2832, A1 = (i + 1) / N * 6.2832, q = (k, A, z) => P(Math.cos(A) * rx * k, Math.sin(A) * ry * k, z); S.roofs.quadUp(q(k0, A0, h0), q(k0, A1, h0), q(k1, A1, h1), q(k1, A0, h1), roofC.map(x => x * (0.9 + 0.1 * Math.cos(A0 - 0.8)))); }
    }
  }
  if (vt.glass) {                                                                                 // glazed entrance bay with a projecting canopy along the chosen long side
    const g = vt.glass, len = Math.min(o.L * 0.6, 90), v = g * (hw + 0.25);
    X.quad(P(-len / 2, v, z0 + 0.2), P(len / 2, v, z0 + 0.2), P(len / 2, v, z0 + 6), P(-len / 2, v, z0 + 6), glass);
    box(X, o.cx, o.cy, a, -len / 2 - 2, len / 2 + 2, g > 0 ? hw - 0.2 : -hw - 8, g > 0 ? hw + 8 : -hw + 0.2, z0 + 6, z0 + 6.8, rgb("#e4e4e0"));
    for (let u = -len / 2; u <= len / 2; u += len / 8) box(X, o.cx, o.cy, a, u - 0.3, u + 0.3, g > 0 ? hw + 7 : -hw - 8, g > 0 ? hw + 7.6 : -hw - 7.4, z0, z0 + 6, rgb("#c8c8c4"));
  }
  if (S.notable && S.notable.has(b.id)) addSign(S, b, p, z0 + eave);
  return true;
}

// ---- high-detail tier (b.hd, set by tools/apply_sites.py for buildings inside a famous place, tools/sites.json): extra architecture on top of the normal temple / building model ------------------------
function hdTemple(S, b) {
  const X = S.extra, a = b.ang || 0, L = b.L, W = b.W, cx = b.cx, cy = b.cy, z0 = b.b || 0, gold = rgb("#d4a017"), white = rgb("#f2eee2"), red = rgb("#8a2a22"), R = rng(b.id);
  const at = (u, v) => [cx + u * Math.cos(a) - v * Math.sin(a), cy + u * Math.sin(a) + v * Math.cos(a)];
  if (b.tp === "chedi") {                                                                           // four small chedis at the corners of the terrace + a gilded umbrella finial
    const w = Math.max(9, Math.min(Math.max(L, W), 22)), g = b.gold ? gold : white;
    for (const su of [-1, 1]) for (const sv of [-1, 1]) { const [x, y] = at(su * w * 0.46, sv * w * 0.46), r = w * 0.07; ringN(X, x, y, z0 + 2.6, z0 + 2.6 + w * 0.42, r * 1.8, r * 0.5, 8, g, 0, g); ringN(X, x, y, z0 + 2.6 + w * 0.42, z0 + 2.6 + w * 0.62, r * 0.5, 0.05, 6, gold); }
    box(X, cx, cy, a, -w * 0.5 - 0.5, w * 0.5 + 0.5, -w * 0.5 - 0.5, -w * 0.5 + 0.1, z0 + 2.6, z0 + 3.4, gold); box(X, cx, cy, a, -w * 0.5 - 0.5, w * 0.5 + 0.5, w * 0.5 - 0.1, w * 0.5 + 0.5, z0 + 2.6, z0 + 3.4, gold);   // gilded railing
  } else if (b.tp === "prang") {                                                                    // four subsidiary prangs (Wat Arun style) + porcelain-bright terrace edge
    const w = Math.max(5, Math.min(Math.max(L, W), 22));
    for (const su of [-1, 1]) for (const sv of [-1, 1]) { const [x, y] = at(su * w * 0.62, sv * w * 0.62); ringN(X, x, y, z0, z0 + w * 0.9, w * 0.2, w * 0.05, 4, rgb("#cfc7b4"), a + 0.7854, rgb("#e2dccb")); }
  } else if (b.tp === "ubosot") {                                                                   // gilded barge-board fascia on the long sides, sema stones at the corners, front steps
    const l = Math.min(L, 45), w = Math.min(W, 26);
    for (const su of [-1, 1]) for (const sv of [-1, 1]) { const [x, y] = at(su * (l / 2 + 3.2), sv * (w / 2 + 3.2)); ringN(X, x, y, z0, z0 + 2.2, 0.55, 0.12, 4, rgb("#d9d2bf"), a + 0.7854, rgb("#d9d2bf")); }
    box(X, cx, cy, a, l / 2 + 1, l / 2 + 3.2, -w * 0.18, w * 0.18, z0, z0 + 0.5, rgb("#d5ceba")); box(X, cx, cy, a, l / 2 + 2, l / 2 + 4.4, -w * 0.18, w * 0.18, z0, z0 + 0.25, rgb("#d5ceba"));
    box(X, cx, cy, a, -l / 2 - 1.1, l / 2 + 1.1, -w / 2 - 1.2, -w / 2 - 0.9, z0 + 0.6, z0 + 1.1, gold); box(X, cx, cy, a, -l / 2 - 1.1, l / 2 + 1.1, w / 2 + 0.9, w / 2 + 1.2, z0 + 0.6, z0 + 1.1, gold);
  } else if (b.tp === "mondop") {                                                                   // gilded pinnacle + a skirt of small prangs around the base
    const w = Math.max(5, Math.min(Math.max(L, W), 18));
    for (let i = 0; i < 4; i++) { const [x, y] = at((i < 2 ? -1 : 1) * w * 0.58, (i % 2 ? -1 : 1) * w * 0.58); ringN(X, x, y, z0 + 1.2, z0 + 3.8, w * 0.1, 0.1, 4, gold, a + 0.7854); }
  }
}
function hdBuilding(S, b, p, z0, z1) {                                                               // any other building inside a famous place: plinth, cornice, corner pilasters, parapet in contrasting stone
  const X = S.detail, a = areaOf(p); if (a < 40) return;
  const cornice = rgb("#e6dfcf"), base = rgb("#b9b0a0");
  for (let i = 0; i < p.length; i++) {
    const A = p[i], B = p[(i + 1) % p.length], len = Math.hypot(B[0] - A[0], B[1] - A[1]); if (len < 2.5) continue;
    const dx = (B[0] - A[0]) / len, dy = (B[1] - A[1]) / len, nx = dy * 0.35, ny = -dx * 0.35, up = (A, B, z, h, col) => X.quad([A[0] + nx, A[1] + ny, z], [B[0] + nx, B[1] + ny, z], [B[0] + nx, B[1] + ny, z + h], [A[0] + nx, A[1] + ny, z + h], col);
    up(A, B, z0, 0.9, base); up(A, B, z1 - 0.9, 0.9, cornice);                                      // plinth + cornice band (outward by 0.35 m so it never z-fights the wall)
    if (z1 - z0 > 6) for (let t = 0; t <= 1; t += 1) { const px = t ? B[0] : A[0], py = t ? B[1] : A[1]; box(X, px, py, 0, -0.35, 0.35, -0.35, 0.35, z0, z1, cornice.map(v => v * 0.96)); }    // corner pilasters
  }
}
function addBuilding(S, b) {
  if (b.cov) return;
  if (b.vt && addVenue(S, b)) return;
  if (b.tp) { addTemple(S, b); if (b.hd) hdTemple(S, b); return; }                                             // temple buildings are drawn as what they are                                           // drawn from its building:part pieces instead
  const palace = S.old && /ตำหนัก|เรือน|แถว|พระคลัง|พระพุทธรัตนสถาน|หอ|โรง|กรม|สำนัก/.test(b.n || "") && b.src === "est" && !b.tp;    // palace halls / offices: low white blocks with grey tile roofs (Earth: Grand Palace)
  if (S.old && b.src === "est" && !b.part && b.h > 13 && (b.k === "plain" || b.k === "house" || b.k === "civic")) b = { ...b, h: 6 + rng(b.id)() * 4 };     // old town: guessed heights above 13 m are wrong more often than right (Earth: 1-3 storey rows)
  let p = b.p; if (p.length < 3) return; if (!ccw(p)) p = p.slice().reverse();
  const cc = cent(p), cell = Math.sin(Math.floor(cc[0] / 75) * 127.1 + Math.floor(cc[1] / 75) * 311.7) * 43758.5453, redBlock = (cell - Math.floor(cell)) < 0.4;    // red-tiled shophouse rows come in blocks (Earth: ~40% of the old town); the rest are flat concrete roofs
  const lowRow = S.old && (b.k === "plain" || b.k === "house" || b.k === "civic") && !b.part && !b.cov && b.h <= 13 && !!(b.p && b.p.length >= 3) && (redBlock || palace);
  const style = lowRow ? "plaster" : styleOf(b), z0 = b.b || 0, z1 = z0 + (b.part ? b.h - z0 : b.h), a = areaOf(p), R = rng(b.id);
  const jc = new THREE.Color(b.c); jc.offsetHSL((R() - 0.5) * 0.05, (R() - 0.5) * 0.14, (R() - 0.5) * 0.1 - (b.k === "plain" || b.k === "house" ? 0.03 : 0));      // every building a slightly different paint
  const tone0 = [jc.r, jc.g, jc.b], tone = lowRow ? mix(tone0, [0.98, 0.97, 0.93], 0.8) : tone0, col = style === "glass" ? mix(tone, [0.9, 0.96, 1.0], 0.65) : tone, vr = Math.floor(R() * 3), wkey = style + (style !== "glass" && R() < (b.k === "plain" || b.k === "house" ? 0.7 : 0.35) ? "_w" : "") + "#" + vr;
  const sign = S.notable && S.notable.has(b.id);
  const holes = (b.holes || []).map(h => (ccw(h) ? h.slice().reverse() : h)).map(h => h.slice().reverse());   // courtyard walls face the opening
  let gab = null;
  if (lowRow) {                                                                                 // rectangular low building -> gable along its long side (fit by the longest edge)
    let best = 0, ang = 0; for (let i = 0; i < p.length; i++) { const w = p[(i + 1) % p.length], l = Math.hypot(w[0] - p[i][0], w[1] - p[i][1]); if (l > best) { best = l; ang = Math.atan2(w[1] - p[i][1], w[0] - p[i][0]); } }
    const c0 = Math.cos(ang), s0 = Math.sin(ang); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const q of p) { const u = q[0] * c0 + q[1] * s0, v = -q[0] * s0 + q[1] * c0; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const L0 = u1 - u0, W0 = v1 - v0; if (a / (L0 * W0) > 0.82 && W0 > 4 && L0 >= W0) { const um = (u0 + u1) / 2, vm = (v0 + v1) / 2; gab = { cx: um * c0 - vm * s0, cy: um * s0 + vm * c0, a: ang, L: L0, W: W0 }; }
  }
  const flat = !gab && !(b.k === "house" && !b.part && a < 260);
  const band = (b.k !== "house" && z0 < 1 && z1 > 7) ? Math.min(4.6, z1 * 0.4) : 0;                         // storefront band on the ground floor
  const shop = [1, 1, 1].map((v, i) => 0.9 + col[i] * 0.1);
  if (band) { const sk = "shop#" + vr; wallRing(S.wm(sk), "shop", p, z0, z0 + band, shop, S.shared.get(b.id)); holes.forEach(h => wallRing(S.wm(sk), "shop", h, z0, z0 + band, shop)); }
  wallRing(S.wm(wkey), style, p, z0 + band, z1, col, S.shared.get(b.id)); holes.forEach(h => wallRing(S.wm(wkey), style, h, z0 + band, z1, col));
  const contour = p.map(v => new THREE.Vector2(v[0], v[1])), hv = holes.map(h => h.slice().reverse().map(v => new THREE.Vector2(v[0], v[1])));
  if (gab) gable(S.extra, gab.cx, gab.cy, gab.a, gab.L + 0.8, gab.W + 0.8, z1, Math.min(3.4, gab.W * 0.26), palace ? rgb("#7d838a") : rgb(R() < 0.7 ? "#a8452f" : "#8a3b2a"), rgb("#e9e2d2"), rgb("#7a2f22"));
  else if (flat) {
    const roofCol = lowRow ? (palace ? rgb(R() < 0.5 ? "#7f858c" : "#8d9298") : rgb(R() < 0.6 ? "#a24a33" : "#b8603f")) : b.k === "mall" ? rgb("#a7a49c") : rgb(R() < 0.5 ? "#9b978e" : "#8f9a98");
    roofCap(S.roofs, contour, hv, z1, roofCol);
    if (a > 120 && !lowRow) parapet(S.detail, p, z1, rgb("#bdb8ad"));
    if ((z1 > 9 && !b.part) || a > 600) rooftop(S.detail, p, z1, b.id, b.k);
    if (z1 >= 70 && a > 250) {                                  // crown of a tall tower: stepped top + mast
      const c0 = cent(p), q = p.map(v => [c0[0] + (v[0] - c0[0]) * 0.62, c0[1] + (v[1] - c0[1]) * 0.62]);
      wallRing(S.wm(wkey), style, q, z1, z1 + 7, col); roofCap(S.roofs, q.map(v => new THREE.Vector2(v[0], v[1])), [], z1 + 7, roofCol);
      box(S.extra, c0[0], c0[1], 0, -0.25, 0.25, -0.25, 0.25, z1 + 7, z1 + 17, rgb("#d9d9d6"));
    }
  } else hipRoof(S.roofsTile, p, z1, Math.min(3.4, Math.sqrt(a) * 0.22), rgb(R() < 0.55 ? "#a85a3d" : "#6e7c88"));   // small house: terracotta or grey pyramid roof
  if (b.hd && !b.part) hdBuilding(S, b, p, z0, z1);
  if (sign) addSign(S, b, p, z1);
}

// ---- notable places: a name board on the longest facades of tall towers / big malls / hotels (names from OSM) -------------------------------------
function addSign(S, b, p, z1) {
  const edges = p.map((v, i) => { const w = p[(i + 1) % p.length], len = Math.hypot(w[0] - v[0], w[1] - v[1]); return { i, v, w, len, ang: Math.atan2(w[1] - v[1], w[0] - v[0]) }; }).filter(e => e.len > 8).sort((x, y) => y.len - x.len);
  const picked = []; for (const e of edges) { if (picked.every(q => Math.abs(Math.sin(e.ang - q.ang)) > 0.6)) picked.push(e); if (picked.length >= 2) break; }                // two sides at different angles
  if (!picked.length) return;
  const name = (b.n || "").slice(0, 34), key = name, m = S.signMesh(key, name), hgt = 3.0, zTop = Math.max(8, z1 - (b.h >= 55 ? 3.2 : 1.8)), z0 = zTop - hgt;
  for (const e of picked) {
    const w = Math.min(e.len * 0.8, 24), u0 = e.len / 2 - w / 2, dx = (e.w[0] - e.v[0]) / e.len, dy = (e.w[1] - e.v[1]) / e.len, nx = dy * 0.14, ny = -dx * 0.14;       // outward normal of a CCW ring (+ small offset)
    const A = [e.v[0] + dx * u0 + nx, e.v[1] + dy * u0 + ny], B = [e.v[0] + dx * (u0 + w) + nx, e.v[1] + dy * (u0 + w) + ny];
    m.quad([A[0], A[1], z0], [B[0], B[1], z0], [B[0], B[1], zTop], [A[0], A[1], zTop], [1, 1, 1], [0, 0, 1, 0, 1, 1, 0, 1]);
  }
}

// ---- trees (OSM natural=tree and tree rows): trunk + two low-poly crowns, deterministic size/colour per position -------------------------------------
function blob(m, x, y, z, rx, rz, col, nu = 9, nv = 5) {
  const P = (u, v) => [x + Math.cos(v) * Math.cos(u) * rx, y + Math.cos(v) * Math.sin(u) * rx, z + Math.sin(v) * rz];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u0 = i / nu * Math.PI * 2, u1 = (i + 1) / nu * Math.PI * 2, v0 = -Math.PI / 2 + j / nv * Math.PI, v1 = -Math.PI / 2 + (j + 1) / nv * Math.PI;
    const k = 0.78 + 0.34 * ((Math.sin(v0) + 1) / 2) * (0.85 + 0.15 * Math.cos(u0 - 0.8));         // lighter on top and on the sunny side
    m.quad(P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1), col.map(c => c * k));
  }
}
function addTree(m, t) {
  const R = rng(Math.floor(t[0] * 13 + t[1] * 7919) + 99), h = t[2] > 1 ? t[2] : 6 + R() * 5, rr = h * (0.28 + R() * 0.1);
  const leaf = [0.16 + R() * 0.12, 0.34 + R() * 0.16, 0.1 + R() * 0.07], bark = rgb("#6b5a45");
  for (let i = 0; i < 4; i++) { const a0 = i / 4 * Math.PI * 2, a1 = (i + 1) / 4 * Math.PI * 2, w = 0.22; m.quad([t[0] + Math.cos(a0) * w, t[1] + Math.sin(a0) * w, 0], [t[0] + Math.cos(a1) * w, t[1] + Math.sin(a1) * w, 0], [t[0] + Math.cos(a1) * w * 0.7, t[1] + Math.sin(a1) * w * 0.7, h * 0.5], [t[0] + Math.cos(a0) * w * 0.7, t[1] + Math.sin(a0) * w * 0.7, h * 0.5], bark); }
  blob(m, t[0], t[1], h * 0.62, rr, rr * 0.8, leaf, 7, 3); blob(m, t[0] + (R() - 0.5) * rr * 0.6, t[1] + (R() - 0.5) * rr * 0.6, h * 0.82, rr * 0.7, rr * 0.6, leaf.map(c => c * 1.08), 5, 3);   // low-poly crowns: ~75 triangles a tree (was ~190)
}

// ---- elevated decks: expressway, BTS viaduct, ramps, skywalks -----------------------------------------------------------------------------

// ---- hand-built models of the best-known landmarks (procedural: nothing downloaded, nothing copied from any photo; proportions from public figures, details simplified) -----------------
// Each builder fills one Mesh3 (vertex colours) in local metres around (0,0) with +x along the model's long axis; L = {x, y, rot}. Heights are the real ones (Baiyoke II 304 m, Elephant Tower 102 m ...).
const ringN = (m, cx, cy, z0, z1, r0, r1, N, col, rot = 0, top = null) => {                       // N-sided frustum (radius to the corners) + optional top cap
  const P = (i, r, z) => { const a = rot + i / N * 6.2832; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]; };
  for (let i = 0; i < N; i++) { const sh = col.map(v => v * (0.86 + 0.14 * Math.abs(Math.cos(rot + (i + 0.5) / N * 6.2832)))); m.quad(P(i, r0, z0), P(i + 1, r0, z0), P(i + 1, r1, z1), P(i, r1, z1), sh); }
  if (top) for (let i = 1; i < N - 1; i++) m.quadUp(P(0, r1, z1), P(i, r1, z1), P(i + 1, r1, z1), P(i + 1, r1, z1), top);
};
class XMesh3 extends Mesh3 { constructor(T) { super(); this.T = T; } tri(a, b, c, col, uvs) { super.tri(this.T(a), this.T(b), this.T(c), col, uvs); } }          // a Mesh3 that places everything it is given
// straight prism between two 3-D points (stay cables, pylon legs, girders): square section w0 at a -> w1 at b
function strut(m, a, b, w0, w1, col) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]); if (L < 1e-3) return; const n = d.map(v => v / L);
  const up = Math.abs(n[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1], cr = (x, y) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  let u = cr(up, n); const ul = Math.hypot(...u); u = u.map(v => v / ul); const v = cr(n, u);
  const C = (p, w, su, sv) => [p[0] + u[0] * w * su + v[0] * w * sv, p[1] + u[1] * w * su + v[1] * w * sv, p[2] + u[2] * w * su + v[2] * w * sv];
  const S = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (let i = 0; i < 4; i++) { const [s0, t0] = S[i], [s1, t1] = S[(i + 1) % 4]; m.quad(C(a, w0, s0, t0), C(a, w0, s1, t1), C(b, w1, s1, t1), C(b, w1, s0, t0), col.map(c => c * (0.82 + 0.18 * (i % 2)))); }
}
const bridgeDeck = (m, at_, tot, W, step = 8) => {                                                // road surface + pavements along a bridge polyline (the base map draws no road over the river)
  const asph = rgb("#4b4d51"), walk = rgb("#cfcbc0"), kerb = rgb("#e4e1d8");
  for (let s = 0; s < tot; s += step) {
    const A = at_(Math.min(tot, s + step / 2)), a = Math.atan2(A.ty, A.tx), l = Math.min(step, tot - s) / 2 + 0.05, sw = Math.min(2.6, W * 0.14);
    box(m, A.x, A.y, a, -l, l, -W / 2 + sw, W / 2 - sw, -0.9, 0.06, asph);
    for (const sg of [-1, 1]) { box(m, A.x, A.y, a, -l, l, sg * (W / 2 - sw), sg * W / 2, -0.9, 0.3, walk, kerb); }
  }
};
const ell = (m, cx, cy, cz, rx, ry, rz, col, rot = 0, nL = 9, nM = 16, top = null) => {           // ellipsoid (right-handed quads, outward normals); rot = turn about z
  const ca = Math.cos(rot), sa = Math.sin(rot), P = (i, j) => { const ph = -Math.PI / 2 + Math.PI * i / nL, th = 2 * Math.PI * j / nM, x = rx * Math.cos(ph) * Math.cos(th), y = ry * Math.cos(ph) * Math.sin(th); return [cx + x * ca - y * sa, cy + x * sa + y * ca, cz + rz * Math.sin(ph)]; };
  for (let i = 0; i < nL; i++) for (let j = 0; j < nM; j++) { const k = 0.82 + 0.18 * Math.sin((i + 0.5) / nL * Math.PI) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (j + 0.5) / nM - 0.8)); m.quad(P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), col.map(c => c * k)); }
};
const tube = (m, pts, r0, r1, col, N = 8, cap = true) => {                                           // round tube along a polyline, radius r0 -> r1
  const rings = []; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)]; let t = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; const tl = Math.hypot(...t) || 1; t = t.map(v => v / tl);
    const up = Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]; let n1 = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]]; const l1 = Math.hypot(...n1) || 1; n1 = n1.map(v => v / l1);
    const n2 = [t[1] * n1[2] - t[2] * n1[1], t[2] * n1[0] - t[0] * n1[2], t[0] * n1[1] - t[1] * n1[0]], r = r0 + (r1 - r0) * i / Math.max(1, n - 1);
    const ring = []; for (let j = 0; j <= N; j++) { const th = 2 * Math.PI * j / N, cs = Math.cos(th) * r, sn = Math.sin(th) * r; ring.push([pts[i][0] + n1[0] * cs + n2[0] * sn, pts[i][1] + n1[1] * cs + n2[1] * sn, pts[i][2] + n1[2] * cs + n2[2] * sn]); } rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < N; j++) m.quad(rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j], col.map(c => c * (0.84 + 0.16 * (j % 2))));
  if (cap) { const e = rings[n - 1]; for (let j = 0; j < N; j++) m.tri(pts[n - 1], e[j], e[j + 1], col); }
};
const LM = {
  stadium(m, L) {                                                                                    // oval football stadium (Rajamangala): concrete outer wall, raked seating, ring canopy, pitch + running track, four floodlight masts
    const o = L.o || {}, rx = o.rx || 115, ry = o.ry || 100, h = o.h || 24, N = 56, ell = (k, A, z) => [Math.cos(A) * rx * k, Math.sin(A) * ry * k, z];
    const wall = rgb("#cfcfca"), seat = [rgb("#9c3a32"), rgb("#b9a05a"), rgb("#3b5a86")], roof = rgb("#eceff1"), grass = rgb("#3f8f3a"), track = rgb("#b5523a");
    for (let i = 0; i < N; i++) {
      const A0 = i / N * 6.2832, A1 = (i + 1) / N * 6.2832, sh = 0.88 + 0.12 * Math.cos(A0 - 0.8);
      m.quad(ell(1, A0, 0), ell(1, A1, 0), ell(1, A1, h), ell(1, A0, h), wall.map(v => v * sh));                         // outer wall
      for (let t = 0; t < 3; t++) { const k0 = 0.8 - t * 0.09, k1 = 0.8 - (t + 1) * 0.09, z0 = h * 0.35 + t * h * 0.22, z1 = z0 + h * 0.2; m.quadUp(ell(k0, A0, z0), ell(k0, A1, z0), ell(k1, A1, z1), ell(k1, A0, z1), seat[(t + (i >> 3)) % 3].map(v => v * sh)); }   // three seating tiers
      m.quadUp(ell(1, A0, h), ell(1, A1, h), ell(0.7, A1, h + 3), ell(0.7, A0, h + 3), roof);                          // canopy ring (white, sloping up to the inner edge)
      m.quad(ell(0.7, A0, h + 3), ell(0.7, A1, h + 3), ell(0.7, A1, h + 4.2), ell(0.7, A0, h + 4.2), roof.map(v => v * 0.9));
      m.quadUp(ell(0.54, A0, 0.15), ell(0.54, A1, 0.15), ell(0.44, A1, 0.15), ell(0.44, A0, 0.15), track);               // running track
    }
    m.quadUp([-52.5, -34, 0.2], [52.5, -34, 0.2], [52.5, 34, 0.2], [-52.5, 34, 0.2], grass);                       // 105 x 68 m pitch
    for (let i = 0; i < N; i++) { const A0 = i / N * 6.2832, A1 = (i + 1) / N * 6.2832; m.quadUp(ell(0.44, A0, 0.17), ell(0.44, A1, 0.17), [0, 0, 0.17], [0, 0, 0.17], track); }     // running track fills the oval under the pitch
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) strut(m, [sx * rx * 0.9, sy * ry * 0.9, 0], [sx * rx * 0.9, sy * ry * 0.9, h + 28], 1.2, 0.5, rgb("#9aa0a4"));    // floodlight masts
  },
  cable_bridge(m, L) {                                                                               // cable-stayed bridge over a road polyline (Rama VIII style): inverted-Y pylon, fans of stay cables to both deck edges, back stays, parapet girders. o = {path, at, h, w}
    const o = L.o || {}, path = o.path || [], H = o.h || 160, W = o.w || 33, at = o.at || 0; if (path.length < 2) return;
    const seg = [], tot = path.reduce((acc, q, i) => { if (i) { const l = Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]); seg.push(l); return acc + l; } return 0; }, 0);
    const at_ = (sd) => { let s0 = Math.max(0, Math.min(tot, sd)), i = 0; while (i < seg.length - 1 && s0 > seg[i]) { s0 -= seg[i]; i++; } const f = seg[i] ? s0 / seg[i] : 0, a = path[i], b = path[i + 1], tx = (b[0] - a[0]) / seg[i], ty = (b[1] - a[1]) / seg[i]; return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, tx, ty }; };
    const conc = rgb("#cfcdc6"), cab = rgb("#f2f0e8"), girder = rgb("#9fa3a6"), P = at_(at), nx = -P.ty, ny = P.tx;
    if (o.deck) bridgeDeck(m, at_, tot, W);
    for (const sg of [-1, 1]) for (let s = 0; s < tot; s += 20) { const A = at_(s), B = at_(Math.min(tot, s + 20)); strut(m, [A.x - A.ty * sg * W / 2, A.y + A.tx * sg * W / 2, 0.9], [B.x - B.ty * sg * W / 2, B.y + B.tx * sg * W / 2, 0.9], 0.45, 0.45, girder); }   // parapet girders along both edges
    const zj = H * 0.4;                                                                              // legs join here
    if (o.dia) {                                                                                      // diamond pylon (Rama IX style): legs splay out above the deck, then close up into one mast
      const wz = H * 0.34, zc = H * 0.72;
      for (const sg of [-1, 1]) { const b0 = [P.x + nx * sg * W * 0.16, P.y + ny * sg * W * 0.16, 0], b1 = [P.x + nx * sg * W * 0.42, P.y + ny * sg * W * 0.42, wz], b2 = [P.x, P.y, zc]; strut(m, b0, b1, 3.4, 3.0, conc); strut(m, b1, b2, 3.0, 2.0, conc); }
      strut(m, [P.x, P.y, zc], [P.x, P.y, H], 2.0, 0.9, conc); strut(m, [P.x + nx * W * 0.42, P.y + ny * W * 0.42, wz], [P.x - nx * W * 0.42, P.y - ny * W * 0.42, wz], 1.6, 1.6, conc); strut(m, [P.x + nx * W * 0.16, P.y + ny * W * 0.16, 12], [P.x - nx * W * 0.16, P.y - ny * W * 0.16, 12], 1.6, 1.6, conc);
    } else {
    for (const sg of [-1, 1]) strut(m, [P.x + nx * sg * W * 0.36, P.y + ny * sg * W * 0.36, 0], [P.x, P.y, zj], 3.6, 2.6, conc);
    strut(m, [P.x, P.y, zj], [P.x - P.tx * 2, P.y - P.ty * 2, H], 2.6, 1.0, conc);                      // mast leans a little back
    for (const z of [10, 22]) strut(m, [P.x + nx * W * 0.36 * (1 - z / zj), P.y + ny * W * 0.36 * (1 - z / zj), z], [P.x - nx * W * 0.36 * (1 - z / zj), P.y - ny * W * 0.36 * (1 - z / zj), z], 1.1, 1.1, conc);   // cross struts between the legs
    }
    const N = 14;
    for (let k = 0; k < N; k++) {
      const zt = H * 0.62 + (H * 0.36) * (k / (N - 1)), top = [P.x - P.tx * 2 * (zt / H), P.y - P.ty * 2 * (zt / H), zt];
      for (const dir of [1, -1]) {                                                                    // +1 = main span side, -1 = back span
        const sd = at + dir * (dir > 0 ? 28 + k * 19 : 22 + k * 8.5); if (sd < 0 || sd > tot) continue; const D = at_(sd);
        for (const sg of [-1, 1]) strut(m, top, [D.x - D.ty * sg * W / 2, D.y + D.tx * sg * W / 2, 1.2], 0.14, 0.14, cab);
      }
    }
  },
  girder_bridge(m, L) {                                                                              // concrete box-girder river bridge: deep girder over the piers, shallower mid-span, parapets, twin-column piers. o = {path, w, span, h}
    const o = L.o || {}, path = o.path || [], W = o.w || 24, span = o.span || 60, hh = o.h || 4.5; if (path.length < 2) return;
    const seg = [], tot = path.reduce((acc, q, i) => { if (i) { const l = Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]); seg.push(l); return acc + l; } return 0; }, 0);
    const at_ = (sd) => { let s0 = Math.max(0, Math.min(tot, sd)), i = 0; while (i < seg.length - 1 && s0 > seg[i]) { s0 -= seg[i]; i++; } const f = seg[i] ? s0 / seg[i] : 0, a = path[i], b = path[i + 1], tx = (b[0] - a[0]) / seg[i], ty = (b[1] - a[1]) / seg[i]; return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, tx, ty }; };
    const conc = rgb("#c9c6bd"), under = rgb("#a9a69d"), rail = rgb("#d8d6cf"), post = rgb("#8d8b84");
    bridgeDeck(m, at_, tot, W);
    const n = Math.max(1, Math.round(tot / span)), sp = tot / n, depthAt = (s) => { const u = (s % sp) / sp, d = Math.abs(u - 0.5) * 2; return 1.2 + (hh - 1.2) * Math.pow(d, 2.2); };   // deeper near each pier
    for (let s = 0; s < tot; s += 6) {
      const A = at_(s + 3), a = Math.atan2(A.ty, A.tx), d0 = depthAt(s + 3);
      box(m, A.x, A.y, a, -3.1, 3.1, -W / 2, W / 2, -0.85 - d0, -0.85, under);                    // girder: top at deck level
      for (const sg of [-1, 1]) { box(m, A.x, A.y, a, -3.1, 3.1, sg * W / 2 - (sg > 0 ? 0.35 : 0), sg * W / 2 + (sg > 0 ? 0 : 0.35), 0.3, 1.35, rail); }   // parapet walls
    }
    for (let i = 0; i <= n; i++) {                                                                    // piers: twin columns + cap beam
      const A = at_(i * sp), a = Math.atan2(A.ty, A.tx);
      box(m, A.x, A.y, a, -1.6, 1.6, -W * 0.46, W * 0.46, -hh - 1.4, -hh + 0.1, conc);
      for (const v of [-W * 0.27, W * 0.27]) box(m, A.x, A.y, a, -1.4, 1.4, v - 1.2, v + 1.2, -hh - 9, -hh - 1.3, post);
    }
    for (let s = 24; s < tot - 12; s += 48) for (const sg of [-1, 1]) { const A = at_(s); strut(m, [A.x - A.ty * sg * (W / 2 - 0.2), A.y + A.tx * sg * (W / 2 - 0.2), 1.3], [A.x - A.ty * sg * (W / 2 - 0.2), A.y + A.tx * sg * (W / 2 - 0.2), 9], 0.12, 0.12, post); }   // lamp posts
  },
  erawan(m, L) {                                                                                     // Erawan Museum (Samut Prakan): ~36 m round pedestal, 29 m three-headed elephant on top (43.6 m overall; Wikipedia / museum). +x = the way the elephant faces
    const cream = rgb("#e6dcc6"), cream2 = rgb("#d2c4a4"), gold = rgb("#d8a823"), gold2 = rgb("#b98716"), cop = rgb("#6f9a86"), cop2 = rgb("#5a8472"), ivory = rgb("#f4eddb"), red = rgb("#a33a2b"), stone = rgb("#b9ae98"), dark = rgb("#2d2a26"), shade = rgb("#2f3f3a");
    ringN(m, 0, 0, 0, 1.2, 19.6, 19.0, 32, stone, 0, stone); ringN(m, 0, 0, 1.2, 2.4, 18.6, 18.0, 32, cream2, 0, cream2);                      // two steps
    ringN(m, 0, 0, 2.4, 9.2, 17.0, 16.4, 32, cream, 0, cream);                                                                               // drum
    for (let k = 0; k < 24; k++) { const a = (k + 0.5) / 24 * 6.2832; box(m, Math.cos(a) * 16.7, Math.sin(a) * 16.7, a, -0.2, 0.8, -1.3, 1.3, 3.2, 8.2, shade, shade); box(m, Math.cos(a) * 16.9, Math.sin(a) * 16.9, a, -0.1, 0.9, -1.55, 1.55, 8.2, 8.6, gold, gold); }   // dark arched niches with gold lintels
    for (let k = 0; k < 24; k++) { const a = k / 24 * 6.2832; box(m, Math.cos(a) * 17.0, Math.sin(a) * 17.0, a, -0.3, 1.0, -0.5, 0.5, 2.6, 9.0, cream2, cream2); }   // pilasters between the niches
    ringN(m, 0, 0, 9.2, 10.4, 17.8, 17.8, 32, gold, 0, gold); ringN(m, 0, 0, 10.4, 10.9, 17.2, 17.2, 32, red, 0);                           // gold cornice, red frieze
    for (let k = 0; k < 32; k++) { const a = k / 32 * 6.2832; ell(m, Math.cos(a) * 16.0, Math.sin(a) * 16.0, 11.5, 1.7, 1.2, 1.5, gold2, a, 4, 8); }   // lotus-petal tier
    ringN(m, 0, 0, 10.9, 13.6, 16.6, 15.6, 32, cream, 0, cream); ringN(m, 0, 0, 13.6, 15.0, 15.6, 15.0, 32, cream2, 0, cream2); ringN(m, 0, 0, 15.0, 15.5, 15.4, 15.4, 32, gold, 0, gold);   // terrace
    for (let k = 0; k < 24; k++) { const a = k / 24 * 6.2832; strut(m, [Math.cos(a) * 14.9, Math.sin(a) * 14.9, 15.5], [Math.cos(a) * 14.9, Math.sin(a) * 14.9, 16.9], 0.22, 0.15, gold); }   // balustrade posts
    const z0 = 15.5;
    for (const lx of [-8.6, 8.2]) for (const ly of [-4.4, 4.4]) {                                                                          // four legs: tapering columns with gold anklets and rounded feet
      tube(m, [[lx, ly, z0 + 0.6], [lx, ly, z0 + 4.5], [lx, ly, z0 + 9.5]], 2.5, 2.1, cop2, 10, false); ell(m, lx, ly, z0 + 0.5, 3.0, 3.0, 1.0, cop2, 0, 4, 10); ring: { const ring = []; for (let j = 0; j <= 10; j++) ring.push([lx + Math.cos(j / 10 * 6.2832) * 2.45, ly + Math.sin(j / 10 * 6.2832) * 2.45, z0 + 2.2]); tube(m, ring, 0.32, 0.32, gold, 4, false); }
    }
    ell(m, 0, 0, z0 + 13.6, 14.4, 6.6, 6.4, cop, 0, 10, 20);                                                                                // body
    ell(m, 1.0, 0, z0 + 11.2, 12.8, 6.0, 4.2, cop2, 0, 6, 16);                                                                              // belly
    for (const sg of [-1, 1]) { const loop = []; for (let j = 0; j <= 14; j++) { const a = j / 14 * Math.PI; loop.push([-9 + 18 * (1 - Math.cos(a)) / 2 * 0.0 + Math.cos(a) * 8, sg * 6.45 * Math.sin(a) * 0.0 + sg * Math.sqrt(Math.max(0, 6.3 * 6.3 * (1 - Math.pow(Math.cos(a) * 8 / 14.4, 2)))) * 0.98, z0 + 13.6 + 3.0 * Math.sin(a) + 1.5]); } tube(m, loop, 0.35, 0.35, gold, 4, false); }   // gold garland on each flank
    box(m, -1, 0, 0, -9.5, 7.5, -4.9, 4.9, z0 + 18.4, z0 + 19.6, red, red); box(m, -1, 0, 0, -9.9, 7.9, -5.2, 5.2, z0 + 19.4, z0 + 20.0, gold, gold);   // saddle cloth with gold rim
    box(m, -1, 0, 0, -5.5, 4.5, -3.0, 3.0, z0 + 20.0, z0 + 22.4, gold, gold); ringN(m, -0.5, 0, z0 + 22.4, z0 + 26.0, 1.6, 0.3, 8, gold, 0);       // small howdah with spire
    tube(m, [[-13.6, 0, z0 + 15.5], [-16.2, 0, z0 + 13.4], [-17.2, 0, z0 + 9.8], [-16.6, 0, z0 + 6.4]], 0.8, 0.35, cop2, 8);                  // tail
    const head = (hx, hy, ang, sc) => {                                                                                                     // one head; local +x = the way it looks
      const ca = Math.cos(ang), sa = Math.sin(ang), W = (u, v, z) => [hx + u * ca - v * sa, hy + u * sa + v * ca, z0 + z];
      const zc = 17.6;
      ell(m, hx - 0.3 * ca, hy - 0.3 * sa, z0 + zc, 5.2 * sc, 4.5 * sc, 5.8 * sc, cop, ang, 9, 18);                                           // skull
      ell(m, hx + 1.1 * ca, hy + 1.1 * sa, z0 + zc + 3.2 * sc, 3.8 * sc, 3.6 * sc, 3.6 * sc, cop, ang, 8, 16);                                 // forehead dome
      for (const sg of [-1, 1]) {                                                                                                          // ears: gold-rimmed flat plates, spread outward
        const e = (u, v) => [hx + u * ca - v * sa, hy + u * sa + v * ca]; const [ex, ey] = e(-1.8 * sc, sg * 5.6 * sc);
        ell(m, ex, ey, z0 + zc + 0.4 * sc, 0.55 * sc, 4.6 * sc, 5.4 * sc, gold, ang + sg * 0.45, 8, 14); const [ex2, ey2] = e(-1.2 * sc, sg * 5.7 * sc); ell(m, ex2, ey2, z0 + zc + 0.4 * sc, 0.5 * sc, 4.0 * sc, 4.8 * sc, cop2, ang + sg * 0.45, 8, 14);
        const [ox, oy] = e(3.9 * sc, sg * 2.1 * sc); ell(m, ox, oy, z0 + zc + 1.4 * sc, 0.55 * sc, 0.55 * sc, 0.55 * sc, dark, ang, 3, 6);   // eye
        tube(m, [W(3.0 * sc, sg * 1.7 * sc, zc - 0.8 * sc), W(5.0 * sc, sg * 2.6 * sc, zc - 2.6 * sc), W(7.6 * sc, sg * 3.2 * sc, zc - 2.4 * sc), W(9.4 * sc, sg * 3.0 * sc, zc + 0.4 * sc)], 0.7 * sc, 0.16 * sc, ivory, 8);   // tusk
        tube(m, [W(3.1 * sc, sg * 1.7 * sc, zc - 0.9 * sc), W(3.9 * sc, sg * 2.0 * sc, zc - 1.5 * sc)], 0.95 * sc, 0.95 * sc, gold, 8, false);   // gold tusk ring
      }
      tube(m, [W(4.2 * sc, 0, zc + 0.8 * sc), W(5.6 * sc, 0, zc - 2.6 * sc), W(6.3 * sc, 0, zc - 6.4 * sc), W(6.1 * sc, 0, zc - 9.2 * sc), W(7.2 * sc, 0, zc - 11.2 * sc), W(8.6 * sc, 0, zc - 11.2 * sc)], 1.9 * sc, 0.65 * sc, cop, 10);   // trunk curling forward
      const crown = zc + 5.9 * sc;                                                                                                          // kranok crown: stepped gold tiers + spire
      ringN(m, hx + 0.6 * ca, hy + 0.6 * sa, z0 + crown - 0.4, z0 + crown + 0.9 * sc, 3.4 * sc, 3.2 * sc, 12, gold, 0, gold);
      ringN(m, hx + 0.6 * ca, hy + 0.6 * sa, z0 + crown + 0.9 * sc, z0 + crown + 2.4 * sc, 3.0 * sc, 2.2 * sc, 12, red, 0, red); ringN(m, hx + 0.6 * ca, hy + 0.6 * sa, z0 + crown + 2.4 * sc, z0 + crown + 3.6 * sc, 2.2 * sc, 1.6 * sc, 12, gold, 0, gold);
      ringN(m, hx + 0.6 * ca, hy + 0.6 * sa, z0 + crown + 3.6 * sc, z0 + crown + 6.4 * sc, 1.5 * sc, 0.15, 10, gold, 0);
      const col = []; for (let j = 0; j <= 14; j++) col.push(W(-0.4 * sc + Math.cos(j / 14 * 6.2832) * 4.4 * sc, Math.sin(j / 14 * 6.2832) * 3.9 * sc, zc - 4.4 * sc)); tube(m, col, 0.45, 0.45, gold, 6, false);   // gold collar
    };
    head(15.8, 0, 0, 1.0); head(11.6, 8.8, 0.66, 0.86); head(11.6, -8.8, -0.66, 0.86);                                                          // three heads: centre largest
  },
  truss_bridge(m, L) {                                                                               // steel through-truss bridge with a lift/bascule span between two lattice towers (Memorial Bridge style). o = {path, w, n, rise, tw, th, e}
    const o = L.o || {}, path = o.path || [], W = o.w || 20, n = o.n || 5, rise = o.rise || 7, th = o.th || 26, e = o.e || 14; if (path.length < 2) return;
    const seg = [], tot = path.reduce((acc, q, i) => { if (i) { const l = Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]); seg.push(l); return acc + l; } return 0; }, 0);
    const at_ = (sd) => { let s0 = Math.max(0, Math.min(tot, sd)), i = 0; while (i < seg.length - 1 && s0 > seg[i]) { s0 -= seg[i]; i++; } const f = seg[i] ? s0 / seg[i] : 0, a = path[i], b = path[i + 1], tx = (b[0] - a[0]) / seg[i], ty = (b[1] - a[1]) / seg[i]; return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, tx, ty }; };
    const steel = rgb("#8e999d"), dark = rgb("#5d686d"), conc = rgb("#bdb8ab"), roof = rgb("#6e7f74");
    const zp = o.zp || null, zAt = (sd) => { if (!zp || !zp.length) return 0; if (sd <= zp[0][0]) return zp[0][1]; for (let i = 1; i < zp.length; i++) if (sd <= zp[i][0]) { const f = (sd - zp[i - 1][0]) / ((zp[i][0] - zp[i - 1][0]) || 1); return zp[i - 1][1] + (zp[i][1] - zp[i - 1][1]) * f; } return zp[zp.length - 1][1]; };   // zp: deck height profile [[s, z], ...] when the road's own deck is not flat
    const P = (s, side, z) => { const A = at_(s); return [A.x - A.ty * side * W / 2, A.y + A.tx * side * W / 2, z + zAt(s)]; };
    const s0 = e, s1 = tot - e, sp = (s1 - s0) / n, mid = Math.floor(n / 2);
    if (!o.nodeck) bridgeDeck(m, at_, tot, W);                                                        // nodeck: the road's own elevated deck is already drawn (e=1 roads): sit on it instead of adding a second one
    for (const sg of [-1, 1]) {                                                                       // deck edge girders along the whole length
      for (let s = 0; s < tot; s += 12) strut(m, P(s, sg, 0.45), P(Math.min(tot, s + 12), sg, 0.45), 0.4, 0.4, dark);
      for (let s = 0; s < tot; s += 12) strut(m, P(s, sg, 1.55), P(Math.min(tot, s + 12), sg, 1.55), 0.14, 0.14, steel);   // railing
    }
    if (!o.nodeck) for (let i = 0; i <= n; i++) {                                                     // piers
      const A = at_(s0 + i * sp), a = Math.atan2(A.ty, A.tx); box(m, A.x, A.y, a, -3.2, 3.2, -W * 0.36, W * 0.36, -6, -0.95, conc);
    }
    const hAt = (u) => 4.2 + rise * (1 - Math.pow(2 * u - 1, 2));                                       // top chord: parabola over each span
    for (let i = 0; i < n; i++) {
      if (i === mid) continue;                                                                          // the lift span is carried by the two towers
      const a0 = s0 + i * sp, K = Math.max(4, Math.round(sp / 7));
      for (const sg of [-1, 1]) {
        let prev = null;
        for (let k = 0; k <= K; k++) {
          const u = k / K, s = a0 + sp * u, top = P(s, sg, 0.45 + hAt(u)), bot = P(s, sg, 0.5);
          strut(m, bot, top, 0.22, 0.22, steel);                                                         // vertical hanger / post
          if (prev) { strut(m, prev.top, top, 0.38, 0.38, dark); strut(m, prev.bot, bot, 0.32, 0.32, steel); strut(m, k % 2 ? prev.bot : prev.top, k % 2 ? top : bot, 0.16, 0.16, steel); }
          prev = { top, bot };
        }
      }
      for (let k = 1; k < K; k += 1) { const u = k / K, s = a0 + sp * u; strut(m, P(s, -1, 0.45 + hAt(u)), P(s, 1, 0.45 + hAt(u)), 0.2, 0.2, steel); }   // overhead cross bracing
    }
    const tower = (s) => {                                                                              // lattice tower: four legs, bracing, hip roof
      const A = at_(s), tx = A.tx, ty = A.ty, hw = W / 2 + 0.6, hl = 4;
      const zb = zAt(s), C = (u, v, z) => [A.x + tx * u - ty * v, A.y + ty * u + tx * v, z + zb];
      for (const u of [-hl, hl]) for (const v of [-hw, hw]) strut(m, C(u, v, 0.5), C(u, v, th), 0.8, 0.6, steel);
      for (let z = 6; z <= th; z += 6) for (const [a, b] of [[[-hl, -hw], [hl, -hw]], [[-hl, hw], [hl, hw]], [[-hl, -hw], [-hl, hw]], [[hl, -hw], [hl, hw]]]) strut(m, C(a[0], a[1], z), C(b[0], b[1], z), 0.25, 0.25, steel);
      for (let z = 0.5; z < th - 5; z += 6) for (const v of [-hw, hw]) { strut(m, C(-hl, v, z), C(hl, v, z + 6), 0.18, 0.18, steel); strut(m, C(hl, v, z), C(-hl, v, z + 6), 0.18, 0.18, steel); }
      for (const u of [-hl, hl]) for (let z = 0.5; z < th - 5; z += 6) { strut(m, C(u, -hw, z), C(u, hw, z + 6), 0.18, 0.18, steel); strut(m, C(u, hw, z), C(u, -hw, z + 6), 0.18, 0.18, steel); }
      box(m, A.x, A.y, Math.atan2(ty, tx), -hl - 0.6, hl + 0.6, -hw - 0.6, hw + 0.6, th + zb, th + 1.4 + zb, dark);
      const ap = C(0, 0, th + 7);
      for (const u of [-hl, hl]) for (const v of [-hw, hw]) strut(m, C(u * 0.8, v * 0.8, th + 1.4), ap, 0.45, 0.1, roof);
    };
    tower(s0 + mid * sp); tower(s0 + (mid + 1) * sp);
    const A = at_(s0 + (mid + 0.5) * sp);
    for (const sg of [-1, 1]) { const q = P(s0 + mid * sp + 6, sg, 0.45 + 3.4), r = P(s0 + (mid + 1) * sp - 6, sg, 0.45 + 3.4); strut(m, q, r, 0.3, 0.3, steel); }   // light low truss across the lift span
    void A;
  },
  baiyoke(m) {                                                                                      // Baiyoke Tower II: tapering shaft in rainbow bands, revolving deck, crown, mast (304 m)
    const bands = ["#c62828", "#f9a825", "#2e7d32", "#1565c0", "#ef6c00", "#6a1b9a", "#00838f", "#ad1457", "#455a64"]; let z = 0;
    for (let i = 0; z < 220; i++) { const z1 = Math.min(220, z + 24), r0 = 21 - 8 * z / 220, r1 = 21 - 8 * z1 / 220; ringN(m, 0, 0, z, z1, r0, r1, 8, rgb(bands[i % bands.length]), 0.3927); z = z1; }
    ringN(m, 0, 0, 220, 250, 13, 11.5, 8, rgb("#b0bec5"), 0.3927); ringN(m, 0, 0, 250, 262, 17, 17, 16, rgb("#eceff1"), 0, rgb("#cfd8dc")); ringN(m, 0, 0, 262, 270, 17, 10, 16, rgb("#90a4ae"), 0, rgb("#90a4ae"));
    ringN(m, 0, 0, 270, 286, 8, 5.5, 8, rgb("#cfd8dc"), 0.3927); ringN(m, 0, 0, 286, 304, 1.6, 0.5, 6, rgb("#e53935"), 0);
  },
  elephant(m) {                                                                                     // Elephant Tower: two leg towers, a body block between them, head with eyes, ears and a trunk (102 m)
    const body = rgb("#d9d6cc"), glass = rgb("#8fa9bd"), dark = rgb("#2b2f33"), grey = rgb("#a6a39a");
    for (const u of [-34, 34]) { box(m, u, 0, 0, -13, 13, -16, 16, 0, 88, body); for (let z = 6; z < 86; z += 7) box(m, u, 0, 0, -13.1, 13.1, -16.1, 16.1, z, z + 3.2, glass, glass); }   // legs: bands of windows
    box(m, 0, 0, 0, -22, 22, -16, 16, 58, 92, body); for (let z = 60; z < 90; z += 7) box(m, 0, 0, 0, -22.1, 22.1, -16.1, 16.1, z, z + 3.2, glass, glass);               // body between the legs
    box(m, 0, 0, 0, -16, 16, -14, 14, 92, 102, rgb("#e6e3da"));                                           // head
    for (const e of [-8, 8]) { box(m, 0, 0, 0, e - 2, e + 2, 14, 14.4, 95.5, 99, dark); }                    // eyes on the front (+v)
    for (const e of [-1, 1]) box(m, 0, 0, 0, e > 0 ? 16 : -22, e > 0 ? 22 : -16, -6, 6, 84, 100, grey);   // ears
    box(m, 0, 0, 0, -4, 4, 14, 20, 52, 94, rgb("#b8b5ac")); box(m, 0, 0, 0, -3, 3, 20, 25, 52, 70, rgb("#b8b5ac"));  // trunk hanging between the legs (+v is the front)
  },
  wat_arun(m) {                                                                                     // Wat Arun: stepped terraces, central prang and four corner prangs
    const white = rgb("#efece2"), band = rgb("#9c8870"), gold = rgb("#d4a017");
    box(m, 0, 0, 0, -26, 26, -26, 26, 0, 5, rgb("#e3dccb")); box(m, 0, 0, 0, -20, 20, -20, 20, 5, 13, rgb("#eae4d4")); box(m, 0, 0, 0, -15, 15, -15, 15, 13, 24, white);
    const prang = (x, y, z0, s0, h, tiers) => { let z = z0, r = s0; const step = h / tiers; for (let i = 0; i < tiers; i++) { const r1 = r * (i < tiers - 2 ? 0.85 : 0.6); ringN(m, x, y, z, z + step, r * 1.414, r1 * 1.414, 4, i % 2 ? band : white, 0.7854, white); z += step; r = r1; } ringN(m, x, y, z, z + h * 0.18, r * 1.414, 0.3, 6, gold, 0); };
    prang(0, 0, 24, 11, 56, 6);
    for (const [x, y] of [[-19, -19], [19, -19], [19, 19], [-19, 19]]) prang(x, y, 13, 4.6, 26, 4);
  },
  golden_mount(m) {                                                                                 // Golden Mount (Wat Saket): green artificial hill (base ~55 m like the OSM footprint) with a white terrace and a golden chedi
    ringN(m, 0, 0, 0, 2.5, 28.5, 28, 22, rgb("#d7d2c4"), 0); ringN(m, 0, 0, 2.5, 46, 28, 8, 22, rgb("#5b7d49"), 0, rgb("#5b7d49"));
    ringN(m, 0, 0, 14, 15, 21, 21, 22, rgb("#cfc9b8"), 0); ringN(m, 0, 0, 28, 29, 15, 15, 22, rgb("#cfc9b8"), 0);                       // terrace rings on the slope
    box(m, 0, 0, 0, -7, 7, -7, 7, 46, 50, rgb("#f0ece0")); ringN(m, 0, 0, 50, 51.5, 6, 6, 12, rgb("#f0ece0"), 0);
    ringN(m, 0, 0, 51.5, 63, 5.5, 2.6, 12, rgb("#d4a017"), 0); ringN(m, 0, 0, 63, 74, 2.0, 0.4, 8, rgb("#e0b030"), 0);
    for (const [x, y] of [[-6, -6], [6, -6], [6, 6], [-6, 6]]) ringN(m, x, y, 50, 55, 1.2, 0.3, 8, rgb("#f0ece0"), 0);              // little corner chedis
  },
  democracy(m) {                                                                                    // Democracy Monument, proportions read by eye from a public 3-D viewer page and Street View (nothing copied): four wings, each = a tall wedge plate (peak outward, top edge falling towards the centre) + a shorter wedge (peak inward) on a long grey pedestal; ribbed drum with a red door, round black window and a gold chalice on top
    const cream = rgb("#e6e2b5"), cream2 = rgb("#d3cf9f"), stone = rgb("#c4c4bb"), stone2 = rgb("#a9aaa2"), grey = rgb("#9aa0a6"), panel = rgb("#e3eaee"), gold = rgb("#b9770e"), red = rgb("#8c1c1c"), dark = rgb("#262626"), line = rgb("#b9b289"), chain = rgb("#1d1c1a"), post = rgb("#4a463f");
    ringN(m, 0, 0, 0, 0.45, 27, 26.6, 44, stone2, 0, stone); ringN(m, 0, 0, 0.45, 0.9, 23.4, 23, 44, stone, 0, stone); ringN(m, 0, 0, 0.9, 1.35, 19.8, 19.4, 44, stone2, 0, stone); ringN(m, 0, 0, 1.35, 1.8, 9.2, 8.8, 32, stone, 0, stone);    // outer steps, centre platform
    ringN(m, 0, 0, 1.8, 2.5, 8.6, 8.4, 32, stone2, 0, stone2);                                                                              // darker plinth under the turret
    ringN(m, 0, 0, 2.5, 7.0, 4.7, 4.5, 16, rgb("#ece8c8"), 0);                                                                              // drum
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.2832; box(m, Math.cos(a) * 4.6, Math.sin(a) * 4.6, a, -0.25, 0.4, -0.3, 0.3, 3.0, 7.0, cream2); }       // vertical ribs
    box(m, 4.55, 0, 0, -0.1, 0.35, -0.95, 0.95, 2.5, 5.6, red); box(m, 4.5, 0, 0, -0.1, 0.4, -0.55, 0.55, 5.6, 6.2, red);                  // red door + arch (+x face)
    ringN(m, 0, 0, 6.3, 6.9, 0.5, 0.5, 8, dark, 0); box(m, 4.6, 0, 0, -0.05, 0.4, -0.45, 0.45, 6.3, 6.9, dark);                              // round black window above the door
    ringN(m, 0, 0, 7.0, 7.9, 5.2, 4.9, 16, cream, 0, cream); ringN(m, 0, 0, 7.9, 8.8, 4.0, 3.2, 16, rgb("#ece8c8"), 0, cream);                // cornice, neck
    ringN(m, 0, 0, 8.8, 10.4, 0.7, 0.55, 8, gold, 0, gold); ringN(m, 0, 0, 10.4, 12.7, 0.7, 2.5, 14, gold, 0, gold); ringN(m, 0, 0, 12.7, 13.2, 2.5, 2.3, 14, gold, 0, dark);   // gold chalice: stem, flared bowl, rim
    const slab = (P, prof, T, c1, c2) => {                                                                                                  // plate of thickness 2T with a convex side profile [[u, z], ...], faces tangential
      const n = prof.length;
      for (let k = 1; k < n - 1; k++) { m.tri(P(prof[0][0], -T, prof[0][1]), P(prof[k][0], -T, prof[k][1]), P(prof[k + 1][0], -T, prof[k + 1][1]), c1); m.tri(P(prof[0][0], T, prof[0][1]), P(prof[k + 1][0], T, prof[k + 1][1]), P(prof[k][0], T, prof[k][1]), c2); }
      for (let k = 0; k < n; k++) { const a = prof[k], b = prof[(k + 1) % n]; m.quad(P(a[0], -T, a[1]), P(b[0], -T, b[1]), P(b[0], T, b[1]), P(a[0], T, a[1]), k === 0 ? c2 : c1); }
    };
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), R = 15, P = (u, v, z) => [(R + u) * ca - v * sa, (R + u) * sa + v * ca, z];     // u radial (outward), v tangential
      box(m, ca * R, sa * R, a, -6.0, 6.0, -2.9, 2.9, 1.8, 6.0, grey, grey); box(m, ca * R, sa * R, a, -6.4, 6.4, -3.3, 3.3, 5.7, 6.6, cream, cream); box(m, ca * R, sa * R, a, -6.4, 6.4, -3.3, 3.3, 1.8, 2.5, cream, cream);   // pedestal: grey body, cream cornice + foot
      for (const sg of [-1, 1]) box(m, ca * R, sa * R, a, -5.0, 3.2, sg * 2.9, sg * 2.95, 2.9, 5.2, panel, panel);                                  // white panel on each long face
      slab(P, [[-1.4, 6.6], [5.4, 6.6], [5.0, 24], [3.7, 24], [-1.4, 13.5]], 1.0, cream, cream2);                                                   // main wedge: peak outward
      slab(P, [[-5.6, 6.6], [-1.8, 6.6], [-1.8, 10.5], [-4.7, 16.5], [-5.6, 16.5]], 0.8, cream2, cream);                                           // shorter wedge: peak inward
      for (let k = 0; k < 6; k++) for (const sg of [-1, 1]) {                                                                                      // fan-like grooves on the main face
        const z0 = 8.2 + k * 2.1; strut(m, P(-0.8, sg * 1.03, z0), P(4.4 - k * 0.12, sg * 1.03, z0 + 3.6), 0.05, 0.05, line);
      }
    }
    for (let k = 0; k < 44; k++) { const a = k / 44 * 6.2832; box(m, Math.cos(a) * 29.5, Math.sin(a) * 29.5, 0, -0.28, 0.28, -0.28, 0.28, 0, 0.95, post); }                  // bollards round the island
    for (let k = 0; k < 44; k++) {                                                                                                                // chain looped between neighbouring bollards
      const a0 = k / 44 * 6.2832, a1 = (k + 1) / 44 * 6.2832, am = (a0 + a1) / 2, r0 = 29.5;
      const A = [Math.cos(a0) * r0, Math.sin(a0) * r0, 0.85], B = [Math.cos(am) * (r0 - 0.04), Math.sin(am) * (r0 - 0.04), 0.5], C = [Math.cos(a1) * r0, Math.sin(a1) * r0, 0.85];
      strut(m, A, B, 0.045, 0.045, chain); strut(m, B, C, 0.045, 0.045, chain);
    }
    for (let k = 0; k < 48; k++) { const a = k / 48 * 6.2832; box(m, Math.cos(a) * 31.2, Math.sin(a) * 31.2, a, -0.6, 0.6, -2.0, 2.0, 0, 0.3, rgb(k % 2 ? "#f1efe8" : "#b3261e")); }   // red-and-white kerb ring
  },
  giant_swing(m) {                                                                                  // Giant Swing (Sao Chingcha): two red pillars, a cross-beam and gold finials (21 m)
    const red = rgb("#a81d1d"), gold = rgb("#d4a017");
    for (const u of [-5.6, 5.6]) { for (const v of [-1.6, 1.6]) ringN(m, u, v, 0, 21, 1.1, 0.8, 4, red, 0.7854); ringN(m, u, 0, 0, 1.2, 3.2, 2.8, 4, rgb("#cfc8b8"), 0.7854, rgb("#cfc8b8")); ringN(m, u, 0, 18.6, 21.8, 2.4, 1.6, 4, red, 0.7854); ringN(m, u, 0, 21.8, 24.5, 0.9, 0.2, 6, gold, 0); }
    box(m, 0, 0, 0, -6.4, 6.4, -0.5, 0.5, 19.2, 20.6, red); box(m, 0, 0, 0, -6.4, 6.4, -0.5, 0.5, 17.6, 18.4, rgb("#7d1414"));
  },
};
// plan-view index of every elevated deck segment (with its height at both ends): a pier of one deck must not poke through another deck that passes beneath it
function deckIndex(roads) {
  const idx = new Map(), C = 20;
  for (const r of roads) {
    if (!r.e || r.p.length < 2 || r.k === "footway" || r.k.startsWith("rail")) continue;
    const zb = DECK_Z[r.k] ?? 8, hw = (r.w || 7) / 2;
    for (let i = 0; i < r.p.length - 1; i++) {
      const sg = { id: r.id, x1: r.p[i][0], y1: r.p[i][1], x2: r.p[i + 1][0], y2: r.p[i + 1][1], za: r.zs ? r.zs[i] : zb, zb: r.zs ? r.zs[i + 1] : zb, hw };
      for (let gx = Math.floor((Math.min(sg.x1, sg.x2) - hw) / C); gx <= Math.floor((Math.max(sg.x1, sg.x2) + hw) / C); gx++) for (let gy = Math.floor((Math.min(sg.y1, sg.y2) - hw) / C); gy <= Math.floor((Math.max(sg.y1, sg.y2) + hw) / C); gy++) { const k = gx + "," + gy; if (!idx.has(k)) idx.set(k, []); idx.get(k).push(sg); }
    }
  }
  return idx;
}
function pierBlocked(idx, id, x, y, zTop, th) {                 // true if a different deck lies under (x, y) between the ground and this deck's underside
  for (const sg of idx.get(Math.floor(x / 20) + "," + Math.floor(y / 20)) || []) {
    if (sg.id === id) continue;
    const dx = sg.x2 - sg.x1, dy = sg.y2 - sg.y1, L2 = dx * dx + dy * dy; if (L2 < 0.01) continue;
    const t = Math.max(0, Math.min(1, ((x - sg.x1) * dx + (y - sg.y1) * dy) / L2)); if (Math.hypot(x - (sg.x1 + dx * t), y - (sg.y1 + dy * t)) > sg.hw + 1.5) continue;
    const z = sg.za + (sg.zb - sg.za) * t; if (z > 0.8 && z < zTop - th - 0.8) return true;
  }
  return false;
}
function addDeck(deck, piers, roofs, r, didx) {
  let pts = r.p; if (pts.length < 2) return;
  if (r.of && r.of.length === pts.length) pts = pts.map((q, i) => {                                 // of: per-vertex sideways shift (m, + = left) from tools/fix_decks.py: two decks that would overlap side by side are slid apart
    if (!r.of[i]) return q; const a = r.p[Math.max(0, i - 1)], c = r.p[Math.min(r.p.length - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1; return [q[0] - dy / l * r.of[i], q[1] + dx / l * r.of[i]];
  });
  let ZS = r.zs && r.zs.length === pts.length ? r.zs : null, WS = r.ws && r.ws.length === pts.length ? r.ws : null, sharp = false;
  for (let i = 1; i < pts.length - 1 && !sharp; i++) { const ax = pts[i][0] - pts[i - 1][0], ay = pts[i][1] - pts[i - 1][1], bx = pts[i + 1][0] - pts[i][0], by = pts[i + 1][1] - pts[i][1]; sharp = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) > 0.2; }
  if (sharp && pts.length < 400 && !r.k.startsWith("rail") && r.k !== "footway") {                  // OSM draws a curve as a few straight pieces: corner-cutting (Chaikin, twice) rounds the deck's centre-line, ends stay put so joints still meet
    for (let it = 0; it < 2; it++) {
      const np = [pts[0]], nz = ZS ? [ZS[0]] : null, nw = WS ? [WS[0]] : null, n = pts.length;
      for (let i = 0; i < n - 1; i++) for (const [f, g] of [[0.75, 0.25], [0.25, 0.75]]) {
        if ((i === 0 && g === 0.25) || (i === n - 2 && g === 0.75)) continue;                    // keep the first and last original points exactly
        np.push([pts[i][0] * f + pts[i + 1][0] * g, pts[i][1] * f + pts[i + 1][1] * g]); if (nz) nz.push(ZS[i] * f + ZS[i + 1] * g); if (nw) nw.push(WS[i] * f + WS[i + 1] * g);
      }
      np.push(pts[n - 1]); if (nz) nz.push(ZS[n - 1]); if (nw) nw.push(WS[n - 1]); pts = np; ZS = nz; WS = nw;
    }
  }
  const z = DECK_Z[r.k] ?? 8, hw = r.w / 2, foot = r.k === "footway", th = foot ? 0.55 : r.k.startsWith("rail") ? 1.5 : 1.1;
  const col = rgb(foot ? "#b9b5aa" : r.k.startsWith("rail") ? "#aeaea8" : "#8d8d89"), side = rgb(foot ? "#8f8b82" : "#74746f"), up = rgb(foot ? "#c4c0b4" : "#9c9c97");
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    const hwi = WS ? WS[i] / 2 : hw;                            // ws: per-vertex width from tools/fix_decks.py (narrowed beside a parallel deck at the same height)
    left.push([pts[i][0] + nx * hwi, pts[i][1] + ny * hwi]); right.push([pts[i][0] - nx * hwi, pts[i][1] - ny * hwi]);
  }
  let run = 0; const zs = ZS;                         // zs: per-vertex deck height (ramps down to the ground, eases between classes) from tools/fix_decks.py
  for (let i = 0; i < pts.length - 1; i++) {
    const L0 = left[i], L1 = left[i + 1], R0 = right[i], R1 = right[i + 1], za = zs ? zs[i] : z, zb = zs ? zs[i + 1] : z;
    deck.quadUp([L0[0], L0[1], za], [R0[0], R0[1], za], [R1[0], R1[1], zb], [L1[0], L1[1], zb], up);
    deck.quad([L0[0], L0[1], za - th], [L1[0], L1[1], zb - th], [L1[0], L1[1], zb], [L0[0], L0[1], za], side);
    deck.quad([R1[0], R1[1], zb - th], [R0[0], R0[1], za - th], [R0[0], R0[1], za], [R1[0], R1[1], zb], side);
    deck.quad([L0[0], L0[1], za - th], [R0[0], R0[1], za - th], [R1[0], R1[1], zb - th], [L1[0], L1[1], zb - th], col);
    if (!foot) {   // crash barrier along both edges (none on the end segment that is sunk into a trunk: r.te)
      if (!(r.te && ((i === 0 && r.te[0]) || (i === pts.length - 2 && r.te[1])))) for (const E of [[L0, L1], [R0, R1]]) deck.quad([E[0][0], E[0][1], za], [E[1][0], E[1][1], zb], [E[1][0], E[1][1], zb + 0.9], [E[0][0], E[0][1], za + 0.9], side.map(v => v * 1.1));
    } else {       // covered walkway: thin roof slab on posts
      // covered walkway (reference: Street View of the Victory Monument skywalk): pale translucent-looking roof on red steel ribs, orange railing posts
      const rz = z + 2.9, red = rgb("#c4423a"), orange = rgb("#d2693f");
      roofs.quadUp([L0[0], L0[1], rz], [R0[0], R0[1], rz], [R1[0], R1[1], rz], [L1[0], L1[1], rz], rgb("#e3e6e8"));
      roofs.quad([L0[0], L0[1], rz - 0.25], [L1[0], L1[1], rz - 0.25], [L1[0], L1[1], rz], [L0[0], L0[1], rz], red);
      for (const E of [[L0, L1], [R0, R1]]) deck.quad([E[0][0], E[0][1], z], [E[1][0], E[1][1], z], [E[1][0], E[1][1], z + 1.1], [E[0][0], E[0][1], z + 1.1], orange);
    }
    run += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (run > (foot ? 18 : 28)) {
      run = 0; const m = pts[i + 1], w = foot ? 0.3 : r.k.startsWith("rail") ? 0.9 : r.k.startsWith("motorway") ? 1.5 : 1.0;
      if ((zs ? zs[i + 1] : z) - th > 0.4 && !(didx && pierBlocked(didx, r.id, m[0], m[1], zs ? zs[i + 1] : z, th))) box(piers, m[0], m[1], 0, -w, w, -w, w, 0, (zs ? zs[i + 1] : z) - th, col, side);
    }
  }
  if (r.fe) {    // an end that touches no other road (tools/fix_decks.py): prop it on a pier so it does not hang in mid air
    for (const [flag, i] of [[r.fe[0], 0], [r.fe[1], pts.length - 1]]) {
      const zz = zs ? zs[i] : z, m = pts[i], w = r.k.startsWith("motorway") ? 1.5 : 1.0;
      if (flag && zz - th > 0.4 && !(didx && pierBlocked(didx, r.id, m[0], m[1], zz, th))) box(piers, m[0], m[1], 0, -w, w, -w, w, 0, zz - th, col, side);
    }
  }
  if (!foot) {   // end caps: close the open tube at both ends (both windings, so the cap shows whichever way the mesh culls)
    for (const i of [0, pts.length - 1]) {
      const za = zs ? zs[i] : z, A = left[i], B = right[i];
      deck.quad([A[0], A[1], za - th], [B[0], B[1], za - th], [B[0], B[1], za], [A[0], A[1], za], side);
      deck.quad([A[0], A[1], za], [B[0], B[1], za], [B[0], B[1], za - th], [A[0], A[1], za - th], side);
    }
  }
}

// ---- street-level permanent / semi-permanent structures: bus shelters, shop awnings, street lamps, utility poles with wires ----------------------------
// Reference (looked at, not traced): Street View of Phaya Thai / Ratchawithi roads and a side soi -- green/white curved bus-shelter roofs over tiled pavement with yellow
// tactile strips, single-arm lamp posts, striped shop awnings, concrete poles with many wires. Positions come from OSM; shapes are generic.
const AWNING = [["#f3f1ea", "#2b6cb0"], ["#f3f1ea", "#c0392b"], ["#f4e6b8", "#2f7d4f"], ["#e9e9e5", "#59636b"], ["#f3f1ea", "#b8741a"]];
function outFacing(m, a, b, c, d, col, nx, ny) {              // quad with its normal flipped, if needed, to look along (nx, ny) -- vertical awning valances
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  if (n[0] * nx + n[1] * ny >= 0) m.quad(a, b, c, d, col); else m.quad(a, d, c, b, col);
}
function addAwning(m, sh, id) {
  const R = rng(id * 31 + 7), pal = AWNING[Math.floor(R() * AWNING.length)], tx = -sh.ny, ty = sh.nx, w = sh.w, proj = 1.3, z1 = 3.5, z0 = 2.8, n = Math.max(2, Math.round(w / 0.5));
  const P = (u, out, z) => [sh.x + tx * u + sh.nx * out, sh.y + ty * u + sh.ny * out, z];
  for (let i = 0; i < n; i++) {
    const u0 = -w / 2 + (w * i) / n, u1 = -w / 2 + (w * (i + 1)) / n, col = rgb(pal[i % 2]);
    m.up(P(u0, 0, z1), P(u1, 0, z1), P(u1, proj, z0), col); m.up(P(u0, 0, z1), P(u1, proj, z0), P(u0, proj, z0), col);
    outFacing(m, P(u0, proj, z0), P(u1, proj, z0), P(u1, proj, z0 - 0.3), P(u0, proj, z0 - 0.3), col, sh.nx, sh.ny);
  }
}
function addBusStop(m, b, id) {
  const ca = Math.cos(b.a), sa = Math.sin(b.a), S = b.side, away = [-sa * S, ca * S];            // direction from the road towards the stop
  const cx = b.x + away[0] * 1.2, cy = b.y + away[1] * 1.2, steel = rgb("#8a9096"), post = (u, v, h) => box(m, cx, cy, b.a, u - 0.06, u + 0.06, v - 0.06, v + 0.06, 0, h, steel);
  box(m, b.x, b.y, b.a, -3.6, 3.6, -S * 0.5 - 0.2, -S * 0.5 + 0.2, 0.02, 0.07, rgb("#d9b43a"));    // yellow tactile strip along the kerb
  // blue BMTA-style sign on a pole beside the stop
  post(-4.1, -S * 1.6, 3.2); box(m, cx, cy, b.a, -4.35, -3.85, -S * 1.6 - 0.04, -S * 1.6 + 0.04, 2.3, 3.2, rgb("#1d5fa7"));
  if (!b.shelter) return;
  const L = 3.5, D = 1.2, zr = 2.7, rise = 0.55, green = rgb("#46a36a"), white = rgb("#f1f3f2"), P = (u, v, z) => [cx + u * ca - v * sa, cy + u * sa + v * ca, z];
  for (const u of [-L, L]) for (const v of [-D, D]) post(u, v, zr);
  box(m, cx, cy, b.a, -L, L, S * D - 0.04, S * D + 0.04, 0.9, zr, rgb("#b9c6cf"));                    // back panel (glazed, stylised)
  box(m, cx, cy, b.a, -1.4, 1.4, S * (D - 0.55), S * (D - 0.05), 0.4, 0.5, rgb("#9c8a6a"));            // bench
  const nu = 6, nv = 6;                                                                                   // barrel roof, green with a white edge strip
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u0 = -L - 0.3 + ((2 * L + 0.6) * i) / nu, u1 = -L - 0.3 + ((2 * L + 0.6) * (i + 1)) / nu, v0 = -D - 0.3 + ((2 * D + 0.6) * j) / nv, v1 = -D - 0.3 + ((2 * D + 0.6) * (j + 1)) / nv;
    const zz = (v) => zr + rise * Math.cos((v / (D + 0.3)) * (Math.PI / 2)), col = (j === 0 || j === nv - 1) ? white : green;
    m.quadUp(P(u0, v0, zz(v0)), P(u1, v0, zz(v0)), P(u1, v1, zz(v1)), P(u0, v1, zz(v1)), col);
  }
}
function addLamp(m, x, y, towardRoad, id) {                    // single-arm street lamp: pole + arm over the carriageway + lamp head
  const steel = rgb("#8f959a"), h = 9, ax = towardRoad[0], ay = towardRoad[1], R = rng(id);
  for (let i = 0; i < 8; i++) { const a0 = i / 8 * Math.PI * 2, a1 = (i + 1) / 8 * Math.PI * 2; m.quad([x + Math.cos(a0) * 0.13, y + Math.sin(a0) * 0.13, 0], [x + Math.cos(a1) * 0.13, y + Math.sin(a1) * 0.13, 0], [x + Math.cos(a1) * 0.08, y + Math.sin(a1) * 0.08, h], [x + Math.cos(a0) * 0.08, y + Math.sin(a0) * 0.08, h], steel.map(v => v * (0.9 + 0.2 * Math.cos(a0)))); }
  const ang = Math.atan2(ay, ax); box(m, x + ax, y + ay, ang, -1.1, 1.1, -0.05, 0.05, h - 0.1, h + 0.05, steel);
  box(m, x + ax * 2.0, y + ay * 2.0, ang, -0.45, 0.45, -0.17, 0.17, h - 0.28, h - 0.05, rgb("#d8d6c8"));
}
function addUtility(m, wires, pts, id) {                       // concrete poles; wires sag between consecutive poles
  const conc = rgb("#b5b2a8"); let prev = null;
  for (const [x, y] of pts) {
    box(m, x, y, 0, -0.14, 0.14, -0.14, 0.14, 0, 8.2, conc); box(m, x, y, 0, -0.9, 0.9, -0.05, 0.05, 7.4, 7.55, rgb("#6f6b60"));
    if (prev) for (const dz of [0, -0.45, -0.9]) {
      const z0 = 7.5 + dz, N = 4; let ax = prev[0], ay = prev[1];
      for (let k = 1; k <= N; k++) { const t = k / N, bx = prev[0] + (x - prev[0]) * t, by = prev[1] + (y - prev[1]) * t, sag = 4 * 0.55 * t * (1 - t), bz = z0 - sag, t0 = (k - 1) / N, az = z0 - 4 * 0.55 * t0 * (1 - t0);
        wires.push(ax, -ay, az, bx, -by, bz); ax = bx; ay = by; }
    }
    prev = [x, y];
  }
}
async function streetFurniture(S, d, tick) {
  const lampRoads = new Set(["primary", "secondary", "trunk", "tertiary"]), poleRoads = new Set(["residential", "unclassified", "tertiary", "living_street"]);
  const bld = d.buildings.filter(b => !b.part).map(b => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const v of b.p) { x0 = Math.min(x0, v[0]); y0 = Math.min(y0, v[1]); x1 = Math.max(x1, v[0]); y1 = Math.max(y1, v[1]); } return { p: b.p, x0, y0, x1, y1 }; });
  const blocked = (x, y) => bld.some(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && inPoly(x, y, b.p));
  const R = d.bbox, kx = 111320 * Math.cos(d.origin[1] * Math.PI / 180), ky = 110574, ext = [(R[0] - d.origin[0]) * kx, (R[1] - d.origin[1]) * ky, (R[2] - d.origin[0]) * kx, (R[3] - d.origin[1]) * ky];
  const lamps = [], poles = [];
  let nL = 0, nP = 0, side = 1;
  for (const r of d.roads) {
    if (r.e || r.p.length < 2) continue; await tick();
    const lamp = lampRoads.has(r.k), pole = poleRoads.has(r.k); if (!lamp && !pole) continue;
    const off = lamp ? (r.k === "primary" || r.k === "trunk" ? 7.5 : 5.5) : 3.2, step = lamp ? 36 : 30; let run = step / 2, chain = [];
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, y1] = r.p[i], [x2, y2] = r.p[i + 1], L = Math.hypot(x2 - x1, y2 - y1); if (L < 0.5) continue;
      const dx = (x2 - x1) / L, dy = (y2 - y1) / L, nx = -dy, ny = dx; let t = run;
      while (t <= L) {
        const cx = x1 + dx * t, cy = y1 + dy * t, sx = side, px = cx + nx * off * sx, py = cy + ny * off * sx;
        if (px > ext[0] + 5 && px < ext[2] - 5 && py > ext[1] + 5 && py < ext[3] - 5 && !blocked(px, py)) {
          if (lamp && nL < 420) { lamps.push([px, py, [-nx * sx, -ny * sx]]); nL++; side = -side; }
          if (pole && nP < 520) { chain.push([px, py]); nP++; }
        }
        t += step;
      }
      run = t - L;
    }
    if (pole && chain.length) poles.push(chain);
  }
  for (const [i, l] of lamps.entries()) { addLamp(S.detail, l[0], l[1], l[2], i + 1); await tick(); }
  for (const [i, c] of poles.entries()) { addUtility(S.detail, S.wires, c, i + 1); await tick(); }
  for (const [i, b] of (d.bus || []).entries()) { addBusStop(S.detail, b, i + 1); await tick(); }
  for (const [i, sh] of (d.shops || []).entries()) { addAwning(S.detail, sh, i + 1); await tick(); }
}

// ---- traffic signals: a mast-arm pole on the left kerb of every approach (Thai traffic keeps left) with two vertical 3-lens heads facing the driver, a zebra crossing ---
// Positions/approaches come from OSM highway=traffic_signals plus junctions checked on Street View (tools/districts/*.json "signals_extra"). Phases are a visual
// stand-in (40 s cycle, the two road axes alternate), NOT the real signal plan.
const SIG_CYCLE = 40;
const lensState = (g, t) => { const u = (g === 0 ? t : t + 20) % SIG_CYCLE; return u < 15 ? 2 : u < 18 ? 1 : 0; };        // 0 red, 1 amber, 2 green
// nearest drivable road segment to (x, y): {d, a (segment angle), w (road width)}; footways, rails and decks are ignored so a pole is never put on a skywalk
function nearRoad(roads, x, y) {
  let best = null;
  for (const r of roads) {
    if (r.e || r.k === "footway" || r.k.startsWith("rail") || r.p.length < 2) continue;
    if (r._len === undefined) r._len = r.p.reduce((acc, q, i) => i ? acc + Math.hypot(q[0] - r.p[i - 1][0], q[1] - r.p[i - 1][1]) : 0, 0);
    if (/วงเวียน|roundabout/i.test(r.n || "") || r._len < 30) continue;                              // roundabout rings (OSM splits them into 10-15 m ways) and stubs are not approaches: the pole belongs on the leg that feeds them
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, y1] = r.p[i], [x2, y2] = r.p[i + 1], dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy; if (L2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)), d = Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t));
      if (!best || d < best.d) best = { d, a: Math.atan2(dy, dx), w: r.w || 7, cx: x1 + dx * t, cy: y1 + dy * t };
    }
  }
  return best;
}
function addSignal(S, sg, id, roads) {
  const set = id % 2, steel = rgb("#6d7378"), body = rgb("#2b2d2f"), white = rgb("#eeeeea");
  const placed = [];
  for (let th of sg.a) {
    let q = null;
    if (roads && roads.length) {                                                                   // walk out along this approach and take the first carriageway that RUNS along it (a ring road or cross street crosses the ray at a steep angle and is skipped)
      for (let dist = 7; dist <= 48 && !q; dist += 3) {
        const c = nearRoad(roads, sg.x + Math.cos(th) * dist, sg.y + Math.sin(th) * dist);
        if (c && c.d <= 3.5 && Math.abs(Math.cos(c.a - th)) >= 0.8) q = c;
      }
    }
    if (roads && roads.length) {
      if (!q) continue;                                                                              // no carriageway runs along this approach (wrong guess): no pole
      let a = q.a; if (Math.cos(a) * Math.cos(th) + Math.sin(a) * Math.sin(th) < 0) a += Math.PI; th = a;   // aim the heads along the road that is really there, away from the node
    }
    const g = ((Math.round(th / (Math.PI / 2)) % 2) + 2) % 2, cs = Math.cos(th), sn = Math.sin(th), lx = Math.cos(th - Math.PI / 2), ly = Math.sin(th - Math.PI / 2);        // leg direction (away from the node) and its left side
    const off = q ? q.w / 2 + 0.9 : 5.8, bx = q ? q.cx : sg.x + cs * 9, by = q ? q.cy : sg.y + sn * 9;
    const px = bx + lx * off, py = by + ly * off, psi = th + Math.PI / 2; 
    if (placed.some(o => Math.hypot(o[0] - px, o[1] - py) < 4 && Math.abs(Math.sin(o[2] - th)) < 0.3)) continue; placed.push([px, py, th]);          // two approaches that snapped to the same carriageway get one pole
                                                                       // pole on the left kerb, 9 m before the junction
    for (let i = 0; i < 8; i++) { const a0 = i / 8 * Math.PI * 2, a1 = (i + 1) / 8 * Math.PI * 2; S.detail.quad([px + Math.cos(a0) * 0.14, py + Math.sin(a0) * 0.14, 0], [px + Math.cos(a1) * 0.14, py + Math.sin(a1) * 0.14, 0], [px + Math.cos(a1) * 0.1, py + Math.sin(a1) * 0.1, 6.0], [px + Math.cos(a0) * 0.1, py + Math.sin(a0) * 0.1, 6.0], steel.map(v => v * (0.9 + 0.2 * Math.cos(a0)))); }
    box(S.detail, px, py, psi, 0, 5.4, -0.06, 0.06, 5.85, 6.0, steel);                                                    // mast arm over the carriageway
    for (const u of [2.4, 4.8]) {
      const hx = px + Math.cos(psi) * u, hy = py + Math.sin(psi) * u;
      box(S.detail, hx, hy, th, -0.2, 0.2, -0.24, 0.24, 4.35, 5.75, body);                                                // housing, front face towards the approaching driver
      [[5.2, 0], [4.88, 1], [4.55, 2]].forEach(([z, c]) => box(S.lens[set][g][c], hx, hy, th, 0.2, 0.27, -0.13, 0.13, z, z + 0.26, [1, 1, 1]));          // red / amber / green lenses
    }
    box(S.detail, px, py, th, -0.2, 0.2, -0.2, 0.2, 2.2, 3.5, body); box(S.lens[set][g][0], px, py, th, 0.2, 0.26, -0.1, 0.1, 3.05, 3.3, [1, 1, 1]); box(S.lens[set][g][2], px, py, th, 0.2, 0.26, -0.1, 0.1, 2.4, 2.65, [1, 1, 1]);   // pedestrian head
    { const kk = q ? Math.max(3, Math.min(7, Math.floor(q.w / 1.9))) : 4, zx = bx - cs * 2.5, zy = by - sn * 2.5;                                  // zebra crossing: centred on the carriageway the pole stands on
      for (let k = -kk; k <= kk; k++) box(S.detail, zx + Math.cos(th + Math.PI / 2) * k * 0.95, zy + Math.sin(th + Math.PI / 2) * k * 0.95, th, -1.6, 1.6, -0.24, 0.24, 0.05, 0.09, white); }       // zebra crossing
  }
}

// ---- BTS stations: concourse over the road, platform on the viaduct, barrel-vault canopy -----------------------------------------------------
function buildStation(S, st) {
  const a = st.a, cx = st.x, cy = st.y, ca = Math.cos(a), sa = Math.sin(a), P = (u, v, z) => [cx + u * ca - v * sa, cy + u * sa + v * ca, z];
  const conc = rgb("#b9b9b3"), dark = rgb("#8d8f8d"), glass = rgb("#6e8fa3"), green = rgb("#2f8f5b"), canopy = rgb("#d3d7da"), zp = 12, L = 56, hw = 7.5;
  box(S.extra, cx, cy, a, -L, L, -hw, hw, zp - 1.5, zp - 0.2, conc, rgb("#c8c8c2"));               // platform slab (wider than the viaduct)
  box(S.extra, cx, cy, a, -30, 30, -hw - 1.2, hw + 1.2, 5.2, 7.0, dark, rgb("#a8aaa8"));              // concourse over the road
  for (const u of [-26, -9, 9, 26]) for (const v of [-hw, hw]) box(S.extra, cx, cy, a, u - 0.5, u + 0.5, v - 0.5, v + 0.5, 0, 5.2, conc);
  box(S.extra, cx, cy, a, -30, 30, -hw - 1.2, -hw - 1.1, 3.6, 7.0, glass);                           // glazed fascia (stylised)
  box(S.extra, cx, cy, a, -30, 30, hw + 1.1, hw + 1.2, 3.6, 7.0, glass);
  box(S.extra, cx, cy, a, -30, 30, -hw - 1.25, -hw - 1.2, 5.6, 6.6, green);                           // BTS green sign band
  box(S.extra, cx, cy, a, -30, 30, hw + 1.2, hw + 1.25, 5.6, 6.6, green);
  const seg = 14, rise = 4.6, zb = zp + 0.1;                                                          // barrel-vault canopy along the platform
  for (let k = 0; k < seg; k++) {
    const u0 = -L + (k / seg) * 2 * L, u1 = -L + ((k + 1) / seg) * 2 * L;
    for (let j = 0; j < 8; j++) {
      const t0 = -Math.PI / 2 + (j / 8) * Math.PI, t1 = -Math.PI / 2 + ((j + 1) / 8) * Math.PI, v0 = hw * Math.sin(t0), v1 = hw * Math.sin(t1), h0 = zb + 3 + rise * Math.cos(t0), h1 = zb + 3 + rise * Math.cos(t1);
      S.canopy.quadUp(P(u0, v0, h0), P(u1, v0, h0), P(u1, v1, h1), P(u0, v1, h1), canopy.map(v => v * (0.9 + 0.1 * Math.cos(t0 * 2))));
    }
  }
  for (const u of [-L, -L / 2, 0, L / 2, L]) for (const v of [-hw, hw]) box(S.extra, cx, cy, a, u - 0.25, u + 0.25, v - 0.25, v + 0.25, zb, zb + 3.4, dark);   // canopy posts
}

// ---- hand-modelled landmarks --------------------------------------------------------------------------------------------------------------
function cyl(m, x, y, z0, z1, r0, r1, col, seg = 24) {
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2, s = 0.9 + 0.1 * Math.cos(a - 0.8), cc = col.map(v => v * s);
    m.quad([x + Math.cos(a) * r0, y + Math.sin(a) * r0, z0], [x + Math.cos(b) * r0, y + Math.sin(b) * r0, z0], [x + Math.cos(b) * r1, y + Math.sin(b) * r1, z1], [x + Math.cos(a) * r1, y + Math.sin(a) * r1, z1], cc);
    if (r1 > 0.01) m.up([x, y, z1], [x + Math.cos(a) * r1, y + Math.sin(a) * r1, z1], [x + Math.cos(b) * r1, y + Math.sin(b) * r1, z1], col.map(v => v * 1.05));
  }
}
function prism4(m, x, y, z0, z1, w0, w1, rot, col) {                           // square tapered column (w = side length, circumradius = w / sqrt2)
  const pt = (w, z, k) => { const a = rot + Math.PI / 4 + k * Math.PI / 2, r = w * Math.SQRT1_2; return [x + Math.cos(a) * r, y + Math.sin(a) * r, z]; };
  for (let k = 0; k < 4; k++) { const s = 0.82 + 0.18 * (k % 2 ? 1 : 0.7); m.quad(pt(w0, z0, k), pt(w0, z0, k + 1), pt(w1, z1, k + 1), pt(w1, z1, k), col.map(v => v * s)); }
  if (w1 > 0.01) m.quadUp(pt(w1, z1, 0), pt(w1, z1, 1), pt(w1, z1, 2), pt(w1, z1, 3), col);
}
function figure(m, x, y, z, h, col, lean = 0) {                                  // simple standing figure: legs, torso, head, rifle
  cyl(m, x, y, z, z + h * 0.5, h * 0.11, h * 0.09, col, 6); cyl(m, x, y, z + h * 0.5, z + h * 0.82, h * 0.13, h * 0.1, col, 6); cyl(m, x, y, z + h * 0.82, z + h * 0.97, h * 0.085, h * 0.07, col, 6);
  cyl(m, x + h * 0.18, y + lean, z + h * 0.15, z + h * 1.05, h * 0.025, h * 0.02, col.map(v => v * 0.8), 4);
}
function buildMonument(L) {
  const m = new Mesh3(), bronze = new Mesh3(), x0 = L.x || 0, y0 = L.y || 0;
  const stone = rgb("#cfc7b6"), stone2 = rgb("#bdb5a4"), stoneD = rgb("#a89f8d"), bz = rgb("#6b5a3c");
  cyl(m, x0, y0, 0.25, 0.85, 12.5, 12.0, stone2, 40); cyl(m, x0, y0, 0.85, 1.6, 10.5, 10.0, stone, 40); cyl(m, x0, y0, 1.6, 2.4, 8.6, 8.2, stone2, 40);   // stepped plinth
  cyl(m, x0, y0, 2.4, 4.2, 6.4, 6.4, stoneD, 5);                                                                                           // pentagonal drum
  prism4(m, x0, y0, 4.2, 12, 6.6, 5.0, Math.PI / 4, stone);                                                                                // podium under the shaft
  prism4(m, x0, y0, 12, 20, 4.6, 3.8, Math.PI / 4, stone); prism4(m, x0, y0, 20, 28, 3.7, 3.0, Math.PI / 4, stoneD);                         // shaft in stepped lifts
  prism4(m, x0, y0, 28, 38, 2.9, 2.2, Math.PI / 4, stone); prism4(m, x0, y0, 38, 46, 2.1, 1.5, Math.PI / 4, stoneD);
  prism4(m, x0, y0, 46, 50.5, 1.5, 0.05, Math.PI / 4, stone2);                                                                             // pointed top
  for (let i = 0; i < 5; i++) {                                                                                                            // five statue groups on the drum
    const a = (i / 5) * Math.PI * 2 + 0.3, r = 8.3, gx = x0 + Math.cos(a) * r, gy = y0 + Math.sin(a) * r;
    cyl(bronze, gx, gy, 2.4, 3.6, 2.7, 2.3, bz, 14);                                                                                       // pedestal
    for (let f = 0; f < 4; f++) { const fa = a + (f - 1.5) * 0.55; figure(bronze, gx + Math.cos(fa) * 1.1, gy + Math.sin(fa) * 1.1, 3.6, 3.6 - (f % 2) * 0.5, bz, (f - 1.5) * 0.15); }
  }
  return { stone: m, bronze };
}

// ---- glTF landmark models (made in Blender: tools/blender/*.py) ---------------------------------------------------------------------------------------
// glTF is right-handed, Y up, metres. Our scene is x east, y SOUTH, z up (y mirrored, see Mesh3.tri), so geometry is baked through
//   P = translate(x, -y, z) * swap(y<->z) * scale * rotateY(-heading) * nodeWorldMatrix
// (the swap is a mirror, like the y flip of Mesh3, so triangle winding stays front-facing without any extra handling).
async function loadModel(m) {
  const { GLTFLoader } = await import("/vendor/three-addons/loaders/GLTFLoader.js");
  const gltf = await new GLTFLoader().loadAsync(m.url);
  gltf.scene.updateMatrixWorld(true);
  const swap = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1), s = m.scale || 1;
  const T = new THREE.Matrix4().makeTranslation(m.x || 0, -(m.y || 0), m.z || 0), R = new THREE.Matrix4().makeRotationY(-(m.rot || 0) * Math.PI / 180), S = new THREE.Matrix4().makeScale(s, s, s);
  const out = new THREE.Group();
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone(); geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(T, swap).multiply(S).multiply(R).multiply(o.matrixWorld));
    const mesh = new THREE.Mesh(geo, o.material); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; out.add(mesh);
  });
  return out;
}

// ---- layer -------------------------------------------------------------------------------------------------------------------------------
export function installLandmarks(map, opts = {}) {
  const maplibregl = window.maplibregl, state = { on: opts.on !== false, shadows: opts.shadows !== false, loaded: {} };
  const camera = new THREE.Camera();
  const wallMats = {}, wallMat = (key) => wallMats[key] || (wallMats[key] = (() => {                // textures are drawn on first use (only the facade variants a district really needs)
    const [sp, v] = key.split("#"), wk = sp.endsWith("_w"), style = sp.replace("_w", "");
    return new THREE.MeshLambertMaterial({ vertexColors: true, map: drawTile(style, wk, +v || 0), side: THREE.DoubleSide });
  })());
  let roofMat = null, tileMat = null; const signMats = {}, SIGN_TONES = ["#12395f", "#5b1a1a", "#14472b", "#3a2a61", "#1f2933", "#6a3a00"];
  const roofMaterial = () => roofMat || (roofMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: drawRoofTex("flat"), side: THREE.DoubleSide })), tileMaterial = () => tileMat || (tileMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: drawRoofTex("tile"), side: THREE.DoubleSide }));
  const signMat = (name) => signMats[name] || (signMats[name] = new THREE.MeshBasicMaterial({ map: signTexture(name, SIGN_TONES[[...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % SIGN_TONES.length]), side: THREE.DoubleSide, toneMapped: false }));
  const matFlat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  let renderer = null;
  const timing = { frames: 0, ms: 0, calls: 0, tris: 0, drawn: 0, culled: 0 }, buildMs = {}, blockMs = {};
  const LIT = [0xff2b22, 0xffb300, 0x22d46b], DIM = [0x330a08, 0x332400, 0x07260f], lensMat = [0, 1].map(() => [0, 1].map(() => [0, 1, 2].map(c => new THREE.MeshBasicMaterial({ color: DIM[c], side: THREE.DoubleSide }))));
  let lensSig = "";
  function nearLoaded() { const c = map.getCenter(), r = reachM(map.getZoom()); return Object.values(state.loaded).some(L => distM([c.lng, c.lat], L.c) <= r); }
  function updateLenses() {                                                                // returns true only when a lamp changed colour
    const t = performance.now() / 1000; let sig = "";
    for (let set = 0; set < 2; set++) for (let g = 0; g < 2; g++) { const st = lensState(g, t + set * 11); sig += st; for (let c = 0; c < 3; c++) lensMat[set][g][c].color.setHex(st === c ? LIT[c] : DIM[c]); }
    const changed = sig !== lensSig; lensSig = sig; return changed;
  }
  setInterval(() => { if (state.on && !document.hidden && map.getZoom() >= DETAIL_Z && nearLoaded() && updateLenses()) map.triggerRepaint(); }, 1000);   // signals only matter zoomed in; no repaint unless a light changes
  const SUN = new THREE.Vector3(-0.6, 0.4, 0.72).normalize();       // scene frame: x east, y SOUTH, z up -> from the south-west, ~46 deg high (late afternoon)

  let loadedRev = 0;                                                                     // bumps whenever a district finishes loading (incident props re-orient to the roads then)
  async function loadDistrict(id) {
    if (state.loaded[id]) return; const t0 = performance.now();
    const d = await fetch(`/landmarks/${id}.json`).then(r => { if (!r.ok) throw new Error(id + " " + r.status); return r.json(); });
    const S = { walls: {}, roofs: new Mesh3(), roofsTile: new Mesh3(), extra: new Mesh3(), deck: new Mesh3(), piers: new Mesh3(), canopy: new Mesh3(), signs: {} };
    S.wm = (k) => S.walls[k] || (S.walls[k] = new Mesh3()); S.signMesh = (k) => S.signs[k] || (S.signs[k] = new Mesh3());
    S.shared = sharedEdges(d.buildings);
    S.didx = deckIndex(d.roads);
  S.old = d.buildings.filter(b => b.tp).length >= 8;                         // old-town tile (many temples): low shophouses get plaster walls + red pitched roofs
    const areaB = (bb) => areaOf(bb.p), cand = d.buildings.filter(bb => bb.n && !bb.cov && !bb.part && (bb.h >= 55 || (bb.k === "mall" && areaB(bb) >= 2500) || (bb.k === "hotel" && bb.h >= 45)));
    cand.sort((x, y) => (y.h + areaB(y) / 200) - (x.h + areaB(x) / 200)); S.notable = new Set(); const seenN = new Set();       // at most 24 named landmarks per district
    for (const bb of cand) { if (seenN.has(bb.n)) continue; seenN.add(bb.n); S.notable.add(bb.id); if (S.notable.size >= 24) break; }
    S.trees = new Mesh3(); S.detail = new Mesh3(); S.wires = []; S.lens = [0, 1].map(() => [0, 1].map(() => [new Mesh3(), new Mesh3(), new Mesh3()]));
    // Building a district costs 300-500 ms of pure JS. Doing it in one go froze the page (and the driving view) when entering a new district, so the work is sliced:
    // after ~8 ms it hands the thread back to the browser (setTimeout 0) before continuing.
    let sliceT = performance.now(), maxBlock = 0; const tick = async () => { const el = performance.now() - sliceT; if (el > 8) { maxBlock = Math.max(maxBlock, el); await new Promise(r => setTimeout(r, 0)); sliceT = performance.now(); } };
    for (const b of d.buildings) { addBuilding(S, b); await tick(); }
    for (const t of d.trees || []) addTree(S.trees, t);
    for (const r of d.roads) if (r.e) { addDeck(S.deck, S.piers, S.roofs, r, S.didx); await tick(); }
    for (const st of d.stations || []) buildStation(S, st);
    await tick(); await streetFurniture(S, d, tick); await tick();
    for (const [i, sg] of (d.signals || []).entries()) { addSignal(S, sg, i, d.roads); await tick(); }
    // Scene is in plain metres (so shadow-map maths is well conditioned); the projection matrix below carries the metre -> Mercator scale.
    const scene = new THREE.Scene(), g = new THREE.Group(); scene.add(g);
    const sky = new THREE.HemisphereLight(0xeef3ff, 0xc2b8a3, 2.6); sky.position.set(0, 0, 1); scene.add(sky);              // our "up" is +Z; intensities ~pi x legacy (r155+ physical lights)
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2); sun.position.copy(SUN).multiplyScalar(700); sun.target.position.set(0, 0, 0); scene.add(sun, sun.target);
    sun.castShadow = true; sun.shadow.mapSize.set(d.grid ? 1024 : 2048, d.grid ? 1024 : 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6; sun.shadow.radius = 2;
    const sc = sun.shadow.camera; sc.left = -520; sc.right = 520; sc.top = 520; sc.bottom = -520; sc.near = 50; sc.far = 1600; sc.updateProjectionMatrix();
    const gDetail = new THREE.Group(); g.add(gDetail);                                                    // everything that is too small to matter when zoomed out
    const mk = (m, mat, shadow = true, uv = false, grp = g) => { if (m.empty) return; const o = new THREE.Mesh(m.geometry(uv), mat); o.frustumCulled = false; o.castShadow = shadow; o.receiveShadow = true; grp.add(o); };
    for (const [k, m] of Object.entries(S.walls)) { mk(m, wallMat(k), true, true); await tick(); }
    const gNotable = new THREE.Group(); g.add(gNotable); for (const [nm, m] of Object.entries(S.signs)) { mk(m, signMat(nm), false, true, gNotable); await tick(); }
    if (S.wires.length) { const wg = new THREE.BufferGeometry(); wg.setAttribute("position", new THREE.Float32BufferAttribute(S.wires, 3)); const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x2a2a2a })); wl.frustumCulled = false; gDetail.add(wl); }
    for (let set = 0; set < 2; set++) for (let gp = 0; gp < 2; gp++) for (let c = 0; c < 3; c++) mk(S.lens[set][gp][c], lensMat[set][gp][c], false, false, gDetail);
    mk(S.trees, matFlat, false, false, gDetail); await tick(); mk(S.detail, matFlat, false, false, gDetail); await tick();
    mk(S.roofs, roofMaterial(), true, true); await tick(); mk(S.roofsTile, tileMaterial(), true, true); await tick(); mk(S.extra, matFlat); mk(S.deck, matFlat); mk(S.piers, matFlat); mk(S.canopy, matFlat);
    const replaced = new Set();                                                       // hand-made glTF models; a model with "replaces" stands in for a procedural landmark
    for (const m of d.models || []) {
      try { g.add(await loadModel(m)); if (m.replaces) replaced.add(m.replaces); } catch (e) { console.warn("landmarks: model", m.url, e.message); }          // on failure the procedural version stays
    }
    for (const L of d.landmarks) if (LM[L.type]) {                                                  // hand-built landmark: model local frame -> district metres (rotation about z, y north-up like the data)
      const c = Math.cos(L.rot || 0), sn = Math.sin(L.rot || 0), mm = new XMesh3((v) => [L.x + v[0] * c - v[1] * sn, L.y + v[0] * sn + v[1] * c, v[2] + (L.z || 0)]);
      LM[L.type](mm, L); mk(mm, matFlat, true, false);
    }
    for (const L of d.landmarks) if (L.type === "monument" && !replaced.has("monument")) { const mm = buildMonument(L); mk(mm.stone, matFlat); mk(mm.bronze, matFlat); }
    // Shadow catcher on the street. Built with Mesh3 (not PlaneGeometry): our scene has y mirrored, so only Mesh3's winding is seen as front-facing.
    const gm = new Mesh3(); gm.quadUp([-750, -750, 0.03], [750, -750, 0.03], [750, 750, 0.03], [-750, 750, 0.03], [1, 1, 1]);
    const ground = new THREE.Mesh(gm.geometry(), new THREE.ShadowMaterial({ opacity: 0.34, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    ground.frustumCulled = false; ground.receiveShadow = true; g.add(ground);
    const mc = maplibregl.MercatorCoordinate.fromLngLat({ lng: d.origin[0], lat: d.origin[1] }, 0), sc1 = mc.meterInMercatorCoordinateUnits();
    const M = new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z).multiply(new THREE.Matrix4().makeScale(sc1, sc1, sc1));
    const kxl = 111320 * Math.cos(d.origin[1] * Math.PI / 180), bb = d.bbox, zmax = d.landmarks && d.landmarks.length ? 340 : Math.min(340, d.buildings.reduce((m, b) => Math.max(m, b.h || 0), 0) + 15);
    const cullPts = []; for (const xx of [(bb[0] - d.origin[0]) * kxl - 60, (bb[2] - d.origin[0]) * kxl + 60]) for (const yy of [-(bb[1] - d.origin[1]) * 110574 + 60, -(bb[3] - d.origin[1]) * 110574 - 60]) for (const zz of [0, zmax]) cullPts.push(new THREE.Vector4(xx, yy, zz, 1));      // 8 corners of the district box in scene metres (y mirrored)
    state.loaded[id] = { d, scene, M, sun, dirty: true, mc, detail: gDetail, notable: gNotable, c: DISTRICT_INFO[id].c, cullPts }; buildMs[id] = Math.round(performance.now() - t0); blockMs[id] = Math.round(maxBlock);
    loadedRev++; map.triggerRepaint();
  }

  // Base map 3D buildings: off everywhere while ours is on (flat footprints stay). Restored when the layer is switched off.
  function setBase3d() {
    for (const id of ["building-3d"]) if (map.getLayer(id)) { try { map.setLayoutProperty(id, "visibility", state.on ? "none" : "visible"); } catch (e) { /* ignore */ } }
  }

  // ---- live incidents drawn as roadside props: cones, a striped barrier, a blinking beacon (+ a stopped car when serious) and a faint light beam so the spot is findable from afar.
  // Fed by the page (iTIC events, the what-if point). Everything is a handful of tiny meshes, drawn only near the view; one repaint timer drives the blink.
  const incSrc = {}, incs = new Map(); let incSig = "", incTimer = 0, beaconMat = null, beamMats = null, incShared = null, redMat = null, blueMat = null, tailMat = null, waterMat = null, arrowMat = null, extra = null;
  function incGeo() {                                                                    // shared, built once
    if (incShared) return incShared;
    const ring = (m, z0, z1, r0, r1, col) => { const N = 8; for (let i = 0; i < N; i++) { const a0 = i / N * 6.2832, a1 = (i + 1) / N * 6.2832; m.quad([Math.cos(a0) * r0, Math.sin(a0) * r0, z0], [Math.cos(a1) * r0, Math.sin(a1) * r0, z0], [Math.cos(a1) * r1, Math.sin(a1) * r1, z1], [Math.cos(a0) * r1, Math.sin(a0) * r1, z1], col); } };
    const cone = new Mesh3(), band = new Mesh3(), hz = new Mesh3(), beam = new Mesh3(), sign = new Mesh3(), shCar = new Mesh3(), shCone = new Mesh3();
    ring(cone, 0, 0.3, 0.2, 0.14, rgb("#ff6a13")); ring(band, 0.3, 0.44, 0.14, 0.115, rgb("#f4f4f0")); ring(cone, 0.44, 0.72, 0.115, 0.03, rgb("#ff6a13"));
    box(cone, 0, 0, 0, -0.22, 0.22, -0.22, 0.22, 0, 0.04, rgb("#2b2b2b"));
    // a sedan facing +u: body with lower bonnet/boot, sloped glass cabin, bumpers, wheels, mirrors, plate, lamps (taxi roof sign for taxi colours)
    const car = (paintHex, taxi, police) => {
      const m = new Mesh3(), paint = rgb(paintHex), roof = rgb(paintHex, 1.12), glass = rgb("#1f2a34"), tyre = rgb("#161616"), dark = rgb("#33363a");
      box(m, 0, 0, 0, -2.2, 1.15, -0.88, 0.88, 0.3, 0.92, paint, roof);                                                   // body + boot
      box(m, 0, 0, 0, 1.15, 2.2, -0.86, 0.86, 0.3, 0.8, paint, roof);                                                     // bonnet
      const cab = (u0, u1, z0, u2, u3, z1, w0, w1) => {                                                                    // cabin frustum: bottom u0..u1 @z0 half-width w0, top u2..u3 @z1 half-width w1
        m.quad([u0, -w0, z0], [u1, -w0, z0], [u3, -w1, z1], [u2, -w1, z1], glass); m.quad([u1, w0, z0], [u0, w0, z0], [u2, w1, z1], [u3, w1, z1], glass);
        m.quad([u1, -w0, z0], [u1, w0, z0], [u3, w1, z1], [u3, -w1, z1], glass); m.quad([u0, w0, z0], [u0, -w0, z0], [u2, -w1, z1], [u2, w1, z1], glass);
        m.quadUp([u2, -w1, z1], [u3, -w1, z1], [u3, w1, z1], [u2, w1, z1], roof);
      };
      cab(-1.35, 1.0, 0.92, -0.85, 0.4, 1.46, 0.8, 0.68);
      box(m, 0, 0, 0, -2.24, -2.2, -0.86, 0.86, 0.3, 0.5, dark); box(m, 0, 0, 0, 2.2, 2.26, -0.86, 0.86, 0.3, 0.5, dark);       // bumpers
      for (const u of [-1.35, 1.4]) for (const v of [-1, 1]) box(m, 0, 0, 0, u - 0.34, u + 0.34, v > 0 ? 0.78 : -1.0, v > 0 ? 1.0 : -0.78, 0, 0.62, tyre);
      for (const v of [-0.6, 0.6]) { box(m, 0, 0, 0, -2.26, -2.2, v - 0.2, v + 0.2, 0.58, 0.8, rgb("#c62828")); box(m, 0, 0, 0, 2.2, 2.26, v - 0.2, v + 0.2, 0.55, 0.72, rgb("#fff6cc")); }
      box(m, 0, 0, 0, -2.27, -2.24, -0.2, 0.2, 0.42, 0.56, rgb("#f3f3ee"));                                                // plate
      for (const v of [-1, 1]) box(m, 0, 0, 0, 0.45, 0.65, v > 0 ? 0.86 : -1.02, v > 0 ? 1.02 : -0.86, 1.0, 1.1, paint);   // mirrors
      if (taxi) box(m, 0, 0, 0, -0.35, 0.15, -0.28, 0.28, 1.46, 1.64, rgb("#f6e05a"));                                       // roof sign
      if (police) { for (const v of [-1, 1]) box(m, 0, 0, 0, -2.2, 1.15, v > 0 ? 0.88 : -0.9, v > 0 ? 0.9 : -0.88, 0.5, 0.82, rgb("#1f4fa8")); box(m, 0, 0, 0, -0.45, 0.25, -0.62, 0.62, 1.46, 1.5, rgb("#222222")); }          // blue flank stripe + light-bar base
      return m.geometry();
    };
    for (const u of [-2.2, 2.2]) for (const v of [-0.9, 0.9]) box(hz, 0, 0, 0, u - 0.06, u + 0.06, v - 0.07, v + 0.07, 0.62, 0.76, [1, 1, 1]);   // hazard lights (blink)
    // warning triangle on legs, 0.5 m wide
    sign.tri([-0.28, 0, 0.12], [0.28, 0, 0.12], [0, 0, 0.62], rgb("#d32f2f")); sign.tri([-0.15, 0, 0.19], [0.15, 0, 0.19], [0, 0, 0.45], rgb("#fafafa"));
    beam.quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 0, 70], [-0.5, 0, 70], [1, 1, 1]); beam.quad([0, -0.5, 0], [0, 0.5, 0], [0, 0.5, 70], [0, -0.5, 70], [1, 1, 1]);
    shCar.quadUp([-2.5, -1.1, 0.03], [2.7, -1.1, 0.03], [2.7, 1.2, 0.03], [-2.5, 1.2, 0.03], [1, 1, 1]); shCone.quadUp([-0.3, -0.3, 0.03], [0.5, -0.3, 0.03], [0.5, 0.3, 0.03], [-0.3, 0.3, 0.03], [1, 1, 1]);
    // --- parts for the per-kind scenes ---
    const barrier = (ca, cb) => { const m = new Mesh3(); box(m, 0, 0, 0, -1.25, 1.25, -0.05, 0.05, 0.3, 1.02, rgb("#3a3a3a")); for (let i = 0; i < 6; i++) box(m, 0, 0, 0, -1.2 + i * 0.4, -0.8 + i * 0.4, -0.09, 0.09, 0.36, 0.96, rgb(i % 2 ? cb : ca)); for (const u of [-1.1, 1.0]) box(m, 0, 0, 0, u, u + 0.1, -0.1, 0.1, 0, 0.3, rgb("#4a4a4a")); return m.geometry(); };
    const noEntry = new Mesh3(); box(noEntry, 0, 0, 0, -0.04, 0.04, -0.04, 0.04, 0, 2.1, rgb("#6a6a6a"));
    for (let i = 0; i < 12; i++) { const a0 = i / 12 * 6.2832, a1 = (i + 1) / 12 * 6.2832; noEntry.tri([0, 0, 2.5], [Math.cos(a0) * 0.42, 0, 2.5 + Math.sin(a0) * 0.42], [Math.cos(a1) * 0.42, 0, 2.5 + Math.sin(a1) * 0.42], rgb("#d32f2f")); }
    box(noEntry, 0, 0, 0, -0.3, 0.3, -0.03, 0.03, 2.44, 2.56, rgb("#fafafa"));
    const board = new Mesh3(), arrows = new Mesh3(); box(board, 0, 0, 0, -1.2, 1.2, -0.05, 0.05, 0.9, 2.1, rgb("#1d1d1d")); for (const u of [-0.9, 0.9]) box(board, 0, 0, 0, u - 0.04, u + 0.04, -0.04, 0.04, 0, 0.9, rgb("#555555"));
    for (const x0 of [-0.7, 0, 0.7]) { arrows.tri([x0 - 0.28, 0.07, 1.15], [x0 - 0.28, 0.07, 1.85], [x0 + 0.28, 0.07, 1.5], [1, 1, 1]); arrows.tri([x0 - 0.28, -0.07, 1.85], [x0 - 0.28, -0.07, 1.15], [x0 + 0.28, -0.07, 1.5], [1, 1, 1]); }
    const patch = new Mesh3(); patch.quadUp([-4, -1.75, 0.04], [4, -1.75, 0.04], [4, 1.75, 0.04], [-4, 1.75, 0.04], rgb("#6b5a48")); patch.quadUp([-3.4, -1.3, 0.05], [3.4, -1.3, 0.05], [3.4, 1.3, 0.05], [-3.4, 1.3, 0.05], rgb("#4a3d30"));
    const water = new Mesh3(); water.quadUp([-0.5, -0.5, 0.06], [0.5, -0.5, 0.06], [0.5, 0.5, 0.06], [-0.5, 0.5, 0.06], [1, 1, 1]);
    const tent = new Mesh3(); for (const [x, y] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) box(tent, 0, 0, 0, x - 0.05, x + 0.05, y - 0.05, y + 0.05, 0, 2.5, rgb("#8a8a8a"));
    for (let i = 0; i < 4; i++) { const a = [[-2, -2], [2, -2], [2, 2], [-2, 2]], p0 = a[i], p1 = a[(i + 1) % 4]; tent.tri([p0[0], p0[1], 2.5], [p1[0], p1[1], 2.5], [0, 0, 3.5], rgb(i % 2 ? "#fafafa" : "#d32f2f")); }
    const info = new Mesh3(); box(info, 0, 0, 0, -0.04, 0.04, -0.04, 0.04, 0, 2.2, rgb("#6a6a6a")); box(info, 0, 0, 0, -0.45, 0.45, -0.03, 0.03, 1.7, 2.6, rgb("#1565c0")); box(info, 0, 0, 0, -0.06, 0.06, -0.035, 0.035, 1.85, 2.2, rgb("#fafafa")); box(info, 0, 0, 0, -0.06, 0.06, -0.035, 0.035, 2.3, 2.45, rgb("#fafafa"));
    const tails = new Mesh3(), barR = new Mesh3(), barB = new Mesh3();
    for (const v of [-0.6, 0.6]) box(tails, 0, 0, 0, -2.29, -2.2, v - 0.22, v + 0.22, 0.58, 0.82, [1, 1, 1]);
    box(barR, 0, 0, 0, -0.4, 0.2, -0.6, -0.05, 1.5, 1.66, [1, 1, 1]); box(barB, 0, 0, 0, -0.4, 0.2, 0.05, 0.6, 1.5, 1.66, [1, 1, 1]);
    beaconMat = new THREE.MeshBasicMaterial({ color: 0xffa000, toneMapped: false });
    redMat = new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false }); blueMat = new THREE.MeshBasicMaterial({ color: 0x2f6bff, toneMapped: false }); tailMat = new THREE.MeshBasicMaterial({ color: 0xff1a1a, toneMapped: false });
    waterMat = new THREE.MeshBasicMaterial({ color: 0x3f9ac8, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); arrowMat = beaconMat;
    extra = { barrierRW: barrier("#d32f2f", "#fbfbf8"), barrierOW: barrier("#ef7d00", "#fbfbf8"), noEntry: noEntry.geometry(), board: board.geometry(), arrows: arrows.geometry(), patch: patch.geometry(), water: water.geometry(), tent: tent.geometry(), info: info.geometry(), tails: tails.geometry(), barR: barR.geometry(), barB: barB.geometry() };
    beamMats = [0xff9d00, 0xff3b30].map(c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    incShared = { cone: cone.geometry(), band: band.geometry(), cars: [car("#e8599a", true), car("#b9d21f", true), car("#e9ebee", false), car("#3b5a8c", false)], police: car("#f3f5f7", false, true), ...extra, hz: hz.geometry(), sign: sign.geometry(), beam: beam.geometry(), shCar: shCar.geometry(), shCone: shCone.geometry(),
      lit, bandMat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), shMat: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }) };
    return incShared;
  }
  function incOrient(lon, lat) {                                                         // road direction (rad, east=0 north=pi/2) + deck height under the incident, from the loaded districts' roads
    let best = null;
    for (const L of Object.values(state.loaded)) {
      const [lo0, la0] = L.d.origin, kx = 111320 * Math.cos(la0 * Math.PI / 180), ky = 110574, px = (lon - lo0) * kx, py = (lat - la0) * ky;
      if (Math.abs(px) > 1500 || Math.abs(py) > 1500) continue;
      for (const r of L.d.roads) {
        if (r.k === "footway" || r.k.startsWith("rail")) continue;
        const P = r.p;
        for (let i = 0; i < P.length - 1; i++) {
          const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], l2 = dx * dx + dy * dy || 1e-9, t = Math.max(0, Math.min(1, ((px - P[i][0]) * dx + (py - P[i][1]) * dy) / l2)), d = Math.hypot(px - (P[i][0] + t * dx), py - (P[i][1] + t * dy));
          if (d < 30 && (!best || d < best.d)) best = { d, a: Math.atan2(dy, dx), z: r.e ? (DECK_Z[r.k] ?? 8) + 0.1 : 0, w: r.w || 7 };
        }
      }
    }
    return best || { a: 1.5708, z: 0, w: 7 };
  }
  const KIND_ALIAS = { carbreakdown: "brokendown", crowd: "event", police: "checkpoint", closed: "roadclosed", traffic: "jam", info: "information" };
  function buildIncident(inc) {
    // One scene per kind of event, so the map says what the report says: accident (2 cars + police), roadclosed (barrier row across every lane + no-entry signs), diversion (arrow board + cone diagonal),
    // construction (dug patch fenced with orange barriers), brokendown (one car, hazards), checkpoint (police car + funnel), jam (queue of stopped cars), flood (water over the road), event (tent + barriers), warning / information (sign only).
    const G = incGeo(), sc = new THREE.Scene(), o = incOrient(inc.lon, inc.lat), a = o.a, hw = Math.min(o.w, 14) / 2, kind = KIND_ALIAS[inc.kind] || inc.kind || "accident";
    const sky = new THREE.HemisphereLight(0xeef3ff, 0xc2b8a3, 2.4); sky.position.set(0, 0, 1); const sun = new THREE.DirectionalLight(0xfff1d6, 1.8); sun.position.copy(SUN).multiplyScalar(100); sc.add(sky, sun);
    const g = new THREE.Group(), add = (geo, mat, x, y, z, rot = 0, order = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, -y, z + o.z); m.rotation.z = -rot; m.frustumCulled = false; m.renderOrder = order; g.add(m); return m; };   // y mirrored in our scene (north -> -y)
    const at = (u, v) => [u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a)];
    const h = [...String(inc.id)].reduce((x, ch) => (x * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const cone = (u, v) => { const [x, y] = at(u, v); add(G.shCone, G.shMat, x, y, 0, a, 1); add(G.cone, G.lit, x, y, 0); add(G.band, G.bandMat, x, y, 0); };
    const car = (variant, u, v, skew = 0, hazard = true, police = false, tails = false) => { const [x, y] = at(u, v); add(G.shCar, G.shMat, x, y, 0, a + skew, 1); add(police ? G.police : G.cars[variant % G.cars.length], G.lit, x, y, 0, a + skew);
      if (hazard) add(G.hz, beaconMat, x, y, 0, a + skew); if (police) { add(G.barR, redMat, x, y, 0, a + skew); add(G.barB, blueMat, x, y, 0, a + skew); } if (tails) add(G.tails, tailMat, x, y, 0, a + skew); };
    const triangle = (u, v) => { const [x, y] = at(u, v); add(G.sign, G.lit, x, y, 0, a + Math.PI / 2); };
    const along = (n, u0, v0, u1, v1, fn) => { for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : 0; fn(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t); } };
    const taper = () => { for (let k = 0; k < 8; k++) cone(k < 4 ? -4 - k * 3.2 : 4 + (k - 4) * 3.2, 0.25 + 0.13 * Math.abs(k < 4 ? -4 - k * 3.2 : 4 + (k - 4) * 3.2)); };
    const barrierRow = (geoName, u, v0, v1, rotAlong) => { const len = Math.hypot(v1 - v0, 0), n = Math.max(1, Math.ceil(Math.abs(v1 - v0) / 2.4)); along(n, u, v0 + 1.2 * Math.sign(v1 - v0), u, v1 - 1.2 * Math.sign(v1 - v0), (uu, vv) => { const [x, y] = at(uu, vv); add(G[geoName], G.lit, x, y, 0, a + (rotAlong ? 0 : Math.PI / 2)); }); };
    let beam = 0;
    if (kind === "accident") { car(h, 1.4, -0.2, 0.2); car(h + 2, -3.9, 0.55, -0.1); car(0, -10, hw - 1.1, 0.05, false, true); taper(); triangle(-19, 0.4); beam = 1; }
    else if (kind === "roadclosed") {
      barrierRow("barrierRW", 0, -hw, hw, false); barrierRow("barrierRW", -1.4, -hw, hw, false);                                  // two rows across every lane
      for (const v of [-hw - 0.5, hw + 0.5]) { const [x, y] = at(0.2, v); add(G.noEntry, G.lit, x, y, 0, a - Math.PI / 2); }
      for (const u of [-6, -10, -14]) { cone(u, hw - 0.6); cone(u, -hw + 0.6); } triangle(-20, 0.4); beam = 1;
    }
    else if (kind === "diversion") { const [x, y] = at(-5, -hw * 0.9); add(G.board, G.lit, x, y, 0, a - Math.PI / 2); add(G.arrows, arrowMat, x, y, 0, a - Math.PI / 2); along(8, -14, hw - 0.5, 2, -hw * 0.5, cone); triangle(-22, 0.4); }
    else if (kind === "construction") {
      const [px, py] = at(0, hw * 0.25); add(G.patch, G.lit, px, py, 0, a);
      along(4, -3.5, hw * 0.25 + 2.1, 3.5, hw * 0.25 + 2.1, (u, v) => { const [x, y] = at(u, v); add(G.barrierOW, G.lit, x, y, 0, a); }); along(4, -3.5, hw * 0.25 - 2.1, 3.5, hw * 0.25 - 2.1, (u, v) => { const [x, y] = at(u, v); add(G.barrierOW, G.lit, x, y, 0, a); });
      for (const u of [-4.2, 4.2]) { const [x, y] = at(u, hw * 0.25); add(G.barrierOW, G.lit, x, y, 0, a + Math.PI / 2); }
      along(5, -16, hw - 0.4, -5, hw * 0.25 - 2.8, cone); triangle(-20, 0.4);
    }
    else if (kind === "brokendown") { car(h, 0.5, hw - 1.1, 0.04); triangle(-9, hw - 1.0); cone(-5, hw - 0.6); cone(-7, hw - 0.6); }
    else if (kind === "checkpoint") { car(0, 0, hw - 1.2, 0.08, false, true); along(6, -16, hw - 0.5, -3, 0.2, cone); along(4, 3, 0.2, 9, hw - 0.5, cone); }
    else if (kind === "jam") { for (let i = 0; i < 6; i++) car(h + i * 3 + 1, -i * 5.6, -hw * 0.5, (((h >> i) & 3) - 1.5) * 0.02, false, false, true); }
    else if (kind === "flood") { const w = add(G.water, waterMat, 0, 0, 0, a, 2); w.scale.set(16, hw * 2 + 1, 1); triangle(-12, 0.4); cone(-10, hw - 0.5); cone(-10, -hw + 0.5); beam = 0; }
    else if (kind === "event") { const [x, y] = at(0, hw + 3.2); add(G.tent, G.lit, x, y, 0, a); along(4, -4, hw + 0.4, 4, hw + 0.4, (u, v) => { const [bx, by] = at(u, v); add(G.barrierRW, G.lit, bx, by, 0, a); }); for (const u of [-9, 9]) cone(u, hw - 0.6); }
    else { const [x, y] = at(-3, hw + 0.7); if (kind === "information") add(G.info, G.lit, x, y, 0, a + Math.PI / 2); else { triangle(-3, hw - 0.6); cone(-6, hw - 0.6); cone(0, hw - 0.6); cone(3, hw - 0.6); } }
    add(G.beam, beamMats[beam], 0, 0, 0, 0, 2);
    sc.add(g);
    const mc = maplibregl.MercatorCoordinate.fromLngLat({ lng: inc.lon, lat: inc.lat }, 0), s1 = mc.meterInMercatorCoordinateUnits();
    return { scene: sc, M: new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z).multiply(new THREE.Matrix4().makeScale(s1, s1, s1)), lon: inc.lon, lat: inc.lat, rev: loadedRev, src: inc };
  }
  function setIncidents(list, source = "iti") {
    incSrc[source] = (list || []).filter(e => Number.isFinite(e.lon) && Number.isFinite(e.lat)).slice(0, 80);
    const all = Object.values(incSrc).flat(), sig = all.map(e => [e.id, e.lon, e.lat, e.kind || ""].join(":")).join("|");
    if (sig === incSig) return; incSig = sig;
    const keep = new Map();
    for (const e of all) { const k = e.id + "@" + e.lon + "," + e.lat + "#" + (e.kind || ""), old = incs.get(k); keep.set(k, old || buildIncident(e)); }
    for (const [k, v] of incs) if (!keep.has(k)) v.scene.traverse(o => { if (o.geometry) { /* shared geometry: do not dispose */ } });
    incs.clear(); for (const [k, v] of keep) incs.set(k, v); map.triggerRepaint();
  }
  function drawIncidents(main, z, ctr, reach) {
    if (!incs.size || z < 15) return 0;
    const blink = performance.now() % 900 < 450; if (beaconMat) beaconMat.color.setHex(blink ? 0xffa000 : 0x3a2a00); if (redMat) { redMat.color.setHex(blink ? 0xff2020 : 0x300000); blueMat.color.setHex(blink ? 0x001040 : 0x2f6bff); }        // hazard lights: amber on / off
    if (beamMats) for (const bm of beamMats) bm.opacity = 0.2 * Math.max(0, Math.min(1, (19 - z) / 2));                          // the locator beam fades out as you zoom in
    let n = 0;
    for (const [k, v] of incs) {
      if (distM([ctr.lng, ctr.lat], [v.lon, v.lat]) > reach) continue;
      if (v.rev !== loadedRev) { const nv = buildIncident(v.src); incs.set(k, nv); Object.assign(v, nv); }
      camera.projectionMatrix.multiplyMatrices(main, v.M); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.resetState(); renderer.render(v.scene, camera); n++;
    }
    if (n && !incTimer) incTimer = setTimeout(() => { incTimer = 0; map.triggerRepaint(); }, 300);          // blink: ~3 repaints/s only while an incident is on screen
    return n;
  }

  const layer = {
    id: "nx-landmarks", type: "custom", renderingMode: "3d",
    onAdd(m, gl) {
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); renderer.autoClear = false; renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;        // sun is fixed: render the shadow map once per district
    },
    render(gl, args) {
      if (!state.on || !renderer || !Object.keys(state.loaded).length || map.getZoom() < MIN_ZOOM) return;
      const tStart = performance.now(), z = map.getZoom(), ctr = map.getCenter(), reach = reachM(z);
      const main = new THREE.Matrix4().fromArray(args && (args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args.modelViewProjectionMatrix) || args);
      renderer.shadowMap.enabled = state.shadows && z >= 15.5 && z < 19;               // invisible from far away; and too coarse up close (a 1-2 km tile on a 1-2k map = ~1 m texels: blotches on the road), so off past zoom 19
      for (const L of Object.values(state.loaded)) {
        if (distM([ctr.lng, ctr.lat], L.c) > reach) continue;                         // district far from the view: no draw, no shadow map memory
        L.detail.visible = z >= DETAIL_Z && (window.__nocull || distM([ctr.lng, ctr.lat], L.c) < DETAIL_R); L.notable.visible = z >= 15.2;      // small things only near the camera
        camera.projectionMatrix.multiplyMatrices(main, L.M); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        if (L.cullPts && !window.__nocull && outsideView(camera.projectionMatrix, L.cullPts)) { timing.culled++; continue; }                  // whole district outside the screen (behind the camera, off to the side): no draw calls, no shadow pass
        renderer.resetState();
        if (L.dirty && renderer.shadowMap.enabled) { renderer.shadowMap.needsUpdate = true; L.dirty = false; }
        renderer.render(L.scene, camera); timing.drawn++; timing.calls += renderer.info.render.calls; timing.tris += renderer.info.render.triangles;
      }
      drawIncidents(main, z, ctr, reach);
      timing.frames++; timing.ms += performance.now() - tStart;                  // CPU time spent submitting our draw calls (GPU time is not measurable from JS)
    },
  };
  const loading = new Set();
  function disposeDistrict(id) {                                                         // free GPU memory of a district that is far from the view (materials/textures are shared, kept)
    const L = state.loaded[id]; if (!L) return;
    L.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    if (L.sun && L.sun.shadow && L.sun.shadow.map) L.sun.shadow.map.dispose();
    delete state.loaded[id];
  }
  function ensureNear() {                                                                 // keep the nearest MAX_LOADED districts built, one build at a time, release the rest
    if (map.getZoom() < MIN_ZOOM - 0.3) return;                                            // zoomed far out the layer draws nothing: build nothing
    const c = map.getCenter(), r = reachM(map.getZoom()) + 1500, here = [c.lng, c.lat];
    const want = DISTRICTS.map(id => [distM(here, DISTRICT_INFO[id].c), id]).filter(x => x[0] <= r).sort((x, y) => x[0] - y[0]).slice(0, MAX_LOADED).map(x => x[1]);
    for (const id of Object.keys(state.loaded)) if (!want.includes(id) && Object.keys(state.loaded).length > MAX_LOADED) disposeDistrict(id);
    if (loading.size) return;                                                              // one at a time keeps the main thread free
    const id = want.find(i => !state.loaded[i] && !failed.has(i)); if (!id) return;
    loading.add(id);
    loadDistrict(id).catch(e => { failed.add(id); console.warn("landmarks:", e.message); }).finally(() => { loading.delete(id); ensureNear(); });
  }
  const failed = new Set();
  fetch("/landmarks/index.json").then(r => r.ok ? r.json() : null).then(ix => {           // auto tiles: add the ones we do not know by hand
    if (!ix) return;
    for (const t of ix.districts) if (!DISTRICT_INFO[t.id]) { DISTRICT_INFO[t.id] = { c: t.c, n: t.n }; DISTRICTS.push(t.id); }
    if (state.on) ensureNear();
  }).catch(() => { /* no index: hand-built districts only */ });
  function addLayer() {
    if (map.getLayer(layer.id)) return;
    map.addLayer(layer);
    ensureNear();
  }
  addLayer(); setBase3d();
  map.on("moveend", () => { if (state.on) ensureNear(); });
  map.on("style.load", () => { addLayer(); setBase3d(); Object.values(state.loaded).forEach(L => { L.dirty = true; }); });          // a style swap drops custom layers and resets layer visibility

  const api = {
    get on() { return state.on; },
    set(on) { state.on = !!on; setBase3d(); map.triggerRepaint(); return state.on; },
    toggle() { return api.set(!state.on); },
    setIncidents,
    get shadows() { return state.shadows; },
    setShadows(v) { state.shadows = !!v; Object.values(state.loaded).forEach(L => { L.dirty = true; }); map.triggerRepaint(); return state.shadows; },
    district(id) { return state.loaded[id] && state.loaded[id].d; },
    name(id) { return DISTRICT_INFO[id] ? DISTRICT_INFO[id].n : id; },
    flyTo(id) { const i = DISTRICT_INFO[id]; if (!i) return false; map.flyTo({ center: i.c, zoom: 16.9, pitch: 62, bearing: -25, duration: 1800 }); return true; },
    // next district (DISTRICTS order) after the one nearest the view centre (within 1.5 km), else the first
    flyNext() {
      const c = map.getCenter(), at = DISTRICTS.findIndex(id => distM([c.lng, c.lat], DISTRICT_INFO[id].c) < 1500), id = DISTRICTS[(at + 1) % DISTRICTS.length]; api.flyTo(id); return id;
    },
    ids() { return Object.keys(state.loaded); },
    deckAt(lon, lat, bearingDeg) {                                                                     // height (m) of an elevated road (expressway, ramp, flyover) under this point that runs the same way as the heading; 0 on the ground
      let best = 0;
      for (const L of Object.values(state.loaded)) {
        const d = L.d, kx = 111320 * Math.cos(d.origin[1] * Math.PI / 180), x = (lon - d.origin[0]) * kx, y = (lat - d.origin[1]) * 110574;
        if (!L.decks) L.decks = d.roads.filter(r => r.e && r.p.length > 1 && r.k !== "footway" && !r.k.startsWith("rail"));
        for (const r of L.decks) {
          const zb = (DECK_Z[r.k] ?? 8) + (r.k.startsWith("rail") ? 1.5 : 1.1); if (zb <= best && !r.zs) continue;
          for (let i = 0; i < r.p.length - 1; i++) {
            const [x1, y1] = r.p[i], [x2, y2] = r.p[i + 1], dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy; if (L2 < 0.01) continue;
            const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)); if (Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t)) > (r.w || 12) / 2 + 2) continue;
            const hd = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360; if (Math.abs(Math.cos((hd - bearingDeg) * Math.PI / 180)) < 0.7) continue;
            const z = r.zs ? r.zs[i] + (r.zs[i + 1] - r.zs[i]) * t + 1.1 : zb; if (z > best) best = z; break;
          }
        }
      }
      return best;
    },
    timing(reset) { const r = { frames: timing.frames, drawnDistricts: timing.drawn, culledDistricts: timing.culled, avgCallsPerFrame: timing.frames ? Math.round(timing.calls / timing.frames) : 0, avgTrisPerFrame: timing.frames ? Math.round(timing.tris / timing.frames) : 0, avgSubmitMs: timing.frames ? +(timing.ms / timing.frames).toFixed(2) : 0, buildMs: { ...buildMs }, longestBlockMs: { ...blockMs } }; if (reset) { timing.frames = 0; timing.ms = 0; timing.calls = 0; timing.tris = 0; timing.drawn = 0; timing.culled = 0; } return r; },
    perf() {                                                                       // size of what we ask the GPU to draw (per district) + shadow-map memory
      const out = {};
      for (const [k, L] of Object.entries(state.loaded)) {
        let tris = 0, bytes = 0, meshes = 0;
        L.scene.traverse(o => { if (o.isMesh || o.isLineSegments) { meshes++; const g = o.geometry, pos = g.getAttribute("position"); tris += (g.index ? g.index.count : pos.count) / (o.isLineSegments ? 2 : 3); for (const a of Object.values(g.attributes)) bytes += a.array.byteLength; } });
        let dt = 0; L.detail.traverse(o => { if (o.isMesh || o.isLineSegments) { const gg = o.geometry, pp = gg.getAttribute("position"); dt += pp.count / (o.isLineSegments ? 2 : 3); } });
        const sm = L.sun.shadow.map; out[k] = { meshes, triangles: Math.round(tris), detailTriangles: Math.round(dt), geometryMB: +(bytes / 1048576).toFixed(2), shadowMapPx: sm ? sm.width : 0, shadowMB: sm ? +(sm.width * sm.height * 4 / 1048576).toFixed(0) : 0 };
      }
      return out;
    },
    stats() { return Object.fromEntries(Object.entries(state.loaded).map(([k, v]) => [k, { buildings: v.d.buildings.length, roads: v.d.roads.length, stations: (v.d.stations || []).length }])); },
  };
  return api;
}
