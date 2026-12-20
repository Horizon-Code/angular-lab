variable "location" {
  description = "Azure region."
  type        = string
  default     = "westeurope"
}

variable "name" {
  type    = string
  default = "angular-lab"
}

variable "node_size" {
  description = "Two small burstable nodes are enough for the chart (about 0.10 EUR/hour together)."
  type        = string
  default     = "Standard_B2s"
}

variable "node_count" {
  type    = number
  default = 2
}

variable "admin_object_ids" {
  description = "Entra ID object ids (Rubén's user) that get cluster admin through Azure RBAC. No local accounts."
  type        = list(string)
}

variable "defender_enabled" {
  description = "Defender for Containers (SC-500 practice): subscription-wide plan, charged per vCore-hour. Only for the sessions that need it; `down` turns it off."
  type        = bool
  default     = false
}
