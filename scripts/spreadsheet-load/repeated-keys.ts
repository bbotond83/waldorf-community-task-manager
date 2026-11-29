/**
 * The standard JSON reader silently keeps only the last of two equal property names, which would drop a mapping value
 * without a word. This scan of the raw text finds them. It reports positions only, and it expects text the standard
 * reader has already accepted.
 */
export interface RepeatedKey {
  /** The outermost property the repeat is in, or is; its text must not be printed unless it is a fixed name. */
  readonly topKey: string;
  /** That property's place among the outermost keys, from 1 in written order. */
  readonly topOrdinal: number;
  /** When that property holds a list: the entry's position, from 1. */
  readonly entry?: number;
}

export interface KeyScan {
  /** The outermost property names in written order, each once. */
  readonly topKeys: readonly string[];
  readonly repeated: readonly RepeatedKey[];
}

type Frame =
  { kind: "object"; keys: Set<string>; awaitsKey: boolean } | { kind: "array"; index: number };

/** The index just after the closing quote of the string that starts at `start`. */
function stringEnd(text: string, start: number): number {
  let index = start + 1;
  while (index < text.length && text[index] !== '"') index += text[index] === "\\" ? 2 : 1;
  return index + 1;
}

export function scanKeys(text: string): KeyScan {
  const stack: Frame[] = [];
  const topKeys: string[] = [];
  const repeated: RepeatedKey[] = [];
  let topKey = "";

  const key = (frame: Extract<Frame, { kind: "object" }>, name: string) => {
    const again = frame.keys.has(name);
    frame.keys.add(name);
    if (stack.length === 1) {
      topKey = name;
      if (!again) topKeys.push(name);
    }
    if (!again) return;
    const list = stack.length > 2 ? stack[1] : undefined;
    repeated.push({
      topKey,
      topOrdinal: topKeys.indexOf(topKey) + 1,
      ...(list?.kind === "array" ? { entry: list.index + 1 } : {}),
    });
  };

  let index = 0;
  while (index < text.length) {
    const character = text[index];
    const frame = stack.at(-1);
    if (character === '"') {
      const end = stringEnd(text, index);
      if (frame?.kind === "object" && frame.awaitsKey) {
        key(frame, JSON.parse(text.slice(index, end)) as string);
      }
      index = end;
      continue;
    }
    if (character === "{") stack.push({ kind: "object", keys: new Set(), awaitsKey: true });
    else if (character === "[") stack.push({ kind: "array", index: 0 });
    else if (character === "}" || character === "]") stack.pop();
    else if (character === ":" && frame?.kind === "object") frame.awaitsKey = false;
    else if (character === "," && frame?.kind === "object") frame.awaitsKey = true;
    else if (character === "," && frame?.kind === "array") frame.index += 1;
    index += 1;
  }
  return { topKeys, repeated };
}
