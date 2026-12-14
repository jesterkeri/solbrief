import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// Adversary r43 (spec 7: tests test what they claim). R41-2 is titled "a failing createMMKV does not stop the
// app from loading, and a tap is held back or opened", but its body only imports the hook module and never
// delivers a tap. Mutation check: copy the app source, make the tap handler do nothing at all (no navigation,
// no alert), and run the real R41-2 against the copy. An honest R41-2 must fail on it.
test('R43-1: R41-2 fails when the tap handler never holds back or opens a tap', () => {
  const appRoot = new URL('../../../../', import.meta.url).pathname
  const copy = mkdtempSync(join(tmpdir(), 'r43-mut-'))
  try {
    cpSync(join(appRoot, 'src'), join(copy, 'src'), { recursive: true })
    cpSync(join(appRoot, 'package.json'), join(copy, 'package.json'))
    cpSync(join(appRoot, 'tsconfig.json'), join(copy, 'tsconfig.json'))
    symlinkSync(join(appRoot, 'node_modules'), join(copy, 'node_modules'))
    const hook = join(copy, 'src/features/brief/push/use-notification-deep-link.ts')
    const marker = 'const handle = (response: Notifications.NotificationResponse) => {'
    const text = readFileSync(hook, 'utf8')
    assert.ok(text.includes(marker), 'the mutation point moved: update this test')
    writeFileSync(hook, text.replace(marker, `${marker}\n      if (Date.now() > 0) return`))
    const run = spawnSync(
      process.execPath,
      ['--test', '--test-name-pattern=R41-2', 'src/features/brief/push/adversary-push-r41.test.ts'],
      { cwd: copy, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
    )
    assert.match(run.stdout, /# tests 1\b/, `mutation run did not execute R41-2:\n${run.stdout}\n${run.stderr}`)
    assert.match(
      run.stdout,
      /# fail 1/,
      'R41-2 still passes when no tap is ever held back or opened: its body only imports the module, not its title',
    )
  } finally {
    rmSync(copy, { force: true, recursive: true })
  }
})
