import { afterEach, describe, expect, it, vi } from "vitest";
import { execFile } from "node:child_process";
import type { CallToolResult } from "@modelcontextprotocol/client";
import { ConsentManager } from "../consent-manager.ts";
import { createDirectToolExecutor } from "../direct-tools.ts";
import { executeCall } from "../proxy-modes.ts";
import { getActiveUiModelContext, maybeStartUiSession } from "../ui-session.ts";
import type { UiMessageParams, UiModelContextParams } from "../types.ts";

const glimpseMocks = vi.hoisted(() => ({
  isGlimpseAvailable: vi.fn(() => true),
  openGlimpseWindow: vi.fn(),
}));

vi.mock("../glimpse-ui.ts", () => glimpseMocks);
vi.mock("node:child_process", () => ({
  execFile: vi.fn((_command, _options, callback) => callback(null, "")),
}));

function textOf(result: any): string {
  return result.content.map((entry: any) => entry.text ?? "").join("\n");
}

function makeState() {
  const callTool = vi.fn(async (): Promise<CallToolResult> => ({
    isError: false,
    content: [{ type: "text" as const, text: "tool output" }],
  }));
  const connection = {
    status: "connected" as const,
    client: { callTool },
    tools: [{ name: "app", description: "App", inputSchema: { type: "object" } }],
    resources: [],
  };
  const state = {
    config: { settings: { toolPrefix: "server" }, mcpServers: { demo: { command: "demo" } } },
    manager: {
      getConnection: vi.fn(() => connection),
      getAllConnections: vi.fn(() => new Map([["demo", connection]])),
      getRequestOptions: vi.fn(() => undefined),
      touch: vi.fn(),
      incrementInFlight: vi.fn(),
      decrementInFlight: vi.fn(),
      registerUiStreamListener: vi.fn(),
      removeUiStreamListener: vi.fn(),
    },
    lifecycle: {},
    toolMetadata: new Map([
      ["demo", [{ name: "demo_app", originalName: "app", description: "App", uiResourceUri: "ui://app" }]],
    ]),
    serverInstructions: new Map(),
    failureTracker: new Map(),
    uiResourceHandler: {
      readUiResource: vi.fn(async () => ({
        uri: "ui://app",
        html: "<main>App</main>",
        mimeType: "text/html",
        meta: {},
      })),
    },
    consentManager: new ConsentManager("never"),
    uiServer: null,
    completedUiSessions: [],
    openBrowser: vi.fn(async () => undefined),
    sendMessage: vi.fn(),
    ui: {
      notify: vi.fn(),
      setStatus: vi.fn(),
      theme: { fg: (_name: string, value: string) => value },
    },
  } as any;

  return { state, callTool };
}

afterEach(() => {
  delete process.env.MCP_UI_VIEWER;
  delete process.env.SSH_CONNECTION;
  delete process.env.SSH_TTY;
  vi.mocked(execFile).mockImplementation((_command: any, _options: any, callback: any) => callback(null, "") as any);
  glimpseMocks.isGlimpseAvailable.mockClear();
  glimpseMocks.openGlimpseWindow.mockClear();
});

describe("remote MCP UI viewers", () => {
  it("skips Glimpse and prints a remote access hint for SSH sessions", async () => {
    process.env.SSH_CONNECTION = "192.0.2.10 55555 127.0.0.1 22";
    const { state } = makeState();

    const runtime = await maybeStartUiSession(state, {
      serverName: "demo",
      toolName: "app",
      toolArgs: {},
      uiResourceUri: "ui://app",
    });

    expect(runtime).toMatchObject({ viewer: "browser", windowOpen: true });
    expect(state.openBrowser).toHaveBeenCalledWith(expect.stringContaining("http://localhost:"));
    expect(glimpseMocks.isGlimpseAvailable).not.toHaveBeenCalled();
    expect(glimpseMocks.openGlimpseWindow).not.toHaveBeenCalled();
    expect(state.ui.notify).toHaveBeenCalledWith(expect.stringContaining("This looks like a remote session"), "info");
    expect(state.ui.notify).toHaveBeenCalledWith(expect.stringContaining("SSH: run `ssh -L"), "info");
    const handle = state.uiServer;
    expect(state.ui.notify).toHaveBeenCalledWith(
      expect.stringContaining(`-L ${handle.proxyPort}:127.0.0.1:${handle.proxyPort}`),
      "info",
    );

    runtime?.close("test-cleanup");
  });

  it("uses local-window wording when a remote login is active but Glimpse opened", async () => {
    vi.mocked(execFile).mockImplementation((_command: any, _options: any, callback: any) => callback(null, "nico ttys001 2026-08-02 08:00 (192.0.2.10)\n") as any);
    const { state } = makeState();
    glimpseMocks.openGlimpseWindow.mockResolvedValueOnce({ close: vi.fn() });

    const runtime = await maybeStartUiSession(state, {
      serverName: "demo",
      toolName: "app",
      toolArgs: {},
      uiResourceUri: "ui://app",
    });

    expect(runtime).toMatchObject({ viewer: "glimpse", windowOpen: true });
    expect(state.ui.notify).toHaveBeenCalledWith(expect.stringContaining("MCP UI opened on this host"), "info");
    expect(state.ui.notify).toHaveBeenCalledWith(expect.stringContaining("If you're controlling this session remotely"), "info");

    runtime?.close("test-cleanup");
  });
});

