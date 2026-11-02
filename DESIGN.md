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
  actual state vector. Basis labels follow the camera projection.
- Six-qubit output comes from one state vector. Bloch vector length remains
  visible for mixed local states.
- Source selectors route reduced-state coordinates and probabilities to two
  parameter endpoints. Show the current mapped value beside each route.
- All visible instruments and commands must operate. Do not show unavailable
  sampler, wavetable or network backends as active controls.
- At narrow widths use stacked sections and a horizontally scrollable keyboard.
- Preserve the legacy interface and eight legacy preset slots.

Design references: the supplied Actias screenshot, the inspected live interface,
and `moth-quantum/actias-backend` at
`bf61d111ddba525cba7c87c196212701029eddce`.
Per-section design requests are in `docs/design/workbench-prompts.jsonl`.
Generated concepts are development references, not executable controls or
evidence of implemented behavior.
