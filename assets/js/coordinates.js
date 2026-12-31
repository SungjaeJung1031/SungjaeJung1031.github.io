// Plays coordinates.json: radar returns in radar, car and ground coordinates. Used by the post about reading nuScenes.
// Markup: <div class="coordinates" data-src="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 560, TOP = 74, BOTTOM = 500;
  var COLORS = ["#2a78d6", "#eb6834", "#008a17", "#8250c4", "#b07700"], INK = "#222", MUTED = "#555", GRID = "#e3e5e8";
  var NAMES = ["front", "front left", "front right", "back left", "back right"];
  var STEPS = ["1. Radar", "2. Car", "3. Ground"];
  var WORDS = ["Radar coordinates: every radar believes that it is at 0 and looks to the right.",
               "Car coordinates: each radar is at its place and looks in its direction. The car is at 0.",
               "Ground coordinates: the car is where it was at that moment."];
  // Middle of the view in m, and pixels per m, for each step.
  var VIEWS = [[25, 0, 4.9], [0, 0, 4.1], [14, -12, 4.4]];

  function setup(root, data) {
    var frames = data.frames, last = frames.length - 1, end = frames[last].t;
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var bar = document.createElement("div"), choice = document.createElement("div");
    bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:6px 0 0";
    choice.style.cssText = "display:flex;gap:6px";
    function makeButton(label, parent) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;" +
        "background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      parent.appendChild(b);
      return b;
    }
    var buttons = STEPS.map(function (s) { return makeButton(s, choice); });
    bar.appendChild(choice);
    var drive = makeButton("Drive", bar);
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = last; slider.value = last;
    slider.setAttribute("aria-label", "Time");
    slider.style.cssText = "flex:1;min-width:120px";
    bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    var index = last, step = 0, from = 0, now = 0, began = 0, moving = false, driving = false, clock = 0, before = 0, tour = [];

    function text(s, x, y, size, align, bold, color) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = color || INK; g.fillText(s, x, y);
    }
    // Applies a placement by the given part: 0 leaves the point alone, 1 moves and turns it fully.
    function place(p, at, part) {
      var a = at[2] * part, c = Math.cos(a), s = Math.sin(a);
      return [p[0] * c - p[1] * s + at[0] * part, p[0] * s + p[1] * c + at[1] * part];
    }
    function mix(a, b, w) { return a + (b - a) * w; }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var mounted = Math.min(now, 1), grounded = Math.max(now - 1, 0);
      var low = Math.min(Math.floor(now), 1), w = now - low, A = VIEWS[low], B = VIEWS[low + 1];
      var cx = mix(A[0], B[0], w), cy = mix(A[1], B[1], w), scale = mix(A[2], B[2], w);
      var view = function (p) { return [W / 2 + (p[0] - cx) * scale, (TOP + BOTTOM) / 2 - (p[1] - cy) * scale]; };

      text("The same returns in three coordinate systems", 20, 24, 15, "left", true);
      text("first " + frames[index].t.toFixed(1) + " s of the drive", 740, 24, 13, "right");
      text(WORDS[step], 20, 46, 12.5);

      g.save(); g.beginPath(); g.rect(20, TOP, 720, BOTTOM - TOP); g.clip();
      g.fillStyle = "#fbfbfc"; g.fillRect(20, TOP, 720, BOTTOM - TOP);
      if (grounded > 0) {  // the annotated cars that stand still
        g.globalAlpha = grounded * grounded;
        data.cars.forEach(function (k) {
          g.beginPath();
          [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(function (e, i) {
            var q = view(place([e[0] * k[3] / 2, e[1] * k[4] / 2], k, 1));
            if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]);
          });
          g.closePath(); g.fillStyle = "#eceef1"; g.fill(); g.strokeStyle = "#777"; g.lineWidth = 1; g.stroke();
        });
        g.globalAlpha = 1;
      }
      for (var i = 0; i <= index; ++i) {
        var f = frames[i], m = data.mounts[f.radar];
        g.fillStyle = COLORS[f.radar]; g.globalAlpha = 0.65;
        for (var j = 0; j < f.dm.length; j += 2) {
          var p = place(place([f.dm[j] / 10, f.dm[j + 1] / 10], m, mounted), f.own, grounded), q = view(p);
          g.fillRect(q[0] - 1, q[1] - 1, 2, 2);
        }
      }
      g.globalAlpha = 1;
      if (grounded > 0) {  // the way of the own car
        g.beginPath();
        for (i = 0; i <= index; ++i) { q = view(place([0, 0], frames[i].own, grounded)); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }
        g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
      }
      if (now < 0.5) {
        q = view([0, 0]); g.beginPath(); g.moveTo(q[0] - 5, q[1] - 7); g.lineTo(q[0] + 8, q[1]); g.lineTo(q[0] - 5, q[1] + 7); g.closePath();
        g.fillStyle = INK; g.fill();
      } else {
        g.beginPath();
        [[3.4, 0.88], [3.4, -0.88], [-0.9, -0.88], [-0.9, 0.88]].forEach(function (e, i) {
          var r = view(place(e, frames[index].own, grounded)); if (i) g.lineTo(r[0], r[1]); else g.moveTo(r[0], r[1]);
        });
        g.closePath(); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();
      }
      g.restore();
      g.strokeStyle = GRID; g.lineWidth = 1; g.strokeRect(20, TOP, 720, BOTTOM - TOP);
      g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.moveTo(32, BOTTOM - 12); g.lineTo(32 + 10 * scale, BOTTOM - 12); g.stroke();
      text("10 m", 32 + 5 * scale, BOTTOM - 17, 10, "center");
      var x = 20;
      NAMES.forEach(function (n, k) {
        g.fillStyle = COLORS[k]; g.fillRect(x, 512, 9, 9); text(n, x + 14, 521, 11); x += 14 + g.measureText(n).width + 16;
      });
      if (step === 2) {
        g.fillStyle = "#eceef1"; g.strokeStyle = "#777"; g.lineWidth = 1; g.fillRect(x + 6, 511, 18, 10); g.strokeRect(x + 6, 511, 18, 10);
        text("annotated car that stands still", x + 30, 521, 11);
      }
      text(data.credit, 20, 546, 9, "left", false, MUTED);
      slider.value = index;
      slider.setAttribute("aria-valuetext", frames[index].t.toFixed(1) + " seconds");
      buttons.forEach(function (b, k) {
        var on = k === step;
        b.style.background = on ? "#222" : "#fff"; b.style.color = on ? "#fff" : "#222"; b.setAttribute("aria-pressed", on);
      });
    }

    var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function tick(time) {
      var busy = false;
      if (moving) {
        var part = Math.min((time - began) / 1100, 1);
        now = mix(from, step, part * part * (3 - 2 * part));
        if (part >= 1) { moving = false; now = step; } else busy = true;
      }
      if (driving) {
        clock += Math.min(time - before, 250) / 1000; before = time;
        while (index < last && frames[index + 1].t <= clock) ++index;
        if (index === last) { driving = false; drive.textContent = "Drive"; } else busy = true;
      }
      draw();
      if (busy) requestAnimationFrame(tick);
    }
    function go(to) {
      if (to === step && !moving) return;
      from = now; step = to;
      if (calm) { now = to; draw(); return; }
      var idle = !moving && !driving;
      moving = true; began = performance.now();
      if (idle) requestAnimationFrame(tick);
    }
    function stopTour() { tour.forEach(clearTimeout); tour = []; }
    buttons.forEach(function (b, k) { b.addEventListener("click", function () { stopTour(); go(k); }); });
    drive.addEventListener("click", function () {
      stopTour();
      if (driving) { driving = false; drive.textContent = "Drive"; return; }
      if (index === last) index = 0;
      clock = frames[index].t; before = performance.now(); driving = true; drive.textContent = "Pause";
      if (!moving) requestAnimationFrame(tick);
    });
    slider.addEventListener("input", function () { stopTour(); driving = false; drive.textContent = "Drive"; index = Number(slider.value); if (!moving) draw(); });
    window.addEventListener("resize", draw);
    draw();

    if ("IntersectionObserver" in window && !calm) {
      var seen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) {
          seen.disconnect();
          tour = [setTimeout(function () { go(1); }, 2000), setTimeout(function () { go(2); }, 5500)];
        }
      }, { threshold: 0.6 });
      seen.observe(canvas);
    }
  }

  document.querySelectorAll(".coordinates").forEach(function (root) {
    fetch(root.getAttribute("data-src"))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { setup(root, data); })
      .catch(function () {});  // keep the static picture
  });
})();
