// Fits a small transistor model to the curves of BSIM4, one effect after the other. Used by the post about transistor models.
// Markup: <div class="models-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  // Drain currents of BSIM4 with its default parameters, calculated by ngspice (W = 1 um, L = 90 nm).
  // Rows: gate voltage 0, 0.05 ... 1.2 V. Columns: drain voltage 0, 0.05 ... 1.2 V.
  var BSIM = [[0.0,1.76e-11,2.51e-11,3.23e-11,3.99e-11,4.79e-11,5.65e-11,6.57e-11,7.55e-11,8.6e-11,9.7e-11,1.09e-10,1.21e-10,1.35e-10,1.49e-10,1.63e-10,1.79e-10,1.96e-10,2.13e-10,2.31e-10,2.51e-10,2.71e-10,2.93e-10,3.16e-10,3.39e-10],[0.0,9.9e-11,1.41e-10,1.81e-10,2.24e-10,2.69e-10,3.17e-10,3.69e-10,4.24e-10,4.82e-10,5.44e-10,6.1e-10,6.8e-10,7.54e-10,8.33e-10,9.16e-10,1e-09,1.1e-09,1.19e-09,1.3e-09,1.41e-09,1.52e-09,1.64e-09,1.77e-09,1.9e-09],[0.0,5.53e-10,7.87e-10,1.01e-09,1.25e-09,1.5e-09,1.77e-09,2.06e-09,2.37e-09,2.69e-09,3.04e-09,3.41e-09,3.8e-09,4.21e-09,4.65e-09,5.11e-09,5.6e-09,6.12e-09,6.66e-09,7.23e-09,7.84e-09,8.48e-09,9.15e-09,9.86e-09,1.06e-08],[0.0,3.06e-09,4.36e-09,5.6e-09,6.91e-09,8.3e-09,9.79e-09,1.14e-08,1.31e-08,1.49e-08,1.68e-08,1.88e-08,2.1e-08,2.32e-08,2.56e-08,2.82e-08,3.09e-08,3.37e-08,3.67e-08,3.98e-08,4.32e-08,4.67e-08,5.03e-08,5.42e-08,5.83e-08],[0.0,1.66e-08,2.36e-08,3.03e-08,3.74e-08,4.49e-08,5.29e-08,6.14e-08,7.05e-08,8.01e-08,9.03e-08,1.01e-07,1.13e-07,1.25e-07,1.38e-07,1.51e-07,1.66e-07,1.81e-07,1.96e-07,2.13e-07,2.31e-07,2.49e-07,2.69e-07,2.89e-07,3.11e-07],[0.0,8.59e-08,1.22e-07,1.56e-07,1.92e-07,2.3e-07,2.71e-07,3.14e-07,3.6e-07,4.09e-07,4.6e-07,5.15e-07,5.72e-07,6.33e-07,6.96e-07,7.64e-07,8.35e-07,9.09e-07,9.87e-07,1.07e-06,1.16e-06,1.25e-06,1.34e-06,1.44e-06,1.55e-06],[0.0,4.06e-07,5.75e-07,7.32e-07,8.97e-07,1.07e-06,1.25e-06,1.45e-06,1.65e-06,1.87e-06,2.09e-06,2.33e-06,2.58e-06,2.84e-06,3.12e-06,3.41e-06,3.71e-06,4.03e-06,4.36e-06,4.7e-06,5.06e-06,5.44e-06,5.83e-06,6.24e-06,6.67e-06],[0.0,1.66e-06,2.33e-06,2.93e-06,3.55e-06,4.18e-06,4.84e-06,5.53e-06,6.25e-06,7.01e-06,7.79e-06,8.6e-06,9.45e-06,1.03e-05,1.12e-05,1.22e-05,1.32e-05,1.42e-05,1.53e-05,1.64e-05,1.75e-05,1.87e-05,1.99e-05,2.11e-05,2.24e-05],[0.0,5.39e-06,7.63e-06,9.38e-06,1.11e-05,1.28e-05,1.46e-05,1.64e-05,1.82e-05,2.01e-05,2.2e-05,2.4e-05,2.6e-05,2.81e-05,3.03e-05,3.25e-05,3.47e-05,3.7e-05,3.94e-05,4.18e-05,4.42e-05,4.68e-05,4.94e-05,5.2e-05,5.47e-05],[0.0,1.28e-05,1.87e-05,2.27e-05,2.62e-05,2.97e-05,3.31e-05,3.65e-05,3.99e-05,4.33e-05,4.67e-05,5.02e-05,5.37e-05,5.73e-05,6.09e-05,6.45e-05,6.82e-05,7.2e-05,7.58e-05,7.96e-05,8.35e-05,8.75e-05,9.15e-05,9.55e-05,9.96e-05],[0.0,2.25e-05,3.45e-05,4.19e-05,4.79e-05,5.34e-05,5.87e-05,6.38e-05,6.88e-05,7.38e-05,7.87e-05,8.36e-05,8.85e-05,9.34e-05,9.83e-05,0.000103,0.000108,0.000113,0.000118,0.000123,0.000128,0.000133,0.000138,0.000144,0.000149],[0.0,3.26e-05,5.19e-05,6.37e-05,7.27e-05,8.05e-05,8.77e-05,9.45e-05,0.000101,0.000107,0.000114,0.00012,0.000126,0.000132,0.000138,0.000144,0.00015,0.000156,0.000162,0.000168,0.000174,0.00018,0.000186,0.000192,0.000198],[0.0,4.21e-05,6.89e-05,8.59e-05,9.81e-05,0.000108,0.000118,0.000126,0.000134,0.000142,0.000149,0.000156,0.000164,0.000171,0.000178,0.000184,0.000191,0.000198,0.000205,0.000211,0.000218,0.000225,0.000231,0.000238,0.000245],[0.0,5.1e-05,8.5e-05,0.000107,0.000123,0.000136,0.000147,0.000158,0.000167,0.000176,0.000185,0.000193,0.000201,0.000209,0.000217,0.000224,0.000232,0.000239,0.000247,0.000254,0.000261,0.000269,0.000276,0.000283,0.00029],[0.0,5.92e-05,0.0001,0.000128,0.000148,0.000164,0.000177,0.000189,0.0002,0.00021,0.00022,0.000229,0.000238,0.000247,0.000255,0.000264,0.000272,0.00028,0.000288,0.000296,0.000304,0.000312,0.00032,0.000327,0.000335],[0.0,6.71e-05,0.000115,0.000148,0.000172,0.000191,0.000206,0.00022,0.000233,0.000244,0.000255,0.000265,0.000275,0.000285,0.000294,0.000303,0.000312,0.000321,0.000329,0.000338,0.000346,0.000355,0.000363,0.000371,0.000379],[0.0,7.46e-05,0.000129,0.000168,0.000196,0.000218,0.000236,0.000251,0.000265,0.000278,0.00029,0.000301,0.000312,0.000323,0.000333,0.000342,0.000352,0.000361,0.000371,0.00038,0.000389,0.000397,0.000406,0.000415,0.000423],[0.0,8.17e-05,0.000142,0.000187,0.000219,0.000244,0.000265,0.000282,0.000298,0.000312,0.000325,0.000337,0.000349,0.00036,0.000371,0.000382,0.000392,0.000402,0.000412,0.000421,0.000431,0.00044,0.000449,0.000458,0.000467],[0.0,8.87e-05,0.000155,0.000205,0.000242,0.000271,0.000294,0.000313,0.00033,0.000346,0.00036,0.000374,0.000386,0.000398,0.00041,0.000421,0.000432,0.000443,0.000453,0.000463,0.000473,0.000483,0.000492,0.000502,0.000511],[0.0,9.54e-05,0.000168,0.000223,0.000264,0.000296,0.000322,0.000344,0.000363,0.00038,0.000395,0.00041,0.000423,0.000436,0.000449,0.000461,0.000472,0.000483,0.000494,0.000505,0.000515,0.000526,0.000536,0.000546,0.000555],[0.0,0.000102,0.00018,0.00024,0.000286,0.000322,0.000351,0.000374,0.000395,0.000414,0.000431,0.000446,0.000461,0.000474,0.000488,0.0005,0.000512,0.000524,0.000535,0.000547,0.000558,0.000568,0.000579,0.000589,0.000599],[0.0,0.000108,0.000192,0.000257,0.000307,0.000347,0.000379,0.000405,0.000428,0.000448,0.000466,0.000482,0.000498,0.000512,0.000526,0.00054,0.000552,0.000565,0.000577,0.000589,0.0006,0.000611,0.000622,0.000633,0.000643],[0.0,0.000114,0.000204,0.000274,0.000328,0.000372,0.000406,0.000435,0.00046,0.000481,0.000501,0.000518,0.000535,0.000551,0.000565,0.000579,0.000593,0.000606,0.000618,0.00063,0.000642,0.000654,0.000665,0.000677,0.000688],[0.0,0.00012,0.000215,0.00029,0.000349,0.000396,0.000434,0.000465,0.000492,0.000515,0.000536,0.000555,0.000572,0.000589,0.000604,0.000619,0.000633,0.000647,0.00066,0.000672,0.000685,0.000697,0.000709,0.00072,0.000732],[0.0,0.000126,0.000226,0.000306,0.000369,0.00042,0.000461,0.000495,0.000523,0.000548,0.000571,0.000591,0.000609,0.000627,0.000643,0.000658,0.000673,0.000688,0.000701,0.000715,0.000727,0.00074,0.000752,0.000764,0.000776]];
  var STAGES = [{"name": "level 1", "p": {"vto": 0.2335, "beta": 0.001682, "lambda": 0.2314}, "mean": 16.8}, {"name": "never quite off", "p": {"vto": 0.2988, "beta": 0.001972, "lambda": 1.315, "n": 1.01}, "mean": 14.0}, {"name": "speed limit", "p": {"vto": 0.3142, "beta": 0.003577, "lambda": 1.342, "n": 1.025, "vc": 0.4143}, "mean": 7.7}, {"name": "the drain helps", "p": {"vto": 0.3361, "beta": 0.003986, "lambda": 0.9964, "n": 1.02, "vc": 0.3713, "sigma": 0.04098}, "mean": 7.2}, {"name": "a rough surface", "p": {"vto": 0.3697, "beta": 0.006535, "lambda": 0.7423, "n": 1.087, "vc": 0.9117, "sigma": 0.04859, "theta": 1.539}, "mean": 3.4}];
  var UT = 0.0258649;
  var TEXT = [
    ["Level 1", "The model of 1968. Below the threshold there is no current at all. Above it, the current grows with the square of the gate voltage. BSIM4 (gray) does neither."],
    ["+ never quite off", "Below the threshold, the current gets 10 times smaller for each 60 to 70 mV, but never 0. Look at the right side: now there is a line."],
    ["+ speed limit", "Electrons can't get faster than a certain speed. So with more gate voltage, the curves on the left lie at nearly equal distances, no longer further and further apart."],
    ["+ the drain helps", "In a short transistor, the drain is so close that it helps to open the channel. On the right, the two lines move apart."],
    ["+ rough surface", "A strong gate pulls the electrons against the rough surface of the silicon. They get slower, and the highest curves come down."]
  ];
  var RANGE = { vto: [0.1, 0.6, "threshold vto (V)"], beta: [0.0005, 0.01, "strength beta (A/V\u00b2)"], lambda: [0.001, 2.5, "rise in saturation, lambda"], n: [1, 2, "slope below the threshold, n"], vc: [0.1, 4, "speed limit vc (V)"], sigma: [0, 0.2, "help of the drain, sigma"], theta: [0, 4, "roughness theta"] };
  function soft(x) { return x > 40 ? x : Math.log(1 + Math.exp(x)); }
  function level1(p, g, d) { var o = g - p.vto; return o <= 0 ? 0 : p.beta * (1 + p.lambda * d) * (o <= d ? o * o / 2 : (o - d / 2) * d); }
  function smooth(p, g, d) {
    var n = p.n, vt = p.vto - (p.sigma || 0) * d, w = 2 * n * UT, over = w * soft((g - vt) / w), vc = p.vc || 1e9;
    var sat = 2 * over / n / (1 + Math.sqrt(1 + 2 * over / n / vc)) + 4 * UT, x = d / sat, eff = d / Math.pow(1 + x * x * x * x, 0.25), far = w * soft((g - vt - n * eff) / w);
    return p.beta / (2 * n) * (over * over - far * far) * (1 + p.lambda * Math.log(1 + (d - eff) / sat)) / (1 + eff / vc) / (1 + (p.theta || 0) * over);
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var stage = 0, p = {}, marks = [], CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
    var top = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px");
    TEXT.forEach(function (t, i) { var b = add(top, "button", CSS); b.type = "button"; b.textContent = t[0]; b.addEventListener("click", function () { choose(i); }); marks.push(b); });
    var both = add(root, "div", "display:flex;flex-wrap:wrap;gap:10px"), left = add(both, "div", "flex:1 1 300px;min-width:0"), right = add(both, "div", "flex:1 1 300px;min-width:0");
    var say = add(root, "div", "font-size:14px;margin:8px 0;min-height:5.5em"), box = add(root, "div", "display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:4px 16px;font-size:13px"); say.setAttribute("aria-live", "polite");
    window.addEventListener("resize", draw);
    function choose(i) {
      stage = i; p = Object.assign({}, STAGES[i].p); box.textContent = "";
      Object.keys(p).forEach(function (k) {
        var l = add(box, "label", "display:block;margin:0"), t = add(l, "span"), s = add(l, "input", "display:block;width:100%;margin:0"), r = RANGE[k];
        s.type = "range"; s.min = 0; s.max = 200; s.value = Math.round((p[k] - r[0]) / (r[1] - r[0]) * 200);
        function name() { t.textContent = r[2] + ": " + Number(p[k].toPrecision(3)); }
        s.addEventListener("input", function () { p[k] = r[0] + (r[1] - r[0]) * s.value / 200; name(); draw(); }); name();
      });
      var b = add(box, "button", CSS + ";align-self:end;justify-self:start"); b.type = "button"; b.textContent = "Fitted values"; b.addEventListener("click", function () { choose(stage); });
      draw();
    }
    function current(g, d) { return (stage ? smooth : level1)(p, g, d); }
    function draw() {
      marks.forEach(function (b, i) { b.style.background = i === stage ? "#222" : "#fff"; b.style.color = i === stage ? "#fff" : "#222"; b.setAttribute("aria-pressed", i === stage); });
      var W = Math.max(280, left.clientWidth), H = 262, L = 46, R = 34, T = 24, B = H - 34;
      function X(v) { return L + (W - L - R) * v / 1.2; }
      function path(points, color, width) { return '<path d="' + points.map(function (q, i) { return (i ? "L" : "M") + q[0].toFixed(1) + "," + q[1].toFixed(1); }).join("") + '" fill="none" stroke="' + color + '" stroke-width="' + width + '" stroke-linejoin="round"/>'; }
      function text(x, y, s, a, c) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (a || "middle") + '"' + (c ? ' fill="' + c + '"' : "") + ">" + s + "</text>"; }
      function frame(title, axis, body) { var o = text(L, 12, title, "start", "#222"); [0, 0.4, 0.8, 1.2].forEach(function (v) { o += text(X(v), B + 16, v); }); return '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" style="display:block;font:11.5px Helvetica,Arial,sans-serif" fill="#555" role="img" aria-label="' + title + '"><clipPath id="c' + axis.length + '"><rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (B - T) + '"/></clipPath>' + o + text((L + W - R) / 2, H - 4, axis) + body + "</svg>"; }
      var o = "", i, k, v, pts, Y = function (i) { return B - (B - T) * i / 0.9e-3; };
      [0, 0.3, 0.6, 0.9].forEach(function (v) { o += '<path d="M' + L + "," + Y(v / 1000) + " H" + (W - R) + '" stroke="' + (v ? "#e7eaee" : "#aeb6c0") + '"/>' + text(L - 6, Y(v / 1000) + 4, v, "end"); });
      [8, 12, 16, 20, 24].forEach(function (r) { o += path(BSIM[r].map(function (i, k) { return [X(k * 0.05), Y(i)]; }), "#b5bcc5", 5); });
      o += '<g clip-path="url(#c17)">'; [8, 12, 16, 20, 24].forEach(function (r) { pts = []; for (k = 0; k <= 60; ++k) { v = k * 0.02; pts.push([X(v), Y(current(r * 0.05, v))]); } o += path(pts, "#257de0", 2); }); o += "</g>";
      [8, 12, 16, 20, 24].forEach(function (r) { o += text(W - R + 4, Y(BSIM[r][24]) + 4, (r * 0.05).toFixed(1) + " V", "start"); });
      left.innerHTML = frame("Current in mA, for gate voltages of 0.4 to 1.2 V", "drain voltage (V)", o);
      o = ""; Y = function (i) { return B - (B - T) * (Math.log(Math.max(i, 1e-13)) / Math.LN10 + 11) / 8.5; };
      for (i = -11; i <= -3; i += 2) o += '<path d="M' + L + "," + Y(Math.pow(10, i)) + " H" + (W - R) + '" stroke="#e7eaee"/>' + text(L - 6, Y(Math.pow(10, i)) + 4, { "-11": "10 pA", "-9": "1 nA", "-7": "0.1 \u00b5A", "-5": "10 \u00b5A", "-3": "1 mA" }[i], "end");
      [1, 24].forEach(function (d) { o += path(BSIM.map(function (r, k) { return [X(k * 0.05), Y(r[d])]; }), "#b5bcc5", 5); });
      o += '<g clip-path="url(#c16)">'; [[0.05, "#f47230"], [1.2, "#257de0"]].forEach(function (d) { pts = []; for (k = 0; k <= 120; ++k) { v = k * 0.01; i = current(v, d[0]); if (i > 0) pts.push([X(v), Y(i)]); } o += path(pts, d[1], 2); }); o += "</g>";
      o += text(X(0.62), Y(1e-9), "blue: drain at 1.2 V", "start", "#1b64be") + text(X(0.62), Y(1e-9) + 16, "orange: drain at 0.05 V", "start", "#a03c12");
      right.innerHTML = frame("The same, from 10 pA to 1 mA", "gate voltage (V)", o);
      var sum = 0, count = 0; for (i = 10; i < 25; ++i) for (k = 2; k < 25; ++k) { sum += Math.abs(current(i * 0.05, k * 0.05) / BSIM[i][k] - 1); ++count; }
      say.innerHTML = "<strong>" + TEXT[stage][0] + ".</strong> " + TEXT[stage][1] + '<br>Average difference from BSIM4 (gray) when the transistor is on: <strong>' + (100 * sum / count).toFixed(1) + "%</strong>. Off, with 1.2 V at the drain: " + (current(0, 1.2) > 0 ? (current(0, 1.2) * 1e9).toFixed(2) + " nA" : "0") + ", BSIM4 0.34 nA.";
    }
    root.modelsTest = { choose: choose, current: current };
    choose(0);
  }
  document.querySelectorAll(".models-demo").forEach(setup);
})();
