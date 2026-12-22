# Rule Management Implementation

`src/pages/table-list/index.tsx` provides `ProTable` columns, selection state,
a detail drawer, and a bulk-delete action. `CreateForm.tsx` sends a form payload
through generated `addRule`; `UpdateForm.tsx` wraps a `StepsForm` in an Ant
Design modal and calls `updateRule`. Each successful mutation invalidates
`['rule']` and reloads the table action.

The generated client models all mutations as `POST /api/rule` with a `method`
field. `mock/listTableList.ts` mutates in-memory local data. The Cloudflare
worker's `routes/table.ts` implements compatible pagination and input parsing,
but its create/update handlers return fixture-style results and do not persist.

Keep the UI and both demo implementations aligned whenever this contract changes.
