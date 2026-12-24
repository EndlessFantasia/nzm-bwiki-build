# GitHub Actions integration

This builder is public, so the public main-site repository can call its reusable workflow without a secret. GitHub's reusable-workflow access table does not permit a public caller to call a private repository's reusable workflow ([official documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations#access-to-reusable-workflows)).

1. Commit and push the builder first.
2. Copy the adjacent `main-site-workflow.yml` template to `.github/workflows/bwiki-build.yml` of the main repository.
3. Replace both `BUILDER_COMMIT_SHA` markers with the **same full builder commit SHA**. The workflow file and actual builder checkout must be pinned together; reusable workflows' GitHub context belongs to the caller, not the builder.
4. Push the main change. Its `github.sha` is passed explicitly; the compile workflow fetches the public Git object by that SHA and verifies the resulting release provenance. The builder repository itself also supports direct manual validation and build-on-main-push.

The workflow uses only the ordinary read-only GitHub Actions token for checkout, no website auth. The source fetch is a public read with no credential persistence; the source snapshot is limited to the existing tracked-file allowlist, excludes refs/.env/cookies and installs lockfile-selected dependency versions. The hosted runner permits download on an empty package store with frozen lockfile, with install scripts disabled. Local compilation still defaults to offline dependency installation.

Artifacts appear under the Actions run for seven days. The pipeline compiles and validates, then uploads `dist` including its dry-run plan. It does not call a BWIKI API, apply a plan, publish a GitHub release, or push to any repository. Remote CI execution remains to be verified on GitHub.
