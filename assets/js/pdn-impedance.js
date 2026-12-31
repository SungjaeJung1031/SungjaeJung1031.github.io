// The impedance of a power delivery network over the frequency, and the supply voltage for a block that switches in pulses.
// Used by the post about EMIR. Markup: <div class="pdn-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  function add2(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
  function mul(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
  function div(a, b) { var d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; }
  function parallel(a, b) { return div(mul(a, b), add2(a, b)); }
  function impedance(f, o) {  // seen from the block on the chip
    var w = 2 * Math.PI * f, board = parallel([0.005, w * 5e-9], [0.002, -1 / (w * 10e-6)]);
    return parallel(add2(board, [0.015, w * o.l * 1e-9]), [o.r, -1 / (w * o.c * 1e-9)]);
  }
  function wave(o) {  // sums up the answers to all waves that make up the pulses: 50 mA for half of the time
    var T = 1 / (o.f * 1e6), edge = Math.min(0.1e-9, T / 10), n = 240, v = new Float64Array(n), k, i;
    for (k = 1; k <= 60; ++k) {
      var c = k * Math.PI * 0.5, e = k * Math.PI * edge / T, size = 0.05 * 0.5 * Math.sin(c) / c * (Math.sin(e) / e), z = impedance(k * o.f * 1e6, o);
      if (Math.abs(size) < 1e-12) continue;
      for (i = 0; i < n; ++i) { var a = 2 * Math.PI * k * (2 * i / n - 0.25); v[i] -= 2 * size * (z[0] * Math.cos(a) - z[1] * Math.sin(a)); }
    }
    return v;
  }
  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var o = { c: 1, r: 0.02, l: 0.5, f: 200 }, plot = add(root, "div", "border:1px solid #cfd5dd;border-radius:4px;background:#fff"), say = add(root, "div", "font-size:14px;margin:8px 0;min-height:3.2em"), row = add(root, "div", "display:flex;flex-wrap:wrap;gap:6px 24px;font-size:14px"); say.setAttribute("aria-live", "polite");
    [["f", "the block switches with", 25, 800, true, function (v) { return Math.round(v) + " MHz"; }], ["c", "decoupling on the chip", 0.05, 30, true, function (v) { return v < 1 ? Math.round(v * 1000) + " pF" : v.toFixed(1) + " nF"; }], ["r", "resistance in series to it", 0.005, 3, true, function (v) { return v < 1 ? Math.round(v * 1000) + " mΩ" : v.toFixed(1) + " Ω"; }], ["l", "coil of the package", 0.05, 2, true, function (v) { return v.toFixed(2) + " nH"; }]].forEach(function (c) {
      var l = add(row, "label", "margin:0;font-weight:normal"), t = add(l, "span"), i = add(l, "input", "display:block;width:220px"); i.type = "range"; i.min = 0; i.max = 300; i.value = Math.round(300 * Math.log(o[c[0]] / c[2]) / Math.log(c[3] / c[2]));
      function show() { t.textContent = c[1] + ": " + c[5](o[c[0]]); } i.addEventListener("input", function () { o[c[0]] = c[2] * Math.pow(c[3] / c[2], i.value / 300); if (c[0] === "f") o.f = Math.round(o.f); show(); draw(); }); show();
    });
    window.addEventListener("resize", draw);
    function draw() {
      var W = Math.max(300, plot.clientWidth), L = 58, R = 12, s = "", i, k, d, F0 = 1e5, F1 = 1e10, Z0 = 1e-3, Z1 = 100, T = W < 520 ? 82 : 64, H1 = 210, T2 = T + H1 + 62, H2 = 110;
      function X(f) { return L + (W - L - R) * Math.log(f / F0) / Math.log(F1 / F0); } function Y(z) { return T + H1 * (1 - Math.log(Math.max(Z0, Math.min(Z1, z)) / Z0) / Math.log(Z1 / Z0)); }
      function text(x, y, t, a, c, b) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (a || "middle") + '" fill="' + (c || "#444") + '"' + (b ? ' font-weight="bold"' : "") + ">" + t + "</text>"; }
      s += text(12, 16, "Impedance seen from the chip: how strongly the voltage reacts to the current", "start", "#222", 1).replace(/: how.*<\/text>/, W < 520 ? "</text>" : "$&");
      [["line", "#257de0", "impedance at each frequency"], ["dot", "#d9480f", "the speed of the block"], ["ring", "#d9480f", "3, 5, 7 ... times this speed"]].forEach(function (k, i) {
        var x = W < 520 ? 12 : 12 + [0, 215, 385][i], y = W < 520 ? 32 + 16 * i : 40; s += k[0] === "line" ? '<path d="M' + x + "," + (y - 4) + ' h22" stroke="' + k[1] + '" stroke-width="2.4"/>' : '<circle cx="' + (x + 11) + '" cy="' + (y - 4) + '" r="' + (k[0] === "dot" ? 6 : 4) + '" fill="' + (k[0] === "dot" ? k[1] : "#fff") + '" stroke="' + k[1] + '" stroke-width="2"/>'; s += text(x + 28, y, k[2], "start");
      });
      [[1e5, "100 kHz"], [1e6, "1 MHz"], [1e7, "10"], [1e8, "100"], [1e9, "1 GHz"], [1e10, "10"]].forEach(function (t) { s += '<path d="M' + X(t[0]) + "," + T + " v" + H1 + '" stroke="#e7eaee"/>' + text(X(t[0]), T + H1 + 16, t[1], t[0] === 1e10 ? "end" : "middle"); });
      [[0.001, "1 mΩ"], [0.01, "10 mΩ"], [0.1, "0.1 Ω"], [1, "1 Ω"], [10, "10 Ω"], [100, "100 Ω"]].forEach(function (t) { s += '<path d="M' + L + "," + Y(t[0]) + " H" + (W - R) + '" stroke="#e7eaee"/>' + text(L - 6, Y(t[0]) + 4, t[1], "end"); });
      s += '<path d="M' + L + "," + Y(1.2) + " H" + (W - R) + '" stroke="#2b8a3e" stroke-dasharray="6 4"/>' + text(L + 6, Y(1.2) - 6, W < 520 ? "allowed: 1.2 Ω" : "allowed: 60 mV / 50 mA = 1.2 Ω", "start", "#207a3a");
      d = ""; for (i = 0; i <= 400; ++i) { var f = F0 * Math.pow(F1 / F0, i / 400), z = impedance(f, o); d += (i ? "L" : "M") + X(f).toFixed(1) + "," + Y(Math.hypot(z[0], z[1])).toFixed(1); }
      s += '<path d="' + d + '" fill="none" stroke="#257de0" stroke-width="2.2"/>';
      for (k = 15; k >= 1; k -= 2) if (k * o.f * 1e6 < F1) { z = impedance(k * o.f * 1e6, o); s += '<circle cx="' + X(k * o.f * 1e6) + '" cy="' + Y(Math.hypot(z[0], z[1])) + '" r="' + (k === 1 ? 6 : 4) + '" fill="' + (k === 1 ? "#d9480f" : "#fff") + '" stroke="#d9480f" stroke-width="2"/>'; }
      var v = wave(o), lo = Math.min.apply(0, v), hi = Math.max.apply(0, v), span = Math.max(0.06, hi, -lo) * 1.1; function V(u) { return T2 + H2 / 2 - u / span * H2 / 2; }
      s += text(L, T2 - 12, W < 520 ? "Supply voltage on the chip" : "The supply voltage on the chip over time, for two pulses of the block", "start", "#222", 1) + '<path d="M' + L + "," + V(0) + " H" + (W - R) + '" stroke="#cfd5dd"/>' + text(L - 6, V(0) + 4, "1.2 V", "end");
      [0.06, -0.06].forEach(function (u) { s += '<path d="M' + L + "," + V(u) + " H" + (W - R) + '" stroke="#2b8a3e" stroke-dasharray="6 4"/>' + (Math.abs(V(u) - V(0)) > 13 ? text(L - 6, V(u) + 4, (1.2 + u).toFixed(2) + " V", "end", "#207a3a") : ""); });
      d = ""; for (i = 0; i <= v.length; ++i) d += (i ? "L" : "M") + (L + (W - L - R) * i / v.length).toFixed(1) + "," + V(v[i % v.length]).toFixed(1); s += '<path d="' + d + '" fill="none" stroke="#d9480f" stroke-width="2.2"/>';
      var H = T2 + H2 + 12; plot.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" style="display:block;width:100%" font-family="Helvetica, Arial, sans-serif" font-size="12" role="img" aria-label="Above the impedance over the frequency, below the supply voltage">' + s + "</svg>";
      var peak = 1 / (2 * Math.PI * Math.sqrt((o.l * 1e-9) * o.c * 1e-9)); z = impedance(o.f * 1e6, o); say.textContent = "";
      var b = add(say, "b"); b.textContent = "The supply moves by " + Math.round((hi - lo) * 1000) + " mV"; say.appendChild(document.createTextNode(" from its lowest to its highest point. Impedance at " + Math.round(o.f) + " MHz: " + Math.hypot(z[0], z[1]).toFixed(2) + " Ω. Coil and capacitor swing at about " + Math.round(peak / 1e6) + " MHz. Green dashed lines: what is allowed."));
      root.setAttribute("data-swing", ((hi - lo) * 1000).toFixed(1));
    }
    draw();
  }
  function init() { document.querySelectorAll(".pdn-demo").forEach(setup); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
