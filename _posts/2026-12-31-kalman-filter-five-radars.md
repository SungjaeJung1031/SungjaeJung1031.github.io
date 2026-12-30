---
layout: post
topic: probabilistic-models
order: 4
title: "Combining five radars: mounting, timing and wrong Doppler values"
nav_title: "Five radars"
date: 2026-12-31 07:30:00 +0900
blurb: "One oncoming car is handed over from the front radar to the ones at the side and the back. What that takes, and how much each shortcut costs, on nuScenes data."
permalink: /blog/scientific-computing/kalman-filter-five-radars
---

One radar only sees in one direction. A car that drives past leaves its view, and
[the tracker from part 2](/blog/scientific-computing/kalman-filter-radar) can only guess where it went. This part adds the other four radars
of the car. The filter itself hardly changes. The work is in the details around it: where each radar is mounted, when it
measures, which point of the other car it sees, and which of its values to believe.

The code is in [sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion): `include/fusion/car_tracker.hpp` is the filter and
`apps/five_radars.cpp` the experiment. The tests pass on GCC 13 and Clang 18.

## One car, passing by

The drive is the same as in parts 1 and 2 (`scene-1077` of [nuScenes](https://www.nuscenes.org)), but the car is another one. It comes toward us,
passes on the right about 11 m away, and disappears behind. The two cars approach each other at up to 20 m/s. No radar sees it the whole time:

<img src="{{ '/assets/img/content/kalman-filter-five-radars/schedule.svg' | relative_url }}" alt="Top: the front radar sees the car from 0 to 3.2 seconds, the front right radar in a few scans between 2.9 and 4.1 seconds, the back right radar from 4.3 and the back left radar from 4.7 to almost 9 seconds. The front left radar never sees it. Bottom: within a quarter of a second, each radar scans every 75 milliseconds, but at its own times" style="width:100%; max-width:760px;" />

As before, the annotated box decides which radar return belongs to the car, and each scan contributes its nearest one. Returns that the radar itself
classifies as standing still are left out: they belong to the road or to things beside it.

## Where each radar is mounted

The filter wants to know where the radar is on the ground, how it is turned, and how fast it moves. That's the `RadarPose` of part 2. For five radars, it's
computed from the pose of the own car and the fixed place of the radar on it:

```cpp
struct OwnPose {
  double x = 0, y = 0;    // m, on the ground
  double yaw = 0;         // rad
  double vx = 0, vy = 0;  // m/s
  double turn = 0;        // rad/s
};
struct Mount {
  double x = 0, y = 0;    // m, ahead and to the left of the car's reference point
  double yaw = 0;         // rad
};

RadarPose radar_pose(const OwnPose& own, const Mount& mount) {
  const double c = std::cos(own.yaw), s = std::sin(own.yaw);
  const double x = mount.x * c - mount.y * s;                  // (1)
  const double y = mount.x * s + mount.y * c;
  return {own.x + x, own.y + y, own.yaw + mount.yaw,
          own.vx - own.turn * y, own.vy + own.turn * x};       // (2)
}
```

1. The place on the car, turned into the direction in which the car points.
2. When the car turns, its corners move faster than its center. A radar 3 m ahead of the turning point moves sideways at 1.4 m/s in a turn of 27°
   per second. That goes straight into the Doppler value.

These numbers come from a **calibration**, and nuScenes provides them. The front radar sits 3.4 m ahead of the reference point, the back radars 0.6 m
behind it, looking backward.

## When each radar measures

The lower half of the picture shows that the five radars aren't synchronized. They all scan about 13 times per second, but at their own times, up to 75 ms apart.
At a relative speed of 20 m/s, the car moves 1.5 m in that time.

So there is no "one measurement of all radars". Each scan is handled on its own, in the order of time:

```cpp
for (const Scan& z : scans) {                      // sorted by time, all radars mixed
  tracker.predict(z.t - last);                     // a few milliseconds
  last = z.t;
  const RadarPose radar = radar_pose(z.own, z.mount);
  tracker.update_range(z.range, range_sigma, radar);
  tracker.update_angle(z.angle, angle_sigma, radar);
  tracker.update_rate(z.rate, rate_sigma, radar);
}
```

`Scan` holds the time, the measurement, the mount of the radar and the pose of the own car **at that time**. The filter doesn't care which radar it came
from. It needs no list of radars, and a sixth one would change nothing here. That's the reward for working on the ground.

## Which point of the car

In part 1, the radar range had a bias of 0.9 m, because the signal wasn't reflected at the rear face of the box. Now the bias changes its side:

<img src="{{ '/assets/img/content/kalman-filter-five-radars/spot.svg' | relative_url }}" alt="Three drawings of a car from above. When it is ahead, the signal is reflected near its front, beside us near its side, and behind us near its back. The center is always further away from the radar than the reflection" style="width:100%; max-width:760px;" />

From the front, the radar sees the front of the car. From behind, it sees the back. If the filter takes that spot for the position, the car seems to jump by almost 3 m while
it passes. So the filter needs one point that doesn't depend on the view, and the center is the natural choice. On average, the reflection is 1.4 m closer to
the radar than the center, so 1.4 m is added to every range.

It's a rough correction for a car of this size, and not one for a bus. The spot also wanders sideways over the car, by about half a meter. Close by, that is a
large angle, so the sigma of the angle grows there:

```cpp
// 1 degree, and 0.5 m sideways seen as an angle
const double angle_sigma = std::hypot(1.0 * degree, 0.5 / range);
```

## Doppler values that are wrong by 30 m/s

With all that in place, the filter still lost the car. The reason is in the Doppler values:

<img src="{{ '/assets/img/content/kalman-filter-five-radars/doppler.svg' | relative_url }}" alt="Range rate over nine seconds. It goes from about -15 m/s, coming closer, to +20 m/s, moving away. Most measurements lie on the expected line. Ten are off by about 30 m/s, all around the moment of passing, and all of them are marked as ambiguous" style="width:100%; max-width:760px;" />

Ten of 158 values are off by 28 to 33 m/s, always in the direction of the other sign. This is **Doppler ambiguity**. The radar measures speed by how much the
phase of the signal turns between two pulses. A phase is like the hand of a clock: after a full turn, it's back where it was. A speed that turns it too far looks like
a slower one, or like one in the other direction, just as a wheel in a film sometimes seems to turn backward.

There are two ways to deal with it:

- **Ask the radar.** For each return, nuScenes includes a state that says whether the ambiguity was resolved. In this drive, 21 values are marked as uncertain, and all ten wrong
  ones are among them. Range and angle of these returns are still good, so only the rate is skipped.
- **Ask the filter.** It knows which value to expect, and how uncertain it is. If the innovation is more than 4 sigmas, something is wrong, and the value is skipped. That's called a
  **gate**, and it takes one line in `correct()`:

```cpp
// s is the variance of the innovation
if (std::abs(innovation) > gate * std::sqrt(s)) return false;
```

## The result

At the top, the own car stays in the middle of the picture. The crosses on the ground show how it moves, and the green line where it will drive in the next three seconds: it finishes its
left turn and speeds up. The radars that currently see the other car light up. In the middle is the other car from close by. The dots are
where three filters believe its center is:

<div class="five-radars" data-src="{{ '/assets/img/content/kalman-filter-five-radars/passing.json' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/kalman-filter-five-radars/passing.png' | relative_url }}" alt="Five seconds into the drive, the other car has just passed. The two back radars see it. The filter with all radars is on its center, the one with only the front radar is about 2 m off, and the one that believes every Doppler value is 12 m off" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/own-motion.js' | relative_url }}" defer></script>
<script src="{{ '/assets/js/five-radars.js' | relative_url }}" defer></script>

- **Up to 3 seconds**, only the front radar sees the car, and all three filters agree.
- **Between 3 and 4.3 seconds**, hardly anyone sees it. The filters coast.
- **At 4.3 seconds, the back radars take over.** The filter with all radars moves back onto the car within half a second. The one with only the front radar keeps coasting and
  drifts away, to 7 m at the end.
- **The filter that believes every value** jumps with each wrong one, and needs seconds to recover.

The orange dots change their side of the car on the way, from its front to its back. The blue one stays in the middle.

## What each shortcut costs

*Typical (root mean square) error of the center against the annotated box, after the first second. "Skipped" counts the values rejected by the gate.*

| | error | worst | skipped |
|---|---|---|---|
| **all radars** | **0.75 m** | 1.6 m | 3 |
| front radar only | 3.45 m | 7.2 m | 0 |
| every Doppler value believed (no flag, no gate) | 6.35 m | 14.0 m | 0 |
| the places of the radars ignored | 3.00 m | 4.3 m | 113 |
| the reflecting spot taken as the center | 1.48 m | 2.3 m | 50 |
| one time for all radars in a cycle | 1.09 m | 2.1 m | 4 |

One car could be luck. The same program, with the same settings, on three other oncoming cars of this drive:

| | this car | car 2 | car 3 | car 4 |
|---|---|---|---|---|
| **all radars** | **0.75 m** | **1.46 m** | **1.16 m** | **1.87 m** |
| front radar only | 3.45 m | 3.42 m | 1.97 m | 5.20 m |
| every Doppler value believed | 6.35 m | 4.97 m | 4.45 m | 12.79 m |
| places ignored | 3.00 m | 4.37 m | 3.54 m | 4.38 m |
| one time per cycle | 1.09 m | 2.23 m | 1.67 m | 1.88 m |

Using all radars correctly is the best each time, and believing every Doppler value is the worst. But the errors are larger, up to 1.9 m. The settings (the 1.4 m and the sigmas) were chosen on the first car, so its numbers are flattering. For a few of these comparisons, the
difference is also smaller than the error itself, as for the timing of car 4.

**Doppler doesn't help the position here.** Without any Doppler value, the error for the first car is 0.63 m instead of 0.75 m. With several seconds of data, range and angle are enough.
In part 2, it paid off in the first moments of a track.

## When the gate locks the door

A gate has a danger of its own. It assumes that the filter is right and the measurement is wrong. If it's the other way round, the gate rejects the correct values, and the filter stays wrong and gets
no chance to notice.

That happened with car 4, in the version with the gate but without the radar's flag. When the car was right beside us, one return came from an unusual spot, about 3 m away from where the filter's
assumptions put it, and its Doppler value, marked as ambiguous, was off by 5.5 m/s. All three values passed the gate. That single scan moved the estimate by 3 m, and the filter was still sure of itself. From then on it rejected 166 values.
139 of them were right, within 2 m or 2 m/s. At the end it was 10.8 m off. With the flag and no gate, the typical error for this car was 1.41 m.

So the order matters: first use what the sensor knows about its own measurement, and then the gate for the rest. And if a track rejects many values in a row, it's more likely that
the track is wrong than the world. A real tracker then starts over, which is a subject for [the next part](/blog/scientific-computing/kalman-filter-many-cars).

## Quick review

**How do you combine sensors that measure at different times?** Handle each measurement at its own time, in order: predict to that moment, then update. Don't collect them and pretend
that they are simultaneous.

**What does the filter need to know about each radar?** Its place and direction on the car (the calibration), and the pose of the own car at the time of the scan. From that follow the place, direction and velocity
of the radar on the ground.

**Why does the turn rate of the own car matter for Doppler?** A radar away from the turning point moves sideways when the car turns, and Doppler measures the relative velocity.

**What is Doppler ambiguity?** Speed is measured through a phase, which repeats after a full turn. Speeds beyond the limit appear as a wrong value, a fixed amount away.

**What is a gate?** A limit on the innovation, in sigmas of what the filter expects. Beyond it, the measurement is ignored.

**What's the risk of a gate?** If the filter is wrong and sure of itself, the gate keeps out the measurements that would correct it.

## Key points

- Five radars need one filter, not five: turn each measurement into "a radar at this place, at this time".
- Order by time. At 20 m/s, 75 ms are 1.5 m.
- Calibrate. Ignoring where the radars sit cost 3 m.
- Choose a point of the other car that doesn't depend on the view.
- Use the sensor's own quality flags first, then a gate, and watch how often the gate says no.

*The charts, the animation and the numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The charts and the
animation that use that data are shared under the same license. This blog isn't affiliated with or endorsed by Motional.*
