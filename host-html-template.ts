import type { UiHostContext, UiResourceContent, UiResourceCsp } from "./types.ts";

// Use locally bundled AppBridge to avoid CDN Zod bundling issues
const DEFAULT_APP_BRIDGE_MODULE_URL = "/app-bridge.bundle.js";
const APP_SANDBOX = "allow-scripts allow-forms allow-modals allow-popups allow-downloads";
const APP_PROXY_SANDBOX = `${APP_SANDBOX} allow-same-origin`;
const APP_INNER_SANDBOX = APP_PROXY_SANDBOX;

export interface HostHtmlTemplateInput {
  sessionToken: string;
  serverName: string;
  toolName: string;
  toolArgs: Record<string, unknown>;
  resource: UiResourceContent;
  allowAttribute: string;
  hostContext?: UiHostContext;
  embedded?: boolean;
  appBridgeModuleUrl?: string;
  sandboxProxyUrl: string;
}

export function buildHostHtmlTemplate(input: HostHtmlTemplateInput): string {
  const hostContext = input.hostContext ?? {};

  const sessionToken = safeInlineJSON(input.sessionToken);
  const toolArgs = safeInlineJSON(input.toolArgs);
  const serverName = safeInlineJSON(input.serverName);
  const toolName = safeInlineJSON(input.toolName);
  const hostContextJson = safeInlineJSON(hostContext);
  const allowAttribute = safeInlineJSON(input.allowAttribute);
  const moduleUrl = safeInlineJSON(input.appBridgeModuleUrl ?? DEFAULT_APP_BRIDGE_MODULE_URL);
  const sandboxProxyUrl = safeInlineJSON(input.sandboxProxyUrl);
  const resourceCsp = safeInlineJSON(input.resource.meta.csp);
  const resourcePermissions = safeInlineJSON(input.resource.meta.permissions);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MCP UI - ${escapeHtml(input.serverName)} / ${escapeHtml(input.toolName)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #0f1115;
      --surface: #181c22;
      --text: #ecf0f5;
      --muted: #a9b2bf;
      --accent: #43c0ff;
      --border: rgba(255, 255, 255, 0.12);
      --good: #34d399;
      --warn: #fbbf24;
      --bad: #f87171;
    }
    :root[data-theme="dark"] { color-scheme: dark; }
    :root[data-theme="light"] {
      color-scheme: light;
      --bg: #f6f7fb;
      --surface: #ffffff;
      --text: #1d2939;
      --muted: #667085;
      --accent: #0ea5e9;
      --border: rgba(15, 23, 42, 0.14);
      --good: #059669;
      --warn: #b45309;
      --bad: #b91c1c;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; height: 100%; font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); }
    body { display: flex; flex-direction: column; min-height: 100vh; min-height: 100dvh; }
    header { background: var(--surface); border-bottom: 1px solid var(--border); padding: calc(10px + env(safe-area-inset-top, 0px)) calc(14px + env(safe-area-inset-right, 0px)) 10px calc(14px + env(safe-area-inset-left, 0px)); display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .title { display: flex; gap: 8px; align-items: baseline; min-width: 0; }
    .server { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; white-space: nowrap; }
    .tool { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .badge { border: 1px solid var(--border); border-radius: 999px; padding: 2px 8px; font-size: 11px; color: var(--muted); white-space: nowrap; }
    .controls { display: flex; gap: 8px; align-items: center; }
    .status { font-size: 12px; color: var(--muted); }
    .app-notice { margin: 0; padding: 8px 14px; color: var(--bad); font-size: 13px; }
    button { white-space: nowrap; border: 1px solid var(--border); background: transparent; color: var(--text); border-radius: 8px; padding: 6px 10px; cursor: pointer; font-size: 12px; }
    button.primary { border-color: color-mix(in srgb, var(--good) 40%, var(--border) 60%); color: var(--good); }
    button.danger { border-color: color-mix(in srgb, var(--bad) 40%, var(--border) 60%); color: var(--bad); }
    button:hover { background: color-mix(in srgb, var(--surface) 75%, var(--accent) 25%); }
    main { flex: 1; min-height: 0; padding: 10px; padding-inline: calc(10px + env(safe-area-inset-left, 0px)) calc(10px + env(safe-area-inset-right, 0px)); padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); display: flex; }
    iframe { width: 100%; height: 100%; border: 1px solid var(--border); border-radius: 10px; background: white; }
    .overlay { position: fixed; inset: 0; background: color-mix(in srgb, var(--bg) 90%, black 10%); display: none; align-items: center; justify-content: center; z-index: 2; padding: 16px; }
    .overlay.visible { display: flex; }
    .panel { width: min(680px, calc(100vw - 40px)); background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 18px; }
    .panel h2 { margin: 0 0 8px; font-size: 16px; }
    .panel p { margin: 0; color: var(--muted); line-height: 1.4; font-size: 14px; white-space: pre-wrap; }
    @media (max-width: 640px) {
      header { align-items: stretch; flex-direction: column; gap: 8px; }
      .title { flex-wrap: wrap; row-gap: 4px; }
      .server { flex-basis: 100%; }
      .controls { width: 100%; flex-wrap: wrap; }
      .status { flex: 1 0 100%; }
      button { min-height: 44px; padding: 10px 14px; }
      main { padding: 6px; padding-inline: calc(6px + env(safe-area-inset-left, 0px)) calc(6px + env(safe-area-inset-right, 0px)); padding-bottom: calc(6px + env(safe-area-inset-bottom, 0px)); }
      iframe { border-radius: 6px; }
      .panel { width: 100%; }
    }
  </style>
</head>
<body>
  <header>
    <div class="title">
      <span class="server">MCP · <span id="server-name"></span></span>
      <span class="tool" id="tool-name"></span>
      <span class="badge">Sandboxed</span>
    </div>
    <div class="controls">
      <span class="status" id="status" role="status">${input.embedded ? 'Loading MCP App…' : 'Loading UI...'}</span>
      ${input.embedded ? '<button type="button" id="return-to-pi" hidden>Back to Pi</button>' : ''}
      <button class="primary" id="done-btn" title="Cmd/Ctrl+Enter">Done</button>
      <button class="danger" id="cancel-btn" title="Escape">Cancel</button>
    </div>
  </header>
  ${input.embedded ? `<p class="app-notice" id="app-notice" role="status" hidden></p>
  <div class="overlay" id="consent-overlay">
    <section class="panel" aria-label="MCP tool permission">
      <h2>Allow this app to call server tools?</h2>
      <button type="button" id="consent-deny">Deny</button>
      <button type="button" class="primary" id="consent-allow">Allow</button>
    </section>
  </div>` : ""}
  <main>
    <iframe id="mcp-app" sandbox="${APP_PROXY_SANDBOX}" referrerpolicy="no-referrer"></iframe>
  </main>
  <div class="overlay" id="error-overlay">
    <div class="panel">
      <h2>UI Error</h2>
      <p id="error-message"></p>
    </div>
  </div>
  <div class="overlay" id="completion-overlay">
    <div class="panel">
      <h2>Done</h2>
      <p>MCP UI session finished. You can close this page and return to Pi.</p>
    </div>
  </div>
  <script type="module">
    import { AppBridge, PostMessageTransport } from ${moduleUrl};

    const SESSION_TOKEN = ${sessionToken};
    const SERVER_NAME = ${serverName};
    const TOOL_NAME = ${toolName};
    const TOOL_ARGS = ${toolArgs};
    const HOST_CONTEXT = ${hostContextJson};
    const ALLOW_ATTRIBUTE = ${allowAttribute};
    const EMBEDDED = ${input.embedded === true};
    const SANDBOX_PROXY_URL = ${sandboxProxyUrl};
    const RESOURCE_CSP = ${resourceCsp};
    const RESOURCE_PERMISSIONS = ${resourcePermissions};
    const INNER_SANDBOX = ${safeInlineJSON(APP_INNER_SANDBOX)};
    const STREAM_CONTEXT_KEY = "pi-mcp-adapter/stream";
    const STREAM_PATCH_METHOD = "notifications/pi-mcp-adapter/ui-result-patch";

    const iframe = document.getElementById("mcp-app");
    const statusNode = document.getElementById("status");
    const appNotice = document.getElementById("app-notice");
    const returnToPi = document.getElementById("return-to-pi");
    returnToPi?.addEventListener("click", (event) => {
      if (event.isTrusted && !returnToPi.hidden && window.parent !== window) {
        // A packaged Workspace window has an opaque file origin. Send no session data.
        window.parent.postMessage({ type: "workspace:mcp-apps:return-to-pi:v1" }, "*");
      }
    });
    const doneBtn = document.getElementById("done-btn");
    const cancelBtn = document.getElementById("cancel-btn");
    const errorOverlay = document.getElementById("error-overlay");
    const completionOverlay = document.getElementById("completion-overlay");
    const errorMessage = document.getElementById("error-message");
    const sandboxProxyOrigin = new URL(SANDBOX_PROXY_URL).origin;

    document.getElementById("server-name").textContent = SERVER_NAME;
    document.getElementById("tool-name").textContent = TOOL_NAME;

    const setStatus = (text, isError = false) => {
      statusNode.textContent = text;
      statusNode.style.color = isError ? "var(--bad)" : "var(--muted)";
    };

    let hostError;
    const showError = (message) => {
      if (EMBEDDED) {
        hostError = message;
        refreshAppStatus();
        return;
      }
      errorMessage.textContent = message;
      errorOverlay.classList.add("visible");
      setStatus("Error", true);
    };

    let completionPending = false;
    const showCompletion = () => {
      completionOverlay.classList.add("visible");
      setStatus("Complete");
    };
    const closeOrShowDone = () => {
      completionPending = true;
      window.close();
      setTimeout(() => {
        if (!document.hidden) {
          showCompletion();
        }
      }, 1000);
    };
    document.addEventListener("visibilitychange", () => {
      if (completionPending && !document.hidden) {
        showCompletion();
      }
    });

    const postRequest = async (endpoint, params, consent) => {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: SESSION_TOKEN, params, consent }),
      });

      const body = await response.json().catch(() => ({ ok: false, error: "Invalid JSON response" }));
      if (endpoint === "/proxy/tools/call" && response.status === 403 &&
          (body.toolConsent === "shared" || body.toolConsent === "per-call")) return body;
      if (!response.ok || !body.ok) {
        const message = body.error || ("HTTP " + response.status);
        throw new Error(message);
      }
      return body;
    };
    const post = async (endpoint, params) => (await postRequest(endpoint, params)).result ?? {};

    let pendingSharedConsent;
    let perCallConsent = Promise.resolve();
    let checkPendingConsent;
    let cancelConsentPrompt;
    let consentClosed = false;
    const stopPromptingForConsent = () => {
      consentClosed = true;
      cancelConsentPrompt?.();
    };
    const hasSharedGrant = async () => {
      const { granted } = await post("/proxy/ui/consent-status", {}).catch(() => ({}));
      return granted === true;
    };
    async function askForToolConsent(shared) {
      if (consentClosed) return;
      const overlay = document.getElementById("consent-overlay");
      if (!overlay) {
        if (shared && await hasSharedGrant()) return;
        if (consentClosed) return;
        return window.confirm(shared ? "Allow this UI to call server tools for this session?" : "Allow this tool call?");
      }
      return new Promise((resolve) => {
        const allow = document.getElementById("consent-allow");
        const deny = document.getElementById("consent-deny");
        let settled = false;
        const finish = (decision) => {
          settled = true;
          overlay.classList.remove("visible");
          allow.onclick = deny.onclick = null;
          checkPendingConsent = cancelConsentPrompt = undefined;
          resolve(decision);
        };
        allow.onclick = (event) => { if (event.isTrusted) finish(true); };
        deny.onclick = (event) => { if (event.isTrusted) finish(false); };
        cancelConsentPrompt = () => finish(undefined);
        if (shared) {
          checkPendingConsent = async () => {
            const granted = await hasSharedGrant();
            if (settled) return;
            if (granted) finish(undefined); // A sibling granted consent. Recheck at the tool endpoint.
            else overlay.classList.add("visible");
          };
          // Cover a grant arriving between the tool refusal and opening this prompt.
          void checkPendingConsent();
        } else {
          overlay.classList.add("visible");
        }
      });
    }
    function requestToolConsent(shared) {
      if (shared) {
        pendingSharedConsent ??= askForToolConsent(true).finally(() => { pendingSharedConsent = undefined; });
        return pendingSharedConsent;
      }
      const decision = perCallConsent.then(() => askForToolConsent(false));
      perCallConsent = decision.catch(() => {});
      return decision;
    }
    const initialStreamContext = HOST_CONTEXT?.[STREAM_CONTEXT_KEY];
    const streamMode = initialStreamContext?.mode === "stream-first" ? "stream-first" : "eager";
    const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    const isTheme = (value) => value === "dark" || value === "light";
    const initialTheme = new URLSearchParams(location.search).get("workspaceTheme");
    let workspaceTheme = EMBEDDED && isTheme(initialTheme) ? initialTheme : undefined;
    let suppliedContext = HOST_CONTEXT;
    const viewContext = () => ({
      ...suppliedContext,
      theme: workspaceTheme ?? suppliedContext.theme ?? (colorScheme.matches ? "dark" : "light"),
    });
    document.documentElement.dataset.theme = viewContext().theme;

    const bridge = new AppBridge(
      null,
      { name: "pi", version: "1.0.0" },
      {
        serverTools: {},
        openLinks: {},
        logging: {},
        updateModelContext: {},
        message: {},
        sandbox: {
          ...(RESOURCE_CSP ? { csp: RESOURCE_CSP } : {}),
          ...(RESOURCE_PERMISSIONS ? { permissions: RESOURCE_PERMISSIONS } : {}),
        },
      },
      { hostContext: viewContext() }
    );
    const updateHostContext = () => {
      const context = viewContext();
      document.documentElement.dataset.theme = context.theme;
      bridge.setHostContext(context);
    };

    let sandboxResourceSent = false;
    bridge.onsandboxready = () => {
      if (sandboxResourceSent) return;
      sandboxResourceSent = true;
      void bridge.sendSandboxResourceReady({
        // The proxy performs a normal HTTP navigation to its session-bound
        // resource route. Provider HTML never crosses this trusted document.
        html: "",
        sandbox: INNER_SANDBOX,
        ...(RESOURCE_CSP ? { csp: RESOURCE_CSP } : {}),
        ...(RESOURCE_PERMISSIONS ? { permissions: RESOURCE_PERMISSIONS } : {}),
      }).catch((error) => {
        showError("Failed to load MCP App resource: " + String(error));
      });
    };

    bridge.oncalltool = async (params) => {
      let consent;
      while (!consentClosed) {
        const response = await postRequest("/proxy/tools/call", params, consent);
        if (!response.toolConsent) return response.result;
        consent = await requestToolConsent(response.toolConsent === "shared");
      }
      throw new Error("MCP App session ended");
    };

    bridge.onmessage = async (params) => post("/proxy/ui/message", params);
    bridge.onupdatemodelcontext = async (params) => post("/proxy/ui/context", params);
    
    // Also listen for raw postMessage events with custom types (notify, prompt, intent, etc.)
    // These bypass the AppBridge protocol but are used by some MCP UI implementations
    window.addEventListener("message", async (event) => {
      if (event.source !== iframe.contentWindow || event.origin !== sandboxProxyOrigin) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;
      
      // Skip AppBridge protocol messages (handled by bridge)
      if (data.jsonrpc || (typeof data.method === "string" && (data.method.startsWith("app/") || data.method.startsWith("host/")))) return;
      
      // Handle raw UI action messages
      const msgType = data.type;
      if (typeof msgType !== "string") return;
      
      if (msgType === "notify" || msgType === "prompt" || msgType === "intent" || msgType === "message") {
        // Standard MCP-UI types - preserve their semantics
        // Support both { type, payload: {...} } and { type, field: value } formats
        const { type: _, payload, ...directFields } = data;
        await post("/proxy/ui/message", { type: msgType, ...directFields, ...(payload || {}) }).catch(() => {});
      } else if (!msgType.startsWith("ui-lifecycle-") && !msgType.startsWith("ui-message-")) {
        // Any other custom type - forward as intent with type as intent name
        // (Skip internal lifecycle/ack messages)
        const payload = data.payload || {};
        await post("/proxy/ui/message", {
          type: "intent",
          intent: msgType,
          params: payload,
        }).catch(() => {});
      }
    });
    bridge.ondownloadfile = async (params) => post("/proxy/ui/download-file", params);
    bridge.onrequestdisplaymode = async (params) => post("/proxy/ui/request-display-mode", params);
    bridge.onopenlink = async (params) => {
      const result = await post("/proxy/ui/open-link", params);
      if (!result.isError) {
        window.open(params.url, "_blank", "noopener,noreferrer");
        // Notify agent about the link open
        await post("/proxy/ui/message", {
          type: "intent",
          intent: "open_link",
          params: { url: params.url }
        }).catch(() => {});
      }
      return result;
    };

    // SSE can replay results while the app is still loading its scripts. Hold
    // tool events until the app has completed the MCP Apps handshake.
    const pendingToolEvents = [];
    const maxPendingToolEvents = 128;
    let appInitialized = false;
    let toolEventsOverflowed = false;
    let initializationDelayed = false;
    let connectionInterrupted = false;
    let toolOutcome;
    function refreshAppStatus() {
      if (!EMBEDDED) return;
      returnToPi.hidden = !toolOutcome;
      const notice = hostError ?? (initializationDelayed && !appInitialized
        ? "The app did not initialize in time. It can still open if it finishes loading." : "");
      appNotice.textContent = notice;
      appNotice.hidden = !notice;
      if (hostError) setStatus("MCP App error", true);
      else if (connectionInterrupted) setStatus("Connection to the tool interrupted", true);
      else if (!appInitialized && initializationDelayed) setStatus("MCP App not ready", true);
      else if (!appInitialized) setStatus("Loading MCP App…");
      else if (toolOutcome === "error") setStatus("Tool failed — see Pi for details", true);
      else if (toolOutcome === "cancelled") setStatus("Tool did not complete — see Pi for details", true);
      else if (toolOutcome === "result") setStatus("Tool result received");
      else if (streamMode === "stream-first") setStatus("Streaming tool result…");
      else setStatus("Waiting for tool result…");
    }
    const initializationTimer = EMBEDDED ? setTimeout(() => {
      initializationDelayed = true;
      refreshAppStatus();
    }, 5000) : undefined;
    const toolEventHandlers = {
      "tool-input": (params) => bridge.sendToolInput(params),
      "tool-result": (params) => bridge.sendToolResult(params),
      "tool-cancelled": (params) => bridge.sendToolCancelled(params),
      "result-patch": (params) => bridge.notification({ method: STREAM_PATCH_METHOD, params }),
    };
    async function forwardToolEvent(type, params) {
      try {
        await toolEventHandlers[type](params);
      } catch (error) {
        showError("Failed to forward " + type + ": " + String(error));
      }
    }

    bridge.oninitialized = () => {
      if (appInitialized) return;
      appInitialized = true;
      clearTimeout(initializationTimer);
      if (toolEventsOverflowed) return;
      if (EMBEDDED) refreshAppStatus();
      else setStatus(streamMode === "stream-first" ? "Streaming…" : "Connected");
      if (streamMode !== "stream-first") {
        void bridge.sendToolInput({ arguments: TOOL_ARGS }).catch((error) => {
          showError("Failed to forward tool input: " + String(error));
        });
      }
      for (const [type, params] of pendingToolEvents.splice(0)) void forwardToolEvent(type, params);
    };

    bridge.onsizechange = ({ width, height }) => {
      if (typeof width === "number" && width > 0) {
        iframe.style.minWidth = Math.min(width, window.innerWidth - 24) + "px";
      }
      if (typeof height === "number" && height > 0) {
        iframe.style.height = Math.max(height, 320) + "px";
      }
    };

    if (ALLOW_ATTRIBUTE) {
      iframe.setAttribute("allow", ALLOW_ATTRIBUTE);
    }

    // Connect bridge BEFORE loading iframe to ensure we're listening when the app sends ui/initialize
    const sandboxMessageGuard = (event) => {
      if (event.source === iframe.contentWindow && event.origin !== sandboxProxyOrigin) {
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener("message", sandboxMessageGuard, true);
    try {
      const transport = new PostMessageTransport(iframe.contentWindow, iframe.contentWindow);
      await bridge.connect(transport);
      colorScheme.addEventListener("change", updateHostContext);
      if (EMBEDDED && window.parent !== window) {
        window.addEventListener("message", (event) => {
          // Only the embedding window can change the host theme, not the widget.
          if (event.source !== window.parent || event.data?.type !== "workspace:mcp-apps:theme:v1" || !isTheme(event.data.theme)) return;
          workspaceTheme = event.data.theme;
          updateHostContext();
        });
      }
      updateHostContext();
    } catch (error) {
      console.error("[host] Bridge connection failed:", error);
      showError("Failed to initialize AppBridge: " + String(error));
    }

    const iframeLoaded = new Promise((resolve) => {
      iframe.onload = resolve;
    });
    iframe.src = SANDBOX_PROXY_URL;
    await iframeLoaded;

    const eventSource = new EventSource("/events?session=" + encodeURIComponent(SESSION_TOKEN));
    for (const type of Object.keys(toolEventHandlers)) {
      eventSource.addEventListener(type, (event) => {
        let params;
        try { params = JSON.parse(event.data); }
        catch (error) { showError("Failed to read " + type + ": " + String(error)); return; }
        if (EMBEDDED && (type === "tool-result" || type === "tool-cancelled")) {
          // Receiving a result does not tell us whether the sandboxed app rendered it.
          toolOutcome = type === "tool-cancelled" ? "cancelled" : params?.isError ? "error" : "result";
          refreshAppStatus();
        }
        if (toolEventsOverflowed) return;
        if (appInitialized) {
          void forwardToolEvent(type, params);
        } else if (pendingToolEvents.length < maxPendingToolEvents) {
          pendingToolEvents.push([type, params]);
        } else {
          toolEventsOverflowed = true;
          pendingToolEvents.length = 0;
          showError("MCP App received too many tool events before initializing. Reopen this UI to retry.");
        }
      });
    }
    eventSource.addEventListener("resource-updated", () => {
      setStatus("Resource updated on the server. Reopen this UI to load the latest version.");
    });
    eventSource.addEventListener("host-context", (event) => {
      try {
        suppliedContext = { ...suppliedContext, ...JSON.parse(event.data) };
        updateHostContext();
      } catch {}
    });
    let teardown;
    const teardownOnce = () => teardown ??= bridge.teardownResource({}).catch(() => {});
    eventSource.addEventListener("session-complete", async () => {
      stopPromptingForConsent();
      await teardownOnce();
      eventSource.close();
      closeOrShowDone();
    });
    if (EMBEDDED) eventSource.addEventListener("session-closing", (event) => {
      void complete(JSON.parse(event.data).reason);
    });
    if (EMBEDDED) {
      eventSource.addEventListener("consent-granted", () => { void checkPendingConsent?.(); });
      eventSource.onopen = () => {
        void checkPendingConsent?.();
        connectionInterrupted = false;
        refreshAppStatus();
      };
    }
    eventSource.onerror = () => {
      if (EMBEDDED) {
        connectionInterrupted = true;
        refreshAppStatus();
      } else setStatus("Connection lost", true);
    };

    const heartbeat = setInterval(() => {
      post("/proxy/ui/heartbeat", {}).catch(() => {});
    }, 10000);

    let completion;
    const complete = (reason) => completion ??= (async () => {
      stopPromptingForConsent();
      clearTimeout(initializationTimer);
      if (EMBEDDED) {
        // Send the request before acknowledging closure. Bound the wait even when
        // the App closes itself and there is no server-side close timer yet.
        let deadline;
        await Promise.race([teardownOnce(), new Promise(resolve => { deadline = setTimeout(resolve, 900); })]);
        clearTimeout(deadline);
      }
      try {
        await post("/proxy/ui/complete", { reason });
      } catch {}
      if (!EMBEDDED) await teardownOnce();
      clearInterval(heartbeat);
      eventSource.close();
      closeOrShowDone();
    })();

    doneBtn.addEventListener("click", () => complete("done"));
    cancelBtn.addEventListener("click", () => complete("cancel"));
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        complete("cancel");
      } else if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        complete("done");
      }
    });
  </script>
