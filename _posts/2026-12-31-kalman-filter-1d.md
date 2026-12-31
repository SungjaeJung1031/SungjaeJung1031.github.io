---
layout: post
topic: probabilistic-models
order: 3
title: "The Kalman filter on real radar data, in one dimension"
nav_title: "Kalman filter in 1D"
date: 2026-12-31 06:00:00 +0900
blurb: "A two-number Kalman filter that follows the car ahead: what predict and update do, how to choose the noise values, and what the filter can't fix, measured on nuScenes radar data."
permalink: /blog/scientific-computing/kalman-filter-1d
---

A radar measures the distance to the car ahead 13 times per second. Every measurement is a little wrong.
How far away is the car really, and is the gap opening or closing? A Kalman filter answers both, and
also says how sure it is. This post builds one with two numbers, in about 50 lines of C++, and runs it
on real radar data.

The code is in [sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion):
`include/fusion/range_filter.hpp` is the filter and `apps/lead_car.cpp` the experiment. The tests use
simulated drives and pass on GCC 13 and Clang 18.

## The data

[nuScenes](https://www.nuscenes.org) is a public dataset recorded by a car with five radars, six cameras
and a lidar. People marked every vehicle with a 3D box, twice per second, which gives a reference to
compare with. I use one drive at night (`scene-1077`), 20 seconds long, and
only the front radar. How to get from its files to positions on a map is the topic of [a post of its own](/blog/scientific-computing/reading-nuscenes). The recording car finishes a left turn behind another car, then follows it and speeds up from 6 to 15 m/s. It scans every 75 ms, 265 scans in total. Each one gives:

- the **range**: the distance to the car, in steps of 0.2 m
- the **range rate**: how fast that distance changes, in m/s, measured from the **Doppler** shift of the
  signal. It comes in steps of about 0.25 m/s. Positive means the car pulls away.

Seen from above, the whole drive looks like this. It plays in real time; pause it or drag the slider to look at a
single scan:

<div class="radar-scene" data-src="{{ '/assets/img/content/kalman-filter-1d/scene.json' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/kalman-filter-1d/scene.svg' | relative_url }}" alt="Bird's-eye view of the radar scans. The own car is on the left, the box of the car ahead about 20 m in front of it. Radar returns are scattered around, one of them inside the box is marked as used, and an arc shows the range estimated by the filter" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/radar-scene.js' | relative_url }}" defer></script>

- **Gray dots**: the other returns the radar marks as valid. Many appear in one scan and are gone in the next.
- **Orange dot**: the return used here. It jumps around on the car, although the car moves smoothly.
- **The first three seconds** are the end of the turn: the own car turns left by 46 degrees. The view turns with it, so the
  ground, marked by the small crosses, seems to rotate the other way, and the car ahead comes in from the left. The range is
  the straight distance to it, in any direction, which is why the scale is drawn as circles.
- **Green line**: where the own car will drive in the next three seconds, from its recorded position. The angle of the front
  wheels is computed from its speed and turn rate. The filter doesn't use any of this. A tracker that estimates positions
  needs it: [part 2](/blog/scientific-computing/kalman-filter-radar) does.
- **Boxes**: the annotations.
- **Blue arc**: where the filter of this post will place the car. It estimates only a distance, so it can't say in which
  direction.

One shortcut to be clear about: a scan contains up to 125 returns from everything around, and I pick the
nearest one inside the annotated box. A real tracker doesn't have that box and must work out by itself which
return belongs to which car. That's a topic of its own, for a later part.

## The idea: average two uncertain answers

Suppose the filter predicts 10 m and the radar says 12 m. Which one is right? Neither is exact, so take
an average, and give more weight to the one you trust more.

"Trust" needs a number. The **standard deviation**, or **sigma**, says how far off a value typically is: if
the errors follow the usual bell curve, about 68% are smaller than one sigma and 95% smaller than two. Its
square is the **variance**, and the formulas use that. For a prediction with variance `P` and a measurement
with variance `R`:

```text
K        = P / (P + R)                          the Kalman gain, between 0 and 1
estimate = prediction + K * (measurement - prediction)
variance = (1 - K) * P
```

- If the prediction is uncertain (large `P`), `K` is close to 1 and the estimate follows the measurement.
- If the measurement is noisy (large `R`), `K` is close to 0 and the estimate stays near the prediction.
- The difference `measurement - prediction` is the **innovation**: the part the filter didn't expect.

<img src="{{ '/assets/img/content/kalman-filter-1d/average.svg' | relative_url }}" alt="A prediction of 10 m with sigma 1 m and a measurement of 12 m with sigma 1 m combine into an estimate of 11 m with sigma 0.71 m, a narrower curve than both" style="width:100%; max-width:760px;" />

The new variance is always smaller than `P`. Even a poor measurement adds some information.

## Two numbers: range and rate

The car moves, so the range alone isn't enough to predict the next one. The filter's **state** has two
numbers: the range and the rate. Their uncertainty needs three:

```cpp
class RangeFilter {
  double range_;        // m
  double rate_ = 0;     // m/s, positive when the car pulls away
  double p_rr_;         // variance of the range, m^2
  double p_rv_ = 0;     // covariance of range and rate, m^2/s
  double p_vv_ = 100;   // variance of the rate, (m/s)^2: a sigma of 10 m/s
  double accel_sigma_;  // how much the rate may change, m/s^2
};
```

The **covariance** `p_rv_` says how the two errors belong together. If it's positive, then an estimate whose
range is too short probably has a rate that is too low as well. This one number is what will let the filter
learn the rate from range measurements. In matrix notation, `p_rr_`, `p_rv_` and `p_vv_` are the matrix `P`.

The filter starts from the first measured range. It knows nothing about the rate, and says so: 0 m/s with a
sigma of 10 m/s.

## Predict

Between two scans, the filter moves its estimate forward by `dt` seconds:

```cpp
void predict(double dt) {
  range_ += rate_ * dt;                                // (1)

  p_rr_ += 2 * dt * p_rv_ + dt * dt * p_vv_;           // (2)
  p_rv_ += dt * p_vv_;

  const double q = accel_sigma_ * accel_sigma_;        // (3)
  p_rr_ += q * dt * dt * dt * dt / 4;
  p_rv_ += q * dt * dt * dt / 2;
  p_vv_ += q * dt * dt;
}
```

1. The **motion model**: the rate stays the same, so the range changes by `rate * dt`.
2. An uncertain rate makes the range more uncertain with time. It also ties the two together: after `dt`
   seconds, an error in the rate has become an error in the range, so the covariance grows.
3. The model isn't quite true, because drivers accelerate and brake. The **process noise** `Q` accounts
   for that. It assumes an unknown acceleration during each step, typically of size `accel_sigma`. An
   acceleration `a` changes the rate by `a * dt` and the range by `a * dt² / 2`, and the three lines are the
   variances and the covariance of those two changes.

Without a measurement, the filter becomes less sure of itself with every step.

## Update

A measured range corrects both numbers:

```cpp
void update_range(double measured, double sigma) {
  const double innovation = measured - range_;
  const double s = p_rr_ + sigma * sigma;              // P + R
  const double k_range = p_rr_ / s;                    // (1)
  const double k_rate = p_rv_ / s;                     // (2)

  range_ += k_range * innovation;
  rate_ += k_rate * innovation;

  p_vv_ -= k_rate * p_rv_;                             // (3)
  p_rv_ *= 1 - k_range;
  p_rr_ *= 1 - k_range;
}
```

1. The gain from the previous section.
2. The gain for the rate uses the covariance. The radar range says nothing about the rate directly, but the
   two errors are tied together, so correcting one also corrects the other.
3. The uncertainty shrinks. The order matters: `p_vv_` needs the old `p_rv_`.

Here is the filter at work on the first radar scans, using the range only. The top shows the car ahead with the radar
return, and right below it, on the same scale, the curves from the first section. The bottom shows the same for the rate.
The first ten updates are in slow motion, the rest in real time. "Next step" goes through them one by one:

<div class="kalman-update" data-src="{{ '/assets/img/content/kalman-filter-1d/update.json' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/kalman-filter-1d/update.png' | relative_url }}" alt="One filter step. The radar return on the car ahead sits right above the orange curve of the measurement. The blue prediction is wider and lies to its left, and the green estimate is close to the measurement and narrower than both. In the lower panel, the rate estimate is narrower than the predicted rate, although no rate was measured" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/kalman-update.js' | relative_url }}" defer></script>

What to look for:

- **Blue becomes wider than the last green**: predicting costs certainty. At first it's a lot, because the rate is unknown.
- **Green lies between blue and orange**, closer to the narrower one, and is narrower than both.
- **The gain falls from 0.91 to 0.19.** At first the filter has nothing to offer and follows the radar. Later it trusts its own
  prediction more, and a single noisy scan hardly moves it.
- **The rate gets narrower too, without an orange curve.** That's `k_rate`: ten range measurements take it from ±10 to
  ±0.35 m/s.

The same by hand, with rounder numbers, shows (2) in detail. The filter starts at 10 m with a sigma of 1 m, and an unknown rate
(sigma 10 m/s). With `accel_sigma` at 0, one second passes, and the radar says 12 m, again with a sigma of
1 m:

| | range | range sigma | rate | covariance |
|---|---|---|---|---|
| start | 10 m | 1 m | 0 m/s | 0 |
| after `predict(1.0)` | 10 m | 10.05 m | 0 m/s | 100 |
| after `update_range(12.0, 1.0)` | 11.98 m | 1.00 m | **1.96 m/s** | 0.98 |

The range went from 10 to about 12 m in one second, and the filter concludes a rate of about 2 m/s, which is
what you would say too. Nobody measured a rate.

`update_rate` does the same with a measured range rate. It's the same code with the roles of `p_rr_` and
`p_vv_` swapped. And the whole filter is a loop: predict to the time of the next scan, update with what it
measured.

## Results: the rate, without measuring it

First, only the range is used. The obvious way to get the rate is to subtract neighboring ranges and divide
by the 75 ms between them. The filter gets the same input:

<img src="{{ '/assets/img/content/kalman-filter-1d/rate.svg' | relative_url }}" alt="Top: rates from differences of neighboring ranges scatter around zero in steps, with outliers beyond 20 m/s. Bottom: the Kalman filter's rate follows the reference from 2 m/s down to about 0, with a short settling phase at the start" style="width:100%; max-width:760px;" />

*Typical (root mean square) error of the rate and spread of the range error against the annotated boxes, after
the first second. `accel_sigma` = 1 m/s², range sigma 0.25 m, rate sigma 0.15 m/s.*

| | rate error | spread of the range error |
|---|---|---|
| range differences | 3.30 m/s | 0.23 m |
| **filter, range only** | **0.24 m/s** | 0.15 m |
| Doppler alone, no filter | 0.14 m/s | 0.23 m |
| **filter, range and Doppler** | **0.13 m/s** | 0.15 m |

- **Differences are useless here.** One 0.2 m step in 75 ms already looks like 2.7 m/s, more than the real
  rate at any time in this drive. When the reflection jumps to another part of the car, they show over
  20 m/s.
- **The filter is 14 times better with the same input**, because it uses all the earlier measurements and not only
  the last two.
- **Doppler is better still**, and the filter adds little to its accuracy. What the filter adds is one consistent
  answer for range and rate, their uncertainty, and a value for any moment in between.

The reference has its own error. It comes from boxes placed by hand twice per second, so differences of 0.01 m/s
between two rows mean nothing.

## Choosing Q and R

The filter needs two kinds of numbers from you.

**R, the measurement noise,** belongs to the sensor. The spread of the range error is 0.23 m, so 0.25 m is a
reasonable sigma. It comes from the data sheet, or from comparing with a reference as here.

**Q, the process noise,** belongs to the world: how much may the rate change that the model doesn't know about?
It's the one you tune:

<img src="{{ '/assets/img/content/kalman-filter-1d/tuning.svg' | relative_url }}" alt="Three panels of the filtered rate against the reference. With 0.1 m/s² it is smooth but lags by seconds. With 1 m/s² it follows closely. With 10 m/s² it jumps with the noise" style="width:100%; max-width:760px;" />

| `accel_sigma` | rate error, range only | |
|---|---|---|
| 0.1 m/s² | 0.49 m/s | trusts its model too much and reacts late |
| **1 m/s²** | **0.24 m/s** | |
| 10 m/s² | 0.53 m/s | trusts every measurement and follows the noise |

What matters is the ratio of the two. Multiply both sigmas by ten and the estimates stay the same, apart from
the start. Only the reported uncertainty grows.

## When the radar sees nothing

Measurements go missing: another car cuts in, or the reflection is too weak. The filter then keeps predicting,
which is called **coasting**. To try it, I throw away all measurements between 2 and 4 seconds:

<img src="{{ '/assets/img/content/kalman-filter-1d/gap.svg' | relative_url }}" alt="Range over the first six seconds. While the radar is ignored between 2 and 4 seconds, the filter continues in a straight line, its two-sigma band widens, and it ends above the ignored radar points. With the first new measurement it returns to them" style="width:100%; max-width:760px;" />

| time | filter | radar | filter's rate |
|---|---|---|---|
| 2.06 s, start of the gap | 16.03 ± 0.06 m | 16.03 m | 1.89 m/s |
| 3.94 s, end of the gap | 19.58 ± 0.48 m | 18.40 m (not used) | 1.89 m/s |
| 4.02 s, first new scan | 18.62 ± 0.19 m | 18.60 m | 0.88 m/s |

Without measurements, the uncertainty grows from 0.06 to 0.48 m. So when the radar comes back, the gain is
large, and a single scan pulls both numbers back to reality.

But the filter was off by 1.18 m, almost 2.5 sigmas. It was **too confident**. The process noise assumes a new, independent
acceleration in every step, so pushes in both directions partly cancel out. In reality, the gap opened more and
more slowly for two seconds in a row, always in the same direction. A sigma is only as good as the model behind it.

## What the filter can't fix

The table above shows the *spread* of the range error. The *average* error tells another story: the radar range
is 0.93 m longer than the distance to the rear of the annotated box, and after filtering it's 0.95 m, or 0.91 m
with Doppler. The reported sigma is 0.05 to 0.11 m.

An offset that stays about the same is a **bias**. A Kalman filter assumes that errors average out to zero. A bias never
does, so the filter treats it as the truth and reports a small uncertainty around the wrong value.

Where does it come from? Seen from above, with the car ahead held still, the returns of all 265 scans show it:

<img src="{{ '/assets/img/content/kalman-filter-1d/on_car.svg' | relative_url }}" alt="The box of the car ahead from above with the 265 used returns. They form a cluster around a line 0.92 m inside the rear face, across the middle of the car. Two are near the rear face and one is 2.6 m inside" style="width:100%; max-width:760px;" />

Random errors would scatter around the rear face. These form a cluster around a line 0.92 m inside the box
(0.93 m above, without the first second), so the radar
isn't imprecise, it consistently reports another place. A late timestamp can't explain it either: the gap
changes by at most about 2 m/s, so 0.92 m would take almost half a second. The offset isn't perfectly constant,
either: it grows from 0.76 m in the first two seconds to 1.09 m in the last four. What remains is that the signal is reflected
by something further inside or under the car, or that the box, the radar's mounting position or its range is slightly off. This data can't
tell which. The remedy is outside the filter: calibrate the sensor, or measure the
bias and add it to the state.

## Is the reported sigma honest?

With real data, the truth isn't known exactly. In a simulation it is, so the test creates 4,000 drives that behave
exactly as the model assumes, and counts how often the true value lies within one reported sigma:

| | within 1 sigma | expected |
|---|---|---|
| range | 68.3% | 68.3% |
| rate | 67.5% | 68.3% |

So the filter's arithmetic is right. If the sigma is wrong on real data, as in the gap above, then the model or the noise values
are to blame. A filter with this property is called **consistent**, and how to check it without knowing the truth is a
topic for a later part.

## Quick review

**What does a Kalman filter do?** It combines a prediction from a motion model with a measurement, each weighted by
its uncertainty, and keeps track of the uncertainty of the result.

**What does the Kalman gain mean?** How much of the innovation to accept: close to 1 when the prediction is uncertain,
close to 0 when the measurement is.

**How can it estimate a rate that nobody measured?** Predicting links the errors of range and rate through the
covariance. A range measurement then corrects both.

**What are Q and R?** `R` is the variance of the measurement noise, a property of the sensor. `Q` is the uncertainty
added by each prediction, because the motion model isn't exact.

**What happens if Q is too small?** The filter trusts its model, reacts late, and reports too little uncertainty. If
it's too large, the estimate follows the measurement noise.

**Does filtering remove a constant sensor offset?** No. It assumes errors that average out to zero. A bias passes
through, and the reported sigma doesn't show it.

## Key points

- Predict adds uncertainty, update removes it. The gain is `P / (P + R)`.
- The covariance is what lets a range measurement correct the rate: 0.24 m/s instead of 3.30 from differences.
- Tune `Q` for the motion, take `R` from the sensor. Their ratio decides how fast the filter reacts.
- Without measurements it can coast, and its sigma grows, but only as realistically as the motion model.
- A bias goes straight through: 0.93 m before the filter, 0.95 m after.

*The charts and numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The charts,
drawings and the animation that use that data are shared under the same license. This blog isn't affiliated with or endorsed by Motional.*
