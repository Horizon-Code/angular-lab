# Monthly budget on the whole subscription (public demo and AKS practice together), with
# e-mail alerts. Gate G1: Rubén approved a cap of 10 EUR/month (20 Dec 2026). A budget alerts;
# it does not stop spending. Hence the alerts at 50 % and 80 % actual and 100 % forecast:
# there is time to stop or destroy the practice cluster.
terraform {
  required_providers {
    azurerm = { source = "hashicorp/azurerm" }
  }
}

variable "subscription_id" {
  description = "Full id: /subscriptions/<guid>."
  type        = string
}
variable "name" { type = string }
variable "amount" { type = number }
variable "contact_emails" {
  type      = list(string)
  sensitive = true
}
variable "start_date" {
  description = "First day of the month the budget starts, RFC3339 (e.g. 2027-01-01T00:00:00Z)."
  type        = string
}

resource "azurerm_consumption_budget_subscription" "this" {
  name            = var.name
  subscription_id = var.subscription_id
  amount          = var.amount
  time_grain      = "Monthly"

  time_period {
    start_date = var.start_date
  }

  notification {
    enabled        = true
    operator       = "GreaterThan"
    threshold      = 50
    threshold_type = "Actual"
    contact_emails = var.contact_emails
  }

  notification {
    enabled        = true
    operator       = "GreaterThan"
    threshold      = 80
    threshold_type = "Actual"
    contact_emails = var.contact_emails
  }

  notification {
    enabled        = true
    operator       = "GreaterThan"
    threshold      = 100
    threshold_type = "Forecasted"
    contact_emails = var.contact_emails
  }
}
