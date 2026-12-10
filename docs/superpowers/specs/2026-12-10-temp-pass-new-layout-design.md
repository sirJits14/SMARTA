# New temporary ID pass layout and principal's signature — Design

Date: 2026-12-10
Status: Approved 2026-12-10. Implemented in PR 136 and published 2026-12-10.
Builds on: [2026-12-10-adviser-pass-printing-design.md](2026-12-10-adviser-pass-printing-design.md) (live).
Artwork: [assets/2026-12-10-temp-pass-layout-reference.png](assets/2026-12-10-temp-pass-layout-reference.png).
The photo, the QR code and the signature are covered in this copy because the repository is public.

## Goal

Replace the temporary ID pass artwork with the school's new design, in SIMS and the Parent App, and print
the principal's signature on it without making the signature public.

## Decisions

| # | Topic | Decision |
|---|-------|----------|
| 1 | Artwork | Redrawn as shapes in `shared/tempPassCard.js`, not used as a background picture. SIMS and the Parent App keep drawing one definition. |
| 2 | Size | 79.3 × 134.8 mm (was 85 × 134.8 mm), the new artwork's proportions. Still four to an A4 page. |
| 3 | Photo | A square of about 40 mm (1.6 in). No photo: a dashed frame reading "Attach photo" and "1.5 × 1.5 in". |
| 4 | LRN | Not printed. Passes still require and record the LRN as before. |
| 5 | Signature | Uploaded once by an administrator in SIMS Settings and kept on the server. Never in the repository or in either app's files. |
| 6 | No signature | The pass prints with a blank space above the principal's name, to sign by hand. |
| 7 | Principal's name changed | The stored signature stops printing until a new one is uploaded. |
| 8 | Signature cannot be loaded | Nothing is prepared; the user is asked to try again. |

## The card

The canvas is the artwork's own 1176 × 2000 units, so positions are read straight from the reference.

- **Header:** teal with two curved bands, the school seal, a white divider and BUKIDNON NATIONAL HIGH SCHOOL.
- **Photo:** 600 × 600 units, centered. TEMPORARY ID PASS in gray runs up the left side and down the right,
  with a short rule at each end.
- **Learner:** name, then grade and section, in teal. Long values shrink to one line, as now.
- **QR code:** the label, then a 466-unit white box (31.4 mm) with a 6-unit black frame. Two modules of white
  stay between the code and the frame; the artwork shows one, which is too little for reliable scanning. The
  code itself is about 26 mm wide (30 mm today).
- **Principal:** the signature, then name and title in capitals. The signature keeps its proportions in a
  440 × 240 unit space, resting on the name and overlapping it slightly, as in the artwork. It never covers
  the title.
- **Footer:** teal with a white curve, and the note in white on three lines.
- **Background:** near-white with faint diagonal stripes.

Main teal `#016F78`, lighter teal `#158F95`; the header shades from `#035D63`. `shared/tempPassCard.js` gains
gradient fills, and both renderers support them.

**Font.** Poppins (Regular, SemiBold, Bold), with its open license, is stored in the repository and bundled
with both apps under a private family name. No npm package and no font service are needed. The side text and
the note stay in Arial, which is closer to the artwork. Characters Poppins lacks fall back to Arial. Both apps
wait for the font before drawing. If it does not load, nothing is prepared and the user is asked to try again.

**Page.** `SLOTS_MM` and the SIMS print styles change to the new width: two columns with a 4 mm gap are
162.6 mm wide, centered. Rows, margins and the dashed cutting guide are unchanged.

## Signature data

One document, `settings/principal_signature`:

- `png`: the picture as base64. PNG, at most 100 KB and 1000 × 600 pixels.
- `principalName`: the saved principal's name at upload.
- `updatedAt`, `updatedBy`.

No rule matches this document in `master` or in the live rules, so every client is refused and only
functions can read it. No rules change is needed. Keeping the picture and its name in one document means they
cannot disagree, and no Storage file is needed.

The signature is **usable** only while `principalName` equals the name in `settings/app`, ignoring letter
case and extra spaces. One shared function decides this for every caller.

## Callables

