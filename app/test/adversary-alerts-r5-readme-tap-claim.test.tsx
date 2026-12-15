/// <reference types="jest" />
// Adversary (alerts r5): app/README.md says a tapped notification opens its event page "when that event is in a loaded
// brief or the current `/brief` response". Since GET /events?id= and fetchEvent (use-brief-event.ts) the page also
// opens an event no brief shows any more, so the sentence is a limit the code no longer has.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(__dirname, '..', '..')
const appReadme = readFileSync(join(root, 'app', 'README.md'), 'utf8')

test('app/README does not limit a tapped alert to events in a loaded brief', () => {
  expect(appReadme).not.toMatch(/when that event is in a loaded brief or the current `\/brief` response/)
})
