# Style

Keep it simple. Keep it short.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org):

```
type(scope): short summary
```

- Types: `feat`, `fix`, `refactor`, `perf`, `docs`, `style`, `test`, `build`, `chore`.
- Scope is optional: the package or area, e.g. `rhymes`, `web`, `site`.
- Summary: imperative, lower case, no period, under ~60 characters.
- Body only when the why isn't obvious. Wrap at 72.
- One change per commit.

```
feat(rhymes): add near rhymes
fix(site): keep saved words after sign-out
docs: add style guide
```

## Code

- Small functions, few files, no needless abstraction.
- Short, plain names. No comments that repeat the code.
- A comment says why, or what a function does, starting with its name.
- Delete dead code; don't comment it out.
- No new dependency unless it clearly earns its place.
- Rust: `cargo fmt`, run `make check` and `make test` before pushing.
- JS and TS: tabs, double quotes, semicolons, ES modules. The workers and the
  build tool `sana` are TS, which needs Node 22.18 or newer to run.
- `make run` starts the site. `make live` tests it. If the engine should answer
  otherwise now, run `make answers`.

## Writing

- Plain words, short sentences, active voice.
- Say what it does, not how great it is.
