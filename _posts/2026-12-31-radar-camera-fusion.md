---
layout: post
topic: probabilistic-models
order: 8
title: "Radar and cameras in one Kalman filter"
nav_title: "Radar and cameras"
date: 2026-12-31 09:00:00 +0900
blurb: "A camera knows the direction of a car, a radar its distance and speed. Both in one filter: half as many false tracks, cars keep their number while they pass, and a night scene where it backfires."
permalink: /blog/scientific-computing/radar-camera-fusion
---

The [radar tracker](/blog/scientific-computing/kalman-filter-many-cars) had two habits I didn't like. It followed cars that don't exist. And when an oncoming car passed us, it lost it, and gave it a new number behind us, as if it were
another car. The [camera detector](/blog/scientific-computing/finding-cars-in-images) sees those cars all the way, but can't say how far away they are.

This post puts both into one tracker. The filter hardly changes. What takes thought is what to believe, and whom.

The code is in [sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion): `add_photo()` in `include/fusion/multi_tracker.hpp` is the new part, and `apps/fuse_camera.cpp` the experiment. The tests pass on GCC 13 and Clang 18.

## The result first

The drive from the earlier parts, at night, with oncoming traffic on the right. Above are three of the six cameras, below is the same moment from above. A car has the same number and color everywhere. White boxes have no moving track:

<div class="fused-drive" data-src="{{ '/assets/img/content/radar-camera-fusion/fused.json' | relative_url }}" data-film="{{ '/assets/img/content/radar-camera-fusion/drive.mp4' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/radar-camera-fusion/drive.png' | relative_url }}" alt="Three camera pictures at night with numbered boxes around cars. Below, the same cars from above, with the same numbers, radar returns on them, and thin lines from the own car in the direction in which a camera sees them" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/own-motion.js' | relative_url }}" defer></script>
<script src="{{ '/assets/js/fused-drive.js' | relative_url }}" defer></script>

- **Follow one oncoming car**, for example number 33. It appears in the front camera, moves to the front right one, then to the back right one, and keeps its number.
- **Press "Radar only"** and watch the same cars. Next to us, most tracks end, and new ones begin behind us.
- **The thin lines** are the directions that the cameras report. They pass through the tracks, and say nothing about how far to go along them.
- **Orange circles** are returns whose speed is ambiguous. The radar tracker had to throw them away.

## Two sensors with opposite weaknesses

| | direction | distance | speed |
|---|---|---|---|
| radar | about 1° | **within 1 m** | **measured**, along the line of sight |
| camera | **about 0.3°** far away, 0.3 m for near cars | 15 to 30% off | not measured |

*For the camera, compared with the annotations of the five tuning scenes. The direction is the middle of the box that the network found.*

Where does a camera get a distance at all? The lower edge of the box is where the wheels touch the road. If the road is flat and the camera is 1.5 m above it, the angle downwards gives the distance. But a slope, or another car in front of the wheels, changes it a lot, and it changes in the same way
in the next photo and the one after. So it isn't noise that averages out.

```cpp
struct Sighting {        // one car in one photo
  double direction;      // rad, on the ground, from the camera to the middle of the box
  double half_width;     // rad
  double distance;       // m, from the lower edge of the box: rough
  bool cut;              // the box touches the edge of the photo: middle unknown
};
```

## The filter: almost nothing to do

The [Extended Kalman Filter](/blog/scientific-computing/kalman-filter-radar) of part 2 can already be updated with a range, an angle or a rate, each on its own. A camera is a sensor that has only an angle:

```cpp
void update(CarTracker& filter, const Sighting& s, const RadarPose& camera,
            bool with_distance) const {
  const double range = expected_range(filter.state(), camera).value;
  double sigma = std::hypot(0.006, 0.6 / std::max(range, 3.0));    // (1)
  if (s.cut) sigma = std::max(sigma, s.half_width);                // (2)
  filter.update_angle(s.direction, sigma, camera);
  if (with_distance && !s.cut)
    filter.update_range(s.distance, 0.3 * s.distance, camera);     // (3)
}
```