describe("MCP UI interactions", () => {
  it("returns the tool result without triggering a turn, but still forwards an explicit prompt", async () => {
    process.env.MCP_UI_VIEWER = "none";
    const { state, callTool } = makeState();
    const runtime = await maybeStartUiSession(state, {
      serverName: "demo",
      toolName: "app",
      toolArgs: {},
      uiResourceUri: "ui://app",
    });
    if (!runtime) throw new Error("expected UI runtime");
    const handle = state.uiServer;
    const post = (endpoint: string, params: object) => fetch(new URL(endpoint, runtime.url), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: handle.sessionToken, params }),
    });

    try {
      const args = { text: "Send this once" };
      const call = await post("/proxy/tools/call", { name: "app", arguments: args });
      expect(await call.json()).toMatchObject({ ok: true, result: { content: [{ text: "tool output" }] } });
      const legacy = await post("/proxy/ui/generated-tool-call-intent", { tool: "app", arguments: args });
      expect(legacy.status).toBe(404);
      expect(callTool).toHaveBeenCalledTimes(1);
      expect(handle.getSessionMessages().intents).toEqual([]);
      expect(state.sendMessage).not.toHaveBeenCalled();

      const prompt = await post("/proxy/ui/message", { role: "user", content: [{ type: "text", text: "Summarize this" }] });
      expect(prompt.status).toBe(200);
      expect(state.sendMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ customType: "mcp-ui-prompt", details: expect.objectContaining({ prompt: "Summarize this" }) }),
        { triggerTurn: true },
      );
    } finally {
      runtime.close("test-cleanup");
    }
  });

  it("keeps independent embedded contexts without starting a turn", async () => {
    const { state } = makeState();
    state.owner = { signal: new AbortController().signal, isActive: () => true, addCleanup: vi.fn() };
    const views: Array<{ url: string; close(): Promise<void> }> = [];
    const host = { open(view: (typeof views)[number]) { views.push(view); return () => {}; } };
    const open = () => maybeStartUiSession(state, {
      serverName: "demo",
      toolName: "app",
      toolArgs: {},
      uiResourceUri: "ui://app",
      host,
    });
    const post = async (index: number, method: "context" | "message", params: UiModelContextParams | UiMessageParams) => {
      const url = new URL(views[index]!.url);
      const response = await fetch(new URL(`/proxy/ui/${method}`, url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: url.searchParams.get("session"), params }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, result: {} });
    };
    const update = (index: number, selection: string) => post(index, "context", { structuredContent: { selection } });

    try {
      await open();
      await open();
      await update(0, "stale");
      await update(1, "other view");
      await update(0, "latest");
      expect(state.sendMessage).not.toHaveBeenCalled();
      expect(getActiveUiModelContext(state)).toEqual([
        expect.stringContaining('"selection":"latest"'),
        expect.stringContaining('"selection":"other view"'),
      ]);
      expect(getActiveUiModelContext(makeState().state)).toEqual([]);

      await post(0, "context", {});
      expect(getActiveUiModelContext(state)).toEqual([expect.stringContaining('"selection":"other view"')]);
      await post(1, "message", { role: "user", content: [{ type: "text", text: "Explain this" }] });
      expect(state.sendMessage).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ customType: "mcp-ui-prompt" }), { triggerTurn: true },
      );
      await views[1]!.close();
      expect(getActiveUiModelContext(state)).toEqual([]);
    } finally {
      await Promise.all(views.map(view => view.close()));
    }
  });
});

