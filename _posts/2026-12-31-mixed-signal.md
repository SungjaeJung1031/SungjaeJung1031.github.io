---
layout: post
topic: circuit-simulation
order: 7
title: "Mixed-signal simulation: two simulators, one time"
nav_title: "Mixed-signal simulation"
date: 2026-12-31 23:35:00 +0900
blurb: "A digital simulator jumps from event to event, an analog one goes in small steps. A PLL needs both. How they agree on the time, why a step sometimes has to go back, and how a shaking supply gets into the clock."
permalink: /blog/scientific-computing/mixed-signal
---

The [PLL of the last post](/blog/scientific-computing/pll) is half digital and half analog. Its flip-flops only know 0 and 1. Its filter and its oscillator live on voltages and currents. How do you simulate such a circuit?

Everything as transistors would work, but it's slow. Everything as formulas is fast, but knows only what you've put in. **Mixed-signal simulation** takes the best of both: a digital simulator for the digital blocks, and an analog one for the rest, running together.

The difficulty is the time. A digital simulator jumps from one event to the next. An analog one goes in steps of its own choice. And each of them can change what the other one is doing at any moment.

The smallest circuit that shows this has just one gate. It charges a capacitor. When the voltage gets above the threshold, the gate switches to 0, a little later, and the capacitor discharges again. Press **Next** and see who does what:

<div class="mixed-demo" style="max-width:760px; margin-bottom:1em;">
<img src="{{ '/assets/img/content/mixed-signal/demo.png' | relative_url }}" alt="Above, the voltage of a capacitor that rises and falls around a threshold, with a dot for each step. Below, the digital output of the gate" style="width:100%; height:auto;" />
</div>
<script src="{{ '/assets/js/mixed-steps.js' | relative_url }}" defer></script>

## The digital side

A digital simulator needs no small steps, since nothing happens between two events. All it needs is a list of changes, sorted by time:

```cpp
struct Event {
  double time;
  long order;  // of two events at the same time, the one planned first
  std::size_t signal;
  bool value;
  bool operator<(const Event& o) const {
    return time != o.time ? time > o.time : order > o.order;
  }
};

class Digital {
 public:
  std::size_t signal(bool value) {
    values_.push_back(value);
    watchers_.emplace_back();
    return values_.size() - 1;
  }
  bool operator[](std::size_t s) const { return values_[s]; }
  void watch(std::size_t s, std::function<void()> f) { watchers_[s].push_back(f); }
  void set(std::size_t s, bool value, double delay) {
    events_.push({time_ + delay, order_++, s, value});
  }
  double next() const { return events_.empty() ? 1e300 : events_.top().time; }

  void run_until(double end) {
    while (next() <= end) {
      const Event e = events_.top();
      events_.pop();
      time_ = e.time;
      if (values_[e.signal] == e.value) continue;  // nothing new
      values_[e.signal] = e.value;
      for (const auto& f : watchers_[e.signal]) f();
    }
    time_ = end;
  }

 private:
  std::vector<char> values_;
  std::vector<std::vector<std::function<void()>>> watchers_;
  std::priority_queue<Event> events_;
  double time_ = 0;
  long order_ = 0;
};
```

1. `std::priority_queue` always gives the largest element first. So `operator<` is turned around: the *earlier* event counts as the larger one.
2. A signal has **watchers**, functions that are called when it changes. A gate is nothing more than such a function. It calculates its output, and plans it for a little later:

```cpp
void and_gate(Digital& g, std::size_t a, std::size_t b, std::size_t out,
              double delay) {
  const auto update = [&g, a, b, out, delay] { g.set(out, g[a] && g[b], delay); };
  g.watch(a, update);
  g.watch(b, update);
}
```

A flip-flop is just as short. The divider and the detector of the PLL are six of them, with an AND gate and a few inverters. All big digital simulators work like this at their core.

## Between the two worlds

Two kinds of translators connect them:

- **From analog to digital:** a node is watched. If its voltage crosses a threshold, that's an event.
- **From digital to analog:** a source of voltage or current follows a signal. It doesn't jump, but changes within a short time, here 20 ps. A real gate needs time, too. And the analog side doesn't like jumps.

