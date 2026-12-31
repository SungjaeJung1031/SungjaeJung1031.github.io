---
layout: post
topic: probabilistic-models
order: 2
title: "Reading a driving dataset: from files to one map"
nav_title: "Reading nuScenes"
date: 2026-12-31 08:50:00 +0900
blurb: "How to get from the files of nuScenes to radar returns and cars in one coordinate system: the tables, the binary format, the coordinate changes, and a check that proves all of it right."
permalink: /blog/scientific-computing/reading-nuscenes
---

The posts about [Kalman filters](/blog/scientific-computing/kalman-filter-1d) all start with radar returns that lie neatly on a map, next to the cars that reflected them. The dataset doesn't
look like that. It's a folder of numbered files, each written by one sensor that only knows its own point of view. This post covers the way in between, and how to know that no step went wrong.

The dataset is [nuScenes](https://www.nuscenes.org), in its small version *mini*: ten drives of 20 seconds each, recorded in Boston and Singapore. The code is in
[sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion). The scripts that go through the tables are in Python (`tools/`), and the readers in C++ (`include/fusion/radar_file.hpp`, `include/fusion/frames.hpp`).
The tests pass on GCC 13 and Clang 18.

## What we want

These are the returns of standing things from five radars, collected over eight seconds, while the car turns through a parking lot. The points are the same in all three steps, only their coordinates change:

<div class="coordinates" data-src="{{ '/assets/img/content/reading-nuscenes/coordinates.json' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/reading-nuscenes/coordinates.png' | relative_url }}" alt="Radar returns on the ground after eight seconds. They form the rows of a parking lot and lie on many of the annotated parked cars. A black line shows how the own car turned right through it" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/coordinates.js' | relative_url }}" defer></script>

- **Radar**: a cloud without any shape. Every radar measures from its own place and in its own direction, so five views lie on top of each other.
- **Car**: the five views are apart, but still smeared, because the car moved and turned by 103 degrees while they were collected.
- **Ground**: the smear becomes rows of parked cars. "Drive" shows how they build up.

No filter is involved in this. The information was in the files all along.

## The tables

The files don't explain themselves. nuScenes comes with 13 tables in JSON that do. Each row has a **token**, a random string that identifies it, and refers to other rows by their tokens:

<img src="{{ '/assets/img/content/reading-nuscenes/tables.svg' | relative_url }}" alt="Diagram of eight tables. sample_data is in the middle and refers to sample, calibrated_sensor and ego_pose. sample_annotation refers to sample and instance, and instance to category. sample refers to scene" style="width:100%; max-width:760px;" />

- **`sample_data`** is the heart: one row per file. A photo, a radar scan and a lidar scan each get a row, with the path, the time, and where the sensor was.
- **`sample`** is a moment, twice per second, at which people marked all objects. The files closest to it are its **key frames** (`is_key_frame`), one for each of the 12 sensors.
- **`sample_annotation`** is a 3D box around one object at one of those moments. The same car has a new box in each sample, and `instance` ties them together.

Going through it takes a dictionary per table:

```python
def table(name):
    rows = json.loads((root / "v1.0-mini" / f"{name}.json").read_text())
    return {row["token"]: row for row in rows}

samples, poses, mounts = table("sample"), table("ego_pose"), table("calibrated_sensor")

for d in table("sample_data").values():
    pose  = poses[d["ego_pose_token"]]                 # where the car was
    mount = mounts[d["calibrated_sensor_token"]]       # where the sensor is on the car
    when  = d["timestamp"]                             # microseconds
```

Between two samples, the sensors keep measuring. A radar delivers about 13 scans per second, and only two of them are key frames. The rest have no annotations. A tracker needs them all.

## A file with 43 bytes per return

A radar scan is a `.pcd` file, a format for point clouds. It begins with text:

```text
FIELDS x y z dyn_prop id rcs vx vy vx_comp vy_comp is_quality_valid ambig_state ...
SIZE 4 4 4 1 2 4 4 4 4 4 1 1 1 1 1 1 1 1
TYPE F F F I I F F F F F I I I I I I I I
POINTS 125
DATA binary
```

After that come 125 returns with 18 fields each, in binary. The sizes add up to 43 bytes. It's tempting to write a struct with the same fields and read straight into it:

```cpp
struct Natural {
  float x, y, z;
  std::int8_t dyn_prop;
  std::int16_t id;
  float rcs, vx, vy, vx_comp, vy_comp;
  std::int8_t quality, ambig_state, x_rms, y_rms, invalid_state, pdh0, vx_rms, vy_rms;
};
static_assert(sizeof(Natural) == 44);   // not 43
```

<img src="{{ '/assets/img/content/reading-nuscenes/bytes.svg' | relative_url }}" alt="Two rows of bytes. In the file, id starts at byte 13, right after dyn_prop. In the C++ struct there is an unused byte in between, and id starts at byte 14, so everything after it is shifted by one" style="width:100%; max-width:760px;" />

The compiler wants a two-byte number at an even address, and inserts a byte. In the file, there is none. So `x`, `y` and `z` of the first return come out right, which looks like success. But every field after `dyn_prop` is shifted, and the second return
begins one byte late:

| | x of return 1 | x of return 2 |
|---|---|---|
| read into the struct | 7.8 m | 0.000000045 m |
| read field by field | 7.8 m | 8.0 m |

It's safer to take each field from its place in the bytes:

```cpp
template <class T>
T read_at(const char* bytes) {
  T value;
  std::memcpy(&value, bytes, sizeof value);     // (1)
  return value;
}

RadarReturn parse_return(const char* r) {       // (2)
  return {
      read_at<float>(r + 0), read_at<float>(r + 4), read_at<float>(r + 8),   // x, y, z
      read_at<float>(r + 19), read_at<float>(r + 23),                        // vx, vy
      read_at<std::int8_t>(r + 12),                                          // dyn_prop
      read_at<std::int8_t>(r + 36),                                          // ambig_state
      read_at<std::int8_t>(r + 39)};                                         // invalid_state
}
```

1. A cast like `*reinterpret_cast<const float*>(r + 19)` may work on your machine, but it's undefined behavior: there is no `float` object at that place, and the address isn't aligned for one. `memcpy` is allowed, and compilers turn it into a single load.
2. `RadarReturn` is a small struct with the eight fields that a tracker needs. The full `read_radar_file()` also checks that the sizes in the header add up to 43, and that the file has as many returns as it promises.

I compared its output with the Python reader on every tenth key frame file: 17,233 returns, no difference.

**What the fields mean** matters as much as their place:

- `vx` and `vy` aren't the velocity of the car. A radar measures only the speed along the line of sight, and these are its two components. `vx_comp` and `vy_comp` are the same after removing the own motion.
- `ambig_state` says whether that speed is unambiguous (3) or could be another one, a topic of [part 3](/blog/scientific-computing/kalman-filter-five-radars).
- `invalid_state` is 0 for a valid return. But it isn't a yes or no: the [official tools](https://github.com/nutonomy/nuscenes-devkit) list nine other codes that mean "valid, but", for example with a weak signal. In the key frames of mini, 51% of the returns have 0,
  41% have one of those codes, and only 8% are really invalid. Keeping only 0, as those tools and this series do, is a choice, and it costs almost half of the returns.

## From the radar to the ground

A return at `x = 10, y = 0` means "10 m straight ahead of this radar". To put it on the map takes two steps, and both have the same form: turn the point, then move it.

```cpp
struct Point { double x, y, z; };
struct Quaternion { double w, x, y, z; };      // a rotation in space

struct Placement {      // of a sensor on the car, or of the car on the ground
  Point position;
  Quaternion direction;

  Point to_outer(const Point& p) const {
    const Point r = rotate(direction, p);
    return {r.x + position.x, r.y + position.y, r.z + position.z};
  }
};

const Point on_car    = sensor.to_outer(measured);    // calibrated_sensor
const Point on_ground = car.to_outer(on_car);         // ego_pose
```

A **quaternion** describes a rotation with four numbers. You don't need its theory to use it, only two facts. `rotate()` is a short formula with multiplications and additions. And there are two conventions for the order: nuScenes puts `w` first, and many libraries expect it last.

The way back, from the ground to a sensor, does everything in reverse: first move, then turn the other way. That's needed to draw a 3D box into a photo, as in [finding cars in images](/blog/scientific-computing/finding-cars-in-images).

## Everything has its own time

A sample is called a moment, but its files weren't recorded together:

<img src="{{ '/assets/img/content/reading-nuscenes/timing.svg' | relative_url }}" alt="Time of each sensor relative to the lidar. The cameras fire one after the other, from 43 ms before for front left to 0.5 ms before for back left. The radars are spread between 37 ms before and 37 ms after" style="width:100%; max-width:760px;" />

- **The cameras** take their photos one after the other, clockwise, starting at the front left. The lidar is a rotating laser, and [each camera is triggered when the beam passes its middle](https://arxiv.org/pdf/1903.11027). The time of the lidar scan is the end of the rotation.
- **The radars** run on their own clock. The nearest scan is up to 37 ms away.

At 15 m/s, a car moves 0.55 m in 37 ms. That's why every file has its own `ego_pose`, 31,206 of them, and not one per sample.

The annotated boxes exist only twice per second. For the radar scans in between, the scripts draw a straight line from one box to the next, for the position and for the angle. How good is that? I left out every box once and guessed it from its neighbors, for objects faster than 5 m/s:

| | off by |
|---|---|
| keep the previous box | 4.91 m |
| **line between the neighbors** | **0.15 m** |

*Mean over 1,780 boxes. The gap here is one second, twice as long as in real use, so the real error should be smaller.*

## How do you know it's right?

Every step can go wrong without an error message. The picture still shows points, only in the wrong places. Looking at it helps, but there is a better way: the dataset contains a number to check against. Each annotated box
says how many radar returns are inside (`num_radar_pts`).

So: read all files, move all returns to the ground, look into all 18,538 boxes, and count.

```python
local = (ground - box["translation"]) @ rotation(box["rotation"])  # box coordinates
width, length, height = box["size"]
half = np.array([length, width, height]) / 2
inside = np.all(np.abs(local) <= half, axis=1).sum()
```

The result is the same as the dataset's own count **in every single box**, 15,942 returns in total. To see that this isn't luck, here is the same with one mistake at a time:

| | returns in boxes | boxes with the same count |
|---|---|---|
| **all steps right** | **15,942** | **100%** |
| own position taken from the lidar's time | 15,817 | 87% |
| only returns with `invalid_state` 0 | 10,379 | 43% |
| length and width swapped | 6,336 | 23% |
| place of the sensor on the car ignored | 2,466 | 4% |
| quaternion read as x, y, z, w | 587 | 1% |

*The last column covers the boxes that contain at least one return. From `tools/check_frames.py`.*

- **The first mistake is the dangerous one.** One position per sample instead of one per file finds 99% of the returns. The picture looks perfect, and every eighth box is wrong.
- **The second isn't a mistake but a decision.** The dataset counts all returns, valid or not. You only learn that from its documentation, or from a comparison like this.
- **Swapping length and width** is easy, because nuScenes writes the size as width, length, height, while x points along the length.

This kind of check is worth more than any careful reading of the code. If a dataset, a protocol or an old program gives you a number that you can compute yourself, compute it.

## Quick review

**Why can't you read the file straight into a struct?** The compiler may insert padding bytes to align the fields. The file has none, so the fields end up shifted.

**Why `memcpy` and not a cast?** Reading a `float` through a cast pointer is undefined behavior if no `float` lives there or the address isn't aligned. `memcpy` has neither problem and costs nothing extra.

**What do `calibrated_sensor` and `ego_pose` contain?** The place and direction of a sensor on the car, and of the car on the ground at the time of one file. Applied one after the other, they bring a measurement to the map.

**Why does each file need its own position of the car?** The sensors measure at different times, up to 48 ms apart from the lidar here, and the car moves meanwhile.

**How do you get the box of a car at a time without an annotation?** Interpolate between the annotations before and after: a straight line for the position, and the same for the angle.

**How can you test a chain of coordinate changes?** Compute something that the data already contains, such as the number of returns in each box. Then break one step on purpose and see that the check notices.

## Key points

- A dataset is tables that explain files. Follow the tokens from the file to its time, its sensor and its position.
- Read binary records field by field. 43 bytes in the file, 44 in the struct.
- Two placements lead from any sensor to the ground: the sensor on the car, the car on the ground.
- Use the position that belongs to the file, not to the sample. The difference is small enough to be overlooked.
- Check against numbers that the dataset provides: 15,942 of 15,942.

With the data in one place, [part 1](/blog/scientific-computing/kalman-filter-1d) follows a single car with a filter of two numbers.

*The charts, the animation and the numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The charts and the
animation that use that data are shared under the same license. This blog isn't affiliated with or endorsed by Motional.*
