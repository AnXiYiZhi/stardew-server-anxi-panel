import type { Job } from '../types'

export function appendOlderJobs(current: Job[], page: Job[]): Job[] {
  const seen = new Set(current.map(job => job.id))
  return [...current, ...page.filter(job => !seen.has(job.id))]
}

// A paged list can omit a known task on older Panels or immediately after it
// finishes. A transient detail read failure must not end its subscription.
export async function reconcileInstanceJobs(
  instanceId: string,
  previous: Job[],
  listed: Job[],
  read: (id: string) => Promise<Job | null>,
  submitted: ReadonlySet<string> = new Set(),
): Promise<Job[]> {
  const belongs = (job: Job) => job.targetType === 'instance' && job.targetId === instanceId
  const visible = listed.filter(belongs)
  const seen = new Set(visible.map(job => job.id))
  const missing = previous.filter(job => belongs(job) && !seen.has(job.id)
    && (job.status === 'running' || job.status === 'queued'))
  const ids = new Set([...missing.map(job => job.id), ...submitted])
  const checked = await Promise.all(Array.from(ids, async id => {
    if (seen.has(id)) return []
    try {
      const detail = await read(id)
      return detail && detail.id === id && belongs(detail) ? [detail] : []
    } catch {
      return missing.filter(job => job.id === id)
    }
  }))
  return [...visible, ...checked.flat()]
}
