import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'

const run = promisify(execFile)
const cli = resolve('bin/framecrumb.mjs')
const video = resolve('examples/moment/reset.webm')
const image = resolve('examples/compare/before.png')

test('a moment can be reproduced via explicit timestamps and checked without overwriting files', async ({}, info) => {
  test.setTimeout(120000)
  const command = (...args: string[]) =>
    run(process.execPath, [cli, ...args], { cwd: info.outputPath('.'), windowsHide: true, timeout: 40000 })
  const outputs = ['--strip', 'issue.png', '-o', 'issue.md']
  const { stdout } = await command(
    video,
    '--moment',
    '1.25',
    '--write-config',
    'edits.json',
    '--title',
    'Intermittent switch',
    ...outputs,
  )
  expect(stdout).toContain('3 steps')
  const json = JSON.parse(await readFile(info.outputPath('edits.json'), 'utf8'))
  const times = json.steps.map((s: { at: number }) => s.at)
  expect(times[0]).toBeLessThan(1.25)
  expect(times[1]).toEqual(1.25)
  expect(times[2]).toBeGreaterThan(1.25)
  const body = await readFile(info.outputPath('issue.md'), 'utf8')
  expect(body).toContain('00:01.250')
  expect(body).not.toContain('reset.webm')
  const file = info.outputPath('issue.png')
  const original = await readFile(file)
  expect(original.readUInt32BE(16)).toEqual(1664)
  expect(original.readUInt32BE(20)).toBeGreaterThan(650)
  await command(video, '--config', 'edits.json', '--check', ...outputs)
  await expect(
    command(video, '--config', 'edits.json', '--moment', '1', '--strip', 'bad.png'),
  ).rejects.toThrow(/explicit timestamps/)
  await expect(command(video, '--moment', '95', '--strip', 'bad.png')).rejects.toThrow(/within the recording/)
  await expect(command(video, '--moment', '1.25', '--strip', 'issue.png')).rejects.toThrow(/exist/)
  expect((await readFile(file)).equals(original)).toBeTruthy()
  await writeFile(file, 'drift')
  await expect(command(video, '--moment', '1.25', '--check', '--strip', 'issue.png')).rejects.toThrow(
    /outdated output/i,
  )
  expect(await readFile(file, 'utf8')).toEqual('drift')
  await expect(command(...Array(7).fill(image), '--strip', 'bad.png')).rejects.toThrow(/1 to 6 frames/)
  await expect(readFile(info.outputPath('bad.png'))).rejects.toMatchObject({ code: 'ENOENT' })
})
