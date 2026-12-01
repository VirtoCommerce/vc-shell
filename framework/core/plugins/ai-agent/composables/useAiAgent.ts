import { computed, inject, provide, ref, watch } from "vue";
import { createAiAgentService, type IAiAgentServiceInternal } from "@core/plugins/ai-agent/services/ai-agent-service";
import { AiAgentServiceKey, LanguageServiceKey, ToolbarServiceKey } from "@framework/injection-keys";
import type {
  IAiAgentService,
  IAiAgentConfig,
  IAiAgentMessage,
  IAiAgentBladeContext,
} from "@core/plugins/ai-agent/types";
import { createLogger } from "@core/utilities";
import { hotkey } from "@core/composables/useKeyboardShortcuts";
import { useUser } from "@core/composables/useUser";
import { useBlade } from "@core/composables/useBlade";
import { useBladeStack } from "@core/blade-navigation";
import {
  AI_AGENT_TOOLBAR_BUTTON_ID,
  AI_AGENT_TOOLBAR_BUTTON_ICON,
  AI_AGENT_TOOLBAR_BUTTON_TITLE,
} from "@core/plugins/ai-agent/constants";
import type { IToolbarService } from "@core/services/toolbar-service";

const logger = createLogger("use-ai-agent");

/**
 * Options for providing the AI agent service
 */
export interface ProvideAiAgentServiceOptions {
  /** Initial configuration for the AI agent */
  config?: Partial<IAiAgentConfig>;
  /**
   * Whether to add the AI button to all blade toolbars automatically.
   * Default: true
   */
  addGlobalToolbarButton?: boolean;
  isEmbedded?: boolean;
}

/**
 * Provides the AI agent service at the current component level.
 * Should be called once at the app level (in VcApp or plugin install).
 *
 * @param options - Configuration options
 */
export function provideAiAgentService(options?: ProvideAiAgentServiceOptions): IAiAgentServiceInternal {
  const languageService = inject(LanguageServiceKey);
  const { user, getAccessToken, isAuthenticated } = useUser();
  // The assistant needs the session's access token. A sign-in with a second factor or an external provider gets
  // none, and then it isn't shown at all. Checked again on every sign-in; a stale answer is dropped.
  const hasAccessToken = ref(false);
  let tokenCheck = 0;
  watch(
    isAuthenticated,
    async (signedIn) => {
      const current = ++tokenCheck;
      const token = signedIn ? await getAccessToken() : null;
      if (current === tokenCheck) hasAccessToken.value = !!token;
    },
    { immediate: true },
  );
  const isAvailable = computed(() => isAuthenticated.value && hasAccessToken.value);
  const { openBlade } = useBlade();
  const { blades, activeBlade } = useBladeStack();
  const isEmbedded = options?.isEmbedded;

  // Create the service
  const service = createAiAgentService({
    userGetter: () => {
      if (!user.value) return undefined;
      return {
        id: user.value.id,
        userName: user.value.userName,
        isAdministrator: user.value.isAdministrator,
        permissions: user.value.permissions,
      };
    },
    bladeGetter: (): IAiAgentBladeContext | null => {
      const currentBlade = activeBlade.value ?? blades.value[blades.value.length - 1];
      if (!currentBlade) return null;

      return {
        id: currentBlade.id,
        name: currentBlade.name,
        title: currentBlade.title,
        param: currentBlade.param,
        options: currentBlade.options,
      };
    },
    localeGetter: () => languageService?.currentLocale.value ?? "en",
    tokenGetter: getAccessToken,
    navigateToBlade: (bladeName: string, param?: string, bladeOptions?: Record<string, unknown>) => {
      openBlade({ name: bladeName, param, options: bladeOptions })
        .then(() => {
          logger.debug(`Navigated to blade: ${bladeName}`);
        })
        .catch((error) => {
          logger.warn(`Blade not found or cannot be opened: ${bladeName}`, error);
        });
    },
    initialConfig: options?.config,
    isEmbedded,
    availabilityGetter: () => isAvailable.value,
  });

  provide(AiAgentServiceKey, service);
  logger.debug("AiAgentService provided");

  // Register global toolbar button with wildcard "*" if enabled
  const addGlobalToolbarButton = options?.addGlobalToolbarButton ?? true;
  if (addGlobalToolbarButton) {
    // Get toolbar service from injection (already created by VcShell plugin)
    const toolbarService = inject<IToolbarService | null>(ToolbarServiceKey, null);
    if (toolbarService) {
      toolbarService.registerToolbarItem(
        {
          id: AI_AGENT_TOOLBAR_BUTTON_ID,
          icon: AI_AGENT_TOOLBAR_BUTTON_ICON,
          title: AI_AGENT_TOOLBAR_BUTTON_TITLE,
          shortcut: hotkey.mod.i,
          // live, not a snapshot: the toolbar keeps this object and reads it on every render and keypress
          isVisible: isAvailable,
          clickHandler: () => {
            service.togglePanel();
          },
        },
        "*", // Wildcard for all blades
      );
      logger.debug("Global AI toolbar button registered with wildcard '*'");
    } else {
      logger.warn("Toolbar service not available, AI button not registered");
    }
  }

  return service;
}

