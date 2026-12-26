#!/bin/sh
# Run from the repository root. The ordinary build needs no registry access.
set -eu
if [ "${GITLAB_CI:-}" != true ] || [ "${CARELOOP_REGISTRY_CACHE:-}" != true ]; then
    exec docker compose build api web
fi

# Enable only after restricting writes to the project's ci-cache repository.
# A smoke job may read previous layers but never publishes unverified code.
cache="$CI_REGISTRY_IMAGE/ci-cache"
if [ "$CI_JOB_NAME" = smoke-test ]; then
    echo "$CI_REGISTRY_PASSWORD" | docker login "$CI_REGISTRY" -u "$CI_REGISTRY_USER" --password-stdin
fi

# The stock Docker-in-Docker driver cannot export all intermediate stages.
# Keep the shared runner's Docker Hub mirror for the isolated builder too.
config=$(mktemp)
printf '[registry."docker.io"]\n  mirrors = ["mirror.gcr.io"]\n' > "$config"
docker buildx create --name careloop --driver docker-container \
    --buildkitd-config "$config"
set -- --set "api.cache-from=type=registry,ref=$cache:api" \
       --set "web.cache-from=type=registry,ref=$cache:web"
if [ "$CI_JOB_NAME" = build-images ] && [ "${CI_COMMIT_REF_PROTECTED:-}" = true ]; then
    set -- "$@" --set "api.cache-to=type=registry,ref=$cache:api,mode=max" \
                --set "web.cache-to=type=registry,ref=$cache:web,mode=max"
fi
exec docker buildx bake --builder careloop -f docker-compose.yml --load "$@" api web
