output "public_url" {
  description = "The lab's public address (also the redirect base for Entra ID)."
  value       = "https://${azurerm_container_app.edge.ingress[0].fqdn}"
}

output "key_vault_name" {
  description = "Where Rubén sets the four secrets (G2 guide)."
  value       = azurerm_key_vault.this.name
}

output "environment_domain" {
  value = azurerm_container_app_environment.this.default_domain
}

output "resource_group" {
  value = azurerm_resource_group.this.name
}

output "bff" {
  description = "Colours of finance-bff as deployed; the deploy workflow reads it to plan the next release."
  value       = var.bff
}
