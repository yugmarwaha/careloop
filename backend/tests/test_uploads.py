import io
from pathlib import Path

import pytest

from app.config import get_settings
from app.uploads import (
    MAX_UPLOAD_BYTES,
    UploadRefused,
    check_upload,
    detect_type,
    discard,
    display_name,
    path_of,
    store,
)

PDF = b"%PDF-1.7\n1 0 obj\n"
PNG = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
JPG = b"\xff\xd8\xff\xe0\x00\x10JFIF"


@pytest.mark.parametrize(
    ("head", "mime_type"),
    [(PDF, "application/pdf"), (PNG, "image/png"), (JPG, "image/jpeg")],
)
def test_each_accepted_type_is_known_by_its_first_bytes(head: bytes, mime_type: str) -> None:
    assert detect_type(head) == mime_type


@pytest.mark.parametrize(
    "head",
    [
        b"",
        b"%PDF",  # cut short before the dash
        b"PK\x03\x04",  # a .docx or .zip
        b" %PDF-1.7",  # the signature must come first
        b"\x89PNG",  # half a PNG signature
    ],
)
def test_anything_else_is_unknown(head: bytes) -> None:
    assert detect_type(head) is None


def test_a_pdf_named_like_an_image_is_still_a_pdf() -> None:
    checked = check_upload(io.BytesIO(PDF), "scan.png")

    assert checked.mime_type == "application/pdf"
    assert checked.filename == "scan.png"
    assert checked.data == PDF


def test_exactly_10_mb_is_accepted() -> None:
    data = PDF + b"0" * (MAX_UPLOAD_BYTES - len(PDF))

    assert len(check_upload(io.BytesIO(data), "a.pdf").data) == MAX_UPLOAD_BYTES


def test_an_oversized_upload_is_read_only_one_byte_past_the_limit() -> None:
    file = io.BytesIO(PDF + b"0" * (2 * MAX_UPLOAD_BYTES))

    with pytest.raises(UploadRefused):
        check_upload(file, "huge.pdf")

    assert file.tell() == MAX_UPLOAD_BYTES + 1


@pytest.mark.parametrize(
    ("sent", "shown"),
    [
        ("labs_1020.pdf", "labs_1020.pdf"),
        ("../../etc/passwd", "passwd"),
        ("C:\\Users\\nurse\\Desktop\\rx.jpg", "rx.jpg"),
        ("  spaced.pdf  ", "spaced.pdf"),
        ("rx\r\nSet-Cookie: x.pdf", "rxSet-Cookie: x.pdf"),
        ("\x1b[31mred.pdf", "[31mred.pdf"),
        ("", "unnamed file"),
        (None, "unnamed file"),
        ("x" * 300 + ".pdf", "x" * 255),
    ],
)
def test_the_shown_name_drops_folders(sent: str | None, shown: str) -> None:
    assert display_name(sent) == shown


@pytest.fixture
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    get_settings.cache_clear()
    return tmp_path


def test_a_stored_file_lands_in_the_patients_folder_under_a_random_name(
    upload_dir: Path,
) -> None:
    upload = check_upload(io.BytesIO(PNG), "../../escape.pdf")

    first = store(7, upload)
    second = store(7, upload)

    assert first != second
    assert first.startswith("7/") and first.endswith(".png")
    assert "escape" not in first
    assert path_of(first) == upload_dir / first
    assert path_of(first).read_bytes() == PNG


def test_discard_deletes_the_file_and_ignores_a_missing_one(upload_dir: Path) -> None:
    storage_path = store(1, check_upload(io.BytesIO(JPG), "rx.jpg"))

    discard(storage_path)
    discard(storage_path)

    assert not path_of(storage_path).exists()