In the PLL, there are just three of them. The voltage of the ring becomes the clock of the divider. `up` and `down` switch the two current sources of the pump.

In **Verilog-AMS**, the language for such circuits, the first one looks like this:

```verilog
module comparator(out, in);
  input in;  electrical in;    // a voltage
  output out;  reg out;        // a bit
  parameter real threshold = 0.3;

  always @(cross(V(in) - threshold, +1)) out = 1;
  always @(cross(V(in) - threshold, -1)) out = 0;
endmodule
```

`electrical` belongs to the analog world, `reg` to the digital one, and `cross` is the door between them. If you connect both worlds without such a module, the simulator puts one in by itself.

## Who goes first?

Now to the time. These are the rules, the same as in the demo:

1. **The digital side goes first**, and works off all events that are due now.
2. **The analog side takes one step.** It may be as long as its accuracy allows, but never past the next digital event. At this event, something might change.
3. **Did a voltage cross a threshold in this step?** Then the step was too long. The digital side might have reacted in between. So the analog side **goes back**, and takes a shorter step that ends exactly at the crossing. Then it reports the event.
4. Start again.

```cpp
while (analog.time() < stop) {
  digital.run_until(analog.time());
  const auto before = analog.save();
  analog.step(std::min(digital.next(), stop));  // not past the next event

  double crossing;
  while (crossed_a_threshold(crossing)) {  // too far: go back, and stop there
    analog.restore(before);
    analog.step(crossing);
  }
  tell_the_digital_side();
}
```

