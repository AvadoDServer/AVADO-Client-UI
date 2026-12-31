import { createContext, useContext, useMemo, type ReactNode } from "react";
import { createRealApi } from "./real";
import type { ActionsApi } from "./types";

/** The demo box, loaded on first use, so a production build (VITE_MOCK unset) does not contain it. */
function lazyMockApi(): ActionsApi {
  const ready = import("./mock").then((m) => m.createMockApi(new URLSearchParams(window.location.search).get("scenario") ?? "mixed"));
  return {
    status: async () => (await ready).status(),
    validators: async (x) => (await ready).validators(x),
    prepare: async (...a) => (await ready).prepare(...a),
    follow: async (q) => (await ready).follow(q),
  };
}

function createApi(): ActionsApi {
  // Written out so the production build drops the mock branch and its dynamic import.
  if (import.meta.env.VITE_MOCK === "1") return lazyMockApi();
  return createRealApi();
}

const ApiContext = createContext<ActionsApi | null>(null);

export function ApiProvider({ children, api }: { children: ReactNode; api?: ActionsApi }) {
  const value = useMemo(() => api ?? createApi(), [api]);
  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}

export function useActionsApi(): ActionsApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useActionsApi() must be used inside <ApiProvider>");
  return api;
}
