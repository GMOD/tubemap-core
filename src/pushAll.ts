export function pushAll<T>(target: T[], items: Iterable<T>) {
  for (const item of items) {
    target.push(item)
  }
}
