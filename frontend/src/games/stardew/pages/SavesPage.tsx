import type { StardewPageProps } from '../stardew-routes'
import { SavesSection } from '../SavesSection'
import { saveImportRuntimeUnsupported } from '../save-import'

export function SavesPage({ user, instanceId, instanceState, dashboardData, onNavigate, saveActionRequest }: StardewPageProps) {
  return (
    <div className="sd-page sd-saves-page">
      <div className="sd-page-header">
        <img
          className="sd-page-icon"
          src="/assets/stardew/ui/icons/icon_nav_saves_chest_image2.png"
          alt=""
        />
        <div>
          <h2 className="sd-page-title">存档管理</h2>
        </div>
      </div>

      <SavesSection
        instanceId={instanceId}
        state={instanceState?.state ?? ''}
        isAdmin={user.role === 'admin'}
        onJobStarted={(jobId) => {
          dashboardData.requestInviteCodeRefresh()
          dashboardData.trackJob(jobId)
          dashboardData.refreshInstanceState()
          onNavigate('overview')
        }}
        onStateRefresh={dashboardData.refreshInstanceState}
        onSavesChanged={() => {
          dashboardData.refreshSaves()
          dashboardData.refreshMods()
        }}
        saveActionRequest={saveActionRequest}
        jobs={dashboardData.jobs}
        jobLogsByJobId={dashboardData.jobLogsByJobId}
        runtimeUnsupported={saveImportRuntimeUnsupported(instanceState)}
      />
    </div>
  )
}
import './SavesPage.css'
