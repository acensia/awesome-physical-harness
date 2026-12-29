# Entry schema for the "agentic harnesses for robot control" survey

Scope of the survey: **agentic harnesses for robot control** — systems where a general
LLM/VLM (not a purpose-trained action head) is connected to a physical or simulated robot
through a *harness* (agent loop, tools, perception, memory, safety, orchestration), plus
the work that studies, benchmarks, secures or self-improves such systems.
"Agent = Model + Harness": the harness is everything except the model weights.

Three keyword categories the survey owner already uses (they are NOT mutually exclusive):

- **CaP** — Code as Policies: the model writes executable code (over perception/control APIs)
  that is the robot policy.
- **RUA** — Robot-Use Agent: a VLM operates the robot directly through a multi-turn
  observe → reason → act loop with tools (the robot analogue of a computer-use agent).
- **RSI** — Recursive Self-Improvement: the agent (or a second agent) improves the system
  across episodes — its memory, skills, harness, weights, or even the improvement procedure.

Today is 2026-12-29. Most of this literature appeared in 2025–2026, after any model's
training data. **Do not rely on memory. Search, open the page, then record.**

## Output file

Besides your notes file, write a JSON file (path given in your task) containing a JSON
array of entry objects. It must parse with `python3 -m json.tool`. One object per
paper / system / benchmark / survey / product.

## Entry object

```json
{
  "name": "Fast-RUA",
  "title": "Fast-RUA: Post-Training a Real-Time Robot-Use Agent",
  "authors": "RobotEra Team",
  "org": ["RobotEra"],
  "date": "2026-12",
  "venue": "arXiv",
  "kind": "method",
  "arxiv": "2612.06021",
  "links": {
    "paper": "https://arxiv.org/abs/2612.06021",
    "project": "https://roboterax.github.io/Fast-RUA",
    "code": "https://github.com/roboterax/Fast-RUA"
  },
  "summary": "One or two plain sentences: what it is and what is new.",
  "harness": "One or two sentences on the harness design itself: what the model sees, what it can call, how the loop runs.",
  "paradigm": ["RUA"],
  "action_interface": ["code"],
  "loop": "turn-based",
  "improvement": ["weights"],
  "subsystems": ["perception-tools", "motion-tools"],
  "model_access": ["open-weights", "post-trained"],
  "models": ["Qwen3.8-27B"],
  "embodiment": ["arm"],
  "eval": ["sim", "real"],
  "benchmarks": ["LIBERO", "RoboLab-120"],
  "results": "Headline number(s) exactly as the source states them, with the benchmark named. null if none.",
  "limitations": "Stated or obvious limitation, one sentence. null if unknown.",
  "relevance": 3,
  "verified": true,
  "source_url": "https://arxiv.org/abs/2612.06021",
  "notes": "Anything that does not fit, including doubts about your own tags."
}
```

## Field rules

| Field | Rule |
|---|---|
| `name` | Short system name as the authors write it. If none, a short descriptive handle. |
| `title` | Exact title from the page you opened. |
| `authors` | "First Author et al." or team name, as on the page. `null` if not seen. |
| `org` | Main affiliations (max 4). `[]` if not seen. |
| `date` | `YYYY-MM` of first public release (arXiv v1 date). |
| `venue` | "arXiv" or the venue with year ("ICML 2026", "CoRL 2025"). |
| `kind` | One of `method`, `framework` (reusable software stack), `benchmark`, `study` (empirical/analysis paper), `survey`, `position`, `product` (commercial/industry release), `dataset`. |
| `arxiv` | Bare id like `2612.06021`, or `null`. Never guess one. |
| `links` | Only URLs you saw. Omit keys you do not have. `code` only if a public repo really exists. |
| `paradigm` | One or more of `CaP`, `RUA`, `RSI`, `VLA-harness` (agentic harness wrapped around learned VLA/WAM/skill policies), `LLM-planner` (older plan-then-execute lineage), `Infra` (middleware, protocols, safety layers, tooling). |
| `action_interface` | What the model emits. One or more of `code` (free-form program), `tool-call` (typed function / JSON / MCP calls), `skill-call` (invokes learned policies or a fixed skill library), `language` (natural-language subtask for a language-conditioned policy), `spatial` (keypoints, waypoints, trajectories, value maps, constraints), `low-level` (joint or end-effector actions as text/tokens), `training-artifact` (rewards, sim environments, configs, datasets, training code). |
| `loop` | How the model is coupled to the robot in time. One of `one-shot` (program or plan produced once, run open-loop), `replan` (model re-invoked at subtask boundaries or on failure), `turn-based` (multi-turn observe–act agent loop, seconds or more per turn), `async-dual` (slow agent supervises or interrupts a fast policy), `realtime` (the agent itself responds in under ~1 s per turn or faster), `offline` (the agent works outside the control loop: designs rewards, trains policies, runs research). |
| `improvement` | What gets better across episodes. One or more of `none`, `in-context` (retry / reflection inside one episode only), `memory` (experience or facts persist), `skill-library` (new reusable skills or code are saved), `harness-edit` (the agent rewrites prompts, tools or rules of its own harness), `weights` (the agent model itself is fine-tuned: SFT or RL), `policy-training` (low-level policies are trained or fine-tuned, including reward design and data generation), `meta` (the improvement procedure itself is improved). |
| `subsystems` | Harness parts that the work actually contributes to. Any of `perception-tools`, `motion-tools`, `memory`, `safety`, `orchestration` (sub-agents, planner/executor hierarchies, multi-robot), `extensibility` (MCP, ROS bridges, skill/plugin formats), `verification` (success detection, failure monitors, critics), `world-model` (imagination or rehearsal before acting), `sim-in-loop` (simulator or digital twin used at run time or for self-improvement), `timing` (latency, real-time scheduling), `embodiment-abstraction` (cross-robot interfaces), `data-flywheel`, `human-in-loop`. |
| `model_access` | Any of `closed-api`, `open-weights`, `post-trained` (the agent model was fine-tuned for this), `n/a`. |
| `models` | Model names as written in the source. |
| `embodiment` | Any of `arm`, `bimanual`, `mobile-manipulator`, `humanoid`, `quadruped`, `drone`, `mobile-nav`, `dexterous-hand`, `multi-robot`, `vehicle`, `other`. |
| `eval` | Any of `sim`, `real`. `[]` for surveys and position papers. |
| `benchmarks` | Benchmark or task-suite names. |
| `relevance` | `3` = core (an agentic harness for robot control, or directly about one); `2` = closely related; `1` = precursor or peripheral context. |
| `verified` | `true` only if you opened a primary page (arXiv abs/html, project page, official repo, publisher page) in this session and the title/authors/claims above come from it. Search-result snippets alone → `false`. |
| `source_url` | The primary page you opened. |

If a value does not fit the lists, write `"other:<short phrase>"` rather than forcing it,
and explain in `notes`. If you think the axes themselves are wrong or missing something,
say so in your notes file under a heading "Taxonomy feedback" — that feedback is wanted.

## Hard rules

1. Never invent an arXiv id, author, date, number or link. Unknown → `null` (or omit the link key).
2. Numbers in `results` must be copied from the source, with the benchmark named.
3. Prefer fewer, verified entries over many unverified ones. Mark honestly.
4. No duplicates inside your file. Other researchers cover neighbouring lanes; stay in yours
   unless a work is essential context, and then keep it short.
