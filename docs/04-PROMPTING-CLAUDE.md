# 4. Improving the app with a free Claude account

Free accounts have message limits and Claude does not remember this project between chats. So: give it a short, complete brief, only the files it needs, and one change at a time. Source files here are kept small for this.

## The loop

1. New branch: `git checkout -b short-name`
2. **New chat for every change.** Long chats use up your limit faster and get less accurate.
3. Upload `CLAUDE.md` (the project rules) and the 1 to 4 files from the map below. If your account has Projects, put `CLAUDE.md` and `docs/ARCHITECTURE.md` in one so you never re-upload them.
4. Paste a template prompt. Ask for the **plan first**, then the code.
5. Copy the returned files into place. Run `npm run check`.
6. Errors? Paste the **first** error only, with that file. After two failed fixes, `git checkout -- .` and start a new chat with a clearer prompt; patching a patch damages the code.
7. Works? Try it on a phone-sized window with `npm run staging`, then commit and open a pull request (guide 1).

## Which files to send

| I want to change | Send with CLAUDE.md |
|---|---|
| Colours, spacing, fonts | `web/src/styles.css` |
| Name, slogan | `shared/brand.ts` |
| Home page | `web/src/pages/home.tsx` |
| Restaurant page / menu | `web/src/pages/restaurant.tsx` |
| Basket, checkout screen | `web/src/pages/basket.tsx` |
| Order tracking screen | `web/src/pages/orders.tsx` |
| Food photos | No code needed: Admin > Pictures |
| Plate drawing, icons | `web/src/components/art.tsx` |
| Picture management | `server/api/adminPhotos.ts`, `server/storage.ts`, `web/src/pages/adminPhotos.tsx`, `tests/photos.test.ts` |
| Restaurant dashboard | `web/src/pages/vendor.tsx`, `vendorMenu.tsx` |
| Rider app | `web/src/pages/rider.tsx` |
| Admin screens | the matching `web/src/pages/admin*.tsx` |
| Fees, order rules | `shared/domain.ts`, `server/services/orders.ts`, `tests/orders.test.ts` |
| Payments, refunds | `server/services/checkout.ts`, `refunds.ts`, `ledger.ts`, `tests/orders.test.ts` |
| Dispatch | `server/services/dispatch.ts`, `server/jobs.ts`, `tests/orders.test.ts` |
| Sign-in | `server/api/auth.ts`, `web/src/pages/auth.tsx`, `tests/access.test.ts` |
| A new API route | the matching `server/api/*.ts`, `server/api/http.ts` |
| A new table or column | `server/migrations/001_init.sql`, `002_serverless.sql`, `docs/ARCHITECTURE.md` |
| Offline, install, push | `web/public/sw.js`, `web/src/lib/pwa.ts` |

## Templates

**New feature**
```
You are working on an existing app. Follow the attached CLAUDE.md exactly.
GOAL: <one sentence: who can do what, and why>
DONE WHEN:
- Given <situation>, when <action>, then <result>
- Given <wrong person or bad input>, then <it is refused>
FILES ATTACHED: <names>
DO NOT TOUCH: anything else. If you need another file, stop and ask me for it by name.
First reply with a plan of at most 8 lines, the files you would change, and any risk to money, access or the database. Wait for my "go".
Then return each changed file COMPLETE, no "rest unchanged", plus the test you added.
```

**Bug**
```
Follow the attached CLAUDE.md.
WHAT I DID: <steps>   EXPECTED: <x>   GOT: <y>
FIRST ERROR (exact): <paste, secrets removed>
Find the cause before changing code and tell me it in two sentences.
Make the smallest fix, add a test that fails without it, return complete files.
```

**Design only**
```
Follow the attached CLAUDE.md. Change appearance only: no logic, no API, no new libraries.
Screen: <name>. Change: <what>. Keep gold ground about 60%, white objects 30%, black 10%.
Must work at 320px wide with no sideways scroll, buttons at least 44px, visible keyboard focus.
Return the complete file.
```

**Database change**
```
Follow the attached CLAUDE.md. I need to store <what>, seen by <who>, changed by <who>.
Write a NEW file server/migrations/00N_name.sql. Never edit an applied one.
Only add things (no drop, no rename). Include row-level security, policies, grants to app_user, revokes for anon/authenticated, indexes.
Explain in a table who can read it. Add an access test proving a stranger cannot.
```

**Review before merging** (new chat, so it looks with fresh eyes)
```
Follow the attached CLAUDE.md. Review this diff as a strict senior engineer. Do not rewrite it.
List only real problems: wrong money maths, missing permission check, untested path, race, anything breaking on Vercel (no shared memory, no background timers).
For each: file, line, how it fails with a concrete example. If there are none, say so.
<paste output of: git diff main>
```

**Out of messages? Hand over**
```
Summarise for a new chat in under 150 words: goal, what is finished, files changed, what remains, decisions made. No code.
```

## Good and bad prompts

| Weak | Strong |
|---|---|
| Make checkout better | On basket.tsx, show the saved address's landmark under its name. Given no landmark, show nothing. Appearance only. |
| Add promo codes | Customers enter one code at checkout. Server validates it: percent off food only, maximum GH₵20, one use per customer, expiry date. Discount is borne by the platform in the ledger. Plan first. |
| It doesn't work, fix it | After "Accept", the board shows this error: <text>. Attached: vendor.tsx and orders.ts. |

## Rules that protect the project

- **Never paste secrets**: `.env`, Paystack or Supabase keys, database strings, customer names, phones or addresses. Use `sk_test_XXXX`.
- **Never accept** an answer that: deletes or weakens a test to make it pass; turns off row-level security; takes prices from the browser; marks an order paid without the server verifying; edits an old migration; adds a library for something small; rewrites a whole file to change one line.
- Changes to **money, sign-in, permissions or the database** need the plan step, a test, a separate review chat and staging. If you cannot explain the change, do not merge it.
- One feature per branch. Commit every time `npm run check` is green.
- If Claude says "this should work", that is not evidence. Green checks and you clicking through it are.
- Ask for a smaller answer when you can: "only the changed function, with three lines around it" saves your limit on big files.
- Update `docs/ARCHITECTURE.md` when the structure changes, so the next chat starts from the truth.

## Good first improvements

SMS codes through a Ghana provider; promo codes (platform-funded first); scheduled orders; restaurant photos; Twi language; native rider app if background GPS matters in the pilot. The SDLC defers multi-restaurant baskets, subscriptions and advanced dispatch until the pilot is stable.
