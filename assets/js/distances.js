// Plays distances.mp4 with distances.json: how far away the cars are, by four methods. Used by the post about camera distances.
// Markup: <div class="distances" data-src="..." data-film="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, FILM_Y = 30, FAR = 80, X0 = 150, X1 = 748, ROW = 34, H = 616;
  var COLORS = ["#2a78d6", "#d6336c", "#2f9e44", "#8250c4", "#e8720c", "#00808a", "#c92a2a", "#8a6d00"];
  var INK = "#222", MUTED = "#555", GRID = "#e3e5e8";
  var ROWS = [["flat road", 6], ["tilted road", 7], ["height of the car", 8], ["tilt and height", 9]];

  function setup(root, data, filmUrl) {
    var frames = data.frames, last = frames.length - 1, fps = data.fps, zoom = W / data.size[0], filmH = data.size[1] * zoom, TOP = FILM_Y + filmH + 46;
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
      b.style.cssText = "min-width:64px;padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;" +
        "background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action);
      bar.appendChild(b);
      return b;
    }
    var index = 0, playing = false, clock = 0, before = 0, speed = 0.5;
    var button = makeButton("Play", function () { play(!playing); });
    var pace = makeButton("Speed: 1/2", function () {
      speed = speed === 1 ? 0.5 : 1; film.playbackRate = speed; pace.textContent = speed === 1 ? "Speed: 1" : "Speed: 1/2";
    });
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = last; slider.value = 0;
    slider.setAttribute("aria-label", "Time");
    slider.style.cssText = "flex:1;min-width:140px";
    bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    function text(s, x, y, size, align, bold, c) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = c || INK; g.fillText(s, x, y);
    }
    function line(a, b, c, width, dash) {
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]);
      g.setLineDash(dash || []); g.strokeStyle = c; g.lineWidth = width; g.stroke(); g.setLineDash([]);
    }
    function X(m) { return X0 + m / FAR * (X1 - X0); }
    function median(v) {
      v = v.slice().sort(function (a, b) { return a - b; });
      return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : null;
    }
    // The errors of all photos up to each frame would grow slowly; the last two seconds show more.
    function error(row) {
      var v = [];
      for (var i = Math.max(0, index - 2 * fps); i <= index; ++i)
        frames[i].cars.forEach(function (c) { if (c[0] >= 0 && c[5] > 8) v.push(Math.abs((c[row] > 0 ? c[row] : 150) / c[5] - 1)); });
      return median(v);
    }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var f = frames[index];
      text("How far away are these cars?", 0, 20, 15, "left", true);
      text("time " + (index / fps).toFixed(1) + " s", W, 20, 13, "right");
      if (film.readyState >= 2) g.drawImage(film, 0, FILM_Y, W, filmH);
      else { g.fillStyle = "#111"; g.fillRect(0, FILM_Y, W, filmH); }
      g.save(); g.beginPath(); g.rect(0, FILM_Y, W, filmH); g.clip();
      f.cars.forEach(function (c) {
        g.strokeStyle = c[0] < 0 ? "rgba(255,255,255,0.6)" : COLORS[c[0] % COLORS.length]; g.lineWidth = c[0] < 0 ? 1 : 2.4;
        g.strokeRect(c[1] * zoom, FILM_Y + c[2] * zoom, (c[3] - c[1]) * zoom, (c[4] - c[2]) * zoom);
      });
      f.cars.forEach(function (c) {
        if (c[0] < 0) return;
        var s = c[5].toFixed(0) + " m", x = (c[1] + c[3]) / 2 * zoom, y = FILM_Y + c[2] * zoom - 9;
        g.font = "bold 11px Helvetica, Arial, sans-serif";
        var w = g.measureText(s).width + 7;
        g.fillStyle = COLORS[c[0] % COLORS.length]; g.fillRect(x - w / 2, y - 7, w, 14);
        text(s, x, y + 4, 11, "center", true, "#fff");
      });
      g.restore();

      var down = TOP + ROWS.length * ROW;
      text("Distance by each method (dots), and the true one (lines)", 0, TOP - 24, 12.5, "left", true);
      text("error, last 2 s", X1, TOP - 24, 11, "right", false, MUTED);
      for (var m = 0; m <= FAR; m += 10) {
        line([X(m), TOP - 8], [X(m), down], GRID, 1);
        text(m + " m", X(m), down + 14, 10, "center", false, MUTED);
      }
      f.cars.forEach(function (c) {
        if (c[0] >= 0 && c[5] < FAR) { g.globalAlpha = 0.55; line([X(c[5]), TOP - 8], [X(c[5]), down], COLORS[c[0] % COLORS.length], 2.2); g.globalAlpha = 1; }
      });
      ROWS.forEach(function (r, i) {
        var y = TOP + i * ROW + ROW / 2 - 4, e = error(r[1]);
        text(r[0], X0 - 12, y + 4, 12, "right", i === 3);
        line([X0, y + ROW / 2], [X1, y + ROW / 2], GRID, 1);
        f.cars.forEach(function (c) {
          if (c[0] < 0) return;
          var v = c[r[1]], out = v <= 0 || v > FAR, x = out ? X1 - 58 : X(v), col = COLORS[c[0] % COLORS.length];
          g.beginPath();
          if (out) { g.moveTo(x, y - 5); g.lineTo(x + 9, y); g.lineTo(x, y + 5); g.closePath(); } else g.arc(x, y, 5.5, 0, 7);
          g.fillStyle = col; g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke();
        });
        if (e !== null) {
          g.fillStyle = "rgba(255,255,255,0.9)"; g.fillRect(X1 - 38, y - 9, 40, 18);
          text((e * 100).toFixed(0) + "%", X1, y + 4, 12, "right", true);
        }
      });
      var a = f.tilt;
      text("Tilt of the road, learned from cars that a radar has measured: " + Math.abs(a).toFixed(1) + "\u00b0 " + (a > 0 ? "down" : "up"), 0, down + 36, 12);
      text("An arrow at the right: farther than 80 m, or no answer.", W, down + 36, 11, "right", false, MUTED);
      text(data.credit, 0, H - 6, 9, "left", false, MUTED);
      slider.value = index;
      slider.setAttribute("aria-valuetext", (index / fps).toFixed(1) + " seconds");
    }

    function show(i) { index = Math.max(0, Math.min(last, i)); }
    function seek(i) { show(i); clock = index / fps; if (film.readyState) film.currentTime = (index + 0.5) / fps; draw(); }
    film.addEventListener("seeked", draw);
    film.addEventListener("loadeddata", draw);
    function tick(now) {  // the film is the clock; if it can't play, the drawing goes on without it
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
    slider.addEventListener("input", function () { var i = Number(slider.value); play(false); seek(i); });
    window.addEventListener("resize", draw);
    draw();
    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var seen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { seen.disconnect(); play(true); }
      }, { threshold: 0.5 });
      seen.observe(canvas);
    }
  }

  document.querySelectorAll(".distances").forEach(function (root) {
    function get(name) {
      return fetch(root.getAttribute(name)).then(function (r) { if (!r.ok) throw new Error(r.status); return r; });
    }
    // The whole film is loaded first, so that jumping in it works on every server.
    Promise.all([get("data-src").then(function (r) { return r.json(); }), get("data-film").then(function (r) { return r.blob(); })])
      .then(function (got) { setup(root, got[0], URL.createObjectURL(new Blob([got[1]], { type: "video/mp4" }))); })
      .catch(function () {});  // keep the static picture
  });
})();
