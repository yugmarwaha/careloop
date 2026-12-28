# 027: The admin's audit list names the user each user change was for

- **Date:** 2026-12-04
- **Status:** Accepted
- **Checkpoint:** None (found trying the admin screen end to end on a local stack)

## Context
The admin screen's recent audit events showed "Gave a user access", "Removed a user's access", "Added a user" and "Deactivated a user", with the patient but never the user. `GET /audit` leaves out every entry's target, because for a fact or conflict the target leads to clinical content (`raggarwal24/001`, threat H4). For the four `user.*` actions (`sbhargava24/008`) the target is a user, whom the same screen already lists by name. An admin checking who has access to a patient could not tell from the log who was given it.

## Decision
- `AdminAuditEntryOut` gains `user_name`: the name of the user a `user.*` action changed, and null for every other action. `recent_audit` looks the names up in one query for the page, by `target_type == "user"`, so a fact's or conflict's target is never read.
- The admin screen writes those four actions with the name: "Gave Priya Nair access", "Removed Nkem Okafor's access", "Added Lars Berg as a user", "Deactivated Nkem Okafor". An entry without a name keeps the general words.
- `docs/specs/access.md` and threat H4 say what the admin view now includes. `test_the_admins_view_holds_no_clinical_content` and `test_no_admin_screen_shows_clinical_content` still pass, and the second now checks that a fact's entry names no user.

## Rejected
- **Returning `target_type` and `target_id` for every entry.** The admin would get fact and conflict ids, which lead to clinical content, and the screen would need a second lookup to show a name.
- **Writing the user's name into `details` when the action is recorded.** The admin view leaves out details for every action, and old entries would still have no name.
- **Joining the target user in `_page`.** The patient's own log, which shares `_page`, has no use for it.

## Consequences
An admin can read from the log who was given or lost access to which patient. A new `user.*` action names its user with no change to `recent_audit`; it needs one entry in `USER_ACTION_WORDS` in `AdminPage.tsx`.
