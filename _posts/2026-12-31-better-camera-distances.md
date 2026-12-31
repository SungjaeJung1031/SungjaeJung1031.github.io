---
layout: post
topic: probabilistic-models
order: 9
title: "Can better camera distances improve radar and camera fusion?"
nav_title: "Better distances"
date: 2026-12-31 11:00:00 +0900
blurb: "The road's tilt, the size of cars, optical flow and two cameras: four ways to measure distance in photos, tested on nuScenes. The error drops from 25% to 9%, the tracker gains little, and that says where to look next."
permalink: /blog/scientific-computing/better-camera-distances
---

In the [previous part](/blog/scientific-computing/radar-camera-fusion), cameras and radars together made fewer mistakes than radars alone, but didn't find more cars. My explanation was that a camera knows the direction of a car and not its distance. From the lower edge of its box and the assumption of
a flat road, the distance was often 25% off.

So the next step seems obvious: measure the distance better. There are several known ways to do it, and this post tries them on the same drives. For each one, I ask two questions. **Is the distance better? And does the tracker get better?** The answers turned out to be quite different.

The code is in [sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion): `include/fusion/car_distance.hpp` has the methods, `apps/better_distance.cpp` runs the tracker with each of them, and `tools/flow_boxes.py` and `tools/two_cameras.py` need OpenCV. The tests pass on GCC 13 and Clang 18.

## The result first

The camera at the back, by day. The lines are the true distances of the cars, the dots what each method says:

<div class="distances" data-src="{{ '/assets/img/content/camera-distances/distances.json' | relative_url }}" data-film="{{ '/assets/img/content/camera-distances/distances.mp4' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/camera-distances/distances.png' | relative_url }}" alt="A photo to the back with two cars behind us. Below, four rows with dots on a scale of distances. With a flat road, the dots are far off. With the tilt of the road, the height of the car, or both, they are close to the true distances" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/distances.js' | relative_url }}" defer></script>

- **Flat road** fails completely in the first half. The road behind us rises by two degrees, and the cars seem to be at the horizon.
- **Tilted road** learns that from the radars. The two cars are tracked by radar, so their distance is known, and it shows how the road is tilted.
- **Height of the car** doesn't need the road at all.

## Four ways

<img src="{{ '/assets/img/content/camera-distances/ways.svg' | relative_url }}" alt="Four sketches. A ray from the camera hits the road, which may rise. A car of 1.55 m height covers a certain angle. A car gets larger as it comes closer. Two cameras half a meter apart look at the same point" style="width:100%; max-width:760px;" />

All of them turn an angle in the photo into meters, and for that, each needs to know one length: the height of the camera, the height of the car, the way the car has moved, or the gap between two cameras.

## 1. Calibration: how is the road tilted?

The previous part used

```text
distance = camera height / tan(angle below the horizon)
```

At 30 m, the wheels are only 2.9° below the horizon. If the road rises by one degree, that angle becomes 1.9°, and the answer is 46 m. Roads do that all the time, and so does the car when it brakes.

But some cars have a known distance, because a radar measures them. For these, the formula can be turned around: which tilt would explain what the camera sees? One such car is noisy, but many of them, one after the other, are a job for the smallest possible Kalman filter, with a single number:

```cpp
class RoadTilt {
 public:
  void predict(double t) {                            // the road may change on the way
    variance_ += 0.01 * 0.01 * (t - t_);
    t_ = t;
  }

  void learn(double down, double camera_height, double range) {      // from the radar
    const double measured = down - std::atan(camera_height / range); // (1)
    const double s = variance_ + 0.012 * 0.012;
    angle_ += variance_ / s * (measured - angle_);
    variance_ *= 1 - variance_ / s;
  }
  // ...
};
```

1. `down` is the angle at which the camera sees the lower edge of the box. The rest is the angle that a flat road would give.

This is the same predict and update as in [part 1](/blog/scientific-computing/kalman-filter-1d). There is one filter for each camera, since the road ahead isn't the road behind. (The repository also ignores outliers and limits the variance.)

A sensor that corrects another one while driving is called **online calibration**. Usually, it's done for the mounting angles of the sensors. Here, it's the road.

## 2. The size of cars

Cars have about the same height, wherever the road goes. I use 1.55 m. So the height of the box in the photo gives the distance as well:

```cpp
// tall is the height of the box, in pixels divided by the focal length
Distance from_height(double tall, int kind) {
  if (kind == kCar) return {1.55 / tall + 1.0, 0.2};   // meters, and the sigma: 20%
  return {3.0 / tall + 1.0, 0.4};                      // buses and trucks differ a lot
}
```

