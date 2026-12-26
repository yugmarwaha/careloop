#!/bin/sh
# Runs on the VM, as root, called by the `deploy` CI job after it copied this script and
# Compose files into the deploy user's home folder. It swaps in the images CI just
# pushed and restarts the stack in /srv/app, whose .env (POSTGRES_PASSWORD, MODEL_PROVIDER,
# OPENAI_API_KEY, SEED_PASSWORD) exists only on the VM.
#
# Usage: deploy-on-vm.sh <registry> <registry-user> <image-prefix> <tag> <hostname>
# The registry password arrives on standard input, so it never appears in a command line.
# It is the job's own CI_REGISTRY_PASSWORD, which stops working when the job ends.
set -eu

registry=$1
registry_user=$2
export CI_REGISTRY_IMAGE="$3"
export IMAGE_TAG="$4"
export SITE_HOST="${5:?Missing DNS hostname}"
export COMPOSE_FILE=docker-compose.yml:docker-compose.https.yml

# Keep the inode mounted by a running gateway across deployments.
cat Caddyfile > /srv/app/Caddyfile
mv docker-compose.yml docker-compose.https.yml /srv/app/
cd /srv/app
docker compose config --quiet

docker login "$registry" -u "$registry_user" --password-stdin
docker compose pull
docker logout "$registry"

# --wait returns once the API is healthy, which is after its migrations ran.
docker compose up --detach --no-build --wait --remove-orphans

# A bind-mounted Caddyfile can change without Compose recreating its container.
docker compose exec -T gateway caddy reload --config /etc/caddy/Caddyfile

# The synthetic users exist only if the VM's .env sets a seed password. The seed skips
# users that exist, so it is safe on every deploy.
if grep -q '^SEED_PASSWORD=.' .env; then
    docker compose exec -T api python -m app.seed
fi

docker image prune --all --force
