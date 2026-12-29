"""Runs every program in programs.txt with ordinary Python 3 and writes what each one prints to expected.json.
Run it again after changing the programs:  python3 test/python/expect.py"""
import contextlib, io, json, pathlib

here = pathlib.Path(__file__).parent
out = {}
for part in (here / "programs.txt").read_text().split("### ")[1:]:
    name, code = part.split("\n", 1)
    said = io.StringIO()
    with contextlib.redirect_stdout(said):
        exec(compile(code, name, "exec"), {"__name__": "__main__"})
    if name in out: raise SystemExit(f"two programs are called {name}")
    out[name] = said.getvalue()
(here / "expected.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
print(len(out), "programs")
