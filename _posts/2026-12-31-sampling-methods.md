---
layout: post
topic: probabilistic-models
order: 10
title: "Random, Latin hypercube or Sobol: where to put the samples"
nav_title: "Sampling methods"
date: 2026-12-31 12:00:00 +0900
blurb: "Three ways to place the samples of a Monte Carlo estimate, compared on the same integrals in C++. With a demo to try them, the code for each, and the cases where the clever ones bring nothing."
permalink: /blog/scientific-computing/sampling-methods
---

Three methods draw samples from the same distribution. The hill is the **probability density function** of two normally distributed values: the higher it is, the more samples should land there. Watch how each method fills it, one sample at a time.

<div class="sampling-drops" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/sampling-methods/drops.png' | relative_url }}" alt="Three hills side by side with samples falling on them: random, Latin hypercube and Sobol. Below, the same samples from above, and how often each x appears compared with the bell curve. Random samples form clumps, the other two follow the curve closely, and only Sobol samples also fill all cells equally" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/sampling.js' | relative_url }}" defer></script>

Below each hill (on a phone, beside it) are the same samples seen from above. The gray lines cut the plane into 64 cells that are equally likely, so with 256 samples, each should get 4. The bars at the bottom show how often each x appears, and the black line how often it should.

- **Random** leaves gaps in some places and makes clumps in others. Its bars are uneven.
- **Latin hypercube** follows the black line closely, but some cells still get too many samples, and others too few.
- **Sobol** does both: in the end, every cell has exactly 4.

This post explains how each method works, step by step and with its code in C++, and how much the differences matter.

They matter for **Monte Carlo**, which estimates averages that are too hard to calculate with a formula: try many random inputs, and take the mean of the results. It works for almost anything that a program can compute, but slowly. For one more correct digit, it needs a hundred times more samples, if they are random. With 65,536 samples on the integrals below, Sobol is 65,000 times more accurate than random numbers in one case, and only 3 times in another. The [next post](/blog/scientific-computing/importance-sampling) covers importance sampling, for events that hardly ever happen.

