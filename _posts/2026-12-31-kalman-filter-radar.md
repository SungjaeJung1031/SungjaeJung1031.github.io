---
layout: post
topic: probabilistic-models
order: 4
title: "Tracking a car with one radar: the Extended Kalman Filter"
nav_title: "Extended Kalman Filter"
date: 2026-12-31 07:00:00 +0900
blurb: "From range, angle and Doppler to position and velocity on the ground, why the measurements need slopes, and what happens when the filter doesn't know that its own car is turning."
permalink: /blog/scientific-computing/kalman-filter-radar
---

[Part 1](/blog/scientific-computing/kalman-filter-1d) followed the car ahead with two numbers: how far away it is, and
how fast that changes. That isn't enough to say *where* it is or *where it's going*. This part tracks its position and
velocity on the ground. Two things are new: the measurements no longer match the state directly, and the radar
itself moves, and turns.

The code is in [sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion): `include/fusion/car_tracker.hpp` is the
filter and `apps/radar_tracker.cpp` the experiment. The tests pass on GCC 13 and Clang 18.

## What the radar measures

The data is the same 20 seconds of [nuScenes](https://www.nuscenes.org) as in part 1: one front radar, 265 scans, and the car
ahead. This time, three measurements are used:

<img src="{{ '/assets/img/content/kalman-filter-radar/geometry.svg' | relative_url }}" alt="The own car on the left, the car ahead to the upper right. Orange marks the range along the line between them, the angle between that line and the direction of the radar, and the range rate, which is only the part of the relative velocity along the line" style="width:100%; max-width:760px;" />

- The **range** is the distance, with a sigma of 0.25 m.
- The **angle** says how far to the left of the radar's own direction the car is, with a sigma of 1°. At 12 m that's 0.2 m
  sideways, and at 100 m it would be 1.7 m.
- The **range rate** from the Doppler shift, with a sigma of 0.15 m/s. It's only the part of the relative velocity that points
  along the line of sight. Motion across that line stays invisible in a single scan.

## The state lives on the ground

The filter estimates four numbers: the position `x`, `y` and the velocity `vx`, `vy` of the car ahead. They are measured **on the
ground**, from a point that doesn't move: the place where the radar was at the first scan.

```cpp
using Vec4 = std::array<double, 4>;   // x, y, vx, vy
using Mat4 = std::array<Vec4, 4>;     // their covariance P
```

On the ground, the motion model of part 1 still fits. A car that isn't accelerating keeps its velocity, so predicting is
the one-dimensional `predict()` twice, once for `x` and `vx` and once for `y` and `vy`, with the same `accel_sigma` of 1 m/s².

The radar moves over that ground. For each scan, the filter gets to know where it is:

```cpp
struct RadarPose {
  double x = 0, y = 0;    // m
  double yaw = 0;         // rad, counterclockwise: where it looks
  double vx = 0, vy = 0;  // m/s
};
```

A real car computes this from its wheel speeds, gyroscope and other sensors. Here the position and yaw come from the dataset,
and the velocity from the last two positions.

## From the state to a measurement

In part 1, the innovation was `measured - range_`. Now the state has no range in it. But from the state, the filter can compute
**which range it expects** to be measured:

```cpp
struct Expected {
  double value;   // the measurement this state would give
  Vec4 slope;     // how much it changes when x, y, vx or vy changes
};

Expected expected_range(const Vec4& s, const RadarPose& radar) {
  const double dx = s[0] - radar.x, dy = s[1] - radar.y;
  const double r = std::hypot(dx, dy);        // the square root of dx² + dy²
  return {r, {dx / r, dy / r, 0, 0}};
}
```

The **slope** answers the second question the filter needs: if the innovation is 1 m, how should that be shared between `x` and
`y`? If the car is straight ahead in `x`, then `dx / r` is 1 and `dy / r` is 0, and only `x` is corrected. At 45°, both are 0.71. The
range says nothing about the velocity, so the last two are 0.

The other two follow the same pattern:

```cpp
Expected expected_angle(const Vec4& s, const RadarPose& radar) {
  const double dx = s[0] - radar.x, dy = s[1] - radar.y;
  const double r2 = dx * dx + dy * dy;
  return {wrap_angle(std::atan2(dy, dx) - radar.yaw),               // (1)
          {-dy / r2, dx / r2, 0, 0}};
}

Expected expected_rate(const Vec4& s, const RadarPose& radar) {
  const double dx = s[0] - radar.x, dy = s[1] - radar.y;
  const double r = std::hypot(dx, dy);
  const double ux = dx / r, uy = dy / r;                            // (2)
  const double wx = s[2] - radar.vx, wy = s[3] - radar.vy;          // (3)
  const double rate = wx * ux + wy * uy;                            // (4)
  return {rate, {(wx - rate * ux) / r, (wy - rate * uy) / r, ux, uy}};
}
```

1. `std::atan2(dy, dx)` is the direction on the ground. Subtracting the yaw gives the angle as the radar sees it. `wrap_angle`
   brings the result between -180° and 180° (`std::remainder(a, 2 * pi)`), because 179° and -179° are 2° apart, not 358°.
2. The direction of the line of sight, as a vector of length 1.
3. The velocity relative to the radar. This is where the own speed goes in.
4. The part of it along the line of sight.

## Why "extended"

A Kalman filter in its basic form needs measurements that are a straight-line function of the state: twice the change, twice the
effect. A square root and an `atan2` aren't. The **Extended Kalman Filter** (EKF) replaces the curve by its tangent at the current
estimate, and that tangent is the `slope`. In matrix notation, it's one row of `H`, the **Jacobian**.

This is fine as long as the estimate is good enough that the curve looks straight nearby. All points at a range of 12 m form a
circle. If the position is uncertain by 0.2 m sideways, the circle is only 2 mm away from its tangent. With 5 m it would
be about 1 m, and the filter could go wrong.

Slopes derived by hand are easy to get wrong, too, and a wrong sign can still give a filter that seems to work. So the test computes
each one a second time, by moving `x`, `y`, `vx` and `vy` a tiny bit and looking at how the expected value changes.

## One update for all three

With the slope, a single function handles any measurement:

```cpp
void correct(double innovation, const Vec4& slope, double sigma) {
  Vec4 ph{};                                                // (1)
  for (int i = 0; i < 4; ++i)
    for (int j = 0; j < 4; ++j) ph[i] += p_[i][j] * slope[j];

  double s = sigma * sigma;                                 // (2)
  for (int i = 0; i < 4; ++i) s += slope[i] * ph[i];

  for (int i = 0; i < 4; ++i) state_[i] += ph[i] / s * innovation;     // (3)
  for (int i = 0; i < 4; ++i)
    for (int j = 0; j < 4; ++j) p_[i][j] -= ph[i] * ph[j] / s;         // (4)
}

void update_range(double measured, double sigma, const RadarPose& radar) {
  const Expected e = expected_range(state_, radar);
  correct(measured - e.value, e.slope, sigma);
}
```

1. How strongly each state variable is tied to the expected measurement (`P` times the slope).
2. The variance of the innovation: `R` plus the uncertainty of the expected value.
3. The gain is `ph[i] / s`. Variables that aren't tied to the measurement aren't changed.
4. The uncertainty shrinks along the direction that was measured.

It's the update of part 1 in general form. With a slope of 1 for the range and 0 for the rate, `ph` is `p_rr_` and `p_rv_`, and the
lines become `update_range` of the `RangeFilter`. A test runs both filters on a car straight ahead and checks that they agree.

The three measurements are applied one after the other. That's allowed because their errors are independent, and it avoids
inverting a matrix. Each removes uncertainty in one direction:

<img src="{{ '/assets/img/content/kalman-filter-radar/corrections.svg' | relative_url }}" alt="Four panels with 95 percent areas. The start is a circle. After the range it is an ellipse, thin along the line of sight. After the angle it is small in both directions. The velocity, after the range rate, is a thin ellipse: known along the line of sight, unknown across it" style="width:100%; max-width:760px;" />

After one scan, the position is known, but only half of the velocity. The other half, across the line of sight, is learned like the rate in
part 1: from how the position changes over several scans.

## The result

Here is the filter on the whole drive. Unlike in part 1, the map keeps its direction and the own car turns on it. The arrows show where the
car ahead would be after 0.6 seconds:

<div class="radar-track" data-src="{{ '/assets/img/content/kalman-filter-radar/track.json' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/kalman-filter-radar/track.png' | relative_url }}" alt="Map view one second into the drive. The own car still points to the lower right, in its turn. The car ahead drives straight to the right. The arrow of the filter on the ground lies on the reference arrow. The dashed arrow of the filter in the own car points 27 degrees to the right of it" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/own-motion.js' | relative_url }}" defer></script>
<script src="{{ '/assets/js/radar-track.js' | relative_url }}" defer></script>

- **The own car** shows its speed, its turn and the angle of its front wheels, as in part 1. The green line is where it will drive in the next three seconds. It turns left
  onto the road of the car ahead and follows it.
- **Orange dots** are the radar measurements, placed on the ground with the pose of the radar. They scatter around the track.
- **The blue line** is the estimated position, with the area that contains the car with 95% probability, if the filter's
  assumptions are right. It's wider than long, because the angle is less precise than the range.
- **The blue arrow** is the estimated velocity. After about half a second it lies on the gray reference.
- **The dashed arrow** belongs to a filter with a mistake, and it's the next topic.

*Error of the position against the middle of the rear face of the annotated box, after the first second: average ± spread.*

| | along the line of sight | across it |
|---|---|---|
| radar alone | 0.93 ± 0.23 m | 0.19 ± 0.30 m |
| **filter** | 0.87 ± **0.16** m | 0.20 ± **0.15** m |

The spread shrinks, by half across the line of sight. The averages stay: they're the bias
[from part 1](/blog/scientific-computing/kalman-filter-1d#what-the-filter-cant-fix), and a second, smaller one in the angle. So the
95% area is honest about the noise, but not about the bias.

## What if the filter ignores the own motion?

It seems simpler to track the car ahead in the coordinates of the own car. That's how the radar reports it, and no pose is needed. The
own speed can be added at the end. The dashed arrow does exactly that.

But while the own car turns left at 27° per second, everything it sees turns to the right. At a distance of 12 m, that's a sideways motion of
5.6 m/s that doesn't exist. The filter can't know that, and reports it as the velocity of the other car:

<img src="{{ '/assets/img/content/kalman-filter-radar/velocity.svg' | relative_url }}" alt="Direction and speed of the car ahead over eight seconds. The filter on the ground matches the reference after half a second. The filter in the own car, with the own speed added, is off by 40 to 10 degrees while the own car turns. With speed and turn added it is off by about 10 degrees, first to one side and then to the other" style="width:100%; max-width:760px;" />

*Typical (root mean square) error of the velocity of the car ahead.*

| | velocity, during the turn (0.5 to 3 s) | direction | velocity, after it | direction |
|---|---|---|---|---|
| **on the ground** | **0.23 m/s** | **0.9°** | 0.37 m/s | 0.7° |
| in the own car, own speed added | 3.85 m/s | 21.9° | 0.46 m/s | 1.4° |
| in the own car, speed and turn added | 1.62 m/s | 9.0° | 0.56 m/s | 1.9° |

- **The car ahead drives straight** the whole time. The filter in the own car sees it cutting to the right, by more than 20°. A system that
  brakes for cars crossing its path would get a wrong answer.
- **Adding the turn at the end helps, but doesn't repair it.** The model says that a car keeps its velocity, and in turning coordinates that
  isn't true for anything, not even for a parked car. So the filter is always late.
- **When driving straight, the mistake hardly shows.** A test on a straight road wouldn't find it.

The rule is to choose coordinates in which the motion model is true, and to bring the own motion into the measurement
instead: into `expected_angle` through the yaw, and into `expected_rate` through the velocity.

## What Doppler adds

Without the range rate, the velocity comes only from how the position changes:

| | velocity error, 0.5 to 3 s | after 3 s |
|---|---|---|
| range and angle | 0.66 m/s | 0.39 m/s |
| range, angle and Doppler | **0.23 m/s** | 0.37 m/s |

It helps most at the beginning. One scan gives half of the velocity right away, while positions need many scans. Later, the filter has
collected enough of them. That matters for a car that has just come into view.

The reference velocity comes from boxes placed by hand twice per second and is itself only good to a few tenths of a m/s. So the
differences after 3 seconds are too small to rank the filters.

## Is the reported uncertainty right?

As in part 1, the test simulates 4,000 drives, now with an own car in a turn, and counts how often the true value lies within one reported
sigma. For an exact filter that's 68.3%:

| `x` | `y` | `vx` | `vy` |
|---|---|---|---|
| 68.7% | 67.5% | 68.3% | 69.3% |

So the tangents instead of the curves cost nothing noticeable here.

## Quick review

**What's the difference between a Kalman filter and an EKF?** The EKF allows measurements (and motion models) that aren't straight-line functions of
the state. It replaces them by their tangent at the current estimate.

**What is the Jacobian used for?** It says how much each state variable changes the expected measurement. The filter needs that to decide how an
innovation is shared between them.

**When does an EKF fail?** When the estimate is so uncertain that the curve isn't close to its tangent, for example after a bad start. It can then
move away from the truth while reporting a small uncertainty.

**Why track on the ground and not relative to the own car?** Because a constant velocity is only constant there. In coordinates that turn, even a parked car
seems to move along a curve.

**What does Doppler measure?** Only the part of the relative velocity along the line of sight. The part across it has to be learned from several
positions.

**Why must angles be wrapped?** The difference between 179° and -179° is 2°. Without wrapping, the innovation is 358° and throws the estimate away.

## Key points

- Compute the measurement you expect from the state. Its slope decides how the innovation is shared.
- Range and angle fix the position, Doppler half of the velocity, and time the other half.
- Track in coordinates where the motion model holds. Ignoring the own turn gave a direction that was wrong by 22° instead of 0.9°.
- Test slopes numerically, and test filters in a turn: on a straight road, this mistake stays hidden.
- The filter halves the noise across the line of sight, and leaves the bias as it is.

*The charts, the animation and the numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The chart and the
animation that use that data are shared under the same license. This blog isn't affiliated with or endorsed by Motional.*
