# GMTC Invoice — Firestore Rules Baseline

## Approved baseline

Use the Firestore Rules version explicitly supplied and approved by the project owner on 29 December 2026 as the current baseline.

**Do not replace, remove, narrow, or rewrite the existing TEMP OPEN ACCESS block as part of the invoice feature.** The approved block is:

```javascript
match /{document=**} {
  allow read, write: if request.auth != null;
}
```

Do not use `document.matches(...)` with this recursive wildcard. The wildcard variable is a path, and the proposed expression was invalid.

## Important behavior of the approved baseline

Firestore combines matching `allow` statements with OR logic. Because TEMP OPEN ACCESS grants read/write to every authenticated user, the explicit `invoices` and `invoiceEvents` rules do not restrict authenticated members while this wildcard remains active.

The invoice workflow therefore currently relies on the GMTC application UI to expose invoice creation and administration only to Admin/Supercoach, and to present members with the intended payment-reporting action.

This is a conscious project-owner choice for the current GMTC rollout. It is **not equivalent to backend-enforced invoice restrictions**: an authenticated user with direct access to Firestore could potentially bypass the UI and write invoice documents. Do not claim that the invoice collections are protected from direct client writes under this baseline.

## Invoice workflow expected by the application

- Admin/Supercoach manually enters one unique invoice number for one member.
- Invoice document ID equals the manually entered invoice number.
- Admin previews the invoice before saving and sending it to that member's G-Wallet Inbox.
- Member can use the app UI to report payment; this changes the displayed status to `WAITING_CONFIRMATION`.
- Admin/Supercoach checks the actual bank/e-wallet receipt and manually marks the invoice `PAID`.
- A member's payment claim is not treated as proof that funds have arrived.

## Change control

- Preserve the approved Firestore Rules baseline unless the project owner explicitly asks to change it.
- Do not modify unrelated access for bookings, schedules, deposits, wallet, chat rooms, tournaments, users, or other collections when implementing invoice UI.
- Any future Rules hardening must be proposed separately, with a collection-by-collection access audit and explicit approval before publishing.
