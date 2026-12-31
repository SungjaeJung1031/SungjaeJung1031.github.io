// A small renderer that writes every pixel itself, without the graphics card. Used by the post about drawing a mesh.
// It needs cloth.js for the motion. Markup: <div class="pixel-demo"> with a static <img> inside as the fallback;
// data-simple leaves out the controls and goes through the steps by itself.
(function () {
  "use strict";
  var model = window.ClothModel, SIDE = model.side, R = model.radius, CLOTH = SIDE * SIDE, RINGS = 20, AROUND = 40, SHADOW = 400;
  var LAMP = [-1.6, 3.6, 1.6], TARGET = [0, 0.34, 0], BACK = [242, 247, 252];
  var STEPS = ["Points", "Lines", "Filled", "Depth buffer", "Flat light", "Smooth light", "Shadow"];
  var NOTES = ["Only the points of the mesh, moved to their place in the picture.",
    "The sides of all triangles. Nothing hides anything yet.",
    "Wrong on purpose: the triangles are painted in the order of the list. The ball comes last, so it covers the cloth that lies on it.",
    "The same list in the same order. But now a pixel is painted only if the new triangle is closer than what is there.",
    "One brightness for each triangle, so all their edges show.",
    "The normals are mixed inside each triangle, so the same surface looks round.",
    "Places that the lamp can't see are darker."];

  // The scene as one mesh: the floor, the ball, and the cloth, whose points move.
  var points = [], triangles = [], colors = [];
  function triangle(a, b, c, color) { triangles.push(a, b, c); colors.push(color[0], color[1], color[2]); }
  (function () {
    var r, k, floor = [236, 239, 244], ball = [230, 128, 77], pale = [230, 240, 250], blue = [59, 128, 214];
    [[-1.2, -1.2], [1.2, -1.2], [1.2, 1.2], [-1.2, 1.2]].forEach(function (p) { points.push(p[0], 0, p[1]); });
    triangle(0, 3, 1, floor); triangle(1, 3, 2, floor);
    for (r = 0; r <= RINGS; ++r) for (k = 0; k < AROUND; ++k) {
      var a = Math.PI * r / RINGS, b = 2 * Math.PI * k / AROUND;
      points.push(R * Math.sin(a) * Math.cos(b), R + R * Math.cos(a), R * Math.sin(a) * Math.sin(b));
    }
    // The cloth comes before the ball, so that step 3 goes visibly wrong.
    var first = points.length / 3;
    for (r = 0; r < SIDE - 1; ++r) for (k = 0; k < SIDE - 1; ++k) {
      var o = first + r * SIDE + k, color = (Math.floor(r / 5) + Math.floor(k / 5)) % 2 ? blue : pale;
      triangle(o, o + SIDE, o + 1, color); triangle(o + 1, o + SIDE, o + SIDE + 1, color);
    }
    for (r = 0; r < RINGS; ++r) for (k = 0; k < AROUND; ++k) {
      var p = 4 + r * AROUND + k, q = 4 + r * AROUND + (k + 1) % AROUND;
      if (r > 0) triangle(p, q, p + AROUND, ball);
      if (r + 1 < RINGS) triangle(q, q + AROUND, p + AROUND, ball);
    }
  })();
  var FIRST = points.length / 3, POINTS = FIRST + CLOTH, COUNT = triangles.length / 3;
  triangles = new Uint16Array(triangles);

  function camera(eye, target, zoom, width, height) {
    var f = unit([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]), r = unit([-f[2], 0, f[0]]);
    return { eye: eye, f: f, r: r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], zoom: zoom, width: width, height: height };
  }
  function unit(v) { var l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
  function project(c, x, y, z, out, i) {  // across, down, and 1 / distance
    x -= c.eye[0]; y -= c.eye[1]; z -= c.eye[2];
    var near = 1 / (x * c.f[0] + y * c.f[1] + z * c.f[2]);
    out[i] = c.width / 2 + c.zoom * (x * c.r[0] + y * c.r[1] + z * c.r[2]) * near;
    out[i + 1] = c.height / 2 - c.zoom * (x * c.u[0] + y * c.u[1] + z * c.u[2]) * near;
    out[i + 2] = near;
  }

  function Renderer() {
    this.x = new Float64Array(3 * POINTS); this.x.set(points); this.n = new Float64Array(3 * POINTS);
    this.s = new Float64Array(3 * POINTS); this.l = new Float64Array(3 * POINTS); this.map = new Float32Array(SHADOW * SHADOW);
    this.width = 0;
  }
  Renderer.prototype.size = function (w, h) {
    if (this.width === w && this.height === h) return;
    this.width = w; this.height = h; this.depth = new Float32Array(w * h); this.image = new ImageData(w, h);
  };
  Renderer.prototype.normals = function () {
    var n = this.n, x = this.x;
    n.fill(0);
    for (var t = 0; t < 3 * COUNT; t += 3) {
      var a = 3 * triangles[t], b = 3 * triangles[t + 1], c = 3 * triangles[t + 2];
      var ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      n[a] += nx; n[a + 1] += ny; n[a + 2] += nz; n[b] += nx; n[b + 1] += ny; n[b + 2] += nz; n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
    }
    for (var i = 0; i < 3 * POINTS; i += 3) { var l = Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  };
  // What the lamp sees: only the closeness of the nearest surface.
  Renderer.prototype.shadows = function () {
    var c = this.lamp = camera(LAMP, TARGET, 2.2 * SHADOW, SHADOW, SHADOW), s = this.l, map = this.map;
    for (var i = 0; i < 3 * POINTS; i += 3) project(c, this.x[i], this.x[i + 1], this.x[i + 2], s, i);
    map.fill(0);
    for (var t = 0; t < 3 * COUNT; t += 3) {
      var a = 3 * triangles[t], b = 3 * triangles[t + 1], d = 3 * triangles[t + 2];
      var area = (s[b] - s[a]) * (s[d + 1] - s[a + 1]) - (s[b + 1] - s[a + 1]) * (s[d] - s[a]);
      if (!area) continue;
      var x0 = Math.max(0, Math.floor(Math.min(s[a], s[b], s[d]))), x1 = Math.min(SHADOW - 1, Math.floor(Math.max(s[a], s[b], s[d]))), y0 = Math.max(0, Math.floor(Math.min(s[a + 1], s[b + 1], s[d + 1]))), y1 = Math.min(SHADOW - 1, Math.floor(Math.max(s[a + 1], s[b + 1], s[d + 1])));
      for (var y = y0; y <= y1; ++y) for (var x = x0; x <= x1; ++x) {
        var wa = ((s[d] - s[b]) * (y + 0.5 - s[b + 1]) - (s[d + 1] - s[b + 1]) * (x + 0.5 - s[b])) / area, wb = ((s[a] - s[d]) * (y + 0.5 - s[d + 1]) - (s[a + 1] - s[d + 1]) * (x + 0.5 - s[d])) / area, wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        var near = wa * s[a + 2] + wb * s[b + 2] + wc * s[d + 2];
        if (near > map[y * SHADOW + x]) map[y * SHADOW + x] = near;
      }
    }
  };
  Renderer.prototype.draw = function (c, step, depths) {
    var w = this.width, h = this.height, out = this.image.data, depth = this.depth, s = this.s, x = this.x, n = this.n, i, t;
    for (i = 0; i < out.length; i += 4) { out[i] = BACK[0]; out[i + 1] = BACK[1]; out[i + 2] = BACK[2]; out[i + 3] = 255; }
    depth.fill(0);
    for (i = 0; i < 3 * POINTS; i += 3) project(c, x[i], x[i + 1], x[i + 2], s, i);
    function put(px, py, r, g, b) { px = Math.floor(px); py = Math.floor(py); if (px < 0 || py < 0 || px >= w || py >= h) return; var o = 4 * (py * w + px); out[o] = r; out[o + 1] = g; out[o + 2] = b; }
    if (step === 0) {
      for (i = 0; i < POINTS; ++i) { var ink = i < 4 ? [120, 120, 120] : i < FIRST ? [220, 110, 60] : [30, 90, 180], dots = w > 400 ? 2 : 1; for (var q = 0; q < dots * dots; ++q) put(s[3 * i] + q % dots, s[3 * i + 1] + Math.floor(q / dots), ink[0], ink[1], ink[2]); }
      return;
    }
    if (step === 1) {
      for (t = 0; t < 3 * COUNT; t += 3) for (var e = 0; e < 3; ++e) {
        var p = 3 * triangles[t + e], o = 3 * triangles[t + (e + 1) % 3], many = Math.ceil(Math.max(Math.abs(s[p] - s[o]), Math.abs(s[p + 1] - s[o + 1]), 1)), tone = t < 6 ? [150, 155, 165] : triangles[t] < FIRST ? [230, 160, 125] : [60, 115, 190];
        for (i = 0; i <= many; ++i) put(s[p] + (s[o] - s[p]) * i / many, s[p + 1] + (s[o + 1] - s[p + 1]) * i / many, tone[0], tone[1], tone[2]);
      }
      return;
    }
    if (step === 6) this.shadows();
    var lamp = this.lamp, map = this.map, tested = step >= 3 || depths, spot = [0, 0, 0], eye = c.eye;
    for (t = 0; t < 3 * COUNT; t += 3) {
      var A = 3 * triangles[t], B = 3 * triangles[t + 1], C = 3 * triangles[t + 2];
      if (s[A + 2] <= 0 || s[B + 2] <= 0 || s[C + 2] <= 0) continue;
      var ax = s[A], ay = s[A + 1], bx = s[B], by = s[B + 1], cx = s[C], cy = s[C + 1], area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (!area) continue;
      var x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
      var red = colors[t], green = colors[t + 1], blue = colors[t + 2], light = 1;
      if (step === 4) {  // one brightness for the whole triangle
        var ux = x[B] - x[A], uy = x[B + 1] - x[A + 1], uz = x[B + 2] - x[A + 2], vx = x[C] - x[A], vy = x[C + 1] - x[A + 1], vz = x[C + 2] - x[A + 2];
        light = shine(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx, x[A], x[A + 1], x[A + 2], true);
      }
      var da = -(cy - by) / area, db = -(ay - cy) / area;  // how the weights change from one pixel to the next
      for (var py = y0; py <= y1; ++py) {
        var wa = ((cx - bx) * (py + 0.5 - by) - (cy - by) * (x0 + 0.5 - bx)) / area, wb = ((ax - cx) * (py + 0.5 - cy) - (ay - cy) * (x0 + 0.5 - cx)) / area, at = py * w + x0;
        for (var px = x0; px <= x1; ++px, ++at, wa += da, wb += db) {
          var wc = 1 - wa - wb;
          if (wa < 0 || wb < 0 || wc < -1e-12) continue;
          var ka = wa * s[A + 2], kb = wb * s[B + 2], kc = wc * s[C + 2], near = ka + kb + kc;
          if (tested) { if (near <= depth[at]) continue; depth[at] = near; }
          if (step >= 5) {
            ka /= near; kb /= near; kc /= near;
            var X = ka * x[A] + kb * x[B] + kc * x[C], Y = ka * x[A + 1] + kb * x[B + 1] + kc * x[C + 1], Z = ka * x[A + 2] + kb * x[B + 2] + kc * x[C + 2];
            var NX = ka * n[A] + kb * n[B] + kc * n[C], NY = ka * n[A + 1] + kb * n[B + 1] + kc * n[C + 1], NZ = ka * n[A + 2] + kb * n[B + 2] + kc * n[C + 2], lit = true;
            if (step === 6) {
              var up = (NX * (LAMP[0] - X) + NY * (LAMP[1] - Y) + NZ * (LAMP[2] - Z) < 0 ? -0.012 : 0.012) / (Math.sqrt(NX * NX + NY * NY + NZ * NZ) || 1);
              project(lamp, X + up * NX, Y + up * NY, Z + up * NZ, spot, 0);
              if (spot[0] >= 0 && spot[1] >= 0 && spot[0] < SHADOW && spot[1] < SHADOW) lit = 1 / spot[2] < 1 / map[Math.floor(spot[1]) * SHADOW + Math.floor(spot[0])] + 0.006;
            }
            light = shine(NX, NY, NZ, X, Y, Z, lit);
          }
          var k = 4 * at;
          out[k] = red * light; out[k + 1] = green * light; out[k + 2] = blue * light;
        }
      }
    }
    if (depths) for (i = 0; i < w * h; ++i) { var v = depth[i] ? Math.max(0, Math.min(255, 255 * (depth[i] - 0.2) / 0.26)) : 0; out[4 * i] = out[4 * i + 1] = out[4 * i + 2] = v; }

    function shine(nx, ny, nz, X, Y, Z, lit) {
      if (!lit) return 0.4;
      if (nx * (eye[0] - X) + ny * (eye[1] - Y) + nz * (eye[2] - Z) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      var lx = LAMP[0] - X, ly = LAMP[1] - Y, lz = LAMP[2] - Z, direct = (nx * lx + ny * ly + nz * lz) / Math.sqrt((nx * nx + ny * ny + nz * nz) * (lx * lx + ly * ly + lz * lz));
      return 0.4 + 0.6 * (direct > 0 ? direct : 0);
    }
  };

  function setup(root) {
    var simple = root.hasAttribute("data-simple"), canvas = document.createElement("canvas"), g = canvas.getContext("2d"), stage = document.createElement("div");
    var sim = new model.Simulation(), renderer = new Renderer(), yaw = 0.55, pitch = 0.42, closer = 1, step = simple ? 0 : 6, depths = false, wanted = 1, running = false, touched = false, last = 0, owed = 0, clock = 0, cost = 0;
    canvas.style.cssText = "display:block;width:100%;height:auto;image-rendering:pixelated";
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", root.querySelector("img").alt);
    stage.style.cssText = "position:relative"; root.textContent = ""; stage.appendChild(canvas); root.appendChild(stage);
    sim.start("ball");
    var css = "font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap;";
    var name = document.createElement("div"), info = document.createElement("div"), note = document.createElement("div"), buttons = [], play, show, words;
    name.style.cssText = "position:absolute;left:10px;top:8px;font-size:15px;font-weight:bold;color:#222"; stage.appendChild(name);
    function makeRow() { var d = document.createElement("div"); d.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0"; root.appendChild(d); return d; }
    function makeButton(row, text, action) { var b = document.createElement("button"); b.type = "button"; b.textContent = text; b.style.cssText = css + "padding:4px 10px"; b.addEventListener("click", action); row.appendChild(b); return b; }
    if (!simple) {
      var top = makeRow(), second = makeRow();
      buttons = STEPS.map(function (s, i) { return makeButton(top, (i + 1) + ". " + s, function () { step = i; depths = false; refresh(); }); });
      note.style.cssText = "font-size:14px;color:#222;margin:8px 0 2px;min-height:3em"; root.insertBefore(note, second);
      show = makeButton(second, "Show the depths", function () { depths = !depths; if (depths && step < 3) step = 3; refresh(); });
      play = makeButton(second, "Pause", function () { touched = true; run(!running); });
      makeButton(second, "Drop again", function () { touched = true; sim.start("ball"); owed = 0; run(true); });
      var line = document.createElement("label"), slider = document.createElement("input");
      words = document.createElement("span"); line.style.cssText = "display:flex;align-items:center;gap:10px;margin:6px 0 0;font-size:14px;font-weight:normal"; words.style.cssText = "min-width:172px";
      slider.type = "range"; slider.min = Math.log(0.06); slider.max = 0; slider.step = "any"; slider.value = 0; slider.style.cssText = "flex:1;min-width:0"; slider.setAttribute("aria-label", "Number of pixels");
      slider.addEventListener("input", function () { wanted = Math.exp(Number(slider.value)); refresh(); });
      line.appendChild(words); line.appendChild(slider); root.appendChild(line);
      view();
    }
    info.style.cssText = "font-size:13px;color:#555;margin:4px 0 0"; root.appendChild(info);
    if (simple) info.textContent = "Each pixel is calculated by a small program in this page, not by the graphics card.";

    function view() {  // the same buttons as in the post before
      var box = document.createElement("div");
      box.style.cssText = "position:absolute;top:6px;right:6px;display:grid;grid-template-columns:repeat(3,32px);gap:3px;touch-action:manipulation";
      [["\u2212", "Farther away", function (t) { closer *= Math.exp(-t); }], ["\u2191", "Look from higher up", function (t) { pitch += t; }], ["+", "Closer", function (t) { closer *= Math.exp(t); }],
        ["\u2190", "Turn to the left", function (t) { yaw -= 1.4 * t; }], ["\u21ba", "Back to the first view", null], ["\u2192", "Turn to the right", function (t) { yaw += 1.4 * t; }],
        null, ["\u2193", "Look from lower down", function (t) { pitch -= t; }]].forEach(function (d) {
        if (!d) { box.appendChild(document.createElement("span")); return; }
        var b = document.createElement("button"), on = false, before = 0;
        b.type = "button"; b.textContent = d[0]; b.title = d[1]; b.setAttribute("aria-label", d[1]);
        b.style.cssText = css + "width:32px;height:32px;padding:0;font-size:17px;line-height:1;background:rgba(255,255,255,0.85);user-select:none;-webkit-user-select:none;-webkit-touch-callout:none";
        function turn(t) { d[2](t); pitch = Math.max(0.05, Math.min(1.3, pitch)); closer = Math.max(0.6, Math.min(4, closer)); if (!running) draw(); }
        function hold(now) { if (!on) return; turn(Math.min(0.05, Math.max(0, (now - before) / 1000))); before = now; requestAnimationFrame(hold); }
        if (d[2]) {
          b.addEventListener("pointerdown", function (e) { if (e.button > 0) return; b.setPointerCapture(e.pointerId); on = true; before = performance.now(); turn(0.06); requestAnimationFrame(hold); });
          ["pointerup", "pointercancel", "lostpointercapture"].forEach(function (n) { b.addEventListener(n, function () { on = false; }); });
          b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
          b.addEventListener("click", function (e) { if (e.detail === 0) turn(0.12); });
        } else b.addEventListener("click", function () { yaw = 0.55; pitch = 0.42; closer = 1; if (!running) draw(); });
        box.appendChild(b);
      });
      stage.appendChild(box);
    }
    function draw() {
      var room = root.clientWidth || 760, narrow = room < 520, full = Math.min(760, Math.round(room * Math.min(2, window.devicePixelRatio || 1))), w = Math.max(40, Math.round(full * wanted)), h = Math.round(w * (narrow ? 0.95 : 0.56));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      var begin = performance.now(), far = 3.4, eye = [TARGET[0] + far * Math.cos(pitch) * Math.sin(yaw), TARGET[1] + far * Math.sin(pitch), TARGET[2] + far * Math.cos(pitch) * Math.cos(yaw)];
      renderer.size(w, h); renderer.x.set(sim.x, 3 * FIRST);
      if (step >= 5) renderer.normals();
      renderer.draw(camera(eye, TARGET, closer * (narrow ? 2.05 : 1.62) * w, w, h), step, depths);
      g.putImageData(renderer.image, 0, 0);
      cost = cost ? 0.95 * cost + 0.05 * (performance.now() - begin) : performance.now() - begin;
      name.textContent = simple ? STEPS[step] : ""; if (depths) name.textContent = "The depth buffer: the brighter, the nearer";
      name.style.color = depths ? "#fff" : "#222";
      if (!simple) { words.textContent = w + " \u00d7 " + h + " pixels"; info.textContent = COUNT.toLocaleString("en-US") + " triangles, about " + cost.toFixed(cost < 10 ? 1 : 0) + " ms for one picture on your device."; }
    }
    function refresh() {
      cost = 0;
      buttons.forEach(function (b, i) { b.style.background = i === step ? "#222" : "#fff"; b.style.color = i === step ? "#fff" : "#222"; b.setAttribute("aria-pressed", i === step); });
      note.textContent = depths ? "The depth buffer itself, as a picture. Each pixel holds how close its content is." : NOTES[step];
      if (show) { show.style.background = depths ? "#222" : "#fff"; show.style.color = depths ? "#fff" : "#222"; show.setAttribute("aria-pressed", depths); play.textContent = running ? "Pause" : "Play"; }
      draw();
    }
    function advance(seconds) { var begin = performance.now(); owed += seconds; while (owed >= 0.001) { sim.step(0.001, false); owed -= 0.001; if (performance.now() - begin > 12) { owed = 0; break; } } }
    function tick(now) {
      if (!running) return;
      var passed = Math.min(0.034, Math.max(0, (now - last) / 1000)); last = now;
      if (sim.time < 6) advance(passed);
      if (simple) { clock += passed; yaw += 0.12 * passed; step = Math.floor(clock / 1.6) % (STEPS.length + 1); if (step === STEPS.length) step = STEPS.length - 1; if (clock > 1.6 * (STEPS.length + 1)) { clock = 0; yaw = 0.55; sim.start("ball"); owed = 0; } }
      draw(); requestAnimationFrame(tick);
    }
    function run(on) { if (on === running) return refresh(); running = on; last = performance.now(); refresh(); if (on) requestAnimationFrame(tick); }
    root.pixelTest = { set: function (s, d, t, y) { touched = true; run(false); sim.start("ball"); while (sim.time < t) sim.step(0.001, false); step = s; depths = d; if (y !== undefined) yaw = y; refresh(); } };

    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !window.IntersectionObserver) root.pixelTest.set(6, false, 2.2);
    else new IntersectionObserver(function (e) { if (!e[0].isIntersecting) run(false); else if (!touched) run(true); }, { threshold: 0.5 }).observe(canvas);
    window.addEventListener("resize", draw);
    refresh();
  }
  document.querySelectorAll(".pixel-demo").forEach(setup);
})();
