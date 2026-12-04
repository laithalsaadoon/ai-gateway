> [!WARNING]
> **This repository is archived and read-only.** It is kept as a reference implementation of an LLM inference gateway on AWS. It is not maintained: dependencies, the pinned agentgateway image, and security advisories receive no updates, and the scheduled scans and automated dependency updates described below no longer run. If you want to deploy it, fork it and update the pins and dependencies first. Issues and pull requests are closed.

# AI Gateway

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/theagenticguy/ai-gateway/badge)](https://scorecard.dev/viewer/?uri=github.com/theagenticguy/ai-gateway)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/12221/badge)](https://www.bestpractices.dev/en/projects/12221)
[![CI/CD Pipeline](https://github.com/theagenticguy/ai-gateway/actions/workflows/ci.yml/badge.svg)](https://github.com/theagenticguy/ai-gateway/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/theagenticguy/ai-gateway/graph/badge.svg)](https://codecov.io/gh/theagenticguy/ai-gateway)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

## Overview

AI Gateway is a lightweight LLM inference gateway on AWS that routes AI agent requests through [agentgateway](https://github.com/agentgateway/agentgateway) to multiple model providers -- Bedrock, OpenAI, Anthropic, Google, and Azure OpenAI -- via a unified API. It serves both the OpenAI Chat Completions format (`/v1/chat/completions`) and the Anthropic Messages format (`/v1/messages`) natively, so every major coding agent works out of the box. The data plane moved from Portkey OSS to agentgateway in [ADR-017](adr/017-agentgateway-data-plane-spike.md); the control plane and identity layer are unchanged.

Authentication uses Cognito M2M (`client_credentials`) with ALB-native JWT validation, eliminating the need for API Gateway and its per-request costs.

## Architecture

The infrastructure follows a single-region, two-AZ deployment on AWS:

- **VPC** -- Two public subnets (ALB) and two private subnets (ECS tasks), with a single NAT Gateway for outbound internet and VPC endpoints for ECR, CloudWatch Logs, Secrets Manager, and S3.
- **ALB** -- Application Load Balancer in public subnets with TLS 1.3, WAF v2 (AWS Managed Rules + IP rate limiting), and native JWT validation.
- **Cognito** -- User Pool with M2M `client_credentials` grant, custom OAuth scopes, and JWKS endpoint for ALB signature verification.
- **ECS Fargate** -- agentgateway container (port 8787, readiness on 15021) with an AWS OpenTelemetry Collector sidecar. Config is delivered inline; routing, providers, guardrail webhooks, and access-log shaping live in the rendered agentgateway YAML. Autoscales on CPU utilization and ALB request count.
- **CloudWatch** -- Log groups for gateway and OTel collector, saved Logs Insights queries, and an operational dashboard (requests, errors, latency, top endpoints by provider).
- **Secrets Manager** -- Stores provider API keys (OpenAI, Anthropic, Google, Azure) injected into ECS tasks at runtime.

The deployment is split into two planes ([ADR-014](adr/014-two-plane-architecture-split.md)): the **data plane** above carries inference traffic on the ALB, while a **control plane** of Lambda services behind an API Gateway REST API (with a Cognito authorizer) handles teams, budgets, routing, pricing, and usage. All eleven control-plane services share one Python package, `src/gwcore/`, that provides a single authentication path, a consistent response/error/pagination contract, in-process + ETag caching, an append-only audit trail (Kinesis Firehose → Apache Iceberg on S3 Tables), and uniform EMF metrics + structured logging. See [ADR-016](adr/016-control-plane-api-foundation.md).

Detailed architecture diagrams live in the [developer guide](docs/src/content/docs/developer-guide/architecture.md); a deep-dive engineering reference (module map, data flows, contracts, impact analysis) lives under [`engineering-docs/`](engineering-docs/README.md).

## Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| [mise](https://mise.jdx.dev/) | latest | Tool version manager (installs all other tools) |
| [uv](https://docs.astral.sh/uv/) | latest | Python package manager |
| [Terraform](https://www.terraform.io/) | ~> 1.14 | Infrastructure as code (installed via mise) |
| [AWS CLI](https://aws.amazon.com/cli/) | v2 | AWS operations |
| [Docker](https://www.docker.com/) | latest | Container builds and local testing |

mise will install pinned versions of Python 3.13, Terraform 1.14.8, Terragrunt, terraform-docs, TFLint, lefthook, checkov, trivy, grype, osv-scanner, hadolint, gitleaks, and actionlint automatically from `mise.toml`.

## Quick Start

```bash
# Clone the repository
git clone git@github.com:theagenticguy/ai-gateway.git
cd ai-gateway

# Install all tool versions defined in mise.toml
mise install

# Install Python dependencies
uv sync

# Install git hooks
lefthook install

# Initialize Terraform
cd infrastructure
terraform init -backend-config=environments/dev.tfvars

# Preview infrastructure changes
terraform plan -var-file=environments/dev.tfvars
```

## Development

All project tasks are defined in `mise.toml` and run with `mise run <task>`:

| Task | Command | Description |
|------|---------|-------------|
| `install` | `mise run install` | Install Python dependencies and git hooks |
| `test` | `mise run test` | Run the test suite with pytest |
| `lint` | `mise run lint` | Run ruff linter and format check |
| `format` | `mise run format` | Auto-format Python (ruff) and Terraform (fmt) |
| `typecheck` | `mise run typecheck` | Run pyright type checker |
| `security` | `mise run security` | Run all security scans (SAST, secrets, IaC, Dockerfile, trivy fs, pip-audit, OSV, licenses, actionlint) |
| `security:sast` | `mise run security:sast` | SAST scan with semgrep |
| `security:secrets` | `mise run security:secrets` | Secret detection with gitleaks |
| `security:iac` | `mise run security:iac` | IaC security scan with checkov |
| `security:dockerfile` | `mise run security:dockerfile` | Lint Dockerfiles with hadolint |
| `security:image` | `mise run security:image` | Scan container image with trivy |
| `security:fs` | `mise run security:fs` | Filesystem vulnerability scan with trivy |
| `security:deps` | `mise run security:deps` | Audit Python dependencies with pip-audit |
| `security:osv` | `mise run security:osv` | Scan every lockfile in the tree against the OSV database |
| `security:licenses` | `mise run security:licenses` | Fail on a dependency license that is not on the allowlist |
| `security:actionlint` | `mise run security:actionlint` | Lint GitHub Actions workflows |
| `security:sbom-rescan` | `mise run security:sbom-rescan` | Rescan SBOM with Grype for newly disclosed CVEs |
| `tf:init` | `mise run tf:init` | Initialize Terraform |
| `tf:plan` | `mise run tf:plan` | Terraform plan (dry-run) |
| `tf:fmt` | `mise run tf:fmt` | Format Terraform files |
| `tf:validate` | `mise run tf:validate` | Validate Terraform configuration |
| `ci` | `mise run ci` | Full CI pipeline (lint, typecheck, test, security) |
| `ci:lint` | `mise run ci:lint` | Validate GitHub Actions workflows with actionlint |
| `ci:validate` | `mise run ci:validate` | Validate all CI + quality gates in one shot |
| `docs:serve` / `docs:build` | `mise run docs:serve` | Serve or build the Starlight documentation site |
| `deps:upgrade` | `mise run deps:upgrade` | Upgrade Python, npm, and Terraform dependencies and regenerate every lockfile |

### Git Hooks

[Lefthook](https://github.com/evilmartians/lefthook) manages git hooks. All hooks run in parallel for speed.

**pre-commit** (runs on every commit):

| Check | Scope |
|-------|-------|
| ruff lint + auto-fix | `*.py` staged files |
| ruff format | `*.py` staged files |
| pyright | `src/` |
| gitleaks | staged changes |
| hadolint | `Dockerfile*` staged files |
| terraform fmt | `infrastructure/**/*.tf` |
| terraform validate | `infrastructure/**/*.tf` |
| terraform-docs | `infrastructure/**/*.tf` (regenerates and stages the README) |
| actionlint | `.github/workflows/*.{yml,yaml}` |

**pre-push** (runs before push):

| Check | Scope |
|-------|-------|
| pytest | `tests/` (fail-fast) |
| semgrep | Full repository |
| checkov | `infrastructure/**/*.tf` |
| trivy fs | Full repository |
| license policy | `scripts/check-licenses.py`, when `uv.lock` or `pyproject.toml` changed |

**commit-msg** (validates commit message format):

Enforces [Conventional Commits](https://www.conventionalcommits.org/) format: `<type>(<scope>): <description>`. Supported types: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert.

## Security

The project implements a multi-layered security scanning pipeline across development, CI, and deployment.

| Layer | Tool | What It Covers |
|-------|------|----------------|
| SAST | [Semgrep](https://semgrep.dev/) | Python code analysis (OWASP Top 10, security audit rules) via container |
| SAST | [Bandit](https://bandit.readthedocs.io/) | Python-specific security linter with SARIF upload |
| SAST | [CodeQL](https://codeql.github.com/) | GitHub-native semantic code analysis (security-extended + quality) |
| Secrets | [Gitleaks](https://gitleaks.io/) | Prevents secrets from entering the repository (SARIF upload) |
| IaC | [Checkov](https://www.checkov.io/) | Terraform security and compliance (2,500+ policies) |
| IaC | [TFLint](https://github.com/terraform-linters/tflint) | Terraform linting with AWS ruleset |
| Dockerfile | [Hadolint](https://github.com/hadolint/hadolint) | Dockerfile best practices with ShellCheck integration |
| Container | [Trivy](https://trivy.dev/) | Vulnerability scanning of container images (HIGH + CRITICAL) |
| Filesystem | [Trivy](https://trivy.dev/) | Repository filesystem scan for misconfigurations and vulnerabilities |
| Dependencies | [pip-audit](https://github.com/pypa/pip-audit) | Python dependency vulnerability audit |
| Dependencies | [OSV-Scanner](https://github.com/google/osv-scanner) | Recursive lockfile scanning (every lockfile in the tree) against OSV database |
| Dependencies | [Dependency Review](https://github.com/actions/dependency-review-action) | PR-time vulnerability and license check (denies GPL-3.0, AGPL-3.0) |
| Dependencies | [Dependabot](https://docs.github.com/en/code-security/dependabot) | Automated updates for Python, npm, Terraform, Actions, and Docker |
| Licenses | `scripts/check-licenses.py` | Enforced license allowlist (copyleft families denied); fails the `licenses` CI job and the pre-push hook |
| Licenses | [pip-licenses](https://github.com/raimon49/pip-licenses) | License reports (JSON + Markdown) uploaded as CI artifacts |
| Workflows | [actionlint](https://github.com/rhysd/actionlint) | GitHub Actions workflow linting (ShellCheck included) in CI and pre-commit |
| SBOM | [Syft](https://github.com/anchore/syft) | CycloneDX + SPDX software bill of materials generation |
| Signing | [Cosign](https://github.com/sigstore/cosign) | Keyless image signing via Sigstore OIDC |
| Supply chain | [OpenSSF Scorecard](https://scorecard.dev/) | Supply chain security posture assessment |
| SBOM Rescan | [Grype](https://github.com/anchore/grype) | Nightly SBOM re-scan against updated vulnerability databases |
| ECR Scanning | [Amazon Inspector](https://aws.amazon.com/inspector/) | Continuous container image scanning in ECR (re-evaluates on new CVEs) |
| Provenance | [GitHub Attestations](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations) | SLSA build provenance for released container images |

All GitHub Actions are pinned to SHA hashes. Dependabot monitors 5 ecosystems (Python, npm, Terraform, Actions, Docker) weekly. In CI, scanning follows a layered pipeline: **SAST** (Semgrep + Bandit + Gitleaks), **dependency audit** (pip-audit + OSV-Scanner + Trivy FS), **IaC** (Checkov + TFLint), **container** (Hadolint + Trivy + SBOM), and **compliance** (license allowlist and workflow lint). A nightly **rescan** workflow re-evaluates the latest SBOM and container image against updated vulnerability databases using Grype, OSV-Scanner, and Trivy. Amazon Inspector provides continuous ECR scanning in production. See [ADR-004](adr/004-security-pipeline-composition.md) for the full rationale.

## Infrastructure

All Terraform configuration lives in the `infrastructure/` directory. The root module composes local sub-modules under `infrastructure/modules/` (networking, auth, compute, observability, admin API, budgets, and more); the [infrastructure README](infrastructure/README.md) lists each module and the variable that enables it.

| File | Purpose |
|------|---------|
| `main.tf` | Wires the sub-modules together |
| `providers.tf` | AWS provider configuration with default resource tags |
| `versions.tf` | Terraform and provider version constraints (AWS ~> 6.22) and the S3 backend |
| `variables.tf` | Core input variables (region, environment, VPC CIDR, ECS sizing) |
| `variables_*.tf` | Feature variables grouped by area (admin API, AppConfig, audit, budgets, chargeback, clients, cost, guardrails, inspector, routing) |
| `guards.tf` | Plan-time guard rails that reject unsafe flag combinations |
| `moved.tf` | `moved` blocks for the move from a flat root module to sub-modules |
| `outputs.tf` | ALB DNS, ECS cluster/service names, ECR URL, Cognito endpoints |
| `otel-config.yaml` | OpenTelemetry Collector configuration (traces to X-Ray, metrics to EMF, logs to CloudWatch) |

Environment-specific variable files are in `infrastructure/environments/` (`dev.tfvars`, `prod.tfvars`).

## Authentication Flow

The gateway uses Cognito machine-to-machine (M2M) authentication with ALB-native JWT validation:

1. **Token request** -- The client calls the Cognito `/oauth2/token` endpoint with `client_credentials` grant type, providing a client ID and secret.
2. **Token issuance** -- Cognito returns a signed JWT access token (1-hour TTL) with the `https://gateway.internal/invoke` scope.
3. **Request** -- The client sends requests to the ALB with `Authorization: Bearer <jwt>`.
4. **ALB validation** -- The ALB validates the JWT signature against Cognito's JWKS endpoint, checks `iss`, `exp`, `nbf`, `iat`, and the required `scope` claim. Invalid tokens receive a 401 response directly from the ALB.
5. **Forwarding** -- Valid requests are forwarded to the ECS Fargate target group running the agentgateway data plane.

This approach adds zero additional cost and zero additional latency compared to API Gateway-based JWT validation. See [ADR-005](adr/005-alb-jwt-validation-over-api-gateway.md) and [ADR-007](adr/007-terraform-provider-upgrade-for-jwt.md) for details.

## Why Not LiteLLM?

We evaluated LiteLLM and rejected it in [ADR-001](adr/001-portkey-oss-over-litellm.md). At evaluation time (March 2026), LiteLLM had 14 known CVEs including critical RCE and active SSRF exploitation, systemic memory leaks, and brittle database migrations. Days after our decision, [NetSPI disclosed a supply-chain compromise](https://www.netspi.com/blog/executive-blog/ai-ml-pentesting/litellm-supply-chain-compromise/) affecting LiteLLM (March 25, 2026), further validating this choice. The data plane has since moved to agentgateway ([ADR-017](adr/017-agentgateway-data-plane-spike.md)); LiteLLM is not a dependency at any layer.

## ADRs

Architectural Decision Records are in the `adr/` directory.

| ADR | Title | Status |
|-----|-------|--------|
| [001](adr/001-portkey-oss-over-litellm.md) | Portkey OSS as LLM Gateway Proxy | Accepted |
| [002](adr/002-python-slim-over-chainguard.md) | python:3.13-slim Over Chainguard for Container Base Image | Accepted |
| [003](adr/003-single-nat-gw-with-vpc-endpoints.md) | Single NAT Gateway + VPC Endpoints for Cost Optimization | Accepted |
| [004](adr/004-security-pipeline-composition.md) | 3-Phase Container Security Pipeline | Accepted (amended) |
| [005](adr/005-alb-jwt-validation-over-api-gateway.md) | ALB JWT Validation Over API Gateway for Auth | Proposed |
| [006](adr/006-portkey-dual-format-api.md) | Portkey OSS Natively Serves Both OpenAI and Anthropic API Formats | Accepted (amended) |
| [007](adr/007-terraform-provider-upgrade-for-jwt.md) | Upgrade AWS Terraform Provider to >= 6.22 for ALB JWT Validation | Accepted |
| [008](adr/008-multi-tenant-client-isolation.md) | Multi-Tenant Client Isolation via Per-Team Cognito App Clients | Accepted |
| [009](adr/009-provider-routing-strategy.md) | Provider Routing Strategy | Accepted |
| [010](adr/010-cost-attribution-pipeline.md) | Cost Attribution Pipeline via Lambda + CloudWatch Metrics | Accepted |
| [011](adr/011-bedrock-guardrails-integration.md) | Bedrock Guardrails Integration for Content Safety Filtering | Accepted |
| [012](adr/012-response-cache-strategy.md) | Response Cache Strategy with ElastiCache Redis | Superseded by 017 |
| [013](adr/013-identity-center-saml-federation.md) | Identity Center SAML/OIDC Federation for User SSO | Proposed |
| [014](adr/014-two-plane-architecture-split.md) | Two-Plane Architecture Split (ALB Inference + API Gateway Admin) | Accepted |
| [015](adr/015-openai-responses-bedrock-mantle-proxy.md) | OpenAI Responses → Bedrock mantle proxy (openai provider + custom_host, no fork) | Accepted |
| [016](adr/016-control-plane-api-foundation.md) | Control-Plane API Foundation (`gwcore` shared package) | Accepted |
| [017](adr/017-agentgateway-data-plane-spike.md) | agentgateway as the data plane (replaces Portkey OSS) | Accepted |
| [018](adr/018-transcript-lake-classification-gate.md) | Governed transcript lake with a classification-first privacy gate | Proposed |

## Scripts

| Script | Purpose |
|--------|---------|
| `scripts/get-gateway-token.sh` | Obtains a Cognito M2M access token via `client_credentials` grant. Requires `GATEWAY_CLIENT_ID`, `GATEWAY_CLIENT_SECRET`, and `GATEWAY_TOKEN_ENDPOINT` environment variables. Outputs the raw JWT to stdout for use as a Bearer token. |
| `scripts/gateway-setup.sh` | Interactive onboarding wizard: checks gateway connectivity and authentication, then generates the environment variables for the agent you pick. |
| `scripts/check-health.sh` | Health check: gateway connectivity, authentication, token validity, and an optional live inference probe. |
| `scripts/onboard-client.sh` | Reads the Terraform outputs and prints the Cognito client ID, client secret, and token endpoint for a team. |
| `scripts/sso-login.sh` | Browser SSO login through Cognito: captures the authorization code on a temporary local server and prints the access token. |
| `scripts/bot-push.py` | Pushes local changes to GitHub as verified bot commits (`mise run bot:push`). |
| `scripts/cw-queries.sh` | Runs CloudWatch Logs Insights queries against the gateway log group. Supports individual queries (`requests`, `errors`, `latency`, `endpoints`) or `all`. Configurable via `LOG_GROUP`, `START_TIME`, and `END_TIME` environment variables. |

## Agent Compatibility

The gateway supports six AI coding agents across two API formats. See [docs/src/content/docs/user-guide/agent-setup.md](docs/src/content/docs/user-guide/agent-setup.md) for detailed configuration instructions.

| Agent | API Format | Endpoint |
|-------|-----------|----------|
| Claude Code | Anthropic Messages | `/v1/messages` |
| OpenCode | OpenAI Chat Completions | `/v1/chat/completions` |
| Goose | OpenAI Chat Completions | `/v1/chat/completions` |
| Continue.dev | OpenAI Chat Completions | `/v1/chat/completions` |
| LangChain | OpenAI Chat Completions | `/v1/chat/completions` |
| Codex CLI | OpenAI Chat Completions | `/v1/chat/completions` |

## Contributing

This repository is archived and does not accept issues or pull requests. To build on it, fork the repository. [CONTRIBUTING.md](CONTRIBUTING.md) describes the development workflow the project used, and `mise run ci` runs the quality gates locally.

## License

This project is licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).