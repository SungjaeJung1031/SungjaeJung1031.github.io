// Plays track.json: the lead car tracked on the ground. Used by the post about the Extended Kalman Filter.
// Needs own-motion.js.
// Markup: <div class="radar-track" data-src="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 470, SCALE = 20.5, X0 = 110, Y0 = 200, TOP = 58, BOTTOM = 354;
  var BLUE = "#2a78d6", ORANGE = "#eb6834", PINK = "#d6336c", INK = "#222", MUTED = "#555", GRID = "#b9bec6";
  var ARROW = 0.6;  // s: an arrow shows where the car would be after this time

  function setup(root, data) {
    var frames = data.frames, last = frames.length - 1;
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
    var button = makeButton("Play"), pace = makeButton("Speed: 1/3");
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = last; slider.value = 0;
    slider.setAttribute("aria-label", "Radar scan");
    slider.style.cssText = "flex:1;min-width:0";
    bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    var index = 0, playing = false, clock = 0, before = 0, speed = 1 / 3;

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
    function dot(p, r, color) { g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = color; g.fill(); }
    function arrow(from, v, color, width, dash) {
      var x = from[0] + v[0] * ARROW * SCALE, y = from[1] - v[1] * ARROW * SCALE;
      var a = Math.atan2(y - from[1], x - from[0]), h = 5 + 2 * width;
      line([from, [x - h * 0.7 * Math.cos(a), y - h * 0.7 * Math.sin(a)]], color, width, false, null, dash);
      line([[x, y], [x - h * Math.cos(a - 0.42), y - h * Math.sin(a - 0.42)],
            [x - h * Math.cos(a + 0.42), y - h * Math.sin(a + 0.42)]], color, 1, true, color);
    }
    // A rectangle from its rear middle, seen from above.
    function car(at, yaw, back, front, width, view, fill, stroke) {
      var c = Math.cos(yaw), s = Math.sin(yaw);
      line([[back, 1], [front, 1], [front, -1], [back, -1]].map(function (k) {
        var x = k[0], y = k[1] * width / 2;
        return view([at[0] + x * c - y * s, at[1] + x * s + y * c]);
      }), stroke, 1.6, true, fill);
    }
    function degrees(v) {
      var a = Math.round(Math.atan2(v[1], v[0]) * 180 / Math.PI);
      return a === 0 ? "straight" : Math.abs(a) + "\u00b0 to the " + (a > 0 ? "left" : "right");
    }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var f = frames[index], i, j, q;
      var view = function (p) { return [X0 + (p[0] - f.own[0]) * SCALE, Y0 - (p[1] - f.own[1]) * SCALE]; };
      var moving = ownMotion.motion(frames, index), words = ownMotion.describe(moving);

      text("Tracking the car ahead on the ground", 20, 24, 15, "left", true);
      text("time " + f.t.toFixed(1) + " s", 740, 24, 13, "right");
      text("The map keeps its direction. The own car turns.", 20, 44, 11, "left", false, MUTED);

      g.save(); g.beginPath(); g.rect(20, TOP, 720, BOTTOM - TOP); g.clip();
      var gx = Math.round(f.own[0] / 5) * 5, gy = Math.round(f.own[1] / 5) * 5;
      for (i = -10; i <= 35; i += 5) for (j = -10; j <= 10; j += 5) {
        q = view([gx + i, gy + j]);
        line([[q[0] - 3, q[1]], [q[0] + 3, q[1]]], GRID, 1); line([[q[0], q[1] - 3], [q[0], q[1] + 3]], GRID, 1);
      }
      car(f.rear, f.box_yaw, 0, data.length, data.width, view, "#f3f4f6", "#777");
      ownMotion.drawPath(g, ownMotion.path(frames, index).map(view));
      car([f.own[0], f.own[1]], f.own[2], -4.1, 0, 1.75, view, "#fff", INK);
      ownMotion.drawWheels(g, view([f.own[0] - 0.82 * Math.cos(f.own[2]), f.own[1] - 0.82 * Math.sin(f.own[2])]), f.own[2], moving.wheel, SCALE);

      for (i = Math.max(0, index - 40); i <= index; ++i) {
        g.globalAlpha = i === index ? 1 : 0.45 * (1 - (index - i) / 41);
        dot(view(frames[i].radar), i === index ? 4.5 : 3, ORANGE);
      }
      g.globalAlpha = 1;
      var track = [];
      for (i = Math.max(0, index - 80); i <= index; ++i) track.push(view(frames[i].at));
      if (track.length > 1) line(track, BLUE, 2);

      // Where the car is with 95% probability: 2.45 sigma for two dimensions.
      var a = f.cov[0], b = f.cov[1], d = f.cov[2], m = (a + d) / 2, h = Math.sqrt((a - d) * (a - d) / 4 + b * b);
      var at = view(f.at);
      g.beginPath();
      g.ellipse(at[0], at[1], 2.45 * SCALE * Math.sqrt(m + h), 2.45 * SCALE * Math.sqrt(Math.max(m - h, 0)),
                -Math.atan2(2 * b, a - d) / 2, 0, 7);
      g.fillStyle = "rgba(42,120,214,0.18)"; g.fill(); g.strokeStyle = BLUE; g.lineWidth = 1; g.stroke();

      arrow(at, f.true_v, "#9aa0a8", 7);
      arrow(at, f.own_car_v, PINK, 2, [6, 4]);
      arrow(at, f.v, BLUE, 2.5);
      g.restore();

      var own = view([f.own[0], f.own[1]]);
      text("own car: " + words.speed, 28, own[1] + 62, 11);
      text(words.turn, 28, own[1] + 77, 11, "left", words.turning);
      line([[610, 340], [610 + 5 * SCALE, 340]], INK, 1.5); text("5 m", 610 + 2.5 * SCALE, 334, 10, "center");

      var rows = [["#9aa0a8", "reference", f.true_v], [BLUE, "filter on the ground", f.v],
                  [PINK, "filter in the own car, own speed added", f.own_car_v]];
      text("speed", 400, 374, 10, "right", false, MUTED); text("direction of the car ahead", 430, 374, 10, "left", false, MUTED);
      rows.forEach(function (r, k) {
        var y = 392 + 18 * k;
        line([[22, y - 4], [44, y - 4]], r[0], k ? 2.5 : 6, false, null, k === 2 ? [6, 4] : null);
        text(r[1], 54, y, 12, "left", k === 1);
        text(Math.hypot(r[2][0], r[2][1]).toFixed(1) + " m/s", 400, y, 12, "right");
        text(degrees(r[2]), 430, y, 12);
      });
      dot([600, 388], 4, ORANGE); text("radar", 612, 392, 12);
      g.beginPath(); g.ellipse(600, 406, 9, 5, 0, 0, 7); g.fillStyle = "rgba(42,120,214,0.18)"; g.fill(); g.strokeStyle = BLUE; g.lineWidth = 1; g.stroke();
      text("95% area", 612, 410, 12);
      ownMotion.drawPath(g, [[588, 424], [610, 424]]); text("path of the own car,", 616, 428, 11); text("next 3 s", 616, 441, 11);
      text(data.credit, 20, 460, 9, "left", false, MUTED);
      slider.value = index;
      slider.setAttribute("aria-valuetext", f.t.toFixed(1) + " seconds");
    }

    function tick(now) {
      if (!playing) return;
      clock += Math.min(now - before, 250) / 1000 * speed;
      before = now;
      if (clock > frames[last].t + 1) clock = 0;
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
      speed = speed === 1 ? 1 / 3 : 1;
      pace.textContent = speed === 1 ? "Speed: 1" : "Speed: 1/3";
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

  document.querySelectorAll(".radar-track").forEach(function (root) {
    fetch(root.getAttribute("data-src"))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { setup(root, data); })
      .catch(function () {});  // keep the static picture
  });
})();
