# The lab's public demo on Azure Container Apps (plan phase 10). Everything scales to zero.
# The database is Neon's free plan (outside Azure): its connection details live in Key Vault.
locals {
  tags = { project = "angular-lab", env = "public", managed_by = "terraform" }
  web_apps = {
    "shell"           = { image = var.images.shell, runtime = { "federation.manifest.json" = local.shell_manifest } }
    "finance-shell"   = { image = var.images.finance_shell, runtime = { "finance.manifest.json" = local.finance_manifest } }
    "finance-banking" = { image = var.images.finance_banking, runtime = { "features.json" = jsonencode(var.features) } }
  }
  # Remote entries are paths on the same origin (the edge), so the manifests need no domain.
  shell_manifest = jsonencode({ remotes = {
    "finance-shell" = { entry = "/remotes/finance-shell/remoteEntry.json", path = "finance", label = "Finance", order = 1,
    summary = "Banking and crypto journeys: buy and sell, orders, accounts.", items = ["Banking", "Crypto (soon)"] }
    "health-shell" = { path = "health", label = "Health", order = 2,
    summary = "A sibling industry with its own products, added without touching Finance.", items = ["Appointments", "Prescriptions"] }
  } })
  finance_manifest = jsonencode({ remotes = {
    "finance-banking" = { entry = "/remotes/finance-banking/remoteEntry.json", path = "banking", label = "Banking", order = 1,
    summary = "Buy and sell equities and ETFs; follow, modify and cancel your orders." }
    "finance-crypto" = { path = "crypto", label = "Crypto", order = 2, summary = "Buy and sell crypto assets." }
  } })
  entra = "https://login.microsoftonline.com/${var.oidc.tenant_id}"
  # The colour whose revision this apply creates (or keeps): see var.bff.
  bff_deploy = var.bff.deploy == "blue" ? var.bff.blue : var.bff.green
}

data "azurerm_client_config" "current" {}

resource "azurerm_resource_group" "this" {
  name     = "rg-${var.name}-public"
  location = var.location
  tags     = local.tags
}

# One budget for the whole subscription lives with the public demo, which is never destroyed.
module "budget" {
  source          = "../modules/budget"
  name            = "budget-${var.name}"
  subscription_id = "/subscriptions/${data.azurerm_client_config.current.subscription_id}"
  amount          = var.budget.amount
  start_date      = var.budget.start_date
  contact_emails  = var.budget.contact_emails
}

# Logs: short retention and a daily cap, so they cost cents.
resource "azurerm_log_analytics_workspace" "this" {
  name                = "log-${var.name}-public"
  location            = var.location
  resource_group_name = azurerm_resource_group.this.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
  daily_quota_gb      = 0.1
  tags                = local.tags
}

# The apps live in a virtual network (free) so that Key Vault can refuse everyone else: the
# subnet reaches it through a service endpoint (free), which the vault's firewall allows.
# Rubén chose this over a private endpoint (~7-8 EUR/month) on 21 Dec 2026.
resource "azurerm_virtual_network" "this" {
  name                = "vnet-${var.name}"
  location            = var.location
  resource_group_name = azurerm_resource_group.this.name
  address_space       = ["10.40.0.0/16"]
  tags                = local.tags
}

resource "azurerm_subnet" "apps" {
  name                 = "snet-apps"
  resource_group_name  = azurerm_resource_group.this.name
  virtual_network_name = azurerm_virtual_network.this.name
  # A consumption-only environment needs at least a /23.
  address_prefixes = ["10.40.0.0/23"]

  service_endpoint {
    service = "Microsoft.KeyVault"
  }
}

resource "azurerm_container_app_environment" "this" {
  name                           = "cae-${var.name}"
  location                       = var.location
  resource_group_name            = azurerm_resource_group.this.name
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.this.id
  infrastructure_subnet_id       = azurerm_subnet.apps.id
  internal_load_balancer_enabled = false # the edge stays reachable from the internet
  tags                           = local.tags
}