The 1.0 is the way from the visible end of the car to its center. The 1.55 m is a guess that I made before testing. The annotated boxes of cars are 1.65 m high in the middle, and 80% are between 1.5 and 2.0 m, so an SUV comes out too near and a low car too far. Still, that error is a constant part of the distance, while the error of a wrong road grows without limit towards the horizon.

Two estimates with different weaknesses can be averaged, each weighted by its certainty. The code averages the logarithms, because the errors are percentages.

## 3. Optical flow: how fast does it grow?

**Optical flow** is the movement of points between two photos. The usual method (Lucas-Kanade) takes a small window around a point and looks for the shift with which it fits best into the next photo. I follow up to 60 points on each car, and fit a shift and a scale to them. That gives two things:

- **The growth.** A car that comes closer gets larger. Its distance is the closing speed divided by the growth per second. The radar measures the closing speed, so a camera could supply the distance.
- **A bridge.** When the network misses a car in one photo, the flow still knows where the old box went, and can carry it on.

The numbers show the difficulty. At 30 m and 10 m/s, a car grows by 3% from one photo to the next. The measured growth is off by about 1 to 1.5% each time, and a car at the same speed as ours doesn't grow at all.

## 4. Two cameras

With two cameras at a known distance from each other, the same point appears in two directions, and the rays meet at its place. That's how our eyes do it, and it needs no assumption about roads or cars.

nuScenes has six cameras, but they are placed to see everything around the car, not to look at the same things:

<img src="{{ '/assets/img/content/camera-distances/overlap.svg' | relative_url }}" alt="Left: the views of six cameras around the car, with six narrow sectors where two of them overlap. Right: the error grows with the square of the distance, to 5.5 m at 60 m for one pixel, and twice as fast for an angle error of 0.1 degrees" style="width:100%; max-width:760px;" />

- **The views overlap by 6 to 11°** between neighbors. A car there is usually cut off in both photos.
- **The front cameras are 0.5 m apart.** The error grows with the square of the distance, and a tenth of a degree between the cameras is enough for 5 m at 40 m.
- **They don't take their photos together** but about 8 ms after each other, during which a car at 15 m/s moves by 12 cm.

