"""Uploaded files: which ones CareLoop accepts, and where they are kept.

`check_upload` decides from the file's first bytes, never from its name or the
browser's Content-Type, because either can be anything the sender likes. It reads at
most one byte past the 10 MB limit. The whole request is bounded before it reaches
the API: nginx refuses bodies over 11 MB (`frontend/nginx.conf`).

`store` and `path_of` are the only code that knows the storage layout. Stored files
are named by a random id, not by the uploaded name, so a name like `../../etc/passwd`
cannot pick where a file lands. The uploaded name is kept only for display.
"""

import uuid
from dataclasses import dataclass
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import BinaryIO

from app.config import get_settings

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

# The first bytes of each accepted type, and the extension its stored file gets.
_SIGNATURES: list[tuple[bytes, str, str]] = [
    (b"%PDF-", "application/pdf", ".pdf"),
    (b"\x89PNG\r\n\x1a\n", "image/png", ".png"),
    (b"\xff\xd8\xff", "image/jpeg", ".jpg"),
]
_EXTENSIONS = {mime: ext for _, mime, ext in _SIGNATURES}


class UploadRefused(Exception):
    """The file is not accepted. `str(error)` is the message for the user: it names
    the file and the reason."""


@dataclass(frozen=True)
class CheckedUpload:
    filename: str  # the uploaded name, for display only
    mime_type: str  # from the content
    data: bytes


def detect_type(head: bytes) -> str | None:
    """The MIME type the file's first bytes show, or None if it is not a PDF, PNG or JPG."""
    for signature, mime_type, _ in _SIGNATURES:
        if head.startswith(signature):
            return mime_type
    return None


def display_name(filename: str | None) -> str:
    """The uploaded name without any folders, as the user's list shows it."""
    # Browsers on Windows may send C:\\Users\\...\\scan.pdf, so strip both kinds of folder.
    name = PureWindowsPath(PurePosixPath(filename or "").name).name
    name = "".join(c for c in name if c.isprintable()).strip()  # no newlines or escapes
    return name[:255] or "unnamed file"


def check_upload(file: BinaryIO, filename: str | None) -> CheckedUpload:
    """Reads the upload and returns it if it is a PDF, PNG or JPG of up to 10 MB.
    Raises UploadRefused otherwise; nothing is stored either way."""
    name = display_name(filename)
    data = file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise UploadRefused(f"{name} is larger than 10 MB.")
    if not data:
        raise UploadRefused(f"{name} is empty.")
    mime_type = detect_type(data)
    if mime_type is None:
        raise UploadRefused(f"{name} is not a PDF, PNG or JPG file.")
    return CheckedUpload(filename=name, mime_type=mime_type, data=data)


def store(patient_id: int, upload: CheckedUpload) -> str:
    """Writes the file into the upload folder and returns its `storage_path`, the
    value the `documents` row keeps."""
    storage_path = f"{patient_id}/{uuid.uuid4().hex}{_EXTENSIONS[upload.mime_type]}"
    path = path_of(storage_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(upload.data)
    return storage_path


def path_of(storage_path: str) -> Path:
    """Where a stored file is on disk. The worker reads documents through this too."""
    return Path(get_settings().upload_dir) / storage_path


def discard(storage_path: str) -> None:
    """Deletes a stored file whose `documents` row was never saved."""
    path_of(storage_path).unlink(missing_ok=True)