/**
 * Return type for useAiAgent composable
 */
export interface UseAiAgentReturn {
  /** Current panel state ("closed" | "open" | "expanded") */
  panelState: IAiAgentService["panelState"];
  /** Panel configuration */
  config: IAiAgentService["config"];
  /** Current context (reactive) */
  context: IAiAgentService["context"];
  /** Whether panel is open (not closed) */
  isOpen: IAiAgentService["isOpen"];
  /** Whether panel is in expanded state */
  isExpanded: IAiAgentService["isExpanded"];
  /** Total count of items in current context */
  totalItemsCount: IAiAgentService["totalItemsCount"];
  /** Open the AI panel */
  openPanel: () => void;
  /** Close the AI panel */
  closePanel: () => void;
  /** Toggle panel open/close */
  togglePanel: () => void;
  /** Expand the panel to larger width */
  expandPanel: () => void;
  /** Collapse panel to normal width */
  collapsePanel: () => void;
  /** Update configuration */
  setConfig: (config: Partial<IAiAgentConfig>) => void;
  /** Send message to AI agent iframe */
  sendMessage: IAiAgentService["sendMessage"];
  /** Register message handler, returns unsubscribe function */
  onMessage: (handler: (event: IAiAgentMessage) => void) => () => void;
}

/**
 * Composable for interacting with the AI agent panel.
 *
 * @example
 * ```typescript
 * const { togglePanel, isOpen, onMessage } = useAiAgent();
 *
 * // Toggle AI panel
 * const handleAiClick = () => togglePanel();
 *
 * // Listen for messages from AI agent
 * onMessage((message) => {
 *   if (message.type === 'NAVIGATE_TO_APP') {
 *     // Handle navigation request
 *   }
 * });
 * ```
 */
export function useAiAgent(): UseAiAgentReturn | undefined {
  const service = inject(AiAgentServiceKey);
  if (!service) {
    logger.error("AiAgentService not found. Did you forget to call provideAiAgentService()?");
    return;
  }

  return {
    // State
    panelState: service.panelState,
    config: service.config,
    context: service.context,
    isOpen: service.isOpen,
    isExpanded: service.isExpanded,
    totalItemsCount: service.totalItemsCount,

    // Panel control
    openPanel: service.openPanel,
    closePanel: service.closePanel,
    togglePanel: service.togglePanel,
    expandPanel: service.expandPanel,
    collapsePanel: service.collapsePanel,

    // Configuration
    setConfig: service.setConfig,

    // Communication
    sendMessage: service.sendMessage,
    onMessage: service.onMessage,
  };
}

/**
 * @deprecated The AI toolbar button is registered automatically by provideAiAgentService().
 * If you need a custom button, use useAiAgent().togglePanel directly.
 */
export function createAiAgentToolbarButton(options?: { title?: string; icon?: string }) {
  return {
    id: "ai-agent-toggle",
    icon: options?.icon ?? "lucide-sparkles",
    title: options?.title ?? "AI Assistant",
    clickHandler: () => {
      console.warn("[ai-agent] createAiAgentToolbarButton is deprecated. Use useAiAgent().togglePanel instead.");
    },
  };
}
