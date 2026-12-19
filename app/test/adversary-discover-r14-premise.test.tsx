/// <reference types="jest" />
// Discover adversary r14, premise for backend/test/adversary-discover-r14-damaged-rows.test.ts: the app itself drops a
// web find whose title is only whitespace as JavaScript sees it (a no-break space), so the Worker must not list it
// either, or ten of them push a readable listing out of the capped list.
import { parseDiscover } from '@/features/brief/data/discover-api'

const web = (id: string, title: string) => ({
  deadline: '2026-12-21T12:00:00.000Z',
  evidence: {
    deadlineQuote: 'Closes 21 Dec',
    foundBy: 'model',
    listingType: 'hackathon',
    source: 'web',
    title,
    url: 'https://example.org/h',
  },
  id,
  observedAt: '2026-12-17T12:00:00.000Z',
  subject: {},
  type: 'opportunity',
})

test('the app drops a web find whose title is only a no-break space, and keeps one with a real title', () => {
  const out = parseDiscover({
    jobs: [],
    now: '2026-12-18T12:00:00.000Z',
    opportunities: [web('a', ' '), web('b', 'Real')],
    sdk: [],
  })
  expect(out.opportunities?.map((e) => e.id)).toEqual(['b'])
})
