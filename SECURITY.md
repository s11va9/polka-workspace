# Reporting a security issue

Report privately. Never post credentials, private URLs, a real organization's name, personal data or production files in a public issue or pull request.

1. For a hosted copy of Polka, contact the operator through its internal security channel.
2. For an issue in Polka itself, open **Security → Report a vulnerability** on the project's GitHub repository when private reporting is enabled.
3. If a private channel is unavailable, ask the maintainer to enable private reporting. Omit the technical details until a private channel exists.

Include the release tag, affected component, expected behavior, observed impact and a minimal example using invented accounts. Redact request headers, cookies, tokens, hostnames, file paths and identifying details. Use a disposable installation.

## Scope of this beta

Reports should target the latest beta and specify whether the issue affects the local demo or the server profile. The demo has shared test credentials and is for loopback use only. An internal pilot needs its own directory, identity configuration, backup and recovery plan. Do not pass your installation's `.env`, `.local/`, database or volumes to a maintainer.
