// The motion of the own car, from its recorded poses. Shared by the animations of the sensor fusion posts.
// frames[i].t is the time in s, frames[i].own is [x, y, yaw] on the ground, in m and rad.
window.ownMotion = (function () {
  "use strict";
  var WHEELBASE = 2.59, HALF_WINDOW = 0.3, AHEAD = 3, GREEN = "#008a17";

  // Speed in m/s, turn rate in rad/s and the angle of the front wheels that gives this turn.
  function motion(frames, index) {
    var a = index, b = index, t = frames[index].t;
    while (a > 0 && t - frames[a - 1].t <= HALF_WINDOW) --a;
    while (b < frames.length - 1 && frames[b + 1].t - t <= HALF_WINDOW) ++b;
    var p = frames[a], q = frames[b], dt = q.t - p.t;
    if (!(dt > 0)) return { speed: 0, turn: 0, wheel: 0 };
    var d = q.own[2] - p.own[2];
    d = Math.atan2(Math.sin(d), Math.cos(d));
    var speed = Math.hypot(q.own[0] - p.own[0], q.own[1] - p.own[1]) / dt, turn = d / dt;
    return { speed: speed, turn: turn, wheel: Math.atan2(WHEELBASE * turn, speed) };
  }

  // Where the own car will be in the next seconds: points on the ground.
  function path(frames, index) {
    var out = [];
    for (var i = index; i < frames.length && frames[i].t <= frames[index].t + AHEAD; ++i) out.push(frames[i].own);
    return out;
  }

  function describe(m) {
    var degrees = Math.abs(m.turn) * 180 / Math.PI;
    return { speed: m.speed.toFixed(1) + " m/s", turning: degrees >= 2,
             turn: degrees < 2 ? "straight" : "turning " + (m.turn > 0 ? "left " : "right ") + degrees.toFixed(0) + "\u00b0/s" };
  }

  // Draws the path as a dashed line. points are in pixels.
  function drawPath(g, points) {
    if (points.length < 2) return;
    g.beginPath();
    points.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
    g.setLineDash([6, 4]); g.strokeStyle = GREEN; g.lineWidth = 2; g.stroke(); g.setLineDash([]);
  }

  // Draws the front wheels. axle is the middle of the front axle in pixels, yaw the car's direction in the picture.
  // scale is in pixels per meter; larger makes the wheels larger than they are.
  function drawWheels(g, axle, yaw, wheel, scale, larger) {
    var size = scale * (larger || 1);
    [-0.62, 0.62].forEach(function (side) {
      var x = axle[0] - side * scale * Math.sin(yaw), y = axle[1] - side * scale * Math.cos(yaw);
      var dx = 0.34 * size * Math.cos(yaw + wheel), dy = -0.34 * size * Math.sin(yaw + wheel);
      g.beginPath(); g.moveTo(x - dx, y - dy); g.lineTo(x + dx, y + dy);
      g.strokeStyle = "#222"; g.lineWidth = Math.max(0.22 * size, 2); g.stroke();
    });
  }

  // Small crosses every `step` meters, fixed to the ground. view turns ground coordinates into pixels.
  function drawGround(g, own, step, reach, view) {
    var x0 = Math.round(own[0] / step) * step, y0 = Math.round(own[1] / step) * step;
    g.strokeStyle = "#b9bec6"; g.lineWidth = 1;
    for (var x = -reach; x <= reach; x += step) for (var y = -reach; y <= reach; y += step) {
      var p = view([x0 + x, y0 + y]);
      g.beginPath(); g.moveTo(p[0] - 3, p[1]); g.lineTo(p[0] + 3, p[1]); g.moveTo(p[0], p[1] - 3); g.lineTo(p[0], p[1] + 3); g.stroke();
    }
  }

  return { motion: motion, path: path, describe: describe, drawPath: drawPath, drawWheels: drawWheels, drawGround: drawGround };
})();
