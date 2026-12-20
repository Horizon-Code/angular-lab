terraform {
  required_version = ">= 1.17.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 5.16"
    }
  }

  # Remote state in the storage account Rubén creates in the G2 guide (docs/azure/g2-setup.md).
  # The values come from -backend-config in the workflow; nothing secret is written here.
  backend "azurerm" {
    use_oidc         = true
    use_azuread_auth = true
    key              = "aks-practice.tfstate"
  }
}

provider "azurerm" {
  features {}
  # GitHub Actions signs in with a federated credential (OIDC): no client secret anywhere.
  use_oidc = true
}
