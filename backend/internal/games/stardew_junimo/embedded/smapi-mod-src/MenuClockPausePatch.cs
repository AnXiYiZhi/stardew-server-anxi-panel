#if !SAP_CI_BUILD
using System.Reflection;
using HarmonyLib;
using Microsoft.Xna.Framework;
using StardewModdingAPI;
using StardewValley;

namespace StardewAnxiPanel.Control;

internal sealed class MenuClockPausePatch
{
    private static MenuClockPausePatch? active;
    private readonly HostAutomationBridge automation;
    private readonly PasswordProtectionBridge passwords;
    private readonly IMonitor monitor;
    private DateTimeOffset nextWarning;

    public MenuClockPausePatch(HostAutomationBridge automation, PasswordProtectionBridge passwords, IMonitor monitor)
    {
        this.automation = automation;
        this.passwords = passwords;
        this.monitor = monitor;
    }

    public bool Available { get; private set; }

    // Telemetry only. If the game never calls UpdateGameClock this tick (e.g. an
    // upstream idle pause), the previous decision must not appear in status.json.
    public bool PausedThisTick { get; private set; }
    public void BeginTick() => PausedThisTick = false;

    public void Initialize(string harmonyID)
    {
        try
        {
            var target = typeof(Game1).GetMethod("UpdateGameClock",
                BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic,
                null, new[] { typeof(GameTime) }, null);
            if (target is null || target.ReturnType != typeof(void))
                throw new MissingMethodException("Game1.UpdateGameClock(GameTime)");

            var harmony = new Harmony(harmonyID + ".MenuClockPause");
            var prefix = AccessTools.DeclaredMethod(typeof(MenuClockPausePatch), nameof(BeforeUpdateGameClock));
            harmony.Patch(target, prefix: new HarmonyMethod(prefix));
            if (Harmony.GetPatchInfo(target)?.Prefixes.Any(p => p.owner == harmony.Id && p.PatchMethod == prefix) != true)
                throw new InvalidOperationException("Clock prefix was not installed.");

            active = this;
            Available = true;
            monitor.Log("[MenuClockPause] Server clock hook installed.", LogLevel.Info);
        }
        catch (Exception ex)
        {
            monitor.Log($"[MenuClockPause] Clock hook unavailable ({ex.Message}). Normal time progression retained.", LogLevel.Warn);
        }
    }

    // Skip only this clock increment. Game1.Update, networking, ready checks and
    // farmer updates keep running, including the packet that closes a menu.
    private static bool BeforeUpdateGameClock()
    {
        var patch = active;
        if (patch is null)
            return true;

        try
        {
            var pause = patch.ShouldPause();
            patch.PausedThisTick = pause;
            return !pause;
        }
        catch (Exception ex)
        {
            patch.PausedThisTick = false;
            var now = DateTimeOffset.UtcNow;
            if (now >= patch.nextWarning)
            {
                patch.nextWarning = now.AddSeconds(30);
                patch.monitor.Log($"[MenuClockPause] Cannot read current players ({ex.GetType().Name}). Clock continues.", LogLevel.Warn);
            }
            return true;
        }
    }

    private bool ShouldPause()
    {
        if (!Context.IsWorldReady || !Game1.IsServer || Game1.otherFarmers.Count == 0)
            return false;

        // Farm events also call UpdateGameClock outside the ordinary play loop.
        var transitioning = Game1.gameMode == Game1.loadingMode || Game1.dayOfMonth == 0
            || Game1.farmEvent is not null || Game1.CurrentEvent is not null || Game1.locationRequest is not null
            || Game1.player.FarmerSprite.isPassingOut()
            || (Game1.newDaySync is not null && Game1.newDaySync.hasInstance() && !Game1.newDaySync.hasFinished());
        if (!MenuClockPolicy.CanCheck(automation.AutomationEnabled, Game1.server?.connectionsCount,
            transitioning, Game1.timeOfDay))
            return false;

        var hostId = Game1.MasterPlayer.UniqueMultiplayerID;
        var policy = new MenuClockPolicy();
        foreach (var pair in Game1.otherFarmers)
        {
            var farmer = pair.Value;
            // The game sends this menu bit independently of any pause request.
            // Never use the latter: it can reflect an already paused world.
            policy.Observe(
                isHost: pair.Key == hostId,
                disconnecting: Game1.Multiplayer.isDisconnecting(farmer),
                customized: farmer.isCustomized.Value,
                authenticated: passwords.IsPlayerAuthenticated(pair.Key),
                menuOpen: farmer.hasMenuOpen.Value);
            if (policy.Blocked)
                return false;
        }
        return policy.ShouldPause;
    }
}
#endif
