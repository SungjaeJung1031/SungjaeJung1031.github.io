// Puts the elements of a netlist into a matrix, one after the other, and solves it. Used by the post about stamping.
// It needs netlist.js. Markup: <div class="stamping-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var model = window.NetlistModel, nice = model.nice, safe = model.safe, NEW = "#eb6834";
  var EXAMPLES = model.EXAMPLES, NOTES = {
    "Rectifier": "Everything is 0. Replace SIN(0 10 50) by 5, and the diode has something to do."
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
  function stamps(e, k, x) {
    var out = [], up = e.name.toUpperCase();
    function put(r, c, sign, text, v) { if (r && c) out.push({ r: r, c: c, sign: sign, text: text, value: sign * v }); }
    function right(r, sign, text, v) { if (r) out.push({ r: r, b: true, sign: sign, text: text, value: sign * v }); }
    if (e.kind === "r") { var g = 1 / e.value, t = "1/" + up; put(e.a, e.a, 1, t, g); put(e.b, e.b, 1, t, g); put(e.a, e.b, -1, t, g); put(e.b, e.a, -1, t, g); }
    if (e.kind === "i") { right(e.a, -1, up, e.first); right(e.b, 1, up, e.first); }
    if (e.kind === "v" || e.kind === "l") { put(e.a, k, 1, "1", 1); put(e.b, k, -1, "1", 1); put(k, e.a, 1, "1", 1); put(k, e.b, -1, "1", 1); right(k, 1, e.kind === "v" ? up : "0", e.kind === "v" ? e.first : 0); }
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

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
    function button(row, text, action) { var b = add(row, "button", CSS); b.type = "button"; b.textContent = text; b.addEventListener("click", action); return b; }
    var top = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px"), marks = {}, active = "Divider";
    Object.keys(EXAMPLES).forEach(function (n) { marks[n] = button(top, n, function () { touched = true; stop(); active = n; area.value = EXAMPLES[n]; begin(); }); });
    var both = add(root, "div", "display:flex;flex-wrap:wrap;gap:10px;align-items:stretch");
    var area = add(both, "textarea", "font:13px/19px Menlo,Consolas,monospace;flex:1 1 230px;min-width:0;height:196px;box-sizing:border-box;padding:8px;border:1px solid #cfd5dd;border-radius:4px;background:#f8fafc;color:#222;resize:none;white-space:pre;overflow:auto");
    area.spellcheck = false; area.setAttribute("aria-label", "Netlist"); area.setAttribute("autocapitalize", "off");
    var right = add(both, "div", "flex:2 1 300px;min-width:0;border:1px solid #cfd5dd;border-radius:4px;background:#fff;overflow-x:auto;display:flex;align-items:center;min-height:196px");
    var low = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:8px 0");
    var back = button(low, "Previous element", function () { touched = true; stop(); backward(); });
    var next = button(low, "Next element", function () { touched = true; stop(); forward(); }), all = button(low, "All at once", function () { touched = true; stop(); at = parts.length; show(); for (var i = 0; i < 200 && more(); ++i) again(); });
    button(low, "Start over", function () { touched = true; stop(); begin(); });
    var swap = button(low, "Show numbers", function () { numbers = !numbers; show(); });
    var repair = button(low, "Correct lines 3 and 4", function () { touched = true; stop(); area.value = area.value.replace("1k5", "1.5k").replace("R1 out", "R2 out"); begin(); });
    var say = add(root, "div", "font-size:14px;min-height:3em;margin:0 0 6px"), box = add(root, "div", "overflow-x:auto"), row = add(root, "div", "font-size:14px;margin:8px 0 0;min-height:3em");
    say.setAttribute("aria-live", "polite");
    var c = null, parts = [], names = [], branch = {}, at = 0, guess = [], round = 1, past = [], answer = null, numbers = false, chosen = 0, timer = 0, last = "", touched = false, trouble = "";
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

    function show() {
      Object.keys(marks).forEach(function (n) { marks[n].style.background = n === active ? "#222" : "#fff"; marks[n].style.color = n === active ? "#fff" : "#222"; });
      swap.textContent = numbers ? "Show symbols" : "Show numbers"; back.textContent = round > 1 ? "Previous round" : "Previous element"; back.disabled = !at; back.style.opacity = at ? 1 : 0.45; repair.style.display = /1k5/.test(area.value) && /R1 out/.test(area.value) ? "" : "none"; 
      if (trouble) { say.innerHTML = '<strong style="color:#c92a2a">' + safe(trouble).replace(/\n/g, "<br>") + "</strong><br>There is no matrix yet: the text has to be right first."; next.textContent = "Next element"; next.disabled = all.disabled = true; next.style.opacity = all.style.opacity = 0.45; box.innerHTML = row.innerHTML = ""; right.innerHTML = c.elements.length ? model.drawing(c, right.clientWidth - 4) : ""; return; }
      var n = names.length, A = [], b = [], T = [], S = [], fresh = {}, i, j;
      for (i = 0; i < n; ++i) { A.push(names.map(function () { return 0; })); b.push(0); T.push(names.map(function () { return []; })); S.push([]); }
      parts.slice(0, at).forEach(function (e, k) {
        stamps(e, branch[e.name], guess).forEach(function (s) {
          var cell = s.b ? S[s.r - 1] : T[s.r - 1][s.c - 1];
          cell.push((s.sign < 0 ? "\u2212" : cell.length ? "+" : "") + (cell.length ? " " : "") + s.text);
          if (s.b) b[s.r - 1] += s.value; else A[s.r - 1][s.c - 1] += s.value;
          if (round > 1 ? e.model : k === at - 1) fresh[s.r + "," + (s.b ? "b" : s.c)] = 1;
        });
      });
      parts.forEach(function (e, k) { e.ink = (round > 1 ? e.model : k === at - 1) ? NEW : k >= at ? "#b8c0ca" : null; });
      var done = at === parts.length, result = done ? solve(A, b) : null, x = result && result.x, empty = -1;
      answer = x ? [0].concat(x) : null; var going = more();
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
        var list = function (f) { return parts.filter(f).map(function (e) { return e.name.toUpperCase(); }).join(", "); }, caps = list(function (e) { return e.kind === "c"; }), waves = parts.filter(function (e) { return e.first !== undefined && !/^[\d.-]/.test(e.label); });
        if (waves.length || caps) words += "<br><strong>At rest (DC):</strong> " + waves.map(function (e) { return safe(e.name.toUpperCase()) + " doesn't move, but is held at its first value, " + nice(e.first) + (e.kind === "v" ? "V" : "A") + ". "; }).join("") + (caps ? (waves.length ? "So no" : "No") + " current flows through " + safe(caps) + ", and there's nothing to stamp for it." : "");
      }
      say.innerHTML = words;
      function value(v) { return v ? String(Number(v.toPrecision(3))) : "0"; }
      function cell(texts, v, key) {
        var used = texts.length, isNew = fresh[key];
        return '<td style="padding:5px 9px;text-align:center;white-space:nowrap;border:1px solid #dde2e8;' + (isNew ? "background:#fde7dc;color:#a03c12;font-weight:bold" : used ? "background:#eef4fc" : "color:#c5cbd3") + '">' + (used ? numbers ? value(v) : safe(texts.join(" ")) : "0") + "</td>";
      }
      var html = '<table style="font-size:13px;margin:0;border-collapse:collapse;width:auto;display:table"><tbody><tr><td style="border:0"></td>' + names.map(function (m) { return '<th style="padding:4px 9px;text-align:center;border:0;background:none">' + safe(m) + "</th>"; }).join("") + '<td style="border:0;width:14px"></td><th style="border:0;background:none;text-align:center">unknown</th><td style="border:0"></td><th style="border:0;background:none;text-align:center">right side</th></tr>';
      for (i = 0; i < n; ++i) {
        html += '<tr data-row="' + i + '" style="cursor:pointer' + (i === empty ? ";outline:2px solid #c92a2a;outline-offset:-1px;background:#fdecec" : i === chosen ? ";outline:2px solid #2a78d6;outline-offset:-1px" : "") + '"><th style="padding:4px 9px;white-space:nowrap;text-align:right;border:0;background:none">' + safe(i < c.nodes.length - 1 ? "node " + c.nodes[i + 1] : names[i].slice(2, -1).toUpperCase()) + "</th>";
        for (j = 0; j < n; ++j) html += cell(T[i][j], A[i][j], i + 1 + "," + (j + 1));
        html += '<td style="border:0;text-align:center;padding:0 4px">\u00b7</td><td style="border:1px solid #dde2e8;text-align:center;white-space:nowrap;padding:5px 9px;' + (x ? "color:#2b8a3e;font-weight:bold" : "color:#777") + '">' + (x ? nice(Math.abs(x[i]) < 1e-15 ? 0 : x[i]) + (i < c.nodes.length - 1 ? "V" : "A") : safe(names[i])) + '</td><td style="border:0;padding:0 6px">=</td>' + cell(S[i], b[i], i + 1 + ",b") + "</tr>";
      }
      box.innerHTML = html + "</tbody></table>";
      box.querySelectorAll("tr[data-row]").forEach(function (t) { t.addEventListener("click", function () { touched = true; stop(); chosen = Number(t.getAttribute("data-row")); show(); }); });
      var terms = [];
      for (j = 0; j < n; ++j) if (T[chosen][j].length) { var t = T[chosen][j].join(" "), many = T[chosen][j].length > 1, neg = !many && t[0] === "\u2212"; terms.push((terms.length ? neg ? " \u2212 " : " + " : neg ? "\u2212" : "") + (many ? "(" + t + ")" : neg ? t.slice(1) : t) + " \u00b7 " + names[j]); }
      row.innerHTML = "<strong>The marked row says:</strong> " + (terms.length ? safe(terms.join("").replace(/(^|[ (\u2212])1 \u00b7 /g, "$1")) + " = " + safe(S[chosen].join(" ") || "0") : done ? "0 = 0. That's true for any voltage" : "nothing yet") + "<br>" + (chosen < c.nodes.length - 1 ? "All currents that leave node " + safe(c.nodes[chosen + 1]) + " add up to what the current sources bring in." : "This fixes the voltage across " + safe(names[chosen].slice(2, -1).toUpperCase()) + ", for Kirchhoff's voltage law.") + " Click on another row to read it.";
    }
    root.stampingTest = { solve: function (t) { touched = true; stop(); active = null; area.value = t; begin(); at = parts.length; show(); for (var i = 0; i < 200 && more(); ++i) again(); return [round, trouble || say.textContent, c.volts, names]; } };
    area.value = EXAMPLES[active]; begin();
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !window.IntersectionObserver) { at = parts.length; show(); }
    else new IntersectionObserver(function (e) { if (e[0].isIntersecting && !touched && !timer && at < parts.length) play(); else if (!e[0].isIntersecting) stop(); }, { threshold: 0.6 }).observe(both);
  }
  document.querySelectorAll(".stamping-demo").forEach(setup);
})();
