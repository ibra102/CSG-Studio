Quick Summary
A web-based 3D design and printing platform combining a CSG (Constructive Solid Geometry) modeling engine — built using an established boolean library rather than hand-rolled — with an integrated open-source slicer/G-code generator, so a user goes from "design a shape" to "printable G-code" in one tool. The centerpiece and primary focus is an AI-assisted conversational design mode, treated as a first-class interface for both sighted and blind/low-vision users, with full accessibility support (ARIA, keyboard navigation, screen reader narration). A companion native mobile app handles import/export and read-only 3D preview of models — no editing on mobile. Deeper accessibility research (e.g., non-visual spatial feedback, sonification) is explicitly scoped as future work beyond this project.

Thesis Statement
"We present a web-based parametric 3D modeling and printing platform that integrates a CSG modeling engine with an open-source slicing pipeline, unifying design and print-preparation in a single tool. The project's primary contribution is an AI-assisted conversational design mode, which enables users to construct, inspect, and modify 3D models through natural-language commands and real-time scene narration — designed as a first-class interface for all users, and rigorously validated for accessibility via platform screen readers. Rather than reimplementing well-established computational geometry algorithms (boolean mesh operations, slicing) from scratch, we integrate proven open-source libraries and tools, directing engineering effort toward the system's genuine contribution: demonstrating that conversational, narrated interaction can make parametric CAD design accessible to blind and low-vision users in ways existing visual, mouse-driven tools are not. A companion native mobile application extends the platform's reach for import, export, and preview of models, with deeper investigation of non-visual 3D design interaction (e.g., spatial audio feedback) identified as future research."

Core Workflow
Design (web app, primary focus):
User opens web app — 3-panel layout (CSG tree / viewport / parameters) or conversational chat panel
Builds a model either by clicking together primitives (visual editor) or conversationally: "make a box 50×30×20mm, add a 10mm hole through the top"
Assistant narrates state after each change, answers questions ("how tall is it?")
Fully usable via keyboard + screen reader (NVDA/VoiceOver) — text/voice in, narration out, same as before
Print prep (web app, integrated):
 5. User clicks "Slice" — model passes into the integrated open-source slicing engine
 6. Layer preview + G-code export, same tool, no exporting to a separate app
Mobile app (import/export/preview only):
 7. User imports a model file (e.g., one designed on the web app, or any STL/OBJ)
 8. Read-only 3D preview — rotate/inspect, no editing
 9. Export/share to another device, printer, or app

Full Tech Stack
Web Application (primary focus)
Layer
Technology
Purpose
UI Framework
React + TypeScript
Component structure, state
Build tool
Vite
Dev server, builds
3D rendering
Three.js
Viewport, camera, mesh + toolpath display
CSG engine
Manifold (WASM/JS) or three-bvh-csg
All boolean operations (union/subtract/intersect) — library-based, no custom implementation
Primitive generation
Custom TypeScript
Parametric cube/cylinder/sphere mesh generation — this part stays yours
Slicing + G-code
Integrated open-source slicer — evaluate options below
Layer generation, toolpaths, G-code export
Mesh export
Custom TS writers, or reuse slicer's I/O
STL, OBJ
Accessibility
ARIA, semantic HTML, keyboard event handling
Screen reader + keyboard support
AI integration
LLM API (e.g. Claude API)
NL → structured CSG ops; state → narration
Testing
NVDA
Screen reader validation

On the open-source slicer choice — worth researching concretely before committing, since "integrate an open-source slicer" can mean different things:
CuraEngine (the core slicing library behind Cura, separate from its GUI) — C++, has a command-line interface, would need a wrapper (possibly compiled to WASM, or run via a lightweight backend service) to integrate into your web app
Slic3r / PrusaSlicer's core — similar situation, C++ core
A JS-native option may not exist at production quality — this is worth a focused research spike in week 1-2 rather than assuming, since the integration approach (WASM-compiled C++ engine vs. a small backend service that shells out to a CLI slicer) significantly affects your architecture
This is a real open question to resolve early, not a solved detail — flag it to your supervisor as the first technical risk you're investigating.
Mobile Application (import/export/preview only — much smaller scope now)
Layer
Technology
Purpose
Framework
React Native (or Expo)
Cross-platform native app
3D rendering
react-three-fiber or lightweight native-compatible viewer
Read-only model preview, rotate/zoom
File handling
Native file picker + Expo Sharing/Document Picker
Import STL/OBJ, export/share
Accessibility
Native accessibilityLabel/accessibilityRole
Screen reader support for the (now simple) UI
Testing
VoiceOver / TalkBack
Validate preview screen is screen-reader navigable

