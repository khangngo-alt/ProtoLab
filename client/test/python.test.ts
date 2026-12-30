import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { compilePython } from "../src/runtime/python/compile";
import { mathItems } from "../src/runtime/python/math";
import { digits, Module, Native, str, type V } from "../src/runtime/python/objects";
import { Machine } from "../src/runtime/python/vm";

/** Runs a program with nothing but Python itself. */
export function run(code: string, ms = 60_000) {
  let out = "";
  const print = new Native("print", (args, names, vm) => { out += args.map((a) => str(a, vm)).join(names.sep === undefined ? " " : String(names.sep)) + (names.end === undefined ? "\n" : String(names.end)); return null; });
  const vm = new Machine(compilePython(code, { exports: () => [] }), (name) => (name === "math" ? new Module("math", mathItems()) : null), 0, { print: print as V });
  vm.run(ms * 1000);
  return out;
}
const failure = (code: string) => { try { run(code); } catch (e) { const { message, line } = e as { message: string; line: number }; return `${line}: ${message}`; } return "no error"; };

describe("matches ordinary Python 3", () => {
  beforeAll(() => { digits.single = false; });
  afterAll(() => { digits.single = true; });
  const expected = JSON.parse(readFileSync(new URL("./python/expected.json", import.meta.url), "utf8")) as Record<string, string>;
  for (const part of readFileSync(new URL("./python/programs.txt", import.meta.url), "utf8").split("### ").slice(1)) {
    const name = part.slice(0, part.indexOf("\n"));
    test(name, () => expect(run(part.slice(name.length + 1))).toBe(expected[name]));
  }
});

describe("where a Pico's Python differs", () => {
  test("decimals keep about 7 digits", () => expect(run("print(1 / 3, 0.1 + 0.2, 100000.0, 1e7, 3.3 * 20000 / 65535, 2.5, 1234567.0)")).toBe("0.3333333 0.3 100000.0 1e+07 1.007095 2.5 1234567.0\n"));
  test("formatting still rounds as asked", () => expect(run('t = 22.456\nprint(f"{t:.1f} {t:.2f}", "%.1f" % t, round(t, 1))')).toBe("22.5 22.46 22.5 22.5\n"));
});

describe("mistakes are explained, with their line", () => {
  test.each([
    ["x = 1\nif x == 1\n    print(x)", "2: This if line needs a colon at the end"], ["if x = 5:\n    pass", "1: = stores a value. To check whether two things are equal, use =="],
    ["while True:\nprint(1)", '2: The lines that belong to the "while" on line 1 have to be indented by four spaces'], ["x = 1\n  y = 2", "2: This line is indented, but nothing above it opens a block. Move it to the left."],
    ["if 1:\n    a = 1\n  b = 2", "3: This line's indentation doesn't match any line above it. Lines that belong together start at the same place."], ["print('hi)", "1: This text is missing its closing '"], ["x = (1 + 2\ny = 3", "1: This ( is never closed"],
    ['print "hi"', '1: print needs brackets around what it shows: print("hello")'], ["x = 1\nx++", "2: Something is missing at the end of this line"], ["if a && b:\n    pass", "1: Python writes this as the word: and"], ["x = 5 // comment here", '1: Python didn\'t expect here here. Look for a missing comma, bracket or quote just before it.'],
    ["if 1:\n    pass\nelse if 2:\n    pass", "3: Python writes this as one word: elif"], ["void setup() {\n}", "1: This looks like Arduino code, but this board runs Python. Ask the Lab TA's terminal for a Python version."],
    ["def f():\n    yield 1", "2: ProtoLab doesn't have yield. Return a list instead."], ["with open('x') as f:\n    pass", "1: OSError: ProtoLab's board has no files on it, so there is nothing to open"], ["with 5:\n    pass", "1: AttributeError: with only works on something that opens and closes, and this is an int"], ["f(1) = 2", "1: A function call can't be on the left of =. To compare, use =="],
    ["break", "1: break only works inside a loop"], ["class = 3", '1: Expected a class\'s name here, but found ='], ["import = 4", "1: Expected a library's name here, but found ="], ["x = [1, 2", "1: This [ is never closed"], ["print(“hi”)", '1: These are curly quotes, probably pasted from a document. Python needs straight ones: " or \''],
  ])("%j", (code, said) => expect(failure(code)).toBe(said));
  test.each([
    ["led = 1\nprint(Led)", '2: NameError: There is nothing called "Led" yet. Did you mean "led"?'], ["x = true", "1: NameError: Python writes this as True, with a capital letter"], ["sleep(1)", '1: NameError: There is nothing called "sleep" yet. Put "import time" at the top and write time.sleep(...).'],
    ["l = [1, 2]\n\nprint(l[2])", "3: IndexError: Position 2 is outside this list. It has 2 items, numbered 0 to 1."], ['print("n: " + 5)', "1: TypeError: Text and a number can't be joined with +. Turn the number into text first: str(...), or use print(a, b)."],
    ["def f():\n    return 1 / 0\nf()", "2: ZeroDivisionError: This divides by zero"], ["n = 0\ndef f():\n    n += 1\nf()", '3: NameError: "n" has no value yet inside this function. If you mean the one outside, put "global n" at the start of the function.'],
    ["def f(a, b): pass\nf(1)", '2: TypeError: f() also needs a value for "b"'], ["for i in 5: pass", "1: TypeError: A loop needs several things to go through, and this is an int. To count, use range(5)."], ['raise ValueError("too far")', "1: ValueError: too far"], ["x = None\nx.y", '2: AttributeError: This is None, which has no "y".'],
    ["int('3.5')", "1: ValueError: int() can't read '3.5' as a whole number. It has a decimal point, so use float(...) first."], ["'a'.uper()", '1: AttributeError: A str has no "uper". Did you mean "upper"?'], ["def f(): f()\nf()", "1: RuntimeError: Too many functions calling each other. A real board would run out of memory here."], ["x = 5\nx()", "2: TypeError: The brackets try to run this as a function, but it is an int. Look for a variable with the same name as a function."],
  ])("%j", (code, said) => expect(failure(code)).toBe(said));
});

describe("never freezes", () => {
  test("an endless loop stops when its time is up", () => { const at = performance.now(); run("while True: pass", 1000); expect(performance.now() - at).toBeLessThan(3000); });
  test("a function sorted() waits for", () => expect(failure("def f(x):\n    while True: pass\nsorted([1, 2], key=f)")).toBe("2: This function never finishes"));
  test("a list that grows forever", () => expect(failure("l = [1]\nwhile True: l.append(1)")).toContain("MemoryError"));
  test("a list that contains itself", () => expect(run("a = []\na.append(a)\nprint(a)").length).toBeLessThan(500));
});
