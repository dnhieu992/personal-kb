import { describe, expect, it } from "vitest";
import { headline } from "./headline";

describe("headline", () => {
  it("is the first line with something on it", () => {
    expect(headline({ text: "\n  BTC yếu dưới 50k \nchờ 48k", images: [] })).toBe("BTC yếu dưới 50k");
  });
  it("drops the marks a heading or a list starts with", () => {
    expect(headline({ text: "## NEAR: chờ mua\n", images: [] })).toBe("NEAR: chờ mua");
    expect(headline({ text: "- POL giữ TP", images: [] })).toBe("POL giữ TP");
  });
  it("keeps a minus that is part of the text", () => {
    expect(headline({ text: "-5% hôm nay", images: [] })).toBe("-5% hôm nay");
  });
  it("says there are only images when nothing was written", () => {
    expect(headline({ text: "", images: ["a"] })).toBe("Images only");
  });
});
