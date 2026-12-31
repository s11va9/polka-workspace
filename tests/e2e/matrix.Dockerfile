ARG APP_IMAGE=polka/app:check
FROM ${APP_IMAGE}
USER root
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
RUN pnpm exec playwright install --with-deps chromium firefox webkit
USER node
