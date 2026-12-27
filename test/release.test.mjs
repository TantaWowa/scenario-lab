import assert from 'node:assert/strict'
import test from 'node:test'
import { checkedHead, duplicate, releaseVersion } from '../.github/release.mjs'
import pkg from '../package.json' with { type: 'json' }

test('only a version bump or an exact dispatch can select a release', () => {
  const previous = '0.0.0'
  assert.equal(releaseVersion(pkg, { previous }), pkg.version)
  assert.equal(releaseVersion(pkg, { previous: pkg.version }), null)
  assert.equal(releaseVersion(pkg, { previous, workflowChanged: true }), null)
  assert.equal(releaseVersion(pkg, { expected: pkg.version }), pkg.version)
  for (const expected of [undefined, '', previous, 'latest', 'v' + pkg.version]) {
    assert.throws(() => releaseVersion(pkg, { expected }), /Requested version/)
  }
})

test('publication is scoped to stable public packages from this repository', () => {
  for (const change of [
    { name: 'another-package' }, { repository: { url: 'https://example.org' } },
    { version: '1.0.0-alpha' }, { license: 'UNLICENSED' }, { private: true }, { publishConfig: {} }
  ]) {
    assert.throws(() => releaseVersion({ ...pkg, ...change }, { previous: '0.0.0' }))
  }
})

test('only the merged main pull request identifies the head whose checks must pass', () => {
  const pull = { merged_at: 'today', base: { ref: 'main' }, merge_commit_sha: 'merge', head: { sha: 'tested' } }
  const unrelated = [{ ...pull, merged_at: null }, { ...pull, base: { ref: 'other' } }, { ...pull, merge_commit_sha: 'old' }]
  assert.throws(() => checkedHead(unrelated, 'merge'), /merge commit/)
  assert.equal(checkedHead([...unrelated, pull], 'merge'), 'tested')
})

test('an exact duplicate is safe to skip and missing or mismatched integrity is fatal', async () => {
  const check = integrity => duplicate(Response.json({ ...pkg, dist: { integrity } }), pkg.version, 'sha512-one')
  assert.equal(await check('sha512-one'), true)
  await assert.rejects(check('sha512-two'), /Published bytes differ/)
  await assert.rejects(check(undefined), /Published bytes differ/)
})

test('only a registry 404 permits publication', async () => {
  const check = status => duplicate(new Response(null, { status }), pkg.version, 'sha512-one')
  assert.equal(await check(404), false)
  for (const status of [200, 403, 429, 503]) await assert.rejects(check(status))
})
