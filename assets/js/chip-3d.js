// Two small 3D scenes: an inverter with its parasitics, and three wires side by side. Drag to turn them.
// Used by the post about parasitics. Markup: <div class="cell-3d"> and <div class="wires-3d">, each with a static <img> inside as the fallback.
(function () {
  "use strict";
  function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
  var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;text-align:left";

  // Draws boxes from back to front, and lines, resistors and capacitors on top. Boxes: {a:[x,y,z], b:[x,y,z], c:[r,g,b], o:opacity}.
  function View(root, label, o, onDraw) {
    var canvas = add(root, "canvas", "display:block;width:100%;border:1px solid #cfd5dd;border-radius:4px;background:#fff;cursor:grab;touch-action:pan-y"), g = canvas.getContext("2d"), self = this, yaw = o.yaw, tilt = o.tilt, from = null;
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", label);
    canvas.addEventListener("pointerdown", function (e) { from = [e.clientX, e.clientY, yaw, tilt]; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = "grabbing"; });
    canvas.addEventListener("pointermove", function (e) { if (!from) return; yaw = from[2] + (e.clientX - from[0]) * 0.008; tilt = Math.min(1.45, Math.max(0.12, from[3] + (e.clientY - from[1]) * 0.006)); onDraw(); });
    ["pointerup", "pointercancel"].forEach(function (n) { canvas.addEventListener(n, function () { from = null; canvas.style.cursor = "grab"; }); });
    window.addEventListener("resize", function () { onDraw(); });
    var W, H, k;
    function project(p) {
      var x = p[0] - o.center[0], y = p[1] - o.center[1], z = p[2] - o.center[2], c = Math.cos(yaw), s = Math.sin(yaw), u = x * c - y * s, v = x * s + y * c;
      return [W / 2 + u * k, H * (o.low || 0.5) - (v * Math.sin(tilt) + z * Math.cos(tilt)) * k];
    }
    this.project = project;
    this.begin = function () {
      W = canvas.clientWidth || 700; H = Math.min(o.height, W * o.ratio); k = Math.min(W / o.span, H / o.tall); var R = window.devicePixelRatio || 1;
      canvas.width = Math.round(W * R); canvas.height = Math.round(H * R); canvas.style.height = H + "px"; g.setTransform(R, 0, 0, R, 0, 0); g.clearRect(0, 0, W, H); g.lineJoin = g.lineCap = "round";
    };
    this.boxes = function (list) {
      var eye = [-Math.sin(yaw) * Math.cos(tilt), -Math.cos(yaw) * Math.cos(tilt), Math.sin(tilt)];  // from the scene to the viewer
      // Two boxes are apart along at least one axis. If two axes disagree about who is in front, neither covers the other.
      function behind(p, q) { var yes = false, no = false; for (var i = 0; i < 3; ++i) { if (Math.abs(eye[i]) < 1e-3) continue; if (p.b[i] <= q.a[i] + 1e-9) { if (eye[i] > 0) yes = true; else no = true; } else if (q.b[i] <= p.a[i] + 1e-9) { if (eye[i] < 0) yes = true; else no = true; } } return yes && !no; }
      list.forEach(function (b) {
        var x = [], y = []; for (var i = 0; i < 8; ++i) { var p = project([i & 1 ? b.b[0] : b.a[0], i & 2 ? b.b[1] : b.a[1], i & 4 ? b.b[2] : b.a[2]]); x.push(p[0]); y.push(p[1]); }
        b.r = [Math.min.apply(0, x), Math.min.apply(0, y), Math.max.apply(0, x), Math.max.apply(0, y)]; b.done = 0;
      });
      function overlap(p, q) { return p.r[0] < q.r[2] && q.r[0] < p.r[2] && p.r[1] < q.r[3] && q.r[1] < p.r[3]; }
      function visit(b) { if (b.done) return; b.done = 1; list.forEach(function (q) { if (q !== b && !q.done && overlap(b, q) && behind(q, b)) visit(q); }); face(b); }
      function face(b) {
        [0, 1, 2].forEach(function (i) {
          var at = eye[i] > 0 ? b.b[i] : b.a[i], u = (i + 1) % 3, v = (i + 2) % 3, light = i === 2 ? 1 : i === 0 ? 0.86 : 0.72;
          if (Math.abs(eye[i]) < 1e-3) return;
          g.beginPath(); [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(function (c, n) { var p = []; p[i] = at; p[u] = c[0] ? b.b[u] : b.a[u]; p[v] = c[1] ? b.b[v] : b.a[v]; p = project(p); g[n ? "lineTo" : "moveTo"](p[0], p[1]); }); g.closePath();
          g.fillStyle = "rgba(" + b.c.map(function (x) { return Math.round(x * light); }).join() + "," + (b.o || 1) + ")"; g.fill();
          if (!b.plain) { g.strokeStyle = "rgba(30,35,45," + 0.4 * (b.o || 1) + ")"; g.lineWidth = 0.8; g.stroke(); }
        });
      }
      list.forEach(visit);
    };
    function path(points, color, width) { [["#fff", width + 3], [color, width]].forEach(function (s) { g.strokeStyle = s[0]; g.lineWidth = s[1]; g.beginPath(); points.forEach(function (l) { l.forEach(function (p, i) { g[i ? "lineTo" : "moveTo"](p[0], p[1]); }); }); g.stroke(); }); }
    this.capacitor = function (p, q, color) {
      p = project(p); q = project(q); var dx = q[0] - p[0], dy = q[1] - p[1], n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n; var m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], G = 3, S = 7;
      function at(a, b) { return [m[0] + dx * a - dy * b, m[1] + dy * a + dx * b]; }
      path([[p, at(-G, 0)], [at(-G, -S), at(-G, S)], [at(G, -S), at(G, S)], [at(G, 0), q]], color, 2.2);
    };
    this.resistor = function (p, q, color) {
      p = project(p); q = project(q); var dx = q[0] - p[0], dy = q[1] - p[1], n = Math.hypot(dx, dy) || 1, line = [p], i; dx /= n; dy /= n; var S = Math.min(5, n / 5), L = Math.min(n * 0.7, 44);
      for (i = 0; i <= 8; ++i) { var a = n / 2 - L / 2 + L * i / 8, b = i === 0 || i === 8 ? 0 : i % 2 ? S : -S; line.push([p[0] + dx * a - dy * b, p[1] + dy * a + dx * b]); }
      line.push(q); path([line], color, 2.2);
    };
    this.text = function (p, t, color, align, dx, dy) { p = project(p); g.font = "bold 12px Helvetica, Arial, sans-serif"; g.textAlign = align || "center"; g.lineWidth = 3.5; g.strokeStyle = "rgba(255,255,255,0.9)"; g.strokeText(t, p[0] + (dx || 0), p[1] + (dy || 0)); g.fillStyle = color || "#222"; g.fillText(t, p[0] + (dx || 0), p[1] + (dy || 0)); };
  }

  // ---- The inverter ----
  var SI = [236, 226, 210], WELL = [243, 236, 200], DIFF = [140, 206, 153], POLY = [229, 138, 138], METAL = [128, 176, 235], CONTACT = [70, 72, 78];
  function inverter() {
    var b = [], W = 0.9, y;
    function box(x0, y0, z0, x1, y1, z1, c, name) { b.push({ a: [x0, y0, z0], b: [x1, y1, z1], c: c, name: name, plain: name === "silicon" }); }
    // The silicon, with room for the diffusion in its surface
    box(0, 0, -0.42, W, 1.2, -0.12, SI, "silicon"); box(0, 1.2, -0.42, W, 2.6, -0.12, WELL, "silicon");
    [[0, 0.4, SI], [0.7, 1.2, SI], [1.2, 1.5, WELL], [2.1, 2.6, WELL]].forEach(function (r) { box(0, r[0], -0.12, W, r[1], 0, r[2], "silicon"); });
    [[0.4, 0.7, SI], [1.5, 2.1, WELL]].forEach(function (r) {
      box(0, r[0], -0.12, 0.15, r[1], 0, r[2], "silicon"); box(0.39, r[0], -0.12, 0.48, r[1], 0, r[2], "silicon"); box(0.72, r[0], -0.12, W, r[1], 0, r[2], "silicon");
      box(0.15, r[0], -0.12, 0.39, r[1], 0, DIFF, "diff"); box(0.48, r[0], -0.12, 0.72, r[1], 0, DIFF, "diff");
    });
    box(0.39, 0.25, 0.015, 0.48, 2.25, 0.14, POLY, "poly"); box(0.21, 0.96, 0.015, 0.39, 1.14, 0.14, POLY, "poly");
    box(0.24, 0.99, 0.14, 0.36, 1.11, 0.36, CONTACT, "contact");
    [[0.2, 0.49], [0.2, 1.74], [0.55, 0.49], [0.55, 1.74]].forEach(function (c) { box(c[0], c[1], 0, c[0] + 0.12, c[1] + 0.12, 0.36, CONTACT, "contact"); });
    [[0.15, 0.96, 0.39, 1.14], [0, 0, W, 0.24], [0.19, 0.24, 0.33, 0.64], [0, 2.36, W, 2.6], [0.19, 1.71, 0.33, 2.36], [0.54, 0.46, 0.68, 1.89]].forEach(function (m) { box(m[0], m[1], 0.36, m[2], m[3], 0.56, METAL, "metal"); });
    return b;
  }
  var PARTS = [
    { t: "Only the layers", s: "The same rectangles as above, now with their height. The space between them is filled with an insulator, which is left out here. Drag to turn it." },
    { t: "Source and drain ↔ silicon", c: "#1d7a3a", keep: ["diff"], s: "The diffusion lies in the silicon below it, but no current flows between them. Two conductors with nothing conducting in between: that's a capacitor. The larger the area and the edge, the more it stores. These are ad, as, pd and ps in the netlist." },
    { t: "Metal ↔ silicon", c: "#1b64be", keep: ["metal"], s: "The metal hangs above the silicon, with the insulator in between. That's a capacitor, too. When the output changes its voltage, this one has to be charged as well." },
    { t: "Metal ↔ metal beside it", c: "#d9480f", keep: ["metal"], s: "The output and the supply run side by side here. Their sides face each other like the two plates of a capacitor. This is the kind that lets one wire disturb another one." },
    { t: "Gate ↔ contact", c: "#8e44ad", keep: ["poly", "contact"], s: "The gate and the contact beside it are very close. My small extraction leaves this one out. (The capacitor between the gate and the channel below it is no parasitic. It's how the transistor works, and part of its model.)" },
    { t: "Resistance of metal and contacts", c: "#a61e4d", keep: ["metal", "contact"], s: "Everything that conducts still has a bit of resistance: the long thin metal, and each contact. In such a small cell, it hardly matters. In a wire of a millimeter, it does." }
  ];
  function cell(root) {
    root.textContent = "";
    var part = 0, boxes = inverter(), view = new View(root, "An inverter in 3D", { yaw: -0.95, tilt: 0.62, center: [0.45, 1.3, 0.02], span: 3.1, tall: 2.75, height: 430, ratio: 0.85 }, function () { draw(); });
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:6px;margin:8px 0"), say = add(root, "div", "font-size:14px;min-height:6.5em"); say.setAttribute("aria-live", "polite");
    var buttons = PARTS.map(function (p, i) { var b = add(row, "button", CSS); b.type = "button"; b.textContent = p.t; b.addEventListener("click", function () { part = i; draw(); }); return b; });
    function draw() {
      var p = PARTS[part]; view.begin();
      boxes.forEach(function (b) { b.o = !part ? 1 : p.keep.indexOf(b.name) >= 0 ? 0.92 : b.name === "silicon" ? 0.3 : 0.22; });
      view.boxes(boxes);
      if (part === 1) [[0.27, 0.55], [0.6, 0.55], [0.27, 1.8], [0.6, 1.8]].forEach(function (c) { view.capacitor([c[0], c[1], -0.1], [c[0], c[1], -0.42], p.c); });
      if (part === 2) { [0.8, 1.0, 1.3].forEach(function (y) { view.capacitor([0.61, y, 0.36], [0.61, y, -0.02], p.c); }); }
      if (part === 3) [1.74, 1.86].forEach(function (y) { view.capacitor([0.33, y, 0.46], [0.54, y, 0.46], p.c); });
      if (part === 4) [[0.55, 1], [0.32, 0]].forEach(function (c) { [0.55, 1.8].forEach(function (y) { view.capacitor(c[1] ? [0.48, y, 0.1] : [0.39, y, 0.1], [c[0], y, 0.1], p.c); }); });
      if (part === 5) { view.resistor([0.61, 0.62, 0.56], [0.61, 1.72, 0.56], p.c); view.resistor([0.61, 0.55, 0.4], [0.61, 0.55, 0], p.c); view.resistor([0.26, 1.8, 0.4], [0.26, 1.8, 0], p.c); }
      view.text([0.45, 0.12, 0.56], "ground"); view.text([0.45, 2.48, 0.56], "supply"); view.text([0.15, 1.05, 0.56], "a", "#222", "end", -4, 0); view.text([0.68, 1.2, 0.56], "y", "#222", "start", 6, 4);
      buttons.forEach(function (b, i) { b.style.background = i === part ? "#dbe7f7" : "#fff"; b.style.borderColor = i === part ? "#4a7ab5" : "#999"; });
      say.textContent = p.s;
    }
    draw();
  }

  // ---- Three wires ----
  var CASES = [
    { t: "Neighbors rise, too", m: [0, 1.2], n: [0, 1.2], d: "42 ps", c: 37 },
    { t: "Neighbors stay at 0 V", m: [0, 1.2], n: [0, 0], d: "65 ps", c: 118 },
    { t: "Neighbors fall", m: [0, 1.2], n: [1.2, 0], d: "103 ps", c: 198 },
    { t: "Only the neighbors rise", m: [0, 0], n: [0, 1.2], bump: 0.27 }
  ];
  function wires(root) {
    root.textContent = "";
    var at = 1, t = 1, timer = 0, view = new View(root, "Three wires side by side in 3D", { yaw: -0.55, tilt: 0.5, center: [0.12, 0, 0.05], span: 3.7, tall: 1.95, height: 350, ratio: 0.62 }, function () { draw(); });
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:6px;margin:8px 0"), say = add(root, "div", "font-size:14px;min-height:8em"); say.setAttribute("aria-live", "polite");
    var buttons = CASES.map(function (c, i) { var b = add(row, "button", CSS); b.type = "button"; b.textContent = c.t; b.addEventListener("click", function () { at = i; t = 0; cancelAnimationFrame(timer); var start = 0; (function go(now) { if (now && !start) start = now; t = now ? Math.min(1, (now - start) / 1600) : 0; draw(); if (t < 1) timer = requestAnimationFrame(go); })(); }); return b; });
    function color(v) { var z = Math.max(0, Math.min(1, v / 1.2)); return [120 + 124 * z, 134 - 20 * z, 150 - 102 * z].map(Math.round); }
    function draw() {
      var c = CASES[at], s = t * t * (3 - 2 * t), m = c.m[0] + (c.m[1] - c.m[0]) * s, n = c.n[0] + (c.n[1] - c.n[0]) * s, L = 1.1;
      if (c.bump) m = c.bump * Math.sin(Math.PI * Math.min(1, t * 1.05)); view.begin();
      var list = [{ a: [-L - 0.1, -0.75, -0.34], b: [L + 0.1, 0.75, -0.3], c: [205, 210, 217], o: 0.8 }];
      [-0.42, 0, 0.42].forEach(function (y, i) { list.push({ a: [-L, y - 0.09, 0], b: [L, y + 0.09, 0.34], c: color(i === 1 ? m : n) }); });
      view.boxes(list);
      [-0.8, -0.27, 0.27, 0.8].forEach(function (x) { [[-0.33, -0.09], [0.09, 0.33]].forEach(function (y) { view.capacitor([x, y[0], 0.3], [x, y[1], 0.3], "#d6001c"); }); });
      view.capacitor([L, 0, 0.02], [L, 0, -0.3], "#495057"); view.text([L + 0.1, 0.75, -0.3], "layer below: 0 V", "#495057", "end", -6, -14);
      view.text([-L, 0, 0.34], "our wire: " + m.toFixed(1) + " V", "#222", "end", -4, 0); view.text([-L, 0.42, 0.34], "neighbor: " + n.toFixed(1) + " V", "#222", "end", -4, -4); view.text([-L, -0.42, 0.34], "neighbor: " + n.toFixed(1) + " V", "#222", "end", -4, 6);
      buttons.forEach(function (b, i) { b.style.background = i === at ? "#dbe7f7" : "#fff"; b.style.borderColor = i === at ? "#4a7ab5" : "#999"; });
      var a = c.m[0] - c.n[0], z = c.m[1] - c.n[1], v = function (x) { return (Math.round(x * 10) / 10 || 0).toFixed(1).replace("-", "−") + " V"; };
      say.textContent = ""; function line(text, bold) { var e = add(say, "div", bold ? "font-weight:bold" : ""); e.textContent = text; }
      if (c.bump) {
        line("Our wire should stay at 0 V. But the capacitors resist any change of the difference between the wires, so they pull it up with them.");
        line("It gets up to 0.27 V, until its own inverter has pulled it down again.", true);
      } else {
        line("Our wire minus neighbor, before: " + v(a) + ", after: " + v(z) + ". Change: " + v(z - a) + ".");
        line(z === a ? "The difference stays the same, so the red capacitors don't need any charge. It's as if they weren't there." : z - a > 2 ? "The difference turns around, from one side to the other. The red capacitors need twice as much charge as with quiet neighbors." : "The red capacitors have to be charged once, like those to the layer below.");
        line("For the inverter that drives our wire, all this looks like " + c.c + " fF. Delay: " + c.d + ".", true);
      }
    }
    draw();
  }
  function init() { document.querySelectorAll(".cell-3d").forEach(cell); document.querySelectorAll(".wires-3d").forEach(wires); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
