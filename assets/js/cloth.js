// A cloth of points and springs, calculated and drawn in the browser. Used by the post about mass-spring models.
// Markup: <div class="cloth-demo"> with a static <img> inside as the fallback; data-simple leaves out the controls.
(function () {
  "use strict";
  var N = 31, SIZE = 1, GAP = SIZE / (N - 1), MASS = 0.2 / (N * N), GRAVITY = 9.81, DAMPING = 0.002, AIR = 1, FRICTION = 0.4, APART = 0.005, R = 0.3, HAND = 20, PINCH = 0.6, CALM = 0.03, WEDGE = 2 * Math.sqrt(R * APART);
  var INK = "#222", MUTED = "#555", RED = "#c92a2a", COUNT = N * N;

  // The springs: along the threads, diagonal, and over two gaps against bending.
  var from = [], to = [], rest = [], share = [];
  (function () {
    function connect(r, k, r2, k2, part) {
      if (r2 >= N || k2 >= N || k2 < 0) return;
      from.push(r * N + k); to.push(r2 * N + k2); rest.push(GAP * Math.hypot(r2 - r, k2 - k)); share.push(part);
    }
    for (var r = 0; r < N; ++r) for (var k = 0; k < N; ++k) {
      connect(r, k, r, k + 1, 1); connect(r, k, r + 1, k, 1); connect(r, k, r + 1, k + 1, 1); connect(r, k, r + 1, k - 1, 1);
      connect(r, k, r, k + 2, 0.1); connect(r, k, r + 2, k, 0.1);
    }
  })();
  var SPRINGS = from.length;

  function Simulation() {
    this.x = new Float64Array(3 * COUNT); this.v = new Float64Array(3 * COUNT); this.f = new Float64Array(3 * COUNT);
    this.fixed = new Uint8Array(COUNT); this.stiffness = 50; this.wind = 0; this.hand = null;
  }
  Simulation.prototype.start = function (scene) {
    var a = scene === "ball" ? 0.35 : 0, c = Math.cos(a), s = Math.sin(a);
    this.scene = scene; this.hand = null; this.time = 0; this.exploded = false; this.v.fill(0); this.fixed.fill(0);
    for (var r = 0; r < N; ++r) for (var k = 0; k < N; ++k) {
      var i = 3 * (r * N + k), px = k * GAP - SIZE / 2, pz = r * GAP - SIZE / 2;
      this.x[i] = c * px - s * pz + (scene === "ball" ? 0.04 : 0);
      this.x[i + 1] = (scene === "ball" ? 0.95 : 1.15) + 1e-4 * Math.sin(12.9 * i);  // a tiny unevenness, as in any real cloth
      this.x[i + 2] = s * px + c * pz + (scene === "ball" ? 0.02 : 0.1);
    }
    if (scene === "hanging") this.fixed[0] = this.fixed[N - 1] = 1;
  };
  Simulation.prototype.step = function (dt, explicit) {
    var x = this.x, v = this.v, f = this.f, i, a, b;
    for (i = 0; i < 3 * COUNT; i += 3) { f[i] = 0; f[i + 1] = -MASS * GRAVITY; f[i + 2] = 0; }
    for (i = 0; i < SPRINGS; ++i) {
      a = 3 * from[i]; b = 3 * to[i];
      var dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], now = Math.sqrt(dx * dx + dy * dy + dz * dz);
      dx /= now; dy /= now; dz /= now;
      var faster = (v[b] - v[a]) * dx + (v[b + 1] - v[a + 1]) * dy + (v[b + 2] - v[a + 2]) * dz;
      var pull = this.stiffness * share[i] * (now - rest[i]) + DAMPING * faster;
      f[a] += pull * dx; f[a + 1] += pull * dy; f[a + 2] += pull * dz;
      f[b] -= pull * dx; f[b + 1] -= pull * dy; f[b + 2] -= pull * dz;
    }
    var gust = this.scene === "hanging" ? this.wind * (0.75 + 0.35 * Math.sin(2.1 * this.time) + 0.2 * Math.sin(5.3 * this.time + 1)) : 0, side = 0.25 * gust * Math.sin(1.3 * this.time);
    for (var r = 0; r < N; ++r) for (var k = 0; k < N; ++k) {  // air pushes across the surface
      i = 3 * (r * N + k);
      var l = k ? i - 3 : i, m = k < N - 1 ? i + 3 : i, u = r ? i - 3 * N : i, d = r < N - 1 ? i + 3 * N : i;
      var ex = x[m] - x[l], ey = x[m + 1] - x[l + 1], ez = x[m + 2] - x[l + 2], gx = x[d] - x[u], gy = x[d + 1] - x[u + 1], gz = x[d + 2] - x[u + 2];
      var nx = ey * gz - ez * gy, ny = ez * gx - ex * gz, nz = ex * gy - ey * gx, size = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (!size) continue;
      nx /= size; ny /= size; nz /= size;
      var press = AIR * size / 4 * ((side - v[i]) * nx - v[i + 1] * ny + (gust - v[i + 2]) * nz);
      f[i] += press * nx; f[i + 1] += press * ny; f[i + 2] += press * nz;
    }
    if (this.hand) {  // a soft spring from each held point to the hand, never stronger than PINCH
      for (var h = 0; h < this.hand.points.length; ++h) {
        i = 3 * this.hand.points[h][0];
        var pulls = [0, 1, 2].map(function (j) { return HAND * (this.hand.at[j] + this.hand.points[h][1][j] - x[i + j]); }, this), strong = Math.hypot(pulls[0], pulls[1], pulls[2]), most = Math.min(1, PINCH / (strong || 1));
        for (var q = 0; q < 3; ++q) f[i + q] += most * pulls[q] - CALM * v[i + q];
      }
    }
    var fastest = 0;
    for (i = 0; i < 3 * COUNT; i += 3) {
      if (this.fixed[i / 3]) continue;
      for (var j = i; j < i + 3; ++j) {
        var before = v[j];
        v[j] += dt / MASS * f[j];
        x[j] += dt * (explicit ? before : v[j]);
      }
      if (this.scene === "ball") {
        var ox = x[i], oy = x[i + 1] - R, oz = x[i + 2], far = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (far < R + APART) this.push(i, ox / far, oy / far, oz / far, R + APART - far);
      }
      if (x[i + 1] < APART) {
        this.push(i, 0, 1, 0, APART - x[i + 1]);
        var aside = Math.hypot(x[i], x[i + 2]);  // no room for the cloth where the ball touches the floor
        if (this.scene === "ball" && aside < WEDGE && aside > 0) this.push(i, x[i] / aside, 0, x[i + 2] / aside, WEDGE - aside);
      }
      fastest = Math.max(fastest, v[i] * v[i] + v[i + 1] * v[i + 1] + v[i + 2] * v[i + 2]);
    }
    this.time += dt;
    if (!(fastest < 40000)) this.exploded = true;  // 200 m/s, or not a number any more
  };
  Simulation.prototype.grab = function (point) {  // takes the points around it, as two fingers would
    var x = this.x, o = 3 * point, points = [], row = Math.floor(point / N), column = point % N;
    for (var r = Math.max(0, row - 2); r <= Math.min(N - 1, row + 2); ++r) for (var k = Math.max(0, column - 2); k <= Math.min(N - 1, column + 2); ++k) {
      if (Math.hypot(r - row, k - column) > 2) continue;
      var i = 3 * (r * N + k);
      points.push([r * N + k, [x[i] - x[o], x[i + 1] - x[o + 1], x[i + 2] - x[o + 2]]]);
    }
    this.hand = { point: point, points: points, at: [x[o], x[o + 1], x[o + 2]] };
  };
  Simulation.prototype.push = function (i, nx, ny, nz, depth) {
    var x = this.x, v = this.v;
    x[i] += depth * nx; x[i + 1] += depth * ny; x[i + 2] += depth * nz;
    var towards = v[i] * nx + v[i + 1] * ny + v[i + 2] * nz;
    if (towards >= 0) return;
    v[i] -= towards * nx; v[i + 1] -= towards * ny; v[i + 2] -= towards * nz;
    var speed = Math.sqrt(v[i] * v[i] + v[i + 1] * v[i + 1] + v[i + 2] * v[i + 2]), keep = speed > 0 ? Math.max(0, 1 + FRICTION * towards / speed) : 0;
    v[i] *= keep; v[i + 1] *= keep; v[i + 2] *= keep;
  };

  function setup(root) {
    var simple = root.hasAttribute("data-simple"), canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    var W = 760, H = simple ? 400 : 440, sim = new Simulation(), yaw = 0.55, pitch = 0.36, dt = 0.001, explicit = false, springs = false;
    var running = false, touched = false, last = 0, owed = 0, visible = false;
    canvas.style.cssText = "display:block;width:100%;height:auto;touch-action:pan-y;cursor:" + (simple ? "grab" : "default");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    root.textContent = "";
    var stage = document.createElement("div"), closer = 1, last3 = null;  // last3: the last drawn view, to find what the pointer touches
    stage.style.cssText = "position:relative";
    stage.appendChild(canvas); root.appendChild(stage);
    sim.start(root.getAttribute("data-scene") || "ball");

    var buttons = {}, words = {};
    function makeRow() { var d = document.createElement("div"); d.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0"; root.appendChild(d); return d; }
    function makeButton(row, text, action) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = text;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action); row.appendChild(b);
      return b;
    }
    function makeSlider(name, low, high, value, change) {
      var l = document.createElement("label"), t = document.createElement("span"), s = document.createElement("input");
      l.style.cssText = "display:flex;align-items:center;gap:10px;margin:6px 0 0;font-size:14px;font-weight:normal"; t.style.cssText = "min-width:172px";
      s.type = "range"; s.min = low; s.max = high; s.step = "any"; s.value = value; s.style.cssText = "flex:1;min-width:0"; s.setAttribute("aria-label", name);
      s.addEventListener("input", function () { change(Number(s.value)); show(); });
      l.appendChild(t); l.appendChild(s); root.appendChild(l); words[name] = t;
      return s;
    }
    function again() { held = null; sim.start(sim.scene); owed = 0; run(true); }
    var wind;
    if (!simple) {
      var top = makeRow();
      buttons.ball = makeButton(top, "On a ball", function () { touched = true; sim.start("ball"); owed = 0; run(true); });
      buttons.hanging = makeButton(top, "Hanging", function () { touched = true; sim.start("hanging"); owed = 0; run(true); });
      makeButton(top, "Restart", function () { touched = true; again(); });
      buttons.play = makeButton(top, "Pause", function () { touched = true; if (sim.exploded) again(); else run(!running); });
      buttons.springs = makeButton(top, "Show the springs", function () { springs = !springs; show(); });
      var second = makeRow();
      buttons.semi = makeButton(second, "Semi-implicit Euler", function () { touched = true; explicit = false; again(); });
      buttons.explicit = makeButton(second, "Explicit Euler", function () { touched = true; explicit = true; again(); });
      makeSlider("Stiffness", Math.log(12.5), Math.log(800), Math.log(50), function (s) { sim.stiffness = Math.exp(s); });
      makeSlider("Time step", Math.log(0.2), Math.log(4), Math.log(1), function (s) { dt = Math.exp(s) / 1000; });
      wind = makeSlider("Wind", 0, 8, 0, function (s) { sim.wind = s; });
    }
    var hint = document.createElement("div");
    hint.style.cssText = "font-size:13px;color:#555;margin:4px 0 0"; hint.textContent = simple ? "Drag the picture to look from another side." : "Take the cloth with the mouse or a finger, and pull. The buttons at the top right turn the view.";
    root.appendChild(hint);
    var held = null, drag = null;
    if (simple) {
      canvas.addEventListener("pointerdown", function (e) { drag = [e.clientX, e.clientY, yaw, pitch]; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing"; });
      canvas.addEventListener("pointermove", function (e) { if (!drag) return; yaw = drag[2] - (e.clientX - drag[0]) * 0.01; pitch = Math.max(0.05, Math.min(1.3, drag[3] + (e.clientY - drag[1]) * 0.008)); draw(); });
      ["pointerup", "pointercancel"].forEach(function (n) { canvas.addEventListener(n, function () { drag = null; canvas.style.cursor = "grab"; }); });
    } else {
      makeView();
      canvas.addEventListener("pointerdown", function (e) {
        var p = place(e), i = touching(p, e.pointerType === "touch" ? 30 : 18);
        if (i < 0 || sim.exploded || held || e.button > 0) return;
        e.preventDefault(); touched = true; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing";
        held = { id: e.pointerId, depth: last3.P[i][2], shift: [last3.S[i][0] - p[0], last3.S[i][1] - p[1]], at: p };
        sim.grab(i); run(true);
      });
      canvas.addEventListener("pointermove", function (e) {
        if (held && held.id === e.pointerId) { held.at = place(e); follow(); }
        else if (!held && e.pointerType === "mouse") canvas.style.cursor = touching(place(e), 18) >= 0 ? "grab" : "default";
      });
      ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (n) { canvas.addEventListener(n, function (e) { if (held && held.id === e.pointerId) release(); }); });
      // On a touch screen, a finger on the cloth pulls it, and one beside it scrolls the page.
      canvas.addEventListener("touchstart", function (e) { if (held || touching(place(e.touches[0]), 30) >= 0) e.preventDefault(); }, { passive: false });
    }
    function release() { held = null; sim.hand = null; canvas.style.cursor = "default"; if (!running) draw(); }
    function place(e) { var b = canvas.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * last3.wide, (e.clientY - b.top) / b.height * last3.tall]; }
    function touching(p, reach) {  // the point of the cloth that is closest to the eye, among those near the pointer
      var best = -1;
      for (var i = 0; i < COUNT; ++i) {
        if (last3.behind[i] === 2 || !(Math.hypot(last3.S[i][0] - p[0], last3.S[i][1] - p[1]) < reach)) continue;
        if (best < 0 || last3.P[i][2] + Math.hypot(last3.S[i][0] - p[0], last3.S[i][1] - p[1]) * 0.004 < last3.P[best][2] + Math.hypot(last3.S[best][0] - p[0], last3.S[best][1] - p[1]) * 0.004) best = i;
      }
      return best;
    }
    function follow() {  // the hand moves in the plane of the screen, at the depth where it took the cloth
      if (!held || !sim.hand) return;
      var c = last3, a = (held.at[0] + held.shift[0] - c.wide / 2) / c.zoom, u = (c.middle - held.at[1] - held.shift[1]) / c.zoom, depth = held.depth;
      if (c.ball) {  // over the ball, the hand stays in front of it
        var m = a * c.ball[0] + u * c.ball[1] + c.ball[2], l = a * a + u * u + 1, k = c.ball[0] * c.ball[0] + c.ball[1] * c.ball[1] + c.ball[2] * c.ball[2] - (R + 0.03) * (R + 0.03), root = m * m - l * k;
        if (root > 0) depth = Math.min(depth, (m - Math.sqrt(root)) / l);
      }
      a *= depth; u *= depth;
      var d = c.far - depth;
      var up = c.cp * u + c.sp * d, b = c.cp * d - c.sp * u;
      var to = [c.cy * a + c.sy * b, up + c.mid, c.cy * b - c.sy * a];
      sim.hand.at = [Math.max(-1.1, Math.min(1.1, to[0])), Math.max(0.02, Math.min(1.7, to[1])), Math.max(-1.1, Math.min(1.1, to[2]))];
    }
    function makeView() {  // buttons over the picture; holding one keeps turning
      var box = document.createElement("div");
      box.style.cssText = "position:absolute;top:6px;right:6px;display:grid;grid-template-columns:repeat(3,32px);gap:3px;touch-action:manipulation";
      function limit() { pitch = Math.max(0.05, Math.min(1.3, pitch)); closer = Math.max(0.6, Math.min(2.2, closer)); }
      [["\u2212", "Farther away", function (t) { closer *= Math.exp(-t); }], ["\u2191", "Look from higher up", function (t) { pitch += t; }], ["+", "Closer", function (t) { closer *= Math.exp(t); }],
        ["\u2190", "Turn to the left", function (t) { yaw -= 1.4 * t; }], ["\u21ba", "Back to the first view", null], ["\u2192", "Turn to the right", function (t) { yaw += 1.4 * t; }],
        null, ["\u2193", "Look from lower down", function (t) { pitch -= t; }]].forEach(function (d) {
        if (!d) { box.appendChild(document.createElement("span")); return; }
        var b = document.createElement("button"), on = false, before = 0;
        b.type = "button"; b.textContent = d[0]; b.title = d[1]; b.setAttribute("aria-label", d[1]);
        b.style.cssText = "width:32px;height:32px;padding:0;font-size:17px;line-height:1;border:1px solid #999;border-radius:4px;background:rgba(255,255,255,0.85);color:#222;cursor:pointer;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none";
        function turn(t) { d[2](t); limit(); draw(); follow(); }
        function hold(now) { if (!on) return; turn(Math.min(0.05, Math.max(0, (now - before) / 1000))); before = now; requestAnimationFrame(hold); }
        if (d[2]) {
          b.addEventListener("pointerdown", function (e) { if (e.button > 0) return; b.setPointerCapture(e.pointerId); on = true; before = performance.now(); turn(0.06); requestAnimationFrame(hold); });
          ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (n) { b.addEventListener(n, function () { on = false; }); });
          b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
          b.addEventListener("click", function (e) { if (e.detail === 0) turn(0.12); });  // from the keyboard
        } else b.addEventListener("click", function () { yaw = 0.55; pitch = 0.36; closer = 1; draw(); follow(); });
        box.appendChild(b);
      });
      stage.appendChild(box);
    }

    function text(s, x, y, size, bold, c, align) { g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif"; g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y); }

    function draw() {
      var narrow = root.clientWidth < 520, wide = narrow ? 420 : W, tall = narrow ? (simple ? 390 : 480) : H, middle = narrow && !simple ? 285 : tall / 2;  // room for the buttons
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, root.clientWidth / wide), pw = Math.round(wide * ratio), ph = Math.round(tall * ratio);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      g.setTransform(pw / wide, 0, 0, pw / wide, 0, 0);
      var sky = g.createLinearGradient(0, 0, 0, tall); sky.addColorStop(0, "#f4f7fb"); sky.addColorStop(1, "#ffffff"); g.fillStyle = sky; g.fillRect(0, 0, wide, tall);
      // The camera circles around a point above the floor.
      var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), far = 3.4, zoom = closer * (narrow ? 390 : tall) * (sim.scene === "ball" ? 2.45 : 2.05), mid = sim.scene === "ball" ? 0.42 : 0.55;
      function view(x, y, z) {  // to the right, up, and away from the camera
        y -= mid;
        var a = cy * x - sy * z, b = sy * x + cy * z;
        return [a, cp * y - sp * b, far - (sp * y + cp * b)];
      }
      function screen(p) { return [wide / 2 + zoom * p[0] / p[2], middle - zoom * p[1] / p[2]]; }
      function at(x, y, z) { return screen(view(x, y, z)); }
      function path(points) { points.forEach(function (p, i) { g[i ? "lineTo" : "moveTo"](p[0], p[1]); }); }

      g.strokeStyle = "#dfe5ec"; g.lineWidth = 1; g.beginPath();
      for (var i = -5; i <= 5; ++i) { path([at(i * 0.2, 0, -1), at(i * 0.2, 0, 1)]); path([at(-1, 0, i * 0.2), at(1, 0, i * 0.2)]); }
      g.stroke();

      var x = sim.x, eye = [far * cp * sy, mid + far * sp, far * cp * cy], P = new Array(COUNT), S = new Array(COUNT), behind = new Uint8Array(COUNT), ball = sim.scene === "ball";
      for (i = 0; i < COUNT; ++i) {
        var X = x[3 * i], Y = x[3 * i + 1], Z = x[3 * i + 2];
        if (!(Math.abs(X) + Math.abs(Y) + Math.abs(Z) < 3)) { X = Y = Z = NaN; }
        P[i] = view(X, Y, Z); S[i] = screen(P[i]);
        if (ball) {  // is the ball between this point and the camera?
          var ex = eye[0] - X, ey = eye[1] - Y, ez = eye[2] - Z, l = Math.hypot(ex, ey, ez), ox = -X, oy = R - Y, oz = -Z, t = (ox * ex + oy * ey + oz * ez) / l;
          behind[i] = ox * ox + oy * oy + oz * oz - t * t < R * R ? (t > 0 ? 2 : 1) : 0;  // 0: beside the ball, 1: in front of it, 2: behind it
        }
      }
      last3 = { P: P, S: S, behind: behind, wide: wide, tall: tall, middle: middle, zoom: zoom, far: far, mid: mid, cy: cy, sy: sy, cp: cp, sp: sp, ball: ball ? view(0, R, 0) : null };
      // Shadows on the floor, with the light from above.
      g.fillStyle = "#d5dce5"; g.beginPath();
      function turned(c) {  // all outlines the same way round, or overlaps become holes
        if ((c[1][0] - c[0][0]) * (c[2][1] - c[0][1]) - (c[1][1] - c[0][1]) * (c[2][0] - c[0][0]) < 0) c.reverse();
      }
      function low(i) { return at(x[3 * i] - 0.12 * x[3 * i + 1], 0, x[3 * i + 2] - 0.12 * x[3 * i + 1]); }
      if (!sim.exploded) for (var r = 0; r < N - 1; r += 1) for (var k = 0; k < N - 1; k += 1) {
        var q = r * N + k, c = [low(q), low(q + 1), low(q + N + 1), low(q + N)];
        turned(c); path(c); g.closePath();
      }
      if (ball) { var ring = []; for (i = 0; i < 40; ++i) ring.push(at(R * Math.cos(i * 0.157) - 0.036, 0, R * Math.sin(i * 0.157) - 0.036)); turned(ring); path(ring); g.closePath(); }
      g.fill("nonzero");

      // Drawn before the ball, which then covers it: all that is partly behind the ball, and not in front of it.
      function layerOf(a, b, c) { return (a === 2 || b === 2 || c === 2) && a !== 1 && b !== 1 && c !== 1 ? 0 : 1; }
      function drawBall() {
        var b = view(0, R, 0), s = screen(b), size = zoom * R / Math.sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2] - R * R), shade = g.createRadialGradient(s[0] - size * 0.3, s[1] - size * 0.45, size * 0.1, s[0], s[1], size);
        shade.addColorStop(0, "#f6b48f"); shade.addColorStop(0.6, "#e07b4a"); shade.addColorStop(1, "#a9522a");
        g.beginPath(); g.arc(s[0], s[1], size, 0, 7); g.fillStyle = shade; g.fill();
      }
      var light = [-0.35, 0.85, 0.4], list = [[], []];
      if (springs) {
        var bins = {};
        for (i = 0; i < SPRINGS; ++i) if (share[i] === 1) {
          var a = from[i], b = to[i], now = Math.hypot(x[3 * a] - x[3 * b], x[3 * a + 1] - x[3 * b + 1], x[3 * a + 2] - x[3 * b + 2]) / rest[i] - 1;
          var level = Math.max(0, Math.min(5, Math.floor(now / 0.01) + 1)), layer = layerOf(behind[a], behind[b], behind[b]);
          if (now === now) (bins[layer + "" + level] = bins[layer + "" + level] || []).push([S[a], S[b]]);
        }
        var colors = ["#9db4d0", "#2a78d6", "#7a6bb5", "#b85a86", "#d9482f", "#b3140e"];
        [0, 1].forEach(function (layer) {
          if (layer && ball) drawBall();
          for (var j = 0; j < 6; ++j) if (bins[layer + "" + j]) { g.beginPath(); bins[layer + "" + j].forEach(path); g.strokeStyle = colors[j]; g.lineWidth = 0.9; g.stroke(); }
        });
      } else {
        var normals = new Float64Array(3 * COUNT);  // of each point: the mean of the surface around it
        for (r = 0; r < N; ++r) for (k = 0; k < N; ++k) {
          var i0 = 3 * (r * N + k), l0 = k ? i0 - 3 : i0, m0 = k < N - 1 ? i0 + 3 : i0, u0 = r ? i0 - 3 * N : i0, d0 = r < N - 1 ? i0 + 3 * N : i0;
          var ax = x[d0] - x[u0], ay = x[d0 + 1] - x[u0 + 1], az = x[d0 + 2] - x[u0 + 2], bx = x[m0] - x[l0], by = x[m0 + 1] - x[l0 + 1], bz = x[m0 + 2] - x[l0 + 2];
          normals[i0] = ay * bz - az * by; normals[i0 + 1] = az * bx - ax * bz; normals[i0 + 2] = ax * by - ay * bx;
        }
        for (r = 0; r < N - 1; ++r) for (k = 0; k < N - 1; ++k) [[0, 1, N], [1, N + 1, N]].forEach(function (t) {
          var o = r * N + k, a = o + t[0], b = o + t[1], c = o + t[2], z = P[a][2] + P[b][2] + P[c][2];
          if (z !== z) return;
          var nx = normals[3 * a] + normals[3 * b] + normals[3 * c], ny = normals[3 * a + 1] + normals[3 * b + 1] + normals[3 * c + 1], nz = normals[3 * a + 2] + normals[3 * b + 2] + normals[3 * c + 2], s = Math.hypot(nx, ny, nz) || 1;
          if (nx * (eye[0] - x[3 * a]) + ny * (eye[1] - x[3 * a + 1]) + nz * (eye[2] - x[3 * a + 2]) < 0) s = -s;
          var bright = 0.42 + 0.58 * Math.max(0, (nx * light[0] + ny * light[1] + nz * light[2]) / s), stripe = (Math.floor(r / 5) + Math.floor(k / 5)) % 2;
          var base = stripe ? [58, 128, 214] : [226, 236, 248];
          list[layerOf(behind[a], behind[b], behind[c])].push([z, a, b, c, "rgb(" + base.map(function (v) { return Math.round(v * bright); }).join(",") + ")"]);
        });
        [0, 1].forEach(function (layer) {
          if (layer && ball) drawBall();
          g.lineWidth = 0.7; g.lineJoin = "round";
          list[layer].sort(function (a, b) { return b[0] - a[0]; }).forEach(function (t) {
            g.beginPath(); path([S[t[1]], S[t[2]], S[t[3]]]); g.closePath(); g.fillStyle = g.strokeStyle = t[4]; g.fill(); g.stroke();
          });
        });
      }
      if (sim.scene === "hanging") [0, N - 1].forEach(function (i) { g.beginPath(); g.arc(S[i][0], S[i][1], 4, 0, 7); g.fillStyle = INK; g.fill(); });
      if (sim.hand && behind[sim.hand.point] !== 2) { var o = S[sim.hand.point]; g.beginPath(); g.arc(o[0], o[1], 9, 0, 7); g.strokeStyle = "#fff"; g.lineWidth = 4; g.stroke(); g.strokeStyle = INK; g.lineWidth = 1.8; g.stroke(); }
      if (springs) text("red: stretched by 4% or more", 12, tall - 12, 12, false, MUTED);
      if (!simple) {
        text(sim.time.toFixed(2) + " s", 12, 22, 14, true);
        if (sim.exploded) text(narrow ? "Exploded." : "Exploded. The calculated speeds grow without end.", 12, tall - 34, 14, true, RED);
      }
    }
    function show() {
      if (!simple) {
        [["ball", sim.scene === "ball"], ["hanging", sim.scene === "hanging"], ["semi", !explicit], ["explicit", explicit], ["springs", springs]].forEach(function (b) {
          buttons[b[0]].style.background = b[1] ? "#222" : "#fff"; buttons[b[0]].style.color = b[1] ? "#fff" : "#222"; buttons[b[0]].setAttribute("aria-pressed", b[1]);
        });
        buttons.play.textContent = running ? "Pause" : "Play";
        words.Stiffness.textContent = "Stiffness " + sim.stiffness.toFixed(sim.stiffness < 100 ? 1 : 0) + " N/m"; words["Time step"].textContent = "Time step " + (dt * 1000).toFixed(2) + " ms";
        words.Wind.textContent = sim.scene === "hanging" ? "Wind " + sim.wind.toFixed(1) + " m/s" : "Wind (hanging only)"; wind.disabled = sim.scene !== "hanging";
      }
      draw();
    }
    function advance(seconds) {
      var begin = performance.now();
      owed += seconds;
      while (owed >= dt && !sim.exploded) { sim.step(dt, explicit); owed -= dt; if (performance.now() - begin > 14) { owed = 0; break; } }  // a slow computer shows slow motion
    }
    function tick(now) {
      if (!running) return;
      advance(Math.min(0.034, Math.max(0, (now - last) / 1000))); last = now;
      if (simple && sim.time > 5) { sim.start(sim.scene); owed = 0; }
      if (sim.exploded) { running = false; if (held) release(); }
      if (running) { draw(); requestAnimationFrame(tick); } else show();
    }
    function run(on) { if (on === running) return show(); running = on; last = performance.now(); show(); if (on) requestAnimationFrame(tick); }
    root.clothTest = { sim: sim, ahead: function (s) { run(false); touched = true; while (s > 0 && !sim.exploded) { sim.step(dt, explicit); s -= dt; } show(); } };

    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !window.IntersectionObserver) root.clothTest.ahead(2);
    else new IntersectionObserver(function (e) { visible = e[0].isIntersecting; if (!visible) { if (held) release(); run(false); } else if (!touched) run(true); }, { threshold: 0.5 }).observe(canvas);
    window.addEventListener("resize", draw);
    show();
  }
  window.ClothModel = { Simulation: Simulation, side: N, radius: R };  // for the post about drawing it
  document.querySelectorAll(".cloth-demo").forEach(setup);
})();
