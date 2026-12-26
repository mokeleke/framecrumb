import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/test-action.mjs', import.meta.url))
const gitBash = join(process.env.ProgramFiles ?? 'C:/Program Files', 'Git', 'bin', 'bash.exe')
const needsBash = process.platform === 'win32' && !process.env.FRAMECRUMB_BASH && !existsSync(gitBash)

test(
  'composite action wires each input through env and its workflow examples parse',
  {
    skip: needsBash && 'Set FRAMECRUMB_BASH to the Git Bash executable.',
  },
  () => {
    const log = execFileSync(process.execPath, [script, '--lint-only'], {
      encoding: 'utf8',
      windowsHide: true,
    })
    assert.match(log, /Checked metadata, Bash syntax and all three workflow examples/)
  },
)
