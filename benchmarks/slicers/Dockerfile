FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS base
ENV LANG=C.UTF-8 LC_ALL=C.UTF-8 HOME=/work XDG_CONFIG_HOME=/work/config OMP_NUM_THREADS=1

FROM base AS cura
RUN apt-get update && apt-get install -y --no-install-recommends cura-engine=1:5.0.0-5 time \
    && cd /tmp && apt-get download cura=5.0.0-6 \
    && dpkg-deb -x cura_*.deb /tmp/cura-resources \
    && mkdir -p /usr/local/share/cura \
    && cp -r /tmp/cura-resources/usr/share/cura/resources/definitions /tmp/cura-resources/usr/share/cura/resources/extruders /usr/local/share/cura/ \
    && cp /tmp/cura-resources/usr/share/doc/cura/copyright /usr/local/share/cura/copyright \
    && rm -rf /var/lib/apt/lists/* /tmp/cura*
ENV CURA_ENGINE_SEARCH_PATH=/usr/local/share/cura/definitions:/usr/local/share/cura/extruders:/bench/profiles
COPY profiles /bench/profiles
COPY slice.sh /bench/slice.sh

FROM base AS prusa
RUN --mount=type=cache,target=/var/cache/apt/archives,sharing=locked,id=csg-slicer-trixie-archives \
    mv /etc/apt/apt.conf.d/docker-clean /tmp/apt-docker-clean \
    && apt-get -o Acquire::Retries=5 update \
    && apt-get -o Acquire::Retries=5 -o Acquire::http::Timeout=120 install -y --no-install-recommends prusa-slicer=2.9.2+dfsg-1 time \
    && mv /tmp/apt-docker-clean /etc/apt/apt.conf.d/docker-clean \
    && rm -rf /var/lib/apt/lists/*
COPY profiles /bench/profiles
COPY slice.sh /bench/slice.sh
