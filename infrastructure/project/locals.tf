# Empty values are omitted from Vercel. Sensitivity is carried through merges
# alongside each value so a secret cannot become a plain environment variable.

locals {
  secret_values = {
    # SENTRY_DSN is one project across every environment; SENTRY_ENVIRONMENT is
    # what separates the events.
    api_shared = {
      SENTRY_AUTH_TOKEN = var.sentry_auth_token
      SENTRY_DSN        = var.sentry_dsn
    }

    api_production = {
      CLERK_SECRET_KEY                                   = var.clerk_secret_key_production
      CURRICULUM_DB_HASURA_AUTH_RESOURCE_ADAPTER_API_KEY = var.curriculum_api_key_production
      DATABASE_URL                                       = var.database_url_production
      OPENAI_API_KEY                                     = var.openai_api_key_production
      POSTHOG_API_KEY                                    = var.posthog_api_key_production
      POSTHOG_SECRET_KEY                                 = var.posthog_secret_key_production
    }

    api_preview = {
      CLERK_SECRET_KEY                                   = var.clerk_secret_key_test
      CURRICULUM_DB_HASURA_AUTH_RESOURCE_ADAPTER_API_KEY = var.curriculum_api_key_staging
      DATABASE_URL                                       = var.database_url_staging
      OPENAI_API_KEY                                     = var.openai_api_key_staging
      POSTHOG_API_KEY                                    = var.posthog_api_key_staging
      POSTHOG_SECRET_KEY                                 = var.posthog_secret_key_staging
    }

    api_staging = {}
    harness_preview = {
      CLERK_SECRET_KEY            = var.clerk_secret_key_test
      NEXT_PUBLIC_POSTHOG_API_KEY = var.posthog_api_key_staging
    }
    harness_staging = {}

    # E2E_CLERK_USER_EMAIL is read by `pnpm test:e2e` locally, not by any
    # deployment.
    api_development = {
      CLERK_SECRET_KEY                                   = var.clerk_secret_key_test
      CURRICULUM_DB_HASURA_AUTH_RESOURCE_ADAPTER_API_KEY = var.curriculum_api_key_development
      E2E_CLERK_USER_EMAIL                               = var.e2e_clerk_user_email
      OPENAI_API_KEY                                     = var.openai_api_key_development
      POSTHOG_API_KEY                                    = var.posthog_api_key_development
      POSTHOG_SECRET_KEY                                 = var.posthog_secret_key_development
    }
  }

  # Vercel picks pnpm from the lockfile version, which pnpm 11 leaves at 9.0;
  # Corepack makes builds use the root packageManager version instead.
  plain_values = {
    api_shared      = { ENABLE_EXPERIMENTAL_COREPACK = "1" }
    api_preview     = { DATABASE_CA_CERT = var.database_ca_cert_staging }
    api_production  = { DATABASE_CA_CERT = var.database_ca_cert_production }
    harness_preview = { ENABLE_EXPERIMENTAL_COREPACK = "1" }
  }

  groups = {
    for group, values in var.env_vars : group => merge(
      { for key, value in values : key => { value = value, sensitive = false } },
      {
        for key, value in lookup(local.plain_values, group, {}) :
        key => { value = value, sensitive = false }
      },
      {
        for key, value in lookup(local.secret_values, group, {}) :
        key => { value = value, sensitive = true }
      }
    )
  }

  # No development target. Vercel rejects an environment variable whose key
  # exists in both `development` and a custom environment, which fails the whole
  # write. The api_development group above stays defined so restoring the target
  # is one line.
  #
  # Staging inherits preview and overrides only what differs between them.
  api_targets = {
    preview    = merge(local.groups.api_shared, local.groups.api_preview)
    production = merge(local.groups.api_shared, local.groups.api_production)
  }
  api_staging = merge(
    local.groups.api_shared,
    local.groups.api_preview,
    local.groups.api_staging
  )

  # No production target: the harness is never deployed there. No development one
  # either; see api_targets.
  harness_targets = {
    preview = local.groups.harness_preview
  }
  harness_staging = merge(local.groups.harness_preview, local.groups.harness_staging)

  api_environment_variables = flatten([
    for target, values in local.api_targets : [
      for key, entry in values : {
        key       = key
        value     = entry.value
        target    = [target]
        sensitive = entry.sensitive
      } if entry.value != ""
    ]
  ])

  harness_environment_variables = flatten([
    for target, values in local.harness_targets : [
      for key, entry in values : {
        key       = key
        value     = entry.value
        target    = [target]
        sensitive = entry.sensitive
      } if entry.value != ""
    ]
  ])

  api_staging_env_vars = [
    for key, entry in local.api_staging : {
      key                     = key
      value                   = entry.value
      custom_environment_name = "staging"
      sensitive               = entry.sensitive
    } if entry.value != ""
  ]

  harness_staging_env_vars = [
    for key, entry in local.harness_staging : {
      key                     = key
      value                   = entry.value
      custom_environment_name = "staging"
      sensitive               = entry.sensitive
    } if entry.value != ""
  ]
}
