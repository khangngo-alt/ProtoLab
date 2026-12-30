import { standin } from "./standin";

// For the browser tests, which start it as a program of its own.
void standin().then((s) => s.listen(Number(process.env.PORT ?? 8798)));
