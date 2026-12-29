# Re-tag pass: final axes

The six lanes reported the same problems with the draft axes: `action_interface` mixed
*form* with *level*, `loop` mixed *when the model is called* with *whether the world waits*,
`improvement` mixed *what changes* with *how deep the loop goes*, and nothing recorded
*who moves the robot* or *what the model perceives through*. The final axes below fix that.

You already read these works. For every entry in your `<lane>.entries.json`, add the new
tags in a **sidecar file** — do not edit the entries file.

## Output

Write `<lane>.retag.json` next to your entries file (same folder, same lane prefix):
one JSON object whose keys are the exact `name` strings from your entries file, each
mapping to an object with the fields below. Every entry must have a key. It must parse
with `python3 -m json.tool`. Check coverage with a short script: the set of keys must
equal the set of `name` values in your entries file.

```json
{
  "Fast-RUA": {
    "form": "program",
    "level": ["cartesian", "skill"],
    "hierarchy": "agent-only",
    "coupling": "step",
    "clock": "paused",
    "grounding": ["metric-3d", "perception-tools"],
    "improvement_target": ["agent-weights"],
    "improvement_depth": "persistent",
    "subsystems": ["perception-tools", "motion-tools", "context", "timing"],
    "kind": "method",
    "tag_confidence": "high"
  }
}
```

## Fields

Single-valued fields take one string; multi-valued take a list (may be empty).
Use `"n/a"` when the axis does not apply to this kind of work (a survey, a curated list,
a protocol) and `"unknown"` when it applies but you could not tell from what you read.
Do not use `other:` values any more: pick the closest value and lower `tag_confidence`.

For **benchmarks, studies and surveys**: tag what the work *covers or measures* only on
`subsystems` and `kind`; set the system axes (`form`, `hierarchy`, `coupling`, `clock`,
`improvement_depth`) to `"n/a"` and the multi-valued ones to `[]` — unless the paper
also ships one reference agent, in which case tag that agent.

| Field | Question | Values |
|---|---|---|
| `form` (single) | How does the model's output become motion? | `per-action`: the model issues each action or tool call itself, turn by turn. `program`: the model writes code or a plan-as-code that then runs (this is what CaP means). `native`: the model emits robot actions in its own output space with no tool layer (action tokens, latents, "tool-free" pose text). `n/a`, `unknown`. If a system mixes forms, pick the one that drives the arm most of the time. |
| `level` (multi) | At what abstraction does the model command the robot? | `joint` (joint targets, torques, raw action chunks). `cartesian` (end-effector poses, gripper commands, waypoints, trajectories). `spatial-target` (keypoints, masks, affordances, constraints or value maps handed to a planner or solver). `skill` (named skills, motion primitives, or language subtasks run by a controller or learned policy). `artifact` (rewards, simulation environments, datasets, configs, training code: the output is not run as the policy). |
| `hierarchy` (single) | Who actually moves the robot? | `agent-only`: the agent drives classical controllers, planners and IK; no learned policy underneath. `agent-over-policy`: the agent calls, supervises, interrupts or verifies learned policies (VLA, WAM, diffusion or RL skills) as tools. `policy-led`: a learned policy is in charge and the reasoning model lives inside it or advises it (dual-system, trained hierarchy). `n/a`, `unknown`. |
| `coupling` (single) | When is the general model called, relative to execution? | `open-loop`: not re-invoked during the episode (its program may itself be closed-loop). `checkpoint`: re-invoked at subtask boundaries, on a guard, or on failure. `step`: called for every action turn. `async`: runs alongside a faster executor and can monitor or interrupt it. `offline`: works between or outside episodes (designs rewards, trains, edits the harness). `n/a`, `unknown`. |
| `clock` (single) | Does the world wait while the model thinks? | `paused`: evaluation is stop-and-go (simulator stepped only after the model answers, or quasi-static real scenes where waiting costs nothing). `wall-clock`: the task evolves while the model thinks, so latency counts against it (latency-coupled simulation, dynamic or reactive tasks, a fast loop that must be kept fed). `n/a`, `unknown`. |
| `grounding` (multi) | What does the model perceive through? | `raw-images` (camera frames given to the model directly). `perception-tools` (detectors, segmenters, trackers, pointing or VQA models called as tools). `metric-3d` (depth, calibrated back-projection, point clouds, object or gripper poses in metric units). `privileged-state` (simulator ground truth or hand-given scene state). `touch` (force, torque or tactile feedback). |
| `improvement_target` (multi) | What is changed across episodes? | `context-memory` (experience, facts, notes that persist). `skill-library` (saved reusable skills or code). `harness` (prompts, tools, rules of the harness itself). `agent-weights` (the general model is fine-tuned: SFT, distillation, RL). `policy-weights` (low-level policies trained or fine-tuned, incl. via reward design or generated data). `environment` (tasks, simulators or curricula are generated or changed). `embodiment` (the robot's hardware or morphology is changed). Empty list if nothing changes. |
| `improvement_depth` (single) | How far does the improvement loop go? | `none`: static harness, frozen model. `within-episode`: retry, reflection or replanning that does not outlive the episode. `persistent`: something from `improvement_target` is kept and used by later episodes. `meta`: the procedure that does the improving is itself improved (recursive in the strict sense). `n/a`. |
| `subsystems` (multi) | Which harness parts does the work contribute to (or, for a benchmark or survey, measure or cover)? | `perception-tools`, `motion-tools`, `context` (prompt assembly, image and token budgets, context compaction), `memory` (state kept across turns or episodes), `skills` (skill formats, libraries, synthesis), `safety` (shields, limits, permissions, isolation), `verification` (success detection, failure monitors, critics, pre-execution checks), `recovery` (what happens after a detected failure, incl. fallback controllers), `orchestration` (sub-agents, planner/executor hierarchies, multi-robot), `extensibility` (MCP, ROS bridges, plugin and device interfaces), `world-model` (imagination or rehearsal before acting), `sim-in-loop` (simulator or digital twin used at run time or for self-improvement), `timing` (latency, asynchronous execution, real-time scheduling), `embodiment-abstraction` (interfaces that carry across robots), `data-flywheel` (logged runs fed back into training), `human-in-loop` (hints, approval, takeover), `observability` (traces, audit logs, replay). List the full set for the entry: this replaces the old `subsystems` value. |
| `kind` (single) | What kind of work is it? | `method`, `framework`, `benchmark`, `study`, `survey` (incl. tutorials), `position`, `standard` (protocol or standard proposal, working group), `attack` (red-team or attack paper), `product`, `dataset`, `list` (curated list). |
| `tag_confidence` (single) | How sure are you of these tags? | `high` (read the method section), `medium` (abstract or project page, tags are a reasonable reading), `low` (mostly inferred). |

The keywords in `paradigm` stay as they are. If you now think an entry's keywords are
wrong, add `"paradigm": [...]` to its object with the corrected full list.
