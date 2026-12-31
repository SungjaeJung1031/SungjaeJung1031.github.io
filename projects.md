---
layout: work
title: Projects
slug: /projects
items:
  - title: C++ Topics
    status: In progress
    description: >-
      Hands-on write-ups on modern C++, each backed by code, tests, and measurements. It starts with
      a C++20 thread pool built step by step (mutex baseline, lock-free MPMC queue, work stealing,
      NUMA-aware scheduling), and continues with standard features (std::views, &lt;bit&gt;) and
      techniques and traps (X-Macros, smart pointers, template metaprogramming, keywords).
    links:
      - name: Blog series
        url: /blog/cpp-topics/
      - name: Thread pool code
        url: https://github.com/SungjaeJung1031/cpp-thread-pool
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
        url: /blog/scientific-computing/hmm-lib
  - title: circuit-simulation
    status: C++20, Python, in progress
    description: >-
      Circuit simulation from the ground up. So far, one small adder goes from a line of Verilog to gates and
      transistors with open source tools, and is simulated on each level. A small circuit
      simulator in C++ is growing step by step, from the netlist to the first voltages.
    links:
      - name: Code
        url: https://github.com/SungjaeJung1031/circuit-simulation
      - name: "The map"
        url: /blog/scientific-computing/chip-simulation
      - name: "Reading a netlist"
        url: /blog/scientific-computing/netlist-parsing
      - name: "Stamping"
        url: /blog/scientific-computing/stamping
      - name: "The simulation"
        url: /blog/scientific-computing/transient-simulation
      - name: "Transistor models"
        url: /blog/scientific-computing/transistor-models
      - name: "What is a PLL?"
        url: /blog/scientific-computing/pll
      - name: "Mixed-signal simulation"
        url: /blog/scientific-computing/mixed-signal
      - name: "Place and route"
        url: /blog/scientific-computing/place-and-route
      - name: "Layout and parasitics"
        url: /blog/scientific-computing/parasitics
      - name: "EMIR and the power supply"
        url: /blog/scientific-computing/emir
  - title: cloth-simulation
    status: C++20
    description: >-
      A piece of cloth made of points and springs. It falls on a ball, hangs in the wind, and explodes if the time
      step is too large. With measurements of how large it may be, how far the cloth stretches and what a step costs,
      and an interactive demo. A small renderer draws it, from the OBJ file to light and shadow.
    links:
      - name: Code
        url: https://github.com/SungjaeJung1031/cloth-simulation
      - name: "The cloth"
        url: /blog/scientific-computing/mass-spring-cloth
      - name: "The renderer"
        url: /blog/scientific-computing/mesh-to-pixels
  - title: sampling-methods
    status: C++20
    description: >-
      Four ways to draw samples for Monte Carlo estimation: plain random, Latin hypercube, quasi-Monte
      Carlo with scrambled Sobol points, and importance sampling for rare events. The first three are compared
      on the same integrals, with convergence plots, interactive demos and notes on when each one pays off.
    links:
      - name: Code
        url: https://github.com/SungjaeJung1031/sampling-methods
      - name: "Placing the samples"
        url: /blog/scientific-computing/sampling-methods
      - name: "Importance sampling"
        url: /blog/scientific-computing/importance-sampling
  - title: sensor-fusion
    status: C++20, Python
    description: >-
      Kalman filters, tracking and camera detection on real automotive data from the public nuScenes
      dataset. It follows the car ahead with a one-dimensional filter, tracks its position and velocity with
      an Extended Kalman Filter, combines five radars, follows all moving cars at once, finds cars in
      photos with a neural network, and combines radar and cameras. Each step measures how well it works.
    links:
      - name: Code
        url: https://github.com/SungjaeJung1031/sensor-fusion
      - name: "Reading the data"
        url: /blog/scientific-computing/reading-nuscenes
      - name: "Part 1: Kalman filter"
        url: /blog/scientific-computing/kalman-filter-1d
      - name: "Part 2: EKF"
        url: /blog/scientific-computing/kalman-filter-radar
      - name: "Part 3: five radars"
        url: /blog/scientific-computing/kalman-filter-five-radars
      - name: "Part 4: many cars"
        url: /blog/scientific-computing/kalman-filter-many-cars
      - name: "Part 5: cars in images"
        url: /blog/scientific-computing/finding-cars-in-images
      - name: "Part 6: radar and cameras"
        url: /blog/scientific-computing/radar-camera-fusion
      - name: "Part 7: better distances"
        url: /blog/scientific-computing/better-camera-distances
---

Projects around modern C++, performance, and state estimation.
Each one comes with tests, a reproducible build, and a write-up on the design decisions.