describe("MCP_UI_VIEWER=none", () => {
  it.each(["none", "off", "disabled"])("suppresses window opening for %s", async (value) => {
    process.env.MCP_UI_VIEWER = value;
    const { state } = makeState();
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    let runtime: Awaited<ReturnType<typeof maybeStartUiSession>>;

    try {
      runtime = await maybeStartUiSession(state, {
        serverName: "demo",
        toolName: "app",
        toolArgs: {},
        uiResourceUri: "ui://app",
      });

      expect(runtime).toMatchObject({ viewer: "suppressed", windowOpen: false });
      expect(runtime?.url).toContain("http://localhost:");
      expect(state.openBrowser).not.toHaveBeenCalled();
      expect(glimpseMocks.isGlimpseAvailable).not.toHaveBeenCalled();
      expect(glimpseMocks.openGlimpseWindow).not.toHaveBeenCalled();
      expect(state.ui.notify).toHaveBeenCalledWith(expect.stringContaining("MCP UI window suppressed"), "info");
      const handle = state.uiServer;
      expect(state.ui.notify).toHaveBeenCalledWith(
        expect.stringContaining(`-L ${handle.proxyPort}:127.0.0.1:${handle.proxyPort}`),
        "info",
      );
      expect(state.ui.notify).toHaveBeenCalledWith(expect.not.stringContaining("Tool still ran"), "info");
      expect(consoleSpy).not.toHaveBeenCalled();

    } finally {
      runtime?.close("test-cleanup");
      consoleSpy.mockRestore();
    }
  });

  it("reports suppressed UI state in proxy tool results", async () => {
    process.env.MCP_UI_VIEWER = "none";
    const { state } = makeState();

    const result = await executeCall(state, "demo_app", {}, "demo");

    expect(textOf(result)).toContain("tool output");
    expect(textOf(result)).toContain("MCP UI window was suppressed");
    expect(textOf(result)).not.toContain("open in your browser");
    expect(result.details).toMatchObject({ uiOpen: false, uiViewer: "suppressed" });
    expect(result.details.uiUrl).toContain("http://localhost:");
    expect(state.openBrowser).not.toHaveBeenCalled();

    state.uiServer?.close("test-cleanup");
  });

  it("reports suppressed UI state in direct tool results", async () => {
    process.env.MCP_UI_VIEWER = "none";
    const { state } = makeState();
    const execute = createDirectToolExecutor(
      () => state,
      () => null,
      { serverName: "demo", originalName: "app", prefixedName: "demo_app", description: "App", uiResourceUri: "ui://app" },
    );

    const result = await execute("call-1", {}, undefined as any, () => {}, undefined as any);

    expect(textOf(result)).toContain("tool output");
    expect(textOf(result)).toContain("MCP UI window was suppressed");
    expect(textOf(result)).not.toContain("open in your browser");
    expect(result.details).toMatchObject({ uiOpen: false, uiViewer: "suppressed" });
    expect(result.details.uiUrl).toContain("http://localhost:");
    expect(state.openBrowser).not.toHaveBeenCalled();

    state.uiServer?.close("test-cleanup");
  });
});

