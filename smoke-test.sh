#!/bin/sh
# Starts the whole stack, checks that its parts work together, and stops it.
# The same script runs on a laptop (`sh smoke-test.sh`) and in the CI smoke-test job.
# BASE_URL is where the web app answers: localhost here, the Docker host in CI.
set -eu

# Its own project name and port, so it never touches (or deletes) the stack you run
# with `docker compose up`.
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-careloop-smoke}"
export WEB_PORT="${WEB_PORT:-8081}"
BASE_URL="${BASE_URL:-http://localhost:$WEB_PORT}"

fetch() {  # curl on a laptop, busybox wget in the CI image
    if command -v curl >/dev/null 2>&1; then curl -fsS "$1"; else wget -qO- "$1"; fi
}

headers() {  # the response's headers, from a laptop's curl or the CI image's busybox wget
    if command -v curl >/dev/null 2>&1; then curl -fsSI "$1"; else wget -qS --spider "$1" 2>&1; fi
}

fail() { echo "SMOKE TEST FAILED: $1" >&2; docker compose logs --tail 50 >&2; exit 1; }

trap 'docker compose down -v >/dev/null 2>&1' EXIT
# The API and worker share one image. Start the databases while the two
# distinct images build, then wait for the entire stack before testing it.
sh ci/build-images.sh &
build_pid=$!
status=0
docker compose up --detach db redis || status=1
wait "$build_pid" || status=1
if [ "$status" -ne 0 ]; then exit "$status"; fi
docker compose up --no-build --detach --wait

echo "1. The web app serves the page"
fetch "$BASE_URL/" | grep -q "<title>CareLoop</title>" || fail "the page did not load"

echo "2. The page is never cached, so a deploy reaches every browser"
headers "$BASE_URL/" | grep -qi "^ *cache-control: no-cache" || fail "the page was sent without Cache-Control: no-cache"
headers "$BASE_URL/patients" | grep -qi "^ *cache-control: no-cache" || fail "a screen's path was sent without no-cache"
# A bundle an old page asks for after a deploy must be a 404, never the page as a script.
! fetch "$BASE_URL/assets/missing-bundle.js" >/dev/null 2>&1 || fail "a missing bundle was answered with the page"

echo "3. The API answers through nginx"
[ "$(fetch "$BASE_URL/api/health")" = '{"status":"ok"}' ] || fail "/api/health did not answer ok"

echo "4. A document uploaded through the API is read to Done"
docker compose exec -T api python - <<'EOF' || fail "the uploaded document was not read to Done"
import io
import secrets
import time

import httpx
from pypdf import PdfWriter
from sqlalchemy.orm import Session

from app.auth import SESSION_COOKIE
from app.database import get_engine
from app.passwords import hash_password
from app.tables import Patient
from app.users import PatientAssignment, Role, User

# The test makes its own nurse, with a password only this run knows, and a patient
# assigned to her, so it never depends on the seed users.
password = secrets.token_urlsafe(16)
with Session(get_engine()) as session:
    nurse = User(email="smoke@clinic.example", full_name="Smoke Test", role=Role.nurse,
                 password_hash=hash_password(password))
    patient = Patient(mrn="SYN-SMOKE", full_name="Smoke Test")
    session.add_all([nurse, patient])
    session.flush()
    session.add(PatientAssignment(user_id=nurse.id, patient_id=patient.id))
    session.commit()
    patient_id = patient.id

api = httpx.Client(base_url="http://localhost:8000", timeout=10)
login = api.post("/auth/login", json={"email": "smoke@clinic.example", "password": password})
assert login.status_code == 200, login.text
# The cookie is Secure, which httpx keeps off plain HTTP, so send it by hand.
signed_in = {"Cookie": f"{SESSION_COOKIE}={login.cookies[SESSION_COOKIE]}"}

pdf = io.BytesIO()
writer = PdfWriter()
writer.add_blank_page(width=612, height=792)
writer.write(pdf)
upload = api.post(f"/patients/{patient_id}/documents", headers=signed_in,
                  files={"file": ("smoke.pdf", pdf.getvalue(), "application/pdf")})
assert upload.status_code == 201, upload.text
document = upload.json()

for _ in range(30):
    document = api.get(f"/documents/{document['id']}", headers=signed_in).json()
    if document["status"] not in ("queued", "reading"):
        break
    time.sleep(1)
# With MODEL_PROVIDER=mock the fake model finds no facts: Done with 0 facts.
assert document["status"] == "done", document
print(f"   document {document['id']}: {document['status']}, {document['fact_count']} facts")
EOF

echo "Smoke test passed."
