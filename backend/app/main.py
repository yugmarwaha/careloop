"""The CareLoop API. Each feature adds its router here."""

from fastapi import FastAPI

from app import (
    admin,
    audit,
    auth,
    concerns,
    conflict_review,
    documents,
    fact_review,
    patient_overview,
    patients,
    portal,
    search,
    summary,
    timeline,
)

app = FastAPI(title="CareLoop API")
app.include_router(auth.router)
app.include_router(patients.router)
app.include_router(documents.router)
app.include_router(audit.router)
app.include_router(fact_review.router)
app.include_router(conflict_review.router)
app.include_router(summary.router)
app.include_router(patient_overview.router)
app.include_router(timeline.router)
app.include_router(search.router)
app.include_router(admin.router)
app.include_router(portal.router)
app.include_router(concerns.router)


@app.get("/health")
def health() -> dict[str, str]:
    """Liveness check for Docker Compose, the CI smoke test and the deploy job.

    It does not touch the database, so it answers even while PostgreSQL starts.
    """
    return {"status": "ok"}
