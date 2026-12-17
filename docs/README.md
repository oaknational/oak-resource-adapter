# Documentation

Contributor documentation for the Oak Resource Adapter. The public-facing
overview lives in the [repository README](../README.md); the documents here
cover how the repository is developed and operated.

How the repository is developed and released:

- [Development notes](DEVELOPMENT.md): repository-operational knowledge,
  including where each environment's configuration lives, migrations and
  contributor-facing Changesets guidance.
- [Release process](RELEASE_PROCESS.md): how to release the API and packages and
  update OWA, plus the temporary first-release checklist.
- [Deployment](DEPLOYMENT.md): the two Vercel projects, how a Preview pair is
  wired, and how a release reaches the production domain.
- [Vercel projects](../infrastructure/project/README.md): the Terraform behind
  the two projects and how their environment variables are routed.
- [UI local development workflow](UI_LOCAL_DEVELOPMENT.md): how to test
  local, unpublished package changes inside a host app such as OWA using
  yalc.
- [Comments and documentation](COMMENTS_AND_DOCUMENTATION.md): what earns a
  comment or a document, and what to delete on sight.

How the service works:

- [API boundaries](API_BOUNDARIES.md): where host-facing, internal, and
  server-only contracts belong, and how the published UI API is defined.
- [Curriculum](CURRICULUM.md): how a lesson and its resource files are read
  from Oak, the errors that reach callers, and the local setup it needs.
- [Dependency architecture](DEPENDENCY_ARCHITECTURE.md): the allowed workspace
  graph and the checks that enforce package boundaries.
- [Resource artifact downloads](ARTIFACT_DOWNLOADS.md): authenticated delivery and the
  download fixtures used to exercise it.
- [Database](DATABASE.md): the schema, the migration workflow, and the data
  protection implications of what it stores.
- [Background jobs](BACKGROUND_JOBS.md): how the API and worker divide
  responsibility, and where durable output belongs.
- [Transformations](TRANSFORMATIONS.md): what a transformation definition holds,
  where its prompt lives, and how a capability chooses which to offer.
- [Analytics](ANALYTICS.md): how teacher events reach PostHog from OWA through
  Avo, and from the harness directly.
- [Teacher access](TEACHER_ACCESS.md): who gets full access, the monthly
  allowance for everyone else, and how staff grant exceptions.
- [Feature flags](FEATURE_FLAGS.md): how flags are named, owned, defaulted and
  retired, how to pause ORA or stage a capability's launch, and why flags
  control rollout rather than authorisation.
- [Model invocation](MODEL_INVOCATION.md): how generation code reaches an AI
  model without naming one, through roles, transports and recorders.
- [Moderation](MODERATION.md): how ORA calls the Oak AI Moderation Service,
  what each outcome means, and the local setup it needs.
