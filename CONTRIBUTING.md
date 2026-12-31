# Help improve Polka

Try the demo, tell us where you got stuck, or propose a workflow your team would use. You can write in English, Russian or Simplified Chinese.

## Report a problem

Search existing issues, then choose the bug report form. Include your release tag, browser, installation profile and a short sequence using the built-in demo. Describe what you expected and what happened. For access problems or possible vulnerabilities, follow the [private reporting guide](SECURITY.md).

## Suggest a workflow

Describe one task and who has to do it. For example, “I plan the week on Friday and need to see unassigned tasks due before Monday.” Explain how you handle it now and what outcome you want.

## Protect your team

Use fictional names. Never include a real board, organization, host address, access token, configuration file, export or browser trace. Check screenshots for names, avatars, URLs and notifications before sharing.

## Code and licensing

The [license](LICENSE) permits private changes for personal and internal use. Please discuss proposed code or artwork in an issue before submitting anything. The project requires a separate written rights agreement before accepting contributions. Opening an issue grants no commercial rights to Polka. A pull request does not automatically transfer ownership.

For local verification, use a fresh copy. The integrated checks require Docker, Git, Python 3.11 or newer, and access to the registries and scanner updates.

```sh
python3 -B -m unittest discover -s tests/release
sh scripts/test/check.sh
```

To include browser tests, use `sh scripts/test/check.sh --e2e`. It also runs the base checks. Only share a redacted test summary.
