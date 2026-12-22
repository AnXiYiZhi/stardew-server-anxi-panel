using StardewAnxiPanel.Control;

internal static class MenuClockPolicyTests
{
    public static void Run()
    {
        // Include the host in both menu states to catch an accidental host vote.
        // Exercise every subset, including an empty server and a single guest.
        for (int count = 0; count <= 8; count++)
        {
            int all = (1 << count) - 1;
            for (int mask = 0; mask <= all; mask++)
            {
                foreach (bool hostMenu in new[] { false, true })
                {
                    var vote = new MenuClockPolicy();
                    vote.Observe(isHost: true, disconnecting: false, customized: true, authenticated: true, menuOpen: hostMenu);
                    for (int i = 0; i < count; i++)
                        vote.Observe(false, false, true, true, (mask & (1 << i)) != 0);

                    Expect(vote.ShouldPause, count > 0 && mask == all, $"players={count} menus={mask} host={hostMenu}");
                }
            }
        }

        var filtered = new MenuClockPolicy();
        filtered.Observe(false, true, true, true, true);   // stale disconnected farmer
        filtered.Observe(false, false, false, true, true); // creating a character
        filtered.Observe(false, false, true, false, true); // login lobby
        Expect(filtered.ShouldPause, false, "no active farmhands");
        filtered.Observe(false, false, true, true, true);
        filtered.Observe(false, true, true, true, false);
        filtered.Observe(false, false, false, true, false);
        filtered.Observe(false, false, true, false, false);
        Expect(filtered.ShouldPause, true, "inactive farmers cannot veto");
        filtered.Observe(false, false, true, null, true);
        Expect(filtered.ShouldPause, false, "unknown authentication must fail open");

        Expect(MenuClockPolicy.CanCheck(true, 1, false, 600), true, "first playable minute");
        Expect(MenuClockPolicy.CanCheck(true, 2, false, 2550), true, "last playable minute");
        Expect(MenuClockPolicy.CanCheck(true, 1, false, 2600), false, "pass-out");
        Expect(MenuClockPolicy.CanCheck(true, 1, false, 0), false, "uninitialized time");
        Expect(MenuClockPolicy.CanCheck(true, 1, true, 600), false, "day transition");
        Expect(MenuClockPolicy.CanCheck(true, 2, true, 1300), false, "event or warp");
        Expect(MenuClockPolicy.CanCheck(true, 0, false, 1200), false, "idle server");
        Expect(MenuClockPolicy.CanCheck(true, null, false, 1200), false, "unknown connections");
        Expect(MenuClockPolicy.CanCheck(null, 1, false, 1200), false, "unknown automation");
        Expect(MenuClockPolicy.CanCheck(false, 2, false, 1200), false, "F9 manual mode");
    }

    private static void Expect(bool actual, bool expected, string scenario)
    {
        if (actual != expected)
            throw new InvalidOperationException($"Menu clock policy failed for {scenario}: expected {expected}, got {actual}");
    }
}
