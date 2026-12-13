// Notes shown in the "Restarts and upgrades" list, next to the restart and
// upgrade events. Data only: add or edit a note here, run the tests, then
// rebuild and deploy. No code change is needed.
//
// Each note:
//   start    UTC time the note starts, ISO 8601 ending in Z, e.g. '2026-12-12T22:25:42Z'
//   end      UTC time it ends, same format, or null for a single moment
//   heading  short heading, plain text
//   body     one short paragraph, plain text
//   events   optional. Short labels added to restart or upgrade events the note explains.
//            node: 'classic' or 'amaru'. kind: 'restart' or 'upgrade'.
//            from and to: UTC window that the event's reading falls in.
//            label: text shown after the event, e.g. 'out of memory (see note)'.
//
// The page shows times in each visitor's own time zone. The API returns them
// as Unix seconds. Plain Australian English, no dashes used as punctuation,
// and nothing that identifies a server's location, provider or address.

export const NOTES = [
  {
    start: '2026-12-12T22:25:42Z',
    end: '2026-12-13T03:20:00Z',
    heading: 'Classic out of sync for about 5 hours',
    body:
      'Classic ran out of memory while we were decommissioning the Blockfrost Icebreakers node on the same server. The node restarted and had to resync before it could rejoin the network, and a server reboot partway through started the resync again. Since the node was resyncing, tip lag kept increasing and peer connections dropped to 0 until it caught up. Uptime still counts these hours as up, because the node program was running, and block delay leaves them out.',
    events: [
      { node: 'classic', kind: 'restart', from: '2026-12-12T22:25:42Z', to: '2026-12-12T22:45:00Z', label: 'out of memory (see note)' },
      { node: 'classic', kind: 'restart', from: '2026-12-13T00:26:53Z', to: '2026-12-13T00:45:00Z', label: 'server rebooted during the resync' },
    ],
  },
  {
    // Must match the Classic entry in LEDGER (src/lib/config.js).
    // start: clean shutdown began. end: back at the tip.
    start: '2026-12-13T21:41:34Z',
    end: '2026-12-13T21:49:45Z',
    heading: 'Classic moved its ledger to disk',
    body:
      'Classic switched cardano-node 11.1.3 from the in-memory ledger to the on-disk LSM ledger. Amaru already keeps its ledger on disk, so the two relays now compare like for like. The switch was a planned restart: the node was offline for about 8 minutes and did not need to resync. Node RAM is lower from this point, so Classic readings from before the switch and after it are not directly comparable.',
    events: [
      { node: 'classic', kind: 'restart', from: '2026-12-13T21:41:34Z', to: '2026-12-13T22:00:00Z', label: 'ledger moved to disk (see note)' },
    ],
  },
];
