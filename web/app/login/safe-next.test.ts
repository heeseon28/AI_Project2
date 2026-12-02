import { expect, test } from "vitest";
import { safeNext } from "./safe-next";

test("사이트 안 경로는 그대로 돌려준다", () => {
  expect(safeNext("/log/new")).toBe("/log/new");
  expect(safeNext("/log/3?x=1")).toBe("/log/3?x=1");
});

test("다른 사이트로 가는 값은 홈으로 바꾼다", () => {
  for (const bad of [null, "", "log/new", "https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "/.//evil.com", "javascript:alert(1)"]) {
    expect(safeNext(bad)).toBe("/");
  }
});
