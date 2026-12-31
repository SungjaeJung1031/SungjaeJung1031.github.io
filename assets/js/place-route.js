// Places the 42 gates of a small adder, and connects them. The same steps as in place.hpp and route.hpp.
// Used by the post about place and route. Markup: <div class="place-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var GATES = "input a0;input a1;input a2;input a3;input b0;input b1;input b2;input b3;output y0;output y1;output y2;output y3;output y4;inv n13 a3;inv n14 b3;inv n15 a2;inv n16 b2;inv n17 a1;inv n18 b1;inv n19 a0;inv n20 b0;nand n21 a3 b3;nand n22 a2 b2;nand n23 n15 n16;nand n24 n22 n23;inv n25 n24;nand n26 a1 b1;nand n27 a0 b0;inv n28 n27;nand n29 n17 n18;nand n30 n26 n29;inv n31 n30;nand n32 n28 n31;nand n33 n26 n32;inv n34 n33;nand n35 n25 n33;nand n36 n22 n35;inv n37 n36;nand n38 n13 n14;nand n39 n21 n38;inv n40 n39;nand n41 n36 n40;nand y4 n21 n41;nand n42 n27 n30;nand n43 n32 n42;inv y1 n43;nand n44 n24 n34;nand n45 n35 n44;inv y2 n45;nand n46 n37 n39;nand n47 n41 n46;inv y3 n47;nand n48 n19 n20;nand n49 n27 n48;inv y0 n49;";
  var SIDE = 8, TRACKS = 6, SIZE = (SIDE + 2) * TRACKS, LAYER = SIZE * SIZE, UM = 0.28;
  var WHERE = [[4, 2], [1, 1], [2, 4]];
  var ids = {}, nets = [], pads = [], gates = [];
  GATES.split(";").filter(Boolean).forEach(function (line) {
    var w = line.trim().split(" ");
    var cell = { kind: w[0], nets: w.slice(1).map(function (n) { if (!(n in ids)) { ids[n] = nets.length; nets.push({ name: n, pins: [] }); } return ids[n]; }) };
    (w.length === 2 ? pads : gates).push(cell);
  });
  var cells = pads.concat(gates);
  cells.forEach(function (c, i) { c.nets.forEach(function (n, k) { nets[n].pins[k === 0 && c.kind !== "output" ? "unshift" : "push"]({ cell: i, number: k }); }); });
  ["input", "output"].forEach(function (kind) {
    var row = pads.filter(function (p) { return p.kind === kind; });
    row.forEach(function (p, i) { p.x = Math.round((i + 0.5) * (SIDE + 2) / row.length - 1.5); p.y = kind === "input" ? -1 : SIDE; });
  });

  function box(n) {
    var l = 99, r = -99, t = 99, b = -99;
    nets[n].pins.forEach(function (p) { var c = cells[p.cell]; l = Math.min(l, c.x); r = Math.max(r, c.x); t = Math.min(t, c.y); b = Math.max(b, c.y); });
    return r - l + b - t;
  }
  function total() { var s = 0; for (var n = 0; n < nets.length; ++n) s += box(n); return s; }
  function scatter() {
    var free = [], i;
    for (i = 0; i < SIDE * SIDE; ++i) free.push(i);
    gates.forEach(function (g) { var k = free.splice(Math.floor(Math.random() * free.length), 1)[0]; g.x = k % SIDE; g.y = Math.floor(k / SIDE); });
  }
  function pullOnce() {  // returns how far the fastest gate moved
    var middle = nets.map(function (n) { var x = 0, y = 0; n.pins.forEach(function (p) { x += cells[p.cell].x; y += cells[p.cell].y; }); return [x / n.pins.length, y / n.pins.length]; }), most = 0;
    gates.forEach(function (g) {
      var x = 0, y = 0;
      g.nets.forEach(function (n) { x += middle[n][0]; y += middle[n][1]; });
      x /= g.nets.length; y /= g.nets.length; most = Math.max(most, Math.abs(x - g.x), Math.abs(y - g.y)); g.x = x; g.y = y;
    });
    return most;
  }
  function spread(list, x, y, w, h, out) {
    if (!list.length) return;
    if (w === 1 && h === 1) { out.push([list[0], x, y]); return; }
    var wide = w >= h, half = Math.floor((wide ? w : h) / 2), room = half * (wide ? h : w), other = w * h - room;
    list = list.slice().sort(function (a, b) { return wide ? a.x - b.x : a.y - b.y; });
    var n = Math.min(Math.round(half / (wide ? w : h) * list.length), room);
    if (list.length - n > other) n = list.length - other;
    spread(list.slice(0, n), x, y, wide ? half : w, wide ? h : half, out);
    spread(list.slice(n), wide ? x + half : x, wide ? y : y + half, wide ? w - half : w, wide ? h : h - half, out);
  }
  function trySwap(temperature, reach) {
    var a = gates[Math.floor(Math.random() * gates.length)], x0 = a.x, y0 = a.y;
    function near(v) { var l = Math.max(0, v - reach), r = Math.min(SIDE - 1, v + reach); return l + Math.floor(Math.random() * (r - l + 1)); }
    var x = near(x0), y = near(y0), b = gates.filter(function (g) { return g.x === x && g.y === y; })[0];
    if (a === b) return false;
    var touched = a.nets.concat(b ? b.nets : []).filter(function (n, i, all) { return all.indexOf(n) === i; }), change = 0;
    touched.forEach(function (n) { change -= box(n); });
    a.x = x; a.y = y; if (b) { b.x = x0; b.y = y0; }
    touched.forEach(function (n) { change += box(n); });
    if (change <= 0 || Math.random() < Math.exp(-change / temperature)) return true;
    a.x = x0; a.y = y0; if (b) { b.x = x; b.y = y; }
    return false;
  }

  function Router() {
    var used = new Int16Array(2 * LAYER), past = new Float64Array(2 * LAYER), pinOf = new Int16Array(2 * LAYER).fill(-1), now = 0.5;
    var pins = nets.map(function (n, k) {
      return n.pins.map(function (p) {
        var c = cells[p.cell], w = p.cell < pads.length ? [2, 2] : WHERE[p.number], s = ((c.y + 1) * TRACKS + w[1]) * SIZE + (c.x + 1) * TRACKS + w[0];
        pinOf[s] = k; return s;
      });
    });
    var ways = nets.map(function () { return { squares: [], pieces: [] }; });
    function around(s) {
      var x = s % SIZE, y = Math.floor(s / SIZE) % SIZE, out = [[s < LAYER ? s + LAYER : s - LAYER, 3]];
      if (s < LAYER) { if (x) out.push([s - 1, 1]); if (x < SIZE - 1) out.push([s + 1, 1]); } else { if (y) out.push([s - SIZE, 1]); if (y < SIZE - 1) out.push([s + SIZE, 1]); }
      return out;
    }
    function search(net, starts, goal) {  // Dijkstra with a heap
      var best = new Float64Array(2 * LAYER).fill(Infinity), from = new Int32Array(2 * LAYER), heap = [];
      function push(c, s) { var i = heap.length, p; heap.push([c, s]); while (i && heap[p = (i - 1) >> 1][0] > c) { heap[i] = heap[p]; i = p; } heap[i] = [c, s]; }
      function pop() {
        var top = heap[0], last = heap.pop(), i = 0, k;
        if (heap.length) { while ((k = 2 * i + 1) < heap.length) { if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) ++k; if (heap[k][0] >= last[0]) break; heap[i] = heap[k]; i = k; } heap[i] = last; }
        return top;
      }
      starts.forEach(function (s) { best[s] = 0; from[s] = s; push(0, s); });
      while (heap.length) {
        var e = pop(), s = e[1];
        if (e[0] > best[s]) continue;
        if (s === goal) return from;
        around(s).forEach(function (t) {
          if (pinOf[t[0]] >= 0 && pinOf[t[0]] !== net) return;
          var c = e[0] + t[1] * (1 + past[t[0]]) * (1 + now * used[t[0]]);
          if (c < best[t[0]]) { best[t[0]] = c; from[t[0]] = s; push(c, t[0]); }
        });
      }
      return null;
    }
    this.ways = ways; this.used = used; this.rounds = 0;
    this.round = function () {
      var first = !this.rounds++, conflicts = 0;
      ways.forEach(function (w, k) {
        if (!first && !w.squares.some(function (s) { return used[s] > 1; })) return;
        w.squares.forEach(function (s) { --used[s]; });
        w.squares = [pins[k][0]]; w.pieces = [];
        pins[k].slice(1).forEach(function (goal) {
          var from = search(k, w.squares, goal), s = goal;
          while (from && from[s] !== s) { w.squares.push(s); w.pieces.push([from[s], s]); s = from[s]; }
        });
        w.squares.forEach(function (s) { ++used[s]; });
      });
      for (var i = 0; i < used.length; ++i) if (used[i] > 1) { ++conflicts; ++past[i]; }
      now *= 1.5;
      return conflicts;
    };
    this.length = function () { var n = 0; ways.forEach(function (w) { w.pieces.forEach(function (p) { if ((p[0] < LAYER) === (p[1] < LAYER)) ++n; }); }); return n; };
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap", timer = 0, router = null, scattered = true;
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px");
    function button(t, f) { var b = add(row, "button", CSS); b.type = "button"; b.textContent = t; b.addEventListener("click", function () { cancelAnimationFrame(timer); clearTimeout(timer); f(); }); return b; }
    var canvas = add(root, "canvas", "display:block;width:100%;max-width:520px;border:1px solid #cfd5dd;border-radius:4px;background:#fff");
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "The gates of the adder on the chip, and the wires between them");
    var numbers = add(root, "div", "font-size:14px;font-weight:bold;margin:8px 0 0"), say = add(root, "div", "font-size:14px;min-height:5em"); say.setAttribute("aria-live", "polite");
    function frame(f) { timer = requestAnimationFrame(f); }
    function legal() { return gates.every(function (g) { return g.x === Math.floor(g.x) && g.y === Math.floor(g.y); }) && new Set(gates.map(function (g) { return g.y * SIDE + g.x; })).size === gates.length; }

    function random() { router = null; scatter(); scattered = true; say.textContent = "Every gate is somewhere. The wires go across the whole chip."; draw(); }
    function springs() {
      router = null; say.textContent = "Every wire pulls its gates together. Only the pads at the border are fixed.";
      (function go() { var moved = 0; for (var i = 0; i < 2; ++i) moved = pullOnce(); draw(); if (moved > 0.002) frame(go); else say.textContent = "Nothing moves any more: all forces are balanced. But many gates now share the same place."; })();
    }
    function apart(then) {
      var out = [], k = 0; router = null; scattered = false;
      spread(gates, 0, 0, SIDE, SIDE, out);
      out.forEach(function (o) { o.push(o[0].x, o[0].y); });
      say.textContent = "Cut the chip into halves again and again, and share out the gates in their order.";
      (function go() {
        ++k; out.forEach(function (o) { var t = k >= 25 ? 1 : k / 25; o[0].x = t === 1 ? o[1] : o[3] + (o[1] - o[3]) * t; o[0].y = t === 1 ? o[2] : o[4] + (o[2] - o[4]) * t; });
        draw(); if (k < 25) frame(go); else if (then) then(); else say.textContent = "Every gate has its own place now. The wires got longer by that.";
      })();
    }
    function swap() {
      if (!legal()) return apart(swap);
      router = null; var temperature = scattered ? 4 : 1, reach = SIDE, before = total(); scattered = false;
      (function go() {
        var accepted = 0, i; for (i = 0; i < 1000; ++i) if (trySwap(temperature, Math.round(reach))) ++accepted;
        reach = Math.min(SIDE, Math.max(1, reach * (0.56 + accepted / 1000))); temperature *= 0.95; draw();
        say.textContent = "Temperature " + temperature.toFixed(2) + ": " + Math.round(accepted / 10) + "% of the tries are accepted.";
        if (temperature > 0.03) frame(go);
        else { var now = total(); say.textContent = now < before - 0.5 ? "Done: " + Math.round(100 * (1 - now / before)) + "% less wire than before the swaps. Now route it." : "Hardly anything is left to gain. Now route it."; }
      })();
    }
    function route() {
      if (!legal()) return apart(route);
      router = new Router();
      (function go() {
        var c = router.round(); draw();
        if (c && router.rounds < 40) { say.textContent = "Round " + router.rounds + ": " + c + (c === 1 ? " square has" : " squares have") + " two wires (red). They get more expensive, and their wires look for another way."; timer = setTimeout(go, 900); }
        else say.textContent = c ? "No solution after 40 rounds." : "Round " + router.rounds + ": no two wires touch any more. Orange runs left and right, blue up and down, in the layer above.";
      })();
    }
    button("Random", random); button("1 Springs", springs); button("2 Spread out", function () { apart(); }); button("3 Swap", swap); button("4 Route", route);

    function draw() {
      var W = canvas.clientWidth || 520, R = window.devicePixelRatio || 1, q = W / SIZE, g = canvas.getContext("2d");
      if (canvas.width !== Math.round(W * R)) { canvas.width = canvas.height = Math.round(W * R); canvas.style.height = W + "px"; }
      g.setTransform(R, 0, 0, R, 0, 0); g.clearRect(0, 0, W, W); g.lineCap = "round";
      function at(p) { var c = cells[p.cell], w = p.cell < pads.length ? [2, 2] : WHERE[p.number]; return [((c.x + 1) * TRACKS + w[0] + 0.5) * q, ((c.y + 1) * TRACKS + w[1] + 0.5) * q]; }
      g.font = "11px Helvetica, Arial, sans-serif"; g.textAlign = "center";
      cells.forEach(function (c, i) {
        var x = ((c.x + 1) * TRACKS + 0.4) * q, y = ((c.y + 1) * TRACKS + 0.4) * q, s = (TRACKS - 0.8) * q;
        if (i < pads.length) { g.fillStyle = "#e9ecef"; g.fillRect(x, y, s, s); g.fillStyle = "#222"; g.fillText(nets[c.nets[0]].name, x + s / 2, c.kind === "input" ? y + 10 : y + s - 2); return; }
        g.fillStyle = c.kind === "inv" ? "rgba(207,236,214,0.75)" : "rgba(222,226,240,0.75)"; g.strokeStyle = c.kind === "inv" ? "#7fb891" : "#98a3c4"; g.lineWidth = 1; g.fillRect(x, y, s, s); g.strokeRect(x, y, s, s);
      });
      if (router) {
        [1, 0].forEach(function (layer) {
          g.strokeStyle = layer ? "#257de0" : "#f47230"; g.lineWidth = Math.max(1.5, q * 0.35); g.beginPath();
          router.ways.forEach(function (w) { w.pieces.forEach(function (p) {
            if ((p[0] >= LAYER ? 1 : 0) !== layer || (p[1] >= LAYER ? 1 : 0) !== layer) return;
            p.forEach(function (s, k) { g[k ? "lineTo" : "moveTo"]((s % SIZE + 0.5) * q, (Math.floor(s / SIZE) % SIZE + 0.5) * q); });
          }); });
          g.stroke();
        });
        g.fillStyle = "#444"; router.ways.forEach(function (w) { w.pieces.forEach(function (p) { if ((p[0] < LAYER) !== (p[1] < LAYER)) { var s = p[0]; g.fillRect((s % SIZE + 0.25) * q, (Math.floor(s / SIZE) % SIZE + 0.25) * q, q * 0.5, q * 0.5); } }); });
        g.fillStyle = "#d6001c"; router.used.forEach(function (n, s) { if (n > 1) { g.beginPath(); g.arc((s % SIZE + 0.5) * q, (Math.floor(s / SIZE) % SIZE + 0.5) * q, Math.max(3, q * 0.7), 0, 7); g.fill(); } });
        numbers.textContent = "Wires: " + Math.round(router.length() * UM) + " µm";
      } else {
        g.strokeStyle = "rgba(60,70,90,0.45)"; g.lineWidth = 1; g.beginPath();
        nets.forEach(function (n) { var a = at(n.pins[0]); n.pins.slice(1).forEach(function (p) { var b = at(p); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }); }); g.stroke();
        numbers.textContent = "Wires: about " + Math.round(total() * TRACKS * UM) + " µm";
      }
    }
    window.addEventListener("resize", draw);
    random();
  }
  function init() { document.querySelectorAll(".place-demo").forEach(setup); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
