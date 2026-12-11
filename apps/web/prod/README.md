# Checking production

`bun run prod:smoke` checks contatempo.app after a deploy, signed in as the prod test account
(`contatempo-test-de63857b@euploading.com`), through a headless Chrome with WebMCP on. It clears
that account, fills it with known data, then drives the pages and their WebMCP tools: Today, the
header's timer and the tab's title, History's periods and label filter, the time summary, and
deleting with the person's Allow. Then it moves between the home page, Today and History in one
page load, by links, Back, S, Stop and play, as a person does: Next keeps pages you leave mounted
and hidden, and bugs that only show on the way back to one need that. It prints each check and
exits 1 when one fails.

- `bun run prod:signin` signs the test account in, once, from a link in its mailbox. The browser
  keeps its own profile in `~/.local/share/contatempo-agent/test`, so it stays signed in.
- `bun run prod:seed` only refills the test account: 4 labels and 15 workdays of entries, ending
  the day before today, so Today starts empty.

It needs `agent-browser` on PATH and the test mailbox's address and password in
`~/.local/share/contatempo-agent/test-mailbox`. It refuses to touch any account that isn't the
test account.
