# AKS for practice sessions only (plan phase 10, Rubén 20 Dec 2026): create, practise, take
# notes, stop or destroy. Never left running: the subscription budget (public/) alerts at 5 EUR.
# Security settings chosen for the SC-500: Entra ID sign-in with Azure RBAC and no local
# accounts, workload identity, network policies, Azure Policy, Key Vault CSI driver and,
# when asked for, Defender for Containers.
locals {
  tags = { project = "angular-lab", env = "aks-practice", managed_by = "terraform" }
}

data "azurerm_client_config" "current" {}

resource "azurerm_resource_group" "this" {
  name     = "rg-${var.name}-aks-practice"
  location = var.location
  tags     = local.tags
}

# Defender for Containers is a plan of the whole subscription, billed per vCore of every
# cluster while it is on. Switched on only with the flag; destroying it sets the plan back to Free.
resource "azurerm_security_center_subscription_pricing" "containers" {
  count         = var.defender_enabled ? 1 : 0
  resource_type = "Containers"
  tier          = "Standard"
}

resource "azurerm_log_analytics_workspace" "this" {
  count               = var.defender_enabled ? 1 : 0
  name                = "log-${var.name}-aks-practice"
  location            = var.location
  resource_group_name = azurerm_resource_group.this.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
  daily_quota_gb      = 0.1
  tags                = local.tags
}

resource "azurerm_kubernetes_cluster" "this" {
  name                = "aks-${var.name}-practice"
  location            = var.location
  resource_group_name = azurerm_resource_group.this.name
  dns_prefix          = "${var.name}-practice"
  sku_tier            = "Free"
  tags                = local.tags

  default_node_pool {
    name                        = "system"
    vm_size                     = var.node_size
    node_count                  = var.node_count
    os_disk_size_gb             = 30
    temporary_name_for_rotation = "rotate"
  }

  identity {
    type = "SystemAssigned"
  }

  # Fixed node pool, sized by hand (no node auto-provisioning): the bill stays predictable.
  node_provisioning_profile {
    mode = "Manual"
  }

  # Sign-in with Entra ID; permissions are Azure role assignments. No local admin account.
  local_account_disabled = true
  azure_active_directory_role_based_access_control {
    tenant_id          = data.azurerm_client_config.current.tenant_id
    azure_rbac_enabled = true
  }

  # Pods get Entra identities (no secrets in pods); the issuer is what federated credentials trust.
  oidc_issuer_enabled       = true
  workload_identity_enabled = true

  # Network policies enforced by Cilium.
  network_profile {
    network_plugin      = "azure"
    network_plugin_mode = "overlay"
    network_data_plane  = "cilium"
    network_policy      = "cilium"
  }

  # Only your own address reaches the API server (kubectl).
  api_server_access_profile {
    authorized_ip_ranges = var.api_allowed_cidrs
  }

  azure_policy_enabled = true

  key_vault_secrets_provider {
    secret_rotation_enabled = true
  }

  dynamic "microsoft_defender" {
    for_each = var.defender_enabled ? [1] : []
    content {
      log_analytics_workspace_id = azurerm_log_analytics_workspace.this[0].id
    }
  }
}

# Cluster admin for Rubén and for the identity that runs Terraform (to install the chart).
resource "azurerm_role_assignment" "cluster_admin" {
  for_each             = toset(concat(var.admin_object_ids, [data.azurerm_client_config.current.object_id]))
  scope                = azurerm_kubernetes_cluster.this.id
  role_definition_name = "Azure Kubernetes Service RBAC Cluster Admin"
  principal_id         = each.value
}
