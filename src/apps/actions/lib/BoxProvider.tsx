import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { usePoll } from "../../../hooks/usePoll";
import { useActionsApi } from "../api/ApiProvider";
import type { Status, ValidatorList } from "../api/types";
import { loadExtra, saveExtra } from "./extra";

export interface Box {
  status: Status | undefined;
  statusError: unknown;
  list: ValidatorList | undefined;
  listError: unknown;
  loading: boolean;
  refresh: () => void;
  extra: string[];
  addExtra: (id: string) => void;
  removeExtra: (id: string) => void;
}

const Context = createContext<Box | null>(null);

/** The state of the box and its validators, read again every minute. */
export function BoxProvider({ children }: { children: ReactNode }) {
  const api = useActionsApi();
  const [extra, setExtra] = useState<string[]>(loadExtra);
  const status = usePoll(() => api.status(), 30_000, { retryMs: 5_000 });
  const validators = usePoll(() => api.validators(extra), 60_000, { retryMs: 10_000 });
  const { refresh: refreshStatus } = status;
  const { refresh: refreshList } = validators;

  const refresh = useCallback(() => {
    void refreshStatus();
    void refreshList();
  }, [refreshStatus, refreshList]);

  const change = useCallback(
    (next: string[]) => {
      setExtra(next);
      saveExtra(next);
      // After the render, so that the read uses the new list.
      setTimeout(() => void refreshList(), 0);
    },
    [refreshList],
  );

  const value = useMemo<Box>(
    () => ({
      status: status.data,
      statusError: status.error,
      list: validators.data,
      listError: validators.error,
      loading: validators.loading,
      refresh,
      extra,
      addExtra: (id) => change([...extra.filter((x) => x !== id), id]),
      removeExtra: (id) => change(extra.filter((x) => x !== id)),
    }),
    [status.data, status.error, validators.data, validators.error, validators.loading, refresh, extra, change],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useBox(): Box {
  const c = useContext(Context);
  if (!c) throw new Error("useBox() must be used inside <BoxProvider>");
  return c;
}
