import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const supabaseUrl = env.VITE_SUPABASE_URL;

    return {
        plugins: [react()],
        appType: "spa", // Ensures Vite serves index.html for all client-side navigation routes
        server: {
            host: env.VITE_DEV_HOST === "true" ? true : "localhost",
            port: 3000,
            historyApiFallback: true, // Rewrites unknown routes back to index.html
            watch: {
                usePolling: true,
            },
            ...(supabaseUrl
                ? {
                      proxy: {
                          "/supabase": {
                              target: supabaseUrl,
                              changeOrigin: true,
                              ws: true,
                              rewrite: (path) => path.replace(/^\/supabase/, ""),
                          },
                      },
                  }
                : {}),
        },
    };
});