/** On its own, so that placing a part doesn't bring in the circuit checks. */
export const freshId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
