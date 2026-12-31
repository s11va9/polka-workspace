FROM golang:1.26-bookworm@sha256:dc9ad6c05acc7a88e5b71bde60a5fe3bd4b9f0db209011711b464107438a8107 AS build
ARG MINIO_COMMIT=9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a
WORKDIR /src
RUN git init && git remote add origin https://github.com/minio/minio.git && git fetch --depth=1 origin ${MINIO_COMMIT} && git checkout --detach FETCH_HEAD && test "$(git rev-parse HEAD)" = "${MINIO_COMMIT}"
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go build -trimpath -ldflags='-s -w -X github.com/minio/minio/cmd.Version=2025-10-15T17:29:55Z -X github.com/minio/minio/cmd.ReleaseTag=RELEASE.2025-10-15T17-29-55Z -X github.com/minio/minio/cmd.CommitID=9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a -X github.com/minio/minio/cmd.ShortCommitID=9e49d5e7a648' -o /out/minio .
# Build the stock MinIO CLI independently. Polka calls its command interface.
FROM golang:1.26-bookworm@sha256:dc9ad6c05acc7a88e5b71bde60a5fe3bd4b9f0db209011711b464107438a8107 AS client-build
ARG MC_REV=v0.0.0-20250813083541-7394ce0dd2a8
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build CGO_ENABLED=0 go install -trimpath "github.com/minio/mc@${MC_REV}" && cp "/go/pkg/mod/github.com/minio/mc@${MC_REV}/LICENSE" /mc-LICENSE
FROM node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 AS provision
COPY --from=client-build /go/bin/mc /usr/local/bin/mc
COPY --from=client-build /mc-LICENSE /licenses/MC-AGPL-3.0.txt
COPY infra/server/storage.mjs infra/server/storage-policy.json /opt/polka/
USER node
ENTRYPOINT ["node", "/opt/polka/storage.mjs"]

FROM node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
LABEL org.opencontainers.image.source=https://github.com/minio/minio org.opencontainers.image.revision=9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a org.opencontainers.image.version=RELEASE.2025-10-15T17-29-55Z org.opencontainers.image.licenses=AGPL-3.0
COPY --from=build /out/minio /usr/local/bin/minio
COPY --from=build /src/LICENSE /licenses/MINIO-AGPL-3.0.txt
RUN mkdir -p /data && chown node:node /data
USER node
ENTRYPOINT ["minio"]
CMD ["server", "/data", "--console-address", ":9001"]
