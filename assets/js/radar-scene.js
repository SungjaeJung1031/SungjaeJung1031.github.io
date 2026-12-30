// Plays the radar scans in scene.json as a view from above. Used by the Kalman filter post.
// Markup: <div class="radar-scene" data-src="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 760, H = 442, SCALE = 20.5, X0 = 110, Y0 = 259;  // pixels per meter; the radar's place
  var BLUE = "#2a78d6", ORANGE = "#eb6834", GREEN = "#008a17", INK = "#222", MUTED = "#555", GRID = "#e3e5e8", GRAY = "#8a8f98";

  function setup(root, data) {
    var frames = data.frames, last = frames.length - 1;
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);

    var bar = document.createElement("div");
    bar.style.cssText = "display:flex;align-items:center;gap:10px;margin:6px 0 0";
    var button = document.createElement("button");
    button.type = "button";
    button.style.cssText = "min-width:76px;padding:4px 10px;font-size:14px;border:1px solid #999;" +
      "border-radius:4px;background:#fff;color:#222;cursor:pointer";
    var slider = document.createElement("input");
    slider.type = "range"; slider.min = 0; slider.max = last; slider.value = 0;
    slider.setAttribute("aria-label", "Radar scan");
    slider.style.cssText = "flex:1;min-width:0";
    bar.appendChild(button); bar.appendChild(slider);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(bar);

    var index = 0, playing = false, clock = 0, before = 0;

    function text(s, x, y, size, align, bold, color) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = color || INK; g.fillText(s, x, y);
    }
    function line(points, color, width, close, fill) {
      g.beginPath();
      points.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      if (close) g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    }
    function dot(p, r, color) { g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = color; g.fill(); }
    function view(x, y) { return [X0 + x * SCALE, Y0 - y * SCALE]; }
    function pairs(flat) {
      var out = [];
      for (var i = 0; i < flat.length; i += 2) out.push(view(flat[i], flat[i + 1]));
      return out;
    }

    // A point on the ground, seen from the own car in frame f.
    function ground(f, x, y) {
      var dx = x - f.own[0], dy = y - f.own[1], c = Math.cos(f.own[2]), s = Math.sin(f.own[2]);
      return view(dx * c + dy * s, dy * c - dx * s);
    }
    function dashed(points) { g.setLineDash([6, 4]); line(points, GREEN, 2); g.setLineDash([]); }
    function cross(x, y, color) { line([[x - 3, y], [x + 3, y]], color, 1); line([[x, y - 3], [x, y + 3]], color, 1); }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var f = frames[index], m, a;
      text("The radar scans from above", 20, 24, 15, "left", true);
      text("time " + f.t.toFixed(1) + " s    range " + f.range.toFixed(1) + " m    rate " +
           (f.rate < 0 ? "\u2212" : "+") + Math.abs(f.rate).toFixed(2) + " m/s", 740, 24, 13, "right");
      for (m = 0; m <= 30; m += 5) text(m + " m", X0 + m * SCALE, 370, 10, "center", false, MUTED);
      g.save(); g.beginPath(); g.rect(20, 44, 720, 310); g.clip();
      var gx = Math.round(f.own[0] / 5) * 5, gy = Math.round(f.own[1] / 5) * 5, i, j, q;
      for (i = -40; i <= 40; i += 5) for (j = -40; j <= 40; j += 5) {
        q = ground(f, gx + i, gy + j);
        if (q[0] > 15 && q[0] < 745 && q[1] > 40 && q[1] < 358) cross(q[0], q[1], "#b9bec6");
      }
      for (m = 5; m <= 30; m += 5) {
        g.beginPath(); g.arc(X0, Y0, m * SCALE, -1.5, 1.2); g.strokeStyle = GRID; g.lineWidth = 1; g.stroke();
      }
      var path = [];
      for (i = index; i <= last && frames[i].t <= f.t + 3; ++i) path.push(ground(f, frames[i].own[0], frames[i].own[1]));
      if (path.length > 1) dashed(path);
      f.boxes.forEach(function (b) { line(pairs(b), "#aaa", 1.2, true); });
      var lead = pairs(f.lead);
      line(lead, INK, 2, true, "#f3f4f6");
      pairs(f.returns).forEach(function (p) { dot(p, 3, GRAY); });
      var bearing = Math.atan2(f.used[1], f.used[0]), arc = [];
      for (a = -10; a <= 10; ++a)
        arc.push(view(f.filter * Math.cos(bearing + a * 0.017), f.filter * Math.sin(bearing + a * 0.017)));
      line(arc, BLUE, 2);
      var used = view(f.used[0], f.used[1]);
      dot(used, 6, "#fff"); dot(used, 4.5, ORANGE);
      var x = (lead[0][0] + lead[2][0]) / 2, y = Math.max(lead[0][1], lead[1][1], lead[2][1], lead[3][1]);
      text("car ahead", x + 10, y + 18, 11, "center", true);
      g.restore();
      line([[X0 - 4.1 * SCALE, Y0 - 18], [X0, Y0 - 18], [X0, Y0 + 18], [X0 - 4.1 * SCALE, Y0 + 18]], INK, 1.5, true, "#fff");
      [-14, 14].forEach(function (side) {  // front wheels
        var cx = X0 - 0.82 * SCALE, cy = Y0 + side, dx = 7 * Math.cos(f.wheel), dy = -7 * Math.sin(f.wheel);
        line([[cx - dx, cy - dy], [cx + dx, cy + dy]], INK, 5);
      });
      text("own car", X0 - 2.5 * SCALE, Y0 + 4, 10, "center");
      var turning = Math.abs(f.turn) < 2 ? "straight" : (f.turn > 0 ? "turning left " : "turning right ") + Math.abs(f.turn).toFixed(0) + "\u00b0/s";
      text(f.speed.toFixed(1) + " m/s", 24, Y0 + 40, 11); text(turning, 24, Y0 + 55, 11, "left", f.turn >= 2 || f.turn <= -2);
      dot([26, 388], 4, GRAY); text("radar returns", 38, 392, 11);
      dot([136, 388], 4, ORANGE); text("return used", 148, 392, 11);
      line([[236, 388], [254, 388]], BLUE, 2); text("filter: " + f.filter.toFixed(1) + " m, direction not estimated", 260, 392, 11);
      line([[476, 383], [494, 383], [494, 393], [476, 393]], "#aaa", 1.2, true); text("annotated boxes (cars, people, objects)", 500, 392, 11);
      dashed([[20, 406], [38, 406]]); text("path of the own car, next 3 s", 44, 410, 11);
      cross(246, 406, "#9aa0a8"); text("fixed points on the ground, 5 m apart", 260, 410, 11);
      text(data.credit, 20, 432, 9, "left", false, MUTED);
      slider.value = index;
      slider.setAttribute("aria-valuetext", f.t.toFixed(1) + " seconds");
    }

    function tick(now) {
      if (!playing) return;
      clock += Math.min(now - before, 250) / 1000;  // real time, without a jump after a hidden tab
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
    button.textContent = "Play";
    button.addEventListener("click", function () { play(!playing); });
    slider.addEventListener("input", function () { play(false); index = Number(slider.value); draw(); });
    window.addEventListener("resize", draw);
    draw();

    // Start by itself once, when it scrolls into view, unless the reader prefers less motion.
    if ("IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var seen = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { seen.disconnect(); play(true); }
      }, { threshold: 0.6 });
      seen.observe(canvas);
    }
  }

  document.querySelectorAll(".radar-scene").forEach(function (root) {
    fetch(root.getAttribute("data-src"))
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { setup(root, data); })
      .catch(function () {});  // keep the static picture
  });
})();
