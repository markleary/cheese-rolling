# Repository guidelines

## Pull requests and GitHub Pages

- Make all updates on a branch and open a pull request targeting `main`. Do not push directly to `main`.
- Wait for the pull request tests and build to pass before merging.
- Let [the Pages workflow](.github/workflows/pages.yml) deploy to [GitHub Pages](https://markleary.github.io/cheese-rolling/) automatically. Merging a pull request triggers the workflow through the push to `main`. No manual deployment is needed.
