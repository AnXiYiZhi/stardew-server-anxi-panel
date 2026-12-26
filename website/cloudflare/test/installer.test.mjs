import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const website = new URL('../website/', import.meta.url)
const { release } = JSON.parse(await readFile(new URL('installer.json', website), 'utf8'))
const github = 'https://github.com/anxiyizhi/stardew-server-anxi-panel/releases/download/' + release + '/run.sh'
const mirror = 'https://anxipanel.cc.cd/run.sh'

for (const path of ['guide/deploy', 'deploy/quick-start', 'deploy/windows', 'blog/start/deploy', 'maintain/update']) {
  test(path + ' offers matching GitHub and AnxiPanel downloads, in order', async () => {
    const doc = await readFile(new URL('docs/' + path + '.md', website), 'utf8')
    const downloads = [...doc.matchAll(/^```bash\r?\n([\s\S]*?)\r?\n```/gm)]
      .map(match => match[1]).filter(command => command.includes('curl -fsSL -o run.sh'))
    assert.equal(downloads.length, 2)
    assert.ok(downloads[0].includes(github))
    assert.equal(downloads[1], downloads[0].replace(github, mirror))
    if (path === 'maintain/update') {
      assert.ok(downloads[0].endsWith('chmod +x run.sh'))
    } else {
      assert.ok(downloads[0].endsWith('PANEL_VERSION=' + release.slice(1) + ' bash run.sh'))
    }
  })
}
