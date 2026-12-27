import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'

const repository = 'TantaWowa/scenario-lab'
const name = '@tantawowa/scenario-lab'

export function releaseVersion(pkg, trigger) {
  assert.equal(pkg.name, name)
  assert.equal(pkg.repository.url, 'git+https://github.com/' + repository + '.git')
  assert.equal(pkg.license, 'MIT')
  assert.ok(!pkg.private && !pkg.publishConfig, 'Expected a public package with no registry overrides')
  assert.match(pkg.version, /^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/, 'Expected a stable release version')
  if ('expected' in trigger) assert.equal(pkg.version, trigger.expected, 'Requested version must match package.json')
  else if (trigger.workflowChanged || trigger.previous === pkg.version) return null
  return pkg.version
}

export function checkedHead(pulls, sha) {
  const merged = pulls.find(pr => pr.merged_at && pr.base.ref === 'main' && pr.merge_commit_sha === sha)
  assert.ok(merged, 'Expected the merge commit of a pull request into main')
  return merged.head.sha
}

export async function duplicate(response, version, integrity) {
  if (response.status === 404) return false
  assert.ok(response.ok, 'Registry lookup failed with HTTP ' + response.status)
  const published = await response.json()
  assert.equal(published.name, name)
  assert.equal(published.version, version)
  assert.equal(published.dist.integrity, integrity, 'Published bytes differ. Review and bump the version.')
  return true
}

if (import.meta.main) {
  const { GITHUB_EVENT_NAME, GITHUB_SHA, EXPECTED_VERSION, RUNNER_TEMP, GITHUB_OUTPUT } = process.env
  const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' })
  const trigger = GITHUB_EVENT_NAME === 'workflow_dispatch'
    ? { expected: EXPECTED_VERSION }
    : {
        previous: JSON.parse(run('git', 'show', 'HEAD^:package.json')).version,
        workflowChanged: !!run('git', 'diff', '--name-only', 'HEAD^', 'HEAD', '--', '.github/workflows/publish.yml')
      }
  const version = releaseVersion(JSON.parse(readFileSync('package.json')), trigger)
  if (!version) {
    console.log('No automatic release. A workflow change needs an explicit dispatch.')
    process.exit(0)
  }

  const api = path => JSON.parse(run('gh', 'api', 'repos/' + repository + '/' + path))
  const head = checkedHead(api('commits/' + GITHUB_SHA + '/pulls'), GITHUB_SHA)
  const [test] = api('actions/workflows/test.yml/runs?event=pull_request&head_sha=' + head + '&per_page=1').workflow_runs
  assert.equal(test?.head_sha, head, 'Missing test run for the merged pull request')
  assert.equal(test.conclusion, 'success', 'Expected a green pull request test run on ' + head)

  const [pack] = JSON.parse(run('npm', 'pack', '--ignore-scripts', '--json', '--pack-destination', RUNNER_TEMP))
  assert.equal(pack.name, name)
  assert.equal(pack.version, version)
  console.log(pack.id, pack.integrity, pack.files.map(file => file.path))
  const response = await fetch('https://registry.npmjs.org/@tantawowa%2fscenario-lab/' + version)
  if (await duplicate(response, version, pack.integrity)) {
    console.log('Already published with matching integrity. Skipping ' + pack.id)
  } else {
    renameSync(join(RUNNER_TEMP, pack.filename), join(RUNNER_TEMP, 'release.tgz'))
    appendFileSync(GITHUB_OUTPUT, 'integrity=' + pack.integrity + '\n')
  }
}
