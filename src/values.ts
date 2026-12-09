export const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export const shown = (value: unknown) =>
  typeof value === 'number' || typeof value === 'bigint' || value === undefined
    ? String(value)
    : typeof value === 'function' || typeof value === 'symbol'
      ? `a ${typeof value}`
      : JSON.stringify(value)
