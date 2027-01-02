# Design Chat integration

## Request and execution path

1. The browser takes the selected objects, bounds, volumes and confirmed journal from the current CAD worker snapshot. The initial box is explicit in the inference context. A scene revision stays with the review in the editor.
2. The browser sends the instruction and scene to `POST /api/chat` on the same origin. Express checks the existing session cookie and rejects cross-site requests. It sends the two fields directly to the configured FastAPI `POST /v1/plan` endpoint using an internal connection. The browser never receives the model service address. Express keeps one upstream request active per account and applies a 125-second deadline. The FastAPI request timeout defaults to 120 seconds.
3. FastAPI validates generated output using the TypeScript AIPlan validator. The browser validates the reply against the original scene before displaying the numbered commands. The input, original message, clarification and unsupported text use automatic text direction. Press **Apply plan** to run the commands or **Discard plan** to close the review.
4. Confirmation checks the live CAD revision. The worker validates again and executes the same TypeScript plan steps used by the headless executor. It stages changes and history separately, then commits only after every step succeeds. A failed step keeps the confirmed geometry, selection, object IDs and history. The acknowledged transaction is one journal entry, so recovery and undo/redo reproduce it after a worker restart.
5. A mutating plan is one undo entry. Selection-only plans keep the ordinary selection history behavior. A plan containing only an Undo or Redo command uses the matching native history action. A multi-step plan containing history commands evaluates them in order on the staged history and commits the final result as one edit.

This works with existing saved command journals. The journal can now also contain a grouped `applyAIPlan` entry. That form is internal to CAD, so generated AIPlan steps cannot invoke it. Neither Express nor FastAPI runs geometry. The manual CAD workflow is available with the AI profile turned off.

## Reproduce

Start the regular application as usual. To turn on Design Chat, provide an extracted adapter directory. On the first model download set `CSG_AI_ALLOW_DOWNLOAD=true`.

```sh
export CSG_AI_ADAPTER_PATH=/absolute/path/to/adapter
docker compose -f compose.yaml -f compose.ai.yaml --profile ai up --build
```

Sign in through the existing account UI. Try a cube request, confirm it, and choose **Undo**. Use the [SELinux or CUDA overlays](ai-service/README.md#optional-docker-compose) when applicable. On a native development stack, set `CSG_AI_SERVICE_URL=http://127.0.0.1:8010` for Express and run FastAPI using the [local setup](ai-service/README.md#run-locally).

```sh
npm test
npm run build
npm run lint
npm --prefix backend run build
npm --prefix backend run test:chat
npm --prefix backend run test:auth
PYTHONPATH=ai-service python -m unittest discover -s ai-service/tests -v
```

The browser test creates a disposable account, so run it against a development database. Follow the native setup with Vite at `127.0.0.1:5173` and Express at `127.0.0.1:3000`. For the deterministic pass, set Express's `CSG_AI_SERVICE_URL` to `http://127.0.0.1:18012`. The test script starts that loopback mock. Playwright is a test-only tool and can be installed in a temporary directory.

```sh
browser_tools=$(mktemp -d)
npm --prefix "$browser_tools" install playwright
export PLAYWRIGHT_BROWSERS_PATH="$browser_tools/browsers"
"$browser_tools/node_modules/.bin/playwright" install firefox
export CSG_PLAYWRIGHT_MODULE="$browser_tools/node_modules/playwright/index.mjs"
node scripts/ai/design-chat-browser.mjs
```

Restart Express with no inference URL for `node scripts/ai/design-chat-browser.mjs --unavailable`. For `--real`, configure Express to point to the running FastAPI service with the original adapter. Tests exercise the real authentication cookies, API proxy, frontend review and CAD worker in all three modes.

## Changed files

| Area | Files |
| --- | --- |
| Review and chat | `src/components/DesignChat.tsx`, `src/components/AIPlanReview.tsx`, `src/pages/EditorPage.tsx` |
| CAD context and transactions | `src/ai/scene-context.ts`, `src/ai/apply-plan.ts`, `src/ai/execute.ts`, `src/cad/client.ts`, `src/cad/scene.ts`, `src/cad/service.ts`, `src/cad/settings.ts`, `src/cad/types.ts` |
| Authenticated proxy | `backend/src/designChat.ts`, `backend/src/server.ts`, `backend/.env.example`. The prototype `backend/src/interpretDesignRequest.ts` was removed. |
| Inference loader | `ai-service/csg_inference/model.py`, `ai-service/tests/test_generation.py` |
| Deployment | `compose.yaml`, `compose.ai.yaml`, `Dockerfile`, `nginx.conf` |
| Tests | `scripts/ai/tests/design-chat-worker.test.ts`, `backend/tests/design-chat.test.ts`, `backend/package.json`, `scripts/ai/design-chat-browser.mjs` |
| Documentation | `README.md`, `ai-service/README.md`, this report |

## Verification and measurements

- Repository suite passed all 30 test entries, including existing dataset checks. The frontend and backend TypeScript builds and lint passed. All three Express chat tests, the backend authentication test against TLS-enabled MySQL and all 14 FastAPI tests passed.
- Firefox with mocked inference passed authenticated forwarding, duplicate-click protection, Arabic text direction, review, discard, stale-scene rejection, failure rollback, clarification, unsupported replies, timeouts, invalid plans and undo/redo. The unavailable-service browser run still created and undid a cube using the manual tools.
- A production Compose smoke with mocked inference returned an Arabic clarification through Nginx and authenticated Express in 19 ms. Docker reported no published ports for the inference container.

On the first real startup, PEFT automatically chose disk offload after the base model was loaded for CPU, then failed because it had no offload directory. The loader now passes the selected device map to both the base model and PEFT. The model, adapter and training prompt are the same.

In the mock browser run, one three-step Arabic-request plan took 293 ms from typing and submitting to visible review, including 150 ms of simulated inference. Visible review to visible confirmation took 92 ms. These are individual local samples.

### Real browser smoke

Firefox ran the production frontend against the authenticated Express backend and FastAPI with the original English adapter and the pinned base on an Intel Core i5-1245U. Inference used PyTorch CPU bfloat16, four threads and the 512-token cap. Peak model-process resident memory was approximately 3.51 GiB.

| Request | Reviewed and applied geometry | Submit to review | Confirm to visible update |
| --- | --- | ---: | ---: |
| English, explicit 20 × 26 × 20 mm cuboid | 20 × 26 × 20 mm cuboid | 31.06 s | 97 ms |
| Arabic, 20 mm cube | 20 × 26 × 20 mm cuboid | 39.74 s | 108 ms |

Both plans were displayed before approval, ran through the worker, produced the displayed dimensions, and disappeared on Undo. The Arabic plan answered with the wrong height. A separate English request for a 20 mm cube with the starter box present returned the same incorrect cuboid, so the browser smoke discarded that proposal without execution. This shows why schema validation is paired with geometric review. These are single-request measurements and do not establish model accuracy across either language.

## Limitations

Chat sends one instruction with the current scene. A clarification is answered by sending a complete revised instruction. The model's existing prompt-length limit applies to the current confirmed journal and scene, so long modeling sessions can exceed it. Schema and reference validity do not establish that a plan fulfills the request, which is why the editor presents the commands before execution.
