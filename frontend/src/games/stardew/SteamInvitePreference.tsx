import { useId, useRef, useState } from 'react'
import { saveSteamInviteSetup } from '../../api'
import { errorMessage } from '../../core/helpers'
import type { InstanceState } from '../../types'
import { classifyInstallationState } from './installation-state'
import { showsSteamInvite } from './steam-invite-state'
import type { StardewDashboardData } from './stardew-routes'
import './SteamInvitePreference.css'

type PreferenceProps = {
  instanceState: InstanceState | null
  onSaved: StardewDashboardData['applySteamInviteSetup']
}

export function SteamInvitePreference({ instanceState, onSaved }: PreferenceProps) {
  if (!instanceState?.instanceId || instanceState.maintenance || !classifyInstallationState(instanceState).isInstalled) return null
  return <WorldPreference key={instanceState.instanceId} world={instanceState} onSaved={onSaved} />
}

function WorldPreference({ world, onSaved }: { world: InstanceState; onSaved: PreferenceProps['onSaved'] }) {
  const visible = showsSteamInvite(world)
  const hintId = useId()
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function toggle() {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const saved = await saveSteamInviteSetup(world.instanceId, !visible)
      onSaved(world.instanceId, saved.steamInviteSetupVisible)
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <section className="sd-settings-section sd-invite-preference">
      <h3 className="sd-settings-section-title">世界设置 · {world.name || world.instanceId}</h3>
      <button type="button" role="switch" aria-checked={visible} aria-describedby={hintId}
        className="sd-invite-switch" disabled={busy} onClick={() => { void toggle() }}>
        在首页显示 Steam 邀请码
        <span aria-hidden="true" />
      </button>
      <p id={hintId}>
        {world.steamInviteEnabled
          ? '只控制当前世界的显示。关闭后会保留已有的 Steam 授权。'
          : '仅对当前世界生效。打开后，在「总览」点「启用」并重新登录 Steam 完成授权。'}
      </p>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  )
}
