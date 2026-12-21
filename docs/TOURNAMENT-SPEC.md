# GMTC Tournament Management System — Technical Specification

## 1. Scope
A reusable tournament module for the GMTC mobile web app. It must not modify booking, wallet, membership, attendance, or existing class scheduling flows.

## 2. Locked product decisions
- Categories: Mixed Doubles (Ganda Putra-Putri) and Women's Doubles (Ganda Putri).
- Team size: exactly two players.
- Registration: member self-registration and admin/supercoach manual registration.
- Tournament formats: Round Robin OR Group Stage + Playoffs, selected per category/event.
- Group qualification: top two teams per group.
- Drawing: generated randomized order, then admin may manually adjust positions; drawing must be explicitly locked before matches are generated.
- Scoring: configurable by admin for each tournament (and optionally per match if approved); score input is the only match-result input.
- Playoffs: double elimination with upper and lower brackets.
- Grand Final: one match only; no bracket reset.
- Admin roles: ADMIN and SUPERCOACH.
- Public/member read access: tournament, confirmed participants, schedule, standings, bracket, and results according to app privacy policy.

## 3. Firestore collections

### tournaments/{tournamentId}
- name, description, startDate, endDate
- status: DRAFT | REGISTRATION_OPEN | REGISTRATION_CLOSED | DRAWING | IN_PROGRESS | COMPLETED | CANCELLED
- categories: category IDs
- formatByCategory: { mixed_doubles: round_robin|groups_playoffs, women_doubles: ... }
- scoringConfig: { mode, sets/games/tiebreak parameters }
- qualificationPerGroup: 2
- drawingStatus: NOT_STARTED | GENERATED | LOCKED
- createdBy, createdAt, updatedAt

### tournamentTeams/{teamId}
- tournamentId, category, teamName
- player1Uid, player1Name, player2Uid, player2Name
- registrationStatus: PENDING | CONFIRMED | REJECTED | WITHDRAWN
- groupId, seed, drawPosition
- createdBy, createdAt, updatedAt

### tournamentGroups/{groupId}
- tournamentId, category, groupName, teamIds, status

### tournamentMatches/{matchId}
- tournamentId, category, stage: ROUND_ROBIN | GROUP_STAGE | UPPER | LOWER | GRAND_FINAL
- round, groupId, matchNumber
- teamAId, teamBId, scoreA, scoreB, winnerTeamId, loserTeamId
- status: PENDING | IN_PROGRESS | COMPLETED | WALKOVER | CANCELLED
- nextWinnerMatchId, nextLoserMatchId
- scoringConfigSnapshot, createdAt, updatedAt

### tournamentStandings/{standingId}
Derived projection only; match records remain the source of truth. Store/rebuild per tournament/category/group after score changes.

## 4. Engine rules

### Round Robin
- Generate every unique pair exactly once: n*(n-1)/2 matches per category.
- Randomize schedule order, not the mathematical pairing set.
- Standings: wins, losses, points, games won/lost, game difference.
- Default win points: 3; loss points: 0. Tie-break order: head-to-head, game difference, games won. Admin may configure the policy before drawing lock.

### Group Stage
- Admin enters group count and teams per group.
- Confirmed teams only are eligible.
- Validate capacity against confirmed teams; do not silently drop or duplicate teams.
- Drawing is randomized first and can be manually reordered before lock.
- Generate round-robin matches inside each group.
- Top two teams from each group qualify.

### Double-elimination playoffs
- Qualified teams are seeded into upper bracket.
- Upper-bracket loss routes a team to the appropriate lower-bracket slot.
- A second playoff loss eliminates the team.
- Lower-bracket champion advances to the single Grand Final.
- Grand Final is one match; winner is tournament champion. No reset match.

### Scoring
- Scoring mode and parameters are stored as an immutable snapshot on each generated match.
- Admin enters the score only. Winner/loser and progression are derived.
- Reject ties where the selected scoring format does not allow ties.
- Score correction must trigger an idempotent rebuild of affected standings and bracket progression.
- Prevent score entry on locked/cancelled matches or by non-admin users.

## 5. Security and integrity
- Client-side role checks are UX only. Firestore Rules must independently restrict create/update/delete operations.
- Only ADMIN/SUPERCOACH may create events, manually add/edit teams, approve/reject registrations, generate or lock drawings, create matches, enter/correct scores, and close events.
- Authenticated members may submit registration requests only while registration is open.
- Prevent duplicate team/player registration within the same category.
- Use transactions or batched writes for drawing lock and match generation.
- Do not expose private user profile fields in tournament documents.
- Rules must validate immutable tournamentId/category references and permitted state transitions.

## 6. Initial event
- Internal Tournament GMTC
- 26–27 December 2026
- Categories: Mixed Doubles and Women's Doubles
- No prize or fee claims in the banner until confirmed by GMTC.

## 7. Delivery phases
1. Foundation: app route, tournament listing, event creation, initial self-registration UI.
2. Participant administration: manual team entry, approve/reject, duplicate validation, category roster.
3. Drawing and match generation: random draw, manual reorder, lock, round-robin/group fixtures.
4. Score and standings engine: configurable scoring, standings, correction/rebuild.
5. Double-elimination bracket: upper/lower progression and single Grand Final.
6. Security rules, emulator tests, mobile QA, and production release.

## 8. Current branch status
The feature branch contains Phase 1 scaffolding only. It is not production-ready. Firestore security rules were not found at the repository root during this pass, so no rules change is included. Before public registration is enabled, locate the deployed rules source and add server-enforced access controls. Complete the remaining phases and test with Firebase Emulator before merging.