This app is now small — a file list, an import button, a 3D viewer, an export/share button. Realistically a 2-3 week build, not a parallel major workstream.

Roadmap / Weekly Plan (16 weeks, 2 people)
Week
Milestone
Owner
1
Research spike: evaluate open-source slicer integration options (CuraEngine/Slic3r core, WASM feasibility vs. backend service). Repo setup, React+Vite+Three.js scaffold
Both
2
Decision + setup: slicer integration approach locked in; CSG tree data structure (TS) started; Manifold/three-bvh-csg integrated
Person A
2
Web UI shell: 3-panel layout, viewport, primitive list (mock data)
Person B
3–4
Parametric primitive generation (cube/cylinder/sphere); boolean ops working via library
Person A
3–4
Visual CSG editor wired to engine (replace mock data)
Person B
5–6
Mesh export (STL/OBJ); slicer integration — get a model sliced and G-code produced end-to-end, even roughly
Person A
6–7
Slicer integration polish: layer preview UI wired to real slice data
Person B
7
Checkpoint: full pipeline works — design a CSG model → slice → export valid G-code
Both
8–9
AI layer, phase 1: LLM integration, NL → structured CSG operations, JSON-schema-constrained parsing
Both
9–10
AI layer, phase 2: scene narration module (state → natural language)
Both
10–11
Conversational mode wired into web app (chat panel + engine integration)
Person B
11–13
Accessibility deep-dive (primary focus, most time allocated): ARIA labeling, full keyboard navigation, real NVDA testing, iterate based on findings — this is now your best-resourced phase
Both
13–14
Mobile app: import/export/preview screens, native accessibility labels, VoiceOver/TalkBack testing
Person B (or split)
14
Cross-testing: verify conversational + accessible workflow end-to-end, screen-reader-only demo run
Both
15
Buffer (expect: slicer integration quirks, or late accessibility fixes)
Both
16
Polish, report, defense prep, rehearse full demo
Both

Key checkpoints:
Week 2: slicer integration approach confirmed (biggest new technical risk, resolve early)
Week 7: full pipeline works — CSG design → slice → G-code, without AI yet
Week 10: conversational design mode working end-to-end
Week 14: full screen-reader-only demo, both platforms
Week 16: final polished demo

What Changed and Why This Is a Good Shape Now
Boolean ops fully library-based — removes your last major open-ended algorithmic risk; you still own the CSG tree structure, primitive generation, and integration logic, which is legitimate engine ownership
Slicer/G-code integrated, not built — brings back the "complete, one-tool pipeline" value your supervisor wanted, without you re-absorbing the contour-stitching/extrusion-math risk you correctly identified as high-cost, low-thesis-value earlier
Mobile scope shrunk dramatically (preview/export only) — frees up real weeks now redirected into accessibility, which is explicitly where your supervisor wants your energy
Accessibility gets the most generously resourced phase in the whole plan (weeks 11-13, three weeks, largest single block) — matches the actual priority

Ratings
Difficulty: 6/10
 Meaningfully lower than any previous version — your two hardest open-ended algorithmic risks (3D booleans, slicing/G-code) are now both library/integration work rather than from-scratch implementation. The main remaining technical risk is the slicer integration itself (getting an external C++ slicing engine talking to your web app cleanly), which is a real but bounded integration problem, not an open-ended algorithm design problem.
Idea / Originality: 8/10
 Still strong — the "conversational design as universal interface, not special mode" angle is intact and is your genuine contribution. Integrating a real slicer means you now also deliver a complete, actually-usable tool (design → print) rather than a research-y fragment, which is a nice practical credibility boost for a defense.
Wow factor / Demo-ability: 8.5/10
 Slightly higher than before — you now get both demo moments: the screen-reader-only conversational design demo (the emotionally compelling one) AND a real, complete design-to-G-code pipeline (the "this is a real, complete tool" one). Showing an examiner a model designed by voice, sliced, and actually printed is a strong full-circle close to a defense.
