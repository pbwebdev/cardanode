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
      "Classic ran out of memory and the operating system stopped cardano-node. It restarted a minute later, but because it hadn't shut down cleanly, it had to check its whole block database (9,514 chunks) before it could rejoin the network. During the check it had no peers and didn't follow the chain, so tip lag grew by about 5 minutes every 5 minutes, and peer connections and bandwidth dropped. The server was rebooted partway through, which started the check again. Uptime still counts these hours as up, because the node program was running, and block delay leaves them out. Since then the server has 8 GB of swap memory, to give it room for memory spikes.",
    events: [
      { node: 'classic', kind: 'restart', from: '2026-12-12T22:25:42Z', to: '2026-12-12T22:45:00Z', label: 'out of memory (see note)' },
      { node: 'classic', kind: 'restart', from: '2026-12-13T00:26:53Z', to: '2026-12-13T00:45:00Z', label: 'server rebooted during the database check' },
    ],
  },
];
