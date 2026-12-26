import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FeedbackStore, day } from '../src/store.mjs'

// Monday 00:00 in China, independent of the host time zone.
const monday = Date.parse('2026-12-14T00:00:00+08:00')
const hour = day / 24
const question = '好友进不去农场，怎么办？'
const qq = (id, at = monday, text = question) => ({id, at, text})
const web = (code, title = '如何设置自动备份？') => ({
  title, category: '存档备份', kind: '使用求助', description: '想在过夜之后备份农场。', from: '官网', code,
})

// Only the test adapter uses node:sqlite. Production receives ctx.storage from the Worker.
class LocalStorage {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path, {enableForeignKeyConstraints: true})
    this.sql = {
      exec: (query, ...args) => {
        assert.doesNotMatch(query, /^\s*(?:PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT)\b/im)
        if (query.trimStart().startsWith('CREATE TABLE')) {
          this.db.exec(query)
          return {toArray: () => []}
        }
        const rows = this.db.prepare(query).all(...args)
        return {toArray: () => rows}
      },
    }
  }

  transactionSync(fn) {
    this.db.exec('BEGIN')
    try {
      const value = fn()
      assert.ok(!(value instanceof Promise))
      this.db.exec('COMMIT')
      return value
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  close() {
    this.db.close()
  }
}

function fresh(t) {
  const store = new FeedbackStore(new LocalStorage())
  t.after(() => store.close())
  return store
}

test('first tick starts a new installation without past or empty historical reports', t => {
  const store = fresh(t)
  assert.deepEqual(store.summary(), {total: 0, truncated: false, issues: [], reports: []})
  const boot = monday + 2 * hour - 1
  store.tick(boot)
  store.tick(monday + 2 * hour)
  assert.equal(Number(store.get('since')), boot)
  assert.equal(store.summary().reports.length, 0)
  store.tick(monday + day + 2 * hour)
  const {reports} = store.summary()
  assert.equal(reports.length, 1)
  assert.equal(reports[0].period, 'day')
  assert.equal(reports[0].label, '2026-12-14')
  assert.equal(reports[0].total, 0)
  assert.deepEqual(reports[0].categories, [])
})

test('event deduplication and web receipts survive closing and reopening SQLite', t => {
  const dir = mkdtempSync(join(tmpdir(), 'anxi-store-test-'))
  const path = join(dir, 'feedback.db')
  t.after(() => {
    for (const suffix of ['-shm', '-wal', '']) rmSync(path + suffix, {force: true})
    rmdirSync(dir)
  })
  const opaque = 'fake-sensitive-identifier'
  const original = new FeedbackStore(new LocalStorage(path))
  let webId, qqId
  try {
    original.tick(monday)
    // Same external identifier must not collide across input channels.
    webId = original.addWeb(web(opaque), monday)
    qqId = original.addQQ(qq(opaque), monday)
    assert.notEqual(webId, qqId)
  } finally {
    original.close()
  }
  const store = new FeedbackStore(new LocalStorage(path))
  try {
    store.tick(monday + hour)
    assert.equal(Number(store.get('since')), monday)
    assert.equal(store.addWeb(web(opaque, '重复请求修改标题'), monday + hour), webId)
    assert.equal(store.addQQ(qq(opaque, monday + hour), monday + hour), qqId)
    assert.equal(store.lookup(opaque).title, web(opaque).title.normalize('NFKC'))
    const summary = store.summary()
    assert.equal(summary.total, 2)
    assert.ok(summary.issues.every(issue => issue.count === 1 && issue.lastAt === monday))
    assert.equal(store.report('day', monday + hour).total, 2)
    for (const table of ['events', 'issues']) {
      assert.ok(!JSON.stringify(store.storage.db.prepare('SELECT * FROM ' + table).all()).includes(opaque))
    }
  } finally {
    store.close()
  }
})

test('QQ drops irrelevant or out-of-window messages and caps clock skew', t => {
  const store = fresh(t)
  for (const input of [
    qq(''), qq('chat', monday, '谢谢大家'), qq('invalid', NaN),
    qq('tooOld', monday - 7 * day - 1), qq('future', monday + 300001),
  ]) {
    assert.equal(store.addQQ(input, monday), undefined)
  }
  assert.equal(store.summary().total, 0)
  const id = store.addQQ(qq('earliest', monday - 7 * day), monday)
  assert.ok(id)
  assert.equal(store.addQQ(qq('skew', monday + 300000), monday), id)
  const [issue] = store.summary().issues
  assert.equal(issue.createdAt, monday - 7 * day)
  assert.equal(issue.lastAt, monday)
  assert.equal(issue.count, 2)
  assert.equal(store.report('day', monday).qq, 1)
})

test('QQ merges open incidents, escalates priority and starts a new issue after resolution', t => {
  t.mock.method(Date, 'now', () => monday + hour)
  const store = fresh(t)
  const first = qq('a', monday, '外网好友连不上')
  const id = store.addQQ(first, monday)
  assert.equal(store.update(id, '处理中', '不应对群消息提供公开回复'), 1)
  assert.equal(store.addQQ(qq('b', monday + 2 * hour), monday + 2 * hour), id)
  const third = qq('c', monday + 3 * hour, '外网好友连不上，特别的昵称，密码=SimulatedSecret')
  assert.equal(store.addQQ(third, monday + 3 * hour), id)
  const [issue] = store.summary().issues
  assert.equal(issue.count, 3)
  assert.equal(issue.status, '处理中')
  assert.equal(issue.priority, 'high')
  assert.equal(issue.lastAt, monday + 3 * hour)
  assert.equal(issue.reply, '')
  assert.doesNotMatch(JSON.stringify(issue), /特别的昵称|SimulatedSecret/)
  assert.equal(store.lookup('a'), undefined)
  store.update(id, '已解决', '')
  assert.equal(store.addQQ(first, monday + 4 * hour), id)
  const newId = store.addQQ(qq('d', monday + 4 * hour), monday + 4 * hour)
  assert.notEqual(newId, id)
  assert.notEqual(store.addQQ(qq('e', monday + 4 * hour, 'Steam 邀请码不显示'), monday + 4 * hour), newId)
  assert.equal(store.summary().total, 3)
  const report = store.report('day', monday + 4 * hour)
  assert.equal(report.qq, 5)
  assert.equal(report.top[0].count, 4)
  assert.equal(report.categories[0].count, 5)
})

test('web submissions remain separate and receipt lookup exposes only public fields', t => {
  const store = fresh(t)
  const now = monday + hour
  t.mock.method(Date, 'now', () => now)
  const entry = {...web('receipt-A'), description: '部署环境 https://private.example/path，密码: TestPass'}
  const id = store.addWeb(entry, monday)
  const other = store.addWeb(web('receipt-B'), monday)
  assert.notEqual(other, id)
  assert.equal(store.lookup('receipt-C'), undefined)
  assert.equal(store.lookup('receipt-A').status, '待处理')
  assert.equal(store.update(-1, '已解决', '无效编号'), 0)
  assert.equal(store.update(id, '已解决', '已处理。邀请码: X123TOKEN'), 1)
  const result = store.lookup('receipt-A')
  assert.deepEqual(Object.keys(result).sort(), ['category','createdAt','kind','lastAt','reply','status','title'])
  assert.equal(result.status, '已解决')
  assert.equal(result.lastAt, now)
  assert.match(result.reply, /^已处理/)
  assert.equal(store.lookup('receipt-B').status, '待处理')
  assert.doesNotMatch(JSON.stringify(store.summary()), /private\.example|TestPass|X123TOKEN|receipt-/)
})

test('daily and weekly snapshots close at 02:00 China time and count events within half-open periods', t => {
  const store = fresh(t)
  store.tick(monday)
  const next = monday + 7 * day
  store.addQQ(qq('begin', monday), monday)
  store.addQQ(qq('sunday', next - day), next - day)
  store.addQQ(qq('last', next - 1), next - 1)
  store.addWeb(web('lastWeb'), next - 1)
  store.addWeb(web('nextWeb'), next)
  store.tick(next + 2 * hour - 1)
  const before = store.summary().reports
  assert.equal(before.length, 6)
  assert.ok(before.every(r => r.period === 'day' && r.label < '2026-12-20'))
  const cutoff = next + 2 * hour
  store.tick(cutoff)
  const after = store.summary().reports
  assert.equal(after.length, 8)
  const sunday = after.find(r => r.period === 'day' && r.label === '2026-12-20')
  const week = after.find(r => r.period === 'week')
  assert.deepEqual([sunday.generatedAt, sunday.total, sunday.qq, sunday.web], [cutoff, 3, 2, 1])
  assert.equal(week.label, '2026-12-14 至 2026-12-20')
  assert.deepEqual([week.generatedAt, week.total, week.qq, week.web], [cutoff, 4, 3, 1])
  assert.equal(week.top[0].count, 3)
  assert.deepEqual(week.categories, [{name: '联机连接', count: 3}, {name: '存档备份', count: 1}])
  store.tick(cutoff + hour)
  assert.deepEqual(store.summary().reports, after)
  assert.deepEqual(store.report('week', cutoff + hour, true), week)
  const current = store.report('week', cutoff + hour)
  assert.deepEqual([current.total, current.qq, current.web], [1, 0, 1])
})

test('manual in-progress reports do not block scheduled final totals or double count', t => {
  const store = fresh(t)
  store.tick(monday)
  store.addWeb(web('a'), monday)
  assert.equal(store.report('day', monday).total, 1)
  store.addWeb(web('b'), monday + hour)
  assert.equal(store.report('day', monday + hour).total, 2)
  assert.equal(store.summary().reports.length, 1)
  store.addWeb(web('c'), monday + day - 1)
  store.tick(monday + day + 2 * hour)
  const {reports} = store.summary()
  assert.equal(reports.length, 1)
  assert.equal(reports[0].total, 3)
})

test('retention prunes old QQ activity, resolved web issues and expired reports while keeping open work', t => {
  const store = fresh(t)
  t.mock.method(Date, 'now', () => monday)
  const end = monday + 180 * day
  store.tick(monday)
  store.addQQ(qq('expired', monday), monday)
  const recent = qq('recent', monday + 90 * day, '存档上传失败')
  const activeId = store.addQQ(recent, recent.at)
  store.addWeb(web('open'), monday)
  for (const state of ['已解决','已关闭']) {
    store.update(store.addWeb(web(state), monday), state, '已处理')
  }
  store.report('day', monday)
  store.tick(end)
  assert.ok(store.lookup('已解决'))
  assert.ok(store.lookup('已关闭'))
  assert.equal(store.lookup('open').status, '待处理')
  assert.deepEqual(store.summary().issues.filter(x => x.source === 'qq').map(x => x.id), [activeId])
  assert.equal(store.storage.db.prepare('SELECT count(*) AS n FROM reports WHERE generatedAt < ?').get(end - 90 * day).n, 0)
  store.tick(end + 1)
  assert.equal(store.lookup('已解决'), undefined)
  assert.equal(store.lookup('已关闭'), undefined)
  assert.equal(store.summary().total, 1)
  assert.equal(store.storage.db.prepare('SELECT count(*) AS n FROM events').get().n, 1)
  assert.deepEqual(store.storage.db.prepare('PRAGMA foreign_key_check').all(), [])
})

test('summary limits the visible rows but totals and top subjects use all events', t => {
  const store = fresh(t)
  for (let i = 0; i < 505; i++) store.addWeb(web('code-' + i, '备份问题 ' + i), monday + i)
  const {issues, total, truncated} = store.summary()
  assert.equal(issues.length, 500)
  assert.equal(total, 505)
  assert.equal(truncated, true)
  assert.equal(issues[0].lastAt, monday + 504)
  const last = issues.at(-1)
  const older = store.page(last.lastAt, last.id)
  assert.equal(older.truncated, false)
  assert.deepEqual(older.issues.map(i => i.id), [5, 4, 3, 2, 1])
  assert.equal(store.page(monday, 1).issues.length, 0)
  const result = store.report('day', monday + hour)
  assert.equal(result.total, 505)
  assert.equal(result.top.length, 8)
})

test('pagination breaks identical timestamps by id', t => {
  const store = fresh(t)
  for (const code of ['a', 'b', 'c']) store.addWeb(web(code), monday)
  assert.deepEqual(store.page(monday, 3).issues.map(i => i.id), [2,1])
})

test('storage settings round-trip as strings and invalid states do not alter issue fields', t => {
  const store = fresh(t)
  store.set('counter', 42)
  assert.equal(store.get('counter'), '42')
  const id = store.addWeb(web('check'), monday)
  const before = store.lookup('check')
  assert.equal(store.update(id, '未知状态', 'invalid'), 0)
  assert.deepEqual(store.lookup('check'), before)
  assert.throws(() => store.report('month', monday), RangeError)
})

test('history coexists with live data and expires 90 days after the last moderation update', t => {
  const store = fresh(t)
  store.tick(monday)
  const item = {
    key: 'b'.repeat(64), title: '好友加入与网络连接异常', excerpt: '局域网连接失败',
    suggestion: '检查客户端版本和主机网络。', category: '联机连接', kind: '疑似缺陷',
    priority: 'high', status: '待处理', from: '', count: 325,
  }
  store.addWeb(web('input'), monday)
  store.addQQ(qq('first'), monday)
  const dayBefore = store.report('day', monday)
  const next = {...item, key: 'c'.repeat(64), title: '联机中断'}
  assert.deepEqual(store.importHistory({items: [item, item, next]}, monday), {inserted: 2, skipped: 1})
  assert.deepEqual(store.report('day', monday), dayBefore)
  const history = () => store.summary().issues.filter(x => x.source === 'history')
  assert.equal(history().length, 2)
  const id = history().find(x => x.title === item.title).id
  t.mock.method(Date, 'now', () => monday + day)
  store.update(id, '已关闭', '不要公开')
  assert.deepEqual(store.importHistory({items: [item]}, monday + 2*day), {inserted: 0, skipped: 1})
  store.tick(monday + 90*day)
  assert.equal(history().length, 2)
  store.tick(monday + 90*day + 1)
  const [remaining] = history()
  assert.equal(history().length, 1)
  assert.equal(remaining.id, id)
  assert.equal(remaining.status, '已关闭')
  assert.equal(remaining.count, 325)
  assert.equal(remaining.reply, '')
  store.tick(monday + 91*day + 1)
  assert.equal(history().length, 0)
  assert.deepEqual(store.summary().issues.map(x => x.source), ['web'])
})

test('a failed history batch rolls back all its rows', t => {
  const store = fresh(t)
  const item = {
    key: 'a'.repeat(64), title: '修改配置', excerpt: '需要了解修改配置的方法。',
    suggestion: '请先核对当前世界。', category: '其他', kind: '使用求助',
    priority: 'low', status: '待处理', from: '', count: 1,
  }
  const sql = store.storage.sql
  const exec = sql.exec
  let writes = 0
  sql.exec = (query, ...args) => {
    if (query.startsWith('INSERT INTO issues') && ++writes === 2) throw new Error('simulated insert error')
    return exec(query, ...args)
  }
  assert.throws(() => store.importHistory({items: [item, {...item, key: 'd'.repeat(64)}]}), /simulated insert error/)
  assert.equal(store.summary().total, 0)
})

test('out-of-order events count once and preserve the most recent excerpt and moderator time', t => {
  const store = fresh(t)
  const now = monday + 4 * hour
  t.mock.method(Date, 'now', () => now)
  const before = qq('early', monday, '局域网好友进不去农场')
  const after = qq('late', monday + hour, '外网好友连不上')
  const id = store.addQQ(after, now)
  assert.equal(store.update(id, '处理中', ''), 1)
  assert.equal(store.addQQ(before, now), id)
  assert.equal(store.addQQ(before, now), id)
  const [issue] = store.summary().issues
  assert.equal(issue.count, 2)
  assert.equal(issue.priority, 'high')
  assert.equal(issue.createdAt, monday)
  assert.equal(issue.lastAt, now)
  assert.match(issue.excerpt, /外网/)
  assert.doesNotMatch(issue.excerpt, /局域网/)
  store.addQQ(qq('new', monday + 2 * hour, '朋友连接超时'), now)
  const [current] = store.summary().issues
  assert.match(current.excerpt, /超时/)
  assert.equal(current.lastAt, now)
})

test('late QQ delivery corrects closed daily and weekly totals, keeping per-event priority', t => {
  const store = fresh(t)
  const start = monday - 7 * day
  store.tick(start)
  store.addQQ(qq('previous', monday - hour, '外网好友连不上'), monday - hour)
  store.addQQ(qq('current', monday + hour), monday + hour)
  store.tick(monday + 2 * hour)
  const now = monday + 3 * hour
  const lastWeek = () => store.report('week', now, true)
  const lastDay = () => store.report('day', now, true)
  const before = lastWeek()
  assert.equal(before.qq, 1)
  assert.doesNotMatch(before.insight, /高优先级/)
  const delayed = qq('delayed', monday - 1)
  store.addQQ(delayed, now)
  store.addQQ(delayed, now)
  for (const report of [lastWeek(), lastDay()]) {
    assert.equal(report.qq, 2)
    assert.equal(report.generatedAt, before.generatedAt)
    assert.equal(report.top[0].count, 2)
    assert.match(report.insight, /高优先级的反馈有 1 次/)
  }
  assert.equal(store.report('day', now).qq, 1)
  assert.equal(store.summary().reports.find(r => r.label === before.label).total, 2)
})

test('deletion removes counters and receipt and rebuilds affected reports including zero totals', t => {
  const store = fresh(t)
  const end = monday + 7 * day + 2 * hour
  store.tick(monday)
  const id = store.addQQ(qq('first'), monday)
  store.addQQ(qq('again', monday + day), monday + day)
  const receipt = store.addWeb(web('remove', '仅用于本次清理测试'), monday + 2 * day)
  store.report('week', monday + 3 * day)
  assert.equal(store.deleteIssue(-1), 0)
  assert.equal(store.deleteIssue(receipt), 1)
  assert.equal(store.lookup('remove'), undefined)
  assert.equal(store.deleteIssue(receipt), 0)
  assert.doesNotMatch(JSON.stringify(store.summary()), /仅用于本次清理测试/)
  assert.equal(store.summary().reports[0].total, 2)
  const keep = store.addWeb(web('keep'), monday + 3 * day)
  store.tick(end)
  assert.equal(store.report('week', end, true).total, 3)
  assert.equal(store.deleteIssue(id), 1)
  assert.deepEqual(store.summary().issues.map(r => r.id), [keep])
  const week = store.report('week', end, true)
  assert.equal(week.total, 1)
  assert.equal(week.qq, 0)
  assert.equal(week.web, 1)
  const daily = store.summary().reports.filter(r => r.period === 'day')
  assert.equal(daily.length, 7)
  assert.ok(daily.every(r => r.qq === 0))
  assert.equal(store.storage.db.prepare('SELECT count(*) AS n FROM events').get().n, 1)
  assert.ok(store.addQQ(qq('first', end), end) > id)
})

test('a failed aggregate refresh rolls back the issue and event in the same transaction', t => {
  const store = fresh(t)
  const id = store.addWeb(web('original'), monday)
  store.report('day', monday + hour)
  const before = store.summary()
  const sql = store.storage.sql
  const exec = sql.exec
  sql.exec = (query, ...args) => {
    if (query.startsWith('INSERT OR REPLACE INTO reports')) throw new Error('simulated report error')
    return exec(query, ...args)
  }
  assert.throws(() => store.deleteIssue(id), /simulated report error/)
  assert.throws(() => store.addQQ(qq('retry'), monday + 2 * hour), /simulated report error/)
  sql.exec = exec
  assert.deepEqual(store.summary(), before)
  assert.equal(store.lookup('original').status, '待处理')
  assert.ok(store.addQQ(qq('retry'), monday + 2 * hour))
  assert.equal(store.summary().reports[0].total, 2)
})
