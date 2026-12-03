import { privateAliases } from "./lib/private-alias.mjs"

// A dev server on any port but 3000 builds into its own `.next-<port>` folder
// (set by `scripts/cogs-dev-server.mjs`). Two servers sharing `.next` overwrote
// each other's manifests and stalled Electron. Builds never set this.
const devDistDir = process.env.BRAIN2_DEV_DIST_DIR

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(devDistDir ? { distDir: devDistDir } : {}),
  // Produce a fully static build in `out/` so it can be served from the
  // Electron desktop shell (no Node server required at runtime).
  // Leave distDir at `.next`. With output: "export", Next 15 uses a custom
  // distDir as the export folder and still compiles into `.next`. Production
  // builds stage a copy instead (`scripts/static-export-build.mjs`) so the
  // Turbopack dev server can keep this directory.
  output: "export",
  // Emit `path/index.html` files which are simpler to resolve from the
  // custom `app://` protocol used by the Electron main process.
  trailingSlash: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
    // Next adds `<distDir>/types/**/*.ts` to the tsconfig it checks. A second
    // dev server gets a gitignored tsconfig in its own folder, so the tracked
    // `tsconfig.json` stays put.
    ...(devDistDir ? { tsconfigPath: `${devDistDir}/tsconfig.json` } : {}),
  },
  experimental: {
    // Dev runs Turbopack: private data (`data/private/`, gitignored) or its empty stand-in.
    turbo: { resolveAlias: privateAliases(process.cwd(), true) },
    // Barrel imports (lucide-react alone is 127 importing files) are rewritten to
    // per-module imports, so dev compiles and the bundle only pull icons in use.
    optimizePackageImports: ["lucide-react", "date-fns", "recharts", "@radix-ui/react-select", "@radix-ui/react-dropdown-menu", "@radix-ui/react-tooltip"],
  },
  images: {
    unoptimized: true,
  },
  webpack: (config, { dev }) => {
    config.resolve.alias = { ...config.resolve.alias, ...privateAliases(process.cwd()) }
    if (dev) {
      // One regexp is a legal WatchOptions.ignored value. Hub writes, Cursor
      // junk, and build output must not Fast Refresh the UI (that reordered CSS
      // and snapped the skin back to unskinned Tailwind).
      // Leave config.cache alone. Next already uses a filesystem cache with
      // maxMemoryGenerations: 0 (the heap bound that used to OOM port 3000).
      // Replacing it with `{ type: "filesystem" }` drops the versioned
      // cacheDirectory, so the client and server compilers stall and the
      // browser times out loading app/layout.js (ChunkLoadError).
      config.watchOptions = {
        ...config.watchOptions,
        ignored:
          /node_modules|[\\/]\.git[\\/]|[\\/]data[\\/]|[\\/]\.next[^\\/]*[\\/]|[\\/]out[\\/]|[\\/]dist[\\/]|[\\/]\.cursor[\\/]/,
      }
    }
    return config
  },
}

export default nextConfig
