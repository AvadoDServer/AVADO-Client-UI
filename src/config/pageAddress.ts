/**
 * Where the page finds the box's services, for both ways it is opened:
 *
 * - http://teku.my.ava.do: straight to each service, as always
 *   (http://teku.my.ava.do:9999, ws://wamp.my.ava.do:8080/ws).
 * - https://teku.my.ava.do: a browser refuses http:// and ws:// addresses on
 *   an https page, so the package's own web server forwards them on the
 *   page's address: /api to the package backend, /ws to the DAPPMANAGER's
 *   router. Only the page itself may use them (the server checks Origin).
 */
export const isSecurePage = (): boolean => typeof window !== "undefined" && window.location.protocol === "https:";

/** The package backend: `apiUrl` of client-config.json, or the page's own /api on https. */
export const backendUrl = (apiUrl: string): string =>
  isSecurePage() && /^http:/i.test(apiUrl) ? `${window.location.origin}/api` : apiUrl;

/** The DAPPMANAGER's WAMP router. */
export const wampUrl = (): string => (isSecurePage() ? `wss://${window.location.host}/ws` : "ws://wamp.my.ava.do:8080/ws");

/**
 * The AVADO Admin. Its secure address is admin.my.ava.do: the box's
 * certificate is for *.my.ava.do and does not cover my.ava.do itself.
 */
export const adminUrl = (): string => (isSecurePage() ? "https://admin.my.ava.do" : "http://my.ava.do");
