// Draws the layout of an inverter, and finds the circuit in it, like layout.hpp does.
// Used by the post about parasitics. Markup: <div class="layout-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var LAYERS = { nwell: ["#f3f0e2", "n-well"], diff: ["#9fd6a9", "diffusion"], poly: ["#e58a8a", "poly"], metal1: ["#8db8ec", "metal"], contact: ["#333", "contact"] };
  function shapes(o) {  // um: layer, left, bottom, right, top
    var s = o.sd, l = 0.09, L = 0.15, G = L + s, R = G + l + s, W = R + 0.18, nb = 0.4, nt = nb + o.wn, pb = 1.5, pt = pb + o.wp, H = 2.6 + Math.max(0, o.wp - 0.6), yn = nb + o.wn / 2, yp = pb + o.wp / 2, cx = L + s / 2 - 0.01, dx = G + l + s / 2 + 0.01;
    var out = [["nwell", 0, 1.2, W, H], ["diff", L, nb, R, nt], ["diff", L, pb, R, pt], ["poly", G, 0.25, G + l, pt + 0.15], ["poly", G - 0.18, 0.96, G, 1.14],
      ["metal1", G - 0.24, 0.96, G, 1.14], ["metal1", 0, 0, W, 0.24], ["metal1", 0, H - 0.24, W, H], ["metal1", cx - 0.07, 0.24, cx + 0.07, yn + 0.09], ["metal1", cx - 0.07, yp - 0.09, cx + 0.07, H - 0.24], ["metal1", dx - 0.07, yn - 0.09, dx + 0.07, yp + 0.09],
      ["contact", G - 0.15, 0.99, G - 0.03, 1.11], ["contact", cx - 0.06, yn - 0.06, cx + 0.06, yn + 0.06], ["contact", cx - 0.06, yp - 0.06, cx + 0.06, yp + 0.06], ["contact", dx - 0.06, yn - 0.06, dx + 0.06, yn + 0.06]];
    if (o.error !== "contact") out.push(["contact", dx - 0.06, yp - 0.06, dx + 0.06, yp + 0.06]);
    if (o.error === "short") out.push(["metal1", dx - 0.07, yp + 0.09, dx + 0.07, H - 0.24]);
    return { list: out, W: W, H: H, labels: [["poly", G + l / 2, 0.3, "a"], ["metal1", dx, 1.2, "y"], ["metal1", 0.03, 0.1, "0"], ["metal1", 0.03, H - 0.1, "vdd"]] };
  }

  function extract(d) {
    var r3 = function (v) { return Math.round(v * 1000); }, xs = {}, ys = {};
    d.list.forEach(function (s) { xs[r3(s[1])] = xs[r3(s[3])] = 1; ys[r3(s[2])] = ys[r3(s[4])] = 1; });
    var X = Object.keys(xs).map(Number).sort(function (a, b) { return a - b; }), Y = Object.keys(ys).map(Number).sort(function (a, b) { return a - b; }), nx = X.length - 1, ny = Y.length - 1, on = {}, up = {}, t;
    Object.keys(LAYERS).forEach(function (l) { on[l] = new Uint8Array(nx * ny); });
    d.list.forEach(function (s) { for (var j = Y.indexOf(r3(s[2])); Y[j] < r3(s[4]); ++j) for (var i = X.indexOf(r3(s[1])); X[i] < r3(s[3]); ++i) on[s[0]][j * nx + i] = 1; });
    on.channel = new Uint8Array(nx * ny);
    for (t = 0; t < nx * ny; ++t) if (on.poly[t] && on.diff[t]) { on.channel[t] = 1; on.diff[t] = 0; }
    function root(k) { while (up[k] !== undefined) k = up[k]; return k; }
    function join(a, b) { a = root(a); b = root(b); if (a !== b) up[a] = b; }
    ["diff", "poly", "metal1", "channel"].forEach(function (l) { for (var t = 0; t < nx * ny; ++t) if (on[l][t]) { if (t % nx + 1 < nx && on[l][t + 1]) join(l + t, l + (t + 1)); if (t + nx < nx * ny && on[l][t + nx]) join(l + t, l + (t + nx)); } });
    var piece = {}; for (t = 0; t < nx * ny; ++t) if (on.diff[t]) piece[t] = root("diff" + t);
    for (t = 0; t < nx * ny; ++t) if (on.contact[t] && on.metal1[t]) { if (on.poly[t]) join("poly" + t, "metal1" + t); else if (on.diff[t]) join("diff" + t, "metal1" + t); }
    var names = {}, short = "", unnamed = 0;
    d.labels.forEach(function (l) {
      var i = 0, j = 0; while (X[i + 1] <= r3(l[1])) ++i; while (Y[j + 1] <= r3(l[2])) ++j;
      var g = root(l[0] + (j * nx + i)); if (names[g] && names[g] !== l[3]) short = names[g] + " and " + l[3]; else names[g] = l[3];
    });
    function name(k) { var g = root(k); if (!names[g]) names[g] = "n" + (++unnamed); return names[g]; }
    function w(t) { return (X[t % nx + 1] - X[t % nx]) / 1000; } function h(t) { var j = Math.floor(t / nx); return (Y[j + 1] - Y[j]) / 1000; }
    function edges(t, f) { var i = t % nx, j = Math.floor(t / nx); f(i ? t - 1 : -1, h(t)); f(i + 1 < nx ? t + 1 : -1, h(t)); f(j ? t - nx : -1, w(t)); f(j + 1 < ny ? t + nx : -1, w(t)); }
    var area = {}, edge = {}, devices = {};
    for (t = 0; t < nx * ny; ++t) if (on.diff[t]) { var p = piece[t]; area[p] = (area[p] || 0) + w(t) * h(t); edges(t, function (b, len) { if (b < 0 || !on.diff[b]) edge[p] = (edge[p] || 0) + len; }); }
    for (t = 0; t < nx * ny; ++t) if (on.channel[t]) {
      var g = root("channel" + t), v = devices[g] = devices[g] || { area: 0, touch: {}, p: on.nwell[t], gate: name("poly" + t) };
      v.area += w(t) * h(t); edges(t, function (b, len) { if (b >= 0 && on.diff[b]) { var q = piece[b]; v.touch[q] = (v.touch[q] || 0) + len; } });
    }
    var list = Object.keys(devices).map(function (k) {
      var v = devices[k], s = Object.keys(v.touch), W = (v.touch[s[0]] + v.touch[s[1]]) / 2;
      return { p: v.p, gate: v.gate, a: name(s[0]), b: name(s[1]), w: W, l: v.area / W, ad: area[s[0]], as: area[s[1]], pd: edge[s[0]], ps: edge[s[1]] };
    }), tiles = [];
    for (t = 0; t < nx * ny; ++t) ["diff", "poly", "metal1"].forEach(function (l) { if (on[l][t]) tiles.push([l, X[t % nx] / 1000, Y[Math.floor(t / nx)] / 1000, w(t), h(t), name(l + t)]); });
    return { devices: list, short: short, tiles: tiles };
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap", o = { wn: 0.3, wp: 0.6, sd: 0.24, error: "" }, view = "Layers";
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px"), views = {};
    ["Layers", "Transistors", "Nets"].forEach(function (v) { var b = views[v] = add(row, "button", CSS); b.type = "button"; b.textContent = v; b.addEventListener("click", function () { view = v; draw(); }); });
    var body = add(root, "div", "display:flex;flex-wrap:wrap;gap:14px"), left = add(body, "div", "flex:0 1 330px;min-width:260px"), right = add(body, "div", "flex:1 1 300px;min-width:0;font-size:14px");
    [["wn", "width of the n transistor", 0.2, 0.7], ["wp", "width of the p transistor", 0.3, 1.2], ["sd", "length of source and drain", 0.24, 0.5]].forEach(function (s) {
      var l = add(right, "label", "display:block;margin:0 0 6px;font-weight:normal"), t = add(l, "span"), i = add(l, "input", "display:block;width:100%;max-width:280px"); i.type = "range"; i.min = s[2]; i.max = s[3]; i.step = 0.02; i.value = o[s[0]];
      function show() { t.textContent = s[1] + ": " + Number(i.value).toFixed(2) + " µm"; } i.addEventListener("input", function () { o[s[0]] = Number(i.value); show(); draw(); }); show();
    });
    [["contact", "forget a contact"], ["short", "a piece of metal too much"]].forEach(function (e) {
      var l = add(right, "label", "display:flex;gap:6px;align-items:center;margin:0 0 4px;font-weight:normal"), b = add(l, "input"); b.type = "checkbox"; b.name = e[0]; l.appendChild(document.createTextNode(e[1]));
      b.addEventListener("change", function () { o.error = b.checked ? e[0] : ""; right.querySelectorAll("input[type=checkbox]").forEach(function (c) { if (c !== b) c.checked = false; }); draw(); });
    });
    var pre = add(right, "pre", "font-size:12px;line-height:1.5;margin:8px 0;padding:8px;background:#f6f8fa;border:1px solid #dde1e6;border-radius:4px;overflow-x:auto;white-space:pre"), verdict = add(right, "div", "font-weight:bold;min-height:3em"); verdict.setAttribute("aria-live", "polite");
    function draw() {
      var d = shapes(o), e = extract(d), Z = 150, M = 8, H = d.H, s = "", used = [];
      Object.keys(views).forEach(function (v) { views[v].style.background = v === view ? "#dbe7f7" : "#fff"; });
      function rect(x, y, w, h, fill, op, more) { return '<rect x="' + (M + x * Z).toFixed(1) + '" y="' + (M + (H - y - h) * Z).toFixed(1) + '" width="' + (w * Z).toFixed(1) + '" height="' + (h * Z).toFixed(1) + '" fill="' + fill + '" fill-opacity="' + op + '" ' + (more || "") + "/>"; }
      function text(x, y, t, a, c, b) { return '<text x="' + (M + x * Z).toFixed(1) + '" y="' + (M + (H - y) * Z).toFixed(1) + '" text-anchor="' + (a || "middle") + '" fill="' + (c || "#222") + '"' + (b ? ' font-weight="bold"' : "") + ">" + t + "</text>"; }
      var colors = { "0": "#9aa3ad", vdd: "#e2a13c", a: "#d9534f", y: "#3f7fd0", n1: "#8e5bc0", n2: "#8e5bc0" };
      if (view === "Nets") {
        s += rect(0, 0, d.W, H, "#fff", 1);
        e.tiles.forEach(function (t) { var c = colors[t[5]] || "#8e5bc0"; s += rect(t[1], t[2], t[3], t[4], c, t[0] === "metal1" ? 0.95 : 0.6); if (used.indexOf(t[5]) < 0) used.push(t[5]); });
      } else {
        Object.keys(LAYERS).forEach(function (l) { d.list.forEach(function (r) { if (r[0] === l) s += rect(r[1], r[2], r[3] - r[1], r[4] - r[2], LAYERS[l][0], view === "Layers" ? (l === "metal1" ? 0.72 : 1) : (l === "metal1" || l === "contact" ? 0.15 : l === "nwell" ? 1 : 0.6)); }); });
        if (view === "Transistors") { var G = 0.15 + o.sd; [[0.4, o.wn, "n"], [1.5, o.wp, "p"]].forEach(function (t) { s += rect(G, t[0], 0.09, t[1], "#111", 0.9) + text(G + 0.045 + 0.09, t[0] + t[1] + 0.05, t[2], "start", "#111", 1); }); }
      }
      s += text(0.06, 0.09, "ground (0)", "start") + text(0.06, H - 0.16, "supply (vdd)", "start") + text(0.15 + o.sd - 0.27, 1.02, "a", "end", "#222", 1) + text(0.15 + o.sd + 0.09 + o.sd / 2 + 0.1, 1.2, "y", "start", "#222", 1);
      var keys = view === "Nets" ? used.map(function (n) { return [colors[n] || "#8e5bc0", "net " + n]; }) : Object.keys(LAYERS).map(function (l) { return LAYERS[l]; }), kx = d.W + 0.1;
      if (view === "Transistors") keys = [["#111", "channel"]];
      keys.forEach(function (k, i) { s += rect(kx, H - 0.24 - i * 0.16, 0.09, 0.09, k[0], 1, 'stroke="#777" stroke-width="0.6"') + text(kx + 0.13, H - 0.225 - i * 0.16, k[1], "start"); });
      var VW = 2 * M + (1.42 + 0.72) * Z, VH = 2 * M + 3.2 * Z; VW = 2 * M + (d.W + 0.72) * Z; VH = 2 * M + H * Z;
      left.innerHTML = '<svg viewBox="0 0 ' + VW + " " + VH + '" style="width:100%;max-width:' + VW + 'px;display:block" font-family="Helvetica, Arial, sans-serif" font-size="12" shape-rendering="crispEdges" role="img" aria-label="Layout of an inverter from above">' + s + "</svg>";
      pre.textContent = e.devices.map(function (m, i) { var f = function (v) { return v.toFixed(3).replace(/0+$/, "").replace(/\.$/, ""); }; return "m" + (i + 1) + " " + m.a + " " + m.gate + " " + m.b + " " + (m.p ? "vdd p" : "0 n") + " w=" + f(m.w) + "u l=" + f(m.l) + "u\n+  ad=" + f(m.ad) + "p as=" + f(m.as) + "p pd=" + f(m.pd) + "u ps=" + f(m.ps) + "u"; }).join("\n");
      var good = !e.short && e.devices.every(function (m) { return m.gate === "a" && [m.a, m.b].sort().join() === (m.p ? "vdd,y" : "0,y"); });
      verdict.style.color = good ? "#207a3a" : "#c0261c";
      verdict.textContent = e.short ? "✗ Short circuit between " + e.short + "." : good ? "✓ The same circuit as an inverter." : "✗ Not an inverter: the p transistor isn't connected to y.";
    }
    draw();
  }
  function init() { document.querySelectorAll(".layout-demo").forEach(setup); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
