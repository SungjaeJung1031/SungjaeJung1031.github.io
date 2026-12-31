---
layout: post
topic: circuit-simulation
order: 8
title: "Place and route: 672 gates look for a place"
nav_title: "Place and route"
date: 2026-12-31 23:50:00 +0900
blurb: "A list of gates says nothing about where they are. Springs and random swaps find good places, and a maze search connects them. What a bad placement costs: almost 9 times the wire, and two thirds more time."
permalink: /blog/scientific-computing/place-and-route
---

So far, the circuits of this series were lists: this gate is connected to that one. A real chip needs more. Every gate needs a place, and every connection a wire that goes around all others. The first step is called **placement**, the second one **routing**.

This is the adder from [the first post](/blog/scientific-computing/chip-simulation), as 42 gates. The green ones are inverters with one input, the blue ones NAND gates with two. The gray **pads** at the border are the connections to the outside. Go through the buttons from left to right. Then try **Random** and **Route**, without anything in between:

<div class="place-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/place-and-route/demo.png' | relative_url }}" alt="42 gates of an adder in rows, connected by orange wires that run left and right and blue wires that run up and down" style="width:100%; max-width:520px; height:auto;" />
</div>
<script src="{{ '/assets/js/place-route.js' | relative_url }}" defer></script>

