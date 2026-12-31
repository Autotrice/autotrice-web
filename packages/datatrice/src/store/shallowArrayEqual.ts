// Result check for selectors that return a list of stored refs: an unchanged list keeps the
// previous array, so components that read it skip a render.
export const shallowArrayEqual = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((item, i) => item === b[i]);
