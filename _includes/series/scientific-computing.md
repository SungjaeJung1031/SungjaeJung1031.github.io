{{ include.h | default: '##' }} [Linear algebra](/blog/topics/linear-algebra/)

**Sparse solver** (planned): a CSR sparse matrix and Conjugate Gradient solver, optimized step by
step (memory layout, SIMD, multithreading) with before/after measurements for each change.

{{ include.h | default: '##' }} [Probabilistic models & estimation](/blog/topics/probabilistic-models/)

- [**Hidden Markov Models in log space**](/blog/scientific-computing/hmm-lib): the forward-backward
  algorithm, why naive probabilities underflow, and the log-sum-exp trick.
  ([code](https://github.com/SungjaeJung1031/hmm-lib))
- **Sensor fusion on real radar and camera data**, a series using the public nuScenes dataset
  ([code](https://github.com/SungjaeJung1031/sensor-fusion)). Before it starts:
  [**Reading a driving dataset**](/blog/scientific-computing/reading-nuscenes), from binary files to one map,
  and a check that proves it right.
  1. [**The Kalman filter in one dimension**](/blog/scientific-computing/kalman-filter-1d): the distance
     and speed of the car ahead, how to choose the noise values, and what a filter can't fix
  2. [**Tracking a car with one radar**](/blog/scientific-computing/kalman-filter-radar): range, angle and
     Doppler in an Extended Kalman Filter, and why the own turn matters
  3. [**Combining five radars**](/blog/scientific-computing/kalman-filter-five-radars): mounting places,
     different measurement times, and wrong Doppler values
  4. [**Many cars at once**](/blog/scientific-computing/kalman-filter-many-cars): which measurement belongs to
     which car, starting and ending tracks, and how to judge the result
  5. [**Finding cars in camera images**](/blog/scientific-computing/finding-cars-in-images): a neural network and
     the C++ around it, how good it is by day and at night, and whether it sees what the radars missed
  6. [**Radar and cameras in one filter**](/blog/scientific-computing/radar-camera-fusion): direction from one,
     distance and speed from the other, fewer ghosts, and a night scene where it backfires
  7. [**Better camera distances**](/blog/scientific-computing/better-camera-distances): the tilt of the road, the
     size of cars, optical flow and two cameras, and why a three times better distance hardly helps the tracker
- **Sampling methods for Monte Carlo**, two posts with interactive demos
  ([code](https://github.com/SungjaeJung1031/sampling-methods)):
  1. [**Random, Latin hypercube or Sobol**](/blog/scientific-computing/sampling-methods): three ways to place
     the samples, compared on the same integrals, and when the clever ones bring nothing
  2. [**Importance sampling**](/blog/scientific-computing/importance-sampling): the probability of rare events,
     how to find the right place to sample, and how it can be confidently wrong

{{ include.h | default: '##' }} [Physical simulation & graphics](/blog/topics/simulation-graphics/)

Two posts about the basics behind 3D cloth
([code](https://github.com/SungjaeJung1031/cloth-simulation)):

1. [**Cloth from points and springs**](/blog/scientific-computing/mass-spring-cloth): forces, time steps, why a
   simulation explodes, and a cloth to play with
2. [**From mesh to pixels**](/blog/scientific-computing/mesh-to-pixels): reading a triangle mesh, and drawing it with
   a small renderer, step by step up to light and shadow

{{ include.h | default: '##' }} [Circuit simulation](/blog/topics/circuit-simulation/)

A circuit simulator from scratch, and the chips around it
([code](https://github.com/SungjaeJung1031/circuit-simulation)):

1. [**How a chip is simulated before it exists**](/blog/scientific-computing/chip-simulation): from Verilog to
   gates, transistors and wires, and what digital, circuit and mixed-signal simulators do
2. [**Reading a netlist**](/blog/scientific-computing/netlist-parsing): a parser in C++, with an editor that draws
   the circuit while you type
3. [**Stamping**](/blog/scientific-computing/stamping): how each element writes its part into one matrix, a
   transistor too, and what a matrix without a solution means
4. [**The simulation**](/blog/scientific-computing/transient-simulation): steps in time, how long they may be, and
   why large circuits take so long
5. [**Transistor models**](/blog/scientific-computing/transistor-models): one effect after the other, from the oldest
   model to BSIM, with slopes that C++ calculates by itself
6. [**What is a PLL?**](/blog/scientific-computing/pll): how a chip makes its clock, and a loop that corrects itself
7. [**Mixed-signal simulation**](/blog/scientific-computing/mixed-signal): a digital and an analog simulator that agree
   on the time, and how a shaking supply gets into the clock
8. [**Place and route**](/blog/scientific-computing/place-and-route): how gates find their places, how wires find a way
   around each other, and what a bad placement does to the speed
9. [**Layout and parasitics**](/blog/scientific-computing/parasitics): finding the circuit in a drawing, the resistors and
   capacitors that it adds, and wires that disturb each other
10. [**EMIR and the power supply**](/blog/scientific-computing/emir): where a chip loses its voltage, which wires wear
    out, and an AC analysis that finds resonances
11. **Heat** (planned)
