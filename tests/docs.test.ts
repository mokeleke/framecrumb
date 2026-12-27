import assert from 'node:assert/strict'
import { globSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { REPOSITORY, VERSION } from '../src/types'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')
const metadata = (path: string) => JSON.parse(read(path))

test('app, plugin, release instructions and CLI agree on their identity', () => {
  const pkg = metadata('package.json')
  const manifest = metadata('plugin.json')
  const lock = metadata('package-lock.json')
  assert.equal(pkg.version, VERSION)
  assert.equal(lock.version, VERSION)
  assert.equal(lock.packages[''].version, VERSION)
  assert.equal(manifest.version, VERSION)
  assert.equal(manifest.repository, REPOSITORY)
  assert.equal(manifest.name, pkg.name)
  assert.equal(manifest.license, pkg.license)
  assert.equal(REPOSITORY, 'https://github.com/' + pkg.repository.slice('github:'.length))
  assert.ok(
    read('docs/install-cli.md').includes('npx playwright@' + pkg.devDependencies.playwright + ' install'),
  )
  assert.ok(
    read('docs/install-cli.md').includes(
      REPOSITORY + '/releases/download/v' + VERSION + '/framecrumb-cli.tgz',
    ),
  )
  for (const filename of ['README.md', 'README.zh-CN.md']) {
    assert.ok(read(filename).includes(manifest.homepage + '?lang='))
    assert.ok(read(filename).includes(REPOSITORY + '/releases/latest/download/Framecrumb.html'))
  }
})

// These are the inline links used in our hand-written docs. Fenced examples
// describe paths in a reader's project, so they are intentionally skipped.
test('local documentation paths, example images and linked section headings resolve', () => {
  const documents = globSync(
    ['*.md', 'docs/*.md', 'examples/*/README.md', 'skills/*/SKILL.md', '.github/*.md'],
    { cwd: root },
  )
  assert.ok(documents.length >= 10)
  let checked = 0
  for (const doc of documents) {
    const prose = read(doc).replace(/^```[^\n]*\n[\s\S]*?^```[\t ]*\r?$/gm, '')
    for (const [, link] of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
      const prefix = REPOSITORY + '/blob/main/'
      const repositoryLink = link.startsWith(prefix)
      if (!repositoryLink && /^[a-z]+:/i.test(link)) continue
      const [target, heading] = decodeURIComponent(repositoryLink ? link.slice(prefix.length) : link).split(
        '#',
      )
      const path = target ? resolve(root, repositoryLink ? '.' : dirname(doc), target) : join(root, doc)
      const message = doc + ' -> ' + link
      assert.ok(!relative(root, path).startsWith('..' + sep), message)
      const info = statSync(path, { throwIfNoEntry: false })
      assert.ok(info, message)
      if (heading && path.endsWith('.md')) {
        const ids = Array.from(read(path).matchAll(/^#{1,6}\s+(.+)$/gm), (m) =>
          m[1]
            .trim()
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, '')
            .replace(/\s/g, '-'),
        )
        assert.ok(ids.includes(heading), message)
      }
      checked++
    }
  }
  assert.ok(checked > 40)
})