</body>
</html>`;
}

export function buildCspMetaContent(csp: UiResourceCsp | undefined): string {
  return buildCspContent(csp, APP_SANDBOX);
}

/** CSP for provider HTML navigated on the isolated proxy origin. */
export function buildSandboxResourceCsp(csp: UiResourceCsp | undefined): string {
  return buildCspContent(csp, APP_INNER_SANDBOX);
}

function buildCspContent(csp: UiResourceCsp | undefined, sandbox: string): string {
  const resourceDomains = sanitizeCspDomains(csp?.resourceDomains);
  const connectDomains = sanitizeCspDomains(csp?.connectDomains);
  const frameDomains = sanitizeCspDomains(csp?.frameDomains);
  const baseUriDomains = sanitizeCspDomains(csp?.baseUriDomains);

  return [
    "default-src 'none'",
    `sandbox ${sandbox}`,
    toDirective("script-src", ["'self'", "'unsafe-inline'"], resourceDomains),
    toDirective("style-src", ["'self'", "'unsafe-inline'"], resourceDomains),
    toDirective("font-src", ["'self'"], resourceDomains),
    toDirective("img-src", ["'self'", "data:"], resourceDomains),
    toDirective("media-src", ["'self'", "data:"], resourceDomains),
    connectDomains.length > 0
      ? `connect-src ${connectDomains.join(" ")}`
      : "connect-src 'none'",
    frameDomains.length > 0
      ? `frame-src ${frameDomains.join(" ")}`
      : "frame-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    baseUriDomains.length > 0
      ? `base-uri ${baseUriDomains.join(" ")}`
      : "base-uri 'self'",
  ].join("; ");
}

function toDirective(name: string, trustedSources: string[], domains: string[]): string {
  return `${name} ${[...new Set([...trustedSources, ...domains])].join(" ")}`;
}

function sanitizeCspDomains(domains: unknown): string[] {
  if (!Array.isArray(domains)) return [];

  return [...new Set(domains.filter(
    (domain): domain is string =>
      typeof domain === "string" &&
      domain.length > 0 &&
      // HTTP headers must be printable ASCII; rejecting all other code points also
      // excludes every C0/C1 control character before Node serializes the policy.
      /^[\x21-\x7E]+$/.test(domain) &&
      !/[;'"]/.test(domain),
  ))];
}

function safeInlineJSON(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) return "undefined";
  return json
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
