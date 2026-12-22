# Frontend Runtime Design

> Technical implementation is documented in [README.md](README.md).

The shell is a reusable enterprise application frame rather than a standalone
marketing site. It centralizes navigation, user context, language selection,
theme settings, and failure handling so individual pages focus on their own
workflows. The active route set intentionally keeps only the slim starter
surface: welcome, authenticated administration, rule management, login, and
exceptions.

The design assumes a backend-compatible `/api` surface and supports both local
mock data and a hosted demo worker. Production behavior must not rely on the
local mock server.
