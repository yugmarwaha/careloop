#!/bin/sh
# Runs on the VM, as root, called by the `deploy` CI job after it copied this script and
# docker-compose.yml into the deploy user's home folder. It swaps in the images CI just
# pushed and restarts the stack in /srv/app, whose .env (POSTGRES_PASSWORD, MODEL_PROVIDER,
# OPENAI_API_KEY, SEED_PASSWORD) exists only on the VM.
#
# Usage: deploy-on-vm.sh <registry> <registry-user> <image-prefix> <tag>
# The registry password arrives on standard input, so it never appears in a command line.
# It is the job's own CI_REGISTRY_PASSWORD, which stops working when the job ends.
set -eu

registry=$1
registry_user=$2
export CI_REGISTRY_IMAGE="$3"
export IMAGE_TAG="$4"
# The VM serves plain HTTP on port 80. A Secure cookie would never come back over plain
# HTTP, so the session cookie drops that flag here (threat A10 in docs/threat-model.md).
export WEB_PORT=80
export SESSION_COOKIE_SECURE=false

mv docker-compose.yml /srv/app/docker-compose.yml
cd /srv/app

docker login "$registry" -u "$registry_user" --password-stdin
docker compose pull
docker logout "$registry"

# --wait returns once the API is healthy, which is after its migrations ran.
docker compose up --detach --no-build --wait --remove-orphans

# The synthetic users exist only if the VM's .env sets a seed password. The seed skips
# users that exist, so it is safe on every deploy.
if grep -q '^SEED_PASSWORD=.' .env; then
    docker compose exec -T api python -m app.seed
fi

docker image prune --all --force
