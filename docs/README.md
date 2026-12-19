# Project documentation index

This index points to the canonical knowledge files. AGENTS files own instructions and confirmed guardrails. Architecture describes topology and boundaries. Status records implementation and dated evidence. Roadmap records sequence. ADRs record decisions. Module reports and deployment reports retain detailed feature evidence.

## Canonical project knowledge

- [Root agent guardrails](../AGENTS.md)
- [Backend engineering standard](../backend/AGENTS.md)
- [Frontend design and engineering standard](../frontend/AGENTS.md)
- [Admin scoped guidance](../frontend/admin/AGENTS.md)
- Customer guidance is in `frontend/customer/AGENTS.md`. Dev Worker hosting is deployed and documented in [project status](PROJECT_STATUS.md) and the [readiness report](deployment/infrastructure-migration/08-final-readiness-report.md). Customer business-source changes remain under the Customer owner's scope.
- [Architecture](ARCHITECTURE.md)
- [Project status](PROJECT_STATUS.md)
- [Roadmap](ROADMAP.md)
- [ADR-001 Dev infrastructure migration](decisions/ADR-001-dev-infrastructure-migration.md)

## Infrastructure migration assessment

- [Current state](deployment/infrastructure-migration/01-current-state-assessment.md)
- [Render compatibility](deployment/infrastructure-migration/02-render-compatibility.md)
- [Supabase migration assessment](deployment/infrastructure-migration/03-supabase-migration-assessment.md)
- [Cloudflare compatibility](deployment/infrastructure-migration/04-cloudflare-compatibility.md)
- [CI/CD migration plan](deployment/infrastructure-migration/05-cicd-migration-plan.md)
- [Execution and cutover runbook](deployment/infrastructure-migration/06-execution-and-cutover-runbook.md)
- [Knowledge refresh record](deployment/infrastructure-migration/07-project-knowledge-refresh.md)
- [Final readiness report](deployment/infrastructure-migration/08-final-readiness-report.md)

## Module and historical evidence

- [Mock Payment and Shipment implementation](mock-payment-shipment/06-implementation-summary.md)
- [Mock Payment and Shipment frontend handoff](mock-payment-shipment/FRONTEND_API_INTEGRATION.md)
- [Catalog and Inventory V2](catalog-inventory-v2/06-implementation-summary.md)
- [Guest cart, checkout, and orders acceptance](cart-checkout-orders/07-acceptance-review.md)
- [Customer API integration handoff](cart-checkout-orders/CUSTOMER_API_INTEGRATION.md)
- [Backend database reports](backend/)
- [Media reports](media/)
- [Inventory report](inventory/)
- [Historical Hostless deployment report](deployment/Hostless_Dev_CICD_Report.md)
- [Historical Netlify deployment report](deployment/Netlify_Dev_CICD_Report.md)

Historical reports preserve the observation date and scope. Consult [project status](PROJECT_STATUS.md) before treating older deployment/runtime findings as current.
