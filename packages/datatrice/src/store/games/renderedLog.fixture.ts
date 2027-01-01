import { formatLogDescriptor } from '../../common/gameLog';
import type { Enriched } from '../../types';
import type { LogDescriptor, LogSegment } from '../../types/gameLog';

interface Line { text: string; segments: LogSegment[] }
type Rendered<T> =
  T extends readonly (infer U)[] ? Rendered<U>[] :
    T extends LogDescriptor ? T & Line : T;

function render(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(render);
  }
  const descriptor = value as LogDescriptor | null;
  return descriptor && { ...descriptor, ...formatLogDescriptor(descriptor) };
}

/** The `formatX(...)` helpers with each descriptor they return also rendered, so a spec can read its words. */
export function renderedFormatters<M extends object>(module: M) {
  return Object.fromEntries(Object.entries(module).map(([name, value]) => [
    name,
    name.startsWith('format') ? (...args: unknown[]) => render((value as (...a: unknown[]) => unknown)(...args)) : value,
  ])) as unknown as {
    [K in keyof M]: M[K] extends (...args: infer A) => infer R ? (...args: A) => Rendered<R> : M[K]
  };
}

/** What a log line reads as, whether it holds text (chat) or a descriptor (an event). */
export function lineText(line: Enriched.GameMessage | undefined): string | undefined {
  return line?.descriptor ? formatLogDescriptor(line.descriptor)?.text : line?.message;
}
