FROM ubuntu:22.04
ARG DEBIAN_FRONTEND=noninteractive
ARG NODE_VERSION=24.18.1
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl xz-utils build-essential python3 pkg-config file wget \
    libwebkit2gtk-4.1-dev libgtk-3-dev libxdo-dev libssl-dev \
    libayatana-appindicator3-dev librsvg2-dev patchelf libfuse2 rpm \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSLO "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
    && curl -fsSLO "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" \
    && grep " node-v${NODE_VERSION}-linux-x64.tar.xz$" SHASUMS256.txt | sha256sum -c - \
    && tar -xJf "node-v${NODE_VERSION}-linux-x64.tar.xz" -C /usr/local --strip-components=1 \
    && rm "node-v${NODE_VERSION}-linux-x64.tar.xz" SHASUMS256.txt
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs -o /tmp/rustup.sh \
    && sh /tmp/rustup.sh -y --profile minimal && rm /tmp/rustup.sh
ENV PATH="/root/.cargo/bin:${PATH}"
ENV APPIMAGE_EXTRACT_AND_RUN=1
WORKDIR /build
