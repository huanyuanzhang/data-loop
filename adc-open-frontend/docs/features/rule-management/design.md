# Rule Management Design

> Technical implementation is documented in [README.md](README.md).

The page is a dense operations interface. Listing remains ProTable-owned because
the API supports pagination, filtering, and sorting; writes use React Query so
success feedback and cache invalidation stay close to mutation behavior.

The create workflow is intentionally short while configuration uses a stepped
form to group basic fields, rule attributes, and scheduling choices. The current
backend is demo-only, so the UI should not be treated as a complete production
authorization or approval model.
