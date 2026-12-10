// Signed maintainer update, written into a devnet SPL Memo instruction.
// Format: solbrief:v1:<eventId>:<status>
// The backend memo watcher parses the same format (docs/MEMO_FORMAT.md). Keep both in step.

export const MEMO_PREFIX = 'solbrief:v1'

export const MAINTAINER_STATUSES = {
  investigating: 'Investigating',
  not_us: 'Not us',
  planned_migration: 'Planned migration',
} as const

export type MaintainerStatus = keyof typeof MAINTAINER_STATUSES

const EVENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export function isValidEventId(value: unknown): value is string {
  return typeof value === 'string' && EVENT_ID_PATTERN.test(value)
}

export function isMaintainerStatus(value: unknown): value is MaintainerStatus {
  return typeof value === 'string' && Object.hasOwn(MAINTAINER_STATUSES, value)
}

export function buildMaintainerMemo(eventId: string, status: MaintainerStatus): string {
  if (!isValidEventId(eventId)) {
    throw new Error('Event id must be 1 to 64 letters, digits, "-" or "_".')
  }
  if (!isMaintainerStatus(status)) {
    throw new Error('Unknown maintainer status.')
  }
  return `${MEMO_PREFIX}:${eventId}:${status}`
}

export function parseMaintainerMemo(memo: string): { eventId: string; status: MaintainerStatus } | null {
  const parts = memo.split(':')
  if (parts.length !== 4 || `${parts[0]}:${parts[1]}` !== MEMO_PREFIX) {
    return null
  }
  const [, , eventId, status] = parts
  if (!isValidEventId(eventId) || !isMaintainerStatus(status)) {
    return null
  }
  return { eventId, status }
}
