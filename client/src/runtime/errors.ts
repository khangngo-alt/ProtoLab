export class CodeError extends Error {
  constructor(message: string, readonly line: number) { super(message); }
}
