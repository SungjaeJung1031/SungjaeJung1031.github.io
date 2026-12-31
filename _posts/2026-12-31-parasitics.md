---
layout: post
topic: circuit-simulation
order: 9
title: "Layout and parasitics: what the drawing adds to the circuit"
nav_title: "Layout and parasitics"
date: 2027-01-01 00:20:00 +0900
blurb: "A chip is drawn as rectangles. How to find the circuit in them, why every shape brings a resistor or a capacitor that nobody asked for, and how a wire disturbs its neighbor."
permalink: /blog/scientific-computing/parasitics
---

A factory can't build a netlist. It needs a drawing: which shape goes where, on which layer. That's the **layout**. And from the moment it exists, the circuit isn't the same any more. Every shape has a resistance, and a capacitance to everything around it. Nobody asked for them, so they are called **parasitics**. They come from the geometry alone.

This is the layout of an inverter, seen from above. On the right is the circuit that a small program finds in the rectangles. Move the sliders, look at the three views, and then try the two mistakes:

<div class="layout-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/parasitics/demo.png' | relative_url }}" alt="The layout of an inverter as colored rectangles, with the netlist of its two transistors beside it" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/layout-extract.js' | relative_url }}" defer></script>

## Reading a layout

Every color is a **layer**, a step in the factory:

<div style="overflow-x:auto;">
<img src="{{ '/assets/img/content/parasitics/inverter.svg' | relative_url }}" alt="On the left, the circuit of an inverter with a p and an n transistor. On the right, a transistor from the side: source and drain in the silicon, the poly gate above on a very thin insulator, and contacts up to the metal" style="width:100%; min-width:600px; max-width:760px;" />
</div>

- **Diffusion** is silicon with other atoms mixed in, so that it conducts. Source and drain are made of it.
- **Poly** is the material of the gates.
- **Metal** makes the wires. There are many layers of it, here only the lowest one.
- A **contact** goes from the metal down to poly or diffusion. Without it, they cross without touching.
- The **n-well** is a region of the silicon. Diffusion inside of it makes p transistors, outside n transistors.

There is no layer for transistors. **Where poly crosses diffusion, there's a transistor.** The gate is above, and the piece below becomes the channel. In the demo, that's the second view.

So the two most important numbers of a transistor are simply lengths in the drawing. The width of the poly is L. The width of the diffusion below it is W.

A drawing is flat, but the chip isn't. This is the same inverter with its height. Drag to turn it. Then go through the buttons, and see where the parasitics are, and why:

<div class="cell-3d" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/parasitics/cell.png' | relative_url }}" alt="The inverter in 3D: diffusion in the silicon, the poly gate across it, contacts, and metal on top" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/chip-3d.js' | relative_url }}" defer></script>

All of them have the same reason. **Two conductors with an insulator in between are a capacitor, and every conductor is a resistor.** Nobody has to draw them. (The heights are my own choice, to make it easy to see.)

## From rectangles back to a circuit

A layout is drawn by people or by a [place and route](/blog/scientific-computing/place-and-route) tool. Both make mistakes. So another program looks at the finished drawing and finds the circuit in it, without knowing what it should be. That's called **extraction**.

Mine cuts the plane at every edge of every shape. In each of the resulting tiles, nothing changes any more: a layer is there, or it isn't. The rest is simple:

```cpp
// Where poly crosses diff, there's a channel.
// It cuts the diff into source and drain.
for (std::size_t t = 0; t < tiles; ++t)
  if (on[poly][t] && on[diff][t]) channel[t] = true, on[diff][t] = false;

// Tiles that touch on the same layer belong together.
for (const Layer l : {diff, poly, metal1, metal2}) join_neighbours(on[l], l);

// A contact connects two layers.
for (std::size_t t = 0; t < tiles; ++t)
  if (on[contact][t] && on[metal1][t]) {
    if (on[poly][t]) join(id(poly, t), id(metal1, t));
    else if (on[diff][t]) join(id(diff, t), id(metal1, t));
  }
```

