# Q1Synth Workbench

The primary surface is an instrument. Keep the existing Chinese terminology and
provide concise labels, values, errors and state indicators.

- Charcoal surfaces, neutral dividers, off-white type, teal and coral accents.
- Contiguous work areas: preparation, circuit, routing, performance.
- A visible keyboard and stop control remain accessible in every workbench view.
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
