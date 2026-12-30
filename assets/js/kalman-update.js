// Plays update.json: how each radar range changes the range and rate estimates of the 1D filter.
// Markup: <div class="kalman-update" data-src="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 566, LEFT = 40, RIGHT = 740, SCALE = 90;  // pixels per meter along the range axis
  var CAR = [70, 220], RANGE = [252, 372], RATE = [412, 498];  // top and bottom of the three panels
  var BLUE = "#2a78d6", ORANGE = "#eb6834", GREEN = "#008a17";
  var INK = "#222", MUTED = "#555", GRID = "#e3e5e8";
  var SLOW = 10;                              // this many updates in slow motion, then real time
  var PHASES = [1.1, 0.9, 1.1, 1.0];          // s: predict, measure, update, hold
  var RATE_MIN = -6, RATE_MAX = 10;           // m/s

  function setup(root, data) {
    var steps = data.steps, last = steps.length - 1, sigma = data.sigma;
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;gap:10px;margin:6px 0 0";
    function makeButton(label) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.style.cssText = "min-width:76px;padding:4px 10px;font-size:14px;border:1px solid #999;" +
        "border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      bar.appendChild(b);
      return b;
    }
    var button = makeButton("Play"), next = makeButton("Next step");
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 1; slider.max = last; slider.value = 1;
    slider.setAttribute("aria-label", "Radar scan");
    slider.style.cssText = "flex:1;min-width:0";
    bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    // The left end of the range axis: fixed in slow motion, then following the car smoothly.
    var start = [], x = 9.4;
    steps.forEach(function (s, i) { if (i > SLOW) x += (s.post[0] - 3.4 - x) * 0.08; start.push(x); });

    var index = 1, phase = 0, part = 0, playing = false, before = 0;  // part: 0 to 1 within the phase

    function text(s, px, py, size, align, bold, color) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = color || INK; g.fillText(s, px, py);
    }
    function line(points, color, width, dash) {
      g.beginPath();
      points.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      g.setLineDash(dash || []); g.strokeStyle = color; g.lineWidth = width; g.stroke(); g.setLineDash([]);
    }
    function clip(panel, drawInside) {
      g.save(); g.beginPath(); g.rect(LEFT, panel[0] - 2, RIGHT - LEFT, panel[1] - panel[0] + 3); g.clip();
      drawInside(); g.restore();
    }
    // A bell curve. All curves of a panel have the same area, so a narrower one is taller.
    function bell(mean, sd, color, toX, perUnit, panel, narrowest, alpha) {
      var top = (panel[1] - panel[0] - 6) * narrowest / sd, points = [], u, px;
      for (px = LEFT; px <= RIGHT; px += 1) {
        u = ((px - toX(mean)) / perUnit) / sd;
        points.push([px, panel[1] - top * Math.exp(-u * u / 2)]);
      }
      g.globalAlpha = alpha;
      line(points, color, 2);
      g.lineTo(RIGHT, panel[1]); g.lineTo(LEFT, panel[1]);
      g.globalAlpha = 0.12 * alpha; g.fillStyle = color; g.fill();
      g.globalAlpha = 1;
    }
    function mix(a, b, w) { return a + (b - a) * w; }
    function ease(w) { return w * w * (3 - 2 * w); }
    function show(v, d) { var t = Math.abs(v).toFixed(d); return (v < 0 && Number(t) > 0 ? "\u2212" : "") + t; }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);

      var s = steps[index], old = steps[index - 1].post, slow = index <= SLOW, w = ease(part), x0 = start[index];
      var toX = function (r) { return LEFT + (r - x0) * SCALE; };
      var ratePx = (RIGHT - LEFT) / (RATE_MAX - RATE_MIN);
      var rateX = function (v) { return LEFT + (v - RATE_MIN) * ratePx; };
      var gain = s.prior[1] * s.prior[1] / (s.prior[1] * s.prior[1] + sigma * sigma);

      // What is visible in this phase.
      var prior = phase === 0 ? s.prior.map(function (v, i) { return mix(old[i], v, w); }) : s.prior;
      var measured = phase === 0 ? 0 : phase === 1 ? w : 1;
      var post = phase < 2 ? null : phase === 2 ? s.post.map(function (v, i) { return mix(s.prior[i], v, w); }) : s.post;

      text("Scan " + (index + 1) + " of " + steps.length + ", time " + s.t.toFixed(2) + " s", 20, 24, 15, "left", true);
      text(slow ? "slow motion" : "real time", 740, 24, 12, "right", false, MUTED);
      var label = slow ? ["1. Predict: move by rate \u00d7 dt, and get less certain",
        "2. Measure: the radar says " + s.z.toFixed(2) + " m",
        "3. Update: go " + Math.round(gain * 100) + "% of the way to the measurement",
        "3. Update: go " + Math.round(gain * 100) + "% of the way to the measurement"][phase]
        : "Predict, measure and update, 13 times per second (gain " + gain.toFixed(2) + ")";
      text(label, 20, 48, 13);

      // The car, seen along the line from the radar. Same horizontal scale as the range curves.
      var mid = (CAR[0] + CAR[1]) / 2;
      clip(CAR, function () {
        g.beginPath();
        for (var i = 0; i < 8; i += 2) g[i ? "lineTo" : "moveTo"](toX(s.box[i]), mid - s.box[i + 1] * SCALE);
        g.closePath(); g.fillStyle = "#f3f4f6"; g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
      });
      line([[LEFT, CAR[1] + 8], [LEFT + 60, CAR[1] + 8]], MUTED, 1.5);
      line([[LEFT + 53, CAR[1] + 4], [LEFT + 60, CAR[1] + 8], [LEFT + 53, CAR[1] + 12]], MUTED, 1.5);
      text("away from the radar", LEFT + 68, CAR[1] + 12, 10, "left", false, MUTED);
      text("car ahead", toX((s.box[0] + s.box[4]) / 2) + 80, mid + 4, 11, "center", true);

      // Range.
      line([[LEFT, RANGE[1]], [RIGHT, RANGE[1]]], "#999", 1);
      for (var m = Math.ceil(x0); toX(m) <= RIGHT; ++m) {
        line([[toX(m), RANGE[1]], [toX(m), RANGE[1] + 4]], "#999", 1);
        text(m + " m", toX(m), RANGE[1] + 16, 10, "center", false, MUTED);
      }
      clip(RANGE, function () {
        var narrow = Math.min(s.post[1], s.prior[1], sigma, slow ? old[1] : 9);
        bell(prior[0], prior[1], BLUE, toX, SCALE, RANGE, narrow, 1);
        if (measured) bell(s.z, sigma, ORANGE, toX, SCALE, RANGE, narrow, measured);
        if (post) bell(post[0], post[1], GREEN, toX, SCALE, RANGE, narrow, 1);
      });
      text("range", LEFT, RANGE[0] + 4, 12, "left", true);
      if (measured) {
        g.globalAlpha = measured;
        var dotY = mid - s.side * SCALE;
        line([[toX(s.z), dotY], [toX(s.z), RANGE[1]]], ORANGE, 1, [3, 3]);
        g.beginPath(); g.arc(toX(s.z), dotY, 7, 0, 7); g.fillStyle = "#fff"; g.fill();
        g.beginPath(); g.arc(toX(s.z), dotY, 5.5, 0, 7); g.fillStyle = ORANGE; g.fill();
        g.globalAlpha = 1;
      }

      // Rate.
      line([[LEFT, RATE[1]], [RIGHT, RATE[1]]], "#999", 1);
      for (var v = RATE_MIN; v <= RATE_MAX; v += 2) {
        line([[rateX(v), RATE[1]], [rateX(v), RATE[1] + 4]], "#999", 1);
        text(show(v, 0) + (v === RATE_MAX ? " m/s" : ""), rateX(v), RATE[1] + 16, 10, v === RATE_MAX ? "right" : "center", false, MUTED);
      }
      clip(RATE, function () {
        var narrow = Math.min(s.post[3], s.prior[3]);
        bell(prior[2], prior[3], BLUE, rateX, ratePx, RATE, narrow, 1);
        if (post) bell(post[2], post[3], GREEN, rateX, ratePx, RATE, narrow, 1);
      });
      text("rate (not measured)", LEFT, RATE[0] + 4, 12, "left", true);

      // Numbers, which double as the legend.
      var cells = [[20, BLUE, "prediction", s.prior[0], s.prior[1], s.prior[2], s.prior[3], true],
                   [270, ORANGE, "measurement", s.z, sigma, 0, 0, phase > 0],
                   [520, GREEN, "estimate", s.post[0], s.post[1], s.post[2], s.post[3], phase > 1]];
      cells.forEach(function (c, k) {
        g.fillStyle = c[1]; g.fillRect(c[0], 524, 12, 12);
        text(c[2], c[0] + 18, 534, 12, "left", true);
        if (!c[7]) return;
        text(c[3].toFixed(2) + " \u00b1 " + c[4].toFixed(2) + " m" +
             (k === 1 ? "" : ",  " + show(c[5], 1) + " \u00b1 " + c[6].toFixed(1) + " m/s"), c[0] + 18, 550, 11);
      });
      text(data.credit, 20, 563, 8, "left", false, MUTED);
      slider.value = index;
      slider.setAttribute("aria-valuetext", "scan " + (index + 1) + ", gain " + gain.toFixed(2));
    }

    function advance(seconds) {
      while (seconds > 0) {
        var length = index <= SLOW ? PHASES[phase] : steps[index].t - steps[index - 1].t;
        var left = (1 - part) * length;
        if (seconds < left) { part += seconds / length; return; }
        seconds -= left; part = 0;
        if (index <= SLOW && phase < 3) { ++phase; continue; }
        if (index === last) { index = 1; phase = 0; return; }
        ++index; phase = index <= SLOW ? 0 : 3;
      }
    }
    function tick(now) {
      if (!playing) return;
      advance(Math.min(now - before, 250) / 1000);
      before = now;
      draw();
      requestAnimationFrame(tick);
    }
    function play(on) {
      if (on === playing) return;
      playing = on;
      button.textContent = on ? "Pause" : "Play";
      if (on) {
        if (index <= SLOW && phase === 3 && part === 1) part = 0;
        before = performance.now(); requestAnimationFrame(tick);
      }
    }
    button.addEventListener("click", function () { play(!playing); });
    next.addEventListener("click", function () {  // show the next finished phase
      play(false);
      if (index > SLOW) { index = index === last ? 1 : index + 1; phase = index <= SLOW ? 0 : 3; }
      else if (part < 1 && phase < 3) { /* finish the phase that was running */ }
      else if (phase < 2) ++phase;
      else { ++index; phase = index <= SLOW ? 0 : 3; }
      part = 1; draw();
    });
    slider.addEventListener("input", function () { play(false); index = Number(slider.value); phase = 3; part = 1; draw(); });
    window.addEventListener("resize", draw);
    draw();

    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var seen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { seen.disconnect(); play(true); }
      }, { threshold: 0.6 });
      seen.observe(canvas);
    } else { phase = 3; part = 1; draw(); }
  }

  document.querySelectorAll(".kalman-update").forEach(function (root) {
    fetch(root.getAttribute("data-src"))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { setup(root, data); })
      .catch(function () {});  // keep the static picture
  });
})();
