/**
 * Where the page is open. Wallets are only reliable in a tab of their own on a secure address:
 * Brave gives no wallet to a page inside another page or on http, and MetaMask loses its connection
 * there. So inside the AVADO Admin the buttons open the page in its own tab.
 */
import type { Action } from "../api/types";

export const isFramed = (win: Window = window): boolean => {
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
};

/** The address to sign on: https when the box has its certificate, else where we are. */
export function ownTabBase(https: boolean, loc: Pick<Location, "protocol" | "hostname" | "origin"> = window.location): string {
  return https && loc.protocol === "http:" && loc.hostname.endsWith(".my.ava.do") ? `https://${loc.hostname}` : loc.origin;
}

export const actionPath = (action: Action, pubkey: string): string => `/?do=${action}&validator=${pubkey}`;
