"""Offline worker bookkeeping benchmark. Run python -m evaluation.worker_benchmark."""

from time import perf_counter

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session

from app.database import Base
from app.tables import Document, DocumentStatus, Patient
from app.worker import run_reading


def benchmark(count: int = 500) -> None:
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        session.add(Patient(id=1, mrn="SYN-1", full_name="Synthetic Patient"))
        session.flush()
        session.add_all(
            Document(id=i, patient_id=1, filename="sample.pdf", storage_path="sample.pdf",
                     mime_type="application/pdf", uploaded_by=1)
            for i in range(1, count + 1)
        )
        session.commit()

    statements = 0
    reads: list[int] = []

    @event.listens_for(engine, "before_cursor_execute")
    def count_statement(*args: object) -> None:
        nonlocal statements
        statements += 1

    def synthetic_read(_: Session, doc: Document) -> None:
        if doc.status != DocumentStatus.reading:
            raise RuntimeError("Unclaimed document")
        reads.append(doc.id)

    for label in ("queued", "duplicate"):
        statements = 0
        times = []
        for i in range(1, count + 1):
            start = perf_counter()
            with Session(engine, expire_on_commit=False) as session:
                run_reading(session, i, synthetic_read)
            times.append((perf_counter() - start) * 1000)
        if reads != list(range(1, count + 1)):
            raise RuntimeError("Missing or duplicate read")
        times.sort()
        print(label, count, "jobs,", statements, "SQL statements,",
              f"p50={times[count // 2 - 1]:.3f} ms p95={times[count * 95 // 100 - 1]:.3f} ms")


if __name__ == "__main__":
    benchmark()
