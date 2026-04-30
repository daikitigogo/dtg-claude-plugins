FROM ubuntu:noble

ARG NODE_MAJOR=24
ARG PNPM_VERSION=10.30.3

ENV DEBIAN_FRONTEND=noninteractive

# OS packages + gh CLI
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       bats ca-certificates curl gnupg git jq openssh-client sudo \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
       | dd of=/usr/share/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
       | tee /etc/apt/sources.list.d/github-cli.list > /dev/null \
    && apt-get update && apt-get install -y gh \
    && rm -rf /var/lib/apt/lists/*

# Node.js
RUN curl -fsSL https://deb.nodesource.com/setup_${NODE_MAJOR}.x | bash - \
    && apt-get install -y nodejs \
    && rm -rf /var/lib/apt/lists/*

# ubuntu user + passwordless sudo
RUN groupadd -g 1000 ubuntu 2>/dev/null || true \
    && useradd -m -u 1000 -g 1000 -s /bin/bash ubuntu 2>/dev/null || true \
    && echo "ubuntu ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/ubuntu

# GitHub SSH host key
RUN mkdir -p /home/ubuntu/.ssh \
    && ssh-keyscan github.com >> /home/ubuntu/.ssh/known_hosts 2>/dev/null \
    && chown -R ubuntu:ubuntu /home/ubuntu/.ssh \
    && chmod 700 /home/ubuntu/.ssh \
    && chmod 644 /home/ubuntu/.ssh/known_hosts

# pnpm
RUN npm install -g pnpm@${PNPM_VERSION}

# Claude Code
USER ubuntu
RUN curl -fsSL https://claude.ai/install.sh | bash
USER root
ENV PATH="/home/ubuntu/.local/bin:${PATH}"

WORKDIR /workspace
