# GMTC Invoice — Firestore Rules Patch

Apply this patch to the existing rules in Firebase Console. Do not replace unrelated collection rules.

## 1. Add these matches before the recursive TEMP OPEN ACCESS match

```javascript
    /* =========================
       GMTC INVOICES
    ========================= */

    match /invoices/{invoiceId} {
      allow read: if isAdmin()
        || (isLoggedIn() && resource.data.userId == request.auth.uid);

      // Invoice number is also the document ID.
      // A duplicate number cannot create a second invoice.
      allow create: if isAdmin()
        && request.resource.data.invoiceNumber == invoiceId
        && request.resource.data.userId is string
        && request.resource.data.totalAmount is number
        && request.resource.data.status == "UNPAID";

      // Member may only report payment. They cannot alter amount,
      // recipient, invoice number, description, or line items.
      allow update: if isAdmin()
        || (
          isLoggedIn()
          && resource.data.userId == request.auth.uid
          && resource.data.status == "UNPAID"
          && request.resource.data.status == "WAITING_CONFIRMATION"
          && request.resource.data
            .diff(resource.data)
            .affectedKeys()
            .hasOnly(["status", "memberMarkedPaidAt", "updatedAt"])
        );

      allow delete: if false;
    }

    match /invoiceEvents/{eventId} {
      allow read: if isAdmin()
        || (isLoggedIn() && resource.data.userId == request.auth.uid);

      allow create: if isAdmin()
        || (
          isLoggedIn()
          && request.resource.data.userId == request.auth.uid
          && request.resource.data.actorId == request.auth.uid
          && request.resource.data.fromStatus == "UNPAID"
          && request.resource.data.toStatus == "WAITING_CONFIRMATION"
        );

      allow update, delete: if false;
    }
```

## 2. Important: exclude invoice collections from TEMP OPEN ACCESS

Replace the existing block:

```javascript
    match /{document=**} {
      allow read, write: if request.auth != null;
    }
```

with:

```javascript
    match /{document=**} {
      allow read, write: if request.auth != null
        && !document.matches("invoices/.*")
        && !document.matches("invoiceEvents/.*");
    }
```

Keep the later SUPER ADMIN FULL ACCESS block unchanged. Admin/Supercoach retain their existing full access.

## 3. Notes

- The invoice document ID is the manually entered invoice number, so uniqueness is enforced by Firestore document identity.
- Members can read only invoices where userId matches their authenticated UID.
- Member payment confirmation is only UNPAID → WAITING_CONFIRMATION.
- Admin/Supercoach verifies the transfer and marks PAID.
- This patch preserves the other collection rules and excludes only invoices and invoiceEvents from the broad authenticated-user wildcard.
- Publish the updated rules in Firebase Console before testing the live invoice workflow.