1. Taking the channel out of the diffusion is the important step. Otherwise, source and drain would be one piece, and every transistor a short circuit.
2. `join` puts two tiles into the same group (a *union-find*). At the end, every group is a **net**. The third view of the demo shows them.
3. Every group of channel tiles is a transistor. W is the length of its edge to the source or drain, and L is its area divided by W.

Then the found circuit is compared with the intended one. This is called **LVS**, layout versus schematic. In the demo, forget a contact: the drawing looks nearly the same, but the output has fallen apart into two nets. No simulation of the original netlist would ever show this, since the mistake is only in the drawing.

To check my program, I gave the inverter and a NAND gate to KLayout, an open source tool for layouts. It finds the same six transistors, with the same connections and the same sizes.

## The first parasitics: source and drain

Now move the slider for the length of source and drain. W and L stay the same. For the circuit, nothing has changed. But `ad`, `as`, `pd` and `ps` have. These are the area and the perimeter (the length of the edge) of drain and source.

They matter, since between the diffusion and the silicon below is a capacitor. A larger area means more charge that has to be moved at every switching. How much is it? I built a ring of five inverters from this layout, and measured with ngspice and BSIM4 how long one round of the signal takes:

| what the simulation knows | period of the ring | |
|---|---:|---:|
| only W and L | 216 ps | |
| also the sizes of source and drain | 253 ps | +17% |
| also the metal inside of the cell | 265 ps | +23% |

So the real ring is 23% slower than the circuit that was drawn with symbols. And there isn't even a wire between the inverters yet.

## A wire in its surroundings

The resistance of a wire is easy: material times length, divided by the area of its cross-section. For the wires here, 0.14 µm wide and 0.25 µm thick, that's 0.7 Ω per µm.

The capacitance is harder. It depends on everything nearby. This is a cut through a wire that comes towards you. It has 1 V, everything else 0 V. The color shows the voltage in the insulator between them:

<div class="field-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/parasitics/field.png' | relative_url }}" alt="A cut through three wires between two layers. The voltage around the middle wire goes down in steps, and is squeezed between it and its neighbors" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/wire-field.js' | relative_url }}" defer></script>

How do you calculate that? In an insulator, the voltage at each point is the mean of the voltages around it. We had this twice already, for equal [resistors](/blog/scientific-computing/stamping), and for gates that are held by springs. So put a grid over the cut, and replace each point by the mean of its four neighbors, until nothing changes:

```cpp
const double mean = (v[k - 1] + v[k + 1] + v[k - nx] + v[k + nx]) / 4;
v[k] += omega * (mean - v[k]);  // omega 1.9: go further than the mean
```

With `omega` above 1, each point goes too far on purpose. That sounds wrong, but it saves most of the rounds (*successive over-relaxation*). Then the charge on a wire is the sum of all voltage differences at its surface, times a constant of the insulator. And with 1 V, the charge is the capacitance.

**Is it right?** There's a case with an exact solution: a square inside of a square of twice the size. My result is 10.238, the exact one 10.234. And for a single wire above a plane, a well-known formula by Sakurai and Tamaru gives the same within 2.3%.

## The neighbors have most of it

Play with the distance and the thickness. For two neighbors at the smallest distance, here 0.14 µm:

| distance | capacitance per µm | to the neighbors |
|---:|---:|---:|
| 0.14 µm | 0.236 fF | 68% |
| 0.28 µm | 0.174 fF | 41% |
| 0.56 µm | 0.156 fF | 13% |

Modern wires are higher than wide. This keeps the resistance low, but turns the sides of two neighbors into a capacitor. More than two thirds of the capacitance is not to the ground, but to somebody who has a signal of its own.

A real chip has kilometers of wire. Nobody solves the field for all of it. Instead, tools solve it once for many typical cross-sections, put the results into a table, and then only look up: is there a wire on the track beside this one? I did the same for the multiplier of the last post, with its 3.9 mm of wire:

| 672 gates, the slowest path | |
|---|---:|
| no wires | 1.88 ns |
| 0.2 fF per µm, my guess in the last post | 1.99 ns |
| extracted, all neighbors are quiet | 1.97 ns |
| extracted, all neighbors switch against it | 1.99 ns |

Here, the guess was good enough. The wires are short, and few run side by side: 25% of the capacitance is between wires, and not 68%. The resistance costs less than a picosecond. That's not always so.

## Long wires

Double the length of a wire, and both R and C double. So the time, R times C, becomes four times as much:

| length | an inverter and the wire behind it |
|---:|---:|
| 0.5 mm | 90 ps |
| 1 mm | 171 ps |
| 2 mm | 428 ps |
| 4 mm | 1323 ps |

For short wires, the inverter is the slow part. For long ones, it hardly matters how strong it is.

The first idea for a formula is that the full C has to be charged through the full R. That's too pessimistic: the charge for the beginning of the wire doesn't go through all of it. In 1948, W. C. Elmore found a simple rule. **For each resistor, multiply it by all the capacitance behind it, and add everything up:**

```cpp
double elmore = 0;
for (int i = 0; i < pieces; ++i) {
  double behind = 0;
  for (int k = i; k < pieces; ++k) behind += c[k];
  elmore += r[i] * behind;
}
```

For a wire in many pieces, that's 0.5 RC. The simulation gives 0.38 RC until the end reaches half of the voltage. So Elmore's delay is on the safe side, and it needs no simulation at all. In the simulation, five pieces are enough: 20 or 40 pieces change the result by less than 0.2%.

**What helps against long wires?** Cut them. An inverter in between starts with a fresh signal, and four short wires have four times a sixteenth of the time. For the 4 mm:

| inverters in between | |
|---:|---:|
| none | 1323 ps |
| 1 | 891 ps |
| 3 | 697 ps |
| 7 | 667 ps |

They are called **repeaters**. At some point, their own delay eats up the gain. (An odd number of them turns the signal around, so it has to be corrected somewhere.)

## When the neighbor switches

We've seen that most of the capacitance of a wire is between it and its neighbors. Here are three wires side by side. The one in the middle is ours. The red capacitors are the ones between the wires, the gray one goes to the layer below. The color shows the voltage: gray is 0 V, orange is 1.2 V. Press the buttons:

<div class="wires-3d" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/parasitics/wires.png' | relative_url }}" alt="Three wires side by side in 3D, with red capacitors between them, and a gray one to the layer below" style="width:100%; height:auto;" />
</div>

One rule explains all of it: **the charge on a capacitor depends on the difference between its two sides.** Charge has to flow only if this difference changes. So let's look at the difference while our wire goes from 0 V to 1.2 V:

| the two neighbors | difference before | after | change |
|---|---:|---:|---:|
| rise, too | 0 V | 0 V | 0 V |
| stay at 0 V | 0 V | 1.2 V | 1.2 V |
| fall from 1.2 V to 0 V | −1.2 V | 1.2 V | 2.4 V |

1. **They rise, too.** Both sides of the red capacitors go up together. The difference stays 0, and no charge is needed. Our inverter only has to charge the gray ones.
2. **They stay.** The red capacitors are charged from 0 to 1.2 V, like any other one.
3. **They fall.** The red capacitors were charged the other way around. They have to be emptied first, and then filled again. That's twice the charge.

The charge comes through the inverter that drives our wire, and it can only deliver so much at a time. More charge means more time. For wires of 0.5 mm, the capacitors to the layers below and above have 37 fF, and those to the two neighbors 81 fF. For the inverter, this looks like:

| the two neighbors | capacitance | simulated delay |
|---|---:|---:|
| rise, too | 37 + 0 = 37 fF | 42 ps |
| stay at 0 V | 37 + 81 = 118 fF | 65 ps |
| fall | 37 + 2 · 81 = 198 fF | 103 ps |

The factor between the first and the last is 2.4. It's the same wire, and the same inverter.

