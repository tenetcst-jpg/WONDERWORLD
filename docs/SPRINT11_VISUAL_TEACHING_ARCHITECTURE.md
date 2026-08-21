# Sprint 11 Visual Teaching Architecture

## Runtime path

```text
Verified math problem
→ optional adaptive representation preference
→ deterministic Math Teaching Compiler
→ bounded renderer-safe lesson tracks
→ validation budget and accessibility checks
→ family-private lesson record
→ Professor Cog state transition
→ event provenance validation
→ scenes unlocked by explicit teaching events
→ accessible SVG/DOM renderer
```

## Authority separation

- **Math Kernel:** mathematical truth, canonical answer and worked steps.
- **Adaptive Engine:** chooses the smallest useful concept, difficulty and representation preference.
- **Math Teaching Compiler:** converts verified records into bounded visual scenes.
- **Professor Cog:** chooses gentle deterministic prompts and state transitions.
- **Renderer:** displays approved structured primitives; it never executes generated code.

## Visual primitives

The compiler may emit text, equation, callout, counter-cloud, number-line, ten-frame, measurement-beam, fraction-strip, equal-groups/array, place-value-blocks, clock, coins, shape and bar-chart nodes. Geometry is normalized and node counts are bounded.

Ten-frame nodes preserve five-and-ten structure. Measurement beams use Math Kernel unit definitions to compare quantities on a common scale or visualize a verified unit relationship without revealing the final calculated answer.

## Scene safety

A lesson may contain one to three representation tracks and two to eight scenes per track. Every scene requires an accessible summary, reduced-motion support and no more than 160 nodes. Initial projections exclude worked-solution scenes.

`scene_viewed` events must reference a currently visible scene. Correct and incorrect answer events must reference a server-verified answer check belonging to the same child and problem. A lesson can enter the completed state only after verified success.

## Visual performance

The browser renderer uses SVG and DOM primitives rather than video or a permanent 3D runtime. Decorative motion is paused by reduced-motion settings. The same mathematical content remains usable without animation.

## Evidence boundary

Scene views, hints, representation changes, pauses and completion are purpose-limited events. They are not an engagement score, diagnosis or permanent ability label.
