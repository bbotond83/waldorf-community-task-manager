# External Dependency Map

A Bolt is one build pass over a piece of the work, ending in something that runs. No external system, team or lead time blocks the work.

| Gate | Owner | Bolt | If it slips |
|---|---|---|---|
| Permission to start the local database (its ports are reachable on the network) | Owner | All | Database tests wait |
| Permission before wiping the main local data (otherwise tests use worker copies) | Owner | All | Use worker copies; the full check waits |
| Approval to commit, push and open each pull request | Owner | All | The next Bolt waits |
| Required `Validate` check on GitHub | Owner | All | The merge waits |
