# The Workspace fork

The `workspace/mcp-apps` branch adds embedded MCP Apps for [The Workspace](https://github.com/diodac/the-workspace). It is based on upstream `v7.0.1`.

Install this branch in Pi with `pi install git:github.com/diodac/pi-mcp-adapter@workspace/mcp-apps`, then run `/reload` or start a new Pi session. Use only one adapter installation at a time; remove the npm or local installation first if switching.

## Why the fork exists

The original adapter opened a separate viewer and kept only one active UI session. The Workspace needs one module per Pi terminal with several independent MCP App views, including repeated calls to the same tool. A new view must not overwrite, close, or select an existing view. Pi terminals outside The Workspace retain the normal viewer behavior.

## Keep this behavior when updating

- In a Workspace terminal, the adapter announces each new view through `workspace:mcp-apps:host:v1` **before waiting for the tool result**. Some tools need user input in that view before they can return. The consumer is `src/backend/terminal/pi-response-preview.ts` in the Workspace app. Keep the contract compatible or migrate both sides together. Do not send the session URL to the model or launch the system browser in embedded mode. When the host supplies `shouldOpen(server, tool)` and it returns `false`, execute the tool without opening a view, reading a UI resource, or falling back to another viewer.
- Keep independent tool inputs, results, and lifetimes for each embedded view; selecting a different view in Workspace must not reset it. Preserve the adapter's sandbox and the separate `approveTools` policy. Ask for tool consent inside the embedded view instead of opening a browser dialog. The adapter checks consent at call time; the default grant is shared by views of the same server in the same Pi session.
- Return the result of an app-initiated tool call to the app without turning the completed action into a model intent. `ui/message` can start a follow-up; `ui/update-model-context` never starts one. Pi uses the latest context from each open view on its next model request. An empty update clears that view's context, and closing the view stops adding it automatically. The adapter does not write these updates to the Pi transcript.
- Opening the view before the tool returns does not guarantee the app is ready before the result arrives. Wait for `ui/notifications/initialized` before forwarding tool events, including results replayed from SSE. Otherwise apps that load their code from a remote bundle can show a blank view even though the handshake eventually succeeds.
- Workspace supplies the initial theme in `workspaceTheme` on the host URL and later changes through `workspace:mcp-apps:theme:v1` from the parent frame. Forward the effective theme through `hostContext.theme` without reloading the widget. The host iframe's media query alone does not follow Workspace's manual theme in Electron.
- The MCP Apps pane is embedded in the Workspace layout, not in the Pi transcript. The protocol has no side-pane mode: advertise `inline` only. Do not report `fullscreen` or `pip` unless the host actually changes the presentation.
- The embedded toolbar distinguishes app initialization from receiving a tool result. An initialization timeout is a notice, not a reason to close the app. After a result or cancellation, the trusted host document can send `workspace:mcp-apps:return-to-pi:v1` to Workspace on user click. This message contains no session data; Workspace verifies the source frame and origin.
- On normal closure, send `ui/resource-teardown` before removing the view. Give the app a short, bounded chance to respond so an unresponsive app cannot block closing. For OpenAI host compatibility, a final tool result with `_meta["openai/closeWidget"]` set to `true` closes only that invocation's embedded view and still returns the result to Pi. This is not a standard MCP Apps field; it does not affect the shared standalone viewer.

## Upgrade and verify

1. Update this branch from upstream release tags, not from `main`. Fetch the [upstream repository](https://github.com/nicobailon/pi-mcp-adapter) and compare the target release with the fork, especially UI lifecycle, host hooks, and approvals. Prefer upstream code that already meets the contract. If a security fix or a bug that blocks The Workspace cannot wait for the next release, backport only the fix and its required dependencies.
2. Integrate the target release on a fork branch. Run `npm ci`, `npm run typecheck`, the adapter’s UI tests, and `npm audit --omit=dev` in the fork checkout.
3. From a Workspace app checkout with dependencies installed, run its Electron smoke test against the **fork**, not the npm package:

   ```sh
   npm run build
   WORKSPACE_TEST_HC_BIN="$(command -v hc)" \
     WORKSPACE_TEST_PI_BIN="$(command -v pi)" \
     WORKSPACE_TEST_MCP_ADAPTER="/path/to/pi-mcp-adapter" \
     node --test --test-name-pattern='MCP Apps open' src/electron/smoke.test.cjs
   ```

   The test should run, not skip. Its local fixture covers independent views, placement, consent, delayed initialization, and teardown. No external MCP server or credentials are needed.
