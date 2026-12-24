# Repository guidelines

## Pull requests and GitHub Pages

- Make all updates on a branch and open a pull request targeting `main`. Do not push directly to `main`.
- Before merging, wait for Codex to review the latest commit. Address every finding and resolve the related review threads. If a new commit does not trigger another review automatically, request one with `@codex review`.
- Wait for the pull request tests and build to pass before merging.
- Let [the Pages workflow](.github/workflows/pages.yml) deploy to [GitHub Pages](https://markleary.github.io/cheese-rolling/) automatically. Merging a pull request triggers the workflow through the push to `main`. No manual deployment is needed.
