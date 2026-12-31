// Three ways to place random points in a square, and what they do to an estimate. Used by the post about sampling methods.
// Markup: <div class="sampling-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 430, SIZE = 340, LEFT = 14, TOP = 40, X0 = 482, X1 = 746, REPEATS = 100;
  var INK = "#222", MUTED = "#555", GRID = "#e3e5e8", COLORS = { random: "#8a8f98", lhs: "#2a78d6", sobol: "#eb6834" };
  var NAMES = { random: "Random", lhs: "Latin hypercube", sobol: "Sobol" }, METHODS = ["random", "lhs", "sobol"];
  var INTEGRALS = {
    circle: { name: "Circle", what: "part of the square inside the circle", f: function (x, y) { return x * x + y * y < 1 ? 1 : 0; }, exact: Math.PI / 4, spread: 0.411 },
    sum: { name: "Sum", what: "mean of x\u00b2 + y\u00b2", f: function (x, y) { return x * x + y * y; }, exact: 2 / 3, spread: 0.4216 },
    pair: { name: "Pair", what: "mean of 1 + 12 (x - \u00bd)(y - \u00bd)", f: function (x, y) { return 1 + 12 * (x - 0.5) * (y - 0.5); }, exact: 1, spread: 1 }
  };

  // A small generator with a seed (mulberry32), so that a drawing stays the same until new numbers are asked for.
  function generator(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function reverse(x) {
    x = ((x >>> 1) & 0x55555555) | ((x & 0x55555555) << 1);
    x = ((x >>> 2) & 0x33333333) | ((x & 0x33333333) << 2);
    x = ((x >>> 4) & 0x0f0f0f0f) | ((x & 0x0f0f0f0f) << 4);
    x = ((x >>> 8) & 0x00ff00ff) | ((x & 0x00ff00ff) << 8);
    return (x >>> 16) | (x << 16);
  }
  function scramble(x, seed) {
    x = (reverse(x) + seed) | 0;
    x ^= Math.imul(x, 0x6c50b47c); x ^= Math.imul(x, 0xb82f1e52); x ^= Math.imul(x, 0xc7afe638); x ^= Math.imul(x, 0x8d22f6e6);
    return reverse(x);
  }
  var directions = [[], []];
  for (var i = 0; i < 32; ++i) {
    directions[0].push(1 << (31 - i));
    directions[1].push(i ? directions[1][i - 1] ^ (directions[1][i - 1] >>> 1) : 1 << 31);
  }
  var make = {
    random: function (n, r) { var p = []; for (var i = 0; i < n; ++i) p.push([r(), r()]); return p; },
    lhs: function (n, r) {
      var p = [], order = [], i, j, t;
      for (i = 0; i < n; ++i) { order.push(i); p.push([(i + r()) / n, 0]); }
      for (i = n - 1; i > 0; --i) { j = Math.floor(r() * (i + 1)); t = order[i]; order[i] = order[j]; order[j] = t; }
      for (i = 0; i < n; ++i) p[i][1] = (order[i] + r()) / n;
      return p;
    },
    sobol: function (n, r) {
      var p = [], x = [0, 0], seeds = [(r() * 4294967296) | 0, (r() * 4294967296) | 0];
      for (var i = 0; i < n; ++i) {
        if (i) { var bit = 31 - Math.clz32(i & -i); x[0] ^= directions[0][bit]; x[1] ^= directions[1][bit]; }
        p.push([((scramble(x[0], seeds[0]) >>> 0) + r()) / 4294967296, ((scramble(x[1], seeds[1]) >>> 0) + r()) / 4294967296]);
      }
      return p;
    }
  };

  function setup(root) {
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var rows = [0, 1].map(function () {
      var d = document.createElement("div");
      d.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0";
      return d;
    });
    function makeButton(row, label, action) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action);
      rows[row].appendChild(b);
      return b;
    }
    var method = "random", integral = "circle", power = 6, seed = 1, cells = false, results = null, buttons = {};
    METHODS.forEach(function (m) { buttons[m] = makeButton(0, NAMES[m], function () { method = m; draw(); }); });
    makeButton(0, "New random numbers", function () { ++seed; draw(); });
    var grid = makeButton(0, "Show the cells", function () { cells = !cells; draw(); });
    Object.keys(INTEGRALS).forEach(function (k) { buttons[k] = makeButton(1, INTEGRALS[k].name, function () { integral = k; results = null; draw(); }); });
    var slider = document.createElement("input"), label = document.createElement("span");
    slider.type = "range"; slider.min = 2; slider.max = 11; slider.value = power;
    slider.setAttribute("aria-label", "Number of points");
    slider.style.cssText = "flex:1;min-width:120px";
    label.style.cssText = "font-size:14px;min-width:92px";
    slider.addEventListener("input", function () { power = Number(slider.value); results = null; draw(); });
    rows[1].appendChild(label); rows[1].appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); rows.forEach(function (r) { root.appendChild(r); });

    function mean(p, f) { var s = 0; for (var i = 0; i < p.length; ++i) s += f(p[i][0], p[i][1]); return s / p.length; }
    function text(s, x, y, size, align, bold, c) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y);
    }
    function line(x0, y0, x1, y1, c, w) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.strokeStyle = c; g.lineWidth = w; g.stroke(); }

    function draw() {
      // On a narrow screen, the right half goes below the left one.
      var narrow = root.clientWidth < 520, wide = narrow ? 376 : W, tall = narrow ? 2 * H - 20 : H;
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, root.clientWidth / wide), pw = Math.round(wide * ratio), ph = Math.round(tall * ratio);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      g.setTransform(pw / wide, 0, 0, pw / wide, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, wide, tall);
      var n = 1 << power, q = INTEGRALS[integral], points = make[method](n, generator(seed * 7919 + power)), i, k;
      var X = function (x) { return LEFT + x * SIZE; }, Y = function (y) { return TOP + SIZE - y * SIZE; };
      text(NAMES[method] + ", " + n + " points", LEFT, 24, 15, "left", true);

      // The integral as a background.
      var steps = 34, w = SIZE / steps;
      if (integral === "circle") {
        g.beginPath(); g.moveTo(X(0), Y(0)); g.arc(X(0), Y(0), SIZE, -Math.PI / 2, 0); g.closePath(); g.fillStyle = "#eaf1fb"; g.fill();
      } else {
        var low = integral === "sum" ? 0 : -2, high = integral === "sum" ? 2 : 4;
        for (i = 0; i < steps; ++i) for (k = 0; k < steps; ++k) {
          var v = (q.f((i + 0.5) / steps, (k + 0.5) / steps) - low) / (high - low);
          g.fillStyle = "rgba(42,120,214," + (0.02 + 0.3 * v).toFixed(3) + ")"; g.fillRect(X(i / steps), Y((k + 1) / steps), w + 0.4, w + 0.4);
        }
      }
      if (cells && n <= 256) {
        var a = method === "sobol" ? 1 << Math.ceil(power / 2) : n, b = method === "sobol" ? n / a : n;
        if (method === "random") a = b = 0;
        for (i = 1; i < a; ++i) line(X(i / a), Y(0), X(i / a), Y(1), "rgba(60,60,60,0.28)", 0.7);
        for (i = 1; i < b; ++i) line(X(0), Y(i / b), X(1), Y(i / b), "rgba(60,60,60,0.28)", 0.7);
      }
      g.strokeStyle = "#999"; g.lineWidth = 1; g.strokeRect(LEFT, TOP, SIZE, SIZE);
      var r = n <= 64 ? 4 : n <= 512 ? 2.8 : 1.8;
      points.forEach(function (p) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), r, 0, 7); g.fillStyle = INK; g.fill(); });
      // The points seen along each axis.
      g.globalAlpha = Math.max(0.15, Math.min(0.8, 40 / n));
      points.forEach(function (p) { line(X(p[0]), TOP + SIZE + 3, X(p[0]), TOP + SIZE + 11, INK, 1); line(LEFT + SIZE + 3, Y(p[1]), LEFT + SIZE + 11, Y(p[1]), INK, 1); });
      g.globalAlpha = 1;
      text("here: " + mean(points, q.f).toFixed(4) + "    exact: " + q.exact.toFixed(4), LEFT, TOP + SIZE + 30, 13, "left", true);
      text("The bars at the edges: all points seen from the side.", LEFT, TOP + SIZE + 45, 10.5, "left", false, MUTED);

      if (narrow) g.translate(-384, H);
      // A hundred estimates with each method.
      if (!results) {
        results = {};
        METHODS.forEach(function (m) {
          var random = generator(4242 + power), v = [];
          for (var i = 0; i < REPEATS; ++i) v.push(mean(make[m](n, random), q.f));
          results[m] = v;
        });
      }
      var reach = 3 * q.spread / Math.sqrt(n), E = function (v) { return (X0 + X1) / 2 + Math.max(-1, Math.min(1, (v - q.exact) / reach)) * (X1 - X0) / 2; };
      text("100 estimates with " + n + " points each", 392, 24, 15, "left", true);
      text(q.what, 392, 42, 11.5, "left", false, MUTED);
      line(E(q.exact), 58, E(q.exact), 356, "#222", 1.2);
      text("exact", E(q.exact), 370, 11, "center");
      text((-reach).toPrecision(2), X0, 370, 11, "center", false, MUTED); text("+" + reach.toPrecision(2), X1 - 12, 370, 11, "center", false, MUTED);
      METHODS.forEach(function (m, j) {
        var y = 104 + j * 98, s = 0;
        text(NAMES[m], 392, y - 28, 12.5, "left", true);
        line(X0, y + 34, X1, y + 34, GRID, 1);
        results[m].forEach(function (v, i) {
          s += (v - q.exact) * (v - q.exact);
          g.beginPath(); g.arc(E(v), y + ((i * 37) % 41) - 14, 2.6, 0, 7); g.fillStyle = COLORS[m]; g.globalAlpha = 0.6; g.fill(); g.globalAlpha = 1;
        });
        var e = Math.sqrt(s / REPEATS);
        text("typical", 392, y - 4, 11, "left", false, MUTED); text("error", 392, y + 9, 11, "left", false, MUTED); text(e.toPrecision(2), 392, y + 26, 12.5, "left", true);
      });
      text("The scale shrinks with the random error, so gray always looks the same.", 392, 392, 10.5, "left", false, MUTED);

      METHODS.forEach(function (m) { mark(buttons[m], m === method); });
      Object.keys(INTEGRALS).forEach(function (k) { mark(buttons[k], k === integral); });
      grid.textContent = cells ? "Hide the cells" : "Show the cells"; grid.disabled = n > 256 || method === "random";
      grid.style.opacity = grid.disabled ? 0.45 : 1;
      label.textContent = n + " points";
    }
    function mark(b, on) { b.style.background = on ? "#222" : "#fff"; b.style.color = on ? "#fff" : "#222"; b.setAttribute("aria-pressed", on); }
    window.addEventListener("resize", draw);
    draw();
  }
  document.querySelectorAll(".sampling-demo").forEach(setup);

  // Samples of a two-dimensional bell curve, dropped one by one, with all three methods at once.
  // Markup: <div class="sampling-drops"> with a static <img> inside as the fallback.
  function quantile(p) {  // from a number between 0 and 1 to a normal value (P. J. Acklam's approximation)
    var a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239],
      b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572, 1],
      c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783],
      d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416, 1];
    function poly(k, x) { return k.reduce(function (s, v) { return s * x + v; }, 0); }
    p = Math.min(1 - 1e-12, Math.max(1e-12, p));
    if (p < 0.02425) { var q = Math.sqrt(-2 * Math.log(p)); return poly(c, q) / poly(d, q); }
    if (p > 0.97575) return -quantile(1 - p);
    var t = p - 0.5;
    return poly(a, t * t) * t / poly(b, t * t);
  }

  function drops(root) {
    var TOTAL = 256, CELLS = 8, R = 3.2, FALL = 650, TURN = 0.55, TILT = 0.62, TALL = 3.1, BINS = 16;
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var row = document.createElement("div"), slider = document.createElement("input"), label = document.createElement("span");
    row.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0";
    function makeButton(text, action) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = text;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action);
      row.appendChild(b);
      return b;
    }
    var play = makeButton("Play", function () { touched = true; run(!running); });
    makeButton("New random numbers", function () { touched = true; ++seed; fill(); time = 0; run(true); });
    label.style.cssText = "font-size:14px;min-width:92px";
    slider.type = "range"; slider.min = 0; slider.max = TOTAL; slider.setAttribute("aria-label", "Number of samples");
    slider.style.cssText = "flex:1;min-width:120px";
    slider.addEventListener("input", function () {
      var n = Number(slider.value); touched = true; run(false); time = n ? lands[n - 1] : 0; draw();
    });
    row.appendChild(label); row.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(row);

    // When each sample lands: slowly at first, then faster and faster.
    var lands = [], at = FALL;
    for (var i = 0; i < TOTAL; ++i) { lands.push(at); at += Math.max(42, 600 * Math.pow(0.93, i)); }
    var end = lands[TOTAL - 1], time = 0, last = 0, running = false, touched = false, seed = 1, samples, hill = {};

    function density(x, y) { return Math.exp(-(x * x + y * y) / 2); }  // the peak is 1 here
    function flat(x, y, z) {  // seen from the front and above, in units of sigma
      var u = x * Math.cos(TURN) - y * Math.sin(TURN), v = x * Math.sin(TURN) + y * Math.cos(TURN);
      return [u, -v * Math.sin(TILT) - z * TALL * Math.cos(TILT)];
    }
    function hidden(x, y) {  // does the hill stand between this place and the eye?
      var dx = -Math.sin(TURN), dy = -Math.cos(TURN), up = Math.tan(TILT) / TALL, z = density(x, y);
      for (var t = 0.1; t < 5; t += 0.1) if (density(x + dx * t, y + dy * t) > z + up * t + 0.004) return true;
      return false;
    }
    function fill() {
      samples = {};
      METHODS.forEach(function (m, k) {
        var r = generator(seed * 1009 + k), p = make[m](TOTAL, r), i, j, t;
        if (m === "lhs") for (i = TOTAL - 1; i > 0; --i) { j = Math.floor(r() * (i + 1)); t = p[i]; p[i] = p[j]; p[j] = t; }
        samples[m] = p.map(function (q) {
          var x = quantile(q[0]), y = quantile(q[1]);
          return { x: x, y: y, z: density(x, y), cell: Math.floor(q[0] * CELLS) + CELLS * Math.floor(q[1] * CELLS), hidden: hidden(x, y) };
        });
      });
    }
    function text(s, x, y, size, align, bold, c) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y);
    }
    function dot(x, y, r, c, alpha) { g.globalAlpha = alpha; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = c; g.fill(); g.globalAlpha = 1; }

    function surface(unit, scale) {  // the bell, drawn once from back to front
      var key = unit + "/" + scale;
      if (hill.key === key) return hill;
      var c = document.createElement("canvas"), h = c.getContext("2d"), n = 32, i, j, s = 2 * R / n;
      c.width = Math.ceil(9 * unit * scale); c.height = Math.ceil(7 * unit * scale);
      h.scale(scale, scale); h.translate(4.5 * unit, 4.5 * unit); h.lineWidth = 0.5;
      for (j = n - 1; j >= 0; --j) for (i = n - 1; i >= 0; --i) {
        var x = -R + i * s, y = -R + j * s, z = density(x + s / 2, y + s / 2);
        h.beginPath();
        [[x, y], [x + s, y], [x + s, y + s], [x, y + s]].forEach(function (p, k) {
          var q = flat(p[0], p[1], density(p[0], p[1])); h[k ? "lineTo" : "moveTo"](q[0] * unit, q[1] * unit);
        });
        h.closePath();
        h.fillStyle = "rgb(" + [245 - 85 * z, 247 - 52 * z, 250 - 10 * z].map(Math.round).join(",") + ")"; h.fill();
        h.strokeStyle = "rgba(90,110,140,0.35)"; h.stroke();
      }
      hill = { key: key, canvas: c };
      return hill;
    }

    function panel(m, k, L, scale) {
      var list = samples[m], color = COLORS[m], unit = L.sw / 8.8, cx = L.sx + L.sw / 2, base = L.sy, s = surface(unit, scale), i;
      text(NAMES[m], L.nx, L.ny, 14, "left", true);
      g.drawImage(s.canvas, cx - 4.5 * unit, base - 4.5 * unit, s.canvas.width / scale, s.canvas.height / scale);
      var half = L.ts / 2, tu = half / R, tx = L.tx + half, ty = L.ty + half, counts = [], bins = [], n = 0;
      for (i = 0; i < CELLS * CELLS; ++i) counts.push(0);
      for (i = 0; i < BINS; ++i) bins.push(0);
      // From above: rings at 1, 2 and 3 sigmas, and cells that should all get the same number of samples.
      g.save(); g.beginPath(); g.rect(L.tx, L.ty, L.ts, L.ts); g.clip();
      g.fillStyle = "#fbfcfd"; g.fillRect(L.tx, L.ty, L.ts, L.ts);
      g.strokeStyle = "#dde1e6"; g.lineWidth = 0.8;
      for (i = 1; i < CELLS; ++i) {
        var c = quantile(i / CELLS) * tu;
        g.beginPath(); g.moveTo(tx + c, L.ty); g.lineTo(tx + c, L.ty + L.ts); g.moveTo(L.tx, ty - c); g.lineTo(L.tx + L.ts, ty - c); g.stroke();
      }
      for (i = 0; i < TOTAL; ++i) {
        var p = list[i], age = time - lands[i];
        if (age < 0) break;
        ++n; ++counts[p.cell];
        ++bins[Math.max(0, Math.min(BINS - 1, Math.floor((p.x + R) / (2 * R) * BINS)))];
        dot(tx + p.x * tu, ty - p.y * tu, 2.1, color, 0.85);
        if (age < 350 && age > 0) { g.beginPath(); g.arc(tx + p.x * tu, ty - p.y * tu, 2 + age / 40, 0, 7); g.globalAlpha = 1 - age / 350; g.strokeStyle = color; g.lineWidth = 1.2; g.stroke(); g.globalAlpha = 1; }
      }
      g.restore();
      g.strokeStyle = "#b4bac2"; g.lineWidth = 1; g.strokeRect(L.tx, L.ty, L.ts, L.ts);

      // On the hill: what lies there, and what is still falling.
      for (i = 0; i < TOTAL; ++i) {
        var q = list[i], left = lands[i] - time;
        if (left > FALL) break;
        var f = flat(q.x, q.y, q.z), px = cx + f[0] * unit, py = base + f[1] * unit;
        if (left <= 0) { dot(px, py, 2.2, color, q.hidden ? 0.18 : 0.95); continue; }
        var part = 1 - left / FALL, y = L.sky + (py - L.sky) * part * part, tail = Math.min(26 * part + 4, y - L.sky);
        g.globalAlpha = 0.35; g.beginPath(); g.moveTo(px, y - tail); g.lineTo(px, y); g.strokeStyle = color; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = 1;
        dot(px, y, 3.2, color, 1);
      }

      // How often each x appears, against the bell curve that it should follow.
      var w = L.ts / BINS, high = L.hh / 0.46, bottom = L.hy + L.hh;
      if (n) bins.forEach(function (b, i) { var h = Math.min(L.hh, b / n / (2 * R / BINS) * high); g.globalAlpha = 0.45; g.fillStyle = color; g.fillRect(L.tx + i * w + 0.5, bottom - h, w - 1, h); g.globalAlpha = 1; });
      g.beginPath();
      for (i = 0; i <= 60; ++i) { var v = -R + 2 * R * i / 60; g[i ? "lineTo" : "moveTo"](tx + v * tu, bottom - Math.exp(-v * v / 2) / Math.sqrt(2 * Math.PI) * high); }
      g.strokeStyle = INK; g.lineWidth = 1.2; g.stroke();
      g.beginPath(); g.moveTo(L.tx, bottom); g.lineTo(L.tx + L.ts, bottom); g.strokeStyle = "#b4bac2"; g.lineWidth = 1; g.stroke();
      text("samples per cell: " + Math.min.apply(null, counts) + " to " + Math.max.apply(null, counts), L.cx, L.cy, 12, "left", true);
      return n;
    }

    function draw() {
      var narrow = root.clientWidth < 520, wide = narrow ? 376 : 760, tall = narrow ? 654 : 500;
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, root.clientWidth / wide), pw = Math.round(wide * ratio), ph = Math.round(tall * ratio), n = 0;
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      g.setTransform(pw / wide, 0, 0, pw / wide, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, wide, tall);
      METHODS.forEach(function (m, k) {
        var x = narrow ? 0 : 6 + k * 254, y = narrow ? k * 218 : 0;
        n = panel(m, k, narrow
          ? { nx: 2, ny: y + 16, sx: 0, sw: 206, sy: y + 132, sky: y + 24, tx: 214, ty: y + 6, ts: 158, hy: y + 168, hh: 36, cx: 2, cy: y + 202 }
          : { nx: x + 2, ny: 18, sx: x, sw: 246, sy: 156, sky: 28, tx: x + 22, ty: 226, ts: 196, hy: 428, hh: 44, cx: x + 22, cy: 492 }, pw / wide);
      });
      label.textContent = n + " samples"; slider.value = n;
      play.textContent = running ? "Pause" : time >= end ? "Play again" : "Play";
    }
    function step(now) {
      if (!running) return;
      time += Math.min(60, Math.max(0, now - last)); last = now;
      if (time >= end + 400) { time = end + 400; running = false; }
      draw();
      if (running) requestAnimationFrame(step);
    }
    function run(on) {
      if (on && time >= end) time = 0;
      if (on === running) return draw();
      running = on; last = performance.now(); draw();
      if (on) requestAnimationFrame(step);
    }
    fill();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !window.IntersectionObserver) time = end + 400;
    else new IntersectionObserver(function (e) {
      if (!touched) { if (e[0].isIntersecting) { if (time < end) run(true); } else run(false); }
      else if (!e[0].isIntersecting) run(false);
    }, { threshold: 0.6 }).observe(canvas);
    window.addEventListener("resize", draw);
    draw();
  }
  document.querySelectorAll(".sampling-drops").forEach(drops);

  // How a number between 0 and 1 becomes a normal value: across to the cumulative distribution function, then down.
  // Markup: <div class="sampling-cdf"> with a static <img> inside as the fallback.
  function mapping(root) {
    var R = 3.2, L = 46, WIDTH = 372, T = 34, HIGH = 236, PB = 384, PH = 78, Q = 494, QS = 236, EACH = 1500;
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var row = document.createElement("div");
    row.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0";
    function makeButton(text, action) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = text;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action);
      row.appendChild(b);
      return b;
    }
    var play = makeButton("Play", function () { touched = true; run(!running); });
    var lhs = makeButton("Latin hypercube", function () { choose("lhs", n); }), random = makeButton("Random", function () { choose("random", n); });
    makeButton("New random numbers", function () { ++seed; choose(method, n); });
    var sizes = [8, 16, 32].map(function (k) { return makeButton(String(k), function () { choose(method, k); }); });
    row.appendChild(document.createTextNode("samples"));
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(row);
    var method = "lhs", n = 8, seed = 2, points, time = 0, last = 0, running = false, touched = false;

    function choose(m, k) { touched = true; method = m; n = k; fill(); time = 0; run(true); }
    function fill() { points = make[method](n, generator(seed * 31 + n)); }  // the first coordinate is in order for a Latin hypercube
    function pace() { return EACH * Math.min(1, 10 / n); }
    function density(v) { return Math.exp(-v * v / 2); }
    // The part of all normal values below v: the area under the bell, added up in small steps once.
    var table = [0], STEPS = 640;
    for (var i = 1; i <= STEPS; ++i) table.push(table[i - 1] + density(-R + 2 * R * (i - 0.5) / STEPS));
    function below(v) { var k = Math.max(0, Math.min(STEPS, Math.round((v + R) / (2 * R) * STEPS))); return 0.0007 + table[k] / table[STEPS] * 0.9986; }

    function X(v) { return L + (Math.max(-R, Math.min(R, v)) + R) / (2 * R) * WIDTH; }
    function Y(p) { return T + HIGH - p * HIGH; }
    function sx(v) { return Q + (Math.max(-R, Math.min(R, v)) + R) / (2 * R) * QS; }
    function sy(v) { return T + QS - (Math.max(-R, Math.min(R, v)) + R) / (2 * R) * QS; }
    function text(s, x, y, size, align, bold, c) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y);
    }
    function line(x0, y0, x1, y1, c, w, dash) { g.setLineDash(dash || []); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.strokeStyle = c; g.lineWidth = w; g.stroke(); g.setLineDash([]); }
    function dot(x, y, r, c) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = c; g.fill(); }
    function band(a, b, odd) {  // the area under the bell between two values
      g.beginPath(); g.moveTo(X(a), PB);
      for (var i = 0; i <= 20; ++i) { var v = a + (b - a) * i / 20; g.lineTo(X(v), PB - density(v) * PH); }
      g.lineTo(X(b), PB); g.closePath(); g.fillStyle = odd ? "#dbe7f6" : "#eff4fb"; g.fill();
    }

    function draw() {
      var narrow = root.clientWidth < 520, wide = narrow ? 430 : 760, tall = narrow ? 776 : 424, color = COLORS[method], i;
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, root.clientWidth / wide), pw = Math.round(wide * ratio), ph = Math.round(tall * ratio);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      g.setTransform(pw / wide, 0, 0, pw / wide, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, wide, tall);
      var edges = [];
      for (i = 0; i <= n; ++i) edges.push(i === 0 ? -R : i === n ? R : quantile(i / n));

      text(method === "lhs" ? "1. Cut the probability into " + n + " equal slices" : "1. Pick a random probability, " + n + " times", L, 18, 14, "left", true);
      for (i = 0; i < n; ++i) { g.fillStyle = i % 2 ? "#dbe7f6" : "#eff4fb"; g.fillRect(L, Y((i + 1) / n), X(edges[i + 1]) - L, HIGH / n); }
      for (i = 0; i < n; ++i) band(edges[i], edges[i + 1], i % 2);
      for (i = 1; i < n; ++i) { line(L, Y(i / n), X(edges[i]), Y(i / n), "#b9c6d8", 0.8); line(X(edges[i]), Y(i / n), X(edges[i]), PB, "#b9c6d8", 0.8); }
      g.fillStyle = "#fff";  // the area right of the curve stays white
      g.beginPath(); g.moveTo(X(-R), Y(0));
      for (i = 0; i <= 120; ++i) { var v = -R + 2 * R * i / 120; g.lineTo(X(v), Y(below(v))); }
      g.lineTo(X(R), Y(0)); g.closePath(); g.fill();
      for (i = 1; i < n; ++i) line(X(edges[i]), Y(i / n), X(edges[i]), PB, "#b9c6d8", 0.8);
      g.beginPath();
      for (i = 0; i <= 120; ++i) { v = -R + 2 * R * i / 120; g[i ? "lineTo" : "moveTo"](X(v), Y(below(v))); }
      g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
      line(L, T, L, Y(0), "#777", 1); line(L, Y(0), L + WIDTH, Y(0), "#777", 1);
      [0, 0.5, 1].forEach(function (p) { text(String(p), L - 7, Y(p) + 4, 11, "right", false, MUTED); });
      text("cumulative distribution function", X(R) - 4, Y(0.5) + 34, 11.5, "right"); text("(the part of all values below x)", X(R) - 4, Y(0.5) + 49, 10.5, "right", false, MUTED);
      g.beginPath();
      for (i = 0; i <= 120; ++i) { v = -R + 2 * R * i / 120; g[i ? "lineTo" : "moveTo"](X(v), PB - density(v) * PH); }
      g.strokeStyle = INK; g.lineWidth = 1.4; g.stroke(); line(L, PB, L + WIDTH, PB, "#777", 1);
      text("density", X(R) - 4, PB - 24, 11.5, "right"); text("(equal areas)", X(R) - 4, PB - 10, 10.5, "right", false, MUTED);
      [-3, -2, -1, 0, 1, 2, 3].forEach(function (k) { text(String(k), X(k), PB + 28, 11, "center", false, MUTED); });

      var step = pace(), done = Math.min(n, Math.floor(time / step)), k;
      for (k = 0; k < Math.min(n, done + 1); ++k) {
        var p = points[k][0], x = quantile(p), part = k < done ? 1 : time / step - done, old = k < done;
        if (!old && part <= 0) break;
        var across = Math.min(1, part / 0.45), down = Math.max(0, Math.min(1, (part - 0.45) / 0.45));
        g.globalAlpha = old ? 0.35 : 1;
        line(L, Y(p), L + (X(x) - L) * across, Y(p), color, old ? 1 : 2);
        if (down > 0) line(X(x), Y(p), X(x), Y(p) + (PB - Y(p)) * down, color, old ? 1 : 2);
        g.globalAlpha = 1;
        dot(L, Y(p), old ? 2.6 : 4, color);
        if (!old) dot(L + (X(x) - L) * across, Y(p) + (PB - Y(p)) * down, 4.5, color);
        if (old || down === 1) { dot(X(x), PB + 8, 3.4, color); }
      }

      // The second value takes the same way with its own slices, in another order.
      if (narrow) g.translate(-Q + 60, 440);
      text(method === "lhs" ? "2. Do the same for y, and shuffle" : "2. Do the same for y", Q - 10, 18, 14, "left", true);
      g.fillStyle = "#fbfcfd"; g.fillRect(Q, T, QS, QS);
      var shown = done < n && time / step - done > 0.9 ? done + 1 : done;
      if (shown && shown <= n && time < step * n) {  // the column and the row of the newest sample
        var c = points[shown - 1], a = Math.floor(c[0] * n), b = Math.floor(c[1] * n);
        g.fillStyle = "rgba(42,120,214,0.10)"; g.fillRect(sx(edges[a]), T, sx(edges[a + 1]) - sx(edges[a]), QS); g.fillRect(Q, sy(edges[b + 1]), QS, sy(edges[b]) - sy(edges[b + 1]));
      }
      for (i = 1; i < n; ++i) { line(sx(edges[i]), T, sx(edges[i]), T + QS, "#d5dbe3", 0.8); line(Q, sy(edges[i]), Q + QS, sy(edges[i]), "#d5dbe3", 0.8); }
      g.strokeStyle = "#999"; g.lineWidth = 1; g.strokeRect(Q, T, QS, QS);
      var columns = {}, rows = {};
      for (k = 0; k < shown; ++k) { dot(sx(quantile(points[k][0])), sy(quantile(points[k][1])), n > 16 ? 3 : 4, color); columns[Math.floor(points[k][0] * n)] = 1; rows[Math.floor(points[k][1] * n)] = 1; }
      [-2, 0, 2].forEach(function (k) { text(String(k), sx(k), T + QS + 15, 11, "center", false, MUTED); text(String(k), Q - 6, sy(k) + 4, 11, "right", false, MUTED); });
      text("x", sx(3), T + QS + 15, 11.5, "center", true); text("y", Q - 6, sy(3) + 4, 11.5, "right", true);
      text("columns with a sample: " + Object.keys(columns).length + " of " + n, Q, T + QS + 38, 12); text("rows with a sample: " + Object.keys(rows).length + " of " + n, Q, T + QS + 55, 12);
      play.textContent = running ? "Pause" : time >= step * n ? "Play again" : "Play";
      mark(lhs, method === "lhs"); mark(random, method === "random"); sizes.forEach(function (b, i) { mark(b, n === 8 << i); });
    }
    function mark(b, on) { b.style.background = on ? "#222" : "#fff"; b.style.color = on ? "#fff" : "#222"; b.setAttribute("aria-pressed", on); }
    function tick(now) {
      if (!running) return;
      time += Math.min(60, Math.max(0, now - last)); last = now;
      if (time >= pace() * n) { time = pace() * n; running = false; }
      draw();
      if (running) requestAnimationFrame(tick);
    }
    function run(on) {
      if (on && time >= pace() * n) time = 0;
      if (on === running) return draw();
      running = on; last = performance.now(); draw();
      if (on) requestAnimationFrame(tick);
    }
    fill();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !window.IntersectionObserver) time = pace() * n;
    else new IntersectionObserver(function (e) {
      if (!e[0].isIntersecting) run(false);
      else if (!touched && time < pace() * n) run(true);
    }, { threshold: 0.6 }).observe(canvas);
    window.addEventListener("resize", draw);
    draw();
  }
  document.querySelectorAll(".sampling-cdf").forEach(mapping);
})();
