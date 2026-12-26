import { createHash } from 'node:crypto'
import { analyze, redact } from './analysis.mjs'

export const digest = text => createHash('sha256').update(text).digest('hex')
export const day = 86400000
const cn = 8 * 3600000
const dateCN = ms => new Date(ms + cn).toISOString().slice(0, 10)
export const kinds = ['使用求助', '疑似缺陷', '功能建议']
export const categories = ['安装部署', '账号验证', '联机连接', '存档备份', '模组管理', '面板更新', '其他']
export const states = ['待处理', '处理中', '已解决', '已关闭']
export const sourcePattern = /^(?:index|changelog|(?:deploy|guide|maintain|handbook|faq|blog\/(?:start|manage|fix))\/[a-z0-9-]{1,50})\.md$/

const historyFields = ['key','title','category','kind','priority','excerpt','suggestion','count','status','from']
const historyLimits = {title: 80, excerpt: 1200, suggestion: 1200}
// A second line of defense for manually reviewed summaries. Reject the whole batch
// rather than silently truncating text or admitting labels that link back to chat.
function privateHistoryText(value) {
  const s = value.normalize('NFKC')
  return /[\p{Cf}\p{Cc}<>@]|#\s*\d|(?:^|[^a-z0-9])u\d{2,}(?![a-z0-9])|绑定\s*[-–—]|[0-9]{6,}/iu.test(s)
    || redact(s) !== s
}

export function historyError(body) {
  if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.items) ||
      body.items.length < 1 || body.items.length > 15) return '每次请导入 1–15 条已脱敏的历史摘要。'
  for (const [i, item] of body.items.entries()) {
    const prefix = `第 ${i+1} 条摘要`
    if (!item || typeof item !== 'object' || Object.keys(item).length !== historyFields.length ||
        !historyFields.every(field => Object.hasOwn(item, field))) return prefix + '字段不完整或有额外字段。'
    if (typeof item.key !== 'string' || !/^[a-f0-9]{64}$/.test(item.key) ||
        !categories.includes(item.category) || !kinds.includes(item.kind) || !states.includes(item.status) ||
        !['low','medium','high'].includes(item.priority) ||
        !Number.isSafeInteger(item.count) || item.count < 1 || item.count > 325 ||
        typeof item.from !== 'string' || (item.from && (!sourcePattern.test(item.from) || privateHistoryText(item.from))))
      return prefix + '的属性不正确。'
    for (const [field, max] of Object.entries(historyLimits)) {
      const value = item[field]
      if (typeof value !== 'string' || !value || value.length > max || value.trim() !== value ||
          privateHistoryText(value)) return prefix + '的 ' + field + ' 无效，请检查长度及脱敏结果。'
    }
  }
}

function interval(period, now, completed) {
  if (period !== 'day' && period !== 'week') throw new RangeError('Invalid reporting period')
  // Fixed China Standard Time. At 02:00 local, close yesterday / the previous Monday–Sunday.
  const cursor = now + cn - (completed ? 2 * 3600000 : 0)
  let start = Math.floor(cursor / day) * day - cn
  const size = (period === 'day' ? 1 : 7) * day
  if (period === 'week') start -= (new Date(start + cn).getUTCDay() + 6) % 7 * day
  if (completed) start -= size
  return [start, completed ? start + size : now + 1]
}

