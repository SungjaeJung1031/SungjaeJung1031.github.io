---
layout: post
topic: probabilistic-models
order: 7
title: "Finding cars in camera images with a neural network"
nav_title: "Cars in images"
date: 2026-12-31 08:55:00 +0900
blurb: "What a detection network returns and the C++ around it: preparing the photo, reading 8,400 answers, removing doubles. Measured on 2,424 nuScenes photos, and on the cars that the radar tracker missed."
permalink: /blog/scientific-computing/finding-cars-in-images
---

The [radar tracker](/blog/scientific-computing/kalman-filter-many-cars) of this series found 65% of the moving cars. Most of the others gave it too little to work with: ambiguous speeds, or no return at all. A camera doesn't measure
speed, but it sees shapes. This post finds cars in the photos of the same drives, and then asks whether those are the cars that the radars missed.

I don't train a network here. I use a public one, explain what goes in and what comes out, write everything around it in C++, and measure how well it works on roads that it has never seen.

The code is in [sensor-fusion](https://github.com/SungjaeJung1031/sensor-fusion): `include/fusion/car_detector.hpp` prepares the input and reads the output, `apps/find_cars.cpp` runs the network, and `apps/judge_cars.cpp` compares
with the annotations. The tests use made-up photos and answers, and pass on GCC 13 and Clang 18.

## Try it

Eight photos of the front camera. Orange boxes are what the network found. Move the minimum score:

<div class="photo-boxes" data-src="{{ '/assets/img/content/finding-cars/photos.json' | relative_url }}" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/finding-cars/photos.png' | relative_url }}" alt="A street with parked cars on both sides. Orange boxes with scores mark most of the cars, white boxes behind them are the annotations" style="width:100%; max-width:760px;" />
</div>
<script src="{{ '/assets/js/photo-boxes.js' | relative_url }}" defer></script>

- **A low score** finds more cars, and more things that aren't cars. In photo 2, a road sign becomes a car.
- **A high score** leaves only the obvious ones.
- **Red** means that there's no annotation for it. In photo 1, those are real cars in the distance that nobody annotated.
- **"Double boxes: kept"** shows what the network really returns. More about that below.
- **Photos 6 and 7** are from the drive that the radar posts use.

## What the network does

For a computer, a photo is a table of numbers. Nobody has managed to write down rules that say which numbers are a car. So the rules are learned.

A **convolutional network** is a chain of layers. A layer moves small windows, for example 3 x 3 pixels, over the picture. In each window, it multiplies the values with fixed factors, the **weights**, adds them up, and writes the sum into a new picture.
Depending on the weights, that new picture is bright at vertical edges, or at a certain color. The next layer does the same with the pictures of the previous one. That way, edges become corners and outlines, and then wheels and rear windows. On the way, the pictures get smaller,
so a window covers more and more of the scene.

These are real pictures from inside the network, picked by eye:

<img src="{{ '/assets/img/content/finding-cars/layers.jpg' | relative_url }}" alt="Four pictures of the same scene with a van ahead. The first layer shows sharp edges. A middle layer shows blurred outlines of the van and the curb. A deep layer of only 20 by 20 cells is brightest at the van. The final score marks cells on the van and wrongly on a road sign" style="width:100%; max-width:760px;" />

**Training** finds the weights. It starts with random ones and shows the network photos in which people have marked the objects. A formula, the **loss**, says how wrong the answer was, and each weight is changed a little in the direction that makes the loss smaller. Then comes the next photo, and so on, millions of times.

The network here is [YOLOX-s](https://github.com/Megvii-BaseDetection/YOLOX) (Apache 2.0 license), with 83 such layers and 9 million weights. Its authors trained it on [COCO](https://cocodataset.org), a collection of everyday photos with 80 kinds of objects, including cars, trucks and buses. It has never seen nuScenes.

## What goes in

The network expects 640 x 640 pixels. The photos have 1600 x 900. Stretching them would make every car too narrow, so the photo is scaled to 640 x 360, and the rest of the square stays gray:

```cpp
struct View {                          // the part of the photo that the network sees
  int left, top, width, height;
  double scale;                        // network pixels per photo pixel, here 0.4
};

std::vector<float> network_input(const Photo& photo, const View& view, int size) {
  std::vector<float> input(3 * size * size, 114.0f);            // gray
  // for every network pixel (x, y) and every color c:
  //   value = weighted average of the four photo pixels around its place
  input[((2 - c) * size + y) * size + x] = value;               // (1)
}
```

1. The order matters. The file has red, green and blue next to each other for every pixel. This network wants all blue values first, then all green, then all red. With another order, it still returns boxes, only worse ones. There is no error message,
   so look it up in the training code.

The rest is a call to [ONNX Runtime](https://onnxruntime.ai), a library that runs networks stored in the ONNX format.

## What comes out

Not a list of cars. The network divides the picture into cells of 8, 16 and 32 pixels, three grids on top of each other, 8,400 cells together. **Every cell gives an answer**, 85 numbers each: where the box is, how sure it is that there is an object, and 80 numbers for the
kind of object.

```cpp
for (int cell : {8, 16, 32})
  for (int row = 0; row < size / cell; ++row)
    for (int column = 0; column < size / cell; ++column, answer += 85) {
      const float* kinds = answer + 5;
      const int kind = std::max_element(kinds, kinds + 80) - kinds;
      const double score = answer[4] * kinds[kind];                    // (1)
      if (score < min_score) continue;
      if (kind != kCar && kind != kBus && kind != kTruck) continue;

      const double x = (answer[0] + column) * cell;                    // (2)
      const double y = (answer[1] + row) * cell;
      const double w = std::exp(answer[2]) * cell;                     // (3)
      const double h = std::exp(answer[3]) * cell;
      // ... divide by view.scale, and add a box around (x, y) to the list
    }
```

1. "There is an object" times "it's a car". The **score** is between 0 and 1, but it isn't a probability. A score of 0.6 doesn't mean that six of ten such boxes are right. The measurements below show what it's worth.
2. The center is relative to the cell.
3. The size is stored as a logarithm. That way, it can't become negative, and the numbers stay small for both a bus and a distant car.

`kCar`, `kBus` and `kTruck` are the numbers of these kinds in COCO: 2, 5 and 7.

<img src="{{ '/assets/img/content/finding-cars/steps.jpg' | relative_url }}" alt="Three pictures. First the square input with the photo at the top, gray below, and a grid of cells. Second, a part of the photo with 104 boxes, many almost on top of each other. Third, 17 boxes, about one for each car" style="width:100%; max-width:760px;" />

## One car, one box

A car covers many cells, and several of them report it. To clean that up, we need to say when two boxes are the same. The usual measure is the area that both cover, divided by the area that at least one covers. It's called **intersection over union**, or **IoU**:

```cpp
double overlap(const Box& a, const Box& b) {
  const double shared = shared_area(a, b);
  const double all = a.area() + b.area() - shared;
  return all > 0 ? shared / all : 0;    // 1: the same box, 0: they don't touch
}
```

Then the best box stays and removes everything that overlaps it by more than 0.45. The best of the remaining ones does the same, and so on:

```cpp
std::vector<Found> remove_doubles(std::vector<Found> found, double max_overlap = 0.45) {
  std::sort(found.begin(), found.end(),
            [](const Found& a, const Found& b) { return a.score > b.score; });
  std::vector<Found> kept;
  for (const Found& f : found) {
    auto same = [&](const Found& k) { return overlap(k.box, f.box) > max_overlap; };
    if (std::none_of(kept.begin(), kept.end(), same)) kept.push_back(f);
  }
  return kept;
}
```

This is **non-maximum suppression**. `Found` holds the box, the score and the kind. In the photo above, 104 boxes become 17.

It has a weakness: in a row of parked cars, two real cars may overlap by more than 0.45, and then the one behind disappears. You can see it in photo 1 above. With the double boxes kept, 12 of 13 cars are found, and without them 11.

## What to compare with

nuScenes has no boxes in the photos, only 3D boxes on the map. [Reading a driving dataset](/blog/scientific-computing/reading-nuscenes) describes the way from a sensor to the ground. Here it goes backwards, from the ground to the car to the camera, for the eight corners of each box. The last step is new.
A point `(x, y, z)` in camera coordinates, with `z` pointing ahead, appears at the pixel

```text
u = f * x / z + cu
v = f * y / z + cv
```

where `f` is the focal length in pixels (1266 for the front camera), and `(cu, cv)` the middle of the picture. Dividing by `z` is what makes distant things small. The smallest rectangle around the eight corners is then the box to compare with:

<img src="{{ '/assets/img/content/finding-cars/truth.jpg' | relative_url }}" alt="Left: the eight corners of the annotated 3D box drawn into the photo, around a van. Right: the rectangle around these corners in white, and the found box in orange, which is smaller and fits the van tightly" style="width:100%; max-width:760px;" />

- **It's larger than the car.** A car doesn't fill its 3D box, so even a perfect answer doesn't reach an overlap of 1. Usually, a box counts as right from 0.5. I use 0.3 and show both.
- **Not every car is a fair question.** Cars that are less than 40% visible, or lower than 25 pixels, don't count. A box on such a car is neither right nor wrong.
- **No correction for time.** The photo of the front camera is taken 35 ms before the time of the annotation. So I moved the boxes to the time of the photo, and they fitted *worse*: for cars faster than 5 m/s, the median distance between the centers grew from 5.5% to 8.0% of the height of the box. The reason is that the boxes were drawn around lidar points, and the lidar
  passes each camera's view just when the photo is taken. The box is already from that moment, whatever its timestamp says.

## How good is it?

Two numbers describe a detector:

- **Precision**: how many of the boxes are right.
- **Recall**: how many of the cars were found.

The minimum score trades one for the other, so a single pair of them says little. **Average precision (AP)** is the area under the whole curve. 1 would be perfect:

<img src="{{ '/assets/img/content/finding-cars/curve.svg' | relative_url }}" alt="Precision over recall for three detectors. YOLOX-s stays above 95% precision up to a recall of 55%, then falls to 80% precision at 71% recall and 52% at 81%. YOLOX-tiny falls earlier. YOLOX-s on two halves never exceeds 91% precision" style="width:100%; max-width:760px;" />

As in the previous part, five of the ten drives choose the minimum score (0.39, where precision and recall are best together), and the other five give the result. All six cameras count, 2,424 photos in total:

| | annotated cars | precision | recall | AP |
|---|---|---|---|---|
| five scenes for choosing | 3,928 | 83% | 72% | 0.77 |
| **five new scenes** | **3,556** | **92%** | **61%** | **0.76** |
| of these, by day | 1,850 | 94% | 73% | 0.81 |
| of these, at night | 1,706 | 90% | 49% | 0.69 |

With the stricter overlap of 0.5, the AP on the new scenes is 0.58. Much of that difference is the loose rectangle around the 3D box, not the network.

**What it misses** is mostly small. Up to 10 m, it finds 83%, between 20 and 30 m 71%, and beyond 60 m 26%. After scaling, a car that is 40 pixels high in the photo has 16 left. At night, it's half of the cars at all distances together.

**What it gets wrong** is less than it seems. I looked at 40 random "wrong" boxes from the new scenes. As far as I can tell, 38 of them show a car or a part of one: cars that nobody annotated, a second box on the same car, or a box around half of it. Only two were something else, both of them light trails at night.
When the numbers say "wrong", look at the pictures before you improve the network.

## Smaller, or closer?

The obvious ideas are a smaller network, to save time, and a closer look, to find small cars. For the second, I gave the network the left and the right part of the photo separately, as two overlapping squares. Each car then gets 1.8 times as many pixels in both directions:

| | AP | found below 10 m | found beyond 40 m | time per photo |
|---|---|---|---|---|
| YOLOX-tiny (416 x 416) | 0.68 | 83% | 34% | 79 ms |
| **YOLOX-s (640 x 640)** | **0.76** | **83%** | **33%** | **287 ms** |
| YOLOX-s, two halves | 0.70 | 76% | 40% | 2 x 287 ms |

*New scenes, each with its own minimum score. The time is the network alone, on one core of a 2.6 GHz Xeon, mean of 40 photos.*

**The closer look finds more distant cars, but overall it's worse**, for twice the time. One reason is the cut: 15% of its boxes end exactly there. A car on the line is seen as two halves, and each half gets a box that fits nobody. At night, it's worse as well (0.62 instead of 0.69).
I had expected an improvement. It would take more care, such as the whole photo for near cars and the parts only for distant ones.

Six cameras with 12 photos per second need 72 runs per second. On this one core, it's three or four. That's why cars have special hardware for this.

## Does the camera see what the radars missed?

Now to the question from the beginning. These are the 1,151 cases from the [previous part](/blog/scientific-computing/kalman-filter-many-cars): every moving car within 60 m, twice per second, in the five new scenes.

<img src="{{ '/assets/img/content/finding-cars/gaps.svg' | relative_url }}" alt="Stacked bars by what the radars had seen. With 6 or more usable scans, radar has 660, the camera adds 6, 9 are missed. With 1 to 5: 87, 70, 66. Only ambiguous rates: 2, 73, 90. No returns: 0, 5, 44. Seem to stand still: 1, 8, 30" style="width:100%; max-width:760px;" />

| | found |
|---|---|
| radar tracker | 65% |
| cameras | 55% |
| **at least one of them** | **79%** |

**The camera alone is worse than the radars, and still finds 40% of what they miss.** That's the point of having different sensors: they fail for different reasons. The radar tracker needs a clear speed, and doesn't care about darkness. The camera needs light and enough pixels, and doesn't care how fast something moves.

Of the 239 cars that both miss, 138 weren't in any photo well enough to count: hidden behind others, or too small.

But 79% is only a sum of two lists. It isn't a tracker yet. A box in a photo says in which **direction** a car is, very precisely, but not how far away. The radar knows the distance precisely, and the direction less well. Putting both into one filter is the next step, and
[the filter for it](/blog/scientific-computing/kalman-filter-radar) already exists: an angle is one of the things it can be updated with.

## Quick review

**What does a detection network return?** An answer for every cell of a grid: a box, a score for "there is something", and a score for each kind of object. Most cells say no.

**What is IoU?** The area that two boxes share, divided by the area that they cover together. It says how well two boxes agree.

**What does non-maximum suppression do?** It keeps the box with the best score and removes the ones that overlap it, until every object has one box. Objects that really overlap can get lost.

**What's the difference between precision and recall?** Precision asks how many of the boxes are right, recall how many of the cars were found. The minimum score trades one for the other.

**Is the score a probability?** No. It only sorts the boxes. What a certain score is worth must be measured on your own data.

**Why not simply enlarge the photo?** The time grows with the number of pixels. Cutting it into parts keeps the network's input small, but cars at the cuts are seen as halves.

## Key points

- The network is one call. Preparing the input and reading the output is your code, and mistakes there don't raise an error.
- Boxes come in bunches. IoU and non-maximum suppression reduce them to one for each car.
- Measure on new scenes, by day and by night, near and far. One number hides that half of the cars at night are missing.
- Look at the "wrong" boxes: 38 of 40 were cars.
- Radar 65%, camera 55%, together 79%. Different sensors are worth it because they miss different things.

*The photos, charts and numbers are derived from the
[nuScenes dataset](https://www.nuscenes.org) (H. Caesar et al., "nuScenes: A multimodal dataset for autonomous
driving", CVPR 2020), © Motional, used under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
and the [nuScenes terms of use](https://www.nuscenes.org/terms-of-use), for non-commercial purposes. The photos were made smaller, cropped and marked with boxes. They, and the charts
that use that data, are shared under the same license. This blog isn't affiliated with or endorsed by Motional. The network is YOLOX (Z. Ge et al., "YOLOX: Exceeding YOLO Series in 2021"), © Megvii, Apache License 2.0.*
