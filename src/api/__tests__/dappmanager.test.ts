import { wampUrl } from "../../config/pageAddress";
import { createDappManager, manifestEnvs, unwrapEnvelope, WAMP_REALM, type WampCaller } from "../dappmanager";

type Call = { procedure: string; args?: unknown[]; kwargs?: Record<string, unknown> };

function fakeCaller(reply: (c: Call) => unknown): WampCaller & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async call(procedure, args, kwargs) {
      const c = { procedure, args, kwargs };
      calls.push(c);
      return reply(c);
    },
  };
}

const PACKAGES = [
  { name: "nimbus.avado.dnp.dappnode.eth", running: true, state: "running" },
  { name: "ethchain-geth.public.dappnode.eth", running: true, state: "running" },
  { name: "mevboost.avado.dnp.dappnode.eth", running: false, state: "exited" },
  // A package with two containers: one running, one exited.
  { name: "multi.avado.dnp.dappnode.eth", running: false, state: "exited" },
  { name: "multi.avado.dnp.dappnode.eth", running: true, state: "running" },
];

describe("createDappManager", () => {
  it("uses the DAPPMANAGER router and realm (spec §2.6)", () => {
    expect(wampUrl()).toBe("ws://wamp.my.ava.do:8080/ws");
    expect(WAMP_REALM).toBe("dappnode_admin");
  });

  it("listPackages calls listPackages.dappmanager.dnp.dappnode.eth, JSON.parses the envelope and returns every installed name once, stopped ones included", async () => {
    const wamp = fakeCaller(() => JSON.stringify({ success: true, message: "Listing 5 packages", result: PACKAGES }));
    const names = await createDappManager({ wamp }).listPackages();
    expect(wamp.calls[0].procedure).toBe("listPackages.dappmanager.dnp.dappnode.eth");
    expect(names).toEqual([
      "nimbus.avado.dnp.dappnode.eth",
      "ethchain-geth.public.dappnode.eth",
      "mevboost.avado.dnp.dappnode.eth",
      "multi.avado.dnp.dappnode.eth",
    ]);
  });

  it("listPackageStates reports running per name; a package runs if any of its containers runs", async () => {
    const wamp = fakeCaller(() => JSON.stringify({ success: true, result: PACKAGES }));
    expect(await createDappManager({ wamp }).listPackageStates()).toEqual([
      { name: "nimbus.avado.dnp.dappnode.eth", running: true },
      { name: "ethchain-geth.public.dappnode.eth", running: true },
      { name: "mevboost.avado.dnp.dappnode.eth", running: false },
      { name: "multi.avado.dnp.dappnode.eth", running: true },
    ]);
  });

  it("logs calls logPackage with {id, options:{tail}} and returns the text", async () => {
    const wamp = fakeCaller(() => JSON.stringify({ success: true, message: "Got logs", result: "line 1\nline 2\n" }));
    const text = await createDappManager({ wamp }).logs("nimbus.avado.dnp.dappnode.eth", 20);
    expect(wamp.calls[0]).toEqual({
      procedure: "logPackage.dappmanager.dnp.dappnode.eth",
      args: [],
      kwargs: { id: "nimbus.avado.dnp.dappnode.eth", options: { tail: 20 } },
    });
    expect(text).toBe("line 1\nline 2\n");
  });

  it("success: false is a 'rejected' ApiError with DAPPMANAGER's message", async () => {
    const wamp = fakeCaller(() => JSON.stringify({ success: false, message: "No docker-compose found" }));
    await expect(createDappManager({ wamp }).logs("x", 20)).rejects.toMatchObject({
      kind: "rejected",
      service: "dappmanager",
      path: "logPackage.dappmanager.dnp.dappnode.eth",
      detail: "No docker-compose found",
    });
  });

  it("an unparseable envelope is 'invalid'", async () => {
    const wamp = fakeCaller(() => "<not json>");
    await expect(createDappManager({ wamp }).listPackages()).rejects.toMatchObject({ kind: "invalid" });
  });

  it("listPackages rejects a result that is not a list", async () => {
    const wamp = fakeCaller(() => JSON.stringify({ success: true, result: {} }));
    await expect(createDappManager({ wamp }).listPackages()).rejects.toMatchObject({ kind: "invalid" });
  });

  it("packageEnvs gives one package's settings: the manifest defaults with the box's values on top", async () => {
    const result = [
      { name: "nimbus.avado.dnp.dappnode.eth", envs: { SECRET_OF_ANOTHER_PACKAGE: "x" } },
      {
        name: "mevboost.avado.dnp.dappnode.eth",
        envs: { RELAYS: "https://0xaa@relay.one", NOT_A_STRING: 5 },
        manifest: { image: { environment: ["NETWORK=mainnet", "RELAYS=https://0xbb@default", "EXTRA_OPTS=", "FLAG"] } },
      },
    ];
    const wamp = fakeCaller(() => JSON.stringify({ success: true, result }));
    const dm = createDappManager({ wamp });
    expect(await dm.packageEnvs("mevboost.avado.dnp.dappnode.eth")).toEqual({
      NETWORK: "mainnet",
      RELAYS: "https://0xaa@relay.one",
      EXTRA_OPTS: "",
      FLAG: "",
    });
    expect(wamp.calls[0].procedure).toBe("listPackages.dappmanager.dnp.dappnode.eth");
    expect(await dm.packageEnvs("not-installed.avado.dnp.dappnode.eth")).toBeNull();
  });

  it("packageEnvs rejects a result that is not a list", async () => {
    const wamp = fakeCaller(() => JSON.stringify({ success: true, result: {} }));
    await expect(createDappManager({ wamp }).packageEnvs("x")).rejects.toMatchObject({ kind: "invalid" });
  });
});

describe("manifestEnvs", () => {
  it("reads KEY=value lines and keeps '=' inside values", () => {
    expect(manifestEnvs({ image: { environment: ["A=1", "B=x=y", 7, ""] } })).toEqual({ A: "1", B: "x=y" });
    expect(manifestEnvs(null)).toEqual({});
    expect(manifestEnvs({ image: {} })).toEqual({});
  });
});

describe("unwrapEnvelope", () => {
  it("accepts an already-parsed envelope too", () => {
    expect(unwrapEnvelope({ success: true, result: 1 }, "p")).toBe(1);
  });
});
