import vue from "@vitejs/plugin-vue";
import * as fs from "node:fs";
import {
  loadEnv,
  defineConfig,
  ProxyOptions,
  type PluginOption,
  normalizePath,
  type Alias,
  searchForWorkspaceRoot,
} from "vite";
import mkcert from "vite-plugin-mkcert";
import path from "node:path";
import { createRequire } from "node:module";
import { checker } from "vite-plugin-checker";
import circleDependency from "vite-plugin-circular-dependency";
import { viteBladePlugin } from "../plugins/viteBladePlugin";

const packageJson = fs.readFileSync(process.cwd() + "/package.json");
const version = JSON.parse(packageJson.toString()).version || 0;

const mode = process.env.APP_ENV as string;
process.env = {
  ...process.env,
  ...loadEnv(mode, process.cwd(), "APP_"),
};

const isDemo = mode === "development" && !process.env.APP_PLATFORM_URL;

// Whether to alias @vc-shell/framework to the checked-out source instead of the
// installed package. Decided by what the app's own dependency resolves to, not
// by directory layout: apps/ are not workspaces, they are linked to the local
// packages with yarn `portal:` (scripts/setup-app.ts), and an app sitting inside
// the repo may deliberately pin a published build — a preview package from a PR,
// say. The old `does ../../framework/package.json exist` test could not tell
// those apart and always won, so the pinned version was silently ignored.
//
// APP_FRAMEWORK_SOURCE=false forces the installed package, =true forces source.
const frameworkSourceDir = path.resolve(process.cwd(), "./../../framework");

function resolveInstalledFrameworkDir(): string | undefined {
  try {
    const require = createRequire(path.join(process.cwd(), "package.json"));
    return path.dirname(fs.realpathSync(require.resolve("@vc-shell/framework/package.json")));
  } catch {
    return undefined;
  }
}

function detectFrameworkSourceLink(): boolean {
  const override = process.env.APP_FRAMEWORK_SOURCE;
  if (override === "true") return true;
  if (override === "false") return false;

  if (!fs.existsSync(path.join(frameworkSourceDir, "package.json"))) return false;

  const resolved = resolveInstalledFrameworkDir();
  // Dependencies not installed yet — keep the old layout answer rather than
  // dropping the source aliases on someone mid-setup.
  if (!resolved) return true;

  return resolved === fs.realpathSync(frameworkSourceDir);
}

const isMonorepo = detectFrameworkSourceLink();
const hash = Math.floor(Math.random() * 90000) + 10000;

const getProxyOptions = (targetUrl: ProxyOptions["target"], options: Omit<ProxyOptions, "target"> = {}) => {
  const dontTrustSelfSignedCertificate = false;
  return {
    target: targetUrl,
    changeOrigin: true,
    secure: dontTrustSelfSignedCertificate,
    ...options,
  };
};

const workspaceRoot = isMonorepo ? path.resolve(process.cwd(), "../../") : process.cwd();

const frameworkPath = isMonorepo
  ? path.resolve(workspaceRoot, "framework")
  : path.resolve(process.cwd(), "node_modules/@vc-shell/framework");
const normalizedFrameworkPath = normalizePath(frameworkPath);
const frameworkIndexPath = normalizePath(path.resolve(frameworkPath, "index.ts"));
const frameworkCorePath = `${normalizedFrameworkPath}/core`;
const frameworkUiPath = `${normalizedFrameworkPath}/ui`;
const frameworkShellPath = `${normalizedFrameworkPath}/shell`;
const frameworkSharedPath = `${normalizedFrameworkPath}/shared`;
const frameworkAssetsPath = `${normalizedFrameworkPath}/assets`;
const frameworkLocalesPath = `${normalizedFrameworkPath}/locales`;
const frameworkModulesPath = `${normalizedFrameworkPath}/modules`;

const styleImportPattern = /\.(css|scss|sass|less|styl)(?:$|\?)/i;

const matchesAny = (value: string, patterns: RegExp[]) => patterns.some((pattern) => pattern.test(value));

