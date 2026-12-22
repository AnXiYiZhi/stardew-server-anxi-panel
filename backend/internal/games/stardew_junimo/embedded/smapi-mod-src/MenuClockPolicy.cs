namespace StardewAnxiPanel.Control;

// A fresh tally for one clock update. Never reuse a vote from an earlier
// packet, connection or save, even if the previous update was skipped.
internal struct MenuClockPolicy
{
    private bool hasPlayers;
    public bool Blocked { get; private set; }

    public static bool CanCheck(bool? automatic, int? connections, bool transitioning, int timeOfDay)
        => automatic == true && connections > 0 && !transitioning && timeOfDay is >= 600 and < 2600;

    public void Observe(bool isHost, bool disconnecting, bool customized, bool? authenticated, bool menuOpen)
    {
        if (isHost || disconnecting || !customized || authenticated == false)
            return;

        hasPlayers = true;
        if (authenticated != true || !menuOpen)
            Blocked = true;
    }

    public readonly bool ShouldPause => hasPlayers && !Blocked;
}
