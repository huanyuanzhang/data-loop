This directory contains localized strings for languages supported by Lichtblick.

## Supported languages

| Language | Code   | Directory |
|----------|--------|-----------|
| English  | en     | `en/`     |
| 简体中文  | zh-CN  | `zh-CN/`  |

## Adding a new language

1. Create a new directory `<code>/` with the same file structure as `en/`.
2. Import and register in `index.ts`: `import * as xx from "./xx"` and add to `translations`.

To learn more about localization, see [CONTRIBUTING.md](../../../../CONTRIBUTING.md#localization).
