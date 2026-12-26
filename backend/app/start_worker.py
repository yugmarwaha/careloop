"""Load the reading pipeline once before RQ forks a child for each job."""

import logging

from rq import Worker
from rq.job import Job

from app import worker
from app.database import get_engine
from app.queue import get_queue


def child_died(job: Job, *details: object) -> None:
    """A killed child cannot run RQ's regular failure callback."""
    if job.func_name != "app.worker.process_document":
        return
    try:
        worker.mark_failed_if_stuck(job, job.connection)
    except Exception:
        # Let RQ finish handling the failure even if PostgreSQL is down.
        logging.getLogger("rq.worker").exception("Could not recover interrupted read")
    finally:
        # Never let future children inherit a pooled connection from recovery.
        if get_engine.cache_info().currsize:
            get_engine().dispose()


def main() -> None:
    queue = get_queue()
    Worker([queue], connection=queue.connection, work_horse_killed_handler=child_died).work()


if __name__ == "__main__":
    main()
