// Importance sampling of a rare event with two normal values. Used by the post about importance sampling.
// Markup: <div class="importance-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 446, SIZE = 350, LEFT = 4, TOP = 36, RANGE = 7.2, N = 1000, REPEATS = 100, X0 = 500, X1 = 748;
  var INK = "#222", MUTED = "#555", GRID = "#e3e5e8", BLUE = "#2a78d6", ORANGE = "#eb6834", RED = "#c92a2a";
  var EDGE = 4.5, OTHER = -4.9, D = Math.SQRT1_2;  // the event: more than 4.5 along the diagonal, or less than -4.9

  function generator(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function normals(r) {  // Box-Muller: two at once
    var a = Math.sqrt(-2 * Math.log(1 - r())), b = 2 * Math.PI * r();
    return [a * Math.cos(b), a * Math.sin(b)];
  }
  function tail(x) {  // the part of all normal values above x, for x > 3: a continued fraction
    var f = 0;
    for (var k = 60; k > 0; --k) f = k / (x + f);
    return Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) / (x + f);
  }

  function setup(root) {
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var row = document.createElement("div"), lineBox = document.createElement("label");
    row.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;margin:6px 0 0";
    lineBox.style.cssText = "display:flex;align-items:center;gap:10px;margin:6px 0 0;font-size:14px;font-weight:normal";
    function makeButton(label, action) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action);
      row.appendChild(b);
      return b;
    }
    var shift = 0, two = false, both = false, seed = 1, results = null;
    makeButton("New random numbers", function () { ++seed; draw(); });
    var ways = makeButton("", function () { two = !two; if (!two) both = false; results = null; draw(); });
    var centers = makeButton("", function () { both = !both; results = null; draw(); });
    var words = document.createElement("span"), slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = 90; slider.value = 0;
    slider.setAttribute("aria-label", "Center of the samples");
    slider.style.cssText = "flex:1;min-width:0";
    words.style.cssText = "min-width:172px";
    slider.addEventListener("input", function () { shift = Number(slider.value) / 10; results = null; draw(); });
    lineBox.appendChild(words); lineBox.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(lineBox); root.appendChild(row);

    function sample(r, keep) {
      var sum = 0, squares = 0, hits = 0, points = [];
      for (var i = 0; i < N; ++i) {
        var m = both && i % 2 ? shift * OTHER / EDGE : shift, z = normals(r), x = z[0] + m * D, y = z[1] + m * D, along = (x + y) * D;
        var hit = along > EDGE || (two && along < OTHER), w = 0;
        if (hit) {
          var a = Math.exp(shift * along - shift * shift / 2), n = shift * OTHER / EDGE;
          w = both ? 2 / (a + Math.exp(n * along - n * n / 2)) : 1 / a;
          ++hits; sum += w; squares += w * w;
        }
        if (keep) points.push([x, y, hit, w]);
      }
      var value = sum / N;
      return { value: value, hits: hits, effective: squares ? sum * sum / squares : 0, points: points, sigma: Math.sqrt(Math.max(0, squares / N - value * value) / N) };
    }
    function text(s, x, y, size, align, bold, c) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y);
    }
    function line(a, b, c, w, dash) { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.setLineDash(dash || []); g.strokeStyle = c; g.lineWidth = w; g.stroke(); g.setLineDash([]); }
    function small(v) { return v === 0 ? "0" : (v * 1e6).toPrecision(3) + " in a million"; }

    function draw() {
      // On a narrow screen, the right half goes below the left one.
      var narrow = root.clientWidth < 520, wide = narrow ? 376 : W, tall = narrow ? 2 * H - 20 : H;
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, root.clientWidth / wide), pw = Math.round(wide * ratio), ph = Math.round(tall * ratio);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      g.setTransform(pw / wide, 0, 0, pw / wide, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, wide, tall);
      var unit = SIZE / (2 * RANGE), X = function (x) { return LEFT + SIZE / 2 + x * unit; }, Y = function (y) { return TOP + SIZE / 2 - y * unit; };
      var exact = tail(EDGE) + (two ? tail(-OTHER) : 0), now = sample(generator(seed * 104729), true);
      text("1,000 samples", LEFT, 22, 15, "left", true);
      g.save(); g.beginPath(); g.rect(LEFT, TOP, SIZE, SIZE); g.clip();
      g.fillStyle = "#fbfbfc"; g.fillRect(LEFT, TOP, SIZE, SIZE);
      function region(edge, sign) {
        var far = 14, c = edge * D, p = [[c - far * D, c + far * D], [c + far * D, c - far * D], [c + far * D + sign * far, c - far * D + sign * far], [c - far * D + sign * far, c + far * D + sign * far]];
        g.beginPath(); p.forEach(function (q, i) { if (i) g.lineTo(X(q[0]), Y(q[1])); else g.moveTo(X(q[0]), Y(q[1])); });
        g.closePath(); g.fillStyle = "rgba(201,42,42,0.10)"; g.fill();
        line([X(p[0][0]), Y(p[0][1])], [X(p[1][0]), Y(p[1][1])], RED, 1.5);
      }
      region(EDGE, 1);
      if (two) region(OTHER, -1);
      [1, 2, 3, 4].forEach(function (r) { g.beginPath(); g.arc(X(0), Y(0), r * unit, 0, 7); g.strokeStyle = "#c3c8cf"; g.lineWidth = 1; g.stroke(); });
      text("reality: 1, 2, 3, 4 sigma", X(0), Y(-4) + 13, 10, "center", false, MUTED);
      var largest = 0;
      now.points.forEach(function (p) { largest = Math.max(largest, p[3]); });
      now.points.forEach(function (p) { if (!p[2]) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), 1.5, 0, 7); g.fillStyle = "rgba(110,115,125,0.55)"; g.fill(); } });
      now.points.forEach(function (p) { if (p[2]) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), 1.4 + 5.5 * Math.sqrt(p[3] / largest), 0, 7); g.fillStyle = "rgba(235,104,52,0.55)"; g.fill(); } });
      (both ? [shift, shift * OTHER / EDGE] : [shift]).forEach(function (m) {
        var x = X(m * D), y = Y(m * D); line([x - 7, y], [x + 7, y], BLUE, 2.5); line([x, y - 7], [x, y + 7], BLUE, 2.5);
      });
      g.restore();
      g.strokeStyle = "#999"; g.lineWidth = 1; g.strokeRect(LEFT, TOP, SIZE, SIZE);
      var y = TOP + SIZE + 20;
      line([LEFT + 2, y - 4], [LEFT + 14, y - 4], BLUE, 2.5); line([LEFT + 8, y - 10], [LEFT + 8, y + 2], BLUE, 2.5); text("center of the samples", LEFT + 22, y, 11.5);
      g.beginPath(); g.arc(LEFT + 160, y - 4, 5, 0, 7); g.fillStyle = "rgba(235,104,52,0.6)"; g.fill(); text("the event happens; area = weight", LEFT + 172, y, 11.5);

      if (narrow) g.translate(-376, H);
      text("What these samples say", 378, 22, 15, "left", true);
      [["hits", String(now.hits)], ["worth as many equal ones", now.effective.toFixed(0)], ["estimate", small(now.value)], ["its own error bar", now.hits ? "\u00b1 " + (100 * now.sigma / now.value).toFixed(0) + "%" : "none"], ["exact", small(exact)]]
        .forEach(function (r, i) { text(r[0], 378, 48 + i * 20, 12.5, "left", false, MUTED); text(r[1], 748, 48 + i * 20, 12.5, "right", i !== 3); });

      if (!results) { var random = generator(99 + shift * 10); results = []; for (var i = 0; i < REPEATS; ++i) results.push(sample(random, false).value); }
      text("100 such estimates, compared with the exact value", 378, 172, 12.5, "left", true);
      var P0 = 192, P1 = 352, low = -1.3, high = 1.3, E = function (v) { return 392 + (Math.max(low, Math.min(high, Math.log(v) / Math.LN10)) - low) / (high - low) * 350; };
      [[0.1, "1/10"], [0.5, "half"], [1, "exact"], [2, "double"], [10, "10 x"]].forEach(function (k) {
        line([E(k[0]), P0], [E(k[0]), P1], k[0] === 1 ? INK : GRID, k[0] === 1 ? 1.4 : 1); text(k[1], E(k[0]), P1 + 14, 11, "center", false, k[0] === 1 ? INK : MUTED);
      });
      var zeros = 0;
      results.forEach(function (v, i) {
        if (v === 0) { ++zeros; return; }
        g.beginPath(); g.arc(E(v / exact), P0 + 10 + ((i * 53) % 141), 2.8, 0, 7); g.fillStyle = "rgba(42,120,214,0.6)"; g.fill();
      });
      if (zeros) text(zeros + " of 100 estimates are 0: not a single hit", 378, P1 + 36, 12.5, "left", true, RED);
      else { var e = 0; results.forEach(function (v) { e += (v / exact - 1) * (v / exact - 1); }); text("typical error " + (100 * Math.sqrt(e / REPEATS)).toFixed(1) + "%", 378, P1 + 36, 12.5, "left", true); }
      words.textContent = "Center at " + shift.toFixed(1) + (shift === EDGE ? " (the edge)" : " sigma");
      ways.textContent = two ? "One way to fail" : "Two ways to fail"; centers.textContent = both ? "One center" : "Two centers";
      centers.disabled = !two; centers.style.opacity = two ? 1 : 0.45;
    }
    window.addEventListener("resize", draw);
    draw();
  }
  document.querySelectorAll(".importance-demo").forEach(setup);
})();
