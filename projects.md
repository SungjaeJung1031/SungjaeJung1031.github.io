---
layout: work
title: Projects
slug: /projects
items:
  - title: cpp-thread-pool
    status: In progress
    description: >-
      A C++20 work-stealing, NUMA-aware thread pool and lock-free MPMC queue, with GoogleTest tests,
      ThreadSanitizer CI, and Google Benchmark comparisons against std::async and a mutex-based queue.
      Includes a deep dive on std::memory_order choices.
    links:
      - name: Code
        url: https://github.com/SungjaeJung1031/cpp-thread-pool
      - name: Blog series
        url: /cpp-topics/thread-pool/
  - title: hmm-lib
    status: Python
    description: >-
      A small Hidden Markov Model library. Implements the forward, backward, and forward-backward
      (smoothing) algorithms in log space for numerical stability, plus the expectation step of
      Baum-Welch. Viterbi decoding and the full Baum-Welch update are next.
    links:
      - name: Code
        url: https://github.com/SungjaeJung1031/hmm-lib
      - name: Blog post
        url: /scientific-computing/hmm-lib
  - title: sparse-solver
    status: Planned
    description: >-
      A CSR sparse matrix and Conjugate Gradient solver, optimized step by step
      (memory layout, SIMD, multithreading) with before/after measurements for each change.
  - title: sensor-fusion-demo
    status: Planned
    description: >-
      An Extended Kalman Filter that fuses synthetic radar and lidar measurements to track multiple targets,
      with visualizations of estimation error.
---

Small, well-tested projects around performance, numerical computing, and sensor fusion.
Each one comes with a README, tests, CMake build, and a blog post on the design decisions.
