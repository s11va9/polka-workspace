# Release notes

## v0.1.0-beta.1

Polka brings a team's tasks, deadlines and documents together on a server you control. This beta is for evaluation and internal pilots. The interface and getting-started guides are available in English, Russian and Simplified Chinese. Polka follows browser preferences until you choose a language in your own profile. Project content stays in its original language.

### Try it with two people

1. Start the local demo with `sh scripts/dev/bootstrap.sh`. Open http://localhost:4173 and sign in as `alice`. The generated demo password is in `POLKA_DEMO_PASSWORD` in the local `.env` file.
2. Open **Polka launch** and assign **Test collaboration** to **Bob**. Give the task a due date. For a new demo in Russian or Simplified Chinese, follow the localized README before the first run.
3. Sign in as `bob` in another browser profile. Find the task in **My work**, choose **Show on board** and check its date in **Calendar**.

### What's included

- Kanban boards, a searchable list, a deadline calendar and a Gantt chart with task dependencies.
- Personal work queues, project membership, team rosters, time tracking and shared documents.
- A separate single-server installation with HTTPS, Keycloak and no demo accounts.
- Browser language detection and a per-account choice in **My profile → Interface language**. New projects, boards and built-in document templates start in the creator’s language. Existing content keeps its original wording.
- Localized invitations, notification emails, Keycloak account messages and on-call alerts. CSV, JSON and Markdown exports offer a separate file language.
- Guides for installation, Active Directory, operations and disaster recovery in [English](docs/guides/index.md), [Русский](docs/guides/index.ru.md) and [简体中文](docs/guides/index.zh-CN.md).

### Before using real data

When upgrading an existing installation, update the API, web app, worker and Keycloak theme together. The server updater runs `0052_profile_language.sql` and `0053_delivery_language.sql`. It enables all three languages for login and account emails. Profiles without a manual language choice follow the browser. Existing downloads are preserved.

Use a clean server directory and follow the server guide. Verify access for a second account, certificate trust, mail delivery, file scanning with fresh definitions and restore from an off-host backup. This release does not establish a high-availability or capacity guarantee.

### Download and terms

Download `polka-source.tar.gz` and `polka-source.tar.gz.sha256`. From the directory containing both files, run `sha256sum -c polka-source.tar.gz.sha256`. Extract the archive into an empty directory and follow the README in `polka/`.

The Polka Internal Use License 1.0 permits free personal and internal company use, including private modifications. Monetizing Polka or its derivatives requires separate written permission from the rights holder.
