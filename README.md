<p align="center">
  <strong>English</strong> &nbsp;·&nbsp; <a href="README.ru.md">Русский</a> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="docs/brand/polka.en.jpg" width="100%" alt="Polka beside a Kanban board, a calendar and a Gantt chart">
</p>

<h1 align="center">Polka · A self-hosted team planner</h1>

<p align="center">Move a deadline on the calendar. The board, list and Gantt chart update together.<br>Your team shares one task card on your own server.</p>

<p align="center">
  <a href="CHANGELOG.md"><img src="docs/brand/release.svg" height="28" alt="v0.1.0-beta.1"></a>
  <a href="#demo"><img src="docs/brand/compose.svg" height="28" alt="Docker Compose"></a>
  <a href="#tour"><img src="docs/brand/interface.svg" height="28" alt="English, Russian and Simplified Chinese"></a>
  <a href="LICENSE"><img src="docs/brand/license.svg" height="28" alt="Internal use license"></a>
  <a href="https://github.com/s11va9/polka-workspace/stargazers"><img src="https://img.shields.io/github/stars/s11va9/polka-workspace?style=flat&amp;logo=github&amp;logoColor=fffaf0&amp;label=Stars&amp;labelColor=263e42&amp;color=95601b" height="28" alt="Stars · GitHub"></a>
  <a href="https://github.com/s11va9/polka-workspace/releases"><img src="https://img.shields.io/badge/dynamic/xml?url=https%3A%2F%2Fimg.shields.io%2Fgithub%2Fdownloads%2Fs11va9%2Fpolka-workspace%2Fpolka-source.tar.gz.svg%3FdisplayAssetName%3Dfalse%26label%3Dx&amp;query=concat(substring(%270%27%2C1%2Cnumber(/*/%40aria-label%3D%27x%3A%20no%20releases%20found%27))%2Csubstring-after(/*%5Bnot(%40aria-label%3D%27x%3A%20no%20releases%20found%27)%5D/%40aria-label%2C%27x%3A%20%27))&amp;label=Downloads&amp;labelColor=263e42&amp;color=187758&amp;style=flat" height="28" alt="Downloads · polka-source.tar.gz"></a>
</p>

<p align="center">
  <a href="#demo"><strong>Run the demo</strong></a> &nbsp;·&nbsp; <a href="docs/guides/pulse.md">Screenshots</a> &nbsp;·&nbsp; <a href="docs/guides/server.md">Deploy for your team</a> &nbsp;·&nbsp; <a href="docs/guides/index.md">Documentation</a> &nbsp;·&nbsp; <a href="CHANGELOG.md">Release notes</a>
</p>

> **Beta 1 · For internal pilots**  
> Try the demo with two accounts or start with an empty server. Polka uses the first supported language in your browser preferences and falls back to English. Choose English, Russian or Simplified Chinese in **My profile → Interface language**. Your choice follows you across devices. Select **Browser default** to switch back.

<a name="demo"></a>

## Run the demo

Use a fresh directory on Linux with Docker Engine and the Compose plugin. You need access to the system Docker socket and the internet for the first build. Run this from the extracted source directory.

```sh
POLKA_DEMO_LANGUAGE=en sh scripts/dev/bootstrap.sh
```

The first run sets the language of the sample project. Restarting keeps existing names and tasks. You can change the interface language independently.

Open [localhost:4173](http://localhost:4173) and sign in as **`alice`**. Find `POLKA_DEMO_PASSWORD` in the local `.env` file. Keep that file private. The demo uses sample data and shared credentials. Keep it on your computer.

<details>
<summary><strong>Check the environment, inspect services or stop the demo</strong></summary>

```sh
# Check prerequisites without starting services
sh scripts/dev/bootstrap.sh --check

# See which services are ready
sh scripts/compose.sh ps

# Stop the demo and retain its data
sh scripts/compose.sh stop
```

Run the bootstrap command again to resume. If sign-in fails, check that the address is `http://localhost:4173`. Check the [installation guide](docs/guides/server.md) before switching to a shared server.

</details>

<a name="tour"></a>

## Try a handoff

1. In **Polka launch**, open **Test collaboration**, assign it to **Bob** and set a due date for tomorrow.
2. In a separate browser profile, sign in as **`bob`** with the same demo password. Open **My work** and choose **Show on board**. Polka highlights the card.
3. Open **Calendar** and go to tomorrow’s date. Move the deadline to another day. Return to the card as Alice and check the new date.

| When you need to… | Open |
| --- | --- |
| See work assigned to you across projects | **My work** |
| Move a card or look up a task by number | **Board** or **List** |
| Spot deadlines and follow task dependencies | **Calendar** or **Gantt** |
| Compare estimates with recorded work | **Time** |
| Edit project notes together | **Documents** |

## Run a team pilot

Use a **separate, clean installation**. The single-server profile provides HTTPS and Keycloak without demo accounts. Create the first administrator and verify another member's permissions. Test mail, attachment scanning and a restore from a backup stored off the server before adding real data.

[System guide](docs/guides/index.md) · [Server setup](docs/guides/server.md) · [Active Directory](docs/guides/directory.md) · [Email, backups and updates](docs/guides/operations.md)

## License and feedback

**Free for personal and internal company use**, including private modifications. Businesses can use Polka to manage their own work. The [internal use license (version 1.0)](LICENSE) reserves monetization to the rights holder. Selling forks, offering a hosted service, redistributing the product and charging for Polka-specific services require separate written permission. Third-party components keep their [own terms](THIRD_PARTY_NOTICES.md).

[Suggest an improvement](CONTRIBUTING.md) · [Report a security issue privately](SECURITY.md) · [Build a source package](docs/runbooks/source-release.md)

**Co-creator** · [Codex](https://openai.com/codex/), OpenAI’s coding agent, contributed to implementation, testing and documentation.
