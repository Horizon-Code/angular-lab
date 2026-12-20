{{- define "lab.labels" -}}
app.kubernetes.io/part-of: angular-lab
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{/* Manifest of a host: products with an entry under {publicUrl}/remotes/<name>/ when deployed. */}}
{{- define "lab.manifest" -}}
{{- $root := index . 0 -}}
{{- $products := index . 1 -}}
{{- $deployed := index . 2 -}}
{{- $remotes := dict -}}
{{- range $name, $p := $products -}}
{{- $entry := deepCopy $p -}}
{{- if has $name $deployed -}}
{{- $_ := set $entry "entry" (printf "%s/remotes/%s/remoteEntry.json" (trimSuffix "/" $root.Values.publicUrl) $name) -}}
{{- end -}}
{{- $_ := set $remotes $name $entry -}}
{{- end -}}
{{- dict "remotes" $remotes | toPrettyJson -}}
{{- end -}}

{{- define "lab.webSecurity" -}}
securityContext:
  runAsNonRoot: true
  runAsUser: 101
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: { drop: [ALL] }
  seccompProfile: { type: RuntimeDefault }
{{- end -}}

{{- define "lab.edgeConf" -}}
# The browser's port (4200 behind a port-forward), not nginx's own 8080. Without it finance-bff
# (forward-headers-strategy native) assumes 80 and builds a redirect URI the provider refuses.
map $http_host $lab_forwarded_port {
  ~:(?<port>[0-9]+)$ $port;
  default            80;
}

server {
  listen 8080;
  server_tokens off;
  client_max_body_size 1m;
  proxy_buffer_size 16k;
  proxy_buffers 8 16k;

  # The apps build absolute URLs (OIDC redirects, Keycloak pages) from the browser's host.
  proxy_set_header Host $http_host;
  proxy_set_header X-Forwarded-Host $http_host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-Port $lab_forwarded_port;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;

  location = /healthz {
    access_log off;
    default_type text/plain;
    return 200 "ok\n";
  }

  # Each micro-frontend under its own path; the prefix is stripped before it reaches it.
  location /remotes/finance-shell/ {
    proxy_pass http://finance-shell:8080/;
  }
  location /remotes/finance-banking/ {
    proxy_pass http://finance-banking:8080/;
  }

  location /api/finance/ {
    proxy_pass http://finance-bff:8080;
    proxy_read_timeout 60s;
  }
  {{- if .Values.keycloak.enabled }}

  location /auth/ {
    proxy_pass http://keycloak:8180;
  }
  {{- end }}

  location / {
    proxy_pass http://shell:8080;
  }
}
{{- end -}}
