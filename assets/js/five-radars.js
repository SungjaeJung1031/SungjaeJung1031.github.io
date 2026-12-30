// Plays passing.json: an oncoming car handed over between radars. Used by the post about five radars.
// Needs own-motion.js.
// Markup: <div class="five-radars" data-src="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 604, X0 = 410, Y0 = 118, FAR = 4;          // overview: own car's place, pixels per meter
  var MAP = [50, 196], ZOOM = [226, 402], NEAR = 26, PLOT = [438, 518];
  var BLUE = "#2a78d6", ORANGE = "#eb6834", PINK = "#d6336c", OCHRE = "#c77700";
  var INK = "#222", MUTED = "#555", GRID = "#e3e5e8";
  var NAMES = ["front", "front left", "front right", "back left", "back right"];

  function setup(root, data) {
    var frames = data.frames, last = frames.length - 1, end = frames[last].t;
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
    var button = makeButton("Play"), pace = makeButton("Speed: 1/2");
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = last; slider.value = 0;
    slider.setAttribute("aria-label", "Radar scan");
    slider.style.cssText = "flex:1;min-width:0";
    bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    var index = 0, playing = false, clock = 0, before = 0, speed = 0.5;
    var ROWS = [["all", BLUE, "all radars", []], ["front", PINK, "front radar only", [6, 4]],
                ["naive", OCHRE, "all radars, every Doppler value believed", [2, 3]]];

    function text(s, x, y, size, align, bold, color) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = color || INK; g.fillText(s, x, y);
    }
    function line(points, color, width, close, fill, dash) {
      g.beginPath();
      points.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      if (close) g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      g.setLineDash(dash || []); g.strokeStyle = color; g.lineWidth = width; g.stroke(); g.setLineDash([]);
    }
    function dot(p, r, color, ring) {
      if (ring) { g.beginPath(); g.arc(p[0], p[1], r + 1.5, 0, 7); g.fillStyle = "#fff"; g.fill(); }
      g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = color; g.fill();
    }
    function box(at, yaw, back, front, width, view, fill, stroke, weight) {
      var c = Math.cos(yaw), s = Math.sin(yaw);
      line([[back, 1], [front, 1], [front, -1], [back, -1]].map(function (k) {
        var y = k[1] * width / 2;
        return view([at[0] + k[0] * c - y * s, at[1] + k[0] * s + y * c]);
      }), stroke, weight, true, fill);
    }
    function clip(panel, inside) {
      g.save(); g.beginPath(); g.rect(20, panel[0], 720, panel[1] - panel[0]); g.clip(); inside(); g.restore();
    }
    // The last scan of each radar that saw the car, if it's not older than 0.1 s.
    function recent(radar) {
      for (var i = index; i >= 0 && frames[index].t - frames[i].t < 0.1; --i)
        if (frames[i].radar === radar && frames[i].spot) return frames[i];
      return null;
    }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var f = frames[index], i, m;
      var far = function (p) { return [X0 + (p[0] - f.own[0]) * FAR, Y0 - (p[1] - f.own[1]) * FAR]; };
      var near = function (p) { return [380 + (p[0] - f.car[0]) * NEAR, (ZOOM[0] + ZOOM[1]) / 2 - (p[1] - f.car[1]) * NEAR]; };
      var active = [0, 1, 2, 3, 4].filter(recent);
      var moving = ownMotion.motion(frames, index), words = ownMotion.describe(moving);

      text("One oncoming car, five radars", 20, 24, 15, "left", true);
      text("time " + f.t.toFixed(1) + " s", 740, 24, 13, "right");
      text(active.length ? "seen by: " + active.map(function (k) { return NAMES[k]; }).join(", ") : "seen by no radar",
           20, 43, 12, "left", false, active.length ? INK : MUTED);

      // Overview, moving with the own car.
      line([[20, MAP[0]], [740, MAP[0]], [740, MAP[1]], [20, MAP[1]]], GRID, 1, true, "#fbfbfc");
      clip(MAP, function () {
        for (m = -80; m <= 80; m += 20) line([[X0 + m * FAR, MAP[1] - 5], [X0 + m * FAR, MAP[1]]], "#999", 1);
        ownMotion.drawGround(g, f.own, 10, 110, far);
        data.mounts.forEach(function (k, r) {  // the directions in which the radars look
          var c = Math.cos(f.own[2]), s = Math.sin(f.own[2]);
          var p = far([f.own[0] + k[0] * c - k[1] * s, f.own[1] + k[0] * s + k[1] * c]), a = f.own[2] + k[2];
          var on = active.indexOf(r) >= 0;
          g.beginPath(); g.moveTo(p[0], p[1]); g.arc(p[0], p[1], 44, -a - 0.6, -a + 0.6); g.closePath();
          g.fillStyle = on ? "rgba(235,104,52,0.30)" : "rgba(120,126,136,0.13)"; g.fill();
        });
        active.forEach(function (r) {
          var q = recent(r), k = data.mounts[r], c = Math.cos(q.own[2]), s = Math.sin(q.own[2]);
          line([far([q.own[0] + k[0] * c - k[1] * s, q.own[1] + k[0] * s + k[1] * c]), far(q.spot)], ORANGE, 1.2);
        });
        ownMotion.drawPath(g, ownMotion.path(frames, index).map(far));
        box([f.own[0], f.own[1]], f.own[2], -0.9, 3.4, 1.75, far, "#fff", INK, 1.4);
        ROWS.slice().reverse().forEach(function (r) {
          var p = far(f[r[0]]);
          if (r[0] === "all") return;
          dot(p, 3.5, r[1], true);
        });
        box([f.car[0], f.car[1]], f.car[2], -data.length / 2, data.length / 2, data.width, far, "#f3f4f6", INK, 1.4);
        dot(far(f.all), 3.5, BLUE, true);
      });
      for (m = -80; m <= 80; m += 40) text(m === 0 ? "own car" : Math.abs(m) + " m " + (m < 0 ? "behind" : "ahead"),
                                           Math.min(Math.max(X0 + m * FAR, 46), 714), MAP[1] + 14, 10, "center", false, MUTED);

      text("own car: " + words.speed + ", ", 28, MAP[0] + 16, 11); text(words.turn, 122, MAP[0] + 16, 11, "left", words.turning);

      // The car from close by.
      line([[20, ZOOM[0]], [740, ZOOM[0]], [740, ZOOM[1]], [20, ZOOM[1]]], GRID, 1, true, "#fbfbfc");
      clip(ZOOM, function () {
        box([f.car[0], f.car[1]], f.car[2], -data.length / 2, data.length / 2, data.width, near, "#f3f4f6", INK, 1.8);
        for (i = index; i >= 0 && f.t - frames[i].t < 0.6; --i) if (frames[i].spot) {  // moved along with the car
          var q = frames[i], p = near([q.spot[0] - q.car[0] + f.car[0], q.spot[1] - q.car[1] + f.car[1]]);
          g.globalAlpha = i === index ? 1 : 0.5 * (1 - (f.t - q.t) / 0.6);
          dot(p, 4, ORANGE);
        }
        g.globalAlpha = 1;
        var a = f.cov[0], b = f.cov[1], d = f.cov[2], n = (a + d) / 2, h = Math.sqrt((a - d) * (a - d) / 4 + b * b), at = near(f.all);
        g.beginPath();
        g.ellipse(at[0], at[1], 2.45 * NEAR * Math.sqrt(n + h), 2.45 * NEAR * Math.sqrt(Math.max(n - h, 0)), -Math.atan2(2 * b, a - d) / 2, 0, 7);
        g.fillStyle = "rgba(42,120,214,0.15)"; g.fill(); g.strokeStyle = BLUE; g.lineWidth = 1; g.stroke();
        ROWS.slice().reverse().forEach(function (r) {
          var p = near(f[r[0]]), x = Math.min(Math.max(p[0], 32), 728), y = Math.min(Math.max(p[1], ZOOM[0] + 12), ZOOM[1] - 12);
          if (x === p[0] && y === p[1]) { dot(p, 5.5, r[1], true); return; }
          var t = Math.atan2(p[1] - y || 0, p[0] - x || 0);  // outside: an arrowhead at the edge
          line([[x + 7 * Math.cos(t), y + 7 * Math.sin(t)], [x + 8 * Math.cos(t + 2.5), y + 8 * Math.sin(t + 2.5)],
                [x + 8 * Math.cos(t - 2.5), y + 8 * Math.sin(t - 2.5)]], r[1], 1, true, r[1]);
        });
      });
      text("the car from close by", 28, ZOOM[0] + 16, 11, "left", true);
      line([[32, ZOOM[1] - 10], [32 + 3 * NEAR, ZOOM[1] - 10]], INK, 1.5); text("3 m", 32 + 1.5 * NEAR, ZOOM[1] - 15, 10, "center");

      // Error over time.
      var X = function (t) { return 48 + t / end * 692; }, Y = function (e) { return PLOT[1] - Math.min(e, 15) / 15 * (PLOT[1] - PLOT[0]); };
      text("error of the position", 20, PLOT[0] - 14, 11, "left", true);
      [0, 5, 10, 15].forEach(function (e) { line([[48, Y(e)], [740, Y(e)]], GRID, 1); text(e + " m", 42, Y(e) + 3, 10, "right", false, MUTED); });
      for (m = 0; m <= end; m += 2) text(m + " s", X(m), PLOT[1] + 14, 10, "center", false, MUTED);
      ROWS.slice().reverse().forEach(function (r) {
        var points = [];
        for (i = 0; i <= index; ++i) points.push([X(frames[i].t), Y(frames[i][r[0]][2])]);
        if (points.length > 1) line(points, r[1], 2, false, null, r[3]);
      });
      var x = 20;
      ROWS.forEach(function (r) {
        line([[x, 551], [x + 22, 551]], r[1], 2.5, false, null, r[3]); dot([x + 11, 551], 4, r[1], true);
        text(r[2] + ": " + f[r[0]][2].toFixed(1) + " m", x + 30, 555, 11, "left", r[0] === "all");
        x += r[0] === "all" ? 160 : 200;
      });
      dot([31, 572], 4, ORANGE); text("where the radar signal was reflected", 50, 576, 11);
      ownMotion.drawPath(g, [[270, 572], [292, 572]]); text("path of the own car, next 3 s", 300, 576, 11);
      text("+", 494, 576, 12, "center", false, "#8a8f98"); text("fixed points on the ground, 10 m apart", 506, 576, 11);
      text(data.credit, 20, 596, 9, "left", false, MUTED);
      slider.value = index;
      slider.setAttribute("aria-valuetext", f.t.toFixed(1) + " seconds");
    }

    function tick(now) {
      if (!playing) return;
      clock += Math.min(now - before, 250) / 1000 * speed;
      before = now;
      if (clock > end + 1) clock = 0;
      var i = clock < frames[index].t ? 0 : index;
      while (i < last && frames[i + 1].t <= clock) ++i;
      if (i !== index) { index = i; draw(); }
      requestAnimationFrame(tick);
    }
    function play(on) {
      if (on === playing) return;
      playing = on;
      button.textContent = on ? "Pause" : "Play";
      if (on) { clock = index === last ? 0 : frames[index].t; before = performance.now(); requestAnimationFrame(tick); }
    }
    button.addEventListener("click", function () { play(!playing); });
    pace.addEventListener("click", function () {
      speed = speed === 1 ? 0.5 : 1;
      pace.textContent = speed === 1 ? "Speed: 1" : "Speed: 1/2";
    });
    slider.addEventListener("input", function () { play(false); index = Number(slider.value); draw(); });
    window.addEventListener("resize", draw);
    draw();

    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var seen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { seen.disconnect(); play(true); }
      }, { threshold: 0.6 });
      seen.observe(canvas);
    }
  }

  document.querySelectorAll(".five-radars").forEach(function (root) {
    fetch(root.getAttribute("data-src"))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { setup(root, data); })
      .catch(function () {});  // keep the static picture
  });
})();
