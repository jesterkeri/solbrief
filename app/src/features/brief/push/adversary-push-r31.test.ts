import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// Adversary r31 (spec 7: tests test what they claim). R28-3 is titled "nothing exported from
// notification-event-id.ts exists only for tests", but its body only looks for two names that no
// longer exist. Mutation check: copy the app source, add a test-only export to that file, and run
// the real R28-3 test against the copy. An honest R28-3 must fail on it.
test('R31-2: R28-3 fails when notification-event-id.ts gains an export only tests use', () => {
  const appRoot = new URL('../../../../', import.meta.url).pathname
  const copy = mkdtempSync(join(tmpdir(), 'r31-mut-'))
  try {
    cpSync(join(appRoot, 'src'), join(copy, 'src'), { recursive: true })
    cpSync(join(appRoot, 'package.json'), join(copy, 'package.json'))
    cpSync(join(appRoot, 'tsconfig.json'), join(copy, 'tsconfig.json'))
    symlinkSync(join(appRoot, 'node_modules'), join(copy, 'node_modules'))
    appendFileSync(
      join(copy, 'src/features/brief/push/notification-event-id.ts'),
      '\nexport const onlyForTests = () => 1\n',
    )
    const run = spawnSync(
      process.execPath,
      ['--test', '--test-name-pattern=R28-3', 'src/features/brief/push/adversary-push-r28.test.ts'],
      { cwd: copy, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
    )
    assert.match(run.stdout, /# tests 1\b/, `mutation run did not execute R28-3:\n${run.stdout}\n${run.stderr}`)
    assert.match(
      run.stdout,
      /# fail 1/,
      'R28-3 still passes with a test-only export in notification-event-id.ts: its body checks two fixed names, not its title',
    )
  } finally {
    rmSync(copy, { force: true, recursive: true })
  }
})
