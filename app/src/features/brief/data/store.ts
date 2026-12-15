// A tiny store (no nanostores: it is ESM-only, which the jest routing tests cannot load).
export function store<T>(initial: T) {
  let value = initial
  const subs = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      for (const s of subs) s()
    },
    subscribe(fn: () => void) {
      subs.add(fn)
      return () => void subs.delete(fn)
    },
  }
}
