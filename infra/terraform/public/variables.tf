variable "location" {
  description = "Azure region."
  type        = string
  default     = "westeurope"
}

variable "name" {
  description = "Prefix for every resource."
  type        = string
  default     = "angular-lab"
}

variable "images" {
  description = "Images of the micro-frontends (GitHub Container Registry, public). One tag per build: build once, deploy many. finance-bff's image is per colour (var.bff)."
  type = object({
    shell           = string
    finance_shell   = string
    finance_banking = string
    edge            = optional(string, "nginxinc/nginx-unprivileged:1.31.7-alpine")
  })
}

variable "bff" {
  description = <<-EOT
    Blue/green of finance-bff with Container Apps revisions. Each colour is one revision
    ({suffix, image}). "deploy" is the colour whose revision Terraform creates or keeps;
    "active" is the colour that gets 100 % of the traffic. A release, in two applies:
      (The Deploy workflow does both steps: deploy-idle on every push to main, switch and
      rollback by hand.)
      1. deploy = the idle colour with the new {suffix, image}; it starts at 0 %, reachable
         through its label (<app>---<label>) for checks;
      2. active = that colour. Rolling back is setting active back: the old revision is still running.
    Any change to finance-bff (image, env, profiles) needs a new suffix: a revision can't change.
    Old revisions stay active at 0 % (free while scaled to zero); deactivate them now and then.
  EOT
  type = object({
    active   = string
    deploy   = string
    blue     = object({ suffix = string, image = string })
    green    = optional(object({ suffix = string, image = string }))
    profiles = optional(string, "")
  })
  validation {
    condition     = contains(["blue", "green"], var.bff.active) && contains(["blue", "green"], var.bff.deploy)
    error_message = "bff.active and bff.deploy must be blue or green."
  }
  validation {
    condition     = (var.bff.active != "green" && var.bff.deploy != "green") || var.bff.green != null
    error_message = "bff.active or bff.deploy is green but bff.green (suffix, image) is not set."
  }
}

variable "features" {
  description = "Run-time feature flags of the banking product (features.json)."
  type        = object({ ordersList = bool })
  default     = { ordersList = true }
}

variable "oidc" {
  description = "Sign-in with Microsoft Entra ID (gate G2). The client secret is in Key Vault, never here."
  type = object({
    tenant_id = string
    client_id = string
  })
  # Not secrets, but kept out of the plan printed in the public Actions logs.
  sensitive = true
}

variable "secret_admin_object_ids" {
  description = "Entra ID object ids (Rubén) allowed to set the Key Vault secrets. Created by Rubén's first, local apply: the pipeline may not assign this role (G2 guide, step 3)."
  type        = list(string)
}

variable "key_vault_admin_ips" {
  description = "Public addresses allowed to set the Key Vault secrets (Rubén's machine), e.g. [\"203.0.113.7/32\"]. Everyone else is refused."
  type        = list(string)
  sensitive   = true
}

variable "budget" {
  description = "Gate G1: Rubén approved 10 EUR/month for the whole subscription (20 Dec 2026)."
  type = object({
    amount         = optional(number, 10)
    start_date     = string
    contact_emails = list(string)
  })
  sensitive = true
}
