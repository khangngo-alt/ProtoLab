import { beforeEach, describe, expect, test } from "vitest";
import type { Advice } from "../src/circuit/coach";
import { CoachMemory } from "../src/ta/memory";

const advice = (goal: string, title: string, kind: Advice["kind"] = "mistake"): Advice => ({ id: `${goal}|${title}`, goal, kind, rule: "x", title, message: "", topic: "rows", parts: [], wires: [], moves: [] });
let m: CoachMemory;
beforeEach(() => { m = new CoachMemory(); });

describe("when the TA speaks", () => {
  test("danger straight away", () => expect(m.view([advice("led:a", "hot", "danger")], false).now?.title).toBe("hot"));
  test("mistakes only after a pause", () => {
    expect(m.view([advice("led:a", "off")], false).now).toBeUndefined();
    expect(m.view([advice("led:a", "off")], true).now?.title).toBe("off");
  });
  test("a mistake already on screen stays there while the student works on it", () => {
    m.view([advice("led:a", "off")], true);
    expect(m.view([advice("led:a", "off")], false).now?.title).toBe("off");
  });
  test("one thing at a time, the rest waits", () => {
    const v = m.view([advice("led:a", "one"), advice("led:b", "two")], true);
    expect([v.now?.title, v.later.map((x) => x.title)]).toEqual(["one", ["two"]]);
  });
});
describe("what the TA remembers", () => {
  test("confirms a fix", () => {
    m.view([advice("led:a", "off")], true);
    expect(m.view([], false).reply).toMatchObject({ tone: "good" });
  });
  test("doesn't congratulate someone for a problem it never mentioned", () => {
    m.view([advice("led:a", "off")], false);
    expect(m.view([], true).reply).toBeUndefined();
  });
  test("doesn't congratulate someone for deleting the part", () => {
    m.view([advice("led:a", "off")], true);
    expect(m.view([], true, (g) => g !== "led:a").reply).toBeUndefined();
  });
  test("notices a new attempt that isn't right yet", () => {
    m.view([advice("led:a", "one off")], true);
    expect(m.view([advice("led:a", "two off")], true).reply).toMatchObject({ tone: "retry" });
  });
  test("the reply goes away once the student moves on", () => {
    m.view([advice("led:a", "off")], true);
    m.view([], true);
    m.next();
    expect(m.view([], true).reply).toBeUndefined();
  });
});
