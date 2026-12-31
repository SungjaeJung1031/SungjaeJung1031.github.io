// The same 4 bit adder in a digital and in a small transistor simulator. Used by the post about the kinds of simulation.
// Markup: <div class="adder-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  // Each gate: its inputs, then its output. Two inputs are a NAND, one is an inverter. Made by Yosys from one line of Verilog.
  var CELLS = "a3:n13 b3:n14 a2:n15 b2:n16 a1:n17 b1:n18 a0:n19 b0:n20 a3:b3:n21 a2:b2:n22 n15:n16:n23 n22:n23:n24 n24:n25 a1:b1:n26 a0:b0:n27 n27:n28 n17:n18:n29 n26:n29:n30 n30:n31 n28:n31:n32 n26:n32:n33 n33:n34 n25:n33:n35 n22:n35:n36 n36:n37 n13:n14:n38 n21:n38:n39 n39:n40 n36:n40:n41 n21:n41:sum4 n27:n30:n42 n32:n42:n43 n43:sum1 n24:n34:n44 n35:n44:n45 n45:sum2 n37:n39:n46 n41:n46:n47 n47:sum3 n19:n20:n48 n27:n48:n49 n49:sum0"
    .split(" ").map(function (c) { c = c.split(":"); return { y: c.pop(), pins: c }; });
  var VDD = 1.8, VT = 0.45, LAMBDA = 0.1, END = 640, DT = 0.1, BLUE = "#2a78d6", ORANGE = "#eb6834", INK = "#222", MUTED = "#555", GRID = "#e3e5e8";
  // Delays in ps by the number of gates that hang on the output, measured with ngspice: [rise, fall].
  var DELAY = { inv: { 1: [25, 25] }, nand: { 1: [36, 28], 2: [44, 36], 3: [52, 43] } };
  var fan = {};
  CELLS.forEach(function (c) { c.pins.forEach(function (p) { fan[p] = (fan[p] || 0) + 1; }); });

  function inputs(pair) { var v = {}; for (var i = 0; i < 4; ++i) { v["a" + i] = pair[0] >> i & 1; v["b" + i] = pair[1] >> i & 1; } return v; }
  function logic(c, v) { return c.pins.every(function (p) { return v[p]; }) ? 0 : 1; }
  function settle(v) { for (var k = 0; k < 20; ++k) CELLS.forEach(function (c) { v[c.y] = logic(c, v); }); return v; }

  // Digital: a list of coming events. Nothing is calculated between them.
  function digital(from, to) {
    var v = settle(inputs(from)), queue = [], waiting = {}, count = 0, waves = {}, users = {};
    for (var i = 0; i < 5; ++i) waves["sum" + i] = [[0, v["sum" + i]]];
    CELLS.forEach(function (c) { c.pins.forEach(function (p) { (users[p] = users[p] || []).push(c); }); });
    function react(net, time) {
      (users[net] || []).forEach(function (c) {
        var next = logic(c, v), coming = waiting[c.y];
        if (coming && coming.value === next) return;
        if (coming) { coming.off = true; delete waiting[c.y]; }
        if (next === v[c.y]) return;
        var e = { time: time + DELAY[c.pins.length > 1 ? "nand" : "inv"][Math.max(1, fan[c.y] || 1)][next ? 0 : 1], net: c.y, value: next };
        waiting[c.y] = e; queue.push(e);
      });
    }
    var start = inputs(to);
    Object.keys(start).forEach(function (n) { if (v[n] !== start[n]) { ++count; v[n] = start[n]; react(n, 25); } });  // 25: the middle of the ramp
    while (queue.length) {
      queue.sort(function (a, b) { return b.time - a.time; });
      var e = queue.pop();
      if (e.off) continue;
      delete waiting[e.net]; v[e.net] = e.value; ++count;
      if (waves[e.net]) waves[e.net].push([e.time, e.value]);
      react(e.net, e.time);
    }
    return { waves: waves, count: count };
  }

  // Transistors: every voltage, in steps of 0.1 ps. The simplest formula for the current, and one capacitor at each node.
  function current(k, vg, vd, vs) {  // from d to s, for a transistor that conducts with a high gate
    if (vd < vs) return -current(k, vg, vs, vd);
    var on = vg - vs - VT, d = vd - vs;
    if (on <= 0) return 0;
    return k * (d < on ? (on - d / 2) * d : on * on / 2) * (1 + LAMBDA * d);
  }
  function analog(from, to, wires) {
    var v = settle(inputs(from)), index = {}, x = [], cap = [], waves = {}, a = inputs(from), b = inputs(to), n = 0;
    function node(name, volts, c) { index[name] = n++; x.push(volts); cap.push(c); }
    Object.keys(a).forEach(function (p) { node(p, a[p] * VDD, 0); });
    CELLS.forEach(function (c, i) {
      node(c.y, v[c.y] * VDD, 6.2 + 7.6 * (fan[c.y] || 0) + (c.y.slice(0, 3) === "sum" ? 5 : 0) + (wires ? 6 * Math.max(1, fan[c.y] || 1) : 0));
      if (c.pins.length > 1) node("m" + i, v[c.pins[1]] ? 0 : VDD - VT, 3.4);
    });
    var gates = CELLS.map(function (c, i) { return { y: index[c.y], a: index[c.pins[0]], b: c.pins.length > 1 ? index[c.pins[1]] : -1, m: index["m" + i] }; });
    var sums = [0, 1, 2, 3, 4].map(function (i) { waves["sum" + i] = []; return index["sum" + i]; }), pins = Object.keys(a), I = new Float64Array(n), WN = 0.3 * 1.2 / 0.18, WP = 0.075 * 2 / 0.18, WI = 0.3 * 0.6 / 0.18;  // mA per V squared
    for (var s = -1000; s <= END / DT; ++s) {
      var ramp = Math.max(0, Math.min(1, s * DT / 50)), k;
      for (k = 0; k < 8; ++k) x[k] = VDD * (a[pins[k]] + (b[pins[k]] - a[pins[k]]) * ramp);
      I.fill(0);
      for (k = 0; k < gates.length; ++k) {
        var g = gates[k], y = x[g.y];
        I[g.y] += current(WP, VDD - x[g.a], VDD - y, 0);  // the P transistor is the same upside down
        if (g.b < 0) { I[g.y] -= current(WI, x[g.a], y, 0); continue; }
        I[g.y] += current(WP, VDD - x[g.b], VDD - y, 0);
        var top = current(WN, x[g.a], y, x[g.m]), low = current(WN, x[g.b], x[g.m], 0);
        I[g.y] -= top; I[g.m] += top - low;
      }
      for (k = 8; k < n; ++k) x[k] += DT * I[k] / cap[k];  // ps * mA / fF = V
      if (s >= 0 && s % 10 === 0) for (k = 0; k < 5; ++k) waves["sum" + k].push([s * DT, x[sums[k]]]);
    }
    return { waves: waves, count: Math.round(END / DT), unknowns: n - 8 };
  }

  function setup(root) {
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", root.querySelector("img").alt);
    root.textContent = "";
    var css = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap", from = [15, 0], to = [15, 1], wires = false, d, t, clock = 0, running = false, last = 0, seen = false, bits = [];
    function row() { var r = document.createElement("div"); r.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0;font-size:14px"; root.appendChild(r); return r; }
    function button(r, text, action) { var b = document.createElement("button"); b.type = "button"; b.textContent = text; b.style.cssText = css; b.addEventListener("click", action); r.appendChild(b); return b; }
    var top = row();
    ["a", "b"].forEach(function (name, which) {
      var s = document.createElement("span"); s.style.cssText = "display:inline-flex;align-items:center;gap:3px"; s.appendChild(document.createTextNode(name + " = "));
      for (var i = 3; i >= 0; --i) (function (i) { var b = button(s, "", function () { from = to.slice(); to = to.slice(); to[which] ^= 1 << i; start(); }); b.style.padding = "4px 8px"; b.setAttribute("aria-label", "bit " + i + " of " + name); bits.push([b, which, i]); })(i);
      top.appendChild(s);
    });
    var equal = document.createElement("strong"); top.appendChild(equal);
    root.appendChild(canvas);
    var low = row();
    button(low, "Again", start);
    button(low, "15 + 0, then 15 + 1", function () { from = [15, 0]; to = [15, 1]; start(); });
    button(low, "5 + 3, then 9 + 9", function () { from = [5, 3]; to = [9, 9]; start(); });
    button(low, "Random numbers", function () { from = to; to = [Math.floor(Math.random() * 16), Math.floor(Math.random() * 16)]; start(); });
    var wire = button(low, "Add the wires", function () { wires = !wires; start(); });
    function start() { d = digital(from, to); t = analog(from, to, wires); clock = 0; refresh(); run(true); }
    function refresh() {
      bits.forEach(function (b) { var on = to[b[1]] >> b[2] & 1; b[0].textContent = on; b[0].style.background = on ? "#222" : "#fff"; b[0].style.color = on ? "#fff" : "#222"; b[0].setAttribute("aria-pressed", !!on); });
      equal.textContent = to[0] + " + " + to[1] + " = " + (to[0] + to[1]);
      wire.style.background = wires ? "#222" : "#fff"; wire.style.color = wires ? "#fff" : "#222"; wire.setAttribute("aria-pressed", wires);
    }
    function text(s, x, y, size, align, bold, c) { g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif"; g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y); }
    function draw() {
      var narrow = root.clientWidth < 520, W = narrow ? 390 : 760, H = narrow ? 404 : 390, ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, root.clientWidth / W), pw = Math.round(W * ratio), ph = Math.round(H * ratio);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      g.setTransform(pw / W, 0, 0, pw / W, 0, 0); g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var L = 56, X = function (p) { return L + p / END * (W - L - 14); }, base = narrow ? 58 : 42;
      g.fillStyle = ORANGE; g.fillRect(L, 10, 16, 3); text("digital: 0 or 1", L + 22, 16, 12); g.fillStyle = BLUE; var lx = narrow ? L : L + 150, ly = narrow ? 28 : 10; g.fillRect(lx, ly, 16, 3); text("transistors: every voltage from 0 to 1.8 V", lx + 22, ly + 6, 12);
      for (var p = 0; p <= 600; p += narrow ? 200 : 100) { g.strokeStyle = GRID; g.lineWidth = 1; g.beginPath(); g.moveTo(X(p), base - 8); g.lineTo(X(p), base + 5 * 58); g.stroke(); text(p + " ps", X(p), base + 5 * 58 + 15, 11, "center", false, MUTED); }
      for (var i = 0; i < 5; ++i) {
        var y0 = base + (4 - i) * 58 + 40, high = 36, name = "sum" + i, Y = function (v) { return y0 - v * high; };
        text("sum" + i, L - 10, y0 - 13, 12, "right", true);
        g.strokeStyle = GRID; g.beginPath(); g.moveTo(L, y0); g.lineTo(W - 14, y0); g.stroke();
        g.strokeStyle = ORANGE; g.lineWidth = 2; g.beginPath();
        var w = d.waves[name], v = w[0][1]; g.moveTo(X(0), Y(v));
        for (var k = 1; k < w.length && w[k][0] <= clock; ++k) { g.lineTo(X(w[k][0]), Y(v)); v = w[k][1]; g.lineTo(X(w[k][0]), Y(v)); }
        g.lineTo(X(clock), Y(v)); g.stroke();
        g.strokeStyle = BLUE; g.lineWidth = 2; g.beginPath(); w = t.waves[name];
        for (k = 0; k < w.length && w[k][0] <= clock; ++k) g[k ? "lineTo" : "moveTo"](X(w[k][0]), Y(w[k][1] / VDD));
        g.stroke();
      }
      g.strokeStyle = "#999"; g.lineWidth = 1; g.beginPath(); g.moveTo(X(clock), base - 8); g.lineTo(X(clock), base + 5 * 58); g.stroke();
      var note = "digital: " + d.count + " events in all", other = "transistors: " + t.count.toLocaleString("en-US") + " steps for " + t.unknowns + " voltages";
      if (narrow) { text(note, L, H - 22, 12); text(other, L, H - 6, 12); } else { text(note, L, H - 10, 12.5, "left", true); text(other, L + 210, H - 10, 12.5, "left", true); }
    }
    function tick(now) { if (!running) return; clock = Math.min(END, clock + Math.min(60, Math.max(0, now - last)) * 0.14); last = now; if (clock >= END) running = false; draw(); if (running) requestAnimationFrame(tick); }
    function run(on) { if (on === running) return draw(); running = on; last = performance.now(); draw(); if (on) requestAnimationFrame(tick); }
    root.adderTest = { digital: digital, analog: analog, finish: function (f, x, w) { from = f; to = x; wires = !!w; d = digital(from, to); t = analog(from, to, wires); seen = true; running = false; clock = END; refresh(); draw(); } };
    d = digital(from, to); t = analog(from, to, wires); refresh();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !window.IntersectionObserver) clock = END;
    else new IntersectionObserver(function (e) { if (!e[0].isIntersecting) run(false); else if (!seen) { seen = true; run(true); } else if (clock < END) run(true); }, { threshold: 0.6 }).observe(canvas);
    window.addEventListener("resize", draw);
    draw();
  }
  document.querySelectorAll(".adder-demo").forEach(setup);
})();
