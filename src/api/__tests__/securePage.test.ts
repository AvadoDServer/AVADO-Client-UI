/**
 * @vitest-environment jsdom
 * @vitest-environment-options { "url": "https://teku.my.ava.do/" }
 *
 * The page opened at https://teku.my.ava.do. A browser refuses http:// and
 * ws:// addresses on an https page, so everything goes through the package's
 * own web server on the same address: /api and /ws.
 */
import { ADMIN_URL, adminPackageUrl } from "../../components/shell/links";
import { normalizeClientConfig } from "../../config/clientConfig";
import { createRealApi } from "../real";
import type { WebSocketLike } from "../wamp";

const config = normalizeClientConfig({ client: "teku", network: "mainnet", apiUrl: "http://teku.my.ava.do:9999" });

describe("on the secure address", () => {
  it("is tested on an https page", () => expect(window.location.origin).toBe("https://teku.my.ava.do"));

  it("calls the monitor, the beacon node and the keymanager on the page's own address", async () => {
    const urls: string[] = [];
    const fetchSpy = vi.fn(async (url: RequestInfo | URL) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ data: [], network: "mainnet" }), { status: 200 });
    });
    const api = createRealApi(config, { fetch: fetchSpy as typeof fetch });
    await api.backend.getSettings();
    await api.keymanager.listKeystores();
    await api.beacon.syncing();
    expect(urls).toEqual([
      "https://teku.my.ava.do/api/settings",
      "https://teku.my.ava.do/api/keymanager/eth/v1/keystores",
      "https://teku.my.ava.do/api/rest/eth/v1/node/syncing",
    ]);
  });

  it("reaches the DAPPMANAGER through wss:// on the page's own address", () => {
    const opened: string[] = [];
    class FakeSocket {
      readyState = 0;
      onopen = null;
      onmessage = null;
      onclose = null;
      onerror = null;
      constructor(url: string) {
        opened.push(url);
      }
      send() {}
      close() {}
    }
    const api = createRealApi(config, { WebSocket: FakeSocket as unknown as new (url: string) => WebSocketLike });
    void api.dappmanager.listPackages().catch(() => undefined);
    expect(opened).toEqual(["wss://teku.my.ava.do/ws"]);
    api.dispose();
  });

  it("links to the Admin's secure address", () => {
    expect(ADMIN_URL).toBe("https://admin.my.ava.do");
    expect(adminPackageUrl("teku.avado.dnp.dappnode.eth")).toBe("https://admin.my.ava.do/#/packages/teku.avado.dnp.dappnode.eth");
  });
});
