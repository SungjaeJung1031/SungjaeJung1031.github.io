// A phase-locked loop that jumps from edge to edge. The same formulas as pll.hpp in circuit-simulation.
// Used by the post that introduces PLLs. Markup: <div class="pll-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var REF = 10e6, C1 = 88e-12, C2 = 5e-12, BASE = 100e6, GAIN = 100e6, SUPPLY = 1.2, JUMP = 20e-6, END = 40e-6;
  function simulate(n, r, pump) {
    var v = 0, v1 = 0, t = 0, phase = 0, divide = 16, edges = 0, next = 0, up = false, down = false, points = [], events = [], all = C1 + C2, tau = r * C1 * C2 / all;
    function filter() { var i = up === down ? 0 : up ? pump : -pump; return { mean: (C1 * v1 + C2 * v) / all, rise: i / all, gap: v - v1, goal: i * tau / C2 }; }
    function voltage(f, h) { return f.mean + f.rise * h + C1 / all * (f.goal + (f.gap - f.goal) * Math.exp(-h / tau)); }
    function cycles(f, h) { return BASE * h + GAIN * (f.mean * h + f.rise * h * h / 2 + C1 / all * (f.goal * h + (f.gap - f.goal) * tau * (1 - Math.exp(-h / tau)))); }
    function until(more, limit) {
      var f = filter(); if (cycles(f, limit) < more) return limit * 2;
      var h = Math.min(limit, more / (BASE + GAIN * v)), low = 0, high = limit;
      for (var i = 0; i < 60; ++i) { var missing = cycles(f, h) - more; if (missing > 0) high = h; else low = h; if (Math.abs(missing) < 1e-12) break; h -= missing / (BASE + GAIN * voltage(f, h)); if (!(h > low && h < high)) h = (low + high) / 2; }
      return h;
    }
    while (t < END) {
      if (divide !== n && t >= JUMP) divide = n;
      var a = next - t, b = until(divide - phase, a), first = a <= b, h = Math.min(a, b), f = filter(), gap = f.goal + (f.gap - f.goal) * Math.exp(-h / tau);
      phase += cycles(f, h); v = voltage(f, h); v1 = v - gap; t += h;
      if (first) { next = ++edges / REF; up = true; points.push([t, (BASE + GAIN * v) / 1e6]); } else { phase = 0; down = true; }
      var both = up && down; if (both) up = down = false;
      events.push({ t: t, ref: first, up: up, down: down });
      v = Math.max(0, Math.min(SUPPLY, v)); v1 = Math.max(0, Math.min(SUPPLY, v1));
    }
    return { points: points, events: events };
  }
  var PRESETS = { "Good": [17, 10e3, 50e-6], "Swinging": [17, 2e3, 50e-6], "Sleepy": [17, 30e3, 8e-6], "Too fast": [17, 12e3, 600e-6] };

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap", n = 17, r = 10e3, pump = 50e-6, at = 0.03, active = "Good", sim = null, marks = {}, timer = 0;
    var top = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;margin:0 0 8px");
    function button(p, t, f) { var b = add(p, "button", CSS); b.type = "button"; b.textContent = t; b.addEventListener("click", f); return b; }
    Object.keys(PRESETS).forEach(function (k) { marks[k] = button(top, k, function () { active = k; n = PRESETS[k][0]; r = PRESETS[k][1]; pump = PRESETS[k][2]; fresh(); }); });
    var box = add(root, "div", "display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:4px 16px;font-size:13px;margin:0 0 8px");
    function slider(name, low, high, get, set, show) {
      var l = add(box, "label", "display:block;margin:0"), t = add(l, "span"), s = add(l, "input", "display:block;width:100%;margin:0"); s.type = "range"; s.min = 0; s.max = 100;
      s.addEventListener("input", function () { set(low * Math.pow(high / low, s.value / 100)); active = null; fresh(); });
      return function () { t.textContent = name + ": " + show(get()); s.value = Math.round(100 * Math.log(get() / low) / Math.log(high / low)); };
    }
    var names = [
      slider("divide by N after 20 \u00b5s", 11, 21, function () { return n; }, function (v) { n = Math.round(v); }, function (v) { return v + ", so " + v * 10 + " MHz"; }),
      slider("resistor of the filter", 1e3, 50e3, function () { return r; }, function (v) { r = v; }, function (v) { return Number((v / 1e3).toPrecision(2)) + " k\u03a9"; }),
      slider("current of the pump", 5e-6, 1e-3, function () { return pump; }, function (v) { pump = v; }, function (v) { return Number((v * 1e6).toPrecision(2)) + " \u00b5A"; })];
    var graph = add(root, "div", "border:1px solid #cfd5dd;border-radius:4px;background:#fff"), row = add(root, "div", "display:flex;gap:10px;align-items:center;margin:6px 0"), play = button(row, "Play", function () { if (timer) stop(); else { if (at >= 1) at = 0; run(); } draw(); });
    var time = add(row, "input", "flex:1;min-width:0;margin:0"); time.type = "range"; time.min = 0; time.max = 1000; time.setAttribute("aria-label", "Time"); time.addEventListener("input", function () { stop(); at = time.value / 1000; draw(); });
    var signals = add(root, "div", "border:1px solid #cfd5dd;border-radius:4px;background:#fff"), say = add(root, "div", "font-size:14px;margin:8px 0 0;min-height:6em"); say.setAttribute("aria-live", "polite");
    window.addEventListener("resize", draw);
    function stop() { clearTimeout(timer); timer = 0; }
    function run() { timer = setTimeout(function () { at = Math.min(1, at + 0.0025); if (at < 1) run(); else timer = 0; draw(); }, 50); }
    function fresh() { sim = simulate(n, r, pump); draw(); }
    function text(x, y, s, a, c, b) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (a || "middle") + '"' + (c ? ' fill="' + c + '"' : "") + (b ? ' font-weight="bold"' : "") + ">" + s + "</text>"; }
    function svg(W, H, body, label) { return '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" style="display:block;font:11.5px Helvetica,Arial,sans-serif" fill="#555" role="img" aria-label="' + label + '">' + body + "</svg>"; }
    function draw() {
      names.forEach(function (f) { f(); });
      Object.keys(marks).forEach(function (k) { var a = k === active; marks[k].style.background = a ? "#222" : "#fff"; marks[k].style.color = a ? "#fff" : "#222"; marks[k].setAttribute("aria-pressed", a); });
      play.textContent = timer ? "Pause" : "Play"; time.value = Math.round(at * 1000);
      var W = Math.max(300, graph.clientWidth), L = 62, R = 12, H = 210, T = 26, B = H - 26, o = "", now = Math.min(at * END, END - 0.25e-6), goal = n * 10;
      function X(t) { return L + (W - L - R) * t / END; } function Y(f) { return B - (B - T) * (f - 95) / 130; }
      [100, 140, 180, 220].forEach(function (f) { o += '<path d="M' + L + "," + Y(f) + " H" + (W - R) + '" stroke="#e7eaee"/>' + text(L - 6, Y(f) + 4, f + " MHz", "end"); });
      [0, 10, 20, 30, 40].forEach(function (t) { o += text(X(t * 1e-6), H - 8, t + " \u00b5s", t === 40 ? "end" : t ? "middle" : "start"); });
      o += '<path d="M' + X(0) + "," + Y(160) + " H" + X(JUMP) + " V" + Y(goal) + " H" + X(END) + '" fill="none" stroke="#b5bcc5" stroke-width="5"/>';
      o += '<path d="' + sim.points.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); }).join("") + '" fill="none" stroke="#257de0" stroke-width="2"/><path d="M' + X(now) + "," + T + " V" + B + '" stroke="#555" stroke-dasharray="3 3"/>';
      o += text(L, 14, "Oscillator (blue), and its goal (gray)", "start", "#222"); graph.innerHTML = svg(W, H, o, "Frequency over time");
      // Four periods of the reference around this moment
      var from = Math.max(0, Math.min(END - 4e-7, now - 2e-7)), to = from + 4e-7, S = 158, state = { up: false, down: false }, rows = [["reference", 40, "#222"], ["divided", 70, "#257de0"], ["up", 104, "#008a17"], ["down", 134, "#ec4647"]], lines = ["", "", "", ""], x0 = L; o = "";
      function P(t) { return L + (W - L - R) * (t - from) / (to - from); }
      rows.forEach(function (q) { o += text(L - 8, q[1] - 4, q[0], "end", q[2], 1); });
      var last = { ref: -1, div: -1 }, before = [], half = 0.5 / REF;
      sim.events.forEach(function (e) { if (e.t < from) { state = e; last[e.ref ? "ref" : "div"] = e.t; } else if (e.t <= to) before.push(e); });
      [["ref", 0], ["div", 1]].forEach(function (k) {  // drawn as square waves that rise at the edges
        var y = rows[k[1]][1], times = before.filter(function (e) { return e.ref === (k[0] === "ref"); }).map(function (e) { return e.t; }), high = last[k[0]] >= 0 && from - last[k[0]] < half, d = "M" + P(from) + "," + (high ? y - 16 : y);
        if (high) d += " H" + P(last[k[0]] + half) + " V" + y;
        times.forEach(function (t, i) { var fall = Math.min(t + half, times[i + 1] || 1); d += " H" + P(t) + " V" + (y - 16); if (fall < to) d += " H" + P(fall) + " V" + y; });
        o += '<path d="' + d + " H" + P(to) + '" fill="none" stroke="' + rows[k[1]][2] + '" stroke-width="1.8"/>';
      });
      ["up", "down"].forEach(function (k, i) {
        var y = rows[i + 2][1], d = "M" + P(from) + "," + (state[k] ? y - 16 : y); before.forEach(function (e) { d += " H" + P(e.t) + " V" + (e[k] ? y - 16 : y); });
        o += '<path d="' + d + " H" + P(to) + " V" + y + " H" + P(from) + ' Z" fill="' + rows[i + 2][2] + '" fill-opacity="0.25" stroke="' + rows[i + 2][2] + '" stroke-width="1.8"/>';
      });
      o += text(L, 14, "Four periods of the reference, at " + (now * 1e6).toFixed(1) + " \u00b5s", "start", "#222"); signals.innerHTML = svg(W, S - 8, o, "Reference, divided signal, up and down");
      var f = sim.points[Math.min(sim.points.length - 1, Math.round(now * REF))][1], target = now < JUMP ? 160 : goal, upTime = 0, downTime = 0, s = state, t0 = from;
      before.concat([{ t: to }]).forEach(function (e) { if (s.up) upTime += e.t - t0; if (s.down) downTime += e.t - t0; s = e; t0 = e.t; });
      var words = "At " + (now * 1e6).toFixed(1) + " \u00b5s: <strong>" + f.toFixed(f > target - 0.01 && f < target + 0.01 ? 4 : 2) + " MHz</strong>. ";
      words += Math.max(upTime, downTime) < 1e-9 ? "The edges come together, and the pump is off: <strong>locked</strong>." : upTime > downTime ? "The divided edge comes too late, so <strong>up</strong> is on, and the oscillator gets faster." : "The divided edge comes too early, so <strong>down</strong> is on, and the oscillator gets slower.";
      var after = sim.points.filter(function (p) { return p[0] >= JUMP; }), off = after.filter(function (p) { return Math.abs(p[1] - goal) > goal * 1e-4; }), done = off.length ? off[off.length - 1][0] - JUMP : 0, over = Math.max.apply(null, after.map(function (p) { return (p[1] - goal) * (goal < 160 ? -1 : 1); }));
      var w = Math.sqrt(pump * GAIN / (n * C1)), z = r * C1 * w / 2;
      if (n !== 16) words += "<br>After the change to " + goal + " MHz: " + (done > 19.5e-6 ? "<strong>not settled within 20 \u00b5s</strong>" : "within 0.01% after <strong>" + (done * 1e6).toFixed(1) + " \u00b5s</strong>") + (over > 0.05 ? ", at most " + over.toFixed(1) + " MHz too far" : "") + ". ";
      say.innerHTML = words + "<br>In theory, the loop swings at " + Math.round(w / 2 / Math.PI / 1e3) + " kHz, with a damping of " + z.toFixed(2) + ".";
    }
    root.pllTest = { simulate: simulate };
    fresh();
  }
  document.querySelectorAll(".pll-demo").forEach(setup);
})();
