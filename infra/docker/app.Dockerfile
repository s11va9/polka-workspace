FROM node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 AS web-build
ENV COREPACK_HOME=/opt/corepack
RUN corepack enable && corepack prepare pnpm@10.34.6 --activate && mkdir -p /workspace && chown -R node:node /opt/corepack /workspace
WORKDIR /workspace
COPY --chown=node:node . .
USER node
RUN --mount=type=cache,target=/pnpm/store,uid=1000,gid=1000 pnpm install --frozen-lockfile --store-dir=/pnpm/store && pnpm build

FROM web-build AS keycloak-assets
RUN pnpm --filter @polka/web exec vite build --config vite.keycloak.config.ts

FROM quay.io/keycloak/keycloak:26.6.0@sha256:b0e5dbced1775de4d629f103c0a9cfc057decc62ce8d3cb1c54f8849a6c6eb62 AS keycloak-base

FROM python:3.13-slim@sha256:09a17cad02668ae61ece136b4fd36ac3849e14f670ebedb637ea3e15580525bc AS recovery-labels
COPY --from=keycloak-base /opt/keycloak/lib/lib/main/org.keycloak.keycloak-themes-26.6.0.jar /tmp/themes.jar
COPY infra/keycloak/localize_theme.py /tmp/localize_theme.py
RUN --network=none python3 -B /tmp/localize_theme.py /tmp/themes.jar /tmp/localized

FROM keycloak-base AS keycloak
COPY --chown=1000:0 infra/keycloak/themes/polka /opt/keycloak/themes/polka
COPY --from=recovery-labels --chown=1000:0 /tmp/localized/ /opt/keycloak/themes/polka/login/
COPY --from=keycloak-assets --chown=1000:0 /workspace/apps/web/dist-keycloak /opt/keycloak/themes/polka/login/resources/welcome

FROM web-build AS server-build
RUN VITE_DISABLE_CONCEPT=1 pnpm build
RUN pnpm exec tsc -p tsconfig.runtime.json && \
    cp --parents package.json pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json packages/*/package.json .runtime/ && \
    sed -i -E 's/\.tsx?"/.js"/g' .runtime/packages/*/package.json
WORKDIR /workspace/.runtime
RUN --mount=type=cache,target=/pnpm/store,uid=1000,gid=1000 pnpm --filter polka... --filter @polka/api... --filter @polka/worker... --filter @polka/collab... install --offline --prod --frozen-lockfile --store-dir=/pnpm/store

FROM node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 AS runtime
ENV NODE_ENV=production
WORKDIR /workspace
COPY --from=server-build /workspace/.runtime/ ./
COPY --from=server-build /workspace/apps/web/dist/ ./apps/web/dist/
COPY --from=web-build /workspace/packages/db/migrations/ ./packages/db/migrations/
USER node
CMD ["node", "apps/api/src/bootstrap.js"]

FROM web-build AS app
ENV NODE_ENV=production
CMD ["pnpm", "exec", "tsx", "apps/api/src/bootstrap.ts"]