The same steps in C++ are in [circuit-simulation](https://github.com/SungjaeJung1031/circuit-simulation). For the numbers below, I use something larger: a multiplier for two numbers of 8 bits. The open source program Yosys made 672 gates of it.

## What's a good placement?

Short wires. They need less space, less energy, and they are faster. But the real wires don't exist yet during the placement, and routing takes too long to try it for every idea. So you need an estimate.

A **net** is everything that is connected to one another: the output of a gate, and all inputs that listen to it. Draw the smallest box around all pins of a net. The wire has to get from one side to the other, both ways. So it needs at least the width plus the height of the box:

```cpp
double box_length(const Design& d, const Placement& at, std::size_t net) {
  double left = 1e9, right = -1e9, top = 1e9, bottom = -1e9;
  for (const Pin& p : d.nets[net].pins) {
    left = std::min(left, at[p.cell].x), right = std::max(right, at[p.cell].x);
    top = std::min(top, at[p.cell].y), bottom = std::max(bottom, at[p.cell].y);
  }
  return right - left + bottom - top;
}
```

`Placement` has an x and a y for each cell, and a **cell** is a gate or a pad. The sum over all nets is what we want to get small. The literature calls it **HPWL**, half-perimeter wire length.

Trying all placements is hopeless. For the 42 gates on 64 places, there are about 10<sup>68</sup>.

## Step 1: springs

Imagine that every connection is a spring that pulls its gates together. The pads are nailed to the border. Let go, and wait until nothing moves any more.

There's no need to simulate the movement. At rest, every gate sits exactly in the middle of what pulls it. So just put it there, one round after the other, until nothing changes:

```cpp
double moved;
do {
  for (std::size_t n = 0; n < d.nets.size(); ++n) middle[n] = mean_of_pins(n);
  moved = 0;
  for (std::size_t c = d.pads; c < d.cells.size(); ++c) {
    const Point p = mean_of_nets(d.cells[c], middle);
    moved = std::max({moved, std::abs(p.x - at[c].x), std::abs(p.y - at[c].y)});
    at[c] = p;
  }
} while (moved > 1e-4);
```

(The code in this post is shortened. The whole is in `place.hpp`, `route.hpp` and `timing.hpp`.) Gates pull at the middle of a net, and not directly at each other, because a net can have more than two pins.

If this looks familiar, it should. "The mean of the neighbors" is also the voltage between equal resistors:

<img src="{{ '/assets/img/content/place-and-route/springs.svg' | relative_url }}" alt="Above, two gates between two pads, held by three springs, at the positions 3 and 6. Below, the same as a circuit: three equal resistors between 0 and 9 volts, with 3 and 6 volts in between" style="width:100%; max-width:760px;" />

So a placement is a circuit. Pads are voltage sources, springs are resistors, and the voltages are the positions, once for x and once for y. Every spring is [stamped](/blog/scientific-computing/stamping) like a resistor, into the same kind of matrix. A test in the repo gives the springs of the adder to the circuit simulator of this series. It finds the same places, up to 0.00001.

But now, the gates lie on top of each other in the middle. The springs know nothing about their size.

## Step 2: spread out

Cut the chip into a left and a right half. Sort the gates by x, and give the first half of them to the left side, and the rest to the right one. Do the same with each part again, this time with above and below. Go on until every part is a single place, with at most one gate.

This way, neighbors mostly stay neighbors. The wires still get longer, from 2.2 to 5.2 mm.

## Step 3: swap

Now the details. Take a gate at random and a place at random, and swap what's there. Are the wires shorter? Keep it. If not, undo it.

That alone gets stuck. After some time, no single swap helps, although a much better placement exists. Two steps would be needed to get there, and the first one makes it worse. So bad swaps are accepted, too, sometimes:

```cpp
const double change = length_after - length_before;
if (change <= 0 || random01() < std::exp(-change / temperature)) keep();
else undo();
```

1. At a high **temperature**, nearly everything is accepted. At a low one, only improvements.
2. The temperature starts high, and goes down by 10% again and again.
3. Only the nets of the two gates have to be measured again, not all 688. That makes a try cost about 0.13 µs, and it needs a lot of them: 2.3 million for this circuit.
4. If few swaps are accepted, the gates are tried at closer places. The big picture is done by then.

The idea comes from metals. If they cool down slowly, their atoms find a good order. This is called annealing, and so this method has the name **simulated annealing**. Chips were one of the first examples in the paper that made it known, in 1983.

<img src="{{ '/assets/img/content/place-and-route/multiplier.png' | relative_url }}" alt="Two placements of the multiplier with straight lines for all connections. The random one is a dense tangle over the whole chip. In the other one, most lines are short" style="width:100%; max-width:760px;" />

| 672 gates | wires (estimate) | time |
|---|---:|---:|
| random | 28.6 mm | |
| springs, spread out | 5.2 mm | 0.01 s |
| springs, spread out, swaps | 3.3 mm | 0.3 s |
| random, swaps from a high temperature | 3.3 mm | 0.5 s |

So are the springs of any use? The last row gets there without them. With 2,998 gates (16 bits), it's even 9% better, but needs twice the time, 4 s instead of 2. That's the point: swaps look at one gate at a time. For millions of gates, that takes too long, and the springs with their view of the whole chip do most of the work.

## Routing: a way through the maze

Now the real wires. The chip becomes a grid, 6 x 6 squares for each gate. The wires run in layers above the gates. In the lowest one, they only go left and right, in the next one only up and down. A **via** connects both, a small vertical piece of metal. Because of these fixed directions, wires can cross.

How do you find a way from one pin to another one? The classic answer is from 1961:

<img src="{{ '/assets/img/content/place-and-route/maze.svg' | relative_url }}" alt="A grid with obstacles. Each square has the number of steps from A. The wave flows around the obstacles until it reaches B after 19 steps, and the way back always goes to a smaller number" style="width:100%; max-width:760px;" />

If there's a way, this finds a shortest one. My router does the same with three additions:

- **Costs instead of steps.** A via costs as much as three squares. With different costs, it's no longer a simple wave. A priority queue always continues at the cheapest square. That's Dijkstra's algorithm.
- **A direction.** What's left to the goal is added to the cost, so that it doesn't search on the wrong side. That's A*.
- **Many pins.** If a net has more than two, the next search starts from everything that's connected already.

## When all want the same square

One wire is easy. But the first ones take the best ways, and the last ones find everything closed. And what's the right order? Nobody knows.

A better idea is to let them negotiate. In the first round, everybody takes the best way, and wires may share a square. Then the shared squares get more expensive. Everybody who has one looks for a new way, and this repeats:

```cpp
double cost(int s) const {
  return (1 + past[s]) * (1 + now * used[s]);
}
```

1. `used` is how many other nets are in this square at the moment. `now` grows with every round. In the beginning, sharing is cheap, later nearly impossible.
2. `past` counts the rounds in which this square was shared. It never forgets. So also a square that is free right now gets a bad reputation.
3. A net with an easy way around soon takes it. The one that really needs the square stays.

For the multiplier with the good placement, 197 squares are shared after the first round, then 28, then 2, then none. That takes 0.04 s for 688 nets, in only two layers.

At the end, another function looks at the result as if a stranger had made it: is every net connected, and does no net touch another one? Every router should have such a check.

**And the random placement?** In two layers, it's impossible. It needs about 116,000 squares, but there are only 69,000. With four layers, it still didn't work after 15 rounds. With six, it did, in 12 s. A router can't repair a bad placement.

## What it does to the speed

A wire has a capacitance, and the gate before it has to charge it. I use 0.2 fF per µm, a usual size. One square is 0.28 µm, so a gate is 1.7 µm wide. That fits roughly to the [transistors with a channel of 90 nm](/blog/scientific-computing/transistor-models) that the gates are made of. (1 fF is 10<sup>-15</sup> F. An input of a NAND gate has 3.9 fF here.)

To simulate all transistors for all possible inputs would take forever. But there's a shortcut. First, I simulate each kind of gate alone, with a small and a large load. A line through both gives a formula, for example for a NAND gate whose output rises:

*delay = 26.3 ps + 2.5 ps for each fF*

Then go through the circuit. A gate can't be ready before its latest input is:

```cpp
double latest(std::size_t net) {
  if (is_input(net)) return 0;
  if (known[net]) return time[net];
  const Cell& gate = driver_of(net);
  double last = 0;
  for (std::size_t k = 1; k < gate.nets.size(); ++k)  // nets[0] is the output
    last = std::max(last, latest(gate.nets[k]));
  known[net] = true;
  return time[net] = last + fixed + per_farad * load[net];
}
```

This is **static timing analysis**. Static, because nothing is simulated: no inputs, no zeros and ones, just the longest path. The clock of a chip can't be faster than that. (The real function treats rising and falling outputs separately.)

Is it right? I gave all 2,224 transistors to ngspice, with BSIM4 as their model, a capacitor for each wire, and 20 pairs of numbers. The table shows the time from the input to the last change at the output:

| 8 x 8 bits | timing analysis | ngspice, slowest of 20 |
|---|---:|---:|
| without wires | 1.88 ns | 1.27 ns |
| good placement | 1.98 ns | 1.36 ns |
| random placement | 2.97 ns | 2.26 ns |

- All 60 products were right. So the list of gates really is a multiplier.
- The analysis is always above the simulation, as it should be. It assumes the worst path, and 20 random pairs don't have to use it. Maybe no pair does: such a **false path** exists only on paper. And it calculates with my own transistor model, not with BSIM4.
- **The placement decides.** The gates are the same. With good places, the multiplier needs 7% more time than without wires. With random ones, it's 78%.
- The analysis takes a fraction of a millisecond. ngspice needed four to five minutes for each row.

For the random placement, I had to use the estimated lengths, since it can't be routed in four layers.

## What a real tool does in addition

My chip is a toy. Real cells have the same height, but different widths, and stand in rows. Between them are the wires for the supply. The clock gets its own tree of wires, so that it arrives everywhere at the same time. The placement looks at the slowest paths first, not just at the length, and replaces weak gates by stronger ones. And a modern process has more than ten layers, and thousands of rules about how close things may be. If you want to try one, OpenROAD is open source.

I've also left something out on purpose. My wires only have a capacitance to the ground. Real ones have a resistance, too, and a capacitance to their neighbors. That's the topic of the next post.

## Quick review

**What are placement and routing?** Placement gives each gate a place on the chip. Routing connects them with wires that don't touch each other.

**How do you judge a placement without wires?** With half the way around the smallest box that contains all pins of a net.

**What do springs have to do with a circuit?** At rest, each gate is at the mean of its neighbors, like the voltage between equal resistors. It's the same matrix.

**Why does simulated annealing accept bad swaps?** To get out of places where no single swap helps.

**How do hundreds of nets agree on their ways?** They may share squares at first. Shared ones get more expensive every round, until everybody has an own way.

**What is static timing analysis?** It adds up the delays along the longest path, without simulating any inputs.

## Key points

- Placement decides most of it. Routing can't repair a bad one.
- A cheap estimate that you can calculate millions of times beats an exact number that takes too long.
- If many want the same thing, a rising price finds a solution without any order.
- A method that sees everything makes the plan, and one that sees details finishes it.

## References

- C.-K. Cheng and E. S. Kuh, [Module placement based on resistive network optimization](https://doi.org/10.1109/TCAD.1984.1270078), IEEE Transactions on Computer-Aided Design 3(3), 1984. Placement as a circuit of resistors.
- S. Kirkpatrick, C. D. Gelatt and M. P. Vecchi, [Optimization by simulated annealing](https://doi.org/10.1126/science.220.4598.671), Science 220(4598), 1983. The method, with chips as an example.
- C. Sechen and A. Sangiovanni-Vincentelli, [The TimberWolf placement and routing package](https://doi.org/10.1109/JSSC.1985.1052337), IEEE Journal of Solid-State Circuits 20(2), 1985. Annealing for real chips.
- C. Y. Lee, [An algorithm for path connections and its applications](https://doi.org/10.1109/TEC.1961.5219222), IRE Transactions on Electronic Computers EC-10(3), 1961. The wave in the maze.
- L. McMurchie and C. Ebeling, [PathFinder: a negotiation-based performance-driven router for FPGAs](https://doi.org/10.1109/FPGA.1995.242049), 1995. The nets that negotiate.
- R. B. Hitchcock, [Timing verification and the timing analysis program](https://doi.org/10.1109/DAC.1982.1585558), Design Automation Conference, 1982. Early timing analysis.
- A. B. Kahng, J. Lienig, I. L. Markov and J. Hu, [VLSI Physical Design: From Graph Partitioning to Timing Closure](https://doi.org/10.1007/978-3-030-96415-3), 2nd edition, Springer, 2022. A textbook on all of this.