export class FeedbackStore {
  constructor(storage) {
    this.storage = storage
    storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS issues (
        id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, receipt TEXT UNIQUE,
        title TEXT NOT NULL, category TEXT NOT NULL, kind TEXT NOT NULL, priority TEXT NOT NULL,
        excerpt TEXT NOT NULL, suggestion TEXT NOT NULL, topic TEXT, origin TEXT NOT NULL DEFAULT '',
        count INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT '待处理', reply TEXT NOT NULL DEFAULT '',
        createdAt INTEGER NOT NULL, lastAt INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS by_topic ON issues(source,topic,status);
      CREATE INDEX IF NOT EXISTS by_recent ON issues(lastAt DESC,id DESC);
      CREATE TABLE IF NOT EXISTS events (
        hash TEXT PRIMARY KEY, issueId INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
        at INTEGER NOT NULL, priority TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS by_time ON events(at);
      CREATE INDEX IF NOT EXISTS by_issue_time ON events(issueId,at);
      CREATE TABLE IF NOT EXISTS reports (
        period TEXT, start INTEGER, generatedAt INTEGER, data TEXT NOT NULL, PRIMARY KEY(period,start)
      );
    `)
  }

  // Always drain SQL cursors before mutating a table or leaving a transaction.
  #rows(query, ...args) { return this.storage.sql.exec(query, ...args).toArray() }
  get(key) { return this.#rows('SELECT value FROM settings WHERE key=?', key)[0]?.value }
  set(key, value) { this.#rows('INSERT OR REPLACE INTO settings VALUES (?,?)', key, String(value)) }
  close() { this.storage.close?.() }

  addWeb({title,category,kind,description,from,code}, at = Date.now()) {
    const hash = digest('web:' + code)
    const found = analyze(title + ' ' + description)
    const fields = {
      title: redact(title), excerpt: redact(description), kind, category,
      suggestion: found?.suggestion ?? '根据用户描述核对版本和操作步骤，确认后再回复。',
      priority: found?.priority ?? (kind === '功能建议' ? 'low' : 'medium')
    }
    return this.insert('web',hash,at,fields,from)
  }

  addQQ({id,text,at}, now = Date.now()) {
    if (!id || !Number.isSafeInteger(at) || at < now - 7*day || at > now + 300000) return
    const decoded = analyze(text)
    if (decoded) return this.insert('qq',digest('qq:' + id),Math.min(at,now),decoded,'')
  }

  importHistory(body, now = Date.now()) {
    const error = historyError(body)
    if (error) return { error }
    // The indexed topic is private and stable across retries and moderator edits.
    // Historical counts do not represent new activity and have no events or receipts.
    return this.storage.transactionSync(() => {
      let inserted = 0
      for (const item of body.items) {
        inserted += this.#rows(`INSERT INTO issues
          (source,title,category,kind,priority,excerpt,suggestion,topic,origin,count,status,createdAt,lastAt)
          SELECT 'history',?,?,?,?,?,?,?,?,?,?,?,?
          WHERE NOT EXISTS (SELECT 1 FROM issues WHERE source='history' AND topic=?)
          RETURNING id`, item.title, item.category, item.kind, item.priority, item.excerpt,
          item.suggestion, item.key, item.from, item.count, item.status, now, now, item.key).length
      }
      return { inserted, skipped: body.items.length - inserted }
    })
  }

  insert(source, hash, at, issue, origin) {
    return this.storage.transactionSync(() => {
      const old = this.#rows('SELECT issueId FROM events WHERE hash=?', hash)[0]
      if (old) return old.issueId

      const open = source === 'qq' && this.#rows(`SELECT id FROM issues
        WHERE source='qq' AND topic=? AND status IN ('待处理','处理中')
        ORDER BY lastAt DESC, id DESC LIMIT 1`, issue.topic)[0]
      let id
      if (open) {
        id = open.id
        // A delayed message contributes to totals but must not replace a newer excerpt.
        // lastAt also tracks moderator edits, so compare with the last event separately.
        this.#rows(`UPDATE issues SET count=count+1, createdAt=min(createdAt,?), lastAt=max(lastAt,?),
          priority=CASE WHEN priority='high' THEN priority ELSE ? END,
          excerpt=CASE WHEN EXISTS (SELECT 1 FROM events WHERE issueId=? AND at>?) THEN excerpt ELSE ? END
          WHERE id=?`, at, at, issue.priority, id, at, issue.excerpt, id)
      } else {
        id = this.#rows(`INSERT INTO issues
          (source,receipt,title,category,kind,priority,excerpt,suggestion,topic,origin,createdAt,lastAt)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, source, source === 'web' ? hash : null,
          issue.title, issue.category, issue.kind, issue.priority, issue.excerpt, issue.suggestion,
          issue.topic ?? null, origin, at, at)[0].id
      }
      this.#rows('INSERT INTO events(hash,issueId,at,priority) VALUES(?,?,?,?)', hash, id, at, issue.priority)
      const [dayStart] = interval('day', at, false)
      const [weekStart] = interval('week', at, false)
      this.#refresh(this.#rows(`SELECT period,start,generatedAt FROM reports WHERE generatedAt>=?
        AND ((period='day' AND start=?) OR (period='week' AND start=?))`, at, dayStart, weekStart))
      return id
    })
  }

  lookup(code) {
    return this.#rows(`SELECT title,status,reply,createdAt,lastAt,kind,category FROM issues
      WHERE source='web' AND receipt=?`, digest('web:' + code))[0]
  }

  update(id, status, reply) {
    if (!states.includes(status)) return 0
    // rowsWritten includes index writes in Durable Objects. Count returned issue IDs instead.
    return this.#rows(`UPDATE issues SET status=?, reply=CASE WHEN source='web' THEN ? ELSE '' END,
      lastAt=max(lastAt,?) WHERE id=? RETURNING id`, status, redact(reply), Date.now(), id).length
  }

  deleteIssue(id) {
    return this.storage.transactionSync(() => {
      const affected = this.#rows(`SELECT period,start,generatedAt FROM reports r
        WHERE EXISTS (SELECT 1 FROM events WHERE issueId=? AND at>=r.start AND at<=r.generatedAt
          AND at<r.start+CASE WHEN r.period='day' THEN ? ELSE ? END)`, id, day, 7 * day)
      const deleted = this.#rows('DELETE FROM issues WHERE id=? RETURNING id', id).length
      this.#refresh(affected)
      return deleted
    })
  }

  page(at = Number.MAX_SAFE_INTEGER, id = Number.MAX_SAFE_INTEGER) {
    const issues = this.#rows(`SELECT id,source,title,category,kind,priority,excerpt,suggestion,count,status,reply,
      createdAt,lastAt,origin AS "from" FROM issues WHERE (lastAt,id) < (?,?)
      ORDER BY lastAt DESC,id DESC LIMIT 501`, at, id)
    return { issues: issues.slice(0,500), truncated: issues.length > 500 }
  }

  summary() {
    const [{total}] = this.#rows('SELECT count(*) AS total FROM issues')
    const reports = this.#rows(`SELECT data FROM reports
      ORDER BY generatedAt DESC,period LIMIT 30`).map(r => JSON.parse(r.data))
    return {total, ...this.page(), reports}
  }

  report(period, now = Date.now(), completed = false) {
    const [start, end] = interval(period, now, completed)
    if (completed) {
      const cached = this.#rows('SELECT data FROM reports WHERE period=? AND start=? AND generatedAt>=?',
        period, start, end)[0]
      if (cached) return JSON.parse(cached.data)
    }
    return this.#buildReport(period, start, end, now)
  }

  #refresh(snapshots) {
    for (const {period, start, generatedAt} of snapshots) {
      const end = Math.min(generatedAt + 1, start + (period === 'day' ? day : 7 * day))
      this.#buildReport(period, start, end, generatedAt)
    }
  }

  #buildReport(period, start, end, now) {
    const rows = this.#rows(`SELECT i.source,i.title,i.category,e.priority,count(*) AS count
      FROM events e JOIN issues i ON i.id=e.issueId WHERE e.at>=? AND e.at<?
      GROUP BY i.source,i.title,i.category,e.priority`, start, end)
    let qq=0, web=0, high=0
    const subjects=new Map(), groups=new Map()
    for(const row of rows) {
      if(row.source==='qq') qq+=row.count
      else web+=row.count
      if(row.priority==='high') high+=row.count
      groups.set(row.category,(groups.get(row.category)||0)+row.count)
      subjects.set(row.title,(subjects.get(row.title)||0)+row.count)
    }
    const ranked=m=>[...m].sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0],'zh-CN'))
    const top=ranked(subjects).slice(0,8).map(([title,count])=>({title,count}))
    const breakdown=ranked(groups).map(([name,count])=>({name,count}))
    const total=web+qq
    const label=period==='day'?dateCN(start):dateCN(start)+' 至 '+dateCN(end-1)
    const insight=total
      ? '反馈最多的分类是「'+breakdown[0].name+'」，占 '+Math.round(100*breakdown[0].count/total)+'%。'
        +(high?'涉及高优先级的反馈有 '+high+' 次，建议优先核查。':'')
        +(top[0].count>=2?'「'+top[0].title+'」出现 '+top[0].count+' 次，建议核对相关教程和操作入口。':'')
      : '这段时间还没有收到反馈。'
    const report={period,label,generatedAt:now,total,web,qq,top,categories:breakdown,insight}
    this.#rows('INSERT OR REPLACE INTO reports VALUES(?,?,?,?)', period, start, now, JSON.stringify(report))
    return report
  }

  tick(now = Date.now()) {
    this.storage.transactionSync(() => {
      if (!this.get('since')) this.set('since', String(now))
      const since = Number(this.get('since'))
      for (const period of ['day', 'week']) {
        const [start, end] = interval(period, now, true)
        const step = end - start
        const newest = this.#rows(`SELECT MAX(start) AS value FROM reports
          WHERE period=? AND generatedAt>=start+?`, period, step)[0].value
        const initial = start - Math.floor((end - 1 - since) / step) * step
        const first = Math.max(start - 29 * step, newest == null ? initial : newest + step)
        for (let cursor = first; cursor <= start && cursor + step > since; cursor += step) {
          this.report(period, cursor + step + 2 * 3600000, true)
        }
      }
      this.#rows('DELETE FROM reports WHERE generatedAt<?', now - 90 * day)
      this.#rows(`DELETE FROM issues WHERE (source IN ('qq','history') AND lastAt<?) OR
        (source='web' AND status IN ('已解决','已关闭') AND lastAt<?)`, now - 90 * day, now - 180 * day)
      this.#rows(`DELETE FROM events WHERE at<? AND issueId IN
        (SELECT id FROM issues WHERE source='qq')`, now - 90 * day)
    })
  }
}
