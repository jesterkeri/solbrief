// The promise's own outcome, or an error with this message when it takes longer than `ms`: a native or network
// call that never answers must not hold up what waits behind it.
export function within<T>(ms: number, message: string, job: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([job, late]).finally(() => clearTimeout(timer))
}
