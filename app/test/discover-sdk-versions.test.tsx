/// <reference types="jest" />
// Recent SDK versions (owner's choice, 19 Dec): the row and the event page name the exact version seen and npm's
// publish date of it ("Solana Kit 12.1.0", "Released 3 Dec"). Without npm's date, the time we noticed it is labelled
// "Noticed", never "Released".
import { describeEvent } from '@/features/brief/data/describe-event'
import { parseBrief } from '@/features/brief/data/brief-types'

const NOW = new Date('2026-12-18T12:00:00.000Z')
const sdk = (evidence: Record<string, unknown>) =>
  parseBrief({
    items: [
      {
        event: {
          evidence: { major: 12, source: 'npm', version: '12.1.0', ...evidence },
          id: 'kit',
          observedAt: '2026-12-18T09:00:00.000Z',
          subject: { pkg: '@solana/kit' },
          type: 'sdk_major',
        },
        reasons: [],
      },
    ],
    now: NOW.toISOString(),
  }).items[0]!.event

test('with npm’s date: the exact version, released on that date, on the row and the page', () => {
  const v = describeEvent(sdk({ publishedAt: '2026-12-03T08:15:00.000Z' }), NOW)
  expect(v.title).toBe('Solana Kit 12.1.0')
  expect(v.chips[0]).toBe('Released 3 Dec')
  expect(v.details).toContainEqual({ label: 'Released', value: '08:15 UTC, 3 Dec' })
  expect(v.details).toContainEqual({ label: 'New version', value: '12.1.0' })
})

test('a date in another year says the year', () => {
  expect(describeEvent(sdk({ publishedAt: '2025-12-30T08:15:00.000Z' }), NOW).chips[0]).toBe('Released 30 Dec 2025')
})

test('without npm’s date, or with one that is not a date: no release date is claimed', () => {
  for (const publishedAt of [undefined, 'soon']) {
    const v = describeEvent(sdk(publishedAt ? { publishedAt } : {}), NOW)
    expect(v.title).toBe('Solana Kit 12.0 is out')
    expect(v.chips.some((c) => c.startsWith('Released'))).toBe(false)
    expect(v.details.some((d) => d.label === 'Released')).toBe(false)
    expect(v.details).toContainEqual({ label: 'Noticed', value: '09:00 UTC, 18 Dec' })
  }
})
