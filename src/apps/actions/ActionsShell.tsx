import { useEffect, type ReactNode } from "react";
import { Outlet } from "react-router";
import { ShellFrame } from "../../components/shell/ShellFrame";
import { ActionsIdentity, APP_TITLE } from "./identity";
import { BoxProvider, useBox } from "./lib/BoxProvider";
import { isFramed, ownTabBase } from "./lib/place";
import { boxProblems } from "./lib/problems";
import { RequestsProvider } from "./lib/RequestsProvider";
import { ACTIONS_NAV_ITEMS } from "./nav";

function Following({ children }: { children: ReactNode }) {
  const { refresh } = useBox();
  return <RequestsProvider onChange={refresh}>{children}</RequestsProvider>;
}

function Frame() {
  const { status } = useBox();
  const https = status?.https ?? false;
  // Some wallets only work on a secure page. In a tab of its own the app moves there by itself.
  useEffect(() => {
    const { origin, pathname, search, hash } = window.location;
    const base = ownTabBase(https);
    if (!isFramed() && base !== origin) window.location.replace(`${base}${pathname}${search}${hash}`);
  }, [https]);
  return (
    <ShellFrame brand={<ActionsIdentity />} compactBrand={<ActionsIdentity size="sm" />} items={ACTIONS_NAV_ITEMS} problems={boxProblems(status)}>
      <Outlet />
    </ShellFrame>
  );
}

/** The app's shell: the shared frame around the pages, with the box and the sent requests. */
export function ActionsShell() {
  useEffect(() => {
    document.title = `AVADO ${APP_TITLE}`;
  }, []);
  return (
    <BoxProvider>
      <Following>
        <Frame />
      </Following>
    </BoxProvider>
  );
}
