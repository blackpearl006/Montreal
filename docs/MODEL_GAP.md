# Narrowing the Intelligence Gap with Smaller Models

## The Question Behind This Build

Several reference web cities that inspired this project—most notably `ridecambridge.com` and `terminum-labs/boris-bikes`—relied heavily on frontier-class coding models such as Claude Opus. During our build, frontier quota constraints pushed most day-to-day implementation onto Gemini Neon, a faster model that sits slightly below frontier reasoning depth. That shift turned this build into a practical test. Can a slightly weaker model reach near-frontier visual and engineering quality when a workflow supplies tight structure, ground truth, and mechanical checks?

Our experience points to a nuanced yes. Raw single-prompt output from a smaller model trails a frontier model on complex 3D math, subtle framework quirks, and long-horizon integration. Once we wrapped that smaller model in clear contracts, isolated worktrees, reference photos, and strict verification loops, the shipped app closed most of the visible gap.

## Four Mechanisms That Closed the Gap

First, **single-subsystem isolation** shrank every prompt to a scope that a smaller model handles reliably. We split the city across focused git worktrees so each agent handled one narrow subsystem at a time. One worker handled organic Sugar Maples and pines. Another baked diverse women from MakeHuman. Others owned dogs, interior-mapping facades, roads, vehicles, lighting, LOD2 geometry, churches, murals, physics, audio, or phone landscape layouts. Smaller blast radii cut merge conflicts and kept each worker grounded in exact files.

Second, **mechanical verification replaced self-grading**. Every change had to survive TypeScript strict checks (`tsc --noEmit`), 171 Vitest assertions, and a 1,200-frame headless robot cyclist that rides six landmark spawns. Read-only verifier agents ran separately from builders. One verifier checked gameplay and touch-target geometry. A second checked quiet-machine draw calls and chunk sizes. A third compared fresh headless Chrome screenshots against real Montréal photos.

Third, **concrete reference assets eliminated taste guesswork**. Telling a smaller model to "make Notre-Dame look realistic" yields generic dark boxes. Concrete targets in `landmark-refs/`, real CityGML geometry, Poly Haven CC0 scans, and MIT-licensed shaders from `boris-bikes` pinned down exact proportions, colors, and material roughness.

Fourth, **role separation compensated for weaker planning depth**. We kept scoping, dependency order, and re-planning checkpoints on a stronger planning tier. Parallel implementation, mechanical refactors, and routine checks ran on Gemini Neon workers. When a build broke or a check failed twice, execution handed control back for diagnosis.

## Where the Gap Still Showed

Clear failure records matter more than praising the workflow. Four concrete bugs slipped past initial Neon builds and needed independent checks or direct screenshot review to catch:

| Bug Caught | Why the First Pass Missed It | How the Harness Caught It |
| --- | --- | --- |
| `typeof import.meta.glob === 'function'` evaluated `false` in Vite | Worker guarded a dynamic glob check that Vite rewrites at compile time | Read-only world verifier checked rendered LOD2 facades against expectations |
| `N8AOPass` Proxy ignored `transparencyAware = false` | Model trusted property assignment without inspecting the library internals | Quiet-machine profiling exposed live `autoDetectTransparency === true` |
| Stalled visual verifier turn | Background browser script stalled silently after posting interim status | Dedicated stall-monitor worker flagged inactivity across the board |
| Cyclist sunk `0.81 m` into Bonsecours Island wooden deck | `sampleRiderGroundY` only knew `OLD_PORT_QUAY_Y` (`2.55 m`), ignoring the raised deck (`3.36 m`) | Final manual `read_file` visual check of mobile and landscape captures |

Notice the pattern across all four failures. TypeScript compiled cleanly in every case, and unit tests passed for three of the four. Bugs that hide at the boundary between geometry coordinates, bundler rewrites, and third-party library proxies still slip past weaker models on a single pass.

## Practical Takeaways

A structured verification loop multiplies what a mid-tier model can ship. Tight task limits, real open data, photographic targets, and automated GPU screenshots lifted Gemini Neon well past uneven prototype code. The final build hits 60 fps on 11 desktop spots, 58–60 fps on phones, 25,805 real CityGML buildings, and 171 passing tests.

The workflow does not erase the gap completely. Stronger planning models still spot subtle cross-file assumptions before writing code. One example is noticing that `OLD_PORT_QUAY_Y` and a raised island deck share no single source of truth. Visual checks also stay vital for defects that pure code tests miss. Pairing stronger planning with faster parallel workers achieves most of the quality at lower time and quota cost.