1. An error of 0.006 rad in the picture, and 0.6 m sideways, because the middle of the box isn't exactly the middle of the car. For a near car, the second one dominates.
2. If the car is cut off by the edge of the photo, its middle can be anywhere in the visible part and beyond, so the sigma is at least half the width of the box.
3. The distance, with a sigma of 30%, is only used if no radar has seen the car for 0.3 s.

`RadarPose` was made for radars, but it only means "where the sensor is and which way it looks". And since every measurement has its own time, the tracker sorts all scans and photos, predicts to the time of the next one, and updates. Six cameras with 12 photos per second and five radars with 13 scans
make about 140 updates per second, and the filter never needs to know which kind comes next.

Pairing works as before too: how surprised would the track be by this sighting? The [Hungarian algorithm](/blog/scientific-computing/kalman-filter-many-cars) finds the best pairs.

## The decisions: a witness

My first version did just that, plus letting photos keep tracks alive. It was **worse than the radar alone**. The score on the tuning scenes fell from 0.49 to 0.35, with almost twice as many false tracks. A camera sees every parked car. A few stray radar returns next to one made a track, and now the camera kept it alive forever.

So I looked at where the false tracks are in the photos. These four all count as "false":

<img src="{{ '/assets/img/content/radar-camera-fusion/ghosts.jpg' | relative_url }}" alt="Four photo details with a yellow box where the radar tracks a car. A brick wall, a closed door, and twice a real car driving ahead that has no annotation" style="width:100%; max-width:760px;" />

Two are a wall and a door. There may be a car behind them, but more likely the signal took a detour: metal and walls reflect radar like a mirror, and the car appears where its mirror image is. Such **ghosts** move like cars, because they are cars, only in the wrong place. The radar can't tell. A camera can: there's no car
on that wall. (The other two are real cars without an annotation. No tracker can score well on those.)

That led to three rules for what the camera is allowed to do, here with the chosen numbers filled in:

```cpp
// A radar also sees cars in reflections. Until it has seen enough, it needs a witness.
if (track.detections < 40 && t - track.photo > 1.0) return false;        // (1)

// An ambiguous return may continue a track, if a camera sees a car there.
if (!d.clear && t - track.photo > 0.3) return kImpossible;               // (2)

// Without radar, report a track for 0.5 s, or 1 s if a camera sees a well-known car.
const bool carried = track.detections >= 20 && t - track.photo < 0.3;    // (3)
if (t - track.radar > (carried ? 1.0 : 0.5)) return false;
```

1. **Witness.** `photo` is the time of the last photo with this car, and `detections` counts the radar returns with a clear speed. With fewer than 40, about three seconds of one radar, a track is only reported if a camera has seen a car there within the last second.
2. **Vouch.** Next to us, the radars often deliver returns with a good position and an unusable speed. Alone, they caused too many mistakes in part 4. With a camera that sees a car in that direction, they are trusted.
3. **Carry.** A well-known car may be missing from the radar a little longer, as long as a camera sees it.

## How good is it?

The same comparison as in part 4: all moving cars within 60 m, twice per second. The numbers in the rules were chosen on five scenes. The other five are only for the result:

| | found | false | double | switches | score | position error |
|---|---|---|---|---|---|---|
| tuning scenes, radar only | 82% | 122 | 61 | 29 | 0.49 | 1.39 m |
| tuning scenes, **with cameras** | 81% | 90 | 30 | 19 | **0.59** | 1.19 m |
| new scenes, radar only | 65% | 117 | 53 | 47 | 0.46 | 1.11 m |
| new scenes, **with cameras** | 64% | **60** | 42 | **19** | **0.53** | **0.97 m** |

*A switch is a car that gets another number. The score is 1 minus all mistakes divided by the number of cars.*

**It doesn't find more cars, but it's right more often.** Half of the false tracks are gone, and the numbers change less than half as often. One confession: I added the third rule after a first look at the new scenes. Its numbers still come from the tuning scenes, and it changes the score there
only from 0.52 to 0.53.