const frameworkVendorChunks: Array<{ chunk: string; patterns: RegExp[] }> = [
  { chunk: "vc-shell-vendor-lucide", patterns: [/\/vendor-lucide(?:-|\.|$)/] },
  {
    chunk: "vc-shell-vendor-tiptap",
    patterns: [/\/vendor-(?:tiptap|prosemirror|parse5)(?:-|\.|$)/],
  },
  { chunk: "vc-shell-vendor-charts", patterns: [/\/vendor-(?:unovis|d3)(?:-|\.|$)/] },
  { chunk: "vc-shell-vendor-gridstack", patterns: [/\/vendor-gridstack(?:-|\.|$)/] },
  { chunk: "vc-shell-vendor-swiper", patterns: [/\/vendor-swiper(?:-|\.|$)/] },
];

const appVendorChunks: Array<{ chunk: string; patterns: RegExp[] }> = [
  { chunk: "vc-shell-vendor-lucide", patterns: [/\/node_modules\/lucide-vue-next\//] },
  {
    chunk: "vc-shell-vendor-tiptap",
    patterns: [
      /\/node_modules\/@tiptap\//,
      /\/node_modules\/prosemirror-/,
      /\/node_modules\/tiptap-markdown\//,
      /\/node_modules\/parse5\//,
    ],
  },
  {
    chunk: "vc-shell-vendor-charts",
    patterns: [/\/node_modules\/@unovis\//, /\/node_modules\/d3-/],
  },
  { chunk: "vc-shell-vendor-gridstack", patterns: [/\/node_modules\/gridstack\//] },
  { chunk: "vc-shell-vendor-swiper", patterns: [/\/node_modules\/swiper\//] },
];

const appBasePath = process.env.APP_BASE_PATH || "/";
const appBasePathWithSlash = appBasePath.endsWith("/") ? appBasePath : `${appBasePath}/`;

// NOTE: Vite proxy prefix matching is case-sensitive. The platform serves module
// assets under lowercase "/modules" (MF remoteEntry.js paths from the app manifest),
// while legacy paths use "/Modules" — both must be listed.
const proxyPaths = ["/api", "/connect/token", "/modules", "/Modules", "/images", "/pushNotificationHub"];

const commonProxyOptions = process.env.APP_PLATFORM_URL ? getProxyOptions(process.env.APP_PLATFORM_URL) : "";

const proxyConfig = Object.fromEntries(proxyPaths.map((path) => [path, commonProxyOptions]));

if (process.env.APP_PLATFORM_URL) {
  proxyConfig["^/pushNotificationHub"] = getProxyOptions(process.env.APP_PLATFORM_URL, { ws: true });

  proxyConfig["^/"] = getProxyOptions(process.env.APP_PLATFORM_URL, {
    ws: false,
    // Use custom bypass function to exclude some requests from proxying
    bypass: (req) => {
      const url = req.url;
      // Exclude app base path
      if (
        url?.startsWith(appBasePathWithSlash) ||
        url === appBasePath.slice(0, -1) ||
        proxyPaths.some((path) => url?.startsWith(path))
      ) {
        return req.url;
      }
      // Exclude vite paths
      if (
        url &&
        (url.startsWith("/@vite/") ||
          url.startsWith("/@id/") ||
          url.startsWith("/@fs/") ||
          url === "/__vite_ping" ||
          url.startsWith("/__vite") ||
          url === "/favicon.ico" ||
          url === "/" ||
          url.includes("/vite"))
      ) {
        return req.url;
      }
      // Proxy all other requests
      return null;
    },
    configure: (proxy) => {
      proxy.on("error", (err) => {
        console.error("Proxy error:", err);
      });
      proxy.on("proxyReq", (proxyReq, req) => {
        console.log(`Proxying request: ${req.method} ${req.url} -> ${process.env.APP_PLATFORM_URL}${proxyReq.path}`);
      });
    },
  });
}

let frameworkAliases: Alias[] | undefined;

if (isMonorepo) {
  // IMPORTANT: Order matters — first match wins in @rollup/plugin-alias.
  // Use regex for @vc-shell/framework to prevent Vite's object-to-array
  // normalization from stripping trailing slashes and creating duplicate entries.
  frameworkAliases = [
    // CSS import must be intercepted before the subpath regex
    {
      find: "@vc-shell/framework/dist/index.css",
      replacement: normalizePath(path.resolve(frameworkPath, "assets/styles/index.scss")),
    },
    // Bare import: resolve to source entry point (regex = exact match only)
    { find: /^@vc-shell\/framework$/, replacement: frameworkIndexPath },
    // Named sub-entries: resolve to their source entry points (before catch-all)
    {
      find: /^@vc-shell\/framework\/ai-agent$/,
      replacement: normalizePath(path.resolve(frameworkPath, "core/plugins/ai-agent/public.ts")),
    },
    {
      find: /^@vc-shell\/framework\/extensions$/,
      replacement: normalizePath(path.resolve(frameworkPath, "core/plugins/extension-points/public.ts")),
    },
    {
      find: /^@vc-shell\/framework\/ui$/,
      replacement: normalizePath(path.resolve(frameworkPath, "ui/index.ts")),
    },
    // Subpath imports: @vc-shell/framework/core/... → framework/core/...
    { find: /^@vc-shell\/framework\/(.+)/, replacement: `${normalizedFrameworkPath}/$1` },
    // Internal framework path aliases for source imports
    { find: "@framework", replacement: normalizedFrameworkPath },
    { find: "@core", replacement: frameworkCorePath },
    { find: "@ui", replacement: frameworkUiPath },
    { find: "@shell", replacement: frameworkShellPath },
    { find: "@shared", replacement: frameworkSharedPath },
    { find: "@assets", replacement: frameworkAssetsPath },
    { find: "@locales", replacement: frameworkLocalesPath },
    { find: "@modules", replacement: frameworkModulesPath },
  ];
}

export default defineConfig({
  mode,
  resolve: {
    dedupe: ["@intlify", "vue", "@vue/runtime-core", "vue-i18n"],
    alias: frameworkAliases,
  },
  envPrefix: "APP_",
  base: appBasePath,
  plugins: [
    {
      name: "vc-preloader",
      transformIndexHtml(html) {
        const preloader = `<style>
  .vc-preloader{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#DBE4EC;z-index:9998}
  .vc-preloader__bar{width:140px;height:4px;border-radius:9999px;background:#D2EAF5;overflow:hidden;position:relative}
  .vc-preloader__fill{position:absolute;top:0;left:0;height:100%;width:40%;border-radius:9999px;background:linear-gradient(90deg,#D2EAF5,#319ED4);animation:vc-bar-sweep 1.5s ease-in-out infinite}
  @keyframes vc-bar-sweep{0%{left:-40%}100%{left:100%}}
</style>
<div class="vc-preloader"><div class="vc-preloader__bar"><div class="vc-preloader__fill"></div></div></div>`;
        return html.replace('<div id="app"></div>', `<div id="app">${preloader}</div>`);
      },
    },
    {
      name: "vc-remove-empty-chunks",
      generateBundle(_, bundle) {
        for (const key of Object.keys(bundle)) {
          const chunk = bundle[key];
          if (chunk.type === "chunk" && chunk.code.trim().length === 0) {
            delete bundle[key];
          }
        }
      },
    },
    mkcert({ hosts: ["localhost", "127.0.0.1"] }),
    viteBladePlugin(),
    vue(),
    checker({
      vueTsc: true,
    }),
    ...(mode === "production"
      ? [
          circleDependency({
            exclude: [/node_modules/, /\.git/, /^\0/, /virtual:/],
            circleImportThrowErr: false,
          }) as PluginOption,
        ]
      : []),
    ...(process.env.ANALYZE
      ? [
          (await import("rollup-plugin-visualizer").then(({ visualizer }) =>
            visualizer({
              filename: "stats.html",
              template: "treemap",
              gzipSize: true,
              open: false,
            }),
          )) as PluginOption,
        ]
      : []),
  ],
  define: {
    "import.meta.env.PACKAGE_VERSION": `"${version}"`,
    "import.meta.env.APP_PLATFORM_URL": `"${process.env.APP_PLATFORM_URL ? process.env.APP_PLATFORM_URL : ""}"`,
    "import.meta.env.APP_BASE_PATH": `"${process.env.APP_BASE_PATH}"`,
    "import.meta.env.APP_I18N_LOCALE": `"${process.env.APP_I18N_LOCALE ? process.env.APP_I18N_LOCALE : ""}"`,
    "import.meta.env.APP_I18N_FALLBACK_LOCALE": `"${
      process.env.APP_I18N_FALLBACK_LOCALE ? process.env.APP_I18N_FALLBACK_LOCALE : ""
    }"`,

    // https://vue-i18n.intlify.dev/guide/advanced/optimization.html#reduce-bundle-size-with-feature-build-flags
    __VUE_I18N_FULL_INSTALL__: true,
    __VUE_I18N_LEGACY_API__: false,
    __INTLIFY_PROD_DEVTOOLS__: mode === "development",

    // Set demo mode
    __DEMO_MODE__: isDemo,
  },
  server: {
    // Admin Shell is served with COEP credentialless and frames apps at /apps/<id>/;
    // a framed document without a compatible COEP is blocked (ERR_BLOCKED_BY_RESPONSE).
    headers: {
      "Cross-Origin-Embedder-Policy": "credentialless",
    },
    fs: {
      allow: [
        // Allow access to the root of the monorepo and node_modules. Setting fs.allow
        // disables Vite's workspace root detection, so search for it explicitly: in a
        // Yarn/npm workspace the framework is hoisted to the repo-root node_modules.
        isMonorepo ? workspaceRoot : searchForWorkspaceRoot(process.cwd()),
        process.cwd(),
        // For the monorepo case, also allow access to the framework
        ...(isMonorepo ? [frameworkPath] : []),
      ],
    },
    watch: {
      ignored: ["!**/node_modules/@vc-shell/**"],
    },
    host: "0.0.0.0",
    port: 8080,
    proxy: proxyConfig,
    // Pre-transform frequently-used framework files to prevent transform waterfalls on first page load.
    // Only in monorepo mode — npm-mode consuming apps use pre-compiled dist chunks.
    ...(isMonorepo
      ? {
          warmup: {
            clientFiles: [
              frameworkIndexPath,
              `${frameworkCorePath}/composables/index.ts`,
              `${frameworkCorePath}/plugins/index.ts`,
              `${frameworkShellPath}/_internal/blade-navigation/**/*.vue`,
              `${frameworkShellPath}/_internal/blade-navigation/**/*.ts`,
              `${frameworkUiPath}/components/organisms/vc-app/vc-app.vue`,
              `${frameworkUiPath}/components/organisms/vc-blade/**/*.vue`,
            ],
          },
        }
      : {}),
  },
  optimizeDeps: {
    exclude: ["@vc-shell/framework"],
    include: [
      // Pre-bundle commonly used libraries for faster dev startup
      "vue",
      "vue-router",
      "vue-i18n",
      "@vueuse/core",
      "@vueuse/integrations",
      "lodash-es",
      "@headlessui/vue",
      "vee-validate",
    ],
    esbuildOptions: {
      target: ["esnext", "safari14"],
    },
  },
  build: {
    target: "esnext",
    minify: true,
    sourcemap: mode === "development",
    emptyOutDir: true,
    rollupOptions: {
      // external: ["@intlify", "vue-i18n"],
      // Improve tree-shaking
      // treeshake: {
      //   moduleSideEffects: false,
      //   propertyReadSideEffects: false,
      //   unknownGlobalSideEffects: false,
      // },
      // plugins: mode === "production" ? [analyzer({ summaryOnly: true })] : [],
      output: {
        // globals: {
        //   "@intlify": "@intlify",
        //   "vue-i18n": "vue-i18n",
        // },
        entryFileNames: `[name]` + hash + `.js`,
        chunkFileNames: `[name]` + hash + `.js`,
        // Optimize chunk loading order
        experimentalMinChunkSize: 1000,
        // Add preload/prefetch hints for better loading
        inlineDynamicImports: false,
        // Optimize asset URLs
        assetFileNames: (assetInfo) => {
          if (!assetInfo.name) return `assets/[name]${hash}[extname]`;

          if (/\.(png|jpe?g|gif|svg|webp|avif)$/i.test(assetInfo.name)) {
            return `assets/images/[name]${hash}[extname]`;
          }
          if (/\.(woff2?|eot|ttf|otf)$/i.test(assetInfo.name)) {
            return `assets/fonts/[name]${hash}[extname]`;
          }
          return `assets/[name]${hash}[extname]`;
        },
        manualChunks: (id: string) => {
          // Normalize path for cross-platform compatibility
          const normalizedId = id.replace(/\\/g, "/");

          if (
            styleImportPattern.test(normalizedId) ||
            normalizedId.includes("/css/") ||
            normalizedId.includes("/styles/")
          ) {
            return undefined;
          }

          // PRIORITY: Handle API clients first (before any other logic)
          if (normalizedId.includes("/api_client/") && (normalizedId.endsWith(".ts") || normalizedId.endsWith(".js"))) {
            const fullPath = normalizedId.split("/").pop();
            if (fullPath) {
              // Remove extension and get filename
              const fileName = fullPath.replace(/\.(ts|js)$/, "");

              // Create chunk name from filename (any API client becomes separate chunk)
              if (fileName && fileName !== "index") {
                const chunkName = `api-${fileName.toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
                return chunkName;
              }
            }
            return "app-api";
          }

          // Handle VC-Shell framework files (both npm and local development)
          const isVcShellFramework =
            normalizedId.includes("@vc-shell/framework") || normalizedId.includes("/framework/dist/");

          if (isVcShellFramework) {
            // Handle main framework file
            if (
              normalizedId.includes("/framework.js") ||
              (normalizedId.includes("@vc-shell/framework") && !normalizedId.includes("/vendor-"))
            ) {
              return "vc-shell-framework";
            }

            // Handle framework vendor chunks
            if (normalizedId.includes("/vendor-")) {
              const groupedFrameworkVendor = frameworkVendorChunks.find(({ patterns }) =>
                matchesAny(normalizedId, patterns),
              );
              if (groupedFrameworkVendor) {
                return groupedFrameworkVendor.chunk;
              }

              const filename = normalizedId.split("/").pop() || "";
              const vendorMatch = filename.match(/vendor-([^-]+)/);
              if (vendorMatch) {
                return `vc-shell-vendor-${vendorMatch[1]}`;
              }
              return "vc-shell-vendors";
            }

            // Any other framework files
            return "vc-shell-framework";
          }

          // Each node_modules library gets its own chunk (application vendors)
          if (normalizedId.includes("node_modules")) {
            const groupedAppVendor = appVendorChunks.find(({ patterns }) => matchesAny(normalizedId, patterns));
            if (groupedAppVendor) {
              return groupedAppVendor.chunk;
            }

            // Extract library name from path
            const parts = normalizedId.split("node_modules/")[1].split("/");
            let libName = parts[0];

            // Handle scoped packages like @tiptap/core -> tiptap-core
            if (libName.startsWith("@")) {
              const scopedParts = normalizedId.split("node_modules/")[1].split("/").slice(0, 2);
              libName = scopedParts.join("-").replace("@", "");
            }

            // Clean up library name for chunk name - prefix with 'app-' to distinguish from framework vendors
            return `app-vendor-${libName.replace(/[^a-z0-9-]/gi, "-")}`;
          }

          // Application code - minimal chunking to reduce complexity
          if (normalizedId.includes("/src/")) {
            return "app-core";
          }

          return undefined;
        },
      },
    },
  },
  esbuild: {
    drop: mode === "production" ? ["debugger"] : [],
    pure: mode === "production" ? ["console.log", "console.info", "console.debug"] : [],
  },
  css: {
    preprocessorOptions: {
      scss: {
        silenceDeprecations: ["legacy-js-api"],
      },
    },
  },
});
