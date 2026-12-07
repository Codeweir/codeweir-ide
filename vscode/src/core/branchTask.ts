/**
 * The task a branch name refers to.
 *
 * The console's rule for linking a merge request to a task, verbatim: `#482`,
 * `nx-482`, `feature-482` or `task-482`, not glued to a preceding letter or
 * digit; plus the plugins' own `codeweir/482-…`. The leftmost match with an id
 * above zero wins. The same rule as the IntelliJ plugin's BranchTask.kt.
 */
const RULE = /(?:^|[^a-z0-9])(?:(?:#|nx-|feature-|task-)(\d{1,9})\b|codeweir\/(\d{1,9})-)/gi;

export function branchTaskId(branch: string | undefined | null): number | undefined {
  if (branch == null || branch.trim() === '') return undefined;
  for (const m of branch.matchAll(RULE)) {
    const id = Number.parseInt(m[1] ?? m[2] ?? '', 10);
    if (Number.isFinite(id) && id > 0) return id;
  }
  return undefined;
}
