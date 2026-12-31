---
layout: post
topic: probabilistic-models
order: 6
title: "Tracking many cars at once: which return belongs to whom?"
nav_title: "Many cars"
date: 2026-12-31 08:15:00 +0900
blurb: "Without annotations to help, a tracker has to find cars in radar returns, pair them with its tracks, and decide when a track begins and ends. How well that works on ten nuScenes scenes, and where it fails."
permalink: /blog/scientific-computing/kalman-filter-many-cars
---

The first three parts had help. The annotated boxes of the dataset decided which radar return belongs to which car. A tracker on the road doesn't
have that. It gets hundreds of returns from guard rails, parked cars, signs and traffic, and must find the moving cars in them by itself.

This part builds that tracker. The [Extended Kalman Filter](/blog/scientific-computing/kalman-filter-radar) and the handling of
[five radars](/blog/scientific-computing/kalman-filter-five-radars) stay as they are. New are the decisions around them.

The code is in [sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion): `include/fusion/multi_tracker.hpp` is the tracker,
`include/fusion/assignment.hpp` the pairing, and `apps/many_cars.cpp` the comparison with the annotations. The tests pass on GCC 13 and Clang 18.

## The steps

<img src="{{ '/assets/img/content/kalman-filter-many-cars/steps.svg' | relative_url }}" alt="Four views from above of the same moment. First, about 90 radar returns all around the own car. Second, the 16 that move over the ground. Third, these in five groups. Fourth, nine tracks on cars, and five annotated cars without a track" style="width:100%; max-width:760px;" />

For every scan of every radar, the tracker

1. keeps the returns of **moving** things,
2. **groups** returns that come from the same car,
3. **pairs** the groups with the cars it already follows, and updates their filters,
4. **starts** new tracks and **ends** old ones.

## What moves?

The measured range rate contains the motion of the own car. A parked car ahead seems to come closer at our own speed. Subtract that, and what's left is how fast the
thing itself moves along the line of sight:

```cpp
struct Detection {
  double range, angle, rate;
  bool clear;        // the rate is unambiguous (part 3)
  int returns = 1;
};

// RadarPose: the radar's place, direction and velocity on the ground
double ground_speed(const Detection& d, const RadarPose& radar) {
  const double direction = radar.yaw + d.angle;
  return d.rate + radar.vx * std::cos(direction) + radar.vy * std::sin(direction);
}
```

For everything that stands still, the result is zero. The tracker keeps returns above 1 m/s.

The radars in nuScenes make that judgement themselves and mark each return as moving or not. It would be simpler to trust them. But in the scene of parts 1 to 3,
**99% of the returns that the two side radars call moving are slower than 1 m/s over the ground**, counting those with a clear rate. For the front radar, it's 1%. So the tracker asks for both: the radar says that it moves, and
the own calculation agrees.

Returns with an ambiguous rate are left out here, because their speed can't be checked. That will matter later.

## Which returns are one car?

A car often reflects at several places. Returns that are closer than 3.5 m to each other and differ by less than 2 m/s are put into one group, and so are their neighbors, and the neighbors'
neighbors. The nearest return of the group then stands for the car, as in the earlier parts.

The speed matters here. Two cars passing each other can be 2 m apart, but they don't move at the same speed.

## Which group belongs to which car?

Now there are a few tracks and a few detections, and the tracker must pair them. For each possible pair, it asks: if this detection belonged to this track, **how surprised would the filter be?** It
tries the update on a copy of the filter, and adds up the squared innovations, each divided by the variance `s` that the filter expected:

```cpp
double pair_cost(const Track& track, const Detection& d, const RadarPose& radar) const {
  CarTracker copy = track.filter;
  update(copy, d, radar);           // range, angle and rate, as in part 3
  const Fit fit = copy.take_fit();                       // (1)
  if (fit.surprise > max_surprise) return kImpossible;   // (2)
  return fit.surprise + fit.log_volume;                  // (3)
}
```

1. `Fit` holds two sums that `correct()` now collects: `surprise` adds up `innovation² / s`, and `log_volume` adds up `log(s)`.
2. The gate of part 3, now for all three values together. For a right pair, the surprise is above 11.3 only once in a hundred times. (In the repository, a detection without a usable rate has its own limit.) Beyond it, the pair
   is out of the question, and `kImpossible` is a very large number.
