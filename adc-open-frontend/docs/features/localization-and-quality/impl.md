# Localization And Quality Implementation

Each locale root in `src/locales/*.ts` combines seven matching namespace files.
Pages use `useIntl` or `FormattedMessage`; routes currently use literal Chinese
names, so they do not resolve through `menu.*` keys. `src/components/index.ts`
is the barrel for reusable runtime layout components.

Core commands are `npm run biome:lint`, `npm run tsc`, `npm run lint`, and
`npm test`. `vitest.config.ts` uses `happy-dom`, aliases Umi paths, and excludes
tests requiring Umi's separate runner. Run `npx antd lint ./src` whenever antd
component usage changes.

The current TypeScript command may fail before diagnostics in this local
environment because TypeScript Go cannot resolve its executable path; treat that
as an environment issue until a normal `tsc --noEmit` run is available.
