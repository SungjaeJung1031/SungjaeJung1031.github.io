---
layout: post
topic: probabilistic-models
order: 11
title: "Importance sampling: the probability of something that hardly ever happens"
nav_title: "Importance sampling"
date: 2026-12-31 12:10:00 +0900
blurb: "An event with a chance of 3 in a million, estimated to 7% from 1,000 samples instead of 65 million. The idea, the C++ code, how to find the right place to sample, and how it can be confidently wrong."
permalink: /blog/scientific-computing/importance-sampling
---

The [previous post](/blog/scientific-computing/sampling-methods) compared ways to spread samples evenly. That doesn't help with rare events. If something happens three times in a million, a thousand samples almost certainly don't contain it, and the estimate is zero.

**Importance sampling** draws the samples where the event happens, on purpose, and then corrects for it. This post explains the idea with an example whose exact answer is known, so that every estimate can be checked. It also shows two ways to get it wrong, one of which doesn't show in the result.

The code is in C++20, with tests, in [sampling-methods](https://github.com/SungjaeJung1031/sampling-methods).

## The example: ten parts in a housing

Ten parts, each 10 mm long, must fit in a row into a housing of 100.3 mm. On average, a gap of 0.3 mm remains. But no part is exact: all eleven sizes vary, following a **normal distribution** (the bell curve) with a standard deviation σ (sigma) of 0.02 mm. How often do the parts not fit?

```cpp
constexpr std::size_t kParts = 10, kSizes = kParts + 1;
constexpr double kSigma = 0.02, kGap = 0.3;  // mm

double gap(const double* x) {  // x: how many sigmas each size is off
  double parts = 0;
  for (std::size_t k = 0; k < kParts; ++k) parts += kSigma * x[k];
  return kGap + kSigma * x[kParts] - parts;
}
bool too_tight(const double* x) { return gap(x) < 0; }
```

The input is an array of 11 *standard normal* values: normally distributed with mean 0 and σ 1. `x[0] = 1.5` means that the first part is 1.5 sigmas, or 0.03 mm, too long. Any problem with normal inputs can be written this way.

Here the answer can be calculated. The gap is a sum of normal values, so it's normal too, with a sigma of 0.02 · √11 = 0.066 mm. It becomes negative if it's 4.52 of these sigmas too short, and the probability of that is **3.05 in a million**. If a real problem were that simple, no simulation would be needed. It's here to check the method.

## Why plain sampling fails

| samples | hits | estimate, in a million | off by |
|---:|---:|---:|---:|
| 1,000 | 0 | 0 | 100% |
| 1,000,000 | 4 | 4.0 | +31% |
| 10,000,000 | 27 | 2.7 | −12% |

A **hit** is a sample in which the event happens. Only hits carry information here, and the typical relative error is about 1 / √hits. For an error of 5%, it takes 400 hits, and so 131 million samples. If each one is a simulation of a second, that's four years.

## The idea

Draw the samples from another distribution, in which failing is common. Then count each hit not as 1, but with a **weight**: how much more often this sample appears in reality than in our drawing.

<img src="{{ '/assets/img/content/importance-sampling/weights.svg' | relative_url }}" alt="Two bell curves on a scale from -4 to 9 sigmas. One is centered at 0 and called reality, the other at 4.52, at the edge from which the parts don't fit. The weight of a hit falls from 1 in 28,000 at the edge to 1 in 730 billion at 8.3" style="width:100%; max-width:760px;" />

Around half of the samples are now hits. Each one counts very little, at most 1/28,000, and together the weights add up to the right probability. This is exact, not an approximation: what's drawn too often counts less by the same factor.

Try it with two inputs. The rings show where the samples would be in reality, and the red line is the edge of the event, 4.5 sigmas away. Move the center from 0 to the edge, and then beyond it:

<div class="importance-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/importance-sampling/demo.png' | relative_url }}" alt="Left: 1,000 samples around a center on the edge of a red area. The hits are orange, and those nearest to the usual values are the largest. Right: 100 estimates lie close to the exact value of 3.40 in a million" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/importance.js' | relative_url }}" defer></script>

## The code

First the weight. It's the ratio of two densities (how likely a distribution makes the surroundings of a point): the real bell at 0, and the bell that we draw from.

```cpp
using Vec = std::vector<double>;

double weight(const double* x, const Vec& center) {
  double real = 0, here = 0;
  for (std::size_t k = 0; k < center.size(); ++k) {
    real += x[k] * x[k];
    here += (x[k] - center[k]) * (x[k] - center[k]);
  }
  return std::exp((here - real) / 2);
}
```

1. The density of a bell falls with e<sup>−distance²/2</sup>. `real` is the squared distance of the sample from 0, and `here` from the center.
2. Dividing one density by the other means subtracting the exponents. The factors in front are equal, and cancel.
3. In 11 dimensions, a single density can be very small. Working with the exponents avoids most trouble with tiny numbers. ([More about that](/blog/scientific-computing/hmm-lib) in the post on Hidden Markov Models.)

Then the estimate:

```cpp
struct Estimate {
  double value = 0;
  double sigma = 0;      // the standard error: how far off the value typically is
  std::size_t hits = 0;
  double effective = 0;  // as many equally weighted hits would be as good
};

template <class Event>
Estimate probability(const Event& event, const Points& points, const Vec& center) {
  double sum = 0, squares = 0;
  Estimate e;
  Vec x(points.d);
  for (std::size_t i = 0; i < points.n; ++i) {
    for (std::size_t k = 0; k < x.size(); ++k)
      x[k] = center[k] + normal_quantile(points[i][k]);
    if (!event(x.data())) continue;
    const double w = weight(x.data(), center);
    ++e.hits;
    sum += w;
    squares += w * w;
  }
  const double n = double(points.n);
  e.value = sum / n;
  e.sigma = std::sqrt((squares / n - e.value * e.value) / n);
  e.effective = squares > 0 ? sum * sum / squares : 0;
  return e;
}
```

1. `Points` comes from the previous post: `n` points with `d` coordinates between 0 and 1. `points[i][k]` is coordinate `k` of point `i`.
2. `normal_quantile(p)` turns such a number into a normal value: the one below which a part `p` of all values lie. For 0.5 it's 0, and for 0.975 it's 1.96. The standard library has no such function, so [the repo has one](https://github.com/SungjaeJung1031/sampling-methods/blob/main/include/sampling/normal.hpp), based on Acklam's approximation. Adding `center[k]` moves the bell.
3. Only hits add to the sum. But the division is by all samples, `n`.
4. `sigma` is the error bar: the standard deviation of all the weights (0 for a miss), divided by √n.
5. `effective` is the **effective sample size**. If all hits have the same weight, it's the number of hits. If one weight is much larger than the rest, it's close to 1.

## Where to put the center?

Of all the ways to fail, the most likely one matters most. That's the point on the edge which is closest to 0. For the ten parts, it means that every size contributes equally: each part 1.36 sigmas too long, and the housing 1.36 sigmas too short. No size alone would raise suspicion.

| method | samples | hits | effective | estimate, in a million | off by |
|---|---:|---:|---:|---:|---:|
| plain | 10,000,000 | 27 | 27 | 2.70 ± 0.52 | −12% |
| moved center | **1,000** | 498 | 161 | 2.98 ± 0.22 | −2.5% |
| moved center | 100,000 | 50,177 | 16,356 | 3.07 ± 0.02 | +0.4% |

A thousand samples now beat ten million. For the same accuracy of 7%, plain sampling would need about 65 million.

The place doesn't have to be exact, but there's a limit. This is the typical error with 1,024 samples, for centers on the way from 0 (no move) to the edge (1.0), and beyond it:

| center | 0 | 0.5 | 0.8 | **1.0** | 1.2 | 1.5 | 2.0 |
|---|---:|---:|---:|---:|---:|---:|---:|
| typical error | 1,800% | 32% | 10% | **7%** | 9% | 26% | 2,000% |

Too far is as bad as not at all. Then the samples lie deep in the red area, and few come from its near side, where most real failures are. If one does, its weight is huge. In the demo, move the center to 9: a few large dots decide the result, and most estimates come out too low.

## Finding the center

Usually nobody knows where the edge is closest. The **cross-entropy method** finds out by moving there in steps. It needs a function that says how close a sample is to failing, not just whether it fails. Here it's the gap itself.

1. Draw 1,000 samples around the current center, at first 0.
2. Keep the tenth with the smallest gap, even if none of them fails.
3. Move the center to their weighted mean.
4. Repeat until a tenth of the samples fail, and move a last time to the weighted mean of those.

```cpp
// margin(x) is negative if the event happens.
template <class Margin>
Vec find_center(const Margin& margin, std::size_t d, std::size_t n, Rng& rng) {
  Vec center(d, 0.0);
  for (int round = 0; round < 50; ++round) {
    const Points u = random_points(n, d, rng);
    std::vector<Vec> x(n, Vec(d));
    Vec m(n);
    for (std::size_t i = 0; i < n; ++i) {
      for (std::size_t k = 0; k < d; ++k)
        x[i][k] = center[k] + normal_quantile(u[i][k]);
      m[i] = margin(x[i].data());
    }
    Vec sorted = m;
    std::nth_element(sorted.begin(), sorted.begin() + n / 10, sorted.end());
    const double limit = std::max(sorted[n / 10], 0.0);  // the best tenth, or 0

    Vec next(d, 0.0);
    double total = 0;
    for (std::size_t i = 0; i < n; ++i) {
      if (m[i] > limit) continue;
      const double w = weight(x[i].data(), center);
      total += w;
      for (std::size_t k = 0; k < d; ++k) next[k] += w * x[i][k];
    }
    for (double& v : next) v /= total;
    center = next;
    if (limit == 0) break;  // the edge is reached
  }
  return center;
}
```

1. `std::nth_element` puts the element that would be at place `n / 10` after sorting there, with the smaller ones before it. That's faster than sorting everything.
2. The weights are needed here too. Without them, the center would move toward the samples as drawn, and not toward the failures that are likely in reality.
3. `limit` never goes below 0, the edge. So the center doesn't run on into the red area.

It took three rounds, so 3,000 samples. The first part came out at 1.46 instead of 1.36, and the housing at −1.62. An estimate with 1,000 new samples from there gave 2.78 ± 0.22, which is 9% too low, and 1.3 error bars away from the truth. Always use new samples for the estimate. Those of the search were chosen because they fit.

## Confidently wrong

Now let the housing also have an upper limit: with a gap of more than 0.62 mm, the parts rattle. This has a probability of 0.70 in a million, and both failures together have 3.76. With the center from before:

| centers | samples | estimate, in a million | off by |
|---|---:|---:|---:|
| too tight | 10,000 | 3.09 ± 0.07 | −18% |
| too tight | 100,000 | 3.06 ± 0.02 | −19% |
| **both** | 10,000 | 3.66 ± 0.10 | −2.6% |

The first two rows look excellent. The error bar is small, and it shrinks as it should. But the result misses a fifth of all failures, and is 30 error bars off. No sample ever came near the other edge, so nothing in the numbers can tell that it exists. In the demo, this is **Two ways to fail** with one center.

The fix is to draw from both places, in turns:

```cpp
using Centers = std::vector<Vec>;

double weight(const double* x, const Centers& centers) {
  double real = 0, here = 0;
  for (std::size_t k = 0; k < centers[0].size(); ++k) real += x[k] * x[k];
  for (const Vec& c : centers) here += std::exp(log_density(x, c) + real / 2);
  return double(centers.size()) / here;
}
```

`log_density(x, c)` is minus half the squared distance from `c`, the exponent from before. The density that we draw from is now the mean of both bells, whichever of them a sample came from. So a sample is weighed correctly even if it lies between the two.

The code can't know how many ways to fail there are. That takes knowledge of the problem, or a search: start `find_center` from several places, or look at a plain run with a larger sigma, and see where the failures lie. It's also cheap insurance to draw a tenth of the samples from the real distribution. No weight can then be larger than 10, and frequent surprises show up.

## Do even points help now?

The previous post had points that beat random ones by far. They can be used here directly, since `probability` takes any `Points`. The typical error with 1,024 samples:

| | random | Latin hypercube | Sobol |
|---|---:|---:|---:|
| as it is | 7.5% | 7.2% | 7.3% |
| first axis turned toward the edge | 7.1% | **0.03%** | **0.04%** |

In the first row, they bring nothing. The function jumps from 0 to a weight, and all eleven inputs decide *together* on which side a sample lies. That's the worst case from the last post.

But the direction that matters is known: it's the one from 0 to the center. A round bell looks the same from all sides, so the space can be turned until the first axis points that way. Then the first coordinate alone decides, and even points do that perfectly. In the repo it's the function `align`.

The second row is too good, though. This gap is a plain sum, so after turning, only one input is left. With a small curve in the problem (parts that are off also tilt, and need a bit more room), the errors were 8.5%, 6.3% and 5.1%. That's a gain, but not a miracle.

## Quick review

**What is importance sampling?** Drawing samples where the interesting event happens, and weighing each with how much more often it appears in reality.

**Why does plain Monte Carlo fail for rare events?** Only hits carry information. The relative error is about 1 / √hits, and for a chance of 3 in a million, a hit takes about 330,000 samples.

**Where should the samples go?** Around the most likely way to fail, the point of the event that is closest to the usual values.

**What is the effective sample size?** The number of equally weighted hits that would be as good. If it's much smaller than the number of hits, a few samples decide the result.

**Can the error bar be trusted?** Only if all ways to fail have been sampled. It describes the samples that were drawn, not the places that were never visited.

## Key points

- For rare events, *where* the samples are matters more than how evenly they lie.
- Moving the center to the edge replaced 65 million samples with 1,000.
- Too far is as bad as not at all. Watch the effective sample size.
- A small error bar isn't proof. Look for other ways to fail before trusting it.
- Test such code on a problem with a known answer first.