**And if our wire does nothing at all?** That's the last button. Our wire should stay at 0 V, and only the neighbors rise. A capacitor can't change its difference at once. So for a moment, it takes our wire with it, like a boat that is lifted by the wave of another one. Our own inverter holds against it, and pulls the wire back to 0 V. But until then, it gets up to 0.27 V:

<img src="{{ '/assets/img/content/parasitics/crosstalk.svg' | relative_url }}" alt="Two charts. On the left, our wire rises in three different speeds, and reaches half of the voltage after 42, 65 and 103 picoseconds. On the right, it should stay at 0 volts, but goes up to 0.27 volts for a moment while the neighbors rise" style="width:100%; max-width:760px;" />

Both effects are called **crosstalk**. With a supply of 1.2 V, 0.27 V still counts as a 0 for the next gate. With longer wires or a weaker inverter, it might not.

In the simulator, there are no 3D wires, of course. Each wire is a chain of small resistors. The red and gray capacitors sit at every node between them:

<div style="overflow-x:auto;">
<img src="{{ '/assets/img/content/parasitics/coupling.svg' | relative_url }}" alt="Two wires as circuits. Each is a chain of resistors between two inverters. Capacitors connect one wire with the other at every point, and with the ground" style="width:100%; min-width:600px; max-width:760px;" />
</div>

That's why timing analysis has to know who can switch at the same time as whom. And that's why sensitive signals, like a clock, get more distance, or a grounded wire on both sides: a neighbor that never moves.

## Back into the simulator

At the end, all of it is written down as a netlist again: the found transistors with their areas, and thousands of small resistors and capacitors. For this, there's a format of its own, **SPEF**. The simulation with it is called **post-layout**, and only its result counts.

It's much slower, too. One wire becomes many nodes. So extraction tools make the network smaller, and replace long chains by a few parts with nearly the same behavior.

What's missing here? My extraction only knows neighbors in the same layer, and the layers above and below count as solid planes. Real tools look at all of it in three dimensions. And one group of wires, I haven't mentioned at all: those of the supply. They carry the current of everybody at once, and their resistance is a problem of its own. That's the topic of the next post.

## Quick review

**What is a layout?** The drawing of a chip: shapes on layers, from which the factory makes its masks.

**Where is the transistor in a layout?** Where poly crosses diffusion. Nobody draws it as a thing of its own.

**What is extraction?** Finding the transistors, the connections and the parasitics in the finished drawing.

**What is LVS?** The comparison of the found circuit with the intended one.

**What does the capacitance of a wire depend on?** On its width, thickness and length, the distance to its neighbors, and the layers above and below.

**What is Elmore's delay?** The sum over all resistors, each times the capacitance behind it. A quick estimate for wires, on the safe side.

**What is crosstalk?** A switching wire moves the voltage of its neighbor through the capacitance between them, or makes it faster or slower.

## Key points

- Parasitics are geometry. The circuit doesn't show them, the layout does.
- Check the result, not the intention: extract the drawing, and compare.
- The time of a wire grows with the square of its length. Cut long ones.
- The delay of a wire also depends on what its neighbors are doing.

## References

- T. Sakurai and K. Tamaru, [Simple formulas for two- and three-dimensional capacitances](https://doi.org/10.1109/T-ED.1983.21093), IEEE Transactions on Electron Devices 30(2), 1983. The formula that I compare with.
- W. C. Elmore, [The transient response of damped linear networks with particular regard to wideband amplifiers](https://doi.org/10.1063/1.1697872), Journal of Applied Physics 19(1), 1948. The delay.
- P. Penfield and J. Rubinstein, [Signal delay in RC tree networks](https://doi.org/10.1109/DAC.1981.1585417), Design Automation Conference, 1981. Limits for the delay of wires with branches.
- A. B. Kahng, J. Lienig, I. L. Markov and J. Hu, [VLSI Physical Design: From Graph Partitioning to Timing Closure](https://doi.org/10.1007/978-3-030-96415-3), 2nd edition, Springer, 2022. A textbook on layout.
- [KLayout](https://www.klayout.de/), an open source viewer and editor for layouts, with an extraction of its own.
