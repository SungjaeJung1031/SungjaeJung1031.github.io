// Reads a SPICE netlist while you type, and draws the circuit. Used by the posts about netlists and stamping.
// Markup: <div class="netlist-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var EXAMPLES = {
    "Divider": "a voltage divider\nV1 in 0 5\nR1 in out 1k\nR2 out 0 4k\n.end",
    "Low-pass filter": "a low-pass filter\nV1 in 0 SIN(2 1 1k)\nR1 in out 4.7k\nC1 out 0 10nF\n.tran 1u 5m\n.end",
    "Rectifier": "from alternating to direct voltage\nV1 ac 0 SIN(0 10 50)\nD1 ac out dio\nC1 out 0 100u\nR1 out 0 1k\n.model dio d (is=1e-14)\n.tran 100u 60m\n.end",
    "Subcircuit": "two equal pieces\n.subckt piece a b\nR1 a m 1k\nC1 m 0 1n\nR2 m b 1k\n.ends\nV1 in 0 PULSE(1 0 2u 10n 10n 9u 20u)\nX1 in n1 piece\nX2 n1 out piece\nRload out 0 100k\n.tran 50n 20u\n.end",
    "Bridge": "a bridge of resistors\nV1 top 0 5\nR1 top left 1k\nR2 top right 2k\nR3 left 0 3k\nR4 right 0 6k\nR5 left right 10k\n.end",
    "MOSFET": "an amplifier with one transistor\nVin in 0 SIN(2 0.1 1k)\nVdd vdd 0 5\nRd vdd out 5k\nM1 out in 0 0 nch W=10u L=1u\n.model nch nmos (vto=1 kp=100u\n+ lambda=0.02)\n.tran 5u 2m\n.end",
    "Three mistakes": "find out what is wrong\nV1 in 0 5\nR1 in out 1k5\nR1 out 0 2k\nC1 out nowhere 1M\n.end"
  };
  function Mistake(line, what, why) { this.line = line; this.what = what; this.why = why || ""; }

  function number(line, word) {
    var m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z]*)$/.exec(word);
    if (!m) {
      var odd = /^(\d+)([a-z]+)(\d+)$/.exec(word);
      throw new Mistake(line, "not a number: '" + word + "'", odd ? "The unit has to come last. Write " + odd[1] + "." + odd[3] + odd[2] + "." : "A value begins with a number, such as 4.7k.");
    }
    var s = m[2], scale = s.indexOf("meg") === 0 ? 1e6 : s.indexOf("mil") === 0 ? 25.4e-6 : { t: 1e12, g: 1e9, k: 1e3, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 }[s[0]] || 1;
    return Number(m[1]) * scale;
  }
  // Collects all mistakes. Only if the structure itself is broken, there's nothing more to read.
  function read(text) {
    try { return collect(text); } catch (m) { if (!(m instanceof Mistake)) throw m; return { nodes: ["0"], models: {}, elements: [], issues: [m] }; }
  }
  function collect(text) {
    var raw = text.split("\n"), lines = [], subs = {}, models = {}, c = { title: raw[0], nodes: ["0"], elements: [], issues: [] }, names = {}, top = [], inside = null, opened = 0;
    for (var i = 1; i < raw.length; ++i) {
      var t = raw[i].replace(/[;$\r].*$/, "").trim().toLowerCase();
      if (!t || t[0] === "*") continue;
      if (t === ".end") break;
      if (t[0] === "+") { if (!lines.length) throw new Mistake(i + 1, "nothing to continue"); lines[lines.length - 1].text += " " + t.slice(1); continue; }
      lines.push({ n: i + 1, text: t });
    }
    lines.forEach(function (l) {
      l.w = l.text.replace(/=/g, " = ").split(/[\s(),]+/).filter(Boolean);
      var w = l.w;
      if (w[0] === ".subckt") { if (inside) throw new Mistake(l.n, ".subckt inside another one"); if (w.length < 3) throw new Mistake(l.n, ".subckt needs a name and at least one port"); inside = subs[w[1]] = { ports: w.slice(2), lines: [] }; opened = l.n; }
      else if (w[0] === ".ends") { if (!inside) throw new Mistake(l.n, ".ends without .subckt"); inside = null; }
      else if (w[0] === ".model") { if (w.length < 3) throw new Mistake(l.n, ".model needs a name and a type"); models[w[1]] = { type: w[2], p: parameters(l.n, w, 3) }; }
      else (inside ? inside.lines : top).push(l);
    });
    function parameters(line, w, i) {
      for (var p = {}; i < w.length; i += 3) { if (w[i + 1] !== "=" || !w[i + 2]) throw new Mistake(line, "expected name=value at '" + w[i] + "'"); p[w[i]] = number(line, w[i + 2]); }
      return p;
    }
    if (inside) throw new Mistake(opened, ".subckt without .ends");
    function node(name) { if (name === "gnd") name = "0"; var k = c.nodes.indexOf(name); return k < 0 ? c.nodes.push(name) - 1 : k; }
    function report(line, what, why, note, later) { if (!c.issues.some(function (m) { return m.line === line && m.what === what; })) c.issues.push({ line: line, what: what, why: why, note: note, later: later }); }
    (function place(list, prefix, ports, depth) {
      if (depth > 30) throw new Mistake(list[0].n, "a subcircuit contains itself");
      list.forEach(function (l) {
        var w = l.w, kind = w[0][0], name = prefix + w[0], e = null;
        try { one(); } catch (m) {
          if (!(m instanceof Mistake)) throw m;
          report(m.line, m.what, m.why);
          if (e) { e.bad = true; c.elements.push(e); }  // it still counts as a connection
        }
        function one() {
        function at(k) { return node(w[k] === "0" || w[k] === "gnd" ? "0" : ports[w[k]] !== undefined ? ports[w[k]] : prefix + w[k]); }
        if (kind === ".") { if (w[0] === ".tran" && w.length > 2) c.tran = [number(l.n, w[1]), number(l.n, w[2])]; return; }
        if (kind === "x") {
          var s = subs[w[w.length - 1]], inner = {};
          if (!s) throw new Mistake(l.n, "no subcircuit named '" + w[w.length - 1] + "'", "The last word of an X line is the name of a .subckt.");
          if (w.length - 2 !== s.ports.length) throw new Mistake(l.n, "'" + w[w.length - 1] + "' has " + s.ports.length + " ports, not " + (w.length - 2), "Name one node for each port.");
          s.ports.forEach(function (p, k) { inner[p] = c.nodes[at(k + 1)]; });
          return place(s.lines, name + ".", inner, depth + 1);
        }
        if (kind === "q") throw new Mistake(l.n, "this small demo has no bipolar transistors");
        if ("rclvidm".indexOf(kind) < 0) throw new Mistake(l.n, "unknown element '" + w[0] + "'", "The first letter says what a part is: R, C, L, V, I, D, M or X.");
        if (w.length < (kind === "m" ? 6 : 4)) throw new Mistake(l.n, "'" + w[0] + "' is incomplete, expected: name " + (kind === "m" ? "drain gate source body model" : "node node " + (kind === "d" ? "model" : "value")), "Something is missing in this line.");
        e = { kind: kind, name: name, a: at(1), b: at(kind === "m" ? 3 : 2), line: l.n, label: "" };
        if (names[name]) {
          var free = 2; while (names[prefix + kind + free] || lines.some(function (o) { return o.w[0] === kind + free; })) ++free;
          e.bad = true; report(l.n, "'" + w[0] + "' is already in line " + names[name], "Each part needs a name of its own. Call this one " + kind.toUpperCase() + free + ".");
        }
        names[name] = names[name] || l.n;
        if (kind === "m") {
          e.gate = at(2); e.body = at(4); e.model = models[w[5]];
          if (!e.model) throw new Mistake(l.n, "no model named '" + w[5] + "'", "A transistor needs a line such as: .model " + w[5] + " nmos (vto=1 kp=100u)");
          if (e.model.type !== "nmos" && e.model.type !== "pmos") throw new Mistake(l.n, "'" + w[5] + "' isn't a model of a MOSFET", "Its type has to be nmos or pmos.");
          var size = parameters(l.n, w, 6); e.ratio = (size.w || 1e-4) / (size.l || 1e-4); e.label = "W/L = " + Number(e.ratio.toPrecision(3)); e.shown = w[5] + ", " + e.label;
        } else if (kind === "d") { if (!models[w[3]]) throw new Mistake(l.n, "no model named '" + w[3] + "'", "A diode needs a line such as: .model " + w[3] + " d"); e.label = w[3]; e.model = models[w[3]]; }
        else if ("rcl".indexOf(kind) >= 0) { e.value = number(l.n, w[3]); if (!(e.value > 0)) throw new Mistake(l.n, "'" + w[0] + "' needs a value above 0", ""); if (/^[\d.]+M(?!eg|il)/i.test(w[3]) && new RegExp("\\s" + w[3].replace(/m.*/, "M")).test(raw[l.n - 1])) report(l.n, "'" + w[3].replace("m", "M") + "' is read as " + Number(e.value.toPrecision(6)), "M is milli, in upper case too. A million is MEG.", true); e.label = nice(e.value) + { r: "\u03a9", c: "F", l: "H" }[kind]; }
        else { var k = 3, shape = "dc"; if (["dc", "sin", "pulse", "pwl"].indexOf(w[3]) >= 0) shape = w[k++]; var v = w.slice(k).map(function (x) { return number(l.n, x); }); if (!v.length) throw new Mistake(l.n, "wrong number of values for " + shape); var U = kind === "v" ? "V" : "A"; e.shape = shape; e.numbers = v; e.first = shape === "pwl" ? v[1] || 0 : v[0];
          e.label = shape === "dc" ? nice(v[0]) + U : shape === "sin" ? (v[0] ? v[0] + " \u00b1 " + (v[1] || 0) + " " : "\u00b1 " + nice(v[1] || 0)) + U : shape === "pulse" ? nice(v[0]) + U + " \u2192 " + nice(v[1] || 0) + U : shape; e.shown = shape === "dc" ? String(v[0]) : shape + " " + v.join(", "); }
        c.elements.push(e);
        }
      });
    })(top, "", {}, 0);
    // Allowed, but impossible to simulate
    var ends = c.nodes.map(function () { return 0; }), group = c.nodes.map(function (n, i) { return i; });
    function root(i) { while (group[i] !== i) i = group[i]; return i; }
    c.elements.forEach(function (e) { ++ends[e.a]; ++ends[e.b]; if (e.kind === "m") { ++ends[e.gate]; ++ends[e.body]; } if (e.kind !== "c" && e.kind !== "i") group[root(e.a)] = root(e.b); });
    function lineOf(n) { return c.elements.filter(function (e) { return e.a === n || e.b === n || e.gate === n || e.body === n; })[0]; }
    if (c.elements.length && !ends[0]) report(c.elements[0].line, "nothing is connected to ground (node 0)", "All voltages are measured from node 0, so it has to exist.");
    else for (i = 1; i < c.nodes.length; ++i) {
      var e = lineOf(i);
      if (!e) continue;
      if (ends[i] === 1) { e.bad = true; report(e.line, "node '" + c.nodes[i] + "' has only one connection", "No current can flow through a part that hangs on one side only. Connect it to another node, such as 0.", false, true); }
      else if (root(i) !== root(0)) { e.bad = true; report(e.line, "node '" + c.nodes[i] + "' has no path to ground for direct current", "Its voltage could be anything. A large resistor to node 0 would settle it.", false, true); }
    }
    c.issues.sort(function (p, q) { return p.line - q.line || (p.note ? 1 : 0) - (q.note ? 1 : 0); });
    return c;
  }
  function nice(v, digits) {
    if (!v) return "0 ";
    var p = [["G", 1e9], ["M", 1e6], ["k", 1e3], ["", 1], ["m", 1e-3], ["\u00b5", 1e-6], ["n", 1e-9], ["p", 1e-12], ["f", 1e-15]];
    for (var i = 0; i < p.length; ++i) if (Math.abs(v) >= p[i][1] * 0.9999999) return Number((v / p[i][1]).toPrecision(digits || 4)) + " " + p[i][0];
    return v.toExponential(2) + " ";
  }
  function safe(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }

  // Nodes side by side as they follow from the source, ground below. Parts to ground hang down, the others lie between.
  function drawing(c, wide) {
    var order = [], seen = { 0: 1 }, first = c.elements.filter(function (e) { return e.kind === "v" || e.kind === "i"; })[0], i;
    function visit(start) {
      var queue = [start]; seen[start] = 1;
      while (queue.length) { var n = queue.shift(); order.push(n); c.elements.forEach(function (e) { 
        if (e.a !== n && e.b !== n && e.gate !== n) return;
        [e.a, e.b, e.gate].forEach(function (o) { if (o && !seen[o]) { seen[o] = 1; queue.push(o); } });
      }); }
    }
    if (first) visit(first.a || first.b || 1);
    for (i = 1; i < c.nodes.length; ++i) if (!seen[i]) visit(i);
    var column = {}, down = {}, between = [], levels = [], G = 74, x = 51, rail = {}, out = "";
    order.forEach(function (n, k) { column[n] = k; down[n] = []; });
    c.elements.forEach(function (e) { if (e.a === e.b) return; if (!e.a || !e.b) down[e.a || e.b].push(e); else between.push(e); });
    order.forEach(function (n) { var slots = Math.max(1, down[n].length); rail[n] = [x, x + (slots - 1) * G]; x = rail[n][1] + 104; });
    if (order.length && !down[order[order.length - 1]].length) x += 7 * c.nodes[order[order.length - 1]].length - 20;
    between.sort(function (p, q) { return Math.abs(column[p.a] - column[p.b]) - Math.abs(column[q.a] - column[q.b]); });
    between.forEach(function (e) {
      var l = column[e.a] < column[e.b] ? e.a : e.b, r = l === e.a ? e.b : e.a, k = 0, from = column[l], to = column[r];
      while (true) { var free = (levels[k] = levels[k] || []).every(function (s) { return to <= s[0] || from >= s[1]; }); if (free && (k > 0 || to === from + 1)) break; ++k; }
      levels[k].push([from, to]); e.level = k; e.x0 = rail[l][1]; e.x1 = rail[r][0]; e.turned = l !== e.a;
      if (k) { e.x0 = (rail[l][0] + rail[l][1]) / 2; e.x1 = (rail[r][0] + rail[r][1]) / 2; }
    });
    var up = Math.max(0, levels.length - 1), TOP = 44 + up * 58, LOW = TOP + 128, W = Math.max(x - 20, wide), H = LOW + 34, shift = Math.max(0, (W - (x - 20)) / 2);
    var ink = "#222";
    function wire(d) { out += '<path d="' + d + '" fill="none" stroke="' + ink + '" stroke-width="1.6"/>'; }
    function text(x, y, s, a, b, c) { out += '<text x="' + x + '" y="' + y + '" text-anchor="' + (a || "middle") + '" font-size="12"' + (b ? ' font-weight="bold"' : "") + ' fill="' + (c || "#222") + '">' + safe(s) + "</text>"; }
    function part(e, x0, y0, x1, y1) {  // from (x0, y0) to (x1, y1), 40 long in the middle
      ink = e.bad ? "#c92a2a" : e.ink || "#222";
      var L = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI, h = L / 2, d;
      out += '<g data-line="' + e.line + '" transform="translate(' + x0 + "," + y0 + ") rotate(" + a + ')">';
      if (e.kind === "r") wire("M0,0 H" + (h - 20) + " l3.3,-7 l6.7,14 l6.7,-14 l6.6,14 l6.7,-14 l6.7,14 l3.3,-7 H" + L);
      else if (e.kind === "c") { wire("M0,0 H" + (h - 4) + " M" + (h - 4) + ",-12 V12 M" + (h + 4) + ",-12 V12 M" + (h + 4) + ",0 H" + L); }
      else if (e.kind === "l") { d = "M0,0 H" + (h - 20); for (var i = 0; i < 4; ++i) d += " a5,6 0 0 1 10,0"; wire(d + " H" + L); }
      else if (e.kind === "d") wire("M0,0 H" + (h - 8) + " M" + (h - 8) + ",-9 L" + (h + 8) + ",0 L" + (h - 8) + ",9 Z M" + (h + 8) + ",-9 V9 M" + (h + 8) + ",0 H" + L);
      else if (e.kind === "m") {  // g: on which side of the line from drain to source the gate lies
        var g = e.side, tip = e.model && e.model.type === "pmos" ? -7 : 7;
        wire("M0,0 H" + (h - 12) + " V" + g * 9 + " M" + (h - 17) + "," + g * 9 + " H" + (h + 17) + " M" + (h + 12) + "," + g * 9 + " V0 H" + L + " M" + (h - 12) + "," + g * 14 + " H" + (h + 12) + " M" + h + "," + g * 14 + " V" + g * 26);
        out += '<path d="M' + (h + 21 - tip / 2) + ",-4 l" + tip + ",4 l" + -tip + ',4 Z" fill="' + ink + '"/>';
      }
      else { wire("M0,0 H" + (h - 15) + " M" + (h + 15) + ",0 H" + L); out += '<circle cx="' + h + '" cy="0" r="15" fill="#fff" stroke="' + ink + '" stroke-width="1.6"/>'; if (e.kind === "v") wire("M" + (h - 11) + ",0 h7 M" + (h - 7.5) + ",-3.5 v7 M" + (h + 8) + ",-3.5 v7"); else wire("M" + (h - 9) + ",0 h17 m-6,-5 l6,5 l-6,5"); }
      out += "</g>"; ink = "#222";
    }
    order.forEach(function (n) {
      var r = rail[n]; wire("M" + r[0] + "," + TOP + " H" + r[1]);
      down[n].forEach(function (e, k) { var X = r[0] + k * G; 
        if (e.kind === "m") {
          e.side = e.b === 0 ? 1 : -1;
          var q = e.gate, near = q && !k && column[q] === column[n] - 1 && !between.some(function (o) { return !o.level && (o.a === q || o.b === q) && (o.a === n || o.b === n); });
          if (near) { ink = e.bad ? "#c92a2a" : e.ink || "#222"; wire("M" + (X - 26) + "," + (TOP + 64) + " H" + (X - 54) + " V" + TOP + " H" + rail[q][1]); ink = "#222"; }
          else text(X - 30, TOP + 68, c.nodes[q], "end", 1, "#2a78d6");
        }
        if (e.b === 0) part(e, X, TOP, X, LOW); else part(e, X, LOW, X, TOP); text(X + 19, TOP + 60, e.name, "start", 1, (e.bad && "#c92a2a") || e.ink); text(X + 19, TOP + 75, e.label || "?", "start", 0, "#555"); });
    });
    between.forEach(function (e) {
      var y = TOP - e.level * 58, a = e.turned ? e.x1 : e.x0, b = e.turned ? e.x0 : e.x1, m = (a + b) / 2;
      if (e.level) wire("M" + e.x0 + "," + TOP + " V" + y + " M" + e.x1 + "," + TOP + " V" + y);
      if (e.kind === "m") {  // the gate points down, with the name of its node
        e.side = a < b ? 1 : -1; part(e, a, y, b, y); text(m, y - 10, e.name, "middle", 1, (e.bad && "#c92a2a") || e.ink); text(m - 5, y + 25, c.nodes[e.gate], "end", 1, "#2a78d6"); return;
      }
      part(e, a, y, b, y); text(m, y - 18, e.name, "middle", 1, (e.bad && "#c92a2a") || e.ink); text(m, y + 26, e.label || "?", "middle", 0, "#555");
    });
    var grounded = order.filter(function (n) { return down[n].length; });
    if (grounded.length) {
      var x0 = rail[grounded[0]][0], x1 = rail[grounded[grounded.length - 1]][1]; wire("M" + x0 + "," + LOW + " H" + x1);
      wire("M" + x0 + "," + LOW + " v10 m-12,0 h24 m-20,5 h16 m-12,5 h8"); text(x0 + 18, LOW + 20, "0", "start", 1, "#2a78d6");
    }
    order.forEach(function (n) { out += '<circle cx="' + rail[n][0] + '" cy="' + TOP + '" r="4" fill="#2a78d6"/>'; if (c.volts) text(rail[n][0] - 7, TOP + 41, nice(c.volts[n]) + "V", "end", 0, "#2b8a3e"); var end = n === order[order.length - 1] && !down[n].length; text(rail[n][0] + (end ? 8 : -7), TOP + (end ? 4 : -8), c.nodes[n], end ? "start" : "end", 1, "#2a78d6"); });
    return '<svg viewBox="' + -shift + " 0 " + W + " " + H + '" width="' + W + '" style="max-width:none;display:block;font-family:Helvetica,Arial,sans-serif" role="img" aria-label="The circuit as a drawing">' + out + "</svg>";
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px"), both = add(root, "div", "display:flex;flex-wrap:wrap;gap:10px;align-items:stretch"), marks = {};
    Object.keys(EXAMPLES).forEach(function (n) { var b = add(row, "button", "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap"); b.type = "button"; b.textContent = n; b.addEventListener("click", function () { area.value = EXAMPLES[n]; show(n); }); marks[n] = b; });
    var left = add(both, "div", "position:relative;flex:1 1 270px;min-width:0;height:262px;border:1px solid #cfd5dd;border-radius:4px;background:#f8fafc;overflow:hidden");
    var FONT = "font:13px/19px Menlo,Consolas,monospace;margin:0;box-sizing:border-box;", gutter = add(left, "pre", FONT + "position:absolute;left:0;top:0;width:34px;height:100%;padding:8px 6px 8px 0;text-align:right;color:#8a93a0;overflow:hidden;background:#eef2f6;border:0;border-radius:0");
    var area = add(left, "textarea", FONT + "position:absolute;left:34px;top:0;width:calc(100% - 34px);height:100%;padding:8px;border:0;resize:none;outline-offset:-2px;background:transparent;color:#222;white-space:pre;overflow:auto");
    area.spellcheck = false; area.setAttribute("aria-label", "Netlist"); area.setAttribute("autocapitalize", "off"); area.setAttribute("autocomplete", "off");
    var right = add(both, "div", "flex:1.6 1 300px;min-width:0;border:1px solid #cfd5dd;border-radius:4px;background:#fff;overflow-x:auto;display:flex;align-items:center;min-height:220px");
    var say = add(root, "div", "font-size:14px;margin:8px 0;min-height:1.5em"), list = add(root, "div", "overflow-x:auto");
    say.setAttribute("aria-live", "polite");
    area.addEventListener("input", function () { show(null); });
    area.addEventListener("scroll", function () { gutter.scrollTop = area.scrollTop; });
    window.addEventListener("resize", function () { show(undefined); });
    var active = null;
    function show(which) {
      if (which !== undefined) active = which;
      Object.keys(marks).forEach(function (n) { marks[n].style.background = n === active ? "#222" : "#fff"; marks[n].style.color = n === active ? "#fff" : "#222"; });
      var c = read(area.value), color = {}, real = c.issues.filter(function (m) { return !m.note; }).length;
      c.issues.forEach(function (m) { color[m.line] = m.note && color[m.line] !== "#c92a2a" ? "#a35200" : "#c92a2a"; });
      gutter.innerHTML = area.value.split("\n").map(function (l, i) { return color[i + 1] ? '<span style="background:' + color[i + 1] + ';color:#fff;border-radius:3px;padding:0 3px">' + (i + 1) + "</span>" : i + 1; }).join("\n") + "\n\n";
      gutter.scrollTop = area.scrollTop;
      right.innerHTML = c.elements.length ? drawing(c, right.clientWidth - 4) : "";
      say.innerHTML = c.issues.map(function (m) { return '<div style="margin:0 0 5px"><strong style="color:' + (m.note ? "#a35200" : "#c92a2a") + '">line ' + m.line + ": " + safe(m.what) + "</strong>" + (m.why ? "<br>" + safe(m.why) : "") + "</div>"; }).join("") +
        (real ? "" : "<div>" + (c.nodes.length - 1) + (c.nodes.length === 2 ? " node" : " nodes") + " and ground, " + c.elements.length + " elements. No mistakes.</div>");
      list.innerHTML = '<table style="font-size:13px;margin:0"><thead><tr><th>line</th><th>element</th><th>nodes</th><th>value</th></tr></thead><tbody>' + c.elements.map(function (e) { return "<tr><td>" + e.line + "</td><td>" + safe(e.name) + "</td><td>" + (e.kind === "m" ? [e.a, e.gate, e.b, e.body] : [e.a, e.b]).map(function (n) { return safe(c.nodes[n]) + " (" + n + ")"; }).join(", ") + "</td><td>" + safe(e.shown || (e.value === undefined ? e.label || "?" : Number(e.value.toPrecision(12)))) + "</td></tr>"; }).join("") + "</tbody></table>";
    }
    root.netlistTest = { set: function (t) { area.value = t; show(null); return say.textContent; }, read: read };
    area.value = EXAMPLES["Low-pass filter"]; show("Low-pass filter");
  }
  window.NetlistModel = { EXAMPLES: EXAMPLES, read: read, drawing: drawing, nice: nice, safe: safe };  // for the post about stamping
  document.querySelectorAll(".netlist-demo").forEach(setup);
})();