describe("embedded view closure requested by a tool result", () => {
  it.each(["proxy", "direct"] as const)("closes only the %s invocation's view and preserves its inline result", async (path) => {
    const { state, callTool } = makeState();
    type View = { url: string; close(): Promise<void> };
    const views: Array<View & { release: ReturnType<typeof vi.fn> }> = [];
    state.owner = { signal: new AbortController().signal, isActive: () => true, addCleanup: vi.fn() };
    state.approvalEvents = {
      emit(event: string, host: { open?: (view: View) => () => void }) {
        if (event !== "workspace:mcp-apps:host:v1") return;
        host.open = (view) => {
          const release = vi.fn();
          views.push({ ...view, release });
          return release;
        };
      },
    };
    const direct = createDirectToolExecutor(
      () => state,
      () => null,
      { serverName: "demo", originalName: "app", prefixedName: "demo_app", description: "App", uiResourceUri: "ui://app" },
    );
    const run = (id: string) => path === "proxy"
      ? executeCall(state, "demo_app", {}, "demo")
      : direct(id, {}, undefined as any, () => {}, undefined as any);

    try {
      callTool.mockResolvedValueOnce({
        content: [{ type: "text", text: "keep this view" }],
        _meta: { "openai/closeWidget": path === "proxy" ? false : "true" },
      });
      expect((await run("keep")).details).toMatchObject({ uiOpen: true, uiViewer: "workspace" });

      callTool.mockImplementationOnce(async () => {
        // Exercise both an already mounted view and one that has not loaded yet.
        if (path === "proxy") {
          const host = await fetch(views[1]!.url);
          expect(host.status).toBe(200);
          await host.text();
        }
        return {
          content: [{ type: "text", text: "inline result" }],
          _meta: { "openai/closeWidget": true },
        };
      });
      const result = await run("close");
      expect(textOf(result)).toContain("inline result");
      expect(textOf(result)).not.toContain("is open in The Workspace");
      expect(result.details).toMatchObject({ uiOpen: false, uiViewer: "workspace" });
      expect(views).toHaveLength(2);
      if (path === "proxy") {
        const closing = new URL(views[1]!.url);
        const events = await fetch(new URL(`/events${closing.search}`, closing), { signal: AbortSignal.timeout(2000) });
        const decoder = new TextDecoder();
        let replay = "";
        for await (const chunk of events.body!) {
          replay += decoder.decode(chunk, { stream: true });
          if (replay.includes('data: {"reason":"tool_requested_close"}\n\n')) break;
        }
        expect(replay).toMatch(/event: tool-result\n[^\n]*inline result[^\n]*\n\n[\s\S]*event: session-closing\ndata: {"reason":"tool_requested_close"}/);
        expect(views[1]!.release).not.toHaveBeenCalled();
        const response = await fetch(new URL("/proxy/ui/complete", closing), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: closing.searchParams.get("session"), params: { reason: "tool_requested_close" } }),
        });
        expect(response.status).toBe(200);
        await response.json();
      }
      expect(views[1]!.release).toHaveBeenCalledOnce();
      expect(views[0]!.release).not.toHaveBeenCalled();
      expect(callTool).toHaveBeenCalledTimes(2);
      expect(state.openBrowser).not.toHaveBeenCalled();
    } finally {
      await Promise.all(views.map(view => view.close()));
    }
  });
});

describe("embedded view policy", () => {
  it.each(["proxy", "direct"] as const)("skips a filtered %s view before loading its resource", async (path) => {
    const { state, callTool } = makeState();
    const shouldOpen = vi.fn(async () => false);
    const open = vi.fn();
    state.approvalEvents = {
      emit(event: string, host: object) {
        if (event === "workspace:mcp-apps:host:v1") Object.assign(host, { shouldOpen, open });
      },
    };
    const direct = createDirectToolExecutor(
      () => state,
      () => null,
      { serverName: "demo", originalName: "app", prefixedName: "demo_app", description: "App", uiResourceUri: "ui://app" },
    );
    const result = path === "proxy"
      ? await executeCall(state, "demo_app", {}, "demo")
      : await direct("call-1", {}, undefined as any, () => {}, undefined as any);

    expect(textOf(result)).toBe("tool output");
    expect(shouldOpen).toHaveBeenCalledExactlyOnceWith("demo", "app");
    expect(callTool).toHaveBeenCalledOnce();
    expect(state.uiResourceHandler.readUiResource).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(state.ui.notify).not.toHaveBeenCalled();
    expect(state.openBrowser).not.toHaveBeenCalled();
  });
});

describe("per-server openUi: false", () => {
  it.each(["proxy", "direct"])("runs the %s tool call with an inline result and no UI session", async (path) => {
    const { state, callTool } = makeState();
    state.config.mcpServers.demo.openUi = false;
    const result = path === "proxy"
      ? await executeCall(state, "demo_app", {}, "demo")
      : await createDirectToolExecutor(
          () => state,
          () => null,
          { serverName: "demo", originalName: "app", prefixedName: "demo_app", description: "App", uiResourceUri: "ui://app" },
        )("call-1", {}, undefined as any, () => {}, undefined as any);

    expect(callTool).toHaveBeenCalledOnce();
    expect(textOf(result)).toBe("tool output");
    expect(result.details).not.toHaveProperty("uiOpen");
    expect(state.uiResourceHandler.readUiResource).not.toHaveBeenCalled();
    expect(state.uiServer).toBeNull();
    expect(state.openBrowser).not.toHaveBeenCalled();
    expect(glimpseMocks.openGlimpseWindow).not.toHaveBeenCalled();
  });
});
