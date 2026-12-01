import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { nextTick, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { createAiAgentService } from "./ai-agent-service";

describe("createAiAgentService", () => {
  const userGetter = () => ({ id: "user-1", userName: "admin" });
  const bladeGetter = () => ({ id: "offers", name: "OfferDetails", title: "Offer #1" });
  const localeGetter = () => "en";
  const tokenGetter = async () => "token-123";

  let service: ReturnType<typeof createAiAgentService>;
  let postMessageSpy: ReturnType<typeof vi.fn>;
  let iframeWindow: Window;

  beforeEach(() => {
    vi.useFakeTimers();

    service = createAiAgentService({
      userGetter,
      bladeGetter,
      localeGetter,
      tokenGetter,
      initialConfig: { url: "https://chat.example.com", allowedOrigins: ["https://chat.example.com"] },
    });

    // Mock iframe contentWindow
    postMessageSpy = vi.fn();
    iframeWindow = { postMessage: postMessageSpy } as unknown as Window;
    const mockIframe = {
      contentWindow: iframeWindow,
    } as unknown as HTMLIFrameElement;
    service._setIframeRef(mockIframe);
  });

  afterEach(() => {
    service._stopListening();
    vi.useRealTimers();
  });

  it("sends INIT_CONTEXT on CHAT_READY", async () => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "CHAT_READY" },
        origin: "https://chat.example.com",
        source: iframeWindow,
      }),
    );

    // buildInitPayload is async — flush the promise
    await flushPromises();

    expect(postMessageSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "INIT_CONTEXT",
        payload: expect.objectContaining({
          userId: "user-1",
          locale: "en",
          blade: expect.objectContaining({ id: "offers" }),
          accessToken: "token-123",
        }),
      }),
      "https://chat.example.com",
    );
  });

  it("sends UPDATE_CONTEXT when context data changes while panel is open", async () => {
    // Initialize: trigger CHAT_READY to set isInitialized
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "CHAT_READY" },
        origin: "https://chat.example.com",
        source: iframeWindow,
      }),
    );
    await flushPromises();

    // Open the panel
    service.openPanel();
    await nextTick();

    postMessageSpy.mockClear();

    // Update context data — this mutates contextItems which the deep watcher observes
    service._setContextData([{ id: "1", price: 99 }], "details", undefined, "offers");
    await nextTick();
    await flushPromises();

    const updateCall = postMessageSpy.mock.calls.find((call) => call[0]?.type === "UPDATE_CONTEXT");
    expect(updateCall).toBeDefined();
    expect(updateCall![0].payload.items).toEqual([{ id: "1", price: 99 }]);
  });

  it("does not send UPDATE_CONTEXT when panel is closed", async () => {
    // Initialize: trigger CHAT_READY
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { type: "CHAT_READY" },
        origin: "https://chat.example.com",
        source: iframeWindow,
      }),
    );
    await flushPromises();
    // Panel stays closed (don't call openPanel)

    postMessageSpy.mockClear();

    service._setContextData([{ id: "1" }], "details", undefined, "offers");
    await nextTick();
    await flushPromises();

    const updateCall = postMessageSpy.mock.calls.find((call) => call[0]?.type === "UPDATE_CONTEXT");
    expect(updateCall).toBeUndefined();
  });
});

describe("createAiAgentService - availability", () => {
  const baseOptions = {
    userGetter: () => ({ id: "user-1", userName: "admin" }),
    bladeGetter: () => null,
    localeGetter: () => "en",
    initialConfig: { url: "https://chat.example.com", allowedOrigins: ["https://chat.example.com"] },
  };

  it("is available by default", () => {
    const service = createAiAgentService(baseOptions);
    expect(service.isAvailable.value).toBe(true);
    service._stopListening();
  });

  it("openPanel does nothing while unavailable", () => {
    const service = createAiAgentService({ ...baseOptions, availabilityGetter: () => false });

    service.openPanel();

    expect(service.isOpen.value).toBe(false);
    service._stopListening();
  });

  it("togglePanel does nothing while unavailable", () => {
    const service = createAiAgentService({ ...baseOptions, availabilityGetter: () => false });

    service.togglePanel();

    expect(service.isOpen.value).toBe(false);
    service._stopListening();
  });

  it("closes an open panel when availability turns false", async () => {
    const available = ref(true);
    const service = createAiAgentService({ ...baseOptions, availabilityGetter: () => available.value });
    service.openPanel();
    expect(service.isOpen.value).toBe(true);

    available.value = false;
    await nextTick();

    expect(service.isOpen.value).toBe(false);
    service._stopListening();
  });

  it("asks the parent to toggle in embedded mode only while available", () => {
    // jsdom has no parent frame (window.parent === window): stand in for the host window
    const parentPost = vi.fn();
    const parentGetter = vi
      .spyOn(window, "parent", "get")
      .mockReturnValue({ postMessage: parentPost } as unknown as Window);
    const available = ref(true);
    const service = createAiAgentService({
      ...baseOptions,
      initialConfig: { ...baseOptions.initialConfig, parentOrigin: "https://host.example.com" },
      isEmbedded: true,
      availabilityGetter: () => available.value,
    });

    // the service announces itself to the host on creation; only the toggles count here
    const toggles = () => parentPost.mock.calls.filter(([message]) => message?.type === "AI_TOGGLE_PANEL").length;

    service.togglePanel();
    expect(toggles()).toBe(1);

    available.value = false;
    service.togglePanel();
    expect(toggles()).toBe(1);

    parentGetter.mockRestore();
    service._stopListening();
  });
});
