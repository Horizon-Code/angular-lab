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
  description = "Images to deploy (GitHub Container Registry, public). One tag per build: build once, deploy many."
  type = object({
    shell           = string
    finance_shell   = string
    finance_banking = string
    finance_bff     = string
    edge            = optional(string, "nginxinc/nginx-unprivileged:1.31.7-alpine")
  })
}

variable "bff" {
  description = <<-EOT
    Blue/green of finance-bff with Container Apps revisions. Each deploy creates a revision named
    after its image (revision_suffix). Traffic goes 100 % to the active colour; the other one
    stays active at 0 %, reachable through its label for checks, and is the instant rollback.
  EOT
  type = object({
    active       = string # "blue" or "green"
    blue_suffix  = string
    green_suffix = optional(string, "")
    profiles     = optional(string, "")
  })
  validation {
    condition     = contains(["blue", "green"], var.bff.active)
    error_message = "bff.active must be blue or green."
  }
  validation {
    condition     = var.bff.active == "blue" || var.bff.green_suffix != ""
    error_message = "bff.active is green but there is no green revision (bff.green_suffix)."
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
}

variable "secret_admin_object_ids" {
  description = "Entra ID object ids (Rubén) allowed to set the Key Vault secrets. The pipeline can't read them."
  type        = list(string)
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
