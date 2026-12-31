// Shows how an analog and a digital simulator agree on the time, one action after the other.
// Used by the post about mixed-signal simulation. Markup: <div class="mixed-demo"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  // An inverter drives a resistor and a capacitor, and gets their voltage back. One time unit is R * C.
  var LEVEL = 0.5, DELAY = 0.6, END = 9;
  function simulate(goBack) {
    var frames = [], t = 0, v = 0, out = 1, above = false, h = 0.1, points = [[0, 0]], signal = [[0, 1]], queue = [], flips = [];
    function value(from, target, dt) { return target + (from - target) * Math.exp(-dt); }
    function frame(who, text, more) { frames.push(Object.assign({ who: who, text: text, t: t, points: points.slice(), signal: signal.slice(), queue: queue.slice(), flips: flips.slice() }, more)); }
    frame("", "Both start at 0. The gate gives 1, so the capacitor begins to charge.");
    while (t < END) {
      var next = queue.length ? queue[0] : Infinity;
      if (t >= next - 1e-12) {
        out = 1 - out; queue.shift(); signal.push([t, out]); h = 0.1;
        frame("digital", "The event is due: the output of the gate becomes " + out + ". For the analog side, this is a corner, so it starts again with a short step."); continue;
      }
      var limit = Math.min(next, END), dt = Math.min(h, limit - t), stopped = dt === limit - t && next <= END, to = value(v, out, dt);
      if ((to > LEVEL) !== above) {
        if (goBack) {
          var cross = Math.log((v - out) / (LEVEL - out));
          frame("analog", "A step of " + dt.toFixed(2) + ". But at its end, the voltage is already on the other side of the threshold. When did it cross?", { trial: [t + dt, to] });
          t += cross; v = LEVEL; points.push([t, v]); above = !above; queue.push(t + DELAY); flips.push(t);
          frame("analog", "Go back, and take a step that ends exactly at the crossing, at " + t.toFixed(3) + ". Tell the digital side: it plans an event for " + (t + DELAY).toFixed(3) + ".");
        } else {
          t += dt; v = to; points.push([t, v]); above = !above; queue.push(t + DELAY); flips.push(t);
          frame("analog", "A step of " + dt.toFixed(2) + ". At its end, at " + t.toFixed(3) + ", the threshold is crossed, but it's noticed too late. The digital side plans an event for " + (t + DELAY).toFixed(3) + ".");
        }
        h = Math.max(h, 0.1); continue;
      }
      t += dt; v = to; points.push([t, v]); h = Math.min(h * 1.9, 0.9);
      frame("analog", stopped ? "The next step would go past the event at " + next.toFixed(3) + ". So it ends exactly there." : "A step of " + dt.toFixed(2) + ". No threshold was crossed, so it stays. The next one may be longer.");
    }
    return frames;
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap", goBack = true, at = 0, frames = simulate(true), timer = 0;
    var row = add(root, "div", "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px;font-size:14px");
    function button(t, f) { var b = add(row, "button", CSS); b.type = "button"; b.textContent = t; b.addEventListener("click", f); return b; }
    var back = button("Back", function () { stop(); at = Math.max(0, at - 1); draw(); }), next = button("Next", function () { stop(); at = Math.min(frames.length - 1, at + 1); draw(); });
    var play = button("Play", function () { if (timer) stop(); else { if (at >= frames.length - 1) at = 0; run(); } draw(); }), last = button("To the end", function () { stop(); at = frames.length - 1; draw(); });
    var label = add(row, "label", "margin:0;display:flex;gap:6px;align-items:center"), box = add(label, "input"); box.type = "checkbox"; box.checked = true; label.appendChild(document.createTextNode("find the exact crossing"));
    box.addEventListener("change", function () { goBack = box.checked; stop(); var end = at >= frames.length - 1; frames = simulate(goBack); at = end ? frames.length - 1 : Math.min(at, frames.length - 1); draw(); });
    var plot = add(root, "div", "border:1px solid #cfd5dd;border-radius:4px;background:#fff"), say = add(root, "div", "font-size:14px;margin:8px 0 0;min-height:7em"); say.setAttribute("aria-live", "polite");
    window.addEventListener("resize", draw);
    function stop() { clearTimeout(timer); timer = 0; }
    function run() { timer = setTimeout(function () { ++at; if (at < frames.length - 1) run(); else timer = 0; draw(); }, 700); }
    function text(x, y, s, a, c, b) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (a || "middle") + '"' + (c ? ' fill="' + c + '"' : "") + (b ? ' font-weight="bold"' : "") + ">" + s + "</text>"; }
    function draw() {
      var f = frames[at], W = Math.max(300, plot.clientWidth), L = 62, R = 14, H = 292, o = "", i, d;
      function X(t) { return L + (W - L - R) * t / END; } function Y(v) { return 172 - 132 * v; }
      play.textContent = timer ? "Pause" : "Play"; back.disabled = !at; next.disabled = last.disabled = at === frames.length - 1; [back, next, last].forEach(function (b) { b.style.opacity = b.disabled ? 0.45 : 1; });
      o += text(L, 18, "Analog: the voltage of the capacitor. Each dot is a step.", "start", "#a03c12", 1);
      [0, 0.5, 1].forEach(function (v) { o += '<path d="M' + L + "," + Y(v) + " H" + (W - R) + '" stroke="' + (v === 0.5 ? "#aeb6c0" : "#e7eaee") + '"' + (v === 0.5 ? ' stroke-dasharray="5 4"' : "") + "/>" + text(L - 6, Y(v) + 4, v === 0.5 ? "threshold" : v + " V", "end"); });
      f.queue.forEach(function (t) { if (t <= END) o += '<path d="M' + X(t) + ",34 V262" + '" stroke="#257de0" stroke-dasharray="3 3"/>' + text(Math.min(X(t), W - R - 40), 280, "planned", "middle", "#1b64be"); });
      d = ""; f.points.forEach(function (p, k) { if (!k) { d = "M" + X(p[0]) + "," + Y(p[1]); return; } d += "L" + X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); });
      o += '<path d="' + d + '" fill="none" stroke="#f47230" stroke-width="2"/>'; f.points.forEach(function (p) { o += '<circle cx="' + X(p[0]) + '" cy="' + Y(p[1]) + '" r="3.6" fill="#f47230"/>'; });
      if (f.trial) { var q = f.points[f.points.length - 1]; o += '<path d="M' + X(q[0]) + "," + Y(q[1]) + " L" + X(f.trial[0]) + "," + Y(f.trial[1]) + '" stroke="#ec4647" stroke-width="2" stroke-dasharray="5 4"/><circle cx="' + X(f.trial[0]) + '" cy="' + Y(f.trial[1]) + '" r="5" fill="#fff" stroke="#ec4647" stroke-width="2"/>'; }
      o += text(L, 206, "Digital: the output of the gate", "start", "#1b64be", 1); d = "M" + X(0) + "," + (f.signal[0][1] ? 222 : 250);
      f.signal.forEach(function (s, k) { if (k) d += " H" + X(s[0]) + " V" + (s[1] ? 222 : 250); }); var known = Math.max(f.t, Math.min(f.queue.length ? f.queue[0] : f.t, END));
      o += '<path d="' + d + " H" + X(known) + '" fill="none" stroke="#257de0" stroke-width="2"/>' + text(L - 6, 226, "1", "end") + text(L - 6, 254, "0", "end");
      o += '<path d="M' + X(f.t) + ",28 V262" + '" stroke="#555"/>' + text(Math.max(L + 10, Math.min(X(f.t), W - R - 14)), 32 - 4 * 0, "", "middle");
      plot.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" style="display:block;font:11.5px Helvetica,Arial,sans-serif" fill="#555" role="img" aria-label="Voltage and digital signal over time">' + o + "</svg>";
      var periods = []; for (i = 2; i < f.flips.length; ++i) periods.push((f.flips[i] - f.flips[i - 2]).toFixed(3));
      say.innerHTML = "<strong>" + (f.who ? f.who === "analog" ? '<span style="color:#a03c12">Analog.</span> ' : '<span style="color:#1b64be">Digital.</span> ' : "") + "</strong>" + f.text + "<br>Time: " + f.t.toFixed(3) + ". Planned events: " + (f.queue.map(function (t) { return t.toFixed(3); }).join(", ") || "none") + "." + (periods.length ? "<br>Periods so far: " + periods.join(", ") + (goBack ? "" : ". Too long: with exact crossings, they are 1.945.") : "");
    }
    root.mixedTest = { simulate: simulate };
    draw();
  }
  document.querySelectorAll(".mixed-demo").forEach(setup);
})();