# finance-bff reads its secrets from Key Vault with this identity: no secret in Terraform's state.
resource "azurerm_user_assigned_identity" "bff" {
  name                = "id-${var.name}-bff"
  location            = var.location
  resource_group_name = azurerm_resource_group.this.name
  tags                = local.tags
}

resource "azurerm_key_vault" "this" {
  name                       = substr(replace("kv-${var.name}-${substr(data.azurerm_client_config.current.subscription_id, 0, 6)}", "_", "-"), 0, 24)
  location                   = var.location
  resource_group_name        = azurerm_resource_group.this.name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = false
  soft_delete_retention_days = 7
  tags                       = local.tags

  # Closed by default: only the apps' subnet and the addresses Rubén sets the secrets from.
  # (Firewall rules apply to reading and writing secrets; Terraform managing the vault itself
  # is not affected.)
  network_acls {
    default_action             = "Deny"
    bypass                     = "None"
    virtual_network_subnet_ids = [azurerm_subnet.apps.id]
    ip_rules                   = var.key_vault_admin_ips
  }
}

resource "azurerm_role_assignment" "bff_reads_secrets" {
  scope                = azurerm_key_vault.this.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.bff.principal_id
}

# Rubén sets the secret values himself (G2 guide); Terraform never sees them.
resource "azurerm_role_assignment" "secret_admins" {
  for_each             = toset(var.secret_admin_object_ids)
  scope                = azurerm_key_vault.this.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = each.value
}

# The three micro-frontends: internal only, reached through the edge. Their run-time files
# (manifests, flags) are Container Apps secrets mounted as files where nginx looks first.
# Unlike the Kubernetes ConfigMaps, a changed secret reaches the pods only after a restart:
#   az containerapp revision restart -g <rg> -n finance-banking --revision <active revision>
resource "azurerm_container_app" "web" {
  for_each                     = local.web_apps
  name                         = each.key
  container_app_environment_id = azurerm_container_app_environment.this.id
  resource_group_name          = azurerm_resource_group.this.name
  revision_mode                = "Single"
  tags                         = local.tags

  dynamic "secret" {
    for_each = each.value.runtime
    content {
      name  = replace(lower(secret.key), ".", "-")
      value = secret.value
    }
  }

  template {
    min_replicas = 0
    max_replicas = 2

    container {
      name   = "web"
      image  = each.value.image
      cpu    = 0.25
      memory = "0.5Gi"

      # A "Secret" volume holds every secret of the app as a file named after it; sub_path
      # puts each one where nginx looks for it, under its real file name.
      dynamic "volume_mounts" {
        for_each = each.value.runtime
        content {
          name     = "runtime"
          path     = "/etc/lab/runtime/${volume_mounts.key}"
          sub_path = replace(lower(volume_mounts.key), ".", "-")
        }
      }
    }

    volume {
      name         = "runtime"
      storage_type = "Secret"
    }
  }

  ingress {
    external_enabled = false
    # The edge calls internal apps over plain HTTP inside the environment; without this the
    # platform would answer with a redirect to HTTPS. Still reachable only from inside.
    allow_insecure_connections = true
    target_port                = 8080
    transport                  = "http"
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }
}

