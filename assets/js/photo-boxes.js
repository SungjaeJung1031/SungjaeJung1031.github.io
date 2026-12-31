// Shows photos.json: what a detector found in a photo, for any minimum score. Used by the post about finding cars.
// Markup: <div class="photo-boxes" data-src="..."> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var W = 800, PHOTO = 450, H = 560, S = 0.5;  // photo pixels are 1600 x 900
  var ORANGE = "#ff8a1f", RED = "#ff3b3b", INK = "#222", MUTED = "#555";

  function area(b) { return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]); }
  function shared(a, b) { return area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]); }
  function overlap(a, b) { var s = shared(a, b); return s / (area(a) + area(b) - s); }

  // The same rules as in apps/judge_cars.cpp. Boxes are sorted by score, best first.
  function judge(photo, minScore, noDoubles) {
    var kept = [];
    photo.found.forEach(function (f) {
      if (f[4] < minScore) return;
      if (noDoubles && kept.some(function (k) { return overlap(k.box, f) > 0.45; })) return;
      kept.push({ box: f, verdict: "wrong" });
    });
    var taken = photo.cars.map(function () { return false; });
    kept.forEach(function (k) {
      var best = -1, ignore = k.box[3] - k.box[1] < 25;
      photo.cars.forEach(function (c, i) {
        var o = overlap(k.box, c);
        if (!c[4]) ignore = ignore || o >= 0.3 || shared(k.box, c) > 0.5 * area(k.box);
        else if (!taken[i] && o >= 0.3 && (best < 0 || o > overlap(k.box, photo.cars[best]))) best = i;
      });
      if (best >= 0) { taken[best] = true; k.verdict = "right"; } else if (ignore) k.verdict = "open";
    });
    return { kept: kept, taken: taken };
  }

  function setup(root, data, folder) {
    var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
    canvas.style.cssText = "display:block;width:100%;height:auto";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", root.querySelector("img").alt);
    var bar = document.createElement("div"), line = document.createElement("label");
    bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0 0";
    line.style.cssText = "display:flex;align-items:center;gap:10px;margin:8px 0 0;font-size:14px;font-weight:normal";
    function makeButton(label, action) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = label;
      b.style.cssText = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;" +
        "background:#fff;color:#222;cursor:pointer;white-space:nowrap";
      b.addEventListener("click", action);
      bar.appendChild(b);
      return b;
    }
    var index = 0, noDoubles = true, truth = true, pictures = [];
    makeButton("Previous", function () { index = (index + data.photos.length - 1) % data.photos.length; show(); });
    makeButton("Next photo", function () { index = (index + 1) % data.photos.length; show(); });
    var doubles = makeButton("Double boxes: removed", function () {
      noDoubles = !noDoubles; doubles.textContent = "Double boxes: " + (noDoubles ? "removed" : "kept"); draw();
    });
    var marks = makeButton("Hide the annotations", function () {
      truth = !truth; marks.textContent = truth ? "Hide the annotations" : "Show the annotations"; draw();
    });
    var slider = document.createElement("input"), words = document.createElement("span");
    slider.type = "range"; slider.min = 5; slider.max = 95; slider.value = Math.round(data.score * 100);
    slider.style.cssText = "flex:1;min-width:0";
    words.style.cssText = "min-width:150px";
    line.appendChild(words); line.appendChild(slider);
    slider.addEventListener("input", draw);
    root.textContent = "";
    root.appendChild(canvas); root.appendChild(line); root.appendChild(bar);

    function text(s, x, y, size, align, bold, color) {
      g.font = (bold ? "bold " : "") + size + "px Helvetica, Arial, sans-serif";
      g.textAlign = align || "left"; g.fillStyle = color || INK; g.fillText(s, x, y);
    }
    function rectangle(b, color, width, dash) {
      g.setLineDash(dash || []);
      g.strokeStyle = "rgba(0,0,0,0.55)"; g.lineWidth = width + 1.6; g.strokeRect(b[0] * S, b[1] * S, (b[2] - b[0]) * S, (b[3] - b[1]) * S);
      g.strokeStyle = color; g.lineWidth = width; g.strokeRect(b[0] * S, b[1] * S, (b[2] - b[0]) * S, (b[3] - b[1]) * S);
      g.setLineDash([]);
    }

    function draw() {
      var ratio = Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, canvas.clientWidth / W);
      if (canvas.width !== Math.round(W * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
      g.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      var photo = data.photos[index], score = slider.value / 100, picture = pictures[index];
      words.textContent = "Minimum score: " + score.toFixed(2);
      if (picture && picture.complete && picture.naturalWidth) g.drawImage(picture, 0, 0, W, PHOTO);
      else { g.fillStyle = "#eee"; g.fillRect(0, 0, W, PHOTO); }

      var r = judge(photo, score, noDoubles), right = 0, wrong = 0, cars = 0;
      g.save(); g.beginPath(); g.rect(0, 0, W, PHOTO); g.clip();
      if (truth) photo.cars.forEach(function (c, i) {
        if (!c[4]) return;
        ++cars;
        rectangle(c, "#fff", r.taken[i] ? 1.2 : 2, r.taken[i] ? null : [6, 4]);
      });
      r.kept.forEach(function (k) {
        if (k.verdict === "right") ++right;
        if (k.verdict === "wrong") ++wrong;
        rectangle(k.box, truth && k.verdict === "wrong" ? RED : ORANGE, 2);
      });
      if (r.kept.length <= 14) r.kept.forEach(function (k) {
        var x = k.box[0] * S, y = Math.max(k.box[1] * S, 14), s = k.box[4].toFixed(2);
        g.font = "bold 11px Helvetica, Arial, sans-serif";
        var w = g.measureText(s).width;
        g.fillStyle = truth && k.verdict === "wrong" ? RED : ORANGE; g.fillRect(x - 1, y - 14, w + 6, 13);
        text(s, x + 2, y - 4, 11, "left", true, "#111");
      });
      g.restore();

      text("Photo " + (index + 1) + " of " + data.photos.length + ": " + photo.title, 4, PHOTO + 22, 14, "left", true);
      if (truth) text(right + " of " + cars + " cars found, " + wrong + (wrong === 1 ? " wrong box" : " wrong boxes"), 796, PHOTO + 22, 14, "right", true);
      var y = PHOTO + 46;
      function key(x, color, dash, label) {
        g.fillStyle = "#777"; g.fillRect(x, y - 10, 24, 13); g.setLineDash(dash || []); g.strokeStyle = color; g.lineWidth = 2;
        g.strokeRect(x + 2, y - 8, 20, 9); g.setLineDash([]); text(label, x + 30, y, 12);
      }
      key(4, ORANGE, null, "found by the network");
      if (truth) { key(190, RED, null, "wrong"); key(280, "#fff", null, "annotated car, found"); key(460, "#fff", [5, 3], "annotated car, missed"); }
      text("Boxes on cars that are mostly hidden or lower than 25 pixels count as neither right nor wrong.", 4, PHOTO + 70, 11.5, "left", false, MUTED);
      text(data.credit, 4, PHOTO + 92, 9.5, "left", false, MUTED);
    }
    function load(i) {
      if (pictures[i]) return;
      pictures[i] = new Image(); pictures[i].onload = draw; pictures[i].src = folder + data.photos[i].file;
    }
    function show() { load(index); load((index + 1) % data.photos.length); draw(); }
    window.addEventListener("resize", draw);
    show();
  }

  document.querySelectorAll(".photo-boxes").forEach(function (root) {
    var src = root.getAttribute("data-src");
    fetch(src)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) { setup(root, data, src.replace(/[^\/]*$/, "")); })
      .catch(function () {});  // keep the static picture
  });
})();
