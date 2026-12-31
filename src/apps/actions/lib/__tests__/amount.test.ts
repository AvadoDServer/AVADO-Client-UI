import { costEth, exactEth, parseEth, shortEth } from "../amount";

const MAX = 1_420_000_001n;

describe("parseEth", () => {
  it.each([
    ["1", 1_000_000_000n],
    ["1.42", 1_420_000_000n],
    [" 0.5 ", 500_000_000n],
    [".5", 500_000_000n],
    ["1.", 1_000_000_000n],
    ["0.000000001", 1n],
    ["1.4200000010", MAX],
    ["1,4", 1_400_000_000n],
    ["1,250", 1_250_000_000n],
    ["0,5", 500_000_000n],
  ])("%s", (text, gwei) => expect(parseEth(text, MAX)).toEqual({ gwei }));

  it.each([
    ["", "empty"],
    ["1,5", "too-much"],
    ["1,000,000", "comma"],
    ["0,0", "zero"],
    ["1,000.5", "comma"],
    ["abc", "not-a-number"],
    ["-1", "not-a-number"],
    ["1e3", "not-a-number"],
    ["0x1", "not-a-number"],
    ["1.2.3", "not-a-number"],
    [".", "not-a-number"],
    ["0", "zero"],
    ["0.000", "zero"],
    ["0.0000000001", "too-precise"],
    ["1.420000002", "too-much"],
    ["99999999999", "not-a-number"],
  ])("refuses %j", (text, error) => expect(parseEth(text, MAX)).toEqual({ error }));
});

it("asks when 1,500 could mean 1500", () => {
  expect(parseEth("1,500", 1_600_000_000_000n)).toEqual({ error: "comma" });
  expect(parseEth("1,500", 1_499_000_000_000n)).toEqual({ gwei: 1_500_000_000n });
});

it("reads amounts exactly, rounds down for reading and up for costs", () => {
  expect(exactEth(MAX)).toBe("1.420000001");
  expect(exactEth(32_000_000_000n)).toBe("32");
  expect(shortEth(1_429_999_999n)).toBe("1.4299");
  expect(shortEth(1n)).toBe("less than 0.0001");
  expect(shortEth(0n)).toBe("0");
  expect(costEth(1_000_000_000_001n)).toBe("0.000002");
  expect(costEth(1n)).toBe("0.000001");
});
