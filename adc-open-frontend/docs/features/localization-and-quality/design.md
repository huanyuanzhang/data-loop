# Localization And Quality Design

> Technical implementation is documented in [README.md](README.md).

The application supports eight locale roots, each composed from matching page,
menu, component, settings, and network namespaces. Shared layout controls such
as user actions, language selection, version display, footer, offline banner,
and error boundary remain reusable components rather than being reimplemented
in each page.

Quality is layered: Biome checks style and correctness, TypeScript checks type
soundness, Vitest covers unit behavior, and the Ant Design CLI identifies
component-specific problems.
