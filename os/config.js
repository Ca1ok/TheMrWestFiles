// WestOS configuration — the only place secrets-that-aren't-secret and tunables live.
// (Firebase web keys are public by design; the security is in database.rules.json, not in hiding them.)
const OS_CONFIG = {
  firebase: {
    apiKey: "AIzaSyBNT1jvi0El_txSKTjCGS5MeBbVz15DKs4",
    authDomain: "mrwestfiles.firebaseapp.com",
    databaseURL: "https://mrwestfiles-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "mrwestfiles",
    storageBucket: "mrwestfiles.firebasestorage.app",
    messagingSenderId: "761539070041",
    appId: "1:761539070041:web:392762db7b305b2b3e4948"
  },
  // The ONE administrator. Must match the email in database.rules.json. Admin tools appear only for this verified account.
  adminEmail: 'kirattdhaliwal@gmail.com',

  // ---- free-tier protection (Firebase Spark: 10 GB/month download, 1 GB stored) ----
  syncDebounceMs: 20000,        // cloud writes are batched: at most one write burst per 20 s, only the fields that changed
  cashSyncMs: 3000,             // anything that touches MONEY or items (cash, inventory, shares, properties, factory, lab) is saved within 3 s, so closing a tab can't lose it
  leaderboardEveryMs: 5000,     // your leaderboard record is rewritten at most every 5 s, only when a number changed (a new record publishes at once). A write is ~250 bytes and nobody is listening to it, so it costs next to nothing
  galleryBudgetBytes: 7e9,      // the Photos archive's share of the monthly allowance (enforced in the rules too)
  newsImageCount: 6,            // News only ever loads this many (tiny, cached) thumbnails per session

  // ---- economy ----
  startCash: 0,                 // visitors (signed out) have NO wallet: in the closed ledger money only enters through the onboarding grant from the pool (cfg.startGrant)
  tax: { threshold: 100000, base: 0.01, growth: 0.35, maxRate: 0.50, dueHours: 48, remindHours: 12, seizeMultiple: 2, catchupDays: 7 },
  game: { dailySoftcap: 1200, dropChance: 0.18, maxBase: 360 },   // dailySoftcap: earnings (× economy index) after which wins pay a quarter · maxBase: ceiling on ONE play's payout base (see os/lib/game-scoring.js; was 75 before points scaling)
  factory: {},   // WestFactory tunables (see os/lib/factory-sim.js DEFAULTS): e.g. { marketFee: 0.05, shopHi: 1.5, offlineMaxMin: 480 }
  // Arcade limits are NOT set here: the admin edits them live (Settings → Admin tools → Arcade) and they are stored in arcadeConfig, enforced by database.rules.json.

  // ---- world clock: tick 0 of the shared market / news / property calendars ----
  epoch: Date.UTC(2026, 7, 21)
};
