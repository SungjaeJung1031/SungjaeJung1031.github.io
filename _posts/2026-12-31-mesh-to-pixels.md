---
layout: post
topic: simulation-graphics
order: 2
title: "From mesh to pixels: a small renderer"
nav_title: "From mesh to pixels"
date: 2026-12-31 15:10:00 +0900
blurb: "How a list of triangles becomes a picture, step by step and without a graphics card: reading an OBJ file, perspective, filling triangles, the depth buffer, light and shadow. With a demo that stops at each step."
permalink: /blog/scientific-computing/mesh-to-pixels
---

The [last post](/blog/scientific-computing/mass-spring-cloth) calculated how a cloth moves. The result was a list of points. This one turns it into a picture, in seven steps:

<div class="pixel-demo" data-simple style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/mesh-to-pixels/steps.png' | relative_url }}" alt="A checkered cloth on a ball, with light and shadow" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/cloth.js' | relative_url }}" defer></script>
<script src="{{ '/assets/js/pixels.js' | relative_url }}" defer></script>

Today, graphics cards do this work, and hide most of it. But the basics fit into about 100 lines. Here I write them once by hand, in C++20, without any library. The code is in [cloth-simulation](https://github.com/SungjaeJung1031/cloth-simulation), next to the cloth.

It starts with the part that I know from work: a mesh, and the file that it comes in.

## A mesh

A **mesh** is a surface made of triangles. It has two lists: the points, and for each triangle, *which* three points it connects.

```cpp
struct Mesh {
  std::vector<Vec3> points;
  std::vector<std::array<std::size_t, 3>> triangles;  // three places in `points`
};
```

`Vec3` is a struct with `x`, `y` and `z`, and the usual operators. The functions `dot`, `cross` and `length` belong to it.

Why not store three points in each triangle? In a cloth, most points belong to six triangles. Here, each is stored once, and if it moves, all six follow. It's also clear which triangles are neighbors, and that will be needed for the light.

## Reading an OBJ file

There are many formats for meshes. **OBJ** is one of the oldest and simplest. It's plain text, and nearly every 3D program can read and write it:

<img src="{{ '/assets/img/content/mesh-to-pixels/obj.svg' | relative_url }}" alt="Left: a text file with four lines v for points and one line f 1 2 3 4. Right: a square with corners 1 to 4, divided into the triangles 1 2 3 and 1 3 4" style="width:100%; max-width:760px;" />

`v` is a point (*vertex*), and `f` a *face*, which lists its points. This looks like ten lines of code. But files come from other programs, and a reader has to expect a few things:

1. **Counting starts at 1**, not at 0.
2. **Negative numbers count from the end.** −1 is the last point so far.
3. **A face can have more than three points.** It's cut into triangles that all share the first point.
4. **A corner can have up to three numbers**, as in `7/3/2`: the point, a place in an image, and a direction. Here, only the first is used.
5. **Files can be wrong.** A number that points to nothing must give an error, and not read some other memory.

```cpp
template <class Number>
Number to_number(std::string_view word) {
  Number value{};
  const char* end = word.data() + word.size();
  const auto [stop, error] = std::from_chars(word.data(), end, value);
  if (error != std::errc{} || stop != end)
    throw std::runtime_error("not a number: '" + std::string(word) + "'");
  return value;
}

// One corner of a face: "7", "7/3", "7//2" or "7/3/2"
std::size_t corner(std::string_view word, std::size_t points) {
  const long i = to_number<long>(word.substr(0, word.find('/')));
  const long n = static_cast<long>(points);
  if (i == 0 || i > n || i < -n)
    throw std::runtime_error("no such point: " + std::to_string(i));
  return static_cast<std::size_t>(i > 0 ? i - 1 : n + i);
}
```

1. `std::from_chars` reads a number from a piece of text. It returns where it stopped, and an error code. If it didn't get to the end of the word, there was something else in it.
2. `corner` turns both ways of counting into a place in the list, starting at 0.
3. The caller knows the line number, and adds it to the message: `line 2: no such point: 7`. With a file of a million lines, that's the difference between a minute and an afternoon.

The [rest of the reader](https://github.com/SungjaeJung1031/cloth-simulation/blob/main/include/cloth/mesh.hpp) goes through the file line by line, and skips what it doesn't know, such as comments and names.

There are two good reasons for `from_chars`. The first is speed. A file with 500,000 triangles (24 MB) takes this long to read, less is better:

| | time |
|---|---:|
| `std::istringstream` for each line | 254 ms |
| `std::from_chars` | **80 ms** |

The second is less obvious: it always expects a point in `0.5`. The older functions, such as `strtod`, follow the settings of the program. If those are German, `0.5` is read as 0, because a decimal number has a comma there. The file is fine, and the mesh collapses, but only on some computers.

## Where does a point land?

Imagine the picture as a window in front of the eye. A line from the eye to the point goes through it somewhere. That's where the point is drawn.

<img src="{{ '/assets/img/content/mesh-to-pixels/project.svg' | relative_url }}" alt="An eye, a picture plane and two sticks of equal height. The lines to the nearer one cross the picture farther apart than those to the distant one" style="width:100%; max-width:760px;" />

Something twice as far away becomes half as large. So **perspective** is just a division by the distance:

```cpp
struct Camera {
  Vec3 eye, right, up, forward;  // the last three: directions of length 1
  double zoom;                   // pixels per meter, one meter away
  int width, height;             // of the picture, in pixels
};

struct Spot {        // where a point lands in the picture
  double x, y;       // in pixels, from the upper left corner
  double closeness;  // 1 / distance
};

Spot project(const Camera& c, const Vec3& p) {
  const Vec3 d = p - c.eye;
  const double closeness = 1 / dot(d, c.forward);
  return {c.width / 2.0 + c.zoom * dot(d, c.right) * closeness,
          c.height / 2.0 - c.zoom * dot(d, c.up) * closeness, closeness};
}
```

1. `d` is the way from the eye to the point. The three `dot` calls split it into how far it goes forward, to the right, and up.
2. Half the width and height are added, so that the middle of the view is in the middle of the picture.
3. The minus is there because pixels are counted from the top, while `up` points up.
4. `closeness` will decide what hides what. A larger value is nearer.

That's enough for the steps **Points** and **Lines**.

## Which pixels belong to a triangle?

A picture has only pixels. For each of them, the question is whether its middle lies inside the triangle. The answer comes from an area:

```cpp
// Twice the area of the triangle a, b, (x, y). The sign says on which side
// of the line from a to b the point (x, y) is.
double side(const Spot& a, const Spot& b, double x, double y) {
  return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
}
```

<img src="{{ '/assets/img/content/mesh-to-pixels/weights.svg' | relative_url }}" alt="Left: a pixel inside a triangle divides it into three smaller ones, one opposite each corner. Right: for a pixel outside, one of the three lies outside, and its area is negative" style="width:100%; max-width:760px;" />

A pixel divides the triangle into three smaller ones. If all three areas have the same sign, it's inside. And the areas are useful for more: divided by the whole area, they are **weights** that add up to 1. The nearer the pixel is to a corner, the larger the weight of that corner. (They are called *barycentric coordinates*.)

```cpp
template <class Pixel>
void fill(const Spot& a, const Spot& b, const Spot& c, int width, int height,
          const Pixel& pixel) {
  const double area = side(a, b, c.x, c.y);
  if (area == 0) return;
  const int left = std::max(0.0, std::floor(std::min({a.x, b.x, c.x})));
  const int right = std::min(width - 1.0, std::max({a.x, b.x, c.x}));
  const int top = std::max(0.0, std::floor(std::min({a.y, b.y, c.y})));
  const int bottom = std::min(height - 1.0, std::max({a.y, b.y, c.y}));
  for (int y = top; y <= bottom; ++y)
    for (int x = left; x <= right; ++x) {
      const double wa = side(b, c, x + 0.5, y + 0.5) / area;
      const double wb = side(c, a, x + 0.5, y + 0.5) / area;
      const double wc = side(a, b, x + 0.5, y + 0.5) / area;
      if (wa >= 0 && wb >= 0 && wc >= 0) pixel(x, y, wa, wb, wc);
    }
}
```

1. Only the rectangle around the triangle is searched, as far as it lies in the picture.
2. `+ 0.5` is the middle of the pixel.
3. After the division by `area`, the weights are positive inside, whichever way round the corners are listed.
4. `pixel` is a function that the caller passes in. It decides what to do with a pixel.

## The depth buffer

Now fill all triangles, one after the other. In the demo below, that's the step **Filled**, and it goes wrong: the ball covers the cloth that lies on it. It comes last in the list, so it's painted over everything.

The first idea is to sort the triangles, and paint the farthest first. That's the **painter's algorithm**, and the demo of the last post does it. It works until triangles overlap in a circle, or pass through each other. It's also easy to get wrong. In my first version, the cloth seemed to go through the ball at its edge. I looked for the mistake in the simulation, but the points were all fine. Only the order of painting was wrong.

The better idea needs no order. For each pixel, remember how close the thing in it is. A new one is painted only if it's closer:

```cpp
if (closeness <= before) return;  // something nearer is there already
before = closeness;
```

`before` is the value of this pixel in the **depth buffer**, a second picture that holds a closeness instead of a color. It starts with 0, infinitely far away. Press **Show the depths** in the demo to see it.

The closeness of a pixel is the weighted mean of the three corners: `wa * a.closeness + wb * b.closeness + wc * c.closeness`. That's why I store 1 / distance, and not the distance. In a picture with perspective, 1 / distance changes evenly from pixel to pixel, and the distance doesn't.

The same is true for everything else that is mixed from the corners, like the place in space. It has to be weighted by the closeness as well:

```cpp
wa *= a.closeness / closeness;  // and the same for wb and wc
```

If this is forgotten, patterns on large triangles look bent. The first PlayStation was famous for it.

## Light

With only flat colors, the cloth looks like a paper cutout. Its shape becomes visible through light. The simplest rule is by Lambert, from the 18th century: a surface is brightest if it faces the lamp, and gets darker the more it turns away.

```cpp
Vec3 shine(const Vec3& color, Vec3 normal, const Vec3& to_eye,
           const Vec3& to_light, bool lit) {
  if (dot(normal, to_eye) < 0) normal = -1 * normal;  // a cloth has two sides
  const double direct =
      lit ? std::max(0.0, dot(unit(normal), unit(to_light))) : 0;
  return (0.4 + 0.6 * direct) * color;
}
```

1. The **normal** is the direction straight out of the surface. `unit` makes a direction 1 long.
2. The `dot` of two such directions is 1 if they are the same, and 0 at a right angle. That's exactly Lambert's rule.
3. 0.4 is a bit of light from everywhere, or the dark side would be black.
4. `lit` says whether the lamp reaches this place. That's for the shadow, later.

Where does the normal come from? A triangle has one, by the cross product of two of its sides. But then each triangle has its own brightness, and all edges show (step **Flat light**). It looks better if each *point* has a normal, the mean of the triangles around it:

```cpp
std::vector<Vec3> normals(const Mesh& mesh) {
  std::vector<Vec3> n(mesh.points.size());
  for (const auto& [a, b, c] : mesh.triangles) {
    const Vec3 across = cross(mesh.points[b] - mesh.points[a],
                              mesh.points[c] - mesh.points[a]);
    n[a] += across;
    n[b] += across;
    n[c] += across;
  }
  for (Vec3& v : n)
    if (length(v) > 0) v = unit(v);
  return n;
}
```

Here the shared points pay off: each triangle simply adds its direction to its three points. The length of `across` is twice the area of the triangle, so large ones count more. That's just right.

Inside a triangle, the normal is mixed with the same weights as everything else (step **Smooth light**):

<img src="{{ '/assets/img/content/mesh-to-pixels/normals.svg' | relative_url }}" alt="An arch of six straight pieces, twice. Left, all normals of a piece are parallel and jump at the corners. Right, they turn evenly along the arch" style="width:100%; max-width:760px;" />

The surface is as angular as before. You can still see it at the outline of the ball. Only the light behaves as if it were round.

## Shadow

Something is in the shadow if the lamp can't see it. And "what can be seen from here" is the question that the depth buffer has answered already.

So the scene is drawn twice. The first time, the camera sits in the lamp, and only the depth buffer is kept. The second time, each pixel is looked up in it. If the lamp sees something closer in that direction, the pixel is in the shadow. This is called **shadow mapping**, and needs almost no new code:

```cpp
bool reaches(const Camera& lamp, const Picture& nearest, const Vec3& place,
             const Vec3& normal) {  // the normal on the side of the lamp
  const Spot s = project(lamp, place + 0.01 * normal);
  if (s.x < 0 || s.y < 0 || s.x >= lamp.width || s.y >= lamp.height) return true;
  const double first = nearest.closeness[nearest.at(int(s.x), int(s.y))];
  return 1 / s.closeness < 1 / first + 0.005;
}
```

1. `nearest` is the picture taken from the lamp. `at(x, y)` is the place of a pixel in its lists.
2. `0.01 * normal` moves the place 1 cm out of the surface, and 0.005 allows 5 mm of difference. The pixels of the two pictures never match exactly. Without this margin, surfaces throw shadows on themselves, in stripes.

And this is what the C++ program makes of the cloth. It has fallen on the ball, was saved as an OBJ file, read again, and drawn:

<img src="{{ '/assets/img/content/mesh-to-pixels/render.png' | relative_url }}" alt="The checkered cloth on the ball, drawn by the C++ program, with soft folds and a sharp shadow on the floor" style="width:100%; max-width:760px;" />

## What does it cost?

Time for one picture of a wavy surface, without shadows, on one core of my cloud machine (GCC, `-O2`):

| triangles | 320 × 200 | 640 × 400 | 1280 × 800 |
|---:|---:|---:|---:|
| 1,800 | 1.4 ms | 5.3 ms | 23 ms |
| 28,800 | 2.8 ms | 7.6 ms | 27 ms |
| 500,000 | 21 ms | 30 ms | 53 ms |

There are two kinds of work. In the first row, nearly all of it is in the pixels: four times as many take four times as long. In the last row, there are more triangles than pixels to fill, and most of the time in the small picture goes into the triangles themselves.

Both kinds are easy to divide. No pixel needs to know about its neighbors. That's why graphics cards have thousands of small processors, and do the same thing in a fraction of the time.

## Go through the steps

The same renderer, in JavaScript. The cloth falls as in the last post.

<div class="pixel-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/mesh-to-pixels/steps.png' | relative_url }}" alt="A checkered cloth on a ball, with light and shadow" style="width:100%; height:auto;" />
</div>

- Compare **3. Filled** with **4. Depth buffer**, and turn the view. In step 3, the ball stays in front from every side, though the cloth lies on top of it. That's the mistake that the depth buffer repairs.
- In **5. Flat light**, go closer to see the triangles. Then press **6. Smooth light**.
- Move the slider to the left, until the picture has only a few hundred pixels. Everything still works, but each pixel gets a single color, whatever is in it. That's also why the edges have steps.

What's missing? Soft edges, reflections, light that bounces from one thing to another, fine threads. Each is a topic of its own. But the way from a file to a picture is complete.

## Quick review

**What is a mesh?** A list of points, and a list of triangles that say which points they connect. Shared points are stored once.

**How does perspective work?** By dividing by the distance. Twice as far away means half as large.

**How do you know whether a pixel is inside a triangle?** It forms three smaller triangles with the corners. If the signs of their areas are the same, it's inside. The areas are also the weights for mixing values.

**What does a depth buffer do?** It stores for each pixel how close its content is. So triangles can be drawn in any order, and the nearest one wins.

**Why do the triangles of a smooth surface not show?** The normals are averaged at the points, and mixed in between. The shape stays angular, but the light changes evenly.

**How does shadow mapping work?** The scene is drawn from the lamp first. Where the lamp sees something closer, there is shadow.

## Key points

- A renderer is two loops: over the triangles, and over the pixels of each.
- Weights from three areas do most of the work: inside or not, depth, place and normal.
- The depth buffer replaces sorting, and gives shadows almost for free.
- A file reader should expect the unexpected, and name the line where it fails.
- `std::from_chars` is fast, and doesn't depend on the language settings.
