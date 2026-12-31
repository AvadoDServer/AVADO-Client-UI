import { act, renderHook } from "@testing-library/react";
import { forget, hold, signingState, useSigningState } from "../signing";

const A = `0x${"aa".repeat(48)}`;
const B = `0x${"bb".repeat(48)}`;
const KEY = "avado.actions.signing";
const change = (f: (e: { beat: number; id: string }) => void) => {
  const all = JSON.parse(localStorage.getItem(KEY)!) as Record<string, { beat: number; id: string }>;
  f(all[A]);
  localStorage.setItem(KEY, JSON.stringify(all));
};

beforeEach(() => localStorage.clear());

it("one at a time per validator; another validator is free", () => {
  const h = hold(A)!;
  expect(signingState(A)).toBe("busy");
  expect(hold(A)).toBeNull();
  const other = hold(B)!;
  other.end();
  expect(h.ask()).toBe(true);
  expect(hold(A)).toBeNull();
  h.end();
  expect(signingState(A)).toBe("free");
});

it("a page that was closed: nothing to look at before the wallet was asked, look in the wallet after", () => {
  const h = hold(A)!;
  window.dispatchEvent(new Event("pagehide"));
  expect(signingState(A)).toBe("free");
  h.end();
  const asked = hold(A)!;
  asked.ask();
  window.dispatchEvent(new Event("pagehide"));
  expect(signingState(A)).toBe("left");
  expect(hold(A)).toBeNull();
  forget(A);
  expect(signingState(A)).toBe("free");
  asked.end();
});

it("a crashed tab counts as closed after a while", () => {
  const h = hold(A)!;
  h.ask();
  change((e) => (e.beat = Date.now() - 91_000));
  expect(signingState(A)).toBe("left");
  h.end();
});

it("a tab that lost the validator does not ask the wallet, and frees nothing of the other", () => {
  const h = hold(A)!;
  change((e) => (e.id = "another tab"));
  expect(h.ask()).toBe(false);
  h.end();
  expect(signingState(A)).toBe("busy");
});

it("a full storage: this tab still keeps its own order", () => {
  const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  const h = hold(A)!;
  expect(hold(A)).toBeNull();
  expect(h.ask()).toBe(true);
  h.end();
  expect(signingState(A)).toBe("free");
  spy.mockRestore();
  hold(A)!.end();
  expect(signingState(A)).toBe("free");
});

it("the window knows at once when it is free again", () => {
  const { result } = renderHook(() => useSigningState(A));
  let h: ReturnType<typeof hold> = null;
  act(() => void (h = hold(A)));
  expect(result.current).toBe("busy");
  act(() => h!.end());
  expect(result.current).toBe("free");
});
