// A cut through a wire and its neighbours: solves for the electric field, and shows the capacitances, like field.hpp.
// Used by the post about parasitics. Markup: <div class="field-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var S = 0.02, NX = 121, EPS = 3.9 * 8.8541878e-3, RHO = 0.025;
  function solve(o) {
    var nh = Math.round(0.24 / S), nt = Math.round(o.t / S), nw = Math.round(o.w / S), ns = Math.round(o.s / S), NY = 2 * nh + nt + 1, own = new Int8Array(NX * NY).fill(-1), v = new Float64Array(NX * NY), i, j, k;
    var x0 = Math.round((NX - 1 - nw) / 2);
    for (i = 0; i < NX; ++i) own[i] = own[(NY - 1) * NX + i] = 0;
    [[x0, 1], [x0 + nw + ns, 2], [x0 - nw - ns, 2]].slice(0, 1 + o.n).forEach(function (c) { for (j = nh; j <= nh + nt; ++j) for (i = Math.max(0, c[0]); i <= Math.min(NX - 1, c[0] + nw); ++i) { own[j * NX + i] = c[1]; if (c[1] === 1) v[j * NX + i] = 1; } });
    for (var round = 0; round < 2000; ++round) {
      var most = 0;
      for (j = 1; j < NY - 1; ++j) for (i = 0; i < NX; ++i) {
        k = j * NX + i; if (own[k] >= 0) continue;
        var d = 1.88 * ((v[i ? k - 1 : k + 1] + v[i < NX - 1 ? k + 1 : k - 1] + v[k - NX] + v[k + NX]) / 4 - v[k]); v[k] += d; if (d > most || -d > most) most = Math.abs(d);
      }
      if (most < 1e-6) break;
    }
    var q = [0, 0, 0];
    function flow(a, b) { var d = (v[a] - v[b]) * EPS; if (own[a] >= 0) q[own[a]] += d; if (own[b] >= 0) q[own[b]] -= d; }
    for (j = 0; j < NY; ++j) for (i = 0; i < NX; ++i) { k = j * NX + i; if (i + 1 < NX) flow(k, k + 1); if (j + 1 < NY) flow(k, k + NX); }
    return { v: v, own: own, NY: NY, ground: -q[0], side: -q[2] };
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var o = { w: 0.14, s: 0.14, t: 0.26, n: 2 };
    var canvas = add(root, "canvas", "display:block;width:100%;border:1px solid #cfd5dd;border-radius:4px"); canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "The voltage around a wire, seen in a cut");
    var say = add(root, "div", "font-size:14px;margin:8px 0;min-height:3em"); say.setAttribute("aria-live", "polite");
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:6px 22px;font-size:14px");
    [["w", "width", 0.08, 0.4], ["s", "distance to the neighbors", 0.08, 0.6], ["t", "thickness", 0.1, 0.5]].forEach(function (c) {
      var l = add(row, "label", "margin:0;font-weight:normal"), t = add(l, "span"), i = add(l, "input", "display:block;width:210px"); i.type = "range"; i.min = c[2]; i.max = c[3]; i.step = S; i.value = o[c[0]];
      function show() { t.textContent = c[1] + ": " + Number(i.value).toFixed(2) + " µm"; } i.addEventListener("input", function () { o[c[0]] = Number(i.value); show(); draw(); }); show();
    });
    var l = add(row, "label", "margin:0;display:flex;gap:6px;align-items:center;font-weight:normal"), b = add(l, "input"); b.type = "checkbox"; b.checked = true; l.appendChild(document.createTextNode("neighbors")); b.addEventListener("change", function () { o.n = b.checked ? 2 : 0; draw(); });
    window.addEventListener("resize", draw);
    function draw() {
      var f = solve(o), W = canvas.clientWidth || 700, q = W / (NX - 1), H = (f.NY - 1) * q, R = window.devicePixelRatio || 1, g, i, j, small = document.createElement("canvas"), all = f.ground + f.side;
      canvas.width = Math.round(W * R); canvas.height = Math.round(H * R); canvas.style.height = H + "px"; g = canvas.getContext("2d"); g.setTransform(R, 0, 0, R, 0, 0);
      var P = Math.max(1, Math.round(q * R)), cw = (NX - 1) * P, ch = (f.NY - 1) * P; small.width = cw; small.height = ch; var sg = small.getContext("2d"), im = sg.createImageData(cw, ch), y, x;
      for (y = 0; y < ch; ++y) for (x = 0; x < cw; ++x) {
        i = Math.floor(x / P); j = Math.floor(y / P); var u = x / P - i, w = y / P - j, k = (f.NY - 2 - j) * NX + i, val = (f.v[k + NX] * (1 - u) + f.v[k + NX + 1] * u) * (1 - w) + (f.v[k] * (1 - u) + f.v[k + 1] * u) * w;
        var z = Math.min(1, Math.floor(val * 12) / 11), n = 4 * (y * cw + x); im.data[n] = 255 - 11 * z; im.data[n + 1] = 255 - 141 * z; im.data[n + 2] = 255 - 207 * z; im.data[n + 3] = 255;
      }
      sg.putImageData(im, 0, 0); g.drawImage(small, 0, 0, W, H);
      var nh = 0.24 / S, nt = Math.round(o.t / S), nw = Math.round(o.w / S), ns = Math.round(o.s / S), x0 = Math.round((NX - 1 - nw) / 2); g.font = "bold 12px Helvetica, Arial, sans-serif"; g.textAlign = "center";
      [[x0, "#b3420d", "1 V"], [x0 + nw + ns, "#5b6673", "0 V"], [x0 - nw - ns, "#5b6673", "0 V"]].slice(0, 1 + o.n).forEach(function (c) { g.fillStyle = c[1]; g.fillRect(c[0] * q, nh * q, nw * q, nt * q); if (nw * q > 26) { g.fillStyle = "#fff"; g.fillText(c[2], (c[0] + nw / 2) * q, (nh + nt / 2) * q + 4); } });
      g.fillStyle = "#5b6673"; g.fillRect(0, 0, W, 4); g.fillRect(0, H - 4, W, 4); g.font = "12px Helvetica, Arial, sans-serif"; g.textAlign = "left"; g.fillStyle = "#222"; g.fillText("layer above, 0 V", 6, 18); g.fillText("layer below, 0 V", 6, H - 10);
      say.textContent = "";
      var one = add(say, "b"); one.textContent = "Capacitance: " + all.toFixed(3) + " fF per µm"; say.appendChild(document.createTextNode(", " + Math.round(100 * f.side / all) + "% of it to the neighbors. ")); var two = add(say, "b"); two.textContent = "Resistance: " + (RHO / (o.w * o.t)).toFixed(2) + " Ω per µm"; say.appendChild(document.createTextNode("."));
    }
    draw();
  }
  function init() { document.querySelectorAll(".field-demo").forEach(setup); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
