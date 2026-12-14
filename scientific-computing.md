---
layout: default
title: Scientific Computing
permalink: /blog/scientific-computing/
redirect_from: /scientific-computing/
---

<h1 class="page-heading">Scientific Computing</h1>

Numerical methods and simulation: how to compute things fast, and how to keep the answers
accurate. Each write-up comes with code, tests, and measurements.

## Linear algebra

**Sparse solver** (planned): a CSR sparse matrix and Conjugate Gradient solver, optimized step by
step (memory layout, SIMD, multithreading) with before/after measurements for each change.

## Probabilistic models & estimation

- [**Hidden Markov Models in log space**](/blog/scientific-computing/hmm-lib): the forward-backward
  algorithm, why naive probabilities underflow, and the log-sum-exp trick.
  ([code](https://github.com/SungjaeJung1031/hmm-lib))
- **Sensor fusion with Kalman filters** (planned): an Extended Kalman Filter fusing synthetic radar
  and lidar measurements to track multiple targets.
