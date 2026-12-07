# Browser tests

Real-browser tests for the JavaScript in `wwwroot/js`, driven with real mouse and keyboard input.
Run `./run.sh` from this folder. See `CLAUDE.md` at the project root for what these do and do not cover.

- `pages/` are stand-ins for what Blazor renders, with a fake C# on the other end that records every call.
- `*.test.mjs` are the tests. Each prints PASS or FAIL per check.
