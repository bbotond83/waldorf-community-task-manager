/**
 * Test-only preload of the moved-clock command (`node --import`): moves the JavaScript date of a test process by the
 * same amount as the database's clock. Only "what is the time now" moves; a date built from a value, the timers and
 * the monotonic clocks are untouched. Without the variable it changes nothing.
 */
export const OFFSET_VARIABLE = "MOVED_CLOCK_OFFSET_SECONDS";

export function shiftedDate(RealDate: DateConstructor, offsetMs: number): DateConstructor {
  const now = () => RealDate.now() + offsetMs;
  // A proxy, not a subclass: every date keeps the real prototype, so `instanceof` and deep equality still work.
  return new Proxy(RealDate, {
    construct: (target, args: unknown[], newTarget) =>
      Reflect.construct(target, args.length === 0 ? [now()] : args, newTarget) as object,
    apply: () => new RealDate(now()).toString(),
    get: (target, property, receiver) =>
      property === "now" ? now : (Reflect.get(target, property, receiver) as unknown),
  });
}

const offset = process.env[OFFSET_VARIABLE];
if (offset !== undefined) {
  if (!/^-?\d+$/.test(offset)) throw new Error(`${OFFSET_VARIABLE} must be a whole number.`);
  globalThis.Date = shiftedDate(Date, Number(offset) * 1000);
}