3. The second term is there for fairness. An uncertain track expects large variances, so nothing surprises it, and it would grab every detection. `log_volume` is the price for being vague.

The square root of the surprise is known as the **Mahalanobis distance**: a distance measured in sigmas instead of meters.

That gives a table of costs, and each track may get only one detection, and the other way round. The obvious way is to take the cheapest pair, then the cheapest of the rest, and so on. This is called **greedy**, and it can
go wrong:

| | detection A | detection B |
|---|---|---|
| **track 1** | 1 | 2 |
| **track 2** | 2 | 10 |

Greedy takes 1 for track 1, and leaves track 2 with 10: a total of 11. Better would be 2 and 2. The **Hungarian algorithm** finds the pairing with the smallest total. It goes through the tracks one at a time, and when a track wants a taken
detection, it checks whether moving the others is cheaper overall. It's about 50 lines in `assignment.hpp`, and a test compares it with trying out all possibilities in 3,000 random tables.

## When does a track begin and end?

- **Begin**: a detection that nobody claims may be a new car, so it gets a filter. But it may also be noise. The track is **confirmed**, and reported to others, only after 6 detections.
- **End**: a track without detections coasts, as in part 1. After 1 second, it's deleted. An unconfirmed one gets only 0.3 seconds.
- **Merge**: a truck may be too long for one group and get two tracks. If two tracks are closer than 3 m and equally fast, the one with fewer detections goes.

This also answers the question from part 3, of what to do with a filter that has locked itself out. Its detections fail the gate, so nobody claims them, and they start a new track. The old one
gets nothing and disappears.

## The result

The same drive as before, but now with everything that moves:

<div class="many-cars" data-src="{{ '/assets/img/content/kalman-filter-many-cars/many.json' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/kalman-filter-many-cars/many.png' | relative_url }}" alt="View from above, five seconds into the drive. The own car is in the middle. Nine of fourteen moving cars have a track with a number and a line for the velocity. Five are missed, most of them beside and behind the own car" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/own-motion.js' | relative_url }}" defer></script>
<script src="{{ '/assets/js/many-cars.js' | relative_url }}" defer></script>

- **The own car** is in the middle and always points to the right. In its left turn at the beginning, the ground (the small crosses) and everything on it seem to rotate the other way. The green line is
  where it will drive in the next three seconds.
- **Number 2** is the car ahead from parts 1 and 2. It keeps its number for the whole drive.
- **The oncoming cars** get a track ahead of us, lose it while they pass, and get **a new number** behind us. For the tracker, that's another car.
- **The missed cars** (dashed) are mostly beside us and just behind.
- "Hide the annotations" shows what the tracker alone would tell.

## How good is it?

To judge it, each moving car within 60 m of the own car is compared with the tracks, twice per second:

- **found**: there's a track within 3 m (or within the car, if it's longer)
- **false**: a track where nothing is; **double**: a second track on the same car
- **switch**: a car that now has another number than before
- **score**: 1 minus all mistakes (missed, false, double, switches) divided by the number of cars. It's known as MOTA. 1 is perfect, and it can be negative.

In part 3, the settings were chosen on the same data that the result was measured on. This time, I used five of the ten scenes of nuScenes mini to choose the settings, and
**the other five only for the result**. The difference is worth seeing:

| | found | score |
|---|---|---|
| the five scenes used for tuning | 82% | 0.49 |
| **five new scenes** | **65%** | **0.46** |

The position of the found cars is off by 1.1 m on average. The drive above is one of the new scenes (57%, 0.47). The worst is a parking lot where cars roll slowly between people and parked vehicles: 18 of 33 found, but 43
false tracks, and a score of -1.64.

## Which step matters?

The five new scenes again, each time with one thing changed:

| | found | false | double | switches | score |
|---|---|---|---|---|---|
| **all steps** | 65% | 117 | 53 | 47 | **0.46** |
| moving: only the radar's word | 70% | 783 | 71 | 39 | -0.07 |
| no grouping | 65% | 137 | 130 | 56 | 0.37 |
| greedy instead of Hungarian | 65% | 116 | 53 | 47 | 0.46 |
| every detection is a track at once | 74% | 280 | 97 | 75 | 0.34 |
| no merging | 65% | 129 | 72 | 48 | 0.44 |
| deleted after 0.3 s instead of 1 s | 53% | 60 | 31 | 69 | 0.39 |
| deleted after 3 s | 75% | 283 | 65 | 19 | 0.44 |