The numbers are best seen car by car. These are the 15 cars that were near for at least five seconds in the drive above:

<img src="{{ '/assets/img/content/radar-camera-fusion/numbers.svg' | relative_url }}" alt="Two charts with a row for each of 15 cars over 20 seconds. With radar only, 11 cars change from a first to a second number, one even to a third, with gaps in between. With cameras, 13 cars keep one number" style="width:100%; max-width:760px;" />

With the radar alone, 4 of the 15 kept one number. With the cameras, it's 13. For anything that plans ahead, that matters more than the score suggests: a car with a new number has no history.

## What each rule is worth

The five new scenes, each time with one thing changed:

| | found | false | switches | score |
|---|---|---|---|---|
| **all rules** | 64% | 60 | 19 | **0.53** |
| directions don't correct the filter | 63% | 73 | 33 | 0.49 |
| no ambiguous returns | 57% | 43 | 24 | 0.48 |
| no witness needed | **69%** | 100 | 25 | **0.53** |
| cars aren't carried | 62% | 57 | 19 | 0.52 |
| cameras may start tracks | 61% | 67 | 21 | 0.50 |

- **The ambiguous returns** bring the most cars. They were in the data all the time. What was missing was a reason to believe them.
- **The directions** improve the position from 1.09 to 0.97 m. A track in the right place is also easier to pair, so fewer cars change their number.
- **Letting a camera start tracks** doesn't help. With a distance that is wrong by 30%, a parked car seems to move, and a new track in the wrong place takes returns away from the right one.

## When the witness is blind

The row "no witness needed" has the same score with more cars. On the tuning scenes, the witness was clearly worth it (0.59 instead of 0.54). Why not here?

All five tuning scenes are by day. Three of the new ones are at night, and there the network finds only half of the cars. In one of them (`scene-1100`), the combined tracker is **worse than the radar alone**: 51% found instead of 65%. Without the witness rule, it's 68%.

A camera that says "I see no car" means something by day. At night, it often only means "I see nothing". My rule treats both the same. It would have to ask how much the camera can see right now, from the brightness, or from how many of the well-known cars it currently finds. And the tuning scenes should have contained a night.
I leave the numbers as they are, because fixing it now with these scenes would make them tuning scenes too.

## And the 79%?

In the previous post, radar or camera found 79% of the cars. The fused tracker finds 64%. The difference is what "found" means. There, a box in a photo was enough. Here, a track must be within 3 m of the car, and a direction alone doesn't give a place. Most of the cars that only the camera sees stay out of reach until something
measures their distance. The [next post](/blog/scientific-computing/better-camera-distances) tries several ways to do that.

## Quick review

**Why combine a radar and a camera?** The camera measures the direction well and the distance badly. For the radar it's the other way round, and it measures speed. They also fail for different reasons.

**How does a Kalman filter take measurements from different sensors?** Each update uses only what that sensor measures, with its own sigma and its own position. The filter predicts to the time of each measurement.

**What is a radar ghost?** A car that appears in the wrong place, because the signal was reflected by a wall or another vehicle on its way.

**Why not use the camera's distance?** It's off by up to 30%, and in the same way in every photo. A Kalman filter assumes errors that average out, and becomes sure of a wrong place.

**When is "not seen" evidence?** Only if the sensor would have seen it. In the dark, a camera that sees nothing proves nothing.

## Key points

- The filter takes a new sensor with one more update. The work is in the rules around it.
- Adding a sensor can make things worse. My first version did.
- Use each sensor for what it's good at: the camera to confirm and to point, the radar to measure.
- New scenes: false tracks from 117 to 60, changed numbers from 47 to 19, with about the same cars found.
- A witness must be able to see. Five tuning scenes by day didn't show that problem.

*The film, photos, charts and numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The film was made from single photos, which were made smaller and put next to each other. It, and the pictures and
charts that use that data, are shared under the same license. This blog isn't affiliated with or endorsed by Motional.*
