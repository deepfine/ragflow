# Auto Ingest E2E profile

Create `test/playwright/auto_ingest/.env` from `.env.example` and keep the
dedicated RAGFlow account credentials plus a test-only model-provider key in
that local file. It is ignored by Git.

## Storage location: outside the worktree

The real `.env` does **not** live inside this git worktree. It lives at:

```
/Users/hcy/Workspace/ragflow-test/auto_ingest/.env
```

`/Users/hcy/Workspace/ragflow` (this checkout) is a git worktree; anything
stored inside it disappears when the worktree is removed (`git worktree
remove`). `ragflow-test/` sits next to it under the shared parent
(`/Users/hcy/Workspace/`), outside every worktree, so the credentials
survive worktree add/remove cycles.

`test/playwright/auto_ingest/.env` in *this* worktree is a symlink to that
file. If you're setting up a **new** worktree for this repo, don't recreate
the profile -- point at the existing one instead:

```bash
ln -s /Users/hcy/Workspace/ragflow-test/auto_ingest/.env \
  <new-worktree>/test/playwright/auto_ingest/.env
```

(A plain `cp` works too if you want an independent copy, but then it won't
pick up rotations made from another worktree.)

The profile requires one chat model and one embedding model. The E2E bootstrap
uses this profile to log in, create its temporary dataset, and exercise Auto
Ingest. `tools/scripts/setup_auto_ingest_e2e_profile.py` can copy explicitly
approved source-tenant defaults into the dedicated test account without writing
the copied API key to this file.

Use a scoped test key. Do not copy a personal provider key from another
RAGFlow tenant into this account.

## Keep this one account -- do not recreate it

The account in `.env` is pinned as the target of the standalone Manual RAG
Ingest service's `MVP_RAGFLOW_API_KEY` (a sibling project, not in this repo;
its `ingest` container is typically named `manual-rag-ingest-ingest-1`).
Auto Ingest's final `/sync` stage calls that service, which resolves the
target dataset by name through its own configured API key -- it can only see
datasets owned by the tenant that issued that key. If the Auto Ingest E2E
account is swapped for a freshly created tenant without also rotating that
service's API key, every task will fail at the sync stage with
`"RAGFlow dataset not found: <name>"`.

If this account's password is lost, reset it in place (see
`tools/scripts/setup_auto_ingest_e2e_profile.py::hash_login_password` for the
exact hashing the login route expects) rather than creating a new account.
Only rotate the Manual RAG Ingest service's API key deliberately, and update
both sides together.
