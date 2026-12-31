# shadcn/ui in ПОЛКА

Manual integration of the official base-nova registry, fetched 2026-10-08. Upstream MIT license is retained in SHADCN-LICENSE.txt. Components are copied source that we own and maintain; no hosted service or paid subscription is used.

| Source                                               | SHA-256 of downloaded registry JSON                              |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| https://ui.shadcn.com/r/styles/base-nova/button.json | 9ba7e870178813f0552b818a913a2792fb500c779e36395740b4973e3025d427 |
| https://ui.shadcn.com/r/styles/base-nova/dialog.json | 40fc321d25eb9590d07db54b00d9bc1a74274a549aa06d5915a34ba302ed8b94 |
| https://ui.shadcn.com/r/styles/base-nova/input.json  | bbad1bba130ac9750a61844eeb8f043e8a710846e07689fa85398b80a46c2741 |

Local adaptations: cn from clsx + tailwind-merge, package imports, lucide X instead of registry icon placeholder, Russian close labels and explicit portal container. Registry behavior remains Base UI Button/Input/Dialog. components.json records registry configuration; source was installed manually rather than by a scaffold generator.

Public entry: @polka/ui/shadcn. Legacy @polka/ui Button/EmptyState remain separate, so shadcn is lazy-loaded with the concept. Tailwind v4 uses theme/utilities without preflight, preserving the existing S00 reset. Other native controls are not claimed to have been migrated.

| New direct dependency    | Version | License from npm metadata |
| ------------------------ | ------- | ------------------------- |
| @base-ui/react           | 1.8.0   | MIT                       |
| tailwindcss              | 4.3.3   | MIT                       |
| @tailwindcss/vite        | 4.3.3   | MIT                       |
| class-variance-authority | 0.7.1   | Apache-2.0                |
| clsx                     | 2.1.1   | MIT                       |
| tailwind-merge           | 3.7.0   | MIT                       |
| tw-animate-css           | 1.4.0   | MIT                       |

Versions and integrity are pinned in the pnpm catalog/lockfile. Full transitive SBOM/release security review remains F-089; this inventory does not assert that it has been completed.

Sources: https://ui.shadcn.com/docs/installation/manual and https://ui.shadcn.com/docs/monorepo.

Owner follow-up: DropdownMenu uses a subset of the official base-nova registry (Root/Trigger/Content/Group/Label/Item/RadioGroup/RadioItem/Separator). Check replaces the registry icon placeholder; portal container preserves concept theme. No new dependency. Source: https://ui.shadcn.com/r/styles/base-nova/dropdown-menu.json, SHA-256 `335c59dba30145f434a9cc9ccb0438a3c5e2afe857fc11b029de1ecb415224d7`. Hover uses Base UI Trigger openOnHover/delay/closeDelay, click and keyboard remain available.

Portal adaptations: pass the root RefObject to resolve the theme container on first open; display:contents keeps the noninteractive wrapper out of the application grid. Concept E2E checks opaque menu background and stable sidebar height for menu/dialog.