The code, with tests, is in [sampling-methods](https://github.com/SungjaeJung1031/sampling-methods).

## From the hill to a square

All three methods first make points in a square, with coordinates between 0 and 1. Each coordinate is then turned into a normal value with the **cumulative distribution function** (CDF). For each x, the CDF says which part of all values lies below it: 0.5 for the middle of the bell, and 0.975 for 1.96, far to the right.

Used backwards, it turns a part into a value: 0.5 becomes 0, and 0.975 becomes 1.96. Numbers spread evenly between 0 and 1 then become normal values, and the same works for other distributions with their own CDF. The section about the Latin hypercube shows it as an animation. Until then, the square is enough.

## Try it: estimating an average

Each dot on the left is one sample: a point in a square, whose two coordinates are the two inputs. The value to estimate is the mean of a function over the square. On the right (on a phone, below), the whole estimate is repeated 100 times with each method. The closer the dots are to the line, the better.

<div class="sampling-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/sampling-methods/demo.png' | relative_url }}" alt="Left: 64 random points in a square with a quarter circle, with gaps and clumps. Right: 100 estimates with each method. Random points spread most, Latin hypercube less, and Sobol least" style="width:100%; height:auto;" />
</div>

Three things to look for:

1. **Random** points form clumps and leave gaps. That isn't a bad generator. It's what independent numbers look like.
2. **Latin hypercube** makes the bars at the edges even, but the square can still have gaps. With **Sum** it's far better than random, with **Pair** no better at all.
3. **Sobol** fills the edges and the square. **Show the cells** draws a grid in which each cell has exactly one point.

## Random points

First, a place to store points of any dimension, and the plain method:

```cpp
// n points with d coordinates each, all between 0 and 1.
struct Points {
  std::size_t n, d;
  std::vector<double> values;  // one point after the other
  Points(std::size_t points, std::size_t dimensions)
      : n(points), d(dimensions), values(points * dimensions) {}
  double* operator[](std::size_t i) { return &values[i * d]; }
  const double* operator[](std::size_t i) const { return &values[i * d]; }
};

using Rng = std::mt19937_64;

// 53 random bits: every result is at least 0 and less than 1.
double uniform(Rng& rng) { return static_cast<double>(rng() >> 11) * 0x1p-53; }

Points random_points(std::size_t n, std::size_t d, Rng& rng) {
  Points p(n, d);
  for (double& v : p.values) v = uniform(rng);
  return p;
}
```

1. `p[i][k]` is coordinate `k` of point `i`. The number of **dimensions** is the number of random inputs. A simulation with ten uncertain values needs points with ten coordinates.
2. `std::mt19937_64` is the standard library's Mersenne Twister, which returns 64 random bits per call. A `double` has room for 53, so the lowest 11 are dropped. `0x1p-53` is 2<sup>-53</sup> written as a hexadecimal number.
3. The standard has `std::uniform_real_distribution` for this, but its results may differ between libraries. This line gives the same numbers everywhere.

The estimate is the mean of the function over all points. Its typical error follows a simple law:

> typical error = σ / √N

N is the number of points, and σ (sigma) is the standard deviation of the function: how much its values vary. For the quarter circle, the function is 1 inside and 0 outside, and σ is 0.41. With 1,024 points that makes 0.013, and I measured 0.014.

The number of dimensions isn't in the formula. That is the strength of Monte Carlo: a regular grid with just 10 steps per axis would need 10 billion points in ten dimensions. The √N is its weakness.

## Latin hypercube: every slice once

A **Latin hypercube** cuts the *probability* into N equal slices, and takes exactly one sample from each. The CDF shows what that means for a normal value:

<div class="sampling-cdf" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/sampling-methods/cdf.png' | relative_url }}" alt="Left: the vertical axis of the cumulative distribution function is cut into 8 equal slices. From each, one sample goes across to the curve and down to the x axis, where the slices are narrow in the middle and wide at the ends. Right: the 8 samples in the plane, one in each column and each row" style="width:100%; height:auto;" />
</div>

1. The vertical axis is the probability from 0 to 1. Each slice has the same height, and a random place in it is chosen.
2. From there, the sample goes across to the curve, and down to its x. Where the curve is steep, in the middle, the slices become narrow on the x axis. At the ends they become wide. Under the bell, each has the same area, so they are equally likely.
3. For a second value y, the same is done with its own slices. Then the slices of x and y are paired **in random order**. In the plane, each column and each row has exactly one sample.

Now switch to **Random**. The way through the CDF is the same, but nothing makes sure that every slice is used. On average, more than a third of them stay empty (with many slices), and others get several samples.

In code, the slicing and shuffling happen in the square, before the CDF:

```cpp
Points latin_hypercube(std::size_t n, std::size_t d, Rng& rng) {
  Points p(n, d);
  std::vector<std::size_t> slice(n);
  std::iota(slice.begin(), slice.end(), std::size_t{0});  // 0, 1, 2, ...
  for (std::size_t k = 0; k < d; ++k) {
    for (std::size_t i = n; i > 1; --i)  // shuffle: a new order for each axis
      std::swap(slice[i - 1], slice[rng() % i]);
    for (std::size_t i = 0; i < n; ++i)  // somewhere within the slice
      p[i][k] = (double(slice[i]) + uniform(rng)) / double(n);
  }
  return p;
}
```

1. `slice` says which slice each point gets. Shuffling it for every axis decides how the axes are combined.
2. Within its slice, the place is random. That's the `+ uniform(rng)`. So each single point is still uniform, and the estimate is right on average.
3. `rng() % i` slightly prefers small numbers, but with 64 bits by far too little to matter.

The name comes from the Latin square, in which every symbol appears once in each row and column. The method was published by [McKay, Beckman and Conover](https://doi.org/10.1080/00401706.1979.10489755) in 1979.

**What it can't do.** It takes care of each axis alone, and leaves the combination to chance. If the inputs act separately, as in x² + y², that's enough. If the effect of one input depends on another, it isn't. The Pair function in the demo is made so that x alone and y alone have no effect on the mean, only both together. There, a Latin hypercube is worth nothing.

## Sobol: every cell once

A **Sobol sequence** isn't random. Each new point goes where there is still room, by a fixed rule. Such sequences are called *low-discrepancy sequences*, and using them is called **quasi-Monte Carlo**. What makes them special can be counted:

<img src="{{ '/assets/img/content/sampling-methods/sobol-cells.svg' | relative_url }}" alt="The same 16 points in a square, three times. Cut into 16 columns, 4 by 4 squares, or 16 rows, each cell holds exactly one point" style="width:100%; max-width:760px;" />

The same holds for 8 × 2 and 2 × 8. A Latin hypercube promises only the first and the last picture.

It works with the binary digits of the coordinates. The first bit decides between the left and right half, the second between the quarters, and so on. On one axis, the points are easy to construct: write the number of the point in binary, and mirror it at the point:

| point | binary | mirrored | coordinate |
|---:|---:|---|---:|
| 0 | 0 | 0.0 | 0 |
| 1 | 1 | 0.1 | 1/2 |
| 2 | 10 | 0.01 | 1/4 |
| 3 | 11 | 0.11 | 3/4 |
| 4 | 100 | 0.001 | 1/8 |

For the other axes, the bits are mixed in different ways, so that the axes also fit together. The mix is given by 32 **direction numbers** per axis. Good ones were found by computer search, and I use the [table by Joe and Kuo](https://web.maths.unsw.edu.au/~fkuo/sobol/). With them, each new point costs one XOR (`^`, which flips selected bits) per coordinate:

```cpp
for (std::size_t k = 0; k < d; ++k) {
  const std::array<std::uint32_t, 32> v = sobol_directions(k);
  std::uint32_t x = 0;
  for (std::size_t i = 0; i < n; ++i) {
    if (i > 0) x ^= v[std::countr_zero(i)];
    p[i][k] = x * 0x1p-32;
  }
}
```

1. `sobol_directions(k)` expands the table's few numbers for axis `k` to all 32. [It's about ten lines](https://github.com/SungjaeJung1031/sampling-methods/blob/main/include/sampling/sobol.hpp).
2. `x` holds the coordinate as 32 bits after the point. `0x1p-32` is 2<sup>-32</sup>, and turns it into a number between 0 and 1.
3. `std::countr_zero(i)` counts the zeros at the right end of `i`. It selects which direction number to use. This visits the points in a slightly different order than the table above (called Gray code), but the first 2, 4, 8, 16, … are the same set.

I compared the first 4,096 points in 32 dimensions with those from SciPy, and they agree.

### Shaking without breaking

Pure Sobol points have two problems. The result is always the same, so nothing shows how wrong it may be. And the first point is exactly (0, 0, …), which is often a special place. With normal values, for example, it means minus infinity.

**Scrambling** solves both. Swap the left and right half of an axis, or don't, by chance. Then do the same within each half, within each quarter, and so on. Every cell still has its one point, but now the points are random:

```cpp
std::uint32_t scramble(std::uint32_t x, std::uint32_t seed) {
  x = reverse_bits(x);
  x += seed;
  x ^= x * 0x6c50b47cu;
  x ^= x * 0xb82f1e52u;
  x ^= x * 0xc7afe638u;
  x ^= x * 0x8d22f6e6u;
  return reverse_bits(x);
}
```

1. The rule to keep: whether a bit is flipped may depend only on the bits that stand for *larger* parts of the axis. So the halves decide about the quarters, and never the other way round.
2. Addition and multiplication carry only to the left, to higher bits. After `reverse_bits` (which mirrors the 32 bits), the largest part of the axis is the lowest bit. So arithmetic does just what the rule asks for.
3. The four constants are even, so a bit never changes itself. They come from [Burley's paper](https://jcgt.org/published/0009/04/01/), which describes this short version of a method by Owen.
4. Each axis gets its own `seed`. In the repo, a last random number fills the digits below the 32 bits.

From here on, Sobol means scrambled Sobol.

## Which one is best?

I estimated each integral with 16 to 65,536 points, and repeated everything 200 times with new random numbers:

- **Sum:** the mean of x₁² + x₂² + … + x₁₀². Each input acts alone.
- **Pair:** the function from above. Only the combination of two inputs counts.
- **Circle:** the part of a square inside a quarter circle. The function jumps from 1 to 0.
- **Ball:** the same in 6 dimensions.

<img src="{{ '/assets/img/content/sampling-methods/convergence.svg' | relative_url }}" alt="Four charts of error against the number of points. Sum: Latin hypercube and Sobol fall together, far below random. Pair: only Sobol falls fast. Circle: Sobol falls faster, Latin hypercube is a little below random. Ball: Sobol is a little better than both" style="width:100%; max-width:760px;" />

Typical error with 1,024 points (lower is better):

| | random | Latin hypercube | Sobol |
|---|---:|---:|---:|
| Sum, 10 dimensions | 0.030 | **0.00003** | **0.00003** |
| Pair, 2 dimensions | 0.033 | 0.030 | **0.0003** |
| Circle, 2 dimensions | 0.014 | 0.007 | **0.002** |
| Ball, 6 dimensions | 0.008 | 0.007 | **0.004** |

What the charts show:

1. **Sobol was never worse than random.** But its lead goes from a factor of 1,000 down to 2.
2. **Smooth functions gain most.** For Sum and Pair, 64 times more points make the Sobol error about 500 times smaller. For random points it's always 8 times, the root of 64.
3. **Jumps cost.** For the circle, 64 times more points make it only 25 times smaller. All that counts are the points near the edge, and there the even spacing helps less.
4. **Dimensions cost.** In six of them, the edge of the ball is a large surface. Sobol remains better, but it comes close to the pace of random points.

A useful way to read such numbers: how many random points would be as good? For the ball with 65,536 points, Sobol saves a factor of 9. For the circle, it's 240.

### Between the extremes

Most functions have parts of both kinds: effects of single inputs, and effects of combinations. I also tested a product, (1 + 0.8·(x₁ − ½)) · (1 + 0.8·(x₂ − ½)) · …, with ten factors. The variance of a function can be split into these parts, and here 78% comes from the single inputs. A Latin hypercube [removes just that part](https://doi.org/10.1080/00401706.1987.10488205). What's left is 22% of the variance, so the error should become √0.22 = 0.47 times as large. In 4,000 repetitions, I measured 0.45.

So the number of inputs says little. What counts is how many of them act *together*. Many problems with hundreds of inputs are mostly sums of simple effects, and there both methods shine.

## Three traps

**1. Take 2, 4, 8, … 1,024 points.** Only then does each cell have its one point. The Sum with different numbers of Sobol points:

| points | typical error |
|---:|---:|
| 1,000 | 0.00034 |
| 1,023 | 0.00090 |
| **1,024** | **0.00003** |
| 1,025 | 0.00093 |
| 2,048 | 0.00002 |

One point more makes it 30 times worse. For the same reason, don't skip the first point, as is sometimes advised for the point (0, 0, …). Scrambling moves it away already.

**2. The usual error bar is wrong here.** σ / √N holds for independent points. These depend on each other, on purpose, so the formula doesn't apply. For the Sum, it gives an error 1,000 times larger than the real one. To know the error, repeat the estimate with, say, 16 different scramblings, and see how much the 16 results differ. This works for a Latin hypercube too.

**3. A Latin hypercube can't grow.** Its slices are made for a certain N. For more points, you start again. A Sobol sequence simply continues: the first 1,024 points remain when you go to 2,048.

## What does it cost?

Time to make 65,536 points in 10 dimensions, on my cloud machine with GCC at `-O2`, per coordinate:

| | time |
|---|---:|
| random | 3.5 ns |
| Latin hypercube | 11 ns |
| Sobol, scrambled | 12 ns |

Even the slowest needs only 0.12 microseconds for a point with ten coordinates. If the function takes a microsecond or more, as almost every simulation does, the points are practically free. If it's as cheap as x², random points can be the better deal when the gain in accuracy is small.

## When to use which

| | good for | not for |
|---|---|---|
| **Random** | a first try; simple error bars; stopping at any time | a result with many digits |
| **Latin hypercube** | few, expensive runs of any number; inputs that act mostly alone | strong combinations; adding points later |
| **Sobol, scrambled** | almost everything else, most of all smooth functions | numbers of points that aren't a power of two |

None of them helps when the interesting event is very rare. If something happens three times in a million, 1,024 points almost certainly miss it, however evenly they lie. That needs samples in another place, and it's the subject of the [next post](/blog/scientific-computing/importance-sampling).

## Quick review

**Why does Monte Carlo need 100 times more samples for one more digit?** The error is σ / √N. Ten times less error means a hundred times larger N.

**How does a number between 0 and 1 become a normal value?** Through the inverse of the cumulative distribution function: the value below which that part of all normal values lie.

**What does a Latin hypercube guarantee?** Each axis is cut into N slices, and every slice has exactly one point. It says nothing about combinations of axes.

**What is quasi-Monte Carlo?** Monte Carlo with points that are placed evenly by a rule, such as a Sobol sequence, instead of at random.

**Why scramble a Sobol sequence?** To make it random without losing its evenness. The result is right on average, and several scramblings show how large the error is.

**Why a power of two?** The cells are made by halving. With 2<sup>m</sup> points, each has exactly one. With one point more or less, the balance is lost.

## Key points

- Sobol points beat random ones in every test here. How much depends on the function.
- A Latin hypercube removes the error of single inputs, Sobol points also much of that of combinations.
- Smoothness and few inputs acting together matter more than the number of dimensions.
- Use scrambled Sobol points, in powers of two, and several scramblings for the error bar.
- For rare events, evenness isn't enough.
