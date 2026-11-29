# Q1Synth Workbench

The primary surface is an instrument. Keep the existing Chinese terminology and
provide concise labels, values, errors and state indicators.

- Neutral grey control surfaces, a charcoal state display, off-white type,
  and coral, teal and magenta coordinate accents.
- Contiguous work areas: preparation, circuit, routing, performance.
- A visible keyboard and stop control remain accessible in every workbench view.
- On desktop, amplitude and modulation envelopes sit directly below the keys.
  On narrow screens their full controls remain in the sound view.
- Keep probability readouts with preparation instead of reserving an empty
  full-height column. The state display fits above the performance panel;
  the parameter column scrolls independently when vertical space is limited.
- Draw smooth latitude and longitude lines, colored coordinate planes and the
  actual state vector. The mesh rotates continuously under trackball input;
  basis labels remain in the fixed measurement frame and follow camera projection.
  Use a short fading state trail, a small grab marker and no release inertia.
- Surface-angle controls follow the current vector. Keep initial preparation
  separate. A zero-radius local state has no direction control.
- Keep measurement duration, optional reset, progress and cancel together in a
  compact panel. Animate the display and sound from the same trajectory.
  Reset means |0>, not the center of the sphere.
- A measurement gesture starts audio and supplies its own voice when idle.
  Existing performance voices take precedence; completion releases only the
  owned measurement voice and keeps physically held notes.
- Hold mode waits for a keyboard note and retains the last played note after
  release. Its button must not start a separate unpitched or default voice.
- MIDI permission errors have a retry command; do not label denial as no devices.
- Keep MIDI mappings in a compact table beside the existing performance area.
  Each target has a learn/cancel control and a separate remove command.
  Show channel, controller and incoming value; keep CC64 for sustain.
- Six-qubit output comes from one joint state vector. Show every qubit's
  reduced-state Bloch sphere together; dragging a sphere rotates only its
  qubit while joint probabilities continue to reflect the shared circuit.
  Keep the vector length visible for mixed local states.
- Source selectors route reduced-state coordinates and probabilities to two
  parameter endpoints. Show the current mapped value beside each route.
- The compact parameter area follows the selected sound engine. Keep pitch,
  its first two synthesis controls, pan and reverb within the state view.
  Switching engines preserves shared values and any legacy axis grouping.
- Hover must preserve selected sound-engine, navigation and hold-button colors.
- All visible instruments and commands must operate. Do not show unavailable
  sampler, wavetable or network backends as active controls.
- At narrow widths use stacked sections and a horizontally scrollable keyboard.
  Keep the six-qubit selector in one horizontally scrollable row.
- Preserve the legacy interface and eight legacy preset slots.
- The classic view uses the same neutral surfaces and restrained control scale.
  Keep its parameter panel in normal layout with accessible tabs, paired
  endpoint ranges and values. On narrow screens use a reachable vertical flow.
  Measurement does not change the layout or force fullscreen.

Design references: the supplied Actias screenshot, the inspected live interface,
and `moth-quantum/actias-backend` at
`bf61d111ddba525cba7c87c196212701029eddce`.
Per-section design requests are in `docs/design/workbench-prompts.jsonl`.
Generated concepts are development references, not executable controls or
evidence of implemented behavior.