| Name | Caller | Behavior |
|---|---|---|
| `savePrincipalSignatureFn` (new) | administrator | Checks that the file is a PNG within the limits, then stores it with the saved principal's name. Refused when that name is blank or is not the one shown to the administrator. Replaces any earlier signature. |
| `removePrincipalSignatureFn` (new) | administrator | Deletes it. Succeeds when there is none. |
| `getPrincipalSignatureFn` (new) | pass printers (`canManagePasses`) | Returns `status`: `ready`, `none` or `name-changed`. The picture is returned only when `ready`. Refused when the caller's screen still shows an earlier principal's name. |
| `getApprovedTempPassesFn` | adviser | Also returns `signature`: the picture when usable and at least one pass is returned, otherwise `null`. Its existing checks and rate limit are unchanged. |

Pass printers are Administrators, Grade Level Coordinators and Logistic Operators. Academic Coordinators,
guardians and kiosks get nothing.

Saving and removing write the audit rows `principalSignature.saved` and `principalSignature.removed`. The
picture never goes into audit rows or logs.

## SIMS Settings

A separate **Principal's signature** card, for administrators, with its own buttons:

- It shows the current signature, "No signature uploaded. Passes print with a space to sign by hand.", or
  "The principal's name changed, so the old signature no longer prints. Upload the new principal's signature."
- **Upload** (or **Replace**) takes a PNG or JPEG. The browser turns the paper transparent, allowing for uneven
  light, makes the ink black, trims the edges and reduces the size. The original file is not sent.
- The result is previewed above the principal's name and title. **Save signature** stores it; **Cancel**
  discards it.
- A picture with no visible ink, or one that is mostly dark, is refused with advice: "Use a clear photo of the
  signature on plain white paper."
- **Remove** asks for confirmation.
- Upload is disabled, with a reason, while the principal's name is blank or has unsaved changes, so the
  signature is always tied to the name on screen.

A note says: "Upload this only with the principal's permission. It prints on every temporary pass, including
PDFs that advisers save."

## Printing

- **SIMS:** Prepare loads the font, the seal and the signature before asking the server to issue passes, so a
  failure never issues a pass or replaces a lost one. A prepared preview keeps the signature it was made with.
- **Parent App:** Make pages uses the signature in the server's answer. It is kept in memory only and released
  with the pages.

Both load the new artwork on demand. The Parent App's initial load stays under 260 KB.

## Testing

- **Functions (emulator):** each role for each callable; refused files (not a PNG, too large, too many pixels);
  blank principal's name; name changed, then changed back; replace and remove; an adviser gets the signature
  only with a printable pass; clients cannot read the document; no picture in audit rows.
- **Shared card:** the order and place of every part; no LRN; with and without a photo or signature; long names
  and long SHS sections; QR margin; four cards inside the printable area.
- **Picture clean-up:** transparent PNG, white paper, shaded paper, blue ink, blank picture, dark picture.
- **SIMS and Parent App:** failed font or signature issues nothing; Settings states; the snapshot is replaced.
- **In a browser, with made-up learners and a made-up signature:** SIMS and Parent App cards match each other
  and the artwork; every QR code on the sheet decodes; the PDF is A4.
- **By the user before release:** a sample A4 sheet with made-up learners.
- **By hand after release:** print at 100%, measure 79.3 × 134.8 mm, and scan a pass at the gate.

The real signature is never used in tests, samples, commits or pull requests.

## Release

Base each step on production, not `master`: start from the 2026-12-10 adviser pass printing record. Order:

1. Functions by name: the three new ones and `getApprovedTempPassesFn`.
2. SIMS, ported onto the live release tree.
3. Parent App.
4. An administrator uploads the signature in Settings.

Until step 4, passes print with the space to sign by hand. Between steps 2 and 3, the office prints the new
layout and advisers the old one; both work at the gate. No rules, index, Storage or kiosk change is expected.

## Known limits

- Anyone holding a printed pass or a saved PDF can copy the signature from it. Keeping it on the server stops
  public download, not copying from a pass.
- Removing the signature does not change passes already printed or saved.
- The new design uses more ink than the old one.

## Out of scope

Official ID cards, other documents that need a signature, a signature for each grade or coordinator, editing
the layout in SIMS, and reprinting passes already issued. Those keep working: QR codes do not change.