- **Checking the motion is the most important step.** Without it, there are almost seven times as many false tracks.
- **The Hungarian algorithm makes no difference here.** Cars are several meters apart, so after the gate there is apparently little left to decide. It pays off where things are close together, like in a crowd of people. It costs little,
  so I keep it, but it isn't what makes this tracker work.
- **Everything else is a trade.** Reporting early or holding on longer finds more cars and more ghosts. Which is worse depends on what the tracks are for.

## Why a third is missing

65% isn't much. The distance isn't the reason: up to 20 m, 64% are found, and between 40 and 60 m, 68%. So I sorted the cars by what the radars had seen of them in the last second. A scan is usable if it contains a return on the car
that moves and has a clear rate:

<img src="{{ '/assets/img/content/kalman-filter-many-cars/missed.svg' | relative_url }}" alt="Bars. With 6 or more usable scans, 660 of 675 cars are tracked. With 1 to 5, 87 of 223. With only ambiguous rates, 2 of 165. Without returns, 0 of 49. With only returns that seem to stand still, 1 of 39" style="width:100%; max-width:760px;" />

**With enough data, the tracker finds 98%.** The others never gave it a chance: 165 had only returns with an ambiguous rate, which this tracker throws away. Three out of four of these were beside or behind us. Another 39 gave only returns that seem to stand still. That's what
a car looks like when it moves across the line of sight, because Doppler can't see that.

So a better pairing or a better filter wouldn't help much. More usable data would. The first idea is to use the ambiguous returns after all, since their position is good, but only to continue a track and never to start one:

| | found | false | switches | score, new scenes | score, tuning scenes |
|---|---|---|---|---|---|
| ambiguous returns ignored | 65% | 117 | 47 | 0.46 | 0.49 |
| ambiguous returns used | 69% | 150 | 35 | 0.47 | 0.46 |

More cars and fewer switches, but more false tracks as well. On the scenes for tuning it was slightly worse, so by my own rule it stays off. The real answer to this gap is a sensor that doesn't have this problem, such as a camera or a lidar. That's what
sensor fusion usually means.

## What's still missing

- **Standing cars** are ignored. A car that waits at a red light disappears from this tracker, and a real one can't do that.
- **Turns**: the model assumes a constant velocity. For cars in a sharp turn, it's always a little late.
- **Extended objects**: a bus isn't a point with 1.4 m added to its range.
- **Order**: this program reads the scans from a file, sorted by time. On the road, they can arrive late and out of order.

## Quick review

**What is data association?** Deciding which measurement belongs to which track. In multi-object tracking, that's usually harder than the filtering.

**What is the Mahalanobis distance?** The distance between a measurement and what the filter expects, in units of the expected uncertainty. 2 m is a lot for a sure track and nothing for a vague one.

**What does the Hungarian algorithm do?** It finds the one-to-one pairing with the smallest total cost. Greedy pairing takes the best pair first, and can end with a worse total.

**Why confirm a track only after several detections?** A single detection may be noise. Noise rarely appears several times in a row where a moving car would be.

**What is an identity switch?** A car that gets a new track number, usually after it was lost for a moment.

**Why keep some data out of the tuning?** Settings fit the data on which they were chosen. Only data that had no influence on them shows how well they work elsewhere.

## Key points

- A tracker is a filter plus decisions: what moves, what belongs together, who is who, when to begin and end.
- Check the sensor's judgement when you can. The own motion exposed 99% of the "moving" returns at the sides as standing.
- Measure each step by leaving it out. The famous algorithm made no difference here, and a simple check made the largest.
- Ask why things are missed before improving the algorithm. With enough data, 98% were tracked.
- Tune on some scenes and report others: 82% became 65%.

The next post looks for the missing cars [in the camera images](/blog/scientific-computing/finding-cars-in-images).

This is the end of the radar part of the series: from [two numbers for one car](/blog/scientific-computing/kalman-filter-1d) to a tracker for all of them, with the same predict and update at its core.

*The charts, the animation and the numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The charts and the
animation that use that data are shared under the same license. This blog isn't affiliated with or endorsed by Motional.*
