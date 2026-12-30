// Plays many.json: all moving cars around the own car. Used by the post about tracking many cars.
// Needs own-motion.js.
// Markup: <div class="many-cars" data-src="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 442, X0 = 380, Y0 = 198, SCALE = 5.8, TOP = 52, BOTTOM = 344;
  var BLUE = "#2a78d6", ORANGE = "#eb6834", PINK = "#d6336c", OCHRE = "#c77700", INK = "#222", MUTED = "#555", GRID = "#e3e5e8";
  var TRAIL = 14;  // frames, about 2 s

  function setup(root, data) {
    var frames = data.frames, last = frames.length - 1;
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;gap:10px;margin:6px 0 0;flex-wrap:wrap";
    function makeButton(label) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.style.cssText = "min-width:76px;padding:4px 10px;font-size:14px;border:1px solid #999;" +
        "border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      bar.appendChild(b);
      return b;
    }
    var button = makeButton("Play"), pace = makeButton("Speed: 1/2"), truth = makeButton("Hide the annotations");
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = last; slider.value = 0;
    slider.setAttribute("aria-label", "Time");
    slider.style.cssText = "flex:1;min-width:120px";
    bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    var index = 0, playing = false, clock = 0, before = 0, speed = 0.5, show = true;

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
    function view(x, y) { return [X0 + x * SCALE, Y0 - y * SCALE]; }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var f = frames[index], c = Math.cos(f.own[2]), s = Math.sin(f.own[2]), i;
      var ground = function (x, y) {  // from the ground to the own car's view
        var dx = x - f.own[0], dy = y - f.own[1];
        return view(dx * c + dy * s, dy * c - dx * s);
      };
      var moving = ownMotion.motion(frames, index), words = ownMotion.describe(moving);
      var found = f.cars.filter(function (k) { return k[5]; }).length;
      var wrong = f.tracks.filter(function (k) { return !k[5]; }).length;

      text("Every moving car around the own car", 20, 24, 15, "left", true);
      text("time " + f.t.toFixed(1) + " s", 740, 24, 13, "right");
      text(show ? "moving cars: " + f.cars.length + ",  tracked: " + found + ",  tracks on nothing: " + wrong
                : "tracks: " + f.tracks.length, 20, 43, 12, "left", false, MUTED);
      line([[20, TOP], [740, TOP], [740, BOTTOM], [20, BOTTOM]], GRID, 1, true, "#fbfbfc");
      g.save(); g.beginPath(); g.rect(20, TOP, 720, BOTTOM - TOP); g.clip();
      ownMotion.drawGround(g, f.own, 10, 80, function (p) { return ground(p[0], p[1]); });
      for (i = 0; i < f.still.length; i += 2) dot(view(f.still[i], f.still[i + 1]), 1.3, "#aab0b8");
      if (show) f.cars.forEach(function (k) {
        var a = Math.cos(k[2]), b = Math.sin(k[2]), l = k[3] / 2, w = k[4] / 2;
        line([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(function (m) {
          return view(k[0] + m[0] * l * a - m[1] * w * b, k[1] + m[0] * l * b + m[1] * w * a);
        }), k[5] ? INK : PINK, k[5] ? 1.4 : 2, true, k[5] ? "#eceff3" : "rgba(214,51,108,0.12)", k[5] ? null : [4, 3]);
      });
      ownMotion.drawPath(g, ownMotion.path(frames, index).map(function (p) { return ground(p[0], p[1]); }));
      line([view(-0.7, 0.9), view(3.4, 0.9), view(3.4, -0.9), view(-0.7, -0.9)], INK, 1.6, true, "#fff");
      ownMotion.drawWheels(g, view(2.3, 0), 0, moving.wheel, SCALE, 1.7);
      f.tracks.forEach(function (k) {
        var trail = [];
        for (i = Math.max(0, index - TRAIL); i <= index; ++i)
          frames[i].tracks.forEach(function (o) { if (o[0] === k[0]) trail.push(ground(o[1], o[2])); });
        var color = show && !k[5] ? OCHRE : BLUE, p = ground(k[1], k[2]), q = ground(k[1] + 0.6 * k[3], k[2] + 0.6 * k[4]);
        g.globalAlpha = 0.45;
        if (trail.length > 1) line(trail, color, 2);
        g.globalAlpha = 1;
        line([p, q], color, 2);
        dot(p, 5.5, "#fff"); dot(p, 4, color);
        text(String(k[0]), p[0], p[1] - 9, 10, "center", true, INK);
      });
      for (i = 0; i < f.used.length; i += 2) dot(view(f.used[i], f.used[i + 1]), 2, ORANGE);
      g.restore();
      g.fillStyle = "rgba(251,251,252,0.9)"; g.fillRect(22, TOP + 2, 200, 20);
      text("own car: " + words.speed + ", ", 28, TOP + 16, 11); text(words.turn, 122, TOP + 16, 11, "left", words.turning);
      [-60, -40, -20, 0, 20, 40, 60].forEach(function (m) {
        text(m === 0 ? "own car" : Math.abs(m) + " m", X0 + m * SCALE, BOTTOM + 14, 10, "center", false, MUTED);
      });

      var y = 382;
      dot([28, y - 4], 1.6, "#8a8f98"); text("standing things", 40, y, 11);
      dot([148, y - 4], 2.6, ORANGE); text("moving returns", 158, y, 11);
      line([[262, y - 4], [280, y - 4]], BLUE, 2); dot([262, y - 4], 4, BLUE); text("track with its number and velocity", 288, y, 11);
      ownMotion.drawPath(g, [[488, y - 4], [510, y - 4]]); text("path of the own car, next 3 s", 518, y, 11);
      text("+", 499, y + 23, 12, "center", false, "#8a8f98"); text("fixed points on the ground, 10 m apart", 518, y + 23, 11);
      if (show) {
        line([[22, y + 14], [40, y + 14], [40, y + 23], [22, y + 23]], INK, 1.4, true, "#eceff3"); text("tracked car", 48, y + 23, 11);
        line([[142, y + 14], [160, y + 14], [160, y + 23], [142, y + 23]], PINK, 1.8, true, "rgba(214,51,108,0.12)", [4, 3]); text("missed car", 168, y + 23, 11);
        dot([262, y + 19], 4, OCHRE); text("track on nothing", 288, y + 23, 11);
      }
      text(data.credit, 20, 432, 9, "left", false, MUTED);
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
      speed = speed === 1 ? 0.5 : 1;
      pace.textContent = speed === 1 ? "Speed: 1" : "Speed: 1/2";
    });
    truth.addEventListener("click", function () {
      show = !show;
      truth.textContent = (show ? "Hide" : "Show") + " the annotations";
      draw();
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

  document.querySelectorAll(".many-cars").forEach(function (root) {
    fetch(root.getAttribute("data-src"))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { setup(root, data); })
      .catch(function () {});  // keep the static picture
  });
})();
