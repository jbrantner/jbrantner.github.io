# Paycheck

Two tabs and a keypad (Jordan, 2026-11-29). Kept small on purpose.

- **Money**: type your bank balance. It takes out the bills in this pay period (payday to the day before the next)
  that haven't come out yet, and shows what's left until payday. Sort that into your own categories; whatever isn't
  sorted shows as "Not sorted yet". Categories can never hold more than is left.
- **Bills**: monthly and one-time bills, grouped by payday (this pay period and the next two). A bill dated before today counts as out of the bank, one dated today or later as still coming. Tap
  "Out ✓" / "Not yet" on a past bill ("Paid early?" on one still coming), or answer in the bank update, when that's wrong. Tapping a bill to "Out ✓" takes its amount off
  the bank number (so you don't retype it); tapping it back to "Not yet" puts that amount back. What's left doesn't
  change, since the bill stops counting as still coming. Typing a new bank balance starts fresh.
- **Spend** (bottom right): the main app's keypad. Rolling digit wheels that turn as you type, Favorites, Clear and
  Spend. Tap a category on the Money tab to spend from it.
- Settings: next payday and how often, look, backup.

Data stays on the phone (localStorage key `paycheck`). Older fields from version 1 are kept as they are, and the old
cushion becomes a "Cushion" category. Styles are the main app's (`css/app.css`, copied) plus `css/paycheck.css`.
