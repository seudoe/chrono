// Conventional Commits (prompt 01 §4). Scope = package or app folder when the change is local
// to one, e.g. `feat(core): ...`, `fix(desktop): ...`, `chore(repo): ...`.
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'body-max-line-length': [0],
  },
};
