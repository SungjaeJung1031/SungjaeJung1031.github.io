// The supply grid of a chip: place the pads, and see the lost voltage and the current density. The same method as in power_grid.hpp.
// Used by the post about EMIR. Markup: <div class="grid-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var N = 41, PITCH = 25, THICK = 0.9, LIMIT = 10;
  var A = [], B = [];
  for (var y = 0; y < N; ++y) for (var x = 0; x < N; ++x) { if (x + 1 < N) { A.push(y * N + x); B.push(y * N + x + 1); } if (y + 1 < N) { A.push(y * N + x); B.push((y + 1) * N + x); } }
  function solve(pad, load, width) {
    var g = width * THICK / (0.025 * PITCH), n = N * N, d = new Float64Array(n), x = new Float64Array(n), r = Float64Array.from(load), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n), k, i, rz = 0;
    for (i = 0; i < A.length; ++i) { d[A[i]] += g; d[B[i]] += g; }
    for (k = 0; k < n; ++k) { if (pad[k]) r[k] = 0; z[k] = p[k] = r[k] / d[k]; rz += r[k] * z[k]; }
    for (var round = 0; rz > 1e-24 && round < 2000; ++round) {
      q.fill(0); var pq = 0, now = 0;
      for (i = 0; i < A.length; ++i) { var c = g * (p[A[i]] - p[B[i]]); q[A[i]] += c; q[B[i]] -= c; }
      for (k = 0; k < n; ++k) { if (pad[k]) q[k] = 0; pq += p[k] * q[k]; }
      var step = rz / pq;
      for (k = 0; k < n; ++k) { x[k] += step * p[k]; r[k] -= step * q[k]; z[k] = r[k] / d[k]; now += r[k] * z[k]; }
      for (k = 0; k < n; ++k) p[k] = z[k] + now / rz * p[k];
      rz = now;
    }
    var density = new Float64Array(A.length); for (i = 0; i < A.length; ++i) density[i] = Math.abs(g * (x[A[i]] - x[B[i]])) * 1000 / (width * THICK);
    return { drop: x, density: density };
  }
  var LAYOUTS = {
    "Pads around the border": function (p) { for (var k = 0; k < 24; ++k) { var s = Math.floor(k / 6), a = 3 + 6 * (k % 6) + (k % 6 > 2 ? 1 : 0), e = N - 1; p[s === 0 ? a : s === 1 ? a * N + e : s === 2 ? e * N + e - a : (e - a) * N] = 1; } },
    "Pads spread out": function (p) { for (var y = 4; y <= 36; y += 8) for (var x = 4; x <= 36; x += 8) p[y * N + x] = 1; },
    "One pad": function (p) { p[4 * N + 4] = 1; }
  };
  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap", pad = new Uint8Array(N * N), o = { block: 0.5, width: 2 }, view = "Lost voltage", result;
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px");
    Object.keys(LAYOUTS).forEach(function (n) { var b = add(row, "button", CSS); b.type = "button"; b.textContent = n; b.addEventListener("click", function () { pad.fill(0); LAYOUTS[n](pad); update(); }); });
    var body = add(root, "div", "display:flex;flex-wrap:wrap;gap:16px;margin-bottom:10px"), canvas = add(body, "canvas", "flex:0 1 430px;min-width:260px;width:100%;max-width:430px;cursor:crosshair;border-radius:4px"), side = add(body, "div", "flex:1 1 230px;font-size:14px");
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "The chip from above. The color shows the lost voltage or the current density");
    var vs = add(side, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px"), views = ["Lost voltage", "Current density"].map(function (n) { var b = add(vs, "button", CSS); b.type = "button"; b.textContent = n; b.addEventListener("click", function () { view = n; draw(); }); return b; });
    [["block", "current of the block", 0, 1.5, 0.05, " A"], ["width", "width of the wires", 1, 6, 0.1, " µm"]].forEach(function (c) {
      var l = add(side, "label", "display:block;margin:0 0 8px;font-weight:normal"), t = add(l, "span"), i = add(l, "input", "display:block;width:100%;max-width:240px"); i.type = "range"; i.min = c[2]; i.max = c[3]; i.step = c[4]; i.value = o[c[0]];
      function show() { t.textContent = c[1] + ": " + Number(i.value).toFixed(c[0] === "block" ? 2 : 1) + c[5]; } i.addEventListener("input", function () { o[c[0]] = Number(i.value); show(); update(); }); show();
    });
    var key = add(side, "canvas", "display:block;width:100%;max-width:300px;height:58px"), here = add(side, "div", "min-height:2.8em;color:#444"), spot = -1;
    var say = add(side, "div", "margin-top:6px;min-height:7em"); say.setAttribute("aria-live", "polite");
    canvas.addEventListener("pointermove", function (e) { var r = canvas.getBoundingClientRect(), q = r.width / N, x = Math.floor((e.clientX - r.left) / q), y = Math.floor((e.clientY - r.top) / q); spot = x >= 0 && y >= 0 && x < N && y < N ? y * N + x : -1; tell(); });
    canvas.addEventListener("pointerleave", function () { spot = -1; tell(); });
    function tell() {
      if (!result) return;
      if (spot < 0) { here.textContent = "Point at a place on the chip to read its value."; return; }
      if (view === "Lost voltage") { here.textContent = "Here: " + (result.drop[spot] * 1000).toFixed(0) + " mV are lost, " + Math.max(0, 1.2 - result.drop[spot]).toFixed(3) + " V arrive."; return; }
      var most = 0; for (var i = 0; i < A.length; ++i) if (A[i] === spot || B[i] === spot) most = Math.max(most, result.density[i]);
      here.textContent = "Here: up to " + most.toFixed(1) + " mA/µm² in the wires.";
    }
    // The colors of the map, with numbers
    function legend(top, limit, unit) {
      var W = key.clientWidth || 280, R = window.devicePixelRatio || 1, g = key.getContext("2d"), i, w = W - 24; key.width = Math.round(W * R); key.height = Math.round(58 * R); g.setTransform(R, 0, 0, R, 0, 0); g.clearRect(0, 0, W, 58);
      for (i = 0; i < w; ++i) { g.fillStyle = view === "Lost voltage" ? color(i / w) : i / w * top > limit ? "#c0001a" : color(0.12 + 0.55 * i / w * top / limit); g.fillRect(12 + i, 18, 1.5, 14); }
      g.strokeStyle = "#999"; g.lineWidth = 1; g.strokeRect(12, 18, w, 14); g.font = "12px Helvetica, Arial, sans-serif"; g.fillStyle = "#222"; g.textAlign = "center";
      g.textAlign = "left"; g.fillText("0", 9, 47); g.textAlign = "right"; g.fillText(top + " " + unit, W - 4, 47);
      var x = 12 + w * limit / top; g.strokeStyle = "#111"; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 14); g.lineTo(x, 36); g.stroke(); g.textAlign = x < 60 ? "left" : x > W - 60 ? "right" : "center"; g.fillText("limit: " + limit, x < 60 ? x - 3 : x > W - 60 ? x + 3 : x, 11);
    }
    canvas.addEventListener("click", function (e) {
      var r = canvas.getBoundingClientRect(), q = r.width / N, x = Math.floor((e.clientX - r.left) / q), y = Math.floor((e.clientY - r.top) / q), near = -1, best = 2.1;
      if (x < 0 || y < 0 || x >= N || y >= N) return;
      for (var k = 0; k < N * N; ++k) if (pad[k]) { var d = Math.hypot(k % N - x, Math.floor(k / N) - y); if (d < best) { best = d; near = k; } }
      if (near >= 0) { if (pad.reduce(function (a, b) { return a + b; }, 0) > 1) pad[near] = 0; } else pad[y * N + x] = 1;
      update();
    });
    window.addEventListener("resize", draw);
    function inside(x, y) { return x >= 22 && x <= 34 && y >= 14 && y <= 26; }
    function update() {
      var load = new Float64Array(N * N); for (var k = 0; k < N * N; ++k) load[k] = 0.5 / (N * N) + (inside(k % N, Math.floor(k / N)) ? o.block / 169 : 0);
      result = solve(pad, load, o.width); draw();
    }
    function color(z) { z = Math.max(0, Math.min(1, z)); var c = [[255, 252, 242], [255, 224, 150], [244, 114, 48], [160, 20, 40]], i = Math.min(2, Math.floor(z * 3)), f = z * 3 - i; return "rgb(" + [0, 1, 2].map(function (j) { return Math.round(c[i][j] + (c[i + 1][j] - c[i][j]) * f); }).join() + ")"; }
    function draw() {
      if (!result) return;
      var W = canvas.clientWidth || 430, R = window.devicePixelRatio || 1, q = W / N, g = canvas.getContext("2d"), k, i, worst = Math.max.apply(0, result.drop), most = Math.max.apply(0, result.density), over = 0;
      canvas.width = canvas.height = Math.round(W * R); canvas.style.height = W + "px"; g.setTransform(R, 0, 0, R, 0, 0); g.fillStyle = "#fff"; g.fillRect(0, 0, W, W);
      views.forEach(function (b) { b.style.background = b.textContent === view ? "#dbe7f7" : "#fff"; });
      result.density.forEach(function (d) { if (d > LIMIT) ++over; });
      var top = [120, 300, 600, 1200, 3000, 6000].filter(function (t) { return t >= worst * 1000; })[0] || 12000; legend(view === "Lost voltage" ? top : 20, view === "Lost voltage" ? 60 : LIMIT, view === "Lost voltage" ? "mV lost" : "mA/µm² or more"); tell();
      if (view === "Lost voltage") { for (k = 0; k < N * N; ++k) { g.fillStyle = color(result.drop[k] * 1000 / top); g.fillRect(k % N * q, Math.floor(k / N) * q, q + 0.6, q + 0.6); } }
      else for (i = 0; i < A.length; ++i) { var d = result.density[i]; g.strokeStyle = d > LIMIT ? "#c0001a" : color(0.12 + 0.55 * d / LIMIT); g.lineWidth = d > LIMIT ? Math.max(3, q * 0.45) : Math.max(1, q * 0.28); g.beginPath(); g.moveTo((A[i] % N + 0.5) * q, (Math.floor(A[i] / N) + 0.5) * q); g.lineTo((B[i] % N + 0.5) * q, (Math.floor(B[i] / N) + 0.5) * q); g.stroke(); }
      g.strokeStyle = "#1b3a63"; g.lineWidth = 1.5; g.setLineDash([5, 4]); g.strokeRect(22 * q, 14 * q, 13 * q, 13 * q); g.setLineDash([]); g.font = "bold 12px Helvetica, Arial, sans-serif"; g.lineWidth = 3; g.strokeStyle = "rgba(255,255,255,0.85)"; g.strokeText("block", 22 * q + 5, 14 * q + 15); g.fillStyle = "#1b3a63"; g.fillText("block", 22 * q + 5, 14 * q + 15);
      for (k = 0; k < N * N; ++k) if (pad[k]) { g.beginPath(); g.arc((k % N + 0.5) * q, (Math.floor(k / N) + 0.5) * q, Math.max(3.5, q * 0.5), 0, 7); g.fillStyle = "#2b8a3e"; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.2; g.stroke(); }
      g.strokeStyle = "#cfd5dd"; g.lineWidth = 1; g.strokeRect(0.5, 0.5, W - 1, W - 1);
      say.textContent = ""; function line(t, bad) { var e = add(say, "div", "margin-bottom:4px;color:" + (bad ? "#c0261c" : "#207a3a")); e.textContent = t; }
      line((worst > 0.06 ? "✗ " : "✓ ") + "Largest loss: " + (worst * 1000).toFixed(0) + " mV, " + (worst / 0.012).toFixed(1) + "% of 1.2 V (allowed: 5%)" + (worst > 1.2 ? ". More than there is: this chip can't work at all." : ""), worst > 0.06);
      line((over ? "✗ " : "✓ ") + "Highest density: " + most.toFixed(1) + " mA/µm², " + (over ? over + (over === 1 ? " wire" : " wires") + " above the limit of 10" : "no wire above the limit of 10"), over > 0);
    }
    LAYOUTS["Pads around the border"](pad); update();
  }
  function init() { document.querySelectorAll(".grid-demo").forEach(setup); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