I matched points between neighboring photos (SIFT, a method that describes a point so that it's recognized from another angle) and intersected the rays. **11% of the cars got a distance, with a typical error of 16%.** That's a limit of this car, not of the method. Datasets with two cameras that look ahead in parallel, such as
KITTI, are made for it.

## Is the distance better?

Always the same cars, found by the network in the annotated photos, 8 to 60 m away. "Typical" is the median: half of the errors are smaller. In the second column are only the cars that no radar was tracking:

<img src="{{ '/assets/img/content/camera-distances/errors.svg' | relative_url }}" alt="Bars with median errors. All cars: flat road 25%, tilted road 12%, height of the car 10%, both 9%, true road 7%. Cars without radar: 26%, 23%, 9%, 10%, 9%" style="width:100%; max-width:760px;" />

| new scenes | typical error | within 10% |
|---|---|---|
| flat road | 25% | 24% |
| tilted road | 12% | 45% |
| height of the car | 10% | 50% |
| **tilt and height** | **9%** | **55%** |
| growth in the photos (closing at over 4 m/s) | 23% | 22% |
| two cameras (11% of the cars, all ten scenes) | 16% | 24% |

*For the growth, I used the true closing speed and the mean over half a second, so in practice it would be worse.*

**The second column almost fooled me.** In the first one, the tilt halves the error. But the cars that teach the tilt are also in the test. For cars that no radar tracks, which are the ones that need it, the error only falls from 26 to 23%. If no radar sees a car in that direction, nobody can teach the tilt.
**The method works where it isn't needed.** The simple height of the car works everywhere.

## Is the tracker better?

The same tracker, the same rules, only with other distances. Five new scenes:

| | found | false | switches | score |
|---|---|---|---|---|
| flat road | 64% | 66 | 26 | 0.52 |
| tilted road | 64% | 71 | 25 | 0.52 |
| height of the car | 65% | 56 | 19 | **0.55** |
| **tilt and height** | 65% | 56 | 20 | **0.55** |
| flow: growth used | 64% | 64 | 20 | 0.52 |
| flow: boxes carried on | 64% | 64 | 27 | 0.52 |
| *true height of the road* | 64% | 62 | 27 | 0.52 |

*The previous part had 0.53 with the flat road. The difference is that a box whose lower edge is outside the photo now has no distance. Differences of 0.01 or 0.02 mean nothing here.*

Three times better distances, and the score rises by 0.03. That's a small gain, but a real one: with tilt and height, 8 of all 10 scenes improve, one stays the same, and one gets worse. The last row is the sobering one. **Even with the annotated height of the road, there's nothing to gain.** Why?

**Because the radar already knows.** Most tracks begin with a radar, and then the distance is known within a meter. The camera's distance only counts in the short gaps. I had improved the part of the system that was already covered.

What about the cars that only a camera sees? That's where the distance should matter. So I let cameras start tracks on their own, with the true height of the road:

| true height of the road | found | false | score |
|---|---|---|---|
| cameras only help | 64% | 62 | 0.52 |
| cameras may track alone | **66%** | 130 | 0.49 |

More cars, but twice as many false tracks. An error of 7% is almost 3 m at 40 m. If it changes a little from photo to photo, a parked car seems to drive. A radar sees in a single scan whether something moves. A camera has to conclude it from positions, and for that, 7% isn't good enough.

**So the missing piece isn't the distance. It's knowing what moves.**

## The blind witness, again

The previous part ended with a problem: at night, the cameras miss half of the cars, and my rule took that as evidence that there are none. The idea was to ask how well the cameras see right now. A radar knows some cars for sure. How many of these did a camera see lately?

```cpp
if (track.detections >= 20) {                      // a car that a radar is sure of
  const double seen = t - track.photo < 1.0 ? 1 : 0;
  eyesight_ += 0.02 * (seen - eyesight_);          // a slow average, between 0 and 1
}
```

At the end of the drives, this **eyesight** is between 0.81 and 0.99 in the seven scenes by day, and 0.53, 0.70 and 0.86 in the three at night. Below 0.75, the tracker doesn't ask for a witness anymore. That limit comes from the tuning scenes: it's the range where nothing changes for them.

| with tilt and height | found | false | score |
|---|---|---|---|
| always ask for a witness | 65% | 56 | **0.55** |
| not if the eyesight is below 0.75 | **67%** | 83 | 0.53 |

It helps where I expected it, but only a little: in the night scene that had become worse, the flat road gave 52%, tilt and height give 57%, and with the eyesight it's 59%. But in the parking lot, by day, the false tracks double, from 20 to 40. There, few cars are well known to the radar, and most of them are hidden behind others, so the cameras seem to be blind
although they aren't. Finding more cars costs more false ones, and the score doesn't settle which is better.

## What to try next

From these tests, in the order in which I would try it:

| | what it would bring | what it needs |
|---|---|---|
| **decide what moves** from the photos | cars that only a camera sees | flow of the car compared with the road around it |
| **a network that estimates distance and motion** | both at once | a GPU, the full dataset with 1,000 scenes |
| **use the ambiguous Doppler** instead of dropping it | speed for the cars beside us | testing each possible speed as an own track |
| **a better eyesight**, for each direction | fewer mistakes at night | more night scenes for tuning |
| **two parallel cameras** | distance for everything ahead | another car, or another dataset |

The second one is what research does today. [CRN](https://arxiv.org/abs/2304.00670), for example, lets a network combine photos and radar before anything is detected, and reports results close to those of a lidar. It decides what is a car, where it is and how it moves in one step, instead of one after the other as here.

## Quick review

**How can one camera measure a distance?** It measures an angle, and needs a known length: its own height above the road, the size of the object, or the way it has moved between two photos.

**What is online calibration?** Correcting one sensor with the help of another during the drive. Here, radar distances show how the road is tilted, which the camera needs.

**What is optical flow?** The movement of points from one photo to the next. The growth of an object in it is its closing speed divided by its distance.

**Why does the error of two cameras grow with the square of the distance?** The two directions become almost parallel. The farther the point, the more the place where they meet moves for the same small error of the angle.

**Why did better distances hardly help?** The radar already measures them for almost all tracks. An improvement counts only where the system lacks something.

## Key points

- Measure the part and the whole. The distance became three times better, the tracker by 0.03.
- Try the perfect version first. The annotated road height showed that this path ends early.
- Check a method on the cases that need it. The tilt halved the error for all cars, and did little for those without radar.
- The simplest idea won: all cars are about equally high.
- What's missing is what moves, not where it is.

*The film, charts and numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The film was made from single photos, which were cropped and made smaller. It, and the
charts that use that data, are shared under the same license. This blog isn't affiliated with or endorsed by Motional.*