resource "azurerm_container_app" "bff" {
  name                         = "finance-bff"
  container_app_environment_id = azurerm_container_app_environment.this.id
  resource_group_name          = azurerm_resource_group.this.name
  revision_mode                = "Multiple"
  tags                         = local.tags

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.bff.id]
  }

  # Values are set by Rubén in Key Vault (G2 guide); only their addresses are here.
  dynamic "secret" {
    for_each = toset(["database-url", "database-user", "database-password", "oidc-client-secret"])
    content {
      name                = secret.key
      key_vault_secret_id = "${azurerm_key_vault.this.vault_uri}secrets/${secret.key}"
      identity            = azurerm_user_assigned_identity.bff.id
    }
  }

  template {
    revision_suffix = local.bff_deploy.suffix
    min_replicas    = 0
    max_replicas    = 2

    container {
      name   = "finance-bff"
      image  = local.bff_deploy.image
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "PORT"
        value = "8080"
      }
      env {
        name  = "MANAGEMENT_PORT"
        value = "8081"
      }
      env {
        name  = "SPRING_PROFILES_ACTIVE"
        value = var.bff.profiles
      }
      env {
        name        = "DATABASE_URL"
        secret_name = "database-url"
      }
      env {
        name        = "DATABASE_USER"
        secret_name = "database-user"
      }
      env {
        name        = "DATABASE_PASSWORD"
        secret_name = "database-password"
      }
      # Microsoft Entra ID (v2.0 endpoints).
      env {
        name  = "OIDC_ISSUER"
        value = "${local.entra}/v2.0"
      }
      env {
        name  = "OIDC_AUTHORIZATION_URI"
        value = "${local.entra}/oauth2/v2.0/authorize"
      }
      env {
        name  = "OIDC_TOKEN_URI"
        value = "${local.entra}/oauth2/v2.0/token"
      }
      env {
        name  = "OIDC_JWK_SET_URI"
        value = "${local.entra}/discovery/v2.0/keys"
      }
      env {
        name  = "OIDC_END_SESSION_URI"
        value = "${local.entra}/oauth2/v2.0/logout"
      }
      env {
        name  = "OIDC_CLIENT_ID"
        value = var.oidc.client_id
      }
      env {
        name        = "OIDC_CLIENT_SECRET"
        secret_name = "oidc-client-secret"
      }
      # Only the edge reaches finance-bff (internal ingress), so the forwarded headers it sends
      # are trusted whatever the platform's internal addresses are.
      env {
        name  = "SERVER_TOMCAT_REMOTEIP_INTERNAL_PROXIES"
        value = ".*"
      }

      startup_probe {
        transport               = "HTTP"
        port                    = 8081
        path                    = "/actuator/health/liveness"
        interval_seconds        = 5
        failure_count_threshold = 30
      }
      liveness_probe {
        transport = "HTTP"
        port      = 8081
        path      = "/actuator/health/liveness"
      }
      readiness_probe {
        transport = "HTTP"
        port      = 8081
        path      = "/actuator/health/readiness"
      }
    }
  }

  ingress {
    external_enabled = false
    # The edge calls internal apps over plain HTTP inside the environment; without this the
    # platform would answer with a redirect to HTTPS. Still reachable only from inside.
    allow_insecure_connections = true
    target_port                = 8080
    transport                  = "http"

    traffic_weight {
      label           = "blue"
      revision_suffix = var.bff.blue.suffix
      percentage      = var.bff.active == "blue" ? 100 : 0
    }

    dynamic "traffic_weight" {
      for_each = var.bff.green == null ? [] : [var.bff.green]
      content {
        label           = "green"
        revision_suffix = traffic_weight.value.suffix
        percentage      = var.bff.active == "green" ? 100 : 0
      }
    }
  }

  depends_on = [azurerm_role_assignment.bff_reads_secrets]
}

# The single entry: the only app with public ingress (HTTPS by the platform).
resource "azurerm_container_app" "edge" {
  name                         = "edge"
  container_app_environment_id = azurerm_container_app_environment.this.id
  resource_group_name          = azurerm_resource_group.this.name
  revision_mode                = "Single"
  tags                         = local.tags

  secret {
    name  = "edge-conf"
    value = file("${path.module}/edge.conf")
  }

  template {
    min_replicas = 0
    max_replicas = 2

    container {
      name   = "nginx"
      image  = var.images.edge
      cpu    = 0.25
      memory = "0.5Gi"

      volume_mounts {
        name     = "conf"
        path     = "/etc/nginx/conf.d/default.conf"
        sub_path = "edge-conf"
      }
    }

    volume {
      name         = "conf"
      storage_type = "Secret"
    }
  }

  ingress {
    external_enabled = true
    target_port      = 8080
    transport        = "http"
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }
}
