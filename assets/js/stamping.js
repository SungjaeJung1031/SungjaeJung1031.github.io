// Puts the elements of a netlist into a matrix, one after the other, and solves it. Used by the post about stamping.
// It needs netlist.js. Markup: <div class="stamping-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var model = window.NetlistModel, nice = model.nice, safe = model.safe, NEW = "#eb6834";
  var EXAMPLES = model.EXAMPLES, NOTES = {
    "Rectifier": "Everything is 0. Choose <strong>In time</strong>, and the diode has something to do."
  };

  // A curved element as a straight line at the voltages x. The same formulas as in the C++ version.
  function line(e, x) {
    var p = e.model.p, v = x[e.a] - x[e.b];
    if (e.kind === "d") {
      var is = p.is || 1e-14, nvt = (p.n || 1) * 0.025864925786, critical = nvt * Math.log(nvt / (Math.SQRT2 * is)), last = e.last || 0;
      if (v > critical && Math.abs(v - last) > 2 * nvt) v = last > 0 ? (1 + (v - last) / nvt > 0 ? last + nvt * Math.log(1 + (v - last) / nvt) : critical) : critical;
      var g = is * Math.exp(v / nvt) / nvt;
      return { v: v, g: g + 1e-12, rest: is * (Math.exp(v / nvt) - 1) - g * v, a: e.a, b: e.b };
    }
    var sign = e.model.type === "pmos" ? -1 : 1, d = e.a, s = e.b;
    if (sign * v < 0) { d = e.b; s = e.a; }
    var vgs = sign * (x[e.gate] - x[s]), vds = sign * (x[d] - x[s]), beta = (p.kp || 2e-5) * e.ratio, slope = p.lambda || 0, over = vgs - sign * (p.vto || 0), rise = 1 + slope * vds, gm = 0, gds = 0, current = 0, how = "off";
    if (over > 0 && over <= vds) { how = "saturated"; gm = beta * over * rise; gds = beta / 2 * over * over * slope; current = beta / 2 * over * over * rise; }
    else if (over > 0) { how = "conducting like a resistor"; gm = beta * vds * rise; gds = beta * ((over - vds) * rise + (over - vds / 2) * vds * slope); current = beta * (over - vds / 2) * vds * rise; }
    return { d: d, s: s, vgs: vgs, vds: vds, gm: gm, gds: gds + 1e-12, rest: sign * (current - gm * vgs - gds * vds), how: how };
  }

  // What each element adds: [row, column, sign, symbol, value]; column 0 of kind "b" is the right side.
  function wave(e, t, h, stop) {  // the value of a source at the time t
    var v = e.numbers, a = v[0], b = v[1] || 0, s, k;
    if (e.shape === "sin") { s = t - (v[3] || 0); return s < 0 ? a : a + b * Math.sin(2 * Math.PI * (v[2] || 1 / stop) * s) * Math.exp(-s * (v[4] || 0)); }
    if (e.shape === "pulse") {
      var rise = v[3] || h, fall = v[4] || h, wide = v[5] || stop; s = t - (v[2] || 0);
      if (s < 0) return a; if (v[6]) s %= v[6];
      return s < rise ? a + (b - a) * s / rise : s < rise + wide ? b : s < rise + wide + fall ? b + (a - b) * (s - rise - wide) / fall : a;
    }
    if (e.shape === "pwl") { for (k = 0; k + 3 < v.length && t > v[k + 2]; k += 2); return t <= v[0] ? b : k + 3 >= v.length || t >= v[k + 2] ? v[t >= v[k + 2] ? k + 3 : k + 1] : v[k + 1] + (v[k + 3] - v[k + 1]) * (t - v[k]) / (v[k + 2] - v[k]); }
    return a;
  }
  // `step` is empty at rest. In time, it holds the length h, the time t and the solution before.
  function stamps(e, k, x, step) {
    var out = [], up = e.name.toUpperCase();
    function put(r, c, sign, text, v) { if (r && c) out.push({ r: r, c: c, sign: sign, text: text, value: sign * v }); }
    function right(r, sign, text, v) { if (r) out.push({ r: r, b: true, sign: sign, text: text, value: sign * v }); }
    if (e.kind === "r") { var g = 1 / e.value, t = "1/" + up; put(e.a, e.a, 1, t, g); put(e.b, e.b, 1, t, g); put(e.a, e.b, -1, t, g); put(e.b, e.a, -1, t, g); }
    if (e.kind === "i") { var I = step ? wave(e, step.t, step.h, step.stop) : e.first, It = step && e.shape !== "dc" ? up + "(t)" : up; right(e.a, -1, It, I); right(e.b, 1, It, I); }
    if (e.kind === "v" || e.kind === "l") { put(e.a, k, 1, "1", 1); put(e.b, k, -1, "1", 1); put(k, e.a, 1, "1", 1); put(k, e.b, -1, "1", 1); 
      if (e.kind === "v") right(k, 1, step && e.shape !== "dc" ? up + "(t)" : up, step ? wave(e, step.t, step.h, step.stop) : e.first);
      else if (step) { put(k, k, -1, up + "/h", e.value / step.h); right(k, -1, up + "/h\u00b7before", e.value / step.h * step.before[k]); }
      else right(k, 1, "0", 0);
    }
    if (e.kind === "c" && step) {
      var C = e.value / step.h, was = C * (step.before[e.a] - step.before[e.b]), ch = up + "/h";
      put(e.a, e.a, 1, ch, C); put(e.b, e.b, 1, ch, C); put(e.a, e.b, -1, ch, C); put(e.b, e.a, -1, ch, C); right(e.a, 1, ch + "\u00b7before", was); right(e.b, -1, ch + "\u00b7before", was);
    }
    if (e.kind === "d") { var l = line(e, x); put(e.a, e.a, 1, "g", l.g); put(e.b, e.b, 1, "g", l.g); put(e.a, e.b, -1, "g", l.g); put(e.b, e.a, -1, "g", l.g); right(e.a, -1, "I0", l.rest); right(e.b, 1, "I0", l.rest); }
    if (e.kind === "m") {
      var m = line(e, x);
      put(m.d, e.gate, 1, "gm", m.gm); put(m.d, m.s, -1, "gm", m.gm); put(m.s, e.gate, -1, "gm", m.gm); put(m.s, m.s, 1, "gm", m.gm);
      put(m.d, m.d, 1, "gds", m.gds); put(m.s, m.s, 1, "gds", m.gds); put(m.d, m.s, -1, "gds", m.gds); put(m.s, m.d, -1, "gds", m.gds);
      right(m.d, -1, "I0", m.rest); right(m.s, 1, "I0", m.rest);
    }
    return out;
  }
  function explain(e, c, x) {
    var A = c.nodes[e.a], B = c.nodes[e.b], up = "<strong>" + safe(e.name.toUpperCase()) + "</strong>", ground = !e.a || !e.b, one = e.a ? A : B;
    if (e.kind === "r") return ground ? up + " lies between " + safe(one) + " and ground. The row and the column of ground don't exist, so only one of its four entries is left." : up + " lies between " + safe(A) + " and " + safe(B) + ". It adds 1/R twice on the diagonal, and takes it away at the two places where their rows and columns cross.";
    if (e.kind === "i") return up + " sends a known current from " + safe(A) + " to " + safe(B) + ". Known values go to the right side.";
    if (e.kind === "v") return up + " fixes a voltage, but nobody knows its current. So the current becomes a new unknown, with a column. And the voltage gives a new equation, a row.";
    if (e.kind === "l") return up + " is a wire if nothing changes: a voltage source with 0 V.";
    function unit(v, u) { return Math.abs(v) < 2e-12 ? "0" : nice(v) + u; }
    if (e.kind === "d") { var l = line(e, x); return up + " isn't a straight line. It's replaced by one that fits at " + unit(l.v, "V") + ": a conductance g = " + unit(l.g, "A/V") + " and a current source I0."; }
    if (e.kind === "m") { var m = line(e, x); return up + " isn't a straight line. It's replaced by one that fits at a gate voltage of " + unit(m.vgs, "V") + " and a drain voltage of " + unit(m.vds, "V") + ". There, it's " + m.how + ": gm = " + unit(m.gm, "A/V") + ", gds = " + unit(m.gds, "A/V") + "."; }
    return up + " adds nothing here. Its current is C times the change of its voltage, and at rest nothing changes.";
  }
  function solve(A, b) {
    var n = b.length; A = A.map(function (r) { return r.slice(); }); b = b.slice();
    for (var k = 0; k < n; ++k) {
      var p = k, i, j;
      for (i = k + 1; i < n; ++i) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
      if (Math.abs(A[p][k]) < 1e-13) return { failed: k };
      var t = A[k]; A[k] = A[p]; A[p] = t; t = b[k]; b[k] = b[p]; b[p] = t;
      for (i = k + 1; i < n; ++i) { var f = A[i][k] / A[k][k]; for (j = k; j < n; ++j) A[i][j] -= f * A[k][j]; b[i] -= f * b[k]; }
    }
    var x = [];
    for (k = n - 1; k >= 0; --k) { var s = b[k]; for (j = k + 1; j < n; ++j) s -= A[k][j] * x[j]; x[k] = s / A[k][k]; }
    return { x: x };
  }

  // All time steps, each as [0, node voltages, currents]. The first one is the state at rest.
  function simulate(parts, branch, nodes, n, h, stop) {
    var x = [], out = [], k, i, curved = parts.some(function (e) { return e.model; });
    for (i = 0; i <= n; ++i) x.push(0);
    parts.forEach(function (e) { e.last = 0; });
    for (k = 0; k * h <= stop * 1.0000001; ++k) {
      var step = k ? { h: h, t: k * h, stop: stop, before: x } : null, settled = false;
      for (var round = 0; round < 200 && !settled; ++round) {
        var A = [], b = [], held = false;
        for (i = 0; i < n; ++i) { A.push(new Array(n).fill(0)); b.push(0); }
        parts.forEach(function (e) { stamps(e, branch[e.name], x, step).forEach(function (s) { if (s.b) b[s.r - 1] += s.value; else A[s.r - 1][s.c - 1] += s.value; }); });
        parts.forEach(function (e) { if (e.kind === "d") { var v = line(e, x).v; held = held || Math.abs(v - x[e.a] + x[e.b]) > 1e-9; e.last = v; } });
        var r = solve(A, b);
        if (!r.x) return { failed: r.failed };
        var most = round < 20 ? 30 : 0.3, fresh = [0].concat(r.x).map(function (v, i) { return curved && i < nodes ? Math.max(x[i] - most, Math.min(x[i] + most, v)) : v; });
        settled = !curved || !held && fresh.every(function (v, i) { return Math.abs(v - x[i]) <= 1e-9 + 1e-7 * Math.abs(v); });
        x = fresh;
      }
      if (!settled) return { unsettled: k * h };
      out.push(x);
    }
    return { steps: out };
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
    function button(row, text, action) { var b = add(row, "button", CSS); b.type = "button"; b.textContent = text; b.addEventListener("click", action); return b; }
    var top = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px"), marks = {}, active = "Divider";
    Object.keys(EXAMPLES).forEach(function (n) { marks[n] = button(top, n, function () { touched = true; stop(); active = n; area.value = EXAMPLES[n]; begin(); }); });
    var both = add(root, "div", "display:flex;flex-wrap:wrap;gap:10px;align-items:stretch");
    var area = add(both, "textarea", "font:13px/19px Menlo,Consolas,monospace;flex:1 1 230px;min-width:0;height:216px;box-sizing:border-box;padding:8px;border:1px solid #cfd5dd;border-radius:4px;background:#f8fafc;color:#222;resize:none;white-space:pre;overflow:auto");
    area.spellcheck = false; area.setAttribute("aria-label", "Netlist"); area.setAttribute("autocapitalize", "off");
    var right = add(both, "div", "flex:2 1 300px;min-width:0;border:1px solid #cfd5dd;border-radius:4px;background:#fff;overflow-x:auto;display:flex;align-items:center;min-height:196px");
    var kinds = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0 0;font-size:14px"); add(kinds, "span").textContent = "Analysis:";
    var rest = button(kinds, "At rest (DC)", function () { touched = true; stop(); tran = false; begin(); }), moving = button(kinds, "In time (tran)", function () { touched = true; stop(); tran = true; begin(); });
    var low = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:8px 0");
    var back = button(low, "Previous element", function () { touched = true; stop(); backward(); });
    var next = button(low, "Next element", function () { touched = true; stop(); forward(); }), all = button(low, "All at once", function () { touched = true; stop(); at = parts.length; show(); for (var i = 0; i < 200 && more(); ++i) again(); });
    var before = button(low, "Previous step", function () { stop(); if (now) --now; show(); }), after = button(low, "Next step", function () { stop(); if (now < sim.steps.length - 1) ++now; show(); }), run = button(low, "Play", function () { if (timer) { stop(); show(); } else { if (now >= sim.steps.length - 1) now = 0; film(); } });
    button(low, "Start over", function () { touched = true; stop(); begin(); if (tran && sim) { now = 0; show(); } });
    var swap = button(low, "Show numbers", function () { numbers = !numbers; show(); });
    var repair = button(low, "Correct lines 3 and 4", function () { touched = true; stop(); area.value = area.value.replace("1k5", "1.5k").replace("R1 out", "R2 out"); begin(); });
    var plot = add(root, "div", "margin:0 0 6px"), graph = add(plot, "div"), slider = add(plot, "input", "display:block;box-sizing:border-box;margin:0 0 0 38px;width:calc(100% - 42px)");
    slider.type = "range"; slider.min = 0; slider.setAttribute("aria-label", "Time"); slider.addEventListener("input", function () { stop(); now = Number(slider.value); show(); });
    var say = add(root, "div", "font-size:14px;min-height:3em;margin:0 0 6px"), box = add(root, "div", "overflow-x:auto"), row = add(root, "div", "font-size:14px;margin:8px 0 0;min-height:3em");
    say.setAttribute("aria-live", "polite");
    var c = null, parts = [], names = [], branch = {}, at = 0, guess = [], round = 1, past = [], answer = null, numbers = false, chosen = 0, timer = 0, last = "", touched = false, trouble = "", tran = false, sim = null, now = 0, h = 0, end = 0;
    area.addEventListener("input", function () { touched = true; stop(); active = null; begin(); });
    window.addEventListener("resize", function () { show(); });

    function begin() {
      c = model.read(area.value); at = 0; chosen = 0; trouble = ""; round = 1; past = []; answer = null; numbers = false;
      var bad = c.issues.filter(function (m) { return !m.note && !m.later; });
      if (bad.length) trouble = bad.map(function (m) { return "line " + m.line + ": " + m.what; }).join("\n");
      c.elements.forEach(function (e) { if (e.kind === "m" && !e.bad && (e.model.p.gamma || (e.model.p.level || 1) !== 1)) trouble = trouble || "line " + e.line + ": this demo only knows vto, kp and lambda.";});
      if (!c.elements.length) trouble = trouble || "There are no elements yet.";
      names = c.nodes.slice(1).map(function (n) { return "v(" + n + ")"; }); branch = {};
      c.elements.forEach(function (e) { if (e.kind === "v" || e.kind === "l") { names.push("i(" + e.name + ")"); branch[e.name] = names.length; } });
      guess = [0].concat(names.map(function () { return 0; }));
      parts = trouble ? [] : c.elements;
      if (names.length > 12) { trouble = "This demo shows up to 12 unknowns."; parts = []; }
      c.elements.forEach(function (e) { if (e.kind === "m" && !e.bad) chosen = (e.a || e.b) - 1; });  // the interesting row
      sim = null;
      if (tran && !trouble) {
        at = parts.length;
        var sine = parts.filter(function (e) { return e.shape === "sin" && e.numbers[2]; })[0], period = sine ? 1 / sine.numbers[2] : 1e-4;
        h = c.tran && c.tran[0] > 0 ? c.tran[0] : period / 200; end = Math.min(c.tran && c.tran[1] > 0 ? c.tran[1] : 2 * period, 5000 * h);
        sim = simulate(parts, branch, c.nodes.length, names.length, h, end);
        if (sim.unsettled !== undefined) { trouble = "At " + nice(sim.unsettled) + "s, the voltages don't settle. Smaller steps may help."; sim = null; }
        else if (!sim.steps) sim = null;
        now = sim ? 1 : 0;
        if (sim && !c.nodes[chosen + 1]) chosen = 0;
        parts.forEach(function (e) { if (sim && e.kind === "c" && !parts.some(function (o) { return o.kind === "m"; })) chosen = (e.a || e.b) - 1; });
      }
      show();
    }
    // Curved elements: the solution is the next place at which they are replaced by lines.
    function more() { return at === parts.length && parts.some(function (e) { return e.model; }) && answer && !settled(); }
    function settled() { return answer.every(function (v, i) { return Math.abs(v - guess[i]) <= 1e-7 + 1e-7 * Math.abs(v); }); }
    function again() {
      past.push({ guess: guess, numbers: numbers, last: parts.map(function (e) { return e.last; }) });
      parts.forEach(function (e) { if (e.kind === "d") e.last = line(e, guess).v; });
      guess = answer.map(function (v, i) { return i < c.nodes.length ? Math.max(guess[i] - 30, Math.min(guess[i] + 30, v)) : v; });
      ++round; numbers = true; show();
    }
    function backward() {
      if (past.length) { var p = past.pop(); guess = p.guess; numbers = p.numbers; --round; parts.forEach(function (e, i) { e.last = p.last[i]; }); }
      else if (at) --at;
      show();
    }
    function forward() { if (at < parts.length) { ++at; show(); } else if (more()) again(); }
    function stop() { clearTimeout(timer); timer = 0; }
    function play() { timer = setTimeout(function () { if (touched || at >= parts.length) return; forward(); play(); }, at ? 2600 : 900); }

    function film() { timer = setTimeout(function () { now = Math.min(sim.steps.length - 1, now + Math.max(1, Math.round(sim.steps.length / 250))); if (now >= sim.steps.length - 1) timer = 0; else film(); show(); }, 40); }
    var COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
    function curves() {  // all node voltages over time, and where we are
      var W = Math.max(300, plot.clientWidth), H = 178, L = 46, R = 12, TOP = 12, LOW = H - 24, count = Math.min(COLORS.length, c.nodes.length - 1), steps = sim.steps, min = 0, max = 0, out = "", i, k, stride = Math.max(1, Math.floor(steps.length / 1200));
      for (i = 1; i <= count; ++i) for (k = 0; k < steps.length; ++k) { min = Math.min(min, steps[k][i]); max = Math.max(max, steps[k][i]); }
      if (max === min) max = min + 1;
      var raw = (max - min) / 3, ten = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), tick = [1, 2, 5, 10].map(function (f) { return f * ten; }).filter(function (v) { return v >= raw * 0.8; })[0];
      min = Math.floor(min / tick + 1e-9) * tick; max = Math.ceil(max / tick - 1e-9) * tick;
      function X(k) { return L + (W - L - R) * k / (steps.length - 1); } function Y(v) { return LOW - (LOW - TOP) * (v - min) / (max - min); }
      for (var v = min; v <= max + tick / 2; v += tick) { var flat = Math.abs(v) < tick / 1e6 ? 0 : v; out += '<path d="M' + L + "," + Y(v) + " H" + (W - R) + '" stroke="' + (flat ? "#e7eaee" : "#aeb6c0") + '"/><text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + nice(flat) + "V</text>"; }
      [0, 0.5, 1].forEach(function (f) { out += '<text x="' + X(f * (steps.length - 1)) + '" y="' + (H - 6) + '" text-anchor="' + (f === 0 ? "start" : f === 1 ? "end" : "middle") + '">' + nice(f * (steps.length - 1) * h, 3) + "s</text>"; });
      for (i = 1; i <= count; ++i) { var d = ""; for (k = 0; k < steps.length; k += stride) d += (k ? "L" : "M") + X(k).toFixed(1) + "," + Y(steps[k][i]).toFixed(1); out += '<path d="' + d + '" fill="none" stroke="' + COLORS[i - 1] + '" stroke-width="2"/>'; }
      out += '<path d="M' + X(now) + "," + TOP + " V" + LOW + '" stroke="#555" stroke-dasharray="3 3"/>';
      for (i = 1; i <= count; ++i) out += '<circle cx="' + X(now) + '" cy="' + Y(steps[now][i]) + '" r="4.5" fill="' + COLORS[i - 1] + '" stroke="#fff" stroke-width="1.5"/>';
      var key = c.nodes.slice(1, count + 1).map(function (n, i) { return '<span style="white-space:nowrap;margin-right:14px"><span style="display:inline-block;width:14px;height:3px;vertical-align:middle;margin-right:5px;background:' + COLORS[i] + '"></span>v(' + safe(n) + ")</span>"; }).join("");
      graph.innerHTML = '<div style="font-size:13px;padding-left:38px">' + key + '</div><svg viewBox="0 0 ' + W + " " + H + '" width="100%" style="display:block;font:11.5px Helvetica,Arial,sans-serif" fill="#555" role="img" aria-label="The node voltages over time">' + out + "</svg>";
      slider.max = steps.length - 1; slider.value = now;
    }
    function inTime() {  // what this step is about
      if (!now) return "<strong>t = 0.</strong> The beginning is the state at rest, so the matrix is the one of DC. Press <strong>Next step</strong>.";
      var before = sim.steps[now - 1], words = "<strong>Step " + now + ", t = " + nice(now * h, 5) + "s</strong> (h = " + nice(h) + "s). ", caps = parts.filter(function (e) { return e.kind === "c" || e.kind === "l"; }), waves = parts.filter(function (e) { return e.shape && e.shape !== "dc"; });
      words += waves.map(function (e) { return safe(e.name.toUpperCase()) + " is now at " + nice(wave(e, now * h, h, end), 6) + (e.kind === "v" ? "V" : "A") + ". "; }).join("");
      words += caps.slice(0, 2).map(function (e) {
        var up = safe(e.name.toUpperCase());
        return e.kind === "c" ? "<strong>" + up + "</strong> is stamped like a resistor with " + up + "/h = " + nice(e.value / h) + "A/V, and a current source that remembers its voltage one step before, " + nice(before[e.a] - before[e.b], 6) + "V. " : "<strong>" + up + "</strong> gets " + up + "/h = " + nice(e.value / h) + "V/A into its row, and remembers its current one step before, " + nice(before[branch[e.name]]) + "A. ";
      }).join("") + (caps.length > 2 ? "The others work the same way. " : "");
      words += parts.filter(function (e) { return e.model; }).slice(0, 1).map(function (e) { var up = "<strong>" + safe(e.name.toUpperCase()) + "</strong>"; return e.kind === "m" ? up + " is replaced by a new line in each step. Here, gm = " + nice(line(e, sim.steps[now]).gm) + "A/V. " : up + " is replaced by a new line in each step. Here, g = " + nice(line(e, sim.steps[now]).g) + "A/V. "; }).join("");
      return words + (waves.length ? "<span style=\"color:#a03c12\">Orange</span> is what differs from DC." : "No source moves here, so every step gives the voltages of DC.");
    }

    function show() {
      var live = tran && sim && !trouble;
      [[rest, !tran], [moving, tran]].forEach(function (p) { p[0].style.background = p[1] ? "#222" : "#fff"; p[0].style.color = p[1] ? "#fff" : "#222"; p[0].setAttribute("aria-pressed", p[1]); });
      [back, next, all].forEach(function (b) { b.style.display = tran ? "none" : ""; }); [before, after, run].forEach(function (b) { b.style.display = live ? "" : "none"; }); plot.style.display = live ? "" : "none";
      if (live) { run.textContent = timer ? "Pause" : "Play"; before.disabled = !now; after.disabled = now >= sim.steps.length - 1; before.style.opacity = now ? 1 : 0.45; after.style.opacity = after.disabled ? 0.45 : 1; }
      Object.keys(marks).forEach(function (n) { marks[n].style.background = n === active ? "#222" : "#fff"; marks[n].style.color = n === active ? "#fff" : "#222"; });
      swap.textContent = numbers ? "Show symbols" : "Show numbers"; back.textContent = round > 1 ? "Previous round" : "Previous element"; back.disabled = !at; back.style.opacity = at ? 1 : 0.45; repair.style.display = /1k5/.test(area.value) && /R1 out/.test(area.value) ? "" : "none"; 
      if (trouble) { say.innerHTML = '<strong style="color:#c92a2a">' + safe(trouble).replace(/\n/g, "<br>") + "</strong><br>There is no matrix yet: the text has to be right first."; next.textContent = "Next element"; next.disabled = all.disabled = true; next.style.opacity = all.style.opacity = 0.45; box.innerHTML = row.innerHTML = ""; right.innerHTML = c.elements.length ? model.drawing(c, right.clientWidth - 4) : ""; return; }
      var n = names.length, A = [], b = [], T = [], S = [], fresh = {}, i, j;
      for (i = 0; i < n; ++i) { A.push(names.map(function () { return 0; })); b.push(0); T.push(names.map(function () { return []; })); S.push([]); }
      var step = live && now ? { h: h, t: now * h, stop: end, before: sim.steps[now - 1] } : null;
      if (live) { guess = sim.steps[now]; parts.forEach(function (e) { if (e.kind === "d") e.last = guess[e.a] - guess[e.b]; }); }
      function fresher(e, s, k) { return live ? step && (e.kind === "c" || e.model || (e.kind === "l" && (s.b || s.r === s.c)) || (s.b && e.shape && e.shape !== "dc")) : round > 1 ? e.model : k === at - 1; }
      parts.slice(0, at).forEach(function (e, k) {
        stamps(e, branch[e.name], guess, step).forEach(function (s) {
          var cell = s.b ? S[s.r - 1] : T[s.r - 1][s.c - 1];
          cell.push((s.sign < 0 ? "\u2212" : cell.length ? "+" : "") + (cell.length ? " " : "") + s.text);
          if (s.b) b[s.r - 1] += s.value; else A[s.r - 1][s.c - 1] += s.value;
          if (fresher(e, s, k)) fresh[s.r + "," + (s.b ? "b" : s.c)] = 1;
        });
      });
      parts.forEach(function (e, k) { e.ink = live ? (step && (e.kind === "c" || e.kind === "l" || e.model || (e.shape && e.shape !== "dc")) ? NEW : null) : (round > 1 ? e.model : k === at - 1) ? NEW : k >= at ? "#b8c0ca" : null; });
      var done = at === parts.length, result = done ? solve(A, b) : null, x = live ? sim.steps[now].slice(1) : result && result.x, empty = -1;
      answer = x ? [0].concat(x) : null; var going = !live && more();
      next.textContent = done && parts.some(function (e) { return e.model; }) ? "Next round" : "Next element"; next.disabled = all.disabled = done && !going; next.style.opacity = all.style.opacity = next.disabled ? 0.45 : 1;
      if (result && !x && T[result.failed].every(function (t) { return !t.length; })) { empty = result.failed; if (last !== area.value) chosen = empty; last = area.value; }
      c.volts = x ? [0].concat(x.slice(0, c.nodes.length - 1)).map(function (v) { return Math.abs(v) < 1e-12 ? 0 : v; }) : null;
      right.innerHTML = model.drawing(c, right.clientWidth - 4);
      var words = at ? explain(parts[at - 1], c, guess) : "The matrix is empty. Each element will add its part.";
      if (round > 1) words = "<strong>Round " + round + ".</strong> " + parts.filter(function (e) { return e.model; }).slice(0, 2).map(function (e) { return explain(e, c, guess); }).join(" ");
      if (x && going) words += " <strong>Solved,</strong> but only for this line. The new voltages are in green. Press <strong>Next round</strong> to replace the curve there.";
      else if (x) words += (round > 1 ? " <strong>Settled:</strong> the last round changed nothing." : " <strong>Complete:</strong> solving gives the values in green.") + (NOTES[active] ? " " + NOTES[active] : "");
      else if (empty >= 0) words += ' <strong style="color:#c92a2a">There is no unique solution.</strong> The row of node ' + safe(c.nodes[empty + 1]) + " is empty, and so is its column. Such a matrix is called <strong>singular</strong>. At rest, no current reaches this node, so its voltage could be anything. That's the third mistake.";
      else if (done) words += ' <strong style="color:#c92a2a">There is no unique solution: nothing determines ' + safe(names[result.failed]) + ".</strong> The matrix is singular.";
      if (empty >= 0 && active !== "Three mistakes" && !/nowhere/.test(area.value)) words = words.replace(" That's the third mistake.", "");
      if (x && !going) {  // what the state at rest leaves out
        var list = function (f) { return parts.filter(f).map(function (e) { return e.name.toUpperCase(); }).join(", "); }, caps = list(function (e) { return e.kind === "c"; }), waves = parts.filter(function (e) { return e.shape && e.shape !== "dc"; });
        if (waves.length || caps) words += "<br><strong>At rest (DC):</strong> " + waves.map(function (e) { return safe(e.name.toUpperCase()) + " doesn't move, but is held at its first value, " + nice(e.first) + (e.kind === "v" ? "V" : "A") + ". "; }).join("") + (caps ? (waves.length ? "So no" : "No") + " current flows through " + safe(caps) + ", and there's nothing to stamp for it." : "");
      }
      if (tran && !live) words += " The transient analysis begins with the state at rest. As there is none, it can't even start.";
      if (live) { words = inTime(); curves(); }
      say.style.minHeight = live ? "6em" : "3em";  // so that the table stays in place while it plays
      say.innerHTML = words;
      function value(v, digits) { return v ? String(Number(v.toPrecision(digits))) : "0"; }
      function cell(texts, v, key) {
        var used = texts.length, isNew = fresh[key];
        return '<td style="padding:5px 9px;text-align:center;white-space:nowrap;border:1px solid #dde2e8;' + (isNew ? "background:#fde7dc;color:#a03c12;font-weight:bold" : used ? "background:#eef4fc" : "color:#c5cbd3") + '">' + (used ? numbers ? value(v, live && key.slice(-1) === "b" ? 6 : 3) : safe(texts.join(" ")) : "0") + "</td>";
      }
      var html = '<table style="font-size:13px;margin:0;border-collapse:collapse;width:auto;display:table"><tbody><tr><td style="border:0"></td>' + names.map(function (m) { return '<th style="padding:4px 9px;text-align:center;border:0;background:none">' + safe(m) + "</th>"; }).join("") + '<td style="border:0;width:14px"></td><th style="border:0;background:none;text-align:center">unknown</th><td style="border:0"></td><th style="border:0;background:none;text-align:center">right side</th></tr>';
      for (i = 0; i < n; ++i) {
        html += '<tr data-row="' + i + '" style="cursor:pointer' + (i === empty ? ";outline:2px solid #c92a2a;outline-offset:-1px;background:#fdecec" : i === chosen ? ";outline:2px solid #2a78d6;outline-offset:-1px" : "") + '"><th style="padding:4px 9px;white-space:nowrap;text-align:right;border:0;background:none">' + safe(i < c.nodes.length - 1 ? "node " + c.nodes[i + 1] : names[i].slice(2, -1).toUpperCase()) + "</th>";
        for (j = 0; j < n; ++j) html += cell(T[i][j], A[i][j], i + 1 + "," + (j + 1));
        html += '<td style="border:0;text-align:center;padding:0 4px">\u00b7</td><td style="border:1px solid #dde2e8;text-align:center;white-space:nowrap;padding:5px 9px;' + (x ? "color:#2b8a3e;font-weight:bold" : "color:#777") + '">' + (x ? nice(Math.abs(x[i]) < 1e-15 ? 0 : x[i], live ? 6 : 4) + (i < c.nodes.length - 1 ? "V" : "A") : safe(names[i])) + '</td><td style="border:0;padding:0 6px">=</td>' + cell(S[i], b[i], i + 1 + ",b") + "</tr>";
      }
      box.innerHTML = html + "</tbody></table>";
      box.querySelectorAll("tr[data-row]").forEach(function (t) { t.addEventListener("click", function () { touched = true; if (!tran) stop(); chosen = Number(t.getAttribute("data-row")); show(); }); });
      var terms = [];
      for (j = 0; j < n; ++j) if (T[chosen][j].length) { var t = T[chosen][j].join(" "), many = T[chosen][j].length > 1, neg = !many && t[0] === "\u2212"; terms.push((terms.length ? neg ? " \u2212 " : " + " : neg ? "\u2212" : "") + (many ? "(" + t + ")" : neg ? t.slice(1) : t) + " \u00b7 " + names[j]); }
      row.innerHTML = "<strong>The marked row says:</strong> " + (terms.length ? safe(terms.join("").replace(/(^|[ (\u2212])1 \u00b7 /g, "$1")) + " = " + safe(S[chosen].join(" ") || "0") : done ? "0 = 0. That's true for any voltage" : "nothing yet") + "<br>" + (chosen < c.nodes.length - 1 ? "All currents that leave node " + safe(c.nodes[chosen + 1]) + (live && now ? " add up to what is known: the current sources, and what the capacitors remember." : " add up to what the current sources bring in.") : "This fixes the voltage across " + safe(names[chosen].slice(2, -1).toUpperCase()) + ", for Kirchhoff's voltage law.") + " Click on another row to read it.";
    }
    root.stampingTest = { solve: function (t) { touched = true; stop(); active = null; area.value = t; begin(); at = parts.length; show(); for (var i = 0; i < 200 && more(); ++i) again(); return [round, trouble || say.textContent, c.volts, names]; }, tran: function (t) { touched = true; stop(); active = null; tran = true; area.value = t; begin(); return sim ? { h: h, steps: sim.steps, names: names } : say.textContent; } };
    area.value = EXAMPLES[active]; begin();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !window.IntersectionObserver) { at = parts.length; show(); }
    else new IntersectionObserver(function (e) { if (e[0].isIntersecting && !touched && !timer && at < parts.length) play(); else if (!e[0].isIntersecting) stop(); }, { threshold: 0.6 }).observe(both);
  }
  document.querySelectorAll(".stamping-demo").forEach(setup);
})();
