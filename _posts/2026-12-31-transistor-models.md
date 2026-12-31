---
layout: post
topic: circuit-simulation
order: 5
title: "Transistor models: from three numbers to BSIM"
nav_title: "Transistor models"
date: 2026-12-31 23:05:00 +0900
blurb: "A simulator is only as good as its transistors. One effect after the other, a small model gets closer to BSIM4: currents that never stop, a speed limit for electrons, and charges. With slopes that C++ calculates by itself."
permalink: /blog/scientific-computing/transistor-models
---

So far, the transistors in this series had three numbers: when they begin to conduct, how strongly, and a little rise. That's enough to explain how a simulator works. But is it enough to believe the result?

No simulator calculates the electrons in a transistor. For a circuit with thousands of them, that would take forever. Instead it uses a **model**: a few formulas that take the voltages at the four ends, and return the currents and charges. This post begins with the oldest one, and adds one effect at a time. The gray curves are the goal.

<div class="models-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/transistor-models/demo.png' | relative_url }}" alt="Left, the current over the drain voltage for five gate voltages. Right, over the gate voltage from 10 picoampere to 1 milliampere. The blue lines of the small model lie on the gray ones of BSIM4" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/transistor-models.js' | relative_url }}" defer></script>

Go through the buttons from left to right, and move the sliders to see what each number does. The gray curves come from **BSIM4**, a model from Berkeley that much of the industry has used, as ngspice calculates it for a transistor with a channel of 90 nm. I use its default parameters. They belong to no real process, but they behave like a real transistor. The code is in [circuit-simulation](https://github.com/SungjaeJung1031/circuit-simulation).

## What the first model leaves out

**Level 1** was made for transistors that were a hundred times longer. For a long one, it's quite good. In a short one, things happen that it doesn't know:

<img src="{{ '/assets/img/content/transistor-models/transistor.svg' | relative_url }}" alt="A transistor cut open. The gate lies on a thin oxide above the channel between source and drain. The drain helps to open the channel, the speed limit is felt near the drain, and the gate overlaps source and drain at the edges" style="width:100%; max-width:760px;" />

For each stage, I let a program choose the parameters so that the curves fit as well as possible:

| stage | parameters | average difference from BSIM4 |
|---|---:|---:|
| level 1 | 3 | 16.8% |
| + never quite off | 4 | 14.0% |
| + speed limit | 5 | 7.7% |
| + the drain helps | 6 | 7.2% |
| + rough surface | 7 | 3.4% |

(For gate voltages from 0.5 V. Less is better.)

### Never quite off

Level 1 says: below the **threshold** voltage, there's no current. In reality, there's always some, since a few electrons have enough energy by chance to get over the barrier. Each 60 to 70 mV less at the gate makes it 10 times smaller. This is the **subthreshold current**.

Here it's 0.34 nA for a transistor that is off. That's nothing. But a chip with a billion of them loses a third of an ampere while it does nothing. And with level 1, you would never know.

To put it into a formula, one function is enough. It's nearly 0 below the threshold, a straight line above, and smooth between:

> soft(x) = ln(1 + eˣ)

The idea to describe all regions with a single smooth formula goes back to the EKV model. It has another advantage: there are no more corners where Newton's method could stumble.

### A speed limit

With more voltage along the channel, the electrons get faster. But only up to about 100 km/s. Then they collide with the crystal so often that more voltage doesn't help. In a short channel, this limit is reached easily.

So the current no longer grows with the square of the gate voltage, but nearly in a straight line. In the demo, the curves lie at equal distances. This is the most important effect of all: it brings the difference from 14.0% to 7.7%.

### The drain helps

Only the gate should open the channel. But if the drain is just 90 nm away, its voltage helps. The threshold gets lower: here by 49 mV for each volt at the drain. That's called **DIBL**, drain-induced barrier lowering.

For the current when the transistor is on, that matters little. But look at the right side of the demo, at a gate voltage of 0. The leakage is more than twice as large.

### A rough surface

A strong gate pulls the electrons up to the oxide. There the silicon isn't perfectly smooth, and they get stuck more often. So the last volts at the gate bring less than the first ones.

(There's one more: the **body** shifts the threshold, if its voltage is different from that of the source. It's in the code, but not in the demo.)

Together, the current is this:

```cpp
// The current from drain to source. All voltages are measured from the source.
Dual current(const Dual& vgs, const Dual& vds, const Model& m) {
  const double ut = 0.0259;               // the thermal voltage
  const Dual vt = m.vto - m.sigma * vds;  // the drain helps
  const double w = 2 * m.n * ut;
  const Dual over = w * soft((vgs - vt) / w);  // how full the channel is, in volts

  // The drain voltage at which the speed limit is reached, and vds up to there
  const Dual limit = 1 + sqrt(1 + 2 / (m.n * m.vc) * over);
  const Dual vsat = 2 / m.n * over / limit + 4 * ut;
  const Dual x = vds / vsat;
  const Dual veff = vds / power(1 + x * x * x * x, 0.25);
  const Dual far = w * soft((vgs - vt - m.n * veff) / w);  // how full at the drain

  return m.beta / (2 * m.n) * (over * over - far * far)
         * (1 + m.lambda * log(1 + (vds - veff) / vsat))    // still rises a bit
         / ((1 + 1 / m.vc * veff) * (1 + m.theta * over));  // speed, roughness
}
```

## Slopes for free

What's this `Dual`? In the [post about stamping](/blog/scientific-computing/stamping), Newton's method needed the slopes gm and gds. For level 1, I calculated the derivatives by hand. For the formula above, that would fill a page, and with each new effect I'd have to do it again. One wrong sign, and the simulation doesn't settle any more.

So let the computer do it. A `Dual` is a number that carries its slopes along:

```cpp
struct Dual {
  double value = 0;
  double by_gate = 0, by_drain = 0;  // how it changes with vgs and vds
  Dual(double v, double g = 0, double d = 0) : value(v), by_gate(g), by_drain(d) {}
};

Dual operator*(const Dual& a, const Dual& b) {  // the product rule
  return {a.value * b.value, a.by_gate * b.value + a.value * b.by_gate,
          a.by_drain * b.value + a.value * b.by_drain};
}

Dual soft(const Dual& x) {  // the chain rule
  const double e = std::exp(x.value), slope = e / (1 + e);
  return {std::log1p(e), slope * x.by_gate, slope * x.by_drain};
}
```

The other operators follow the same pattern. At the beginning, `Dual{0.8, 1, 0}` says: this is the gate voltage, 0.8 V, and it changes with itself. At the end, `by_gate` of the current is gm, and `by_drain` is gds. Not an approximation, but exact, as each step uses the rules from school. This is called **automatic differentiation**.

In a test, I compare the slopes with tiny steps at 2,000 random voltages. All agree.

## Charges

A current isn't everything. Before a gate can open the channel, it has to be charged. That takes time, and is the reason why circuits aren't infinitely fast. In the [last post](/blog/scientific-computing/transient-simulation), I simply added a capacitor to each gate. Now the transistor brings its own:

1. **The channel.** Its electrons sit opposite the charge on the gate. If the channel is as full at the drain as at the source, both share it equally. In saturation, the drain gets only 40%. (This rule is from Ward and Dutton, 1978.)
2. **The edges.** The gate overlaps source and drain a little. In a short transistor, each edge is as much as the whole channel.
3. **The junctions.** Between source or drain and the body, there's a layer without electrons, which acts like a capacitor.

I use the charges, not the capacitances. That sounds like a detail, but isn't. The capacitances change with the voltages. If you add up the capacitance times the voltage step by step, small errors remain, and in the end charge has appeared from nowhere. If you calculate the charge at each point, and take the difference, nothing can get lost. The four charges of a transistor always add up to 0.

## Does it matter for a circuit?

Now the test that counts. Five inverters in a ring, as in the last post, at three supply voltages:

| time per inverter | BSIM4 | level 1 | my model |
|---:|---:|---:|---:|
| 1.2 V | 22.5 ps | 10.4 ps | 23.1 ps |
| 0.9 V | 33.0 ps | 17.6 ps | 33.4 ps |
| 0.6 V | 81.2 ps | 42.9 ps | 85.0 ps |

(Level 1 got a fixed capacitor at each gate, calculated as in a textbook.) With level 1, the circuit seems twice as fast as it is. With my model, it's right within 5%. And the difference in the leakage: 0.34 nA, 0, and 0.37 nA.

My model wasn't that good at once. First, each inverter took only 18.4 ps. The curves of the current were right, so something had to be missing in the charges. It was two small things: the field at the outer edge of the gate, and the junctions. BSIM4 lists both values, and with them, it was right without any fitting to the ring.

There's a detail in the voltages, too. They go up to 1.26 V, more than the supply of 1.2 V. If the gate jumps up, the overlap at the edge pushes the drain up with it. BSIM4 shows the same, 1.25 V. A capacitor to ground, as in the last post, can never do that.

## And BSIM?

My model has 12 numbers for a kind of transistor. ngspice knows 888 for BSIM4. Why so many?

- **Every size.** My numbers are only right for a channel of 90 nm. A design has many lengths and widths. More than half of the 888 only say how the others change with them.
- **Every temperature.** At 100 °C, a transistor leaks far more than at 27 °C.
- **More effects.** Current through the oxide, resistance of source and drain, noise, stress in the crystal, and much more.
- **Smooth everywhere.** My formula has a small kink where drain and source change their roles. In an amplifier, that can matter.

A manufacturer measures many test transistors, and fits the parameters to them. The result is part of what a designer gets for a process. The formulas themselves are public, and that's the point: the same parameters give the same transistor in every simulator. For the newest transistors, which have the gate on three or four sides, there's a successor, BSIM-CMG.

All this has a price. One calculation of level 1 takes 2 ns, my model 0.2 µs, and BSIM4 in ngspice about 0.6 µs. (One core of my cloud machine, with slopes, mine with charges.) That's why most of the time of a circuit simulation goes into the transistors, as seen in the last post.

## Quick review

**What is a transistor model?** Formulas that give the currents and charges for the voltages at the four ends.

**What is the subthreshold current?** The current that still flows below the threshold. It gets 10 times smaller for each 60 to 70 mV less at the gate.

**What does the speed limit of the electrons change?** In a short transistor, the current grows nearly in a straight line with the gate voltage, not with its square.

**What is DIBL?** In a short transistor, the drain helps to open the channel. That lowers the threshold, and mostly increases the leakage.

**What is automatic differentiation?** Each number carries its slopes along, and each operation applies the rules of calculus to them. The result is exact.

**Why does a model use charges, and not capacitances?** With charges, nothing gets lost between two steps.

## Key points

- A wrong model gives a wrong answer, with many digits.
- One smooth formula is better than three regions with corners.
- Let the computer do the derivatives.
- If the currents are right and the speed is wrong, look at the charges.

## References

- H. Shichman and D. A. Hodges, [Modeling and simulation of insulated-gate field-effect transistor switching circuits](https://doi.org/10.1109/JSSC.1968.1049902), IEEE Journal of Solid-State Circuits 3(3), 1968. Level 1.
- D. E. Ward and R. W. Dutton, [A charge-oriented model for MOS transistor capacitances](https://doi.org/10.1109/JSSC.1978.1051123), IEEE Journal of Solid-State Circuits 13(5), 1978. Charges instead of capacitances.
- B. J. Sheu, D. L. Scharfetter, P.-K. Ko and M.-C. Jeng, [BSIM: Berkeley short-channel IGFET model for MOS transistors](https://doi.org/10.1109/JSSC.1987.1052773), IEEE Journal of Solid-State Circuits 22(4), 1987. The first BSIM.
- C. C. Enz, F. Krummenacher and E. A. Vittoz, [An analytical MOS transistor model valid in all regions of operation and dedicated to low-voltage and low-current applications](https://doi.org/10.1007/BF01239381), Analog Integrated Circuits and Signal Processing 8, 1995. The EKV model.
- W. Liu, X. Jin, K. M. Cao and C. Hu, [BSIM4.1.0 MOSFET Model: User's Manual](http://www2.eecs.berkeley.edu/Pubs/TechRpts/2000/3884.html), UC Berkeley, Memorandum ERL-M00/48, 2000. All the formulas.
- H. Vogt, G. Atkinson, D. Warning and P. Nenzi, [Ngspice User's Manual](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml). The program that calculated the gray curves.
