// Compares four ways to go through time in steps, on two small circuits with a known solution.
// Used by the post about transient simulation. Markup: <div class="steps-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var METHODS = {
    "Forward Euler": { color: "#ec4647", step: function (z, h) { return mul(z[0], [1 + h[0], h[1]]); } },
    "Backward Euler": { color: "#f47230", step: euler },
    "Trapezoidal": { color: "#257de0", step: function (z, h) { return div(mul(z[0], [1 + h[0] / 2, h[1] / 2]), [1 - h[0] / 2, -h[1] / 2]); } },
    "Gear 2": { color: "#008a17", step: function (z, h) { return z.length < 2 ? euler(z, h) : div([2 * z[0][0] - z[1][0] / 2, 2 * z[0][1] - z[1][1] / 2], [1.5 - h[0], -h[1]]); } }
  };
  // Both circuits follow z' = rate * z. A swing has an imaginary rate, a capacitor that charges a real one.
  var CIRCUITS = {
    "A swing: coil and capacitor": { rate: [0, 2 * Math.PI], length: 6, unit: "period", many: "periods", sizes: [0.01, 0.02, 0.05, 0.1, 0.15, 0.2, 0.25], at: 2, low: -1.5, high: 1.5, value: function (z) { return z[0]; } },
    "A capacitor that charges": { rate: [-1, 0], length: 40, unit: "time constant", many: "time constants", sizes: [0.25, 0.5, 1, 2, 3, 5, 8], at: 5, low: -0.5, high: 2, value: function (z) { return 1 - z[0]; } }
  };
  function mul(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
  function div(a, b) { var n = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / n, (a[1] * b[0] - a[0] * b[1]) / n]; }
  function euler(z, h) { return div(z[0], [1 - h[0], -h[1]]); }
  function exact(c, t) { var e = Math.exp(c.rate[0] * t); return [e * Math.cos(c.rate[1] * t), e * Math.sin(c.rate[1] * t)]; }
  function run(c, method, h) {
    var z = [[1, 0]], out = [[0, c.value(z[0])]], n = Math.round(c.length / h);
    for (var k = 1; k <= n; ++k) { z = [method.step(z, [c.rate[0] * h, c.rate[1] * h]), z[0]]; out.push([k * h, c.value(z[0])]); }
    return out;
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap", ROW = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px;font-size:14px";
    function button(parent, text, action) { var b = add(parent, "button", CSS); b.type = "button"; b.textContent = text; b.addEventListener("click", action); return b; }
    var circuit = Object.keys(CIRCUITS)[0], on = { "Backward Euler": true, "Trapezoidal": true }, size = CIRCUITS[circuit].at, tops = {}, ways = {};
    var top = add(root, "div", ROW); Object.keys(CIRCUITS).forEach(function (n) { tops[n] = button(top, n, function () { circuit = n; size = CIRCUITS[n].at; show(); }); });
    var mid = add(root, "div", ROW); Object.keys(METHODS).forEach(function (n) { ways[n] = button(mid, n, function () { on[n] = !on[n]; show(); }); });
    var low = add(root, "div", ROW), label = add(low, "label", "min-width:215px"), slider = add(low, "input", "flex:1 1 180px;min-width:0"); slider.type = "range"; slider.min = 0; slider.id = label.htmlFor = "step-length";
    slider.addEventListener("input", function () { size = Number(slider.value); show(); });
    var plot = add(root, "div", "border:1px solid #cfd5dd;border-radius:4px;background:#fff"), say = add(root, "div", "font-size:14px;margin:8px 0 0;min-height:7.5em"); say.setAttribute("aria-live", "polite");
    window.addEventListener("resize", show);
    function show() {
      var c = CIRCUITS[circuit], h = c.sizes[size], W = Math.max(300, plot.clientWidth - 2), H = 280, L = 40, R = 12, T = 12, B = H - 26;
      function X(t) { return L + (W - L - R) * t / c.length; } function Y(v) { return B - (B - T) * (Math.max(c.low - 1, Math.min(c.high + 1, v)) - c.low) / (c.high - c.low); }
      Object.keys(tops).forEach(function (n) { var a = n === circuit; tops[n].style.background = a ? "#222" : "#fff"; tops[n].style.color = a ? "#fff" : "#222"; tops[n].setAttribute("aria-pressed", a); });
      Object.keys(ways).forEach(function (n) { var a = !!on[n], m = METHODS[n]; ways[n].style.boxShadow = a ? "inset 0 -4px 0 " + m.color : "none"; ways[n].style.color = a ? "#222" : "#999"; ways[n].setAttribute("aria-pressed", a); });
      slider.max = c.sizes.length - 1; slider.value = size; label.textContent = "Step: " + h + " " + (h > 1 ? c.many : c.unit) + (h < 1 ? " (" + Math.round(1 / h * 10) / 10 + " steps in one)" : "");
      var out = "", v, k;
      for (v = c.low; v <= c.high + 0.01; v += 0.5) out += '<path d="M' + L + "," + Y(v) + " H" + (W - R) + '" stroke="' + (Math.abs(v) < 0.01 ? "#aeb6c0" : "#e7eaee") + '"/><text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + v + "</text>";
      for (k = 0; k <= c.length; k += c.length === 40 ? 10 : 1) out += '<text x="' + X(k) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? "start" : k === c.length ? "end" : "middle") + '">' + k + "</text>";
      var d = ""; for (k = 0; k <= 400; ++k) d += (k ? "L" : "M") + X(c.length * k / 400).toFixed(1) + "," + Y(c.value(exact(c, c.length * k / 400))).toFixed(1);
      out += '<path d="' + d + '" fill="none" stroke="#b5bcc5" stroke-width="6" stroke-linejoin="round"/>';
      var lines = [];
      Object.keys(METHODS).forEach(function (n) {
        if (!on[n]) return;
        var p = run(c, METHODS[n], h), worst = 0, gone = false;
        out += '<path clip-path="url(#steps-clip)" d="' + p.map(function (q, i) { return (i ? "L" : "M") + X(q[0]).toFixed(1) + "," + Y(q[1]).toFixed(1); }).join("") + '" fill="none" stroke="' + METHODS[n].color + '" stroke-width="2"/>';
        p.forEach(function (q) { worst = Math.max(worst, Math.abs(q[1] - c.value(exact(c, q[0])))); if (p.length < 130 && q[1] >= c.low && q[1] <= c.high) out += '<circle cx="' + X(q[0]) + '" cy="' + Y(q[1]) + '" r="3" fill="' + METHODS[n].color + '"/>'; });
        gone = worst > 3;
        lines.push('<span style="display:inline-block;width:14px;height:4px;vertical-align:middle;margin-right:6px;background:' + METHODS[n].color + '"></span><strong>' + n + ":</strong> " + (gone ? "it explodes, the error reaches " + (worst > 1e4 ? worst.toExponential(0).replace("e+", " \u00b7 10^") : Math.round(worst)) + " V" : "largest error " + Number(worst.toPrecision(2)) + " V"));
      });
      plot.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" style="display:block;font:11.5px Helvetica,Arial,sans-serif" fill="#555" role="img" aria-label="Voltage over time: the exact curve and the chosen methods"><clipPath id="steps-clip"><rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (B - T) + '"/></clipPath>' + out + "</svg>";
      say.innerHTML = '<span style="display:inline-block;width:14px;height:6px;vertical-align:middle;margin-right:6px;background:#b5bcc5"></span>The exact voltage, over time in ' + c.many + ". It moves by 1 V.<br>" + (lines.join("<br>") || "Choose a method.");
    }
    root.stepsTest = function (n, m, h) { return run(CIRCUITS[Object.keys(CIRCUITS)[n]], METHODS[m], h); };
    show();
  }
  document.querySelectorAll(".steps-demo").forEach(setup);
})();
