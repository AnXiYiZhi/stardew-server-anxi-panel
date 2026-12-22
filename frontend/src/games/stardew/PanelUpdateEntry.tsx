import { usePanelUpdate } from './PanelUpdateProvider'
import { panelUpdateSurface } from './panel-update-machine'

export function PanelUpdateEntry() {
  const data = usePanelUpdate()
  const state = panelUpdateSurface(data.updateStatus, data.updateApply, data.versionInfo, data)
  const attention = state.tone === 'error' || state.tone === 'restored'
  const available = state.tone === 'available'
  const label = state.tone === 'latest' ? '检查更新' : state.overviewText
  return <button type="button" className={`game-hub-update${attention ? ' has-attention' : ''}`} onClick={data.openUpdateDialog} aria-label={`${label}，打开更新中心`} title={label}>
    <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M9 2h2v2h2v2h2v2h-4v6H9V8H5V6h2V4h2ZM3 13h2v3h10v-3h2v5H3Z" />
    </svg>
    {(available || attention) ? <span className="game-hub-update-dot" aria-hidden="true" /> : null}
  </button>
}
