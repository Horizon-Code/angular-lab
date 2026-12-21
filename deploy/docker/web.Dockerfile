# One image per front-end micro-frontend, built from its production bundle (npm run build).
# Build once, deploy many: nothing environment-specific is baked in. The runtime files
# (manifests, feature flags) are read from /etc/lab/runtime when a ConfigMap is mounted
# there, and from the bundle otherwise.
#
#   docker build -f deploy/docker/web.Dockerfile --build-arg APP=finance-banking -t lab/finance-banking:<tag> .
FROM nginxinc/nginx-unprivileged:1.31.7-alpine
ARG APP
# Security fixes released after the base image was built (found by the Trivy job).
USER root
RUN apk upgrade --no-cache
COPY deploy/docker/nginx-web.conf /etc/nginx/conf.d/default.conf
COPY dist/${APP}/browser /usr/share/nginx/html
EXPOSE 8080
# The base image already runs as nginx (uid 101); said here so nothing can change it silently.
USER 101
