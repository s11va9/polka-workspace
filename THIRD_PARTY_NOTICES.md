# Third-party notices

The [Polka Internal Use License](LICENSE) covers Polka's own materials. It does not replace licenses for third-party code, services, tools or assets. Retain the applicable notices and check each component's requirements for your deployment or distribution.

## Included in these sources

The UI includes adapted shadcn/ui components. See [component provenance](packages/ui/SHADCN.md) and the [retained MIT license](packages/ui/SHADCN-LICENSE.txt).

The repository cover is an original AI-generated illustration of Polka. It does not depict a customer installation. Codex is credited for technical assistance. These credits do not imply endorsement or transfer any third-party rights.

## Installed or built separately

The release archive contains source and build instructions. It contains no dependency cache, compiled service images or prebuilt MinIO binaries.

| Component           | Origin and license information                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------- |
| JavaScript packages | [Dependency lock](pnpm-lock.yaml) and each package's license files in the installed tree                      |
| Node.js             | [Node.js license and notices](https://github.com/nodejs/node/blob/main/LICENSE)                               |
| PostgreSQL          | [PostgreSQL License](https://www.postgresql.org/about/licence/)                                               |
| Keycloak            | [Apache License 2.0](https://github.com/keycloak/keycloak/blob/main/LICENSE.txt)                              |
| Python (build only) | [Python Software Foundation License](https://docs.python.org/3/license.html)                                  |
| Caddy               | [Apache License 2.0](https://github.com/caddyserver/caddy/blob/master/LICENSE)                                |
| MinIO server        | [Pinned source and GNU AGPL v3](https://github.com/minio/minio/tree/9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a) |
| MinIO Client (mc)   | [Pinned source and GNU AGPL v3](https://github.com/minio/mc/tree/7394ce0dd2a80935aded936b09fa12cbb3cb8096)    |
| ClamAV              | [Upstream licenses and notices](https://github.com/Cisco-Talos/clamav/blob/main/COPYING.txt)                  |

The [theme build](infra/keycloak/localize_theme.py) adapts the authenticator and recovery code templates from the pinned Keycloak image (Apache License 2.0). The generated templates carry a change notice. They use the selected language for accessibility labels, the date, filename and print title.

The [storage build](infra/docker/minio.Dockerfile) keeps the upstream license texts in the images. Polka communicates with the object store through its network interface. The provisioning script runs the separately built MinIO Client as a command-line process. No MinIO administration library is linked into the Polka installer.

To inspect the Node dependency metadata for your installed platform, run `node scripts/dependencies/inventory.mjs` after installing the locked workspace dependencies. Keep the generated inventory private for review. It does not cover operating system packages, Go modules, container layers or license obligations for modified dependencies. Review those separately before distributing images.
