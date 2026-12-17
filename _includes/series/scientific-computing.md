{{ include.h | default: '##' }} [Linear algebra](/blog/topics/linear-algebra/)

**Sparse solver** (planned): a CSR sparse matrix and Conjugate Gradient solver, optimized step by
step (memory layout, SIMD, multithreading) with before/after measurements for each change.

{{ include.h | default: '##' }} [Probabilistic models & estimation](/blog/topics/probabilistic-models/)

- [**Hidden Markov Models in log space**](/blog/scientific-computing/hmm-lib): the forward-backward
  algorithm, why naive probabilities underflow, and the log-sum-exp trick.
  ([code](https://github.com/SungjaeJung1031/hmm-lib))
- **Sensor fusion with Kalman filters** (planned): an Extended Kalman Filter fusing synthetic radar
  and lidar measurements to track multiple targets.
- **Sampling methods for Monte Carlo** (planned): naive random sampling, Latin hypercube sampling,
  quasi-Monte Carlo with low-discrepancy sequences, and importance sampling, compared on the same
  integrals, with interactive JavaScript demos that show how each method places its samples.
