import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/+$/, "");
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const useDevProxy = import.meta.env.DEV && import.meta.env.VITE_USE_SUPABASE_PROXY === "true";

const proxiedFetch = useDevProxy
    ? (input, init) => {
          const rawUrl =
              typeof input === "string"
                  ? input
                  : input instanceof URL
                    ? input.href
                    : input.url;

          if (supabaseUrl && rawUrl.startsWith(supabaseUrl)) {
              const targetUrl = `${window.location.origin}/supabase${rawUrl.slice(supabaseUrl.length)}`;
              return input instanceof Request
                  ? fetch(new Request(targetUrl, input), init)
                  : fetch(targetUrl, init);
          }

          return fetch(input, init);
      }
    : undefined;

export const supabase = createClient(
    supabaseUrl,
    supabaseAnonKey,
    proxiedFetch ? { global: { fetch: proxiedFetch } } : undefined
);