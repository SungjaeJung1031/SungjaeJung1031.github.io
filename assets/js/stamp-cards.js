// Shows for each kind of element what it writes into the matrix, and the code that does it, line by line.
// Markup: <div class="stamp-cards"> with a static <img> inside as the fallback.
(function () {
  "use strict";
  var safe = function (s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }, M = "\u2212";
  // A line of code: [text, [row, column, entry]...]. The column "b" is the right side.
  function four(g) { return [["p", "p", g], ["q", "q", g], ["p", "q", M + g], ["q", "p", M + g]]; }
  function line(text, cells) { return { text: text, cells: cells || [] }; }
  var ROWS = ["p", "q"], WITH = ["p", "q", "k"];
  var fixed = [["p", "k", "1"], ["q", "k", M + "1"], ["k", "p", "1"], ["k", "q", M + "1"]];
  var KINDS = {
    "Resistor": { kind: "r", label: "R", rows: ROWS, both: {
      law: "current from p to q = (v(p) " + M + " v(q)) / R",
      why: "The current leaves p and arrives at q, and it depends on both voltages. That makes four entries. g = 1/R is the conductance.",
      code: [line("void stamp_conductance(System& s, std::size_t p, std::size_t q, double g) {"), line("  s.at(p, p) += g;  // g = 1 / R", [["p", "p", "1/R"]]), line("  s.at(q, q) += g;", [["q", "q", "1/R"]]), line("  s.at(p, q) -= g;", [["p", "q", M + "1/R"]]), line("  s.at(q, p) -= g;", [["q", "p", M + "1/R"]]), line("}")] } },
    "Current source": { kind: "i", label: "I", rows: ROWS, both: {
      law: "current from p to q = I",
      why: "The current is known, so nothing is written into the matrix. It goes to the right side: away from p, towards q. In time, I is its value at this moment.",
      code: [line("void stamp_current(System& s, std::size_t p, std::size_t q, double current) {"), line("  s.b[p] -= current;", [["p", "b", M + "I"]]), line("  s.b[q] += current;", [["q", "b", "I"]]), line("}")] } },
    "Voltage source": { kind: "v", label: "V", rows: WITH, both: {
      law: "v(p) " + M + " v(q) = V",
      why: "Its current is unknown, so it gets the number k as a new unknown. The first two lines add this current to the nodes, the others are the new equation. In time, V is its value at this moment.",
      code: [line("void stamp_voltage(System& s, std::size_t p, std::size_t q, std::size_t k,"), line("                   double volts) {"), line("  s.at(p, k) += 1;  // the current leaves p ...", [fixed[0]]), line("  s.at(q, k) -= 1;  // ... and enters q", [fixed[1]]), line("  s.at(k, p) += 1;  // v(p) - v(q) = volts", [fixed[2]]), line("  s.at(k, q) -= 1;", [fixed[3]]), line("  s.b[k] += volts;", [["k", "b", "V"]]), line("}")] } },
    "Capacitor": { kind: "c", label: "C", rows: ROWS, rest: {
      law: "current = C \u00b7 (change of the voltage per second) = 0",
      why: "At rest, no voltage changes. So no current flows, and there's nothing to write.",
      code: [line("// Nothing to stamp")] }, time: {
      law: "current from p to q = C/h \u00b7 v(now) " + M + " C/h \u00b7 v(before)",
      why: "In a time step of the length h, it acts like a resistor with the conductance C/h, and a current source that remembers the voltage one step before. v is v(p) " + M + " v(q).",
      code: [line("void stamp_capacitor(System& s, std::size_t p, std::size_t q, double c, double h,"), line("                     double before) {"), line("  stamp_conductance(s, p, q, c / h);", four("C/h")), line("  stamp_current(s, p, q, -c / h * before);", [["p", "b", "C/h\u00b7before"], ["q", "b", M + "C/h\u00b7before"]]), line("}")] } },
    "Coil": { kind: "l", label: "L", rows: WITH, rest: {
      law: "v(p) " + M + " v(q) = L \u00b7 (change of the current per second) = 0",
      why: "At rest, the current doesn't change. So there's no voltage across it: a wire, or a voltage source with 0 V.",
      code: [line("stamp_voltage(s, p, q, k, 0);", fixed.concat([["k", "b", "0"]]))] }, time: {
      law: "v(p) " + M + " v(q) = L/h \u00b7 i(now) " + M + " L/h \u00b7 i(before)",
      why: "The row k is that of a voltage source. But the voltage now depends on the current k itself, and on the current one step before.",
      code: [line("void stamp_inductor(System& s, std::size_t p, std::size_t q, std::size_t k,"), line("                    double l, double h, double before) {"), line("  stamp_voltage(s, p, q, k, -l / h * before);", fixed.concat([["k", "b", M + "L/h\u00b7before"]])), line("  s.at(k, k) -= l / h;", [["k", "k", M + "L/h"]]), line("}")] } },
    "Diode": { kind: "d", label: "", rows: ROWS, both: {
      law: "current \u2248 g \u00b7 (v(p) " + M + " v(q)) + I0",
      why: "Its current is a curve. It's replaced by the straight line that touches the curve at the present voltage v: g is the slope, and I0 is what's left. After solving, it's stamped again at the new voltage, until nothing changes.",
      code: [line("struct Diode {"), line("  double current, g;  // at the voltage v: the current, and its slope"), line("};"), line("void stamp_diode(System& s, std::size_t p, std::size_t q, const Diode& d, double v) {"), line("  stamp_conductance(s, p, q, d.g);", four("g")), line("  stamp_current(s, p, q, d.current - d.g * v);", [["p", "b", M + "I0"], ["q", "b", "I0"]]), line("}")] } },
    "MOSFET": { kind: "m", label: "", rows: ["drain", "gate", "source"], both: {
      law: "current from drain to source \u2248 gm \u00b7 vgs + gds \u00b7 vds + I0",
      why: "It's a curve, too, but with two slopes: gm for the gate voltage vgs, and gds for the drain voltage vds, both measured from the source. The row of the gate stays empty, as no current flows into it.",
      code: [line("void stamp_mosfet(System& s, std::size_t drain, std::size_t gate,"), line("                  std::size_t source, const Mosfet& m, double vgs, double vds) {"), line("  s.at(drain, gate) += m.gm;  // a current at the drain, controlled by the gate", [["drain", "gate", "gm"]]), line("  s.at(drain, source) -= m.gm;", [["drain", "source", M + "gm"]]), line("  s.at(source, gate) -= m.gm;", [["source", "gate", M + "gm"]]), line("  s.at(source, source) += m.gm;", [["source", "source", "gm"]]),
        line("  stamp_conductance(s, drain, source, m.gds);", [["drain", "drain", "gds"], ["source", "source", "gds"], ["drain", "source", M + "gds"], ["source", "drain", M + "gds"]]), line("  stamp_current(s, drain, source, m.current - m.gm * vgs - m.gds * vds);", [["drain", "b", M + "I0"], ["source", "b", "I0"]]), line("}")] } }
  };

  // The symbol, standing upright between its two nodes
  function symbol(k) {
    var L = 126, h = 63, out = "", ink = 'fill="none" stroke="#222" stroke-width="1.7"', names = k.kind === "m" ? ["drain", "source"] : ["p", "q"];
    function wire(d) { out += '<path d="' + d + '" ' + ink + "/>"; }
    if (k.kind === "r") wire("M0,0 H43 l3.3,-7 l6.7,14 l6.7,-14 l6.6,14 l6.7,-14 l6.7,14 l3.3,-7 H" + L);
    if (k.kind === "c") wire("M0,0 H59 M59,-13 V13 M67,-13 V13 M67,0 H" + L);
    if (k.kind === "l") wire("M0,0 H43 a5,6 0 0 1 10,0 a5,6 0 0 1 10,0 a5,6 0 0 1 10,0 a5,6 0 0 1 10,0 H" + L);
    if (k.kind === "d") wire("M0,0 H54 M54,-10 L72,0 L54,10 Z M72,-10 V10 M72,0 H" + L);
    if (k.kind === "v" || k.kind === "i") { wire("M0,0 H46 M80,0 H" + L); out += '<circle cx="63" cy="0" r="17" ' + ink + "/>"; wire(k.kind === "v" ? "M51,0 h8 M55,-4 v8 M72,-4 v8" : "M53,0 h19 m-7,-5 l7,5 l-7,5"); }
    if (k.kind === "m") { wire("M0,0 H" + (h - 14) + " V11 M" + (h - 20) + ",11 H" + (h + 20) + " M" + (h + 14) + ",11 V0 H" + L + " M" + (h - 14) + ",17 H" + (h + 14) + " M" + h + ",17 V42"); out += '<path d="M' + (h + 20) + ',-4.5 l8,4.5 l-8,4.5 Z" fill="#222"/>'; }
    function text(x, y, s, a, c, b) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + a + '" fill="' + c + '"' + (b ? ' font-weight="bold"' : "") + ">" + s + "</text>"; }
    return '<svg viewBox="0 0 220 166" width="220" style="max-width:100%;font:13px Helvetica,Arial,sans-serif" role="img" aria-label="The symbol between its nodes"><g transform="translate(110,20) rotate(90)">' + out + '</g><circle cx="110" cy="20" r="4.5" fill="#2a78d6"/><circle cx="110" cy="146" r="4.5" fill="#2a78d6"/>' +
      '<path d="M104.5,38 h11 l-5.5,9 Z" fill="#eb6834"/>' + text(122, 47, "current", "start", "#a03c12") + text(122, 20, names[0], "start", "#2a78d6", 1) + text(122, 152, names[1], "start", "#2a78d6", 1) + (k.kind === "m" ? '<circle cx="68" cy="83" r="4.5" fill="#2a78d6"/>' + text(58, 87, "gate", "end", "#2a78d6", 1) : text(136, 88, k.label, "start", "#222", 1)) + "</svg>";
  }

  function setup(root) {
    root.textContent = "";
    function add(parent, tag, css) { var e = document.createElement(tag); if (css) e.style.cssText = css; parent.appendChild(e); return e; }
    var CSS = "padding:4px 10px;font-size:14px;border:1px solid #999;border-radius:4px;background:#fff;color:#222;cursor:pointer;white-space:nowrap";
    function button(parent, text, action) { var b = add(parent, "button", CSS); b.type = "button"; b.textContent = text; b.addEventListener("click", action); return b; }
    function mark(b, on) { b.style.background = on ? "#222" : "#fff"; b.style.color = on ? "#fff" : "#222"; b.setAttribute("aria-pressed", on); }
    var ROW = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 8px;font-size:14px";
    var top = add(root, "div", ROW), marks = {}, active = "Resistor", tran = false, at = -1;  // at: the marked line, -1 for none
    Object.keys(KINDS).forEach(function (n) { marks[n] = button(top, n, function () { active = n; at = -1; show(); }); });
    var modes = add(root, "div", ROW); add(modes, "span").textContent = "Analysis:";
    var rest = button(modes, "At rest (DC)", function () { tran = false; at = -1; show(); }), time = button(modes, "In time (tran)", function () { tran = true; at = -1; show(); }), same = add(modes, "span", "color:#666");
    var both = add(root, "div", "display:flex;flex-wrap:wrap;gap:10px;align-items:stretch");
    var picture = add(both, "div", "flex:1 1 230px;min-width:0;border:1px solid #cfd5dd;border-radius:4px;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center;min-height:150px");
    var table = add(both, "div", "flex:2 1 330px;min-width:0;border:1px solid #cfd5dd;border-radius:4px;background:#fff;overflow-x:auto;padding:8px;display:flex;align-items:center");
    var say = add(root, "div", "font-size:14px;margin:8px 0;min-height:5.5em"), low = add(root, "div", ROW);
    var next = button(low, "Next line of code", function () { var c = card().code, k = at; do { ++k; } while (k < c.length && !c[k].cells.length); at = k < c.length ? k : -1; show(); }), whole = button(low, "Show all", function () { at = -1; show(); }), hint = add(low, "span", "color:#666");
    var code = add(root, "div", "font:13px/21px Menlo,Consolas,monospace;border:1px solid #cfd5dd;border-radius:4px;background:#f6f8fa;overflow-x:auto;padding:6px 0;margin:0 0 1em");
    window.addEventListener("resize", show);
    function card() { var k = KINDS[active]; return k.both || (tran ? k.time : k.rest); }

    function show() {
      var k = KINDS[active], c = card(), rows = k.rows, cells = {}, fresh = {}, mos = k.kind === "m";
      Object.keys(marks).forEach(function (n) { mark(marks[n], n === active); }); mark(rest, !tran); mark(time, tran);
      same.textContent = k.both ? "The same stamp in both." : "";
      c.code.forEach(function (l, i) { if (at >= 0 && i > at) return; l.cells.forEach(function (s) { var key = s[0] + "," + s[1]; (cells[key] = cells[key] || []).push(s[2]); if (i === at) fresh[key] = 1; }); });
      picture.innerHTML = symbol(k);
      function td(key) {
        var t = cells[key], text = "";
        if (t) t.forEach(function (v, i) { text += i ? v[0] === M ? " " + M + " " + v.slice(1) : " + " + v : v; });
        return '<td style="min-width:46px;padding:6px 9px;text-align:center;white-space:nowrap;border:1px solid #dde2e8;' + (fresh[key] ? "background:#fde7dc;color:#a03c12;font-weight:bold" : t ? "background:#eef4fc" : "color:#c5cbd3") + '">' + (t ? safe(text) : "0") + "</td>";
      }
      function name(r) { return r === "k" ? "i" : "v(" + r + ")"; }
      var plain = 'style="border:0;background:none;padding:4px 8px;white-space:nowrap;text-align:';
      table.innerHTML = '<table style="font-size:13px;margin:0 auto;border-collapse:collapse;width:auto;display:table"><tbody><tr><td style="border:0"></td>' + rows.map(function (r) { return "<th " + plain + 'center">' + name(r) + "</th>"; }).join("") + '<td style="border:0"></td><th ' + plain + 'center">right side</th></tr>' +
        rows.map(function (r) { return "<tr><th " + plain + 'right">' + (r === "k" ? "row k" : mos ? r : "node " + r) + "</th>" + rows.map(function (q) { return td(r + "," + q); }).join("") + '<td style="border:0;padding:0 5px">=</td>' + td(r + ",b") + "</tr>"; }).join("") + "</tbody></table>";
      say.innerHTML = "<strong>" + safe(c.law) + "</strong><br>" + safe(c.why);
      var steps = c.code.filter(function (l) { return l.cells.length; }).length;
      next.style.display = whole.style.display = steps ? "" : "none"; hint.textContent = steps ? "Or click on a line." : "";
      code.textContent = "";
      var inner = add(code, "div", "display:inline-block;min-width:100%");
      c.code.forEach(function (l, i) {
        var d = add(inner, "div", "white-space:pre;padding:0 12px;border-left:3px solid " + (i === at ? "#eb6834;background:#fde7dc" : "transparent") + (l.cells.length ? ";cursor:pointer" : ""));
        var cut = l.text.indexOf("//"); d.textContent = cut < 0 ? l.text : l.text.slice(0, cut);
        if (cut >= 0) { var note = add(d, "span", "color:#1a7f37;font-style:italic"); note.textContent = l.text.slice(cut); }
        if (l.cells.length) d.addEventListener("click", function () { at = i; show(); });
      });
    }
    root.cards = KINDS; show();
  }
  document.querySelectorAll(".stamp-cards").forEach(setup);
})();
