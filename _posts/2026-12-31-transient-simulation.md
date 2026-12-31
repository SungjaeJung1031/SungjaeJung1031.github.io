---
layout: post
topic: circuit-simulation
order: 4
title: "The simulation: how a circuit moves in time"
nav_title: "The simulation"
date: 2026-12-31 22:30:00 +0900
blurb: "Between two moments, a simulator has to guess. Three formulas for a step in time, how the program finds the right length for each step, a ring of inverters that never comes to rest, and why large circuits take so long."
permalink: /blog/scientific-computing/transient-simulation
---

The [last post](/blog/scientific-computing/stamping) calculated a circuit at rest, and took a first step in time. A simulation is nothing but many such steps. So what's left to do?

Two questions. What happens *between* two steps, where the program doesn't look? And how long may a step be? Try it: the gray line is the exact voltage, the others are what a simulator makes of it.

<div class="steps-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/transient-simulation/demo.png' | relative_url }}" alt="A voltage that swings up and down. The trapezoidal rule follows it, while backward Euler loses its height within a few periods" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/time-steps.js' | relative_url }}" defer></script>

The code is in C++20 in [circuit-simulation](https://github.com/SungjaeJung1031/circuit-simulation).

## Four ways to take a step

The current of a capacitor is C times the **slope** of its voltage: how many volts it changes per second. At a new time, neither the voltage nor the slope is known. So each method is a rule that connects the two, using what is known already:

| method | the rule | |
|---|---|---|
| **Forward Euler** | go on with the slope of the *last* point | the obvious one, and it explodes |
| **Backward Euler** | the line between both points has the slope of the *new* point | never explodes, but dampens |
| **Trapezoidal** | it has the average of both slopes | precise, but can tremble |
| **Gear 2** | a curve through the last *two* points and the new one | calm, but dampens a little |

Choose **A swing** in the demo. A coil and a capacitor pass the same energy back and forth, forever. With 20 steps per period, backward Euler has lost more than half of the height after one period. The energy isn't lost in the circuit. It's lost in the formula. Forward Euler does the opposite, and invents energy. The trapezoidal rule keeps the height, and is only a little late.

Then choose **A capacitor that charges**, with a step of 5 time constants. (After one **time constant**, R · C, a capacitor has done 63% of its way.) Now the trapezoidal rule jumps above 1 V, then below, and only calms down slowly. No real circuit does that. Backward Euler and Gear 2 look much more natural here.

So none of them is the best. SPICE uses the trapezoidal rule unless you ask for Gear's method, and so does my program.

In code, all of them have the same form: slope = a · v(now) + rest, where `rest` contains only known values.

```cpp
struct Slope {
  double a, rest;
};

// v1, v2: the voltage one and two steps ago. slope1: its slope one step ago
Slope backward_euler(double h, double v1) { return {1 / h, -v1 / h}; }
Slope trapezoidal(double h, double v1, double slope1) {
  return {2 / h, -2 / h * v1 - slope1};
}
Slope gear2(double h, double v1, double v2) {  // if both steps are equally long
  return {1.5 / h, (-2 * v1 + 0.5 * v2) / h};
}
```

That's all the matrix needs. C · a is stamped like 1/R, and C · rest like a current source, just as in the last post. Forward Euler is missing, as nobody uses it for circuits.

## How long may a step be?

Halving the step costs twice the time. What does it bring? I measured the largest error in a chain of 10 inverters. (An **inverter** is the simplest gate: two transistors that turn 0 into 1, and 1 into 0.)

| step | steps | backward Euler | trapezoidal | Gear 2 |
|---:|---:|---:|---:|---:|
| 2 ps | 2,000 | 0.25 V | 0.0080 V | 0.030 V |
| 1 ps | 4,000 | 0.12 V | 0.0019 V | 0.0079 V |
| 0.5 ps | 8,000 | 0.062 V | 0.0004 V | 0.0020 V |

(1 ps is a millionth of a millionth of a second. The supply is 1.8 V. Less error is better.) With backward Euler, half the step gives half the error. With the other two, it's a quarter. They are of **second order**.

But all of them waste steps. Most of the time, nothing happens in this circuit. A good simulator takes long steps there, and short ones where it matters:

<img src="{{ '/assets/img/content/transient-simulation/chain.svg' | relative_url }}" alt="Above, a pulse that arrives at the output 10 gates later. Below, the length of each step: around 1 picosecond while the gates switch, up to 48 picoseconds while nothing moves, and very short at the corners of the input" style="width:100%; max-width:760px;" />

How does it know, without the exact solution? From the last points. If they lie on a straight line, or on a simple curve, the rule fits well. The error of a trapezoidal step comes from the third derivative: how fast the bend itself changes. It can be estimated from four points:

```cpp
// The error of the step from t[1] to t[0], from the last four points of a voltage
double trapezoidal_error(const double (&t)[4], const double (&v)[4]) {
  const double slope0 = (v[0] - v[1]) / (t[0] - t[1]);
  const double slope1 = (v[1] - v[2]) / (t[1] - t[2]);
  const double slope2 = (v[2] - v[3]) / (t[2] - t[3]);
  const double bend0 = (slope0 - slope1) / (t[0] - t[2]);
  const double bend1 = (slope1 - slope2) / (t[1] - t[3]);
  const double third = (bend0 - bend1) / (t[0] - t[3]);
  const double h = t[0] - t[1];
  return std::abs(h * h * h / 2 * third);
}
```

If the error is larger than allowed, the step is thrown away, and repeated with a shorter one. If it's much smaller, the next step may be longer. And since the error grows with h³, the cube root says by how much:

```cpp
double next_length(double h, double error, double allowed) {
  const double factor = 0.9 * std::cbrt(allowed / error);  // 0.9: to be safe
  return h * std::clamp(factor, 0.1, 2.0);
}
```

With 0.0001 V allowed in each step, the chain takes 453 steps, and is as exact as with 4,000 equal ones.

### Corners

A pulse has corners, where the slope changes at once. Two things go wrong there.

First, a long step can jump over a whole pulse and never see it. So the program makes a list of all corners before it starts, and always puts a step exactly there.

Second, behind a corner, the past is no guide any more. So the program starts again with a short step of backward Euler. That also prevents the trembling that you have seen in the demo.

My first version had a mistake at this point. The step behind a corner can't be checked, as there are no points to compare with yet. I had chosen its length by the distance to the next corner, and that was sometimes 8 ps in the middle of a switching gate. In the adder from the [first post](/blog/scientific-computing/chip-simulation), some voltages were wrong by 0.2 V. What gave it away: allowing less error made no difference. Now this step is at most a tenth of the one before.

### If the voltages don't settle

In each step, the transistors are replaced by lines in rounds, with Newton's method, as in the last post. It begins with the voltages of the step before, which are nearly right. So three rounds per step are enough on average here.

If it takes more than 40, the program gives up on this step, and tries one that's 8 times shorter. The shorter the step, the closer is the solution. This is a great advantage over the state at rest, where there's no such help.

## A ring that never comes to rest

Connect 5 inverters in a circle. Each wants the opposite of the one before. With an odd number, that never works out, so the voltages run around forever. Such a **ring oscillator** is on nearly every test chip, since its speed tells how fast the transistors are.

My simulation showed nothing at all at first: a straight line at 0.88 V. That's not a mistake. If all voltages are the same, somewhere in the middle, everything is in balance, like a pencil that stands on its tip. The state at rest finds exactly this point. In reality, the slightest noise pushes it over. A simulator has no noise, so I give it a push, a tiny current for 50 ps:

<img src="{{ '/assets/img/content/transient-simulation/ring.svg' | relative_url }}" alt="Three voltages of the ring. They stay in the middle for 0.1 nanoseconds, then begin to swing between 0 and 1.8 volts, one after the other" style="width:100%; max-width:760px;" />

One round takes 188.6 ps. In that time, a signal passes each inverter twice, up and down. So one inverter needs 188.6 / 10 = 19 ps.

## Is it right?

I compared the voltages with those of ngspice, which got very short steps for this purpose:

| circuit | steps | largest difference |
|---|---:|---:|
| low-pass filter | 299 | 0.0002 V |
| rectifier | 425 | 0.0006 V |
| 10 inverters | 453 | 0.0020 V |
| adder, 132 transistors | 2,130 | 0.0017 V |

(0.0001 V allowed per step.) More important than the numbers: with ten times less allowed, every one of them gets smaller. The ring is the hardest, as each small error in time stays forever. Its period is 188.59 ps, and with less error allowed 188.57 ps. In ngspice, it's 188.56 ps.

(My transistors have no capacitance of their own yet, so I gave each gate a capacitor at its output. That will change with the post about transistor models.)

There was one more surprise. For 10 inverters, my program claimed that there's no solution. The reason was the elimination of the last post, which always takes the largest number of a column as the pivot. In a chain of amplifiers, this leaves the product of all gains for the last pivot, a number so small that it looked like 0. Now the number on the diagonal is kept, unless it's 1,000 times smaller than the largest.

## Why large circuits take so long

Finally, I made the chain longer. The time that I simulate grows with it, so that the pulse can reach the end:

| inverters | steps | my program | ngspice |
|---:|---:|---:|---:|
| 40 | 679 | 0.08 s | 0.005 s |
| 80 | 1,285 | 0.65 s | |
| 160 | 2,491 | 6.5 s | 0.05 s |
| 320 | 4,907 | 85 s | 0.19 s |
| 640 | | | 0.85 s |
| 1,280 | | | 3.8 s |
| 2,560 | | | 20 s |

(One core, `-O2`. Both choose their steps themselves, with different limits for the error, so the columns can't be compared directly. Look at how they grow.)

My program becomes hopeless, as expected. It stores the whole matrix, and the elimination takes 97% of the time. ngspice only works with the places that are used, and the elimination hardly matters there: 0.6 s of the 20. Most of the time goes into the formulas of the transistors.

But even ngspice takes four times as long, or more, for twice as many inverters. Twice the transistors are twice the work in each step. And there are twice as many steps, since something is always switching somewhere. Now look at who is really switching:

<img src="{{ '/assets/img/content/transient-simulation/moving.svg' | relative_url }}" alt="A field of 160 inverters over 4.5 nanoseconds. Only a thin diagonal line is orange, where a voltage is changing" style="width:100%; max-width:760px;" />

On average, 3.5 of 160 voltages move by more than 0.001 V in a step. For all others, the program calculates again and again what it knows already. And the fast edge at one end forces short steps on the whole circuit.

A real chip has millions of transistors, and most of them do nothing at most times. That's why there is another class of simulators, called **fast SPICE**. They give up a little accuracy, and use what this picture shows. The ideas are old and published: MOTIS in 1975 followed the signal from gate to gate, like a digital simulator, but with a detailed description of the transistors. Waveform relaxation in 1982 calculated each part of a circuit over the whole time by itself, with steps of its own, and repeated that until the parts agreed. If you want to know more, start with the last three papers below.

## Quick review

**What does a transient analysis do?** It begins with the state at rest, and goes through time in steps. In each, capacitors and coils become a conductance and a source, and the circuit is solved like at rest.

**Why not forward Euler?** It explodes if the step is too long for the fastest part of the circuit, even if this part has long come to rest.

**What does second order mean?** Half the step gives a quarter of the error.

**How does a simulator find the length of a step?** It estimates the error from the last points. If it's too large, the step is repeated with a shorter one.

**Why are corners special?** The slope jumps, so the past says nothing about the future. The program puts a step exactly there, and starts again with a short one.

**Why does a ring oscillator need a push?** The state at rest is a balance in the middle. Without noise, the circuit stays there.

## Key points

- The formula for a step can add or lose energy that the circuit doesn't.
- Steps of the right length are worth more than many steps.
- If allowing less error changes nothing, the mistake is somewhere else.
- Twice the circuit is more than twice the time, even if most of it is asleep.

## References

- L. W. Nagel, [SPICE2: A Computer Program to Simulate Semiconductor Circuits](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1975/9602.html), UC Berkeley, Memorandum ERL-M520, 1975. Integration, the length of steps, and convergence in SPICE2.
- T. L. Quarles, [Analysis of Performance and Convergence Issues for Circuit Simulation](https://www2.eecs.berkeley.edu/Pubs/TechRpts/1989/ERL-89-42.pdf), UC Berkeley, Memorandum ERL-M89/42, 1989. Where the time goes, and which circuits SPICE2 and SPICE3 can solve.
- H. Vogt, G. Atkinson, D. Warning and P. Nenzi, [Ngspice User's Manual](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml). The options for the method and the allowed error.
- B. R. Chawla, H. K. Gummel and P. Kozak, [MOTIS: An MOS timing simulator](https://doi.org/10.1109/TCS.1975.1084003), IEEE Transactions on Circuits and Systems 22(12), 1975. From gate to gate.
- E. Lelarasmee, A. E. Ruehli and A. L. Sangiovanni-Vincentelli, [The waveform relaxation method for time-domain analysis of large scale integrated circuits](https://doi.org/10.1109/TCAD.1982.1270004), IEEE Transactions on Computer-Aided Design 1(3), 1982. Each part over the whole time.
- A. R. Newton and A. L. Sangiovanni-Vincentelli, [Relaxation-based electrical simulation](https://doi.org/10.1109/T-ED.1983.21275), IEEE Transactions on Electron Devices 30(9), 1983. An overview of these methods.