(This is shortened. In the repo, it's the class `Mixed`.) To go back, the analog side has to remember everything about its last point: the voltages, but also the slopes and the history that the next step needs. And when the crossing time comes from a straight line between both ends of the step, it isn't exact at once. So this is repeated until the voltage at the end of the step is at the threshold, up to 0.00001 V.

## The price of not going back

Rule 3 looks like a lot of effort. Couldn't you just report the crossing at the end of the step? In the demo, switch off **find the exact crossing**, and look at the periods.

In the PLL, it's worse, since the steps are different each time. I measured the periods of the oscillator after it has settled. In a perfect clock, they are all the same. The random deviation is called **jitter**:

| | mean deviation of a period |
|---|---:|
| exact crossings | 0.1 ps |
| at the end of the step | 4.8 ps |
| the same, with 10 times less error allowed | 2.1 ps |

A designer would see 4.8 ps of jitter, and start to look for the reason in the circuit. But it isn't there. The simulator has made it. And smaller steps don't help much: they double the time, and still leave 20 times too much.

## The PLL

Now the whole loop. It makes 1.28 GHz from 80 MHz. The oscillator is a ring of five inverters, with the [transistor model](/blog/scientific-computing/transistor-models) that was fitted to BSIM4. An eleventh transistor gives the ring its current, as much as the control voltage allows. The filter is made of R and C, and the current sources of the pump are ideal. Detector and divider are digital, each gate with a delay of 20 ps.

<img src="{{ '/assets/img/content/mixed-signal/lock.svg' | relative_url }}" alt="The frequency of the oscillator over time. It starts at 1.1 gigahertz, goes up to 1.39, and settles at 1.28 gigahertz after about 250 nanoseconds" style="width:100%; max-width:760px;" />

After 0.25 µs, it's there, and stays at 1.28000 GHz. Nobody told the model how the frequency depends on the voltage. That comes from the transistors.

For one microsecond, the analog side took 100,000 steps. It went back 5,800 times. The digital side had 8,000 events. All that took 7 seconds, and the digital part of it is hardly measurable.

**Is it right?** ngspice has a digital simulator inside, too, called XSPICE. I built the same PLL there, with simpler transistors that both programs know. After it has settled, the control voltages differ by 0.0003 V. On the way there, it's 0.005 V at most.

**Was it worth it?** For a comparison, I built the divider from transistors, too: 108 more, for four flip-flops. For the same time, the simulation then took 18 times as long. And that's a tiny digital part. A real chip has millions of gates around its PLL.

## What the clock feels of the rest

This also allows an experiment that neither side could do alone. A PLL shares its supply with other circuits. If a digital block beside it switches, it takes its current in short pulses. What does the clock feel of that?

The way from the voltage regulator to the gates is called the **PDN**, the power delivery network:

<div style="overflow-x:auto;">
<img src="{{ '/assets/img/content/mixed-signal/pdn.svg' | relative_url }}" alt="The circuit of a power delivery network. On the board, a source of 1.2 volts, a resistor, a coil, and a capacitor of 10 microfarads. In the package, a coil and a resistor. On the chip, the resistance of the grid, a decoupling capacitor, and the digital block that draws pulses of current. The PLL is connected to the same point" style="width:100%; min-width:600px; max-width:760px;" />
</div>

Each wire has a bit of resistance, and is a bit of a coil. And a coil doesn't like changes. When the block suddenly wants 50 mA, they can't come from the board fast enough. So there are capacitors on the chip, as a small store nearby: the **decoupling** capacitors.

After 500 ns, when the PLL has settled, the block starts to work. It takes 50 mA for 1 ns, every 5 ns:

<img src="{{ '/assets/img/content/mixed-signal/noise.svg' | relative_url }}" alt="Above, the supply voltage with three sizes of decoupling capacitors. With 100 picofarads and 1 nanofarad, it swings strongly, with 10 nanofarads, hardly at all. Below, the error of each clock period follows it" style="width:100%; max-width:760px;" />

| decoupling | supply on the chip | mean deviation of a period |
|---:|---:|---:|
| none of this, an ideal supply | 1.200 V | 0.1 ps |
| 100 pF | 1.03 to 1.37 V | 9.6 ps |
| 1 nF | 1.12 to 1.29 V | 9.4 ps |
| 10 nF | 1.195 to 1.203 V | 0.3 ps |

The clock follows the supply. The loop can't prevent it: it looks once per 12.5 ns, and this is over by then.

But look at the second and third row. Ten times the capacitance, half the swing of the supply, and the jitter is the same. Why? The coil of the package and the capacitor on the chip form a swing. With 1 nF, it goes back and forth 225 million times per second. The block pushes 200 million times per second, nearly in time with it. It's like pushing a child on a swing at the right moment. The slow, regular movement goes into the clock more than the fast one before.

So more isn't always better, and it matters *which* frequency is disturbed. To see this at a glance, you need the resistance of a PDN over the frequency. That's what an AC analysis is made for, and a topic for later in this series.

## Quick review

**What is mixed-signal simulation?** A digital simulator, which jumps from event to event, and an analog one, which goes in steps, run together on one circuit.

**How do both agree on the time?** The analog side never goes past the next digital event. If a voltage crosses a threshold during a step, it goes back, and stops exactly there.

**What happens without going back?** Events come a bit too late, each by a different time. In a clock, that looks like jitter that doesn't exist.

**Why is it faster than simulating all transistors?** The gates only cost something when they switch, and then only a few operations.

**What is a PDN?** All the wires and capacitors between the voltage regulator and the gates.

**What are decoupling capacitors for?** They deliver the current for sudden changes, until more comes from outside.

## Key points

- Two simulators can only work together if one of them can go back in time.
- If a result looks like noise, make sure that it isn't your own.
- Use transistors where voltages matter, and events where only 0 and 1 matter.
- A coil and a capacitor together are a swing, also if nobody wanted one.

## References

- F. L. Cox, W. B. Kuhn, J. P. Murray and S. D. Tynor, [Code-level modeling in XSPICE](https://ngspice.sourceforge.io/xspice/XSPICE_ISCAS92_paper.pdf), IEEE International Symposium on Circuits and Systems, 1992. The digital part of ngspice.
- Accellera, [Verilog-AMS Language Reference Manual](https://accellera.org/downloads/standards/v-ams). The language, with the rules for the time.
- H. Vogt, G. Atkinson, D. Warning and P. Nenzi, [Ngspice User's Manual](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml). The program that I compare with.
- F. M. Gardner, [Charge-pump phase-lock loops](https://doi.org/10.1109/TCOM.1980.1094619), IEEE Transactions on Communications 28(11), 1980. The loop.
