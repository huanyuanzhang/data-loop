# Task 4 Report: 创建/编辑版本对话框 (VersionCreateDialog.vue)

## Status: DONE (with concern)

## Commit Hash
Not committed yet — awaiting parent instructions.

## Files Created
- `src/views/label/version/components/VersionCreateDialog.vue` (107 lines)

## Files Modified
- `src/api/label/version/index.ts` — added `updateVersion` export

## Verification Result
- `pnpm ts:check` passes: no new errors from created/modified files (all remaining errors are pre-existing in other modules)

## Component Details
- Name: `LabelVersionCreateDialog`
- Exposes `open(record?: VersionVO)` method
- Supports create mode (no record) and edit mode (with record)
- Form fields: versionCode (disabled in edit mode), versionName, description (textarea)
- Validation rules match brief spec exactly
- Emits `success` event on successful create/update for parent refresh
- Resets form on dialog close

## Concern
`updateVersion` was not present in `src/api/label/version/index.ts` (only `createVersion` was). Brief specified consuming it from there. Added the missing export as `updateVersion(id, data)` with a PUT to `/label/version/update?id=${id}`. Verify actual API endpoint matches.
