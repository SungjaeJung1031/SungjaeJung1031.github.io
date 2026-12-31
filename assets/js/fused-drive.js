// Plays drive.mp4 with fused.json: three cameras, and the same moment from above. Used by the post about radar and cameras.
// Needs own-motion.js.
// Markup: <div class="fused-drive" data-src="..." data-film="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, FILM_W = 760, FILM_Y = 52, TOP = 366, HALF = 122, X0 = 380, SCALE = 5.8, H = 664;
  var INK = "#222", MUTED = "#555", GRID = "#e3e5e8", ORANGE = "#eb6834", TRAIL = 24;  // frames, 2 s
  var COLORS = ["#2a78d6", "#d6336c", "#008a17", "#8250c4", "#b45f00", "#00808a", "#c92a2a", "#5c6b00"];

  function setup(root, data, filmUrl) {
    var frames = data.frames, last = frames.length - 1, fps = data.fps, zoom = FILM_W / data.size[0], filmH = data.size[1] * zoom;
    frames.forEach(function (f, i) { f.t = i / fps; });
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d"), film = document.createElement("video");
    film.muted = true; film.playsInline = true; film.preload = "auto"; film.setAttribute("muted", ""); film.setAttribute("playsinline", "");
    film.src = filmUrl;
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;gap:8px;margin:6px 0 0;flex-wrap:wrap";
    function makeButton(label, action) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;" +
        "background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action);
      bar.appendChild(b);
      return b;
    }
    var index = 0, playing = false, clock = 0, before = 0, speed = 0.5, mode = "fused", truth = false;
    var button = makeButton("Play", function () { play(!playing); });
    button.style.minWidth = "64px";
    var pace = makeButton("Speed: 1/2", function () {
      speed = speed === 1 ? 0.5 : 1; film.playbackRate = speed; pace.textContent = speed === 1 ? "Speed: 1" : "Speed: 1/2";
    });
    var both = makeButton("Radar and cameras", function () { choose("fused"); });
    var alone = makeButton("Radar only", function () { choose("radar"); });
    var marks = makeButton("Show the annotations", function () {
      truth = !truth; marks.textContent = (truth ? "Hide" : "Show") + " the annotations"; draw();
    });
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = last; slider.value = 0;
    slider.setAttribute("aria-label", "Time");
    slider.style.cssText = "flex:1;min-width:140px";
    bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    function choose(m) {
      mode = m;
      [[both, "fused"], [alone, "radar"]].forEach(function (b) {
        var on = b[1] === mode;
        b[0].style.background = on ? "#222" : "#fff"; b[0].style.color = on ? "#fff" : "#222"; b[0].setAttribute("aria-pressed", on);
      });
      draw();
    }
    var order = { fused: {}, radar: {} };  // colors in the order in which the tracks appear
    ["fused", "radar"].forEach(function (m) {
      var n = 0;
      frames.forEach(function (f) { f[m].forEach(function (k) { if (!(k[0] in order[m])) order[m][k[0]] = n++; }); });
    });
    function color(id) { return COLORS[order[mode][id] % COLORS.length]; }
    function text(s, x, y, size, align, bold, c) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y);
    }
    function line(points, c, width, close, fill, dash) {
      g.beginPath();
      points.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      if (close) g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      g.setLineDash(dash || []); g.strokeStyle = c; g.lineWidth = width; g.stroke(); g.setLineDash([]);
    }
    function dot(p, r, c, hollow) {
      g.beginPath(); g.arc(p[0], p[1], r, 0, 7);
      if (hollow) { g.strokeStyle = c; g.lineWidth = 1.2; g.stroke(); } else { g.fillStyle = c; g.fill(); }
    }
    function tag(id, x, y) {  // the number of a track, white on its color
      g.font = "bold 11px Helvetica, Arial, sans-serif";
      var w = g.measureText(String(id)).width + 7;
      g.fillStyle = color(id); g.fillRect(x - w / 2, y - 7, w, 14);
      text(String(id), x, y + 4, 11, "center", true, "#fff");
    }
    function view(x, y) { return [X0 + x * SCALE, TOP + HALF - y * SCALE]; }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var f = frames[index], c = Math.cos(f.own[2]), s = Math.sin(f.own[2]), i;
      var ground = function (x, y) {
        var dx = x - f.own[0], dy = y - f.own[1];
        return view(dx * c + dy * s, dy * c - dx * s);
      };
      text(mode === "fused" ? "Five radars and six cameras" : "Five radars alone", 0, 20, 15, "left", true);
      text("time " + f.t.toFixed(1) + " s", W, 20, 13, "right");

      // The film, with the boxes that the network found.
      text("front", 0, 44, 11.5, "left", false, MUTED); text("front right (top) and back right", data.size[0] * zoom * 0.668, 44, 11.5, "left", false, MUTED);
      if (film.readyState >= 2) g.drawImage(film, 0, FILM_Y, FILM_W, filmH);
      else { g.fillStyle = "#111"; g.fillRect(0, FILM_Y, FILM_W, filmH); }
      f.boxes.forEach(function (b) {
        var id = mode === "fused" ? b[4] : 0, x = b[0] * zoom, y = FILM_Y + b[1] * zoom, w = (b[2] - b[0]) * zoom, h = (b[3] - b[1]) * zoom;
        g.strokeStyle = id ? color(id) : "rgba(255,255,255,0.75)"; g.lineWidth = id ? 2.2 : 1; g.strokeRect(x, y, w, h);
      });
      f.boxes.forEach(function (b) {
        if (mode === "fused" && b[4]) tag(b[4], (b[0] + b[2]) / 2 * zoom, FILM_Y + b[1] * zoom - 9);
      });

      // The same moment from above.
      text("the same moment from above", 0, TOP - 8, 11.5, "left", false, MUTED);
      line([[0, TOP], [W, TOP], [W, TOP + 2 * HALF], [0, TOP + 2 * HALF]], GRID, 1, true, "#fbfbfc");
      g.save(); g.beginPath(); g.rect(0, TOP, W, 2 * HALF); g.clip();
      ownMotion.drawGround(g, f.own, 10, 80, function (p) { return ground(p[0], p[1]); });
      if (truth) f.cars.forEach(function (k) {
        var a = Math.cos(k[2]), b = Math.sin(k[2]), l = k[3] / 2, w = k[4] / 2;
        line([[1, 1], [1, -1], [-1, -1], [-1, 1]].map(function (m) {
          return view(k[0] + m[0] * l * a - m[1] * w * b, k[1] + m[0] * l * b + m[1] * w * a);
        }), INK, 1.3, true, "#e6e9ee");
      });
      var tracks = f[mode], at = {};
      tracks.forEach(function (k) { at[k[0]] = k; });
      if (mode === "fused") f.rays.forEach(function (r) {  // from the camera in the direction of the box
        var k = at[r[0]];
        if (!k) return;
        var p = view(r[1], r[2]), q = ground(k[1], k[2]), far = Math.hypot(q[0] - p[0], q[1] - p[1]) + 16;
        g.globalAlpha = 0.4; line([p, [p[0] + far * Math.cos(r[3]), p[1] - far * Math.sin(r[3])]], color(r[0]), 1.4); g.globalAlpha = 1;
      });
      for (i = 0; i < f.still.length; i += 2) dot(view(f.still[i], f.still[i + 1]), 1.2, "#b4bac2");
      ownMotion.drawPath(g, ownMotion.path(frames, index).map(function (p) { return ground(p[0], p[1]); }));
      tracks.forEach(function (k) {
        var trail = [], p = ground(k[1], k[2]);
        for (i = Math.max(0, index - TRAIL); i <= index; ++i)
          frames[i][mode].forEach(function (o) { if (o[0] === k[0]) trail.push(ground(o[1], o[2])); });
        g.globalAlpha = 0.45; if (trail.length > 1) line(trail, color(k[0]), 2.5); g.globalAlpha = 1;
        line([p, ground(k[1] + 0.6 * k[3], k[2] + 0.6 * k[4])], color(k[0]), 2);
        dot(p, 5.5, "#fff"); dot(p, 4.2, color(k[0]));
      });
      for (i = 0; i < f.vague.length; i += 2) dot(view(f.vague[i], f.vague[i + 1]), 2.2, ORANGE, true);
      for (i = 0; i < f.clear.length; i += 2) dot(view(f.clear[i], f.clear[i + 1]), 2.2, ORANGE);
      line([view(-0.7, 0.9), view(3.4, 0.9), view(3.4, -0.9), view(-0.7, -0.9)], INK, 1.6, true, "#fff");
      tracks.forEach(function (k) { var p = ground(k[1], k[2]); tag(k[0], p[0], p[1] - 14); });
      g.restore();
      [-60, -40, -20, 0, 20, 40, 60].forEach(function (m) {
        text(m === 0 ? "own car" : Math.abs(m) + " m " + (m < 0 ? "behind" : "ahead"), Math.min(Math.max(X0 + m * SCALE, 30), 730), TOP + 2 * HALF + 14, 10, "center", false, MUTED);
      });

      var y = TOP + 2 * HALF + 34;
      dot([6, y - 4], 2.6, ORANGE); text("radar, moving", 14, y, 11);
      dot([102, y - 4], 2.6, ORANGE, true); text("radar, ambiguous speed", 110, y, 11);
      dot([244, y - 4], 1.6, "#8a8f98"); text("radar, standing", 252, y, 11);
      line([[346, y - 4], [366, y - 4]], COLORS[0], 2); dot([346, y - 4], 4, COLORS[0]); text("track, trail and velocity", 374, y, 11);
      g.globalAlpha = 0.5; line([[510, y - 4], [532, y - 4]], COLORS[0], 1.4); g.globalAlpha = 1; text("direction from a camera", 540, y, 11);
      text(data.credit, 0, H - 6, 9, "left", false, MUTED);
      slider.value = index;
      slider.setAttribute("aria-valuetext", f.t.toFixed(1) + " seconds");
    }

    function show(i) { index = Math.max(0, Math.min(last, i)); }
    function seek(i) { show(i); clock = index / fps; if (film.readyState) film.currentTime = (index + 0.5) / fps; draw(); }
    film.addEventListener("seeked", draw);
    film.addEventListener("loadeddata", draw);

    // The film is the clock. If it can't play, the drawing goes on without it.
    function tick(now) {
      if (!playing) return;
      if (film.readyState >= 2 && !film.paused) clock = film.currentTime;
      else clock += Math.min(now - before, 250) / 1000 * speed;
      before = now;
      if (film.ended || clock >= (last + 0.9) / fps) { seek(0); start(); }
      var i = Math.min(last, Math.floor(clock * fps + 0.01));
      if (i !== index) { show(i); draw(); }
      requestAnimationFrame(tick);
    }
    function start() { film.playbackRate = speed; var p = film.play(); if (p && p.catch) p.catch(function () {}); }
    function play(on) {
      if (on === playing) return;
      playing = on;
      button.textContent = on ? "Pause" : "Play";
      if (on) { before = performance.now(); start(); requestAnimationFrame(tick); } else { film.pause(); seek(index); }
    }
    slider.addEventListener("input", function () {
      var i = Number(slider.value);  // before play() draws and moves the slider
      play(false); seek(i);
    });
    window.addEventListener("resize", draw);
    choose("fused");

    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var seen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { seen.disconnect(); play(true); }
      }, { threshold: 0.5 });
      seen.observe(canvas);
    }
  }

  document.querySelectorAll(".fused-drive").forEach(function (root) {
    function get(name) {
      return fetch(root.getAttribute(name)).then(function (r) { if (!r.ok) throw new Error(r.status); return r; });
    }
    // The whole film is loaded first, so that jumping in it works on every server.
    Promise.all([get("data-src").then(function (r) { return r.json(); }), get("data-film").then(function (r) { return r.blob(); })])
      .then(function (got) { setup(root, got[0], URL.createObjectURL(new Blob([got[1]], { type: "video/mp4" }))); })
      .catch(function () {});  // keep the static picture
  });
})();
