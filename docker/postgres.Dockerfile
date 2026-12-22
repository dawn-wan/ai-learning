# 本机访问不了 Docker Hub，所以用 Docker 官方镜像在 AWS 上的副本；能访问时可改 BASE。
ARG BASE=public.ecr.aws/docker/library/postgres:17-bookworm
FROM ${BASE}
RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-17-pgvector \
  && rm -rf /var/lib/apt/lists/*
